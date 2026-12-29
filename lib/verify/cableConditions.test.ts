/**
 * P0-3: Der Prüfbericht muss DIESELBEN Verlegebedingungen ansetzen wie
 * AutoWire — sonst wäre ein für 60 °C dicker dimensioniertes Kabel im
 * Bericht weiterhin mit dem 0,7-Referenzwert „grün".
 */
import { describe, expect, it } from 'vitest';
import {
  bundledCircuitsFor,
  cableConditionsFor,
  createPassContext,
  verificationOptions,
  type PassContext,
} from './context';
import { buildConductionGraph } from './graph';
import { checkI2VsIz, checkIbInIz } from './ampacity';
import { fixtureEdge, fixtureNode, healthyDcPlan, withEdge, type FixturePlan } from './planFixtures';

const contextOf = (plan: FixturePlan): PassContext => ({
  nodes: plan.nodes,
  edges: plan.edges,
  graph: buildConductionGraph(plan.nodes, plan.edges),
  options: verificationOptions(),
});

const planWith = (condition?: Record<string, unknown>): FixturePlan => {
  let plan: FixturePlan = {
    nodes: healthyDcPlan().nodes.map((node) =>
      node.id === 'load1'
        ? fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 360, hours: 4 })
        : node
    ),
    edges: [...healthyDcPlan().edges],
  };
  plan = withEdge(plan, 'e-fuse-load', { crossSection: 10, fuseSize: 50, ...condition });
  return withEdge(plan, 'e-bat-fuse', { crossSection: 35, fuseSize: 50 });
};

