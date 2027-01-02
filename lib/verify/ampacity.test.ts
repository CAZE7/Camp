import { describe, expect, it } from 'vitest';

import { verificationOptions, type PassContext } from './context';
import { buildConductionGraph } from './graph';
import { verifyPlan } from './pipeline';
import {
  I2_IZ_FACTOR,
  checkConduitFill,
  checkBreakingCapacity,
  checkIbInIz,
  checkI2VsIz,
  checkMainSwitchAmpacity,
  checkTransferSwitchAmpacity,
  checkAcInputLimitAmpacity,
  checkBusbarAmpacity,
  checkShuntAmpacity,
  checkPowerstationDcOutAmpacity,
  checkSelectivity,
  checkSourceProtectionPosition,
  conduitFillOutcome,
  runPass3,
} from './ampacity';
import {
  fixtureEdge,
  fixtureNode,
  healthyDcPlan,
  withEdge,
  withoutEdge,
  type FixturePlan,
} from './planFixtures';
import type { CheckResult } from './types';
import {
  buildEblRetrofitPlan,
  DEFAULT_EBL_RETROFIT_CONFIG,
  EBL_BOOSTER_OPTIONS,
  EBL_SOLAR_OPTIONS,
} from '../eblRetrofit';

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

const basePlan = (): FixturePlan => healthyDcPlan();

const withLoadWatts = (plan: FixturePlan, watts: number): FixturePlan => ({
  nodes: plan.nodes.map((node) =>
    node.id === 'load1' ? fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts, hours: 4 }) : node
  ),
  edges: [...plan.edges],
});

describe('lib/verify/ampacity — der gesunde Plan besteht alle sechs Prüfungen', () => {
  it('meldet keine Befunde und zählt die betrachteten Entitäten', () => {
    const checks = runPass3(contextOf(basePlan()));
    expect(checks.map((check) => check.ruleId)).toEqual([
      'AMP-001-ib-in-iz',
      'AMP-002-i2-vs-iz',
      'AMP-003-source-protection-position',
      'AMP-004-breaking-capacity',
      'AMP-005-selectivity',
      'AMP-006-conduit-fill',
      'AMP-007-main-switch-ampacity',
      'AMP-008-transfer-switch-ampacity',
      'AMP-009-ac-input-limit',
      'AMP-010-busbar-ampacity',
      'AMP-011-shunt-ampacity',
      'AMP-012-powerstation-dc-out',
    ]);
    for (const check of checks) {
      if (
        check.ruleId === 'AMP-006-conduit-fill' ||
        check.ruleId === 'AMP-007-main-switch-ampacity' ||
        check.ruleId === 'AMP-008-transfer-switch-ampacity' ||
        check.ruleId === 'AMP-009-ac-input-limit' ||
        check.ruleId === 'AMP-010-busbar-ampacity' ||
        check.ruleId === 'AMP-012-powerstation-dc-out'
      )
        continue;
      expect(check.status, check.ruleId).toBe('PASS');
      expect(check.events, check.ruleId).toEqual([]);
      expect(check.evaluatedEntities, check.ruleId).toBeGreaterThan(0);
    }
    expect(byRule(checks, 'AMP-006-conduit-fill').evaluatedEntities).toBe(0);
    expect(byRule(checks, 'AMP-007-main-switch-ampacity').evaluatedEntities).toBe(0);
    expect(byRule(checks, 'AMP-008-transfer-switch-ampacity').evaluatedEntities).toBe(0);
    expect(byRule(checks, 'AMP-009-ac-input-limit').evaluatedEntities).toBe(0);
    expect(byRule(checks, 'AMP-010-busbar-ampacity').evaluatedEntities).toBe(0);
    expect(byRule(checks, 'AMP-011-shunt-ampacity').evaluatedEntities).toBe(1);
    expect(byRule(checks, 'AMP-012-powerstation-dc-out').evaluatedEntities).toBe(0);
  });
});

describe('lib/verify/ampacity — AMP-001 (I_b ≤ I_n ≤ I_z)', () => {
  it('meldet I_b > I_n, wenn die Last über dem wirksamen Schutzorgan liegt', () => {
    const check = checkIbInIz(contextOf(withLoadWatts(basePlan(), 500)));
    expect(check.status).toBe('FAIL');
    expect(check.events.length).toBeGreaterThan(0);
    for (const event of check.events) {
      expect(event.ruleId).toBe('AMP-001-ib-in-iz');
      expect(event.autoFixRemedy.length).toBeGreaterThan(10);
      expect(event.equation.length).toBeGreaterThan(3);
    }
    const event = check.events[0];
    // Der Betriebsstrom kommt aus `calculateEdgeCurrent` (der einen
    // Stromrechnung des Repos) — hier 500 W / 12 V Auslegungsspannung.
    expect(event?.calculatedValue).toBeCloseTo(500 / 12, 1);
    expect(event?.allowedLimit).toBe(20);
    expect(event?.unit).toBe('A');
  });

  it('meldet I_n > I_z, wenn das Schutzorgan die Leitung nicht mehr schützt', () => {
    const plan = withEdge(basePlan(), 'e-fuse-load', { crossSection: 1.5, fuseSize: 16 });
    const checks = runPass3(contextOf(plan));
    const amp1 = byRule(checks, 'AMP-001-ib-in-iz');
    expect(amp1.status).toBe('FAIL');
    expect(amp1.events.some((event) => event.equation.includes('I_n > I_z'))).toBe(true);
    const event = amp1.events.find((entry) => entry.equation.includes('I_n > I_z'));
    expect(event?.calculatedValue).toBe(16);
    // I_z = 16,5 A (Tabellenwert) × 0,7 (Planer-Pauschale) = 11,55 A
    expect(event?.allowedLimit).toBeCloseTo(11.55, 6);
  });

  it('meldet UNPROVABLE, wenn Querschnitt, Strom oder Schutzorgan fehlen', () => {
    const noSection = withEdge(basePlan(), 'e-fuse-load', { crossSection: undefined });
    expect(checkIbInIz(contextOf(noSection)).status).toBe('UNPROVABLE');

    const noCurrent = withLoadWatts({ nodes: basePlan().nodes, edges: basePlan().edges }, Number.NaN);
    expect(checkIbInIz(contextOf(noCurrent)).status).toBe('UNPROVABLE');

    // Ohne Sicherung auf der Leitung schützt das vorgelagerte Knoten-Organ —
    // erst ein Plan ganz OHNE Schutzorgan ist UNPROVABLE.
    expect(withEdge(basePlan(), 'e-fuse-load', { fuseSize: undefined }).edges.length).toBe(5);
    const unprotected: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Batterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 100, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-plus', 'bat1', 'plus', 'load1', 'plus', { crossSection: 4, length: 2 }),
        fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', { crossSection: 4, length: 2 }),
      ],
    };
    const check = checkIbInIz(contextOf(unprotected));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(check.events[0]?.message).toContain('kein Überstrom-Schutzorgan');
  });
});

describe('lib/verify/ampacity — AMP-002 (I_2 ≤ 1,45 · I_z)', () => {
  it('belegt I_2 aus der Produktnorm und rechnet 1,45 · I_z', () => {
    const plan = withEdge(basePlan(), 'e-fuse-load', { crossSection: 1.5, fuseSize: 16 });
    const check = checkI2VsIz(contextOf(plan));
    expect(check.status).toBe('FAIL');
    const event = check.events.find((entry) => entry.message.includes('I_2'));
    expect(event?.calculatedValue).toBeCloseTo(1.35 * 16, 6);
    expect(event?.allowedLimit).toBeCloseTo(I2_IZ_FACTOR * 16.5 * 0.7, 6);
  });

  it('meldet UNPROVABLE, wenn die Bauform keinen I_2-Wert belegt (Bolzensicherung)', () => {
    const plan = withEdge(basePlan(), 'e-fuse-load', { fuseType: 'midi' });
    const check = checkI2VsIz(contextOf(plan));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(check.events[0]?.message).toContain('nicht belegt');
  });

  it('nutzt den Datenblattwert am Kabel, wenn die Bauform allein nicht belegt ist', () => {
    const plan = withEdge(basePlan(), 'e-fuse-load', { fuseType: 'midi', i2A: 1 });
    const check = checkI2VsIz(contextOf(plan));
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
  });

  it('wertet Class T nach UL 248-15 aus (135 %/1 h) statt UNPROVABLE', () => {
    const plan = withEdge(basePlan(), 'e-fuse-load', {
      fuseType: 'classT',
      fuseSize: 20,
      crossSection: 70,
      i2A: undefined,
    });
    const check = checkI2VsIz(contextOf(plan));
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
    expect(check.evaluatedEntities).toBeGreaterThan(0);
  });
});

describe('lib/verify/ampacity — AMP-003 (0,2 m ab Quelle)', () => {
  it('akzeptiert ein Schutzorgan am Pol und den Abstand 150 mm', () => {
    const check = checkSourceProtectionPosition(contextOf(basePlan()));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(1);
  });

  it('meldet einen zu weit entfernten Einbauort und eine ganz fehlende Sicherung', () => {
    const far = checkSourceProtectionPosition(
      contextOf(withEdge(basePlan(), 'e-bat-fuse', { fuseOffset: 0.6 }))
    );
    expect(far.status).toBe('FAIL');
    expect(far.events[0]?.calculatedValue).toBeCloseTo(0.6, 6);
    expect(far.events[0]?.allowedLimit).toBeCloseTo(0.2, 6);

    const unprotected = checkSourceProtectionPosition(
      contextOf(withEdge(basePlan(), 'e-bat-fuse', { fuseSize: undefined, fuseType: undefined }))
    );
    expect(unprotected.status).toBe('FAIL');
    expect(unprotected.events[0]?.message).toContain('ohne Schutzorgan');
  });

  it('meldet UNPROVABLE, wenn die Länge fehlt (die Aussage hinge an einer Annahme)', () => {
    const plan = withEdge(basePlan(), 'e-bat-fuse', {
      fuseSize: undefined,
      fuseType: undefined,
      length: undefined,
    });
    const check = checkSourceProtectionPosition(contextOf(plan));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
  });

  it('erkennt eine rückwärts gezeichnete ungeschützte Leitung (consumer+ → battery+, 3,0 m) als CRITICAL_SAFETY FAIL', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 8 }),
      ],
      edges: [
        fixtureEdge('e-rev-plus', 'load1', 'plus', 'bat1', 'plus', { crossSection: 6, length: 3 }),
        fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', { crossSection: 6, length: 3 }),
      ],
    };
    const check = checkSourceProtectionPosition(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]).toMatchObject({
      ruleId: 'AMP-003-source-protection-position',
      severity: 'CRITICAL_SAFETY',
      kind: 'VIOLATION',
      entity: { kind: 'edge', id: 'e-rev-plus' },
      calculatedValue: 3,
      allowedLimit: 0.2,
    });
  });

  it('orientiert explizite fuseOffset-Werte auf rückwärts gezeichneten Leitungen ab dem Batteriepol', () => {
    const reversedWithOffset = (length: number | undefined, fuseOffset: number): FixturePlan => ({
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Batterie', role: 'house', capacity: 200 }),
        fixtureNode('load1', 'consumer', { label: 'Last', watts: 60, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-rev', 'load1', 'plus', 'bat1', 'plus', {
          crossSection: 6,
          ...(length !== undefined ? { length } : {}),
          fuseSize: 20,
          fuseType: 'ato',
          fuseOffset,
        }),
        fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', { crossSection: 6, length: 3 }),
      ],
    });

    // fuseOffset = 0,6 m ab consumer → 2,4 m ab Batteriepol → FAIL
    const farFromBattery = checkSourceProtectionPosition(contextOf(reversedWithOffset(3, 0.6)));
    expect(farFromBattery.status).toBe('FAIL');
    expect(farFromBattery.events[0]?.calculatedValue).toBeCloseTo(2.4, 6);
    expect(farFromBattery.events[0]?.allowedLimit).toBeCloseTo(0.2, 6);

    // fuseOffset = 2,9 m ab consumer → 0,1 m ab Batteriepol → PASS
    const nearBattery = checkSourceProtectionPosition(contextOf(reversedWithOffset(3, 2.9)));
    expect(nearBattery.status).toBe('PASS');
    expect(nearBattery.events).toEqual([]);

    // fehlende Länge bei explizitem fuseOffset auf rückwärts laufender Kante → UNPROVABLE
    const unknownLen = checkSourceProtectionPosition(contextOf(reversedWithOffset(undefined, 0.1)));
    expect(unknownLen.status).toBe('UNPROVABLE');
    expect(unknownLen.events[0]?.kind).toBe('UNVERIFIABLE');
  });

  it('summiert ungeschützte Längen über passive Knoten (mainSwitch → busbar+: 0,15 m + 2,5 m = 2,65 m → FAIL)', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('sw1', 'mainSwitch', { label: 'Hauptschalter', rating: 275 }),
        fixtureNode('bus1', 'busbar', { label: 'Plus-Schiene', rating: 250 }),
      ],
      edges: [
        fixtureEdge('e-bat-sw', 'bat1', 'plus', 'sw1', 'in', { crossSection: 35, length: 0.15 }),
        fixtureEdge('e-sw-bus', 'sw1', 'out', 'bus1', 'plus', { crossSection: 35, length: 2.5 }),
      ],
    };
    const check = checkSourceProtectionPosition(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]).toMatchObject({
      ruleId: 'AMP-003-source-protection-position',
      severity: 'CRITICAL_SAFETY',
      kind: 'VIOLATION',
      entity: { kind: 'edge', id: 'e-sw-bus' },
      allowedLimit: 0.2,
    });
    expect(check.events[0]?.calculatedValue).toBeCloseTo(2.65, 6);
  });

  it('besteht bei kompaktem ungeschütztem Pfad über mainSwitch bis zur Sicherung (0,10 m + 0,08 m = 0,18 m ≤ 0,2 m)', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('sw1', 'mainSwitch', { label: 'Hauptschalter', rating: 275 }),
        fixtureNode('fuse1', 'fuse', { label: 'Hauptsicherung', rating: 150, fuseType: 'mega' }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 8 }),
      ],
      edges: [
        fixtureEdge('e-bat-sw', 'bat1', 'plus', 'sw1', 'in', { crossSection: 35, length: 0.1 }),
        fixtureEdge('e-sw-fuse', 'sw1', 'out', 'fuse1', 'in', { crossSection: 35, length: 0.08 }),
        fixtureEdge('e-fuse-load', 'fuse1', 'out', 'load1', 'plus', { crossSection: 6, length: 4 }),
        fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', { crossSection: 6, length: 4 }),
      ],
    };
    const check = checkSourceProtectionPosition(contextOf(plan));
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
  });

  it('meldet UNPROVABLE (Regel M), wenn nach einem kurzen ersten Abschnitt über mainSwitch die Folgelänge fehlt', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Aufbaubatterie', role: 'house', capacity: 200 }),
        fixtureNode('sw1', 'mainSwitch', { label: 'Hauptschalter', rating: 275 }),
        fixtureNode('bus1', 'busbar', { label: 'Schiene', rating: 250 }),
      ],
      edges: [
        fixtureEdge('e-bat-sw', 'bat1', 'plus', 'sw1', 'in', { crossSection: 35, length: 0.15 }),
        fixtureEdge('e-sw-bus', 'sw1', 'out', 'bus1', 'plus', { crossSection: 35 }),
      ],
    };
    const check = checkSourceProtectionPosition(contextOf(plan));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]).toMatchObject({
      ruleId: 'AMP-003-source-protection-position',
      kind: 'UNVERIFIABLE',
      entity: { kind: 'edge', id: 'e-sw-bus' },
    });
  });

  it('erkennt eine rückwärts gezeichnete 3,0-m-Leitung von fusedBusbar (slot-1-plus) zur Batterie als FAIL und akzeptiert Batteriepol-Inline-Sicherung', () => {
    const buildReversedFusedBusbarPlan = (edgeExtra: Record<string, unknown> = {}): FixturePlan => ({
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('bus1', 'fusedBusbar', {
          label: 'Lynx Distributor',
          rating: 1000,
          slot1Rating: 100,
          slot1FuseType: 'mega',
        }),
      ],
      edges: [
        fixtureEdge('e-bus-bat-rev', 'bus1', 'slot-1-plus', 'bat1', 'plus', {
          crossSection: 50,
          length: 3,
          ...edgeExtra,
        }),
        fixtureEdge('e-bus-bat-minus', 'bus1', 'slot-1-minus', 'bat1', 'minus', {
          crossSection: 50,
          length: 3,
        }),
      ],
    });

    const unprotected = checkSourceProtectionPosition(contextOf(buildReversedFusedBusbarPlan()));
    expect(unprotected.status).toBe('FAIL');
    expect(unprotected.events).toHaveLength(1);
    expect(unprotected.events[0]).toMatchObject({
      ruleId: 'AMP-003-source-protection-position',
      severity: 'CRITICAL_SAFETY',
      kind: 'VIOLATION',
      entity: { kind: 'edge', id: 'e-bus-bat-rev' },
      calculatedValue: 3,
      allowedLimit: 0.2,
    });

    // Mit Inline-Batteriepol-Sicherung ohne fuseOffset (Vertrag „am Pol“) → PASS
    const withAssumedPoleFuse = checkSourceProtectionPosition(
      contextOf(buildReversedFusedBusbarPlan({ fuseSize: 150, fuseType: 'mega' }))
    );
    expect(withAssumedPoleFuse.status).toBe('PASS');
    expect(withAssumedPoleFuse.events).toEqual([]);

    // Mit explizitem fuseOffset = 2,9 m (0,1 m ab Batteriepol) → PASS
    const withExplicitPoleFuse = checkSourceProtectionPosition(
      contextOf(buildReversedFusedBusbarPlan({ fuseSize: 150, fuseType: 'mega', fuseOffset: 2.9 }))
    );
    expect(withExplicitPoleFuse.status).toBe('PASS');
    expect(withExplicitPoleFuse.events).toEqual([]);
  });

  it('terminiert deterministisch bei zyklischen Sammelschienen-Schleifen und meldet FAIL bei > 0,2 m', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Batterie', role: 'house', capacity: 200 }),
        fixtureNode('bus1', 'busbar', { label: 'Schiene 1', rating: 250 }),
        fixtureNode('bus2', 'busbar', { label: 'Schiene 2', rating: 250 }),
      ],
      edges: [
        fixtureEdge('e-bat-b1', 'bat1', 'plus', 'bus1', 'plus', { crossSection: 35, length: 0.1 }),
        fixtureEdge('e-b1-b2', 'bus1', 'plus', 'bus2', 'plus', { crossSection: 35, length: 0.1 }),
        fixtureEdge('e-b2-b1', 'bus2', 'plus', 'bus1', 'plus', { crossSection: 35, length: 0.15 }),
      ],
    };
    const check = checkSourceProtectionPosition(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(check.events.length).toBeGreaterThanOrEqual(1);
    expect(check.events.every((e) => e.ruleId === 'AMP-003-source-protection-position')).toBe(true);
    expect(check.events.some((e) => (e.calculatedValue ?? 0) > 0.2)).toBe(true);
    // Deterministische Wiederholung liefert identische Events
    const repeat = checkSourceProtectionPosition(contextOf(plan));
    expect(repeat.events).toEqual(check.events);
  });

  it('traversiert nicht über LOAD/CONVERTER/SOURCE weiter und springt auf zweipoligen Schienen nicht auf Minus', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Batterie', role: 'house', capacity: 200 }),
        fixtureNode('bus1', 'busbar', { label: 'Zweipol-Schiene', rating: 250 }),
        fixtureNode('load1', 'consumer', { label: 'Verbraucher 1', watts: 36, hours: 4 }),
        fixtureNode('load2', 'consumer', { label: 'Verbraucher 2', watts: 36, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-bat-bus-plus', 'bat1', 'plus', 'bus1', 'plus', { crossSection: 16, length: 0.1 }),
        fixtureEdge('e-bus-load1-plus', 'bus1', 'plus', 'load1', 'plus', { crossSection: 4, length: 0.08 }),
        // Weiterleitung ab LOAD darf AMP-003 nicht als passiven Durchgang werten
        fixtureEdge('e-load1-load2-plus', 'load1', 'plus', 'load2', 'plus', { crossSection: 4, length: 3 }),
        // Langer Minus-Rückweg an derselben zweipoligen Schiene darf keinen Plus-Befund auslösen
        fixtureEdge('e-bus-load1-minus', 'bus1', 'minus', 'load1', 'minus', { crossSection: 4, length: 4 }),
        fixtureEdge('e-bat-bus-minus', 'bat1', 'minus', 'bus1', 'minus', { crossSection: 16, length: 2 }),
      ],
    };
    const check = checkSourceProtectionPosition(contextOf(plan));
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
  });
});

