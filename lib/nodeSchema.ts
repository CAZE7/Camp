/**
 * lib/nodeSchema.ts — deklaratives Runtime-Schema für node.data (AUDIT DOM-003, K3, N9).
 *
 * Bisher lebten elektrisch relevante Felder (watts, amps, chemistry, hasRcd, …)
 * untypisiert in `node.data`; das disziplinierte Lesen über `parseQuantity`
 * fing Zahlensmüll zur Laufzeit ab, aber Persistenz/Import tolerierten
 * falsch getippte oder unphysikalische Werte (z. B. `watts: -5` aus einem
 * manipulierten `#plan=`-Link, K3) still. Dieses Modul deklariert die bekannten
 * Felder inkl. Wertebereich je Bauteiltyp zentral und stellt einen Prüflauf
 * bereit, den Persistenz-Migration (`store/slices/persistence.ts`) und
 * Projekt-/Link-Import (`store/projectFile.ts`) anwenden.
 *
 * Regeln (bewusst konservativ, Daten-Integrity vor Komfort):
 * - BEKANNTES Feld mit falschem Laufzeit-Typ oder außerhalb `[min, max]` →
 *   wird ENTFERNT (kaputte Werte nicht durch 0 ersetzen — stillersetzen würde
 *   falsche Pläne plausibel machen; Entfernen fällt auf den dokumentierten
 *   Default der Leseschicht).
 * - UNBEKANNTE Felder bleiben erhalten (Forward-Kompatibilität: neuere
 *   Versionen dürfen ältere Stände lesen, ohne Daten zu verlieren).
 * - Enum-Felder (chemistry, role, kind) prüfen gegen die erlaubten Werte.
 *
 * Kein Zod/Extern-Deps: das Repo führt seine eigene Units-/Typisierungslinie
 * (lib/units.ts) — ein handgerolltes Schema reicht für den deklarativen
 * Anspruch und bleibt auditierbar.
 */

import { DCDC_CONTROL_SIGNALS } from './alternator';
import { EBL_SHUNT_ROUTINGS, EBL_TRENNRELAIS_MODES } from './domain/electroblock';
import {
  INVERTER_LOAD_CATEGORIES,
  INVERTER_SURGE_MULTIPLIER_MAX,
  INVERTER_SURGE_MULTIPLIER_MIN,
} from './inverterSizing';
import { FUSE_TYPES } from './shortCircuit';
import { BOILER_HEAT_SOURCES, WATER_PIPE_TYPES } from './water';

const LOAD_CLASS_VALUES = ['charging', 'sensitive', 'standard', 'safety'] as const;
const NEUTRAL_EARTH_BOND_VALUES = ['always', 'dynamic', 'never'] as const;

export type NodeDataFieldType = 'number' | 'string' | 'boolean' | 'stringArray';

export interface NodeDataFieldSpec {
  type: NodeDataFieldType;
  /** Erlaubte Werte (nur für 'string'). */
  enumValues?: readonly string[];
  /** true = 0/'' ist erlaubt (Zahlen via Number.isFinite geprüft). */
  allowZero?: boolean;
  /** Untere Schranke inklusive (nur für 'number'). */
  min?: number;
  /** Obere Schranke inklusive (nur für 'number'). */
  max?: number;
  /** true = Instanzgebundene Referenz/Kennung; wird beim Klonen/Einfügen entfernt. */
  instanceScoped?: boolean;
}

/** Felder, die JEDE Bauteilart haben darf (CommonNodeData). */
const COMMON_FIELDS: Record<string, NodeDataFieldSpec> = {
  label: { type: 'string' },
  /** Laufende Anlagenkennung (G1, G1.2, …). Anzeige, keine elektrische Größe. */
  designator: { type: 'string', instanceScoped: true },
  /** Kontrollierter Anker des letzten automatischen Starter-Layouts (X-Koordinate). */
  starterAutoLayoutX: {
    type: 'number',
    allowZero: true,
    min: -1_000_000,
    max: 1_000_000,
    instanceScoped: true,
  },
  /** Kontrollierter Anker des letzten automatischen Starter-Layouts (Y-Koordinate). */
  starterAutoLayoutY: {
    type: 'number',
    allowZero: true,
    min: -1_000_000,
    max: 1_000_000,
    instanceScoped: true,
  },
  watts: { type: 'number', allowZero: true, min: 0, max: 100_000 },
  concurrentDevices: { type: 'stringArray', instanceScoped: true },
  continuousPower: { type: 'number', allowZero: true, min: 0, max: 100_000 },
  presetId: { type: 'string' },
  manufacturer: { type: 'string' },
  model: { type: 'string' },
};

