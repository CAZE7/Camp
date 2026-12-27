import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Edge, Node } from '@xyflow/react';
import type { CableEdgeData } from '../../lib/domain/cableEdgeData';
import { createPlannerError } from '../../lib/planner/plannerError';
import * as verifyPipeline from '../../lib/verify/pipeline';
import { usePlannerStore } from '../usePlannerStore';
import { useComputePlannerValidation } from '../../components/planner/hooks/usePlannerValidation';
import { useEnergyBalanceState } from '../../components/planner/ui/FloatingMetricsCard';
import { STARTER_TEMPLATE_ID } from '../../components/planner/templates';

const makeBattery = (id = 'bat-1'): Node => ({
  id,
  type: 'battery',
  position: { x: 0, y: 0 },
  data: { label: 'Aufbau', capacity: 100, nominalVoltage: 12, chemistry: 'LiFePO4', role: 'house' },
});

const makeConsumer = (id = 'load-1'): Node => ({
  id,
  type: 'consumer',
  position: { x: 300, y: 0 },
  data: { label: 'Kühlbox', watts: 60, hours: 2 },
});

const makeEdge = (id = 'e-1', source = 'bat-1', target = 'load-1'): Edge<CableEdgeData> => ({
  id,
  source,
  target,
  sourceHandle: 'plus',
  targetHandle: 'plus',
  type: 'cableEdge',
  data: { crossSection: 2.5, length: 2, fuseSize: 15, fuseOffset: 0.15, edgeDomain: 'DC_12V' },
});

function resetStore() {
  usePlannerStore.setState({
    viewMode: 'electric',
    nodes: [makeBattery(), makeConsumer()],
    edges: [makeEdge()],
    electricalRevision: 0,
    waterNodes: [{ id: 'w-1', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: { label: 'Tank' } }],
    waterEdges: [{ id: 'we-1', source: 'w-1', target: 'w-1', data: { length: 1 } }],
    selectedNodes: [],
    selectedEdges: [],
    historyPast: [],
    historyFuture: [],
    canUndo: false,
    canRedo: false,
    plannerErrors: [],
    lockedMutationErrors: [],
    autoWireReport: null,
    autoWirePreview: null,
    waterWarning: null,
  });
}

describe('setPlannerErrors referential equality', () => {
  beforeEach(resetStore);

  it('preserves referential equality when called with an equivalent error array', () => {
    const errA = createPlannerError({
      code: 'CABLE_OVERLOAD',
      severity: 'critical',
      category: 'cable',
      nodeIds: ['bat-1'],
      edgeIds: ['e-1'],
      message: 'Kabel überlastet',
      explanation: 'Betriebsstrom übersteigt zulässige Belastbarkeit.',
      suggestedFix: 'Querschnitt erhöhen.',
      details: { ruleId: 'AMP-001', measuredValue: '40 A' },
    });
    const errADup = createPlannerError({
      code: 'CABLE_OVERLOAD',
      severity: 'critical',
      category: 'cable',
      nodeIds: ['bat-1'],
      edgeIds: ['e-1'],
      message: 'Kabel überlastet',
      explanation: 'Betriebsstrom übersteigt zulässige Belastbarkeit.',
      suggestedFix: 'Querschnitt erhöhen.',
      details: { ruleId: 'AMP-001', measuredValue: '40 A' },
    });

    usePlannerStore.getState().setPlannerErrors([errA]);
    const firstRef = usePlannerStore.getState().plannerErrors;

    // Fresh array + fresh equal objects + duplicate that dedupes to the same list
    usePlannerStore.getState().setPlannerErrors([errADup, { ...errADup }]);
    expect(usePlannerStore.getState().plannerErrors).toBe(firstRef);

    // Calling with empty array twice preserves reference
    usePlannerStore.getState().setPlannerErrors([]);
    const emptyRef = usePlannerStore.getState().plannerErrors;
    usePlannerStore.getState().setPlannerErrors([]);
    expect(usePlannerStore.getState().plannerErrors).toBe(emptyRef);
  });

  it('updates plannerErrors when any error field changes by value', () => {
    const base = createPlannerError({
      code: 'CABLE_OVERLOAD',
      severity: 'critical',
      category: 'cable',
      edgeIds: ['e-1'],
      message: 'Kabel überlastet',
      details: { measuredValue: '40 A' },
    });
    usePlannerStore.getState().setPlannerErrors([base]);
    const firstRef = usePlannerStore.getState().plannerErrors;

    usePlannerStore.getState().setPlannerErrors([
      createPlannerError({
        ...base,
        details: { measuredValue: '80 A' },
      }),
    ]);
    expect(usePlannerStore.getState().plannerErrors).not.toBe(firstRef);
    expect(usePlannerStore.getState().plannerErrors[0]?.details?.measuredValue).toBe('80 A');
  });
});

