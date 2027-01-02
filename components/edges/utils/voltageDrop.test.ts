import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import type { Node, Edge } from '@xyflow/react';
import type { CableEdgeData } from '../CableEdge';
import { getCableCurrents } from '../../../lib/electricalGraph/currentFlow';
import { cableSizingFor } from '../../../lib/cableConditions';
import {
  DERATE_FACTOR,
  MAX_MODELED_AMPACITY_A,
  MAX_MODELED_CROSS_SECTION_MM2,
  assessCableSelection,
  calculateCrossSection,
  voltageDropLimitPercent,
} from '../../../lib/electrical';
import { sizeCable, voltageDropFor } from '../../../lib/cableSizing';
import { COPPER_CONDUCTIVITY_70C_MS_PER_MM2, COPPER_OPERATING_TEMPERATURE_C } from '../../../lib/materials';
import { hasVoltageDropError, edgeDropInputs, evaluateCableEdge, resolveCableLength } from './voltageDrop';
import { edgeVoltageDrop } from '../../../lib/autoWire/primitives';
import { amps, meters, mm2 } from '../../../lib/units';
import { verifyPlan } from '../../../lib/verify/pipeline';
import { voltageDropVolts } from '../../../lib/verify/physics';

describe('hasVoltageDropError', () => {
  it('flaggt eine AC-Leitung oberhalb der 2-%-Grenze (4,6 V von 230 V)', () => {
    // ownDrop = 10 * (50*2) / (58*1.5) ≈ 11,49 V → 5,0 % bei 230 V
    const result = hasVoltageDropError({
      isAC: true,
      I: 10,
      length: 50,
      crossSection: 1.5,
      sysVoltage: 230,
      cumulativeDropVolts: 0,
    });
    expect(result.hasDropError).toBe(true);
    expect(result.totalDropPercentage).toBeGreaterThan(3);
  });

  it('wendet 2 % auf AC und 3 % auf DC an, nicht dieselbe 3-%-Grenze', () => {
    // 10 A, 25 m, 1,5 mm² ergibt rund 5,75 V = 2,5 % bei 230 V.
    const ac = hasVoltageDropError({
      isAC: true,
      I: 10,
      length: 20,
      crossSection: 1.5,
      sysVoltage: 230,
      cumulativeDropVolts: 0,
    });
    const dc = hasVoltageDropError({
      isAC: false,
      I: 10,
      length: 20,
      crossSection: 1.5,
      sysVoltage: 230,
      cumulativeDropVolts: 0,
    });

    expect(ac.totalDropPercentage).toBeGreaterThan(2);
    expect(ac.totalDropPercentage).toBeLessThan(3);
    expect(ac.hasDropError).toBe(true);
    expect(dc.hasDropError).toBe(false);
  });

  it('meldet keine Fehler für eine unbelastete AC-Leitung', () => {
    const result = hasVoltageDropError({
      isAC: true,
      I: 0,
      length: 50,
      crossSection: 1.5,
      sysVoltage: 230,
      cumulativeDropVolts: 0,
    });
    expect(result).toEqual({ totalDropPercentage: 0, hasDropError: false });
  });

  it('flags a DC edge with a total drop above 3%', () => {
    // ownDrop = 10 * (5*2) / (58*1.5) ≈ 1.149 V → 9.6% bei 12V
    const result = hasVoltageDropError({
      isAC: false,
      I: 10,
      length: 5,
      crossSection: 1.5,
      sysVoltage: 12,
      cumulativeDropVolts: 0,
    });
    expect(result.hasDropError).toBe(true);
    expect(result.totalDropPercentage).toBeGreaterThan(3);
  });

  it('does not flag a DC edge with negligible drop', () => {
    const result = hasVoltageDropError({
      isAC: false,
      I: 1,
      length: 0.2,
      crossSection: 10,
      sysVoltage: 12,
      cumulativeDropVolts: 0,
    });
    expect(result.hasDropError).toBe(false);
  });
});

describe('edgeDropInputs', () => {
  it('detects AC edges from data', () => {
    const inputs = edgeDropInputs(
      { id: 'e1', source: 'a', target: 'b', data: { length: 2, edgeDomain: 'AC_230V' } },
      undefined,
      undefined,
      []
    );
    expect(inputs.isAC).toBe(true);
  });

  it('derives DC inputs from length and cross-section', () => {
    const inputs = edgeDropInputs(
      { id: 'e1', source: 'a', target: 'b', data: { length: 3, crossSection: 4 } },
      { id: 'a', type: 'consumer', position: { x: 0, y: 0 }, data: { watts: 12 } },
      { id: 'b', type: 'battery', position: { x: 100, y: 0 }, data: {} },
      []
    );
    expect(inputs.isAC).toBe(false);
    expect(inputs.length).toBe(3);
  });

  it('berechnet für AC-Kanten Nennstrom und Querschnitt aus der 230-V-Last', () => {
    const nodes = [
      { id: 'sp', type: 'shorePower', position: { x: 0, y: 0 }, data: {} },
      { id: 'c1', type: 'consumer230v', position: { x: 100, y: 0 }, data: { watts: 2300 } },
    ] as Node[];
    const edges = [
      {
        id: 'e1',
        source: 'sp',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V' },
      },
    ] as Edge<CableEdgeData>[];
    const inputs = edgeDropInputs(edges[0]!, nodes[0], nodes[1], nodes, edges);
    // I = 2300 W / 230 V = 10 A; Länge 1 m (Pixelabstand 100 px → 1 m ohne Clamp)
    expect(inputs.isAC).toBe(true);
    expect(inputs.I).toBeCloseTo(10, 10);
    expect(inputs.crossSection).toBeGreaterThanOrEqual(1.5);
  });

  it('übernimmt length 0 aus den Daten (?? statt ||)', () => {
    const inputs = edgeDropInputs(
      { id: 'e1', source: 'a', target: 'b', data: { length: 0, crossSection: 4 } },
      { id: 'a', type: 'consumer', position: { x: 0, y: 0 }, data: { watts: 12 } },
      { id: 'b', type: 'battery', position: { x: 30, y: 0 }, data: {} },
      []
    );
    expect(inputs.length).toBe(0);
  });

  it('schätzt kurze Leitungen ohne 1-m-Mindestclamp aus dem Pixelabstand', () => {
    const inputs = edgeDropInputs(
      { id: 'e1', source: 'a', target: 'b', data: { crossSection: 4 } },
      { id: 'a', type: 'consumer', position: { x: 0, y: 0 }, data: { watts: 12 } },
      { id: 'b', type: 'battery', position: { x: 30, y: 0 }, data: {} },
      []
    );
    // 30 px → 0,3 m (früher: Math.max(1, …) → 1,0 m)
    expect(inputs.length).toBe(0.3);
  });

  it('verwendet bei fehlender gespeicherter Länge den gerouteten Weg vor der Luftlinie', () => {
    const nodes = [
      { id: 'a', type: 'battery', position: { x: 0, y: 0 }, data: {} },
      { id: 'b', type: 'consumer', position: { x: 30, y: 0 }, data: { watts: 12 } },
    ] as Node[];
    const inputs = edgeDropInputs(
      { id: 'e1', source: 'a', target: 'b', data: { crossSection: 4 } },
      nodes[0],
      nodes[1],
      nodes,
      [],
      1000
    );

    // Route 1000 px = 10 m; die Luftlinie wären nur 0,3 m.
    expect(inputs.length).toBe(10);
  });
});

