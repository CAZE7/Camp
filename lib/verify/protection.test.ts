import { describe, expect, it } from 'vitest';

import { verificationOptions, type PassContext } from './context';
import { buildConductionGraph } from './graph';
import {
  CHASSIS_BOND_MIN_MM2,
  MAX_RCD_RESIDUAL_CURRENT_A,
  analyseAcProtectionChains,
  checkAcBackfeed,
  checkChassisBond,
  checkIslandFaultLoop,
  checkLoopImpedance,
  checkPenForbidden,
  checkRcdCoverage,
  checkRcdPosition,
  checkRcdSelectivity,
  checkRcdType,
  checkTwoPoleSwitching,
  prospectiveIkOf,
  runPass5,
} from './protection';
import { verifyPlan } from './pipeline';
import {
  fixtureEdge,
  fixtureNode,
  healthyDcPlan,
  islandPlan,
  shorePlan,
  withEdge,
  withoutEdge,
  type FixturePlan,
} from './planFixtures';
import type { CheckResult, ProtectionDevice } from './types';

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

/** Insel-Plan mit deklariertem N-PE-Bezug und/oder integriertem FI. */
function islandWith(data: Record<string, unknown>): FixturePlan {
  return {
    nodes: islandPlan().nodes.map((node) =>
      node.id === 'inv1'
        ? fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1000, ...data })
        : node
    ),
    edges: islandPlan().edges,
  };
}

/** Landstrom-Plan mit veränderter Einspeisung und/oder Leitung. */
function shoreWith(node: Record<string, unknown>, edge: Record<string, unknown> = {}): FixturePlan {
  return {
    nodes: shorePlan().nodes.map((entry) =>
      entry.id === 'shore1' ? fixtureNode('shore1', 'shorePower', { label: 'Landstrom', ...node }) : entry
    ),
    edges: shorePlan().edges.map((entry) => ({ ...entry, data: { ...entry.data, ...edge } })),
  };
}

/**
 * Landstrom-Plan GANZ OHNE Fehlerstrom-Schutzeinrichtung: weder das
 * Quellenflag `hasRcd` noch ein FI-Organ auf der Leitung.
 */
function shoreWithoutAnyRcd(): FixturePlan {
  return {
    nodes: shorePlan().nodes.map((entry) =>
      entry.id === 'shore1'
        ? fixtureNode('shore1', 'shorePower', { label: 'Landstrom', rating: 16, systemForm: 'TN-S' })
        : entry
    ),
    edges: shorePlan().edges.map((entry) => ({ ...entry, data: { crossSection: 4, length: 3 } })),
  };
}

/**
 * Ergänzt ein FI-Organ auf einer AC-Leitung (Modelltest).
 *
 * Der Konduktionsgraph erzeugt FI/LS-Organe heute nur mit 30 mA Typ A aus dem
 * `acProtection`-Deskriptor. Andere Datenblattwerte (gröberer IΔn, Typ AC)
 * müssen die Regeln trotzdem bewerten — dieser Helfer stellt genau diese
 * Datenlage her, ohne einen zweiten Planer-Bauteiltyp zu erfinden.
 */
function addRcd(
  context: PassContext,
  edgeId: string,
  ratedResidualCurrentA: number,
  residualType: 'A' | 'AC' | 'B' | null = 'A',
  selective = false
): void {
  const cable = context.graph.cableById.get(edgeId);
  if (!cable) throw new Error(`Kabel ${edgeId} fehlt`);
  const device: ProtectionDevice = {
    type: 'rcd',
    ratedResidualCurrentA,
    residualType,
    poles: 2,
    selective,
  };
  Object.assign(cable, {
    protections: [
      ...cable.protections,
      { device, host: 'edge-data', hostId: edgeId, positionFromSourceM: null, assumedAtSource: true },
    ],
  });
}

describe('lib/verify/protection — Pass 5 auf dem gesunden 12-V-Plan', () => {
  it('führt alle elf Regeln und lässt nur GND-001 mit einer Entität laufen', () => {
    const checks = runPass5(contextOf(healthyDcPlan()));
    expect(checks.map((check) => check.ruleId)).toEqual([
      'GND-001-chassis-bond-cross-section',
      'RCD-001-rcd-deviation',
      'RCD-002-rcd-type',
      'RCD-003-rcd-position',
      'RCD-004-two-pole-switching',
      'RCD-005-loop-impedance',
      'RCD-006-rcd-selectivity',
      'NET-001-pen-forbidden',
      'NET-002-island-fault-loop',
      'NET-003-ac-model-scope',
      'NET-004-ac-backfeed',
    ]);
    for (const check of checks) {
      expect(check.status, check.ruleId).toBe('PASS');
      expect(check.events, check.ruleId).toEqual([]);
    }
    expect(byRule(checks, 'GND-001-chassis-bond-cross-section').evaluatedEntities).toBe(1);
    expect(byRule(checks, 'GND-001-chassis-bond-cross-section').status).toBe('PASS');
    // Ein reiner 12-V-Plan hat keinen 230-V-Stromkreis: die AC-Regeln sind
    // »nicht anwendbar« (n = 0), nicht »bestanden«.
    for (const ruleId of ['RCD-001-rcd-deviation', 'RCD-004-two-pole-switching', 'RCD-005-loop-impedance']) {
      expect(byRule(checks, ruleId).evaluatedEntities, ruleId).toBe(0);
    }
  });

  it('prüft die dokumentierten Grenzwerte', () => {
    expect(CHASSIS_BOND_MIN_MM2).toBe(16);
    expect(MAX_RCD_RESIDUAL_CURRENT_A).toBe(0.03);
  });
});

describe('lib/verify/protection — GND-001 (Masseanbindung)', () => {
  it('meldet FAIL bei 6 mm² und UNPROVABLE ohne Querschnitt', () => {
    const thin = checkChassisBond(contextOf(withEdge(healthyDcPlan(), 'e-bond', { crossSection: 6 })));
    expect(thin.status).toBe('FAIL');
    expect(thin.events[0]?.calculatedValue).toBe(6);
    expect(thin.events[0]?.allowedLimit).toBe(16);
    // Die 16 mm² sind Planungsvorgabe des Camp-Modells (Profil CAMP_MODEL),
    // keine Normklausel ⇒ CODE_VIOLATION, nicht CRITICAL_SAFETY.
    expect(thin.events[0]?.severity).toBe('CODE_VIOLATION');

    const unknown = checkChassisBond(
      contextOf(withEdge(healthyDcPlan(), 'e-bond', { crossSection: undefined }))
    );
    expect(unknown.status).toBe('UNPROVABLE');
    expect(unknown.events[0]?.kind).toBe('UNVERIFIABLE');
  });

  it('meldet keinen Befund, wenn gar keine Masseanbindung geplant ist (nicht anwendbar)', () => {
    const check = checkChassisBond(contextOf(withoutEdge(healthyDcPlan(), 'e-bond')));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(0);
  });

  it('meldet FAIL bei 230-V-Fahrzeugplan mit platziertem, aber unangeschlossenem Massepunkt', () => {
    const floatingShorePlan: FixturePlan = {
      nodes: [...shorePlan().nodes, fixtureNode('gnd1', 'ground', { label: 'Massepunkt' })],
      edges: [...shorePlan().edges],
    };
    const floatingShore = checkChassisBond(contextOf(floatingShorePlan));
    expect(floatingShore.status).toBe('FAIL');
    expect(floatingShore.evaluatedEntities).toBe(1);
    expect(floatingShore.events[0]?.severity).toBe('CODE_VIOLATION');
    expect(floatingShore.events[0]?.message).toContain('ohne angeschlossene Masseleitung');

    const floatingInverterPlan: FixturePlan = {
      nodes: [...islandPlan().nodes, fixtureNode('gnd1', 'ground', { label: 'Massepunkt' })],
      edges: [...islandPlan().edges],
    };
    const floatingInverter = checkChassisBond(contextOf(floatingInverterPlan));
    expect(floatingInverter.status).toBe('FAIL');
    expect(floatingInverter.events[0]?.severity).toBe('CODE_VIOLATION');
  });

  it('meldet FAIL bei 230-V-Plänen ohne Massepunkt in VEHICLE- und MARINE-Kontexten', () => {
    for (const ctx of ['VEHICLE', 'MARINE'] as const) {
      for (const fixture of [shorePlan(), islandPlan()]) {
        const passContext: PassContext = {
          nodes: fixture.nodes,
          edges: fixture.edges,
          graph: buildConductionGraph(fixture.nodes, fixture.edges, { context: ctx }),
          options: verificationOptions({ context: ctx }),
        };
        const check = checkChassisBond(passContext);
        expect(check.status, ctx).toBe('FAIL');
        expect(check.evaluatedEntities, ctx).toBe(1);
        expect(check.events).toHaveLength(1);
        const event = check.events[0];
        expect(event?.severity).toBe('CODE_VIOLATION');
        expect(event?.entity).toEqual({ kind: 'system', id: 'chassis-bond' });
        expect(event?.calculatedValue).toBe(0);
        expect(event?.allowedLimit).toBe(CHASSIS_BOND_MIN_MM2);
        expect(event?.unit).toBe('mm²');
        expect(event?.message).toContain('ohne Massepunkt');
        expect(event?.message).toContain('kein Massepunkt');
        expect(event?.autoFixRemedy).toContain('Massepunkt');
        expect(event?.autoFixRemedy).toContain('16 mm²');
      }
    }
  });

  it('verbessert das Ergebnis nicht, wenn ein unangeschlossener Massepunkt aus einem 230-V-Plan entfernt wird', () => {
    const withUnconnectedGround: FixturePlan = {
      nodes: [...shorePlan().nodes, fixtureNode('gnd1', 'ground', { label: 'Massepunkt' })],
      edges: [...shorePlan().edges],
    };
    const before = checkChassisBond(contextOf(withUnconnectedGround));
    const after = checkChassisBond(contextOf(shorePlan()));
    expect(before.status).toBe('FAIL');
    expect(after.status).toBe('FAIL');
    expect(before.events[0]?.message).toContain('ohne angeschlossene Masseleitung');
    expect(after.events[0]?.message).toContain('ohne Massepunkt');
  });

  it('lässt reine DC-Pläne ohne Massepunkt und stationäre 230-V-Pläne unbeanstandet', () => {
    const dcWithoutGround: FixturePlan = {
      nodes: healthyDcPlan().nodes.filter((node) => node.type !== 'ground'),
      edges: withoutEdge(healthyDcPlan(), 'e-bond').edges,
    };
    const dcCheck = checkChassisBond(contextOf(dcWithoutGround));
    expect(dcCheck.status).toBe('PASS');
    expect(dcCheck.evaluatedEntities).toBe(0);

    const stationaryNoGround: PassContext = {
      nodes: shorePlan().nodes,
      edges: shorePlan().edges,
      graph: buildConductionGraph(shorePlan().nodes, shorePlan().edges, { context: 'STATIONARY' }),
      options: verificationOptions({ context: 'STATIONARY' }),
    };
    const checkNoGround = checkChassisBond(stationaryNoGround);
    expect(checkNoGround.status).toBe('PASS');
    expect(checkNoGround.evaluatedEntities).toBe(0);

    const floatingStationary: FixturePlan = {
      nodes: [...shorePlan().nodes, fixtureNode('gnd1', 'ground', { label: 'Massepunkt' })],
      edges: [...shorePlan().edges],
    };
    const stationaryContext: PassContext = {
      nodes: floatingStationary.nodes,
      edges: floatingStationary.edges,
      graph: buildConductionGraph(floatingStationary.nodes, floatingStationary.edges, {
        context: 'STATIONARY',
      }),
      options: verificationOptions({ context: 'STATIONARY' }),
    };
    const check = checkChassisBond(stationaryContext);
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(0);
  });
});

describe('lib/verify/protection — RCD-001 (Fehlerstromschutz je 230-V-Stromkreis)', () => {
  it('besteht mit FI am Einspeisepunkt und mit FI auf der Leitung', () => {
    expect(checkRcdCoverage(contextOf(shorePlan())).status).toBe('PASS');
    // Auch der FI/LS AUF der Leitung deckt den Stromkreis: das Quellenflag
    // `hasRcd` ist nicht der einzige Nachweisweg.
    expect(checkRcdCoverage(contextOf(shoreWith({ hasRcd: false }))).status).toBe('PASS');
  });

  it('meldet jeden ungeschützten 230-V-Stromkreis als FAIL', () => {
    const withoutRcd = checkRcdCoverage(contextOf(shoreWithoutAnyRcd()));
    expect(withoutRcd.status).toBe('FAIL');
    expect(withoutRcd.evaluatedEntities).toBe(1);
    expect(withoutRcd.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(withoutRcd.events[0]?.message).toContain('kein FI ≤ 30 mA');
    expect(withoutRcd.events[0]?.counterexample?.length).toBeGreaterThan(0);
  });

  it('meldet auf der Insel zwei ungeschützte Stromkreise, mit FI keinen', () => {
    const without = checkRcdCoverage(contextOf(islandPlan()));
    expect(without.status).toBe('FAIL');
    expect(without.evaluatedEntities).toBe(2);

    const withRcd = checkRcdCoverage(contextOf(islandWith({ hasRcd: true, neutralEarthBond: 'dynamic' })));
    expect(withRcd.status).toBe('PASS');
    expect(withRcd.evaluatedEntities).toBe(2);
  });

  it('meldet sowohl ungeschützten Abzweig (node:loadA) als auch 100-mA-FI auf separatem Abzweig (edge:e-bad-rcd)', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom',
          rating: 16,
          hasRcd: false,
          systemForm: 'TN-S',
        }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('loadA', 'consumer230v', { label: 'Steckdose A', watts: 500, hours: 1 }),
        fixtureNode('loadB', 'consumer230v', { label: 'Steckdose B', watts: 500, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-main', 'shore1', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-a', 'bus1', 'plus', 'loadA', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 3,
        }),
        fixtureEdge('e-bad-rcd', 'bus1', 'plus', 'loadB', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 3,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
        }),
      ],
    };
    const context = contextOf(plan);
    addRcd(context, 'e-bad-rcd', 0.1, 'A');
    const check = checkRcdCoverage(context);
    expect(check.status).toBe('FAIL');
    expect(check.events.some((event) => event.entity.kind === 'node' && event.entity.id === 'loadA')).toBe(
      true
    );
    expect(
      check.events.some(
        (event) =>
          event.entity.kind === 'edge' &&
          event.entity.id === 'e-bad-rcd' &&
          event.calculatedValue === 100 &&
          event.unit === 'mA'
      )
    ).toBe(true);
  });

  it('widerlegt einen Verbraucher mit einem 30-mA-Pfad und einem 100-mA-Parallelpfad', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom 1',
          rating: 16,
          hasRcd: true,
          systemForm: 'TN-S',
        }),
        fixtureNode('shore2', 'shorePower', {
          label: 'Landstrom 2',
          rating: 16,
          hasRcd: false,
          systemForm: 'TN-S',
        }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 500, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-30', 'shore1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-100', 'shore2', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    const context = contextOf(plan);
    addRcd(context, 'e-100', 0.1, 'A');
    const check = checkRcdCoverage(context);
    expect(check.status).toBe('FAIL');
    const nodeEvent = check.events.find(
      (event) => event.entity.kind === 'node' && event.entity.id === 'load1'
    );
    expect(nodeEvent).toBeDefined();
    expect(nodeEvent?.calculatedValue).toBe(100);
    expect(nodeEvent?.allowedLimit).toBe(30);
    expect(nodeEvent?.unit).toBe('mA');
  });
});

describe('lib/verify/protection — RCD-002 (FI-Typ)', () => {
  it('lässt den Plan ohne integrierten FI in Ruhe', () => {
    expect(checkRcdType(contextOf(islandPlan())).evaluatedEntities).toBe(0);
    expect(checkRcdType(contextOf(islandPlan())).status).toBe('PASS');
  });

  it('fordert beim integrierten Wechselrichter-FI den Typnachweis (UNPROVABLE, nicht PASS)', () => {
    const check = checkRcdType(contextOf(islandWith({ hasRcd: true, neutralEarthBond: 'dynamic' })));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.evaluatedEntities).toBe(1);
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(check.events[0]?.message).toContain('glatte Gleichfehlerströme');
  });

  it('nimmt einen eingetragenen FI Typ B als belegt (kein UNPROVABLE)', () => {
    const plan = withEdge(islandPlan(), 'e-inv-load-a', {
      acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, residualType: 'B' },
    });
    const check = checkRcdType(contextOf(plan));
    expect(check.status).toBe('PASS');
    expect(check.events).toHaveLength(0);
    expect(check.evaluatedEntities).toBe(1);
  });

  it('erkennt den integrierten FI Typ B als belegt', () => {
    const check = checkRcdType(
      contextOf(islandWith({ hasRcd: true, neutralEarthBond: 'dynamic', rcdType: 'B' }))
    );
    expect(check.status).toBe('PASS');
    expect(check.events).toHaveLength(0);
  });

  it('akzeptiert Typ A mit Herstellernachweis (keine glatten Gleichfehlerströme)', () => {
    const check = checkRcdType(
      contextOf(
        islandWith({
          hasRcd: true,
          neutralEarthBond: 'dynamic',
          rcdType: 'A',
          rcdProofNoSmoothDc: true,
        })
      )
    );
    expect(check.status).toBe('PASS');
    expect(check.events).toHaveLength(0);
  });

  it('verlangt für Typ A ohne Nachweis weiterhin den Beleg', () => {
    const check = checkRcdType(
      contextOf(islandWith({ hasRcd: true, neutralEarthBond: 'dynamic', rcdType: 'A' }))
    );
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.message).toContain('ohne Herstellernachweis');
  });

  it('ein Nachweis ohne Typangabe belegt den integrierten FI nicht', () => {
    const check = checkRcdType(
      contextOf(islandWith({ hasRcd: true, neutralEarthBond: 'dynamic', rcdProofNoSmoothDc: true }))
    );
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.message).toContain('ohne Typangabe');
  });

  it('meldet Typ AC am integrierten FI als kritisch', () => {
    const check = checkRcdType(
      contextOf(islandWith({ hasRcd: true, neutralEarthBond: 'dynamic', rcdType: 'AC' }))
    );
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.severity).toBe('CRITICAL_SAFETY');
  });

  it('meldet UNVERIFIABLE, wenn eine Wechselrichter-Insel nur über einen FI/LS ohne residualType geschützt ist', () => {
    const plan = withEdge(islandPlan(), 'e-inv-load-a', {
      acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
    });
    const check = checkRcdType(contextOf(plan));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.evaluatedEntities).toBe(1);
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(check.events[0]?.message).toContain('Typ nicht angegeben');
  });
});

describe('lib/verify/protection — RCD-003 (kein Abzweig vor dem FI)', () => {
  it('zählt die geschützten Stromkreise, wenn der FI vorhanden ist', () => {
    const check = checkRcdPosition(contextOf(shorePlan()));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBeGreaterThan(0);
  });

  it('ist ohne jeden FI nicht anwendbar — der Grundbefund kommt aus RCD-001', () => {
    const check = checkRcdPosition(contextOf(shoreWithoutAnyRcd()));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(0);
  });
});

