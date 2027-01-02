/**
 * lib/electricalGraph/currentFlow.reachability.test.ts
 *
 * Unit tests for BFS reachability (`canReach`), bypass detection (`hasBypass`),
 * mandatory fixed-source sums (`mandatorySum`), and lazy edge-excluding
 * `undeterminedEdge` behavior — including parallel busbar meshes with >256
 * simple paths.
 */
import { describe, expect, it } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import { computeCableCurrents } from './currentFlow';
import { verifyPlan } from '../verify';

type PlanNode = Node;
type PlanEdge = Edge;

const node = (id: string, type: string, data: Record<string, unknown>): PlanNode => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data,
});

const edge = (
  id: string,
  source: string,
  target: string,
  sourceHandle: string,
  targetHandle: string,
  data: Record<string, unknown> = {}
): PlanEdge => ({
  id,
  source,
  target,
  sourceHandle,
  targetHandle,
  data,
});

/**
 * Builds a 2-wide, `stages`-deep bipartite busbar ladder (`2^(stages-1)` simple
 * paths between stage 0 and stage `stages - 1`). With `stages = 10`, there are
 * 512 (> PATH_CAP = 256) distinct simple paths across the ladder.
 */
function buildParallelBusbarLadder(stages: number): {
  nodes: PlanNode[];
  edges: PlanEdge[];
  entryIds: [string, string];
  exitIds: [string, string];
} {
  const nodes: PlanNode[] = [];
  const edges: PlanEdge[] = [];

  for (let s = 0; s < stages; s++) {
    nodes.push(node(`bus-${s}-a`, 'busbar', { label: `Bus ${s}A` }));
    nodes.push(node(`bus-${s}-b`, 'busbar', { label: `Bus ${s}B` }));
  }

  for (let s = 0; s < stages - 1; s++) {
    edges.push(
      edge(`e-lad-${s}-aa`, `bus-${s}-a`, `bus-${s + 1}-a`, 'plus', 'plus', { length: 1, crossSection: 10 })
    );
    edges.push(
      edge(`e-lad-${s}-ab`, `bus-${s}-a`, `bus-${s + 1}-b`, 'plus', 'plus', { length: 1, crossSection: 10 })
    );
    edges.push(
      edge(`e-lad-${s}-ba`, `bus-${s}-b`, `bus-${s + 1}-a`, 'plus', 'plus', { length: 1, crossSection: 10 })
    );
    edges.push(
      edge(`e-lad-${s}-bb`, `bus-${s}-b`, `bus-${s + 1}-b`, 'plus', 'plus', { length: 1, crossSection: 10 })
    );
  }

  return {
    nodes,
    edges,
    entryIds: ['bus-0-a', 'bus-0-b'],
    exitIds: [`bus-${stages - 1}-a`, `bus-${stages - 1}-b`],
  };
}

