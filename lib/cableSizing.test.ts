import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import {
  MAX_STANDARD_CROSS_SECTION_MM2,
  maxCurrentForPlanLimit,
  sizeCable,
  thermalCurrentFor,
  voltageDropFor,
} from './cableSizing';
import { calculateMaxFuse } from './electrical';

/**
 * Die Erwartungswerte sind von Hand aus den veröffentlichten Formeln
 * nachgerechnet (A = I · 2L / (κ · ΔU) mit κ(70 °C) = 1 / 0,02093875 ≈ 47,76 m/(Ω·mm²)
 * und ΔU = 0,36 V) — nicht aus der Implementierung abgeschrieben.
 */
describe('sizeCable', () => {
  it('dimensioniert nach dem Spannungsfall, wenn dieser das Maximum ist', () => {
    // A = (10 A · 2 · 5 m) / (47,7583 · 0,36 V) = 100 · 0,02093875 / 0,36 = 5,8163 mm² → 6 mm²
    const result = sizeCable(10, 5);

    expect(result.requiredCrossSectionMm2).toBeCloseTo(5.8163, 4);
    expect(result.crossSectionMm2).toBe(6);
    expect(result.criterion).toBe('voltageDrop');
    expect(result.exceedsStandardRange).toBe(false);
    // ΔU bei 6 mm²: 100 · 0,02093875 / 6 = 0,34898 V = 2,9082 %
    expect(result.voltageDropV).toBeCloseTo(0.34898, 5);
    expect(result.voltageDropPercent).toBeCloseTo(2.9082, 4);
    // Kabelgrenze 6 mm²: 38 A × 0,7 = 26,6 A → größte Normsicherung 25 A
    expect(result.maxFuseA).toBe(25);
    expect(result.fuseA).toBe(10);
  });

  it('dimensioniert nach der Strombelastbarkeit, wenn diese das Maximum ist', () => {
    // Spannungsfall fordert 30 · 0,02093875 / 0,36 = 1,74 mm², thermisch 30 / 0,7 = 42,9 A → 10 mm²
    const result = sizeCable(30, 0.5);

    expect(result.crossSectionMm2).toBe(10);
    expect(result.criterion).toBe('ampacity');
    // ΔU bei 10 mm²: 30 · 0,02093875 / 10 = 0,06282 V = 0,5235 %
    expect(result.voltageDropPercent).toBeCloseTo(0.5235, 4);
    // 10 mm²: 52 A × 0,7 = 36,4 A → größte Normsicherung 32 A
    expect(result.maxFuseA).toBe(32);
    expect(result.fuseA).toBe(30);
  });

  it('fällt auf das Norm-Minimum zurück, wenn kein Kriterium darüber liegt', () => {
    const result = sizeCable(2, 0.5);

    expect(result.crossSectionMm2).toBe(1.5);
    expect(result.criterion).toBe('standardMinimum');
    expect(result.maxFuseA).toBe(10);
    expect(result.fuseA).toBe(5);
  });

  it('meldet den Überlauf der Normreihe, statt einen ungeprüften Wert auszuweisen', () => {
    // 250 A über 10 m: A = 5000 / 20,88 = 239,5 mm² — das ist jenseits von 185 mm².
    const result = sizeCable(250, 10);

    expect(result.requiredCrossSectionMm2).toBeGreaterThan(MAX_STANDARD_CROSS_SECTION_MM2);
    expect(result.exceedsStandardRange).toBe(true);
    // 250 A liegt zugleich über der thermischen Modellgrenze (205,8 A).
    expect(result.beyondModeledRange).toBe(true);
    expect(result.fuseA).toBeNull();
    expect(result.maxFuseA).toBeNull();
  });

  it('meldet auch den THERMISCHEN Modellrand, nicht nur den Spannungsfall-Überlauf', () => {
    // 250 A auf 0,5 m: Spannungsfall fordert 12,0 mm², thermisch endet die
    // Tabelle bei 185 mm² / 205,8 A. 185 mm² ist hier KEINE gültige Antwort.
    const result = sizeCable(250, 0.5);

    expect(result.beyondModeledRange).toBe(true);
    expect(result.exceedsStandardRange).toBe(true);
    expect(result.crossSectionMm2).toBe(MAX_STANDARD_CROSS_SECTION_MM2);
    expect(result.maximumModeledCurrentA).toBeCloseTo(205.8, 6);
    expect(result.voltageDropRequiresBeyondStandard).toBe(false);
    expect(result.fuseA).toBeNull();
    expect(result.maxFuseA).toBeNull();
  });

  it('meldet thermischen Überlauf auch dann, wenn der Spannungsfall allein noch passt', () => {
    // 220 A über 1,5 m: Spannungsfall fordert ~31,6 mm², thermisch 220 / 0,7 = 314,3 A.
    // Die Tabelle endet bei 294 A (185 mm²); 185 mm² ist keine ausreichende Empfehlung.
    const result = sizeCable(220, 1.5);

    expect(result.requiredCrossSectionMm2).toBeGreaterThan(MAX_STANDARD_CROSS_SECTION_MM2);
    expect(result.exceedsStandardRange).toBe(true);
    expect(result.beyondModeledRange).toBe(true);
    expect(result.fuseA).toBeNull();
    expect(result.maxFuseA).toBeNull();
  });

  it('meldet den thermischen Modellrand auch bei 210 A auf kurzer Strecke', () => {
    const result = sizeCable(210, 0.5);

    expect(result.beyondModeledRange).toBe(true);
    expect(result.exceedsStandardRange).toBe(true);
    expect(result.fuseA).toBeNull();
  });

  it('bleibt bei 100 A auf kurzer Strecke innerhalb des Modells', () => {
    const result = sizeCable(100, 2);

    expect(result.beyondModeledRange).toBe(false);
    expect(result.crossSectionMm2).toBe(70);
    expect(result.fuseA).toBe(100);
  });
  it('dimensioniert für 24 V (0,72 V Grenze) und 48 V (1,44 V Grenze) mit passenden Normquerschnitten', () => {
    // 10 A über 5 m bei 70 °C:
    // 12 V: ΔU_max = 0,36 V → A = 5,82 mm² → 6 mm²
    // 24 V: ΔU_max = 0,72 V → A = 2,91 mm² → 4 mm²
    // 48 V: ΔU_max = 1,44 V → A = 1,45 mm² → 1,5 mm² (Norm-Minimum)
    const at24 = sizeCable(10, 5, 24);
    expect(at24.systemVoltageV).toBe(24);
    expect(at24.allowedVoltageDropV).toBeCloseTo(0.72, 6);
    expect(at24.requiredCrossSectionMm2).toBeCloseTo(2.9082, 4);
    expect(at24.crossSectionMm2).toBe(4);
    expect(at24.voltageDropPercent).toBeCloseTo((at24.voltageDropV / 24) * 100, 6);

    const at48 = sizeCable(10, 5, 48);
    expect(at48.systemVoltageV).toBe(48);
    expect(at48.allowedVoltageDropV).toBeCloseTo(1.44, 6);
    expect(at48.crossSectionMm2).toBe(1.5);
    expect(at48.voltageDropPercent).toBeCloseTo((at48.voltageDropV / 48) * 100, 6);
  });

  it('wirft bei ungültigen Eingaben, statt zu schätzen (Rule M)', () => {
    expect(() => sizeCable(Number.NaN, 5)).toThrow(RangeError);
    expect(() => sizeCable(10, Number.NaN)).toThrow(RangeError);
    expect(() => sizeCable(10, -1)).toThrow(RangeError);
    expect(() => sizeCable(10, 0)).toThrow(RangeError);
    expect(() => sizeCable(0, 5)).toThrow(RangeError);
    expect(() => sizeCable(Number.POSITIVE_INFINITY, 5)).toThrow(RangeError);
    expect(() => sizeCable(10, 5, 0)).toThrow(RangeError);
  });

  it('stuft in allen Ampacity-Totzonen (10,5 A bis 205 A) hoch oder markiert exceedsStandardRange', () => {
    // Alle realen Totzonen zwischen FUSE_MAP[cs] und designAmpacity(cs):
    // thermisch trägt der kleinere Querschnitt den Strom, aber FUSE_MAP[cs] < currentA
    // → muss auf die nächsthöhere Normstufe mit I_b ≤ I_n ≤ maxFuse hochstufen.
    const resolvableDeadbands: ReadonlyArray<[number, number]> = [
      [10.5, 2.5], // 1,5 mm² (max 10 A, Iz 11,55 A) → 2,5 mm² (15 A)
      [16.05, 4], // 2,5 mm² (max 16 A, Iz 16,1 A) → 4 mm² (20 A)
      [20.5, 6], // 4 mm² (max 20 A, Iz 21 A) → 6 mm² (25 A)
      [25.5, 10], // 6 mm² (max 25 A, Iz 26,6 A) → 10 mm² (30 A)
      [35, 16], // 10 mm² (max 32 A, Iz 36,4 A) → 16 mm² (40 A)
      [45, 25], // 16 mm² (max 40 A, Iz 48,3 A) → 25 mm² (50 A)
      [70, 50], // 35 mm² (max 63 A, Iz 77,7 A) → 50 mm² (80 A)
      [85, 70], // 50 mm² (max 80 A, Iz 95,2 A) → 70 mm² (100 A)
      [110, 95], // 70 mm² (max 100 A, Iz 120,4 A) → 95 mm² (125 A)
      [130, 120], // 95 mm² (max 125 A, Iz 140,7 A) → 120 mm² (160 A)
      [161, 185], // 120/150 mm² (max 160 A, Iz 162,4/180,6 A) → 185 mm² (200 A)
      [170, 185], // 150 mm² (max 160 A, Iz 180,6 A) → 185 mm² (200 A)
    ];

    for (const [currentA, expectedMinCs] of resolvableDeadbands) {
      const result = sizeCable(currentA, 0.2);
      expect(result.exceedsStandardRange).toBe(false);
      expect(result.crossSectionMm2).toBeGreaterThanOrEqual(expectedMinCs);
      expect(result.fuseA).not.toBeNull();
      expect(result.maxFuseA).not.toBeNull();
      expect(result.fuseA!).toBeGreaterThanOrEqual(currentA);
      expect(result.fuseA!).toBeLessThanOrEqual(result.maxFuseA!);
      expect(result.maxFuseA!).toBe(calculateMaxFuse(result.crossSectionMm2));
    }

    // 11. Totzone (200 A < I ≤ 205,8 A): 185 mm² trägt 205,8 A thermisch, aber
    // FUSE_MAP[185] = 200 A → keine realisierbare Normsicherung → exceedsStandardRange.
    const topDeadband = sizeCable(205, 0.2);
    expect(topDeadband.exceedsStandardRange).toBe(true);
    expect(topDeadband.fuseA).toBeNull();
    expect(topDeadband.maxFuseA).toBeNull();
  });

  it('Property: liefert für 0,1 A bis 250 A niemals fuseA < currentA', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.1, max: 250, noNaN: true }),
        fc.double({ min: 0.1, max: 15, noNaN: true }),
        fc.constantFrom(12, 24, 48),
        (currentA, lengthM, voltageV) => {
          const result = sizeCable(currentA, lengthM, voltageV);
          if (result.exceedsStandardRange) {
            expect(result.fuseA).toBeNull();
            expect(result.maxFuseA).toBeNull();
          } else {
            expect(result.fuseA).not.toBeNull();
            expect(result.maxFuseA).not.toBeNull();
            expect(result.fuseA!).toBeGreaterThanOrEqual(currentA);
            expect(result.fuseA!).toBeLessThanOrEqual(result.maxFuseA!);
          }
        }
      ),
      { numRuns: 500 }
    );
  });
});

