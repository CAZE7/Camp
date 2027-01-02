import { describe, expect, it } from 'vitest';

import type { Edge, Node } from '../domain/graph';
import {
  UPSTREAM_FUSE_RESISTANCE_OHM,
  UPSTREAM_JUNCTION_CONTACT_RESISTANCE_OHM,
  createDcShortCircuitSolver,
  fuseTypeCatalogRangeLabel,
} from './shortCircuitPath';

function makeNode(id: string, type: string, data: Record<string, unknown> = {}): Node {
  return { id, type, position: { x: 0, y: 0 }, data };
}

function makeEdge(
  id: string,
  source: string,
  sourceHandle: string,
  target: string,
  targetHandle: string,
  data: Record<string, unknown> = {}
): Edge {
  return { id, source, sourceHandle, target, targetHandle, data };
}

describe('lib/electricalGraph/shortCircuitPath', () => {
  const buildLinearFeederPlan = (opts: {
    feederPlusLength?: number;
    feederPlusCs?: number;
    feederMinusLength?: number;
    feederMinusCs?: number;
    includeMinus?: boolean;
    mainFuseType?: string;
    mainFuseSize?: number;
  }) => {
    const nodes: Node[] = [
      makeNode('bat1', 'battery', {
        label: '200Ah LiFePO4',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      makeNode('busP', 'busbar', { label: 'Plus-Schiene', rating: 250 }),
      makeNode('busM', 'busbar', { label: 'Minus-Schiene', rating: 250 }),
      makeNode('load1', 'consumer', { label: 'Kühlbox', watts: 60 }),
    ];
    const edges: Edge[] = [
      makeEdge('e-main-p', 'bat1', 'plus', 'busP', 'plus', {
        edgeDomain: 'DC_12V',
        length: opts.feederPlusLength,
        crossSection: opts.feederPlusCs,
        fuseSize: opts.mainFuseSize ?? 200,
        fuseType: opts.mainFuseType ?? 'classT',
        fuseOffset: 0.1,
      }),
      makeEdge('e-branch-p', 'busP', 'plus', 'load1', 'plus', {
        edgeDomain: 'DC_12V',
        length: 2,
        crossSection: 2.5,
        fuseSize: 15,
        fuseType: 'ato',
        fuseOffset: 0,
      }),
    ];
    if (opts.includeMinus !== false) {
      edges.push(
        makeEdge('e-main-m', 'busM', 'minus', 'bat1', 'minus', {
          edgeDomain: 'DC_12V',
          length: opts.feederMinusLength,
          crossSection: opts.feederMinusCs,
        }),
        makeEdge('e-branch-m', 'load1', 'minus', 'busM', 'minus', {
          edgeDomain: 'DC_12V',
          length: 2,
          crossSection: 2.5,
        })
      );
    }
    return { nodes, edges };
  };

  it('senkt I_k monoton mit steigender Plus- und Minus-Zuleitungslänge und erhöht I_k mit größerem Querschnitt', () => {
    const shortPlus = buildLinearFeederPlan({
      feederPlusLength: 0.5,
      feederPlusCs: 35,
      feederMinusLength: 0.5,
      feederMinusCs: 35,
    });
    const longPlus = buildLinearFeederPlan({
      feederPlusLength: 2.0,
      feederPlusCs: 35,
      feederMinusLength: 0.5,
      feederMinusCs: 35,
    });
    const longMinus = buildLinearFeederPlan({
      feederPlusLength: 0.5,
      feederPlusCs: 35,
      feederMinusLength: 2.0,
      feederMinusCs: 35,
    });
    const thickerPlus = buildLinearFeederPlan({
      feederPlusLength: 2.0,
      feederPlusCs: 70,
      feederMinusLength: 2.0,
      feederMinusCs: 70,
    });

    const ikShort = createDcShortCircuitSolver(shortPlus.nodes, shortPlus.edges).ikAtEdgeLocation(
      'e-branch-p',
      0,
      2.5
    )!;
    const ikLongPlus = createDcShortCircuitSolver(longPlus.nodes, longPlus.edges).ikAtEdgeLocation(
      'e-branch-p',
      0,
      2.5
    )!;
    const ikLongMinus = createDcShortCircuitSolver(longMinus.nodes, longMinus.edges).ikAtEdgeLocation(
      'e-branch-p',
      0,
      2.5
    )!;
    const ikThicker = createDcShortCircuitSolver(thickerPlus.nodes, thickerPlus.edges).ikAtEdgeLocation(
      'e-branch-p',
      0,
      2.5
    )!;

    expect(ikLongPlus.ikA).toBeLessThan(ikShort.ikA);
    expect(ikLongMinus.ikA).toBeLessThan(ikShort.ikA);
    expect(ikLongPlus.upstreamPlusResistanceOhm).toBeGreaterThan(ikShort.upstreamPlusResistanceOhm);
    expect(ikLongMinus.upstreamMinusResistanceOhm).toBeGreaterThan(ikShort.upstreamMinusResistanceOhm);
    expect(ikThicker.ikA).toBeGreaterThan(ikLongPlus.ikA);
    expect(ikShort.contactAndFuseResistanceOhm).toBeCloseTo(
      UPSTREAM_JUNCTION_CONTACT_RESISTANCE_OHM + UPSTREAM_FUSE_RESISTANCE_OHM,
      10
    );
  });

  it('fällt ohne modellierten Minus-Rückleiter auf 2 · R_plus zurück', () => {
    const withoutMinus = buildLinearFeederPlan({
      feederPlusLength: 1.0,
      feederPlusCs: 16,
      includeMinus: false,
    });
    const solver = createDcShortCircuitSolver(withoutMinus.nodes, withoutMinus.edges);
    const res = solver.ikAtEdgeLocation('e-branch-p', 0, 2.5)!;
    expect(res.upstreamMinusResistanceOhm).toBeCloseTo(res.upstreamPlusResistanceOhm, 10);
    expect(res.upstreamPlusResistanceOhm).toBeGreaterThan(0);
  });

  it('bewertet fehlende vorgelagerte Kabellänge oder Querschnitt konservativ mit 0 Ω (Regel M)', () => {
    const missingLen = buildLinearFeederPlan({
      feederPlusLength: undefined,
      feederPlusCs: 16,
      feederMinusLength: 1.0,
      feederMinusCs: 16,
    });
    const missingCs = buildLinearFeederPlan({
      feederPlusLength: 1.0,
      feederPlusCs: undefined,
      feederMinusLength: 1.0,
      feederMinusCs: undefined,
    });
    const known = buildLinearFeederPlan({
      feederPlusLength: 1.0,
      feederPlusCs: 16,
      feederMinusLength: 1.0,
      feederMinusCs: 16,
    });

    const resMissingLen = createDcShortCircuitSolver(missingLen.nodes, missingLen.edges).ikAtEdgeLocation(
      'e-branch-p',
      0,
      2.5
    )!;
    const resMissingCs = createDcShortCircuitSolver(missingCs.nodes, missingCs.edges).ikAtEdgeLocation(
      'e-branch-p',
      0,
      2.5
    )!;
    const resKnown = createDcShortCircuitSolver(known.nodes, known.edges).ikAtEdgeLocation(
      'e-branch-p',
      0,
      2.5
    )!;

    expect(resMissingLen.upstreamPlusResistanceOhm).toBe(0);
    expect(resMissingLen.hasMissingUpstreamDimensions).toBe(true);
    expect(resMissingLen.ikA).toBeGreaterThan(resKnown.ikA);

    expect(resMissingCs.upstreamPlusResistanceOhm).toBe(0);
    expect(resMissingCs.upstreamMinusResistanceOhm).toBe(0);
    expect(resMissingCs.hasMissingUpstreamDimensions).toBe(true);
    expect(resMissingCs.ikA).toBeGreaterThan(resMissingLen.ikA);
  });

  it('wählt bei parallelen Pfaden zur selben Batteriebank den Pfad mit minimaler Impedanz (konservativ höchstes I_k)', () => {
    const nodes: Node[] = [
      makeNode('bat1', 'battery', {
        label: '200Ah LiFePO4',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      makeNode('busP', 'busbar', { label: 'Plus-Schiene', rating: 250 }),
      makeNode('load1', 'consumer', { label: 'Last', watts: 60 }),
    ];
    const edges: Edge[] = [
      // Langer, dünner Pfad
      makeEdge('e-slow', 'bat1', 'plus', 'busP', 'plus', {
        edgeDomain: 'DC_12V',
        length: 5,
        crossSection: 6,
      }),
      // Kurzer, dicker Pfad (kleinere Impedanz → höheres I_k)
      makeEdge('e-fast', 'bat1', 'plus', 'busP', 'plus', {
        edgeDomain: 'DC_12V',
        length: 0.3,
        crossSection: 50,
      }),
      makeEdge('e-branch', 'busP', 'plus', 'load1', 'plus', {
        edgeDomain: 'DC_12V',
        length: 2,
        crossSection: 2.5,
        fuseSize: 15,
        fuseType: 'ato',
      }),
    ];

    const solver = createDcShortCircuitSolver(nodes, edges);
    const loc = solver.ikAtEdgeLocation('e-branch', 0, 2.5)!;
    expect(loc.upstreamEdgeIds).toEqual(['e-fast']);
  });

  it('zählt eine geteilte Shunt-Rückleiterkette nicht doppelt über eine Plus-Hauptschalter-Kette', () => {
    const nodes: Node[] = [
      makeNode('bat1', 'battery', {
        label: '200Ah LiFePO4',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      makeNode('sw1', 'mainSwitch', { label: 'Hauptschalter', rating: 250 }),
      makeNode('busP', 'busbar', { label: 'Plus-Schiene', rating: 250 }),
      makeNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
      makeNode('busM', 'busbar', { label: 'Minus-Schiene', rating: 250 }),
      makeNode('load1', 'consumer', { label: 'Last', watts: 120 }),
    ];
    const edges: Edge[] = [
      makeEdge('e-bat-sw', 'bat1', 'plus', 'sw1', 'plus', {
        edgeDomain: 'DC_12V',
        length: 0.2,
        crossSection: 50,
        fuseSize: 200,
        fuseType: 'classT',
      }),
      makeEdge('e-sw-bus', 'sw1', 'plus', 'busP', 'plus', {
        edgeDomain: 'DC_12V',
        length: 0.3,
        crossSection: 50,
      }),
      makeEdge('e-branch-p', 'busP', 'plus', 'load1', 'plus', {
        edgeDomain: 'DC_12V',
        length: 2,
        crossSection: 2.5,
        fuseSize: 15,
        fuseType: 'ato',
      }),
      makeEdge('e-bat-shunt', 'shunt1', 'minus', 'bat1', 'minus', {
        edgeDomain: 'DC_12V',
        length: 0.2,
        crossSection: 50,
      }),
      makeEdge('e-shunt-bus', 'busM', 'minus', 'shunt1', 'minus', {
        edgeDomain: 'DC_12V',
        length: 0.3,
        crossSection: 50,
      }),
      makeEdge('e-branch-m', 'load1', 'minus', 'busM', 'minus', {
        edgeDomain: 'DC_12V',
        length: 2,
        crossSection: 2.5,
      }),
    ];

    const solver = createDcShortCircuitSolver(nodes, edges);
    const loc = solver.ikAtEdgeLocation('e-branch-p', 0, 2.5)!;
    // Hinweg 0,5 m @ 50 mm² == Rückweg 0,5 m @ 50 mm² (nicht 1,0 m doppelt gezählt)
    expect(loc.upstreamMinusResistanceOhm).toBeCloseTo(loc.upstreamPlusResistanceOhm, 10);
  });

  it('qualifiziert Class-T/MRBF-Hauptsicherungen als Back-up und lehnt unzureichende, spannungsungültige oder umgangene Organe ab', () => {
    const classTPlan = buildLinearFeederPlan({
      feederPlusLength: 0.3,
      feederPlusCs: 50,
      feederMinusLength: 0.3,
      feederMinusCs: 50,
      mainFuseType: 'classT',
      mainFuseSize: 200,
    });
    const solverClassT = createDcShortCircuitSolver(classTPlan.nodes, classTPlan.edges);
    const locBranch = solverClassT.ikAtEdgeLocation('e-branch-p', 0, 2.5)!;
    const backup = solverClassT.findQualifiedUpstreamBackup({
      location: locBranch,
      evalVoltageV: 12.8,
      ikAtDeviceA: locBranch.ikA,
      selfHost: 'edge',
      selfHostId: 'e-branch-p',
    });
    expect(backup).not.toBeNull();
    expect(backup?.fuseType).toBe('classT');
    expect(backup?.breakingCapacityA).toBe(20_000);

    // 150-A-MIDI (2 kA) an 200-Ah-LiFePO4 (8533 A) qualifiziert sich NICHT
    const midiPlan = buildLinearFeederPlan({
      feederPlusLength: 0.3,
      feederPlusCs: 50,
      feederMinusLength: 0.3,
      feederMinusCs: 50,
      mainFuseType: 'midi',
      mainFuseSize: 150,
    });
    const solverMidi = createDcShortCircuitSolver(midiPlan.nodes, midiPlan.edges);
    const locMidiBranch = solverMidi.ikAtEdgeLocation('e-branch-p', 0, 2.5)!;
    expect(
      solverMidi.findQualifiedUpstreamBackup({
        location: locMidiBranch,
        evalVoltageV: 12.8,
        ikAtDeviceA: locMidiBranch.ikA,
        selfHost: 'edge',
        selfHostId: 'e-branch-p',
      })
    ).toBeNull();

    // Ungeschützter Parallelpfad umgeht die Hauptsicherung → kein Back-up-Kredit
    const bypassEdges = [
      ...classTPlan.edges,
      makeEdge('e-bypass', 'bat1', 'plus', 'busP', 'plus', {
        edgeDomain: 'DC_12V',
        length: 0.5,
        crossSection: 50,
      }),
    ];
    const solverBypass = createDcShortCircuitSolver(classTPlan.nodes, bypassEdges);
    const locBypass = solverBypass.ikAtEdgeLocation('e-branch-p', 0, 2.5)!;
    expect(
      solverBypass.findQualifiedUpstreamBackup({
        location: locBypass,
        evalVoltageV: 12.8,
        ikAtDeviceA: locBypass.ikA,
        selfHost: 'edge',
        selfHostId: 'e-branch-p',
      })
    ).toBeNull();

    expect(fuseTypeCatalogRangeLabel('ato')).toBe('1–40 A');
  });

  it('verweigert Back-up-Kredit bei fusedBusbar-Bypass (Slot 1 Class T, Slot 2 ungesichert 50 mm²)', () => {
    const nodes: Node[] = [
      makeNode('bat1', 'battery', {
        label: '200Ah LiFePO4',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 3,
      }),
      makeNode('lynx', 'fusedBusbar', {
        label: 'Lynx',
        rating: 500,
        slot1Rating: 200,
        slot1FuseType: 'classT',
        // Slot 2 bewusst ohne Sicherung (ungeschützter Bypass)
      }),
      makeNode('load1', 'consumer', { label: 'Last', watts: 360 }),
    ];
    const edges: Edge[] = [
      makeEdge('e-feed-1', 'bat1', 'plus', 'lynx', 'slot-1-plus', {
        edgeDomain: 'DC_12V',
        length: 0.5,
        crossSection: 50,
      }),
      makeEdge('e-feed-2', 'bat1', 'plus', 'lynx', 'slot-2-plus', {
        edgeDomain: 'DC_12V',
        length: 0.5,
        crossSection: 50,
      }),
      makeEdge('e-load-p', 'lynx', 'slot-3-plus', 'load1', 'plus', {
        edgeDomain: 'DC_12V',
        length: 2.0,
        crossSection: 6,
        fuseSize: 40,
        fuseType: 'ato',
        fuseOffset: 0,
      }),
      makeEdge('e-ret', 'lynx', 'minus', 'bat1', 'minus', {
        edgeDomain: 'DC_12V',
        length: 0.5,
        crossSection: 50,
      }),
      makeEdge('e-load-m', 'load1', 'minus', 'lynx', 'slot-3-minus', {
        edgeDomain: 'DC_12V',
        length: 2.0,
        crossSection: 6,
      }),
    ];

    const solver = createDcShortCircuitSolver(nodes, edges);
    const loc = solver.ikAtEdgeLocation('e-load-p', 0, 6)!;
    expect(loc.ikA).toBeGreaterThan(2_500);
    const backup = solver.findQualifiedUpstreamBackup({
      location: loc,
      evalVoltageV: 12.8,
      ikAtDeviceA: loc.ikA,
      selfHost: 'edge',
      selfHostId: 'e-load-p',
    });
    expect(backup).toBeNull();
  });

  it('erkennt Back-up-Schutz an einem fusedBusbar, wenn beide parallelen Einspeise-Slots Class T führen', () => {
    const nodes: Node[] = [
      makeNode('bat1', 'battery', {
        label: '200Ah LiFePO4',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 3,
      }),
      makeNode('lynx', 'fusedBusbar', {
        label: 'Lynx',
        rating: 500,
        slot1Rating: 200,
        slot1FuseType: 'classT',
        slot2Rating: 200,
        slot2FuseType: 'classT',
      }),
      makeNode('load1', 'consumer', { label: 'Last', watts: 360 }),
    ];
    const edges: Edge[] = [
      makeEdge('e-feed-1', 'bat1', 'plus', 'lynx', 'slot-1-plus', {
        edgeDomain: 'DC_12V',
        length: 0.5,
        crossSection: 50,
      }),
      makeEdge('e-feed-2', 'bat1', 'plus', 'lynx', 'slot-2-plus', {
        edgeDomain: 'DC_12V',
        length: 0.5,
        crossSection: 50,
      }),
      makeEdge('e-load-p', 'lynx', 'slot-3-plus', 'load1', 'plus', {
        edgeDomain: 'DC_12V',
        length: 2.0,
        crossSection: 6,
        fuseSize: 40,
        fuseType: 'ato',
        fuseOffset: 0,
      }),
    ];

    const solver = createDcShortCircuitSolver(nodes, edges);
    const loc = solver.ikAtEdgeLocation('e-load-p', 0, 6)!;
    const backup = solver.findQualifiedUpstreamBackup({
      location: loc,
      evalVoltageV: 12.8,
      ikAtDeviceA: loc.ikA,
      selfHost: 'edge',
      selfHostId: 'e-load-p',
    });
    expect(backup).not.toBeNull();
    expect(backup?.fuseType).toBe('classT');
    expect(backup?.breakingCapacityA).toBe(20_000);
    expect(backup?.host).toBe('edge');
  });

  it('kombiniert zwei parallele 25,6-V-Batterien mit getrennten 1,5-m-25-mm²-Zuleitungen exakt per Knotenleitwertmatrix', () => {
    const nodes: Node[] = [
      makeNode('bat1', 'battery', {
        label: 'Bat 1',
        role: 'house',
        bankId: 'house-24v',
        bankTopology: 'parallel',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 25.6,
        internalResistance: 6,
      }),
      makeNode('bat2', 'battery', {
        label: 'Bat 2',
        role: 'house',
        bankId: 'house-24v',
        bankTopology: 'parallel',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 25.6,
        internalResistance: 6,
      }),
      makeNode('busP', 'busbar', { label: 'Plus-Schiene', rating: 300 }),
      makeNode('busM', 'busbar', { label: 'Minus-Schiene', rating: 300 }),
      makeNode('load1', 'consumer', { label: 'Last', watts: 600 }),
    ];
    const edges: Edge[] = [
      makeEdge('e-f1-p', 'bat1', 'plus', 'busP', 'plus', {
        edgeDomain: 'DC_12V',
        length: 1.5,
        crossSection: 25,
      }),
      makeEdge('e-f2-p', 'bat2', 'plus', 'busP', 'plus', {
        edgeDomain: 'DC_12V',
        length: 1.5,
        crossSection: 25,
      }),
      makeEdge('e-f1-m', 'busM', 'minus', 'bat1', 'minus', {
        edgeDomain: 'DC_12V',
        length: 1.5,
        crossSection: 25,
      }),
      makeEdge('e-f2-m', 'busM', 'minus', 'bat2', 'minus', {
        edgeDomain: 'DC_12V',
        length: 1.5,
        crossSection: 25,
      }),
      makeEdge('e-branch-p', 'busP', 'plus', 'load1', 'plus', {
        edgeDomain: 'DC_12V',
        length: 2.0,
        crossSection: 10,
        fuseSize: 40,
        fuseType: 'mrbf',
        fuseOffset: 0,
      }),
      makeEdge('e-branch-m', 'load1', 'minus', 'busM', 'minus', {
        edgeDomain: 'DC_12V',
        length: 2.0,
        crossSection: 10,
      }),
    ];

    const solver = createDcShortCircuitSolver(nodes, edges);
    const loc = solver.ikAtEdgeLocation('e-branch-p', 0, 10)!;

    // Exakter analytischer Thevenin-Widerstand:
    // R_branch = 6 mΩ + 2 · 1,5 / (58 · 25) = 8,0689655 mΩ
    // R_parallel = R_branch / 2 = 4,0344828 mΩ; + 0,5 mΩ (busP-Kontakt) = 4,5344828 mΩ
    // I_k = 25,6 V / 0,0045344828 Ω ≈ 5 645,6 A (> 5 000 A MRBF @ 24 V)
    const rLoopSingle = (2 * 1.5) / (58 * 25);
    const expectedR = (0.006 + rLoopSingle) / 2 + UPSTREAM_JUNCTION_CONTACT_RESISTANCE_OHM;
    const expectedIk = 25.6 / expectedR;

    expect(loc.ikA).toBeGreaterThan(5_000);
    expect(Math.abs(loc.ikA - expectedIk) / expectedIk).toBeLessThan(0.005);
    expect(loc.totalResistanceOhm).toBeCloseTo(expectedR, 10);
    expect(
      loc.bankRiOhm +
        loc.upstreamPlusResistanceOhm +
        loc.upstreamMinusResistanceOhm +
        loc.contactAndFuseResistanceOhm
    ).toBeCloseTo(loc.totalResistanceOhm, 10);
  });

  it('trifft den exakten analytischen Thevenin-Kurzschlussstrom (< 0,5 %) bei asymmetrischen Dual-Battery-Zuleitungen und bei zwei Parallelkabeln einer Batterie', () => {
    // 1. Asymmetrische Dual-Battery-Zuleitungen (1,0 m vs. 3,0 m @ 25 mm²)
    const asymNodes: Node[] = [
      makeNode('bat1', 'battery', {
        label: 'Bat 1',
        role: 'house',
        bankId: 'house-asym',
        bankTopology: 'parallel',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 25.6,
        internalResistance: 6,
      }),
      makeNode('bat2', 'battery', {
        label: 'Bat 2',
        role: 'house',
        bankId: 'house-asym',
        bankTopology: 'parallel',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 25.6,
        internalResistance: 6,
      }),
      makeNode('busP', 'busbar', { label: 'Plus', rating: 300 }),
      makeNode('busM', 'busbar', { label: 'Minus', rating: 300 }),
      makeNode('load1', 'consumer', { label: 'Last', watts: 300 }),
    ];
    const asymEdges: Edge[] = [
      makeEdge('e-f1-p', 'bat1', 'plus', 'busP', 'plus', {
        edgeDomain: 'DC_12V',
        length: 1.0,
        crossSection: 25,
      }),
      makeEdge('e-f2-p', 'bat2', 'plus', 'busP', 'plus', {
        edgeDomain: 'DC_12V',
        length: 3.0,
        crossSection: 25,
      }),
      makeEdge('e-f1-m', 'busM', 'minus', 'bat1', 'minus', {
        edgeDomain: 'DC_12V',
        length: 1.0,
        crossSection: 25,
      }),
      makeEdge('e-f2-m', 'busM', 'minus', 'bat2', 'minus', {
        edgeDomain: 'DC_12V',
        length: 3.0,
        crossSection: 25,
      }),
      makeEdge('e-branch-p', 'busP', 'plus', 'load1', 'plus', {
        edgeDomain: 'DC_12V',
        length: 2.0,
        crossSection: 10,
        fuseSize: 40,
        fuseType: 'mrbf',
      }),
      makeEdge('e-branch-m', 'load1', 'minus', 'busM', 'minus', {
        edgeDomain: 'DC_12V',
        length: 2.0,
        crossSection: 10,
      }),
    ];

    const asymLoc = createDcShortCircuitSolver(asymNodes, asymEdges).ikAtEdgeLocation('e-branch-p', 0, 10)!;
    const rBranch1 = 0.006 + (2 * 1.0) / (58 * 25);
    const rBranch2 = 0.006 + (2 * 3.0) / (58 * 25);
    const expectedAsymR = 1 / (1 / rBranch1 + 1 / rBranch2) + UPSTREAM_JUNCTION_CONTACT_RESISTANCE_OHM;
    const expectedAsymIk = 25.6 / expectedAsymR;
    expect(Math.abs(asymLoc.ikA - expectedAsymIk) / expectedAsymIk).toBeLessThan(0.005);

    // 2. Zwei parallele Kabel (1,0 m @ 16 mm² und 2,0 m @ 25 mm²) von einer Batterie zur Sammelschiene
    const parNodes: Node[] = [
      makeNode('bat1', 'battery', {
        label: 'Bat 1',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 3,
      }),
      makeNode('busP', 'busbar', { label: 'Plus', rating: 300 }),
      makeNode('load1', 'consumer', { label: 'Last', watts: 120 }),
    ];
    const parEdges: Edge[] = [
      makeEdge('e-p1', 'bat1', 'plus', 'busP', 'plus', {
        edgeDomain: 'DC_12V',
        length: 1.0,
        crossSection: 16,
      }),
      makeEdge('e-p2', 'bat1', 'plus', 'busP', 'plus', {
        edgeDomain: 'DC_12V',
        length: 2.0,
        crossSection: 25,
      }),
      makeEdge('e-branch', 'busP', 'plus', 'load1', 'plus', {
        edgeDomain: 'DC_12V',
        length: 2.0,
        crossSection: 6,
        fuseSize: 20,
        fuseType: 'ato',
      }),
    ];

    const parLoc = createDcShortCircuitSolver(parNodes, parEdges).ikAtEdgeLocation('e-branch', 0, 6)!;
    const rCable1Loop = (2 * 1.0) / (58 * 16);
    const rCable2Loop = (2 * 2.0) / (58 * 25);
    const expectedParR =
      0.003 + 1 / (1 / rCable1Loop + 1 / rCable2Loop) + UPSTREAM_JUNCTION_CONTACT_RESISTANCE_OHM;
    const expectedParIk = 12.8 / expectedParR;
    expect(Math.abs(parLoc.ikA - expectedParIk) / expectedParIk).toBeLessThan(0.005);
  });

  it('kontrahiert 0-Ω-Kanten bei fehlenden Maßen auf einem Parallelpfad (Regel M) ohne singuläre Matrix', () => {
    const nodes: Node[] = [
      makeNode('bat1', 'battery', {
        label: 'Bat 1',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 3,
      }),
      makeNode('busP', 'busbar', { label: 'Plus', rating: 300 }),
      makeNode('load1', 'consumer', { label: 'Last', watts: 120 }),
    ];
    const edges: Edge[] = [
      makeEdge('e-known', 'bat1', 'plus', 'busP', 'plus', {
        edgeDomain: 'DC_12V',
        length: 1.0,
        crossSection: 16,
      }),
      makeEdge('e-missing', 'bat1', 'plus', 'busP', 'plus', {
        edgeDomain: 'DC_12V',
        crossSection: 16,
      }),
      makeEdge('e-branch', 'busP', 'plus', 'load1', 'plus', {
        edgeDomain: 'DC_12V',
        length: 2.0,
        crossSection: 6,
      }),
    ];

    const loc = createDcShortCircuitSolver(nodes, edges).ikAtEdgeLocation('e-branch', 0, 6)!;
    expect(loc.hasMissingUpstreamDimensions).toBe(true);
    expect(loc.upstreamPlusResistanceOhm).toBe(0);
    expect(loc.upstreamMinusResistanceOhm).toBe(0);
    expect(loc.totalResistanceOhm).toBeCloseTo(0.003 + UPSTREAM_JUNCTION_CONTACT_RESISTANCE_OHM, 10);
  });

  it('verlangt bei zwei parallelen Batterie-Zuleitungen einen vollständigen Schnitt über beide Batterien für Back-up-Schutz', () => {
    const buildDualBatteryBackupPlan = (fuseSecondFeeder: boolean) => {
      const nodes: Node[] = [
        makeNode('bat1', 'battery', {
          label: 'Bat 1',
          role: 'house',
          bankId: 'house-dual',
          bankTopology: 'parallel',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          internalResistance: 3,
        }),
        makeNode('bat2', 'battery', {
          label: 'Bat 2',
          role: 'house',
          bankId: 'house-dual',
          bankTopology: 'parallel',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          internalResistance: 3,
        }),
        makeNode('busP', 'busbar', { label: 'Plus', rating: 300 }),
        makeNode('load1', 'consumer', { label: 'Last', watts: 120 }),
      ];
      const edges: Edge[] = [
        makeEdge('e-f1', 'bat1', 'plus', 'busP', 'plus', {
          edgeDomain: 'DC_12V',
          length: 1.0,
          crossSection: 35,
          fuseSize: 200,
          fuseType: 'classT',
        }),
        makeEdge('e-f2', 'bat2', 'plus', 'busP', 'plus', {
          edgeDomain: 'DC_12V',
          length: 1.0,
          crossSection: 35,
          ...(fuseSecondFeeder ? { fuseSize: 200, fuseType: 'classT' } : {}),
        }),
        makeEdge('e-branch', 'busP', 'plus', 'load1', 'plus', {
          edgeDomain: 'DC_12V',
          length: 2.0,
          crossSection: 6,
          fuseSize: 40,
          fuseType: 'ato',
        }),
      ];
      return { nodes, edges };
    };

    // Beide Feeder mit Class T → vollständiger Schnitt → Back-up anerkannt
    const bothFused = buildDualBatteryBackupPlan(true);
    const solverBoth = createDcShortCircuitSolver(bothFused.nodes, bothFused.edges);
    const locBoth = solverBoth.ikAtEdgeLocation('e-branch', 0, 6)!;
    const backupBoth = solverBoth.findQualifiedUpstreamBackup({
      location: locBoth,
      evalVoltageV: 12.8,
      ikAtDeviceA: locBoth.ikA,
      selfHost: 'edge',
      selfHostId: 'e-branch',
    });
    expect(backupBoth).not.toBeNull();
    expect(backupBoth?.fuseType).toBe('classT');

    // Nur ein Feeder gesichert → zweiter Feeder umgeht Schutzorgan → kein Back-up
    const oneFused = buildDualBatteryBackupPlan(false);
    const solverOne = createDcShortCircuitSolver(oneFused.nodes, oneFused.edges);
    const locOne = solverOne.ikAtEdgeLocation('e-branch', 0, 6)!;
    expect(
      solverOne.findQualifiedUpstreamBackup({
        location: locOne,
        evalVoltageV: 12.8,
        ikAtDeviceA: locOne.ikA,
        selfHost: 'edge',
        selfHostId: 'e-branch',
      })
    ).toBeNull();
  });

  it('erhält series-, series-parallel- und unassigned-Bankregeln aus lib/shortCircuit.ts ohne stillen Fallback', () => {
    const buildBank = (topology: string | undefined) => {
      const extra =
        topology === 'series-parallel'
          ? { bankId: 'b', bankTopology: 'series-parallel', bankSeries: 2, bankParallel: 2 }
          : topology
            ? { bankId: 'b', bankTopology: topology }
            : {};
      const count = topology === 'series-parallel' ? 4 : 2;
      const nodes: Node[] = [];
      for (let i = 1; i <= count; i += 1) {
        nodes.push(
          makeNode(`bat${i}`, 'battery', {
            label: `Bat ${i}`,
            role: 'house',
            capacity: 100,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            internalResistance: 3,
            ...extra,
          })
        );
      }
      nodes.push(makeNode('busP', 'busbar', { label: 'Plus', rating: 300 }));
      nodes.push(makeNode('load1', 'consumer', { label: 'Last', watts: 120 }));
      const edges: Edge[] = [
        makeEdge('e-main', 'bat1', 'plus', 'busP', 'plus', {
          edgeDomain: 'DC_12V',
          length: 1.0,
          crossSection: 35,
        }),
        makeEdge('e-branch', 'busP', 'plus', 'load1', 'plus', {
          edgeDomain: 'DC_12V',
          length: 2.0,
          crossSection: 6,
        }),
      ];
      return { nodes, edges };
    };

    const seriesPlan = buildBank('series');
    const seriesLoc = createDcShortCircuitSolver(seriesPlan.nodes, seriesPlan.edges).ikAtEdgeLocation(
      'e-branch',
      0,
      6
    )!;
    expect(seriesLoc.bankVoltageV).toBeCloseTo(25.6, 5);
    expect(seriesLoc.bankRiOhm).toBeCloseTo(0.006, 8);

    const spPlan = buildBank('series-parallel');
    const spLoc = createDcShortCircuitSolver(spPlan.nodes, spPlan.edges).ikAtEdgeLocation('e-branch', 0, 6)!;
    expect(spLoc.bankVoltageV).toBeCloseTo(25.6, 5);
    expect(spLoc.bankRiOhm).toBeCloseTo(0.003, 8);

    const unassignedPlan = buildBank(undefined);
    expect(
      createDcShortCircuitSolver(unassignedPlan.nodes, unassignedPlan.edges).ikAtEdgeLocation(
        'e-branch',
        0,
        6
      )
    ).toBeNull();
  });

  it('kombiniert parallele Plus-Kabel mit einem gemeinsamen oder zwei parallelen Minus-Rückleitern exakt', () => {
    const buildSharedReturnPlan = (twoMinusCables: boolean) => {
      const nodes: Node[] = [
        makeNode('bat1', 'battery', {
          label: 'Bat 1',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          internalResistance: 3,
        }),
        makeNode('busP', 'busbar', { label: 'Plus', rating: 300 }),
        makeNode('busM', 'busbar', { label: 'Minus', rating: 300 }),
        makeNode('load1', 'consumer', { label: 'Last', watts: 120 }),
      ];
      const edges: Edge[] = [
        makeEdge('e-p1', 'bat1', 'plus', 'busP', 'plus', {
          edgeDomain: 'DC_12V',
          length: 1.0,
          crossSection: 25,
        }),
        makeEdge('e-p2', 'bat1', 'plus', 'busP', 'plus', {
          edgeDomain: 'DC_12V',
          length: 1.0,
          crossSection: 25,
        }),
        makeEdge('e-m1', 'busM', 'minus', 'bat1', 'minus', {
          edgeDomain: 'DC_12V',
          length: 1.0,
          crossSection: 25,
        }),
        ...(twoMinusCables
          ? [
              makeEdge('e-m2', 'busM', 'minus', 'bat1', 'minus', {
                edgeDomain: 'DC_12V',
                length: 1.0,
                crossSection: 25,
              }),
            ]
          : []),
        makeEdge('e-branch-p', 'busP', 'plus', 'load1', 'plus', {
          edgeDomain: 'DC_12V',
          length: 2.0,
          crossSection: 6,
        }),
        makeEdge('e-branch-m', 'load1', 'minus', 'busM', 'minus', {
          edgeDomain: 'DC_12V',
          length: 2.0,
          crossSection: 6,
        }),
      ];
      return { nodes, edges };
    };

    const rSingle = 1.0 / (58 * 25);
    const oneMinus = buildSharedReturnPlan(false);
    const locOne = createDcShortCircuitSolver(oneMinus.nodes, oneMinus.edges).ikAtEdgeLocation(
      'e-branch-p',
      0,
      6
    )!;
    expect(locOne.upstreamPlusResistanceOhm).toBeCloseTo(rSingle / 2, 10);
    expect(locOne.upstreamMinusResistanceOhm).toBeCloseTo(rSingle, 10);

    const twoMinus = buildSharedReturnPlan(true);
    const locTwo = createDcShortCircuitSolver(twoMinus.nodes, twoMinus.edges).ikAtEdgeLocation(
      'e-branch-p',
      0,
      6
    )!;
    expect(locTwo.upstreamPlusResistanceOhm).toBeCloseTo(rSingle / 2, 10);
    expect(locTwo.upstreamMinusResistanceOhm).toBeCloseTo(rSingle / 2, 10);
  });

  it('berücksichtigt vorgelagerte Sicherungsknoten, ignoriert tote Stichleitungen und liefert Fallbacks für unbekannte Kanten/Knoten', () => {
    const nodes: Node[] = [
      makeNode('bat1', 'battery', {
        label: 'Bat 1',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 3,
      }),
      makeNode('fuse1', 'fuse', {
        label: 'Hauptsicherung',
        rating: 200,
        fuseType: 'classT',
      }),
      makeNode('busP', 'busbar', { label: 'Plus', rating: 300 }),
      makeNode('deadBus', 'busbar', { label: 'Toter Stich', rating: 100 }),
      makeNode('isolated', 'busbar', { label: 'Getrennt', rating: 100 }),
      makeNode('load1', 'consumer', { label: 'Last', watts: 120 }),
    ];
    const edges: Edge[] = [
      makeEdge('e-bat-fuse', 'bat1', 'plus', 'fuse1', 'plus', {
        edgeDomain: 'DC_12V',
        length: 0.2,
        crossSection: 50,
      }),
      makeEdge('e-fuse-bus', 'fuse1', 'plus', 'busP', 'plus', {
        edgeDomain: 'DC_12V',
        length: 0.3,
        crossSection: 50,
      }),
      makeEdge('e-dead', 'busP', 'plus', 'deadBus', 'plus', {
        edgeDomain: 'DC_12V',
        length: 1.0,
        crossSection: 16,
        fuseSize: 200,
        fuseType: 'classT',
      }),
      makeEdge('e-branch', 'busP', 'plus', 'load1', 'plus', {
        edgeDomain: 'DC_12V',
        length: 2.0,
        crossSection: 6,
        fuseSize: 20,
        fuseType: 'ato',
      }),
    ];

    const solver = createDcShortCircuitSolver(nodes, edges);
    const locBranch = solver.ikAtEdgeLocation('e-branch', 0, 6)!;
    expect(locBranch.contactAndFuseResistanceOhm).toBeCloseTo(
      2 * UPSTREAM_JUNCTION_CONTACT_RESISTANCE_OHM + UPSTREAM_FUSE_RESISTANCE_OHM,
      10
    );

    const backup = solver.findQualifiedUpstreamBackup({
      location: locBranch,
      evalVoltageV: 12.8,
      ikAtDeviceA: locBranch.ikA,
      selfHost: 'edge',
      selfHostId: 'e-branch',
    });
    expect(backup?.host).toBe('node');
    expect(backup?.hostId).toBe('fuse1');

    const locFuse = solver.ikAtNodeLocation('fuse1')!;
    expect(
      solver.findQualifiedUpstreamBackup({
        location: locFuse,
        evalVoltageV: 12.8,
        ikAtDeviceA: locFuse.ikA,
        selfHost: 'node',
        selfHostId: 'fuse1',
      })
    ).toBeNull();

    const locIsolated = solver.ikAtNodeLocation('isolated')!;
    expect(locIsolated.supplyNodeId).toBeNull();
    const locUnknown = solver.ikAtEdgeLocation('does-not-exist', 0.1, 6)!;
    expect(locUnknown.supplyNodeId).toBeNull();
    expect(solver.topologicalRankOfEdge('does-not-exist').hopCount).toBe(Number.POSITIVE_INFINITY);
  });
});
