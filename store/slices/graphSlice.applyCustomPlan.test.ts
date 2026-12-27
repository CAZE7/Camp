import { beforeEach, describe, expect, it } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import { usePlannerStore } from '../usePlannerStore';

describe('graphSlice · applyCustomPlan edge-type normalization', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
      selectedNodes: [],
      selectedEdges: [],
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      readOnlyShare: false,
    } as never);
  });

  it('normalisiert veraltete cable-Kanten auf cableEdge und behält gültige Typen bei', () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
      { id: 'bus', type: 'busbar', position: { x: 300, y: 0 }, data: { label: 'Plus', role: 'positive' } },
    ];
    const edges: Edge[] = [
      {
        id: 'e-legacy',
        type: 'cable',
        source: 'bat',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 16, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-canonical',
        type: 'cableEdge',
        source: 'bat',
        target: 'bus',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 1, crossSection: 16, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-water',
        type: 'waterPipe',
        source: 'bat',
        target: 'bus',
        data: {},
      },
    ];

    const applied = usePlannerStore.getState().applyCustomPlan(nodes, { edges });
    expect(applied).toBe(true);

    const storedEdges = usePlannerStore.getState().edges;
    expect(storedEdges.find((edge) => edge.id === 'e-legacy')?.type).toBe('cableEdge');
    expect(storedEdges.find((edge) => edge.id === 'e-canonical')?.type).toBe('cableEdge');
    expect(storedEdges.find((edge) => edge.id === 'e-water')?.type).toBe('waterPipe');
  });
});
