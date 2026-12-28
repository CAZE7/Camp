import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import type { PlannerFlowNode, PlannerState } from '../../../store/slices/types';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { useRevisionGatedSnapshot } from './useRevisionGatedSnapshot';

function createNode(id: string, x = 0): PlannerFlowNode {
  return {
    id,
    type: 'battery',
    position: { x, y: 0 },
    data: { label: `Batterie ${id}`, capacity: 100, nominalVoltage: 12 },
  };
}

function createEdge(id: string, source: string, target: string): Edge<CableEdgeData> {
  return {
    id,
    source,
    target,
    sourceHandle: 'plus',
    targetHandle: 'plus',
    type: 'cableEdge',
    data: { crossSection: 2.5, length: 2, fuseSize: 15, fuseOffset: 0.15, edgeDomain: 'DC_12V' },
  };
}

function readElectricGraph(state: PlannerState) {
  return {
    nodes: state.nodes,
    edges: state.edges,
  };
}

function readWaterGraph(state: PlannerState) {
  return {
    waterNodes: state.waterNodes,
    waterEdges: state.waterEdges,
  };
}

function selectNodeCount(state: PlannerState): number {
  return state.nodes.length;
}

describe('useRevisionGatedSnapshot', () => {
  const initialState = usePlannerStore.getState();

  beforeEach(() => {
    act(() => {
      usePlannerStore.setState({
        nodes: [createNode('bat-1', 0)],
        edges: [createEdge('e-1', 'bat-1', 'bat-1')],
        waterNodes: [
          {
            id: 'w-1',
            type: 'freshWaterTank',
            position: { x: 0, y: 0 },
            data: { label: 'Tank', capacityLiters: 100 },
          },
        ],
        waterEdges: [],
        electricalRevision: 1,
        contentRevision: 1,
        focusMode: false,
      });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    act(() => {
      usePlannerStore.setState({
        nodes: initialState.nodes,
        edges: initialState.edges,
        waterNodes: initialState.waterNodes,
        waterEdges: initialState.waterEdges,
        electricalRevision: initialState.electricalRevision,
        contentRevision: initialState.contentRevision,
        focusMode: initialState.focusMode,
      });
    });
  });

  it('caches the snapshot while the numeric revision is unchanged and refreshes when it increments', () => {
    let renderCount = 0;
    const { result } = renderHook(() => {
      renderCount += 1;
      return useRevisionGatedSnapshot('electricalRevision', readElectricGraph);
    });

    const firstSnapshot = result.current.snapshot;
    expect(result.current.revision).toBe(1);
    expect(firstSnapshot.nodes).toHaveLength(1);
    expect(renderCount).toBe(1);

    act(() => {
      usePlannerStore.setState({ focusMode: true });
    });

    expect(renderCount).toBe(1);
    expect(result.current.snapshot).toBe(firstSnapshot);

    const nextNodes = [createNode('bat-1', 0), createNode('bat-2', 120)];
    act(() => {
      usePlannerStore.setState({ nodes: nextNodes, electricalRevision: 2 });
    });

    expect(renderCount).toBe(2);
    expect(result.current.revision).toBe(2);
    expect(result.current.snapshot).not.toBe(firstSnapshot);
    expect(result.current.snapshot.nodes).toBe(nextNodes);
  });

  it('triggers zero re-renders and keeps snapshot identity on position-only array replacements', () => {
    let renderCount = 0;
    const { result } = renderHook(() => {
      renderCount += 1;
      return useRevisionGatedSnapshot('electricalRevision', readElectricGraph);
    });

    const initialSnapshot = result.current.snapshot;
    expect(renderCount).toBe(1);

    for (let frame = 1; frame <= 5; frame += 1) {
      act(() => {
        usePlannerStore.setState((state) => ({
          nodes: state.nodes.map((node) => ({
            ...node,
            position: { x: frame * 10, y: 0 },
          })),
          edges: [...state.edges],
        }));
      });
    }

    expect(renderCount).toBe(1);
    expect(result.current.snapshot).toBe(initialSnapshot);
  });

  it('invalidates when the optional primitive invalidation key changes even without a revision bump', () => {
    let renderCount = 0;
    const { result } = renderHook(() => {
      renderCount += 1;
      return useRevisionGatedSnapshot('electricalRevision', readElectricGraph, selectNodeCount);
    });

    const initialSnapshot = result.current.snapshot;
    expect(initialSnapshot.nodes).toHaveLength(1);
    expect(renderCount).toBe(1);

    // Position-only replacement keeps nodeCount === 1 -> no re-render
    act(() => {
      usePlannerStore.setState({
        nodes: [createNode('bat-1', 50)],
      });
    });
    expect(renderCount).toBe(1);
    expect(result.current.snapshot).toBe(initialSnapshot);

    // Direct setState adding a node without bumping electricalRevision changes nodeCount -> refreshes snapshot
    const updatedNodes = [createNode('bat-1', 50), createNode('bat-2', 200)];
    act(() => {
      usePlannerStore.setState({
        nodes: updatedNodes,
      });
    });
    expect(renderCount).toBe(2);
    expect(result.current.revision).toBe(1);
    expect(result.current.snapshot).not.toBe(initialSnapshot);
    expect(result.current.snapshot.nodes).toBe(updatedNodes);
  });

  it('supports contentRevision for water graph snapshots', () => {
    const { result } = renderHook(() => useRevisionGatedSnapshot('contentRevision', readWaterGraph));

    const firstSnapshot = result.current.snapshot;
    expect(result.current.revision).toBe(1);
    expect(firstSnapshot.waterNodes).toHaveLength(1);

    // Position-only water node drag without contentRevision bump
    act(() => {
      usePlannerStore.setState((state) => ({
        waterNodes: state.waterNodes.map((n) => ({ ...n, position: { x: 40, y: 20 } })),
      }));
    });
    expect(result.current.snapshot).toBe(firstSnapshot);

    // Content revision bump
    const nextWaterNodes = [
      ...usePlannerStore.getState().waterNodes,
      {
        id: 'w-2',
        type: 'pump',
        position: { x: 200, y: 0 },
        data: { label: 'Pumpe' },
      } as PlannerFlowNode,
    ];
    act(() => {
      usePlannerStore.setState({ waterNodes: nextWaterNodes, contentRevision: 2 });
    });
    expect(result.current.revision).toBe(2);
    expect(result.current.snapshot.waterNodes).toBe(nextWaterNodes);
  });

  it('uses fallback directly without calling getState when mocked store omits revision and getState', async () => {
    vi.resetModules();

    interface PartialMockState {
      nodes: PlannerFlowNode[];
      edges: Edge<CableEdgeData>[];
    }

    const mockStore = create<PartialMockState>(() => ({
      nodes: [createNode('mock-bat-1', 0)],
      edges: [],
    }));

    // Deliberately omit `.getState()` on the exported mock function, matching
    // isolated component tests such as FloatingMetricsCard.test.tsx.
    vi.doMock('../../../store/usePlannerStore', () => ({
      usePlannerStore: (selector: (state: PartialMockState) => unknown) => mockStore(selector),
    }));

    const { useRevisionGatedSnapshot: useIsolatedRevisionGatedSnapshot } =
      await import('./useRevisionGatedSnapshot');

    const { result } = renderHook(() =>
      useIsolatedRevisionGatedSnapshot('electricalRevision', readElectricGraph)
    );

    expect(result.current.revision).toBeUndefined();
    expect(result.current.snapshot.nodes.map((n) => n.id)).toEqual(['mock-bat-1']);

    const nextMockNodes = [createNode('mock-bat-1', 0), createNode('mock-bat-2', 100)];
    act(() => {
      mockStore.setState({ nodes: nextMockNodes });
    });

    expect(result.current.revision).toBeUndefined();
    expect(result.current.snapshot.nodes).toBe(nextMockNodes);

    vi.doUnmock('../../../store/usePlannerStore');
    vi.resetModules();
  });
});