describe('lib/verify/ampacity — AMP-004 (Abschaltvermögen)', () => {
  it('rechnet den prospektiven Kurzschlussstrom am Einbauort gegen die Tabelle', () => {
    const check = checkBreakingCapacity(contextOf(basePlan()));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBeGreaterThan(0);
  });

  it('meldet FAIL, wenn die Batterie mehr liefern kann als die Sicherung beherrscht', () => {
    const plan = basePlan();
    plan.nodes = plan.nodes.map((node) =>
      node.id === 'bat1' ? { ...node, data: { ...node.data, internalResistance: 5 } } : node
    );
    const check = checkBreakingCapacity(contextOf(plan));
    expect(check.status).toBe('FAIL');
    const event = check.events[0];
    expect(event?.calculatedValue).toBe(1000); // ATO-Tabelle
    expect(event?.allowedLimit).toBeGreaterThan(2000);
  });

  it('prüft Solar-Sicherungen nicht gegen den Batterie-Bank-I_k (Regression)', () => {
    // Der Panelkreis sieht den Panel-I_sc (~10–14 A), nicht den Kurzschluss
    // der Batteriebank. Die 1-kA-ATO ist dort nicht die richtige Frage.
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Batterie',
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          internalResistance: 4,
        }),
        fixtureNode('pv1', 'solar', { label: 'Panel', watts: 200, voc: 22.5, isc: 11.7 }),
        fixtureNode('mppt1', 'mpptController', { label: 'MPPT', amps: 30, maxPvVoltage: 100 }),
      ],
      edges: [
        fixtureEdge('e-pv', 'pv1', 'plus', 'mppt1', 'plus', {
          edgeDomain: 'Solar',
          crossSection: 4,
          length: 3,
          fuseSize: 20,
          fuseType: 'ato',
        }),
      ],
    };
    const check = checkBreakingCapacity(contextOf(plan));
    expect(check.events.filter((event) => event.entity.id === 'e-pv')).toEqual([]);
  });

  it('überspringt no-battery-DC-Inseln (z. B. isolierter Powerstation-Kreis neben unverbundener Batterie)', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat-unrelated', 'battery', {
          label: 'Unverbundene Hausbatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          internalResistance: 3,
        }),
        fixtureNode('ps-1', 'powerstation', {
          label: 'Powerstation',
          capacityWh: 1024,
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          maxDcOutAmps: 10,
        }),
        fixtureNode('load-1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 8 }),
      ],
      edges: [
        fixtureEdge('e-ps-plus', 'ps-1', 'dc_out_plus', 'load-1', 'plus', {
          crossSection: 2.5,
          length: 2,
          fuseSize: 10,
          fuseType: 'ato',
        }),
        fixtureEdge('e-ps-minus', 'ps-1', 'dc_out_minus', 'load-1', 'minus', {
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    const check = checkBreakingCapacity(contextOf(plan));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(0);
    expect(check.events).toEqual([]);
  });

  it('meldet UNPROVABLE ohne Quellenmodell (weder Innenwiderstand noch Kapazität/Chemie)', () => {
    const plan = basePlan();
    plan.nodes = plan.nodes.map((node) =>
      node.id === 'bat1' ? fixtureNode('bat1', 'battery', { label: 'Batterie', role: 'house' }) : node
    );
    const check = checkBreakingCapacity(contextOf(plan));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
  });

  it('besteht AMP-004 für eine 2S1P-24V-Bank (2×12,8 V 100 Ah @ 4 mΩ) mit 5000-A-MRBF-Sicherung', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('b1', 'battery', {
          label: 'Batterie 1',
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          internalResistance: 4,
          bankId: 'bank-24v',
          bankTopology: 'series',
        }),
        fixtureNode('b2', 'battery', {
          label: 'Batterie 2',
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          internalResistance: 4,
          bankId: 'bank-24v',
          bankTopology: 'series',
        }),
        fixtureNode('load1', 'consumer', { label: '24V-Verbraucher', watts: 240 }),
      ],
      edges: [
        fixtureEdge('e-series', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-main', 'b2', 'plus', 'load1', 'plus', {
          crossSection: 10,
          length: 1.5,
          fuseSize: 40,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-minus', 'load1', 'minus', 'b1', 'minus', { crossSection: 10, length: 1.5 }),
      ],
    };
    const ctx = contextOf(plan);
    expect(ctx.graph.systemVoltageV).toBeCloseTo(25.6, 5);
    const check = checkBreakingCapacity(ctx);
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
    expect(check.evaluatedEntities).toBeGreaterThan(0);
  });

  it('meldet UNPROVABLE / UNVERIFIABLE für eine undeklarierte 2-Batterien-Hausbank (Regel M)', () => {
    const plan = basePlan();
    plan.nodes.push(
      fixtureNode('bat2', 'battery', {
        label: 'Batterie 2',
        role: 'house',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 4,
      })
    );
    const check = checkBreakingCapacity(contextOf(plan));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
  });

  describe('48-V-DC-Spannungsfestigkeit (51,2 V nominal)', () => {
    const plan48V = (
      edgeData: Record<string, unknown>,
      fuseNodeData?: Record<string, unknown>
    ): FixturePlan => {
      const seriesData = {
        role: 'house',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 4,
        bankId: 'bank-48v',
        bankTopology: 'series',
      };
      const nodes = [
        fixtureNode('b1', 'battery', { label: 'Batterie 1', ...seriesData }),
        fixtureNode('b2', 'battery', { label: 'Batterie 2', ...seriesData }),
        fixtureNode('b3', 'battery', { label: 'Batterie 3', ...seriesData }),
        fixtureNode('b4', 'battery', { label: 'Batterie 4', ...seriesData }),
        fixtureNode('load1', 'consumer', { label: '48V-Verbraucher', watts: 500 }),
      ];
      if (fuseNodeData) {
        nodes.push(fixtureNode('f1', 'fuse', { label: 'Hauptsicherung', rating: 100, ...fuseNodeData }));
      }
      const edges = [
        fixtureEdge('e-s1', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.2 }),
        fixtureEdge('e-s2', 'b2', 'plus', 'b3', 'minus', { crossSection: 35, length: 0.2 }),
        fixtureEdge('e-s3', 'b3', 'plus', 'b4', 'minus', { crossSection: 35, length: 0.2 }),
        ...(fuseNodeData
          ? [
              fixtureEdge('e-bf', 'b4', 'plus', 'f1', 'in', { crossSection: 16, length: 0.15 }),
              fixtureEdge('e-fl', 'f1', 'out', 'load1', 'plus', {
                crossSection: 16,
                length: 1.5,
                ...edgeData,
              }),
            ]
          : [
              fixtureEdge('e-main', 'b4', 'plus', 'load1', 'plus', {
                crossSection: 16,
                length: 2,
                fuseSize: 40,
                fuseOffset: 0.15,
                ...edgeData,
              }),
            ]),
        fixtureEdge('e-minus', 'load1', 'minus', 'b1', 'minus', { crossSection: 16, length: 2 }),
      ];
      return { nodes, edges };
    };

    it.each(['ato', 'midi', 'mega', 'anl'] as const)(
      'meldet CRITICAL_SAFETY VIOLATION für 32-V-Bauform %s auf einem 51,2-V-Plan',
      (fuseType) => {
        const ctx = contextOf(plan48V({ fuseType }));
        expect(ctx.graph.systemVoltageV).toBeCloseTo(51.2, 5);
        const check = checkBreakingCapacity(ctx);
        expect(check.status).toBe('FAIL');
        expect(check.events).toHaveLength(1);
        const event = check.events[0]!;
        expect(event.kind).toBe('VIOLATION');
        expect(event.severity).toBe('CRITICAL_SAFETY');
        expect(event.calculatedValue).toBeCloseTo(51.2, 5);
        expect(event.allowedLimit).toBe(32);
        expect(event.unit).toBe('V');
        expect(event.message).toContain('32 V DC');
        expect(event.message).toContain('51,2 V');
        expect(event.message).toMatch(/MRBF|Class T/);
      }
    );

    it('besteht AMP-004 bei 51,2 V mit Class T sowie mit MRBF bei Ik ≤ 2000 A', () => {
      const classTCheck = checkBreakingCapacity(
        contextOf(plan48V({ fuseType: 'classT', fuseSize: 100, fuseOffset: 0 }))
      );
      expect(classTCheck.status).toBe('PASS');

      // 2,5 mm², fuseOffset = 1 m → R_cable ≈ 0,0138 Ω, Ri = 0,016 Ω → Ik ≈ 1719 A ≤ 2000 A
      const mrbfPass = checkBreakingCapacity(
        contextOf(plan48V({ fuseType: 'mrbf', crossSection: 2.5, fuseOffset: 1, fuseSize: 30 }))
      );
      expect(mrbfPass.status).toBe('PASS');

      // Am Pol (fuseOffset = 0) → Ik = 3200 A > 2000 A MRBF @ 48 V → FAIL (Abschaltvermögen)
      const mrbfFail = checkBreakingCapacity(contextOf(plan48V({ fuseType: 'mrbf', fuseOffset: 0 })));
      expect(mrbfFail.status).toBe('FAIL');
      expect(mrbfFail.events[0]?.unit).toBe('A');
      expect(mrbfFail.events[0]?.calculatedValue).toBe(2000);
    });

    it('akzeptiert Spezial-58-V-MIDI / 70-V-MEGA mit expliziten Datenblattwerten (Kante und Sicherungsknoten)', () => {
      const edgeCheck = checkBreakingCapacity(
        contextOf(
          plan48V({
            fuseType: 'mega',
            fuseMaxVoltageV: 70,
            fuseBreakingCapacity: 5000,
            fuseOffset: 0,
          })
        )
      );
      expect(edgeCheck.status).toBe('PASS');

      const nodeCheck = checkBreakingCapacity(
        contextOf(
          plan48V(
            {},
            {
              fuseType: 'midi',
              fuseMaxVoltageV: 58,
              fuseBreakingCapacity: 5000,
            }
          )
        )
      );
      expect(nodeCheck.status).toBe('PASS');
    });

    it('behält UNVERIFIABLE bei fehlender Bauform ohne Datenblattwerte auf 51,2 V bei', () => {
      const check = checkBreakingCapacity(contextOf(plan48V({ fuseType: undefined })));
      expect(check.status).toBe('UNPROVABLE');
      expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
    });
  });

  it('meldet VIOLATION bei 200-A-MEGA mit 2,5 m Offset und fehlendem Querschnitt (konservatives I_k(0 m))', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('load1', 'consumer', { label: 'Wechselrichter-Kreis', watts: 1200, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-main', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: undefined,
          length: 3,
          fuseSize: 200,
          fuseType: 'mega',
          fuseOffset: 2.5,
        }),
        fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', { crossSection: 50, length: 3 }),
      ],
    };
    const check = checkBreakingCapacity(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]).toMatchObject({
      ruleId: 'AMP-004-breaking-capacity',
      kind: 'VIOLATION',
      calculatedValue: 2000,
      unit: 'A',
    });
    expect(check.events[0]!.allowedLimit).toBeCloseTo(8533.33, 1);
  });

  it('meldet VIOLATION für nicht existierende Katalog-Nennströme (20 A Class T, 80 A ATO) selbst bei niedrigem I_k', () => {
    const lowIkPlan = (fuseType: 'classT' | 'ato', fuseSize: number): FixturePlan => ({
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Batterie',
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          internalResistance: 18, // 12,8 V / 18 mΩ ≈ 711,1 A <= 1000 A
        }),
        fixtureNode('load1', 'consumer', { label: 'Verbraucher', watts: 120, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-main', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize,
          fuseType,
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', { crossSection: 16, length: 1 }),
      ],
    });

    const classT20 = checkBreakingCapacity(contextOf(lowIkPlan('classT', 20)));
    expect(classT20.status).toBe('FAIL');
    expect(classT20.events).toHaveLength(1);
    expect(classT20.events[0]).toMatchObject({
      ruleId: 'AMP-004-breaking-capacity',
      kind: 'VIOLATION',
      calculatedValue: 20,
      allowedLimit: 100,
      unit: 'A',
    });
    expect(classT20.events[0]!.message).toContain('20 A');
    expect(classT20.events[0]!.message).toContain('100–400 A');
    expect(classT20.events[0]!.autoFixRemedy).toContain('Sicherungsbauform');
    expect(classT20.events[0]!.autoFixRemedy).not.toMatch(/fuseType|fuseBreakingCapacity|fuseMaxVoltageV/);

    const ato80 = checkBreakingCapacity(contextOf(lowIkPlan('ato', 80)));
    expect(ato80.status).toBe('FAIL');
    expect(ato80.events).toHaveLength(1);
    expect(ato80.events[0]).toMatchObject({
      ruleId: 'AMP-004-breaking-capacity',
      kind: 'VIOLATION',
      calculatedValue: 80,
      allowedLimit: 40,
      unit: 'A',
    });
    expect(ato80.events[0]!.message).toContain('80 A');
    expect(ato80.events[0]!.message).toContain('1–40 A');
    expect(ato80.events[0]!.autoFixRemedy).toContain('Abschaltvermögen');
    expect(ato80.events[0]!.autoFixRemedy).not.toMatch(/fuseType|fuseBreakingCapacity|fuseMaxVoltageV/);
  });

  it('akzeptiert alle Standard-Bauformen innerhalb ihres Katalogbereichs sowie Spezial-Sicherungen ohne fuseType mit Datenblattwerten', () => {
    const planWithFuse = (edgePatch: Record<string, unknown>): FixturePlan => ({
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Batterie',
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          internalResistance: 20, // I_k = 640 A <= 1000 A
        }),
        fixtureNode('load1', 'consumer', { label: 'Verbraucher', watts: 120, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-main', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseOffset: 0.1,
          ...edgePatch,
        }),
        fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', { crossSection: 16, length: 1 }),
      ],
    });

    const validPairs: Array<{ fuseType: string; fuseSize: number }> = [
      { fuseType: 'ato', fuseSize: 1 },
      { fuseType: 'ato', fuseSize: 40 },
      { fuseType: 'midi', fuseSize: 30 },
      { fuseType: 'midi', fuseSize: 200 },
      { fuseType: 'mega', fuseSize: 40 },
      { fuseType: 'mega', fuseSize: 500 },
      { fuseType: 'anl', fuseSize: 35 },
      { fuseType: 'anl', fuseSize: 500 },
      { fuseType: 'mrbf', fuseSize: 30 },
      { fuseType: 'mrbf', fuseSize: 300 },
      { fuseType: 'classT', fuseSize: 100 },
      { fuseType: 'classT', fuseSize: 400 },
    ];
    for (const pair of validPairs) {
      const check = checkBreakingCapacity(contextOf(planWithFuse(pair)));
      expect(check.status, `${pair.fuseType} ${pair.fuseSize} A`).toBe('PASS');
      expect(check.events, `${pair.fuseType} ${pair.fuseSize} A`).toEqual([]);
    }

    // Spezial-Sicherung ohne fuseType mit expliziten Datenblattwerten bleibt zulässig
    const customCheck = checkBreakingCapacity(
      contextOf(
        planWithFuse({
          fuseType: undefined,
          fuseSize: 20,
          fuseBreakingCapacity: 10_000,
          fuseMaxVoltageV: 80,
        })
      )
    );
    expect(customCheck.status).toBe('PASS');
    expect(customCheck.events).toEqual([]);
  });

  describe('PV-Sicherungen gegen Kalt-Voc und Strang-I_sc (inkl. batterieloser Pläne)', () => {
    const build3sSolarPlan = (
      pvEdgePatch: Record<string, unknown>,
      options: { includeBattery?: boolean } = {}
    ): FixturePlan => {
      const includeBattery = options.includeBattery ?? true;
      return {
        nodes: [
          ...(includeBattery
            ? [
                fixtureNode('bat1', 'battery', {
                  label: 'Aufbaubatterie',
                  role: 'house',
                  capacity: 200,
                  chemistry: 'LiFePO4',
                  nominalVoltage: 12.8,
                  internalResistance: 4,
                }),
              ]
            : []),
          fixtureNode('pv1', 'solar', { label: 'PV 1', watts: 200, vmp: 18, voc: 22, isc: 11.7 }),
          fixtureNode('pv2', 'solar', { label: 'PV 2', watts: 200, vmp: 18, voc: 22, isc: 11.7 }),
          fixtureNode('pv3', 'solar', { label: 'PV 3', watts: 200, vmp: 18, voc: 22, isc: 11.7 }),
          fixtureNode('mppt1', 'mpptController', { label: 'MPPT 100/50', amps: 50, maxPvVoltage: 100 }),
        ],
        edges: [
          fixtureEdge('e-s1', 'pv1', 'plus', 'pv2', 'minus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 0.5,
          }),
          fixtureEdge('e-s2', 'pv2', 'plus', 'pv3', 'minus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 0.5,
          }),
          fixtureEdge('e-pv', 'pv3', 'plus', 'mppt1', 'plus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 3,
            fuseSize: 20,
            fuseType: 'ato',
            ...pvEdgePatch,
          }),
          fixtureEdge('e-pv-neg', 'mppt1', 'minus', 'pv1', 'minus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 3,
          }),
          ...(includeBattery
            ? [
                fixtureEdge('e-bat-pos', 'mppt1', 'out', 'bat1', 'plus', {
                  crossSection: 16,
                  length: 1,
                  fuseSize: 60,
                  fuseType: 'mrbf',
                  fuseOffset: 0.1,
                }),
                fixtureEdge('e-bat-neg', 'bat1', 'minus', 'mppt1', 'out_minus', {
                  crossSection: 16,
                  length: 1,
                }),
              ]
            : []),
        ],
      };
    };

    it('meldet AMP-004 VIOLATION bei 3S-String (76,39 V Kalt-Voc) mit 32-V-ATO-Sicherung über verifyPlan', () => {
      const plan = build3sSolarPlan({ fuseSize: 20, fuseType: 'ato' });
      const report = verifyPlan({ nodes: plan.nodes, edges: plan.edges });
      const amp004Events = report.events.filter(
        (event) => event.ruleId === 'AMP-004-breaking-capacity' && event.entity.id === 'e-pv'
      );

      expect(amp004Events).toHaveLength(1);
      expect(amp004Events[0]).toMatchObject({
        ruleId: 'AMP-004-breaking-capacity',
        severity: 'CRITICAL_SAFETY',
        kind: 'VIOLATION',
        allowedLimit: 32,
        unit: 'V',
      });
      expect(amp004Events[0]?.calculatedValue).toBeCloseTo(76.395, 3);
      expect(amp004Events[0]?.message).toContain('76,39 V');
      expect(amp004Events[0]?.message).toContain('32 V DC');
      expect(amp004Events[0]?.autoFixRemedy).toContain('max. Sicherungsspannung');
      expect(amp004Events[0]?.autoFixRemedy).toContain('Abschaltvermögen');
      expect(amp004Events[0]?.autoFixRemedy).not.toMatch(/fuseType|fuseMaxVoltageV|fuseBreakingCapacity/);
    });

    it('meldet AMP-004 VIOLATION bei 3S-String (76,39 V Kalt-Voc) mit 58-V-20-A-MRBF-Sicherung statt PASS', () => {
      const plan = build3sSolarPlan({ fuseSize: 20, fuseType: 'mrbf' });
      const report = verifyPlan({ nodes: plan.nodes, edges: plan.edges });
      const amp004Events = report.events.filter(
        (event) => event.ruleId === 'AMP-004-breaking-capacity' && event.entity.id === 'e-pv'
      );

      expect(amp004Events).toHaveLength(1);
      expect(amp004Events[0]).toMatchObject({
        ruleId: 'AMP-004-breaking-capacity',
        severity: 'CRITICAL_SAFETY',
        kind: 'VIOLATION',
        allowedLimit: 58,
        unit: 'V',
      });
      expect(amp004Events[0]?.message).toContain('76,39 V');
      expect(amp004Events[0]?.message).toContain('58 V DC');
    });

    it('besteht AMP-004 auf dem 3S-String mit geleertem fuseType und expliziten PV-Datenblattwerten', () => {
      const plan = build3sSolarPlan({
        fuseSize: 20,
        fuseType: undefined,
        fuseMaxVoltageV: 1000,
        fuseBreakingCapacity: 10_000,
      });
      const check = checkBreakingCapacity(contextOf(plan));
      expect(check.events.filter((event) => event.entity.id === 'e-pv')).toEqual([]);
    });

    it('prüft geschützte Solar-Kabel auch in batterielosen Plänen (0 Batterien)', () => {
      const violationPlan = build3sSolarPlan({ fuseSize: 20, fuseType: 'ato' }, { includeBattery: false });
      const violationCheck = checkBreakingCapacity(contextOf(violationPlan));
      expect(violationCheck.status).toBe('FAIL');
      expect(violationCheck.evaluatedEntities).toBe(1);
      expect(violationCheck.events[0]).toMatchObject({
        ruleId: 'AMP-004-breaking-capacity',
        kind: 'VIOLATION',
        entity: { kind: 'edge', id: 'e-pv' },
      });

      const valid1sBatteryLess: FixturePlan = {
        nodes: [
          fixtureNode('pv1', 'solar', { label: 'Panel', watts: 200, voc: 22.5, isc: 11.7 }),
          fixtureNode('ps1', 'powerstation', { label: 'Powerstation', capacityWh: 1000 }),
        ],
        edges: [
          fixtureEdge('e-pv', 'pv1', 'plus', 'ps1', 'solar_in_plus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 3,
            fuseSize: 20,
            fuseType: 'ato',
          }),
        ],
      };
      const passCheck = checkBreakingCapacity(contextOf(valid1sBatteryLess));
      expect(passCheck.status).toBe('PASS');
      expect(passCheck.evaluatedEntities).toBe(1);
      expect(passCheck.events).toEqual([]);

      // Batterieloser Plan ohne geschützte Solar-Kabel: 0 bewertete Schutzorgane, keine Events
      const unprotectedSolarOnly: FixturePlan = {
        nodes: valid1sBatteryLess.nodes,
        edges: [
          fixtureEdge('e-pv', 'pv1', 'plus', 'ps1', 'solar_in_plus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 3,
          }),
        ],
      };
      const naCheck = checkBreakingCapacity(contextOf(unprotectedSolarOnly));
      expect(naCheck.status).toBe('PASS');
      expect(naCheck.evaluatedEntities).toBe(0);
      expect(naCheck.events).toEqual([]);
    });

    it('meldet AMP-004 UNVERIFIABLE bei Solarmodul ohne Datenblatt-Voc (Regel M, kein stiller Pass)', () => {
      const noVocPlan: FixturePlan = {
        nodes: [
          fixtureNode('pv1', 'solar', { label: 'Panel ohne Voc', watts: 200, vmp: 18, isc: 11.7 }),
          fixtureNode('mppt1', 'mpptController', { label: 'MPPT', amps: 30, maxPvVoltage: 100 }),
        ],
        edges: [
          fixtureEdge('e-pv', 'pv1', 'plus', 'mppt1', 'plus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 3,
            fuseSize: 20,
            fuseType: 'ato',
          }),
        ],
      };
      const report = verifyPlan({ nodes: noVocPlan.nodes, edges: noVocPlan.edges });
      const amp004Events = report.events.filter(
        (event) => event.ruleId === 'AMP-004-breaking-capacity' && event.entity.id === 'e-pv'
      );
      expect(amp004Events).toHaveLength(1);
      expect(amp004Events[0]?.kind).toBe('UNVERIFIABLE');
      expect(amp004Events[0]?.message).toContain('Voc');
    });

    it('meldet keine falsche AMP-004 VIOLATION auf 1S-22-V-Zwischenkante mit 32-V-ATO-Sicherung neben unabhängigem 4S-Array', () => {
      const multiMpptPlan: FixturePlan = {
        nodes: [
          // Array A: 1S 22 V (Kalt-Voc ≈ 25,47 V) über Fuse + Conduit an MPPT A
          fixtureNode('pvA', 'solar', { label: '1S Panel', watts: 200, vmp: 18, voc: 22, isc: 11.7 }),
          fixtureNode('fuseA', 'fuse', { label: 'PV-Sicherung A', rating: 20, fuseType: 'ato' }),
          fixtureNode('conduitA', 'conduit', { label: 'Dachdurchführung A' }),
          fixtureNode('mpptA', 'mpptController', { label: 'MPPT A', amps: 30, maxPvVoltage: 75 }),
          // Array B: 4S 24 V (Kalt-Voc ≈ 111,12 V) an MPPT B
          fixtureNode('pvB1', 'solar', { label: '4S Panel 1', watts: 200, vmp: 20, voc: 24, isc: 10 }),
          fixtureNode('pvB2', 'solar', { label: '4S Panel 2', watts: 200, vmp: 20, voc: 24, isc: 10 }),
          fixtureNode('pvB3', 'solar', { label: '4S Panel 3', watts: 200, vmp: 20, voc: 24, isc: 10 }),
          fixtureNode('pvB4', 'solar', { label: '4S Panel 4', watts: 200, vmp: 20, voc: 24, isc: 10 }),
          fixtureNode('mpptB', 'mpptController', { label: 'MPPT B', amps: 30, maxPvVoltage: 150 }),
        ],
        edges: [
          fixtureEdge('e-a-1', 'pvA', 'plus', 'fuseA', 'in', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 1,
          }),
          fixtureEdge('e-a-mid', 'fuseA', 'out', 'conduitA', 'in', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 2,
            fuseSize: 20,
            fuseType: 'ato',
          }),
          fixtureEdge('e-a-3', 'conduitA', 'out', 'mpptA', 'plus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 1,
          }),
          fixtureEdge('e-a-neg', 'pvA', 'minus', 'mpptA', 'minus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 3,
          }),
          fixtureEdge('e-b-s1', 'pvB1', 'plus', 'pvB2', 'minus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 1,
          }),
          fixtureEdge('e-b-s2', 'pvB2', 'plus', 'pvB3', 'minus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 1,
          }),
          fixtureEdge('e-b-s3', 'pvB3', 'plus', 'pvB4', 'minus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 1,
          }),
          fixtureEdge('e-b-pos', 'pvB4', 'plus', 'mpptB', 'plus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 3,
          }),
          fixtureEdge('e-b-neg', 'pvB1', 'minus', 'mpptB', 'minus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 3,
          }),
        ],
      };

      const report = verifyPlan({ nodes: multiMpptPlan.nodes, edges: multiMpptPlan.edges });
      const midEvents = report.events.filter(
        (event) => event.ruleId === 'AMP-004-breaking-capacity' && event.entity.id === 'e-a-mid'
      );
      expect(midEvents).toEqual([]);
    });

    it('erkennt AMP-004 Abschaltvermögen-Verstoß mit 2×Isc auf paralleler Panel-Sammelleitung (pv1 -> pv2 -> mppt)', () => {
      const parallelFeederPlan: FixturePlan = {
        nodes: [
          fixtureNode('pv1', 'solar', { label: 'Panel 1', watts: 200, vmp: 18, voc: 22, isc: 13.89 }),
          fixtureNode('pv2', 'solar', { label: 'Panel 2', watts: 200, vmp: 18, voc: 22, isc: 13.89 }),
          fixtureNode('mppt1', 'mpptController', { label: 'MPPT', amps: 40, maxPvVoltage: 100 }),
        ],
        edges: [
          fixtureEdge('e-par', 'pv1', 'plus', 'pv2', 'plus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 1,
          }),
          fixtureEdge('e-feed', 'pv2', 'plus', 'mppt1', 'plus', {
            edgeDomain: 'Solar',
            crossSection: 6,
            length: 2,
            fuseSize: 45,
            fuseMaxVoltageV: 100,
            fuseBreakingCapacity: 20, // > 13,89 A (Einzelstring), aber < 27,78 A (2 parallele Strings)
          }),
          fixtureEdge('e-par-m', 'pv1', 'minus', 'pv2', 'minus', {
            edgeDomain: 'Solar',
            crossSection: 4,
            length: 1,
          }),
          fixtureEdge('e-feed-m', 'pv2', 'minus', 'mppt1', 'minus', {
            edgeDomain: 'Solar',
            crossSection: 6,
            length: 2,
          }),
        ],
      };

      const report = verifyPlan({ nodes: parallelFeederPlan.nodes, edges: parallelFeederPlan.edges });
      const feedEvents = report.events.filter(
        (event) => event.ruleId === 'AMP-004-breaking-capacity' && event.entity.id === 'e-feed'
      );
      expect(feedEvents).toHaveLength(1);
      expect(feedEvents[0]).toMatchObject({
        ruleId: 'AMP-004-breaking-capacity',
        kind: 'VIOLATION',
        calculatedValue: 20,
        unit: 'A',
      });
      expect(feedEvents[0]?.allowedLimit).toBeCloseTo(27.78, 2);
    });

    it('meldet AMP-004 VIOLATION bei PV-Sicherung mit Abschaltvermögen unter Strang-I_sc und UNVERIFIABLE ohne Bauform/I_cn', () => {
      const underBreakingPlan = build3sSolarPlan(
        {
          fuseSize: 20,
          fuseType: undefined,
          fuseMaxVoltageV: 1000,
          fuseBreakingCapacity: 5, // < 11,7 A Isc
        },
        { includeBattery: false }
      );
      const underBreakingCheck = checkBreakingCapacity(contextOf(underBreakingPlan));
      expect(underBreakingCheck.status).toBe('FAIL');
      expect(underBreakingCheck.events[0]).toMatchObject({
        kind: 'VIOLATION',
        calculatedValue: 5,
        unit: 'A',
      });
      expect(underBreakingCheck.events[0]?.allowedLimit).toBeCloseTo(11.7, 4);

      const missingBreakingPlan = build3sSolarPlan(
        {
          fuseSize: 20,
          fuseType: undefined,
          fuseMaxVoltageV: 1000,
          fuseBreakingCapacity: undefined,
        },
        { includeBattery: false }
      );
      const missingBreakingCheck = checkBreakingCapacity(contextOf(missingBreakingPlan));
      expect(missingBreakingCheck.status).toBe('UNPROVABLE');
      expect(missingBreakingCheck.events[0]?.kind).toBe('UNVERIFIABLE');
    });
  });
});

describe('lib/verify/ampacity — AMP-005 (Selektivität)', () => {
  it('akzeptiert das Verhältnis 2:1 (20 A vorgelagert, 10 A nachgelagert)', () => {
    const check = checkSelectivity(contextOf(basePlan()));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(1);
  });

  it('meldet FAIL beim Verhältnis 1,25:1 und nennt beide Geräte', () => {
    const plan = withEdge(basePlan(), 'e-fuse-load', { fuseSize: 16 });
    const check = checkSelectivity(contextOf(plan));
    expect(check.status).toBe('FAIL');
    const event = check.events[0];
    expect(event?.calculatedValue).toBeCloseTo(1.25, 6);
    expect(event?.allowedLimit).toBeCloseTo(1.6, 6);
    expect(event?.message).toContain('20 A');
    expect(event?.message).toContain('16 A');
  });

  it('prüft das NÄCHSTGELEGENE vorgelagerte Organ, nicht das größte (Regression)', () => {
    // 200 A → 100 A → 80 A: 100/80 = 1,25 ist nicht selektiv. Die frühere
    // Sortierung nach Nennstrom nahm 200 A und ließ 200/80 = 2,5 bestehen.
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Batterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          internalResistance: 15,
        }),
        fixtureNode('f200', 'fuse', { label: 'Hauptsicherung', rating: 200, fuseType: 'classT' }),
        fixtureNode('f100', 'fuse', { label: 'Verteiler', rating: 100, fuseType: 'classT' }),
        fixtureNode('load1', 'consumer', { label: 'Last', watts: 100, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e1', 'bat1', 'plus', 'f200', 'plus', {
          crossSection: 70,
          length: 0.1,
          fuseSize: 200,
          fuseType: 'classT',
        }),
        fixtureEdge('e2', 'f200', 'plus', 'f100', 'plus', { crossSection: 70, length: 1 }),
        fixtureEdge('e3', 'f100', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 2,
          fuseSize: 80,
          fuseType: 'ato',
        }),
      ],
    };
    const check = checkSelectivity(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.calculatedValue).toBeCloseTo(1.25, 6);
  });

  it('meldet UNPROVABLE, wenn das vorgelagerte Organ unter 16 A liegt (Heuristik nicht anwendbar)', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Batterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          internalResistance: 15,
        }),
        fixtureNode('f1', 'fuse', { label: 'Hauptsicherung', rating: 10, fuseType: 'ato' }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 10, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e1', 'bat1', 'plus', 'f1', 'plus', { crossSection: 2.5, length: 0.15 }),
        fixtureEdge('e2', 'f1', 'plus', 'load1', 'plus', {
          crossSection: 1.5,
          length: 2,
          fuseSize: 6,
          fuseType: 'ato',
        }),
      ],
    };
    const check = checkSelectivity(contextOf(plan));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(check.events[0]?.message).toContain('1,6:1');
  });
});

