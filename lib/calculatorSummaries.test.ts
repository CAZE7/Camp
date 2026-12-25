import { describe, expect, it } from 'vitest';

import type { CalculatorId } from './seo/types';
import { getCalculatorSummary } from './calculatorSummaries';

const ALL_CALCULATOR_IDS: readonly CalculatorId[] = [
  'kabelquerschnitt',
  'spannungsabfall',
  'batteriekapazitaet',
  'solaranlage',
  'wechselrichter',
];

describe('getCalculatorSummary', () => {
  it('liefert eine vollständige Referenzrechnung für jeden bekannten Rechner', () => {
    for (const id of ALL_CALCULATOR_IDS) {
      const summary = getCalculatorSummary(id);
      expect(summary.id).toBe(id);
      expect(summary.title.length).toBeGreaterThan(5);
      expect(summary.formula.length).toBeGreaterThan(5);
      expect(summary.defaultInputs.length).toBeGreaterThanOrEqual(3);
      expect(summary.referenceOutputs.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('nutzt konsistente Referenzwerte aus den lib-Rechenmodulen', () => {
    const cable = getCalculatorSummary('kabelquerschnitt');
    expect(cable.referenceOutputs.some((entry) => entry.value.includes('mm²'))).toBe(true);

    const drop = getCalculatorSummary('spannungsabfall');
    expect(drop.referenceOutputs.some((entry) => entry.value.includes('V'))).toBe(true);
    expect(drop.referenceOutputs.some((entry) => entry.value.includes('%'))).toBe(true);

    const battery = getCalculatorSummary('batteriekapazitaet');
    expect(battery.referenceOutputs.some((entry) => entry.value.includes('Ah'))).toBe(true);

    const solar = getCalculatorSummary('solaranlage');
    expect(solar.referenceOutputs.some((entry) => entry.value.includes('Wp'))).toBe(true);

    const inverter = getCalculatorSummary('wechselrichter');
    expect(inverter.referenceOutputs.some((entry) => entry.value.includes('220 W'))).toBe(true);
    expect(inverter.referenceOutputs.some((entry) => entry.value.includes('700 W'))).toBe(true);
  });
});
