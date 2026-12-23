import { describe, expect, it, vi } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import type { CableEdgeData } from '../../edges/CableEdge';
import { ERROR_EDGE_Z_INDEX, markErrorEdgesZIndex } from './errorEdges';
import { applyFocusHighlight } from './focusHighlight';
import { applyCircuitTrace, traceCircuit } from './circuitTrace';
import * as batteryBank from '../../../lib/electricalGraph/batteryBank';
import * as currentFlow from '../../../lib/electricalGraph/currentFlow';

describe('markErrorEdgesZIndex — dieselbe Länge wie CableEdge', () => {
  const nodes: Node[] = [
    {
      id: 'battery-1',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
    },
    {
      id: 'consumer-1',
      type: 'consumer',
      position: { x: 10, y: 0 },
      data: { watts: 600 },
    },
  ];
  const edge: Edge<CableEdgeData> = {
    id: 'cable-1',
    source: 'battery-1',
    target: 'consumer-1',
    sourceHandle: 'plus',
    targetHandle: 'plus',
    data: { edgeDomain: 'DC_12V', crossSection: 2.5 },
  };

  it('bewertet eine ungespeicherte Umweg-Leitung anhand der gerouteten Länge', () => {
    const directlyEstimated = markErrorEdgesZIndex([edge], nodes, () => 0)[0]!;
    const routeEstimated = markErrorEdgesZIndex(
      [edge],
      nodes,
      () => 0,
      (edgeId) => (edgeId === edge.id ? 1000 : undefined)
    )[0]!;

    // Luftlinie: 10 px = 0,1 m, damit unter 3 % Spannungsfall.
    expect(directlyEstimated.zIndex).toBeUndefined();
    // Route: 1000 px = 10 m, damit derselbe Wert wie CableEdge einen Fehler ergibt.
    expect(routeEstimated.zIndex).toBe(ERROR_EDGE_Z_INDEX);
  });
});

describe('markErrorEdgesZIndex — Strommodell-Cache bei Hover, Trace und Domain-Filter', () => {
  const makePlan = () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { nominalVoltage: 12, capacity: 100 } },
      { id: 'bus', type: 'busbar', position: { x: 150, y: 0 }, data: {} },
      { id: 'c1', type: 'consumer', position: { x: 300, y: 0 }, data: { watts: 120 } },
      { id: 'c2', type: 'consumer', position: { x: 300, y: 80 }, data: { watts: 360 } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-trunk',
        source: 'bat',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 3, crossSection: 2.5, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-c1',
        source: 'bus',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 6, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-c2',
        source: 'bus',
        target: 'c2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 10, edgeDomain: 'DC_12V' },
      },
    ];
    return { nodes, edges };
  };

  it('löst keine Zusatzberechnung bei Hover-Fokus oder Circuit-Trace aus', () => {
    const { nodes, edges } = makePlan();
    const solveSpy = vi.spyOn(batteryBank, 'deriveBatteryBanks');
    const cacheSpy = vi.spyOn(currentFlow, 'getCableCurrents');

    // Initialer Lauf füllt modelCache für (nodes, edges) genau einmal.
    markErrorEdgesZIndex(edges, nodes, () => 0, undefined, edges);
    expect(solveSpy).toHaveBeenCalledTimes(1);

    // Hover-Fokus erzeugt neue Kanten-Referenzen; modelEdges bleibt kanonisch.
    const hovered = applyFocusHighlight(nodes, edges, ['c1']);
    expect(hovered.edges).not.toBe(edges);
    markErrorEdgesZIndex(hovered.edges, nodes, () => 0, undefined, edges);
    expect(solveSpy).toHaveBeenCalledTimes(1);

    // Circuit-Trace erzeugt ebenfalls ein neues Array; weiterhin 0 Zusatzberechnungen.
    const trace = traceCircuit(nodes, edges, { edgeId: 'e-c1' });
    expect(trace).not.toBeNull();
    const traced = applyCircuitTrace(nodes, edges, trace!);
    expect(traced.edges).not.toBe(edges);
    markErrorEdgesZIndex(traced.edges, nodes, () => 0, undefined, edges);
    expect(solveSpy).toHaveBeenCalledTimes(1);

    const distinctModels = new Set(cacheSpy.mock.results.map((r): unknown => r.value));
    expect(distinctModels.size).toBe(1);

    solveSpy.mockRestore();
    cacheSpy.mockRestore();
  });

  it('berücksichtigt ausgeblendete Kanten über modelEdges weiter im Betriebsstrom', () => {
    const { nodes, edges } = makePlan();
    const solveSpy = vi.spyOn(batteryBank, 'deriveBatteryBanks');

    // Cache über das vollständige kanonische Kanten-Array füllen.
    currentFlow.getCableCurrents(nodes, edges);
    expect(solveSpy).toHaveBeenCalledTimes(1);

    // Nur die Hauptleitung ist sichtbar (z. B. nach Domain-Filter). Über modelEdges
    // bleiben die Lasten c1 + c2 im Betriebsstrom enthalten und treffen den Cache.
    const visibleOnlyTrunk = edges.filter((e) => e.id === 'e-trunk');
    const marked = markErrorEdgesZIndex(visibleOnlyTrunk, nodes, () => 0, undefined, edges);

    expect(marked).toHaveLength(1);
    expect(marked[0]!.zIndex).toBe(ERROR_EDGE_Z_INDEX);
    expect(solveSpy).toHaveBeenCalledTimes(1);

    solveSpy.mockRestore();
  });
});
