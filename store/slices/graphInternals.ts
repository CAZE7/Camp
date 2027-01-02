import { type Node, type Edge } from '@xyflow/react';
import { volts, type Volts } from '../../lib/units';
import type { GraphSnapshot, PlannerState } from './types';
// AUDIT T1: join() rief für Objekt-Werte '[object Object]' auf — dieselbe
// Signatur für zwei verschiedene Pläne. safeText ist join-kompatibel für alle
// Primitiven, die hier tatsächlich vorkommen.
import { safeText } from '../../lib/safeText';
import { formatWireId } from '../../lib/domain/terminals';
import { getSystemVoltage } from '../../lib/vde-standards';
import { getCableCurrents, type CableCurrentModel } from '../../lib/electricalGraph/currentFlow';
import type { DcVoltageIsland, DcVoltageIslandModel } from '../../lib/electricalGraph/dcVoltageIslands';
import { relevantCumulativeDrop, type VoltageDropDomain } from '../../lib/autoWire';

/**
 * Graph-interne Hilfsstrukturen des Planner-Stores (M6-5).
 *
 * Die WeakMap-Caches sind an die Node-/Edge-Arrays gebunden: jede neue
 * Referenz (Auto-Wire, Layout, Undo) führt zum kontrollierten Neuaufbau,
 * identische Arrays werden wiederverwendet. Sie gehören zum Graph-Slice,
 * weil genau diese Mutationen sie invalidieren.
 */
const nodesMapCache = new WeakMap<Node[], Map<string, Node>>();
const waterNodesMapCache = new WeakMap<Node[], Map<string, Node>>();
const totalWattsCache = new WeakMap<Node[], number>();

export function getDerivedSystemState(nodes: Node[], waterNodes: Node[]) {
  let nodesMap = nodesMapCache.get(nodes);
  let totalWatts = totalWattsCache.get(nodes);

  if (!nodesMap || totalWatts === undefined) {
    nodesMap = new Map();
    totalWatts = 0;
    for (const n of nodes) {
      nodesMap.set(n.id, n);
      if (n.type === 'consumer' || n.type === 'consumer230v' || n.type === 'inverter') {
        totalWatts += Number(n.data.watts) || 0;
      }
    }
    nodesMapCache.set(nodes, nodesMap);
    totalWattsCache.set(nodes, totalWatts);
  }

  let waterNodesMap = waterNodesMapCache.get(waterNodes);
  if (!waterNodesMap) {
    waterNodesMap = new Map();
    for (const n of waterNodes) {
      waterNodesMap.set(n.id, n);
    }
    waterNodesMapCache.set(waterNodes, waterNodesMap);
  }

  return { nodesMap, waterNodesMap, totalWatts };
}

export function getNodeMap(currentNodes: Node[], currentWaterNodes: Node[]): Map<string, Node> {
  const { nodesMap, waterNodesMap } = getDerivedSystemState(currentNodes, currentWaterNodes);
  const combined = new Map(nodesMap);
  waterNodesMap.forEach((node, id) => combined.set(id, node));
  return combined;
}

/**
 * Sind zwei Element-Listen inhaltlich identisch geblieben?
 *
 * `applyNodeChanges`/`applyEdgeChanges` geben **immer** ein neues Array zurück —
 * auch dann, wenn keine einzige Änderung einen Treffer hatte. Das ist kein
 * theoretischer Fall: React Flow meldet `dimensions`-Changes über seinen
 * ResizeObserver für **jeden** gemounteten Knoten, auch für solche, die der
 * Planner-Store gar nicht kennt (der Darstellungs-Rahmen des
 * Hauptstromkreises). Die Änderung läuft dann durch `onNodesChange`, findet
 * kein Element und wird verworfen — übrig bleibt eine neue Array-Referenz.
 *
 * Warum das schadet, obwohl der Inhalt gleich ist:
 *  - jeder `usePlannerStore((s) => s.nodes)`-Konsument rendert neu (u. a. jede
 *    einzelne `CableEdge`),
 *  - die WeakMap-Caches des Graphen (`getDerivedSystemState`, `getObstacleMap`,
 *    `CROSSING_BASE_CACHE`) und die Routing-Nachbarschaft sind an die
 *    Array-**Identität** gebunden und bauen sich komplett neu auf,
 *  - React Flow übernimmt die Nodes erneut (`adoptUserNodes`).
 *
 * Deshalb schreiben die Change-Handler ohne echte Änderung gar nicht: Der
 * Vergleich ist ein reiner Identitätsvergleich pro Element, O(n) mit
 * Abbruch beim ersten Unterschied.
 */
