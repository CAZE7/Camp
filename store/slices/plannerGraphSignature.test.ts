import { beforeEach, describe, expect, it } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import type { CableEdgeData } from '../../lib/domain/cableEdgeData';
import {
  getElectricalSnapshot,
  getSnapshotCumulativeDrop,
  plannerGraphSignature,
  resolveDcVoltageForElement,
  usePlannerStore,
} from '../usePlannerStore';
import { ERROR_EDGE_Z_INDEX, markErrorEdgesZIndex } from '../../components/planner/utils/errorEdges';

function resetStore(nodes: Node[], edges: Edge<CableEdgeData>[]): void {
  usePlannerStore.setState({
    viewMode: 'electric',
    nodes,
    edges,
    electricalRevision: 0,
    waterNodes: [],
    waterEdges: [],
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

describe('plannerGraphSignature canonical node.data hashing', () => {
  beforeEach(() => {
    resetStore([], []);
  });

  it('changes when any previously omitted electrical node.data field is updated', () => {
    const cases: Array<{
      name: string;
      node: Node;
      patch: Record<string, unknown>;
    }> = [
      {
        name: 'efficiency',
        node: {
          id: 'inv',
          type: 'inverter',
          position: { x: 0, y: 0 },
          data: { watts: 1000, efficiency: 0.9 },
        },
        patch: { efficiency: 0.5 },
      },
      {
        name: 'chargerAmps',
        node: {
          id: 'inv',
          type: 'inverter',
          position: { x: 0, y: 0 },
          data: { watts: 1000, chargerAmps: 30 },
        },
        patch: { chargerAmps: 80 },
      },
      {
        name: 'chargerEfficiency',
        node: {
          id: 'inv',
          type: 'inverter',
          position: { x: 0, y: 0 },
          data: { watts: 1000, chargerAmps: 50, chargerEfficiency: 0.9 },
        },
        patch: { chargerEfficiency: 0.7 },
      },
      {
        name: 'acInputLimitAmps',
        node: {
          id: 'inv',
          type: 'inverter',
          position: { x: 0, y: 0 },
          data: { watts: 2000, acInputLimitAmps: 16 },
        },
        patch: { acInputLimitAmps: 6 },
      },
      {
        name: 'role',
        node: {
          id: 'bat',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { nominalVoltage: 12.8, capacity: 100, role: 'house' },
        },
        patch: { role: 'starter' },
      },
      {
        name: 'bankId',
        node: {
          id: 'bat',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { nominalVoltage: 12.8, capacity: 100, bankId: 'bank-a' },
        },
        patch: { bankId: 'bank-b' },
      },
      {
        name: 'bankTopology',
        node: {
          id: 'bat',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { nominalVoltage: 12.8, capacity: 100, bankTopology: 'parallel' },
        },
        patch: { bankTopology: 'series' },
      },
      {
        name: 'bankSeries',
        node: {
          id: 'bat',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { nominalVoltage: 12.8, capacity: 100, bankSeries: 1 },
        },
        patch: { bankSeries: 2 },
      },
      {
        name: 'bankParallel',
        node: {
          id: 'bat',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { nominalVoltage: 12.8, capacity: 100, bankParallel: 1 },
        },
        patch: { bankParallel: 2 },
      },
      {
        name: 'vmp',
        node: { id: 'sol', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 200, vmp: 18, isc: 11 } },
        patch: { vmp: 36 },
      },
      {
        name: 'isc',
        node: { id: 'sol', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 200, vmp: 18, isc: 11 } },
        patch: { isc: 14 },
      },
      {
        name: 'interlocked',
        node: { id: 'ts', type: 'transferSwitch', position: { x: 0, y: 0 }, data: { interlocked: true } },
        patch: { interlocked: false },
      },
    ];

    for (const { name, node, patch } of cases) {
      const before = plannerGraphSignature([node], []);
      const updatedNode: Node = { ...node, data: { ...node.data, ...patch } };
      const after = plannerGraphSignature([updatedNode], []);
      expect(after, `expected plannerGraphSignature to change for field "${name}"`).not.toBe(before);
    }
  });

  it('stays invariant across position drags, selection changes, presentation-only edits, key order, and handles non-finite numbers deterministically', () => {
    const baseNode: Node = {
      id: 'bat',
      type: 'battery',
      position: { x: 0, y: 0 },
      selected: false,
      data: { label: 'Aufbau', notes: 'Erstversion', nominalVoltage: 12.8, capacity: 100, role: 'house' },
    };
    const baseSig = plannerGraphSignature([baseNode], []);

    // Drag / position + selection change (same data reference)
    const draggedNode: Node = { ...baseNode, position: { x: 420, y: 180 }, selected: true, dragging: true };
    expect(plannerGraphSignature([draggedNode], [])).toBe(baseSig);

    // Presentation-only edits (`label`, `notes`) + reordered keys + undefined/function values
    const renamedNode: Node = {
      ...baseNode,
      data: {
        role: 'house',
        capacity: 100,
        nominalVoltage: 12.8,
        label: 'Neue Beschriftung',
        notes: 'Geänderte Notiz',
        ignoredUndefined: undefined,
        ignoredFn: () => 1,
      },
    };
    expect(plannerGraphSignature([renamedNode], [])).toBe(baseSig);

    // Non-finite numbers (`NaN` vs `Infinity` vs `null`) remain distinct
    const nanNode: Node = { ...baseNode, data: { nominalVoltage: Number.NaN } };
    const infNode: Node = { ...baseNode, data: { nominalVoltage: Number.POSITIVE_INFINITY } };
    const nullNode: Node = { ...baseNode, data: { nominalVoltage: null } };
    expect(plannerGraphSignature([nanNode], [])).not.toBe(plannerGraphSignature([infNode], []));
    expect(plannerGraphSignature([nanNode], [])).not.toBe(plannerGraphSignature([nullNode], []));
  });
});

describe('calculatePathVoltageDrop cache invalidation on Inspector edits', () => {
  beforeEach(() => {
    resetStore([], []);
  });

  it('invalidates pathDropCache immediately on inverter efficiency edit without replacing state.edges', () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { nominalVoltage: 12.8, capacity: 200 } },
      { id: 'sh', type: 'shunt', position: { x: 200, y: 0 }, data: { label: 'Shunt' } },
      {
        id: 'inv',
        type: 'inverter',
        position: { x: 400, y: 0 },
        data: { watts: 1000, continuousPower: 1000, efficiency: 0.95 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e1',
        source: 'bat',
        target: 'sh',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 16, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e2',
        source: 'sh',
        target: 'inv',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 16, edgeDomain: 'DC_12V' },
      },
    ];
    resetStore(nodes, edges);

    const edgesRefBefore = usePlannerStore.getState().edges;
    const dropBefore = usePlannerStore.getState().calculatePathVoltageDrop('sh');
    expect(dropBefore).toBeGreaterThan(0);

    usePlannerStore.getState().updateNodeData('inv', { efficiency: 0.5 });

    expect(usePlannerStore.getState().edges).toBe(edgesRefBefore);
    const dropAfter = usePlannerStore.getState().calculatePathVoltageDrop('sh');
    expect(dropAfter).toBeGreaterThan(dropBefore);
  });

  it('invalidates pathDropCache immediately on chargerAmps edit without replacing state.edges', () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { nominalVoltage: 12.8, capacity: 200 } },
      { id: 'bus', type: 'busbar', position: { x: 200, y: 0 }, data: { label: 'Schiene' } },
      {
        id: 'inv',
        type: 'inverter',
        position: { x: 400, y: 0 },
        data: { watts: 200, continuousPower: 200, efficiency: 0.9, chargerAmps: 10 },
      },
      { id: 'shore', type: 'shorePower', position: { x: 600, y: 0 }, data: { rating: 16 } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e1',
        source: 'bat',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 10, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e2',
        source: 'bus',
        target: 'inv',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 10, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e3',
        source: 'shore',
        target: 'inv',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: { length: 2, crossSection: 2.5, edgeDomain: 'AC_230V' },
      },
    ];
    resetStore(nodes, edges);

    const edgesRefBefore = usePlannerStore.getState().edges;
    const dropBefore = usePlannerStore.getState().calculatePathVoltageDrop('bus');

    usePlannerStore.getState().updateNodeData('inv', { chargerAmps: 100 });

    expect(usePlannerStore.getState().edges).toBe(edgesRefBefore);
    const dropAfter = usePlannerStore.getState().calculatePathVoltageDrop('bus');
    expect(dropAfter).toBeGreaterThan(dropBefore);
  });

  it('invalidates pathDropCache immediately on battery bankTopology and role edits', () => {
    const nodes: Node[] = [
      {
        id: 'bat1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          nominalVoltage: 12.8,
          capacity: 100,
          role: 'house',
          bankId: 'main',
          bankTopology: 'parallel',
          bankSeries: 1,
          bankParallel: 2,
        },
      },
      {
        id: 'bat2',
        type: 'battery',
        position: { x: 0, y: 160 },
        data: {
          nominalVoltage: 12.8,
          capacity: 100,
          role: 'house',
          bankId: 'main',
          bankTopology: 'parallel',
          bankSeries: 1,
          bankParallel: 2,
        },
      },
      { id: 'bus', type: 'busbar', position: { x: 240, y: 0 }, data: { label: 'Schiene' } },
      { id: 'load', type: 'consumer', position: { x: 480, y: 0 }, data: { watts: 480 } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e1',
        source: 'bat1',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 3, crossSection: 10, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e2',
        source: 'bus',
        target: 'load',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 10, edgeDomain: 'DC_12V' },
      },
    ];
    resetStore(nodes, edges);

    const edgesRefBefore = usePlannerStore.getState().edges;
    const dropParallel = usePlannerStore.getState().calculatePathVoltageDrop('bus');
    expect(dropParallel).toBeGreaterThan(0);

    // Switching topology to 2S halves current at 24 V -> lower drop
    usePlannerStore
      .getState()
      .updateNodeData('bat1', { bankTopology: 'series', bankSeries: 2, bankParallel: 1 });
    usePlannerStore
      .getState()
      .updateNodeData('bat2', { bankTopology: 'series', bankSeries: 2, bankParallel: 1 });
    expect(usePlannerStore.getState().edges).toBe(edgesRefBefore);
    const dropSeries = usePlannerStore.getState().calculatePathVoltageDrop('bus');
    expect(dropSeries).toBeLessThan(dropParallel);

    // Changing battery role on a house battery changes DC-DC output-side voltage fallback & drop
    const roleNodes: Node[] = [
      {
        id: 'bat-starter',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { nominalVoltage: 12.0, capacity: 80, role: 'starter' },
      },
      { id: 'sh', type: 'shunt', position: { x: 180, y: 0 }, data: { label: 'Shunt' } },
      { id: 'dcdc', type: 'dcdcCharger', position: { x: 360, y: 0 }, data: { amps: 30, efficiency: 0.9 } },
      {
        id: 'bat-house',
        type: 'battery',
        position: { x: 540, y: 0 },
        data: { nominalVoltage: 24.0, capacity: 100, role: 'house' },
      },
    ];
    const roleEdges: Edge<CableEdgeData>[] = [
      {
        id: 'e-in-1',
        source: 'bat-starter',
        target: 'sh',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 3, crossSection: 10, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-in-2',
        source: 'sh',
        target: 'dcdc',
        sourceHandle: 'plus',
        targetHandle: 'in',
        data: { length: 2, crossSection: 10, edgeDomain: 'DC_12V' },
      },
    ];
    resetStore(roleNodes, roleEdges);
    const roleEdgesRef = usePlannerStore.getState().edges;
    const dropBeforeRole = usePlannerStore.getState().calculatePathVoltageDrop('sh');
    expect(dropBeforeRole).toBeGreaterThan(0);

    // Changing bat-house role from 'house' to 'starter' removes the 24 V house fallback -> lower vOut & drop
    usePlannerStore.getState().updateNodeData('bat-house', { role: 'starter' });
    expect(usePlannerStore.getState().edges).toBe(roleEdgesRef);
    const dropAfterRole = usePlannerStore.getState().calculatePathVoltageDrop('sh');
    expect(dropAfterRole).toBeLessThan(dropBeforeRole);
  });

  it('invalidates pathDropCache immediately on solar vmp and isc edits', () => {
    const nodes: Node[] = [
      { id: 'sol', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 400, vmp: 20, isc: 22 } },
      { id: 'mppt', type: 'mppt', position: { x: 240, y: 0 }, data: { rating: 40 } },
      {
        id: 'bat',
        type: 'battery',
        position: { x: 480, y: 0 },
        data: { nominalVoltage: 12.8, capacity: 100 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-pv',
        source: 'sol',
        target: 'mppt',
        sourceHandle: 'plus',
        targetHandle: 'pv_in',
        data: { length: 6, crossSection: 4, edgeDomain: 'Solar' },
      },
      {
        id: 'e-bat',
        source: 'mppt',
        target: 'bat',
        sourceHandle: 'batt_out',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 10, edgeDomain: 'DC_12V' },
      },
    ];
    resetStore(nodes, edges);

    const edgesRefBefore = usePlannerStore.getState().edges;
    const dropAt20V = usePlannerStore.getState().calculatePathVoltageDrop('mppt');
    expect(dropAt20V).toBeGreaterThan(0);

    // Higher Vmp reduces PV string current -> lower drop on solar cable
    usePlannerStore.getState().updateNodeData('sol', { vmp: 40 });
    expect(usePlannerStore.getState().edges).toBe(edgesRefBefore);
    const dropAt40V = usePlannerStore.getState().calculatePathVoltageDrop('mppt');
    expect(dropAt40V).toBeLessThan(dropAt20V);

    // Editing isc changes the signature even when watts/vmp stay fixed
    const sigBeforeIsc = plannerGraphSignature(
      usePlannerStore.getState().nodes,
      usePlannerStore.getState().edges
    );
    usePlannerStore.getState().updateNodeData('sol', { isc: 12 });
    expect(
      plannerGraphSignature(usePlannerStore.getState().nodes, usePlannerStore.getState().edges)
    ).not.toBe(sigBeforeIsc);
  });

  it('invalidates pathDropCache for interlocked edits, direct setState, and custom graph arguments', () => {
    const nodes: Node[] = [
      { id: 'shore', type: 'shorePower', position: { x: 0, y: 0 }, data: { rating: 16 } },
      { id: 'ts', type: 'transferSwitch', position: { x: 200, y: 0 }, data: { interlocked: true } },
      { id: 'load', type: 'consumer230v', position: { x: 400, y: 0 }, data: { watts: 2300 } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e1',
        source: 'shore',
        target: 'ts',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: { length: 5, crossSection: 2.5, edgeDomain: 'AC_230V' },
      },
      {
        id: 'e2',
        source: 'ts',
        target: 'load',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: { length: 5, crossSection: 2.5, edgeDomain: 'AC_230V' },
      },
    ];
    resetStore(nodes, edges);

    const sigBefore = plannerGraphSignature(
      usePlannerStore.getState().nodes,
      usePlannerStore.getState().edges
    );
    usePlannerStore.getState().updateNodeData('ts', { interlocked: false });
    expect(
      plannerGraphSignature(usePlannerStore.getState().nodes, usePlannerStore.getState().edges)
    ).not.toBe(sigBefore);

    // Direct setState (without incrementing electricalRevision) and customNodes must also invalidate
    const dcNodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { nominalVoltage: 12.8 } },
      { id: 'sh', type: 'shunt', position: { x: 200, y: 0 }, data: {} },
      { id: 'inv', type: 'inverter', position: { x: 400, y: 0 }, data: { watts: 1000, efficiency: 0.95 } },
    ];
    const dcEdges: Edge<CableEdgeData>[] = [
      {
        id: 'e1',
        source: 'bat',
        target: 'sh',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 16, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e2',
        source: 'sh',
        target: 'inv',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 16, edgeDomain: 'DC_12V' },
      },
    ];
    usePlannerStore.setState({ nodes: dcNodes, edges: dcEdges });
    const dropInitial = usePlannerStore.getState().calculatePathVoltageDrop('sh', dcNodes, dcEdges);

    const modifiedDcNodes: Node[] = dcNodes.map((n) =>
      n.id === 'inv' ? { ...n, data: { ...n.data, efficiency: 0.5 } } : n
    );
    // Same dcEdges reference, customNodes passed directly without touching electricalRevision
    const dropCustom = usePlannerStore.getState().calculatePathVoltageDrop('sh', modifiedDcNodes, dcEdges);
    expect(dropCustom).toBeGreaterThan(dropInitial);
  });

  it('updates FlowCanvas errorMarkedEdges zIndex immediately after inverter efficiency edit', () => {
    // Topology: bat --(e1: 16 mm², 2 m)--> sh --(e2: 16 mm², 0.5 m)--> inv (800 W)
    // At efficiency 0.95: I ≈ 66 A, cumulative drop on e1+e2 < 3 % (0.384 V at 12.8 V).
    // At efficiency 0.40: I ≈ 156 A, cumulative drop at sh alone pushes e2 > 3 % -> ERROR_EDGE_Z_INDEX.
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { nominalVoltage: 12.8, capacity: 200 } },
      { id: 'sh', type: 'shunt', position: { x: 200, y: 0 }, data: { label: 'Shunt' } },
      {
        id: 'inv',
        type: 'inverter',
        position: { x: 400, y: 0 },
        data: { watts: 800, continuousPower: 800, efficiency: 0.95 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e1',
        source: 'bat',
        target: 'sh',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1.5, crossSection: 16, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e2',
        source: 'sh',
        target: 'inv',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 0.5, crossSection: 16, edgeDomain: 'DC_12V' },
      },
    ];
    resetStore(nodes, edges);

    const computeErrorMarkedEdges = () => {
      const state = usePlannerStore.getState();
      return markErrorEdgesZIndex(
        state.edges,
        state.nodes,
        (sourceId) => state.calculatePathVoltageDrop(sourceId, state.nodes, state.edges),
        () => undefined,
        state.edges
      );
    };

    const edgesRefBefore = usePlannerStore.getState().edges;
    const before = computeErrorMarkedEdges();
    expect(before.find((e) => e.id === 'e2')?.zIndex).toBeUndefined();

    usePlannerStore.getState().updateNodeData('inv', { efficiency: 0.4 });
    expect(usePlannerStore.getState().edges).toBe(edgesRefBefore);

    const after = computeErrorMarkedEdges();
    expect(after.find((e) => e.id === 'e2')?.zIndex).toBe(ERROR_EDGE_Z_INDEX);

    usePlannerStore.getState().updateNodeData('inv', { efficiency: 0.95 });
    const recovered = computeErrorMarkedEdges();
    expect(recovered.find((e) => e.id === 'e2')?.zIndex).toBeUndefined();
  });
});

