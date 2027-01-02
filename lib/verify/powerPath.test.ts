import { describe, expect, it } from 'vitest';

import { verificationOptions, type PassContext } from './context';
import { buildConductionGraph } from './graph';
import {
  VOLTAGE_DROP_CRITICAL_PERCENT,
  acLineTargetPorts,
  checkEnergyBalance,
  checkVoltageDropEdge,
  checkVoltageDropPath,
  dcPositiveTargetPorts,
  findAcModePathsToComponent,
  findLowestDropPathToComponent,
  runPass4,
  selectSegmentSourceGroups,
} from './powerPath';
import { buildPortGraph } from './topology';
import { verifyPlan } from './pipeline';
import {
  fixtureEdge,
  fixtureNode,
  healthyDcPlan,
  withEdge,
  withoutEdge,
  type FixturePlan,
} from './planFixtures';
import type { CheckResult } from './types';

function contextOf(plan: FixturePlan): PassContext {
  return {
    nodes: plan.nodes,
    edges: plan.edges,
    graph: buildConductionGraph(plan.nodes, plan.edges),
    options: verificationOptions(),
  };
}

const byRule = (checks: readonly CheckResult[], ruleId: string): CheckResult => {
  const check = checks.find((entry) => entry.ruleId === ruleId);
  if (!check) throw new Error(`Regel ${ruleId} nicht gelaufen`);
  return check;
};

const withLoad = (plan: FixturePlan, data: Record<string, unknown>): FixturePlan => ({
  nodes: plan.nodes.map((node) =>
    node.id === 'load1' ? fixtureNode('load1', 'consumer', { label: 'Kühlbox', ...data }) : node
  ),
  edges: [...plan.edges],
});

describe('lib/verify/powerPath — Pass 4 auf dem gesunden Plan', () => {
  it('prüft alle drei Regeln und meldet keine Befunde', () => {
    const checks = runPass4(contextOf(healthyDcPlan()));
    expect(checks.map((check) => check.ruleId)).toEqual([
      'VDR-001-voltage-drop-edge',
      'VDR-002-voltage-drop-path',
      'PWR-001-energy-balance',
    ]);
    for (const check of checks) {
      expect(check.status, check.ruleId).toBe('PASS');
      expect(check.events, check.ruleId).toEqual([]);
    }
    expect(byRule(checks, 'VDR-001-voltage-drop-edge').evaluatedEntities).toBe(1);
    expect(byRule(checks, 'VDR-002-voltage-drop-path').evaluatedEntities).toBe(1);
    expect(byRule(checks, 'PWR-001-energy-balance').evaluatedEntities).toBe(1);
  });
});

describe('lib/verify/powerPath — VDR-001 (ΔU je Leitung)', () => {
  it('meldet FAIL mit Prozentwert, Volt-Wert und Budget', () => {
    const plan = withEdge(
      withEdge(healthyDcPlan(), 'e-fuse-load', { crossSection: 1.5, length: 8 }),
      'e-shunt-load',
      { crossSection: 1.5, length: 8 }
    );
    const check = checkVoltageDropEdge(contextOf(plan));
    expect(check.status).toBe('FAIL');
    const event = check.events[0];
    expect(event?.calculatedValue).toBeCloseTo(14.54, 1);
    expect(event?.allowedLimit).toBe(3);
    expect(event?.unit).toBe('%');
    // 14,5 % liegt über der Alarmgrenze der Planungsansicht ⇒ sicherheitskritisch.
    expect(event?.severity).toBe('CRITICAL_SAFETY');
    expect(event?.message).toContain('ΔU');
    expect(event?.message).toContain('Budget');
    expect(event?.autoFixRemedy.length).toBeGreaterThan(20);
  });

  it('stuft einen Fall weit jenseits der Alarmgrenze als CRITICAL_SAFETY ein', () => {
    const check = checkVoltageDropEdge(
      contextOf(withEdge(healthyDcPlan(), 'e-fuse-load', { crossSection: 1.5, length: 40 }))
    );
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.calculatedValue).toBeGreaterThan(VOLTAGE_DROP_CRITICAL_PERCENT);
    expect(check.events[0]?.severity).toBe('CRITICAL_SAFETY');
  });

  it('bleibt beim Grenzfall 4 mm² / 5 m knapp über dem Budget — und benennt beide Zahlen', () => {
    const plan = withEdge(
      withEdge(healthyDcPlan(), 'e-fuse-load', { crossSection: 4, length: 5 }),
      'e-shunt-load',
      { crossSection: 4, length: 5 }
    );
    const check = checkVoltageDropEdge(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.calculatedValue).toBeCloseTo(3.41, 1);
    expect(check.events[0]?.allowedLimit).toBe(3);
    expect(check.events[0]?.severity).toBe('CODE_VIOLATION'); // Budget verletzt, unter der Alarmgrenze
  });

  it('meldet UNPROVABLE statt eines geratenen ΔU, wenn Angaben fehlen', () => {
    for (const missing of [
      withEdge(healthyDcPlan(), 'e-fuse-load', { crossSection: undefined }),
      withEdge(healthyDcPlan(), 'e-fuse-load', { length: undefined }),
    ]) {
      const check = checkVoltageDropEdge(contextOf(missing));
      expect(check.status).toBe('UNPROVABLE');
      expect(check.events.some((event) => event.kind === 'UNVERIFIABLE')).toBe(true);
    }
  });
});

describe('lib/verify/powerPath — VDR-002 (kumulierter Pfad)', () => {
  it('summiert alle Segmente des günstigsten Versorgungspfades', () => {
    // Die geänderte Leitung liegt nicht am Anfang: 1,5 mm² über 8 m auf dem
    // letzten Segment (Hin- und Rückleiter), davor die 16-mm²-Leitungen. Der
    // Vollkreis-Pfadwert muss HÖHER liegen als der Einzelwert und zählt alle 4 Leitungen.
    const plan = withEdge(
      withEdge(healthyDcPlan(), 'e-fuse-load', { crossSection: 1.5, length: 8 }),
      'e-shunt-load',
      { crossSection: 1.5, length: 8 }
    );
    const check = checkVoltageDropPath(contextOf(plan));
    expect(check.status).toBe('FAIL');
    const event = check.events[0];
    expect(event?.calculatedValue).toBeCloseTo(14.67, 1);
    expect(event?.calculatedValue).toBeGreaterThan(14.54);
    expect(event?.message).toContain('4 Leitung(en)');
    expect(event?.allowedLimit).toBe(3);
  });

  it('ist auf einem Plan ohne Verbraucher nicht anwendbar', () => {
    const plan = healthyDcPlan();
    const check = checkVoltageDropPath(
      contextOf({
        nodes: plan.nodes.filter((node) => node.id !== 'load1'),
        edges: plan.edges.filter((edge) => edge.id !== 'e-fuse-load' && edge.id !== 'e-shunt-load'),
      })
    );
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(0);
  });

  it('überbrückt eine unterdimensionierte Batteriezuleitung nicht über einen Wechselrichter an der Sammelschiene', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('bus1', 'busbar', { label: 'Plus-Sammelschiene', polarity: 'plus' }),
        fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1500 }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-bat-bus', 'bat1', 'plus', 'bus1', 'plus', {
          crossSection: 1.5,
          length: 8,
          fuseSize: 30,
          fuseType: 'ato',
        }),
        fixtureEdge('e-bus-inv', 'bus1', 'plus', 'inv1', 'plus', {
          crossSection: 35,
          length: 0.5,
          fuseSize: 150,
          fuseType: 'mega',
        }),
        fixtureEdge('e-bus-load', 'bus1', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 0.5,
          fuseSize: 20,
          fuseType: 'ato',
        }),
        fixtureEdge('e-load-ret', 'load1', 'minus', 'bat1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-inv-ret', 'inv1', 'minus', 'bat1', 'minus', { crossSection: 35, length: 0.5 }),
      ],
    };

    const check = checkVoltageDropPath(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(check.evaluatedEntities).toBe(2);
    const loadEvent = check.events.find((event) => event.entity.id === 'load1');
    const inverterEvent = check.events.find((event) => event.entity.id === 'inv1');
    expect(loadEvent?.calculatedValue).toBeGreaterThan(10);
    expect(loadEvent?.message).toContain('3 Leitung(en)');
    expect(inverterEvent?.calculatedValue).toBeGreaterThan(10);
    expect(inverterEvent?.message).toContain('3 Leitung(en)');
    expect(inverterEvent?.message).toContain('Wandler');
  });

  it('überbrückt eine unterdimensionierte Batteriezuleitung weder über Ausgang noch Eingang eines Ladeboosters', () => {
    const makeBoosterPlan = (boosterDirection: 'output-to-bus' | 'bus-to-input'): FixturePlan => ({
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('bus1', 'busbar', { label: 'Plus-Sammelschiene', polarity: 'plus' }),
        fixtureNode('dcdc1', 'dcdcCharger', { label: 'Ladebooster', maxCurrent: 30 }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-bat-bus', 'bat1', 'plus', 'bus1', 'plus', {
          crossSection: 1.5,
          length: 8,
          fuseSize: 30,
          fuseType: 'ato',
        }),
        boosterDirection === 'output-to-bus'
          ? fixtureEdge('e-dcdc-bus', 'dcdc1', 'plus', 'bus1', 'plus', {
              crossSection: 16,
              length: 0.5,
              fuseSize: 40,
              fuseType: 'midi',
            })
          : fixtureEdge('e-bus-dcdc', 'bus1', 'plus', 'dcdc1', 'plus', {
              crossSection: 16,
              length: 0.5,
              fuseSize: 40,
              fuseType: 'midi',
            }),
        fixtureEdge('e-bus-load', 'bus1', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 0.5,
          fuseSize: 20,
          fuseType: 'ato',
        }),
        fixtureEdge('e-load-ret', 'load1', 'minus', 'bat1', 'minus', { crossSection: 16, length: 0.5 }),
        ...(boosterDirection === 'bus-to-input'
          ? [fixtureEdge('e-dcdc-ret', 'dcdc1', 'minus', 'bat1', 'minus', { crossSection: 16, length: 0.5 })]
          : []),
      ],
    });

    for (const direction of ['output-to-bus', 'bus-to-input'] as const) {
      const check = checkVoltageDropPath(contextOf(makeBoosterPlan(direction)));
      expect(check.status, direction).toBe('FAIL');
      expect(check.evaluatedEntities, direction).toBe(direction === 'bus-to-input' ? 2 : 1);
      const loadEvent = check.events.find((event) => event.entity.id === 'load1');
      expect(loadEvent?.calculatedValue, direction).toBeGreaterThan(8);
      expect(loadEvent?.message, direction).toContain('3 Leitung(en)');
    }
  });

  it('meldet UNPROVABLE bei fehlenden Maßen der Batteriezuleitung trotz Wandler an derselben Sammelschiene', () => {
    const makeIncompleteFeederPlan = (converter: 'inverter' | 'dcdcCharger'): FixturePlan => ({
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('bus1', 'busbar', { label: 'Plus-Sammelschiene', polarity: 'plus' }),
        converter === 'inverter'
          ? fixtureNode('conv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1500 })
          : fixtureNode('conv1', 'dcdcCharger', { label: 'Ladebooster', maxCurrent: 30 }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-bat-bus', 'bat1', 'plus', 'bus1', 'plus', {
          crossSection: undefined,
          length: undefined,
          fuseSize: 30,
          fuseType: 'ato',
        }),
        converter === 'inverter'
          ? fixtureEdge('e-bus-conv', 'bus1', 'plus', 'conv1', 'plus', {
              crossSection: 35,
              length: 0.5,
              fuseSize: 150,
              fuseType: 'mega',
            })
          : fixtureEdge('e-conv-bus', 'conv1', 'plus', 'bus1', 'plus', {
              crossSection: 16,
              length: 0.5,
              fuseSize: 40,
              fuseType: 'midi',
            }),
        fixtureEdge('e-bus-load', 'bus1', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 0.5,
          fuseSize: 20,
          fuseType: 'ato',
        }),
        fixtureEdge('e-load-ret', 'load1', 'minus', 'bat1', 'minus', { crossSection: 16, length: 0.5 }),
      ],
    });

    for (const converter of ['inverter', 'dcdcCharger'] as const) {
      const check = checkVoltageDropPath(contextOf(makeIncompleteFeederPlan(converter)));
      expect(check.status, converter).toBe('UNPROVABLE');
      expect(check.evaluatedEntities, converter).toBe(0);
      expect(check.events[0]?.kind, converter).toBe('UNVERIFIABLE');
    }
  });

  it('berechnet ΔU in einem reinen Wandler-DC-Segment weiterhin vom Wandlerausgang', () => {
    const mpptOnlyPlan = (crossSection: number, length: number): FixturePlan => ({
      nodes: [
        fixtureNode('pv1', 'solar', { label: 'Solarmodul', watts: 200 }),
        fixtureNode('mppt1', 'mpptController', { label: 'MPPT-Regler' }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 100, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-pv-mppt', 'pv1', 'plus', 'mppt1', 'plus', { crossSection: 6, length: 4 }),
        fixtureEdge('e-mppt-load', 'mppt1', 'plus', 'load1', 'plus', {
          crossSection,
          length,
          fuseSize: 15,
          fuseType: 'ato',
        }),
        fixtureEdge('e-load-ret', 'load1', 'minus', 'mppt1', 'minus', { crossSection, length }),
      ],
    });

    const mpptPass = checkVoltageDropPath(contextOf(mpptOnlyPlan(10, 1)));
    expect(mpptPass.status).toBe('PASS');
    expect(mpptPass.evaluatedEntities).toBe(2);

    const mpptFail = checkVoltageDropPath(contextOf(mpptOnlyPlan(1.5, 8)));
    expect(mpptFail.status).toBe('FAIL');
    expect(mpptFail.evaluatedEntities).toBe(2);
    expect(mpptFail.events[0]?.calculatedValue).toBeGreaterThan(10);
    expect(mpptFail.events[0]?.message).toContain('2 Leitung(en)');

    const dcdcOnlyPlan: FixturePlan = {
      nodes: [
        fixtureNode('starter1', 'battery', {
          label: 'Starterbatterie',
          role: 'starter',
          capacity: 90,
          chemistry: 'AGM',
          nominalVoltage: 12.6,
        }),
        fixtureNode('dcdc1', 'dcdcCharger', { label: 'Ladebooster', maxCurrent: 30, outputVoltageV: 12 }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 100, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-starter-dcdc', 'starter1', 'plus', 'dcdc1', 'plus', {
          crossSection: 16,
          length: 2,
          fuseSize: 40,
          fuseType: 'midi',
        }),
        fixtureEdge('e-starter-dcdc-ret', 'dcdc1', 'minus', 'starter1', 'minus', {
          crossSection: 16,
          length: 2,
        }),
        fixtureEdge('e-dcdc-load', 'dcdc1', 'plus', 'load1', 'plus', {
          crossSection: 1.5,
          length: 8,
          fuseSize: 15,
          fuseType: 'ato',
        }),
        fixtureEdge('e-load-ret', 'load1', 'minus', 'dcdc1', 'minus', { crossSection: 1.5, length: 8 }),
      ],
    };

    const dcdcFail = checkVoltageDropPath(contextOf(dcdcOnlyPlan));
    expect(dcdcFail.status).toBe('FAIL');
    expect(dcdcFail.evaluatedEntities).toBe(2);
    expect(dcdcFail.events[0]?.calculatedValue).toBeGreaterThan(10);
    expect(dcdcFail.events[0]?.message).toContain('2 Leitung(en)');
  });

  it('nutzt einen Wechselrichter ohne Batterie niemals als DC-Quelle (UNPROVABLE)', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bus1', 'busbar', { label: 'Plus-Sammelschiene', polarity: 'plus' }),
        fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1500 }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 100, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-bus-inv', 'bus1', 'plus', 'inv1', 'plus', { crossSection: 35, length: 0.5 }),
        fixtureEdge('e-bus-load', 'bus1', 'plus', 'load1', 'plus', { crossSection: 16, length: 0.5 }),
      ],
    };

    const check = checkVoltageDropPath(contextOf(plan));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.evaluatedEntities).toBe(0);
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
  });
});

