import { useMemo, useRef, useLayoutEffect, useSyncExternalStore } from 'react';
import { useStore, useStoreApi, type Edge } from '@xyflow/react';
import {
  nodeHandleBounds,
  nodeHeight,
  nodeOriginX,
  nodeOriginY,
  nodeWidth,
  type GeometryNode,
  type RoutableNode,
} from './nodeGeometry';
import { NODE_FALLBACK_HEIGHT, NODE_FALLBACK_WIDTH, nodeObstacleMap } from './pathfinding';
import { collectRoutableNodes, type PresentationAwareNode } from './routableNodes';
import {
  createRoutingTraceSnapshot,
  describeRoutingStateChange,
  detectAlternatingRoutingCycle,
  logRoutingInputChange,
  logRoutingResult,
  routingDebugEnabled,
  routingDebugGeometrySignature,
  type RoutingDebugNode,
  type RoutingTraceSnapshot,
  type RoutingTraceTriggerReference,
} from './routingDebug';
import { recordFinalState } from '../../../lib/routing/diagnostic/hooks';
import type { FinalValidationReport } from '../../../lib/routing/finalValidation';
import {
  createRouteGenerationTracker,
  routingInputHash,
  type RouteGenerationStatus,
} from '../../../lib/routing/generation';
import { routeAllCables, type RouteEdgeRef } from './routeAll';
import { isRouteLocked } from '../../../lib/electricalGraph/intent';
import type { PathResult } from './pathfinding';
import { selectRoutingPublication } from '../../../lib/routing/publication';
import { pathLength } from '../../../lib/routing/geometry';
import { measureRoutingQuality } from '../../../lib/routing/quality';
import { decideOptimizationPublish, optimizeCableRoutes } from './optimizeCableRoutes';
import { computeCableRouteFinalValidation } from './routeValidation';
import { registerStarterRouteLengthProvider } from '../../planner/templates';

registerStarterRouteLengthProvider((nodes, edges) => {
  const routes = routeAllCables(
    [...nodes] as RoutableNode[],
    edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle ?? null,
      targetHandle: edge.targetHandle ?? null,
    }))
  );
  const routeLengthsPx = new Map<string, number>();
  for (const [edgeId, route] of routes) {
    if (typeof route.length === 'number' && Number.isFinite(route.length) && route.length > 0) {
      routeLengthsPx.set(edgeId, route.length);
    }
  }
  return routeLengthsPx;
});

/**
 * R-9 (Cache-/Re-Routing-Korrektheit): Layout-Signaturen.
 *
 * Die alte `nodeVersion` war die SUMME aller Positionen und Maße — ein
 * Verschieben um (+10, −10) ließ sie unverändert, und die Kabel blieben
 * auf der alten Trasse (stiller Stale-Pfad). Die Signaturen hier sind
 * vollständig: jede Routing-relevante Positions-, Größen-, Handle-, Typ-,
 * Topologie- oder Hop-Prioritätsänderung ändert den String. Move, Resize,
 * Delete, Connect, Undo/Redo und Hop-Änderungen laufen damit über dieselbe,
 * inhaltsbasierte Invalidierung.
 */

/** Signatur aller routingrelevanten Node-Eingaben: Geometrie, Handles und Typ. */
export function nodeLayoutSignature(
  nodes: readonly ({ id: string; type?: string | null } & GeometryNode)[]
): string {
  const parts: string[] = [];
  for (const node of nodes) {
    if (!node) continue;
    const handles = nodeHandleBounds(node);
    parts.push(
      JSON.stringify([
        node.id,
        nodeOriginX(node),
        nodeOriginY(node),
        nodeWidth(node, NODE_FALLBACK_WIDTH),
        nodeHeight(node, NODE_FALLBACK_HEIGHT),
        node.type ?? null,
        // Die Listenreihenfolge bleibt erhalten: resolveHandlePoint nimmt
        // bei fehlender/unerwarteter ID das erste Handle der Gruppe.
        handles?.source == null
          ? null
          : handles.source.map((handle) => [
              handle.id ?? null,
              handle.x,
              handle.y,
              handle.width,
              handle.height,
              handle.position,
            ]),
        handles?.target == null
          ? null
          : handles.target.map((handle) => [
              handle.id ?? null,
              handle.x,
              handle.y,
              handle.width,
              handle.height,
              handle.position,
            ]),
      ]) ?? ''
    );
  }
  return JSON.stringify(parts.sort()) ?? '[]';
}

