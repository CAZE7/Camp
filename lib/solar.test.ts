import { describe, it, expect } from 'vitest';
import {
  SOLAR_CABLE_ISC_FACTOR,
  SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET,
  SOLAR_DESIGN_MIN_TEMPERATURE_C,
  SOLAR_FUSE_ISC_FACTOR,
  SOLAR_ISC_IMPFALLBACK_FACTOR,
  SOLAR_STC_TEMPERATURE_C,
  SOLAR_VOC_TEMP_COEFF_PER_KELVIN,
  hasImplausibleSolarIsc,
  solarArrayTopologyOf,
  solarColdVocOf,
  solarDropBasisVoltageOf,
  solarEdgeFuseFloorOf,
  solarTempCoefficientPerKelvin,
  solarDesignCurrentOf,
  solarFuseFloorOf,
  solarImpOf,
  solarIscOf,
  solarOperatingImpOf,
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
  });
});