describe('BFS reachability, bypass logic, mandatorySum, and undeterminedEdge', () => {
  it('detects flexible-source bypass across >256 parallel busbar paths without double-injecting charger load flow', () => {
    // 10-stage ladder => 2^9 = 512 simple paths (> PATH_CAP = 256).
    const ladder = buildParallelBusbarLadder(10);
    const nodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }),
      node('chg', 'acBatteryCharger', { label: 'Ladegerät 30A', amps: 30 }),
      node('load', 'consumer', { label: 'Last 10A', watts: 120 }),
      ...ladder.nodes,
    ];
    const edges: PlanEdge[] = [
      edge('e-bat-entry-a', 'bat', ladder.entryIds[0], 'plus', 'plus', { length: 1, crossSection: 10 }),
      edge('e-bat-entry-b', 'bat', ladder.entryIds[1], 'plus', 'plus', { length: 1, crossSection: 10 }),
      edge('e-chg-entry-a', 'chg', ladder.entryIds[0], 'plus', 'plus', { length: 1, crossSection: 10 }),
      edge('e-exit-load', ladder.exitIds[0], 'load', 'plus', 'plus', { length: 1, crossSection: 10 }),
      ...ladder.edges,
    ];

    const model = computeCableCurrents({ nodes, edges });
    const loadEdge = model.byEdgeId.get('e-exit-load');
    const chargerEdge = model.byEdgeId.get('e-chg-entry-a');

    // Load receives 10 A from the flexible battery (bypass exists -> charger does not double-inject).
    expect(loadEdge?.operatingCurrent).toBeCloseTo(10, 2);
    expect(loadEdge?.calculationMethod).toBe('flow-model');
    expect(loadEdge?.upstreamSources).not.toContain('chg');
    // Charger edge carries its 30 A charge flow to the battery.
    expect(chargerEdge?.operatingCurrent).toBeCloseTo(30, 2);
    expect(chargerEdge?.calculationMethod).toBe('flow-model');
  });

  it('splits mandatory load pro-rata across multiple fixed sources when no flexible bypass exists', () => {
    // Series topology in DC plus net:
    // bat <-> busIn <-> chg1 (30 A) & chg2 (60 A) <-> busOut <-> load (108 W = 9 A).
    // Both chg1 and chg2 charge bat (entering (a1) + (a4b)), while passThrough blocks
    // isFixedSource so load has NO bypass to bat without passing through a fixed source.
    // mandatorySum = 30 + 60 = 90 A => chg1 delivers 3 A, chg2 delivers 6 A to busOut -> load (9 A).
    const nodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      node('bus-in', 'busbar', { label: 'Eingangsschiene' }),
      node('chg-1', 'acBatteryCharger', { label: 'Quelle 30A', amps: 30 }),
      node('chg-2', 'acBatteryCharger', { label: 'Quelle 60A', amps: 60 }),
      node('bus-out', 'busbar', { label: 'Ausgangsschiene' }),
      node('load', 'consumer', { label: 'Pflichtlast 9A', watts: 108 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-bat-in', 'bat', 'bus-in', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-chg1-in', 'chg-1', 'bus-in', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-chg2-in', 'chg-2', 'bus-in', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-chg1-out', 'chg-1', 'bus-out', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-chg2-out', 'chg-2', 'bus-out', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-out-load', 'bus-out', 'load', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
    ];

    const model = computeCableCurrents({ nodes, edges });

    // Charge flows to battery confirm (a1) + (a4b) path was taken.
    expect(model.byEdgeId.get('e-chg1-in')?.operatingCurrent).toBeCloseTo(30, 2);
    expect(model.byEdgeId.get('e-chg2-in')?.operatingCurrent).toBeCloseTo(60, 2);
    // Pro-rata mandatory supply via mandatorySum: 9 * (30/90) = 3 A, 9 * (60/90) = 6 A.
    expect(model.byEdgeId.get('e-chg1-out')?.operatingCurrent).toBeCloseTo(3, 2);
    expect(model.byEdgeId.get('e-chg2-out')?.operatingCurrent).toBeCloseTo(6, 2);
    expect(model.byEdgeId.get('e-out-load')?.operatingCurrent).toBeCloseTo(9, 2);
  });

  it('marks bridge cables feeding an unconfigured load as undetermined and non-bridge cables as no-flow even with >256 parallel paths', () => {
    // 10-stage ladder (512 parallel paths) between bat and bus-9-a/b, plus a single
    // bridge cable to an unconfigured load (no watts/amps).
    // Additionally attach a parallel bypass cable directly from bat to bus-9-a,
    // and an unused stub cable off bus-9-b.
    const ladder = buildParallelBusbarLadder(10);
    const nodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      node('load-unknown', 'consumer', { label: 'Unkonfigurierte Last' }),
      node('stub-bus', 'busbar', { label: 'Leerer Abzweig' }),
      ...ladder.nodes,
    ];
    const edges: PlanEdge[] = [
      edge('e-bat-entry-a', 'bat', ladder.entryIds[0], 'plus', 'plus'),
      edge('e-bat-entry-b', 'bat', ladder.entryIds[1], 'plus', 'plus'),
      // Single bridge cable feeding the unconfigured load: removing it disconnects load-unknown from bat.
      edge('e-bridge-unknown', ladder.exitIds[0], 'load-unknown', 'plus', 'plus'),
      // Unused stub: removing it leaves load-unknown connected to bat.
      edge('e-unused-stub', ladder.exitIds[1], 'stub-bus', 'plus', 'plus'),
      ...ladder.edges,
    ];

    const model = computeCableCurrents({ nodes, edges });

    // Bridge cable MUST be undetermined (null).
    const bridge = model.byEdgeId.get('e-bridge-unknown');
    expect(bridge?.operatingCurrent).toBeNull();
    expect(bridge?.calculationMethod).toBe('undetermined');

    // Parallel ladder edges have >256 alternate paths around any single edge -> NOT undetermined (0 A / no-flow).
    const ladderEdge = model.byEdgeId.get('e-lad-0-aa');
    expect(ladderEdge?.operatingCurrent).toBe(0);
    expect(ladderEdge?.calculationMethod).toBe('no-flow');

    const entryA = model.byEdgeId.get('e-bat-entry-a');
    expect(entryA?.operatingCurrent).toBe(0);
    expect(entryA?.calculationMethod).toBe('no-flow');

    // Unrelated stub edge is also not a bridge for load-unknown.
    const stub = model.byEdgeId.get('e-unused-stub');
    expect(stub?.operatingCurrent).toBe(0);
    expect(stub?.calculationMethod).toBe('no-flow');
  });

  it('recognizes a parallel bypass cable around a direct bridge to an unconfigured load even when >256 paths go through the first edge', () => {
    // Construct a graph where `e-main-feed` feeds a 10-stage ladder (512 paths) to
    // `load-unknown`, AND a single parallel bypass `e-bypass` connects `bat` directly
    // to `load-unknown` (via a bypass busbar).
    // With old PATH_CAP=256 enumeration + post-filtering, if all 256 enumerated paths
    // traversed `e-main-feed`, post-filtering would falsely report `e-main-feed` as undetermined.
    // With edge-excluding BFS, `canReach` skips `e-main-feed` and immediately finds `e-bypass`.
    const ladder = buildParallelBusbarLadder(10);
    const nodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      node('bus-bypass', 'busbar', { label: 'Bypass-Schiene' }),
      node('load-unknown', 'consumer', { label: 'Unkonfigurierte Last' }),
      ...ladder.nodes,
    ];
    const edges: PlanEdge[] = [
      // First in lexicographical order so DFS would explore all 512 ladder paths through e-a-main-feed first.
      edge('e-a-main-feed', 'bat', ladder.entryIds[0], 'plus', 'plus'),
      edge('e-a-main-exit', ladder.exitIds[0], 'load-unknown', 'plus', 'plus'),
      // Lexicographically last parallel bypass around e-a-main-feed and the entire ladder.
      edge('e-z-bypass-1', 'bat', 'bus-bypass', 'plus', 'plus'),
      edge('e-z-bypass-2', 'bus-bypass', 'load-unknown', 'plus', 'plus'),
      ...ladder.edges,
    ];

    const model = computeCableCurrents({ nodes, edges });

    // Neither e-a-main-feed nor e-z-bypass-1 is a bridge because the other path reaches bat.
    expect(model.byEdgeId.get('e-a-main-feed')?.operatingCurrent).toBe(0);
    expect(model.byEdgeId.get('e-a-main-feed')?.calculationMethod).toBe('no-flow');
    expect(model.byEdgeId.get('e-z-bypass-1')?.operatingCurrent).toBe(0);
    expect(model.byEdgeId.get('e-z-bypass-1')?.calculationMethod).toBe('no-flow');
  });

  it('preserves undeterminedEdge pass-through across fixed sources and keeps known-flow edges as flow-model', () => {
    // bat <-> busIn <-> chg1 (fixed source, 0 supply so no charge flow) & chg2 (fixed source, 0 supply)
    // <-> busOut <-> load-unknown & load-known (120 W = 10 A).
    // undeterminedEdge allows passing through fixed sources:
    // - e-chg1-out has a parallel path via chg2 -> 0 A (no-flow)
    // - e-out-unknown is a bridge to load-unknown -> null (undetermined)
    // - e-bat-known (feeding a configured load from bat directly) has known flow > 0 -> flow-model
    const nodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      node('bus-in', 'busbar', { label: 'Eingang' }),
      node('chg-1', 'acBatteryCharger', { label: 'Lader 1', amps: 0 }),
      node('chg-2', 'acBatteryCharger', { label: 'Lader 2', amps: 0 }),
      node('bus-out', 'busbar', { label: 'Ausgang' }),
      node('load-unknown', 'consumer', { label: 'Unbekannt' }),
      node('load-known', 'consumer', { label: 'Bekannt 10A', watts: 120 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-bat-in', 'bat', 'bus-in', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-chg1-in', 'chg-1', 'bus-in', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-chg2-in', 'chg-2', 'bus-in', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-chg1-out', 'chg-1', 'bus-out', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-chg2-out', 'chg-2', 'bus-out', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-out-unknown', 'bus-out', 'load-unknown', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-known', 'bat', 'load-known', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
    ];

    const model = computeCableCurrents({ nodes, edges });

    // Parallel fixed-source branches allow bypass in undeterminedEdge -> no-flow (0 A).
    expect(model.byEdgeId.get('e-chg1-out')?.operatingCurrent).toBe(0);
    expect(model.byEdgeId.get('e-chg1-out')?.calculationMethod).toBe('no-flow');
    // Bridge to unconfigured load -> undetermined (null).
    expect(model.byEdgeId.get('e-out-unknown')?.operatingCurrent).toBeNull();
    expect(model.byEdgeId.get('e-out-unknown')?.calculationMethod).toBe('undetermined');
    // Known-flow edge skips undeterminedEdge and stays flow-model with 10 A.
    expect(model.byEdgeId.get('e-bat-known')?.operatingCurrent).toBeCloseTo(10, 2);
    expect(model.byEdgeId.get('e-bat-known')?.calculationMethod).toBe('flow-model');
  });

  it('keeps valid 0 A cables as no-flow when an unrelated disconnected unconfigured consumer exists', () => {
    const nodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      node('bus', 'busbar', { label: 'Verteiler' }),
      node('idle-bus', 'busbar', { label: 'Leerer Abzweig' }),
      node('orphan-unknown', 'consumer', { label: 'Unverbundener Verbraucher' }),
    ];
    const edges: PlanEdge[] = [
      edge('e-bat-bus', 'bat', 'bus', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bus-idle', 'bus', 'idle-bus', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
    ];

    const model = computeCableCurrents({ nodes, edges });

    expect(model.byEdgeId.get('e-bat-bus')?.operatingCurrent).toBe(0);
    expect(model.byEdgeId.get('e-bat-bus')?.calculationMethod).toBe('no-flow');
    expect(model.byEdgeId.get('e-bus-idle')?.operatingCurrent).toBe(0);
    expect(model.byEdgeId.get('e-bus-idle')?.calculationMethod).toBe('no-flow');
  });

  it('marks only bridges of a reachable unconfigured consumer as undetermined when an orphan unconfigured consumer is also present', () => {
    const nodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      node('bus-a', 'busbar', { label: 'Zweig A' }),
      node('bus-b', 'busbar', { label: 'Zweig B' }),
      node('idle-bus', 'busbar', { label: 'Leerer Abzweig' }),
      node('connected-unknown', 'consumer', { label: 'Verbundener Verbraucher' }),
      node('orphan-unknown', 'consumer', { label: 'Unverbundener Verbraucher' }),
    ];
    const edges: PlanEdge[] = [
      edge('e-bat-bus-a', 'bat', 'bus-a', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bus-a-unknown', 'bus-a', 'connected-unknown', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-bus-b', 'bat', 'bus-b', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bus-b-idle', 'bus-b', 'idle-bus', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
    ];

    const model = computeCableCurrents({ nodes, edges });

    // Bridge edges feeding the reachable unconfigured consumer remain undetermined.
    expect(model.byEdgeId.get('e-bat-bus-a')?.operatingCurrent).toBeNull();
    expect(model.byEdgeId.get('e-bat-bus-a')?.calculationMethod).toBe('undetermined');
    expect(model.byEdgeId.get('e-bus-a-unknown')?.operatingCurrent).toBeNull();
    expect(model.byEdgeId.get('e-bus-a-unknown')?.calculationMethod).toBe('undetermined');

    // Unrelated 0 A edges are not poisoned by either consumer.
    expect(model.byEdgeId.get('e-bat-bus-b')?.operatingCurrent).toBe(0);
    expect(model.byEdgeId.get('e-bat-bus-b')?.calculationMethod).toBe('no-flow');
    expect(model.byEdgeId.get('e-bus-b-idle')?.operatingCurrent).toBe(0);
    expect(model.byEdgeId.get('e-bus-b-idle')?.calculationMethod).toBe('no-flow');
  });

  it('reports 0 A (no-flow) for a cable inside a disconnected island containing an unconfigured consumer', () => {
    const nodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      node('bus', 'busbar', { label: 'Hauptverteiler' }),
      node('island-bus', 'busbar', { label: 'Insel-Verteiler' }),
      node('island-unknown', 'consumer', { label: 'Insel-Verbraucher' }),
    ];
    const edges: PlanEdge[] = [
      edge('e-bat-bus', 'bat', 'bus', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-island-unknown', 'island-bus', 'island-unknown', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
    ];

    const model = computeCableCurrents({ nodes, edges });

    expect(model.byEdgeId.get('e-bat-bus')?.operatingCurrent).toBe(0);
    expect(model.byEdgeId.get('e-bat-bus')?.calculationMethod).toBe('no-flow');
    expect(model.byEdgeId.get('e-island-unknown')?.operatingCurrent).toBe(0);
    expect(model.byEdgeId.get('e-island-unknown')?.calculationMethod).toBe('no-flow');
  });
});