/** Signatur der Topologie und aller von resolveHops gelesenen Edge-Merkmale.
 *
 *  Spec #17 (Routing Input Hash) verlangt mindestens:
 *    edge IDs, edge endpoints, edge intent, obstacles (via nodes),
 *    routing settings, routing constraints.
 *  Obstacles sind bereits in `nodeLayoutSignature` enthalten (Knoten-Geometrie).
 *  Routing-Tokens werden über `ROUTING_TOKENS_VERSION` einbezogen (s. unten).
 */
type EdgeTopologySignatureInput = Pick<Edge, 'id' | 'source' | 'target' | 'sourceHandle' | 'targetHandle'> & {
  data?: unknown;
};

/**
 * Versionierung der Routing-Tokens. Bei Änderungen an `ROUTING_TOKENS`
 * (clearance, Biegeradius, Lane-Grid …) MUSS dieser Zähler hochgezählt
 * werden, damit alte Caches nicht für neue Parameter wiederverwendet werden.
 * So fließen die Routing-Einstellungen in den Hash ein — ohne Abhängigkeit
 * von der Geometrie-Schicht.
 */
export const ROUTING_TOKENS_VERSION = 4;

export function edgeTopologySignature(edges: readonly EdgeTopologySignatureInput[]): string {
  const parts: string[] = [];
  for (const edge of edges) {
    // Breiter Cast: EdgeTopologySignatureInput.data ist `unknown` (React-Flow-
    // Edge trägt alle CableEdgeData-Felder). Die Routing-Eingabe sind die
    // echten Kanten aus dem Store, nicht die verengte RouteEdgeRef-Sicht —
    // der Hash muss ALLE routingrelevanten Felder sehen.
    const data = edge.data as Record<string, unknown> | null | undefined;
    const locked = isRouteLocked(edge as { id: string; data?: Record<string, unknown> | null });
    const autoWired = data?.autoWired === true;
    const declaredIntent = typeof data?.intent === 'string' ? data.intent : null;
    const intent = declaredIntent ?? (locked ? 'locked' : autoWired ? 'auto' : 'user');
    const lockedWaypoints =
      locked && Array.isArray(data?.lockedWaypoints)
        ? (data.lockedWaypoints as unknown[]).map((point) => {
            if (!point || typeof point !== 'object') return null;
            const candidate = point as { x?: unknown; y?: unknown };
            return [
              typeof candidate.x === 'number' ? candidate.x : null,
              typeof candidate.y === 'number' ? candidate.y : null,
            ];
          })
        : null;
    parts.push(
      JSON.stringify([
        edge.id,
        edge.source,
        edge.target,
        edge.sourceHandle ?? null,
        edge.targetHandle ?? null,
        (data?.edgeDomain as string | null | undefined) ?? null,
        (data?.crossSection as number | null | undefined) ?? null,
        locked,
        // Spec #17: Edge-Intent muss den Hash ändern, damit eine Sperrung
        // oder ein Pin die Trasse invalidiert (locked = andere Regeln).
        intent,
        // The immutable coordinates, not merely waypoint count, are routing input.
        lockedWaypoints,
      ]) ?? ''
    );
  }
  // Token-Version an den Anfang, damit ein Token-Change den gesamten
  // Hash ändert (einfacher vergleichbar, keine Mischung mit Geometrie).
  return `tv=${ROUTING_TOKENS_VERSION}|${JSON.stringify(parts.sort()) ?? '[]'}`;
}

/**
 * Drossel für das Live-Re-Routing beim Draggen (R-9): Aufrufe innerhalb
 * des Fensters werden auf einen einzigen trailing-Run zusammengefasst —
 * der Pfad bleibt während des Draggens logisch, ohne jede Frame neu zu
 * rechnen; nach dem Loslassen läuft immer der Endzustand.
 */
