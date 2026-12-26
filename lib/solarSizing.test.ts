import { describe, expect, it } from 'vitest';

import { DEFAULT_MPPT_EFFICIENCY, DEFAULT_YIELD_KWH_PER_KWP_DAY, sizeSolarArray } from './solarSizing';
import {
  DEFAULT_SYSTEM_VOLTAGE,
  VDE_CHARGE_DERATING_FACTOR,
  VDE_SOLAR_WINTER_REDUCTION,
} from './vde-standards';

/**
 * Wie in `batterySizing.test.ts`: Erwartungswerte von Hand aus den
 * Modellgrößen nachgerechnet (P = E / Ertrag · 1000 Wp · Ladezeit-Aufschlag).
 */
describe('sizeSolarArray', () => {
  it('rechnet aus Tagesbedarf und spezifischem Ertrag die Modulleistung', () => {
    // 500 Wh bei 3,0 kWh/kWp/Tag → 166,7 Wp · 1,15 = 191,7 Wp → 2 × 100 Wp
    const result = sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, panelWatts: 100 });

    expect(result.effectiveYieldKwhPerKwpDay).toBe(DEFAULT_YIELD_KWH_PER_KWP_DAY);
    expect(result.requiredPeakWatts).toBeCloseTo((500 / 3000) * 1000 * VDE_CHARGE_DERATING_FACTOR, 6);
    expect(result.panelCount).toBe(2);
    expect(result.recommendedPeakWatts).toBe(200);
    // Ertrag der Empfehlung: 200 Wp · 3,0 kWh/kWp/Tag = 600 Wh. Bezug ist der
    // Design-Bedarf inkl. Ladezeit-Aufschlag: 500 Wh · 1,15 = 575 Wh → 104,3 %.
    expect(result.coverageFactor).toBeCloseTo(((200 / 1000) * 3000) / (500 * VDE_CHARGE_DERATING_FACTOR), 6);
  });

  it('legt im Winterfall mit 35 % des Ertrags aus', () => {
    const summer = sizeSolarArray({ dailyEnergyWh: 500, systemVoltageV: 12, panelWatts: 100 });
    const winter = sizeSolarArray({
      dailyEnergyWh: 500,
      systemVoltageV: 12,
      panelWatts: 100,
      winterDesign: true,
    });

    expect(winter.seasonFactor).toBe(VDE_SOLAR_WINTER_REDUCTION);
    expect(winter.recommendedPeakWatts).toBeGreaterThan(summer.recommendedPeakWatts);
    // Die ungerundete Anforderung skaliert exakt mit dem Winterfaktor; das
    // Panelraster rundet danach (Sommer 2 × 100 Wp, Winter 6 × 100 Wp).
    expect(winter.requiredPeakWatts / summer.requiredPeakWatts).toBeCloseTo(1 / 0.35, 6);
    expect(summer.recommendedPeakWatts).toBe(200);
    expect(winter.recommendedPeakWatts).toBe(600);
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

    // Referenzfall 1000 Wh/Tag @ 12 V → 400 Wp → (400 * 0,95) / 12,8 = 29,6875 A
    const ref400 = sizeSolarArray({ dailyEnergyWh: 1000, systemVoltageV: 12, panelWatts: 100 });
    expect(ref400.recommendedPeakWatts).toBe(400);
    expect(ref400.expectedChargeCurrentA).toBeCloseTo(29.6875, 4);
  });

  it('liefert für 400 Wp bei 12 V (12,8 V Nennspannung) und 95 % MPPT-Wirkungsgrad ~29,69 A statt 22,22 A (PV-Stringstrom)', () => {
    const result = sizeSolarArray({ dailyEnergyWh: 1000, systemVoltageV: 12, panelWatts: 200 });
    expect(result.recommendedPeakWatts).toBe(400);
    expect(result.expectedChargeCurrentA).toBeCloseTo((400 * 0.95) / DEFAULT_SYSTEM_VOLTAGE, 4);
    expect(result.expectedChargeCurrentA).toBeCloseTo(29.69, 2);

    const customEta = sizeSolarArray({
      dailyEnergyWh: 1000,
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
