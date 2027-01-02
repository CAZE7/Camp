import { describe, it, expect, vi } from 'vitest';
import * as batteryBank from './electricalGraph/batteryBank';
import {
  VDE_SIZES,
  VDE_CROSS_SECTIONS,
  VDE_AMPACITY_RAW,
  VDE_FUSE_MAP,
  VDE_CONDUIT_INNER_DIAMETERS,
  VDE_MAX_CONDUIT_FILL_PERCENT,
  VDE_CABLE_OUTER_DIAMETERS,
  cableOuterDiameter,
  VDE_INVERTER_EFFICIENCY,
  VDE_SOLAR_WINTER_REDUCTION,
  VDE_SOLAR_VMP_VOLTAGE,
  VDE_CHARGE_DERATING_FACTOR,
  VDE_BATTERY_DOD,
  calculateConduitFillPercent,
  recommendConduitType,
  getBaseBatteryVoltage,
  getSystemVoltage,
  DEFAULT_SYSTEM_VOLTAGE,
  LEAD_SYSTEM_VOLTAGE,
  dischargeFloorVoltage,
  VDE_DISCHARGE_VOLTAGE_FACTOR,
} from './vde-standards';
import { amps, meters, mm2, volts, watts } from './units';
import type { Node } from '@xyflow/react';

describe('VDE Standards - Zentrale Konstanten', () => {
  describe('Kabelquerschnitte', () => {
    it('sollten die Standard-Normreihe aus electrical.ts enthalten', () => {
      expect(VDE_SIZES).toEqual([
        1.5, 2.5, 4.0, 6.0, 10.0, 16.0, 25.0, 35.0, 50.0, 70.0, 95.0, 120.0, 150.0, 185.0,
      ]);
    });

    it('VDE_CROSS_SECTIONS ist ein Alias für VDE_SIZES', () => {
      expect(VDE_CROSS_SECTIONS).toBe(VDE_SIZES);
    });

    it('sollten aufsteigend sortiert sein', () => {
      for (let i = 1; i < VDE_SIZES.length; i++) {
        expect(VDE_SIZES[i]!).toBeGreaterThan(VDE_SIZES[i - 1]!);
      }
    });
  });

  describe('Strombelastbarkeit', () => {
    it('VDE_AMPACITY_RAW ist die deratete Belastbarkeitstabelle aus electrical.ts', () => {
      expect(VDE_AMPACITY_RAW[1.5]).toBe(16.5);
      expect(VDE_AMPACITY_RAW[70]).toBe(172);
    });

    it('größerer Querschnitt = höhere Strombelastbarkeit (monoton)', () => {
      for (let i = 1; i < VDE_SIZES.length; i++) {
        expect(VDE_AMPACITY_RAW[VDE_SIZES[i]!]!).toBeGreaterThan(VDE_AMPACITY_RAW[VDE_SIZES[i - 1]!]!);
      }
    });
  });

  describe('Sicherungstabelle', () => {
    it('VDE_FUSE_MAP ist die einzige Sicherungsgrenze (electrical.ts)', () => {
      // Mission 4: Die früheren Parallel-Tabellen (VDE_STANDARD_FUSES,
      // VDE_CONSERVATIVE_FUSES, VDE_CURRENT_CAPACITY) wurden entfernt —
      // selectFuseSize + FUSE_MAP sind die einzige Quelle der Wahrheit.
      // ELE-001: Werte sind aus Ampacity × Derate ABGELEITET.
      expect(VDE_FUSE_MAP[1.5]).toBe(10);
      expect(VDE_FUSE_MAP[70]).toBe(100);
    });

    it('die Kabelgrenze bleibt unter der derateten Strombelastbarkeit', () => {
      for (const section of VDE_SIZES) {
        expect(VDE_FUSE_MAP[section]!).toBeLessThanOrEqual(VDE_AMPACITY_RAW[section]!);
      }
    });
  });

  describe('Wechselrichter-Konstanten', () => {
    it('Effizienz sollte 0.85 (15% Verlust) sein', () => {
      expect(VDE_INVERTER_EFFICIENCY).toBe(0.85);
    });
  });

  describe('Solar- und Lade-Konstanten', () => {
    it('Winter-Reduktion sollte 0.35 sein', () => {
      expect(VDE_SOLAR_WINTER_REDUCTION).toBe(0.35);
    });

    it('Vmp-Spannung sollte 18V sein', () => {
      expect(VDE_SOLAR_VMP_VOLTAGE).toBe(18);
    });

    it('Ladezeit-Derating sollte 1.15 sein', () => {
      expect(VDE_CHARGE_DERATING_FACTOR).toBe(1.15);
    });
  });

  describe('Batterie DoD', () => {
    it('LiFePO4 darf zu 90% entladen werden', () => {
      expect(VDE_BATTERY_DOD.LiFePO4).toBe(0.9);
    });

    it('AGM darf nur zu 50% entladen werden', () => {
      expect(VDE_BATTERY_DOD.AGM).toBe(0.5);
    });

    it('Gel darf nur zu 50% entladen werden', () => {
      expect(VDE_BATTERY_DOD.Gel).toBe(0.5);
    });

    it('Blei darf nur zu 30% entladen werden', () => {
      expect(VDE_BATTERY_DOD.Blei).toBe(0.3);
    });
  });

  describe('Leerrohr-Konstanten', () => {
    it('Maximaler Füllgrad ist 40% (AUDIT NORM-001: 60% war unbelegt)', () => {
      expect(VDE_MAX_CONDUIT_FILL_PERCENT).toBe(40);
    });

    it('EN 20 hat 16.9mm Innendurchmesser', () => {
      expect(VDE_CONDUIT_INNER_DIAMETERS['EN 20']).toBe(16.9);
    });

    it('Alle Leerrohre sind aufsteigend sortiert', () => {
      const diameters = Object.values(VDE_CONDUIT_INNER_DIAMETERS);
      for (let i = 1; i < diameters.length; i++) {
        expect(diameters[i]!).toBeGreaterThan(diameters[i - 1]!);
      }
    });

    it('Kabelaußendurchmesser ist für jeden Normquerschnitt definiert', () => {
      for (const size of VDE_SIZES) {
        expect(VDE_CABLE_OUTER_DIAMETERS[size]).toBeDefined();
      }
    });
  });
});

