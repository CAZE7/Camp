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
});