export function createThrottledRunner(
  run: () => void,
  windowMs: number
): {
  schedule: () => void;
  cancel: () => void;
} {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    schedule(): void {
      const now = Date.now();
      const elapsed = now - last;
      if (elapsed >= windowMs) {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        last = now;
        run();
        return;
      }
      if (!timer) {
        timer = setTimeout(
          () => {
            timer = null;
            last = Date.now();
            run();
          },
          Math.max(0, windowMs - elapsed)
        );
      }
    },
    cancel(): void {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}

/** Drossel-Fenster des Live-Re-Routings (ms). */
export const ROUTE_THROTTLE_MS = 100;

let current = new Map<string, PathResult>();
const EMPTY_ROUTES: ReadonlyMap<string, PathResult> = new Map();
const listeners = new Set<() => void>();

const EMPTY_SETTLED_ROUTE_LENGTHS: ReadonlyMap<string, number> = new Map();
let currentSettledRouteLengths: ReadonlyMap<string, number> = EMPTY_SETTLED_ROUTE_LENGTHS;
const settledRouteLengthListeners = new Set<() => void>();
let nodeDragActive = false;

function extractRouteLengthsPx(routes: ReadonlyMap<string, PathResult>): ReadonlyMap<string, number> {
  if (routes.size === 0) return EMPTY_SETTLED_ROUTE_LENGTHS;
  const next = new Map<string, number>();
  for (const [edgeId, route] of routes) {
    if (typeof route.length === 'number' && Number.isFinite(route.length) && route.length > 0) {
      next.set(edgeId, route.length);
    }
  }
  return next.size > 0 ? next : EMPTY_SETTLED_ROUTE_LENGTHS;
}

function routeLengthMapsEqual(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const [edgeId, lengthPx] of a) {
    if (b.get(edgeId) !== lengthPx) return false;
  }
  return true;
}

function syncSettledRouteLengths(routes: ReadonlyMap<string, PathResult>): void {
  const next = extractRouteLengthsPx(routes);
  if (routeLengthMapsEqual(currentSettledRouteLengths, next)) return;
  currentSettledRouteLengths = next;
  settledRouteLengthListeners.forEach((listener) => listener());
}

function selectIsNodeDragActive(state: { nodeLookup: ReadonlyMap<string, { dragging?: boolean }> }): boolean {
  for (const node of state.nodeLookup.values()) {
    if (node.dragging === true) return true;
  }
  return false;
}

const subscribeSettledRouteLengths = (cb: () => void): (() => void) => {
  settledRouteLengthListeners.add(cb);
  return () => {
    settledRouteLengthListeners.delete(cb);
  };
};

/** Snapshot reader for settled routed cable lengths in canvas pixels (`edgeId` -> px). */
export const getSettledCableRouteLengths = (): ReadonlyMap<string, number> => currentSettledRouteLengths;

/** Subscribes to settled routed cable lengths; suppressed during active node drags and only notifies on map changes. */
export function useSettledCableRouteLengths(): ReadonlyMap<string, number> {
  return useSyncExternalStore(
    subscribeSettledRouteLengths,
    getSettledCableRouteLengths,
    () => EMPTY_SETTLED_ROUTE_LENGTHS
  );
}

/** Tracks whether a node drag is active; flushes settled routed lengths once dragging stops. */
export const setCableRouteDragActive = (active: boolean): void => {
  if (nodeDragActive === active) return;
  nodeDragActive = active;
  if (!active) {
    syncSettledRouteLengths(current);
  }
};

/** Final-Validation-Report des zuletzt gerouteten Plans (AUDIT F-07). */
let currentValidation: FinalValidationReport | undefined;
const validationListeners = new Set<() => void>();

/**
 * V2: Stand der zuletzt veröffentlichten Routen.
 *
 * Vorher war nicht feststellbar, zu WELCHER Eingabe die angezeigten Kabel
 * gehören. Mit Hash und Generation ist das prüfbar — und die
 * Konvergenzschranke (`MAX_ROUTE_REVISIONS_PER_GRAPH`) wird sichtbar, statt
 * als endlose Wiederholung im Hintergrund zu laufen.
 */
let currentGeneration: RouteGenerationStatus | undefined;
const generationListeners = new Set<() => void>();

export const getCableRouteGeneration = (): RouteGenerationStatus | undefined => currentGeneration;

export const publishCableRouteGeneration = (status: RouteGenerationStatus | undefined): void => {
  currentGeneration = status;
  generationListeners.forEach((l) => l());
};

