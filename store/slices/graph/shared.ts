import type { Edge, Node } from '@xyflow/react';
import { createPlannerError } from '../../../lib/planner/plannerError';
import type { CableEdgeData, CableWaypoint } from '../../../lib/domain/cableEdgeData';
import { getMemoizedSingleLineProjection } from '../../../lib/domain/singleLineProjection';
import { isRouteLocked } from '../../../lib/electricalGraph/intent';
import { sameElements } from '../graphInternals';
import type { PlannerState } from '../types';

/**
 * AUDIT ROUTE-003 / ADR 0018: Letzte Anfrage gewinnt (P-6-Vertrag des
 * ELK-Runners, eine Ebene höher). Jede neue ELK-Layout-Anfrage nummeriert
 * sich hoch; ein veralteter Lauf schreibt nie in den Store und löscht
 * `isLayoutPending` nie vorzeitig — auch dann nicht, wenn er über den
 * Dagre-Fallback spät zurückkehrt.
 */
let layoutV2Seq = 0;

export function nextLayoutV2Seq(): number {
  layoutV2Seq += 1;
  return layoutV2Seq;
}

export function isLayoutV2SeqCurrent(seq: number): boolean {
  return seq === layoutV2Seq;
}

/**
 * Übernimmt die AKTUELLE Auswahl in ein Layout-Ergebnis (AP-1).
 *
 * Ein Lauf rechnet mit dem Stand seines Starts; die Auswahl ist aber keine
 * fachliche Größe und darf durch das Commit nicht auf einen alten Stand
 * zurückfallen. Verglichen wird pro Element-ID; Position, Daten und Kanten
 * stammen weiterhin aus dem Ergebnis.
 */
export function carryCurrentSelection<T extends { id: string; selected?: boolean }>(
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
 * Hängt `electricalRevision + 1` (bei Elektrik-Änderung) und `contentRevision + 1`
 * (bei Elektrik- oder Wasser-Änderung) nur dann an ein Update an, wenn sich die
 * jeweiligen Arrays tatsächlich geändert haben (Element-Identität). Dadurch bleibt
 * `withHistoryIfChanged` (Rule Q) für No-ops unverändert ein echter No-op.
 */
export function withElectricalRevisionIfChanged<T extends Partial<PlannerState>>(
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

export type LockedMutation = 'move' | 'delete' | 'replace' | 'layout' | 'replace-plan';

export function reportLockedMutation(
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

export const lockedElectricalEdges = (edges: readonly Edge<CableEdgeData>[]) => edges.filter(isRouteLocked);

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

export const validLockedWaypoints = (points: unknown): points is readonly CableWaypoint[] =>
  Array.isArray(points) && points.length >= 2 && points.every(isCableWaypoint);

export function isElectricSingleLineView(state: Pick<PlannerState, 'viewMode' | 'planView'>): boolean {
  return state.viewMode === 'electric' && state.planView === 'single-line';
}

export function resolveSingleLineBundleIds(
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

export function expandSingleLineEdgeIds(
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

export function lockedEdgeMutations(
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
