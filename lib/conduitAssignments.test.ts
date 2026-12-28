import { describe, expect, it } from 'vitest';
import {
  analyzeConduitAssignments,
  countDistinctConduitCircuits,
  estimateConduitLength,
  pruneConduitNodes,
  type ConduitLikeEdge,
  type ConduitLikeNode,
} from './conduitAssignments';

describe('lib/conduitAssignments — analyzeConduitAssignments', () => {
  it('behält gültige Kanten in Originalreihenfolge und meldet keinen Handlungsbedarf', () => {
    const result = analyzeConduitAssignments(['e1', 'e2'], new Set(['e1', 'e2', 'e3']));
    expect(result).toEqual({
      validEdgeIds: ['e1', 'e2'],
      invalidEntryCount: 0,
      duplicateCount: 0,
      missingEdgeIds: [],
      staleCount: 0,
      needsCleanup: false,
    });
  });

  it('erkennt fehlende, doppelte, leere und nicht-string Einträge getrennt', () => {
    const result = analyzeConduitAssignments(
      ['e1', 'deleted', 'e1', '', '   ', null, 42, 'e2', 'deleted'],
      new Set(['e1', 'e2'])
    );
    expect(result.validEdgeIds).toEqual(['e1', 'e2']);
    expect(result.missingEdgeIds).toEqual(['deleted']);
    expect(result.duplicateCount).toBe(2); // zweites 'e1' + zweites 'deleted'
    expect(result.invalidEntryCount).toBe(4); // '', '   ', null, 42
    expect(result.staleCount).toBe(7);
    expect(result.needsCleanup).toBe(true);
  });

  it('behandelt fehlendes oder leeres assignedEdges als sauber', () => {
    expect(analyzeConduitAssignments(undefined, new Set(['e1'])).needsCleanup).toBe(false);
    expect(analyzeConduitAssignments([], new Set(['e1'])).needsCleanup).toBe(false);
  });
});

describe('lib/conduitAssignments — pruneConduitNodes (Regel Q)', () => {
  it('gibt dieselbe Array- und Objektreferenz zurück, wenn sich kein Leerrohr ändert', () => {
    const bat: ConduitLikeNode = { id: 'b1', type: 'battery', data: { label: 'Batterie' } };
    const conduit: ConduitLikeNode = {
      id: 'k1',
      type: 'conduit',
      data: { label: 'Leerrohr', conduitType: 'EN 20', assignedEdges: ['e1'] },
    };
    const emptyConduit: ConduitLikeNode = {
      id: 'k2',
      type: 'conduit',
      data: { label: 'Leer', conduitType: 'EN 25' },
    };
    const nodes = [bat, conduit, emptyConduit];
    const result = pruneConduitNodes(nodes, [{ id: 'e1' }, { id: 'e2' }]);

    expect(result).toBe(nodes);
    expect(result[0]).toBe(bat);
    expect(result[1]).toBe(conduit);
    expect(result[2]).toBe(emptyConduit);
  });

  it('bereinigt nur betroffene Leerrohre und lässt unveränderte Knoten identisch', () => {
    const bat: ConduitLikeNode = { id: 'b1', type: 'battery', data: { label: 'Batterie' } };
    const cleanConduit: ConduitLikeNode = {
      id: 'k1',
      type: 'conduit',
      data: { conduitType: 'EN 20', assignedEdges: ['e1'] },
    };
    const staleConduit: ConduitLikeNode = {
      id: 'k2',
      type: 'conduit',
      data: { conduitType: 'EN 25', assignedEdges: ['e1', 'deleted', 'e1', ''] },
    };
    const nodes = [bat, cleanConduit, staleConduit];
    const result = pruneConduitNodes(nodes, [{ id: 'e1' }]);

    expect(result).not.toBe(nodes);
    expect(result[0]).toBe(bat);
    expect(result[1]).toBe(cleanConduit);
    expect(result[2]).not.toBe(staleConduit);
    expect(result[2]?.data?.assignedEdges).toEqual(['e1']);
    expect(staleConduit.data?.assignedEdges).toEqual(['e1', 'deleted', 'e1', '']);
  });
});

