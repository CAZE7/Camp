import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SOLAR_REGION_ID,
  DEFAULT_SUMMER_MONTH,
  DEFAULT_WINTER_MONTH,
  defaultMonthForSeason,
  formatAutarkMonthRange,
  getMonthlyFlatRoofYield,
  getMonthlySolarFactor,
  getSolarRegion,
  isSolarMonth,
  isSolarRegionId,
  isWinterMonth,
  MONTH_INITIALS_DE,
  MONTH_LABELS_DE,
  MONTH_SHORT_LABELS_DE,
  REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY,
  SOLAR_MONTHS,
  SOLAR_REGION_IDS,
  SOLAR_REGIONS,
} from './solarIrradiance';

describe('lib/solarIrradiance — europäische Monats-Ertragskurven (Flachdach)', () => {
  it('enthält exakt fünf europäische Regionen mit jeweils 12 Monatswerten', () => {
    expect(SOLAR_REGIONS).toHaveLength(5);
    expect(SOLAR_REGION_IDS).toEqual([
      'scandinavia',
      'northern_germany',
      'central_europe',
      'alpine',
      'southern_europe',
    ]);
    for (const region of SOLAR_REGIONS) {
      expect(region.monthlyYieldKwhPerKwpDay).toHaveLength(12);
      for (const value of region.monthlyYieldKwhPerKwpDay) {
        expect(value).toBeGreaterThan(0);
        expect(value).toBeLessThan(8);
      }
    }
  });

  it('ankert Mitteleuropa auf 4,20 (Juni), 0,95 (November) und 0,63 kWh/kWp/Tag (Dezember)', () => {
    expect(getMonthlyFlatRoofYield('central_europe', 6)).toBe(4.2);
    expect(getMonthlyFlatRoofYield('central_europe', 11)).toBe(0.95);
    expect(getMonthlyFlatRoofYield('central_europe', 12)).toBe(0.63);
    expect(getMonthlySolarFactor('central_europe', 6)).toBe(1);
    expect(getMonthlySolarFactor('central_europe', 12)).toBeCloseTo(0.15, 4);
    expect(REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY).toBe(4.2);
  });

  it('garantiert streng monotone Saisonkurven (Jan→Jun steigend, Jun→Dez fallend) für alle 5 Regionen', () => {
    for (const region of SOLAR_REGIONS) {
      const curve = region.monthlyYieldKwhPerKwpDay;
      for (let i = 0; i < 5; i += 1) {
        expect(curve[i + 1]!).toBeGreaterThan(curve[i]!);
      }
      for (let i = 5; i < 11; i += 1) {
        expect(curve[i + 1]!).toBeLessThan(curve[i]!);
      }
    }
  });

  it('ordnet den Dezember-Ertrag physikalisch nach Breitengrad (Nord < Mitte < Süd)', () => {
    const decScand = getMonthlyFlatRoofYield('scandinavia', 12);
    const decNorth = getMonthlyFlatRoofYield('northern_germany', 12);
    const decCentral = getMonthlyFlatRoofYield('central_europe', 12);
    const decAlpine = getMonthlyFlatRoofYield('alpine', 12);
    const decSouth = getMonthlyFlatRoofYield('southern_europe', 12);

    expect(decScand).toBeLessThan(decNorth);
    expect(decNorth).toBeLessThan(decCentral);
    expect(decCentral).toBeLessThan(decAlpine);
    expect(decAlpine).toBeLessThan(decSouth);
  });

  it('liefert konsistente Hilfsfunktionen und deutsche Monatsnamen', () => {
    expect(DEFAULT_SOLAR_REGION_ID).toBe('central_europe');
    expect(DEFAULT_SUMMER_MONTH).toBe(6);
    expect(DEFAULT_WINTER_MONTH).toBe(12);
    expect(defaultMonthForSeason('summer')).toBe(6);
    expect(defaultMonthForSeason('winter')).toBe(12);
    expect(isWinterMonth(11)).toBe(true);
    expect(isWinterMonth(12)).toBe(true);
    expect(isWinterMonth(1)).toBe(true);
    expect(isWinterMonth(2)).toBe(true);
    expect(isWinterMonth(6)).toBe(false);

    expect(isSolarRegionId('central_europe')).toBe(true);
    expect(isSolarRegionId('mars')).toBe(false);
    expect(isSolarMonth(1)).toBe(true);
    expect(isSolarMonth(12)).toBe(true);
    expect(isSolarMonth(0)).toBe(false);
    expect(isSolarMonth(13)).toBe(false);
    expect(isSolarMonth(6.5)).toBe(false);

    expect(getSolarRegion('southern_europe').latitudeLabel).toBe('40°N');
    expect(SOLAR_MONTHS).toHaveLength(12);
    expect(MONTH_LABELS_DE[11]).toBe('November');
    expect(MONTH_SHORT_LABELS_DE[12]).toBe('Dez');
    expect(MONTH_INITIALS_DE[1]).toBe('J');
  });

  it('formatiert zusammenhängende und leere Autarkie-Monatsbereiche auf Deutsch', () => {
    expect(
      formatAutarkMonthRange(
        SOLAR_MONTHS.map((month) => ({ month, isSelfSustaining: month >= 4 && month <= 9 }))
      )
    ).toBe('Apr–Sep autark');

    expect(formatAutarkMonthRange(SOLAR_MONTHS.map((month) => ({ month, isSelfSustaining: true })))).toBe(
      'Ganzjährig autark'
    );

    expect(formatAutarkMonthRange(SOLAR_MONTHS.map((month) => ({ month, isSelfSustaining: false })))).toBe(
      'Kein Monat autark'
    );

    expect(
      formatAutarkMonthRange(
        SOLAR_MONTHS.map((month) => ({ month, isSelfSustaining: month === 6 || month === 8 }))
      )
    ).toBe('Jun, Aug autark');
  });
});
