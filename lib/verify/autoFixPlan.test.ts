import { describe, expect, it } from 'vitest';
import { MAX_AUTO_FIX_PASSES, computeAutoFixPlan, simulateAutoFixSelection } from './autoFixPlan';
import { fixtureEdge, fixtureNode, healthyDcPlan, houseBattery } from './planFixtures';
import type { PlanEdge } from './graph';
import type { Node } from '../domain/graph';

const PRACTICE_OPTIONS = { profile: 'PRACTICE' as const, context: 'VEHICLE' as const };

function coupledViolationPlan(): { nodes: Node[]; edges: PlanEdge[] } {
  // Batterie (12 V, 200 Ah) → Verteiler (Hauptleitung, 16 mm², 80 A Sicherung, fuseOffset 0.45 m)
  //   → Verbraucher 1 (600 W = 50 A, 4 mm² — AMP-001 I_b > I_z & I_b > I_n & VDR-002 Pfad)
  //   → Wechselrichter (1200 W = 100 A, 16 mm², 63 A Sicherung — AMP-001 I_b > I_z & I_b > I_n)
  const nodes: Node[] = [
    houseBattery('bat1', 200, 15),
    fixtureNode('bus1', 'busbar', { label: 'Verteiler', role: 'plus', rating: 250 }),
    fixtureNode('load1', 'consumer', { label: 'Standheizung', watts: 240, hours: 2 }),
    fixtureNode('load2', 'consumer', { label: 'Kühlbox', watts: 120, hours: 4 }),
    fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
    fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
  ];

  const edges: PlanEdge[] = [
    // Hauptleitung: 30 A Last, 6 mm² (I_z = 26,6 A < 30 A), Sicherung 40 A (I_n > I_z), Offset 0,45 m (> 0,2 m)
    fixtureEdge('e-bat-bus', 'bat1', 'plus', 'bus1', 'plus', {
      crossSection: 6,
      length: 3,
      fuseSize: 40,
      fuseType: 'ato',
      fuseOffset: 0.45,
      i2A: 54,
    }),
    // Abgang Standheizung: 20 A, 1.5 mm² (I_z = 11,55 A < 20 A), Sicherung 15 A (I_b > I_n), 4 m (VDR-001/VDR-002)
    fixtureEdge('e-bus-load1', 'bus1', 'plus', 'load1', 'plus', {
      crossSection: 1.5,
      length: 4,
      fuseSize: 15,
      fuseType: 'ato',
    }),
    // Abgang Kühlbox: 10 A, 2.5 mm², 3 m, Sicherung 15 A
    fixtureEdge('e-bus-load2', 'bus1', 'plus', 'load2', 'plus', {
      crossSection: 2.5,
      length: 3,
      fuseSize: 15,
      fuseType: 'ato',
    }),
    // Minus-Rückleitungen
    fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 16, length: 0.5 }),
    fixtureEdge('e-shunt-load1', 'shunt1', 'minus', 'load1', 'minus', { crossSection: 10, length: 3 }),
    fixtureEdge('e-shunt-load2', 'shunt1', 'minus', 'load2', 'minus', { crossSection: 4, length: 3 }),
    fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
  ];

  return { nodes, edges };
}

