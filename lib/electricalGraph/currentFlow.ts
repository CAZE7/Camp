/**
 * lib/electricalGraph/currentFlow.ts — TOPOLOGIEABHÄNGIGE STROMBERECHNUNG.
 *
 * Warum dieses Modul existiert (AUDIT RC-1, scripts/probe/repro158.ts):
 *
 * Der frühere Betriebsstrom (`calculateEdgeCurrent`, Priorität 6) summte für
 * jede Kante ohne Endpunkt-Regel (Batterie→Shunt, Shunt→Schiene,
 * Schiene→Sicherungskasten, Subpanel-Zuleitung, Minus-Rückleitung) ALLE
 * Verbraucher des Plans — unabhängig von der Verdrahtung. Ergebnis:
 * Hauptleitung UND Nebenäste trugen den gleichen Gesamtstrom (UI: „Kabel
 * 200Ah Lithium → Smart Shunt: Ib = 158.7 A“).
 *
 * Dieses Modul rechnet den Strom aus der TOPOLOGIE:
 *
 *   1. KNOTENKLASSIFIKATION je Stromnetz (plus / minus / AC):
 *        - flexible Quelle = Batterie-String (liefert, was nachgefragt wird;
 *          die BMS-Grenze ist eine eigene Prüfung, kein Strom-Input)
 *        - fixe Quelle     = Ladegerät/Booster/MPP (DC-Ausgang),
 *          Wechselrichter-AC-Ausgang: fester, deklariert
 *        - Last            = 12-V-Verbraucher, Wechselrichter-DC-Eingang,
 *          230-V-Verbraucher, AC-Ladegerät (Eingangsseite)
 *        - Durchführung    = Schiene, Sicherungskasten, Shunt, Leerrohr,
 *          Massepunkt (führt weiter, ohne selbst Quelle/Last zu sein)
 *      Ladegeräte sind BEIDES: fixe Quelle (Ausgang) und Last
 *      (Eingangsbezug) — wie physikalisch korrekt.
 *
 *   2. BATTERIE-STRINGS: Batterie↔Batterie plus↔minus = Reihe (kollabiert
 *      zu EINER flexiblen Quelle — in Reihe fließt derselbe Strom durch alle
 *      Stringkabel), plus↔plus / minus↔minus = Parallel (Stränge teilen).
 *      Die VERDRAHTUNG ist die Wahrheit; eine abweichende Bank-Deklaration
 *      wird nur ausgewiesen (Notes), nicht überschrieben.
 *
 *   3. LASTFLUSS (b): Jede Last mit bekanntem Strom sucht ihre
 *      Versorgungspfade zu flexiblen Quellen. Der Strom wird GLEICHMÄSSIG
 *      auf die Pfade aufgeteilt (Parallelpfade aus identischen Kabeln
 *      tragen je den Anteil — Regel A1). Eine fixe Quelle im selben Netz
 *      mindert die flexible Quelle NICHT — konservativ volle Last (Regel
 *      A2: die fixe Quelle ist im ungünstigsten Moment still).
 *
 *   4. FIXE QUELLEN (a):
 *        - (a1) DC-Netz mit Batterie: Ladefluss zur Batterie (Equal-Split
 *          über die Batterien) — Regel A4.
 *        - (a2) Jeder erreichbaren Last: die Laststrom-Anteile, die diese
 *          Quelle speist (Pro-Rata ihrer Versorgungsfähigkeit, gedeckelt
 *          auf die Lastnachfrage) — Regel A3. Bedeckt u. a. die Insel
 *          (Wechselrichter→230-V-Last) und den Booster (Ausgang→Schiene).
 *
 *   5. BIDIREKTIONALE KABEL: Betriebsstrom = max(Lastfluss, Ladefluss) —
 *      nie die Summe (Last- und Ladefluss wirken zeitlich versetzt) —
 *      Regel A5.
 *
 * ALLES, was nicht bestimmbar ist, bleibt `null` (keine 0-A-Erfindung,
 * Regel M) und wird ausgewiesen. Die Berechnung ist DETERMINISTISCH
 * (sortierte Iteration, sortierte Pfadaufzählung, Pfad-Kappe) und
 * transparent: jede Kante trägt ihre `CableCurrentExplanation`.
 *
 * Schicht (ADR 0008): reine Domäne, keine UI-/Geometrie-Importe.
 */

import { calculateBoosterInputCurrent } from '../alternator';
import { FUSED_BUSBAR_MINUS_HANDLES, FUSED_BUSBAR_PLUS_HANDLES } from '../domain/fusedBusbar';
import type { CableEdgeData } from '../domain/cableEdgeData';
import { converterEfficiencyFraction } from '../domain/converterEfficiency';
import type { Edge, Node } from '../domain/graph';
import { handleDomain } from '../domain/handleDomains';
import { getSystemVoltage, VDE_SOLAR_VMP_VOLTAGE } from '../vde-standards';
import { getEdgeDomain } from '../electrical';
import { COPPER_RESISTIVITY_OHM_MM2_PER_M } from '../materials';
import {
  isPvPassthroughType,
  solarArrayTopologyOf,
  solarDropBasisVoltageOf,
  solarOperatingImpOf,
  type SolarArrayTopology,
  type SolarStringTopology,
} from '../solar';
import { compareIds } from '../sortOrder';
import { isInterlockedTransferSwitch } from './acSystem';
import { deriveBatteryBanks, type BatteryBankModel } from './batteryBank';
import {
  classifyConverterHandleSide,
  resolveDcdcSideVoltages,
  resolveDcVoltageIslands,
  type ConverterSide,
  type DcVoltageIslandModel,
} from './dcVoltageIslands';

// ============================================================================
// 1. TYPEN
// ============================================================================

/** Stromflussrichtung relativ zur gezeichneten Kante (from → to). */
export type FlowDirection = 'forward' | 'reverse' | 'bidirectional' | 'unknown';

/** Beitrag einer Komponente zum Strom einer Kante. */
export interface CurrentContribution {
  componentId: string;
  label: string;
  /** Rolle im Netz: Last (zieht Strom) oder Quelle (liefert). */
  role: 'load' | 'source';
  /** Gesamtstrom der Komponente in A. */
  current: number;
  /** Anteil, der auf DIESER Kante ankommt (A). */
  contribution: number;
}

/**
 * Wie der Strom eines Beitrags auf mehrere parallele Pfade verteilt wurde
 * (Auftrag Phase 2). Die Methode ist Teil des Ergebnisses, nicht der Prosa:
 * Ein Equal-Split ist nur bei NACHWEISLICH gleichwertigen Pfaden zulässig.
 */
export type CurrentSplitMethod =
  /** Nur ein Pfad — es gibt nichts zu verteilen. */
  | 'single-path'
  /** Mehrere Pfade, alle mit denselben (auch gleichermaßen fehlenden) Kabelwerten. */
  | 'equal-equivalent-paths'
  /** Mehrere Pfade, alle mit vollständigen Kabeldaten: I ~ G = 1/R. */
  | 'conductance-weighted'
  /** Mehrere Pfade, Datenlage unterschiedlich: konservativ voller Strom je Pfad. */
  | 'full-per-path-unknown'
  /** Kein Stromfluss (0 A / keine Last) — Verteilung nicht anwendbar. */
  | 'not-applicable';

/** Vertrauensgrad der Aufteilung (nie „erfundene Präzision“). */
export type CurrentSplitConfidence = 'computed' | 'assumed' | 'unknown';

/**
 * Maschinenlesbare Erklärung des Betriebsstroms EINER KANTE.
 *
 * `ib` (bzw. `operatingCurrent`) = null bedeutet: nicht bestimmbar
 * (Datenlücke) — bewusst unterscheidbar von 0 A (gemessen/gerechnet „keine
 * Last“).
 *
 * Auftrag Phase 4 verlangt für JEDE Leitung abrufbar:
 * `{ ib, contributingLoads, contributingSources, path, flowDirection,
 *    calculationMethod, assumptions }` — alle acht Felder stehen hier; die
 * historischen Namen (`operatingCurrent`, `upstreamSources`, `direction`)
 * bleiben als dieselben Werte erhalten, damit bestehende Konsumenten nicht
 * brechen.
 */
export interface CableCurrentExplanation {
  cableId: string;
  fromNodeId: string;
  toNodeId: string;
  /** Spannungsklasse des Stromkreises in V (12.8 / 230 / 18 MPP). */
  voltage: number;
  /** Betriebsstrom Ib in A; `null` = nicht bestimmbar. */
  operatingCurrent: number | null;
  /** Derselbe Wert wie `operatingCurrent` unter dem Namen der Normgröße I_b. */
  ib: number | null;
  /** Alle Beiträge, die auf dieser Kante ankommen (sortiert). */
  contributingLoads: readonly CurrentContribution[];
  /** Quellen-Beiträge, die diese Kante tragen (sortiert, symmetrisch zu den Lasten). */
  contributingSources: readonly CurrentContribution[];
  /** Quellen, deren Strom über diese Kante fließt (Knoten-IDs, sortiert). */
  upstreamSources: readonly string[];
  /** Lasten, deren Strom über diese Kante fließt (Knoten-IDs, sortiert). */
  downstreamLoads: readonly string[];
  /**
   * Knotenfolge in FLUSSRICHTUNG (Quelle → Last bzw. Last → Quelle, je nach
   * `direction`). Leer, wenn kein Pfad bestimmt ist.
   */
  path: readonly string[];
  direction: FlowDirection;
  /** Derselbe Wert wie `direction` unter dem Namen aus Auftrag Phase 4. */
  flowDirection: FlowDirection;
  /** Verteilungsregel der Parallelpfade (Phase 2). */
  splitMethod: CurrentSplitMethod;
  /** Vertrauensgrad der Verteilung. */
  splitConfidence: CurrentSplitConfidence;
  /** Berechnungsmethode (maschinenlesbar):
   *   'explicit-totalAmps' — deklarierte totalAmps (gewinnt)
   *   'solar-panel'        — Panelstrom (String-Kollaps, watts / Vmp)
   *   'flow-model'         — topologischer Fluss (Pfadaufzählung)
   *   'string-internal'    — internes Kabel eines Serien-Strings
   *   'no-flow'            — keine Last/Quelle im Abschnitt (0 A)
   *   'undetermined'       — Last ohne W/A-Angabe → nicht bestimmbar
   *   'excluded'           — kein Stromleiter (Wasser, fehlend, Schleife …)
   */
  calculationMethod: string;
  /** Explizit getätigte Annahmen — nie versteckt. */
  assumptions: readonly string[];
  /** Last-/Entladefluss-Komponente auf dieser Kante in A (nur bei `flow-model`). */
  readonly loadFlow?: number;
  /** Alternativer AC-Lastfluss (z. B. Wechselrichter hinter ATS) in A (nur bei `flow-model`). */
  readonly altLoadFlow?: number;
  /** Ladefluss-Komponente auf dieser Kante in A (nur bei `flow-model`). */
  readonly chargeFlow?: number;
  /** Flussrichtung der Lastfluss-Beiträge relativ zur Zeichenrichtung (nur bei `flow-model`). */
  readonly loadDirection?: 'forward' | 'reverse' | null;
  /** Flussrichtung der Ladefluss-Beiträge relativ zur Zeichenrichtung (nur bei `flow-model`). */
  readonly chargeDirection?: 'forward' | 'reverse' | null;
  /** Knotenfolge des Lastfluss-Pfads in physikalischer Flussrichtung (nur bei `flow-model`). */
  readonly loadPath?: readonly string[] | null;
  /** Knotenfolge des Ladefluss-Pfads in physikalischer Flussrichtung (nur bei `flow-model`). */
  readonly chargePath?: readonly string[] | null;
}

/**
 * Topologische Rolle eines Bauteils, das im selben Netz Quelle UND Last ist
 * (Auftrag Phase 3). Die Regel „Dual-Rolle bekommt pauschal den vollen Strom
 * auf jedem Anschluss“ ist damit ersetzt: Jede Kante trägt ihren Anteil nach
 * der Aufteilung ihres Pfades, und die Begründung steht im Modell.
 */
export type DualRoleTopology =
  /** Ein-/Ausgang im selben Netz (DC-DC-Wandler): Durchgang = Reihenglied. */
  | 'series-pass-through'
  /** Ein- und Ausgang galvanisch getrennt (AC-Ladegerät, Wechselrichter). */
  | 'galvanically-separated'
  /** Ein- und Ausgang auf getrennten Ästen desselben Netzes. */
  | 'independent-in-out'
  /** Beide Richtungen möglich (Wechselrichter mit AC-Ein- und -Ausgang). */
  | 'bidirectional-converter';

/**
 * KCL-Netto-Klemmenstrom EINER Batterie (bzw. ihres Serien-Strings) je
 * Betriebsregime (Entladen vs. Laden).
 *
 * Für parallele Batteriebänke (Daisy-Chain, Diagonal, Sammelschiene) entspricht
 * dies exakt dem Netto-Strom der jeweiligen Batterie (`I_ausgehend - I_eingehend`
 * im jeweiligen Regime), ohne Durchgangsstrom benachbarter Batterien doppelt zu
 * zählen.
 */
export interface BatteryNetCurrent {
  readonly batteryId: string;
  readonly stringId: string;
  /** Netto-Entladestrom dieser Batterie in A (Regime Lastfluss). */
  readonly dischargeA: number;
  /** Netto-Ladestrom dieser Batterie in A (Regime Ladefluss). */
  readonly chargeA: number;
}

/** Das vollständige Strommodell eines Plans. */
export interface CableCurrentModel {
  /** Kanten-ID → Erklärung (jede Kante genau einmal). */
  byEdgeId: ReadonlyMap<string, CableCurrentExplanation>;
  /** Batterie-ID → KCL-Netto-Klemmenstrom je Betriebsregime (Entladen / Laden). */
  byBatteryId: ReadonlyMap<string, BatteryNetCurrent>;
  /** DC-Systemspannung der Auslegung in V. */
  systemVoltageV: number;
  /** Aufgelöste DC-Spannungsinseln desselben Plans (einmalig mitgerechnet). */
  dcVoltageIslands: DcVoltageIslandModel;
  /** Knoten-ID → topologische Rolle (nur für Bauteile mit Doppelrolle gesetzt). */
  dualRoleTopology: ReadonlyMap<string, DualRoleTopology>;
  /** Modell-Hinweise (nie lautlose Vereinfachungen). */
  notes: readonly string[];
}

export interface ComputeCurrentsInput {
  nodes: readonly Node[];
  edges: readonly Edge<CableEdgeData>[];
  /** Systemspannung überschreiben (Standard: `getSystemVoltage`). */
  systemVoltageV?: number;
}

// ============================================================================
// 2. HILFSFUNKTIONEN
// ============================================================================

/** Pfad-Kappe (Determinismus + Laufzeit; > 256 Pfade sind pathologisch). */
const PATH_CAP = 256;

/** AC-Netzspannung des Modells (V). */
const AC_VOLTAGE_V = 230;

const numberField = (data: Record<string, unknown> | undefined, field: string): number | null => {
  const value = data?.[field];
  if (typeof value === 'number' && Number.isFinite(value)) return value >= 0 ? value : null;
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value.trim().replace(',', '.'));
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
};

const isSolarType = (nodeType: string | undefined): boolean =>
  nodeType === 'solar' || nodeType === 'roofSolar';

/** Elektrisch bekannte Knotentypen — alles andere (Wasser, Dach, …) scheidet aus. */
const ELECTRICAL_NODE_TYPES = new Set([
  'battery',
  'powerstation',
  'solar',
  'roofSolar',
  'shorePower',
  'transferSwitch',
  'inverter',
  'acBatteryCharger',
  'electroblock',
  'charger',
  'mpptController',
  'dcdcCharger',
  'consumer',
  'consumer230v',
  'fuse',
  'mainSwitch',
  'shunt',
  'ground',
  'busbar',
  'fusedBusbar',
  'conduit',
]);

const nodeLabelOf = (node: Node | undefined): string => {
  const label = (node?.data as { label?: unknown } | undefined)?.label;
  return typeof label === 'string' && label.trim() !== '' ? label : (node?.type ?? node?.id ?? '');
};

type Domain = 'DC_12V' | 'AC_230V' | 'Solar';

/**
 * Domäne einer Kante — dieselbe Autorität wie App & Engine
 * (gespeicherte `edgeDomain` gewinnt, sonst `getEdgeDomain`; Solar-Vorrang).
 */
export function edgeDomainOf(
  edge: Edge<CableEdgeData>,
  sourceType: string | undefined,
  targetType: string | undefined
): Domain {
  if (isSolarType(sourceType) || isSolarType(targetType)) return 'Solar';
  const stored = edge.data?.edgeDomain;
  if (stored === 'DC_12V' || stored === 'AC_230V' || stored === 'Solar') return stored;
  return getEdgeDomain(sourceType, targetType, edge.sourceHandle, edge.targetHandle);
}

/** Handle-Polarität: plus- bzw. minus-ähnlich, sonst null (in/out/unknown). */
function handlePolarity(handle: string | null | undefined): 'plus' | 'minus' | null {
  if (
    handle === 'plus' ||
    handle === 'pv_plus' ||
    handle === 'dc_in_plus' ||
    handle === 'dc_out_plus' ||
    handle === 'ac' ||
    handle === 'ac_out' ||
    handle === 'L' ||
    handle === 'output' ||
    (typeof handle === 'string' && FUSED_BUSBAR_PLUS_HANDLES.includes(handle))
  )
    return 'plus';
  if (
    handle === 'minus' ||
    handle === 'pv_minus' ||
    handle === 'dc_in_minus' ||
    handle === 'dc_out_minus' ||
    handle === 'N' ||
    handle === 'n' ||
    handle === 'neutral' ||
    handle === 'output_n' ||
    (typeof handle === 'string' && FUSED_BUSBAR_MINUS_HANDLES.includes(handle))
  )
    return 'minus';
  return null;
}

const roundCurrent = (value: number): number => Math.round(value * 100) / 100;

// ============================================================================
// 3. STROMNETZE & KLASSIFIKATION
// ============================================================================

type NetKind = 'plus' | 'minus' | 'ac';

/** Netz-Mitglied: Rollen können kombiniert sein (Ladegerät = Quelle + Last). */
interface NetMember {
  /** Knoten-ID im Netz (Batterien: String-ID) — Schlüssel der Flüsse. */
  nodeId: string;
  /** Originaler Plan-Knoten (bei Batterie-Strings der repräsentative Knoten). */
  node: string;
  /** Bauteiltyp des Originalknotens (`dcdcCharger`, `inverter`, …). */
  nodeType: string;
  /** Verriegelte Netzvorrangschaltung (ATS mit `interlocked === true`). */
  isInterlockedTransferSwitch: boolean;
  isFlexibleSource: boolean;
  isFixedSource: boolean;
  isSink: boolean;
  /** Darf Durchleitungsstrom tragen, auch wenn `isFixedSource` gilt (z. B. EBL-Verteilungsblock). */
  allowsPassThrough: boolean;
  /** Lastnachfrage in A (null = nicht deklariert) — relevant, wenn isSink. */
  loadDemand: number | null;
  /** Versorgungsfähigkeit in A (null = nicht deklariert) — relevant, wenn isFixedSource. */
  supply: number | null;
  label: string;
}

interface NetCable {
  edgeId: string;
  from: string;
  to: string;
}

interface FlowNet {
  kind: NetKind;
  members: Map<string, NetMember>;
  cables: NetCable[];
  adjacency: Map<
    string,
    Array<{ edgeId: string; other: string; fromHandle: string | null; toHandle: string | null }>
  >;
  /** Kanten-ID → Endpunkte (Netzknoten). */
  endpoints: Map<string, { from: string; to: string }>;
  /**
   * Kanten-ID → Plan-Knoten und Handle-IDs der beiden Enden. Damit ist
   * entscheidbar, ob ein Kabel an der EIN- oder AUSGANGSSEITE eines Wandlers
   * hängt (Auftrag Phase 3) — explizite Handle-IDs (`dc_in_*`, `dc_out_*`,
   * `ac_in`, `ac_out`) haben Vorrang vor der Kantenrichtung (`source`/`target`).
   */
  planEnds: Map<
    string,
    { source: string; target: string; sourceHandle: string | null; targetHandle: string | null }
  >;
}

interface BatteryString {
  id: string;
  batteryIds: string[];
  internalEdgeIds: string[];
}

/**
 * Elektrische Kabeldaten EINER Kante — Grundlage der gewichteten Aufteilung
 * (Auftrag Phase 2). `null` in einem Feld heißt „nicht angegeben“; daraus
 * entsteht nie eine erfundene Zahl.
 */
interface EdgeCableData {
  lengthM: number | null;
  crossSectionMm2: number | null;
  /** true = Länge ist eine Planungsannahme (`lengthIsAssumption`). */
  lengthIsAssumption: boolean;
}

