import { describe, expect, it } from 'vitest';

import {
  MAX_MODELED_DESIGN_CURRENT_A,
  formatCrossSectionList,
  formatCrossSectionMm2,
  formatCrossSectionNumber,
  formatCrossSectionRange,
  formatDerateFactorLabel,
  formatMaxCrossSectionLabel,
  formatMaxDesignCurrentLabel,
  formatMinCrossSectionLabel,
} from './ampacityFormat';
import { MAX_STANDARD_CROSS_SECTION_MM2, MIN_STANDARD_CROSS_SECTION_MM2 } from './cableSizing';
import { DERATE_FACTOR, MAX_MODELED_AMPACITY_A, VDE_SIZES } from './electrical';

describe('lib/ampacityFormat', () => {
  it('leitet MAX_MODELED_DESIGN_CURRENT_A aus MAX_MODELED_AMPACITY_A und DERATE_FACTOR ab', () => {
    expect(MAX_MODELED_DESIGN_CURRENT_A).toBe(Math.round(MAX_MODELED_AMPACITY_A * DERATE_FACTOR * 10) / 10);
    expect(MAX_MODELED_DESIGN_CURRENT_A).toBe(205.8);
  });

  it('formatiert einzelne Querschnitte im deutschen Stil', () => {
    expect(formatCrossSectionNumber(1.5)).toBe('1,5');
    expect(formatCrossSectionNumber(185)).toBe('185');
    expect(formatCrossSectionMm2(2.5)).toBe('2,5 mm²');
    expect(formatCrossSectionMm2(70)).toBe('70 mm²');
  });

  it('liefert Min- und Max-Normgrößen-Labels aus lib/cableSizing', () => {
    expect(formatMinCrossSectionLabel()).toBe(formatCrossSectionMm2(MIN_STANDARD_CROSS_SECTION_MM2));
    expect(formatMaxCrossSectionLabel()).toBe(formatCrossSectionMm2(MAX_STANDARD_CROSS_SECTION_MM2));
    expect(formatMinCrossSectionLabel()).toBe('1,5 mm²');
    expect(formatMaxCrossSectionLabel()).toBe('185 mm²');
  });

  it('formatiert die Spanne der Normreihe inklusive Randfällen', () => {
    expect(formatCrossSectionRange()).toBe('1,5 bis 185 mm²');
    expect(formatCrossSectionRange(VDE_SIZES, '–')).toBe('1,5–185 mm²');
    expect(formatCrossSectionRange([16])).toBe('16 mm²');
    expect(formatCrossSectionRange([])).toBe('');
  });

  it('formatiert die komplette Liste der Normquerschnitte', () => {
    expect(formatCrossSectionList()).toBe(
      '1,5 · 2,5 · 4 · 6 · 10 · 16 · 25 · 35 · 50 · 70 · 95 · 120 · 150 · 185 mm²'
    );
    expect(formatCrossSectionList([1.5, 2.5], '/')).toBe('1,5/2,5 mm²');
    expect(formatCrossSectionList([])).toBe('');
  });

  it('formatiert Design-Stromobergrenze und Derating-Faktor', () => {
    expect(formatMaxDesignCurrentLabel()).toBe('205,8 A');
    expect(formatMaxDesignCurrentLabel('en')).toBe('205.8 A');
    expect(formatDerateFactorLabel()).toBe('0,7');
  });
});
