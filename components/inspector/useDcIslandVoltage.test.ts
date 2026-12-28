import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Edge } from '@xyflow/react';
import * as dcVoltageIslands from '../../lib/electricalGraph/dcVoltageIslands';
import type { PlannerFlowNode } from '../nodes/types';
import { TEMPLATE_AUTARK_24V, TEMPLATE_AUTARK_48V } from '../planner/templates';
import {
  resolveInspectorEdgeDcDisplayVoltage,
  resolveInspectorEdgeDcVoltage,
  resolveInspectorNodeDcDisplayVoltage,
  resolveInspectorNodeDcVoltage,
  useDcIslandVoltage,
} from './useDcIslandVoltage';

describe('useDcIslandVoltage & pure inspector DC island helpers', () => {
  it('resolves starter (12V) and house (51.2V) islands independently on TEMPLATE_AUTARK_48V', () => {
    const nodes = TEMPLATE_AUTARK_48V.nodes as PlannerFlowNode[];
    const edges = TEMPLATE_AUTARK_48V.edges as Edge[];
    const { result } = renderHook(() => useDcIslandVoltage(nodes, edges));
    const model = result.current;

    expect(resolveInspectorNodeDcVoltage('starter-1', model, nodes)).toBe(12);
    expect(resolveInspectorNodeDcDisplayVoltage('starter-1', model, nodes)).toBe(12);
    expect(resolveInspectorEdgeDcVoltage('e-starter-dcdc', model)).toBe(12);
    expect(resolveInspectorEdgeDcDisplayVoltage('e-starter-dcdc', model)).toBe(12);

    expect(resolveInspectorNodeDcVoltage('battery-1', model, nodes)).toBe(51.2);
    expect(resolveInspectorNodeDcDisplayVoltage('battery-1', model, nodes)).toBe(48);
    expect(resolveInspectorNodeDcVoltage('fusebox-1', model, nodes)).toBe(51.2);
    expect(resolveInspectorNodeDcVoltage('inverter-1', model, nodes)).toBe(51.2);
    expect(resolveInspectorNodeDcVoltage('charger-1', model, nodes)).toBe(51.2);
    // Multi-side isolating converter (`dcdcCharger`) uses converterOutputIslandId (48V house side)
    expect(resolveInspectorNodeDcVoltage('charger-2', model, nodes)).toBe(51.2);
    expect(resolveInspectorNodeDcDisplayVoltage('charger-2', model, nodes)).toBe(48);

    expect(resolveInspectorEdgeDcVoltage('e-batt-plus', model)).toBe(51.2);
    expect(resolveInspectorEdgeDcDisplayVoltage('e-batt-plus', model)).toBe(48);
  });

  it('resolves starter (12V) and house (25.6V) islands independently on TEMPLATE_AUTARK_24V', () => {
    const nodes = TEMPLATE_AUTARK_24V.nodes as PlannerFlowNode[];
    const edges = TEMPLATE_AUTARK_24V.edges as Edge[];
    const { result } = renderHook(() => useDcIslandVoltage(nodes, edges));
    const model = result.current;

    expect(resolveInspectorNodeDcVoltage('starter-1', model, nodes)).toBe(12);
    expect(resolveInspectorNodeDcDisplayVoltage('starter-1', model, nodes)).toBe(12);
    expect(resolveInspectorNodeDcVoltage('battery-1', model, nodes)).toBe(25.6);
    expect(resolveInspectorNodeDcDisplayVoltage('battery-1', model, nodes)).toBe(24);
    expect(resolveInspectorNodeDcVoltage('charger-2', model, nodes)).toBe(25.6);
    expect(resolveInspectorNodeDcDisplayVoltage('charger-2', model, nodes)).toBe(24);
  });

  it('returns undefined on voltage-conflict and unassigned-bank-topology islands (Rule M)', () => {
    const conflictNodes: PlannerFlowNode[] = [
      {
        id: 'bat-12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: '12V', nominalVoltage: 12.8, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'bat-48',
        type: 'battery',
        position: { x: 0, y: 120 },
        data: { label: '48V', nominalVoltage: 51.2, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'fuse-conflict',
        type: 'fuse',
        position: { x: 200, y: 60 },
        data: { label: 'Sicherung', rating: 60, fuseType: 'midi' },
      },
    ];
    const conflictEdges: Edge[] = [
      {
        id: 'e-12-fuse',
        source: 'bat-12',
        sourceHandle: 'plus',
        target: 'fuse-conflict',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-48-fuse',
        source: 'bat-48',
        sourceHandle: 'plus',
        target: 'fuse-conflict',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
    ];

    const { result: conflictResult } = renderHook(() => useDcIslandVoltage(conflictNodes, conflictEdges));
    expect(
      resolveInspectorNodeDcVoltage('fuse-conflict', conflictResult.current, conflictNodes)
    ).toBeUndefined();
    expect(
      resolveInspectorNodeDcDisplayVoltage('fuse-conflict', conflictResult.current, conflictNodes)
    ).toBeUndefined();
    expect(resolveInspectorEdgeDcVoltage('e-12-fuse', conflictResult.current)).toBeUndefined();
    expect(resolveInspectorEdgeDcDisplayVoltage('e-12-fuse', conflictResult.current)).toBeUndefined();

    // Two undeclared batteries on the same island -> unassigned-bank-topology
    const unassignedNodes: PlannerFlowNode[] = [
      {
        id: 'bat-a',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Bat A', nominalVoltage: 12.8, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'bat-b',
        type: 'battery',
        position: { x: 0, y: 120 },
        data: { label: 'Bat B', nominalVoltage: 12.8, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'fuse-unassigned',
        type: 'fuse',
        position: { x: 200, y: 60 },
        data: { label: 'Sicherung', rating: 60, fuseType: 'midi' },
      },
    ];
    const unassignedEdges: Edge[] = [
      {
        id: 'e-a-fuse',
        source: 'bat-a',
        sourceHandle: 'plus',
        target: 'fuse-unassigned',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-b-fuse',
        source: 'bat-b',
        sourceHandle: 'plus',
        target: 'fuse-unassigned',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
    ];

    const { result: unassignedResult } = renderHook(() =>
      useDcIslandVoltage(unassignedNodes, unassignedEdges)
    );
    expect(
      resolveInspectorNodeDcVoltage('fuse-unassigned', unassignedResult.current, unassignedNodes)
    ).toBeUndefined();
    expect(resolveInspectorEdgeDcVoltage('e-a-fuse', unassignedResult.current)).toBeUndefined();
    expect(resolveInspectorEdgeDcDisplayVoltage('e-a-fuse', unassignedResult.current)).toBeUndefined();
  });

  it('falls back to getSystemVoltage only for unconnected non-battery nodes', () => {
    const nodes: PlannerFlowNode[] = [
      {
        id: 'bat-48',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: '48V', nominalVoltage: 51.2, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'fuse-unconnected',
        type: 'fuse',
        position: { x: 200, y: 0 },
        data: { label: 'Neu', rating: 60, fuseType: 'midi' },
      },
    ];
    const { result } = renderHook(() => useDcIslandVoltage(nodes, []));
    expect(resolveInspectorNodeDcVoltage('fuse-unconnected', result.current, nodes)).toBe(51.2);
    expect(resolveInspectorNodeDcDisplayVoltage('fuse-unconnected', result.current, nodes)).toBe(48);
  });

  it('memoizes resolveDcVoltageIslands across rerenders with unchanged references and reuses existingModel', () => {
    const spy = vi.spyOn(dcVoltageIslands, 'resolveDcVoltageIslands');
    const nodes = TEMPLATE_AUTARK_48V.nodes as PlannerFlowNode[];
    const edges = TEMPLATE_AUTARK_48V.edges as Edge[];

    const { result, rerender } = renderHook(({ n, e, existing }) => useDcIslandVoltage(n, e, existing), {
      initialProps: {
        n: nodes,
        e: edges,
        existing: undefined as dcVoltageIslands.DcVoltageIslandModel | undefined,
      },
    });
    expect(spy).toHaveBeenCalledTimes(1);
    const firstModel = result.current;

    rerender({ n: nodes, e: edges, existing: undefined });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result.current).toBe(firstModel);

    // Passing existingModel skips resolveDcVoltageIslands completely
    const { result: reusedResult } = renderHook(() => useDcIslandVoltage(nodes, edges, firstModel));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(reusedResult.current).toBe(firstModel);

    spy.mockRestore();
  });
});
