/**
 * lib/eblRetrofit.ts — Reine, deterministische Domänenlogik für den
 * EBL-Umrüstungs-Konfigurator (LiFePO4, Ladebooster, Shunt, Solar, 230 V).
 *
 * Architekturregel A (ADR 0008): Keine Imports aus `components/`, `store/`
 * oder `app/`. Alle erzeugten Knoten und Leitungen entsprechen `NODE_DATA_SCHEMA`,
 * `DECLARED_HANDLES` und `PORTS_BY_KIND`, sodass `verifyPlan`, `getCableCurrents`
 * und `routeAllCables` direkt darauf arbeiten können.
 *
 * Hinweis zu OEM-Spezifika: Physische Steckverbinder-Pinouts und Brücken
 * (z. B. Trennrelais-Deaktivierung) werden nicht erfunden; es wird stets auf
 * das jeweilige Herstellerhandbuch verwiesen.
 */

import {
  ELECTROBLOCK_DEFAULTS,
  type ElectroblockShuntRouting,
  type ElectroblockTrennrelaisMode,
} from './domain/electroblock';
import { createCableEdge, type CableEdgeData } from './domain/cableEdgeData';
import type { PlannerEdge, PlannerNode } from './domain/graph';
import { crossSectionForFuse, selectFuseSize, STANDARD_FUSE_SIZES } from './electrical';
import { deriveBatteryBanks } from './electricalGraph/batteryBank';
import {
  breakingCapacityAOf,
  FUSE_SPECS,
  isFuseTypeRatedForCurrent,
  isFuseTypeRatedForVoltage,
  shortCircuitAtFuseA,
  type FuseType,
} from './shortCircuit';
import { solarFuseFloorOf } from './solar';
import { volts } from './units';

export type EblModelId =
  | 'schaudt-ebl-99'
  | 'schaudt-ebl-119'
  | 'schaudt-ebl-211'
  | 'schaudt-ebl-227'
  | 'cbe-ds300'
  | 'nordelettronica-ne355';

export interface EblModelSpec {
  readonly id: EblModelId;
  readonly manufacturer: string;
  readonly shortName: string;
  readonly label: string;
  readonly chargerAmps: number;
  readonly hasInternalTrennrelais: boolean;
  readonly hasInternalShunt: boolean;
  readonly trennrelaisHint: string;
  readonly chargerHint: string;
}

export const EBL_MODELS: readonly EblModelSpec[] = [
  {
    id: 'schaudt-ebl-99',
    manufacturer: 'Schaudt / Lippert',
    shortName: 'EBL 99',
    label: 'Schaudt EBL 99',
    chargerAmps: 18,
    hasInternalTrennrelais: true,
    hasInternalShunt: true,
    trennrelaisHint:
      'Internes Trennrelais laut Schaudt-EBL-99-Handbuch deaktivieren oder Ladebooster im Bypass parallel verdrahten.',
    chargerHint: 'Internes Lademodul LAS 1218 (18 A, Blei-Säure/Gel) — Kennlinie für LiFePO4 prüfen.',
  },
  {
    id: 'schaudt-ebl-119',
    manufacturer: 'Schaudt / Lippert',
    shortName: 'EBL 119',
    label: 'Schaudt EBL 119',
    chargerAmps: 18,
    hasInternalTrennrelais: true,
    hasInternalShunt: true,
    trennrelaisHint:
      'Internes Trennrelais laut Schaudt-EBL-119-Handbuch deaktivieren oder Ladebooster direkt zwischen Starter- und Aufbaubatterie führen.',
    chargerHint: 'Internes Lademodul LAS 1218 Bus (18 A) — Ladekennlinie für LiFePO4 im Handbuch prüfen.',
  },
  {
    id: 'schaudt-ebl-211',
    manufacturer: 'Schaudt / Lippert',
    shortName: 'EBL 211',
    label: 'Schaudt EBL 211',
    chargerAmps: 18,
    hasInternalTrennrelais: true,
    hasInternalShunt: false,
    trennrelaisHint:
      'Internes Trennrelais laut Schaudt-EBL-211-Handbuch deaktivieren oder umgehen, bevor ein DC-DC-Ladebooster zugeschaltet wird.',
    chargerHint: 'Internes Lademodul LAS 1218 (18 A) — kein interner Mess-Shunt verbaut.',
  },
  {
    id: 'schaudt-ebl-227',
    manufacturer: 'Schaudt / Lippert',
    shortName: 'EBL 227',
    label: 'Schaudt EBL 227',
    chargerAmps: 18,
    hasInternalTrennrelais: true,
    hasInternalShunt: true,
    trennrelaisHint:
      'Internes Trennrelais laut Schaudt-EBL-227-Handbuch deaktivieren oder im Bypass umgehen.',
    chargerHint: 'Internes Lademodul LAS 1218 Bus (18 A, OVP) — Ladekennlinie laut Handbuch prüfen.',
  },
  {
    id: 'cbe-ds300',
    manufacturer: 'CBE',
    shortName: 'CBE DS300',
    label: 'CBE DS300 (+ CB516)',
    chargerAmps: 16,
    hasInternalTrennrelais: true,
    hasInternalShunt: false,
    trennrelaisHint:
      'Internes Trennrelais im CBE DS300 laut Herstellerhandbuch deaktivieren (Brücke/Relais-Ansteuerung prüfen).',
    chargerHint:
      'Externes CBE-Ladegerät CB516 (16 A) — Kennlinie für LiFePO4 prüfen oder separates Ladegerät nutzen.',
  },
  {
    id: 'nordelettronica-ne355',
    manufacturer: 'Nordelettronica',
    shortName: 'NE355',
    label: 'Nordelettronica NE355 (+ NE287)',
    chargerAmps: 17,
    hasInternalTrennrelais: true,
    hasInternalShunt: true,
    trennrelaisHint:
      'Internes Trennrelais der NE355 laut Nordelettronica-Handbuch deaktivieren oder per Bypass umgehen.',
    chargerHint: 'Ladegerät NE287 (17 A) — Ladekennlinie und internen Mess-Shunt laut Handbuch prüfen.',
  },
] as const;