describe('lib/verify/protection — RCD-004 (zweipolige Abschaltung)', () => {
  it('bestätigt den zweipoligen FI/LS der Landstromleitung', () => {
    const check = checkTwoPoleSwitching(contextOf(shorePlan()));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(2); // LS und FI des RCBO
  });

  it('meldet UNPROVABLE, wenn die Polzahl nicht deklariert ist', () => {
    const check = checkTwoPoleSwitching(
      contextOf(shoreWith({}, { acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 } }))
    );
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(check.events[0]?.message).toContain('Polzahl');
  });

  it('bestätigt einen deklarierten zweipoligen LS (L+N)', () => {
    const plan = shoreWith(
      {},
      {
        acProtection: {
          kind: 'mcb',
          characteristic: 'B',
          breakingCapacityKA: 6,
          poles: 2,
        },
      }
    );
    const check = checkTwoPoleSwitching(contextOf(plan));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(1);
  });

  it('meldet einen einpoligen LS als Verstoß', () => {
    const plan = shoreWith(
      {},
      {
        acProtection: {
          kind: 'mcb',
          characteristic: 'B',
          breakingCapacityKA: 6,
          poles: 1,
        },
      }
    );
    const check = checkTwoPoleSwitching(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.calculatedValue).toBe(1);
    expect(check.events[0]?.allowedLimit).toBe(2);
  });

  it('meldet UNPROVABLE, wenn die Einspeiseleitung gar kein Schutzorgan führt', () => {
    const check = checkTwoPoleSwitching(
      contextOf(shoreWith({}, { fuseSize: undefined, acProtection: undefined }))
    );
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.message).toContain('kein Schutzorgan an der Einspeiseleitung');
  });
});

describe('lib/verify/protection — RCD-005 (Abschaltbedingung)', () => {
  it('ist auf der Insel nicht entscheidbar (strombegrenzter Wechselrichter-Ausgang)', () => {
    const check = checkLoopImpedance(contextOf(islandPlan()));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.evaluatedEntities).toBe(2);
    expect(check.events.every((event) => event.message.includes('inverter-limited'))).toBe(true);
  });

  it('widerlegt eine zu lange dünne Leitung ohne FI', () => {
    const plan = shoreWith(
      { hasRcd: false, prospectiveIkA: 2000 },
      {
        crossSection: 1.5,
        length: 200,
        acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
      }
    );
    const check = checkLoopImpedance(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(check.events[0]?.message).toContain('Schleifenimpedanz');
  });

  it('meldet UNPROVABLE, wenn kein Schutzorgan deklariert ist', () => {
    const check = checkLoopImpedance(
      contextOf(shoreWith({}, { fuseSize: undefined, acProtection: undefined }))
    );
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.message).toContain('nicht prüfbar');
  });

  it('lässt eine ungeschützte 80-m-1,5-mm²-Leitung auch dann durchfallen, wenn eine zweite Einspeisung hasRcd: true hat, und meldet Ω', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore-unprotected', 'shorePower', {
          label: 'Landstrom ungeschützt',
          rating: 16,
          hasRcd: false,
          systemForm: 'TN-S',
        }),
        fixtureNode('shore-rcd', 'shorePower', {
          label: 'Landstrom mit FI',
          rating: 16,
          hasRcd: true,
          systemForm: 'TN-S',
        }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose 1', watts: 1000, hours: 1 }),
        fixtureNode('load2', 'consumer230v', { label: 'Steckdose 2', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-long', 'shore-unprotected', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 80,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
        fixtureEdge('e-short', 'shore-rcd', 'plus', 'load2', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 3,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
      ],
    };
    const check = checkLoopImpedance(contextOf(plan));
    expect(check.status).toBe('FAIL');
    const failEvent = check.events.find((event) => event.entity.id === 'e-long');
    expect(failEvent).toBeDefined();
    expect(failEvent?.severity).toBe('CRITICAL_SAFETY');
    expect(failEvent?.unit).toBe('Ω');
    expect(failEvent?.calculatedValue).toBeGreaterThan(failEvent?.allowedLimit ?? 0);
  });

  it('summiert vorgelagerten AC-Zuleitungswiderstand in Zs bei mehrstufiger Verteilung', () => {
    // 50 m × 1,5 mm² Zuleitung ≈ 1,167 Ω + 10 m × 2,5 mm² Abzweig ≈ 0,14 Ω + 0,8 Ω Netz ≈ 2,107 Ω > 1,917 Ω (B16)
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom',
          rating: 16,
          hasRcd: false,
          systemForm: 'TN-S',
        }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-feeder', 'shore1', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 50,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
        fixtureEdge('e-branch', 'bus1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 10,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
      ],
    };
    const check = checkLoopImpedance(contextOf(plan));
    expect(check.status).toBe('FAIL');
    const branchEvent = check.events.find((event) => event.entity.id === 'e-branch');
    expect(branchEvent).toBeDefined();
    expect(branchEvent?.unit).toBe('Ω');
    expect(branchEvent?.calculatedValue).toBeGreaterThan(2.0);
    expect(branchEvent?.allowedLimit).toBeCloseTo((2 / 3) * (230 / 80), 4);
  });

  it('meldet eine DC-Sicherung auf einer AC-Leitung als CRITICAL_SAFETY statt sie zu überspringen', () => {
    const context = contextOf(shoreWithoutAnyRcd());
    const cable = context.graph.cableById.get('e-shore-load');
    if (!cable) throw new Error('Kabel e-shore-load fehlt');
    Object.assign(cable, {
      protections: [
        {
          device: { type: 'fuse', productClass: 'iso8820-blade', variant: 'ato', ratedCurrentA: 15 },
          host: 'edge-data',
          hostId: 'e-shore-load',
          positionFromSourceM: null,
          assumedAtSource: true,
        },
      ],
    });
    const check = checkLoopImpedance(context);
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(check.events[0]?.message).toContain('DC-Sicherung');
  });

  it('prospectiveIkOf liest nur prospectiveIkA und fällt nicht auf acCurrentA zurück', () => {
    expect(prospectiveIkOf({ acCurrentA: 16 })).toBeUndefined();
    expect(prospectiveIkOf({ prospectiveIkA: 1500 })).toBe(1500);
    expect(prospectiveIkOf({ prospectiveIkA: 1500, acCurrentA: 16 })).toBe(1500);
    expect(prospectiveIkOf({ prospectiveIkA: 0, acCurrentA: 16 })).toBeUndefined();
    expect(prospectiveIkOf(undefined)).toBeUndefined();
  });

  it('meldet UNVERIFIABLE mit breaking-capacity-reach-Hinweis für 1-kA-C16-FI/LS ohne angegebenen prospectiveIkA', () => {
    const plan = shoreWith(
      { rating: 16, hasRcd: false },
      {
        crossSection: 2.5,
        length: 1.5,
        fuseSize: 16,
        acProtection: { kind: 'rcbo', characteristic: 'C', breakingCapacityKA: 1, poles: 2 },
      }
    );
    const check = checkLoopImpedance(contextOf(plan));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]?.ruleId).toBe('RCD-005-loop-impedance');
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(check.events[0]?.autoFixRemedy).toContain('Messwert');
    expect(check.events[0]?.message).toContain('Reichweitengrenze');
  });

  it('meldet CRITICAL_SAFETY für schwache 150-A-Landstrom-Einspeisung an 2,0 m / 2,5 mm² mit C16-LS', () => {
    const plan = shoreWith(
      { rating: 16, hasRcd: false, prospectiveIkA: 150 },
      {
        crossSection: 2.5,
        length: 2.0,
        fuseSize: 16,
        acProtection: { kind: 'mcb', characteristic: 'C', breakingCapacityKA: 6, poles: 2 },
      }
    );
    const check = checkLoopImpedance(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]?.ruleId).toBe('RCD-005-loop-impedance');
    expect(check.events[0]?.kind).toBe('VIOLATION');
    expect(check.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(check.events[0]?.calculatedValue).toBeCloseTo(230 / 150 + 0.028, 4);
    expect(check.events[0]?.allowedLimit).toBeCloseTo((2 / 3) * (230 / 160), 4);
    expect(check.events[0]?.unit).toBe('Ω');
  });

  it('meldet UNVERIFIABLE bei fehlendem AC-Schutzorgan-Datenblatt (descriptorAssumed) trotz ok-with-assumption', () => {
    const plan = shoreWith(
      { rating: 16, hasRcd: true },
      {
        crossSection: 2.5,
        length: 2.0,
        fuseSize: 16,
        acProtection: undefined,
      }
    );
    const check = checkLoopImpedance(contextOf(plan));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]?.ruleId).toBe('RCD-005-loop-impedance');
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(check.events[0]?.message).toContain('Annahme mangels Datenblatt');
    expect(check.events[0]?.autoFixRemedy).toContain('Schutzorgan-Datenblatt');
  });

  it('behält bei zwei AC-Versorgungspfaden den Pfad mit breaking-capacity-reach statt ihn hinter einem sauberen Pfad zu verbergen', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore-declared', 'shorePower', {
          label: 'Landstrom gemessen',
          rating: 16,
          hasRcd: true,
          systemForm: 'TN-S',
          prospectiveIkA: 500,
        }),
        fixtureNode('shore-unknown-ik', 'shorePower', {
          label: 'Landstrom ungemessen',
          rating: 16,
          hasRcd: true,
          systemForm: 'TN-S',
        }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-declared-bus', 'shore-declared', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'C', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-unknown-bus', 'shore-unknown-ik', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'C', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-bus-load', 'bus1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1.5,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'C', breakingCapacityKA: 1, poles: 2 },
        }),
      ],
    };
    const check = checkLoopImpedance(contextOf(plan));
    expect(check.status).toBe('UNPROVABLE');
    const branchEvent = check.events.find((event) => event.entity.id === 'e-bus-load');
    expect(branchEvent).toBeDefined();
    expect(branchEvent?.kind).toBe('UNVERIFIABLE');
    expect(branchEvent?.autoFixRemedy).toContain('Messwert');
    expect(branchEvent?.message).toContain('Reichweitengrenze');
  });

  it('meldet UNVERIFIABLE statt PASS auf e-ats-load, wenn die vorgelagerte Zuleitung Länge oder Querschnitt weglässt oder 0 setzt', () => {
    const buildAtsPlan = (feederOverrides: Record<string, unknown>): FixturePlan => ({
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom',
          rating: 16,
          hasRcd: false,
          systemForm: 'TN-S',
        }),
        fixtureNode('ats1', 'transferSwitch', {
          label: 'Netzvorrangschaltung',
          transferSwitchAmps: 16,
          interlocked: true,
        }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 10,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'C', breakingCapacityKA: 6, poles: 2 },
          ...feederOverrides,
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 5,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'C', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    });

    // Referenz mit vollständiger 10-m-/2,5-mm²-Zuleitung: 0,8 + 0,14 + 0,07 = 1,01 Ω > 0,958 Ω (C16) → FAIL
    const completeCheck = checkLoopImpedance(contextOf(buildAtsPlan({})));
    expect(completeCheck.status).toBe('FAIL');
    const completeDownstream = completeCheck.events.find((event) => event.entity.id === 'e-ats-load');
    expect(completeDownstream?.severity).toBe('CRITICAL_SAFETY');

    for (const feederGap of [
      { length: undefined },
      { length: 0 },
      { crossSection: undefined },
      { crossSection: 0 },
    ]) {
      const check = checkLoopImpedance(contextOf(buildAtsPlan(feederGap)));
      expect(check.status).toBe('UNPROVABLE');
      const downstreamEvent = check.events.find((event) => event.entity.id === 'e-ats-load');
      expect(downstreamEvent).toBeDefined();
      expect(downstreamEvent?.ruleId).toBe('RCD-005-loop-impedance');
      expect(downstreamEvent?.kind).toBe('UNVERIFIABLE');
      expect(downstreamEvent?.message).toContain('not-modeled');
      expect(downstreamEvent?.message).toContain('e-shore-ats');
      expect(downstreamEvent?.autoFixRemedy).toContain('vorgelagerter AC-Zuleitungen');
    }
  });

  it('meldet UNVERIFIABLE hinter busbar auch bei FI-gedecktem Abzweig (hasRcd / rcbo) sowie bei unvollständigem Parallelpfad', () => {
    const rcdBusPlan = (
      feederOverrides: Record<string, unknown>,
      downstreamKind: 'mcb' | 'rcbo'
    ): FixturePlan => ({
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom mit FI',
          rating: 16,
          hasRcd: true,
          systemForm: 'TN-S',
        }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-shore-bus', 'shore1', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 10,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'C', breakingCapacityKA: 6, poles: 2 },
          ...feederOverrides,
        }),
        fixtureEdge('e-bus-load', 'bus1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 5,
          fuseSize: 16,
          acProtection: { kind: downstreamKind, characteristic: 'C', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    });

    for (const downstreamKind of ['mcb', 'rcbo'] as const) {
      const check = checkLoopImpedance(contextOf(rcdBusPlan({ length: undefined }, downstreamKind)));
      expect(check.status).toBe('UNPROVABLE');
      const branchEvent = check.events.find((event) => event.entity.id === 'e-bus-load');
      expect(branchEvent?.kind).toBe('UNVERIFIABLE');
      expect(branchEvent?.message).toContain('e-shore-bus');
    }

    // Parallelpfad: ein vollständiger Pfad darf einen unvollständigen Zuleitungspfad nicht verdecken.
    const parallelPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore-ok', 'shorePower', {
          label: 'Landstrom vollständig',
          rating: 16,
          hasRcd: false,
          systemForm: 'TN-S',
        }),
        fixtureNode('shore-gap', 'shorePower', {
          label: 'Landstrom unvollständig',
          rating: 16,
          hasRcd: false,
          systemForm: 'TN-S',
        }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-ok-bus', 'shore-ok', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-gap-bus', 'shore-gap', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: undefined,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-bus-load', 'bus1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 3,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    };
    const parallelCheck = checkLoopImpedance(contextOf(parallelPlan));
    expect(parallelCheck.status).toBe('UNPROVABLE');
    const parallelBranch = parallelCheck.events.find((event) => event.entity.id === 'e-bus-load');
    expect(parallelBranch?.kind).toBe('UNVERIFIABLE');
    expect(parallelBranch?.message).toContain('e-gap-bus');
  });

  it('bewahrt CRITICAL_SAFETY (fail / deklarierter breaking-capacity-fail) und inverter-limited trotz fehlender Zuleitungsmaße', () => {
    // 1) Bekannter Untergrenzen-Fehler (200 m Abzweig überschreitet Zs,max bereits ohne Zuleitungswiderstand)
    const lowerBoundFailPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom',
          rating: 16,
          hasRcd: false,
          systemForm: 'TN-S',
        }),
        fixtureNode('ats1', 'transferSwitch', {
          label: 'Netzvorrangschaltung',
          transferSwitchAmps: 16,
          interlocked: true,
        }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: undefined,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'C', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 200,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'C', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    };
    const lowerBoundCheck = checkLoopImpedance(contextOf(lowerBoundFailPlan));
    expect(lowerBoundCheck.status).toBe('FAIL');
    const lowerBoundEvent = lowerBoundCheck.events.find((event) => event.entity.id === 'e-ats-load');
    expect(lowerBoundEvent?.kind).toBe('VIOLATION');
    expect(lowerBoundEvent?.severity).toBe('CRITICAL_SAFETY');
    expect(lowerBoundEvent?.unit).toBe('Ω');

    // 2) Deklarierter I_k (10 kA > 6 kA) bleibt CRITICAL_SAFETY trotz fehlender Zuleitungsmaße
    const declaredIkFailPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom 10 kA',
          rating: 16,
          hasRcd: true,
          systemForm: 'TN-S',
          prospectiveIkA: 10000,
        }),
        fixtureNode('ats1', 'transferSwitch', {
          label: 'Netzvorrangschaltung',
          transferSwitchAmps: 16,
          interlocked: true,
        }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: undefined,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 10, poles: 2 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 5,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    };
    const ikFailCheck = checkLoopImpedance(contextOf(declaredIkFailPlan));
    expect(ikFailCheck.status).toBe('FAIL');
    const ikFailEvent = ikFailCheck.events.find((event) => event.entity.id === 'e-ats-load');
    expect(ikFailEvent?.kind).toBe('VIOLATION');
    expect(ikFailEvent?.severity).toBe('CRITICAL_SAFETY');
    expect(ikFailEvent?.calculatedValue).toBe(10000);
    expect(ikFailEvent?.allowedLimit).toBe(6000);
    expect(ikFailEvent?.unit).toBe('A');

    // 3) Dual-Source-ATS: inverter-limited schlägt not-modeled unter pickStrictestAcAssessment
    const dualSourcePlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom',
          rating: 16,
          hasRcd: true,
          systemForm: 'TN-S',
        }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 1500,
          prospectiveIkA: 15,
        }),
        fixtureNode('ats1', 'transferSwitch', {
          label: 'Netzvorrangschaltung',
          transferSwitchAmps: 16,
          interlocked: true,
        }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: undefined,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 5,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    };
    const dualCheck = checkLoopImpedance(contextOf(dualSourcePlan));
    expect(dualCheck.status).toBe('UNPROVABLE');
    const dualEvent = dualCheck.events.find((event) => event.entity.id === 'e-ats-load');
    expect(dualEvent?.kind).toBe('UNVERIFIABLE');
    expect(dualEvent?.message).toContain('inverter-limited');
  });

  it('meldet UNPROVABLE (not-modeled) bei unbekannter 230-V-AC-Quelle mit vollständiger und unvollständiger Leitungsgeometrie', () => {
    const withUnknownAcSource = (plan: FixturePlan): PassContext => {
      const ctx = contextOf(plan);
      const unknownNodes = ctx.nodes.map((node) =>
        node.id === 'shore1' ? { ...node, type: 'customAcSource' } : node
      );
      return { ...ctx, nodes: unknownNodes };
    };

    // 1) Vollständige Leitungsgeometrie (Länge + Querschnitt positiv und endlich)
    const completeCtx = withUnknownAcSource(shorePlan());
    const completeCheck = checkLoopImpedance(completeCtx);
    expect(completeCheck.status).toBe('UNPROVABLE');
    expect(completeCheck.evaluatedEntities).toBe(1);
    const completeEvent = completeCheck.events[0];
    expect(completeEvent?.kind).toBe('UNVERIFIABLE');
    expect(completeEvent?.message).toContain('not-modeled');
    expect(completeEvent?.message).toContain('Art der 230-V-AC-Quelle');

    // 2) Unvollständige Leitungsgeometrie (fehlende Länge)
    const incompleteCtx = withUnknownAcSource(shoreWith({}, { length: undefined }));
    const incompleteCheck = checkLoopImpedance(incompleteCtx);
    expect(incompleteCheck.status).toBe('UNPROVABLE');
    expect(incompleteCheck.evaluatedEntities).toBe(1);
    const incompleteEvent = incompleteCheck.events[0];
    expect(incompleteEvent?.kind).toBe('UNVERIFIABLE');
    expect(incompleteEvent?.message).toContain('not-modeled');
    expect(incompleteEvent?.message).toContain('Art der 230-V-AC-Quelle');
  });
});

