import { addEdge, applyNodeChanges, applyEdgeChanges } from '@xyflow/react';
import type { Node, Edge } from '@xyflow/react';
import { getLayoutedElements, getNodeLayoutSize } from '../../components/planner/utils/layout';
import { collidingNodeIds, findNearestFreePosition } from '../../components/planner/utils/collision';
import { PLANNER_SNAP_GRID } from '../../components/planner/grid';
import { isPresentationOnlyNode } from '../../components/edges/utils/routableNodes';
import { normalizeLockedWaypoints } from '../../components/edges/utils/segmentDrag';
import {
  computeAlignedPositions,
  computeDistributedPositions,
  type AlignMode,
  type AlignRect,
  type DistributeMode,
  type SnappedPosition,
} from '../../lib/planner/alignDistribute';
import { normalizeLegacyChargerEdges, stripNodeMeasurement } from './persistence';
import { selectPlannerCapabilities } from '../plannerCapabilities';
import { applyAdvancedLayout } from '../../lib/planner/routingV2Adapter'; // ELK/Dagre-Layout
import {
  clearStarterAutoLayoutAnchor,
  isStarterPlan,
  stampStarterAutoLayoutAnchor,
  TEMPLATES_DICT,
} from '../../components/planner/templates';
import { nodesWithUniqueDesignators } from '../../components/nodes/designatorModel';
import { getEdgeDomain } from '../../lib/electrical';
import { isFuseType } from '../../lib/shortCircuit';
import { evaluateConnection as evaluateConnectionRule } from '../../lib/connectionRules'; // ARCH-002
import { allowedPoleForNode, busbarRoleOf, handlePolarity } from '../../lib/domain/connectionPolicy';
import { isEdgeDataFieldValid } from '../../lib/edgeSchema';
import {
  isNodeDataFieldValid,
  sanitizeNodeDataBySchema,
  stripInstanceScopedNodeData,
} from '../../lib/nodeSchema';
import { newEntityId } from '../../lib/id';
import type { NodeDataPatch } from '../../components/nodes/types';
import { getSystemVoltage } from '../../lib/vde-standards';
import { DEFAULT_SOLAR_REGION_ID, isSolarMonth, isSolarRegionId } from '../../lib/solarIrradiance';
import { performAutoWiring, relevantCumulativeDrop } from '../../lib/autoWire';
import { pruneConduitNodes } from '../../lib/conduitAssignments';
import { recordInitialState, recordPostAutoWireState } from '../../lib/routing/diagnostic/hooks';
import { createPlannerError } from '../../lib/planner/plannerError';
import {
  effectiveSolarHandoff,
  findUndersizedMpptControllers,
  isHeaterConsumerNode,
} from '../../lib/sizingHandoff';
import { MAX_STANDARD_CROSS_SECTION_MM2 } from '../../lib/cableSizing';
import {
  batteryHandoffCapacityWh,
  buildSizingHandoffPresetResetPatch,
  hasPrimarySizingChanged,
  listEligibleDcCableEdges,
  resolveEdgeFuseUpdate,
  resolveSizingHandoffForSchematic,
  resolveSolarHandoffTarget,
  type PrimarySizingValues,
} from '../../lib/sizingHandoffPlanner';
import { resolveHardwarePreset } from '../../components/registry/hardwarePresets';
import { vehicleTemplates } from '../../lib/vehicleTemplates';
import {
  CABLE_EDGE_TYPE,
  normalizeCableEdgeType,
  type CableEdgeData,
  type CableWaypoint,
} from '../../lib/domain/cableEdgeData';
import { getMemoizedSingleLineProjection } from '../../lib/domain/singleLineProjection';
import type { AutoFixEdgePatch } from '../../lib/verify/autoFixPlan';
import { getPlacementDefaults } from '../../lib/domain/componentDefaults';
import { DEFAULT_CONVERTER_EFFICIENCY_PERCENT } from '../../lib/domain/converterEfficiency';
import { isRouteLocked } from '../../lib/electricalGraph/intent';
import { currentUserViewportGeneration, requestAutoFit } from '../../lib/planner/viewportIntent';
import {
  getDerivedSystemState,
  getNodeMap,
  affectsStructure,
  graphSnapshot,
  sameElements,
  withHistory,
  withHistoryIfChanged,
  resetHistoryCoalescing,
  pathDropCache,
  plannerGraphSignature,
  captureLayoutBaseline,
  isLayoutBaselineCurrent,
  HISTORY_LIMIT,
} from './graphInternals';
import type { PlannerSlice, LayoutV2Outcome, PlannerState, PlannerFlowNode } from './types';

/**
 * AUDIT ROUTE-003 / ADR 0018: Letzte Anfrage gewinnt (P-6-Vertrag des
 * ELK-Runners, eine Ebene höher). Jede neue ELK-Layout-Anfrage nummeriert
 * sich hoch; ein veralteter Lauf schreibt nie in den Store und löscht
 * `isLayoutPending` nie vorzeitig — auch dann nicht, wenn er über den
 * Dagre-Fallback spät zurückkehrt.
 */
let layoutV2Seq = 0;

/**
 * Graph-Slice: Knoten, Kanten (Strom + Wasser), Selektions-Mutationen,
 * Auto-Wire, Layout, Stückgut-Aktionen und die Undo-History.
 *
 * History, Spannungsfall-Cache und Node-Maps gehören hierher, weil jede
 * dieser Operationen die vier Graph-Arrays atomar verändert: ein Undo-Snapshot
 * muss alle vier treffen, sonst entsteht ein gemischter Zustand (Pfade aus
 * Vergangenheit, Knoten aus Zukunft).
 */
export type GraphSlice = Pick<
  PlannerState,
  | 'nodes'
  | 'edges'
  | 'electricalRevision'
  | 'contentRevision'
  | 'saveRevision'
  | 'setNodes'
  | 'setEdges'
  | 'waterNodes'
  | 'waterEdges'
  | 'setWaterNodes'
  | 'setWaterEdges'
  | 'importProject'
  | 'historyPast'
  | 'historyFuture'
  | 'canUndo'
  | 'canRedo'
  | 'onNodesChange'
  | 'onEdgesChange'
  | 'onWaterNodesChange'
  | 'onWaterEdgesChange'
  | 'onSelectionChange'
  | 'focusElement'
  | 'deleteSelected'
  | 'clipboardNodes'
  | 'clipboardDomain'
  | 'duplicateSelected'
  | 'copySelected'
  | 'pasteClipboard'
  | 'alignSelectedNodes'
  | 'distributeSelectedNodes'
  | 'updateNodeData'
  | 'handleChangeLength'
  | 'handleChangeCrossSection'
  | 'handleChangeFuseSize'
  | 'handleChangeFuseOffset'
  | 'applyAutoFixPlan'
  | 'handleChangeFuseType'
  | 'handleChangeCableConditions'
  | 'handleChangeFuseI2'
  | 'setEdgeIntent'
  | 'captureLockedWaypoints'
  | 'setEdgeLockedWaypoints'
  | 'handleChangeAcProtection'
  | 'evaluateConnection'
  | 'isValidConnection'
  | 'onConnect'
  | 'reconnectEdge'
  | 'autoWireSystem'
  | 'previewAutoWire'
  | 'applyAutoWirePreview'
  | 'dismissAutoWirePreview'
  | 'autoWirePreview'
  | 'structureAutoWiring'
  | 'autoStructurePending'
  | 'templateStructurePending'
  | 'activeTemplateId'
  | 'onLayout'
  | 'applyTemplate'
  | 'applyCustomPlan'
  | 'onDrop'
  | 'onCustomDrop'
  | 'addNode'
  | 'applySizingHandoff'
  | 'undo'
  | 'redo'
  | 'clearPlan'
  | 'calculatePathVoltageDrop'
  | 'onLayoutV2'
>;

/**
 * Übernimmt die AKTUELLE Auswahl in ein Layout-Ergebnis (AP-1).
 *
 * Ein Lauf rechnet mit dem Stand seines Starts; die Auswahl ist aber keine
 * fachliche Größe und darf durch das Commit nicht auf einen alten Stand
 * zurückfallen. Verglichen wird pro Element-ID; Position, Daten und Kanten
 * stammen weiterhin aus dem Ergebnis.
 */
function carryCurrentSelection<T extends { id: string; selected?: boolean }>(
  result: readonly T[],
  current: readonly { id: string; selected?: boolean }[]
): T[] {
  const selectedById = new Map(current.map((item) => [item.id, item.selected]));
  return result.map((item) => {
    if (!selectedById.has(item.id)) return item;
    const selected = selectedById.get(item.id);
    if (selected === item.selected || (selected === undefined && item.selected === undefined)) return item;
    return { ...item, selected: selected ?? false };
  });
}

/**
 * Setzt die Auswahl-Marke nur dort neu, wo sie sich wirklich ändert.
 *
 * `items.map((item) => ({ ...item, selected: item.id === id }))` erzeugt für
 * **jedes** Element ein neues Objekt — auch für die, deren Marke schon stimmt.
 * React Flow kann identische Objekte wiederverwenden (`adoptUserNodes` /
 * `checkEquality`); eine Kopie kann eine Neuübernahme/Messung auslösen. Nur
 * eine geänderte, geroutete Geometrie ändert die Routing-Signatur. Deshalb:
 * gleiche Marke ⇒ dasselbe Objekt. Der Identitätsbefund beweist nicht die
 * Ursache der gemeldeten Browser-Oszillation.
 */
function withSelection<T extends { id: string; selected?: boolean }>(items: T[], id: string): T[] {
  let changed = false;
  const next = items.map((item) => {
    const shouldSelect = item.id === id;
    // Fehlendes `selected` zählt als „nicht markiert“ — sonst gälte
    // `undefined !== false` als Änderung und jedes Element bekäme ein neues
    // Objekt, obwohl sich nichts ändert.
    if ((item.selected ?? false) === shouldSelect) return item;
    changed = true;
    return { ...item, selected: shouldSelect };
  });
  // Auch das Array selbst bleibt dasselbe: React Flow vergleicht die Listen und
  // jeder neue Array-Prop-Wert kostet einen Durchlauf über alle Elemente.
  return changed ? next : items;
}

/**
 * Entfernt die Auswahl-Marke nur bei Elementen, die tatsächlich markiert sind,
 * damit unveränderte Objekte und Listen ihre Identität behalten (wie `withSelection`).
 */
function withoutSelection<T extends { selected?: boolean }>(items: T[]): T[] {
  let changed = false;
  const next = items.map((item) => {
    if (!(item.selected ?? false)) return item;
    changed = true;
    return { ...item, selected: false };
  });
  return changed ? next : items;
}

/**
 * Gibt die alte Liste zurück, wenn sich inhaltlich nichts geändert hat.
 * Wird ein Element geändert, dürfen die **unbeteiligten** Listen nicht
 * mitwandern — sonst verliert React Flow ihre Identität (Rule Q).
 */
function keepIfSame<T>(before: T[], after: T[]): T[] {
  return sameElements(before, after) ? before : after;
}

const CLONE_OFFSET_X = PLANNER_SNAP_GRID[0] * 2;
const CLONE_OFFSET_Y = PLANNER_SNAP_GRID[1] * 2;

function cloneNodeForClipboard(node: PlannerFlowNode): PlannerFlowNode {
  const stripped = stripNodeMeasurement(node);
  const clone: PlannerFlowNode = {
    ...stripped,
    position: { x: stripped.position.x, y: stripped.position.y },
    data: structuredClone(stripInstanceScopedNodeData(stripped.type, stripped.data ?? {})),
  };
  delete clone.selected;
  delete clone.dragging;
  delete clone.resizing;
  return clone;
}

function clearEdgeSelection<T extends { selected?: boolean }>(edges: T[]): T[] {
  let changed = false;
  const next = edges.map((edge) => {
    if (!edge.selected) return edge;
    changed = true;
    return { ...edge, selected: false };
  });
  return changed ? next : edges;
}

function commitClonedNodes(state: PlannerState, sources: readonly PlannerFlowNode[]): Partial<PlannerState> {
  const isWater = state.viewMode === 'water';
  const domainNodes = isWater ? state.waterNodes : state.nodes;
  const deselectedExisting = domainNodes.map((node) => (node.selected ? { ...node, selected: false } : node));
  const placedNodes: PlannerFlowNode[] = [...deselectedExisting];
  const createdIds = new Set<string>();

  for (const source of sources) {
    const prefix = source.type || 'node';
    const id = `${prefix}-${newEntityId()}`;
    const base = cloneNodeForClipboard(source);
    const candidate: PlannerFlowNode = {
      ...base,
      id,
      position: {
        x: source.position.x + CLONE_OFFSET_X,
        y: source.position.y + CLONE_OFFSET_Y,
      },
      selected: true,
    };
    const freePosition = findNearestFreePosition(candidate, placedNodes, PLANNER_SNAP_GRID);
    placedNodes.push({ ...candidate, position: freePosition });
    createdIds.add(id);
  }

  const normalized = nodesWithUniqueDesignators(placedNodes);
  const createdNodes = normalized.filter((node) => createdIds.has(node.id));

  if (isWater) {
    return withHistory(state, {
      waterNodes: normalized,
      waterEdges: clearEdgeSelection(state.waterEdges),
      selectedNodes: createdNodes,
      selectedEdges: [],
      contentRevision: (state.contentRevision ?? 0) + 1,
    });
  }
  return withHistory(state, {
    nodes: normalized,
    edges: clearEdgeSelection(state.edges),
    selectedNodes: createdNodes,
    selectedEdges: [],
    electricalRevision: state.electricalRevision + 1,
    contentRevision: (state.contentRevision ?? 0) + 1,
  });
}

/**
 * Hängt `electricalRevision + 1` (bei Elektrik-Änderung) und `contentRevision + 1`
 * (bei Elektrik- oder Wasser-Änderung) nur dann an ein Update an, wenn sich die
 * jeweiligen Arrays tatsächlich geändert haben (Element-Identität). Dadurch bleibt
 * `withHistoryIfChanged` (Rule Q) für No-ops unverändert ein echter No-op.
 */
function withElectricalRevisionIfChanged<T extends Partial<PlannerState>>(
  state: PlannerState,
  update: T
): T & { electricalRevision?: number; contentRevision?: number } {
  const nodesChanged = update.nodes !== undefined && !sameElements(state.nodes, update.nodes);
  const edgesChanged = update.edges !== undefined && !sameElements(state.edges, update.edges);
  const waterNodesChanged =
    update.waterNodes !== undefined && !sameElements(state.waterNodes, update.waterNodes);
  const waterEdgesChanged =
    update.waterEdges !== undefined && !sameElements(state.waterEdges, update.waterEdges);
  const electricalChanged = nodesChanged || edgesChanged;
  const contentChanged = electricalChanged || waterNodesChanged || waterEdgesChanged;
  if (!contentChanged) return update;
  return {
    ...update,
    ...(electricalChanged ? { electricalRevision: state.electricalRevision + 1 } : {}),
    contentRevision: (state.contentRevision ?? 0) + 1,
  };
}

type LockedMutation = 'move' | 'delete' | 'replace' | 'layout' | 'replace-plan';

function reportLockedMutation(
  actions: Pick<PlannerState, 'addPlannerError' | 'addLockedMutationError'>,
  edge: Edge<CableEdgeData>,
  action: LockedMutation,
  nodeId?: string
): void {
  const actionText: Record<LockedMutation, string> = {
    move: 'verschoben',
    delete: 'gelöscht',
    replace: 'verändert',
    layout: 'durch ein Layout verändert',
    'replace-plan': 'durch einen Planwechsel entfernt',
  };
  const error = createPlannerError({
    code: 'ROUTING_LOCKED_MUTATION',
    severity: 'warning',
    category: 'routing',
    nodeIds: nodeId ? [nodeId] : [],
    edgeIds: [edge.id],
    message: `Fixierte Leitung „${edge.id}" kann nicht ${actionText[action]} werden.`,
    explanation:
      'Die gespeicherte Trasse und ihre Endpunkte bleiben unverändert, bis die Leitung ausdrücklich entsperrt wird.',
    suggestedFix:
      'Leitung im Inspector oder Kontextmenü entsperren und die gewünschte Änderung erneut ausführen.',
    details: { action, sourceId: edge.source, targetId: edge.target },
  });
  actions.addPlannerError(error);
  actions.addLockedMutationError(error);
}

const lockedElectricalEdges = (edges: readonly Edge<CableEdgeData>[]) => edges.filter(isRouteLocked);

function isElectricSingleLineView(state: Pick<PlannerState, 'viewMode' | 'planView'>): boolean {
  return state.viewMode === 'electric' && state.planView === 'single-line';
}

function resolveSingleLineBundleIds(
  state: Pick<PlannerState, 'viewMode' | 'planView' | 'nodes' | 'edges' | 'electricalRevision'>,
  edgeId: string
): readonly string[] {
  if (state.viewMode !== 'electric' || state.planView !== 'single-line') {
    return [edgeId];
  }
  const projection = getMemoizedSingleLineProjection(state.nodes, state.edges, state.electricalRevision);
  const primaryId = projection.edgeIdToPrimaryId.get(edgeId) ?? edgeId;
  return projection.primaryIdToBundledIds.get(primaryId) ?? [edgeId];
}