interface PlanIndex {
  nodeById: Map<string, Node>;
  sortedNodes: Node[];
  sortedEdges: Edge<CableEdgeData>[];
  /** Kanten, deren Endknoten existieren. */
  validEdges: Edge<CableEdgeData>[];
  edgeDomain: Map<string, Domain>;
  /** Kanten-ID → gespeicherte Kabelparameter (Länge, Querschnitt). */
  cableData: Map<string, EdgeCableData>;
  strings: BatteryString[];
  stringOfBattery: Map<string, string>;
  /** Interne String-Kabel: edgeId → String-ID. */
  internalEdgeOfString: Map<string, string>;
  bankModel: BatteryBankModel;
  notes: string[];
}

/**
 * Indiziert den Plan: Knoten, Kanten, Domänen, Batterie-Strings (aus der
 * VERDRAHTUNG: plus↔minus = Reihe, plus↔plus / minus↔minus = Parallel).
 */
function buildPlanIndex(nodes: readonly Node[], edges: readonly Edge<CableEdgeData>[]): PlanIndex {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const sortedNodes = [...nodes].sort((a, b) => compareIds(a.id, b.id));
  const sortedEdges = [...edges].sort((a, b) => compareIds(a.id, b.id));

  const edgeDomain = new Map<string, Domain>();
  const validEdges: Edge<CableEdgeData>[] = [];
  const cableData = new Map<string, EdgeCableData>();
  for (const edge of sortedEdges) {
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    if (!sourceNode || !targetNode) continue; // fehlendes Ende: SYN-001-Territorium
    edgeDomain.set(edge.id, edgeDomainOf(edge, sourceNode.type, targetNode.type));
    const rawCrossSection = numberField(edge.data as Record<string, unknown> | undefined, 'crossSection');
    cableData.set(edge.id, {
      lengthM: numberField(edge.data as Record<string, unknown> | undefined, 'length'),
      crossSectionMm2: rawCrossSection !== null && rawCrossSection > 0 ? rawCrossSection : null,
      lengthIsAssumption: edge.data?.lengthIsAssumption === true,
    });
    validEdges.push(edge);
  }

  // ── Batterie-Strings (Union-Find über Serienkabeln) ─────────────────────
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root) as string;
    let cur = x;
    while (cur !== root) {
      const next = parent.get(cur) as string;
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  const union = (a: string, b: string): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(compareIds(ra, rb) < 0 ? ra : rb, compareIds(ra, rb) < 0 ? rb : ra);
  };

  const batteries = sortedNodes.filter((node) => node.type === 'battery');
  for (const battery of batteries) parent.set(battery.id, battery.id);

  const seriesEdges: Array<{ edgeId: string; batteryId: string }> = [];
  for (const edge of validEdges) {
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    if (sourceNode?.type !== 'battery' || targetNode?.type !== 'battery') continue;
    if (edgeDomain.get(edge.id) === 'AC_230V') continue;
    const sourcePol = handlePolarity(edge.sourceHandle);
    const targetPol = handlePolarity(edge.targetHandle);
    const isSeries =
      (sourcePol === 'plus' && targetPol === 'minus') || (sourcePol === 'minus' && targetPol === 'plus');
    if (!isSeries) continue;
    union(sourceNode.id, targetNode.id);
    seriesEdges.push({ edgeId: edge.id, batteryId: sourceNode.id });
  }

  const stringsById = new Map<string, BatteryString>();
  const stringOfBattery = new Map<string, string>();
  for (const battery of batteries) {
    const root = find(battery.id);
    let entry = stringsById.get(root);
    if (!entry) {
      entry = { id: `string:${root}`, batteryIds: [], internalEdgeIds: [] };
      stringsById.set(root, entry);
    }
    entry.batteryIds.push(battery.id);
    stringOfBattery.set(battery.id, entry.id);
  }
  for (const { edgeId, batteryId } of seriesEdges) {
    const entry = stringsById.get(find(batteryId));
    if (!entry) continue;
    entry.internalEdgeIds.push(edgeId);
  }
  const internalEdgeOfString = new Map<string, string>();
  const strings: BatteryString[] = [];
  for (const entry of stringsById.values()) {
    entry.internalEdgeIds.sort();
    for (const edgeId of entry.internalEdgeIds) internalEdgeOfString.set(edgeId, entry.id);
    strings.push(entry);
  }
  strings.sort((a, b) => compareIds(a.id, b.id));

  const notes: string[] = [];

  // ── Bank-Abgleich: Verdrahtung vs. Deklaration (Deklaration ≠ Wahrheit) ─
  const stringById = new Map(strings.map((entry) => [entry.id, entry]));
  const bankModel = deriveBatteryBanks(nodes);
  for (const bank of bankModel.banks) {
    if (!bank.declared) continue;
    if (bank.topology === 'parallel') {
      const memberStringIds = new Set(
        bank.batteryIds.map((id) => stringOfBattery.get(id)).filter((v): v is string => v !== undefined)
      );
      const maxWiredSeriesCount = Math.max(
        0,
        ...[...memberStringIds].map((id) => stringById.get(id)?.batteryIds.length ?? 0)
      );
      if (maxWiredSeriesCount > 1) {
        notes.push(
          `Bank „${bank.id}“ deklariert Parallel, die Verdrahtung zeigt ${maxWiredSeriesCount} Batterien in Reihe — der Strom teilt sich auf die VERDRAHTETEN Stränge; Bank-Angabe prüfen.`
        );
      }
    }
    if (bank.topology === 'series-parallel' && bank.parallelCount > 1) {
      const memberStrings = new Set(
        bank.batteryIds.map((id) => stringOfBattery.get(id)).filter((v): v is string => v !== undefined)
      );
      if (memberStrings.size !== bank.parallelCount) {
        notes.push(
          `Bank „${bank.id}“ deklariert ${bank.parallelCount} parallele Stränge, die Verdrahtung zeigt ${memberStrings.size} — der Strom teilt sich auf die VERDRAHTETEN Stränge; Bank-Angabe prüfen.`
        );
      }
    }
  }

  return {
    nodeById,
    sortedNodes,
    sortedEdges,
    validEdges,
    edgeDomain,
    cableData,
    strings,
    stringOfBattery,
    internalEdgeOfString,
    bankModel,
    notes,
  };
}

interface AcOutputLoad {
  watts: number;
  hasUnknownLoad: boolean;
}

type TransferSwitchInputHandle = 'ac_inv_in' | 'ac_shore_in';

function transferSwitchInputHandleOf(handleId: string | null | undefined): TransferSwitchInputHandle | null {
  if (handleId === 'ac_inv_in' || handleId === 'ac_shore_in') return handleId;
  return null;
}

/**
 * Verriegelte Netzvorrangschaltung (ATS): `ac_inv_in` und `ac_shore_in` sind
 * gegeneinander isoliert. Fehlende oder unbekannte Handles schließen konservativ
 * nicht aus (fail-closed), und nicht verriegelte ATS koppeln alle Ports.
 */
function isBlockedTransferSwitchTransition(
  node: Node | undefined,
  entryInput: TransferSwitchInputHandle | null | undefined,
  exitHandle: string | null | undefined
): boolean {
  if (!isInterlockedTransferSwitch(node)) return false;
  const exitInput = transferSwitchInputHandleOf(exitHandle);
  return entryInput !== null && entryInput !== undefined && exitInput !== null && entryInput !== exitInput;
}

function isBlockedNetTransferSwitchTransition(
  net: FlowNet,
  nodeId: string,
  entryInput: TransferSwitchInputHandle | null | undefined,
  exitHandle: string | null
): boolean {
  if (net.kind !== 'ac') return false;
  const member = net.members.get(nodeId);
  if (!member?.isInterlockedTransferSwitch) return false;
  const exitInput = transferSwitchInputHandleOf(exitHandle);
  return entryInput !== null && entryInput !== undefined && exitInput !== null && entryInput !== exitInput;
}

function withAtsInput(
  atsInputs: ReadonlyMap<string, TransferSwitchInputHandle>,
  atsId: string,
  inputHandle: TransferSwitchInputHandle | null
): ReadonlyMap<string, TransferSwitchInputHandle> {
  if (inputHandle === null || atsInputs.get(atsId) === inputHandle) return atsInputs;
  const next = new Map(atsInputs);
  next.set(atsId, inputHandle);
  return next;
}

/**
 * AC-Ausgangslast (W) eines Wechselrichters (BFS über AC-Kanten ab der
 * Ausgangsseite — `ac_in` und `shorePower` werden nicht überschritten, damit
 * direkte Landstrom-Verbraucher nicht dem Wechselrichter zugeschlagen werden).
 */
function buildAcIslandWatts(index: PlanIndex): (inverterId: string) => AcOutputLoad {
  const acAdjacency = new Map<
    string,
    Array<{ other: string; fromHandle: string | null; toHandle: string | null; isTargetAcIn: boolean }>
  >();
  for (const edge of index.validEdges) {
    if (index.edgeDomain.get(edge.id) !== 'AC_230V') continue;
    const a = acAdjacency.get(edge.source) ?? [];
    a.push({
      other: edge.target,
      fromHandle: edge.sourceHandle ?? null,
      toHandle: edge.targetHandle ?? null,
      isTargetAcIn: false,
    });
    acAdjacency.set(edge.source, a);
    const b = acAdjacency.get(edge.target) ?? [];
    b.push({
      other: edge.source,
      fromHandle: edge.targetHandle ?? null,
      toHandle: edge.sourceHandle ?? null,
      isTargetAcIn: edge.targetHandle === 'ac_in',
    });
    acAdjacency.set(edge.target, b);
  }
  const visitKeyOf = (nodeId: string, atsInputs: ReadonlyMap<string, TransferSwitchInputHandle>): string =>
    isInterlockedTransferSwitch(index.nodeById.get(nodeId))
      ? `${nodeId}\0${atsInputs.get(nodeId) ?? ''}`
      : nodeId;

  return (inverterId: string): AcOutputLoad => {
    const emptyAtsInputs = new Map<string, TransferSwitchInputHandle>();
    const visited = new Set<string>([visitKeyOf(inverterId, emptyAtsInputs)]);
    const queue: Array<{ nodeId: string; atsInputs: ReadonlyMap<string, TransferSwitchInputHandle> }> = [
      { nodeId: inverterId, atsInputs: emptyAtsInputs },
    ];
    let total = 0;
    let hasUnknownLoad = false;
    while (queue.length > 0) {
      const current = queue.shift();
      if (current === undefined) break;
      const currentNode = index.nodeById.get(current.nodeId);
      const currentIsInterlockedAts = isInterlockedTransferSwitch(currentNode);
      const enteredInput = current.atsInputs.get(current.nodeId) ?? null;
      for (const step of acAdjacency.get(current.nodeId) ?? []) {
        if (current.nodeId === inverterId && step.isTargetAcIn) continue;
        if (isBlockedTransferSwitchTransition(currentNode, enteredInput, step.fromHandle)) continue;
        let nextAtsInputs = current.atsInputs;
        if (currentIsInterlockedAts) {
          nextAtsInputs = withAtsInput(
            nextAtsInputs,
            current.nodeId,
            transferSwitchInputHandleOf(step.fromHandle)
          );
        }
        const next = step.other;
        const node = index.nodeById.get(next);
        if (isInterlockedTransferSwitch(node)) {
          nextAtsInputs = withAtsInput(nextAtsInputs, next, transferSwitchInputHandleOf(step.toHandle));
        }
        const key = visitKeyOf(next, nextAtsInputs);
        if (visited.has(key)) continue;
        visited.add(key);
        if (node?.type === 'shorePower') continue;
        if (node?.type === 'consumer230v') {
          const w = numberField(node.data as Record<string, unknown>, 'watts');
          if (w === null) hasUnknownLoad = true;
          else total += w;
        }
        queue.push({ nodeId: next, atsInputs: nextAtsInputs });
      }
    }
    return { watts: total, hasUnknownLoad };
  };
}

/**
 * Solar-Teilgraph des Plans: Knoten + Kanten mit Domain 'Solar'.
 * Kehrt aus `buildSolarGraph` zurück, damit Kantenstrom und Quellenstrom
 * (MPP-Zuleitung) aus EINER Graphanalyse entstehen.
 */
type SolarPolarity = 'plus' | 'minus' | 'unknown';

const SOLAR_TERMINAL_POLARITIES: readonly SolarPolarity[] = ['plus', 'minus', 'unknown'];

const solarTerminalKey = (nodeId: string, polarity: SolarPolarity): string => `${nodeId}\0${polarity}`;

interface SolarGraph {
  adjacency: Map<string, Array<{ edgeId: string; other: string }>>;
  isSolarNode: (nodeId: string) => boolean;
  /** Gehört die Kante zum PV-Teilgraphen (direkte Solar-Kante oder PV-erreichbare Passthrough-Kante)? */
  isSolarEdge: (edgeId: string) => boolean;
  /** Destinationsknoten (nicht-solar), die von `start` über Solar-Kanten erreichbar sind. */
  targetsOf: (start: string) => string[];
  /** Alle Pfade von `start` (über mind. einen aktiven Pol) zu EINEM Ziel nutzen `edgeId`? */
  allPathsUseEdge: (start: string, edgeId: string) => boolean;
  /** Panels, deren gesamter Strom die Kante `edgeId` durchfließt (bestimmte Topologie). */
  panelsFeeding: (edgeId: string) => string[];
  /** Panels, deren einziger Sink der Knoten `nodeId` ist (MPP-Zuleitung). */
  panelsFeedingNode: (nodeId: string) => string[];
  /** Panels mit mehrdeutiger Speisung (Pfade enden an verschiedenen nicht-solaren Knoten). */
  ambiguousPanels: () => string[];
  /** Solar-Panels mit gemischten polarisierten und unpolarisierten Kanten (Polaritäts-Mehrdeutigkeit). */
  polarityAmbiguousPanels: () => string[];
  panelWatts: (nodeId: string) => number | null;
}