describe('lib/verify/protection — RCD-006 (FI-Selektivität)', () => {
  it('ist auf der Landstromleitung ohne zweite FI-Stufe nicht anwendbar', () => {
    const check = checkRcdSelectivity(contextOf(shorePlan()));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(0);
  });

  it('meldet CODE_VIOLATION für nicht-selektiven 100-mA-FI vor 30-mA-FI und besteht erst mit selective: true UND Verhältnis ≥ 3', () => {
    const cascadePlan = (): FixturePlan => ({
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom',
          rating: 16,
          hasRcd: false,
          systemForm: 'TN-S',
        }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-up', 'shore1', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-down', 'bus1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 3,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, residualType: 'A' },
        }),
      ],
    });

    // Nicht-selektiver 100-mA-FI vor 30-mA-FI (Verhältnis 3,33:1, aber nicht Typ S) → FAIL
    const nonSelective = contextOf(cascadePlan());
    addRcd(nonSelective, 'e-up', 0.1, 'A', false);
    const nonSelCheck = checkRcdSelectivity(nonSelective);
    expect(nonSelCheck.status).toBe('FAIL');
    expect(nonSelCheck.events[0]?.severity).toBe('CODE_VIOLATION');

    // Selektiver 30-mA-FI vor 30-mA-FI (Typ S, aber Verhältnis 1:1 < 3) → FAIL
    const lowRatio = contextOf(cascadePlan());
    addRcd(lowRatio, 'e-up', 0.03, 'A', true);
    const lowRatioCheck = checkRcdSelectivity(lowRatio);
    expect(lowRatioCheck.status).toBe('FAIL');
    expect(lowRatioCheck.events[0]?.severity).toBe('CODE_VIOLATION');

    // Selektiver 100-mA-FI vor 30-mA-FI (Typ S UND Verhältnis ≥ 3) → PASS
    const validCascade = contextOf(cascadePlan());
    addRcd(validCascade, 'e-up', 0.1, 'A', true);
    const validCheck = checkRcdSelectivity(validCascade);
    expect(validCheck.status).toBe('PASS');
    expect(validCheck.evaluatedEntities).toBe(1);
  });

  it('prüft den nächstgelegenen vorgelagerten FI zuerst statt den gröbsten', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom',
          rating: 16,
          hasRcd: false,
          systemForm: 'TN-S',
        }),
        fixtureNode('bus0', 'busbar', { label: 'Hauptverteiler' }),
        fixtureNode('bus1', 'busbar', { label: 'Unterverteiler' }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-far', 'shore1', 'plus', 'bus0', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-near', 'bus0', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-down', 'bus1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, residualType: 'A' },
        }),
      ],
    };
    const context = contextOf(plan);
    // Entfernter FI: 300 mA selektiv; direkter vorgelagerter FI: 30 mA nicht-selektiv
    addRcd(context, 'e-far', 0.3, 'A', true);
    addRcd(context, 'e-near', 0.03, 'A', false);
    const check = checkRcdSelectivity(context);
    expect(check.status).toBe('FAIL');
    const downEvent = check.events.find((event) => event.entity.id === 'e-down');
    expect(downEvent).toBeDefined();
    expect(downEvent?.calculatedValue).toBeCloseTo(1, 5);
  });

  it.each([
    {
      name: 'Landstrom (shorePower)',
      sourceHandle: 'plus',
      makeSource: (hasRcd?: boolean) =>
        fixtureNode('src1', 'shorePower', {
          label: 'Landstrom',
          rating: 16,
          systemForm: 'TN-S',
          ...(hasRcd !== undefined ? { hasRcd } : {}),
        }),
    },
    {
      name: 'Wechselrichter (inverter)',
      sourceHandle: 'plus',
      makeSource: (hasRcd?: boolean) =>
        fixtureNode('src1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 2000,
          ...(hasRcd !== undefined ? { hasRcd } : {}),
        }),
    },
    {
      name: 'Powerstation (powerstation)',
      sourceHandle: 'ac_out',
      makeSource: (hasRcd?: boolean) =>
        fixtureNode('src1', 'powerstation', {
          label: 'Powerstation',
          capacityWh: 2048,
          continuousPower: 2000,
          ...(hasRcd !== undefined ? { hasRcd } : {}),
        }),
    },
  ])(
    'meldet CODE_VIOLATION für $name mit hasRcd: true vor 30-mA-FI/LS und bleibt ohne Quellen-FI (false/undefiniert) nicht anwendbar',
    ({ sourceHandle, makeSource }) => {
      const planFor = (hasRcd?: boolean): FixturePlan => ({
        nodes: [
          makeSource(hasRcd),
          fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800, hours: 1 }),
        ],
        edges: [
          fixtureEdge('e-src-load', 'src1', sourceHandle, 'load1', 'plus', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 3,
            fuseSize: 16,
            acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, residualType: 'A' },
          }),
        ],
      });

      const withSourceRcd = checkRcdSelectivity(contextOf(planFor(true)));
      expect(withSourceRcd.status).toBe('FAIL');
      expect(withSourceRcd.evaluatedEntities).toBe(1);
      expect(withSourceRcd.events).toHaveLength(1);
      expect(withSourceRcd.events[0]?.ruleId).toBe('RCD-006-rcd-selectivity');
      expect(withSourceRcd.events[0]?.severity).toBe('CODE_VIOLATION');
      expect(withSourceRcd.events[0]?.entity).toEqual({ kind: 'edge', id: 'e-src-load' });
      expect(withSourceRcd.events[0]?.calculatedValue).toBeCloseTo(1, 5);

      const withoutSourceRcd = checkRcdSelectivity(contextOf(planFor(false)));
      expect(withoutSourceRcd.status).toBe('PASS');
      expect(withoutSourceRcd.evaluatedEntities).toBe(0);
      expect(withoutSourceRcd.events).toHaveLength(0);

      const omittedSourceRcd = checkRcdSelectivity(contextOf(planFor(undefined)));
      expect(omittedSourceRcd.status).toBe('PASS');
      expect(omittedSourceRcd.evaluatedEntities).toBe(0);
      expect(omittedSourceRcd.events).toHaveLength(0);
    }
  );

  it('bevorzugt bei gleichem Abstand den expliziten Zwischen-FI vor dem Quellen-FI und prüft die Zuleitung gegen den Quellen-FI', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom',
          rating: 16,
          hasRcd: true,
          systemForm: 'TN-S',
        }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-up', 'shore1', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-down', 'bus1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 3,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, residualType: 'A' },
        }),
      ],
    };

    const context = contextOf(plan);
    // Zuleitung trägt selektiven 100-mA-Typ-S-FI: für e-down liegt er mit gleichem
    // Abstand (2 m) vor dem Quellen-FI (shore1) → e-down ist gegen e-up selektiv,
    // während e-up selbst gegen den nicht-selektiven 30-mA-Quellen-FI durchfällt.
    addRcd(context, 'e-up', 0.1, 'A', true);
    const check = checkRcdSelectivity(context);
    expect(check.status).toBe('FAIL');
    expect(check.evaluatedEntities).toBe(2);
    expect(check.events.map((event) => event.entity.id)).toEqual(['e-up']);
    expect(check.events[0]?.severity).toBe('CODE_VIOLATION');
    expect(check.events[0]?.calculatedValue).toBeCloseTo(0.3, 5);
  });

  it('stoppt bei Kombi-Wechselrichtern am converter-ac-output statt durch ac_in zum Landstrom-FI zu laufen', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom',
          rating: 16,
          hasRcd: true,
          systemForm: 'TN-S',
        }),
        fixtureNode('inv1', 'inverter', {
          label: 'Kombi-Wechselrichter',
          continuousPower: 2000,
          hasTransferSwitch: true,
          hasRcd: false,
        }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-shore-inv', 'shore1', 'plus', 'inv1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-inv-load', 'inv1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 3,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, residualType: 'A' },
        }),
      ],
    };

    const check = checkRcdSelectivity(contextOf(plan));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(0);
    expect(check.events).toHaveLength(0);
  });

  it('prüft hinter einer Netzvorrangschaltung (transferSwitch) alle unmittelbaren vorgelagerten FIs unabhängig von Kabellängen und Kantenrichtung', () => {
    const transferSwitchPlan = (params: {
      shoreLengthM?: number;
      invLengthM?: number;
      invHasRcd: boolean;
      reversedEdgeIds?: readonly string[];
    }): FixturePlan => {
      const reversed = new Set(params.reversedEdgeIds ?? []);
      const makeEdge = (
        id: string,
        source: string,
        sourceHandle: string,
        target: string,
        targetHandle: string,
        data: Record<string, unknown>
      ) =>
        reversed.has(id)
          ? fixtureEdge(id, target, targetHandle, source, sourceHandle, data)
          : fixtureEdge(id, source, sourceHandle, target, targetHandle, data);

      return {
        nodes: [
          fixtureNode('shore1', 'shorePower', {
            label: 'Landstrom',
            rating: 16,
            hasRcd: false,
            systemForm: 'TN-S',
          }),
          fixtureNode('inv1', 'inverter', {
            label: 'Wechselrichter',
            continuousPower: 2000,
            hasRcd: params.invHasRcd,
            neutralEarthBond: 'always',
          }),
          fixtureNode('ats1', 'transferSwitch', { label: 'NVS', interlocked: true }),
          fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800, hours: 1 }),
        ],
        edges: [
          makeEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            ...(params.shoreLengthM !== undefined ? { length: params.shoreLengthM } : {}),
          }),
          makeEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            ...(params.invLengthM !== undefined ? { length: params.invLengthM } : {}),
          }),
          makeEdge('e-ats-load', 'ats1', 'ac_out', 'load1', 'plus', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 2,
            fuseSize: 16,
            acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, residualType: 'A' },
          }),
        ],
      };
    };

    // 1. Selektiver Landstrom (100 mA Typ S) + nicht-selektiver Wechselrichter (integrierter 30 mA):
    //    unabhängig davon, ob Landstrom kürzer, länger oder ohne Längenangabe ist → immer FAIL.
    for (const lengths of [
      { label: 'kurzer Landstrom (1 m) / langer WR (2 m)', shoreLengthM: 1, invLengthM: 2 },
      { label: 'langer Landstrom (3 m) / kurzer WR (1 m)', shoreLengthM: 3, invLengthM: 1 },
      { label: 'fehlende Kabellängen', shoreLengthM: undefined, invLengthM: undefined },
    ]) {
      const ctx = contextOf(
        transferSwitchPlan({
          shoreLengthM: lengths.shoreLengthM,
          invLengthM: lengths.invLengthM,
          invHasRcd: true,
        })
      );
      addRcd(ctx, 'e-shore-ats', 0.1, 'A', true);
      const check = checkRcdSelectivity(ctx);
      expect(check.status, lengths.label).toBe('FAIL');
      expect(check.evaluatedEntities, lengths.label).toBe(2);
      expect(check.events, lengths.label).toHaveLength(1);
      expect(check.events[0]?.severity).toBe('CODE_VIOLATION');
      expect(check.events[0]?.entity).toEqual({ kind: 'edge', id: 'e-ats-load' });
      expect(check.events[0]?.calculatedValue).toBeCloseTo(1, 5);
    }

    // 2. Beide Zweige selektiv (jeweils 100 mA Typ S) → PASS mit 2 geprüften Paaren.
    const bothSelectiveCtx = contextOf(
      transferSwitchPlan({ shoreLengthM: 1, invLengthM: 2, invHasRcd: false })
    );
    addRcd(bothSelectiveCtx, 'e-shore-ats', 0.1, 'A', true);
    addRcd(bothSelectiveCtx, 'e-inv-ats', 0.1, 'A', true);
    const bothSelectiveCheck = checkRcdSelectivity(bothSelectiveCtx);
    expect(bothSelectiveCheck.status).toBe('PASS');
    expect(bothSelectiveCheck.evaluatedEntities).toBe(2);
    expect(bothSelectiveCheck.events).toHaveLength(0);

    // 3. Beide Zweige nicht-selektiv (Landstrom 100 mA nicht-Typ-S + WR integrierter 30 mA) → 2 CODE_VIOLATION-Events.
    const bothNonSelectiveCtx = contextOf(
      transferSwitchPlan({ shoreLengthM: 1, invLengthM: 2, invHasRcd: true })
    );
    addRcd(bothNonSelectiveCtx, 'e-shore-ats', 0.1, 'A', false);
    const bothNonSelectiveCheck = checkRcdSelectivity(bothNonSelectiveCtx);
    expect(bothNonSelectiveCheck.status).toBe('FAIL');
    expect(bothNonSelectiveCheck.evaluatedEntities).toBe(2);
    expect(bothNonSelectiveCheck.events).toHaveLength(2);
    expect(bothNonSelectiveCheck.events.every((e) => e.severity === 'CODE_VIOLATION')).toBe(true);
    expect(bothNonSelectiveCheck.events.every((e) => e.entity.id === 'e-ats-load')).toBe(true);

    // 4. Gedrehte Kantenrichtungen liefern identisches Ergebnis
    //    (e-inv-ats bleibt Quelle→Ziel, weil `inverter:plus` als Ziel-Handle der 12-V-DC-Eingang ist).
    const baseCtx = contextOf(transferSwitchPlan({ shoreLengthM: 1, invLengthM: 2, invHasRcd: true }));
    addRcd(baseCtx, 'e-shore-ats', 0.1, 'A', true);
    const baseCheck = checkRcdSelectivity(baseCtx);
    for (const reversedEdgeIds of [['e-shore-ats'], ['e-ats-load'], ['e-shore-ats', 'e-ats-load']] as const) {
      const revCtx = contextOf(
        transferSwitchPlan({ shoreLengthM: 1, invLengthM: 2, invHasRcd: true, reversedEdgeIds })
      );
      addRcd(revCtx, 'e-shore-ats', 0.1, 'A', true);
      const revCheck = checkRcdSelectivity(revCtx);
      expect(revCheck.status, reversedEdgeIds.join(',')).toBe(baseCheck.status);
      expect(revCheck.evaluatedEntities, reversedEdgeIds.join(',')).toBe(baseCheck.evaluatedEntities);
      expect(revCheck.events.length, reversedEdgeIds.join(',')).toBe(baseCheck.events.length);
      expect(revCheck.events[0]?.calculatedValue, reversedEdgeIds.join(',')).toBeCloseTo(
        baseCheck.events[0]?.calculatedValue ?? 0,
        5
      );
    }
  });
});

describe('lib/verify/protection — NET-001 (PEN im Fahrzeug verboten)', () => {
  const shoreCombiPlan = (params: {
    converterType: 'inverter' | 'powerstation';
    hasTransferSwitch: boolean;
    neutralEarthBond?: 'always' | 'dynamic' | 'never';
    includeDownstreamLoad?: boolean;
  }): FixturePlan => {
    const converterData =
      params.converterType === 'powerstation'
        ? {
            label: 'Powerstation Combi',
            capacityWh: 2048,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            continuousPower: 2000,
            hasTransferSwitch: params.hasTransferSwitch,
            ...(params.neutralEarthBond !== undefined ? { neutralEarthBond: params.neutralEarthBond } : {}),
          }
        : {
            label: 'MultiPlus',
            continuousPower: 1600,
            hasTransferSwitch: params.hasTransferSwitch,
            ...(params.neutralEarthBond !== undefined ? { neutralEarthBond: params.neutralEarthBond } : {}),
          };
    const outHandle = params.converterType === 'powerstation' ? 'ac_out' : 'plus';
    const nodes = [
      fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S', hasRcd: true }),
      fixtureNode('combi1', params.converterType, converterData),
    ];
    const edges = [
      fixtureEdge('e-shore-in', 'shore1', 'plus', 'combi1', 'ac_in', {
        edgeDomain: 'AC_230V',
        crossSection: 2.5,
        length: 2,
        fuseSize: 16,
      }),
    ];
    if (params.includeDownstreamLoad) {
      nodes.push(fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800 }));
      edges.push(
        fixtureEdge('e-combi-load', 'combi1', outHandle, 'load1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        })
      );
    }
    return { nodes, edges };
  };

  it('meldet TN-C als Befund und akzeptiert TN-S', () => {
    expect(checkPenForbidden(contextOf(shorePlan())).status).toBe('PASS');
    const tnc = checkPenForbidden(contextOf(shoreWith({ hasRcd: true, systemForm: 'TN-C' })));
    expect(tnc.status).toBe('FAIL');
    expect(tnc.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(tnc.events[0]?.message).toContain('PEN');
  });

  it.each(['inverter', 'powerstation'] as const)(
    'meldet landstromgespeisten Kombi-%s mit fester N-PE-Brücke (always) als CRITICAL_SAFETY in NORM_CORE und CAMP_MODEL — auch ohne nachgelagerte Last',
    (converterType) => {
      const plan = shoreCombiPlan({
        converterType,
        hasTransferSwitch: true,
        neutralEarthBond: 'always',
        includeDownstreamLoad: false,
      });

      const direct = checkPenForbidden(contextOf(plan));
      expect(direct.status).toBe('FAIL');
      expect(direct.evaluatedEntities).toBe(2);
      expect(direct.events).toHaveLength(1);
      const event = direct.events[0];
      expect(event?.ruleId).toBe('NET-001-pen-forbidden');
      expect(event?.kind).toBe('VIOLATION');
      expect(event?.severity).toBe('CRITICAL_SAFETY');
      expect(event?.entity).toEqual({ kind: 'node', id: 'combi1' });
      expect(event?.message).toContain('N-PE-Brücke');
      expect(event?.autoFixRemedy).toContain('Erdungsrelais');
      expect(event?.message).not.toMatch(/\b(always|neutralEarthBond|NET-001)\b/);
      expect(event?.autoFixRemedy).not.toMatch(/\b(always|dynamic|neutralEarthBond|NET-001)\b/);

      for (const profile of ['NORM_CORE', 'CAMP_MODEL'] as const) {
        const report = verifyPlan({ nodes: plan.nodes, edges: plan.edges, options: { profile } });
        const net001 = report.events.filter((entry) => entry.ruleId === 'NET-001-pen-forbidden');
        expect(net001, profile).toHaveLength(1);
        expect(net001[0]?.severity).toBe('CRITICAL_SAFETY');
        expect(net001[0]?.kind).toBe('VIOLATION');
        expect(net001[0]?.entity).toEqual({ kind: 'node', id: 'combi1' });
      }
    }
  );

  it.each([
    ['inverter', 'dynamic'],
    ['inverter', 'never'],
    ['inverter', undefined],
    ['powerstation', 'dynamic'],
    ['powerstation', 'never'],
    ['powerstation', undefined],
  ] as const)(
    'akzeptiert landstromgespeisten Kombi-%s mit neutralEarthBond=%s unter NET-001',
    (converterType, neutralEarthBond) => {
      const plan = shoreCombiPlan({
        converterType,
        hasTransferSwitch: true,
        neutralEarthBond,
        includeDownstreamLoad: true,
      });
      const check = checkPenForbidden(contextOf(plan));
      expect(check.status).toBe('PASS');
      expect(check.evaluatedEntities).toBe(2);
      expect(check.events).toHaveLength(0);
    }
  );

  it('lässt reine Insel-Wechselrichter mit always, Wandler mit hasTransferSwitch=false und extern verriegelte NVS ohne NET-001-Befund bestehen', () => {
    // 1. Reine Insel mit fester N-PE-Brücke (kein Landstrom)
    const pureIsland = checkPenForbidden(contextOf(islandWith({ hasRcd: true, neutralEarthBond: 'always' })));
    expect(pureIsland.status).toBe('PASS');
    expect(pureIsland.evaluatedEntities).toBe(0);
    expect(pureIsland.events).toHaveLength(0);

    // 2. Landstrom am ac_in, aber hasTransferSwitch: false (kein Durchschleifbetrieb)
    for (const converterType of ['inverter', 'powerstation'] as const) {
      const noTransfer = checkPenForbidden(
        contextOf(
          shoreCombiPlan({
            converterType,
            hasTransferSwitch: false,
            neutralEarthBond: 'always',
            includeDownstreamLoad: true,
          })
        )
      );
      expect(noTransfer.status).toBe('PASS');
      expect(noTransfer.evaluatedEntities).toBe(1);
      expect(noTransfer.events).toHaveLength(0);
    }

    // 3. Nicht-Kombi-Wechselrichter mit always hinter externer verriegelter NVS (transferSwitch)
    const externalAtsPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S', hasRcd: true }),
        fixtureNode('inv1', 'inverter', {
          label: 'Insel-WR',
          continuousPower: 1600,
          hasTransferSwitch: false,
          neutralEarthBond: 'always',
        }),
        fixtureNode('ats1', 'transferSwitch', { label: 'NVS', interlocked: true }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'load1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
      ],
    };
    const externalAts = checkPenForbidden(contextOf(externalAtsPlan));
    expect(externalAts.status).toBe('PASS');
    expect(externalAts.evaluatedEntities).toBe(1);
    expect(externalAts.events).toHaveLength(0);
  });

  it('meldet mehrere landstromgespeiste Kombi-Wandler mit fester N-PE-Brücke in deterministischer nodeId-Reihenfolge', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S', hasRcd: true }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('combi-b', 'inverter', {
          label: 'MultiPlus B',
          continuousPower: 1600,
          hasTransferSwitch: true,
          neutralEarthBond: 'always',
        }),
        fixtureNode('combi-a', 'powerstation', {
          label: 'Powerstation A',
          capacityWh: 2048,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          continuousPower: 2000,
          hasTransferSwitch: true,
          neutralEarthBond: 'always',
        }),
      ],
      edges: [
        fixtureEdge('e-shore-bus', 'shore1', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
        fixtureEdge('e-bus-b', 'bus1', 'plus', 'combi-b', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
        fixtureEdge('e-bus-a', 'bus1', 'plus', 'combi-a', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
      ],
    };
    const check = checkPenForbidden(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(check.evaluatedEntities).toBe(3);
    expect(check.events.map((event) => event.entity.id)).toEqual(['combi-a', 'combi-b']);
  });
});

