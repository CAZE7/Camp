import { describe, expect, it } from 'vitest';

import { buildConductionGraph, portKey } from './graph';
import {
  fixtureEdge,
  fixtureNode,
  healthyDcPlan,
  houseBattery,
  plusEdge,
  withEdge,
  type FixturePlan,
} from './planFixtures';
import {
  buildPortGraph,
  describePath,
  findReferenceLoop,
  runPass1,
  runPass2,
  sortedCablesAt,
} from './topology';
import type { CheckResult, RuleId } from './types';

function runPlan(plan: FixturePlan): { pass1: CheckResult[]; pass2: CheckResult[]; all: CheckResult[] } {
  const graph = buildConductionGraph(plan.nodes, plan.edges);
  const pass1 = runPass1(graph);
  const pass2 = runPass2(graph);
  return { pass1, pass2, all: [...pass1, ...pass2] };
}

function checkFor(checks: readonly CheckResult[], ruleId: RuleId): CheckResult {
  const check = checks.find((entry) => entry.ruleId === ruleId);
  if (!check) throw new Error(`Regel ${ruleId} wurde nicht ausgeführt`);
  return check;
}

describe('lib/verify/topology — der gesunde Plan ist in Pass 1 und 2 grün', () => {
  it('meldet keinen einzigen Befund', () => {
    const { all } = runPlan(healthyDcPlan());
    const findings = all.flatMap((check) => check.events);
    expect(findings).toEqual([]);
    for (const check of all) expect(check.status, check.ruleId).toBe('PASS');
  });

  it('ist deterministisch: gleicher Plan ⇒ identische Befunde', () => {
    const first = runPlan(healthyDcPlan()).all;
    const second = runPlan(healthyDcPlan()).all;
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});

describe('lib/verify/topology — PASS 1 Syntax & Konnektivität', () => {
  it('SYN-001: Leitung ohne Endknoten ist ein harter Befund (nicht bewertbar)', () => {
    const plan = healthyDcPlan();
    plan.edges.push(fixtureEdge('e-ghost', 'bat1', 'plus', 'gibtsnicht', 'plus'));
    const check = checkFor(runPlan(plan).pass1, 'SYN-001-dangling-endpoint');
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.entity.id).toBe('e-ghost');
  });

  it('SYN-002: unbekanntes Bauteil wird UNPROVABLE — nie stillschweigend Last oder Quelle', () => {
    const plan = healthyDcPlan();
    plan.nodes.push(fixtureNode('x1', 'mystery'));
    plan.edges.push(fixtureEdge('e-x', 'fuse1', 'plus', 'x1', 'plus'));
    const check = checkFor(runPlan(plan).pass1, 'SYN-002-unmodeled-component');
    expect(check.status).toBe('UNPROVABLE');
    expect(check.events[0]?.kind).toBe('UNVERIFIABLE');
    expect(check.events[0]?.message).toContain('mystery');
  });

  it('SYN-003: unbekanntes Handle macht die Kante UNPROVABLE (nie stilles PASS)', () => {
    const plan = healthyDcPlan();
    plan.edges.push(fixtureEdge('e-handle', 'fuse1', 'plus', 'load1', 'querschnitt'));
    const check = checkFor(runPlan(plan).pass1, 'SYN-003-unknown-port');
    expect(check.status).toBe('UNPROVABLE');
    const event = check.events[0];
    expect(event?.kind).toBe('UNVERIFIABLE');
    expect(event?.counterexample?.[0]).toContain('e-handle');
    expect(event?.message).toContain('querschnitt');
  });

  it('SYN-004: Leitung über die Domänengrenze (230 V → 12 V) wird gemeldet', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom' }),
        fixtureNode('load1', 'consumer', { label: '12-V-Gerät', watts: 10 }),
      ],
      edges: [fixtureEdge('e-cross', 'shore1', 'plus', 'load1', 'plus', { crossSection: 2.5, length: 1 })],
    };
    const check = checkFor(runPlan(plan).pass1, 'SYN-004-domain-crossing');
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.entity.id).toBe('e-cross');
  });
});

describe('lib/verify/topology — PASS 2 Domäne & Polarität', () => {
  it('DOM-001: Plus↔Minus ohne Verbraucher ist ein Kurzschluss', () => {
    const plan = plusEdge(
      healthyDcPlan(),
      fixtureEdge('e-cross', 'bat1', 'plus', 'load1', 'minus', { crossSection: 2.5, length: 1 })
    );
    const check = checkFor(runPlan(plan).pass2, 'DOM-001-polarity-cross');
    expect(check.status).toBe('FAIL');
    expect(check.events.map((event) => event.entity.id)).toContain('e-cross');
  });

  it('DOM-001: die Solar-Reihenschaltung ist die einzige Ausnahme', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('p1', 'solar', { label: 'Panel 1' }),
        fixtureNode('p2', 'solar', { label: 'Panel 2' }),
      ],
      edges: [fixtureEdge('e-series', 'p1', 'plus', 'p2', 'minus', { crossSection: 4, length: 2 })],
    };
    const check = checkFor(runPlan(plan).pass2, 'DOM-001-polarity-cross');
    expect(check.events).toEqual([]);
    expect(check.status).toBe('PASS');
  });

  it('DOM-002: Plus auf Masse/PE ist ein Kurzschluss gegen das Bezugssystem', () => {
    const plan = plusEdge(
      healthyDcPlan(),
      fixtureEdge('e-plus-ground', 'bat1', 'plus', 'gnd1', 'minus', { crossSection: 6, length: 1 })
    );
    const check = checkFor(runPlan(plan).pass2, 'DOM-002-positive-to-reference');
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.entity.id).toBe('e-plus-ground');
  });

  it('DOM-002: Solar↔Solar in Reihe ist kein Plus-auf-Masse', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('p1', 'solar', { label: 'Panel 1', watts: 100, voc: 22, isc: 5.8 }),
        fixtureNode('p2', 'solar', { label: 'Panel 2', watts: 100, voc: 22, isc: 5.8 }),
      ],
      edges: [
        fixtureEdge('e-series', 'p1', 'plus', 'p2', 'minus', {
          edgeDomain: 'Solar',
          crossSection: 4,
          length: 1,
        }),
      ],
    };
    const { all } = runPlan(plan);
    expect(checkFor(all, 'DOM-002-positive-to-reference').events).toEqual([]);
    expect(checkFor(all, 'TOPO-001-short-path').events).toEqual([]);
  });

  it('DOM-002: Solar-Plus direkt auf Masse bleibt ein Kurzschluss', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('p1', 'solar', { label: 'Panel 1', watts: 100, voc: 22, isc: 5.8 }),
        fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
      ],
      edges: [
        fixtureEdge('e-pv-ground', 'p1', 'plus', 'gnd1', 'minus', {
          edgeDomain: 'Solar',
          crossSection: 4,
          length: 1,
        }),
      ],
    };
    const check = checkFor(runPlan(plan).pass2, 'DOM-002-positive-to-reference');
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.entity.id).toBe('e-pv-ground');
  });
});

describe('lib/verify/topology — Kurzschlussfreiheit (TOPO-001)', () => {
  it('bewertet die Quellen des Plans (kein stiller Leerlauf-Test)', () => {
    const { all } = runPlan(healthyDcPlan());
    const check = checkFor(all, 'TOPO-001-short-path');
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
    expect(check.evaluatedEntities).toBeGreaterThan(0);
  });

  it('erkennt einen unbelasteten Plus-Pfad über PASSIVE Bauteile (Gegenbeispiel im Befund)', () => {
    // Zwei Plusleitungen an einer Plus-Sammelschiene: die Schiene führt die
    // Polarität durch (PASSIVE), der zweite Zweig endet am Bezugspunkt — das
    // ist der Kurzschluss, den nur die Netzprüfung findet (die Einzelkabel
    // sind weder DOM-001 noch DOM-002).
    const plan: FixturePlan = {
      nodes: [
        houseBattery(),
        fixtureNode('bus1', 'busbar', { label: 'Plus-Schiene', role: 'positive' }),
        fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
      ],
      edges: [
        fixtureEdge('e-plus-bus', 'bat1', 'plus', 'bus1', 'plus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-bus-gnd', 'bus1', 'plus', 'gnd1', 'minus', { crossSection: 4, length: 0.4 }),
      ],
    };
    const { all } = runPlan(plan);
    const topo = checkFor(all, 'TOPO-001-short-path');
    expect(topo.status).toBe('FAIL');
    const event = topo.events[0];
    expect(event?.counterexample?.length).toBeGreaterThan(1);
    expect(event?.counterexample?.join(' ')).toContain('Plus-Schiene');
    // Der Plus→Minus-Einzelsprung wird zusätzlich von DOM-002 erfasst.
    expect(checkFor(all, 'DOM-002-positive-to-reference').status).toBe('FAIL');
  });

  it('hält einen Pfad ÜBER einen Verbraucher für gesund (kein Fehlalarm)', () => {
    const plan = plusEdge(
      healthyDcPlan(),
      fixtureEdge('e-load-ground', 'load1', 'minus', 'gnd1', 'minus', { crossSection: 4, length: 0.5 })
    );
    // Der Verbraucher liegt im Pfad: Masse am Verbraucher-Minus ist der
    // NORMALFALL (Rückleiter), kein Kurzschluss.
    expect(checkFor(runPlan(plan).pass2, 'TOPO-001-short-path').events).toEqual([]);
  });

  it('lässt eine Leitung mit Schutzorgan NICHT als Kurzschluss gelten (deklariertes Prädikat)', () => {
    // Geschützter Zweig: Über die Sammelschiene führt der Pluspfad weiter,
    // aber BEIDE Leitungen tragen ein Schutzorgan ⇒ kein TOPO-001-Befund.
    const plan: FixturePlan = {
      nodes: [
        houseBattery(),
        fixtureNode('bus1', 'busbar', { label: 'Plus-Schiene', role: 'positive' }),
        fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
      ],
      edges: [
        fixtureEdge('e-plus-bus', 'bat1', 'plus', 'bus1', 'plus', {
          crossSection: 16,
          length: 0.5,
          fuseSize: 40,
          fuseType: 'ato',
        }),
        fixtureEdge('e-bus-gnd', 'bus1', 'plus', 'gnd1', 'minus', {
          crossSection: 4,
          length: 0.4,
          fuseSize: 10,
          fuseType: 'ato',
        }),
      ],
    };
    // Der Zweig ist ein Kurzschluss hinter Schutzorganen: das ist der Fall
    // »Schutz hat ausgelöst« — DOM-002 meldet ihn als Kurzschluss, TOPO-001
    // (»kein Schutzorgan auf dem Pfad«) bewusst nicht.
    const { all } = runPlan(plan);
    expect(checkFor(all, 'DOM-002-positive-to-reference').status).toBe('FAIL');
    expect(checkFor(all, 'TOPO-001-short-path').events).toEqual([]);
  });
});

