/**
 * Stückliste (BOM) als reine Funktion über einen Planstand.
 *
 *  - `buildBom` rechnet aus EINEM übergebenen Snapshot (Knoten, Kanten,
 *    Wasserstrecken). Dialog, CSV, JSON und Druckbericht nutzen genau dieses
 *    Ergebnis.
 *  - Die Routenlänge kommt über eine injizierte Funktion (Standard: Route-Store),
 *    damit Tests ohne globalen Zustand auskommen.
 *  - `bomToCsv` schreibt je Zeile den Planstand (Fingerprint) und den
 *    Dokumentstatus. So lässt sich eine exportierte Liste eindeutig dem Plan
 *    zuordnen, aus dem sie stammt.
 */
import type { Edge, Node } from '@xyflow/react';
import { relevantCumulativeDrop, type VoltageDropDomain } from '../../../lib/autoWire/sizing';
import { handlePolarity } from '../../../lib/domain/connectionPolicy';
import { resolveFusedBusbarPlusSlotForEdge } from '../../../lib/domain/fusedBusbar';
import type { HandleDomainValue, HandleType } from '../../../lib/domain/handleDomains';
import { analyzeConduitAssignments, estimateConduitLength } from '../../../lib/conduitAssignments';
import {
  formatHandlePolarityLabel,
  formatTerminalLabel,
  formatWireId,
  resolveTerminalSpec,
  studBoltSortOrder,
  terminalBucketKey,
  terminalKindSortOrder,
  type StudBoltSize,
  type TerminalKind,
  type TerminalSpec,
} from '../../../lib/domain/terminals';
import { getCableCurrents, type CableCurrentModel } from '../../../lib/electricalGraph/currentFlow';
import type { DcVoltageIslandModel } from '../../../lib/electricalGraph/dcVoltageIslands';
import { summarizeHouseBankCapacity } from '../../../lib/electricalGraph/houseBankCapacity';
import { calculateEnergyBalance } from '../../../lib/energyBalance';
import { isFuseTypeRatedForCurrent, isFuseTypeRatedForVoltage } from '../../../lib/shortCircuit';
import {
  DEFAULT_SOLAR_REGION_ID,
  defaultMonthForSeason,
  isSolarMonth,
  isSolarRegionId,
  type SolarMonth,
  type SolarRegionId,
} from '../../../lib/solarIrradiance';
import type { PlannerError } from '../../../lib/planner/plannerError';
import { PX_PER_METER, volts } from '../../../lib/units';
import { getSystemVoltage, isStarterBatteryNode } from '../../../lib/vde-standards';
import {
  resolveWaterPipeType,
  WATER_PIPE_TYPE_LABELS,
  WATER_VERIFICATION_SCOPE_SHORT,
  type WaterPipeType,
} from '../../../lib/water';
import type { CableEdgeData } from '../../edges/CableEdge';
import { getCableRoute } from '../../edges/utils/cableRouteStore';
import { evaluateCableEdge, hasVoltageDropError } from '../../edges/utils/voltageDrop';
import { designatorMapFor, resolvedDesignator } from '../../nodes/designatorModel';
import { formatDeNumber, formatFixedComma } from '../../nodes/formatNumber';
import { loadCustomPresets, type CustomHardwarePreset } from '../../../lib/domain/customPresets';
import { compareNodeToPreset, getComponentSpec } from '../../registry';
import { collectProtectionSummary, isSolarNode, summarizeSolarNodes } from './planSummary';
import { getDisplaySystemVoltage, normalizeDisplayVoltage } from './systemVoltageLabel';

/** Woher eine Stücklisten-Länge kommt (AUDIT L1). */
export type LengthSource = 'stored' | 'assumed' | 'routed' | 'fallback';

const DC_CHARGER_NODE_TYPES = new Set(['mpptController', 'dcdcCharger', 'acBatteryCharger']);
const DC_CHARGER_TARGET_NODE_TYPES = new Set(['battery', 'busbar', 'fusedBusbar', 'mainSwitch', 'fuse']);

/**
 * Ab welcher relativen Abweichung zwei Längenquellen als widersprüchlich
 * gelten. 10 % deckt Rundung und kleine Maßunterschiede ab; darüber ist es
 * ein echter Widerspruch zwischen Planzeichnung und Eintrag.
 */
export const LENGTH_DIVERGENCE_TOLERANCE = 0.1;

/** Platzhalterlängen (nur wenn weder Eintrag noch Route vorliegt), in Metern. */
export const FALLBACK_CABLE_METERS = 1;
export const FALLBACK_PIPE_METERS = 2;

export interface EdgeLength {
  /** Für den Materialbedarf verwendete Länge in Metern. */
  meters: number;
  source: LengthSource;
  storedM?: number;
  routedM?: number;
}

/** Eine Längen-Annahme, die die Stückliste dem Nutzer schuldet. */
export interface LengthAssumption {
  /** Betroffene Strecke (Klartext, z. B. „Batterie → Sicherungskasten“). */
  label: string;
  meters: number;
  source: LengthSource;
  storedM?: number;
  routedM?: number;
}

/** Sicherungseinsatz oder AC-Schutzorgan in der Stückliste (M5). */
export interface BomFuseEntry {
  key: string;
  label: string;
  ratingA: number;
  fuseType: string;
  count: number;
}

/** Kabelschuhe / Aderendhülsen direkt aus den Kabelplan-Leitungsenden abgeleitet (M5). */
export interface BomCableLugEntry {
  key?: string;
  crossSection: string;
  label: string;
  count: number;
  kind?: TerminalKind;
  bolt?: StudBoltSize;
}

/** Ergänzendes Installationsmaterial für einen vollständigen Aufbau (M5). */
export interface BomRecommendedEntry {
  id: string;
  label: string;
  count: number;
  reason: string;
}

/** Wasserleitung gruppiert nach Leitungstyp (fresh/hot/gray) und Innendurchmesser. */
export interface BomWaterPipeEntry {
  key: string;
  pipeType: WaterPipeType;
  innerDiameterMm: number | null;
  meters: number;
  segmentCount: number;
  label: string;
}

/** Schlauchschellen und Anschluss-Fittings passend zum Leitungsdurchmesser. */
export interface BomWaterFittingEntry {
  innerDiameterMm: number | null;
  clampCount: number;
  fittingCount: number;
  label: string;
}

/** Nach Rohrtyp gruppierte Leerrohrposition in der Stückliste. */
export interface BomConduitEntry {
  key: string;
  conduitType: string | null;
  label: string;
  count: number;
  estimatedLengthM: number | null;
  lengthSource: 'assigned-cables' | 'missing';
}

/** Nach Hersteller/Modell gruppierte Bauteilposition in der Stückliste. */
export interface BomComponentItem {
  key: string;
  type: string;
  label: string;
  purpose: string;
  manufacturer?: string;
  model?: string;
  presetId?: string;
  /** `true`, wenn der Knoten elektrisch von seinem Ursprungs-Preset abweicht. */
  customized?: boolean;
  count: number;
}

/** Eine Leitung im Punkt-zu-Punkt-Kabelplan mit Anschlüssen und Spannungsfall. */
export interface CableScheduleRow {
  wireId: string;
  edgeId: string;
  fromNodeId: string;
  fromLabel: string;
  fromDesignator?: string;
  fromPolarity?: string;
  toNodeId: string;
  toLabel: string;
  toDesignator?: string;
  toPolarity?: string;
  domain: 'DC_12V' | 'AC_230V' | 'Solar';
  displayVoltageV?: number;
  voltageUnverifiable?: boolean;
  currentA: number;
  lengthM: number;
  lengthSource: LengthSource;
  lengthIsAssumption: boolean;
  crossSectionMm2: number;
  recommendedCrossSectionMm2: number;
  undersized: boolean;
  voltageDropPercent: number | null;
  hasDropError: boolean;
  fuseLabel: string;
  fuseSizeA?: number;
  fuseType?: string;
  fromTermination: string;
  toTermination: string;
  fromTerminal?: TerminalSpec;
  toTerminal?: TerminalSpec;
  terminationSummary: string;
  hasWarning: boolean;
  warningReason?: string;
  hasHint?: boolean;
  hintReason?: string;
}

export interface BomData {
  /** Anzeige-Systemspannung (12 / 24 / 48 V) aus `getDisplaySystemVoltage`. */
  systemVoltageV?: number;
  /** Anzahl je Bauteiltyp. */
  counts: Record<string, number>;
  /** Nach Hersteller/Modell bzw. Typ gruppierte Bauteilpositionen. */
  componentItems?: BomComponentItem[];
  /** Summe der gezeichneten DC-Einzelader-Längen (m) je Querschnitt (mm²). */
  cableLengths: Record<string, number>;
  /** Summe der 230-V-Mantelleitungen (3-adrig L/N/PE, m) je Querschnitt (mm², M10). */
  acCableLengths?: Record<string, number>;
  /** Ergänzte Minus-Rückleitungen (m) für einpolig gezeichnete DC-Zweige bei Sammelschienen-Rückführung (M10). */
  dcReturnLengths?: Record<string, number>;
  /** Anzahl einpolig gezeichneter DC-Geräte mit Rückführung über Fahrzeugmasse statt zweiter Vollstrecke (M10). */
  chassisGroundReturnCount?: number;
  /** Summe der Wasserleitungslängen (m) je Rohrtyp. */
  pipeLengths: Record<string, number>;
  /** Wasserleitungen gruppiert nach Leitungstyp (fresh/hot/gray) und Innendurchmesser. */
  waterPipes?: BomWaterPipeEntry[];
  /** Schlauchschellen und Fittings je Leitungsdurchmesser. */
  waterFittings?: BomWaterFittingEntry[];
  /** Nach Rohrtyp gruppierte Leerrohre mit abgeleiteter Längenannahme. */
  conduits?: BomConduitEntry[];
  /** Längen, die nicht aus dem Plan selbst stammen oder sich widersprechen. */
  lengthAssumptions: LengthAssumption[];
  /** Benötigte Sicherungseinsätze und Schutzorgane nach Bauform und Nennstrom (M5). */
  fuses?: BomFuseEntry[];
  /** Rohrkabelschuhe und Aderendhülsen je Querschnitt (M5). */
  cableLugs?: BomCableLugEntry[];
  /** Empfohlenes Installationszubehör wie Batterie-Hauptschalter (M5). */
  recommendedItems?: BomRecommendedEntry[];
  /** Punkt-zu-Punkt-Kabelplan aller elektrischen Leitungen mit Kabel-ID und Anschlüssen. */
  cableSchedule?: CableScheduleRow[];
}

export interface BomInput {
  nodes: readonly Node[];
  edges: readonly Edge<CableEdgeData>[];
  waterNodes: readonly Node[];
  waterEdges: readonly Edge[];
  /** Optionale nutzerdefinierte Hardware-Modelle für den Drift-Vergleich (`custom-*`). */
  customPresets?: readonly CustomHardwarePreset[];
}