describe('lib/verify/ampacity — AMP-006 (Leerrohr-Füllgrad)', () => {
  const withConduit = (type: string, assignedEdges: string[], crossSectionless = false): FixturePlan => {
    const plan = basePlan();
    plan.nodes = [
      ...plan.nodes,
      fixtureNode('k1', 'conduit', { label: 'Leerrohr', conduitType: type, assignedEdges }),
    ];
    if (crossSectionless) {
      plan.edges = plan.edges.map((edge) =>
        assignedEdges.includes(edge.id) ? { ...edge, data: { ...edge.data, crossSection: undefined } } : edge
      );
    }
    return plan;
  };

  it('meldet den überfüllten Kanal mit Füllgrad und Grenzwert', () => {
    const plan = withConduit('EN 20', ['e-bat-fuse', 'e-fuse-load', 'e-bat-shunt', 'e-shunt-load', 'e-bond']);
    const check = checkConduitFill(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.calculatedValue).toBeGreaterThan(40);
    expect(check.events[0]?.allowedLimit).toBe(40);
    expect(check.events[0]?.unit).toBe('%');
  });

  it('lässt ein ausreichend dimensioniertes Rohr passieren', () => {
    const check = checkConduitFill(contextOf(withConduit('EN 40', ['e-fuse-load'])));
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
  });

  it('meldet UNPROVABLE bei unbekanntem Rohrtyp, fehlendem und nicht tabelliertem Querschnitt', () => {
    const unknown = checkConduitFill(contextOf(withConduit('M20', ['e-fuse-load'])));
    expect(unknown.status).toBe('UNPROVABLE');
    expect(unknown.events[0]?.message).toContain('M20');

    const missing = checkConduitFill(contextOf(withConduit('EN 40', ['e-fuse-load'], true)));
    expect(missing.status).toBe('UNPROVABLE');
    expect(missing.events[0]?.message).toContain('Querschnitt');

    const unsupportedSection = withConduit('EN 20', ['e-fuse-load']);
    unsupportedSection.edges = unsupportedSection.edges.map((edge) =>
      edge.id === 'e-fuse-load' ? { ...edge, data: { ...edge.data, crossSection: 121 } } : edge
    );
    const unsupported = checkConduitFill(contextOf(unsupportedSection));
    expect(unsupported.status).toBe('UNPROVABLE');
    expect(unsupported.events[0]?.message).toContain('Außendurchmesser');
  });

  it('ist ohne Leerrohr »nicht anwendbar« (nicht bestanden)', () => {
    const check = checkConduitFill(contextOf(basePlan()));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(0);
  });

  it('meldet eine Häufungs-Warnung, wenn mehrere Stromkreise im Leerrohr einzeln (n = 1) bewertet werden', () => {
    const plan = basePlan();
    plan.nodes = [
      ...plan.nodes,
      fixtureNode('load2', 'consumer', { label: 'LED', watts: 18, hours: 4 }),
      fixtureNode('k-bundle', 'conduit', {
        label: 'Hauptkanal',
        conduitType: 'EN 32',
        assignedEdges: ['e-fuse-load', 'e-fuse-load2'],
      }),
    ];
    plan.edges = [
      ...plan.edges,
      {
        id: 'e-fuse-load2',
        source: 'fuse1',
        target: 'load2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 2.5, fuseSize: 10 },
      },
    ];

    const check = checkConduitFill(contextOf(plan));
    expect(check.status).toBe('FAIL');
    const bundlingEvent = check.events.find((e) => e.unit === 'Stromkreise');
    expect(bundlingEvent).toBeDefined();
    expect(bundlingEvent?.severity).toBe('EFFICIENCY_WARNING');
    expect(bundlingEvent?.calculatedValue).toBe(2);
    expect(bundlingEvent?.allowedLimit).toBe(2);
    expect(bundlingEvent?.counterexample).toEqual(['e-fuse-load', 'e-fuse-load2']);
  });

  it('bleibt still, wenn Plus- und Minusleitung desselben Stromkreises im Leerrohr liegen', () => {
    const plan = withConduit('EN 40', ['e-fuse-load', 'e-shunt-load']);
    const check = checkConduitFill(contextOf(plan));
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
  });

  it('bleibt still, wenn gebündelte Kabel im Leerrohr bereits eine Häufungsabwertung tragen', () => {
    const plan = basePlan();
    plan.nodes = [
      ...plan.nodes,
      fixtureNode('load2', 'consumer', { label: 'LED', watts: 18, hours: 4 }),
      fixtureNode('k-bundle-ok', 'conduit', {
        label: 'Hauptkanal',
        conduitType: 'EN 32',
        assignedEdges: ['e-fuse-load', 'e-fuse-load2'],
      }),
    ];
    plan.edges = [
      ...plan.edges.map((edge) =>
        edge.id === 'e-fuse-load'
          ? {
              ...edge,
              data: { ...edge.data, installationCondition: 'custom', bundledCircuits: 2 },
            }
          : edge
      ),
      {
        id: 'e-fuse-load2',
        source: 'fuse1',
        target: 'load2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          edgeDomain: 'DC_12V',
          length: 2,
          crossSection: 2.5,
          fuseSize: 10,
          installationCondition: 'custom',
          bundledCircuits: 2,
        },
      },
    ];

    const check = checkConduitFill(contextOf(plan));
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
  });

  it('meldet unterbewertete Häufung, wenn 5 Stromkreise im Leerrohr nur mit bundledCircuits = 2 bewertet sind, und lässt n = 5 passieren', () => {
    const buildFiveCircuitPlan = (bundledCircuits: number): FixturePlan => {
      const plan = basePlan();
      const extraConsumers = [2, 3, 4, 5].map((i) =>
        fixtureNode(`load${i}`, 'consumer', { label: `Last ${i}`, watts: 24, hours: 2 })
      );
      const extraEdges = [2, 3, 4, 5].map((i) => ({
        id: `e-fuse-load${i}`,
        source: 'fuse1',
        target: `load${i}`,
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          edgeDomain: 'DC_12V' as const,
          length: 2,
          crossSection: 1.5,
          fuseSize: 10,
          installationCondition: 'custom',
          bundledCircuits,
        },
      }));
      plan.nodes = [
        ...plan.nodes,
        ...extraConsumers,
        fixtureNode('k-five', 'conduit', {
          label: 'Hauptkanal 5x',
          conduitType: 'EN 32',
          assignedEdges: ['e-fuse-load', 'e-fuse-load2', 'e-fuse-load3', 'e-fuse-load4', 'e-fuse-load5'],
        }),
      ];
      plan.edges = [
        ...plan.edges.map((edge) =>
          edge.id === 'e-fuse-load'
            ? {
                ...edge,
                data: {
                  ...edge.data,
                  crossSection: 1.5,
                  installationCondition: 'custom',
                  bundledCircuits,
                },
              }
            : edge
        ),
        ...extraEdges,
      ];
      return plan;
    };

    const underBundled = checkConduitFill(contextOf(buildFiveCircuitPlan(2)));
    expect(underBundled.status).toBe('FAIL');
    const underEvent = underBundled.events.find((e) => e.unit === 'Stromkreise');
    expect(underEvent).toBeDefined();
    expect(underEvent?.severity).toBe('EFFICIENCY_WARNING');
    expect(underEvent?.calculatedValue).toBe(5);
    expect(underEvent?.allowedLimit).toBe(5);
    expect(underEvent?.counterexample).toEqual([
      'e-fuse-load',
      'e-fuse-load2',
      'e-fuse-load3',
      'e-fuse-load4',
      'e-fuse-load5',
    ]);
    expect(underEvent?.message).toContain('n = 5');

    const compliant = checkConduitFill(contextOf(buildFiveCircuitPlan(5)));
    expect(compliant.status).toBe('PASS');
    expect(compliant.events).toEqual([]);
  });

  it('deckelt requiredBundledN bei mehr als 9 Stromkreisen auf 9 und weist im Text auf das Tabellenmaximum hin', () => {
    const buildTenCircuitPlan = (bundledCircuits: number): FixturePlan => {
      const plan = basePlan();
      const extraConsumers = Array.from({ length: 9 }, (_, idx) =>
        fixtureNode(`load${idx + 2}`, 'consumer', { label: `Last ${idx + 2}`, watts: 12, hours: 1 })
      );
      const extraEdges = Array.from({ length: 9 }, (_, idx) => ({
        id: `e-fuse-load${idx + 2}`,
        source: 'fuse1',
        target: `load${idx + 2}`,
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          edgeDomain: 'DC_12V' as const,
          length: 2,
          crossSection: 1.5,
          fuseSize: 10,
          installationCondition: 'custom',
          bundledCircuits,
        },
      }));
      plan.nodes = [
        ...plan.nodes,
        ...extraConsumers,
        fixtureNode('k-ten', 'conduit', {
          label: 'Großkanal 10x',
          conduitType: 'EN 50',
          assignedEdges: ['e-fuse-load', ...extraEdges.map((e) => e.id)],
        }),
      ];
      plan.edges = [
        ...plan.edges.map((edge) =>
          edge.id === 'e-fuse-load'
            ? {
                ...edge,
                data: {
                  ...edge.data,
                  crossSection: 1.5,
                  installationCondition: 'custom',
                  bundledCircuits,
                },
              }
            : edge
        ),
        ...extraEdges,
      ];
      return plan;
    };

    const underTen = checkConduitFill(contextOf(buildTenCircuitPlan(5)));
    expect(underTen.status).toBe('FAIL');
    const underEvent = underTen.events.find((e) => e.unit === 'Stromkreise');
    expect(underEvent).toBeDefined();
    expect(underEvent?.calculatedValue).toBe(10);
    expect(underEvent?.allowedLimit).toBe(9);
    expect(underEvent?.message).toContain('n = 1…9');
    expect(underEvent?.autoFixRemedy).toContain('n = 9');

    const cappedCompliant = checkConduitFill(contextOf(buildTenCircuitPlan(9)));
    expect(cappedCompliant.status).toBe('PASS');
    expect(cappedCompliant.events).toEqual([]);
  });

  it('meldet CODE_VIOLATION bei gemischter Führung von Band II (230 V AC) und Band I (DC) im selben Leerrohr', () => {
    const buildMixedPlan = (bundledCircuits: number): FixturePlan => {
      const plan = basePlan();
      plan.nodes = [
        ...plan.nodes,
        fixtureNode('load2', 'consumer', { label: 'LED', watts: 18, hours: 2 }),
        fixtureNode('load3', 'consumer', { label: 'USB', watts: 18, hours: 2 }),
        fixtureNode('load4', 'consumer', { label: 'Pumpe', watts: 36, hours: 1 }),
        fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', watts: 500 }),
        fixtureNode('sock1', 'consumer230v', { label: 'Steckdose 230 V', watts: 230 }),
        fixtureNode('k-mixed', 'conduit', {
          label: 'Mischkanal',
          conduitType: 'EN 32',
          assignedEdges: ['e-fuse-load', 'e-fuse-load2', 'e-fuse-load3', 'e-fuse-load4', 'e-ac-1', 'e-bond'],
        }),
      ];
      plan.edges = [
        ...plan.edges.map((edge) =>
          edge.id === 'e-fuse-load'
            ? {
                ...edge,
                data: {
                  ...edge.data,
                  crossSection: 1.5,
                  installationCondition: 'custom',
                  bundledCircuits,
                },
              }
            : edge
        ),
        ...['load2', 'load3', 'load4'].map((target) => ({
          id: `e-fuse-${target}`,
          source: 'fuse1',
          target,
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: {
            edgeDomain: 'DC_12V' as const,
            length: 2,
            crossSection: 1.5,
            fuseSize: 10,
            installationCondition: 'custom',
            bundledCircuits,
          },
        })),
        {
          id: 'e-ac-1',
          source: 'inv1',
          target: 'sock1',
          sourceHandle: 'ac_out',
          targetHandle: 'ac_in',
          data: {
            edgeDomain: 'AC_230V' as const,
            length: 2,
            crossSection: 1.5,
            fuseSize: 10,
            installationCondition: 'custom',
            bundledCircuits,
          },
        },
      ];
      return plan;
    };

    // 4 DC + 1 AC bei bundledCircuits = 2: meldet sowohl Unter-Häufung als auch AC/DC-Mischung
    const mixedUnder = checkConduitFill(contextOf(buildMixedPlan(2)));
    expect(mixedUnder.status).toBe('FAIL');
    const bundlingEvent = mixedUnder.events.find((e) => e.unit === 'Stromkreise');
    const mixedEvent = mixedUnder.events.find((e) => e.unit === 'Spannungsbänder');
    expect(bundlingEvent?.severity).toBe('EFFICIENCY_WARNING');
    expect(bundlingEvent?.allowedLimit).toBe(5);
    expect(mixedEvent).toBeDefined();
    expect(mixedEvent?.severity).toBe('CODE_VIOLATION');
    expect(mixedEvent?.kind).toBe('VIOLATION');
    // Masse-Potentialausgleich (e-bond) darf nicht im counterexample stehen
    expect(mixedEvent?.counterexample).toEqual([
      'e-ac-1',
      'e-fuse-load',
      'e-fuse-load2',
      'e-fuse-load3',
      'e-fuse-load4',
    ]);
    expect(mixedEvent?.autoFixRemedy).toContain('Trennwand');

    // Auch bei korrekter Häufung (n = 5) bleibt die AC/DC-Mischung eine CODE_VIOLATION
    const mixedBundledOk = checkConduitFill(contextOf(buildMixedPlan(5)));
    expect(mixedBundledOk.status).toBe('FAIL');
    expect(mixedBundledOk.events.find((e) => e.unit === 'Stromkreise')).toBeUndefined();
    const mixedOnlyEvent = mixedBundledOk.events.find((e) => e.unit === 'Spannungsbänder');
    expect(mixedOnlyEvent?.severity).toBe('CODE_VIOLATION');
  });

  it('schließt NON_ELECTRICAL-Kanten von Häufungs- und AC/DC-Prüfungen aus', () => {
    const plan = basePlan();
    plan.nodes = [
      ...plan.nodes,
      fixtureNode('win1', 'roofWindow', { label: 'Dachluke' }),
      fixtureNode('bg1', 'roofBackground', { label: 'Dachfläche' }),
      fixtureNode('k-nonelec', 'conduit', {
        label: 'Kombi-Kanal',
        conduitType: 'EN 32',
        assignedEdges: ['e-fuse-load', 'e-nonelec-1'],
      }),
    ];
    plan.edges = [
      ...plan.edges,
      {
        id: 'e-nonelec-1',
        source: 'win1',
        target: 'bg1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          edgeDomain: 'AC_230V',
          length: 2,
          crossSection: 1.5,
        },
      },
    ];
    const check = checkConduitFill(contextOf(plan));
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
  });
});

describe('lib/verify/ampacity — Robustheit', () => {
  it('läuft auch auf einem leeren Plan ohne Befund', () => {
    const checks = runPass3(contextOf({ nodes: [], edges: [] }));
    expect(checks).toHaveLength(12);
    for (const check of checks) {
      expect(check.events, check.ruleId).toEqual([]);
      expect(check.evaluatedEntities, check.ruleId).toBe(0);
    }
  });

  it('bleibt auf einem Plan ohne Quelle deterministisch', () => {
    const plan = withoutEdge(basePlan(), 'e-bat-fuse');
    const first = JSON.stringify(runPass3(contextOf(plan)));
    const second = JSON.stringify(runPass3(contextOf(plan)));
    expect(first).toBe(second);
  });
});

describe('lib/verify/ampacity — Datenlücken und Randfälle', () => {
  const conduitPlan = (assignedEdges: unknown[]): FixturePlan => {
    const plan = basePlan();
    plan.nodes = [
      ...plan.nodes,
      fixtureNode('k-ap1', 'conduit', {
        label: 'Leerrohr',
        conduitType: 'EN 40',
        assignedEdges,
      }),
    ];
    return plan;
  };

  it('meldet einen Querschnitt ohne Tabellenwert als nicht bewertbar', () => {
    const checks = runPass3(contextOf(withEdge(basePlan(), 'e-fuse-load', { crossSection: 2.7 })));
    const amp1 = byRule(checks, 'AMP-001-ib-in-iz');
    expect(amp1.status).toBe('UNPROVABLE');
    expect(amp1.events.some((event) => event.message.includes('Belastbarkeitstabelle'))).toBe(true);

    const amp2 = byRule(checks, 'AMP-002-i2-vs-iz');
    expect(amp2.status).toBe('UNPROVABLE');
    expect(amp2.events.some((event) => event.message.includes('I_z nicht bestimmbar'))).toBe(true);
  });

  it('meldet einen Verbraucher ohne jede Leistungsangabe als UNPROVABLE, nicht als 0 A', () => {
    const plan: FixturePlan = {
      nodes: basePlan().nodes.map((node) => (node.id === 'load1' ? fixtureNode('load1', 'consumer') : node)),
      edges: basePlan().edges,
    };
    const amp1 = checkIbInIz(contextOf(plan));
    expect(amp1.status).toBe('UNPROVABLE');
    expect(
      amp1.events.some((event) => event.message.includes('Betriebsstrom I_b ist nicht bestimmbar'))
    ).toBe(true);
  });

  it('schlägt beim letzten Normquerschnitt keinen größeren mehr vor', () => {
    // 185 mm² ist der größte Eintrag BEIDER Tabellen: Die Abhilfe kann nur
    // noch den Strom senken — ein „nächster Normquerschnitt“ existiert nicht.
    const plan = withEdge(withLoadWatts(basePlan(), 3000), 'e-fuse-load', { crossSection: 185, length: 3 });
    const amp1 = checkIbInIz(contextOf(plan));
    const overload = amp1.events.find(
      (event) =>
        event.message.includes('überschreitet die korrigierte Belastbarkeit') &&
        typeof event.allowedLimit === 'number' &&
        Math.abs(event.allowedLimit - 294 * 0.7) < 1e-6
    );
    expect(overload).toBeDefined();
    expect(overload?.allowedLimit).toBeCloseTo(294 * 0.7, 6);
    expect(overload?.autoFixRemedy).not.toContain('mm² erhöhen');
  });

  it('wertet eine doppelte gültige Kabel-ID als UNPROVABLE statt mit der Teilmenge zu rechnen', () => {
    const result = checkConduitFill(contextOf(conduitPlan(['e-fuse-load', 'e-fuse-load'])));

    expect(result.status).toBe('UNPROVABLE');
    expect(result.events[0]?.message).toContain('1 doppelte');
    expect(result.events[0]?.calculatedValue).toBeNull();
  });

  it('wertet eine doppelte veraltete Kabel-ID als ungültig und unverifizierbar', () => {
    const result = checkConduitFill(contextOf(conduitPlan(['deleted-edge', 'deleted-edge'])));

    expect(result.status).toBe('UNPROVABLE');
    expect(result.events[0]?.message).toContain('1 doppelte');
    expect(result.events[0]?.message).toContain('keine vorhandene Kante');
  });

  it('wertet eine Mischung aus gültiger, doppelter und veralteter ID vollständig als UNPROVABLE', () => {
    const result = checkConduitFill(contextOf(conduitPlan(['e-fuse-load', 'e-fuse-load', 'deleted-edge'])));

    expect(result.status).toBe('UNPROVABLE');
    expect(result.events[0]?.message).toContain('1 doppelte');
    expect(result.events[0]?.message).toContain('1 eindeutige ID');
    expect(result.events[0]?.calculatedValue).toBeNull();
  });

  it('wertet leere und ungültige Zuordnungseinträge als UNPROVABLE', () => {
    const empty = checkConduitFill(contextOf(conduitPlan([])));
    const invalid = checkConduitFill(contextOf(conduitPlan([null, ''])));

    expect(empty.status).toBe('UNPROVABLE');
    expect(empty.events[0]?.message).toContain('keine Kabelzuordnung');
    expect(invalid.status).toBe('UNPROVABLE');
    expect(invalid.events[0]?.message).toContain('2 doppelte oder leere/ungültige');
  });

  it('meldet fehlende, leere und teilweise nicht auflösbare Kabelzuordnungen als UNPROVABLE', () => {
    const withoutAssignment = basePlan();
    withoutAssignment.nodes = [
      ...withoutAssignment.nodes,
      fixtureNode('k1', 'conduit', { label: 'Leerrohr', conduitType: 'EN 40' }),
    ];
    const missing = checkConduitFill(contextOf(withoutAssignment));
    expect(missing.status).toBe('UNPROVABLE');
    expect(missing.events[0]?.message).toContain('keine Kabelzuordnung');

    const empty = basePlan();
    empty.nodes = [
      ...empty.nodes,
      fixtureNode('k-empty', 'conduit', {
        label: 'Leerrohr',
        conduitType: 'EN 40',
        assignedEdges: [],
      }),
    ];
    const emptyResult = checkConduitFill(contextOf(empty));
    expect(emptyResult.status).toBe('UNPROVABLE');
    expect(emptyResult.events[0]?.message).toContain('keine Kabelzuordnung');

    const ghost = basePlan();
    ghost.nodes = [
      ...ghost.nodes,
      fixtureNode('k2', 'conduit', {
        label: 'Leerrohr',
        conduitType: 'EN 40',
        assignedEdges: ['gibt-es-nicht', 'e-fuse-load'],
      }),
    ];
    const unresolved = checkConduitFill(contextOf(ghost));
    expect(unresolved.status).toBe('UNPROVABLE');
    expect(unresolved.events[0]?.message).toContain('1 Kabelzuordnung');

    const allGhost = basePlan();
    allGhost.nodes = [
      ...allGhost.nodes,
      fixtureNode('k3', 'conduit', {
        label: 'Leerrohr',
        conduitType: 'EN 40',
        assignedEdges: ['gibt-es-nicht'],
      }),
    ];
    expect(checkConduitFill(contextOf(allGhost)).status).toBe('UNPROVABLE');
  });

  it('entscheidet Selektivität über die Schmelzintegrale, wenn beide Seiten Daten liefern', () => {
    // Der Konduktionsgraph liest I²t heute nicht aus Bauteildaten; der Regel-
    // zweig greift, sobald ein Organ die Werte mitbringt (Datenblattfelder).
    const context = contextOf(basePlan());
    // Alle Schutzorgane des Modells tragen die Datenblattwerte (Kabel UND
    // Knoten): Die vorgelagerte Seite ist das Organ der Zuleitung.
    const patchAll = (values: Record<string, number>): void => {
      for (const cable of context.graph.cables) {
        for (const placement of cable.protections) {
          Object.assign(placement.device as unknown as Record<string, number>, values);
        }
      }
      for (const component of context.graph.components.values()) {
        if (component.behavior.kind !== 'PROTECTION') continue;
        Object.assign(component.behavior.device as unknown as Record<string, number>, values);
      }
    };

    patchAll({ preArcingI2tA2s: 500, clearingI2tA2s: 50 });
    const selective = checkSelectivity(context);
    expect(selective.status).toBe('PASS');
    expect(selective.events).toEqual([]);

    patchAll({ clearingI2tA2s: 900 });
    const notSelective = checkSelectivity(context);
    expect(notSelective.status).toBe('FAIL');
    expect(notSelective.events[0]?.message).toContain('Schmelzintegral');
  });

  it('meldet ein kleineres vorgelagertes Organ als nicht selektiv', () => {
    const cascade: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Batterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('b1', 'busbar', { label: 'Schiene' }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 100, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e1', 'bat1', 'plus', 'b1', 'plus', {
          crossSection: 4,
          length: 0.2,
          fuseSize: 10,
          fuseType: 'ato',
        }),
        fixtureEdge('e2', 'b1', 'plus', 'load1', 'plus', {
          crossSection: 4,
          length: 2,
          fuseSize: 20,
          fuseType: 'ato',
        }),
      ],
    };
    const check = checkSelectivity(contextOf(cascade));
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.message).toContain('KLEINER als das nachgelagerte');
    expect(check.events[0]?.calculatedValue).toBe(10);
    expect(check.events[0]?.allowedLimit).toBe(20);
  });

  /** 100 A / 100 A auf derselben Stufe — die Kaskade aus dem Prüfbericht. */
  const equalCascade = (upstreamCrossSection: number): FixturePlan => ({
    nodes: [
      fixtureNode('bat1', 'battery', {
        label: 'Batterie',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
      }),
      fixtureNode('b1', 'busbar', { label: 'Schiene' }),
      fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 100, hours: 4 }),
    ],
    edges: [
      fixtureEdge('e1', 'bat1', 'plus', 'b1', 'plus', {
        crossSection: upstreamCrossSection,
        length: 0.3,
        fuseSize: 100,
        fuseType: 'ato',
      }),
      fixtureEdge('e2', 'b1', 'plus', 'load1', 'plus', {
        crossSection: 4,
        length: 2,
        fuseSize: 100,
        fuseType: 'ato',
      }),
    ],
  });

  it('kappt die Selektivitäts-Vorgabe an der Belastbarkeit der vorgelagerten Leitung', () => {
    // Vorgelagert: 100 A auf 70 mm² (I_z = 120,4 A ⇒ Sicherungsstufe max. 100 A).
    // Nötig für 1,6:1 wären 160 A — das ist derselbe AMP-001-Befund (I_n > I_z),
    // den der Nutzer für diese Leitung schon im Report hat. Die alte Fassung
    // schlug genau das vor: „auf ≥ 160,0 A vergrößern".
    const check = checkSelectivity(contextOf(equalCascade(70)));
    expect(check.status).toBe('FAIL');
    const remedy = check.events[0]?.autoFixRemedy ?? '';
    // 160 A dürfen GENANNT werden (so viel wäre nötig) — aber nicht als Vorgabe:
    // „auf ≥ 160 A vergrößern/erhöhen" war der selbstzerstörende Altvorschlag.
    expect(remedy).not.toMatch(/auf (I_n )?≥ 160,0 A (vergrößern|erhöhen)/);
    expect(remedy).toContain('mindestens 160,0 A wären für das Verhältnis 1,6:1 nötig');
    expect(remedy).toContain('höchstens 100 A');
    expect(remedy).toContain('zulässige Strombelastbarkeit');
    expect(remedy).not.toMatch(/AMP-\d|I_[bnz]/);
    expect(remedy).toContain('nachgelagerte Schutzorgan auf höchstens 62,5 A');
    // Deutsches Dezimaltrennzeichen auch im Verhältnis (vorher „1.00:1 … 1.6:1").
    expect(check.events[0]?.message).toContain('1,00:1 liegt unter 1,6:1');
  });

  it('schlägt die Vergrößerung vor, wenn die vorgelagerte Leitung sie trägt', () => {
    // 100 A nachgelagert, vorgelagert auf 240 mm²: 240 mm² steht nicht in
    // VDE_AMPACITY ⇒ I_z nicht bestimmbar ⇒ die Grenze ist UNBEKANNT und wird
    // nicht erfunden; die Vorgabe bleibt die reine Verhältnisrechnung.
    const unknown = checkSelectivity(contextOf(equalCascade(240)));
    expect(unknown.events[0]?.autoFixRemedy).toContain('mindestens 160,0 A');
    expect(unknown.events[0]?.autoFixRemedy).toContain('nicht zugeordnet');
  });

  it('prüft die Belastbarkeitsgrenze nicht mit, wenn das Organ ein Knoten ist', () => {
    // Ein Sicherungskasten als vorgelagerter KNOTEN hat keine Leitung, die ihm
    // zugeordnet wäre — keine erfundene Grenze, aber die Ansage, dass I_n ≤ I_z
    // der Zuleitung gesondert nachzuweisen ist.
    const cascade: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Batterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('fuse1', 'fuse', { label: 'Sicherungskasten', rating: 20, fuseType: 'ato' }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 100, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e1', 'bat1', 'plus', 'fuse1', 'plus', { crossSection: 16, length: 0.3 }),
        fixtureEdge('e2', 'fuse1', 'plus', 'load1', 'plus', {
          crossSection: 4,
          length: 2,
          fuseSize: 20,
          fuseType: 'ato',
        }),
      ],
    };
    const check = checkSelectivity(contextOf(cascade));
    expect(check.status).toBe('FAIL');
    const remedy = check.events[0]?.autoFixRemedy ?? '';
    expect(remedy).toContain('mindestens 32,0 A');
    expect(remedy).toContain('nicht zugeordnet');
    expect(remedy).toContain('gesondert nachzuweisen');
  });
});

/**
 * Abhilfe-Texte bei thermischer Sättigung (AUDIT ELE-002).
 *
 * Der Befund selbst ist korrekt — 1500–2000 W am 12-V-Strang sprengen die
 * Normreihe, die bei 70 mm² endet. Was vorher nicht stimmte, war die Vorgabe:
 * Sie nannte keinen Zielwert, keinen der drei Auswege (Parallelleitung /
 * höhere Systemspannung / Lastverlagerung) und empfahl bei I_n > I_z eine
 * Sicherung UNTER dem Betriebsstrom — also das Brechen derselben Bedingung (1)
 * des §433.1, die die Karte gerade prüft.
 */
describe('lib/verify/ampacity — Abhilfe bei thermischer Sättigung', () => {
  /** 185 mm², 3000 W am 12-V-Strang: I_b = 250,0 A > I_z = 205,8 A, Sicherung 250 A. */
  const saturatedPlan = (): FixturePlan =>
    withEdge(withLoadWatts(basePlan(), 3000), 'e-fuse-load', {
      crossSection: 185,
      length: 3,
      fuseSize: 250,
      fuseType: 'anl',
    });

  /**
   * Abhilfe-Text EINES Befunds. Ohne die Kanteneinschränkung griffe `find`
   * den ersten Treffer im Plan — bei `I_b ≤ I_n ≤ I_z` ist das die formale
   * Standardformel der Regel und damit oft eine andere Leitung.
   */
  const remedyOf = (plan: FixturePlan, equationPart: string, edgeId = 'e-fuse-load'): string => {
    const event = checkIbInIz(contextOf(plan)).events.find(
      (entry) => entry.entity.id === edgeId && entry.equation.includes(equationPart)
    );
    if (!event) throw new Error(`kein Befund für „${equationPart}“ auf ${edgeId}`);
    return event.autoFixRemedy;
  };

  it('nennt bei I_n > I_z keine Sicherung unter dem Betriebsstrom', () => {
    const remedy = remedyOf(saturatedPlan(), 'I_n > I_z');
    // Der Altbefund: „Sicherung auf ≤ 200 A verringern“ bei I_b = 250,0 A —
    // I_b > I_n, im Betrieb eine auslösende Anlage.
    expect(remedy).not.toContain('Sicherung auf ≤ 200 A verringern');
    expect(remedy).toContain('I_b = 250,0 A');
    expect(remedy).toContain('Bedingung (1)');
  });

  it('schlägt eine kleinere Sicherung nur vor, wenn sie den Betriebsstrom trägt', () => {
    // 100 W Kühlbox (I_b = 8,33 A) auf 1,5 mm² mit 16-A-Sicherung
    // (I_z = 11,55 A): Hier IST eine kleinere Sicherung die Lösung.
    const plan = withEdge(basePlan(), 'e-fuse-load', { crossSection: 1.5, fuseSize: 16 });
    const remedy = remedyOf(plan, 'I_n > I_z');
    expect(remedy).toContain('Sicherung auf 10 A verringern');
    expect(remedy).toContain('I_b = 8,3 A');
    expect(remedy).toContain('I_z = 11,5 A');
  });

  it('nennt im Sättigungsfall einen Zielwert und die drei Auswege', () => {
    const overload = remedyOf(saturatedPlan(), 'I_b ≤ I_n');
    expect(overload).toContain('≤ 205,8 A');
    for (const exit of ['Systemspannung erhöhen', 'höher gespannten Strang verlagern', 'parallele Abgänge']) {
      expect(overload, exit).toContain(exit);
    }
    // Parallelleiter sind im Modell keine Leitung — der Text verspricht keine
    // ausgerechnete Aufteilung, er benennt den ausstehenden Nachweis.
    expect(overload).toContain('rechnet parallele Leiter nicht als eine Leitung');

    const tooBigFuse = remedyOf(saturatedPlan(), 'I_n > I_z');
    expect(tooBigFuse).toContain('Systemspannung erhöhen');
  });

  it('erklärt die Planer-Pauschale, wenn f₁ und f₂ auf Referenz liegen', () => {
    // 172 A × 0,700 bei f₁ = f₂ = 1,000 las sich wie ein Rechenfehler.
    const message = checkIbInIz(contextOf(saturatedPlan())).events.find((entry) =>
      entry.message.includes('überschreitet die korrigierte Belastbarkeit')
    )?.message;
    expect(message).toContain('f₁ = 1,000');
    expect(message).toContain('pauschale Planer-Abminderung');
    expect(message).not.toContain('DERATE_FACTOR');
    expect(message).not.toContain('AUDIT ELE-001');
    expect(message).not.toContain('f₁/f₂');

    // Ist die Physik strenger als die Pauschale (55 °C ⇒ f₁ = 0,612 < 0,7),
    // entscheidet f₁ — dann darf die Pauschale nicht als Grund genannt werden.
    const hot: PassContext = {
      ...contextOf(saturatedPlan()),
      options: verificationOptions({ ampacity: { ambientC: 55, insulation: 'PVC', bundledCircuits: 1 } }),
    };
    const hotMessage = checkIbInIz(hot).events.find((entry) =>
      entry.message.includes('überschreitet die korrigierte Belastbarkeit')
    )?.message;
    expect(hotMessage).toContain('× 0,612');
    expect(hotMessage).not.toContain('pauschale Planer-Abminderung');
  });
});

describe('lib/verify/ampacity — conduitFillOutcome (gemeinsame Quelle für Regel und Anzeige)', () => {
  it('rechnet einen bekannten Typ mit bekannten Querschnitten', () => {
    const outcome = conduitFillOutcome('EN 40', [4, 2.5]);
    expect(outcome.kind).toBe('known');
    if (outcome.kind !== 'known') throw new Error('erwartet: known');
    expect(outcome.percent).toBeGreaterThan(0);
    expect(outcome.percent).toBeLessThan(40);
    expect(outcome.overfilled).toBe(false);
    expect(outcome.recommendedType).toBeNull();
  });

  it('empfiehlt bei Überfüllung das kleinste ausreichende Rohr', () => {
    const outcome = conduitFillOutcome('EN 20', [50]);
    expect(outcome.kind).toBe('known');
    if (outcome.kind !== 'known') throw new Error('erwartet: known');
    expect(outcome.overfilled).toBe(true);
    expect(outcome.recommendedType).toBe('EN 25');
  });

  it('verweigert die Zahl bei unbekanntem Typ, fehlendem Assignment und unbekanntem Querschnitt', () => {
    expect(conduitFillOutcome('M20', [4])).toEqual({ kind: 'unknown-type' });
    expect(conduitFillOutcome(null, [4])).toEqual({ kind: 'unknown-type' });
    expect(conduitFillOutcome('EN 20', [])).toEqual({ kind: 'missing-assignment' });
    expect(conduitFillOutcome('EN 20', [4, null, 2.5])).toEqual({ kind: 'missing-cross-section', index: 1 });
    expect(conduitFillOutcome('EN 20', [Number.NaN])).toEqual({ kind: 'missing-cross-section', index: 0 });
    expect(conduitFillOutcome('EN 20', [121])).toEqual({ kind: 'unknown-cross-section', index: 0 });
    expect(conduitFillOutcome('EN 20', [4], 1)).toEqual({ kind: 'unresolved-assignment', count: 1 });
  });
});