function expandSingleLineEdgeIds(
  state: Pick<PlannerState, 'viewMode' | 'planView' | 'nodes' | 'edges' | 'electricalRevision'>,
  edgeIds: Iterable<string>
): Set<string> {
  const requested = new Set(edgeIds);
  if (requested.size === 0 || state.viewMode !== 'electric' || state.planView !== 'single-line') {
    return requested;
  }
  const projection = getMemoizedSingleLineProjection(state.nodes, state.edges, state.electricalRevision);
  const expanded = new Set<string>();
  for (const id of requested) {
    const primaryId = projection.edgeIdToPrimaryId.get(id) ?? id;
    const bundled = projection.primaryIdToBundledIds.get(primaryId);
    if (bundled && bundled.length > 0) {
      for (const bundledId of bundled) {
        expanded.add(bundledId);
      }
    } else {
      expanded.add(id);
    }
  }
  return expanded;
}

function applyArrangedPositions(
  current: PlannerState,
  set: Parameters<PlannerSlice<GraphSlice>>[0],
  isWater: boolean,
  domainNodes: PlannerFlowNode[],
  targets: Map<string, SnappedPosition>
): void {
  if (targets.size === 0) return;

  const lockedByNode = new Map<string, Edge<CableEdgeData>[]>();
  if (!isWater) {
    for (const edge of lockedElectricalEdges(current.edges)) {
      for (const endpointId of [edge.source, edge.target]) {
        const list = lockedByNode.get(endpointId) ?? [];
        list.push(edge);
        lockedByNode.set(endpointId, list);
      }
    }
  }

  const blocked = new Map<string, { edge: Edge<CableEdgeData>; nodeId: string }>();
  const movedPositions = new Map<string, SnappedPosition>();

  for (const node of domainNodes) {
    const target = targets.get(node.id);
    if (!target) continue;
    if (target.x === node.position.x && target.y === node.position.y) continue;
    const protectingEdges = lockedByNode.get(node.id) ?? [];
    if (protectingEdges.length > 0) {
      for (const edge of protectingEdges) {
        blocked.set(edge.id, { edge, nodeId: node.id });
      }
      continue;
    }
    movedPositions.set(node.id, target);
  }

  for (const { edge, nodeId } of blocked.values()) {
    reportLockedMutation(current, edge, 'move', nodeId);
  }

  if (movedPositions.size === 0) return;

  set((state) => {
    const activeNodes = isWater ? state.waterNodes : state.nodes;
    const nextNodes = activeNodes.map((node) => {
      const nextPos = movedPositions.get(node.id);
      if (!nextPos) return node;
      return { ...node, position: nextPos };
    });
    const updatedById = new Map(nextNodes.map((node) => [node.id, node]));
    const nextSelectedNodes = state.selectedNodes.map((node) => updatedById.get(node.id) ?? node);
    return withHistory(
      state,
      isWater
        ? { waterNodes: nextNodes, selectedNodes: nextSelectedNodes }
        : { nodes: nextNodes, selectedNodes: nextSelectedNodes }
    );
  });
}

const isCableWaypoint = (point: unknown): point is CableWaypoint => {
  if (typeof point !== 'object' || point === null) return false;
  const candidate = point as { x?: unknown; y?: unknown };
  return (
    typeof candidate.x === 'number' &&
    Number.isFinite(candidate.x) &&
    typeof candidate.y === 'number' &&
    Number.isFinite(candidate.y)
  );
};

const validLockedWaypoints = (points: unknown): points is readonly CableWaypoint[] =>
  Array.isArray(points) && points.length >= 2 && points.every(isCableWaypoint);

function lockedEdgeMutations(
  currentNodes: readonly Node[],
  currentEdges: readonly Edge<CableEdgeData>[],
  nextNodes: readonly Node[],
  nextEdges: readonly Edge<CableEdgeData>[],
  allowExplicitUnlock = false
): Array<{ edge: Edge<CableEdgeData>; action: 'move' | 'delete' | 'replace'; nodeId?: string }> {
  const mutations: Array<{
    edge: Edge<CableEdgeData>;
    action: 'move' | 'delete' | 'replace';
    nodeId?: string;
  }> = [];
  for (const edge of lockedElectricalEdges(currentEdges)) {
    const nextEdge = nextEdges.find((candidate) => candidate.id === edge.id);
    if (!nextEdge) {
      mutations.push({ edge, action: 'delete' });
      continue;
    }
    const sameEndpoints =
      edge.source === nextEdge.source &&
      edge.target === nextEdge.target &&
      edge.sourceHandle === nextEdge.sourceHandle &&
      edge.targetHandle === nextEdge.targetHandle;
    const movedEndpoint = [edge.source, edge.target].find((id) => {
      const before = currentNodes.find((node) => node.id === id);
      const after = nextNodes.find((node) => node.id === id);
      return (
        !before || !after || before.position.x !== after.position.x || before.position.y !== after.position.y
      );
    });
    // Undo/Redo ist selbst eine explizite Nutzeraktion. Erlaubt ist hier nur
    // das reine Zurücknehmen/Wiederholen des Sperrstatus; Topologie und
    // Endpunktposition müssen dabei unverändert bleiben.
    if (allowExplicitUnlock && !isRouteLocked(nextEdge) && sameEndpoints && !movedEndpoint) continue;
    if (
      !isRouteLocked(nextEdge) ||
      !sameEndpoints ||
      JSON.stringify(edge.data?.lockedWaypoints ?? null) !==
        JSON.stringify(nextEdge.data?.lockedWaypoints ?? null)
    ) {
      mutations.push({ edge, action: 'replace' });
      continue;
    }
    if (movedEndpoint) mutations.push({ edge, action: 'move', nodeId: movedEndpoint });
  }
  return mutations;
}

/**
 * QA B-03: Ein Drop legt das Bauteil nicht blind auf andere Bauteile. Die
 * nächste freie Fläche in der aktiven Ansicht gewinnt (dieselbe Regel wie
 * der Klick-Pfad im Canvas).
 */
function freePositionFor(
  state: { viewMode: string; nodes: Node[]; waterNodes: Node[] },
  type: string,
  position: { x: number; y: number }
): { x: number; y: number } {
  const domainNodes = state.viewMode === 'water' ? state.waterNodes : state.nodes;
  const candidate = { id: 'new-component', type, data: {}, position };
  // Ein freier Drop bleibt, wo er fallen gelassen wurde; nur ein Treffer sucht neu.
  if (collidingNodeIds(candidate, domainNodes).length === 0) return position;
  return findNearestFreePosition(candidate, domainNodes);
}