const WATER_NODE_FIELDS: Record<string, NodeDataFieldSpec> = {
  ...COMMON_FIELDS,
  kind: { type: 'string', enumValues: WATER_PIPE_TYPES },
  /** Tankvolumen in Litern (Frisch-/Abwassertank). */
  capacityLiters: { type: 'number', allowZero: false, min: 0, max: 2_000 },
  /** Fördermenge der Wasserpumpe in L/min. */
  flowRateLpm: { type: 'number', allowZero: false, min: 0, max: 100 },
  /** Abschaltdruck der Wasserpumpe in bar. */
  cutoffPressureBar: { type: 'number', allowZero: false, min: 0, max: 15 },
  /** Tägliche Laufzeit in Minuten/Tag (für Energiebilanz-Kopplung). */
  dailyDutyMinutes: { type: 'number', allowZero: true, min: 0, max: 1_440 },
  /** Opt-in: Wasserpumpe oder E-Boiler in die elektrische Energiebilanz übernehmen. */
  syncToEnergyBalance: { type: 'boolean' },
  /** Boiler-Speichervolumen in Litern. */
  boilerVolumeLiters: { type: 'number', allowZero: false, min: 0, max: 200 },
  /** Wärmequelle des Boilers (12 V, 230 V, Gas, Diesel, Motorwärme, Kombi). */
  boilerHeatSource: { type: 'string', enumValues: BOILER_HEAT_SOURCES },
  /** Maximal zulässiger Betriebsdruck in bar (z. B. Boiler-Druckgrenze). */
  maxPressureBar: { type: 'number', allowZero: false, min: 0, max: 15 },
  /** Frostschutz-Entleerungsstatus (automatisches/aktives Frostschutzventil). */
  frostDrainProtected: { type: 'boolean' },
};

const ROOF_NODE_FIELDS: Record<string, NodeDataFieldSpec> = {
  ...COMMON_FIELDS,
  width: { type: 'number', allowZero: true, min: 0, max: 50_000 },
  height: { type: 'number', allowZero: true, min: 0, max: 50_000 },
  isInvalid: { type: 'boolean' },
  isOverlapping: { type: 'boolean' },
  rows: { type: 'number', min: 1, max: 100 },
};

export const BATTERY_CHEMISTRIES = ['LiFePO4', 'AGM', 'Gel', 'Blei'] as const;

/**
 * Deklarative Feldtabelle je Bauteiltyp — Spiegel von
 * components/nodes/types.ts (NodeDataRegistry). Änderungen dort gehören
 * hierher (Test nodeSchema.test.ts hält die Feldnamen synchron, soweit
 * elektrisch relevant).
 */
