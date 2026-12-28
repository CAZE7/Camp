/**
 * lib/alternator.ts — Gemeinsame, framework-freie Berechnungen für
 * DC-DC-Ladebooster-Eingangsströme, Lichtmaschinen-Auslastung und
 * Euro-6-Steuersignale (D+ / IGN).
 *
 * Eine Wahrheit (ARCHITECTURE-RULES A, B, D): genutzt vom interaktiven Planer
 * (`lib/electricalGraph/currentFlow.ts`, `lib/vde-standards.ts`,
 * `components/planner/hooks/useLiveValidation.ts`,
 * `components/inspector/NodeInspectors.tsx`) und vom SEO-Ladebooster-Rechner
 * (`components/seo/LadeboosterVergleichBehavior.tsx`).
 */

import type { CableEdgeData } from './domain/cableEdgeData';
import type { Edge, Node } from './domain/graph';
import {
  DEFAULT_CONVERTER_EFFICIENCY_FRACTION,
  normalizeEfficiencyFraction,
} from './domain/converterEfficiency';
import { deriveBatteryBanks, type BatteryBank, type BatteryBankModel } from './electricalGraph/batteryBank';
import {
  resolveDcVoltageIslands,
  type DcVoltageIsland,
  type DcVoltageIslandModel,
} from './electricalGraph/dcVoltageIslands';
import { STANDARD_FUSE_SIZES } from './electrical';
import { normalizeBatteryChemistry } from './peukert';
import { volts } from './units';

/** Standard-Fahrzeug-Grundlast (Steuergeräte, Licht, Lüftung) in Ampere. */
export const DEFAULT_VEHICLE_BASE_LOAD_AMPS = 20;

/** Konservativer Standard-Wirkungsgrad für DC-DC-Ladebooster (90 %). */
export const DEFAULT_DCDC_EFFICIENCY = DEFAULT_CONVERTER_EFFICIENCY_FRACTION.dcdcCharger;

/** Warnschwelle der Lichtmaschinen-Auslastung in Prozent (> 80 %). */
export const ALTERNATOR_WARN_THRESHOLD_PERCENT = 80;

/** Überlastschwelle der Lichtmaschinen-Auslastung in Prozent (> 100 %). */
export const ALTERNATOR_CRITICAL_THRESHOLD_PERCENT = 100;

/** Zulässige Steuersignal-Werte für DC-DC-Ladebooster. */
export const DCDC_CONTROL_SIGNALS = ['dplus', 'ign', 'voltage', 'none'] as const;

export type DcdcControlSignal = (typeof DCDC_CONTROL_SIGNALS)[number];

export type AlternatorLoadState = 'ok' | 'warn' | 'bad';

export interface BoosterInputCurrentParams {
  /** Ausgangs-Ladestrom des Boosters in Ampere (aufbauseitig). */
  outputAmps: number;
  /** Wirkungsgrad als Bruch (0 < η ≤ 1) oder Prozentwert (1 < η ≤ 100). */
  efficiency?: number | null;
  /** Nennspannung der Eingangs-/Starterseite in Volt (Default: 12 V). */
  vIn?: number | null;
  /** Nennspannung der Ausgangs-/Aufbauseite in Volt (Default: wie vIn). */
  vOut?: number | null;
}

export interface AlternatorUtilizationParams {
  /** Starterseitige Eingangsströme aller angeschlossenen Ladebooster in Ampere. */
  boosterInputCurrentsA: readonly number[];
  /** Nennstrom der Lichtmaschine in Ampere (> 0). */
  alternatorAmps: number;
  /** Fahrzeug-Grundlast in Ampere (Default: 20 A). */
  vehicleBaseLoadAmps?: number | null;
}

