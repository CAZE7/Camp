import { describe, expect, it } from 'vitest';
import type { Node } from '../domain/graph';
import { createCableEdge } from '../domain/cableEdgeData';
import { evaluateConnection } from '../connectionRules';
import { isDeclaredHandle } from '../verify/graph';
import { performAutoWiring, resolvePowerstationDcDistribution } from '../autoWire';
import { FusedBusbarSlotAllocator } from './routing';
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
          sourceHandle: 'slot-4-plus',
          target: 'cons-1',
          targetHandle: 'plus',
        }),
        expect.objectContaining({
          source: 'lynx-1',
          sourceHandle: 'slot-4-minus',
          target: 'cons-1',
          targetHandle: 'minus',
        }),
      ])
    );
    const slotBackedConsumerPlus = withoutFuse.edges.find(
      (e) => e.source === 'lynx-1' && e.target === 'cons-1' && e.sourceHandle === 'slot-4-plus'
    );
    expect(slotBackedConsumerPlus?.data?.fuseSize).toBeUndefined();
    expect(withoutFuse.nodes.some((n) => n.type === 'fuse')).toBe(false);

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

  it('vergibt bei FusedBusbarSlotAllocator für consumer zuerst Label-Treffer, dann Slot 4, dann kleinsten Nennstrom', () => {
    const customRatingsBusbar: Node = {
      id: 'lynx-custom',
      type: 'fusedBusbar',
      position: { x: 340, y: 120 },
      data: {
        label: 'Lynx Custom',
        rating: 1000,
        slot1Label: '',
        slot1Rating: 250,
        slot2Label: '',
        slot2Rating: 15,
        slot3Label: '',
        slot3Rating: 30,
        slot4Label: '',
        slot4Rating: 40,
      },
    };
    const allocator = new FusedBusbarSlotAllocator(customRatingsBusbar, []);
    // Unbeschriftet -> zuerst kanonischer Standard-Slot 4, danach kleinster Nennstrom (15 A -> 30 A -> 250 A)
    expect(allocator.allocate('cons-a', 'consumer')).toBe(4);
    expect(allocator.allocate('cons-b', 'consumer')).toBe(2);
    expect(allocator.allocate('cons-c', 'consumer')).toBe(3);
    expect(allocator.allocate('cons-d', 'consumer')).toBe(1);
    expect(allocator.allocate('cons-e', 'consumer')).toBeNull();

    const labeledBusbar: Node = {
      id: 'lynx-labeled',
      type: 'fusedBusbar',
      position: { x: 340, y: 120 },
      data: {
        label: 'Lynx Labeled',
        rating: 1000,
        slot1Label: 'Wechselrichter',
        slot1Rating: 250,
        slot2Label: '12V Licht',
        slot2Rating: 20,
        slot3Label: 'MPPT Solar',
        slot3Rating: 50,
        slot4Label: '12V Verbraucher',
        slot4Rating: 40,
      },
    };
    const labeledAllocator = new FusedBusbarSlotAllocator(labeledBusbar, []);
    // Zwei Verbraucher/12V-Labels -> kleinster Nennstrom (Slot 2: 20 A) vor Slot 4 (40 A), dann Slot 3 (50 A), dann Slot 1 (250 A)
    expect(labeledAllocator.allocate('cons-1', 'consumer')).toBe(2);
    expect(labeledAllocator.allocate('cons-2', 'consumer')).toBe(4);
    expect(labeledAllocator.allocate('cons-3', 'consumer')).toBe(3);
    expect(labeledAllocator.allocate('cons-4', 'consumer')).toBe(1);
  });

  it('belegt bei Powerstation + fusedBusbar ohne Sicherungskasten bis zu 4 Verbraucher zweipolig und behandelt Überlauf deterministisch', () => {
    const defaultRatingsLynx: Node = {
      id: 'lynx-1',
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
        slot3Rating: 50,
        slot4Label: '12V Verbraucher',
        slot4Rating: 40,
      },
    };
    const consumers = [
      makeConsumer('cons-1', 'Kühlbox', 45, 40),
      makeConsumer('cons-2', 'Pumpe', 36, 120),
      makeConsumer('cons-3', 'Lüfter', 24, 200),
      makeConsumer('cons-4', 'USB', 18, 280),
    ];

    const fourConsumers = assertAllGeneratedEdgesValidAndIdempotent([
      makePowerstation(),
      defaultRatingsLynx,
      ...consumers,
    ]);
    expect(fourConsumers.nodes.some((n) => n.type === 'fuse')).toBe(false);
    expect(fourConsumers.report.conflicts.some((c) => c.ruleId === 'AUTO-FUSED-BUSBAR-OVERFLOW')).toBe(false);

    // Deterministische Vergabe in stableNodeOrder: slot-4 (40 A) -> slot-3 (50 A) -> slot-2 (60 A) -> slot-1 (250 A)
    const expectedSlots: Array<[string, number]> = [
      ['cons-1', 4],
      ['cons-2', 3],
      ['cons-3', 2],
      ['cons-4', 1],
    ];
    for (const [consumerId, slot] of expectedSlots) {
      const plusEdge = fourConsumers.edges.find(
        (e) =>
          e.source === 'lynx-1' &&
          e.target === consumerId &&
          e.sourceHandle === `slot-${slot}-plus` &&
          e.targetHandle === 'plus'
      );
      const minusEdge = fourConsumers.edges.find(
        (e) =>
          e.source === 'lynx-1' &&
          e.target === consumerId &&
          e.sourceHandle === `slot-${slot}-minus` &&
          e.targetHandle === 'minus'
      );
      expect(plusEdge, `missing slot-${slot}-plus for ${consumerId}`).toBeDefined();
      expect(minusEdge, `missing slot-${slot}-minus for ${consumerId}`).toBeDefined();
      expect(plusEdge?.data?.fuseSize).toBeUndefined();
    }

    // Slot 1 hat 250 A -> bestehende VDE-Regel setzt fuseWarning auf dem 250-A-Zweig (über 70 mm²/100 A)
    const megaSlotEdge = fourConsumers.edges.find(
      (e) => e.source === 'lynx-1' && e.target === 'cons-4' && e.sourceHandle === 'slot-1-plus'
    );
    expect(megaSlotEdge?.data?.fuseWarning).toBe(true);

    // Permutations-Determinismus: umgekehrte Eingabereihenfolge liefert identische Slot-Zuordnung
    const permuted = assertAllGeneratedEdgesValidAndIdempotent([
      ...consumers.slice().reverse(),
      defaultRatingsLynx,
      makePowerstation(),
    ]);
    for (const [consumerId, slot] of expectedSlots) {
      expect(
        permuted.edges.some(
          (e) =>
            e.source === 'lynx-1' &&
            e.target === consumerId &&
            e.sourceHandle === `slot-${slot}-plus` &&
            e.targetHandle === 'plus'
        )
      ).toBe(true);
    }

    // Überlauf ab dem 5. Verbraucher -> Durchgangsklemme plus/minus + Inline-Sicherung + Konflikt
    const fiveConsumers = assertAllGeneratedEdgesValidAndIdempotent([
      makePowerstation(),
      defaultRatingsLynx,
      ...consumers,
      makeConsumer('cons-5', 'Licht', 12, 360),
    ]);
    const overflowConflicts = fiveConsumers.report.conflicts.filter(
      (c) => c.ruleId === 'AUTO-FUSED-BUSBAR-OVERFLOW'
    );
    expect(overflowConflicts).toHaveLength(1);
    expect(overflowConflicts[0]?.kind).toBe('fused-busbar-slot-overflow');
    expect(overflowConflicts[0]?.severity).toBe('warning');
    expect(overflowConflicts[0]?.nodeIds).toEqual(['cons-5', 'lynx-1']);

    const overflowPlus = fiveConsumers.edges.find(
      (e) =>
        e.source === 'lynx-1' &&
        e.target === 'cons-5' &&
        e.sourceHandle === 'plus' &&
        e.targetHandle === 'plus'
    );
    const overflowMinus = fiveConsumers.edges.find(
      (e) =>
        e.source === 'lynx-1' &&
        e.target === 'cons-5' &&
        e.sourceHandle === 'minus' &&
        e.targetHandle === 'minus'
    );
    expect(overflowPlus).toBeDefined();
    expect(overflowMinus).toBeDefined();
    expect(overflowPlus?.data?.fuseSize).toBeDefined();

    // Überlauf durch 4 nutzerbelegte Slots ohne Sicherungskasten -> 5. Verbraucher auf plus/minus + Konflikt
    const userOccupiedSlots: CableEdge[] = [
      createCableEdge({
        id: 'u-ps-slot-1',
        source: 'lynx-1',
        sourceHandle: 'slot-1-plus',
        target: 'cons-1',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 10, edgeDomain: 'DC_12V' },
      }),
      createCableEdge({
        id: 'u-ps-slot-2',
        source: 'lynx-1',
        sourceHandle: 'slot-2-plus',
        target: 'cons-2',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 10, edgeDomain: 'DC_12V' },
      }),
      createCableEdge({
        id: 'u-ps-slot-3',
        source: 'lynx-1',
        sourceHandle: 'slot-3-plus',
        target: 'cons-3',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 10, edgeDomain: 'DC_12V' },
      }),
      createCableEdge({
        id: 'u-ps-slot-4',
        source: 'lynx-1',
        sourceHandle: 'slot-4-plus',
        target: 'cons-4',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 10, edgeDomain: 'DC_12V' },
      }),
    ];
    const occupiedOverflow = assertAllGeneratedEdgesValidAndIdempotent(
      [makePowerstation(), defaultRatingsLynx, ...consumers, makeConsumer('cons-5', 'Licht', 12, 360)],
      userOccupiedSlots
    );
    expect(occupiedOverflow.report.conflicts.some((c) => c.ruleId === 'AUTO-FUSED-BUSBAR-OVERFLOW')).toBe(
      true
    );
    expect(
      occupiedOverflow.edges.some(
        (e) =>
          e.source === 'lynx-1' &&
          e.sourceHandle === 'plus' &&
          e.target === 'cons-5' &&
          e.targetHandle === 'plus'
      )
    ).toBe(true);
    expect(
      occupiedOverflow.edges.some(
        (e) =>
          e.source === 'lynx-1' &&
          e.sourceHandle === 'minus' &&
          e.target === 'cons-5' &&
          e.targetHandle === 'minus'
      )
    ).toBe(true);
  });

  it('erhält manuelle Nutzerkanten (inkl. Rückrichtung) auf fusedBusbar-Slots ohne Sicherungskasten', () => {
    const lynx = makeFusedBusbar();
    const nodes: Node[] = [
      makePowerstation(),
      lynx,
      makeConsumer('cons-1', 'Kühlbox', 45, 40),
      makeConsumer('cons-2', 'Pumpe', 36, 120),
    ];
    const userEdges: CableEdge[] = [
      // Vorwärts-Nutzerkante auf Slot 2 (nur Plus -> AutoWire ergänzt slot-2-minus)
      createCableEdge({
        id: 'u-cons1-plus',
        source: 'lynx-1',
        sourceHandle: 'slot-2-plus',
        target: 'cons-1',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 10, edgeDomain: 'DC_12V' },
      }),
      // Rückwärts-Nutzerkante auf Slot 3 (Plus -> AutoWire dupliziert keine Gegenkante, ergänzt slot-3-minus)
      createCableEdge({
        id: 'u-cons2-plus-rev',
        source: 'cons-2',
        sourceHandle: 'plus',
        target: 'lynx-1',
        targetHandle: 'slot-3-plus',
        data: { length: 2, crossSection: 10, edgeDomain: 'DC_12V' },
      }),
    ];

    const result = assertAllGeneratedEdgesValidAndIdempotent(nodes, userEdges);
    expect(result.edges.some((e) => e.id === 'u-cons1-plus')).toBe(true);
    expect(result.edges.some((e) => e.id === 'u-cons2-plus-rev')).toBe(true);
    expect(
      result.edges.some(
        (e) =>
          e.source === 'lynx-1' &&
          e.sourceHandle === 'slot-2-minus' &&
          e.target === 'cons-1' &&
          e.targetHandle === 'minus'
      )
    ).toBe(true);
    expect(
      result.edges.some(
        (e) =>
          e.source === 'lynx-1' &&
          e.sourceHandle === 'slot-3-minus' &&
          e.target === 'cons-2' &&
          e.targetHandle === 'minus'
      )
    ).toBe(true);
    // Keine doppelte Vorwärtskante gegen die Rückwärts-Nutzerkante auf slot-3-plus
    expect(
      result.edges.some(
        (e) =>
          e.source === 'lynx-1' &&
          e.sourceHandle === 'slot-3-plus' &&
          e.target === 'cons-2' &&
          e.targetHandle === 'plus'
      )
    ).toBe(false);
  });
});