describe('lib/verify/powerPath — Wandler-Eingangsleitungen (VDR-001 & VDR-002)', () => {
  it('meldet FAIL für eine unterdimensionierte 12-V-Batterie-zu-Wechselrichter-Zuleitung (15 m, 70 mm², 1000 W WR)', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
        }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter 1000 W',
          continuousPower: 1000,
          efficiency: 85,
        }),
      ],
      edges: [
        fixtureEdge('e-bat-inv', 'bat1', 'plus', 'inv1', 'plus', {
          crossSection: 70,
          length: 15,
          fuseSize: 125,
          fuseType: 'mega',
        }),
        fixtureEdge('e-inv-ret', 'inv1', 'minus', 'bat1', 'minus', {
          crossSection: 70,
          length: 15,
        }),
      ],
    };

    const coldContext: PassContext = {
      ...contextOf(plan),
      options: verificationOptions({ profile: 'CAMP_MODEL', voltageDropTemperatureC: 20 }),
    };

    const edgeCheck = checkVoltageDropEdge(coldContext);
    expect(edgeCheck.status).toBe('FAIL');
    expect(edgeCheck.evaluatedEntities).toBe(1);
    expect(edgeCheck.events).toHaveLength(1);
    expect(edgeCheck.events[0]?.entity).toEqual({ kind: 'edge', id: 'e-bat-inv' });
    expect(edgeCheck.events[0]?.calculatedValue).toBeCloseTo(6.54, 1);
    expect(edgeCheck.events[0]?.allowedLimit).toBe(3);
    expect(edgeCheck.events[0]?.severity).toBe('CRITICAL_SAFETY');

    const pathCheck = checkVoltageDropPath(coldContext);
    expect(pathCheck.status).toBe('FAIL');
    expect(pathCheck.evaluatedEntities).toBe(1);
    expect(pathCheck.events).toHaveLength(1);
    expect(pathCheck.events[0]?.entity).toEqual({ kind: 'node', id: 'inv1' });
    expect(pathCheck.events[0]?.calculatedValue).toBeCloseTo(6.54, 1);
    expect(pathCheck.events[0]?.allowedLimit).toBe(3);
    expect(pathCheck.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(pathCheck.events[0]?.message).toContain('Wandler Wechselrichter 1000 W');

    // Auch unter Standard-Leitertemperatur (70 °C, ΔU ≈ 7,82 %) greifen VDR-001 und VDR-002.
    const hotEdgeCheck = checkVoltageDropEdge(contextOf(plan));
    expect(hotEdgeCheck.status).toBe('FAIL');
    expect(hotEdgeCheck.events[0]?.calculatedValue).toBeCloseTo(7.82, 1);
    expect(checkVoltageDropPath(contextOf(plan)).status).toBe('FAIL');
  });

  it('prüft die DC-Eingangsleitung eines Ladeboosters in VDR-001 und VDR-002', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('starter1', 'battery', {
          label: 'Starterbatterie',
          role: 'starter',
          capacity: 90,
          chemistry: 'AGM',
          nominalVoltage: 12,
        }),
        fixtureNode('dcdc1', 'dcdcCharger', { label: 'Ladebooster 30 A', amps: 30 }),
      ],
      edges: [
        fixtureEdge('e-starter-dcdc', 'starter1', 'plus', 'dcdc1', 'plus', {
          crossSection: 4,
          length: 6,
          fuseSize: 40,
          fuseType: 'midi',
        }),
        fixtureEdge('e-dcdc-ret', 'dcdc1', 'minus', 'starter1', 'minus', {
          crossSection: 4,
          length: 6,
        }),
      ],
    };

    const edgeCheck = checkVoltageDropEdge(contextOf(plan));
    expect(edgeCheck.status).toBe('FAIL');
    expect(edgeCheck.evaluatedEntities).toBe(1);
    expect(edgeCheck.events[0]?.entity).toEqual({ kind: 'edge', id: 'e-starter-dcdc' });
    expect(edgeCheck.events[0]?.allowedLimit).toBe(3);

    const pathCheck = checkVoltageDropPath(contextOf(plan));
    expect(pathCheck.status).toBe('FAIL');
    expect(pathCheck.evaluatedEntities).toBe(1);
    expect(pathCheck.events[0]?.entity).toEqual({ kind: 'node', id: 'dcdc1' });
    expect(pathCheck.events[0]?.message).toContain('Wandler Ladebooster 30 A');
  });

  it('prüft die Solar-Eingangsleitung eines MPPT-Reglers in VDR-001 und VDR-002', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('pv1', 'solar', { label: 'Solarmodul 400 W', watts: 400, vmp: 20 }),
        fixtureNode('mppt1', 'mpptController', { label: 'MPPT-Regler' }),
      ],
      edges: [
        fixtureEdge('e-pv-mppt', 'pv1', 'plus', 'mppt1', 'plus', {
          edgeDomain: 'Solar',
          crossSection: 1.5,
          length: 8,
        }),
      ],
    };

    const edgeCheck = checkVoltageDropEdge(contextOf(plan));
    expect(edgeCheck.status).toBe('FAIL');
    expect(edgeCheck.evaluatedEntities).toBe(1);
    expect(edgeCheck.events[0]?.entity).toEqual({ kind: 'edge', id: 'e-pv-mppt' });
    expect(edgeCheck.events[0]?.allowedLimit).toBe(3);

    const pathCheck = checkVoltageDropPath(contextOf(plan));
    expect(pathCheck.status).toBe('FAIL');
    expect(pathCheck.evaluatedEntities).toBe(1);
    expect(pathCheck.events[0]?.entity).toEqual({ kind: 'node', id: 'mppt1' });
    expect(pathCheck.events[0]?.message).toContain('Wandler MPPT-Regler');
  });

  it('überspringt einen rein ausgangsseitig angeschlossenen Wandler ohne UNVERIFIABLE', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('dcdc1', 'dcdcCharger', { label: 'Ladebooster', maxCurrent: 30 }),
        fixtureNode('bus1', 'busbar', { label: 'Plus-Sammelschiene', polarity: 'plus' }),
      ],
      edges: [
        fixtureEdge('e-dcdc-bus', 'dcdc1', 'plus', 'bus1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 40,
          fuseType: 'midi',
        }),
      ],
    };

    const edgeCheck = checkVoltageDropEdge(contextOf(plan));
    expect(edgeCheck.status).toBe('PASS');
    expect(edgeCheck.evaluatedEntities).toBe(0);
    expect(edgeCheck.events).toEqual([]);

    const pathCheck = checkVoltageDropPath(contextOf(plan));
    expect(pathCheck.status).toBe('PASS');
    expect(pathCheck.evaluatedEntities).toBe(0);
    expect(pathCheck.events).toEqual([]);
  });

  it('prüft AC-Eingangs-Wandler in VDR-002 gegen das 2-%-AC-Budget und meldet fehlende Daten an DC-Wandlereingängen als UNVERIFIABLE', () => {
    const acChargerPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('chg1', 'acBatteryCharger', { label: 'AC-Ladegerät', amps: 20, efficiency: 90 }),
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
      ],
      edges: [
        fixtureEdge('e-shore-chg', 'shore1', 'plus', 'chg1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 5,
        }),
        fixtureEdge('e-chg-bat', 'chg1', 'plus', 'bat1', 'plus', {
          crossSection: 10,
          length: 1,
          fuseSize: 30,
          fuseType: 'midi',
        }),
      ],
    };

    const acPathPass = checkVoltageDropPath(contextOf(acChargerPlan));
    expect(acPathPass.status).toBe('PASS');
    expect(acPathPass.evaluatedEntities).toBe(1);
    expect(acPathPass.events).toEqual([]);

    const acChargerFailPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('chg1', 'acBatteryCharger', { label: 'AC-Ladegerät', amps: 100, efficiency: 90 }),
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
      ],
      edges: [
        fixtureEdge('e-shore-chg', 'shore1', 'plus', 'chg1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 45,
        }),
        fixtureEdge('e-chg-bat', 'chg1', 'plus', 'bat1', 'plus', {
          crossSection: 35,
          length: 1,
          fuseSize: 125,
          fuseType: 'mega',
        }),
      ],
    };

    const acPathFail = checkVoltageDropPath(contextOf(acChargerFailPlan));
    expect(acPathFail.status).toBe('FAIL');
    expect(acPathFail.evaluatedEntities).toBe(1);
    expect(acPathFail.events[0]?.entity).toEqual({ kind: 'node', id: 'chg1' });
    expect(acPathFail.events[0]?.allowedLimit).toBe(2);

    const missingDataInverterPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
        }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 1000,
          efficiency: 85,
        }),
      ],
      edges: [
        fixtureEdge('e-bat-inv', 'bat1', 'plus', 'inv1', 'plus', {
          crossSection: undefined,
          length: 5,
          fuseSize: 125,
          fuseType: 'mega',
        }),
      ],
    };

    const edgeCheck = checkVoltageDropEdge(contextOf(missingDataInverterPlan));
    expect(edgeCheck.status).toBe('UNPROVABLE');
    expect(edgeCheck.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(edgeCheck.events[0]?.autoFixRemedy).toContain('Wandlers');

    const pathCheck = checkVoltageDropPath(contextOf(missingDataInverterPlan));
    expect(pathCheck.status).toBe('UNPROVABLE');
    expect(pathCheck.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(pathCheck.events[0]?.message).toContain('Wandler Wechselrichter');
  });
});

