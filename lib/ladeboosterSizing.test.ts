import { describe, expect, it } from 'vitest';

import {
  calculateLadeboosterSizing,
  classifyLadeboosterDeviceClass,
  LADEBOOSTER_BOUNDS,
  LADEBOOSTER_CHEMISTRIES,
  LADEBOOSTER_C_RATE_WINDOWS,
  LADEBOOSTER_CV_PHASE_FACTOR,
  LADEBOOSTER_DEFAULTS,
  LADEBOOSTER_DEVICE_CLASS_FALLBACK,
} from './ladeboosterSizing';

describe('lib/ladeboosterSizing', () => {
  it('exportiert die erwarteten Grenzen, Standardwerte, Chemien und Konstanten', () => {
    expect(LADEBOOSTER_CHEMISTRIES).toEqual(['lifepo4', 'lead']);
    expect(LADEBOOSTER_BOUNDS).toEqual({
      batteryAh: { min: 50, max: 1200 },
      driveHours: { min: 1, max: 24 },
      alternatorA: { min: 40, max: 400 },
    });
    expect(LADEBOOSTER_DEFAULTS).toEqual({
      batteryAh: 330,
      chemistry: 'lifepo4',
      driveHours: 5,
      alternatorA: 180,
    });
    expect(LADEBOOSTER_CV_PHASE_FACTOR).toBe(1.2);
    expect(LADEBOOSTER_C_RATE_WINDOWS.lifepo4).toMatchObject({ min: 0.3, max: 0.5 });
    expect(LADEBOOSTER_C_RATE_WINDOWS.lead).toMatchObject({ min: 0.2, max: 0.3 });
  });

  it('klassifiziert Geräteklassen exakt entlang der Schwellenwerte', () => {
    expect(classifyLadeboosterDeviceClass(20)).toBe('30-A-Klasse');
    expect(classifyLadeboosterDeviceClass(35)).toBe('30-A-Klasse');
    expect(classifyLadeboosterDeviceClass(35.1)).toBe('60–70-A-Klasse');
    expect(classifyLadeboosterDeviceClass(75)).toBe('60–70-A-Klasse');
    expect(classifyLadeboosterDeviceClass(75.1)).toBe('90-A-Klasse');
    expect(classifyLadeboosterDeviceClass(100)).toBe('90-A-Klasse');
    expect(classifyLadeboosterDeviceClass(100.1)).toBe('100–120-A-Klasse');
    expect(classifyLadeboosterDeviceClass(130)).toBe('100–120-A-Klasse');
    expect(classifyLadeboosterDeviceClass(130.1)).toBe(LADEBOOSTER_DEVICE_CLASS_FALLBACK);
  });

  it('rechnet den Standardfall (330 Ah LiFePO4, 5 h, 180 A) identisch zum bisherigen Rechner', () => {
    const result = calculateLadeboosterSizing(LADEBOOSTER_DEFAULTS);

    expect(result.targetCurrentA).toBeCloseTo(79.2, 6);
    expect(result.cRate).toBeCloseTo(0.24, 6);
    expect(result.minCurrentA).toBeCloseTo(99, 6);
    expect(result.maxCurrentA).toBeCloseTo(165, 6);
    expect(result.sizedCurrentA).toBeCloseTo(99, 6);
    expect(result.windowPosition).toBe('below');
    expect(result.deviceClass).toBe('90-A-Klasse');
    expect(result.boosterInputA).toBeCloseTo(110, 6);
    expect(result.totalAlternatorLoadA).toBeCloseTo(130, 6);
    expect(result.alternatorUtilizationPercent).toBeCloseTo((130 / 180) * 100, 6);
    expect(result.alternatorState).toBe('ok');
  });

  it('erkennt C-Raten innerhalb und oberhalb des Fensters sowie Warn-/Überlast-Zustände der Lichtmaschine', () => {
    // 200 Ah lead, 4 h -> target = 60 A (0.30 C = obere Grenze des Blei-Fensters 40..60 A)
    // boosterInput = 60 / 0.9 = 66.67 A; totalLoad = 86.67 A; 86.67 / 100 = 86.67% -> warn
    const warnCase = calculateLadeboosterSizing({
      batteryAh: 200,
      chemistry: 'lead',
      driveHours: 4,
      alternatorA: 100,
    });
    expect(warnCase.windowPosition).toBe('within');
    expect(warnCase.windowName).toBe('Blei-Fenster');
    expect(warnCase.deviceClass).toBe('60–70-A-Klasse');
    expect(warnCase.alternatorState).toBe('warn');

    // 400 Ah LiFePO4, 2 h -> target = 240 A (0.60 C > 0.50 C max -> above, clamped to 200 A)
    // boosterInput = 200 / 0.9 = 222.22 A; totalLoad = 242.22 A; 242.22 / 180 = 134.57% -> bad
    const badCase = calculateLadeboosterSizing({
      batteryAh: 400,
      chemistry: 'lifepo4',
      driveHours: 2,
      alternatorA: 180,
    });
    expect(badCase.windowPosition).toBe('above');
    expect(badCase.sizedCurrentA).toBeCloseTo(200, 6);
    expect(badCase.deviceClass).toBe(LADEBOOSTER_DEVICE_CLASS_FALLBACK);
    expect(badCase.alternatorState).toBe('bad');
  });

  it('klassifiziert deviceClass aus dem geklemmten sizedCurrentA konsistent zur Lichtmaschinenlast', () => {
    // Oberhalb des Blei-Fensters: 100 Ah Blei, 1 h, 90 A -> target 120 A, geklemmt auf 30 A (0.3 C)
    // boosterInput = 30 / 0.9 = 33.33 A; totalLoad = 53.33 A -> 59.26% auf 90-A-Lichtmaschine (ok)
    const clampedAbove = calculateLadeboosterSizing({
      batteryAh: 100,
      chemistry: 'lead',
      driveHours: 1,
      alternatorA: 90,
    });
    expect(clampedAbove.targetCurrentA).toBeCloseTo(120, 6);
    expect(clampedAbove.windowPosition).toBe('above');
    expect(clampedAbove.sizedCurrentA).toBeCloseTo(30, 6);
    expect(clampedAbove.deviceClass).toBe('30-A-Klasse');
    expect(clampedAbove.alternatorState).toBe('ok');

    // Unterhalb des LiFePO4-Fensters: 400 Ah LiFePO4, 12 h, 180 A -> target 40 A, angehoben auf 120 A (0.3 C)
    const clampedBelow = calculateLadeboosterSizing({
      batteryAh: 400,
      chemistry: 'lifepo4',
      driveHours: 12,
      alternatorA: 180,
    });
    expect(clampedBelow.targetCurrentA).toBeCloseTo(40, 6);
    expect(clampedBelow.windowPosition).toBe('below');
    expect(clampedBelow.sizedCurrentA).toBeCloseTo(120, 6);
    expect(clampedBelow.deviceClass).toBe('100–120-A-Klasse');
  });
});
