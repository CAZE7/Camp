import { describe, expect, it } from 'vitest';

import {
  effectiveSurgeMultiplier,
  evaluateAcConverterContinuousOverload,
  evaluateAcConverterOverload,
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

  describe('evaluateAcConverterOverload', () => {
    const surgeConsumers = [
      { id: 'fridge', type: 'consumer230v', data: { watts: 350, loadCategory: 'compressor' } },
      { id: 'cooker', type: 'consumer230v', data: { watts: 500 } },
      { id: 'saw', type: 'consumer230v', data: { watts: 400, loadCategory: 'motor', surgeMultiplier: 6 } },
      { id: 'heater', type: 'consumer230v', data: { watts: 1500, loadCategory: 'resistive' } },
      { id: 'dc-1', type: 'consumer', data: { watts: 600, loadCategory: 'compressor' } },
    ];

    it('erkennt reine Anlaufspitzen-Überlastung (850 W Dauerlast / 2250 W Anlaufspitze an 1600 W / 2000 W)', () => {
      const result = evaluateAcConverterOverload(
        {
          data: {
            continuousPower: 1600,
            surgePower: 2000,
            concurrentDevices: ['fridge', 'cooker'],
          },
        },
        surgeConsumers
      );

      expect(result).toEqual({
        isOverloaded: false,
        selectedWatts: 850,
        continuousPower: 1600,
        isSurgeOverloaded: true,
        peakSurgeWatts: 2250,
        surgePower: 2000,
      });
    });

    it('berücksichtigt benutzerdefinierte surgeMultiplier-Werte und meldet keine Überlastung bei exaktem Grenzwert', () => {
      // 400 W * 6 + 500 W = 2900 W Anlaufspitze, 900 W Dauerlast
      const exact = evaluateAcConverterOverload(
        {
          data: {
            continuousPower: 1200,
            surgePower: 2900,
            concurrentDevices: ['saw', 'cooker'],
          },
        },
        surgeConsumers
      );

      expect(exact).toEqual({
        isOverloaded: false,
        selectedWatts: 900,
        continuousPower: 1200,
        isSurgeOverloaded: false,
        peakSurgeWatts: 2900,
        surgePower: 2900,
      });

      const exceeded = evaluateAcConverterOverload(
        {
          data: {
            continuousPower: 1200,
            surgePower: 2800,
            concurrentDevices: ['saw', 'cooker'],
          },
        },
        surgeConsumers
      );

      expect(exceeded.isOverloaded).toBe(false);
      expect(exceeded.isSurgeOverloaded).toBe(true);
      expect(exceeded.peakSurgeWatts).toBe(2900);
    });

    it('meldet kombinierte Dauerlast- und Anlaufspitzen-Überlastung gleichzeitig', () => {
      // 350 W (5x) + 1500 W (1x) = 1850 W Dauerlast, 3250 W Anlaufspitze
      const result = evaluateAcConverterOverload(
        {
          data: {
            continuousPower: 1600,
            surgePower: 2000,
            concurrentDevices: ['fridge', 'heater'],
          },
        },
        surgeConsumers
      );

      expect(result).toEqual({
        isOverloaded: true,
        selectedWatts: 1850,
        continuousPower: 1600,
        isSurgeOverloaded: true,
        peakSurgeWatts: 3250,
        surgePower: 2000,
      });
    });

    it('erfindet keine Spitzenleistung wenn surgePower fehlt, 0, negativ oder nicht endlich ist (Regel M)', () => {
      const missing = evaluateAcConverterOverload(
        { data: { continuousPower: 1600, concurrentDevices: ['fridge', 'cooker'] } },
        surgeConsumers
      );
      expect(missing).toEqual({
        isOverloaded: false,
        selectedWatts: 850,
        continuousPower: 1600,
        isSurgeOverloaded: false,
        peakSurgeWatts: 2250,
        surgePower: null,
      });

      for (const invalidSurge of [0, -2000, Number.NaN, Number.POSITIVE_INFINITY, '']) {
        const res = evaluateAcConverterOverload(
          {
            data: {
              continuousPower: 1600,
              surgePower: invalidSurge,
              concurrentDevices: ['fridge', 'cooker'],
            },
          },
          surgeConsumers
        );
        expect(res.surgePower).toBeNull();
        expect(res.isSurgeOverloaded).toBe(false);
        expect(res.peakSurgeWatts).toBe(2250);
      }
    });

    it('ignoriert Nicht-230-V-Verbraucher und nutzt watts-Fallback für Dauerleistung', () => {
      const result = evaluateAcConverterOverload(
        {
          data: {
            watts: 1000,
            surgePower: 2000,
            concurrentDevices: ['fridge', 'cooker', 'dc-1'],
          },
        },
        surgeConsumers
      );

      expect(result).toEqual({
        isOverloaded: false,
        selectedWatts: 850,
        continuousPower: 1000,
        isSurgeOverloaded: true,
        peakSurgeWatts: 2250,
        surgePower: 2000,
      });
    });
  });
});