describe('lib/verify/powerPath — 230-V-AC-Zuleitungen und kumulierte AC-Pfade (VDR-001 & VDR-002)', () => {
  it('meldet FAIL in VDR-001 und VDR-002 bei 5,68 % AC-Zuleitungs-Spannungsfall in einen Netzvorrangschalter', () => {
    // 3680 W / 230 V = 16 A; 35 m 1,5 mm² bei 20 °C (ρ = 0,0175):
    // ΔU = 2 · 35 · 16 · 0,0175 / 1,5 = 13,067 V → 5,681 % (> 2 % AC-Budget)
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('ats1', 'transferSwitch', { label: 'Netzvorrangschalter', interlocked: true }),
        fixtureNode('acLoad', 'consumer230v', { label: 'Steckdose 16 A', watts: 3680 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 35,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', residualType: 'A', characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'acLoad', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
      ],
    };

    const ctx: PassContext = {
      nodes: plan.nodes,
      edges: plan.edges,
      graph: buildConductionGraph(plan.nodes, plan.edges),
      options: verificationOptions({ voltageDropTemperatureC: 20 }),
    };

    const vdr1 = checkVoltageDropEdge(ctx);
    expect(vdr1.status).toBe('FAIL');
    expect(vdr1.evaluatedEntities).toBe(2);
    const feederEvent = vdr1.events.find((e) => e.entity.id === 'e-shore-ats');
    expect(feederEvent).toBeDefined();
    expect(feederEvent?.allowedLimit).toBe(2);
    expect(feederEvent?.calculatedValue).toBeCloseTo(5.68, 1);

    const vdr2 = checkVoltageDropPath(ctx);
    expect(vdr2.status).toBe('FAIL');
    expect(vdr2.evaluatedEntities).toBe(1);
    expect(vdr2.events[0]?.entity).toEqual({ kind: 'node', id: 'acLoad' });
    expect(vdr2.events[0]?.allowedLimit).toBe(2);
    expect(vdr2.events[0]?.calculatedValue).toBeGreaterThan(5.68);
    expect(vdr2.events[0]?.counterexample).toEqual(['Landstrom', 'Netzvorrangschalter', 'Steckdose 16 A']);
  });

  it('erkennt kumulierten 3,04-%-AC-Pfad über Netzvorrangschalter in VDR-002, auch wenn jede Einzelleitung ≤ 2 % bleibt', () => {
    // 3680 W / 230 V = 16 A bei 20 °C (ρ = 0,0175):
    // 16 m 2,5 mm² → 1,558 % (≤ 2 %), 15,2 m 2,5 mm² → 1,480 % (≤ 2 %) → Summe ≈ 3,04 % (> 2 %)
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('ats1', 'transferSwitch', { label: 'Netzvorrangschalter', interlocked: true }),
        fixtureNode('acLoad', 'consumer230v', { label: 'Heizlüfter', watts: 3680 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 16,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', residualType: 'A', characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'acLoad', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 15.2,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
      ],
    };

    const ctx: PassContext = {
      nodes: plan.nodes,
      edges: plan.edges,
      graph: buildConductionGraph(plan.nodes, plan.edges),
      options: verificationOptions({ voltageDropTemperatureC: 20 }),
    };

    const vdr1 = checkVoltageDropEdge(ctx);
    expect(vdr1.status).toBe('PASS');
    expect(vdr1.evaluatedEntities).toBe(2);

    const vdr2 = checkVoltageDropPath(ctx);
    expect(vdr2.status).toBe('FAIL');
    expect(vdr2.evaluatedEntities).toBe(1);
    expect(vdr2.events[0]?.entity).toEqual({ kind: 'node', id: 'acLoad' });
    expect(vdr2.events[0]?.allowedLimit).toBe(2);
    expect(vdr2.events[0]?.calculatedValue).toBeCloseTo(3.04, 2);

    const portGraph = buildPortGraph(ctx.graph);
    const acPath = findLowestDropPathToComponent(ctx, portGraph, 'acLoad', 'AC_LV');
    expect(acPath?.steps.map((s) => s.cable.edgeId)).toEqual(['e-shore-ats', 'e-ats-load']);
  });

  it('prüft wechselrichtergespeiste AC-Pfade über VDR-002 gegen das 2-%-Budget', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter 2000 W',
          continuousPower: 2000,
          efficiency: 90,
        }),
        fixtureNode('ats1', 'transferSwitch', { label: 'Umschalter', interlocked: true }),
        fixtureNode('acLoad', 'consumer230v', { label: 'Kaffeemaschine', watts: 2000 }),
      ],
      edges: [
        fixtureEdge('e-bat-inv', 'bat1', 'plus', 'inv1', 'plus', {
          crossSection: 70,
          length: 1,
          fuseSize: 200,
          fuseType: 'mega',
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 18,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', residualType: 'A', characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'acLoad', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 18,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
      ],
    };

    const ctx = contextOf(plan);
    const vdr2 = checkVoltageDropPath(ctx);
    expect(vdr2.status).toBe('FAIL');
    const acEvent = vdr2.events.find((e) => e.entity.id === 'acLoad');
    expect(acEvent).toBeDefined();
    expect(acEvent?.allowedLimit).toBe(2);
    expect(acEvent?.counterexample).toEqual(['Wechselrichter 2000 W', 'Umschalter', 'Kaffeemaschine']);
  });

  it('bevorzugt Landstrom als primäre AC-Quelle am verriegelten Umschalter gegenüber einem kürzeren Wechselrichter-Zweig', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 2000,
          efficiency: 90,
        }),
        fixtureNode('ats1', 'transferSwitch', { label: 'Umschalter', interlocked: true }),
        fixtureNode('acLoad', 'consumer230v', { label: 'Steckdose', watts: 3680 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 35,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', residualType: 'A', characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 4,
          length: 1,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'acLoad', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
      ],
    };

    const vdr2 = checkVoltageDropPath(contextOf(plan));
    expect(vdr2.status).toBe('FAIL');
    const acEvent = vdr2.events.find((e) => e.entity.id === 'acLoad');
    expect(acEvent).toBeDefined();
    expect(acEvent?.allowedLimit).toBe(2);
    expect(acEvent?.counterexample?.[0]).toBe('Landstrom');
  });

  it('erkennt überbudgetierten Wechselrichter-AC-Pfad am verriegelten Umschalter trotz kurzem Landstrom-Zweig', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 3000,
          efficiency: 90,
        }),
        fixtureNode('ats1', 'transferSwitch', { label: 'Umschalter', interlocked: true }),
        fixtureNode('acLoad', 'consumer230v', { label: 'Steckdose', watts: 2300 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 4,
          length: 1,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', residualType: 'A', characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 12,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'acLoad', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 8,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
      ],
    };

    const ctx = contextOf(plan);
    const portGraph = buildPortGraph(ctx.graph);
    const modePaths = findAcModePathsToComponent(ctx, portGraph, 'acLoad');
    expect(modePaths.map((m) => m.mode)).toEqual(['shore', 'inverter']);
    expect(modePaths[0]?.path?.totalPercent).toBeLessThan(2);
    expect(modePaths[1]?.path?.totalPercent).toBeGreaterThan(2);
    expect(findAcModePathsToComponent(ctx, portGraph, 'unknown-node')).toEqual([]);

    const vdr2 = checkVoltageDropPath(ctx);
    expect(vdr2.status).toBe('FAIL');
    const acEvents = vdr2.events.filter((e) => e.entity.id === 'acLoad');
    expect(acEvents).toHaveLength(1);
    expect(acEvents[0]?.kind).toBe('VIOLATION');
    expect(acEvents[0]?.allowedLimit).toBe(2);
    expect(acEvents[0]?.counterexample).toEqual(['Wechselrichter', 'Umschalter', 'Steckdose']);
  });

  it('meldet UNVERIFIABLE für unvollständige Wechselrichter-Zuleitung am Umschalter trotz kurzem Landstrom-Zweig', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 3000,
          efficiency: 90,
        }),
        fixtureNode('ats1', 'transferSwitch', { label: 'Umschalter', interlocked: true }),
        fixtureNode('acLoad', 'consumer230v', { label: 'Steckdose', watts: 2300 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 4,
          length: 1,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', residualType: 'A', characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: undefined,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'acLoad', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
      ],
    };

    const vdr2 = checkVoltageDropPath(contextOf(plan));
    expect(vdr2.status).toBe('UNPROVABLE');
    const acEvents = vdr2.events.filter((e) => e.entity.id === 'acLoad');
    expect(acEvents).toHaveLength(1);
    expect(acEvents[0]?.kind).toBe('UNVERIFIABLE');
    expect(acEvents[0]?.counterexample).toEqual(['Wechselrichter', 'Steckdose']);
  });

  it('meldet deterministisch beide Betriebsarten am Umschalter, wenn Landstrom und Wechselrichter fehlschlagen oder gemischt FAIL/UNVERIFIABLE sind', () => {
    const bothFailPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 3680,
          efficiency: 90,
        }),
        fixtureNode('ats1', 'transferSwitch', { label: 'Umschalter', interlocked: true }),
        fixtureNode('acLoad', 'consumer230v', { label: 'Steckdose', watts: 3680 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 30,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', residualType: 'A', characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 25,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'acLoad', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
      ],
    };

    const bothFail = checkVoltageDropPath(contextOf(bothFailPlan));
    expect(bothFail.status).toBe('FAIL');
    const bothEvents = bothFail.events.filter((e) => e.entity.id === 'acLoad');
    expect(bothEvents).toHaveLength(2);
    expect(bothEvents.map((e) => e.kind)).toEqual(['VIOLATION', 'VIOLATION']);
    expect(bothEvents.map((e) => e.counterexample?.[0])).toEqual(['Landstrom', 'Wechselrichter']);

    const mixedPlan: FixturePlan = {
      ...bothFailPlan,
      edges: bothFailPlan.edges.map((edge) =>
        edge.id === 'e-inv-ats' ? { ...edge, data: { ...edge.data, length: undefined } } : edge
      ),
    };
    const mixed = checkVoltageDropPath(contextOf(mixedPlan));
    expect(mixed.status).toBe('FAIL');
    const mixedEvents = mixed.events.filter((e) => e.entity.id === 'acLoad');
    expect(mixedEvents).toHaveLength(2);
    expect(mixedEvents.map((e) => ({ kind: e.kind, source: e.counterexample?.[0] }))).toEqual([
      { kind: 'VIOLATION', source: 'Landstrom' },
      { kind: 'UNVERIFIABLE', source: 'Wechselrichter' },
    ]);
  });

  it('wertet bei einem Umschalter mit nur einem belegten AC-Eingang nur die verbundene Betriebsart aus', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('ats1', 'transferSwitch', { label: 'Umschalter', interlocked: true }),
        fixtureNode('acLoad', 'consumer230v', { label: 'Steckdose', watts: 2300 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 5,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', residualType: 'A', characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'acLoad', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
      ],
    };

    const ctx = contextOf(plan);
    const portGraph = buildPortGraph(ctx.graph);
    const modePaths = findAcModePathsToComponent(ctx, portGraph, 'acLoad');
    expect(modePaths.map((m) => m.mode)).toEqual(['shore']);

    const vdr2 = checkVoltageDropPath(ctx);
    expect(vdr2.status).toBe('PASS');
    expect(vdr2.events).toEqual([]);
  });

  it('verhindert transitive Überbrückung am verriegelten Umschalter über zwei aufeinanderfolgende series-Kanten', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 2000,
          efficiency: 90,
        }),
        fixtureNode('ats1', 'transferSwitch', { label: 'Umschalter', interlocked: true }),
        fixtureNode('shoreLoad', 'consumer230v', { label: 'Landstrom-Boiler', watts: 1500 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', residualType: 'A', characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-shore-load', 'shore1', 'plus', 'shoreLoad', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: undefined,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
      ],
    };

    const ctx = contextOf(plan);
    const portGraph = buildPortGraph(ctx.graph);
    const shoreLoadPort = acLineTargetPorts(ctx.graph.components.get('shoreLoad')!)[0]!;
    const groups = selectSegmentSourceGroups(ctx, portGraph, shoreLoadPort.key);
    expect(groups.primarySources.size).toBe(1);
    expect(groups.converterSources.size).toBe(0);

    const vdr2 = checkVoltageDropPath(ctx);
    expect(vdr2.status).toBe('PASS');
    expect(vdr2.events).toEqual([]);
  });

  it('meldet UNVERIFIABLE in VDR-001 und VDR-002 bei fehlenden AC-Zuleitungsmaßen', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('ats1', 'transferSwitch', { label: 'Umschalter', interlocked: true }),
        fixtureNode('acLoad', 'consumer230v', { label: 'Steckdose', watts: 2300 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: undefined,
          length: 20,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', residualType: 'A', characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'acLoad', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
      ],
    };

    const vdr1 = checkVoltageDropEdge(contextOf(plan));
    expect(vdr1.status).toBe('UNPROVABLE');
    const feederUnverifiable = vdr1.events.find((e) => e.entity.id === 'e-shore-ats');
    expect(feederUnverifiable?.kind).toBe('UNVERIFIABLE');
    expect(feederUnverifiable?.autoFixRemedy).toContain('AC-Stromkreises');

    const vdr2 = checkVoltageDropPath(contextOf(plan));
    expect(vdr2.status).toBe('UNPROVABLE');
    expect(vdr2.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(vdr2.events[0]?.entity).toEqual({ kind: 'node', id: 'acLoad' });
  });

  it('prüft einen Kombi-Wechselrichter getrennt auf DC_ELV- (3 %) und AC_LV-Eingang (2 %) ohne Domänenvermischung', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('inv1', 'inverter', {
          label: 'MultiPlus 2000',
          continuousPower: 2000,
          efficiency: 90,
          hasAcCharger: true,
          chargerAmps: 80,
          chargerEfficiency: 90,
        }),
        fixtureNode('acLoad', 'consumer230v', { label: 'Steckdose', watts: 2300 }),
      ],
      edges: [
        fixtureEdge('e-bat-inv', 'bat1', 'plus', 'inv1', 'plus', {
          crossSection: 70,
          length: 1,
          fuseSize: 200,
          fuseType: 'mega',
        }),
        fixtureEdge('e-inv-bat-ret', 'inv1', 'minus', 'bat1', 'minus', {
          crossSection: 70,
          length: 1,
        }),
        fixtureEdge('e-shore-inv', 'shore1', 'plus', 'inv1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 40,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', residualType: 'A', characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-inv-load', 'inv1', 'plus', 'acLoad', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
      ],
    };

    const ctx = contextOf(plan);
    const inv = ctx.graph.components.get('inv1')!;
    expect(dcPositiveTargetPorts(inv).map((p) => p.handleId)).toEqual(['plus']);
    expect(acLineTargetPorts(inv).map((p) => p.handleId)).toEqual(['ac_in']);

    const portGraph = buildPortGraph(ctx.graph);
    expect(
      findLowestDropPathToComponent(ctx, portGraph, 'inv1', 'DC_ELV')?.steps.map((s) => s.cable.edgeId)
    ).toEqual(['e-bat-inv', 'e-inv-bat-ret']);
    expect(
      findLowestDropPathToComponent(ctx, portGraph, 'inv1', 'AC_LV')?.steps.map((s) => s.cable.edgeId)
    ).toEqual(['e-shore-inv']);
    expect(findAcModePathsToComponent(ctx, portGraph, 'inv1').map((m) => m.mode)).toEqual(['shore']);
    expect(findAcModePathsToComponent(ctx, portGraph, 'acLoad').map((m) => m.mode)).toEqual(['inverter']);
    expect(findAcModePathsToComponent(ctx, portGraph, 'bat1')).toEqual([]);

    const vdr2 = checkVoltageDropPath(ctx);
    expect(vdr2.status).toBe('FAIL');
    const invAcEvent = vdr2.events.find((e) => e.entity.id === 'inv1');
    expect(invAcEvent).toBeDefined();
    expect(invAcEvent?.allowedLimit).toBe(2);
    expect(invAcEvent?.counterexample).toEqual(['Landstrom', 'MultiPlus 2000']);
  });
});

