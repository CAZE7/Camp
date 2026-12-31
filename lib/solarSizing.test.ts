import { describe, expect, it } from 'vitest';

import { calculateEnergyBalance } from './energyBalance';
import type { Edge, Node } from './domain/graph';
import { DEFAULT_MPPT_EFFICIENCY, DEFAULT_YIELD_KWH_PER_KWP_DAY, sizeSolarArray } from './solarSizing';
import { getMonthlyFlatRoofYield, SOLAR_MONTHS, SOLAR_REGIONS } from './solarIrradiance';
import { DEFAULT_SYSTEM_VOLTAGE, VDE_CHARGE_DERATING_FACTOR } from './vde-standards';

/**
 * Erwartungswerte von Hand aus den Modellgrößen nachgerechnet
 * (P = E / (Ertrag · η_MPPT) · 1000 Wp · Ladezeit-Aufschlag).
 */
describe('sizeSolarArray', () => {
  it('rechnet aus Tagesbedarf und regionalem Flachdach-Sommerertrag (Mitteleuropa Juni = 4,20) die Modulleistung', () => {
    // 500 Wh bei 4,2 kWh/kWp/Tag · 0,95 MPPT → 125,31 Wp · 1,15 = 144,11 Wp → 2 × 100 Wp
    const result = sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, panelWatts: 100 });

    expect(result.regionId).toBe('central_europe');
    expect(result.month).toBe(6);
    expect(result.isManualYield).toBe(false);
    expect(result.effectiveYieldKwhPerKwpDay).toBe(DEFAULT_YIELD_KWH_PER_KWP_DAY);
    expect(result.effectiveYieldKwhPerKwpDay).toBe(4.2);
    expect(result.requiredPeakWatts).toBeCloseTo(
      (500 / (4200 * DEFAULT_MPPT_EFFICIENCY)) * 1000 * VDE_CHARGE_DERATING_FACTOR,
      6
    );
    expect(result.panelCount).toBe(2);
    expect(result.recommendedPeakWatts).toBe(200);
    expect(result.coverageFactor).toBeCloseTo(
      ((200 / 1000) * 4200 * DEFAULT_MPPT_EFFICIENCY) / (500 * VDE_CHARGE_DERATING_FACTOR),
      6
    );
    expect(result.monthlyCoverage).toHaveLength(12);
  });

  it('legt im Winterfall (winterDesign: true oder Mitteleuropa Dezember) einheitlich mit 0,63 kWh/kWp/Tag (15 %) aus', () => {
    const summer = sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, panelWatts: 100 });
    const winterViaFlag = sizeSolarArray({
      dailyEnergyWh: 500,
      systemVoltageV: 12,
      panelWatts: 100,
      winterDesign: true,
    });
    const winterViaMonth = sizeSolarArray({
      dailyEnergyWh: 500,
      systemVoltageV: 12,
      panelWatts: 100,
      regionId: 'central_europe',
      month: 12,
    });

    expect(winterViaFlag.month).toBe(12);
    expect(winterViaFlag.effectiveYieldKwhPerKwpDay).toBe(0.63);
    expect(winterViaMonth.effectiveYieldKwhPerKwpDay).toBe(0.63);
    expect(winterViaFlag.seasonFactor).toBeCloseTo(0.15, 6);
    expect(winterViaFlag.recommendedPeakWatts).toBe(winterViaMonth.recommendedPeakWatts);
    expect(winterViaFlag.requiredPeakWatts / summer.requiredPeakWatts).toBeCloseTo(4.2 / 0.63, 6);
  });

  it('unterstützt alle fünf europäischen Regionen und erlaubt explizite manuelle Ertragsüberschreibung', () => {
    for (const region of SOLAR_REGIONS) {
      const nov = sizeSolarArray({
        dailyEnergyWh: 800,
        systemVoltageV: 12,
        panelWatts: 100,
        regionId: region.id,
        month: 11,
      });
      expect(nov.isManualYield).toBe(false);
      expect(nov.effectiveYieldKwhPerKwpDay).toBe(getMonthlyFlatRoofYield(region.id, 11));
      expect(nov.monthlyCoverage).toHaveLength(12);
    }

    const manual = sizeSolarArray({
      dailyEnergyWh: 1000,
      systemVoltageV: 12,
      panelWatts: 100,
      regionId: 'central_europe',
      month: 12,
      yieldKwhPerKwpDay: 2.5,
    });
    expect(manual.isManualYield).toBe(true);
    expect(manual.effectiveYieldKwhPerKwpDay).toBe(2.5);

    const decEntry = manual.monthlyCoverage[11]!;
    expect(decEntry.isManualOverride).toBe(true);
    expect(decEntry.baseYieldKwhPerKwpDay).toBe(2.5);
    expect(decEntry.effectiveYieldKwhPerKwpDay).toBe(2.5);
    expect(decEntry.coverageFactor).toBeCloseTo(manual.coverageFactor, 6);
    expect(decEntry.isSelfSustaining).toBe(true);
    for (const entry of manual.monthlyCoverage) {
      if (entry.month !== 12) {
        expect(entry.isManualOverride).toBe(false);
        expect(entry.baseYieldKwhPerKwpDay).toBe(getMonthlyFlatRoofYield('central_europe', entry.month));
      }
    }

    const manualWithDerate = sizeSolarArray({
      dailyEnergyWh: 1000,
      systemVoltageV: 12,
      panelWatts: 100,
      regionId: 'central_europe',
      month: 12,
      yieldKwhPerKwpDay: 2.0,
      deratePercent: 20,
    });
    const decDerated = manualWithDerate.monthlyCoverage[11]!;
    expect(decDerated.isManualOverride).toBe(true);
    expect(decDerated.effectiveYieldKwhPerKwpDay).toBeCloseTo(manualWithDerate.effectiveYieldKwhPerKwpDay, 6);
    expect(decDerated.coverageFactor).toBeCloseTo(manualWithDerate.coverageFactor, 6);
  });

  it('verrechnet einen Abschlag für Ausrichtung und Verschattung', () => {
    const withDerate = sizeSolarArray({
      dailyEnergyWh: 500,
      systemVoltageV: 12,
      panelWatts: 100,
      deratePercent: 30,
    });

    expect(withDerate.effectiveYieldKwhPerKwpDay).toBeCloseTo(DEFAULT_YIELD_KWH_PER_KWP_DAY * 0.7, 6);
    expect(withDerate.recommendedPeakWatts).toBe(300);
  });

  it('nennt den erwarteten batterieseitigen MPPT-Ladestrom und skaliert für 24 V und 48 V', () => {
    const at12 = sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, panelWatts: 100 });
    const at24 = sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 24, panelWatts: 100 });
    const at48 = sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 48, panelWatts: 100 });

    expect(at12.effectiveChargeVoltageV).toBeCloseTo(DEFAULT_SYSTEM_VOLTAGE, 6);
    expect(at12.effectiveMppVoltageV).toBe(18);
    expect(at12.expectedChargeCurrentA).toBeCloseTo(
      (200 * DEFAULT_MPPT_EFFICIENCY) / DEFAULT_SYSTEM_VOLTAGE,
      6
    );
    expect(at24.effectiveChargeVoltageV).toBeCloseTo(25.6, 6);
    expect(at24.effectiveMppVoltageV).toBe(36);
    expect(at24.expectedChargeCurrentA).toBeCloseTo(at12.expectedChargeCurrentA / 2, 6);
    expect(at48.effectiveChargeVoltageV).toBeCloseTo(51.2, 6);
    expect(at48.effectiveMppVoltageV).toBe(72);
    expect(at48.expectedChargeCurrentA).toBeCloseTo(at12.expectedChargeCurrentA / 4, 6);

    // Referenzfall 1000 Wh/Tag @ 12 V mit manuellem 3,0 kWh/kWp/Tag & 95 % MPPT → 403,51 Wp → 500 Wp → 37,1094 A
    const ref500 = sizeSolarArray({
      dailyEnergyWh: 1000,
      yieldKwhPerKwpDay: 3.0,
      systemVoltageV: 12,
      panelWatts: 100,
    });
    expect(ref500.requiredPeakWatts).toBeCloseTo(
      (1000 / (3000 * DEFAULT_MPPT_EFFICIENCY)) * 1000 * VDE_CHARGE_DERATING_FACTOR,
      6
    );
    expect(ref500.recommendedPeakWatts).toBe(500);
    expect(ref500.expectedChargeCurrentA).toBeCloseTo(
      (500 * DEFAULT_MPPT_EFFICIENCY) / DEFAULT_SYSTEM_VOLTAGE,
      4
    );
  });

  it('berücksichtigt den MPPT-Wirkungsgrad sowohl bei Modulleistung/Ertrag als auch beim batterieseitigen Ladestrom', () => {
    // 1000 Wh/Tag bei 3,0 kWh/kWp/Tag und 95 % MPPT → 403,51 Wp → 3 × 200 Wp = 600 Wp → 44,53 A
    const result = sizeSolarArray({
      dailyEnergyWh: 1000,
      yieldKwhPerKwpDay: 3.0,
      systemVoltageV: 12,
      panelWatts: 200,
    });
    expect(result.recommendedPeakWatts).toBe(600);
    expect(result.expectedChargeCurrentA).toBeCloseTo((600 * 0.95) / DEFAULT_SYSTEM_VOLTAGE, 4);
    expect(result.expectedChargeCurrentA).toBeCloseTo(44.53, 2);

    // 1000 Wh/Tag bei 3,0 kWh/kWp/Tag und 80 % MPPT → 479,17 Wp → 3 × 200 Wp = 600 Wp → 37,50 A
    const customEta = sizeSolarArray({
      dailyEnergyWh: 1000,
      yieldKwhPerKwpDay: 3.0,
      systemVoltageV: 12,
      panelWatts: 200,
      mpptEfficiency: 0.8,
    });
    expect(customEta.requiredPeakWatts).toBeCloseTo(
      (1000 / (3000 * 0.8)) * 1000 * VDE_CHARGE_DERATING_FACTOR,
      6
    );
    expect(customEta.recommendedPeakWatts).toBe(600);
    expect(customEta.expectedChargeCurrentA).toBeCloseTo((600 * 0.8) / DEFAULT_SYSTEM_VOLTAGE, 4);
    expect(customEta.coverageFactor).toBeCloseTo(
      ((600 / 1000) * 3000 * 0.8) / (1000 * VDE_CHARGE_DERATING_FACTOR),
      6
    );
  });

  it('skaliert requiredPeakWatts invers zu mpptEfficiency und sichert coverageFactor >= 1 im Auslegungsmonat', () => {
    const highEta = sizeSolarArray({
      dailyEnergyWh: 1000,
      yieldKwhPerKwpDay: 3.0,
      systemVoltageV: 12,
      panelWatts: 100,
      mpptEfficiency: 0.95,
    });
    const lowEta = sizeSolarArray({
      dailyEnergyWh: 1000,
      yieldKwhPerKwpDay: 3.0,
      systemVoltageV: 12,
      panelWatts: 100,
      mpptEfficiency: 0.7,
    });

    expect(lowEta.requiredPeakWatts / highEta.requiredPeakWatts).toBeCloseTo(0.95 / 0.7, 9);
    expect(lowEta.recommendedPeakWatts).toBe(600);
    expect(highEta.recommendedPeakWatts).toBe(500);
    expect(highEta.coverageFactor).toBeGreaterThanOrEqual(1);
    expect(lowEta.coverageFactor).toBeGreaterThanOrEqual(1);
    expect(lowEta.monthlyCoverage[lowEta.month - 1]!.coverageFactor).toBeCloseTo(lowEta.coverageFactor, 9);
    expect(lowEta.monthlyCoverage[lowEta.month - 1]!.isSelfSustaining).toBe(true);
  });

  it('stimmt beim täglichen und monatlichen erwarteten Solarertrag exakt mit calculateEnergyBalance überein', () => {
    const pos = { x: 0, y: 0 };
    const emptyEdges: Edge[] = [];

    for (const mpptEfficiency of [0.95, 0.8]) {
      const sizing = sizeSolarArray({
        dailyEnergyWh: 1000,
        systemVoltageV: 12,
        panelWatts: 100,
        regionId: 'central_europe',
        month: 6,
        mpptEfficiency,
      });

      const nodes: Node[] = [
        { id: 'b1', type: 'battery', position: pos, data: { capacity: 200, chemistry: 'LiFePO4' } },
        { id: 's1', type: 'solar', position: pos, data: { watts: sizing.recommendedPeakWatts, voltage: 18 } },
        {
          id: 'mppt',
          type: 'mpptController',
          position: pos,
          data: { amps: 40, efficiency: mpptEfficiency * 100 },
        },
        { id: 'c1', type: 'consumer', position: pos, data: { label: 'Last', watts: 100, hours: 10 } },
      ];

      const eb = calculateEnergyBalance({
        nodes,
        edges: emptyEdges,
        systemVoltage: 12.8,
        scenario: { regionId: 'central_europe', month: 6 },
      });

      expect(sizing.monthlyCoverage[5]!.expectedDailyYieldWh).toBeCloseTo(eb.recharge.solarWh, 6);
      for (const m of SOLAR_MONTHS) {
        expect(sizing.monthlyCoverage[m - 1]!.expectedDailyYieldWh).toBeCloseTo(
          eb.monthlyAutonomy[m - 1]!.dailySolarWh,
          6
        );
      }
    }
  });

  it('schaltet isSelfSustaining über die Grenze 1 - 1e-9 sauber um', () => {
    // Design-Monat Juni (4,2 kWh/kWp/Tag): wir wählen dailyEnergyWh so, dass
    // für Monat 5 (Mai, 3,9 kWh/kWp/Tag) bei recommendedPeakWatts = 200 Wp
    // mCoverageFactor knapp oberhalb bzw. knapp unterhalb von 1 - 1e-9 liegt.
    const mayYield = getMonthlyFlatRoofYield('central_europe', 5);
    const mpptEfficiency = 0.9;
    const expectedMayWhAt200Wp = 0.2 * mayYield * 1000 * mpptEfficiency;
    const exactDailyEnergyWhForMay = expectedMayWhAt200Wp / VDE_CHARGE_DERATING_FACTOR;

    const justSustaining = sizeSolarArray({
      dailyEnergyWh: exactDailyEnergyWhForMay,
      systemVoltageV: 12,
      panelWatts: 200,
      regionId: 'central_europe',
      month: 6,
      mpptEfficiency,
    });
    expect(justSustaining.recommendedPeakWatts).toBe(200);
    expect(justSustaining.monthlyCoverage[4]!.coverageFactor).toBeCloseTo(1, 9);
    expect(justSustaining.monthlyCoverage[4]!.isSelfSustaining).toBe(true);

    const justDeficit = sizeSolarArray({
      dailyEnergyWh: exactDailyEnergyWhForMay * (1 + 1e-6),
      systemVoltageV: 12,
      panelWatts: 200,
      regionId: 'central_europe',
      month: 6,
      mpptEfficiency,
    });
    expect(justDeficit.recommendedPeakWatts).toBe(200);
    expect(justDeficit.monthlyCoverage[4]!.coverageFactor).toBeLessThan(1 - 1e-9);
    expect(justDeficit.monthlyCoverage[4]!.isSelfSustaining).toBe(false);
  });

  it('liefert mindestens ein Panel', () => {
    const result = sizeSolarArray({ dailyEnergyWh: 5, systemVoltageV: 12, panelWatts: 100 });

    expect(result.panelCount).toBe(1);
    expect(result.recommendedPeakWatts).toBe(100);
  });

  it('wirft bei ungültigen Eingaben, statt zu schätzen (Rule M)', () => {
    expect(() => sizeSolarArray({ dailyEnergyWh: 0, systemVoltageV: 12 })).toThrow(RangeError);
    expect(() => sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, deratePercent: 90 })).toThrow(
      RangeError
    );
    expect(() => sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, yieldKwhPerKwpDay: -1 })).toThrow(
      RangeError
    );
    expect(() => sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, mpptEfficiency: 0 })).toThrow(
      RangeError
    );
    expect(() => sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, mpptEfficiency: 1.5 })).toThrow(
      RangeError
    );
    expect(() =>
      sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, mpptEfficiency: Number.NaN })
    ).toThrow(RangeError);
    expect(() =>
      sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, mpptEfficiency: Number.POSITIVE_INFINITY })
    ).toThrow(RangeError);
  });
});
