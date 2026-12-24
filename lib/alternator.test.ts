import { describe, expect, it } from 'vitest';
import {
  ALTERNATOR_CRITICAL_THRESHOLD_PERCENT,
  ALTERNATOR_WARN_THRESHOLD_PERCENT,
  DEFAULT_DCDC_EFFICIENCY,
  DEFAULT_VEHICLE_BASE_LOAD_AMPS,
  calculateAlternatorUtilization,
  calculateBoosterInputCurrent,
  hasSmartAlternatorControlSignal,
  isDcdcControlSignal,
  normalizeEfficiency,
  recommendMinimumFuseAmps,
} from './alternator';

describe('lib/alternator — normalizeEfficiency', () => {
  it('behält Legacy-Dezimalwerte im Bereich (0, 1] unverändert bei', () => {
    expect(normalizeEfficiency(0.87)).toBeCloseTo(0.87, 6);
    expect(normalizeEfficiency(0.9)).toBeCloseTo(0.9, 6);
    expect(normalizeEfficiency(1)).toBe(1);
    expect(normalizeEfficiency(0.01)).toBeCloseTo(0.01, 6);
  });

  it('wandelt Prozentwerte im Bereich (1, 100] in Dezimalbrüche um', () => {
    expect(normalizeEfficiency(87)).toBeCloseTo(0.87, 6);
    expect(normalizeEfficiency(98.5)).toBeCloseTo(0.985, 6);
    expect(normalizeEfficiency(94)).toBeCloseTo(0.94, 6);
    expect(normalizeEfficiency(92)).toBeCloseTo(0.92, 6);
    expect(normalizeEfficiency(100)).toBe(1);
  });

  it('fällt bei fehlenden oder unphysikalischen Werten auf den Fallback zurück', () => {
    expect(normalizeEfficiency(undefined)).toBe(DEFAULT_DCDC_EFFICIENCY);
    expect(normalizeEfficiency(null)).toBe(DEFAULT_DCDC_EFFICIENCY);
    expect(normalizeEfficiency(0)).toBe(DEFAULT_DCDC_EFFICIENCY);
    expect(normalizeEfficiency(-10)).toBe(DEFAULT_DCDC_EFFICIENCY);
    expect(normalizeEfficiency(101)).toBe(DEFAULT_DCDC_EFFICIENCY);
    expect(normalizeEfficiency(Number.NaN, 0.95)).toBe(0.95);
  });
});

describe('lib/alternator — calculateBoosterInputCurrent', () => {
  it('rechnet 12V-auf-24V-Step-Up mit 87 % Wirkungsgrad auf ~68,97 A Eingangsstrom', () => {
    const inputA = calculateBoosterInputCurrent({
      outputAmps: 30,
      efficiency: 87,
      vIn: 12,
      vOut: 24,
    });
    expect(inputA).toBeCloseTo(68.9655, 3);
  });

  it('verwendet die realen Preset-Wirkungsgrade (87, 98.5, 94, 92) statt Fallback 0,9', () => {
    expect(calculateBoosterInputCurrent({ outputAmps: 30, efficiency: 87, vIn: 12, vOut: 12 })).toBeCloseTo(
      30 / 0.87,
      4
    );
    expect(calculateBoosterInputCurrent({ outputAmps: 50, efficiency: 98.5, vIn: 12, vOut: 12 })).toBeCloseTo(
      50 / 0.985,
      4
    );
    expect(calculateBoosterInputCurrent({ outputAmps: 40, efficiency: 94, vIn: 12, vOut: 12 })).toBeCloseTo(
      40 / 0.94,
      4
    );
    expect(calculateBoosterInputCurrent({ outputAmps: 30, efficiency: 92, vIn: 12, vOut: 12 })).toBeCloseTo(
      30 / 0.92,
      4
    );
  });

  it('unterstützt Step-Down (24 V Starter → 12 V Aufbau)', () => {
    const inputA = calculateBoosterInputCurrent({
      outputAmps: 40,
      efficiency: 90,
      vIn: 24,
      vOut: 12,
    });
    expect(inputA).toBeCloseTo(22.2222, 3);
  });

  it('liefert 0 bei nicht-positivem Ausgangsstrom', () => {
    expect(calculateBoosterInputCurrent({ outputAmps: 0, efficiency: 90 })).toBe(0);
    expect(calculateBoosterInputCurrent({ outputAmps: -10, efficiency: 90 })).toBe(0);
  });
});