describe('lib/conduitAssignments — countDistinctConduitCircuits', () => {
  const nodes: ConduitLikeNode[] = [
    { id: 'bat', type: 'battery' },
    { id: 'fuse', type: 'fuse' },
    { id: 'shunt', type: 'shunt' },
    { id: 'fridge', type: 'consumer' },
    { id: 'led', type: 'consumer' },
    { id: 'mppt', type: 'mpptController' },
    { id: 'inv', type: 'inverter' },
    { id: 'sock1', type: 'consumer230v' },
    { id: 'sock2', type: 'consumer230v' },
    { id: 'gnd', type: 'ground' },
  ];

  it('zählt Plus- und Minusleitung desselben Verbrauchers als EINEN Stromkreis', () => {
    const edges: ConduitLikeEdge[] = [
      { id: 'e-plus', source: 'fuse', target: 'fridge', sourceHandle: 'plus', targetHandle: 'plus' },
      { id: 'e-minus', source: 'shunt', target: 'fridge', sourceHandle: 'minus', targetHandle: 'minus' },
    ];
    const summary = countDistinctConduitCircuits(edges, nodes);
    expect(summary.circuitCount).toBe(1);
    expect(summary.loadedEdgeIds).toEqual(['e-plus', 'e-minus']);
  });

  it('zählt Plus- und Minusleitung zwischen demselben Knotenpaar als EINEN Stromkreis', () => {
    const edges: ConduitLikeEdge[] = [
      { id: 'e1', source: 'bat', target: 'inv', sourceHandle: 'plus', targetHandle: 'plus' },
      { id: 'e2', source: 'bat', target: 'inv', sourceHandle: 'minus', targetHandle: 'minus' },
    ];
    expect(countDistinctConduitCircuits(edges, nodes).circuitCount).toBe(1);
  });

  it('zählt zwei verschiedene Verbraucher-Abgänge als ZWEI Stromkreise', () => {
    const edges: ConduitLikeEdge[] = [
      { id: 'e1', source: 'fuse', target: 'fridge', sourceHandle: 'plus', targetHandle: 'plus' },
      { id: 'e2', source: 'fuse', target: 'led', sourceHandle: 'plus', targetHandle: 'plus' },
    ];
    expect(countDistinctConduitCircuits(edges, nodes).circuitCount).toBe(2);
  });

  it('zählt drei eigenständige Plus-Stromkreise (Batterie->Sicherung, Sicherung->Kühlbox, Solarregler->Batterie) als 3', () => {
    const edges: ConduitLikeEdge[] = [
      { id: 'e1', source: 'bat', target: 'fuse', sourceHandle: 'plus', targetHandle: 'plus' },
      { id: 'e2', source: 'fuse', target: 'fridge', sourceHandle: 'plus', targetHandle: 'plus' },
      {
        id: 'e3',
        source: 'mppt',
        target: 'bat',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'Solar' },
      },
    ];
    expect(countDistinctConduitCircuits(edges, nodes).circuitCount).toBe(3);
  });

  it('zählt zwei 230-V-AC-Abgänge als 2 Stromkreise und ignoriert reine Masse-Potentialausgleichsleitungen', () => {
    const edges: ConduitLikeEdge[] = [
      { id: 'ac1', source: 'inv', target: 'sock1', sourceHandle: 'plus', data: { edgeDomain: 'AC_230V' } },
      { id: 'ac2', source: 'inv', target: 'sock2', sourceHandle: 'plus', data: { edgeDomain: 'AC_230V' } },
      { id: 'pe', source: 'bat', target: 'gnd', sourceHandle: 'minus', targetHandle: 'minus' },
    ];
    const summary = countDistinctConduitCircuits(edges, nodes);
    expect(summary.circuitCount).toBe(2);
    expect(summary.loadedEdgeIds).toEqual(['ac1', 'ac2']);
    expect(summary.acEdgeIds).toEqual(['ac1', 'ac2']);
    expect(summary.dcEdgeIds).toEqual([]);
    expect(summary.hasMixedVoltageBands).toBe(false);
  });

  it('klassifiziert gemischte AC-/DC-/Solar-Leitungen und ignoriert Masse-Potentialausgleich bei hasMixedVoltageBands', () => {
    const edges: ConduitLikeEdge[] = [
      {
        id: 'dc1',
        source: 'fuse',
        target: 'fridge',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'sol1',
        source: 'mppt',
        target: 'bat',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'Solar' },
      },
      { id: 'ac1', source: 'inv', target: 'sock1', sourceHandle: 'plus', data: { edgeDomain: 'AC_230V' } },
      { id: 'pe', source: 'bat', target: 'gnd', sourceHandle: 'minus', targetHandle: 'minus' },
    ];
    const summary = countDistinctConduitCircuits(edges, nodes);
    expect(summary.circuitCount).toBe(3);
    expect(summary.loadedEdgeIds).toEqual(['dc1', 'sol1', 'ac1']);
    expect(summary.acEdgeIds).toEqual(['ac1']);
    expect(summary.dcEdgeIds).toEqual(['dc1', 'sol1']);
    expect(summary.hasMixedVoltageBands).toBe(true);
  });

  it('meldet bei leerer Liste oder nur Masse-Potentialausgleichsleitungen keine gemischten Spannungsbänder', () => {
    expect(countDistinctConduitCircuits([], nodes)).toEqual({
      circuitCount: 0,
      loadedEdgeIds: [],
      acEdgeIds: [],
      dcEdgeIds: [],
      hasMixedVoltageBands: false,
    });
    expect(
      countDistinctConduitCircuits(
        [{ id: 'pe', source: 'bat', target: 'gnd', sourceHandle: 'minus', targetHandle: 'minus' }],
        nodes
      )
    ).toEqual({
      circuitCount: 0,
      loadedEdgeIds: [],
      acEdgeIds: [],
      dcEdgeIds: [],
      hasMixedVoltageBands: false,
    });
  });
});

describe('lib/conduitAssignments — estimateConduitLength', () => {
  it('nutzt das Maximum der bekannten Kabellängen bei paralleler Führung', () => {
    const lengths: Record<string, number> = { e1: 2.5, e2: 4.0, e3: 2.5 };
    const result = estimateConduitLength(['e1', 'e2', 'e3'], (id) => lengths[id]);
    expect(result).toEqual({
      meters: 4.0,
      measuredCableCount: 3,
      totalCableCount: 3,
      hasMissingCableLengths: false,
    });
  });

  it('meldet null ohne stille Annahme, wenn keine Kabellängen vorliegen', () => {
    const result = estimateConduitLength(['e1'], () => null);
    expect(result).toEqual({
      meters: null,
      measuredCableCount: 0,
      totalCableCount: 1,
      hasMissingCableLengths: true,
    });
  });
});