describe('lib/verify/powerPath — PWR-001 (Energiebilanz)', () => {
  it('meldet UNPROVABLE, wenn die Batteriekapazität fehlt (kein stiller Freispruch)', () => {
    const plan = healthyDcPlan();
    const check = checkEnergyBalance(
      contextOf({
        nodes: plan.nodes.map((node) =>
          node.id === 'bat1'
            ? fixtureNode('bat1', 'battery', { label: 'Aufbaubatterie', role: 'house' })
            : node
        ),
        edges: plan.edges,
      })
    );
    expect(check.status).toBe('UNPROVABLE');
    expect(check.evaluatedEntities).toBe(0);
    expect(check.events[0]?.message).toContain('Kapazität');
  });

  it('meldet UNPROVABLE, wenn einem Verbraucher Leistung oder Dauer fehlt', () => {
    const withoutHours = checkEnergyBalance(contextOf(withLoad(healthyDcPlan(), { watts: 100 })));
    expect(withoutHours.status).toBe('UNPROVABLE');
    expect(withoutHours.evaluatedEntities).toBe(1);
    expect(withoutHours.events[0]?.message).toContain('Nutzungsdauer');

    const withoutWatts = checkEnergyBalance(contextOf(withLoad(healthyDcPlan(), { hours: 4 })));
    expect(withoutWatts.status).toBe('UNPROVABLE');

    // 0 W ist für die Bilanz »nicht angegeben«, nicht »kein Bedarf«: die
    // Engine rät keine Null.
    const zeroWatts = checkEnergyBalance(contextOf(withLoad(healthyDcPlan(), { watts: 0, hours: 4 })));
    expect(zeroWatts.status).toBe('UNPROVABLE');
  });

  it('meldet auch das vollständige Fehlen beider Werte (Regression: stiller Skip)', () => {
    const bothMissing = checkEnergyBalance(contextOf(withLoad(healthyDcPlan(), {})));
    expect(bothMissing.status).toBe('UNPROVABLE');
    expect(bothMissing.events[0]?.message).toContain('Leistung UND Nutzungsdauer');
  });

  it('rechnet 230-V-Lasten mit Wechselrichter-Wirkungsgrad gegen die Batterie', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: '45Ah LiFePO4',
          role: 'house',
          capacity: 45,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          internalResistance: 15,
        }),
        fixtureNode('ac1', 'consumer230v', { label: '230-V-Last', watts: 500, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-ac', 'bat1', 'plus', 'ac1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    const check = checkEnergyBalance(contextOf(plan));
    expect(check.status).toBe('FAIL');
    // 500 Wh / 0,85 / 12,8 V = 45,96 Ah; nutzbar sind 45 Ah × 0,9 = 40,5 Ah.
    // Ohne η wären es 39,06 Ah — die Batterie hätte fälschlich bestanden.
    expect(check.events[0]?.calculatedValue).toBeCloseTo(500 / 0.85 / 12.8, 2);
  });

  it('rechnet die nutzbare Kapazität mit Peukert gegen den Tagesbedarf', () => {
    const check = checkEnergyBalance(contextOf(healthyDcPlan()));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(1);
    expect(check.events).toEqual([]);
  });

  it('bleibt ohne Last nicht anwendbar', () => {
    const plan = healthyDcPlan();
    const check = checkEnergyBalance(
      contextOf({ nodes: plan.nodes.filter((node) => node.id !== 'load1'), edges: plan.edges })
    );
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(1); // die Batterie wird weiter bewertet
  });

  it('meldet FAIL, wenn der Tagesbedarf die nutzbare Kapazität übersteigt', () => {
    const plan = healthyDcPlan();
    const check = checkEnergyBalance(
      contextOf(withLoad({ nodes: plan.nodes, edges: plan.edges }, { watts: 1500, hours: 24 }))
    );
    expect(check.status).toBe('FAIL');
    const event = check.events[0];
    expect(event?.severity).toBe('EFFICIENCY_WARNING');
    expect(event?.calculatedValue).toBeGreaterThan(Number(event?.allowedLimit));
  });
});

