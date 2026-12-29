import { describe, expect, it } from 'vitest';
import type { Node } from '../domain/graph';
import { createCableEdge } from '../domain/cableEdgeData';
import { evaluateConnection } from '../connectionRules';
import { isDeclaredHandle } from '../verify/graph';
import { performAutoWiring, resolvePowerstationDcDistribution } from '../autoWire';
import type { CableEdge } from './primitives';

function makePowerstation(id = 'ps-1'): Node {
  return {
    id,
    type: 'powerstation',
    position: { x: 100, y: 120 },
    data: {
      label: 'EcoFlow DELTA 2 Max',
      capacityWh: 2048,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      maxDcOutAmps: 30,
      continuousPower: 2400,
      neutralEarthBond: 'never',
    },
  };
}

function makeConsumer(id: string, label: string, watts: number, y: number): Node {
  return {
    id,
    type: 'consumer',
    position: { x: 640, y },
    data: { label, watts },
  };
}

function makeBusbar(id: string, data: Record<string, unknown>, y = 120): Node {
  return {
    id,
    type: 'busbar',
    position: { x: 340, y },
    data: { rating: 100, ...data },
  };
}

function makeFuse(id = 'fuse-1'): Node {
  return {
    id,
    type: 'fuse',
    position: { x: 480, y: 80 },
    data: { label: '12V Sicherungskasten', rating: 30 },
  };
}

function makeFusedBusbar(id = 'lynx-1'): Node {
  return {
    id,
    type: 'fusedBusbar',
    position: { x: 340, y: 120 },
    data: {
      label: 'Lynx Distributor',
      rating: 1000,
      slot1Label: 'Wechselrichter',
      slot1Rating: 250,
      slot2Label: 'Ladebooster',
      slot2Rating: 60,
      slot3Label: 'MPPT Solar',
      slot3Rating: 60,
      slot4Label: '12V Verbraucher',
      slot4Rating: 60,
    },
  };
}

function assertAllGeneratedEdgesValidAndIdempotent(initialNodes: Node[], existingEdges: CableEdge[] = []) {
  const first = performAutoWiring(initialNodes, existingEdges);
  expect(first).not.toBeNull();

  const nodeMap = new Map(first!.nodes.map((node) => [node.id, node]));
  const initialBusbarCount = initialNodes.filter((n) => n.type === 'busbar').length;
  const resultBusbarCount = first!.nodes.filter((n) => n.type === 'busbar').length;
  expect(resultBusbarCount).toBe(initialBusbarCount);

  for (const edge of first!.edges) {
    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);
    expect(sourceNode, `missing source node ${edge.source}`).toBeDefined();
    expect(targetNode, `missing target node ${edge.target}`).toBeDefined();

    expect(
      isDeclaredHandle(sourceNode!.type ?? '', edge.sourceHandle ?? null),
      `undeclared sourceHandle ${sourceNode!.type}:${edge.sourceHandle} on edge ${edge.id}`
    ).toBe(true);
    expect(
      isDeclaredHandle(targetNode!.type ?? '', edge.targetHandle ?? null),
      `undeclared targetHandle ${targetNode!.type}:${edge.targetHandle} on edge ${edge.id}`
    ).toBe(true);

    const otherEdges = first!.edges.filter((other) => other.id !== edge.id);
    const evalResult = evaluateConnection({
      connection: {
        source: edge.source,
        target: edge.target,
        sourceHandle: edge.sourceHandle ?? null,
        targetHandle: edge.targetHandle ?? null,
      },
      getNode: (id) => nodeMap.get(id),
      viewMode: 'electric',
      activeEdges: otherEdges,
    });
    expect(
      evalResult,
      `edge ${edge.id} (${sourceNode!.type}:${edge.sourceHandle} -> ${targetNode!.type}:${edge.targetHandle}) rejected`
    ).toEqual({ allowed: true });
  }

  // Idempotenz über zweiten Lauf
  const second = performAutoWiring(first!.nodes, first!.edges);
  expect(second).not.toBeNull();
  expect(second!.nodes).toEqual(first!.nodes);
  expect(second!.edges).toEqual(first!.edges);

  return first!;
}