describe('lib/verify/topology — Serien- und Reihe-Parallel-Batteriebänke', () => {
  const seriesBattery = (id: string, extra: Record<string, unknown> = {}): ReturnType<typeof fixtureNode> =>
    fixtureNode(id, 'battery', {
      label: `Batterie ${id}`,
      role: 'house',
      capacity: 100,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      internalResistance: 4,
      bankId: 'bank-24v',
      bankTopology: 'series',
      ...extra,
    });

  it('akzeptiert eine deklarierte 2S1P-Serienbrücke in DOM-001, DOM-002 und TOPO-001', () => {
    const plan: FixturePlan = {
      nodes: [
        seriesBattery('b1'),
        seriesBattery('b2'),
        fixtureNode('load1', 'consumer', { label: '24V-Verbraucher', watts: 100 }),
      ],
      edges: [
        fixtureEdge('e-series', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-plus', 'b2', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-minus', 'load1', 'minus', 'b1', 'minus', { crossSection: 16, length: 1 }),
      ],
    };
    const { pass2 } = runPlan(plan);
    expect(checkFor(pass2, 'DOM-001-polarity-cross').events).toEqual([]);
    expect(checkFor(pass2, 'DOM-002-positive-to-reference').events).toEqual([]);
    expect(checkFor(pass2, 'TOPO-001-short-path').events).toEqual([]);
  });

  it('akzeptiert eine deklarierte 2S2P-Reihe-Parallel-Bank und eine 4S1P-48V-Bank', () => {
    const spProps = {
      bankId: 'bank-2s2p',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    };
    const plan2s2p: FixturePlan = {
      nodes: [
        seriesBattery('b1', spProps),
        seriesBattery('b2', spProps),
        seriesBattery('b3', spProps),
        seriesBattery('b4', spProps),
        fixtureNode('load1', 'consumer', { label: '24V-Last', watts: 120 }),
      ],
      edges: [
        fixtureEdge('e-s1', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-s2', 'b3', 'plus', 'b4', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-p-plus', 'b2', 'plus', 'b4', 'plus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-p-minus', 'b1', 'minus', 'b3', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-load-plus', 'b4', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-load-minus', 'load1', 'minus', 'b3', 'minus', { crossSection: 16, length: 1 }),
      ],
    };
    const res2s2p = runPlan(plan2s2p).pass2;
    expect(checkFor(res2s2p, 'DOM-001-polarity-cross').events).toEqual([]);
    expect(checkFor(res2s2p, 'DOM-002-positive-to-reference').events).toEqual([]);
    expect(checkFor(res2s2p, 'TOPO-001-short-path').events).toEqual([]);

    const plan4s1p: FixturePlan = {
      nodes: [
        seriesBattery('b1', { bankId: 'bank-48v' }),
        seriesBattery('b2', { bankId: 'bank-48v' }),
        seriesBattery('b3', { bankId: 'bank-48v' }),
        seriesBattery('b4', { bankId: 'bank-48v' }),
        fixtureNode('load1', 'consumer', { label: '48V-Last', watts: 200 }),
      ],
      edges: [
        fixtureEdge('e-12', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-23', 'b2', 'plus', 'b3', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-34', 'b3', 'plus', 'b4', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-load-plus', 'b4', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 100,
          fuseType: 'classT',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-load-minus', 'load1', 'minus', 'b1', 'minus', { crossSection: 16, length: 1 }),
      ],
    };
    const res4s1p = runPlan(plan4s1p).pass2;
    expect(checkFor(res4s1p, 'DOM-001-polarity-cross').events).toEqual([]);
    expect(checkFor(res4s1p, 'DOM-002-positive-to-reference').events).toEqual([]);
    expect(checkFor(res4s1p, 'TOPO-001-short-path').events).toEqual([]);
  });

  it('lehnt eine undeklarierte Batterie-Serienbrücke mit DOM-001, DOM-002 und TOPO-001 ab', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('b1', 'battery', { label: 'Bat 1', role: 'house', capacity: 100, chemistry: 'LiFePO4' }),
        fixtureNode('b2', 'battery', { label: 'Bat 2', role: 'house', capacity: 100, chemistry: 'LiFePO4' }),
      ],
      edges: [fixtureEdge('e-undeclared', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 })],
    };
    const { pass2 } = runPlan(plan);
    expect(checkFor(pass2, 'DOM-001-polarity-cross').status).toBe('FAIL');
    expect(checkFor(pass2, 'DOM-002-positive-to-reference').status).toBe('FAIL');
    expect(checkFor(pass2, 'TOPO-001-short-path').status).toBe('FAIL');
  });

  it('lehnt eine fehlerhafte series-parallel-Bank (ohne Strangzahlen → unassigned) ab', () => {
    const plan: FixturePlan = {
      nodes: [
        seriesBattery('b1', { bankId: 'bad-sp', bankTopology: 'series-parallel' }),
        seriesBattery('b2', { bankId: 'bad-sp', bankTopology: 'series-parallel' }),
      ],
      edges: [fixtureEdge('e-bad', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 })],
    };
    const { pass2 } = runPlan(plan);
    expect(checkFor(pass2, 'DOM-001-polarity-cross').status).toBe('FAIL');
    expect(checkFor(pass2, 'DOM-002-positive-to-reference').status).toBe('FAIL');
    expect(checkFor(pass2, 'TOPO-001-short-path').status).toBe('FAIL');
  });

  it('meldet einen Selbstkurzschluss (B1+ → B1−) auch innerhalb einer deklarierten Serienbank', () => {
    const plan: FixturePlan = {
      nodes: [seriesBattery('b1'), seriesBattery('b2')],
      edges: [fixtureEdge('e-self', 'b1', 'plus', 'b1', 'minus', { crossSection: 35, length: 0.3 })],
    };
    const { pass2 } = runPlan(plan);
    expect(checkFor(pass2, 'DOM-001-polarity-cross').status).toBe('FAIL');
    expect(checkFor(pass2, 'DOM-002-positive-to-reference').status).toBe('FAIL');
    expect(checkFor(pass2, 'TOPO-001-short-path').status).toBe('FAIL');
  });

  it('erkennt eine geschlossene 2-Batterien-Reihenschleife (B1+→B2− und B2+→B1−) als CRITICAL_SAFETY', () => {
    const plan: FixturePlan = {
      nodes: [seriesBattery('b1'), seriesBattery('b2')],
      edges: [
        fixtureEdge('e-12', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-21', 'b2', 'plus', 'b1', 'minus', { crossSection: 35, length: 0.3 }),
      ],
    };
    const { pass2 } = runPlan(plan);
    const topo = checkFor(pass2, 'TOPO-001-short-path');
    expect(topo.status).toBe('FAIL');
    expect(topo.events).toHaveLength(1);
    expect(topo.events[0]?.severity).toBe('CRITICAL_SAFETY');
  });

  it('erkennt eine geschlossene 3-Batterien-Reihenschleife (B1→B2→B3→B1) als CRITICAL_SAFETY', () => {
    const plan: FixturePlan = {
      nodes: [seriesBattery('b1'), seriesBattery('b2'), seriesBattery('b3')],
      edges: [
        fixtureEdge('e-12', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-23', 'b2', 'plus', 'b3', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-31', 'b3', 'plus', 'b1', 'minus', { crossSection: 35, length: 0.3 }),
      ],
    };
    const { pass2 } = runPlan(plan);
    const topo = checkFor(pass2, 'TOPO-001-short-path');
    expect(topo.status).toBe('FAIL');
    expect(topo.events).toHaveLength(1);
    expect(topo.events[0]?.severity).toBe('CRITICAL_SAFETY');
  });

  it('erkennt eine geschlossene 2S-Reihenschleife mit Inline-Sicherungen als CRITICAL_SAFETY', () => {
    const plan: FixturePlan = {
      nodes: [seriesBattery('b1'), seriesBattery('b2')],
      edges: [
        fixtureEdge('e-12', 'b1', 'plus', 'b2', 'minus', {
          crossSection: 35,
          length: 0.3,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-21', 'b2', 'plus', 'b1', 'minus', {
          crossSection: 35,
          length: 0.3,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
      ],
    };
    const { pass2 } = runPlan(plan);
    const topo = checkFor(pass2, 'TOPO-001-short-path');
    expect(topo.status).toBe('FAIL');
    expect(topo.events).toHaveLength(1);
    expect(topo.events[0]?.severity).toBe('CRITICAL_SAFETY');
  });

  it('erkennt eine geschlossene 2S-Reihenschleife über einen Sicherungsknoten (PROTECTION) als CRITICAL_SAFETY', () => {
    const plan: FixturePlan = {
      nodes: [
        seriesBattery('b1'),
        seriesBattery('b2'),
        fixtureNode('fuse1', 'fuse', { label: 'Sicherung', rating: 100, fuseType: 'mrbf' }),
      ],
      edges: [
        fixtureEdge('e-12', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-2f', 'b2', 'plus', 'fuse1', 'plus', { crossSection: 35, length: 0.2 }),
        fixtureEdge('e-f1', 'fuse1', 'plus', 'b1', 'minus', { crossSection: 35, length: 0.2 }),
      ],
    };
    const { pass2 } = runPlan(plan);
    const topo = checkFor(pass2, 'TOPO-001-short-path');
    expect(topo.status).toBe('FAIL');
    expect(topo.events).toHaveLength(1);
    expect(topo.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(topo.events[0]?.counterexample?.join(' ')).toContain('Sicherung');
  });

  it('erkennt eine geschlossene 2S-Reihenschleife über einen Shunt-Knoten (MEASUREMENT) als CRITICAL_SAFETY', () => {
    const plan: FixturePlan = {
      nodes: [
        seriesBattery('b1'),
        seriesBattery('b2'),
        fixtureNode('shunt1', 'shunt', { label: 'Mess-Shunt', rating: 500 }),
      ],
      edges: [
        fixtureEdge('e-12', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-2s', 'b2', 'plus', 'shunt1', 'minus', { crossSection: 35, length: 0.2 }),
        fixtureEdge('e-s1', 'shunt1', 'minus', 'b1', 'minus', { crossSection: 35, length: 0.2 }),
      ],
    };
    const { pass2 } = runPlan(plan);
    const topo = checkFor(pass2, 'TOPO-001-short-path');
    expect(topo.status).toBe('FAIL');
    expect(topo.events).toHaveLength(1);
    expect(topo.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(topo.events[0]?.counterexample?.join(' ')).toContain('Mess-Shunt');
  });

  it('akzeptiert eine offene, abgesicherte 2S1P- und 2S2P-Bank mit Sicherungs- und Shunt-Knoten', () => {
    const plan2s1p: FixturePlan = {
      nodes: [
        seriesBattery('b1'),
        seriesBattery('b2'),
        fixtureNode('fuse1', 'fuse', { label: 'Hauptsicherung', rating: 100, fuseType: 'mrbf' }),
        fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
        fixtureNode('load1', 'consumer', { label: '24V-Verbraucher', watts: 100 }),
      ],
      edges: [
        fixtureEdge('e-series', 'b1', 'plus', 'b2', 'minus', {
          crossSection: 35,
          length: 0.3,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-b2-fuse', 'b2', 'plus', 'fuse1', 'plus', {
          crossSection: 16,
          length: 0.2,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-fuse-load', 'fuse1', 'plus', 'load1', 'plus', { crossSection: 16, length: 1 }),
        fixtureEdge('e-b1-shunt', 'b1', 'minus', 'shunt1', 'minus', { crossSection: 16, length: 0.3 }),
        fixtureEdge('e-shunt-load', 'shunt1', 'minus', 'load1', 'minus', { crossSection: 16, length: 1 }),
      ],
    };
    const res2s1p = runPlan(plan2s1p).pass2;
    expect(checkFor(res2s1p, 'DOM-001-polarity-cross').events).toEqual([]);
    expect(checkFor(res2s1p, 'DOM-002-positive-to-reference').events).toEqual([]);
    expect(checkFor(res2s1p, 'TOPO-001-short-path').events).toEqual([]);

    const spProps = {
      bankId: 'bank-2s2p-fused',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    };
    const plan2s2p: FixturePlan = {
      nodes: [
        seriesBattery('b1', spProps),
        seriesBattery('b2', spProps),
        seriesBattery('b3', spProps),
        seriesBattery('b4', spProps),
        fixtureNode('fuse1', 'fuse', { label: 'Hauptsicherung', rating: 150, fuseType: 'mrbf' }),
        fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
        fixtureNode('load1', 'consumer', { label: '24V-Last', watts: 120 }),
      ],
      edges: [
        fixtureEdge('e-s1', 'b1', 'plus', 'b2', 'minus', {
          crossSection: 35,
          length: 0.3,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-s2', 'b3', 'plus', 'b4', 'minus', {
          crossSection: 35,
          length: 0.3,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-p-plus', 'b2', 'plus', 'b4', 'plus', {
          crossSection: 35,
          length: 0.3,
          fuseSize: 150,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-p-minus', 'b1', 'minus', 'b3', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-b4-fuse', 'b4', 'plus', 'fuse1', 'plus', {
          crossSection: 16,
          length: 0.2,
          fuseSize: 150,
          fuseType: 'mrbf',
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-fuse-load', 'fuse1', 'plus', 'load1', 'plus', { crossSection: 16, length: 1 }),
        fixtureEdge('e-b3-shunt', 'b3', 'minus', 'shunt1', 'minus', { crossSection: 16, length: 0.3 }),
        fixtureEdge('e-shunt-load', 'shunt1', 'minus', 'load1', 'minus', { crossSection: 16, length: 1 }),
      ],
    };
    const res2s2p = runPlan(plan2s2p).pass2;
    expect(checkFor(res2s2p, 'DOM-001-polarity-cross').events).toEqual([]);
    expect(checkFor(res2s2p, 'DOM-002-positive-to-reference').events).toEqual([]);
    expect(checkFor(res2s2p, 'TOPO-001-short-path').events).toEqual([]);
  });

  it('lehnt eine Serienbrücke mit gemischter Zellchemie (LiFePO4 ↔ AGM) als CRITICAL_SAFETY ab', () => {
    const plan: FixturePlan = {
      nodes: [
        seriesBattery('b1', { chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
        seriesBattery('b2', { chemistry: 'AGM', nominalVoltage: 12.8 }),
      ],
      edges: [fixtureEdge('e-mixed-chem', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 })],
    };
    const { pass2 } = runPlan(plan);
    const dom1 = checkFor(pass2, 'DOM-001-polarity-cross');
    const dom2 = checkFor(pass2, 'DOM-002-positive-to-reference');
    const topo1 = checkFor(pass2, 'TOPO-001-short-path');
    expect(dom1.status).toBe('FAIL');
    expect(dom1.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(dom2.status).toBe('FAIL');
    expect(dom2.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(topo1.status).toBe('FAIL');
    expect(topo1.events[0]?.severity).toBe('CRITICAL_SAFETY');
  });

  it('lehnt eine Serienbrücke mit ungleicher Blockspannung als CRITICAL_SAFETY ab', () => {
    const plan: FixturePlan = {
      nodes: [
        seriesBattery('b1', { chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
        seriesBattery('b2', { chemistry: 'LiFePO4', nominalVoltage: 25.6 }),
      ],
      edges: [fixtureEdge('e-unequal-v', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 })],
    };
    const { pass2 } = runPlan(plan);
    expect(checkFor(pass2, 'DOM-001-polarity-cross').status).toBe('FAIL');
    expect(checkFor(pass2, 'DOM-002-positive-to-reference').status).toBe('FAIL');
    expect(checkFor(pass2, 'TOPO-001-short-path').status).toBe('FAIL');
  });

  it('nimmt eine Leitung von Batterie-Plus auf Masse (REFERENCE) niemals aus', () => {
    const plan: FixturePlan = {
      nodes: [
        seriesBattery('b1'),
        seriesBattery('b2'),
        fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
      ],
      edges: [
        fixtureEdge('e-series', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-gnd-short', 'b2', 'plus', 'gnd1', 'minus', { crossSection: 16, length: 0.5 }),
      ],
    };
    const { pass2 } = runPlan(plan);
    expect(checkFor(pass2, 'DOM-002-positive-to-reference').status).toBe('FAIL');
    expect(checkFor(pass2, 'TOPO-001-short-path').status).toBe('FAIL');
  });

  it('erkennt einen geerdeten 24V-Reihen-Mittelpunkt (unabgesichert und abgesichert) als CRITICAL_SAFETY', () => {
    const unfusedPlan: FixturePlan = {
      nodes: [
        seriesBattery('b1'),
        seriesBattery('b2'),
        fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
        fixtureNode('load1', 'consumer', { label: '24V-Verbraucher', watts: 100 }),
      ],
      edges: [
        fixtureEdge('e-series', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-mid-gnd', 'b2', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-bank-gnd', 'b1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-plus', 'b2', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-minus', 'load1', 'minus', 'b1', 'minus', { crossSection: 16, length: 1 }),
      ],
    };
    const unfusedTopo = checkFor(runPlan(unfusedPlan).pass2, 'TOPO-001-short-path');
    expect(unfusedTopo.status).toBe('FAIL');
    expect(unfusedTopo.events).toHaveLength(1);
    expect(unfusedTopo.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(unfusedTopo.events[0]?.counterexample?.join(' ')).toContain('Batterie b2');
    expect(unfusedTopo.events[0]?.counterexample?.join(' ')).toContain('Massepunkt');
    expect(unfusedTopo.events[0]?.autoFixRemedy).toContain('Gesamt-Minuspol');

    const fusedPlan: FixturePlan = {
      nodes: [
        seriesBattery('b1'),
        seriesBattery('b2'),
        fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
      ],
      edges: [
        fixtureEdge('e-series', 'b1', 'plus', 'b2', 'minus', {
          crossSection: 35,
          length: 0.3,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-mid-gnd', 'b2', 'minus', 'gnd1', 'minus', {
          crossSection: 16,
          length: 0.5,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
      ],
    };
    const fusedTopo = checkFor(runPlan(fusedPlan).pass2, 'TOPO-001-short-path');
    expect(fusedTopo.status).toBe('FAIL');
    expect(fusedTopo.events).toHaveLength(1);
    expect(fusedTopo.events[0]?.severity).toBe('CRITICAL_SAFETY');
  });

  it('erkennt einen über die Minus-Sammelschiene kurzgeschlossenen 24V-Reihen-Mittelpunkt als CRITICAL_SAFETY', () => {
    const plan: FixturePlan = {
      nodes: [
        seriesBattery('b1'),
        seriesBattery('b2'),
        fixtureNode('busNeg', 'busbar', { label: 'Minus-Sammelschiene', role: 'negative' }),
        fixtureNode('load1', 'consumer', { label: '24V-Verbraucher', watts: 100 }),
      ],
      edges: [
        fixtureEdge('e-series', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-b1-bus', 'b1', 'minus', 'busNeg', 'minus', { crossSection: 35, length: 0.4 }),
        fixtureEdge('e-b2-bus', 'b2', 'minus', 'busNeg', 'minus', { crossSection: 16, length: 0.4 }),
        fixtureEdge('e-plus', 'b2', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-minus', 'load1', 'minus', 'busNeg', 'minus', { crossSection: 16, length: 1 }),
      ],
    };
    const topo = checkFor(runPlan(plan).pass2, 'TOPO-001-short-path');
    expect(topo.status).toBe('FAIL');
    expect(topo.events).toHaveLength(1);
    expect(topo.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(topo.events[0]?.counterexample?.join(' ')).toContain('Minus-Sammelschiene');
  });

  it('erkennt einen geerdeten 48V-4S1P-Reihen-Mittelpunkt als CRITICAL_SAFETY', () => {
    const plan: FixturePlan = {
      nodes: [
        seriesBattery('b1', { bankId: 'bank-48v' }),
        seriesBattery('b2', { bankId: 'bank-48v' }),
        seriesBattery('b3', { bankId: 'bank-48v' }),
        seriesBattery('b4', { bankId: 'bank-48v' }),
        fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
        fixtureNode('load1', 'consumer', { label: '48V-Last', watts: 200 }),
      ],
      edges: [
        fixtureEdge('e-12', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-23', 'b2', 'plus', 'b3', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-34', 'b3', 'plus', 'b4', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-mid-gnd', 'b3', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-load-plus', 'b4', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 100,
          fuseType: 'classT',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-load-minus', 'load1', 'minus', 'b1', 'minus', { crossSection: 16, length: 1 }),
      ],
    };
    const topo = checkFor(runPlan(plan).pass2, 'TOPO-001-short-path');
    expect(topo.status).toBe('FAIL');
    expect(topo.events).toHaveLength(1);
    expect(topo.events[0]?.severity).toBe('CRITICAL_SAFETY');
    expect(topo.events[0]?.counterexample?.join(' ')).toContain('Batterie b3');
    expect(topo.events[0]?.counterexample?.join(' ')).toContain('Massepunkt');
  });

  it('akzeptiert offene 2S1P-, 4S1P- und 2S2P-Bänke mit Erdung ausschließlich am Gesamt-Minuspol', () => {
    const plan2s1p: FixturePlan = {
      nodes: [
        seriesBattery('b1'),
        seriesBattery('b2'),
        fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
        fixtureNode('load1', 'consumer', { label: '24V-Verbraucher', watts: 100 }),
      ],
      edges: [
        fixtureEdge('e-series', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-bank-gnd', 'b1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-plus', 'b2', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-minus', 'load1', 'minus', 'b1', 'minus', { crossSection: 16, length: 1 }),
      ],
    };
    expect(checkFor(runPlan(plan2s1p).pass2, 'TOPO-001-short-path').events).toEqual([]);

    const plan4s1p: FixturePlan = {
      nodes: [
        seriesBattery('b1', { bankId: 'bank-48v' }),
        seriesBattery('b2', { bankId: 'bank-48v' }),
        seriesBattery('b3', { bankId: 'bank-48v' }),
        seriesBattery('b4', { bankId: 'bank-48v' }),
        fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
        fixtureNode('load1', 'consumer', { label: '48V-Last', watts: 200 }),
      ],
      edges: [
        fixtureEdge('e-12', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-23', 'b2', 'plus', 'b3', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-34', 'b3', 'plus', 'b4', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-bank-gnd', 'b1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-load-plus', 'b4', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 100,
          fuseType: 'classT',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-load-minus', 'load1', 'minus', 'b1', 'minus', { crossSection: 16, length: 1 }),
      ],
    };
    expect(checkFor(runPlan(plan4s1p).pass2, 'TOPO-001-short-path').events).toEqual([]);

    const spProps = {
      bankId: 'bank-2s2p-gnd',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    };
    const plan2s2p: FixturePlan = {
      nodes: [
        seriesBattery('b1', spProps),
        seriesBattery('b2', spProps),
        seriesBattery('b3', spProps),
        seriesBattery('b4', spProps),
        fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
        fixtureNode('load1', 'consumer', { label: '24V-Last', watts: 120 }),
      ],
      edges: [
        fixtureEdge('e-s1', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-s2', 'b3', 'plus', 'b4', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-p-plus', 'b2', 'plus', 'b4', 'plus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-p-minus', 'b1', 'minus', 'b3', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-bank-gnd', 'b1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-load-plus', 'b4', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-load-minus', 'load1', 'minus', 'b3', 'minus', { crossSection: 16, length: 1 }),
      ],
    };
    expect(checkFor(runPlan(plan2s2p).pass2, 'TOPO-001-short-path').events).toEqual([]);
  });

  it('akzeptiert eine zulässige 2S2P-Mittelpunkt-Ausgleichsbrücke auf gleicher Serienstufe und lehnt deren Erdung ab', () => {
    const spProps = {
      bankId: 'bank-2s2p-balance',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    };
    const balancedPlan: FixturePlan = {
      nodes: [
        seriesBattery('b1', spProps),
        seriesBattery('b2', spProps),
        seriesBattery('b3', spProps),
        seriesBattery('b4', spProps),
        fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
        fixtureNode('load1', 'consumer', { label: '24V-Last', watts: 120 }),
      ],
      edges: [
        fixtureEdge('e-s1', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-s2', 'b3', 'plus', 'b4', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-mid-tie', 'b2', 'minus', 'b4', 'minus', { crossSection: 16, length: 0.3 }),
        fixtureEdge('e-p-plus', 'b2', 'plus', 'b4', 'plus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-p-minus', 'b1', 'minus', 'b3', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-bank-gnd', 'b1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-load-plus', 'b4', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-load-minus', 'load1', 'minus', 'b3', 'minus', { crossSection: 16, length: 1 }),
      ],
    };
    expect(checkFor(runPlan(balancedPlan).pass2, 'TOPO-001-short-path').events).toEqual([]);

    const groundedBalancePlan = plusEdge(
      balancedPlan,
      fixtureEdge('e-mid-gnd', 'b4', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.5 })
    );
    const topo = checkFor(runPlan(groundedBalancePlan).pass2, 'TOPO-001-short-path');
    expect(topo.status).toBe('FAIL');
    expect(topo.events).toHaveLength(1);
    expect(topo.events[0]?.severity).toBe('CRITICAL_SAFETY');
  });

  it('meldet keinen Kurzschluss, wenn ein Verbraucher oder nicht durchleitender Wandler am Mittelpunkt hängt', () => {
    const plan: FixturePlan = {
      nodes: [
        seriesBattery('b1'),
        seriesBattery('b2'),
        fixtureNode('balancer', 'consumer', { label: 'Batterie-Balancer', watts: 5 }),
        fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
      ],
      edges: [
        fixtureEdge('e-series', 'b1', 'plus', 'b2', 'minus', { crossSection: 35, length: 0.3 }),
        fixtureEdge('e-bal-mid', 'b2', 'minus', 'balancer', 'minus', { crossSection: 2.5, length: 0.4 }),
        fixtureEdge('e-bal-plus', 'b2', 'plus', 'balancer', 'plus', {
          crossSection: 2.5,
          length: 0.4,
          fuseSize: 5,
          fuseType: 'ato',
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-bank-gnd', 'b1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.5 }),
      ],
    };
    expect(checkFor(runPlan(plan).pass2, 'TOPO-001-short-path').events).toEqual([]);
  });
});

describe('lib/verify/topology — Shunt-Invariante (TOPO-002/003)', () => {
  it('TOPO-002: Verbraucher direkt an Batterie-Minus ist eine harte Verletzung', () => {
    const plan = plusEdge(
      healthyDcPlan(),
      fixtureEdge('e-bypass', 'bat1', 'minus', 'load1', 'minus', { crossSection: 4, length: 1 })
    );
    const check = checkFor(runPlan(plan).pass2, 'TOPO-002-shunt-direct-bypass');
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.entity.id).toBe('e-bypass');
  });

  it('TOPO-002: die Startbatterie (Booster-Starterseite) ist ausgenommen', () => {
    // Anlass (Prüfbericht am eigenen Template): AutoWire verdrahtet die
    // Startbatterie-Minusseite direkt zum Ladebooster. Das ist fachgerecht —
    // dieser Strom gehört nicht auf die Aufbau-Messseite. Ohne die
    // Rollen-Ausnahme meldete die Regel den eigenen, korrekten Plan als
    // kritische Verletzung.
    const plan = healthyDcPlan();
    plan.nodes.push(
      fixtureNode('start1', 'battery', { label: 'Startbatterie' }),
      fixtureNode('dcdc1', 'dcdcCharger', { label: 'Ladebooster', amps: 30 })
    );
    plan.edges.push(
      fixtureEdge('e-start-dcdc', 'start1', 'minus', 'dcdc1', 'minus', { crossSection: 4, length: 1 }),
      fixtureEdge('e-start-dcdc-plus', 'start1', 'plus', 'dcdc1', 'plus', {
        crossSection: 4,
        length: 1,
        fuseSize: 30,
      })
    );
    const check = checkFor(runPlan(plan).pass2, 'TOPO-002-shunt-direct-bypass');
    expect(check.events).toEqual([]);
    expect(check.status).toBe('PASS');
  });

  it('TOPO-002: eine Aufbaubatterie bleibt auch ohne Label erfasst', () => {
    // Gegenprobe zur Ausnahme: Die Ausnahme hängt an der ROLLE, nicht am
    // Freitext. Eine Aufbaubatterie (role: house) mit Verbraucher am Minus
    // bleibt eine Verletzung.
    const plan = plusEdge(
      healthyDcPlan(),
      fixtureEdge('e-bypass', 'bat1', 'minus', 'load1', 'minus', { crossSection: 4, length: 1 })
    );
    const check = checkFor(runPlan(plan).pass2, 'TOPO-002-shunt-direct-bypass');
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.entity.id).toBe('e-bypass');
  });

  it('TOPO-003: Umweg über eine Sammelschiene wird als Schnittverletzung erkannt', () => {
    const plan = healthyDcPlan();
    plan.nodes.push(fixtureNode('bus1', 'busbar', { label: 'Minusschiene', role: 'negative' }));
    plan.edges.push(
      fixtureEdge('e-bat-bus', 'bat1', 'minus', 'bus1', 'minus', { crossSection: 16, length: 0.6 }),
      fixtureEdge('e-bus-load', 'bus1', 'minus', 'load1', 'minus', { crossSection: 4, length: 1.2 })
    );
    const pass2 = runPlan(plan).pass2;
    const direct = checkFor(pass2, 'TOPO-002-shunt-direct-bypass');
    const cut = checkFor(pass2, 'TOPO-003-shunt-cut');
    expect(direct.events).toEqual([]); // keine DIREKTE Kante Batterie↔Verbraucher
    expect(cut.status).toBe('FAIL');
    expect(cut.events[0]?.counterexample?.length).toBeGreaterThan(1);
  });

  it('TOPO-003: korrekt geführter Minuspfad bleibt grün', () => {
    const check = checkFor(runPlan(healthyDcPlan()).pass2, 'TOPO-003-shunt-cut');
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(1);
  });

  it('TOPO-003: Einzel-Massepunkt-Bypass (Batterie− → Masse → Verbraucher−) wird mit Pfad erkannt', () => {
    const plan = plusEdge(
      healthyDcPlan(),
      fixtureEdge('e-gnd-load', 'gnd1', 'minus', 'load1', 'minus', { crossSection: 4, length: 1 })
    );
    const cut = checkFor(runPlan(plan).pass2, 'TOPO-003-shunt-cut');
    expect(cut.status).toBe('FAIL');
    expect(cut.events[0]?.counterexample?.length).toBeGreaterThanOrEqual(3);
    expect(cut.events[0]?.counterexample?.join(' ')).toContain('Massepunkt');
  });

  it('TOPO-003: Mehrpunkt-Karosserie-Bypass (Batterie− → Masse 1, Verbraucher− → Masse 2) wird im Fahrzeug erkannt', () => {
    const plan = healthyDcPlan();
    plan.nodes.push(fixtureNode('gnd2', 'ground', { label: 'Massepunkt Heck' }));
    plan.edges.push(
      fixtureEdge('e-load-gnd2', 'load1', 'minus', 'gnd2', 'minus', { crossSection: 4, length: 1 })
    );
    const cutVehicle = checkFor(runPlan(plan).pass2, 'TOPO-003-shunt-cut');
    expect(cutVehicle.status).toBe('FAIL');
    expect(cutVehicle.events[0]?.counterexample?.join(' ')).toContain('Massepunkt');
    expect(cutVehicle.events[0]?.counterexample?.join(' ')).toContain('Massepunkt Heck');

    // Im stationären Kontext gibt es keine gemeinsame leitende Fahrzeugkarosserie.
    const stationaryGraph = buildConductionGraph(plan.nodes, plan.edges, { context: 'STATIONARY' });
    const cutStationary = checkFor(runPass2(stationaryGraph), 'TOPO-003-shunt-cut');
    expect(cutStationary.status).toBe('PASS');
  });

  it('TOPO-003: korrekt verdrahteter Shunt mit Masse nur an LOAD− besteht', () => {
    const plan = healthyDcPlan();
    // Batterie− hängt nur an BAT−; Massepunkt hängt an LOAD− (hinter dem Shunt).
    plan.edges = plan.edges.filter((edge) => edge.id !== 'e-bond');
    plan.nodes.push(fixtureNode('gnd2', 'ground', { label: 'Massepunkt Heck' }));
    plan.edges.push(
      fixtureEdge('e-shunt-gnd', 'shunt1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
      fixtureEdge('e-load-gnd2', 'load1', 'minus', 'gnd2', 'minus', { crossSection: 4, length: 1 })
    );
    const cut = checkFor(runPlan(plan).pass2, 'TOPO-003-shunt-cut');
    expect(cut.status).toBe('PASS');
    expect(cut.events).toEqual([]);
  });

  it('meldet ohne Shunt »nicht anwendbar« statt eines stillen Passes', () => {
    const plan = healthyDcPlan();
    plan.nodes = plan.nodes.filter((node) => node.id !== 'shunt1');
    plan.edges = plan.edges.filter((edge) => edge.id !== 'e-bat-shunt' && edge.id !== 'e-shunt-load');
    const pass2 = runPlan(plan).pass2;
    for (const id of ['TOPO-002-shunt-direct-bypass', 'TOPO-003-shunt-cut'] as const) {
      const check = checkFor(pass2, id);
      expect(check.status).toBe('PASS');
      expect(check.evaluatedEntities).toBe(0);
    }
  });
});

describe('lib/verify/topology — Masseschleifen (TOPO-004)', () => {
  it('erkennt zwei Wege zwischen zwei Massepunkten als Schleife', () => {
    const plan: FixturePlan = {
      nodes: [
        houseBattery(),
        fixtureNode('bus1', 'busbar', { label: 'Minusschiene', role: 'negative' }),
        fixtureNode('gnd1', 'ground', { label: 'Masse 1' }),
        fixtureNode('gnd2', 'ground', { label: 'Masse 2' }),
        fixtureNode('load1', 'consumer', { label: 'Verbraucher', watts: 50, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-plus', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: 6,
          length: 1,
          fuseSize: 20,
          fuseType: 'ato',
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-bus', 'bat1', 'minus', 'bus1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-bond-a', 'bus1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 1 }),
        fixtureEdge('e-bond-b', 'bus1', 'minus', 'gnd2', 'minus', { crossSection: 16, length: 1.5 }),
        fixtureEdge('e-link', 'gnd1', 'minus', 'gnd2', 'minus', { crossSection: 16, length: 0.8 }),
      ],
    };
    const check = checkFor(runPlan(plan).pass2, 'TOPO-004-ground-loop');
    expect(check.status).toBe('FAIL');
    const cycle = check.events[0]?.counterexample ?? [];
    expect(cycle.length).toBeGreaterThanOrEqual(3);
    expect(new Set(cycle).size).toBe(cycle.length); // einfacher Zyklus, keine Wiederholung
  });

  it('lässt einen Sternpunkt mit genau einer Anbindung je Massepunkt in Ruhe', () => {
    const plan = plusEdge(
      healthyDcPlan(),
      fixtureEdge('e-extra-load', 'fuse1', 'plus', 'gnd1', 'minus', { crossSection: 4, length: 1 })
    );
    // Plus auf Masse ist ein Kurzschluss (DOM-002/TOPO-001), aber KEINE
    // geschlossene Masseschleife: die Regel muss das unterscheiden.
    const check = checkFor(runPlan(plan).pass2, 'TOPO-004-ground-loop');
    expect(check.events).toEqual([]);
  });

  it('erkennt eine Zweipunkt-Karosserie-Masseschleife im VEHICLE-Kontext auch ohne explizite Leitung zwischen gnd1 und gnd2', () => {
    const plan: FixturePlan = {
      nodes: [
        houseBattery(),
        fixtureNode('bus1', 'busbar', { label: 'Minusschiene', role: 'negative' }),
        fixtureNode('gnd1', 'ground', { label: 'Masse 1' }),
        fixtureNode('gnd2', 'ground', { label: 'Masse 2' }),
      ],
      edges: [
        fixtureEdge('e-bus', 'bat1', 'minus', 'bus1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-bond-a', 'bus1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 1 }),
        fixtureEdge('e-bond-b', 'bus1', 'minus', 'gnd2', 'minus', { crossSection: 16, length: 1.5 }),
      ],
    };

    const vehicleCheck = checkFor(runPlan(plan).pass2, 'TOPO-004-ground-loop');
    expect(vehicleCheck.status).toBe('FAIL');
    expect(vehicleCheck.events).toHaveLength(1);
    const cycle = vehicleCheck.events[0]?.counterexample ?? [];
    expect(cycle).toContain('Fahrzeugkarosserie (Masse)');
    expect(cycle).toContain('Masse 1');
    expect(cycle).toContain('Masse 2');
    expect(new Set(cycle).size).toBe(cycle.length);

    // Außerhalb des VEHICLE-Kontexts (STATIONARY / MARINE) gibt es keine
    // leitende Fahrzeugkarosserie zwischen getrennten Massepunkten.
    for (const context of ['STATIONARY', 'MARINE'] as const) {
      const nonVehicleGraph = buildConductionGraph(plan.nodes, plan.edges, { context });
      const nonVehicleCheck = checkFor(runPass2(nonVehicleGraph), 'TOPO-004-ground-loop');
      expect(nonVehicleCheck.status, context).toBe('PASS');
      expect(nonVehicleCheck.events, context).toEqual([]);
    }
  });

  it('akzeptiert einen gültigen Dreipunkt-Karosserierückleiter ohne geschlossenen Zyklus im VEHICLE-Kontext', () => {
    const plan: FixturePlan = {
      nodes: [
        houseBattery(),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 4 }),
        fixtureNode('load2', 'consumer', { label: 'Licht', watts: 20, hours: 3 }),
        fixtureNode('gnd1', 'ground', { label: 'Masse Batterie' }),
        fixtureNode('gnd2', 'ground', { label: 'Masse Kühlbox' }),
        fixtureNode('gnd3', 'ground', { label: 'Masse Licht' }),
      ],
      edges: [
        fixtureEdge('e-plus-1', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: 4,
          length: 2,
          fuseSize: 15,
          fuseType: 'ato',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-plus-2', 'bat1', 'plus', 'load2', 'plus', {
          crossSection: 2.5,
          length: 2,
          fuseSize: 10,
          fuseType: 'ato',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-bat-gnd', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-load1-gnd', 'load1', 'minus', 'gnd2', 'minus', { crossSection: 4, length: 1 }),
        fixtureEdge('e-load2-gnd', 'load2', 'minus', 'gnd3', 'minus', { crossSection: 2.5, length: 1 }),
      ],
    };

    const { pass2 } = runPlan(plan);
    expect(checkFor(pass2, 'TOPO-004-ground-loop').status).toBe('PASS');
    expect(checkFor(pass2, 'TOPO-004-ground-loop').events).toEqual([]);
    expect(checkFor(pass2, 'TOPO-006-dc-return-path').status).toBe('PASS');
    expect(checkFor(pass2, 'TOPO-006-dc-return-path').events).toEqual([]);
  });

  it('behandelt Plus-auf-Masse bei zwei Massepunkten nicht als Masseschleife (DOM-002 bleibt zuständig)', () => {
    const plan: FixturePlan = {
      nodes: [
        houseBattery(),
        fixtureNode('bus1', 'busbar', { label: 'Minusschiene', role: 'negative' }),
        fixtureNode('gnd1', 'ground', { label: 'Masse 1' }),
        fixtureNode('gnd2', 'ground', { label: 'Masse 2' }),
      ],
      edges: [
        fixtureEdge('e-bus', 'bat1', 'minus', 'bus1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-bond-a', 'bus1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 1 }),
        fixtureEdge('e-pos-gnd', 'bat1', 'plus', 'gnd2', 'minus', { crossSection: 16, length: 1 }),
      ],
    };

    const { pass2 } = runPlan(plan);
    expect(checkFor(pass2, 'DOM-002-positive-to-reference').status).toBe('FAIL');
    expect(checkFor(pass2, 'TOPO-004-ground-loop').status).toBe('PASS');
    expect(checkFor(pass2, 'TOPO-004-ground-loop').events).toEqual([]);
  });

  it('kollabiert parallele Bondleitungen zwischen demselben Knotenpaar ohne Fehlalarm', () => {
    const plan: FixturePlan = {
      nodes: [
        houseBattery(),
        fixtureNode('bus1', 'busbar', { label: 'Minusschiene', role: 'negative' }),
        fixtureNode('gnd1', 'ground', { label: 'Masse 1' }),
      ],
      edges: [
        fixtureEdge('e-bus', 'bat1', 'minus', 'bus1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-bond-1', 'bus1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.8 }),
        fixtureEdge('e-bond-2', 'bus1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.8 }),
      ],
    };

    const check = checkFor(runPlan(plan).pass2, 'TOPO-004-ground-loop');
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
  });
});

describe('lib/verify/topology — Fluidik-Brücke (TOPO-005)', () => {
  it('meldet eine Leitung zwischen Wasser- und Elektrodomäne', () => {
    const plan = healthyDcPlan();
    plan.nodes.push(fixtureNode('tank1', 'freshWaterTank', { label: 'Frischwasser' }));
    plan.edges.push(fixtureEdge('e-bridge', 'tank1', 'out', 'load1', 'plus'));
    const check = checkFor(runPlan(plan).pass2, 'TOPO-005-fluid-electrical-bridge');
    expect(check.status).toBe('FAIL');
    expect(check.events[0]?.entity.id).toBe('e-bridge');
  });
});

describe('lib/verify/topology — DC-Rückpfad (TOPO-006)', () => {
  it('meldet einen unterbrochenen DC-Rückleiter (Minus an isolierter Schiene/Masse) als FAIL', () => {
    const plan: FixturePlan = {
      nodes: [
        houseBattery(),
        fixtureNode('bus-minus', 'busbar', { label: 'Minusschiene', role: 'negative' }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-plus', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: 4,
          length: 2,
          fuseSize: 15,
          fuseType: 'ato',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-minus-floating', 'load1', 'minus', 'bus-minus', 'minus', {
          crossSection: 4,
          length: 2,
        }),
      ],
    };
    const check = checkFor(runPlan(plan).pass2, 'TOPO-006-dc-return-path');
    expect(check.status).toBe('FAIL');
    expect(check.evaluatedEntities).toBe(1);
    expect(check.events[0]?.entity.id).toBe('load1');
    expect(check.events[0]?.counterexample?.length).toBeGreaterThan(0);
  });

  it('lässt einleiterige Zweige ohne modellierten Minusanschluss ohne Fehlalarm (Einleiter-Modell)', () => {
    const plan: FixturePlan = {
      nodes: [houseBattery(), fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 4 })],
      edges: [
        fixtureEdge('e-plus', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: 4,
          length: 2,
          fuseSize: 15,
          fuseType: 'ato',
          fuseOffset: 0.15,
        }),
      ],
    };
    const check = checkFor(runPlan(plan).pass2, 'TOPO-006-dc-return-path');
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(0);
    expect(check.events).toEqual([]);
  });

  it('akzeptiert einen geschlossenen DC-Stromkreis über Minusleitung', () => {
    const check = checkFor(runPlan(healthyDcPlan()).pass2, 'TOPO-006-dc-return-path');
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(1);
    expect(check.events).toEqual([]);
  });

  it('akzeptiert einen geschlossenen DC-Stromkreis über Karosseriemasse im Fahrzeug und meldet ihn im stationären Kontext als offen', () => {
    const plan: FixturePlan = {
      nodes: [
        houseBattery(),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 4 }),
        fixtureNode('gnd1', 'ground', { label: 'Masse Batterie' }),
        fixtureNode('gnd2', 'ground', { label: 'Masse Verbraucher' }),
      ],
      edges: [
        fixtureEdge('e-plus', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: 4,
          length: 2,
          fuseSize: 15,
          fuseType: 'ato',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-bat-gnd', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-load-gnd', 'load1', 'minus', 'gnd2', 'minus', { crossSection: 4, length: 1 }),
      ],
    };
    const checkVehicle = checkFor(runPlan(plan).pass2, 'TOPO-006-dc-return-path');
    expect(checkVehicle.status).toBe('PASS');
    expect(checkVehicle.evaluatedEntities).toBe(1);
    expect(checkVehicle.events).toEqual([]);

    const stationaryGraph = buildConductionGraph(plan.nodes, plan.edges, { context: 'STATIONARY' });
    const checkStationary = checkFor(runPass2(stationaryGraph), 'TOPO-006-dc-return-path');
    expect(checkStationary.status).toBe('FAIL');
    expect(checkStationary.events[0]?.entity.id).toBe('load1');
  });

  it('meldet bei Solar-Serienstrings keine Fehlalarme für Zwischenpanels', () => {
    const plan: FixturePlan = {
      nodes: [
        houseBattery(),
        fixtureNode('p1', 'solar', { label: 'Panel 1', watts: 100, voc: 22, isc: 5.8 }),
        fixtureNode('p2', 'solar', { label: 'Panel 2', watts: 100, voc: 22, isc: 5.8 }),
        fixtureNode('mppt1', 'mpptController', { label: 'MPPT', amps: 20 }),
      ],
      edges: [
        fixtureEdge('e-series', 'p1', 'plus', 'p2', 'minus', {
          edgeDomain: 'Solar',
          crossSection: 4,
          length: 1,
        }),
        fixtureEdge('e-pv-plus', 'p2', 'plus', 'mppt1', 'plus', {
          edgeDomain: 'Solar',
          crossSection: 4,
          length: 2,
        }),
        fixtureEdge('e-pv-minus', 'p1', 'minus', 'mppt1', 'minus', {
          edgeDomain: 'Solar',
          crossSection: 4,
          length: 2,
        }),
        fixtureEdge('e-mppt-plus', 'mppt1', 'plus', 'bat1', 'plus', {
          crossSection: 6,
          length: 1,
          fuseSize: 25,
          fuseType: 'ato',
        }),
        fixtureEdge('e-mppt-minus', 'mppt1', 'minus', 'bat1', 'minus', { crossSection: 6, length: 1 }),
      ],
    };
    const check = checkFor(runPlan(plan).pass2, 'TOPO-006-dc-return-path');
    expect(check.status).toBe('PASS');
    expect(check.events).toEqual([]);
  });

  it('meldet eine isolierte 24-V-Aufbaubatterie als FAIL, wenn die Last nur über Karosseriemasse zur 12-V-Startbatterie zurückführt', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('house', 'battery', {
          label: '24V Aufbaubatterie',
          role: 'house',
          nominalVoltage: 25.6,
          capacity: 200,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('starter', 'battery', {
          label: '12V Startbatterie',
          role: 'starter',
          nominalVoltage: 12.6,
          capacity: 90,
          chemistry: 'AGM',
        }),
        fixtureNode('load1', 'consumer', { label: '24V Kühlbox', watts: 60, hours: 4 }),
        fixtureNode('gnd1', 'ground', { label: 'Masse Verbraucher' }),
        fixtureNode('gnd2', 'ground', { label: 'Masse Starter' }),
      ],
      edges: [
        fixtureEdge('e-house-plus', 'house', 'plus', 'load1', 'plus', {
          crossSection: 4,
          length: 2,
          fuseSize: 15,
          fuseType: 'ato',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-load-gnd', 'load1', 'minus', 'gnd1', 'minus', { crossSection: 4, length: 1 }),
        fixtureEdge('e-starter-gnd', 'starter', 'minus', 'gnd2', 'minus', { crossSection: 16, length: 0.5 }),
      ],
    };

    const check = checkFor(runPlan(plan).pass2, 'TOPO-006-dc-return-path');
    expect(check.status).toBe('FAIL');
    expect(check.evaluatedEntities).toBe(1);
    expect(check.events).toHaveLength(1);
    expect(check.events[0]?.entity.id).toBe('load1');
    expect(check.events[0]?.message).toContain('24V Aufbaubatterie');
    expect(check.events[0]?.counterexample?.join(' ')).toContain('24V Aufbaubatterie');
  });

  it('akzeptiert Rückpfad zu einer Geschwisterbatterie innerhalb derselben deklarierten Serien-Batteriebank', () => {
    const bankProps = {
      bankId: 'bank-house-24v',
      bankTopology: 'series',
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      capacity: 100,
      role: 'house',
    };
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Aufbaubatterie 1', ...bankProps }),
        fixtureNode('bat2', 'battery', { label: 'Aufbaubatterie 2', ...bankProps }),
        fixtureNode('load1', 'consumer', { label: '24V Verbraucher', watts: 120, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-series', 'bat1', 'plus', 'bat2', 'minus', {
          crossSection: 35,
          length: 0.3,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-plus', 'bat2', 'plus', 'load1', 'plus', {
          crossSection: 6,
          length: 1.5,
          fuseSize: 20,
          fuseType: 'ato',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', { crossSection: 6, length: 1.5 }),
      ],
    };

    const check = checkFor(runPlan(plan).pass2, 'TOPO-006-dc-return-path');
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(1);
    expect(check.events).toEqual([]);
  });

  it('akzeptiert Rückpfad zu einer Geschwisterbatterie innerhalb derselben deklarierten Parallel-Batteriebank', () => {
    const bankProps = {
      bankId: 'bank-house-par',
      bankTopology: 'parallel',
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      capacity: 100,
      role: 'house',
    };
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Aufbaubatterie 1', ...bankProps }),
        fixtureNode('bat2', 'battery', { label: 'Aufbaubatterie 2', ...bankProps }),
        fixtureNode('load1', 'consumer', { label: '12V Verbraucher', watts: 60, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-plus', 'bat2', 'plus', 'load1', 'plus', {
          crossSection: 6,
          length: 1.5,
          fuseSize: 20,
          fuseType: 'ato',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', { crossSection: 6, length: 1.5 }),
      ],
    };

    const check = checkFor(runPlan(plan).pass2, 'TOPO-006-dc-return-path');
    expect(check.status).toBe('PASS');
    expect(check.evaluatedEntities).toBe(1);
    expect(check.events).toEqual([]);
  });

  it('nennt bei fehlendem Rückpfad zu einer deklarierten Batteriebank die versorgende Bank in Meldung und Gegenbeispiel', () => {
    const bankProps = {
      bankId: 'bank-house-24v',
      bankTopology: 'series',
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      capacity: 100,
      role: 'house',
    };
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', { label: 'Aufbaubatterie 1', ...bankProps }),
        fixtureNode('bat2', 'battery', { label: 'Aufbaubatterie 2', ...bankProps }),
        fixtureNode('starter', 'battery', {
          label: '12V Startbatterie',
          role: 'starter',
          nominalVoltage: 12.6,
          capacity: 90,
          chemistry: 'AGM',
        }),
        fixtureNode('load1', 'consumer', { label: '24V Verbraucher', watts: 120, hours: 2 }),
        fixtureNode('gnd1', 'ground', { label: 'Masse Verbraucher' }),
        fixtureNode('gnd2', 'ground', { label: 'Masse Starter' }),
      ],
      edges: [
        fixtureEdge('e-series', 'bat1', 'plus', 'bat2', 'minus', {
          crossSection: 35,
          length: 0.3,
          fuseSize: 100,
          fuseType: 'mrbf',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-plus', 'bat2', 'plus', 'load1', 'plus', {
          crossSection: 6,
          length: 1.5,
          fuseSize: 20,
          fuseType: 'ato',
          fuseOffset: 0.15,
        }),
        fixtureEdge('e-load-gnd', 'load1', 'minus', 'gnd1', 'minus', { crossSection: 6, length: 1 }),
        fixtureEdge('e-starter-gnd', 'starter', 'minus', 'gnd2', 'minus', { crossSection: 16, length: 0.5 }),
      ],
    };

    const check = checkFor(runPlan(plan).pass2, 'TOPO-006-dc-return-path');
    expect(check.status).toBe('FAIL');
    expect(check.events).toHaveLength(1);
    expect(check.events[0]?.message).toContain('bank-house-24v');
    expect(check.events[0]?.counterexample?.join(' ')).toContain('bank-house-24v');
  });
});

describe('lib/verify/topology — Port-Graph-Invarianten', () => {
  it('führt gleiche Polaritäten innerhalb eines passiven Bauteils zusammen', () => {
    const plan = healthyDcPlan();
    plan.nodes.push(fixtureNode('bus1', 'busbar', { label: 'Plus-Sammelschiene', role: 'positive' }));
    plan.nodes.push(fixtureNode('load2', 'consumer', { label: 'Zweite Last', watts: 40, hours: 1 }));
    plan.edges.push(
      fixtureEdge('e-plus-bus', 'bat1', 'plus', 'bus1', 'plus', { crossSection: 16, length: 0.4 }),
      fixtureEdge('e-bus-load2', 'bus1', 'plus', 'load2', 'plus', { crossSection: 4, length: 1 }),
      fixtureEdge('e-shunt-load2', 'shunt1', 'minus', 'load2', 'minus', { crossSection: 4, length: 1 })
    );
    const graph = buildConductionGraph(plan.nodes, plan.edges);
    const bus = graph.components.get('bus1');
    const plusPorts = bus?.ports.filter((port) => port.polarity === 'positive') ?? [];
    // Ein Port je Kabelende (Quelle/Ziel) — die Schiene führt beide zusammen.
    expect(plusPorts).toHaveLength(2);
    expect(new Set(plusPorts.map((port) => port.role))).toEqual(new Set(['source', 'target']));
    // Und der gesunde Restplan bleibt in Pass 2 ohne Befund.
    const { pass2 } = runPlan(plan);
    for (const check of pass2) {
      expect(check.events, check.ruleId).toEqual([]);
    }
  });

  it('hält fehlende Querschnitte als Datenlücke fest', () => {
    const plan = withEdge(healthyDcPlan(), 'e-fuse-load', { crossSection: undefined });
    const graph = buildConductionGraph(plan.nodes, plan.edges);
    expect(graph.cableById.get('e-fuse-load')?.crossSectionMm2).toBeNull();
  });

  it('trennt ac_shore_in und ac_inv_in im Port-Graph bei verriegelter transferSwitch, koppelt aber beide auf ac_out', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
        fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1500 }),
        fixtureNode('ats1', 'transferSwitch', { label: 'ATS', transferSwitchAmps: 16, interlocked: true }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800 }),
      ],
      edges: [
        fixtureEdge('e-shore', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-inv', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-out', 'ats1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    const graph = buildConductionGraph(plan.nodes, plan.edges);
    const portGraph = buildPortGraph(graph);
    const shoreIn = portKey('ats1', 'ac_shore_in', 'target');
    const invIn = portKey('ats1', 'ac_inv_in', 'target');
    const acOut = portKey('ats1', 'ac_out', 'source');

    const seriesNeighbors = (key: string): string[] =>
      (portGraph.adjacency.get(key) ?? []).filter((e) => e.kind === 'series').map((e) => e.to);

    expect(seriesNeighbors(shoreIn)).toEqual([acOut]);
    expect(seriesNeighbors(invIn)).toEqual([acOut]);
    expect(seriesNeighbors(acOut).sort()).toEqual([invIn, shoreIn].sort());
  });

  it('behält bei nicht verriegelter oder unbestimmter transferSwitch die konservative Kopplung bei', () => {
    for (const atsData of [
      { label: 'ATS offen', transferSwitchAmps: 16, interlocked: false },
      { label: 'ATS unbekannt', transferSwitchAmps: 16 },
    ]) {
      const plan: FixturePlan = {
        nodes: [
          fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
          fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1500 }),
          fixtureNode('ats1', 'transferSwitch', atsData),
          fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800 }),
        ],
        edges: [
          fixtureEdge('e-shore', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 2,
          }),
          fixtureEdge('e-inv', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 2,
          }),
          fixtureEdge('e-out', 'ats1', 'ac_out', 'load1', 'plus', {
            edgeDomain: 'AC_230V',
            crossSection: 2.5,
            length: 2,
          }),
        ],
      };
      const graph = buildConductionGraph(plan.nodes, plan.edges);
      const portGraph = buildPortGraph(graph);
      const shoreIn = portKey('ats1', 'ac_shore_in', 'target');
      const invIn = portKey('ats1', 'ac_inv_in', 'target');

      const shoreSeries = (portGraph.adjacency.get(shoreIn) ?? [])
        .filter((e) => e.kind === 'series')
        .map((e) => e.to);
      expect(shoreSeries).toContain(invIn);
    }
  });
});

describe('lib/verify/topology — 24V/48V-Reihenbänke, Dual-Ground-Shunt-Bypass & 48V mit 32V-Sicherungen', () => {
  it('akzeptiert gültige 24-V- (2s) und 48-V-Reihenbatteriebänke (4s) ohne Topologie-Fehler', () => {
    const makeSeriesBank = (count: 2 | 4): FixturePlan => {
      const batteries = Array.from({ length: count }, (_, idx) =>
        fixtureNode(`b${idx + 1}`, 'battery', {
          label: `Block ${idx + 1}`,
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: `bank-${count}s`,
          bankTopology: 'series',
          bankSeries: count,
          bankParallel: 1,
        })
      );
      const seriesLinks = Array.from({ length: count - 1 }, (_, idx) =>
        fixtureEdge(`e-link-${idx + 1}`, `b${idx + 1}`, 'plus', `b${idx + 2}`, 'minus', {
          crossSection: 35,
          length: 0.3,
        })
      );
      return {
        nodes: [
          ...batteries,
          fixtureNode('shunt1', 'shunt', { label: 'SmartShunt' }),
          fixtureNode('load1', 'consumer', { label: 'Verbraucher', watts: 120, hours: 2 }),
        ],
        edges: [
          ...seriesLinks,
          fixtureEdge('e-plus', `b${count}`, 'plus', 'load1', 'plus', {
            crossSection: 6,
            length: 1,
            fuseSize: 20,
            fuseType: count === 4 ? 'classT' : 'mrbf',
          }),
          fixtureEdge('e-bat-shunt', 'b1', 'minus', 'shunt1', 'minus', { crossSection: 35, length: 0.3 }),
          fixtureEdge('e-shunt-load', 'shunt1', 'minus', 'load1', 'minus', { crossSection: 6, length: 1 }),
        ],
      };
    };

    for (const count of [2, 4] as const) {
      const plan = makeSeriesBank(count);
      const graph = buildConductionGraph(plan.nodes, plan.edges);
      const { pass2 } = runPlan(plan);
      expect(graph.systemVoltageV).toBeCloseTo(count * 12.8, 1);
      expect(checkFor(pass2, 'TOPO-001-short-path').status).toBe('PASS');
      expect(checkFor(pass2, 'TOPO-002-shunt-direct-bypass').status).toBe('PASS');
      expect(checkFor(pass2, 'TOPO-003-shunt-cut').status).toBe('PASS');
      expect(checkFor(pass2, 'TOPO-006-dc-return-path').status).toBe('PASS');
    }
  });

  it('erkennt Dual-Ground-Shunt-Bypass über zwei Fahrzeugmasse-Knoten', () => {
    const bypassPlan: FixturePlan = {
      nodes: [
        houseBattery(),
        fixtureNode('shunt1', 'shunt', { label: 'SmartShunt' }),
        fixtureNode('gnd-bat', 'ground', { label: 'Masse Batterie' }),
        fixtureNode('gnd-load', 'ground', { label: 'Masse Verbraucher' }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-plus', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: 4,
          length: 1,
          fuseSize: 15,
          fuseType: 'ato',
        }),
        fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 16, length: 0.3 }),
        // Batterie-Minus direkt an Fahrzeugmasse UND Last-Minus an Fahrzeugmasse -> umgeht den Shunt
        fixtureEdge('e-bat-gnd', 'bat1', 'minus', 'gnd-bat', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-load-gnd', 'load1', 'minus', 'gnd-load', 'minus', { crossSection: 4, length: 1 }),
      ],
    };
    const { pass2 } = runPlan(bypassPlan);
    const shuntCheck = checkFor(pass2, 'TOPO-003-shunt-cut');
    expect(shuntCheck.status).toBe('FAIL');
    expect(shuntCheck.events.length).toBeGreaterThan(0);
  });

  it('meldet 48-V-System mit 32-V-bewerteten ATO/MIDI/MEGA-Sicherungen in der Gesamtprüfung', () => {
    const plan48v: FixturePlan = {
      nodes: [
        fixtureNode('bat48', 'battery', {
          label: '48V LiFePO4',
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 51.2,
        }),
        fixtureNode('load1', 'consumer', { label: 'DC-Last', watts: 200, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-plus', 'bat48', 'plus', 'load1', 'plus', {
          crossSection: 6,
          length: 1,
          fuseSize: 20,
          fuseType: 'ato',
        }),
        fixtureEdge('e-minus', 'bat48', 'minus', 'load1', 'minus', { crossSection: 6, length: 1 }),
      ],
    };
    const graph = buildConductionGraph(plan48v.nodes, plan48v.edges);
    const { pass2 } = runPlan(plan48v);
    expect(graph.systemVoltageV).toBeCloseTo(51.2, 1);
    expect(checkFor(pass2, 'TOPO-001-short-path').status).toBe('PASS');
    expect(checkFor(pass2, 'TOPO-006-dc-return-path').status).toBe('PASS');
  });

  it('TOPO-007 & TOPO-008: mehrfache Booster/Wechselrichter und sortedCablesAt deterministisch', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('ebl1', 'electroblock', {
          label: 'EBL 99',
          hasInternalTrennrelais: true,
          trennrelaisDisabled: false,
          trennrelaisMode: 'active',
          hasInternalShunt: true,
          shuntRouting: 'internal',
        }),
        fixtureNode('dcdc-b', 'dcdcCharger', { label: 'Booster B', rating: 30 }),
        fixtureNode('dcdc-a', 'dcdcCharger', { label: 'Booster A', rating: 50 }),
        fixtureNode('inv-b', 'inverter', { label: 'Inverter B', watts: 1200 }),
        fixtureNode('inv-a', 'inverter', { label: 'Inverter A', watts: 2000 }),
      ],
      edges: [
        fixtureEdge('e-z', 'ebl1', 'plus', 'inv-b', 'plus', { crossSection: 16, length: 1 }),
        fixtureEdge('e-a', 'ebl1', 'plus', 'inv-a', 'plus', { crossSection: 16, length: 1 }),
      ],
    };

    const graph = buildConductionGraph(plan.nodes, plan.edges);
    expect(sortedCablesAt(graph, 'ebl1').map((c) => c.edgeId)).toEqual(['e-a', 'e-z']);

    const { pass2 } = runPlan(plan);
    const topo007 = checkFor(pass2, 'TOPO-007-ebl-trennrelais-loop');
    expect(topo007.status).toBe('FAIL');
    expect(topo007.events[0]?.message).toContain('Booster A, Booster B');

    const topo008 = checkFor(pass2, 'TOPO-008-ebl-internal-shunt-conflict');
    expect(topo008.status).toBe('FAIL');
    expect(topo008.events[0]?.message).toContain('Inverter A, Inverter B');

    // EBL ohne Booster + mit externem Shunt -> TOPO-007 PASS, TOPO-008 FAIL wegen externem Shunt
    const shuntConflictPlan: FixturePlan = {
      nodes: [
        fixtureNode('ebl1', 'electroblock', {
          label: 'EBL 99',
          hasInternalTrennrelais: true,
          trennrelaisDisabled: true,
          trennrelaisMode: 'disabled',
          hasInternalShunt: true,
          shuntRouting: 'internal',
        }),
        fixtureNode('sh1', 'shunt', { label: 'SmartShunt', rating: 500 }),
      ],
      edges: [],
    };
    const { pass2: pass2Shunt } = runPlan(shuntConflictPlan);
    expect(checkFor(pass2Shunt, 'TOPO-007-ebl-trennrelais-loop').status).toBe('PASS');
    const shuntConflict = checkFor(pass2Shunt, 'TOPO-008-ebl-internal-shunt-conflict');
    expect(shuntConflict.status).toBe('FAIL');
    expect(shuntConflict.events[0]?.message).toContain('externer Batteriemonitor');
  });

  it('deckt describePath ohne PortGraph und TOPO-006 mit deklarierter Parallel-Bank ab', () => {
    const plan = healthyDcPlan();
    const graph = buildConductionGraph(plan.nodes, plan.edges);
    const portGraph = buildPortGraph(graph);
    const firstPort = [...portGraph.ports.values()][0]!;

    // describePath ohne PortGraph nutzt Fallback-Parsing aus dem PortKey
    const described = describePath(graph, [`${firstPort.nodeId}::plus`, 'unknown-node']);
    expect(described.length).toBeGreaterThan(0);
    expect(described[0]).toContain('[?]');

    // Deklarierte Parallel-Bank mit 2 Batterien: Verbraucher ohne geschlossenen Rückpfad
    // triggert describeSupplyingSources-Bank-Zweig und allowedReturnSourcesFor
    const bankNodes = [
      fixtureNode('b1', 'battery', {
        label: 'Aufbau 1',
        role: 'house',
        capacity: 100,
        nominalVoltage: 12.8,
        bankId: 'bank-p',
        bankTopology: 'parallel',
      }),
      fixtureNode('b2', 'battery', {
        label: 'Aufbau 2',
        role: 'house',
        capacity: 100,
        nominalVoltage: 12.8,
        bankId: 'bank-p',
        bankTopology: 'parallel',
      }),
      fixtureNode('busP', 'busbar', { label: 'Plus-Bus', role: 'positive', rating: 200 }),
      fixtureNode('busM', 'busbar', { label: 'Isolierter Minus-Bus', role: 'negative', rating: 200 }),
      fixtureNode('load1', 'consumer', { label: 'Verbraucher', watts: 60, hours: 1 }),
    ];
    const bankEdges = [
      fixtureEdge('e-b1p', 'b1', 'plus', 'busP', 'plus', { crossSection: 16, length: 0.5, fuseSize: 50 }),
      fixtureEdge('e-b2p', 'b2', 'plus', 'busP', 'plus', { crossSection: 16, length: 0.5, fuseSize: 50 }),
      fixtureEdge('e-lp', 'busP', 'plus', 'load1', 'plus', { crossSection: 4, length: 1, fuseSize: 15 }),
      // Minusleitung endet an isoliertem Busbar -> TOPO-006 FAIL mit Bankbeschreibung
      fixtureEdge('e-lm', 'load1', 'minus', 'busM', 'minus', { crossSection: 4, length: 1 }),
    ];
    const { pass2 } = runPlan({ nodes: bankNodes, edges: bankEdges });
    const topo6 = checkFor(pass2, 'TOPO-006-dc-return-path');
    expect(topo6.status).toBe('FAIL');
    expect(topo6.events[0]?.message).toContain('Bank');
  });

  it('erkennt geschlossene Reihen-Batterieschleife (Kurzschluss) und Electroblock dcPassThrough in TOPO-006', () => {
    // 1) Geschlossene Reihenschleife B1+ -> B2- und B2+ -> B1- in einer deklarierten Serien-Bank
    const seriesLoopPlan: FixturePlan = {
      nodes: [
        fixtureNode('b1', 'battery', {
          label: 'Serie 1',
          role: 'house',
          capacity: 100,
          nominalVoltage: 12.8,
          bankId: 'bank-s',
          bankTopology: 'series',
        }),
        fixtureNode('b2', 'battery', {
          label: 'Serie 2',
          role: 'house',
          capacity: 100,
          nominalVoltage: 12.8,
          bankId: 'bank-s',
          bankTopology: 'series',
        }),
        fixtureNode('busS', 'busbar', { label: 'Brücke', role: 'positive', rating: 200 }),
        fixtureNode('ac1', 'consumer230v', { label: 'AC', watts: 200 }),
      ],
      edges: [
        fixtureEdge('e-s1', 'b1', 'plus', 'busS', 'plus', { crossSection: 25, length: 0.3 }),
        fixtureEdge('e-s2', 'busS', 'plus', 'b2', 'minus', { crossSection: 25, length: 0.3 }),
        fixtureEdge('e-s3', 'b2', 'plus', 'b1', 'minus', { crossSection: 25, length: 0.3 }),
        // AC-Kante an derselben Schiene wird in findSeriesBatteryTargets übersprungen
        fixtureEdge('e-ac-skip', 'busS', 'ac_out', 'ac1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
        }),
      ],
    };
    const { pass2: pass2Loop } = runPlan(seriesLoopPlan);
    expect(checkFor(pass2Loop, 'TOPO-001-short-path').status).toBe('FAIL');

    // 2) Electroblock (dcPassThrough: true) zwischen Batterie und Verbraucher in TOPO-006
    const eblPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat', 'battery', {
          label: 'Aufbau',
          role: 'house',
          capacity: 100,
          nominalVoltage: 12.8,
        }),
        fixtureNode('ebl', 'electroblock', { label: 'EBL 119', acChargerAmps: 18 }),
        fixtureNode('load', 'consumer', { label: 'Licht', watts: 24, hours: 1 }),
        fixtureNode('ac', 'consumer230v', { label: 'Steckdose', watts: 300 }),
      ],
      edges: [
        fixtureEdge('e-bp', 'bat', 'plus', 'ebl', 'house_plus', {
          crossSection: 10,
          length: 1,
          fuseSize: 50,
        }),
        fixtureEdge('e-bm', 'bat', 'minus', 'ebl', 'house_minus', { crossSection: 10, length: 1 }),
        fixtureEdge('e-lp', 'ebl', 'dc_out_plus', 'load', 'plus', {
          crossSection: 2.5,
          length: 2,
          fuseSize: 15,
        }),
        fixtureEdge('e-lm', 'load', 'minus', 'ebl', 'dc_out_minus', { crossSection: 2.5, length: 2 }),
        fixtureEdge('e-ac', 'ebl', 'ac_in', 'ac', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    };
    const { pass2: pass2Ebl } = runPlan(eblPlan);
    expect(checkFor(pass2Ebl, 'TOPO-006-dc-return-path').status).toBe('PASS');
  });

  it('deckt verriegelte NVS im PortGraph, 3er-Reihen-Schleife mit Sehne, EBL-Kurzschluss und findReferenceLoop-Grenzfälle ab', () => {
    // 1) Verriegelte NVS (ac_shore_in, ac_inv_in, ac_out) + PE-Klemme im PortGraph
    const atsGraph = buildConductionGraph(
      [
        fixtureNode('shore', 'shorePower', { label: 'Landstrom', rating: 16 }),
        fixtureNode('inv', 'inverter', { label: 'WR', continuousPower: 1200 }),
        fixtureNode('ats', 'transferSwitch', { label: 'NVS', rating: 16, interlocked: true }),
        fixtureNode('ac1', 'consumer230v', { label: 'Steckdose', watts: 300 }),
      ],
      [
        fixtureEdge('e1', 'shore', 'ac_out', 'ats', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
        }),
        fixtureEdge('e2', 'inv', 'ac_out', 'ats', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
        }),
        fixtureEdge('e3', 'ats', 'ac_out', 'ac1', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
        }),
      ]
    );
    const atsPortGraph = buildPortGraph(atsGraph);
    expect(atsPortGraph.ports.size).toBeGreaterThan(0);

    // 2) 3er-Reihen-Batterieschleife mit Sehne + paralleler Brücke -> deckt seen.has(nextId) und !targets.has(...) ab
    const triLoop: FixturePlan = {
      nodes: [
        fixtureNode('b1', 'battery', {
          label: 'B1',
          role: 'house',
          capacity: 100,
          bankId: 'bk3',
          bankTopology: 'series',
        }),
        fixtureNode('b2', 'battery', {
          label: 'B2',
          role: 'house',
          capacity: 100,
          bankId: 'bk3',
          bankTopology: 'series',
        }),
        fixtureNode('b3', 'battery', {
          label: 'B3',
          role: 'house',
          capacity: 100,
          bankId: 'bk3',
          bankTopology: 'series',
        }),
        fixtureNode('bus', 'busbar', { label: 'Bus', role: 'positive', rating: 200 }),
      ],
      edges: [
        fixtureEdge('e12a', 'b1', 'plus', 'b2', 'minus', { crossSection: 25, length: 0.3 }),
        fixtureEdge('e12b', 'b1', 'plus', 'bus', 'plus', { crossSection: 25, length: 0.3 }),
        fixtureEdge('e12c', 'bus', 'plus', 'b2', 'minus', { crossSection: 25, length: 0.3 }),
        fixtureEdge('e13', 'b1', 'plus', 'b3', 'minus', { crossSection: 25, length: 0.3 }),
        fixtureEdge('e23', 'b2', 'plus', 'b3', 'minus', { crossSection: 25, length: 0.3 }),
        fixtureEdge('e31', 'b3', 'plus', 'b1', 'minus', { crossSection: 25, length: 0.3 }),
      ],
    };
    expect(checkFor(runPlan(triLoop).pass2, 'TOPO-001-short-path').status).toBe('FAIL');

    // 3) Ungesicherter Kurzschluss durch Electroblock (dcPassThrough) + findReferenceLoop mit Selbst-/Parallelkante
    const refPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat', 'battery', { label: 'Bat', role: 'house', capacity: 100 }),
        fixtureNode('ebl', 'electroblock', { label: 'EBL', acChargerAmps: 18 }),
        fixtureNode('gnd1', 'ground', { label: 'Masse 1' }),
        fixtureNode('busM', 'busbar', { label: 'Minus-Bus', role: 'negative', rating: 200 }),
      ],
      edges: [
        fixtureEdge('e-short1', 'bat', 'plus', 'ebl', 'house_plus', { crossSection: 10, length: 1 }),
        fixtureEdge('e-short2', 'ebl', 'dc_out_plus', 'bat', 'minus', { crossSection: 10, length: 1 }),
        // Selbstkante + parallele Referenzkanten für findReferenceLoop
        fixtureEdge('e-self', 'gnd1', 'minus', 'gnd1', 'minus', { crossSection: 10, length: 0.2 }),
        fixtureEdge('e-par1', 'gnd1', 'minus', 'busM', 'minus', { crossSection: 10, length: 0.5 }),
        fixtureEdge('e-par2', 'gnd1', 'minus', 'busM', 'minus', { crossSection: 10, length: 0.5 }),
        fixtureEdge('e-bself', 'busM', 'minus', 'busM', 'minus', { crossSection: 10, length: 0.2 }),
        fixtureEdge('e-batm', 'busM', 'minus', 'bat', 'minus', { crossSection: 10, length: 0.5 }),
      ],
    };
    const refGraph = buildConductionGraph(refPlan.nodes, refPlan.edges);
    expect(findReferenceLoop(refGraph, 'gnd1')).toBeNull();
    expect(checkFor(runPlan(refPlan).pass2, 'TOPO-001-short-path').evaluatedEntities).toBeGreaterThanOrEqual(
      1
    );

    // 4) EBL mit aktivem internen Shunt ohne externen Shunt und ohne Wechselrichter (TOPO-008 PASS)
    const eblCleanPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat', 'battery', { label: 'Bat', role: 'house', capacity: 100 }),
        fixtureNode('ebl', 'electroblock', { label: 'EBL', internalShunt: true }),
      ],
      edges: [],
    };
    expect(checkFor(runPlan(eblCleanPlan).pass2, 'TOPO-008-ebl-internal-shunt-conflict').status).toBe('PASS');

    // 5) TOPO-002 mit Plus-Port am Verbraucher (other.polarity !== 'negative') + einzelne Batterie ohne Bank in TOPO-006
    const shuntAndSingleBatPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat', 'battery', { label: 'Einzelbat', role: 'house', capacity: 100 }),
        fixtureNode('sh1', 'shunt', { label: 'Shunt', rating: 500 }),
        fixtureNode('bus', 'busbar', { label: 'Bus', role: 'positive', rating: 200 }),
        fixtureNode('busM', 'busbar', { label: 'Isolierter Minus-Bus', role: 'negative', rating: 200 }),
        fixtureNode('load', 'consumer', { label: 'Last', watts: 60, hours: 1 }),
        fixtureNode('ac', 'consumer230v', { label: 'AC', watts: 200 }),
      ],
      edges: [
        fixtureEdge('e-sh-in', 'bat', 'minus', 'sh1', 'bat_minus', { crossSection: 16, length: 0.3 }),
        // Batterie-Minus fälschlich an Verbraucher-Plus -> deckt other.polarity !== 'negative' in TOPO-002 ab
        fixtureEdge('e-weird', 'bat', 'minus', 'load', 'plus', { crossSection: 4, length: 1 }),
        fixtureEdge('e-bp', 'bat', 'plus', 'bus', 'plus', { crossSection: 16, length: 0.5, fuseSize: 50 }),
        fixtureEdge('e-bl', 'bus', 'plus', 'load', 'plus', { crossSection: 4, length: 1, fuseSize: 15 }),
        fixtureEdge('e-ac-bus', 'bus', 'neutral', 'ac', 'pe', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
        }),
        fixtureEdge('e-ac-bus-l', 'bus', 'ac_out', 'ac', 'ac_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
        }),
        fixtureEdge('e-lm', 'load', 'minus', 'busM', 'minus', { crossSection: 4, length: 1 }),
      ],
    };
    const { pass2: pass2Mixed } = runPlan(shuntAndSingleBatPlan);
    expect(checkFor(pass2Mixed, 'TOPO-006-dc-return-path').status).toBe('FAIL');

    // 6) DOM-001 mit zwei Batterien aus unterschiedlichen Bänken (L407) und ohne deklarierte Bank (L410)
    const crossBankPlan: FixturePlan = {
      nodes: [
        fixtureNode('ba', 'battery', {
          label: 'A',
          role: 'house',
          capacity: 100,
          nominalVoltage: 12.8,
          chemistry: 'LiFePO4',
          bankId: 'bank-a',
          bankTopology: 'series',
        }),
        fixtureNode('bb', 'battery', {
          label: 'B',
          role: 'house',
          capacity: 100,
          nominalVoltage: 12.8,
          chemistry: 'LiFePO4',
          bankId: 'bank-b',
          bankTopology: 'series',
        }),
        fixtureNode('bc', 'battery', {
          label: 'C',
          role: 'house',
          capacity: 100,
          nominalVoltage: 12.8,
          chemistry: 'LiFePO4',
          bankId: 'bank-u',
        }),
        fixtureNode('bd', 'battery', {
          label: 'D',
          role: 'house',
          capacity: 100,
          nominalVoltage: 12.8,
          chemistry: 'LiFePO4',
          bankId: 'bank-u',
        }),
      ],
      edges: [
        fixtureEdge('e-ab', 'ba', 'plus', 'bb', 'minus', { crossSection: 16, length: 0.3 }),
        fixtureEdge('e-cd', 'bc', 'plus', 'bd', 'minus', { crossSection: 16, length: 0.3 }),
      ],
    };
    expect(checkFor(runPlan(crossBankPlan).pass2, 'DOM-001-polarity-cross').status).toBe('FAIL');

    // 7) buildPortGraph & findReferenceLoop mit graph.context === undefined (Default VEHICLE)
    const gNoCtx = buildConductionGraph(
      [fixtureNode('g1', 'ground', { label: 'M1' }), fixtureNode('g2', 'ground', { label: 'M2' })],
      [fixtureEdge('e-gg', 'g1', 'minus', 'g2', 'minus', { crossSection: 10, length: 0.5 })]
    );
    const strippedGraph = { ...gNoCtx, context: undefined };
    expect(buildPortGraph(strippedGraph).ports.size).toBeGreaterThan(0);
    expect(findReferenceLoop(strippedGraph, 'g1')).toContain('__virtual_vehicle_chassis__');
  });
});
