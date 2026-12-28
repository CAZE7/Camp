import { describe, expect, it } from 'vitest';

import { DEFAULT_MPPT_EFFICIENCY, DEFAULT_YIELD_KWH_PER_KWP_DAY, sizeSolarArray } from './solarSizing';
import { getMonthlyFlatRoofYield, SOLAR_REGIONS } from './solarIrradiance';
import { DEFAULT_SYSTEM_VOLTAGE, VDE_CHARGE_DERATING_FACTOR } from './vde-standards';

/**
 * Erwartungswerte von Hand aus den Modellgrößen nachgerechnet
 * (P = E / Ertrag · 1000 Wp · Ladezeit-Aufschlag).
 */
describe('sizeSolarArray', () => {
  it('rechnet aus Tagesbedarf und regionalem Flachdach-Sommerertrag (Mitteleuropa Juni = 4,20) die Modulleistung', () => {
    // 500 Wh bei 4,2 kWh/kWp/Tag → 119,05 Wp · 1,15 = 136,9 Wp → 2 × 100 Wp
    const result = sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, panelWatts: 100 });

    expect(result.regionId).toBe('central_europe');
    expect(result.month).toBe(6);
    expect(result.isManualYield).toBe(false);
    expect(result.effectiveYieldKwhPerKwpDay).toBe(DEFAULT_YIELD_KWH_PER_KWP_DAY);
    expect(result.effectiveYieldKwhPerKwpDay).toBe(4.2);
    expect(result.requiredPeakWatts).toBeCloseTo((500 / 4200) * 1000 * VDE_CHARGE_DERATING_FACTOR, 6);
    expect(result.panelCount).toBe(2);
    expect(result.recommendedPeakWatts).toBe(200);
    expect(result.coverageFactor).toBeCloseTo(((200 / 1000) * 4200) / (500 * VDE_CHARGE_DERATING_FACTOR), 6);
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
    expect(withDerate.recommendedPeakWatts).toBe(200);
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

    // Referenzfall 1000 Wh/Tag @ 12 V mit manuellem 3,0 kWh/kWp/Tag → 400 Wp → 29,6875 A
    const ref400 = sizeSolarArray({
      dailyEnergyWh: 1000,
      yieldKwhPerKwpDay: 3.0,
      systemVoltageV: 12,
      panelWatts: 100,
    });
    expect(ref400.recommendedPeakWatts).toBe(400);
    expect(ref400.expectedChargeCurrentA).toBeCloseTo(29.6875, 4);
  });

  it('liefert für 400 Wp bei 12 V (12,8 V Nennspannung) und 95 % MPPT-Wirkungsgrad ~29,69 A statt 22,22 A (PV-Stringstrom)', () => {
    const result = sizeSolarArray({
      dailyEnergyWh: 1000,
      yieldKwhPerKwpDay: 3.0,
      systemVoltageV: 12,
      panelWatts: 200,
    });
    expect(result.recommendedPeakWatts).toBe(400);
    expect(result.expectedChargeCurrentA).toBeCloseTo((400 * 0.95) / DEFAULT_SYSTEM_VOLTAGE, 4);
    expect(result.expectedChargeCurrentA).toBeCloseTo(29.69, 2);

    const customEta = sizeSolarArray({
      dailyEnergyWh: 1000,
      yieldKwhPerKwpDay: 3.0,
      systemVoltageV: 12,
      panelWatts: 200,
      mpptEfficiency: 0.8,
    });
    expect(customEta.expectedChargeCurrentA).toBeCloseTo((400 * 0.8) / DEFAULT_SYSTEM_VOLTAGE, 4);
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
  });
});