export const EBL_CAPACITY_OPTIONS = [100, 150, 200, 280, 300] as const;
export type EblCapacityAh = (typeof EBL_CAPACITY_OPTIONS)[number];

export const EBL_BOOSTER_OPTIONS = [0, 30, 50, 70] as const;
export type EblBoosterAmps = (typeof EBL_BOOSTER_OPTIONS)[number];

export const EBL_SOLAR_OPTIONS = [0, 200, 300, 400] as const;
export type EblSolarWp = (typeof EBL_SOLAR_OPTIONS)[number];

export const EBL_INVERTER_OPTIONS = [0, 1200, 2000] as const;
export type EblInverterWatts = (typeof EBL_INVERTER_OPTIONS)[number];

export type EblTrennrelaisMode = ElectroblockTrennrelaisMode;
export type EblShuntMode = ElectroblockShuntRouting;

export interface EblRetrofitConfig {
  readonly eblModelId: EblModelId;
  readonly lifepo4CapacityAh: EblCapacityAh;
  readonly boosterAmps: EblBoosterAmps;
  readonly trennrelaisMode: EblTrennrelaisMode;
  readonly shuntMode: EblShuntMode;
  readonly solarWp: EblSolarWp;
  readonly inverterWatts: EblInverterWatts;
  readonly enableNvs: boolean;
  readonly keepShorePower: boolean;
}

export const DEFAULT_EBL_RETROFIT_CONFIG: EblRetrofitConfig = {
  eblModelId: 'schaudt-ebl-99',
  lifepo4CapacityAh: 200,
  boosterAmps: 30,
  trennrelaisMode: 'disabled',
  shuntMode: 'external',
  solarWp: 200,
  inverterWatts: 0,
  enableNvs: true,
  keepShorePower: true,
};

export type EblChecklistStatus = 'ok' | 'warning' | 'error' | 'info';

export interface EblChecklistItem {
  readonly id: 'trennrelais' | 'shunt' | 'ac_charger';
  readonly status: EblChecklistStatus;
  readonly title: string;
  readonly detail: string;
}

export interface EblRetrofitSummary {
  readonly eblModel: EblModelSpec;
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly mainFuseAmps: number;
  readonly batteryEnergyWh: number;
  readonly checklist: readonly EblChecklistItem[];
  readonly hasBlockingWarning: boolean;
}

export interface BuiltEblRetrofitPlan {
  readonly nodes: PlannerNode[];
  readonly edges: PlannerEdge<CableEdgeData>[];
  readonly summary: EblRetrofitSummary;
}

export function getEblModelSpec(id: EblModelId): EblModelSpec {
  const found = EBL_MODELS.find((m) => m.id === id);
  if (found) return found;
  return EBL_MODELS[0] as EblModelSpec;
}