describe('lib/verify/powerPath — Datenlücken und Randfälle', () => {
  it('meldet einen fehlenden Betriebsstrom als Datenlücke (nicht als 0 A)', () => {
    const check = checkVoltageDropEdge(contextOf(withLoad(healthyDcPlan(), { hours: 4 })));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.message).toContain('Betriebsstrom fehlt');
  });

  it('meldet einen Verbraucher ohne vollständigen Pfad als UNPROVABLE', () => {
    const check = checkVoltageDropPath(contextOf(withoutEdge(healthyDcPlan(), 'e-bat-fuse')));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.evaluatedEntities).toBe(0);
    expect(check.events[0]?.message).toContain('kein vollständig bekannter Versorgungspfad');
  });

  it('bewertet einen Verbraucher ohne Plusanschluss nicht als »unversorgt«', () => {
    // Nur der Minus-Rückweg ist verdrahtet: Für die Pluspfad-Rechnung gibt es
    // keine Zielports — die Regel sagt nichts, statt einen Pfad zu erfinden.
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Batterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 100, hours: 4 }),
      ],
      edges: [fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', { crossSection: 4, length: 2 })],
    };
    const check = checkVoltageDropPath(contextOf(plan));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(0);
    expect(check.events).toEqual([]);
  });

  it('zählt mehrere Verbraucher deterministisch auf (Sortierung nach Knoten-ID)', () => {
    const plan = healthyDcPlan();
    plan.nodes = [...plan.nodes, fixtureNode('a-load', 'consumer', { label: 'Lampe', watts: 20, hours: 2 })];
    plan.edges = [
      ...plan.edges,
      fixtureEdge('e-lamp', 'fuse1', 'plus', 'a-load', 'plus', {
        crossSection: 4,
        length: 1,
        fuseSize: 10,
        fuseType: 'ato',
      }),
      fixtureEdge('e-lamp-ret', 'a-load', 'minus', 'shunt1', 'minus', {
        crossSection: 4,
        length: 1,
      }),
    ];
    const base = runPass4(contextOf(plan));
    const again = runPass4(contextOf(plan));
    expect(JSON.stringify(again)).toBe(JSON.stringify(base));
    expect(byRule(base, 'VDR-002-voltage-drop-path').evaluatedEntities).toBe(2);
    expect(byRule(base, 'PWR-001-energy-balance').status).toBe('PASS');
  });

  it('meldet den kumulierten Pfad auch bei zwei Parallelleitungen (günstigster Weg)', () => {
    const plan = healthyDcPlan();
    plan.edges = [
      ...plan.edges,
      fixtureEdge('e-fuse-load-b', 'fuse1', 'plus', 'load1', 'plus', {
        crossSection: 16,
        length: 2,
        fuseSize: 10,
        fuseType: 'ato',
      }),
    ];
    const check = checkVoltageDropPath(contextOf(plan));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(1);
  });

  it('K3: wirft keinen RangeError, wenn rohe Knotendaten negative Leistung enthalten', () => {
    const plan = healthyDcPlan();
    plan.nodes = plan.nodes.map((node) =>
      node.id === 'load1' ? { ...node, data: { ...node.data, watts: -5 } } : node
    );
    expect(() => runPass4(contextOf(plan))).not.toThrow();
  });

  it('meldet kritischen kumulierten Spannungsfall (> 10 %) mit vollständigem voltageDropTrace über mehrere Hops', () => {
    const longMultiHop: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'LiFePO4',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('bus1', 'busbar', { label: 'Verteiler', polarity: 'plus' }),
        fixtureNode('load1', 'consumer', { label: 'Heizung', watts: 240, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-1', 'bat1', 'plus', 'bus1', 'plus', {
          crossSection: 1.5,
          length: 5,
          fuseSize: 25,
          fuseType: 'ato',
        }),
        fixtureEdge('e-2', 'bus1', 'plus', 'load1', 'plus', {
          crossSection: 1.5,
          length: 5,
          fuseSize: 25,
          fuseType: 'ato',
        }),
        fixtureEdge('e-ret', 'load1', 'minus', 'bat1', 'minus', { crossSection: 1.5, length: 10 }),
      ],
    };
    const check = checkVoltageDropPath(contextOf(longMultiHop));
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.details?.voltageDropTrace).toBeDefined();
    expect(check.events[0]?.details?.voltageDropTrace?.lengthM).toBeCloseTo(20, 6);
    expect(check.events[0]?.details?.voltageDropTrace?.crossSectionMm2).toBe(1.5);
  });

  it('meldet UNPROVABLE für VDR-002, wenn eine Zwischenleitung keinen Querschnitt oder keine Länge hat', () => {
    const missingEdgeData = withEdge(healthyDcPlan(), 'e-fuse-load', { length: undefined });
    const check = checkVoltageDropPath(contextOf(missingEdgeData));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
  });

  it('PWR-001: berücksichtigt den Wirkungsgrad des speisenden Wechselrichters (92 % statt starr 85 %)', () => {
    // 100 Ah LiFePO4 → ~90 Ah nutzbar (≈ 1152 Wh @ 12,8 V).
    // 1000 Wh AC-Last: bei 85 % = 1176,5 Wh (> 1152 Wh → FAIL), bei 92 % = 1087,0 Wh (< 1152 Wh → PASS).
    const makeAcPlan = (efficiency: number): FixturePlan => ({
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbau',
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 1500,
          efficiency,
        }),
        fixtureNode('ac1', 'consumer230v', {
          label: 'Kaffeemaschine',
          watts: 1000,
          hours: 1,
        }),
      ],
      edges: [
        fixtureEdge('e-ac', 'inv1', 'plus', 'ac1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    });

    const res85 = checkEnergyBalance(contextOf(makeAcPlan(85)));
    const res92 = checkEnergyBalance(contextOf(makeAcPlan(92)));
    expect(res85.status).toBe('FAIL');
    expect(res92.status).toBe('PASS');
  });

  it('PWR-001: 4S 48 V 100 Ah LiFePO4 Bank scheitert bei 12.000 Wh Tagesbedarf statt Falsch-PASS (400 Ah)', () => {
    const makeBat = (id: string) =>
      fixtureNode(id, 'battery', {
        label: `Block ${id}`,
        role: 'house',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'bank-48v',
        bankTopology: 'series',
      });
    const plan: FixturePlan = {
      nodes: [
        makeBat('b1'),
        makeBat('b2'),
        makeBat('b3'),
        makeBat('b4'),
        fixtureNode('starter', 'battery', {
          label: 'Starterbatterie',
          role: 'starter',
          capacity: 100,
          chemistry: 'AGM',
          nominalVoltage: 12,
        }),
        fixtureNode('load1', 'consumer', { label: 'Dauerlast', watts: 500, hours: 24 }),
      ],
      edges: [],
    };

    const check = checkEnergyBalance(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(check.events).toHaveLength(1);
    // 12.000 Wh / 51,2 V = 234,375 Ah Bedarf vs. 100 Ah Bank (~86,9 Ah nutzbar)
    expect(check.events[0]?.calculatedValue).toBeCloseTo(12000 / 51.2, 2);
    expect(Number(check.events[0]?.allowedLimit)).toBeLessThan(90);
    expect(check.events[0]?.message).toContain('100 Ah');
  });

  it('PWR-001: 2S2P 24 V 100 Ah LiFePO4 Bank scheitert bei 6.000 Wh Tagesbedarf und teilt Peukert auf 2 Stränge', () => {
    const sp = {
      role: 'house',
      capacity: 100,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      bankId: 'bank-2s2p',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    };
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('b1', 'battery', { label: 'B1', ...sp }),
        fixtureNode('b2', 'battery', { label: 'B2', ...sp }),
        fixtureNode('b3', 'battery', { label: 'B3', ...sp }),
        fixtureNode('b4', 'battery', { label: 'B4', ...sp }),
        fixtureNode('load1', 'consumer', { label: 'Dauerlast', watts: 250, hours: 24 }),
      ],
      edges: [],
    };

    const check = checkEnergyBalance(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(check.events).toHaveLength(1);
    // 6.000 Wh / 25,6 V = 234,375 Ah; 2S2P = 200 Ah, I = 9,77 A / 2 Stränge = 4,88 A ≤ C20 (5 A) → 180 Ah nutzbar
    expect(check.events[0]?.calculatedValue).toBeCloseTo(6000 / 25.6, 2);
    expect(check.events[0]?.allowedLimit).toBeCloseTo(180, 2);
    expect(check.events[0]?.message).toContain('200 Ah');
  });

  it('PWR-001: 2S 24 V 100 Ah Bank und 4S 48 V 100 Ah AGM Bank rechnen mit vollem Strangstrom im Peukert-Modell', () => {
    const plan2s: FixturePlan = {
      nodes: [
        fixtureNode('b1', 'battery', {
          label: 'B1',
          role: 'house',
          capacity: 100,
          chemistry: 'AGM',
          nominalVoltage: 12,
          bankId: 'bank-2s',
          bankTopology: 'series',
        }),
        fixtureNode('b2', 'battery', {
          label: 'B2',
          role: 'house',
          capacity: 100,
          chemistry: 'AGM',
          nominalVoltage: 12,
          bankId: 'bank-2s',
          bankTopology: 'series',
        }),
        fixtureNode('load1', 'consumer', { label: 'Last', watts: 240, hours: 24 }), // 240 Ah @ 24 V → 10 A
      ],
      edges: [],
    };
    const check2s = checkEnergyBalance(contextOf(plan2s));
    expect(check2s.status).toBe('FAIL');
    // 100 * 0.5 * (5/10)^0.12 ≈ 46.008 Ah
    expect(check2s.events[0]?.allowedLimit).toBeCloseTo(50 * Math.pow(0.5, 0.12), 2);

    const agm4s = {
      role: 'house',
      capacity: 100,
      chemistry: 'AGM',
      nominalVoltage: 12,
      bankId: 'bank-4s-agm',
      bankTopology: 'series',
    };
    const plan4sAgm: FixturePlan = {
      nodes: [
        fixtureNode('b1', 'battery', { label: 'B1', ...agm4s }),
        fixtureNode('b2', 'battery', { label: 'B2', ...agm4s }),
        fixtureNode('b3', 'battery', { label: 'B3', ...agm4s }),
        fixtureNode('b4', 'battery', { label: 'B4', ...agm4s }),
        fixtureNode('load1', 'consumer', { label: 'Last 20 A', watts: 960, hours: 24 }), // 480 Ah @ 48 V → 20 A
      ],
      edges: [],
    };
    const check4sAgm = checkEnergyBalance(contextOf(plan4sAgm));
    expect(check4sAgm.status).toBe('FAIL');
    // 100 * 0.5 * (5/20)^0.12 ≈ 42.337 Ah
    expect(check4sAgm.events[0]?.allowedLimit).toBeCloseTo(50 * Math.pow(5 / 20, 0.12), 2);
  });

  it('PWR-001: bleibt UNVERIFIABLE, wenn Aufbaubatterie keine gültige positive Kapazität hat', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('b1', 'battery', {
          label: 'Aufbau ohne Ah',
          role: 'house',
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('load1', 'consumer', { label: 'Last', watts: 60, hours: 4 }),
      ],
      edges: [],
    };
    const check = checkEnergyBalance(contextOf(plan));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(check.events[0]?.message).toContain('keine Aufbaubatterie mit Kapazität');
  });

  it('VDR-002 & PWR-001: Powerstation dient als DC-Segmentursprung (dc_out_plus) und Energiespeicher (capacityWh + chemistry)', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('ps1', 'powerstation', {
          label: 'EcoFlow DELTA 2 Max',
          capacityWh: 2048,
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          maxDcOutAmps: 30,
        }),
        fixtureNode('fusebox1', 'busbar', { label: '12 V Verteiler', rating: 30 }),
        fixtureNode('fridge', 'consumer', { label: 'Kühlbox', watts: 45, hours: 10 }),
      ],
      edges: [
        fixtureEdge('e-ps-bus-p', 'ps1', 'dc_out_plus', 'fusebox1', 'plus', {
          crossSection: 10,
          length: 1,
          fuseSize: 30,
          fuseType: 'ato',
        }),
        fixtureEdge('e-ps-bus-m', 'ps1', 'dc_out_minus', 'fusebox1', 'minus', {
          crossSection: 10,
          length: 1,
        }),
        fixtureEdge('e-bus-fridge-p', 'fusebox1', 'plus', 'fridge', 'plus', {
          crossSection: 2.5,
          length: 2.5,
          fuseSize: 10,
          fuseType: 'ato',
        }),
        fixtureEdge('e-bus-fridge-m', 'fusebox1', 'minus', 'fridge', 'minus', {
          crossSection: 2.5,
          length: 2.5,
        }),
      ],
    };

    const ctx = contextOf(plan);
    const vdr002 = checkVoltageDropPath(ctx);
    expect(vdr002.status).toBe('PASS');
    expect(vdr002.events).toEqual([]);
    expect(vdr002.evaluatedEntities).toBe(1);

    const pwr001 = checkEnergyBalance(ctx);
    expect(pwr001.status).toBe('PASS');
    expect(pwr001.events).toEqual([]);
    expect(pwr001.evaluatedEntities).toBe(1);
  });

  it('PWR-001: meldet UNVERIFIABLE bei fehlender Powerstation-Kapazität oder fehlender Chemie (Regel M)', () => {
    const missingCap: FixturePlan = {
      nodes: [
        fixtureNode('ps1', 'powerstation', {
          label: 'Powerstation ohne Wh',
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
        }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 45, hours: 10 }),
      ],
      edges: [],
    };
    const capCheck = checkEnergyBalance(contextOf(missingCap));
    expect(capCheck.status).toBe('UNPROVABLE');
    expect(capCheck.events.some((e) => e.kind === 'UNVERIFIABLE' && e.message.includes('capacityWh'))).toBe(
      true
    );

    const missingChem: FixturePlan = {
      nodes: [
        fixtureNode('ps1', 'powerstation', {
          label: 'Powerstation ohne Chemie',
          capacityWh: 2048,
          nominalVoltage: 12,
        }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 45, hours: 10 }),
      ],
      edges: [],
    };
    const chemCheck = checkEnergyBalance(contextOf(missingChem));
    expect(chemCheck.status).toBe('UNPROVABLE');
    expect(chemCheck.events.some((e) => e.kind === 'UNVERIFIABLE' && e.message.includes('chemistry'))).toBe(
      true
    );
  });

  it('PWR-001: schließt rein landstromgespeiste 230-V-Lasten aus der Batteriebilanz aus (Reproduktionsplan)', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbau',
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('led1', 'consumer', { label: 'LED', watts: 12.8, hours: 2 }),
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('heater230', 'consumer230v', { label: 'Heizlüfter', watts: 2000, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-shore-heater', 'shore1', 'plus', 'heater230', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 3,
        }),
      ],
    };

    const check = checkEnergyBalance(contextOf(plan));
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
  });

  it('PWR-001: unterscheidet bei verriegelter ATS und Mischplänen zwischen Landstrom- und WR-gestützten 230-V-Lasten', () => {
    const baseNodes = [
      fixtureNode('bat1', 'battery', {
        label: 'Aufbau',
        role: 'house',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
      fixtureNode('inv1', 'inverter', { label: 'WR', continuousPower: 2500, efficiency: 90 }),
      fixtureNode('ats1', 'transferSwitch', { label: 'ATS', interlocked: true, transferSwitchAmps: 16 }),
      fixtureNode('heater230', 'consumer230v', { label: 'Heizlüfter', watts: 2000, hours: 2 }),
    ];

    // ATS mit Landstrom + WR → 2000 W * 2 h / 0,9 / 12,8 V = 347,2 Ah > ~90 Ah → FAIL
    const atsWithInv = checkEnergyBalance(
      contextOf({
        nodes: baseNodes,
        edges: [
          fixtureEdge('e1', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 2,
          }),
          fixtureEdge('e2', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 2,
          }),
          fixtureEdge('e3', 'ats1', 'ac_out', 'heater230', 'plus', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 2,
          }),
        ],
      })
    );
    expect(atsWithInv.status).toBe('FAIL');

    // ATS nur mit Landstrom → ausgeschlossen → PASS
    const atsShoreOnly = checkEnergyBalance(
      contextOf({
        nodes: baseNodes,
        edges: [
          fixtureEdge('e1', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 2,
          }),
          fixtureEdge('e3', 'ats1', 'ac_out', 'heater230', 'plus', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 2,
          }),
        ],
      })
    );
    expect(atsShoreOnly.status).toBe('PASS');

    // Mischplan: Landstrom-Heizer ausgeschlossen, WR-Kaffeemaschine (1000 W * 1 h / 0,9 = 86,8 Ah < ~90 Ah) passt noch
    const mixedPlan = checkEnergyBalance(
      contextOf({
        nodes: [
          baseNodes[0]!,
          baseNodes[1]!,
          baseNodes[2]!,
          fixtureNode('heater-shore', 'consumer230v', {
            label: 'Heizlüfter',
            watts: 2000,
            hours: 2,
            acSourceId: 'shore1',
          }),
          fixtureNode('coffee', 'consumer230v', { label: 'Kaffeemaschine', watts: 900, hours: 1 }),
        ],
        edges: [
          fixtureEdge('e-inv-coffee', 'inv1', 'plus', 'coffee', 'plus', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 2,
          }),
        ],
      })
    );
    expect(mixedPlan.status).toBe('PASS');
  });

  it('PWR-001: meldet UNVERIFIABLE und prüft konservativ gegen eine Einzelbatterie bei zwei undeklarierten Aufbaubatterien', () => {
    // Zwei undeklarierte 100-Ah-12,8-V-Batterien → konservativ 100 Ah (~90 Ah ≈ 1152 Wh nutzbar).
    // Tagesbedarf 1500 Wh würde bei naiver 200-Ah-Addition bestehen, muss aber konservativ FAIL + UNVERIFIABLE liefern.
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie 1',
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('bat2', 'battery', {
          label: 'Aufbaubatterie 2',
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 150, hours: 10 }), // 1500 Wh
      ],
      edges: [],
    };
    const check = checkEnergyBalance(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(
      check.events.some(
        (e) => e.kind === 'UNVERIFIABLE' && e.message.includes('Verschaltung mehrerer Aufbaubatterien')
      )
    ).toBe(true);
    expect(check.events.some((e) => e.kind === 'VIOLATION')).toBe(true);
  });

  it('PWR-001: meldet UNVERIFIABLE und prüft gegen das Wh-Budget bei gemischten Bankspannungen (12,8 V + 25,6 V)', () => {
    // 12,8 V 100 Ah (1280 Wh) + 25,6 V 100 Ah (2560 Wh) = 3840 Wh nominal, ~3456 Wh nutzbar.
    // 3000 Wh Tagesbedarf liegt unter 3456 Wh → kein VIOLATION, aber UNVERIFIABLE-Hinweis wegen gemischter Spannungen.
    const withinBudget: FixturePlan = {
      nodes: [
        fixtureNode('bat12', 'battery', {
          label: 'Bank 12V',
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'bank-12v',
          bankTopology: 'single',
        }),
        fixtureNode('bat24', 'battery', {
          label: 'Bank 24V',
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 25.6,
          bankId: 'bank-24v',
          bankTopology: 'single',
        }),
        fixtureNode('load1', 'consumer', { label: 'Last', watts: 300, hours: 10 }), // 3000 Wh
      ],
      edges: [],
    };
    const okCheck = checkEnergyBalance(contextOf(withinBudget));
    expect(okCheck.status).toBe('UNPROVABLE');
    expect(
      okCheck.events.some(
        (e) => e.kind === 'UNVERIFIABLE' && e.message.includes('unterschiedliche Nennspannungen')
      )
    ).toBe(true);
    expect(okCheck.events.some((e) => e.kind === 'VIOLATION')).toBe(false);

    // 4000 Wh Tagesbedarf übersteigt 3456 Wh → FAIL mit Wh-Einheit + UNVERIFIABLE-Hinweis.
    const overBudget: FixturePlan = {
      nodes: [
        ...withinBudget.nodes.slice(0, 2),
        fixtureNode('load1', 'consumer', { label: 'Große Last', watts: 400, hours: 10 }), // 4000 Wh
      ],
      edges: [],
    };
    const failCheck = checkEnergyBalance(contextOf(overBudget));
    expect(failCheck.status).toBe('FAIL');
    expect(
      failCheck.events.some(
        (e) => e.kind === 'UNVERIFIABLE' && e.message.includes('unterschiedliche Nennspannungen')
      )
    ).toBe(true);
    expect(failCheck.events.some((e) => e.kind === 'VIOLATION' && e.unit === 'Wh')).toBe(true);
  });
});