export function sameElements<T>(before: readonly T[], after: readonly T[]): boolean {
  if (before === after) return true;
  if (before.length !== after.length) return false;
  for (let i = 0; i < before.length; i++) {
    if (before[i] !== after[i]) return false;
  }
  return true;
}

/**
 * Kann die Change-Liste überhaupt strukturell wirken (Element hinzufügen oder
 * entfernen)? Nur dann darf ein „inhaltlich gleiches" Ergebnis echte Folgen
 * haben: ein `remove` für eine unbekannte ID räumt derzeit auch verwaiste
 * Kanten auf. Für alles andere (`select`, `dimensions`, `position`) ist ein
 * unverändertes Ergebnis beweisbar folgenlos.
 */
export function affectsStructure(changes: readonly { type: string }[]): boolean {
  return changes.some((change) => change.type === 'add' || change.type === 'remove');
}

/**
 * Wie `withHistory`, aber **ohne** Wirkung ohne Änderung (Rule Q).
 *
 * Die id-adressierten Daten-Aktionen bauen ihre Listen über `map`/`filter`.
 * Findet keine ID, entsteht ein inhaltlich identisches Array — plus ein
 * Undo-Schritt für eine Änderung, die nie stattgefunden hat (der Nutzer drückt
 * „Rückgängig“ und es passiert nichts) und ein neuer Zustand, der React Flow
 * und die Routing-Signatur beschäftigt. Verglichen wird die Element-Identität,
 * dieselbe Prüfung wie in den Change-Handlern; sobald irgendein Feld des
 * Patches abweicht, läuft der normale Pfad inklusive Snapshot.
 */
export function withHistoryIfChanged<T extends Partial<PlannerState>>(
  state: PlannerState,
  update: T,
  coalesceKey?: string
):
  | PlannerState
  | (T & Pick<PlannerState, 'historyPast' | 'historyFuture' | 'canUndo' | 'canRedo' | 'saveRevision'>) {
  for (const key of Object.keys(update)) {
    const before: unknown = state[key as keyof PlannerState];
    const after: unknown = update[key as keyof T];
    if (Array.isArray(before) && Array.isArray(after)) {
      if (!sameElements<unknown>(before, after)) return withHistory(state, update, coalesceKey);
    } else if (before !== after) {
      return withHistory(state, update, coalesceKey);
    }
  }
  return state;
}

/**
 * Verlauf-Koaleszenz (Nachtest 2026-10-16, N4): Jeder Tastendruck in einem
 * Zahlenfeld war ein eigener Undo-Schritt — „20“ → „125“ brauchte drei Mal
 * Rückgängig. Aufeinanderfolgende Änderungen mit demselben Schlüssel
 * (dasselbe Feld desselben Bauteils) innerhalb des Zeitfensters teilen
 * sich jetzt EINEN Schritt: Der Snapshot vor dem ersten Tastendruck bleibt
 * der Rücksprungpunkt, die Zwischenwerte verstopfen den Verlauf nicht.
 * Jeder andere Verlaufsschritt (anderes Feld, andere Aktion, Undo/Redo)
 * beendet die Kette.
 */
export const HISTORY_COALESCE_MS = 1500;
let historyCoalesce: { key: string; at: number } | null = null;

/** Undo/Redo (und Tests) beenden eine laufende Koaleszenz-Kette. */
export function resetHistoryCoalescing(): void {
  historyCoalesce = null;
}

const HISTORY_LIMIT = 50;

