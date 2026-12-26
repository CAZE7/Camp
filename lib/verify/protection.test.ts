import { describe, expect, it } from 'vitest';

import { verificationOptions, type PassContext } from './context';
import { buildConductionGraph } from './graph';
import {
  CHASSIS_BOND_MIN_MM2,
  MAX_RCD_RESIDUAL_CURRENT_A,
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

  it('lässt 230-V-Pläne ohne Massepunkt (Einleiter-Modell, NET-003) und stationäre Pläne unbeanstandet', () => {
    const noGround = checkChassisBond(contextOf(shorePlan()));
    expect(noGround.status).toBe('PASS');
    expect(noGround.evaluatedEntities).toBe(0);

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
});

describe('lib/verify/protection — NET-001 (PEN im Fahrzeug verboten)', () => {
  it('meldet TN-C als Befund und akzeptiert TN-S', () => {
    expect(checkPenForbidden(contextOf(shorePlan())).status).toBe('PASS');
    const tnc = checkPenForbidden(contextOf(shoreWith({ hasRcd: true, systemForm: 'TN-C' })));
    expect(tnc.status).toBe('FAIL');
    expect(tnc.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(tnc.events[0]?.message).toContain('PEN');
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
});