describe('lib/verify/powerPath — exportierte Pfad-Helfer', () => {
  it('dcPositiveTargetPorts filtert bei Wandlern ausschließlich DC-Eingangsports (role: target)', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('starter1', 'battery', {
          label: 'Starterbatterie',
          role: 'starter',
          capacity: 90,
          chemistry: 'AGM',
          nominalVoltage: 12,
        }),
        fixtureNode('dcdc1', 'dcdcCharger', { label: 'Ladebooster 30 A', amps: 30 }),
        fixtureNode('house1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
      ],
      edges: [
        fixtureEdge('e-in', 'starter1', 'plus', 'dcdc1', 'plus', {
          crossSection: 16,
          length: 3,
          fuseSize: 40,
          fuseType: 'midi',
        }),
        fixtureEdge('e-out', 'dcdc1', 'plus', 'house1', 'plus', {
          crossSection: 25,
          length: 1,
          fuseSize: 40,
          fuseType: 'midi',
        }),
        fixtureEdge('e-in-ret', 'dcdc1', 'minus', 'starter1', 'minus', {
          crossSection: 16,
          length: 3,
        }),
      ],
    };

    const ctx = contextOf(plan);
    const converter = ctx.graph.components.get('dcdc1');
    expect(converter).toBeDefined();
    const targetPorts = dcPositiveTargetPorts(converter!);
    expect(targetPorts.length).toBeGreaterThan(0);
    expect(targetPorts.every((port) => port.role === 'target' && port.polarity === 'positive')).toBe(true);

    const portGraph = buildPortGraph(ctx.graph);
    const path = findLowestDropPathToComponent(ctx, portGraph, 'dcdc1');
    expect(path).not.toBeNull();
    expect(path?.steps.map((step) => step.cable.edgeId)).toEqual(['e-in', 'e-in-ret']);
    expect(findLowestDropPathToComponent(ctx, portGraph, 'unknown-node')).toBeNull();
  });

  it('findLowestDropPathToComponent ignoriert AC-/Minus-Kanten und nutzt kürzeren Parallelpfad (Diamond)', () => {
    const nodes = [
      fixtureNode('bat', 'battery', { label: 'Bat', role: 'house', capacity: 100, nominalVoltage: 12.8 }),
      fixtureNode('busA', 'busbar', { label: 'Bus A', role: 'positive', rating: 200 }),
      fixtureNode('busB', 'busbar', { label: 'Bus B', role: 'positive', rating: 200 }),
      fixtureNode('inv', 'inverter', { label: 'WR', watts: 600, efficiency: 90 }),
      fixtureNode('ac1', 'consumer230v', { label: 'AC Last', watts: 300 }),
      fixtureNode('load', 'consumer', { label: 'DC Last', watts: 120, hours: 1 }),
    ];
    const edges = [
      // Zwei parallele Pfade von bat zu busB (einer kurz/dick, einer lang/dünn -> triggert done.has(current.key))
      fixtureEdge('e-fast', 'bat', 'plus', 'busB', 'plus', { crossSection: 35, length: 0.5, fuseSize: 80 }),
      fixtureEdge('e-slow1', 'bat', 'plus', 'busA', 'plus', { crossSection: 6, length: 3, fuseSize: 30 }),
      fixtureEdge('e-slow2', 'busA', 'plus', 'busB', 'plus', { crossSection: 6, length: 3, fuseSize: 30 }),
      fixtureEdge('e-load-p', 'busB', 'plus', 'load', 'plus', { crossSection: 4, length: 1, fuseSize: 15 }),
      fixtureEdge('e-load-m', 'load', 'minus', 'bat', 'minus', { crossSection: 4, length: 1 }),
      fixtureEdge('e-inv-p', 'busB', 'plus', 'inv', 'plus', { crossSection: 25, length: 1, fuseSize: 80 }),
      fixtureEdge('e-inv-m', 'inv', 'minus', 'bat', 'minus', { crossSection: 25, length: 1 }),
      fixtureEdge('e-ac', 'inv', 'ac_out', 'ac1', 'ac_in', {
        edgeDomain: 'AC_230V',
        crossSection: 2.5,
        length: 2,
        fuseSize: 16,
      }),
    ];
    const ctx = contextOf({ nodes, edges });
    const portGraph = buildPortGraph(ctx.graph);
    const path = findLowestDropPathToComponent(ctx, portGraph, 'load');
    expect(path).not.toBeNull();
    expect(path?.steps.slice(-2).map((s) => s.cable.edgeId)).toEqual(['e-load-p', 'e-load-m']);
    // Inverter als DC-Ziel hat AC-Ausgangskante -> carrier !== dc/solar wird übersprungen
    const invPath = findLowestDropPathToComponent(ctx, portGraph, 'inv');
    expect(invPath).not.toBeNull();
  });

  it('findLowestDropPathToComponent erkennt Powerstation-DC-Ausgang (dc_out_plus) als Konverter-Quelle', () => {
    const nodes = [
      fixtureNode('ps1', 'powerstation', { label: 'Powerstation', capacity: 1024, continuousPower: 1200 }),
      fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 1 }),
    ];
    const edges = [
      fixtureEdge('e-ps-dc', 'ps1', 'dc_out_plus', 'load1', 'plus', {
        edgeDomain: 'DC_12V',
        crossSection: 4,
        length: 1.5,
        fuseSize: 15,
      }),
      fixtureEdge('e-ps-dcm', 'load1', 'minus', 'ps1', 'dc_out_minus', {
        edgeDomain: 'DC_12V',
        crossSection: 4,
        length: 1.5,
      }),
    ];
    const ctx = contextOf({ nodes, edges });
    const portGraph = buildPortGraph(ctx.graph);
    const path = findLowestDropPathToComponent(ctx, portGraph, 'load1');
    expect(path?.steps.map((s) => s.cable.edgeId)).toEqual(['e-ps-dc', 'e-ps-dcm']);
  });

  it('checkEnergyBalance ergänzt Hinweis auf unvollständige Verbraucher bei Überschreitung (Einzel- und Mischspannung)', () => {
    const singlePlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: '100Ah LiFePO4',
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('big', 'consumer', { label: 'Heizung', watts: 1500, hours: 10 }),
        fixtureNode('unk', 'consumer', { label: 'Unbekannt' }),
      ],
      edges: [
        fixtureEdge('e1', 'bat1', 'plus', 'big', 'plus', { crossSection: 16, length: 1, fuseSize: 150 }),
        fixtureEdge('e2', 'bat1', 'plus', 'unk', 'plus', { crossSection: 4, length: 1, fuseSize: 15 }),
      ],
    };
    const singleCheck = checkEnergyBalance(contextOf(singlePlan));
    expect(singleCheck.events.some((e) => e.message.includes('Verbraucher ohne vollständige Angaben'))).toBe(
      true
    );

    const mixedPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat12', 'battery', {
          label: '12V',
          role: 'house',
          capacity: 50,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('bat24', 'battery', {
          label: '24V',
          role: 'house',
          capacity: 50,
          chemistry: 'LiFePO4',
          nominalVoltage: 25.6,
        }),
        fixtureNode('big', 'consumer', { label: 'Heizung', watts: 2000, hours: 10 }),
        fixtureNode('unk', 'consumer', { label: 'Unbekannt' }),
      ],
      edges: [],
    };
    const mixedCheck = checkEnergyBalance(contextOf(mixedPlan));
    expect(mixedCheck.events.some((e) => e.message.includes('Verbraucher ohne vollständige Angaben'))).toBe(
      true
    );
  });

  it('VDR-001 & VDR-002: nutzt deutsche Lastklassen-Namen und Bauteilpaare statt roher Enums oder Edge-IDs', () => {
    const cases = [
      { loadClass: 'charging', expectedLabel: 'Ladekreis' },
      { loadClass: 'sensitive', expectedLabel: 'Sensibel / Mess- & Funktechnik' },
      { loadClass: 'standard', expectedLabel: 'Standard' },
      { loadClass: 'safety', expectedLabel: 'Sicherheitsrelevant' },
    ] as const;

    for (const { loadClass, expectedLabel } of cases) {
      const plan: FixturePlan = {
        nodes: [
          fixtureNode('bat1', 'battery', {
            label: 'Aufbaubatterie',
            role: 'house',
            capacity: 200,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
          }),
          fixtureNode('bus1', 'busbar', { label: 'Plus-Verteiler', role: 'plus', rating: 200 }),
          fixtureNode('load1', 'consumer', {
            label: 'Testverbraucher',
            watts: 180,
            hours: 2,
            loadClass,
          }),
        ],
        edges: [
          fixtureEdge('e-raw-bat-bus', 'bat1', 'plus', 'bus1', 'plus', {
            crossSection: 1.5,
            length: 4,
            fuseSize: 20,
            fuseType: 'ato',
          }),
          fixtureEdge('e-raw-bus-load', 'bus1', 'plus', 'load1', 'plus', {
            crossSection: 1.5,
            length: 4,
            fuseSize: 20,
            fuseType: 'ato',
          }),
          fixtureEdge('e-raw-load-ret', 'load1', 'minus', 'bat1', 'minus', {
            crossSection: 1.5,
            length: 8,
          }),
        ],
      };

      const ctx = contextOf(plan);
      const single = checkVoltageDropEdge(ctx);
      expect(single.status).toBe('FAIL');
      const singleEvent = single.events[0]!;
      expect(singleEvent.message).toContain(`Lastklasse „${expectedLabel}“`);
      expect(singleEvent.message).not.toMatch(/\b(charging|sensitive|standard|safety)\b/);

      const path = checkVoltageDropPath(ctx);
      expect(path.status).toBe('FAIL');
      const pathEvent = path.events[0]!;
      expect(pathEvent.message).toContain(`Lastklasse „${expectedLabel}“`);
      expect(pathEvent.message).not.toMatch(/\b(charging|sensitive|standard|safety)\b/);
      expect(pathEvent.autoFixRemedy).toContain('Aufbaubatterie → Plus-Verteiler');
      expect(pathEvent.autoFixRemedy).toContain('Plus-Verteiler → Testverbraucher');
      expect(pathEvent.autoFixRemedy).not.toContain('e-raw-bat-bus');
      expect(pathEvent.autoFixRemedy).not.toContain('e-raw-bus-load');
    }
  });
});