/**
 * Cache für den kumulierten Spannungsfall (UX-Performance).
 *
 * `calculatePathVoltageDrop` wird pro Kante und pro Store-Update aufgerufen
 * (CableEdge-Selector, Fehler-zIndex). Ohne Cache wäre das O(E²·N) pro Update.
 * Der Spannungsfall hängt nur von Topologie, Längen, Querschnitten und
 * elektrischen Daten ab — NICHT von Positionen. Die Signatur ignoriert
 * Positionsfelder bewusst, damit der Cache Knoten-Drags übersteht.
 */
type DropMapEntry = { signature: string; nodes: Node[]; map: Map<string, Volts> };
export const pathDropCache = new WeakMap<Edge[], DropMapEntry>();
let signatureNodesRef: Node[] | undefined;
let signatureEdgesRef: Edge[] | undefined;
let lastPlannerGraphSignature = '';

/**
 * Reine Darstellungsfelder auf `node.data`, die weder Stromfluss noch
 * Spannungsfall oder Sicherungs-/Validierungsregeln beeinflussen.
 */
const PLANNER_NODE_DATA_IGNORED_FIELDS: ReadonlySet<string> = new Set(['label', 'notes']);

/**
 * Referenz-Cache für die kanonische Serialisierung von `node.data`.
 * Bei Drag-Frames oder Auswahländerungen bleibt `node.data` referenzgleich,
 * sodass unveränderte Knoten in O(1) aufgelöst werden.
 */
const nodeDataSignatureCache = new WeakMap<object, string>();

function canonicalNodeDataSignature(data: unknown): string {
  if (data === null || typeof data !== 'object') {
    return data === undefined ? '' : JSON.stringify(canonicalLayoutValue(data));
  }
  const cached = nodeDataSignatureCache.get(data);
  if (cached !== undefined) return cached;
  let serialized: string;
  if (Array.isArray(data)) {
    serialized = JSON.stringify(canonicalLayoutValue(data));
  } else {
    const out: Record<string, unknown> = {};
    const record = data as Record<string, unknown>;
    for (const key of Object.keys(record).sort()) {
      if (PLANNER_NODE_DATA_IGNORED_FIELDS.has(key)) continue;
      const entry = record[key];
      if (entry === undefined || typeof entry === 'function') continue;
      out[key] = canonicalLayoutValue(entry);
    }
    serialized = JSON.stringify(out);
  }
  nodeDataSignatureCache.set(data, serialized);
  return serialized;
}

/** @internal für Tests exportiert. */
export function plannerGraphSignature(nodes: Node[], edges: Edge[]): string {
  if (nodes === signatureNodesRef && edges === signatureEdgesRef) return lastPlannerGraphSignature;
  const nodeSig = nodes
    .map((n) => `${safeText(n.id)}|${safeText(n.type)}|${canonicalNodeDataSignature(n.data)}`)
    .join('~');
  const edgeSig = edges
    .map((e) =>
      [
        e.id,
        e.source,
        e.target,
        e.sourceHandle ?? '',
        e.targetHandle ?? '',
        e.data?.length ?? '',
        e.data?.crossSection ?? '',
        e.data?.edgeDomain ?? '',
      ]
        .map((value) => safeText(value))
        .join('|')
    )
    .join('~');
  lastPlannerGraphSignature = `${nodeSig}#${edgeSig}`;
  signatureNodesRef = nodes;
  signatureEdgesRef = edges;
  return lastPlannerGraphSignature;
}

/**
 * Vorberechneter elektrischer Snapshot für eine `electricalRevision`.
 *
 * Alle gemounteten `CableEdge`-Instanzen teilen sich diesen einen Snapshot.
 * Reine Positions-Updates während eines Knoten-Drags (`onNodesChange`) lassen
 * `electricalRevision`, `edges`, `waterNodes` und `nodes.length` unverändert,
 * sodass jede Kante alle elektrischen Ableitungen in O(1) aus dem Cache liest
 * statt Solver, Batterie-Scans und lineare Wire-ID-Suchen pro Frame neu zu
 * starten.
 */