export type RouteLookup = (edgeId: string) => { length: number } | undefined;

/** Sortiert Leitungs-Querschnitte numerisch aufsteigend (1,5 → 2,5 → 4 → … → 70 mm², M5). */
export function sortedCableEntries(cableLengths: Record<string, number>): Array<[string, number]> {
  return Object.entries(cableLengths).sort(([a], [b]) => Number(a) - Number(b));
}

/** Formatiert eine Querschnitts-Stufe mit deutschem Dezimalkomma (N1). */
export function formatCrossSectionDe(crossSection: string | number): string {
  return String(crossSection).replace('.', ',');
}

/** Formatiert eine Querschnitts-Zelle für den CSV-Export über `formatDeNumber` mit sicherem Fallback. */
function formatCsvCrossSection(crossSection: string | number): string {
  if (typeof crossSection === 'number') return formatDeNumber(crossSection, 1);
  const trimmed = crossSection.trim();
  if (trimmed === '') return '';
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? formatDeNumber(parsed, 1) : formatCrossSectionDe(crossSection);
}

/** Formatiert einen Kabelplan-Endpunkt inkl. Betriebsmittelkennzeichen und Polarität. */
export function formatScheduleEndpoint(label: string, designator?: string, polarity?: string): string {
  const withDesignator = designator ? `${designator} ${label}` : label;
  return polarity ? `${withDesignator} (${polarity})` : withDesignator;
}

const FUSE_TYPE_LABELS: Readonly<Record<string, { label: string; order: number }>> = {
  'ul248-classT': { label: 'Class-T-Sicherung', order: 1 },
  classT: { label: 'Class-T-Sicherung', order: 1 },
  mega: { label: 'MEGA-Streifensicherung', order: 2 },
  anl: { label: 'ANL-Streifensicherung', order: 3 },
  mrbf: { label: 'MRBF-Polsicherung', order: 4 },
  midi: { label: 'MIDI-Streifensicherung', order: 5 },
  'iec60269-gpv': { label: 'gPV-PV-Sicherung (10×38 mm)', order: 6 },
  gpv: { label: 'gPV-PV-Sicherung (10×38 mm)', order: 6 },
  ato: { label: 'ATO-Flachsicherung', order: 7 },
  'dc-unspecified': { label: 'DC-Sicherung (Bauform nach Datenblatt)', order: 8 },
  rcbo: { label: 'FI/LS-Schalter (RCBO, 2-polig, ≤ 30 mA)', order: 9 },
  mcb: { label: 'LS-Schalter (2-polig)', order: 10 },
};

function fuseTypeMeta(fuseType: string): { label: string; order: number } {
  return FUSE_TYPE_LABELS[fuseType] ?? { label: `Sicherung (${fuseType})`, order: 11 };
}

/**
 * Bestimmt die Standard-Sicherungsbauform für DC-Sicherungen, wenn am Bauteil
 * oder an der Kante keine explizite `fuseType` gepflegt ist:
 * - Solar-Zweig mit 1–30 A (und passender Spannung): gPV (`gpv`, 10×38 mm PV-Zylindersicherung bis 1 000 V DC)
 * - ≥ 125 A: Class T (`ul248-classT`), sofern Katalog-Strom- (100–400 A) und Spannungsgrenze (≤ 160 V DC) passen
 * - Systemspannung > 32 V: MRBF (`mrbf`, 30–300 A, ≤ 58 V DC) bzw. Class T (`ul248-classT`, 100–400 A, ≤ 160 V DC);
 *   passt keine Standard-Bauform für Spannung und Nennstrom, folgt neutral `dc-unspecified`
 * - ≤ 32 V und > 40 A: MIDI (`midi`)
 * - ≤ 32 V und ≤ 40 A: ATO (`ato`)
 */
export function resolveDefaultDcFuseType(
  explicitFuseType: unknown,
  ratingA: number,
  systemVoltageV?: number,
  isSolar = false
): string {
  if (typeof explicitFuseType === 'string' && explicitFuseType !== '') {
    return explicitFuseType;
  }
  const hasSystemVoltage =
    typeof systemVoltageV === 'number' && Number.isFinite(systemVoltageV) && systemVoltageV > 0;
  const classTFits =
    isFuseTypeRatedForCurrent('classT', ratingA) &&
    (!hasSystemVoltage || isFuseTypeRatedForVoltage('classT', systemVoltageV));

  if (
    isSolar &&
    isFuseTypeRatedForCurrent('gpv', ratingA) &&
    (!hasSystemVoltage || isFuseTypeRatedForVoltage('gpv', systemVoltageV))
  ) {
    return 'gpv';
  }
  if (ratingA >= 125) {
    return classTFits ? 'ul248-classT' : 'dc-unspecified';
  }
  if (hasSystemVoltage && systemVoltageV > 32) {
    if (isFuseTypeRatedForVoltage('mrbf', systemVoltageV) && isFuseTypeRatedForCurrent('mrbf', ratingA)) {
      return 'mrbf';
    }
    if (classTFits) {
      return 'ul248-classT';
    }
    return 'dc-unspecified';
  }
  if (ratingA > 40) return 'midi';
  return 'ato';
}

/**
 * Kabellänge einer Kante für die Stückliste.
 *
 *  - Eine vom Nutzer eingetragene Länge gewinnt immer. Die Abweichung zur
 *    Route wird weiterhin gemeldet (`lengthsDiverge`), still überschrieben
 *    wird nichts.
 *  - Nur bei einer Planungsannahme (AutoWire, `isAssumption`) bleibt die
 *    konservative größere Länge — eine Annahme darf nicht zu knapp sein.
 *  - Fehlt beides, bleibt die Platzhalterlänge — ausdrücklich als Annahme.
 */
export function edgeLengthOf(
  routedPx: number | undefined,
  stored: unknown,
  fallback: number,
  isAssumption = false
): EdgeLength {
  const storedM = typeof stored === 'number' && Number.isFinite(stored) && stored >= 0 ? stored : undefined;
  const routedM = routedPx !== undefined ? routedPx / PX_PER_METER : undefined;

  if (storedM !== undefined && routedM !== undefined) {
    if (!isAssumption) return { meters: storedM, source: 'stored', storedM, routedM };
    return {
      meters: Math.max(storedM, routedM),
      source: storedM >= routedM ? 'assumed' : 'routed',
      storedM,
      routedM,
    };
  }
  if (storedM !== undefined) return { meters: storedM, source: isAssumption ? 'assumed' : 'stored', storedM };
  if (routedM !== undefined) return { meters: routedM, source: 'routed', routedM };
  return { meters: fallback, source: 'fallback' };
}

/** Zwei Längenquellen widersprechen sich messbar? */
export function lengthsDiverge(length: EdgeLength): boolean {
  if (length.storedM === undefined || length.routedM === undefined) return false;
  const larger = Math.max(length.storedM, length.routedM);
  if (larger === 0) return false;
  const smaller = Math.min(length.storedM, length.routedM);
  return (larger - smaller) / larger > LENGTH_DIVERGENCE_TOLERANCE;
}

/**
 * Bauteil-Bezeichnungen kommen aus der Registry (K4). Unbekannte Typen (z. B.
 * aus einem alten gespeicherten Plan) bekommen einen ehrlichen Platzhalter.
 */
export function componentTypeInfo(type: string): { label: string; purpose: string } {
  if (type === 'inlineFuseHolder') {
    return {
      label: 'Sicherungshalter (Einzelsicherung)',
      purpose: 'Nimmt Hochstrom- oder Einzelsicherungen (z. B. Class T, MIDI, MEGA) nahe der Quelle auf.',
    };
  }
  if (type.startsWith('mainSwitch:')) {
    const ratingLabel = type.slice('mainSwitch:'.length);
    const spec = getComponentSpec('mainSwitch');
    return {
      label: `${spec?.label ?? 'Batterie-Hauptschalter'} (${ratingLabel})`,
      purpose: spec?.purpose ?? 'Trennt das Bordnetz zentral hinter der Hauptsicherung von der Batterie.',
    };
  }
  if (type.startsWith('conduit:')) {
    const conduitType = type.slice('conduit:'.length);
    const spec = getComponentSpec('conduit');
    return {
      label: `${spec?.label ?? 'Leerrohr'} (${conduitType})`,
      purpose: spec?.purpose ?? 'Schützt und bündelt Leitungen im Fahrzeug.',
    };
  }
  const spec = getComponentSpec(type);
  if (spec) return { label: spec.label, purpose: spec.purpose };
  return { label: type, purpose: 'Unbekannter Bauteiltyp aus einem älteren Plan.' };
}

const FUSE_SHORT_LABELS: Readonly<Record<string, string>> = {
  'ul248-classT': 'Class T',
  classT: 'Class T',
  mega: 'MEGA',
  anl: 'ANL',
  mrbf: 'MRBF',
  midi: 'MIDI',
  'iec60269-gpv': 'gPV',
  gpv: 'gPV',
  ato: 'ATO',
  mini: 'Mini',
  rcbo: 'FI/LS',
  mcb: 'LS',
};

function trimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function formatScheduleFuseLabel(
  edge: Edge<CableEdgeData>,
  sourceNode: Node | undefined,
  targetNode: Node | undefined,
  domain: 'DC_12V' | 'AC_230V' | 'Solar'
): { fuseLabel: string; fuseSizeA?: number; fuseType?: string } {
  if (domain === 'AC_230V') {
    const acProt = edge.data?.acProtection;
    const rawRating = Number(edge.data?.fuseSize);
    const rating = Number.isFinite(rawRating) && rawRating > 0 ? rawRating : undefined;
    if (acProt) {
      const kind = acProt.kind === 'rcbo' ? 'FI/LS' : 'LS';
      if (rating === undefined) {
        return {
          fuseLabel: `${kind} (ohne Nennstrom)`,
          fuseType: acProt.kind,
        };
      }
      const char = trimmedString(acProt.characteristic);
      return {
        fuseLabel: char ? `${char}${rating} ${kind}` : `${rating} A ${kind}`,
        fuseSizeA: rating,
        fuseType: acProt.kind,
      };
    }
    if (rating !== undefined) {
      return { fuseLabel: `${rating} A`, fuseSizeA: rating };
    }
    return { fuseLabel: '—' };
  }

  const resolvedSlot = resolveFusedBusbarPlusSlotForEdge(edge, sourceNode, targetNode);
  if (resolvedSlot) {
    const fuseSizeA = resolvedSlot.slot.rating;
    const rawFuseType = resolvedSlot.slot.fuseType ? trimmedString(resolvedSlot.slot.fuseType) : undefined;
    const shortType = rawFuseType ? (FUSE_SHORT_LABELS[rawFuseType] ?? rawFuseType.toUpperCase()) : '';
    return {
      fuseLabel: shortType ? `${fuseSizeA} A ${shortType}` : `${fuseSizeA} A`,
      fuseSizeA,
      fuseType: rawFuseType,
    };
  }

  const edgeFuse = Number(edge.data?.fuseSize);
  const sourceFuse = sourceNode?.type === 'fuse' ? Number(sourceNode.data?.rating) : Number.NaN;
  const fuseSizeA =
    Number.isFinite(edgeFuse) && edgeFuse > 0
      ? edgeFuse
      : Number.isFinite(sourceFuse) && sourceFuse > 0
        ? sourceFuse
        : undefined;
  const rawFuseType =
    trimmedString(edge.data?.fuseType) ??
    (sourceNode?.type === 'fuse' ? trimmedString(sourceNode.data?.fuseType) : undefined);

  if (fuseSizeA === undefined) return { fuseLabel: '—' };
  const shortType = rawFuseType ? (FUSE_SHORT_LABELS[rawFuseType] ?? rawFuseType.toUpperCase()) : '';
  return {
    fuseLabel: shortType ? `${fuseSizeA} A ${shortType}` : `${fuseSizeA} A`,
    fuseSizeA,
    fuseType: rawFuseType,
  };
}

