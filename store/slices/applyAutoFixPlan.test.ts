import { beforeEach, describe, expect, it } from 'vitest';
import { usePlannerStore } from '../usePlannerStore';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../lib/domain/cableEdgeData';

function makeEdge(id: string, data: CableEdgeData): Edge<CableEdgeData> {
  return {
    id,
    source: 'bat1',
    target: 'load1',
    sourceHandle: 'plus',
    targetHandle: 'plus',
    data,
  };
}

describe('store/slices/graphSlice — applyAutoFixPlan', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      nodes: [],
      edges: [
        makeEdge('e1', { crossSection: 16, fuseSize: 80, fuseOffset: 0.45, i2A: 120 }),
        makeEdge('e2', { crossSection: 4, fuseSize: 20, fuseOffset: 0.1, i2A: 27 }),
      ],
      waterNodes: [],
      waterEdges: [],
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      readOnlyShare: false,
      viewMode: 'electric',
      planView: 'detail',
      electricalRevision: 1,
    });
  });

  it('wendet mehrere Kanten-Patches atomar in genau einem Undo-Schritt an und leert i2A bei fuseSize-Änderung', () => {
    const applied = usePlannerStore.getState().applyAutoFixPlan([
      { edgeId: 'e1', crossSection: 25, fuseSize: 63, fuseOffset: 0 },
      { edgeId: 'e2', crossSection: 6 },
    ]);

    expect(applied).toBe(2);

    const after = usePlannerStore.getState();
    expect(after.electricalRevision).toBe(2);
    expect(after.historyPast).toHaveLength(1);
    expect(after.canUndo).toBe(true);

    const e1 = after.edges.find((e) => e.id === 'e1');
    const e2 = after.edges.find((e) => e.id === 'e2');
    expect(e1?.data?.crossSection).toBe(25);
    expect(e1?.data?.fuseSize).toBe(63);
    expect(e1?.data?.fuseOffset).toBe(0);
    expect(e1?.data?.i2A).toBeUndefined();

    // e2 hat fuseSize nicht geändert → i2A bleibt erhalten
    expect(e2?.data?.crossSection).toBe(6);
    expect(e2?.data?.fuseSize).toBe(20);
    expect(e2?.data?.i2A).toBe(27);

    // Ein einziger Undo-Schritt macht beide Kanten zusammen rückgängig
    usePlannerStore.getState().undo();
    const undone = usePlannerStore.getState();
    expect(undone.edges.find((e) => e.id === 'e1')?.data).toMatchObject({
      crossSection: 16,
      fuseSize: 80,
      fuseOffset: 0.45,
      i2A: 120,
    });
    expect(undone.edges.find((e) => e.id === 'e2')?.data).toMatchObject({
      crossSection: 4,
      fuseSize: 20,
      i2A: 27,
    });
  });

  it('sperrt Mutationen im readOnlyShare-Modus vollständig', () => {
    usePlannerStore.setState({ readOnlyShare: true });

    const applied = usePlannerStore
      .getState()
      .applyAutoFixPlan([{ edgeId: 'e1', crossSection: 25, fuseSize: 63, fuseOffset: 0 }]);

    expect(applied).toBe(0);
    const state = usePlannerStore.getState();
    expect(state.edges.find((e) => e.id === 'e1')?.data?.crossSection).toBe(16);
    expect(state.historyPast).toHaveLength(0);
    expect(state.electricalRevision).toBe(1);
  });

  it('erzeugt bei wirkungslosen oder ungültigen Patches keinen History-Eintrag (Regel Q)', () => {
    const applied = usePlannerStore.getState().applyAutoFixPlan([
      { edgeId: 'e1', crossSection: 16, fuseSize: 80, fuseOffset: 0.45 },
      { edgeId: 'e2', crossSection: -5, fuseSize: 0, fuseOffset: -1 },
      { edgeId: 'missing-edge', crossSection: 10 },
    ]);

    expect(applied).toBe(0);
    const state = usePlannerStore.getState();
    expect(state.historyPast).toHaveLength(0);
    expect(state.electricalRevision).toBe(1);
  });
});
