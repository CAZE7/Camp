import { describe, it, expect } from 'vitest';
import {
  applyFuseSizes,
  applyFuseTypes,
  cumulativeDropAt,
  markInfeasibleSizing,
  modelCurrentOf,
  relevantCumulativeDrop,
  sizeAcEdges,
  sizeDcEdges,
} from './sizing';
import { performAutoWiring } from '../autoWire';
import { edgeCrossSection, edgeVoltageDrop, type CableEdge } from './primitives';
import { VDE_SIZES } from '../electrical';
import { amps, meters, mm2, volts } from '../units';
import { verifyPlan } from '../verify/pipeline';
import type { Node } from '../domain/graph';

const n = (id: string, type: string, data: Record<string, unknown>): Node => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data,
});

const solarEdge = (id: string, length: number): CableEdge => ({
  id,
  source: 's1',
  target: 'm1',
  sourceHandle: 'plus',
  targetHandle: 'plus',
  data: { length, edgeDomain: 'Solar' },
});

/**
 * sizeDcEdges dimensioniert Solar-Zuleitungen (Panel → MPPT) gegen das
 * MPP-Spannungsbudget (18 V, AUDIT ELE-007) statt gegen 12,8 V — diese Tests
 * pinnen das Budget an Kanten, deren Querschnitt je nach Basis unterschiedlich
 * ausfällt.
 */
describe('AUDIT ELE-007 — Solar-Dimensionierung auf MPP-Basis', () => {
  it('8 m Panelleitung 200 W: 25 mm² auf 18-V-Basis bei 70 °C (12,8 V hätte 35 mm² erzwungen)', () => {
    const nodes = [n('s1', 'solar', { watts: 200 }), n('m1', 'mpptController', { amps: 30 })];
    const edges = [solarEdge('e1', 8)];
    // Auslegungsstrom 1,56 × Isc ≈ 17,4 A; erlaubter Kanten-Drop
    // 2 % × 18 V = 0,36 V → A = 17,4 × 16 m / (47,76 × 0,36) ≈ 16,2 mm² → 25 mm².
    sizeDcEdges(edges, nodes, edges, volts(12.8));
    expect(edges[0]!.data?.crossSection).toBe(25);
    expect(edges[0]!.data?.dropWarning).toBe(false);
  });

  it('30 m Panelleitung: 70 mm² auf 18-V-Basis bei 70 °C (12,8 V läge über der 70-mm²-Decke)', () => {
    const nodes = [n('s1', 'solar', { watts: 200 }), n('m1', 'mpptController', { amps: 30 })];
    const edges = [solarEdge('e1', 30)];
    // A = 17,4 × 60 m / (47,76 × 0,36 V) ≈ 60,7 mm² → 70 mm².
    // Auf 12,8-V-Basis wäre A ≈ 85,4 mm² → Deckel gerissen: dieser Fall
    // diskriminiert also direkt die Bewertungsbasis.
    sizeDcEdges(edges, nodes, edges, volts(12.8));
    expect(edges[0]!.data?.crossSection).toBe(70);
    // dropWarning markiert nur Lastketten (Verbraucher/Wechselrichter) — ein
    // reiner Panel-Plan setzt das Flag zurück statt es zu missbrauchen.
    expect(edges[0]!.data?.dropWarning).toBe(false);
  });

  it('2s-Solarstring (2 × 19,4 V = 38,8 V) dimensioniert deutlich schlanker als auf 18-V-Basis', () => {
    const nodes = [
      n('s1', 'solar', { watts: 175, vmp: 19.4, isc: 9.89 }),
      n('s2', 'solar', { watts: 175, vmp: 19.4, isc: 9.89 }),
      n('m1', 'mpptController', { amps: 50, maxPvVoltage: 100, maxPvIsc: 60 }),
    ];
    const seriesEdge: CableEdge = {
      id: 'e-series',
      source: 's1',
      target: 's2',
      sourceHandle: 'plus',
      targetHandle: 'minus',
      data: { length: 1, edgeDomain: 'Solar' },
    };
    const mpptEdge: CableEdge = {
      id: 'e-mppt',
      source: 's2',
      target: 'm1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 8, edgeDomain: 'Solar' },
    };
    const edges = [seriesEdge, mpptEdge];
    // Designstrom = 1,25 × 9,89 A = 12,3625 A; 2 % × 38,8 V = 0,776 V.
    // A = 12,3625 × 16 m / (58 × 0,776 V) ≈ 4,39 mm² → 6 mm² (auf 18-V-Basis wären es 10 mm²).
    sizeDcEdges(edges, nodes, edges, volts(25.6));
    expect(mpptEdge.data?.crossSection).toBe(6);
    expect(mpptEdge.data?.dropWarning).toBe(false);
  });
});

describe('AUDIT DOM-002 — applyFuseTypes: Bauform nach Abschaltvermögen', () => {
  const battery = (data: Record<string, unknown>, id = 'b1'): Node => ({
    id,
    type: 'battery',
    position: { x: 0, y: 0 },
    data: { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4', ...data },
  });
  const fusedEdge = (fuseSize: number, extra: Record<string, unknown> = {}): CableEdge => ({
    id: 'e1',
    source: 'b1',
    target: 'bus1',
    sourceHandle: 'plus',
    targetHandle: 'plus',
    data: { fuseSize, crossSection: 35, edgeDomain: 'DC_12V', ...extra },
  });
  const nodes = [battery({}), n('bus1', 'busbar', {})];

  it('100-Ah-LiFePO4 (Ik ≈ 4,3 kA) → ANL (6 kA), nicht MRBF (10 kA)', () => {
    const edges = [fusedEdge(100)];
    applyFuseTypes(edges, nodes, 12.8);
    // Politik „kleinstes Abschaltvermögen ≥ Ik": kürzester Lichtbogen beim
    // Abschalten. MEGA 2 kA ist zu klein; ANL 6 kA trägt 4,27 kA → ANL.
    // MRBF (10 kA @12 V) wäre Überdimensionierung — erst >6 kA nötig.
    expect(edges[0]!.data?.fuseType).toBe('anl');
  });

  it('zwei Blöcke parallel (Ik ≈ 8,5 kA) → MRBF; drei (≈12,8 kA) → Class T', () => {
    const parallel = { bankId: 'house', bankTopology: 'parallel' };
    const three = [
      battery(parallel, 'b1'),
      battery(parallel, 'b2'),
      battery(parallel, 'b3'),
      n('bus1', 'busbar', {}),
    ];
    const two = [battery(parallel, 'b1'), battery(parallel, 'b2'), n('bus1', 'busbar', {})];
    const edges = [fusedEdge(150)];
    applyFuseTypes(edges, two, 12.8);
    // ≈8,5 kA > ANL 6 kA → MRBF (10 kA @12 V) ist hier die kleinste tragende.
    expect(edges[0]!.data?.fuseType).toBe('mrbf');
    const edges3 = [fusedEdge(150)];
    applyFuseTypes(edges3, three, 12.8); // ≈12,8 kA > 10 kA
    expect(edges3[0]!.data?.fuseType).toBe('classT');
  });

  it('24-V-Bank: MRBF fällt auf 5 kA — mittlere Ik landet bei ANL (6 kA), hohe bei Class T', () => {
    const bank24 = [
      battery({ capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 25.6 }),
      n('bus1', 'busbar', {}),
    ];
    // Ri = 3 mΩ × 100/200 = 1,5 mΩ → Ik = 25,6/0,0015 ≈ 17 kA > Class-T-Deckel ist
    // Modellgrenze? Nein: 17 kA < 20 kA → Class T, MRBF/ANL wären falsch.
    const edges = [fusedEdge(150)];
    applyFuseTypes(edges, bank24, 25.6);
    expect(edges[0]!.data?.fuseType).toBe('classT');
  });

  it('geringe Bank (kleine AGM, Ik < 2 kA) → MEGA als kleinste tragende Bauform ab 31 A', () => {
    const small = [battery({ capacity: 30, chemistry: 'AGM' }), n('bus1', 'busbar', {})];
    // Ri = 5 mΩ × 100/30 = 16,7 mΩ → Ik ≈ 12,8/0,0167 ≈ 768 A (< 1 kA)
    const edges = [fusedEdge(60)];
    applyFuseTypes(edges, small, 12.8);
    expect(edges[0]!.data?.fuseType).toBe('mega'); // über 30 A Nennstrom kein ATO
  });

  it('Zweig ≤ 30 A darf ATO bekommen, wenn die Bank-Ik klein genug ist', () => {
    const small = [battery({ capacity: 30, chemistry: 'AGM' }), n('bus1', 'busbar', {})];
    const edges = [fusedEdge(10)];
    applyFuseTypes(edges, small, 12.8);
    expect(edges[0]!.data?.fuseType).toBe('ato');
  });

  it('Nutzer-Einträge bleiben unangetastet; AC-Kanten bekommen keine DC-Bauform', () => {
    const keep: CableEdge = {
      id: 'e2',
      source: 'b1',
      target: 'bus1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { fuseSize: 100, crossSection: 35, edgeDomain: 'DC_12V', fuseType: 'anl' },
    };
    const ac: CableEdge = {
      id: 'e3',
      source: 'sp',
      target: 'i1',
      sourceHandle: 'acIn',
      targetHandle: 'acIn',
      data: { fuseSize: 16, crossSection: 2.5, edgeDomain: 'AC_230V' },
    };
    applyFuseTypes([keep, ac], nodes, 12.8);
    expect(keep.data?.fuseType).toBe('anl');
    expect(ac.data?.fuseType).toBeUndefined();
  });

  it('ohne schätzbare Bank wird die Bauform ehrlich nicht erfunden', () => {
    const weak = [
      { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: {} } as Node,
      n('bus1', 'busbar', {}),
    ];
    const edges = [fusedEdge(100)];
    applyFuseTypes(edges, weak, 12.8);
    expect(edges[0]!.data?.fuseType).toBeUndefined();
  });

  it('48-V-Bank (4s 51,2 V 100 Ah): überspringt 32-V-Bauformen, lehnt 15-A-MRBF ab und wählt MRBF (≥30 A, ≤2 kA) bzw. Class T (>2 kA)', () => {
    // 4 × 12,8 V 100 Ah @ 4 mΩ in Reihe → U = 51,2 V, Ri = 16 mΩ, Bank-Ik = 3200 A
    const series48 = {
      capacity: 100,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      internalResistance: 4,
      bankId: 'house-48v',
      bankTopology: 'series',
    };
    const bank48Nodes = [
      battery(series48, 'b1'),
      battery(series48, 'b2'),
      battery(series48, 'b3'),
      battery(series48, 'b4'),
      n('bus1', 'busbar', {}),
    ];
    // Hauptkabel am Pol (fuseOffset = 0): Ik = 3200 A > 2000 A → Class T (nie ANL/MEGA)
    const mainEdge = fusedEdge(100, { crossSection: 35, fuseOffset: 0 });
    // 30-A-Abzweig mit Leitungsdämpfung (2,5 mm², 1 m → Ik ≈ 1719 A ≤ 2000 A) → MRBF (ab 30 A im Katalog)
    const branch30Edge = fusedEdge(30, { id: 'e-30', crossSection: 2.5, fuseOffset: 1 });
    // 15-A-Abzweig: MRBF beginnt erst bei 30 A, ATO/ANL nur bis 32 V → ehrlich ungesetzt
    const branch15Edge = fusedEdge(15, { id: 'e-15', crossSection: 2.5, fuseOffset: 1 });
    applyFuseTypes([mainEdge, branch30Edge, branch15Edge], bank48Nodes, 51.2);
    expect(mainEdge.data?.fuseType).toBe('classT');
    expect(branch30Edge.data?.fuseType).toBe('mrbf');
    expect(branch15Edge.data?.fuseType).toBeUndefined();
  });

  it('lehnt nicht existierende 5-A- und 10-A-ANL-Zuweisungen ab und lässt fuseType ehrlich ungesetzt', () => {
    // 100-Ah-LiFePO4 (Ik ≈ 4,27 kA): ATO (1 kA) reicht nicht, ANL/MRBF/Class T
    // existieren nicht bei 5 A / 10 A → fuseType bleibt undefined statt ANL/Class T.
    const edge5 = fusedEdge(5, { crossSection: 1.5 });
    const edge10 = fusedEdge(10, { crossSection: 1.5 });
    applyFuseTypes([edge5, edge10], nodes, 12.8);
    expect(edge5.data?.fuseType).toBeUndefined();
    expect(edge10.data?.fuseType).toBeUndefined();
  });

  it('wählt für 2S–4S Solar-PV-Strings (> 32 V, 1–30 A) gPV (10×38 mm) und lässt > 30 A ehrlich ungesetzt (Regel M)', () => {
    // 2s-String aus je 40 V Voc → bei -20 °C Kalt-Voc ≈ 92,6 V (> 32 V ANL, > 58 V MRBF)
    const pvNodes = [
      battery({}),
      n('s1', 'solar', { watts: 200, vmp: 34, voc: 40, isc: 9 }),
      n('s2', 'solar', { watts: 200, vmp: 34, voc: 40, isc: 9 }),
      n('m1', 'mpptController', { amps: 40, maxPvVoltage: 150, maxPvIsc: 30 }),
    ];
    const seriesEdge: CableEdge = {
      id: 'e-pv-series',
      source: 's1',
      target: 's2',
      sourceHandle: 'plus',
      targetHandle: 'minus',
      data: { length: 1, edgeDomain: 'Solar' },
    };
    const pvFeedEdge: CableEdge = {
      id: 'e-pv-feed',
      source: 's2',
      target: 'm1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 5, crossSection: 6, fuseSize: 15, edgeDomain: 'Solar' },
    };
    applyFuseTypes([pvFeedEdge], pvNodes, 12.8, [seriesEdge, pvFeedEdge]);
    // 90 V DC bei 15 A → IEC 60269-6 gPV (nie 32-V-ATO/ANL)
    expect(pvFeedEdge.data?.fuseType).toBe('gpv');

    // 2S (≈51 V Kalt-Voc, 20 A), 3S (≈76 V, 20 A) und 4S (≈102 V, 25 A) → jeweils gpv
    for (const { count, fuseSize } of [
      { count: 2, fuseSize: 20 },
      { count: 3, fuseSize: 20 },
      { count: 4, fuseSize: 25 },
    ]) {
      const panels = Array.from({ length: count }, (_, idx) =>
        n(`p${idx + 1}`, 'solar', { watts: 120, vmp: 18, voc: 22, isc: 7.5 })
      );
      const mppt = n('mppt', 'mpptController', { amps: 50, maxPvVoltage: 150, maxPvIsc: 35 });
      const chainEdges: CableEdge[] = [];
      for (let i = 0; i < count - 1; i++) {
        chainEdges.push({
          id: `e-chain-${i}`,
          source: `p${i + 1}`,
          target: `p${i + 2}`,
          sourceHandle: 'plus',
          targetHandle: 'minus',
          data: { length: 1, edgeDomain: 'Solar' },
        });
      }
      const feed: CableEdge = {
        id: `e-feed-${count}s`,
        source: `p${count}`,
        target: 'mppt',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 4, crossSection: 6, fuseSize, edgeDomain: 'Solar' },
      };
      applyFuseTypes([feed], [battery({}), ...panels, mppt], 12.8, [...chainEdges, feed]);
      expect(feed.data?.fuseType, `${count}S Solar (${fuseSize} A)`).toBe('gpv');
    }

    // Regel M: Solar-String > 30 A (z. B. 35 A bei ~92 V Kalt-Voc) → keine passende Katalogbauform → undefined
    const highCurrentPvFeed: CableEdge = {
      id: 'e-pv-feed-35a',
      source: 's2',
      target: 'm1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 5, crossSection: 10, fuseSize: 35, edgeDomain: 'Solar' },
    };
    applyFuseTypes([highCurrentPvFeed], pvNodes, 12.8, [seriesEdge, highCurrentPvFeed]);
    expect(highCurrentPvFeed.data?.fuseType).toBeUndefined();
  });
});