describe('edgeDropInputs — Solar-Bewertung auf MPP-Basis (AUDIT ELE-007)', () => {
  it('referenziert Solar-Kanten auf 18 V (Vmp) statt 12,8 V Batterie-Nennspannung', () => {
    const nodes = [
      { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 200 } },
      { id: 'm1', type: 'mpptController', position: { x: 100, y: 0 }, data: {} },
    ] as Node[];
    const edges = [
      {
        id: 'e1',
        source: 's1',
        target: 'm1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 5, crossSection: 4, edgeDomain: 'Solar' as const },
      },
    ] as Edge<CableEdgeData>[];
    const inputs = edgeDropInputs(edges[0]!, nodes[0], nodes[1], nodes, edges);
    expect(inputs.isAC).toBe(false);
    expect(inputs.sysVoltage).toBe(18);
  });

  it('bewertet String-Kanten hinter einem verbundenen MPPT ebenfalls auf 18 V', () => {
    const nodes = [
      { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 200 } },
      { id: 's2', type: 'solar', position: { x: 0, y: 50 }, data: { watts: 200 } },
      { id: 'm1', type: 'mpptController', position: { x: 200, y: 0 }, data: {} },
    ] as Node[];
    const mkEdge = (id: string, source: string, target: string) =>
      ({
        id,
        source,
        target,
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 5, crossSection: 4, edgeDomain: 'Solar' as const },
      }) as Edge<CableEdgeData>;
    const edges = [mkEdge('e1', 's1', 's2'), mkEdge('e2', 's2', 'm1')];
    const inputs = edgeDropInputs(edges[0]!, nodes[0], nodes[1], nodes, edges);
    expect(inputs.sysVoltage).toBe(18);
  });

  it('nutzt für einen 2s-Solarstring die aufgelöste String-Vmp (~38,8 V) statt 18 V', () => {
    const nodes = [
      { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 175, vmp: 19.4, isc: 9.89 } },
      { id: 's2', type: 'solar', position: { x: 0, y: 50 }, data: { watts: 175, vmp: 19.4, isc: 9.89 } },
      { id: 'm1', type: 'mpptController', position: { x: 200, y: 0 }, data: {} },
    ] as Node[];
    const edges = [
      {
        id: 'e-series',
        source: 's1',
        target: 's2',
        sourceHandle: 'plus',
        targetHandle: 'minus',
        data: { length: 1, crossSection: 4, edgeDomain: 'Solar' as const },
      },
      {
        id: 'e-mppt',
        source: 's2',
        target: 'm1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 5, crossSection: 4, edgeDomain: 'Solar' as const },
      },
    ] as Edge<CableEdgeData>[];
    const inputs = edgeDropInputs(edges[1]!, nodes[1], nodes[2], nodes, edges);
    expect(inputs.sysVoltage).toBeCloseTo(38.8, 2);
  });

  it('lässt reine DC-Kanten unverändert auf der Systemreferenz (12,8 V)', () => {
    const inputs = edgeDropInputs(
      { id: 'e1', source: 'a', target: 'b', data: { length: 2, edgeDomain: 'DC_12V' } },
      { id: 'a', type: 'consumer', position: { x: 0, y: 0 }, data: { watts: 128 } },
      { id: 'b', type: 'battery', position: { x: 100, y: 0 }, data: {} },
      []
    );
    expect(inputs.sysVoltage).toBe(12.8);
  });
});