export interface ElectricalSnapshot {
  readonly electricalRevision: number;
  readonly nodes: Node[];
  readonly edges: Edge[];
  readonly waterNodes: Node[];
  readonly nodesLength: number;
  readonly nodesMap: Map<string, Node>;
  readonly edgesMap: Map<string, Edge>;
  readonly acInConnectedTargetIds: ReadonlySet<string>;
  readonly waterNodesMap: Map<string, Node>;
  readonly totalWatts: number;
  readonly electricalVersion: string;
  readonly dcSystemVoltage: Volts;
  readonly dcVoltageIslands: DcVoltageIslandModel;
  readonly currentModel: CableCurrentModel;
  readonly wireIdByEdgeId: Map<string, string>;
  readonly cumulativeDropByNodeId: Map<string, Volts>;
}

export type DcVoltageElementTarget =
  { readonly edgeId: string; readonly nodeId?: never } | { readonly nodeId: string; readonly edgeId?: never };

function resolvedIslandNominalVoltage(island: DcVoltageIsland | undefined): Volts | undefined {
  if (!island) return undefined;
  if (island.status === 'voltage-conflict' || island.status === 'unassigned-bank-topology') {
    return undefined;
  }
  const voltage = island.nominalVoltageV;
  if (typeof voltage !== 'number' || !Number.isFinite(voltage) || voltage <= 0) {
    return undefined;
  }
  return volts(voltage);
}

type ElectricalSnapshotInput = Pick<PlannerState, 'electricalRevision' | 'nodes' | 'edges' | 'waterNodes'>;

let cachedElectricalSnapshot: ElectricalSnapshot | null = null;

/**
 * Liefert den geteilten elektrischen Snapshot für den aktuellen Planstand.
 *
 * Wird wiederverwendet, solange `electricalRevision`, `edges`, `waterNodes`
 * und `nodes.length` unverändert sind (z. B. während reiner Positions-Drags).
 * Invalidiert automatisch bei jeder elektrischen Revision sowie bei direkten
 * `usePlannerStore.setState`-Aufrufen (z. B. in Tests), die `edges`,
 * `waterNodes` oder die Knotenanzahl austauschen.
 */
export function getElectricalSnapshot(state: ElectricalSnapshotInput): ElectricalSnapshot {
  if (
    cachedElectricalSnapshot !== null &&
    cachedElectricalSnapshot.electricalRevision === state.electricalRevision &&
    cachedElectricalSnapshot.edges === state.edges &&
    cachedElectricalSnapshot.waterNodes === state.waterNodes &&
    cachedElectricalSnapshot.nodesLength === state.nodes.length
  ) {
    return cachedElectricalSnapshot;
  }

  const { nodesMap, waterNodesMap, totalWatts } = getDerivedSystemState(state.nodes, state.waterNodes);
  const electricalVersion = plannerGraphSignature(state.nodes, state.edges);
  const dcSystemVoltage = getSystemVoltage(state.nodes);
  const currentModel = getCableCurrents(state.nodes, state.edges);
  const dcVoltageIslands = currentModel.dcVoltageIslands;
  const wireIdByEdgeId = new Map<string, string>();
  const edgesMap = new Map<string, Edge>();
  const acInConnectedTargetIds = new Set<string>();
  for (let i = 0; i < state.edges.length; i++) {
    const edge = state.edges[i];
    if (edge) {
      wireIdByEdgeId.set(edge.id, formatWireId(i));
      edgesMap.set(edge.id, edge);
      if (edge.targetHandle === 'ac_in') {
        acInConnectedTargetIds.add(edge.target);
      }
    }
  }

  cachedElectricalSnapshot = {
    electricalRevision: state.electricalRevision,
    nodes: state.nodes,
    edges: state.edges,
    waterNodes: state.waterNodes,
    nodesLength: state.nodes.length,
    nodesMap,
    edgesMap,
    acInConnectedTargetIds,
    waterNodesMap,
    totalWatts,
    electricalVersion,
    dcSystemVoltage,
    dcVoltageIslands,
    currentModel,
    wireIdByEdgeId,
    cumulativeDropByNodeId: new Map(),
  };

  return cachedElectricalSnapshot;
}

