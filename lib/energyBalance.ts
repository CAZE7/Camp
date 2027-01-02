/**
 * lib/energyBalance.ts — Tägliche Netto-Energiebilanz für den 12V-Planer.
 *
 * Reines Domänenmodul (ADR-0008 / ARCHITECTURE-RULES Regel A, B, D, M):
 * - Keine React- oder React-Flow-Imports (arbeitet mit `lib/domain/graph.ts`).
 * - Ersetzt den versteckten binären 0,35-Winterfaktor durch sichtbare
 *   Saison-/Region-Ertragspresets (inkl. Winter-Flachdach bei 15 %) und
 *   optionaler manueller kWh/kWp/Tag-Eingabe.
 * - Trennt Tagesverbrauch (12V DC, 230V AC inkl. WR-Wirkungsgrad, WR-Leerlauf)
 *   und Tagesladung (Solar inkl. MPPT-Wirkungsgrad, B2B-Fahrtladung,
 *   AC-Landstrom jeweils mit `VDE_CHARGE_DERATING_FACTOR`).
 * - Berechnet Netto-Tagesbilanz, Peukert-korrigierte Netto-Autarkietage und
 *   einen 5-Tage-SoC-Verlauf gegen die Chemie-DoD-Grenze (`VDE_BATTERY_DOD`).
 * - Legt alle aktiven Modellannahmen explizit offen (Regel M).
 */

import { readAcConverterChargerAmps } from './domain/acConverter';
import {
  converterEfficiencyFraction,
  createShoreOnlyAcContext,
  DEFAULT_CONVERTER_EFFICIENCY_FRACTION,
  isShoreOnlyConsumer230v,
  resolveConsumer230vEfficiency,
} from './domain/converterEfficiency';
import type { Edge, Node } from './domain/graph';
import { isHeaterConsumer } from './domain/heater';
import { DEFAULT_MPPT_EFFICIENCY } from './domain/solarDefaults';
import { summarizeHouseBankCapacity } from './electricalGraph/houseBankCapacity';
import { normalizeBatteryChemistry } from './peukert';
import { safeText } from './safeText';
import { solarVmpOf } from './solar';
import {
  DEFAULT_SOLAR_REGION_ID,
  DEFAULT_SUMMER_MONTH,
  getMonthlyFlatRoofYield,
  getSolarRegion,
  isWinterMonth,
  MONTH_INITIALS_DE,
  MONTH_LABELS_DE,
  MONTH_SHORT_LABELS_DE,
  SOLAR_MONTHS,
  type SolarMonth,
  type SolarRegionId,
} from './solarIrradiance';
import { VDE_BATTERY_DOD, VDE_CHARGE_DERATING_FACTOR, VDE_DOD_REFERENCE } from './vde-standards';
import {
  isElectricBoilerHeatSource,
  isLikelyElectricBoilerConsumer,
  isLikelyWaterPumpConsumer,
  syncedWaterNodeDailyAh,
} from './water';

export { DEFAULT_MPPT_EFFICIENCY, isHeaterConsumer };

/** Referenz-Systemspannung als sicherer Fallback bei fehlender Batterieangabe. */
const FALLBACK_SYSTEM_VOLTAGE = 12.8;

/** Untergrenze für den manuellen spezifischen Solarertrag in kWh/kWp/Tag. */
export const MANUAL_YIELD_MIN_KWH_PER_KWP_DAY = 0;

/** Obergrenze für den manuellen spezifischen Solarertrag in kWh/kWp/Tag. */
export const MANUAL_YIELD_MAX_KWH_PER_KWP_DAY = 10;

export type SolarYieldPresetId =
  'summer_central_eu' | 'transition_central_eu' | 'winter_flat_roof' | 'winter_southern_eu';

export interface SolarYieldPreset {
  id: SolarYieldPresetId;
  /** Kurze Beschriftung für den Preset-Schalter im Drawer. */
  shortLabel: string;
  /** Vollständige Bezeichnung inkl. Region/Montageart. */
  label: string;
  /** Spezifischer Tagesertrag in kWh pro kWp und Tag (Flachdach-Richtwert). */
  yieldKwhPerKwpDay: number;
  /** Kurzer Kontexttext für die Annahmenzeile (z. B. „Flachdach · 15 %“). */
  caption: string;
  /** Ob Winter-Heizfaktor (2× für Heizgeräte) aktiv ist. */
  isWinter: boolean;
}

/**
 * Sichtbare Saison- und Region-Presets für flach montierte Camper-Solaranlagen.
 * - Sommer Mitteleuropa: 4,2 kWh/kWp/Tag
 * - Übergangszeit: 2,0 kWh/kWp/Tag
 * - Winter Flachdach (15 % des Sommerertrags): 0,63 kWh/kWp/Tag
 * - Winter Südeuropa: 2,5 kWh/kWp/Tag
 */
export const SOLAR_YIELD_PRESETS: readonly SolarYieldPreset[] = [
  {
    id: 'summer_central_eu',
    shortLabel: 'Sommer',
    label: 'Sommer Mitteleuropa',
    yieldKwhPerKwpDay: 4.2,
    caption: 'Flachdach · Mitteleuropa',
    isWinter: false,
  },
  {
    id: 'transition_central_eu',
    shortLabel: 'Übergang',
    label: 'Übergangszeit',
    yieldKwhPerKwpDay: 2.0,
    caption: 'Flachdach · Frühjahr/Herbst',
    isWinter: false,
  },
  {
    id: 'winter_flat_roof',
    shortLabel: 'Winter Flachdach',
    label: 'Winter Flachdach (15 %)',
    yieldKwhPerKwpDay: 0.63,
    caption: 'Flachdach · 15 % Sommerertrag',
    isWinter: true,
  },
  {
    id: 'winter_southern_eu',
    shortLabel: 'Winter Süd',
    label: 'Winter Südeuropa',
    yieldKwhPerKwpDay: 2.5,
    caption: 'Flachdach · Südeuropa',
    isWinter: false,
  },
] as const;

export function getSolarYieldPreset(presetId: SolarYieldPresetId): SolarYieldPreset {
  const found = SOLAR_YIELD_PRESETS.find((preset) => preset.id === presetId);
  return found ?? SOLAR_YIELD_PRESETS[0]!;
}

export function defaultPresetForSeason(season: 'summer' | 'winter'): SolarYieldPresetId {
  return season === 'winter' ? 'winter_flat_roof' : 'summer_central_eu';
}