const subscribeGeneration = (cb: () => void): (() => void) => {
  generationListeners.add(cb);
  return () => {
    generationListeners.delete(cb);
  };
};

export function useCableRouteGeneration(): RouteGenerationStatus | undefined {
  return useSyncExternalStore(subscribeGeneration, getCableRouteGeneration, () => undefined);
}

/** Alle zwischengespeicherten Routen verwerfen (Reset/Tests, R-9). */
export const clearCableRoutes = (): void => {
  current = new Map<string, PathResult>();
  currentValidation = undefined;
  currentGeneration = undefined;
  nodeDragActive = false;
  syncSettledRouteLengths(current);
  listeners.forEach((l) => l());
  validationListeners.forEach((l) => l());
  generationListeners.forEach((l) => l());
};

export const getCableRoute = (id: string): PathResult | undefined => current.get(id);

const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

export const publishCableRoutes = (routes: Map<string, PathResult>): void => {
  current = routes;
  if (!nodeDragActive) {
    syncSettledRouteLengths(current);
  }
  listeners.forEach((l) => l());
};

export const publishCableRouteFinalValidation = (report: FinalValidationReport): void => {
  currentValidation = report;
  validationListeners.forEach((l) => l());
};

export const getCableRouteFinalValidation = (): FinalValidationReport | undefined => currentValidation;

/**
 * P0 / ROUTE-VALIDATION-001: DER Live-Report benutzt denselben strengen
 * Validator wie der Optimierungspfad und die CI-Gates.
 *
 * Vorher stand hier eine ZWEITE, schwächere Implementierung: sie prüfte nur
 * `validateFinalRouting` + fixierte Trassen, aber WEDER den Ein-/Ausgabe-
 * Vertrag (`ROUTE-ENDPOINT`, `ROUTE-SHAPE`, `ROUTE-DIRECTION`) NOCH die
 * Eingangsfehler (fehlendes Bauteil, unbekannter Anschluss). Der normale
 * Routinglauf veröffentlichte damit einen „gültigen“ Report, obwohl
 * `routeValidation.ts` im selben Repo die Vertragsverletzung erkannt hätte.
 *
 * Die Re-Export-Form behält die öffentliche API für Tests, Benchmarks und
 * den Live-Pfad bei — es gibt jetzt aber genau EINE Implementierung.
 */
export { computeCableRouteFinalValidation } from './routeValidation';

const subscribeValidation = (cb: () => void): (() => void) => {
  validationListeners.add(cb);
  return () => {
    validationListeners.delete(cb);
  };
};

export function useCableRouteFinalValidation(): FinalValidationReport | undefined {
  return useSyncExternalStore(subscribeValidation, getCableRouteFinalValidation, () => undefined);
}

/** Subscribe to the whole immutable route snapshot (e.g. FlowCanvas diagnostics). */
export function useCableRoutes(): ReadonlyMap<string, PathResult> {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => EMPTY_ROUTES
  );
}

export function useCableRoute(id: string): PathResult | undefined {
  return useSyncExternalStore(
    subscribe,
    () => getCableRoute(id),
    () => undefined
  );
}

/**
 * Sitzt als Kind von <ReactFlow>, sieht gemessene Nodes/Handles,
 * routet alle Kanten einmal und veröffentlicht das Ergebnis zum Nudging.
 */
/**
 * Atomar Geometrie, Befund und Generation gemeinsam veröffentlichen, BEVOR ein
 * Leser benachrichtigt wird (Feature-Branch: Routing-Publikation).
 */
const ownedRoutes = new WeakSet<PathResult>();
function immutableRoute(route: PathResult): PathResult {
  if (ownedRoutes.has(route)) return route;
  const copy = {
    ...route,
    waypoints: route.waypoints.map((point) => Object.freeze({ ...point })),
    ...(route.hops ? { hops: route.hops.map((hop) => Object.freeze({ ...hop })) } : {}),
  } as PathResult;
  Object.freeze(copy.waypoints);
  if (copy.hops) Object.freeze(copy.hops);
  Object.freeze(copy);
  ownedRoutes.add(copy);
  return copy;
}

