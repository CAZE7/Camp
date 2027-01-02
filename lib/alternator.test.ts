import { describe, expect, it } from 'vitest';
import type { CableEdgeData } from './domain/cableEdgeData';
import type { Edge, Node } from './domain/graph';
import { computeCableCurrents } from './electricalGraph/currentFlow';
import { resolveDcdcSideVoltages, resolveDcVoltageIslands } from './electricalGraph/dcVoltageIslands';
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

describe('lib/alternator — resolveDcdcSideVoltages mit Serien-Batteriebänken und gemeinsamer Minus-Schiene', () => {
  const pos = { x: 0, y: 0 };

  it('löst 12 V Starter → 2s 25,6 V Aufbaubank über gemeinsame Minus-Schiene auf (71,11 A bei 30 A / 90 %)', () => {
    const nodes: Node[] = [
      {
        id: 'starter',
        type: 'battery',
        position: pos,
        data: { label: 'Starterbatterie', role: 'starter', chemistry: 'AGM', nominalVoltage: 12 },
      },
      {
        id: 'dcdc',
        type: 'dcdcCharger',
        position: pos,
        data: { label: 'Ladebooster 30A', amps: 30, efficiency: 0.9 },
      },
      {
        id: 'neg-bus',
        type: 'busbar',
        position: pos,
        data: { label: 'Gemeinsame Minus-Schiene', role: 'negative' },
      },
      {
        id: 'h1',
        type: 'battery',
        position: pos,
        data: {
          label: 'Aufbau 1',
          role: 'house',
          chemistry: 'LiFePO4',
          capacity: 100,
          nominalVoltage: 12.8,
          bankId: 'house-24v',
          bankTopology: 'series',
        },
      },
      {
        id: 'h2',
        type: 'battery',
        position: pos,
        data: {
          label: 'Aufbau 2',
          role: 'house',
          chemistry: 'LiFePO4',
          capacity: 100,
          nominalVoltage: 12.8,
          bankId: 'house-24v',
          bankTopology: 'series',
        },
      },
    ];

    const edges: Edge[] = [
      // Pluspfad: Starter(+) → Booster(+) → Aufbau-2(+)
      {
        id: 'e-in-plus',
        source: 'starter',
        sourceHandle: 'plus',
        target: 'dcdc',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-out-plus',
        source: 'dcdc',
        sourceHandle: 'plus',
        target: 'h2',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      // Serienbrücke: Aufbau-1(+) → Aufbau-2(-)
      {
        id: 'e-series',
        source: 'h1',
        sourceHandle: 'plus',
        target: 'h2',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' },
      },
      // Gemeinsame Minus-Schiene verbindet Starter, Booster und Aufbaubank
      {
        id: 'e-starter-neg',
        source: 'starter',
        sourceHandle: 'minus',
        target: 'neg-bus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-dcdc-neg',
        source: 'dcdc',
        sourceHandle: 'minus',
        target: 'neg-bus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-house-neg',
        source: 'h1',
        sourceHandle: 'minus',
        target: 'neg-bus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' },
      },
    ];

    const sideVoltages = resolveDcdcSideVoltages('dcdc', nodes, edges, 25.6);
    expect(sideVoltages).toBeDefined();
    const { vIn, vOut } = sideVoltages!;
    expect(vIn).toBeCloseTo(12, 4);
    expect(vOut).toBeCloseTo(25.6, 4);

    const inputCurrent = calculateBoosterInputCurrent({
      outputAmps: 30,
      efficiency: 0.9,
      vIn,
      vOut,
    });
    expect(inputCurrent).toBeCloseTo(71.1111, 2);
  });

  it('löst 12 V Starter → 4s 51,2 V Aufbaubank über gemeinsame Minus-Schiene auf (142,22 A bei 30 A / 90 %)', () => {
    const mkHouse = (id: string): Node => ({
      id,
      type: 'battery',
      position: pos,
      data: {
        role: 'house',
        chemistry: 'LiFePO4',
        capacity: 100,
        nominalVoltage: 12.8,
        bankId: 'house-48v',
        bankTopology: 'series',
      },
    });
    const nodes: Node[] = [
      {
        id: 'starter',
        type: 'battery',
        position: pos,
        data: { role: 'starter', chemistry: 'AGM' },
      },
      {
        id: 'dcdc',
        type: 'dcdcCharger',
        position: pos,
        data: { amps: 30, efficiency: 90 },
      },
      {
        id: 'neg-bus',
        type: 'busbar',
        position: pos,
        data: { role: 'negative' },
      },
      mkHouse('h1'),
      mkHouse('h2'),
      mkHouse('h3'),
      mkHouse('h4'),
    ];

    const edges: Edge[] = [
      {
        id: 'e-in-plus',
        source: 'starter',
        sourceHandle: 'plus',
        target: 'dcdc',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-out-plus',
        source: 'dcdc',
        sourceHandle: 'plus',
        target: 'h4',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-s1',
        source: 'h1',
        sourceHandle: 'plus',
        target: 'h2',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-s2',
        source: 'h2',
        sourceHandle: 'plus',
        target: 'h3',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-s3',
        source: 'h3',
        sourceHandle: 'plus',
        target: 'h4',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-starter-neg',
        source: 'starter',
        sourceHandle: 'minus',
        target: 'neg-bus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-dcdc-neg',
        source: 'dcdc',
        sourceHandle: 'minus',
        target: 'neg-bus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-house-neg',
        source: 'h1',
        sourceHandle: 'minus',
        target: 'neg-bus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' },
      },
    ];

    const sideVoltages = resolveDcdcSideVoltages('dcdc', nodes, edges, 51.2);
    expect(sideVoltages).toBeDefined();
    const { vIn, vOut } = sideVoltages!;
    expect(vIn).toBeCloseTo(12, 4);
    expect(vOut).toBeCloseTo(51.2, 4);

    const inputCurrent = calculateBoosterInputCurrent({
      outputAmps: 30,
      efficiency: 90,
      vIn,
      vOut,
    });
    expect(inputCurrent).toBeCloseTo(142.2222, 2);
  });

  it('bleibt abwärtskompatibel für 12-V-Pläne ohne explizite nominalVoltage und ohne Serienbank', () => {
    const nodes: Node[] = [
      { id: 'starter', type: 'battery', position: pos, data: { role: 'starter', chemistry: 'AGM' } },
      { id: 'dcdc', type: 'dcdcCharger', position: pos, data: { amps: 30, efficiency: 90 } },
      { id: 'house', type: 'battery', position: pos, data: { role: 'house', chemistry: 'LiFePO4' } },
    ];
    const edges: Edge[] = [
      {
        id: 'e-in',
        source: 'starter',
        sourceHandle: 'plus',
        target: 'dcdc',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-out',
        source: 'dcdc',
        sourceHandle: 'plus',
        target: 'house',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
    ];

    expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 12.8)).toEqual({ vIn: 12.8, vOut: 12.8 });
  });

  it('folgt Plus-Sammelschienen per BFS und löst 2s2p-Bänke auch im Kanten-Fallback auf', () => {
    const sp = {
      role: 'house',
      chemistry: 'LiFePO4',
      capacity: 100,
      nominalVoltage: 12.8,
      bankId: 'bank-2s2p',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    };
    const nodes: Node[] = [
      { id: 'starter', type: 'battery', position: pos, data: { label: 'Starterbatterie', chemistry: 'AGM' } },
      { id: 'dcdc', type: 'dcdcCharger', position: pos, data: { amps: 30, efficiency: 90 } },
      { id: 'pos-bus', type: 'busbar', position: pos, data: { role: 'positive' } },
      { id: 'h1', type: 'battery', position: pos, data: sp },
      { id: 'h2', type: 'battery', position: pos, data: sp },
      { id: 'h3', type: 'battery', position: pos, data: sp },
      { id: 'h4', type: 'battery', position: pos, data: sp },
    ];
    const edges: Edge[] = [
      {
        id: 'e-in',
        source: 'starter',
        sourceHandle: 'plus',
        target: 'dcdc',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-out-bus',
        source: 'dcdc',
        sourceHandle: 'plus',
        target: 'pos-bus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-bus-bat',
        source: 'pos-bus',
        sourceHandle: 'plus',
        target: 'h4',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
    ];

    expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 25.6)).toEqual({ vIn: 12, vOut: 25.6 });
    // Ohne Kanten greift der Starter-/Aufbau-Fallback ebenfalls auf die 2s2p-Bankspannung zurück
    expect(resolveDcdcSideVoltages('dcdc', nodes, [], 25.6)).toEqual({ vIn: 12, vOut: 25.6 });
  });

  it('stoppt an Entkopplungswandlern und behält gemischte Batterie-Chemien bei Serienbänken exakt bei', () => {
    const nodes: Node[] = [
      { id: 'starter', type: 'battery', position: pos, data: { role: 'starter', chemistry: 'AGM' } },
      { id: 'dcdc-main', type: 'dcdcCharger', position: pos, data: { amps: 30, efficiency: 90 } },
      { id: 'bus-out', type: 'busbar', position: pos, data: { role: 'positive' } },
      // Zweiter DC-DC-Wandler hinter der Sammelschiene darf die BFS-Suche nicht weiterleiten
      { id: 'dcdc-decoupled', type: 'dcdcCharger', position: pos, data: { amps: 20, efficiency: 90 } },
      {
        id: 'isolated-48v',
        type: 'battery',
        position: pos,
        data: { role: 'house', chemistry: 'LiFePO4', nominalVoltage: 51.2 },
      },
      // 2s-Aufbaubank ohne explizite nominalVoltage (LiFePO4 → 12,8 V × 2 = 25,6 V)
      {
        id: 'h1',
        type: 'battery',
        position: pos,
        data: {
          role: 'house',
          chemistry: 'LiFePO4',
          bankId: 'house-2s',
          bankTopology: 'series',
          bankSeries: 2,
        },
      },
      {
        id: 'h2',
        type: 'battery',
        position: pos,
        data: {
          role: 'house',
          chemistry: 'LiFePO4',
          bankId: 'house-2s',
          bankTopology: 'series',
          bankSeries: 2,
        },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'e-in',
        source: 'starter',
        sourceHandle: 'plus',
        target: 'dcdc-main',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-out-bus',
        source: 'dcdc-main',
        sourceHandle: 'plus',
        target: 'bus-out',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-bus-decoupled',
        source: 'bus-out',
        sourceHandle: 'plus',
        target: 'dcdc-decoupled',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-decoupled-48v',
        source: 'dcdc-decoupled',
        sourceHandle: 'plus',
        target: 'isolated-48v',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-bus-h1',
        source: 'bus-out',
        sourceHandle: 'plus',
        target: 'h1',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
    ];

    expect(resolveDcdcSideVoltages('dcdc-main', nodes, edges, 12.8)).toEqual({
      vIn: 12.0,
      vOut: 25.6,
    });
  });

  it('skaliert bei großen Multi-Ladebooster-Graphen ohne quadratischen BFS-Kanten-Scan', () => {
    const buildTiledGraph = (tiles: number): { nodes: Node[]; edges: Edge[]; chargerIds: string[] } => {
      const nodes: Node[] = [];
      const edges: Edge[] = [];
      const chargerIds: string[] = [];

      for (let i = 0; i < tiles; i++) {
        const p = `t${i}-`;
        chargerIds.push(`${p}dcdc`);
        nodes.push(
          { id: `${p}starter`, type: 'battery', position: pos, data: { role: 'starter', chemistry: 'AGM' } },
          { id: `${p}fuse-in`, type: 'fuse', position: pos, data: { label: 'Sicherung' } },
          { id: `${p}dcdc`, type: 'dcdcCharger', position: pos, data: { amps: 30, efficiency: 90 } },
          { id: `${p}bus-p`, type: 'busbar', position: pos, data: { role: 'positive' } },
          { id: `${p}bus-m`, type: 'busbar', position: pos, data: { role: 'negative' } },
          {
            id: `${p}h1`,
            type: 'battery',
            position: pos,
            data: {
              role: 'house',
              chemistry: 'LiFePO4',
              nominalVoltage: 12.8,
              bankId: `${p}bank`,
              bankTopology: 'series',
              bankSeries: 2,
            },
          },
          {
            id: `${p}h2`,
            type: 'battery',
            position: pos,
            data: {
              role: 'house',
              chemistry: 'LiFePO4',
              nominalVoltage: 12.8,
              bankId: `${p}bank`,
              bankTopology: 'series',
              bankSeries: 2,
            },
          }
        );
        edges.push(
          {
            id: `${p}e1`,
            source: `${p}starter`,
            sourceHandle: 'plus',
            target: `${p}fuse-in`,
            targetHandle: 'plus',
            data: { edgeDomain: 'DC_12V' },
          },
          {
            id: `${p}e2`,
            source: `${p}fuse-in`,
            sourceHandle: 'plus',
            target: `${p}dcdc`,
            targetHandle: 'plus',
            data: { edgeDomain: 'DC_12V' },
          },
          {
            id: `${p}e3`,
            source: `${p}dcdc`,
            sourceHandle: 'plus',
            target: `${p}bus-p`,
            targetHandle: 'plus',
            data: { edgeDomain: 'DC_12V' },
          },
          {
            id: `${p}e4`,
            source: `${p}bus-p`,
            sourceHandle: 'plus',
            target: `${p}h1`,
            targetHandle: 'plus',
            data: { edgeDomain: 'DC_12V' },
          },
          {
            id: `${p}e5`,
            source: `${p}h1`,
            sourceHandle: 'plus',
            target: `${p}h2`,
            targetHandle: 'minus',
            data: { edgeDomain: 'DC_12V' },
          },
          {
            id: `${p}e6`,
            source: `${p}starter`,
            sourceHandle: 'minus',
            target: `${p}bus-m`,
            targetHandle: 'minus',
            data: { edgeDomain: 'DC_12V' },
          },
          {
            id: `${p}e7`,
            source: `${p}dcdc`,
            sourceHandle: 'minus',
            target: `${p}bus-m`,
            targetHandle: 'minus',
            data: { edgeDomain: 'DC_12V' },
          }
        );
      }

      return { nodes, edges, chargerIds };
    };

    const large = buildTiledGraph(20);
    for (const chargerId of large.chargerIds) {
      expect(resolveDcdcSideVoltages(chargerId, large.nodes, large.edges, 25.6)).toEqual({
        vIn: 12.0,
        vOut: 25.6,
      });
    }
  });

  it('trennt 12 V Starter und 25,6 V Serien-Aufbaubank über gemeinsame fusedBusbar-Minusslots (slot-1-minus..slot-4-minus) korrekt (71,11 A)', () => {
    const nodes: Node[] = [
      {
        id: 'starter',
        type: 'battery',
        position: pos,
        data: { label: 'Starterbatterie', role: 'starter', chemistry: 'AGM', nominalVoltage: 12 },
      },
      {
        id: 'dcdc',
        type: 'dcdcCharger',
        position: pos,
        data: { label: 'Ladebooster 30A', amps: 30, efficiency: 0.9 },
      },
      {
        id: 'fused-bus-1',
        type: 'fusedBusbar',
        position: pos,
        data: { label: 'Lynx Distributor 1' },
      },
      {
        id: 'fused-bus-2',
        type: 'fusedBusbar',
        position: pos,
        data: { label: 'Lynx Distributor 2' },
      },
      {
        id: 'h1',
        type: 'battery',
        position: pos,
        data: {
          label: 'Aufbau 1',
          role: 'house',
          chemistry: 'LiFePO4',
          capacity: 100,
          nominalVoltage: 12.8,
          bankId: 'house-24v',
          bankTopology: 'series',
        },
      },
      {
        id: 'h2',
        type: 'battery',
        position: pos,
        data: {
          label: 'Aufbau 2',
          role: 'house',
          chemistry: 'LiFePO4',
          capacity: 100,
          nominalVoltage: 12.8,
          bankId: 'house-24v',
          bankTopology: 'series',
        },
      },
    ];

    const edges: Edge<CableEdgeData>[] = [
      // Pluspfad: Starter(+) → Booster(+) → Aufbau-2(+)
      {
        id: 'e-in-plus',
        source: 'starter',
        sourceHandle: 'plus',
        target: 'dcdc',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      {
        id: 'e-out-plus',
        source: 'dcdc',
        sourceHandle: 'plus',
        target: 'h2',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      // Serienbrücke: Aufbau-1(+) → Aufbau-2(-)
      {
        id: 'e-series',
        source: 'h1',
        sourceHandle: 'plus',
        target: 'h2',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      // Gemeinsame Minus-Verteilung über fusedBusbar slot-1-minus..slot-4-minus inkl. Slot-Jumper
      {
        id: 'e-starter-neg',
        source: 'starter',
        sourceHandle: 'minus',
        target: 'fused-bus-1',
        targetHandle: 'slot-1-minus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      {
        id: 'e-dcdc-neg',
        source: 'dcdc',
        sourceHandle: 'minus',
        target: 'fused-bus-1',
        targetHandle: 'slot-2-minus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      {
        id: 'e-bus-jumper-neg',
        source: 'fused-bus-1',
        sourceHandle: 'slot-3-minus',
        target: 'fused-bus-2',
        targetHandle: 'slot-4-minus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      {
        id: 'e-house-neg',
        source: 'h1',
        sourceHandle: 'minus',
        target: 'fused-bus-2',
        targetHandle: 'slot-1-minus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
    ];

    const islandModel = resolveDcVoltageIslands(nodes, edges, { fallbackVoltageV: 25.6 });
    const inIsland = islandModel.islandById.get(islandModel.converterInputIslandId.get('dcdc') ?? '');
    const outIsland = islandModel.islandById.get(islandModel.converterOutputIslandId.get('dcdc') ?? '');
    expect(inIsland?.nominalVoltageV).toBeCloseTo(12, 4);
    expect(outIsland?.nominalVoltageV).toBeCloseTo(25.6, 4);

    const sideVoltages = resolveDcdcSideVoltages('dcdc', nodes, edges, 25.6);
    expect(sideVoltages).toEqual({ vIn: 12, vOut: 25.6 });
    expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 25.6, islandModel)).toEqual(sideVoltages);

    const inputCurrent = calculateBoosterInputCurrent({
      outputAmps: 30,
      efficiency: 0.9,
      vIn: sideVoltages!.vIn,
      vOut: sideVoltages!.vOut,
    });
    expect(inputCurrent).toBeCloseTo(71.1111, 2);

    const currents = computeCableCurrents({ nodes, edges });
    expect(currents.byEdgeId.get('e-in-plus')?.operatingCurrent).toBeCloseTo(71.11, 2);
  });

  it('ignoriert dc_in_minus und dc_out_minus bei der positiven Seitenpartitionierung', () => {
    const nodes: Node[] = [
      {
        id: 'starter',
        type: 'battery',
        position: pos,
        data: { label: 'Starter', role: 'starter', chemistry: 'AGM', nominalVoltage: 12 },
      },
      {
        id: 'dcdc',
        type: 'dcdcCharger',
        position: pos,
        data: { label: 'Booster 30A', amps: 30, efficiency: 0.9 },
      },
      {
        id: 'neg-bus',
        type: 'busbar',
        position: pos,
        data: { label: 'Minus', role: 'negative' },
      },
      {
        id: 'h1',
        type: 'battery',
        position: pos,
        data: {
          role: 'house',
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'house-24v',
          bankTopology: 'series',
        },
      },
      {
        id: 'h2',
        type: 'battery',
        position: pos,
        data: {
          role: 'house',
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'house-24v',
          bankTopology: 'series',
        },
      },
    ];

    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-in-plus',
        source: 'starter',
        sourceHandle: 'plus',
        target: 'dcdc',
        targetHandle: 'dc_in_plus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      {
        id: 'e-out-plus',
        source: 'dcdc',
        sourceHandle: 'dc_out_plus',
        target: 'h2',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      {
        id: 'e-series',
        source: 'h1',
        sourceHandle: 'plus',
        target: 'h2',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      {
        id: 'e-starter-neg',
        source: 'starter',
        sourceHandle: 'minus',
        target: 'neg-bus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      {
        id: 'e-dcdc-in-neg',
        source: 'neg-bus',
        sourceHandle: 'minus',
        target: 'dcdc',
        targetHandle: 'dc_in_minus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      {
        id: 'e-dcdc-out-neg',
        source: 'dcdc',
        sourceHandle: 'dc_out_minus',
        target: 'neg-bus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      {
        id: 'e-house-neg',
        source: 'h1',
        sourceHandle: 'minus',
        target: 'neg-bus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
    ];

    expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 25.6)).toEqual({ vIn: 12, vOut: 25.6 });
  });

  it('trennt 12 V Starter und 48 V Aufbaubank über fusedBusbar-Minusslots und dc_in_minus/dc_out_minus', () => {
    const nodes: Node[] = [
      {
        id: 'starter',
        type: 'battery',
        position: pos,
        data: { label: 'Starter', role: 'starter', chemistry: 'AGM', nominalVoltage: 12 },
      },
      {
        id: 'dcdc',
        type: 'dcdcCharger',
        position: pos,
        data: { label: 'Orion 12/48', amps: 15, efficiency: 0.9 },
      },
      {
        id: 'fused-bus',
        type: 'fusedBusbar',
        position: pos,
        data: { label: 'Lynx Distributor' },
      },
      {
        id: 'house-48v',
        type: 'battery',
        position: pos,
        data: { label: 'Aufbau 48V', role: 'house', chemistry: 'LiFePO4', nominalVoltage: 51.2 },
      },
    ];

    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-in-plus',
        source: 'starter',
        sourceHandle: 'plus',
        target: 'dcdc',
        targetHandle: 'dc_in_plus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      {
        id: 'e-out-plus',
        source: 'dcdc',
        sourceHandle: 'dc_out_plus',
        target: 'house-48v',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      {
        id: 'e-starter-neg',
        source: 'starter',
        sourceHandle: 'minus',
        target: 'fused-bus',
        targetHandle: 'slot-1-minus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      {
        id: 'e-dcdc-in-neg',
        source: 'fused-bus',
        sourceHandle: 'slot-2-minus',
        target: 'dcdc',
        targetHandle: 'dc_in_minus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      {
        id: 'e-dcdc-out-neg',
        source: 'dcdc',
        sourceHandle: 'dc_out_minus',
        target: 'fused-bus',
        targetHandle: 'slot-3-minus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
      {
        id: 'e-house-neg',
        source: 'house-48v',
        sourceHandle: 'minus',
        target: 'fused-bus',
        targetHandle: 'slot-4-minus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
    ];

    const sideVoltages = resolveDcdcSideVoltages('dcdc', nodes, edges, 51.2);
    expect(sideVoltages).toEqual({ vIn: 12, vOut: 51.2 });
    expect(
      calculateBoosterInputCurrent({
        outputAmps: 15,
        efficiency: 0.9,
        vIn: sideVoltages!.vIn,
        vOut: sideVoltages!.vOut,
      })
    ).toBeCloseTo(71.1111, 2);
  });

  it('fällt bei unvollständig verdrahtetem DC-DC-Booster sauber auf Batterie-Rollen zurück', () => {
    const nodes: Node[] = [
      {
        id: 'starter',
        type: 'battery',
        position: pos,
        data: { label: 'Starter', role: 'starter', chemistry: 'AGM', nominalVoltage: 12 },
      },
      {
        id: 'dcdc',
        type: 'dcdcCharger',
        position: pos,
        data: { label: 'Booster', amps: 30, efficiency: 0.9 },
      },
      {
        id: 'orphan-bus',
        type: 'busbar',
        position: pos,
        data: { label: 'Unverbundene Plus-Schiene', role: 'positive' },
      },
      {
        id: 'house',
        type: 'battery',
        position: pos,
        data: { label: 'Aufbau 24V', role: 'house', chemistry: 'LiFePO4', nominalVoltage: 25.6 },
      },
    ];

    // Nur Eingangsseite an leere Sammelschiene angeschlossen, Ausgang unverdrahtet
    const partialEdges: Edge<CableEdgeData>[] = [
      {
        id: 'e-orphan-in',
        source: 'orphan-bus',
        sourceHandle: 'plus',
        target: 'dcdc',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' } as CableEdgeData,
      },
    ];

    expect(resolveDcdcSideVoltages('dcdc', nodes, partialEdges, 12.8)).toEqual({
      vIn: 12,
      vOut: 25.6,
    });
  });

  it('liefert undefined bei voltage-conflict oder unassigned-bank-topology auf Eingangs- oder Ausgangsseite (Regel M)', () => {
    const mkEdge = (id: string, source: string, target: string): Edge<CableEdgeData> => ({
      id,
      source,
      target,
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { edgeDomain: 'DC_12V' } as CableEdgeData,
    });

    // 1. Ausgangsseite: voltage-conflict (12,8 V + 25,6 V)
    const outConflictNodes: Node[] = [
      {
        id: 'starter',
        type: 'battery',
        position: pos,
        data: { role: 'starter', chemistry: 'AGM', nominalVoltage: 12 },
      },
      { id: 'dcdc', type: 'dcdcCharger', position: pos, data: { amps: 30, efficiency: 92 } },
      { id: 'bus', type: 'busbar', position: pos, data: { role: 'positive' } },
      {
        id: 'h1',
        type: 'battery',
        position: pos,
        data: { role: 'house', chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'h2',
        type: 'battery',
        position: pos,
        data: { role: 'house', chemistry: 'LiFePO4', nominalVoltage: 25.6 },
      },
    ];
    const outEdges = [
      mkEdge('e-in', 'starter', 'dcdc'),
      mkEdge('e-out', 'dcdc', 'bus'),
      mkEdge('e-h1', 'bus', 'h1'),
      mkEdge('e-h2', 'bus', 'h2'),
    ];
    expect(resolveDcdcSideVoltages('dcdc', outConflictNodes, outEdges, 12.8)).toBeUndefined();

    // 2. Ausgangsseite: unassigned-bank-topology (2× 12,8 V ohne bankId/bankTopology)
    const outUnassignedNodes: Node[] = [
      {
        id: 'starter',
        type: 'battery',
        position: pos,
        data: { role: 'starter', chemistry: 'AGM', nominalVoltage: 12 },
      },
      { id: 'dcdc', type: 'dcdcCharger', position: pos, data: { amps: 30, efficiency: 92 } },
      { id: 'bus', type: 'busbar', position: pos, data: { role: 'positive' } },
      {
        id: 'h1',
        type: 'battery',
        position: pos,
        data: { role: 'house', chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'h2',
        type: 'battery',
        position: pos,
        data: { role: 'house', chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
    ];
    expect(resolveDcdcSideVoltages('dcdc', outUnassignedNodes, outEdges, 12.8)).toBeUndefined();

    // 3. Eingangsseite: voltage-conflict (12 V + 24 V)
    const inConflictNodes: Node[] = [
      {
        id: 's1',
        type: 'battery',
        position: pos,
        data: { role: 'starter', chemistry: 'AGM', nominalVoltage: 12 },
      },
      {
        id: 's2',
        type: 'battery',
        position: pos,
        data: { role: 'starter', chemistry: 'AGM', nominalVoltage: 24 },
      },
      { id: 'in-bus', type: 'busbar', position: pos, data: { role: 'positive' } },
      { id: 'dcdc', type: 'dcdcCharger', position: pos, data: { amps: 30, efficiency: 92 } },
      {
        id: 'house',
        type: 'battery',
        position: pos,
        data: { role: 'house', chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
    ];
    const inEdges = [
      mkEdge('e-s1', 's1', 'in-bus'),
      mkEdge('e-s2', 's2', 'in-bus'),
      mkEdge('e-in', 'in-bus', 'dcdc'),
      mkEdge('e-out', 'dcdc', 'house'),
    ];
    expect(resolveDcdcSideVoltages('dcdc', inConflictNodes, inEdges, 12.8)).toBeUndefined();

    // 4. Eingangsseite: unassigned-bank-topology (2× 12 V Starter in Bank ohne Topologie-Deklaration)
    const inUnassignedNodes: Node[] = [
      {
        id: 's1',
        type: 'battery',
        position: pos,
        data: { role: 'starter', chemistry: 'AGM', nominalVoltage: 12, bankId: 'starter-bank' },
      },
      {
        id: 's2',
        type: 'battery',
        position: pos,
        data: { role: 'starter', chemistry: 'AGM', nominalVoltage: 12, bankId: 'starter-bank' },
      },
      { id: 'in-bus', type: 'busbar', position: pos, data: { role: 'positive' } },
      { id: 'dcdc', type: 'dcdcCharger', position: pos, data: { amps: 30, efficiency: 92 } },
      {
        id: 'house',
        type: 'battery',
        position: pos,
        data: { role: 'house', chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
    ];
    expect(resolveDcdcSideVoltages('dcdc', inUnassignedNodes, inEdges, 12.8)).toBeUndefined();
  });

  it('löst batterielose Ausgangsinsel über outputVoltageV auf und liefert undefined ohne outputVoltageV (Regel M)', () => {
    const mkEdge = (
      id: string,
      source: string,
      target: string,
      sourceHandle = 'plus',
      targetHandle = 'plus'
    ): Edge<CableEdgeData> => ({
      id,
      source,
      target,
      sourceHandle,
      targetHandle,
      data: { edgeDomain: 'DC_12V' } as CableEdgeData,
    });

    const edges = [
      mkEdge('in_p', 'house', 'dcdc', 'plus', 'dc_in_plus'),
      mkEdge('out_p', 'dcdc', 'load', 'dc_out_plus', 'plus'),
    ];

    const declaredNodes: Node[] = [
      {
        id: 'house',
        type: 'battery',
        position: pos,
        data: { role: 'house', chemistry: 'LiFePO4', nominalVoltage: 51.2 },
      },
      {
        id: 'dcdc',
        type: 'dcdcCharger',
        position: pos,
        data: { amps: 30, efficiency: 90, outputVoltageV: 12 },
      },
      { id: 'load', type: 'consumer', position: pos, data: { watts: 240 } },
    ];
    const resolved = resolveDcdcSideVoltages('dcdc', declaredNodes, edges, 51.2);
    expect(resolved).toEqual({ vIn: 51.2, vOut: 12 });
    expect(
      calculateBoosterInputCurrent({
        outputAmps: 30,
        efficiency: 90,
        vIn: resolved!.vIn,
        vOut: resolved!.vOut,
      })
    ).toBeCloseTo(7.8125, 4);

    const omittedNodes: Node[] = [
      declaredNodes[0]!,
      { id: 'dcdc', type: 'dcdcCharger', position: pos, data: { amps: 30, efficiency: 90 } },
      declaredNodes[2]!,
    ];
    expect(resolveDcdcSideVoltages('dcdc', omittedNodes, edges, 51.2)).toBeUndefined();
  });
});
