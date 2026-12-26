import { describe, expect, it } from 'vitest';
import {
  FUSED_BUSBAR_ALL_HANDLES,
  FUSED_BUSBAR_MINUS_HANDLES,
  FUSED_BUSBAR_PLUS_HANDLES,
  FUSED_BUSBAR_SLOTS,
  fusedBusbarSlotHandleId,
  parseFusedBusbarSlotHandle,
  readFusedBusbarSlot,
  readFusedBusbarSlotForHandle,
  readFusedBusbarSlots,
} from './fusedBusbar';
import { buildConductionGraph } from '../verify/graph';
import { verifyPlan } from '../verify';
import type { Edge, Node } from './graph';

describe('lib/domain/fusedBusbar', () => {
  it('generates and parses all 4 dual-pole slot handle IDs', () => {
    expect(FUSED_BUSBAR_SLOTS).toEqual([1, 2, 3, 4]);
    expect(FUSED_BUSBAR_PLUS_HANDLES).toEqual(['slot-1-plus', 'slot-2-plus', 'slot-3-plus', 'slot-4-plus']);
    expect(FUSED_BUSBAR_MINUS_HANDLES).toEqual([
      'slot-1-minus',
      'slot-2-minus',
      'slot-3-minus',
      'slot-4-minus',
    ]);
    expect(FUSED_BUSBAR_ALL_HANDLES).toHaveLength(10);

    expect(fusedBusbarSlotHandleId(2, 'plus')).toBe('slot-2-plus');
    expect(parseFusedBusbarSlotHandle('slot-3-minus')).toEqual({ slot: 3, polarity: 'minus' });
    expect(parseFusedBusbarSlotHandle('plus')).toBeNull();
    expect(parseFusedBusbarSlotHandle('slot-5-plus')).toBeNull();
    expect(parseFusedBusbarSlotHandle(undefined)).toBeNull();
  });

  it('reads flat slot fields and resolves by handle ID', () => {
    const data = {
      rating: 1000,
      slot1Rating: 250,
      slot1FuseType: 'mega',
      slot1Label: 'Wechselrichter',
      slot2Rating: 60,
      slot2FuseType: 'midi',
      slot2Label: 'Ladebooster',
    };
    const slot1 = readFusedBusbarSlot(data, 1);
    expect(slot1).toEqual({
      slot: 1,
      rating: 250,
      fuseType: 'mega',
      label: 'Wechselrichter',
    });
    expect(readFusedBusbarSlots(data)).toHaveLength(4);
    expect(readFusedBusbarSlotForHandle(data, 'slot-2-plus')).toMatchObject({
      slot: 2,
      polarity: 'plus',
      rating: 60,
      fuseType: 'midi',
      label: 'Ladebooster',
    });
    expect(readFusedBusbarSlotForHandle(data, 'plus')).toBeNull();
  });

  it('attaches per-slot protection to outgoing positive slot cables and verifies AMP-010 busbar ampacity', () => {
    const nodes: Node[] = [
      {
        id: 'bat-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'LiFePO4 200Ah', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'dist-1',
        type: 'fusedBusbar',
        position: { x: 300, y: 0 },
        data: {
          label: 'Victron Lynx Distributor',
          rating: 100,
          slot1Rating: 150,
          slot1FuseType: 'mega',
          slot1Label: 'Wechselrichter',
        },
      },
      {
        id: 'load-1',
        type: 'consumer',
        position: { x: 650, y: 0 },
        data: { label: 'Hochstrom-Last', watts: 1536, hours: 1 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'e-bat-dist-p',
        source: 'bat-1',
        sourceHandle: 'plus',
        target: 'dist-1',
        targetHandle: 'plus',
        data: { length: 0.5, crossSection: 50, fuseSize: 200, fuseType: 'ul248-classT', fuseOffset: 0.1 },
      },
      {
        id: 'e-bat-dist-m',
        source: 'bat-1',
        sourceHandle: 'minus',
        target: 'dist-1',
        targetHandle: 'minus',
        data: { length: 0.5, crossSection: 50 },
      },
      {
        id: 'e-dist-load-p',
        source: 'dist-1',
        sourceHandle: 'slot-1-plus',
        target: 'load-1',
        targetHandle: 'plus',
        data: { length: 1.0, crossSection: 50 },
      },
      {
        id: 'e-dist-load-m',
        source: 'dist-1',
        sourceHandle: 'slot-1-minus',
        target: 'load-1',
        targetHandle: 'minus',
        data: { length: 1.0, crossSection: 50 },
      },
    ];

    const graph = buildConductionGraph(nodes, edges);
    const slotCable = graph.cables.find((c) => c.edgeId === 'e-dist-load-p');
    expect(slotCable?.protections.length).toBeGreaterThanOrEqual(1);
    const firstProt = slotCable?.protections[0];
    expect(firstProt?.device.type).toBe('fuse');
    if (firstProt?.device.type === 'fuse') {
      expect(firstProt.device.ratedCurrentA).toBe(150);
    }
    expect(firstProt?.positionFromSourceM).toBe(0);

    const report = verifyPlan({ nodes, edges, options: { profile: 'CAMP_MODEL', context: 'VEHICLE' } });
    const busbarEvents = report.events.filter((e) => e.ruleId === 'AMP-010-busbar-ampacity');
    expect(busbarEvents.length).toBeGreaterThan(0);
    expect(busbarEvents[0]?.kind).toBe('VIOLATION');
  });

  it('verifies AMP-011-shunt-ampacity for missing rating, overload, and compliant rating', () => {
    const makeNodes = (shuntRating?: number): Node[] => [
      {
        id: 'bat-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'LiFePO4 200Ah', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'shunt-1',
        type: 'shunt',
        position: { x: 250, y: 0 },
        data:
          shuntRating !== undefined
            ? { label: 'SmartShunt', rating: shuntRating }
            : { label: 'Legacy Shunt' },
      },
      {
        id: 'load-1',
        type: 'consumer',
        position: { x: 500, y: 0 },
        data: { label: 'Last', watts: 1920, hours: 1 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'e-p',
        source: 'bat-1',
        sourceHandle: 'plus',
        target: 'load-1',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 50, fuseSize: 200, fuseType: 'mega', fuseOffset: 0.1 },
      },
      {
        id: 'e-m1',
        source: 'bat-1',
        sourceHandle: 'minus',
        target: 'shunt-1',
        targetHandle: 'minus',
        data: { length: 0.5, crossSection: 50 },
      },
      {
        id: 'e-m2',
        source: 'shunt-1',
        sourceHandle: 'minus',
        target: 'load-1',
        targetHandle: 'minus',
        data: { length: 1, crossSection: 50 },
      },
    ];

    const opts = { profile: 'CAMP_MODEL' as const, context: 'VEHICLE' as const };

    // Missing rating -> UNVERIFIABLE (Regel M)
    const legacyReport = verifyPlan({ nodes: makeNodes(undefined), edges, options: opts });
    const legacyEvents = legacyReport.events.filter((e) => e.ruleId === 'AMP-011-shunt-ampacity');
    expect(legacyEvents).toHaveLength(1);
    expect(legacyEvents[0]?.kind).toBe('UNVERIFIABLE');

    // Shunt rated 100 A with ~150 A load -> VIOLATION
    const failReport = verifyPlan({ nodes: makeNodes(100), edges, options: opts });
    const failEvents = failReport.events.filter((e) => e.ruleId === 'AMP-011-shunt-ampacity');
    expect(failEvents).toHaveLength(1);
    expect(failEvents[0]?.kind).toBe('VIOLATION');

    // Shunt rated 500 A with ~150 A load -> no violation
    const passReport = verifyPlan({ nodes: makeNodes(500), edges, options: opts });
    expect(passReport.events.filter((e) => e.ruleId === 'AMP-011-shunt-ampacity')).toEqual([]);
  });
});