export interface BuildCableScheduleOptions {
  routeOf?: RouteLookup;
  plannerErrors?: readonly PlannerError[];
  pathDropVoltsOf?: (nodeId: string, domain?: VoltageDropDomain) => number;
  dcVoltageIslands?: DcVoltageIslandModel;
  currentModel?: CableCurrentModel;
}

type EdgeDcVoltageResolution =
  | { readonly status: 'resolved'; readonly voltageV: number }
  | { readonly status: 'voltage-conflict' | 'unassigned-bank-topology'; readonly voltageV: null };

function resolveScheduleEdgeDcVoltage(
  edgeId: string,
  dcVoltageIslands: DcVoltageIslandModel,
  currentModel: CableCurrentModel,
  fallbackSystemVoltageV: number
): EdgeDcVoltageResolution {
  const islandId = dcVoltageIslands.islandIdByEdgeId.get(edgeId);
  if (islandId !== undefined) {
    const island = dcVoltageIslands.islandById.get(islandId);
    if (island) {
      if (island.status === 'voltage-conflict' || island.status === 'unassigned-bank-topology') {
        return { status: island.status, voltageV: null };
      }
      const nominal = island.nominalVoltageV;
      if (typeof nominal === 'number' && Number.isFinite(nominal) && nominal > 0) {
        return { status: 'resolved', voltageV: nominal };
      }
    }
  }
  const modelVoltage = currentModel.byEdgeId.get(edgeId)?.voltage;
  if (typeof modelVoltage === 'number' && Number.isFinite(modelVoltage) && modelVoltage > 0) {
    return { status: 'resolved', voltageV: modelVoltage };
  }
  return { status: 'resolved', voltageV: fallbackSystemVoltageV };
}

/**
 * Leitet den deterministischen Punkt-zu-Punkt-Kabelplan für alle elektrischen
 * Leitungen ab (eine Quelle für Kabelplan-Drawer, Stückliste, CSV, JSON und
 * Druckbericht).
 */
export function buildCableSchedule(
  nodes: readonly Node[],
  edges: readonly Edge<CableEdgeData>[],
  options: BuildCableScheduleOptions = {}
): CableScheduleRow[] {
  if (edges.length === 0) return [];
  const routeOf = options.routeOf ?? getCableRoute;
  const plannerErrors = options.plannerErrors ?? [];
  const pathDropVoltsOf = options.pathDropVoltsOf;
  const nodesList = [...nodes];
  const edgesList = [...edges];
  const nodesMap = new Map(nodesList.map((n) => [n.id, n]));
  const designators = designatorMapFor(nodesList.map((n) => ({ id: n.id, type: n.type ?? null })));
  const fallbackSystemVoltageV = Number(getSystemVoltage(nodesList));
  const currentModel = options.currentModel ?? getCableCurrents(nodesList, edgesList);
  const dcVoltageIslands = options.dcVoltageIslands ?? currentModel.dcVoltageIslands;
  const currentsByEdgeId = currentModel.byEdgeId;
  const dropCache = new Map<string, number>();
  const resolveCumulativeDropVolts = (
    sourceNodeId: string,
    voltageV: number,
    domain: VoltageDropDomain
  ): number => {
    if (pathDropVoltsOf && (domain === 'DC_12V' || pathDropVoltsOf.length >= 2)) {
      return pathDropVoltsOf(sourceNodeId, domain);
    }
    const cacheKey = `${domain}:${sourceNodeId}:${voltageV}`;
    const cached = dropCache.get(cacheKey);
    if (cached !== undefined) return cached;
    const computed = Number(
      relevantCumulativeDrop(sourceNodeId, nodesMap, edgesList, nodesList, volts(voltageV), domain)
    );
    dropCache.set(cacheKey, computed);
    return computed;
  };
  const errorByEdgeId = new Map<string, PlannerError>();
  for (const err of plannerErrors) {
    if (err.severity === 'info') continue;
    for (const edgeId of err.edgeIds) {
      const existing = errorByEdgeId.get(edgeId);
      if (!existing || (existing.severity !== 'critical' && err.severity === 'critical')) {
        errorByEdgeId.set(edgeId, err);
      }
    }
  }

  const labelOf = (id: string): string => {
    const data = nodesMap.get(id)?.data;
    const label = trimmedString(data?.label);
    return label ?? id;
  };

  return edgesList.map((edge, index) => {
    const wireId = formatWireId(index);
    const sourceNode = nodesMap.get(edge.source);
    const targetNode = nodesMap.get(edge.target);

    const routed = routeOf(edge.id);
    const lengthIsAssumption = edge.data?.lengthIsAssumption === true;
    const lengthInfo = edgeLengthOf(
      routed?.length,
      edge.data?.length,
      FALLBACK_CABLE_METERS,
      lengthIsAssumption
    );

    const edgeDcVoltage = resolveScheduleEdgeDcVoltage(
      edge.id,
      dcVoltageIslands,
      currentModel,
      fallbackSystemVoltageV
    );

    const currentExplanation = currentsByEdgeId.get(edge.id);
    const evaluation = evaluateCableEdge({
      edge,
      sourceNode,
      targetNode,
      nodes: nodesList,
      edges: edgesList,
      routeLengthPx: routed?.length,
      operatingCurrent: currentExplanation?.operatingCurrent ?? 0,
      currentExplanation,
      dcSystemVoltage: edgeDcVoltage.voltageV,
      resolvedLengthMeters: lengthInfo.meters,
    });
    const domain = evaluation.edgeDomain;
    const isDcVoltageUnverifiable = domain === 'DC_12V' && edgeDcVoltage.voltageV === null;
    const rowDisplayVoltageV =
      domain === 'DC_12V' && edgeDcVoltage.voltageV !== null
        ? normalizeDisplayVoltage(edgeDcVoltage.voltageV)
        : undefined;
    let voltageDropPercent: number | null;
    let hasDropError: boolean;
    if (isDcVoltageUnverifiable) {
      voltageDropPercent = null;
      hasDropError = false;
    } else {
      const cumulativeDropVolts =
        domain === 'DC_12V' && edgeDcVoltage.voltageV !== null
          ? resolveCumulativeDropVolts(edge.source, edgeDcVoltage.voltageV, 'DC_12V')
          : domain === 'AC_230V'
            ? resolveCumulativeDropVolts(edge.source, evaluation.sysVoltage, 'AC_230V')
            : 0;
      const dropResult = hasVoltageDropError({
        isAC: evaluation.isAC,
        I: evaluation.I,
        length: evaluation.length,
        crossSection: evaluation.crossSection,
        sysVoltage: evaluation.sysVoltage,
        cumulativeDropVolts,
      });
      voltageDropPercent = Math.round(dropResult.totalDropPercentage * 100) / 100;
      hasDropError = dropResult.hasDropError;
    }

    const fuse = formatScheduleFuseLabel(edge, sourceNode, targetNode, domain);
    const fromDesignator = resolvedDesignator(
      designators,
      edge.source,
      sourceNode?.data as { designator?: unknown } | undefined
    );
    const toDesignator = resolvedDesignator(
      designators,
      edge.target,
      targetNode?.data as { designator?: unknown } | undefined
    );
    const fromPolarity = formatHandlePolarityLabel(edge.sourceHandle, domain);
    const toPolarity = formatHandlePolarityLabel(edge.targetHandle, domain);
    const fromTerminal = resolveTerminalSpec({
      nodeType: sourceNode?.type,
      handleId: edge.sourceHandle,
      handleType: 'source',
      domain,
      crossSectionMm2: evaluation.crossSection,
      nodeData: sourceNode?.data as Record<string, unknown> | undefined,
    });
    const toTerminal = resolveTerminalSpec({
      nodeType: targetNode?.type,
      handleId: edge.targetHandle,
      handleType: 'target',
      domain,
      crossSectionMm2: evaluation.crossSection,
      nodeData: targetNode?.data as Record<string, unknown> | undefined,
    });
    const fromTermination = formatTerminalLabel(fromTerminal, evaluation.crossSection);
    const toTermination = formatTerminalLabel(toTerminal, evaluation.crossSection);
    const terminationSummary =
      fromTermination === toTermination ? fromTermination : `${fromTermination} / ${toTermination}`;

    const edgeError = errorByEdgeId.get(edge.id);
    const warningReasons: string[] = [];
    if (edgeError) warningReasons.push(edgeError.message);
    if (isDcVoltageUnverifiable) {
      warningReasons.push(
        edgeDcVoltage.status === 'voltage-conflict'
          ? 'Spannungskonflikt in der DC-Insel (Spannungsfall nicht prüfbar)'
          : 'Batteriebank-Verschaltung ungeklärt (Spannungsfall nicht prüfbar)'
      );
    }
    if (hasDropError && voltageDropPercent !== null) {
      warningReasons.push(`Spannungsfall ${voltageDropPercent.toFixed(2).replace('.', ',')} %`);
    }
    if (evaluation.undersized) {
      warningReasons.push(
        `Querschnitt zu klein (empfohlen ${formatCrossSectionDe(evaluation.recommendedCrossSection)} mm²)`
      );
    }
    if (fromTerminal.kind === 'unknown' || toTerminal.kind === 'unknown') {
      warningReasons.push('Anschlussart am Gerät prüfen');
    }

    const hintReasons: string[] = [];
    if (lengthInfo.source === 'fallback') {
      hintReasons.push('Länge fehlt (Platzhalter)');
    } else if (lengthIsAssumption) {
      hintReasons.push('Länge ist Planungsannahme');
    } else if (lengthsDiverge(lengthInfo)) {
      hintReasons.push('Länge weicht von Route ab');
    }

    return {
      wireId,
      edgeId: edge.id,
      fromNodeId: edge.source,
      fromLabel: labelOf(edge.source),
      ...(fromDesignator ? { fromDesignator } : {}),
      ...(fromPolarity ? { fromPolarity } : {}),
      toNodeId: edge.target,
      toLabel: labelOf(edge.target),
      ...(toDesignator ? { toDesignator } : {}),
      ...(toPolarity ? { toPolarity } : {}),
      domain,
      ...(rowDisplayVoltageV !== undefined ? { displayVoltageV: rowDisplayVoltageV } : {}),
      ...(isDcVoltageUnverifiable ? { voltageUnverifiable: true } : {}),
      currentA: Math.round(evaluation.I * 10) / 10,
      lengthM: Math.round(lengthInfo.meters * 100) / 100,
      lengthSource: lengthInfo.source,
      lengthIsAssumption,
      crossSectionMm2: evaluation.crossSection,
      recommendedCrossSectionMm2: evaluation.recommendedCrossSection,
      undersized: evaluation.undersized,
      voltageDropPercent,
      hasDropError,
      fuseLabel: fuse.fuseLabel,
      ...(fuse.fuseSizeA !== undefined ? { fuseSizeA: fuse.fuseSizeA } : {}),
      ...(fuse.fuseType !== undefined ? { fuseType: fuse.fuseType } : {}),
      fromTermination,
      toTermination,
      fromTerminal,
      toTerminal,
      terminationSummary,
      hasWarning: warningReasons.length > 0,
      ...(warningReasons.length > 0 ? { warningReason: warningReasons[0] } : {}),
      hasHint: hintReasons.length > 0,
      ...(hintReasons.length > 0 ? { hintReason: hintReasons[0] } : {}),
    };
  });
}

