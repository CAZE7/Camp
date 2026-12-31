import { describe, expect, it } from 'vitest';

import {
  effectiveSurgeMultiplier,
  evaluateAcConverterContinuousOverload,
  INVERTER_LOAD_CATEGORIES,
  isInverterLoadCategory,
  LOAD_CATEGORY_SURGE_MULTIPLIERS,
  sizeInverter,
} from './inverterSizing';
import { VDE_DISCHARGE_VOLTAGE_FACTOR, VDE_INVERTER_EFFICIENCY } from './vde-standards';

describe('lib/inverterSizing', () => {
  it('definiert die fünf Lastkategorien mit 1x bis 5x Anlauffaktor', () => {
    expect(INVERTER_LOAD_CATEGORIES).toEqual(['resistive', 'electronics', 'motor', 'pump', 'compressor']);
    expect(LOAD_CATEGORY_SURGE_MULTIPLIERS).toEqual({
      resistive: 1,
      electronics: 1.25,
      motor: 3,
      pump: 4,
      compressor: 5,
    });
  });

  it('ermittelt den effektiven Anlauffaktor (Override vor Kategorie vor 1x-Fallback)', () => {
    expect(effectiveSurgeMultiplier({})).toBe(1);
    expect(effectiveSurgeMultiplier({ loadCategory: 'electronics' })).toBe(1.25);
    expect(effectiveSurgeMultiplier({ loadCategory: 'motor' })).toBe(3);
    expect(effectiveSurgeMultiplier({ loadCategory: 'pump' })).toBe(4);
    expect(effectiveSurgeMultiplier({ loadCategory: 'compressor' })).toBe(5);
    expect(effectiveSurgeMultiplier({ loadCategory: 'compressor', surgeMultiplier: 3.5 })).toBe(3.5);
    // Ungültige Überschreibungen fallen sauber auf die Kategorie zurück
    expect(effectiveSurgeMultiplier({ loadCategory: 'pump', surgeMultiplier: 0.5 })).toBe(4);
    expect(effectiveSurgeMultiplier({ loadCategory: 'pump', surgeMultiplier: 12 })).toBe(4);
    expect(isInverterLoadCategory('compressor')).toBe(true);
    expect(isInverterLoadCategory('unknown')).toBe(false);
  });

  it('berechnet Dauerleistung als Summe und Anlaufspitze als max(Startgerät-Spitze + übrige Dauerlast)', () => {
    // Beispiel: Kompressor-Kühlschrank 150 W (5x -> 750 W Anlauf) + Wasserpumpe 200 W (4x -> 800 W Anlauf) + Laptop 100 W (1.25x)
    // Dauerlast = 150 + 200 + 100 = 450 W
    // Start Kühlschrank: 750 + 200 + 100 = 1050 W (extra: 150 * 4 = 600 W)
    // Start Pumpe:       150 + 800 + 100 = 1050 W (extra: 200 * 3 = 600 W)
    // Mit 250 W Pumpe:   150 + 1000 + 100 = 1250 W (extra: 250 * 3 = 750 W > 600 W)
    const result = sizeInverter({
      loads: [
        { watts: 150, loadCategory: 'compressor' },
        { watts: 250, loadCategory: 'pump' },
        { watts: 100, loadCategory: 'electronics' },
      ],
      systemVoltageV: 12,
    });

    expect(result.continuousWatts).toBe(500);
    expect(result.peakSurgeWatts).toBe(1250);
  });

  it('berücksichtigt benutzerdefinierte surgeMultiplier-Überschreibungen', () => {
    const result = sizeInverter({
      loads: [
        { watts: 400, loadCategory: 'motor', surgeMultiplier: 6 },
        { watts: 500, loadCategory: 'resistive' },
      ],
      systemVoltageV: 12,
    });

    // Dauer: 900 W, Start Motor: 400 * 6 + 500 = 2900 W
    expect(result.continuousWatts).toBe(900);
    expect(result.peakSurgeWatts).toBe(2900);
  });

  it('berechnet exakte DC-Eingangsströme für 12 V, 24 V und 48 V', () => {
    const loads = [{ watts: 1000, loadCategory: 'resistive' as const }];

    const r12 = sizeInverter({ loads, systemVoltageV: 12 });
    const r24 = sizeInverter({ loads, systemVoltageV: 24 });
    const r48 = sizeInverter({ loads, systemVoltageV: 48 });

    const expected12 = 1000 / (12 * VDE_DISCHARGE_VOLTAGE_FACTOR * VDE_INVERTER_EFFICIENCY);
    expect(r12.floorVoltageV).toBeCloseTo(11.25, 6);
    expect(r12.dcInputAmps).toBeCloseTo(expected12, 6);
    expect(r24.floorVoltageV).toBeCloseTo(22.5, 6);
    expect(r24.dcInputAmps).toBeCloseTo(expected12 / 2, 6);
    expect(r48.floorVoltageV).toBeCloseTo(45, 6);
    expect(r48.dcInputAmps).toBeCloseTo(expected12 / 4, 6);
    expect(r12.peakDcInputAmps).toBeCloseTo(r12.dcInputAmps, 6);
  });

  it('liefert 0 für leere Lastliste oder 0-W-Verbraucher', () => {
    const empty = sizeInverter({ loads: [], systemVoltageV: 12 });
    expect(empty.continuousWatts).toBe(0);
    expect(empty.peakSurgeWatts).toBe(0);
    expect(empty.dcInputAmps).toBe(0);
    expect(empty.peakDcInputAmps).toBe(0);

    const zero = sizeInverter({ loads: [{ watts: 0, loadCategory: 'compressor' }], systemVoltageV: 24 });
    expect(zero.continuousWatts).toBe(0);
    expect(zero.peakSurgeWatts).toBe(0);
  });

  it('verwirft ungültige Systemspannung, Wirkungsgrad oder negative Leistungen', () => {
    expect(() => sizeInverter({ loads: [], systemVoltageV: 0 })).toThrow(RangeError);
    expect(() => sizeInverter({ loads: [], systemVoltageV: -12 })).toThrow(RangeError);
    expect(() => sizeInverter({ loads: [], systemVoltageV: 12, efficiency: 0 })).toThrow(RangeError);
    expect(() => sizeInverter({ loads: [], systemVoltageV: 12, efficiency: 1.2 })).toThrow(RangeError);
    expect(() => sizeInverter({ loads: [{ watts: -100 }], systemVoltageV: 12 })).toThrow(RangeError);
  });

  describe('evaluateAcConverterContinuousOverload', () => {
    const consumers = [
      { id: 'ac-1', type: 'consumer230v', data: { watts: 1200 } },
      { id: 'ac-2', type: 'consumer230v', data: { watts: 800 } },
      { id: 'dc-1', type: 'consumer', data: { watts: 500 } },
      { id: 'ac-invalid', type: 'consumer230v', data: { watts: -200 } },
    ];

    it('erkennt Dauerlast-Überlastung bei Überschreitung von continuousPower', () => {
      const result = evaluateAcConverterContinuousOverload(
        { data: { continuousPower: 1800, concurrentDevices: ['ac-1', 'ac-2'] } },
        consumers
      );
      expect(result).toEqual({
        isOverloaded: true,
        selectedWatts: 2000,
        continuousPower: 1800,
      });
    });

    it('meldet keine Überlastung bei exakt gleicher oder geringerer Dauerlast', () => {
      const exact = evaluateAcConverterContinuousOverload(
        { data: { continuousPower: 2000, concurrentDevices: ['ac-1', 'ac-2'] } },
        consumers
      );
      expect(exact).toEqual({
        isOverloaded: false,
        selectedWatts: 2000,
        continuousPower: 2000,
      });

      const below = evaluateAcConverterContinuousOverload(
        { data: { continuousPower: 2000, concurrentDevices: ['ac-1'] } },
        consumers
      );
      expect(below).toEqual({
        isOverloaded: false,
        selectedWatts: 1200,
        continuousPower: 2000,
      });
    });

    it('fällt bei fehlender continuousPower sauber auf watts zurück', () => {
      const overloaded = evaluateAcConverterContinuousOverload(
        { data: { watts: 1500, concurrentDevices: ['ac-1', 'ac-2'] } },
        consumers
      );
      expect(overloaded).toEqual({
        isOverloaded: true,
        selectedWatts: 2000,
        continuousPower: 1500,
      });

      // Explizite continuousPower hat Vorrang vor watts
      const preferred = evaluateAcConverterContinuousOverload(
        { data: { continuousPower: 2400, watts: 1000, concurrentDevices: ['ac-1', 'ac-2'] } },
        consumers
      );
      expect(preferred).toEqual({
        isOverloaded: false,
        selectedWatts: 2000,
        continuousPower: 2400,
      });
    });

    it('erfindet keinen Standardwert wenn continuousPower und watts fehlen oder nicht positiv sind', () => {
      expect(
        evaluateAcConverterContinuousOverload({ data: { concurrentDevices: ['ac-1'] } }, consumers)
      ).toEqual({
        isOverloaded: false,
        selectedWatts: 1200,
        continuousPower: null,
      });

      expect(
        evaluateAcConverterContinuousOverload(
          { data: { continuousPower: 0, watts: 1500, concurrentDevices: ['ac-1', 'ac-2'] } },
          consumers
        )
      ).toEqual({
        isOverloaded: false,
        selectedWatts: 2000,
        continuousPower: null,
      });

      expect(
        evaluateAcConverterContinuousOverload(
          { data: { continuousPower: -500, concurrentDevices: ['ac-1'] } },
          consumers
        )
      ).toEqual({
        isOverloaded: false,
        selectedWatts: 1200,
        continuousPower: null,
      });
    });

    it('ignoriert Nicht-230-V-Knoten, doppelte IDs und ungültige Verbraucherleistungen', () => {
      const result = evaluateAcConverterContinuousOverload(
        {
          data: {
            continuousPower: 1500,
            concurrentDevices: ['ac-1', 'ac-1', 'dc-1', 'ac-invalid', 'missing'],
          },
        },
        consumers
      );
      expect(result).toEqual({
        isOverloaded: false,
        selectedWatts: 1200,
        continuousPower: 1500,
      });
    });
  });
});