function buildSolarGraph(index: PlanIndex): SolarGraph {
  const adjacency = new Map<string, Array<{ edgeId: string; other: string }>>();
  const polarizedAdjacency = new Map<
    string,
    Array<{ edgeId: string; otherNodeId: string; otherPolarity: SolarPolarity }>
  >();
  const polaritiesByPanel = new Map<string, Set<SolarPolarity>>();
  const solarEdgeIds = new Set<string>();

  const isSolarNode = (nodeId: string): boolean => isSolarType(index.nodeById.get(nodeId)?.type);
  const isPvBusbarNode = (nodeId: string): boolean => {
    const type = index.nodeById.get(nodeId)?.type;
    return type === 'busbar' || type === 'fusedBusbar';
  };
  const isPassivePvPassthroughNode = (nodeId: string): boolean => {
    const type = index.nodeById.get(nodeId)?.type;
    return !isSolarType(type) && isPvPassthroughType(type);
  };

  /**
   * Verhindert das Überqueren von Nicht-Solar-Klemmen (z. B. DC-Ausgang eines
   * MPPT oder DC-Ein-/Ausgang einer Powerstation) zu passiven PV-Passthrough-
   * Knoten (Sammelschiene, Sicherung, Leerrohr). Direkte Panel↔Regler-Kanten
   * bleiben unverändert erlaubt.
   */
  const isBlockedControllerEdge = (edge: Edge<CableEdgeData>): boolean => {
    const sourceNode = index.nodeById.get(edge.source);
    const targetNode = index.nodeById.get(edge.target);
    if (!sourceNode || !targetNode) return false;
    if (isSolarType(sourceNode.type) || isSolarType(targetNode.type)) return false;
    if (sourceNode.type === 'mpptController' || sourceNode.type === 'powerstation') {
      if (handleDomain(sourceNode.type, edge.sourceHandle, 'source') !== 'Solar') return true;
    }
    if (targetNode.type === 'mpptController' || targetNode.type === 'powerstation') {
      if (handleDomain(targetNode.type, edge.targetHandle, 'target') !== 'Solar') return true;
    }
    return false;
  };

  const recordPanelPolarity = (nodeId: string, polarity: SolarPolarity): void => {
    if (!isSolarNode(nodeId)) return;
    const set = polaritiesByPanel.get(nodeId) ?? new Set<SolarPolarity>();
    set.add(polarity);
    polaritiesByPanel.set(nodeId, set);
  };

  const panelIds = index.sortedNodes.filter((node) => isSolarType(node.type)).map((node) => node.id);

  // 1) Direkte Solar-Kanten und potenzielle Passthrough-zu-Passthrough-Kanten sammeln,
  //    dann per polaritätsbewusster BFS ab allen Panels nur PV-erreichbare
  //    Passthrough-Kanten (z. B. fuse → busbar im PV-Kreis) aufnehmen.
  const candidateAdj = new Map<
    string,
    Array<{
      edge: Edge<CableEdgeData>;
      otherNodeId: string;
      otherPolarity: SolarPolarity;
      isPassthroughBridge: boolean;
    }>
  >();

  const addCandidateEdge = (edge: Edge<CableEdgeData>, isPassthroughBridge: boolean): void => {
    const pSource: SolarPolarity = handlePolarity(edge.sourceHandle) ?? 'unknown';
    const pTarget: SolarPolarity = handlePolarity(edge.targetHandle) ?? 'unknown';
    const sourceKey = solarTerminalKey(edge.source, pSource);
    const targetKey = solarTerminalKey(edge.target, pTarget);
    const sa = candidateAdj.get(sourceKey) ?? [];
    sa.push({ edge, otherNodeId: edge.target, otherPolarity: pTarget, isPassthroughBridge });
    candidateAdj.set(sourceKey, sa);
    const tb = candidateAdj.get(targetKey) ?? [];
    tb.push({ edge, otherNodeId: edge.source, otherPolarity: pSource, isPassthroughBridge });
    candidateAdj.set(targetKey, tb);
  };

  const directSolarEdges: Edge<CableEdgeData>[] = [];
  for (const edge of index.validEdges) {
    const domain = index.edgeDomain.get(edge.id);
    if (domain === 'Solar') {
      if (isBlockedControllerEdge(edge)) continue;
      directSolarEdges.push(edge);
      addCandidateEdge(edge, false);
    } else if (
      domain !== 'AC_230V' &&
      isPassivePvPassthroughNode(edge.source) &&
      isPassivePvPassthroughNode(edge.target)
    ) {
      addCandidateEdge(edge, true);
    }
  }

  const pvReachableBridgeEdges = new Map<string, Edge<CableEdgeData>>();
  for (const panelId of panelIds) {
    for (const startPolarity of SOLAR_TERMINAL_POLARITIES) {
      const startKey = solarTerminalKey(panelId, startPolarity);
      if (!candidateAdj.has(startKey)) continue;
      const seen = new Set<string>([startKey]);
      const queue: Array<{ nodeId: string; polarity: SolarPolarity }> = [
        { nodeId: panelId, polarity: startPolarity },
      ];
      while (queue.length > 0) {
        const current = queue.shift()!;
        const key = solarTerminalKey(current.nodeId, current.polarity);
        for (const step of candidateAdj.get(key) ?? []) {
          if (!isSolarNode(step.otherNodeId) && !isPassivePvPassthroughNode(step.otherNodeId)) {
            continue;
          }
          if (
            isPassivePvPassthroughNode(step.otherNodeId) &&
            startPolarity !== 'unknown' &&
            step.otherPolarity !== 'unknown' &&
            step.otherPolarity !== startPolarity
          ) {
            continue;
          }
          if (step.isPassthroughBridge) {
            pvReachableBridgeEdges.set(step.edge.id, step.edge);
          }
          const nextKey = solarTerminalKey(step.otherNodeId, step.otherPolarity);
          if (!seen.has(nextKey)) {
            seen.add(nextKey);
            queue.push({ nodeId: step.otherNodeId, polarity: step.otherPolarity });
          }
          if (isPassivePvPassthroughNode(step.otherNodeId) && !isPvBusbarNode(step.otherNodeId)) {
            if (startPolarity !== 'unknown' && step.otherPolarity === 'unknown') {
              const matchedKey = solarTerminalKey(step.otherNodeId, startPolarity);
              if (!seen.has(matchedKey)) {
                seen.add(matchedKey);
                queue.push({ nodeId: step.otherNodeId, polarity: startPolarity });
              }
            } else if (startPolarity !== 'unknown' && step.otherPolarity === startPolarity) {
              const unknownKey = solarTerminalKey(step.otherNodeId, 'unknown');
              if (!seen.has(unknownKey)) {
                seen.add(unknownKey);
                queue.push({ nodeId: step.otherNodeId, polarity: 'unknown' });
              }
            }
          }
        }
      }
    }
  }

  const indexSolarEdge = (edge: Edge<CableEdgeData>): void => {
    if (solarEdgeIds.has(edge.id)) return;
    solarEdgeIds.add(edge.id);
    const a = adjacency.get(edge.source) ?? [];
    a.push({ edgeId: edge.id, other: edge.target });
    adjacency.set(edge.source, a);
    const b = adjacency.get(edge.target) ?? [];
    b.push({ edgeId: edge.id, other: edge.source });
    adjacency.set(edge.target, b);

    const pSource: SolarPolarity = handlePolarity(edge.sourceHandle) ?? 'unknown';
    const pTarget: SolarPolarity = handlePolarity(edge.targetHandle) ?? 'unknown';
    recordPanelPolarity(edge.source, pSource);
    recordPanelPolarity(edge.target, pTarget);

    const sourceKey = solarTerminalKey(edge.source, pSource);
    const targetKey = solarTerminalKey(edge.target, pTarget);
    const pa = polarizedAdjacency.get(sourceKey) ?? [];
    pa.push({ edgeId: edge.id, otherNodeId: edge.target, otherPolarity: pTarget });
    polarizedAdjacency.set(sourceKey, pa);
    const pb = polarizedAdjacency.get(targetKey) ?? [];
    pb.push({ edgeId: edge.id, otherNodeId: edge.source, otherPolarity: pSource });
    polarizedAdjacency.set(targetKey, pb);
  };

  for (const edge of directSolarEdges) indexSolarEdge(edge);
  for (const edge of [...pvReachableBridgeEdges.values()].sort((a, b) => compareIds(a.id, b.id))) {
    indexSolarEdge(edge);
  }

  /**
   * Erreichbare nicht-solare Zielknoten ausgehend von einem Pol `(start, startPolarity)`.
   *
   * Interne Panel-Übergänge folgen der physikalischen Stromrichtung:
   * - Vorwärts (`plus`): Eintritt am `minus`-Pol eines Serien-Panels führt intern zum `plus`-Pol.
   * - Rückleiter (`minus`): Eintritt am `plus`-Pol eines Serien-Panels führt intern zum `minus`-Pol.
   * - Unpolarisiert (`unknown`): kein interner Polwechsel.
   *
   * Passive PV-Passthrough-Knoten (`busbar`, `fusedBusbar`, `fuse`, `conduit`) werden
   * durchquert statt als Ziel-Sink zu terminieren:
   * - `busbar`/`fusedBusbar` isolieren `plus`- und `minus`-Schienen strikt.
   * - `fuse`/`conduit` erlauben unpolarisierte Übergänge (`unknown` ↔ `startPolarity`),
   *   ohne je zwischen `plus` und `minus` zu wechseln.
   */
  const targetsOfTerminal = (
    start: string,
    startPolarity: SolarPolarity,
    excludedEdgeId?: string
  ): string[] => {
    const startKey = solarTerminalKey(start, startPolarity);
    if (!polarizedAdjacency.has(startKey)) return [];
    const targets = new Set<string>();
    const seen = new Set<string>([startKey]);
    const queue: Array<{ nodeId: string; polarity: SolarPolarity }> = [
      { nodeId: start, polarity: startPolarity },
    ];

    while (queue.length > 0) {
      const current = queue.shift()!;
      const key = solarTerminalKey(current.nodeId, current.polarity);
      for (const edge of polarizedAdjacency.get(key) ?? []) {
        if (excludedEdgeId !== undefined && edge.edgeId === excludedEdgeId) continue;
        if (isSolarNode(edge.otherNodeId)) {
          const nextKey = solarTerminalKey(edge.otherNodeId, edge.otherPolarity);
          if (!seen.has(nextKey)) {
            seen.add(nextKey);
            queue.push({ nodeId: edge.otherNodeId, polarity: edge.otherPolarity });
          }
          // Gerichteter interner Serien-Übergang durch das nächste Solarmodul.
          if (startPolarity === 'plus' && edge.otherPolarity === 'minus') {
            const oppKey = solarTerminalKey(edge.otherNodeId, 'plus');
            if (!seen.has(oppKey)) {
              seen.add(oppKey);
              queue.push({ nodeId: edge.otherNodeId, polarity: 'plus' });
            }
          } else if (startPolarity === 'minus' && edge.otherPolarity === 'plus') {
            const oppKey = solarTerminalKey(edge.otherNodeId, 'minus');
            if (!seen.has(oppKey)) {
              seen.add(oppKey);
              queue.push({ nodeId: edge.otherNodeId, polarity: 'minus' });
            }
          }
          continue;
        }
        if (isPassivePvPassthroughNode(edge.otherNodeId)) {
          if (
            startPolarity !== 'unknown' &&
            edge.otherPolarity !== 'unknown' &&
            edge.otherPolarity !== startPolarity
          ) {
            continue;
          }
          const nextKey = solarTerminalKey(edge.otherNodeId, edge.otherPolarity);
          if (!seen.has(nextKey)) {
            seen.add(nextKey);
            queue.push({ nodeId: edge.otherNodeId, polarity: edge.otherPolarity });
          }
          if (!isPvBusbarNode(edge.otherNodeId) && startPolarity !== 'unknown') {
            if (edge.otherPolarity === 'unknown') {
              const matchedKey = solarTerminalKey(edge.otherNodeId, startPolarity);
              if (!seen.has(matchedKey)) {
                seen.add(matchedKey);
                queue.push({ nodeId: edge.otherNodeId, polarity: startPolarity });
              }
            } else if (edge.otherPolarity === startPolarity) {
              const unknownKey = solarTerminalKey(edge.otherNodeId, 'unknown');
              if (!seen.has(unknownKey)) {
                seen.add(unknownKey);
                queue.push({ nodeId: edge.otherNodeId, polarity: 'unknown' });
              }
            }
          }
          continue;
        }
        if (
          startPolarity !== 'unknown' &&
          edge.otherPolarity !== 'unknown' &&
          edge.otherPolarity !== startPolarity
        ) {
          continue;
        }
        targets.add(edge.otherNodeId);
      }
    }
    return [...targets].sort();
  };

  const targetsOf = (start: string): string[] => {
    const targets = new Set<string>();
    for (const polarity of SOLAR_TERMINAL_POLARITIES) {
      for (const target of targetsOfTerminal(start, polarity)) {
        targets.add(target);
      }
    }
    return [...targets].sort();
  };

  const allPathsUseEdge = (start: string, edgeId: string): boolean => {
    for (const polarity of SOLAR_TERMINAL_POLARITIES) {
      const terminalTargets = targetsOfTerminal(start, polarity);
      if (terminalTargets.length !== 1) continue;
      if (targetsOfTerminal(start, polarity, edgeId).length === 0) {
        return true;
      }
    }
    return false;
  };

  const panelsFeeding = (edgeId: string): string[] => {
    const feeding: string[] = [];
    for (const panelId of panelIds) {
      const targets = targetsOf(panelId);
      if (targets.length !== 1) continue; // isoliert oder mehrdeutig
      if (allPathsUseEdge(panelId, edgeId)) feeding.push(panelId);
    }
    return feeding;
  };

  const panelsFeedingNode = (nodeId: string): string[] => {
    const feeding: string[] = [];
    for (const panelId of panelIds) {
      const targets = targetsOf(panelId);
      if (targets.length !== 1) continue; // isoliert oder mehrdeutig
      if (targets[0] === nodeId) feeding.push(panelId);
    }
    return feeding;
  };

  const ambiguousPanels = (): string[] =>
    panelIds.filter((panelId) => {
      const targets = targetsOf(panelId);
      return targets.length > 1;
    });

  const polarityAmbiguousPanels = (): string[] =>
    panelIds.filter((panelId) => {
      const polarities = polaritiesByPanel.get(panelId);
      if (!polarities || !polarities.has('unknown')) return false;
      return polarities.has('plus') || polarities.has('minus');
    });

  return {
    adjacency,
    isSolarNode,
    isSolarEdge: (edgeId: string) => solarEdgeIds.has(edgeId),
    targetsOf,
    allPathsUseEdge,
    panelsFeeding,
    panelsFeedingNode,
    ambiguousPanels,
    polarityAmbiguousPanels,
    panelWatts: (nodeId: string) =>
      numberField(index.nodeById.get(nodeId)?.data as Record<string, unknown>, 'watts'),
  };
}

/**
 * Solar-Stringstrom (A) einer Solar-Kante: alle Panels, deren gesamter
 * Strom die Kante durchfließt (Reihe: alle Panels vor der Kante; Parallel:
 * nur der eigene Ast). Mehrdeutige Speisung (ein Panel speist zwei Sinks)
 * oder ungeklärte Polarität ⇒ nicht bestimmbar (null) — keine Stillschätzung (Regel M).
 */
function buildSolarCableCurrent(
  index: PlanIndex,
  graph: SolarGraph,
  solarTopology: SolarArrayTopology,
  notes: string[]
): Map<string, number | null> {
  const currentOf = new Map<string, number | null>();
  const ambiguous = graph.ambiguousPanels();
  if (ambiguous.length > 0) {
    notes.push(
      `Solar-Speisung mehrdeutig (Panel ${ambiguous.join(', ')} erreicht mehrere Sink-Knoten über Solar-Kabel) — betroffene Solar-Kabel sind nicht bestimmbar.`
    );
  }
  const polarityAmbiguous = graph.polarityAmbiguousPanels();
  if (solarTopology.ambiguousEdges.length > 0 || polarityAmbiguous.length > 0) {
    notes.push(
      'Solar-Polarität mehrdeutig (fehlende oder gemischte Polaritäts-Handles im PV-Kreis) — betroffene Solar-Kabel sind nicht bestimmbar.'
    );
  }
  // Solar-Komponente, in der ein mehrdeutiges Panel oder eine unpolarisierte Zwischenkante hängt ⇒ Kante null.
  const componentOf = (start: string): Set<string> => {
    const seen = new Set<string>([start]);
    const stack = [start];
    while (stack.length > 0) {
      const current = stack.pop() as string;
      for (const edge of graph.adjacency.get(current) ?? []) {
        if (seen.has(edge.other)) continue;
        seen.add(edge.other);
        stack.push(edge.other);
      }
    }
    return seen;
  };
  const ambiguousComponents = new Set<string>();
  for (const panelId of ambiguous) {
    for (const nodeId of componentOf(panelId)) ambiguousComponents.add(nodeId);
  }
  for (const panelId of polarityAmbiguous) {
    for (const nodeId of componentOf(panelId)) ambiguousComponents.add(nodeId);
  }
  for (const ambEdge of solarTopology.ambiguousEdges) {
    for (const nodeId of componentOf(ambEdge.sourceId)) ambiguousComponents.add(nodeId);
    for (const nodeId of componentOf(ambEdge.targetId)) ambiguousComponents.add(nodeId);
  }

  for (const edge of index.validEdges) {
    if (!graph.isSolarEdge(edge.id)) continue;
    if (ambiguousComponents.has(edge.source) || ambiguousComponents.has(edge.target)) {
      currentOf.set(edge.id, null);
      continue;
    }
    const feeding = graph.panelsFeeding(edge.id);
    if (feeding.length === 0) {
      // Regel M: Erreicht mindestens ein Panel der Komponente einen Sink, ist der Strom
      // wegen paralleler/unbestimmter Pfade nicht bestimmbar (null) — niemals still 0 A.
      const component = componentOf(edge.source);
      const hasLivePanel = [...component].some(
        (nodeId) => graph.isSolarNode(nodeId) && graph.targetsOf(nodeId).length > 0
      );
      if (hasLivePanel) {
        currentOf.set(edge.id, null);
        continue;
      }
      // Isolierter/offener Solar-Kreis ohne Sink: 0 A bei deklarierter Panel-Angabe, sonst null.
      const declarationCandidates =
        graph.isSolarNode(edge.source) || graph.isSolarNode(edge.target)
          ? [edge.source, edge.target]
          : [...component];
      const anyPanelDeclared = declarationCandidates.some((nodeId) => {
        if (!graph.isSolarNode(nodeId)) return false;
        const data = index.nodeById.get(nodeId)?.data as Record<string, unknown> | undefined;
        return graph.panelWatts(nodeId) !== null || numberField(data, 'amps') !== null;
      });
      currentOf.set(edge.id, anyPanelDeclared ? 0 : null);
      continue;
    }
    // Gruppierung nach Serien-String (NsMp-Topologie): jeder Serienstrang trägt
    // seinen Betriebs-Imp genau einmal; parallele Stränge addieren ihre Imp.
    const seenStrings = new Map<string, SolarStringTopology>();
    let totalImp = 0;
    for (const panelId of feeding) {
      const str = solarTopology.stringByPanelId.get(panelId);
      if (str) {
        if (!seenStrings.has(str.id)) {
          seenStrings.set(str.id, str);
          totalImp += toNumber(str.imp);
        }
      } else {
        totalImp += toNumber(solarOperatingImpOf(index.nodeById.get(panelId)));
      }
    }
    currentOf.set(edge.id, roundCurrent(totalImp));
  }
  return currentOf;
}

/**
 * Baut EIN Stromnetz (plus / minus / AC) mit klassifizierten Mitgliedern.
 *
 * `supplyOf`/`demandOf` liefern die Knotenwerte je Netzart; Batterien werden
 * zu Strings kollabiert (string-IDs sind flexible Quellen).
 */