/**
 * Löst die DC-Insel-Nennspannung (V) für eine Leitung oder einen Knoten aus
 * dem gecachten `ElectricalSnapshot` auf.
 *
 * - Leitung (`edgeId`): prüft zuerst `dcVoltageIslands.islandIdByEdgeId` und
 *   liefert bei `voltage-conflict` oder `unassigned-bank-topology` strikt
 *   `undefined` statt still auf die globale Systemspannung zurückzufallen
 *   (Regel M). Liegt keine DC-Insel-Zuordnung vor, wird
 *   `currentModel.byEdgeId.get(edgeId)?.voltage` herangezogen.
 * - Knoten (`nodeId`): prüft `dcVoltageIslands.islandIdByNodeId` (reguläre
 *   Knoten und einseitige Wandler wie `mpptController`) sowie
 *   `converterOutputIslandId` (zweiseitige Wandler wie `dcdcCharger`). Bei
 *   Konflikt oder unentschiedener Bank-Topologie strikt `undefined` (Regel M).
 */
export function resolveDcVoltageForElement(
  snapshot: ElectricalSnapshot,
  target: DcVoltageElementTarget
): Volts | undefined {
  if (target.edgeId !== undefined) {
    const islandId = snapshot.dcVoltageIslands.islandIdByEdgeId.get(target.edgeId);
    if (islandId !== undefined) {
      return resolvedIslandNominalVoltage(snapshot.dcVoltageIslands.islandById.get(islandId));
    }
    const modelVoltage = snapshot.currentModel.byEdgeId.get(target.edgeId)?.voltage;
    if (typeof modelVoltage === 'number' && Number.isFinite(modelVoltage) && modelVoltage > 0) {
      return volts(modelVoltage);
    }
    return undefined;
  }

  const islandId =
    snapshot.dcVoltageIslands.islandIdByNodeId.get(target.nodeId) ??
    snapshot.dcVoltageIslands.converterOutputIslandId.get(target.nodeId);
  if (islandId === undefined) return undefined;
  return resolvedIslandNominalVoltage(snapshot.dcVoltageIslands.islandById.get(islandId));
}

/**
 * Liest den kumulierten Spannungsfall am Quellknoten lazy aus dem Snapshot.
 * Einmal pro Knoten und Revision berechnet, danach O(1) ohne erneuten
 * Signatur- oder Spannungs-Scan.
 */
export function getSnapshotCumulativeDrop(
  snapshot: ElectricalSnapshot,
  nodeId: string,
  domain: VoltageDropDomain = 'DC_12V'
): Volts {
  const cacheKey = `${domain}:${nodeId}`;
  const cached = snapshot.cumulativeDropByNodeId.get(cacheKey);
  if (cached !== undefined) return cached;
  const resolvedVoltage =
    domain === 'AC_230V'
      ? volts(230)
      : (resolveDcVoltageForElement(snapshot, { nodeId }) ?? snapshot.dcSystemVoltage);
  const value = relevantCumulativeDrop(
    nodeId,
    snapshot.nodesMap,
    snapshot.edges,
    snapshot.nodes,
    resolvedVoltage,
    domain
  );
  snapshot.cumulativeDropByNodeId.set(cacheKey, value);
  return value;
}

/**
 * Vollständige Identität des Layout-Eingangs (AP-1: Stale-Result-Erkennung).
 *
 * Ein asynchroner Layout-Lauf darf nur dann schreiben, wenn der Graph seit
 * dem Start unverändert ist. Dafür reicht weder die Knotenanzahl noch die
 * Knoten-ID-Liste: Die Signatur erfasst jede Eigenschaft, die ein Layout
 * oder ein Nutzer ändern kann — Positionen, alle Bauteildaten, Kanten mit
 * Endpunkten, Handles und Kantendaten (Länge, Querschnitt, Domäne, …).
 *
 * Bewusst AUSGENOMMEN sind reine Auswahl- und Darstellungszustände
 * (`selected`, `dragging`, `resizing`, `focusable`, `selectable`) sowie
 * Messwerte von React Flow (`measured`, `width`, `height`, `internals`).
 * Sie ändern keinen fachlichen Plan; ein Abbruch wegen Auswahl wäre ein
 * unnötiger Layout-Verlust. Routing schreibt nicht in Knoten/Kanten (eigener
 * Store, `cableRouteStore`), darum entstehen hier keine Fehlalarme durch Routing.
 */