let cachedScheduleRevision = -1;
let cachedScheduleNodeCount = -1;
let cachedScheduleEdgeCount = -1;
let cachedScheduleErrors: readonly PlannerError[] | null = null;
let cachedScheduleIslands: DcVoltageIslandModel | null = null;
let cachedScheduleCurrentModel: CableCurrentModel | null = null;
let cachedScheduleResult: CableScheduleRow[] = [];

const EMPTY_PLANNER_ERRORS: readonly PlannerError[] = [];

/**
 * Memoisierte Ableitung des Kabelplans über `electricalRevision`.
 * Reine Positions-Drags auf dem Canvas erhöhen `electricalRevision` nicht und
 * verursachen daher keine Neuberechnung (Befund B15).
 */
export function getMemoizedCableSchedule(
  nodes: readonly Node[],
  edges: readonly Edge<CableEdgeData>[],
  electricalRevision: number,
  plannerErrors: readonly PlannerError[] = EMPTY_PLANNER_ERRORS,
  options: Omit<BuildCableScheduleOptions, 'plannerErrors'> = {}
): CableScheduleRow[] {
  const errorsMatch =
    cachedScheduleErrors === plannerErrors ||
    (cachedScheduleErrors !== null && cachedScheduleErrors.length === 0 && plannerErrors.length === 0);
  const islandsOption = options.dcVoltageIslands ?? null;
  const currentModelOption = options.currentModel ?? null;
  if (
    cachedScheduleRevision === electricalRevision &&
    cachedScheduleNodeCount === nodes.length &&
    cachedScheduleEdgeCount === edges.length &&
    errorsMatch &&
    cachedScheduleIslands === islandsOption &&
    cachedScheduleCurrentModel === currentModelOption &&
    options.routeOf === undefined &&
    options.pathDropVoltsOf === undefined
  ) {
    return cachedScheduleResult;
  }
  const result = buildCableSchedule(nodes, edges, { ...options, plannerErrors });
  if (options.routeOf === undefined && options.pathDropVoltsOf === undefined) {
    cachedScheduleRevision = electricalRevision;
    cachedScheduleNodeCount = nodes.length;
    cachedScheduleEdgeCount = edges.length;
    cachedScheduleErrors = plannerErrors;
    cachedScheduleIslands = islandsOption;
    cachedScheduleCurrentModel = currentModelOption;
    cachedScheduleResult = result;
  }
  return result;
}