describe('lib/verify/protection — NET-002 (Fehlerstromkreis der Insel)', () => {
  it('meldet UNPROVABLE ohne N-PE-Angabe (kein stiller Freispruch)', () => {
    const check = checkIslandFaultLoop(contextOf(islandPlan()));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(check.events[0]?.message).toContain('N-PE');
  });

  it('meldet FAIL bei ausdrücklichem „never“ und PASS bei belegtem Bezug', () => {
    const never = checkIslandFaultLoop(contextOf(islandWith({ hasRcd: true, neutralEarthBond: 'never' })));
    expect(never.status).toBe('FAIL');
    expect(never.events[0]?.message).toContain('never');

    const always = checkIslandFaultLoop(contextOf(islandWith({ hasRcd: true, neutralEarthBond: 'always' })));
    expect(always.status).toBe('PASS');
    expect(always.evaluatedEntities).toBe(1);
  });

  it('bleibt ohne 230-V-Verbraucher nicht anwendbar', () => {
    const plan = islandPlan();
    const check = checkIslandFaultLoop(
      contextOf({
        nodes: plan.nodes.filter((node) => !node.id.startsWith('load230')),
        edges: plan.edges.filter((edge) => !edge.id.startsWith('e-inv-load')),
      })
    );
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(0);
  });

  it('bleibt UNPROVABLE, wenn der Wechselrichter nicht am Plan hängt', () => {
    const check = checkIslandFaultLoop(contextOf(withoutEdge(islandPlan(), 'e-bat-inv')));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.evaluatedEntities).toBe(1);
  });

  it('lehnt 100-mA- und 300-mA-FIs bei dynamic- und always-Bezug ab und akzeptiert nur FI ≤ 30 mA', () => {
    for (const bond of ['dynamic', 'always'] as const) {
      for (const ratingA of [0.1, 0.3]) {
        const ctx = contextOf(islandWith({ hasRcd: false, neutralEarthBond: bond }));
        addRcd(ctx, 'e-inv-load-a', ratingA, 'B');
        const check = checkIslandFaultLoop(ctx);
        expect(check.status, `${bond}/${ratingA}`).toBe('FAIL');
        expect(check.evaluatedEntities).toBe(1);
        expect(check.events[0]?.severity).toBe('CRITICAL_SAFETY');
        expect(check.events[0]?.message).toContain('FI ≤ 30 mA');
      }

      const validCtx = contextOf(islandWith({ hasRcd: false, neutralEarthBond: bond }));
      addRcd(validCtx, 'e-inv-load-a', 0.03, 'B');
      const validCheck = checkIslandFaultLoop(validCtx);
      expect(validCheck.status, `${bond}/0.03`).toBe('PASS');
      expect(validCheck.evaluatedEntities).toBe(1);
      expect(validCheck.events).toEqual([]);
    }
  });

  it('behandelt fehlende oder ungültige FI-Bemessungsdifferenzströme als ungültig (Regel M)', () => {
    const invalidRatings: unknown[] = [0, -0.03, Number.NaN, Number.POSITIVE_INFINITY, null, undefined];
    for (const invalidRating of invalidRatings) {
      const ctx = contextOf(islandWith({ hasRcd: false, neutralEarthBond: 'dynamic' }));
      addRcd(ctx, 'e-inv-load-a', invalidRating as number, 'B');
      const check = checkIslandFaultLoop(ctx);
      expect(check.status, String(invalidRating)).toBe('FAIL');
      expect(check.events[0]?.severity).toBe('CRITICAL_SAFETY');
      expect(check.events[0]?.message).toContain('FI ≤ 30 mA');
    }
  });

  it('behält bei never-Bezug mit 300-mA-FI den Hinweis auf FI ≤ 30 mA in autoFixRemedy', () => {
    const coarseCtx = contextOf(islandWith({ hasRcd: false, neutralEarthBond: 'never' }));
    addRcd(coarseCtx, 'e-inv-load-a', 0.3, 'B');
    const coarseCheck = checkIslandFaultLoop(coarseCtx);
    expect(coarseCheck.status).toBe('FAIL');
    expect(coarseCheck.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(coarseCheck.events[0]?.autoFixRemedy).toContain('FI ≤ 30 mA');

    const validCtx = contextOf(islandWith({ hasRcd: false, neutralEarthBond: 'never' }));
    addRcd(validCtx, 'e-inv-load-a', 0.03, 'B');
    const validCheck = checkIslandFaultLoop(validCtx);
    expect(validCheck.status).toBe('FAIL');
    expect(validCheck.events[0]?.autoFixRemedy).not.toContain('FI ≤ 30 mA');
  });
});

describe('lib/verify/protection — Datenlücken und Randfälle', () => {
  it('meldet einen 230-V-Stromkreis ohne Versorgungspfad als nicht entscheidbar', () => {
    // Ein 230-V-Verbraucher, der nur an einem anderen Verbraucher hängt:
    // Er hat AC-Ports, aber keinen Weg zur Einspeisung.
    const plan = shorePlan();
    plan.nodes = [
      ...plan.nodes,
      fixtureNode('verloren', 'consumer230v', { label: 'Verlorene Last', watts: 300, hours: 1 }),
    ];
    plan.edges = [
      ...plan.edges,
      fixtureEdge('e-verloren', 'load230', 'plus', 'verloren', 'plus', { crossSection: 2.5, length: 1 }),
    ];
    const check = checkRcdCoverage(contextOf(plan));
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(check.events[0]?.message).toContain('kein Versorgungspfad');
  });

  it('meldet einen FI über 30 mA als CRITICAL_SAFETY', () => {
    // Der Konduktionsgraph modelliert FI/LS mit 30 mA; ein gröberer FI kommt
    // aus dem Datenblatt des konkreten Geräts (Modelltest des Regelzweigs).
    const context = contextOf(shorePlan());
    addRcd(context, 'e-shore-load', 0.3);
    const check = checkRcdCoverage(context);
    expect(check.status).toBe('FAIL');
    const overLimit = check.events.find((event) => event.unit === 'mA');
    expect(overLimit?.calculatedValue).toBe(300);
    expect(overLimit?.allowedLimit).toBe(30);
    expect(overLimit?.severity).toBe('CRITICAL_SAFETY');
  });

  it('ist ohne Verbraucher im Inselnetz nicht anwendbar', () => {
    const plan = islandPlan();
    const islandOnly = {
      nodes: plan.nodes.filter((node) => !node.id.startsWith('load230')),
      edges: plan.edges.filter((edge) => !edge.id.startsWith('e-inv-load')),
    };
    const check = checkRcdType(contextOf(islandOnly));
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(0);
  });

  it('meldet einen FI vom Typ AC im Inselnetz als unzureichend', () => {
    const context = contextOf(islandWith({ neutralEarthBond: 'dynamic' }));
    addRcd(context, 'e-inv-load-a', 0.03, 'AC');
    const check = checkRcdType(context);
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(check.events[0]?.message).toContain('Typ AC');
  });

  it('meldet ein einpoliges Einspeise-Schutzorgan als Befund', () => {
    const context = contextOf(shorePlan());
    for (const placement of context.graph.cableById.get('e-shore-load')?.protections ?? []) {
      if (placement.device.type === 'mcb') Object.assign(placement.device, { poles: 1 });
    }
    const check = checkTwoPoleSwitching(context);
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.calculatedValue).toBe(1);
    expect(check.events[0]?.allowedLimit).toBe(2);
  });

  it('verlangt eine deklarierte Netzform (TT ⇒ UNPROVABLE, TN-C ⇒ FAIL)', () => {
    const tt = checkPenForbidden(contextOf(shoreWith({ hasRcd: true, systemForm: 'TT' })));
    expect(tt.status).toBe('UNPROVABLE');
    expect(tt.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(tt.events[0]?.message).toContain('TT');

    const unknown = checkPenForbidden(contextOf(shoreWith({ hasRcd: true, systemForm: undefined })));
    expect(unknown.status).toBe('UNPROVABLE');
    expect(unknown.events[0]?.message).toContain('nicht deklariert');
  });

  it('meldet einen vorhandenen N-PE-Bezug ohne FI im Inselnetz', () => {
    const check = checkIslandFaultLoop(contextOf(islandWith({ hasRcd: false, neutralEarthBond: 'always' })));
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(check.events[0]?.message).toContain('kein FI ≤ 30 mA');
  });

  it('meldet einen FI ohne Selektivitätsnachweis in der Kaskade nicht doppelt', () => {
    // Ein einzelner FI hat keine zweite Stufe über sich — RCD-006 bleibt ohne
    // Eingabe, und der Befund der Landstromleitung kommt aus RCD-004.
    const context = contextOf(shorePlan());
    const check = checkRcdSelectivity(context);
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(0);
  });

  it('bewertet Abgänge hinter einer Netzvorrangschaltung (transferSwitch) nach dem konservativen TN-Landstrommodell', () => {
    const atsPlan = (downstreamLengthM: number): FixturePlan => ({
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom',
          rating: 16,
          hasRcd: false,
          systemForm: 'TN-S',
        }),
        fixtureNode('ats1', 'transferSwitch', {
          label: 'Netzvorrangschaltung',
          transferSwitchAmps: 16,
          interlocked: true,
        }),
        fixtureNode('load230', 'consumer230v', { label: 'Steckdose', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'load230', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: downstreamLengthM,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
      ],
    });

    const shortRun = checkLoopImpedance(contextOf(atsPlan(5)));
    expect(shortRun.status).toBe('PASS');
    expect(shortRun.evaluatedEntities).toBe(2);

    const tooLong = checkLoopImpedance(contextOf(atsPlan(200)));
    expect(tooLong.status).toBe('FAIL');
    expect(tooLong.events.some((event) => event.entity.id === 'e-ats-load')).toBe(true);
  });

  it('meldet UNVERIFIABLE (inverter-limited) hinter transferSwitch und busbar bei Wechselrichter-Speisung (prospectiveIkA: 15)', () => {
    const invAtsPlan: FixturePlan = {
      nodes: [
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 1500,
          prospectiveIkA: 15,
        }),
        fixtureNode('ats1', 'transferSwitch', {
          label: 'Netzvorrangschaltung',
          transferSwitchAmps: 16,
          interlocked: true,
        }),
        fixtureNode('load230', 'consumer230v', { label: 'Steckdose', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'load230', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 5,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
      ],
    };

    const atsCheck = checkLoopImpedance(contextOf(invAtsPlan));
    expect(atsCheck.status).toBe('UNPROVABLE');
    const atsDownstream = atsCheck.events.find((event) => event.entity.id === 'e-ats-load');
    expect(atsDownstream?.kind).toBe('UNVERIFIABLE');
    expect(atsDownstream?.message).toContain('inverter-limited');

    const invBusPlan: FixturePlan = {
      nodes: [
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 1500,
          prospectiveIkA: 15,
        }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('load230', 'consumer230v', { label: 'Steckdose', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-inv-bus', 'inv1', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
        fixtureEdge('e-bus-load', 'bus1', 'plus', 'load230', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 5,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
      ],
    };

    const busCheck = checkLoopImpedance(contextOf(invBusPlan));
    expect(busCheck.status).toBe('UNPROVABLE');
    const busDownstream = busCheck.events.find((event) => event.entity.id === 'e-bus-load');
    expect(busDownstream?.kind).toBe('UNVERIFIABLE');
    expect(busDownstream?.message).toContain('inverter-limited');
  });

  it('meldet CRITICAL_SAFETY (breaking-capacity-fail) hinter transferSwitch und busbar bei 10-kA-Landstrom', () => {
    const shoreAtsPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom 10 kA',
          rating: 16,
          hasRcd: true,
          systemForm: 'TN-S',
          prospectiveIkA: 10000,
        }),
        fixtureNode('ats1', 'transferSwitch', {
          label: 'Netzvorrangschaltung',
          transferSwitchAmps: 16,
          interlocked: true,
        }),
        fixtureNode('load230', 'consumer230v', { label: 'Steckdose', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 10 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'load230', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 5,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
      ],
    };

    const atsCheck = checkLoopImpedance(contextOf(shoreAtsPlan));
    expect(atsCheck.status).toBe('FAIL');
    const atsDownstream = atsCheck.events.find((event) => event.entity.id === 'e-ats-load');
    expect(atsDownstream?.kind).toBe('VIOLATION');
    expect(atsDownstream?.severity).toBe('CRITICAL_SAFETY');
    expect(atsDownstream?.calculatedValue).toBe(10000);
    expect(atsDownstream?.allowedLimit).toBe(6000);
    expect(atsDownstream?.unit).toBe('A');

    const shoreBusPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom 10 kA',
          rating: 16,
          hasRcd: true,
          systemForm: 'TN-S',
          prospectiveIkA: 10000,
        }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('load230', 'consumer230v', { label: 'Steckdose', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-shore-bus', 'shore1', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 10 },
        }),
        fixtureEdge('e-bus-load', 'bus1', 'plus', 'load230', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 5,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
      ],
    };

    const busCheck = checkLoopImpedance(contextOf(shoreBusPlan));
    expect(busCheck.status).toBe('FAIL');
    const busDownstream = busCheck.events.find((event) => event.entity.id === 'e-bus-load');
    expect(busDownstream?.kind).toBe('VIOLATION');
    expect(busDownstream?.severity).toBe('CRITICAL_SAFETY');
    expect(busDownstream?.calculatedValue).toBe(10000);
    expect(busDownstream?.allowedLimit).toBe(6000);
  });

  it('priorisiert CRITICAL_SAFETY über inverter-limited bei einer Dual-Source-Netzvorrangschaltung (Landstrom + Wechselrichter)', () => {
    const dualAtsPlan = (shoreProspectiveIkA?: number): FixturePlan => ({
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom',
          rating: 16,
          hasRcd: true,
          systemForm: 'TN-S',
          ...(shoreProspectiveIkA !== undefined ? { prospectiveIkA: shoreProspectiveIkA } : {}),
        }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 1500,
          prospectiveIkA: 15,
        }),
        fixtureNode('ats1', 'transferSwitch', {
          label: 'Netzvorrangschaltung',
          transferSwitchAmps: 16,
          interlocked: true,
        }),
        fixtureNode('load230', 'consumer230v', { label: 'Steckdose', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 10 },
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'load230', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 5,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
      ],
    });

    // 10 kA Landstrom + 15 A Wechselrichter: breaking-capacity-fail darf nicht von inverter-limited verdeckt werden.
    const breakingCheck = checkLoopImpedance(contextOf(dualAtsPlan(10000)));
    expect(breakingCheck.status).toBe('FAIL');
    const breakingDownstream = breakingCheck.events.find((event) => event.entity.id === 'e-ats-load');
    expect(breakingDownstream?.kind).toBe('VIOLATION');
    expect(breakingDownstream?.severity).toBe('CRITICAL_SAFETY');
    expect(breakingDownstream?.calculatedValue).toBe(10000);
    expect(breakingDownstream?.allowedLimit).toBe(6000);

    // Landstrom ohne I_k-Fehler + 15 A Wechselrichter: inverter-limited schlägt ok-with-assumption.
    const inverterLimitedCheck = checkLoopImpedance(contextOf(dualAtsPlan(undefined)));
    expect(inverterLimitedCheck.status).toBe('UNPROVABLE');
    const limitedDownstream = inverterLimitedCheck.events.find((event) => event.entity.id === 'e-ats-load');
    expect(limitedDownstream?.kind).toBe('UNVERIFIABLE');
    expect(limitedDownstream?.message).toContain('inverter-limited');
  });

  it('meldet UNVERIFIABLE (fail-closed) für unversorgte AC-Leitungen ohne erreichbare 230-V-Quelle', () => {
    const disconnectedPlan = (lengthM: number): FixturePlan => ({
      nodes: [
        fixtureNode('bus1', 'busbar', { label: 'Insel-Verteiler' }),
        fixtureNode('load230', 'consumer230v', { label: 'Steckdose', watts: 1000, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-bus-load', 'bus1', 'plus', 'load230', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: lengthM,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
      ],
    });

    for (const lengthM of [5, 200]) {
      const check = checkLoopImpedance(contextOf(disconnectedPlan(lengthM)));
      expect(check.status).toBe('UNPROVABLE');
      expect(check.evaluatedEntities).toBe(1);
      const event = check.events.find((entry) => entry.entity.id === 'e-bus-load');
      expect(event?.ruleId).toBe('RCD-005-loop-impedance');
      expect(event?.kind).toBe('UNVERIFIABLE');
    }
  });
});

