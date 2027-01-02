import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { FUSE_SPECS, type FuseType } from '../shortCircuit';

import { checkAcInputLimitAmpacity, checkBreakingCapacity, checkTransferSwitchAmpacity } from './ampacity';
import { verificationOptions, type PassContext } from './context';
import { conventionalOperatingCurrentI2, productClassOfFuseType } from './deviceClasses';
import { buildConductionGraph } from './graph';
import { RCD_SELECTIVITY_RATIO_HEURISTIC } from './physics';
import { fixtureEdge, fixtureNode, type FixturePlan } from './planFixtures';
import { MAX_RCD_RESIDUAL_CURRENT_A, checkIslandFaultLoop, checkRcdSelectivity } from './protection';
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

    // Katalog-Bauformen (gPV, MRBF, Class T) und DC-DC-Spannungskonflikt in RULE_MATRIX ↔ Live-Engine
    expect(spec.abortCriterion).toContain('DC-Insel-Spannungskonflikt');
    expect(spec.abortCriterion).toContain('DC-DC-Ausgangsspannungskonflikt');
    expect(spec.abortCriterion).toContain('Banktopologie');
    expect(spec.abortCriterion).toContain('UNVERIFIABLE');
    expect(spec.limitation).toContain(`MRBF bis ${FUSE_SPECS.mrbf.maxVoltageV} V DC`);
    expect(spec.limitation).toContain(`${FUSE_SPECS.mrbf.minCurrentA}–${FUSE_SPECS.mrbf.maxCurrentA} A`);
    expect(spec.limitation).toContain(`Class T bis ${FUSE_SPECS.classT.maxVoltageV} V DC`);
    expect(spec.limitation).toContain(`${FUSE_SPECS.classT.minCurrentA}–${FUSE_SPECS.classT.maxCurrentA} A`);
    expect(spec.limitation).toContain('gPV');
    expect(spec.limitation).toContain('10×38 mm');
    expect(spec.limitation).toContain(`${FUSE_SPECS.gpv.minCurrentA}–${FUSE_SPECS.gpv.maxCurrentA} A`);
    expect(spec.limitation).toContain('1 000 V DC');
    expect(spec.limitation).toContain(`${FUSE_SPECS.gpv.breakingCapacityByVoltage[0]!.capacity / 1000} kA`);

    const dcdcConflictPlan: FixturePlan = {
      nodes: [
        fixtureNode('bat-start', 'battery', {
          label: 'Starterbatterie',
          role: 'starter',
          capacity: 80,
          chemistry: 'AGM',
          nominalVoltage: 12.8,
          internalResistance: 15,
        }),
        fixtureNode('dcdc1', 'dcdcCharger', {
          label: 'Ladebooster',
          rating: 30,
          outputVoltageV: 24,
        }),
        fixtureNode('bat-house', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          internalResistance: 20,
        }),
        fixtureNode('load1', 'consumer', { label: 'Verbraucher', watts: 120, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-in-plus', 'bat-start', 'plus', 'dcdc1', 'in_plus', { crossSection: 16, length: 1 }),
        fixtureEdge('e-in-minus', 'dcdc1', 'in_minus', 'bat-start', 'minus', { crossSection: 16, length: 1 }),
        fixtureEdge('e-out-plus', 'dcdc1', 'out_plus', 'bat-house', 'plus', { crossSection: 16, length: 1 }),
        fixtureEdge('e-out-minus', 'bat-house', 'minus', 'dcdc1', 'out_minus', {
          crossSection: 16,
          length: 1,
        }),
        fixtureEdge('e-load-plus', 'bat-house', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseOffset: 0.1,
          fuseType: 'midi',
          fuseSize: 40,
        }),
        fixtureEdge('e-load-minus', 'load1', 'minus', 'bat-house', 'minus', { crossSection: 16, length: 1 }),
      ],
    };
    const dcdcConflict = checkBreakingCapacity(contextOf(dcdcConflictPlan));
    expect(dcdcConflict.status).toBe('UNPROVABLE');
    expect(dcdcConflict.events[0]?.ruleId).toBe(spec.id);
    expect(dcdcConflict.events[0]?.kind).toBe('UNVERIFIABLE');
  });

  it('AMP-002-i2-vs-iz: RULE_MATRIX stimmt mit conventionalOperatingCurrentI2 für Class T, gPV und Bolzensicherungen überein', () => {
    const spec = ruleSpec('AMP-002-i2-vs-iz');
    expect(spec.provenance).toBe('VERIFIED_NORM');
    expect(spec.clause).toBe('§433.1 Bedingung (2)');
    expect(spec.limitation).toContain('Class T');
    expect(spec.limitation).toContain('UL 248-15');
    expect(spec.limitation).toContain('1,35 × In');
    expect(spec.limitation).toContain('gPV');
    expect(spec.limitation).toContain('IEC 60269-6');
    expect(spec.limitation).toContain('1,45 × In');
    expect(spec.limitation).toContain('VERIFIED_NORM');
    expect(spec.limitation).toContain('MIDI, MEGA, ANL, MRBF');
    expect(spec.limitation).toContain('fuseType');
    expect(spec.limitation).toContain('UNPROVABLE');

    const classTRes = conventionalOperatingCurrentI2({
      type: 'fuse',
      ratedCurrentA: 150,
      productClass: productClassOfFuseType('classT'),
      variant: 'classT',
    });
    expect(classTRes.provenance).toBe('VERIFIED_NORM');
    expect(classTRes.ratio).toBe(1.35);
    expect(classTRes.i2A).toBeCloseTo(1.35 * 150, 6);

    const gpvRes = conventionalOperatingCurrentI2({
      type: 'fuse',
      ratedCurrentA: 20,
      productClass: productClassOfFuseType('gpv'),
      variant: 'gpv',
    });
    expect(gpvRes.provenance).toBe('VERIFIED_NORM');
    expect(gpvRes.ratio).toBe(1.45);
    expect(gpvRes.i2A).toBeCloseTo(1.45 * 20, 6);

    const boltDownTypes: readonly FuseType[] = ['midi', 'mega', 'anl', 'mrbf'];
    for (const variant of boltDownTypes) {
      const productClass = productClassOfFuseType(variant);
      expect(productClass, variant).toBe('bolt-down');
      const res = conventionalOperatingCurrentI2({
        type: 'fuse',
        ratedCurrentA: 100,
        productClass,
        variant,
      });
      expect(res.i2A, variant).toBeNull();
      expect(res.provenance, variant).toBe('UNVERIFIED');
    }

    const missingTypeRes = conventionalOperatingCurrentI2({
      type: 'fuse',
      ratedCurrentA: 50,
      productClass: null,
    });
    expect(missingTypeRes.i2A).toBeNull();
    expect(missingTypeRes.provenance).toBe('UNVERIFIED');
  });

  it('NET-002-island-fault-loop: RULE_MATRIX stimmt mit checkIslandFaultLoop und MAX_RCD_RESIDUAL_CURRENT_A überein', () => {
    const spec = ruleSpec('NET-002-island-fault-loop');
    const maxRcdMa = Math.round(MAX_RCD_RESIDUAL_CURRENT_A * 1000);
    expect(spec.clause).toBeNull();
    expect(spec.requirement).toContain(`I_Δn ≤ ${maxRcdMa} mA`);
    expect(spec.formalTest).toContain(`I_Δn ≤ ${maxRcdMa} mA`);
    expect(spec.abortCriterion).toContain(`ohne N-PE-Bezug oder ohne RCD ≤ ${maxRcdMa} mA`);
    expect(spec.abortCriterion).not.toContain('ohne N-PE-Bezug und ohne RCD');

    const islandPlan = (neutralEarthBond?: 'always' | 'dynamic' | 'never'): FixturePlan => ({
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        fixtureNode('inv1', 'inverter', {
          label: 'Wechselrichter',
          continuousPower: 1600,
          hasRcd: false,
          ...(neutralEarthBond !== undefined ? { neutralEarthBond } : {}),
        }),
        fixtureNode('load-a', 'consumer230v', { label: 'Steckdose A', watts: 400, hours: 1 }),
        fixtureNode('load-b', 'consumer230v', { label: 'Steckdose B', watts: 400, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-bat-inv', 'bat1', 'plus', 'inv1', 'plus', { crossSection: 50, length: 1 }),
        fixtureEdge('e-inv-bat', 'inv1', 'minus', 'bat1', 'minus', { crossSection: 50, length: 1 }),
        fixtureEdge('e-inv-a', 'inv1', 'ac_out', 'load-a', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-inv-b', 'inv1', 'ac_out', 'load-b', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
      ],
    });

    // Disjunktion 1: fehlender N-PE-Bezug ('never') trotz gültigem 30-mA-RCD → FAIL (CRITICAL_SAFETY)
    const neverWithRcdCtx = contextOf(islandPlan('never'));
    addUpstreamRcd(neverWithRcdCtx, 'e-inv-a', MAX_RCD_RESIDUAL_CURRENT_A, false);
    const neverWithRcd = checkIslandFaultLoop(neverWithRcdCtx);
    expect(neverWithRcd.status).toBe('FAIL');
    expect(neverWithRcd.events[0]?.ruleId).toBe(spec.id);
    expect(neverWithRcd.events[0]?.severity).toBe(spec.severity);

    // Disjunktion 2: gültiger N-PE-Bezug, aber kein RCD → FAIL (CRITICAL_SAFETY)
    const dynamicNoRcd = checkIslandFaultLoop(contextOf(islandPlan('dynamic')));
    expect(dynamicNoRcd.status).toBe('FAIL');
    expect(dynamicNoRcd.events[0]?.ruleId).toBe(spec.id);
    expect(dynamicNoRcd.events[0]?.severity).toBe(spec.severity);

    // Schwellenwert: 100-mA-RCD (> MAX_RCD_RESIDUAL_CURRENT_A) → FAIL (CRITICAL_SAFETY)
    const coarseRcdCtx = contextOf(islandPlan('dynamic'));
    addUpstreamRcd(coarseRcdCtx, 'e-inv-a', 0.1, false);
    const coarseRcd = checkIslandFaultLoop(coarseRcdCtx);
    expect(coarseRcd.status).toBe('FAIL');
    expect(coarseRcd.events[0]?.ruleId).toBe(spec.id);
    expect(coarseRcd.events[0]?.severity).toBe(spec.severity);

    // Gültiger N-PE-Bezug + 30-mA-RCD (=== MAX_RCD_RESIDUAL_CURRENT_A) → PASS
    const validCtx = contextOf(islandPlan('dynamic'));
    addUpstreamRcd(validCtx, 'e-inv-a', MAX_RCD_RESIDUAL_CURRENT_A, false);
    expect(checkIslandFaultLoop(validCtx).status).toBe('PASS');

    // Fehlendes neutralEarthBond → UNPROVABLE
    const unknownBond = checkIslandFaultLoop(contextOf(islandPlan(undefined)));
    expect(unknownBond.status).toBe('UNPROVABLE');
    expect(unknownBond.events[0]?.kind).toBe('UNVERIFIABLE');
  });

  it('AMP-008 & AMP-009: RULE_MATRIX deckt Powerstation-Knoten ab wie checkTransferSwitchAmpacity und checkAcInputLimitAmpacity', () => {
    const atsSpec = ruleSpec('AMP-008-transfer-switch-ampacity');
    const inputSpec = ruleSpec('AMP-009-ac-input-limit');
    for (const spec of [atsSpec, inputSpec]) {
      expect(spec.clause).toBeNull();
      expect(spec.title).toContain('Powerstation');
      expect(spec.requirement).toContain('Powerstation');
      expect(spec.standard).toContain('Powerstation');
      expect(spec.abortCriterion).toContain('Powerstation');
    }

    const powerstationPlan = (overrides: Record<string, unknown>): FixturePlan => ({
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
        fixtureNode('load', 'consumer230v', { label: 'Kaffeemaschine', watts: 1200 }),
      ],
      edges: [
        fixtureEdge('e-ac-in', 'shore', 'plus', 'ps', 'ac_in', { edgeDomain: 'AC_230V', length: 2 }),
        fixtureEdge('e-ac-out', 'ps', 'ac_out', 'load', 'plus', { edgeDomain: 'AC_230V', length: 1.5 }),
      ],
    });

    const overloadCtx = contextOf(powerstationPlan({}));
    const atsFail = checkTransferSwitchAmpacity(overloadCtx);
    expect(atsFail.status).toBe('FAIL');
    expect(atsFail.events[0]?.ruleId).toBe(atsSpec.id);
    expect(atsFail.events[0]?.severity).toBe(atsSpec.severity);

    const inputFail = checkAcInputLimitAmpacity(overloadCtx);
    expect(inputFail.status).toBe('FAIL');
    expect(inputFail.events[0]?.ruleId).toBe(inputSpec.id);
    expect(inputFail.events[0]?.severity).toBe(inputSpec.severity);

    const passCtx = contextOf(powerstationPlan({ transferSwitchAmps: 16, acInputLimitAmps: 16 }));
    expect(checkTransferSwitchAmpacity(passCtx).status).toBe('PASS');
    expect(checkAcInputLimitAmpacity(passCtx).status).toBe('PASS');

    const missingCtx = contextOf(
      powerstationPlan({ transferSwitchAmps: undefined, acInputLimitAmps: undefined })
    );
    expect(checkTransferSwitchAmpacity(missingCtx).status).toBe('UNPROVABLE');
    expect(checkAcInputLimitAmpacity(missingCtx).status).toBe('UNPROVABLE');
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
