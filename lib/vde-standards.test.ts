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
  getSystemVoltage,
  calculateEdgeCurrent,
  DEFAULT_SYSTEM_VOLTAGE,
  LEAD_SYSTEM_VOLTAGE,
  dischargeFloorVoltage,
  VDE_DISCHARGE_VOLTAGE_FACTOR,
} from './vde-standards';
import { amps, meters, mm2, volts, watts } from './units';
import type { Node, Edge } from '@xyflow/react';

describe('VDE Standards - Zentrale Konstanten', () => {
  describe('Kabelquerschnitte', () => {
    it('sollten die Standard-Normreihe aus electrical.ts enthalten', () => {
      expect(VDE_SIZES).toEqual([1.5, 2.5, 4.0, 6.0, 10.0, 16.0, 25.0, 35.0, 50.0, 70.0]);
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
  });

  describe('calculateEdgeCurrent', () => {
    const node = (type: string, data: Record<string, unknown>): Node => ({
      id: `${type}-1`,
      type,
      position: { x: 0, y: 0 },
      data,
    });

    it('rechnet Verbraucherleistung mit der Entladeschlussspannung in Strom um (ELE-005)', () => {
      const consumer = node('consumer', { watts: 60 });
      // 12 V nominal × 0,9375 = 11,25 V floor → 60 / 11,25 = 5,33 A
      // (nicht 5 A @ nominal — der Strom am leeren Akku ist der höchste).
      expect(calculateEdgeCurrent(undefined, consumer, [consumer], volts(12))).toBeCloseTo(60 / 11.25, 10);
    });

    it('fällt bei unlesbarem totalAmps auf die physikalische Herleitung zurück (statt 0 A)', () => {
      // Alter Bug: totalAmps vorhanden, aber unparsebar (Altbestand/Import) →
      // 0 A, was Spannungsfall- und Sicherungsprüfung stillschweigend
      // entschärfte. Heute: nur vertrauenswürdige Zahlen werden übernommen.
      const brokenSource = node('battery', { totalAmps: 'unsicher' });
      const consumer = node('consumer', { watts: 60 });
      expect(calculateEdgeCurrent(brokenSource, consumer, [brokenSource, consumer], volts(12))).toBeCloseTo(
        60 / 11.25,
        10
      ); // ELE-005: 11,25 V floor bei 12 V nominal
      // Ein lesbarer Wert gewinnt dagegen weiterhin:
      const explicit = node('battery', { totalAmps: 7.5 });
      expect(calculateEdgeCurrent(explicit, consumer, [explicit, consumer], volts(12))).toBe(7.5);
    });

    it('behandelt negative oder unlesbare Leistungsangaben als 0 W', () => {
      const broken = node('consumer', { watts: -60 });
      expect(calculateEdgeCurrent(undefined, broken, [broken], volts(12))).toBe(0);

      const text = node('consumer', { watts: 'viel' });
      expect(calculateEdgeCurrent(undefined, text, [text], volts(12))).toBe(0);
    });

    it('rechnet den Wechselrichter-Eingangsstrom bit-identisch zur Division', () => {
      const inverter = node('inverter', { watts: 1000 });
      // ELE-005: 12,8 V nominal → 12,0 V Entladeschlussspannung.
      const expected = 1000 / 12.0 / VDE_INVERTER_EFFICIENCY;
      expect(calculateEdgeCurrent(inverter, undefined, [inverter], volts(12.8))).toBe(expected);
    });

    it('nutzt die Solar-Vmp-Spannung für Panel-Zuleitungen', () => {
      const panel = node('solar', { watts: 180 });
      expect(calculateEdgeCurrent(panel, undefined, [panel], volts(12.8))).toBeCloseTo(10, 10);
      expect(VDE_SOLAR_VMP_VOLTAGE).toBe(18);
    });

    it('liefert nie einen negativen Strom', () => {
      const consumers = [
        node('consumer', { watts: -100 }),
        node('inverter', { watts: -500 }),
        node('charger', { amps: -30 }),
      ];
      expect(calculateEdgeCurrent(undefined, undefined, consumers, volts(12))).toBeGreaterThanOrEqual(0);
    });

    it('nutzt im Fallback-Pfad continuousPower des Wechselrichters (Bug 9)', () => {
      // Batterie-Hauptleitung → Fallback-Pfad (Priorität 6). Der Wechsel-
      // richter trägt dort seine Dauerleistung (continuousPower), nicht nur
      // die veraltete watts-Angabe — sonst wird die Leitung zu dünn.
      const house = node('battery', {});
      const busbar = node('busbar', {});
      const inv = node('inverter', { watts: 100, continuousPower: 1000 });
      const nodes = [house, busbar, inv];
      const I = calculateEdgeCurrent(house, busbar, nodes, volts(12.8));
      expect(I).toBeCloseTo(1000 / 12.0 / VDE_INVERTER_EFFICIENCY, 10); // ELE-005: floor 12,0 V
    });

    it('nutzt im Fallback-Pfad die 230-V-Last des Wechselrichters (acConsumerLoad)', () => {
      const house = node('battery', {});
      const busbar = node('busbar', {});
      const inv = node('inverter', { watts: 100 });
      const consumer230 = node('consumer230v', { watts: 2300 });
      const nodes = [house, busbar, inv, consumer230];
      const I = calculateEdgeCurrent(house, busbar, nodes, volts(12.8));
      // max(100 W, 2300 W) / 12,0 V (floor, ELE-005) / 0,85
      expect(I).toBeCloseTo(2300 / 12.0 / VDE_INVERTER_EFFICIENCY, 10);
    });

    it('ELE-005: zählt mit Kantenliste nur die 230-V-Last der Insel des Wechselrichters', () => {
      // Vorher: globale Summe ALLER consumer230v — ein 500-W-WR neben einem
      // fremden/unverbundenen 1500-W-Verbraucher wurde auf 137,9 A statt 46 A
      // dimensioniert (falsch in beide Richtungen: über- UND dimensioniert,
      // je nachdem wo die Verbraucher wirklich hängen).
      const withId = (id: string, type: string, data: Record<string, unknown>): Node => ({
        id,
        type,
        position: { x: 0, y: 0 },
        data,
      });
      const inv1 = withId('inv1', 'inverter', { watts: 500 });
      const inv2 = withId('inv2', 'inverter', { watts: 300 });
      const socket1 = withId('s1', 'consumer230v', { watts: 300 });
      const bigLoad = withId('s2', 'consumer230v', { watts: 1500 });
      const nodes = [inv1, inv2, socket1, bigLoad];
      const acEdge = (id: string, s: string, t: string): Edge => ({
        id,
        source: s,
        target: t,
        data: { edgeDomain: 'AC_230V' },
      });
      const edges = [acEdge('e1', 'inv1', 's1'), acEdge('e2', 'inv2', 's2')];

      // inv1 führt max(500 W Dauerleistung, 300 W Insel) = 500 W.
      expect(calculateEdgeCurrent(inv1, undefined, nodes, volts(12.8), edges)).toBeCloseTo(
        500 / 12.0 / VDE_INVERTER_EFFICIENCY,
        10
      );
      // inv2 führt max(300 W, 1500 W Insel) = 1500 W.
      expect(calculateEdgeCurrent(inv2, undefined, nodes, volts(12.8), edges)).toBeCloseTo(
        1500 / 12.0 / VDE_INVERTER_EFFICIENCY,
        10
      );
      // Batterie-Hauptleitung (Fallback) summiert die Insel-Lasten beider WR:
      // 500/12/0,85 + 1500/12/0,85 ≈ 196 A.
      const battery = withId('b1', 'battery', {});
      const busbar = withId('bus1', 'busbar', {});
      const allNodes = [battery, busbar, ...nodes];
      const dcEdge = (id: string, s: string, t: string): Edge => ({
        id,
        source: s,
        target: t,
        data: { edgeDomain: 'DC_12V' },
      });
      const allEdges = [dcEdge('e3', 'b1', 'bus1'), ...edges];
      expect(calculateEdgeCurrent(battery, busbar, allNodes, volts(12.8), allEdges)).toBeCloseTo(
        (500 / 12.0 + 1500 / 12.0) / VDE_INVERTER_EFFICIENCY,
        5
      );

      // Legacy-Pfad ohne Kantenliste: globale Summe ALLER 230-V-Verbraucher
      // (300 + 1500 = 1800 W) — konservativer Over-Schätzer (nie zu niedrig),
      // dokumentiertes Übergangsverhalten für Anzeigepfade ohne Kanten.
      expect(calculateEdgeCurrent(inv1, undefined, nodes, volts(12.8), undefined)).toBeCloseTo(
        1800 / 12.0 / VDE_INVERTER_EFFICIENCY,
        10
      );
    });

    it('berücksichtigt konfigurierten Wechselrichter-Wirkungsgrad (Prozent & Legacy-Bruch) im Direkt- und Fallback-Pfad', () => {
      const inv92 = node('inverter', { continuousPower: 1000, efficiency: 92 });
      const invFrac = node('inverter', { continuousPower: 1000, efficiency: 0.92 });
      const bat = node('battery', {});
      const bus = node('busbar', {});
      const nodes = [bat, bus, inv92];

      expect(calculateEdgeCurrent(bus, inv92, nodes, volts(12.8))).toBeCloseTo(1000 / 12.0 / 0.92, 10);
      expect(calculateEdgeCurrent(bus, invFrac, [bat, bus, invFrac], volts(12.8))).toBeCloseTo(
        1000 / 12.0 / 0.92,
        10
      );
      // Fallback-Aggregat auf Batterie-Hauptleitung nutzt denselben Wirkungsgrad
      expect(calculateEdgeCurrent(bat, bus, nodes, volts(12.8))).toBeCloseTo(1000 / 12.0 / 0.92, 10);
    });

    it('ELE-005: dischargeFloorVoltage — 12,8 V → 12,0 V, 12 V → 11,25 V, 24 V → 22,5 V', () => {
      expect(dischargeFloorVoltage(volts(12.8))).toBeCloseTo(12.0, 10);
      expect(dischargeFloorVoltage(volts(12))).toBeCloseTo(11.25, 10);
      expect(dischargeFloorVoltage(volts(24))).toBeCloseTo(22.5, 10);
      expect(VDE_DISCHARGE_VOLTAGE_FACTOR).toBe(0.9375);
    });

    it('berechnet Kantenstrom trotz fehlender Validierung (verpolte Batterie) ohne abzustürzen', () => {
      // Eine verpolte Batterie wird vom UI blockiert (A3), aber die
      // mathematische Berechnungsebene verhält sich deterministisch
      // (fällt auf Systemlast zurück, da keine expliziten Regeln greifen).
      const b1 = node('battery', {});
      const b2 = node('battery', {});
      const I = calculateEdgeCurrent(b1, b2, [b1, b2], volts(12));
      expect(I).toBeGreaterThanOrEqual(0);
    });

    it('berechnet Solar-Strom auch bei direktem Anschluss an Batterie (Solar direkt→Batterie)', () => {
      // Eine direkte Verbindung wird vom UI blockiert (A4), die
      // Mathematik liefert aber weiterhin Imp / Vmp.
      const solar = node('solar', { watts: 100 });
      const battery = node('battery', {});
      const I = calculateEdgeCurrent(solar, battery, [solar, battery], volts(12));
      expect(I).toBeCloseTo(100 / 18, 5); // 18V Vmp
    });

    it('akzeptiert Mischspannungsplan ohne Absturz, nutzt übergebene Spannung', () => {
      // UI blockiert (ELE-008), Mathematik rechnet mit 12V (Fallback/übergeben)
      const consumer = node('consumer', { watts: 60 });
      const I = calculateEdgeCurrent(undefined, consumer, [consumer], volts(12));
      expect(I).toBeCloseTo(60 / 11.25, 5); // floor 11.25
    });

    it('berücksichtigt Wirkungsgrad und Step-Up-Verhältnis auf der Starterseite eines dcdcCharger', () => {
      const starter = {
        id: 'starter-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { role: 'starter', chemistry: 'AGM', nominalVoltage: 12 },
      };
      const booster = {
        id: 'booster-1',
        type: 'dcdcCharger',
        position: { x: 100, y: 0 },
        data: { amps: 30, efficiency: 87 },
      };
      const house = {
        id: 'house-1',
        type: 'battery',
        position: { x: 200, y: 0 },
        data: { role: 'house', chemistry: 'LiFePO4', nominalVoltage: 24 },
      };
      const nodes = [starter, booster, house];
      const edges = [
        { id: 'e-in', source: 'starter-1', target: 'booster-1', data: { edgeDomain: 'DC_12V' } },
        { id: 'e-out', source: 'booster-1', target: 'house-1', data: { edgeDomain: 'DC_12V' } },
      ];

      // Starterseite (Eingang): (30 * (24 / 12)) / 0.87 ≈ 68.97 A
      expect(calculateEdgeCurrent(starter, booster, nodes, volts(24), edges)).toBeCloseTo(60 / 0.87, 3);
      // Aufbauseite (Ausgang): 30 A
      expect(calculateEdgeCurrent(booster, house, nodes, volts(24), edges)).toBeCloseTo(30, 5);
    });

    it('dimensioniert direkte Batterieleitung eines Kombi-WR auf max(Wechselrichter-Strom, chargerAmps)', () => {
      const bat = node('battery', { capacity: 100, nominalVoltage: 12.8 });
      // 500 W / (12.0 V * 0.85) ≈ 49.02 A < 70 A Ladestrom → 70 A gewinnt
      const combi = node('inverter', { continuousPower: 500, watts: 500, chargerAmps: 70 });
      const directCurrent = calculateEdgeCurrent(bat, combi, [bat, combi], volts(12.8));
      expect(directCurrent).toBeCloseTo(70, 5);
    });

    it('zählt chargerAmps eines Kombi-WR in totalChargerAmps im System-Fallback (max(Last, Ladung))', () => {
      const bat = node('battery', { capacity: 100, nominalVoltage: 12.8 });
      const busbar = node('busbar', {});
      // 300 W / (12.0 * 0.85) ≈ 29.41 A Last, aber 70 A Kombi-Lader → 70 A im Fallback
      const combi = node('inverter', { continuousPower: 300, watts: 300, chargerAmps: 70 });
      const backboneCurrent = calculateEdgeCurrent(bat, busbar, [bat, busbar, combi], volts(12.8));
      expect(backboneCurrent).toBeCloseTo(70, 5);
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