function buildFlowNet(
  index: PlanIndex,
  kind: NetKind,
  systemVoltageV: number,
  acIslandWattsOf: (inverterId: string) => AcOutputLoad,
  solarGraph: SolarGraph,
  dcIslands: DcVoltageIslandModel,
  hasExplicitVoltageOverride: boolean,
  dcdcSideVoltagesCache: Map<string, { vIn: number; vOut: number } | undefined>
): FlowNet {
  const nodeDcVoltageOf = (nodeId: string, converterSide?: 'input' | 'output'): number | null => {
    if (hasExplicitVoltageOverride) return systemVoltageV;
    const islandId =
      converterSide === 'input'
        ? (dcIslands.converterInputIslandId.get(nodeId) ?? dcIslands.islandIdByNodeId.get(nodeId))
        : converterSide === 'output'
          ? (dcIslands.converterOutputIslandId.get(nodeId) ?? dcIslands.islandIdByNodeId.get(nodeId))
          : dcIslands.islandIdByNodeId.get(nodeId);
    if (islandId === undefined) return systemVoltageV;
    const island = dcIslands.islandById.get(islandId);
    if (!island) return systemVoltageV;
    if (island.nominalVoltageV !== null) return island.nominalVoltageV;
    if (island.status === 'unassigned-bank-topology') return island.cellVoltageV;
    return null;
  };
  const floorOf = (nodeId: string, converterSide?: 'input' | 'output'): number | null => {
    const v = nodeDcVoltageOf(nodeId, converterSide);
    return v !== null && v > 0 ? v * 0.9375 : null; // Entladeschlussspannung (AUDIT ELE-005)
  };

  const inverterChargerAmpsOf = (node: Node): number | null => {
    const amps = numberField(node.data as Record<string, unknown>, 'chargerAmps');
    return amps !== null && amps > 0 ? amps : null;
  };
  const inverterDcDemandOf = (node: Node): number | null => {
    const data = node.data as Record<string, unknown>;
    const own = numberField(data, 'continuousPower') ?? numberField(data, 'watts');
    const island = acIslandWattsOf(node.id).watts;
    const loadW = Math.max(own ?? 0, island);
    if (loadW <= 0) return null;
    const floor = floorOf(node.id);
    if (floor === null) return null;
    const eta = converterEfficiencyFraction('inverter', numberField(data, 'efficiency'));
    return loadW / floor / eta;
  };
  const hasAcInConnection = (nodeId: string): boolean =>
    index.validEdges.some(
      (edge) =>
        index.edgeDomain.get(edge.id) === 'AC_230V' && edge.target === nodeId && edge.targetHandle === 'ac_in'
    );
  const inverterAcInputDemandOf = (node: Node): number | null => {
    const data = node.data as Record<string, unknown>;
    const output = acIslandWattsOf(node.id);
    if (output.hasUnknownLoad) return null;
    const passThroughA = output.watts > 0 ? output.watts / AC_VOLTAGE_V : 0;
    const chargerA = inverterChargerAmpsOf(node);
    let chargerAcA = 0;
    if (chargerA !== null) {
      const dcVoltageV = nodeDcVoltageOf(node.id);
      if (dcVoltageV === null) return null;
      const effRaw = numberField(data, 'chargerEfficiency');
      const eta = converterEfficiencyFraction('inverterCharger', effRaw);
      chargerAcA = roundCurrent((chargerA * dcVoltageV) / AC_VOLTAGE_V / eta);
    }
    return passThroughA + chargerAcA;
  };
  const consumerDemandOf = (node: Node): number | null => {
    const data = node.data as Record<string, unknown>;
    const watts = numberField(data, 'watts');
    if (watts !== null) {
      const floor = floorOf(node.id);
      return floor === null ? null : watts / floor;
    }
    const amps = numberField(data, 'amps');
    if (amps !== null) return amps;
    return null;
  };
  const chargerSupplyOf = (node: Node): number | null => {
    // Solar-String als Speisung: der Gesamtpanelstrom, der die MPP-Zuleitung
    // durchfließt (alle Panels, deren EINZIGER Sink dieser Knoten ist);
    // sonst der deklarierte Ausgangsstrom (A) bzw. die Leistung (W).
    const hasSolar = index.validEdges.some(
      (edge) =>
        (index.edgeDomain.get(edge.id) === 'Solar' || solarGraph.isSolarEdge(edge.id)) &&
        (edge.source === node.id || edge.target === node.id)
    );
    if (hasSolar) {
      const feeding = solarGraph.panelsFeedingNode(node.id);
      let solarW = 0;
      for (const panelId of feeding) {
        solarW += solarGraph.panelWatts(panelId) ?? 0;
      }
      if (!(solarW > 0)) return null;
      // Der MPPT-AUSGANG liegt auf Batteriespannung, nicht auf Panelspannung:
      // I_Batterie = (P_PV · η) / U_Akku (Energieerhaltung: Wirkungsgrad η < 1
      // reduziert den nutzbaren Ladestrom). Vorher wurde der Panelstrom
      // (P_PV / 18 V) als Batteriestrom verwendet — bei 12,8 V rund 25 %
      // zu niedrig (Ladekabel/Sicherung unterdimensioniert), bei 48 V zu hoch.
      // Der Regler begrenzt auf seinen Ausgangsnennstrom (`amps`).
      const dcVoltageV = nodeDcVoltageOf(node.id, 'output');
      if (dcVoltageV === null) return null;
      const data = node.data as Record<string, unknown>;
      const rated = numberField(data, 'amps');
      const effRaw = numberField(data, 'efficiency');
      const eta = converterEfficiencyFraction(
        node.type === 'mpptController' ? 'mpptController' : 'charger',
        effRaw
      );
      const batteryA = (solarW * eta) / dcVoltageV;
      const capped = rated !== null && rated > 0 ? Math.min(rated, batteryA) : batteryA;
      return roundCurrent(capped);
    }
    const data = node.data as Record<string, unknown>;
    const amps = numberField(data, 'amps');
    if (amps !== null) return amps;
    const watts = numberField(data, 'watts');
    if (watts !== null) {
      const floor = floorOf(node.id, 'output');
      return floor === null ? null : watts / floor;
    }
    return null;
  };
  const acLoadDemandOf = (node: Node): number | null => {
    const data = node.data as Record<string, unknown>;
    // Mischdomäne: `amps` am AC-Ladegerät ist der DC-LADEAGANGSSTROM, nicht
    // der AC-Eingangsstrom. Vorher wurden 30 A DC als 30 A AC gelesen
    // (30 A × 230 V = 6,9 kVA statt ~0,4 kW) — das AC-Kabel war 16× zu groß
    // und die 16-A-Landstromsicherung galt fälschlich als zu klein.
    if (node.type === 'acBatteryCharger' || node.type === 'electroblock') {
      const amps = numberField(data, 'amps');
      if (amps !== null && amps > 0) {
        const dcVoltageV = nodeDcVoltageOf(node.id, 'output');
        if (dcVoltageV === null) return null;
        const effRaw = numberField(data, 'efficiency');
        const eta = converterEfficiencyFraction('acBatteryCharger', effRaw);
        return roundCurrent((amps * dcVoltageV) / AC_VOLTAGE_V / eta);
      }
    }
    const watts = numberField(data, 'watts');
    if (watts !== null) return watts / AC_VOLTAGE_V;
    const amps = numberField(data, 'amps');
    if (amps !== null) return amps;
    return null;
  };
  const inverterAcSupplyOf = (node: Node): number | null => {
    const data = node.data as Record<string, unknown>;
    const own = numberField(data, 'continuousPower') ?? numberField(data, 'watts');
    const island = acIslandWattsOf(node.id).watts;
    const loadW = Math.max(own ?? 0, island);
    if (loadW <= 0) return null;
    return loadW / AC_VOLTAGE_V;
  };

  const members = new Map<string, NetMember>();
  const cables: NetCable[] = [];
  const adjacency = new Map<
    string,
    Array<{ edgeId: string; other: string; fromHandle: string | null; toHandle: string | null }>
  >();
  const endpoints = new Map<string, { from: string; to: string }>();
  const planEnds = new Map<
    string,
    { source: string; target: string; sourceHandle: string | null; targetHandle: string | null }
  >();

  const memberFor = (node: Node, kind: NetKind): NetMember => {
    const type = node.type ?? '';
    const label = nodeLabelOf(node);
    const base = {
      nodeId: '',
      node: node.id,
      nodeType: type,
      isInterlockedTransferSwitch: isInterlockedTransferSwitch(node),
      allowsPassThrough: false,
      label,
    };
    if (node.type === 'battery') {
      return {
        ...base,
        nodeId: index.stringOfBattery.get(node.id) ?? node.id,
        isFlexibleSource: true,
        isFixedSource: false,
        isSink: false,
        loadDemand: null,
        supply: null,
      };
    }
    switch (type) {
      case 'consumer':
        return {
          ...base,
          nodeId: node.id,
          isFlexibleSource: false,
          isFixedSource: false,
          isSink: kind === 'ac' ? false : true,
          loadDemand: kind === 'ac' ? null : consumerDemandOf(node),
          supply: null,
        };
      case 'consumer230v':
        return {
          ...base,
          nodeId: node.id,
          isFlexibleSource: false,
          isFixedSource: false,
          isSink: kind === 'ac',
          loadDemand: kind === 'ac' ? acLoadDemandOf(node) : null,
          supply: null,
        };
      case 'powerstation': {
        if (kind === 'ac') {
          const acIn = hasAcInConnection(node.id);
          const data = node.data as Record<string, unknown>;
          const acInLimit = numberField(data, 'acInputLimitAmps');
          const hasValidAcInLimit = acInLimit !== null && acInLimit > 0;
          const chargerA = inverterChargerAmpsOf(node);
          const invDemand = inverterAcInputDemandOf(node);
          let acLoad: number | null;
          if (invDemand === null) {
            acLoad = null;
          } else if (chargerA === null && hasValidAcInLimit) {
            acLoad = Math.max(invDemand, acInLimit);
          } else if (invDemand > 0) {
            acLoad = invDemand;
          } else if (hasValidAcInLimit) {
            acLoad = acInLimit;
          } else {
            acLoad = null;
          }
          return {
            ...base,
            nodeId: node.id,
            isFlexibleSource: false,
            isFixedSource: true,
            isSink: acIn,
            loadDemand: acIn ? acLoad : null,
            supply: inverterAcSupplyOf(node),
          };
        }
        // DC-Netz: Powerstation dient als flexible Quelle für 12-V-Ausgangslasten
        // (dc_out_plus/minus) und als Ladeziel für DC-DC-Ladebooster (dc_in_plus/minus).
        return {
          ...base,
          nodeId: node.id,
          isFlexibleSource: true,
          isFixedSource: false,
          isSink: false,
          loadDemand: null,
          supply: null,
        };
      }
      case 'inverter': {
        if (kind === 'ac') {
          const acIn = hasAcInConnection(node.id);
          return {
            ...base,
            nodeId: node.id,
            isFlexibleSource: false,
            isFixedSource: true,
            isSink: acIn,
            loadDemand: acIn ? inverterAcInputDemandOf(node) : null,
            supply: inverterAcSupplyOf(node),
          };
        }
        const invertingA = inverterDcDemandOf(node);
        const chargerA = inverterChargerAmpsOf(node);
        return {
          ...base,
          nodeId: node.id,
          isFlexibleSource: false,
          isFixedSource: chargerA !== null,
          isSink: invertingA !== null || chargerA === null,
          loadDemand: invertingA,
          supply: chargerA,
        };
      }
      case 'mpptController':
      case 'charger':
      case 'dcdcCharger':
        // DC-Netz: fixe Quelle (Ladestrom-Ausgang). Nur DC-gespeiste Wandler
        // (`dcdcCharger` bzw. Legacy-`charger` ohne Solar-String) beziehen
        // Leistung aus dem DC-Netz (Last ≈ Ausgang/η). Ein `mpptController`
        // speist ausschließlich über seine Solar-Eingänge (handleDomains.ts)
        // und ist im DC-Netz immer nur Quelle — auch ohne angeschlossenes Panel.
        if (kind === 'ac')
          return {
            ...base,
            nodeId: node.id,
            isFlexibleSource: false,
            isFixedSource: false,
            isSink: false,
            loadDemand: null,
            supply: null,
          };
        {
          const supply = chargerSupplyOf(node);
          if (type === 'mpptController') {
            return {
              ...base,
              nodeId: node.id,
              isFlexibleSource: false,
              isFixedSource: supply !== null,
              isSink: false,
              loadDemand: null,
              supply,
            };
          }
          const hasSolarFeed = solarGraph.panelsFeedingNode(node.id).length > 0;
          const efficiency = numberField(node.data as Record<string, unknown>, 'efficiency');
          const eta = converterEfficiencyFraction(
            type === 'dcdcCharger' ? 'dcdcCharger' : 'charger',
            efficiency
          );
          let loadDemand: number | null = null;
          if (supply !== null && !hasSolarFeed) {
            if (type === 'dcdcCharger') {
              let sideVoltages: { vIn: number; vOut: number } | undefined;
              if (dcdcSideVoltagesCache.has(node.id)) {
                sideVoltages = dcdcSideVoltagesCache.get(node.id);
              } else {
                sideVoltages = resolveDcdcSideVoltages(
                  node.id,
                  index.sortedNodes,
                  index.validEdges,
                  systemVoltageV,
                  hasExplicitVoltageOverride ? undefined : dcIslands
                );
                dcdcSideVoltagesCache.set(node.id, sideVoltages);
              }
              if (sideVoltages !== undefined) {
                const { vIn, vOut } = sideVoltages;
                loadDemand = roundCurrent(
                  calculateBoosterInputCurrent({ outputAmps: supply, efficiency, vIn, vOut })
                );
              }
            } else {
              loadDemand = roundCurrent(supply / eta);
            }
          }
          return {
            ...base,
            nodeId: node.id,
            isFlexibleSource: false,
            isFixedSource: supply !== null,
            isSink: supply !== null && !hasSolarFeed,
            loadDemand,
            supply,
          };
        }
      case 'electroblock': {
        // AC-Netz: Last (230-V-Eingang des internen Ladegeräts).
        // DC-Netz: 12-V-Verteilungsblock; bei anliegendem Landstrom an `ac_in`
        // speist das interne Ladegerät zusätzlich mit `data.amps` ins DC-Netz.
        if (kind === 'ac') {
          return {
            ...base,
            nodeId: node.id,
            isFlexibleSource: false,
            isFixedSource: false,
            isSink: true,
            loadDemand: acLoadDemandOf(node),
            supply: null,
          };
        }
        const amps = numberField(node.data as Record<string, unknown>, 'amps');
        const supply = hasAcInConnection(node.id) && amps !== null && amps > 0 ? amps : null;
        return {
          ...base,
          nodeId: node.id,
          isFlexibleSource: false,
          isFixedSource: supply !== null,
          isSink: false,
          allowsPassThrough: true,
          loadDemand: null,
          supply,
        };
      }
      case 'acBatteryCharger':
        // AC-Netz: Last (Eingangsseite). DC-Netz: fixe Quelle (Ladestrom).
        if (kind === 'ac') {
          return {
            ...base,
            nodeId: node.id,
            isFlexibleSource: false,
            isFixedSource: false,
            isSink: true,
            loadDemand: acLoadDemandOf(node),
            supply: null,
          };
        }
        return {
          ...base,
          nodeId: node.id,
          isFlexibleSource: false,
          isFixedSource: true,
          isSink: false,
          loadDemand: null,
          supply: chargerSupplyOf(node),
        };
      case 'solar':
      case 'roofSolar':
        // Solar-Kabel werden separat berechnet (solar-panel); im Netz bleibt
        // das Panel eine fixe Quelle (für die MPP-Zuleitung).
        return kind === 'ac'
          ? {
              ...base,
              nodeId: node.id,
              isFlexibleSource: false,
              isFixedSource: false,
              isSink: false,
              loadDemand: null,
              supply: null,
            }
          : {
              ...base,
              nodeId: node.id,
              isFlexibleSource: false,
              isFixedSource: true,
              isSink: false,
              loadDemand: null,
              supply: panelSupplyOf(index, node),
            };
      case 'shorePower':
        return kind === 'ac'
          ? {
              ...base,
              nodeId: node.id,
              isFlexibleSource: true,
              isFixedSource: false,
              isSink: false,
              loadDemand: null,
              supply: null,
            }
          : {
              ...base,
              nodeId: node.id,
              isFlexibleSource: false,
              isFixedSource: false,
              isSink: false,
              loadDemand: null,
              supply: null,
            };
      default:
        // busbar, fuse, shunt, ground, conduit, …: Durchführung.
        return {
          ...base,
          nodeId: node.id,
          isFlexibleSource: false,
          isFixedSource: false,
          isSink: false,
          loadDemand: null,
          supply: null,
        };
    }
  };

  const memberKeyOf = (node: Node): string =>
    node.type === 'battery' ? (index.stringOfBattery.get(node.id) ?? node.id) : node.id;

  for (const edge of index.validEdges) {
    const domain = index.edgeDomain.get(edge.id);
    if (domain === undefined) continue;
    if (domain === 'Solar' || solarGraph.isSolarEdge(edge.id)) continue; // separat berechnet
    const sourceNode = index.nodeById.get(edge.source);
    const targetNode = index.nodeById.get(edge.target);
    if (!sourceNode || !targetNode) continue;
    if (
      !ELECTRICAL_NODE_TYPES.has(sourceNode.type ?? '') ||
      !ELECTRICAL_NODE_TYPES.has(targetNode.type ?? '')
    )
      continue;

    if (kind === 'ac') {
      if (domain !== 'AC_230V') continue;
    } else {
      if (domain !== 'DC_12V') continue;
      const sourcePol = handlePolarity(edge.sourceHandle);
      const targetPol = handlePolarity(edge.targetHandle);
      const netPol = kind === 'plus' ? 'plus' : 'minus';
      if (sourcePol !== null && sourcePol !== netPol) continue;
      if (targetPol !== null && targetPol !== netPol) continue;
      if (sourcePol === null && targetPol === null) continue; // keine bestimmbare Polarität
    }

    const sourceKey = memberKeyOf(sourceNode);
    const targetKey = memberKeyOf(targetNode);
    if (sourceKey === targetKey) continue; // String-intern o. Selbstschleife

    let sourceMember = members.get(sourceKey);
    if (!sourceMember) {
      sourceMember = memberFor(sourceNode, kind);
      members.set(sourceKey, sourceMember);
    }
    let targetMember = members.get(targetKey);
    if (!targetMember) {
      targetMember = memberFor(targetNode, kind);
      members.set(targetKey, targetMember);
    }

    cables.push({ edgeId: edge.id, from: sourceMember.nodeId, to: targetMember.nodeId });
    endpoints.set(edge.id, { from: sourceMember.nodeId, to: targetMember.nodeId });
    planEnds.set(edge.id, {
      source: sourceNode.id,
      target: targetNode.id,
      sourceHandle: edge.sourceHandle ?? null,
      targetHandle: edge.targetHandle ?? null,
    });
    const adjA = adjacency.get(sourceMember.nodeId) ?? [];
    adjA.push({
      edgeId: edge.id,
      other: targetMember.nodeId,
      fromHandle: edge.sourceHandle ?? null,
      toHandle: edge.targetHandle ?? null,
    });
    adjacency.set(sourceMember.nodeId, adjA);
    const adjB = adjacency.get(targetMember.nodeId) ?? [];
    adjB.push({
      edgeId: edge.id,
      other: sourceMember.nodeId,
      fromHandle: edge.targetHandle ?? null,
      toHandle: edge.sourceHandle ?? null,
    });
    adjacency.set(targetMember.nodeId, adjB);
  }

  for (const list of adjacency.values()) list.sort((a, b) => compareIds(a.edgeId, b.edgeId));
  cables.sort((a, b) => compareIds(a.edgeId, b.edgeId));
  return { kind, members, cables, adjacency, endpoints, planEnds };
}

function panelSupplyOf(_index: PlanIndex, node: Node): number | null {
  const data = node.data as Record<string, unknown>;
  const watts = numberField(data, 'watts');
  const explicitAmps = numberField(data, 'amps');
  if (watts === null && explicitAmps === null) return null;
  return roundCurrent(toNumber(solarOperatingImpOf(node)));
}

// ============================================================================
// 4. PFADAUFEZÄHLUNG (deterministisch, gekappt)
// ============================================================================

interface PathResult {
  /** Knotenfolge (start → ziel). */
  nodes: string[];
  /** Kantenfolge (Kante i verbindet nodes[i] ↔ nodes[i+1]). */
  edges: string[];
}

/**
 * Alle einfachen Pfade von `start` zu einem `isTerminus`-Knoten; Zwischenschritte
 * nur über `canPass`. Deterministisch (sortierte Nachbarschaft), gekappt.
 */
function enumeratePaths(
  net: FlowNet,
  start: string,
  isTerminus: (nodeId: string) => boolean,
  canPass: (nodeId: string) => boolean,
  canContinueThroughTerminus?: (fromNodeId: string, toNodeId: string) => boolean
): PathResult[] {
  const paths: PathResult[] = [];
  const visited = new Set<string>([start]);
  const nodeStack: string[] = [start];
  const edgeStack: string[] = [];

  const dfs = (current: string, entryHandle: string | null, inTerminusChain: boolean): void => {
    if (paths.length >= PATH_CAP) return;
    const entryInput = transferSwitchInputHandleOf(entryHandle);
    for (const edge of net.adjacency.get(current) ?? []) {
      if (paths.length >= PATH_CAP) return;
      if (isBlockedNetTransferSwitchTransition(net, current, entryInput, edge.fromHandle)) continue;
      const next = edge.other;
      if (visited.has(next)) continue;
      const member = net.members.get(next);
      if (!member) continue;
      if (inTerminusChain) {
        if (!isTerminus(next) || !canContinueThroughTerminus?.(current, next)) continue;
      }
      edgeStack.push(edge.edgeId);
      nodeStack.push(next);
      if (isTerminus(next)) {
        paths.push({ nodes: [...nodeStack], edges: [...edgeStack] });
        if (canContinueThroughTerminus) {
          visited.add(next);
          dfs(next, edge.toHandle, true);
          visited.delete(next);
        }
      } else if (canPass(next)) {
        visited.add(next);
        dfs(next, edge.toHandle, false);
        visited.delete(next);
      }
      nodeStack.pop();
      edgeStack.pop();
    }
  };

  if (!isTerminus(start)) dfs(start, null, false);
  return paths;
}

/**
 * Lineare BFS-Erreichbarkeitsprüfung von `start` zu einem `isTerminus`-Knoten
 * über `canPass`-Zwischenknoten, optional unter Auslassung von `excludedEdgeId`.
 * Besucht jeden Knoten höchstens einmal (kein Backtracking).
 */
function canReach(
  net: FlowNet,
  start: string,
  isTerminus: (nodeId: string) => boolean,
  canPass: (nodeId: string) => boolean,
  excludedEdgeId?: string,
  allowFirstEdge?: (edgeId: string) => boolean
): boolean {
  if (isTerminus(start)) return false;
  const isInterlockedAts = (nodeId: string): boolean =>
    net.kind === 'ac' && net.members.get(nodeId)?.isInterlockedTransferSwitch === true;
  const visitKeyOf = (nodeId: string, atsInputs: ReadonlyMap<string, TransferSwitchInputHandle>): string =>
    isInterlockedAts(nodeId) ? `${nodeId}\0${atsInputs.get(nodeId) ?? ''}` : nodeId;
  const emptyAtsInputs = new Map<string, TransferSwitchInputHandle>();
  const visited = new Set<string>([visitKeyOf(start, emptyAtsInputs)]);
  const queue: Array<{ nodeId: string; atsInputs: ReadonlyMap<string, TransferSwitchInputHandle> }> = [
    { nodeId: start, atsInputs: emptyAtsInputs },
  ];
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    if (current === undefined) continue;
    const currentIsInterlockedAts = isInterlockedAts(current.nodeId);
    const enteredInput = current.atsInputs.get(current.nodeId) ?? null;
    for (const edge of net.adjacency.get(current.nodeId) ?? []) {
      if (excludedEdgeId !== undefined && edge.edgeId === excludedEdgeId) continue;
      if (current.nodeId === start && allowFirstEdge && !allowFirstEdge(edge.edgeId)) continue;
      if (isBlockedNetTransferSwitchTransition(net, current.nodeId, enteredInput, edge.fromHandle)) {
        continue;
      }
      let nextAtsInputs = current.atsInputs;
      if (currentIsInterlockedAts) {
        nextAtsInputs = withAtsInput(
          nextAtsInputs,
          current.nodeId,
          transferSwitchInputHandleOf(edge.fromHandle)
        );
      }
      const next = edge.other;
      if (isInterlockedAts(next)) {
        nextAtsInputs = withAtsInput(nextAtsInputs, next, transferSwitchInputHandleOf(edge.toHandle));
      }
      const key = visitKeyOf(next, nextAtsInputs);
      if (visited.has(key)) continue;
      visited.add(key);
      if (!net.members.has(next)) continue;
      if (isTerminus(next)) return true;
      if (canPass(next)) queue.push({ nodeId: next, atsInputs: nextAtsInputs });
    }
  }
  return false;
}

// ============================================================================
// 5. FLUSSMODELL
// ============================================================================

interface CableFlowState {
  loadFlow: number;
  chargeFlow: number;
  /** Alternativer AC-Betriebsmodus (z. B. Wechselrichter-Betrieb hinter ATS, nie gleichzeitig mit Landstrom). */
  altLoadFlow: number;
  contributions: Map<string, CurrentContribution>;
  sources: Set<string>;
  loads: Set<string>;
  /** Richtung der Lastfluss-Beiträge relativ zur Zeichenrichtung. */
  loadDirection: 'forward' | 'reverse' | null;
  /** Richtung der Ladefluss-Beiträge relativ zur Zeichenrichtung. */
  chargeDirection: 'forward' | 'reverse' | null;
  /** Knotenfolge des ersten Lastfluss-Pfads (Flussrichtung, Phase 4). */
  loadPath: string[] | null;
  /** Knotenfolge des ersten Ladefluss-Pfads (Flussrichtung, Phase 4). */
  chargePath: string[] | null;
}

const newCableFlowState = (): CableFlowState => ({
  loadFlow: 0,
  chargeFlow: 0,
  altLoadFlow: 0,
  contributions: new Map(),
  sources: new Set(),
  loads: new Set(),
  loadDirection: null,
  chargeDirection: null,
  loadPath: null,
  chargePath: null,
});

/** Ergebnis der Pfadgewichtung EINES Beitrags (Auftrag Phase 2). */
interface SplitDecision {
  method: CurrentSplitMethod;
  confidence: CurrentSplitConfidence;
  /** Anteile je Pfad, in Pfadreihenfolge (Summe = amount bei `shares`). */
  shares: number[];
  /** Je Pfad der Faktor, mit dem `amountA` multipliziert wird. */
  factors: number[];
  note: string | null;
}

/** Beschreibung einer Kante für die Gewichtung — Widerstand und Datenlage. */
interface CableConductance {
  /** R = ρ·L/A in Ω; `null` = Datenlage reicht nicht. */
  resistanceOhm: number | null;
  /** Kennwerte für den Gleichwertigkeitsvergleich. */
  lengthM: number | null;
  crossSectionMm2: number | null;
  lengthIsAssumption: boolean;
}

/** Vergleichsform der Kabelparameter — inklusive „beide fehlen“. */
function cableShapeKey(data: CableConductance): string {
  const value = (input: number | null): string => (input === null ? '?' : input.toFixed(6));
  return `${value(data.lengthM)}/${value(data.crossSectionMm2)}`;
}

/**
 * Reihenwiderstand einer Kante (ρ·L/A) — die im Kabel GESPEICHERTEN Werte,
 * kein Ersatzwert (Auftrag Phase 2: „Verwende dafür die im Kabel
 * gespeicherten Parameter").
 */
function resistanceOfCable(data: CableConductance): number | null {
  if (data.lengthM === null || data.crossSectionMm2 === null) return null;
  if (!(data.lengthM >= 0) || !(data.crossSectionMm2 > 0)) return null;
  return (COPPER_RESISTIVITY_OHM_MM2_PER_M * data.lengthM) / data.crossSectionMm2;
}