describe('NET-004-ac-backfeed — Rückspeiseschutz bei parallelen 230-V-Quellen', () => {
  it('meldet CRITICAL_SAFETY VIOLATION und NON_COMPLIANT bei paralleler Einspeisung von shorePower und inverter auf einen consumer230v', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1500 }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose Küche', watts: 1000, acSourceId: 'inv1' }),
      ],
      edges: [
        fixtureEdge('e1', 'shore1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e2', 'inv1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };

    const check = checkAcBackfeed(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]?.ruleId).toBe('NET-004-ac-backfeed');
    expect(check.events[0]?.kind).toBe('VIOLATION');
    expect(check.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(check.events[0]?.entity).toEqual({ kind: 'node', id: 'load1' });

    const report = verifyPlan({ nodes: plan.nodes, edges: plan.edges, options: { profile: 'PRACTICE' } });
    expect(report.verdict).toBe('NON_COMPLIANT');
    expect(
      report.events.some(
        (event) =>
          event.ruleId === 'NET-004-ac-backfeed' &&
          event.kind === 'VIOLATION' &&
          event.severity === 'CRITICAL_SAFETY'
      )
    ).toBe(true);
  });

  it('meldet CRITICAL_SAFETY VIOLATION bei paralleler Einspeisung auf einen gemeinsamen 230-V-Verteiler', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1500 }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
      ],
      edges: [
        fixtureEdge('e1', 'shore1', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e2', 'inv1', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };

    const check = checkAcBackfeed(contextOf(plan));
    expect(check.status).toBe('FAIL');
    expect(
      check.events.some((event) => event.entity.id === 'bus1' && event.severity === 'CRITICAL_SAFETY')
    ).toBe(true);
  });

  it('besteht ohne Befund bei verriegelter transferSwitch und bei Kombi-Wechselrichter (hasTransferSwitch: true)', () => {
    const atsPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1500 }),
        fixtureNode('ats1', 'transferSwitch', { label: 'ATS', transferSwitchAmps: 16, interlocked: true }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800 }),
      ],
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
        fixtureEdge('e3', 'ats1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    const atsCheck = checkAcBackfeed(contextOf(atsPlan));
    expect(atsCheck.status).toBe('PASS');
    expect(atsCheck.events).toEqual([]);

    const combiPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('mp1', 'inverter', {
          label: 'MultiPlus',
          continuousPower: 1300,
          hasTransferSwitch: true,
        }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800 }),
      ],
      edges: [
        fixtureEdge('e1', 'shore1', 'plus', 'mp1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e2', 'mp1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    const combiCheck = checkAcBackfeed(contextOf(combiPlan));
    expect(combiCheck.status).toBe('PASS');
    expect(combiCheck.events).toEqual([]);
  });

  it('meldet CRITICAL_SAFETY VIOLATION bei geteiltem ATS-Eingang (ac_shore_in / ac_inv_in inkl. getrennter Sicherungen) und Rückspeisung auf ac_out', () => {
    const baseNodes = [
      fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
      fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1500 }),
      fixtureNode('ats1', 'transferSwitch', { label: 'ATS', transferSwitchAmps: 16, interlocked: true }),
      fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800 }),
    ];

    // 1. Zwei Quellen auf ats1:ac_shore_in
    const sharedShorePlan: FixturePlan = {
      nodes: baseNodes,
      edges: [
        fixtureEdge('e1', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e2', 'inv1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e3', 'ats1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    const sharedShoreCheck = checkAcBackfeed(contextOf(sharedShorePlan));
    expect(sharedShoreCheck.status).toBe('FAIL');
    expect(
      sharedShoreCheck.events.some(
        (event) =>
          event.ruleId === 'NET-004-ac-backfeed' &&
          event.entity.id === 'ats1' &&
          event.severity === 'CRITICAL_SAFETY'
      )
    ).toBe(true);

    // 2. Zwei Quellen über getrennte Sicherungen auf ats1:ac_inv_in
    const sharedInvViaFusesPlan: FixturePlan = {
      nodes: [
        ...baseNodes,
        fixtureNode('fuse1', 'fuse', { label: 'LS Landstrom' }),
        fixtureNode('fuse2', 'fuse', { label: 'LS WR' }),
      ],
      edges: [
        fixtureEdge('e1', 'shore1', 'plus', 'fuse1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e2', 'fuse1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e3', 'inv1', 'plus', 'fuse2', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e4', 'fuse2', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e5', 'ats1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    const sharedInvCheck = checkAcBackfeed(contextOf(sharedInvViaFusesPlan));
    expect(sharedInvCheck.status).toBe('FAIL');
    expect(
      sharedInvCheck.events.some(
        (event) =>
          event.ruleId === 'NET-004-ac-backfeed' &&
          event.entity.id === 'ats1' &&
          event.severity === 'CRITICAL_SAFETY'
      )
    ).toBe(true);

    // 3. Externe Quelle rückgespeist auf ats1:ac_out
    const acOutBackfeedPlan: FixturePlan = {
      nodes: baseNodes,
      edges: [
        fixtureEdge('e1', 'shore1', 'plus', 'ats1', 'ac_out', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e2', 'ats1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    const acOutCheck = checkAcBackfeed(contextOf(acOutBackfeedPlan));
    expect(acOutCheck.status).toBe('FAIL');
    expect(
      acOutCheck.events.some(
        (event) =>
          event.ruleId === 'NET-004-ac-backfeed' &&
          event.entity.id === 'ats1' &&
          event.severity === 'CRITICAL_SAFETY'
      )
    ).toBe(true);
  });
});

describe('lib/verify/protection — erweiterte RCD-001/002/003/005/006 & GND-001 Sicherheitszweige', () => {
  it('RCD-001: dedupliziert 300-mA-FI auf Versorgungspfad und meldet isolierten Überlimit-FI auf Kante', () => {
    // 1. Überlimit-FI (300 mA) auf dem Versorgungspfad zum Verbraucher
    const ctxPath = contextOf(shoreWithoutAnyRcd());
    addRcd(ctxPath, 'e-shore-load', 0.3, 'A');
    const pathCheck = checkRcdCoverage(ctxPath);
    expect(pathCheck.status).toBe('FAIL');
    expect(pathCheck.events.some((e) => e.calculatedValue === 300 && e.allowedLimit === 30)).toBe(true);

    // 2. Isolierter Überlimit-FI auf einer separaten AC-Kante neben einem geschützten Verbraucher (Direktmeldung an Kante)
    const isolatedPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 500 }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
      ],
      edges: [
        fixtureEdge('e-shore-load', 'shore1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-ac-iso', 'shore1', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    const ctxIso = contextOf(isolatedPlan);
    addRcd(ctxIso, 'e-ac-iso', 0.3, 'A');
    const isoCheck = checkRcdCoverage(ctxIso);
    expect(isoCheck.status).toBe('FAIL');
    expect(isoCheck.events.some((e) => e.entity.kind === 'edge' && e.entity.id === 'e-ac-iso')).toBe(true);
  });

  it('RCD-002: prüft integrierten FI mit Herstellernachweis (Typ A/F), Typ-B-Abdeckung und leere Insel', () => {
    // 1. Wechselrichter ohne AC-Verbraucher -> nicht bewertet (PASS)
    const noLoadIsland: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Batterie', capacity: 100, nominalVoltage: 12.8 }),
        fixtureNode('inv1', 'inverter', { label: 'WR', continuousPower: 1000, hasRcd: true }),
      ],
      edges: [fixtureEdge('e-dc', 'bat1', 'plus', 'inv1', 'plus', { crossSection: 25, length: 1 })],
    };
    expect(checkRcdType(contextOf(noLoadIsland)).evaluatedEntities).toBe(0);

    // 2. Integrierter FI Typ A mit Herstellernachweis -> PASS
    const provenA = islandWith({ hasRcd: true, rcdType: 'A', rcdProofNoSmoothDc: true, neutralBonded: true });
    expect(checkRcdType(contextOf(provenA)).status).toBe('PASS');

    // 3. Integrierter FI Typ F ohne Nachweis -> UNPROVABLE
    const unprovenF = islandWith({ hasRcd: true, rcdType: 'F', rcdProofNoSmoothDc: false });
    const fCheck = checkRcdType(contextOf(unprovenF));
    expect(fCheck.status).toBe('UNPROVABLE');
    expect(fCheck.events[0]?.message).toContain('Typ F ohne Herstellernachweis');

    // 4. Integrierter FI ohne Typangabe, aber Leitung hat Typ-B-FI -> PASS
    const unknownIntPlan = islandWith({ hasRcd: true });
    const unknownIntCovered = contextOf(unknownIntPlan);
    const invAcEdge = unknownIntPlan.edges.find((e) => e.source === 'inv1')!;
    addRcd(unknownIntCovered, invAcEdge.id, 0.03, 'B');
    expect(checkRcdType(unknownIntCovered).status).toBe('PASS');
  });

  it('RCD-003: meldet Abzweig vor dem FI und besteht, wenn alle Abzweige hinter dem FI liegen', () => {
    // Plan mit Landstrom ohne integrierten FI, aber FI auf Zweig 1 und KEIN FI auf Zweig 2
    const branchBeforeRcd: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', rating: 16, systemForm: 'TN-S' }),
        fixtureNode('load1', 'consumer230v', { label: 'Geschützt', watts: 500 }),
        fixtureNode('load2', 'consumer230v', { label: 'Vor FI', watts: 500 }),
      ],
      edges: [
        fixtureEdge('e-prot', 'shore1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-unprot', 'shore1', 'plus', 'load2', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    };
    const posCheck = checkRcdPosition(contextOf(branchBeforeRcd));
    expect(posCheck.status).toBe('FAIL');
    expect(posCheck.events.some((e) => e.entity.id === 'load2')).toBe(true);
    expect(posCheck.events.some((e) => e.entity.id === 'load1')).toBe(false);

    // Ohne jeden FI im Plan -> nicht anwendbar (0 ausgewertet)
    expect(checkRcdPosition(contextOf(shoreWithoutAnyRcd())).evaluatedEntities).toBe(0);
  });

  it('RCD-004: meldet fehlende Polzahl bei DC-Sicherung, 1-poligen LS und fehlendes Schutzorgan', () => {
    const noDev = checkTwoPoleSwitching(contextOf(shoreWithoutAnyRcd()));
    expect(noDev.status).toBe('UNPROVABLE');

    const onePole = checkTwoPoleSwitching(
      contextOf(
        shoreWith(
          { rating: 16, hasRcd: true },
          {
            fuseSize: 16,
            acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 1 },
          }
        )
      )
    );
    expect(onePole.status).toBe('FAIL');
    expect(onePole.events[0]?.calculatedValue).toBe(1);

    const unknownPoles = checkTwoPoleSwitching(
      contextOf(
        shoreWith(
          { rating: 16, hasRcd: true },
          { fuseSize: 16, acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 } }
        )
      )
    );
    expect(unknownPoles.status).toBe('UNPROVABLE');
  });

  it('RCD-005: meldet Abschaltvermögens-Fehler, breaking-capacity-reach und fehlendes Schutzorgan', () => {
    // 1. Prospektiver Kurzschlussstrom > Icn (10 kA > 6 kA) -> CRITICAL_SAFETY breaking-capacity-fail
    const highIkPlan = shoreWith(
      { rating: 16, hasRcd: true, prospectiveIkA: 10_000 },
      {
        crossSection: 2.5,
        length: 2,
        fuseSize: 16,
        acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
      }
    );
    const ikFail = checkLoopImpedance(contextOf(highIkPlan));
    expect(ikFail.status).toBe('FAIL');
    expect(ikFail.events[0]?.autoFixRemedy).toContain('Abschaltvermögen');

    // 2. Kein Schutzorgan auf AC-Leitung -> UNVERIFIABLE
    const noProt = checkLoopImpedance(contextOf(shoreWithoutAnyRcd()));
    expect(noProt.status).toBe('UNPROVABLE');

    // 3. Sehr lange Leitung ohne vorgelagerten FI -> Schleifenimpedanz FAIL
    const longLine = shoreWith(
      { rating: 16, hasRcd: false },
      {
        crossSection: 1.5,
        length: 80,
        fuseSize: 16,
        acProtection: { kind: 'mcb', characteristic: 'C', breakingCapacityKA: 6, poles: 2 },
      }
    );
    const loopFail = checkLoopImpedance(contextOf(longLine));
    expect(loopFail.status).toBe('FAIL');
    expect(loopFail.events[0]?.autoFixRemedy).toContain('Leitungslänge');
  });

  it('RCD-006: erkennt nicht-selektive FI-Kaskaden (ohne Typ S oder < 3:1) und akzeptiert Typ S + ≥ 3:1 (100 mA Typ S → 30 mA)', () => {
    const cascadePlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', rating: 16 }),
        fixtureNode('dist1', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 500 }),
      ],
      edges: [
        fixtureEdge('e-up', 'shore1', 'plus', 'dist1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-down', 'dist1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };

    // Nicht selektiv: 30 mA → 30 mA (weder Typ S noch Verhältnis ≥ 3:1)
    const nonSelCtx = contextOf(cascadePlan);
    addRcd(nonSelCtx, 'e-up', 0.03, 'A');
    addRcd(nonSelCtx, 'e-down', 0.03, 'A');
    const nonSelCheck = checkRcdSelectivity(nonSelCtx);
    expect(nonSelCheck.status).toBe('FAIL');
    expect(nonSelCheck.events[0]?.ruleId).toBe('RCD-006-rcd-selectivity');

    // Nicht selektiv: nur Verhältnis ≥ 3:1 (100 mA → 30 mA), aber kein Typ S
    const ratioOnlyCtx = contextOf(cascadePlan);
    addRcd(ratioOnlyCtx, 'e-up', 0.1, 'A');
    addRcd(ratioOnlyCtx, 'e-down', 0.03, 'A');
    expect(checkRcdSelectivity(ratioOnlyCtx).status).toBe('FAIL');

    // Nicht selektiv: nur Typ S, aber Verhältnis 1:1 < 3:1 (30 mA Typ S → 30 mA)
    const typeSOnlyCtx = contextOf(cascadePlan);
    addRcd(typeSOnlyCtx, 'e-up', 0.03, 'A');
    const upOnlyRcd = typeSOnlyCtx.graph.cableById.get('e-up')!.protections[0]!.device;
    if (upOnlyRcd.type === 'rcd') {
      (upOnlyRcd as { selective?: boolean }).selective = true;
    }
    addRcd(typeSOnlyCtx, 'e-down', 0.03, 'A');
    expect(checkRcdSelectivity(typeSOnlyCtx).status).toBe('FAIL');

    // Selektiv per Typ S UND Verhältnis ≥ 3:1 (100 mA Typ S → 30 mA)
    const fullSelCtx = contextOf(cascadePlan);
    addRcd(fullSelCtx, 'e-up', 0.1, 'A');
    const upCable = fullSelCtx.graph.cableById.get('e-up')!;
    const upRcd = upCable.protections[0]!.device;
    if (upRcd.type === 'rcd') {
      (upRcd as { selective?: boolean }).selective = true;
    }
    addRcd(fullSelCtx, 'e-down', 0.03, 'A');
    expect(checkRcdSelectivity(fullSelCtx).status).toBe('PASS');
  });

  it('GND-001: meldet fehlende Masseleitung bei 230-V-Anlage mit Massepunkt und fehlenden Querschnitt', () => {
    const unbondedAc: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
        fixtureNode('gnd1', 'ground', { label: 'Fahrzeugmasse' }),
      ],
      edges: [],
    };
    const unbondedCheck = checkChassisBond(contextOf(unbondedAc));
    expect(unbondedCheck.status).toBe('FAIL');
    expect(unbondedCheck.events[0]?.allowedLimit).toBe(CHASSIS_BOND_MIN_MM2);

    const missingCsBond: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Batterie', capacity: 100 }),
        fixtureNode('gnd1', 'ground', { label: 'Fahrzeugmasse' }),
      ],
      edges: [fixtureEdge('e-gnd', 'bat1', 'minus', 'gnd1', 'minus', { length: 1 })],
    };
    expect(checkChassisBond(contextOf(missingCsBond)).status).toBe('UNPROVABLE');
  });

  it('RCD-001/002/003/005 & NET-003/004: decken getrennte Verbraucher, Typ-A-Kabel+Insel, breaking-capacity-reach und Verteiler-Rückspeisung ab', () => {
    // 1. Getrennter 230-V-Verbraucher ohne Pfad zur Quelle + geschützter Verbraucher -> incomplete chain in RCD-001 & RCD-003
    const disconnectedAc: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
        fixtureNode('load1', 'consumer230v', { label: 'Angeschlossen', watts: 300 }),
        fixtureNode('bus-orphan', 'busbar', { label: 'Insel-Verteiler' }),
        fixtureNode('load-orphan', 'consumer230v', { label: 'Getrennt', watts: 300 }),
      ],
      edges: [
        fixtureEdge('e-ok', 'shore1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-orphan', 'bus-orphan', 'plus', 'load-orphan', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    expect(checkRcdCoverage(contextOf(disconnectedAc)).status).toBe('UNPROVABLE');
    expect(checkRcdPosition(contextOf(disconnectedAc)).status).toBe('PASS');

    // 2. RCD-002: Kabel-FI Typ A + integrierter FI ohne Typangabe -> beide Lücken in uncovered
    const bothUncovered = contextOf(islandWith({ hasRcd: true }));
    const invAcEdge = islandWith({ hasRcd: true }).edges.find((e) => e.source === 'inv1')!;
    addRcd(bothUncovered, invAcEdge.id, 0.03, 'A');
    const bothCheck = checkRcdType(bothUncovered);
    expect(bothCheck.status).toBe('UNPROVABLE');
    expect(bothCheck.events[0]?.message).toContain('Leitung: A');
    expect(bothCheck.events[0]?.message).toContain('integrierter FI ohne Typangabe');

    // 3. RCD-005: breaking-capacity-reach im Grenzbereich (borderline + Icn = 0,15 kA ohne prospectiveIkA)
    const lowIcnReach = shoreWith(
      { rating: 16, hasRcd: false },
      {
        crossSection: 1.5,
        length: 45,
        fuseSize: 16,
        acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 0.15, poles: 2 },
      }
    );
    const reachCheck = checkLoopImpedance(contextOf(lowIcnReach));
    expect(reachCheck.status).toBe('UNPROVABLE');
    expect(reachCheck.events[0]?.autoFixRemedy).toContain('Messwert');

    // 4. NET-003: N-PE-Brücke vorhanden, aber weder integrierter FI noch Kabel-FI -> CRITICAL_SAFETY
    const baseIsland = islandWith({ neutralEarthBond: 'always', hasRcd: false });
    const bondedNoRcd: FixturePlan = {
      nodes: baseIsland.nodes,
      edges: baseIsland.edges.map((e) => ({ ...e, data: { ...e.data, acProtection: undefined } })),
    };
    const islandFail = checkIslandFaultLoop(contextOf(bondedNoRcd));
    expect(islandFail.status).toBe('FAIL');

    // 5. NET-004: Rückspeisung an einem 230-V-Verteilerknoten (busbar)
    const distBackfeed: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1200 }),
        fixtureNode('dist1', 'busbar', { label: 'AC-Verteiler' }),
      ],
      edges: [
        fixtureEdge('e1', 'shore1', 'plus', 'dist1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e2', 'inv1', 'plus', 'dist1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    const distCheck = checkAcBackfeed(contextOf(distBackfeed));
    expect(distCheck.status).toBe('FAIL');
    expect(distCheck.events.some((e) => e.message.includes('230-V-Verteilerknoten'))).toBe(true);

    // 6. NET-003: neutralEarthBond='never' ohne FI (L1135 & islandHasRcd=false)
    const neverNoRcdBase = islandWith({ neutralEarthBond: 'never', hasRcd: false });
    const neverNoRcd: FixturePlan = {
      nodes: neverNoRcdBase.nodes,
      edges: neverNoRcdBase.edges.map((e) => ({ ...e, data: { ...e.data, acProtection: undefined } })),
    };
    const neverNoRcdCheck = checkIslandFaultLoop(contextOf(neverNoRcd));
    expect(neverNoRcdCheck.status).toBe('FAIL');
    expect(neverNoRcdCheck.events[0]?.autoFixRemedy).toContain('UND einen FI');

    // 7. NET-004: Direkte Verbindung zweier AC-Quellen (finding.kind === 'source')
    const directSourceBackfeed: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1200 }),
      ],
      edges: [
        fixtureEdge('e-src', 'shore1', 'plus', 'inv1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    const srcBackfeedCheck = checkAcBackfeed(contextOf(directSourceBackfeed));
    expect(srcBackfeedCheck.status).toBe('FAIL');
    expect(srcBackfeedCheck.events.some((e) => e.message.includes('230-V-Quelle'))).toBe(true);

    // 8. RCD-002: Wechselrichter ohne angeschlossene AC-Last (islandLoads.length === 0)
    //    sowie integrierter FI ohne Typangabe (integratedType === null)
    const idleInverterPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', capacity: 200 }),
        fixtureNode('inv-idle', 'inverter', { label: 'WR Leer', continuousPower: 1200, hasRcd: true }),
      ],
      edges: [
        fixtureEdge('e-dc', 'bat1', 'plus', 'inv-idle', 'plus', {
          crossSection: 25,
          length: 1,
          fuseSize: 150,
        }),
      ],
    };
    expect(checkRcdType(contextOf(idleInverterPlan)).status).toBe('PASS');

    const unknownIntegratedTypeBase = islandWith({ neutralEarthBond: 'always', hasRcd: true });
    const unknownIntegratedTypePlan: FixturePlan = {
      nodes: unknownIntegratedTypeBase.nodes,
      edges: unknownIntegratedTypeBase.edges.map((e) => ({
        ...e,
        data: { ...e.data, acProtection: undefined },
      })),
    };
    const unknownTypeCheck = checkRcdType(contextOf(unknownIntegratedTypePlan));
    expect(unknownTypeCheck.status).toBe('UNPROVABLE');
    expect(unknownTypeCheck.events[0]?.message).toContain('integrierter FI ohne Typangabe');

    // 9. RCD-003: Durchgeschleifter Verbraucher (isLoad-Abbruch) + unverbundener Verbraucher (not_applicable)
    const chainedConsumerPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('c1', 'consumer230v', { label: 'Steckdose 1', watts: 500 }),
        fixtureNode('c2', 'consumer230v', { label: 'Steckdose 2', watts: 500 }),
        fixtureNode('c-unconnected', 'consumer230v', { label: 'Lose Steckdose', watts: 200 }),
      ],
      edges: [
        fixtureEdge('e1', 'shore1', 'plus', 'c1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', poles: 2 },
        }),
        fixtureEdge('e2', 'c1', 'plus', 'c2', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    expect(checkRcdPosition(contextOf(chainedConsumerPlan)).status).toBe('PASS');

    // 10. RCD-005: AC-Kante mit DC-Sicherung (device.type === 'fuse') sowie fail ohne breakingCapacityKA
    const rcd005EdgeCases: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('c1', 'consumer230v', { label: 'Heizlüfter', watts: 2000 }),
        fixtureNode('c2', 'consumer230v', { label: 'Kaffeemaschine', watts: 1200 }),
      ],
      edges: [
        fixtureEdge('e-fuse-ac', 'shore1', 'plus', 'c1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 20,
          fuseType: 'ato',
        }),
        fixtureEdge('e-fail-no-bk', 'shore1', 'plus', 'c2', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 120,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'C', poles: 2 },
        }),
      ],
    };
    const rcd005Check = checkLoopImpedance(contextOf(rcd005EdgeCases));
    expect(rcd005Check.status).toBe('FAIL');
    expect(
      rcd005Check.events.some((e) => e.entity.id === 'e-fail-no-bk' && e.severity === 'CRITICAL_SAFETY')
    ).toBe(true);

    // 11. RCD-005 mit fehlender Länge und fehlendem Querschnitt (L829, L830)
    const rcd005MissingGeom: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('c1', 'consumer230v', { label: 'Steckdose', watts: 1000 }),
      ],
      edges: [
        fixtureEdge('e-no-geom', 'shore1', 'plus', 'c1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: undefined,
          length: undefined,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', poles: 2 },
        }),
      ],
    };
    expect(checkLoopImpedance(contextOf(rcd005MissingGeom)).status).toBe('UNPROVABLE');

    // 12. NET-002 ohne deklarierte Netzform (L1047) & NET-003 mit Kabel-FI bei hasRcd=false (L1161)
    const noFormShore: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom ohne Netzform' }),
        fixtureNode('c1', 'consumer230v', { label: 'Steckdose', watts: 500 }),
      ],
      edges: [
        fixtureEdge('e1', 'shore1', 'plus', 'c1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    expect(checkPenForbidden(contextOf(noFormShore)).status).toBe('UNPROVABLE');

    const islandCableRcdPlan = islandWith({ neutralEarthBond: 'always', hasRcd: false });
    const islandCableRcdCtx = contextOf(islandCableRcdPlan);
    const invAcOut = islandCableRcdPlan.edges.find((e) => e.source === 'inv1')!;
    addRcd(islandCableRcdCtx, invAcOut.id, 0.03, 'B');
    expect(checkIslandFaultLoop(islandCableRcdCtx).status).toBe('PASS');

    // 13. RCD-002: Wechselrichter mit AC-Kante an Verteiler ohne Lasten (islandLoads.length === 0, L582)
    const acBusOnlyPlan: FixturePlan = {
      nodes: [
        fixtureNode('inv1', 'inverter', { label: 'WR', continuousPower: 1200, hasRcd: true }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
      ],
      edges: [
        fixtureEdge('e-ac', 'inv1', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    expect(checkRcdType(contextOf(acBusOnlyPlan)).status).toBe('PASS');
  });
});

describe('lib/verify/protection — ATS-Isolation für RCD-002 und NET-002', () => {
  const rcdA = {
    kind: 'rcbo' as const,
    residualType: 'A' as const,
    characteristic: 'B' as const,
    poles: 2 as const,
  };
  const rcdB = {
    kind: 'rcbo' as const,
    residualType: 'B' as const,
    characteristic: 'B' as const,
    poles: 2 as const,
  };

  it('verriegelte ATS isoliert Landstrom-Typ-A-FI und acBatteryCharger von RCD-002 und NET-002', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('chg1', 'acBatteryCharger', { label: 'Landstrom-Lader', amps: 20 }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 1500,
          neutralEarthBond: 'dynamic',
          hasRcd: false,
        }),
        fixtureNode('ats1', 'transferSwitch', { label: 'ATS', transferSwitchAmps: 16, interlocked: true }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose 1', watts: 800 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: rcdA,
        }),
        fixtureEdge('e-shore-chg', 'shore1', 'plus', 'chg1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: rcdA,
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: rcdB,
        }),
        fixtureEdge('e-ats-load1', 'ats1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
      ],
    };

    const ctx = contextOf(plan);
    const rcdTypeCheck = checkRcdType(ctx);
    expect(rcdTypeCheck.status).toBe('PASS');
    expect(rcdTypeCheck.events).toEqual([]);

    // Nur 1 Verbraucher in der WR-Insel (chg1 hängt am Landstrom, nicht in der Insel) → NET-002 zählt ihn nicht mit.
    const islandCheck = checkIslandFaultLoop(ctx);
    expect(islandCheck.status).toBe('PASS');
    expect(islandCheck.events).toEqual([]);
    expect(islandCheck.evaluatedEntities).toBe(0);
  });

  it('NET-002 akzeptiert einen Landstrom-FI vor der verriegelten ATS NICHT als Insel-FI', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 1500,
          neutralEarthBond: 'dynamic',
          hasRcd: false,
        }),
        fixtureNode('ats1', 'transferSwitch', { label: 'ATS', transferSwitchAmps: 16, interlocked: true }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose 1', watts: 600 }),
        fixtureNode('load2', 'consumer230v', { label: 'Steckdose 2', watts: 600 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: rcdA,
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
        fixtureEdge('e-ats-load1', 'ats1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
        fixtureEdge('e-ats-load2', 'ats1', 'ac_out', 'load2', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
      ],
    };

    const islandCheck = checkIslandFaultLoop(contextOf(plan));
    expect(islandCheck.status).toBe('FAIL');
    expect(islandCheck.events.some((event) => event.severity === 'CRITICAL_SAFETY')).toBe(true);
  });

  it('nicht verriegelte oder unbestimmte transferSwitch umgeht RCD-002 nicht', () => {
    for (const atsData of [
      { label: 'ATS offen', transferSwitchAmps: 16, interlocked: false },
      { label: 'ATS unbekannt', transferSwitchAmps: 16 },
    ]) {
      const plan: FixturePlan = {
        nodes: [
          fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
          fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1500, hasRcd: false }),
          fixtureNode('ats1', 'transferSwitch', atsData),
          fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800 }),
        ],
        edges: [
          fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 2,
            fuseSize: 16,
            acProtection: rcdA,
          }),
          fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 2,
            fuseSize: 16,
            acProtection: rcdB,
          }),
          fixtureEdge('e-ats-load1', 'ats1', 'ac_out', 'load1', 'plus', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 2,
            fuseSize: 16,
          }),
        ],
      };

      const rcdTypeCheck = checkRcdType(contextOf(plan));
      expect(rcdTypeCheck.status).toBe('UNPROVABLE');
      expect(rcdTypeCheck.events.some((event) => event.kind === 'UNVERIFIABLE')).toBe(true);
    }
  });

  it('Kombi-Wechselrichter startet Insel-Walks nur am AC-Ausgang (role === source) und leakt keinen Landstrom-FI an ac_in', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('mp1', 'inverter', {
          label: 'MultiPlus',
          continuousPower: 1600,
          hasTransferSwitch: true,
          neutralEarthBond: 'dynamic',
          hasRcd: false,
        }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800 }),
      ],
      edges: [
        fixtureEdge('e-shore-in', 'shore1', 'plus', 'mp1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: rcdA,
        }),
        fixtureEdge('e-out-load', 'mp1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: rcdB,
        }),
      ],
    };

    const rcdTypeCheck = checkRcdType(contextOf(plan));
    expect(rcdTypeCheck.status).toBe('PASS');
    expect(rcdTypeCheck.events).toEqual([]);
  });

  it('RCD-005: meldet UNVERIFIABLE (inverter-limited) am batteriegespeisten 2400-W-Powerstation-AC-Ausgang', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('ps1', 'powerstation', {
          label: 'EcoFlow DELTA 2 Max',
          capacityWh: 2048,
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          continuousPower: 2400,
          neutralEarthBond: 'never',
          hasRcd: false,
        }),
        fixtureNode('load1', 'consumer230v', { label: 'Kaffeemaschine', watts: 1200, loadClass: 'II' }),
      ],
      edges: [
        fixtureEdge('e-ps-load', 'ps1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    };

    const loopCheck = checkLoopImpedance(contextOf(plan));
    expect(loopCheck.status).toBe('UNPROVABLE');
    expect(
      loopCheck.events.some(
        (event) =>
          event.ruleId === 'RCD-005-loop-impedance' &&
          event.kind === 'UNVERIFIABLE' &&
          event.entity.id === 'e-ps-load' &&
          event.message.includes('inverter-limited')
      )
    ).toBe(true);
  });
});