describe('Sicherungs-Machbarkeit (AC) & gepaarte sensible DC-Rückleiter', () => {
  it('sizeAcEdges hebt 2500-W-AC-Last (10,87 A) auf ≥2,5 mm² mit 15/16-A-Sicherung an und vermeidet AMP-001', () => {
    const nodes: Node[] = [
      n('inv1', 'inverter', { label: 'Wechselrichter', watts: 3000, continuousPower: 3000 }),
      n('c230', 'consumer230v', { label: 'Wasserkocher', watts: 2500 }),
    ];
    const acEdge: CableEdge = {
      id: 'e-ac-2500',
      source: 'inv1',
      target: 'c230',
      sourceHandle: 'acOut',
      targetHandle: 'acIn',
      data: { length: 2, edgeDomain: 'AC_230V' },
    };
    sizeAcEdges([acEdge], nodes);
    expect(acEdge.data?.crossSection).toBeGreaterThanOrEqual(2.5);
    expect([15, 16]).toContain(acEdge.data?.fuseSize);
    expect(acEdge.data?.fuseWarning).toBeUndefined();

    const report = verifyPlan({ nodes, edges: [acEdge] });
    const amp001Violations = report.events.filter(
      (ev) => ev.ruleId === 'AMP-001-ib-in-iz' && ev.kind === 'VIOLATION'
    );
    expect(amp001Violations).toEqual([]);
  });

  it('sizeAcEdges setzt fuseWarning = true auf Referenz- und Custom-Pfad, wenn kein Querschnitt bis 185 mm² machbar ist', () => {
    // 50 kW @ 230 V ≈ 217,4 A > maxFuse(185 mm²) = 200 A
    const nodes: Node[] = [
      n('inv1', 'inverter', { watts: 50000, continuousPower: 50000 }),
      n('c230', 'consumer230v', { watts: 50000 }),
    ];
    const refEdge: CableEdge = {
      id: 'e-ac-over-ref',
      source: 'inv1',
      target: 'c230',
      sourceHandle: 'acOut',
      targetHandle: 'acIn',
      data: { length: 2, edgeDomain: 'AC_230V' },
    };
    sizeAcEdges([refEdge], nodes);
    expect(refEdge.data?.fuseWarning).toBe(true);

    const customEdge: CableEdge = {
      id: 'e-ac-over-custom',
      source: 'inv1',
      target: 'c230',
      sourceHandle: 'acOut',
      targetHandle: 'acIn',
      data: { length: 2, edgeDomain: 'AC_230V', installationCondition: 'engine-bay' },
    };
    sizeAcEdges([customEdge], nodes);
    expect(customEdge.data?.fuseWarning).toBe(true);
  });

  it('sizeDcEdges dimensioniert eine sensible 180-W-Standheizung mit 1-%-Budget und symmetrischen Plus-/Minus-Querschnitten', () => {
    const nodes: Node[] = [
      n('bat', 'battery', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      n('busP', 'busbar', { label: 'Plus-Schiene' }),
      n('busM', 'busbar', { label: 'Minus-Schiene' }),
      n('fb', 'fuse', { label: 'Sicherungskasten' }),
      n('heater', 'consumer', { label: 'Diesel-Standheizung', watts: 180, loadClass: 'sensitive' }),
    ];
    const edges: CableEdge[] = [
      dcEdge('e-bat-busP', 'bat', 'busP', 0.3),
      dcEdge('e-busP-fb', 'busP', 'fb', 0.5),
      dcEdge('e-fb-heater', 'fb', 'heater', 3),
      minusEdge('e-bat-busM', 'bat', 'busM', 0.3),
      minusEdge('e-busM-heater', 'busM', 'heater', 3),
    ];

    sizeDcEdges(edges, nodes, edges, volts(12.8));

    const plusBranch = edges.find((e) => e.id === 'e-fb-heater')!;
    const minusBranch = edges.find((e) => e.id === 'e-busM-heater')!;
    // 180 W / 12,8 V = 14,06 A über 3 m bei 1-%-Budget (0,128 V) → ≥ 16 mm² (3 % hätte 6 mm² erlaubt)
    expect(plusBranch.data?.crossSection).toBeGreaterThanOrEqual(16);
    expect(minusBranch.data?.crossSection).toBe(plusBranch.data?.crossSection);
  });
});

const dcEdge = (
  id: string,
  source: string,
  target: string,
  length: number,
  extra: Record<string, unknown> = {}
): CableEdge => ({
  id,
  source,
  target,
  sourceHandle: 'plus',
  targetHandle: 'plus',
  data: { length, edgeDomain: 'DC_12V', ...extra },
});

const minusEdge = (
  id: string,
  source: string,
  target: string,
  length: number,
  extra: Record<string, unknown> = {}
): CableEdge => ({
  id,
  source,
  target,
  sourceHandle: 'minus',
  targetHandle: 'minus',
  data: { length, edgeDomain: 'DC_12V', ...extra },
});

describe('Indexierte DC-Dimensionierung — Diamanten, Zyklen, Selektivität & Skalierung', () => {
  it('Diamant-Graph: berechnet exakten Maximal-Spannungsfall ohne Visited-Verlust und räumt visited auf', () => {
    // bat -> rootBus -> {branchA (kurz), branchB (lang)} -> load
    const nodes: Node[] = [
      n('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      n('rootBus', 'busbar', {}),
      n('branchA', 'busbar', {}),
      n('branchB', 'busbar', {}),
      n('load', 'consumer', { watts: 128 }), // 10 A @ 12.8 V
    ];
    const edges: CableEdge[] = [
      dcEdge('e-root', 'bat', 'rootBus', 1, { crossSection: 6 }),
      dcEdge('e-a1', 'rootBus', 'branchA', 1, { crossSection: 6 }),
      dcEdge('e-a2', 'branchA', 'load', 1, { crossSection: 6 }),
      dcEdge('e-b1', 'rootBus', 'branchB', 4, { crossSection: 2.5 }),
      dcEdge('e-b2', 'branchB', 'load', 4, { crossSection: 2.5 }),
      minusEdge('m-ret', 'bat', 'load', 1, { crossSection: 6 }),
    ];
    const nodeMap = new Map(nodes.map((node) => [node.id, node]));
    const visited = new Set<string>();

    const drop = cumulativeDropAt('load', nodeMap, edges, nodes, volts(12.8), visited);
    expect(visited.size).toBe(0);
    expect(drop.hasSupplyPath).toBe(true);

    const dropOf = (id: string, len: number, cs: number) =>
      edgeVoltageDrop(
        modelCurrentOf(nodes, edges, id),
        meters(len),
        edgeCrossSection({ ...dcEdge(id, 'a', 'b', len, { crossSection: cs }) })
      );
    const pathA = dropOf('e-root', 1, 6) + dropOf('e-a1', 1, 6) + dropOf('e-a2', 1, 6);
    const pathB = dropOf('e-root', 1, 6) + dropOf('e-b1', 4, 2.5) + dropOf('e-b2', 4, 2.5);
    const pathMinus = dropOf('m-ret', 1, 6);
    const expectedMax = Math.max(pathA, pathB, pathMinus);

    expect(drop.supply).toBeCloseTo(expectedMax, 6);
    expect(relevantCumulativeDrop('load', nodeMap, edges, nodes, volts(12.8))).toBeCloseTo(expectedMax, 6);

    // sizeDcEdges bringt beide Diamant-Pfade unter das 3-%-Budget (0,384 V)
    sizeDcEdges(edges, nodes, edges, volts(12.8), nodeMap);
    expect(relevantCumulativeDrop('load', nodeMap, edges, nodes, volts(12.8))).toBeLessThanOrEqual(
      12.8 * 0.03 + 1e-9
    );
  });

  it('Zyklischer Graph: bricht sauber mit NO_DROP ab und vergiftet den Memo-Cache nicht für andere Einstiegspunkte', () => {
    // bat -> busA -> busB -> busA (Zyklus) und busB -> load
    const nodes: Node[] = [
      n('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      n('busA', 'busbar', {}),
      n('busB', 'busbar', {}),
      n('load', 'consumer', { watts: 128 }),
    ];
    const edges: CableEdge[] = [
      dcEdge('e-bat-a', 'bat', 'busA', 2, { crossSection: 2.5 }),
      dcEdge('e-a-b', 'busA', 'busB', 3, { crossSection: 2.5 }),
      dcEdge('e-b-a', 'busB', 'busA', 3, { crossSection: 2.5 }),
      dcEdge('e-b-load', 'busB', 'load', 2, { crossSection: 2.5 }),
    ];
    const nodeMap = new Map(nodes.map((node) => [node.id, node]));

    // Einstieg über busA und busB direkt muss konsistent und ohne Endlosschleife laufen
    const fromA = cumulativeDropAt('busA', nodeMap, edges, nodes, volts(12.8), new Set());
    const fromB = cumulativeDropAt('busB', nodeMap, edges, nodes, volts(12.8), new Set());
    expect(fromA.hasSupplyPath).toBe(true);
    expect(fromB.hasSupplyPath).toBe(true);
    expect(fromB.supply).toBeGreaterThanOrEqual(fromA.supply);

    // sizeDcEdges nutzt internen Memo-Cache über mehrere Knoten hinweg —
    // Zyklus-Pfade dürfen dabei weder crashen noch falsche Cache-Einträge hinterlassen.
    expect(() => sizeDcEdges(edges, nodes, edges, volts(12.8), nodeMap)).not.toThrow();
    const afterSizeLoad = relevantCumulativeDrop('load', nodeMap, edges, nodes, volts(12.8));
    expect(afterSizeLoad).toBeLessThanOrEqual(12.8 * 0.03 + 1e-9);
    for (const edge of edges) {
      expect(VDE_SIZES).toContain(edge.data?.crossSection);
    }
  });

  it('Mehrstufige Selektivität in applyFuseSizes: propagiert 1,6× über mehrere Verteilerstufen und schont Ladezweige', () => {
    // bat -> bus1 -> bus2 -> fuse1 -> load (35 A) + mppt -> bus1 (Ladezweig bleibt unberührt)
    const nodes: Node[] = [
      n('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      n('bus1', 'busbar', {}),
      n('bus2', 'busbar', {}),
      n('fuse1', 'fuse', {}),
      n('mppt', 'mpptController', { amps: 15 }),
      n('load', 'consumer', { watts: 384 }), // 30 A @ 12.8 V
    ];
    const edges: CableEdge[] = [
      dcEdge('e-bat-bus1', 'bat', 'bus1', 0.5, { crossSection: 10 }),
      dcEdge('e-bus1-bus2', 'bus1', 'bus2', 0.5, { crossSection: 10 }),
      dcEdge('e-bus2-fuse1', 'bus2', 'fuse1', 0.5, { crossSection: 10 }),
      dcEdge('e-fuse1-load', 'fuse1', 'load', 1, { crossSection: 10 }),
      dcEdge('e-mppt-bus1', 'mppt', 'bus1', 1, { crossSection: 4 }),
      minusEdge('m-ret', 'bat', 'load', 1, { crossSection: 10 }),
    ];
    const nodeMap = new Map(nodes.map((node) => [node.id, node]));

    sizeDcEdges(edges, nodes, edges, volts(12.8), nodeMap);
    applyFuseSizes(edges, nodes, volts(12.8), nodeMap, edges);

    const fuseOf = (id: string) => Number(edges.find((e) => e.id === id)?.data?.fuseSize ?? 0);
    const loadFuse = fuseOf('e-fuse1-load');
    const bus2Fuse = fuseOf('e-bus2-fuse1');
    const bus1Fuse = fuseOf('e-bus1-bus2');
    const mainFuse = fuseOf('e-bat-bus1');
    const mpptFuse = fuseOf('e-mppt-bus1');

    expect(loadFuse).toBeGreaterThanOrEqual(30);
    expect(bus2Fuse).toBeGreaterThanOrEqual(loadFuse * 1.6);
    expect(bus1Fuse).toBeGreaterThanOrEqual(bus2Fuse);
    expect(mainFuse).toBeGreaterThanOrEqual(bus1Fuse);
    // Ladezweig (MPPT → bus1) wird nicht als vorgelagerte Hauptsicherung angehoben
    expect(mpptFuse).toBeLessThan(mainFuse);
    // Minus-Rückleitung erhält keine Sicherung
    expect(edges.find((e) => e.id === 'm-ret')?.data?.fuseSize).toBeUndefined();
  });

  it('Großer DC-Plan (40 Verbraucher über 2 Verteiler): VDE-konform, selektiv und idempotent', () => {
    const nodes: Node[] = [
      n('bat', 'battery', { capacity: 300, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      n('busPlus', 'busbar', {}),
      n('busMinus', 'busbar', {}),
      n('fuseA', 'fuse', {}),
      n('fuseB', 'fuse', {}),
    ];
    const edges: CableEdge[] = [
      dcEdge('e-bat-bus', 'bat', 'busPlus', 0.3),
      dcEdge('e-bus-fuseA', 'busPlus', 'fuseA', 1),
      dcEdge('e-bus-fuseB', 'busPlus', 'fuseB', 1),
      minusEdge('m-bat-bus', 'bat', 'busMinus', 0.3),
    ];
    for (let i = 0; i < 40; i++) {
      const cid = `c-${i}`;
      const fuseId = i < 20 ? 'fuseA' : 'fuseB';
      nodes.push(n(cid, 'consumer', { watts: 12 + (i % 4) * 6 }));
      edges.push(dcEdge(`ep-${i}`, fuseId, cid, 2 + (i % 3)));
      edges.push(minusEdge(`em-${i}`, 'busMinus', cid, 2 + (i % 3)));
    }
    const nodeMap = new Map(nodes.map((node) => [node.id, node]));

    sizeDcEdges(edges, nodes, edges, volts(12.8), nodeMap);
    applyFuseSizes(edges, nodes, volts(12.8), nodeMap, edges);

    const snapshot = edges.map((e) => ({
      id: e.id,
      cs: e.data?.crossSection,
      fuse: e.data?.fuseSize,
      dropWarning: e.data?.dropWarning,
    }));

    for (const edge of edges) {
      expect(VDE_SIZES).toContain(edge.data?.crossSection);
      expect(edge.data?.dropWarning).toBe(false);
    }
    for (const node of nodes) {
      if (node.type === 'consumer') {
        expect(relevantCumulativeDrop(node.id, nodeMap, edges, nodes, volts(12.8))).toBeLessThanOrEqual(
          12.8 * 0.03 + 1e-9
        );
      }
    }

    // Zweiter Durchlauf ist strikt idempotent
    sizeDcEdges(edges, nodes, edges, volts(12.8), nodeMap);
    applyFuseSizes(edges, nodes, volts(12.8), nodeMap, edges);
    const snapshot2 = edges.map((e) => ({
      id: e.id,
      cs: e.data?.crossSection,
      fuse: e.data?.fuseSize,
      dropWarning: e.data?.dropWarning,
    }));
    expect(snapshot2).toEqual(snapshot);
  });
});

describe('Regressionen: Derated AC-Sizing, Solar-1,56×Isc-Warnung und >70-mm²-Schutz', () => {
  it('sizeAcEdges dimensioniert 16-A-Landstrom im Motorraum (60 °C) auf 6 mm² statt 2,5 mm²', () => {
    const nodes: Node[] = [
      n('shore', 'shorePower', { rating: 16 }),
      n('load', 'consumer230v', { watts: 1000 }),
    ];
    const edge: CableEdge = {
      id: 'ac-engine',
      source: 'shore',
      target: 'load',
      sourceHandle: 'ac',
      targetHandle: 'ac',
      data: { edgeDomain: 'AC_230V', length: 2, crossSection: 1.5, installationCondition: 'engine-bay' },
    };

    sizeAcEdges([edge], nodes);

    // 2,5 mm² hat bei 60 °C / PVC nur I_z = 11,5 A (maxFuse 10 A), 4 mm² nur 15 A (maxFuse 15 A);
    // erst 6 mm² (I_z = 19 A, maxFuse 16 A) trägt den 16-A-Landstromschutzschalter.
    expect(edge.data?.crossSection).toBe(6);
    expect(edge.data?.fuseSize).toBe(16);
    expect(edge.data?.fuseWarning).toBe(false);
  });

  it('markInfeasibleSizing erhält Solar-1,56×Isc-fuseWarning auf Plus-Leitungen', () => {
    const nodes: Node[] = [
      n('s1', 'solar', { watts: 200, isc: 10 }), // 1,56 × 10 A = 15,6 A > maxFuse(1,5 mm²) = 10 A
      n('m1', 'mpptController', { amps: 30 }),
    ];
    const edge: CableEdge = {
      id: 'solar-plus',
      source: 's1',
      target: 'm1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { edgeDomain: 'Solar', length: 2, crossSection: 1.5 },
    };

    markInfeasibleSizing([edge], nodes, volts(12.8), [edge]);

    expect(edge.data?.fuseWarning).toBe(true);
  });

  it('markInfeasibleSizing crasht nicht mit RangeError bei importierten 240-mm²-Leitungen', () => {
    const nodes: Node[] = [
      n('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      n('load', 'consumer', { watts: 600 }), // ~50 A
    ];
    const plus240 = dcEdge('e-plus-240', 'bat', 'load', 1, {
      crossSection: 240,
      installationCondition: 'engine-bay',
    });
    const minus240 = minusEdge('e-minus-240', 'load', 'bat', 1, {
      crossSection: 240,
      installationCondition: 'engine-bay',
    });
    const edges = [plus240, minus240];

    expect(() => markInfeasibleSizing(edges, nodes, volts(12.8), edges)).not.toThrow();
    expect(plus240.data?.fuseWarning).toBe(false);
    expect(minus240.data?.fuseWarning).toBe(false);
  });

  it('markInfeasibleSizing setzt fuseWarning = true, wenn I_z < 5 A (maxFuse = 0)', () => {
    const nodes: Node[] = [
      n('bat', 'battery', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      n('load', 'consumer', { watts: 24 }), // ~2 A
    ];
    const harsh = dcEdge('e-harsh', 'bat', 'load', 1, {
      crossSection: 1.5,
      installationCondition: 'custom',
      ambientC: 65,
      bundledCircuits: 4,
      cableInsulation: 'FLRY-B',
    });

    markInfeasibleSizing([harsh], nodes, volts(12.8), [harsh]);

    expect(harsh.data?.fuseWarning).toBe(true);
  });

  it('sizeDcEdges löst tiefe Spannungsfall-Ketten per Nacherschleife auf und setzt dropWarning bei unlösbarem Pfad', () => {
    // 1) Unrealisierbarer Pfad (100 m @ 100 A -> selbst MAX_CROSS_SECTION reißt 3-%-Limit) -> dropWarning = true
    const nodes: Node[] = [
      n('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      n('bb', 'busbar', { rating: 250, role: 'positive' }),
      n('load', 'consumer', { watts: 1200 }), // 100 A @ 12 V
    ];
    const e1 = dcEdge('e1', 'bat', 'bb', 50, { crossSection: 10 });
    const e2 = dcEdge('e2', 'bb', 'load', 50, { crossSection: 10 });
    const em = minusEdge('em', 'load', 'bat', 50, { crossSection: 10 });
    sizeDcEdges([e1, e2, em], nodes, [e1, e2, em], volts(12.8));
    expect(e1.data?.crossSection).toBeGreaterThanOrEqual(70);
    expect(e2.data?.crossSection).toBeGreaterThanOrEqual(70);
    expect(e1.data?.dropWarning).toBe(true);
    expect(e2.data?.dropWarning).toBe(true);

    // 2) Übergrößer Nutzerquerschnitt (> MAX_CROSS_SECTION) bleibt erhalten
    const big = dcEdge('e-big', 'bat', 'load', 1, { crossSection: 240 });
    sizeDcEdges([big], nodes, [big], volts(12.8));
    expect(big.data?.crossSection).toBe(240);
  });

  it('applyFuseSizes deckt mainSwitch-Synchronisierung, fusedBusbar-Slots, Nicht-Norm-Querschnitt, Selektivitäts-Anhebung und gepaarte Minus-Rückleiter ab', () => {
    const nodes: Node[] = [
      n('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      n('sw', 'mainSwitch', { rating: 250 }),
      n('shunt', 'shunt', { rating: 500 }),
      n('fb', 'fusedBusbar', {
        rating: 400,
        slot1Rating: 40,
        slot1FuseType: 'midi',
        slot1MaxVoltageV: 32,
        slot1BreakingCapacityA: 2000,
        slot2Rating: 10,
        slot2FuseType: 'ato',
      }),
      n('load1', 'consumer', { watts: 240 }), // 20 A
      n('load2', 'consumer', { watts: 240 }), // 20 A (> slot2Rating 10 A -> fuseWarning!)
    ];
    const eBatSw = dcEdge('e-bat-sw', 'bat', 'sw', 0.5, { crossSection: 35, fuseSize: 20 });
    const eSwFb: CableEdge = {
      id: 'e-sw-fb',
      source: 'sw',
      target: 'fb',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 3, fuseSize: 50, fuseType: 'mega' },
    };
    const eBatShunt: CableEdge = {
      id: 'e-bat-shunt',
      source: 'bat',
      target: 'shunt',
      sourceHandle: 'minus',
      targetHandle: 'minus',
      data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 1.5 },
    };
    const eShuntFb: CableEdge = {
      id: 'e-shunt-fb',
      source: 'shunt',
      target: 'fb',
      sourceHandle: 'minus',
      targetHandle: 'minus',
      data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 1.5 },
    };
    const eSlot1: CableEdge = {
      id: 'e-slot1',
      source: 'fb',
      target: 'load1',
      sourceHandle: 'slot-1-plus',
      targetHandle: 'plus',
      data: {
        edgeDomain: 'DC_12V',
        length: 1,
        crossSection: 6,
        fuseSize: 99,
        fuseType: 'ato',
        fuseMaxVoltageV: 32,
        fuseBreakingCapacity: 1000,
      },
    };
    const eSlot1Minus: CableEdge = {
      id: 'e-slot1-m',
      source: 'fb',
      target: 'load1',
      sourceHandle: 'slot-1-minus',
      targetHandle: 'minus',
      data: { edgeDomain: 'DC_12V', length: 1, crossSection: 1.5 },
    };
    const eSlot2: CableEdge = {
      id: 'e-slot2',
      source: 'fb',
      target: 'load2',
      sourceHandle: 'slot-2-plus',
      targetHandle: 'plus',
      data: { edgeDomain: 'DC_12V', length: 1, crossSection: 3, fuseSize: 10 },
    };
    const eSlot2Minus: CableEdge = {
      id: 'e-slot2-m',
      source: 'fb',
      target: 'load2',
      sourceHandle: 'slot-2-minus',
      targetHandle: 'minus',
      data: { edgeDomain: 'DC_12V', length: 1, crossSection: 1.5 },
    };
    const edges = [eBatSw, eSwFb, eBatShunt, eShuntFb, eSlot1, eSlot1Minus, eSlot2, eSlot2Minus];

    applyFuseSizes(edges, nodes, volts(12.8), new Map(nodes.map((x) => [x.id, x])), edges);

    // mainSwitch -> fusedBusbar: keine doppelte Sicherung, Querschnitt >= Upstream (35 mm²)
    expect(eSwFb.data?.fuseSize).toBeUndefined();
    expect(eSwFb.data?.fuseType).toBeUndefined();
    expect(eSwFb.data?.crossSection).toBeGreaterThanOrEqual(35);
    // Selektivitäts-Koordination liest Slot 1 (40 A * 1,6 = 64 A) und hebt Hauptsicherung an
    expect(eBatSw.data?.fuseSize).toBeGreaterThanOrEqual(64);

    // Gepaarte Shunt-Hauptstrang-Rückleiter werden symmetrisch auf mindestens eBatSw angehoben
    expect(eBatShunt.data?.crossSection).toBeGreaterThanOrEqual(eBatSw.data!.crossSection!);
    expect(eShuntFb.data?.crossSection).toBeGreaterThanOrEqual(eBatSw.data!.crossSection!);

    // fusedBusbar Slot 1 (40 A >= 20 A): 6 mm² auf 16 mm² hochdimensioniert, keine Kantenspiegelung
    expect(eSlot1.data?.crossSection).toBe(16);
    expect(eSlot1Minus.data?.crossSection).toBe(16);
    expect(eSlot1.data?.fuseSize).toBeUndefined();
    expect(eSlot1.data?.fuseType).toBeUndefined();
    expect(eSlot1.data?.fuseMaxVoltageV).toBeUndefined();
    expect(eSlot1.data?.fuseBreakingCapacity).toBeUndefined();
    expect(eSlot1.data?.fuseWarning).toBe(false);

    // fusedBusbar Slot 2 (10 A < 20 A) -> fuseWarning = true, 3 mm² auf 4 mm² angehoben, keine Kantenspiegelung
    expect(eSlot2.data?.crossSection).toBe(4);
    expect(eSlot2Minus.data?.crossSection).toBe(4);
    expect(eSlot2.data?.fuseSize).toBeUndefined();
    expect(eSlot2.data?.fuseWarning).toBe(true);
  });

  it('performAutoWiring dimensioniert Shunt-Rückleiter bei 200-Ah-LiFePO4 + Lynx Distributor (fusedBusbar) + 60-W-Last auf ≥ 50 mm²', () => {
    const inputNodes: Node[] = [
      n('bat1', 'battery', {
        label: '200Ah LiFePO4',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      n('fb1', 'fusedBusbar', {
        label: 'Victron Lynx Distributor',
        rating: 1000,
        slot1Rating: 50,
        slot1FuseType: 'mega',
        slot2Rating: 50,
        slot2FuseType: 'mega',
        slot3Rating: 50,
        slot3FuseType: 'mega',
        slot4Rating: 50,
        slot4FuseType: 'mega',
      }),
      n('c1', 'consumer', { label: 'Kompressorkühlschrank', watts: 60 }),
    ];

    const result = performAutoWiring(inputNodes, []);
    expect(result).not.toBeNull();
    if (!result) return;
    const posFeeders = result.edges.filter(
      (e) =>
        e.sourceHandle === 'plus' &&
        (e.source === 'bat1' || e.target === 'fb1') &&
        e.data?.edgeDomain === 'DC_12V'
    );
    const shuntNodes = result.nodes.filter((nd) => nd.type === 'shunt');
    expect(shuntNodes.length).toBeGreaterThanOrEqual(1);
    const shuntId = shuntNodes[0]!.id;

    const batToShunt = result.edges.find(
      (e) => e.source === 'bat1' && e.target === shuntId && e.sourceHandle === 'minus'
    );
    const shuntToFb = result.edges.find(
      (e) => e.source === shuntId && e.target === 'fb1' && e.sourceHandle === 'minus'
    );
    expect(batToShunt).toBeDefined();
    expect(shuntToFb).toBeDefined();

    const maxPosFeederCs = Math.max(...posFeeders.map((e) => Number(e.data?.crossSection ?? 0)));
    expect(maxPosFeederCs).toBeGreaterThanOrEqual(50);
    expect(batToShunt?.data?.crossSection).toBeGreaterThanOrEqual(50);
    expect(shuntToFb?.data?.crossSection).toBeGreaterThanOrEqual(50);
    expect(batToShunt?.data?.crossSection).toBeGreaterThanOrEqual(maxPosFeederCs);
    expect(shuntToFb?.data?.crossSection).toBeGreaterThanOrEqual(maxPosFeederCs);

    const report = verifyPlan({
      nodes: result.nodes,
      edges: result.edges,
      options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
    });
    const allChecks = report.passes.flatMap((p) => p.checks);
    const amp001 = allChecks.find((c) => c.ruleId === 'AMP-001-ib-in-iz');
    const amp005 = allChecks.find((c) => c.ruleId === 'AMP-005-selectivity');
    expect(amp001?.status).toBe('PASS');
    expect(amp005?.status).not.toBe('FAIL');
  });

  it('performAutoWiring dimensioniert Powerstation-Rückleiter (ps:dc_out_minus → fb:minus) bei 2048-Wh-Powerstation + Lynx Distributor + zwei 60-W-Lasten auf ≥ 70 mm²', () => {
    const inputNodes: Node[] = [
      n('ps1', 'powerstation', {
        label: 'Powerstation 2048 Wh',
        capacityWh: 2048,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        maxDcOutAmps: 30,
        continuousPower: 2000,
      }),
      n('fb1', 'fusedBusbar', {
        label: 'Victron Lynx Distributor',
        rating: 1000,
        slot1Rating: 60,
        slot1FuseType: 'mega',
        slot2Rating: 60,
        slot2FuseType: 'mega',
        slot3Rating: 60,
        slot3FuseType: 'mega',
        slot4Rating: 60,
        slot4FuseType: 'mega',
      }),
      n('c1', 'consumer', { label: 'Kühlbox', watts: 60 }),
      n('c2', 'consumer', { label: 'Heizung', watts: 60 }),
    ];

    const result = performAutoWiring(inputNodes, []);
    expect(result).not.toBeNull();
    if (!result) return;
    const posFeeder = result.edges.find(
      (e) =>
        e.source === 'ps1' &&
        e.target === 'fb1' &&
        e.sourceHandle === 'dc_out_plus' &&
        e.targetHandle === 'plus'
    );
    const negFeeder = result.edges.find(
      (e) =>
        e.source === 'ps1' &&
        e.target === 'fb1' &&
        e.sourceHandle === 'dc_out_minus' &&
        e.targetHandle === 'minus'
    );
    expect(posFeeder).toBeDefined();
    expect(negFeeder).toBeDefined();
    expect(posFeeder?.data?.crossSection).toBeGreaterThanOrEqual(70);
    expect(negFeeder?.data?.crossSection).toBeGreaterThanOrEqual(70);
    expect(negFeeder?.data?.crossSection).toBeGreaterThanOrEqual(posFeeder!.data!.crossSection!);
  });

  it('sizeAcEdges deckt >MAX_CROSS_SECTION-Bestandskabel, Nicht-Norm-Querschnitte und erschwerte Verlegebedingungen ab', () => {
    const nodes: Node[] = [
      n('shore', 'shorePower', { rating: 16 }),
      n('load1', 'consumer230v', { watts: 2300 }),
      n('load2', 'consumer230v', { watts: 1150 }),
    ];
    const acBig: CableEdge = {
      id: 'ac-big',
      source: 'shore',
      target: 'load1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { edgeDomain: 'AC_230V', length: 2, crossSection: 240 },
    };
    const acHarsh: CableEdge = {
      id: 'ac-harsh',
      source: 'shore',
      target: 'load2',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        edgeDomain: 'AC_230V',
        length: 2,
        crossSection: 2,
        installationCondition: 'custom',
        ambientC: 55,
        bundledCircuits: 3,
      },
    };
    const edges = [acBig, acHarsh];
    sizeAcEdges(edges, nodes);

    expect(acBig.data?.crossSection).toBe(240);
    expect(acBig.data?.fuseSize).toBe(16);
    expect(acBig.data?.fuseWarning).toBe(false);

    expect(acHarsh.data?.crossSection).toBeGreaterThanOrEqual(4);
    expect(acHarsh.data?.fuseSize).toBe(16);
  });

  it('applyFuseTypes deckt MPPT-seitige, Array-weite PV-Kalt-Voc-Auflösung und DC-Insel-Fallbacks ab', () => {
    // 1) MPPT-seitig (solarTopology.byMpptId): Busbar -> MPPT ohne direktes Panel am Kantenende
    const mpptNodesValid: Node[] = [
      n('p1', 'solar', { watts: 200, voc: 21, isc: 10, tempCoefficient: -0.35 }),
      n('p2', 'solar', { watts: 200, voc: 21, isc: 10, tempCoefficient: -0.35 }),
      n('pvbus', 'busbar', { rating: 100 }),
      n('mppt', 'mpptController', { amps: 30, maxPvVoltage: 100 }),
    ];
    const mpptEdgesValid: CableEdge[] = [
      {
        id: 'e-ser',
        source: 'p1',
        target: 'p2',
        sourceHandle: 'plus',
        targetHandle: 'minus',
        data: { edgeDomain: 'Solar', length: 1, crossSection: 6 },
      },
      {
        id: 'e-p2-bus',
        source: 'p2',
        target: 'pvbus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'Solar', length: 1, crossSection: 6 },
      },
      {
        id: 'e-bus-mppt',
        source: 'pvbus',
        target: 'mppt',
        sourceHandle: 'plus',
        targetHandle: 'pv_plus',
        data: { edgeDomain: 'Solar', length: 1, crossSection: 6, fuseSize: 30 },
      },
      {
        id: 'e-mppt-p1',
        source: 'mppt',
        target: 'p1',
        sourceHandle: 'pv_minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'Solar', length: 1, crossSection: 6 },
      },
    ];
    applyFuseTypes([mpptEdgesValid[2]!], mpptNodesValid, 12.8, mpptEdgesValid);
    expect(mpptEdgesValid[2]?.data?.fuseType).toBe('mrbf');

    // MPPT-seitig mit fehlender Voc -> bleibt ehrlich undefined
    const mpptNodesMissingVoc: Node[] = mpptNodesValid.map((node) =>
      node.id === 'p1' ? n('p1', 'solar', { watts: 200, isc: 10 }) : node
    );
    const mpptEdgeMissing: CableEdge = {
      ...mpptEdgesValid[2]!,
      data: { edgeDomain: 'Solar', length: 1, crossSection: 6, fuseSize: 30 },
    };
    applyFuseTypes([mpptEdgeMissing], mpptNodesMissingVoc, 12.8, [
      mpptEdgesValid[0]!,
      mpptEdgesValid[1]!,
      mpptEdgeMissing,
      mpptEdgesValid[3]!,
    ]);
    expect(mpptEdgeMissing.data?.fuseType).toBeUndefined();

    // 2) Array-Ebene (solarTopology.strings): Solar-Kante zwischen zwei Busbars (weder Panel noch MPPT am Ende)
    const arrayBusNodes: Node[] = [...mpptNodesValid, n('pvbus2', 'busbar', { rating: 100 })];
    const eBusToBus: CableEdge = {
      id: 'e-bus-bus',
      source: 'pvbus',
      target: 'pvbus2',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { edgeDomain: 'Solar', length: 1, crossSection: 6, fuseSize: 30 },
    };
    applyFuseTypes([eBusToBus], arrayBusNodes, 12.8, [...mpptEdgesValid, eBusToBus]);
    expect(eBusToBus.data?.fuseType).toBe('mrbf');

    // Array-Ebene ohne gültige Strings (kein Panel im Plan) -> null -> bleibt undefined
    const eNoPanels: CableEdge = {
      id: 'e-no-panels',
      source: 'pvbus',
      target: 'pvbus2',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { edgeDomain: 'Solar', length: 1, crossSection: 6, fuseSize: 30 },
    };
    applyFuseTypes(
      [eNoPanels],
      [n('pvbus', 'busbar', { rating: 100 }), n('pvbus2', 'busbar', { rating: 100 })],
      12.8,
      [eNoPanels]
    );
    expect(eNoPanels.data?.fuseType).toBeUndefined();

    // 3) DC-Insel-Fallback: voltage-conflict, unassigned-bank-topology, no-battery (null), ungemappte Kante -> sysVoltage
    const conflictNodes: Node[] = [
      n('b12', 'battery', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      n('b24', 'battery', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 25.6 }),
      n('bb', 'busbar', { rating: 200 }),
      n('l1', 'consumer', { watts: 120 }),
    ];
    const conflictEdges: CableEdge[] = [
      dcEdge('ec1', 'b12', 'bb', 0.5, { crossSection: 16, fuseSize: 50 }),
      dcEdge('ec2', 'b24', 'bb', 0.5, { crossSection: 16, fuseSize: 50 }),
      dcEdge('ec3', 'bb', 'l1', 1, { crossSection: 4, fuseSize: 15 }),
    ];
    applyFuseTypes(conflictEdges, conflictNodes, 12.8, conflictEdges);
    expect(conflictEdges[2]?.data?.fuseType).toBeUndefined();

    const unassignedNodes: Node[] = [
      n('b1', 'battery', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      n('b2', 'battery', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      n('bb', 'busbar', { rating: 200 }),
      n('l1', 'consumer', { watts: 120 }),
    ];
    const unassignedEdges: CableEdge[] = [
      dcEdge('eu1', 'b1', 'bb', 0.5, { crossSection: 16, fuseSize: 50 }),
      dcEdge('eu2', 'b2', 'bb', 0.5, { crossSection: 16, fuseSize: 50 }),
      dcEdge('eu3', 'bb', 'l1', 1, { crossSection: 4, fuseSize: 15 }),
    ];
    applyFuseTypes(unassignedEdges, unassignedNodes, 12.8, unassignedEdges);
    expect(unassignedEdges[2]?.data?.fuseType).toBeUndefined();

    // Kante nicht in allEdges -> islandId undefined -> fällt auf sysVoltage zurück und stempelt fuseType
    const standaloneNodes: Node[] = [
      n('bat', 'battery', {
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 20,
      }),
      n('l1', 'consumer', { watts: 120 }),
    ];
    const unmappedEdge = dcEdge('e-unmapped', 'bat', 'l1', 1, { crossSection: 4, fuseSize: 15 });
    applyFuseTypes([unmappedEdge], standaloneNodes, 12.8, []);
    expect(unmappedEdge.data?.fuseType).toBeDefined();

    // 4) Batterielose DC-DC-Ausgangsinsel ohne outputVoltageV: kein stiller Fallback auf 51,2-V-Hausspannung
    const dcdcUnresolvedNodes: Node[] = [
      n('house', 'battery', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 51.2, role: 'house' }),
      n('dcdc', 'dcdcCharger', { amps: 30, efficiency: 90 }),
      n('load', 'consumer', { watts: 240 }),
    ];
    const dcdcUnresolvedEdges: CableEdge[] = [
      {
        id: 'e-in',
        source: 'house',
        target: 'dcdc',
        sourceHandle: 'plus',
        targetHandle: 'dc_in_plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 6, fuseSize: 20 },
      },
      {
        id: 'e-out',
        source: 'dcdc',
        target: 'load',
        sourceHandle: 'dc_out_plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 4, crossSection: 1.5, fuseSize: 10 },
      },
    ];
    applyFuseTypes(dcdcUnresolvedEdges, dcdcUnresolvedNodes, 51.2, dcdcUnresolvedEdges);
    expect(dcdcUnresolvedEdges[1]?.data?.fuseType).toBeUndefined();

    // sizeDcEdges nutzt bei fehlender outputVoltageV nicht die 51,2-V-Hausspannung für ΔU-Sizing
    sizeDcEdges(dcdcUnresolvedEdges, dcdcUnresolvedNodes, dcdcUnresolvedEdges, volts(51.2));
    expect(dcdcUnresolvedEdges[1]?.data?.crossSection).toBe(1.5);
  });

  it('applyFuseSizes löscht veraltetes i2A bei fuseSize-Änderung (inkl. Selektivitäts-Anhebung) und behält es bei unverändertem Endwert', () => {
    const nodes: Node[] = [
      n('bat', 'battery', { capacity: 100, chemistry: 'LiFePO4' }),
      n('bus', 'busbar', { role: 'plus' }),
      n('load', 'consumer', { watts: 720 }), // 56,25 A → 60 A
    ];
    const mainEdge: CableEdge = {
      id: 'e-auto-1',
      source: 'bat',
      target: 'bus',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        edgeDomain: 'DC_12V',
        autoWired: true,
        length: 0.2,
        crossSection: 35,
        i2A: 96,
      },
    };
    const branchEdge: CableEdge = {
      id: 'e-auto-2',
      source: 'bus',
      target: 'load',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        edgeDomain: 'DC_12V',
        autoWired: true,
        length: 1,
        crossSection: 16,
        i2A: 14.5,
      },
    };
    const edges = [mainEdge, branchEdge];
    // Vorlauf: Hauptstrang war bereits durch Selektivität auf 100 A, Abzweig war auf 10 A.
    const previousFuseSizes = new Map<string, number>([
      ['e-auto-1', 100],
      ['e-auto-2', 10],
    ]);

    applyFuseSizes(edges, nodes, volts(12.8), new Map(nodes.map((x) => [x.id, x])), edges, previousFuseSizes);

    // Hauptstrang landet nach Selektivitäts-Pass wieder bei 100 A → gültiges i2A bleibt erhalten.
    expect(mainEdge.data?.fuseSize).toBe(100);
    expect(mainEdge.data?.i2A).toBe(96);
    // Abzweig steigt von 10 A auf 60 A → veraltetes i2A (14,5 A) wird gelöscht.
    expect(branchEdge.data?.fuseSize).toBe(60);
    expect(branchEdge.data?.i2A).toBeUndefined();

    // Wenn die Selektivitäts-Anhebung den Hauptstrang von 60 A auf 100 A anhebt, wird i2A ebenfalls gelöscht.
    mainEdge.data!.i2A = 96;
    applyFuseSizes(
      edges,
      nodes,
      volts(12.8),
      new Map(nodes.map((x) => [x.id, x])),
      edges,
      new Map([['e-auto-1', 60]])
    );
    expect(mainEdge.data?.fuseSize).toBe(100);
    expect(mainEdge.data?.i2A).toBeUndefined();
  });

  it('applyFuseTypes validiert übernommene Auto-Kanten-Bauformen neu und schont Nutzerkanten', () => {
    const bank48Nodes: Node[] = [
      n('b1', 'battery', {
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 51.2,
        internalResistance: 16,
      }),
      n('bus1', 'busbar', {}),
    ];
    // 1) Auto-Kante mit 32-V-MEGA auf 51,2 V → wird durch Class T ersetzt (Ik = 3200 A > 2000 A)
    const staleVoltageAuto: CableEdge = {
      id: 'e-auto-10',
      source: 'b1',
      target: 'bus1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        autoWired: true,
        edgeDomain: 'DC_12V',
        crossSection: 35,
        fuseSize: 100,
        fuseType: 'mega',
        fuseMaxVoltageV: 32,
        i2A: 160,
      },
    };
    // 2) Auto-Kante mit 10-A-MRBF auf 51,2 V → kein modellierter Kandidat passt → ehrlich ungesetzt (Regel M)
    const impossibleCurrentAuto: CableEdge = {
      id: 'e-auto-11',
      source: 'b1',
      target: 'bus1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        autoWired: true,
        edgeDomain: 'DC_12V',
        crossSection: 2.5,
        fuseSize: 10,
        fuseType: 'mrbf',
        fuseMaxVoltageV: 58,
        i2A: 16,
      },
    };
    // 3) Auto-Kante mit eigenem gültigen fuseBreakingCapacity ohne Bauform → bleibt erhalten
    const customValidAuto: CableEdge = {
      id: 'e-auto-12',
      source: 'b1',
      target: 'bus1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        autoWired: true,
        edgeDomain: 'DC_12V',
        crossSection: 35,
        fuseSize: 100,
        fuseBreakingCapacity: 10_000,
        fuseMaxVoltageV: 80,
      },
    };
    // 4) Auto-Kante mit unzureichendem eigenem fuseBreakingCapacity (1000 A < 3200 A) → wird ersetzt
    const customTooLowAuto: CableEdge = {
      id: 'e-auto-13',
      source: 'b1',
      target: 'bus1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        autoWired: true,
        edgeDomain: 'DC_12V',
        crossSection: 35,
        fuseSize: 100,
        fuseBreakingCapacity: 1_000,
        i2A: 160,
      },
    };
    // 5) Nutzerkante bleibt trotz 32-V-MEGA unangetastet (D1)
    const userEdge: CableEdge = {
      id: 'user-1',
      source: 'b1',
      target: 'bus1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        autoWired: false,
        edgeDomain: 'DC_12V',
        crossSection: 35,
        fuseSize: 100,
        fuseType: 'mega',
        fuseMaxVoltageV: 32,
      },
    };

    const edges = [staleVoltageAuto, impossibleCurrentAuto, customValidAuto, customTooLowAuto, userEdge];
    applyFuseTypes(edges, bank48Nodes, 51.2, edges);

    expect(staleVoltageAuto.data?.fuseType).toBe('classT');
    expect(staleVoltageAuto.data?.fuseMaxVoltageV).toBeUndefined();
    expect(staleVoltageAuto.data?.i2A).toBeUndefined();

    expect(impossibleCurrentAuto.data?.fuseType).toBeUndefined();
    expect(impossibleCurrentAuto.data?.fuseMaxVoltageV).toBeUndefined();
    expect(impossibleCurrentAuto.data?.i2A).toBeUndefined();

    expect(customValidAuto.data?.fuseType).toBeUndefined();
    expect(customValidAuto.data?.fuseBreakingCapacity).toBe(10_000);
    expect(customValidAuto.data?.fuseMaxVoltageV).toBe(80);

    expect(customTooLowAuto.data?.fuseType).toBe('classT');
    expect(customTooLowAuto.data?.fuseBreakingCapacity).toBeUndefined();
    expect(customTooLowAuto.data?.i2A).toBeUndefined();

    expect(userEdge.data?.fuseType).toBe('mega');
    expect(userEdge.data?.fuseMaxVoltageV).toBe(32);
  });

  it('applyFuseTypes löscht veraltete Auto-Kanten-Sicherungsmetadaten vor jedem Early-Return und schont Nutzerkanten', () => {
    // 1) Powerstation ohne Batterie (ik === null) auf 51,2 V
    const psNodes: Node[] = [
      n('ps1', 'powerstation', { nominalVoltage: 51.2, capacity: 100 }),
      n('l1', 'consumer', { watts: 240 }),
    ];
    const psAutoEdge: CableEdge = {
      id: 'e-auto-ps-1',
      source: 'ps1',
      target: 'l1',
      sourceHandle: 'dc_out_plus',
      targetHandle: 'plus',
      data: {
        autoWired: true,
        edgeDomain: 'DC_12V',
        crossSection: 10,
        fuseSize: 40,
        fuseType: 'mega',
        fuseMaxVoltageV: 32,
        fuseBreakingCapacity: 2_000,
        i2A: 64,
      },
    };
    const psUserFullEdge: CableEdge = {
      id: 'user-ps-1',
      source: 'ps1',
      target: 'l1',
      sourceHandle: 'dc_out_plus',
      targetHandle: 'plus',
      data: {
        autoWired: false,
        edgeDomain: 'DC_12V',
        crossSection: 10,
        fuseSize: 40,
        fuseType: 'mega',
        fuseMaxVoltageV: 32,
        fuseBreakingCapacity: 2_000,
        i2A: 64,
      },
    };
    // Nutzerkante mit nur fuseMaxVoltageV + i2A (ohne fuseType / fuseBreakingCapacity)
    const psUserPartialEdge: CableEdge = {
      id: 'user-ps-2',
      source: 'ps1',
      target: 'l1',
      sourceHandle: 'dc_out_plus',
      targetHandle: 'plus',
      data: {
        autoWired: false,
        edgeDomain: 'DC_12V',
        crossSection: 10,
        fuseSize: 40,
        fuseMaxVoltageV: 32,
        i2A: 64,
      },
    };
    const psEdges = [psAutoEdge, psUserFullEdge, psUserPartialEdge];
    applyFuseTypes(psEdges, psNodes, 51.2, psEdges);

    expect(psAutoEdge.data?.fuseType).toBeUndefined();
    expect(psAutoEdge.data?.fuseMaxVoltageV).toBeUndefined();
    expect(psAutoEdge.data?.fuseBreakingCapacity).toBeUndefined();
    expect(psAutoEdge.data?.i2A).toBeUndefined();

    expect(psUserFullEdge.data?.fuseType).toBe('mega');
    expect(psUserFullEdge.data?.fuseMaxVoltageV).toBe(32);
    expect(psUserFullEdge.data?.fuseBreakingCapacity).toBe(2_000);
    expect(psUserFullEdge.data?.i2A).toBe(64);

    expect(psUserPartialEdge.data?.fuseMaxVoltageV).toBe(32);
    expect(psUserPartialEdge.data?.i2A).toBe(64);

    // 2) Batterie ohne Kapazitätsangabe (ik === null)
    const missingCapNodes: Node[] = [
      n('b-nocap', 'battery', { chemistry: 'LiFePO4', nominalVoltage: 51.2 }),
      n('bus1', 'busbar', { rating: 200 }),
    ];
    const missingCapAuto: CableEdge = {
      id: 'e-auto-nocap-1',
      source: 'b-nocap',
      target: 'bus1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        autoWired: true,
        edgeDomain: 'DC_12V',
        crossSection: 35,
        fuseSize: 100,
        fuseType: 'mega',
        fuseMaxVoltageV: 32,
        fuseBreakingCapacity: 2_000,
        i2A: 160,
      },
    };
    const missingCapUser: CableEdge = {
      id: 'user-nocap-1',
      source: 'b-nocap',
      target: 'bus1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        autoWired: false,
        edgeDomain: 'DC_12V',
        crossSection: 35,
        fuseSize: 100,
        fuseMaxVoltageV: 32,
        i2A: 160,
      },
    };
    applyFuseTypes([missingCapAuto, missingCapUser], missingCapNodes, 51.2, [missingCapAuto, missingCapUser]);

    expect(missingCapAuto.data?.fuseType).toBeUndefined();
    expect(missingCapAuto.data?.fuseMaxVoltageV).toBeUndefined();
    expect(missingCapAuto.data?.fuseBreakingCapacity).toBeUndefined();
    expect(missingCapAuto.data?.i2A).toBeUndefined();
    expect(missingCapUser.data?.fuseMaxVoltageV).toBe(32);
    expect(missingCapUser.data?.i2A).toBe(160);

    // 3) Undeklarierte Mehrbatterie-Insel (unassigned-bank-topology)
    const unassignedNodes: Node[] = [
      n('b1', 'battery', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 51.2 }),
      n('b2', 'battery', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 51.2 }),
      n('bb', 'busbar', { rating: 200 }),
      n('l1', 'consumer', { watts: 120 }),
    ];
    const unassignedAuto: CableEdge = {
      id: 'e-auto-unassigned-3',
      source: 'bb',
      target: 'l1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        autoWired: true,
        edgeDomain: 'DC_12V',
        crossSection: 4,
        fuseSize: 15,
        fuseType: 'ato',
        fuseMaxVoltageV: 32,
        fuseBreakingCapacity: 1_000,
        i2A: 24,
      },
    };
    const unassignedUser: CableEdge = {
      id: 'user-unassigned-1',
      source: 'bb',
      target: 'l1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        autoWired: false,
        edgeDomain: 'DC_12V',
        crossSection: 4,
        fuseSize: 15,
        fuseMaxVoltageV: 32,
        i2A: 24,
      },
    };
    const unassignedEdges: CableEdge[] = [
      dcEdge('e-auto-unassigned-1', 'b1', 'bb', 0.5, { autoWired: true, crossSection: 16, fuseSize: 50 }),
      dcEdge('e-auto-unassigned-2', 'b2', 'bb', 0.5, { autoWired: true, crossSection: 16, fuseSize: 50 }),
      unassignedAuto,
      unassignedUser,
    ];
    applyFuseTypes(unassignedEdges, unassignedNodes, 51.2, unassignedEdges);

    expect(unassignedAuto.data?.fuseType).toBeUndefined();
    expect(unassignedAuto.data?.fuseMaxVoltageV).toBeUndefined();
    expect(unassignedAuto.data?.fuseBreakingCapacity).toBeUndefined();
    expect(unassignedAuto.data?.i2A).toBeUndefined();
    expect(unassignedUser.data?.fuseMaxVoltageV).toBe(32);
    expect(unassignedUser.data?.i2A).toBe(24);

    // 4) Solar-Kante ohne Voc (missingVoc → pvContext === null)
    const solarNodes: Node[] = [n('pv1', 'solar', { watts: 200 }), n('mppt1', 'mppt', { amps: 30 })];
    const solarAuto: CableEdge = {
      id: 'e-auto-pv-1',
      source: 'pv1',
      target: 'mppt1',
      sourceHandle: 'plus',
      targetHandle: 'pv_in_plus',
      data: {
        autoWired: true,
        edgeDomain: 'Solar',
        crossSection: 6,
        fuseSize: 20,
        fuseType: 'ato',
        fuseMaxVoltageV: 32,
        fuseBreakingCapacity: 1_000,
        i2A: 32,
      },
    };
    const solarUser: CableEdge = {
      id: 'user-pv-1',
      source: 'pv1',
      target: 'mppt1',
      sourceHandle: 'plus',
      targetHandle: 'pv_in_plus',
      data: {
        autoWired: false,
        edgeDomain: 'Solar',
        crossSection: 6,
        fuseSize: 20,
        fuseMaxVoltageV: 32,
        i2A: 32,
      },
    };
    applyFuseTypes([solarAuto, solarUser], solarNodes, 12.8, [solarAuto, solarUser]);

    expect(solarAuto.data?.fuseType).toBeUndefined();
    expect(solarAuto.data?.fuseMaxVoltageV).toBeUndefined();
    expect(solarAuto.data?.fuseBreakingCapacity).toBeUndefined();
    expect(solarAuto.data?.i2A).toBeUndefined();
    expect(solarUser.data?.fuseMaxVoltageV).toBe(32);
    expect(solarUser.data?.i2A).toBe(32);
  });
});