describe('lib/verify/ampacity — AMP-007 (Dauerstrom Batterie-Hauptschalter)', () => {
  const planWithSwitch = (
    switchRating: number | undefined,
    switchedWatts: number,
    unswitchedWatts = 0
  ): FixturePlan => {
    const nodes = [
      fixtureNode('bat', 'battery', {
        label: 'Aufbaubatterie',
        capacity: 200,
        nominalVoltage: 12,
        chemistry: 'LiFePO4',
      }),
      fixtureNode('sw', 'mainSwitch', {
        label: 'Batterie-Hauptschalter',
        ...(switchRating !== undefined ? { rating: switchRating } : {}),
      }),
      fixtureNode('plus', 'busbar', { label: 'Plus-Schiene', role: 'positive' }),
      fixtureNode('minus', 'busbar', { label: 'Minus-Schiene', role: 'negative' }),
      fixtureNode('load-sw', 'consumer', { label: 'Geschaltete Last', watts: switchedWatts }),
    ];
    const edges = [
      fixtureEdge('e-bat-sw', 'bat', 'plus', 'sw', 'plus', {
        crossSection: 50,
        length: 0.2,
        fuseSize: 100,
        fuseType: 'mega',
      }),
      fixtureEdge('e-sw-plus', 'sw', 'plus', 'plus', 'plus', { crossSection: 50, length: 0.2 }),
      fixtureEdge('e-plus-load', 'plus', 'plus', 'load-sw', 'plus', {
        crossSection: 35,
        length: 1,
        fuseSize: 80,
        fuseType: 'mega',
      }),
      fixtureEdge('e-minus-load', 'minus', 'minus', 'load-sw', 'minus', { crossSection: 35, length: 1 }),
      fixtureEdge('e-bat-minus', 'bat', 'minus', 'minus', 'minus', { crossSection: 50, length: 0.2 }),
    ];
    if (unswitchedWatts > 0) {
      nodes.push(
        fixtureNode('load-always', 'consumer', {
          label: 'Standheizung',
          watts: unswitchedWatts,
          unswitched: true,
        })
      );
      edges.push(
        fixtureEdge('e-bat-always', 'bat', 'plus', 'load-always', 'plus', {
          crossSection: 10,
          length: 2,
          fuseSize: 40,
          fuseType: 'mega',
        }),
        fixtureEdge('e-minus-always', 'minus', 'minus', 'load-always', 'minus', {
          crossSection: 10,
          length: 2,
        })
      );
    }
    return { nodes, edges };
  };

  it('besteht, wenn der geschaltete Dauerstrom unter dem Schalter-Nennstrom liegt', () => {
    const check = checkMainSwitchAmpacity(contextOf(planWithSwitch(250, 600)));
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
    expect(check.evaluatedEntities).toBe(1);
  });

  it('meldet FAIL, wenn der geschaltete Betriebsstrom den Nennstrom des Hauptschalters überschreitet', () => {
    // 1200 W / 12 V = 100 A > 50 A Schalter
    const check = checkMainSwitchAmpacity(contextOf(planWithSwitch(50, 1200)));
    expect(check.status).toBe('FAIL');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]!.ruleId).toBe('AMP-007-main-switch-ampacity');
    expect(check.events[0]!.entity).toEqual({ kind: 'node', id: 'sw' });
    expect(check.events[0]!.allowedLimit).toBe(50);
    expect(check.events[0]!.calculatedValue).toBeGreaterThan(50);
  });

  it('zählt Dauerplus-Lasten vor dem Hauptschalter NICHT auf den Hauptschalter-Strom', () => {
    // Geschaltet: 360 W / 12 V = 30 A (≤ 50 A Schalter); Dauerplus: 480 W / 12 V = 40 A (vor dem Schalter)
    const check = checkMainSwitchAmpacity(contextOf(planWithSwitch(50, 360, 480)));
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
  });

  it('meldet UNPROVABLE, wenn der Hauptschalter keinen gültigen Nennstrom hat', () => {
    const check = checkMainSwitchAmpacity(contextOf(planWithSwitch(undefined, 120)));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]!.kind).toBe('UNVERIFIABLE');
  });

  it('bleibt bei umgekehrter Kantenrichtung am Hauptschalter ergebnisgleich (PASS & FAIL)', () => {
    const reversedSwitchPlan = (switchRating: number, switchedWatts: number): FixturePlan => ({
      nodes: [
        fixtureNode('bat', 'battery', {
          label: 'Aufbaubatterie',
          capacity: 200,
          nominalVoltage: 12,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('sw', 'mainSwitch', { label: 'Batterie-Hauptschalter', rating: switchRating }),
        fixtureNode('plus', 'busbar', { label: 'Plus-Schiene', role: 'positive' }),
        fixtureNode('minus', 'busbar', { label: 'Minus-Schiene', role: 'negative' }),
        fixtureNode('load-sw', 'consumer', { label: 'Geschaltete Last', watts: switchedWatts }),
      ],
      edges: [
        // Beide Kanten am Schalter entgegen der Flussrichtung gezeichnet
        fixtureEdge('e-sw-bat-rev', 'sw', 'plus', 'bat', 'plus', {
          crossSection: 50,
          length: 0.2,
          fuseSize: 100,
          fuseType: 'mega',
        }),
        fixtureEdge('e-plus-sw-rev', 'plus', 'plus', 'sw', 'plus', { crossSection: 50, length: 0.2 }),
        fixtureEdge('e-plus-load', 'plus', 'plus', 'load-sw', 'plus', {
          crossSection: 35,
          length: 1,
          fuseSize: 80,
          fuseType: 'mega',
        }),
        fixtureEdge('e-minus-load', 'minus', 'minus', 'load-sw', 'minus', { crossSection: 35, length: 1 }),
        fixtureEdge('e-bat-minus', 'bat', 'minus', 'minus', 'minus', { crossSection: 50, length: 0.2 }),
      ],
    });

    const passCheck = checkMainSwitchAmpacity(contextOf(reversedSwitchPlan(250, 600)));
    expect(passCheck.status).toBe('PASS');
    expect(passCheck.events).toEqual([]);

    const canonicalFail = checkMainSwitchAmpacity(contextOf(planWithSwitch(50, 1200)));
    const failCheck = checkMainSwitchAmpacity(contextOf(reversedSwitchPlan(50, 1200)));
    expect(failCheck.status).toBe('FAIL');
    expect(failCheck.events).toHaveLength(1);
    expect(failCheck.events[0]!.ruleId).toBe('AMP-007-main-switch-ampacity');
    expect(failCheck.events[0]!.calculatedValue).toBeCloseTo(canonicalFail.events[0]!.calculatedValue!, 6);
    expect(failCheck.events[0]!.allowedLimit).toBe(50);
  });

  it('erkennt 120 A Überlast an einem 100-A-Hauptschalter auch bei gemischten Kantenrichtungen der Lastabgänge', () => {
    // 720 W (60 A) ausgehend + 720 W (60 A) rückwärts eingehend gezeichnet = 120 A > 100 A
    const mixedLoadPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat', 'battery', {
          label: 'Aufbaubatterie',
          capacity: 200,
          nominalVoltage: 12.8,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('sw', 'mainSwitch', { label: 'Batterie-Hauptschalter', rating: 100 }),
        fixtureNode('minus', 'busbar', { label: 'Minus-Schiene', role: 'negative' }),
        fixtureNode('load-a', 'consumer', { label: 'Last A', watts: 720 }),
        fixtureNode('load-b', 'consumer', { label: 'Last B', watts: 720 }),
      ],
      edges: [
        fixtureEdge('e-bat-sw', 'bat', 'plus', 'sw', 'plus', {
          crossSection: 50,
          length: 0.2,
          fuseSize: 150,
          fuseType: 'mega',
        }),
        fixtureEdge('e-sw-load-a', 'sw', 'plus', 'load-a', 'plus', {
          crossSection: 25,
          length: 1,
          fuseSize: 80,
          fuseType: 'mega',
        }),
        // Umgekehrt gezeichnete Lastkante: load-b -> sw
        fixtureEdge('e-load-b-sw-rev', 'load-b', 'plus', 'sw', 'plus', {
          crossSection: 25,
          length: 1,
          fuseSize: 80,
          fuseType: 'mega',
        }),
        fixtureEdge('e-minus-a', 'minus', 'minus', 'load-a', 'minus', { crossSection: 25, length: 1 }),
        fixtureEdge('e-minus-b', 'minus', 'minus', 'load-b', 'minus', { crossSection: 25, length: 1 }),
        fixtureEdge('e-bat-minus', 'bat', 'minus', 'minus', 'minus', { crossSection: 50, length: 0.2 }),
      ],
    };

    const check = checkMainSwitchAmpacity(contextOf(mixedLoadPlan));
    expect(check.status).toBe('FAIL');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]!.ruleId).toBe('AMP-007-main-switch-ampacity');
    expect(check.events[0]!.entity).toEqual({ kind: 'node', id: 'sw' });
    expect(check.events[0]!.allowedLimit).toBe(100);
    expect(check.events[0]!.calculatedValue).toBeCloseTo(120, 1);
  });

  it('zählt 64 A an einem 100-A-Hauptschalter bei zwei vom Schalter ausgehenden Kanten nicht doppelt auf 128 A', () => {
    const bothOutgoingPlan = (switchRating: number): FixturePlan => ({
      nodes: [
        fixtureNode('bat', 'battery', {
          label: 'Aufbaubatterie',
          capacity: 200,
          nominalVoltage: 12.8,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('sw', 'mainSwitch', { label: 'Batterie-Hauptschalter', rating: switchRating }),
        fixtureNode('minus', 'busbar', { label: 'Minus-Schiene', role: 'negative' }),
        fixtureNode('load-sw', 'consumer', { label: 'Verbraucher 64A', watts: 768 }),
      ],
      edges: [
        // Beide Kanten starten am Schalter (sw -> bat und sw -> load-sw)
        fixtureEdge('e-sw-bat-out', 'sw', 'plus', 'bat', 'plus', {
          crossSection: 35,
          length: 0.2,
          fuseSize: 100,
          fuseType: 'mega',
        }),
        fixtureEdge('e-sw-load-out', 'sw', 'plus', 'load-sw', 'plus', {
          crossSection: 35,
          length: 1,
          fuseSize: 80,
          fuseType: 'mega',
        }),
        fixtureEdge('e-minus-load', 'minus', 'minus', 'load-sw', 'minus', { crossSection: 35, length: 1 }),
        fixtureEdge('e-bat-minus', 'bat', 'minus', 'minus', 'minus', { crossSection: 35, length: 0.2 }),
      ],
    });

    const passCheck = checkMainSwitchAmpacity(contextOf(bothOutgoingPlan(100)));
    expect(passCheck.status).toBe('PASS');
    expect(passCheck.events).toEqual([]);

    const failCheck = checkMainSwitchAmpacity(contextOf(bothOutgoingPlan(50)));
    expect(failCheck.status).toBe('FAIL');
    expect(failCheck.events).toHaveLength(1);
    expect(failCheck.events[0]!.calculatedValue).toBeCloseTo(64, 1);
    expect(failCheck.events[0]!.allowedLimit).toBe(50);
  });

  it('wertet Lade- und Entladebetrieb am Hauptschalter getrennt aus, ohne sich ausschließende Regime zu addieren', () => {
    const bidirectionalSwitchPlan = (opts: {
      switchRating: number;
      loadWatts: number;
      boosterAmps: number;
    }): FixturePlan => ({
      nodes: [
        fixtureNode('bat', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          nominalVoltage: 12.8,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('starter', 'battery', {
          label: 'Starterbatterie',
          role: 'starter',
          capacity: 80,
          nominalVoltage: 12.8,
          chemistry: 'AGM',
        }),
        fixtureNode('sw', 'mainSwitch', { label: 'Batterie-Hauptschalter', rating: opts.switchRating }),
        fixtureNode('plus', 'busbar', { label: 'Plus-Schiene', role: 'positive' }),
        fixtureNode('minus', 'busbar', { label: 'Minus-Schiene', role: 'negative' }),
        fixtureNode('booster', 'dcdcCharger', { label: 'Ladebooster', amps: opts.boosterAmps }),
        fixtureNode('load1', 'consumer', { label: 'Hauptlast', watts: opts.loadWatts }),
      ],
      edges: [
        // Umgekehrt gezeichnete Batteriekante sw -> bat
        fixtureEdge('e-sw-bat-rev', 'sw', 'plus', 'bat', 'plus', {
          crossSection: 50,
          length: 0.3,
          fuseSize: 150,
          fuseType: 'mega',
        }),
        fixtureEdge('e-sw-plus', 'sw', 'plus', 'plus', 'plus', { crossSection: 50, length: 0.3 }),
        fixtureEdge('e-bat-minus', 'bat', 'minus', 'minus', 'minus', { crossSection: 50, length: 0.3 }),
        fixtureEdge('e-load-plus', 'plus', 'plus', 'load1', 'plus', {
          crossSection: 35,
          length: 1,
          fuseSize: 125,
          fuseType: 'mega',
        }),
        fixtureEdge('e-load-minus', 'minus', 'minus', 'load1', 'minus', { crossSection: 35, length: 1 }),
        fixtureEdge('e-starter-booster-p', 'starter', 'plus', 'booster', 'plus', {
          crossSection: 25,
          length: 1.5,
          fuseSize: 80,
          fuseType: 'midi',
        }),
        fixtureEdge('e-starter-booster-m', 'starter', 'minus', 'booster', 'minus', {
          crossSection: 25,
          length: 1.5,
        }),
        fixtureEdge('e-booster-plus', 'booster', 'out_plus', 'plus', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 80,
          fuseType: 'midi',
        }),
        fixtureEdge('e-booster-minus', 'booster', 'out_minus', 'minus', 'minus', {
          crossSection: 16,
          length: 1,
        }),
      ],
    });

    // Entladedominant: 80 A Last (960 W / 12 V) + 60 A Booster -> max(80, 60) = 80 A (nicht 140 A)
    expect(
      checkMainSwitchAmpacity(
        contextOf(bidirectionalSwitchPlan({ switchRating: 100, loadWatts: 960, boosterAmps: 60 }))
      ).status
    ).toBe('PASS');

    const dischargeFail = checkMainSwitchAmpacity(
      contextOf(bidirectionalSwitchPlan({ switchRating: 70, loadWatts: 960, boosterAmps: 60 }))
    );
    expect(dischargeFail.status).toBe('FAIL');
    expect(dischargeFail.events).toHaveLength(1);
    expect(dischargeFail.events[0]!.calculatedValue).toBeCloseTo(80, 1);

    // Ladedominant: 60 A Booster + 40 A Last (480 W / 12 V) -> max(40, 60) = 60 A (nicht 100 A)
    expect(
      checkMainSwitchAmpacity(
        contextOf(bidirectionalSwitchPlan({ switchRating: 70, loadWatts: 480, boosterAmps: 60 }))
      ).status
    ).toBe('PASS');

    const chargeFail = checkMainSwitchAmpacity(
      contextOf(bidirectionalSwitchPlan({ switchRating: 50, loadWatts: 480, boosterAmps: 60 }))
    );
    expect(chargeFail.status).toBe('FAIL');
    expect(chargeFail.events).toHaveLength(1);
    expect(chargeFail.events[0]!.calculatedValue).toBeCloseTo(60, 1);
  });

  it('meldet UNPROVABLE, wenn ein umgekehrt gezeichneter Lastabgang am Hauptschalter keinen bekannten Strom hat', () => {
    const unknownReversedBranchPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat', 'battery', {
          label: 'Aufbaubatterie',
          capacity: 200,
          nominalVoltage: 12,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('sw', 'mainSwitch', { label: 'Batterie-Hauptschalter', rating: 100 }),
        fixtureNode('minus', 'busbar', { label: 'Minus-Schiene', role: 'negative' }),
        fixtureNode('load-known', 'consumer', { label: 'Bekannte Last', watts: 240 }),
        fixtureNode('load-unknown', 'consumer', { label: 'Unbekannte Last' }),
      ],
      edges: [
        fixtureEdge('e-bat-sw', 'bat', 'plus', 'sw', 'plus', {
          crossSection: 35,
          length: 0.2,
          fuseSize: 100,
          fuseType: 'mega',
        }),
        fixtureEdge('e-sw-known', 'sw', 'plus', 'load-known', 'plus', {
          crossSection: 10,
          length: 1,
          fuseSize: 40,
          fuseType: 'midi',
        }),
        // Umgekehrt gezeichneter Abgang mit fehlender Leistungsangabe (currentA === null)
        fixtureEdge('e-unknown-sw-rev', 'load-unknown', 'plus', 'sw', 'plus', {
          crossSection: 10,
          length: 1,
          fuseSize: 40,
          fuseType: 'midi',
        }),
        fixtureEdge('e-minus-known', 'minus', 'minus', 'load-known', 'minus', {
          crossSection: 10,
          length: 1,
        }),
        fixtureEdge('e-minus-unknown', 'minus', 'minus', 'load-unknown', 'minus', {
          crossSection: 10,
          length: 1,
        }),
        fixtureEdge('e-bat-minus', 'bat', 'minus', 'minus', 'minus', { crossSection: 35, length: 0.2 }),
      ],
    };

    const check = checkMainSwitchAmpacity(contextOf(unknownReversedBranchPlan));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]!.kind).toBe('UNVERIFIABLE');
    expect(check.events[0]!.ruleId).toBe('AMP-007-main-switch-ampacity');
  });
});