export function evaluateEblChecklist(config: EblRetrofitConfig): readonly EblChecklistItem[] {
  const model = getEblModelSpec(config.eblModelId);

  // 1. Trennrelais & Rückspeiseschutz
  let trennrelais: EblChecklistItem;
  if (config.boosterAmps > 0 && config.trennrelaisMode === 'active') {
    trennrelais = {
      id: 'trennrelais',
      status: 'error',
      title: 'Trennrelais-Schleife: Rückspeisung möglich',
      detail: `${model.shortName}: Internes Trennrelais aktiv trotz ${config.boosterAmps}-A-Ladebooster. Zwingend deaktivieren oder im Bypass umgehen (Herstellerhandbuch beachten).`,
    };
  } else if (config.boosterAmps > 0 && config.trennrelaisMode === 'booster-loop') {
    trennrelais = {
      id: 'trennrelais',
      status: 'ok',
      title: 'Trennrelais per Bypass umgangen',
      detail: `${config.boosterAmps}-A-Ladebooster speist die LiFePO4 direkt ohne Rückspeiseschleife über den ${model.shortName}.`,
    };
  } else if (config.boosterAmps > 0) {
    trennrelais = {
      id: 'trennrelais',
      status: 'ok',
      title: 'Trennrelais deaktiviert (keine Rückspeisung)',
      detail: `Internes Trennrelais im ${model.shortName} ist deaktiviert — ${config.boosterAmps}-A-Ladebooster lädt definiert.`,
    };
  } else {
    trennrelais = {
      id: 'trennrelais',
      status: 'info',
      title: 'Ohne DC-DC-Ladebooster',
      detail: 'Bei Euro-6-Lichtmaschinen mit intelligenter Regelung wird ein DC-DC-Ladebooster empfohlen.',
    };
  }

  // 2. Shunt- und Masseführung
  let shunt: EblChecklistItem;
  if (config.shuntMode === 'external') {
    shunt = {
      id: 'shunt',
      status: 'ok',
      title: 'Externer SmartShunt zentral an Batterie-Minus',
      detail: model.hasInternalShunt
        ? `Alle Minus-Rückleiter inkl. ${model.shortName} laufen über die Lastseite des SmartShunts (kein Bypass am internen EBL-Shunt).`
        : 'Alle Minus-Rückleiter laufen zentral über die Lastseite des externen SmartShunts.',
    };
  } else if (model.hasInternalShunt) {
    shunt = {
      id: 'shunt',
      status: 'warning',
      title: 'Interner EBL-Shunt: Hochstromlasten nicht erfasst',
      detail: `${model.shortName} misst nur Ströme über den EBL. Direkt an der Batterie angeschlossene Hochstromgeräte (Booster/Wechselrichter) umgehen die Messung.`,
    };
  } else {
    shunt = {
      id: 'shunt',
      status: 'warning',
      title: 'Kein interner Mess-Shunt im EBL',
      detail: `${model.shortName} besitzt keinen internen Batteriemonitor-Shunt — ein externer SmartShunt wird empfohlen.`,
    };
  }

  // 3. 230-V-Landstrom / FI-LS / NVS
  let acCharger: EblChecklistItem;
  if (config.inverterWatts > 0 && config.enableNvs && config.keepShorePower) {
    acCharger = {
      id: 'ac_charger',
      status: 'ok',
      title: '230 V Landstrom (30 mA FI/LS) + NVS getrennt',
      detail: `EBL-Lader (${model.chargerAmps} A) hängt vor der NVS am Landstrom; ${config.inverterWatts}-W-Wechselrichter versorgt Steckdosen autark.`,
    };
  } else if (config.inverterWatts > 0 && !config.enableNvs) {
    acCharger = {
      id: 'ac_charger',
      status: 'warning',
      title: 'Wechselrichter ohne NVS (Inselbetrieb)',
      detail: `230-V-Steckdosenkreis (${config.inverterWatts} W) strikt getrennt vom Landstrom betreiben; EBL-Lader niemals über den Wechselrichter speisen.`,
    };
  } else if (config.keepShorePower) {
    acCharger = {
      id: 'ac_charger',
      status: 'ok',
      title: `Landstrom mit 30 mA FI/LS → EBL-Lader (${model.chargerAmps} A)`,
      detail: model.chargerHint,
    };
  } else {
    acCharger = {
      id: 'ac_charger',
      status: 'info',
      title: 'Ohne 230-V-Landstrom-Einspeisung',
      detail: 'Reine 12-V-Umrüstung ohne Landstromanschluss am Elektroblock.',
    };
  }

  return [trennrelais, shunt, acCharger];
}

const STARTER_BATTERY_NOMINAL_V = 12.6;
const HOUSE_BATTERY_NOMINAL_V = 12.8;
const HOUSE_LOAD_12V_WATTS = 120;
const INVERTER_EFFICIENCY = 0.9;
const MIN_MAIN_FUSE_A = 100;
const SELECTIVITY_RATIO = 1.6;
const CATALOG_FUSE_TYPES = Object.keys(FUSE_SPECS) as readonly FuseType[];
const BATTERY_CATALOG_FUSE_TYPES = CATALOG_FUSE_TYPES.filter((type) => type !== 'gpv');

function boosterCableSpec(amps: EblBoosterAmps): { crossSection: number; fuseSize: number } {
  // 70 A Booster (I_in ≈ 77,29 A): 70 mm² (I_z = 120,4 A) mit 100-A-Sicherung (I_b ≤ I_n ≤ I_z).
  if (amps >= 70) return { crossSection: 70, fuseSize: 100 };
  if (amps >= 50) return { crossSection: 35, fuseSize: 70 };
  return { crossSection: 25, fuseSize: 50 };
}

function inverterCableSpec(watts: EblInverterWatts): { crossSection: number; fuseSize?: number } {
  // 2000 W (I_b ≈ 185,2 A): voller Hauptstrang-Querschnitt 185 mm² (I_z = 205,8 A),
  // direkt über die 200-A-Class-T-Hauptsicherung geschützt (vermeidet eine
  // unselektive 200-A-→-200-A-Kaskade bei voller Querschnittsgleichheit).
  if (watts >= 2000) return { crossSection: 185 };
  // 1200 W (I_b ≈ 111,1 A): 95 mm² (I_z = 140,7 A) mit 125-A-Sicherung (200/125 = 1,60:1).
  if (watts >= 1200) return { crossSection: 95, fuseSize: 125 };
  return { crossSection: 50, fuseSize: 80 };
}