export interface AlternatorUtilizationResult {
  /** Summe der Booster-Eingangsströme in Ampere. */
  boosterInputSumA: number;
  /** Angesetzte Fahrzeug-Grundlast in Ampere. */
  vehicleBaseLoadAmps: number;
  /** Gesamte Lichtmaschinenlast (Booster-Eingang + Fahrzeug-Grundlast) in Ampere. */
  totalLoadAmps: number;
  /** Nennstrom der Lichtmaschine in Ampere. */
  alternatorAmps: number;
  /** Rechnerische Auslastung in Prozent. */
  utilizationPercent: number;
  /** Bewertung: 'ok' (≤ 80 %), 'warn' (> 80 % bis 100 %), 'bad' (> 100 %). */
  state: AlternatorLoadState;
}

/**
 * Normalisiert einen Wirkungsgrad in den Bereich (0, 1].
 *
 * - Legacy-Dezimalwerte `0 < raw <= 1` bleiben unverändert (inkl. `1` = 100 %).
 * - Prozentwerte `1 < raw <= 100` werden durch 100 geteilt (z. B. `87` → `0.87`,
 *   `98.5` → `0.985`, `100` → `1.0`).
 * - Fehlende, nicht-endliche oder unphysikalische Werte (`<= 0` oder `> 100`)
 *   fallen auf `fallback` zurück.
 */
export function normalizeEfficiency(
  raw: number | null | undefined,
  fallback: number = DEFAULT_DCDC_EFFICIENCY
): number {
  return normalizeEfficiencyFraction(raw, fallback);
}

/**
 * Berechnet den starterseitigen Eingangsstrom eines DC-DC-Ladeboosters:
 *
 *   I_in = (I_out * (V_out / V_in)) / η
 *
 * Berücksichtigt sowohl das Spannungs-Übersetzungsverhältnis (z. B. 12 V → 24 V
 * verdoppelt den Eingangsstrom) als auch den normalisierten Wirkungsgrad.
 */
export function calculateBoosterInputCurrent({
  outputAmps,
  efficiency,
  vIn,
  vOut,
}: BoosterInputCurrentParams): number {
  if (!Number.isFinite(outputAmps) || outputAmps <= 0) return 0;
  const eta = normalizeEfficiency(efficiency, DEFAULT_DCDC_EFFICIENCY);
  const inputV = typeof vIn === 'number' && Number.isFinite(vIn) && vIn > 0 ? vIn : 12;
  const outputV = typeof vOut === 'number' && Number.isFinite(vOut) && vOut > 0 ? vOut : inputV;
  return (outputAmps * (outputV / inputV)) / eta;
}

/**
 * Berechnet die Gesamtlast und prozentuale Auslastung der Lichtmaschine:
 *
 *   I_gesamt = Σ(I_booster_in) + I_fahrzeug_grundlast
 *   Auslastung = (I_gesamt / I_lichtmaschine) * 100
 *
 * Schwellen:
 * - > 100 % → 'bad' (Überlast)
 * - > 80 %  → 'warn' (nahe Nennleistung)
 * - ≤ 80 %  → 'ok'
 */
export function calculateAlternatorUtilization({
  boosterInputCurrentsA,
  alternatorAmps,
  vehicleBaseLoadAmps,
}: AlternatorUtilizationParams): AlternatorUtilizationResult {
  const safeAlternator =
    typeof alternatorAmps === 'number' && Number.isFinite(alternatorAmps) && alternatorAmps > 0
      ? alternatorAmps
      : 0;
  const baseLoad =
    typeof vehicleBaseLoadAmps === 'number' &&
    Number.isFinite(vehicleBaseLoadAmps) &&
    vehicleBaseLoadAmps >= 0
      ? vehicleBaseLoadAmps
      : DEFAULT_VEHICLE_BASE_LOAD_AMPS;
  const boosterInputSumA = boosterInputCurrentsA.reduce(
    (sum, current) => sum + (Number.isFinite(current) && current > 0 ? current : 0),
    0
  );
  const totalLoadAmps = boosterInputSumA + baseLoad;
  const utilizationPercent = safeAlternator > 0 ? (totalLoadAmps / safeAlternator) * 100 : 0;
  const state: AlternatorLoadState =
    utilizationPercent > ALTERNATOR_CRITICAL_THRESHOLD_PERCENT
      ? 'bad'
      : utilizationPercent > ALTERNATOR_WARN_THRESHOLD_PERCENT
        ? 'warn'
        : 'ok';

  return {
    boosterInputSumA,
    vehicleBaseLoadAmps: baseLoad,
    totalLoadAmps,
    alternatorAmps: safeAlternator,
    utilizationPercent,
    state,
  };
}