/**
 * Die drei Zusätze für die Themenseiten. Auch hier gilt: Die Erwartung ist von
 * Hand gerechnet (κ(70 °C) ≈ 47,76 m/(Ω·mm²), ΔU = 0,36 V bei 3 % von 12 V),
 * nicht aus der Implementierung abgeschrieben.
 */
describe('voltageDropFor', () => {
  it('bewertet eine vorhandene Leitung und ordnet sie ein', () => {
    // ΔU = (10 A · 2 · 5 m) · 0,02093875 / 2,5 mm² = 0,8376 V = 6,98 % → kritisch
    const result = voltageDropFor(10, 5, 2.5);

    expect(result.crossSectionMm2).toBe(2.5);
    expect(result.dropV).toBeCloseTo(0.83755, 5);
    expect(result.dropPercent).toBeCloseTo(6.98, 3);
    expect(result.verdict).toBe('kritisch');
    expect(result.exceedsPlanLimit).toBe(true);
    expect(result.recommendedCrossSectionMm2).toBe(6);
  });

  it('nennt den Zielbereich bei 1 % und darunter', () => {
    // ΔU = (10 A · 2 · 1 m) · 0,02093875 / 10 mm² = 0,0419 V = 0,35 % → Zielbereich
    expect(voltageDropFor(10, 1, 10).verdict).toBe('ziel');
  });

  it('unterscheidet Planungsgrenze und Verstoß', () => {
    // 6 mm² über 5 m bei 10 A: 0,349 V = 2,91 % → innerhalb der Planungsgrenze
    expect(voltageDropFor(10, 5, 6).verdict).toBe('planungsgrenze');
    // 6 mm² über 5,5 m bei 10 A: 0,384 V = 3,20 % → Verstoß
    expect(voltageDropFor(10, 5.5, 6).verdict).toBe('verstoss');
    // 4 mm² über 5 m bei 10 A: 0,523 V = 4,36 % → kritisch
    expect(voltageDropFor(10, 5, 4).verdict).toBe('kritisch');
  });

  it('rechnet mit 24 V und 48 V und leitet die Systemspannung an die Querschnittsempfehlung weiter', () => {
    const at12 = voltageDropFor(10, 5, 4);
    const at24 = voltageDropFor(10, 5, 4, 24);
    const at48 = voltageDropFor(10, 5, 4, 48);

    expect(at24.dropV).toBeCloseTo(at12.dropV, 10);
    expect(at24.dropPercent).toBeCloseTo(at12.dropPercent / 2, 10);
    expect(at24.allowedDropV).toBeCloseTo(0.72, 6);
    expect(at24.recommendedCrossSectionMm2).toBe(4);

    expect(at48.dropV).toBeCloseTo(at12.dropV, 10);
    expect(at48.dropPercent).toBeCloseTo(at12.dropPercent / 4, 10);
    expect(at48.allowedDropV).toBeCloseTo(1.44, 6);
    expect(at48.recommendedCrossSectionMm2).toBe(1.5);
  });

  it('gibt jenseits der Normreihe keine 70-mm²-Empfehlung mehr aus', () => {
    const result = voltageDropFor(10, 1000, 2.5);

    expect(result.verdict).toBe('kritisch');
    expect(result.exceedsPlanLimit).toBe(true);
    expect(result.beyondModeledRange).toBe(false);
    expect(result.exceedsStandardRange).toBe(true);
    expect(result.voltageDropRequiresBeyondStandard).toBe(true);
    expect(result.recommendedCrossSectionMm2).toBeNull();
  });

  it('wirft bei ungültigen Eingaben', () => {
    expect(() => voltageDropFor(Number.NaN, 5, 2.5)).toThrow(RangeError);
    expect(() => voltageDropFor(10, 0, 2.5)).toThrow(RangeError);
    expect(() => voltageDropFor(10, 5, -1)).toThrow(RangeError);
  });
});