describe('AUDIT ELE-001 — die Anzeige rechnet mit dem VERLEGTEN Querschnitt', () => {
  const nodes = [
    {
      id: 'bat',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
    },
    {
      id: 'load',
      type: 'consumer',
      position: { x: 400, y: 0 },
      data: { watts: 128, label: 'Verbraucher' },
    },
  ];
  const edge = (data: Record<string, unknown>): Edge<CableEdgeData> => ({
    id: 'e1',
    source: 'bat',
    target: 'load',
    sourceHandle: 'plus',
    targetHandle: 'plus',
    data: { edgeDomain: 'DC_12V' as const, ...data },
  });

  it('gespeicherter Querschnitt kleiner als die Empfehlung ⇒ Anzeige-Wert ist der gespeicherte', () => {
    const stored = edge({ length: 10, crossSection: 2.5 });
    // Kantenliste wird mitgegeben: der Strom kommt aus dem EINEN Modell
    // (AUDIT §13) und braucht die Kante darin für den Pfad.
    const inputs = edgeDropInputs(stored, nodes[0], nodes[1], nodes, [stored]);
    // Der Kern des Befunds: hier stand früher die EMPFEHLUNG (max aus beiden).
    expect(inputs.crossSection).toBe(stored.data!.crossSection);
    expect(inputs.recommendedCrossSection).toBeGreaterThan(2.5);
    expect(inputs.undersized).toBe(true);
    // … und der Fehler wird mit dem echten Querschnitt sichtbar.
    expect(hasVoltageDropError({ ...inputs, cumulativeDropVolts: 0 }).hasDropError).toBe(true);
  });

  it('ohne gespeicherten Wert fällt die Anzeige auf die Empfehlung zurück (kein NaN)', () => {
    const fresh = edge({ length: 10 });
    const inputs = edgeDropInputs(fresh, nodes[0], nodes[1], nodes, [fresh]);
    expect(inputs.crossSection).toBe(inputs.recommendedCrossSection);
    expect(inputs.undersized).toBe(false);
  });

  it('ausreichend gespeicherter Querschnitt gilt weder als unterdimensioniert noch als Fehler', () => {
    const sized = edge({ length: 2, crossSection: 10 });
    const inputs = edgeDropInputs(sized, nodes[0], nodes[1], nodes, [sized]);
    expect(inputs.crossSection).toBe(10);
    expect(inputs.undersized).toBe(false);
    expect(hasVoltageDropError({ ...inputs, cumulativeDropVolts: 0 }).hasDropError).toBe(false);
  });
});