export const NODE_DATA_SCHEMA: Record<string, Record<string, NodeDataFieldSpec>> = {
  battery: {
    ...COMMON_FIELDS,
    capacity: { type: 'number', allowZero: true, min: 0, max: 100_000 },
    chemistry: {
      type: 'string',
      enumValues: BATTERY_CHEMISTRIES,
    },
    nominalVoltage: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    role: { type: 'string', enumValues: ['starter', 'house'] },
    hasInternalBms: { type: 'boolean' },
    hasExternalBms: { type: 'boolean' },
    bmsContinuousDischarge: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    bmsPeakDischarge: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    bmsContinuousCharge: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    // AUDIT DOM-002: Batterie-Innenwiderstand (mΩ, Datenblatt) — schlägt
    // die Chemie-Faustformel in lib/shortCircuit.ts.
    internalResistance: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    // DOM-002-Nachpflege: Peukert-Exponent (k ≥ 1, Datenblatt) — schlägt den
    // Chemie-Faustwert in lib/peukert.ts.
    peukertExponent: { type: 'number', min: 1, max: 2 },
    // ── V2: EXPLIZITES BANK-MODELL (lib/electricalGraph/batteryBank.ts) ──
    /** Zugehörigkeit zu einer Batteriebank (frei wählbarer Name). */
    bankId: { type: 'string', instanceScoped: true },
    /** Verschaltung der Bank. Fehlt sie bei mehreren Akkus: Rückfrage. */
    bankTopology: {
      type: 'string',
      enumValues: ['single', 'series', 'parallel', 'series-parallel'],
      instanceScoped: true,
    },
    /** Stränge in Reihe (nur `series-parallel`). */
    bankSeries: { type: 'number', min: 1, max: 64, instanceScoped: true },
    /** Parallele Stränge (nur `series-parallel`). */
    bankParallel: { type: 'number', min: 1, max: 64, instanceScoped: true },
    /** Nennstrom der Lichtmaschine in A (nur Starterbatterie). */
    alternatorAmps: { type: 'number', allowZero: false, min: 0, max: 1_000 },
    /** Fahrzeug-Grundlast in A (Default 20 A bei Auslassung). */
    vehicleBaseLoadAmps: { type: 'number', allowZero: true, min: 0, max: 500 },
    /** Intelligente Lichtmaschine (Euro 6 / Rekuperation). */
    smartAlternator: { type: 'boolean' },
  },
  powerstation: {
    ...COMMON_FIELDS,
    capacityWh: { type: 'number', allowZero: true, min: 0, max: 100_000 },
    chemistry: {
      type: 'string',
      enumValues: BATTERY_CHEMISTRIES,
    },
    nominalVoltage: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    maxPvVoltage: { type: 'number', allowZero: true, min: 0, max: 1_500 },
    maxPvIsc: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    maxDcInAmps: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    maxDcOutAmps: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    surgePower: { type: 'number', allowZero: true, min: 0, max: 100_000 },
    idleWatts: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    efficiency: { type: 'number', allowZero: true, min: 0, max: 100 },
    neutralEarthBond: { type: 'string', enumValues: NEUTRAL_EARTH_BOND_VALUES },
    hasRcd: { type: 'boolean' },
    rcdType: { type: 'string', enumValues: ['AC', 'A', 'F', 'B'] },
    rcdProofNoSmoothDc: { type: 'boolean' },
    hasTransferSwitch: { type: 'boolean' },
    transferSwitchAmps: { type: 'number', allowZero: false, min: 0, max: 1_000 },
    acInputLimitAmps: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    chargerAmps: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    chargerEfficiency: { type: 'number', min: 1, max: 100 },
    hours: { type: 'number', allowZero: true, min: 0, max: 24 },
    shoreHours: { type: 'number', allowZero: true, min: 0, max: 24 },
    acSourceId: { type: 'string', instanceScoped: true },
  },
  busbar: {
    ...COMMON_FIELDS,
    role: { type: 'string', enumValues: ['positive', 'negative', 'dual'] },
    rating: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    fused: { type: 'boolean' },
    fuseSlots: { type: 'number', min: 1, max: 24 },
    branchFuseRating: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    fuseType: { type: 'string', enumValues: FUSE_TYPES },
    fuseBreakingCapacity: { type: 'number', allowZero: false, min: 0, max: 1_000_000 },
    fuseMaxVoltageV: { type: 'number', allowZero: false, min: 0, max: 1_500 },
  },
  fusedBusbar: {
    ...COMMON_FIELDS,
    rating: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    slot1Rating: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    slot1FuseType: { type: 'string', enumValues: FUSE_TYPES },
    slot1Label: { type: 'string' },
    slot1MaxVoltageV: { type: 'number', allowZero: false, min: 0, max: 1_500 },
    slot1BreakingCapacityA: { type: 'number', allowZero: false, min: 0, max: 1_000_000 },
    slot2Rating: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    slot2FuseType: { type: 'string', enumValues: FUSE_TYPES },
    slot2Label: { type: 'string' },
    slot2MaxVoltageV: { type: 'number', allowZero: false, min: 0, max: 1_500 },
    slot2BreakingCapacityA: { type: 'number', allowZero: false, min: 0, max: 1_000_000 },
    slot3Rating: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    slot3FuseType: { type: 'string', enumValues: FUSE_TYPES },
    slot3Label: { type: 'string' },
    slot3MaxVoltageV: { type: 'number', allowZero: false, min: 0, max: 1_500 },
    slot3BreakingCapacityA: { type: 'number', allowZero: false, min: 0, max: 1_000_000 },
    slot4Rating: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    slot4FuseType: { type: 'string', enumValues: FUSE_TYPES },
    slot4Label: { type: 'string' },
    slot4MaxVoltageV: { type: 'number', allowZero: false, min: 0, max: 1_500 },
    slot4BreakingCapacityA: { type: 'number', allowZero: false, min: 0, max: 1_000_000 },
  },
  fuse: {
    ...COMMON_FIELDS,
    rating: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    fuseType: { type: 'string', enumValues: FUSE_TYPES },
    i2A: { type: 'number', allowZero: false, min: 0, max: 100_000 },
    fuseBreakingCapacity: { type: 'number', allowZero: false, min: 0, max: 1_000_000 },
    fuseMaxVoltageV: { type: 'number', allowZero: false, min: 0, max: 1_500 },
  },
  mainSwitch: { ...COMMON_FIELDS, rating: { type: 'number', allowZero: true, min: 0, max: 10_000 } },
  charger: {
    ...COMMON_FIELDS,
    amps: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    efficiency: { type: 'number', allowZero: true, min: 0, max: 100 },
  },
  mpptController: {
    ...COMMON_FIELDS,
    amps: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    efficiency: { type: 'number', allowZero: true, min: 0, max: 100 },
    maxPvVoltage: { type: 'number', allowZero: true, min: 0, max: 1_500 },
    maxPvIsc: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    startupVoltageOffset: { type: 'number', allowZero: true, min: 0, max: 100 },
  },
  dcdcCharger: {
    ...COMMON_FIELDS,
    amps: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    efficiency: { type: 'number', allowZero: true, min: 0, max: 100 },
    /** Nenn-Ausgangsspannung des DC-DC-Wandlers in V (z. B. 12, 24 oder 48 V) für batterielose Ausgangsinseln. */
    outputVoltageV: { type: 'number', allowZero: false, min: 0, max: 1_000 },
    hours: { type: 'number', allowZero: true, min: 0, max: 24 },
    /** Steuersignal zur Motorlauferkennung (D+, IGN/Klemme 15, Spannungserkennung, keines). */
    controlSignal: { type: 'string', enumValues: DCDC_CONTROL_SIGNALS },
    /** Hersteller-/Preset-Hinweis zur D+/IGN-Anforderung (z. B. bei Euro 6). */
    dplusRequirement: { type: 'string' },
  },
  acBatteryCharger: {
    ...COMMON_FIELDS,
    amps: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    efficiency: { type: 'number', allowZero: true, min: 0, max: 100 },
    /** Speisende 230-V-Quelle (s. consumer230v.acSourceId). */
    acSourceId: { type: 'string', instanceScoped: true },
    hours: { type: 'number', allowZero: true, min: 0, max: 24 },
  },
  consumer: {
    ...COMMON_FIELDS,
    hours: { type: 'number', allowZero: true, min: 0, max: 24 },
    loadClass: { type: 'string', enumValues: LOAD_CLASS_VALUES },
    unswitched: { type: 'boolean' },
  },
  consumer230v: {
    ...COMMON_FIELDS,
    hours: { type: 'number', allowZero: true, min: 0, max: 24 },
    loadClass: { type: 'string', enumValues: LOAD_CLASS_VALUES },
    loadCategory: { type: 'string', enumValues: INVERTER_LOAD_CATEGORIES },
    surgeMultiplier: {
      type: 'number',
      min: INVERTER_SURGE_MULTIPLIER_MIN,
      max: INVERTER_SURGE_MULTIPLIER_MAX,
    },
    acSourceId: { type: 'string', instanceScoped: true },
  },
  inverter: {
    ...COMMON_FIELDS,
    efficiency: { type: 'number', allowZero: true, min: 0, max: 100 },
    systemVoltageV: { type: 'number', allowZero: false, min: 0, max: 1_000 },
    nominalVoltage: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    surgePower: { type: 'number', allowZero: true, min: 0, max: 100_000 },
    hasRcd: { type: 'boolean' },
    rcdType: { type: 'string', enumValues: ['AC', 'A', 'F', 'B'] },
    rcdProofNoSmoothDc: { type: 'boolean' },
    neutralEarthBond: { type: 'string', enumValues: NEUTRAL_EARTH_BOND_VALUES },
    idleWatts: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    hours: { type: 'number', allowZero: true, min: 0, max: 24 },
    shoreHours: { type: 'number', allowZero: true, min: 0, max: 24 },
    /** Landstrom-Quelle am AC-Eingang (s. consumer230v.acSourceId). */
    acSourceId: { type: 'string', instanceScoped: true },
    chargerAmps: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    chargerEfficiency: { type: 'number', allowZero: true, min: 0, max: 100 },
    hasTransferSwitch: { type: 'boolean' },
    transferSwitchAmps: { type: 'number', allowZero: false, min: 0, max: 1_000 },
    acInputLimitAmps: { type: 'number', allowZero: true, min: 0, max: 1_000 },
  },
  shorePower: {
    ...COMMON_FIELDS,
    hasRcd: { type: 'boolean' },
    rcdType: { type: 'string', enumValues: ['AC', 'A', 'F', 'B'] },
    rating: { type: 'number', allowZero: true, min: 0, max: 10_000 },
    systemForm: { type: 'string', enumValues: ['TN-S', 'TN-C', 'TT', 'IT'] },
    acCurrentA: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    prospectiveIkA: { type: 'number', allowZero: true, min: 0, max: 100_000 },
  },
  transferSwitch: {
    ...COMMON_FIELDS,
    transferSwitchAmps: { type: 'number', allowZero: false, min: 0, max: 1_000 },
    interlocked: { type: 'boolean' },
  },
  electroblock: {
    ...COMMON_FIELDS,
    eblModel: { type: 'string' },
    amps: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    efficiency: { type: 'number', allowZero: true, min: 0, max: 100 },
    hasInternalTrennrelais: { type: 'boolean' },
    trennrelaisDisabled: { type: 'boolean' },
    trennrelaisMode: { type: 'string', enumValues: EBL_TRENNRELAIS_MODES },
    hasInternalShunt: { type: 'boolean' },
    shuntRouting: { type: 'string', enumValues: EBL_SHUNT_ROUTINGS },
    acSourceId: { type: 'string', instanceScoped: true },
    hours: { type: 'number', allowZero: true, min: 0, max: 24 },
    shoreHours: { type: 'number', allowZero: true, min: 0, max: 24 },
  },
  solar: {
    ...COMMON_FIELDS,
    voltage: { type: 'number', allowZero: true, min: 0, max: 1_500 },
    vmp: { type: 'number', allowZero: true, min: 0, max: 1_500 },
    amps: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    voc: { type: 'number', allowZero: true, min: 0, max: 1_500 },
    isc: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    // Bruch pro Kelvin (−0,0035 = −0,35 %/K; Alt-Importe bis −2 %/K), negativ — AUDIT S1.
    tempCoefficient: { type: 'number', min: -2, max: 0 },
  },
  roofSolar: {
    ...ROOF_NODE_FIELDS,
    vmp: { type: 'number', allowZero: true, min: 0, max: 1_500 },
    voc: { type: 'number', allowZero: true, min: 0, max: 1_500 },
    isc: { type: 'number', allowZero: true, min: 0, max: 1_000 },
    tempCoefficient: { type: 'number', min: -2, max: 0 },
  },
  roofWindow: { ...ROOF_NODE_FIELDS },
  roofBackground: { ...ROOF_NODE_FIELDS },
  shunt: {
    ...COMMON_FIELDS,
    rating: { type: 'number', allowZero: true, min: 0, max: 10_000 },
  },
  ground: { ...COMMON_FIELDS },
  conduit: {
    ...COMMON_FIELDS,
    conduitType: { type: 'string' },
    assignedEdges: { type: 'stringArray', instanceScoped: true },
  },
  freshWaterTank: { ...WATER_NODE_FIELDS },
  grayWaterTank: { ...WATER_NODE_FIELDS },
  pump: { ...WATER_NODE_FIELDS },
  accumulator: { ...WATER_NODE_FIELDS },
  preFilter: { ...WATER_NODE_FIELDS },
  boiler: { ...WATER_NODE_FIELDS },
  mixingValve: { ...WATER_NODE_FIELDS },
  drinkingFilter: { ...WATER_NODE_FIELDS },
  frostDrain: { ...WATER_NODE_FIELDS },
  sink: { ...WATER_NODE_FIELDS },
  shower: { ...WATER_NODE_FIELDS },
};