export const createGraphSlice: PlannerSlice<GraphSlice> = (set, get) => ({
  nodes: [],
  edges: [],
  electricalRevision: 0,
  contentRevision: 0,
  saveRevision: 0,
  setNodes: (update) => {
    const current = get();
    const nodes = typeof update === 'function' ? update(current.nodes) : update;
    const locked = lockedElectricalEdges(current.edges);
    const changedLockedEndpoints = locked.flatMap((edge) => {
      const affected = [edge.source, edge.target].some((id) => {
        const before = current.nodes.find((node) => node.id === id);
        const after = nodes.find((node) => node.id === id);
        return (
          !before ||
          !after ||
          before.position.x !== after.position.x ||
          before.position.y !== after.position.y
        );
      });
      return affected ? [edge] : [];
    });
    if (changedLockedEndpoints.length > 0) {
      for (const edge of changedLockedEndpoints) {
        const deleted = [edge.source, edge.target].some((id) => !nodes.some((node) => node.id === id));
        reportLockedMutation(current, edge, deleted ? 'delete' : 'move');
      }
      return;
    }
    set((state) =>
      withHistory(state, {
        nodes,
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
      })
    );
  },
  setEdges: (update) => {
    const current = get();
    const edges = typeof update === 'function' ? update(current.edges) : update;
    const changedLocked = lockedElectricalEdges(current.edges).filter((before) => {
      const after = edges.find((edge) => edge.id === before.id);
      return (
        !after ||
        !isRouteLocked(after) ||
        before.source !== after.source ||
        before.target !== after.target ||
        before.sourceHandle !== after.sourceHandle ||
        before.targetHandle !== after.targetHandle ||
        JSON.stringify(before.data?.lockedWaypoints ?? null) !==
          JSON.stringify(after.data?.lockedWaypoints ?? null)
      );
    });
    if (changedLocked.length > 0) {
      for (const edge of changedLocked) reportLockedMutation(current, edge, 'replace');
      return;
    }
    set((state) => {
      const nextNodes = pruneConduitNodes(state.nodes, edges);
      return withHistory(state, {
        ...(nextNodes !== state.nodes ? { nodes: nextNodes } : {}),
        edges,
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
      });
    });
  },
  waterNodes: [],
  waterEdges: [],
  setWaterNodes: (update) =>
    set((state) =>
      withHistory(state, {
        waterNodes: typeof update === 'function' ? update(state.waterNodes) : update,
        contentRevision: (state.contentRevision ?? 0) + 1,
      })
    ),
  setWaterEdges: (update) =>
    set((state) =>
      withHistory(state, {
        waterEdges: typeof update === 'function' ? update(state.waterEdges) : update,
        contentRevision: (state.contentRevision ?? 0) + 1,
      })
    ),
  historyPast: [],
  historyFuture: [],
  canUndo: false,
  canRedo: false,
  clipboardNodes: [],
  clipboardDomain: null,
  autoWirePreview: null,
  autoStructurePending: false,
  templateStructurePending: false,
  activeTemplateId: null,
  onNodesChange: (changes) => {
    const current = get();
    if (current.readOnlyShare) {
      const readOnlyChanges = changes.filter(
        (change) => change.type === 'select' || change.type === 'dimensions'
      );
      if (readOnlyChanges.length === 0) return;
      set((state) => {
        const newNodes = applyNodeChanges(readOnlyChanges, state.nodes);
        if (sameElements(state.nodes, newNodes)) return state;
        return { nodes: newNodes };
      });
      return;
    }
    const locked = lockedElectricalEdges(current.edges);
    const lockedByNode = new Map<string, Edge<CableEdgeData>[]>();
    for (const edge of locked) {
      for (const id of [edge.source, edge.target]) {
        const existing = lockedByNode.get(id) ?? [];
        existing.push(edge);
        lockedByNode.set(id, existing);
      }
    }
    const blocked = new Map<
      string,
      { action: 'move' | 'delete'; edge: Edge<CableEdgeData>; nodeId: string }
    >();
    const safeChanges = changes.filter((change) => {
      if (change.type === 'add') return true;
      const nodeId = change.id;
      let action: 'move' | 'delete' | undefined;
      if (change.type === 'remove') action = 'delete';
      else if (change.type === 'position') {
        const before = current.nodes.find((node) => node.id === nodeId);
        if (
          change.position &&
          before &&
          (change.position.x !== before.position.x || change.position.y !== before.position.y)
        ) {
          action = 'move';
        }
      }
      const protectingEdges = action ? (lockedByNode.get(nodeId) ?? []) : [];
      if (protectingEdges.length === 0 || action === undefined) return true;
      for (const edge of protectingEdges) blocked.set(edge.id, { action, edge, nodeId });
      return false;
    });
    for (const { action, edge, nodeId } of blocked.values()) {
      reportLockedMutation(current, edge, action, nodeId);
    }
    if (safeChanges.length === 0) return;

    set((state) => {
      const newNodes = applyNodeChanges(safeChanges, state.nodes);
      // Kein Treffer ⇒ keine neue Array-Referenz (Begründung: `sameElements`
      // in graphInternals.ts). Betrifft real die Mess-Meldungen von React
      // Flow für Knoten, die nur dargestellt werden (Hauptstromkreis-Rahmen).
      if (!affectsStructure(safeChanges) && sameElements(state.nodes, newNodes)) return state;
      const deletedNodeIds = new Set<string>();
      for (const change of safeChanges) {
        if (change.type === 'remove') deletedNodeIds.add(change.id);
      }
      if (deletedNodeIds.size > 0) {
        const remaining = state.edges.filter(
          (e) => !deletedNodeIds.has(e.source) && !deletedNodeIds.has(e.target)
        );
        const normalizedNodes =
          newNodes.length !== state.nodes.length ? nodesWithUniqueDesignators(newNodes) : newNodes;
        const prunedNodes = pruneConduitNodes(normalizedNodes, remaining);
        return withHistory(state, {
          nodes: prunedNodes,
          edges: remaining,
          electricalRevision: state.electricalRevision + 1,
          contentRevision: (state.contentRevision ?? 0) + 1,
        });
      }
      const electricalChanged = safeChanges.some(
        (change) => change.type === 'add' || change.type === 'replace'
      );
      const revisionPatch = electricalChanged
        ? {
            electricalRevision: state.electricalRevision + 1,
            contentRevision: (state.contentRevision ?? 0) + 1,
            saveRevision: (state.saveRevision ?? 0) + 1,
          }
        : {};
      // Während des Ziehens nicht jeden Pixel als eigenen Undo-Schritt speichern.
      const shouldCheckpoint = safeChanges.some(
        (change) => change.type === 'remove' || (change.type === 'position' && !change.dragging)
      );
      return shouldCheckpoint
        ? withHistory(state, { nodes: newNodes, ...revisionPatch })
        : { nodes: newNodes, ...revisionPatch };
    });
  },
  onEdgesChange: (changes) => {
    const current = get();
    if (current.readOnlyShare) {
      const readOnlyChanges = changes.filter((change) => change.type === 'select');
      if (readOnlyChanges.length === 0) return;
      set((state) => {
        const nextEdges = applyEdgeChanges(readOnlyChanges, state.edges) as Edge<CableEdgeData>[];
        if (sameElements(state.edges, nextEdges)) return state;
        return { edges: nextEdges };
      });
      return;
    }
    const lockedById = new Map(lockedElectricalEdges(current.edges).map((edge) => [edge.id, edge]));
    const blocked = new Map<string, { edge: Edge<CableEdgeData>; action: 'delete' | 'replace' }>();
    const safeChanges: typeof changes = [];
    const seenRemoveIds = new Set<string>();
    for (const change of changes) {
      const id = change.type === 'add' ? change.item.id : 'id' in change ? change.id : undefined;
      if (!id || change.type === 'select') {
        safeChanges.push(change);
        continue;
      }
      if (change.type === 'remove') {
        const bundleIds = resolveSingleLineBundleIds(current, id);
        const lockedInBundle = bundleIds
          .map((bundledId) => lockedById.get(bundledId))
          .filter((edge): edge is Edge<CableEdgeData> => Boolean(edge));
        if (lockedInBundle.length > 0) {
          for (const locked of lockedInBundle) {
            blocked.set(locked.id, { edge: locked, action: 'delete' });
          }
          continue;
        }
        for (const bundledId of bundleIds) {
          if (seenRemoveIds.has(bundledId)) continue;
          seenRemoveIds.add(bundledId);
          safeChanges.push({ type: 'remove', id: bundledId });
        }
        continue;
      }
      const locked = lockedById.get(id);
      if (locked) {
        blocked.set(locked.id, {
          edge: locked,
          action: 'replace',
        });
        continue;
      }
      safeChanges.push(change);
    }
    for (const { edge, action } of blocked.values()) reportLockedMutation(current, edge, action);
    if (safeChanges.length === 0) return;

    set((state) => {
      const nextEdges = applyEdgeChanges(safeChanges, state.edges) as Edge<CableEdgeData>[];
      const structural = affectsStructure(safeChanges);
      if (!structural && sameElements(state.edges, nextEdges)) return state;
      const electricalChanged = safeChanges.some(
        (change) => change.type === 'add' || change.type === 'remove' || change.type === 'replace'
      );
      const nextNodes = safeChanges.some((change) => change.type === 'remove' || change.type === 'replace')
        ? pruneConduitNodes(state.nodes, nextEdges)
        : state.nodes;
      const nodesPatch = nextNodes !== state.nodes ? { nodes: nextNodes } : {};
      const revisionPatch = electricalChanged
        ? {
            electricalRevision: state.electricalRevision + 1,
            contentRevision: (state.contentRevision ?? 0) + 1,
            saveRevision: (state.saveRevision ?? 0) + 1,
          }
        : {};
      return structural
        ? withHistory(state, { ...nodesPatch, edges: nextEdges, ...revisionPatch })
        : { ...nodesPatch, edges: nextEdges, ...revisionPatch };
    });
  },
  onWaterNodesChange: (changes) =>
    set((state) => {
      if (state.readOnlyShare) {
        const readOnlyChanges = changes.filter(
          (change) => change.type === 'select' || change.type === 'dimensions'
        );
        if (readOnlyChanges.length === 0) return state;
        const newWaterNodes = applyNodeChanges(readOnlyChanges, state.waterNodes);
        if (sameElements(state.waterNodes, newWaterNodes)) return state;
        return { waterNodes: newWaterNodes };
      }
      const newWaterNodes = applyNodeChanges(changes, state.waterNodes);
      if (!affectsStructure(changes) && sameElements(state.waterNodes, newWaterNodes)) return state;
      const deletedNodeIds = new Set<string>();
      for (const change of changes) {
        if (change.type === 'remove') deletedNodeIds.add(change.id);
      }
      if (deletedNodeIds.size > 0) {
        return withHistory(state, {
          waterNodes: newWaterNodes,
          waterEdges: state.waterEdges.filter(
            (e) => !deletedNodeIds.has(e.source) && !deletedNodeIds.has(e.target)
          ),
          contentRevision: (state.contentRevision ?? 0) + 1,
        });
      }
      const waterContentChanged = changes.some(
        (change) => change.type === 'add' || change.type === 'replace'
      );
      const revisionPatch = waterContentChanged
        ? {
            contentRevision: (state.contentRevision ?? 0) + 1,
            saveRevision: (state.saveRevision ?? 0) + 1,
          }
        : {};
      const shouldCheckpoint = changes.some(
        (change) => change.type === 'remove' || (change.type === 'position' && !change.dragging)
      );
      return shouldCheckpoint
        ? withHistory(state, { waterNodes: newWaterNodes, ...revisionPatch })
        : { waterNodes: newWaterNodes, ...revisionPatch };
    }),
  onWaterEdgesChange: (changes) =>
    set((state) => {
      if (state.readOnlyShare) {
        const readOnlyChanges = changes.filter((change) => change.type === 'select');
        if (readOnlyChanges.length === 0) return state;
        const nextEdges = applyEdgeChanges(readOnlyChanges, state.waterEdges);
        if (sameElements(state.waterEdges, nextEdges)) return state;
        return { waterEdges: nextEdges };
      }
      const nextEdges = applyEdgeChanges(changes, state.waterEdges);
      if (!affectsStructure(changes) && sameElements(state.waterEdges, nextEdges)) return state;
      const waterEdgeChanged = changes.some(
        (change) => change.type === 'add' || change.type === 'remove' || change.type === 'replace'
      );
      const revisionPatch = waterEdgeChanged
        ? {
            contentRevision: (state.contentRevision ?? 0) + 1,
            saveRevision: (state.saveRevision ?? 0) + 1,
          }
        : {};
      return changes.some((change) => change.type === 'remove')
        ? withHistory(state, { waterEdges: nextEdges, ...revisionPatch })
        : { waterEdges: nextEdges, ...revisionPatch };
    }),
  onSelectionChange: (params) =>
    set((state) => {
      // Beim Wechsel der Domäne meldet React Flow für die neu eingeblendete
      // (noch leere) Zeichenfläche eine leere Auswahl. Die Auswahl der gerade
      // ausgeblendeten Domäne bleibt dabei erhalten; eine echte neue Auswahl
      // ersetzt sie, ein Pane-Tipp hebt sie anschließend explizit auf.
      if (params.nodes.length > 0 || params.edges.length > 0) {
        return { selectedNodes: params.nodes, selectedEdges: params.edges };
      }
      const inactiveNodes =
        state.viewMode === 'water'
          ? state.selectedNodes.filter((selected) => state.nodes.some((node) => node.id === selected.id))
          : state.selectedNodes.filter((selected) =>
              state.waterNodes.some((node) => node.id === selected.id)
            );
      const inactiveEdges =
        state.viewMode === 'water'
          ? state.selectedEdges.filter((selected) => state.edges.some((edge) => edge.id === selected.id))
          : state.selectedEdges.filter((selected) =>
              state.waterEdges.some((edge) => edge.id === selected.id)
            );
      return { selectedNodes: inactiveNodes, selectedEdges: inactiveEdges };
    }),

  // Fokussiert eine betroffene Komponente/Leitung ("Beheben" aus der Warn-Zentrale):
  // markiert sie als ausgewählt (ReactFlow-Highlight + Inspector) und passt die Ansicht ein.
  focusElement: (id, elementType) => {
    let revealedFromSingleLine = false;
    set((state) => {
      let nextPlanView =
        state.viewMode === 'electric' && state.planView === 'circuits' ? 'detail' : state.planView;

      if (isElectricSingleLineView(state)) {
        const projection = getMemoizedSingleLineProjection(
          state.nodes,
          state.edges,
          state.electricalRevision
        );
        if (elementType === 'node') {
          if (projection.hiddenNodeIds.has(id)) {
            nextPlanView = 'detail';
            revealedFromSingleLine = true;
          }
        } else {
          const primaryId = projection.edgeIdToPrimaryId.get(id) ?? id;
          const primaryEdge = state.edges.find((edge) => edge.id === primaryId);
          const hasHiddenProjectedEndpoint =
            primaryEdge !== undefined &&
            (projection.hiddenNodeIds.has(primaryEdge.source) ||
              projection.hiddenNodeIds.has(primaryEdge.target));
          const isCanonicalElectricEdgeWithoutPrimary =
            primaryEdge === undefined && state.edges.some((edge) => edge.id === id);
          if (hasHiddenProjectedEndpoint || isCanonicalElectricEdgeWithoutPrimary) {
            nextPlanView = 'detail';
            revealedFromSingleLine = true;
          }
        }
      }

      const planViewChanged = state.planView !== nextPlanView;
      const planViewPatch = planViewChanged
        ? {
            planView: nextPlanView,
            ...(revealedFromSingleLine && nextPlanView !== 'circuits'
              ? { lastCanvasView: nextPlanView }
              : {}),
          }
        : {};

      if (elementType === 'edge') {
        const edges = withSelection(state.edges, id);
        const waterEdges = withSelection(state.waterEdges, id);
        const nodes = state.nodes.map((n) => (n.selected ? { ...n, selected: false } : n));
        const target = edges.find((e) => e.id === id) || waterEdges.find((e) => e.id === id) || null;
        const selectedEdges = target ? [target] : [];
        const selectedNodes = state.selectedNodes.length === 0 ? state.selectedNodes : [];
        // Ist schon alles so, wie es sein soll (z. B. wiederholtes „Beheben“
        // an derselben Leitung), bleibt der Zustand unberührt.
        if (
          !planViewChanged &&
          sameElements(state.edges, edges) &&
          sameElements(state.waterEdges, waterEdges) &&
          sameElements(state.nodes, nodes) &&
          sameElements(state.selectedEdges, selectedEdges) &&
          selectedNodes === state.selectedNodes
        ) {
          return state;
        }
        return {
          ...planViewPatch,
          edges: keepIfSame(state.edges, edges),
          waterEdges: keepIfSame(state.waterEdges, waterEdges),
          nodes: keepIfSame(state.nodes, nodes),
          selectedEdges: keepIfSame(state.selectedEdges, selectedEdges),
          selectedNodes,
        };
      }
      const nodes = withSelection(state.nodes, id);
      const waterNodes = withSelection(state.waterNodes, id);
      const edges = state.edges.map((e) => (e.selected ? { ...e, selected: false } : e));
      const target = nodes.find((n) => n.id === id) || waterNodes.find((n) => n.id === id) || null;
      const selectedNodes = target ? [target] : [];
      const selectedEdges = state.selectedEdges.length === 0 ? state.selectedEdges : [];
      if (
        !planViewChanged &&
        sameElements(state.nodes, nodes) &&
        sameElements(state.waterNodes, waterNodes) &&
        sameElements(state.edges, edges) &&
        sameElements(state.selectedNodes, selectedNodes) &&
        selectedEdges === state.selectedEdges
      ) {
        return state;
      }
      return {
        ...planViewPatch,
        nodes: keepIfSame(state.nodes, nodes),
        waterNodes: keepIfSame(state.waterNodes, waterNodes),
        edges: keepIfSame(state.edges, edges),
        selectedNodes,
        selectedEdges,
      };
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('planner-focus-element', { detail: { id, elementType } }));
      if (revealedFromSingleLine) {
        const message =
          elementType === 'edge'
            ? 'In den Detailplan gewechselt, um die ausgeblendete Leitung anzuzeigen.'
            : 'In den Detailplan gewechselt, um das ausgeblendete Bauteil anzuzeigen.';
        window.dispatchEvent(
          new CustomEvent('planner-action-feedback', { detail: { type: 'info', message } })
        );
      }
    }
  },
  deleteSelected: () => {
    const current = get();
    if (!selectPlannerCapabilities(current).canEditGraphElements) return;
    // Nichts markiert ⇒ nichts zu löschen (Rule Q): vorher entstand ein
    // Undo-Schritt ohne Wirkung und ein neuer Zustand ohne Änderung.
    if (current.selectedNodes.length === 0 && current.selectedEdges.length === 0) return;
    const requestedNodeIds = new Set(current.selectedNodes.map((node) => node.id));
    const requestedEdgeIds = new Set(current.selectedEdges.map((edge) => edge.id));
    const locked = lockedElectricalEdges(current.edges);
    const lockedById = new Map(locked.map((edge) => [edge.id, edge]));
    const protectedNodeIds = new Set<string>();
    const protectedEdgeIds = new Set<string>();
    const expandedEdgeIds = new Set<string>();
    const reportedLockedEdgeIds = new Set<string>();

    for (const edge of locked) {
      const requestedEndpoints = [edge.source, edge.target].filter((id) => requestedNodeIds.has(id));
      for (const requestedEndpoint of requestedEndpoints) {
        protectedNodeIds.add(requestedEndpoint);
        reportLockedMutation(current, edge, 'delete', requestedEndpoint);
      }
    }

    for (const edgeId of requestedEdgeIds) {
      const bundleIds = resolveSingleLineBundleIds(current, edgeId);
      const lockedInBundle = bundleIds
        .map((bundledId) => lockedById.get(bundledId))
        .filter((edge): edge is Edge<CableEdgeData> => Boolean(edge));
      if (lockedInBundle.length > 0) {
        for (const bundledId of bundleIds) {
          protectedEdgeIds.add(bundledId);
        }
        for (const lockedEdge of lockedInBundle) {
          if (reportedLockedEdgeIds.has(lockedEdge.id)) continue;
          reportedLockedEdgeIds.add(lockedEdge.id);
          reportLockedMutation(current, lockedEdge, 'delete');
        }
        continue;
      }
      for (const bundledId of bundleIds) {
        expandedEdgeIds.add(bundledId);
      }
    }

    const nodeIdsSet = new Set([...requestedNodeIds].filter((id) => !protectedNodeIds.has(id)));
    const edgeIdsSet = new Set([...expandedEdgeIds].filter((id) => !protectedEdgeIds.has(id)));
    if (nodeIdsSet.size === 0 && edgeIdsSet.size === 0) return;

    set((state) => {
      const filterNode = (n: Node) => !nodeIdsSet.has(n.id);
      const filterEdge = (e: Edge) =>
        !nodeIdsSet.has(e.source) && !nodeIdsSet.has(e.target) && !edgeIdsSet.has(e.id);
      const filteredNodes = state.nodes.filter(filterNode);
      const nextNodes =
        filteredNodes.length !== state.nodes.length ? nodesWithUniqueDesignators(filteredNodes) : state.nodes;
      const filteredWaterNodes = state.waterNodes.filter(filterNode);
      const nextWaterNodes =
        filteredWaterNodes.length !== state.waterNodes.length
          ? nodesWithUniqueDesignators(filteredWaterNodes)
          : state.waterNodes;
      const nextEdges = state.edges.filter((edge) =>
        isRouteLocked(edge) ? !nodeIdsSet.has(edge.source) && !nodeIdsSet.has(edge.target) : filterEdge(edge)
      );
      const prunedNodes = pruneConduitNodes(nextNodes, nextEdges);
      const electricalChanged =
        prunedNodes.length !== state.nodes.length ||
        prunedNodes !== nextNodes ||
        nextEdges.length !== state.edges.length;
      const retainedById = new Map([...prunedNodes, ...nextWaterNodes].map((node) => [node.id, node]));
      return withHistory(state, {
        nodes: prunedNodes,
        // Defense in depth: even if an endpoint slips into `nodeIdsSet`, a
        // locked connection is never silently removed with it.
        edges: nextEdges,
        waterNodes: nextWaterNodes,
        waterEdges: state.waterEdges.filter(filterEdge),
        selectedNodes: state.selectedNodes
          .filter((node) => protectedNodeIds.has(node.id))
          .map((node) => retainedById.get(node.id) ?? node),
        selectedEdges: state.selectedEdges.filter((edge) => protectedEdgeIds.has(edge.id)),
        ...(electricalChanged ? { electricalRevision: state.electricalRevision + 1 } : {}),
        contentRevision: (state.contentRevision ?? 0) + 1,
      });
    });
  },
  copySelected: () => {
    const current = get();
    if (!selectPlannerCapabilities(current).canEditGraphElements) return;
    set((state) => {
      const domainNodes = state.viewMode === 'water' ? state.waterNodes : state.nodes;
      const selectedIds = new Set(state.selectedNodes.map((node) => node.id));
      const copyable = domainNodes.filter(
        (node) => selectedIds.has(node.id) && !isPresentationOnlyNode(node)
      );
      if (copyable.length === 0) return state;
      return {
        clipboardNodes: copyable.map((node) => cloneNodeForClipboard(node)),
        clipboardDomain: state.viewMode,
      };
    });
  },
  duplicateSelected: () => {
    const current = get();
    if (!selectPlannerCapabilities(current).canEditGraphElements) return;
    const domainNodes = current.viewMode === 'water' ? current.waterNodes : current.nodes;
    const selectedIds = new Set(current.selectedNodes.map((node) => node.id));
    const sources = domainNodes.filter((node) => selectedIds.has(node.id) && !isPresentationOnlyNode(node));
    if (sources.length === 0) return;
    set((state) => commitClonedNodes(state, sources));
  },
  pasteClipboard: () => {
    const current = get();
    if (!selectPlannerCapabilities(current).canEditGraphElements) return;
    if (current.clipboardNodes.length === 0) return;
    if (current.clipboardDomain !== null && current.clipboardDomain !== current.viewMode) return;
    const sources = current.clipboardNodes.filter((node) => !isPresentationOnlyNode(node));
    if (sources.length === 0) return;
    set((state) => commitClonedNodes(state, sources));
  },
  alignSelectedNodes: (mode: AlignMode) => {
    const current = get();
    if (current.readOnlyShare) return;
    if (current.viewMode !== 'water' && current.planView === 'circuits') return;
    const isWater = current.viewMode === 'water';
    const domainNodes = isWater ? current.waterNodes : current.nodes;
    const selectedIds = new Set(current.selectedNodes.map((node) => node.id));
    const candidates = domainNodes.filter(
      (node) => selectedIds.has(node.id) && !isPresentationOnlyNode(node)
    );
    if (candidates.length < 2) return;

    const rects: AlignRect[] = candidates.map((node) => {
      const size = getNodeLayoutSize(node);
      return {
        id: node.id,
        x: node.position.x,
        y: node.position.y,
        width: size.width,
        height: size.height,
      };
    });
    const targets = computeAlignedPositions(rects, mode, PLANNER_SNAP_GRID[0]);
    applyArrangedPositions(current, set, isWater, domainNodes, targets);
  },
  distributeSelectedNodes: (mode: DistributeMode) => {
    const current = get();
    if (current.readOnlyShare) return;
    if (current.viewMode !== 'water' && current.planView === 'circuits') return;
    const isWater = current.viewMode === 'water';
    const domainNodes = isWater ? current.waterNodes : current.nodes;
    const selectedIds = new Set(current.selectedNodes.map((node) => node.id));
    const candidates = domainNodes.filter(
      (node) => selectedIds.has(node.id) && !isPresentationOnlyNode(node)
    );
    if (candidates.length < 3) return;

    const rects: AlignRect[] = candidates.map((node) => {
      const size = getNodeLayoutSize(node);
      return {
        id: node.id,
        x: node.position.x,
        y: node.position.y,
        width: size.width,
        height: size.height,
      };
    });
    const targets = computeDistributedPositions(rects, mode, PLANNER_SNAP_GRID[0]);
    applyArrangedPositions(current, set, isWater, domainNodes, targets);
  },
  updateNodeData: (id, data) => {
    const current = get();
    if (current.readOnlyShare) return;

    const filterValidPatch = (
      nodeType: string | null | undefined,
      patch: Record<string, unknown>
    ): Record<string, unknown> => {
      const valid: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(patch)) {
        if (isNodeDataFieldValid(nodeType, key, value)) {
          valid[key] = value;
        }
      }
      return valid;
    };

    const applyNodeDataPatch = (
      currentData: Record<string, unknown>,
      validPatch: Record<string, unknown>
    ): { nextData: Record<string, unknown>; changedKeys: string[] } => {
      const nextData: Record<string, unknown> = { ...currentData };
      const changedKeys: string[] = [];
      for (const [key, value] of Object.entries(validPatch)) {
        if (value === undefined) {
          if (Object.prototype.hasOwnProperty.call(nextData, key)) {
            delete nextData[key];
            changedKeys.push(key);
          }
        } else {
          nextData[key] = value;
          changedKeys.push(key);
        }
      }
      return { nextData, changedKeys };
    };

    const isIncompatibleBusbarEdge = (
      edge: Edge<CableEdgeData>,
      busbarId: string,
      allowedPole: 'plus' | 'minus'
    ): boolean => {
      if (edge.source === busbarId) {
        const pole = handlePolarity(edge.sourceHandle);
        if (pole !== null && pole !== allowedPole) return true;
      }
      if (edge.target === busbarId) {
        const pole = handlePolarity(edge.targetHandle);
        if (pole !== null && pole !== allowedPole) return true;
      }
      return false;
    };

    let effectivePatch: Record<string, unknown> = data as Record<string, unknown>;
    const targetElectricNode = current.nodes.find((n) => n.id === id);
    if (targetElectricNode?.type === 'busbar') {
      const validPatch = filterValidPatch(targetElectricNode.type, effectivePatch);
      const { nextData, changedKeys } = applyNodeDataPatch(
        targetElectricNode.data as Record<string, unknown>,
        validPatch
      );
      if (changedKeys.includes('role')) {
        const allowedPole = allowedPoleForNode(targetElectricNode.type, nextData);
        if (allowedPole !== null) {
          const conflictingLockedEdges = current.edges.filter(
            (edge) => isIncompatibleBusbarEdge(edge, id, allowedPole) && isRouteLocked(edge)
          );
          if (conflictingLockedEdges.length > 0) {
            for (const edge of conflictingLockedEdges) {
              reportLockedMutation(current, edge, 'delete', id);
            }
            const restPatch: Record<string, unknown> = {};
            for (const [key, value] of Object.entries(effectivePatch)) {
              if (key !== 'role') restPatch[key] = value;
            }
            if (Object.keys(restPatch).length === 0) return;
            effectivePatch = restPatch;
          }
        }
      }
    }

    set((state) => {
      if (state.readOnlyShare) return state;

      let electricChanged = false;
      let appliedBusbarRole = false;
      const appliedKeys = new Set<string>();

      const nextNodes = state.nodes.map((n) => {
        if (n.id !== id) return n;
        const validPatch = filterValidPatch(n.type, effectivePatch);
        const { nextData, changedKeys } = applyNodeDataPatch(n.data as Record<string, unknown>, validPatch);
        if (changedKeys.length === 0) return n;
        electricChanged = true;
        for (const key of changedKeys) appliedKeys.add(key);
        if (n.type === 'busbar' && changedKeys.includes('role')) {
          appliedBusbarRole = true;
        }
        return { ...n, data: nextData };
      });

      let waterChanged = false;
      const nextWaterNodes = state.waterNodes.map((n) => {
        if (n.id !== id) return n;
        const validPatch = filterValidPatch(n.type, effectivePatch);
        const { nextData, changedKeys } = applyNodeDataPatch(n.data as Record<string, unknown>, validPatch);
        if (changedKeys.length === 0) return n;
        waterChanged = true;
        for (const key of changedKeys) appliedKeys.add(key);
        return { ...n, data: nextData };
      });

      if (!electricChanged && !waterChanged) return state;

      // Beim Polaritätswechsel einer Sammelschiene werden nicht passende
      // angehängte Leitungen sauber getrennt, damit keine hängenden Alt-Handles
      // auf dem Canvas verbleiben.
      let nextEdges = state.edges;
      if (appliedBusbarRole) {
        const updatedNode = nextNodes.find((n) => n.id === id);
        const allowedPole = allowedPoleForNode(
          updatedNode?.type,
          updatedNode?.data as Record<string, unknown> | undefined
        );
        if (allowedPole !== null) {
          const filtered = state.edges.filter(
            (edge) => isRouteLocked(edge) || !isIncompatibleBusbarEdge(edge, id, allowedPole)
          );
          if (filtered.length !== state.edges.length) {
            nextEdges = filtered;
          }
        }
      }

      const prunedNodes = nextEdges !== state.edges ? pruneConduitNodes(nextNodes, nextEdges) : nextNodes;

      const coalesceKey = appliedKeys.has('presetId')
        ? undefined
        : `node-data:${id}:${Array.from(appliedKeys).sort().join('+')}`;

      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          nodes: electricChanged ? prunedNodes : state.nodes,
          waterNodes: waterChanged ? nextWaterNodes : state.waterNodes,
          ...(nextEdges !== state.edges ? { edges: nextEdges } : {}),
        }),
        // N4 (Nachtest): Tippen in einem Feld = EIN Verlaufsschritt,
        // nicht einer pro Tastendruck (Schlüssel: Bauteil + Feldmenge).
        // Modellwechsel (`presetId`) werden nie zusammengefasst, damit jeder
        // Wechsel sauber einzeln rückgängig gemacht werden kann.
        coalesceKey
      );
    });
  },
  handleChangeLength: (id, length) =>
    set((state) => {
      if (state.readOnlyShare || !isEdgeDataFieldValid('length', length)) return state;
      const targetIds = expandSingleLineEdgeIds(state, [id]);
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((e) => {
            if (targetIds.has(e.id)) {
              // Mit der Nutzereingabe endet der Annahme-Status: Der Wert ist ab
              // jetzt ein Messwert des Nutzers (dreißigste Fassung) — sonst
              // stünde am Ende seine eigene Zahl als „Planungsannahme" da.
              return { ...e, data: { ...e.data!, length, lengthIsAssumption: false } };
            }
            return e;
          }),
          waterEdges: state.waterEdges.map((e) => {
            if (e.id === id) {
              return { ...e, data: { ...e.data!, length } };
            }
            return e;
          }),
        }),
        `edge-length:${id}`
      );
    }),
  handleChangeCrossSection: (id, crossSection) =>
    set((state) => {
      if (state.readOnlyShare || !isEdgeDataFieldValid('crossSection', crossSection)) return state;
      const targetIds = expandSingleLineEdgeIds(state, [id]);
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((e) =>
            targetIds.has(e.id) ? { ...e, data: { ...e.data!, crossSection } } : e
          ),
        }),
        `edge-cross-section:${id}`
      );
    }),
  handleChangeFuseSize: (id, fuseSize) =>
    set((state) => {
      if (state.readOnlyShare || !isEdgeDataFieldValid('fuseSize', fuseSize)) return state;
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          // Eine andere Nennstromstärke ist ein anderes Produkt — ein alter
          // Datenblatt-Prüfstrom darf nicht stillschweigend weiter gelten.
          edges: state.edges.map((e) =>
            e.id === id ? { ...e, data: { ...e.data!, fuseSize, i2A: undefined } } : e
          ),
        }),
        `edge-fuse-size:${id}`
      );
    }),
  handleChangeFuseOffset: (id, fuseOffset) =>
    set((state) => {
      // AUDIT ELE-004: Nur schema-gültige Offsets speichern —
      // ungültige Eingaben ändern den Zustand und den Verlauf nicht.
      if (state.readOnlyShare || !isEdgeDataFieldValid('fuseOffset', fuseOffset)) return state;
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((e) => (e.id === id ? { ...e, data: { ...e.data!, fuseOffset } } : e)),
        }),
        `edge-fuse-offset:${id}`
      );
    }),
  applyAutoFixPlan: (patches) => {
    let appliedCount = 0;
    set((state) => {
      if (!selectPlannerCapabilities(state).canRunAutoFix || patches.length === 0) return state;

      const patchById = new Map<string, AutoFixEdgePatch>();
      for (const patch of patches) {
        patchById.set(patch.edgeId, patch);
      }

      let changed = false;
      const nextEdges = state.edges.map((edge) => {
        const patch = patchById.get(edge.id);
        if (!patch) return edge;

        const currentData = edge.data ?? {};
        const nextData: CableEdgeData = { ...currentData };
        let edgeChanged = false;

        if (
          typeof patch.crossSection === 'number' &&
          Number.isFinite(patch.crossSection) &&
          patch.crossSection > 0 &&
          patch.crossSection !== currentData.crossSection
        ) {
          nextData.crossSection = patch.crossSection;
          edgeChanged = true;
        }

        if (
          typeof patch.fuseSize === 'number' &&
          Number.isFinite(patch.fuseSize) &&
          patch.fuseSize > 0 &&
          patch.fuseSize !== currentData.fuseSize
        ) {
          nextData.fuseSize = patch.fuseSize;
          // Produktwechsel: ein alter Datenblatt-Prüfstrom I₂ darf nicht weiter gelten.
          nextData.i2A = undefined;
          edgeChanged = true;
        }

        if (
          typeof patch.fuseOffset === 'number' &&
          Number.isFinite(patch.fuseOffset) &&
          patch.fuseOffset >= 0 &&
          patch.fuseOffset !== currentData.fuseOffset
        ) {
          nextData.fuseOffset = patch.fuseOffset;
          edgeChanged = true;
        }

        if (!edgeChanged) return edge;
        changed = true;
        appliedCount += 1;
        return { ...edge, data: nextData };
      });

      if (!changed) return state;

      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: nextEdges,
        })
      );
    });
    return appliedCount;
  },
  handleChangeFuseType: (id, fuseType) =>
    set((state) =>
      state.readOnlyShare
        ? state
        : withHistoryIfChanged(
            state,
            withElectricalRevisionIfChanged(state, {
              // AUDIT DOM-002: Bauform (Abschaltvermögens-Check) — defensiv gegen
              // unbekannte Werte validiert (Import/Persistenz), leeren String als
              // „Feld zurücksetzen“ lesen. Ein Wechsel der Bauform ändert das
              // Produkt; der produktspezifische Prüfstrom I₂ wird deshalb geleert.
              edges:
                fuseType === undefined || isFuseType(fuseType)
                  ? state.edges.map((e) =>
                      e.id === id ? { ...e, data: { ...e.data!, fuseType, i2A: undefined } } : e
                    )
                  : state.edges,
            })
          )
    ),
  // P0-3: Verlegebedingungen je Leitung. Unbekannte Presets und ungültige
  // Zahlen werden NICHT gespeichert (Regel M: kein stiller Rückfall). Beim
  // Wechsel auf ein Preset werden eigene Zusatzwerte entfernt, damit nicht
  // ein alter 60-°C-Wert unsichtbar weiterwirkt.
  handleChangeCableConditions: (id, patch) =>
    set((state) => {
      if (state.readOnlyShare) return state;
      // Dieselben Grenzen wie EDGE_DATA_SCHEMA: ein Wert, den der Import
      // ohnehin verwerfen würde, darf erst gar nicht in den Plan geschrieben
      // werden. Physisch unzulässige, aber schema-gültige Temperaturen
      // (z. B. 95 °C bei PVC) bleiben absichtlich sichtbar: Inspector und
      // Prüfbericht melden sie als Fehler/UNVERIFIABLE (Regel M).
      const validCondition = isEdgeDataFieldValid('installationCondition', patch.installationCondition);
      const validInsulation = isEdgeDataFieldValid('cableInsulation', patch.cableInsulation);
      const validAmbient = isEdgeDataFieldValid('ambientC', patch.ambientC);
      const validBundling =
        isEdgeDataFieldValid('bundledCircuits', patch.bundledCircuits) &&
        (patch.bundledCircuits === undefined || Number.isInteger(patch.bundledCircuits));
      const validManufacturer = isEdgeDataFieldValid('manufacturerIzA', patch.manufacturerIzA);
      if (!validCondition || !validInsulation || !validAmbient || !validBundling || !validManufacturer)
        return state;
      const nextData = (data: Record<string, unknown>) => {
        if (patch.reset) {
          return {
            ...data,
            installationCondition: undefined,
            ambientC: undefined,
            bundledCircuits: undefined,
            cableInsulation: undefined,
            manufacturerIzA: undefined,
          };
        }
        const switched = patch.installationCondition !== undefined;
        return {
          ...data,
          ...(switched
            ? {
                installationCondition: patch.installationCondition,
                ambientC: undefined,
                bundledCircuits: undefined,
                cableInsulation: undefined,
                manufacturerIzA: undefined,
              }
            : {}),
          ...(patch.ambientC !== undefined ? { ambientC: patch.ambientC } : {}),
          ...(patch.bundledCircuits !== undefined ? { bundledCircuits: patch.bundledCircuits } : {}),
          ...(patch.cableInsulation !== undefined ? { cableInsulation: patch.cableInsulation } : {}),
          ...(patch.manufacturerIzA !== undefined ? { manufacturerIzA: patch.manufacturerIzA } : {}),
        };
      };
      const targetIds = expandSingleLineEdgeIds(state, [id]);
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((edge) =>
            targetIds.has(edge.id) ? { ...edge, data: nextData(edge.data ?? {}) } : edge
          ),
        }),
        `edge-cable-conditions:${id}`
      );
    }),
  handleChangeFuseI2: (id, i2A) =>
    set((state) => {
      // Nur schema-gültige positive Werte speichern; 0/leer setzt den
      // Datenblattwert zurück, dann gilt wieder die Produktnorm.
      if (state.readOnlyShare) return state;
      if (i2A !== 0 && !isEdgeDataFieldValid('i2A', i2A)) return state;
      const nextI2A = i2A === 0 ? undefined : i2A;
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((e) =>
            e.id === id
              ? {
                  ...e,
                  data: {
                    ...e.data!,
                    i2A: nextI2A,
                  },
                }
              : e
          ),
        }),
        `edge-fuse-i2:${id}`
      );
    }),
  // V2-INTENT-002: Die Absicht ist Nutzerwissen, kein abgeleiteter Zustand.
  // Geschrieben werden beide Felder, weil `edgeIntentOf` die Sperre als
  // Tatsache über dem Etikett liest: `locked` ohne `intent` wäre bei einem
  // späteren Herabstufen sonst nicht mehr vom Etikett zu unterscheiden.
  setEdgeIntent: (id, intent, lockedWaypoints) => {
    const current = get();
    if (current.readOnlyShare) return;
    const existingEdge = current.edges.find((edge) => edge.id === id);
    // Ein zweites „Fixiert" ist idempotent — die Route darf nur nach einem
    // expliziten Wechsel auf „Meine Entscheidung“/„Automatik“ neu erfasst werden.
    if (intent === 'locked' && existingEdge && isRouteLocked(existingEdge)) return;
    const existing = existingEdge?.data?.lockedWaypoints;
    const snapshot = lockedWaypoints ?? existing;
    if (intent === 'locked' && !validLockedWaypoints(snapshot)) {
      const error = createPlannerError({
        code: 'ROUTING_LOCKED_MISSING_PATH',
        severity: 'warning',
        category: 'routing',
        edgeIds: [id],
        message: `Leitung „${id}" kann ohne berechneten Kabelweg nicht fixiert werden.`,
        explanation:
          'Die Sperre schützt einen konkreten Wegpunktsnapshot. Ein fehlender Weg würde keine unveränderliche Trasse garantieren.',
        suggestedFix: 'Warte auf das Routing-Ergebnis und fixiere die Leitung anschließend erneut.',
      });
      current.addPlannerError(error);
      current.addLockedMutationError(error);
      return;
    }
    const targetIdsForClear = intent === 'locked' ? new Set([id]) : expandSingleLineEdgeIds(current, [id]);
    if (intent !== 'locked') {
      for (const targetId of targetIdsForClear) {
        current.clearLockedMutationErrors(targetId);
      }
      current.setPlannerErrors(
        current.plannerErrors.filter(
          (error) =>
            !(
              error.edgeIds.some((edgeId) => targetIdsForClear.has(edgeId)) &&
              (error.code === 'ROUTING_LOCKED_MUTATION' || error.code === 'ROUTING_LOCKED_MISSING_PATH')
            )
        )
      );
    }
    set((state) => {
      const targetIds = intent === 'locked' ? new Set([id]) : expandSingleLineEdgeIds(state, [id]);
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((e) => {
            if (!targetIds.has(e.id)) return e;
            const nextIntent = intent === 'auto' ? undefined : intent;
            const nextLocked = intent === 'locked';
            // Nur der explizite Auto-Modus gibt AutoWire wieder das Eigentum.
            // Eine bewusste Nutzerentscheidung beendet dagegen die Herkunft
            // „AutoWire hat diese Kante erzeugt".
            const nextAutoWired = intent === 'auto' ? true : false;
            const previousData = e.data ?? {};
            const snapshot = nextLocked ? (lockedWaypoints ?? previousData.lockedWaypoints) : undefined;
            const { lockedWaypoints: _oldSnapshot, ...unlockedData } = previousData;
            const nextData = {
              ...unlockedData,
              intent: nextIntent,
              locked: nextLocked,
              autoWired: nextAutoWired,
              ...(snapshot === undefined
                ? {}
                : { lockedWaypoints: snapshot.map((point) => ({ x: point.x, y: point.y })) }),
            };
            // Unverändert heißt DASSELBE Objekt — nicht eine gleich aussehende
            // Kopie. Sonst zählt `withHistoryIfChanged` einen Schritt, und React
            // Flow übernimmt die Kante neu (Mess-/Routing-Runde ohne Anlass).
            if (JSON.stringify(previousData) === JSON.stringify(nextData)) return e;
            return { ...e, data: nextData };
          }),
        })
      );
    });
  },
  captureLockedWaypoints: (id, lockedWaypoints) =>
    set((state) => {
      if (state.readOnlyShare) return state;
      if (
        lockedWaypoints.length < 2 ||
        lockedWaypoints.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))
      )
        return state;
      let changed = false;
      const edges = state.edges.map((edge) => {
        if (edge.id !== id || !isRouteLocked(edge) || Array.isArray(edge.data?.lockedWaypoints)) return edge;
        changed = true;
        return {
          ...edge,
          data: {
            ...edge.data,
            lockedWaypoints: lockedWaypoints.map((point) => ({ x: point.x, y: point.y })),
          },
        };
      });
      return changed
        ? {
            edges,
            electricalRevision: state.electricalRevision + 1,
            contentRevision: (state.contentRevision ?? 0) + 1,
            saveRevision: (state.saveRevision ?? 0) + 1,
          }
        : state;
    }),
  setEdgeLockedWaypoints: (id, lockedWaypoints) =>
    set((state) => {
      if (state.readOnlyShare) return state;
      if (!validLockedWaypoints(lockedWaypoints)) return state;
      const normalized = normalizeLockedWaypoints(lockedWaypoints);
      if (!validLockedWaypoints(normalized)) return state;
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((edge) => {
            if (edge.id !== id) return edge;
            const previousData = edge.data ?? {};
            const nextData = {
              ...previousData,
              intent: 'locked' as const,
              locked: true,
              autoWired: false,
              lockedWaypoints: normalized.map((point) => ({ x: point.x, y: point.y })),
            };
            if (JSON.stringify(previousData) === JSON.stringify(nextData)) return edge;
            return { ...edge, data: nextData };
          }),
        })
      );
    }),
  handleChangeAcProtection: (id, acProtection) =>
    set((state) => {
      if (state.readOnlyShare) return state;
      const targetIds = expandSingleLineEdgeIds(state, [id]);
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          // AUDIT DOM-001: AC-Schutzorgan (LS/RCBO, B/C, 6/10 kA); die
          // Regelauswertung (A8) validiert defensiv erneut, hier wird die
          // Auswahl des Inspektors ehrlich gespeichert. `undefined` löscht
          // den Stempel — unbewertet ist dann wieder die ehrliche Anzeige.
          edges: state.edges.map((e) =>
            targetIds.has(e.id) ? { ...e, data: { ...e.data!, acProtection } } : e
          ),
        })
      );
    }),
  evaluateConnection: (connection, options) => {
    // AUDIT ARCH-002: Fachregeln (Domänen-Trennung, Polarität, Serien-,
    // Duplikat-Prüfung) sind als reine Funktion in lib/connectionRules.ts
    // ausgelagert und dort direkt testbar — der Store delegiert nur.
    const { nodes, waterNodes, viewMode, edges, waterEdges } = get();
    const allNodes = [...nodes, ...waterNodes];
    const { nodesMap } = getDerivedSystemState(allNodes, []);
    const activeEdges = viewMode === 'water' ? waterEdges : edges;

    return evaluateConnectionRule({
      connection,
      getNode: (id) => nodesMap.get(id),
      viewMode,
      activeEdges,
      ignoreEdgeId: options?.ignoreEdgeId,
    });
  },
  isValidConnection: (connection) => {
    const current = get();
    if (current.readOnlyShare || isElectricSingleLineView(current)) return false;
    const ignoreEdgeId = 'id' in connection && typeof connection.id === 'string' ? connection.id : undefined;
    return current.evaluateConnection(connection, ignoreEdgeId ? { ignoreEdgeId } : undefined).allowed;
  },
  onConnect: (connection) => {
    const current = get();
    if (current.readOnlyShare || isElectricSingleLineView(current)) return;
    if (!connection.source || !connection.target) return;
    // Selbstschleifen (Quelle = Ziel) lehnen auch React Flows addEdge und
    // die Heilung nicht generell ab — sie wären aber topologisch sinnlos
    // und ließen Spannungsfall-Rekursionen über eine Null-Länge-Kante
    // laufen. Hier schon abfangen, statt sie später „heilen" zu müssen.
    if (connection.source === connection.target) return;

    // AUDIT (Negativ-Test-Befund 2026-09-08): Der UI-Pfad prüft über React
    // Flows isValidConnection — onConnect selbst tat das bisher NICHT. Jeder
    // andere Aufrufer (Heilung, Programmcode, Tests) konnte die fachlichen
    // Negativregeln (Grauwasser→Spüle, AC/DC-Mischung, Polarität) umgehen:
    // die Gegen-Wasserlinie wurde real angelegt. Beglaubigung gehört in den
    // Schreibpfad selbst (Defense in Depth); isConnectionAllowed ist rein.
    if (!get().isValidConnection(connection)) return;

    const { viewMode, waterNodes, nodes } = get();

    if (viewMode === 'water') {
      const { nodesMap, waterNodesMap } = getDerivedSystemState(nodes, waterNodes);
      const sourceNode = nodesMap.get(connection.source || '') || waterNodesMap.get(connection.source || '');
      const targetNode = nodesMap.get(connection.target || '') || waterNodesMap.get(connection.target || '');

      if (sourceNode?.type === 'pump' && targetNode?.type === 'sink') {
        get().setWaterWarning('Ein Accumulator schont die Pumpe und verhindert stotternden Wasserfluss.');
        setTimeout(() => get().setWaterWarning(null), 5000);
      }

      const newEdge: Edge = {
        source: connection.source,
        target: connection.target,
        sourceHandle: connection.sourceHandle,
        targetHandle: connection.targetHandle,
        id: newEntityId(),
        type: 'waterPipe',
        data: {},
      };
      set((state) =>
        withHistory(state, {
          waterEdges: addEdge(newEdge, state.waterEdges),
          contentRevision: (state.contentRevision ?? 0) + 1,
        })
      );

      return;
    }

    const { nodesMap } = getDerivedSystemState(nodes, []);
    const sourceNode = nodesMap.get(connection.source || '');
    const targetNode = nodesMap.get(connection.target || '');
    const edgeDomain = getEdgeDomain(sourceNode?.type, targetNode?.type, connection.sourceHandle);

    const newEdge: Edge<CableEdgeData> = {
      source: connection.source,
      target: connection.target,
      sourceHandle: connection.sourceHandle,
      targetHandle: connection.targetHandle,
      id: newEntityId(),
      type: CABLE_EDGE_TYPE,
      data: {
        // A2: Keine pauschalen 3 m mehr — ohne eingetragene Länge gilt die
        // geroutete Verlegelänge (CableEdge, Bauteil-I/M-Lesungen und BOM
        // schätzen live aus der Route), die ehrlicher ist als eine fiktive
        // Konstante. Der Nutzer kann sie im Inspector überschreiben;
        // selectAutoWiring heilt Nutzer-Kanten später mit einer
        // Geometrie-Schätzung nach.
        // (Früher: `length: 3` — wirkte selbst bei 30-cm- und 8-m-Strecken
        // „eingetragen“.)
        crossSection: edgeDomain === 'AC_230V' ? 1.5 : 2.5,
        edgeDomain,
        // AUDIT D2: Jede im Schreibpfad erzeugte Kante trägt ihre Herkunft als
        // Datenfeld. AutoWire darf eine Nutzerkante nie wieder anhand ihrer ID
        // für eine eigene halten (und löschen) — auch dann nicht, wenn die ID
        // zufällig mit `e-auto-` beginnt.
        autoWired: false,
      },
    };
    set((state) =>
      withHistory(state, {
        edges: addEdge(newEdge, state.edges),
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
      })
    );
  },
  reconnectEdge: (edgeId, newConnection) => {
    const current = get();
    if (current.readOnlyShare) return { status: 'blocked', reason: 'read-only' };
    if (isElectricSingleLineView(current)) return { status: 'blocked', reason: 'single-line' };

    const { viewMode, nodes, edges, waterNodes, waterEdges } = current;
    const nextSourceHandle = newConnection.sourceHandle ?? null;
    const nextTargetHandle = newConnection.targetHandle ?? null;

    if (viewMode === 'water') {
      const existingEdge = waterEdges.find((edge) => edge.id === edgeId);
      if (!existingEdge) return { status: 'blocked', reason: 'not-found' };

      if (
        existingEdge.source === newConnection.source &&
        existingEdge.target === newConnection.target &&
        (existingEdge.sourceHandle ?? null) === nextSourceHandle &&
        (existingEdge.targetHandle ?? null) === nextTargetHandle
      ) {
        return { status: 'unchanged' };
      }

      const evaluation = current.evaluateConnection(newConnection, { ignoreEdgeId: edgeId });
      if (!evaluation.allowed) {
        return { status: 'rejected', reason: evaluation.reason };
      }

      const { nodesMap, waterNodesMap } = getDerivedSystemState(nodes, waterNodes);
      const sourceNode = nodesMap.get(newConnection.source) || waterNodesMap.get(newConnection.source);
      const targetNode = nodesMap.get(newConnection.target) || waterNodesMap.get(newConnection.target);
      if (sourceNode?.type === 'pump' && targetNode?.type === 'sink') {
        current.setWaterWarning('Ein Accumulator schont die Pumpe und verhindert stotternden Wasserfluss.');
        setTimeout(() => get().setWaterWarning(null), 5000);
      }

      set((state) =>
        withHistoryIfChanged(
          state,
          withElectricalRevisionIfChanged(state, {
            waterEdges: state.waterEdges.map((edge) =>
              edge.id === edgeId
                ? {
                    ...edge,
                    source: newConnection.source,
                    target: newConnection.target,
                    sourceHandle: nextSourceHandle,
                    targetHandle: nextTargetHandle,
                  }
                : edge
            ),
          })
        )
      );
      return { status: 'reconnected', unlockedRoute: false };
    }

    const existingEdge = edges.find((edge) => edge.id === edgeId);
    if (!existingEdge) return { status: 'blocked', reason: 'not-found' };

    if (
      existingEdge.source === newConnection.source &&
      existingEdge.target === newConnection.target &&
      (existingEdge.sourceHandle ?? null) === nextSourceHandle &&
      (existingEdge.targetHandle ?? null) === nextTargetHandle
    ) {
      return { status: 'unchanged' };
    }

    const evaluation = current.evaluateConnection(newConnection, { ignoreEdgeId: edgeId });
    if (!evaluation.allowed) {
      return { status: 'rejected', reason: evaluation.reason };
    }

    const { nodesMap } = getDerivedSystemState(nodes, []);
    const sourceNode = nodesMap.get(newConnection.source);
    const targetNode = nodesMap.get(newConnection.target);
    const edgeDomain = getEdgeDomain(sourceNode?.type, targetNode?.type, nextSourceHandle, nextTargetHandle);
    const wasLocked = isRouteLocked(existingEdge);

    if (wasLocked) {
      current.clearLockedMutationErrors(edgeId);
      current.setPlannerErrors(
        current.plannerErrors.filter(
          (error) =>
            !(
              error.edgeIds.includes(edgeId) &&
              (error.code === 'ROUTING_LOCKED_MUTATION' || error.code === 'ROUTING_LOCKED_MISSING_PATH')
            )
        )
      );
    }

    set((state) =>
      withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((edge) => {
            if (edge.id !== edgeId) return edge;
            const previousData = edge.data ?? {};
            const { lockedWaypoints: _staleWaypoints, ...dataWithoutWaypoints } = previousData;
            const prevIntent = previousData.intent;
            const nextIntent =
              wasLocked || !prevIntent || prevIntent === 'auto' || prevIntent === 'suggested'
                ? 'user'
                : prevIntent;
            const nextData: CableEdgeData = {
              ...(wasLocked ? dataWithoutWaypoints : previousData),
              edgeDomain,
              autoWired: false,
              intent: nextIntent,
              ...(wasLocked ? { locked: false } : {}),
            };
            return {
              ...edge,
              source: newConnection.source,
              target: newConnection.target,
              sourceHandle: nextSourceHandle,
              targetHandle: nextTargetHandle,
              data: nextData,
            };
          }),
        })
      )
    );
    return { status: 'reconnected', unlockedRoute: wasLocked };
  },
  autoWireSystem: () => {
    const current = get();
    if (selectPlannerCapabilities(current).isReadOnly) {
      if (current.autoWirePreview !== null) {
        set({ autoWirePreview: null });
      }
      return;
    }
    // Auto-Wire ist zunächst immer nur eine Vorschau. Auch ein konfliktfreier
    // Vorschlag verändert weder Leitungen noch Bauteile, bis der Nutzer im
    // Review-Dialog ausdrücklich „Vorschlag anwenden“ bestätigt.
    current.previewAutoWire();
  },
  /** Berechnet Auto-Wire als Preview, ohne den echten Graphen zu verändern. */
  previewAutoWire: () => {
    const current = get();
    const capabilities = selectPlannerCapabilities(current);
    if (capabilities.isReadOnly) {
      if (current.autoWirePreview !== null) {
        set({ autoWirePreview: null });
      }
      return;
    }
    // N1 (Nachtest 2026-10-16, KRITISCH): „Auto-verbinden“ im Wasser-Tab
    // verkabelte ohne Rückfrage den ELEKTROPLAN um (13 → 22 Kabel plus
    // Shunt), weil AutoWire immer auf dem Elektro-Graphen lief. Der Guard
    // gehört in den Schreibpfad selbst (nicht nur in den Knopf): Im
    // Wasserplan entsteht kein Elektro-Vorschlag — nur eine Erklärung.
    if (current.viewMode === 'water') {
      current.addPlannerError(
        createPlannerError({
          code: 'PLAN_INCOMPLETE',
          severity: 'info',
          category: 'general',
          message: 'Automatisch verbinden gibt es nur für den Elektrikplan.',
          explanation:
            'Du bist im Wasserplan. Dort verbindest du Leitungen von Hand: ersten Anschluss antippen, dann den zweiten. Der Elektroplan wurde nicht verändert.',
          suggestedFix: 'Zum automatischen Verbinden in den Elektrikplan wechseln (Tab „Elektrik“).',
        })
      );
      set({ autoWirePreview: null });
      return;
    }
    if (!capabilities.canEditDetailTopology) {
      current.addPlannerError(
        createPlannerError({
          code: 'PLAN_INCOMPLETE',
          severity: 'info',
          category: 'general',
          message: 'Automatisch verbinden gibt es nur im Detailplan.',
          explanation:
            'In der Einlinien- und Stromkreise-Ansicht wird die Detail-Topologie nicht verändert. Der Elektroplan blieb unverändert.',
          suggestedFix: 'Zum automatischen Verbinden in den Detailplan wechseln.',
        })
      );
      set({ autoWirePreview: null });
      return;
    }
    const { nodes, edges } = current;

    // ── DIAGNOSTIC: State A (initialer Plan vor AutoWire) ──
    recordInitialState(nodes, edges);

    const result = performAutoWiring(nodes, edges, {
      vehicleTemplateId: get().vehicleTemplateId,
    });
    if (!result) {
      get().addPlannerError(
        createPlannerError({
          code: 'PLAN_INCOMPLETE',
          severity: 'warning',
          category: 'general',
          message: 'Bitte zuerst eine Batterie platzieren, bevor Komponenten verbunden werden.',
          explanation:
            'Auto-Wire braucht mindestens eine Batterie als Energiequelle, um Stromkreise ableiten zu können.',
          suggestedFix: 'Lege eine Aufbaubatterie auf die Arbeitsfläche und starte Auto-Wire erneut.',
        })
      );
      set({ autoWirePreview: null });
      return;
    }
    // Der Bericht bleibt im Vorschlag. Erst „Anwenden“ schreibt ihn ins
    // Warn-Center. Abbrechen lässt Plan und Befunde unverändert.
    set({
      autoWirePreview: {
        nodes: [...result.nodes],
        edges: [...result.edges],
        report: result.report,
        previousEdgeCount: edges.length,
        previousNodeCount: nodes.length,
      },
    });
  },
  /** Übernimmt den Preview in den echten Graphen (mit History-Eintrag). */
  applyAutoWirePreview: () => {
    const current = get();
    const capabilities = selectPlannerCapabilities(current);
    // N1-Restweg & Ansichts-Sperre: Wurde seit der Vorschau in den Wasserplan,
    // die Einlinien-/Stromkreise-Ansicht oder den Schreibschutz gewechselt,
    // darf „Anwenden“ den Elektroplan nicht umschreiben — Vorschlag verwerfen.
    if (capabilities.isReadOnly || current.viewMode === 'water' || !capabilities.canEditDetailTopology) {
      if (current.autoWirePreview !== null) {
        set({ autoWirePreview: null });
      }
      return;
    }
    const preview = current.autoWirePreview;
    if (!preview) return;
    const lockedMutations = lockedEdgeMutations(current.nodes, current.edges, preview.nodes, preview.edges);
    if (lockedMutations.length > 0) {
      for (const mutation of lockedMutations) {
        reportLockedMutation(current, mutation.edge, mutation.action, mutation.nodeId);
      }
      return;
    }
    // Die neue Struktur überholt einen laufenden Auftrag (letzte Anfrage gewinnt).
    ++layoutV2Seq;
    set((state) => {
      const nextEdges = [...preview.edges];
      const nextNodes = pruneConduitNodes([...preview.nodes], nextEdges);
      return withHistory(state, {
        isLayoutPending: false,
        nodes: nextNodes,
        edges: nextEdges,
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
        autoStructurePending: true,
        autoWireReport: preview.report,
        autoWirePreview: null,
      });
    });

    // ── DIAGNOSTIC: State B (nach AutoWire + Platzierung, vor Routing) ──
    recordPostAutoWireState(preview.nodes, preview.edges);

    requestAutoFit();
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => {
        window.dispatchEvent(
          new CustomEvent('planner-auto-wired', { detail: { edgeCount: preview.edges.length } })
        );
      });
    }
  },
  /** Bricht den Preview ab (Dialog schließen, nichts ändern). */
  dismissAutoWirePreview: () => {
    set({ autoWirePreview: null });
  },
  /**
   * ELK-Strukturierung nach dem automatischen Verbinden (Wunsch 2026-09-28).
   *
   * Warum ein eigener Schritt und nicht ein Aufruf direkt in `autoWireSystem`:
   * ELK rechnet mit den GEMESSENEN Kartenmaßen. Ein frisch erzeugtes Bauteil
   * (z. B. der automatisch ergänzte Shunt) ist im Moment des Verbindens noch
   * nicht gerendert — ELK bekäme die Engine-Defaults (120 × 80) und legte
   * Karten übereinander (gemessen mit ungemessenen Knoten: I1 = 49). Deshalb
   * fordert `autoWireSystem` nur an (`autoStructurePending`); den Lauf startet
   * der Canvas, sobald der Store für alle Knoten Maße kennt.
   *
   * Dieselbe „letzte Anfrage gewinnt“-Disziplin wie `onLayoutV2` (P-6):
   * Ein zwischenzeitliches „Plan ordnen“ gewinnt, ein veralteter Lauf schreibt
   * nicht.
   */
  structureAutoWiring: async (): Promise<void> => {
    if (get().readOnlyShare) return;
    // Zwei Auslöser teilen sich diesen einen Lauf: „Automatisch verbinden“
    // (`autoStructurePending`) und eine frisch geladene Vorlage
    // (`templateStructurePending`). Beide brauchen dieselbe ELK-Struktur mit
    // gemessenen Kartenmaßen — ein zweiter Layout-Pfad wäre eine zweite
    // Wahrheit über dieselben Positionen.
    if (!get().autoStructurePending && !get().templateStructurePending) return;
    // Nutzer-Generation beim Start: ein Zoom während der Berechnung verwirft den Einpass (AP-2).
    const layoutSince = currentUserViewportGeneration();
    const initialState = get();
    const { nodes, edges } = initialState;
    // Letzte Anfrage gewinnt: Jeder Strukturierungsstart überholt einen
    // noch laufenden Auftrag. Nur der jeweils jüngste Auftrag darf Pending-
    // Flags und Ergebnis anfassen.
    const mySeq = ++layoutV2Seq;
    const releaseOwnRequest = (): void => {
      if (mySeq === layoutV2Seq) {
        set({ isLayoutPending: false, autoStructurePending: false, templateStructurePending: false });
      }
    };
    if (nodes.length === 0) {
      releaseOwnRequest();
      return;
    }
    const locked = lockedElectricalEdges(edges);
    if (locked.length > 0) {
      for (const edge of locked) reportLockedMutation(get(), edge, 'layout');
      releaseOwnRequest();
      return;
    }

    const preserveStarterAnchor =
      initialState.templateStructurePending && isStarterPlan(nodes, edges, { layoutPending: true });
    // Ausgangszustand vor dem ersten `await`: Nur was hier festgehalten ist,
    // darf das Ergebnis später überschreiben (AP-1).
    const baseline = captureLayoutBaseline(nodes, edges);
    set({ isLayoutPending: true });

    let result: Awaited<ReturnType<typeof applyAdvancedLayout>>;
    try {
      // Immer die Elektrik: `performAutoWiring` verdrahtet Stromkreise, der
      // Wasserplan bleibt von diesem Knopf unberührt.
      result = await applyAdvancedLayout(nodes, edges, 'LR');
    } catch {
      releaseOwnRequest();
      return;
    }

    // Überholt: Ein neuerer Auftrag hat Flags und Ergebnis übernommen.
    if (mySeq !== layoutV2Seq) return;

    const latest = get();
    if (!isLayoutBaselineCurrent(baseline, latest.nodes, latest.edges)) {
      // Der Plan wurde während des Laufs verändert (Verschieben, Daten,
      // Leitungen, Undo, Vorlage). Das Ergebnis passt nicht mehr: verwerfen,
      // ohne History-Schritt, ohne Nachstrukturierung. Der Nutzerzustand bleibt.
      releaseOwnRequest();
      return;
    }

    const stillUnmodifiedStarter =
      preserveStarterAnchor &&
      latest.templateStructurePending &&
      isStarterPlan(latest.nodes, latest.edges, { layoutPending: true });
    const structuredNodes = stillUnmodifiedStarter
      ? stampStarterAutoLayoutAnchor(result.nodes)
      : clearStarterAutoLayoutAnchor(result.nodes);

    // Bewusst OHNE eigenen History-Schritt: `historyPast` trägt bereits den
    // Stand vor dem Verbinden — ein Undo nimmt Verbinden UND Strukturieren
    // zusammen zurück (ADR 0018: Positionen sind das Ergebnis dieser Schicht).
    set((state) => ({
      nodes: carryCurrentSelection([...structuredNodes], latest.nodes),
      edges: carryCurrentSelection([...result.edges], latest.edges),
      electricalRevision: state.electricalRevision + 1,
      contentRevision: (state.contentRevision ?? 0) + 1,
      saveRevision: (state.saveRevision ?? 0) + 1,
      isLayoutPending: false,
      autoStructurePending: false,
      templateStructurePending: false,
    }));

    requestAutoFit({ since: layoutSince });
  },
  onLayout: () => {
    if (get().readOnlyShare) return;
    // Synchroner Lauf: überholt einen offenen asynchronen Auftrag.
    const mySeq = ++layoutV2Seq;
    const initialState = get();
    const wasUnmodifiedStarter =
      initialState.viewMode !== 'water' &&
      isStarterPlan(initialState.nodes, initialState.edges, {
        layoutPending: initialState.templateStructurePending,
      });
    // Wie bei onLayoutV2: Das Aufräumen erledigt die Auto-Wire-Struktur mit.
    if (initialState.autoStructurePending || initialState.templateStructurePending)
      set({ autoStructurePending: false, templateStructurePending: false });
    const { viewMode, nodes, edges, waterNodes, waterEdges } = get();
    if (viewMode !== 'water') {
      const locked = lockedElectricalEdges(edges);
      if (locked.length > 0) {
        for (const edge of locked) reportLockedMutation(get(), edge, 'layout');
        set({ isLayoutPending: false });
        return;
      }
    }
    if (viewMode === 'water') {
      const { nodes: layoutedNodes, edges: layoutedEdges } = getLayoutedElements(
        waterNodes,
        waterEdges,
        'LR'
      );
      set((state) =>
        withHistory(state, {
          waterNodes: [...layoutedNodes],
          waterEdges: [...layoutedEdges],
          contentRevision: (state.contentRevision ?? 0) + 1,
          isLayoutPending: true,
        })
      );
    } else {
      const { nodes: layoutedNodes, edges: layoutedEdges } = getLayoutedElements(nodes, edges, 'LR');
      const anchoredNodes = wasUnmodifiedStarter
        ? stampStarterAutoLayoutAnchor(layoutedNodes)
        : clearStarterAutoLayoutAnchor(layoutedNodes);
      set((state) =>
        withHistory(state, {
          nodes: [...anchoredNodes],
          edges: [...layoutedEdges],
          electricalRevision: state.electricalRevision + 1,
          contentRevision: (state.contentRevision ?? 0) + 1,
          isLayoutPending: true,
        })
      );
    }
    // Nur der eigene Lauf beendet das Pending-Flag. Ein inzwischen gestarteter
    // neuerer Auftrag behält es (AP-1: keine Pending-Flags eines neueren Laufs löschen).
    const clearOwnPending = (): void => {
      if (mySeq === layoutV2Seq) set({ isLayoutPending: false });
    };
    requestAutoFit();
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        window.setTimeout(clearOwnPending, 300);
      });
    } else {
      clearOwnPending();
    }
  },
  /**
   * Lädt eine offizielle Vorlage — und zwar so, wie sie nach
   * „Automatisch verbinden“ aussieht.
   *
   * Warum der Umweg über AutoWire: Die Vorlagen in `components/planner/templates.ts`
   * beschreiben die logische Stückliste (Bauteile, Nutzerleitungen, feste
   * Startpositionen). „Automatisch verbinden“ ergänzt danach Bauteile (Smart
   * Shunt, fehlende Schienen, Rückleitungen), setzt Sicherungen/Querschnitte
   * nach dem bestehenden Modell und strukturiert den Plan per ELK neu. Genau
   * das erwartet der Nutzer von einer fertigen Vorlage — heute änderte sich die
   * Anordnung beim ersten Klick auf „Automatisch verbinden“ (Ist-Befund
   * 2026-11-10). Deshalb läuft dieselbe Funktion, kein zweiter Pfad, keine
   * zweiten Positionszahlen in `templates.ts`.
   *
   * Der Review-Dialog bleibt aus: Eine Vorlage ist das Produktversprechen
   * „fertig verkabelt“, sie fragt nicht nach ihren eigenen Ergänzungen. Die
   * ELK-Struktur wartet wie bei `autoWireSystem` auf gemessene Kartenmaße
   * (`templateStructurePending` → `structureAutoWiring` im Canvas).
   *
   * Rückgabe `false`, wenn die Vorlage unbekannt ist oder wegen fixierter
   * Leitungen nicht ersetzt werden durfte — der Aufrufer meldet das.
   */
  applyTemplate: (templateId: string, options): boolean => {
    if (get().readOnlyShare) return false;
    const template = TEMPLATES_DICT[templateId];
    if (!template) return false;
    const current = get();
    const templateNodes = nodesWithUniqueDesignators(template.nodes);
    const templateEdges = [...template.edges] as Edge<CableEdgeData>[];
    const lockedMutations = lockedEdgeMutations(current.nodes, current.edges, templateNodes, templateEdges);
    if (lockedMutations.length > 0) {
      for (const mutation of lockedMutations) {
        reportLockedMutation(current, mutation.edge, 'replace-plan', mutation.nodeId);
      }
      return false;
    }

    const nextVehicleTemplateId =
      options && 'vehicleTemplateId' in options
        ? (options.vehicleTemplateId ?? null)
        : current.vehicleTemplateId;

    // Derselbe Pfad wie „Automatisch verbinden“: `performAutoWiring` prüft
    // den Graphen und ergänzt ihn; danach gilt der Vorschlag als übernommen
    // (hier ohne Dialog, weil es eine offizielle Vorlage ist).
    const wired = performAutoWiring(templateNodes, templateEdges, {
      vehicleTemplateId: nextVehicleTemplateId,
    });

    // Eine neue Vorlage überholt einen laufenden Strukturierungs-/Layout-Auftrag:
    // dessen Ergebnis gehört zum ersetzten Plan (AP-1). Der Canvas startet den
    // neuen Lauf, sobald `isLayoutPending` zurückfällt (siehe FlowCanvas).
    ++layoutV2Seq;
    set((state) =>
      withHistory(state, {
        isLayoutPending: false,
        viewMode: 'electric',
        planView: state.planView === 'circuits' ? 'detail' : state.planView,
        nodes: wired ? wired.nodes : templateNodes,
        edges: wired ? wired.edges : templateEdges,
        vehicleTemplateId: nextVehicleTemplateId,
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
        ...(wired ? { autoWireReport: wired.report } : {}),
        // Wasserbewusst NICHT zurücksetzen: die Templates beschreiben nur
        // den Elektrikplan. Ein stiller Kollateralschaden auf waterNodes/
        // waterEdges war Datenverlust (nur über Undo erkennbar zurückholbar).
        selectedNodes: [],
        selectedEdges: [],
        // Eine offene (alte) Automatik-Anforderung gehört zum ersetzten Plan;
        // die neue ELK-Struktur der Vorlage wird hier angefordert.
        autoStructurePending: false,
        templateStructurePending: wired !== null,
        activeTemplateId: templateId,
      })
    );

    // „Fertig verkabelt“ ist erst wahr, wenn ELK mit gemessenen Karten gelaufen
    // ist. Der Canvas startet den Lauf; ohne ihn bleibt die Rohposition aus
    // `templates.ts` stehen und der nächste Klick auf „Automatisch verbinden“
    // würde den Plan trotzdem verschieben.
    return true;
  },
  applyCustomPlan: (nodes, options): boolean => {
    if (get().readOnlyShare) return false;
    if (nodes.length === 0) return false;
    const current = get();
    const planNodes = nodesWithUniqueDesignators(nodes);
    const lockedMutations = lockedEdgeMutations(current.nodes, current.edges, planNodes, []);
    if (lockedMutations.length > 0) {
      for (const mutation of lockedMutations) {
        reportLockedMutation(current, mutation.edge, 'replace-plan', mutation.nodeId);
      }
      return false;
    }

    const nextVehicleTemplateId =
      options && 'vehicleTemplateId' in options
        ? (options.vehicleTemplateId ?? null)
        : current.vehicleTemplateId;

    if (options?.edges) {
      const prebuiltEdges = options.edges.map((edge) => {
        const normalizedType = normalizeCableEdgeType(edge.type);
        return normalizedType === edge.type ? edge : { ...edge, type: normalizedType };
      });
      ++layoutV2Seq;
      set((state) =>
        withHistory(state, {
          isLayoutPending: false,
          viewMode: 'electric',
          planView: state.planView === 'circuits' ? 'detail' : state.planView,
          nodes: planNodes,
          edges: prebuiltEdges,
          vehicleTemplateId: nextVehicleTemplateId,
          electricalRevision: state.electricalRevision + 1,
          contentRevision: (state.contentRevision ?? 0) + 1,
          selectedNodes: [],
          selectedEdges: [],
          autoStructurePending: false,
          templateStructurePending: prebuiltEdges.length > 0,
          activeTemplateId: null,
        })
      );
      return true;
    }

    const wired = performAutoWiring(planNodes, [], { vehicleTemplateId: nextVehicleTemplateId });
    ++layoutV2Seq;
    set((state) =>
      withHistory(state, {
        isLayoutPending: false,
        viewMode: 'electric',
        planView: state.planView === 'circuits' ? 'detail' : state.planView,
        nodes: wired ? wired.nodes : planNodes,
        edges: wired ? wired.edges : [],
        vehicleTemplateId: nextVehicleTemplateId,
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
        ...(wired ? { autoWireReport: wired.report } : {}),
        selectedNodes: [],
        selectedEdges: [],
        autoStructurePending: false,
        templateStructurePending: wired !== null,
        activeTemplateId: null,
      })
    );
    return true;
  },
  onDrop: (event, screenToFlowPosition) => {
    event.preventDefault();
    if (get().readOnlyShare) return;

    const type = event.dataTransfer.getData('application/reactflow');
    const label = event.dataTransfer.getData('application/reactflow-label');
    const wattsStr = event.dataTransfer.getData('application/reactflow-watts');
    const dataStr = event.dataTransfer.getData('application/reactflow-data');

    if (typeof type === 'undefined' || !type) {
      return;
    }

    let parsedData: NodeDataPatch | undefined;
    if (dataStr) {
      try {
        const raw: unknown = JSON.parse(dataStr);
        if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
          parsedData = raw as NodeDataPatch;
        }
      } catch {
        // Ignoriere ungültiges JSON aus externem Drag-Transfer.
      }
    }

    const position = screenToFlowPosition({
      x: event.clientX,
      y: event.clientY,
    });

    const watts = wattsStr ? Number(wattsStr) : undefined;
    const freePos = freePositionFor(get(), type, position);
    if (parsedData) {
      get().addNode(type, label, freePos, watts, parsedData);
    } else {
      get().addNode(type, label, freePos, watts);
    }
  },
  onCustomDrop: (event, screenToFlowPosition) => {
    if (get().readOnlyShare) return;
    // AUDIT T1: `event as CustomEvent` ist `CustomEvent<any>` — damit liefen
    // Typ, Label und Watts ungeprüft als `any` in `addNode`. Das Event kommt
    // von einer DOM-Grenze (components/sidebar/drag.ts dispatcht es), also
    // wird die Detail-Form hier geprüft statt vorausgesetzt. Ein Drop ohne
    // verwertbaren Typ legt keinen Knoten an (wie `onDrop` oben).
    const detail = (event as CustomEvent<unknown>).detail as
      | {
          clientX?: unknown;
          clientY?: unknown;
          type?: unknown;
          label?: unknown;
          watts?: unknown;
          data?: unknown;
        }
      | undefined;
    const clientX = Number(detail?.clientX);
    const clientY = Number(detail?.clientY);
    const type = typeof detail?.type === 'string' ? detail.type : '';
    if (type === '' || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
    const label = typeof detail?.label === 'string' && detail.label !== '' ? detail.label : type;
    const watts =
      typeof detail?.watts === 'number' && Number.isFinite(detail.watts) ? detail.watts : undefined;
    const initialData =
      typeof detail?.data === 'object' && detail.data !== null && !Array.isArray(detail.data)
        ? (detail.data as NodeDataPatch)
        : undefined;

    const position = screenToFlowPosition({
      x: clientX,
      y: clientY,
    });

    const freePos = freePositionFor(get(), type, position);
    if (initialData) {
      get().addNode(type, label, freePos, watts, initialData);
    } else {
      get().addNode(type, label, freePos, watts);
    }
  },
  addNode: (
    type,
    label,
    position,
    watts?: number,
    initialData?: NodeDataPatch,
    options?: { select?: boolean }
  ) => {
    if (get().readOnlyShare) return;
    // Nachtest 2026-10-16: „Überlappung neuer Teile“ — der freie Drop legte
    // das Bauteil exakt auf ein vorhandenes; nur der Tipp-Zusatz über die
    // Canvas-Mitte wich Kollisionen aus. Jetzt gilt dieselbe Regel für
    // jeden Zugang (Drop, Tipp, Tastatur): freie Stelle bleibt, Treffer
    // sucht die nächste freie Rasterposition.
    const shouldSelect = options?.select ?? true;
    const domainNodes = get().viewMode === 'water' ? get().waterNodes : get().nodes;
    const candidate = { id: 'new-component', type, data: {}, position } as Node;
    const freePosition =
      collidingNodeIds(candidate, domainNodes as Node[]).length === 0
        ? position
        : findNearestFreePosition(candidate, domainNodes as Node[]);

    const sanitizedInitial = initialData
      ? sanitizeNodeDataBySchema(type, initialData as Record<string, unknown>).data
      : undefined;

    const newNode: Node = {
      id: `${type}-${newEntityId()}`,
      type,
      position: freePosition,
      ...(shouldSelect ? { selected: true } : {}),
      data: {
        ...sanitizedInitial,
        label,
        ...(watts !== undefined ? { watts } : {}),
      },
    };

    const resolvedWatts =
      watts ?? (typeof sanitizedInitial?.watts === 'number' ? sanitizedInitial.watts : undefined);
    const hasPresetId =
      typeof sanitizedInitial?.presetId === 'string' && sanitizedInitial.presetId.trim() !== '';
    const defaults = getPlacementDefaults(type, sanitizedInitial, resolvedWatts);
    if (defaults) {
      if (type === 'busbar' && !hasPresetId) {
        const inferredRole = busbarRoleOf({ ...newNode.data, label });
        newNode.data = {
          ...defaults,
          ...(inferredRole !== 'unknown' ? { role: inferredRole } : {}),
          ...newNode.data,
        };
      } else {
        newNode.data = { ...defaults, ...newNode.data };
      }
    }

    const { viewMode } = get();
    if (viewMode === 'water') {
      set((state) => {
        if (!shouldSelect) {
          return withHistory(state, {
            waterNodes: nodesWithUniqueDesignators(state.waterNodes.concat(newNode)),
            contentRevision: (state.contentRevision ?? 0) + 1,
          });
        }
        const waterNodes = nodesWithUniqueDesignators(withoutSelection(state.waterNodes).concat(newNode));
        const waterEdges = withoutSelection(state.waterEdges);
        const addedNode = waterNodes[waterNodes.length - 1] ?? newNode;
        return withHistory(state, {
          waterNodes,
          waterEdges,
          contentRevision: (state.contentRevision ?? 0) + 1,
          selectedNodes: [addedNode],
          selectedEdges: state.selectedEdges.length === 0 ? state.selectedEdges : [],
        });
      });
    } else {
      set((state) => {
        if (!shouldSelect) {
          const nodes = nodesWithUniqueDesignators(state.nodes.concat(newNode));
          return withHistory(state, {
            nodes,
            electricalRevision: state.electricalRevision + 1,
            contentRevision: (state.contentRevision ?? 0) + 1,
          });
        }
        const nodes = nodesWithUniqueDesignators(withoutSelection(state.nodes).concat(newNode));
        const edges = withoutSelection(state.edges);
        const addedNode = nodes[nodes.length - 1] ?? newNode;
        return withHistory(state, {
          nodes,
          edges,
          electricalRevision: state.electricalRevision + 1,
          contentRevision: (state.contentRevision ?? 0) + 1,
          selectedNodes: [addedNode],
          selectedEdges: state.selectedEdges.length === 0 ? state.selectedEdges : [],
        });
      });
    }
  },
  applySizingHandoff: (handoff, fallbackCalculatedSolarWatts = 0, options) => {
    if (get().readOnlyShare) {
      return {
        appliedCount: 0,
        updatedNodeIds: [],
        createdNodeIds: [],
        updatedEdgeIds: [],
        undersizedMppt: [],
        voltageConflict: false,
        appliedVoltagePolicy: null,
        preservedVehicleId: null,
        cableSkippedExceedsStandardRange: false,
        adjustedFuseEdges: [],
      };
    }
    const currentNodes = get().nodes;
    const currentEdges = get().edges;
    const schematicVoltageV = currentNodes.length > 0 ? Number(getSystemVoltage(currentNodes)) : null;
    const resolved = resolveSizingHandoffForSchematic(handoff, schematicVoltageV, options?.voltagePolicy);
    const {
      voltageCompatibility: voltageCheck,
      appliedVoltagePolicy,
      shouldConvertVoltage,
      keptSchematicVoltageV: keptSchematicVoltage,
    } = resolved;

    let nextNodes = [...currentNodes];
    let nextEdges = currentEdges;
    const updatedNodeIds: string[] = [];
    const createdNodeIds: string[] = [];
    const updatedEdgeIds: string[] = [];
    let cableSkippedExceedsStandardRange = false;
    const adjustedFuseEdges: Array<{
      edgeId: string;
      previousFuseSize: number | null;
      nextFuseSize: number;
      clamped: boolean;
    }> = [];

    const buildElectricNode = (
      type: string,
      label: string,
      desiredPosition: { x: number; y: number },
      extraData: Record<string, unknown>
    ): Node => {
      const candidate = { id: 'new-component', type, data: {}, position: desiredPosition } as Node;
      const freePosition =
        collidingNodeIds(candidate, nextNodes as Node[]).length === 0
          ? desiredPosition
          : findNearestFreePosition(candidate, nextNodes as Node[]);
      const newNode: Node = {
        id: `${type}-${newEntityId()}`,
        type,
        position: freePosition,
        data: { label, ...extraData },
      };
      return newNode;
    };

    const preferPowerstationTarget = options?.powerstationTarget !== 'discrete';
    const existingPowerstation = nextNodes.find((n) => n.type === 'powerstation');
    const existingHouseBatteryBefore = nextNodes.find(
      (n) => n.type === 'battery' && n.data?.role !== 'starter'
    );
    const existingInverterBefore = nextNodes.find((n) => n.type === 'inverter');
    const targetPowerstationForBattery = Boolean(
      resolved.battery && !existingHouseBatteryBefore && preferPowerstationTarget && existingPowerstation
    );
    const targetPowerstationForInverter = Boolean(
      handoff.inverter && !existingInverterBefore && preferPowerstationTarget && existingPowerstation
    );
    let powerstationUpdated = false;
    const recordUpdatedNode = (nodeId: string) => {
      if (!updatedNodeIds.includes(nodeId)) {
        updatedNodeIds.push(nodeId);
      }
    };
    const presetLabelFor = (data: Record<string, unknown> | undefined): string | undefined => {
      const presetId = typeof data?.presetId === 'string' ? data.presetId.trim() : '';
      if (!presetId) return undefined;
      return resolveHardwarePreset(presetId)?.label;
    };

    if (resolved.battery) {
      const { effectiveNominalAh, chemistry, nextNodeVoltageV, newNodeVoltageV } = resolved.battery;
      const existingBattery = nextNodes.find((n) => n.type === 'battery' && n.data?.role !== 'starter');
      if (existingBattery) {
        const currentData = existingBattery.data as Record<string, unknown> | undefined;
        const primaryChanged = hasPrimarySizingChanged('battery', currentData, {
          capacity: effectiveNominalAh,
          chemistry,
          ...(nextNodeVoltageV !== undefined ? { nominalVoltage: nextNodeVoltageV } : {}),
        });
        const shouldWriteVoltage =
          nextNodeVoltageV !== undefined && (primaryChanged || currentData?.nominalVoltage === undefined);
        const { patch } = buildSizingHandoffPresetResetPatch({
          nodeType: 'battery',
          currentData,
          handoffPatch: {
            capacity: effectiveNominalAh,
            chemistry,
            ...(shouldWriteVoltage ? { nominalVoltage: nextNodeVoltageV } : {}),
          },
          primarySizingChanged: primaryChanged,
          preservedKeys: nextNodeVoltageV === undefined ? ['nominalVoltage'] : undefined,
          previousPresetLabel: presetLabelFor(currentData),
          fallbackLabel: 'Aufbaubatterie',
        });
        nextNodes = nextNodes.map((n) =>
          n.id === existingBattery.id
            ? {
                ...n,
                data: {
                  ...n.data,
                  ...patch,
                },
              }
            : n
        );
        recordUpdatedNode(existingBattery.id);
      } else if (targetPowerstationForBattery && existingPowerstation) {
        const currentData = existingPowerstation.data as Record<string, unknown> | undefined;
        const nextCapacityWh = batteryHandoffCapacityWh(resolved.battery);
        const primaryValues: PrimarySizingValues = {
          capacityWh: nextCapacityWh,
          chemistry,
          ...(shouldConvertVoltage && nextNodeVoltageV !== undefined
            ? { nominalVoltage: nextNodeVoltageV }
            : {}),
        };
        const handoffPatch: Record<string, unknown> = {
          capacityWh: nextCapacityWh,
          chemistry,
          ...(shouldConvertVoltage && nextNodeVoltageV !== undefined
            ? { nominalVoltage: nextNodeVoltageV }
            : {}),
        };
        if (targetPowerstationForInverter && handoff.inverter) {
          primaryValues.continuousPower = handoff.inverter.continuousWatts;
          primaryValues.surgePower = handoff.inverter.peakSurgeWatts;
          handoffPatch.continuousPower = handoff.inverter.continuousWatts;
          handoffPatch.watts = handoff.inverter.continuousWatts;
          handoffPatch.surgePower = handoff.inverter.peakSurgeWatts;
          if (shouldConvertVoltage) {
            primaryValues.nominalVoltage = handoff.inverter.systemVoltageV;
            handoffPatch.nominalVoltage = handoff.inverter.systemVoltageV;
          }
        }
        const primaryChanged = hasPrimarySizingChanged('powerstation', currentData, primaryValues);
        const { patch } = buildSizingHandoffPresetResetPatch({
          nodeType: 'powerstation',
          currentData,
          handoffPatch,
          primarySizingChanged: primaryChanged,
          previousPresetLabel: presetLabelFor(currentData),
          fallbackLabel: 'Powerstation',
        });
        nextNodes = nextNodes.map((n) =>
          n.id === existingPowerstation.id
            ? {
                ...n,
                data: {
                  ...n.data,
                  ...patch,
                },
              }
            : n
        );
        powerstationUpdated = true;
        recordUpdatedNode(existingPowerstation.id);
      } else {
        const created = buildElectricNode(
          'battery',
          'Aufbaubatterie',
          { x: 100, y: 200 },
          {
            capacity: effectiveNominalAh,
            chemistry,
            nominalVoltage: newNodeVoltageV,
            role: 'house',
          }
        );
        nextNodes = nextNodes.concat(created);
        createdNodeIds.push(created.id);
      }
    }

    const solarTarget = effectiveSolarHandoff(handoff, fallbackCalculatedSolarWatts);
    const preservedVehicleId =
      solarTarget?.vehicleId && vehicleTemplates.some((v) => v.id === solarTarget.vehicleId)
        ? solarTarget.vehicleId
        : null;
    if (solarTarget) {
      const existingSolarNode =
        nextNodes.find((n) => n.type === 'solar') ?? nextNodes.find((n) => n.type === 'roofSolar');
      const solarResolution = resolveSolarHandoffTarget(
        nextNodes,
        solarTarget.watts,
        presetLabelFor(existingSolarNode?.data as Record<string, unknown> | undefined)
      );
      if (solarResolution.targetNode) {
        const targetId = solarResolution.targetNode.id;
        nextNodes = nextNodes.map((n) =>
          n.id === targetId
            ? {
                ...n,
                data: {
                  ...n.data,
                  ...solarResolution.dataPatch,
                },
              }
            : n
        );
        updatedNodeIds.push(targetId);
      } else {
        const created = buildElectricNode(
          'solar',
          'Solarmodul',
          { x: 100, y: 40 },
          {
            watts: solarResolution.watts,
            vmp: solarResolution.vmp,
            amps: solarResolution.amps,
          }
        );
        nextNodes = nextNodes.concat(created);
        createdNodeIds.push(created.id);
      }
    }

    if (handoff.heater) {
      const heaterLabel = `Standheizung ${handoff.heater.heaterClassKw} kW`;
      const existingHeater = nextNodes.find((n) => isHeaterConsumerNode(n));
      if (existingHeater) {
        nextNodes = nextNodes.map((n) =>
          n.id === existingHeater.id
            ? {
                ...n,
                data: {
                  ...n.data,
                  label: heaterLabel,
                  watts: handoff.heater!.electricWatts,
                },
              }
            : n
        );
        updatedNodeIds.push(existingHeater.id);
      } else {
        const created = buildElectricNode(
          'consumer',
          heaterLabel,
          { x: 420, y: 200 },
          {
            watts: handoff.heater.electricWatts,
            hours: 4,
          }
        );
        nextNodes = nextNodes.concat(created);
        createdNodeIds.push(created.id);
      }
    }

    if (handoff.inverter) {
      const { continuousWatts, peakSurgeWatts, systemVoltageV } = handoff.inverter;
      const existingInverter = nextNodes.find((n) => n.type === 'inverter');
      const existingInverterVoltage =
        typeof existingInverter?.data?.nominalVoltage === 'number' &&
        Number.isFinite(existingInverter.data.nominalVoltage) &&
        existingInverter.data.nominalVoltage > 0
          ? existingInverter.data.nominalVoltage
          : typeof existingInverter?.data?.systemVoltageV === 'number' &&
              Number.isFinite(existingInverter.data.systemVoltageV) &&
              existingInverter.data.systemVoltageV > 0
            ? existingInverter.data.systemVoltageV
            : null;
      const nextInverterVoltage =
        voltageCheck.compatible || shouldConvertVoltage
          ? systemVoltageV
          : (existingInverterVoltage ?? keptSchematicVoltage);
      if (existingInverter) {
        const currentData = existingInverter.data as Record<string, unknown> | undefined;
        const currentLabel =
          typeof existingInverter.data?.label === 'string' ? existingInverter.data.label.trim() : '';
        const autoLabelMatch = currentLabel.match(/^(\d+(?:[.,]\d+)?)\s*W\s+(Inverter|Wechselrichter)$/i);
        const primaryChanged = hasPrimarySizingChanged('inverter', currentData, {
          continuousPower: continuousWatts,
          surgePower: peakSurgeWatts,
          nominalVoltage: nextInverterVoltage,
        });
        const { patch } = buildSizingHandoffPresetResetPatch({
          nodeType: 'inverter',
          currentData,
          handoffPatch: {
            ...(autoLabelMatch?.[2] ? { label: `${Math.round(continuousWatts)}W ${autoLabelMatch[2]}` } : {}),
            continuousPower: continuousWatts,
            watts: continuousWatts,
            surgePower: peakSurgeWatts,
            systemVoltageV: nextInverterVoltage,
            nominalVoltage: nextInverterVoltage,
          },
          primarySizingChanged: primaryChanged,
          previousPresetLabel: presetLabelFor(currentData),
          fallbackLabel: `${Math.round(continuousWatts)}W Wechselrichter`,
        });
        nextNodes = nextNodes.map((n) =>
          n.id === existingInverter.id
            ? {
                ...n,
                data: {
                  ...n.data,
                  ...patch,
                },
              }
            : n
        );
        recordUpdatedNode(existingInverter.id);
      } else if (targetPowerstationForInverter && existingPowerstation) {
        if (!powerstationUpdated) {
          const currentData = existingPowerstation.data as Record<string, unknown> | undefined;
          const primaryChanged = hasPrimarySizingChanged('powerstation', currentData, {
            continuousPower: continuousWatts,
            surgePower: peakSurgeWatts,
            ...(shouldConvertVoltage ? { nominalVoltage: nextInverterVoltage } : {}),
          });
          const { patch } = buildSizingHandoffPresetResetPatch({
            nodeType: 'powerstation',
            currentData,
            handoffPatch: {
              continuousPower: continuousWatts,
              watts: continuousWatts,
              surgePower: peakSurgeWatts,
              ...(shouldConvertVoltage ? { nominalVoltage: nextInverterVoltage } : {}),
            },
            primarySizingChanged: primaryChanged,
            previousPresetLabel: presetLabelFor(currentData),
            fallbackLabel: 'Powerstation',
          });
          nextNodes = nextNodes.map((n) =>
            n.id === existingPowerstation.id
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    ...patch,
                  },
                }
              : n
          );
          recordUpdatedNode(existingPowerstation.id);
        }
      } else {
        const created = buildElectricNode(
          'inverter',
          `${Math.round(continuousWatts)}W Wechselrichter`,
          { x: 680, y: 440 },
          {
            continuousPower: continuousWatts,
            watts: continuousWatts,
            surgePower: peakSurgeWatts,
            systemVoltageV: nextInverterVoltage,
            nominalVoltage: nextInverterVoltage,
          }
        );
        nextNodes = nextNodes.concat(created);
        createdNodeIds.push(created.id);
      }
    }

    if (handoff.ladebooster) {
      const sizedAmps = Math.round(handoff.ladebooster.sizedCurrentA);
      const rawDriveHours = handoff.ladebooster.driveHours;
      const validDriveHours =
        typeof rawDriveHours === 'number' &&
        Number.isFinite(rawDriveHours) &&
        rawDriveHours >= 0 &&
        rawDriveHours <= 24
          ? rawDriveHours
          : undefined;
      const existingBooster = nextNodes.find((n) => n.type === 'dcdcCharger');
      if (existingBooster) {
        const currentData = existingBooster.data as Record<string, unknown> | undefined;
        const currentLabel =
          typeof existingBooster.data?.label === 'string' ? existingBooster.data.label.trim() : '';
        const isAutoBoosterLabel = /^Ladebooster\s+\d+(?:[.,]\d+)?\s*A$/i.test(currentLabel);
        const primaryChanged = hasPrimarySizingChanged('dcdcCharger', currentData, { amps: sizedAmps });
        const { patch } = buildSizingHandoffPresetResetPatch({
          nodeType: 'dcdcCharger',
          currentData,
          handoffPatch: {
            ...(isAutoBoosterLabel ? { label: `Ladebooster ${sizedAmps} A` } : {}),
            amps: sizedAmps,
            ...(validDriveHours !== undefined ? { hours: validDriveHours } : {}),
          },
          primarySizingChanged: primaryChanged,
          previousPresetLabel: presetLabelFor(currentData),
          fallbackLabel: `Ladebooster ${sizedAmps} A`,
        });
        nextNodes = nextNodes.map((n) =>
          n.id === existingBooster.id
            ? {
                ...n,
                data: {
                  ...n.data,
                  ...patch,
                },
              }
            : n
        );
        updatedNodeIds.push(existingBooster.id);
      } else {
        const created = buildElectricNode(
          'dcdcCharger',
          `Ladebooster ${sizedAmps} A`,
          { x: 260, y: 40 },
          {
            amps: sizedAmps,
            efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.dcdcCharger,
            ...(validDriveHours !== undefined ? { hours: validDriveHours } : {}),
          }
        );
        nextNodes = nextNodes.concat(created);
        createdNodeIds.push(created.id);
      }
    }

    // Ausdrücklich bestätigte Spannungsumstellung: übrige kompatible
    // Aufbaubatterien und Wechselrichter im selben Undo-Schritt angleichen
    // (Starterbatterien bleiben unberührt bei 12 V).
    if (shouldConvertVoltage && voltageCheck.targetVoltageV !== null) {
      const targetV = voltageCheck.targetVoltageV;
      nextNodes = nextNodes.map((n) => {
        if (n.type === 'battery' && n.data?.role !== 'starter') {
          if (n.data?.nominalVoltage === targetV) return n;
          if (!updatedNodeIds.includes(n.id) && !createdNodeIds.includes(n.id)) {
            updatedNodeIds.push(n.id);
          }
          const currentData = n.data as Record<string, unknown> | undefined;
          const primaryChanged = hasPrimarySizingChanged('battery', currentData, {
            nominalVoltage: targetV,
          });
          const { patch } = buildSizingHandoffPresetResetPatch({
            nodeType: 'battery',
            currentData,
            handoffPatch: { nominalVoltage: targetV },
            primarySizingChanged: primaryChanged,
            preservedKeys: ['capacity', 'chemistry'],
            previousPresetLabel: presetLabelFor(currentData),
            fallbackLabel: 'Aufbaubatterie',
          });
          return {
            ...n,
            data: {
              ...n.data,
              ...patch,
            },
          };
        }
        if (n.type === 'inverter') {
          if (n.data?.systemVoltageV === targetV && n.data?.nominalVoltage === targetV) return n;
          if (!updatedNodeIds.includes(n.id) && !createdNodeIds.includes(n.id)) {
            updatedNodeIds.push(n.id);
          }
          const currentData = n.data as Record<string, unknown> | undefined;
          const primaryChanged = hasPrimarySizingChanged('inverter', currentData, {
            nominalVoltage: targetV,
          });
          const { patch } = buildSizingHandoffPresetResetPatch({
            nodeType: 'inverter',
            currentData,
            handoffPatch: {
              systemVoltageV: targetV,
              nominalVoltage: targetV,
            },
            primarySizingChanged: primaryChanged,
            preservedKeys: ['continuousPower', 'watts', 'surgePower'],
            previousPresetLabel: presetLabelFor(currentData),
            fallbackLabel: 'Wechselrichter',
          });
          return {
            ...n,
            data: {
              ...n.data,
              ...patch,
            },
          };
        }
        return n;
      });
    }

    if (createdNodeIds.length > 0) {
      nextNodes = nodesWithUniqueDesignators(nextNodes);
    }

    const resolvedCable = resolved.cable;
    const targetEdgeId = options?.targetEdgeId ?? null;
    if (resolvedCable && targetEdgeId) {
      const eligibleIds = new Set(listEligibleDcCableEdges(currentEdges, currentNodes).map((e) => e.id));
      if (eligibleIds.has(targetEdgeId)) {
        if (resolvedCable.exceedsStandardRange || resolvedCable.crossSectionMm2 === null) {
          cableSkippedExceedsStandardRange = true;
          const warningVoltageV = resolvedCable.recomputed
            ? keptSchematicVoltage
            : (resolvedCable.effectiveVoltageV ?? keptSchematicVoltage);
          get().addPlannerError(
            createPlannerError({
              code: 'CABLE_OVERLOAD',
              severity: 'warning',
              category: 'cable',
              edgeIds: [targetEdgeId],
              message: `Kabelübergabe übersprungen: Bei ${warningVoltageV} V überschreitet die Leitung (${resolvedCable.currentA} A, ${resolvedCable.lengthM} m) die ${MAX_STANDARD_CROSS_SECTION_MM2}-mm²-Normreihe.`,
              explanation: resolvedCable.recomputed
                ? `Die Neuberechnung des Kabelquerschnitts für die beibehaltene Bordnetzspannung erfordert mehr als die größte modellierte Normgröße (${MAX_STANDARD_CROSS_SECTION_MM2} mm²). Die Zielkante wurde daher nicht verändert.`
                : `Die übergebene Leitung erfordert mehr als die größte modellierte Normgröße (${MAX_STANDARD_CROSS_SECTION_MM2} mm²). Die Zielkante wurde daher nicht verändert.`,
              suggestedFix:
                'Leitung aufteilen, Strecke verkürzen oder den Schaltplan auf die höhere Spannungsebene umstellen.',
              details: {
                currentA: resolvedCable.currentA,
                lengthM: resolvedCable.lengthM,
                schematicVoltageV: warningVoltageV,
                requiredCrossSectionMm2: resolvedCable.requiredCrossSectionMm2,
              },
            })
          );
        } else {
          const nextCrossSectionMm2 = resolvedCable.crossSectionMm2;
          const targetEdge = currentEdges.find((edge) => edge.id === targetEdgeId);
          const fuseUpdate = resolveEdgeFuseUpdate(targetEdge?.data?.fuseSize, resolvedCable);
          nextEdges = currentEdges.map((edge) =>
            edge.id === targetEdgeId
              ? {
                  ...edge,
                  data: {
                    ...edge.data,
                    crossSection: nextCrossSectionMm2,
                    ...(fuseUpdate.nextFuseSize !== null
                      ? {
                          fuseSize: fuseUpdate.nextFuseSize,
                          ...(fuseUpdate.changed ? { i2A: undefined } : {}),
                        }
                      : {}),
                  },
                }
              : edge
          );
          updatedEdgeIds.push(targetEdgeId);
          if (fuseUpdate.changed && fuseUpdate.nextFuseSize !== null) {
            adjustedFuseEdges.push({
              edgeId: targetEdgeId,
              previousFuseSize: fuseUpdate.previousFuseSize,
              nextFuseSize: fuseUpdate.nextFuseSize,
              clamped: fuseUpdate.clamped,
            });
          }
        }
      }
    }

    const solarScenarioPatch: Partial<PlannerState> = handoff.solar
      ? {
          season: handoff.solar.winterDesign ? 'winter' : 'summer',
          ...(isSolarRegionId(handoff.solar.regionId)
            ? { energyBalanceRegionId: handoff.solar.regionId }
            : {}),
          energyBalanceMonth: isSolarMonth(handoff.solar.month) ? handoff.solar.month : null,
        }
      : {};

    const statePatch: Partial<PlannerState> = {
      nodes: nextNodes,
      ...(updatedEdgeIds.length > 0 ? { edges: nextEdges } : {}),
      ...(preservedVehicleId !== null ? { vehicleTemplateId: preservedVehicleId } : {}),
      ...solarScenarioPatch,
    };
    set((state) => withHistoryIfChanged(state, withElectricalRevisionIfChanged(state, statePatch)));

    const undersizedMppt = solarTarget
      ? findUndersizedMpptControllers(nextNodes, solarTarget.watts, getSystemVoltage(nextNodes))
      : [];

    for (const finding of undersizedMppt) {
      get().addPlannerError(
        createPlannerError({
          code: 'COMPONENT_CURRENT_EXCEEDED',
          severity: 'warning',
          category: 'current',
          nodeIds: [finding.nodeId],
          message: `${finding.label} (${finding.ratedAmps} A) ist für ${solarTarget!.watts} W Solarleistung unterdimensioniert (mind. ${finding.requiredAmps} A erforderlich).`,
          explanation:
            'Die übernommene Solarleistung erzeugt mehr Ladestrom, als der vorhandene MPPT-Laderegler verarbeiten kann.',
          suggestedFix: `MPPT-Laderegler im Inspector auf mindestens ${Math.ceil(finding.requiredAmps)} A anpassen.`,
          details: {
            solarWatts: solarTarget!.watts,
            ratedAmps: finding.ratedAmps,
            requiredAmps: finding.requiredAmps,
          },
        })
      );
    }

    return {
      appliedCount: updatedNodeIds.length + createdNodeIds.length + updatedEdgeIds.length,
      updatedNodeIds,
      createdNodeIds,
      updatedEdgeIds,
      undersizedMppt,
      voltageConflict: !voltageCheck.compatible,
      appliedVoltagePolicy,
      preservedVehicleId,
      cableSkippedExceedsStandardRange,
      adjustedFuseEdges,
    };
  },
  // ELK-Layout (Knotenpositionen, ADR 0018). Die Kabelgeometrie entsteht
  // danach reaktiv im globalen Routing-Pass (`CableRouteSync`), sobald sich
  // die Layout-Signatur ändert — hier wird bewusst nicht mehr geroutet.
  // ELK-`routes`/`junctions` werden nicht konsumiert (ADR 0014: die
  // Geometrie gehört exklusiv dem A*-Pass).
  onLayoutV2: async (): Promise<LayoutV2Outcome> => {
    if (get().readOnlyShare) return { applied: false, reason: 'read-only' };
    // Letzte Anfrage gewinnt: Jeder Aufruf überholt einen laufenden Auftrag.
    const mySeq = ++layoutV2Seq;
    // Nutzer-Generation beim Start (AP-2): ein Zoom während des Layouts gewinnt.
    const layoutSince = currentUserViewportGeneration();
    const initialState = get();
    const wasUnmodifiedStarter =
      initialState.viewMode !== 'water' &&
      isStarterPlan(initialState.nodes, initialState.edges, {
        layoutPending: initialState.templateStructurePending,
      });
    // Ein manuelles Layout erledigt die Struktur-Anforderung aus dem
    // Auto-Wire oder aus der Vorlagenladung mit: sonst liefe kurz danach ein
    // zweiter ELK-Pass über den bereits geordneten Plan.
    if (initialState.autoStructurePending || initialState.templateStructurePending)
      set({ autoStructurePending: false, templateStructurePending: false });
    const { viewMode, nodes, edges, waterNodes, waterEdges } = get();
    const sourceNodes = viewMode === 'water' ? waterNodes : nodes;
    const sourceEdges = viewMode === 'water' ? waterEdges : edges;
    if (sourceNodes.length === 0) {
      set({ isLayoutPending: false });
      return { applied: false, reason: 'empty' };
    }
    if (viewMode !== 'water') {
      const locked = lockedElectricalEdges(edges);
      if (locked.length > 0) {
        for (const edge of locked) reportLockedMutation(get(), edge, 'layout');
        set({ isLayoutPending: false });
        return { applied: false, reason: 'locked-edge' };
      }
    }

    // Ausgangszustand der betroffenen Domäne (Elektrik oder Wasser) festhalten.
    const baseline = captureLayoutBaseline(sourceNodes, sourceEdges);
    set({ isLayoutPending: true });
    let result: Awaited<ReturnType<typeof applyAdvancedLayout>>;
    try {
      result = await applyAdvancedLayout(sourceNodes, sourceEdges, 'LR');
    } catch {
      // ELK wirft kontrolliert (Timeout → Adapter fängt über den
      // Dagre-Fallback); landet doch etwas hier, sind beide Engines
      // gescheitert — das ist in der UI eine echte Fehlermeldung wert.
      if (mySeq === layoutV2Seq) {
        set({ isLayoutPending: false });
        return { applied: false, reason: 'error' };
      }
      return { applied: false, reason: 'stale' };
    }

    if (mySeq !== layoutV2Seq) {
      // Veraltetes Ergebnis (letzte Anfrage gewinnt): nicht schreiben,
      // Pending löscht der jüngere Lauf.
      return { applied: false, reason: 'stale' };
    }

    const latest = get();
    const latestSourceNodes = viewMode === 'water' ? latest.waterNodes : latest.nodes;
    const latestSourceEdges = viewMode === 'water' ? latest.waterEdges : latest.edges;
    if (!isLayoutBaselineCurrent(baseline, latestSourceNodes, latestSourceEdges)) {
      // Der Plan hat sich seit dem Start verändert (AP-1): Ergebnis verwerfen.
      // Kein Undo-Schritt, keine Überschreibung, und „Erfolg“ wird nicht gemeldet.
      set({ isLayoutPending: false });
      return { applied: false, reason: 'stale' };
    }

    const stillUnmodifiedStarter =
      wasUnmodifiedStarter &&
      latest.viewMode !== 'water' &&
      isStarterPlan(latest.nodes, latest.edges, { layoutPending: true });

    set((state) =>
      withHistory(
        state,
        viewMode === 'water'
          ? {
              waterNodes: carryCurrentSelection([...result.nodes], latest.waterNodes),
              waterEdges: carryCurrentSelection([...result.edges], latest.waterEdges),
              contentRevision: (state.contentRevision ?? 0) + 1,
              isLayoutPending: false,
            }
          : {
              nodes: carryCurrentSelection(
                stillUnmodifiedStarter
                  ? stampStarterAutoLayoutAnchor(result.nodes)
                  : clearStarterAutoLayoutAnchor(result.nodes),
                latest.nodes
              ),
              edges: carryCurrentSelection([...result.edges], latest.edges),
              electricalRevision: state.electricalRevision + 1,
              contentRevision: (state.contentRevision ?? 0) + 1,
              isLayoutPending: false,
            }
      )
    );
    // Genau EIN automatischer Einpass für dieses Layout (AP-2).
    requestAutoFit({ since: layoutSince });
    return { applied: true, engine: result.engine };
  },
  undo: () => {
    if (get().readOnlyShare) return;
    resetHistoryCoalescing();
    const current = get();
    const previous = current.historyPast[current.historyPast.length - 1];
    if (!previous) return;
    const mutations = lockedEdgeMutations(current.nodes, current.edges, previous.nodes, previous.edges, true);
    if (mutations.length > 0) {
      for (const mutation of mutations) {
        reportLockedMutation(current, mutation.edge, mutation.action, mutation.nodeId);
      }
      return;
    }
    set((state) => {
      const nextPast = state.historyPast.slice(0, -1);
      const nextFuture = [graphSnapshot(state), ...state.historyFuture].slice(0, HISTORY_LIMIT);
      return {
        ...previous,
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
        saveRevision: (state.saveRevision ?? 0) + 1,
        selectedNodes: [],
        selectedEdges: [],
        firstTappedHandle: null,
        historyPast: nextPast,
        historyFuture: nextFuture,
        canUndo: nextPast.length > 0,
        canRedo: true,
        // Ein Schritt zurück nimmt eine offene Struktur-Anforderung mit —
        // sonst ordnete ELK einen Plan, den es so nicht mehr gibt.
        autoStructurePending: false,
        templateStructurePending: false,
      };
    });
  },
  redo: () => {
    if (get().readOnlyShare) return;
    resetHistoryCoalescing();
    const current = get();
    const next = current.historyFuture[0];
    if (!next) return;
    const mutations = lockedEdgeMutations(current.nodes, current.edges, next.nodes, next.edges, true);
    if (mutations.length > 0) {
      for (const mutation of mutations) {
        reportLockedMutation(current, mutation.edge, mutation.action, mutation.nodeId);
      }
      return;
    }
    set((state) => {
      const nextPast = [...state.historyPast, graphSnapshot(state)].slice(-HISTORY_LIMIT);
      const nextFuture = state.historyFuture.slice(1);
      return {
        ...next,
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
        saveRevision: (state.saveRevision ?? 0) + 1,
        selectedNodes: [],
        selectedEdges: [],
        firstTappedHandle: null,
        historyPast: nextPast,
        historyFuture: nextFuture,
        canUndo: true,
        canRedo: nextFuture.length > 0,
        autoStructurePending: false,
        templateStructurePending: false,
      };
    });
  },
  clearPlan: () => {
    const current = get();
    if (current.readOnlyShare) return;
    const locked = lockedElectricalEdges(current.edges);
    if (locked.length > 0) {
      for (const edge of locked) reportLockedMutation(current, edge, 'replace-plan');
      return;
    }
    set((state) =>
      withHistory(state, {
        nodes: [],
        edges: [],
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
        waterNodes: [],
        waterEdges: [],
        selectedNodes: [],
        selectedEdges: [],
        firstTappedHandle: null,
        vehicleTemplateId: null,
        // Eine offene ELK-Strukturierung gehört zum gelöschten Plan.
        autoStructurePending: false,
        templateStructurePending: false,
        activeTemplateId: null,
      })
    );
  },
  importProject: (plan) => {
    const current = get();
    if (current.readOnlyShare) return false;
    const locked = lockedElectricalEdges(current.edges);
    if (locked.length > 0) {
      for (const edge of locked) reportLockedMutation(current, edge, 'replace-plan');
      return false;
    }
    set((state) => {
      const normalizedEdges = normalizeLegacyChargerEdges(plan.nodes, plan.edges);
      const normalizedNodes = pruneConduitNodes(nodesWithUniqueDesignators(plan.nodes), normalizedEdges);
      return withHistory(state, {
        nodes: normalizedNodes,
        edges: normalizedEdges,
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
        waterNodes: nodesWithUniqueDesignators(plan.waterNodes),
        waterEdges: plan.waterEdges,
        selectedNodes: [],
        selectedEdges: [],
        firstTappedHandle: null,
        // Eine offene ELK-Strukturierung gehört zum ersetzten Plan.
        autoStructurePending: false,
        templateStructurePending: false,
        activeTemplateId: null,
      });
    });
    // Jahreszeit, Solar-Szenario und Ansichtsmodus gehören zur Projektdatei, aber nicht zur
    // Graph-Historie: Sie werden nach dem undo-fähigen Graph-Austausch gesetzt.
    set({
      season: plan.season,
      viewMode: plan.viewMode,
      energyBalanceRegionId: isSolarRegionId(plan.energyBalanceRegionId)
        ? plan.energyBalanceRegionId
        : DEFAULT_SOLAR_REGION_ID,
      energyBalanceMonth: isSolarMonth(plan.energyBalanceMonth) ? plan.energyBalanceMonth : null,
    });
    return true;
  },
  calculatePathVoltageDrop: (targetNodeId, customNodes, customEdges) => {
    const edges = customEdges || get().edges;
    const nodes = customNodes || get().nodes;
    const signature = plannerGraphSignature(nodes, edges);

    let entry = pathDropCache.get(edges);
    if (!entry || entry.signature !== signature) {
      entry = { signature, nodes, map: new Map() };
      pathDropCache.set(edges, entry);
    }
    const cached = entry.map.get(targetNodeId);
    if (cached !== undefined) return cached;

    // Identische Logik wie die Auto-Wire-Dimensionierung (cumulativeDropAt):
    // Versorgungspfad (Batterie/Landstrom) bevorzugt, sonst bester Ladezweig.
    const sysVoltage = getSystemVoltage(nodes);
    const nodesMap = getNodeMap(nodes, []);
    const value = relevantCumulativeDrop(targetNodeId, nodesMap, edges, nodes, sysVoltage);
    entry.map.set(targetNodeId, value);
    return value;
  },
});