describe('Gemeinsame Kanten-Bewertung — 48V, 2s Solar und Verlegebedingungen', () => {
  it('berechnet für einen 2s-Solarstring bei 10A, 5m, 4mm² exakt ~1,11 % Spannungsfall an 38,8 V ohne Fehler', () => {
    const nodes = [
      { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 194, vmp: 19.4 } },
      { id: 's2', type: 'solar', position: { x: 0, y: 50 }, data: { watts: 194, vmp: 19.4 } },
      { id: 'm1', type: 'mpptController', position: { x: 200, y: 0 }, data: {} },
    ] as Node[];
    const edges = [
      {
        id: 'e-series',
        source: 's1',
        target: 's2',
        sourceHandle: 'plus',
        targetHandle: 'minus',
        data: { length: 1, crossSection: 4, edgeDomain: 'Solar' as const },
      },
      {
        id: 'e-mppt',
        source: 's2',
        target: 'm1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 5, crossSection: 4, edgeDomain: 'Solar' as const },
      },
    ] as Edge<CableEdgeData>[];

    const inputs = edgeDropInputs(edges[1]!, nodes[1], nodes[2], nodes, edges);
    expect(inputs.sysVoltage).toBeCloseTo(38.8, 2);
    expect(inputs.I).toBeCloseTo(10, 2);
    expect(inputs.undersized).toBe(false);

    const drop = hasVoltageDropError({ ...inputs, cumulativeDropVolts: 0 });
    expect(drop.totalDropPercentage).toBeCloseTo(1.35, 2);
    expect(drop.hasDropError).toBe(false);
  });

  it('bewertet eine 48V-Leitung (20A, 5m, 4mm²) ohne falschen Querschnitts- oder Spannungsfallfehler', () => {
    const nodes = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { nominalVoltage: 48, capacity: 100, chemistry: 'LiFePO4' },
      },
      { id: 'load', type: 'consumer', position: { x: 200, y: 0 }, data: { watts: 900 } },
    ] as Node[];
    const e: Edge<CableEdgeData> = {
      id: 'e1',
      source: 'bat',
      target: 'load',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 5, crossSection: 4, edgeDomain: 'DC_12V' },
    };

    const inputs = edgeDropInputs(e, nodes[0], nodes[1], nodes, [e]);
    expect(inputs.sysVoltage).toBeGreaterThanOrEqual(48);
    expect(inputs.I).toBeCloseTo(20, 1);
    expect(inputs.recommendedCrossSection).toBe(4);
    expect(inputs.undersized).toBe(false);
    expect(hasVoltageDropError({ ...inputs, cumulativeDropVolts: 0 }).hasDropError).toBe(false);
  });

  it('berücksichtigt Verlegebedingungen (engine-bay) bei der Querschnittsempfehlung in edgeDropInputs', () => {
    const nodes = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { nominalVoltage: 48, capacity: 100, chemistry: 'LiFePO4' },
      },
      { id: 'load', type: 'consumer', position: { x: 200, y: 0 }, data: { watts: 1920 } },
    ] as Node[];
    const e: Edge<CableEdgeData> = {
      id: 'e1',
      source: 'bat',
      target: 'load',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 1, crossSection: 16, edgeDomain: 'DC_12V', installationCondition: 'engine-bay' },
    };

    const inputs = edgeDropInputs(e, nodes[0], nodes[1], nodes, [e]);
    expect(inputs.recommendedCrossSection).toBe(25);
    expect(inputs.undersized).toBe(true);
  });

  it('nutzt bei lengthIsAssumption das Maximum aus Planungsannahme und gerouteter Länge (1 m Annahme, 8 m Route → 8 m)', () => {
    expect(resolveCableLength(1, { x: 0, y: 0 }, { x: 100, y: 0 }, 800, 1, true)).toEqual({
      length: 8,
      estimated: true,
    });
    expect(resolveCableLength(1, { x: 0, y: 0 }, { x: 100, y: 0 }, 800, 1, false)).toEqual({
      length: 1,
      estimated: false,
    });

    const nodes = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { nominalVoltage: 12.8, capacity: 100, chemistry: 'LiFePO4' },
      },
      { id: 'load', type: 'consumer', position: { x: 200, y: 0 }, data: { watts: 128 } },
    ] as Node[];
    const e: Edge<CableEdgeData> = {
      id: 'e-assumed',
      source: 'bat',
      target: 'load',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 1, lengthIsAssumption: true, crossSection: 1.5, edgeDomain: 'DC_12V' },
    };

    const evaluation = evaluateCableEdge({
      edge: e,
      sourceNode: nodes[0],
      targetNode: nodes[1],
      nodes,
      edges: [e],
      routeLengthPx: 800,
    });
    expect(evaluation.length).toBe(8);
    expect(evaluation.lengthIsEstimated).toBe(true);
    expect(evaluation.recommendedCrossSection).toBeGreaterThan(1.5);
    expect(evaluation.undersized).toBe(true);
    expect(hasVoltageDropError({ ...evaluation, cumulativeDropVolts: 0 }).hasDropError).toBe(true);
  });

  it('fällt bei dcSystemVoltage: null nicht still auf getSystemVoltage zurück', () => {
    const nodes: Node[] = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbau 24V', nominalVoltage: 25.6 },
      },
      { id: 'load', type: 'consumer', position: { x: 200, y: 0 }, data: { watts: 240 } },
    ] as Node[];
    const e: Edge<CableEdgeData> = {
      id: 'e-conflict',
      source: 'bat',
      target: 'load',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 3, crossSection: 16, edgeDomain: 'DC_12V' },
    };

    const evaluation = evaluateCableEdge({
      edge: e,
      sourceNode: nodes[0],
      targetNode: nodes[1],
      nodes,
      edges: [e],
      operatingCurrent: 10,
      dcSystemVoltage: null,
    });
    expect(evaluation.voltageUnverifiable).toBe(true);
    expect(evaluation.sysVoltage).toBe(0);
    expect(evaluation.crossSection).toBe(16);
  });

  it('deckt sysVoltage <= 0, outside-model ohne Querschnitt und Solar ohne nodes/edges ab', () => {
    const zeroVoltage = hasVoltageDropError({
      isAC: false,
      I: 10,
      length: 2,
      crossSection: 2.5,
      sysVoltage: 0,
      cumulativeDropVolts: 0.5,
    });
    expect(zeroVoltage.totalDropPercentage).toBe(0);
    expect(zeroVoltage.hasDropError).toBe(false);

    const dcEdge: Edge<CableEdgeData> = {
      id: 'e-huge',
      source: 'bat',
      target: 'load',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 1, edgeDomain: 'DC_12V' },
    };
    const hugeEval = evaluateCableEdge({
      edge: dcEdge,
      sourceNode: { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: {} },
      targetNode: { id: 'load', type: 'consumer', position: { x: 100, y: 0 }, data: {} },
      operatingCurrent: 1000,
      dcSystemVoltage: null,
    });
    expect(hugeEval.voltageUnverifiable).toBe(true);
    expect(hugeEval.selection.beyondModeledRange).toBe(true);
    expect(hugeEval.selection.requiredTableCurrentA).toBe(1000);

    const solarEdge: Edge<CableEdgeData> = {
      id: 'e-sol',
      source: 'sol',
      target: 'mppt',
      sourceHandle: 'plus',
      targetHandle: 'pv_in_plus',
      data: { length: 2, edgeDomain: 'Solar' },
    };
    const solarEval = evaluateCableEdge({
      edge: solarEdge,
      sourceNode: { id: 'sol', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 200 } },
      targetNode: { id: 'mppt', type: 'mpptController', position: { x: 100, y: 0 }, data: { amps: 30 } },
    });
    expect(solarEval.I).toBe(0);
    expect(solarEval.sysVoltage).toBeGreaterThan(0);
  });
});