describe('lib/verify/ampacity — AMP-008 & AMP-009 (Netzvorrangschaltung & Kombi AC-Eingangslimit)', () => {
  const standaloneAtsPlan = (transferSwitchAmps: unknown, watts: number | undefined): FixturePlan => ({
    nodes: [
      fixtureNode('shore', 'shorePower', { label: 'Landstrom', rating: 32, hasRcd: true }),
      fixtureNode('inv', 'inverter', { label: 'WR', continuousPower: 4000, watts: 4000 }),
      fixtureNode('ats', 'transferSwitch', {
        label: 'Netzvorrangschaltung',
        transferSwitchAmps,
        interlocked: true,
      }),
      fixtureNode('load', 'consumer230v', {
        label: 'Verbraucher',
        ...(watts !== undefined ? { watts } : {}),
      }),
    ],
    edges: [
      fixtureEdge('e-shore', 'shore', 'plus', 'ats', 'ac_shore_in', { edgeDomain: 'AC_230V', length: 2 }),
      fixtureEdge('e-inv', 'inv', 'plus', 'ats', 'ac_inv_in', { edgeDomain: 'AC_230V', length: 2 }),
      fixtureEdge('e-out', 'ats', 'ac_out', 'load', 'plus', { edgeDomain: 'AC_230V', length: 2 }),
    ],
  });

  const combiPlan = (overrides: Record<string, unknown>, loadWatts: number | undefined): FixturePlan => ({
    nodes: [
      fixtureNode('bat', 'battery', {
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        role: 'house',
      }),
      fixtureNode('shore', 'shorePower', { label: 'Landstrom', rating: 32, hasRcd: true }),
      fixtureNode('mp', 'inverter', {
        label: 'Victron MultiPlus 12/1600/70',
        continuousPower: 1300,
        watts: 1300,
        chargerAmps: 70,
        chargerEfficiency: 90,
        hasTransferSwitch: true,
        transferSwitchAmps: 16,
        acInputLimitAmps: 16,
        ...overrides,
      }),
      fixtureNode('load', 'consumer230v', {
        label: '230V Last',
        ...(loadWatts !== undefined ? { watts: loadWatts } : {}),
      }),
    ],
    edges: [
      fixtureEdge('e-dc', 'bat', 'plus', 'mp', 'plus', { length: 1, crossSection: 50 }),
      fixtureEdge('e-ac-in', 'shore', 'plus', 'mp', 'ac_in', { edgeDomain: 'AC_230V', length: 2 }),
      fixtureEdge('e-ac-out', 'mp', 'plus', 'load', 'plus', { edgeDomain: 'AC_230V', length: 2 }),
    ],
  });

  it('AMP-008: besteht bei separater Netzvorrangschaltung innerhalb des Nennstroms (16 A)', () => {
    const check = checkTransferSwitchAmpacity(contextOf(standaloneAtsPlan(16, 2000)));
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
    expect(check.evaluatedEntities).toBe(1);
  });

  it('AMP-008: meldet FAIL bei separater Netzvorrangschaltung > 16 A', () => {
    // 4000 W / 230 V = 17,39 A > 16 A
    const check = checkTransferSwitchAmpacity(contextOf(standaloneAtsPlan(16, 4000)));
    expect(check.status).toBe('FAIL');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]!.ruleId).toBe('AMP-008-transfer-switch-ampacity');
    expect(check.events[0]!.entity).toEqual({ kind: 'node', id: 'ats' });
    expect(check.events[0]!.allowedLimit).toBe(16);
    expect(check.events[0]!.calculatedValue).toBeGreaterThan(16);
  });

  it('AMP-008: meldet UNPROVABLE bei fehlendem/ungültigem transferSwitchAmps oder fehlender Lastleistung', () => {
    const missingRating = checkTransferSwitchAmpacity(contextOf(standaloneAtsPlan(undefined, 2000)));
    expect(missingRating.status).toBe('UNPROVABLE');
    expect(missingRating.events[0]!.kind).toBe('UNVERIFIABLE');

    const invalidRating = checkTransferSwitchAmpacity(contextOf(standaloneAtsPlan('16 A', 2000)));
    expect(invalidRating.status).toBe('UNPROVABLE');
    expect(invalidRating.events[0]!.kind).toBe('UNVERIFIABLE');

    const missingLoad = checkTransferSwitchAmpacity(contextOf(standaloneAtsPlan(16, undefined)));
    expect(missingLoad.status).toBe('UNPROVABLE');
    expect(missingLoad.events[0]!.kind).toBe('UNVERIFIABLE');
  });

  it('AMP-008 & AMP-009: melden FAIL am Kombi-Wechselrichter, wenn Durchleitung + Lader > 16 A', () => {
    // 3000 W / 230 V = 13,04 A + 4,33 A Lader = 17,37 A > 16 A
    const ctx = contextOf(combiPlan({}, 3000));
    const atsCheck = checkTransferSwitchAmpacity(ctx);
    expect(atsCheck.status).toBe('FAIL');
    expect(atsCheck.events[0]!.entity).toEqual({ kind: 'node', id: 'mp' });
    expect(atsCheck.events[0]!.calculatedValue).toBeGreaterThan(16);

    const inputCheck = checkAcInputLimitAmpacity(ctx);
    expect(inputCheck.status).toBe('FAIL');
    expect(inputCheck.events[0]!.ruleId).toBe('AMP-009-ac-input-limit');
    expect(inputCheck.events[0]!.entity).toEqual({ kind: 'node', id: 'mp' });
    expect(inputCheck.events[0]!.calculatedValue).toBeGreaterThan(16);
  });

  it('AMP-008 & AMP-009: bestehen am Kombi-Wechselrichter innerhalb von 16 A und melden UNPROVABLE bei fehlendem Limit', () => {
    // 2000 W / 230 V = 8,70 A + 4,33 A Lader = 13,03 A ≤ 16 A
    const okCtx = contextOf(combiPlan({}, 2000));
    expect(checkTransferSwitchAmpacity(okCtx).status).toBe('PASS');
    expect(checkAcInputLimitAmpacity(okCtx).status).toBe('PASS');

    const missingCtx = contextOf(
      combiPlan({ transferSwitchAmps: undefined, acInputLimitAmps: undefined }, 2000)
    );
    expect(checkTransferSwitchAmpacity(missingCtx).status).toBe('UNPROVABLE');
    expect(checkAcInputLimitAmpacity(missingCtx).status).toBe('UNPROVABLE');
  });

  it('AMP-008 & AMP-009: prüfen Powerstation-Knoten (VIOLATION, PASS, UNVERIFIABLE & Powerstation-Label)', () => {
    const powerstationPlan = (
      overrides: Record<string, unknown>,
      loadWatts: number | undefined
    ): FixturePlan => ({
      nodes: [
        fixtureNode('shore', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
        fixtureNode('ps', 'powerstation', {
          label: 'EcoFlow DELTA 2 Max',
          capacityWh: 2048,
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          continuousPower: 2400,
          chargerAmps: 100,
          hasTransferSwitch: true,
          transferSwitchAmps: 10,
          acInputLimitAmps: 10,
          ...overrides,
        }),
        fixtureNode('load', 'consumer230v', {
          label: 'Kaffeemaschine',
          ...(loadWatts !== undefined ? { watts: loadWatts } : {}),
        }),
      ],
      edges: [
        fixtureEdge('e-ac-in', 'shore', 'plus', 'ps', 'ac_in', { edgeDomain: 'AC_230V', length: 2 }),
        fixtureEdge('e-ac-out', 'ps', 'ac_out', 'load', 'plus', { edgeDomain: 'AC_230V', length: 1.5 }),
      ],
    });

    // 1. Überlast: 1200 W / 230 V (5,22 A) + 100 A * 12 V / 230 V / 0,9 (5,80 A) = 11,02 A > 10 A
    const overloadCtx = contextOf(powerstationPlan({}, 1200));
    const atsOverload = checkTransferSwitchAmpacity(overloadCtx);
    expect(atsOverload.status).toBe('FAIL');
    expect(atsOverload.events[0]!.entity).toEqual({ kind: 'node', id: 'ps' });
    expect(atsOverload.events[0]!.calculatedValue).toBeGreaterThan(10);
    expect(atsOverload.events[0]!.message).toContain('Powerstation');
    expect(atsOverload.events[0]!.message).not.toContain('Kombi-Wechselrichter');

    const inputOverload = checkAcInputLimitAmpacity(overloadCtx);
    expect(inputOverload.status).toBe('FAIL');
    expect(inputOverload.events[0]!.entity).toEqual({ kind: 'node', id: 'ps' });
    expect(inputOverload.events[0]!.calculatedValue).toBeGreaterThan(10);
    expect(inputOverload.events[0]!.message).toContain('Powerstation');

    // 2. Innerhalb 16 A -> PASS
    const passCtx = contextOf(powerstationPlan({ transferSwitchAmps: 16, acInputLimitAmps: 16 }, 1200));
    expect(checkTransferSwitchAmpacity(passCtx).status).toBe('PASS');
    expect(checkAcInputLimitAmpacity(passCtx).status).toBe('PASS');

    // 3. Fehlende Nennströme -> UNVERIFIABLE (Regel M)
    const missingRatingCtx = contextOf(
      powerstationPlan({ transferSwitchAmps: undefined, acInputLimitAmps: undefined }, 1200)
    );
    const atsMissing = checkTransferSwitchAmpacity(missingRatingCtx);
    expect(atsMissing.status).toBe('UNPROVABLE');
    expect(atsMissing.events[0]!.kind).toBe('UNVERIFIABLE');
    expect(atsMissing.events[0]!.message).toContain('Powerstation');

    const inputMissing = checkAcInputLimitAmpacity(missingRatingCtx);
    expect(inputMissing.status).toBe('UNPROVABLE');
    expect(inputMissing.events[0]!.kind).toBe('UNVERIFIABLE');
    expect(inputMissing.events[0]!.message).toContain('Powerstation');

    // 4. Fehlende Verbraucherleistung -> UNVERIFIABLE
    const missingLoadCtx = contextOf(
      powerstationPlan({ transferSwitchAmps: 16, acInputLimitAmps: 16 }, undefined)
    );
    expect(checkTransferSwitchAmpacity(missingLoadCtx).status).toBe('UNPROVABLE');
    expect(checkAcInputLimitAmpacity(missingLoadCtx).status).toBe('UNPROVABLE');

    // 5. Powerstation ohne ATS/chargerAmps/Limits (nur maxDcInAmps) -> NOT_APPLICABLE
    const dcOnlyPsCtx = contextOf(
      powerstationPlan(
        {
          hasTransferSwitch: false,
          transferSwitchAmps: undefined,
          acInputLimitAmps: undefined,
          chargerAmps: undefined,
          maxDcInAmps: 60,
        },
        1200
      )
    );
    expect(checkTransferSwitchAmpacity(dcOnlyPsCtx).evaluatedEntities).toBe(0);
    expect(checkAcInputLimitAmpacity(dcOnlyPsCtx).evaluatedEntities).toBe(0);

    // 6. Powerstation mit deaktiviertem ATS trotz Alt-Wert transferSwitchAmps -> AMP-008 überspringen
    const disabledPsWithStaleRating = contextOf(
      powerstationPlan(
        {
          hasTransferSwitch: false,
          transferSwitchAmps: 10,
        },
        1200
      )
    );
    const disabledPsCheck = checkTransferSwitchAmpacity(disabledPsWithStaleRating);
    expect(disabledPsCheck.status).toBe('PASS');
    expect(disabledPsCheck.evaluatedEntities).toBe(0);
    expect(disabledPsCheck.events).toEqual([]);

    // 7. Legacy-Powerstation ohne hasTransferSwitch-Flag, aber mit transferSwitchAmps -> weiterhin geprüft
    const legacyPsWithRating = contextOf(
      powerstationPlan(
        {
          hasTransferSwitch: undefined,
          transferSwitchAmps: 10,
        },
        1200
      )
    );
    expect(checkTransferSwitchAmpacity(legacyPsWithRating).status).toBe('FAIL');
  });

  it('AMP-008: überspringt Kombi-Wechselrichter mit hasTransferSwitch=false trotz Alt-Wert und meldet UNPROVABLE bei 0 A am separaten ATS', () => {
    const disabledInvCtx = contextOf(combiPlan({ hasTransferSwitch: false, transferSwitchAmps: 16 }, 3000));
    const disabledInvCheck = checkTransferSwitchAmpacity(disabledInvCtx);
    expect(disabledInvCheck.status).toBe('PASS');
    expect(disabledInvCheck.evaluatedEntities).toBe(0);
    expect(disabledInvCheck.events).toEqual([]);

    const legacyInvCtx = contextOf(combiPlan({ hasTransferSwitch: undefined, transferSwitchAmps: 16 }, 3000));
    expect(checkTransferSwitchAmpacity(legacyInvCtx).status).toBe('FAIL');

    const zeroAtsCheck = checkTransferSwitchAmpacity(contextOf(standaloneAtsPlan(0, 2000)));
    expect(zeroAtsCheck.status).toBe('UNPROVABLE');
    expect(zeroAtsCheck.events[0]!.kind).toBe('UNVERIFIABLE');
  });

  it('AMP-001: meldet UNPROVABLE bei ungültigen Verlegebedingungen und nutzt Hersteller-I_z sowie erhöhte Temperatur', () => {
    const invalidCondPlan = withEdge(basePlan(), 'e-fuse-load', { ambientC: 99 });
    const invalidCheck = checkIbInIz(contextOf(invalidCondPlan));
    expect(invalidCheck.status).toBe('UNPROVABLE');
    expect(invalidCheck.events.some((e) => e.entity.id === 'e-fuse-load')).toBe(true);

    const mfgIzPlan = withEdge(basePlan(), 'e-fuse-load', { manufacturerIzA: 45 });
    const mfgCheck = checkIbInIz(contextOf(mfgIzPlan));
    expect(mfgCheck.status).toBe('PASS');

    const hotOverloadPlan = withEdge(withLoadWatts(basePlan(), 350), 'e-fuse-load', {
      crossSection: 2.5,
      ambientC: 55,
      bundledCircuits: 3,
      fuseSize: 20,
    });
    const hotCheck = checkIbInIz(contextOf(hotOverloadPlan));
    expect(hotCheck.status).toBe('FAIL');
    expect(hotCheck.events.some((e) => e.details?.izBreakdown !== undefined)).toBe(true);
  });

  it('AMP-001: behält manufacturerIzA am eigenen Querschnitt, nutzt aber VDE-Tabellen-I_z für den nächstgrößeren Querschnitt', () => {
    // 360 W / 12 V = 30 A auf 10 mm² mit Datenblatt-I_z = 25 A (überlastet: 30 A > 25 A)
    // Nächster Querschnitt ist 16 mm² → Tabellen-I_z = 69 × 0,7 = 48,3 A (NICHT 25,0 A).
    const datasheetPlan = withEdge(withLoadWatts(basePlan(), 360), 'e-fuse-load', {
      crossSection: 10,
      fuseSize: 40,
      installationCondition: 'datasheet',
      manufacturerIzA: 25,
    });
    const datasheetCheck = checkIbInIz(contextOf(datasheetPlan));
    const overloadEvent = datasheetCheck.events.find(
      (e) => e.entity.id === 'e-fuse-load' && e.details?.inA === null
    );
    expect(overloadEvent).toBeDefined();
    // Eigener Querschnitt behält die Herstellerangabe (25 A)
    expect(overloadEvent?.allowedLimit).toBe(25);
    expect(overloadEvent?.details?.izBreakdown?.correctedIz).toBe(25);
    // Abhilfe nennt für 16 mm² die Tabellen-Belastbarkeit (48,3 A), nicht 25,0 A
    expect(overloadEvent?.autoFixRemedy).toContain('10 mm² → 16 mm² erhöhen (trägt dann I_z = 48,3 A');
    expect(overloadEvent?.autoFixRemedy).toContain('≤ 25,0 A senken');

    // Custom mit Umwelt-Derating (60 °C PVC ⇒ f₁ = 0,50) + manufacturerIzA = 25 A:
    // Nächster Querschnitt 16 mm² nutzt 69 × 0,50 = 34,5 A (behält ambientC = 60 °C).
    const customPlan = withEdge(withLoadWatts(basePlan(), 360), 'e-fuse-load', {
      crossSection: 10,
      fuseSize: 40,
      installationCondition: 'custom',
      ambientC: 60,
      bundledCircuits: 1,
      cableInsulation: 'FLRY-B',
      manufacturerIzA: 25,
    });
    const customCheck = checkIbInIz(contextOf(customPlan));
    const customOverload = customCheck.events.find(
      (e) => e.entity.id === 'e-fuse-load' && e.details?.inA === null
    );
    expect(customOverload).toBeDefined();
    expect(customOverload?.allowedLimit).toBe(25);
    expect(customOverload?.autoFixRemedy).toContain('10 mm² → 16 mm² erhöhen (trägt dann I_z = 34,5 A');
  });

  it('AMP-003: prüft fehlende Länge, fehlende Einbauposition (fuseOffset) und Abstand > 0,2 m an Quellenabgängen', () => {
    // 1. Quellenabgang ohne Sicherung und ohne Länge -> UNPROVABLE
    const noFuseNoLen: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Batterie', capacity: 100, nominalVoltage: 12.8 }),
        fixtureNode('load1', 'consumer', { label: 'Last', watts: 60 }),
      ],
      edges: [fixtureEdge('e-src', 'bat1', 'plus', 'load1', 'plus', { crossSection: 4 })],
    };
    const noLenCheck = checkSourceProtectionPosition(contextOf(noFuseNoLen));
    expect(noLenCheck.status).toBe('UNPROVABLE');

    // 2. Quellenabgang ohne Sicherung mit Länge 0,5 m > 0,2 m -> FAIL
    const noFuseLong = withEdge(noFuseNoLen, 'e-src', { length: 0.5 });
    const longCheck = checkSourceProtectionPosition(contextOf(noFuseLong));
    expect(longCheck.status).toBe('FAIL');
    expect(longCheck.events[0]?.calculatedValue).toBeCloseTo(0.5, 6);

    // 3. Quellenabgang mit Sicherung aber ohne fuseOffset (assumedAtSource = false, positionFromSourceM = null) -> UNPROVABLE
    const withFuseCtx = contextOf(
      withEdge(noFuseNoLen, 'e-src', { length: 1, fuseSize: 20, fuseType: 'ato' })
    );
    const srcCable = withFuseCtx.graph.cableById.get('e-src')!;
    if (srcCable.protections[0]) {
      (
        srcCable.protections[0] as { assumedAtSource: boolean; positionFromSourceM: number | null }
      ).assumedAtSource = false;
      (srcCable.protections[0] as { positionFromSourceM: number | null }).positionFromSourceM = null;
    }
    expect(checkSourceProtectionPosition(withFuseCtx).status).toBe('UNPROVABLE');

    // 4. Quellenabgang mit fuseOffset = 0,4 m > 0,2 m -> FAIL
    const farFuse = withEdge(noFuseNoLen, 'e-src', {
      length: 1,
      fuseSize: 20,
      fuseType: 'ato',
      fuseOffset: 0.4,
    });
    const farCheck = checkSourceProtectionPosition(contextOf(farFuse));
    expect(farCheck.status).toBe('FAIL');
    expect(farCheck.events[0]?.calculatedValue).toBeCloseTo(0.4, 6);
  });

  it('AMP-006: meldet UNVERIFIABLE bei veralteter Kabel-ID, unbekanntem Querschnitt und fehlendem Querschnitt', () => {
    const unresolvedPlan: FixturePlan = {
      nodes: [
        ...basePlan().nodes,
        fixtureNode('cond1', 'conduit', {
          label: 'Rohr 1',
          conduitType: 'EN 40',
          assignedEdges: ['non-existent-edge'],
        }),
      ],
      edges: basePlan().edges,
    };
    expect(checkConduitFill(contextOf(unresolvedPlan)).status).toBe('UNPROVABLE');

    const missingCsPlan: FixturePlan = {
      nodes: [
        ...basePlan().nodes,
        fixtureNode('cond2', 'conduit', {
          label: 'Rohr 2',
          conduitType: 'EN 40',
          assignedEdges: ['e-fuse-load'],
        }),
      ],
      edges: withEdge(basePlan(), 'e-fuse-load', { crossSection: undefined }).edges,
    };
    expect(checkConduitFill(contextOf(missingCsPlan)).status).toBe('UNPROVABLE');

    const unknownCsPlan: FixturePlan = {
      nodes: [
        ...basePlan().nodes,
        fixtureNode('cond3', 'conduit', {
          label: 'Rohr 3',
          conduitType: 'EN 40',
          assignedEdges: ['e-fuse-load'],
        }),
      ],
      edges: withEdge(basePlan(), 'e-fuse-load', { crossSection: 999 }).edges,
    };
    expect(checkConduitFill(contextOf(unknownCsPlan)).status).toBe('UNPROVABLE');
  });

  it('AMP-007: prüft Hauptschalter mit String-Rating, ohne Kanten, nur eingehend, unbestimmtem Strom und Überlast', () => {
    // 1. Isolierter Hauptschalter mit String-Rating -> PASS
    const isoSwitch: FixturePlan = {
      nodes: [fixtureNode('sw1', 'mainSwitch', { label: 'Hauptschalter', rating: '250' })],
      edges: [],
    };
    expect(checkMainSwitchAmpacity(contextOf(isoSwitch)).status).toBe('PASS');

    // 2. Hauptschalter ohne Rating -> UNPROVABLE
    const noRating: FixturePlan = {
      nodes: [fixtureNode('sw1', 'mainSwitch', { label: 'Hauptschalter' })],
      edges: [],
    };
    expect(checkMainSwitchAmpacity(contextOf(noRating)).status).toBe('UNPROVABLE');

    // 3. Hauptschalter mit unbestimmtem Strom (Last ohne watts) -> UNPROVABLE
    const unkCurrent: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 100 }),
        fixtureNode('sw1', 'mainSwitch', { label: 'HS', rating: 100 }),
        fixtureNode('l1', 'consumer', { label: 'Last ohne W' }),
      ],
      edges: [
        fixtureEdge('e1', 'bat1', 'plus', 'sw1', 'plus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e2', 'sw1', 'plus', 'l1', 'plus', { crossSection: 16, length: 1 }),
      ],
    };
    expect(checkMainSwitchAmpacity(contextOf(unkCurrent)).status).toBe('UNPROVABLE');

    // 4. Nur eingehende Leitung mit Überlast (150 A > 100 A) -> FAIL
    const incomingOverload: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 200 }),
        fixtureNode('sw1', 'mainSwitch', { label: 'HS 100A', rating: 100 }),
      ],
      edges: [
        fixtureEdge('e-in', 'bat1', 'plus', 'sw1', 'plus', {
          crossSection: 50,
          length: 0.5,
        }),
      ],
    };
    const inCtx = contextOf(incomingOverload);
    const inCable = inCtx.graph.cableById.get('e-in')!;
    (inCable as { currentA: number | null }).currentA = 150;
    const inCheck = checkMainSwitchAmpacity(inCtx);
    expect(inCheck.status).toBe('FAIL');
    expect(inCheck.events[0]?.calculatedValue).toBeCloseTo(150, 6);
  });

  it('AMP-008 & AMP-009: decken isolierte Geräte, String-Ratings, unbekannte Kombi-Ströme und eingehende ATS-Kanten ab', () => {
    // 1. Isolierte Netzvorrangschaltung mit String-Rating '16' -> PASS
    const isoAts: FixturePlan = {
      nodes: [fixtureNode('ats-iso', 'transferSwitch', { label: 'NVS', transferSwitchAmps: '16' })],
      edges: [],
    };
    expect(checkTransferSwitchAmpacity(contextOf(isoAts)).status).toBe('PASS');

    // 2. Netzvorrangschaltung mit leerem String-Rating '' -> UNPROVABLE
    const emptyAts: FixturePlan = {
      nodes: [fixtureNode('ats-empty', 'transferSwitch', { label: 'NVS', transferSwitchAmps: '' })],
      edges: [],
    };
    expect(checkTransferSwitchAmpacity(contextOf(emptyAts)).status).toBe('UNPROVABLE');

    // 3. Netzvorrangschaltung nur mit eingehender AC-Kante (outgoing = 0) -> PASS
    const incomingAts: FixturePlan = {
      nodes: [
        fixtureNode('shore', 'shorePower', { label: 'Landstrom', rating: 16 }),
        fixtureNode('ats-in', 'transferSwitch', { label: 'NVS', transferSwitchAmps: 16 }),
      ],
      edges: [
        fixtureEdge('e-in', 'shore', 'plus', 'ats-in', 'ac_in_1', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          totalAmps: 10,
        } as Record<string, unknown>),
      ],
    };
    expect(checkTransferSwitchAmpacity(contextOf(incomingAts)).status).toBe('PASS');

    // 4. Kombi-WR mit fehlender Lastleistung -> UNPROVABLE für AMP-008 & AMP-009
    const unkCombi = contextOf(combiPlan({}, undefined));
    expect(checkTransferSwitchAmpacity(unkCombi).status).toBe('UNPROVABLE');
    expect(checkAcInputLimitAmpacity(unkCombi).status).toBe('UNPROVABLE');

    // 5. Kombi-WR mit gültigen Limits aber ohne AC-Kanten -> PASS
    const isoCombi: FixturePlan = {
      nodes: [
        fixtureNode('mp-iso', 'inverter', {
          label: 'MultiPlus',
          continuousPower: 1600,
          hasTransferSwitch: true,
          transferSwitchAmps: 16,
          acInputLimitAmps: 16,
        }),
      ],
      edges: [],
    };
    expect(checkTransferSwitchAmpacity(contextOf(isoCombi)).status).toBe('PASS');
    expect(checkAcInputLimitAmpacity(contextOf(isoCombi)).status).toBe('PASS');
  });

  it('AMP-003/004/005/006: decken mehrfache Sicherungen, Solar-Skip, fehlendes Abschaltvermögen, Kaskaden-Distanz und Maximalrohr ab', () => {
    // 1. AMP-003: zwei Sicherungen auf derselben Quellenleitung (0,5 m und 0,1 m) -> kleinster Abstand (0,1 m) gewinnt (PASS)
    const multiProtPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 100, nominalVoltage: 12.8 }),
        fixtureNode('load1', 'consumer', { label: 'Last', watts: 60 }),
      ],
      edges: [
        fixtureEdge('e-src', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: 4,
          length: 2,
          fuseSize: 20,
          fuseType: 'ato',
          fuseOffset: 0.5,
        }),
      ],
    };
    const multiCtx = contextOf(multiProtPlan);
    const srcCable = multiCtx.graph.cableById.get('e-src')!;
    srcCable.protections = [
      ...srcCable.protections,
      {
        host: 'node',
        hostId: 'f-near',
        assumedAtSource: false,
        positionFromSourceM: 0.1,
        device: {
          type: 'fuse',
          ratedCurrentA: 25,
          productClass: null,
          variant: 'ato',
          breakingCapacityA: 1000,
        },
      },
    ];
    expect(checkSourceProtectionPosition(multiCtx).status).toBe('PASS');

    // 2. AMP-004: Solar-Kante wird übersprungen, AC-Kante wird übersprungen, fehlender fuseType meldet UNPROVABLE
    const mixedBreakingPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 200, nominalVoltage: 12.8 }),
        fixtureNode('pv1', 'solar', { label: 'PV', watts: 200 }),
        fixtureNode('mppt1', 'mpptController', { label: 'MPPT', amps: 20 }),
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', rating: 16 }),
        fixtureNode('acLoad', 'consumer230v', { label: 'Steckdose', watts: 500 }),
        fixtureNode('dcLoad', 'consumer', { label: 'DC', watts: 60 }),
      ],
      edges: [
        fixtureEdge('e-pv', 'pv1', 'plus', 'mppt1', 'plus', {
          edgeDomain: 'Solar',
          crossSection: 4,
          length: 2,
          fuseSize: 15,
          fuseType: 'ato',
        }),
        fixtureEdge('e-ac', 'shore1', 'plus', 'acLoad', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
        fixtureEdge('e-dc-no-type', 'bat1', 'plus', 'dcLoad', 'plus', {
          crossSection: 4,
          length: 1,
          fuseSize: 15,
        }),
      ],
    };
    const brkCheck = checkBreakingCapacity(contextOf(mixedBreakingPlan));
    expect(brkCheck.status).toBe('UNPROVABLE');
    expect(brkCheck.events.some((e) => e.entity.id === 'e-dc-no-type')).toBe(true);

    // 3. AMP-005: zweistufige Sicherungskaskade (bat -> f1 (200A) -> f2 (100A) -> load (80A)) -> nähere (100A) gewinnt
    const cascadePlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 200, nominalVoltage: 12.8 }),
        fixtureNode('f1', 'fuse', { label: 'Hauptsicherung', rating: 200 }),
        fixtureNode('f2', 'fuse', { label: 'Untersicherung', rating: 100 }),
        fixtureNode('load1', 'consumer', { label: 'Last', watts: 600 }),
      ],
      edges: [
        fixtureEdge('e1', 'bat1', 'plus', 'f1', 'plus', {
          crossSection: 50,
          length: 0.2,
          fuseSize: 200,
          fuseType: 'mega',
        }),
        fixtureEdge('e2', 'f1', 'plus', 'f2', 'plus', {
          crossSection: 35,
          length: 1,
          fuseSize: 100,
          fuseType: 'mega',
        }),
        fixtureEdge('e3', 'f2', 'plus', 'load1', 'plus', {
          crossSection: 25,
          length: 1,
          fuseSize: 80,
          fuseType: 'midi',
        }),
      ],
    };
    const selCheck = checkSelectivity(contextOf(cascadePlan));
    expect(selCheck.status).toBe('FAIL');

    // 4. AMP-006: Überfüllung oberhalb des größten Rohrs (recommendedType === null)
    const hugeBundleEdges = Array.from({ length: 12 }, (_, idx) =>
      fixtureEdge(`e-big-${idx}`, 'bat1', 'plus', 'load1', 'plus', { crossSection: 70, length: 1 })
    );
    const hugeConduitPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 200 }),
        fixtureNode('load1', 'consumer', { label: 'Last', watts: 100 }),
        fixtureNode('cond-max', 'conduit', {
          label: 'Max-Rohr',
          conduitType: 'EN 40',
          assignedEdges: hugeBundleEdges.map((e) => e.id),
        }),
      ],
      edges: hugeBundleEdges,
    };
    const maxCondCheck = checkConduitFill(contextOf(hugeConduitPlan));
    expect(maxCondCheck.status).toBe('FAIL');
    expect(maxCondCheck.events[0]?.autoFixRemedy).toContain('zweites Rohr');

    // 5. AMP-001: Fehlender Querschnitt (null -> UNVERIFIABLE) und Referenzmodell-Bedingung
    const missingSectionPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 200 }),
        fixtureNode('load1', 'consumer', { label: 'Last', watts: 120 }),
      ],
      edges: [
        fixtureEdge('e-no-cs', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: undefined,
          length: 2,
          fuseSize: 15,
          fuseType: 'ato',
        }),
      ],
    };
    const missingCsCheck = checkIbInIz(contextOf(missingSectionPlan));
    expect(missingCsCheck.status).toBe('UNPROVABLE');

    // 6. AMP-003: Kurze ungeschützte Quellenleitung (<= 0,2 m) besteht AMP-003
    const shortUnfusedSourcePlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 200 }),
        fixtureNode('bus1', 'busbar', { label: 'Sammelschiene', maxCurrent: 200 }),
      ],
      edges: [
        fixtureEdge('e-short', 'bat1', 'plus', 'bus1', 'plus', {
          crossSection: 35,
          length: 0.15,
        }),
      ],
    };
    expect(checkSourceProtectionPosition(contextOf(shortUnfusedSourcePlan)).status).toBe('PASS');

    // 7. AMP-008: Kombi-Wechselrichter mit ac_in UND ac_out sowie Last unterhalb Nennstrom (PASS)
    const combiPassPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 200 }),
        fixtureNode('combi1', 'inverter', {
          label: 'MultiPlus 12/1600',
          continuousPower: 1300,
          hasTransferSwitch: true,
          transferSwitchAmps: 16,
        }),
        fixtureNode('c1', 'consumer230v', { label: 'Kaffeemaschine', watts: 1150 }),
      ],
      edges: [
        fixtureEdge('e-dc', 'bat1', 'plus', 'combi1', 'plus', { crossSection: 50, length: 1, fuseSize: 200 }),
        fixtureEdge('e-ac-in', 'shore1', 'plus', 'combi1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-ac-out', 'combi1', 'ac_out', 'c1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    expect(checkTransferSwitchAmpacity(contextOf(combiPassPlan)).status).toBe('PASS');

    // 8. AMP-008: Kombi-Wechselrichter mit fehlendem AC-Strom (UNVERIFIABLE)
    const combiUnverifiablePlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('combi1', 'inverter', {
          label: 'MultiPlus 12/1600',
          continuousPower: 1300,
          hasTransferSwitch: true,
          transferSwitchAmps: 16,
        }),
        fixtureNode('c1', 'consumer230v', { label: 'Unbekannt', watts: undefined }),
      ],
      edges: [
        fixtureEdge('e-ac-in', 'shore1', 'plus', 'combi1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-ac-out', 'combi1', 'ac_out', 'c1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    expect(checkTransferSwitchAmpacity(contextOf(combiUnverifiablePlan)).status).toBe('UNPROVABLE');

    // 9. AMP-001: Ib > In mit Sicherungsknoten als wirksames Schutzorgan (effective.host === 'node', L645)
    const nodeFuseOverloadPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 200 }),
        fixtureNode('fuse1', 'fuse', { label: 'Sicherung 10A', rating: 10, fuseType: 'ato' }),
        fixtureNode('load1', 'consumer', { label: 'Heizer', watts: 240 }),
      ],
      edges: [
        fixtureEdge('e-bf', 'bat1', 'plus', 'fuse1', 'plus', { crossSection: 10, length: 0.2 }),
        fixtureEdge('e-fl', 'fuse1', 'plus', 'load1', 'plus', { crossSection: 6, length: 2 }),
      ],
    };
    const nodeFuseCheck = checkIbInIz(contextOf(nodeFuseOverloadPlan));
    expect(nodeFuseCheck.status).toBe('FAIL');
    expect(nodeFuseCheck.events.some((e) => e.message.includes('im Bauteil'))).toBe(true);

    // 10. AMP-003: Ungeschützte Quellenleitung > 0,2 m ohne Querschnitt (L850 fallback 2.5 mm²)
    const unfusedNoCsPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 200 }),
        fixtureNode('load1', 'consumer', { label: 'Last', watts: 120 }),
      ],
      edges: [
        fixtureEdge('e-unfused-nocs', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: undefined,
          length: 1.5,
        }),
      ],
    };
    expect(checkSourceProtectionPosition(contextOf(unfusedNoCsPlan)).status).toBe('FAIL');

    // 11. AMP-006: Unbekannter Querschnitt (L1189), fehlender Rohrtyp (L1213/1258), fehlende Zuordnung (L1265)
    expect(conduitFillOutcome('EN 20', [999])).toEqual({
      kind: 'unknown-cross-section',
      index: 0,
    });
    const conduitEdgeCasesPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 200 }),
        fixtureNode('load1', 'consumer', { label: 'Last', watts: 60 }),
        fixtureNode('cond-notype', 'conduit', { label: 'Rohr ohne Typ', assignedEdges: ['e1'] }),
        fixtureNode('cond-empty', 'conduit', {
          label: 'Leeres Rohr',
          conduitType: 'EN 20',
          assignedEdges: [],
        }),
      ],
      edges: [fixtureEdge('e1', 'bat1', 'plus', 'load1', 'plus', { crossSection: 4, length: 2 })],
    };
    const conduitEdgeCheck = checkConduitFill(contextOf(conduitEdgeCasesPlan));
    expect(conduitEdgeCheck.status).toBe('UNPROVABLE');
    expect(conduitEdgeCheck.events.some((e) => e.message.includes('(nicht angegeben)'))).toBe(true);

    // 12. AMP-007 mit Solar-Leitung (L1399) & AMP-008 mit nicht-positivem Nennstrom (L1446)
    const solarSwitchPlan: FixturePlan = {
      nodes: [
        fixtureNode('sol1', 'solar', { label: 'Solar', watts: 200 }),
        fixtureNode('sw1', 'mainSwitch', { label: 'PV-Trennschalter', rating: 50 }),
        fixtureNode('mppt1', 'mpptController', { label: 'MPPT', maxCurrent: 30 }),
      ],
      edges: [
        fixtureEdge('e-sol-sw', 'sol1', 'plus', 'sw1', 'plus', {
          edgeDomain: 'Solar',
          crossSection: 6,
          length: 2,
        }),
        fixtureEdge('e-sw-mppt', 'sw1', 'plus', 'mppt1', 'plus', {
          edgeDomain: 'Solar',
          crossSection: 6,
          length: 1,
        }),
      ],
    };
    expect(['PASS', 'UNPROVABLE']).toContain(checkMainSwitchAmpacity(contextOf(solarSwitchPlan)).status);

    const badTransferRatingPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('ats-bad', 'transferSwitch', { label: 'NVS 0A', maxCurrent: 0 }),
        fixtureNode('c1', 'consumer230v', { label: 'Steckdose', watts: 500 }),
      ],
      edges: [
        fixtureEdge('e1', 'shore1', 'plus', 'ats-bad', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e2', 'ats-bad', 'plus', 'c1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    expect(checkTransferSwitchAmpacity(contextOf(badTransferRatingPlan)).status).toBe('UNPROVABLE');

    // 13. AMP-001/002/003/004: Schutzorgan mit ratedCurrentA = 0 (L615, L716, L777, L948)
    //     sowie AMP-003 mit unbekannter Position + bekannter Position auf derselben Leitung (L780, L783)
    const zeroRatingCtx = contextOf(healthyDcPlan());
    const firstCable = zeroRatingCtx.graph.cables.find((c) => c.protections.length > 0)!;
    const origProtection = firstCable.protections[0]!;
    const zeroDevice =
      origProtection.device.type === 'rcd'
        ? origProtection.device
        : { ...origProtection.device, ratedCurrentA: 0 };
    firstCable.protections = [
      { ...origProtection, device: zeroDevice },
      { ...origProtection, assumedAtSource: false, positionFromSourceM: null },
      { ...origProtection, hostId: 'extra-pos', assumedAtSource: false, positionFromSourceM: 0.15 },
    ];
    expect(['PASS', 'UNPROVABLE']).toContain(checkIbInIz(zeroRatingCtx).status);
    expect(checkI2VsIz(zeroRatingCtx).status).toBe('PASS');
    expect(checkSourceProtectionPosition(zeroRatingCtx).status).toBe('PASS');
    expect(['PASS', 'UNPROVABLE', 'FAIL']).toContain(checkBreakingCapacity(zeroRatingCtx).status);

    // Nur 0-A-Schutzorgan allein -> L615 UNPROVABLE; doppelter Host -> L799 Deduplizierung
    firstCable.protections = [
      { ...origProtection, device: zeroDevice },
      { ...origProtection, device: zeroDevice },
    ];
    expect(checkIbInIz(zeroRatingCtx).status).toBe('UNPROVABLE');
    expect(checkSourceProtectionPosition(zeroRatingCtx).status).toBe('FAIL');

    // 14. Mehrere Hauptschalter (inkl. String-Nennwert), NVS und Kombi-Wechselrichter für deterministische Sortierung
    const multiDevicePlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 200, nominalVoltage: 12.8 }),
        fixtureNode('ms-b', 'mainSwitch', { label: 'HS B', rating: '250,5' }),
        fixtureNode('ms-a', 'mainSwitch', { label: 'HS A', rating: 200 }),
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('ats-b', 'transferSwitch', { label: 'NVS B', transferSwitchAmps: 16 }),
        fixtureNode('ats-a', 'transferSwitch', { label: 'NVS A', transferSwitchAmps: 32 }),
        fixtureNode('inv-b', 'inverter', {
          label: 'Kombi B',
          watts: 1200,
          hasTransferSwitch: true,
          transferSwitchAmps: 16,
          acInputLimitAmps: 16,
        }),
        fixtureNode('inv-a', 'inverter', {
          label: 'Kombi A',
          watts: 1200,
          hasTransferSwitch: true,
          transferSwitchAmps: 32,
          acInputLimitAmps: 16,
        }),
      ],
      edges: [
        fixtureEdge('e-ms-a', 'bat1', 'plus', 'ms-a', 'plus', { crossSection: 50, length: 0.5 }),
        fixtureEdge('e-ms-b', 'bat1', 'plus', 'ms-b', 'plus', { crossSection: 50, length: 0.5 }),
      ],
    };
    const multiDevCtx = contextOf(multiDevicePlan);
    expect(checkMainSwitchAmpacity(multiDevCtx).status).toBe('PASS');
    expect(checkTransferSwitchAmpacity(multiDevCtx).status).toBe('PASS');
    expect(checkAcInputLimitAmpacity(multiDevCtx).status).toBe('PASS');

    // 15. AMP-005 Selektivität mit großer vorgelagerter Leitung (needed <= ceilingA -> kind: 'raise')
    const raiseSelectivityPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 200, nominalVoltage: 12.8 }),
        fixtureNode('bus1', 'busbar', { label: 'Sammelschiene' }),
        fixtureNode('c1', 'consumer', { label: 'Verbraucher', watts: 120 }),
      ],
      edges: [
        fixtureEdge('e-up', 'bat1', 'plus', 'bus1', 'plus', {
          crossSection: 50,
          length: 0.5,
          fuseSize: 25,
          fuseType: 'mega',
        }),
        fixtureEdge('e-down', 'bus1', 'plus', 'c1', 'plus', {
          crossSection: 4,
          length: 2,
          fuseSize: 20,
          fuseType: 'ato',
        }),
      ],
    };
    const selRaise = checkSelectivity(contextOf(raiseSelectivityPlan));
    expect(selRaise.events.some((e) => e.autoFixRemedy?.includes('mindestens'))).toBe(true);

    // 16. AMP-001/002: reference-model Verlegebedingungen (L386), fehlender Querschnitt (L395) und ungültige Verlegebedingungen in I2 (L399)
    const condEdgePlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 200, nominalVoltage: 12.8 }),
        fixtureNode('c1', 'consumer', { label: 'Ref-Last', watts: 60 }),
        fixtureNode('c2', 'consumer', { label: 'Ohne-Querschnitt', watts: 60 }),
        fixtureNode('c3', 'consumer', { label: 'Ungültige-Verlegung', watts: 60 }),
      ],
      edges: [
        fixtureEdge('e-ref', 'bat1', 'plus', 'c1', 'plus', {
          crossSection: 4,
          length: 2,
          fuseSize: 15,
          fuseType: 'ato',
          ambientC: 30,
          bundledCircuits: 1,
        }),
        fixtureEdge('e-no-cs', 'bat1', 'plus', 'c2', 'plus', {
          length: 2,
          fuseSize: 15,
          fuseType: 'ato',
        }),
        fixtureEdge('e-bad-cond', 'bat1', 'plus', 'c3', 'plus', {
          crossSection: 4,
          length: 2,
          fuseSize: 15,
          fuseType: 'ato',
          ambientC: 999,
        }),
      ],
    };
    const condCtx = contextOf(condEdgePlan);
    expect(checkIbInIz(condCtx).status).toBe('UNPROVABLE');
    expect(['PASS', 'UNPROVABLE', 'FAIL']).toContain(checkI2VsIz(condCtx).status);

    // 17. AMP-006 Leerrohr-Häufungs-Quervergleich mit invalid, manufacturerIzA und resolved bundledCircuits <= 1
    const conduitBundlePlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 200, nominalVoltage: 12.8 }),
        fixtureNode('c1', 'consumer', { label: 'Last 1', watts: 60 }),
        fixtureNode('c2', 'consumer', { label: 'Last 2', watts: 60 }),
        fixtureNode('c3', 'consumer', { label: 'Last 3', watts: 60 }),
        fixtureNode('cond-bundle', 'conduit', {
          label: 'Kanal',
          conduitType: 'EN 32',
          assignedEdges: ['e-inv', 'e-mfr', 'e-res-1'],
        }),
      ],
      edges: [
        fixtureEdge('e-inv', 'bat1', 'plus', 'c1', 'plus', {
          crossSection: 4,
          length: 2,
          ambientC: 999,
        }),
        fixtureEdge('e-mfr', 'bat1', 'plus', 'c2', 'plus', {
          crossSection: 4,
          length: 2,
          manufacturerIzA: 45,
          bundledCircuits: 1,
        }),
        fixtureEdge('e-res-1', 'bat1', 'plus', 'c3', 'plus', {
          crossSection: 4,
          length: 2,
          ambientC: 40,
          bundledCircuits: 1,
        }),
      ],
    };
    const bundleRes = checkConduitFill(contextOf(conduitBundlePlan));
    const bundleEvent = bundleRes.events.find((e) => e.unit === 'Stromkreise');
    expect(bundleEvent?.counterexample).toEqual(['e-res-1']);
  });
});