/** Berechnet die Stückliste aus einem Planstand. Deterministisch. */
export function buildBom(input: BomInput, routeOf: RouteLookup = getCableRoute): BomData {
  const { nodes, edges, waterNodes, waterEdges } = input;
  const customPresets = input.customPresets ?? loadCustomPresets();
  const systemVoltageV = Number(getSystemVoltage(nodes as Node[]));
  const nodesMap = new Map(nodes.map((n) => [n.id, n]));
  const cableSchedule = buildCableSchedule(nodes, edges, { routeOf });
  const scheduleByEdgeId = new Map(cableSchedule.map((row) => [row.edgeId, row]));
  const protection = collectProtectionSummary(nodes, edges, {
    isAcEdge: (edge) => {
      const scheduleRow = scheduleByEdgeId.get(edge.id);
      return scheduleRow ? scheduleRow.domain === 'AC_230V' : edge.data?.edgeDomain === 'AC_230V';
    },
  });
  const busbarSlotFusesByNodeId = new Map<string, typeof protection.busbarSlotFuses>();
  for (const slotFuse of protection.busbarSlotFuses) {
    const list = busbarSlotFusesByNodeId.get(slotFuse.nodeId);
    if (list) list.push(slotFuse);
    else busbarSlotFusesByNodeId.set(slotFuse.nodeId, [slotFuse]);
  }
  const acProtectionEdgeById = new Map(protection.acProtectionEdges.map((entry) => [entry.edgeId, entry]));
  const fusedDcEdgeById = new Map(protection.fusedDcEdges.map((entry) => [entry.edgeId, entry]));
  const nodesWithDcMinusEdge = new Set<string>();
  const nodesWithPvMinusEdge = new Set<string>();

  const isPvEdge = (edge: Edge<CableEdgeData>): boolean => {
    if (edge.data?.edgeDomain === 'Solar') return true;
    return isSolarNode(nodesMap.get(edge.source));
  };

  for (const edge of edges) {
    if (edge.data?.edgeDomain !== 'AC_230V') {
      const pvEdge = isPvEdge(edge);
      if (handlePolarity(edge.sourceHandle) === 'minus') {
        (pvEdge ? nodesWithPvMinusEdge : nodesWithDcMinusEdge).add(edge.source);
      }
      if (handlePolarity(edge.targetHandle) === 'minus') {
        (pvEdge ? nodesWithPvMinusEdge : nodesWithDcMinusEdge).add(edge.target);
      }
    }
  }

  const fuseBuckets = new Map<string, BomFuseEntry>();
  const addFuse = (fuseType: string, ratingA: number) => {
    if (!Number.isFinite(ratingA) || ratingA <= 0) return;
    const rounded = Math.round(ratingA * 10) / 10;
    const key = `${fuseType}:${rounded}`;
    const existing = fuseBuckets.get(key);
    if (existing) {
      existing.count += 1;
      return;
    }
    const meta = fuseTypeMeta(fuseType);
    fuseBuckets.set(key, {
      key,
      label: `${meta.label} ${String(rounded).replace('.', ',')} A`,
      ratingA: rounded,
      fuseType,
      count: 1,
    });
  };

  const componentBuckets = new Map<string, BomComponentItem>();
  const addComponentItem = (typeKey: string, node?: Node) => {
    const info = componentTypeInfo(typeKey);
    const data = node?.data as Record<string, unknown> | undefined;
    const presetId = trimmedString(data?.presetId);
    const manufacturer = trimmedString(data?.manufacturer);
    const model = trimmedString(data?.model);
    const presetComparison = compareNodeToPreset(node, customPresets);
    const isModifiedPreset = presetComparison.isModified || presetComparison.isTypeMismatch;
    const driftSignature = isModifiedPreset
      ? presetComparison.changedFields
          .map((drift) => `${drift.field}=${String(drift.actualValue)}`)
          .sort()
          .join(',')
      : '';
    const key = isModifiedPreset
      ? `custom:${typeKey}:${presetId ?? ''}:${driftSignature}`
      : presetId
        ? `preset:${presetId}`
        : manufacturer || model
          ? `model:${typeKey}:${manufacturer ?? ''}:${model ?? ''}`
          : `type:${typeKey}`;
    const existing = componentBuckets.get(key);
    if (existing) {
      existing.count += 1;
      return;
    }
    const label = isModifiedPreset
      ? `${info.label} (angepasst)`
      : manufacturer && model
        ? `${manufacturer} ${model}`
        : model
          ? model
          : manufacturer
            ? `${manufacturer} ${info.label}`
            : info.label;
    componentBuckets.set(key, {
      key,
      type: typeKey,
      label,
      purpose: info.purpose,
      ...(!isModifiedPreset && manufacturer ? { manufacturer } : {}),
      ...(!isModifiedPreset && model ? { model } : {}),
      ...(!isModifiedPreset && presetId ? { presetId } : {}),
      ...(isModifiedPreset ? { customized: true } : {}),
      count: 1,
    });
  };

  const counts: Record<string, number> = {};
  const conduitNodes: Array<{ node: Node; conduitType: string | null; key: string }> = [];
  [...nodes, ...waterNodes].forEach((node) => {
    if (!node.type) return;
    if (node.type === 'fuse') {
      if (protection.inlineFuseNodeIds.has(node.id)) {
        counts.inlineFuseHolder = (counts.inlineFuseHolder || 0) + 1;
        addComponentItem('inlineFuseHolder', node);
        const rating = Number(node.data?.rating);
        const fuseType = resolveDefaultDcFuseType(node.data?.fuseType, rating, systemVoltageV);
        addFuse(fuseType, rating);
        return;
      }
    }
    if (node.type === 'mainSwitch') {
      const rating = Number(node.data?.rating);
      const key = Number.isFinite(rating) && rating > 0 ? `mainSwitch:${Math.round(rating)} A` : 'mainSwitch';
      counts[key] = (counts[key] || 0) + 1;
      addComponentItem(key, node);
      return;
    }
    if (node.type === 'fusedBusbar') {
      counts[node.type] = (counts[node.type] || 0) + 1;
      addComponentItem(node.type, node);
      for (const slotFuse of busbarSlotFusesByNodeId.get(node.id) ?? []) {
        const fuseType = resolveDefaultDcFuseType(slotFuse.fuseType, slotFuse.ratingA, systemVoltageV);
        addFuse(fuseType, slotFuse.ratingA);
      }
      return;
    }
    if (node.type === 'conduit') {
      const rawType = typeof node.data?.conduitType === 'string' ? node.data.conduitType.trim() : '';
      const key = rawType !== '' ? `conduit:${rawType}` : 'conduit';
      conduitNodes.push({ node, conduitType: rawType !== '' ? rawType : null, key });
      return;
    }
    counts[node.type] = (counts[node.type] || 0) + 1;
    addComponentItem(node.type, node);
  });

  // M10: Prüfen, ob das System eine eigene Minus-Sammelschiene / Shunt-Rückführung
  // besitzt (Kupfer-Rückleiter je einpolig gezeichnetem DC-Zweig) oder über einen
  // Karosserie-Massepunkt ohne Minus-Sammelschiene zurückführt (kein blindes ×2!).
  // Ohne Shunt/Sammelschiene und ohne Karosseriemasse fällt ein einfaches
  // Zweileiter-DC-System auf die Aufbaubatterie (oder erste Batterie) zurück.
  const hasChassisGround = nodes.some((node) => node.type === 'ground');
  const dedicatedReturnNode =
    nodes.find(
      (node) =>
        node.type === 'shunt' ||
        node.type === 'fusedBusbar' ||
        (node.type === 'busbar' && nodesWithDcMinusEdge.has(node.id))
    ) ??
    (!hasChassisGround
      ? (nodes.find((node) => node.type === 'battery' && !isStarterBatteryNode(node)) ??
        nodes.find((node) => node.type === 'battery'))
      : undefined);
  const hasDedicatedMinusReturn = dedicatedReturnNode !== undefined;

  const cableLengths: Record<string, number> = {};
  const acCableLengths: Record<string, number> = {};
  const dcReturnLengths: Record<string, number> = {};
  const lugBuckets = new Map<string, BomCableLugEntry>();
  const addLug = (spec: TerminalSpec, crossSectionMm2: number, count: number) => {
    if (count <= 0) return;
    const key = terminalBucketKey(spec, crossSectionMm2);
    const existing = lugBuckets.get(key);
    if (existing) {
      existing.count += count;
      return;
    }
    lugBuckets.set(key, {
      key,
      crossSection: String(crossSectionMm2),
      label: formatTerminalLabel(spec, crossSectionMm2),
      count,
      kind: spec.kind,
      ...(spec.kind === 'stud' ? { bolt: spec.bolt } : {}),
    });
  };
  let chassisGroundReturnCount = 0;
  const synthesizedChargerReturnIds = new Set<string>();
  const recordSyntheticDcReturn = (params: {
    endpointNode: Node;
    endpointHandleType: HandleType;
    returnNode: Node | undefined;
    returnHandleType: HandleType;
    crossSection: string;
    crossSectionMm2: number;
    meters: number;
    domain: HandleDomainValue;
  }): boolean => {
    const {
      endpointNode,
      endpointHandleType,
      returnNode,
      returnHandleType,
      crossSection,
      crossSectionMm2,
      meters,
      domain,
    } = params;
    if (returnNode?.id === endpointNode.id) return false;
    dcReturnLengths[crossSection] = (dcReturnLengths[crossSection] || 0) + meters;
    if (returnNode) {
      const endpointMinusTerminal = resolveTerminalSpec({
        nodeType: endpointNode.type,
        handleId: 'minus',
        handleType: endpointHandleType,
        domain,
        crossSectionMm2,
        nodeData: endpointNode.data as Record<string, unknown> | undefined,
      });
      const returnBusTerminal = resolveTerminalSpec({
        nodeType: returnNode.type,
        handleId: 'minus',
        handleType: returnHandleType,
        domain,
        crossSectionMm2,
        nodeData: returnNode.data as Record<string, unknown> | undefined,
      });
      addLug(endpointMinusTerminal, crossSectionMm2, 1);
      addLug(returnBusTerminal, crossSectionMm2, 1);
    }
    return true;
  };

  const lengthAssumptions: LengthAssumption[] = [];
  const labelOf = (id: string): string => {
    const data = nodesMap.get(id)?.data;
    return typeof data?.label === 'string' && data.label !== '' ? data.label : id;
  };

  const resolvedEdgeLengthById = new Map<string, EdgeLength>();
  edges.forEach((edge) => {
    const scheduleRow = scheduleByEdgeId.get(edge.id);
    const isAc = scheduleRow ? scheduleRow.domain === 'AC_230V' : edge.data?.edgeDomain === 'AC_230V';
    const routed = routeOf(edge.id);
    const length = edgeLengthOf(
      routed?.length,
      edge.data?.length,
      FALLBACK_CABLE_METERS,
      edge.data?.lengthIsAssumption === true
    );
    resolvedEdgeLengthById.set(edge.id, length);
    const cs = scheduleRow?.crossSectionMm2 ?? edge.data?.crossSection ?? (isAc ? 2.5 : 1.5);
    const crossSection = String(cs);

    if (scheduleRow) {
      const coresPerEnd = scheduleRow.domain === 'AC_230V' ? 3 : 1;
      if (scheduleRow.fromTerminal) addLug(scheduleRow.fromTerminal, cs, coresPerEnd);
      if (scheduleRow.toTerminal) addLug(scheduleRow.toTerminal, cs, coresPerEnd);
    }

    if (isAc) {
      acCableLengths[crossSection] = (acCableLengths[crossSection] || 0) + length.meters;
      // Jede 230-V-Leitung ist ein eigener Stromkreis mit eigenem Schutzorgan.
      // Die frühere Deduplizierung über `edge.source` zählte zwei Steckdosen-
      // kreise hinter demselben Wechselrichter nur EINMAL — die Stückliste
      // enthielt dann eine Sicherung zu wenig.
      const acProtEntry = acProtectionEdgeById.get(edge.id);
      if (acProtEntry) {
        addFuse(acProtEntry.kind, acProtEntry.ratingA);
      }
    } else {
      cableLengths[crossSection] = (cableLengths[crossSection] || 0) + length.meters;

      // Zweig-Sicherungen auf Kanten (nicht doppelt zählen, wenn Quelle bereits
      // eine Einzelsicherung `inlineFuseNodeIds` ist oder die Sicherung aus einem
      // verdrahteten `fusedBusbar`-Slot stammt).
      const sourceNode = nodesMap.get(edge.source);
      const targetNode = nodesMap.get(edge.target);
      const fusedDcEdge = fusedDcEdgeById.get(edge.id);
      if (fusedDcEdge) {
        const edgeFuseType = resolveDefaultDcFuseType(
          fusedDcEdge.fuseType,
          fusedDcEdge.ratingA,
          systemVoltageV,
          isPvEdge(edge)
        );
        addFuse(edgeFuseType, fusedDcEdge.ratingA);
        // Dauerplus-Abgang direkt an der Batterie (vor Hauptschalter, außerhalb
        // des Sicherungskastens) benötigt einen eigenen fliegenden Sicherungshalter.
        if (sourceNode?.type === 'battery' && targetNode?.type === 'consumer') {
          counts.inlineFuseHolder = (counts.inlineFuseHolder || 0) + 1;
          addComponentItem('inlineFuseHolder');
        }
      }

      // M10: Einpolig gezeichnete DC- und PV-Zweige (nur Pluskante im Schaltbild,
      // keine passende Minuskante am jeweiligen Endknoten — PV- und DC-Seite getrennt prüfen):
      const isPlusEdge =
        handlePolarity(edge.sourceHandle) !== 'minus' && handlePolarity(edge.targetHandle) !== 'minus';
      const pvEdge = isPvEdge(edge);
      const returnDomain: HandleDomainValue = scheduleRow?.domain ?? 'DC_12V';
      const isChargerDcOutputEdge =
        isPlusEdge &&
        !pvEdge &&
        sourceNode?.type !== undefined &&
        targetNode?.type !== undefined &&
        DC_CHARGER_NODE_TYPES.has(sourceNode.type) &&
        DC_CHARGER_TARGET_NODE_TYPES.has(targetNode.type);

      if (isChargerDcOutputEdge) {
        if (!nodesWithDcMinusEdge.has(sourceNode.id) && !synthesizedChargerReturnIds.has(sourceNode.id)) {
          if (hasDedicatedMinusReturn) {
            if (
              recordSyntheticDcReturn({
                endpointNode: sourceNode,
                endpointHandleType: 'source',
                returnNode: dedicatedReturnNode,
                returnHandleType: 'target',
                crossSection,
                crossSectionMm2: cs,
                meters: length.meters,
                domain: returnDomain,
              })
            ) {
              synthesizedChargerReturnIds.add(sourceNode.id);
            }
          } else if (hasChassisGround) {
            chassisGroundReturnCount += 1;
            synthesizedChargerReturnIds.add(sourceNode.id);
          }
        }
      } else {
        const targetHasMinusReturn = targetNode
          ? (pvEdge ? nodesWithPvMinusEdge : nodesWithDcMinusEdge).has(targetNode.id)
          : false;
        if (
          isPlusEdge &&
          targetNode &&
          targetNode.type !== 'fuse' &&
          targetNode.type !== 'mainSwitch' &&
          targetNode.type !== 'busbar' &&
          targetNode.type !== 'fusedBusbar' &&
          targetNode.type !== 'ground' &&
          targetNode.type !== 'shunt' &&
          !targetHasMinusReturn
        ) {
          if (pvEdge || hasDedicatedMinusReturn) {
            recordSyntheticDcReturn({
              endpointNode: targetNode,
              endpointHandleType: 'target',
              returnNode: pvEdge ? sourceNode : dedicatedReturnNode,
              returnHandleType: 'source',
              crossSection,
              crossSectionMm2: cs,
              meters: length.meters,
              domain: returnDomain,
            });
          } else if (hasChassisGround) {
            chassisGroundReturnCount += 1;
          }
        }
      }
    }

    if (length.source === 'fallback' || lengthsDiverge(length)) {
      lengthAssumptions.push({
        label: `${labelOf(edge.source)} → ${labelOf(edge.target)}`,
        meters: length.meters,
        source: length.source,
        storedM: length.storedM,
        routedM: length.routedM,
      });
    }
  });

  const pipeLengths: Record<string, number> = {};
  const waterNodeById = new Map(waterNodes.map((n) => [n.id, n]));
  const waterLabelOf = (id: string): string => {
    const data = waterNodeById.get(id)?.data;
    return typeof data?.label === 'string' && data.label !== '' ? data.label : id;
  };
  const waterPipeTypeOrder: Record<WaterPipeType, number> = { fresh: 1, hot: 2, gray: 3 };
  const waterPipeMaterialLabel: Record<WaterPipeType, string> = {
    fresh: 'Frischwasserschlauch (Kalt)',
    hot: 'Warmwasserschlauch (temperaturfest)',
    gray: 'Abwasserschlauch / -rohr',
  };
  const waterPipeBuckets = new Map<string, BomWaterPipeEntry>();
  const waterFittingBuckets = new Map<string, BomWaterFittingEntry>();

  waterEdges.forEach((edge) => {
    const type = resolveWaterPipeType(edge, waterNodeById);
    const rawDiameter = edge.data?.innerDiameterMm;
    const innerDiameterMm =
      typeof rawDiameter === 'number' && Number.isFinite(rawDiameter) && rawDiameter > 0 ? rawDiameter : null;
    const length = edgeLengthOf(routeOf(edge.id)?.length, edge.data?.length, FALLBACK_PIPE_METERS);
    pipeLengths[type] = (pipeLengths[type] || 0) + length.meters;

    const pipeKey = `${type}:${innerDiameterMm ?? 'none'}`;
    const existingPipe = waterPipeBuckets.get(pipeKey);
    if (existingPipe) {
      existingPipe.meters += length.meters;
      existingPipe.segmentCount += 1;
    } else {
      const diameterSuffix = innerDiameterMm !== null ? `Ø ${innerDiameterMm} mm` : '(Ø nicht angegeben)';
      waterPipeBuckets.set(pipeKey, {
        key: pipeKey,
        pipeType: type,
        innerDiameterMm,
        meters: length.meters,
        segmentCount: 1,
        label: `${waterPipeMaterialLabel[type]} ${diameterSuffix}`,
      });
    }

    const fittingKey = innerDiameterMm !== null ? String(innerDiameterMm) : 'none';
    const existingFitting = waterFittingBuckets.get(fittingKey);
    if (existingFitting) {
      existingFitting.clampCount += 2;
      existingFitting.fittingCount += 2;
    } else {
      waterFittingBuckets.set(fittingKey, {
        innerDiameterMm,
        clampCount: 2,
        fittingCount: 2,
        label:
          innerDiameterMm !== null
            ? `Ø ${innerDiameterMm} mm (Schlauchschellen W4 & Fittings)`
            : 'Ø nicht angegeben (Schlauchschellen & Fittings passend ergänzen)',
      });
    }

    if (length.source === 'fallback' || lengthsDiverge(length)) {
      lengthAssumptions.push({
        label: `${WATER_PIPE_TYPE_LABELS[type]} ${waterLabelOf(edge.source)} → ${waterLabelOf(edge.target)}`,
        meters: length.meters,
        source: length.source,
        storedM: length.storedM,
        routedM: length.routedM,
      });
    }
  });

  const waterPipes = [...waterPipeBuckets.values()].sort((a, b) => {
    const typeDiff = waterPipeTypeOrder[a.pipeType] - waterPipeTypeOrder[b.pipeType];
    if (typeDiff !== 0) return typeDiff;
    if (a.innerDiameterMm === null && b.innerDiameterMm === null) return 0;
    if (a.innerDiameterMm === null) return 1;
    if (b.innerDiameterMm === null) return -1;
    return a.innerDiameterMm - b.innerDiameterMm;
  });

  const waterFittings = [...waterFittingBuckets.values()].sort((a, b) => {
    if (a.innerDiameterMm === null && b.innerDiameterMm === null) return 0;
    if (a.innerDiameterMm === null) return 1;
    if (b.innerDiameterMm === null) return -1;
    return a.innerDiameterMm - b.innerDiameterMm;
  });

  const fuses = [...fuseBuckets.values()].sort((a, b) => {
    const orderDiff = fuseTypeMeta(a.fuseType).order - fuseTypeMeta(b.fuseType).order;
    if (orderDiff !== 0) return orderDiff;
    return b.ratingA - a.ratingA;
  });

  const cableLugs: BomCableLugEntry[] = [...lugBuckets.values()].sort((a, b) => {
    const csDiff = Number(a.crossSection) - Number(b.crossSection);
    if (csDiff !== 0) return csDiff;
    const kindDiff = terminalKindSortOrder(a.kind ?? 'unknown') - terminalKindSortOrder(b.kind ?? 'unknown');
    if (kindDiff !== 0) return kindDiff;
    return studBoltSortOrder(a.bolt) - studBoltSortOrder(b.bolt);
  });

  const hasHouseBattery = nodes.some((node) => node.type === 'battery' && !isStarterBatteryNode(node));
  const hasMainSwitch = nodes.some((node) => node.type === 'mainSwitch');
  const recommendedItems: BomRecommendedEntry[] =
    hasHouseBattery && !hasMainSwitch
      ? [
          {
            id: 'main-disconnect-switch',
            label: 'Batterie-Hauptschalter / Trennschalter',
            count: 1,
            reason:
              'Empfohlen hinter der Hauptsicherung der Aufbaubatterie für sichere Freischaltung bei Wartung, Not-Aus und Winterpause.',
          },
        ]
      : [];

  const presentEdgeIds = new Set(edges.map((edge) => edge.id));
  const conduitBuckets = new Map<string, BomConduitEntry>();
  for (const { node, conduitType, key } of conduitNodes) {
    const analysis = analyzeConduitAssignments(node.data?.assignedEdges, presentEdgeIds);
    const estimate = estimateConduitLength(analysis.validEdgeIds, (edgeId) => {
      const resolved = resolvedEdgeLengthById.get(edgeId);
      return resolved && resolved.source !== 'fallback' ? resolved.meters : null;
    });
    const nodeLabel =
      typeof node.data?.label === 'string' && node.data.label.trim() !== ''
        ? node.data.label.trim()
        : 'Leerrohr';
    const displayLabel = conduitType ? `${nodeLabel} (${conduitType})` : nodeLabel;
    if (estimate.meters !== null) {
      lengthAssumptions.push({
        label: `${displayLabel} (aus Kabelstrecken geschätzt)`,
        meters: estimate.meters,
        source: 'assumed',
      });
    } else {
      lengthAssumptions.push({
        label: `${displayLabel} (keine Kabellängen vorhanden)`,
        meters: 0,
        source: 'fallback',
      });
    }

    const existing = conduitBuckets.get(key);
    if (existing) {
      existing.count += 1;
      if (estimate.meters !== null) {
        existing.estimatedLengthM = (existing.estimatedLengthM ?? 0) + estimate.meters;
        existing.lengthSource = 'assigned-cables';
      }
    } else {
      conduitBuckets.set(key, {
        key,
        conduitType,
        label: componentTypeInfo(key).label,
        count: 1,
        estimatedLengthM: estimate.meters,
        lengthSource: estimate.meters !== null ? 'assigned-cables' : 'missing',
      });
    }
  }
  const conduits = [...conduitBuckets.values()].sort((a, b) => a.key.localeCompare(b.key));

  const componentItems = [...componentBuckets.values()];

  return {
    ...(nodes.length > 0 ? { systemVoltageV: getDisplaySystemVoltage(nodes) } : {}),
    counts,
    ...(componentItems.length > 0 ? { componentItems } : {}),
    cableLengths,
    ...(Object.keys(acCableLengths).length > 0 ? { acCableLengths } : {}),
    ...(Object.keys(dcReturnLengths).length > 0 ? { dcReturnLengths } : {}),
    ...(chassisGroundReturnCount > 0 ? { chassisGroundReturnCount } : {}),
    pipeLengths,
    ...(waterPipes.length > 0 ? { waterPipes } : {}),
    ...(waterFittings.length > 0 ? { waterFittings } : {}),
    ...(conduits.length > 0 ? { conduits } : {}),
    lengthAssumptions,
    ...(fuses.length > 0 ? { fuses } : {}),
    ...(cableLugs.length > 0 ? { cableLugs } : {}),
    ...(recommendedItems.length > 0 ? { recommendedItems } : {}),
    ...(cableSchedule.length > 0 ? { cableSchedule } : {}),
  };
}

