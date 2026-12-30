import { describe, expect, it } from 'vitest';
import {
  WATER_PRINT_DISCLAIMER,
  WATER_PRINT_PLAN_SCOPE_NOTE,
  WATER_VERIFICATION_SCOPE_LONG,
  WATER_VERIFICATION_SCOPE_SHORT,
} from './verificationScope';
import { WATER_RULE_IDS } from './rules';

describe('WATER_VERIFICATION_SCOPE', () => {
  const allCopy = [
    WATER_VERIFICATION_SCOPE_SHORT,
    WATER_VERIFICATION_SCOPE_LONG,
    WATER_PRINT_DISCLAIMER,
    WATER_PRINT_PLAN_SCOPE_NOTE,
  ];

  it('enthält keine veralteten „nicht geprüft“-Aussagen', () => {
    for (const text of allCopy) {
      expect(text).not.toMatch(/nicht fachlich geprüft/i);
      expect(text).not.toMatch(/ohne fachliche Hydraulik/i);
      expect(text).not.toMatch(/keine fachliche Hydraulik/i);
    }
  });

  it('gibt niemals interne Wasser-Rule-IDs an den Nutzer aus (deutscher Klartext-Vertrag)', () => {
    for (const text of allCopy) {
      for (const ruleId of WATER_RULE_IDS) {
        expect(text).not.toContain(ruleId);
      }
      expect(text).not.toMatch(/\bWATER-[A-Z0-9-]+\b/);
    }
  });

  it('benent Prüfumfang und Eigenverantwortung (Trinkwasserhygiene & Herstellervorgaben)', () => {
    expect(WATER_VERIFICATION_SCOPE_SHORT).toContain('Live-Plausibilitätsprüfung');
    expect(WATER_VERIFICATION_SCOPE_SHORT).toContain('Trinkwasserhygiene');
    expect(WATER_VERIFICATION_SCOPE_SHORT).toContain('Herstellervorgaben');

    expect(WATER_VERIFICATION_SCOPE_LONG).toContain('Boiler-Betriebsdruck');
    expect(WATER_VERIFICATION_SCOPE_LONG).toContain('Warmwassertrennung');
    expect(WATER_VERIFICATION_SCOPE_LONG).toContain('Frostschutz');
    expect(WATER_VERIFICATION_SCOPE_LONG).toContain('Trinkwasserhygiene');
    expect(WATER_VERIFICATION_SCOPE_LONG).toContain('Herstellervorgaben');

    expect(WATER_PRINT_DISCLAIMER).toContain('Planungsübersicht für das Wasser-Gewerk');
    expect(WATER_PRINT_DISCLAIMER).toContain('Herstellervorgaben');
    expect(WATER_PRINT_DISCLAIMER).toContain('Trinkwasserhygiene');

    expect(WATER_PRINT_PLAN_SCOPE_NOTE).toContain('Plausibilitätsprüfung');
    expect(WATER_PRINT_PLAN_SCOPE_NOTE).toContain('Trinkwasserhygiene');
  });
});