describe('lib/verify/protection — ATS-Isolation für RCD-001, RCD-003 und RCD-005', () => {
  const rcdA = {
    kind: 'rcbo' as const,
    residualType: 'A' as const,
    characteristic: 'B' as const,
    breakingCapacityKA: 6,
    poles: 2 as const,
  };
  const rcdB = {
    kind: 'rcbo' as const,
    residualType: 'B' as const,
    characteristic: 'B' as const,
    breakingCapacityKA: 6,
    poles: 2 as const,
  };
  const mcbB = {
    kind: 'mcb' as const,
    characteristic: 'B' as const,
    breakingCapacityKA: 6,
    poles: 2 as const,
  };

  function dualSourceAtsPlan(
    atsData: Record<string, unknown>,
    options: { inverterSideRcd?: boolean } = {}
  ): FixturePlan {
    return {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S', hasRcd: false }),
        fixtureNode('fi', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('shoreLoad', 'consumer230v', { label: 'Heizlüfter', watts: 2000 }),
        fixtureNode('chg1', 'acBatteryCharger', { label: 'AC-Lader', amps: 20 }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 1000,
          neutralEarthBond: 'dynamic',
          hasRcd: false,
        }),
        fixtureNode('ats1', 'transferSwitch', atsData),
        fixtureNode('islandLoad', 'consumer230v', { label: 'Steckdose Insel', watts: 500 }),
      ],
      edges: [
        fixtureEdge('e-shore-fi', 'shore1', 'plus', 'fi', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: rcdA,
        }),
        fixtureEdge('e-fi-shoreLoad', 'fi', 'plus', 'shoreLoad', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: mcbB,
        }),
        fixtureEdge('e-fi-chg', 'fi', 'plus', 'chg1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: mcbB,
        }),
        fixtureEdge('e-fi-ats', 'fi', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          ...(options.inverterSideRcd ? { acProtection: rcdB } : {}),
        }),
        fixtureEdge('e-ats-island', 'ats1', 'ac_out', 'islandLoad', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          ...(options.inverterSideRcd ? {} : { acProtection: rcdB }),
        }),
      ],
    };
  }

  it('verriegelte ATS verhindert Phantompfade über ac_shore_in ↔ ac_inv_in für RCD-001, RCD-003 und RCD-005', () => {
    const ctx = contextOf(dualSourceAtsPlan({ label: 'ATS', transferSwitchAmps: 16, interlocked: true }));

    // Landstrom-Last und AC-Lader sehen nur Landstrom, niemals den Wechselrichter.
    const chains = analyseAcProtectionChains(ctx);
    const shoreLoadChain = chains.find((c) => c.consumerId === 'shoreLoad');
    expect(shoreLoadChain?.status).toBe('satisfied');
    expect(shoreLoadChain?.paths.every((p) => !p.nodeIds.includes('inv1'))).toBe(true);

    const chgChain = chains.find((c) => c.consumerId === 'chg1');
    expect(chgChain?.status).toBe('satisfied');
    expect(chgChain?.paths.every((p) => !p.nodeIds.includes('inv1'))).toBe(true);

    // Insel-Last hinter ac_out sieht weiterhin beide Quellen (Landstrom und WR).
    const islandChain = chains.find((c) => c.consumerId === 'islandLoad');
    expect(islandChain?.status).toBe('satisfied');
    expect(islandChain?.paths.some((p) => p.nodeIds.includes('shore1'))).toBe(true);
    expect(islandChain?.paths.some((p) => p.nodeIds.includes('inv1'))).toBe(true);

    expect(checkRcdCoverage(ctx).status).toBe('PASS');
    expect(checkRcdPosition(ctx).status).toBe('PASS');

    // RCD-005 auf e-fi-shoreLoad darf nicht wegen eines Phantompfads zu inv1 UNPROVABLE werden.
    const loopCheck = checkLoopImpedance(ctx);
    const shoreLoadLoopEvents = loopCheck.events.filter((e) => e.entity.id === 'e-fi-shoreLoad');
    expect(shoreLoadLoopEvents).toEqual([]);
  });

  it('prüft Insel-Last hinter ac_out weiterhin gegen ungeschützte WR-Speisung (RCD-001/RCD-003)', () => {
    const plan = dualSourceAtsPlan({ label: 'ATS', transferSwitchAmps: 16, interlocked: true });
    // Entferne den FI hinter der ATS: islandLoad ist nun ab inv1 ungeschützt, shoreLoad bleibt geschützt.
    const unprotectedIslandPlan: FixturePlan = {
      nodes: plan.nodes,
      edges: plan.edges.map((edge) =>
        edge.id === 'e-ats-island'
          ? fixtureEdge('e-ats-island', 'ats1', 'ac_out', 'islandLoad', 'plus', {
              edgeDomain: 'AC_230V',
              crossSection: 2.5,
              length: 2,
              fuseSize: 16,
            })
          : edge
      ),
    };
    const ctx = contextOf(unprotectedIslandPlan);
    const rcd001 = checkRcdCoverage(ctx);
    expect(rcd001.status).toBe('FAIL');
    expect(rcd001.events.map((e) => e.entity.id)).toEqual(['islandLoad']);

    const rcd003 = checkRcdPosition(ctx);
    expect(rcd003.status).toBe('FAIL');
    expect(rcd003.events.map((e) => e.entity.id)).toEqual(['islandLoad']);
  });

  it('behält bei nicht verriegelter oder unkonfigurierter ATS konservative Kopplung für RCD-001, RCD-003 und RCD-005', () => {
    for (const atsData of [
      { label: 'ATS offen', transferSwitchAmps: 16, interlocked: false },
      { label: 'ATS unkonfiguriert', transferSwitchAmps: 16 },
    ]) {
      const ctx = contextOf(dualSourceAtsPlan(atsData));
      const rcd001 = checkRcdCoverage(ctx);
      expect(rcd001.status).toBe('FAIL');
      expect(rcd001.events.some((e) => e.entity.id === 'shoreLoad' && e.severity === 'CRITICAL_SAFETY')).toBe(
        true
      );

      const rcd003 = checkRcdPosition(ctx);
      expect(rcd003.status).toBe('FAIL');
      expect(rcd003.events.some((e) => e.entity.id === 'shoreLoad' && e.severity === 'CRITICAL_SAFETY')).toBe(
        true
      );

      const loopCheck = checkLoopImpedance(ctx);
      expect(
        loopCheck.events.some((e) => e.entity.id === 'e-fi-shoreLoad' && e.kind === 'UNVERIFIABLE')
      ).toBe(true);
    }
  });
});