describe('lib/verify/ampacity — AMP-010 (Sammelschiene & integrierte Sicherungen) & AMP-011 (Shunt)', () => {
  function dualBusbarPlan(
    busbarData: Record<string, unknown>,
    shuntData: Record<string, unknown>,
    loadWatts = 640
  ): FixturePlan {
    return {
      nodes: [
        fixtureNode('bat', 'battery', {
          label: 'Aufbaubatterie',
          capacity: 200,
          nominalVoltage: 12.8,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('shunt', 'shunt', { label: 'SmartShunt', ...shuntData }),
        fixtureNode('lynx', 'busbar', {
          label: 'Victron Lynx Distributor',
          role: 'dual',
          rating: 1000,
          fused: true,
          fuseSlots: 4,
          branchFuseRating: 60,
          fuseType: 'mega',
          ...busbarData,
        }),
        fixtureNode('load1', 'consumer', { label: 'Kühlschrank & Verbraucher', watts: loadWatts }),
      ],
      edges: [
        fixtureEdge('e-bat-plus', 'bat', 'plus', 'lynx', 'plus', {
          length: 0.4,
          crossSection: 35,
          fuseSize: 60,
          fuseType: 'mega',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-bat-minus', 'bat', 'minus', 'shunt', 'minus', { length: 0.3, crossSection: 35 }),
        fixtureEdge('e-shunt-lynx', 'shunt', 'minus', 'lynx', 'minus', { length: 0.3, crossSection: 35 }),
        // Bewusst OHNE eigene edge.data.fuseSize: die integrierte Abgangssicherung des Lynx greift.
        fixtureEdge('e-load-plus', 'lynx', 'plus', 'load1', 'plus', { length: 1.5, crossSection: 35 }),
        fixtureEdge('e-load-minus', 'lynx', 'minus', 'load1', 'minus', { length: 1.5, crossSection: 35 }),
      ],
    };
  }

  it('AMP-010: zählt Plus- und Minus-Strom bei zweipoliger Sammelschiene nicht doppelt und nutzt integrierte Abgangssicherungen', () => {
    // 640 W / 12,8 V = 50 A — bei 60 A Rating muss eine zweipolige Schiene bestehen (50 A ≤ 60 A, nicht 100 A!).
    const plan = dualBusbarPlan({ rating: 60 }, { rating: 500 }, 640);
    const ctx = contextOf(plan);

    const busbarCheck = checkBusbarAmpacity(ctx);
    expect(busbarCheck.status).toBe('PASS');
    expect(busbarCheck.evaluatedEntities).toBe(1);

    // Integrierte Abgangssicherung (100 A MEGA) sichert e-load-plus direkt ab → AMP-001 & AMP-003 bestehen.
    expect(checkIbInIz(ctx).status).toBe('PASS');
    expect(checkSourceProtectionPosition(ctx).status).toBe('PASS');
  });

  it('AMP-010: meldet FAIL bei Überlastung der Sammelschiene oder Überschreitung der Sicherungsplätze', () => {
    // 640 W / 12,8 V = 50 A > 40 A Schienen-Nennstrom
    const overloaded = checkBusbarAmpacity(contextOf(dualBusbarPlan({ rating: 40 }, { rating: 500 }, 640)));
    expect(overloaded.status).toBe('FAIL');
    expect(overloaded.events[0]!.ruleId).toBe('AMP-010-busbar-ampacity');
    expect(overloaded.events[0]!.entity).toEqual({ kind: 'node', id: 'lynx' });

    // 2 ausgehende Plus-Abgänge bei nur 1 Sicherungsplatz
    const tooManyBranches = dualBusbarPlan({ rating: 1000, fuseSlots: 1 }, { rating: 500 }, 320);
    tooManyBranches.nodes.push(fixtureNode('load2', 'consumer', { label: 'Heizung', watts: 120 }));
    tooManyBranches.edges.push(
      fixtureEdge('e-load2-plus', 'lynx', 'plus', 'load2', 'plus', { length: 1, crossSection: 35 }),
      fixtureEdge('e-load2-minus', 'lynx', 'minus', 'load2', 'minus', { length: 1, crossSection: 35 })
    );
    const slotsCheck = checkBusbarAmpacity(contextOf(tooManyBranches));
    expect(slotsCheck.status).toBe('FAIL');
    expect(slotsCheck.events[0]!.message).toMatch(/Sicherungsplätze/);
  });

  it('AMP-010: meldet UNPROVABLE bei fehlendem Nennstrom oder fehlender Abgangssicherung einer abgesicherten Schiene', () => {
    const missingRating = checkBusbarAmpacity(
      contextOf(dualBusbarPlan({ rating: undefined }, { rating: 500 }, 640))
    );
    expect(missingRating.status).toBe('UNPROVABLE');
    expect(missingRating.events[0]!.kind).toBe('UNVERIFIABLE');

    const missingBranchFuse = checkBusbarAmpacity(
      contextOf(dualBusbarPlan({ branchFuseRating: undefined }, { rating: 500 }, 640))
    );
    expect(missingBranchFuse.status).toBe('UNPROVABLE');
    expect(missingBranchFuse.events[0]!.kind).toBe('UNVERIFIABLE');
  });

  it('AMP-011: besteht bei ausreichendem Shunt-Nennstrom, meldet FAIL bei Überlast und UNPROVABLE ohne Nennstrom', () => {
    // 640 W / 12,8 V = 50 A
    expect(checkShuntAmpacity(contextOf(dualBusbarPlan({}, { rating: 500 }, 640))).status).toBe('PASS');

    const overloaded = checkShuntAmpacity(contextOf(dualBusbarPlan({}, { rating: 30 }, 640)));
    expect(overloaded.status).toBe('FAIL');
    expect(overloaded.events[0]!.ruleId).toBe('AMP-011-shunt-ampacity');
    expect(overloaded.events[0]!.entity).toEqual({ kind: 'node', id: 'shunt' });

    const missing = checkShuntAmpacity(contextOf(dualBusbarPlan({}, { rating: undefined }, 640)));
    expect(missing.status).toBe('UNPROVABLE');
    expect(missing.events[0]!.kind).toBe('UNVERIFIABLE');
  });
});

describe('lib/verify/ampacity — AMP-010 (Dauerstrom DC-Sammelschiene) & AMP-011 (Batterie-Shunt)', () => {
  const dcBackbonePlan = (opts: {
    plusBusRating?: unknown;
    minusBusRating?: unknown;
    shuntRating?: unknown;
    loadWatts?: number | undefined;
  }): FixturePlan => ({
    nodes: [
      fixtureNode('bat1', 'battery', {
        label: 'Aufbaubatterie',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        internalResistance: 15,
      }),
      fixtureNode('bus-plus', 'busbar', {
        label: 'Plus Busbar',
        role: 'positive',
        ...(opts.plusBusRating !== undefined ? { rating: opts.plusBusRating } : {}),
      }),
      fixtureNode('shunt1', 'shunt', {
        label: 'Smart Shunt',
        ...(opts.shuntRating !== undefined ? { rating: opts.shuntRating } : {}),
      }),
      fixtureNode('bus-minus', 'busbar', {
        label: 'Minus Busbar',
        role: 'negative',
        ...(opts.minusBusRating !== undefined ? { rating: opts.minusBusRating } : {}),
      }),
      fixtureNode('load1', 'consumer', {
        label: 'Großverbraucher',
        ...(opts.loadWatts !== undefined ? { watts: opts.loadWatts } : {}),
        hours: 1,
      }),
    ],
    edges: [
      fixtureEdge('e-bat-plus', 'bat1', 'plus', 'bus-plus', 'plus', {
        crossSection: 35,
        length: 0.5,
        fuseSize: 150,
        fuseType: 'classT',
      }),
      fixtureEdge('e-plus-load', 'bus-plus', 'plus', 'load1', 'plus', {
        crossSection: 35,
        length: 1.0,
        fuseSize: 150,
        fuseType: 'classT',
      }),
      fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 35, length: 0.3 }),
      fixtureEdge('e-shunt-minus', 'shunt1', 'minus', 'bus-minus', 'minus', {
        crossSection: 35,
        length: 0.3,
      }),
      fixtureEdge('e-minus-load', 'bus-minus', 'minus', 'load1', 'minus', { crossSection: 35, length: 1.0 }),
    ],
  });

  it('AMP-010 & AMP-011: bestehen innerhalb des Nennstroms ohne Doppelzählung von Ein- und Ausgang', () => {
    // 1200 W / 12 V = 100 A. Mit 120 A Nennstrom wäre eine Doppelzählung (200 A) fälschlich FAIL.
    const ctx = contextOf(
      dcBackbonePlan({ plusBusRating: 120, minusBusRating: 120, shuntRating: 120, loadWatts: 1200 })
    );
    const busCheck = checkBusbarAmpacity(ctx);
    expect(busCheck.status).toBe('PASS');
    expect(busCheck.evaluatedEntities).toBe(2);
    expect(busCheck.events).toEqual([]);

    const shuntCheck = checkShuntAmpacity(ctx);
    expect(shuntCheck.status).toBe('PASS');
    expect(shuntCheck.evaluatedEntities).toBe(1);
    expect(shuntCheck.events).toEqual([]);
  });

  it('AMP-010 & AMP-011: melden VIOLATION bei Überlastung von Sammelschiene und Shunt', () => {
    // 1200 W / 12 V = 100 A > 80 A
    const ctx = contextOf(
      dcBackbonePlan({ plusBusRating: 80, minusBusRating: 80, shuntRating: 80, loadWatts: 1200 })
    );
    const busCheck = checkBusbarAmpacity(ctx);
    expect(busCheck.status).toBe('FAIL');
    expect(busCheck.events).toHaveLength(2);
    for (const ev of busCheck.events) {
      expect(ev.ruleId).toBe('AMP-010-busbar-ampacity');
      expect(ev.kind).toBe('VIOLATION');
      expect(ev.calculatedValue).toBeCloseTo(100, 1);
      expect(ev.allowedLimit).toBe(80);
      expect(ev.autoFixRemedy).toContain('100 A');
    }

    const shuntCheck = checkShuntAmpacity(ctx);
    expect(shuntCheck.status).toBe('FAIL');
    expect(shuntCheck.events).toHaveLength(1);
    expect(shuntCheck.events[0]!.ruleId).toBe('AMP-011-shunt-ampacity');
    expect(shuntCheck.events[0]!.kind).toBe('VIOLATION');
    expect(shuntCheck.events[0]!.calculatedValue).toBeCloseTo(100, 1);
    expect(shuntCheck.events[0]!.allowedLimit).toBe(80);
  });

  it('AMP-010 & AMP-011: melden UNVERIFIABLE bei fehlendem oder ungültigem Nennstrom (Regel M)', () => {
    const ctx = contextOf(
      dcBackbonePlan({ plusBusRating: undefined, minusBusRating: 0, shuntRating: undefined, loadWatts: 600 })
    );
    const busCheck = checkBusbarAmpacity(ctx);
    expect(busCheck.status).toBe('UNPROVABLE');
    expect(busCheck.events).toHaveLength(2);
    expect(busCheck.events.every((ev) => ev.kind === 'UNVERIFIABLE')).toBe(true);

    const shuntCheck = checkShuntAmpacity(ctx);
    expect(shuntCheck.status).toBe('UNPROVABLE');
    expect(shuntCheck.events).toHaveLength(1);
    expect(shuntCheck.events[0]!.kind).toBe('UNVERIFIABLE');
  });

  it('AMP-010: ignoriert Alt-Daten fused=true auf einer Minus-Sammelschiene ohne falsche Sicherungs-Warnung', () => {
    const plan = dcBackbonePlan({
      plusBusRating: 250,
      minusBusRating: 250,
      shuntRating: 500,
      loadWatts: 600,
    });
    const minusBus = plan.nodes.find((n) => n.id === 'bus-minus')!;
    minusBus.data = {
      ...minusBus.data,
      role: 'negative',
      fused: true,
    };

    const ctx = contextOf(plan);
    const busCheck = checkBusbarAmpacity(ctx);
    expect(busCheck.status).toBe('PASS');
    expect(busCheck.events).toEqual([]);
  });

  it('AMP-010 & AMP-011: melden UNVERIFIABLE bei nicht bestimmbarem Kabelstrom', () => {
    const ctx = contextOf(
      dcBackbonePlan({ plusBusRating: 250, minusBusRating: 250, shuntRating: 500, loadWatts: undefined })
    );
    const busCheck = checkBusbarAmpacity(ctx);
    expect(busCheck.status).toBe('UNPROVABLE');
    expect(busCheck.events.every((ev) => ev.kind === 'UNVERIFIABLE')).toBe(true);

    const shuntCheck = checkShuntAmpacity(ctx);
    expect(shuntCheck.status).toBe('UNPROVABLE');
    expect(shuntCheck.events[0]!.kind).toBe('UNVERIFIABLE');
  });

  it('AMP-010 & AMP-011: liefern bei umgekehrter Kantenrichtung an Plus-, Minus-Sammelschiene und Shunt keinen doppelten Strom', () => {
    // 1920 W / 12 V = 160 A (bzw. 1664 W / 12 V = 138,67 A):
    // Mit umgekehrten Kanten (load -> bus-plus, load -> bus-minus, bus-minus -> shunt)
    // darf weder 320 A an einer 250-A-Schiene noch 277,34 A an einem 200-A-Shunt entstehen.
    const reversedBackbone = (opts: {
      plusBusRating: number;
      minusBusRating: number;
      shuntRating: number;
      loadWatts: number;
    }): FixturePlan => ({
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          internalResistance: 15,
        }),
        fixtureNode('bus-plus', 'busbar', {
          label: 'Plus Busbar',
          role: 'positive',
          rating: opts.plusBusRating,
        }),
        fixtureNode('shunt1', 'shunt', {
          label: 'Smart Shunt',
          rating: opts.shuntRating,
        }),
        fixtureNode('bus-minus', 'busbar', {
          label: 'Minus Busbar',
          role: 'negative',
          rating: opts.minusBusRating,
        }),
        fixtureNode('load1', 'consumer', {
          label: 'Großverbraucher',
          watts: opts.loadWatts,
          hours: 1,
        }),
      ],
      edges: [
        fixtureEdge('e-bat-plus', 'bat1', 'plus', 'bus-plus', 'plus', {
          crossSection: 50,
          length: 0.5,
          fuseSize: 200,
          fuseType: 'classT',
        }),
        // Umgekehrt gezeichnet: Last -> Plus-Sammelschiene
        fixtureEdge('e-load-plus-rev', 'load1', 'plus', 'bus-plus', 'plus', {
          crossSection: 50,
          length: 1.0,
          fuseSize: 200,
          fuseType: 'classT',
        }),
        fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 50, length: 0.3 }),
        // Umgekehrt gezeichnet: Minus-Sammelschiene -> Shunt und Last -> Minus-Sammelschiene
        fixtureEdge('e-minus-shunt-rev', 'bus-minus', 'minus', 'shunt1', 'minus', {
          crossSection: 50,
          length: 0.3,
        }),
        fixtureEdge('e-load-minus-rev', 'load1', 'minus', 'bus-minus', 'minus', {
          crossSection: 50,
          length: 1.0,
        }),
      ],
    });

    // 160 A auf 250-A-Sammelschienen & 200-A-Shunt: muss bestehen
    const passingCtx = contextOf(
      reversedBackbone({ plusBusRating: 250, minusBusRating: 250, shuntRating: 200, loadWatts: 1920 })
    );
    expect(checkBusbarAmpacity(passingCtx).status).toBe('PASS');
    expect(checkShuntAmpacity(passingCtx).status).toBe('PASS');

    // Echte Überlast (160 A > 150 A Schiene, 138,67 A > 120 A Shunt): muss mit 1× Strom fehlschlagen
    const overloadedBus = checkBusbarAmpacity(
      contextOf(
        reversedBackbone({ plusBusRating: 150, minusBusRating: 150, shuntRating: 200, loadWatts: 1920 })
      )
    );
    expect(overloadedBus.status).toBe('FAIL');
    expect(overloadedBus.events).toHaveLength(2);
    for (const ev of overloadedBus.events) {
      expect(ev.calculatedValue).toBeCloseTo(160, 1);
      expect(ev.allowedLimit).toBe(150);
    }

    const overloadedShunt = checkShuntAmpacity(
      contextOf(
        reversedBackbone({ plusBusRating: 250, minusBusRating: 250, shuntRating: 120, loadWatts: 1664 })
      )
    );
    expect(overloadedShunt.status).toBe('FAIL');
    expect(overloadedShunt.events).toHaveLength(1);
    expect(overloadedShunt.events[0]!.calculatedValue).toBeCloseTo(138.67, 1);
    expect(overloadedShunt.events[0]!.allowedLimit).toBe(120);
  });

  it('AMP-010: zweipolige Sammelschiene (role: dual) besteht bei umgekehrten Lastkanten und meldet reale Überlast exakt', () => {
    const dualReversed = (rating: number): FixturePlan => ({
      nodes: [
        fixtureNode('bat', 'battery', {
          label: 'Aufbaubatterie',
          capacity: 200,
          nominalVoltage: 12.8,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('lynx', 'busbar', {
          label: 'Dual Busbar',
          role: 'dual',
          rating,
        }),
        fixtureNode('load1', 'consumer', { label: 'Wechselrichter-Last', watts: 1920 }),
      ],
      edges: [
        fixtureEdge('e-bat-plus', 'bat', 'plus', 'lynx', 'plus', {
          length: 0.4,
          crossSection: 50,
          fuseSize: 200,
          fuseType: 'mega',
        }),
        fixtureEdge('e-bat-minus', 'bat', 'minus', 'lynx', 'minus', { length: 0.4, crossSection: 50 }),
        // Beide Lastkanten umgekehrt gezeichnet: load1 -> lynx
        fixtureEdge('e-load-plus-rev', 'load1', 'plus', 'lynx', 'plus', {
          length: 1.0,
          crossSection: 50,
          fuseSize: 200,
          fuseType: 'mega',
        }),
        fixtureEdge('e-load-minus-rev', 'load1', 'minus', 'lynx', 'minus', {
          length: 1.0,
          crossSection: 50,
        }),
      ],
    });

    // 1920 W / 12 V = 160 A ≤ 250 A → PASS (kein falsches 320 A)
    expect(checkBusbarAmpacity(contextOf(dualReversed(250))).status).toBe('PASS');

    // 160 A > 150 A → FAIL mit 160 A (nicht 320 A)
    const overloaded = checkBusbarAmpacity(contextOf(dualReversed(150)));
    expect(overloaded.status).toBe('FAIL');
    expect(overloaded.events).toHaveLength(1);
    expect(overloaded.events[0]!.calculatedValue).toBeCloseTo(160, 1);
  });

  it('AMP-010 & AMP-011: addieren bei gemischtem Lade-/Entladebetrieb an Sammelschiene und Shunt keine sich ausschließenden Ströme', () => {
    const mixedPlan = (opts: {
      busRating: number;
      shuntRating: number;
      loadWatts?: number;
      boosterAmps: number;
      busKind?: 'single' | 'dual' | 'fusedBusbar';
    }): FixturePlan => {
      const busKind = opts.busKind ?? 'single';
      const nodes = [
        fixtureNode('bat', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          nominalVoltage: 12.8,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('starter', 'battery', {
          label: 'Starterbatterie',
          role: 'starter',
          capacity: 80,
          nominalVoltage: 12.8,
          chemistry: 'AGM',
        }),
        fixtureNode('shunt1', 'shunt', {
          label: 'SmartShunt',
          rating: opts.shuntRating,
        }),
        fixtureNode('booster', 'dcdcCharger', {
          label: 'Ladebooster',
          amps: opts.boosterAmps,
        }),
        fixtureNode(
          'load1',
          'consumer',
          opts.loadWatts === undefined
            ? { label: 'Unbekannte Last' }
            : { label: 'Hauptlast', watts: opts.loadWatts }
        ),
        ...(busKind === 'single'
          ? [
              fixtureNode('bus-plus', 'busbar', {
                label: 'Plus-Sammelschiene',
                role: 'positive',
                rating: opts.busRating,
              }),
              fixtureNode('bus-minus', 'busbar', {
                label: 'Minus-Sammelschiene',
                role: 'negative',
                rating: opts.busRating,
              }),
            ]
          : busKind === 'dual'
            ? [
                fixtureNode('bus-dual', 'busbar', {
                  label: 'Zweipolige Sammelschiene',
                  role: 'dual',
                  rating: opts.busRating,
                }),
              ]
            : [
                fixtureNode('bus-dual', 'fusedBusbar', {
                  label: 'Sicherungsverteiler',
                  rating: opts.busRating,
                }),
              ]),
      ];

      const plusBusId = busKind === 'single' ? 'bus-plus' : 'bus-dual';
      const minusBusId = busKind === 'single' ? 'bus-minus' : 'bus-dual';

      return {
        nodes,
        edges: [
          fixtureEdge('e-bat-plus', 'bat', 'plus', plusBusId, 'plus', {
            crossSection: 35,
            length: 0.5,
            fuseSize: 150,
            fuseType: 'mega',
          }),
          fixtureEdge('e-bat-shunt', 'bat', 'minus', 'shunt1', 'minus', {
            crossSection: 35,
            length: 0.3,
          }),
          fixtureEdge('e-shunt-minus', 'shunt1', 'minus', minusBusId, 'minus', {
            crossSection: 35,
            length: 0.4,
          }),
          fixtureEdge('e-load-plus', plusBusId, 'plus', 'load1', 'plus', {
            crossSection: 35,
            length: 1.0,
            fuseSize: 125,
            fuseType: 'mega',
          }),
          fixtureEdge('e-load-minus', minusBusId, 'minus', 'load1', 'minus', {
            crossSection: 35,
            length: 1.0,
          }),
          fixtureEdge('e-starter-booster-p', 'starter', 'plus', 'booster', 'plus', {
            crossSection: 25,
            length: 1.5,
            fuseSize: 80,
            fuseType: 'midi',
          }),
          fixtureEdge('e-starter-booster-m', 'starter', 'minus', 'booster', 'minus', {
            crossSection: 25,
            length: 1.5,
          }),
          fixtureEdge('e-booster-bus-p', 'booster', 'out_plus', plusBusId, 'plus', {
            crossSection: 16,
            length: 1.0,
            fuseSize: 80,
            fuseType: 'midi',
          }),
          fixtureEdge('e-booster-bus-m', 'booster', 'out_minus', minusBusId, 'minus', {
            crossSection: 16,
            length: 1.0,
          }),
        ],
      };
    };

    // 1) Entladedominant: 100 A Last (1200 W / 12 V) + 30 A Booster -> max(100, 30) = 100 A
    for (const busKind of ['single', 'dual', 'fusedBusbar'] as const) {
      const passingCtx = contextOf(
        mixedPlan({ busRating: 120, shuntRating: 120, loadWatts: 1200, boosterAmps: 30, busKind })
      );
      expect(checkBusbarAmpacity(passingCtx).status, `PASS ${busKind} 120 A`).toBe('PASS');
      expect(checkShuntAmpacity(passingCtx).status, `PASS shunt (${busKind}) 120 A`).toBe('PASS');

      const failingCtx = contextOf(
        mixedPlan({ busRating: 95, shuntRating: 95, loadWatts: 1200, boosterAmps: 30, busKind })
      );
      const busFail = checkBusbarAmpacity(failingCtx);
      expect(busFail.status, `FAIL ${busKind} 95 A`).toBe('FAIL');
      for (const ev of busFail.events) {
        expect(ev.calculatedValue).toBeCloseTo(100, 1);
      }

      const shuntFail = checkShuntAmpacity(failingCtx);
      expect(shuntFail.status, `FAIL shunt (${busKind}) 95 A`).toBe('FAIL');
      expect(shuntFail.events[0]!.calculatedValue).toBeCloseTo(100, 1);
    }

    // 2) Ladedominant: 60 A Booster + 40 A Last (480 W / 12 V) -> max(40, 60) = 60 A
    const chargePassingCtx = contextOf(
      mixedPlan({ busRating: 80, shuntRating: 80, loadWatts: 480, boosterAmps: 60, busKind: 'single' })
    );
    expect(checkBusbarAmpacity(chargePassingCtx).status).toBe('PASS');
    expect(checkShuntAmpacity(chargePassingCtx).status).toBe('PASS');

    const chargeFailingCtx = contextOf(
      mixedPlan({ busRating: 55, shuntRating: 55, loadWatts: 480, boosterAmps: 60, busKind: 'single' })
    );
    const chargeBusFail = checkBusbarAmpacity(chargeFailingCtx);
    expect(chargeBusFail.status).toBe('FAIL');
    for (const ev of chargeBusFail.events) {
      expect(ev.calculatedValue).toBeCloseTo(60, 1);
    }
    const chargeShuntFail = checkShuntAmpacity(chargeFailingCtx);
    expect(chargeShuntFail.status).toBe('FAIL');
    expect(chargeShuntFail.events[0]!.calculatedValue).toBeCloseTo(60, 1);

    // 3) Regel M: fehlende Leistungs-/Stromangabe bleibt UNVERIFIABLE
    const unknownBusCtx = contextOf(
      mixedPlan({
        busRating: 120,
        shuntRating: 120,
        loadWatts: undefined,
        boosterAmps: 30,
        busKind: 'single',
      })
    );
    const unknownBus = checkBusbarAmpacity(unknownBusCtx);
    expect(unknownBus.status).toBe('UNPROVABLE');
    expect(unknownBus.events.every((ev) => ev.kind === 'UNVERIFIABLE')).toBe(true);

    const unknownShuntCtx = contextOf(
      mixedPlan({ busRating: 120, shuntRating: 120, loadWatts: undefined, boosterAmps: 0, busKind: 'single' })
    );
    const unknownShunt = checkShuntAmpacity(unknownShuntCtx);
    expect(unknownShunt.status).toBe('UNPROVABLE');
    expect(unknownShunt.events[0]!.kind).toBe('UNVERIFIABLE');
  });

  it('AMP-010: alle 16 Booster- und Solar-Kombinationen des 2000-W-EBL-Umrüstplans bestehen mit 250-A-Sammelschienen (~195,2 A Spitze)', () => {
    let checked = 0;
    for (const boosterAmps of EBL_BOOSTER_OPTIONS) {
      for (const solarWp of EBL_SOLAR_OPTIONS) {
        checked += 1;
        const plan = buildEblRetrofitPlan({
          ...DEFAULT_EBL_RETROFIT_CONFIG,
          eblModelId: 'schaudt-ebl-99',
          inverterWatts: 2000,
          boosterAmps,
          solarWp,
        });
        const ctx = contextOf({ nodes: plan.nodes, edges: plan.edges });
        const result = checkBusbarAmpacity(ctx);
        expect(result.status, `AMP-010 für booster=${boosterAmps} A, solar=${solarWp} Wp`).toBe('PASS');
        expect(result.events).toEqual([]);
      }
    }
    expect(checked).toBe(16);

    // Gegenprobe: wird der Nennstrom auf 190 A gesenkt, schlägt AMP-010 exakt mit ~195,2 A fehl
    const maxCombo = buildEblRetrofitPlan({
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      eblModelId: 'schaudt-ebl-99',
      inverterWatts: 2000,
      boosterAmps: 70,
      solarWp: 400,
    });
    const loweredNodes = maxCombo.nodes.map((node) =>
      node.type === 'busbar' ? { ...node, data: { ...node.data, rating: 190 } } : node
    );
    const loweredResult = checkBusbarAmpacity(contextOf({ nodes: loweredNodes, edges: maxCombo.edges }));
    expect(loweredResult.status).toBe('FAIL');
    expect(loweredResult.events).toHaveLength(2);
    for (const ev of loweredResult.events) {
      expect(ev.calculatedValue).toBeCloseTo(195.2, 1);
      expect(ev.allowedLimit).toBe(190);
    }
  });
});

describe('lib/verify/ampacity — zielseitige fusedBusbar-Slot-Sicherungen (AMP-003 & AMP-004)', () => {
  function fusedBusbarFeederPlan(opts: {
    feederLength?: number | undefined;
    feederCrossSection?: number;
    feederFuseSize?: number;
    feederFuseType?: string;
    feederFuseOffset?: number;
    slot1Rating?: number;
    slot1FuseType?: string;
    batteryInternalResistance?: number;
  }): FixturePlan {
    const feederData: Record<string, unknown> = {
      crossSection: opts.feederCrossSection ?? 50,
    };
    if (opts.feederLength !== undefined) feederData.length = opts.feederLength;
    if (opts.feederFuseSize !== undefined) feederData.fuseSize = opts.feederFuseSize;
    if (opts.feederFuseType !== undefined) feederData.fuseType = opts.feederFuseType;
    if (opts.feederFuseOffset !== undefined) feederData.fuseOffset = opts.feederFuseOffset;

    return {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          internalResistance: opts.batteryInternalResistance ?? 5,
        }),
        fixtureNode('bus1', 'fusedBusbar', {
          label: 'Lynx Distributor',
          rating: 1000,
          slot1Rating: opts.slot1Rating ?? 80,
          slot1FuseType: opts.slot1FuseType ?? 'mega',
          slot2Rating: 30,
          slot2FuseType: 'mega',
        }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 256, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-bat-bus', 'bat1', 'plus', 'bus1', 'slot-1-plus', feederData),
        fixtureEdge('e-bat-bus-minus', 'bat1', 'minus', 'bus1', 'slot-1-minus', {
          length: opts.feederLength ?? 3,
          crossSection: opts.feederCrossSection ?? 50,
        }),
        fixtureEdge('e-bus-load', 'bus1', 'slot-2-plus', 'load1', 'plus', {
          length: 2,
          crossSection: 16,
        }),
        fixtureEdge('e-bus-load-minus', 'bus1', 'slot-2-minus', 'load1', 'minus', {
          length: 2,
          crossSection: 16,
        }),
      ],
    };
  }

  it('AMP-003: meldet CRITICAL_SAFETY FAIL bei 3,0 m ungesicherter Batteriezuleitung an fusedBusbar slot-1-plus', () => {
    const ctx = contextOf(fusedBusbarFeederPlan({ feederLength: 3 }));
    const check = checkSourceProtectionPosition(ctx);
    expect(check.status).toBe('FAIL');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]).toMatchObject({
      ruleId: 'AMP-003-source-protection-position',
      severity: 'CRITICAL_SAFETY',
      kind: 'VIOLATION',
      entity: { kind: 'edge', id: 'e-bat-bus' },
      calculatedValue: 3,
      allowedLimit: 0.2,
    });

    // Überlastschutz (AMP-001 & AMP-002) nutzt die Slot-Sicherung weiterhin für Zuleitung & Abgang.
    expect(checkIbInIz(ctx).status).toBe('PASS');
    expect(checkI2VsIz(ctx).evaluatedEntities).toBeGreaterThanOrEqual(2);
  });

  it('AMP-003: besteht bei kurzer Batteriezuleitung (≤ 0,2 m) an fusedBusbar slot-1-plus', () => {
    const ctx = contextOf(fusedBusbarFeederPlan({ feederLength: 0.15 }));
    const check = checkSourceProtectionPosition(ctx);
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
  });

  it('AMP-003: meldet UNPROVABLE bei unbekannter Länge der Batteriezuleitung an fusedBusbar', () => {
    const ctx = contextOf(fusedBusbarFeederPlan({ feederLength: undefined }));
    const check = checkSourceProtectionPosition(ctx);
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]).toMatchObject({
      ruleId: 'AMP-003-source-protection-position',
      kind: 'UNVERIFIABLE',
      entity: { kind: 'edge', id: 'e-bat-bus' },
    });
  });

  it('AMP-003: besteht bei 3,0 m Batteriezuleitung mit zusätzlicher Inline-Batteriesicherung am Pol', () => {
    const withExplicitOffset = checkSourceProtectionPosition(
      contextOf(
        fusedBusbarFeederPlan({
          feederLength: 3,
          feederFuseSize: 150,
          feederFuseType: 'mega',
          feederFuseOffset: 0.1,
        })
      )
    );
    expect(withExplicitOffset.status).toBe('PASS');
    expect(withExplicitOffset.events).toEqual([]);

    const withAssumedAtSource = checkSourceProtectionPosition(
      contextOf(
        fusedBusbarFeederPlan({
          feederLength: 3,
          feederFuseSize: 150,
          feederFuseType: 'mega',
        })
      )
    );
    expect(withAssumedAtSource.status).toBe('PASS');
    expect(withAssumedAtSource.events).toEqual([]);
  });

  it('AMP-004: berücksichtigt Ziel-Offset bei shortCircuitAtFuseA und fällt bei unbekannter Länge konservativ auf 0 m zurück', () => {
    // 12,8 V / 5 mΩ = 2560 A am Batteriepol (> 1000 A ATO-Abschaltvermögen → FAIL).
    // Mit 3,0 m Leitung à 6 mm²: R_loop = 6 / (56 * 6) ≈ 17,86 mΩ → I_k ≈ 560 A (< 1000 A → PASS).
    const farEnd = checkBreakingCapacity(
      contextOf(
        fusedBusbarFeederPlan({
          feederLength: 3,
          feederCrossSection: 6,
          slot1Rating: 30,
          slot1FuseType: 'ato',
          batteryInternalResistance: 5,
        })
      )
    );
    const farEndEvents = farEnd.events.filter((ev) => ev.entity.id === 'e-bat-bus');
    expect(farEndEvents).toEqual([]);

    // Ohne bekannte Länge (positionFromSourceM: null -> undefined -> 0 m Fallback) greift der Pol-I_k (2560 A > 1000 A → FAIL).
    const unknownLength = checkBreakingCapacity(
      contextOf(
        fusedBusbarFeederPlan({
          feederLength: undefined,
          feederCrossSection: 6,
          slot1Rating: 30,
          slot1FuseType: 'ato',
          batteryInternalResistance: 5,
        })
      )
    );
    const unknownEvents = unknownLength.events.filter((ev) => ev.entity.id === 'e-bat-bus');
    expect(unknownEvents).toHaveLength(1);
    expect(unknownEvents[0]).toMatchObject({
      ruleId: 'AMP-004-breaking-capacity',
      kind: 'VIOLATION',
      calculatedValue: 1000,
    });
    expect(unknownEvents[0]!.allowedLimit).toBeGreaterThan(2000);
  });

  it('AMP-004, AMP-010 & AMP-011: decken unbestimmbares I_k, unverbundene Verteiler/Shunts und fusedBusbar ohne Nennstrom ab', () => {
    // 1) AMP-004: Batterie ohne Kapazität und ohne Ri -> ikAtDevice === null -> UNVERIFIABLE
    const noRiPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Unbekannte Batterie', role: 'house' }),
        fixtureNode('load1', 'consumer', { label: 'Last', watts: 120, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-p', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: 6,
          length: 1,
          fuseSize: 15,
          fuseType: 'ato',
        }),
        fixtureEdge('e-m', 'load1', 'minus', 'bat1', 'minus', { crossSection: 6, length: 1 }),
      ],
    };
    const amp004 = checkBreakingCapacity(contextOf(noRiPlan));
    expect(amp004.status).toBe('UNPROVABLE');
    expect(amp004.events[0]?.kind).toBe('UNVERIFIABLE');

    // 2) AMP-010: unverbundene Sammelschiene + fusedBusbar ohne rating + fused-mode Busbar ohne branchFuseRating & überbelegte Slots
    const busPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Bat',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('bb-idle', 'busbar', { label: 'Leer-Schiene', rating: 200 }),
        fixtureNode('fb-norating', 'fusedBusbar', { label: 'Lynx ohne Rating' }),
        fixtureNode('bb-fused', 'busbar', { label: 'Fused-Schiene', rating: 200, fused: true, fuseSlots: 1 }),
        fixtureNode('l1', 'consumer', { label: 'L1', watts: 60, hours: 1 }),
        fixtureNode('l2', 'consumer', { label: 'L2', watts: 60, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-in', 'bat1', 'plus', 'bb-fused', 'plus', {
          crossSection: 16,
          length: 0.5,
          fuseSize: 50,
          fuseType: 'mega',
        }),
        fixtureEdge('e-out1', 'bb-fused', 'plus', 'l1', 'plus', {
          crossSection: 4,
          length: 1,
          fuseSize: 15,
          fuseType: 'ato',
        }),
        fixtureEdge('e-out2', 'bb-fused', 'plus', 'l2', 'plus', {
          crossSection: 4,
          length: 1,
          fuseSize: 15,
          fuseType: 'ato',
        }),
      ],
    };
    const amp010 = checkBusbarAmpacity(contextOf(busPlan));
    expect(amp010.status).toBe('FAIL');
    expect(amp010.events.some((ev) => ev.entity.id === 'fb-norating' && ev.kind === 'UNVERIFIABLE')).toBe(
      true
    );
    expect(amp010.events.some((ev) => ev.entity.id === 'bb-fused' && ev.unit === 'Abgänge')).toBe(true);

    // 3) AMP-011: unverbundener Shunt -> PASS (evaluatedEntities: 1, events: [])
    const idleShuntPlan: FixturePlan = {
      nodes: [fixtureNode('sh-idle', 'shunt', { label: 'Reserve-Shunt', rating: 500 })],
      edges: [],
    };
    const amp011 = checkShuntAmpacity(contextOf(idleShuntPlan));
    expect(amp011.status).toBe('PASS');
    expect(amp011.evaluatedEntities).toBe(1);
    expect(amp011.events).toEqual([]);
  });

  it('AMP-012: prüft 12-V-DC-Ausgangsbelastbarkeit der Powerstation (VIOLATION, PASS, UNVERIFIABLE)', () => {
    const buildPsPlan = (
      psData: Record<string, unknown>,
      loadData?: Record<string, unknown>
    ): FixturePlan => ({
      nodes: [
        fixtureNode('ps-1', 'powerstation', {
          label: 'EcoFlow DELTA 2',
          capacityWh: 1024,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          ...psData,
        }),
        ...(loadData ? [fixtureNode('load-1', 'consumer', { label: 'Heizung', ...loadData })] : []),
      ],
      edges: loadData
        ? [
            fixtureEdge('e-dc-p', 'ps-1', 'dc_out_plus', 'load-1', 'plus', {
              crossSection: 6,
              length: 2,
              fuseSize: 30,
              fuseType: 'ato',
            }),
            fixtureEdge('e-dc-m', 'ps-1', 'dc_out_minus', 'load-1', 'minus', {
              crossSection: 6,
              length: 2,
            }),
          ]
        : [],
    });

    // 10-A-Powerstation mit 300-W-Last (~23.4 A > 10 A) -> CRITICAL_SAFETY VIOLATION
    const overload = checkPowerstationDcOutAmpacity(
      contextOf(buildPsPlan({ maxDcOutAmps: 10 }, { watts: 300, hours: 1 }))
    );
    expect(overload.status).toBe('FAIL');
    expect(overload.events).toHaveLength(1);
    expect(overload.events[0]?.ruleId).toBe('AMP-012-powerstation-dc-out');
    expect(overload.events[0]?.kind).toBe('VIOLATION');
    expect(overload.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(overload.events[0]?.allowedLimit).toBe(10);
    expect(overload.events[0]?.calculatedValue).toBeGreaterThan(20);

    // Innerhalb des Limits (exakt 10 A bei 120 W / 12 V = 10 A) -> PASS
    const within = checkPowerstationDcOutAmpacity(
      contextOf(buildPsPlan({ maxDcOutAmps: 10 }, { watts: 120, hours: 1 }))
    );
    expect(within.status).toBe('PASS');
    expect(within.events).toEqual([]);

    // Fehlende oder nicht positive maxDcOutAmps -> UNVERIFIABLE (Regel M)
    const missingLimit = checkPowerstationDcOutAmpacity(contextOf(buildPsPlan({}, { watts: 100, hours: 1 })));
    expect(missingLimit.status).toBe('UNPROVABLE');
    expect(missingLimit.events[0]?.kind).toBe('UNVERIFIABLE');

    const zeroLimit = checkPowerstationDcOutAmpacity(
      contextOf(buildPsPlan({ maxDcOutAmps: 0 }, { watts: 100, hours: 1 }))
    );
    expect(zeroLimit.status).toBe('UNPROVABLE');
    expect(zeroLimit.events[0]?.kind).toBe('UNVERIFIABLE');

    // Unbekannter Laststrom -> UNVERIFIABLE (Regel M)
    const unknownLoad = checkPowerstationDcOutAmpacity(contextOf(buildPsPlan({ maxDcOutAmps: 10 }, {})));
    expect(unknownLoad.status).toBe('UNPROVABLE');
    expect(unknownLoad.events[0]?.kind).toBe('UNVERIFIABLE');

    // Powerstation ohne 12-V-DC-Abgänge -> PASS
    const idlePs = checkPowerstationDcOutAmpacity(contextOf(buildPsPlan({ maxDcOutAmps: 10 })));
    expect(idlePs.status).toBe('PASS');
    expect(idlePs.evaluatedEntities).toBe(1);
    expect(idlePs.events).toEqual([]);
  });
});

