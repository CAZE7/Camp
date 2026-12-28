import { beforeEach, describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../lib/domain/cableEdgeData';
import { resetSingleLineProjectionCache } from '../../lib/domain/singleLineProjection';
import { buildCableSchedule } from '../../components/planner/utils/bom';
import { usePlannerStore } from '../usePlannerStore';
import type { PlannerFlowNode } from './types';

function makeDualBusbarPlan(): { nodes: PlannerFlowNode[]; edges: Edge<CableEdgeData>[] } {
  const nodes: PlannerFlowNode[] = [
    {
      id: 'bat-1',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { label: 'Aufbaubatterie', voltage: 12, capacity: 200 },
    },
    {
      id: 'bus-plus',
      type: 'busbar',
      position: { x: 250, y: 0 },
      data: { label: 'Plus-Sammelschiene' },
    },
    {
      id: 'bus-minus',
      type: 'busbar',
      position: { x: 250, y: 180 },
      data: { label: 'Minus-Sammelschiene' },
    },
    {
      id: 'inv-1',
      type: 'inverter',
      position: { x: 520, y: 0 },
      data: { label: 'Wechselrichter', power: 1200 },
    },
    {
      id: 'c-1',
      type: 'consumer',
      position: { x: 520, y: 180 },
      data: { label: 'Kühlbox', watts: 45, hours: 8 },
    },
  ];
  const edges: Edge<CableEdgeData>[] = [
    {
      id: 'e-bat-plus',
      source: 'bat-1',
      sourceHandle: 'plus',
      target: 'bus-plus',
      targetHandle: 'plus',
      data: { edgeDomain: 'DC_12V', length: 1.5, crossSection: 35, fuseSize: 150, lengthIsAssumption: true },
    },
    {
      id: 'e-bat-minus',
      source: 'bat-1',
      sourceHandle: 'minus',
      target: 'bus-minus',
      targetHandle: 'minus',
      data: { edgeDomain: 'DC_12V', length: 1.5, crossSection: 35, lengthIsAssumption: true },
    },
    {
      id: 'e-inv-plus',
      source: 'bus-plus',
      sourceHandle: 'plus',
      target: 'inv-1',
      targetHandle: 'plus',
      data: { edgeDomain: 'DC_12V', length: 2.0, crossSection: 25, fuseSize: 125, lengthIsAssumption: true },
    },
    {
      id: 'e-inv-minus',
      source: 'bus-minus',
      sourceHandle: 'minus',
      target: 'inv-1',
      targetHandle: 'minus',
      data: { edgeDomain: 'DC_12V', length: 2.0, crossSection: 25, lengthIsAssumption: true },
    },
    {
      id: 'e-c1-plus',
      source: 'bus-plus',
      sourceHandle: 'plus',
      target: 'c-1',
      targetHandle: 'plus',
      data: { edgeDomain: 'DC_12V', length: 3.0, crossSection: 4, fuseSize: 15, lengthIsAssumption: true },
    },
    {
      id: 'e-c1-minus',
      source: 'bus-minus',
      sourceHandle: 'minus',
      target: 'c-1',
      targetHandle: 'minus',
      data: { edgeDomain: 'DC_12V', length: 3.0, crossSection: 4, lengthIsAssumption: true },
    },
  ];
  return { nodes, edges };
}

function makeAcBundlePlan(): { nodes: PlannerFlowNode[]; edges: Edge<CableEdgeData>[] } {
  const nodes: PlannerFlowNode[] = [
    {
      id: 'inv-ac',
      type: 'inverter',
      position: { x: 0, y: 0 },
      data: { label: 'Wechselrichter', power: 1500 },
    },
    {
      id: 'socket-1',
      type: 'consumer230V',
      position: { x: 300, y: 0 },
      data: { label: 'Steckdose 230 V', watts: 800 },
    },
  ];
  const edges: Edge<CableEdgeData>[] = [
    {
      id: 'e-ac-l',
      source: 'inv-ac',
      sourceHandle: 'ac_out',
      target: 'socket-1',
      targetHandle: 'ac_in',
      data: { edgeDomain: 'AC_230V', length: 4.0, crossSection: 2.5, fuseSize: 16 },
    },
    {
      id: 'e-ac-n',
      source: 'inv-ac',
      sourceHandle: 'output_n',
      target: 'socket-1',
      targetHandle: 'n',
      data: { edgeDomain: 'AC_230V', length: 4.0, crossSection: 2.5, fuseSize: 16 },
    },
    {
      id: 'e-ac-pe',
      source: 'inv-ac',
      sourceHandle: 'pe',
      target: 'socket-1',
      targetHandle: 'pe',
      data: { edgeDomain: 'AC_230V', length: 4.0, crossSection: 2.5, fuseSize: 16 },
    },
  ];
  return { nodes, edges };
}

function seedStore(
  plan: { nodes: PlannerFlowNode[]; edges: Edge<CableEdgeData>[] },
  planView: 'detail' | 'single-line' = 'single-line'
) {
  resetSingleLineProjectionCache();
  usePlannerStore.setState({
    readOnlyShare: false,
    viewMode: 'electric',
    planView,
    nodes: plan.nodes,
    edges: plan.edges,
    waterNodes: [],
    waterEdges: [],
    selectedNodes: [],
    selectedEdges: [],
    electricalRevision: 1,
    historyPast: [],
    historyFuture: [],
    canUndo: false,
    canRedo: false,
    plannerErrors: [],
    lockedMutationErrors: [],
  });
}

describe('graphSlice single-line bundle mutations', () => {
  beforeEach(() => {
    resetSingleLineProjectionCache();
  });

  it('blocks deleteSelected, copySelected, duplicateSelected, and pasteClipboard in single-line and circuits views without mutating nodes, edges, clipboard, or history', () => {
    for (const planView of ['single-line', 'circuits'] as const) {
      const plan = makeDualBusbarPlan();
      seedStore(plan, 'detail');
      const bat = usePlannerStore.getState().nodes.find((n) => n.id === 'bat-1')!;
      const primaryInvEdge = usePlannerStore.getState().edges.find((e) => e.id === 'e-inv-plus')!;

      // Populate clipboard while in detail view, then switch to non-detail overview.
      usePlannerStore.setState({ selectedNodes: [bat], selectedEdges: [primaryInvEdge] });
      usePlannerStore.getState().copySelected();
      const clipboardBefore = usePlannerStore.getState().clipboardNodes;
      expect(clipboardBefore).toHaveLength(1);

      usePlannerStore.setState({ planView });
      const nodesBefore = usePlannerStore.getState().nodes;
      const edgesBefore = usePlannerStore.getState().edges;

      usePlannerStore.getState().deleteSelected();
      usePlannerStore.getState().duplicateSelected();
      usePlannerStore.getState().pasteClipboard();

      // Try overwriting clipboard with a different selected node in overview view.
      const inv = usePlannerStore.getState().nodes.find((n) => n.id === 'inv-1')!;
      usePlannerStore.setState({ selectedNodes: [inv] });
      usePlannerStore.getState().copySelected();

      const after = usePlannerStore.getState();
      expect(after.nodes).toBe(nodesBefore);
      expect(after.edges).toBe(edgesBefore);
      expect(after.clipboardNodes).toBe(clipboardBefore);
      expect(after.historyPast).toHaveLength(0);
    }
  });

  it('onEdgesChange remove in single-line view removes all bundled conductors in one undo step', () => {
    const plan = makeAcBundlePlan();
    seedStore(plan, 'single-line');

    usePlannerStore.getState().onEdgesChange([{ type: 'remove', id: 'e-ac-l' }]);

    const afterDelete = usePlannerStore.getState();
    expect(afterDelete.edges).toHaveLength(0);
    expect(afterDelete.historyPast).toHaveLength(1);

    usePlannerStore.getState().undo();
    expect(
      usePlannerStore
        .getState()
        .edges.map((e) => e.id)
        .sort()
    ).toEqual(['e-ac-l', 'e-ac-n', 'e-ac-pe']);
  });

  it('blocks entire bundle deletion when a secondary conductor in the bundle is route-locked', () => {
    const plan = makeDualBusbarPlan();
    plan.edges = plan.edges.map((edge) =>
      edge.id === 'e-inv-minus'
        ? {
            ...edge,
            data: {
              ...edge.data,
              intent: 'locked',
              locked: true,
              lockedWaypoints: [
                { x: 250, y: 180 },
                { x: 520, y: 0 },
              ],
            },
          }
        : edge
    );
    seedStore(plan, 'single-line');

    const primaryInvEdge = usePlannerStore.getState().edges.find((e) => e.id === 'e-inv-plus')!;
    usePlannerStore.setState({ selectedEdges: [primaryInvEdge] });

    // Try deleteSelected (blocked by non-detail overview capability guard)
    usePlannerStore.getState().deleteSelected();
    expect(usePlannerStore.getState().edges.map((e) => e.id)).toContain('e-inv-plus');
    expect(usePlannerStore.getState().edges.map((e) => e.id)).toContain('e-inv-minus');
    expect(usePlannerStore.getState().historyPast).toHaveLength(0);

    // Try onEdgesChange remove (blocked by locked secondary conductor in bundle)
    usePlannerStore.setState({ lockedMutationErrors: [], plannerErrors: [] });
    usePlannerStore.getState().onEdgesChange([{ type: 'remove', id: 'e-inv-plus' }]);
    expect(usePlannerStore.getState().edges.map((e) => e.id)).toContain('e-inv-plus');
    expect(usePlannerStore.getState().edges.map((e) => e.id)).toContain('e-inv-minus');
    expect(usePlannerStore.getState().historyPast).toHaveLength(0);
    expect(
      usePlannerStore.getState().lockedMutationErrors.some((err) => err.edgeIds.includes('e-inv-minus'))
    ).toBe(true);
  });

  it('propagates length, cross-section, and installation conditions to all bundled conductors and keeps buildCableSchedule aligned', () => {
    const plan = makeDualBusbarPlan();
    seedStore(plan, 'single-line');

    usePlannerStore.getState().handleChangeLength('e-inv-plus', 4.5);
    expect(usePlannerStore.getState().historyPast).toHaveLength(1);

    usePlannerStore.getState().handleChangeCrossSection('e-inv-plus', 35);
    expect(usePlannerStore.getState().historyPast).toHaveLength(2);

    usePlannerStore.getState().handleChangeCableConditions('e-inv-plus', {
      installationCondition: 'engine-bay',
    });
    expect(usePlannerStore.getState().historyPast).toHaveLength(3);

    const state = usePlannerStore.getState();
    const plusEdge = state.edges.find((e) => e.id === 'e-inv-plus')!;
    const minusEdge = state.edges.find((e) => e.id === 'e-inv-minus')!;

    expect(plusEdge.data?.length).toBe(4.5);
    expect(minusEdge.data?.length).toBe(4.5);
    expect(plusEdge.data?.lengthIsAssumption).toBe(false);
    expect(minusEdge.data?.lengthIsAssumption).toBe(false);
    expect(plusEdge.data?.crossSection).toBe(35);
    expect(minusEdge.data?.crossSection).toBe(35);
    expect(plusEdge.data?.installationCondition).toBe('engine-bay');
    expect(minusEdge.data?.installationCondition).toBe('engine-bay');

    const schedule = buildCableSchedule(state.nodes, state.edges);
    const plusRow = schedule.find((row) => row.edgeId === 'e-inv-plus')!;
    const minusRow = schedule.find((row) => row.edgeId === 'e-inv-minus')!;
    expect(plusRow.lengthM).toBe(4.5);
    expect(minusRow.lengthM).toBe(4.5);
    expect(plusRow.crossSectionMm2).toBe(35);
    expect(minusRow.crossSectionMm2).toBe(35);
  });

  it('keeps DC fuse fields and locked intent scoped to primary conductor while syncing non-locked intent and AC protection across bundle', () => {
    const dcPlan = makeDualBusbarPlan();
    seedStore(dcPlan, 'single-line');

    // DC fuse fields stay primary-scoped
    usePlannerStore.getState().handleChangeFuseSize('e-inv-plus', 150);
    usePlannerStore.getState().handleChangeFuseOffset('e-inv-plus', 0.15);
    usePlannerStore.getState().handleChangeFuseType('e-inv-plus', 'mega');
    usePlannerStore.getState().handleChangeFuseI2('e-inv-plus', 210);

    const dcState = usePlannerStore.getState();
    const plusEdge = dcState.edges.find((e) => e.id === 'e-inv-plus')!;
    const minusEdge = dcState.edges.find((e) => e.id === 'e-inv-minus')!;
    expect(plusEdge.data?.fuseSize).toBe(150);
    expect(minusEdge.data?.fuseSize).toBeUndefined();
    expect(plusEdge.data?.fuseOffset).toBe(0.15);
    expect(minusEdge.data?.fuseOffset).toBeUndefined();
    expect(plusEdge.data?.fuseType).toBe('mega');
    expect(minusEdge.data?.fuseType).toBeUndefined();
    expect(plusEdge.data?.i2A).toBe(210);
    expect(minusEdge.data?.i2A).toBeUndefined();

    // Locking stays primary-scoped
    usePlannerStore.getState().setEdgeIntent('e-inv-plus', 'locked', [
      { x: 250, y: 0 },
      { x: 520, y: 0 },
    ]);
    expect(usePlannerStore.getState().edges.find((e) => e.id === 'e-inv-plus')?.data?.locked).toBe(true);
    expect(usePlannerStore.getState().edges.find((e) => e.id === 'e-inv-minus')?.data?.locked).not.toBe(true);

    // Non-locked intent ('user', 'auto') syncs across bundle
    usePlannerStore.getState().setEdgeIntent('e-inv-plus', 'user');
    expect(usePlannerStore.getState().edges.find((e) => e.id === 'e-inv-plus')?.data?.intent).toBe('user');
    expect(usePlannerStore.getState().edges.find((e) => e.id === 'e-inv-minus')?.data?.intent).toBe('user');

    usePlannerStore.getState().setEdgeIntent('e-inv-plus', 'auto');
    expect(usePlannerStore.getState().edges.find((e) => e.id === 'e-inv-plus')?.data?.autoWired).toBe(true);
    expect(usePlannerStore.getState().edges.find((e) => e.id === 'e-inv-minus')?.data?.autoWired).toBe(true);

    // AC protection syncs across bundled AC conductors
    const acPlan = makeAcBundlePlan();
    seedStore(acPlan, 'single-line');
    usePlannerStore.getState().handleChangeAcProtection('e-ac-l', {
      kind: 'rcbo',
      characteristic: 'B',
      breakingCapacityKA: 6,
      poles: 2,
      residualType: 'A',
    });
    for (const edge of usePlannerStore.getState().edges) {
      expect(edge.data?.acProtection).toEqual({
        kind: 'rcbo',
        characteristic: 'B',
        breakingCapacityKA: 6,
        poles: 2,
        residualType: 'A',
      });
    }
  });

  it('does not alter detail-view single-edge edit or delete behavior', () => {
    const plan = makeDualBusbarPlan();
    seedStore(plan, 'detail');

    usePlannerStore.getState().handleChangeLength('e-inv-plus', 5.2);
    expect(usePlannerStore.getState().edges.find((e) => e.id === 'e-inv-plus')?.data?.length).toBe(5.2);
    expect(usePlannerStore.getState().edges.find((e) => e.id === 'e-inv-minus')?.data?.length).toBe(2.0);

    const primaryInvEdge = usePlannerStore.getState().edges.find((e) => e.id === 'e-inv-plus')!;
    usePlannerStore.setState({ selectedEdges: [primaryInvEdge] });
    usePlannerStore.getState().deleteSelected();

    const remainingIds = usePlannerStore.getState().edges.map((e) => e.id);
    expect(remainingIds).not.toContain('e-inv-plus');
    expect(remainingIds).toContain('e-inv-minus');
  });

  it('blocks isValidConnection, onConnect, and reconnectEdge in electric single-line view while allowing detail and water views', () => {
    const plan = makeDualBusbarPlan();
    // Remove consumer plus wire so a battery/busbar -> consumer connection would be electrically valid in detail view.
    plan.edges = plan.edges.filter((e) => e.id !== 'e-c1-plus');
    seedStore(plan, 'single-line');

    const candidate = {
      source: 'bus-plus',
      target: 'c-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
    };

    const initialEdges = usePlannerStore.getState().edges;
    expect(usePlannerStore.getState().isValidConnection(candidate)).toBe(false);

    usePlannerStore.getState().onConnect(candidate);
    expect(usePlannerStore.getState().edges).toBe(initialEdges);
    expect(usePlannerStore.getState().edges).toHaveLength(5);

    const reconnectResult = usePlannerStore.getState().reconnectEdge('e-inv-plus', candidate);
    expect(reconnectResult).toEqual({ status: 'blocked', reason: 'single-line' });
    expect(usePlannerStore.getState().edges).toBe(initialEdges);

    // Switching back to detail view allows the exact same connection again.
    usePlannerStore.setState({ planView: 'detail' });
    expect(usePlannerStore.getState().isValidConnection(candidate)).toBe(true);
    usePlannerStore.getState().onConnect(candidate);
    expect(usePlannerStore.getState().edges).toHaveLength(6);

    // Water mode remains connectable even if planView is 'single-line'.
    usePlannerStore.setState({
      viewMode: 'water',
      planView: 'single-line',
      waterNodes: [
        { id: 'tank-1', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: { label: 'Tank' } },
        { id: 'pump-1', type: 'pump', position: { x: 200, y: 0 }, data: { label: 'Pumpe' } },
      ],
      waterEdges: [],
    });
    const waterCandidate = {
      source: 'tank-1',
      target: 'pump-1',
      sourceHandle: 'out',
      targetHandle: 'in',
    };
    expect(usePlannerStore.getState().isValidConnection(waterCandidate)).toBe(true);
    usePlannerStore.getState().onConnect(waterCandidate);
    expect(usePlannerStore.getState().waterEdges).toHaveLength(1);
  });

  it('focusElement reveals hidden minus busbar in detail view with German notice while keeping single-line for visible nodes and bundled return cables', () => {
    const plan = makeDualBusbarPlan();
    seedStore(plan, 'single-line');
    usePlannerStore.setState({ lastCanvasView: 'single-line' });

    const focusEvents: Array<{ id: string; elementType: 'node' | 'edge' }> = [];
    const feedbackEvents: Array<{ type: string; message: string }> = [];
    const onFocus = (event: Event) => {
      focusEvents.push((event as CustomEvent<{ id: string; elementType: 'node' | 'edge' }>).detail);
    };
    const onFeedback = (event: Event) => {
      feedbackEvents.push((event as CustomEvent<{ type: string; message: string }>).detail);
    };
    window.addEventListener('planner-focus-element', onFocus);
    window.addEventListener('planner-action-feedback', onFeedback);

    try {
      // 1. Visible node keeps single-line active and emits no feedback notice.
      usePlannerStore.getState().focusElement('bat-1', 'node');
      expect(usePlannerStore.getState().planView).toBe('single-line');
      expect(usePlannerStore.getState().selectedNodes.map((n) => n.id)).toEqual(['bat-1']);
      expect(feedbackEvents).toHaveLength(0);

      // 2. Bundled return cable keeps single-line active, selects canonical edge, emits no notice.
      usePlannerStore.getState().focusElement('e-c1-minus', 'edge');
      expect(usePlannerStore.getState().planView).toBe('single-line');
      expect(usePlannerStore.getState().selectedEdges.map((e) => e.id)).toEqual(['e-c1-minus']);
      expect(feedbackEvents).toHaveLength(0);

      // 3. Hidden minus busbar switches to detail view, updates lastCanvasView, selects node, emits German notice.
      usePlannerStore.getState().focusElement('bus-minus', 'node');
      expect(usePlannerStore.getState().planView).toBe('detail');
      expect(usePlannerStore.getState().lastCanvasView).toBe('detail');
      expect(usePlannerStore.getState().selectedNodes.map((n) => n.id)).toEqual(['bus-minus']);
      expect(feedbackEvents).toHaveLength(1);
      expect(feedbackEvents[0]?.type).toBe('info');
      expect(feedbackEvents[0]?.message).toContain('Detailplan');
      expect(feedbackEvents[0]?.message).not.toContain('bus-minus');

      // 4. Read-only share mode also auto-reveals hidden minus busbar without mutating graph/history.
      usePlannerStore.setState({
        readOnlyShare: true,
        planView: 'single-line',
        lastCanvasView: 'single-line',
        selectedNodes: [],
      });
      const nodesBeforeRo = usePlannerStore.getState().nodes;
      const edgesBeforeRo = usePlannerStore.getState().edges;
      usePlannerStore.getState().focusElement('bus-minus', 'node');
      expect(usePlannerStore.getState().planView).toBe('detail');
      expect(usePlannerStore.getState().selectedNodes.map((n) => n.id)).toEqual(['bus-minus']);
      expect(usePlannerStore.getState().nodes).toHaveLength(nodesBeforeRo.length);
      expect(usePlannerStore.getState().edges).toBe(edgesBeforeRo);
      expect(usePlannerStore.getState().historyPast).toHaveLength(0);
      expect(feedbackEvents).toHaveLength(2);

      // 5. Water mode stays unaffected even when planView is 'single-line'.
      usePlannerStore.setState({
        readOnlyShare: false,
        viewMode: 'water',
        planView: 'single-line',
        waterNodes: [
          { id: 'bus-minus', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: { label: 'Tank' } },
          { id: 'w-pump', type: 'pump', position: { x: 200, y: 0 }, data: { label: 'Pumpe' } },
        ],
        waterEdges: [
          { id: 'w-e1', source: 'bus-minus', target: 'w-pump', data: { pipeType: 'fresh', length: 2 } },
        ],
      });
      usePlannerStore.getState().focusElement('bus-minus', 'node');
      expect(usePlannerStore.getState().planView).toBe('single-line');
      expect(feedbackEvents).toHaveLength(2);

      expect(focusEvents.map((e) => `${e.elementType}:${e.id}`)).toEqual([
        'node:bat-1',
        'edge:e-c1-minus',
        'node:bus-minus',
        'node:bus-minus',
        'node:bus-minus',
      ]);
    } finally {
      window.removeEventListener('planner-focus-element', onFocus);
      window.removeEventListener('planner-action-feedback', onFeedback);
    }
  });
});