describe('VDE Berechnungsfunktionen', () => {
  describe('calculateConduitFillPercent', () => {
    it('gibt 0% zurück für ein leeres Leerrohr', () => {
      expect(calculateConduitFillPercent('EN 20', [])).toBe(0);
    });

    it('liefert bei unbekanntem Leerrohr-Typ keine erfundene Prozentzahl', () => {
      // Unbekannter Leerrohr-Typ: bewusst ein ungültiger Schlüssel, deshalb
      // die Typzusicherung — der Querschnitt selbst bleibt typsicher.
      const unknownType = 'XXX' as keyof typeof VDE_CONDUIT_INNER_DIAMETERS;
      expect(calculateConduitFillPercent(unknownType, [mm2(2.5)])).toBeNull();
    });

    it('liefert bei nicht tabelliertem Kabelquerschnitt keine erfundene Prozentzahl', () => {
      expect(cableOuterDiameter(mm2(121))).toBeNull();
      expect(calculateConduitFillPercent('EN 20', [mm2(121)])).toBeNull();
      expect(recommendConduitType([mm2(121)])).toBeNull();
    });

    it('berechnet einen niedrigen Füllgrad für ein einzelnes dünnes Kabel', () => {
      const fill = calculateConduitFillPercent('EN 20', [mm2(2.5)]);
      // EN 20: Innen-Ø 16.9mm → Fläche 224.16 mm²
      // 2.5mm²: Außen-Ø 3.0mm → Fläche 7.07 mm²
      // Fill = 7.07 / 224.16 = 3.15%
      expect(fill).toBeCloseTo(3.15, 1);
    });

    it('zeigt Überfüllung bei zu vielen Kabeln', () => {
      const fill = calculateConduitFillPercent('EN 20', Array(10).fill(mm2(25)));
      expect(fill).toBeGreaterThan(VDE_MAX_CONDUIT_FILL_PERCENT);
    });
  });

  describe('recommendConduitType', () => {
    it('gibt EN 20 für ein einzelnes dünnes Kabel zurück', () => {
      expect(recommendConduitType([mm2(2.5)])).toBe('EN 20');
    });

    it('gibt ein größeres Rohr für mehr Kabel', () => {
      const rec = recommendConduitType(Array(5).fill(mm2(10)));
      expect(rec).not.toBe('EN 20');
      expect(rec).toBeTruthy();
    });

    it('gibt null zurück wenn kein Rohr groß genug ist', () => {
      const rec = recommendConduitType(Array(50).fill(mm2(50)));
      expect(rec).toBeNull();
    });
  });
});

