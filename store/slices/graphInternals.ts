import { type Node, type Edge } from '@xyflow/react';
import type { Volts } from '../../lib/units';
import type { GraphSnapshot, PlannerState } from './types';
// AUDIT T1: join() rief für Objekt-Werte '[object Object]' auf — dieselbe
// Signatur für zwei verschiedene Pläne. safeText ist join-kompatibel für alle
// Primitiven, die hier tatsächlich vorkommen.
import { safeText } from '../../lib/safeText';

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
): PlannerState | (T & Pick<PlannerState, 'historyPast' | 'historyFuture' | 'canUndo' | 'canRedo'>) {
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

/** @internal für Tests exportiert. */
export function plannerGraphSignature(nodes: Node[], edges: Edge[]): string {
  if (nodes === signatureNodesRef && edges === signatureEdgesRef) return lastPlannerGraphSignature;
  const nodeSig = nodes
    .map((n) =>
      [
        n.id,
        n.type,
        n.data?.watts,
        n.data?.amps,
        n.data?.totalAmps,
        n.data?.nominalVoltage,
        n.data?.chemistry,
        // AUDIT CACHE-001: Diese Felder ändern Ströme/Warnungen, fehlten aber
        // in der Signatur — calculatePathVoltageDrop lieferte nach einer
        // continuousPower-/rating-Änderung STALE Werte aus dem Cache, bis ein
        // anderes getracktes Feld sich änderte (falsch-grüne Spannungsfall-
        // Anzeige). capacity/hours treiben die Kapazitäts-, rating/hasRcd die
        // Warn-Berechnung.
        n.data?.continuousPower,
        n.data?.capacity,
        n.data?.hours,
        n.data?.rating,
        n.data?.hasRcd,
        // AUDIT ELE-005: BMS-Grenzwerte ändern BMS-Warnungen und damit die
        // Cache-Eingabe — fehlen sie in der Signatur, liefert
        // calculatePathVoltageDrop nach einer BMS-Änderung stale Werte.
        n.data?.bmsContinuousDischarge,
        n.data?.bmsPeakDischarge,
        n.data?.bmsContinuousCharge,
        n.data?.hasInternalBms,
        n.data?.hasExternalBms,
      ]
        .map((value) => safeText(value))
        .join('|')
    )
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

let versionNodesRef: Node[] | undefined;
let versionEdgesRef: Edge[] | undefined;
let electricalGraphVersionCounter = 0;

const sameElectricalNode = (a: Node, b: Node): boolean =>
  a === b || (a.id === b.id && a.type === b.type && a.data === b.data);

const sameElectricalEdge = (a: Edge, b: Edge): boolean =>
  a === b ||
  (a.id === b.id &&
    a.source === b.source &&
    a.target === b.target &&
    a.sourceHandle === b.sourceHandle &&
    a.targetHandle === b.targetHandle &&
    a.data === b.data);

/**
 * Versionszähler des elektrisch wirksamen Plans — Auslöser für Neuberechnungen.
 *
 * Steigt, sobald sich Topologie oder IRGENDEIN Bauteil-/Kabelwert ändert, und
 * bleibt bei reinen Positions-, Auswahl- und Mess-Änderungen stehen (React Flow
 * tauscht dort nur die Hülle; `data` behält seine Identität).
 *
 * Verglichen wird bewusst die `data`-IDENTITÄT und keine Feldliste: Das
 * Strommodell liest u. a. `efficiency`, `role`, `label`, `totalAmps` und die
 * Bank-Angaben, die `plannerGraphSignature` nicht führt. Als Auslöser hätte die
 * Signatur Ströme und Sicherungsbefunde entfernter Leitungen veralten lassen
 * (dieselbe Klasse wie AUDIT CACHE-001).
 */
export function electricalGraphVersion(nodes: Node[], edges: Edge[]): number {
  if (nodes === versionNodesRef && edges === versionEdgesRef) return electricalGraphVersionCounter;
  const previousNodes = versionNodesRef;
  const previousEdges = versionEdgesRef;
  const unchanged =
    previousNodes?.length === nodes.length &&
    previousEdges?.length === edges.length &&
    nodes.every((node, index) => sameElectricalNode(node, previousNodes[index]!)) &&
    edges.every((edge, index) => sameElectricalEdge(edge, previousEdges[index]!));
  versionNodesRef = nodes;
  versionEdgesRef = edges;
  if (!unchanged) electricalGraphVersionCounter += 1;
  return electricalGraphVersionCounter;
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
): T & Pick<PlannerState, 'historyPast' | 'historyFuture' | 'canUndo' | 'canRedo'> {
  const now = Date.now();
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
    };
  }
  historyCoalesce = coalesceKey !== undefined ? { key: coalesceKey, at: now } : null;
  return {
    ...update,
    historyPast: [...state.historyPast.slice(-(HISTORY_LIMIT - 1)), graphSnapshot(state)],
    historyFuture: [],
    canUndo: true,
    canRedo: false,
  };
}

export { HISTORY_LIMIT };