export const KNOWN_NODE_TYPES: ReadonlySet<string> = new Set(Object.keys(NODE_DATA_SCHEMA));

export function isKnownNodeType(nodeType: unknown): nodeType is string {
  return typeof nodeType === 'string' && KNOWN_NODE_TYPES.has(nodeType);
}

function fieldIsValid(value: unknown, spec: NodeDataFieldSpec): boolean {
  switch (spec.type) {
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return false;
      if (spec.allowZero === false && value === 0) return false;
      if (spec.min !== undefined && value < spec.min) return false;
      if (spec.max !== undefined && value > spec.max) return false;
      return true;
    }
    case 'string':
      if (typeof value !== 'string') return false;
      if (spec.enumValues && !spec.enumValues.includes(value)) return false;
      return true;
    case 'boolean':
      return typeof value === 'boolean';
    case 'stringArray':
      return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
    default:
      return false;
  }
}

export interface NumericFieldBounds {
  readonly min: number | undefined;
  readonly max: number | undefined;
  readonly allowZero: boolean;
}

export function getNumericFieldBounds(
  nodeType: string | null | undefined,
  field: string
): NumericFieldBounds | null {
  const fieldSpec = nodeType ? NODE_DATA_SCHEMA[nodeType]?.[field] : undefined;
  if (!fieldSpec || fieldSpec.type !== 'number') return null;
  return {
    min: fieldSpec.min,
    max: fieldSpec.max,
    allowZero: fieldSpec.allowZero !== false,
  };
}