describe('VDE-Standards mit typsicheren Einheiten (K1b)', () => {
  describe('getSystemVoltage', () => {
    const battery = (id: string = 'b1', data: Record<string, unknown> = {}): Node => ({
      id,
      type: 'battery',
      position: { x: 0, y: 0 },
      data,
    });

    it('liefert die Default-Spannung ohne Batterie', () => {
      expect(getSystemVoltage([])).toBe(DEFAULT_SYSTEM_VOLTAGE);
      expect(getSystemVoltage([])).toBe(12.8);
    });

    it('liefert 12.0 V für Blei-Chemien', () => {
      expect(getSystemVoltage([battery('b1', { chemistry: 'AGM' })])).toBe(LEAD_SYSTEM_VOLTAGE);
      expect(getSystemVoltage([battery('b1', { chemistry: 'gel' })])).toBe(12.0);
    });

    it('übernimmt eine explizite nominalVoltage', () => {
      expect(getSystemVoltage([battery('b1', { nominalVoltage: 24 })])).toBe(24);
      expect(getSystemVoltage([battery('b1', { nominalVoltage: '24' })])).toBe(24);
    });

    it('ignoriert unbrauchbare nominalVoltage-Werte aus dem Speicher', () => {
      // Vorher wurde -12 bzw. NaN unverändert weitergereicht und hätte den
      // Spannungsfall in allen Folgerechnungen verfälscht.
      expect(getSystemVoltage([battery('b1', { nominalVoltage: -12 })])).toBe(DEFAULT_SYSTEM_VOLTAGE);
      expect(getSystemVoltage([battery('b1', { nominalVoltage: 'zwölf' })])).toBe(DEFAULT_SYSTEM_VOLTAGE);
      expect(getSystemVoltage([battery('b1', { nominalVoltage: 0 })])).toBe(DEFAULT_SYSTEM_VOLTAGE);
      expect(getSystemVoltage([battery('b1', { nominalVoltage: null })])).toBe(DEFAULT_SYSTEM_VOLTAGE);
    });

    it('bevorzugt ohne preferredBatteryId die Aufbaubatterie vor der Starterbatterie', () => {
      // Bug 11: Die 24-V-Starterbatterie steht in der Node-Reihenfolge vor der
      // 12-V-Aufbaubatterie — ohne Fix würde ALLES mit 24 V gerechnet.
      const starter = battery('s1', { label: 'Starterbatterie', nominalVoltage: 24 });
      const house = battery('h1', { label: 'Aufbaubatterie', nominalVoltage: 12 });
      expect(getSystemVoltage([starter, house])).toBe(12);
      expect(getSystemVoltage([house, starter])).toBe(12);
    });

    it('preferredBatteryId schlägt die Label-Priorität', () => {
      const starter = battery('s1', { label: 'Starterbatterie', nominalVoltage: 24 });
      const house = battery('h1', { label: 'Aufbaubatterie', nominalVoltage: 12 });
      expect(getSystemVoltage([house, starter], 's1')).toBe(24);
    });

    it('erbt NIE die Spannung einer nachrangigen Batterie, wenn die Vorrangbatterie keine hat', () => {
      // Regression: Vorher lief die nominalVoltage-Suche über ALLE Batterien.
      // Eine 24-V-Starterbatterie lieferte dann die Auslegung für eine
      // 12,8-V-LiFePO4-Aufbaubatterie — alle DC-Ströme wurden halbiert.
      const starter = battery('s1', { label: 'Starterbatterie', nominalVoltage: 24 });
      const house = battery('h1', { label: 'Aufbaubatterie', chemistry: 'LiFePO4' });
      expect(getSystemVoltage([starter, house])).toBe(DEFAULT_SYSTEM_VOLTAGE);
      expect(getSystemVoltage([house, starter])).toBe(DEFAULT_SYSTEM_VOLTAGE);
    });

    it('nutzt die Chemie der Vorrangbatterie, wenn deren nominalVoltage fehlt', () => {
      const starter = battery('s1', { label: 'Starterbatterie', nominalVoltage: 24 });
      const house = battery('h1', { label: 'Aufbaubatterie', chemistry: 'AGM' });
      expect(getSystemVoltage([starter, house])).toBe(LEAD_SYSTEM_VOLTAGE);
      const lower = battery('h2', { label: 'Aufbaubatterie', chemistry: 'agm' });
      expect(getSystemVoltage([starter, lower])).toBe(LEAD_SYSTEM_VOLTAGE);
      const lead = battery('h3', { label: 'Aufbaubatterie', chemistry: 'Blei' });
      expect(getSystemVoltage([starter, lead])).toBe(LEAD_SYSTEM_VOLTAGE);
    });

    it('liefert die abgeleitete Bankspannung für erklärte series- und series-parallel-Bänke', () => {
      const s1 = battery('s1', { nominalVoltage: 12, bankId: '24V', bankTopology: 'series' });
      const s2 = battery('s2', { nominalVoltage: 12, bankId: '24V', bankTopology: 'series' });
      expect(getSystemVoltage([s1, s2])).toBe(24);

      const sp = ['b1', 'b2', 'b3', 'b4'].map((id) =>
        battery(id, {
          nominalVoltage: 12,
          bankId: '2S2P',
          bankTopology: 'series-parallel',
          bankSeries: 2,
          bankParallel: 2,
        })
      );
      expect(getSystemVoltage(sp)).toBe(24);

      const s48 = ['c1', 'c2', 'c3', 'c4'].map((id) =>
        battery(id, { nominalVoltage: 12, bankId: '48V', bankTopology: 'series' })
      );
      expect(getSystemVoltage(s48)).toBe(48);

      // Ohne explizite nominalVoltage wird die Basisspannung (12,8 V) nicht doppelt multipliziert
      const lfp1 = battery('l1', { chemistry: 'LiFePO4', bankId: 'LFP24', bankTopology: 'series' });
      const lfp2 = battery('l2', { chemistry: 'LiFePO4', bankId: 'LFP24', bankTopology: 'series' });
      expect(getSystemVoltage([lfp1, lfp2])).toBeCloseTo(25.6, 6);
    });

    it('ruft deriveBatteryBanks nicht auf, wenn keine series/series-parallel-Bank deklariert ist', () => {
      const spy = vi.spyOn(batteryBank, 'deriveBatteryBanks');
      expect(getSystemVoltage([battery('b1', { nominalVoltage: 12 })])).toBe(12);
      expect(
        getSystemVoltage([
          battery('p1', { nominalVoltage: 12, bankId: 'P', bankTopology: 'parallel' }),
          battery('p2', { nominalVoltage: 12, bankId: 'P', bankTopology: 'parallel' }),
        ])
      ).toBe(12);
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    });

    it('bevorzugt preferredBatteryId bei Powerstations und erkennt Blei/AGM-Powerstations', () => {
      const ps1: Node = {
        id: 'ps1',
        type: 'powerstation',
        position: { x: 0, y: 0 },
        data: { label: 'PS 1', nominalVoltage: 12.8 },
      };
      const ps2: Node = {
        id: 'ps2',
        type: 'powerstation',
        position: { x: 100, y: 0 },
        data: { label: 'PS 2', nominalVoltage: 25.6 },
      };
      expect(getBaseBatteryVoltage([ps1, ps2], 'ps2')).toBe(25.6);

      const psAgm: Node = {
        id: 'ps-agm',
        type: 'powerstation',
        position: { x: 0, y: 0 },
        data: { label: 'PS AGM', chemistry: 'AGM' },
      };
      expect(getBaseBatteryVoltage([psAgm])).toBe(LEAD_SYSTEM_VOLTAGE);
    });
  });

  describe('dischargeFloorVoltage', () => {
    it('ELE-005: dischargeFloorVoltage — 12,8 V → 12,0 V, 12 V → 11,25 V, 24 V → 22,5 V', () => {
      expect(dischargeFloorVoltage(volts(12.8))).toBeCloseTo(12.0, 10);
      expect(dischargeFloorVoltage(volts(12))).toBeCloseTo(11.25, 10);
      expect(dischargeFloorVoltage(volts(24))).toBeCloseTo(22.5, 10);
      expect(VDE_DISCHARGE_VOLTAGE_FACTOR).toBe(0.9375);
    });
  });

  describe('typisierte Berechnungen', () => {
    it('calculateConduitFillPercent arbeitet mit mm²-Größen', () => {
      expect(calculateConduitFillPercent('EN 20', [mm2(2.5)])).toBeCloseTo(3.15, 1);
      expect(calculateConduitFillPercent('EN 20', [])).toBe(0);
    });
  });

  it('watts/amps-Konstruktoren sind in Tests dieselbe Quelle wie im Code', () => {
    expect(watts(60)).toBe(60);
    expect(amps(5)).toBe(5);
  });

  it('meters/mm2-Konstruktoren lehnen unbrauchbare Werte ab', () => {
    expect(() => mm2(0)).toThrow(RangeError);
    expect(() => meters(-1)).toThrow(RangeError);
  });
});