/**
 * Relativer Solar-Ertragsfaktor eines Presets bezogen auf den Sommer-Referenzertrag
 * (`summer_central_eu` = 1,0; `winter_flat_roof` = 0,15).
 */
export function solarFactorForPreset(presetId: SolarYieldPresetId): number {
  const summerYield = getSolarYieldPreset('summer_central_eu').yieldKwhPerKwpDay;
  const activeYield = getSolarYieldPreset(presetId).yieldKwhPerKwpDay;
  if (!(summerYield > 0) || !(activeYield >= 0)) return 1;
  return Math.min(1, activeYield / summerYield);
}

function regionAndMonthForPreset(presetId: SolarYieldPresetId): {
  regionId: SolarRegionId;
  month: SolarMonth;
} {
  switch (presetId) {
    case 'winter_flat_roof':
      return { regionId: 'central_europe', month: 12 };
    case 'winter_southern_eu':
      return { regionId: 'southern_europe', month: 12 };
    case 'transition_central_eu':
      return { regionId: 'central_europe', month: 3 };
    case 'summer_central_eu':
    default:
      return { regionId: 'central_europe', month: 6 };
  }
}

function presetForRegionMonth(regionId: SolarRegionId, month: SolarMonth): SolarYieldPresetId {
  if (regionId === 'southern_europe' && isWinterMonth(month)) return 'winter_southern_eu';
  if (isWinterMonth(month)) return 'winter_flat_roof';
  if (month >= 5 && month <= 8) return 'summer_central_eu';
  return 'transition_central_eu';
}

export interface EnergyBalanceScenario {
  /** Optionales Legacy-Preset (Fallback, wenn `regionId` und `month` nicht gesetzt sind). */
  solarPresetId?: SolarYieldPresetId;
  /** Europäische Reiseregion (Standard: `'central_europe'`). */
  regionId?: SolarRegionId;
  /** Ausgewählter Monat 1–12 (Standard: aus `solarPresetId` oder 6 = Juni). */
  month?: SolarMonth;
  /** Optionaler manueller Tagesertrag in kWh/kWp/Tag (überschreibt Region/Monat). */
  manualYieldKwhPerKwpDay?: number;
  /** Optionale globale Fahrzeit in h/Tag für B2B-Ladebooster (undefined → Node-Feld `hours`). */
  drivingHoursOverride?: number;
  /** Landstrom-Ladung aktivieren/deaktivieren (false → 0 Ah Landstrom). */
  shoreChargingEnabled?: boolean;
  /** Optionale globale Landstrom-Ladezeit in h/Tag (undefined → Node-Feld `hours`). */
  shoreHoursOverride?: number;
}

export interface ConsumptionComputationResult {
  breakdown: DailyConsumptionBreakdown;
  winterHeaterFactorApplied: boolean;
  effectiveInverterEfficiency: number;
  duplicateWaterLoads: DuplicateWaterLoadNotice[];
}

export interface BatteryStatsResult {
  nominalCapacityAh: number;
  usableCapacityAh: number;
  nominalEnergyWh: number;
  usableEnergyWh: number;
  effectiveDod: number;
  batterySummary: string;
  hasAmbiguousTopology: boolean;
  hasMixedVoltages: boolean;
}

export interface EnergyBalancePrecomputed {
  /** Ob die vorab berechneten Lasten mit Winter-Heizfaktor (2×) ermittelt wurden. */
  isWinter: boolean;
  consumption: ConsumptionComputationResult;
  battery: BatteryStatsResult;
}

export interface EnergyBalanceInput {
  nodes: readonly Node[];
  edges: readonly Edge[];
  /** Optionale Wasser-Knoten für gekoppelte Pumpen- und E-Boiler-Lasten. */
  waterNodes?: readonly Node[];
  systemVoltage: number;
  /** Fallback-Solarleistung in Wp aus dem Dachplaner, wenn keine Solar-Nodes im Plan liegen. */
  calculatedSolarWatts?: number;
  scenario: EnergyBalanceScenario;
  /** Optionale vorab berechnete Verbrauchs- und Batterie-Kennzahlen aus den geteilten Basis-Metriken. */
  precomputed?: EnergyBalancePrecomputed;
}

export interface DuplicateWaterLoadNotice {
  waterNodeId: string;
  waterNodeType: 'pump' | 'boiler';
  waterNodeLabel: string;
  matchingElectricNodeIds: readonly string[];
}

export interface DailyConsumptionBreakdown {
  dcConsumersAh: number;
  dcConsumersWh: number;
  acConsumersAh: number;
  acConsumersWh: number;
  /** Rein über Landstrom gespeiste 230-V-Verbraucher (belasten nicht die DC-Aufbaubatterie, Wh/Tag). */
  shoreAcConsumersWh: number;
  inverterIdleAh: number;
  inverterIdleWh: number;
  /** Gekoppelte Wasserpumpen- und E-Boiler-Lasten aus dem Wasserplan (Ah/Tag). */
  waterLoadsAh: number;
  /** Gekoppelte Wasserpumpen- und E-Boiler-Lasten aus dem Wasserplan (Wh/Tag). */
  waterLoadsWh: number;
  totalAh: number;
  totalWh: number;
}

export interface DailyRechargeBreakdown {
  solarAh: number;
  solarWh: number;
  b2bDrivingAh: number;
  b2bDrivingWh: number;
  shoreAcAh: number;
  shoreAcWh: number;
  totalAh: number;
  totalWh: number;
}

export interface DaySocPoint {
  day: 1 | 2 | 3 | 4 | 5;
  /** Ladezustand am Tagesende in Prozent (0–100). */
  endOfDaySocPercent: number;
  /** true, wenn der SoC die Chemie-DoD-Untergrenze erreicht oder unterschritten hat. */
  belowDodFloor: boolean;
  /** true ausschließlich am ersten Tag, an dem die DoD-Grenze erreicht/unterschritten wird. */
  isFirstDodBreach: boolean;
}

export type EnergyBalanceStatus = 'no_consumption' | 'self_sustaining' | 'deficit';

export interface MonthlyAutonomyEntry {
  month: SolarMonth;
  monthLabel: string;
  monthShortLabel: string;
  monthInitial: string;
  /** Flachdach-Ertrag in kWh/kWp/Tag für diesen Monat in der aktiven Region. */
  yieldKwhPerKwpDay: number;
  dailySolarWh: number;
  dailySolarAh: number;
  dailyConsumptionAh: number;
  dailyRechargeAh: number;
  netBalanceAh: number;
  netBalanceWh: number;
  status: EnergyBalanceStatus;
  isSelfSustaining: boolean;
  /** Effektive Netto-Autarkietage (null bei fehlendem Verbrauch oder selbsttragender Bilanz). */
  autonomyDays: number | null;
}