/**
 * Kanten, die in JEDEM Pfad vorkommen — der gemeinsame Abschnitt (Trunk).
 *
 * Dieser Anteil trägt den GESAMTEN Strom und beeinflusst daher die Aufteilung
 * NICHT: Er kürzt sich aus dem Verhältnis G₁:G₂ heraus. Würde man ihn
 * mitrechnen, verschöbe er die Verteilung systematisch in Richtung
 * Gleichverteilung — genau die erfundene Präzision, die dieser Auftrag
 * ausschließt.
 */
function commonEdgeIds(paths: readonly PathResult[]): Set<string> {
  const [first, ...rest] = paths;
  if (!first) return new Set();
  const common = new Set(first.edges);
  for (const path of rest) {
    for (const edgeId of [...common]) {
      if (!path.edges.includes(edgeId)) common.delete(edgeId);
    }
  }
  return common;
}

/** Innenwiderstand und Batterie-String-Kennung eines Zielknotens. */
interface TerminusBatteryInfo {
  isBatteryString: boolean;
  /** Summe der Batterie-Innenwiderstände des Strings in Ω; `null` wenn unvollständig (Regel M). */
  internalResistanceOhm: number | null;
}

/**
 * Widerstand des pfad-eigenen (abzweigenden) Anteils: Summe der Kabel, die
 * nicht in allen Parallelpfaden liegen. Gibt `0` zurück, wenn alle Kanten des
 * Pfads im gemeinsamen Trunk liegen (z. B. Klemmenbatterie einer Daisy-Chain).
 */
function nonCommonCableResistanceOhm(
  dataFor: (edgeId: string) => CableConductance,
  path: PathResult,
  common: ReadonlySet<string>
): { resistanceOhm: number | null; hasNonCommonEdge: boolean } {
  let sum = 0;
  let hasNonCommonEdge = false;
  for (const edgeId of path.edges) {
    if (common.has(edgeId)) continue;
    hasNonCommonEdge = true;
    const data = dataFor(edgeId);
    const resistance = data.resistanceOhm;
    if (resistance === null) return { resistanceOhm: null, hasNonCommonEdge: true };
    sum += resistance;
  }
  return { resistanceOhm: sum, hasNonCommonEdge };
}

/**
 * Widerstand des pfad-eigenen (abzweigenden) Anteils: Summe der Kabel, die
 * nicht in allen Parallelpfaden liegen.
 */
function pathResistanceOhm(
  dataFor: (edgeId: string) => CableConductance,
  path: PathResult,
  common: ReadonlySet<string>
): number | null {
  const { resistanceOhm, hasNonCommonEdge } = nonCommonCableResistanceOhm(dataFor, path, common);
  if (!hasNonCommonEdge || resistanceOhm === null) return null;
  return resistanceOhm === 0 ? null : resistanceOhm;
}

/**
 * DIE Verteilungsregel für parallele Pfade (Auftrag Phase 2).
 *
 * Die frühere Regel war ein pauschaler Equal-Split (`amount / paths.length`)
 * für JEDE Mehrfachverbindung. Sie gilt ab hier nur noch, wenn die Pfade
 * nachweislich gleichwertig sind:
 *
 *   1. **Ein Pfad** → voller Strom, nichts zu verteilen.
 *   2. **Alle Pfade vollständig vermessen** → Gewichtung nach Leitwert:
 *        R_Pfad = Σ (ρ · L / A)   (Serienschaltung der Kabel)
 *        G_Pfad = 1 / R_Pfad
 *        I_Pfad = I_gesamt · G_Pfad / Σ G
 *      (bei gleichen Kabeln ergibt das exakt den Equal-Split — die alte
 *      Regel ist damit ein Spezialfall, kein eigener Pfad).
 *      Für parallele Batteriebänke (verschiedene Batterie-Strings) fließt
 *      zusätzlich der Batterie-Innenwiderstand `internalResistance` in R_Pfad
 *      ein, sobald alle Stränge und Querverbindungen vollständig vermessen sind.
 *   3. **Alle Pfade gleichwertig, aber ohne Messwerte** (gleiche Anzahl
 *      Kabel und je Position gleiche — auch gleichermaßen fehlende —
 *      Parametern; oder parallele Batteriestränge mit einheitlich fehlendem
 *      oder gleichem Innenwiderstand): Equal-Split, ausgewiesen als ANNAHME
 *      (`confidence: 'assumed'`). Das betrifft z. B. zwei baugleiche
 *      Batteriezuführungen ohne eingetragene Länge.
 *   4. **Datenlage der Pfade unterschiedlich** → keine erfundene Präzision:
 *      jeder Pfad erhält konservativ den VOLLEN Strom,
 *      `splitMethod: 'full-per-path-unknown'`, `confidence: 'unknown'`, und
 *      die Annahme steht in `CableCurrentExplanation.assumptions`.
 *
 * Determinismus: Die Pfadliste kommt aus `enumeratePaths` (sortierte
 * Nachbarschaft), die Reihenfolge ist stabil; Gleitkomma-Rundung passiert
 * erst bei der Ausgabe.
 */
function splitPathsDeterministic(
  dataFor: (edgeId: string) => CableConductance,
  paths: PathResult[],
  batteryInfoFor?: (nodeId: string) => TerminusBatteryInfo
): SplitDecision {
  if (paths.length === 0) {
    return { method: 'not-applicable', confidence: 'unknown', shares: [], factors: [], note: null };
  }
  if (paths.length === 1) {
    return {
      method: 'single-path',
      confidence: 'computed',
      shares: [1],
      factors: [1],
      note: null,
    };
  }

  const common = commonEdgeIds(paths);

  // ── Parallele Batteriestränge (Daisy-Chain, Diagonal, Sammelschiene) ────
  if (batteryInfoFor) {
    const termini = paths.map((path) => path.nodes[path.nodes.length - 1] ?? '');
    const infos = termini.map((nodeId) => batteryInfoFor(nodeId));
    const allBatteryTermini = infos.every((info) => info.isBatteryString);
    const distinctTermini = new Set(termini).size;
    if (allBatteryTermini && distinctTermini >= 2) {
      const cableParts = paths.map((path) => nonCommonCableResistanceOhm(dataFor, path, common));
      const hasPrefixPath = cableParts.some((part) => !part.hasNonCommonEdge);
      const batRs = infos.map((info) => info.internalResistanceOhm);
      const allCableMeasured = cableParts.every((part) => part.resistanceOhm !== null);
      const allBatMeasured = batRs.every((value): value is number => value !== null && value > 0);

      // 1) Vollständige Daten (Kabel + Batterie-Innenwiderstände): G = 1 / (R_Kabel + R_i)
      if (allCableMeasured && allBatMeasured) {
        const totalRs = cableParts.map((part, index) => (part.resistanceOhm as number) + batRs[index]!);
        const conductances = totalRs.map((value) => 1 / value);
        const sum = conductances.reduce((acc, value) => acc + value, 0);
        const factors = conductances.map((value) => value / sum);
        return {
          method: 'conductance-weighted',
          confidence: 'computed',
          shares: factors,
          factors,
          note: `Stromverteilung über ${paths.length} parallele Batteriestränge nach Leitwert G = 1/(R_Kabel + R_i) aus den gespeicherten Querverbindungen (ρ·L/A) und Batterie-Innenwiderständen.`,
        };
      }

      const allBatMissing = batRs.every((value) => value === null);
      const allBatEqual =
        allBatMeasured && batRs.every((value) => Math.abs((value as number) - (batRs[0] as number)) <= 1e-9);

      // 2) Sammelschienen-Parallelbank ohne Innenwiderstände: bestehende Kabel-Leitwert-Regel beibehalten.
      if (!hasPrefixPath && allBatMissing && allCableMeasured) {
        const pureCableRs = cableParts.map((part) => part.resistanceOhm as number);
        if (pureCableRs.every((value) => value > 0)) {
          const conductances = pureCableRs.map((value) => 1 / value);
          const sum = conductances.reduce((acc, value) => acc + value, 0);
          const factors = conductances.map((value) => value / sum);
          return {
            method: 'conductance-weighted',
            confidence: 'computed',
            shares: factors,
            factors,
            note: `Stromverteilung über ${paths.length} Parallelpfade nach Leitwert G = 1/R (R = ρ·L/A des pfad-eigenen Anteils, aus den gespeicherten Kabellängen und -querschnitten; der gemeinsame Abschnitt trägt den Gesamtstrom und kürzt sich heraus).`,
          };
        }
      }

      // 3) Einheitliche (oder einheitlich fehlende) Batterie- und Querverbindungsdaten
      //    bei Präfix-Batterieketten (Daisy-Chain / Diagonal): Equal-Split als explizite Annahme.
      if (hasPrefixPath) {
        const nonCommonEdgeIds = new Set<string>();
        for (const path of paths) {
          for (const edgeId of path.edges) {
            if (!common.has(edgeId)) nonCommonEdgeIds.add(edgeId);
          }
        }
        const nonCommonStates = [...nonCommonEdgeIds].map((edgeId) => dataFor(edgeId).resistanceOhm !== null);
        const uniformJumperData =
          nonCommonStates.length === 0 ||
          nonCommonStates.every((measured) => measured) ||
          nonCommonStates.every((measured) => !measured);
        const uniformBatteryData = allBatMissing || allBatEqual;

        if (uniformBatteryData && uniformJumperData) {
          const factor = 1 / paths.length;
          return {
            method: 'equal-equivalent-paths',
            confidence: 'assumed',
            shares: paths.map(() => factor),
            factors: paths.map(() => factor),
            note: `Gleiche Aufteilung auf ${paths.length} parallele Batteriestränge (Annahme): Batterie-Innenwiderstände oder Querverbindungsparameter sind einheitlich nicht angegeben bzw. identisch — ohne vollständige Widerstandswerte ist der Equal-Split eine dokumentierte Annahme, keine Messung.`,
          };
        }

        // 4) Asymmetrisch fehlende Daten (Regel M): keine erfundene Präzision.
        return {
          method: 'full-per-path-unknown',
          confidence: 'unknown',
          shares: paths.map(() => 1),
          factors: paths.map(() => 1),
          note: `Parallele Batteriestränge mit UNTERSCHIEDLICHER Datenlage (Regel M): Für mindestens eine Batterie fehlt der Innenwiderstand oder für mindestens eine Querverbindung fehlen Länge/Querschnitt — konservative Annahme: jeder Zweig kann den vollen Strom führen (gemeinsamer Hauptstrang bleibt auf 100 % begrenzt).`,
        };
      }
    }
  }

  const resistances = paths.map((path) => pathResistanceOhm(dataFor, path, common));
  const allMeasured = resistances.every((value): value is number => value !== null && value > 0);
  if (allMeasured) {
    const conductances = resistances.map((value) => 1 / value);
    const sum = conductances.reduce((acc, value) => acc + value, 0);
    const factors = conductances.map((value) => value / sum);
    return {
      method: 'conductance-weighted',
      confidence: 'computed',
      shares: factors,
      factors,
      note: `Stromverteilung über ${paths.length} Parallelpfade nach Leitwert G = 1/R (R = ρ·L/A des pfad-eigenen Anteils, aus den gespeicherten Kabellängen und -querschnitten; der gemeinsame Abschnitt trägt den Gesamtstrom und kürzt sich heraus).`,
    };
  }

  // Gleichwertigkeitsprüfung: gleiche Länge der Kette und je Position gleiche
  // (auch gleichermaßen fehlende) Kabelparameter.
  const first = paths[0];
  const equivalent =
    first !== undefined &&
    paths.every((path) => {
      if (path.edges.length !== first.edges.length) return false;
      for (let index = 0; index < path.edges.length; index += 1) {
        const a = path.edges[index];
        const b = first.edges[index];
        if (a === undefined || b === undefined) return false;
        if (cableShapeKey(dataFor(a)) !== cableShapeKey(dataFor(b))) return false;
      }
      return true;
    });

  if (equivalent) {
    const factor = 1 / paths.length;
    return {
      method: 'equal-equivalent-paths',
      confidence: 'assumed',
      shares: paths.map(() => factor),
      factors: paths.map(() => factor),
      note: `Gleiche Aufteilung auf ${paths.length} nachweislich gleichwertige Parallelpfade (gleiche Kabelführung, gleiche — auch gleichermaßen fehlende — Kabelwerte); ohne eingetragene Länge/Querschnitt ist der Equal-Split eine dokumentierte Annahme, keine Messung.`,
    };
  }

  return {
    method: 'full-per-path-unknown',
    confidence: 'unknown',
    shares: paths.map(() => 1),
    factors: paths.map(() => 1),
    note: `Parallelpfade mit UNTERSCHIEDLICHER Datenlage: Für mindestens einen Pfad fehlen Länge oder Querschnitt, deshalb ist keine Aufteilung nachweisbar. Konservative Annahme: jeder der ${paths.length} Pfade kann den vollen Strom allein führen (keine Entlastung angesetzt, keine Präzision erfunden).`,
  };
}

/** Eingetragene Kabelwerte EINER Kante (aus dem Planindex). */
function conductanceOfIndex(index: PlanIndex, edgeId: string): CableConductance {
  const data = index.cableData.get(edgeId);
  const value: CableConductance = {
    resistanceOhm: null,
    lengthM: data?.lengthM ?? null,
    crossSectionMm2: data?.crossSectionMm2 ?? null,
    lengthIsAssumption: data?.lengthIsAssumption ?? false,
  };
  return { ...value, resistanceOhm: resistanceOfCable(value) };
}

/** Split-Info EINER Kante (dominanter Beitrag gewinnt — deterministisch). */
interface EdgeSplitInfo {
  method: CurrentSplitMethod;
  confidence: CurrentSplitConfidence;
  note: string | null;
  /** Anteil des Beitrags, der diese Info gesetzt hat (Vergleichswert). */
  amount: number;
}

/** KCL-Netto-Stromzustand eines Batterie-Strings in einem Netz (Entladen & Laden). */
interface TerminusFlowState {
  dischargeByComponent: Map<string, { label: string; sum: number; cap: number }>;
  chargeByComponent: Map<string, { label: string; sum: number; cap: number }>;
  sources: Set<string>;
  loads: Set<string>;
}

const newTerminusFlowState = (): TerminusFlowState => ({
  dischargeByComponent: new Map(),
  chargeByComponent: new Map(),
  sources: new Set(),
  loads: new Set(),
});

function computeBatteryStringResistanceOhm(index: PlanIndex, string: BatteryString): number | null {
  if (string.batteryIds.length === 0) return null;
  let totalMilliOhm = 0;
  for (const batteryId of string.batteryIds) {
    const batteryNode = index.nodeById.get(batteryId);
    const riMilliOhm = numberField(
      batteryNode?.data as Record<string, unknown> | undefined,
      'internalResistance'
    );
    if (riMilliOhm === null || !(riMilliOhm > 0)) return null;
    totalMilliOhm += riMilliOhm;
  }
  return totalMilliOhm / 1000;
}

/**
 * Trägt einen Fluss auf seine Pfade auf und schreibt die Kanten-Zustände.
 *
 * Die Verteilung entsteht aus `splitPathsDeterministic` (Phase 2) und ist
 * damit für jede Kante begründet: Ein Split ist entweder gerechnet
 * (`conductance-weighted`), eine ausgewiesene Annahme
 * (`equal-equivalent-paths`) oder ausdrücklich unbekannt
 * (`full-per-path-unknown`).
 *
 * `pathOrder` beschreibt die Aufzählungsrichtung von `path.nodes`
 * (`'sink-to-source'` ab Last bzw. `'source-to-sink'` ab Quelle); daraus
 * folgt die physikalische Stromrichtung je Netzart (Plus/Minus sind
 * Spiegelbilder):
 *   sink-to-source (Pfad Last→Quelle):   plus/AC: Quelle→Last (umkehren), minus: Last→Quelle
 *   source-to-sink (Pfad Quelle→Senke):  plus/AC: Quelle→Senke,            minus: Senke→Quelle (umkehren)
 *
 * `flowClass` bestimmt ausschließlich die Ziel-Akkumulatoren
 * (`loadFlow`, `altLoadFlow` oder `chargeFlow`).
 */
function applyFlow(
  net: FlowNet,
  flows: Map<string, CableFlowState>,
  paths: PathResult[],
  amountA: number,
  componentId: string,
  componentLabel: string,
  componentRole: 'load' | 'source',
  flowClass: 'load' | 'charge' | 'alt-load',
  pathOrder: 'sink-to-source' | 'source-to-sink',
  splitInfo: Map<string, EdgeSplitInfo>,
  dataFor: (edgeId: string) => CableConductance,
  batteryInfoFor?: (nodeId: string) => TerminusBatteryInfo,
  terminusFlows?: Map<string, TerminusFlowState>
): void {
  if (paths.length === 0 || !(amountA > 0)) return;
  const decision = splitPathsDeterministic(dataFor, paths, batteryInfoFor);

  // Physikalische Stromrichtung (konventionell) auf den Kanten: hängt
  // ausschließlich an der Pfad-Aufzählungsrichtung (`pathOrder`) und der
  // Netzart (Plus/AC vs. Minus als Spiegelbild) — nicht an `flowClass`.
  const reversePath = (pathOrder === 'sink-to-source') !== (net.kind === 'minus');
  const isLoadLike = flowClass === 'load' || flowClass === 'alt-load';
  const contributionKey = `${componentRole}:${componentId}`;
  const roundedAmount = roundCurrent(amountA);

  // Pro Kante innerhalb DIESES Beitrags aggregieren und auf `amountA` deckeln,
  // damit gemeinsame Hauptstränge (Trunk / Präfixpfade) auch bei konservativem
  // `full-per-path-unknown` (Faktor 1 je Zweig) niemals doppelt gezählt werden.
  const perEdge = new Map<
    string,
    {
      shareSum: number;
      direction: 'forward' | 'reverse';
      trimmedPath: string[] | null;
    }
  >();

  for (const [pathIndex, path] of paths.entries()) {
    const share = amountA * (decision.factors[pathIndex] ?? 0);

    // KCL-Netto-Zurechnung am Ziel-Batterie-String (Terminus des Pfads).
    if (terminusFlows && share > 1e-9) {
      const terminusId = path.nodes[path.nodes.length - 1];
      if (terminusId !== undefined && net.members.get(terminusId)?.nodeType === 'battery') {
        const tState = terminusFlows.get(terminusId) ?? newTerminusFlowState();
        terminusFlows.set(terminusId, tState);
        const targetMap = flowClass === 'charge' ? tState.chargeByComponent : tState.dischargeByComponent;
        const prev = targetMap.get(componentId);
        targetMap.set(componentId, {
          label: componentLabel,
          sum: (prev?.sum ?? 0) + share,
          cap: prev ? Math.max(prev.cap, amountA) : amountA,
        });
        if (componentRole === 'load') tState.loads.add(componentId);
        else tState.sources.add(componentId);
      }
    }

    // `physicalPath` wird höchstens einmal je Pfad und nur dann angelegt,
    // wenn mindestens eine Kante dieses Pfads noch keinen abgelegten Pfad hat.
    let physicalPath: string[] | null = null;

    for (let i = 0; i < path.edges.length; i += 1) {
      const edgeId = path.edges[i];
      if (edgeId === undefined) continue;

      // Knoten in Pfadfolge um Kante i: nodes[i] → nodes[i+1].
      const nodeA = path.nodes[i];
      const nodeB = path.nodes[i + 1];
      if (nodeA === undefined || nodeB === undefined) continue;

      const acc = perEdge.get(edgeId);
      if (acc) {
        acc.shareSum += share;
        continue;
      }

      const endpoint = net.endpoints.get(edgeId);
      if (!endpoint) continue;

      const currentFrom = reversePath ? nodeB : nodeA;
      const direction = endpoint.from === currentFrom ? 'forward' : 'reverse';

      // Der Pfad wird in FLUSSRICHTUNG abgelegt (Auftrag Phase 4) — aber nur,
      // wenn für diese Kante noch kein Last- bzw. Ladepfad gespeichert ist.
      const existingFlow = flows.get(edgeId);
      const needsPath =
        existingFlow === undefined ||
        (isLoadLike ? existingFlow.loadPath === null : existingFlow.chargePath === null);
      let trimmedPath: string[] | null = null;
      if (needsPath) {
        if (physicalPath === null) {
          physicalPath = reversePath ? [...path.nodes].reverse() : [...path.nodes];
        }
        // Der Pfad dieser Kante reicht von der Quelle BIS ZU IHR (nicht weiter):
        // „Warum fließt dieser Strom über dieses Kabel?" beantwortet die
        // Strecke, die der Strom bis hierher genommen hat — nicht ein fremder
        // Zweig, der zufällig zuerst aufgezählt wurde. Die Fortsetzung hinter
        // dieser Kante steht in der Erklärung der Folgekabel.
        const farEnd = currentFrom === nodeA ? nodeB : nodeA;
        const cutIndex = physicalPath.indexOf(farEnd);
        trimmedPath = cutIndex >= 0 ? physicalPath.slice(0, cutIndex + 1) : physicalPath;
      }

      perEdge.set(edgeId, { shareSum: share, direction, trimmedPath });
    }
  }

  for (const [edgeId, { shareSum, direction, trimmedPath }] of perEdge) {
    const edgeShare = Math.min(amountA, shareSum);
    const previous = splitInfo.get(edgeId);
    // Der Beitrag mit dem größten Anteil bestimmt die ausgewiesene Regel;
    // bei Gleichstand bleibt der erste (sortierte Pfadreihenfolge ⇒ stabil).
    if (previous === undefined || edgeShare > previous.amount + 1e-9) {
      splitInfo.set(edgeId, {
        method: decision.method,
        confidence: decision.confidence,
        note: decision.note,
        amount: edgeShare,
      });
    }

    let flowState = flows.get(edgeId);
    if (!flowState) {
      flowState = newCableFlowState();
      flows.set(edgeId, flowState);
    }

    if (flowClass === 'load') {
      flowState.loadFlow += edgeShare;
      if (flowState.loadDirection === null) flowState.loadDirection = direction;
      if (flowState.loadPath === null && trimmedPath !== null) flowState.loadPath = trimmedPath;
    } else if (flowClass === 'alt-load') {
      flowState.altLoadFlow += edgeShare;
      if (flowState.loadDirection === null) flowState.loadDirection = direction;
      if (flowState.loadPath === null && trimmedPath !== null) flowState.loadPath = trimmedPath;
    } else {
      flowState.chargeFlow += edgeShare;
      if (flowState.chargeDirection === null) flowState.chargeDirection = direction;
      if (flowState.chargePath === null && trimmedPath !== null) flowState.chargePath = trimmedPath;
    }

    const existing = flowState.contributions.get(contributionKey);
    if (existing) existing.contribution = roundCurrent(existing.contribution + edgeShare);
    else
      flowState.contributions.set(contributionKey, {
        componentId,
        label: componentLabel,
        role: componentRole,
        current: roundedAmount,
        contribution: roundCurrent(edgeShare),
      });

    if (componentRole === 'load') flowState.loads.add(componentId);
    else flowState.sources.add(componentId);
  }
}

