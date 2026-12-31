import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { checkBreakingCapacity } from './ampacity';
import { verificationOptions, type PassContext } from './context';
import { buildConductionGraph } from './graph';
import { RCD_SELECTIVITY_RATIO_HEURISTIC } from './physics';
import { fixtureEdge, fixtureNode, type FixturePlan } from './planFixtures';
import { checkRcdSelectivity } from './protection';
import {
  RULE_IDS,
  RULE_MATRIX,
  isVerificationProfile,
  profileCovers,
  ruleSpec,
  rulesForContext,
} from './rules';
import { checkEblTrennrelaisLoop } from './topology';
import {
  FINDING_KINDS,
  INSTALLATION_CONTEXTS,
  PROVENANCES,
  SEVERITY_ORDER,
  VERIFICATION_PROFILES,
  type ProtectionDevice,
} from './types';

const VERIFY_DIR = __dirname;

/**
 * Alle Regel-IDs, die als String-Literal in der Implementierung vorkommen.
 *
 * Die Matrix ist der Vertrag; die Literale sind die Erfüllung. Findet der Test
 * eine ID in der Implementierung, die die Matrix nicht kennt (oder umgekehrt),
 * ist eine der beiden Seiten gedriftet — genau das soll auffallen.
 */
function implementedRuleIds(): Set<string> {
  const found = new Set<string>();
  const declarations = new Set(['types.ts', 'rules.ts']);
  for (const entry of readdirSync(VERIFY_DIR)) {
    if (!entry.endsWith('.ts') || entry.endsWith('.test.ts')) continue;
    if (declarations.has(entry)) continue;
    const source = readFileSync(join(VERIFY_DIR, entry), 'utf8');
    for (const match of source.matchAll(/'([A-Z]{3,4}-\d{3}-[a-z0-9-]+)'/g)) {
      if (match[1]) found.add(match[1]);
    }
  }
  return found;
}