/**
 * Prüft, ob ein DC-DC-Steuersignal für intelligente Euro-6-Lichtmaschinen
 * geeignet ist (D+ oder Zündplus / IGN Klemme 15).
 */
export function hasSmartAlternatorControlSignal(controlSignal: unknown): boolean {
  return controlSignal === 'dplus' || controlSignal === 'ign';
}

/**
 * Liefert die kleinste Norm-Sicherungsgröße (STANDARD_FUSE_SIZES), die den
 * Betriebsstrom `currentA` dauerhaft tragen kann (I_n ≥ I_B).
 */
export function recommendMinimumFuseAmps(currentA: number): number | null {
  if (!Number.isFinite(currentA) || currentA <= 0) return null;
  return STANDARD_FUSE_SIZES.find((rating) => rating >= currentA - 1e-9) ?? null;
}

/**
 * Prüft zur Laufzeit, ob ein Wert ein bekannter DcdcControlSignal-Schlüssel ist.
 */
export function isDcdcControlSignal(value: unknown): value is DcdcControlSignal {
  return typeof value === 'string' && (DCDC_CONTROL_SIGNALS as readonly string[]).includes(value);
}

const isStarterBattery = (node: Node): boolean => {
  const data = node.data as Record<string, unknown> | undefined;
  if (data?.role === 'starter') return true;
  if (data?.role === 'house') return false;
  return typeof data?.label === 'string' && /start/i.test(data.label);
};

const explicitNominalVoltageOf = (node: Node): number | null => {
  const raw = (node.data as Record<string, unknown> | undefined)?.nominalVoltage;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return null;
  return raw;
};

const chemistryDefaultVoltageOf = (node: Node): number => {
  const chemistry = normalizeBatteryChemistry((node.data as Record<string, unknown> | undefined)?.chemistry);
  return chemistry === 'AGM' || chemistry === 'Gel' || chemistry === 'Blei' ? 12.0 : 12.8;
};

/**
 * Ermittelt die Eingangs- (Starterseite) und Ausgangsspannung (Aufbauseite)
 * eines DC-DC-Ladeboosters anhand der DC-Spannungsinseln (`resolveDcVoltageIslands`).
 *
 * - Nutzt bei vorhandenen Kanten (oder übergebenem `dcIslands`-Modell) die
 *   Ein-/Ausgangsinseln aus `resolveDcVoltageIslands` (inkl. vollständiger
 *   Minus-Pol-Klassifikation für `fusedBusbar`, `dc_in_minus`, `dc_out_minus`,
 *   `minus` und `output_n` sowie Wandler-Entkopplung).
 * - Ohne Kanten oder ohne erreichbare Batterie auf einer Seite greift der
 *   Fallback auf Starter- bzw. Aufbaubatterien im Plan.
 * - Trägt KEINE der verbundenen Batterien eine explizite `nominalVoltage`
 *   und gehört keine zu einer deklarierten Serien- oder Serien-Parallel-Bank,
 *   liefert die Funktion `{ vIn: fallbackSystemVoltageV, vOut: fallbackSystemVoltageV }`
 *   (Verhältnis 1,0 — abwärtskompatibel für bestehende 12-V-Pläne ohne
 *   explizite Spannungsangabe).
 */