describe('AMP-001 mit kantenspezifischen Verlegebedingungen', () => {
  it('Referenz: I_z(10 mm²) = 36,4 A; f₁ = 1', () => {
    const check = checkIbInIz(contextOf(planWith()));
    const event = check.events.find((entry) => entry.entity.id === 'e-fuse-load');
    expect(event?.details?.izBreakdown?.correctedIz).toBeCloseTo(36.4, 6);
    expect(event?.details?.izBreakdown?.ambientFactor).toBe(1);
  });

  it('Motorraum: I_z(10 mm²) = 26 A; I_b > I_z wird gemeldet', () => {
    const check = checkIbInIz(contextOf(planWith({ installationCondition: 'engine-bay' })));
    const overloaded = check.events.find(
      (entry) => entry.entity.id === 'e-fuse-load' && (entry.calculatedValue ?? 0) === 30
    );
    expect(overloaded?.allowedLimit).toBeCloseTo(26, 6);
    expect(overloaded?.details?.izBreakdown?.ambientFactor).toBeCloseTo(0.5, 6);
    expect(overloaded?.details?.izBreakdown?.explanation).toContain('f₁ 0.50');
  });

  it('Datenblatt-I_z übersteuert die Tabellenrechnung im Bericht', () => {
    const check = checkIbInIz(
      contextOf(planWith({ installationCondition: 'datasheet', manufacturerIzA: 25 }))
    );
    const event = check.events.find((entry) => entry.entity.id === 'e-fuse-load');
    expect(event?.details?.izBreakdown?.correctedIz).toBe(25);
    expect(event?.details?.izBreakdown?.explanation).toContain('Herstellerangabe');
  });

  it('explizit gewähltes Referenzmodell überschreibt eine strengere Laufannahme', () => {
    // Ohne diesen Fall würde der Bericht bei einem 60-°C-Lauf weiterhin mit
    // 60 °C rechnen, obwohl im Inspektor ausdrücklich „Referenz" gewählt ist.
    const plan = planWith({ installationCondition: 'reference' });
    const context: PassContext = {
      ...contextOf(plan),
      options: verificationOptions({
        ampacity: { ambientC: 60, insulation: 'PVC', bundledCircuits: 1 },
      }),
    };
    const event = checkIbInIz(context).events.find(
      (entry) => entry.entity.id === 'e-fuse-load' && (entry.calculatedValue ?? 0) === 50
    );
    expect(event?.allowedLimit).toBeCloseTo(36.4, 6);
  });

  it('ungültige Bedingungen ⇒ UNVERIFIABLE statt stillem 30-°C-Rückfall', () => {
    const plan = planWith({ installationCondition: 'custom', ambientC: 95 });
    const context = contextOf(plan);
    expect(cableConditionsFor(context, 'e-fuse-load').kind).toBe('invalid');
    const check = checkIbInIz(context);
    const event = check.events.find((entry) => entry.entity.id === 'e-fuse-load');
    expect(event?.kind).toBe('UNVERIFIABLE');
    expect(event?.message).toContain('Verlegebedingungen sind ungültig');
  });

  it('AMP-002 nennt bei ungültiger Bedingung den richtigen Grund (nicht „Querschnitt fehlt")', () => {
    const context = contextOf(planWith({ installationCondition: 'custom', ambientC: 95 }));
    const event = checkI2VsIz(context).events.find(
      (entry) => entry.kind === 'UNVERIFIABLE' && entry.message.includes('Verlegebedingungen sind ungültig')
    );
    expect(event).toBeDefined();
    expect(event?.message).not.toMatch(/Querschnitt fehlt/);
  });

  it('ein Herstellerwert wird im Bericht auch als Herstellerangabe ausgewiesen', () => {
    const check = checkIbInIz(
      contextOf(planWith({ installationCondition: 'datasheet', manufacturerIzA: 25 }))
    );
    const event = check.events.find((entry) => entry.entity.id === 'e-fuse-load');
    expect(event?.details?.izBreakdown?.explanation).toContain('Herstellerangabe');
  });

  it('merged Leerrohr-Häufung konservativ mit per-edge cableConditionsFor, bundlingByEdge und globalen Optionen', () => {
    const base = planWith({ installationCondition: 'engine-bay' });
    const nodes = [
      ...base.nodes,
      fixtureNode('load2', 'consumer', { label: 'Last 2', watts: 60, hours: 1 }),
      fixtureNode('load3', 'consumer', { label: 'Last 3', watts: 60, hours: 1 }),
      fixtureNode('load4', 'consumer', { label: 'Last 4', watts: 60, hours: 1 }),
      fixtureNode('conduit-hot', 'conduit', {
        label: 'Motorraum-Rohr',
        conduitType: 'EN 32',
        assignedEdges: ['e-fuse-load', 'e-fuse-load2', 'e-fuse-load3', 'e-fuse-load4'],
      }),
    ];
    const edges = [
      ...base.edges,
      fixtureEdge('e-fuse-load2', 'fuse1', 'plus', 'load2', 'plus', {
        crossSection: 2.5,
        length: 2,
        fuseSize: 10,
      }),
      fixtureEdge('e-fuse-load3', 'fuse1', 'plus', 'load3', 'plus', {
        crossSection: 2.5,
        length: 2,
        fuseSize: 10,
      }),
      fixtureEdge('e-fuse-load4', 'fuse1', 'plus', 'load4', 'plus', {
        crossSection: 2.5,
        length: 2,
        fuseSize: 10,
      }),
    ];
    const graph = buildConductionGraph(nodes, edges);

    // Preset engine-bay (60 °C, n = 1) + 4-Kreis-Leerrohr => 60 °C mit n = 4 (f1 = 0,5, f2 = 0,65)
    const ctxDefault = createPassContext(nodes, edges, graph, verificationOptions());
    const resolved = cableConditionsFor(ctxDefault, 'e-fuse-load');
    expect(resolved.kind).toBe('resolved');
    if (resolved.kind === 'resolved') {
      expect(resolved.conditions.ambientC).toBe(60);
      expect(resolved.conditions.bundledCircuits).toBe(4);
    }
    const check = checkIbInIz(ctxDefault);
    const overloaded = check.events.find(
      (entry) => entry.entity.id === 'e-fuse-load' && (entry.calculatedValue ?? 0) === 30
    );
    // 10 mm² Basis = 52 A; f1 = 0,5; f2 = 0,65 => 52 * 0,325 = 16,9 A
    expect(overloaded?.allowedLimit).toBeCloseTo(16.9, 2);
    expect(overloaded?.details?.izBreakdown?.groupingFactor).toBeCloseTo(0.65, 6);

    // Höhere Aufrufer-Vorgabe (bundlingByEdge = 6) schlägt Leerrohr (n = 4) konservativ.
    const ctxHigherCaller = createPassContext(
      nodes,
      edges,
      graph,
      verificationOptions({ bundlingByEdge: { 'e-fuse-load': 6, 'e-fuse-load2': 2 } })
    );
    expect(bundledCircuitsFor(ctxHigherCaller, 'e-fuse-load')).toBe(6);
    expect(bundledCircuitsFor(ctxHigherCaller, 'e-fuse-load2')).toBe(4);
    const resolvedHigher = cableConditionsFor(ctxHigherCaller, 'e-fuse-load');
    expect(resolvedHigher.kind).toBe('resolved');
    if (resolvedHigher.kind === 'resolved') {
      expect(resolvedHigher.conditions.bundledCircuits).toBe(6);
    }
  });

  it('wendet Leerrohr-Häufung auch bei explizitem Referenzmodell an, nicht aber bei Datenblatt-I_z', () => {
    const baseRef = planWith({ installationCondition: 'reference' });
    const nodes = [
      ...baseRef.nodes,
      fixtureNode('load2', 'consumer', { label: 'Last 2', watts: 60, hours: 1 }),
      fixtureNode('load3', 'consumer', { label: 'Last 3', watts: 60, hours: 1 }),
      fixtureNode('load4', 'consumer', { label: 'Last 4', watts: 60, hours: 1 }),
      fixtureNode('conduit-ref', 'conduit', {
        label: 'Rohr',
        conduitType: 'EN 32',
        assignedEdges: ['e-fuse-load', 'e-fuse-load2', 'e-fuse-load3', 'e-fuse-load4'],
      }),
    ];
    const extraEdges = [2, 3, 4].map((i) =>
      fixtureEdge(`e-fuse-load${i}`, 'fuse1', 'plus', `load${i}`, 'plus', {
        crossSection: 2.5,
        length: 2,
        fuseSize: 10,
      })
    );
    const edgesRef = [...baseRef.edges, ...extraEdges];
    const ctxRef = createPassContext(
      nodes,
      edgesRef,
      buildConductionGraph(nodes, edgesRef),
      verificationOptions()
    );
    const resolvedRef = cableConditionsFor(ctxRef, 'e-fuse-load');
    expect(resolvedRef.kind).toBe('resolved');
    if (resolvedRef.kind === 'resolved') {
      expect(resolvedRef.conditions.bundledCircuits).toBe(4);
      expect(resolvedRef.conditions.kind).toBe('custom');
    }
    const checkRef = checkIbInIz(ctxRef);
    const inEvent = checkRef.events.find(
      (entry) => entry.entity.id === 'e-fuse-load' && entry.equation.includes('I_n > I_z')
    );
    // 10 mm² Basis = 52 A; f2(4) = 0,65 => 33,8 A (statt 36,4 A ohne Häufung)
    expect(inEvent?.allowedLimit).toBeCloseTo(33.8, 2);

    const baseDs = planWith({ installationCondition: 'datasheet', manufacturerIzA: 42 });
    const edgesDs = [...baseDs.edges, ...extraEdges];
    const ctxDs = createPassContext(
      nodes,
      edgesDs,
      buildConductionGraph(nodes, edgesDs),
      verificationOptions()
    );
    const resolvedDs = cableConditionsFor(ctxDs, 'e-fuse-load');
    expect(resolvedDs.kind).toBe('resolved');
    if (resolvedDs.kind === 'resolved') {
      expect(resolvedDs.conditions.manufacturerIzA).toBe(42);
    }
  });
});