describe('resolvePowerstationDcDistribution', () => {
  it('löst Plus- und Minus-Verteilpunkte ohne Sammelschienen direkt an der Powerstation auf', () => {
    const ps = makePowerstation();
    const dist = resolvePowerstationDcDistribution({
      powerstation: ps,
      dcBusbars: [],
      fusedBusbars: [],
    });
    expect(dist.plusBusbar).toBeUndefined();
    expect(dist.minusBusbar).toBeUndefined();
    expect(dist.plusDist).toEqual({ nodeId: ps.id, handle: 'dc_out_plus' });
    expect(dist.minusDist).toEqual({ nodeId: ps.id, handle: 'dc_out_minus' });
  });

  it('weist einen fuse-Knoten ausschließlich plusDist zu und hält minusDist auf powerstation:dc_out_minus', () => {
    const ps = makePowerstation();
    const fuse = makeFuse();
    const dist = resolvePowerstationDcDistribution({
      powerstation: ps,
      dcBusbars: [],
      fusedBusbars: [],
      fuseBox: fuse,
    });
    expect(dist.plusDist).toEqual({ nodeId: fuse.id, handle: 'plus' });
    expect(dist.minusDist).toEqual({ nodeId: ps.id, handle: 'dc_out_minus' });
  });

  it('verwendet eine einzelne positive Busbar nur für Plus und fällt für Minus direkt auf die Powerstation zurück', () => {
    const ps = makePowerstation();
    const posBus = makeBusbar('bus-plus', { label: 'Plus-Schiene', role: 'positive' });
    const dist = resolvePowerstationDcDistribution({
      powerstation: ps,
      dcBusbars: [posBus],
      fusedBusbars: [],
    });
    expect(dist.plusBusbar?.id).toBe(posBus.id);
    expect(dist.minusBusbar).toBeUndefined();
    expect(dist.plusDist).toEqual({ nodeId: posBus.id, handle: 'plus' });
    expect(dist.minusDist).toEqual({ nodeId: ps.id, handle: 'dc_out_minus' });
  });

  it('verwendet eine einzelne negative Busbar nur für Minus und hält Plus auf Powerstation oder fuse', () => {
    const ps = makePowerstation();
    const negBus = makeBusbar('bus-minus', { label: 'Minus-Schiene', role: 'negative' });
    const withoutFuse = resolvePowerstationDcDistribution({
      powerstation: ps,
      dcBusbars: [negBus],
      fusedBusbars: [],
    });
    expect(withoutFuse.plusBusbar).toBeUndefined();
    expect(withoutFuse.minusBusbar?.id).toBe(negBus.id);
    expect(withoutFuse.plusDist).toEqual({ nodeId: ps.id, handle: 'dc_out_plus' });
    expect(withoutFuse.minusDist).toEqual({ nodeId: negBus.id, handle: 'minus' });

    const fuse = makeFuse();
    const withFuse = resolvePowerstationDcDistribution({
      powerstation: ps,
      dcBusbars: [negBus],
      fusedBusbars: [],
      fuseBox: fuse,
    });
    expect(withFuse.plusBusbar).toBeUndefined();
    expect(withFuse.minusBusbar?.id).toBe(negBus.id);
    expect(withFuse.plusDist).toEqual({ nodeId: fuse.id, handle: 'plus' });
    expect(withFuse.minusDist).toEqual({ nodeId: negBus.id, handle: 'minus' });
  });

  it('verwendet eine dual-Busbar für beide Pole und trennt unbekannte Busbars strikt voneinander', () => {
    const ps = makePowerstation();
    const dualBus = makeBusbar('bus-dual', { label: 'DualBus', role: 'dual' });
    const dualDist = resolvePowerstationDcDistribution({
      powerstation: ps,
      dcBusbars: [dualBus],
      fusedBusbars: [],
    });
    expect(dualDist.plusBusbar?.id).toBe(dualBus.id);
    expect(dualDist.minusBusbar?.id).toBe(dualBus.id);
    expect(dualDist.plusDist).toEqual({ nodeId: dualBus.id, handle: 'plus' });
    expect(dualDist.minusDist).toEqual({ nodeId: dualBus.id, handle: 'minus' });

    const unknownOne = makeBusbar('bus-u1', { label: 'Sammelschiene A' }, 80);
    const singleUnknown = resolvePowerstationDcDistribution({
      powerstation: ps,
      dcBusbars: [unknownOne],
      fusedBusbars: [],
    });
    expect(singleUnknown.plusBusbar?.id).toBe(unknownOne.id);
    expect(singleUnknown.minusBusbar).toBeUndefined();

    const unknownTwo = makeBusbar('bus-u2', { label: 'Sammelschiene B' }, 180);
    const twoUnknowns = resolvePowerstationDcDistribution({
      powerstation: ps,
      dcBusbars: [unknownOne, unknownTwo],
      fusedBusbars: [],
    });
    expect(twoUnknowns.plusBusbar?.id).toBe(unknownOne.id);
    expect(twoUnknowns.minusBusbar?.id).toBe(unknownTwo.id);
  });

  it('bevorzugt einen vorhandenen fusedBusbar als zweipoligen Verteiler', () => {
    const ps = makePowerstation();
    const lynx = makeFusedBusbar();
    const fuse = makeFuse();
    const dist = resolvePowerstationDcDistribution({
      powerstation: ps,
      dcBusbars: [],
      fusedBusbars: [lynx],
      fuseBox: fuse,
    });
    expect(dist.fusedBusbar?.id).toBe(lynx.id);
    expect(dist.plusBusbar?.id).toBe(lynx.id);
    expect(dist.minusBusbar?.id).toBe(lynx.id);
    expect(dist.plusDist).toEqual({ nodeId: fuse.id, handle: 'plus' });
    expect(dist.minusDist).toEqual({ nodeId: lynx.id, handle: 'minus' });
  });
});