describe('ElectricalSnapshot dcVoltageIslands & resolveDcVoltageForElement', () => {
  it('resolves per-island DC voltages for edges and nodes on a 51.2 V house + 12 V starter plan', () => {
    const nodes: Node[] = [
      {
        id: 'starter',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Starterbatterie', nominalVoltage: 12, chemistry: 'AGM', role: 'starter' },
      },
      {
        id: 'dcdc',
        type: 'dcdcCharger',
        position: { x: 200, y: 0 },
        data: { label: 'Orion 12/48-15', amps: 15, efficiency: 0.9 },
      },
      {
        id: 'house',
        type: 'battery',
        position: { x: 400, y: 0 },
        data: { label: 'Aufbaubank 48V', nominalVoltage: 51.2, chemistry: 'LiFePO4', role: 'house' },
      },
      {
        id: 'mppt',
        type: 'mpptController',
        position: { x: 0, y: 200 },
        data: { label: 'Starter-MPPT', amps: 10, maxPvVoltage: 75, maxPvIsc: 15 },
      },
      {
        id: 'pv',
        type: 'solar',
        position: { x: -200, y: 200 },
        data: { label: '100W Panel', watts: 100, vmp: 18, voc: 22, isc: 6 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-starter',
        source: 'starter',
        target: 'dcdc',
        sourceHandle: 'plus',
        targetHandle: 'dc_in_plus',
        data: { length: 6, crossSection: 16, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-house',
        source: 'dcdc',
        target: 'house',
        sourceHandle: 'dc_out_plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 16, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-mppt-starter',
        source: 'mppt',
        target: 'starter',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 4, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-pv',
        source: 'pv',
        target: 'mppt',
        sourceHandle: 'plus',
        targetHandle: 'pv_plus',
        data: { length: 3, crossSection: 4, edgeDomain: 'Solar' },
      },
    ];

    resetStore(nodes, edges);
    const snapshot = getElectricalSnapshot(usePlannerStore.getState());

    expect(snapshot.dcSystemVoltage).toBe(51.2);
    expect(snapshot.dcVoltageIslands.islands.length).toBeGreaterThanOrEqual(2);
    expect(resolveDcVoltageForElement(snapshot, { edgeId: 'e-starter' })).toBe(12);
    expect(resolveDcVoltageForElement(snapshot, { edgeId: 'e-house' })).toBe(51.2);
    expect(resolveDcVoltageForElement(snapshot, { edgeId: 'e-mppt-starter' })).toBe(12);
    expect(resolveDcVoltageForElement(snapshot, { nodeId: 'starter' })).toBe(12);
    expect(resolveDcVoltageForElement(snapshot, { nodeId: 'house' })).toBe(51.2);
    expect(resolveDcVoltageForElement(snapshot, { nodeId: 'dcdc' })).toBe(51.2);
    expect(resolveDcVoltageForElement(snapshot, { nodeId: 'mppt' })).toBe(12);
    expect(getSnapshotCumulativeDrop(snapshot, 'starter')).toBeGreaterThanOrEqual(0);
  });

  it('returns undefined on voltage-conflict and unassigned-bank-topology islands (Rule M)', () => {
    const conflictNodes: Node[] = [
      {
        id: 'b12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: '12V', nominalVoltage: 12, chemistry: 'AGM', role: 'house' },
      },
      {
        id: 'b24',
        type: 'battery',
        position: { x: 0, y: 120 },
        data: { label: '24V', nominalVoltage: 24, chemistry: 'AGM', role: 'house' },
      },
      { id: 'bus', type: 'busbar', position: { x: 200, y: 60 }, data: { label: 'Plus' } },
    ];
    const conflictEdges: Edge<CableEdgeData>[] = [
      {
        id: 'e-12',
        source: 'b12',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 16, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-24',
        source: 'b24',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 16, edgeDomain: 'DC_12V' },
      },
    ];

    resetStore(conflictNodes, conflictEdges);
    const conflictSnapshot = getElectricalSnapshot(usePlannerStore.getState());
    expect(resolveDcVoltageForElement(conflictSnapshot, { edgeId: 'e-12' })).toBeUndefined();
    expect(resolveDcVoltageForElement(conflictSnapshot, { edgeId: 'e-24' })).toBeUndefined();
    expect(resolveDcVoltageForElement(conflictSnapshot, { nodeId: 'bus' })).toBeUndefined();
    expect(resolveDcVoltageForElement(conflictSnapshot, { nodeId: 'b12' })).toBeUndefined();

    // Two undeclared same-voltage batteries wired together -> unassigned-bank-topology
    const unassignedNodes: Node[] = [
      {
        id: 'u1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Bat 1', nominalVoltage: 12.8, chemistry: 'LiFePO4', role: 'house' },
      },
      {
        id: 'u2',
        type: 'battery',
        position: { x: 0, y: 120 },
        data: { label: 'Bat 2', nominalVoltage: 12.8, chemistry: 'LiFePO4', role: 'house' },
      },
      { id: 'ubus', type: 'busbar', position: { x: 200, y: 60 }, data: { label: 'Plus' } },
    ];
    const unassignedEdges: Edge<CableEdgeData>[] = [
      {
        id: 'eu-1',
        source: 'u1',
        target: 'ubus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 16, edgeDomain: 'DC_12V' },
      },
      {
        id: 'eu-2',
        source: 'u2',
        target: 'ubus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 16, edgeDomain: 'DC_12V' },
      },
    ];

    resetStore(unassignedNodes, unassignedEdges);
    const unassignedSnapshot = getElectricalSnapshot(usePlannerStore.getState());
    expect(resolveDcVoltageForElement(unassignedSnapshot, { edgeId: 'eu-1' })).toBeUndefined();
    expect(resolveDcVoltageForElement(unassignedSnapshot, { nodeId: 'ubus' })).toBeUndefined();
  });

  it('isolates 48 V DC upstream drop from 230 V AC inverter outputs in getSnapshotCumulativeDrop and calculatePathVoltageDrop', () => {
    const nodes: Node[] = [
      {
        id: 'bat-48',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: '48V Bank', nominalVoltage: 51.2, capacity: 100, chemistry: 'LiFePO4', role: 'house' },
      },
      {
        id: 'inv-48',
        type: 'inverter',
        position: { x: 250, y: 0 },
        data: { label: 'WR 3000W', watts: 3000, continuousPower: 3000 },
      },
      {
        id: 'ac-load',
        type: 'consumer230v',
        position: { x: 500, y: 0 },
        data: { label: 'Heizlüfter', watts: 2000 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-dc-48',
        source: 'bat-48',
        target: 'inv-48',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 8, crossSection: 6, fuseSize: 80, fuseType: 'mega' },
      },
      {
        id: 'e-ac-230',
        source: 'inv-48',
        target: 'ac-load',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: { edgeDomain: 'AC_230V', length: 10, crossSection: 2.5, fuseSize: 16 },
      },
    ];

    resetStore(nodes, edges);
    const state = usePlannerStore.getState();
    const snapshot = getElectricalSnapshot(state);

    const dcDropAtInv = getSnapshotCumulativeDrop(snapshot, 'inv-48', 'DC_12V');
    const acDropAtInv = getSnapshotCumulativeDrop(snapshot, 'inv-48', 'AC_230V');

    expect(Number(dcDropAtInv)).toBeGreaterThan(2);
    expect(Number(acDropAtInv)).toBe(0);
    // Repeat lookup hits the per-(nodeId, domain) cache without cross-contamination
    expect(getSnapshotCumulativeDrop(snapshot, 'inv-48', 'DC_12V')).toBe(dcDropAtInv);
    expect(getSnapshotCumulativeDrop(snapshot, 'inv-48', 'AC_230V')).toBe(acDropAtInv);

    expect(Number(state.calculatePathVoltageDrop('inv-48', nodes, edges, 'DC_12V'))).toBeCloseTo(
      Number(dcDropAtInv),
      6
    );
    expect(Number(state.calculatePathVoltageDrop('inv-48', nodes, edges, 'AC_230V'))).toBe(0);
  });
});
