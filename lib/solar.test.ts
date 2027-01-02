import { describe, it, expect } from 'vitest';
import {
  SOLAR_CABLE_ISC_FACTOR,
  SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET,
  SOLAR_DESIGN_MIN_TEMPERATURE_C,
  SOLAR_FUSE_ISC_FACTOR,
  SOLAR_ISC_IMPFALLBACK_FACTOR,
  SOLAR_POWER_MISMATCH_TOLERANCE_RATIO,
  SOLAR_STC_TEMPERATURE_C,
  SOLAR_VOC_TEMP_COEFF_PER_KELVIN,
  buildSolarElectricPatch,
  hasImplausibleSolarIsc,
  hasSolarPowerMismatch,
  resolveSolarEdgeFuseContext,
  solarArrayTopologyOf,
  solarColdVocOf,
  solarDropBasisVoltageOf,
  solarEdgeDesignCurrentOf,
  solarEdgeFuseFloorOf,
  solarTempCoefficientPerKelvin,
  solarDesignCurrentOf,
  solarFuseFloorOf,
  solarImpOf,
  solarIscOf,
  solarOperatingImpOf,
  solarPowerMismatchOf,
  solarStringsOf,
  solarVmpOf,
  solarWattsOf,
  stringColdVocOf,
} from './solar';
import type { Node, Edge } from './domain/graph';

const panel = (id: string, data: Record<string, unknown>): Node => ({
  id,
  type: 'solar',
  position: { x: 0, y: 0 },
  data,
});

const edge = (source: string, target: string): Edge => ({
  id: `${source}-${target}`,
  source,
  target,
});