/** Stückliste als JSON (Zwischenablage). Zahlen auf eine Nachkommastelle, Querschnitte aufsteigend sortiert. */
export function bomToJson(bom: BomData): string {
  const dcReturn = bom.dcReturnLengths ?? {};
  const cables = sortedCableEntries(bom.cableLengths).map(([crossSection, length]) => {
    const returnLength = dcReturn[crossSection] ?? 0;
    return {
      crossSection: Number(crossSection),
      length: Number((length + returnLength).toFixed(1)),
      ...(returnLength > 0
        ? {
            modeledLength: Number(length.toFixed(1)),
            returnLength: Number(returnLength.toFixed(1)),
          }
        : {}),
    };
  });
  const acCables = bom.acCableLengths
    ? sortedCableEntries(bom.acCableLengths).map(([crossSection, length]) => ({
        crossSection: Number(crossSection),
        cores: 3,
        length: Number(length.toFixed(1)),
      }))
    : [];
  const components = Object.entries(bom.counts).map(([type, count]) => ({ type, count }));
  const componentItems = (bom.componentItems ?? []).map((item) => ({
    type: item.type,
    label: item.label,
    count: item.count,
    ...(item.manufacturer ? { manufacturer: item.manufacturer } : {}),
    ...(item.model ? { model: item.model } : {}),
    ...(item.presetId ? { presetId: item.presetId } : {}),
    ...(item.customized ? { customized: true } : {}),
  }));
  const cableSchedule = (bom.cableSchedule ?? []).map((row) => ({
    wireId: row.wireId,
    edgeId: row.edgeId,
    from: row.fromLabel,
    ...(row.fromDesignator ? { fromDesignator: row.fromDesignator } : {}),
    ...(row.fromPolarity ? { fromPolarity: row.fromPolarity } : {}),
    to: row.toLabel,
    ...(row.toDesignator ? { toDesignator: row.toDesignator } : {}),
    ...(row.toPolarity ? { toPolarity: row.toPolarity } : {}),
    domain: row.domain,
    ...(row.displayVoltageV !== undefined ? { displayVoltageV: row.displayVoltageV } : {}),
    ...(row.voltageUnverifiable ? { voltageUnverifiable: true } : {}),
    currentA: row.currentA,
    lengthM: Number(row.lengthM.toFixed(1)),
    crossSectionMm2: row.crossSectionMm2,
    voltageDropPercent: row.voltageDropPercent,
    fuse: row.fuseLabel,
    fromTermination: row.fromTermination,
    toTermination: row.toTermination,
  }));
  const fuses = (bom.fuses ?? []).map((fuse) => ({
    fuseType: fuse.fuseType,
    ratingA: fuse.ratingA,
    count: fuse.count,
    label: fuse.label,
  }));
  const cableLugs = (bom.cableLugs ?? []).map((lug) => ({
    crossSection: Number(lug.crossSection),
    count: lug.count,
    label: lug.label,
  }));
  const recommended = (bom.recommendedItems ?? []).map((item) => ({
    id: item.id,
    label: item.label,
    count: item.count,
  }));
  const waterPipes = (bom.waterPipes ?? []).map((pipe) => ({
    pipeType: pipe.pipeType,
    innerDiameterMm: pipe.innerDiameterMm,
    length: Number(pipe.meters.toFixed(1)),
    segments: pipe.segmentCount,
    label: pipe.label,
  }));
  const waterFittings = (bom.waterFittings ?? []).map((fitting) => ({
    innerDiameterMm: fitting.innerDiameterMm,
    clampCount: fitting.clampCount,
    fittingCount: fitting.fittingCount,
    label: fitting.label,
  }));
  const conduits = (bom.conduits ?? []).map((entry) => ({
    conduitType: entry.conduitType,
    label: entry.label,
    count: entry.count,
    estimatedLengthM: entry.estimatedLengthM !== null ? Number(entry.estimatedLengthM.toFixed(1)) : null,
    lengthSource: entry.lengthSource,
  }));
  const assumptions = bom.lengthAssumptions.map((entry) => ({
    route: entry.label,
    usedMeters: Number(entry.meters.toFixed(1)),
    source: entry.source,
    ...(entry.storedM !== undefined ? { storedMeters: Number(entry.storedM.toFixed(1)) } : {}),
    ...(entry.routedM !== undefined ? { routedMeters: Number(entry.routedM.toFixed(1)) } : {}),
  }));
  return JSON.stringify(
    {
      cables,
      ...(acCables.length > 0 ? { acCables } : {}),
      components,
      ...(componentItems.length > 0 ? { componentItems } : {}),
      ...(conduits.length > 0 ? { conduits } : {}),
      ...(cableSchedule.length > 0 ? { cableSchedule } : {}),
      ...(fuses.length > 0 ? { fuses } : {}),
      ...(cableLugs.length > 0 ? { cableLugs } : {}),
      ...(recommended.length > 0 ? { recommended } : {}),
      ...(waterPipes.length > 0 ? { waterPipes } : {}),
      ...(waterFittings.length > 0 ? { waterFittings } : {}),
      ...(bom.chassisGroundReturnCount ? { chassisGroundReturnConsumers: bom.chassisGroundReturnCount } : {}),
      ...(assumptions.length > 0 ? { lengthAssumptions: assumptions } : {}),
    },
    null,
    2
  );
}