describe('lib/verify/rules — Matrix-Vertrag', () => {
  it('hat eindeutige IDs und deckt jeden Pass ab', () => {
    expect(new Set(RULE_IDS).size).toBe(RULE_IDS.length);
    expect(RULE_IDS.length).toBeGreaterThanOrEqual(29);
    const passes = new Set(RULE_MATRIX.map((rule) => rule.pass));
    expect([...passes].sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('füllt jedes Pflichtfeld jeder Regel (kein Platzhalter)', () => {
    for (const rule of RULE_MATRIX) {
      expect(rule.title.length, rule.id).toBeGreaterThan(3);
      expect(rule.requirement.length, rule.id).toBeGreaterThan(10);
      expect(rule.standard.length, rule.id).toBeGreaterThan(3);
      expect(rule.formalTest.length, rule.id).toBeGreaterThan(5);
      expect(rule.abortCriterion.length, rule.id).toBeGreaterThan(10);
      expect(SEVERITY_ORDER).toContain(rule.severity);
      expect(FINDING_KINDS).toContain(rule.defaultKind);
      expect(PROVENANCES).toContain(rule.provenance);
      expect(PROVENANCES).toContain(rule.testProvenance);
      expect(VERIFICATION_PROFILES).toContain(rule.profile);
      expect(rule.contexts.length, rule.id).toBeGreaterThan(0);
      for (const context of rule.contexts) expect(INSTALLATION_CONTEXTS).toContain(context);
    }
  });

  it('verlangt für unbewiesene Anforderungen eine ausdrückliche Einschränkung', () => {
    for (const rule of RULE_MATRIX) {
      if (rule.provenance === 'UNVERIFIED' || rule.testProvenance === 'MODEL_ASSUMPTION') {
        expect(rule.limitation, `${rule.id} braucht eine limitation`).toBeTruthy();
      }
    }
  });

  it('belegt Klauselnummern nur dort, wo die Anforderung belegt ist', () => {
    for (const rule of RULE_MATRIX) {
      if (rule.clause !== null) expect(rule.provenance, rule.id).toBe('VERIFIED_NORM');
    }
  });
});

describe('lib/verify/rules — Bijection Matrix ↔ Implementierung', () => {
  it('prüft genau die Regeln, die die Matrix deklariert — keine mehr, keine weniger', () => {
    const implemented = implementedRuleIds();
    const declared = new Set<string>(RULE_IDS);
    const missing = [...declared].filter((id) => !implemented.has(id)).sort();
    const undeclared = [...implemented].filter((id) => !declared.has(id)).sort();
    expect(undeclared, 'implementierte, aber nicht deklarierte Regeln').toEqual([]);
    expect(missing, 'deklarierte, aber nicht implementierte Regeln').toEqual([]);
  });

  it('liefert für jede ID genau eine Spezifikation und wirft bei Unbekanntem', () => {
    for (const id of RULE_IDS) expect(ruleSpec(id).id).toBe(id);
    expect(() => ruleSpec('XXX-999-erfunden' as never)).toThrow(RangeError);
  });
});

describe('lib/verify/rules — Profile und Kontexte', () => {
  it('schaltet Regeln nach Herkunftsstufe frei — niedrigere Stufe ist Teilmenge', () => {
    const norm = rulesForContext('NORM_CORE', 'VEHICLE');
    const camp = rulesForContext('CAMP_MODEL', 'VEHICLE');
    const practice = rulesForContext('PRACTICE', 'VEHICLE');
    for (const rule of norm.applied) {
      expect(
        camp.applied.some((entry) => entry.id === rule.id),
        rule.id
      ).toBe(true);
      expect(
        practice.applied.some((entry) => entry.id === rule.id),
        rule.id
      ).toBe(true);
    }
    expect(camp.applied.length).toBeGreaterThan(norm.applied.length);
    expect(practice.applied.length).toBeGreaterThanOrEqual(camp.applied.length);
    expect(norm.applied.length + norm.skipped.length).toBe(RULE_IDS.length);
    expect(norm.skipped.some((rule) => rule.profile !== 'NORM_CORE')).toBe(true);
  });

  it('filtert nach Installationskontext', () => {
    const vehicle = rulesForContext('PRACTICE', 'VEHICLE');
    const stationary = rulesForContext('PRACTICE', 'STATIONARY');
    expect(vehicle.applied.length).toBeGreaterThan(stationary.applied.length);
    for (const rule of stationary.applied) expect(rule.contexts).toContain('STATIONARY');
  });

  it('prüft die Außenwelt-Eingabe des Profils', () => {
    expect(isVerificationProfile('NORM_CORE')).toBe(true);
    expect(isVerificationProfile('PRACTICE')).toBe(true);
    expect(isVerificationProfile('nope')).toBe(false);
    expect(isVerificationProfile(undefined)).toBe(false);
    expect(profileCovers('PRACTICE', ruleSpec('VDR-001-voltage-drop-edge'))).toBe(true);
    expect(profileCovers('NORM_CORE', ruleSpec('VDR-001-voltage-drop-edge'))).toBe(false);
    expect(profileCovers('CAMP_MODEL', ruleSpec('AMP-001-ib-in-iz'))).toBe(true);
  });
});

function contextOf(plan: FixturePlan): PassContext {
  return {
    nodes: plan.nodes,
    edges: plan.edges,
    graph: buildConductionGraph(plan.nodes, plan.edges),
    options: verificationOptions(),
  };
}

function addUpstreamRcd(
  context: PassContext,
  edgeId: string,
  ratedResidualCurrentA: number,
  selective: boolean
): void {
  const cable = context.graph.cableById.get(edgeId);
  if (!cable) throw new Error(`Kabel ${edgeId} fehlt`);
  const device: ProtectionDevice = {
    type: 'rcd',
    ratedResidualCurrentA,
    residualType: 'A',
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

describe('lib/verify/rules — Semantische Parität Matrix ↔ Live-Prüffunktionen', () => {
  it('RCD-006-rcd-selectivity: RULE_MATRIX stimmt an allen Grenzfällen mit checkRcdSelectivity überein', () => {
    const spec = ruleSpec('RCD-006-rcd-selectivity');
    expect(spec.clause).toBeNull();
    expect(spec.formalTest).toContain('∧');
    expect(spec.formalTest).not.toContain('∨');
    expect(spec.formalTest).toContain(`≥ ${RCD_SELECTIVITY_RATIO_HEURISTIC}`);
    expect(spec.abortCriterion).toContain(
      `nicht selektiv oder Verhältnis < ${RCD_SELECTIVITY_RATIO_HEURISTIC}`
    );
    expect(spec.abortCriterion).not.toContain('nicht selektiv und Verhältnis');
    expect(spec.limitation).toContain(`${RCD_SELECTIVITY_RATIO_HEURISTIC}:1`);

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

    const downstreamA = 0.03;
    const cases: Array<{ label: string; upstreamA: number; selective: boolean; expectedPass: boolean }> = [
      { label: 'nicht selektiv, Verhältnis 1:1', upstreamA: 0.03, selective: false, expectedPass: false },
      { label: 'nicht selektiv, Verhältnis 3,33:1', upstreamA: 0.1, selective: false, expectedPass: false },
      {
        label: 'selektiv (Typ S), Verhältnis 2:1 < 3',
        upstreamA: 0.06,
        selective: true,
        expectedPass: false,
      },
      {
        label: `selektiv (Typ S), exakte Grenze ${RCD_SELECTIVITY_RATIO_HEURISTIC}:1`,
        upstreamA: downstreamA * RCD_SELECTIVITY_RATIO_HEURISTIC,
        selective: true,
        expectedPass: true,
      },
      { label: 'selektiv (Typ S), Verhältnis 3,33:1', upstreamA: 0.1, selective: true, expectedPass: true },
    ];

    for (const sample of cases) {
      const ctx = contextOf(cascadePlan());
      addUpstreamRcd(ctx, 'e-up', sample.upstreamA, sample.selective);
      const result = checkRcdSelectivity(ctx);
      const ratio = sample.upstreamA / downstreamA;
      const specExpectsPass = sample.selective && ratio >= RCD_SELECTIVITY_RATIO_HEURISTIC;
      expect(specExpectsPass, sample.label).toBe(sample.expectedPass);
      expect(result.status, sample.label).toBe(sample.expectedPass ? 'PASS' : 'FAIL');
      if (!sample.expectedPass) {
        expect(result.events[0]?.ruleId, sample.label).toBe(spec.id);
        expect(result.events[0]?.severity, sample.label).toBe(spec.severity);
      }
    }
  });

  it('AMP-004-breaking-capacity: RULE_MATRIX spiegelt Katalog-Nennstrom-Gate und fuseType-Vorbedingung von checkBreakingCapacity wider', () => {
    const spec = ruleSpec('AMP-004-breaking-capacity');
    expect(spec.clause).toBeNull();
    expect(spec.formalTest).toContain('isFuseTypeRatedForCurrent');
    expect(spec.formalTest).toContain('fuseType');
    expect(spec.abortCriterion).toContain('isFuseTypeRatedForCurrent');
    expect(spec.abortCriterion).toContain('fuseType');
    expect(spec.limitation).toContain('fuseType');
    expect(spec.limitation).toContain('fuseBreakingCapacity');
    expect(spec.limitation).toContain('fuseMaxVoltageV');
    expect(spec.limitation).toMatch(/geleert|leeren/i);
    expect(spec.requirement).toContain('Kalt-Voc');
    expect(spec.requirement).toContain('I_sc');
    expect(spec.formalTest).toContain('Kalt-Voc');
    expect(spec.formalTest).toContain('I_sc');
    expect(spec.limitation).toContain('−20 °C');
    expect(spec.limitation).toContain('−0,35 %/K');

    const planWithFuse = (edgePatch: Record<string, unknown>): FixturePlan => ({
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Batterie',
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          internalResistance: 20, // I_k ≈ 640 A <= 1000 A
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

    // Katalog-Gate greift VOR expliziten Datenblatt-Overrides, solange fuseType gesetzt ist
    const outOfRangeWithOverride = checkBreakingCapacity(
      contextOf(
        planWithFuse({
          fuseType: 'ato',
          fuseSize: 80, // außerhalb ATO 1–40 A
          fuseBreakingCapacity: 10_000,
          fuseMaxVoltageV: 80,
        })
      )
    );
    expect(outOfRangeWithOverride.status).toBe('FAIL');
    expect(outOfRangeWithOverride.events[0]?.ruleId).toBe(spec.id);
    expect(outOfRangeWithOverride.events[0]?.severity).toBe(spec.severity);

    const classTBelowMin = checkBreakingCapacity(
      contextOf(
        planWithFuse({
          fuseType: 'classT',
          fuseSize: 20, // unterhalb Class T 100–400 A
        })
      )
    );
    expect(classTBelowMin.status).toBe('FAIL');
    expect(classTBelowMin.events[0]?.ruleId).toBe(spec.id);

    // Nach Leeren von fuseType greifen explizite Datenblatt-Overrides → PASS
    const clearedWithOverride = checkBreakingCapacity(
      contextOf(
        planWithFuse({
          fuseType: undefined,
          fuseSize: 80,
          fuseBreakingCapacity: 10_000,
          fuseMaxVoltageV: 80,
        })
      )
    );
    expect(clearedWithOverride.status).toBe('PASS');

    // Grenzwerte innerhalb des Katalogbereichs → PASS
    const atoUpperBound = checkBreakingCapacity(contextOf(planWithFuse({ fuseType: 'ato', fuseSize: 40 })));
    expect(atoUpperBound.status).toBe('PASS');
    const classTLowerBound = checkBreakingCapacity(
      contextOf(planWithFuse({ fuseType: 'classT', fuseSize: 100 }))
    );
    expect(classTLowerBound.status).toBe('PASS');
  });

  it('TOPO-007-ebl-trennrelais-loop: RULE_MATRIX spiegelt trennrelaisMode-Logik von checkEblTrennrelaisLoop wider', () => {
    const spec = ruleSpec('TOPO-007-ebl-trennrelais-loop');
    expect(spec.clause).toBeNull();
    expect(spec.formalTest).toContain("trennrelaisMode = 'active'");
    expect(spec.formalTest).toContain("'disabled'");
    expect(spec.formalTest).toContain("'booster-loop'");
    expect(spec.abortCriterion).toContain("trennrelaisMode = 'active'");

    const eblBoosterGraph = (eblPatch: Record<string, unknown>) =>
      buildConductionGraph(
        [
          fixtureNode('ebl1', 'electroblock', {
            label: 'EBL 99',
            hasInternalTrennrelais: true,
            trennrelaisDisabled: false,
            trennrelaisMode: 'active',
            ...eblPatch,
          }),
          fixtureNode('dcdc1', 'dcdcCharger', { label: 'Ladebooster', rating: 30 }),
        ],
        []
      );

    const active = checkEblTrennrelaisLoop(
      eblBoosterGraph({ trennrelaisMode: 'active', trennrelaisDisabled: false })
    );
    expect(active.status).toBe('FAIL');
    expect(active.events[0]?.ruleId).toBe(spec.id);
    expect(active.events[0]?.severity).toBe(spec.severity);

    const boosterLoop = checkEblTrennrelaisLoop(
      eblBoosterGraph({ trennrelaisMode: 'booster-loop', trennrelaisDisabled: false })
    );
    expect(boosterLoop.status).toBe('PASS');

    const disabled = checkEblTrennrelaisLoop(
      eblBoosterGraph({ trennrelaisMode: 'disabled', trennrelaisDisabled: false })
    );
    expect(disabled.status).toBe('PASS');

    const legacyDisabledFlag = checkEblTrennrelaisLoop(
      eblBoosterGraph({ trennrelaisMode: 'active', trennrelaisDisabled: true })
    );
    expect(legacyDisabledFlag.status).toBe('PASS');

    const withoutInternalRelay = checkEblTrennrelaisLoop(
      eblBoosterGraph({
        hasInternalTrennrelais: false,
        trennrelaisMode: 'active',
        trennrelaisDisabled: false,
      })
    );
    expect(withoutInternalRelay.status).toBe('PASS');
  });
});