describe('lib/verify/protection — RCD-005 Multi-Quellen-Ranking, Tie-Breaker und ATS-Port-Grenzen', () => {
  it('RCD-005: wählt strengstes Verdikt über mehrere AC-Quellen inkl. prospectiveIkA- und zsEstimateOhm-Tie-Breakern', () => {
    // 1) Zwei Landstromquellen mit unterschiedlichem prospectiveIkA -> beide breaking-capacity-fail,
    //    Tie-Breaker wählt das höhere I_k (sowohl aufsteigend als auch absteigend)
    const makeBreakingTiePlan = (ik1: number, ik2: number): FixturePlan => ({
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom A',
          systemForm: 'TN-S',
          prospectiveIkA: ik1,
        }),
        fixtureNode('shore2', 'shorePower', {
          label: 'Landstrom B',
          systemForm: 'TN-S',
          prospectiveIkA: ik2,
        }),
        fixtureNode('bus', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('sock', 'consumer230v', { label: 'Steckdose', watts: 1000 }),
      ],
      edges: [
        fixtureEdge('e-s1', 'shore1', 'plus', 'bus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
        }),
        fixtureEdge('e-s2', 'shore2', 'plus', 'bus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
        }),
        fixtureEdge('e-load', 'bus', 'plus', 'sock', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 0.1, poles: 2 },
        }),
      ],
    });
    const bkAsc = checkLoopImpedance(contextOf(makeBreakingTiePlan(800, 2000)));
    const bkDesc = checkLoopImpedance(contextOf(makeBreakingTiePlan(2000, 800)));
    expect(bkAsc.status).toBe('FAIL');
    expect(bkDesc.status).toBe('FAIL');

    // 2) Zwei Landstromquellen mit unterschiedlicher Zuleitungslänge -> beide fail,
    //    Tie-Breaker wählt das höhere zsEstimateOhm
    const makeFailZsTiePlan = (len1: number, len2: number): FixturePlan => ({
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom A', systemForm: 'TN-S' }),
        fixtureNode('shore2', 'shorePower', { label: 'Landstrom B', systemForm: 'TN-S' }),
        fixtureNode('bus', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('sock', 'consumer230v', { label: 'Steckdose', watts: 1000 }),
      ],
      edges: [
        fixtureEdge('e-s1', 'shore1', 'plus', 'bus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: len1,
        }),
        fixtureEdge('e-s2', 'shore2', 'plus', 'bus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: len2,
        }),
        fixtureEdge('e-load', 'bus', 'plus', 'sock', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 80,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'C', poles: 2 },
        }),
      ],
    });
    expect(checkLoopImpedance(contextOf(makeFailZsTiePlan(20, 60))).status).toBe('FAIL');
    expect(checkLoopImpedance(contextOf(makeFailZsTiePlan(60, 20))).status).toBe('FAIL');

    // 3) Zwei Landstromquellen im Borderline-Bereich (Z_s zwischen Z_s,max und U0/Ia) -> Borderline-Tie-Breaker
    //    MCB B16: Ia = 80 A -> U0/Ia = 2.875 Ω, Zs_max = 1.917 Ω. Upstream 0.8 Ω + Leitung ~1.5 Ω -> 2.3 Ω (borderline)
    const makeBorderlineTiePlan = (len1: number, len2: number): FixturePlan => ({
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom A', systemForm: 'TN-S' }),
        fixtureNode('shore2', 'shorePower', { label: 'Landstrom B', systemForm: 'TN-S' }),
        fixtureNode('bus', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('sock', 'consumer230v', { label: 'Steckdose', watts: 1000 }),
      ],
      edges: [
        fixtureEdge('e-s1', 'shore1', 'plus', 'bus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: len1,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-s2', 'shore2', 'plus', 'bus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: len2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-load', 'bus', 'plus', 'sock', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 120,
          fuseSize: 6,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    });
    const borderCheck = checkLoopImpedance(contextOf(makeBorderlineTiePlan(6, 12)));
    expect(borderCheck.status).toBe('UNPROVABLE');

    // 4) Rang-Vergleich: rcd-covered (1) vs ok-with-assumption (0) und inverter-limited (4) vs ok-with-assumption (0)
    const mixedRankPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom A', systemForm: 'TN-S' }),
        fixtureNode('shore2', 'shorePower', { label: 'Landstrom B', systemForm: 'TN-S' }),
        fixtureNode('bus', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('sock', 'consumer230v', { label: 'Steckdose', watts: 1000 }),
      ],
      edges: [
        fixtureEdge('e-s1', 'shore1', 'plus', 'bus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', residualType: 'A', poles: 2 },
        }),
        fixtureEdge('e-s2', 'shore2', 'plus', 'bus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-load', 'bus', 'plus', 'sock', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 120,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'C', poles: 2 },
        }),
      ],
    };
    // Ein Pfad hat RCD (rcd-covered, Rang 1), der andere nicht (fail, Rang 5) -> fail gewinnt!
    expect(checkLoopImpedance(contextOf(mixedRankPlan)).status).toBe('FAIL');

    // Zwei Pfade: beide ok-with-assumption (Rang 0 vs Rang 0 -> isStricterAcAssessment liefert false)
    const dualOkPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom A', systemForm: 'TN-S' }),
        fixtureNode('shore2', 'shorePower', { label: 'Landstrom B', systemForm: 'TN-S' }),
        fixtureNode('bus', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('sock', 'consumer230v', { label: 'Steckdose', watts: 1000 }),
      ],
      edges: [
        fixtureEdge('e-s1', 'shore1', 'plus', 'bus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-s2', 'shore2', 'plus', 'bus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-load', 'bus', 'plus', 'sock', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    };
    expect(checkLoopImpedance(contextOf(dualOkPlan)).status).toBe('PASS');

    // Zwei Pfade mit fehlender Länge (not-modeled, Rang 2 vs Rang 2)
    const dualNotModeledPlan: FixturePlan = {
      ...dualOkPlan,
      edges: dualOkPlan.edges.map((e) =>
        e.id === 'e-load'
          ? fixtureEdge('e-load', 'bus', 'plus', 'sock', 'plus', {
              edgeDomain: 'AC_230V',
              crossSection: 2.5,
              length: undefined,
              fuseSize: 16,
              acProtection: { kind: 'mcb', characteristic: 'B', poles: 2 },
            })
          : e
      ),
    };
    expect(checkLoopImpedance(contextOf(dualNotModeledPlan)).status).toBe('UNPROVABLE');
  });

  it('walkAcPorts: verriegelte ATS blockiert Querverbindung ac_inv_in ↔ ac_shore_in auch bei Rückschleife über ac_out', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('inv1', 'inverter', {
          label: 'WR',
          continuousPower: 1500,
          neutralEarthBond: 'always',
          hasRcd: false,
        }),
        fixtureNode('ats1', 'transferSwitch', { label: 'ATS', transferSwitchAmps: 16, interlocked: true }),
        fixtureNode('bus', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('sock1', 'consumer230v', { label: 'Steckdose 1', watts: 500 }),
        fixtureNode('sock2', 'consumer230v', { label: 'Steckdose 2', watts: 500 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', residualType: 'A', poles: 2 },
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', residualType: 'B', poles: 2 },
        }),
        fixtureEdge('e-ats-bus', 'ats1', 'ac_out', 'bus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-bus-s1', 'bus', 'plus', 'sock1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-bus-s2', 'bus', 'plus', 'sock2', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    const ctx = contextOf(plan);
    expect(checkRcdType(ctx).status).toBe('PASS');
    expect(checkIslandFaultLoop(ctx).status).toBe('PASS');
  });

  it('checkLoopImpedance wählt das strengste Urteil über mehrere AC-Quellen und deckt isolierte AC-Kante ab', () => {
    // 1) Zwei Landstromquellen mit unterschiedlichem prospektivem Kurzschlussstrom (breaking-capacity-fail Vergleich)
    const multiSupplyPlan = {
      nodes: [
        fixtureNode('s1', 'shorePower', {
          label: 'Landstrom 1',
          hasRcd: true,
          rcdType: 'A',
          prospectiveIkA: 8000,
        }),
        fixtureNode('s2', 'shorePower', {
          label: 'Landstrom 2',
          hasRcd: true,
          rcdType: 'A',
          prospectiveIkA: 12000,
        }),
        fixtureNode('bus', 'busbar', { label: 'AC Verteiler', role: 'positive', rating: 63 }),
        fixtureNode('c1', 'consumer230v', { label: 'Verbraucher', watts: 1000 }),
      ],
      edges: [
        fixtureEdge('e-s1', 's1', 'ac_out', 'bus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-s2', 's2', 'ac_out', 'bus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-c1', 'bus', 'plus', 'c1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 60,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    };
    const multiResult = checkLoopImpedance(contextOf(multiSupplyPlan));
    expect(multiResult.status).toBe('FAIL');

    // 2) Isolierte AC-Kante ohne AC-Quelle im Plan -> Fallback-Pfad in checkLoopImpedance
    const isolatedAcPlan = {
      nodes: [
        fixtureNode('c1', 'consumer230v', { label: 'Steckdose 1', watts: 500 }),
        fixtureNode('c2', 'consumer230v', { label: 'Steckdose 2', watts: 500 }),
      ],
      edges: [
        fixtureEdge('e-iso', 'c1', 'ac_in', 'c2', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 3,
          fuseSize: 16,
        }),
      ],
    };
    const isoResult = checkLoopImpedance(contextOf(isolatedAcPlan));
    expect(isoResult.evaluatedEntities).toBeGreaterThanOrEqual(1);

    // 3) Verriegelte Netzvorrangschaltung (interlocked: true) mit Landstrom + Wechselrichter
    //    sowie unterschiedliche Kurzschlussströme (prospectiveIkA) für isStricterAcAssessment
    const atsPlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom',
          rating: 16,
          hasRcd: true,
          prospectiveIkA: 8000,
        }),
        fixtureNode('inv1', 'inverter', {
          label: 'WR',
          continuousPower: 2000,
          hasRcd: true,
          prospectiveIkA: 10000,
        }),
        fixtureNode('ats1', 'transferSwitch', {
          label: 'NVS',
          rating: 16,
          interlocked: true,
        }),
        fixtureNode('c1', 'consumer230v', { label: 'Steckdose', watts: 1000 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'ac_out', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'ac_out', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-ats-c1', 'ats1', 'ac_out', 'c1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 1.5,
          length: 5,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 4.5, poles: 2 },
        }),
      ],
    };
    const atsCtx = contextOf(atsPlan);
    expect(checkRcdCoverage(atsCtx).status).toBe('PASS');
    const atsLoop = checkLoopImpedance(atsCtx);
    expect(atsLoop.status).toBe('FAIL');

    // 4) islandHasRcd: Insel-Wechselrichter ohne AC-Ausgangskanten (outputPorts.length === 0)
    const bareInverterPlan = {
      nodes: [
        fixtureNode('inv-bare', 'inverter', {
          label: 'WR ohne AC-Kabel',
          continuousPower: 1200,
          neutralEarthBond: 'always',
          hasRcd: false,
        }),
        fixtureNode('ac-orphan', 'consumer230v', { label: 'Steckdose', watts: 300 }),
      ],
      edges: [],
    };
    expect(checkIslandFaultLoop(contextOf(bareInverterPlan)).status).toBe('PASS');

    // 5) 230-V-Verbraucher ohne jegliche AC-Quelle im Plan -> sourceIds.size === 0 in evaluateAcProtectionChains
    const sourcelessAcPlan = {
      nodes: [fixtureNode('c-alone', 'consumer230v', { label: 'Steckdose allein', watts: 300 })],
      edges: [],
    };
    expect(checkRcdCoverage(contextOf(sourcelessAcPlan)).status).toBe('PASS');

    // 6) 2-Hop-Pfad mit 100-mA-FI auf der Zuleitung und ohne FI auf dem Abgang -> overLimitEdgeIds.has(edgeId) false
    const twoHopOverLimitPlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: false }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('c1', 'consumer230v', { label: 'Steckdose', watts: 500 }),
      ],
      edges: [
        fixtureEdge('e-up', 'shore1', 'ac_out', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
        fixtureEdge('e-down', 'bus1', 'plus', 'c1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
      ],
    };
    const twoHopCtx = contextOf(twoHopOverLimitPlan);
    addRcd(twoHopCtx, 'e-up', 0.1, 'A');
    expect(checkRcdCoverage(twoHopCtx).status).toBe('FAIL');

    // 7) 3-Hop-Kaskade mit zwei vorgeschalteten FIs ohne bekannte Kabellänge -> distanceFromStartM === null Tie-Breaker
    const unknownLenCascadePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: false }),
        fixtureNode('bus1', 'busbar', { label: 'Verteiler 1' }),
        fixtureNode('bus2', 'busbar', { label: 'Verteiler 2' }),
        fixtureNode('c1', 'consumer230v', { label: 'Steckdose', watts: 500 }),
      ],
      edges: [
        fixtureEdge('e-u1', 'shore1', 'ac_out', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: null as unknown as number,
          fuseSize: 16,
        }),
        fixtureEdge('e-u2', 'bus1', 'plus', 'bus2', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: null as unknown as number,
          fuseSize: 16,
        }),
        fixtureEdge('e-d', 'bus2', 'plus', 'c1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
      ],
    };
    const cascadeCtx = contextOf(unknownLenCascadePlan);
    addRcd(cascadeCtx, 'e-u1', 0.03, 'A');
    addRcd(cascadeCtx, 'e-u2', 0.03, 'A');
    addRcd(cascadeCtx, 'e-d', 0.03, 'A');
    expect(checkRcdSelectivity(cascadeCtx).status).toBe('FAIL');

    // 8) islandHasRcd: 2-Hop-Insel (Inverter -> e-rcd mit 30 mA FI -> Busbar -> e-load ohne FI -> Verbraucher)
    const twoHopIslandPlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Bat', role: 'house', capacity: 100 }),
        fixtureNode('inv1', 'inverter', {
          label: 'WR Insel',
          continuousPower: 1500,
          neutralEarthBond: 'always',
          hasRcd: false,
        }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('c1', 'consumer230v', { label: 'Steckdose 1', watts: 400 }),
        fixtureNode('c2', 'consumer230v', { label: 'Steckdose 2', watts: 400 }),
      ],
      edges: [
        fixtureEdge('e-dc', 'bat1', 'plus', 'inv1', 'plus', { crossSection: 35, length: 1, fuseSize: 150 }),
        fixtureEdge('e-rcd', 'inv1', 'ac_out', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
        fixtureEdge('e-load', 'bus1', 'plus', 'c1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
        fixtureEdge('e-load2', 'bus1', 'plus', 'c2', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
      ],
    };
    const twoHopIslandCtx = contextOf(twoHopIslandPlan);
    addRcd(twoHopIslandCtx, 'e-rcd', 0.03, 'B');
    expect(checkIslandFaultLoop(twoHopIslandCtx).status).toBe('PASS');

    // 9) RCD-004 (checkSupplyOcp): Einspeiseleitung mit reiner Schmelzsicherung (device.type === 'fuse') -> L872
    const fuseOnlyShorePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', rating: 16 }),
        fixtureNode('c1', 'consumer230v', { label: 'Steckdose', watts: 500 }),
      ],
      edges: [
        fixtureEdge('e-fuse-ac', 'shore1', 'ac_out', 'c1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
        }),
      ],
    };
    const fuseOnlyCtx = contextOf(fuseOnlyShorePlan);
    const fuseAcCable = fuseOnlyCtx.graph.cableById.get('e-fuse-ac')!;
    (fuseAcCable.protections as Array<unknown>).push({
      device: {
        type: 'fuse',
        ratedCurrentA: 16,
        characteristic: 'gG',
        breakingCapacityA: null,
        voltageRatingV: null,
        i2A: null,
      },
      host: 'edge',
      hostId: 'e-fuse-ac',
      positionFromSourceM: 0,
      assumedAtSource: true,
    });
    expect(checkTwoPoleSwitching(fuseOnlyCtx).status).toBe('UNPROVABLE');
  });
});