export function publishCableRouteSnapshot(
  routes: Map<string, PathResult>,
  report: FinalValidationReport | undefined,
  generation: RouteGenerationStatus
): void {
  current = new Map([...routes].map(([id, route]) => [id, immutableRoute(route)]));
  currentValidation = report;
  currentGeneration = generation;
  if (!nodeDragActive) {
    syncSettledRouteLengths(current);
  }
  listeners.forEach((listener) => listener());
  validationListeners.forEach((listener) => listener());
  generationListeners.forEach((listener) => listener());
}

/**
 * Validiert Kandidat UND vorherigen Stand gegen die aktuelle Eingabe. Ein
 * ungültiger Kandidat ersetzt niemals einen gültigen Stand; veraltete
 * Generationen werden verworfen. Gibt `false` zurück, wenn die Eingabe
 * inzwischen überholt ist.
 */
export function completeCableRouteGeneration(
  nodes: RoutableNode[],
  edges: RouteEdgeRef[],
  status: RouteGenerationStatus,
  routes?: Map<string, PathResult>,
  error?: string,
  precomputedCandidateReport?: FinalValidationReport
): boolean {
  if (
    currentGeneration &&
    (currentGeneration.hash !== status.hash ||
      currentGeneration.generation !== status.generation ||
      currentGeneration.revision !== status.revision)
  )
    return false;
  // Gelöschte Kanten verschwinden auch dann, wenn ein früherer Stand erhalten bleibt.
  const ids = new Set(edges.map((edge) => edge.id));
  const previous = new Map([...current].filter(([id]) => ids.has(id)));
  const candidateReport = routes
    ? (precomputedCandidateReport ?? computeCableRouteFinalValidation(nodes, edges, routes))
    : undefined;
  const choice = selectRoutingPublication({
    candidate: routes,
    candidateReport,
    previous,
    previousReport: () => computeCableRouteFinalValidation(nodes, edges, previous),
    hasPrevious: previous.size > 0,
    error,
  });
  publishCableRouteSnapshot(choice.routes, choice.report, {
    ...status,
    state:
      choice.state === 'valid' && status.optimization
        ? status.optimization.budgetExhausted
          ? 'partial'
          : 'optimized'
        : choice.state,
    geometryHash: choice.routes === routes ? status.hash : currentGeneration?.geometryHash,
    reason:
      choice.reason ??
      (status.optimization
        ? `${status.optimization.accepted} Verbesserungen in ${status.optimization.attempted} Versuchen. ${status.optimization.budgetExhausted ? 'Arbeitsbudget erreicht; kein Optimalitätsnachweis.' : 'Kandidaten geprüft; kein Optimalitätsnachweis.'}`
        : undefined),
  });
  return true;
}

let optimizeCurrentPlan: (() => void) | undefined;
/** Explizite Nutzeraktion; verändert weder Knoten, elektrische Felder noch Kantenabsicht. */
export const requestCableRouteOptimization = (): void => {
  optimizeCurrentPlan?.();
};

export type CableRouteSignatureState = {
  routing: string;
  diagnosticGeometry: string;
};

type CableRouteSignatureNode = GeometryNode &
  PresentationAwareNode & {
    id: string;
  };

export type CableRouteSignatureSelectorState = {
  nodeLookup: ReadonlyMap<string, CableRouteSignatureNode>;
  edges: readonly EdgeTopologySignatureInput[];
};

type CachedNodeEntry = {
  node: CableRouteSignatureNode;
  positionAbsolute: unknown;
  handleBounds: unknown;
  measured: unknown;
};

/**
 * Erzeugt einen pro `CableRouteSync`-Instanz memoisierten Zustand-Selektor.
 *
 * React Flow v12 mutiert `nodeLookup` (Map) und `node.internals.positionAbsolute`
 * in-place, während Pan/Zoom-Updates den Store bei 60 Hz mit unveränderten
 * Graph-Referenzen feuern. Der Guard prüft deshalb `edges`, `nodeLookup.size`,
 * `routingDebugEnabled()` und pro Eintrag die Referenzen von `node`,
 * `node.internals?.positionAbsolute`, `node.internals?.handleBounds` und
 * `node.measured`. Bei unverändertem Graphen entfällt jede Serialisierung.
 */