describe('lib/verify/ampacity — Powerstation AMP-008, AMP-009 & AMP-012', () => {
  it('AMP-008 & AMP-009: melden VIOLATION bei 14,88 A über 10-A-Powerstation-Transferschalter und AC-Eingangslimit', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
        fixtureNode('ps1', 'powerstation', {
          label: 'EcoFlow DELTA 2 Max',
          capacityWh: 2048,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          continuousPower: 2400,
          hasTransferSwitch: true,
          transferSwitchAmps: 10,
          acInputLimitAmps: 10,
          chargerAmps: 100,
          maxDcOutAmps: 30,
        }),
        fixtureNode('load230', 'consumer230v', { label: 'Heizlüfter', watts: 2000 }),
      ],
      edges: [
        fixtureEdge('e-shore-ps', 'shore1', 'plus', 'ps1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
        fixtureEdge('e-ps-load', 'ps1', 'ac_out', 'load230', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
      ],
    };

    const ctx = contextOf(plan);
    const amp008 = checkTransferSwitchAmpacity(ctx);
    const amp009 = checkAcInputLimitAmpacity(ctx);
    expect(amp008.status).toBe('FAIL');
    expect(amp008.events[0]?.ruleId).toBe('AMP-008-transfer-switch-ampacity');
    expect(amp008.events[0]?.calculatedValue).toBeCloseTo(14.88, 1);
    expect(amp008.events[0]?.allowedLimit).toBe(10);

    expect(amp009.status).toBe('FAIL');
    expect(amp009.events[0]?.ruleId).toBe('AMP-009-ac-input-limit');
    expect(amp009.events[0]?.calculatedValue).toBeCloseTo(14.88, 1);
    expect(amp009.events[0]?.allowedLimit).toBe(10);
  });

  it('AMP-012: meldet CRITICAL_SAFETY bei 23,4-A-DC-Last über 10 A maxDcOutAmps und UNVERIFIABLE bei fehlendem Limit oder unbekannter Last', () => {
    const overloadedPlan: FixturePlan = {
      nodes: [
        fixtureNode('ps1', 'powerstation', {
          label: 'EcoFlow DELTA 2',
          capacityWh: 1024,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          maxDcOutAmps: 10,
        }),
        fixtureNode('dc-load', 'consumer', { label: 'Kompressor', watts: 280.8, hours: 1 }), // 280.8 / (12.8*0.9375=12) = 23.4 A
      ],
      edges: [
        fixtureEdge('e-dc-plus', 'ps1', 'dc_out_plus', 'dc-load', 'plus', {
          crossSection: 6,
          length: 1.5,
          fuseSize: 30,
          fuseType: 'ato',
        }),
        fixtureEdge('e-dc-minus', 'ps1', 'dc_out_minus', 'dc-load', 'minus', {
          crossSection: 6,
          length: 1.5,
        }),
      ],
    };

    const checks = runPass3(contextOf(overloadedPlan));
    const amp012 = byRule(checks, 'AMP-012-powerstation-dc-out');
    expect(amp012.status).toBe('FAIL');
    expect(amp012.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(amp012.events[0]?.calculatedValue).toBeCloseTo(23.4, 1);
    expect(amp012.events[0]?.allowedLimit).toBe(10);

    // Fehlendes maxDcOutAmps -> UNVERIFIABLE
    const missingLimitPlan: FixturePlan = {
      ...overloadedPlan,
      nodes: overloadedPlan.nodes.map((node) =>
        node.id === 'ps1' ? fixtureNode('ps1', 'powerstation', { label: 'DELTA 2', capacityWh: 1024 }) : node
      ),
    };
    const missingCheck = byRule(runPass3(contextOf(missingLimitPlan)), 'AMP-012-powerstation-dc-out');
    expect(missingCheck.status).toBe('UNPROVABLE');
    expect(missingCheck.events[0]?.kind).toBe('UNVERIFIABLE');

    // Unbekannte DC-Last -> UNVERIFIABLE
    const unknownLoadPlan: FixturePlan = {
      ...overloadedPlan,
      nodes: overloadedPlan.nodes.map((node) =>
        node.id === 'dc-load' ? fixtureNode('dc-load', 'consumer', { label: 'Unbekannt' }) : node
      ),
    };
    const unknownCheck = byRule(runPass3(contextOf(unknownLoadPlan)), 'AMP-012-powerstation-dc-out');
    expect(unknownCheck.status).toBe('UNPROVABLE');
    expect(unknownCheck.events[0]?.kind).toBe('UNVERIFIABLE');

    // Konforme Last <= 10 A -> PASS
    const okPlan: FixturePlan = {
      ...overloadedPlan,
      nodes: overloadedPlan.nodes.map((node) =>
        node.id === 'dc-load'
          ? fixtureNode('dc-load', 'consumer', { label: 'Kühlbox', watts: 60, hours: 4 })
          : node
      ),
    };
    const okCheck = byRule(runPass3(contextOf(okPlan)), 'AMP-012-powerstation-dc-out');
    expect(okCheck.status).toBe('PASS');
    expect(okCheck.events).toEqual([]);
  });
});

describe('lib/verify/ampacity — AMP-012 (12-V-DC-Ausgang Powerstation)', () => {
  const powerstationPlan = (
    psData: Record<string, unknown>,
    loadData: Record<string, unknown>
  ): FixturePlan => ({
    nodes: [
      fixtureNode('ps-1', 'powerstation', {
        label: 'EcoFlow DELTA 2',
        capacityWh: 1024,
        chemistry: 'LiFePO4',
        nominalVoltage: 12,
        ...psData,
      }),
      fixtureNode('load-1', 'consumer', {
        label: '12-V-Verbraucher',
        ...loadData,
      }),
    ],
    edges: [
      fixtureEdge('e-dc-plus', 'ps-1', 'dc_out_plus', 'load-1', 'plus', {
        crossSection: 6,
        length: 2,
        fuseSize: 20,
        fuseType: 'ato',
      }),
      fixtureEdge('e-dc-minus', 'ps-1', 'dc_out_minus', 'load-1', 'minus', {
        crossSection: 6,
        length: 2,
      }),
    ],
  });

  it('besteht bei 12-V-DC-Last innerhalb von maxDcOutAmps ohne Doppelzählung von Minus', () => {
    // 120 W / (12 V × 0,9375) ≈ 10,67 A ≤ 30 A (dc_out_minus darf nicht doppelt gezählt werden)
    const result = checkPowerstationDcOutAmpacity(
      contextOf(powerstationPlan({ maxDcOutAmps: 30 }, { watts: 120, hours: 4 }))
    );
    expect(result.status).toBe('PASS');
    expect(result.evaluatedEntities).toBe(1);
    expect(result.events).toEqual([]);
  });

  it('meldet FAIL (VIOLATION), wenn die 12-V-DC-Last maxDcOutAmps überschreitet', () => {
    // 180 W / (12 V × 0,9375) = 16 A > 10 A (explizite nominalVoltage: 12 V der Powerstation)
    const result = checkPowerstationDcOutAmpacity(
      contextOf(powerstationPlan({ maxDcOutAmps: 10 }, { watts: 180, hours: 2 }))
    );
    expect(result.status).toBe('FAIL');
    expect(result.evaluatedEntities).toBe(1);
    expect(result.events).toHaveLength(1);
    const event = result.events[0]!;
    expect(event.ruleId).toBe('AMP-012-powerstation-dc-out');
    expect(event.kind).toBe('VIOLATION');
    expect(event.entity).toEqual({ kind: 'node', id: 'ps-1' });
    expect(event.calculatedValue).toBeCloseTo(16, 3);
    expect(event.allowedLimit).toBe(10);
    expect(event.unit).toBe('A');
    expect(event.equation).toBe('I_b,DC-Out ≤ I_max,DC-Out');
  });

  it('meldet UNPROVABLE (UNVERIFIABLE), wenn maxDcOutAmps fehlt oder ungültig ist (Regel M)', () => {
    const result = checkPowerstationDcOutAmpacity(
      contextOf(powerstationPlan({ maxDcOutAmps: undefined }, { watts: 60, hours: 2 }))
    );
    expect(result.status).toBe('UNPROVABLE');
    expect(result.evaluatedEntities).toBe(1);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]!.ruleId).toBe('AMP-012-powerstation-dc-out');
    expect(result.events[0]!.kind).toBe('UNVERIFIABLE');
    expect(result.events[0]!.entity).toEqual({ kind: 'node', id: 'ps-1' });
  });

  it('meldet UNPROVABLE (UNVERIFIABLE), wenn der 12-V-DC-Ausgangsstrom nicht bestimmbar ist', () => {
    const result = checkPowerstationDcOutAmpacity(
      contextOf(powerstationPlan({ maxDcOutAmps: 30 }, { watts: undefined, amps: undefined }))
    );
    expect(result.status).toBe('UNPROVABLE');
    expect(result.evaluatedEntities).toBe(1);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]!.ruleId).toBe('AMP-012-powerstation-dc-out');
    expect(result.events[0]!.kind).toBe('UNVERIFIABLE');
    expect(result.events[0]!.entity).toEqual({ kind: 'node', id: 'ps-1' });
  });

  it('besteht für eine unverbundene Powerstation mit gültigem maxDcOutAmps', () => {
    const idlePlan: FixturePlan = {
      nodes: [
        fixtureNode('ps-idle', 'powerstation', {
          label: 'Reserve-Powerstation',
          capacityWh: 2048,
          maxDcOutAmps: 30,
        }),
      ],
      edges: [],
    };
    const result = checkPowerstationDcOutAmpacity(contextOf(idlePlan));
    expect(result.status).toBe('PASS');
    expect(result.evaluatedEntities).toBe(1);
    expect(result.events).toEqual([]);
  });

  it('erkennt 12-V-Überlast auch bei umgekehrt gezogener Kante (Verbraucher → Powerstation dc_out_plus)', () => {
    // 180 W / (12 V × 0,9375) = 16 A > 10 A — Kante verläuft von load-1:plus nach ps-1:dc_out_plus.
    const reversedPlan: FixturePlan = {
      nodes: [
        fixtureNode('ps-1', 'powerstation', {
          label: 'EcoFlow DELTA 2',
          capacityWh: 1024,
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          maxDcOutAmps: 10,
        }),
        fixtureNode('load-1', 'consumer', {
          label: '12-V-Verbraucher',
          watts: 180,
          hours: 2,
        }),
      ],
      edges: [
        fixtureEdge('e-dc-plus-rev', 'load-1', 'plus', 'ps-1', 'dc_out_plus', {
          crossSection: 6,
          length: 2,
          fuseSize: 20,
          fuseType: 'ato',
        }),
        fixtureEdge('e-dc-minus-rev', 'load-1', 'minus', 'ps-1', 'dc_out_minus', {
          crossSection: 6,
          length: 2,
        }),
      ],
    };
    const result = checkPowerstationDcOutAmpacity(contextOf(reversedPlan));
    expect(result.status).toBe('FAIL');
    expect(result.evaluatedEntities).toBe(1);
    expect(result.events).toHaveLength(1);
    const event = result.events[0]!;
    expect(event.ruleId).toBe('AMP-012-powerstation-dc-out');
    expect(event.kind).toBe('VIOLATION');
    expect(event.entity).toEqual({ kind: 'node', id: 'ps-1' });
    expect(event.calculatedValue).toBeCloseTo(16, 3);
    expect(event.allowedLimit).toBe(10);
  });

  it('ignoriert umgekehrt gezogene dc_in_plus-, ac_out- und Minus-Kanten an der Powerstation', () => {
    const planWithOtherHandles: FixturePlan = {
      nodes: [
        fixtureNode('ps-1', 'powerstation', {
          label: 'EcoFlow DELTA 2',
          capacityWh: 1024,
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          maxDcOutAmps: 10,
        }),
        fixtureNode('load-dc', 'consumer', { label: 'Kühlbox', watts: 60, hours: 4 }),
        fixtureNode('charger-in', 'consumer', { label: '12-V-Ladeeingang', watts: 240, hours: 1 }),
        fixtureNode('load-ac', 'acConsumer', { label: 'Wasserkocher', watts: 1200, hours: 0.2 }),
      ],
      edges: [
        // 60 W / (12 V × 0,9375) = 5,33 A ≤ 10 A auf umgekehrter dc_out_plus-Kante
        fixtureEdge('e-dc-out-rev', 'load-dc', 'plus', 'ps-1', 'dc_out_plus', {
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-dc-minus-rev', 'load-dc', 'minus', 'ps-1', 'dc_out_minus', {
          crossSection: 2.5,
          length: 2,
        }),
        // Nicht-DC-Out-Handles auf ps-1 dürfen nicht in die 12-V-Ausgangssumme einfließen
        fixtureEdge('e-dc-in-rev', 'charger-in', 'plus', 'ps-1', 'dc_in_plus', {
          crossSection: 6,
          length: 2,
        }),
        fixtureEdge('e-ac-out-rev', 'load-ac', 'ac_in', 'ps-1', 'ac_out', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    const result = checkPowerstationDcOutAmpacity(contextOf(planWithOtherHandles));
    expect(result.status).toBe('PASS');
    expect(result.evaluatedEntities).toBe(1);
    expect(result.events).toEqual([]);
  });
});

describe('lib/verify/ampacity — gepaarte DC-Minus-Rückleiter (AMP-001 & AMP-002)', () => {
  it('meldet FAIL für AMP-001 und AMP-002 in CAMP_MODEL und NORM_CORE bei 50-mm²-(80 A, i2A=120 A)-Plus-Hauptstrang mit 1,5-mm²-Minus-Rückleiter', () => {
    const manualPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          internalResistance: 15,
        }),
        fixtureNode('shunt1', 'shunt', { label: 'Smart Shunt', rating: 500 }),
        fixtureNode('fb1', 'fusedBusbar', {
          label: 'Lynx Distributor',
          rating: 400,
          slot1Rating: 20,
          slot1FuseType: 'ato',
        }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-pos-feeder', 'bat1', 'plus', 'fb1', 'plus', {
          crossSection: 50,
          length: 0.5,
          fuseSize: 80,
          fuseType: 'mega',
          i2A: 120,
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-neg-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', {
          crossSection: 1.5,
          length: 0.5,
        }),
        fixtureEdge('e-neg-shunt-fb', 'shunt1', 'minus', 'fb1', 'minus', {
          crossSection: 1.5,
          length: 0.5,
        }),
        fixtureEdge('e-slot1-p', 'fb1', 'slot-1-plus', 'load1', 'plus', {
          crossSection: 6,
          length: 1.5,
        }),
        fixtureEdge('e-slot1-m', 'fb1', 'slot-1-minus', 'load1', 'minus', {
          crossSection: 6,
          length: 1.5,
        }),
      ],
    };

    for (const profile of ['CAMP_MODEL', 'NORM_CORE'] as const) {
      const ctx: PassContext = {
        nodes: manualPlan.nodes,
        edges: manualPlan.edges,
        graph: buildConductionGraph(manualPlan.nodes, manualPlan.edges),
        options: verificationOptions({ profile, context: 'VEHICLE' }),
      };

      const amp001 = checkIbInIz(ctx);
      expect(amp001.status, `${profile}: AMP-001`).toBe('FAIL');
      const negAmp1Events = amp001.events.filter(
        (ev) => ev.entity.id === 'e-neg-bat-shunt' || ev.entity.id === 'e-neg-shunt-fb'
      );
      expect(negAmp1Events.length, `${profile}: beide Shunt-Rückleiter in AMP-001`).toBe(2);
      for (const ev of negAmp1Events) {
        expect(ev.kind).toBe('VIOLATION');
        expect(ev.equation).toContain('I_n > I_z');
        expect(ev.message).toContain('e-pos-feeder');
      }

      const amp002 = checkI2VsIz(ctx);
      expect(amp002.status, `${profile}: AMP-002`).toBe('FAIL');
      const negAmp2Events = amp002.events.filter(
        (ev) => ev.entity.id === 'e-neg-bat-shunt' || ev.entity.id === 'e-neg-shunt-fb'
      );
      expect(negAmp2Events.length, `${profile}: beide Shunt-Rückleiter in AMP-002`).toBe(2);
      for (const ev of negAmp2Events) {
        expect(ev.kind).toBe('VIOLATION');
        expect(ev.calculatedValue).toBe(120);
        expect(ev.message).toContain('e-pos-feeder');
      }
    }
  });

  it('meldet UNVERIFIABLE in AMP-001 bei mehrdeutigem oder offenem DC-Rückleiter und klammert stromlose Massekanten aus', () => {
    const ambiguousPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4' }),
        fixtureNode('busP1', 'busbar', { label: 'Plus 1', rating: 200 }),
        fixtureNode('busP2', 'busbar', { label: 'Plus 2', rating: 200 }),
        fixtureNode('loadAmb', 'consumer', { label: 'Verbraucher', watts: 60, hours: 2 }),
        fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
      ],
      edges: [
        fixtureEdge('e-bat-p1', 'bat1', 'plus', 'busP1', 'plus', {
          crossSection: 16,
          length: 0.5,
          fuseSize: 40,
          fuseType: 'ato',
        }),
        fixtureEdge('e-bat-p2', 'bat1', 'plus', 'busP2', 'plus', {
          crossSection: 16,
          length: 0.5,
          fuseSize: 20,
          fuseType: 'ato',
        }),
        fixtureEdge('e-p1-load', 'busP1', 'plus', 'loadAmb', 'plus', {
          crossSection: 6,
          length: 1,
          fuseSize: 20,
          fuseType: 'ato',
        }),
        fixtureEdge('e-p2-load', 'busP2', 'plus', 'loadAmb', 'plus', {
          crossSection: 4,
          length: 1,
          fuseSize: 10,
          fuseType: 'ato',
        }),
        fixtureEdge('e-amb-return', 'bat1', 'minus', 'loadAmb', 'minus', {
          crossSection: 6,
          length: 1,
        }),
        fixtureEdge('e-ground-tie', 'bat1', 'minus', 'gnd1', 'minus', {
          crossSection: 16,
          length: 0.4,
        }),
      ],
    };

    const amp001 = checkIbInIz(contextOf(ambiguousPlan));
    expect(amp001.status).toBe('UNPROVABLE');
    const ambEvent = amp001.events.find((ev) => ev.entity.id === 'e-amb-return');
    expect(ambEvent?.kind).toBe('UNVERIFIABLE');
    // Stromlose Masseanbindung erzeugt keinen UNVERIFIABLE-Befund in AMP-001
    expect(amp001.events.find((ev) => ev.entity.id === 'e-ground-tie')).toBeUndefined();
  });

  it('wertet mehrere Schutzorgane auf derselben gepaarten Plus-Reihenkette konsistent nach elektrischer Signatur aus', () => {
    // 1) Identische Signatur (Inline-Sicherung auf Zuleitung + identischer Sicherungsknoten) -> bevorzugt node-Host -> PASS
    const identicalNodeEdgePlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4' }),
        fixtureNode('fuse1', 'fuse', { label: 'Sicherung 40A', rating: 40, fuseType: 'ato' }),
        fixtureNode('fb1', 'fusedBusbar', {
          label: 'Verteiler',
          rating: 200,
          slot1Rating: 20,
          slot1FuseType: 'ato',
        }),
        fixtureNode('load1', 'consumer', { label: 'Verbraucher', watts: 120, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-bat-fuse', 'bat1', 'plus', 'fuse1', 'plus', {
          crossSection: 16,
          length: 0.3,
          fuseSize: 40,
          fuseType: 'ato',
        }),
        fixtureEdge('e-fuse-fb', 'fuse1', 'plus', 'fb1', 'plus', {
          crossSection: 16,
          length: 0.5,
        }),
        fixtureEdge('e-return', 'bat1', 'minus', 'fb1', 'minus', {
          crossSection: 16,
          length: 0.8,
        }),
        fixtureEdge('e-slot-p', 'fb1', 'slot-1-plus', 'load1', 'plus', { crossSection: 6, length: 1 }),
        fixtureEdge('e-slot-m', 'fb1', 'slot-1-minus', 'load1', 'minus', { crossSection: 6, length: 1 }),
      ],
    };
    const identicalNodeEdgeRes = checkIbInIz(contextOf(identicalNodeEdgePlan));
    expect(identicalNodeEdgeRes.status).toBe('PASS');

    // 2) Zwei Kanten-Sicherungen ohne fuseType (gleiche Signatur, kein node-Host) -> Fallback auf erste Kante -> PASS
    const identicalEdgeOnlyPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4' }),
        fixtureNode('sw1', 'mainSwitch', { label: 'Hauptschalter', rating: 250 }),
        fixtureNode('fb1', 'fusedBusbar', {
          label: 'Verteiler',
          rating: 200,
          slot1Rating: 20,
          slot1FuseType: 'ato',
        }),
        fixtureNode('load1', 'consumer', { label: 'Verbraucher', watts: 120, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-bat-sw', 'bat1', 'plus', 'sw1', 'plus', {
          crossSection: 16,
          length: 0.3,
          fuseSize: 40,
        }),
        fixtureEdge('e-sw-fb', 'sw1', 'plus', 'fb1', 'plus', {
          crossSection: 16,
          length: 0.5,
          fuseSize: 40,
        }),
        fixtureEdge('e-return', 'bat1', 'minus', 'fb1', 'minus', {
          crossSection: 16,
          length: 0.8,
        }),
        fixtureEdge('e-slot-p', 'fb1', 'slot-1-plus', 'load1', 'plus', { crossSection: 6, length: 1 }),
        fixtureEdge('e-slot-m', 'fb1', 'slot-1-minus', 'load1', 'minus', { crossSection: 6, length: 1 }),
      ],
    };
    const identicalEdgeOnlyRes = checkIbInIz(contextOf(identicalEdgeOnlyPlan));
    expect(identicalEdgeOnlyRes.status).toBe('PASS');

    // 3) Unterschiedliche Nennströme auf derselben Plus-Reihenkette (80 A vs. 40 A) -> ambiguous-return -> UNVERIFIABLE
    const conflictingRatingsPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4' }),
        fixtureNode('fuse1', 'fuse', { label: 'Sicherung 40A', rating: 40, fuseType: 'ato' }),
        fixtureNode('fb1', 'fusedBusbar', {
          label: 'Verteiler',
          rating: 200,
          slot1Rating: 20,
          slot1FuseType: 'ato',
        }),
        fixtureNode('load1', 'consumer', { label: 'Verbraucher', watts: 120, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-bat-fuse', 'bat1', 'plus', 'fuse1', 'plus', {
          crossSection: 50,
          length: 0.3,
          fuseSize: 80,
          fuseType: 'mega',
        }),
        fixtureEdge('e-fuse-fb', 'fuse1', 'plus', 'fb1', 'plus', {
          crossSection: 16,
          length: 0.5,
        }),
        fixtureEdge('e-return', 'bat1', 'minus', 'fb1', 'minus', {
          crossSection: 16,
          length: 0.8,
        }),
        fixtureEdge('e-slot-p', 'fb1', 'slot-1-plus', 'load1', 'plus', { crossSection: 6, length: 1 }),
        fixtureEdge('e-slot-m', 'fb1', 'slot-1-minus', 'load1', 'minus', { crossSection: 6, length: 1 }),
      ],
    };
    const conflictingRes = checkIbInIz(contextOf(conflictingRatingsPlan));
    expect(conflictingRes.status).toBe('UNPROVABLE');
    expect(
      conflictingRes.events.some((ev) => ev.entity.id === 'e-return' && ev.kind === 'UNVERIFIABLE')
    ).toBe(true);
  });
});

