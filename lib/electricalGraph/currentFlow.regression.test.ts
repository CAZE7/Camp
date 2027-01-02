/**
 * lib/electricalGraph/currentFlow.regression.test.ts — Auftrag §15:
 * Regresstests A, B, H und I gegen das Topologie-Strommodell.
 *
 * (C/D = batteryBank.test.ts, E/F = verify/protection.test.ts RCD-001,
 * G = verify/physics.test.ts `calculateCorrectedIz` — dort bereits besetzt.)
 *
 * Die Szenarien sind die EXAKTEN Fälle aus dem Audit
 * (`docs/AUDIT-STROMBERECHNUNG-2026-10.md`, RC-1): die alte Endpunkt-Heuristik
 * (`calculateEdgeCurrent`) stampfte den Plan-Gesamtstrom (158,7 A) auf JEDEN
 * Nebenast und jede Rückleitung. Diese Datei friert das korrekte
 * Segment-Verhalten ein, damit es nicht stillschweigend zurückkommt.
 */
import { describe, expect, it } from 'vitest';
import type { Node, Edge } from '@xyflow/react';
import { TEMPLATES_DICT } from '../../components/planner/templates';
import { performAutoWiring } from '../autoWire';
import { PLANNER_TEMPLATES } from '../planner/templateCatalog';
import { verifyPlan } from '../verify';
import {
  computeCableCurrents,
  getCableCurrents,
  summarizeNodeThroughCurrent,
  type CableCurrentModel,
} from './currentFlow';

type PlanNode = Node;
type PlanEdge = Edge;

const node = (id: string, type: string, data: Record<string, unknown>): PlanNode => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data,
});

const edge = (
  id: string,
  source: string,
  target: string,
  sourceHandle: string,
  targetHandle: string,
  data: Record<string, unknown> = {}
): PlanEdge => ({
  id,
  source,
  target,
  sourceHandle,
  targetHandle,
  data,
});

const modelOf = (nodes: PlanNode[], edges: PlanEdge[]): CableCurrentModel =>
  computeCableCurrents({ nodes, edges } as Parameters<typeof computeCableCurrents>[0]);

const labelOf = (nodes: PlanNode[], id: string): string => {
  const value = nodes.find((n) => n.id === id)?.data?.label;
  return typeof value === 'string' && value !== '' ? value : id;
};

const currentOf = (
  nodes: PlanNode[],
  edges: PlanEdge[],
  sourceLabel: string,
  targetLabel: string
): number => {
  const label = (id: string): string => labelOf(nodes, id);
  const found = edges.find((e) => label(e.source) === sourceLabel && label(e.target) === targetLabel);
  if (!found) throw new Error(`Kante ${sourceLabel} → ${targetLabel} nicht gefunden`);
  const entry = modelOf(nodes, edges).byEdgeId.get(found.id);
  if (entry?.operatingCurrent === null || entry?.operatingCurrent === undefined) {
    throw new Error(
      `Kante ${found.id}: Strom nicht bestimmt (${entry?.assumptions?.join('; ') ?? 'ohne Erklärung'})`
    );
  }
  return entry!.operatingCurrent as number;
};