describe('lib/verify/powerPath — Vollkreis-DC-Rückleiter, Regel M und abgeleitete Längen', () => {
  it('erkennt asymmetrisch dünnen DC-Minus-Rückleiter (1 m × 16 mm² Plus + 8 m × 1,5 mm² Minus bei 10 A / 12 V) als CRITICAL_SAFETY', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 8 }),
      ],
      edges: [
        fixtureEdge('e-plus', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 15,
          fuseType: 'ato',
        }),
        fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', {
          crossSection: 1.5,
          length: 8,
        }),
      ],
    };

    const ctx = contextOf(plan);
    const vdr1 = checkVoltageDropEdge(ctx);
    expect(vdr1.status).toBe('FAIL');
    expect(vdr1.events[0]?.severity).toBe('CRITICAL_SAFETY');
    // ΔU = (1/16 + 8/1,5) × 10 × 0,02093875 / 12,8 × 100 ≈ 8,83 % (> 8 % CRITICAL_SAFETY)
    expect(vdr1.events[0]?.calculatedValue).toBeCloseTo(8.83, 1);

    const vdr2 = checkVoltageDropPath(ctx);
    expect(vdr2.status).toBe('FAIL');
    expect(vdr2.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(vdr2.events[0]?.calculatedValue).toBeCloseTo(8.83, 1);
    expect(vdr2.events[0]?.message).toContain('2 Leitung(en)');
  });

  it('meldet UNVERIFIABLE bei fehlendem DC-Minus-Rückleiter (Regel M)', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-plus', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: 4,
          length: 2,
          fuseSize: 15,
          fuseType: 'ato',
        }),
      ],
    };

    const ctx = contextOf(plan);
    const vdr1 = checkVoltageDropEdge(ctx);
    expect(vdr1.status).toBe('UNPROVABLE');
    expect(vdr1.events[0]?.kind).toBe('UNVERIFIABLE');

    const vdr2 = checkVoltageDropPath(ctx);
    expect(vdr2.status).toBe('UNPROVABLE');
    expect(vdr2.events[0]?.kind).toBe('UNVERIFIABLE');
  });

  it('nutzt routeLengthPxByEdgeId und Knotenpositionen in verifyPlan (lengthIsAssumption: true) und meldet UNVERIFIABLE ohne Geometrie', () => {
    const bat = {
      ...fixtureNode('bat1', 'battery', {
        label: 'Aufbaubatterie',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12,
      }),
      position: { x: 0, y: 0 },
    };
    const loadPlaced = {
      ...fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 4 }),
      position: { x: 800, y: 0 }, // 8 m geometrisch
    };
    const edges = [
      fixtureEdge('e-plus', 'bat1', 'plus', 'load1', 'plus', {
        crossSection: 1.5,
        fuseSize: 15,
        fuseType: 'ato',
      }),
      fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', {
        crossSection: 1.5,
      }),
    ];

    const routedReport = verifyPlan({
      nodes: [bat, loadPlaced],
      edges,
      routeLengthPxByEdgeId: { 'e-plus': 600, 'e-minus': 600 }, // 6 m + 6 m = 12 m
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    const routedVdr = routedReport.events.find(
      (ev) => ev.ruleId === 'VDR-001-voltage-drop-edge' && ev.kind === 'VIOLATION'
    );
    expect(routedVdr).toBeDefined();
    expect(routedVdr!.details?.voltageDropTrace?.lengthM).toBeCloseTo(12, 6);
    expect(routedVdr!.details?.voltageDropTrace?.lengthIsAssumption).toBe(true);

    const geomReport = verifyPlan({
      nodes: [bat, loadPlaced],
      edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    const geomVdr = geomReport.events.find(
      (ev) => ev.ruleId === 'VDR-001-voltage-drop-edge' && ev.kind === 'VIOLATION'
    );
    expect(geomVdr).toBeDefined();
    expect(geomVdr!.details?.voltageDropTrace?.lengthM).toBeCloseTo(16, 6);
    expect(geomVdr!.details?.voltageDropTrace?.lengthIsAssumption).toBe(true);

    const stackedLoad = { ...loadPlaced, position: { x: 0, y: 0 } };
    const noGeomReport = verifyPlan({
      nodes: [bat, stackedLoad],
      edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    expect(
      noGeomReport.events.some(
        (ev) => ev.ruleId === 'VDR-001-voltage-drop-edge' && ev.kind === 'UNVERIFIABLE'
      )
    ).toBe(true);
  });

  it('meldet VDR-001 für 12V/120W/4mm² mit 1,5m-Annahme und 450px-Route, aber nicht bei expliziter Länge', () => {
    const bat = {
      ...fixtureNode('bat1', 'battery', {
        label: 'Aufbaubatterie',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12,
      }),
      position: { x: 0, y: 0 },
    };
    const load = {
      ...fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 8 }),
      position: { x: 450, y: 0 },
    };
    const assumedEdges = [
      fixtureEdge('e-plus', 'bat1', 'plus', 'load1', 'plus', {
        crossSection: 4,
        length: 1.5,
        lengthIsAssumption: true,
        fuseSize: 15,
        fuseType: 'ato',
      }),
      fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', {
        crossSection: 4,
        length: 1.5,
        lengthIsAssumption: true,
      }),
    ];

    const assumedReport = verifyPlan({
      nodes: [bat, load],
      edges: assumedEdges,
      routeLengthPxByEdgeId: { 'e-plus': 450, 'e-minus': 450 },
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    const assumedVdr = assumedReport.events.find(
      (ev) => ev.ruleId === 'VDR-001-voltage-drop-edge' && ev.kind === 'VIOLATION'
    );
    expect(assumedVdr).toBeDefined();
    expect(assumedVdr!.details?.voltageDropTrace?.lengthM).toBeCloseTo(9, 6);
    expect(assumedVdr!.details?.voltageDropTrace?.lengthIsAssumption).toBe(true);

    const explicitEdges = assumedEdges.map((edge) => ({
      ...edge,
      data: { ...edge.data, lengthIsAssumption: false },
    }));
    const explicitReport = verifyPlan({
      nodes: [bat, load],
      edges: explicitEdges,
      routeLengthPxByEdgeId: { 'e-plus': 450, 'e-minus': 450 },
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    expect(
      explicitReport.events.some((ev) => ev.ruleId === 'VDR-001-voltage-drop-edge' && ev.kind === 'VIOLATION')
    ).toBe(false);
  });
});

describe('lib/verify/powerPath — VDR-002 Cache-Parität und Skalierung', () => {
  it('liefert identische Ergebnisse zu findLowestDropPathToComponent auf einem Multi-Last-DC-Plan (mit und ohne context.portGraph)', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('bus1', 'busbar', { label: 'Hauptverteiler', polarity: 'plus', rating: 200 }),
        fixtureNode('loadOk', 'consumer', { label: 'LED-Licht', watts: 24, hours: 4 }),
        fixtureNode('loadFail', 'consumer', { label: 'Heizung', watts: 240, hours: 2 }),
        fixtureNode('loadMissing', 'consumer', { label: 'Unvollständig', watts: 60, hours: 2 }),
        fixtureNode('pv1', 'solar', { label: 'Solarmodul', watts: 200 }),
        fixtureNode('mppt1', 'mpptController', { label: 'MPPT-Regler' }),
        fixtureNode('loadMppt', 'consumer', { label: 'Solar-Last', watts: 100, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-bat-bus', 'bat1', 'plus', 'bus1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 80,
          fuseType: 'midi',
        }),
        fixtureEdge('e-bus-ok', 'bus1', 'plus', 'loadOk', 'plus', {
          crossSection: 4,
          length: 1.5,
          fuseSize: 10,
          fuseType: 'ato',
        }),
        fixtureEdge('e-ok-ret', 'loadOk', 'minus', 'bat1', 'minus', {
          crossSection: 4,
          length: 1.5,
        }),
        fixtureEdge('e-bus-fail', 'bus1', 'plus', 'loadFail', 'plus', {
          crossSection: 1.5,
          length: 7,
          fuseSize: 25,
          fuseType: 'ato',
        }),
        fixtureEdge('e-fail-ret', 'loadFail', 'minus', 'bat1', 'minus', {
          crossSection: 1.5,
          length: 7,
        }),
        fixtureEdge('e-bus-missing', 'bus1', 'plus', 'loadMissing', 'plus', {
          crossSection: 2.5,
          length: undefined,
          fuseSize: 10,
          fuseType: 'ato',
        }),
        fixtureEdge('e-missing-ret', 'loadMissing', 'minus', 'bat1', 'minus', {
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-pv-mppt', 'pv1', 'plus', 'mppt1', 'plus', {
          edgeDomain: 'Solar',
          crossSection: 6,
          length: 3,
        }),
        fixtureEdge('e-mppt-load', 'mppt1', 'plus', 'loadMppt', 'plus', {
          crossSection: 1.5,
          length: 8,
          fuseSize: 15,
          fuseType: 'ato',
        }),
        fixtureEdge('e-mppt-load-ret', 'loadMppt', 'minus', 'mppt1', 'minus', {
          crossSection: 1.5,
          length: 8,
        }),
      ],
    };

    const ctxWithoutPortGraph = contextOf(plan);
    const portGraph = buildPortGraph(ctxWithoutPortGraph.graph);
    const ctxWithPortGraph: PassContext = { ...ctxWithoutPortGraph, portGraph };

    const checkWithout = checkVoltageDropPath(ctxWithoutPortGraph);
    const checkWith = checkVoltageDropPath(ctxWithPortGraph);
    expect(checkWith).toEqual(checkWithout);
    expect(checkWith.status).toBe('FAIL');

    for (const nodeId of ['loadFail', 'loadMppt'] as const) {
      const singlePath = findLowestDropPathToComponent(ctxWithPortGraph, portGraph, nodeId, 'DC_ELV');
      const event = checkWith.events.find((entry) => entry.entity.id === nodeId);
      expect(singlePath).not.toBeNull();
      expect(event?.kind).toBe('VIOLATION');
      expect(event?.calculatedValue).toBeCloseTo(singlePath!.totalPercent, 10);
      expect(event?.message).toContain(`${singlePath!.steps.length} Leitung(en)`);
    }

    expect(findLowestDropPathToComponent(ctxWithPortGraph, portGraph, 'loadMissing', 'DC_ELV')).toBeNull();
    const missingEvent = checkWith.events.find((entry) => entry.entity.id === 'loadMissing');
    expect(missingEvent?.kind).toBe('UNVERIFIABLE');
  });

  it('hält volle Parität zu findAcModePathsToComponent an einem verriegelten AC-Umschalter mit mehreren Lasten', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 3680,
          efficiency: 90,
        }),
        fixtureNode('ats1', 'transferSwitch', { label: 'Umschalter', interlocked: true }),
        fixtureNode('acA', 'consumer230v', { label: 'Steckdose A', watts: 2300 }),
        fixtureNode('acB', 'consumer230v', { label: 'Steckdose B', watts: 1800 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 4,
          length: 1,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', residualType: 'A', characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 20,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-ats-a', 'ats1', 'ac_out', 'acA', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 6,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e-ats-b', 'ats1', 'ac_out', 'acB', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 10,
          fuseSize: 16,
          acProtection: { characteristic: 'B', poles: 2 },
        }),
      ],
    };

    const baseCtx = contextOf(plan);
    const portGraph = buildPortGraph(baseCtx.graph);
    const ctx: PassContext = { ...baseCtx, portGraph };
    const check = checkVoltageDropPath(ctx);

    for (const acNodeId of ['acA', 'acB'] as const) {
      const modePaths = findAcModePathsToComponent(ctx, portGraph, acNodeId);
      expect(modePaths.map((entry) => entry.mode)).toEqual(['shore', 'inverter']);
      const shoreMode = modePaths.find((entry) => entry.mode === 'shore');
      const inverterMode = modePaths.find((entry) => entry.mode === 'inverter');
      expect(shoreMode?.path).not.toBeNull();
      expect(shoreMode?.path?.totalPercent).toBeLessThan(2);
      expect(inverterMode?.path).not.toBeNull();
      const eventsForNode = check.events.filter((entry) => entry.entity.id === acNodeId);
      expect(eventsForNode).toHaveLength(1);
      expect(eventsForNode[0]?.kind).toBe('VIOLATION');
      expect(eventsForNode[0]?.calculatedValue).toBeCloseTo(inverterMode!.path!.totalPercent, 10);
      expect(eventsForNode[0]?.message).toContain('(Wechselrichterbetrieb)');
      expect(eventsForNode[0]?.counterexample?.[0]).toBe('Wechselrichter');
    }
  });

  it('bewahrt deterministisches localeCompare-Tie-Breaking auf einem kostenidentischen Diamond-Graphen', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('bus-a', 'busbar', { label: 'Schiene Alpha', polarity: 'plus', rating: 200 }),
        fixtureNode('bus-b', 'busbar', { label: 'Schiene Beta', polarity: 'plus', rating: 200 }),
        fixtureNode('bus-merge', 'busbar', { label: 'Sammelpunkt', polarity: 'plus', rating: 200 }),
        fixtureNode('load1', 'consumer', { label: 'Verbraucher', watts: 240, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-bat-b', 'bat1', 'plus', 'bus-b', 'plus', {
          crossSection: 1.5,
          length: 4,
          fuseSize: 30,
          fuseType: 'ato',
        }),
        fixtureEdge('e-bat-a', 'bat1', 'plus', 'bus-a', 'plus', {
          crossSection: 1.5,
          length: 4,
          fuseSize: 30,
          fuseType: 'ato',
        }),
        fixtureEdge('e-b-merge', 'bus-b', 'plus', 'bus-merge', 'plus', {
          crossSection: 1.5,
          length: 4,
          fuseSize: 30,
          fuseType: 'ato',
        }),
        fixtureEdge('e-a-merge', 'bus-a', 'plus', 'bus-merge', 'plus', {
          crossSection: 1.5,
          length: 4,
          fuseSize: 30,
          fuseType: 'ato',
        }),
        fixtureEdge('e-merge-load', 'bus-merge', 'plus', 'load1', 'plus', {
          crossSection: 4,
          length: 1,
          fuseSize: 30,
          fuseType: 'ato',
        }),
        fixtureEdge('e-load-ret', 'load1', 'minus', 'bat1', 'minus', {
          crossSection: 16,
          length: 1,
        }),
      ],
    };

    const baseCtx = contextOf(plan);
    const portGraph = buildPortGraph(baseCtx.graph);
    const ctx: PassContext = { ...baseCtx, portGraph };

    const singlePath = findLowestDropPathToComponent(ctx, portGraph, 'load1', 'DC_ELV');
    const check = checkVoltageDropPath(ctx);

    expect(singlePath).not.toBeNull();
    expect(check.status).toBe('FAIL');
    const event = check.events.find((entry) => entry.entity.id === 'load1');
    expect(event).toBeDefined();
    expect(event?.calculatedValue).toBeCloseTo(singlePath!.totalPercent, 10);
    expect(event?.counterexample).toEqual([
      'Aufbaubatterie',
      'Schiene Alpha',
      'Sammelpunkt',
      'Verbraucher',
      'Aufbaubatterie',
    ]);
    expect(singlePath!.steps.map((step) => step.cable.edgeId)).toEqual([
      'e-bat-a',
      'e-a-merge',
      'e-merge-load',
      'e-load-ret',
    ]);
  });

  it('skaliert deterministisch auf einem 105-Knoten-Plan mit voller Parität zu Einzelziel-Abfragen', () => {
    const nodes = [
      fixtureNode('bat1', 'battery', {
        label: 'Aufbaubatterie',
        role: 'house',
        capacity: 400,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      fixtureNode('mainBus', 'busbar', { label: 'Hauptverteiler', polarity: 'plus', rating: 400 }),
      fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
      fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 3000, efficiency: 90 }),
      fixtureNode('ats1', 'transferSwitch', { label: 'Umschalter', interlocked: true }),
    ];
    const edges = [
      fixtureEdge('e-bat-main', 'bat1', 'plus', 'mainBus', 'plus', {
        crossSection: 70,
        length: 0.5,
        fuseSize: 250,
        fuseType: 'mega',
      }),
      fixtureEdge('e-main-inv', 'mainBus', 'plus', 'inv1', 'plus', {
        crossSection: 70,
        length: 0.8,
        fuseSize: 250,
        fuseType: 'mega',
      }),
      fixtureEdge('e-inv-ret', 'inv1', 'minus', 'bat1', 'minus', {
        crossSection: 70,
        length: 0.8,
      }),
      fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
        edgeDomain: 'AC_230V',
        crossSection: 2.5,
        length: 4,
        fuseSize: 16,
        acProtection: { kind: 'rcbo', residualType: 'A', characteristic: 'B', poles: 2 },
      }),
      fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
        edgeDomain: 'AC_230V',
        crossSection: 2.5,
        length: 2,
        fuseSize: 16,
        acProtection: { characteristic: 'B', poles: 2 },
      }),
    ];

    for (let t = 0; t < 3; t += 1) {
      const dcLoads = t === 0 ? 20 : 28;
      for (let b = 0; b < 4; b += 1) {
        const busId = `t${t}-bus${b}`;
        nodes.push(
          fixtureNode(busId, 'busbar', { label: `Verteiler ${t}-${b}`, polarity: 'plus', rating: 100 })
        );
        edges.push(
          fixtureEdge(`e-main-${busId}`, 'mainBus', 'plus', busId, 'plus', {
            crossSection: 25,
            length: 1.2,
            fuseSize: 80,
            fuseType: 'midi',
          })
        );
      }
      for (let i = 0; i < dcLoads; i += 1) {
        const loadId = `t${t}-dc-${String(i).padStart(2, '0')}`;
        const undersized = t === 0 && i < 2;
        nodes.push(
          fixtureNode(loadId, 'consumer', {
            label: `DC Last ${t}-${i}`,
            watts: undersized ? 180 : 24,
            hours: 2,
          })
        );
        edges.push(
          fixtureEdge(`e-${loadId}-p`, `t${t}-bus${i % 4}`, 'plus', loadId, 'plus', {
            crossSection: undersized ? 1.5 : 4,
            length: undersized ? 7 : 1.5,
            fuseSize: 15,
            fuseType: 'ato',
          }),
          fixtureEdge(`e-${loadId}-m`, loadId, 'minus', 'bat1', 'minus', {
            crossSection: undersized ? 1.5 : 4,
            length: undersized ? 7 : 1.5,
          })
        );
      }
      for (let i = 0; i < 4; i += 1) {
        const acId = `t${t}-ac-${i}`;
        nodes.push(fixtureNode(acId, 'consumer230v', { label: `AC Last ${t}-${i}`, watts: 300, hours: 1 }));
        edges.push(
          fixtureEdge(`e-${acId}`, 'ats1', 'ac_out', acId, 'plus', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 2,
            fuseSize: 16,
            acProtection: { characteristic: 'B', poles: 2 },
          })
        );
      }
    }

    expect(nodes).toHaveLength(105);

    const baseCtx = contextOf({ nodes, edges });
    const portGraph = buildPortGraph(baseCtx.graph);
    const ctx: PassContext = { ...baseCtx, portGraph };

    const first = checkVoltageDropPath(ctx);
    const second = checkVoltageDropPath(ctx);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(first.status).toBe('FAIL');
    expect(first.events.map((event) => event.entity.id)).toEqual(['t0-dc-00', 't0-dc-01']);

    for (const sampleDcId of ['t0-dc-00', 't0-dc-01', 't2-dc-27'] as const) {
      const singlePath = findLowestDropPathToComponent(ctx, portGraph, sampleDcId, 'DC_ELV');
      expect(singlePath).not.toBeNull();
      const event = first.events.find((entry) => entry.entity.id === sampleDcId);
      if (event) {
        expect(event.calculatedValue).toBeCloseTo(singlePath!.totalPercent, 10);
      }
    }

    const acSampleModes = findAcModePathsToComponent(ctx, portGraph, 't2-ac-3');
    expect(acSampleModes.map((entry) => entry.mode)).toEqual(['shore', 'inverter']);
    expect(acSampleModes.every((entry) => entry.path !== null && entry.path.totalPercent < 2)).toBe(true);
  });
});