/** Bauteiltypen, die einen gerichteten Ein- und Ausgang haben. */
const DIRECTED_CONVERTER_TYPES = new Set([
  'inverter',
  'powerstation',
  'acBatteryCharger',
  'charger',
  'mpptController',
  'dcdcCharger',
]);

function edgeMatchesConverterSide(
  ends: {
    source: string;
    target: string;
    sourceHandle: string | null;
    targetHandle: string | null;
  },
  nodeId: string,
  expectedSide: ConverterSide
): boolean {
  if (ends.target === nodeId && classifyConverterHandleSide(ends.targetHandle, 'target') === expectedSide) {
    return true;
  }
  if (ends.source === nodeId && classifyConverterHandleSide(ends.sourceHandle, 'source') === expectedSide) {
    return true;
  }
  return false;
}

/**
 * Beschränkt die Pfade eines Wandler-Bauteils auf seine EIN- bzw.
 * AUSGANGSSEITE (Auftrag Phase 3).
 *
 * Explizite Wandler-Handles (`dc_in_*`, `ac_in` → Eingang; `dc_out_*`,
 * `ac_out` → Ausgang) haben Vorrang vor der Kantenrichtung. Für generische
 * Handles (`plus`, `minus`, `null`) fällt die Zuordnung auf `planEnds.target`
 * (Eingang) bzw. `planEnds.source` (Ausgang) zurück.
 *
 * Ohne diese Trennung wäre „Wandler“ nur ein Knoten im Netz, und ein
 * Leistungsfluss könnte über die falsche Seite geführt werden — genau der
 * Fall, den die frühere Vollstromregel überschrieben hat.
 *
 * Ist die Seite aus der Verdrahtung NICHT bestimmbar (kein passender
 * Anschluss), bleiben alle Pfade erhalten und die Annahme wird ausgewiesen.
 */
function restrictToConverterSide(
  net: FlowNet,
  member: NetMember,
  paths: readonly PathResult[],
  role: 'sink' | 'source'
): { paths: PathResult[]; note: string | null } {
  if (paths.length === 0) return { paths: [], note: null };
  if (!DIRECTED_CONVERTER_TYPES.has(member.nodeType)) return { paths: [...paths], note: null };
  // DC-Klemmen eines Kombi-Wechselrichters sind bidirektional auf denselben
  // Anschlüssen (`plus`/`minus`), keine getrennten Ein-/Ausgangsklemmen;
  // Powerstation ist im DC-Netz eine flexible Quelle.
  if ((member.nodeType === 'inverter' || member.nodeType === 'powerstation') && net.kind !== 'ac') {
    return { paths: [...paths], note: null };
  }
  const nodeId = member.node;
  const expectedSide: ConverterSide = role === 'sink' ? 'input' : 'output';
  const matchesSide = (path: PathResult): boolean => {
    const first = path.edges[0];
    if (first === undefined) return false;
    const ends = net.planEnds.get(first);
    if (!ends) return false;
    return edgeMatchesConverterSide(ends, nodeId, expectedSide);
  };
  const preferred = paths.filter(matchesSide);
  if (preferred.length === 0) {
    // Powerstation hat getrennte AC-Buchsen (`ac_in` als Eingang, `ac_out` als Ausgang):
    // Keine Rückspeisung über `ac_in` und kein Landstrombezug über `ac_out`.
    if (member.nodeType === 'powerstation' && net.kind === 'ac') {
      return { paths: [], note: null };
    }
    // DC-DC-Wandler mit verdrahteter Zielseite (z. B. batterielose Ausgangsinsel):
    // Keine Rückspeisung von Ausgangs-Ladestrom über die Eingangsleitung.
    if (member.nodeType === 'dcdcCharger') {
      const incident = net.adjacency.get(member.nodeId) ?? [];
      const hasExpectedSideEdge = incident.some(({ edgeId }) => {
        const ends = net.planEnds.get(edgeId);
        return ends !== undefined && edgeMatchesConverterSide(ends, nodeId, expectedSide);
      });
      if (hasExpectedSideEdge) {
        return { paths: [], note: null };
      }
    }
    return {
      paths: [...paths],
      note: `Ein-/Ausgangsseite des Bauteils „${member.label}“ (${nodeId}) ist aus der Verdrahtung nicht bestimmbar — gerechnet wird über alle erreichbaren Anschlüsse; Anschlussrichtung prüfen.`,
    };
  }
  if (preferred.length === paths.length) return { paths: [...paths], note: null };
  return {
    paths: preferred,
    note: `Nur die ${role === 'sink' ? 'Eingangs-' : 'Ausgangs-'}seite des Bauteils „${member.label}“ (${nodeId}) wird belastet: Der Plan verdrahtet Ein- und Ausgang als getrennte Anschlüsse (Reihenglied) — der Strom der anderen Seite ist ein eigener Beitrag.`,
  };
}

/**
 * Führt das Flussmodell für EIN Netz aus (Regeln A1–A5) und schreibt in
 * `flows` (Kanten-ID → Zustand).
 */
function runNetFlows(
  net: FlowNet,
  flows: Map<string, CableFlowState>,
  notes: string[],
  splitInfo: Map<string, EdgeSplitInfo>,
  dataFor: (edgeId: string) => CableConductance,
  dcIslands?: DcVoltageIslandModel,
  batteryInfoFor?: (nodeId: string) => TerminusBatteryInfo,
  terminusFlows?: Map<string, TerminusFlowState>
): void {
  const flexibleSources: string[] = [];
  const fixedSources: string[] = [];
  const sinks: string[] = [];
  for (const [nodeId, member] of net.members) {
    if (member.isFlexibleSource) flexibleSources.push(nodeId);
    if (member.isFixedSource) fixedSources.push(nodeId);
    if (member.isSink) sinks.push(nodeId);
  }
  flexibleSources.sort();
  fixedSources.sort();
  sinks.sort();

  const passThrough = (nodeId: string): boolean => {
    const member = net.members.get(nodeId);
    return (
      member !== undefined &&
      !member.isFlexibleSource &&
      (!member.isFixedSource || member.allowsPassThrough) &&
      !member.isSink
    );
  };
  const isFlexible = (nodeId: string): boolean => net.members.get(nodeId)?.isFlexibleSource === true;

  // Parallele Batterie-Querverbindungen (`plus`-zu-`plus` im Plusnetz,
  // `minus`-zu-`minus` im Minusnetz) innerhalb derselben DC-Spannungsinsel
  // dürfen nach Erreichen einer Batterie weiter traversiert werden, damit
  // Daisy-Chain- und Diagonal-Batteriebänke alle Stränge aufteilen.
  // Getrennte DC-Inseln (z. B. Starter- und Aufbaubatterie über DC-DC-Wandler)
  // werden niemals überbrückt.
  const canContinueParallelBattery = (
    isTerminus: (nodeId: string) => boolean
  ): ((fromNodeId: string, toNodeId: string) => boolean) | undefined => {
    if (net.kind === 'ac') return undefined;
    return (fromNodeId: string, toNodeId: string): boolean => {
      if (!isTerminus(toNodeId)) return false;
      const fromMember = net.members.get(fromNodeId);
      const toMember = net.members.get(toNodeId);
      if (
        fromMember?.nodeType !== 'battery' ||
        toMember?.nodeType !== 'battery' ||
        !fromMember.isFlexibleSource ||
        !toMember.isFlexibleSource
      ) {
        return false;
      }
      if (dcIslands) {
        const fromIsland = dcIslands.islandIdByNodeId.get(fromMember.node);
        const toIsland = dcIslands.islandIdByNodeId.get(toMember.node);
        if (!fromIsland || fromIsland !== toIsland) return false;
      }
      return true;
    };
  };

  // Bei geteilten Minus-Sammelschienen / Fahrzeugmasse kehrt der Rückstrom einer
  // DC-Last bzw. eines Wandlers nur zu den Batterien SEINER DC-Insel zurück (KCL).
  const isFlexibleInIsland = (member: NetMember, side: 'sink' | 'source'): ((nodeId: string) => boolean) => {
    if (net.kind !== 'minus' || !dcIslands) return isFlexible;
    const targetIslandId =
      side === 'sink'
        ? (dcIslands.converterInputIslandId.get(member.node) ?? dcIslands.islandIdByNodeId.get(member.node))
        : (dcIslands.converterOutputIslandId.get(member.node) ?? dcIslands.islandIdByNodeId.get(member.node));
    if (!targetIslandId) return isFlexible;
    const hasIslandFlex = flexibleSources.some((flexId) => {
      const flexMember = net.members.get(flexId);
      return flexMember !== undefined && dcIslands.islandIdByNodeId.get(flexMember.node) === targetIslandId;
    });
    if (!hasIslandFlex) return isFlexible;
    return (nodeId: string): boolean => {
      const candidate = net.members.get(nodeId);
      return (
        candidate?.isFlexibleSource === true &&
        dcIslands.islandIdByNodeId.get(candidate.node) === targetIslandId
      );
    };
  };

  // (b) Lastfluss: jede Last → flexible Quellen, volle Last (Regel A1/A2).
  for (const sinkId of sinks) {
    const member = net.members.get(sinkId);
    if (!member) continue;
    const demand = member.loadDemand;
    if (demand === null || !(demand > 0)) continue; // Datenlücke → unten ausgewiesen
    if (flexibleSources.length === 0) continue; // (a2) übernimmt die Speisung
    const isTerminus = isFlexibleInIsland(member, 'sink');
    const paths = enumeratePaths(
      net,
      sinkId,
      isTerminus,
      passThrough,
      canContinueParallelBattery(isTerminus)
    );
    if (paths.length === 0) {
      notes.push(
        `Last „${member.label}“ (${sinkId}) hat keinen Versorgungspfad zu einer flexiblen Quelle — ihr Strom wird nicht eingeordnet.`
      );
      continue;
    }
    // KEINE pauschale Vollstromregel für Dual-Rollen-Bauteile mehr (Auftrag
    // Phase 3): Ein Wandler ist nur dann ein Reihenglied, wenn Eingang und
    // Ausgang im SELBEN Netz liegen — und auch dann teilt sich der Strom auf
    // seine parallelen Anschlüsse nach Leitwert (Phase 2). Die topologische
    // Einordnung steht in `dualRoleTopology` (siehe `computeCableCurrents`)
    // und in den Annahmen der betroffenen Leitungen.
    const restricted = restrictToConverterSide(net, member, paths, 'sink');
    if (restricted.note !== null) notes.push(restricted.note);
    applyFlow(
      net,
      flows,
      restricted.paths,
      demand,
      sinkId,
      member.label,
      'load',
      'load',
      'sink-to-source',
      splitInfo,
      dataFor,
      batteryInfoFor,
      terminusFlows
    );
  }

  // (a) Fixe Quellen. Priorität:
  //   (a1) DC-Netz mit erreichbarer Batterie: der Ausgang lädt die Batterie
  //   (Ladefluss, Equal-Split). Zusätzlich speist die Quelle NUR Lasten, die
  //   ohne sie von KEINER flexiblen Quelle erreichbar sind (Booster-Topologie:
  //   Batterie — Quelle — Schiene — Last; Regel A4b). Parallel geschaltete
  //   Ladegeräte speisten ihre Lasten NICHT mit — ihr Strom ist Ladestrom
  //   (keine Doppelinjektion desselben Stroms).
  //   (a2) Sonst (AC-Insel, DC ohne Batterie-Zugang): die Quelle speist die
  //   erreichbaren Lasten Pro-Rata ihrer Versorgungsfähigkeit, gedeckelt auf
  //   ihre eigene Versorgungsfähigkeit (Regel A3).
  if (fixedSources.length > 0) {
    /** Erreicht eine flexible Quelle die Last `sinkId` OHNE Knoten `avoidId`? */
    const hasBypassCache = new Map<string, boolean>();
    const hasBypass = (sinkId: string, avoidId: string): boolean => {
      if (flexibleSources.length === 0) return false;
      const key = `${sinkId}\0${avoidId}`;
      const cached = hasBypassCache.get(key);
      if (cached !== undefined) return cached;
      const result = canReach(
        net,
        sinkId,
        (nodeId) => nodeId !== sinkId && isFlexible(nodeId),
        (nodeId) => passThrough(nodeId) && nodeId !== avoidId
      );
      hasBypassCache.set(key, result);
      return result;
    };

    const mandatorySumCache = new Map<string, number>();
    const mandatorySumFor = (sinkId: string): number => {
      const cached = mandatorySumCache.get(sinkId);
      if (cached !== undefined) return cached;
      const total = fixedSources.reduce((sum, id) => {
        if (passThrough(id)) return sum;
        const m = net.members.get(id);
        if (m === undefined || m.supply === null || !(m.supply > 0)) return sum;
        if (hasBypass(sinkId, id)) return sum;
        const reaches = canReach(net, id, (nodeId) => nodeId === sinkId, passThrough);
        return reaches ? sum + m.supply : sum;
      }, 0);
      mandatorySumCache.set(sinkId, total);
      return total;
    };

    const unhandledFixedSources: Array<{
      sourceId: string;
      member: NetMember;
      supply: number;
      reachable: Array<{ sinkId: string; demand: number; paths: PathResult[] }>;
    }> = [];
    const competingSupplyBySink = new Map<string, number>();

    for (const sourceId of fixedSources) {
      const member = net.members.get(sourceId);
      if (!member) continue;
      const supply = member.supply;
      if (supply === null || !(supply > 0)) continue;

      let handled = false;
      if (net.kind !== 'ac' && flexibleSources.length > 0) {
        const isChargeTerminus = isFlexibleInIsland(member, 'source');
        const chargePathsRaw = enumeratePaths(
          net,
          sourceId,
          isChargeTerminus,
          passThrough,
          canContinueParallelBattery(isChargeTerminus)
        );
        const chargeRestricted = restrictToConverterSide(net, member, chargePathsRaw, 'source');
        if (chargeRestricted.note !== null) notes.push(chargeRestricted.note);
        const chargePaths = chargeRestricted.paths;
        if (chargePaths.length > 0) {
          // Ladefluss der fixen Quelle zur Batterie — dieselbe begründete
          // Verteilungsregel wie überall (Phase 2/3). Der Eingangszug eines
          // Reihenwandlers trägt seinen eigenen Laststrom (Ausgang/η, s.
          // `loadDemand`), der Ausgangszug den Ladestrom; keine Kante bekommt
          // pauschal beide Ströme.
          applyFlow(
            net,
            flows,
            chargePaths,
            supply,
            sourceId,
            member.label,
            'source',
            'charge',
            'source-to-sink',
            splitInfo,
            dataFor,
            batteryInfoFor,
            terminusFlows
          );
          handled = true;
          // (a4b) Pflichtspeisung: Lasten, die nur über diese Quelle
          // versorgt werden können (Reihen-Topologie). Durchleitungs-Quellen
          // (z. B. EBL-Verteilungsblock) werden übersprungen, weil Schritt (b)
          // ihre nachgelagerten Lasten bereits zur Batterie durchleitet.
          if (!passThrough(sourceId)) {
            for (const sinkId of sinks) {
              const sinkMember = net.members.get(sinkId);
              const demand = sinkMember?.loadDemand ?? null;
              if (demand === null || !(demand > 0)) continue;
              if (hasBypass(sinkId, sourceId)) continue;
              const paths = enumeratePaths(net, sourceId, (nodeId) => nodeId === sinkId, passThrough);
              if (paths.length === 0) continue;
              // Alle Pflichtquellen dieser Last: Pro-Rata nach Versorgungsfähigkeit.
              const mandatorySum = mandatorySumFor(sinkId);
              const amount = demand * (mandatorySum > 0 ? supply / mandatorySum : 1);
              if (!(amount > 1e-9)) continue;
              applyFlow(
                net,
                flows,
                paths,
                Math.min(demand, amount),
                sourceId,
                member.label,
                'source',
                'load',
                'source-to-sink',
                splitInfo,
                dataFor
              );
            }
          }
        }
      }
      if (!handled) {
        // (a2): erreichbare Lasten und je Last konkurrierende (a2)-Versorgung sammeln.
        const reachable: Array<{ sinkId: string; demand: number; paths: PathResult[] }> = [];
        for (const sinkId of sinks) {
          if (sinkId === sourceId) continue;
          const sinkMember = net.members.get(sinkId);
          const demand = sinkMember?.loadDemand ?? null;
          if (demand === null || !(demand > 0)) continue;
          const rawPaths = enumeratePaths(net, sourceId, (nodeId) => nodeId === sinkId, passThrough);
          const restricted =
            (net.kind === 'ac' && (member.isSink || member.nodeType === 'powerstation')) ||
            member.nodeType === 'dcdcCharger'
              ? restrictToConverterSide(net, member, rawPaths, 'source')
              : { paths: rawPaths, note: null };
          if (restricted.paths.length === 0) continue;
          reachable.push({ sinkId, demand, paths: restricted.paths });
          competingSupplyBySink.set(sinkId, (competingSupplyBySink.get(sinkId) ?? 0) + supply);
        }
        if (reachable.length === 0) {
          notes.push(
            `Quelle „${member.label}“ (${sourceId}) speist weder Batterie noch Last (kein Pfad) — ihr Strom wird nicht eingeordnet.`
          );
          continue;
        }
        unhandledFixedSources.push({ sourceId, member, supply, reachable });
      }
    }

    for (const { sourceId, member, supply, reachable } of unhandledFixedSources) {
      // (a2): Pro-Rata je Last nur über die (a2)-Quellen, die diese Last erreichen,
      // gedeckelt auf die eigene Versorgungsfähigkeit (Regel A3).
      let totalShare = 0;
      const shares: Array<{ sinkId: string; share: number; paths: PathResult[] }> = [];
      for (const { sinkId, demand, paths } of reachable) {
        const sinkSupply = competingSupplyBySink.get(sinkId) ?? 0;
        const sinkShare = demand * (sinkSupply > 0 ? supply / sinkSupply : 1);
        shares.push({ sinkId, share: sinkShare, paths });
        totalShare += sinkShare;
      }
      const output = Math.min(supply, totalShare);
      if (output <= 1e-9 || totalShare <= 1e-9) continue;
      const scale = output / totalShare;
      for (const { sinkId, share, paths } of shares) {
        const amount = share * scale;
        if (!(amount > 1e-9)) continue;
        const isAltAcMode = net.kind === 'ac' && flexibleSources.length > 0 && hasBypass(sinkId, sourceId);
        applyFlow(
          net,
          flows,
          paths,
          amount,
          sourceId,
          member.label,
          'source',
          isAltAcMode ? 'alt-load' : 'load',
          'source-to-sink',
          splitInfo,
          dataFor
        );
      }
    }
  }
}

