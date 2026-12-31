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
  resolveEffectiveDcEdgeProtection,
  resolveFusedBusbarPlusSlotForEdge,
  resolveFusedBusbarPlusSlotsForEdge,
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
      maxVoltageV: null,
      breakingCapacityA: null,
    });
    const slotWithOverrides = readFusedBusbarSlot(
      { ...data, slot1MaxVoltageV: 58, slot1BreakingCapacityA: 2000 },
      1
    );
    expect(slotWithOverrides).toEqual({
      slot: 1,
      rating: 250,
      fuseType: 'mega',
      label: 'Wechselrichter',
      maxVoltageV: 58,
      breakingCapacityA: 2000,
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

  it('parses string numbers (including German comma decimals) and rejects invalid/non-positive values', () => {
    const data = {
      slot1Rating: ' 125 ',
      slot1MaxVoltageV: '58,5',
      slot1BreakingCapacityA: '2000',
      slot1FuseType: 'mrbf',
      slot1Label: '  Hauptabgang  ',
      slot2Rating: '   ',
      slot2MaxVoltageV: '-10',
      slot2BreakingCapacityA: 'abc',
      slot2FuseType: 'not-a-fuse',
      slot2Label: 123,
      slot3Rating: 0,
      slot3MaxVoltageV: Number.NaN,
      slot3BreakingCapacityA: Number.POSITIVE_INFINITY,
    };

    expect(readFusedBusbarSlot(data, 1)).toEqual({
      slot: 1,
      rating: 125,
      fuseType: 'mrbf',
      label: 'Hauptabgang',
      maxVoltageV: 58.5,
      breakingCapacityA: 2000,
    });
    expect(readFusedBusbarSlot(data, 2)).toEqual({
      slot: 2,
      rating: null,
      fuseType: null,
      label: '',
      maxVoltageV: null,
      breakingCapacityA: null,
    });
    expect(readFusedBusbarSlot(data, 3)).toEqual({
      slot: 3,
      rating: null,
      fuseType: null,
      label: '',
      maxVoltageV: null,
      breakingCapacityA: null,
    });
    expect(readFusedBusbarSlot(undefined, 4)).toEqual({
      slot: 4,
      rating: null,
      fuseType: null,
      label: '',
      maxVoltageV: null,
      breakingCapacityA: null,
    });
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

  it('propagates slotNMaxVoltageV/slotNBreakingCapacityA on fusedBusbar and fuseMaxVoltageV/fuseBreakingCapacity on fused busbar to clear 32V AMP-004 violations on 51.2V plans', () => {
    const opts = { profile: 'CAMP_MODEL' as const, context: 'VEHICLE' as const };
    const bat48: Node = {
      id: 'bat-48',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: {
        label: '48V LiFePO4',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 51.2,
        internalResistance: 30,
      },
    };
    const load48: Node = {
      id: 'load-48',
      type: 'consumer',
      position: { x: 600, y: 0 },
      data: { label: '48V Last', watts: 1000, hours: 1 },
    };

    // 1. fusedBusbar: without overrides -> 32V AMP-004 VIOLATION; with 58V/2000A -> passes
    const makeFusedBusbarPlan = (withOverrides: boolean) => ({
      nodes: [
        bat48,
        {
          id: 'dist-48',
          type: 'fusedBusbar',
          position: { x: 300, y: 0 },
          data: {
            label: 'Lynx Distributor',
            rating: 1000,
            slot1Rating: 60,
            slot1FuseType: 'mega',
            slot1Label: 'Last',
            ...(withOverrides ? { slot1MaxVoltageV: 58, slot1BreakingCapacityA: 2000 } : {}),
          },
        },
        load48,
      ] as Node[],
      edges: [
        {
          id: 'e-bat-dist-p',
          source: 'bat-48',
          sourceHandle: 'plus',
          target: 'dist-48',
          targetHandle: 'plus',
          data: { length: 0.5, crossSection: 25, fuseSize: 100, fuseType: 'classT', fuseOffset: 0.1 },
        },
        {
          id: 'e-bat-dist-m',
          source: 'bat-48',
          sourceHandle: 'minus',
          target: 'dist-48',
          targetHandle: 'minus',
          data: { length: 0.5, crossSection: 25 },
        },
        {
          id: 'e-dist-load-p',
          source: 'dist-48',
          sourceHandle: 'slot-1-plus',
          target: 'load-48',
          targetHandle: 'plus',
          data: { length: 1.0, crossSection: 16 },
        },
        {
          id: 'e-dist-load-m',
          source: 'dist-48',
          sourceHandle: 'slot-1-minus',
          target: 'load-48',
          targetHandle: 'minus',
          data: { length: 1.0, crossSection: 16 },
        },
      ] as Edge[],
    });

    const fbFail = verifyPlan({ ...makeFusedBusbarPlan(false), options: opts });
    const fbFailAmp004 = fbFail.events.filter((e) => e.ruleId === 'AMP-004-breaking-capacity');
    expect(fbFailAmp004.some((e) => e.kind === 'VIOLATION' && e.unit === 'V')).toBe(true);

    const fbPass = verifyPlan({ ...makeFusedBusbarPlan(true), options: opts });
    const fbPassAmp004 = fbPass.events.filter((e) => e.ruleId === 'AMP-004-breaking-capacity');
    expect(fbPassAmp004).toEqual([]);

    // 2. fused busbar: without overrides -> 32V AMP-004 VIOLATION; with fuseMaxVoltageV/fuseBreakingCapacity -> passes
    const makeFusedRegularBusbarPlan = (withOverrides: boolean) => ({
      nodes: [
        bat48,
        {
          id: 'bus-48',
          type: 'busbar',
          position: { x: 300, y: 0 },
          data: {
            label: 'Fused Busbar',
            role: 'dual',
            rating: 1000,
            fused: true,
            fuseSlots: 4,
            branchFuseRating: 60,
            fuseType: 'mega',
            ...(withOverrides ? { fuseMaxVoltageV: 58, fuseBreakingCapacity: 2000 } : {}),
          },
        },
        load48,
      ] as Node[],
      edges: [
        {
          id: 'e-bat-bus-p',
          source: 'bat-48',
          sourceHandle: 'plus',
          target: 'bus-48',
          targetHandle: 'plus',
          data: { length: 0.5, crossSection: 25, fuseSize: 100, fuseType: 'classT', fuseOffset: 0.1 },
        },
        {
          id: 'e-bat-bus-m',
          source: 'bat-48',
          sourceHandle: 'minus',
          target: 'bus-48',
          targetHandle: 'minus',
          data: { length: 0.5, crossSection: 25 },
        },
        {
          id: 'e-bus-load-p',
          source: 'bus-48',
          sourceHandle: 'plus',
          target: 'load-48',
          targetHandle: 'plus',
          data: { length: 1.0, crossSection: 16 },
        },
        {
          id: 'e-bus-load-m',
          source: 'bus-48',
          sourceHandle: 'minus',
          target: 'load-48',
          targetHandle: 'minus',
          data: { length: 1.0, crossSection: 16 },
        },
      ] as Edge[],
    });

    const busFail = verifyPlan({ ...makeFusedRegularBusbarPlan(false), options: opts });
    const busFailAmp004 = busFail.events.filter((e) => e.ruleId === 'AMP-004-breaking-capacity');
    expect(busFailAmp004.some((e) => e.kind === 'VIOLATION' && e.unit === 'V')).toBe(true);

    const busPass = verifyPlan({ ...makeFusedRegularBusbarPlan(true), options: opts });
    const busPassAmp004 = busPass.events.filter((e) => e.ruleId === 'AMP-004-breaking-capacity');
    expect(busPassAmp004).toEqual([]);
  });

  it('resolves active slot-N-plus protections on source or target endpoints and ignores minus/unconfigured handles', () => {
    const busbar: Node = {
      id: 'dist-1',
      type: 'fusedBusbar',
      position: { x: 0, y: 0 },
      data: {
        label: 'Lynx Distributor',
        rating: 1000,
        slot1Rating: 60,
        slot1FuseType: 'mega',
        slot2Rating: 200,
        slot2FuseType: 'ul248-classT',
        slot3Rating: 0,
      },
    };
    const load: Node = { id: 'load-1', type: 'consumer', position: { x: 200, y: 0 }, data: { watts: 120 } };
    const mppt: Node = {
      id: 'mppt-1',
      type: 'mpptController',
      position: { x: -200, y: 0 },
      data: { amps: 30 },
    };

    const fromSource = resolveFusedBusbarPlusSlotForEdge(
      { sourceHandle: 'slot-1-plus', targetHandle: 'plus' },
      busbar,
      load
    );
    expect(fromSource?.node.id).toBe('dist-1');
    expect(fromSource?.endpoint).toBe('source');
    expect(fromSource?.slot).toMatchObject({ slot: 1, polarity: 'plus', rating: 60, fuseType: 'mega' });

    const fromTarget = resolveFusedBusbarPlusSlotForEdge(
      { sourceHandle: 'plus', targetHandle: 'slot-2-plus' },
      mppt,
      busbar
    );
    expect(fromTarget?.node.id).toBe('dist-1');
    expect(fromTarget?.endpoint).toBe('target');
    expect(fromTarget?.slot).toMatchObject({ slot: 2, polarity: 'plus', rating: 200, fuseType: 'classT' });

    expect(
      resolveFusedBusbarPlusSlotForEdge({ sourceHandle: 'slot-1-minus', targetHandle: 'minus' }, busbar, load)
    ).toBeNull();
    expect(
      resolveFusedBusbarPlusSlotForEdge({ sourceHandle: 'slot-3-plus', targetHandle: 'plus' }, busbar, load)
    ).toBeNull();
    expect(
      resolveFusedBusbarPlusSlotsForEdge(
        { sourceHandle: 'slot-1-plus', targetHandle: 'slot-2-plus' },
        busbar,
        busbar
      )
    ).toHaveLength(2);
  });

  it('registers exactly one host: "node" protection in buildConductionGraph and ignores legacy edge.data.fuseSize mirrors', () => {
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
          rating: 1000,
          slot1Rating: 60,
          slot1FuseType: 'mega',
          slot2Rating: 50,
          slot2FuseType: 'mega',
        },
      },
      {
        id: 'load-1',
        type: 'consumer',
        position: { x: 600, y: 0 },
        data: { label: 'Last', watts: 120, hours: 1 },
      },
      {
        id: 'mppt-1',
        type: 'mpptController',
        position: { x: 600, y: 150 },
        data: { label: 'MPPT', amps: 30 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'e-bat-dist-p',
        source: 'bat-1',
        sourceHandle: 'plus',
        target: 'dist-1',
        targetHandle: 'plus',
        data: { length: 0.5, crossSection: 50, fuseSize: 150, fuseType: 'mega', fuseOffset: 0.1 },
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
        id: 'e-slot-source',
        source: 'dist-1',
        sourceHandle: 'slot-1-plus',
        target: 'load-1',
        targetHandle: 'plus',
        // Legacy mirrored edge fuse with stale lower rating must be ignored
        data: { length: 1, crossSection: 6, fuseSize: 15, fuseType: 'ato' },
      },
      {
        id: 'e-slot-target',
        source: 'mppt-1',
        sourceHandle: 'plus',
        target: 'dist-1',
        targetHandle: 'slot-2-plus',
        data: { length: 1, crossSection: 16, fuseSize: 50, fuseType: 'mega' },
      },
    ];

    const graph = buildConductionGraph(nodes, edges);
    const sourceCable = graph.cables.find((c) => c.edgeId === 'e-slot-source');
    expect(sourceCable?.protections).toHaveLength(1);
    expect(sourceCable?.protections[0]).toMatchObject({
      host: 'node',
      hostId: 'dist-1',
      positionFromSourceM: 0,
      device: { type: 'fuse', ratedCurrentA: 60, variant: 'mega' },
    });

    const targetCable = graph.cables.find((c) => c.edgeId === 'e-slot-target');
    expect(targetCable?.protections).toHaveLength(1);
    expect(targetCable?.protections[0]).toMatchObject({
      host: 'node',
      hostId: 'dist-1',
      positionFromSourceM: 1,
      device: { type: 'fuse', ratedCurrentA: 50, variant: 'mega' },
    });
  });

  it('resolveEffectiveDcEdgeProtection resolves source/target slots, ignores stale edge.data.fuseSize, and preserves battery-pole inline protection', () => {
    const busbar: Node = {
      id: 'dist-1',
      type: 'fusedBusbar',
      position: { x: 300, y: 0 },
      data: {
        label: 'Victron Lynx Distributor',
        rating: 1000,
        slot1Rating: 60,
        slot1FuseType: 'mega',
        slot2Rating: 50,
        slot2FuseType: 'midi',
        slot3Rating: 0,
      },
    };
    const load: Node = { id: 'load-1', type: 'consumer', position: { x: 600, y: 0 }, data: { watts: 240 } };
    const mppt: Node = {
      id: 'mppt-1',
      type: 'mpptController',
      position: { x: 0, y: 150 },
      data: { amps: 30 },
    };
    const battery: Node = {
      id: 'bat-1',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { capacity: 200, nominalVoltage: 12.8 },
    };

    // 1. Source-side slot with stale legacy edge.data.fuseSize -> slot wins exclusively
    const sourceSlot = resolveEffectiveDcEdgeProtection(
      { sourceHandle: 'slot-1-plus', targetHandle: 'plus', data: { fuseSize: 15 } },
      busbar,
      load
    );
    expect(sourceSlot.source).toBe('fused-busbar-slot');
    expect(sourceSlot.effectiveFuseSize).toBe(60);
    expect(sourceSlot.primarySlot?.slot.slot).toBe(1);
    expect(sourceSlot.primarySlot?.endpoint).toBe('source');
    expect(sourceSlot.hasBatteryAtUnfusedEnd).toBe(false);
    expect(sourceSlot.includeEdgeDataProtection).toBe(false);
    expect(sourceSlot.batteryPoleFuseSize).toBeNull();

    // 2. Target-side slot (charger -> fusedBusbar) without edge fuseSize or with stale fuseSize
    const targetSlot = resolveEffectiveDcEdgeProtection(
      { sourceHandle: 'plus', targetHandle: 'slot-2-plus', data: { fuseSize: 20 } },
      mppt,
      busbar
    );
    expect(targetSlot.source).toBe('fused-busbar-slot');
    expect(targetSlot.effectiveFuseSize).toBe(50);
    expect(targetSlot.primarySlot?.slot.slot).toBe(2);
    expect(targetSlot.primarySlot?.endpoint).toBe('target');
    expect(targetSlot.hasBatteryAtUnfusedEnd).toBe(false);
    expect(targetSlot.includeEdgeDataProtection).toBe(false);
    expect(targetSlot.batteryPoleFuseSize).toBeNull();

    // 3. Battery -> remote fusedBusbar slot WITHOUT inline battery-pole fuse
    const batteryToSlotNoInline = resolveEffectiveDcEdgeProtection(
      { sourceHandle: 'plus', targetHandle: 'slot-1-plus', data: {} },
      battery,
      busbar
    );
    expect(batteryToSlotNoInline.source).toBe('fused-busbar-slot');
    expect(batteryToSlotNoInline.effectiveFuseSize).toBe(60);
    expect(batteryToSlotNoInline.hasBatteryAtUnfusedEnd).toBe(true);
    expect(batteryToSlotNoInline.includeEdgeDataProtection).toBe(true);
    expect(batteryToSlotNoInline.batteryPoleFuseSize).toBeNull();

    // 4. Battery -> remote fusedBusbar slot WITH inline battery-pole fuse
    const batteryToSlotWithInline = resolveEffectiveDcEdgeProtection(
      { sourceHandle: 'plus', targetHandle: 'slot-1-plus', data: { fuseSize: 150 } },
      battery,
      busbar
    );
    expect(batteryToSlotWithInline.source).toBe('fused-busbar-slot');
    expect(batteryToSlotWithInline.effectiveFuseSize).toBe(60);
    expect(batteryToSlotWithInline.hasBatteryAtUnfusedEnd).toBe(true);
    expect(batteryToSlotWithInline.includeEdgeDataProtection).toBe(true);
    expect(batteryToSlotWithInline.batteryPoleFuseSize).toBe(150);

    // 5. Reversed direction: fusedBusbar slot -> battery preserves battery-pole rule
    const slotToBattery = resolveEffectiveDcEdgeProtection(
      { sourceHandle: 'slot-1-plus', targetHandle: 'plus', data: {} },
      busbar,
      battery
    );
    expect(slotToBattery.hasBatteryAtUnfusedEnd).toBe(true);
    expect(slotToBattery.includeEdgeDataProtection).toBe(true);
    expect(slotToBattery.batteryPoleFuseSize).toBeNull();

    // 6. Unconfigured slot or minus handle falls back to edge-data / none
    const unconfiguredSlot = resolveEffectiveDcEdgeProtection(
      { sourceHandle: 'slot-3-plus', targetHandle: 'plus', data: { fuseSize: 30 } },
      busbar,
      load
    );
    expect(unconfiguredSlot.source).toBe('edge-data');
    expect(unconfiguredSlot.effectiveFuseSize).toBe(30);
    expect(unconfiguredSlot.batteryPoleFuseSize).toBe(30);
    expect(unconfiguredSlot.includeEdgeDataProtection).toBe(true);

    const minusHandle = resolveEffectiveDcEdgeProtection(
      { sourceHandle: 'slot-1-minus', targetHandle: 'minus', data: {} },
      busbar,
      load
    );
    expect(minusHandle.source).toBe('none');
    expect(minusHandle.effectiveFuseSize).toBeNull();
    expect(minusHandle.batteryPoleFuseSize).toBeNull();
  });
});