describe('lib/alternator — calculateAlternatorUtilization', () => {
  it('nutzt standardmäßig 20 A Fahrzeug-Grundlast und meldet ok / warn / bad exakt an 80 % und 100 %', () => {
    expect(DEFAULT_VEHICLE_BASE_LOAD_AMPS).toBe(20);
    expect(ALTERNATOR_WARN_THRESHOLD_PERCENT).toBe(80);
    expect(ALTERNATOR_CRITICAL_THRESHOLD_PERCENT).toBe(100);

    // 60 + 20 = 80 A / 100 A = 80 % → ok (Grenze inklusive)
    const at80 = calculateAlternatorUtilization({
      boosterInputCurrentsA: [60],
      alternatorAmps: 100,
    });
    expect(at80.totalLoadAmps).toBe(80);
    expect(at80.utilizationPercent).toBeCloseTo(80, 6);
    expect(at80.state).toBe('ok');

    // 61 + 20 = 81 A / 100 A = 81 % → warn
    const over80 = calculateAlternatorUtilization({
      boosterInputCurrentsA: [61],
      alternatorAmps: 100,
    });
    expect(over80.state).toBe('warn');

    // 90 A Booster bei 90 % Effizienz (= 100 A Eingang) + 20 A Grundlast = 120 A an 90 A Lima → bad
    const overload = calculateAlternatorUtilization({
      boosterInputCurrentsA: [100],
      alternatorAmps: 90,
    });
    expect(overload.totalLoadAmps).toBe(120);
    expect(overload.utilizationPercent).toBeCloseTo(133.3333, 3);
    expect(overload.state).toBe('bad');
  });

  it('summiert mehrere Booster und berücksichtigt eine benutzerdefinierte Grundlast', () => {
    const res = calculateAlternatorUtilization({
      boosterInputCurrentsA: [33.33, 42.55],
      alternatorAmps: 150,
      vehicleBaseLoadAmps: 30,
    });
    expect(res.boosterInputSumA).toBeCloseTo(75.88, 2);
    expect(res.vehicleBaseLoadAmps).toBe(30);
    expect(res.totalLoadAmps).toBeCloseTo(105.88, 2);
    expect(res.state).toBe('ok');
  });
});

describe('lib/alternator — Steuersignal-Helfer', () => {
  it('akzeptiert nur dplus und ign als Euro-6-taugliches Steuersignal', () => {
    expect(hasSmartAlternatorControlSignal('dplus')).toBe(true);
    expect(hasSmartAlternatorControlSignal('ign')).toBe(true);
    expect(hasSmartAlternatorControlSignal('voltage')).toBe(false);
    expect(hasSmartAlternatorControlSignal('none')).toBe(false);
    expect(hasSmartAlternatorControlSignal(undefined)).toBe(false);
  });

  it('validiert bekannte DcdcControlSignal-Werte', () => {
    expect(isDcdcControlSignal('dplus')).toBe(true);
    expect(isDcdcControlSignal('ign')).toBe(true);
    expect(isDcdcControlSignal('voltage')).toBe(true);
    expect(isDcdcControlSignal('none')).toBe(true);
    expect(isDcdcControlSignal('other')).toBe(false);
    expect(isDcdcControlSignal(null)).toBe(false);
  });

  it('empfiehlt immer die kleinste Norm-Sicherung ≥ Betriebsstrom', () => {
    expect(recommendMinimumFuseAmps(35.6)).toBe(40);
    expect(recommendMinimumFuseAmps(30)).toBe(30);
    expect(recommendMinimumFuseAmps(69.0)).toBe(80);
    expect(recommendMinimumFuseAmps(0)).toBeNull();
    expect(recommendMinimumFuseAmps(500)).toBeNull();
  });
});