export interface EnergyBalanceAssumptions {
  presetId: SolarYieldPresetId;
  presetLabel: string;
  presetCaption: string;
  regionId: SolarRegionId;
  regionLabel: string;
  regionLatitudeLabel: string;
  month: SolarMonth;
  monthLabel: string;
  monthShortLabel: string;
  mountingType: 'Flachdach';
  yieldKwhPerKwpDay: number;
  isManualYield: boolean;
  installedSolarWp: number;
  mpptEfficiency: number;
  inverterEfficiency: number;
  chargeDeratingFactor: number;
  drivingHours: number;
  shoreHours: number;
  shoreEnabled: boolean;
  /** Zulässige Entladetiefe in Prozent (z. B. 90 % bei LiFePO4, 50 % bei AGM). */
  dodLimitPercent: number;
  /** Verbleibender Mindest-SoC in Prozent (100 - dodLimitPercent, z. B. 10 % bei LiFePO4). */
  dodFloorPercent: number;
  systemVoltage: number;
  hasB2bCharger: boolean;
  hasShoreCharger: boolean;
  winterHeaterFactorApplied: boolean;
}

export interface EnergyBalanceResult {
  status: EnergyBalanceStatus;
  consumption: DailyConsumptionBreakdown;
  recharge: DailyRechargeBreakdown;
  netBalanceAh: number;
  netBalanceWh: number;
  /**
   * Effektive Netto-Autarkietage (Peukert-korrigierte nutzbare Kapazität / Netto-Defizit).
   * `null` bei fehlendem Verbrauch (`no_consumption`) oder selbsttragender Bilanz (`self_sustaining`).
   */
  netAutonomyDays: number | null;
  /** Nennkapazität aller Aufbaubatterien (Starterbatterien ausgeschlossen) in Ah. */
  nominalCapacityAh: number;
  /** Peukert-korrigierte nutzbare Kapazität aller Aufbaubatterien in Ah. */
  usableCapacityAh: number;
  /** Nennenergie aller Aufbaubatterien (inkl. Powerstations) in Wh. */
  nominalEnergyWh: number;
  /** Peukert-korrigierte nutzbare Energie aller Aufbaubatterien (inkl. Powerstations) in Wh. */
  usableEnergyWh: number;
  /** `true`, wenn mindestens eine Aufbaubank unentschieden ist (konservativer Einzelbatterie-Fallback). */
  hasAmbiguousTopology: boolean;
  /** `true`, wenn Aufbaubänke unterschiedliche Nennspannungen haben (Wh-Normierung aktiv). */
  hasMixedVoltages: boolean;
  /** Kurzbezeichnung der Batteriebank (z. B. „200 Ah LiFePO4“). */
  batterySummary: string;
  /** 5-Tage-End-of-Day-SoC-Verlauf (Tag 1 bis Tag 5). */
  fiveDaySoc: readonly [DaySocPoint, DaySocPoint, DaySocPoint, DaySocPoint, DaySocPoint];
  /** Erster Tag (1–5), an dem die DoD-Grenze erreicht/unterschritten wird, oder null. */
  firstDodBreachDay: number | null;
  /** 12-Monats-Autarkieübersicht (Jan–Dez) für die aktive europäische Reiseregion. */
  monthlyAutonomy: readonly MonthlyAutonomyEntry[];
  /** Hinweise auf mögliche Doppelzählung gekoppelter Wasserlasten mit manuellen E-Verbrauchern. */
  duplicateWaterLoads: readonly DuplicateWaterLoadNotice[];
  /** Transparente Modellannahmen (Regel M). */
  assumptions: EnergyBalanceAssumptions;
}