describe('Multi-String-PV-Dimensionierung und Sicherungsboden in AutoWire', () => {
  const pvEdge = (
    id: string,
    source: string,
    sourceHandle: string,
    target: string,
    targetHandle: string,
    length: number,
    extra: Record<string, unknown> = {}
  ): CableEdge => ({
    id,
    source,
    target,
    sourceHandle,
    targetHandle,
    data: { length, edgeDomain: 'Solar', ...extra },
  });

  it('3×200-W-Parallel-Array (Daisy-Chain): dimensioniert Plus- und Minus-Sammelleitung auf 3×Isc, setzt ≥60-A-Sicherung, erhält Nutzerquerschnitte und liefert 0 AMP-001-Verstöße', () => {
    const nodes: Node[] = [
      n('p1', 'solar', { watts: 200, vmp: 20, voc: 24, isc: 11 }),
      n('p2', 'solar', { watts: 200, vmp: 20, voc: 24, isc: 11 }),
      n('p3', 'solar', { watts: 200, vmp: 20, voc: 24, isc: 11 }),
      n('m1', 'mpptController', { amps: 60, maxPvVoltage: 100, maxPvIsc: 60 }),
      n('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
    ];
    const e1p = pvEdge('e1p', 'p1', 'plus', 'p2', 'plus', 1, { crossSection: 35 }); // Nutzerquerschnitt bleibt erhalten
    const e2p = pvEdge('e2p', 'p2', 'plus', 'p3', 'plus', 1);
    const e3p = pvEdge('e3p', 'p3', 'plus', 'm1', 'plus', 2);
    const e1m = pvEdge('e1m', 'p1', 'minus', 'p2', 'minus', 1);
    const e2m = pvEdge('e2m', 'p2', 'minus', 'p3', 'minus', 1);
    const e3m = pvEdge('e3m', 'p3', 'minus', 'm1', 'minus', 2);
    const dcPlus = dcEdge('dc-p', 'm1', 'bat', 1);
    const dcMinus = minusEdge('dc-m', 'm1', 'bat', 1);
    const edges = [e1p, e2p, e3p, e1m, e2m, e3m, dcPlus, dcMinus];

    sizeDcEdges(edges, nodes, edges, volts(12.8));
    applyFuseSizes(edges, nodes, volts(12.8), undefined, edges);
    markInfeasibleSizing(edges, nodes, volts(12.8), edges);

    // 3 × 11 A Isc = 33 A → Designstrom 41,25 A, Sicherungsboden 51,5625 A → 60-A-Normsicherung
    expect(e3p.data?.fuseSize).toBeGreaterThanOrEqual(60);
    expect(e3p.data?.crossSection).toBeGreaterThanOrEqual(25);
    // Minus-Rückleitung trägt 30 A Betrieb / 41,25 A Designstrom → mindestens 16 mm² (nie 2,5 mm²)
    expect(e3m.data?.crossSection).toBeGreaterThanOrEqual(16);
    expect(e3p.data?.fuseWarning).toBe(false);
    expect(e3m.data?.fuseWarning).toBe(false);
    // Vorhandener Nutzerquerschnitt (35 mm²) wird niemals verkleinert
    expect(e1p.data?.crossSection).toBe(35);

    const report = verifyPlan({ nodes, edges });
    const amp001Violations = report.events.filter(
      (ev) => ev.ruleId === 'AMP-001-ib-in-iz' && ev.kind === 'VIOLATION'
    );
    expect(amp001Violations).toEqual([]);
  });

  it('PV-Sammelschiene mit Leerrohr und Sicherung: nutzt PV-Drop-Budget, Multi-String-Designstrom und Sicherungsboden ohne AMP-001', () => {
    const nodes: Node[] = [
      n('p1', 'solar', { watts: 200, vmp: 20, voc: 24, isc: 11 }),
      n('p2', 'solar', { watts: 200, vmp: 20, voc: 24, isc: 11 }),
      n('pvBusP', 'busbar', { label: 'PV-Plus-Schiene' }),
      n('pvBusM', 'busbar', { label: 'PV-Minus-Schiene' }),
      n('c1', 'conduit', { label: 'Dachdurchführung' }),
      n('f1', 'fuse', { label: 'PV-Sicherung' }),
      n('m1', 'mpptController', { amps: 50, maxPvVoltage: 100, maxPvIsc: 60 }),
      n('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
    ];
    const p1BusP = pvEdge('p1-bus-p', 'p1', 'plus', 'pvBusP', 'plus', 1);
    const p2BusP = pvEdge('p2-bus-p', 'p2', 'plus', 'pvBusP', 'plus', 1);
    const busConduitP = pvEdge('bus-c-p', 'pvBusP', 'plus', 'c1', 'plus', 2);
    const conduitFuseP = pvEdge('c-f-p', 'c1', 'plus', 'f1', 'plus', 1);
    const fuseMpptP = pvEdge('f-m-p', 'f1', 'plus', 'm1', 'plus', 2);
    const p1BusM = pvEdge('p1-bus-m', 'p1', 'minus', 'pvBusM', 'minus', 1);
    const p2BusM = pvEdge('p2-bus-m', 'p2', 'minus', 'pvBusM', 'minus', 1);
    const busMpptM = pvEdge('bus-m-m', 'pvBusM', 'minus', 'm1', 'minus', 5);
    const dcPlus = dcEdge('dc-p', 'm1', 'bat', 1);
    const dcMinus = minusEdge('dc-m', 'm1', 'bat', 1);
    const edges = [
      p1BusP,
      p2BusP,
      busConduitP,
      conduitFuseP,
      fuseMpptP,
      p1BusM,
      p2BusM,
      busMpptM,
      dcPlus,
      dcMinus,
    ];

    sizeDcEdges(edges, nodes, edges, volts(12.8));
    applyFuseSizes(edges, nodes, volts(12.8), undefined, edges);
    markInfeasibleSizing(edges, nodes, volts(12.8), edges);

    // 2 × 11 A Isc = 22 A → Designstrom 27,5 A, Sicherungsboden 34,375 A → 40-A-Normsicherung
    for (const passthroughPlus of [busConduitP, conduitFuseP, fuseMpptP]) {
      expect(passthroughPlus.data?.fuseSize).toBeGreaterThanOrEqual(40);
      expect(passthroughPlus.data?.crossSection).toBeGreaterThanOrEqual(16);
      expect(passthroughPlus.data?.fuseWarning).toBe(false);
    }
    // 5 m Minus-Sammelleitung bei 27,5 A auf 20-V-PV-Budget (0,40 V): A = 27,5 × 10 / (58 × 0,40) ≈ 11,85 mm² → 16 mm²
    // (12,8-V-DC-Budget 0,256 V hätte 25 mm² erzwungen)
    expect(busMpptM.data?.crossSection).toBe(16);
    expect(busMpptM.data?.fuseWarning).toBe(false);

    const report = verifyPlan({ nodes, edges });
    const amp001Violations = report.events.filter(
      (ev) => ev.ruleId === 'AMP-001-ib-in-iz' && ev.kind === 'VIOLATION'
    );
    expect(amp001Violations).toEqual([]);
  });

  it('direkte Aufrufe von applyFuseSizes und markInfeasibleSizing ohne allEdges nutzen dcEdges als Topologie-Fallback', () => {
    const nodes: Node[] = [
      n('p1', 'solar', { watts: 200, vmp: 20, isc: 11 }),
      n('p2', 'solar', { watts: 200, vmp: 20, isc: 11 }),
      n('pvBus', 'busbar', {}),
      n('m1', 'mpptController', { amps: 50 }),
    ];
    const e1 = pvEdge('e1', 'p1', 'plus', 'pvBus', 'plus', 1, { crossSection: 4 });
    const e2 = pvEdge('e2', 'p2', 'plus', 'pvBus', 'plus', 1, { crossSection: 4 });
    const e3 = pvEdge('e3', 'pvBus', 'plus', 'm1', 'plus', 2, { crossSection: 4 });
    const edges = [e1, e2, e3];

    // Ohne allEdges muss markInfeasibleSizing den 34,375-A-Boden auf e3 (4 mm², maxFuse 20 A) erkennen
    markInfeasibleSizing(edges, nodes, volts(12.8));
    expect(e3.data?.fuseWarning).toBe(true);

    // Ohne allEdges muss applyFuseSizes e3 auf ≥40 A absichern und den Querschnitt anheben
    applyFuseSizes(edges, nodes, volts(12.8));
    expect(e3.data?.fuseSize).toBeGreaterThanOrEqual(40);
    expect(e3.data?.crossSection).toBeGreaterThanOrEqual(16);

    markInfeasibleSizing(edges, nodes, volts(12.8));
    expect(e3.data?.fuseWarning).toBe(false);
  });

  it('PV-Array oberhalb der Modellgrenze setzt fuseWarning = true auf Plus- und Minus-Sammelleitung', () => {
    // 22 parallele 200-W-Panels (220 A Betriebsstrom > Iz(185 mm²) = 205,8 A)
    const nodes: Node[] = [
      n('pvBusP', 'busbar', {}),
      n('pvBusM', 'busbar', {}),
      n('m1', 'mpptController', { amps: 250 }),
    ];
    const edges: CableEdge[] = [];
    for (let i = 1; i <= 22; i++) {
      const id = `p${i}`;
      nodes.push(n(id, 'solar', { watts: 200, vmp: 20, isc: 11 }));
      edges.push(pvEdge(`ep-${i}`, id, 'plus', 'pvBusP', 'plus', 1));
      edges.push(pvEdge(`em-${i}`, id, 'minus', 'pvBusM', 'minus', 1));
    }
    const homePlus = pvEdge('home-p', 'pvBusP', 'plus', 'm1', 'plus', 2);
    const homeMinus = pvEdge('home-m', 'pvBusM', 'minus', 'm1', 'minus', 2);
    edges.push(homePlus, homeMinus);

    sizeDcEdges(edges, nodes, edges, volts(12.8));
    applyFuseSizes(edges, nodes, volts(12.8), undefined, edges);
    markInfeasibleSizing(edges, nodes, volts(12.8), edges);

    expect(homePlus.data?.fuseWarning).toBe(true);
    expect(homeMinus.data?.fuseWarning).toBe(true);
  });

  it('syncPairedDcBranchConductors hebt bei dickerem Rückleiter auch den Plus-Zweig an und überspringt Kanten außerhalb der dcEdges-Teilmenge', () => {
    const nodes: Node[] = [
      n('bat', 'battery', { capacity: 100, nominalVoltage: 12.8 }),
      n('c1', 'consumer', { watts: 60 }),
      n('c2', 'consumer', { watts: 60 }),
    ];
    // 1) 1:1-Verbraucherzweig mit dickerem Rückleiter (10 mm²) als Plus-Leitung (2,5 mm²) -> Plus wird auf 10 mm² angehoben
    const pos1: CableEdge = {
      id: 'e-c1-p',
      source: 'bat',
      target: 'c1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { edgeDomain: 'DC_12V', length: 1, crossSection: 2.5 },
    };
    const neg1: CableEdge = {
      id: 'e-c1-m',
      source: 'bat',
      target: 'c1',
      sourceHandle: 'minus',
      targetHandle: 'minus',
      data: { edgeDomain: 'DC_12V', length: 1, crossSection: 10 },
    };
    // 2) Zweiter Zweig, bei dem einmal nur Plus und einmal nur Minus in dcEdges liegt (allEdges enthält beide)
    const pos2: CableEdge = {
      id: 'e-c2-p',
      source: 'bat',
      target: 'c2',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { edgeDomain: 'DC_12V', length: 1, crossSection: 6 },
    };
    const neg2: CableEdge = {
      id: 'e-c2-m',
      source: 'bat',
      target: 'c2',
      sourceHandle: 'minus',
      targetHandle: 'minus',
      data: { edgeDomain: 'DC_12V', length: 1, crossSection: 1.5 },
    };
    const allEdges = [pos1, neg1, pos2, neg2];

    // Subset ohne neg2 (hit !negEdge) und mit pos1+neg1 (hit pos < neg lift)
    sizeDcEdges([pos1, neg1, pos2], nodes, allEdges, volts(12.8));
    expect(pos1.data?.crossSection).toBeGreaterThanOrEqual(10);
    expect(neg1.data?.crossSection).toBeGreaterThanOrEqual(10);
    expect(neg2.data?.crossSection).toBe(1.5);

    // Subset ohne pos2 (hit !posEdge und posEdges.length === 0)
    sizeDcEdges([neg2], nodes, allEdges, volts(12.8));
    expect(neg2.data?.crossSection).toBeGreaterThanOrEqual(1.5);

    // Leeres allEdges-Fallback + Kante ohne data (Default-Länge) + Bestandskabel > MAX_CROSS_SECTION (240 mm²)
    const noDataEdge: CableEdge = {
      id: 'e-nodata',
      source: 'bat',
      target: 'c1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
    };
    const hugeEdge: CableEdge = {
      id: 'e-huge',
      source: 'bat',
      target: 'c2',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { edgeDomain: 'DC_12V', length: 1, crossSection: 240 },
    };
    sizeDcEdges([noDataEdge, hugeEdge], nodes, [], volts(12.8));
    expect(noDataEdge.data?.crossSection).toBeGreaterThanOrEqual(1.5);
    expect(hugeEdge.data?.crossSection).toBe(240);
  });

  it('applyFuseSizes und sizeAcEdges verwerfen veraltetes manufacturerIzA bei Querschnittswechsel auf Auto-Kanten', () => {
    // 1) DC applyFuseSizes: Auto-Kante mit 2,5 mm² und niedrigem Datenblatt-Iz = 10 A unter 20-A-Last
    //    wird für eine realisierbare Sicherung hochdimensioniert und verliert das alte Datenblatt-Iz.
    const dcNodes: Node[] = [
      n('bat', 'battery', { capacity: 100, nominalVoltage: 12.8 }),
      n('load', 'consumer', { watts: 240 }), // 20 A bei 12 V
    ];
    const dcPlus: CableEdge = {
      id: 'e-auto-1',
      source: 'bat',
      target: 'load',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        autoWired: true,
        edgeDomain: 'DC_12V',
        length: 0.5,
        crossSection: 2.5,
        installationCondition: 'datasheet',
        manufacturerIzA: 10,
      },
    };
    const dcMinus: CableEdge = {
      id: 'e-auto-2',
      source: 'load',
      target: 'bat',
      sourceHandle: 'minus',
      targetHandle: 'minus',
      data: { autoWired: true, edgeDomain: 'DC_12V', length: 0.5, crossSection: 2.5 },
    };
    const dcEdges = [dcPlus, dcMinus];
    applyFuseSizes(
      dcEdges,
      dcNodes,
      volts(12.8),
      undefined,
      dcEdges,
      undefined,
      new Map([['e-auto-1', 2.5]])
    );
    expect(dcPlus.data?.crossSection).toBeGreaterThan(2.5);
    expect(dcPlus.data?.manufacturerIzA).toBeUndefined();
    expect(dcPlus.data?.installationCondition).toBeUndefined();
    expect(dcPlus.data?.fuseSize).toBeGreaterThanOrEqual(20);

    // 2) AC sizeAcEdges: Auto-Kante mit geändertem Querschnitt (vorher 10 mm², neu 2,5 mm²) verliert manufacturerIzA,
    //    unveränderter Querschnitt behält es.
    const acNodes: Node[] = [
      n('shore', 'shorePower', { rating: 16 }),
      n('acload', 'acConsumer', { watts: 1000 }),
    ];
    const acChanged: CableEdge = {
      id: 'e-auto-ac-1',
      source: 'shore',
      target: 'acload',
      sourceHandle: 'ac_out',
      targetHandle: 'ac_in',
      data: {
        autoWired: true,
        edgeDomain: 'AC_230V',
        length: 2,
        crossSection: 2.5,
        installationCondition: 'datasheet',
        manufacturerIzA: 60,
      },
    };
    sizeAcEdges([acChanged], acNodes, new Map([['e-auto-ac-1', 10]]));
    expect(acChanged.data?.crossSection).toBe(2.5);
    expect(acChanged.data?.manufacturerIzA).toBeUndefined();
    expect(acChanged.data?.installationCondition).toBeUndefined();

    const acUnchanged: CableEdge = {
      id: 'e-auto-ac-2',
      source: 'shore',
      target: 'acload',
      sourceHandle: 'ac_out',
      targetHandle: 'ac_in',
      data: {
        autoWired: true,
        edgeDomain: 'AC_230V',
        length: 2,
        crossSection: 2.5,
        installationCondition: 'datasheet',
        manufacturerIzA: 20,
      },
    };
    sizeAcEdges([acUnchanged], acNodes, new Map([['e-auto-ac-2', 2.5]]));
    expect(acUnchanged.data?.crossSection).toBe(2.5);
    expect(acUnchanged.data?.manufacturerIzA).toBe(20);
    expect(acUnchanged.data?.installationCondition).toBe('datasheet');
  });

  describe('Datenblatt-Invalidierung auf hochdimensionierten Nutzerkanten', () => {
    it('verwirft veraltetes manufacturerIzA bei hochdimensionierter DC-Nutzerkante und liefert keine AMP-001-Verstöße in verifyPlan', () => {
      const nodes: Node[] = [
        n('bat', 'battery', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
        n('bus_p', 'busbar', { label: 'Plus-Schiene', role: 'plus', rating: 250 }),
        n('bus_m', 'busbar', { label: 'Minus-Schiene', role: 'minus', rating: 250 }),
        n('shunt', 'shunt', { rating: 500 }),
        n('load', 'consumer', { watts: 600 }), // ~46,9 A bei 12,8 V
      ];
      const userPlus: CableEdge = {
        id: 'e-user-dc-plus',
        source: 'bus_p',
        target: 'load',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          autoWired: false,
          edgeDomain: 'DC_12V',
          length: 2,
          crossSection: 1.5,
          installationCondition: 'datasheet',
          manufacturerIzA: 12,
        },
      };
      const userMinus: CableEdge = {
        id: 'e-user-dc-minus',
        source: 'load',
        target: 'bus_m',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: {
          autoWired: false,
          edgeDomain: 'DC_12V',
          length: 2,
          crossSection: 1.5,
          installationCondition: 'datasheet',
          manufacturerIzA: 12,
        },
      };

      const wired = performAutoWiring(nodes, [userPlus, userMinus]);
      expect(wired).not.toBeNull();

      const outPlus = wired!.edges.find((e) => e.id === 'e-user-dc-plus');
      const outMinus = wired!.edges.find((e) => e.id === 'e-user-dc-minus');
      expect(outPlus?.data?.crossSection).toBeGreaterThan(1.5);
      expect(outPlus?.data?.manufacturerIzA).toBeUndefined();
      expect(outPlus?.data?.installationCondition).toBeUndefined();
      expect(outPlus?.data?.fuseSize).toBeGreaterThanOrEqual(50);
      expect(outPlus?.data?.fuseWarning).not.toBe(true);

      expect(outMinus?.data?.crossSection).toBeGreaterThan(1.5);
      expect(outMinus?.data?.manufacturerIzA).toBeUndefined();
      expect(outMinus?.data?.installationCondition).toBeUndefined();

      const report = verifyPlan({ nodes: wired!.nodes, edges: wired!.edges });
      const amp001Violations = report.events.filter(
        (ev) => ev.ruleId.startsWith('AMP-001') && ev.kind === 'VIOLATION'
      );
      expect(amp001Violations).toEqual([]);
    });

    it('verwirft veraltetes manufacturerIzA bei hochdimensionierter AC-Nutzerkante, behält 16-A-Absicherung und liefert keine AMP-001-Verstöße', () => {
      const nodes: Node[] = [
        n('bat', 'battery', { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
        n('shore', 'shorePower', { rating: 16, hasRcd: true }),
        n('acload', 'acConsumer', { watts: 2000 }), // ~8,7 A bei 230 V, 16-A-CEE erzwingt ≥ 2,5 mm²
      ];
      const userAc: CableEdge = {
        id: 'e-user-ac',
        source: 'shore',
        target: 'acload',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: {
          autoWired: false,
          edgeDomain: 'AC_230V',
          length: 2,
          crossSection: 1.5,
          installationCondition: 'datasheet',
          manufacturerIzA: 10,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        },
      };

      const wired = performAutoWiring(nodes, [userAc]);
      expect(wired).not.toBeNull();

      const outAc = wired!.edges.find((e) => e.id === 'e-user-ac');
      expect(outAc?.data?.crossSection).toBeGreaterThanOrEqual(2.5);
      expect(outAc?.data?.manufacturerIzA).toBeUndefined();
      expect(outAc?.data?.installationCondition).toBeUndefined();
      expect(outAc?.data?.fuseSize).toBe(16);
      expect(outAc?.data?.fuseWarning).not.toBe(true);
      expect(outAc?.data?.acProtection).toEqual({
        kind: 'mcb',
        characteristic: 'B',
        breakingCapacityKA: 6,
      });

      const report = verifyPlan({ nodes: wired!.nodes, edges: wired!.edges });
      const amp001Violations = report.events.filter(
        (ev) => ev.ruleId.startsWith('AMP-001') && ev.kind === 'VIOLATION'
      );
      expect(amp001Violations).toEqual([]);
    });

    it('invalidiert manufacturerIzA auf Nutzerkanten bei fusedBusbar-Slot-Bump und Selektivitäts-Anhebung', () => {
      const nodes: Node[] = [
        n('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
        n('fb', 'fusedBusbar', {
          rating: 400,
          slot1Rating: 30,
          slot1FuseType: 'midi',
        }),
        n('load', 'consumer', { watts: 120 }), // ~9,4 A
      ];
      // 1) Upstream Nutzerkante (bat -> fb): 4 mm² mit manufacturerIzA = 20 A,
      //    Selektivität für Slot 1 (30 A * 1,6 = 48 A) erfordert Hochdimensionierung.
      const upstream: CableEdge = {
        id: 'e-user-up',
        source: 'bat',
        target: 'fb',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          autoWired: false,
          edgeDomain: 'DC_12V',
          length: 0.5,
          crossSection: 4,
          installationCondition: 'datasheet',
          manufacturerIzA: 20,
        },
      };
      const upstreamMinus: CableEdge = {
        id: 'e-user-up-m',
        source: 'fb',
        target: 'bat',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { autoWired: false, edgeDomain: 'DC_12V', length: 0.5, crossSection: 4 },
      };
      // 2) fusedBusbar-Slot-Nutzerkante: 1,5 mm² mit manufacturerIzA = 12 A unter 30-A-Slot
      const slotEdge: CableEdge = {
        id: 'e-user-slot1',
        source: 'fb',
        target: 'load',
        sourceHandle: 'slot-1-plus',
        targetHandle: 'plus',
        data: {
          autoWired: false,
          edgeDomain: 'DC_12V',
          length: 1,
          crossSection: 1.5,
          installationCondition: 'datasheet',
          manufacturerIzA: 12,
        },
      };
      const slotMinus: CableEdge = {
        id: 'e-user-slot1-m',
        source: 'load',
        target: 'fb',
        sourceHandle: 'minus',
        targetHandle: 'slot-1-minus',
        data: { autoWired: false, edgeDomain: 'DC_12V', length: 1, crossSection: 1.5 },
      };
      const edges = [upstream, upstreamMinus, slotEdge, slotMinus];

      applyFuseSizes(edges, nodes, volts(12.8), new Map(nodes.map((x) => [x.id, x])), edges);

      // fusedBusbar-Slot-Bump: 1,5 mm² -> ≥ 6 mm², Datenblatt-Iz gelöscht, kein fuseWarning
      expect(slotEdge.data?.crossSection).toBeGreaterThanOrEqual(6);
      expect(slotEdge.data?.manufacturerIzA).toBeUndefined();
      expect(slotEdge.data?.installationCondition).toBeUndefined();
      expect(slotEdge.data?.fuseWarning).toBe(false);

      // Selektivitäts-Anhebung: Upstream-Querschnitt erhöht, Datenblatt-Iz gelöscht, Sicherung ≥ 48 A
      expect(upstream.data?.crossSection).toBeGreaterThan(4);
      expect(upstream.data?.manufacturerIzA).toBeUndefined();
      expect(upstream.data?.installationCondition).toBeUndefined();
      expect(upstream.data?.fuseSize).toBeGreaterThanOrEqual(48);
    });

    it('invalidiert manufacturerIzA beim Aufrunden von Nicht-Norm-Nutzerquerschnitten (DC und AC)', () => {
      const dcNodes: Node[] = [
        n('bat', 'battery', { capacity: 100, nominalVoltage: 12.8 }),
        n('load', 'consumer', { watts: 180 }), // ~14 A
      ];
      const dcNonStd: CableEdge = {
        id: 'e-user-nonstd-dc',
        source: 'bat',
        target: 'load',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          autoWired: false,
          edgeDomain: 'DC_12V',
          length: 1,
          crossSection: 3, // Nicht-Norm -> 4 mm²
          installationCondition: 'datasheet',
          manufacturerIzA: 10,
        },
      };
      const dcNonStdMinus: CableEdge = {
        id: 'e-user-nonstd-dc-m',
        source: 'load',
        target: 'bat',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { autoWired: false, edgeDomain: 'DC_12V', length: 1, crossSection: 3 },
      };
      applyFuseSizes([dcNonStd, dcNonStdMinus], dcNodes, volts(12.8), undefined, [dcNonStd, dcNonStdMinus]);
      expect(dcNonStd.data?.crossSection).toBeGreaterThanOrEqual(4);
      expect(dcNonStd.data?.manufacturerIzA).toBeUndefined();
      expect(dcNonStd.data?.installationCondition).toBeUndefined();
      expect(dcNonStd.data?.fuseSize).toBeGreaterThanOrEqual(15);

      const acNodes: Node[] = [
        n('shore', 'shorePower', { rating: 16 }),
        n('acload', 'acConsumer', { watts: 1500 }),
      ];
      const acNonStd: CableEdge = {
        id: 'e-user-nonstd-ac',
        source: 'shore',
        target: 'acload',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: {
          autoWired: false,
          edgeDomain: 'AC_230V',
          length: 2,
          crossSection: 2, // Nicht-Norm -> 2,5 mm²
          installationCondition: 'datasheet',
          manufacturerIzA: 10,
        },
      };
      sizeAcEdges([acNonStd], acNodes);
      expect(acNonStd.data?.crossSection).toBe(2.5);
      expect(acNonStd.data?.manufacturerIzA).toBeUndefined();
      expect(acNonStd.data?.installationCondition).toBeUndefined();
      expect(acNonStd.data?.fuseSize).toBe(16);
    });

    it('erhält manufacturerIzA und D1-Nutzerfelder bei unverändertem Querschnitt und erhält custom-Umweltfelder bei Hochdimensionierung', () => {
      // 1) Unveränderte DC-Nutzerkante behält manufacturerIzA, installationCondition und D1-Felder
      const dcNodes: Node[] = [
        n('bat', 'battery', { capacity: 100, nominalVoltage: 12.8 }),
        n('load', 'consumer', { watts: 60 }), // ~4,7 A — 4 mm² reicht locker
      ];
      const unchangedDc: CableEdge = {
        id: 'e-user-unchanged-dc',
        source: 'bat',
        target: 'load',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          autoWired: false,
          edgeDomain: 'DC_12V',
          length: 1,
          crossSection: 4,
          installationCondition: 'datasheet',
          manufacturerIzA: 25,
          fuseType: 'ato',
          fuseOffset: 0.15,
          fuseBreakingCapacity: 1000,
          i2A: 16,
        },
      };
      const unchangedDcMinus: CableEdge = {
        id: 'e-user-unchanged-dc-m',
        source: 'load',
        target: 'bat',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { autoWired: false, edgeDomain: 'DC_12V', length: 1, crossSection: 4 },
      };
      sizeDcEdges([unchangedDc, unchangedDcMinus], dcNodes, [unchangedDc, unchangedDcMinus], volts(12.8));
      applyFuseSizes([unchangedDc, unchangedDcMinus], dcNodes, volts(12.8), undefined, [
        unchangedDc,
        unchangedDcMinus,
      ]);
      expect(unchangedDc.data?.crossSection).toBe(4);
      expect(unchangedDc.data?.manufacturerIzA).toBe(25);
      expect(unchangedDc.data?.installationCondition).toBe('datasheet');
      expect(unchangedDc.data?.fuseType).toBe('ato');
      expect(unchangedDc.data?.fuseOffset).toBe(0.15);
      expect(unchangedDc.data?.fuseBreakingCapacity).toBe(1000);
      expect(unchangedDc.data?.i2A).toBe(16);

      // 2) Nutzerkante mit installationCondition='custom' + manufacturerIzA:
      //    Bei Hochdimensionierung fällt nur manufacturerIzA weg; ambientC, bundledCircuits, cableInsulation bleiben.
      const customNodes: Node[] = [
        n('bat', 'battery', { capacity: 100, nominalVoltage: 12.8 }),
        n('load', 'consumer', { watts: 360 }), // ~28 A -> 1,5 mm² wird hochdimensioniert
      ];
      const customDc: CableEdge = {
        id: 'e-user-custom-dc',
        source: 'bat',
        target: 'load',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          autoWired: false,
          edgeDomain: 'DC_12V',
          length: 1,
          crossSection: 1.5,
          installationCondition: 'custom',
          ambientC: 45,
          bundledCircuits: 2,
          cableInsulation: 'PVC-70',
          manufacturerIzA: 12,
        },
      };
      const customDcMinus: CableEdge = {
        id: 'e-user-custom-dc-m',
        source: 'load',
        target: 'bat',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { autoWired: false, edgeDomain: 'DC_12V', length: 1, crossSection: 1.5 },
      };
      sizeDcEdges([customDc, customDcMinus], customNodes, [customDc, customDcMinus], volts(12.8));
      applyFuseSizes([customDc, customDcMinus], customNodes, volts(12.8), undefined, [
        customDc,
        customDcMinus,
      ]);
      expect(customDc.data?.crossSection).toBeGreaterThan(1.5);
      expect(customDc.data?.manufacturerIzA).toBeUndefined();
      expect(customDc.data?.installationCondition).toBe('custom');
      expect(customDc.data?.ambientC).toBe(45);
      expect(customDc.data?.bundledCircuits).toBe(2);
      expect(customDc.data?.cableInsulation).toBe('PVC-70');
      expect(customDc.data?.fuseSize).toBeGreaterThanOrEqual(30);
    });
  });

  describe('70-°C-Parität zwischen AutoWire und verifyPlan', () => {
    it('dimensioniert einen 12-V-Grenzfall (120 W, 5 m) auf 70-°C-Basis ohne VDR-Verstöße in verifyPlan', () => {
      const nodes: Node[] = [
        n('bat1', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        }),
        n('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 8 }),
      ];
      const edges: CableEdge[] = [
        {
          id: 'e-p',
          source: 'bat1',
          target: 'load1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 5 },
        },
        {
          id: 'e-m',
          source: 'load1',
          target: 'bat1',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { length: 5 },
        },
      ];
      sizeDcEdges(edges, nodes, edges, volts(12.8));
      applyFuseSizes(edges, nodes, volts(12.8), undefined, edges);

      // 10 A × 10 m / (47,76 × 0,384 V) ≈ 5,45 mm² → 6 mm² bei 70 °C
      expect(edges[0]!.data?.crossSection).toBeGreaterThanOrEqual(6);
      expect(edges[1]!.data?.crossSection).toBe(edges[0]!.data?.crossSection);

      const dropV = edgeVoltageDrop(amps(10), meters(5), mm2(edges[0]!.data!.crossSection!));
      const dropPct = (dropV / 12.8) * 100;
      expect(dropPct).toBeLessThanOrEqual(3);

      const report = verifyPlan({
        nodes,
        edges,
        options: { profile: 'PRACTICE', context: 'VEHICLE' },
      });
      const vdrViolations = report.events.filter(
        (ev) =>
          ev.kind === 'VIOLATION' &&
          (ev.ruleId === 'VDR-001-voltage-drop-edge' || ev.ruleId === 'VDR-002-voltage-drop-path')
      );
      expect(vdrViolations).toEqual([]);
    });
  });

  describe('Domänenisolierter kumulierter Spannungsfall (AC_230V & DC_12V)', () => {
    it('dimensioniert 2-Hop-230V-AC-Pfad (shorePower → transferSwitch → consumer230v) kumuliert auf ≤ 2,0 % (VDR-002)', () => {
      const nodes: Node[] = [
        n('shore', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
        n('ts', 'transferSwitch', { label: 'NVS', interlocked: true }),
        n('load', 'consumer230v', { label: 'Induktion', watts: 3200 }),
      ];
      // Jeweils 15 m bei ~13,9 A: einzeln würde 2,5 mm² (~2,98 V / 1,30 %) reichen,
      // kumuliert wären es ~2,59 % (> 2,0 %, VDR-002 FAIL, analog Probe 1A).
      const edges: CableEdge[] = [
        {
          id: 'e-ac-1',
          source: 'shore',
          target: 'ts',
          sourceHandle: 'ac_out',
          targetHandle: 'ac_shore_in',
          data: {
            edgeDomain: 'AC_230V',
            length: 15,
            crossSection: 2.5,
            acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
          },
        },
        {
          id: 'e-ac-2',
          source: 'ts',
          target: 'load',
          sourceHandle: 'ac_out',
          targetHandle: 'ac_in',
          data: {
            edgeDomain: 'AC_230V',
            length: 15,
            crossSection: 2.5,
            acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
          },
        },
      ];

      sizeAcEdges(edges, nodes);

      // Mindestens eine Kante wurde über 2,5 mm² angehoben, damit der Gesamtpfad ≤ 2,0 % liegt.
      expect((edges[0]!.data?.crossSection ?? 0) > 2.5 || (edges[1]!.data?.crossSection ?? 0) > 2.5).toBe(
        true
      );
      expect(edges[0]!.data?.dropWarning).not.toBe(true);
      expect(edges[1]!.data?.dropWarning).not.toBe(true);

      const nodeMap = new Map(nodes.map((node) => [node.id, node]));
      const upstreamAtTs = relevantCumulativeDrop('ts', nodeMap, edges, nodes, volts(230), 'AC_230V');
      const ownHop2 = edgeVoltageDrop(
        modelCurrentOf(nodes, edges, 'e-ac-2'),
        meters(15),
        edgeCrossSection(edges[1]!)
      );
      expect(((Number(upstreamAtTs) + Number(ownHop2)) / 230) * 100).toBeLessThanOrEqual(2.0);

      const report = verifyPlan({
        nodes,
        edges,
        options: { profile: 'CAMP_MODEL', context: 'VEHICLE' },
      });
      const vdr002Violations = report.events.filter(
        (ev) => ev.ruleId === 'VDR-002-voltage-drop-path' && ev.kind === 'VIOLATION'
      );
      expect(vdr002Violations).toHaveLength(0);
    });

    it('setzt dropWarning bei unlösbarem AC-Pfad (MAX_CROSS_SECTION) und räumt es bei kürzerem Pfad wieder ab', () => {
      const nodes: Node[] = [
        n('shore', 'shorePower', { label: 'Landstrom', rating: 32, hasRcd: true }),
        n('ts', 'transferSwitch', { label: 'NVS', interlocked: true }),
        n('load', 'consumer230v', { label: 'Heizung', watts: 6900 }), // 30 A
      ];
      // Extreme Länge (500 m + 500 m): selbst bei 185 mm² ~5,59 V > 4,6 V
      const edges: CableEdge[] = [
        {
          id: 'e-ac-long-1',
          source: 'shore',
          target: 'ts',
          sourceHandle: 'ac_out',
          targetHandle: 'ac_shore_in',
          data: { edgeDomain: 'AC_230V', length: 500, crossSection: 2.5 },
        },
        {
          id: 'e-ac-long-2',
          source: 'ts',
          target: 'load',
          sourceHandle: 'ac_out',
          targetHandle: 'ac_in',
          data: { edgeDomain: 'AC_230V', length: 500, crossSection: 2.5 },
        },
      ];

      sizeAcEdges(edges, nodes);
      expect(edges[0]!.data?.crossSection).toBe(185);
      expect(edges[1]!.data?.crossSection).toBe(185);
      expect(edges[0]!.data?.dropWarning).toBe(true);
      expect(edges[1]!.data?.dropWarning).toBe(true);

      // Plan verkürzen → neu dimensionieren: bestehender Querschnitt wird nie verkleinert,
      // aber dropWarning wird auf false zurückgesetzt.
      edges[0]!.data!.length = 5;
      edges[1]!.data!.length = 5;
      sizeAcEdges(edges, nodes);
      expect(edges[0]!.data?.crossSection).toBe(185);
      expect(edges[0]!.data?.dropWarning).toBe(false);
      expect(edges[1]!.data?.dropWarning).toBe(false);
    });

    it('invalidiert veraltetes manufacturerIzA und koordiniert Landstrom-Sicherung nach kumulierter AC-Hochdimensionierung', () => {
      const nodes: Node[] = [
        n('shore', 'shorePower', { label: 'Landstrom 16A', rating: 16 }),
        n('ts', 'transferSwitch', { label: 'NVS', interlocked: true }),
        n('load', 'consumer230v', { label: 'Boiler', watts: 3200 }),
      ];
      const edges: CableEdge[] = [
        {
          id: 'e-ac-ds-1',
          source: 'shore',
          target: 'ts',
          sourceHandle: 'ac_out',
          targetHandle: 'ac_shore_in',
          data: {
            edgeDomain: 'AC_230V',
            length: 25,
            crossSection: 2.5,
            installationCondition: 'datasheet',
            manufacturerIzA: 24,
          },
        },
        {
          id: 'e-ac-ds-2',
          source: 'ts',
          target: 'load',
          sourceHandle: 'ac_out',
          targetHandle: 'ac_in',
          data: { edgeDomain: 'AC_230V', length: 25, crossSection: 2.5 },
        },
      ];

      sizeAcEdges(edges, nodes);
      expect(edges[0]!.data?.crossSection).toBeGreaterThan(2.5);
      expect(edges[0]!.data?.manufacturerIzA).toBeUndefined();
      expect(edges[0]!.data?.fuseSize).toBe(16);
    });

    it('schließt ungestempelte AC-Eingangskanten an Kombi-Wechselrichtern aus buildIncomingDcEdges/sizeDcEdges aus', () => {
      const nodes: Node[] = [
        n('bat', 'battery', {
          label: 'LiFePO4 48V',
          nominalVoltage: 51.2,
          capacity: 100,
          chemistry: 'LiFePO4',
        }),
        n('shore', 'shorePower', { label: 'Landstrom', rating: 16 }),
        n('inv', 'inverter', {
          label: 'MultiPlus 3000',
          watts: 3000,
          continuousPower: 3000,
          hasTransferSwitch: true,
        }),
        n('acload', 'consumer230v', { label: 'Kaffeemaschine', watts: 2300 }),
      ];
      // Ungestempelte AC-Zuleitung (ohne edgeDomain) mit hohem eigenem Spannungsfall (~2,7 V)
      const unstampedAcIn: CableEdge = {
        id: 'e-ac-in-unstamped',
        source: 'shore',
        target: 'inv',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: { length: 15, crossSection: 1.5 },
      };
      const dcPlus: CableEdge = {
        id: 'e-dc-plus',
        source: 'bat',
        target: 'inv',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 0.5 },
      };
      const dcMinus: CableEdge = {
        id: 'e-dc-minus',
        source: 'inv',
        target: 'bat',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 0.5 },
      };
      const acOut: CableEdge = {
        id: 'e-ac-out',
        source: 'inv',
        target: 'acload',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: { edgeDomain: 'AC_230V', length: 2, crossSection: 2.5 },
      };
      const allEdges = [unstampedAcIn, dcPlus, dcMinus, acOut];

      sizeDcEdges([dcPlus, dcMinus], nodes, allEdges, volts(51.2));

      // Ohne AC-Leak bleibt die kurze 0,5-m-DC-Leitung realistisch (≤ 35 mm², nicht auf 185 mm² aufgebläht).
      expect(dcPlus.data?.crossSection).toBeLessThanOrEqual(35);
      expect(dcMinus.data?.crossSection).toBeLessThanOrEqual(35);
    });

    it('erhält DC-Spannungsfall-Prüfung am Wechselrichter-Eingang und startet AC-Ausgänge an inverter/powerstation/shorePower bei 0 V', () => {
      const nodes: Node[] = [
        n('bat', 'battery', { label: '48V Bank', nominalVoltage: 51.2, capacity: 100, chemistry: 'LiFePO4' }),
        n('bus', 'busbar', { label: 'Plus-Schiene', polarity: 'positive' }),
        n('inv', 'inverter', { label: 'WR 3000W', watts: 3000, continuousPower: 3000 }),
        n('ps', 'powerstation', { label: 'Powerstation', watts: 2000 }),
        n('acload', 'consumer230v', { label: 'Steckdose', watts: 1500 }),
      ];
      const dcHop1: CableEdge = {
        id: 'e-dc-1',
        source: 'bat',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 4, crossSection: 10 },
      };
      const dcHop2: CableEdge = {
        id: 'e-dc-2',
        source: 'bus',
        target: 'inv',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 4, crossSection: 10 },
      };
      const dcMinus: CableEdge = {
        id: 'e-dc-m',
        source: 'inv',
        target: 'bat',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 8, crossSection: 10 },
      };
      const acOut: CableEdge = {
        id: 'e-ac-out',
        source: 'inv',
        target: 'acload',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: { edgeDomain: 'AC_230V', length: 2, crossSection: 2.5 },
      };
      const allEdges = [dcHop1, dcHop2, dcMinus, acOut];
      const nodeMap = new Map(nodes.map((node) => [node.id, node]));

      // Vor sizeDcEdges: DC-Drop am Inverter ist deutlich > 0 V, AC-Drop am Inverter & Powerstation ist strikt 0 V.
      expect(
        Number(relevantCumulativeDrop('inv', nodeMap, allEdges, nodes, volts(51.2), 'DC_12V'))
      ).toBeGreaterThan(1);
      expect(Number(relevantCumulativeDrop('inv', nodeMap, allEdges, nodes, volts(230), 'AC_230V'))).toBe(0);
      expect(Number(relevantCumulativeDrop('ps', nodeMap, allEdges, nodes, volts(230), 'AC_230V'))).toBe(0);

      // sizeDcEdges dimensioniert die DC-Zuleitung zum Inverter weiterhin gegen das DC-Budget.
      sizeDcEdges([dcHop1, dcHop2, dcMinus], nodes, allEdges, volts(51.2));
      expect(dcHop1.data?.crossSection).toBeGreaterThan(10);
      expect(dcHop2.data?.crossSection).toBeGreaterThan(10);
    });
  });

  describe('Nodal-Conductance & Edge-Scoped Cut in applyFuseTypes', () => {
    it('behält unterdimensionierte 40-A-ATO-Sicherung bei fusedBusbar-Bypass NICHT bei und hebt auf tragende Bauform an', () => {
      const nodes: Node[] = [
        n('bat1', 'battery', {
          label: '200Ah LiFePO4',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          internalResistance: 3,
        }),
        n('lynx', 'fusedBusbar', {
          label: 'Lynx',
          rating: 500,
          slot1Rating: 200,
          slot1FuseType: 'classT',
        }),
        n('load1', 'consumer', { label: 'Last', watts: 360 }),
      ];
      const feed1: CableEdge = {
        id: 'e-auto-feed1',
        source: 'bat1',
        target: 'lynx',
        sourceHandle: 'plus',
        targetHandle: 'slot-1-plus',
        data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 50, autoWired: true },
      };
      const feed2: CableEdge = {
        id: 'e-auto-feed2',
        source: 'bat1',
        target: 'lynx',
        sourceHandle: 'plus',
        targetHandle: 'slot-2-plus',
        data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 50, autoWired: true },
      };
      const branch: CableEdge = {
        id: 'e-auto-branch',
        source: 'lynx',
        target: 'load1',
        sourceHandle: 'slot-3-plus',
        targetHandle: 'plus',
        data: {
          edgeDomain: 'DC_12V',
          length: 2.0,
          crossSection: 6,
          fuseSize: 40,
          fuseType: 'ato',
          fuseOffset: 0,
          autoWired: true,
        },
      };
      const allEdges = [feed1, feed2, branch];
      applyFuseTypes(allEdges, nodes, 12.8, allEdges);

      // 40-A-ATO (1 kA) darf bei ungesichertem Bypass auf Slot 2 NICHT behalten werden (I_k > 2,5 kA)
      expect(branch.data?.fuseType).not.toBe('ato');
      expect(branch.data?.fuseType).toBe('anl');
    });

    it('behält unterdimensionierte 40-A-MRBF-Sicherung (5 kA @ 24 V) bei Dual-Battery-Parallelfeedern NICHT bei und wählt ANL (6 kA)', () => {
      const nodes: Node[] = [
        n('bat1', 'battery', {
          label: 'Bat 1',
          role: 'house',
          bankId: 'house-24v',
          bankTopology: 'parallel',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 25.6,
          internalResistance: 6,
        }),
        n('bat2', 'battery', {
          label: 'Bat 2',
          role: 'house',
          bankId: 'house-24v',
          bankTopology: 'parallel',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 25.6,
          internalResistance: 6,
        }),
        n('busP', 'busbar', { label: 'Plus-Schiene', rating: 300 }),
        n('busM', 'busbar', { label: 'Minus-Schiene', rating: 300 }),
        n('load1', 'consumer', { label: 'Last', watts: 600 }),
      ];
      const f1p: CableEdge = {
        id: 'e-auto-f1p',
        source: 'bat1',
        target: 'busP',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1.5, crossSection: 25, autoWired: true },
      };
      const f2p: CableEdge = {
        id: 'e-auto-f2p',
        source: 'bat2',
        target: 'busP',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1.5, crossSection: 25, autoWired: true },
      };
      const f1m: CableEdge = {
        id: 'e-auto-f1m',
        source: 'busM',
        target: 'bat1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 1.5, crossSection: 25, autoWired: true },
      };
      const f2m: CableEdge = {
        id: 'e-auto-f2m',
        source: 'busM',
        target: 'bat2',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 1.5, crossSection: 25, autoWired: true },
      };
      const branch: CableEdge = {
        id: 'e-auto-branch',
        source: 'busP',
        target: 'load1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          edgeDomain: 'DC_12V',
          length: 2.0,
          crossSection: 10,
          fuseSize: 40,
          fuseType: 'mrbf',
          fuseOffset: 0,
          autoWired: true,
        },
      };
      const branchM: CableEdge = {
        id: 'e-auto-branch-m',
        source: 'load1',
        target: 'busM',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 2.0, crossSection: 10, autoWired: true },
      };
      const allEdges = [f1p, f2p, f1m, f2m, branch, branchM];
      applyFuseTypes([f1p, f2p, branch], nodes, 25.6, allEdges);

      // Bei I_k ≈ 5 646 A reicht 40-A-MRBF (5 kA @ 24 V) nicht → AutoWire wählt ANL (6 kA, 35–500 A)
      expect(branch.data?.fuseType).not.toBe('mrbf');
      expect(branch.data?.fuseType).toBe('anl');
    });
  });
});