describe('electricalRevision tracking in graphSlice', () => {
  beforeEach(resetStore);

  it('stays unchanged on position-only, selection-only, dimension-only, and water-only updates', () => {
    const startRev = usePlannerStore.getState().electricalRevision;

    for (let i = 1; i <= 20; i++) {
      usePlannerStore
        .getState()
        .onNodesChange([
          { type: 'position', id: 'load-1', dragging: i < 20, position: { x: 300 + i * 5, y: i } },
        ]);
    }
    usePlannerStore.getState().onNodesChange([{ type: 'select', id: 'load-1', selected: true }]);
    usePlannerStore
      .getState()
      .onNodesChange([
        { type: 'dimensions', id: 'load-1', dimensions: { width: 180, height: 90 }, setAttributes: true },
      ]);
    usePlannerStore.getState().onEdgesChange([{ type: 'select', id: 'e-1', selected: true }]);

    // Water-only updates
    usePlannerStore
      .getState()
      .setWaterNodes([
        { id: 'w-1', type: 'freshWaterTank', position: { x: 10, y: 20 }, data: { label: 'Tank 2' } },
      ]);
    usePlannerStore.getState().setWaterEdges([]);
    usePlannerStore.getState().updateNodeData('w-1', { label: 'Frischwasser' });
    usePlannerStore.getState().handleChangeLength('we-1', 3);

    expect(usePlannerStore.getState().electricalRevision).toBe(startRev);
  });

  it('increments electricalRevision on every electrical mutator in graphSlice', () => {
    const expectIncrement = (label: string, action: () => void) => {
      const before = usePlannerStore.getState().electricalRevision;
      action();
      const after = usePlannerStore.getState().electricalRevision;
      expect(after, `expected ${label} to increment electricalRevision`).toBe(before + 1);
    };

    expectIncrement('setNodes', () =>
      usePlannerStore.getState().setNodes([makeBattery(), makeConsumer(), makeConsumer('load-2')])
    );
    expectIncrement('setEdges', () => usePlannerStore.getState().setEdges([makeEdge()]));
    expectIncrement('addNode (electric)', () =>
      usePlannerStore.getState().addNode('consumer', 'Licht', { x: 600, y: 0 }, 20)
    );
    expectIncrement('onNodesChange (add)', () =>
      usePlannerStore.getState().onNodesChange([{ type: 'add', item: makeConsumer('load-added') }])
    );
    expectIncrement('onNodesChange (replace)', () =>
      usePlannerStore.getState().onNodesChange([
        {
          type: 'replace',
          id: 'load-added',
          item: { ...makeConsumer('load-added'), data: { label: 'Geändert', watts: 120, hours: 2 } },
        },
      ])
    );
    expectIncrement('onNodesChange (remove)', () =>
      usePlannerStore.getState().onNodesChange([{ type: 'remove', id: 'load-added' }])
    );
    expectIncrement('onEdgesChange (add)', () =>
      usePlannerStore.getState().onEdgesChange([{ type: 'add', item: makeEdge('e-2', 'bat-1', 'load-2') }])
    );
    expectIncrement('onEdgesChange (replace)', () =>
      usePlannerStore.getState().onEdgesChange([
        {
          type: 'replace',
          id: 'e-2',
          item: { ...makeEdge('e-2', 'bat-1', 'load-2'), data: { length: 4 } },
        },
      ])
    );
    expectIncrement('onEdgesChange (remove)', () =>
      usePlannerStore.getState().onEdgesChange([{ type: 'remove', id: 'e-2' }])
    );
    expectIncrement('onConnect (electric)', () =>
      usePlannerStore.getState().onConnect({
        source: 'bat-1',
        target: 'load-2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
      })
    );
    expectIncrement('updateNodeData (electric)', () =>
      usePlannerStore.getState().updateNodeData('load-1', { watts: 180 })
    );
    expectIncrement('handleChangeLength (electric)', () =>
      usePlannerStore.getState().handleChangeLength('e-1', 4.5)
    );
    expectIncrement('handleChangeFuseSize', () => usePlannerStore.getState().handleChangeFuseSize('e-1', 25));
    expectIncrement('handleChangeFuseOffset', () =>
      usePlannerStore.getState().handleChangeFuseOffset('e-1', 0.1)
    );
    expectIncrement('handleChangeFuseType', () =>
      usePlannerStore.getState().handleChangeFuseType('e-1', 'midi')
    );
    expectIncrement('handleChangeCableConditions', () =>
      usePlannerStore.getState().handleChangeCableConditions('e-1', { installationCondition: 'engine-bay' })
    );
    expectIncrement('handleChangeFuseI2', () => usePlannerStore.getState().handleChangeFuseI2('e-1', 40));
    expectIncrement('setEdgeIntent (user)', () => usePlannerStore.getState().setEdgeIntent('e-1', 'user'));
    expectIncrement('setEdgeIntent (locked)', () =>
      usePlannerStore.getState().setEdgeIntent('e-1', 'locked', [
        { x: 0, y: 0 },
        { x: 300, y: 0 },
      ])
    );
    // Unlock so subsequent destructive mutators are allowed
    expectIncrement('setEdgeIntent (auto)', () => usePlannerStore.getState().setEdgeIntent('e-1', 'auto'));
    // Test captureLockedWaypoints on a legacy locked edge without waypoints
    usePlannerStore.setState((state) => ({
      edges: state.edges.map((e) =>
        e.id === 'e-1' ? { ...e, data: { ...e.data, locked: true, intent: 'locked' } } : e
      ),
    }));
    expectIncrement('captureLockedWaypoints', () =>
      usePlannerStore.getState().captureLockedWaypoints('e-1', [
        { x: 0, y: 0 },
        { x: 300, y: 0 },
      ])
    );
    expectIncrement('unlock after captureLockedWaypoints', () =>
      usePlannerStore.getState().setEdgeIntent('e-1', 'auto')
    );
    expectIncrement('handleChangeAcProtection', () =>
      usePlannerStore.getState().handleChangeAcProtection('e-1', {
        kind: 'rcbo',
        characteristic: 'B',
        breakingCapacityKA: 6,
      })
    );
    expectIncrement('deleteSelected (electric)', () => {
      const target = usePlannerStore.getState().nodes.find((n) => n.id === 'load-2')!;
      usePlannerStore.setState({ selectedNodes: [target], selectedEdges: [] });
      usePlannerStore.getState().deleteSelected();
    });
    expectIncrement('onLayout (electric)', () => usePlannerStore.getState().onLayout());
    expectIncrement('applyAutoWirePreview', () => {
      usePlannerStore.getState().previewAutoWire();
      usePlannerStore.getState().applyAutoWirePreview();
    });
    expectIncrement('undo', () => usePlannerStore.getState().undo());
    expectIncrement('redo', () => usePlannerStore.getState().redo());
    expectIncrement('applyTemplate', () => {
      expect(usePlannerStore.getState().applyTemplate(STARTER_TEMPLATE_ID)).toBe(true);
    });
    expectIncrement('clearPlan', () => usePlannerStore.getState().clearPlan());
    expectIncrement('importProject', () => {
      expect(
        usePlannerStore.getState().importProject({
          viewMode: 'electric',
          season: 'summer',
          nodes: [makeBattery(), makeConsumer()],
          edges: [makeEdge()],
          waterNodes: [],
          waterEdges: [],
        })
      ).toBe(true);
    });
  });

  it('triggers fresh verifyPlan immediately on electrical mutation and skips verifyPlan on position drags', () => {
    const verifySpy = vi.spyOn(verifyPipeline, 'verifyPlan');
    const { result, unmount } = renderHook(() => useComputePlannerValidation());

    expect(verifySpy).toHaveBeenCalledTimes(1);
    const initialHash = result.current.verificationReport?.certificate.planFingerprintHash;

    // 20 position-only drag frames -> 0 verifyPlan runs
    act(() => {
      for (let i = 1; i <= 20; i++) {
        usePlannerStore
          .getState()
          .onNodesChange([
            { type: 'position', id: 'load-1', dragging: i < 20, position: { x: 300 + i * 8, y: i * 4 } },
          ]);
      }
    });
    expect(verifySpy).toHaveBeenCalledTimes(1);
    expect(result.current.verificationReport?.certificate.planFingerprintHash).toBe(initialHash);

    // Electrical mutation -> immediate fresh verifyPlan run with updated fingerprint
    act(() => {
      usePlannerStore.getState().updateNodeData('load-1', { watts: 960 });
    });
    expect(verifySpy).toHaveBeenCalledTimes(2);
    expect(result.current.verificationReport?.certificate.planFingerprintHash).not.toBe(initialHash);

    unmount();
    verifySpy.mockRestore();
  });

  it('does not re-render useEnergyBalanceState / FloatingMetricsCard during position-only node drags', () => {
    let renderCount = 0;
    const { result, unmount } = renderHook(() => {
      renderCount += 1;
      return useEnergyBalanceState();
    });

    const initialRenderCount = renderCount;
    expect(result.current.hasNodes).toBe(true);

    // 20 position-only drag frames -> 0 re-renders
    act(() => {
      for (let i = 1; i <= 20; i++) {
        usePlannerStore
          .getState()
          .onNodesChange([
            { type: 'position', id: 'load-1', dragging: i < 20, position: { x: 300 + i * 10, y: i * 5 } },
          ]);
      }
    });
    expect(renderCount).toBe(initialRenderCount);

    // Electrical mutation increments electricalRevision -> triggers re-render
    act(() => {
      usePlannerStore.getState().updateNodeData('load-1', { watts: 120 });
    });
    expect(renderCount).toBeGreaterThan(initialRenderCount);

    unmount();
  });
});
