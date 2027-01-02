import { act, render, waitFor } from '@testing-library/react';
import type { Edge, Node } from '@xyflow/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PathResult } from '../../edges/utils/pathfinding';
import type { PlannerError } from '../../../lib/planner/plannerError';
import type { PlannerState } from '../../../store/usePlannerStore';
import type { Domain } from '../utils/domainFilter';
import * as errorEdgesModule from '../utils/errorEdges';
import { resetSingleLineProjectionCache } from '../utils/singleLineProjection';
import { useCanvasGraphProjection } from './useCanvasGraphProjection';

let mockStoreState: PlannerState;

vi.mock('../../../store/usePlannerStore', () => ({
  usePlannerStore: Object.assign(<T,>(selector: (state: PlannerState) => T): T => selector(mockStoreState), {
    getState: () => mockStoreState,
  }),
}));

const ALL_DOMAINS = new Set<Domain>(['DC_12V', 'AC_230V', 'Solar']);
const EMPTY_ROUTES: ReadonlyMap<string, PathResult> = new Map();

type ProjectionResult = ReturnType<typeof useCanvasGraphProjection>;
type ProjectionInput = Parameters<typeof useCanvasGraphProjection>[0];

function renderProjection(initialProps: ProjectionInput) {
  let latest: ProjectionResult | null = null;
  function Probe(props: ProjectionInput) {
    latest = useCanvasGraphProjection(props);
    return null;
  }
  const view = render(<Probe {...initialProps} />);
  return {
    get result(): ProjectionResult {
      if (!latest) throw new Error('Projection did not render');
      return latest;
    },
    rerender(nextProps: ProjectionInput) {
      view.rerender(<Probe {...nextProps} />);
    },
    unmount: view.unmount,
  };
}