function mpptOutputAmps(solarWp: EblSolarWp): number {
  if (solarWp <= 0) return 0;
  if (solarWp >= 350) return 35;
  if (solarWp >= 250) return 25;
  return 20;
}

function mainBackboneSpec(
  inverterWatts: EblInverterWatts,
  boosterAmps: EblBoosterAmps,
  mpptAmps: number,
  eblChargerAmps: number
): { crossSection: number; fuseSize: number } {
  const chargeCurrentA = boosterAmps + mpptAmps + eblChargerAmps;
  const inverterCurrentA = inverterWatts > 0 ? inverterWatts / (12 * INVERTER_EFFICIENCY) : 0;
  const load12vCurrentA = HOUSE_LOAD_12V_WATTS / 12;
  const dischargeCurrentA = inverterCurrentA + load12vCurrentA;

  const invFuse = inverterWatts > 0 ? inverterCableSpec(inverterWatts).fuseSize : undefined;
  const boosterFuse = boosterAmps > 0 ? boosterCableSpec(boosterAmps).fuseSize : undefined;
  const selectivityFloorA = Math.max(invFuse ?? 0, boosterFuse ?? 0) * SELECTIVITY_RATIO;

  // Hauptsicherung mindestens 100 A (70 mm²), damit Class T (ab 100 A) hohe
  // Kurzschlussströme bis 300 Ah LiFePO4 abdeckt und Selektivität zum 50-A-EBL-Zweig hält.
  const requiredA = Math.max(chargeCurrentA, dischargeCurrentA, selectivityFloorA, MIN_MAIN_FUSE_A);
  const fuseSize = STANDARD_FUSE_SIZES.find((size) => size >= requiredA);
  if (fuseSize === undefined) {
    throw new RangeError(`mainBackboneSpec: Keine Norm-Sicherung ≥ ${requiredA} A verfügbar`);
  }
  const crossSection = crossSectionForFuse(fuseSize);
  if (crossSection === undefined) {
    throw new RangeError(`mainBackboneSpec: Kein Normquerschnitt für ${fuseSize} A verfügbar`);
  }
  return { crossSection, fuseSize };
}

/**
 * Wählt die kleinste katalogkonforme Sicherungsbauform für Nennstrom,
 * Systemspannung und prospektiven Kurzschlussstrom (Spiegelung von
 * `lib/autoWire/sizing.ts`). Passt keine modellierte Bauform, bleibt
 * `fuseType` ehrlich ungesetzt (Regel M).
 */
function selectCatalogFuseType(params: {
  fuseSizeA: number;
  voltageV: number;
  prospectiveIkA: number | null;
  isSolar?: boolean;
}): FuseType | undefined {
  const { fuseSizeA, voltageV, prospectiveIkA, isSolar = false } = params;
  if (prospectiveIkA === null || !Number.isFinite(prospectiveIkA) || prospectiveIkA <= 0) {
    return undefined;
  }
  const candidates = isSolar ? CATALOG_FUSE_TYPES : BATTERY_CATALOG_FUSE_TYPES;
  const nominees = candidates
    .filter((type) => isFuseTypeRatedForVoltage(type, voltageV) && isFuseTypeRatedForCurrent(type, fuseSizeA))
    .sort(
      (a, b) =>
        (breakingCapacityAOf(a, undefined, voltageV) ?? 0) -
        (breakingCapacityAOf(b, undefined, voltageV) ?? 0)
    );
  return nominees.find((type) => (breakingCapacityAOf(type, undefined, voltageV) ?? 0) >= prospectiveIkA);
}

function makeDcEdge(params: {
  id: string;
  source: string;
  target: string;
  sourceHandle: 'plus' | 'minus';
  targetHandle: 'plus' | 'minus';
  length: number;
  crossSection: number;
  edgeDomain?: 'DC_12V' | 'Solar';
  fuseSize?: number;
  fuseType?: FuseType;
  fuseOffset?: number;
  label?: string;
}): PlannerEdge<CableEdgeData> {
  return createCableEdge({
    id: params.id,
    source: params.source,
    target: params.target,
    sourceHandle: params.sourceHandle,
    targetHandle: params.targetHandle,
    data: {
      length: params.length,
      crossSection: params.crossSection,
      edgeDomain: params.edgeDomain ?? 'DC_12V',
      ...(params.fuseSize !== undefined ? { fuseSize: params.fuseSize } : {}),
      ...(params.fuseType !== undefined ? { fuseType: params.fuseType } : {}),
      ...(params.fuseOffset !== undefined ? { fuseOffset: params.fuseOffset } : {}),
      intent: 'auto',
    },
  });
}