describe('maxCurrentForPlanLimit', () => {
  it('ist die Umkehrung der Spannungsfall-Formel', () => {
    // I = (47,7583 · 2,5 mm² · 0,36 V) / (2 · 5 m) = 4,30 A
    expect(maxCurrentForPlanLimit(2.5, 5)).toBeCloseTo(4.3, 2);
    // doppelte Länge, halber Strom
    expect(maxCurrentForPlanLimit(2.5, 10)).toBeCloseTo(maxCurrentForPlanLimit(2.5, 5) / 2, 10);
  });

  it('wirft bei ungültigem Querschnitt oder ungültiger Länge', () => {
    expect(() => maxCurrentForPlanLimit(Number.NaN, 5)).toThrow(RangeError);
    expect(() => maxCurrentForPlanLimit(2.5, 0)).toThrow(RangeError);
  });
});

describe('thermalCurrentFor', () => {
  it('trennt Tabellenwert und Bemessungswert', () => {
    const result = thermalCurrentFor(6);

    expect(result.tableA).toBe(38);
    // Derating 0,7 auf 38 A = 26,6 A
    expect(result.designA).toBeCloseTo(26.6, 6);
  });

  it('nennt für einen Nicht-Norm-Querschnitt keinen Tabellenwert', () => {
    expect(thermalCurrentFor(5).tableA).toBeNull();
  });

  it('wirft bei ungültigem Querschnitt', () => {
    expect(() => thermalCurrentFor(Number.NaN)).toThrow(RangeError);
  });
});