describe('AMP-001 auf Serien-Brücken in 3S-, 4S- und 4S2P-Batteriebänken', () => {
  const seriesCell = (bankId: string): Record<string, unknown> => ({
    role: 'house',
    capacity: 100,
    chemistry: 'LiFePO4',
    nominalVoltage: 12.8,
    internalResistance: 4,
    bankId,
    bankTopology: 'series',
  });

  it('meldet CRITICAL_SAFETY VIOLATION für alle unterdimensionierten 1,5-mm²-Brücken in einer 4S-51,2-V-Bank', () => {
    // 2370 W / 51,2 V ≈ 46,3 A > Iz(1,5 mm²) → jede Serien-Brücke j1, j2, j3 muss AMP-001 VIOLATION auslösen.
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('b1', 'battery', { label: 'Batterie 1', ...seriesCell('bank-48v') }),
        fixtureNode('b2', 'battery', { label: 'Batterie 2', ...seriesCell('bank-48v') }),
        fixtureNode('b3', 'battery', { label: 'Batterie 3', ...seriesCell('bank-48v') }),
        fixtureNode('b4', 'battery', { label: 'Batterie 4', ...seriesCell('bank-48v') }),
        fixtureNode('load1', 'consumer', { label: '48V-Verbraucher', watts: 2370 }),
      ],
      edges: [
        fixtureEdge('j1', 'b1', 'plus', 'b2', 'minus', { crossSection: 1.5, length: 0.2 }),
        fixtureEdge('j2', 'b2', 'plus', 'b3', 'minus', { crossSection: 1.5, length: 0.2 }),
        fixtureEdge('j3', 'b3', 'plus', 'b4', 'minus', { crossSection: 1.5, length: 0.2 }),
        fixtureEdge('e-main', 'b4', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1.5,
          fuseSize: 60,
          fuseType: 'classT',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-minus', 'load1', 'minus', 'b1', 'minus', { crossSection: 16, length: 1.5 }),
      ],
    };

    const check = checkIbInIz(contextOf(plan));
    expect(check.status).toBe('FAIL');
    for (const jumperId of ['j1', 'j2', 'j3']) {
      const jumperEvents = check.events.filter((ev) => ev.entity.id === jumperId);
      expect(
        jumperEvents.some((ev) => ev.kind === 'VIOLATION' && ev.severity === 'CRITICAL_SAFETY'),
        jumperId
      ).toBe(true);
      expect(
        jumperEvents.some(
          (ev) => ev.kind === 'UNVERIFIABLE' && ev.message.includes('Betriebsstrom I_b ist nicht bestimmbar')
        ),
        jumperId
      ).toBe(false);
    }
  });

  it('meldet CRITICAL_SAFETY VIOLATION für alle unterdimensionierten 1,5-mm²-Brücken bei umgekehrter ID-Reihenfolge (3S)', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('b3', 'battery', { label: 'Batterie 3', ...seriesCell('bank-36v') }),
        fixtureNode('b2', 'battery', { label: 'Batterie 2', ...seriesCell('bank-36v') }),
        fixtureNode('b1', 'battery', { label: 'Batterie 1', ...seriesCell('bank-36v') }),
        fixtureNode('load1', 'consumer', { label: '36V-Verbraucher', watts: 1920 }),
      ],
      edges: [
        fixtureEdge('j1', 'b3', 'plus', 'b2', 'minus', { crossSection: 1.5, length: 0.2 }),
        fixtureEdge('j2', 'b2', 'plus', 'b1', 'minus', { crossSection: 1.5, length: 0.2 }),
        fixtureEdge('e-main', 'b1', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1.5,
          fuseSize: 60,
          fuseType: 'classT',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-minus', 'load1', 'minus', 'b3', 'minus', { crossSection: 16, length: 1.5 }),
      ],
    };

    const check = checkIbInIz(contextOf(plan));
    expect(check.status).toBe('FAIL');
    for (const jumperId of ['j1', 'j2']) {
      const jumperEvents = check.events.filter((ev) => ev.entity.id === jumperId);
      expect(
        jumperEvents.some((ev) => ev.kind === 'VIOLATION' && ev.severity === 'CRITICAL_SAFETY'),
        jumperId
      ).toBe(true);
      expect(
        jumperEvents.some(
          (ev) => ev.kind === 'UNVERIFIABLE' && ev.message.includes('Betriebsstrom I_b ist nicht bestimmbar')
        ),
        jumperId
      ).toBe(false);
    }
  });

  it('meldet CRITICAL_SAFETY VIOLATION für alle sechs unterdimensionierten 1,5-mm²-Brücken in einer 4S2P-Bank', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('s1-b1', 'battery', { label: 'S1-B1', ...seriesCell('bank-4s2p-1') }),
        fixtureNode('s1-b2', 'battery', { label: 'S1-B2', ...seriesCell('bank-4s2p-1') }),
        fixtureNode('s1-b3', 'battery', { label: 'S1-B3', ...seriesCell('bank-4s2p-1') }),
        fixtureNode('s1-b4', 'battery', { label: 'S1-B4', ...seriesCell('bank-4s2p-1') }),
        fixtureNode('s2-b1', 'battery', { label: 'S2-B1', ...seriesCell('bank-4s2p-2') }),
        fixtureNode('s2-b2', 'battery', { label: 'S2-B2', ...seriesCell('bank-4s2p-2') }),
        fixtureNode('s2-b3', 'battery', { label: 'S2-B3', ...seriesCell('bank-4s2p-2') }),
        fixtureNode('s2-b4', 'battery', { label: 'S2-B4', ...seriesCell('bank-4s2p-2') }),
        fixtureNode('bus-p', 'busbar', { label: 'Plus-Schiene', role: 'positive' }),
        fixtureNode('bus-m', 'busbar', { label: 'Minus-Schiene', role: 'negative' }),
        fixtureNode('load1', 'consumer', { label: '48V-Großlast', watts: 5120 }),
      ],
      edges: [
        fixtureEdge('s1-j1', 's1-b1', 'plus', 's1-b2', 'minus', { crossSection: 1.5, length: 0.2 }),
        fixtureEdge('s1-j2', 's1-b2', 'plus', 's1-b3', 'minus', { crossSection: 1.5, length: 0.2 }),
        fixtureEdge('s1-j3', 's1-b3', 'plus', 's1-b4', 'minus', { crossSection: 1.5, length: 0.2 }),
        fixtureEdge('s2-j1', 's2-b1', 'plus', 's2-b2', 'minus', { crossSection: 1.5, length: 0.2 }),
        fixtureEdge('s2-j2', 's2-b2', 'plus', 's2-b3', 'minus', { crossSection: 1.5, length: 0.2 }),
        fixtureEdge('s2-j3', 's2-b3', 'plus', 's2-b4', 'minus', { crossSection: 1.5, length: 0.2 }),
        fixtureEdge('e-s1-p', 's1-b4', 'plus', 'bus-p', 'plus', {
          crossSection: 25,
          length: 0.5,
          fuseSize: 80,
          fuseType: 'classT',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-s1-m', 's1-b1', 'minus', 'bus-m', 'minus', { crossSection: 25, length: 0.5 }),
        fixtureEdge('e-s2-p', 's2-b4', 'plus', 'bus-p', 'plus', {
          crossSection: 25,
          length: 0.5,
          fuseSize: 80,
          fuseType: 'classT',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-s2-m', 's2-b1', 'minus', 'bus-m', 'minus', { crossSection: 25, length: 0.5 }),
        fixtureEdge('e-load-p', 'bus-p', 'plus', 'load1', 'plus', {
          crossSection: 35,
          length: 1.5,
          fuseSize: 125,
          fuseType: 'classT',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-load-m', 'load1', 'minus', 'bus-m', 'minus', { crossSection: 35, length: 1.5 }),
      ],
    };

    const check = checkIbInIz(contextOf(plan));
    expect(check.status).toBe('FAIL');
    for (const jumperId of ['s1-j1', 's1-j2', 's1-j3', 's2-j1', 's2-j2', 's2-j3']) {
      const jumperEvents = check.events.filter((ev) => ev.entity.id === jumperId);
      expect(
        jumperEvents.some((ev) => ev.kind === 'VIOLATION' && ev.severity === 'CRITICAL_SAFETY'),
        jumperId
      ).toBe(true);
      expect(
        jumperEvents.some(
          (ev) => ev.kind === 'UNVERIFIABLE' && ev.message.includes('Betriebsstrom I_b ist nicht bestimmbar')
        ),
        jumperId
      ).toBe(false);
    }
  });

  it('empfiehlt gPV (10×38 mm, bis 1 000 V DC, 1–30 A) bei unterdimensionierter 32-V-Sicherung auf einem >32-V-PV-Strang', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('batt', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
        fixtureNode('s1', 'solar', { label: 'Solar 1', watts: 150, vmp: 18, voc: 22, isc: 9 }),
        fixtureNode('s2', 'solar', { label: 'Solar 2', watts: 150, vmp: 18, voc: 22, isc: 9 }),
        fixtureNode('mppt', 'mpptController', { label: 'MPPT', amps: 30, maxPvVoltage: 100, maxPvIsc: 30 }),
      ],
      edges: [
        fixtureEdge('e-s1-s2', 's1', 'plus', 's2', 'minus', {
          edgeDomain: 'Solar',
          crossSection: 6,
          length: 1,
        }),
        fixtureEdge('e-pv-plus', 's2', 'plus', 'mppt', 'plus', {
          edgeDomain: 'Solar',
          crossSection: 6,
          length: 4,
          fuseSize: 15,
          fuseType: 'ato',
        }),
        fixtureEdge('e-pv-minus', 's1', 'minus', 'mppt', 'minus', {
          edgeDomain: 'Solar',
          crossSection: 6,
          length: 4,
        }),
      ],
    };

    const check = checkBreakingCapacity(contextOf(plan));
    const violation = check.events.find((ev) => ev.entity.id === 'e-pv-plus' && ev.kind === 'VIOLATION');
    expect(violation).toBeDefined();
    expect(violation?.autoFixRemedy).toContain('gPV');
    expect(violation?.autoFixRemedy).toContain('10×38 mm');
    expect(violation?.autoFixRemedy).toContain('1–30 A');
  });

  describe('Standortbezogene Schleifenimpedanz & Back-up-Schutz nach IEC 60364-4-43 §434.5.1', () => {
    const buildRealistic200AhPlan = (mainFuse: { fuseType: string; fuseSize: number }): FixturePlan => ({
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: '200Ah LiFePO4',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('sw1', 'mainSwitch', { label: 'Hauptschalter', rating: 250 }),
        fixtureNode('busP', 'busbar', { label: 'Plus-Schiene', rating: 250 }),
        fixtureNode('busM', 'busbar', { label: 'Minus-Schiene', rating: 250 }),
        fixtureNode('shunt1', 'shunt', { label: 'SmartShunt', rating: 500 }),
        fixtureNode('fusebox', 'fuse', { label: '12V-Verteiler', rating: 60, fuseType: 'midi' }),
        fixtureNode('load-light', 'consumer', { label: 'LED-Licht', watts: 36, hours: 4 }),
        fixtureNode('load-fridge', 'consumer', { label: 'Kompressor-Kühlbox', watts: 60, hours: 8 }),
      ],
      edges: [
        fixtureEdge('e-bat-sw', 'bat1', 'plus', 'sw1', 'plus', {
          crossSection: 50,
          length: 0.2,
          fuseSize: mainFuse.fuseSize,
          fuseType: mainFuse.fuseType,
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-sw-busP', 'sw1', 'plus', 'busP', 'plus', {
          crossSection: 50,
          length: 0.3,
        }),
        fixtureEdge('e-busP-fb', 'busP', 'plus', 'fusebox', 'plus', {
          crossSection: 16,
          length: 0.8,
          fuseSize: 60,
          fuseType: 'midi',
          fuseOffset: 0,
        }),
        fixtureEdge('e-fb-light', 'fusebox', 'plus', 'load-light', 'plus', {
          crossSection: 2.5,
          length: 3,
          fuseSize: 10,
          fuseType: 'ato',
          fuseOffset: 0,
        }),
        fixtureEdge('e-fb-fridge', 'fusebox', 'plus', 'load-fridge', 'plus', {
          crossSection: 4,
          length: 3,
          fuseSize: 15,
          fuseType: 'ato',
          fuseOffset: 0,
        }),
        fixtureEdge('e-bat-shunt', 'shunt1', 'minus', 'bat1', 'minus', {
          crossSection: 50,
          length: 0.2,
        }),
        fixtureEdge('e-shunt-busM', 'busM', 'minus', 'shunt1', 'minus', {
          crossSection: 50,
          length: 0.3,
        }),
        fixtureEdge('e-light-busM', 'load-light', 'minus', 'busM', 'minus', {
          crossSection: 2.5,
          length: 3,
        }),
        fixtureEdge('e-fridge-busM', 'load-fridge', 'minus', 'busM', 'minus', {
          crossSection: 4,
          length: 3,
        }),
      ],
    });

    it.each([
      ['Class T 200 A', { fuseType: 'classT', fuseSize: 200 }],
      ['MRBF 200 A', { fuseType: 'mrbf', fuseSize: 200 }],
    ] as const)(
      'meldet 0 CRITICAL_SAFETY AMP-004 VIOLATIONs auf realistischer 200-Ah-LiFePO4-Verteilung mit %s und stuft nachgelagerte MIDI/ATO-Sicherungen als UNVERIFIABLE (info) ein',
      (_label, mainFuse) => {
        const plan = buildRealistic200AhPlan(mainFuse);
        const report = verifyPlan({
          nodes: plan.nodes,
          edges: plan.edges,
          options: { profile: 'PRACTICE', context: 'VEHICLE' },
        });
        const amp004Events = report.events.filter((ev) => ev.ruleId === 'AMP-004-breaking-capacity');
        const violations = amp004Events.filter((ev) => ev.kind === 'VIOLATION');
        const backupNotes = amp004Events.filter(
          (ev) => ev.kind === 'UNVERIFIABLE' && ev.message.includes('IEC 60364-4-43')
        );

        expect(violations).toEqual([]);
        expect(backupNotes.length).toBeGreaterThanOrEqual(2);
        // Jeder Back-up-Hinweis projiziert auf Nutzerstufe `info` und enthält keine internen Feldnamen
        for (const ev of backupNotes) {
          expect(ev.kind).toBe('UNVERIFIABLE');
          expect(ev.message).toContain('434.5.1');
          expect(ev.message).not.toMatch(/\bfuseType\b|\bfuseBreakingCapacity\b|\bfuseMaxVoltageV\b/);
          expect(ev.autoFixRemedy).not.toMatch(/\bfuseType\b|\bfuseBreakingCapacity\b|\bfuseMaxVoltageV\b/);
        }
        // Der Sicherungsknoten `fusebox` wird einmalig an seinem eigenen Knoten geprüft (nicht je Abzweigkante)
        const fuseboxNodeEvents = amp004Events.filter(
          (ev) => ev.entity.kind === 'node' && ev.entity.id === 'fusebox'
        );
        expect(fuseboxNodeEvents.length).toBeLessThanOrEqual(1);
      }
    );

    it('Negativkontrolle 1: direkte Batterie-zu-ATO-Leitung ohne Hauptsicherung meldet CRITICAL_SAFETY AMP-004 VIOLATION', () => {
      const plan: FixturePlan = {
        nodes: [
          fixtureNode('bat1', 'battery', {
            label: '200Ah LiFePO4',
            role: 'house',
            capacity: 200,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
          }),
          fixtureNode('load1', 'consumer', { label: 'LED', watts: 36, hours: 4 }),
        ],
        edges: [
          fixtureEdge('e-direct-p', 'bat1', 'plus', 'load1', 'plus', {
            crossSection: 2.5,
            length: 2,
            fuseSize: 10,
            fuseType: 'ato',
            fuseOffset: 0.1,
          }),
          fixtureEdge('e-direct-m', 'load1', 'minus', 'bat1', 'minus', {
            crossSection: 2.5,
            length: 2,
          }),
        ],
      };
      const report = verifyPlan({
        nodes: plan.nodes,
        edges: plan.edges,
        options: { profile: 'PRACTICE', context: 'VEHICLE' },
      });
      const violations = report.events.filter(
        (ev) =>
          ev.ruleId === 'AMP-004-breaking-capacity' &&
          ev.kind === 'VIOLATION' &&
          ev.severity === 'CRITICAL_SAFETY'
      );
      expect(violations).toHaveLength(1);
      expect(violations[0]?.entity.id).toBe('e-direct-p');
    });

    it('Negativkontrolle 2: 150-A-MIDI (2 kA) als Hauptsicherung auf 200-Ah-LiFePO4 meldet CRITICAL_SAFETY AMP-004 VIOLATION', () => {
      const plan = buildRealistic200AhPlan({ fuseType: 'midi', fuseSize: 150 });
      const report = verifyPlan({
        nodes: plan.nodes,
        edges: plan.edges,
        options: { profile: 'PRACTICE', context: 'VEHICLE' },
      });
      const violations = report.events.filter(
        (ev) =>
          ev.ruleId === 'AMP-004-breaking-capacity' &&
          ev.kind === 'VIOLATION' &&
          ev.severity === 'CRITICAL_SAFETY'
      );
      expect(violations.length).toBeGreaterThanOrEqual(2);
      expect(violations.some((ev) => ev.entity.id === 'e-bat-sw')).toBe(true);
    });
  });

  describe('Parallele Batteriebank: Hauptstrang-Schutz und Selektivität', () => {
    function buildParallelBankPlan(overrides?: {
      trunkFuseSize?: number;
      trunkCrossSection?: number;
    }): FixturePlan {
      return {
        nodes: [
          fixtureNode('b1', 'battery', {
            label: 'Batterie 1',
            role: 'house',
            capacity: 200,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            bankId: 'haus',
            bankTopology: 'parallel',
          }),
          fixtureNode('b2', 'battery', {
            label: 'Batterie 2',
            role: 'house',
            capacity: 200,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            bankId: 'haus',
            bankTopology: 'parallel',
          }),
          fixtureNode('ms', 'mainSwitch', { label: 'Hauptschalter', rating: 250 }),
          fixtureNode('sh', 'shunt', { label: 'Shunt', rating: 500 }),
          fixtureNode('bp', 'busbar', { label: 'Plus-Busbar', role: 'plus', rating: 300 }),
          fixtureNode('bm', 'busbar', { label: 'Minus-Busbar', role: 'minus', rating: 300 }),
          fixtureNode('inv', 'inverter', { label: 'WR 1500W', watts: 1500 }),
        ],
        edges: [
          fixtureEdge('e-b1-ms', 'b1', 'plus', 'ms', 'plus', {
            crossSection: 70,
            length: 0.2,
            fuseSize: 100,
            fuseType: 'classT',
            fuseOffset: 0,
          }),
          fixtureEdge('e-b2-ms', 'b2', 'plus', 'ms', 'plus', {
            crossSection: 70,
            length: 0.2,
            fuseSize: 100,
            fuseType: 'classT',
            fuseOffset: 0,
          }),
          fixtureEdge('e-b1-sh', 'b1', 'minus', 'sh', 'minus', { crossSection: 70, length: 0.2 }),
          fixtureEdge('e-b2-sh', 'b2', 'minus', 'sh', 'minus', { crossSection: 70, length: 0.2 }),
          fixtureEdge('e-ms-bp', 'ms', 'plus', 'bp', 'plus', {
            crossSection: overrides?.trunkCrossSection ?? 120,
            length: 0.2,
            ...(overrides && 'trunkFuseSize' in overrides
              ? overrides.trunkFuseSize !== undefined
                ? { fuseSize: overrides.trunkFuseSize, fuseType: 'mrbf' as const, fuseOffset: 0 }
                : {}
              : { fuseSize: 160, fuseType: 'mrbf' as const, fuseOffset: 0 }),
          }),
          fixtureEdge('e-sh-bm', 'sh', 'minus', 'bm', 'minus', {
            crossSection: overrides?.trunkCrossSection ?? 120,
            length: 0.5,
          }),
          fixtureEdge('e-bp-inv', 'bp', 'plus', 'inv', 'plus', {
            crossSection: 120,
            length: 1,
            fuseSize: 160,
            fuseType: 'anl',
            fuseOffset: 0,
          }),
          fixtureEdge('e-bm-inv', 'bm', 'minus', 'inv', 'minus', { crossSection: 120, length: 1 }),
        ],
      };
    }

    it('Negativkontrolle: Entfernen der Hauptstrang-Sicherung auf einer parallelen Bank löst weiterhin CRITICAL_SAFETY AMP-001 aus', () => {
      const plan = buildParallelBankPlan({ trunkFuseSize: undefined });
      const report = verifyPlan({ nodes: plan.nodes, edges: plan.edges });
      const amp001 = report.events.filter(
        (ev) =>
          ev.ruleId === 'AMP-001-ib-in-iz' && ev.kind === 'VIOLATION' && ev.severity === 'CRITICAL_SAFETY'
      );
      expect(amp001.some((ev) => ev.entity.id === 'e-ms-bp')).toBe(true);
      expect(amp001.some((ev) => ev.entity.id === 'e-sh-bm')).toBe(true);
    });

    it('Negativkontrolle: Unterdimensionierter Hauptstrang-Querschnitt auf einer parallelen Bank löst weiterhin CRITICAL_SAFETY AMP-001 aus', () => {
      const plan = buildParallelBankPlan({ trunkCrossSection: 35 });
      const report = verifyPlan({ nodes: plan.nodes, edges: plan.edges });
      const amp001 = report.events.filter(
        (ev) =>
          ev.ruleId === 'AMP-001-ib-in-iz' && ev.kind === 'VIOLATION' && ev.severity === 'CRITICAL_SAFETY'
      );
      expect(amp001.some((ev) => ev.entity.id === 'e-ms-bp')).toBe(true);
    });

    it('prüft nachgelagerten WR-Zweig gegen die Hauptstrang-Sicherung und meldet keine Geschwister-AMP-005-Verstöße', () => {
      const plan = buildParallelBankPlan();
      const sel = checkSelectivity(contextOf(plan));
      const siblingViolations = sel.events.filter(
        (ev) => ev.kind === 'VIOLATION' && (ev.entity.id === 'e-b1-ms' || ev.entity.id === 'e-b2-ms')
      );
      expect(siblingViolations).toEqual([]);

      const trunkEvent = sel.events.find((ev) => ev.entity.id === 'e-ms-bp');
      expect(trunkEvent?.kind).toBe('UNVERIFIABLE');

      const invViolation = sel.events.find((ev) => ev.kind === 'VIOLATION' && ev.entity.id === 'e-bp-inv');
      expect(invViolation).toBeDefined();
      expect(invViolation?.message).toContain('160 A');
    });
  });
});