/** Vollständig sortierte, JSON-serialisierbare Projektion des Modells. */
function modelJson(model: CableCurrentModel): string {
  const entries = [...model.byEdgeId.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(
      ([id, e]) =>
        [
          id,
          {
            operatingCurrent: e.operatingCurrent,
            calculationMethod: e.calculationMethod,
            voltage: e.voltage,
            direction: e.direction,
            contributors: e.contributingLoads
              .map((c) => [c.componentId, c.contribution, c.role])
              .sort((x, y) => (x[0] as string).localeCompare(y[0] as string)),
            upstream: [...(e.upstreamSources ?? [])].sort(),
            downstream: [...(e.downstreamLoads ?? [])].sort(),
            assumptions: [...(e.assumptions ?? [])].sort(),
          },
        ] as const
    );
  return JSON.stringify({
    edges: entries,
    notes: [...(model.notes ?? [])].sort(),
  });
}

describe('Auftrag §15 — Regresstests des Strommodells', () => {
  it('A — drei Lasten 10/20/5 A: Hauptstrang 35 A, jeder Zweig nur sein eigenes', () => {
    // 120 W / 240 W / 60 W bei 12 V = 10 / 20 / 5 A.
    const nodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie 200Ah', capacity: 200, chemistry: 'LiFePO4' }),
      node('bar', 'busbar', { label: 'Plus-Schiene' }),
      node('bar-', 'busbar', { label: 'Minus-Schiene' }),
      node('c1', 'consumer', { label: 'Last 10A', watts: 120 }),
      node('c2', 'consumer', { label: 'Last 20A', watts: 240 }),
      node('c3', 'consumer', { label: 'Last 5A', watts: 60 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-bat-bar', 'bat', 'bar', 'plus', 'plus'),
      edge('e-bat-bar-', 'bat', 'bar-', 'minus', 'minus'),
      edge('e-bar-c1', 'bar', 'c1', 'plus', 'plus'),
      edge('e-c1-bar-', 'c1', 'bar-', 'minus', 'minus'),
      edge('e-bar-c2', 'bar', 'c2', 'plus', 'plus'),
      edge('e-c2-bar-', 'c2', 'bar-', 'minus', 'minus'),
      edge('e-bar-c3', 'bar', 'c3', 'plus', 'plus'),
      edge('e-c3-bar-', 'c3', 'bar-', 'minus', 'minus'),
    ];

    // Hauptstrang: Summe der Zweige (10 + 20 + 5 = 35 A), Plus und Minus.
    expect(currentOf(nodes, edges, 'Batterie 200Ah', 'Plus-Schiene')).toBeCloseTo(35, 2);
    expect(currentOf(nodes, edges, 'Batterie 200Ah', 'Minus-Schiene')).toBeCloseTo(35, 2);

    // Jeder Zweig trägt NUR seine eigene Last — nie den Gesamtstrom.
    expect(currentOf(nodes, edges, 'Plus-Schiene', 'Last 10A')).toBeCloseTo(10, 2);
    expect(currentOf(nodes, edges, 'Plus-Schiene', 'Last 20A')).toBeCloseTo(20, 2);
    expect(currentOf(nodes, edges, 'Plus-Schiene', 'Last 5A')).toBeCloseTo(5, 2);
    // Rückleitungen: gleiche Werte, keine Doppelzählung.
    expect(currentOf(nodes, edges, 'Last 10A', 'Minus-Schiene')).toBeCloseTo(10, 2);
    expect(currentOf(nodes, edges, 'Last 20A', 'Minus-Schiene')).toBeCloseTo(20, 2);
    expect(currentOf(nodes, edges, 'Last 5A', 'Minus-Schiene')).toBeCloseTo(5, 2);
  });

  it('B — parallele Batteriepfade: 10-A-Last wird NICHT doppelt gezählt', () => {
    // Erklärte Parallel-Bank (2 × 12 V): jede Batterie trägt den Equal-Split,
    // die Last wird insgesamt EINMAL gezählt — die alte Heuristik hätte
    // beide Pfade mit der vollen Last belegen können.
    const nodes: PlanNode[] = [
      node('bat1', 'battery', {
        label: 'Batterie 1',
        capacity: 100,
        chemistry: 'LiFePO4',
        bankId: 'bank-1',
        bankTopology: 'parallel',
      }),
      node('bat2', 'battery', {
        label: 'Batterie 2',
        capacity: 100,
        chemistry: 'LiFePO4',
        bankId: 'bank-1',
        bankTopology: 'parallel',
      }),
      node('bar', 'busbar', { label: 'Plus-Schiene' }),
      node('bar-', 'busbar', { label: 'Minus-Schiene' }),
      node('c1', 'consumer', { label: 'Last 10A', watts: 120 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-bat1-bar', 'bat1', 'bar', 'plus', 'plus'),
      edge('e-bat1-bar-', 'bat1', 'bar-', 'minus', 'minus'),
      edge('e-bat2-bar', 'bat2', 'bar', 'plus', 'plus'),
      edge('e-bat2-bar-', 'bat2', 'bar-', 'minus', 'minus'),
      edge('e-bar-c1', 'bar', 'c1', 'plus', 'plus'),
      edge('e-c1-bar-', 'c1', 'bar-', 'minus', 'minus'),
    ];

    const i1 = currentOf(nodes, edges, 'Batterie 1', 'Plus-Schiene');
    const i2 = currentOf(nodes, edges, 'Batterie 2', 'Plus-Schiene');
    // Equal-Split zweier gleicher flexibler Quellen.
    expect(i1).toBeCloseTo(5, 2);
    expect(i2).toBeCloseTo(5, 2);
    // Summe der Parallelpfade = Last (10 A), NICHT 2 × 10 A.
    expect(i1 + i2).toBeCloseTo(10, 2);
    // Die Lastkante trägt die Last genau einmal.
    expect(currentOf(nodes, edges, 'Plus-Schiene', 'Last 10A')).toBeCloseTo(10, 2);
  });

  it('B2 — als parallel deklarierte Bank, aber in Reihe verdrahtet ⇒ Mismatch-Hinweis', () => {
    const nodes: PlanNode[] = [
      node('bat1', 'battery', {
        label: 'Batterie 1',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'haus',
        bankTopology: 'parallel',
      }),
      node('bat2', 'battery', {
        label: 'Batterie 2',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'haus',
        bankTopology: 'parallel',
      }),
      node('bar', 'busbar', { label: 'Plus-Schiene' }),
      node('bar-', 'busbar', { label: 'Minus-Schiene' }),
      node('c1', 'consumer', { label: 'Last 10A', watts: 120 }),
    ];
    const seriesWiredEdges: PlanEdge[] = [
      edge('e-series', 'bat1', 'bat2', 'plus', 'minus'),
      edge('e-bat2-bar', 'bat2', 'bar', 'plus', 'plus'),
      edge('e-bat1-bar-', 'bat1', 'bar-', 'minus', 'minus'),
      edge('e-bar-c1', 'bar', 'c1', 'plus', 'plus'),
      edge('e-c1-bar-', 'c1', 'bar-', 'minus', 'minus'),
    ];

    const mismatchModel = getCableCurrents(
      nodes as Parameters<typeof getCableCurrents>[0],
      seriesWiredEdges as Parameters<typeof getCableCurrents>[1]
    );
    expect(
      mismatchModel.notes.some(
        (note) =>
          note.includes('Bank „haus“') &&
          note.includes('deklariert Parallel') &&
          note.includes('2 Batterien in Reihe')
      )
    ).toBe(true);

    const parallelWiredEdges: PlanEdge[] = [
      edge('e-bat1-bar', 'bat1', 'bar', 'plus', 'plus'),
      edge('e-bat1-bar-', 'bat1', 'bar-', 'minus', 'minus'),
      edge('e-bat2-bar', 'bat2', 'bar', 'plus', 'plus'),
      edge('e-bat2-bar-', 'bat2', 'bar-', 'minus', 'minus'),
      edge('e-bar-c1', 'bar', 'c1', 'plus', 'plus'),
      edge('e-c1-bar-', 'c1', 'bar-', 'minus', 'minus'),
    ];
    const cleanModel = getCableCurrents(
      nodes as Parameters<typeof getCableCurrents>[0],
      parallelWiredEdges as Parameters<typeof getCableCurrents>[1]
    );
    expect(cleanModel.notes.some((note) => note.includes('deklariert Parallel'))).toBe(false);
  });

  it('H — dasselbe Plan 100× ⇒ bit-identisches Modell (kein Zustand, keine Race)', () => {
    const planNodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie 200Ah', capacity: 200, chemistry: 'LiFePO4' }),
      node('shunt', 'shunt', { label: 'Smart Shunt' }),
      node('bar', 'busbar', { label: 'Plus-Schiene' }),
      node('bar-', 'busbar', { label: 'Minus-Schiene' }),
      node('inv', 'inverter', { label: '1000W Inverter', watts: 1000, continuousPower: 1000 }),
      node('c230', 'consumer230v', { label: '230V Steckdose', watts: 600 }),
      node('c1', 'consumer', { label: 'LED-Beleuchtung', watts: 20 }),
      node('mppt', 'mpptController', { label: 'MPPT', amps: 30 }),
      node('solar', 'solar', { label: 'Solar 400W', watts: 400 }),
    ];
    const planEdges: PlanEdge[] = [
      edge('e-bat-shunt', 'bat', 'shunt', 'minus', 'minus'),
      edge('e-shunt-bar-', 'shunt', 'bar-', 'minus', 'minus'),
      edge('e-bat-bar', 'bat', 'bar', 'plus', 'plus'),
      edge('e-bar-inv', 'bar', 'inv', 'plus', 'plus'),
      edge('e-bar-inv-', 'bar-', 'inv', 'minus', 'minus'),
      edge('e-inv-c230', 'inv', 'c230', 'out', 'in', { edgeDomain: 'AC_230V' }),
      edge('e-bar-c1', 'bar', 'c1', 'plus', 'plus'),
      edge('e-c1-bar-', 'c1', 'bar-', 'minus', 'minus'),
      edge('e-solar-mppt', 'solar', 'mppt', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e-mppt-bar', 'mppt', 'bar', 'out', 'plus'),
    ];
    const baseline = modelJson(modelOf(planNodes, planEdges));
    for (let run = 0; run < 100; run += 1) {
      // Frische Kopien: kein Referenz-Cache, keine verbleibende
      // Iterationsreihenfolge — das Modell muss rein sein.
      const copyNodes = planNodes.map((n) => ({
        ...n,
        position: { ...n.position },
        data: { ...(n.data as object) },
      }));
      const copyEdges = planEdges.map((e) => ({ ...e, data: { ...(e.data as object) } }));
      expect(modelJson(modelOf(copyNodes, copyEdges)), `Run ${run} weicht vom Basismodell ab`).toBe(baseline);
    }
  });

  it('I — Gold-Regression des 158,7-A-Falls: Hauptstrang trägt den Topologie-Strom, Nebenäste nicht', () => {
    // Der Originalbefund: „Kabel 200Ah Lithium → Smart Shunt: Ib = 158.7 A“ —
    // die Endpunkt-Heuristik hatte den Plan-Gesamtstrom auf jede Kante ohne
    // Endpunkt-Regel gestempelt. Dieser Plan (= Golden-Master-Plan
    // `inverter`) wird durch AutoWire geführt; der Strom pro Segment wird
    // eingefroren: Hauptstrang = Inverter-Eingang + DC-Last, LED-Zweig =
    // LED-Last, Inverter-Kabel = Inverter-Eingang.
    const nodes: PlanNode[] = [
      node('battery-1', 'battery', { label: '200Ah Lithium', capacity: 200, chemistry: 'LiFePO4' }),
      node('inverter-1', 'inverter', { label: '1000W Inverter', watts: 1000, continuousPower: 1000 }),
      node('cons-230v', 'consumer230v', { label: '230V Steckdose', watts: 600 }),
      node('cons-light', 'consumer', { label: 'LED-Beleuchtung', watts: 20 }),
    ];
    const wired = performAutoWiring(
      nodes as Parameters<typeof performAutoWiring>[0],
      [] as Parameters<typeof performAutoWiring>[1]
    );
    if (!wired) throw new Error('performAutoWiring lieferte null');
    const wNodes = wired.nodes as PlanNode[];
    const wEdges = wired.edges as PlanEdge[];
    const model = modelOf(wNodes, wEdges);

    const label = (id: string): string => labelOf(wNodes, id);
    const byPair = (src: string, tgt: string): number => {
      const e = wEdges.find((x) => label(x.source) === src && label(x.target) === tgt);
      if (!e) throw new Error(`Kante ${src} → ${tgt} fehlt`);
      const entry = model.byEdgeId.get(e.id);
      if (entry?.operatingCurrent === null || entry?.operatingCurrent === undefined) {
        throw new Error(`Kante ${e.id} nicht bestimmt`);
      }
      return entry!.operatingCurrent as number;
    };

    // 1000 W / 12 V / 0,85 = 98,04 A Inverter-Eingang; LED 20 W / 12 V = 1,67 A.
    const inverterIn = 1000 / 12 / 0.85; // 98,04 A
    const ledA = 20 / 12; // 1,67 A
    const mainA = inverterIn + ledA; // 99,71 A

    // Hauptstrang: Batterie → Shunt → Minus-Schiene und Batterie → Hauptschalter → Plus-Schiene.
    expect(byPair('200Ah Lithium', 'Smart Shunt')).toBeCloseTo(mainA, 1);
    expect(byPair('Smart Shunt', 'Minus-Schiene')).toBeCloseTo(mainA, 1);
    expect(byPair('200Ah Lithium', 'Batterie-Hauptschalter')).toBeCloseTo(mainA, 1);
    expect(byPair('Batterie-Hauptschalter', 'Plus-Schiene')).toBeCloseTo(mainA, 1);

    // Nebenäste tragen NUR ihre eigene Last — nie den Hauptstrang (RC-1-Fix).
    // Die LED hängt hinter dem Sicherungskasten: Schiene→Kasten und
    // Kasten→LED tragen je die LED-Last, nicht den Hauptstrang.
    expect(byPair('Plus-Schiene', '12V Sicherungskasten')).toBeCloseTo(ledA, 2);
    expect(byPair('12V Sicherungskasten', 'LED-Beleuchtung')).toBeCloseTo(ledA, 2);
    expect(byPair('Minus-Schiene', 'LED-Beleuchtung')).toBeCloseTo(ledA, 2);
    expect(byPair('Plus-Schiene', '1000W Inverter')).toBeCloseTo(inverterIn, 1);

    // Zweiter Originalbefund: „Kabel Minus Busbar → Sicherungskasten:
    // Ib = 158.7 A“ — Sicherungen sind einpolig im Plus-Pfad; Auto-Wire legt
    // daher gar keine Minus-Rückleitung mehr an den Sicherungskasten (die
    // LED-Rückleitung läuft direkt über die Minus-Schiene).
    const hasMinusToFuse = wEdges.some(
      (e) =>
        (label(e.source) === 'Minus-Schiene' && label(e.target) === '12V Sicherungskasten') ||
        (label(e.source) === '12V Sicherungskasten' && label(e.target) === 'Minus-Schiene')
    );
    expect(hasMinusToFuse).toBe(false);

    // Der historische Befund ist ausgeschlossen: KEINE Kante, die nicht der
    // Batterie-Hauptstrang (Batterie→Shunt, Batterie→Hauptschalter,
    // Hauptschalter→Plus-Schiene, Shunt→Minus-Schiene) ist, trägt den
    // Hauptstrang-Strom. Das Inverter-Kabel trägt (fast) denselben Wert und
    // wird mitgeduldet; alle übrigen Kanten (LED-Zweig, Rückleitung ohne Last,
    // AC) müssen deutlich darunter liegen.
    const isMainOrInverter = (e: PlanEdge): boolean => {
      const s = label(e.source);
      const t = label(e.target);
      return (
        s === '200Ah Lithium' ||
        s === 'Batterie-Hauptschalter' ||
        s === 'Smart Shunt' ||
        s === '1000W Inverter' ||
        t === 'Batterie-Hauptschalter' ||
        t === 'Smart Shunt' ||
        t === '1000W Inverter'
      );
    };
    for (const e of wEdges) {
      if (isMainOrInverter(e)) continue;
      const entry = model.byEdgeId.get(e.id);
      if (!entry || entry.operatingCurrent === null) continue;
      expect(
        entry.operatingCurrent,
        `Kante ${e.id} (${label(e.source)} → ${label(e.target)}) trägt Hauptstrang-Strom (RC-1-Regression)`
      ).toBeLessThan(mainA - 1);
    }
  });
});

describe('AC-Ladegerät: Eingangsstrom wird aus der DC-Ladeleistung umgerechnet', () => {
  it('30 A DC-Ladestrom an 12,8 V ergeben ≈ 1,86 A AC, nicht 30 A', () => {
    const nodes: PlanNode[] = [
      node('shore-1', 'shorePower', { label: 'Landstrom', rating: 16 }),
      node('charger-ac', 'acBatteryCharger', { label: 'AC-Ladegerät', amps: 30 }),
      node('bat-1', 'battery', {
        label: '100Ah LiFePO4',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 4,
      }),
    ];
    const edges: PlanEdge[] = [
      edge('e-shore-charger', 'shore-1', 'charger-ac', 'plus', 'plus', { edgeDomain: 'AC_230V', length: 2 }),
      edge('e-charger-bat', 'charger-ac', 'bat-1', 'plus', 'plus', { length: 1, crossSection: 10 }),
      edge('e-bat-charger-minus', 'bat-1', 'charger-ac', 'minus', 'minus', { length: 1, crossSection: 10 }),
    ];
    // P_DC = 30 A × 12,8 V = 384 W; AC = 384 W / (230 V × 0,9) = 1,855 A.
    expect(currentOf(nodes, edges, 'Landstrom', 'AC-Ladegerät')).toBeCloseTo(1.86, 2);
  });
});

describe('MPPT-Ladeausgang liegt auf Batteriespannung', () => {
  const solarPlan = (
    watts: number,
    nominalVoltage: number,
    mpptAmps: number
  ): { nodes: PlanNode[]; edges: PlanEdge[] } => {
    const nodes: PlanNode[] = [
      node('bat-1', 'battery', {
        label: 'Batterie',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage,
        internalResistance: 4,
      }),
      node('mppt-1', 'mpptController', { label: 'MPPT', amps: mpptAmps, maxPvVoltage: 150 }),
      node('pv-1', 'solar', { label: 'Panel', watts, voc: 24, isc: watts / 18 + 1 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-pv-mppt', 'pv-1', 'mppt-1', 'plus', 'plus', {
        edgeDomain: 'Solar',
        length: 3,
        crossSection: 4,
      }),
      edge('e-mppt-bat', 'mppt-1', 'bat-1', 'plus', 'plus', { length: 1, crossSection: 16 }),
      edge('e-bat-mppt-minus', 'bat-1', 'mppt-1', 'minus', 'minus', { length: 1, crossSection: 16 }),
    ];
    return { nodes, edges };
  };

  it('400 W an 12,8 V (95 % Wirkungsgrad): 29,69 A Batteriestrom (Energieerhaltung)', () => {
    const plan = solarPlan(400, 12.8, 50);
    expect(currentOf(plan.nodes, plan.edges, 'MPPT', 'Batterie')).toBeCloseTo((400 * 0.95) / 12.8, 2);
  });

  it('200 W an 12,8 V (95 % Wirkungsgrad): 14,84 A', () => {
    const plan = solarPlan(200, 12.8, 30);
    expect(currentOf(plan.nodes, plan.edges, 'MPPT', 'Batterie')).toBeCloseTo((200 * 0.95) / 12.8, 2);
  });

  it('500 W an 25,6 V (95 % Wirkungsgrad): 18,55 A', () => {
    const plan = solarPlan(500, 25.6, 30);
    expect(currentOf(plan.nodes, plan.edges, 'MPPT', 'Batterie')).toBeCloseTo((500 * 0.95) / 25.6, 2);
  });

  it('niedrigerer MPPT-Wirkungsgrad (80 %) reduziert den Batteriestrom statt Leistung zu erzeugen', () => {
    const plan = solarPlan(400, 12.8, 50);
    const mppt = plan.nodes.find((n) => n.id === 'mppt-1')!;
    mppt.data.efficiency = 0.8;
    const batteryA = currentOf(plan.nodes, plan.edges, 'MPPT', 'Batterie');
    expect(batteryA).toBeCloseTo((400 * 0.8) / 12.8, 2);
    expect(batteryA! * 12.8).toBeLessThanOrEqual(400);
  });

  it('begrenzt auf den Ausgangsnennstrom des Reglers', () => {
    const plan = solarPlan(600, 12.8, 30);
    expect(currentOf(plan.nodes, plan.edges, 'MPPT', 'Batterie')).toBeCloseTo(30, 2);
  });
});

describe('PV-Stringströme und Erklärungen nutzen NsMp-Topologie und Panel-Vmp', () => {
  it('36-V-Panel (400 W, vmp=36 V) rechnet 11,11 A bei 36 V statt 22,22 A bei 18 V', () => {
    const nodes: PlanNode[] = [
      node('bat-1', 'battery', {
        label: 'Batterie',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      node('mppt-1', 'mpptController', { label: 'MPPT', amps: 50, maxPvVoltage: 100 }),
      node('pv-1', 'solar', { label: '400W 36V', watts: 400, vmp: 36 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-pv', 'pv-1', 'mppt-1', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e-bat', 'mppt-1', 'bat-1', 'plus', 'plus'),
    ];
    const model = computeCableCurrents({ nodes, edges });
    const explanation = model.byEdgeId.get('e-pv');
    expect(explanation?.operatingCurrent).toBeCloseTo(400 / 36, 2);
    expect(explanation?.voltage).toBeCloseTo(36, 2);
  });

  it('2s1p Reihenschaltung (2 × 200 W / 18 V) trägt einfachen Stringstrom 11,11 A bei 36 V', () => {
    const nodes: PlanNode[] = [
      node('bat-1', 'battery', {
        label: 'Batterie',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      node('mppt-1', 'mpptController', { label: 'MPPT', amps: 50, maxPvVoltage: 100 }),
      node('pv-1', 'solar', { label: 'Panel 1', watts: 200, vmp: 18 }),
      node('pv-2', 'solar', { label: 'Panel 2', watts: 200, vmp: 18 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-series', 'pv-1', 'pv-2', 'plus', 'minus', { edgeDomain: 'Solar' }),
      edge('e-home', 'pv-2', 'mppt-1', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e-bat', 'mppt-1', 'bat-1', 'plus', 'plus'),
    ];
    const model = computeCableCurrents({ nodes, edges });
    const home = model.byEdgeId.get('e-home');
    expect(home?.operatingCurrent).toBeCloseTo(200 / 18, 2);
    expect(home?.voltage).toBeCloseTo(36, 2);
    expect(home?.upstreamSources).toEqual(['pv-1', 'pv-2']);
    // MPPT-Ausgang nutzt die volle 400-W-Leistung beider Panels: (400 * 0.95) / 12.8 = 29.69 A
    expect(model.byEdgeId.get('e-bat')?.operatingCurrent).toBeCloseTo((400 * 0.95) / 12.8, 2);
  });

  it('1s2p Parallelschaltung (2 × 200 W / 18 V) addiert die Ströme auf dem Sammelkabel (22,22 A bei 18 V)', () => {
    const nodes: PlanNode[] = [
      node('bat-1', 'battery', {
        label: 'Batterie',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      node('mppt-1', 'mpptController', { label: 'MPPT', amps: 50, maxPvVoltage: 100 }),
      node('pv-1', 'solar', { label: 'Panel 1', watts: 200, vmp: 18 }),
      node('pv-2', 'solar', { label: 'Panel 2', watts: 200, vmp: 18 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-par', 'pv-1', 'pv-2', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e-home', 'pv-2', 'mppt-1', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e-bat', 'mppt-1', 'bat-1', 'plus', 'plus'),
    ];
    const model = computeCableCurrents({ nodes, edges });
    expect(model.byEdgeId.get('e-par')?.operatingCurrent).toBeCloseTo(200 / 18, 2);
    expect(model.byEdgeId.get('e-home')?.operatingCurrent).toBeCloseTo(400 / 18, 2);
    expect(model.byEdgeId.get('e-home')?.voltage).toBeCloseTo(18, 2);
  });

  it('mehrdeutige Solar-Speisung auf zwei MPPTs bleibt null', () => {
    const nodes: PlanNode[] = [
      node('mppt-1', 'mpptController', { label: 'MPPT 1', amps: 30 }),
      node('mppt-2', 'mpptController', { label: 'MPPT 2', amps: 30 }),
      node('pv-1', 'solar', { label: 'Panel 1', watts: 200, vmp: 18 }),
    ];
    const edges: PlanEdge[] = [
      edge('e1', 'pv-1', 'mppt-1', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e2', 'pv-1', 'mppt-2', 'plus', 'plus', { edgeDomain: 'Solar' }),
    ];
    const model = computeCableCurrents({ nodes, edges });
    expect(model.byEdgeId.get('e1')?.operatingCurrent).toBeNull();
    expect(model.byEdgeId.get('e2')?.operatingCurrent).toBeNull();
  });
});

describe('Elektroblock (EBL) — DC-Durchleitung bei anliegendem Landstrom', () => {
  const buildEblPlan = (options: {
    loadWatts: number;
    withShorePower: boolean;
    withBattery?: boolean;
    connectBattery?: boolean;
  }): { nodes: PlanNode[]; edges: PlanEdge[] } => {
    const { loadWatts, withShorePower, withBattery = true, connectBattery = true } = options;
    const nodes: PlanNode[] = [
      node('ebl', 'electroblock', { label: 'Schaudt EBL 99', amps: 18 }),
      node('load1', 'consumer', { label: '12V Verbraucher', watts: loadWatts }),
    ];
    const edges: PlanEdge[] = [
      edge('e-ebl-load-p', 'ebl', 'load1', 'plus', 'plus'),
      edge('e-load-ebl-m', 'load1', 'ebl', 'minus', 'minus'),
    ];
    if (withBattery) {
      nodes.unshift(node('bat', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }));
      if (connectBattery) {
        edges.unshift(
          edge('e-bat-ebl-p', 'bat', 'ebl', 'plus', 'plus'),
          edge('e-bat-ebl-m', 'bat', 'ebl', 'minus', 'minus')
        );
      }
    }
    if (withShorePower) {
      nodes.push(node('shore', 'shorePower', { label: 'Landstrom' }));
      edges.push(edge('e-shore-ebl', 'shore', 'ebl', 'ac_out', 'ac_in', { edgeDomain: 'AC_230V' }));
    }
    return { nodes, edges };
  };

  it('ohne Landstrom: 480-W-Last (40 A) fließt durch den EBL zur Aufbaubatterie', () => {
    const { nodes, edges } = buildEblPlan({ loadWatts: 480, withShorePower: false });
    const model = modelOf(nodes, edges);

    expect(model.byEdgeId.get('e-bat-ebl-p')?.operatingCurrent).toBeCloseTo(40, 2);
    expect(model.byEdgeId.get('e-bat-ebl-m')?.operatingCurrent).toBeCloseTo(40, 2);
    expect(model.byEdgeId.get('e-ebl-load-p')?.operatingCurrent).toBeCloseTo(40, 2);
    expect(model.byEdgeId.get('e-load-ebl-m')?.operatingCurrent).toBeCloseTo(40, 2);
    expect(model.notes.some((n) => n.includes('keinen Versorgungspfad'))).toBe(false);
  });

  it('mit Landstrom und Last > Ladestrom (40 A > 18 A): Batterie-Kabel trägt 40 A, keine Doppelzählung, keine falsche Warnung', () => {
    const { nodes, edges } = buildEblPlan({ loadWatts: 480, withShorePower: true });
    const model = modelOf(nodes, edges);

    // Worst-Case max(loadFlow = 40 A, chargeFlow = 18 A) = 40 A
    expect(model.byEdgeId.get('e-bat-ebl-p')?.operatingCurrent).toBeCloseTo(40, 2);
    expect(model.byEdgeId.get('e-bat-ebl-m')?.operatingCurrent).toBeCloseTo(40, 2);
    // Keine Doppelzählung auf der Lastleitung durch (a4b)
    expect(model.byEdgeId.get('e-ebl-load-p')?.operatingCurrent).toBeCloseTo(40, 2);
    expect(model.byEdgeId.get('e-load-ebl-m')?.operatingCurrent).toBeCloseTo(40, 2);
    // Keine falsche Versorgungspfad-Warnung
    expect(model.notes.some((n) => n.includes('keinen Versorgungspfad'))).toBe(false);
  });

  it('mit Landstrom und Ladestrom > Last (18 A > 10 A): Batterie-Kabel trägt 18 A Ladestrom, Lastkabel 10 A', () => {
    const { nodes, edges } = buildEblPlan({ loadWatts: 120, withShorePower: true });
    const model = modelOf(nodes, edges);

    // Worst-Case max(loadFlow = 10 A, chargeFlow = 18 A) = 18 A
    expect(model.byEdgeId.get('e-bat-ebl-p')?.operatingCurrent).toBeCloseTo(18, 2);
    expect(model.byEdgeId.get('e-bat-ebl-m')?.operatingCurrent).toBeCloseTo(18, 2);
    expect(model.byEdgeId.get('e-ebl-load-p')?.operatingCurrent).toBeCloseTo(10, 2);
    expect(model.byEdgeId.get('e-load-ebl-m')?.operatingCurrent).toBeCloseTo(10, 2);
    expect(model.notes.some((n) => n.includes('keinen Versorgungspfad'))).toBe(false);
  });

  it('DC-Inselbetrieb ohne Batterie: Landstrom-EBL versorgt Last bis zur Ladegerät-Grenze (18 A)', () => {
    const { nodes, edges } = buildEblPlan({
      loadWatts: 480,
      withShorePower: true,
      withBattery: false,
    });
    const model = modelOf(nodes, edges);

    expect(model.byEdgeId.get('e-ebl-load-p')?.operatingCurrent).toBeCloseTo(18, 2);
    expect(model.byEdgeId.get('e-load-ebl-m')?.operatingCurrent).toBeCloseTo(18, 2);
    expect(model.notes.some((n) => n.includes('keinen Versorgungspfad'))).toBe(false);
  });

  it('EBL am Landstrom, aber von der Batterie getrennt: (a2) versorgt nachgelagerte Last ohne Fehler', () => {
    const { nodes, edges } = buildEblPlan({
      loadWatts: 120,
      withShorePower: true,
      withBattery: true,
      connectBattery: false,
    });
    const model = modelOf(nodes, edges);

    expect(model.byEdgeId.get('e-ebl-load-p')?.operatingCurrent).toBeCloseTo(10, 2);
    expect(model.byEdgeId.get('e-load-ebl-m')?.operatingCurrent).toBeCloseTo(10, 2);
  });
});

describe('DC-DC-Ladebooster — Kachel-Äquivalenz und lineares Laufzeitwachstum', () => {
  const buildTiledDcdcPlan = (tiles: number): { nodes: PlanNode[]; edges: PlanEdge[] } => {
    const nodes: PlanNode[] = [];
    const edges: PlanEdge[] = [];

    for (let i = 0; i < tiles; i++) {
      const p = `t${i}-`;
      nodes.push(
        node(`${p}starter`, 'battery', { label: `Starter ${i}`, role: 'starter', chemistry: 'AGM' }),
        node(`${p}dcdc`, 'dcdcCharger', { label: `Booster ${i}`, amps: 30, efficiency: 90 }),
        node(`${p}bus-p`, 'busbar', { label: `Plus ${i}`, role: 'positive' }),
        node(`${p}bus-m`, 'busbar', { label: `Minus ${i}`, role: 'negative' }),
        node(`${p}house-1`, 'battery', {
          label: `Aufbau ${i}-1`,
          role: 'house',
          chemistry: 'LiFePO4',
          capacity: 100,
          nominalVoltage: 12.8,
          bankId: `${p}house-2s`,
          bankTopology: 'series',
          bankSeries: 2,
        }),
        node(`${p}house-2`, 'battery', {
          label: `Aufbau ${i}-2`,
          role: 'house',
          chemistry: 'LiFePO4',
          capacity: 100,
          nominalVoltage: 12.8,
          bankId: `${p}house-2s`,
          bankTopology: 'series',
          bankSeries: 2,
        }),
        node(`${p}load`, 'consumer', { label: `Verbraucher ${i}`, watts: 256 })
      );

      edges.push(
        edge(`${p}e-st-dcdc-p`, `${p}starter`, `${p}dcdc`, 'plus', 'plus', { edgeDomain: 'DC_12V' }),
        edge(`${p}e-st-bus-m`, `${p}starter`, `${p}bus-m`, 'minus', 'minus', { edgeDomain: 'DC_12V' }),
        edge(`${p}e-dcdc-bus-p`, `${p}dcdc`, `${p}bus-p`, 'plus', 'plus', { edgeDomain: 'DC_12V' }),
        edge(`${p}e-dcdc-bus-m`, `${p}dcdc`, `${p}bus-m`, 'minus', 'minus', { edgeDomain: 'DC_12V' }),
        edge(`${p}e-bus-h1-p`, `${p}bus-p`, `${p}house-1`, 'plus', 'plus', { edgeDomain: 'DC_12V' }),
        edge(`${p}e-h1-h2-s`, `${p}house-1`, `${p}house-2`, 'plus', 'minus', { edgeDomain: 'DC_12V' }),
        edge(`${p}e-h2-bus-m`, `${p}house-2`, `${p}bus-m`, 'minus', 'minus', { edgeDomain: 'DC_12V' }),
        edge(`${p}e-bus-load-p`, `${p}bus-p`, `${p}load`, 'plus', 'plus', { edgeDomain: 'DC_12V' }),
        edge(`${p}e-load-bus-m`, `${p}load`, `${p}bus-m`, 'minus', 'minus', { edgeDomain: 'DC_12V' })
      );
    }

    return { nodes, edges };
  };

  it('liefert auf gekachelten Multi-Booster-Plänen identische Ströme pro Kachel und skaliert sub-quadratisch', () => {
    const plan1x = buildTiledDcdcPlan(1);
    const plan10x = buildTiledDcdcPlan(10);

    const model1x = modelOf(plan1x.nodes, plan1x.edges);
    const model10x = modelOf(plan10x.nodes, plan10x.edges);

    const baseEdgeSuffixes = [
      'e-st-dcdc-p',
      'e-st-bus-m',
      'e-dcdc-bus-p',
      'e-dcdc-bus-m',
      'e-bus-h1-p',
      'e-h2-bus-m',
      'e-bus-load-p',
      'e-load-bus-m',
    ];

    for (let i = 0; i < 10; i++) {
      for (const suffix of baseEdgeSuffixes) {
        const expected = model1x.byEdgeId.get(`t0-${suffix}`);
        const actual = model10x.byEdgeId.get(`t${i}-${suffix}`);
        expect(actual?.operatingCurrent).toBe(expected?.operatingCurrent);
        expect(actual?.voltage).toBe(expected?.voltage);
        expect(actual?.calculationMethod).toBe(expected?.calculationMethod);
        expect(actual?.direction).toBe(expected?.direction);
      }
    }

    // Starterseitiger Eingangsstrom bei 12 V → 25,6 V, 30 A, η = 0,90: 30 * (25.6 / 12) / 0.9 ≈ 71.11 A
    expect(model10x.byEdgeId.get('t9-e-st-dcdc-p')?.operatingCurrent).toBeCloseTo(71.11, 1);

    // Laufzeit-Skalierungsprüfung (5× Kacheln: 2× → 10× muss deutlich unter quadratischem 25×-Wachstum bleiben)
    const plan2x = buildTiledDcdcPlan(2);
    const measureMedianMs = (plan: { nodes: PlanNode[]; edges: PlanEdge[] }, runs: number): number => {
      for (let w = 0; w < 3; w++) modelOf(plan.nodes, plan.edges);
      const samples: number[] = [];
      for (let r = 0; r < runs; r++) {
        const start = performance.now();
        modelOf(plan.nodes, plan.edges);
        samples.push(performance.now() - start);
      }
      samples.sort((a, b) => a - b);
      return samples[Math.floor(samples.length / 2)] ?? 0;
    };

    const t2 = Math.max(measureMedianMs(plan2x, 9), 0.2);
    const t10 = measureMedianMs(plan10x, 7);
    expect(t10 / t2).toBeLessThan(15);
  });
});

describe('currentFlow — Fail-Safe bei unbestimmter DC-Inselspannung und explizitem Spannungs-Override (L886–L1020)', () => {
  it('liefert fail-safe null für Wechselrichter-, Verbraucher-, Solar-/MPPT- und AC-Lader-Ströme auf einer Spannungskonflikt-Insel', () => {
    // 12,8 V und 25,6 V Batterien direkt an derselben Sammelschiene -> status === 'voltage-conflict' -> nodeDcVoltageOf === null
    const nodes: PlanNode[] = [
      node('b12', 'battery', {
        label: 'Akku 12V',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      node('b24', 'battery', {
        label: 'Akku 24V',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 25.6,
      }),
      node('busP', 'busbar', { label: 'Plus', role: 'plus', rating: 200 }),
      node('busM', 'busbar', { label: 'Minus', role: 'minus', rating: 200 }),
      node('loadW', 'consumer', { label: 'Watt-Last', watts: 120 }),
      node('invPure', 'inverter', { label: 'Reiner WR', continuousPower: 1200, watts: 1200 }),
      node('inv', 'inverter', { label: 'Kombi-WR', continuousPower: 1200, watts: 1200, chargerAmps: 40 }),
      node('shore', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
      node('sock', 'consumer230v', { label: 'Steckdose', watts: 600 }),
      node('pv', 'solar', { label: 'PV 200W', watts: 200, voc: 24, vmp: 20, isc: 10 }),
      node('mppt', 'mpptController', { label: 'MPPT', amps: 20 }),
      node('chgW', 'charger', { label: 'Watt-Lader', watts: 240 }),
      node('acChg', 'acBatteryCharger', { label: 'AC-Lader', amps: 30 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-b12-p', 'b12', 'busP', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-b24-p', 'b24', 'busP', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-b12-m', 'b12', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-b24-m', 'b24', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-load-p', 'busP', 'loadW', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-load-m', 'loadW', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-invPure-p', 'busP', 'invPure', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-invPure-m', 'invPure', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-inv-p', 'busP', 'inv', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-inv-m', 'inv', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shore-inv', 'shore', 'inv', 'plus', 'ac_in', { edgeDomain: 'AC_230V' }),
      edge('e-inv-sock', 'inv', 'sock', 'ac_out', 'plus', { edgeDomain: 'AC_230V' }),
      edge('e-pv-mppt-p', 'pv', 'mppt', 'plus', 'solar_plus', { edgeDomain: 'Solar' }),
      edge('e-pv-mppt-m', 'pv', 'mppt', 'minus', 'solar_minus', { edgeDomain: 'Solar' }),
      edge('e-mppt-bus-p', 'mppt', 'busP', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-mppt-bus-m', 'mppt', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-chgW-bus-p', 'chgW', 'busP', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-chgW-bus-m', 'chgW', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shore-acChg', 'shore', 'acChg', 'plus', 'ac_in', { edgeDomain: 'AC_230V' }),
      edge('e-acChg-bus-p', 'acChg', 'busP', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-acChg-bus-m', 'acChg', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
    ];

    const model = modelOf(nodes, edges);
    // Bei Spannungskonflikt dürfen keine stillen Ersatzströme berechnet werden
    expect(model.byEdgeId.get('e-load-p')?.operatingCurrent).toBeNull();
    expect(model.byEdgeId.get('e-invPure-p')?.operatingCurrent).toBeNull();
    expect(model.byEdgeId.get('e-shore-inv')?.operatingCurrent).toBeNull();
    expect(model.byEdgeId.get('e-mppt-bus-p')?.operatingCurrent ?? 0).toBe(0);
    expect(model.byEdgeId.get('e-chgW-bus-p')?.operatingCurrent ?? 0).toBe(0);
    expect(model.byEdgeId.get('e-shore-acChg')?.operatingCurrent).toBeNull();

    // Mit explizitem systemVoltageV-Override greift hasExplicitVoltageOverride === true
    const overrideModel = computeCableCurrents({
      nodes,
      edges,
      systemVoltageV: 24,
    } as Parameters<typeof computeCableCurrents>[0]);
    expect(overrideModel.byEdgeId.get('e-load-p')?.operatingCurrent).toBeGreaterThan(0);
    expect(overrideModel.byEdgeId.get('e-invPure-p')?.operatingCurrent).toBeGreaterThan(0);
    expect(overrideModel.byEdgeId.get('e-mppt-bus-p')?.operatingCurrent).toBeGreaterThan(0);
    expect(overrideModel.byEdgeId.get('e-chgW-bus-p')?.operatingCurrent).toBeGreaterThan(0);
    expect(overrideModel.byEdgeId.get('e-shore-acChg')?.operatingCurrent).toBeGreaterThan(0);
  });

  it('nutzt bei unassigned-bank-topology die Zellspannung als Fallback und deckt unbekannte AC-Last hinter Kombi-WR ab', () => {
    const nodes: PlanNode[] = [
      node('b1', 'battery', { label: 'Akku 1', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      node('b2', 'battery', { label: 'Akku 2', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      node('busP', 'busbar', { label: 'Plus', role: 'plus', rating: 200 }),
      node('busM', 'busbar', { label: 'Minus', role: 'minus', rating: 200 }),
      node('load', 'consumer', { label: 'Last', watts: 120 }),
      node('inv', 'inverter', { label: 'Kombi-WR', continuousPower: 1200, chargerAmps: 30 }),
      node('shore', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
      // Unbekannte AC-Last (weder watts noch amps) -> output.hasUnknownLoad === true
      node('sockUnknown', 'consumer230v', { label: 'Unbekannte Steckdose' }),
    ];
    const edges: PlanEdge[] = [
      edge('e-b1-p', 'b1', 'busP', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-b2-p', 'b2', 'busP', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-b1-m', 'b1', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-b2-m', 'b2', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-load-p', 'busP', 'load', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-load-m', 'load', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-inv-p', 'busP', 'inv', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-inv-m', 'inv', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shore-inv', 'shore', 'inv', 'plus', 'ac_in', { edgeDomain: 'AC_230V' }),
      edge('e-inv-sock', 'inv', 'sockUnknown', 'ac_out', 'plus', { edgeDomain: 'AC_230V' }),
    ];

    const model = modelOf(nodes, edges);
    // Zellspannung 12,8 V (floor 12 V) -> 120 W / 12 V = 10 A
    expect(model.byEdgeId.get('e-load-p')?.operatingCurrent).toBeCloseTo(10, 1);
    // Unbekannte AC-Last hinter Kombi-WR -> ac_in bleibt fail-safe null
    expect(model.byEdgeId.get('e-shore-inv')?.operatingCurrent).toBeNull();
  });
});

describe('Polarisierter Solar-Graph — Zweileiter-PV-Kreise (PV+ und PV-)', () => {
  it('400 Wp (21,5 A) Zweileiter-PV-Kreis mit 10 m 1,5 mm² trägt 21,5 A auf PV+ und PV- und löst AMP-001-ib-in-iz (CRITICAL_SAFETY) aus', () => {
    const nodes: PlanNode[] = [
      node('bat-1', 'battery', {
        label: 'Batterie',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      node('mppt-1', 'mpptController', { label: 'MPPT', amps: 40, maxPvVoltage: 100 }),
      node('pv-1', 'solar', {
        label: '400Wp Solar',
        watts: 400,
        amps: 21.5,
        vmp: 18.6,
        voc: 22.8,
        isc: 23.1,
      }),
    ];
    const edges: PlanEdge[] = [
      edge('e-pv-plus', 'pv-1', 'mppt-1', 'pv_plus', 'pv_plus', {
        edgeDomain: 'Solar',
        length: 10,
        crossSection: 1.5,
        fuseSize: 25,
      }),
      edge('e-pv-minus', 'pv-1', 'mppt-1', 'pv_minus', 'pv_minus', {
        edgeDomain: 'Solar',
        length: 10,
        crossSection: 1.5,
      }),
      edge('e-mppt-bat-p', 'mppt-1', 'bat-1', 'plus', 'plus', {
        length: 1,
        crossSection: 16,
        fuseSize: 40,
      }),
      edge('e-mppt-bat-m', 'mppt-1', 'bat-1', 'minus', 'minus', {
        length: 1,
        crossSection: 16,
      }),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('e-pv-plus')?.operatingCurrent).toBe(21.5);
    expect(model.byEdgeId.get('e-pv-minus')?.operatingCurrent).toBe(21.5);
    expect(model.byEdgeId.get('e-pv-plus')?.upstreamSources).toEqual(['pv-1']);
    expect(model.byEdgeId.get('e-pv-minus')?.upstreamSources).toEqual(['pv-1']);

    const report = verifyPlan({ nodes, edges });
    const ampCheck = report.passes
      .flatMap((pass) => pass.checks)
      .find((c) => c.ruleId === 'AMP-001-ib-in-iz');
    const pvViolations = (ampCheck?.events ?? []).filter(
      (event) =>
        event.kind === 'VIOLATION' &&
        event.severity === 'CRITICAL_SAFETY' &&
        (event.entity.id === 'e-pv-plus' || event.entity.id === 'e-pv-minus')
    );
    expect(pvViolations.length).toBeGreaterThanOrEqual(2);
  });

  it('2s1p Zweileiter-Reihenschaltung trägt einfachen Stringstrom auf Reihen-, PV+- und PV--Kabel', () => {
    const nodes: PlanNode[] = [
      node('bat-1', 'battery', {
        label: 'Batterie',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      node('mppt-1', 'mpptController', { label: 'MPPT', amps: 50, maxPvVoltage: 100 }),
      node('pv-1', 'solar', { label: 'Panel 1', watts: 200, vmp: 18 }),
      node('pv-2', 'solar', { label: 'Panel 2', watts: 200, vmp: 18 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-series', 'pv-1', 'pv-2', 'plus', 'minus', { edgeDomain: 'Solar' }),
      edge('e-pv-plus', 'pv-2', 'mppt-1', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e-pv-minus', 'pv-1', 'mppt-1', 'minus', 'minus', { edgeDomain: 'Solar' }),
      edge('e-bat-p', 'mppt-1', 'bat-1', 'plus', 'plus'),
      edge('e-bat-m', 'mppt-1', 'bat-1', 'minus', 'minus'),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('e-series')?.operatingCurrent).toBeCloseTo(200 / 18, 2);
    expect(model.byEdgeId.get('e-pv-plus')?.operatingCurrent).toBeCloseTo(200 / 18, 2);
    expect(model.byEdgeId.get('e-pv-minus')?.operatingCurrent).toBeCloseTo(200 / 18, 2);
    expect(model.byEdgeId.get('e-pv-plus')?.voltage).toBeCloseTo(36, 2);
    expect(model.byEdgeId.get('e-pv-minus')?.voltage).toBeCloseTo(36, 2);
    expect(model.byEdgeId.get('e-bat-p')?.operatingCurrent).toBeCloseTo((400 * 0.95) / 12.8, 2);
  });

  it('1s2p Zweileiter-Parallelschaltung führt Einzelstrom auf Zweigen und Summenstrom auf PV+/PV--Sammelleitung', () => {
    const nodes: PlanNode[] = [
      node('bat-1', 'battery', {
        label: 'Batterie',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      node('mppt-1', 'mpptController', { label: 'MPPT', amps: 50, maxPvVoltage: 100 }),
      node('pv-1', 'solar', { label: 'Panel 1', watts: 200, vmp: 18 }),
      node('pv-2', 'solar', { label: 'Panel 2', watts: 200, vmp: 18 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-par-p', 'pv-1', 'pv-2', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e-home-p', 'pv-2', 'mppt-1', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e-par-m', 'pv-1', 'pv-2', 'minus', 'minus', { edgeDomain: 'Solar' }),
      edge('e-home-m', 'pv-2', 'mppt-1', 'minus', 'minus', { edgeDomain: 'Solar' }),
      edge('e-bat-p', 'mppt-1', 'bat-1', 'plus', 'plus'),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('e-par-p')?.operatingCurrent).toBeCloseTo(200 / 18, 2);
    expect(model.byEdgeId.get('e-par-m')?.operatingCurrent).toBeCloseTo(200 / 18, 2);
    expect(model.byEdgeId.get('e-home-p')?.operatingCurrent).toBeCloseTo(400 / 18, 2);
    expect(model.byEdgeId.get('e-home-m')?.operatingCurrent).toBeCloseTo(400 / 18, 2);
    expect(model.byEdgeId.get('e-bat-p')?.operatingCurrent).toBeCloseTo((400 * 0.95) / 12.8, 2);
  });

  it('2s2p Zweileiter-Array führt 1× String-Imp je String und 2× String-Imp auf beiden Sammelleitern', () => {
    const nodes: PlanNode[] = [
      node('bat-1', 'battery', {
        label: 'Batterie',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      node('mppt-1', 'mpptController', { label: 'MPPT', amps: 80, maxPvVoltage: 150 }),
      node('pv-1', 'solar', { label: 'S1-P1', watts: 200, vmp: 20 }),
      node('pv-2', 'solar', { label: 'S1-P2', watts: 200, vmp: 20 }),
      node('pv-3', 'solar', { label: 'S2-P1', watts: 200, vmp: 20 }),
      node('pv-4', 'solar', { label: 'S2-P2', watts: 200, vmp: 20 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-s1', 'pv-1', 'pv-2', 'plus', 'minus', { edgeDomain: 'Solar' }),
      edge('e-s2', 'pv-3', 'pv-4', 'plus', 'minus', { edgeDomain: 'Solar' }),
      edge('e-par-p', 'pv-2', 'pv-4', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e-home-p', 'pv-4', 'mppt-1', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e-par-m', 'pv-1', 'pv-3', 'minus', 'minus', { edgeDomain: 'Solar' }),
      edge('e-home-m', 'pv-3', 'mppt-1', 'minus', 'minus', { edgeDomain: 'Solar' }),
      edge('e-bat-p', 'mppt-1', 'bat-1', 'plus', 'plus'),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('e-s1')?.operatingCurrent).toBe(10);
    expect(model.byEdgeId.get('e-s2')?.operatingCurrent).toBe(10);
    expect(model.byEdgeId.get('e-par-p')?.operatingCurrent).toBe(10);
    expect(model.byEdgeId.get('e-par-m')?.operatingCurrent).toBe(10);
    expect(model.byEdgeId.get('e-home-p')?.operatingCurrent).toBe(20);
    expect(model.byEdgeId.get('e-home-m')?.operatingCurrent).toBe(20);
    expect(model.byEdgeId.get('e-home-p')?.voltage).toBe(40);
    expect(model.byEdgeId.get('e-home-m')?.voltage).toBe(40);
    expect(model.byEdgeId.get('e-bat-p')?.operatingCurrent).toBe(59.38);
  });

  it('mehrdeutiges Zweileiter-Array auf zwei MPPTs bleibt null und schreibt Mehrdeutigkeits-Hinweis', () => {
    const nodes: PlanNode[] = [
      node('mppt-1', 'mpptController', { label: 'MPPT 1', amps: 30 }),
      node('mppt-2', 'mpptController', { label: 'MPPT 2', amps: 30 }),
      node('pv-1', 'solar', { label: 'Panel 1', watts: 200, vmp: 20 }),
    ];
    const edges: PlanEdge[] = [
      edge('e1-p', 'pv-1', 'mppt-1', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e1-m', 'pv-1', 'mppt-1', 'minus', 'minus', { edgeDomain: 'Solar' }),
      edge('e2-p', 'pv-1', 'mppt-2', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e2-m', 'pv-1', 'mppt-2', 'minus', 'minus', { edgeDomain: 'Solar' }),
    ];

    const model = getCableCurrents(nodes, edges);
    for (const id of ['e1-p', 'e1-m', 'e2-p', 'e2-m']) {
      expect(model.byEdgeId.get(id)?.operatingCurrent).toBeNull();
    }
    expect(model.notes.some((n) => n.includes('Solar-Speisung mehrdeutig'))).toBe(true);
  });

  it('Legacy-Einzelleiter ohne Polaritäts-Handles behält seinen Strom; doppelte oder gemischte unpolarisierte Kanten liefern null (Regel M)', () => {
    const nodes: PlanNode[] = [
      node('mppt-1', 'mpptController', { label: 'MPPT', amps: 30 }),
      node('pv-1', 'solar', { label: 'Panel 1', watts: 200, vmp: 20 }),
    ];
    const singleUnpolarized: PlanEdge[] = [
      { id: 'e-legacy', source: 'pv-1', target: 'mppt-1', data: { edgeDomain: 'Solar' } },
    ];
    expect(getCableCurrents(nodes, singleUnpolarized).byEdgeId.get('e-legacy')?.operatingCurrent).toBe(10);

    // Zwei unpolarisierte Kanten zwischen Panel und MPPT → Regel M: null statt 0 A
    const doubleUnpolarized: PlanEdge[] = [
      { id: 'e-u1', source: 'pv-1', target: 'mppt-1', data: { edgeDomain: 'Solar' } },
      { id: 'e-u2', source: 'pv-1', target: 'mppt-1', data: { edgeDomain: 'Solar' } },
    ];
    const doubleModel = getCableCurrents(nodes, doubleUnpolarized);
    expect(doubleModel.byEdgeId.get('e-u1')?.operatingCurrent).toBeNull();
    expect(doubleModel.byEdgeId.get('e-u2')?.operatingCurrent).toBeNull();

    // Gemischte polarisierte + unpolarisierte Kante am selben Panel → Regel M: null statt 0 A
    const mixedPolarity: PlanEdge[] = [
      edge('e-pol', 'pv-1', 'mppt-1', 'plus', 'plus', { edgeDomain: 'Solar' }),
      { id: 'e-unpol', source: 'pv-1', target: 'mppt-1', data: { edgeDomain: 'Solar' } },
    ];
    const mixedModel = getCableCurrents(nodes, mixedPolarity);
    expect(mixedModel.byEdgeId.get('e-pol')?.operatingCurrent).toBeNull();
    expect(mixedModel.byEdgeId.get('e-unpol')?.operatingCurrent).toBeNull();
    expect(mixedModel.notes.some((n) => n.includes('Solar-Polarität mehrdeutig'))).toBe(true);

    // Unpolarisierte Zwischenkante zwischen zwei Panels → Regel M: null statt 0 A
    const twoPanels: PlanNode[] = [
      ...nodes,
      node('pv-2', 'solar', { label: 'Panel 2', watts: 200, vmp: 20 }),
    ];
    const unpolarizedInterPanel: PlanEdge[] = [
      { id: 'e-inter', source: 'pv-1', target: 'pv-2', data: { edgeDomain: 'Solar' } },
      edge('e-home', 'pv-2', 'mppt-1', 'plus', 'plus', { edgeDomain: 'Solar' }),
    ];
    const interModel = getCableCurrents(twoPanels, unpolarizedInterPanel);
    expect(interModel.byEdgeId.get('e-inter')?.operatingCurrent).toBeNull();
    expect(interModel.byEdgeId.get('e-home')?.operatingCurrent).toBeNull();
  });

  it('DC-DC-Booster an voltage-conflict- oder unassigned-bank-topology-Insel liefert operatingCurrent = null auf e-in-p (Regel M)', () => {
    const buildScenario = (secondHouseVoltageV: number) => {
      const nodes: PlanNode[] = [
        node('starter', 'battery', {
          label: 'Starterbatterie',
          role: 'starter',
          chemistry: 'AGM',
          nominalVoltage: 12,
          capacity: 80,
        }),
        node('dcdc', 'dcdcCharger', {
          label: 'Orion-Tr Smart 30A',
          amps: 30,
          efficiency: 92,
        }),
        node('house-bus', 'busbar', { label: 'Aufbau Plus', role: 'positive' }),
        node('house-neg', 'busbar', { label: 'Aufbau Minus', role: 'negative' }),
        node('h1', 'battery', {
          label: 'Aufbau 1',
          role: 'house',
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          capacity: 100,
        }),
        node('h2', 'battery', {
          label: 'Aufbau 2',
          role: 'house',
          chemistry: 'LiFePO4',
          nominalVoltage: secondHouseVoltageV,
          capacity: 100,
        }),
      ];
      const edges: PlanEdge[] = [
        edge('e-in-p', 'starter', 'dcdc', 'plus', 'plus', {
          edgeDomain: 'DC_12V',
          length: 2,
          crossSection: 16,
        }),
        edge('e-in-m', 'starter', 'dcdc', 'minus', 'minus', {
          edgeDomain: 'DC_12V',
          length: 2,
          crossSection: 16,
        }),
        edge('e-out-p', 'dcdc', 'house-bus', 'plus', 'plus', {
          edgeDomain: 'DC_12V',
          length: 2,
          crossSection: 16,
        }),
        edge('e-out-m', 'dcdc', 'house-neg', 'minus', 'minus', {
          edgeDomain: 'DC_12V',
          length: 2,
          crossSection: 16,
        }),
        edge('e-h1-p', 'house-bus', 'h1', 'plus', 'plus', {
          edgeDomain: 'DC_12V',
          length: 1,
          crossSection: 16,
        }),
        edge('e-h1-m', 'h1', 'house-neg', 'minus', 'minus', {
          edgeDomain: 'DC_12V',
          length: 1,
          crossSection: 16,
        }),
        edge('e-h2-p', 'house-bus', 'h2', 'plus', 'plus', {
          edgeDomain: 'DC_12V',
          length: 1,
          crossSection: 16,
        }),
        edge('e-h2-m', 'h2', 'house-neg', 'minus', 'minus', {
          edgeDomain: 'DC_12V',
          length: 1,
          crossSection: 16,
        }),
      ];
      return { nodes, edges };
    };

    // voltage-conflict: 12.8 V + 25.6 V in derselben Aufbauinsel
    const conflict = buildScenario(25.6);
    const conflictModel = modelOf(conflict.nodes, conflict.edges);
    expect(conflictModel.byEdgeId.get('e-in-p')?.operatingCurrent).toBeNull();

    // unassigned-bank-topology: 2× 12.8 V ohne Bank-Deklaration
    const unassigned = buildScenario(12.8);
    const unassignedModel = modelOf(unassigned.nodes, unassigned.edges);
    expect(unassignedModel.byEdgeId.get('e-in-p')?.operatingCurrent).toBeNull();
  });
});

describe('DC-DC-Wandler — Handle-vor-Richtung für Seitenklassifikation und AMP-001', () => {
  it.each(['forward', 'reversed', 'mixed'] as const)(
    'DC-DC 12 V → 25,6 V (30 A, 90 %): Orientierung "%s" hält 71,11 A Starterstrom, 30,00 A Hausstrom und AMP-001-Verstöße invariant',
    (orientation) => {
      const nodes: PlanNode[] = [
        node('starter', 'battery', {
          label: 'Starter 12V',
          role: 'starter',
          nominalVoltage: 12,
          capacity: 80,
          chemistry: 'AGM',
        }),
        node('dcdc', 'dcdcCharger', {
          label: 'Booster 12/24',
          amps: 30,
          efficiency: 90,
        }),
        node('house', 'battery', {
          label: 'Aufbau 24V',
          role: 'house',
          nominalVoltage: 25.6,
          capacity: 100,
          chemistry: 'LiFePO4',
        }),
      ];

      const inRev = orientation === 'reversed' || orientation === 'mixed';
      const outRev = orientation === 'reversed';

      const starterCableData = {
        edgeDomain: 'DC_12V',
        length: 2,
        crossSection: 10,
        fuseSize: 35,
        fuseType: 'midi',
        fuseOffset: 0.15,
      };
      const houseCableData = {
        edgeDomain: 'DC_12V',
        length: 2,
        crossSection: 10,
        fuseSize: 40,
        fuseType: 'midi',
        fuseOffset: 0.15,
      };
      const negCableData = {
        edgeDomain: 'DC_12V',
        length: 2,
        crossSection: 10,
      };

      const edges: PlanEdge[] = [
        inRev
          ? edge('e-in-p', 'dcdc', 'starter', 'dc_in_plus', 'plus', starterCableData)
          : edge('e-in-p', 'starter', 'dcdc', 'plus', 'dc_in_plus', starterCableData),
        inRev
          ? edge('e-in-m', 'dcdc', 'starter', 'dc_in_minus', 'minus', negCableData)
          : edge('e-in-m', 'starter', 'dcdc', 'minus', 'dc_in_minus', negCableData),
        outRev
          ? edge('e-out-p', 'house', 'dcdc', 'plus', 'dc_out_plus', houseCableData)
          : edge('e-out-p', 'dcdc', 'house', 'dc_out_plus', 'plus', houseCableData),
        outRev
          ? edge('e-out-m', 'house', 'dcdc', 'minus', 'dc_out_minus', negCableData)
          : edge('e-out-m', 'dcdc', 'house', 'dc_out_minus', 'minus', negCableData),
      ];

      const currents = getCableCurrents(nodes, edges);
      expect(currents.byEdgeId.get('e-in-p')?.operatingCurrent).toBeCloseTo(71.11, 2);
      expect(currents.byEdgeId.get('e-in-m')?.operatingCurrent).toBeCloseTo(71.11, 2);
      expect(currents.byEdgeId.get('e-out-p')?.operatingCurrent).toBeCloseTo(30.0, 2);
      expect(currents.byEdgeId.get('e-out-m')?.operatingCurrent).toBeCloseTo(30.0, 2);

      const report = verifyPlan({ nodes, edges });
      const starterPlusAmp001 = report.events.filter(
        (ev) =>
          ev.ruleId === 'AMP-001-ib-in-iz' &&
          ev.severity === 'CRITICAL_SAFETY' &&
          ev.kind === 'VIOLATION' &&
          ev.entity.id === 'e-in-p'
      );
      expect(starterPlusAmp001).toHaveLength(2);

      const starterMinusAmp001 = report.events.filter(
        (ev) =>
          ev.ruleId === 'AMP-001-ib-in-iz' &&
          ev.severity === 'CRITICAL_SAFETY' &&
          ev.kind === 'VIOLATION' &&
          ev.entity.id === 'e-in-m'
      );
      // Rückleiter e-in-m erbt die 35-A-Sicherung der gepaarten Plus-Leitung e-in-p
      // (symmetrisch zu e-in-p: sowohl I_b > I_z als auch I_b > I_n).
      expect(starterMinusAmp001).toHaveLength(2);
    }
  );
});

describe('PV-Passthrough-Knoten im Solar-Stromfluss (busbar, fusedBusbar, fuse, conduit)', () => {
  it('zwei parallele 400-W-Panels über PV-Combiner-Busbar: 25 A auf PV-Trunk, 50 A am MPPT-Ausgang und AMP-001 auf 4 mm²', () => {
    const nodes: PlanNode[] = [
      node('bat-1', 'battery', {
        label: 'Batterie',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      node('mppt-1', 'mpptController', { label: 'MPPT 50A', amps: 50, maxPvVoltage: 100 }),
      node('pv-bus', 'busbar', { label: 'PV-Combiner' }),
      node('pv-1', 'solar', { label: 'Panel 1', watts: 400, vmp: 32, voc: 38, isc: 13.5 }),
      node('pv-2', 'solar', { label: 'Panel 2', watts: 400, vmp: 32, voc: 38, isc: 13.5 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-p1-bus-p', 'pv-1', 'pv-bus', 'plus', 'plus', { length: 3, crossSection: 6 }),
      edge('e-p1-bus-m', 'pv-1', 'pv-bus', 'minus', 'minus', { length: 3, crossSection: 6 }),
      edge('e-p2-bus-p', 'pv-2', 'pv-bus', 'plus', 'plus', { length: 3, crossSection: 6 }),
      edge('e-p2-bus-m', 'pv-2', 'pv-bus', 'minus', 'minus', { length: 3, crossSection: 6 }),
      edge('e-bus-mppt-p', 'pv-bus', 'mppt-1', 'plus', 'plus', { length: 2, crossSection: 10 }),
      edge('e-bus-mppt-m', 'pv-bus', 'mppt-1', 'minus', 'minus', { length: 2, crossSection: 10 }),
      edge('e-mppt-bat-p', 'mppt-1', 'bat-1', 'plus', 'plus', {
        length: 2,
        crossSection: 4,
        fuseSize: 60,
      }),
      edge('e-mppt-bat-m', 'mppt-1', 'bat-1', 'minus', 'minus', {
        length: 2,
        crossSection: 4,
      }),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('e-p1-bus-p')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-p2-bus-p')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-bus-mppt-p')?.operatingCurrent).toBe(25);
    expect(model.byEdgeId.get('e-bus-mppt-m')?.operatingCurrent).toBe(25);
    expect(model.byEdgeId.get('e-mppt-bat-p')?.operatingCurrent).toBe(50);
    expect(model.byEdgeId.get('e-mppt-bat-m')?.operatingCurrent).toBe(50);

    const report = verifyPlan({ nodes, edges });
    const ampCheck = report.passes
      .flatMap((pass) => pass.checks)
      .find((c) => c.ruleId === 'AMP-001-ib-in-iz');
    const mpptOutputViolations = (ampCheck?.events ?? []).filter(
      (event) =>
        event.kind === 'VIOLATION' &&
        event.severity === 'CRITICAL_SAFETY' &&
        (event.entity.id === 'e-mppt-bat-p' || event.entity.id === 'e-mppt-bat-m')
    );
    expect(mpptOutputViolations.length).toBeGreaterThanOrEqual(2);
  });

  it('zwei parallele 400-W-Panels über fusedBusbar wahren Polaritätsisolation und summieren 25 A / 50 A', () => {
    const nodes: PlanNode[] = [
      node('bat-1', 'battery', {
        label: 'Batterie',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      node('mppt-1', 'mpptController', { label: 'MPPT 50A', amps: 50, maxPvVoltage: 100 }),
      node('pv-fbus', 'fusedBusbar', { label: 'PV-Verteiler' }),
      node('pv-1', 'solar', { label: 'Panel 1', watts: 400, vmp: 32 }),
      node('pv-2', 'solar', { label: 'Panel 2', watts: 400, vmp: 32 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-p1-p', 'pv-1', 'pv-fbus', 'plus', 'slot-1-plus'),
      edge('e-p1-m', 'pv-1', 'pv-fbus', 'minus', 'slot-1-minus'),
      edge('e-p2-p', 'pv-2', 'pv-fbus', 'plus', 'slot-2-plus'),
      edge('e-p2-m', 'pv-2', 'pv-fbus', 'minus', 'slot-2-minus'),
      edge('e-trunk-p', 'pv-fbus', 'mppt-1', 'plus', 'plus'),
      edge('e-trunk-m', 'pv-fbus', 'mppt-1', 'minus', 'minus'),
      edge('e-mppt-bat-p', 'mppt-1', 'bat-1', 'plus', 'plus'),
      edge('e-mppt-bat-m', 'mppt-1', 'bat-1', 'minus', 'minus'),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('e-p1-p')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-p2-p')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-trunk-p')?.operatingCurrent).toBe(25);
    expect(model.byEdgeId.get('e-trunk-m')?.operatingCurrent).toBe(25);
    expect(model.byEdgeId.get('e-mppt-bat-p')?.operatingCurrent).toBe(50);
  });

  it('Inline-Sicherung (fuse mit in/out) und Leerrohr (conduit) leiten PV-Strom und MPPT-Ladestrom durch', () => {
    const nodes: PlanNode[] = [
      node('bat-1', 'battery', {
        label: 'Batterie',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      node('mppt-1', 'mpptController', { label: 'MPPT 50A', amps: 50, maxPvVoltage: 100 }),
      node('pv-fuse', 'fuse', { label: 'PV-Sicherung' }),
      node('pv-cond', 'conduit', { label: 'Dachdurchführung' }),
      node('pv-1', 'solar', { label: 'Panel 1', watts: 400, vmp: 32 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-p1-fuse', 'pv-1', 'pv-fuse', 'plus', 'in'),
      edge('e-fuse-mppt', 'pv-fuse', 'mppt-1', 'out', 'plus'),
      edge('e-p1-cond', 'pv-1', 'pv-cond', 'minus', 'in'),
      edge('e-cond-mppt', 'pv-cond', 'mppt-1', 'out', 'minus'),
      edge('e-mppt-bat-p', 'mppt-1', 'bat-1', 'plus', 'plus'),
      edge('e-mppt-bat-m', 'mppt-1', 'bat-1', 'minus', 'minus'),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('e-p1-fuse')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-fuse-mppt')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-p1-cond')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-cond-mppt')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-mppt-bat-p')?.operatingCurrent).toBeCloseTo((400 * 0.95) / 12.8, 2);
  });

  it('Multi-Hop-Kette (fuse → busbar → MPPT) berechnet Zwischen-, Trunk- und MPPT-Ausgangsstrom', () => {
    const nodes: PlanNode[] = [
      node('bat-1', 'battery', {
        label: 'Batterie',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      node('mppt-1', 'mpptController', { label: 'MPPT 50A', amps: 50, maxPvVoltage: 100 }),
      node('f1', 'fuse', { label: 'String-Sicherung 1' }),
      node('f2', 'fuse', { label: 'String-Sicherung 2' }),
      node('pv-bus', 'busbar', { label: 'PV-Combiner' }),
      node('pv-1', 'solar', { label: 'Panel 1', watts: 400, vmp: 32 }),
      node('pv-2', 'solar', { label: 'Panel 2', watts: 400, vmp: 32 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-p1-f1', 'pv-1', 'f1', 'plus', 'in'),
      edge('e-f1-bus', 'f1', 'pv-bus', 'out', 'plus'),
      edge('e-p2-f2', 'pv-2', 'f2', 'plus', 'in'),
      edge('e-f2-bus', 'f2', 'pv-bus', 'out', 'plus'),
      edge('e-p1-bus-m', 'pv-1', 'pv-bus', 'minus', 'minus'),
      edge('e-p2-bus-m', 'pv-2', 'pv-bus', 'minus', 'minus'),
      edge('e-bus-mppt-p', 'pv-bus', 'mppt-1', 'plus', 'plus'),
      edge('e-bus-mppt-m', 'pv-bus', 'mppt-1', 'minus', 'minus'),
      edge('e-mppt-bat-p', 'mppt-1', 'bat-1', 'plus', 'plus'),
      edge('e-mppt-bat-m', 'mppt-1', 'bat-1', 'minus', 'minus'),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('e-p1-f1')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-f1-bus')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-p2-f2')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-f2-bus')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-bus-mppt-p')?.operatingCurrent).toBe(25);
    expect(model.byEdgeId.get('e-bus-mppt-m')?.operatingCurrent).toBe(25);
    expect(model.byEdgeId.get('e-mppt-bat-p')?.operatingCurrent).toBe(50);
  });

  it('2s1p-Serienstrang über PV-Combiner-Busbar zählt String-Imp nicht doppelt', () => {
    const nodes: PlanNode[] = [
      node('bat-1', 'battery', {
        label: 'Batterie',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      node('mppt-1', 'mpptController', { label: 'MPPT 50A', amps: 50, maxPvVoltage: 150 }),
      node('pv-bus', 'busbar', { label: 'PV-Combiner' }),
      node('pv-1', 'solar', { label: 'Panel 1', watts: 400, vmp: 32 }),
      node('pv-2', 'solar', { label: 'Panel 2', watts: 400, vmp: 32 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-series', 'pv-1', 'pv-2', 'plus', 'minus'),
      edge('e-p2-bus-p', 'pv-2', 'pv-bus', 'plus', 'plus'),
      edge('e-p1-bus-m', 'pv-1', 'pv-bus', 'minus', 'minus'),
      edge('e-bus-mppt-p', 'pv-bus', 'mppt-1', 'plus', 'plus'),
      edge('e-bus-mppt-m', 'pv-bus', 'mppt-1', 'minus', 'minus'),
      edge('e-mppt-bat-p', 'mppt-1', 'bat-1', 'plus', 'plus'),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('e-series')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-bus-mppt-p')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-bus-mppt-m')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-bus-mppt-p')?.voltage).toBe(64);
    expect(model.byEdgeId.get('e-mppt-bat-p')?.operatingCurrent).toBe(50);
  });

  it('isolierter PV-Combiner ohne Regler liefert 0 A (offener Kreis) und behandelt Busbar nicht als Sink', () => {
    const nodes: PlanNode[] = [
      node('pv-bus', 'busbar', { label: 'PV-Combiner' }),
      node('f1', 'fuse', { label: 'Sicherung' }),
      node('pv-1', 'solar', { label: 'Panel 1', watts: 400, vmp: 32 }),
      node('pv-2', 'solar', { label: 'Panel 2', watts: 400, vmp: 32 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-p1-f1', 'pv-1', 'f1', 'plus', 'in'),
      edge('e-f1-bus', 'f1', 'pv-bus', 'out', 'plus'),
      edge('e-p2-bus', 'pv-2', 'pv-bus', 'plus', 'plus'),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('e-p1-f1')?.operatingCurrent).toBe(0);
    expect(model.byEdgeId.get('e-f1-bus')?.operatingCurrent).toBe(0);
    expect(model.byEdgeId.get('e-p2-bus')?.operatingCurrent).toBe(0);
  });

  it('mehrdeutiger PV-Combiner auf zwei MPPTs markiert betroffene Solar-Kabel als null (Regel M)', () => {
    const nodes: PlanNode[] = [
      node('mppt-1', 'mpptController', { label: 'MPPT 1', amps: 50 }),
      node('mppt-2', 'mpptController', { label: 'MPPT 2', amps: 50 }),
      node('pv-bus', 'busbar', { label: 'PV-Combiner' }),
      node('pv-1', 'solar', { label: 'Panel 1', watts: 400, vmp: 32 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-p1-bus', 'pv-1', 'pv-bus', 'plus', 'plus'),
      edge('e-bus-m1', 'pv-bus', 'mppt-1', 'plus', 'plus'),
      edge('e-bus-m2', 'pv-bus', 'mppt-2', 'plus', 'plus'),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('e-p1-bus')?.operatingCurrent).toBeNull();
    expect(model.byEdgeId.get('e-bus-m1')?.operatingCurrent).toBeNull();
    expect(model.byEdgeId.get('e-bus-m2')?.operatingCurrent).toBeNull();
    expect(model.notes.some((n) => n.includes('Solar-Speisung mehrdeutig'))).toBe(true);
  });

  it('DC-seitige Sammelschienen leaken niemals Solar-Speisung zwischen MPPT-Reglern oder Powerstation-DC-Ports', () => {
    const nodes: PlanNode[] = [
      node('bat-1', 'battery', {
        label: 'Batterie',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      node('dc-pos', 'busbar', { label: 'DC Plus' }),
      node('dc-neg', 'busbar', { label: 'DC Minus' }),
      node('mppt-1', 'mpptController', { label: 'MPPT 1', amps: 50 }),
      node('mppt-2', 'mpptController', { label: 'MPPT 2', amps: 50 }),
      node('pv-1', 'solar', { label: 'Panel 1', watts: 400, vmp: 32 }),
      node('pv-2', 'solar', { label: 'Panel 2', watts: 200, vmp: 32 }),
      node('ps-1', 'powerstation', { label: 'Powerstation' }),
      node('pv-3', 'solar', { label: 'Panel 3', watts: 200, vmp: 32 }),
    ];
    const edges: PlanEdge[] = [
      // MPPT 1 mit Panel 1 (400 W); Minus versehentlich an gemeinsamer DC-Minus-Schiene
      edge('e-pv1-m1-p', 'pv-1', 'mppt-1', 'plus', 'plus'),
      edge('e-pv1-dc-m', 'pv-1', 'dc-neg', 'minus', 'minus'),
      // MPPT 2 mit eigenem Panel 2 (200 W)
      edge('e-pv2-m2-p', 'pv-2', 'mppt-2', 'plus', 'plus'),
      edge('e-pv2-m2-m', 'pv-2', 'mppt-2', 'minus', 'minus'),
      // Gemeinsame DC-Ausgangsschienen beider MPPTs zur Batterie
      edge('e-m1-dc-p', 'mppt-1', 'dc-pos', 'plus', 'plus'),
      edge('e-m1-dc-m', 'mppt-1', 'dc-neg', 'minus', 'minus'),
      edge('e-m2-dc-p', 'mppt-2', 'dc-pos', 'plus', 'plus'),
      edge('e-m2-dc-m', 'mppt-2', 'dc-neg', 'minus', 'minus'),
      edge('e-dc-bat-p', 'dc-pos', 'bat-1', 'plus', 'plus'),
      edge('e-dc-bat-m', 'dc-neg', 'bat-1', 'minus', 'minus'),
      // Powerstation: DC-Ports an DC-Schiene, PV-Port an Panel 3
      edge('e-ps-dc-in', 'dc-pos', 'ps-1', 'plus', 'dc_in_plus'),
      edge('e-ps-dc-out', 'ps-1', 'dc-pos', 'dc_out_plus', 'plus'),
      edge('e-pv3-ps', 'pv-3', 'ps-1', 'plus', 'pv_plus'),
    ];

    const model = getCableCurrents(nodes, edges);
    // Panel 1 darf über dc-neg weder MPPT 2 noch Powerstation erreichen
    expect(model.byEdgeId.get('e-pv1-m1-p')?.operatingCurrent).toBe(12.5);
    expect(model.byEdgeId.get('e-pv2-m2-p')?.operatingCurrent).toBe(6.25);
    expect(model.byEdgeId.get('e-pv3-ps')?.operatingCurrent).toBe(6.25);
    expect(model.byEdgeId.get('e-m1-dc-p')?.operatingCurrent).toBeCloseTo((400 * 0.95) / 12.8, 2);
    expect(model.byEdgeId.get('e-m2-dc-p')?.operatingCurrent).toBeCloseTo((200 * 0.95) / 12.8, 2);
  });
});

describe('summarizeNodeThroughCurrent — Partitionierung nach Flussrichtung', () => {
  it('trennt eingehende und ausgehende Ströme über flowDirection auch bei umgekehrter Kantenrichtung', () => {
    // bat -> bus (160 A, forward: eingehend) und load -> bus (160 A, reverse: ausgehend)
    const summary = summarizeNodeThroughCurrent(
      [
        { fromNodeId: 'bat', toNodeId: 'bus', operatingCurrent: 160, flowDirection: 'forward' },
        { fromNodeId: 'load', toNodeId: 'bus', operatingCurrent: 160, flowDirection: 'reverse' },
      ],
      'bus'
    );
    expect(summary).toEqual({
      currentA: 160,
      incomingA: 160,
      outgoingA: 160,
      hasUnknown: false,
    });
  });

  it('orientiert bidirektionale Leitungen über das letzte Knotenpaar von path', () => {
    // Dominanter Entladefluss: bat -> bus (incoming 160 A), bus -> load (outgoing 160 A)
    const loadDominant = summarizeNodeThroughCurrent(
      [
        {
          fromNodeId: 'bat',
          toNodeId: 'bus',
          operatingCurrent: 160,
          flowDirection: 'bidirectional',
          path: ['bat', 'bus'],
        },
        {
          fromNodeId: 'load',
          toNodeId: 'bus',
          operatingCurrent: 160,
          flowDirection: 'reverse',
          path: ['bat', 'bus', 'load'],
        },
      ],
      'bus'
    );
    expect(loadDominant).toEqual({
      currentA: 160,
      incomingA: 160,
      outgoingA: 160,
      hasUnknown: false,
    });

    // Dominanter Ladefluss: charger -> bus (incoming 100 A), bus -> bat (outgoing 100 A über path)
    const chargeDominant = summarizeNodeThroughCurrent(
      [
        {
          fromNodeId: 'charger',
          toNodeId: 'bus',
          operatingCurrent: 100,
          flowDirection: 'forward',
          path: ['charger', 'bus'],
        },
        {
          fromNodeId: 'bat',
          toNodeId: 'bus',
          operatingCurrent: 100,
          flowDirection: 'bidirectional',
          path: ['charger', 'bus', 'bat'],
        },
      ],
      'bus'
    );
    expect(chargeDominant).toEqual({
      currentA: 100,
      incomingA: 100,
      outgoingA: 100,
      hasUnknown: false,
    });
  });

  it('fällt bei flowDirection=unknown ohne Pfad auf Endpunkte zurück, ignoriert Selbstschleifen und meldet null-Ströme', () => {
    const fallback = summarizeNodeThroughCurrent(
      [
        { fromNodeId: 'bat', toNodeId: 'bus', operatingCurrent: 80, flowDirection: 'unknown', path: [] },
        { fromNodeId: 'bus', toNodeId: 'load', operatingCurrent: 80, flowDirection: 'unknown', path: [] },
        // Selbstschleife darf nicht doppelt gezählt werden
        { fromNodeId: 'bus', toNodeId: 'bus', operatingCurrent: 50, flowDirection: 'unknown', path: [] },
      ],
      'bus'
    );
    expect(fallback).toEqual({
      currentA: 80,
      incomingA: 80,
      outgoingA: 80,
      hasUnknown: false,
    });

    const unknownCurrent = summarizeNodeThroughCurrent(
      [
        { fromNodeId: 'bat', toNodeId: 'bus', operatingCurrent: 80, flowDirection: 'forward' },
        { fromNodeId: 'load', toNodeId: 'bus', operatingCurrent: null, flowDirection: 'unknown' },
      ],
      'bus'
    );
    expect(unknownCurrent).toEqual({
      currentA: 0,
      incomingA: 0,
      outgoingA: 0,
      hasUnknown: true,
    });

    expect(summarizeNodeThroughCurrent([], 'bus')).toEqual({
      currentA: 0,
      incomingA: 0,
      outgoingA: 0,
      hasUnknown: false,
    });
  });

  it('wertet Entlade- und Ladefluss pro Regime getrennt aus (entladedominant 100 A vs. 30 A und ladedominant 60 A vs. 40 A)', () => {
    // Entladedominant: 100 A Last + 30 A Booster an bidirektionaler Sammelschiene -> 100 A (nicht 130 A)
    const dischargeDominant = summarizeNodeThroughCurrent(
      [
        {
          fromNodeId: 'bat',
          toNodeId: 'bus',
          operatingCurrent: 100,
          flowDirection: 'bidirectional',
          path: ['bat', 'bus'],
          loadFlow: 100,
          altLoadFlow: 0,
          chargeFlow: 30,
          loadDirection: 'forward',
          chargeDirection: 'reverse',
          loadPath: ['bat', 'bus'],
          chargePath: ['booster', 'bus', 'bat'],
        },
        {
          fromNodeId: 'bus',
          toNodeId: 'load',
          operatingCurrent: 100,
          flowDirection: 'forward',
          path: ['bat', 'bus', 'load'],
          loadFlow: 100,
          altLoadFlow: 0,
          chargeFlow: 0,
          loadDirection: 'forward',
          chargeDirection: null,
          loadPath: ['bat', 'bus', 'load'],
          chargePath: null,
        },
        {
          fromNodeId: 'booster',
          toNodeId: 'bus',
          operatingCurrent: 30,
          flowDirection: 'forward',
          path: ['booster', 'bus'],
          loadFlow: 0,
          altLoadFlow: 0,
          chargeFlow: 30,
          loadDirection: null,
          chargeDirection: 'forward',
          loadPath: null,
          chargePath: ['booster', 'bus'],
        },
      ],
      'bus'
    );
    expect(dischargeDominant).toEqual({
      currentA: 100,
      incomingA: 100,
      outgoingA: 100,
      hasUnknown: false,
    });

    // Ladedominant: 60 A Booster + 40 A Last an bidirektionaler Sammelschiene -> 60 A (nicht 100 A)
    const chargeDominant = summarizeNodeThroughCurrent(
      [
        {
          fromNodeId: 'bat',
          toNodeId: 'bus',
          operatingCurrent: 60,
          flowDirection: 'bidirectional',
          path: ['booster', 'bus', 'bat'],
          loadFlow: 40,
          altLoadFlow: 0,
          chargeFlow: 60,
          loadDirection: 'forward',
          chargeDirection: 'reverse',
          loadPath: ['bat', 'bus'],
          chargePath: ['booster', 'bus', 'bat'],
        },
        {
          fromNodeId: 'bus',
          toNodeId: 'load',
          operatingCurrent: 40,
          flowDirection: 'forward',
          path: ['bat', 'bus', 'load'],
          loadFlow: 40,
          altLoadFlow: 0,
          chargeFlow: 0,
          loadDirection: 'forward',
          chargeDirection: null,
          loadPath: ['bat', 'bus', 'load'],
          chargePath: null,
        },
        {
          fromNodeId: 'booster',
          toNodeId: 'bus',
          operatingCurrent: 60,
          flowDirection: 'forward',
          path: ['booster', 'bus'],
          loadFlow: 0,
          altLoadFlow: 0,
          chargeFlow: 60,
          loadDirection: null,
          chargeDirection: 'forward',
          loadPath: null,
          chargePath: ['booster', 'bus'],
        },
      ],
      'bus'
    );
    expect(chargeDominant).toEqual({
      currentA: 60,
      incomingA: 60,
      outgoingA: 60,
      hasUnknown: false,
    });
  });

  it('behandelt Doppelrollen-Leitungen (z. B. EBL), altLoadFlow und gemischte Fallback-Leitungen ohne Stromverlust', () => {
    // Doppelrollen-EBL an Sammelschiene: Entladen 195.2 A (Inverter 166.7 + EBL-Last 28.5),
    // Laden 118 A (Booster 70 + MPPT 30 + EBL-Lader 18) -> max(195.2, 118) = 195.2 A.
    const dualRoleEbl = summarizeNodeThroughCurrent(
      [
        {
          fromNodeId: 'bat',
          toNodeId: 'bus',
          operatingCurrent: 195.2,
          flowDirection: 'bidirectional',
          path: ['bat', 'bus'],
          loadFlow: 195.2,
          altLoadFlow: 0,
          chargeFlow: 118,
          loadDirection: 'forward',
          chargeDirection: 'reverse',
        },
        {
          fromNodeId: 'bus',
          toNodeId: 'inverter',
          operatingCurrent: 166.7,
          flowDirection: 'forward',
          loadFlow: 166.7,
          altLoadFlow: 0,
          chargeFlow: 0,
          loadDirection: 'forward',
          chargeDirection: null,
        },
        {
          fromNodeId: 'bus',
          toNodeId: 'ebl',
          operatingCurrent: 28.5,
          flowDirection: 'bidirectional',
          loadFlow: 28.5,
          altLoadFlow: 0,
          chargeFlow: 18,
          loadDirection: 'forward',
          chargeDirection: 'reverse',
        },
        {
          fromNodeId: 'booster',
          toNodeId: 'bus',
          operatingCurrent: 70,
          flowDirection: 'forward',
          loadFlow: 0,
          altLoadFlow: 0,
          chargeFlow: 70,
          loadDirection: null,
          chargeDirection: 'forward',
        },
        {
          fromNodeId: 'mppt',
          toNodeId: 'bus',
          operatingCurrent: 30,
          flowDirection: 'forward',
          loadFlow: 0,
          altLoadFlow: 0,
          chargeFlow: 30,
          loadDirection: null,
          chargeDirection: 'forward',
        },
      ],
      'bus'
    );
    expect(dualRoleEbl.currentA).toBeCloseTo(195.2, 2);
    expect(dualRoleEbl.incomingA).toBeCloseTo(195.2, 2);
    expect(dualRoleEbl.outgoingA).toBeCloseTo(195.2, 2);
    expect(dualRoleEbl.hasUnknown).toBe(false);

    // altLoadFlow (z. B. AC-Wechselrichter hinter ATS) wird getrennt von loadFlow ausgewertet
    const altLoadDominant = summarizeNodeThroughCurrent(
      [
        {
          fromNodeId: 'ats',
          toNodeId: 'bus',
          operatingCurrent: 16,
          flowDirection: 'forward',
          loadFlow: 10,
          altLoadFlow: 16,
          chargeFlow: 0,
          loadDirection: 'forward',
          chargeDirection: null,
        },
        {
          fromNodeId: 'bus',
          toNodeId: 'load',
          operatingCurrent: 16,
          flowDirection: 'forward',
          loadFlow: 10,
          altLoadFlow: 16,
          chargeFlow: 0,
          loadDirection: 'forward',
          chargeDirection: null,
        },
      ],
      'bus'
    );
    expect(altLoadDominant).toEqual({
      currentA: 16,
      incomingA: 16,
      outgoingA: 16,
      hasUnknown: false,
    });

    // Gemischte Leitung ohne Regime-Daten (z. B. explicit-totalAmps) darf nicht still entfallen
    const withExplicitFallback = summarizeNodeThroughCurrent(
      [
        {
          fromNodeId: 'bat',
          toNodeId: 'bus',
          operatingCurrent: 40,
          flowDirection: 'forward',
          loadFlow: 40,
          altLoadFlow: 0,
          chargeFlow: 0,
          loadDirection: 'forward',
          chargeDirection: null,
        },
        {
          fromNodeId: 'bus',
          toNodeId: 'load1',
          operatingCurrent: 40,
          flowDirection: 'forward',
          loadFlow: 40,
          altLoadFlow: 0,
          chargeFlow: 0,
          loadDirection: 'forward',
          chargeDirection: null,
        },
        {
          fromNodeId: 'bus',
          toNodeId: 'explicitLoad',
          operatingCurrent: 50,
          flowDirection: 'unknown',
        },
      ],
      'bus'
    );
    expect(withExplicitFallback).toEqual({
      currentA: 90,
      incomingA: 40,
      outgoingA: 90,
      hasUnknown: false,
    });
  });

  it('befüllt per-Regime-Felder in getCableCurrents ohne bestehende Skalarfelder zu verändern', () => {
    const nodes: PlanNode[] = [
      node('bat', 'battery', { capacity: 200, nominalVoltage: 12.8 }),
      node('starter', 'battery', { role: 'starter', capacity: 80, nominalVoltage: 12.8 }),
      node('bus-plus', 'busbar', { role: 'positive', rating: 120 }),
      node('bus-minus', 'busbar', { role: 'negative', rating: 120 }),
      node('booster', 'dcdcCharger', { amps: 30 }),
      node('load', 'consumer', { watts: 1200 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-bat-p', 'bat', 'bus-plus', 'plus', 'plus'),
      edge('e-bat-m', 'bat', 'bus-minus', 'minus', 'minus'),
      edge('e-load-p', 'bus-plus', 'load', 'plus', 'plus'),
      edge('e-load-m', 'bus-minus', 'load', 'minus', 'minus'),
      edge('e-st-b-p', 'starter', 'booster', 'plus', 'plus'),
      edge('e-st-b-m', 'starter', 'booster', 'minus', 'minus'),
      edge('e-b-bus-p', 'booster', 'bus-plus', 'out_plus', 'plus'),
      edge('e-b-bus-m', 'booster', 'bus-minus', 'out_minus', 'minus'),
    ];

    const result = getCableCurrents(nodes, edges);
    const batPlus = result.byEdgeId.get('e-bat-p');
    expect(batPlus).toBeDefined();
    expect(batPlus!.operatingCurrent).toBe(100);
    expect(batPlus!.ib).toBe(100);
    expect(batPlus!.flowDirection).toBe('bidirectional');
    expect(batPlus!.loadFlow).toBe(100);
    expect(batPlus!.altLoadFlow).toBe(0);
    expect(batPlus!.chargeFlow).toBe(30);
    expect(batPlus!.loadDirection).toBe('forward');
    expect(batPlus!.chargeDirection).toBe('reverse');
    expect(batPlus!.loadPath).toEqual(['string:bat', 'bus-plus']);
    expect(batPlus!.chargePath).toEqual(['booster', 'bus-plus', 'string:bat']);
    expect(batPlus!.path).toEqual(batPlus!.loadPath);

    const plusBusCables = ['e-bat-p', 'e-load-p', 'e-b-bus-p'].map((id) => result.byEdgeId.get(id)!);
    const plusSummary = summarizeNodeThroughCurrent(plusBusCables, 'bus-plus');
    expect(plusSummary).toEqual({
      currentA: 100,
      incomingA: 100,
      outgoingA: 100,
      hasUnknown: false,
    });
  });
});

describe('mpptController als reine DC-Ladequelle', () => {
  it('modelliert mpptController ohne angeschlossenes Solarmodul als reine DC-Ladequelle ohne Phantomlast', () => {
    const nodes: PlanNode[] = [
      node('bat', 'battery', {
        label: 'Batterie',
        capacity: 100,
        nominalVoltage: 12.8,
        bmsContinuousDischarge: 25,
        bmsContinuousCharge: 50,
      }),
      node('bus-plus', 'busbar', { label: 'Plus-Schiene', role: 'positive' }),
      node('bus-minus', 'busbar', { label: 'Minus-Schiene', role: 'negative' }),
      node('mppt', 'mpptController', { label: 'MPPT 30A', amps: 30, efficiency: 98 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-bat-p', 'bat', 'bus-plus', 'plus', 'plus'),
      edge('e-bat-m', 'bat', 'bus-minus', 'minus', 'minus'),
      edge('e-mppt-p', 'mppt', 'bus-plus', 'out_plus', 'plus'),
      edge('e-mppt-m', 'mppt', 'bus-minus', 'out_minus', 'minus'),
    ];

    const result = getCableCurrents(nodes, edges);
    for (const edgeId of ['e-bat-p', 'e-bat-m', 'e-mppt-p', 'e-mppt-m']) {
      const entry = result.byEdgeId.get(edgeId);
      expect(entry).toBeDefined();
      expect(entry!.operatingCurrent).toBe(30);
      expect(entry!.chargeFlow).toBe(30);
      expect(entry!.loadFlow).toBe(0);
      expect(entry!.contributingLoads.some((c) => c.role === 'load')).toBe(false);
      expect(entry!.contributingLoads).toContainEqual(
        expect.objectContaining({ componentId: 'mppt', role: 'source', contribution: 30 })
      );
    }
  });

  it('behält Regel M für mpptController ohne Leistungsangabe und mit 0-W-Solarmodul bei (kein stiller Fallback)', () => {
    const unattachedNodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie', capacity: 100, nominalVoltage: 12.8 }),
      node('mppt', 'mpptController', { label: 'MPPT ohne Daten' }),
    ];
    const unattachedEdges: PlanEdge[] = [
      edge('e-p', 'mppt', 'bat', 'out_plus', 'plus'),
      edge('e-m', 'mppt', 'bat', 'out_minus', 'minus'),
    ];
    const unattachedResult = getCableCurrents(unattachedNodes, unattachedEdges);
    for (const edgeId of ['e-p', 'e-m']) {
      const entry = unattachedResult.byEdgeId.get(edgeId);
      expect(entry?.operatingCurrent).toBe(0);
      expect(entry?.chargeFlow ?? 0).toBe(0);
      expect(entry?.loadFlow ?? 0).toBe(0);
      expect(entry?.contributingLoads).toEqual([]);
    }

    const zeroSolarNodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie', capacity: 100, nominalVoltage: 12.8 }),
      node('mppt', 'mpptController', { label: 'MPPT 30A', amps: 30, efficiency: 98 }),
      node('pv', 'solar', { label: 'Solar ohne Leistung', watts: 0 }),
    ];
    const zeroSolarEdges: PlanEdge[] = [
      edge('e-pv-p', 'pv', 'mppt', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e-pv-m', 'pv', 'mppt', 'minus', 'minus', { edgeDomain: 'Solar' }),
      edge('e-dc-p', 'mppt', 'bat', 'out_plus', 'plus'),
      edge('e-dc-m', 'mppt', 'bat', 'out_minus', 'minus'),
    ];
    const zeroSolarResult = getCableCurrents(zeroSolarNodes, zeroSolarEdges);
    for (const edgeId of ['e-dc-p', 'e-dc-m']) {
      const entry = zeroSolarResult.byEdgeId.get(edgeId);
      expect(entry?.operatingCurrent).toBe(0);
      expect(entry?.chargeFlow ?? 0).toBe(0);
      expect(entry?.loadFlow ?? 0).toBe(0);
      expect(entry?.contributingLoads).toEqual([]);
    }
  });
});

describe('Serien-Brücken in 3S-, 4S-, Reverse-ID- und 4S2P-Batteriebänken (Union-Find-Endwurzel)', () => {
  const seriesCell = (bankId = 'bank-series'): Record<string, unknown> => ({
    role: 'house',
    capacity: 100,
    chemistry: 'LiFePO4',
    nominalVoltage: 12.8,
    internalResistance: 4,
    bankId,
    bankTopology: 'series',
  });

  it('weist allen Serien-Brücken in einer 3S-Bank (36 V / 38,4 V) den vollen Stringstrom zu', () => {
    // 1800 W / 36 V = 50 A
    const nodes: PlanNode[] = [
      node('b1', 'battery', { label: 'Batterie 1', ...seriesCell() }),
      node('b2', 'battery', { label: 'Batterie 2', ...seriesCell() }),
      node('b3', 'battery', { label: 'Batterie 3', ...seriesCell() }),
      node('load1', 'consumer', { label: '36V-Last', watts: 1800 }),
    ];
    const edges: PlanEdge[] = [
      edge('j1', 'b1', 'b2', 'plus', 'minus', { crossSection: 16, length: 0.2 }),
      edge('j2', 'b2', 'b3', 'plus', 'minus', { crossSection: 16, length: 0.2 }),
      edge('e-plus', 'b3', 'load1', 'plus', 'plus', { crossSection: 16, length: 1.5 }),
      edge('e-minus', 'load1', 'b1', 'minus', 'minus', { crossSection: 16, length: 1.5 }),
    ];

    const result = getCableCurrents(nodes, edges);
    const mainCurrent = result.byEdgeId.get('e-plus')?.operatingCurrent;
    expect(mainCurrent).toBeCloseTo(50, 1);
    for (const jumperId of ['j1', 'j2']) {
      const entry = result.byEdgeId.get(jumperId);
      expect(entry, jumperId).toBeDefined();
      expect(entry!.calculationMethod, jumperId).toBe('string-internal');
      expect(entry!.operatingCurrent, jumperId).toBe(mainCurrent);
    }
  });

  it('weist allen Serien-Brücken in einer 4S-Bank (48 V / 51,2 V) den vollen Stringstrom zu (inkl. Bidirektionalität)', () => {
    // 1200 W / 48 V = 25 A Laststrom, MPPT liefert 40 A Ladestrom → string-internal nimmt max(25, 40) = 40 A.
    const nodes: PlanNode[] = [
      node('b1', 'battery', { label: 'Batterie 1', ...seriesCell() }),
      node('b2', 'battery', { label: 'Batterie 2', ...seriesCell() }),
      node('b3', 'battery', { label: 'Batterie 3', ...seriesCell() }),
      node('b4', 'battery', { label: 'Batterie 4', ...seriesCell() }),
      node('bus-p', 'busbar', { label: 'Plus-Schiene', role: 'positive' }),
      node('bus-m', 'busbar', { label: 'Minus-Schiene', role: 'negative' }),
      node('load1', 'consumer', { label: '48V-Last', watts: 1200 }),
      node('mppt', 'mpptController', { label: 'MPPT 40A', amps: 40, efficiency: 98 }),
    ];
    const edges: PlanEdge[] = [
      edge('j1', 'b1', 'b2', 'plus', 'minus', { crossSection: 16, length: 0.2 }),
      edge('j2', 'b2', 'b3', 'plus', 'minus', { crossSection: 16, length: 0.2 }),
      edge('j3', 'b3', 'b4', 'plus', 'minus', { crossSection: 16, length: 0.2 }),
      edge('e-bat-p', 'b4', 'bus-p', 'plus', 'plus', { crossSection: 16, length: 1 }),
      edge('e-bat-m', 'b1', 'bus-m', 'minus', 'minus', { crossSection: 16, length: 1 }),
      edge('e-load-p', 'bus-p', 'load1', 'plus', 'plus', { crossSection: 10, length: 1 }),
      edge('e-load-m', 'load1', 'bus-m', 'minus', 'minus', { crossSection: 10, length: 1 }),
      edge('e-mppt-p', 'mppt', 'bus-p', 'out_plus', 'plus', { crossSection: 10, length: 1 }),
      edge('e-mppt-m', 'mppt', 'bus-m', 'out_minus', 'minus', { crossSection: 10, length: 1 }),
    ];

    const result = getCableCurrents(nodes, edges);
    for (const jumperId of ['j1', 'j2', 'j3']) {
      const entry = result.byEdgeId.get(jumperId);
      expect(entry, jumperId).toBeDefined();
      expect(entry!.calculationMethod, jumperId).toBe('string-internal');
      expect(entry!.operatingCurrent, jumperId).toBeCloseTo(40, 1);
    }
  });

  it('behandelt umgekehrte und nicht-monotone Batterie-ID-Reihenfolgen deterministisch', () => {
    // 2400 W / 48 V = 50 A
    const nodes: PlanNode[] = [
      node('z-bat', 'battery', { label: 'Batterie Z', ...seriesCell() }),
      node('a-bat', 'battery', { label: 'Batterie A', ...seriesCell() }),
      node('m-bat', 'battery', { label: 'Batterie M', ...seriesCell() }),
      node('c-bat', 'battery', { label: 'Batterie C', ...seriesCell() }),
      node('load1', 'consumer', { label: '48V-Last', watts: 2400 }),
    ];
    const edges: PlanEdge[] = [
      edge('j-mc', 'm-bat', 'c-bat', 'plus', 'minus', { crossSection: 16, length: 0.2 }),
      edge('j-za', 'z-bat', 'a-bat', 'plus', 'minus', { crossSection: 16, length: 0.2 }),
      edge('j-am', 'a-bat', 'm-bat', 'plus', 'minus', { crossSection: 16, length: 0.2 }),
      edge('e-plus', 'c-bat', 'load1', 'plus', 'plus', { crossSection: 16, length: 1.5 }),
      edge('e-minus', 'load1', 'z-bat', 'minus', 'minus', { crossSection: 16, length: 1.5 }),
    ];

    const result = getCableCurrents(nodes, edges);
    const mainCurrent = result.byEdgeId.get('e-plus')?.operatingCurrent;
    expect(mainCurrent).toBeCloseTo(50, 1);
    for (const jumperId of ['j-mc', 'j-za', 'j-am']) {
      const entry = result.byEdgeId.get(jumperId);
      expect(entry, jumperId).toBeDefined();
      expect(entry!.calculationMethod, jumperId).toBe('string-internal');
      expect(entry!.operatingCurrent, jumperId).toBe(mainCurrent);
    }
  });

  it('ordnet in einer 4S2P-Bank jeder Serien-Brücke den Strom ihres eigenen Parallelstrangs zu', () => {
    // 4800 W / 48 V = 100 A gesamt → zwei identische 4S-Stränge teilen sich auf je 50 A.
    const nodes: PlanNode[] = [
      node('s1-b1', 'battery', { label: 'S1-B1', ...seriesCell('bank-4s2p-s1') }),
      node('s1-b2', 'battery', { label: 'S1-B2', ...seriesCell('bank-4s2p-s1') }),
      node('s1-b3', 'battery', { label: 'S1-B3', ...seriesCell('bank-4s2p-s1') }),
      node('s1-b4', 'battery', { label: 'S1-B4', ...seriesCell('bank-4s2p-s1') }),
      node('s2-b1', 'battery', { label: 'S2-B1', ...seriesCell('bank-4s2p-s2') }),
      node('s2-b2', 'battery', { label: 'S2-B2', ...seriesCell('bank-4s2p-s2') }),
      node('s2-b3', 'battery', { label: 'S2-B3', ...seriesCell('bank-4s2p-s2') }),
      node('s2-b4', 'battery', { label: 'S2-B4', ...seriesCell('bank-4s2p-s2') }),
      node('bus-p', 'busbar', { label: 'Plus-Schiene', role: 'positive' }),
      node('bus-m', 'busbar', { label: 'Minus-Schiene', role: 'negative' }),
      node('load1', 'consumer', { label: '48V-Großlast', watts: 4800 }),
    ];
    const edges: PlanEdge[] = [
      edge('s1-j1', 's1-b1', 's1-b2', 'plus', 'minus', { crossSection: 16, length: 0.2 }),
      edge('s1-j2', 's1-b2', 's1-b3', 'plus', 'minus', { crossSection: 16, length: 0.2 }),
      edge('s1-j3', 's1-b3', 's1-b4', 'plus', 'minus', { crossSection: 16, length: 0.2 }),
      edge('s2-j1', 's2-b1', 's2-b2', 'plus', 'minus', { crossSection: 16, length: 0.2 }),
      edge('s2-j2', 's2-b2', 's2-b3', 'plus', 'minus', { crossSection: 16, length: 0.2 }),
      edge('s2-j3', 's2-b3', 's2-b4', 'plus', 'minus', { crossSection: 16, length: 0.2 }),
      edge('e-s1-p', 's1-b4', 'bus-p', 'plus', 'plus', { crossSection: 25, length: 0.5 }),
      edge('e-s1-m', 's1-b1', 'bus-m', 'minus', 'minus', { crossSection: 25, length: 0.5 }),
      edge('e-s2-p', 's2-b4', 'bus-p', 'plus', 'plus', { crossSection: 25, length: 0.5 }),
      edge('e-s2-m', 's2-b1', 'bus-m', 'minus', 'minus', { crossSection: 25, length: 0.5 }),
      edge('e-load-p', 'bus-p', 'load1', 'plus', 'plus', { crossSection: 35, length: 1.5 }),
      edge('e-load-m', 'load1', 'bus-m', 'minus', 'minus', { crossSection: 35, length: 1.5 }),
    ];

    const result = getCableCurrents(nodes, edges);
    for (const jumperId of ['s1-j1', 's1-j2', 's1-j3', 's2-j1', 's2-j2', 's2-j3']) {
      const entry = result.byEdgeId.get(jumperId);
      expect(entry, jumperId).toBeDefined();
      expect(entry!.calculationMethod, jumperId).toBe('string-internal');
      expect(entry!.operatingCurrent, jumperId).toBeCloseTo(50, 1);
    }
  });
});

describe('applyFlow Pfadorientierung (pathOrder unabhängig von flowClass)', () => {
  it('direkter Insel-AC-Plan (inverter -> consumer230v) meldet forward und source-to-sink loadPath', () => {
    const nodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      node('inv', 'inverter', { label: 'Wechselrichter', continuousPower: 1500, watts: 1500 }),
      node('load230', 'consumer230v', { label: '230V Steckdose', watts: 690 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-dc-p', 'bat', 'inv', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-dc-m', 'inv', 'bat', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-ac', 'inv', 'load230', 'ac_out', 'ac_in', { edgeDomain: 'AC_230V' }),
    ];

    const result = getCableCurrents(nodes, edges);
    const acEntry = result.byEdgeId.get('e-ac');
    expect(acEntry).toBeDefined();
    expect(acEntry!.operatingCurrent).toBeCloseTo(3, 2);
    expect(acEntry!.direction).toBe('forward');
    expect(acEntry!.loadDirection).toBe('forward');
    expect(acEntry!.loadPath).toEqual(['inv', 'load230']);
  });

  it('mehrstufiger Insel-AC-Plan (inverter -> rcbo -> consumer230v) meldet forward und source-to-sink loadPath je Segment', () => {
    const nodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      node('inv', 'inverter', { label: 'Wechselrichter', continuousPower: 1500, watts: 1500 }),
      node('rcbo', 'fuse', { label: 'FI/LS 16A', rating: 16, fuseType: 'RCBO' }),
      node('load230', 'consumer230v', { label: '230V Steckdose', watts: 1150 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-dc-p', 'bat', 'inv', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-dc-m', 'inv', 'bat', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-inv-rcbo', 'inv', 'rcbo', 'ac_out', 'in', { edgeDomain: 'AC_230V' }),
      edge('e-rcbo-load', 'rcbo', 'load230', 'out', 'ac_in', { edgeDomain: 'AC_230V' }),
    ];

    const result = getCableCurrents(nodes, edges);
    const seg1 = result.byEdgeId.get('e-inv-rcbo');
    const seg2 = result.byEdgeId.get('e-rcbo-load');

    expect(seg1).toBeDefined();
    expect(seg1!.operatingCurrent).toBeCloseTo(5, 2);
    expect(seg1!.direction).toBe('forward');
    expect(seg1!.loadDirection).toBe('forward');
    expect(seg1!.loadPath).toEqual(['inv', 'rcbo']);

    expect(seg2).toBeDefined();
    expect(seg2!.operatingCurrent).toBeCloseTo(5, 2);
    expect(seg2!.direction).toBe('forward');
    expect(seg2!.loadDirection).toBe('forward');
    expect(seg2!.loadPath).toEqual(['inv', 'rcbo', 'load230']);
  });

  it('umgekehrt gezeichnete AC-Kante im Insel-Plan meldet reverse bei unverändertem source-to-sink loadPath', () => {
    const nodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      node('inv', 'inverter', { label: 'Wechselrichter', continuousPower: 1500, watts: 1500 }),
      node('rcbo', 'fuse', { label: 'FI/LS 16A', rating: 16, fuseType: 'RCBO' }),
      node('load230', 'consumer230v', { label: '230V Steckdose', watts: 690 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-dc-p', 'bat', 'inv', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-dc-m', 'inv', 'bat', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-inv-rcbo', 'inv', 'rcbo', 'ac_out', 'in', { edgeDomain: 'AC_230V' }),
      // Bewusst rückwärts gezeichnet (source = load230, target = rcbo)
      edge('e-load-rcbo-rev', 'load230', 'rcbo', 'ac_in', 'out', { edgeDomain: 'AC_230V' }),
    ];

    const result = getCableCurrents(nodes, edges);
    const revSeg = result.byEdgeId.get('e-load-rcbo-rev');

    expect(revSeg).toBeDefined();
    expect(revSeg!.operatingCurrent).toBeCloseTo(3, 2);
    expect(revSeg!.direction).toBe('reverse');
    expect(revSeg!.loadDirection).toBe('reverse');
    expect(revSeg!.loadPath).toEqual(['inv', 'rcbo', 'load230']);
  });

  it('Pflichtspeisung (a4b) im DC-Netz orientiert Plus (Quelle->Last) und Minus (Last->Quelle) physikalisch korrekt', () => {
    // Batterie <-> Ladegerät (fixe Quelle ohne Pass-Through) <-> Last (ohne Bypass zur Batterie):
    // Schritt (a1) lädt Batterie, Schritt (a4b) speist Last mit pathOrder='source-to-sink' und flowClass='load'.
    const nodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      node('chg', 'charger', { label: 'Ladegerät 30A', amps: 30 }),
      node('load1', 'consumer', { label: 'DC-Last 10A', watts: 120 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-chg-bat-p', 'chg', 'bat', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-chg-m', 'bat', 'chg', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-chg-load-p', 'chg', 'load1', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-load-chg-m', 'load1', 'chg', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
    ];

    const result = getCableCurrents(nodes, edges);
    const plusLoad = result.byEdgeId.get('e-chg-load-p');
    const minusLoad = result.byEdgeId.get('e-load-chg-m');

    expect(plusLoad).toBeDefined();
    expect(plusLoad!.operatingCurrent).toBeCloseTo(10, 2);
    expect(plusLoad!.direction).toBe('forward');
    expect(plusLoad!.loadDirection).toBe('forward');
    expect(plusLoad!.loadPath).toEqual(['chg', 'load1']);

    expect(minusLoad).toBeDefined();
    expect(minusLoad!.operatingCurrent).toBeCloseTo(10, 2);
    expect(minusLoad!.direction).toBe('forward');
    expect(minusLoad!.loadDirection).toBe('forward');
    expect(minusLoad!.loadPath).toEqual(['load1', 'chg']);
  });

  it('Landstrom-Bypass mit alt-load-AC-Modus behält forward und source-to-sink loadPath bei', () => {
    const nodes: PlanNode[] = [
      node('bat', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      node('shore', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
      node('inv', 'inverter', { label: 'Wechselrichter', continuousPower: 1500, watts: 1500 }),
      node('rcbo', 'fuse', { label: 'FI/LS 16A', rating: 16, fuseType: 'RCBO' }),
      node('load230', 'consumer230v', { label: '230V Steckdose', watts: 690 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-dc-p', 'bat', 'inv', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-dc-m', 'inv', 'bat', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shore-rcbo', 'shore', 'rcbo', 'ac_out', 'in', { edgeDomain: 'AC_230V' }),
      edge('e-inv-rcbo', 'inv', 'rcbo', 'ac_out', 'in', { edgeDomain: 'AC_230V' }),
      edge('e-rcbo-load', 'rcbo', 'load230', 'out', 'ac_in', { edgeDomain: 'AC_230V' }),
    ];

    const result = getCableCurrents(nodes, edges);
    const invBranch = result.byEdgeId.get('e-inv-rcbo');
    const loadBranch = result.byEdgeId.get('e-rcbo-load');

    expect(invBranch).toBeDefined();
    expect(invBranch!.altLoadFlow).toBeCloseTo(3, 2);
    expect(invBranch!.loadFlow).toBe(0);
    expect(invBranch!.direction).toBe('forward');
    expect(invBranch!.loadDirection).toBe('forward');
    expect(invBranch!.loadPath).toEqual(['inv', 'rcbo']);

    expect(loadBranch).toBeDefined();
    expect(loadBranch!.operatingCurrent).toBeCloseTo(3, 2);
    expect(loadBranch!.direction).toBe('forward');
    expect(loadBranch!.loadDirection).toBe('forward');
    expect(loadBranch!.loadPath).toEqual(['shore', 'rcbo', 'load230']);
  });
});

describe('applyFlow — lazy path allocation & indexed contributions', () => {
  const buildReferenceLattice = (
    nodeCount: number,
    edgesPerNode: number
  ): { nodes: PlanNode[]; edges: PlanEdge[] } => {
    const nodes: PlanNode[] = [];
    for (let i = 0; i < nodeCount; i += 1) {
      nodes.push({
        id: `n${i}`,
        type: i % 4 === 0 ? 'battery' : i % 4 === 1 ? 'shunt' : i % 4 === 2 ? 'fuse' : 'consumer',
        position: { x: (i % 8) * 220, y: Math.floor(i / 8) * 160 },
        width: 192,
        height: 120,
        data: { label: `Node ${i}`, ...(i % 4 === 3 ? { watts: 120 } : {}) },
      } as PlanNode);
    }
    const edges: PlanEdge[] = [];
    for (let i = 1; i < nodeCount; i += 1) {
      for (let j = 0; j < edgesPerNode; j += 1) {
        const target = i - 1 - j;
        if (target < 0) break;
        edges.push({
          id: `e${edges.length}`,
          source: `n${target}`,
          target: `n${i}`,
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: {},
        });
      }
    }
    return { nodes, edges };
  };

  const fullByEdgeIdProjection = (model: CableCurrentModel) =>
    [...model.byEdgeId.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([id, entry]) => ({
        id,
        operatingCurrent: entry.operatingCurrent,
        calculationMethod: entry.calculationMethod,
        voltage: entry.voltage,
        direction: entry.direction,
        loadFlow: entry.loadFlow,
        altLoadFlow: entry.altLoadFlow,
        chargeFlow: entry.chargeFlow,
        loadDirection: entry.loadDirection,
        chargeDirection: entry.chargeDirection,
        path: entry.path,
        loadPath: entry.loadPath,
        chargePath: entry.chargePath,
        splitMethod: entry.splitMethod,
        splitConfidence: entry.splitConfidence,
        contributingLoads: entry.contributingLoads,
        upstreamSources: entry.upstreamSources,
        downstreamLoads: entry.downstreamLoads,
        assumptions: entry.assumptions,
      }));

  it('deckt load, alt-load und charge über plus, minus und ac sowie Doppelrolle und Parallelpfade ab', () => {
    const nodes: PlanNode[] = [
      node('bat1', 'battery', {
        label: 'Batterie 1',
        capacity: 100,
        chemistry: 'LiFePO4',
        bankId: 'haus',
        bankTopology: 'parallel',
      }),
      node('bat2', 'battery', {
        label: 'Batterie 2',
        capacity: 100,
        chemistry: 'LiFePO4',
        bankId: 'haus',
        bankTopology: 'parallel',
      }),
      node('busP', 'busbar', { label: 'Plus-Schiene' }),
      node('busM', 'busbar', { label: 'Minus-Schiene' }),
      node('mppt', 'mpptController', { label: 'MPPT 30A', amps: 30 }),
      node('solar', 'solar', { label: 'Solar 400W', watts: 400 }),
      node('dcLoad', 'consumer', { label: 'Kühlbox 12V', watts: 120 }),
      node('inv', 'inverter', { label: 'Wechselrichter 1000W', continuousPower: 1000, watts: 1000 }),
      node('shore', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
      node('rcbo', 'fuse', { label: 'FI/LS 16A', rating: 16, fuseType: 'RCBO' }),
      node('acLoad', 'consumer230v', { label: '230V Steckdose', watts: 690 }),
    ];
    const edges: PlanEdge[] = [
      edge('e-bat1-p', 'bat1', 'busP', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat2-p', 'bat2', 'busP', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat1-m', 'bat1', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-bat2-m', 'bat2', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-solar-mppt', 'solar', 'mppt', 'plus', 'plus', { edgeDomain: 'Solar' }),
      edge('e-mppt-p', 'mppt', 'busP', 'dc_out_plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-mppt-m', 'mppt', 'busM', 'dc_out_minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-load-p', 'busP', 'dcLoad', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-load-m', 'dcLoad', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-inv-p', 'busP', 'inv', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-inv-m', 'inv', 'busM', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shore-rcbo', 'shore', 'rcbo', 'ac_out', 'in', { edgeDomain: 'AC_230V' }),
      edge('e-inv-rcbo', 'inv', 'rcbo', 'ac_out', 'in', { edgeDomain: 'AC_230V' }),
      edge('e-rcbo-acload', 'rcbo', 'acLoad', 'out', 'ac_in', { edgeDomain: 'AC_230V' }),
    ];

    const model = modelOf(nodes, edges);

    // Parallel battery plus/minus branches carry both load and charge flows with preserved paths & split metadata.
    for (const edgeId of ['e-bat1-p', 'e-bat2-p', 'e-bat1-m', 'e-bat2-m']) {
      const entry = model.byEdgeId.get(edgeId);
      expect(entry, edgeId).toBeDefined();
      expect(entry!.loadFlow).toBeGreaterThan(0);
      expect(entry!.chargeFlow).toBeGreaterThan(0);
      expect(entry!.loadDirection).not.toBeNull();
      expect(entry!.chargeDirection).not.toBeNull();
      expect(entry!.loadPath?.length).toBeGreaterThanOrEqual(2);
      expect(entry!.chargePath?.length).toBeGreaterThanOrEqual(2);
      expect(entry!.splitMethod).toBe('equal-equivalent-paths');
      const keys = entry!.contributingLoads.map((c) => `${c.role}:${c.componentId}`);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys).toContain('load:dcLoad');
      expect(keys).toContain('load:inv');
      expect(keys).toContain('source:mppt');
    }

    // Plus net: loadPath starts at battery string, chargePath starts at mppt.
    expect(model.byEdgeId.get('e-bat1-p')!.loadPath).toEqual(['string:bat1', 'busP']);
    expect(model.byEdgeId.get('e-bat1-p')!.chargePath).toEqual(['mppt', 'busP', 'string:bat1']);

    // Minus net: mirrored physical orientation (load returns toward battery string, charge flows from battery string to mppt).
    expect(model.byEdgeId.get('e-bat1-m')!.loadPath?.[0]).toBe('dcLoad');
    expect(model.byEdgeId.get('e-bat1-m')!.chargePath).toEqual(['string:bat1', 'busM']);

    // Dual-role inverter is classified across DC (load) and AC (source).
    expect(model.dualRoleTopology.has('inv')).toBe(true);

    // AC net: alt-load writes loadDirection & loadPath on inverter branch while shorePower supplies main AC load.
    const invAc = model.byEdgeId.get('e-inv-rcbo')!;
    expect(invAc.altLoadFlow).toBeCloseTo(3, 2);
    expect(invAc.loadFlow).toBe(0);
    expect(invAc.loadDirection).toBe('forward');
    expect(invAc.loadPath).toEqual(['inv', 'rcbo']);

    const acLoadEdge = model.byEdgeId.get('e-rcbo-acload')!;
    expect(acLoadEdge.loadFlow).toBeCloseTo(3, 2);
    expect(acLoadEdge.altLoadFlow).toBeCloseTo(3, 2);
    expect(acLoadEdge.loadDirection).toBe('forward');
    expect(acLoadEdge.loadPath).toEqual(['shore', 'rcbo', 'acLoad']);
  });

  it('liefert identische byEdgeId-Ausgaben auf allen 8 Vorlagen und dem 1x/2x/3x-Referenzgitter', () => {
    expect(PLANNER_TEMPLATES).toHaveLength(8);

    const plans: Array<{ name: string; nodes: PlanNode[]; edges: PlanEdge[] }> = [
      ...PLANNER_TEMPLATES.map((meta) => {
        const tpl = TEMPLATES_DICT[meta.id as keyof typeof TEMPLATES_DICT];
        if (!tpl) throw new Error(`Vorlage ${meta.id} fehlt in TEMPLATES_DICT`);
        return {
          name: `template:${meta.id}`,
          nodes: tpl.nodes as PlanNode[],
          edges: tpl.edges as PlanEdge[],
        };
      }),
      { name: 'lattice:1x', ...buildReferenceLattice(36, 3) },
      { name: 'lattice:2x', ...buildReferenceLattice(72, 3) },
      { name: 'lattice:3x', ...buildReferenceLattice(108, 3) },
    ];

    for (const plan of plans) {
      const cloneA = {
        nodes: plan.nodes.map((n) => ({
          ...n,
          position: { ...n.position },
          data: { ...(n.data as object) },
        })),
        edges: plan.edges.map((e) => ({ ...e, data: { ...((e.data ?? {}) as object) } })),
      };
      const cloneB = {
        nodes: plan.nodes.map((n) => ({
          ...n,
          position: { ...n.position },
          data: { ...(n.data as object) },
        })),
        edges: plan.edges.map((e) => ({ ...e, data: { ...((e.data ?? {}) as object) } })),
      };

      const modelA = modelOf(cloneA.nodes, cloneA.edges);
      const modelB = modelOf(cloneB.nodes, cloneB.edges);
      expect(fullByEdgeIdProjection(modelA), plan.name).toEqual(fullByEdgeIdProjection(modelB));

      for (const [edgeId, entry] of modelA.byEdgeId) {
        const contribKeys = entry.contributingLoads.map((c) => `${c.role}:${c.componentId}`);
        expect(new Set(contribKeys).size, `${plan.name}:${edgeId} duplicate contribution key`).toBe(
          contribKeys.length
        );
        if (entry.calculationMethod === 'flow-model') {
          if ((entry.loadFlow ?? 0) > 0 || (entry.altLoadFlow ?? 0) > 0) {
            expect(entry.loadDirection, `${plan.name}:${edgeId} loadDirection`).not.toBeNull();
            expect(entry.loadPath?.length ?? 0, `${plan.name}:${edgeId} loadPath`).toBeGreaterThanOrEqual(2);
          }
          if ((entry.chargeFlow ?? 0) > 0) {
            expect(entry.chargeDirection, `${plan.name}:${edgeId} chargeDirection`).not.toBeNull();
            expect(entry.chargePath?.length ?? 0, `${plan.name}:${edgeId} chargePath`).toBeGreaterThanOrEqual(
              2
            );
          }
        }
      }
    }
  });
});