describe('fixed-source branch (a2) per-sink pro-rata sharing', () => {
  it('computes full 15.65 A on two independent 3600 W inverter circuits and triggers AMP-001 violations on undersized cables', () => {
    const nodes: PlanNode[] = [
      node('inv-1', 'inverter', { label: 'Wechselrichter 1', continuousPower: 3600, watts: 3600 }),
      node('load-1', 'consumer230v', { label: 'Heizung 1', watts: 3600 }),
      node('inv-2', 'inverter', { label: 'Wechselrichter 2', continuousPower: 3600, watts: 3600 }),
      node('load-2', 'consumer230v', { label: 'Heizung 2', watts: 3600 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-ac-1', 'inv-1', 'load-1', 'ac_out', 'plus', {
        edgeDomain: 'AC_230V',
        length: 2,
        crossSection: 1.5,
      }),
      edge('e-ac-2', 'inv-2', 'load-2', 'ac_out', 'plus', {
        edgeDomain: 'AC_230V',
        length: 2,
        crossSection: 1.5,
      }),
    ];

    const model = computeCableCurrents({ nodes, edges });
    expect(model.byEdgeId.get('e-ac-1')?.operatingCurrent).toBeCloseTo(3600 / 230, 2);
    expect(model.byEdgeId.get('e-ac-2')?.operatingCurrent).toBeCloseTo(3600 / 230, 2);

    const report = verifyPlan({ nodes, edges });
    const ampCheck = report.passes
      .flatMap((pass) => pass.checks)
      .find((c) => c.ruleId === 'AMP-001-ib-in-iz');
    const acViolations = (ampCheck?.events ?? []).filter(
      (event) =>
        event.kind === 'VIOLATION' &&
        event.severity === 'CRITICAL_SAFETY' &&
        (event.entity.id === 'e-ac-1' || event.entity.id === 'e-ac-2')
    );
    expect(acViolations.map((event) => event.entity.id).sort()).toEqual(['e-ac-1', 'e-ac-2']);
  });

  it('does not dilute a 1000 W inverter when an independent 3000 W powerstation is present in the same plan', () => {
    const nodes: PlanNode[] = [
      node('inv-1', 'inverter', { label: 'Wechselrichter 1000W', continuousPower: 1000, watts: 1000 }),
      node('load-inv', 'consumer230v', { label: 'Kaffeemaschine', watts: 1000 }),
      node('ps-1', 'powerstation', { label: 'Powerstation 3000W', continuousPower: 3000 }),
      node('load-ps', 'consumer230v', { label: 'Induktionsfeld', watts: 3000 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-inv-load', 'inv-1', 'load-inv', 'ac_out', 'plus', {
        edgeDomain: 'AC_230V',
        length: 2,
        crossSection: 1.5,
      }),
      edge('e-ps-load', 'ps-1', 'load-ps', 'ac_out', 'plus', {
        edgeDomain: 'AC_230V',
        length: 2,
        crossSection: 2.5,
      }),
    ];

    const model = computeCableCurrents({ nodes, edges });
    expect(model.byEdgeId.get('e-inv-load')?.operatingCurrent).toBeCloseTo(1000 / 230, 2);
    expect(model.byEdgeId.get('e-ps-load')?.operatingCurrent).toBeCloseTo(3000 / 230, 2);
  });

  it('splits load pro-rata between two parallel inverters sharing one AC busbar', () => {
    const nodes: PlanNode[] = [
      node('inv-1', 'inverter', { label: 'WR 2000W', continuousPower: 2000, watts: 2000 }),
      node('inv-2', 'inverter', { label: 'WR 4000W', continuousPower: 4000, watts: 4000 }),
      node('ac-bus', 'busbar', { label: 'AC-Verteiler' }),
      node('load-1', 'consumer230v', { label: 'Heizlüfter 1500W', watts: 1500 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-inv1-bus', 'inv-1', 'ac-bus', 'ac_out', 'plus', { edgeDomain: 'AC_230V' }),
      edge('e-inv2-bus', 'inv-2', 'ac-bus', 'ac_out', 'plus', { edgeDomain: 'AC_230V' }),
      edge('e-bus-load', 'ac-bus', 'load-1', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
    ];

    const model = computeCableCurrents({ nodes, edges });
    // Pro-rata across shared AC busbar: 2000/(2000+4000) = 1/3 => 500 W, 4000/6000 = 2/3 => 1000 W.
    expect(model.byEdgeId.get('e-inv1-bus')?.operatingCurrent).toBeCloseTo(500 / 230, 2);
    expect(model.byEdgeId.get('e-inv2-bus')?.operatingCurrent).toBeCloseTo(1000 / 230, 2);
    expect(model.byEdgeId.get('e-bus-load')?.operatingCurrent).toBeCloseTo(1500 / 230, 2);
  });

  it('caps an overloaded fixed source at its own supply and distributes output proportionally across multiple sinks', () => {
    // Battery-less DC net so acBatteryCharger runs in branch (a2) with fixed supply = 10 A.
    const nodes: PlanNode[] = [
      node('chg-1', 'acBatteryCharger', { label: 'Netzteil 10A', amps: 10 }),
      node('dc-bus', 'busbar', { label: 'DC-Verteiler' }),
      node('load-1', 'consumer', { label: 'Last A 8A', watts: 96 }),
      node('load-2', 'consumer', { label: 'Last B 12A', watts: 144 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-chg-bus', 'chg-1', 'dc-bus', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bus-load1', 'dc-bus', 'load-1', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bus-load2', 'dc-bus', 'load-2', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
    ];

    const model = computeCableCurrents({ nodes, edges });
    // Supply = 10 A; demand = 8 A + 12 A = 20 A -> scaled by 10/20 = 0.5 => 4 A and 6 A.
    expect(model.byEdgeId.get('e-chg-bus')?.operatingCurrent).toBeCloseTo(10, 2);
    expect(model.byEdgeId.get('e-bus-load1')?.operatingCurrent).toBeCloseTo(4, 2);
    expect(model.byEdgeId.get('e-bus-load2')?.operatingCurrent).toBeCloseTo(6, 2);
  });

  it('blocks non-solar controller ports from entering the PV graph and bridges passthrough fuses with unknown polarity', () => {
    const nodes: PlanNode[] = [
      node('pv-1', 'solar', { label: 'PV 200W', watts: 200, voc: 24, vmp: 20, imp: 10, isc: 10.8 }),
      node('pv-fuse', 'fuse', { label: 'PV-Sicherung', rating: 15 }),
      node('pv-bus', 'busbar', { label: 'PV-Bus', role: 'positive', rating: 100 }),
      node('mppt-1', 'mpptController', { label: 'MPPT', maxCurrent: 30 }),
      node('ps-1', 'powerstation', { label: 'Powerstation', continuousPower: 1000 }),
      node('dc-bus', 'busbar', { label: 'DC-Bus', role: 'positive', rating: 100 }),
      node('note-1', 'note', { label: 'Notiz' }),
    ];
    const edges: PlanEdge[] = [
      // Solar -> fuse (unknown target handle) -> busbar -> mppt solar_in
      edge('e-pv-fuse', 'pv-1', 'pv-fuse', 'plus', 'in', { edgeDomain: 'Solar' }),
      edge('e-fuse-bus', 'pv-fuse', 'pv-bus', 'out', 'plus', { edgeDomain: 'DC_12V' }),
      // Mismatched polarity bridge on passthrough busbar should be ignored
      edge('e-pv-bus-minus', 'pv-1', 'pv-bus', 'plus', 'minus', { edgeDomain: 'Solar' }),
      edge('e-bus-mppt', 'pv-bus', 'mppt-1', 'plus', 'solar_in_plus', { edgeDomain: 'Solar' }),
      // Blocked controller edges: MPPT DC output and Powerstation DC port mis-tagged as Solar
      edge('e-mppt-dc-blocked', 'mppt-1', 'dc-bus', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e-bus-ps-blocked', 'dc-bus', 'ps-1', 'plus', 'dc_in_plus', { edgeDomain: 'Solar' }),
      // Non-electrical node edge must be ignored cleanly
      edge('e-note', 'dc-bus', 'note-1', 'plus', 'in', { edgeDomain: 'DC_12V' }),
    ];

    const model = computeCableCurrents({ nodes, edges });
    expect(model.byEdgeId.get('e-pv-fuse')?.operatingCurrent).toBeGreaterThan(0);
    expect(model.byEdgeId.get('e-fuse-bus')?.operatingCurrent).toBeGreaterThan(0);
    expect(model.byEdgeId.get('e-mppt-dc-blocked')?.operatingCurrent ?? 0).toBe(0);
    expect(model.byEdgeId.get('e-bus-ps-blocked')?.operatingCurrent ?? 0).toBe(0);
    expect(model.byEdgeId.get('e-note')?.operatingCurrent ?? 0).toBe(0);
  });

  it('handles inverter AC-in charger demand, unknown AC loads, amps-only consumers, and DC voltage conflicts', () => {
    // 1) MultiPlus (inverter with chargerAmps) connected to shorePower + known 230V load
    const nodesKnown: PlanNode[] = [
      node('shore', 'shorePower', { label: 'Landstrom', maxCurrent: 16 }),
      node('inv', 'inverter', {
        label: 'MultiPlus',
        continuousPower: 1600,
        chargerAmps: 50,
        chargerEfficiency: 90,
      }),
      node('ac-load', 'consumer230v', { label: 'Boiler', watts: 690 }),
      node('bat', 'battery', { label: 'Aufbau', role: 'house', capacity: 200, nominalVoltage: 12.8 }),
      node('dc-amps', 'consumer', { label: 'Kompressor', amps: 6 }),
      node('dc-empty', 'consumer', { label: 'Unbekannt' }),
    ];
    const edgesKnown: PlanEdge[] = [
      edge('e-shore-inv', 'shore', 'inv', 'ac_out', 'ac_in', { edgeDomain: 'AC_230V' }),
      edge('e-inv-ac', 'inv', 'ac-load', 'ac_out', 'plus', { edgeDomain: 'AC_230V' }),
      edge('e-bat-inv-p', 'bat', 'inv', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-inv-m', 'bat', 'inv', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-amps-p', 'bat', 'dc-amps', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-empty-p', 'bat', 'dc-empty', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
    ];

    const modelKnown = computeCableCurrents({ nodes: nodesKnown, edges: edgesKnown });
    // Pass-through 690W/230V = 3 A + charger (50A * 12.8V / 230V / 0.9) ≈ 3.09 A => ~6.09 A
    expect(modelKnown.byEdgeId.get('e-shore-inv')?.operatingCurrent).toBeGreaterThan(5.5);
    expect(modelKnown.byEdgeId.get('e-bat-amps-p')?.operatingCurrent).toBeCloseTo(6, 2);
    expect(modelKnown.byEdgeId.get('e-bat-empty-p')?.operatingCurrent ?? 0).toBe(0);

    // 2) Same MultiPlus with unknown 230V load (no watts) + DC voltage conflict (12V + 24V)
    const nodesConflict: PlanNode[] = [
      node('shore', 'shorePower', { label: 'Landstrom', maxCurrent: 16 }),
      node('inv', 'inverter', { label: 'MultiPlus', continuousPower: 1600, chargerAmps: 50 }),
      node('ac-unk', 'consumer230v', { label: 'Unbekannte Steckdose' }),
      node('b12', 'battery', { label: '12V', role: 'house', capacity: 100, nominalVoltage: 12.8 }),
      node('b24', 'battery', { label: '24V', role: 'house', capacity: 100, nominalVoltage: 25.6 }),
      node('bus', 'busbar', { label: 'Bus', role: 'positive', rating: 200 }),
      node('dc-w', 'consumer', { label: 'Kühlbox', watts: 60 }),
    ];
    const edgesConflict: PlanEdge[] = [
      edge('e-shore-inv', 'shore', 'inv', 'ac_out', 'ac_in', { edgeDomain: 'AC_230V' }),
      edge('e-inv-ac', 'inv', 'ac-unk', 'ac_out', 'plus', { edgeDomain: 'AC_230V' }),
      edge('e-b12-bus', 'b12', 'bus', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-b24-bus', 'b24', 'bus', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bus-inv', 'bus', 'inv', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bus-dc', 'bus', 'dc-w', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
    ];

    const modelConflict = computeCableCurrents({ nodes: nodesConflict, edges: edgesConflict });
    const hasConflict = [...modelConflict.dcVoltageIslands.islandById.values()].some(
      (island) => island.status === 'voltage-conflict'
    );
    expect(hasConflict).toBe(true);
    expect(modelConflict.byEdgeId.get('e-bus-dc')?.operatingCurrent ?? 0).toBe(0);
  });

  it('parses string numberField values, bridges series PV panels through fuses with mixed handles, and handles cross-domain solar/shore nodes', () => {
    const nodes: PlanNode[] = [
      node('bat', 'battery', { label: '', role: 'house', capacity: '100,5', nominalVoltage: 12.8 }),
      node('c-str', 'consumer', { label: '  ', watts: '120,0' }),
      node('c-neg', 'consumer', { label: 'Negativ', watts: '-10', amps: 'abc' }),
      node('inv0', 'inverter', { label: 'WR 0W', continuousPower: 0 }),
      node('pv1', 'solar', { label: 'PV 1', watts: 150, voc: 22, vmp: 18, imp: 8.3, isc: 9 }),
      node('pv2', 'roofSolar', { label: 'PV 2', watts: 150, voc: 22, vmp: 18, imp: 8.3, isc: 9 }),
      node('pv-fuse', 'fuse', { label: 'PV Fuse', rating: 20 }),
      node('mppt', 'mpptController', { label: 'MPPT', maxCurrent: 30 }),
      node('shore', 'shorePower', { label: 'Landstrom', maxCurrent: 16 }),
    ];
    const edges: PlanEdge[] = [
      // String-parsed DC consumer + invalid negative/NaN consumer + 0W inverter
      edge('e-bat-str', 'bat', 'c-str', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-neg', 'bat', 'c-neg', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-inv0', 'bat', 'inv0', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      // Series PV panels: pv1+ -> pv2- and pv2+ -> pv-fuse(plus) -> pv-fuse(out/unknown) -> mppt(solar_in_plus)
      edge('e-pv-ser', 'pv1', 'pv2', 'plus', 'minus', { edgeDomain: 'Solar' }),
      edge('e-pv2-fuse', 'pv2', 'pv-fuse', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e-fuse-mppt', 'pv-fuse', 'mppt', 'out', 'solar_in_plus', { edgeDomain: 'Solar' }),
      edge('e-pv1-mppt-m', 'pv1', 'mppt', 'minus', 'solar_in_minus', { edgeDomain: 'Solar' }),
      // Cross-domain edges: solar in AC net, shorePower in DC net
      edge('e-pv-ac', 'pv1', 'shore', 'ac_out', 'ac_out', { edgeDomain: 'AC_230V' }),
      edge('e-shore-dc', 'shore', 'bat', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
    ];

    const model = computeCableCurrents({ nodes, edges });
    expect(model.byEdgeId.get('e-bat-str')?.operatingCurrent).toBeCloseTo(120 / (12.8 * 0.9375), 1);
    expect(model.byEdgeId.get('e-bat-neg')?.operatingCurrent ?? 0).toBe(0);
    expect(model.byEdgeId.get('e-bat-inv0')?.operatingCurrent ?? 0).toBe(0);
    expect(model.byEdgeId.has('e-pv2-fuse')).toBe(true);
    expect(model.byEdgeId.has('e-fuse-mppt')).toBe(true);
  });
});