export function createCableRouteSignatureSelector(): (
  state: CableRouteSignatureSelectorState
) => CableRouteSignatureState {
  let cachedDebugEnabled = false;
  let cachedEdges: readonly EdgeTopologySignatureInput[] | undefined;
  let cachedEntries: CachedNodeEntry[] = [];
  let cachedResult: CableRouteSignatureState | undefined;

  return (state: CableRouteSignatureSelectorState): CableRouteSignatureState => {
    const debugEnabled = routingDebugEnabled();
    if (
      cachedResult !== undefined &&
      cachedDebugEnabled === debugEnabled &&
      cachedEdges === state.edges &&
      cachedEntries.length === state.nodeLookup.size
    ) {
      let allMatch = true;
      let index = 0;
      for (const node of state.nodeLookup.values()) {
        const entry = cachedEntries[index];
        if (
          entry === undefined ||
          entry.node !== node ||
          entry.positionAbsolute !== node.internals?.positionAbsolute ||
          entry.handleBounds !== node.internals?.handleBounds ||
          entry.measured !== node.measured
        ) {
          allMatch = false;
          break;
        }
        index += 1;
      }
      if (allMatch) return cachedResult;
    }

    const nextEntries: CachedNodeEntry[] = [];
    for (const node of state.nodeLookup.values()) {
      nextEntries.push({
        node,
        positionAbsolute: node.internals?.positionAbsolute,
        handleBounds: node.internals?.handleBounds,
        measured: node.measured,
      });
    }

    const { routable } = collectRoutableNodes(state.nodeLookup.values());
    const nextResult: CableRouteSignatureState = {
      routing: `${nodeLayoutSignature(routable)}#${edgeTopologySignature(state.edges)}`,
      diagnosticGeometry: debugEnabled
        ? routingDebugGeometrySignature(state.nodeLookup.values() as Iterable<RoutingDebugNode>)
        : '',
    };

    cachedDebugEnabled = debugEnabled;
    cachedEdges = state.edges;
    cachedEntries = nextEntries;
    cachedResult = nextResult;
    return nextResult;
  };
}

