import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  WATER_PRESSURE_DIAMETER_THRESHOLDS,
  WATER_RULE_CATEGORIES,
  WATER_RULE_IDS,
  WATER_RULE_MATRIX,
  WATER_RULE_SEVERITIES,
  waterRuleSpec,
} from './rules';
import { recommendedPressureDiameterMm } from './verifyWater';

const VERIFY_WATER_PATH = join(__dirname, 'verifyWater.ts');

/**
 * Extrahiert alle `WATER-...` Regel-IDs aus `lib/water/verifyWater.ts`.
 * Stellt sicher, dass die deklarative Matrix exakt die implementierten Regeln abbildet.
 */
function implementedWaterRuleIds(): Set<string> {
  const source = readFileSync(VERIFY_WATER_PATH, 'utf8');
  const found = new Set<string>();
  for (const match of source.matchAll(/'(WATER-[A-Z0-9-]+)'/g)) {
    if (match[1]) found.add(match[1]);
  }
  return found;
}

describe('lib/water/rules — Deklarative Wasser-Regelmatrix', () => {
  it('enthält genau 12 eindeutige Regel-IDs mit vollständigen Pflichtfeldern', () => {
    expect(WATER_RULE_MATRIX).toHaveLength(12);
    expect(new Set(WATER_RULE_IDS).size).toBe(12);

    for (const rule of WATER_RULE_MATRIX) {
      expect(rule.title.trim().length, `${rule.id} title`).toBeGreaterThan(5);
      expect(rule.requirement.trim().length, `${rule.id} requirement`).toBeGreaterThan(15);
      expect(rule.threshold.trim().length, `${rule.id} threshold`).toBeGreaterThan(5);
      expect(rule.remedy.trim().length, `${rule.id} remedy`).toBeGreaterThan(10);
      expect(WATER_RULE_SEVERITIES).toContain(rule.severity);
      expect(rule.severities.length, `${rule.id} severities`).toBeGreaterThan(0);
      expect(rule.severities).toContain(rule.severity);
      for (const sev of rule.severities) {
        expect(WATER_RULE_SEVERITIES).toContain(sev);
      }
      expect(WATER_RULE_CATEGORIES).toContain(rule.category);
      expect(rule.categories.length, `${rule.id} categories`).toBeGreaterThan(0);
      expect(rule.categories).toContain(rule.category);
      for (const cat of rule.categories) {
        expect(WATER_RULE_CATEGORIES).toContain(cat);
      }
    }
  });

  it('steht in 1:1-Bijection zu allen in lib/water/verifyWater.ts implementierten WaterRuleIds', () => {
    const implemented = implementedWaterRuleIds();
    const declared = new Set<string>(WATER_RULE_IDS);

    const missing = [...declared].filter((id) => !implemented.has(id)).sort();
    const undeclared = [...implemented].filter((id) => !declared.has(id)).sort();

    expect(undeclared, 'implementierte, aber nicht deklarierte Wasser-Regeln').toEqual([]);
    expect(missing, 'deklarierte, aber nicht implementierte Wasser-Regeln').toEqual([]);
  });

  it('liefert über waterRuleSpec jede Regel-Spezifikation und wirft RangeError bei unbekannter ID', () => {
    for (const id of WATER_RULE_IDS) {
      expect(waterRuleSpec(id).id).toBe(id);
    }
    expect(() => waterRuleSpec('WATER-UNKNOWN-RULE' as never)).toThrow(RangeError);
  });

  it('hält WATER_PRESSURE_DIAMETER_THRESHOLDS exakt synchron zu recommendedPressureDiameterMm()', () => {
    expect(WATER_PRESSURE_DIAMETER_THRESHOLDS).toHaveLength(3);
    const samples = [
      { flowRateLpm: 5, expected: 10 },
      { flowRateLpm: 10, expected: 10 },
      { flowRateLpm: 10.1, expected: 12 },
      { flowRateLpm: 15, expected: 12 },
      { flowRateLpm: 15.1, expected: 16 },
      { flowRateLpm: 20, expected: 16 },
    ];
    for (const { flowRateLpm, expected } of samples) {
      expect(recommendedPressureDiameterMm(flowRateLpm)).toBe(expected);
      const matched = WATER_PRESSURE_DIAMETER_THRESHOLDS.find(
        (t) =>
          (t.minExclusiveFlowRateLpm === null || flowRateLpm > t.minExclusiveFlowRateLpm) &&
          (t.maxFlowRateLpm === null || flowRateLpm <= t.maxFlowRateLpm)
      );
      expect(matched?.minInnerDiameterMm).toBe(expected);
    }
  });
});