export function resolveDcdcSideVoltages(
  chargerId: string,
  nodes: readonly Node[],
  edges?: readonly Edge[],
  fallbackSystemVoltageV = 12.8,
  dcIslands?: DcVoltageIslandModel
): { vIn: number; vOut: number } {
  const safeFallback =
    Number.isFinite(fallbackSystemVoltageV) && fallbackSystemVoltageV > 0 ? fallbackSystemVoltageV : 12.8;
  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  const islandModel: DcVoltageIslandModel | null =
    dcIslands ??
    (edges && edges.length > 0
      ? resolveDcVoltageIslands(nodes, edges as readonly Edge<CableEdgeData>[], {
          fallbackVoltageV: safeFallback,
        })
      : null);

  let allBatteries: Node[] | null = null;
  const getAllBatteries = (): Node[] => {
    allBatteries ??= nodes.filter((n) => n.type === 'battery');
    return allBatteries;
  };

  let fallbackBankModel: { model: BatteryBankModel; bankById: Map<string, BatteryBank> } | null = null;
  const getFallbackBankModel = (): { model: BatteryBankModel; bankById: Map<string, BatteryBank> } => {
    if (!fallbackBankModel) {
      const model = islandModel?.batteryBanks ?? deriveBatteryBanks(nodes, volts(12.8));
      const bankById = new Map(model.banks.map((bank) => [bank.id, bank]));
      fallbackBankModel = { model, bankById };
    }
    return fallbackBankModel;
  };

  const bankVoltageOf = (battery: Node): number | null => {
    const { model, bankById } = getFallbackBankModel();
    const bankId = model.bankOfBattery.get(battery.id);
    if (!bankId) return null;
    const bank = bankById.get(bankId);
    if (!bank || !bank.declared) return null;
    if (bank.topology !== 'series' && bank.topology !== 'series-parallel') return null;
    const cellVoltage = explicitNominalVoltageOf(battery) ?? chemistryDefaultVoltageOf(battery);
    return cellVoltage * bank.seriesCount;
  };

  const resolveFromBatteries = (
    batteries: readonly Node[],
    defaultIfEmpty: number
  ): { voltage: number; hasExplicit: boolean } => {
    for (const battery of batteries) {
      const bankV = bankVoltageOf(battery);
      if (bankV !== null) {
        return { voltage: bankV, hasExplicit: true };
      }
    }
    const explicit = batteries.map(explicitNominalVoltageOf).find((v): v is number => v !== null);
    if (explicit !== undefined) {
      return { voltage: explicit, hasExplicit: true };
    }
    const defaultVoltage = batteries[0] ? chemistryDefaultVoltageOf(batteries[0]) : defaultIfEmpty;
    return { voltage: defaultVoltage, hasExplicit: false };
  };

  const resolveSide = (side: 'input' | 'output'): { voltage: number; hasExplicit: boolean } => {
    const defaultIfEmpty = side === 'input' ? 12.0 : safeFallback;
    if (islandModel) {
      const islandId =
        side === 'input'
          ? islandModel.converterInputIslandId.get(chargerId)
          : islandModel.converterOutputIslandId.get(chargerId);
      const island: DcVoltageIsland | undefined =
        islandId !== undefined ? islandModel.islandById.get(islandId) : undefined;
      if (island && island.batteryIds.length > 0) {
        const sideBatteries = island.batteryIds
          .map((id) => nodeById.get(id))
          .filter((n): n is Node => n !== undefined);
        const hasSeriesBank = island.banks.some(
          (bank) => bank.declared && (bank.topology === 'series' || bank.topology === 'series-parallel')
        );
        const hasExplicitNominal = sideBatteries.some(
          (battery) => explicitNominalVoltageOf(battery) !== null
        );
        const hasExplicit = hasSeriesBank || hasExplicitNominal;
        const islandVoltage = island.nominalVoltageV ?? island.cellVoltageV;
        if (islandVoltage !== null) {
          return { voltage: islandVoltage, hasExplicit };
        }
        return resolveFromBatteries(sideBatteries, defaultIfEmpty);
      }
    }

    const batteries = getAllBatteries();
    const fallbackBatteries =
      side === 'input' ? batteries.filter(isStarterBattery) : batteries.filter((b) => !isStarterBattery(b));
    return resolveFromBatteries(fallbackBatteries, defaultIfEmpty);
  };

  const inputSide = resolveSide('input');
  const outputSide = resolveSide('output');

  if (!inputSide.hasExplicit && !outputSide.hasExplicit) {
    return { vIn: safeFallback, vOut: safeFallback };
  }

  return { vIn: inputSide.voltage, vOut: outputSide.voltage };
}