export function CableRouteSync() {
  const store = useStoreApi();
  const selectSignatureState = useMemo(() => createCableRouteSignatureSelector(), []);
  const isNodeDragActive = useStore(selectIsNodeDragActive);
  // v12: `nodeLookup` enthält gemessene Maße, absolute Position und Handles.
  // Nur routbare Bauteile bilden die Route-Signatur; separat halten wir die
  // Presentation-Signatur, aber nur mit aktivierter Diagnose.
  const signatureState = useStore(
    selectSignatureState,
    (before, after) =>
      before.routing === after.routing &&
      (!routingDebugEnabled() || before.diagnosticGeometry === after.diagnosticGeometry)
  );

  useLayoutEffect(() => {
    setCableRouteDragActive(isNodeDragActive);
    return () => {
      setCableRouteDragActive(false);
    };
  }, [isNodeDragActive]);

  const previousSignatureRef = useRef<string | undefined>(undefined);
  const previousTraceSnapshotRef = useRef<RoutingTraceSnapshot | undefined>(undefined);
  const recentSignatureHashesRef = useRef<string[]>([]);
  const pendingTriggersRef = useRef<RoutingTraceTriggerReference[]>([]);

  // Diagnostic observation is intentionally separate from route scheduling:
  // a measured/changed presentation-only node gets a trace record but can
  // never cancel a pending route or schedule a new one.
  useLayoutEffect(() => {
    const routingSignature = signatureState.routing;
    const routingChanged = previousSignatureRef.current !== routingSignature;

    if (routingDebugEnabled()) {
      const state = store.getState();
      const all: RoutableNode[] = [...state.nodeLookup.values()];
      const edgeRefs = state.edges as RouteEdgeRef[];
      const snapshot = createRoutingTraceSnapshot(all, edgeRefs, routingSignature);
      const change = describeRoutingStateChange(previousTraceSnapshotRef.current, snapshot);
      if (
        previousTraceSnapshotRef.current === undefined ||
        change.changedNodes.length > 0 ||
        change.changedEdges.length > 0
      ) {
        const cycle = routingChanged
          ? detectAlternatingRoutingCycle(recentSignatureHashesRef.current, snapshot.routingSignatureHash)
          : undefined;
        const trigger = logRoutingInputChange(snapshot, change, cycle);
        if (routingChanged) {
          pendingTriggersRef.current.push(trigger);
          recentSignatureHashesRef.current = [
            ...recentSignatureHashesRef.current,
            snapshot.routingSignatureHash,
          ].slice(-6);
        }
        previousTraceSnapshotRef.current = snapshot;
      }
    }

    previousSignatureRef.current = routingSignature;
  }, [signatureState.routing, signatureState.diagnosticGeometry, store]);

  // R-9: Routing input changes use the existing leading + trailing throttle.
  // Presentation-only state never reaches the scheduling effect.
  const runnerRef = useRef<ReturnType<typeof createThrottledRunner> | null>(null);
  const generationRef = useRef(createRouteGenerationTracker());
  useLayoutEffect(() => {
    const tracker = generationRef.current;
    const runner = createThrottledRunner(() => {
      const startedAt = Date.now();
      const state = store.getState();
      // InternalNodes tragen die vom Router konsumierten Maße und Handle-Bounds.
      const all: RoutableNode[] = [...state.nodeLookup.values()];
      const { routable: nodes } = collectRoutableNodes(all);
      const edgeRefs = state.edges as RouteEdgeRef[];
      const nodeSignature = nodeLayoutSignature(nodes);
      const edgeSignature = edgeTopologySignature(edgeRefs);
      const routingSignature = `${nodeSignature}#${edgeSignature}`;

      // V2-ROUTE-001: Jeder Lauf meldet sich an. Wiederholt dieselbe Eingabe
      // die Schranke, wird NICHT erneut geroutet — die bestehenden Routen
      // bleiben stehen und der Zustand wird als „nicht konvergiert"
      // veröffentlicht. Kein Timer, keine wachsende Toleranz: ein Zähler.
      const status = tracker.begin(routingInputHash(nodeSignature, edgeSignature));
      publishCableRouteGeneration(status);
      if (!status.allowed) return;

      const routes = routeAllCables(nodes, edgeRefs);

      // AUDIT F-07: Die Validierung prüft genau die Routen, die die UI zeichnet.
      const report = computeCableRouteFinalValidation(nodes, edgeRefs, routes);
      setCableRouteDragActive(selectIsNodeDragActive(state));
      publishCableRoutes(routes);
      publishCableRouteFinalValidation(report);

      // ── DIAGNOSTIC: State E (finaler Zustand nach Hopping/Label/Validation) ──
      recordFinalState(
        nodes,
        edgeRefs,
        Array.from(routes.entries()).map(([edgeId, route]) => ({
          edgeId,
          source: edgeRefs.find((e) => e.id === edgeId)?.source ?? '',
          target: edgeRefs.find((e) => e.id === edgeId)?.target ?? '',
          waypoints: route.waypoints,
          usedSearch: route.usedSearch,
          fallbackHitsObstacles: route.fallbackHitsObstacles,
          tightMarginUsed: route.tightMarginUsed,
          length: route.length,
          bends: route.bends,
          crossings: route.crossings,
          hops: route.hops ?? [],
          locked: route.locked,
        }))
      );

      if (routingDebugEnabled()) {
        const snapshot = createRoutingTraceSnapshot(all, edgeRefs, routingSignature);
        logRoutingResult(snapshot, routes, report, pendingTriggersRef.current, Date.now() - startedAt);
        pendingTriggersRef.current = [];
      }
    }, ROUTE_THROTTLE_MS);
    runnerRef.current = runner;
    return () => {
      runner.cancel();
      runnerRef.current = null;
    };
  }, [store]);

  useLayoutEffect(() => {
    const runner = runnerRef.current;
    if (runner) runner.schedule();
    return () => runner?.cancel();
  }, [signatureState.routing]);

  // Optimierung ist eine explizite Nutzeraktion: sie startet immer von der
  // kanonischen Erstroutung und veröffentlicht nur einen validierten Stand.
  useLayoutEffect(() => {
    const tracker = generationRef.current;
    const optimize = () => {
      runnerRef.current?.cancel();
      const state = store.getState();
      const all: RoutableNode[] = [...state.nodeLookup.values()];
      const { routable: nodes } = collectRoutableNodes(all);
      const edgeRefs = state.edges as RouteEdgeRef[];
      if (edgeRefs.length === 0) return;
      const hash = routingInputHash(nodeLayoutSignature(nodes), edgeTopologySignature(edgeRefs));
      const generationBefore = currentGeneration;
      const status = tracker.begin(hash);
      publishCableRouteGeneration({
        ...status,
        state: 'routing',
        geometryHash: generationBefore?.geometryHash,
      });
      if (!status.allowed) return;
      try {
        const published = new Map(current);
        const { routes, summary } = optimizeCableRoutes(nodes, edgeRefs);
        const obstacles = [...nodeObstacleMap(nodes)].map(([id, rect]) => ({ id, ...rect }));
        const asRouted = (candidate: Map<string, PathResult>) =>
          edgeRefs.flatMap((edge) => {
            const route = candidate.get(edge.id);
            return route
              ? [{ id: edge.id, source: edge.source, target: edge.target, waypoints: route.waypoints }]
              : [];
          });
        const candidateReport = computeCableRouteFinalValidation(nodes, edgeRefs, routes);
        const candidateQuality = measureRoutingQuality(asRouted(routes), obstacles, candidateReport);
        const publishedQuality =
          published.size > 0
            ? measureRoutingQuality(
                asRouted(published),
                obstacles,
                computeCableRouteFinalValidation(nodes, edgeRefs, published)
              )
            : null;
        const lengthGrows = edgeRefs.some((edge) => {
          const stored = edge.data as { length?: unknown } | null | undefined;
          if (typeof stored?.length === 'number' && Number.isFinite(stored.length)) return false;
          const before = published.get(edge.id);
          const after = routes.get(edge.id);
          if (!before || !after) return false;
          return pathLength(after.waypoints) > pathLength(before.waypoints) + 0.5;
        });
        const decision = decideOptimizationPublish({
          published: publishedQuality,
          candidate: candidateQuality,
          lengthGrows,
        });
        const feedback =
          decision === 'improved'
            ? 'Kabelführung verbessert.'
            : decision === 'rejected'
              ? 'Nicht übernommen: die neue Führung würde den Plan verschlechtern.'
              : 'Keine bessere Kabelführung. Der Plan bleibt unverändert.';
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('planner-action-feedback', { detail: { type: 'info', message: feedback } })
          );
        }
        if (decision !== 'improved') {
          // Der abgelehnte Kandidat darf den veröffentlichten Stand nicht
          // anfassen: ein erneutes Validieren derselben Wege hat kritische
          // Befunde neu in die Warnliste geschrieben, obwohl die Führung
          // unverändert bleiben sollte. Die Sperre für einen zweiten Lauf
          // bleibt: dieselbe Eingabe ist geprüft.
          const kept = generationBefore ?? {
            ...status,
            state: 'optimized' as const,
            geometryHash: status.hash,
          };
          const keptIsInvalid =
            currentValidation?.status === 'INVALID' || generationBefore?.state === 'invalid';
          publishCableRouteGeneration({
            ...kept,
            // Nur ein tatsächlich gültiger Vorstand darf „retained“ („vorheriger
            // gültiger Stand“) heißen. War der gehaltene Plan bereits ungültig,
            // bleibt `state: 'invalid'`, damit `routingStatusView` (Berichtsteil
            // „Kabeltrassen“ im Prüf-Einstieg) weiterhin ehrlich die offenen
            // Regelverletzungen nennt.
            state: keptIsInvalid ? 'invalid' : generationBefore ? 'retained' : 'optimized',
            reason: feedback,
            optimization: {
              attempted: summary.attempted,
              accepted: summary.accepted,
              budgetExhausted: summary.budgetExhausted,
            },
          });
          return;
        }
        completeCableRouteGeneration(
          nodes,
          edgeRefs,
          {
            ...status,
            optimization: {
              attempted: summary.attempted,
              accepted: summary.accepted,
              budgetExhausted: summary.budgetExhausted,
            },
          },
          routes,
          undefined,
          candidateReport
        );
      } catch (error) {
        completeCableRouteGeneration(
          nodes,
          edgeRefs,
          status,
          undefined,
          error instanceof Error ? error.message : String(error)
        );
      }
    };
    optimizeCurrentPlan = optimize;
    return () => {
      if (optimizeCurrentPlan === optimize) optimizeCurrentPlan = undefined;
    };
  }, [store]);

  return null;
}