const LAYOUT_IDENTITY_IGNORED_FIELDS: ReadonlySet<string> = new Set([
  'selected',
  'dragging',
  'resizing',
  'focusable',
  'selectable',
  'measured',
  'width',
  'height',
  'internals',
]);

function canonicalLayoutValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalLayoutValue);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry === undefined || typeof entry === 'function') continue;
      out[key] = canonicalLayoutValue(entry);
    }
    return out;
  }
  // Nicht-endliche Zahlen würden von JSON.stringify zu null verwischt.
  if (typeof value === 'number' && !Number.isFinite(value)) return `#${String(value)}`;
  return value;
}

function canonicalLayoutElement(element: object): unknown {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(element).sort()) {
    if (LAYOUT_IDENTITY_IGNORED_FIELDS.has(key)) continue;
    const entry = (element as Record<string, unknown>)[key];
    if (entry === undefined || typeof entry === 'function') continue;
    out[key] = canonicalLayoutValue(entry);
  }
  return out;
}

/** Reihenfolge-sensitiver Volltext-Fingerprint eines Graphen (Knoten + Kanten). */
export function layoutGraphSignature(nodes: readonly object[], edges: readonly object[]): string {
  return JSON.stringify([nodes.map(canonicalLayoutElement), edges.map(canonicalLayoutElement)]);
}

/**
 * Ein Layout-Ausgangszustand: Referenzen plus Volltext-Signatur zum Startzeitpunkt.
 * Gleiche Array-Referenzen gelten sofort als unverändert (schneller Pfad); sonst
 * entscheidet die Signatur — Auswahl ändert nur die Referenz, nicht die Signatur.
 */
export interface LayoutBaseline {
  readonly nodes: readonly object[];
  readonly edges: readonly object[];
  readonly signature: string;
}

export function captureLayoutBaseline(nodes: readonly object[], edges: readonly object[]): LayoutBaseline {
  return { nodes, edges, signature: layoutGraphSignature(nodes, edges) };
}

export function isLayoutBaselineCurrent(
  baseline: LayoutBaseline,
  nodes: readonly object[],
  edges: readonly object[]
): boolean {
  if (nodes === baseline.nodes && edges === baseline.edges) return true;
  return layoutGraphSignature(nodes, edges) === baseline.signature;
}

export function graphSnapshot(
  state: Pick<PlannerState, 'nodes' | 'edges' | 'waterNodes' | 'waterEdges'>
): GraphSnapshot {
  return {
    nodes: state.nodes,
    edges: state.edges,
    waterNodes: state.waterNodes,
    waterEdges: state.waterEdges,
  };
}

export function withHistory<T extends Partial<PlannerState>>(
  state: PlannerState,
  update: T,
  coalesceKey?: string
): T & Pick<PlannerState, 'historyPast' | 'historyFuture' | 'canUndo' | 'canRedo' | 'saveRevision'> {
  const now = Date.now();
  const nextSaveRevision = update.saveRevision ?? (state.saveRevision ?? 0) + 1;
  if (
    coalesceKey !== undefined &&
    historyCoalesce !== null &&
    historyCoalesce.key === coalesceKey &&
    now - historyCoalesce.at <= HISTORY_COALESCE_MS &&
    state.historyPast.length > 0
  ) {
    // Kette läuft weiter: kein neuer Snapshot — der Stand vor dem ersten
    // Tastendruck bleibt der einzige Rücksprungpunkt (N4).
    historyCoalesce = { key: coalesceKey, at: now };
    return {
      ...update,
      historyPast: state.historyPast,
      historyFuture: [],
      canUndo: true,
      canRedo: false,
      saveRevision: nextSaveRevision,
    };
  }
  historyCoalesce = coalesceKey !== undefined ? { key: coalesceKey, at: now } : null;
  return {
    ...update,
    historyPast: [...state.historyPast.slice(-(HISTORY_LIMIT - 1)), graphSnapshot(state)],
    historyFuture: [],
    canUndo: true,
    canRedo: false,
    saveRevision: nextSaveRevision,
  };
}

export { HISTORY_LIMIT };
