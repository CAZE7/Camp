import type { Edge, Node } from '@xyflow/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CableEdgeData, CableWaypoint } from '../../lib/domain/cableEdgeData';
import { usePlannerStore } from '../usePlannerStore';
import { resetHistoryCoalescing } from './graphInternals';

const lockedWaypoints: CableWaypoint[] = [
  { x: 100, y: 0 },
  { x: 200, y: 0 },
];

function resetStore(nodes: Node[], edges: Edge<CableEdgeData>[]) {
  resetHistoryCoalescing();
  usePlannerStore.setState({
    nodes,
    edges,
    waterNodes: [],
    waterEdges: [],
    historyPast: [],
    historyFuture: [],
    canUndo: false,
    canRedo: false,
    plannerErrors: [],
    lockedMutationErrors: [],
    readOnlyShare: false,
  });
}

describe('graphSlice busbar effective polarity transitions', () => {
  beforeEach(() => {
    resetStore([], []);
  });

  it('detaches unlocked opposite-pole edges and prunes conduit assignments on label-only rename of an untyped busbar', () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie', capacity: 100 } },
      {
        id: 'bus',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Sammelschiene', rating: 250 },
      },
      { id: 'load', type: 'consumer', position: { x: 400, y: 0 }, data: { label: 'Last', watts: 60 } },
      {
        id: 'conduit-1',
        type: 'conduit',
        position: { x: 300, y: 120 },
        data: { conduitType: 'EN 20', assignedEdges: ['e-plus', 'e-minus'] },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-plus',
        source: 'bat',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { crossSection: 16 },
      },
      {
        id: 'e-minus',
        source: 'bus',
        target: 'load',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { crossSection: 6 },
      },
    ];
    resetStore(nodes, edges);

    usePlannerStore.getState().updateNodeData('bus', { label: 'Plus-Schiene' });

    const state = usePlannerStore.getState();
    expect(state.nodes.find((n) => n.id === 'bus')?.data.label).toBe('Plus-Schiene');
    expect(state.edges.map((e) => e.id)).toEqual(['e-plus']);
    expect(state.nodes.find((n) => n.id === 'conduit-1')?.data.assignedEdges).toEqual(['e-plus']);
    expect(state.canUndo).toBe(true);
    expect(state.historyPast).toHaveLength(1);
  });

  it('restores both the previous label, detached cables, and conduit assignments in one undo step', () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie', capacity: 100 } },
      {
        id: 'bus',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Sammelschiene', rating: 250 },
      },
      { id: 'load', type: 'consumer', position: { x: 400, y: 0 }, data: { label: 'Last', watts: 60 } },
      {
        id: 'conduit-1',
        type: 'conduit',
        position: { x: 300, y: 120 },
        data: { conduitType: 'EN 20', assignedEdges: ['e-minus'] },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-plus',
        source: 'bat',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { crossSection: 16 },
      },
      {
        id: 'e-minus',
        source: 'bus',
        target: 'load',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { crossSection: 6 },
      },
    ];
    resetStore(nodes, edges);

    usePlannerStore.getState().updateNodeData('bus', { label: 'Plus-Schiene' });
    expect(usePlannerStore.getState().edges.map((e) => e.id)).toEqual(['e-plus']);

    usePlannerStore.getState().undo();

    const undone = usePlannerStore.getState();
    expect(undone.nodes.find((n) => n.id === 'bus')?.data.label).toBe('Sammelschiene');
    expect(undone.edges.map((e) => e.id)).toEqual(['e-plus', 'e-minus']);
    expect(undone.nodes.find((n) => n.id === 'conduit-1')?.data.assignedEdges).toEqual(['e-minus']);
    expect(undone.canUndo).toBe(false);
  });

  it('blocks a label-only rename on an untyped busbar when a route-locked opposite-pole edge conflicts', () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
      {
        id: 'bus',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Sammelschiene', rating: 250 },
      },
    ];
    const lockedMinus: Edge<CableEdgeData> = {
      id: 'locked-minus',
      source: 'bat',
      sourceHandle: 'minus',
      target: 'bus',
      targetHandle: 'minus',
      data: { intent: 'locked', locked: true, lockedWaypoints, crossSection: 16 },
    };
    resetStore(nodes, [lockedMinus]);

    usePlannerStore.getState().updateNodeData('bus', { label: 'Plus-Schiene' });

    const state = usePlannerStore.getState();
    expect(state.nodes.find((n) => n.id === 'bus')?.data.label).toBe('Sammelschiene');
    expect(state.edges.map((e) => e.id)).toEqual(['locked-minus']);
    expect(state.edges[0]?.data?.lockedWaypoints).toEqual(lockedWaypoints);
    expect(state.plannerErrors).toContainEqual(
      expect.objectContaining({
        code: 'ROUTING_LOCKED_MUTATION',
        nodeIds: ['bus'],
        edgeIds: ['locked-minus'],
      })
    );
    expect(state.lockedMutationErrors).toContainEqual(
      expect.objectContaining({
        code: 'ROUTING_LOCKED_MUTATION',
        nodeIds: ['bus'],
        edgeIds: ['locked-minus'],
      })
    );
  });

  it('omits both conflicting role and label from a combined patch on an untyped busbar while keeping non-polarity fields', () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
      {
        id: 'bus',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Sammelschiene', rating: 250 },
      },
    ];
    const lockedPlus: Edge<CableEdgeData> = {
      id: 'locked-plus',
      source: 'bat',
      sourceHandle: 'plus',
      target: 'bus',
      targetHandle: 'plus',
      data: { intent: 'locked', locked: true, lockedWaypoints, crossSection: 16 },
    };
    resetStore(nodes, [lockedPlus]);

    usePlannerStore
      .getState()
      .updateNodeData('bus', { role: 'negative', label: 'Minus-Schiene', rating: 300 });

    const state = usePlannerStore.getState();
    const bus = state.nodes.find((n) => n.id === 'bus');
    expect(bus?.data.role).toBeUndefined();
    expect(bus?.data.label).toBe('Sammelschiene');
    expect(bus?.data.rating).toBe(300);
    expect(state.edges.map((e) => e.id)).toEqual(['locked-plus']);
    expect(state.lockedMutationErrors).toContainEqual(
      expect.objectContaining({
        code: 'ROUTING_LOCKED_MUTATION',
        nodeIds: ['bus'],
        edgeIds: ['locked-plus'],
      })
    );
  });

  it('detaches unlocked opposite-pole edges when clearing explicit dual role on a Plus-labeled busbar', () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
      {
        id: 'bus',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Plus-Verteiler', role: 'dual', rating: 250 },
      },
      { id: 'load', type: 'consumer', position: { x: 400, y: 0 }, data: { label: 'Last', watts: 60 } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      { id: 'e-plus', source: 'bat', target: 'bus', sourceHandle: 'plus', targetHandle: 'plus' },
      { id: 'e-minus', source: 'bus', target: 'load', sourceHandle: 'minus', targetHandle: 'minus' },
    ];
    resetStore(nodes, edges);

    usePlannerStore.getState().updateNodeData('bus', { role: undefined });

    const state = usePlannerStore.getState();
    expect(state.nodes.find((n) => n.id === 'bus')?.data.role).toBeUndefined();
    expect(state.edges.map((e) => e.id)).toEqual(['e-plus']);
  });

  it('blocks clearing explicit dual role on a Plus-labeled busbar when a minus edge is route-locked', () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
      {
        id: 'bus',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Plus-Verteiler', role: 'dual', rating: 250 },
      },
    ];
    const lockedMinus: Edge<CableEdgeData> = {
      id: 'locked-minus',
      source: 'bat',
      sourceHandle: 'minus',
      target: 'bus',
      targetHandle: 'minus',
      data: { intent: 'locked', locked: true, lockedWaypoints, crossSection: 16 },
    };
    resetStore(nodes, [lockedMinus]);

    usePlannerStore.getState().updateNodeData('bus', { role: undefined });

    const state = usePlannerStore.getState();
    expect(state.nodes.find((n) => n.id === 'bus')?.data.role).toBe('dual');
    expect(state.edges.map((e) => e.id)).toEqual(['locked-minus']);
    expect(state.lockedMutationErrors).toContainEqual(
      expect.objectContaining({
        code: 'ROUTING_LOCKED_MUTATION',
        nodeIds: ['bus'],
        edgeIds: ['locked-minus'],
      })
    );
  });
});
