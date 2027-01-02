import { beforeEach, describe, expect, it } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import type { CableEdgeData } from '../lib/domain/cableEdgeData';
import { usePlannerStore } from './usePlannerStore';

const snapshot = [
  { x: 192, y: 60 },
  { x: 300, y: 60 },
  { x: 300, y: 160 },
];

const nodes: Node[] = [
  { id: 'battery', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
  { id: 'load', type: 'consumer', position: { x: 400, y: 100 }, data: { label: 'Last' } },
];

const edge: Edge<CableEdgeData> = {
  id: 'locked-cable',
  source: 'battery',
  sourceHandle: 'plus',
  target: 'load',
  targetHandle: 'plus',
  data: { intent: 'locked', locked: true, lockedWaypoints: snapshot, crossSection: 6 },
};

function resetStore() {
  usePlannerStore.setState({
    nodes: structuredClone(nodes),
    edges: [structuredClone(edge)],
    selectedNodes: [],
    selectedEdges: [],
    historyPast: [],
    historyFuture: [],
    canUndo: false,
    canRedo: false,
    plannerErrors: [],
    viewMode: 'electric',
    autoStructurePending: false,
  });
}

describe('fixierte Leitungen im Plan-Store', () => {
  beforeEach(resetStore);

  it('blockiert das Verschieben eines Endpunkts und meldet den konkreten Kabelkonflikt', () => {
    usePlannerStore
      .getState()
      .onNodesChange([{ type: 'position', id: 'battery', position: { x: 120, y: 40 }, dragging: false }]);

    expect(usePlannerStore.getState().nodes[0]?.position).toEqual({ x: 0, y: 0 });
    expect(usePlannerStore.getState().edges[0]?.data?.lockedWaypoints).toEqual(snapshot);
    expect(usePlannerStore.getState().plannerErrors).toContainEqual(
      expect.objectContaining({ code: 'ROUTING_LOCKED_MUTATION', edgeIds: ['locked-cable'] })
    );
    expect(usePlannerStore.getState().lockedMutationErrors).toContainEqual(
      expect.objectContaining({ code: 'ROUTING_LOCKED_MUTATION', edgeIds: ['locked-cable'] })
    );
  });

  it('blockiert Löschen eines Endpunkts sowie direktes Entfernen der gesperrten Kante', () => {
    const state = usePlannerStore.getState();
    state.onNodesChange([{ type: 'remove', id: 'battery' }]);
    state.onEdgesChange([{ type: 'remove', id: 'locked-cable' }]);

    expect(usePlannerStore.getState().nodes.map((node) => node.id)).toContain('battery');
    expect(usePlannerStore.getState().edges.map((candidate) => candidate.id)).toContain('locked-cable');
    expect(
      usePlannerStore.getState().plannerErrors.some((error) => error.code === 'ROUTING_LOCKED_MUTATION')
    ).toBe(true);
  });

  it('blockiert Setzen, Planwechsel und Layout, solange eine Leitung gesperrt ist', async () => {
    const state = usePlannerStore.getState();
    state.setEdges([]);
    state.clearPlan();
    state.applyTemplate('allrounder');
    const layout = await state.onLayoutV2();

    expect(layout).toEqual({ applied: false, reason: 'locked-edge' });
    expect(usePlannerStore.getState().nodes.map((node) => node.id)).toEqual(['battery', 'load']);
    expect(usePlannerStore.getState().edges.map((candidate) => candidate.id)).toEqual(['locked-cable']);
    expect(
      usePlannerStore.getState().plannerErrors.some((error) => error.code === 'ROUTING_LOCKED_MUTATION')
    ).toBe(true);
  });

  it('lässt Löschen nach explizitem Entsperren zu und entfernt alte Lock-Mutationswarnungen', () => {
    const state = usePlannerStore.getState();
    state.onNodesChange([{ type: 'position', id: 'battery', position: { x: 50, y: 0 }, dragging: false }]);
    usePlannerStore.getState().setEdgeIntent('locked-cable', 'user');
    expect(usePlannerStore.getState().lockedMutationErrors).toEqual([]);
    usePlannerStore.getState().setSelectedEdges([usePlannerStore.getState().edges[0]!]);
    usePlannerStore.getState().deleteSelected();

    expect(usePlannerStore.getState().edges).toEqual([]);
    expect(usePlannerStore.getState().plannerErrors).toEqual([]);
  });

  it('blockiert Polaritätswechsel einer Sammelschiene, wenn eine fixierte Leitung dadurch entfallen würde', () => {
    const busbarNodes: Node[] = [
      { id: 'battery', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
      {
        id: 'bus',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Plus-Schiene', role: 'positive', rating: 250 },
      },
      { id: 'load', type: 'consumer', position: { x: 400, y: 0 }, data: { label: 'Last' } },
    ];
    const lockedIn: Edge<CableEdgeData> = {
      id: 'locked-in',
      source: 'battery',
      sourceHandle: 'plus',
      target: 'bus',
      targetHandle: 'plus',
      data: { intent: 'locked', locked: true, lockedWaypoints: snapshot, crossSection: 16 },
    };
    const lockedOut: Edge<CableEdgeData> = {
      id: 'locked-out',
      source: 'bus',
      sourceHandle: 'plus',
      target: 'load',
      targetHandle: 'plus',
      data: { intent: 'locked', locked: true, lockedWaypoints: snapshot, crossSection: 6 },
    };
    usePlannerStore.setState({
      nodes: busbarNodes,
      edges: [lockedIn, lockedOut],
      plannerErrors: [],
      lockedMutationErrors: [],
    });

    usePlannerStore.getState().updateNodeData('bus', { role: 'negative' });

    const state = usePlannerStore.getState();
    expect(state.nodes.find((n) => n.id === 'bus')?.data.role).toBe('positive');
    expect(state.edges.map((e) => e.id)).toEqual(['locked-in', 'locked-out']);
    expect(state.edges[0]?.data?.lockedWaypoints).toEqual(snapshot);
    expect(state.plannerErrors).toContainEqual(
      expect.objectContaining({
        code: 'ROUTING_LOCKED_MUTATION',
        nodeIds: ['bus'],
        edgeIds: ['locked-in'],
      })
    );
    expect(state.plannerErrors).toContainEqual(
      expect.objectContaining({
        code: 'ROUTING_LOCKED_MUTATION',
        nodeIds: ['bus'],
        edgeIds: ['locked-out'],
      })
    );
    expect(state.lockedMutationErrors).toContainEqual(
      expect.objectContaining({ code: 'ROUTING_LOCKED_MUTATION', edgeIds: ['locked-in'] })
    );
    expect(state.lockedMutationErrors).toContainEqual(
      expect.objectContaining({ code: 'ROUTING_LOCKED_MUTATION', edgeIds: ['locked-out'] })
    );
  });

  it('blockiert nur den konfligierenden Rollenwechsel bei kombiniertem Busbar-Patch ohne hängende Handles', () => {
    const busbarNodes: Node[] = [
      { id: 'battery', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
      {
        id: 'bus',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Plus-Schiene', role: 'positive', rating: 250 },
      },
    ];
    const lockedEdge: Edge<CableEdgeData> = {
      id: 'locked-bus-edge',
      source: 'battery',
      sourceHandle: 'plus',
      target: 'bus',
      targetHandle: 'plus',
      data: { intent: 'locked', locked: true, lockedWaypoints: snapshot, crossSection: 16 },
    };
    usePlannerStore.setState({
      nodes: busbarNodes,
      edges: [lockedEdge],
      plannerErrors: [],
      lockedMutationErrors: [],
    });

    usePlannerStore.getState().updateNodeData('bus', { role: 'negative', label: 'Haupt-Plus-Schiene' });

    const state = usePlannerStore.getState();
    const bus = state.nodes.find((n) => n.id === 'bus');
    expect(bus?.data.role).toBe('positive');
    expect(bus?.data.label).toBe('Haupt-Plus-Schiene');
    expect(state.edges.map((e) => e.id)).toEqual(['locked-bus-edge']);
    expect(state.edges[0]?.data?.lockedWaypoints).toEqual(snapshot);
    expect(state.lockedMutationErrors).toContainEqual(
      expect.objectContaining({
        code: 'ROUTING_LOCKED_MUTATION',
        nodeIds: ['bus'],
        edgeIds: ['locked-bus-edge'],
      })
    );
  });

  it('erhält fused und abhängige Sicherungsfelder, wenn eine fixierte Leitung den Wechsel auf role=negative blockiert', () => {
    const fusedData = {
      label: 'Plus-Schiene',
      role: 'positive' as const,
      rating: 250,
      fused: true,
      fuseSlots: 4,
      branchFuseRating: 100,
      fuseType: 'mega' as const,
      fuseMaxVoltageV: 58,
      fuseBreakingCapacity: 2000,
    };
    const busbarNodes: Node[] = [
      { id: 'battery', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
      { id: 'bus', type: 'busbar', position: { x: 200, y: 0 }, data: fusedData },
    ];
    const lockedEdge: Edge<CableEdgeData> = {
      id: 'locked-plus-edge',
      source: 'battery',
      sourceHandle: 'plus',
      target: 'bus',
      targetHandle: 'plus',
      data: { intent: 'locked', locked: true, lockedWaypoints: snapshot, crossSection: 16 },
    };
    usePlannerStore.setState({
      nodes: busbarNodes,
      edges: [lockedEdge],
      plannerErrors: [],
      lockedMutationErrors: [],
    });

    usePlannerStore.getState().updateNodeData('bus', { role: 'negative' });
    expect(usePlannerStore.getState().nodes.find((n) => n.id === 'bus')?.data).toEqual(fusedData);

    usePlannerStore.getState().updateNodeData('bus', { role: 'negative', label: 'Haupt-Plus-Schiene' });
    expect(usePlannerStore.getState().nodes.find((n) => n.id === 'bus')?.data).toEqual({
      ...fusedData,
      label: 'Haupt-Plus-Schiene',
    });
  });
});