function readNonNegativeNumber(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function readOptionalHours(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return undefined;
  return Math.min(24, num);
}

function computeConsumption(
  nodes: readonly Node[],
  edges: readonly Edge[],
  waterNodes: readonly Node[],
  sysVoltage: number,
  isWinter: boolean
): {
  breakdown: DailyConsumptionBreakdown;
  winterHeaterFactorApplied: boolean;
  effectiveInverterEfficiency: number;
  duplicateWaterLoads: DuplicateWaterLoadNotice[];
} {
  let dcConsumersAh = 0;
  let acConsumersAh = 0;
  let rawAcConsumersWh = 0;
  let shoreAcConsumersWh = 0;
  let inverterIdleAh = 0;
  let waterLoadsAh = 0;
  let maxAcHours = 0;
  let winterHeaterFactorApplied = false;

  const shoreAcContext = createShoreOnlyAcContext(nodes, edges);
  const inverters: Node[] = [];
  const manualPumpConsumerIds: string[] = [];
  const manualBoilerConsumerIds: string[] = [];

  for (const node of nodes) {
    const data = node.data as Record<string, unknown> | undefined;
    if (isLikelyWaterPumpConsumer(node)) {
      manualPumpConsumerIds.push(node.id);
    }
    if (isLikelyElectricBoilerConsumer(node)) {
      manualBoilerConsumerIds.push(node.id);
    }
    if (node.type === 'consumer') {
      const watts = readNonNegativeNumber(data?.watts);
      const hours = readNonNegativeNumber(data?.hours);
      let ah = (watts / sysVoltage) * hours;
      if (isWinter && ah > 0 && isHeaterConsumer(node)) {
        ah *= 2;
        winterHeaterFactorApplied = true;
      }
      dcConsumersAh += ah;
    } else if (node.type === 'consumer230v') {
      const watts = readNonNegativeNumber(data?.watts);
      const hours = readNonNegativeNumber(data?.hours);
      if (isShoreOnlyConsumer230v(node.id, nodes, edges, shoreAcContext)) {
        shoreAcConsumersWh += watts * hours;
        continue;
      }
      if (watts > 0 && hours > maxAcHours) {
        maxAcHours = hours;
      }
      const inverterEff = resolveConsumer230vEfficiency(node, nodes, edges).fraction;
      rawAcConsumersWh += watts * hours;
      acConsumersAh += ((watts / sysVoltage) * hours) / inverterEff;
    } else if (node.type === 'inverter' || node.type === 'powerstation') {
      inverters.push(node);
    }
  }

  for (const inv of inverters) {
    const data = inv.data as Record<string, unknown> | undefined;
    const idleWatts = readNonNegativeNumber(data?.idleWatts ?? data?.idleW);
    if (idleWatts <= 0) continue;
    const explicitHours = readOptionalHours(data?.hours);
    const activeHours =
      explicitHours !== undefined ? explicitHours : maxAcHours > 0 ? Math.min(24, maxAcHours) : 24;
    inverterIdleAh += (idleWatts * activeHours) / sysVoltage;
  }

  let effectiveInverterEfficiency = DEFAULT_CONVERTER_EFFICIENCY_FRACTION.inverter;
  const acConsumersWh = acConsumersAh * sysVoltage;
  if (rawAcConsumersWh > 0 && acConsumersWh > 0) {
    effectiveInverterEfficiency = rawAcConsumersWh / acConsumersWh;
  } else if (inverters.length > 0) {
    let weightedSum = 0;
    let totalPower = 0;
    let fallbackSum = 0;
    for (const inv of inverters) {
      const data = inv.data as Record<string, unknown> | undefined;
      const eff = converterEfficiencyFraction('inverter', data?.efficiency);
      const power = readNonNegativeNumber(data?.continuousPower ?? data?.watts);
      fallbackSum += eff;
      if (power > 0) {
        weightedSum += power * eff;
        totalPower += power;
      }
    }
    effectiveInverterEfficiency = totalPower > 0 ? weightedSum / totalPower : fallbackSum / inverters.length;
  }

  const duplicateWaterLoads: DuplicateWaterLoadNotice[] = [];
  for (const wNode of waterNodes) {
    const wData = wNode.data as Record<string, unknown> | undefined;
    if (wData?.syncToEnergyBalance !== true) continue;
    const ah = syncedWaterNodeDailyAh(wNode, sysVoltage);
    if (ah > 0) {
      waterLoadsAh += ah;
    }
    const label = safeText(wData.label) || (wNode.type === 'boiler' ? 'Boiler' : 'Wasserpumpe');
    if (wNode.type === 'pump' && manualPumpConsumerIds.length > 0) {
      duplicateWaterLoads.push({
        waterNodeId: wNode.id,
        waterNodeType: 'pump',
        waterNodeLabel: label,
        matchingElectricNodeIds: [...manualPumpConsumerIds],
      });
    } else if (
      wNode.type === 'boiler' &&
      isElectricBoilerHeatSource(wData.boilerHeatSource) &&
      manualBoilerConsumerIds.length > 0
    ) {
      duplicateWaterLoads.push({
        waterNodeId: wNode.id,
        waterNodeType: 'boiler',
        waterNodeLabel: label,
        matchingElectricNodeIds: [...manualBoilerConsumerIds],
      });
    }
  }

  const totalAh = dcConsumersAh + acConsumersAh + inverterIdleAh + waterLoadsAh;

  return {
    breakdown: {
      dcConsumersAh,
      dcConsumersWh: dcConsumersAh * sysVoltage,
      acConsumersAh,
      acConsumersWh,
      shoreAcConsumersWh,
      inverterIdleAh,
      inverterIdleWh: inverterIdleAh * sysVoltage,
      waterLoadsAh,
      waterLoadsWh: waterLoadsAh * sysVoltage,
      totalAh,
      totalWh: totalAh * sysVoltage,
    },
    winterHeaterFactorApplied,
    effectiveInverterEfficiency,
    duplicateWaterLoads,
  };
}

export function computeBatteryStats(
  nodes: readonly Node[],
  dailyConsumptionAh: number,
  sysVoltage: number,
  precomputedHouseBank?: ReturnType<typeof summarizeHouseBankCapacity>
): BatteryStatsResult {
  const averageSystemCurrentA = dailyConsumptionAh > 0 ? dailyConsumptionAh / 24 : 0;
  const base =
    precomputedHouseBank ??
    summarizeHouseBankCapacity(nodes, {
      averageSystemCurrentA,
      referenceVoltageV: sysVoltage,
    });
  const baseNominalAh =
    base.hasMixedVoltages && base.nominalCapacityAh === 0 && sysVoltage > 0
      ? base.nominalEnergyWh / sysVoltage
      : base.nominalCapacityAh;
  const baseUsableAh =
    base.hasMixedVoltages && base.usableCapacityAh === 0 && sysVoltage > 0
      ? base.usableEnergyWh / sysVoltage
      : base.usableCapacityAh;

  let psNominalAh = 0;
  let psUsableAh = 0;
  let psWeightedDod = 0;
  let psTotalWh = 0;
  let psUsableWh = 0;
  const psChemistries = new Set<string>();

  for (const node of nodes) {
    if (node.type !== 'powerstation') continue;
    const data = node.data as Record<string, unknown> | undefined;
    const wh = readNonNegativeNumber(data?.capacityWh);
    if (wh <= 0) continue;
    const chem = normalizeBatteryChemistry(data?.chemistry) ?? 'LiFePO4';
    const dod = Object.prototype.hasOwnProperty.call(VDE_BATTERY_DOD, chem)
      ? (VDE_BATTERY_DOD[chem] ?? VDE_DOD_REFERENCE)
      : VDE_DOD_REFERENCE;
    const ah = wh / sysVoltage;
    psTotalWh += wh;
    psUsableWh += wh * dod;
    psNominalAh += ah;
    psUsableAh += ah * dod;
    psWeightedDod += ah * dod;
    psChemistries.add(chem);
  }

  if (psNominalAh <= 0) {
    return {
      nominalCapacityAh: baseNominalAh,
      usableCapacityAh: baseUsableAh,
      nominalEnergyWh: base.nominalEnergyWh,
      usableEnergyWh: base.usableEnergyWh,
      effectiveDod: base.effectiveDod,
      batterySummary: base.batterySummary,
      hasAmbiguousTopology: base.hasAmbiguousTopology,
      hasMixedVoltages: base.hasMixedVoltages,
    };
  }

  const nominalCapacityAh = baseNominalAh + psNominalAh;
  const usableCapacityAh = baseUsableAh + psUsableAh;
  const nominalEnergyWh = base.nominalEnergyWh + psTotalWh;
  const usableEnergyWh = base.usableEnergyWh + psUsableWh;
  const effectiveDod =
    nominalCapacityAh > 0
      ? (baseNominalAh * base.effectiveDod + psWeightedDod) / nominalCapacityAh
      : base.effectiveDod;
  const psChemLabel = psChemistries.size === 1 ? Array.from(psChemistries)[0]! : 'Mix';
  const psLabel = `${Math.round(psTotalWh)} Wh ${psChemLabel} (Powerstation)`;
  const batterySummary =
    base.nominalEnergyWh > 0 || baseNominalAh > 0 ? `${base.batterySummary} + ${psLabel}` : psLabel;

  return {
    nominalCapacityAh,
    usableCapacityAh,
    nominalEnergyWh,
    usableEnergyWh,
    effectiveDod,
    batterySummary,
    hasAmbiguousTopology: base.hasAmbiguousTopology,
    hasMixedVoltages: base.hasMixedVoltages,
  };
}

function computeMpptEfficiency(nodes: readonly Node[]): number {
  let weightedEffSum = 0;
  let totalAmps = 0;
  let fallbackEffSum = 0;
  let mpptCount = 0;

  for (const node of nodes) {
    if (node.type !== 'mpptController' && node.type !== 'powerstation') continue;
    const data = node.data as Record<string, unknown> | undefined;
    const eff =
      node.type === 'powerstation'
        ? DEFAULT_MPPT_EFFICIENCY
        : converterEfficiencyFraction('mpptController', data?.efficiency);
    const amps = readNonNegativeNumber(data?.amps ?? data?.maxPvIsc);
    mpptCount += 1;
    fallbackEffSum += eff;
    if (amps > 0) {
      weightedEffSum += amps * eff;
      totalAmps += amps;
    }
  }

  if (totalAmps > 0) return weightedEffSum / totalAmps;
  if (mpptCount > 0) return fallbackEffSum / mpptCount;
  return DEFAULT_MPPT_EFFICIENCY;
}

function computeInstalledSolarWp(nodes: readonly Node[], calculatedSolarWatts: number): number {
  let solarNodesWp = 0;
  let hasSolarNodes = false;

  for (const node of nodes) {
    if (node.type !== 'solar' && node.type !== 'roofSolar') continue;
    hasSolarNodes = true;
    const data = node.data as Record<string, unknown> | undefined;
    const w = readNonNegativeNumber(data?.watts);
    const a = readNonNegativeNumber(data?.amps);
    const v = a > 0 ? Number(solarVmpOf(node)) : 0;
    solarNodesWp += w > 0 ? w : v * a;
  }

  if (hasSolarNodes) return solarNodesWp;
  return readNonNegativeNumber(calculatedSolarWatts);
}

/** Referenz-AC-Netzspannung für Landstrom-Eingangslimits (230 V). */
const AC_SHORE_VOLTAGE_V = 230;

export interface PowerstationChargerPower {
  /** Effektiver DC-Ladestrom auf Systemspannungsebene (A). */
  dcChargeAmps: number;
  /** Effektive Ladeleistung an der Batterie (W). */
  powerWatts: number;
}

export interface ResolvePowerstationChargerOptions {
  /** Ob im Plan ein `shorePower`-Knoten vorhanden ist. */
  hasShorePowerNode: boolean;
  /**
   * Wenn `true` (Dashboard-Ladezeit), zählt ein explizit gepflegtes
   * `chargerAmps` auch ohne platzierten `shorePower`-Knoten;
   * `acInputLimitAmps` und `maxDcInAmps` erfordern weiterhin `hasShorePowerNode`.
   */
  allowExplicitChargerWithoutShore?: boolean;
}

/**
 * Gemeinsame Auflösung der effektiven DC-Ladeleistung einer Powerstation aus
 * `chargerAmps`, `acInputLimitAmps` (inkl. `chargerEfficiency`) oder `maxDcInAmps`.
 *
 * Wird sowohl von `calculateEnergyBalance` als auch von `calculateChargingTime`
 * genutzt, damit Tagesbilanz und Dashboard identische Landstrom-Ladeleistung sehen.
 */
export function resolvePowerstationChargerPower(
  data: Record<string, unknown> | undefined,
  sysVoltage: number,
  options: ResolvePowerstationChargerOptions
): PowerstationChargerPower {
  const effectiveSysVoltage =
    Number.isFinite(sysVoltage) && sysVoltage > 0 ? sysVoltage : FALLBACK_SYSTEM_VOLTAGE;
  const chargerAmps = readAcConverterChargerAmps(data);

  if (options.hasShorePowerNode) {
    if (chargerAmps > 0) {
      return {
        dcChargeAmps: chargerAmps,
        powerWatts: chargerAmps * effectiveSysVoltage,
      };
    }
    const acInAmps = readNonNegativeNumber(data?.acInputLimitAmps);
    if (acInAmps > 0) {
      const chargerEff = converterEfficiencyFraction('inverterCharger', data?.chargerEfficiency);
      const powerWatts = acInAmps * AC_SHORE_VOLTAGE_V * chargerEff;
      return {
        dcChargeAmps: powerWatts / effectiveSysVoltage,
        powerWatts,
      };
    }
    const maxDcInAmps = readNonNegativeNumber(data?.maxDcInAmps);
    if (maxDcInAmps > 0) {
      return {
        dcChargeAmps: maxDcInAmps,
        powerWatts: maxDcInAmps * effectiveSysVoltage,
      };
    }
    return { dcChargeAmps: 0, powerWatts: 0 };
  }

  if (options.allowExplicitChargerWithoutShore && chargerAmps > 0) {
    return {
      dcChargeAmps: chargerAmps,
      powerWatts: chargerAmps * effectiveSysVoltage,
    };
  }

  return { dcChargeAmps: 0, powerWatts: 0 };
}

export type ChargingTimeStatus = 'ok' | 'no_charger' | 'zero_power';

export interface ChargingTimeInput {
  nodes: readonly Node[];
  systemVoltage: number;
  /** Nennenergie aller Aufbaubatterien (inkl. Powerstations) in Wh. */
  nominalEnergyWh: number;
  /** Fallback-Solarleistung in Wp aus dem Dachplaner, wenn keine Solar-Nodes im Plan liegen. */
  calculatedSolarWatts?: number;
  /** Relativer Saison-/Ertragsfaktor (0…1, Standard 1). */
  solarFactor?: number;
}

export interface ChargingTimeResult {
  status: ChargingTimeStatus;
  /** Berechnete 0–100-%-Ladezeit in Stunden oder `null`, wenn nicht berechenbar. */
  hours: number | null;
  /** Gesamte effektive Batterieladeleistung in Watt. */
  totalChargingPowerWatts: number;
}

/**
 * Berechnet die 0–100-%-Ladezeit der Aufbaubank konsistent in Watt und Wh.
 *
 * Vermeidet jede Vermischung von PV-String-Ampere mit Batterieströmen und
 * nutzt bei Powerstations dieselbe Landstrom-Auflösung wie `calculateEnergyBalance`.
 */
export function calculateChargingTime(input: ChargingTimeInput): ChargingTimeResult {
  const sysVoltage =
    Number.isFinite(input.systemVoltage) && input.systemVoltage > 0
      ? input.systemVoltage
      : FALLBACK_SYSTEM_VOLTAGE;
  const nominalEnergyWh = readNonNegativeNumber(input.nominalEnergyWh);
  const rawSolarFactor = input.solarFactor;
  const solarFactor =
    rawSolarFactor !== undefined && Number.isFinite(rawSolarFactor) && rawSolarFactor >= 0
      ? rawSolarFactor
      : 1;

  const hasShorePowerNode = input.nodes.some((n) => n.type === 'shorePower');
  const mpptControllers: Node[] = [];
  let hasPowerstationNode = false;
  let hasChargerSource = false;
  let solarNodesCount = 0;
  let totalChargingPowerWatts = 0;

  for (const node of input.nodes) {
    const data = node.data as Record<string, unknown> | undefined;
    switch (node.type) {
      case 'solar':
      case 'roofSolar':
        solarNodesCount += 1;
        break;
      case 'mpptController':
        mpptControllers.push(node);
        hasChargerSource = true;
        break;
      case 'charger':
      case 'dcdcCharger':
      case 'acBatteryCharger': {
        hasChargerSource = true;
        const rawAmps = readNonNegativeNumber(data?.amps);
        totalChargingPowerWatts += rawAmps * sysVoltage;
        break;
      }
      case 'inverter': {
        const chargerAmps = readAcConverterChargerAmps(data);
        if (chargerAmps > 0) {
          hasChargerSource = true;
          totalChargingPowerWatts += chargerAmps * sysVoltage;
        }
        break;
      }
      case 'powerstation': {
        hasPowerstationNode = true;
        const psCharger = resolvePowerstationChargerPower(data, sysVoltage, {
          hasShorePowerNode,
          allowExplicitChargerWithoutShore: true,
        });
        if (psCharger.powerWatts > 0) {
          hasChargerSource = true;
          totalChargingPowerWatts += psCharger.powerWatts;
        }
        break;
      }
    }
  }

  const fallbackSolarWp = readNonNegativeNumber(input.calculatedSolarWatts);
  const hasSolarSource = solarNodesCount > 0 || fallbackSolarWp > 0;
  const availablePvWatts = computeInstalledSolarWp(input.nodes, fallbackSolarWp) * solarFactor;

  if (mpptControllers.length > 0) {
    let mpptMaxAmps = 0;
    let weightedEffNumerator = 0;
    for (const mppt of mpptControllers) {
      const mData = mppt.data as Record<string, unknown> | undefined;
      const rawAmps = readNonNegativeNumber(mData?.amps);
      const eff = converterEfficiencyFraction('mpptController', mData?.efficiency);
      mpptMaxAmps += rawAmps;
      weightedEffNumerator += rawAmps * eff;
    }
    if (hasSolarSource) {
      const avgEff =
        mpptMaxAmps > 0
          ? weightedEffNumerator / mpptMaxAmps
          : DEFAULT_CONVERTER_EFFICIENCY_FRACTION.mpptController;
      const mpptMaxPowerWatts = mpptMaxAmps * sysVoltage;
      const pvBatteryPowerWatts = availablePvWatts * avgEff;
      totalChargingPowerWatts += Math.min(mpptMaxPowerWatts, pvBatteryPowerWatts);
    }
  } else if (hasSolarSource) {
    if (hasPowerstationNode) {
      totalChargingPowerWatts += availablePvWatts * computeMpptEfficiency(input.nodes);
    } else {
      totalChargingPowerWatts += availablePvWatts;
    }
  }

  if (totalChargingPowerWatts > 0 && nominalEnergyWh > 0) {
    // Ladeverlustfaktor zentral aus VDE_CHARGE_DERATING_FACTOR (1.15 = +15% CC/CV).
    // „0–100 %" lädt die NENNenergie. Die nutzbare (DoD-reduzierte)
    // Kapazität gilt für die Autarkie, nicht für den Ladehub.
    const hours = (nominalEnergyWh / totalChargingPowerWatts) * VDE_CHARGE_DERATING_FACTOR;
    return {
      status: 'ok',
      hours,
      totalChargingPowerWatts,
    };
  }

  if (hasChargerSource || hasSolarSource) {
    return {
      status: 'zero_power',
      hours: null,
      totalChargingPowerWatts,
    };
  }

  return {
    status: 'no_charger',
    hours: null,
    totalChargingPowerWatts: 0,
  };
}

/**
 * Berechnet die vollständige tägliche Netto-Energiebilanz inkl. 5-Tage-SoC-Verlauf.
 */
export function calculateEnergyBalance(input: EnergyBalanceInput): EnergyBalanceResult {
  const sysVoltage =
    Number.isFinite(input.systemVoltage) && input.systemVoltage > 0
      ? input.systemVoltage
      : FALLBACK_SYSTEM_VOLTAGE;

  const usesRegionalMonth = input.scenario.regionId !== undefined || input.scenario.month !== undefined;
  let regionId: SolarRegionId;
  let month: SolarMonth;
  let preset: SolarYieldPreset;
  let baseYieldKwhPerKwpDay: number;
  let isWinter: boolean;

  if (usesRegionalMonth) {
    regionId = input.scenario.regionId ?? DEFAULT_SOLAR_REGION_ID;
    month =
      input.scenario.month ??
      (input.scenario.solarPresetId
        ? regionAndMonthForPreset(input.scenario.solarPresetId).month
        : DEFAULT_SUMMER_MONTH);
    preset = getSolarYieldPreset(input.scenario.solarPresetId ?? presetForRegionMonth(regionId, month));
    baseYieldKwhPerKwpDay = getMonthlyFlatRoofYield(regionId, month);
    isWinter = regionId !== 'southern_europe' && isWinterMonth(month);
  } else {
    preset = getSolarYieldPreset(input.scenario.solarPresetId ?? 'summer_central_eu');
    const mapped = regionAndMonthForPreset(preset.id);
    regionId = mapped.regionId;
    month = mapped.month;
    baseYieldKwhPerKwpDay = preset.yieldKwhPerKwpDay;
    isWinter = preset.isWinter;
  }

  const regionProfile = getSolarRegion(regionId);
  const manualYield =
    input.scenario.manualYieldKwhPerKwpDay !== undefined &&
    Number.isFinite(input.scenario.manualYieldKwhPerKwpDay) &&
    input.scenario.manualYieldKwhPerKwpDay >= MANUAL_YIELD_MIN_KWH_PER_KWP_DAY &&
    input.scenario.manualYieldKwhPerKwpDay <= MANUAL_YIELD_MAX_KWH_PER_KWP_DAY
      ? input.scenario.manualYieldKwhPerKwpDay
      : undefined;
  const isManualYield = manualYield !== undefined;
  const effectiveYieldKwhPerKwpDay = isManualYield ? manualYield : baseYieldKwhPerKwpDay;

  const canReusePrecomputed = input.precomputed !== undefined && input.precomputed.isWinter === isWinter;

  const {
    breakdown: consumption,
    winterHeaterFactorApplied,
    effectiveInverterEfficiency,
    duplicateWaterLoads,
  } = canReusePrecomputed
    ? input.precomputed!.consumption
    : computeConsumption(input.nodes, input.edges, input.waterNodes ?? [], sysVoltage, isWinter);

  const battery = canReusePrecomputed
    ? input.precomputed!.battery
    : computeBatteryStats(input.nodes, consumption.totalAh, sysVoltage);
  const dodLimitPercent = Math.round(battery.effectiveDod * 100);
  const dodFloorPercent = Math.max(0, Math.min(100, 100 - dodLimitPercent));

  // Solarertrag
  const installedSolarWp = computeInstalledSolarWp(input.nodes, input.calculatedSolarWatts ?? 0);
  const mpptEfficiency = computeMpptEfficiency(input.nodes);
  const solarWh = installedSolarWp * effectiveYieldKwhPerKwpDay * mpptEfficiency;
  const solarAh = solarWh / sysVoltage;

  // B2B-Fahrtladung (dcdcCharger) & AC-Landstrom (acBatteryCharger / Kombi-WR)
  const drivingOverride = readOptionalHours(input.scenario.drivingHoursOverride);
  const shoreOverride = readOptionalHours(input.scenario.shoreHoursOverride);
  const shoreEnabled = input.scenario.shoreChargingEnabled !== false;
  const hasShorePowerNode = input.nodes.some((n) => n.type === 'shorePower');

  let b2bDrivingAh = 0;
  let shoreAcAh = 0;
  let hasB2bCharger = false;
  let hasShoreCharger = false;
  let maxNodeDrivingHours = 0;
  let maxNodeShoreHours = 0;

  for (const node of input.nodes) {
    const data = node.data as Record<string, unknown> | undefined;
    if (node.type === 'dcdcCharger') {
      hasB2bCharger = true;
      const amps = readNonNegativeNumber(data?.amps);
      const nodeHours = readOptionalHours(data?.hours) ?? 0;
      if (nodeHours > maxNodeDrivingHours) maxNodeDrivingHours = nodeHours;
      const effectiveHours = drivingOverride !== undefined ? drivingOverride : nodeHours;
      b2bDrivingAh += (amps * effectiveHours) / VDE_CHARGE_DERATING_FACTOR;
    } else if (node.type === 'acBatteryCharger') {
      hasShoreCharger = true;
      const amps = readNonNegativeNumber(data?.amps);
      const nodeHours = readOptionalHours(data?.hours) ?? 0;
      if (nodeHours > maxNodeShoreHours) maxNodeShoreHours = nodeHours;
      if (shoreEnabled) {
        const effectiveHours = shoreOverride !== undefined ? shoreOverride : nodeHours;
        shoreAcAh += (amps * effectiveHours) / VDE_CHARGE_DERATING_FACTOR;
      }
    } else if (node.type === 'inverter') {
      const chargerAmps = readNonNegativeNumber(data?.chargerAmps);
      if (chargerAmps > 0 && hasShorePowerNode) {
        hasShoreCharger = true;
        // Dediziertes `shoreHours`-Feld nutzen — `data.hours` sind die Leerlauf-/Betriebsstunden des Wechselrichters.
        const nodeShoreHours = readOptionalHours(data?.shoreHours) ?? 0;
        if (nodeShoreHours > maxNodeShoreHours) maxNodeShoreHours = nodeShoreHours;
        if (shoreEnabled) {
          const effectiveHours = shoreOverride !== undefined ? shoreOverride : nodeShoreHours;
          shoreAcAh += (chargerAmps * effectiveHours) / VDE_CHARGE_DERATING_FACTOR;
        }
      }
    } else if (node.type === 'electroblock') {
      const amps = readNonNegativeNumber(data?.amps);
      if (amps > 0 && hasShorePowerNode) {
        hasShoreCharger = true;
        const nodeShoreHours = readOptionalHours(data?.shoreHours) ?? readOptionalHours(data?.hours) ?? 0;
        if (nodeShoreHours > maxNodeShoreHours) maxNodeShoreHours = nodeShoreHours;
        if (shoreEnabled) {
          const effectiveHours = shoreOverride !== undefined ? shoreOverride : nodeShoreHours;
          shoreAcAh += (amps * effectiveHours) / VDE_CHARGE_DERATING_FACTOR;
        }
      }
    } else if (node.type === 'powerstation') {
      const { dcChargeAmps } = resolvePowerstationChargerPower(data, sysVoltage, { hasShorePowerNode });
      if (dcChargeAmps > 0) {
        hasShoreCharger = true;
        const nodeShoreHours = readOptionalHours(data?.shoreHours) ?? 0;
        if (nodeShoreHours > maxNodeShoreHours) maxNodeShoreHours = nodeShoreHours;
        if (shoreEnabled) {
          const effectiveHours = shoreOverride !== undefined ? shoreOverride : nodeShoreHours;
          shoreAcAh += (dcChargeAmps * effectiveHours) / VDE_CHARGE_DERATING_FACTOR;
        }
      }
    }
  }

  const effectiveDrivingHours = drivingOverride !== undefined ? drivingOverride : maxNodeDrivingHours;
  const effectiveShoreHours = shoreEnabled
    ? shoreOverride !== undefined
      ? shoreOverride
      : maxNodeShoreHours
    : 0;

  const totalRechargeAh = solarAh + b2bDrivingAh + shoreAcAh;
  const recharge: DailyRechargeBreakdown = {
    solarAh,
    solarWh,
    b2bDrivingAh,
    b2bDrivingWh: b2bDrivingAh * sysVoltage,
    shoreAcAh,
    shoreAcWh: shoreAcAh * sysVoltage,
    totalAh: totalRechargeAh,
    totalWh: totalRechargeAh * sysVoltage,
  };

  const netBalanceAh = recharge.totalAh - consumption.totalAh;
  const netBalanceWh = recharge.totalWh - consumption.totalWh;

  let status: EnergyBalanceStatus;
  let netAutonomyDays: number | null;

  if (consumption.totalAh <= 0) {
    status = 'no_consumption';
    netAutonomyDays = null;
  } else if (netBalanceAh >= 0) {
    status = 'self_sustaining';
    netAutonomyDays = null;
  } else {
    status = 'deficit';
    const dailyDeficitAh = -netBalanceAh;
    netAutonomyDays = battery.usableCapacityAh > 0 ? battery.usableCapacityAh / dailyDeficitAh : 0;
  }

  // 5-Tage-End-of-Day-SoC-Verlauf
  let firstDodBreachDay: number | null = null;
  const days = [1, 2, 3, 4, 5] as const;
  const usableSpanPercent = 100 - dodFloorPercent;

  const socPoints = days.map((day): DaySocPoint => {
    if (status !== 'deficit') {
      return {
        day,
        endOfDaySocPercent: 100,
        belowDodFloor: false,
        isFirstDodBreach: false,
      };
    }

    const dailyDeficitAh = -netBalanceAh;
    const socDropPerDay =
      battery.usableCapacityAh > 0 ? (dailyDeficitAh / battery.usableCapacityAh) * usableSpanPercent : 100;
    const rawSoc = 100 - socDropPerDay * day;
    const endOfDaySocPercent = Math.max(0, Math.min(100, rawSoc));
    const belowDodFloor = endOfDaySocPercent <= dodFloorPercent + 1e-6;
    let isFirstDodBreach = false;
    if (belowDodFloor && firstDodBreachDay === null) {
      firstDodBreachDay = day;
      isFirstDodBreach = true;
    }

    return {
      day,
      endOfDaySocPercent,
      belowDodFloor,
      isFirstDodBreach,
    };
  }) as [DaySocPoint, DaySocPoint, DaySocPoint, DaySocPoint, DaySocPoint];

  // 12-Monats-Autarkieübersicht (Jan–Dez) für die aktive Reiseregion
  const altConsumptionData = computeConsumption(
    input.nodes,
    input.edges,
    input.waterNodes ?? [],
    sysVoltage,
    !isWinter
  );
  const altBattery = computeBatteryStats(input.nodes, altConsumptionData.breakdown.totalAh, sysVoltage);

  const monthlyAutonomy: MonthlyAutonomyEntry[] = SOLAR_MONTHS.map((m) => {
    const mIsWinter = regionId !== 'southern_europe' && isWinterMonth(m);
    const mConsumption = mIsWinter === isWinter ? consumption : altConsumptionData.breakdown;
    const mBattery = mIsWinter === isWinter ? battery : altBattery;
    const mYield = getMonthlyFlatRoofYield(regionId, m);
    const mSolarWh = installedSolarWp * mYield * mpptEfficiency;
    const mSolarAh = mSolarWh / sysVoltage;
    const mTotalRechargeAh = mSolarAh + b2bDrivingAh + shoreAcAh;
    const mNetAh = mTotalRechargeAh - mConsumption.totalAh;
    const mNetWh = mNetAh * sysVoltage;

    let mStatus: EnergyBalanceStatus;
    let mAutonomyDays: number | null;
    if (mConsumption.totalAh <= 0) {
      mStatus = 'no_consumption';
      mAutonomyDays = null;
    } else if (mNetAh >= 0) {
      mStatus = 'self_sustaining';
      mAutonomyDays = null;
    } else {
      mStatus = 'deficit';
      mAutonomyDays = mBattery.usableCapacityAh > 0 ? mBattery.usableCapacityAh / -mNetAh : 0;
    }

    return {
      month: m,
      monthLabel: MONTH_LABELS_DE[m],
      monthShortLabel: MONTH_SHORT_LABELS_DE[m],
      monthInitial: MONTH_INITIALS_DE[m],
      yieldKwhPerKwpDay: mYield,
      dailySolarWh: mSolarWh,
      dailySolarAh: mSolarAh,
      dailyConsumptionAh: mConsumption.totalAh,
      dailyRechargeAh: mTotalRechargeAh,
      netBalanceAh: mNetAh,
      netBalanceWh: mNetWh,
      status: mStatus,
      isSelfSustaining: mStatus === 'self_sustaining',
      autonomyDays: mAutonomyDays,
    };
  });

  const activeMonthLabel = MONTH_LABELS_DE[month];
  const activeMonthShortLabel = MONTH_SHORT_LABELS_DE[month];

  return {
    status,
    consumption,
    recharge,
    netBalanceAh,
    netBalanceWh,
    netAutonomyDays,
    nominalCapacityAh: battery.nominalCapacityAh,
    usableCapacityAh: battery.usableCapacityAh,
    nominalEnergyWh: battery.nominalEnergyWh,
    usableEnergyWh: battery.usableEnergyWh,
    hasAmbiguousTopology: battery.hasAmbiguousTopology,
    hasMixedVoltages: battery.hasMixedVoltages,
    batterySummary: battery.batterySummary,
    fiveDaySoc: socPoints,
    firstDodBreachDay,
    monthlyAutonomy,
    duplicateWaterLoads,
    assumptions: {
      presetId: preset.id,
      presetLabel: isManualYield
        ? 'Manueller Ertrag'
        : usesRegionalMonth
          ? `${regionProfile.label} · ${activeMonthLabel}`
          : preset.label,
      presetCaption: isManualYield
        ? 'Manuell'
        : usesRegionalMonth
          ? `${activeMonthLabel} · Flachdach`
          : preset.caption,
      regionId,
      regionLabel: regionProfile.label,
      regionLatitudeLabel: regionProfile.latitudeLabel,
      month,
      monthLabel: activeMonthLabel,
      monthShortLabel: activeMonthShortLabel,
      mountingType: 'Flachdach',
      yieldKwhPerKwpDay: effectiveYieldKwhPerKwpDay,
      isManualYield,
      installedSolarWp,
      mpptEfficiency,
      inverterEfficiency: effectiveInverterEfficiency,
      chargeDeratingFactor: VDE_CHARGE_DERATING_FACTOR,
      drivingHours: effectiveDrivingHours,
      shoreHours: effectiveShoreHours,
      shoreEnabled,
      dodLimitPercent,
      dodFloorPercent,
      systemVoltage: sysVoltage,
      hasB2bCharger,
      hasShoreCharger,
      winterHeaterFactorApplied,
    },
  };
}