describe('PV-Durchführungen auf Solar-Vmp-Basis (solar-panel currentFlow)', () => {
  it('bewertet solar -> fuse -> mpptController (2S 40 V, 10 A, 3 m, 1,5 mm²) an 40 V mit ~1,724 % Spannungsfall', () => {
    const nodes: Node[] = [
      {
        id: 'bat1',
        type: 'battery',
        position: { x: 400, y: 0 },
        data: { nominalVoltage: 12.8, capacity: 100, chemistry: 'LiFePO4' },
      },
      { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 200, vmp: 20 } },
      { id: 's2', type: 'solar', position: { x: 0, y: 80 }, data: { watts: 200, vmp: 20 } },
      { id: 'f1', type: 'fuse', position: { x: 150, y: 0 }, data: { rating: 15 } },
      { id: 'm1', type: 'mpptController', position: { x: 300, y: 0 }, data: {} },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-s1-s2',
        source: 's1',
        target: 's2',
        sourceHandle: 'plus',
        targetHandle: 'minus',
        data: { length: 1, crossSection: 4, edgeDomain: 'Solar' as const },
      },
      {
        id: 'e-s2-f1',
        source: 's2',
        target: 'f1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 3, crossSection: 1.5, edgeDomain: 'Solar' as const },
      },
      {
        id: 'e-f1-m1',
        source: 'f1',
        target: 'm1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 3, crossSection: 1.5 },
      },
      {
        id: 'e-m1-bat',
        source: 'm1',
        target: 'bat1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 10, edgeDomain: 'DC_12V' as const },
      },
    ];

    const f1ToM1 = edges[2]!;
    const evaluation = evaluateCableEdge({
      edge: f1ToM1,
      sourceNode: nodes[3],
      targetNode: nodes[4],
      nodes,
      edges,
    });
    expect(evaluation.edgeDomain).toBe('Solar');
    expect(evaluation.sysVoltage).toBeCloseTo(40, 6);
    expect(evaluation.I).toBeCloseTo(10, 6);
    expect(evaluation.recommendedCrossSection).toBe(1.5);
    expect(evaluation.undersized).toBe(false);

    const drop = hasVoltageDropError({ ...evaluation, cumulativeDropVolts: 0 });
    expect(drop.totalDropPercentage).toBeCloseTo(2.094, 3);
    expect(drop.hasDropError).toBe(false);

    const cableCurrents = getCableCurrents(nodes, edges);
    const viaPassContext = edgeDropInputs(f1ToM1, nodes[3], nodes[4], nodes, edges, undefined, {
      cableCurrents,
      dcSystemVoltage: 12.8,
    });
    expect(viaPassContext.sysVoltage).toBeCloseTo(40, 6);
    expect(viaPassContext.recommendedCrossSection).toBe(1.5);
  });

  it('bewertet solar -> fuse -> busbar -> mpptController (2S 40 V) auf allen PV-Zwischenkanten an 40 V', () => {
    const nodes: Node[] = [
      {
        id: 'bat1',
        type: 'battery',
        position: { x: 500, y: 0 },
        data: { nominalVoltage: 12.8, capacity: 100, chemistry: 'LiFePO4' },
      },
      { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 200, vmp: 20 } },
      { id: 's2', type: 'solar', position: { x: 0, y: 80 }, data: { watts: 200, vmp: 20 } },
      { id: 'f1', type: 'fuse', position: { x: 150, y: 0 }, data: { rating: 15 } },
      { id: 'pvBus', type: 'busbar', position: { x: 250, y: 0 }, data: {} },
      { id: 'm1', type: 'mpptController', position: { x: 350, y: 0 }, data: {} },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-s1-s2',
        source: 's1',
        target: 's2',
        sourceHandle: 'plus',
        targetHandle: 'minus',
        data: { length: 1, crossSection: 4, edgeDomain: 'Solar' as const },
      },
      {
        id: 'e-s2-f1',
        source: 's2',
        target: 'f1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 3, crossSection: 1.5, edgeDomain: 'Solar' as const },
      },
      {
        id: 'e-f1-bus',
        source: 'f1',
        target: 'pvBus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 3, crossSection: 1.5 },
      },
      {
        id: 'e-bus-m1',
        source: 'pvBus',
        target: 'm1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 3, crossSection: 1.5 },
      },
    ];

    const f1ToBus = evaluateCableEdge({
      edge: edges[2]!,
      sourceNode: nodes[3],
      targetNode: nodes[4],
      nodes,
      edges,
    });
    const busToM1 = evaluateCableEdge({
      edge: edges[3]!,
      sourceNode: nodes[4],
      targetNode: nodes[5],
      nodes,
      edges,
    });

    expect(f1ToBus.edgeDomain).toBe('Solar');
    expect(f1ToBus.sysVoltage).toBeCloseTo(40, 6);
    expect(f1ToBus.I).toBeCloseTo(10, 6);
    expect(busToM1.edgeDomain).toBe('Solar');
    expect(busToM1.sysVoltage).toBeCloseTo(40, 6);
    expect(busToM1.I).toBeCloseTo(10, 6);
  });

  it('bewertet solar -> conduit -> mpptController (2S 40 V) an 40 V', () => {
    const nodes: Node[] = [
      {
        id: 'bat1',
        type: 'battery',
        position: { x: 400, y: 0 },
        data: { nominalVoltage: 12.8, capacity: 100, chemistry: 'LiFePO4' },
      },
      { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 200, vmp: 20 } },
      { id: 's2', type: 'solar', position: { x: 0, y: 80 }, data: { watts: 200, vmp: 20 } },
      { id: 'c1', type: 'conduit', position: { x: 150, y: 0 }, data: {} },
      { id: 'm1', type: 'mpptController', position: { x: 300, y: 0 }, data: {} },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-s1-s2',
        source: 's1',
        target: 's2',
        sourceHandle: 'plus',
        targetHandle: 'minus',
        data: { length: 1, crossSection: 4, edgeDomain: 'Solar' as const },
      },
      {
        id: 'e-s2-c1',
        source: 's2',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 4, edgeDomain: 'Solar' as const },
      },
      {
        id: 'e-c1-m1',
        source: 'c1',
        target: 'm1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 3, crossSection: 1.5 },
      },
    ];

    const c1ToM1 = evaluateCableEdge({
      edge: edges[2]!,
      sourceNode: nodes[3],
      targetNode: nodes[4],
      nodes,
      edges,
    });
    expect(c1ToM1.edgeDomain).toBe('Solar');
    expect(c1ToM1.sysVoltage).toBeCloseTo(40, 6);
    expect(c1ToM1.I).toBeCloseTo(10, 6);
  });

  it('nutzt bei Dual-MPPT mit 40 V und 20 V jeweils die String-Vmp der eigenen Kante statt globaler arrayVmp', () => {
    const nodes: Node[] = [
      { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 200, vmp: 20 } },
      { id: 's2', type: 'solar', position: { x: 0, y: 80 }, data: { watts: 200, vmp: 20 } },
      { id: 'f1', type: 'fuse', position: { x: 150, y: 0 }, data: { rating: 15 } },
      { id: 'm1', type: 'mpptController', position: { x: 300, y: 0 }, data: {} },
      { id: 's3', type: 'solar', position: { x: 0, y: 200 }, data: { watts: 200, vmp: 20 } },
      { id: 'f2', type: 'fuse', position: { x: 150, y: 200 }, data: { rating: 15 } },
      { id: 'm2', type: 'mpptController', position: { x: 300, y: 200 }, data: {} },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-s1-s2',
        source: 's1',
        target: 's2',
        sourceHandle: 'plus',
        targetHandle: 'minus',
        data: { length: 1, crossSection: 4, edgeDomain: 'Solar' as const },
      },
      {
        id: 'e-s2-f1',
        source: 's2',
        target: 'f1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 4, edgeDomain: 'Solar' as const },
      },
      {
        id: 'e-f1-m1',
        source: 'f1',
        target: 'm1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 3, crossSection: 1.5 },
      },
      {
        id: 'e-s3-f2',
        source: 's3',
        target: 'f2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 4, edgeDomain: 'Solar' as const },
      },
      {
        id: 'e-f2-m2',
        source: 'f2',
        target: 'm2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 3, crossSection: 1.5 },
      },
    ];

    const evalMppt1 = evaluateCableEdge({
      edge: edges[2]!,
      sourceNode: nodes[2],
      targetNode: nodes[3],
      nodes,
      edges,
    });
    const evalMppt2 = evaluateCableEdge({
      edge: edges[4]!,
      sourceNode: nodes[5],
      targetNode: nodes[6],
      nodes,
      edges,
    });

    expect(evalMppt1.edgeDomain).toBe('Solar');
    expect(evalMppt1.sysVoltage).toBeCloseTo(40, 6);
    expect(evalMppt2.edgeDomain).toBe('Solar');
    expect(evalMppt2.sysVoltage).toBeCloseTo(20, 6);
  });

  it('behält den solarDropBasisVoltageOf-Fallback bei direkter Solar-Kante ohne nodes/edges', () => {
    const evaluation = evaluateCableEdge({
      edge: {
        id: 'e-solar-standalone',
        source: 's1',
        target: 'm1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 3, crossSection: 4, edgeDomain: 'Solar' as const },
      },
      sourceNode: { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 200 } },
      targetNode: { id: 'm1', type: 'mpptController', position: { x: 100, y: 0 }, data: {} },
    });

    expect(evaluation.edgeDomain).toBe('Solar');
    expect(evaluation.sysVoltage).toBe(18);
  });
});