describe('ELE-007 — Solar-Auslegungsmodell (lib/solar.ts)', () => {
  it('Imp-Näherung respektiert panel.vmp / amps und fällt ohne Angaben auf 18 V zurück', () => {
    // Ohne vmp/voltage/amps bleibt der 18-V-Fallback erhalten (200 W / 18 V = 11,11 A).
    expect(solarImpOf(panel('p', { watts: 200 }))).toBeCloseTo(200 / 18, 10);
    // 400-W-Panel mit 36 V Vmp → 11,11 A Imp, Isc-Fallback 1,25 × Imp = 13,89 A (nicht 27,78 A).
    const panel36V = panel('p36', { watts: 400, vmp: 36 });
    expect(solarImpOf(panel36V)).toBeCloseTo(400 / 36, 10);
    expect(solarIscOf(panel36V)).toBeCloseTo((400 / 36) * SOLAR_ISC_IMPFALLBACK_FACTOR, 10);
    // Explizite Datenblatt-Ampere gewinnen vor watts / vmp.
    expect(solarImpOf(panel('pAmps', { watts: 400, vmp: 36, amps: 10.5 }))).toBeCloseTo(10.5, 10);
  });

  it('Isc: Datenblattwert gewinnt; ohne wird konservativ 1,25 × Imp geschätzt', () => {
    expect(solarIscOf(panel('p', { watts: 200, isc: 11.44 }))).toBeCloseTo(11.44, 10);
    // Schätzung deckt die typische Datenblatt-Spanne 1,03–1,25 × Imp ab.
    expect(solarIscOf(panel('p', { watts: 200 }))).toBeCloseTo((200 / 18) * SOLAR_ISC_IMPFALLBACK_FACTOR, 10);
    expect(SOLAR_ISC_IMPFALLBACK_FACTOR).toBe(1.25);
    // Ungültige Eingaben (Text, negativ) fallen auf die Schätzung zurück.
    expect(solarIscOf(panel('p', { watts: 200, isc: 'viel' }))).toBeCloseTo((200 / 18) * 1.25, 10);
    expect(solarIscOf(panel('p', { watts: 200, isc: -5 }))).toBeCloseTo((200 / 18) * 1.25, 10);
  });

  it('Isc-Plausibilitätsgrenze: gespeichertes Isc < Imp fällt auf 1,25 × Imp zurück', () => {
    // Altplan nach Handoff-Upgrade: 400 W / 21,1 A Imp mit veraltetem 115-W-Isc (6,61 A).
    const stale = panel('p-stale', { watts: 400, vmp: 19.0, amps: 21.1, isc: 6.61 });
    expect(hasImplausibleSolarIsc(stale)).toBe(true);
    expect(solarIscOf(stale)).toBeCloseTo(21.1 * SOLAR_ISC_IMPFALLBACK_FACTOR, 10);
    expect(solarDesignCurrentOf(stale)).toBeCloseTo(21.1 * 1.25 * SOLAR_CABLE_ISC_FACTOR, 10);
    expect(solarFuseFloorOf(stale)).toBeCloseTo(21.1 * 1.25 * SOLAR_FUSE_ISC_FACTOR, 10);

    // Grenzfall Isc === Imp ist physikalisch zulässig und wird nicht als unplausibel gemeldet.
    const exactBoundary = panel('p-boundary', { watts: 200, amps: 10, isc: 10 });
    expect(hasImplausibleSolarIsc(exactBoundary)).toBe(false);
    expect(solarIscOf(exactBoundary)).toBeCloseTo(10, 10);

    // Plausibler Datenblattwert (Isc > Imp) und fehlender Isc lösen keinen Befund aus.
    expect(hasImplausibleSolarIsc(panel('p-ok', { watts: 115, vmp: 19.0, amps: 6.04, isc: 6.61 }))).toBe(
      false
    );
    expect(hasImplausibleSolarIsc(panel('p-none', { watts: 400, amps: 21.1 }))).toBe(false);
  });

  it('Thermischer Designstrom ≥ 1,25 × Isc (IEC-62548-Kontext Stringkabel)', () => {
    // Mit Datenblatt-Isc 11,44 A: max(11,11 A Imp; 14,3 A) = 14,3 A.
    expect(solarDesignCurrentOf(panel('p', { watts: 200, isc: 11.44 }))).toBeCloseTo(
      11.44 * SOLAR_CABLE_ISC_FACTOR,
      10
    );
    // Schätzung: 1,25 × 1,25 = 1,5625 × Imp.
    expect(solarDesignCurrentOf(panel('p', { watts: 200 }))).toBeCloseTo((200 / 18) * 1.5625, 10);
  });

  it('Sicherungs-Mindeststrom = 1,5625 × Isc (NEC 690.8 × 690.9)', () => {
    expect(SOLAR_FUSE_ISC_FACTOR).toBe(1.5625);
    // 200-W-Panel mit Datenblatt-Isc: 11,44 × 1,5625 = 17,88 A → Sicherung 20 A.
    expect(solarFuseFloorOf(panel('p', { watts: 200, isc: 11.44 }))).toBeCloseTo(17.875, 3);
    // Ohne Datenblatt: Schätzung Isc = 1,25 × Imp, Floor = 1,5625 × Isc
    // = 1,25 · 1,5625 · Imp ≈ 21,7 A → nächstgrößere Normsicherung 25 A.
    expect(solarFuseFloorOf(panel('p', { watts: 200 }))).toBeCloseTo((200 / 18) * 1.25 * 1.5625, 3);
  });

  it('Kalt-Voc: Formel Voc(T_min) = Voc_STC · (1 + |TK| · (25 − T_min))', () => {
    // 22 V STC, Default-TK −0,35 %/K, T_min −20 °C → Faktor 1,1575 → 25,47 V.
    expect(SOLAR_VOC_TEMP_COEFF_PER_KELVIN).toBeCloseTo(-0.0035, 10);
    expect(SOLAR_DESIGN_MIN_TEMPERATURE_C).toBe(-20);
    expect(SOLAR_STC_TEMPERATURE_C).toBe(25);
    expect(solarColdVocOf(panel('p', { voc: 22 }))).toBeCloseTo(22 * 1.1575, 6);
    // Eigener Koeffizient (z. B. −0,27 %/K) wird respektiert.
    expect(solarColdVocOf(panel('p', { voc: 22, tempCoefficient: -0.0027 }))).toBeCloseTo(
      22 * (1 + 0.0027 * 45),
      6
    );
    // Ohne Datenblatt-Voc: null statt Schätzung (ehrlich — Warnung fordert Wert an).
    expect(solarColdVocOf(panel('p', { watts: 200 }))).toBeNull();
  });

  // ── AUDIT S1: Einheit des Temperaturkoeffizienten ──────────────────────────
  describe('Temperaturkoeffizient Voc — eine Einheit an der Lesegrenze (AUDIT S1)', () => {
    it('Prozentangabe (UI/Datenblatt) und Bruch (Modell) ergeben dieselbe Kalt-Voc', () => {
      // Die Audit-Probe: 22-V-Panel, −20 °C. Mit dem Bruch −0,0035 kamen
      // 25,47 V heraus, mit dem UI-Wert −0,35 (als Bruch missverstanden)
      // 368,5 V — Faktor 14,5 auf eine Sicherheitsprüfung.
      const viaFraction = solarColdVocOf(panel('p', { voc: 22, tempCoefficient: -0.0035 }));
      const viaPercent = solarColdVocOf(panel('p', { voc: 22, tempCoefficient: -0.35 }));
      expect(viaFraction).toBeCloseTo(22 * 1.1575, 6);
      expect(viaPercent).toEqual(viaFraction);
      // Gegenprobe, dass hier nicht einfach alles auf den Default fällt:
      const other = solarColdVocOf(panel('p', { voc: 22, tempCoefficient: -0.27 }));
      expect(other).toBeCloseTo(22 * (1 + 0.0027 * 45), 6);
      expect(other).not.toEqual(viaFraction);
    });

    it('normalisiert an der Lesegrenze und fällt auf den Default zurück', () => {
      expect(solarTempCoefficientPerKelvin(-0.35)).toBeCloseTo(-0.0035, 12);
      expect(solarTempCoefficientPerKelvin(-0.0035)).toBeCloseTo(-0.0035, 12);
      // Fehlend, unsinnig oder positiv → dokumentierter Default.
      expect(solarTempCoefficientPerKelvin(undefined)).toBe(SOLAR_VOC_TEMP_COEFF_PER_KELVIN);
      expect(solarTempCoefficientPerKelvin(0.35)).toBe(SOLAR_VOC_TEMP_COEFF_PER_KELVIN);
      expect(solarTempCoefficientPerKelvin('−0,35')).toBe(SOLAR_VOC_TEMP_COEFF_PER_KELVIN);
      expect(solarTempCoefficientPerKelvin(Number.NaN)).toBe(SOLAR_VOC_TEMP_COEFF_PER_KELVIN);
    });

    it('wirft bei heißen Zelltemperaturen nicht, sondern meldet „nicht bewertbar"', () => {
      // +60 °C (NOCT-Fall) mit einem unsinnigen Koeffizienten kippte den
      // Temperaturfaktor ins Negative — volts() warf RangeError, in der
      // Live-Validierung ein uncaught Exception beim Tippen einer Zahl.
      const absurd = panel('p', { voc: 22, tempCoefficient: -50 });
      expect(() => solarColdVocOf(absurd, 60)).not.toThrow();
      expect(solarColdVocOf(absurd, 60)).toBeNull();
      expect(() => solarColdVocOf(panel('p', { voc: 22 }), Number.NaN)).not.toThrow();
      expect(solarColdVocOf(panel('p', { voc: 22 }), Number.NaN)).toBeNull();
      // Positivkontrolle: der normale Kalt-Fall bleibt eine Zahl.
      expect(solarColdVocOf(panel('p', { voc: 22 }), -20)).not.toBeNull();
      // Und der String-Pfad (Live-Validierung) erbt dasselbe Verhalten — mit
      // getrennten Flags, weil die Ursachen verschieden sind: Hier IST ein Voc
      // eingetragen, er ist nur nicht auswertbar.
      const { stringVoc, missingVoc, uncomputableVoc } = stringColdVocOf([absurd], [], 60);
      expect(uncomputableVoc).toBe(true);
      expect(missingVoc).toBe(false);
      expect(stringVoc).toEqual([0]);
      // Gegenprobe: ein Panel OHNE Voc hebt das andere Flag.
      const missing = stringColdVocOf([panel('q', { watts: 200 })], []);
      expect(missing.missingVoc).toBe(true);
      expect(missing.uncomputableVoc).toBe(false);
    });
  });

  it('Series-Strings: Verbundkomponenten über Solar↔Solar-Kanten', () => {
    const p1 = panel('p1', { watts: 100 });
    const p2 = panel('p2', { watts: 100 });
    const p3 = panel('p3', { watts: 100 });
    const mppt: Node = { id: 'm', type: 'mpptController', position: { x: 0, y: 0 }, data: {} };
    const nodes = [p1, p2, p3, mppt];
    const edges = [edge('p1', 'p2'), edge('p1', 'm'), edge('p3', 'm')];
    const strings = solarStringsOf(nodes, edges);
    expect(strings).toHaveLength(2); // [p1,p2] Serie + [p3] einzeln
    const ids = strings.map((chain) => chain.map((n) => n.id).sort()).sort();
    expect(ids).toEqual([['p1', 'p2'], ['p3']]);
  });

  it('stringColdVoc: Summe je String, fehlende Voc-Daten werden gemeldet', () => {
    const p1 = panel('p1', { voc: 22 });
    const p2 = panel('p2', { voc: 22 });
    const p3 = panel('p3', { watts: 100 }); // ohne voc
    const nodes = [p1, p2, p3];
    const edges = [edge('p1', 'p2')];
    const { stringVoc, missingVoc } = stringColdVocOf(nodes, edges);
    expect(stringVoc).toHaveLength(2);
    expect(Math.max(...stringVoc)).toBeCloseTo(2 * 22 * 1.1575, 6);
    expect(missingVoc).toBe(true); // p3 hat kein Datenblatt-Voc
  });

  it('solarWattsOf toleriert ungültige Angaben mit 0 W', () => {
    expect(solarWattsOf(panel('p', { watts: 'viel' }))).toBe(0);
    expect(solarWattsOf(undefined)).toBe(0);
  });

  describe('NsMp-Topologie & solarDropBasisVoltageOf', () => {
    const panel175 = (id: string): Node =>
      panel(id, {
        watts: 175,
        vmp: 19.4,
        voltage: 19.4,
        amps: 9.03,
        voc: 23.7,
        isc: 9.89,
        tempCoefficient: -0.0035,
      });

    const mpptNode = (id: string, data: Record<string, unknown> = {}): Node => ({
      id,
      type: 'mpptController',
      position: { x: 200, y: 0 },
      data: { amps: 50, maxPvVoltage: 100, maxPvIsc: 60, ...data },
    });

    const wiredEdge = (
      id: string,
      source: string,
      sourceHandle: string | undefined,
      target: string,
      targetHandle: string | undefined
    ): Edge => ({
      id,
      source,
      target,
      ...(sourceHandle ? { sourceHandle } : {}),
      ...(targetHandle ? { targetHandle } : {}),
    });

    it('solarVmpOf bevorzugt vmp > voltage > 18 V Default', () => {
      expect(solarVmpOf(panel('a', { vmp: 19.4, voltage: 12 }))).toBe(19.4);
      expect(solarVmpOf(panel('b', { voltage: 20.4 }))).toBe(20.4);
      expect(solarVmpOf(panel('c', { watts: 100 }))).toBe(18);
      expect(solarOperatingImpOf(panel175('d'))).toBeCloseTo(9.03, 6);
      expect(solarOperatingImpOf(panel('e', { watts: 175, vmp: 19.4 }))).toBeCloseTo(175 / 19.4, 6);
      expect(SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET).toBe(5);
    });

    it('erkennt 1s1p korrekt', () => {
      const nodes = [panel175('p1'), mpptNode('m1')];
      const edges = [wiredEdge('e1', 'p1', 'plus', 'm1', 'plus')];
      const topo = solarArrayTopologyOf(nodes, edges);
      const mppt = topo.byMpptId.get('m1')!;
      expect(mppt.notation).toBe('1s1p');
      expect(mppt.parallelCount).toBe(1);
      expect(mppt.seriesCounts).toEqual([1]);
      expect(mppt.operatingVmp).toBeCloseTo(19.4, 4);
      expect(mppt.combinedImp).toBeCloseTo(9.03, 4);
      expect(mppt.combinedIsc).toBeCloseTo(9.89, 4);
      expect(mppt.hasParallelMismatch).toBe(false);
    });

    it('erkennt 2s1p (plus→minus) korrekt', () => {
      const nodes = [panel175('p1'), panel175('p2'), mpptNode('m1')];
      const edges = [
        wiredEdge('s1', 'p1', 'plus', 'p2', 'minus'),
        wiredEdge('e1', 'p2', 'plus', 'm1', 'plus'),
      ];
      const topo = solarArrayTopologyOf(nodes, edges);
      const mppt = topo.byMpptId.get('m1')!;
      expect(mppt.notation).toBe('2s1p');
      expect(mppt.parallelCount).toBe(1);
      expect(mppt.seriesCounts).toEqual([2]);
      expect(mppt.operatingVmp).toBeCloseTo(38.8, 4);
      expect(mppt.combinedImp).toBeCloseTo(9.03, 4);
      expect(mppt.combinedIsc).toBeCloseTo(9.89, 4);
      expect(mppt.maxColdVoc).toBeCloseTo(2 * 23.7 * 1.1575, 4);
    });

    it('erkennt 1s2p (plus→plus / minus→minus) als zwei parallele 1s-Strings', () => {
      const nodes = [panel175('p1'), panel175('p2'), mpptNode('m1')];
      const edges = [
        wiredEdge('par-p', 'p1', 'plus', 'p2', 'plus'),
        wiredEdge('par-m', 'p1', 'minus', 'p2', 'minus'),
        wiredEdge('e1', 'p2', 'plus', 'm1', 'plus'),
      ];
      const topo = solarArrayTopologyOf(nodes, edges);
      const mppt = topo.byMpptId.get('m1')!;
      expect(mppt.notation).toBe('1s2p');
      expect(mppt.parallelCount).toBe(2);
      expect(mppt.seriesCounts).toEqual([1, 1]);
      expect(mppt.operatingVmp).toBeCloseTo(19.4, 4);
      expect(mppt.combinedImp).toBeCloseTo(18.06, 4);
      expect(mppt.combinedIsc).toBeCloseTo(19.78, 4);
      expect(mppt.maxColdVoc).toBeCloseTo(23.7 * 1.1575, 4);
    });

    it('erkennt 2s2p (vier 175-W-Module an SmartSolar 100/50) mit exakten Kennwerten', () => {
      const nodes = [panel175('p1'), panel175('p2'), panel175('p3'), panel175('p4'), mpptNode('m1')];
      const edges = [
        // String 1: p1 -> p2 (Serie)
        wiredEdge('s1', 'p1', 'plus', 'p2', 'minus'),
        // String 2: p3 -> p4 (Serie)
        wiredEdge('s2', 'p3', 'plus', 'p4', 'minus'),
        // Parallelverbindung der beiden Strings zum MPPT
        wiredEdge('par-p', 'p2', 'plus', 'p4', 'plus'),
        wiredEdge('par-m', 'p1', 'minus', 'p3', 'minus'),
        wiredEdge('m-p', 'p4', 'plus', 'm1', 'plus'),
        wiredEdge('m-m', 'p3', 'minus', 'm1', 'minus'),
      ];
      const topo = solarArrayTopologyOf(nodes, edges);
      const mppt = topo.byMpptId.get('m1')!;
      expect(mppt.notation).toBe('2s2p');
      expect(mppt.parallelCount).toBe(2);
      expect(mppt.seriesCounts).toEqual([2, 2]);
      expect(mppt.operatingVmp).toBeCloseTo(38.8, 2);
      expect(mppt.combinedImp).toBeCloseTo(18.06, 2);
      expect(mppt.combinedIsc).toBeCloseTo(19.78, 2);
      expect(mppt.maxColdVoc).toBeCloseTo(54.8655, 2);
      expect(mppt.totalWatts).toBe(700);
      expect(mppt.hasParallelMismatch).toBe(false);
      expect(topo.ambiguousEdges).toEqual([]);

      // solarDropBasisVoltageOf liefert ~38,8 V für Kanten des 2s-Strings
      expect(solarDropBasisVoltageOf({ nodes, edges, edge: edges[4]!, topology: topo })).toBeCloseTo(38.8, 2);
      expect(solarDropBasisVoltageOf()).toBe(18);
    });

    it('erkennt 3s2p korrekt (6 Module in zwei 3er-Seriensträngen)', () => {
      const nodes = [
        panel175('p1'),
        panel175('p2'),
        panel175('p3'),
        panel175('p4'),
        panel175('p5'),
        panel175('p6'),
        mpptNode('m1'),
      ];
      const edges = [
        wiredEdge('s1a', 'p1', 'plus', 'p2', 'minus'),
        wiredEdge('s1b', 'p2', 'plus', 'p3', 'minus'),
        wiredEdge('s2a', 'p4', 'plus', 'p5', 'minus'),
        wiredEdge('s2b', 'p5', 'plus', 'p6', 'minus'),
        wiredEdge('m1p', 'p3', 'plus', 'm1', 'plus'),
        wiredEdge('m2p', 'p6', 'plus', 'm1', 'plus'),
      ];
      const topo = solarArrayTopologyOf(nodes, edges);
      const mppt = topo.byMpptId.get('m1')!;
      expect(mppt.notation).toBe('3s2p');
      expect(mppt.parallelCount).toBe(2);
      expect(mppt.seriesCounts).toEqual([3, 3]);
      expect(mppt.operatingVmp).toBeCloseTo(58.2, 2);
      expect(mppt.combinedImp).toBeCloseTo(18.06, 2);
      expect(mppt.combinedIsc).toBeCloseTo(19.78, 2);
      expect(mppt.maxColdVoc).toBeCloseTo(3 * 23.7 * 1.1575, 2);
    });

    it('meldet parallelen Mismatch bei 2s parallel zu 1s', () => {
      const nodes = [panel175('p1'), panel175('p2'), panel175('p3'), mpptNode('m1')];
      const edges = [
        wiredEdge('s1', 'p1', 'plus', 'p2', 'minus'),
        wiredEdge('m1p', 'p2', 'plus', 'm1', 'plus'),
        wiredEdge('m2p', 'p3', 'plus', 'm1', 'plus'),
      ];
      const topo = solarArrayTopologyOf(nodes, edges);
      const mppt = topo.byMpptId.get('m1')!;
      expect(mppt.notation).toBe('2s+1s');
      expect(mppt.hasParallelMismatch).toBe(true);
    });

    it('meldet fehlende Handle-IDs zwischen Solarmodulen als ambiguousEdges', () => {
      const nodes = [panel175('p1'), panel175('p2'), mpptNode('m1')];
      const edges = [edge('p1', 'p2'), wiredEdge('m1p', 'p2', 'plus', 'm1', 'plus')];
      const topo = solarArrayTopologyOf(nodes, edges);
      expect(topo.ambiguousEdges).toHaveLength(1);
      expect(topo.ambiguousEdges[0]?.edgeId).toBe('p1-p2');
    });

    it('trennt zwei MPPT-Regler an derselben DC-Sammelschiene sauber voneinander', () => {
      const busbar: Node = { id: 'bus', type: 'busbar', position: { x: 400, y: 0 }, data: {} };
      const nodes = [panel175('p1'), panel175('p2'), mpptNode('m1'), mpptNode('m2'), busbar];
      const edges = [
        wiredEdge('e1', 'p1', 'plus', 'm1', 'plus'),
        wiredEdge('e2', 'p2', 'plus', 'm2', 'plus'),
        wiredEdge('b1', 'm1', 'plus', 'bus', 'plus'),
        wiredEdge('b2', 'm2', 'plus', 'bus', 'plus'),
      ];
      const topo = solarArrayTopologyOf(nodes, edges);
      expect(topo.byMpptId.get('m1')?.totalWatts).toBe(175);
      expect(topo.byMpptId.get('m2')?.totalWatts).toBe(175);
    });

    it('kreuzt nicht über gemeinsame DC-Minus-Sammelschienen oder DC-fusedBusbars zu fremden Panels', () => {
      const negBusbar: Node = { id: 'neg-bus', type: 'busbar', position: { x: 400, y: 100 }, data: {} };
      const fusedBus: Node = { id: 'fbus', type: 'fusedBusbar', position: { x: 400, y: 200 }, data: {} };
      const nodes = [panel175('p1'), panel175('p2'), mpptNode('m1'), mpptNode('m2'), negBusbar, fusedBus];
      const edges = [
        wiredEdge('e1', 'p1', 'plus', 'm1', 'plus'),
        wiredEdge('e2', 'p2', 'plus', 'm2', 'plus'),
        wiredEdge('bm1', 'm1', 'minus', 'neg-bus', 'minus'),
        wiredEdge('bm2', 'm2', 'minus', 'neg-bus', 'minus'),
        wiredEdge('fb1', 'm1', 'plus', 'fbus', 'slot1_plus'),
        wiredEdge('fb2', 'm2', 'plus', 'fbus', 'slot2_plus'),
        // Selbst wenn ein fremdes Panel fälschlich an der DC-Minusschiene hängt, darf m1 nicht über den DC-Ausgang kreuzen.
        wiredEdge('rogue', 'p2', 'minus', 'neg-bus', 'minus'),
      ];
      const topo = solarArrayTopologyOf(nodes, edges);
      expect(topo.byMpptId.get('m1')?.notation).toBe('1s1p');
      expect(topo.byMpptId.get('m1')?.totalWatts).toBe(175);
      expect(topo.byMpptId.get('m2')?.notation).toBe('1s1p');
      expect(topo.byMpptId.get('m2')?.totalWatts).toBe(175);
    });

    it('traversiert 2s1p über PV-Combiner-Sammelschienen (busbar) korrekt', () => {
      const p1 = panel('p1', { watts: 200, voc: 45, vmp: 37, isc: 6, tempCoefficient: -0.0035 });
      const p2 = panel('p2', { watts: 200, voc: 45, vmp: 37, isc: 6, tempCoefficient: -0.0035 });
      const pvPlusBus: Node = { id: 'pv-bus-p', type: 'busbar', position: { x: 100, y: 0 }, data: {} };
      const pvMinusBus: Node = { id: 'pv-bus-m', type: 'busbar', position: { x: 100, y: 80 }, data: {} };
      const mppt = mpptNode('m1', { maxPvVoltage: 75, maxPvIsc: 15 });
      const nodes = [p1, p2, pvPlusBus, pvMinusBus, mppt];
      const edges = [
        wiredEdge('s1', 'p1', 'plus', 'p2', 'minus'),
        wiredEdge('pv-p1', 'p2', 'plus', 'pv-bus-p', 'plus'),
        wiredEdge('pv-m1', 'p1', 'minus', 'pv-bus-m', 'minus'),
        wiredEdge('pv-p2', 'pv-bus-p', 'plus', 'm1', 'plus'),
        wiredEdge('pv-m2', 'pv-bus-m', 'minus', 'm1', 'minus'),
      ];
      const topo = solarArrayTopologyOf(nodes, edges);
      const mpptTopo = topo.byMpptId.get('m1')!;
      expect(mpptTopo.notation).toBe('2s1p');
      expect(mpptTopo.parallelCount).toBe(1);
      expect(mpptTopo.seriesCounts).toEqual([2]);
      expect(mpptTopo.maxColdVoc).toBeCloseTo(104.175, 3);
      expect(mpptTopo.operatingVmp).toBeCloseTo(74, 3);
      expect(mpptTopo.combinedIsc).toBeCloseTo(6, 3);
      expect(mpptTopo.totalWatts).toBe(400);
    });

    it('erkennt 2s2p über busbar- und fusedBusbar-Combiner ohne Serien-Verschmelzung', () => {
      for (const combinerType of ['busbar', 'fusedBusbar'] as const) {
        const combiner: Node = { id: 'comb', type: combinerType, position: { x: 120, y: 0 }, data: {} };
        const mppt = mpptNode('m1');
        const nodes = [panel175('p1'), panel175('p2'), panel175('p3'), panel175('p4'), combiner, mppt];
        const edges = [
          wiredEdge('s1', 'p1', 'plus', 'p2', 'minus'),
          wiredEdge('s2', 'p3', 'plus', 'p4', 'minus'),
          wiredEdge('c1', 'p2', 'plus', 'comb', combinerType === 'fusedBusbar' ? 'slot1_plus' : 'plus'),
          wiredEdge('c2', 'p4', 'plus', 'comb', combinerType === 'fusedBusbar' ? 'slot2_plus' : 'plus'),
          wiredEdge('cm1', 'p1', 'minus', 'comb', combinerType === 'fusedBusbar' ? 'slot1_minus' : 'minus'),
          wiredEdge('cm2', 'p3', 'minus', 'comb', combinerType === 'fusedBusbar' ? 'slot2_minus' : 'minus'),
          wiredEdge('out-p', 'comb', 'plus', 'm1', 'plus'),
          wiredEdge('out-m', 'comb', 'minus', 'm1', 'minus'),
        ];
        const topo = solarArrayTopologyOf(nodes, edges);
        const mpptTopo = topo.byMpptId.get('m1')!;
        expect(mpptTopo.notation).toBe('2s2p');
        expect(mpptTopo.parallelCount).toBe(2);
        expect(mpptTopo.seriesCounts).toEqual([2, 2]);
        expect(mpptTopo.operatingVmp).toBeCloseTo(38.8, 2);
        expect(mpptTopo.combinedImp).toBeCloseTo(18.06, 2);
        expect(mpptTopo.combinedIsc).toBeCloseTo(19.78, 2);
        expect(mpptTopo.maxColdVoc).toBeCloseTo(54.8655, 2);
        expect(mpptTopo.totalWatts).toBe(700);
        expect(mpptTopo.hasParallelMismatch).toBe(false);
        // Auch solarEdgeFuseFloorOf traversiert fusedBusbar wie busbar
        expect(solarEdgeFuseFloorOf(nodes, edges[6]!, edges)).toBeCloseTo(19.78 * SOLAR_FUSE_ISC_FACTOR, 2);
      }
    });

    it('trennt Powerstation-PV-Combiner (pv_plus/pv_minus) von DC-Sammelschienen (dc_in/dc_out)', () => {
      const pvBus: Node = { id: 'pv-bus', type: 'busbar', position: { x: 100, y: 0 }, data: {} };
      const dcBus: Node = { id: 'dc-bus', type: 'busbar', position: { x: 300, y: 0 }, data: {} };
      const ps: Node = {
        id: 'ps1',
        type: 'powerstation',
        position: { x: 200, y: 0 },
        data: { maxPvVoltage: 60, maxPvIsc: 15 },
      };
      const nodes = [panel175('p1'), panel175('p2'), pvBus, dcBus, ps];
      const edges = [
        wiredEdge('pv1', 'p1', 'plus', 'pv-bus', 'plus'),
        wiredEdge('pv2', 'pv-bus', 'plus', 'ps1', 'pv_plus'),
        wiredEdge('dc-in', 'dc-bus', 'plus', 'ps1', 'dc_in_plus'),
        wiredEdge('dc-out', 'ps1', 'dc_out_plus', 'dc-bus', 'plus'),
        wiredEdge('rogue', 'p2', 'plus', 'dc-bus', 'plus'),
      ];
      const topo = solarArrayTopologyOf(nodes, edges);
      const psTopo = topo.byMpptId.get('ps1')!;
      expect(psTopo.notation).toBe('1s1p');
      expect(psTopo.totalWatts).toBe(175);
      expect(psTopo.strings.map((s) => s.id)).toEqual(['p1']);
    });

    it('bewahrt rückwärts gerichtete Direktkanten und Legacy-charger ohne Solar-Handle-Namen', () => {
      const mppt = mpptNode('m1');
      const legacyCharger: Node = { id: 'ch1', type: 'charger', position: { x: 200, y: 100 }, data: {} };
      const pvBus: Node = { id: 'pv-bus', type: 'busbar', position: { x: 100, y: 100 }, data: {} };
      const nodes = [panel175('p1'), panel175('p2'), mppt, legacyCharger, pvBus];
      const edges = [
        // Direkte rückwärts gerichtete Kante MPPT -> Panel
        wiredEdge('rev', 'm1', 'plus', 'p1', 'plus'),
        // Legacy-Charger hinter Sammelschiene ohne Solar-Handle-Namen
        wiredEdge('ch-in', 'p2', 'plus', 'pv-bus', 'plus'),
        wiredEdge('ch-out', 'pv-bus', 'plus', 'ch1', 'plus'),
      ];
      const topo = solarArrayTopologyOf(nodes, edges);
      expect(topo.byMpptId.get('m1')?.notation).toBe('1s1p');
      expect(topo.byMpptId.get('m1')?.totalWatts).toBe(175);
      expect(topo.byMpptId.get('ch1')?.notation).toBe('1s1p');
      expect(topo.byMpptId.get('ch1')?.totalWatts).toBe(175);
    });

    it('solarEdgeFuseFloorOf summiert Isc paralleler Strings, traversiert Leerrohre/Sicherungen/Sammelschienen und schützt vor Doppelzählung in Reihe', () => {
      const p1 = panel('p1', { watts: 200, vmp: 22, isc: 10 });
      const p2 = panel('p2', { watts: 200, vmp: 22, isc: 10 });
      const conduit: Node = { id: 'c1', type: 'conduit', position: { x: 100, y: 0 }, data: {} };
      const fuse: Node = { id: 'f1', type: 'fuse', position: { x: 150, y: 0 }, data: {} };
      const pvBus: Node = { id: 'bus', type: 'busbar', position: { x: 120, y: 0 }, data: {} };
      const mppt = mpptNode('m1');
      const bat: Node = { id: 'b1', type: 'battery', position: { x: 300, y: 0 }, data: {} };

      // 1) Parallel-Homerun (2 × 10 A Isc über Panel-zu-Panel) → 1,5625 × 20 A = 31,25 A
      const parEdges = [
        wiredEdge('par', 'p1', 'plus', 'p2', 'plus'),
        wiredEdge('home', 'p2', 'plus', 'm1', 'plus'),
      ];
      expect(solarEdgeFuseFloorOf([p1, p2, mppt], parEdges[0]!, parEdges)).toBeCloseTo(15.625, 4);
      expect(solarEdgeFuseFloorOf([p1, p2, mppt], parEdges[1]!, parEdges)).toBeCloseTo(31.25, 4);

      // 2) Hinter Leerrohr und Sicherung (kein direkter Panel-Endpunkt) → 15,625 A statt 0 A
      const conduitEdges = [
        wiredEdge('e1', 'p1', 'plus', 'c1', 'in'),
        wiredEdge('e2', 'c1', 'out', 'f1', 'in'),
        wiredEdge('e3', 'f1', 'out', 'm1', 'plus'),
      ];
      expect(solarEdgeFuseFloorOf([p1, conduit, fuse, mppt], conduitEdges[1]!, conduitEdges)).toBeCloseTo(
        15.625,
        4
      );
      expect(solarEdgeFuseFloorOf([p1, conduit, fuse, mppt], conduitEdges[2]!, conduitEdges)).toBeCloseTo(
        15.625,
        4
      );

      // 3) Parallele Strings über PV-Sammelschiene → 31,25 A auf Sammelleitung, 15,625 A je Strang
      const busEdges = [
        wiredEdge('b1', 'p1', 'plus', 'bus', 'in'),
        wiredEdge('b2', 'p2', 'plus', 'bus', 'in'),
        wiredEdge('b3', 'bus', 'out', 'm1', 'plus'),
        wiredEdge('dc', 'm1', 'out', 'b1', 'plus'),
      ];
      expect(solarEdgeFuseFloorOf([p1, p2, pvBus, mppt, bat], busEdges[0]!, busEdges)).toBeCloseTo(15.625, 4);
      expect(solarEdgeFuseFloorOf([p1, p2, pvBus, mppt, bat], busEdges[2]!, busEdges)).toBeCloseTo(31.25, 4);
      // DC-Batterieseite nach MPPT liefert 0 A (kein Solar-Floor)
      expect(solarEdgeFuseFloorOf([p1, p2, pvBus, mppt, bat], busEdges[3]!, busEdges)).toBe(0);

      // 4) 2s1p Reihenschaltung: kein doppelter Isc auf Serien- oder Sammelkabel
      const seriesEdges = [
        wiredEdge('s1', 'p1', 'plus', 'p2', 'minus'),
        wiredEdge('s2', 'p2', 'plus', 'm1', 'plus'),
      ];
      expect(solarEdgeFuseFloorOf([p1, p2, mppt], seriesEdges[0]!, seriesEdges)).toBeCloseTo(15.625, 4);
      expect(solarEdgeFuseFloorOf([p1, p2, mppt], seriesEdges[1]!, seriesEdges)).toBeCloseTo(15.625, 4);

      // 5) 2s2p Zweileiter-Plan (plus + minus Rückleiter): beide Sammelleitungen tragen 2 × String-Isc
      const p3 = panel('p3', { watts: 200, vmp: 22, isc: 10 });
      const p4 = panel('p4', { watts: 200, vmp: 22, isc: 10 });
      const twoWire2s2p = [
        wiredEdge('s1', 'p1', 'plus', 'p2', 'minus'),
        wiredEdge('s2', 'p3', 'plus', 'p4', 'minus'),
        wiredEdge('par-p', 'p2', 'plus', 'p4', 'plus'),
        wiredEdge('par-m', 'p1', 'minus', 'p3', 'minus'),
        wiredEdge('m-p', 'p4', 'plus', 'm1', 'plus'),
        wiredEdge('m-m', 'p3', 'minus', 'm1', 'minus'),
      ];
      const nodes2s2p = [p1, p2, p3, p4, mppt];
      expect(solarEdgeFuseFloorOf(nodes2s2p, twoWire2s2p[4]!, twoWire2s2p)).toBeCloseTo(31.25, 4);
      expect(solarEdgeFuseFloorOf(nodes2s2p, twoWire2s2p[5]!, twoWire2s2p)).toBeCloseTo(31.25, 4);
      expect(solarEdgeFuseFloorOf(nodes2s2p, twoWire2s2p[0]!, twoWire2s2p)).toBeCloseTo(15.625, 4);

      // 6) Sicherer Einzel-Endpunkt-Fallback ohne `edges`
      expect(solarEdgeFuseFloorOf([p1, mppt], { source: 'p1', target: 'm1' })).toBeCloseTo(15.625, 4);
      expect(solarEdgeFuseFloorOf([conduit, mppt], { source: 'c1', target: 'm1' })).toBe(0);

      // 7) Kanten-Matching ohne `id` (Vorwärts-, Rückwärtsrichtung, mit/ohne Handles) & Fallbacks
      expect(
        solarEdgeFuseFloorOf(
          [p1, mppt],
          { source: 'p1', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
          [wiredEdge('e1', 'p1', 'plus', 'm1', 'plus')]
        )
      ).toBeCloseTo(15.625, 4);
      expect(
        solarEdgeFuseFloorOf(
          [p1, mppt],
          { source: 'm1', target: 'p1', sourceHandle: 'plus', targetHandle: 'plus' },
          [wiredEdge('e1', 'p1', 'plus', 'm1', 'plus')]
        )
      ).toBeCloseTo(15.625, 4);
      expect(
        solarEdgeFuseFloorOf([p1, mppt], { source: 'm1', target: 'p1' }, [
          wiredEdge('e1', 'p1', 'plus', 'm1', 'plus'),
        ])
      ).toBeCloseTo(15.625, 4);
      // Kante nicht im Graphen -> Fallback
      expect(
        solarEdgeFuseFloorOf(
          [p1, mppt],
          { source: 'p1', target: 'm1', sourceHandle: 'minus', targetHandle: 'minus' },
          [wiredEdge('e1', 'p1', 'plus', 'm1', 'plus')]
        )
      ).toBeCloseTo(15.625, 4);
      // Kein Panel erreicht einen Sink (nur Panel <-> Conduit) -> Fallback
      expect(
        solarEdgeFuseFloorOf([p1, conduit], { source: 'p1', target: 'c1' }, [
          wiredEdge('e1', 'p1', 'plus', 'c1', 'in'),
        ])
      ).toBeCloseTo(15.625, 4);
    });

    it('solarEdgeDesignCurrentOf deckt 1p, 2s, 3p-Daisy-Chain, PV-Passthroughs, vorkalkulierte Topologie und Fallbacks ab', () => {
      const p1 = panel('p1', { watts: 200, vmp: 20, isc: 11 });
      const p2 = panel('p2', { watts: 200, vmp: 20, isc: 11 });
      const p3 = panel('p3', { watts: 200, vmp: 20, isc: 11 });
      const conduit: Node = { id: 'c1', type: 'conduit', position: { x: 100, y: 0 }, data: {} };
      const fuse: Node = { id: 'f1', type: 'fuse', position: { x: 150, y: 0 }, data: {} };
      const pvBus: Node = { id: 'bus', type: 'busbar', position: { x: 120, y: 0 }, data: {} };
      const mppt = mpptNode('m1');
      const bat: Node = { id: 'b1', type: 'battery', position: { x: 300, y: 0 }, data: {} };

      // 1) 1p einzelnes Panel: 1,25 × 11 A = 13,75 A
      const singleEdges = [
        wiredEdge('sp', 'p1', 'plus', 'm1', 'plus'),
        wiredEdge('sm', 'p1', 'minus', 'm1', 'minus'),
      ];
      expect(solarEdgeDesignCurrentOf([p1, mppt], singleEdges[0]!, singleEdges)).toBeCloseTo(13.75, 4);
      expect(solarEdgeDesignCurrentOf([p1, mppt], singleEdges[1]!, singleEdges)).toBeCloseTo(13.75, 4);

      // 2) 2s Reihenschaltung: kein doppelter Isc auf Serienbrücke oder Sammelleitung
      const seriesEdges = [
        wiredEdge('s1', 'p1', 'plus', 'p2', 'minus'),
        wiredEdge('s2', 'p2', 'plus', 'm1', 'plus'),
        wiredEdge('s3', 'p1', 'minus', 'm1', 'minus'),
      ];
      expect(solarEdgeDesignCurrentOf([p1, p2, mppt], seriesEdges[0]!, seriesEdges)).toBeCloseTo(13.75, 4);
      expect(solarEdgeDesignCurrentOf([p1, p2, mppt], seriesEdges[1]!, seriesEdges)).toBeCloseTo(13.75, 4);
      expect(solarEdgeDesignCurrentOf([p1, p2, mppt], seriesEdges[2]!, seriesEdges)).toBeCloseTo(13.75, 4);

      // 3) 3p Daisy-Chain (plus + minus): 13,75 A → 27,5 A → 41,25 A auf beiden Polen
      const daisyNodes = [p1, p2, p3, mppt];
      const daisyEdges = [
        wiredEdge('e1p', 'p1', 'plus', 'p2', 'plus'),
        wiredEdge('e2p', 'p2', 'plus', 'p3', 'plus'),
        wiredEdge('e3p', 'p3', 'plus', 'm1', 'plus'),
        wiredEdge('e1m', 'p1', 'minus', 'p2', 'minus'),
        wiredEdge('e2m', 'p2', 'minus', 'p3', 'minus'),
        wiredEdge('e3m', 'p3', 'minus', 'm1', 'minus'),
      ];
      const daisyTopo = solarArrayTopologyOf(daisyNodes, daisyEdges);
      expect(solarEdgeDesignCurrentOf(daisyNodes, daisyEdges[0]!, daisyEdges, daisyTopo)).toBeCloseTo(
        13.75,
        4
      );
      expect(solarEdgeDesignCurrentOf(daisyNodes, daisyEdges[1]!, daisyEdges, daisyTopo)).toBeCloseTo(
        27.5,
        4
      );
      expect(solarEdgeDesignCurrentOf(daisyNodes, daisyEdges[2]!, daisyEdges, daisyTopo)).toBeCloseTo(
        41.25,
        4
      );
      expect(solarEdgeDesignCurrentOf(daisyNodes, daisyEdges[3]!, daisyEdges, daisyTopo)).toBeCloseTo(
        13.75,
        4
      );
      expect(solarEdgeDesignCurrentOf(daisyNodes, daisyEdges[4]!, daisyEdges, daisyTopo)).toBeCloseTo(
        27.5,
        4
      );
      expect(solarEdgeDesignCurrentOf(daisyNodes, daisyEdges[5]!, daisyEdges, daisyTopo)).toBeCloseTo(
        41.25,
        4
      );
      // Vorkalkulierte Topologie liefert identischen Fuse-Floor (1,5625 × 33 A = 51,5625 A)
      expect(solarEdgeFuseFloorOf(daisyNodes, daisyEdges[2]!, daisyEdges, daisyTopo)).toBeCloseTo(51.5625, 4);

      // 4) PV-Passthrough über Sammelschiene, Leerrohr und Sicherung
      const passthroughNodes = [p1, p2, pvBus, conduit, fuse, mppt, bat];
      const passthroughEdges = [
        wiredEdge('b1', 'p1', 'plus', 'bus', 'in'),
        wiredEdge('b2', 'p2', 'plus', 'bus', 'in'),
        wiredEdge('b3', 'bus', 'out', 'c1', 'in'),
        wiredEdge('b4', 'c1', 'out', 'f1', 'in'),
        wiredEdge('b5', 'f1', 'out', 'm1', 'plus'),
        wiredEdge('dc', 'm1', 'out', 'b1', 'plus'),
      ];
      expect(solarEdgeDesignCurrentOf(passthroughNodes, passthroughEdges[0]!, passthroughEdges)).toBeCloseTo(
        13.75,
        4
      );
      expect(solarEdgeDesignCurrentOf(passthroughNodes, passthroughEdges[2]!, passthroughEdges)).toBeCloseTo(
        27.5,
        4
      );
      expect(solarEdgeDesignCurrentOf(passthroughNodes, passthroughEdges[3]!, passthroughEdges)).toBeCloseTo(
        27.5,
        4
      );
      expect(solarEdgeDesignCurrentOf(passthroughNodes, passthroughEdges[4]!, passthroughEdges)).toBeCloseTo(
        27.5,
        4
      );
      // DC-Batterieseite nach MPPT liefert 0 A
      expect(solarEdgeDesignCurrentOf(passthroughNodes, passthroughEdges[5]!, passthroughEdges)).toBe(0);

      // 5) Fallbacks ohne edges, ohne Sink und ohne Panels
      expect(solarEdgeDesignCurrentOf([p1, mppt], { source: 'p1', target: 'm1' })).toBeCloseTo(13.75, 4);
      expect(
        solarEdgeDesignCurrentOf([p1, conduit], { source: 'p1', target: 'c1' }, [
          wiredEdge('u1', 'p1', 'plus', 'c1', 'in'),
        ])
      ).toBeCloseTo(13.75, 4);
      const emptyTopo = solarArrayTopologyOf([bat, mppt], [wiredEdge('dc', 'm1', 'out', 'b1', 'plus')]);
      expect(
        solarEdgeDesignCurrentOf(
          [bat, mppt],
          { source: 'm1', target: 'b1' },
          [wiredEdge('dc', 'm1', 'out', 'b1', 'plus')],
          emptyTopo
        )
      ).toBe(0);
    });

    it('solarDropBasisVoltageOf deckt fehlenden Kontext, MPPT-Kanten und Array-Fallback ab', () => {
      const p1 = panel('p1', { watts: 200, vmp: 22 });
      const conduit: Node = { id: 'c1', type: 'conduit', position: { x: 100, y: 0 }, data: {} };
      const mppt: Node = { id: 'm1', type: 'mpptController', position: { x: 200, y: 0 }, data: {} };
      const edges = [wiredEdge('e1', 'p1', 'plus', 'c1', 'in'), wiredEdge('e2', 'c1', 'out', 'm1', 'plus')];

      expect(solarDropBasisVoltageOf()).toBe(18);
      expect(solarDropBasisVoltageOf({ nodes: [], edges: [] })).toBe(18);
      expect(solarDropBasisVoltageOf({ nodes: [p1, conduit, mppt], edges })).toBe(22);
      expect(
        solarDropBasisVoltageOf({ nodes: [p1, conduit, mppt], edges, edge: { source: 'c1', target: 'p1' } })
      ).toBe(22);
      expect(
        solarDropBasisVoltageOf({ nodes: [p1, conduit, mppt], edges, edge: { source: 'c1', target: 'm1' } })
      ).toBe(22);
    });

    it('resolveSolarEdgeFuseContext löst String-, MPPT- und Array-Kontext auf und meldet Datenlücken ehrlich', () => {
      const p1 = panel('p1', { watts: 200, vmp: 18, voc: 22, isc: 11.7 });
      const p2 = panel('p2', { watts: 200, vmp: 18, voc: 22, isc: 11.7 });
      const p3 = panel('p3', { watts: 200, vmp: 18, voc: 22, isc: 11.7 });
      const fuse: Node = { id: 'f1', type: 'fuse', position: { x: 100, y: 0 }, data: { rating: 20 } };
      const conduit: Node = { id: 'c1', type: 'conduit', position: { x: 150, y: 0 }, data: {} };
      const mppt: Node = { id: 'm1', type: 'mpptController', position: { x: 200, y: 0 }, data: {} };

      const seriesEdges = [
        wiredEdge('s1', 'p1', 'plus', 'p2', 'minus'),
        wiredEdge('s2', 'p2', 'plus', 'p3', 'minus'),
        wiredEdge('e-pf', 'p3', 'plus', 'f1', 'in'),
        wiredEdge('e-fc', 'f1', 'out', 'c1', 'in'),
        wiredEdge('e-cm', 'c1', 'out', 'm1', 'plus'),
      ];
      const topo = solarArrayTopologyOf([p1, p2, p3, fuse, conduit, mppt], seriesEdges);

      const panelCtx = resolveSolarEdgeFuseContext({ source: 'p3', target: 'f1' }, p3, fuse, topo);
      expect(panelCtx.status).toBe('resolved');
      if (panelCtx.status === 'resolved') {
        expect(panelCtx.scope).toBe('string');
        expect(panelCtx.coldVocV).toBeCloseTo(76.395, 3);
        expect(panelCtx.faultCurrentA).toBeCloseTo(11.7, 4);
      }

      const mpptCtx = resolveSolarEdgeFuseContext({ source: 'c1', target: 'm1' }, conduit, mppt, topo);
      expect(mpptCtx.status).toBe('resolved');
      if (mpptCtx.status === 'resolved') {
        expect(mpptCtx.scope).toBe('mppt');
        expect(mpptCtx.coldVocV).toBeCloseTo(76.395, 3);
        expect(mpptCtx.faultCurrentA).toBeCloseTo(11.7, 4);
      }

      const arrayCtx = resolveSolarEdgeFuseContext({ source: 'f1', target: 'c1' }, fuse, conduit, topo);
      expect(arrayCtx.status).toBe('resolved');
      if (arrayCtx.status === 'resolved') {
        expect(arrayCtx.scope).toBe('array');
        expect(arrayCtx.coldVocV).toBeCloseTo(76.395, 3);
        expect(arrayCtx.faultCurrentA).toBeCloseTo(11.7, 4);
      }

      // Fehlende Voc -> missing-voc (kein Fallback auf Vmp!)
      const noVocPanel = panel('p-novoc', { watts: 200, vmp: 18, isc: 11.7 });
      const noVocTopo = solarArrayTopologyOf(
        [noVocPanel, mppt],
        [wiredEdge('e-nv', 'p-novoc', 'plus', 'm1', 'plus')]
      );
      expect(
        resolveSolarEdgeFuseContext({ source: 'p-novoc', target: 'm1' }, noVocPanel, mppt, noVocTopo)
      ).toMatchObject({
        status: 'missing-voc',
        coldVocV: null,
        scope: 'string',
      });

      // Unberechenbare Kalt-Voc (z. B. T_min weit über STC -> Faktor <= 0) -> uncomputable-voc
      const badVocTopo = solarArrayTopologyOf(
        [p1, mppt],
        [wiredEdge('e-bv', 'p1', 'plus', 'm1', 'plus')],
        500
      );
      expect(resolveSolarEdgeFuseContext({ source: 'p1', target: 'm1' }, p1, mppt, badVocTopo)).toMatchObject(
        {
          status: 'uncomputable-voc',
          coldVocV: null,
          scope: 'string',
        }
      );

      // Fehlender Isc (0 W und kein isc) -> missing-isc
      const zeroIscPanel = panel('p-zero', { watts: 0, voc: 22 });
      const zeroIscTopo = solarArrayTopologyOf(
        [zeroIscPanel, mppt],
        [wiredEdge('e-zi', 'p-zero', 'plus', 'm1', 'plus')]
      );
      expect(
        resolveSolarEdgeFuseContext({ source: 'p-zero', target: 'm1' }, zeroIscPanel, mppt, zeroIscTopo)
      ).toMatchObject({
        status: 'missing-isc',
        coldVocV: null,
        faultCurrentA: null,
      });

      // Leere Topologie -> unresolved-topology
      const emptyTopo = solarArrayTopologyOf([mppt], []);
      expect(resolveSolarEdgeFuseContext({ source: 'f1', target: 'm1' }, fuse, mppt, emptyTopo)).toEqual({
        status: 'unresolved-topology',
        coldVocV: null,
        faultCurrentA: null,
        scope: 'none',
      });
    });

    it('resolveSolarEdgeFuseContext summiert parallele Strings am Panel-Sammelknoten (pv1 -> pv2 -> mppt) und trennt Serienkanten', () => {
      const p1 = panel('p1', { watts: 200, vmp: 18, voc: 22, isc: 13.89 });
      const p2 = panel('p2', { watts: 200, vmp: 18, voc: 22, isc: 13.89 });
      const mppt = mpptNode('m1');

      const parallelEdges = [
        wiredEdge('par-p', 'p1', 'plus', 'p2', 'plus'),
        wiredEdge('feed-p', 'p2', 'plus', 'm1', 'plus'),
        wiredEdge('par-m', 'p1', 'minus', 'p2', 'minus'),
        wiredEdge('feed-m', 'p2', 'minus', 'm1', 'minus'),
      ];
      const parallelNodes = [p1, p2, mppt];
      const parallelTopo = solarArrayTopologyOf(parallelNodes, parallelEdges);

      // Einzelstrang vor Zusammenführung: 1 × Isc
      const branchCtx = resolveSolarEdgeFuseContext(
        parallelEdges[0]!,
        p1,
        p2,
        parallelTopo,
        parallelNodes,
        parallelEdges
      );
      expect(branchCtx.status).toBe('resolved');
      if (branchCtx.status === 'resolved') {
        expect(branchCtx.scope).toBe('string');
        expect(branchCtx.coldVocV).toBeCloseTo(25.465, 3);
        expect(branchCtx.faultCurrentA).toBeCloseTo(13.89, 2);
      }

      // Sammelleitung ab p2 zum MPPT auf Plus- und Minus-Pol: 2 × Isc = 27,78 A
      for (const feederEdge of [parallelEdges[1]!, parallelEdges[3]!]) {
        const feederCtx = resolveSolarEdgeFuseContext(
          feederEdge,
          p2,
          mppt,
          parallelTopo,
          parallelNodes,
          parallelEdges
        );
        expect(feederCtx.status).toBe('resolved');
        if (feederCtx.status === 'resolved') {
          expect(feederCtx.scope).toBe('mppt');
          expect(feederCtx.coldVocV).toBeCloseTo(25.465, 3);
          expect(feederCtx.faultCurrentA).toBeCloseTo(27.78, 2);
        }
      }

      // Serielle Panel↔Panel-Kante bleibt Einzelstring-Scope (2S Kalt-Voc, 1 × Isc)
      const seriesEdges = [
        wiredEdge('ser', 'p1', 'plus', 'p2', 'minus'),
        wiredEdge('ser-p', 'p2', 'plus', 'm1', 'plus'),
        wiredEdge('ser-m', 'p1', 'minus', 'm1', 'minus'),
      ];
      const seriesTopo = solarArrayTopologyOf(parallelNodes, seriesEdges);
      const seriesCtx = resolveSolarEdgeFuseContext(
        seriesEdges[0]!,
        p1,
        p2,
        seriesTopo,
        parallelNodes,
        seriesEdges
      );
      expect(seriesCtx.status).toBe('resolved');
      if (seriesCtx.status === 'resolved') {
        expect(seriesCtx.scope).toBe('string');
        expect(seriesCtx.coldVocV).toBeCloseTo(50.93, 2);
        expect(seriesCtx.faultCurrentA).toBeCloseTo(13.89, 2);
      }
    });

    it('resolveSolarEdgeFuseContext trennt unabhängige Multi-MPPT-Arrays auf Zwischenkanten (inkl. Zweileiter) und vermeidet globalen Fallback', () => {
      // Array A: 1S 22 V über Fuse + Conduit an MPPT A (Zweileiter)
      const pvA = panel('pvA', { watts: 200, vmp: 18, voc: 22, isc: 11.7 });
      const fuseA: Node = { id: 'fuseA', type: 'fuse', position: { x: 80, y: 0 }, data: { rating: 20 } };
      const conduitA: Node = { id: 'conduitA', type: 'conduit', position: { x: 140, y: 0 }, data: {} };
      const fuseAMinus: Node = {
        id: 'fuseAM',
        type: 'fuse',
        position: { x: 80, y: 60 },
        data: { rating: 20 },
      };
      const conduitAMinus: Node = {
        id: 'conduitAM',
        type: 'conduit',
        position: { x: 140, y: 60 },
        data: {},
      };
      const mpptA = mpptNode('mpptA');

      // Array B: 4S 24 V (Kalt-Voc ≈ 111,12 V) an MPPT B
      const pvB1 = panel('pvB1', { watts: 200, vmp: 20, voc: 24, isc: 10 });
      const pvB2 = panel('pvB2', { watts: 200, vmp: 20, voc: 24, isc: 10 });
      const pvB3 = panel('pvB3', { watts: 200, vmp: 20, voc: 24, isc: 10 });
      const pvB4 = panel('pvB4', { watts: 200, vmp: 20, voc: 24, isc: 10 });
      const mpptB = mpptNode('mpptB');

      // Unverbundene Zwischenkante im Multi-MPPT-Plan
      const looseFuse: Node = { id: 'looseF', type: 'fuse', position: { x: 0, y: 300 }, data: {} };
      const looseConduit: Node = { id: 'looseC', type: 'conduit', position: { x: 60, y: 300 }, data: {} };

      const nodes = [
        pvA,
        fuseA,
        conduitA,
        fuseAMinus,
        conduitAMinus,
        mpptA,
        pvB1,
        pvB2,
        pvB3,
        pvB4,
        mpptB,
        looseFuse,
        looseConduit,
      ];
      const edges = [
        wiredEdge('a-p1', 'pvA', 'plus', 'fuseA', 'in'),
        wiredEdge('a-p2', 'fuseA', 'out', 'conduitA', 'in'),
        wiredEdge('a-p3', 'conduitA', 'out', 'mpptA', 'plus'),
        wiredEdge('a-m1', 'pvA', 'minus', 'fuseAM', 'in'),
        wiredEdge('a-m2', 'fuseAM', 'out', 'conduitAM', 'in'),
        wiredEdge('a-m3', 'conduitAM', 'out', 'mpptA', 'minus'),
        wiredEdge('b-s1', 'pvB1', 'plus', 'pvB2', 'minus'),
        wiredEdge('b-s2', 'pvB2', 'plus', 'pvB3', 'minus'),
        wiredEdge('b-s3', 'pvB3', 'plus', 'pvB4', 'minus'),
        wiredEdge('b-p', 'pvB4', 'plus', 'mpptB', 'plus'),
        wiredEdge('b-m', 'pvB1', 'minus', 'mpptB', 'minus'),
        wiredEdge('loose', 'looseF', 'out', 'looseC', 'in'),
      ];
      const topo = solarArrayTopologyOf(nodes, edges);

      // Plus- und Minus-Zwischenkanten von Array A sehen nur 1S 22 V (≈ 25,465 V) und 11,7 A
      const plusMidCtx = resolveSolarEdgeFuseContext(edges[1]!, fuseA, conduitA, topo, nodes, edges);
      expect(plusMidCtx.status).toBe('resolved');
      if (plusMidCtx.status === 'resolved') {
        expect(plusMidCtx.scope).toBe('string');
        expect(plusMidCtx.coldVocV).toBeCloseTo(25.465, 3);
        expect(plusMidCtx.faultCurrentA).toBeCloseTo(11.7, 3);
      }

      const minusMidCtx = resolveSolarEdgeFuseContext(
        edges[4]!,
        fuseAMinus,
        conduitAMinus,
        topo,
        nodes,
        edges
      );
      expect(minusMidCtx.status).toBe('resolved');
      if (minusMidCtx.status === 'resolved') {
        expect(minusMidCtx.scope).toBe('string');
        expect(minusMidCtx.coldVocV).toBeCloseTo(25.465, 3);
        expect(minusMidCtx.faultCurrentA).toBeCloseTo(11.7, 3);
      }

      // Unverbundene Zwischenkante im Multi-MPPT-Plan -> ehrlich unresolved-topology (kein Array-Fallback)
      expect(resolveSolarEdgeFuseContext(edges[11]!, looseFuse, looseConduit, topo, nodes, edges)).toEqual({
        status: 'unresolved-topology',
        coldVocV: null,
        faultCurrentA: null,
        scope: 'none',
      });
      expect(resolveSolarEdgeFuseContext(edges[11]!, looseFuse, looseConduit, topo)).toEqual({
        status: 'unresolved-topology',
        coldVocV: null,
        faultCurrentA: null,
        scope: 'none',
      });
    });

    it('resolveSolarEdgeFuseContext propagiert Regel-M-Fehler (missing-voc) über parallele speisende Strings', () => {
      const pNoVoc = panel('p1', { watts: 200, vmp: 18, isc: 11.7 });
      const pWithVoc = panel('p2', { watts: 200, vmp: 18, voc: 22, isc: 11.7 });
      const mppt = mpptNode('m1');
      const nodes = [pNoVoc, pWithVoc, mppt];
      const edges = [
        wiredEdge('par', 'p1', 'plus', 'p2', 'plus'),
        wiredEdge('feed', 'p2', 'plus', 'm1', 'plus'),
      ];
      const topo = solarArrayTopologyOf(nodes, edges);

      const ctx = resolveSolarEdgeFuseContext(edges[1]!, pWithVoc, mppt, topo, nodes, edges);
      expect(ctx).toMatchObject({
        status: 'missing-voc',
        coldVocV: null,
        scope: 'mppt',
      });
      expect(ctx.faultCurrentA).toBeCloseTo(23.4, 3);
    });
  });

  describe('Synchronisierte Solar-Edits & Leistungs-Plausibilität', () => {
    it('buildSolarElectricPatch leitet amps bei watts-Änderung aus aktiver vmp (0,1 A) ab', () => {
      expect(buildSolarElectricPatch({ watts: 175, vmp: 19.4, amps: 9.03 }, 'watts', 200)).toEqual({
        watts: 200,
        amps: 10.3,
      });
      // Legacy-voltage wird genutzt, wenn kein vmp gesetzt ist.
      expect(buildSolarElectricPatch({ watts: 150, voltage: 20, amps: 7.5 }, 'watts', 250)).toEqual({
        watts: 250,
        amps: 12.5,
      });
      // Ohne vmp/voltage greift der 18-V-Standard (wie solarAmpsForWatts).
      expect(buildSolarElectricPatch({}, 'watts', 200)).toEqual({
        watts: 200,
        amps: 11.1,
      });
    });

    it('buildSolarElectricPatch löscht Legacy-voltage bei vmp-Änderung und führt watts nach', () => {
      expect(buildSolarElectricPatch({ watts: 175, vmp: 19.4, voltage: 18, amps: 9.03 }, 'vmp', 36)).toEqual({
        vmp: 36,
        voltage: undefined,
        watts: 325,
      });
      // Ohne explizites amps bleibt watts unangetastet, Legacy-voltage wird dennoch bereinigt.
      expect(buildSolarElectricPatch({ watts: 200, voltage: 20 }, 'vmp', 36.5)).toEqual({
        vmp: 36.5,
        voltage: undefined,
      });
    });

    it('buildSolarElectricPatch führt watts bei amps-Änderung auf ganze Watt nach', () => {
      expect(buildSolarElectricPatch({ watts: 200, vmp: 36, amps: 5.6 }, 'amps', 10)).toEqual({
        amps: 10,
        watts: 360,
      });
      // Ohne explizite vmp greift der 18-V-Standard.
      expect(buildSolarElectricPatch({}, 'amps', 10)).toEqual({
        amps: 10,
        watts: 180,
      });
    });

    it('solarPowerMismatchOf meldet echte Widersprüche und ignoriert Datenblatt-Rundungen', () => {
      expect(SOLAR_POWER_MISMATCH_TOLERANCE_RATIO).toBe(0.1);

      // Echte Datenblätter und Standardwerte bleiben frei von Fehlalarmen.
      expect(hasSolarPowerMismatch(panel('p-victron', { watts: 175, vmp: 19.4, amps: 9.03 }))).toBe(false);
      expect(hasSolarPowerMismatch(panel('p-default', { watts: 200, vmp: 18, amps: 11.1 }))).toBe(false);
      expect(hasSolarPowerMismatch(panel('p-renogy', { watts: 100, vmp: 20.4, amps: 4.91 }))).toBe(false);
      // Exakte Toleranzgrenze (10 %: 90 W vs. 100 W) wird nicht gemeldet.
      expect(hasSolarPowerMismatch(panel('p-edge', { watts: 90, vmp: 20, amps: 5 }))).toBe(false);
      // Fehlende explizite amps oder watts (z. B. roofSolar) lösen keinen Befund aus.
      expect(hasSolarPowerMismatch(panel('p-no-amps', { watts: 200, vmp: 36 }))).toBe(false);
      expect(hasSolarPowerMismatch(panel('p-no-watts', { vmp: 36, amps: 10 }))).toBe(false);

      // Altplan nach Spannungsänderung ohne Leistungs-Update (175 W vs. 36 V × 9,03 A = 325,08 W).
      const mismatch = solarPowerMismatchOf(panel('p-stale', { watts: 175, vmp: 36, amps: 9.03 }));
      expect(mismatch).not.toBeNull();
      expect(Number(mismatch!.declaredWatts)).toBe(175);
      expect(Number(mismatch!.impliedWatts)).toBeCloseTo(325.08, 2);
      expect(Number(mismatch!.vmp)).toBe(36);
      expect(Number(mismatch!.amps)).toBe(9.03);
      expect(mismatch!.relativeDiff).toBeGreaterThan(SOLAR_POWER_MISMATCH_TOLERANCE_RATIO);
      expect(hasSolarPowerMismatch(panel('p-stale', { watts: 175, vmp: 36, amps: 9.03 }))).toBe(true);
    });
  });
});