describe('lib/verify/autoFixPlan', () => {
  it('löst gekoppelte AMP-001-, AMP-003-, VDR-001- und VDR-002-Verstöße innerhalb von ≤ 3 Durchläufen', () => {
    const { nodes, edges } = coupledViolationPlan();
    const originalSnapshot = JSON.stringify(edges);

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);

    // Eingabekanten bleiben strikt unverändert (Immutabilität)
    expect(JSON.stringify(edges)).toBe(originalSnapshot);

    expect(plan.passesExecuted).toBeGreaterThan(0);
    expect(plan.passesExecuted).toBeLessThanOrEqual(MAX_AUTO_FIX_PASSES);
    expect(plan.initialSummary.criticalCount).toBeGreaterThan(0);
    expect(plan.simulatedSummary.criticalCount).toBe(0);
    expect(plan.simulatedSummary.violationCount).toBeLessThan(plan.initialSummary.violationCount);

    const mainDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-bat-bus');
    expect(mainDiff).toBeDefined();
    expect(mainDiff?.proposed.crossSection).toBeGreaterThan(6);
    expect(mainDiff?.proposed.fuseOffset).toBe(0);

    const heaterDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-bus-load1');
    expect(heaterDiff).toBeDefined();
    expect(heaterDiff?.proposed.crossSection).toBeGreaterThan(1.5);
    expect(heaterDiff?.proposed.fuseSize).toBeGreaterThanOrEqual(20);
  });

  it('ist vollständig deterministisch unabhängig von der Eingabe-Kantenreihenfolge (Regel K)', () => {
    const { nodes, edges } = coupledViolationPlan();
    const reversedEdges = [...edges].reverse();

    const planA = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const planB = computeAutoFixPlan(nodes, reversedEdges, PRACTICE_OPTIONS);

    expect(planA.passesExecuted).toBe(planB.passesExecuted);
    expect(planA.converged).toBe(planB.converged);
    expect(planA.edgeDiffs).toEqual(planB.edgeDiffs);
    expect(planA.simulatedSummary).toEqual(planB.simulatedSummary);
    expect(planA.remainingManualItems).toEqual(planB.remainingManualItems);
  });

  it('liefert leere Diffs für einen bereits gesunden Plan', () => {
    const { nodes, edges } = healthyDcPlan();
    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);

    expect(plan.passesExecuted).toBe(0);
    expect(plan.converged).toBe(true);
    expect(plan.edgeDiffs).toEqual([]);
    expect(plan.simulatedSummary.certificateHash).toBe(plan.initialSummary.certificateHash);
  });

  it('überschreitet niemals 70 mm² und fügt keine fehlenden Schutzorgane hinzu (Regel M)', () => {
    // 2500 W @ 12 V = ~208 A (> 70 mm² I_z = 120,4 A) und keine Sicherung vorhanden
    const nodes: Node[] = [
      houseBattery('bat1', 200, 10),
      fixtureNode('load1', 'consumer', { label: 'Großlast', watts: 2500, hours: 1 }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-heavy', 'bat1', 'plus', 'load1', 'plus', {
        crossSection: 70,
        length: 2,
      }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);

    // 70 mm² ist Tabellen-Obergrenze, Sicherung fehlt (darf nicht neu eingefügt werden)
    expect(plan.edgeDiffs).toEqual([]);
    expect(plan.remainingManualItems.length).toBeGreaterThan(0);
  });

  it('simulateAutoFixSelection berechnet das simulierte Verdikt bei Teilauswahl korrekt neu', () => {
    const { nodes, edges } = coupledViolationPlan();
    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);

    expect(plan.edgeDiffs.length).toBeGreaterThanOrEqual(2);

    // Nur eine Kante auswählen → das andere Problem bleibt offen
    const firstOnly = new Set<string>([plan.edgeDiffs[0]!.edgeId]);
    const partial = simulateAutoFixSelection(nodes, edges, plan.edgeDiffs, firstOnly, PRACTICE_OPTIONS);

    expect(partial.simulatedSummary.violationCount).toBeGreaterThan(plan.simulatedSummary.violationCount);

    // Gar keine Kante auswählen → entspricht dem Ausgangszustand
    const none = simulateAutoFixSelection(nodes, edges, plan.edgeDiffs, new Set(), PRACTICE_OPTIONS);
    expect(none.simulatedSummary.certificateHash).toBe(plan.initialSummary.certificateHash);
  });

  it('bleibt bei 100 Knoten / 300 Kanten deterministisch und im Zeitbudget (M11-9)', () => {
    const nodes: Node[] = [houseBattery('bat1', 400, 5)];
    const edges: PlanEdge[] = [];

    for (let i = 1; i < 100; i += 1) {
      nodes.push(
        fixtureNode(`load-${String(i).padStart(3, '0')}`, 'consumer', {
          label: `Verbraucher ${i}`,
          watts: 12,
          hours: 1,
        })
      );
    }

    for (let i = 0; i < 300; i += 1) {
      const targetIdx = (i % 99) + 1;
      const targetId = `load-${String(targetIdx).padStart(3, '0')}`;
      edges.push(
        fixtureEdge(`e-${String(i).padStart(3, '0')}`, 'bat1', 'plus', targetId, 'plus', {
          crossSection: i < 3 ? 1.5 : 4,
          length: i < 3 ? 8 : 1,
          fuseSize: 10,
          fuseType: 'ato',
          fuseOffset: i === 0 ? 0.5 : 0.1,
        })
      );
    }

    const start = performance.now();
    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const elapsedMs = performance.now() - start;

    expect(plan.passesExecuted).toBeLessThanOrEqual(MAX_AUTO_FIX_PASSES);
    expect(plan.edgeDiffs.length).toBeGreaterThan(0);
    // Großzügiges CI-Budget, prüft dass keine exponentielle Explosion entsteht
    expect(elapsedMs).toBeLessThan(5000);
  });

  it('reduziert eine zu große Kantensicherung bei AMP-001 (I_n > I_z), wenn I_b ≤ I_z erfüllt ist', () => {
    const nodes: Node[] = [
      houseBattery('bat1', 200, 15),
      fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 100, hours: 4 }),
      fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    // 100 W @ 12 V ≈ 8,3 A, 2,5 mm² trägt I_z = 16,1 A, aber Sicherung ist 40 A (I_n > I_z)
    const edges: PlanEdge[] = [
      fixtureEdge('e-bat-load', 'bat1', 'plus', 'load1', 'plus', {
        crossSection: 2.5,
        length: 1,
        fuseSize: 40,
        fuseType: 'ato',
        fuseOffset: 0.1,
        i2A: 54,
      }),
      fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 16, length: 0.5 }),
      fixtureEdge('e-shunt-load', 'shunt1', 'minus', 'load1', 'minus', { crossSection: 4, length: 1 }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const diff = plan.edgeDiffs.find((entry) => entry.edgeId === 'e-bat-load');
    expect(diff).toBeDefined();
    expect(diff?.proposed.fuseSize).toBeLessThanOrEqual(16);
    expect(diff?.proposed.fuseSize).toBeGreaterThanOrEqual(10);
    expect(plan.simulatedSummary.criticalCount).toBe(0);
  });

  it('erhöht den Querschnitt bei AMP-001 (I_n > I_z) durch einen vorgelagerten Sicherungskasten', () => {
    const nodes: Node[] = [
      houseBattery('bat1', 200, 15),
      fixtureNode('fuse1', 'fuse', { label: 'Sicherungskasten', rating: 25, fuseType: 'ato' }),
      fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 100, hours: 4 }),
      fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    // Vorgelagerter Sicherungskasten 25 A schützt Leitung ohne eigene fuseSize mit 1,5 mm² (I_z = 11,55 A < 25 A)
    const edges: PlanEdge[] = [
      fixtureEdge('e-bat-fuse', 'bat1', 'plus', 'fuse1', 'plus', {
        crossSection: 16,
        length: 0.5,
        fuseSize: 40,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-fuse-load', 'fuse1', 'plus', 'load1', 'plus', {
        crossSection: 1.5,
        length: 1,
      }),
      fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 16, length: 0.5 }),
      fixtureEdge('e-shunt-load', 'shunt1', 'minus', 'load1', 'minus', { crossSection: 6, length: 1 }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const diff = plan.edgeDiffs.find((entry) => entry.edgeId === 'e-fuse-load');
    expect(diff).toBeDefined();
    expect(diff?.proposed.crossSection).toBeGreaterThanOrEqual(6);
  });

  it('berücksichtigt kantenspezifische Verlegebedingungen (P0-3) und hebt Querschnitt + Sicherung bei I_b > I_n gemeinsam an', () => {
    const nodes: Node[] = [
      houseBattery('bat1', 200, 15),
      fixtureNode('load1', 'consumer', { label: 'Heizung', watts: 180, hours: 2 }),
      fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    // 180 W @ 12 V = 15 A, 2,5 mm² mit Verlegebedingung interior-bundle (geringeres I_z) + 10 A Sicherung
    const edges: PlanEdge[] = [
      fixtureEdge('e-bat-load', 'bat1', 'plus', 'load1', 'plus', {
        crossSection: 2.5,
        length: 1,
        fuseSize: 10,
        fuseType: 'ato',
        fuseOffset: 0.1,
        installationCondition: 'interior-bundle',
      }),
      fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 16, length: 0.5 }),
      fixtureEdge('e-shunt-load', 'shunt1', 'minus', 'load1', 'minus', { crossSection: 6, length: 1 }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const diff = plan.edgeDiffs.find((entry) => entry.edgeId === 'e-bat-load');
    expect(diff).toBeDefined();
    expect(diff?.proposed.fuseSize).toBeGreaterThanOrEqual(15);
  });

  it('formuliert alle Auto-Fix-Begründungen in natürlichem Deutsch ohne Formelzeichen oder ≤/≥', () => {
    const scenarios = [coupledViolationPlan()];

    // Zusätzliche Szenarien für I_n > I_z (Sicherung reduzieren & Querschnitt anheben)
    scenarios.push({
      nodes: [
        houseBattery('bat1', 200, 15),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 100, hours: 4 }),
        fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
        fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
      ],
      edges: [
        fixtureEdge('e-bat-load', 'bat1', 'plus', 'load1', 'plus', {
          crossSection: 2.5,
          length: 1,
          fuseSize: 40,
          fuseType: 'ato',
          fuseOffset: 0.1,
          i2A: 54,
        }),
        fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-shunt-load', 'shunt1', 'minus', 'load1', 'minus', { crossSection: 4, length: 1 }),
        fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
      ],
    });
    scenarios.push({
      nodes: [
        houseBattery('bat1', 200, 15),
        fixtureNode('fuse1', 'fuse', { label: 'Sicherungskasten', rating: 25, fuseType: 'ato' }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 100, hours: 4 }),
        fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
        fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
      ],
      edges: [
        fixtureEdge('e-bat-fuse', 'bat1', 'plus', 'fuse1', 'plus', {
          crossSection: 16,
          length: 0.5,
          fuseSize: 40,
          fuseType: 'ato',
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-fuse-load', 'fuse1', 'plus', 'load1', 'plus', {
          crossSection: 1.5,
          length: 1,
        }),
        fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 16, length: 0.5 }),
        fixtureEdge('e-shunt-load', 'shunt1', 'minus', 'load1', 'minus', { crossSection: 6, length: 1 }),
        fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
      ],
    });

    const allReasons: string[] = [];
    for (const scenario of scenarios) {
      const plan = computeAutoFixPlan(scenario.nodes, scenario.edges, PRACTICE_OPTIONS);
      for (const diff of plan.edgeDiffs) {
        allReasons.push(...diff.reasons);
      }
    }

    expect(allReasons.length).toBeGreaterThanOrEqual(5);
    for (const reason of allReasons) {
      expect(reason).not.toMatch(/I_[bnz]|[≤≥]|höchstens|mindestens/);
    }
    expect(allReasons.some((r) => r.includes('Behebt Überlastung: Betriebsstrom'))).toBe(true);
    expect(allReasons.some((r) => r.includes('Sichert Leitungsschutz:'))).toBe(true);
    expect(allReasons.some((r) => r.includes('Koordiniert Sicherungsschutz:'))).toBe(true);
  });

  it('upsizes cable cross-section for a 60 A fusedBusbar slot instead of lowering legacy edge.data.fuseSize', () => {
    const nodes: Node[] = [
      fixtureNode('bat', 'battery', {
        label: 'LiFePO4 200Ah',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 2,
      }),
      fixtureNode('dist', 'fusedBusbar', {
        label: 'Victron Lynx Distributor',
        rating: 1000,
        slot1Rating: 60,
        slot1FuseType: 'mega',
        slot1Label: 'Last',
      }),
      fixtureNode('load', 'consumer', { label: 'Kühlbox', watts: 120, hours: 8 }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-bat-dist-p', 'bat', 'plus', 'dist', 'plus', {
        length: 0.2,
        crossSection: 50,
        fuseSize: 100,
        fuseType: 'classT',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-bat-dist-m', 'bat', 'minus', 'dist', 'minus', { length: 0.2, crossSection: 50 }),
      fixtureEdge('e-slot-p', 'dist', 'slot-1-plus', 'load', 'plus', {
        // Legacy mirrored fuseSize = 60 on an undersized 6 mm² cable
        length: 1,
        crossSection: 6,
        fuseSize: 60,
        fuseType: 'mega',
      }),
      fixtureEdge('e-slot-m', 'dist', 'slot-1-minus', 'load', 'minus', { length: 1, crossSection: 25 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges);
    const slotDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-slot-p');
    expect(slotDiff).toBeDefined();
    expect(slotDiff?.proposed.crossSection).toBe(25);
    expect(slotDiff?.patch.crossSection).toBe(25);
    expect(slotDiff?.proposed.fuseSize).toBeUndefined();
    expect(slotDiff?.patch.fuseSize).toBeUndefined();
    expect(plan.converged).toBe(true);
  });

  it('never marks a fusedBusbar slot plan converged when slot rating exceeds max VDE cross-section ampacity', () => {
    const nodes: Node[] = [
      fixtureNode('bat', 'battery', {
        label: 'LiFePO4 200Ah',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 2,
      }),
      fixtureNode('dist', 'fusedBusbar', {
        label: 'Victron Lynx Distributor',
        rating: 1000,
        slot1Rating: 250,
        slot1FuseType: 'mega',
        slot1Label: 'Wechselrichter',
      }),
      fixtureNode('load', 'consumer', { label: 'Kühlbox', watts: 120, hours: 8 }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-bat-dist-p', 'bat', 'plus', 'dist', 'plus', {
        length: 0.2,
        crossSection: 50,
        fuseSize: 100,
        fuseType: 'classT',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-bat-dist-m', 'bat', 'minus', 'dist', 'minus', { length: 0.2, crossSection: 50 }),
      fixtureEdge('e-slot-p', 'dist', 'slot-1-plus', 'load', 'plus', {
        // Legacy mirrored fuseSize = 250 on a 6 mm² cable behind 250 A slot (> max Iz 205.8 A)
        length: 1,
        crossSection: 6,
        fuseSize: 250,
        fuseType: 'mega',
      }),
      fixtureEdge('e-slot-m', 'dist', 'slot-1-minus', 'load', 'minus', { length: 1, crossSection: 16 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges);
    expect(plan.converged).toBe(false);
    const slotDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-slot-p');
    expect(slotDiff?.patch.fuseSize).toBeUndefined();
    expect(
      plan.remainingManualItems.some(
        (item) => item.ruleId === 'AMP-001-ib-in-iz' && item.entityId === 'e-slot-p'
      )
    ).toBe(true);
  });
});
