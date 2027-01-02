import { describe, expect, it } from 'vitest';

import type { CableEdgeData } from '../domain/cableEdgeData';
import type { Edge, Node } from '../domain/graph';
import { getCableCurrents } from '../electricalGraph/currentFlow';
import { verifyPlan } from './pipeline';

function makeNode(id: string, type: string, data: Record<string, unknown> = {}): Node {
  return { id, type, position: { x: 0, y: 0 }, data };
}

function makeEdge(
  id: string,
  source: string,
  target: string,
  sourceHandle = 'plus',
  targetHandle = 'plus',
  data: Partial<CableEdgeData> = {}
): Edge<CableEdgeData> {
  return {
    id,
    source,
    target,
    sourceHandle,
    targetHandle,
    data: { edgeDomain: 'DC_12V', ...data } as CableEdgeData,
  };
}

/**
 * CAMP_MODEL Dual-Voltage-Reproduktion:
 * 12 V 80 Ah AGM Starterbatterie → Orion 12/48 DC-DC-Ladebooster → 48 V Aufbaubank
 * mit 60-W-Radio auf der Starterseite (5 m, 1,5 mm², 10-A-ATO-Sicherung) und
 * 60-A-MIDI-Startersicherung sowie 48-V-Aufbauseite.
 */
function buildCampModelDualVoltagePlan(options?: {
  houseFuseType?: 'classT' | 'midi';
  sharedNegativeBusbar?: boolean;
}) {
  const houseFuseType = options?.houseFuseType ?? 'classT';
  const sharedNegativeBusbar = options?.sharedNegativeBusbar ?? false;

  const nodes: Node[] = [
    makeNode('starter', 'battery', {
      label: 'Starterbatterie',
      role: 'starter',
      nominalVoltage: 12,
      capacity: 80,
      chemistry: 'AGM',
    }),
    makeNode('dcdc', 'dcdcCharger', {
      label: 'Orion-Tr Smart 12/48',
      amps: 10,
      efficiency: 0.87,
    }),
    makeNode('house', 'battery', {
      label: '48V Aufbaubank',
      role: 'house',
      nominalVoltage: 51.2,
      capacity: 100,
      chemistry: 'LiFePO4',
    }),
    makeNode('radio', 'consumer', {
      label: 'Radio',
      watts: 60,
      hours: 2,
    }),
    makeNode('house-load', 'consumer', {
      label: '48V Verbraucher',
      watts: 240,
      hours: 2,
    }),
  ];

  const edges: Edge<CableEdgeData>[] = [
    // Starterseite (12 V): 60-A-MIDI zum Booster + 60-W-Radio (5 m, 1,5 mm², 10-A-ATO @ 0,3 m)
    makeEdge('e-starter-dcdc', 'starter', 'dcdc', 'plus', 'plus', {
      crossSection: 16,
      length: 1.5,
      fuseSize: 60,
      fuseType: 'midi',
      fuseOffset: 0.1,
    }),
    makeEdge('e-starter-radio', 'starter', 'radio', 'plus', 'plus', {
      crossSection: 1.5,
      length: 5,
      fuseSize: 10,
      fuseType: 'ato',
      fuseOffset: 0.3,
    }),
    // Aufbauseite (51,2 V)
    makeEdge('e-dcdc-house', 'dcdc', 'house', 'plus', 'plus', {
      crossSection: 6,
      length: 1.5,
      fuseSize: 20,
      ...(houseFuseType === 'midi'
        ? { fuseType: 'midi' }
        : { fuseBreakingCapacity: 20_000, fuseMaxVoltageV: 160 }),
      fuseOffset: 0.1,
    }),
    makeEdge('e-house-load', 'house', 'house-load', 'plus', 'plus', {
      crossSection: 4,
      length: 2,
      fuseSize: 15,
      ...(houseFuseType === 'midi'
        ? { fuseType: 'midi' }
        : { fuseBreakingCapacity: 20_000, fuseMaxVoltageV: 160 }),
      fuseOffset: 0.1,
    }),
  ];

  if (sharedNegativeBusbar) {
    nodes.push(
      makeNode('neg-bus', 'busbar', { label: 'Gemeinsame Minus-Schiene', role: 'negative', rating: 250 }),
      makeNode('ground', 'ground', { label: 'Fahrzeugmasse' })
    );
    edges.push(
      makeEdge('e-starter-neg', 'starter', 'neg-bus', 'minus', 'minus', { crossSection: 16, length: 0.5 }),
      makeEdge('e-radio-neg', 'radio', 'neg-bus', 'minus', 'minus', { crossSection: 1.5, length: 5 }),
      makeEdge('e-dcdc-neg', 'dcdc', 'neg-bus', 'minus', 'minus', { crossSection: 16, length: 1 }),
      makeEdge('e-house-neg', 'house', 'neg-bus', 'minus', 'minus', { crossSection: 16, length: 0.5 }),
      makeEdge('e-house-load-neg', 'house-load', 'neg-bus', 'minus', 'minus', {
        crossSection: 4,
        length: 2,
      }),
      makeEdge('e-neg-ground', 'neg-bus', 'ground', 'minus', 'minus', { crossSection: 16, length: 0.5 })
    );
  } else {
    edges.push(
      makeEdge('e-radio-neg', 'radio', 'starter', 'minus', 'minus', { crossSection: 1.5, length: 5 }),
      makeEdge('e-dcdc-starter-neg', 'dcdc', 'starter', 'minus', 'minus', { crossSection: 16, length: 1.5 }),
      makeEdge('e-dcdc-house-neg', 'dcdc', 'house', 'minus', 'minus', { crossSection: 6, length: 1.5 }),
      makeEdge('e-house-load-neg', 'house-load', 'house', 'minus', 'minus', { crossSection: 4, length: 2 })
    );
  }

  return { nodes, edges };
}