function makeAcEdge(params: {
  id: string;
  source: string;
  target: string;
  sourceHandle: 'plus' | 'ac_out';
  targetHandle: 'plus' | 'ac_in' | 'ac_shore_in' | 'ac_inv_in';
  length: number;
  label?: string;
  protectionKind: 'rcbo' | 'mcb';
  fuseSize?: number;
}): PlannerEdge<CableEdgeData> {
  const acProtection =
    params.protectionKind === 'rcbo'
      ? {
          kind: 'rcbo' as const,
          characteristic: 'B' as const,
          breakingCapacityKA: 6,
          poles: 2 as const,
          residualType: 'A' as const,
        }
      : {
          kind: 'mcb' as const,
          characteristic: 'B' as const,
          breakingCapacityKA: 6,
          poles: 2 as const,
        };

  return createCableEdge({
    id: params.id,
    source: params.source,
    target: params.target,
    sourceHandle: params.sourceHandle,
    targetHandle: params.targetHandle,
    data: {
      length: params.length,
      crossSection: 2.5,
      edgeDomain: 'AC_230V',
      fuseSize: params.fuseSize ?? 16,
      acProtection,
      intent: 'auto',
    },
  });
}

/**
 * Erzeugt einen vollständig verdrahteten, deterministischen EBL-Umrüstungsplan
 * mit kollisionsfreien Spaltenkoordinaten für direktes orthogonales Routing
 * und vollständige VDE-/Topologie-Prüfung.
 */