/**
 * Schützt eine Zelle vor Formelinjektion in Tabellenkalkulationen: Beginnt
 * ein Feld mit `= + - @` (oder Tab/CR), wird es als Text markiert.
 */
export function csvCell(value: string | number): string {
  let text = typeof value === 'number' ? String(value) : value;
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[;"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const BOM_CSV_HEADER = [
  'Typ',
  'Bezeichnung',
  'Menge',
  'Einheit',
  'Querschnitt_mm2',
  'Laenge_m',
  'Quelle',
  'Planstand',
  'Dokumentstatus',
] as const;

/**
 * Stückliste als CSV (Semikolon-getrennt, UTF-8 mit BOM).
 * Jede Zeile trägt `planFingerprint` und `documentStatus`, damit eine
 * weitergegebene Datei eindeutig zu dem Plan gehört, aus dem sie stammt.
 */
export function bomToCsv(bom: BomData, stamp: { planFingerprint: string; documentStatus: string }): string {
  const rows: string[] = [BOM_CSV_HEADER.join(';')];
  const tail = [stamp.planFingerprint, stamp.documentStatus];
  const push = (cells: Array<string | number>) => rows.push([...cells, ...tail].map(csvCell).join(';'));

  if (bom.componentItems && bom.componentItems.length > 0) {
    bom.componentItems.forEach((item) => {
      const source = item.manufacturer ? `Hersteller: ${item.manufacturer}` : 'Planbestand';
      push(['Bauteil', item.label, item.count, 'Stk', '', '', source]);
    });
  } else {
    Object.entries(bom.counts).forEach(([type, count]) => {
      push(['Bauteil', componentTypeInfo(type).label, count, 'Stk', '', '', 'Planbestand']);
    });
  }
  (bom.fuses ?? []).forEach((fuse) => {
    push(['Sicherung', fuse.label, fuse.count, 'Stk', '', '', 'Schutzorgan im Plan']);
  });
  const dcReturn = bom.dcReturnLengths ?? {};
  sortedCableEntries(bom.cableLengths).forEach(([crossSection, meters]) => {
    const returnMeters = dcReturn[crossSection] ?? 0;
    const totalMeters = meters + returnMeters;
    push([
      'Leitung',
      `DC-Einzelader ${formatCrossSectionDe(crossSection)} mm²`,
      '',
      'm',
      formatCsvCrossSection(crossSection),
      formatDeNumber(totalMeters, 1),
      returnMeters > 0 ? 'Summe inkl. Minus-Rückleitung' : 'Summe der Strecken',
    ]);
  });
  if (bom.acCableLengths) {
    sortedCableEntries(bom.acCableLengths).forEach(([crossSection, meters]) => {
      push([
        'Leitung_230V',
        `230-V-Mantelleitung 3G ${formatCrossSectionDe(crossSection)} mm²`,
        '',
        'm',
        formatCsvCrossSection(crossSection),
        formatDeNumber(meters, 1),
        'Summe der 230-V-Strecken (3-adrig L/N/PE)',
      ]);
    });
  }
  (bom.cableSchedule ?? []).forEach((row) => {
    const dropText =
      row.voltageDropPercent === null || !Number.isFinite(row.voltageDropPercent)
        ? '—'
        : `${row.voltageDropPercent.toFixed(2).replace('.', ',')} %`;
    const currentText = formatDeNumber(row.currentA, 1);
    const details = `${currentText ? `${currentText} A` : '—'} · ΔU ${dropText} · Sicherung ${row.fuseLabel} · ${row.terminationSummary}`;
    const fromText = formatScheduleEndpoint(row.fromLabel, row.fromDesignator, row.fromPolarity);
    const toText = formatScheduleEndpoint(row.toLabel, row.toDesignator, row.toPolarity);
    push([
      'Kabelplan',
      `${row.wireId} ${fromText} → ${toText}`,
      '',
      'm',
      formatDeNumber(row.crossSectionMm2, 1),
      formatDeNumber(row.lengthM, 1),
      details,
    ]);
  });
  (bom.cableLugs ?? []).forEach((lug) => {
    push([
      'Anschlussmaterial',
      lug.label,
      lug.count,
      'Stk',
      formatCsvCrossSection(lug.crossSection),
      '',
      'Aus Kabelplan abgeleitet',
    ]);
  });
  (bom.recommendedItems ?? []).forEach((item) => {
    push(['Empfehlung', item.label, item.count, 'Stk', '', '', 'Praxisempfehlung']);
  });
  if (bom.waterPipes && bom.waterPipes.length > 0) {
    bom.waterPipes.forEach((pipe) => {
      const diameterText = formatDeNumber(pipe.innerDiameterMm, 1);
      push([
        'Wasserleitung',
        pipe.label,
        '',
        'm',
        diameterText ? `${diameterText} mm` : '',
        formatDeNumber(pipe.meters, 1),
        `Summe aus ${pipe.segmentCount} ${pipe.segmentCount === 1 ? 'Strecke' : 'Strecken'}`,
      ]);
    });
  } else {
    Object.entries(bom.pipeLengths).forEach(([pipeType, meters]) => {
      const label =
        pipeType === 'gray' ? 'Abwasserrohr' : pipeType === 'hot' ? 'Warmwasserrohr' : 'Frischwasserrohr';
      push(['Wasserleitung', label, '', 'm', '', formatDeNumber(meters, 1), 'Summe der Strecken']);
    });
  }
  (bom.waterFittings ?? []).forEach((fitting) => {
    const diameterText = formatDeNumber(fitting.innerDiameterMm, 1);
    const diameterLabel = diameterText ? `Ø ${diameterText} mm` : '(Ø prüfen)';
    const dimCol = diameterText ? `${diameterText} mm` : '';
    push([
      'Wasserzubehoer',
      `Schlauchschellen (Edelstahl W4) ${diameterLabel}`,
      fitting.clampCount,
      'Stk',
      dimCol,
      '',
      '2 je Leitungsstrecke',
    ]);
    push([
      'Wasserzubehoer',
      `Schlauchanschlüsse / Fittings ${diameterLabel}`,
      fitting.fittingCount,
      'Stk',
      dimCol,
      '',
      '2 je Leitungsstrecke',
    ]);
  });
  (bom.conduits ?? []).forEach((entry) => {
    push([
      'Leerrohr',
      entry.label,
      entry.count,
      entry.estimatedLengthM !== null ? 'm' : 'Stk',
      '',
      formatDeNumber(entry.estimatedLengthM, 1),
      entry.lengthSource === 'assigned-cables'
        ? 'aus Kabelstrecken geschätzt'
        : 'keine Kabellängen vorhanden',
    ]);
  });
  bom.lengthAssumptions.forEach((entry) => {
    const source =
      entry.source === 'fallback'
        ? entry.meters === 0
          ? 'keine Kabellängen vorhanden'
          : 'Platzhalter (keine Länge eingetragen, keine Route)'
        : entry.source === 'assumed'
          ? entry.storedM === undefined && entry.routedM === undefined
            ? 'aus Kabelstrecken geschätzt'
            : 'Planungsannahme (weicht von Route ab)'
          : entry.source === 'routed'
            ? 'geroutete Länge (weicht von Eintrag ab)'
            : 'eingetragen (weicht von Route ab)';
    push(['Laengenhinweis', entry.label, '', 'm', '', formatDeNumber(entry.meters, 1), source]);
  });

  return `\uFEFF${rows.join('\r\n')}\r\n`;
}

export interface ForumMarkdownMetrics {
  systemVoltage?: number;
  /** Exakte Nennspannung (z. B. 12,8 / 25,6 / 51,2 V) für die Ah/Tag-Rechnung. */
  nominalVoltage?: number;
  batteryCapacityAh?: number;
  /** Gesamte Nennenergie der Aufbaubatterien in Wh (auch bei gemischten Bankspannungen genau). */
  batteryEnergyWh?: number;
  /** `true`, wenn mehrere Aufbaubatterien ohne festgelegte Verschaltung vorliegen. */
  hasAmbiguousTopology?: boolean;
  /** `true`, wenn Aufbaubatterien unterschiedliche Nennspannungen haben. */
  hasMixedVoltages?: boolean;
  /** Gesamte Speicherkapazität der Powerstations in Wh. */
  powerstationCapacityWh?: number;
  solarWatts?: number;
  inverterWatts?: number;
  dailyConsumptionWh?: number;
  season?: 'summer' | 'winter';
  regionId?: SolarRegionId;
  month?: SolarMonth;
  regionLabel?: string;
  monthLabel?: string;
}

export interface ForumMarkdownWarning {
  severity?: 'critical' | 'error' | 'warning' | 'info';
  message: string;
}

export interface ForumMarkdownOptions {
  /** Aktive Planungsdomäne für Überschrift und Prüfhinweis. */
  viewMode?: 'electric' | 'water';
  /** Schreibgeschützter Teilen-Link (`#plan=...&view=ro`). */
  shareUrl?: string | null;
  /** Elektrische Eckdaten des Plans. */
  metrics?: ForumMarkdownMetrics;
  /** Offene Validierungswarnungen / Befunde. */
  warnings?: readonly ForumMarkdownWarning[];
  /** Markiert den Export als Entwurf, wenn kritische Befunde vorliegen. */
  hasCriticalFindings?: boolean;
  /** Optionaler Planstand-Hash (Kurzform wird im Footer genannt). */
  planFingerprint?: string;
}

export interface ForumMetricsScenarioOptions {
  regionId?: SolarRegionId;
  month?: SolarMonth | null;
}

/**
 * Berechnet kompakte elektrische Eckdaten direkt aus dem Plan-Snapshot für die
 * Forum-Zusammenfassung (rein funktional, ohne React-Hook-Abhängigkeit).
 */
export function computeForumMetrics(
  nodes: readonly Node[],
  season: 'summer' | 'winter' = 'summer',
  scenarioOptions?: ForumMetricsScenarioOptions
): ForumMarkdownMetrics {
  const nominalVoltage = Number(getSystemVoltage(nodes as Node[]));
  const systemVoltage = normalizeDisplayVoltage(nominalVoltage);
  const houseBank = summarizeHouseBankCapacity(nodes);
  const batteryCapacityAh = houseBank.nominalCapacityAh;
  const batteryEnergyWh = houseBank.nominalEnergyWh;
  const { totalWatts: solarWatts } = summarizeSolarNodes(nodes);
  let powerstationCapacityWh = 0;
  let inverterWatts = 0;

  for (const node of nodes) {
    const data = (node.data ?? {}) as Record<string, unknown>;
    if (node.type === 'powerstation') {
      const capWh = Number(data.capacityWh);
      if (Number.isFinite(capWh) && capWh > 0) powerstationCapacityWh += capWh;
    }
    if (node.type === 'inverter' || node.type === 'powerstation') {
      const w = Number(data.continuousPower ?? data.watts);
      if (Number.isFinite(w) && w > 0) inverterWatts = Math.max(inverterWatts, w);
    }
  }

  const regionId: SolarRegionId = isSolarRegionId(scenarioOptions?.regionId)
    ? scenarioOptions.regionId
    : DEFAULT_SOLAR_REGION_ID;
  const month: SolarMonth = isSolarMonth(scenarioOptions?.month)
    ? scenarioOptions.month
    : defaultMonthForSeason(season);

  const balance = calculateEnergyBalance({
    nodes,
    edges: [],
    systemVoltage: nominalVoltage,
    scenario: { regionId, month },
  });
  const dailyConsumptionWh = balance.consumption.totalWh;

  return {
    systemVoltage,
    nominalVoltage,
    batteryCapacityAh: batteryCapacityAh > 0 ? Math.round(batteryCapacityAh) : undefined,
    batteryEnergyWh: batteryEnergyWh > 0 ? Math.round(batteryEnergyWh) : undefined,
    ...(houseBank.hasAmbiguousTopology ? { hasAmbiguousTopology: true } : {}),
    ...(houseBank.hasMixedVoltages ? { hasMixedVoltages: true } : {}),
    powerstationCapacityWh: powerstationCapacityWh > 0 ? Math.round(powerstationCapacityWh) : undefined,
    solarWatts: solarWatts > 0 ? Math.round(solarWatts) : undefined,
    inverterWatts: inverterWatts > 0 ? Math.round(inverterWatts) : undefined,
    dailyConsumptionWh: dailyConsumptionWh > 0 ? Math.round(dailyConsumptionWh) : undefined,
    season,
    regionId,
    month,
    regionLabel: balance.assumptions.regionLabel,
    monthLabel: balance.assumptions.monthLabel,
  };
}

/**
 * Formatiert Stückliste, elektrische Eckdaten, offene Warnungen und den
 * schreibgeschützten Plan-Link als direkt kopierbares deutsches Forum-Markdown.
 * Bleibt bewusst auch bei kritischen Befunden verfügbar (als Entwurf markiert),
 * damit Nutzer ihren Stand zur Fehlersuche im Forum teilen können.
 */
export function bomToForumMarkdown(bom: BomData, options: ForumMarkdownOptions = {}): string {
  const isWater = options.viewMode === 'water';
  const warnings = options.warnings ?? [];
  const criticalCount = warnings.filter((w) => w.severity === 'critical' || w.severity === 'error').length;
  const isDraft = options.hasCriticalFindings === true || criticalCount > 0;
  const lines: string[] = [];

  if (isWater) {
    lines.push(isDraft ? '### Camper-Wasserplan (Entwurf)' : '### Camper-Wasserplan');
    if (isDraft) {
      lines.push(
        '> **Entwurf:** Der Wasserplan enthält noch offene kritische Befunde — bitte vor der Umsetzung prüfen.'
      );
    }
    lines.push(`> **Hinweis:** ${WATER_VERIFICATION_SCOPE_SHORT}`);
  } else {
    lines.push(isDraft ? '### Camper-Elektrikplan (Entwurf)' : '### Camper-Elektrikplan');
    if (isDraft) {
      lines.push(
        '> **Entwurf:** Der Plan enthält noch offene kritische Befunde — bitte vor der Umsetzung prüfen.'
      );
    }
  }

  // Elektrische Eckdaten (nur im Elektrikplan)
  const metrics = isWater ? undefined : options.metrics;
  const metricParts: string[] = [];
  if (metrics?.systemVoltage) metricParts.push(`Systemspannung: **${metrics.systemVoltage} V DC**`);
  if (metrics?.hasMixedVoltages && metrics.batteryEnergyWh) {
    metricParts.push(`Aufbaubatterie: **${metrics.batteryEnergyWh} Wh** (gemischte Spannungen)`);
  } else if (metrics?.batteryCapacityAh) {
    const suffix = metrics.hasAmbiguousTopology ? ' (Verschaltung offen, konservativ)' : '';
    metricParts.push(`Aufbaubatterie: **${metrics.batteryCapacityAh} Ah**${suffix}`);
  }
  if (metrics?.powerstationCapacityWh && metrics.powerstationCapacityWh > 0) {
    metricParts.push(`Powerstation: **${metrics.powerstationCapacityWh} Wh**`);
  }
  if (metrics?.solarWatts) metricParts.push(`Solar: **${metrics.solarWatts} Wp**`);
  if (metrics?.inverterWatts) metricParts.push(`Wechselrichter: **${metrics.inverterWatts} W**`);
  if (metrics?.dailyConsumptionWh) {
    const ahVoltage =
      metrics.nominalVoltage && metrics.nominalVoltage > 0 ? metrics.nominalVoltage : metrics.systemVoltage;
    const ah =
      ahVoltage && ahVoltage > 0 ? ` (~${Math.round(metrics.dailyConsumptionWh / ahVoltage)} Ah/Tag)` : '';
    metricParts.push(`Tagesverbrauch: **${metrics.dailyConsumptionWh} Wh/Tag**${ah}`);
  }
  if (metrics?.monthLabel && metrics?.regionLabel) {
    metricParts.push(`Szenario: **${metrics.monthLabel} · ${metrics.regionLabel}**`);
  }
  if (metricParts.length > 0) {
    lines.push('');
    lines.push('**Eckdaten:** ' + metricParts.join(' · '));
  }

  // Bauteile
  const componentEntries = Object.entries(bom.counts);
  if (componentEntries.length > 0) {
    lines.push('');
    lines.push('**Bauteile:**');
    for (const [type, count] of componentEntries) {
      lines.push(`- ${count}× ${componentTypeInfo(type).label}`);
    }
  }

  // Kabel & Querschnitte
  const dcEntries = sortedCableEntries(bom.cableLengths);
  const dcReturn = bom.dcReturnLengths ?? {};
  const acEntries = bom.acCableLengths ? sortedCableEntries(bom.acCableLengths) : [];
  const pipeEntries = Object.entries(bom.pipeLengths);
  const conduitEntries = bom.conduits ?? [];
  if (dcEntries.length > 0 || acEntries.length > 0 || pipeEntries.length > 0 || conduitEntries.length > 0) {
    lines.push('');
    lines.push('**Kabel & Leitungen:**');
    for (const [crossSection, meters] of dcEntries) {
      const returnMeters = dcReturn[crossSection] ?? 0;
      const totalMeters = meters + returnMeters;
      const suffix = returnMeters > 0 ? ' (inkl. Minus-Rückleitung)' : '';
      lines.push(
        `- DC ${formatCrossSectionDe(crossSection)} mm²: ca. ${formatFixedComma(totalMeters)} m${suffix}`
      );
    }
    for (const [crossSection, meters] of acEntries) {
      lines.push(`- 230 V 3G ${formatCrossSectionDe(crossSection)} mm²: ca. ${formatFixedComma(meters)} m`);
    }
    for (const entry of conduitEntries) {
      const lengthSuffix =
        entry.estimatedLengthM !== null
          ? `ca. ${formatFixedComma(entry.estimatedLengthM)} m (aus Kabelstrecken geschätzt)`
          : `${entry.count}× (Länge offen)`;
      lines.push(`- ${entry.label}: ${lengthSuffix}`);
    }
    if (bom.waterPipes && bom.waterPipes.length > 0) {
      for (const pipe of bom.waterPipes) {
        lines.push(`- ${pipe.label}: ca. ${formatFixedComma(pipe.meters)} m`);
      }
    } else {
      for (const [pipeType, meters] of pipeEntries) {
        const label =
          pipeType === 'gray' ? 'Abwasserrohr' : pipeType === 'hot' ? 'Warmwasserrohr' : 'Frischwasserrohr';
        lines.push(`- ${label}: ca. ${formatFixedComma(meters)} m`);
      }
    }
    for (const fitting of bom.waterFittings ?? []) {
      const dim = fitting.innerDiameterMm !== null ? `Ø ${fitting.innerDiameterMm} mm` : 'Ø prüfen';
      lines.push(
        `- Wasser-Zubehör ${dim}: ${fitting.clampCount}× Schlauchschellen W4, ${fitting.fittingCount}× Fittings`
      );
    }
  }

  // Sicherungen
  const fuses = bom.fuses ?? [];
  if (fuses.length > 0) {
    lines.push('');
    lines.push('**Sicherungen & Schutzorgane:**');
    for (const fuse of fuses) {
      lines.push(`- ${fuse.count}× ${fuse.label}`);
    }
  }

  // Offene Warnungen
  if (warnings.length > 0) {
    lines.push('');
    lines.push(`**Offene Prüfhinweise (${warnings.length}):**`);
    for (const warning of warnings.slice(0, 8)) {
      const badge =
        warning.severity === 'critical' || warning.severity === 'error'
          ? '[KRITISCH]'
          : warning.severity === 'warning'
            ? '[WARNUNG]'
            : '[HINWEIS]';
      lines.push(`- ${badge} ${warning.message}`);
    }
    if (warnings.length > 8) {
      lines.push(`- … und ${warnings.length - 8} weitere Hinweise im Plan.`);
    }
  }

  // Schreibgeschützter Plan-Link
  if (options.shareUrl) {
    lines.push('');
    lines.push(`**Schaltplan (schreibgeschützt ansehen):** ${options.shareUrl}`);
  }

  if (options.planFingerprint) {
    lines.push('');
    lines.push(`_Planstand: \`${options.planFingerprint.slice(0, 8)}\`_`);
  }

  return lines.join('\n');
}