describe('lib/verify/protection — RCD-005 Endpunkt-agnostische Suche und Kombi-Wechselrichter-Durchschleifung', () => {
  it('liefert identische RCD-005-Verdikte für vorwärts und rückwärts gezeichnete AC-Leitungen (Landstrom 10 kA, WR 1500 W, Abzweig hinter 25-m-Zuleitung)', () => {
    const expectSameRcd005 = (forward: FixturePlan, reversed: FixturePlan, edgeId: string): void => {
      const fwd = checkLoopImpedance(contextOf(forward));
      const rev = checkLoopImpedance(contextOf(reversed));
      expect(rev.status).toBe(fwd.status);
      const fwdEvent = fwd.events.find((event) => event.entity.id === edgeId);
      const revEvent = rev.events.find((event) => event.entity.id === edgeId);
      expect(fwdEvent).toBeDefined();
      expect(revEvent).toBeDefined();
      expect(revEvent?.kind).toBe(fwdEvent?.kind);
      expect(revEvent?.severity).toBe(fwdEvent?.severity);
      expect(revEvent?.calculatedValue).toBe(fwdEvent?.calculatedValue);
      expect(revEvent?.allowedLimit).toBe(fwdEvent?.allowedLimit);
      expect(revEvent?.unit).toBe(fwdEvent?.unit);
    };

    // 1. Landstrom 10 kA mit B16 6 kA MCB (breaking-capacity-fail)
    const shoreNodes = [
      fixtureNode('shore1', 'shorePower', {
        label: 'Landstrom 10 kA',
        systemForm: 'TN-S',
        prospectiveIkA: 10000,
      }),
      fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 1000 }),
    ];
    const shoreEdgeData = {
      edgeDomain: 'AC_230V' as const,
      crossSection: 2.5,
      length: 2,
      fuseSize: 16,
      acProtection: { kind: 'mcb' as const, characteristic: 'B' as const, breakingCapacityKA: 6 },
    };
    const shoreFwd: FixturePlan = {
      nodes: shoreNodes,
      edges: [fixtureEdge('e-shore', 'shore1', 'plus', 'load1', 'plus', shoreEdgeData)],
    };
    const shoreRev: FixturePlan = {
      nodes: shoreNodes,
      edges: [fixtureEdge('e-shore', 'load1', 'plus', 'shore1', 'plus', shoreEdgeData)],
    };
    expectSameRcd005(shoreFwd, shoreRev, 'e-shore');
    const shoreRevCheck = checkLoopImpedance(contextOf(shoreRev));
    expect(shoreRevCheck.status).toBe('FAIL');
    expect(shoreRevCheck.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(shoreRevCheck.events[0]?.calculatedValue).toBe(10000);
    expect(shoreRevCheck.events[0]?.allowedLimit).toBe(6000);

    // 2. Wechselrichter 1500 W mit B16 6 kA RCBO (inverter-limited -> UNVERIFIABLE)
    const invNodes = [
      fixtureNode('inv1', 'inverter', { label: 'WR 1500W', continuousPower: 1500 }),
      fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800 }),
    ];
    const invEdgeData = {
      edgeDomain: 'AC_230V' as const,
      crossSection: 2.5,
      length: 2,
      fuseSize: 16,
      acProtection: {
        kind: 'rcbo' as const,
        characteristic: 'B' as const,
        breakingCapacityKA: 6,
        residualType: 'B' as const,
        poles: 2 as const,
      },
    };
    const invFwd: FixturePlan = {
      nodes: invNodes,
      edges: [fixtureEdge('e-inv', 'inv1', 'plus', 'load1', 'plus', invEdgeData)],
    };
    const invRev: FixturePlan = {
      nodes: invNodes,
      edges: [fixtureEdge('e-inv', 'load1', 'plus', 'inv1', 'plus', invEdgeData)],
    };
    expectSameRcd005(invFwd, invRev, 'e-inv');
    const invRevCheck = checkLoopImpedance(contextOf(invRev));
    expect(invRevCheck.status).toBe('UNPROVABLE');
    expect(invRevCheck.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(invRevCheck.events[0]?.message).toContain('inverter-limited');

    // 3. Abzweig hinter 25 m 1,5 mm² Zuleitung mit C16 6 kA MCB (loop impedance fail)
    const feederNodes = [
      fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
      fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
      fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 1000 }),
    ];
    const feederEdge = fixtureEdge('e-feeder', 'shore1', 'plus', 'bus1', 'plus', {
      edgeDomain: 'AC_230V',
      crossSection: 1.5,
      length: 25,
      fuseSize: 16,
      acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
    });
    const branchData = {
      edgeDomain: 'AC_230V' as const,
      crossSection: 2.5,
      length: 2,
      fuseSize: 16,
      acProtection: { kind: 'mcb' as const, characteristic: 'C' as const, breakingCapacityKA: 6 },
    };
    const branchFwd: FixturePlan = {
      nodes: feederNodes,
      edges: [feederEdge, fixtureEdge('e-branch', 'bus1', 'plus', 'load1', 'plus', branchData)],
    };
    const branchRev: FixturePlan = {
      nodes: feederNodes,
      edges: [feederEdge, fixtureEdge('e-branch', 'load1', 'plus', 'bus1', 'plus', branchData)],
    };
    expectSameRcd005(branchFwd, branchRev, 'e-branch');
    const branchRevCheck = checkLoopImpedance(contextOf(branchRev));
    expect(branchRevCheck.status).toBe('FAIL');
    const branchRevEvent = branchRevCheck.events.find((event) => event.entity.id === 'e-branch');
    expect(branchRevEvent?.kind).toBe('VIOLATION');
    expect(branchRevEvent?.severity).toBe('CRITICAL_SAFETY');
  });

  it('Kombi-Wechselrichter (hasTransferSwitch: true): prüft nachgelagerte Kante gegen Insel- UND Landstrom-Durchschleifbetrieb und wertet ac_in nur gegen Landstrom', () => {
    const buildCombiPlan = (params: {
      shoreProspectiveIkA?: number;
      hasTransferSwitch: boolean;
      reverseInput?: boolean;
      reverseOutput?: boolean;
      inputBreakingKA?: number;
      converterType?: 'inverter' | 'powerstation';
    }): FixturePlan => {
      const converterNode =
        params.converterType === 'powerstation'
          ? fixtureNode('mp1', 'powerstation', {
              label: 'Powerstation Combi',
              capacityWh: 2048,
              chemistry: 'LiFePO4',
              nominalVoltage: 12.8,
              continuousPower: 2000,
              hasTransferSwitch: params.hasTransferSwitch,
              neutralEarthBond: 'dynamic',
            })
          : fixtureNode('mp1', 'inverter', {
              label: 'MultiPlus',
              continuousPower: 1600,
              hasTransferSwitch: params.hasTransferSwitch,
              neutralEarthBond: 'dynamic',
            });
      const outHandle = params.converterType === 'powerstation' ? 'ac_out' : 'plus';
      const inEdgeData = {
        edgeDomain: 'AC_230V' as const,
        crossSection: 2.5,
        length: 2,
        fuseSize: 16,
        acProtection: {
          kind: 'mcb' as const,
          characteristic: 'B' as const,
          breakingCapacityKA: params.inputBreakingKA ?? 10,
        },
      };
      const outEdgeData = {
        edgeDomain: 'AC_230V' as const,
        crossSection: 2.5,
        length: 2,
        fuseSize: 16,
        acProtection: { kind: 'mcb' as const, characteristic: 'B' as const, breakingCapacityKA: 6 },
      };
      return {
        nodes: [
          fixtureNode('shore1', 'shorePower', {
            label: 'Landstrom',
            systemForm: 'TN-S',
            ...(params.shoreProspectiveIkA !== undefined
              ? { prospectiveIkA: params.shoreProspectiveIkA }
              : {}),
          }),
          converterNode,
          fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800 }),
        ],
        edges: [
          params.reverseInput
            ? fixtureEdge('e-in', 'mp1', 'ac_in', 'shore1', 'plus', inEdgeData)
            : fixtureEdge('e-in', 'shore1', 'plus', 'mp1', 'ac_in', inEdgeData),
          params.reverseOutput
            ? fixtureEdge('e-out', 'load1', 'plus', 'mp1', outHandle, outEdgeData)
            : fixtureEdge('e-out', 'mp1', outHandle, 'load1', 'plus', outEdgeData),
        ],
      };
    };

    // 1. 10 kA Landstrom + hasTransferSwitch: true -> e-out (6 kA MCB) meldet CRITICAL_SAFETY breaking-capacity-fail
    for (const reverseOutput of [false, true]) {
      for (const converterType of ['inverter', 'powerstation'] as const) {
        const check = checkLoopImpedance(
          contextOf(
            buildCombiPlan({
              shoreProspectiveIkA: 10000,
              hasTransferSwitch: true,
              reverseOutput,
              converterType,
            })
          )
        );
        expect(check.status).toBe('FAIL');
        const outEvent = check.events.find((event) => event.entity.id === 'e-out');
        expect(outEvent?.kind).toBe('VIOLATION');
        expect(outEvent?.severity).toBe('CRITICAL_SAFETY');
        expect(outEvent?.calculatedValue).toBe(10000);
        expect(outEvent?.allowedLimit).toBe(6000);
        // e-in mit 10 kA MCB besteht gegen 10 kA Landstrom und wird NICHT als inverter-limited gewertet
        expect(check.events.some((event) => event.entity.id === 'e-in')).toBe(false);
      }
    }

    // 2. Normaler Landstrom (ohne I_k-Fehler) + hasTransferSwitch: true -> e-out bleibt inverter-limited, e-in besteht (auch rückwärts)
    for (const reverseInput of [false, true]) {
      const check = checkLoopImpedance(
        contextOf(
          buildCombiPlan({
            shoreProspectiveIkA: undefined,
            hasTransferSwitch: true,
            reverseInput,
            inputBreakingKA: 6,
          })
        )
      );
      expect(check.status).toBe('UNPROVABLE');
      expect(check.events.some((event) => event.entity.id === 'e-in')).toBe(false);
      const outEvent = check.events.find((event) => event.entity.id === 'e-out');
      expect(outEvent?.kind).toBe('UNVERIFIABLE');
      expect(outEvent?.message).toContain('inverter-limited');
    }

    // 3. Ohne Transfer-Switch (hasTransferSwitch: false): keine Durchschleifung von 10 kA Landstrom auf e-out
    const noTsCheck = checkLoopImpedance(
      contextOf(
        buildCombiPlan({
          shoreProspectiveIkA: 10000,
          hasTransferSwitch: false,
        })
      )
    );
    expect(noTsCheck.status).toBe('UNPROVABLE');
    const noTsOutEvent = noTsCheck.events.find((event) => event.entity.id === 'e-out');
    expect(noTsOutEvent?.kind).toBe('UNVERIFIABLE');
    expect(noTsOutEvent?.message).toContain('inverter-limited');
  });

  it('analyseAcProtectionChains bleibt bei Kombi-Wechselrichter (hasTransferSwitch: true) für Insel- und Durchschleifpfad präzise', () => {
    const rcdOnInputOnly: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('mp1', 'inverter', {
          label: 'MultiPlus',
          continuousPower: 1600,
          hasTransferSwitch: true,
          hasRcd: false,
        }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800 }),
      ],
      edges: [
        fixtureEdge('e-in', 'shore1', 'plus', 'mp1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', residualType: 'A', poles: 2 },
        }),
        fixtureEdge('e-out', 'mp1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        }),
      ],
    };

    const chainsInputOnly = analyseAcProtectionChains(contextOf(rcdOnInputOnly));
    const chainInputOnly = chainsInputOnly.find((chain) => chain.consumerId === 'load1');
    const mpChainInputOnly = chainsInputOnly.find((chain) => chain.consumerId === 'mp1');
    expect(chainInputOnly?.paths.length).toBe(2);
    expect(chainInputOnly?.rcdPresent).toBe(false);
    expect(chainInputOnly?.status).toBe('violated');
    expect(chainInputOnly?.exampleUnprotectedPath).toEqual(['load1', 'mp1']);
    expect(mpChainInputOnly?.sourceId).toBe('shore1');
    expect(mpChainInputOnly?.rcdPresent).toBe(true);
    expect(mpChainInputOnly?.status).toBe('satisfied');

    const integratedRcdPlan: FixturePlan = {
      ...rcdOnInputOnly,
      nodes: rcdOnInputOnly.nodes.map((node) =>
        node.id === 'mp1' ? { ...node, data: { ...node.data, hasRcd: true } } : node
      ),
      edges: rcdOnInputOnly.edges.map((edge) =>
        edge.id === 'e-in'
          ? fixtureEdge('e-in', 'shore1', 'plus', 'mp1', 'ac_in', {
              edgeDomain: 'AC_230V',
              crossSection: 2.5,
              length: 2,
              fuseSize: 16,
              acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
            })
          : edge
      ),
    };

    const chainsIntegrated = analyseAcProtectionChains(contextOf(integratedRcdPlan));
    const chainIntegrated = chainsIntegrated.find((chain) => chain.consumerId === 'load1');
    const mpChainIntegrated = chainsIntegrated.find((chain) => chain.consumerId === 'mp1');
    expect(chainIntegrated?.paths.length).toBe(2);
    expect(chainIntegrated?.rcdPresent).toBe(true);
    expect(chainIntegrated?.status).toBe('satisfied');
    expect(mpChainIntegrated?.sourceId).toBe('shore1');
    expect(mpChainIntegrated?.rcdPresent).toBe(false);
    expect(mpChainIntegrated?.status).toBe('violated');
    expect(mpChainIntegrated?.exampleUnprotectedPath).toEqual(['mp1', 'shore1']);
  });

  it('RCD-001 prüft angeschlossene ac_in-Landstromzuleitungen an Kombi-Wechselrichter und Powerstation', () => {
    const combiMcbOnly: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('mp1', 'inverter', {
          label: 'MultiPlus',
          continuousPower: 1600,
          hasTransferSwitch: true,
          hasRcd: false,
        }),
      ],
      edges: [
        fixtureEdge('e-in', 'shore1', 'plus', 'mp1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    };

    const combiChains = analyseAcProtectionChains(contextOf(combiMcbOnly));
    expect(combiChains).toHaveLength(1);
    expect(combiChains[0]).toMatchObject({
      consumerId: 'mp1',
      sourceId: 'shore1',
      rcdPresent: false,
      status: 'violated',
      exampleUnprotectedPath: ['mp1', 'shore1'],
    });
    const combiRcd = checkRcdCoverage(contextOf(combiMcbOnly));
    expect(combiRcd.status).toBe('FAIL');
    expect(combiRcd.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'RCD-001-rcd-deviation',
          entity: { kind: 'node', id: 'mp1' },
          severity: 'CRITICAL_SAFETY',
        }),
      ])
    );

    const combiReport = verifyPlan({ nodes: combiMcbOnly.nodes, edges: combiMcbOnly.edges });
    expect(
      combiReport.events.some(
        (event) =>
          event.ruleId === 'RCD-001-rcd-deviation' &&
          event.entity.id === 'mp1' &&
          event.severity === 'CRITICAL_SAFETY'
      )
    ).toBe(true);

    const powerstationMcbOnly: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('ps1', 'powerstation', {
          label: 'Powerstation',
          continuousPower: 1800,
          capacityWh: 1024,
          hasRcd: true,
        }),
      ],
      edges: [
        fixtureEdge('e-in', 'shore1', 'plus', 'ps1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    };

    const psRcd = checkRcdCoverage(contextOf(powerstationMcbOnly));
    expect(psRcd.status).toBe('FAIL');
    expect(psRcd.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'RCD-001-rcd-deviation',
          entity: { kind: 'node', id: 'ps1' },
          severity: 'CRITICAL_SAFETY',
        }),
      ])
    );
  });

  it('RCD-001 besteht bei RCBO auf ac_in oder shorePower.hasRcd: true für Wechselrichter und Powerstation', () => {
    const withRcbo: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('mp1', 'inverter', { label: 'MultiPlus', continuousPower: 1600 }),
      ],
      edges: [
        fixtureEdge('e-in', 'shore1', 'plus', 'mp1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', residualType: 'A', poles: 2 },
        }),
      ],
    };
    const rcboChains = analyseAcProtectionChains(contextOf(withRcbo));
    expect(rcboChains).toHaveLength(1);
    expect(rcboChains[0]?.status).toBe('satisfied');
    expect(rcboChains[0]?.rcdResidualCurrent).toBe(MAX_RCD_RESIDUAL_CURRENT_A);
    expect(checkRcdCoverage(contextOf(withRcbo)).status).toBe('PASS');

    const withShoreRcd: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S', hasRcd: true }),
        fixtureNode('ps1', 'powerstation', {
          label: 'Powerstation',
          continuousPower: 1800,
          capacityWh: 1024,
        }),
      ],
      edges: [
        fixtureEdge('e-in', 'shore1', 'plus', 'ps1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    };
    const shoreRcdChains = analyseAcProtectionChains(contextOf(withShoreRcd));
    expect(shoreRcdChains).toHaveLength(1);
    expect(shoreRcdChains[0]?.status).toBe('satisfied');
    expect(shoreRcdChains[0]?.sourceId).toBe('shore1');
    expect(checkRcdCoverage(contextOf(withShoreRcd)).status).toBe('PASS');
  });

  it('RCD-001 erkennt invertierte ac_in-Kanten (mp1:ac_in → shore1:plus)', () => {
    const reversedUnprotected: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('mp1', 'inverter', { label: 'MultiPlus', continuousPower: 1600 }),
      ],
      edges: [
        fixtureEdge('e-in-rev', 'mp1', 'ac_in', 'shore1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    };
    const revChains = analyseAcProtectionChains(contextOf(reversedUnprotected));
    expect(revChains).toHaveLength(1);
    expect(revChains[0]).toMatchObject({
      consumerId: 'mp1',
      sourceId: 'shore1',
      rcdPresent: false,
      status: 'violated',
    });
    expect(checkRcdCoverage(contextOf(reversedUnprotected)).status).toBe('FAIL');

    const reversedProtected: FixturePlan = {
      ...reversedUnprotected,
      edges: [
        fixtureEdge('e-in-rev', 'mp1', 'ac_in', 'shore1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', residualType: 'A', poles: 2 },
        }),
      ],
    };
    expect(checkRcdCoverage(contextOf(reversedProtected)).status).toBe('PASS');
  });

  it('Insel-Wandler ohne ac_in bleiben außerhalb von analyseAcProtectionChains und unverändert in RCD-002/NET-002', () => {
    const islandInverter: FixturePlan = islandWith({
      neutralEarthBond: 'always',
      hasRcd: true,
      rcdType: 'B',
    });
    const invChains = analyseAcProtectionChains(contextOf(islandInverter));
    expect(invChains.map((chain) => chain.consumerId)).toEqual(['load230a', 'load230b']);
    expect(checkRcdType(contextOf(islandInverter)).status).toBe('PASS');
    expect(checkIslandFaultLoop(contextOf(islandInverter)).status).toBe('PASS');

    const islandPowerstation: FixturePlan = {
      nodes: [
        fixtureNode('ps1', 'powerstation', {
          label: 'Powerstation',
          continuousPower: 1800,
          capacityWh: 1024,
          neutralEarthBond: 'always',
          hasRcd: true,
          rcdType: 'B',
        }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 600 }),
      ],
      edges: [
        fixtureEdge('e-out', 'ps1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', residualType: 'B', poles: 2 },
        }),
      ],
    };
    const psChains = analyseAcProtectionChains(contextOf(islandPowerstation));
    expect(psChains.map((chain) => chain.consumerId)).toEqual(['load1']);
    expect(checkRcdType(contextOf(islandPowerstation)).status).toBe('PASS');
    expect(checkIslandFaultLoop(contextOf(islandPowerstation)).status).toBe('PASS');
  });

  it('angeschlossenes ac_in ohne erreichbare AC-Quelle meldet incomplete / UNVERIFIABLE statt stillem PASS', () => {
    const danglingAcIn: FixturePlan = {
      nodes: [
        fixtureNode('box1', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('mp1', 'inverter', { label: 'MultiPlus', continuousPower: 1600, hasRcd: true }),
      ],
      edges: [
        fixtureEdge('e-in', 'box1', 'plus', 'mp1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    };
    const chains = analyseAcProtectionChains(contextOf(danglingAcIn));
    expect(chains).toHaveLength(1);
    expect(chains[0]?.consumerId).toBe('mp1');
    expect(chains[0]?.status).toBe('incomplete');
    const rcdCheck = checkRcdCoverage(contextOf(danglingAcIn));
    expect(rcdCheck.status).toBe('UNPROVABLE');
    expect(rcdCheck.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'RCD-001-rcd-deviation',
          entity: { kind: 'node', id: 'mp1' },
          kind: 'UNVERIFIABLE',
        }),
      ])
    );
  });

  it('FI nur am Wechselrichter-Ausgang lässt ungeschützte ac_in-Zuleitung in RCD-001 und RCD-003 scheitern', () => {
    const downstreamRcdOnly: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('mp1', 'inverter', {
          label: 'MultiPlus',
          continuousPower: 1600,
          hasTransferSwitch: true,
          hasRcd: false,
        }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800 }),
      ],
      edges: [
        fixtureEdge('e-in', 'shore1', 'plus', 'mp1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-out', 'mp1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', residualType: 'A', poles: 2 },
        }),
      ],
    };

    const chains = analyseAcProtectionChains(contextOf(downstreamRcdOnly));
    const loadChain = chains.find((chain) => chain.consumerId === 'load1');
    const mpChain = chains.find((chain) => chain.consumerId === 'mp1');
    expect(loadChain?.status).toBe('satisfied');
    expect(mpChain?.status).toBe('violated');
    expect(mpChain?.rcdsElsewhere).toEqual(['e-out']);

    const rcd001 = checkRcdCoverage(contextOf(downstreamRcdOnly));
    expect(rcd001.status).toBe('FAIL');
    expect(rcd001.events.map((event) => event.entity.id)).toEqual(['mp1']);

    const rcd003 = checkRcdPosition(contextOf(downstreamRcdOnly));
    expect(rcd003.status).toBe('FAIL');
    expect(rcd003.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'RCD-003-rcd-position',
          entity: { kind: 'node', id: 'mp1' },
          severity: 'CRITICAL_SAFETY',
        }),
      ])
    );
  });
});
