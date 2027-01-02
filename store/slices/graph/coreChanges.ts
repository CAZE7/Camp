import { applyEdgeChanges, applyNodeChanges } from '@xyflow/react';
import type { Edge } from '@xyflow/react';
import { nodesWithUniqueDesignators } from '../../../components/nodes/designatorModel';
import { pruneConduitNodes } from '../../../lib/conduitAssignments';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import { isRouteLocked } from '../../../lib/electricalGraph/intent';
import { affectsStructure, sameElements, withHistory } from '../graphInternals';
import type { GraphSlice } from '../graphSlice';
import type { PlannerSlice } from '../types';
import { lockedElectricalEdges, reportLockedMutation, resolveSingleLineBundleIds } from './shared';

export type CoreChangesSlice = Pick<
  GraphSlice,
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
  | 'historyPast'
  | 'historyFuture'
  | 'canUndo'
  | 'canRedo'
  | 'clipboardNodes'
  | 'clipboardDomain'
  | 'autoWirePreview'
  | 'autoStructurePending'
  | 'templateStructurePending'
  | 'activeTemplateId'
  | 'onNodesChange'
  | 'onEdgesChange'
  | 'onWaterNodesChange'
  | 'onWaterEdgesChange'
>;

export const createCoreChangesSlice: PlannerSlice<CoreChangesSlice> = (set, get) => ({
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
});
