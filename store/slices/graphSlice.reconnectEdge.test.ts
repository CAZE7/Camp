import { beforeEach, describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../lib/domain/cableEdgeData';
import type { PlannerFlowNode } from '../../components/nodes/types';
import { usePlannerStore } from '../usePlannerStore';

const makeElectricNodes = (): PlannerFlowNode[] => [
  {
    id: 'bat-1',
    type: 'battery',
    position: { x: 0, y: 0 },
    data: { label: 'Aufbaubatterie', nominalVoltage: 12, capacity: 100 },
  },
  {
    id: 'bus-plus-a',
    type: 'busbar',
    position: { x: 200, y: 0 },
    data: { label: 'Plus-Sammelschiene A', role: 'plus' },
  },
  {
    id: 'bus-plus-b',
    type: 'busbar',
    position: { x: 200, y: 180 },
    data: { label: 'Plus-Sammelschiene B', role: 'plus' },
  },
  {
    id: 'fuse-1',
    type: 'fuse',
    position: { x: 400, y: 0 },
    data: { label: 'Sicherungskasten' },
  },
  {
    id: 'cons-1',
    type: 'consumer',
    position: { x: 600, y: 0 },
    data: { label: 'Kühlschrank', watts: 60 },
  },
  {
    id: 'shore-1',
    type: 'shorePower',
    position: { x: 0, y: 400 },
    data: { label: 'Landstrom' },
  },
  {
    id: 'inv-1',
    type: 'inverter',
    position: { x: 200, y: 400 },
    data: { label: 'Wechselrichter', continuousPower: 1500 },
  },
  {
    id: 'ac-1',
    type: 'consumer230v',
    position: { x: 450, y: 400 },
    data: { label: 'Steckdose 230 V', watts: 500 },
  },
];

const FULL_EDGE_DATA: CableEdgeData = {
  length: 4.5,
  lengthIsAssumption: false,
  crossSection: 6,
  fuseSize: 40,
  fuseOffset: 0.15,
  fuseType: 'midi',
  i2A: 54,
  acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, poles: 2, residualType: 'A' },
  fuseBreakingCapacity: 2000,
  installationCondition: 'engine_bay',
  ambientC: 60,
  bundledCircuits: 3,
  cableInsulation: 'FLR2X-B',
  manufacturerIzA: 48,
  edgeDomain: 'DC_12V',
  autoWired: true,
  intent: 'auto',
};