function makeBaseInput(overrides: Partial<ProjectionInput> = {}): ProjectionInput {
  const nodes: Node[] = overrides.nodes ?? [
    {
      id: 'bat-1',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { label: 'Batterie', nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
    },
    {
      id: 'load-1',
      type: 'consumer',
      position: { x: 300, y: 100 },
      data: { label: 'Kühlschrank', watts: 60 },
    },
  ];
  const edges: Edge[] = overrides.edges ?? [
    {
      id: 'e-1',
      source: 'bat-1',
      target: 'load-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { edgeDomain: 'DC_12V', crossSection: 2.5, length: 4 },
    },
  ];
  mockStoreState = {
    nodes,
    edges,
    waterNodes: overrides.waterNodes ?? [],
    waterEdges: overrides.waterEdges ?? [],
    viewMode: overrides.viewMode ?? 'electric',
    planView: overrides.planView ?? 'detail',
    electricalRevision: overrides.electricalRevision ?? 1,
    calculatePathVoltageDrop: vi.fn(() => 0),
  } as unknown as PlannerState;

  return {
    viewMode: 'electric',
    planView: 'detail',
    nodes,
    edges,
    waterNodes: [],
    waterEdges: [],
    electricalRevision: 1,
    highlightedNodeId: null,
    highlightedEdgeId: null,
    selectedNodes: [],
    selectedEdges: [],
    activeDomains: ALL_DOMAINS,
    backboneGrouping: false,
    plannerMode: 'planung',
    plannerErrors: [],
    collidingNodeId: null,
    requiresDragHandle: false,
    cableRoutes: EMPTY_ROUTES,
    ...overrides,
  };
}

describe('useCanvasGraphProjection', () => {
  beforeEach(() => {
    resetSingleLineProjectionCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps designators Map referentially equal on position and data edits, and recomputes on structural changes', () => {
    const base = makeBaseInput();
    const hook = renderProjection(base);

    const initialMap = hook.result.designators;
    expect(initialMap.get('bat-1')).toBe('G1');
    expect(initialMap.get('load-1')).toBe('E1');

    // Pure position + data edit preserves Map identity
    const movedNodes = base.nodes.map((node) =>
      node.id === 'bat-1'
        ? { ...node, position: { x: 120, y: 80 }, data: { ...node.data, label: 'Hauptbatterie' } }
        : node
    );
    mockStoreState = { ...mockStoreState, nodes: movedNodes };
    hook.rerender({ ...base, nodes: movedNodes });
    expect(hook.result.designators).toBe(initialMap);

    // Adding a node produces a new Map with updated designators
    const addedNodes: Node[] = [
      ...movedNodes,
      { id: 'bat-2', type: 'battery', position: { x: 400, y: 0 }, data: { label: 'Zweitbatterie' } },
    ];
    mockStoreState = { ...mockStoreState, nodes: addedNodes };
    hook.rerender({ ...base, nodes: addedNodes });
    expect(hook.result.designators).not.toBe(initialMap);
    expect(hook.result.designators.get('bat-2')).toBe('G2');
  });

  it('computes translateExtent with 2000px margin, returns undefined when empty, and skips corrupt positions', () => {
    const emptyHook = renderProjection(makeBaseInput({ nodes: [], edges: [] }));
    expect(emptyHook.result.translateExtent).toBeUndefined();

    const corruptNodes: Node[] = [
      { id: 'bad', type: 'battery', position: undefined as unknown as { x: number; y: number }, data: {} },
      { id: 'ok', type: 'battery', position: { x: 100, y: 200 }, data: {} },
    ];
    const hook = renderProjection(makeBaseInput({ nodes: corruptNodes, edges: [] }));
    expect(hook.result.translateExtent).toEqual([
      [100 - 2000, 200 - 2000],
      [100 + 192 + 2000, 200 + 120 + 2000],
    ]);
  });

  it('skips markErrorEdgesZIndex on node drag frames when edges have explicit lengths', () => {
    const markSpy = vi.spyOn(errorEdgesModule, 'markErrorEdgesZIndex');
    const base = makeBaseInput();
    const hook = renderProjection(base);
    expect(markSpy).toHaveBeenCalledTimes(1);

    // Drag bat-1 without changing electricalRevision or edge references
    const draggedNodes = base.nodes.map((node) =>
      node.id === 'bat-1' ? { ...node, position: { x: 50, y: 50 } } : node
    );
    mockStoreState = { ...mockStoreState, nodes: draggedNodes };
    hook.rerender({ ...base, nodes: draggedNodes });

    expect(markSpy).toHaveBeenCalledTimes(1);
  });

  it('applies review-mode finding/clean classes for errors and warnings while ignoring info-only notices', () => {
    const errors: PlannerError[] = [
      {
        code: 'VOLTAGE_DROP_EXCEEDED',
        severity: 'error',
        category: 'voltage',
        message: 'Meldung',
        nodeIds: ['bat-1'],
        edgeIds: ['e-1'],
      },
      {
        code: 'VOLTAGE_DROP_EXCEEDED',
        severity: 'info',
        category: 'voltage',
        message: 'Nur Info',
        nodeIds: ['load-1'],
        edgeIds: [],
      },
    ];

    const hook = renderProjection(makeBaseInput({ plannerMode: 'pruefung', plannerErrors: errors }));
    const bat = hook.result.reviewNodes.find((n) => n.id === 'bat-1');
    const load = hook.result.reviewNodes.find((n) => n.id === 'load-1');
    const edge = hook.result.reviewEdges.find((e) => e.id === 'e-1');

    expect(bat?.className).toContain('planner-node--finding');
    expect(load?.className).toContain('planner-node--clean');
    expect(edge?.className).toContain('planner-edge--finding');
  });

  it('lazily loads singleLineProjection only when entering single-line view', async () => {
    const base = makeBaseInput({ planView: 'detail' });
    const hook = renderProjection(base);
    expect(hook.result.isSingleLineView).toBe(false);
    expect(hook.result.singleLineProjection).toBeNull();
    expect(hook.result.singleLineProjectorRef.current).toBeNull();

    act(() => {
      mockStoreState = { ...mockStoreState, planView: 'single-line' };
      hook.rerender({ ...base, planView: 'single-line' });
    });

    await waitFor(() => {
      expect(hook.result.singleLineProjection).not.toBeNull();
    });
    expect(hook.result.isSingleLineView).toBe(true);
    expect(hook.result.singleLineProjectorRef.current).not.toBeNull();
  });
});