describe('performAutoWiring — Powerstation DC-Rail-Regression', () => {
  it('verdrahtet Powerstation + fuse + Verbraucher (+ Masse) ohne fuse:minus und führt Minus direkt zur Powerstation', () => {
    const nodes: Node[] = [
      makePowerstation(),
      makeFuse(),
      makeConsumer('cons-1', 'Kühlbox', 45, 60),
      makeConsumer('cons-2', 'LED Licht', 18, 180),
      { id: 'ground-1', type: 'ground', position: { x: 340, y: 280 }, data: { label: 'Massepunkt' } },
    ];

    const result = assertAllGeneratedEdgesValidAndIdempotent(nodes);

    // Keine Kante darf fuse:minus berühren
    expect(
      result.edges.some(
        (e) =>
          (e.source === 'fuse-1' && e.sourceHandle === 'minus') ||
          (e.target === 'fuse-1' && e.targetHandle === 'minus')
      )
    ).toBe(false);

    // Plus über fuse:plus, Minus direkt über ps-1:dc_out_minus
    expect(result.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_plus',
          target: 'fuse-1',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'fuse-1',
          sourceHandle: 'plus',
          target: 'cons-1',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_minus',
          target: 'cons-1',
          targetHandle: 'minus',
        }),
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_minus',
          target: 'cons-2',
          targetHandle: 'minus',
        }),
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_minus',
          target: 'ground-1',
          targetHandle: 'minus',
        }),
      ])
    );
  });

  it('verdrahtet Powerstation + einzelne positive Busbar nur über Plus und Minus direkt an powerstation:dc_out_minus', () => {
    const nodes: Node[] = [
      makePowerstation(),
      makeBusbar('bus-plus', { label: 'Plus-Schiene', role: 'positive' }),
      makeConsumer('cons-1', 'Kühlbox', 45, 120),
    ];

    const result = assertAllGeneratedEdgesValidAndIdempotent(nodes);

    expect(
      result.edges.some(
        (e) =>
          (e.source === 'bus-plus' && e.sourceHandle === 'minus') ||
          (e.target === 'bus-plus' && e.targetHandle === 'minus')
      )
    ).toBe(false);

    expect(result.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_plus',
          target: 'bus-plus',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'bus-plus',
          sourceHandle: 'plus',
          target: 'cons-1',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_minus',
          target: 'cons-1',
          targetHandle: 'minus',
        }),
      ])
    );
  });

  it('verdrahtet Powerstation + einzelne negative Busbar (mit und ohne fuse) rollenkonform', () => {
    const withoutFuse = assertAllGeneratedEdgesValidAndIdempotent([
      makePowerstation(),
      makeBusbar('bus-minus', { label: 'Minus-Schiene', role: 'negative' }),
      makeConsumer('cons-1', 'Kühlbox', 45, 120),
    ]);

    expect(
      withoutFuse.edges.some(
        (e) =>
          (e.source === 'bus-minus' && e.sourceHandle === 'plus') ||
          (e.target === 'bus-minus' && e.targetHandle === 'plus')
      )
    ).toBe(false);
    expect(withoutFuse.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_plus',
          target: 'cons-1',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_minus',
          target: 'bus-minus',
          targetHandle: 'minus',
        }),
        expect.objectContaining({
          source: 'bus-minus',
          sourceHandle: 'minus',
          target: 'cons-1',
          targetHandle: 'minus',
        }),
      ])
    );

    const withFuse = assertAllGeneratedEdgesValidAndIdempotent([
      makePowerstation(),
      makeBusbar('bus-minus', { label: 'Minus-Schiene', role: 'negative' }),
      makeFuse(),
      makeConsumer('cons-1', 'Kühlbox', 45, 120),
    ]);

    expect(withFuse.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_plus',
          target: 'fuse-1',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'fuse-1',
          sourceHandle: 'plus',
          target: 'cons-1',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_minus',
          target: 'bus-minus',
          targetHandle: 'minus',
        }),
        expect.objectContaining({
          source: 'bus-minus',
          sourceHandle: 'minus',
          target: 'cons-1',
          targetHandle: 'minus',
        }),
      ])
    );
  });

  it('verdrahtet Powerstation + dual Busbar sauber auf beide Pole', () => {
    const result = assertAllGeneratedEdgesValidAndIdempotent([
      makePowerstation(),
      makeBusbar('bus-dual', { label: 'DualBus', role: 'dual' }),
      makeConsumer('cons-1', 'Kühlbox', 45, 120),
    ]);

    expect(result.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_plus',
          target: 'bus-dual',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_minus',
          target: 'bus-dual',
          targetHandle: 'minus',
        }),
        expect.objectContaining({
          source: 'bus-dual',
          sourceHandle: 'plus',
          target: 'cons-1',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'bus-dual',
          sourceHandle: 'minus',
          target: 'cons-1',
          targetHandle: 'minus',
        }),
      ])
    );
  });

  it('verdrahtet Powerstation + fusedBusbar (+ fuse) deterministisch mit FusedBusbarSlotAllocator und respektiert belegte Slots', () => {
    const withoutFuse = assertAllGeneratedEdgesValidAndIdempotent([
      makePowerstation(),
      makeFusedBusbar(),
      makeConsumer('cons-1', 'Kühlbox', 45, 120),
    ]);
    expect(withoutFuse.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_plus',
          target: 'lynx-1',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_minus',
          target: 'lynx-1',
          targetHandle: 'minus',
        }),
        expect.objectContaining({
          source: 'lynx-1',
          sourceHandle: 'plus',
          target: 'cons-1',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'lynx-1',
          sourceHandle: 'minus',
          target: 'cons-1',
          targetHandle: 'minus',
        }),
      ])
    );

    const withFuse = assertAllGeneratedEdgesValidAndIdempotent([
      makePowerstation(),
      makeFusedBusbar(),
      makeFuse(),
      makeConsumer('cons-1', 'Kühlbox', 45, 120),
    ]);
    expect(withFuse.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_plus',
          target: 'lynx-1',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'ps-1',
          sourceHandle: 'dc_out_minus',
          target: 'lynx-1',
          targetHandle: 'minus',
        }),
        expect.objectContaining({
          source: 'lynx-1',
          sourceHandle: 'slot-4-plus',
          target: 'fuse-1',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'fuse-1',
          sourceHandle: 'plus',
          target: 'cons-1',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'lynx-1',
          sourceHandle: 'minus',
          target: 'cons-1',
          targetHandle: 'minus',
        }),
      ])
    );

    // Überlauf: alle 4 Slots durch Nutzerkanten belegt -> Fallback auf Durchgangsklemme + Konflikt
    const overflowNodes: Node[] = [
      makePowerstation(),
      makeFusedBusbar(),
      makeFuse(),
      makeConsumer('cons-1', 'Kühlbox', 45, 40),
      makeConsumer('cons-2', 'Pumpe', 36, 120),
      makeConsumer('cons-3', 'Lüfter', 24, 200),
      makeConsumer('cons-4', 'USB', 18, 280),
    ];
    const occupiedUserEdges: CableEdge[] = [
      createCableEdge({
        id: 'u-slot-1',
        source: 'lynx-1',
        sourceHandle: 'slot-1-plus',
        target: 'cons-1',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 2.5, edgeDomain: 'DC_12V' },
      }),
      createCableEdge({
        id: 'u-slot-2',
        source: 'lynx-1',
        sourceHandle: 'slot-2-plus',
        target: 'cons-2',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 2.5, edgeDomain: 'DC_12V' },
      }),
      createCableEdge({
        id: 'u-slot-3',
        source: 'lynx-1',
        sourceHandle: 'slot-3-plus',
        target: 'cons-3',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 2.5, edgeDomain: 'DC_12V' },
      }),
      createCableEdge({
        id: 'u-slot-4',
        source: 'lynx-1',
        sourceHandle: 'slot-4-plus',
        target: 'cons-4',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 2.5, edgeDomain: 'DC_12V' },
      }),
    ];
    const overflowResult = assertAllGeneratedEdgesValidAndIdempotent(overflowNodes, occupiedUserEdges);
    expect(overflowResult.report.conflicts.some((c) => c.ruleId === 'AUTO-FUSED-BUSBAR-OVERFLOW')).toBe(true);
    expect(overflowResult.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'lynx-1',
          sourceHandle: 'plus',
          target: 'fuse-1',
          targetHandle: 'plus',
        }),
      ])
    );
  });
});