// ============================================================================
// 6. UNBESTIMMBARKEIT (null statt 0)
// ============================================================================

/**
 * Eine Kante ist UNBESTIMMBAR, wenn mindestens eine Last ohne Stromangabe
 * (loadDemand = null) existiert, die eine speisende Quelle (flexible Quelle
 * oder fixe Quelle mit supply > 0) erreichen kann und deren JEDER
 * Leitungspfad zu einer solchen Quelle durch diese Kante läuft. Dann ist ihr
 * Strom nicht berechenbar — und darf nicht als 0 A ausgegeben werden.
 */
function undeterminedEdge(net: FlowNet, edgeId: string): boolean {
  const nullSinks: string[] = [];
  let hasSource = false;
  const isSupplyingSource = (member: NetMember | undefined): boolean =>
    member !== undefined &&
    (member.isFlexibleSource || (member.isFixedSource && member.supply !== null && member.supply > 0));

  for (const [nodeId, member] of net.members) {
    if (member.isSink && member.loadDemand === null) nullSinks.push(nodeId);
    if (isSupplyingSource(member)) hasSource = true;
  }
  if (nullSinks.length === 0 || !hasSource) return false;

  const isSource = (nodeId: string): boolean => isSupplyingSource(net.members.get(nodeId));
  const canPass = (nodeId: string): boolean => {
    const member = net.members.get(nodeId);
    return member !== undefined && !member.isFlexibleSource && !member.isSink;
  };

  for (const sinkId of nullSinks) {
    const sinkMember = net.members.get(sinkId);
    let allowFirstEdge: ((eid: string) => boolean) | undefined;
    if (
      sinkMember &&
      DIRECTED_CONVERTER_TYPES.has(sinkMember.nodeType) &&
      !((sinkMember.nodeType === 'inverter' || sinkMember.nodeType === 'powerstation') && net.kind !== 'ac')
    ) {
      const incidentEdges = net.adjacency.get(sinkId) ?? [];
      const isInputEdge = (eid: string): boolean => {
        const ends = net.planEnds.get(eid);
        return ends !== undefined && edgeMatchesConverterSide(ends, sinkMember.node, 'input');
      };
      const hasInputEdge = incidentEdges.some((e) => isInputEdge(e.edgeId));
      if (hasInputEdge || (sinkMember.nodeType === 'powerstation' && net.kind === 'ac')) {
        allowFirstEdge = isInputEdge;
      }
    }
    const isTarget = (nodeId: string): boolean => nodeId !== sinkId && isSource(nodeId);
    if (!canReach(net, sinkId, isTarget, canPass, undefined, allowFirstEdge)) continue;
    const anySourceReachable = canReach(net, sinkId, isTarget, canPass, edgeId, allowFirstEdge);
    if (!anySourceReachable) return true;
  }
  return false;
}

// ============================================================================
// 7. HAUPTFUNKTION
// ============================================================================

/**
 * Rechnet das vollständige topologieabhängige Strommodell.
 *
 * Reine Funktion, deterministisch (sortierte Iteration, sortierte Pfade).
 * `operatingCurrent = null` = nicht bestimmbar (Datenlücke) — bewusst
 * unterscheidbar von 0 A.
 */
export function computeCableCurrents(input: ComputeCurrentsInput): CableCurrentModel {
  const notes: string[] = [];
  const index = buildPlanIndex(input.nodes, input.edges);
  notes.push(...index.notes);
  const systemVoltageV = input.systemVoltageV ?? toNumber(getSystemVoltage(input.nodes as Node[]));
  const hasExplicitVoltageOverride =
    typeof input.systemVoltageV === 'number' &&
    Number.isFinite(input.systemVoltageV) &&
    input.systemVoltageV > 0;
  const dcIslands = resolveDcVoltageIslands(index.sortedNodes, index.validEdges, {
    batteryBanks: index.bankModel,
    systemVoltageOverrideV: hasExplicitVoltageOverride ? input.systemVoltageV : undefined,
    fallbackVoltageV: systemVoltageV,
  });
  const acIslandWattsOf = buildAcIslandWatts(index);
  const solarGraph = buildSolarGraph(index);
  const solarTopology = solarArrayTopologyOf(index.sortedNodes, index.validEdges);
  const dcdcSideVoltagesCache = new Map<string, { vIn: number; vOut: number } | undefined>();
  const plusNet = buildFlowNet(
    index,
    'plus',
    systemVoltageV,
    acIslandWattsOf,
    solarGraph,
    dcIslands,
    hasExplicitVoltageOverride,
    dcdcSideVoltagesCache
  );
  const minusNet = buildFlowNet(
    index,
    'minus',
    systemVoltageV,
    acIslandWattsOf,
    solarGraph,
    dcIslands,
    hasExplicitVoltageOverride,
    dcdcSideVoltagesCache
  );
  const acNet = buildFlowNet(
    index,
    'ac',
    systemVoltageV,
    acIslandWattsOf,
    solarGraph,
    dcIslands,
    hasExplicitVoltageOverride,
    dcdcSideVoltagesCache
  );
  const solarCurrents = buildSolarCableCurrent(index, solarGraph, solarTopology, notes);

  const flows = new Map<string, CableFlowState>();
  const splitInfo = new Map<string, EdgeSplitInfo>();
  const dataFor = (edgeId: string): CableConductance => conductanceOfIndex(index, edgeId);
  const batteryResistanceByStringId = new Map<string, number | null>(
    index.strings.map((entry) => [entry.id, computeBatteryStringResistanceOhm(index, entry)])
  );
  const batteryInfoFor = (nodeId: string): TerminusBatteryInfo => {
    if (!batteryResistanceByStringId.has(nodeId)) {
      return { isBatteryString: false, internalResistanceOhm: null };
    }
    return {
      isBatteryString: true,
      internalResistanceOhm: batteryResistanceByStringId.get(nodeId) ?? null,
    };
  };
  const nets: Array<[NetKind, FlowNet]> = [
    ['plus', plusNet],
    ['minus', minusNet],
    ['ac', acNet],
  ];
  const terminusFlowsByNet = new Map<NetKind, Map<string, TerminusFlowState>>();
  for (const [kind, net] of nets) {
    const netTerminusFlows = new Map<string, TerminusFlowState>();
    terminusFlowsByNet.set(kind, netTerminusFlows);
    runNetFlows(net, flows, notes, splitInfo, dataFor, dcIslands, batteryInfoFor, netTerminusFlows);
  }

  // ── Dual-Rollen-Klassifikation (Auftrag Phase 3) ────────────────────────
  // Erst hier, nach dem Bau aller drei Netze, ist entscheidbar, WIE ein
  // Bauteil Doppelrolle spielt: Reihenglied im selben Netz, galvanisch
  // getrennte Seiten oder zwei unabhängige Äste. Die Aussage steht im Modell,
  // nicht nur im Kommentar.
  const dualRoleTopology = classifyDualRoles(index, nets);
  for (const [nodeId, topology] of [...dualRoleTopology.entries()].sort(([a], [b]) => compareIds(a, b))) {
    notes.push(
      `Bauteil „${nodeLabelOf(index.nodeById.get(nodeId))}“ (${nodeId}) hat Doppelrolle (Quelle UND Last): ${dualRoleNote(topology)}`
    );
  }

  // ── KCL-Netto-Klemmenstrom je Batterie-String & String-Interne ──────────
  // Jeder Batterie-String trägt seinen Netto-Strom (`I_ausgehend - I_eingehend`
  // je Betriebsregime, gedeckelt je Komponente), Maximum über Plus-/Minusnetz
  // (nie Summe beider Seiten und ohne Durchgangsstrom benachbarter Batterien).
  const stringFlows = new Map<string, CableFlowState>();
  const byBatteryId = new Map<string, BatteryNetCurrent>();
  for (const string of index.strings) {
    let bestDischargeA = 0;
    let bestChargeA = 0;
    let best: { total: number; state: CableFlowState } | undefined;
    for (const [kind] of nets) {
      const tState = terminusFlowsByNet.get(kind)?.get(string.id);
      if (!tState) continue;
      let loadFlow = 0;
      const contributions = new Map<string, CurrentContribution>();
      for (const [componentId, entry] of tState.dischargeByComponent) {
        const capped = Math.min(entry.sum, entry.cap);
        loadFlow += capped;
        contributions.set(`load:${componentId}`, {
          componentId,
          label: entry.label,
          role: 'load',
          current: roundCurrent(entry.cap),
          contribution: roundCurrent(capped),
        });
      }
      let chargeFlow = 0;
      for (const [componentId, entry] of tState.chargeByComponent) {
        const capped = Math.min(entry.sum, entry.cap);
        chargeFlow += capped;
        contributions.set(`source:${componentId}`, {
          componentId,
          label: entry.label,
          role: 'source',
          current: roundCurrent(entry.cap),
          contribution: roundCurrent(capped),
        });
      }
      if (loadFlow > bestDischargeA) bestDischargeA = loadFlow;
      if (chargeFlow > bestChargeA) bestChargeA = chargeFlow;
      const total = Math.max(loadFlow, chargeFlow);
      if (best === undefined || total > best.total + 1e-9) {
        best = {
          total,
          state: {
            loadFlow,
            chargeFlow,
            altLoadFlow: 0,
            contributions,
            sources: new Set(tState.sources),
            loads: new Set(tState.loads),
            loadDirection: null,
            chargeDirection: null,
            loadPath: null,
            chargePath: null,
          },
        };
      }
    }
    if (best !== undefined) stringFlows.set(string.id, best.state);
    const dischargeRounded = bestDischargeA > 1e-9 ? roundCurrent(bestDischargeA) : 0;
    const chargeRounded = bestChargeA > 1e-9 ? roundCurrent(bestChargeA) : 0;
    for (const batteryId of string.batteryIds) {
      byBatteryId.set(batteryId, {
        batteryId,
        stringId: string.id,
        dischargeA: dischargeRounded,
        chargeA: chargeRounded,
      });
    }
  }

  // ── Kanten-Erklärungen ──────────────────────────────────────────────────
  const byEdgeId = new Map<string, CableCurrentExplanation>();
  const nodeById = index.nodeById;
  const edgeDcVoltageOf = (edgeId: string): number => {
    if (hasExplicitVoltageOverride) return systemVoltageV;
    const islandId = dcIslands.islandIdByEdgeId.get(edgeId);
    if (!islandId) return systemVoltageV;
    const island = dcIslands.islandById.get(islandId);
    return island?.nominalVoltageV ?? systemVoltageV;
  };

  for (const edge of index.sortedEdges) {
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);

    if (!sourceNode || !targetNode) {
      byEdgeId.set(
        edge.id,
        buildExplanation(edge, systemVoltageV, null, [], [], [], 'unknown', 'excluded', [
          'Kantenende fehlt — kein Stromleiter (SYN-001).',
        ])
      );
      continue;
    }

    const domain = index.edgeDomain.get(edge.id);
    if (domain === undefined) continue; // nicht möglich (validEdges ⊇ sortedEdges mit Enden)

    // 1) Deklarierte totalAmps gewinnen (manuell/AutoWire gesetzt).
    const explicit = explicitTotalAmps(sourceNode, targetNode);
    if (explicit !== null) {
      byEdgeId.set(
        edge.id,
        buildExplanation(
          edge,
          voltageFor(domain, edgeDcVoltageOf(edge.id)),
          explicit,
          [],
          upstreamFor(flows.get(edge.id)),
          downstreamFor(flows.get(edge.id)),
          'unknown',
          'explicit-totalAmps',
          ['totalAmps ist ein deklarierte Wert (manuell/AutoWire) und ersetzt die Topologie-Berechnung.']
        )
      );
      continue;
    }

    // 2) Solar-Kabel: NsMp-Topologie (String-Imp je Serienstrang, Summe paralleler Stränge).
    if (domain === 'Solar' || solarGraph.isSolarEdge(edge.id)) {
      const current = solarCurrents.get(edge.id) ?? null;
      const feeding = solarGraph.panelsFeeding(edge.id);
      const panelIds =
        feeding.length > 0
          ? feeding
          : [edge.source, edge.target].filter((nodeId) => isSolarType(nodeById.get(nodeId)?.type));

      const feedingStrings = new Map<string, { str: SolarStringTopology; panelIds: string[] }>();
      for (const id of panelIds) {
        const str = solarTopology.stringByPanelId.get(id);
        if (!str) continue;
        const entry = feedingStrings.get(str.id);
        if (entry) entry.panelIds.push(id);
        else feedingStrings.set(str.id, { str, panelIds: [id] });
      }

      const resolvedVmp =
        feedingStrings.size > 0
          ? Math.min(...[...feedingStrings.values()].map((entry) => toNumber(entry.str.vmp)))
          : toNumber(
              solarDropBasisVoltageOf({
                nodes: index.sortedNodes,
                edges: index.validEdges,
                edge,
                topology: solarTopology,
              })
            );

      const contributions: CurrentContribution[] =
        current === null
          ? []
          : panelIds.map((id) => {
              const str = solarTopology.stringByPanelId.get(id);
              const group = str ? feedingStrings.get(str.id) : undefined;
              const stringImp = str ? roundCurrent(toNumber(str.imp)) : current;
              const share =
                group && group.panelIds.length > 0
                  ? roundCurrent(toNumber(group.str.imp) / group.panelIds.length)
                  : roundCurrent(current / Math.max(panelIds.length, 1));
              return {
                componentId: id,
                label: nodeLabelOf(nodeById.get(id)),
                role: 'source' as const,
                current: stringImp,
                contribution: share,
              };
            });

      byEdgeId.set(
        edge.id,
        buildExplanation(
          edge,
          resolvedVmp,
          current,
          contributions,
          current === null ? [] : panelIds,
          [],
          'forward',
          'solar-panel',
          ['PV-Stringstrom aus NsMp-Topologie (Σ String-Imp paralleler Stränge bei aufgelöster Vmp).']
        )
      );
      continue;
    }

    // 3) String-interne Kabel: voller Stringstrom.
    const stringId = index.internalEdgeOfString.get(edge.id);
    if (stringId !== undefined) {
      const state = stringFlows.get(stringId);
      const known = Math.max(state?.loadFlow ?? 0, state?.chargeFlow ?? 0);
      const operating = known > 1e-9 ? roundCurrent(known) : 0;
      const string = index.strings.find((entry) => entry.id === stringId);
      byEdgeId.set(
        edge.id,
        buildExplanation(
          edge,
          edgeDcVoltageOf(edge.id),
          operating,
          state
            ? [...state.contributions.values()].sort((a, b) => compareIds(a.componentId, b.componentId))
            : [],
          state ? [...state.sources].sort() : [],
          state ? [...state.loads].sort() : [],
          'unknown',
          'string-internal',
          [
            `Interne Kette des Serien-Strings (${string ? string.batteryIds.join(' + ') : stringId}): alle Stringkabel tragen den vollen Stringstrom.`,
            'Bidirektional: größter einwirkender Strom (Last- ODER Ladefluss) gilt.',
          ]
        )
      );
      continue;
    }

    // 4) Topologischer Fluss.
    const flow = flows.get(edge.id);
    const loadFlow = flow?.loadFlow ?? 0;
    const chargeFlow = flow?.chargeFlow ?? 0;
    const altLoadFlow = flow?.altLoadFlow ?? 0;
    const known = Math.max(loadFlow, chargeFlow, altLoadFlow);

    let operatingCurrent: number | null;
    let method: string;
    if (known > 1e-9) {
      operatingCurrent = roundCurrent(known);
      method = 'flow-model';
    } else {
      const netOfCable = netContaining(plusNet, minusNet, acNet, edge.id);
      const undetermined = netOfCable ? undeterminedEdge(netOfCable, edge.id) : true;
      if (undetermined) {
        operatingCurrent = null;
        method = 'undetermined';
      } else {
        operatingCurrent = 0;
        method = 'no-flow';
      }
    }

    const assumptions: string[] = [];
    if (flow) {
      if (loadFlow > 1e-9 && chargeFlow > 1e-9) {
        assumptions.push(
          'Bidirektionale Leitung: größter einwirkender Strom gilt (Last- ODER Ladefluss, nie Summe).'
        );
      }
      const split = splitInfo.get(edge.id);
      if (split?.note) assumptions.push(split.note);
    }
    // Doppelrolle: Die Kante hängt an einem Bauteil, das in diesem Netz
    // Quelle UND Last ist — die topologische Begründung gehört zur Leitung.
    for (const endpointId of [edge.source, edge.target]) {
      const topology = dualRoleTopology.get(endpointId);
      if (topology === undefined) continue;
      assumptions.push(`Doppelrolle „${nodeLabelOf(nodeById.get(endpointId))}“: ${dualRoleNote(topology)}`);
      break;
    }
    if (method === 'undetermined') {
      assumptions.push(
        'Mindestens eine Last im Abschnitt deklariert weder Leistung (W) noch Strom (A) — der Strom ist nicht bestimmbar, nicht 0 A.'
      );
    }

    const split = splitInfo.get(edge.id);
    byEdgeId.set(
      edge.id,
      buildExplanation(
        edge,
        voltageFor(domain, edgeDcVoltageOf(edge.id)),
        operatingCurrent,
        flow
          ? [...flow.contributions.values()].sort(
              (a, b) => compareIds(a.componentId, b.componentId) || a.role.localeCompare(b.role)
            )
          : [],
        flow ? [...flow.sources].sort() : [],
        flow ? [...flow.loads].sort() : [],
        directionOf(flow, domain),
        method,
        assumptions,
        {
          path: flowPathOf(flow),
          splitMethod: split?.method ?? (known > 1e-9 ? 'single-path' : 'not-applicable'),
          splitConfidence: split?.confidence ?? (known > 1e-9 ? 'computed' : 'unknown'),
          ...(method === 'flow-model'
            ? {
                loadFlow: loadFlow > 1e-9 ? roundCurrent(loadFlow) : 0,
                altLoadFlow: altLoadFlow > 1e-9 ? roundCurrent(altLoadFlow) : 0,
                chargeFlow: chargeFlow > 1e-9 ? roundCurrent(chargeFlow) : 0,
                loadDirection: flow?.loadDirection ?? null,
                chargeDirection: flow?.chargeDirection ?? null,
                loadPath: flow?.loadPath ? [...flow.loadPath] : null,
                chargePath: flow?.chargePath ? [...flow.chargePath] : null,
              }
            : {}),
        }
      )
    );
  }

  // Kanten ohne Einordnung sicherstellen (z. B. Wasser — gar nicht erst indiziert,
  // hier aber explizit abgelegt für komplette Abdeckung).
  for (const edge of index.sortedEdges) {
    if (byEdgeId.has(edge.id)) continue;
    byEdgeId.set(
      edge.id,
      buildExplanation(edge, systemVoltageV, 0, [], [], [], 'unknown', 'excluded', [
        'Kante ist kein Stromleiter (anderes Medium oder unbestimmbar).',
      ])
    );
  }

  return { byEdgeId, byBatteryId, systemVoltageV, dcVoltageIslands: dcIslands, dualRoleTopology, notes };
}

/**
 * Minimale Leitungsbeschreibung für die Durchgangsstrom-Berechnung an einem
 * Knoten (Sammelschiene, Sicherungsverteiler, Batterie-Shunt).
 *
 * `CableCurrentExplanation` erfüllt dieses Interface direkt.
 */
export interface NodeThroughCurrentCable {
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly operatingCurrent: number | null;
  readonly flowDirection: FlowDirection;
  readonly path?: readonly string[];
  readonly loadFlow?: number;
  readonly altLoadFlow?: number;
  readonly chargeFlow?: number;
  readonly loadDirection?: 'forward' | 'reverse' | null;
  readonly chargeDirection?: 'forward' | 'reverse' | null;
  readonly loadPath?: readonly string[] | null;
  readonly chargePath?: readonly string[] | null;
}

/** Ergebnis der richtungstreuen Durchgangsstrom-Summierung an einem Knoten. */
export interface NodeThroughCurrentSummary {
  /** Maximaler Strom aus eingehender und ausgehender Flussseite in A. */
  readonly currentA: number;
  /** Summe der physikalisch in den Knoten fließenden Ströme in A. */
  readonly incomingA: number;
  /** Summe der physikalisch aus dem Knoten fließenden Ströme in A. */
  readonly outgoingA: number;
  /** `true`, wenn mindestens eine Leitung `operatingCurrent === null` hat (Regel M). */
  readonly hasUnknown: boolean;
}