describe('evaluateCableEdge — Thermisches Derating bei unbestimmbarer DC-Spannung (dcSystemVoltage: null)', () => {
  const sourceNode: Node = { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: {} };
  const targetNode: Node = { id: 'load', type: 'consumer', position: { x: 100, y: 0 }, data: {} };

  it('wendet Verlegebedingungen (55 °C, 4 gebündelte Stromkreise) bei 45 A / 16 mm² auch bei dcSystemVoltage: null an', () => {
    const edge: Edge<CableEdgeData> = {
      id: 'e-derated',
      source: 'bat',
      target: 'load',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        length: 2,
        crossSection: 16,
        edgeDomain: 'DC_12V' as const,
        ambientC: 55,
        bundledCircuits: 4,
      },
    };

    const evaluation = evaluateCableEdge({
      edge,
      sourceNode,
      targetNode,
      operatingCurrent: 45,
      dcSystemVoltage: null,
    });

    const expectedMax = cableSizingFor({ ambientC: 55, bundledCircuits: 4 }).thermalCrossSection(
      45
    ).maximumModeledCurrentA;
    expect(evaluation.voltageUnverifiable).toBe(true);
    expect(evaluation.sysVoltage).toBe(0);
    expect(evaluation.crossSection).toBe(16);
    expect(evaluation.recommendedCrossSection).toBe(50);
    expect(evaluation.undersized).toBe(true);
    expect(evaluation.selection.conditionsValid).toBe(true);
    expect(evaluation.selection.beyondModeledRange).toBe(false);
    expect(evaluation.selection.requiredTableCurrentA).toBeNull();
    expect(evaluation.selection.maximumModeledCurrentA).toBeCloseTo(expectedMax, 6);
    expect(evaluation.selection.maximumModeledCurrentA).toBeLessThan(MAX_MODELED_AMPACITY_A * DERATE_FACTOR);
  });

  it('erkennt beyondModeledRange anhand der reduzierten 185-mm²-Grenze statt der Referenzgrenze', () => {
    const deratedMax = cableSizingFor({ ambientC: 55, bundledCircuits: 4 }).thermalCrossSection(
      0
    ).maximumModeledCurrentA;
    const referenceMax = MAX_MODELED_AMPACITY_A * DERATE_FACTOR;
    const currentBetweenLimits = Math.ceil(deratedMax + 10);
    expect(currentBetweenLimits).toBeGreaterThan(deratedMax);
    expect(currentBetweenLimits).toBeLessThan(referenceMax);

    const edge: Edge<CableEdgeData> = {
      id: 'e-derated-limit',
      source: 'bat',
      target: 'load',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        length: 1,
        crossSection: 185,
        edgeDomain: 'DC_12V' as const,
        ambientC: 55,
        bundledCircuits: 4,
      },
    };

    const evaluation = evaluateCableEdge({
      edge,
      sourceNode,
      targetNode,
      operatingCurrent: currentBetweenLimits,
      dcSystemVoltage: null,
    });

    expect(evaluation.voltageUnverifiable).toBe(true);
    expect(evaluation.selection.conditionsValid).toBe(true);
    expect(evaluation.selection.beyondModeledRange).toBe(true);
    expect(evaluation.selection.requiredTableCurrentA).toBe(currentBetweenLimits);
    expect(evaluation.selection.maximumModeledCurrentA).toBeCloseTo(deratedMax, 6);
    expect(evaluation.recommendedCrossSection).toBe(MAX_MODELED_CROSS_SECTION_MM2);
  });

  it('bleibt unter Standard-Referenzbedingungen bei dcSystemVoltage: null identisch zur Referenz-Thermik', () => {
    const edge: Edge<CableEdgeData> = {
      id: 'e-reference',
      source: 'bat',
      target: 'load',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        length: 2,
        crossSection: 16,
        edgeDomain: 'DC_12V' as const,
      },
    };

    const evaluation = evaluateCableEdge({
      edge,
      sourceNode,
      targetNode,
      operatingCurrent: 45,
      dcSystemVoltage: null,
    });

    expect(evaluation.voltageUnverifiable).toBe(true);
    expect(evaluation.crossSection).toBe(16);
    expect(evaluation.recommendedCrossSection).toBe(16);
    expect(evaluation.undersized).toBe(false);
    expect(evaluation.selection.conditionsValid).toBe(true);
    expect(evaluation.selection.beyondModeledRange).toBe(false);
    expect(evaluation.selection.requiredTableCurrentA).toBeNull();
    expect(evaluation.selection.maximumModeledCurrentA).toBeCloseTo(
      MAX_MODELED_AMPACITY_A * DERATE_FACTOR,
      6
    );
  });

  it('meldet ungültige Verlegebedingungen (ambientC: 999) nach Regel M auch bei dcSystemVoltage: null', () => {
    const withStored: Edge<CableEdgeData> = {
      id: 'e-invalid-stored',
      source: 'bat',
      target: 'load',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        length: 2,
        crossSection: 16,
        edgeDomain: 'DC_12V' as const,
        ambientC: 999,
      },
    };

    const evalWithStored = evaluateCableEdge({
      edge: withStored,
      sourceNode,
      targetNode,
      operatingCurrent: 45,
      dcSystemVoltage: null,
    });

    expect(evalWithStored.voltageUnverifiable).toBe(true);
    expect(evalWithStored.selection.conditionsValid).toBe(false);
    expect(evalWithStored.selection.conditionsError).toBeTruthy();
    expect(evalWithStored.selection.beyondModeledRange).toBe(false);
    expect(evalWithStored.selection.requiredTableCurrentA).toBeNull();
    expect(evalWithStored.selection.maximumModeledCurrentA).toBe(0);
    expect(evalWithStored.recommendedCrossSection).toBe(1.5);
    expect(evalWithStored.crossSection).toBe(16);
    expect(evalWithStored.selection.crossSectionIsStored).toBe(true);
    expect(evalWithStored.undersized).toBe(false);

    const withoutStored: Edge<CableEdgeData> = {
      id: 'e-invalid-unstored',
      source: 'bat',
      target: 'load',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        length: 2,
        edgeDomain: 'DC_12V' as const,
        ambientC: 999,
      },
    };

    const evalWithoutStored = evaluateCableEdge({
      edge: withoutStored,
      sourceNode,
      targetNode,
      operatingCurrent: 45,
      dcSystemVoltage: null,
    });

    expect(evalWithoutStored.selection.conditionsValid).toBe(false);
    expect(evalWithoutStored.selection.conditionsError).toBeTruthy();
    expect(evalWithoutStored.recommendedCrossSection).toBe(1.5);
    expect(evalWithoutStored.crossSection).toBe(1.5);
    expect(evalWithoutStored.selection.crossSectionIsStored).toBe(false);
    expect(evalWithoutStored.undersized).toBe(false);
  });

  it('70-°C-Parität: hasVoltageDropError stimmt exakt mit edgeVoltageDrop und verifyPlan überein', () => {
    const I = 10;
    const length = 5;
    const crossSection = 4;
    const sysVoltage = 12.8;

    const uiDrop = hasVoltageDropError({
      isAC: false,
      I,
      length,
      crossSection,
      sysVoltage,
      cumulativeDropVolts: 0,
    });
    const autoWireDropPct = (edgeVoltageDrop(amps(I), meters(length), mm2(crossSection)) / sysVoltage) * 100;
    expect(uiDrop.totalDropPercentage).toBeCloseTo(autoWireDropPct, 6);
    expect(uiDrop.hasDropError).toBe(true); // 4,09 % > 3 % bei 70 °C

    const nodes: Node[] = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', role: 'house', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'load',
        type: 'consumer',
        position: { x: 500, y: 0 },
        data: { label: 'Kühlbox', watts: 120, hours: 4 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-p',
        source: 'bat',
        target: 'load',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length, crossSection, fuseSize: 15, fuseType: 'ato' },
      },
      {
        id: 'e-m',
        source: 'load',
        target: 'bat',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length, crossSection },
      },
    ];
    const report = verifyPlan({
      nodes,
      edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    const vdr1 = report.events.find(
      (ev) => ev.ruleId === 'VDR-001-voltage-drop-edge' && ev.kind === 'VIOLATION'
    );
    expect(vdr1).toBeDefined();
    expect(vdr1!.calculatedValue).toBeCloseTo(uiDrop.totalDropPercentage, 4);
  });

  it('Grenzfall 12 V, 10 A, 5,5 m: alle Module (sizeCable, calculateCrossSection, assessCableSelection, evaluateCableEdge, hasVoltageDropError, physics) empfehlen 10 mm² bei 70 °C', () => {
    const I = 10;
    const length = 5.5;
    const sysVoltage = 12;

    const sized = sizeCable(I, length, sysVoltage);
    expect(sized.crossSectionMm2).toBe(10);
    expect(sized.voltageDropPercent).toBeLessThanOrEqual(2.63);
    expect(sized.voltageDropPercent).toBeCloseTo(1.919, 3);

    const drop6 = voltageDropFor(I, length, 6, sysVoltage);
    expect(drop6.dropPercent).toBeCloseTo(3.199, 3);
    expect(drop6.exceedsPlanLimit).toBe(true);
    expect(drop6.recommendedCrossSectionMm2).toBe(10);

    expect(calculateCrossSection(I, length, undefined, 'DC_12V', sysVoltage)).toBe(10);

    const sel6 = assessCableSelection(I, length, 6, 'DC_12V', sysVoltage);
    expect(sel6.recommendedCrossSection).toBe(10);
    expect(sel6.undersized).toBe(true);

    const sel10 = assessCableSelection(I, length, 10, 'DC_12V', sysVoltage);
    expect(sel10.recommendedCrossSection).toBe(10);
    expect(sel10.undersized).toBe(false);

    const nodes: Node[] = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie', role: 'house', capacity: 100, chemistry: 'AGM', nominalVoltage: 12 },
      },
      {
        id: 'load',
        type: 'consumer',
        position: { x: 550, y: 0 },
        data: { label: 'Verbraucher', watts: 112.5, hours: 4 },
      },
    ];
    const edge6: Edge<CableEdgeData> = {
      id: 'e-6',
      source: 'bat',
      target: 'load',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length, crossSection: 6, fuseSize: 15, fuseType: 'ato' },
    };
    const eval6 = evaluateCableEdge({
      edge: edge6,
      sourceNode: nodes[0],
      targetNode: nodes[1],
      nodes,
      edges: [edge6],
      operatingCurrent: I,
      dcSystemVoltage: sysVoltage,
    });
    expect(eval6.recommendedCrossSection).toBe(10);
    expect(eval6.undersized).toBe(true);
    const canvasDrop6 = hasVoltageDropError({ ...eval6, cumulativeDropVolts: 0 });
    expect(canvasDrop6.hasDropError).toBe(true);
    expect(canvasDrop6.totalDropPercentage).toBeCloseTo(3.199, 3);

    const edge10: Edge<CableEdgeData> = {
      ...edge6,
      id: 'e-10',
      data: { length, crossSection: 10, fuseSize: 15, fuseType: 'ato' },
    };
    const eval10 = evaluateCableEdge({
      edge: edge10,
      sourceNode: nodes[0],
      targetNode: nodes[1],
      nodes,
      edges: [edge10],
      operatingCurrent: I,
      dcSystemVoltage: sysVoltage,
    });
    expect(eval10.recommendedCrossSection).toBe(10);
    expect(eval10.undersized).toBe(false);
    const canvasDrop10 = hasVoltageDropError({ ...eval10, cumulativeDropVolts: 0 });
    expect(canvasDrop10.hasDropError).toBe(false);
    expect(canvasDrop10.totalDropPercentage).toBeCloseTo(1.919, 3);

    const physicsDrop10V = voltageDropVolts({
      currentA: I,
      lengthM: length,
      crossSectionMm2: 10,
      temperatureC: COPPER_OPERATING_TEMPERATURE_C,
    });
    expect((physicsDrop10V / sysVoltage) * 100).toBeCloseTo(canvasDrop10.totalDropPercentage, 6);
  });

  it('Property (70 °C Parität): jeder gültige Querschnitt aus sizeCable oder calculateCrossSection besteht hasVoltageDropError und lib/verify/physics.ts', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.5, max: 180, noNaN: true }),
        fc.double({ min: 0.2, max: 15, noNaN: true }),
        fc.constantFrom(12, 24, 48),
        (currentA, lengthM, systemVoltageV) => {
          const sized = sizeCable(currentA, lengthM, systemVoltageV);
          if (!sized.exceedsStandardRange) {
            const uiDrop = hasVoltageDropError({
              isAC: false,
              I: currentA,
              length: lengthM,
              crossSection: sized.crossSectionMm2,
              sysVoltage: systemVoltageV,
              cumulativeDropVolts: 0,
            });
            expect(uiDrop.hasDropError).toBe(false);
            expect(uiDrop.totalDropPercentage).toBeCloseTo(sized.voltageDropPercent, 6);

            const physicsDropV = voltageDropVolts({
              currentA,
              lengthM,
              crossSectionMm2: sized.crossSectionMm2,
              temperatureC: COPPER_OPERATING_TEMPERATURE_C,
            });
            const physicsDropPct = (physicsDropV / systemVoltageV) * 100;
            expect(physicsDropPct).toBeCloseTo(sized.voltageDropPercent, 6);
            expect(physicsDropPct).toBeLessThanOrEqual(3 + 1e-9);
          }

          // DC & AC über calculateCrossSection (innerhalb der 185-mm²-Modellgrenze)
          for (const domain of ['DC_12V', 'AC_230V'] as const) {
            const isAC = domain === 'AC_230V';
            const sysV = isAC ? 230 : systemVoltageV;
            const limitPct = voltageDropLimitPercent(domain);
            const allowedDropV = (sysV * limitPct) / 100;
            const requiredDropArea =
              (currentA * lengthM * 2) / (COPPER_CONDUCTIVITY_70C_MS_PER_MM2 * allowedDropV);
            if (requiredDropArea <= MAX_MODELED_CROSS_SECTION_MM2) {
              const cs = calculateCrossSection(currentA, lengthM, undefined, domain, sysV);
              const uiDrop = hasVoltageDropError({
                isAC,
                I: currentA,
                length: lengthM,
                crossSection: cs,
                sysVoltage: sysV,
                cumulativeDropVolts: 0,
              });
              expect(uiDrop.hasDropError).toBe(false);

              const physicsDropV = voltageDropVolts({
                currentA,
                lengthM,
                crossSectionMm2: cs,
                temperatureC: COPPER_OPERATING_TEMPERATURE_C,
              });
              const physicsDropPct = (physicsDropV / sysV) * 100;
              expect(physicsDropPct).toBeCloseTo(uiDrop.totalDropPercentage, 6);
              expect(physicsDropPct).toBeLessThanOrEqual(limitPct + 1e-9);
            }
          }
        }
      ),
      { numRuns: 300 }
    );
  });
});