export function isNodeDataFieldValid(
  nodeType: string | null | undefined,
  field: string,
  value: unknown
): boolean {
  if (value === undefined) return true;
  const fieldSpec = nodeType ? NODE_DATA_SCHEMA[nodeType]?.[field] : undefined;
  if (!fieldSpec) return true;
  return fieldIsValid(value, fieldSpec);
}

/**
 * Prüft/entfernt bekannte Felder mit falschem Typ oder außerhalb `[min, max]` aus node.data.
 * Rückgabe: bereinigte Datenkopie + Namen der entfernten Felder (für Logs/Tests).
 * Unbekannte Felder und unbekannte Bauteiltypen bleiben unangetastet.
 */
export function sanitizeNodeDataBySchema(
  nodeType: string | null | undefined,
  data: Record<string, unknown>
): { data: Record<string, unknown>; removedFields: string[] } {
  const spec = nodeType ? NODE_DATA_SCHEMA[nodeType] : undefined;
  if (!spec) return { data, removedFields: [] };
  const removedFields: string[] = [];
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    const fieldSpec = spec[key];
    if (fieldSpec && value !== undefined && !fieldIsValid(value, fieldSpec)) {
      removedFields.push(key);
      continue;
    }
    out[key] = value;
  }
  return { data: out, removedFields };
}

/**
 * Entfernt alle im Schema mit `instanceScoped: true` markierten Felder aus einer
 * `node.data`-Kopie (z. B. beim Duplizieren/Einfügen), ohne das Eingabeobjekt zu
 * mutieren. Hardware-Eigenschaften und unbekannte Felder bleiben erhalten.
 */
export function stripInstanceScopedNodeData(
  nodeType: string | null | undefined,
  data: Record<string, unknown>
): Record<string, unknown> {
  const spec = (nodeType ? NODE_DATA_SCHEMA[nodeType] : undefined) ?? COMMON_FIELDS;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (spec[key]?.instanceScoped) continue;
    out[key] = value;
  }
  return out;
}