describe('Dual-Voltage DC-Inseln — End-to-End-Verifikation (CAMP_MODEL)', () => {
  it('reproduziert CAMP_MODEL: VDR-001 & VDR-002 melden 6,20 % Spannungsfall am 12-V-Radio und AMP-004 meldet keine falschen 48-V-Lichtbogenfehler auf der Starterseite', () => {
    const plan = buildCampModelDualVoltagePlan({ houseFuseType: 'classT' });

    // 1) Stromfluss nutzt 12 V auf der Starterseite und 51,2 V auf der Hausseite
    const currents = getCableCurrents(plan.nodes, plan.edges);
    const radioCurrent = currents.byEdgeId.get('e-starter-radio');
    expect(radioCurrent?.voltage).toBe(12);
    expect(radioCurrent?.operatingCurrent).toBeCloseTo(60 / (12 * 0.9375), 2); // 5,33 A

    const houseLoadCurrent = currents.byEdgeId.get('e-house-load');
    expect(houseLoadCurrent?.voltage).toBe(51.2);
    expect(houseLoadCurrent?.operatingCurrent).toBeCloseTo(240 / (51.2 * 0.9375), 2); // 5,00 A

    // 2) Verifikation im CAMP_MODEL-Profil
    const report = verifyPlan({
      nodes: plan.nodes,
      edges: plan.edges,
      options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
    });

    // VDR-001: Radio-Kabel scheitert mit 6,20 % Spannungsfall bei nominalV = 12 V
    const vdr001Radio = report.events.find(
      (e) => e.ruleId === 'VDR-001-voltage-drop-edge' && e.entity.id === 'e-starter-radio'
    );
    expect(vdr001Radio?.kind).toBe('VIOLATION');
    expect(vdr001Radio?.calculatedValue).toBeCloseTo(6.2, 2);
    expect(vdr001Radio?.details?.voltageDropTrace?.nominalV).toBe(12);

    // VDR-002: Radio-Pfad scheitert ebenfalls mit 6,20 % Spannungsfall bei nominalV = 12 V
    const vdr002Radio = report.events.find(
      (e) => e.ruleId === 'VDR-002-voltage-drop-path' && e.entity.id === 'radio'
    );
    expect(vdr002Radio?.kind).toBe('VIOLATION');
    expect(vdr002Radio?.calculatedValue).toBeCloseTo(6.2, 2);
    expect(vdr002Radio?.details?.voltageDropTrace?.nominalV).toBe(12);

    // AMP-004: Keine falschen 48-V-Lichtbogenfehler für 60-A-MIDI & 10-A-ATO auf der 12-V-Starterseite
    const amp004Events = report.events.filter((e) => e.ruleId === 'AMP-004-breaking-capacity');
    expect(amp004Events).toEqual([]);
  });

  it('lehnt auf der 48-V-Hausseite weiterhin 32-V-Sicherungen als Lichtbogengefahr in AMP-004 ab', () => {
    const plan = buildCampModelDualVoltagePlan({ houseFuseType: 'midi' });
    const report = verifyPlan({
      nodes: plan.nodes,
      edges: plan.edges,
      options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
    });

    const amp004House = report.events.filter(
      (e) =>
        e.ruleId === 'AMP-004-breaking-capacity' &&
        e.kind === 'VIOLATION' &&
        (e.entity.id === 'e-dcdc-house' || e.entity.id === 'e-house-load')
    );
    expect(amp004House.length).toBeGreaterThanOrEqual(1);
    for (const event of amp004House) {
      expect(event.calculatedValue).toBe(51.2);
      expect(event.allowedLimit).toBe(32);
      expect(event.unit).toBe('V');
    }

    // Starter-Sicherungen bleiben dennoch ohne AMP-004-Verstoß
    const amp004Starter = report.events.filter(
      (e) =>
        e.ruleId === 'AMP-004-breaking-capacity' &&
        (e.entity.id === 'e-starter-dcdc' || e.entity.id === 'e-starter-radio')
    );
    expect(amp004Starter).toEqual([]);
  });

  it('hält bei gemeinsamer Minus-Sammelschiene und Fahrzeugmasse Plus-Inseln getrennt und ordnet Rückleitungen korrekt zu', () => {
    const plan = buildCampModelDualVoltagePlan({ houseFuseType: 'classT', sharedNegativeBusbar: true });
    const currents = getCableCurrents(plan.nodes, plan.edges);

    expect(currents.byEdgeId.get('e-radio-neg')?.voltage).toBe(12);
    expect(currents.byEdgeId.get('e-radio-neg')?.operatingCurrent).toBeCloseTo(5.33, 2);
    expect(currents.byEdgeId.get('e-house-load-neg')?.voltage).toBe(51.2);
    expect(currents.byEdgeId.get('e-house-load-neg')?.operatingCurrent).toBeCloseTo(5.0, 2);

    const report = verifyPlan({
      nodes: plan.nodes,
      edges: plan.edges,
      options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
    });
    const vdr001Radio = report.events.find(
      (e) => e.ruleId === 'VDR-001-voltage-drop-edge' && e.entity.id === 'e-starter-radio'
    );
    expect(vdr001Radio?.calculatedValue).toBeCloseTo(6.2, 2);
    expect(report.events.filter((e) => e.ruleId === 'AMP-004-breaking-capacity')).toEqual([]);
  });

  it('erkennt in AMP-004 eine 32-V-ANL-Sicherung auf der 51,2-V-Wandler-Rückleitung trotz asymmetrischer gemeinsamer Minus-Sammelschiene über Haus-Shunt', () => {
    const nodes: Node[] = [
      makeNode('starter', 'battery', {
        label: 'Starterbatterie',
        role: 'starter',
        nominalVoltage: 12,
        capacity: 80,
        chemistry: 'AGM',
      }),
      makeNode('dcdc', 'dcdcCharger', {
        label: 'Orion-Tr Smart 12/48',
        amps: 10,
        efficiency: 0.87,
      }),
      makeNode('house', 'battery', {
        label: '48V Aufbaubank',
        role: 'house',
        nominalVoltage: 51.2,
        capacity: 100,
        chemistry: 'LiFePO4',
      }),
      makeNode('shunt', 'shunt', { label: 'Smart Shunt', rating: 500 }),
      makeNode('negBus', 'busbar', { label: 'Gemeinsame Minus-Schiene', role: 'negative', rating: 250 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('e_st_dcdc', 'starter', 'dcdc', 'plus', 'dc_in_plus', {
        crossSection: 16,
        length: 1.5,
        fuseSize: 60,
        fuseType: 'midi',
        fuseOffset: 0.1,
      }),
      makeEdge('e_dcdc_house', 'dcdc', 'house', 'dc_out_plus', 'plus', {
        crossSection: 6,
        length: 1.5,
        fuseSize: 20,
        fuseBreakingCapacity: 20_000,
        fuseMaxVoltageV: 160,
        fuseOffset: 0.1,
      }),
      // Asymmetrischer Minus-Pfad: Starter 1 Hop an negBus, Haus 2 Hops über Shunt (keine direkten Haus-Lasten an negBus)
      makeEdge('e_st_neg', 'starter', 'negBus', 'minus', 'minus', { crossSection: 16, length: 0.5 }),
      makeEdge('e_house_shunt', 'house', 'shunt', 'minus', 'minus', { crossSection: 16, length: 0.5 }),
      makeEdge('e_shunt_neg', 'shunt', 'negBus', 'minus', 'minus', { crossSection: 16, length: 0.5 }),
      makeEdge('e_in_m', 'dcdc', 'negBus', 'dc_in_minus', 'minus', { crossSection: 16, length: 1 }),
      makeEdge('e_out_m', 'dcdc', 'negBus', 'dc_out_minus', 'minus', {
        crossSection: 6,
        length: 1,
        fuseSize: 20,
        fuseType: 'anl',
        fuseOffset: 0.1,
      }),
    ];

    const report = verifyPlan({
      nodes,
      edges,
      options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
    });

    const amp004Return = report.events.find(
      (e) => e.ruleId === 'AMP-004-breaking-capacity' && e.entity.id === 'e_out_m'
    );
    expect(amp004Return?.kind).toBe('VIOLATION');
    expect(amp004Return?.calculatedValue).toBe(51.2);
    expect(amp004Return?.allowedLimit).toBe(32);
    expect(amp004Return?.unit).toBe('V');

    // 12-V-Starter-Sicherung bleibt frei von 48-V-Lichtbogenfehlern
    expect(
      report.events.filter((e) => e.ruleId === 'AMP-004-breaking-capacity' && e.entity.id === 'e_st_dcdc')
    ).toEqual([]);
  });

  it('meldet UNVERIFIABLE in AMP-004, VDR-001 und VDR-002 bei widersprüchlichen Batteriespannungen in einer DC-Insel', () => {
    const nodes: Node[] = [
      makeNode('b1', 'battery', {
        label: '12V',
        role: 'house',
        nominalVoltage: 12.8,
        capacity: 100,
        chemistry: 'LiFePO4',
        bankId: 'bank-mixed',
        bankTopology: 'parallel',
      }),
      makeNode('b2', 'battery', {
        label: '24V',
        role: 'house',
        nominalVoltage: 25.6,
        capacity: 100,
        chemistry: 'LiFePO4',
        bankId: 'bank-mixed',
        bankTopology: 'parallel',
      }),
      makeNode('bus', 'busbar', { label: 'Plus', role: 'positive', rating: 200 }),
      makeNode('load', 'consumer', { label: 'Last', watts: 60, hours: 1 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('e-b1', 'b1', 'bus', 'plus', 'plus', {
        crossSection: 16,
        length: 0.5,
        fuseSize: 60,
        fuseType: 'classT',
      }),
      makeEdge('e-b2', 'b2', 'bus', 'plus', 'plus', {
        crossSection: 16,
        length: 0.5,
        fuseSize: 60,
        fuseType: 'classT',
      }),
      makeEdge('e-load', 'bus', 'load', 'plus', 'plus', {
        crossSection: 2.5,
        length: 3,
        fuseSize: 15,
        fuseType: 'ato',
      }),
      makeEdge('e-neg', 'load', 'b1', 'minus', 'minus', { crossSection: 2.5, length: 3 }),
    ];

    const report = verifyPlan({
      nodes,
      edges,
      options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
    });

    expect(
      report.events.some((e) => e.ruleId === 'AMP-004-breaking-capacity' && e.kind === 'UNVERIFIABLE')
    ).toBe(true);
    expect(
      report.events.some(
        (e) =>
          e.ruleId === 'VDR-001-voltage-drop-edge' && e.entity.id === 'e-load' && e.kind === 'UNVERIFIABLE'
      )
    ).toBe(true);
    expect(
      report.events.some(
        (e) => e.ruleId === 'VDR-002-voltage-drop-path' && e.entity.id === 'load' && e.kind === 'UNVERIFIABLE'
      )
    ).toBe(true);
  });

  it('meldet UNVERIFIABLE in AMP-004, VDR-001 und VDR-002 bei unentschiedener Banktopologie in einer DC-Insel', () => {
    const nodes: Node[] = [
      makeNode('b1', 'battery', {
        label: 'Haus 1',
        role: 'house',
        nominalVoltage: 12.8,
        capacity: 100,
        chemistry: 'LiFePO4',
      }),
      makeNode('b2', 'battery', {
        label: 'Haus 2',
        role: 'house',
        nominalVoltage: 12.8,
        capacity: 100,
        chemistry: 'LiFePO4',
      }),
      makeNode('bus', 'busbar', { label: 'Plus', role: 'positive', rating: 200 }),
      makeNode('load', 'consumer', { label: 'Last', watts: 60, hours: 1 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('e-b1', 'b1', 'bus', 'plus', 'plus', {
        crossSection: 16,
        length: 0.5,
        fuseSize: 60,
        fuseType: 'classT',
      }),
      makeEdge('e-b2', 'b2', 'bus', 'plus', 'plus', {
        crossSection: 16,
        length: 0.5,
        fuseSize: 60,
        fuseType: 'classT',
      }),
      makeEdge('e-load', 'bus', 'load', 'plus', 'plus', {
        crossSection: 2.5,
        length: 3,
        fuseSize: 15,
        fuseType: 'ato',
      }),
      makeEdge('e-neg', 'load', 'b1', 'minus', 'minus', { crossSection: 2.5, length: 3 }),
    ];

    const report = verifyPlan({
      nodes,
      edges,
      options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
    });

    expect(
      report.events.some((e) => e.ruleId === 'AMP-004-breaking-capacity' && e.kind === 'UNVERIFIABLE')
    ).toBe(true);
    expect(
      report.events.some(
        (e) =>
          e.ruleId === 'VDR-001-voltage-drop-edge' && e.entity.id === 'e-load' && e.kind === 'UNVERIFIABLE'
      )
    ).toBe(true);
    expect(
      report.events.some(
        (e) => e.ruleId === 'VDR-002-voltage-drop-path' && e.entity.id === 'load' && e.kind === 'UNVERIFIABLE'
      )
    ).toBe(true);
  });

  it('48-V-zu-12-V-Abwärtswandler mit outputVoltageV: 12 berechnet korrekte Ströme und meldet AMP-001, VDR-001 und VDR-002', () => {
    const nodes: Node[] = [
      makeNode('house', 'battery', {
        label: '48V Hausbatterie',
        role: 'house',
        nominalVoltage: 51.2,
        capacity: 100,
        chemistry: 'LiFePO4',
      }),
      makeNode('dcdc', 'dcdcCharger', {
        label: 'Orion 48/12-30',
        amps: 30,
        efficiency: 90,
        outputVoltageV: 12,
      }),
      makeNode('load', 'consumer', {
        label: '12V 240W Verbraucher',
        watts: 240,
        hours: 2,
      }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('in_p', 'house', 'dcdc', 'plus', 'dc_in_plus', {
        crossSection: 6,
        length: 1.5,
        fuseSize: 20,
        fuseBreakingCapacity: 20_000,
        fuseMaxVoltageV: 160,
        fuseOffset: 0.1,
      }),
      makeEdge('in_m', 'house', 'dcdc', 'minus', 'dc_in_minus', {
        crossSection: 6,
        length: 1.5,
      }),
      makeEdge('out_p', 'dcdc', 'load', 'dc_out_plus', 'plus', {
        crossSection: 1.5,
        length: 4,
        fuseSize: 10,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      makeEdge('out_m', 'dcdc', 'load', 'dc_out_minus', 'minus', {
        crossSection: 1.5,
        length: 4,
      }),
    ];

    const currents = getCableCurrents(nodes, edges);
    // Ausgangsstrom auf 12-V-Insel (Entladeschluss-Faktor 0,9375 → 240 / 11,25 = 21,33 A; ≥ 20 A)
    expect(currents.byEdgeId.get('out_p')?.operatingCurrent).toBeCloseTo(240 / (12 * 0.9375), 2);
    expect(currents.byEdgeId.get('out_m')?.operatingCurrent).toBeCloseTo(240 / (12 * 0.9375), 2);
    // Eingangsstrom auf 51,2-V-Insel: (30 * 12) / (51,2 * 0,9) = 7,8125 → 7,81 A
    expect(currents.byEdgeId.get('in_p')?.operatingCurrent).toBeCloseTo(7.81, 2);
    expect(currents.byEdgeId.get('in_m')?.operatingCurrent).toBeCloseTo(7.81, 2);

    const report = verifyPlan({
      nodes,
      edges,
      options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
    });

    // Überlastete 1,5-mm²-Leitung mit 10-A-ATO muss AMP-001, VDR-001 und VDR-002 verletzen
    expect(
      report.events.some(
        (e) => e.ruleId === 'AMP-001-ib-in-iz' && e.entity.id === 'out_p' && e.kind === 'VIOLATION'
      )
    ).toBe(true);
    expect(
      report.events.some(
        (e) => e.ruleId === 'VDR-001-voltage-drop-edge' && e.entity.id === 'out_p' && e.kind === 'VIOLATION'
      )
    ).toBe(true);
    expect(
      report.events.some(
        (e) => e.ruleId === 'VDR-002-voltage-drop-path' && e.entity.id === 'load' && e.kind === 'VIOLATION'
      )
    ).toBe(true);
    // Batterielose Wandler-Ausgangsinsel darf keinen Batteriebank-Kurzschlussfehler in AMP-004 erfinden
    expect(
      report.events.some((e) => e.ruleId === 'AMP-004-breaking-capacity' && e.entity.id === 'out_p')
    ).toBe(false);
  });

  it('meldet UNVERIFIABLE in AMP-001, VDR-001 und VDR-002 ohne stilles Durchwinken wenn outputVoltageV fehlt (Regel M)', () => {
    const nodes: Node[] = [
      makeNode('house', 'battery', {
        label: '48V Hausbatterie',
        role: 'house',
        nominalVoltage: 51.2,
        capacity: 100,
        chemistry: 'LiFePO4',
      }),
      makeNode('dcdc', 'dcdcCharger', {
        label: 'Orion 48/12-30 ohne outputVoltageV',
        amps: 30,
        efficiency: 90,
      }),
      makeNode('load', 'consumer', {
        label: '12V 240W Verbraucher',
        watts: 240,
        hours: 2,
      }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('in_p', 'house', 'dcdc', 'plus', 'dc_in_plus', {
        crossSection: 6,
        length: 1.5,
        fuseSize: 20,
        fuseBreakingCapacity: 20_000,
        fuseMaxVoltageV: 160,
        fuseOffset: 0.1,
      }),
      makeEdge('in_m', 'house', 'dcdc', 'minus', 'dc_in_minus', {
        crossSection: 6,
        length: 1.5,
      }),
      makeEdge('out_p', 'dcdc', 'load', 'dc_out_plus', 'plus', {
        crossSection: 1.5,
        length: 4,
        fuseSize: 10,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      makeEdge('out_m', 'dcdc', 'load', 'dc_out_minus', 'minus', {
        crossSection: 1.5,
        length: 4,
      }),
    ];

    const currents = getCableCurrents(nodes, edges);
    expect(currents.byEdgeId.get('out_p')?.operatingCurrent).toBeNull();
    expect(currents.byEdgeId.get('out_m')?.operatingCurrent).toBeNull();
    expect(currents.byEdgeId.get('in_p')?.operatingCurrent).toBeNull();
    expect(currents.byEdgeId.get('in_m')?.operatingCurrent).toBeNull();

    const report = verifyPlan({
      nodes,
      edges,
      options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
    });

    expect(
      report.events.some(
        (e) => e.ruleId === 'AMP-001-ib-in-iz' && e.entity.id === 'out_p' && e.kind === 'UNVERIFIABLE'
      )
    ).toBe(true);
    const vdr1Event = report.events.find(
      (e) => e.ruleId === 'VDR-001-voltage-drop-edge' && e.entity.id === 'out_p' && e.kind === 'UNVERIFIABLE'
    );
    expect(vdr1Event).toBeDefined();
    expect(vdr1Event?.message).toContain('Ausgangsspannung des DC-DC-Wandlers');
    expect(
      report.events.some(
        (e) => e.ruleId === 'VDR-002-voltage-drop-path' && e.entity.id === 'load' && e.kind === 'UNVERIFIABLE'
      )
    ).toBe(true);
  });

  it('meldet UNVERIFIABLE statt COMPLIANT wenn ein 24-V-DC-DC-Ladebooster an eine 12-V-Aufbaubatterie angeschlossen wird', () => {
    const nodes: Node[] = [
      makeNode('starter', 'battery', {
        label: 'Starterbatterie',
        role: 'starter',
        nominalVoltage: 12,
        capacity: 80,
        chemistry: 'AGM',
      }),
      makeNode('dcdc', 'dcdcCharger', {
        label: 'Victron Orion-Tr Smart 12/24-15A',
        amps: 15,
        efficiency: 88,
        outputVoltageV: 24,
      }),
      makeNode('house', 'battery', {
        label: '12V Aufbaubatterie',
        role: 'house',
        nominalVoltage: 12,
        capacity: 100,
        chemistry: 'AGM',
      }),
      makeNode('load', 'consumer', {
        label: '12V Verbraucher',
        watts: 60,
        hours: 2,
      }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('in_p', 'starter', 'dcdc', 'plus', 'plus', {
        crossSection: 25,
        length: 1.5,
        fuseSize: 50,
        fuseType: 'midi',
        i2A: 72,
        fuseBreakingCapacity: 20_000,
        fuseOffset: 0.1,
      }),
      makeEdge('in_m', 'starter', 'dcdc', 'minus', 'minus', {
        crossSection: 25,
        length: 1.5,
      }),
      makeEdge('out_p', 'dcdc', 'house', 'plus', 'plus', {
        crossSection: 10,
        length: 1.5,
        fuseSize: 30,
        fuseType: 'midi',
        i2A: 43,
        fuseBreakingCapacity: 20_000,
        fuseOffset: 1.4,
      }),
      makeEdge('out_m', 'dcdc', 'house', 'minus', 'minus', {
        crossSection: 10,
        length: 1.5,
      }),
      makeEdge('load_p', 'house', 'load', 'plus', 'plus', {
        crossSection: 2.5,
        length: 2,
        fuseSize: 15,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      makeEdge('load_m', 'house', 'load', 'minus', 'minus', {
        crossSection: 2.5,
        length: 2,
      }),
    ];

    const report = verifyPlan({
      nodes,
      edges,
      options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
    });

    expect(report.verdict).toBe('INCOMPLETE');
    expect(report.verdict).not.toBe('COMPLIANT');
    const amp004Event = report.events.find(
      (e) => e.ruleId === 'AMP-004-breaking-capacity' && e.entity.id === 'out_p' && e.kind === 'UNVERIFIABLE'
    );
    expect(amp004Event).toBeDefined();
    expect(amp004Event?.message).toContain('DC-DC-Ausgangsspannung');
    expect(
      report.events.some(
        (e) =>
          e.ruleId === 'VDR-001-voltage-drop-edge' && e.entity.id === 'load_p' && e.kind === 'UNVERIFIABLE'
      )
    ).toBe(true);
    expect(
      report.events.some(
        (e) => e.ruleId === 'VDR-002-voltage-drop-path' && e.entity.id === 'load' && e.kind === 'UNVERIFIABLE'
      )
    ).toBe(true);
  });

  it('verifiziert 12-V-DC-DC-Ladebooster an 12,8-V-LiFePO4-Powerstation ohne falschen Spannungskonflikt', () => {
    const nodes: Node[] = [
      makeNode('starter', 'battery', {
        label: 'Starterbatterie',
        role: 'starter',
        nominalVoltage: 12,
        capacity: 90,
        chemistry: 'AGM',
      }),
      makeNode('dcdc', 'dcdcCharger', {
        label: 'Victron Orion-Tr Smart 12/12-30A',
        amps: 30,
        efficiency: 87,
        outputVoltageV: 12,
      }),
      makeNode('ps', 'powerstation', {
        label: 'LiFePO4 Powerstation',
        capacityWh: 1024,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        maxDcOutAmps: 10,
      }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('in_p', 'starter', 'dcdc', 'plus', 'plus', {
        crossSection: 25,
        length: 1.5,
        fuseSize: 50,
        fuseType: 'midi',
        i2A: 72,
        fuseBreakingCapacity: 20_000,
        fuseOffset: 0.1,
      }),
      makeEdge('in_m', 'starter', 'dcdc', 'minus', 'minus', {
        crossSection: 25,
        length: 1.5,
      }),
      makeEdge('out_p', 'dcdc', 'ps', 'plus', 'dc_in_plus', {
        crossSection: 16,
        length: 1.5,
        fuseSize: 40,
        fuseType: 'midi',
        i2A: 58,
        fuseBreakingCapacity: 20_000,
        fuseOffset: 0.1,
      }),
      makeEdge('out_m', 'dcdc', 'ps', 'minus', 'dc_in_minus', {
        crossSection: 16,
        length: 1.5,
      }),
    ];

    const report = verifyPlan({
      nodes,
      edges,
      options: { profile: 'CAMP_MODEL', context: 'STATIONARY' },
    });

    expect(report.events.filter((e) => e.kind === 'UNVERIFIABLE')).toEqual([]);
    expect(report.verdict).toBe('COMPLIANT');
  });
});