function resolveNodeFlowSideFromDirection(
  fromNodeId: string,
  toNodeId: string,
  direction: FlowDirection | null | undefined,
  path: readonly string[] | null | undefined,
  nodeId: string
): 'incoming' | 'outgoing' | null {
  if (fromNodeId !== nodeId && toNodeId !== nodeId) return null;

  if (direction === 'forward') {
    return toNodeId === nodeId ? 'incoming' : 'outgoing';
  }
  if (direction === 'reverse') {
    return fromNodeId === nodeId ? 'incoming' : 'outgoing';
  }

  // Bei `bidirectional`, `unknown` oder fehlender Richtung bestimmt das
  // letzte Knotenpaar von `path` die Richtung des Flusses.
  if (path && path.length >= 2) {
    const prev = path[path.length - 2];
    const last = path[path.length - 1];
    if (last === nodeId && prev !== nodeId) return 'incoming';
    if (prev === nodeId && last !== nodeId) return 'outgoing';
  }

  // Fallback ohne Flussrichtung/Pfad (z. B. `explicit-totalAmps` oder minimale Test-Fixtures).
  return toNodeId === nodeId ? 'incoming' : 'outgoing';
}

function resolveNodeFlowSide(cable: NodeThroughCurrentCable, nodeId: string): 'incoming' | 'outgoing' | null {
  return resolveNodeFlowSideFromDirection(
    cable.fromNodeId,
    cable.toNodeId,
    cable.flowDirection,
    cable.path,
    nodeId
  );
}

function hasPerRegimeFlow(cable: NodeThroughCurrentCable): boolean {
  return cable.loadFlow !== undefined || cable.altLoadFlow !== undefined || cable.chargeFlow !== undefined;
}

function resolveRegimeFlowSide(
  cable: NodeThroughCurrentCable,
  regimeDirection: 'forward' | 'reverse' | null | undefined,
  regimePath: readonly string[] | null | undefined,
  nodeId: string
): 'incoming' | 'outgoing' | null {
  const effectiveDirection =
    regimeDirection ??
    (cable.flowDirection === 'forward' || cable.flowDirection === 'reverse' ? cable.flowDirection : null);
  return resolveNodeFlowSideFromDirection(
    cable.fromNodeId,
    cable.toNodeId,
    effectiveDirection,
    regimePath ?? cable.path,
    nodeId
  );
}

/**
 * Summiert eingehende und ausgehende Ströme an einem Durchgangsknoten anhand
 * der physikalischen Flussrichtung (`flowDirection` / `path`) statt der
 * gezeichneten Kantenrichtung (`fromNodeId` / `toNodeId`).
 *
 * Wenn mindestens eine Leitung getrennte Betriebsregime (`loadFlow`,
 * `altLoadFlow`, `chargeFlow`) mitführt, wird die Knotenregel (KCL) je
 * Betriebsregime getrennt ausgewertet und der ungünstigste Fall
 * (`max(I_load, I_altLoad, I_charge)`) zurückgegeben, damit sich gegenseitig
 * ausschließende Entlade- und Ladeströme nie addiert werden.
 */
export function summarizeNodeThroughCurrent(
  cables: readonly NodeThroughCurrentCable[],
  nodeId: string
): NodeThroughCurrentSummary {
  if (cables.length === 0) {
    return { currentA: 0, incomingA: 0, outgoingA: 0, hasUnknown: false };
  }
  if (cables.some((cable) => cable.operatingCurrent === null)) {
    return { currentA: 0, incomingA: 0, outgoingA: 0, hasUnknown: true };
  }

  const anyPerRegime = cables.some((cable) => cable.fromNodeId !== cable.toNodeId && hasPerRegimeFlow(cable));

  if (!anyPerRegime) {
    let incomingA = 0;
    let outgoingA = 0;

    for (const cable of cables) {
      // Selbstschleifen (fromNodeId === toNodeId) dürfen nicht doppelt gezählt werden.
      if (cable.fromNodeId === cable.toNodeId) continue;

      const current = cable.operatingCurrent ?? 0;
      const side = resolveNodeFlowSide(cable, nodeId);
      if (side === 'incoming') {
        incomingA += current;
      } else if (side === 'outgoing') {
        outgoingA += current;
      }
    }

    return {
      currentA: Math.max(incomingA, outgoingA),
      incomingA,
      outgoingA,
      hasUnknown: false,
    };
  }

  const regimes = {
    load: { incomingA: 0, outgoingA: 0 },
    altLoad: { incomingA: 0, outgoingA: 0 },
    charge: { incomingA: 0, outgoingA: 0 },
  };
  const fallback = { incomingA: 0, outgoingA: 0 };

  const addTo = (
    bucket: { incomingA: number; outgoingA: number },
    side: 'incoming' | 'outgoing' | null,
    amountA: number
  ): void => {
    if (side === 'incoming') {
      bucket.incomingA += amountA;
    } else if (side === 'outgoing') {
      bucket.outgoingA += amountA;
    }
  };

  for (const cable of cables) {
    // Selbstschleifen (fromNodeId === toNodeId) dürfen nicht doppelt gezählt werden.
    if (cable.fromNodeId === cable.toNodeId) continue;

    if (hasPerRegimeFlow(cable)) {
      const loadA = cable.loadFlow ?? 0;
      if (loadA > 1e-9) {
        addTo(regimes.load, resolveRegimeFlowSide(cable, cable.loadDirection, cable.loadPath, nodeId), loadA);
      }

      const altLoadA = cable.altLoadFlow ?? 0;
      if (altLoadA > 1e-9) {
        addTo(
          regimes.altLoad,
          resolveRegimeFlowSide(cable, cable.loadDirection, cable.loadPath, nodeId),
          altLoadA
        );
      }

      const chargeA = cable.chargeFlow ?? 0;
      if (chargeA > 1e-9) {
        addTo(
          regimes.charge,
          resolveRegimeFlowSide(cable, cable.chargeDirection, cable.chargePath, nodeId),
          chargeA
        );
      }
    } else {
      // Leitungen ohne Regime-Aufschlüsselung (z. B. explicit-totalAmps, solar-panel,
      // string-internal oder minimale Test-Fixtures) dürfen nicht still entfallen.
      const current = cable.operatingCurrent ?? 0;
      if (current > 1e-9) {
        addTo(fallback, resolveNodeFlowSide(cable, nodeId), current);
      }
    }
  }

  let bestIncomingA = regimes.load.incomingA + fallback.incomingA;
  let bestOutgoingA = regimes.load.outgoingA + fallback.outgoingA;
  let bestCurrentA = Math.max(bestIncomingA, bestOutgoingA);

  for (const bucket of [regimes.altLoad, regimes.charge]) {
    const incomingA = bucket.incomingA + fallback.incomingA;
    const outgoingA = bucket.outgoingA + fallback.outgoingA;
    const currentA = Math.max(incomingA, outgoingA);
    if (currentA > bestCurrentA) {
      bestCurrentA = currentA;
      bestIncomingA = incomingA;
      bestOutgoingA = outgoingA;
    }
  }

  return {
    currentA: bestCurrentA,
    incomingA: bestIncomingA,
    outgoingA: bestOutgoingA,
    hasUnknown: false,
  };
}

function netContaining(
  plusNet: FlowNet,
  minusNet: FlowNet,
  acNet: FlowNet,
  edgeId: string
): FlowNet | undefined {
  if (plusNet.endpoints.has(edgeId)) return plusNet;
  if (minusNet.endpoints.has(edgeId)) return minusNet;
  if (acNet.endpoints.has(edgeId)) return acNet;
  return undefined;
}

function directionOf(flow: CableFlowState | undefined, domain: Domain): FlowDirection {
  if (domain === 'Solar') return 'forward';
  const hasLoad = Math.max(flow?.loadFlow ?? 0, flow?.altLoadFlow ?? 0) > 1e-9;
  const hasCharge = (flow?.chargeFlow ?? 0) > 1e-9;
  if (hasLoad && hasCharge) return 'bidirectional';
  if (!hasLoad && !hasCharge) return 'unknown';
  return hasLoad ? (flow?.loadDirection ?? 'forward') : (flow?.chargeDirection ?? 'forward');
}

function upstreamFor(flow: CableFlowState | undefined): string[] {
  return flow ? [...flow.sources].sort() : [];
}

function downstreamFor(flow: CableFlowState | undefined): string[] {
  return flow ? [...flow.loads].sort() : [];
}

function voltageFor(domain: Domain, systemVoltageV: number): number {
  if (domain === 'AC_230V') return AC_VOLTAGE_V;
  if (domain === 'Solar') return toNumber(VDE_SOLAR_VMP_VOLTAGE);
  return systemVoltageV;
}

function explicitTotalAmps(source: Node, target: Node): number | null {
  for (const node of [source, target]) {
    const raw = (node.data as Record<string, unknown> | undefined)?.totalAmps;
    const parsed =
      typeof raw === 'number' && Number.isFinite(raw)
        ? raw
        : typeof raw === 'string'
          ? Number.parseFloat(raw.trim().replace(',', '.'))
          : null;
    if (parsed !== null && Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return null;
}

/**
 * Zusatzangaben einer Erklärung, die nicht aus dem reinen Strömungswert
 * folgen: Pfad in Flussrichtung und die ausgewiesene Verteilungsregel.
 */
interface ExplanationContext {
  path: readonly string[];
  splitMethod: CurrentSplitMethod;
  splitConfidence: CurrentSplitConfidence;
  loadFlow?: number;
  altLoadFlow?: number;
  chargeFlow?: number;
  loadDirection?: 'forward' | 'reverse' | null;
  chargeDirection?: 'forward' | 'reverse' | null;
  loadPath?: readonly string[] | null;
  chargePath?: readonly string[] | null;
}

/**
 * Knotenfolge in physikalischer FLUSSRICHTUNG (Quelle → Last beim Lastfluss,
 * Quelle → Batterie beim Ladefluss). Der dominante Fluss (Last oder Ladung)
 * bestimmt den angezeigten Pfad — eine Kante trägt nie beide gleichzeitig.
 */
function flowPathOf(flow: CableFlowState | undefined): readonly string[] {
  if (!flow) return [];
  if (Math.max(flow.loadFlow, flow.altLoadFlow) >= flow.chargeFlow && flow.loadPath) return flow.loadPath;
  if (flow.chargePath) return flow.chargePath;
  return [];
}

function buildExplanation(
  edge: Edge<CableEdgeData>,
  voltage: number,
  operatingCurrent: number | null,
  contributingLoads: readonly CurrentContribution[],
  upstreamSources: readonly string[],
  downstreamLoads: readonly string[],
  direction: FlowDirection,
  calculationMethod: string,
  assumptions: readonly string[],
  context: ExplanationContext = { path: [], splitMethod: 'not-applicable', splitConfidence: 'unknown' }
): CableCurrentExplanation {
  return {
    cableId: edge.id,
    fromNodeId: edge.source,
    toNodeId: edge.target,
    voltage,
    operatingCurrent,
    ib: operatingCurrent,
    contributingLoads,
    contributingSources: contributingLoads.filter((entry) => entry.role === 'source'),
    upstreamSources,
    downstreamLoads,
    path: [...context.path],
    direction,
    flowDirection: direction,
    splitMethod: context.splitMethod,
    splitConfidence: context.splitConfidence,
    calculationMethod,
    assumptions,
    ...(context.loadFlow !== undefined ? { loadFlow: context.loadFlow } : {}),
    ...(context.altLoadFlow !== undefined ? { altLoadFlow: context.altLoadFlow } : {}),
    ...(context.chargeFlow !== undefined ? { chargeFlow: context.chargeFlow } : {}),
    ...(context.loadDirection !== undefined ? { loadDirection: context.loadDirection } : {}),
    ...(context.chargeDirection !== undefined ? { chargeDirection: context.chargeDirection } : {}),
    ...(context.loadPath !== undefined ? { loadPath: context.loadPath ? [...context.loadPath] : null } : {}),
    ...(context.chargePath !== undefined
      ? { chargePath: context.chargePath ? [...context.chargePath] : null }
      : {}),
  };
}

// ============================================================================
// 6b. DOPPELROLLE: WELCHE TOPOLOGIE LIEGT VOR? (Auftrag Phase 3)
// ============================================================================

/** Rollen eines Knotens über alle Netze (Quelle/Last je Netzart). */
interface NodeRoleSummary {
  sinkNets: NetKind[];
  sourceNets: NetKind[];
}

/** Ist ein Knoten ein Wandler (Bauteil mit Ein- und Ausgangsdomäne)? */
const CONVERTER_NODE_TYPES = new Set([
  'inverter',
  'acBatteryCharger',
  'charger',
  'mpptController',
  'dcdcCharger',
]);

/**
 * Klassifiziert jedes Bauteil, das in mindestens einem Netz Quelle UND/ODER
 * in einem anderen Netz Last ist. Die Unterscheidung ist die Begründung
 * dafür, ob ein Anschlusskabel den Komponentstrom allein führen kann:
 *
 *   - `series-pass-through`      — Ein- und Ausgang im selben Netz: Der
 *     Strom fließt durch das Bauteil hindurch; Eingang trägt Ausgang/η,
 *     Ausgang den Ausgangsstrom. Ein Reihenglied ist kein Freibrief für
 *     „voll auf jeder Kante“: parallele Anschlüsse teilen sich nach Leitwert.
 *   - `galvanically-separated`   — Ein- und Ausgang in verschiedenen Netzen
 *     (AC-Ladegerät, Wechselrichter): Beide Seiten sind eigene Stromkreise.
 *   - `independent-in-out`       — Ein- und Ausgang auf getrennten Ästen
 *     DESSELBEN Netzes (z. B. Plus- und Minusseite): Kein Durchgang, keine
 *     Vollstrom-Annahme.
 *   - `bidirectional-converter`  — Wandler mit Ein- und Ausgang auf derselben
 *     Netzart in beiden Richtungen (Wechselrichter mit AC-Ein- und -Ausgang).
 */
function classifyDualRoles(
  index: PlanIndex,
  nets: ReadonlyArray<[NetKind, FlowNet]>
): Map<string, DualRoleTopology> {
  const roles = new Map<string, NodeRoleSummary>();
  const ensure = (nodeId: string): NodeRoleSummary => {
    const existing = roles.get(nodeId);
    if (existing) return existing;
    const created: NodeRoleSummary = { sinkNets: [], sourceNets: [] };
    roles.set(nodeId, created);
    return created;
  };
  for (const [kind, net] of nets) {
    for (const [nodeId, member] of net.members) {
      const summary = ensure(nodeId);
      if (member.isSink) summary.sinkNets.push(kind);
      if (member.isFixedSource) summary.sourceNets.push(kind);
      // Flexible Quellen (Batterie/Netz) sind keine Wandler — sie sind immer
      // Quellen, ihre Doppelrolle ist „Laden/Entladen“ und wird weiterhin
      // über max(Lastfluss, Ladefluss) geführt.
      if (member.isFlexibleSource) summary.sourceNets.push('flexible' as NetKind);
    }
  }

  const topology = new Map<string, DualRoleTopology>();
  for (const [nodeId, summary] of roles) {
    const node = index.nodeById.get(nodeId);
    const isConverter = CONVERTER_NODE_TYPES.has(node?.type ?? '');
    if (!isConverter) continue;
    const sinks = [...new Set(summary.sinkNets)];
    const sources = [...new Set(summary.sourceNets)].filter((entry) => entry !== ('flexible' as NetKind));
    if (sinks.length === 0 || sources.length === 0) continue;
    const sameNet = sinks.some((kind) => sources.includes(kind));
    if (sameNet && node?.type === 'inverter') {
      topology.set(nodeId, 'bidirectional-converter');
      continue;
    }
    if (sameNet) {
      topology.set(nodeId, 'series-pass-through');
      continue;
    }
    // Verschiedene Netze: AC↔DC ist galvanisch getrennt, DC↔DC über
    // Plus/Minus sind zwei Äste desselben Stromkreises.
    const acDcMix = [...sinks, ...sources].includes('ac');
    topology.set(nodeId, acDcMix ? 'galvanically-separated' : 'independent-in-out');
  }
  return topology;
}

/** Menschenlesbare Begründung einer Dual-Rollen-Klassifikation. */
function dualRoleNote(topology: DualRoleTopology): string {
  switch (topology) {
    case 'series-pass-through':
      return 'Ein- und Ausgang liegen im selben Netz, das Bauteil arbeitet als Reihenglied — jede Seite trägt den Strom IHRER Seite (Eingang ≈ Ausgang/η), parallele Anschlüsse teilen sich nach Leitwert; keine pauschale Vollstrom-Annahme.';
    case 'galvanically-separated':
      return 'Ein- und Ausgang liegen in getrennten Netzen (z. B. AC-Eingang, DC-Ausgang) — beide Seiten sind eigene Stromkreise und werden getrennt gerechnet.';
    case 'independent-in-out':
      return 'Ein- und Ausgang liegen auf getrennten Ästen desselben Netzes — kein Durchgang, der Strom wird je Ast bestimmt (keine Vollstrom-Annahme).';
    case 'bidirectional-converter':
      return 'Der Wandler kann in beide Richtungen arbeiten (AC-Ein- und -Ausgang) — die Richtung ist aus dem Plan nicht bestimmbar, deshalb gilt je Kante der größere der beiden Beträge.';
  }
}

function toNumber(value: unknown): number {
  return typeof value === 'number' ? value : Number(value);
}

// ============================================================================
// 8. CACHE (gemeinsame Rechnung für Engine & UI pro Render)
// ============================================================================

interface CacheEntry {
  nodes: object;
  model: CableCurrentModel;
  systemVoltageV: number | null;
}

const modelCache = new WeakMap<object, CacheEntry>();

/**
 * Strommodell mit Render-Cache: gleiche (nodes, edges)-Referenzen ⇒ gleiche
 * Rechnung. Innerhalb eines Renders teilen sich Engine, Edge-Labels und
 * Live-Validierung EINE Berechnung.
 */
export function getCableCurrents(
  nodes: readonly Node[],
  edges: readonly Edge<CableEdgeData>[],
  systemVoltageV?: number
): CableCurrentModel {
  const key = edges as object;
  const hit = modelCache.get(key);
  if (hit && hit.nodes === nodes && hit.systemVoltageV === (systemVoltageV ?? null)) return hit.model;
  const model = computeCableCurrents({ nodes, edges, systemVoltageV });
  modelCache.set(key, { nodes: nodes as object, model, systemVoltageV: systemVoltageV ?? null });
  return model;
}

// ============================================================================
// 9. DEBUG-EXPLIKATION (Auftrag §20)
// ============================================================================

/**
 * Menschlesbares Debug-Protokoll EINER Kante (Development / Debug-CLI):
 *
 * ```text
 * Cable: Batterie → Sicherungskasten (e-bat-fuse)
 *   Ib = 158.7 A   [flow-model] @ 12.8 V
 *   Contributors:
 *     inverter-1      (WR 1000)      98.0 A gesamt,   98.0 A hier  [source]
 *     load-fridge     (Kühlschrank)    8.3 A gesamt,    8.3 A hier  [load]
 *   Upstream sources: battery-1
 *   Downstream loads: inverter-1, load-fridge
 *   Direction: bidirectional
 *   Annahmen:
 *     - Bidirektionale Leitung: größter einwirkender Strom gilt.
 * ```
 */
export function explainCableCurrent(
  model: CableCurrentModel,
  edgeId: string,
  nodeLabels: ReadonlyMap<string, string>
): string {
  const entry = model.byEdgeId.get(edgeId);
  if (!entry) return `Cable ${edgeId}: nicht im Strommodell.`;
  const label = (id: string): string => nodeLabels.get(id) ?? id;
  const lines: string[] = [];
  lines.push(`Cable: ${label(entry.fromNodeId)} → ${label(entry.toNodeId)} (${edgeId})`);
  const currentText =
    entry.operatingCurrent === null ? 'Ib = nicht bestimmbar' : `Ib = ${entry.operatingCurrent.toFixed(1)} A`;
  lines.push(`  ${currentText}   [${entry.calculationMethod}] @ ${entry.voltage} V`);
  if (entry.contributingLoads.length > 0) {
    lines.push('  Contributors:');
    for (const contribution of entry.contributingLoads) {
      lines.push(
        `    ${contribution.componentId.padEnd(16)} (${contribution.label.padEnd(14)}) ${contribution.current.toFixed(1).padStart(8)} A gesamt, ${contribution.contribution.toFixed(1).padStart(7)} A hier  [${contribution.role}]`
      );
    }
  } else {
    lines.push('  Contributors: —');
  }
  lines.push(
    `  Upstream sources: ${entry.upstreamSources.length > 0 ? entry.upstreamSources.map(label).join(', ') : '—'}`
  );
  lines.push(
    `  Downstream loads: ${entry.downstreamLoads.length > 0 ? entry.downstreamLoads.map(label).join(', ') : '—'}`
  );
  lines.push(`  Direction: ${entry.direction}`);
  if (entry.assumptions.length > 0) {
    lines.push('  Annahmen:');
    for (const assumption of entry.assumptions) lines.push(`    - ${assumption}`);
  }
  return lines.join('\n');
}
