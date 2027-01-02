import type { Edge, Node } from '@xyflow/react';
import { isPresentationOnlyNode } from '../../../components/edges/utils/routableNodes';
import { nodesWithUniqueDesignators } from '../../../components/nodes/designatorModel';
import { PLANNER_SNAP_GRID } from '../../../components/planner/grid';
import { findNearestFreePosition } from '../../../components/planner/utils/collision';
import { getNodeLayoutSize } from '../../../components/planner/utils/layout';
import { pruneConduitNodes } from '../../../lib/conduitAssignments';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import { getMemoizedSingleLineProjection } from '../../../lib/domain/singleLineProjection';
import { isRouteLocked } from '../../../lib/electricalGraph/intent';
import { newEntityId } from '../../../lib/id';
import { stripInstanceScopedNodeData } from '../../../lib/nodeSchema';
import {
  computeAlignedPositions,
  computeDistributedPositions,
  type AlignMode,
  type AlignRect,
  type DistributeMode,
  type SnappedPosition,
} from '../../../lib/planner/alignDistribute';
import { formatLiveRegionMessage } from '../../../lib/planner/liveRegionMessage';
import { selectPlannerCapabilities } from '../../plannerCapabilities';
import { sameElements, withHistory } from '../graphInternals';
import type { GraphSlice } from '../graphSlice';
import { stripNodeMeasurement } from '../persistence';
import type { PlannerFlowNode, PlannerSlice, PlannerState } from '../types';
import {
  isElectricSingleLineView,
  lockedElectricalEdges,
  reportLockedMutation,
  resolveSingleLineBundleIds,
} from './shared';

export type SelectionClipboardSlice = Pick<
  GraphSlice,
  | 'onSelectionChange'
  | 'focusElement'
  | 'deleteSelected'
  | 'copySelected'
  | 'duplicateSelected'
  | 'pasteClipboard'
  | 'alignSelectedNodes'
  | 'distributeSelectedNodes'
>;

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

function clearSelection<T extends { selected?: boolean }>(items: T[]): T[] {
  let changed = false;
  const next = items.map((item) => {
    if (!item.selected) return item;
    changed = true;
    return { ...item, selected: false };
  });
  return changed ? next : items;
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
      waterEdges: clearSelection(state.waterEdges),
      selectedNodes: createdNodes,
      selectedEdges: [],
      contentRevision: (state.contentRevision ?? 0) + 1,
    });
  }
  return withHistory(state, {
    nodes: normalized,
    edges: clearSelection(state.edges),
    selectedNodes: createdNodes,
    selectedEdges: [],
    electricalRevision: state.electricalRevision + 1,
    contentRevision: (state.contentRevision ?? 0) + 1,
  });
}

const ALIGN_STATUS_LABEL: Record<AlignMode, string> = {
  left: 'links ausgerichtet',
  centerX: 'horizontal zentriert',
  right: 'rechts ausgerichtet',
  top: 'oben ausgerichtet',
  centerY: 'vertikal zentriert',
  bottom: 'unten ausgerichtet',
};

const DISTRIBUTE_STATUS_LABEL: Record<DistributeMode, string> = {
  horizontal: 'horizontal verteilt',
  vertical: 'vertikal verteilt',
};

function applyArrangedPositions(
  current: PlannerState,
  set: Parameters<PlannerSlice<SelectionClipboardSlice>>[0],
  isWater: boolean,
  domainNodes: PlannerFlowNode[],
  targets: Map<string, SnappedPosition>,
  actionLabel: string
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
  const blockedNodeIds = new Set<string>();
  const movedPositions = new Map<string, SnappedPosition>();

  for (const node of domainNodes) {
    const target = targets.get(node.id);
    if (!target) continue;
    if (target.x === node.position.x && target.y === node.position.y) continue;
    const protectingEdges = lockedByNode.get(node.id) ?? [];
    if (protectingEdges.length > 0) {
      blockedNodeIds.add(node.id);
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

  const arrangedCount = targets.size - blockedNodeIds.size;
  const countLabel = arrangedCount === 1 ? '1 Bauteil' : `${arrangedCount} Bauteile`;
  const baseMessage = `${countLabel} ${actionLabel}.`;

  set((state) => {
    const activeNodes = isWater ? state.waterNodes : state.nodes;
    const nextNodes = activeNodes.map((node) => {
      const nextPos = movedPositions.get(node.id);
      if (!nextPos) return node;
      return { ...node, position: nextPos };
    });
    const updatedById = new Map(nextNodes.map((node) => [node.id, node]));
    const nextSelectedNodes = state.selectedNodes.map((node) => updatedById.get(node.id) ?? node);
    const plannerMessage = {
      type: 'info' as const,
      message: formatLiveRegionMessage(baseMessage, state.plannerMessage?.message),
    };
    return withHistory(
      state,
      isWater
        ? { waterNodes: nextNodes, selectedNodes: nextSelectedNodes, plannerMessage }
        : { nodes: nextNodes, selectedNodes: nextSelectedNodes, plannerMessage }
    );
  });
}

export const createSelectionClipboardSlice: PlannerSlice<SelectionClipboardSlice> = (set, get) => ({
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
        const nodes = clearSelection(state.nodes);
        const waterNodes = clearSelection(state.waterNodes);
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
          sameElements(state.waterNodes, waterNodes) &&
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
          waterNodes: keepIfSame(state.waterNodes, waterNodes),
          selectedEdges: keepIfSame(state.selectedEdges, selectedEdges),
          selectedNodes,
        };
      }
      const nodes = withSelection(state.nodes, id);
      const waterNodes = withSelection(state.waterNodes, id);
      const edges = clearSelection(state.edges);
      const waterEdges = clearSelection(state.waterEdges);
      const target = nodes.find((n) => n.id === id) || waterNodes.find((n) => n.id === id) || null;
      const selectedNodes = target ? [target] : [];
      const selectedEdges = state.selectedEdges.length === 0 ? state.selectedEdges : [];
      if (
        !planViewChanged &&
        sameElements(state.nodes, nodes) &&
        sameElements(state.waterNodes, waterNodes) &&
        sameElements(state.edges, edges) &&
        sameElements(state.waterEdges, waterEdges) &&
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
        waterEdges: keepIfSame(state.waterEdges, waterEdges),
        selectedNodes: keepIfSame(state.selectedNodes, selectedNodes),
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
    applyArrangedPositions(current, set, isWater, domainNodes, targets, ALIGN_STATUS_LABEL[mode]);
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
    applyArrangedPositions(current, set, isWater, domainNodes, targets, DISTRIBUTE_STATUS_LABEL[mode]);
  },
});
