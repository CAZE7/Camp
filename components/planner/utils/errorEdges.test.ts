import { describe, expect, it, vi } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import type { CableEdgeData } from '../../edges/CableEdge';
import { ERROR_EDGE_Z_INDEX, edgeUsesEndpointDistanceFallback, markErrorEdgesZIndex } from './errorEdges';
import { edgeDropInputs } from '../../edges/utils/voltageDrop';
import { applyFocusHighlight } from './focusHighlight';
import { applyCircuitTrace, traceCircuit } from './circuitTrace';
import { projectSingleLineGraph } from './singleLineProjection';
import * as batteryBank from '../../../lib/electricalGraph/batteryBank';
import * as currentFlow from '../../../lib/electricalGraph/currentFlow';
import * as solar from '../../../lib/solar';
import * as vdeStandards from '../../../lib/vde-standards';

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

describe('markErrorEdgesZIndex — Vorberechnung pro Durchlauf & Einlinien-Cache', () => {
  const makeMixedPlan = () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { nominalVoltage: 12, capacity: 100 } },
      { id: 'bus', type: 'busbar', position: { x: 160, y: 0 }, data: {} },
      { id: 'bus-minus', type: 'busbar', position: { x: 160, y: 120 }, data: {} },
      { id: 'c1', type: 'consumer', position: { x: 320, y: 0 }, data: { watts: 360 } },
      { id: 'c2', type: 'consumer', position: { x: 320, y: 100 }, data: { watts: 240 } },
      { id: 'mppt', type: 'mppt', position: { x: 0, y: 200 }, data: { maxAmps: 30 } },
      { id: 'pv1', type: 'solar', position: { x: -240, y: 160 }, data: { watts: 150, vmp: 19.4, voc: 23.2 } },
      { id: 'pv2', type: 'solar', position: { x: -240, y: 260 }, data: { watts: 150, vmp: 19.4, voc: 23.2 } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-bat-bus',
        source: 'bat',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 4, crossSection: 2.5, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-bus-c1',
        source: 'bus',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 6, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-bus-c2',
        source: 'bus',
        target: 'c2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 6, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-bat-minus',
        source: 'bat',
        target: 'bus-minus',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 4, crossSection: 2.5, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-pv1-mppt',
        source: 'pv1',
        target: 'mppt',
        sourceHandle: 'plus',
        targetHandle: 'pv_in_plus',
        data: { length: 5, crossSection: 4, edgeDomain: 'Solar' },
      },
      {
        id: 'e-pv2-mppt',
        source: 'pv2',
        target: 'mppt',
        sourceHandle: 'plus',
        targetHandle: 'pv_in_plus',
        data: { length: 5, crossSection: 4, edgeDomain: 'Solar' },
      },
    ];
    return { nodes, edges };
  };

  it('ruft getSystemVoltage, getCableCurrents und solarArrayTopologyOf höchstens einmal pro Durchlauf auf', () => {
    const { nodes, edges } = makeMixedPlan();
    // Strommodell vorwärmen, damit nur die Aufrufe von markErrorEdgesZIndex gezählt werden
    // (ein kalter computeCableCurrents-Lauf ruft intern zusätzlich getSystemVoltage auf).
    currentFlow.getCableCurrents(nodes, edges);

    const sysVoltageSpy = vi.spyOn(vdeStandards, 'getSystemVoltage');
    const currentsSpy = vi.spyOn(currentFlow, 'getCableCurrents');
    const solarTopoSpy = vi.spyOn(solar, 'solarArrayTopologyOf');

    const marked = markErrorEdgesZIndex(edges, nodes, () => 0, undefined, edges);

    expect(marked).toHaveLength(edges.length);
    expect(sysVoltageSpy).toHaveBeenCalledTimes(1);
    expect(currentsSpy).toHaveBeenCalledTimes(1);
    // Wenn getCableCurrents bereits eine aufgelöste Vmp liefert, ist kein zusätzlicher
    // solarArrayTopologyOf-Aufruf nötig (höchstens 1 Aufruf pro Durchlauf).
    expect(solarTopoSpy.mock.calls.length).toBeLessThanOrEqual(1);

    // Ohne Solar-Kanten wird solarArrayTopologyOf von markErrorEdgesZIndex gar nicht aufgerufen.
    const dcOnlyEdges = edges.filter((e) => e.data?.edgeDomain !== 'Solar');
    currentFlow.getCableCurrents(nodes, dcOnlyEdges);
    solarTopoSpy.mockClear();
    markErrorEdgesZIndex(dcOnlyEdges, nodes, () => 0, undefined, dcOnlyEdges);
    expect(solarTopoSpy).toHaveBeenCalledTimes(0);

    sysVoltageSpy.mockRestore();
    currentsSpy.mockRestore();
    solarTopoSpy.mockRestore();
  });

  it('liefert mit EdgeDropPassContext identische Ergebnisse wie ohne PassContext', () => {
    const { nodes, edges } = makeMixedPlan();
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const cableCurrents = currentFlow.getCableCurrents(nodes, edges);
    const dcSystemVoltage = vdeStandards.getSystemVoltage(nodes);
    const solarTopology = solar.solarArrayTopologyOf(nodes, edges);

    for (const edge of edges) {
      const withoutContext = edgeDropInputs(
        edge,
        nodeMap.get(edge.source),
        nodeMap.get(edge.target),
        nodes,
        edges
      );
      const withContext = edgeDropInputs(
        edge,
        nodeMap.get(edge.source),
        nodeMap.get(edge.target),
        nodes,
        edges,
        undefined,
        { cableCurrents, dcSystemVoltage, solarTopology }
      );
      expect(withContext).toEqual(withoutContext);
    }
  });

  it('trifft im Einlinien-Modus den kanonischen modelCache ohne Zusatz-Solve', () => {
    const { nodes, edges } = makeMixedPlan();
    const solveSpy = vi.spyOn(batteryBank, 'deriveBatteryBanks');

    // Kanonischen Cache vorwärmen
    currentFlow.getCableCurrents(nodes, edges);
    expect(solveSpy).toHaveBeenCalledTimes(1);

    const projection = projectSingleLineGraph(nodes, edges);
    const detailMarked = markErrorEdgesZIndex(edges, nodes, () => 0, undefined, edges);
    const singleLineMarked = markErrorEdgesZIndex(projection.edges, nodes, () => 0, undefined, edges, nodes);

    expect(solveSpy).toHaveBeenCalledTimes(1);
    const detailErrorIds = new Set(
      detailMarked.filter((e) => e.zIndex === ERROR_EDGE_Z_INDEX).map((e) => e.id)
    );
    for (const projectedEdge of singleLineMarked) {
      expect(projectedEdge.zIndex === ERROR_EDGE_Z_INDEX).toBe(detailErrorIds.has(projectedEdge.id));
    }

    solveSpy.mockRestore();
  });

  it('erkennt exakt die Kanten, die auf Endpunktdistanz zurückfallen', () => {
    const routes = new Map<string, { length?: number }>([['e-routed', { length: 420 }]]);

    expect(edgeUsesEndpointDistanceFallback({ id: 'e-explicit', data: { length: 3 } }, routes)).toBe(false);
    expect(edgeUsesEndpointDistanceFallback({ id: 'e-routed', data: {} }, routes)).toBe(false);
    expect(edgeUsesEndpointDistanceFallback({ id: 'e-water', type: 'waterPipe', data: {} }, routes)).toBe(
      false
    );
    expect(edgeUsesEndpointDistanceFallback({ id: 'e-unrouted', data: {} }, routes)).toBe(true);
  });

  it('hebt eine 12-V-Starterleitung (6 m, 16 mm², 71,11 A) im 51,2-V-Aufbauplan auf ERROR_EDGE_Z_INDEX an', () => {
    const nodes: Node[] = [
      {
        id: 'starter',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { nominalVoltage: 12, capacity: 90, chemistry: 'AGM', role: 'starter' },
      },
      {
        id: 'dcdc',
        type: 'dcdcCharger',
        position: { x: 240, y: 0 },
        data: { amps: 15, efficiency: 0.9 },
      },
      {
        id: 'house',
        type: 'battery',
        position: { x: 480, y: 0 },
        data: { nominalVoltage: 51.2, capacity: 100, chemistry: 'LiFePO4', role: 'house' },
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
    ];

    const marked = markErrorEdgesZIndex(edges, nodes, () => 0, undefined, edges);
    expect(marked.find((e) => e.id === 'e-starter')?.zIndex).toBe(ERROR_EDGE_Z_INDEX);
    expect(marked.find((e) => e.id === 'e-house')?.zIndex).toBeUndefined();
  });

  it('isolates 48 V DC upstream drop from healthy 230 V AC inverter output and flags multi-hop AC violations', async () => {
    const { relevantCumulativeDrop } = await import('../../../lib/autoWire/sizing');
    const { volts } = await import('../../../lib/units');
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
        position: { x: 240, y: 0 },
        data: { label: 'WR 3000W', watts: 3000, continuousPower: 3000 },
      },
      {
        id: 'ac-out-load',
        type: 'consumer230v',
        position: { x: 480, y: 0 },
        data: { label: 'Steckdose', watts: 2000 },
      },
      {
        id: 'shore',
        type: 'shorePower',
        position: { x: 0, y: 240 },
        data: { label: 'Landstrom', rating: 16 },
      },
      {
        id: 'ts',
        type: 'transferSwitch',
        position: { x: 240, y: 240 },
        data: { label: 'NVS', interlocked: true },
      },
      {
        id: 'ac-hop2-load',
        type: 'consumer230v',
        position: { x: 480, y: 240 },
        data: { label: 'Induktion', watts: 3200 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-dc-heavy',
        source: 'bat-48',
        target: 'inv-48',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 12, crossSection: 6 },
      },
      {
        id: 'e-ac-healthy',
        source: 'inv-48',
        target: 'ac-out-load',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: { edgeDomain: 'AC_230V', length: 10, crossSection: 2.5 },
      },
      {
        id: 'e-ac-hop1',
        source: 'shore',
        target: 'ts',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_shore_in',
        data: { edgeDomain: 'AC_230V', length: 15, crossSection: 2.5 },
      },
      {
        id: 'e-ac-hop2',
        source: 'ts',
        target: 'ac-hop2-load',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: { edgeDomain: 'AC_230V', length: 15, crossSection: 2.5 },
      },
    ];
    const nodeMap = new Map(nodes.map((node) => [node.id, node]));
    const marked = markErrorEdgesZIndex(
      edges,
      nodes,
      (sourceId, domain) =>
        Number(
          relevantCumulativeDrop(
            sourceId,
            nodeMap,
            edges,
            nodes,
            domain === 'AC_230V' ? volts(230) : volts(51.2),
            domain
          )
        ),
      undefined,
      edges
    );

    expect(marked.find((e) => e.id === 'e-dc-heavy')?.zIndex).toBe(ERROR_EDGE_Z_INDEX);
    expect(marked.find((e) => e.id === 'e-ac-healthy')?.zIndex).toBeUndefined();
    expect(marked.find((e) => e.id === 'e-ac-hop1')?.zIndex).toBeUndefined();
    expect(marked.find((e) => e.id === 'e-ac-hop2')?.zIndex).toBe(ERROR_EDGE_Z_INDEX);
  });
});