describe('graphSlice.reconnectEdge', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      viewMode: 'electric',
      planView: 'detail',
      readOnlyShare: false,
      nodes: makeElectricNodes(),
      edges: [
        {
          id: 'edge-main',
          source: 'bus-plus-a',
          target: 'cons-1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: { ...FULL_EDGE_DATA },
        },
      ],
      waterNodes: [
        {
          id: 'tank-1',
          type: 'freshWaterTank',
          position: { x: 0, y: 0 },
          data: { label: 'Frischwassertank' },
        },
        { id: 'pump-1', type: 'pump', position: { x: 200, y: 0 }, data: { label: 'Pumpe' } },
        { id: 'acc-1', type: 'accumulator', position: { x: 400, y: 0 }, data: { label: 'Druckausgleich' } },
        { id: 'sink-1', type: 'sink', position: { x: 600, y: 0 }, data: { label: 'Spüle' } },
      ],
      waterEdges: [
        {
          id: 'w-edge-1',
          source: 'tank-1',
          target: 'pump-1',
          sourceHandle: 'out',
          targetHandle: 'in',
          type: 'waterPipe',
          data: { pipeType: 'fresh', length: 3.2 },
        },
      ],
      electricalRevision: 10,
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      lockedMutationErrors: [],
      plannerErrors: [],
    });
  });

  it('preserves edge.id and all CableEdgeData fields, promotes auto intent to user, increments revision, and supports single-step undo/redo', () => {
    const result = usePlannerStore.getState().reconnectEdge('edge-main', {
      source: 'bus-plus-b',
      target: 'cons-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
    });

    expect(result).toEqual({ status: 'reconnected', unlockedRoute: false });
    const after = usePlannerStore.getState();
    expect(after.electricalRevision).toBe(11);
    expect(after.historyPast).toHaveLength(1);
    expect(after.canUndo).toBe(true);

    const moved = after.edges.find((e) => e.id === 'edge-main');
    expect(moved).toBeDefined();
    expect(moved?.source).toBe('bus-plus-b');
    expect(moved?.target).toBe('cons-1');
    expect(moved?.sourceHandle).toBe('plus');
    expect(moved?.targetHandle).toBe('plus');
    expect(moved?.data).toMatchObject({
      length: 4.5,
      lengthIsAssumption: false,
      crossSection: 6,
      fuseSize: 40,
      fuseOffset: 0.15,
      fuseType: 'midi',
      i2A: 54,
      acProtection: FULL_EDGE_DATA.acProtection,
      fuseBreakingCapacity: 2000,
      installationCondition: 'engine_bay',
      ambientC: 60,
      bundledCircuits: 3,
      cableInsulation: 'FLR2X-B',
      manufacturerIzA: 48,
      edgeDomain: 'DC_12V',
      autoWired: false,
      intent: 'user',
    });

    // Undo restores previous endpoint & metadata in one step
    usePlannerStore.getState().undo();
    const undone = usePlannerStore.getState().edges.find((e) => e.id === 'edge-main');
    expect(undone?.source).toBe('bus-plus-a');
    expect(undone?.data?.autoWired).toBe(true);
    expect(undone?.data?.intent).toBe('auto');
    expect(usePlannerStore.getState().canRedo).toBe(true);

    // Redo reapplies new endpoint
    usePlannerStore.getState().redo();
    const redone = usePlannerStore.getState().edges.find((e) => e.id === 'edge-main');
    expect(redone?.source).toBe('bus-plus-b');
    expect(redone?.data?.intent).toBe('user');
  });

  it('releases route lock and clears stale lockedWaypoints when reconnecting a locked cable', () => {
    usePlannerStore.setState({
      edges: [
        {
          id: 'edge-locked',
          source: 'bus-plus-a',
          target: 'cons-1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: {
            length: 2.5,
            crossSection: 4,
            fuseSize: 20,
            edgeDomain: 'DC_12V',
            locked: true,
            intent: 'locked',
            lockedWaypoints: [
              { x: 200, y: 20 },
              { x: 400, y: 20 },
              { x: 600, y: 20 },
            ],
          },
        },
      ],
    });

    const result = usePlannerStore.getState().reconnectEdge('edge-locked', {
      source: 'bus-plus-b',
      target: 'cons-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
    });

    expect(result).toEqual({ status: 'reconnected', unlockedRoute: true });
    const moved = usePlannerStore.getState().edges[0];
    expect(moved?.source).toBe('bus-plus-b');
    expect(moved?.data?.locked).toBe(false);
    expect(moved?.data?.intent).toBe('user');
    expect(moved?.data?.lockedWaypoints).toBeUndefined();
    expect(moved?.data?.length).toBe(2.5);
    expect(moved?.data?.crossSection).toBe(4);
    expect(moved?.data?.fuseSize).toBe(20);

    // Undo restores locked state and waypoints
    usePlannerStore.getState().undo();
    const restored = usePlannerStore.getState().edges[0];
    expect(restored?.source).toBe('bus-plus-a');
    expect(restored?.data?.locked).toBe(true);
    expect(restored?.data?.lockedWaypoints).toHaveLength(3);
  });

  it('follows Rule Q: no state update, no history snapshot, and no revision increment on identical drop, invalid target, missing edge, or readOnlyShare', () => {
    const initialEdges = usePlannerStore.getState().edges;

    // 1. Identical endpoints (no-op)
    const sameResult = usePlannerStore.getState().reconnectEdge('edge-main', {
      source: 'bus-plus-a',
      target: 'cons-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
    });
    expect(sameResult).toEqual({ status: 'unchanged' });
    expect(usePlannerStore.getState().edges).toBe(initialEdges);
    expect(usePlannerStore.getState().historyPast).toHaveLength(0);
    expect(usePlannerStore.getState().electricalRevision).toBe(10);

    // 2. Invalid target (DC → AC mismatch)
    const invalidResult = usePlannerStore.getState().reconnectEdge('edge-main', {
      source: 'bus-plus-a',
      target: 'ac-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
    });
    expect(invalidResult).toEqual({ status: 'rejected', reason: 'ac-dc-mismatch' });
    expect(usePlannerStore.getState().edges).toBe(initialEdges);
    expect(usePlannerStore.getState().historyPast).toHaveLength(0);
    expect(usePlannerStore.getState().electricalRevision).toBe(10);

    // 3. Polarity mismatch
    const polarityResult = usePlannerStore.getState().reconnectEdge('edge-main', {
      source: 'bus-plus-a',
      target: 'cons-1',
      sourceHandle: 'plus',
      targetHandle: 'minus',
    });
    expect(polarityResult).toEqual({ status: 'rejected', reason: 'polarity-mismatch' });
    expect(usePlannerStore.getState().edges).toBe(initialEdges);

    // 4. Missing edge ID
    const missingResult = usePlannerStore.getState().reconnectEdge('does-not-exist', {
      source: 'bus-plus-b',
      target: 'cons-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
    });
    expect(missingResult).toEqual({ status: 'blocked', reason: 'not-found' });
    expect(usePlannerStore.getState().edges).toBe(initialEdges);

    // 5. single-line view active
    usePlannerStore.setState({ planView: 'single-line' });
    const singleLineResult = usePlannerStore.getState().reconnectEdge('edge-main', {
      source: 'bus-plus-b',
      target: 'cons-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
    });
    expect(singleLineResult).toEqual({ status: 'blocked', reason: 'single-line' });
    expect(usePlannerStore.getState().edges).toBe(initialEdges);
    usePlannerStore.setState({ planView: 'detail' });

    // 6. readOnlyShare active
    usePlannerStore.setState({ readOnlyShare: true });
    const roResult = usePlannerStore.getState().reconnectEdge('edge-main', {
      source: 'bus-plus-b',
      target: 'cons-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
    });
    expect(roResult).toEqual({ status: 'blocked', reason: 'read-only' });
    expect(usePlannerStore.getState().edges).toBe(initialEdges);
  });

  it('reconnects an AC cable to another valid AC source without false ac-dual-source-backfeed and recomputes edgeDomain', () => {
    const acEdge: Edge<CableEdgeData> = {
      id: 'edge-ac',
      source: 'shore-1',
      target: 'ac-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 5, crossSection: 1.5, fuseSize: 16, edgeDomain: 'AC_230V', intent: 'suggested' },
    };
    usePlannerStore.setState({ edges: [acEdge] });

    const result = usePlannerStore.getState().reconnectEdge('edge-ac', {
      source: 'inv-1',
      target: 'ac-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
    });

    expect(result).toEqual({ status: 'reconnected', unlockedRoute: false });
    const updated = usePlannerStore.getState().edges[0];
    expect(updated?.id).toBe('edge-ac');
    expect(updated?.source).toBe('inv-1');
    expect(updated?.data?.edgeDomain).toBe('AC_230V');
    expect(updated?.data?.intent).toBe('user');
    expect(updated?.data?.length).toBe(5);
    expect(updated?.data?.fuseSize).toBe(16);
  });

  it('reconnects water pipes in water mode while preserving pipe metadata and supporting undo', () => {
    usePlannerStore.setState({ viewMode: 'water' });

    const result = usePlannerStore.getState().reconnectEdge('w-edge-1', {
      source: 'pump-1',
      target: 'acc-1',
      sourceHandle: 'out',
      targetHandle: 'in',
    });

    expect(result).toEqual({ status: 'reconnected', unlockedRoute: false });
    const moved = usePlannerStore.getState().waterEdges[0];
    expect(moved?.id).toBe('w-edge-1');
    expect(moved?.source).toBe('pump-1');
    expect(moved?.target).toBe('acc-1');
    expect(moved?.data).toEqual({ pipeType: 'fresh', length: 3.2 });
    expect(usePlannerStore.getState().historyPast).toHaveLength(1);

    usePlannerStore.getState().undo();
    expect(usePlannerStore.getState().waterEdges[0]?.source).toBe('tank-1');
    expect(usePlannerStore.getState().waterEdges[0]?.target).toBe('pump-1');
  });
});