export function buildEblRetrofitPlan(config: EblRetrofitConfig): BuiltEblRetrofitPlan {
  const model = getEblModelSpec(config.eblModelId);
  const checklist = evaluateEblChecklist(config);
  const mpptAmps = mpptOutputAmps(config.solarWp);
  const eblChargerAmps = config.keepShorePower ? model.chargerAmps : 0;
  const backbone = mainBackboneSpec(config.inverterWatts, config.boosterAmps, mpptAmps, eblChargerAmps);

  const nodes: PlannerNode[] = [];
  const edges: PlannerEdge<CableEdgeData>[] = [];

  // ── Spalte 0: Primärquellen ───────────────────────────────────────────────
  const starterBattNode: PlannerNode = {
    id: 'ebl-starter-batt',
    type: 'battery',
    position: { x: 60, y: 60 },
    data: {
      label: 'Starterbatterie (Fahrzeug)',
      designator: 'G1',
      capacity: 95,
      chemistry: 'AGM',
      nominalVoltage: STARTER_BATTERY_NOMINAL_V,
      role: 'starter',
      alternatorAmps: 140,
      hasInternalBms: false,
      hasExternalBms: false,
    },
  };
  nodes.push(starterBattNode);

  let solarNode: PlannerNode | undefined;
  let solarIsc = 0;
  const solarVoc = 22.4;
  if (config.solarWp > 0) {
    solarIsc = Number((config.solarWp / 17.5).toFixed(1));
    solarNode = {
      id: 'ebl-solar',
      type: 'solar',
      position: { x: 60, y: 300 },
      data: {
        label: `Solaranlage ${config.solarWp} Wp`,
        designator: 'G3',
        watts: config.solarWp,
        voc: solarVoc,
        vmp: 18.6,
        isc: solarIsc,
        amps: Number((config.solarWp / 18.6).toFixed(1)),
      },
    };
    nodes.push(solarNode);
  }

  if (config.keepShorePower) {
    nodes.push({
      id: 'ebl-shore',
      type: 'shorePower',
      position: { x: 60, y: 600 },
      data: {
        label: '230V Landstrom (CEE)',
        designator: 'X1',
        rating: 16,
        hasRcd: true,
        systemForm: 'TN-S',
      },
    });
  }

  // ── Spalte 1: Ladewandler ─────────────────────────────────────────────────
  if (config.boosterAmps > 0) {
    nodes.push({
      id: 'ebl-booster',
      type: 'dcdcCharger',
      position: { x: 400, y: 60 },
      data: {
        label: `Ladebooster ${config.boosterAmps}A`,
        designator: 'U1',
        amps: config.boosterAmps,
        efficiency: 92,
        controlSignal: 'dplus',
      },
    });
  }

  if (config.solarWp > 0) {
    nodes.push({
      id: 'ebl-mppt',
      type: 'mpptController',
      position: { x: 400, y: 300 },
      data: {
        label: `MPPT Solarregler ${mpptAmps}A`,
        designator: 'U2',
        amps: mpptAmps,
        efficiency: 96,
        maxPvVoltage: 100,
      },
    });
  }

  // ── Spalte 2: LiFePO4-Aufbaubatterie, Hauptsicherung, Shunt, Masse ────────
  const bmsContinuousDischarge = Math.max(150, config.lifepo4CapacityAh);
  const bmsPeakDischarge = Math.max(250, config.lifepo4CapacityAh * 2);
  const bmsContinuousCharge = Math.max(100, Math.round(config.lifepo4CapacityAh * 0.6));

  const houseBattNode: PlannerNode = {
    id: 'ebl-house-batt',
    type: 'battery',
    position: { x: 740, y: 60 },
    data: {
      label: `Aufbaubatterie LiFePO4 ${config.lifepo4CapacityAh}Ah`,
      designator: 'G2',
      capacity: config.lifepo4CapacityAh,
      chemistry: 'LiFePO4',
      nominalVoltage: HOUSE_BATTERY_NOMINAL_V,
      role: 'house',
      hasInternalBms: true,
      hasExternalBms: false,
      bmsContinuousDischarge,
      bmsPeakDischarge,
      bmsContinuousCharge,
    },
  };
  nodes.push(houseBattNode);

  const batteryNodes: readonly PlannerNode[] = [starterBattNode, houseBattNode];
  const bankModel = deriveBatteryBanks(batteryNodes, volts(HOUSE_BATTERY_NOMINAL_V));
  const starterBankId = bankModel.bankOfBattery.get(starterBattNode.id);
  const houseBankId = bankModel.bankOfBattery.get(houseBattNode.id);

  const resolveStarterFuseType = (
    fuseSizeA: number,
    crossSection: number,
    fuseOffsetM?: number
  ): FuseType | undefined =>
    selectCatalogFuseType({
      fuseSizeA,
      voltageV: STARTER_BATTERY_NOMINAL_V,
      prospectiveIkA: shortCircuitAtFuseA(
        batteryNodes,
        fuseOffsetM,
        crossSection,
        STARTER_BATTERY_NOMINAL_V,
        bankModel,
        starterBankId
      ),
    });

  const resolveHouseFuseType = (
    fuseSizeA: number,
    crossSection: number,
    fuseOffsetM?: number
  ): FuseType | undefined =>
    selectCatalogFuseType({
      fuseSizeA,
      voltageV: HOUSE_BATTERY_NOMINAL_V,
      prospectiveIkA: shortCircuitAtFuseA(
        batteryNodes,
        fuseOffsetM,
        crossSection,
        HOUSE_BATTERY_NOMINAL_V,
        bankModel,
        houseBankId
      ),
    });

  const mainFuseNodeType = resolveHouseFuseType(backbone.fuseSize, backbone.crossSection, undefined);

  nodes.push({
    id: 'ebl-main-fuse',
    type: 'fuse',
    position: { x: 740, y: 300 },
    data: {
      label: `Hauptsicherung ${backbone.fuseSize}A`,
      designator: 'F1',
      rating: backbone.fuseSize,
      ...(mainFuseNodeType !== undefined ? { fuseType: mainFuseNodeType } : {}),
    },
  });

  if (config.shuntMode === 'external') {
    nodes.push({
      id: 'ebl-shunt',
      type: 'shunt',
      position: { x: 740, y: 520 },
      data: {
        label: 'SmartShunt 500A',
        designator: 'P1',
        rating: 500,
      },
    });
  }

  nodes.push({
    id: 'ebl-ground',
    type: 'ground',
    position: { x: 740, y: 780 },
    data: {
      label: 'Fahrzeugmasse (Chassis)',
      designator: 'PE1',
    },
  });

  // ── Spalte 3: Sammelschienen, Elektroblock (EBL), optional Wechselrichter ─
  const busbarRating = Math.max(backbone.fuseSize, backbone.fuseSize >= 200 ? 250 : 150);

  nodes.push({
    id: 'ebl-busbar-plus',
    type: 'busbar',
    position: { x: 1080, y: 60 },
    data: {
      label: 'Plus-Sammelschiene (+12V)',
      designator: 'X2',
      role: 'positive',
      rating: busbarRating,
    },
  });

  nodes.push({
    id: 'ebl-busbar-minus',
    type: 'busbar',
    position: { x: 1080, y: 300 },
    data: {
      label: 'Minus-Sammelschiene (GND)',
      designator: 'X3',
      role: 'negative',
      rating: busbarRating,
    },
  });

  nodes.push({
    id: 'ebl-block',
    type: 'electroblock',
    position: { x: 1080, y: 540 },
    data: {
      label: model.label,
      designator: 'A1',
      presetId: model.id,
      manufacturer: model.manufacturer,
      model: model.shortName,
      eblModel: model.id,
      amps: model.chargerAmps,
      efficiency: ELECTROBLOCK_DEFAULTS.efficiency,
      hasInternalTrennrelais: model.hasInternalTrennrelais,
      trennrelaisMode: config.trennrelaisMode,
      trennrelaisDisabled: config.trennrelaisMode !== 'active',
      hasInternalShunt: model.hasInternalShunt,
      shuntRouting: config.shuntMode,
      ...(config.keepShorePower ? { acSourceId: 'ebl-shore' } : {}),
    },
  });

  if (config.inverterWatts > 0) {
    nodes.push({
      id: 'ebl-inverter',
      type: 'inverter',
      position: { x: 1080, y: 920 },
      data: {
        label: `Wechselrichter ${config.inverterWatts}W`,
        designator: 'T1',
        watts: config.inverterWatts,
        efficiency: 90,
        hasRcd: true,
      },
    });
  }

  // ── Spalte 4: 12-V-Bordnetz & optional 230-V-NVS / Steckdosen ─────────────
  nodes.push({
    id: 'ebl-load-12v',
    type: 'consumer',
    position: { x: 1480, y: 540 },
    data: {
      label: '12V Bordnetz (Licht/Pumpe/Kühlung)',
      designator: 'E1',
      watts: 120,
      hours: 4,
      loadClass: 'standard',
    },
  });

  const useNvs = config.inverterWatts > 0 && config.enableNvs && config.keepShorePower;
  if (useNvs) {
    nodes.push({
      id: 'ebl-nvs',
      type: 'transferSwitch',
      position: { x: 1480, y: 920 },
      data: {
        label: 'Netzvorrangschaltung (NVS)',
        designator: 'K1',
        transferSwitchAmps: 16,
        interlocked: true,
      },
    });
  }

  if (config.inverterWatts > 0) {
    const load230Watts = Math.min(config.inverterWatts, 1200);
    nodes.push({
      id: 'ebl-load-230v',
      type: 'consumer230v',
      position: { x: useNvs ? 1860 : 1480, y: 920 },
      data: {
        label: '230V Steckdosenkreis',
        designator: 'E2',
        watts: load230Watts,
        hours: 1,
        acSourceId: useNvs ? 'ebl-nvs' : 'ebl-inverter',
      },
    });
  }

  // ── DC-Hauptstrang: Aufbaubatterie → Hauptsicherung → Plus-Busbar ─────────
  edges.push(
    makeDcEdge({
      id: 'e-house-to-mainfuse',
      source: 'ebl-house-batt',
      target: 'ebl-main-fuse',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      length: 0.3,
      crossSection: backbone.crossSection,
      fuseSize: backbone.fuseSize,
      fuseType: resolveHouseFuseType(backbone.fuseSize, backbone.crossSection, 0.2),
      fuseOffset: 0.2,
    }),
    makeDcEdge({
      id: 'e-mainfuse-to-busplus',
      source: 'ebl-main-fuse',
      target: 'ebl-busbar-plus',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      length: 0.5,
      crossSection: backbone.crossSection,
    })
  );

  // ── Minus-Hauptstrang (mit oder ohne externem SmartShunt) ─────────────────
  if (config.shuntMode === 'external') {
    edges.push(
      makeDcEdge({
        id: 'e-house-to-shunt',
        source: 'ebl-house-batt',
        target: 'ebl-shunt',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        length: 0.3,
        crossSection: backbone.crossSection,
      }),
      makeDcEdge({
        id: 'e-shunt-to-busminus',
        source: 'ebl-shunt',
        target: 'ebl-busbar-minus',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        length: 0.5,
        crossSection: backbone.crossSection,
      })
    );
  } else {
    edges.push(
      makeDcEdge({
        id: 'e-house-to-busminus',
        source: 'ebl-house-batt',
        target: 'ebl-busbar-minus',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        length: 0.6,
        crossSection: backbone.crossSection,
      })
    );
  }

  // Masseverbindung Chassis an Minus-Sammelschiene (hinter SmartShunt!)
  edges.push(
    makeDcEdge({
      id: 'e-busminus-to-ground',
      source: 'ebl-busbar-minus',
      target: 'ebl-ground',
      sourceHandle: 'minus',
      targetHandle: 'minus',
      length: 0.8,
      crossSection: backbone.crossSection,
    })
  );

  // ── DC-DC-Ladebooster: Starterbatterie → Booster → Sammelschienen ─────────
  if (config.boosterAmps > 0) {
    const spec = boosterCableSpec(config.boosterAmps);
    edges.push(
      makeDcEdge({
        id: 'e-starter-to-booster-plus',
        source: 'ebl-starter-batt',
        target: 'ebl-booster',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        length: 2.5,
        crossSection: spec.crossSection,
        fuseSize: spec.fuseSize,
        fuseType: resolveStarterFuseType(spec.fuseSize, spec.crossSection, 0.2),
        fuseOffset: 0.2,
      }),
      makeDcEdge({
        id: 'e-starter-to-booster-minus',
        source: 'ebl-starter-batt',
        target: 'ebl-booster',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        length: 2.5,
        crossSection: spec.crossSection,
      }),
      makeDcEdge({
        id: 'e-booster-to-busplus',
        source: 'ebl-booster',
        target: 'ebl-busbar-plus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        length: 1.5,
        crossSection: spec.crossSection,
        fuseSize: spec.fuseSize,
        fuseType: resolveHouseFuseType(spec.fuseSize, spec.crossSection, 0.2),
        fuseOffset: 0.2,
      }),
      makeDcEdge({
        id: 'e-booster-to-busminus',
        source: 'ebl-booster',
        target: 'ebl-busbar-minus',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        length: 1.5,
        crossSection: spec.crossSection,
      })
    );
  }

  // ── Solar + MPPT → Sammelschienen ─────────────────────────────────────────
  if (config.solarWp > 0 && solarNode) {
    const mpptCrossSection = config.solarWp >= 350 ? 25 : 16;
    const mpptFuse = config.solarWp >= 350 ? 50 : 40;
    const solarFuseFloor = solarFuseFloorOf(solarNode);
    const solarCrossSection = Math.max(10, crossSectionForFuse(solarFuseFloor) ?? 10);
    const solarFuse = selectFuseSize(solarFuseFloor, solarCrossSection);
    const solarFuseType = selectCatalogFuseType({
      fuseSizeA: solarFuse,
      voltageV: solarVoc,
      prospectiveIkA: solarIsc,
      isSolar: true,
    });
    edges.push(
      makeDcEdge({
        id: 'e-solar-to-mppt-plus',
        source: 'ebl-solar',
        target: 'ebl-mppt',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        length: 4.0,
        crossSection: solarCrossSection,
        edgeDomain: 'Solar',
        fuseSize: solarFuse,
        fuseType: solarFuseType,
        fuseOffset: 0.2,
      }),
      makeDcEdge({
        id: 'e-solar-to-mppt-minus',
        source: 'ebl-solar',
        target: 'ebl-mppt',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        length: 4.0,
        crossSection: solarCrossSection,
        edgeDomain: 'Solar',
      }),
      makeDcEdge({
        id: 'e-mppt-to-busplus',
        source: 'ebl-mppt',
        target: 'ebl-busbar-plus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        length: 1.2,
        crossSection: mpptCrossSection,
        fuseSize: mpptFuse,
        fuseType: resolveHouseFuseType(mpptFuse, mpptCrossSection, 0.2),
        fuseOffset: 0.2,
      }),
      makeDcEdge({
        id: 'e-mppt-to-busminus',
        source: 'ebl-mppt',
        target: 'ebl-busbar-minus',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        length: 1.2,
        crossSection: mpptCrossSection,
      })
    );
  }

  // ── Elektroblock (EBL) an Sammelschienen & 12-V-Bordnetz ──────────────────
  edges.push(
    makeDcEdge({
      id: 'e-busplus-to-ebl',
      source: 'ebl-busbar-plus',
      target: 'ebl-block',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      length: 1.2,
      crossSection: 25,
      fuseSize: 50,
      fuseType: resolveHouseFuseType(50, 25, 0.2),
      fuseOffset: 0.2,
    }),
    makeDcEdge({
      id: 'e-busminus-to-ebl',
      source: 'ebl-busbar-minus',
      target: 'ebl-block',
      sourceHandle: 'minus',
      targetHandle: 'minus',
      length: 1.2,
      crossSection: 25,
    }),
    makeDcEdge({
      id: 'e-ebl-to-load12v-plus',
      source: 'ebl-block',
      target: 'ebl-load-12v',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      length: 2.5,
      crossSection: 6,
      fuseSize: 20,
      fuseType: resolveHouseFuseType(20, 6, 0.2),
      fuseOffset: 0.2,
    }),
    makeDcEdge({
      id: 'e-ebl-to-load12v-minus',
      source: 'ebl-block',
      target: 'ebl-load-12v',
      sourceHandle: 'minus',
      targetHandle: 'minus',
      length: 2.5,
      crossSection: 6,
    })
  );

  // ── 230-V-Landstrom → EBL (mit 30 mA FI/LS) ──────────────────────────────
  if (config.keepShorePower) {
    edges.push(
      makeAcEdge({
        id: 'e-shore-to-ebl-ac',
        source: 'ebl-shore',
        target: 'ebl-block',
        sourceHandle: 'plus',
        targetHandle: 'ac_in',
        length: 2.0,
        protectionKind: 'rcbo',
      })
    );
  }

  // ── Optional: Wechselrichter + 230-V-NVS + 230-V-Steckdosenkreis ──────────
  if (config.inverterWatts > 0) {
    const invSpec = inverterCableSpec(config.inverterWatts);
    edges.push(
      makeDcEdge({
        id: 'e-busplus-to-inverter',
        source: 'ebl-busbar-plus',
        target: 'ebl-inverter',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        length: 1.0,
        crossSection: invSpec.crossSection,
        ...(invSpec.fuseSize !== undefined
          ? {
              fuseSize: invSpec.fuseSize,
              fuseType: resolveHouseFuseType(invSpec.fuseSize, invSpec.crossSection, 0.2),
              fuseOffset: 0.2,
            }
          : {}),
      }),
      makeDcEdge({
        id: 'e-busminus-to-inverter',
        source: 'ebl-busbar-minus',
        target: 'ebl-inverter',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        length: 1.0,
        crossSection: invSpec.crossSection,
      })
    );

    if (useNvs) {
      edges.push(
        makeAcEdge({
          id: 'e-shore-to-nvs',
          source: 'ebl-shore',
          target: 'ebl-nvs',
          sourceHandle: 'plus',
          targetHandle: 'ac_shore_in',
          length: 2.0,
          protectionKind: 'rcbo',
        }),
        makeAcEdge({
          id: 'e-inverter-to-nvs',
          source: 'ebl-inverter',
          target: 'ebl-nvs',
          sourceHandle: 'plus',
          targetHandle: 'ac_inv_in',
          length: 1.5,
          protectionKind: 'rcbo',
        }),
        makeAcEdge({
          id: 'e-nvs-to-load230v',
          source: 'ebl-nvs',
          target: 'ebl-load-230v',
          sourceHandle: 'ac_out',
          targetHandle: 'plus',
          length: 3.0,
          protectionKind: 'mcb',
          fuseSize: 10,
        })
      );
    } else {
      edges.push(
        makeAcEdge({
          id: 'e-inverter-to-load230v',
          source: 'ebl-inverter',
          target: 'ebl-load-230v',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          length: 2.5,
          protectionKind: 'rcbo',
        })
      );
    }
  }

  return {
    nodes,
    edges,
    summary: {
      eblModel: model,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      mainFuseAmps: backbone.fuseSize,
      batteryEnergyWh: Math.round(config.lifepo4CapacityAh * 12.8),
      checklist,
      hasBlockingWarning: checklist.some((item) => item.status === 'error'),
    },
  };
}
