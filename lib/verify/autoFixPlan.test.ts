import { describe, expect, it } from 'vitest';
import { MAX_AUTO_FIX_PASSES, computeAutoFixPlan, simulateAutoFixSelection } from './autoFixPlan';
import { verifyPlan } from './pipeline';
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

  it('Fall 1 (12 V, 960 W, ATO): erzeugt keine 80-A-ATO-Sicherung und erklärt das Bauform-Limit manuell', () => {
    const nodes: Node[] = [
      houseBattery('bat1', 200, 15),
      fixtureNode('load1', 'consumer', { label: 'Warmwasserboiler', watts: 960, hours: 1 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    // 960 W @ 12 V = 80 A > ATO-Obergrenze (40 A)
    const edges: PlanEdge[] = [
      fixtureEdge('e-pos', 'bat1', 'plus', 'load1', 'plus', {
        crossSection: 35,
        length: 1,
        fuseSize: 40,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-neg', 'bat1', 'minus', 'load1', 'minus', {
        crossSection: 35,
        length: 1,
      }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const posDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-pos');

    expect(posDiff?.proposed.fuseSize).toBeUndefined();
    expect(plan.converged).toBe(false);
    const manual = plan.remainingManualItems.find(
      (item) => item.ruleId === 'AMP-001-ib-in-iz' && item.entityId === 'e-pos'
    );
    expect(manual).toBeDefined();
    expect(manual?.remedy).toContain('40 A');
    expect(manual?.remedy).toMatch(/ATO|Flachsicherung/i);
  });

  it('verweigert Sicherungs-Änderung bei Überschreitung der Bauform-Spannungsgrenze (48 V mit ATO)', () => {
    const nodes: Node[] = [
      fixtureNode('bat48', 'battery', {
        label: '48-V-Hausbatterie',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 51.2,
        internalResistance: 12,
      }),
      fixtureNode('load1', 'consumer', { label: 'DC-Last', watts: 768, hours: 1 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    // 768 W @ 51,2 V = 15 A, aktuelle Sicherung 10 A auf ATO (max. 32 V DC < 51,2 V)
    const edges: PlanEdge[] = [
      fixtureEdge('e-pos', 'bat48', 'plus', 'load1', 'plus', {
        crossSection: 6,
        length: 1,
        fuseSize: 10,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-neg', 'bat48', 'minus', 'load1', 'minus', {
        crossSection: 6,
        length: 1,
      }),
      fixtureEdge('e-bond', 'bat48', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const posDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-pos');

    expect(posDiff?.proposed.fuseSize).toBeUndefined();
    expect(plan.converged).toBe(false);
    const manual = plan.remainingManualItems.find(
      (item) => item.ruleId === 'AMP-001-ib-in-iz' && item.entityId === 'e-pos'
    );
    expect(manual?.remedy).toContain('32 V');
  });

  it('verweigert Sicherungs-Hochstufung auf 3S-PV-String (76,39 V Kalt-Voc) mit 10-A-MRBF-Sicherung (voltage-exceeded)', () => {
    const nodes: Node[] = [
      fixtureNode('bat1', 'battery', {
        label: 'Aufbaubatterie',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 4,
      }),
      fixtureNode('pv1', 'solar', { label: 'PV 1', watts: 200, vmp: 18, voc: 22, isc: 11.7 }),
      fixtureNode('pv2', 'solar', { label: 'PV 2', watts: 200, vmp: 18, voc: 22, isc: 11.7 }),
      fixtureNode('pv3', 'solar', { label: 'PV 3', watts: 200, vmp: 18, voc: 22, isc: 11.7 }),
      fixtureNode('mppt1', 'mpptController', { label: 'MPPT 100/50', amps: 50, maxPvVoltage: 100 }),
    ];
    // 3S-String: Vmp = 54 V (< 58 V MRBF), aber Kalt-Voc = 76,39 V (> 58 V MRBF).
    // 10-A-MRBF verletzt AMP-001 (I_b > 10 A) — AutoFix darf NICHT auf 30 A MRBF hochstufen.
    const edges: PlanEdge[] = [
      fixtureEdge('e-s1', 'pv1', 'plus', 'pv2', 'minus', {
        edgeDomain: 'Solar',
        crossSection: 4,
        length: 0.5,
      }),
      fixtureEdge('e-s2', 'pv2', 'plus', 'pv3', 'minus', {
        edgeDomain: 'Solar',
        crossSection: 4,
        length: 0.5,
      }),
      fixtureEdge('e-pv', 'pv3', 'plus', 'mppt1', 'plus', {
        edgeDomain: 'Solar',
        crossSection: 4,
        length: 3,
        fuseSize: 10,
        fuseType: 'mrbf',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-pv-neg', 'mppt1', 'minus', 'pv1', 'minus', {
        edgeDomain: 'Solar',
        crossSection: 4,
        length: 3,
      }),
      fixtureEdge('e-bat-pos', 'mppt1', 'out', 'bat1', 'plus', {
        crossSection: 16,
        length: 1,
        fuseSize: 60,
        fuseType: 'mrbf',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-bat-neg', 'bat1', 'minus', 'mppt1', 'out_minus', {
        crossSection: 16,
        length: 1,
      }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const pvDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-pv');

    expect(pvDiff?.proposed.fuseSize).toBeUndefined();
    const manual = plan.remainingManualItems.find(
      (item) => item.ruleId === 'AMP-001-ib-in-iz' && item.entityId === 'e-pv'
    );
    expect(manual).toBeDefined();
    expect(manual?.remedy).toContain('58 V');
    expect(manual?.remedy).toContain('76,39 V');
    expect(manual?.remedy).toContain('PV-Kalt-Leerlaufspannung');
  });

  it('blockiert automatische Sicherungsanpassung auf PV-Kabel bei fehlender Modul-Voc (Regel M)', () => {
    const nodes: Node[] = [
      fixtureNode('pv1', 'solar', { label: 'PV ohne Voc', watts: 200, vmp: 18, isc: 11.7 }),
      fixtureNode('mppt1', 'mpptController', { label: 'MPPT', amps: 30, maxPvVoltage: 100 }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-pv', 'pv1', 'plus', 'mppt1', 'plus', {
        edgeDomain: 'Solar',
        crossSection: 4,
        length: 3,
        fuseSize: 5,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-pv-neg', 'mppt1', 'minus', 'pv1', 'minus', {
        edgeDomain: 'Solar',
        crossSection: 4,
        length: 3,
      }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const pvDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-pv');

    expect(pvDiff?.proposed.fuseSize).toBeUndefined();
    const manual = plan.remainingManualItems.find(
      (item) => item.ruleId === 'AMP-001-ib-in-iz' && item.entityId === 'e-pv'
    );
    expect(manual).toBeDefined();
    expect(manual?.remedy).toContain('Modul-Voc fehlt');
  });

  it('Fall 2 (230 V, 2760 W, 45 m AC): wählt niemals 15 A und führt keine CRITICAL_SAFETY RCD-005-Regression ein', () => {
    const nodes: Node[] = [
      fixtureNode('shore1', 'shorePower', {
        label: 'Landstrom',
        hasRcd: false,
        supplyGrid: 'TN',
      }),
      fixtureNode('ac1', 'consumer230v', {
        label: 'Heizlüfter',
        watts: 2760,
        hours: 1,
      }),
    ];
    // 2760 W @ 230 V = 12 A; 45 m, 2,5 mm², C10 -> darf niemals eine unzulässige 15-A-Stufe
    // oder eine neue CRITICAL_SAFETY RCD-005-Regression erzeugen.
    const edges: PlanEdge[] = [
      fixtureEdge('e-ac', 'shore1', 'plus', 'ac1', 'plus', {
        crossSection: 2.5,
        length: 45,
        fuseSize: 10,
        acProtection: {
          kind: 'mcb',
          characteristic: 'C',
          breakingCapacityKA: 6,
          poles: 2,
        },
      }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const acDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-ac');

    expect(acDiff?.proposed.fuseSize).not.toBe(15);
    if (acDiff?.proposed.fuseSize !== undefined) {
      expect(acDiff.proposed.fuseSize).toBe(13);
    }
    const rcd005Violations = plan.simulatedReport.events.filter(
      (event) => event.kind === 'VIOLATION' && event.ruleId === 'RCD-005-loop-impedance'
    );
    expect(rcd005Violations).toEqual([]);
  });

  it('Fall 2b (Regressions-Gate AC RCD-005): verwirft LS-Erhöhung, wenn sie CRITICAL_SAFETY RCD-005 auslösen würde', () => {
    const nodes: Node[] = [
      fixtureNode('shore1', 'shorePower', {
        label: 'Landstrom',
        hasRcd: false,
        supplyGrid: 'TN',
      }),
      fixtureNode('ac1', 'consumer230v', {
        label: 'Heizlüfter',
        watts: 3220,
        hours: 1,
      }),
    ];
    // 3220 W @ 230 V = 14 A; 45 m, 6 mm² (ΔU = 1,9 % ≤ 2 %, kein VDR-001);
    // C10 besteht RCD-005 (Zs = 1,06 Ω ≤ 1,53 Ω), aber C16 (Zs_max = 0,96 Ω) bricht RCD-005.
    const edges: PlanEdge[] = [
      fixtureEdge('e-ac', 'shore1', 'plus', 'ac1', 'plus', {
        crossSection: 6,
        length: 45,
        fuseSize: 10,
        acProtection: {
          kind: 'mcb',
          characteristic: 'C',
          breakingCapacityKA: 6,
          poles: 2,
        },
      }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const acDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-ac');

    expect(acDiff?.proposed.fuseSize).toBeUndefined();
    const rcd005Violations = plan.simulatedReport.events.filter(
      (event) => event.kind === 'VIOLATION' && event.ruleId === 'RCD-005-loop-impedance'
    );
    expect(rcd005Violations).toEqual([]);
    expect(plan.converged).toBe(false);
    const manual = plan.remainingManualItems.find(
      (item) => item.ruleId === 'AMP-001-ib-in-iz' && item.entityId === 'e-ac'
    );
    expect(manual?.remedy).toContain('RCD-005');
  });

  it('wählt für 230-V-AC-Leitungen normgerechte IEC-60898-1-Stufen (13 A statt 15 A) wenn RCD-005 erfüllt bleibt', () => {
    const nodes: Node[] = [
      fixtureNode('shore1', 'shorePower', {
        label: 'Landstrom',
        hasRcd: true,
        supplyGrid: 'TN',
      }),
      fixtureNode('ac1', 'consumer230v', {
        label: 'Heizlüfter',
        watts: 2760,
        hours: 1,
      }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-ac', 'shore1', 'plus', 'ac1', 'plus', {
        crossSection: 2.5,
        length: 5,
        fuseSize: 10,
        acProtection: {
          kind: 'rcbo',
          characteristic: 'B',
          breakingCapacityKA: 6,
          poles: 2,
          residualType: 'A',
        },
      }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const acDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-ac');

    expect(acDiff?.proposed.fuseSize).toBe(13);
    expect(plan.converged).toBe(true);
    expect(
      plan.simulatedReport.events.filter(
        (event) => event.kind === 'VIOLATION' && event.ruleId === 'RCD-005-loop-impedance'
      )
    ).toEqual([]);
  });

  it('Fall 3 (25-mm²-Hauptleitung speist 25-A-Abgang): schrumpft Hauptsicherung nicht auf 15 A und wahrt AMP-005-Selektivität', () => {
    const nodes: Node[] = [
      houseBattery('bat1', 200, 15),
      fixtureNode('bus1', 'busbar', { label: 'Plus-Schiene', role: 'plus', rating: 250 }),
      fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 4 }),
      fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    // Hauptleitung 25 mm² (I_z = 63 A) mit 80-A-Sicherung (I_n > I_z) speist 25-A-Abgang (10 A Last).
    // Selektivitäts-Untergrenze: 25 A × 1,6 = 40 A (darf nicht auf 15 A schrumpfen).
    const edges: PlanEdge[] = [
      fixtureEdge('e-trunk', 'bat1', 'plus', 'bus1', 'plus', {
        crossSection: 25,
        length: 1,
        fuseSize: 80,
        fuseType: 'midi',
        fuseOffset: 0.1,
        i2A: 108,
      }),
      fixtureEdge('e-branch', 'bus1', 'plus', 'load1', 'plus', {
        crossSection: 6,
        length: 2,
        fuseSize: 25,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 25, length: 0.5 }),
      fixtureEdge('e-shunt-load1', 'shunt1', 'minus', 'load1', 'minus', { crossSection: 6, length: 2 }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const trunkDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-trunk');

    expect(trunkDiff).toBeDefined();
    expect(trunkDiff?.proposed.fuseSize).not.toBe(15);
    if (trunkDiff?.proposed.fuseSize !== undefined) {
      expect(trunkDiff.proposed.fuseSize).toBeGreaterThanOrEqual(40);
    }
    const selectivityViolations = plan.simulatedReport.events.filter(
      (event) => event.kind === 'VIOLATION' && event.ruleId === 'AMP-005-selectivity'
    );
    expect(selectivityViolations).toEqual([]);
  });

  it('Fall 3b (Selektivitäts-Untergrenze > I_z): erhöht den Hauptleitungs-Querschnitt statt die Sicherung unter die Selektivitätsgrenze zu senken', () => {
    const nodes: Node[] = [
      houseBattery('bat1', 200, 15),
      fixtureNode('bus1', 'busbar', { label: 'Plus-Schiene', role: 'plus', rating: 250 }),
      fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 4 }),
      fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    // Hauptleitung 10 mm² (I_z = 36,4 A) mit 50-A-Sicherung speist 25-A-Abgang (Selektivität verlangt ≥ 40 A > 36,4 A).
    const edges: PlanEdge[] = [
      fixtureEdge('e-trunk', 'bat1', 'plus', 'bus1', 'plus', {
        crossSection: 10,
        length: 1,
        fuseSize: 50,
        fuseType: 'midi',
        fuseOffset: 0.1,
        i2A: 67.5,
      }),
      fixtureEdge('e-branch', 'bus1', 'plus', 'load1', 'plus', {
        crossSection: 6,
        length: 2,
        fuseSize: 25,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 16, length: 0.5 }),
      fixtureEdge('e-shunt-load1', 'shunt1', 'minus', 'load1', 'minus', { crossSection: 6, length: 2 }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const trunkDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-trunk');

    expect(trunkDiff).toBeDefined();
    expect(trunkDiff?.proposed.fuseSize).toBeUndefined();
    expect(trunkDiff?.proposed.crossSection).toBeGreaterThanOrEqual(25);
    const selectivityViolations = plan.simulatedReport.events.filter(
      (event) => event.kind === 'VIOLATION' && event.ruleId === 'AMP-005-selectivity'
    );
    expect(selectivityViolations).toEqual([]);
  });

  it('Fall 4 (Sammelschiene + 300-W-Wechselrichter + 240-W-Last): lässt e-inv unberührt, rüstet echten Batteriepfad auf und konvergiert', () => {
    const nodes: Node[] = [
      houseBattery('bat1', 200, 15),
      fixtureNode('bus1', 'busbar', { label: 'Plus-Schiene', role: 'plus', rating: 250 }),
      fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', watts: 300 }),
      fixtureNode('load1', 'consumer', { label: 'Standheizung', watts: 240, hours: 2 }),
      fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    // Batterie -> Schiene hat hohen Pfad-Spannungsfall; e-inv führt nur zum Wandler-DC-Eingang (darf nicht Quelle sein).
    const edges: PlanEdge[] = [
      fixtureEdge('e-trunk', 'bat1', 'plus', 'bus1', 'plus', {
        crossSection: 16,
        length: 3,
        fuseSize: 60,
        fuseType: 'midi',
        fuseOffset: 0.1,
        i2A: 81,
      }),
      fixtureEdge('e-inv', 'bus1', 'plus', 'inv1', 'plus', {
        crossSection: 16,
        length: 1,
        fuseSize: 32,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-load', 'bus1', 'plus', 'load1', 'plus', {
        crossSection: 10,
        length: 2,
        fuseSize: 25,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 25, length: 0.5 }),
      fixtureEdge('e-shunt-inv', 'shunt1', 'minus', 'inv1', 'minus', { crossSection: 16, length: 1 }),
      fixtureEdge('e-shunt-load', 'shunt1', 'minus', 'load1', 'minus', { crossSection: 10, length: 2 }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);

    expect(plan.edgeDiffs.find((diff) => diff.edgeId === 'e-inv')).toBeUndefined();
    const trunkDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-trunk');
    const loadDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-load');
    expect(trunkDiff !== undefined || loadDiff !== undefined).toBe(true);
    expect(plan.converged).toBe(true);
    expect(
      plan.simulatedReport.events.filter(
        (event) => event.kind === 'VIOLATION' && event.ruleId === 'VDR-002-voltage-drop-path'
      )
    ).toEqual([]);
  });

  it('Fall 5A (2000-W-AMP-001-Paar): hebt Plus- und Minus-Leitung symmetrisch auf 185/185 mm² an', () => {
    const nodes: Node[] = [
      houseBattery('bat1', 400, 10),
      fixtureNode('load1', 'consumer', { label: 'Großverbraucher', watts: 2000, hours: 1 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    // 2000 W @ 12 V = 166,7 A; 160-A-Sicherung -> 200 A benötigt 185 mm² (I_z = 205,8 A).
    // Ohne Rückleiter-Synchronisation bekäme e-neg nur 150 mm² (I_z = 180,6 A ≥ 166,7 A).
    const edges: PlanEdge[] = [
      fixtureEdge('e-pos', 'bat1', 'plus', 'load1', 'plus', {
        crossSection: 70,
        length: 1,
        fuseSize: 160,
        fuseType: 'mega',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-neg', 'bat1', 'minus', 'load1', 'minus', {
        crossSection: 70,
        length: 1,
      }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const posDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-pos');
    const negDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-neg');

    expect(posDiff?.proposed.crossSection).toBe(185);
    expect(posDiff?.proposed.fuseSize).toBe(200);
    expect(negDiff?.proposed.crossSection).toBe(185);
    expect(plan.converged).toBe(true);
  });

  it('Fall 5B (240-W-VDR-001/VDR-002-Paar): hebt Plus- und Minus-Leitung symmetrisch auf 10/10 mm² ohne Doppel-Stufung an', () => {
    const nodes: Node[] = [
      houseBattery('bat1', 200, 15),
      fixtureNode('load1', 'consumer', { label: 'Standheizung', watts: 240, hours: 2 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    // 240 W @ 12 V = 20 A, 4 m, 4 mm² -> ΔU bei 70 °C = 6,88 % (> 3 %); 10 mm² ergibt 2,75 % (≤ 3 %).
    // Ohne Trennung von VDR-001/VDR-002 würde VDR-002 im selben Pass e-pos auf 16 mm² hochstufen.
    const edges: PlanEdge[] = [
      fixtureEdge('e-pos', 'bat1', 'plus', 'load1', 'plus', {
        crossSection: 4,
        length: 4,
        fuseSize: 25,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-neg', 'bat1', 'minus', 'load1', 'minus', {
        crossSection: 4,
        length: 4,
      }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const posDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-pos');
    const negDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-neg');

    expect(posDiff?.proposed.crossSection).toBe(10);
    expect(negDiff?.proposed.crossSection).toBe(10);
    expect(plan.converged).toBe(true);
  });

  it('hebt Querschnitt und Sicherung bei I_b > I_n gemeinsam an, wenn am aktuellen Querschnitt keine koordinierbare Norm-Sicherung ≤ I_z existiert', () => {
    // 134,4 W @ 12 V = 11,2 A: liegt unter I_z(1,5 mm²) = 11,55 A (kein I_b > I_z),
    // aber über fuseSize = 10 A (I_b > I_n). Kleinste Norm-Sicherung ≥ 11,2 A ist 15 A > 11,55 A
    // -> coordinatedFuseSize liefert null -> gemeinsames Upgrade auf 2,5 mm² + 15 A!
    const nodes: Node[] = [
      houseBattery('bat1', 200, 15),
      fixtureNode('load1', 'consumer', { label: 'Pumpe', watts: 134.4, hours: 1 }),
      fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-joint', 'bat1', 'plus', 'load1', 'plus', {
        crossSection: 1.5,
        length: 0.8,
        fuseSize: 10,
        fuseType: 'ato',
        fuseOffset: 0.1,
        i2A: 20,
      }),
      fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 16, length: 0.5 }),
      fixtureEdge('e-shunt-load', 'shunt1', 'minus', 'load1', 'minus', { crossSection: 4, length: 0.8 }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const diff = plan.edgeDiffs.find((entry) => entry.edgeId === 'e-joint');
    expect(diff).toBeDefined();
    expect(diff?.proposed.crossSection).toBeGreaterThan(1.5);
    expect(diff?.proposed.fuseSize).toBe(15);
    expect(diff?.reasons.some((r) => r.includes('Koordiniert Querschnitt und Sicherung:'))).toBe(true);

    // Teilauswahl mit fuseSize-Patch (löscht veraltetes i2A) und unveränderter Kante
    const selected = simulateAutoFixSelection(
      nodes,
      edges,
      plan.edgeDiffs,
      new Set(['e-joint']),
      PRACTICE_OPTIONS
    );
    expect(selected.simulatedSummary.criticalCount).toBe(0);
  });

  it('überspringt Kanten mit ungültigen Verlegebedingungen sicher (Regel M) und nutzt Fallback-Sicherung bei Derating', () => {
    const nodes: Node[] = [
      houseBattery('bat1', 200, 15),
      fixtureNode('load-invalid', 'consumer', { watts: 240, hours: 1 }), // ohne label -> Fallback auf type/id
      fixtureNode('load-derated', 'consumer', { label: 'Lüfter', watts: 96, hours: 2 }), // 8 A
      fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    const edges: PlanEdge[] = [
      // Ungültige Verlegebedingung (ambientC: NaN) -> effectiveIzForEdge liefert null (kurze Leitung, kein VDR)
      fixtureEdge('e-invalid-cond', 'bat1', 'plus', 'load-invalid', 'plus', {
        crossSection: 1.5,
        length: 0.2,
        fuseSize: 10,
        fuseType: 'ato',
        fuseOffset: 0.1,
        ambientC: Number.NaN,
      }),
      // Derated 2,5 mm² bei 50 °C (I_z ≈ 11,4 A): 8 A Last, 25 A Sicherung (I_n > I_z)
      // selectFuseSize(8, 2.5) = 15 A > 11,4 A -> Fallback-Schleife wählt 10 A
      fixtureEdge('e-derated', 'bat1', 'plus', 'load-derated', 'plus', {
        crossSection: 2.5,
        length: 1,
        fuseSize: 25,
        fuseType: 'ato',
        fuseOffset: 0.1,
        ambientC: 50,
      }),
      fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 16, length: 0.5 }),
      fixtureEdge('e-shunt-l1', 'shunt1', 'minus', 'load-invalid', 'minus', { crossSection: 6, length: 1 }),
      fixtureEdge('e-shunt-l2', 'shunt1', 'minus', 'load-derated', 'minus', { crossSection: 4, length: 1 }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    // Kante mit ungültigen Bedingungen wird nicht still geändert
    expect(plan.edgeDiffs.find((d) => d.edgeId === 'e-invalid-cond')).toBeUndefined();
    // Derated Kante wird über Fallback-Sicherung auf 10 A koordiniert
    const deratedDiff = plan.edgeDiffs.find((d) => d.edgeId === 'e-derated');
    expect(deratedDiff).toBeDefined();
    expect(deratedDiff?.proposed.fuseSize).toBe(10);
  });

  it('löst VDR-002-Gleichstand deterministisch nach Edge-ID und verhindert Doppel-Hochstufung gemeinsamer Engpässe im selben Durchlauf', () => {
    // Zwei identische Teilstücke (e-seg-b und e-seg-a) mit identischem Spannungsfall in Serie
    // sowie zwei parallele Verbraucher hinter einer gemeinsamen Engpass-Hauptleitung.
    const nodes: Node[] = [
      houseBattery('bat1', 200, 15),
      fixtureNode('bus1', 'busbar', { role: 'plus', rating: 250 }), // ohne label
      fixtureNode('bus2', 'busbar', { label: 'Unterverteiler', role: 'plus', rating: 250 }),
      fixtureNode('loadA', 'consumer', { label: 'Last A', watts: 60, hours: 2 }),
      fixtureNode('loadB', 'consumer', { label: 'Last B', watts: 60, hours: 2 }),
      fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    // Gemeinsamer Strang: bat1 -> bus1 (e-seg-b, 5 m, 2.5 mm², 10 A) -> bus2 (e-seg-a, 5 m, 2.5 mm², 10 A)
    // Beide Segmente tragen denselben Strom (10 A) bei gleicher Länge und Querschnitt -> gleicher ΔU-Beitrag!
    // Tie-Break muss deterministisch e-seg-a vor e-seg-b wählen; loadB teilt denselben Engpass -> kein Doppel-Step.
    const edges: PlanEdge[] = [
      fixtureEdge('e-seg-b', 'bat1', 'plus', 'bus1', 'plus', {
        crossSection: 2.5,
        length: 5,
        fuseSize: 15,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-seg-a', 'bus1', 'plus', 'bus2', 'plus', {
        crossSection: 2.5,
        length: 5,
        fuseSize: 15,
        fuseType: 'ato',
      }),
      fixtureEdge('e-out-a', 'bus2', 'plus', 'loadA', 'plus', {
        crossSection: 4,
        length: 1,
        fuseSize: 10,
        fuseType: 'ato',
      }),
      fixtureEdge('e-out-b', 'bus2', 'plus', 'loadB', 'plus', {
        crossSection: 4,
        length: 1,
        fuseSize: 10,
        fuseType: 'ato',
      }),
      fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 16, length: 0.5 }),
      fixtureEdge('e-shunt-a', 'shunt1', 'minus', 'loadA', 'minus', { crossSection: 4, length: 4 }),
      fixtureEdge('e-shunt-b', 'shunt1', 'minus', 'loadB', 'minus', { crossSection: 4, length: 4 }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const segADiff = plan.edgeDiffs.find((d) => d.edgeId === 'e-seg-a');
    expect(segADiff).toBeDefined();
    expect(segADiff?.proposed.crossSection).toBeGreaterThan(2.5);
    expect(segADiff?.label).toContain('busbar');

    // Teilauswahl mit fuseOffset + crossSection + Kante ohne data
    const partial = simulateAutoFixSelection(
      nodes,
      [...edges, { id: 'e-nodata', source: 'bat1', target: 'gnd1' }],
      [
        ...plan.edgeDiffs,
        {
          edgeId: 'e-nodata',
          label: 'test',
          initial: {},
          proposed: { fuseOffset: 0 },
          patch: { edgeId: 'e-nodata', fuseOffset: 0 },
          reasons: [],
          ruleIds: [],
        },
      ],
      new Set(['e-seg-a', 'e-nodata']),
      PRACTICE_OPTIONS
    );
    expect(partial.simulatedReport).toBeDefined();
  });

  it('behandelt leeren Plan, Standardoptionen und Kanten ohne Daten-Objekt deterministisch', () => {
    const emptyPlan = computeAutoFixPlan([], []);
    expect(emptyPlan.edgeDiffs).toHaveLength(0);
    expect(emptyPlan.passesExecuted).toBe(0);

    const sim = simulateAutoFixSelection([], [], [], new Set());
    expect(sim.simulatedSummary.criticalCount).toBe(0);

    const nodes: Node[] = [houseBattery('bat1', 100, 15)];
    const edges: PlanEdge[] = [{ id: 'e-bare', source: 'bat1', target: 'bat1' }];
    const barePlan = computeAutoFixPlan(nodes, edges);
    expect(barePlan.edgeDiffs).toHaveLength(0);
  });

  it('überspringt bereits maximale Querschnitte (185 mm²) bei VDR-002 sowie AC-/Masse-/unvollständige Parallelkanten und fremdgesicherte I_b>I_n-Kanten', () => {
    const nodes: Node[] = [
      houseBattery('bat1', 200, 15),
      fixtureNode('bus1', 'busbar', { label: 'Hauptverteiler', role: 'plus', rating: 250 }),
      fixtureNode('fuse1', 'fuse', { label: 'Fremdsicherung', rating: 10, fuseType: 'ato' }),
      fixtureNode('load1', 'consumer', { label: 'Großverbraucher', watts: 240, hours: 2 }),
      fixtureNode('inv1', 'inverter', { label: 'WR', watts: 1000 }),
      fixtureNode('ac1', 'ac_outlet', { label: 'Steckdose', watts: 500 }),
      fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
      fixtureNode('gnd1', 'ground', { label: 'Masse' }),
    ];
    const edges: PlanEdge[] = [
      // Maximaler Querschnitt 185 mm² über extreme Länge -> nextVdeCrossSection === null
      fixtureEdge('e-max', 'bat1', 'plus', 'bus1', 'plus', {
        crossSection: 185,
        length: 600,
        fuseSize: 40,
        fuseType: 'mega',
        fuseOffset: 0.1,
      }),
      // Parallele Kante ohne Querschnitt -> dropPercentOfCable === null
      fixtureEdge('e-nodrop', 'bat1', 'plus', 'bus1', 'plus', {
        length: 2,
      }),
      // Fremdgesicherter Pfad (Sicherung am fuse-Knoten, nicht an e-unfused) -> !hasOwnFuse bei I_b > I_n
      fixtureEdge('e-bus-fuse', 'bus1', 'plus', 'fuse1', 'plus', {
        crossSection: 4,
        length: 1,
      }),
      fixtureEdge('e-unfused', 'fuse1', 'plus', 'load1', 'plus', {
        crossSection: 2.5,
        length: 12,
      }),
      // AC-Kante im selben Plan -> carrier !== 'dc' && carrier !== 'solar'
      fixtureEdge('e-ac', 'inv1', 'ac_out', 'ac1', 'ac_in', {
        crossSection: 2.5,
        length: 3,
      }),
      fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 16, length: 0.5 }),
      fixtureEdge('e-shunt-load', 'shunt1', 'minus', 'load1', 'minus', { crossSection: 6, length: 4 }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    // e-max bleibt bei 185 mm², e-unfused wird für VDR-002 hochgestuft aber nicht um eine eigene Sicherung ergänzt
    const maxDiff = plan.edgeDiffs.find((d) => d.edgeId === 'e-max');
    expect(maxDiff).toBeUndefined();
    const unfusedDiff = plan.edgeDiffs.find((d) => d.edgeId === 'e-unfused');
    expect(unfusedDiff?.proposed.fuseSize).toBeUndefined();
  });

  it('respektiert fuseMaxVoltageV-Override, Bauform-Spannungs-/Stromgrenzen und Paired-Return-Sync-Randfälle (L389–L413, L548–L578)', () => {
    // 1) fuseMaxVoltageV-Override überschritten bei gültiger Bauform (ATO) UND bei ungültiger Bauform (Fallback-Label)
    const nodesV: Node[] = [
      fixtureNode('bat48', 'battery', {
        label: '48V LiFePO4',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 51.2,
        internalResistance: 20,
      }),
      fixtureNode('l1', 'consumer', { label: 'Last A', watts: 600, hours: 1 }),
      fixtureNode('l2', 'consumer', { label: 'Last B', watts: 600, hours: 1 }),
      fixtureNode('l3', 'consumer', { label: 'Last C', watts: 3500, hours: 1 }),
    ];
    const edgesV: PlanEdge[] = [
      // Expliziter fuseMaxVoltageV (32 V < 51,2 V) mit ungültiger fuseType -> Fallback-Label 'Gewählte Sicherungsbauform'
      fixtureEdge('e-override-invalid', 'bat48', 'plus', 'l1', 'plus', {
        crossSection: 2.5,
        length: 2,
        fuseSize: 10,
        fuseType: 'unknown_type',
        fuseMaxVoltageV: 32,
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-override-invalid-m', 'l1', 'minus', 'bat48', 'minus', {
        crossSection: 2.5,
        length: 2,
      }),
      // Gültige Bauform ATO (maxVoltageV = 32 V < 51,2 V) ohne expliziten Override -> Katalog-Spannungsgrenze greift
      fixtureEdge('e-ato-48v', 'bat48', 'plus', 'l2', 'plus', {
        crossSection: 2.5,
        length: 2,
        fuseSize: 10,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-ato-48v-m', 'l2', 'minus', 'bat48', 'minus', {
        crossSection: 2.5,
        length: 2,
      }),
      // Gültige Bauform MRBF (maxVoltageV = 58 V >= 51,2 V), aber fuseMaxVoltageV = 0 (ungültig -> null) -> Katalog-Spannung & maxCurrentA filtern
      fixtureEdge('e-mrbf-ok', 'bat48', 'plus', 'l3', 'plus', {
        crossSection: 16,
        length: 2,
        fuseSize: 50,
        fuseType: 'mrbf',
        fuseMaxVoltageV: 0,
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-mrbf-ok-m', 'l3', 'minus', 'bat48', 'minus', {
        crossSection: 16,
        length: 2,
      }),
    ];
    const planV = computeAutoFixPlan(nodesV, edgesV, PRACTICE_OPTIONS);
    expect(planV.remainingManualItems.length).toBeGreaterThan(0);

    // 2) Bauform-Stromgrenze (ATO max 40 A) bei 12,8 V und 60-A-Last -> STANDARD_FUSE_SIZES auf <= 40 A gefiltert
    const nodesCap: Node[] = [
      houseBattery('bat12', 200, 15),
      fixtureNode('heavy', 'consumer', { label: 'Schwerlast', watts: 720, hours: 1 }),
    ];
    const edgesCap: PlanEdge[] = [
      fixtureEdge('e-ato-cap', 'bat12', 'plus', 'heavy', 'plus', {
        crossSection: 16,
        length: 1,
        fuseSize: 30,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-ato-cap-m', 'heavy', 'minus', 'bat12', 'minus', {
        crossSection: 16,
        length: 1,
      }),
    ];
    const planCap = computeAutoFixPlan(nodesCap, edgesCap, PRACTICE_OPTIONS);
    const capDiff = planCap.edgeDiffs.find((d) => d.edgeId === 'e-ato-cap');
    // ATO kann nicht > 40 A gestempelt werden
    if (capDiff?.proposed.fuseSize !== undefined) {
      expect(capDiff.proposed.fuseSize).toBeLessThanOrEqual(40);
    }

    // 3) Paired-Return-Sync über Verteiler/Shunt (CONVERTER & LOAD), REFERENCE-Skip, bereits ausreichender Rückleiter,
    //    fehlender Querschnitt am Rückleiter, und Dezimal- vs. Ganzzahl-Formatierung (2,5 mm² vs. 4 mm²)
    const nodesRet: Node[] = [
      houseBattery('bat', 200, 15),
      fixtureNode('busP', 'busbar', { label: 'Plus', role: 'plus', rating: 200 }),
      fixtureNode('busM', 'busbar', { label: 'Minus', role: 'minus', rating: 200 }),
      fixtureNode('gnd', 'ground', { label: 'Karosserie' }),
      // LOAD mit zu dünner Rückleitung über busM (targetCrossSection = 2.5 mm² -> Dezimal-Zweig) + Masse-Kante (REFERENCE skip)
      fixtureNode('loadDec', 'consumer', { label: 'Pumpe', watts: 180, hours: 1 }),
      // LOAD mit bereits ausreichend dickem Rückleiter (10 mm² >= target -> returnMm2 >= target skip)
      fixtureNode('loadThick', 'consumer', { label: 'Heizung', watts: 240, hours: 1 }),
      // CONVERTER mit Rückleiter ohne crossSection (-> typeof returnMm2 !== 'number' skip)
      fixtureNode('invNoMm2', 'inverter', { label: 'WR', continuousPower: 600, watts: 600 }),
    ];
    const edgesRet: PlanEdge[] = [
      fixtureEdge('e-bat-busP', 'bat', 'plus', 'busP', 'plus', {
        crossSection: 35,
        length: 0.5,
        fuseSize: 150,
        fuseType: 'mega',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-busM-bat', 'busM', 'minus', 'bat', 'minus', { crossSection: 35, length: 0.5 }),
      // loadDec: Plus 1.5 mm² (zu dünn für 15 A / 4 m -> wird auf 2.5 oder 4 mm² gehoben), Rückleiter 1.5 mm² über busM + Massekante zu gnd
      fixtureEdge('e-loadDec-p', 'busP', 'plus', 'loadDec', 'plus', {
        crossSection: 1.5,
        length: 3,
        fuseSize: 20,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-loadDec-m', 'loadDec', 'minus', 'busM', 'minus', { crossSection: 1.5, length: 3 }),
      fixtureEdge('e-loadDec-gnd', 'loadDec', 'minus', 'gnd', 'minus', { crossSection: 1.5, length: 1 }),
      // loadThick: Plus 1.5 mm² (zu dünn), Rückleiter bereits 10 mm² (>= target -> nicht geändert)
      fixtureEdge('e-loadThick-p', 'busP', 'plus', 'loadThick', 'plus', {
        crossSection: 1.5,
        length: 4,
        fuseSize: 25,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-loadThick-m', 'loadThick', 'minus', 'busM', 'minus', { crossSection: 10, length: 4 }),
      // invNoMm2: Plus 2.5 mm² (zu dünn), Rückleiter ohne crossSection
      fixtureEdge('e-inv-p', 'busP', 'plus', 'invNoMm2', 'plus', {
        crossSection: 2.5,
        length: 1.5,
        fuseSize: 80,
        fuseType: 'midi',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-inv-m', 'invNoMm2', 'minus', 'busM', 'minus', { length: 1.5 }),
    ];
    const planRet = computeAutoFixPlan(nodesRet, edgesRet, PRACTICE_OPTIONS);
    const loadDecRetDiff = planRet.edgeDiffs.find((d) => d.edgeId === 'e-loadDec-m');
    expect(loadDecRetDiff?.proposed.crossSection).toBeGreaterThan(1.5);
    // REFERENCE-Kante zu gnd darf nicht synchronisiert werden
    expect(planRet.edgeDiffs.find((d) => d.edgeId === 'e-loadDec-gnd')).toBeUndefined();
    // Bereits 10 mm² Rückleiter bleibt unangetastet
    expect(planRet.edgeDiffs.find((d) => d.edgeId === 'e-loadThick-m')).toBeUndefined();
    // Rückleiter ohne crossSection wird übersprungen
    expect(planRet.edgeDiffs.find((d) => d.edgeId === 'e-inv-m')).toBeUndefined();
  });

  it('behebt VDR-002 am DC-Eingangspfad eines Ladeboosters (dcdcCharger) und lässt gesunde Ausgangsleitungen zur Aufbaubatterie unverändert', () => {
    const nodes: Node[] = [
      fixtureNode('starter1', 'battery', {
        label: 'Starterbatterie',
        role: 'starter',
        capacity: 90,
        chemistry: 'AGM',
        nominalVoltage: 12,
        internalResistance: 15,
      }),
      fixtureNode('bus1', 'busbar', { label: 'Eingangs-Verteiler', role: 'plus', rating: 250 }),
      fixtureNode('dcdc1', 'dcdcCharger', { label: 'Ladebooster 30 A', amps: 30 }),
      houseBattery('house1', 200, 15),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    // 2-Hop-Eingangspfad (30 A @ 12 V, jeweils 3 m / 16 mm² ≈ 1,93 % je Segment -> < 3 % VDR-001,
    // aber kumuliert ≈ 3,87 % > 3 % VDR-002). Gesunder Ausgang zur Aufbaubatterie (1 m / 25 mm²).
    const edges: PlanEdge[] = [
      fixtureEdge('e-starter-bus', 'starter1', 'plus', 'bus1', 'plus', {
        crossSection: 16,
        length: 2.5,
        fuseSize: 40,
        fuseType: 'midi',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-bus-dcdc', 'bus1', 'plus', 'dcdc1', 'plus', {
        crossSection: 16,
        length: 2.5,
        fuseSize: 40,
        fuseType: 'midi',
      }),
      fixtureEdge('e-dcdc-starter-ret', 'dcdc1', 'minus', 'starter1', 'minus', {
        crossSection: 16,
        length: 5,
      }),
      fixtureEdge('e-dcdc-house', 'dcdc1', 'plus', 'house1', 'plus', {
        crossSection: 25,
        length: 1,
        fuseSize: 40,
        fuseType: 'midi',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-house-dcdc-ret', 'house1', 'minus', 'dcdc1', 'minus', {
        crossSection: 25,
        length: 1,
      }),
      fixtureEdge('e-bond', 'starter1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const initialReport = verifyPlan({ nodes, edges, options: PRACTICE_OPTIONS });
    expect(
      initialReport.events.some(
        (event) =>
          event.ruleId === 'VDR-002-voltage-drop-path' &&
          event.entity.kind === 'node' &&
          event.entity.id === 'dcdc1'
      )
    ).toBe(true);
    expect(
      initialReport.events.some(
        (event) => event.ruleId === 'VDR-001-voltage-drop-edge' && event.kind === 'VIOLATION'
      )
    ).toBe(false);

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);

    // Gesunde Ausgangsleitungen bleiben strikt unberührt (kein Upgrade auf 70 mm²)
    expect(plan.edgeDiffs.find((diff) => diff.edgeId === 'e-dcdc-house')).toBeUndefined();
    expect(plan.edgeDiffs.find((diff) => diff.edgeId === 'e-house-dcdc-ret')).toBeUndefined();

    // Eingangspfad (inkl. Rückleitung) wird hochgestuft und behebt VDR-002 auf dcdc1
    const inputUpgrades = plan.edgeDiffs.filter(
      (diff) =>
        diff.edgeId === 'e-starter-bus' ||
        diff.edgeId === 'e-bus-dcdc' ||
        diff.edgeId === 'e-dcdc-starter-ret'
    );
    expect(inputUpgrades.length).toBeGreaterThan(0);
    expect(inputUpgrades.every((diff) => (diff.proposed.crossSection ?? 0) > 16)).toBe(true);
    expect(
      plan.simulatedReport.events.some(
        (event) =>
          event.ruleId === 'VDR-002-voltage-drop-path' &&
          event.entity.kind === 'node' &&
          event.entity.id === 'dcdc1'
      )
    ).toBe(false);
  });

  it('behebt VDR-002 am DC-Eingangspfad eines Ladeboosters (dcdcCharger) auch bei isoliertem DC-Ausgang', () => {
    const nodes: Node[] = [
      fixtureNode('starter1', 'battery', {
        label: 'Starterbatterie',
        role: 'starter',
        capacity: 90,
        chemistry: 'AGM',
        nominalVoltage: 12,
        internalResistance: 15,
      }),
      fixtureNode('bus1', 'busbar', { label: 'Eingangs-Verteiler', role: 'plus', rating: 250 }),
      fixtureNode('dcdc1', 'dcdcCharger', { label: 'Ladebooster 30 A', amps: 30, outputVoltageV: 12 }),
      fixtureNode('busOut', 'busbar', { label: 'Isolierte Ausgangsschiene', role: 'plus', rating: 250 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-starter-bus', 'starter1', 'plus', 'bus1', 'plus', {
        crossSection: 16,
        length: 2.5,
        fuseSize: 40,
        fuseType: 'midi',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-bus-dcdc', 'bus1', 'plus', 'dcdc1', 'plus', {
        crossSection: 16,
        length: 2.5,
        fuseSize: 40,
        fuseType: 'midi',
      }),
      fixtureEdge('e-dcdc-starter-ret', 'dcdc1', 'minus', 'starter1', 'minus', {
        crossSection: 16,
        length: 5,
      }),
      fixtureEdge('e-dcdc-out', 'dcdc1', 'plus', 'busOut', 'plus', {
        crossSection: 25,
        length: 1,
        fuseSize: 40,
        fuseType: 'midi',
      }),
      fixtureEdge('e-bond', 'starter1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const initialReport = verifyPlan({ nodes, edges, options: PRACTICE_OPTIONS });
    expect(
      initialReport.events.some(
        (event) =>
          event.ruleId === 'VDR-002-voltage-drop-path' &&
          event.entity.kind === 'node' &&
          event.entity.id === 'dcdc1'
      )
    ).toBe(true);
    expect(
      initialReport.events.some(
        (event) => event.ruleId === 'VDR-001-voltage-drop-edge' && event.kind === 'VIOLATION'
      )
    ).toBe(false);

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);

    // Isolierter Ausgang darf den Eingangspfad nicht mit 0-%-Pfad verdecken -> nicht-leere Eingangs-Diffs
    expect(plan.edgeDiffs.length).toBeGreaterThan(0);
    expect(plan.edgeDiffs.find((diff) => diff.edgeId === 'e-dcdc-out')).toBeUndefined();
    const inputUpgrades = plan.edgeDiffs.filter(
      (diff) =>
        diff.edgeId === 'e-starter-bus' ||
        diff.edgeId === 'e-bus-dcdc' ||
        diff.edgeId === 'e-dcdc-starter-ret'
    );
    expect(inputUpgrades.length).toBeGreaterThan(0);
    expect(inputUpgrades.every((diff) => (diff.proposed.crossSection ?? 0) > 16)).toBe(true);
    expect(
      plan.simulatedReport.events.some(
        (event) =>
          event.ruleId === 'VDR-002-voltage-drop-path' &&
          event.entity.kind === 'node' &&
          event.entity.id === 'dcdc1'
      )
    ).toBe(false);
  });

  it('blockiert 32-V-ATO-Sicherung auf einer 48-V-Nebeninsel trotz 12,8-V-Hausbatterie (I_b > I_n und I_n > I_z)', () => {
    const nodes: Node[] = [
      fixtureNode('house12', 'battery', {
        label: '12V Hausbatterie',
        role: 'house',
        nominalVoltage: 12.8,
        capacity: 200,
        chemistry: 'LiFePO4',
        internalResistance: 5,
      }),
      fixtureNode('dcdc', 'dcdcCharger', {
        label: 'DC-DC 12/48',
        amps: 10,
        efficiency: 0.9,
      }),
      fixtureNode('aux48', 'battery', {
        label: '48V Nebenbank',
        role: 'starter',
        nominalVoltage: 51.2,
        capacity: 100,
        chemistry: 'LiFePO4',
        internalResistance: 12,
      }),
      fixtureNode('load48a', 'consumer', { label: '48V Last A', watts: 768, hours: 1 }),
      fixtureNode('load48b', 'consumer', { label: '48V Last B', watts: 240, hours: 1 }),
    ];
    // 12,8-V-Hausbank (systemVoltageV = 12,8 V) + galvanisch über DC-DC getrennte 51,2-V-Insel:
    // - e-48v-ib: 768 W @ 51,2 V ≈ 15 A auf 6 mm² mit 10-A-ATO (I_b > I_n)
    // - e-48v-in: 240 W @ 51,2 V ≈ 4,7 A auf 2,5 mm² mit 30-A-ATO (I_n > I_z)
    const edges: PlanEdge[] = [
      fixtureEdge('e-house-dcdc-p', 'house12', 'plus', 'dcdc', 'plus', {
        crossSection: 16,
        length: 1,
        fuseSize: 60,
        fuseType: 'midi',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-house-dcdc-m', 'house12', 'minus', 'dcdc', 'minus', {
        crossSection: 16,
        length: 1,
      }),
      fixtureEdge('e-dcdc-aux-p', 'dcdc', 'plus', 'aux48', 'plus', {
        crossSection: 6,
        length: 1,
        fuseSize: 30,
        fuseType: 'mrbf',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-dcdc-aux-m', 'dcdc', 'minus', 'aux48', 'minus', {
        crossSection: 6,
        length: 1,
      }),
      fixtureEdge('e-48v-ib', 'aux48', 'plus', 'load48a', 'plus', {
        crossSection: 6,
        length: 1,
        fuseSize: 10,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-48v-ib-m', 'aux48', 'minus', 'load48a', 'minus', {
        crossSection: 6,
        length: 1,
      }),
      fixtureEdge('e-48v-in', 'aux48', 'plus', 'load48b', 'plus', {
        crossSection: 2.5,
        length: 1,
        fuseSize: 30,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-48v-in-m', 'aux48', 'minus', 'load48b', 'minus', {
        crossSection: 2.5,
        length: 1,
      }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);

    expect(plan.converged).toBe(false);
    expect(plan.edgeDiffs.find((d) => d.edgeId === 'e-48v-ib')?.proposed.fuseSize).toBeUndefined();
    expect(plan.edgeDiffs.find((d) => d.edgeId === 'e-48v-in')?.proposed.fuseSize).toBeUndefined();
    expect(plan.edgeDiffs.find((d) => d.edgeId === 'e-48v-in')?.proposed.crossSection).toBeUndefined();

    const manualIb = plan.remainingManualItems.find(
      (item) => item.ruleId === 'AMP-001-ib-in-iz' && item.entityId === 'e-48v-ib'
    );
    expect(manualIb?.remedy).toContain('32 V');
    expect(manualIb?.remedy).toContain('MRBF');

    const manualIn = plan.remainingManualItems.find(
      (item) => item.ruleId === 'AMP-001-ib-in-iz' && item.entityId === 'e-48v-in'
    );
    expect(manualIn?.remedy).toContain('32 V');
    expect(manualIn?.remedy).toContain('MRBF');
  });

  it('patcht gültige 32-V-ATO-Sicherung auf der 12-V-Starterinsel in einem 51,2-V-Hausplan', () => {
    const nodes: Node[] = [
      fixtureNode('starter12', 'battery', {
        label: 'Starterbatterie',
        role: 'starter',
        nominalVoltage: 12,
        capacity: 80,
        chemistry: 'AGM',
        internalResistance: 8,
      }),
      fixtureNode('dcdc', 'dcdcCharger', {
        label: 'Orion-Tr Smart 12/48',
        amps: 10,
        efficiency: 0.87,
      }),
      fixtureNode('house48', 'battery', {
        label: '48V Aufbaubank',
        role: 'house',
        nominalVoltage: 51.2,
        capacity: 100,
        chemistry: 'LiFePO4',
        internalResistance: 12,
      }),
      fixtureNode('radio', 'consumer', { label: 'Radio', watts: 120, hours: 2 }),
      fixtureNode('house-load', 'consumer', { label: '48V Last', watts: 240, hours: 2 }),
    ];
    // 51,2-V-Hausplan (systemVoltageV = 51,2 V) mit 12-V-Starterinsel:
    // Radio 120 W @ 12 V = 10 A auf 2,5 mm² (I_z = 16,1 A) mit 5-A-ATO (I_b > I_n).
    const edges: PlanEdge[] = [
      fixtureEdge('e-starter-dcdc-p', 'starter12', 'plus', 'dcdc', 'plus', {
        crossSection: 16,
        length: 1,
        fuseSize: 60,
        fuseType: 'midi',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-starter-dcdc-m', 'starter12', 'minus', 'dcdc', 'minus', {
        crossSection: 16,
        length: 1,
      }),
      fixtureEdge('e-starter-radio-p', 'starter12', 'plus', 'radio', 'plus', {
        crossSection: 2.5,
        length: 1,
        fuseSize: 5,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-starter-radio-m', 'starter12', 'minus', 'radio', 'minus', {
        crossSection: 2.5,
        length: 1,
      }),
      fixtureEdge('e-dcdc-house-p', 'dcdc', 'plus', 'house48', 'plus', {
        crossSection: 10,
        length: 1,
        fuseSize: 30,
        fuseType: 'mrbf',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-dcdc-house-m', 'dcdc', 'minus', 'house48', 'minus', {
        crossSection: 10,
        length: 1,
      }),
      fixtureEdge('e-house-load-p', 'house48', 'plus', 'house-load', 'plus', {
        crossSection: 10,
        length: 1,
        fuseSize: 30,
        fuseType: 'mrbf',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-house-load-m', 'house48', 'minus', 'house-load', 'minus', {
        crossSection: 10,
        length: 1,
      }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const radioDiff = plan.edgeDiffs.find((d) => d.edgeId === 'e-starter-radio-p');

    expect(radioDiff).toBeDefined();
    expect(radioDiff?.proposed.fuseSize).toBeGreaterThanOrEqual(10);
    expect(radioDiff?.proposed.fuseSize).toBeLessThanOrEqual(16);
    expect(
      plan.simulatedReport.events.filter(
        (event) =>
          event.kind === 'VIOLATION' &&
          event.ruleId === 'AMP-001-ib-in-iz' &&
          event.entity.id === 'e-starter-radio-p'
      )
    ).toEqual([]);
  });

  it('blockiert Sicherungsanpassung auf batterieloser DC-DC-Ausgangsinsel ohne outputVoltageV mit Klartext-Hinweis (Regel M)', () => {
    const nodes: Node[] = [
      fixtureNode('house48', 'battery', {
        label: '48V Aufbaubank',
        role: 'house',
        nominalVoltage: 51.2,
        capacity: 100,
        chemistry: 'LiFePO4',
        internalResistance: 12,
      }),
      fixtureNode('dcdc', 'dcdcCharger', {
        label: 'Orion 48/12-30',
        amps: 30,
        efficiency: 90,
      }),
      fixtureNode('load', 'consumer', { label: '12V Last', amps: 20, hours: 2 }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('in_p', 'house48', 'plus', 'dcdc', 'dc_in_plus', {
        crossSection: 6,
        length: 1.5,
        fuseSize: 20,
        fuseBreakingCapacity: 20_000,
        fuseMaxVoltageV: 160,
        fuseOffset: 0.1,
      }),
      fixtureEdge('in_m', 'house48', 'minus', 'dcdc', 'dc_in_minus', {
        crossSection: 6,
        length: 1.5,
      }),
      fixtureEdge('out_p', 'dcdc', 'dc_out_plus', 'load', 'plus', {
        crossSection: 4,
        length: 2,
        fuseSize: 10,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('out_m', 'dcdc', 'dc_out_minus', 'load', 'minus', {
        crossSection: 4,
        length: 2,
      }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const outDiff = plan.edgeDiffs.find((d) => d.edgeId === 'out_p');
    expect(outDiff?.proposed.fuseSize).toBeUndefined();
    const manual = plan.remainingManualItems.find(
      (item) => item.ruleId === 'AMP-001-ib-in-iz' && item.entityId === 'out_p'
    );
    expect(manual).toBeDefined();
    expect(manual?.remedy).toContain('Ausgangsspannung des DC-DC-Wandlers fehlt');
  });

  it.each([
    { fuseType: 'mega' as const, initialOverFuse: 40, minCurrentA: 40 },
    { fuseType: 'midi' as const, initialOverFuse: 30, minCurrentA: 30 },
    { fuseType: 'mrbf' as const, initialOverFuse: 30, minCurrentA: 30 },
    { fuseType: 'classT' as const, initialOverFuse: 100, minCurrentA: 100 },
  ])(
    'schlägt bei 12 V / 120 W / 2,5 mm² niemals eine 10-A-Sicherung für $fuseType vor und meldet keine Scheinkonvergenz',
    ({ fuseType, initialOverFuse, minCurrentA }) => {
      const makePlan = (fuseSize: number) => {
        const nodes: Node[] = [
          houseBattery('bat1', 200, 15),
          fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 4 }),
          fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
        ];
        const edges: PlanEdge[] = [
          fixtureEdge('e-branch', 'bat1', 'plus', 'load1', 'plus', {
            crossSection: 2.5,
            length: 1,
            fuseSize,
            fuseType,
            fuseOffset: 0.1,
          }),
          fixtureEdge('e-branch-m', 'bat1', 'minus', 'load1', 'minus', {
            crossSection: 2.5,
            length: 1,
          }),
          fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
        ];
        return computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
      };

      // Fall A: I_n > I_z (z. B. 40-A-MEGA auf 2,5 mm² mit I_z = 16,1 A)
      const planOver = makePlan(initialOverFuse);
      const diffOver = planOver.edgeDiffs.find((d) => d.edgeId === 'e-branch');
      expect(diffOver?.proposed.fuseSize).toBeUndefined();
      expect(planOver.converged).toBe(false);
      const manualOver = planOver.remainingManualItems.find(
        (item) => item.ruleId === 'AMP-001-ib-in-iz' && item.entityId === 'e-branch'
      );
      expect(manualOver).toBeDefined();
      expect(manualOver?.remedy).toContain(`${minCurrentA} A`);

      // Fall B: I_b > I_n (z. B. 5-A-Wert unterhalb von minCurrentA)
      const planUnder = makePlan(5);
      const diffUnder = planUnder.edgeDiffs.find((d) => d.edgeId === 'e-branch');
      expect(diffUnder?.proposed.fuseSize).toBeUndefined();
      expect(planUnder.converged).toBe(false);
      const manualUnder = planUnder.remainingManualItems.find(
        (item) => item.ruleId === 'AMP-001-ib-in-iz' && item.entityId === 'e-branch'
      );
      expect(manualUnder).toBeDefined();
      expect(manualUnder?.remedy).toContain(`${minCurrentA} A`);
    }
  );

  it('blockiert Sicherungs-Patches bei voltage-conflict und unassigned-bank-topology und meldet manuellen Prüfbedarf (Regel M)', () => {
    const buildAmbiguousIsland = (mode: 'voltage-conflict' | 'unassigned-bank-topology') => {
      const b1Data =
        mode === 'voltage-conflict'
          ? {
              label: '12V Bank',
              role: 'house',
              nominalVoltage: 12.8,
              capacity: 100,
              chemistry: 'LiFePO4',
              bankId: 'bank-mixed',
              bankTopology: 'parallel',
            }
          : {
              label: 'Haus 1',
              role: 'house',
              nominalVoltage: 12.8,
              capacity: 100,
              chemistry: 'LiFePO4',
            };
      const b2Data =
        mode === 'voltage-conflict'
          ? {
              label: '24V Bank',
              role: 'house',
              nominalVoltage: 25.6,
              capacity: 100,
              chemistry: 'LiFePO4',
              bankId: 'bank-mixed',
              bankTopology: 'parallel',
            }
          : {
              label: 'Haus 2',
              role: 'house',
              nominalVoltage: 12.8,
              capacity: 100,
              chemistry: 'LiFePO4',
            };

      const nodes: Node[] = [
        fixtureNode('b1', 'battery', b1Data),
        fixtureNode('b2', 'battery', b2Data),
        fixtureNode('bus', 'busbar', { label: 'Plus-Schiene', role: 'plus', rating: 200 }),
        // Expliziter Betriebsstrom (amps: 15), damit AMP-001 I_b > I_n trotz ungelöster Inselspannung feuert
        fixtureNode('load', 'consumer', { label: 'Verbraucher', amps: 15, hours: 1 }),
      ];
      const edges: PlanEdge[] = [
        fixtureEdge('e-b1', 'b1', 'plus', 'bus', 'plus', {
          crossSection: 16,
          length: 0.5,
          fuseSize: 60,
          fuseType: 'classT',
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-b2', 'b2', 'plus', 'bus', 'plus', {
          crossSection: 16,
          length: 0.5,
          fuseSize: 60,
          fuseType: 'classT',
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-load', 'bus', 'plus', 'load', 'plus', {
          crossSection: 6,
          length: 1,
          fuseSize: 10,
          fuseType: 'ato',
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-load-m', 'load', 'minus', 'b1', 'minus', { crossSection: 6, length: 1 }),
      ];
      return computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    };

    const conflictPlan = buildAmbiguousIsland('voltage-conflict');
    expect(conflictPlan.converged).toBe(false);
    expect(conflictPlan.edgeDiffs.find((d) => d.edgeId === 'e-load')?.proposed.fuseSize).toBeUndefined();
    const conflictManual = conflictPlan.remainingManualItems.find(
      (item) => item.ruleId === 'AMP-001-ib-in-iz' && item.entityId === 'e-load'
    );
    expect(conflictManual?.remedy).toContain('Spannungskonflikt');

    const unassignedPlan = buildAmbiguousIsland('unassigned-bank-topology');
    expect(unassignedPlan.converged).toBe(false);
    expect(unassignedPlan.edgeDiffs.find((d) => d.edgeId === 'e-load')?.proposed.fuseSize).toBeUndefined();
    const unassignedManual = unassignedPlan.remainingManualItems.find(
      (item) => item.ruleId === 'AMP-001-ib-in-iz' && item.entityId === 'e-load'
    );
    expect(unassignedManual?.remedy).toContain('Banktopologie');
  });

  it('projiziert manufacturerIzA bei Kandidaten-Querschnitten in AutoFix nicht auf dünne Normstufen', () => {
    // 100 A Last auf 2,5 mm² mit Datenblatt-I_z = 150 A und zu kleiner Sicherung (10 A, ATO bis 40 A):
    // Ohne Eingrenzung würde smallestVdeCrossSectionForCurrent 4 mm² (mit projiziertem I_z = 150 A)
    // als ausreichend bewerten. Mit Tabellen-I_z für Kandidaten wird 4 mm² abgelehnt.
    const nodes: Node[] = [
      houseBattery('bat1', 200, 15),
      fixtureNode('load-hi', 'consumer', { label: 'Wechselrichter-Last', amps: 100, hours: 1 }),
      fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-hi', 'bat1', 'plus', 'load-hi', 'plus', {
        crossSection: 2.5,
        length: 0.2,
        fuseSize: 160,
        fuseType: 'mega',
        fuseOffset: 0.1,
        installationCondition: 'datasheet',
        manufacturerIzA: 150,
      }),
      fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 70, length: 0.5 }),
      fixtureEdge('e-shunt-hi', 'shunt1', 'minus', 'load-hi', 'minus', { crossSection: 70, length: 0.2 }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const diff = plan.edgeDiffs.find((d) => d.edgeId === 'e-hi');
    // Falls AutoFix den Querschnitt anhebt, darf es niemals auf 4 mm² oder einen zu kleinen
    // Querschnitt unterhalb des VDE-Tabellenwerts (für 160 A mindestens 120 mm²) gehen.
    if (diff?.proposed.crossSection !== undefined) {
      expect(diff.proposed.crossSection).toBeGreaterThanOrEqual(120);
    }
  });

  it('behandelt Kanten ohne fuseType mit explizitem fuseMaxVoltageV-Limit sowie ungetypte Standard-Sicherungsreihe', () => {
    // 1) 48-V-Plan ohne fuseType, aber mit fuseMaxVoltageV: 32 -> voltage-exceeded mit generischem Label
    const nodes48: Node[] = [
      fixtureNode('b48', 'battery', {
        label: '48V Bat',
        role: 'house',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 51.2,
      }),
      fixtureNode('l48', 'consumer', { label: 'Last', watts: 960, hours: 1 }),
    ];
    const edges48: PlanEdge[] = [
      fixtureEdge('e48p', 'b48', 'plus', 'l48', 'plus', {
        crossSection: 1.5,
        length: 1,
        fuseSize: 10,
        fuseMaxVoltageV: 32,
      }),
      fixtureEdge('e48m', 'l48', 'minus', 'b48', 'minus', { crossSection: 1.5, length: 1 }),
    ];
    const plan48 = computeAutoFixPlan(nodes48, edges48, PRACTICE_OPTIONS);
    expect(plan48.edgeDiffs.some((d) => d.edgeId === 'e48p' && d.patch.fuseSize !== undefined)).toBe(false);

    // 2) 12-V-Plan ohne fuseType mit unterdimensioniertem Kabel + Sicherung -> nutzt STANDARD_FUSE_SIZES
    const nodes12: Node[] = [
      fixtureNode('b12', 'battery', {
        label: '12V Bat',
        role: 'house',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      fixtureNode('l12', 'consumer', { label: 'Last', watts: 240, hours: 1 }),
    ];
    const edges12: PlanEdge[] = [
      fixtureEdge('e12p', 'b12', 'plus', 'l12', 'plus', {
        crossSection: 1.5,
        length: 1,
        fuseSize: 10,
      }),
      fixtureEdge('e12m', 'l12', 'minus', 'b12', 'minus', { crossSection: 1.5, length: 1 }),
    ];
    const plan12 = computeAutoFixPlan(nodes12, edges12, PRACTICE_OPTIONS);
    const diff12 = plan12.edgeDiffs.find((d) => d.edgeId === 'e12p');
    expect(diff12?.patch.fuseSize).toBeGreaterThanOrEqual(20);
  });

  it('hebt Shunt-geführte und Split-Busbar-Rückleiter über den gemeinsamen DC-Rückleiter-Resolver symmetrisch an', () => {
    const nodes: Node[] = [
      houseBattery('bat', 200, 15),
      fixtureNode('sw', 'mainSwitch', { label: 'Hauptschalter', rating: 250 }),
      fixtureNode('shunt', 'shunt', { label: 'Smart Shunt', rating: 500 }),
      fixtureNode('busP', 'busbar', { label: 'Plus-Schiene', role: 'plus', rating: 400 }),
      fixtureNode('busM', 'busbar', { label: 'Minus-Schiene', role: 'minus', rating: 400 }),
      fixtureNode('load', 'consumer', { label: 'Kühlbox', watts: 60, hours: 4 }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-bat-sw', 'bat', 'plus', 'sw', 'plus', {
        crossSection: 50,
        length: 0.4,
        fuseSize: 80,
        fuseType: 'mega',
        i2A: 120,
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-sw-busP', 'sw', 'plus', 'busP', 'plus', {
        crossSection: 50,
        length: 0.4,
      }),
      fixtureEdge('e-bat-shunt', 'bat', 'minus', 'shunt', 'minus', {
        crossSection: 1.5,
        length: 0.4,
      }),
      fixtureEdge('e-shunt-busM', 'shunt', 'minus', 'busM', 'minus', {
        crossSection: 1.5,
        length: 0.4,
      }),
      fixtureEdge('e-busP-load', 'busP', 'plus', 'load', 'plus', {
        crossSection: 4,
        length: 1.5,
        fuseSize: 10,
        fuseType: 'ato',
      }),
      fixtureEdge('e-busM-load', 'busM', 'minus', 'load', 'minus', {
        crossSection: 4,
        length: 1.5,
      }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const batShuntDiff = plan.edgeDiffs.find((d) => d.edgeId === 'e-bat-shunt');
    const shuntBusDiff = plan.edgeDiffs.find((d) => d.edgeId === 'e-shunt-busM');
    expect(batShuntDiff?.proposed.crossSection).toBeGreaterThanOrEqual(50);
    expect(shuntBusDiff?.proposed.crossSection).toBeGreaterThanOrEqual(50);
  });

  it('Szenario 1: verwirft veraltetes Datenblatt-Iz bei Querschnittsänderung und konvergiert ohne 70-mm²-Eskalation oder AMP-004', () => {
    const nodes: Node[] = [
      houseBattery('bat', 100, 15),
      fixtureNode('load', 'consumer', { label: 'Heizlüfter', watts: 384, hours: 1 }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-plus', 'bat', 'plus', 'load', 'plus', {
        crossSection: 2.5,
        length: 0.5,
        fuseSize: 40,
        fuseType: 'midi',
        fuseOffset: 0.15,
        installationCondition: 'datasheet',
        manufacturerIzA: 15,
      }),
      fixtureEdge('e-minus', 'load', 'minus', 'bat', 'minus', {
        crossSection: 2.5,
        length: 0.5,
      }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    expect(plan.converged).toBe(true);
    expect(plan.passesExecuted).toBe(1);

    const plusDiff = plan.edgeDiffs.find((d) => d.edgeId === 'e-plus');
    expect(plusDiff).toBeDefined();
    expect(plusDiff!.proposed.crossSection).toBeGreaterThan(2.5);
    expect(plusDiff!.proposed.crossSection).toBeLessThan(70);
    expect(
      plusDiff!.reasons.some((reason) => reason.includes('Datenblatt-Strombelastbarkeit wurde zurückgesetzt'))
    ).toBe(true);

    const amp001After = plan.simulatedReport.events.filter(
      (event) => event.kind === 'VIOLATION' && event.ruleId === 'AMP-001-ib-in-iz'
    );
    const amp004After = plan.simulatedReport.events.filter(
      (event) => event.kind === 'VIOLATION' && event.ruleId === 'AMP-004-breaking-capacity'
    );
    expect(amp001After).toHaveLength(0);
    expect(amp004After).toHaveLength(0);

    // simulateAutoFixSelection liefert dasselbe konvergente Ergebnis ohne verwaistes datasheet
    const selectedIds = new Set(plan.edgeDiffs.map((diff) => diff.edgeId));
    const selectionSim = simulateAutoFixSelection(
      nodes,
      edges,
      plan.edgeDiffs,
      selectedIds,
      PRACTICE_OPTIONS
    );
    expect(selectionSim.simulatedSummary).toEqual(plan.simulatedSummary);
    expect(
      selectionSim.simulatedReport.events.filter(
        (event) => event.kind === 'VIOLATION' && event.ruleId === 'AMP-001-ib-in-iz'
      )
    ).toHaveLength(0);
  });

  it('behält custom-Umweltbedingungen (ambientC) bei, wenn AutoFix manufacturerIzA verwirft', () => {
    const nodes: Node[] = [
      houseBattery('bat', 100, 15),
      fixtureNode('load', 'consumer', { label: 'Pumpe', watts: 240, hours: 1 }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-plus', 'bat', 'plus', 'load', 'plus', {
        crossSection: 2.5,
        length: 0.5,
        fuseSize: 25,
        fuseType: 'ato',
        fuseOffset: 0.15,
        installationCondition: 'custom',
        ambientC: 60,
        manufacturerIzA: 15,
      }),
      fixtureEdge('e-minus', 'load', 'minus', 'bat', 'minus', {
        crossSection: 2.5,
        length: 0.5,
      }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    expect(plan.converged).toBe(true);
    const plusDiff = plan.edgeDiffs.find((d) => d.edgeId === 'e-plus');
    expect(plusDiff).toBeDefined();
    // Bei 60 °C / PVC (f₁ = 0,5) braucht 25 A mindestens 16 mm² (76 × 0,5 = 38 A; 10 mm² wären 28,5 A ≥ 25 A → ≥ 10 mm²)
    expect(plusDiff!.proposed.crossSection).toBeGreaterThanOrEqual(10);
    expect(
      plusDiff!.reasons.some((reason) => reason.includes('Datenblatt-Strombelastbarkeit wurde zurückgesetzt'))
    ).toBe(true);
  });

  it('behebt VDR-002 auf dem überbudgetierten Wechselrichter-AC-Zweig am Umschalter trotz kurzem Landstrom-Zweig', () => {
    const nodes: Node[] = [
      fixtureNode('bat1', 'battery', {
        label: 'Aufbaubatterie',
        role: 'house',
        nominalVoltage: 12.8,
        capacity: 200,
        chemistry: 'LiFePO4',
        internalResistance: 5,
      }),
      fixtureNode('shore1', 'shorePower', { label: 'Landstrom', systemForm: 'TN-S' }),
      fixtureNode('inv1', 'inverter', {
        label: 'Wechselrichter',
        continuousPower: 3000,
        efficiency: 90,
      }),
      fixtureNode('ats1', 'transferSwitch', { label: 'Umschalter', interlocked: true }),
      fixtureNode('acLoad', 'consumer230v', { label: 'Steckdose', watts: 2300 }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-bat-inv-pos', 'bat1', 'plus', 'inv1', 'plus', {
        crossSection: 70,
        length: 0.6,
        fuseSize: 250,
        fuseType: 'mega',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-bat-inv-neg', 'inv1', 'minus', 'bat1', 'minus', {
        crossSection: 70,
        length: 0.6,
      }),
      fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
        edgeDomain: 'AC_230V',
        crossSection: 4,
        length: 1,
        fuseSize: 16,
        acProtection: { kind: 'rcbo', residualType: 'A', characteristic: 'B', poles: 2 },
      }),
      fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
        edgeDomain: 'AC_230V',
        crossSection: 1.5,
        length: 12,
        fuseSize: 16,
        acProtection: { characteristic: 'B', poles: 2 },
      }),
      fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'acLoad', 'plus', {
        edgeDomain: 'AC_230V',
        crossSection: 1.5,
        length: 8,
        fuseSize: 16,
        acProtection: { characteristic: 'B', poles: 2 },
      }),
    ];

    const initialReport = verifyPlan({ nodes, edges, options: PRACTICE_OPTIONS });
    const initialVdr2 = initialReport.events.filter(
      (event) =>
        event.ruleId === 'VDR-002-voltage-drop-path' &&
        event.entity.kind === 'node' &&
        event.entity.id === 'acLoad'
    );
    expect(initialVdr2).toHaveLength(1);
    expect(initialVdr2[0]?.counterexample?.[0]).toBe('Wechselrichter');

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    expect(plan.edgeDiffs.find((diff) => diff.edgeId === 'e-shore-ats')).toBeUndefined();
    const invFeederDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-inv-ats');
    expect(invFeederDiff?.proposed.crossSection).toBeGreaterThan(1.5);
    expect(
      plan.simulatedReport.events.some(
        (event) =>
          event.ruleId === 'VDR-002-voltage-drop-path' &&
          event.entity.kind === 'node' &&
          event.entity.id === 'acLoad'
      )
    ).toBe(false);
  });

  it('erzwingt die PV-Sicherungsuntergrenze (1,5625 × Isc) bei AMP-001 I_n > I_z und vergrößert das Kabel statt die 30-A-Sicherung unter Isc zu senken', () => {
    // 200 W Modul (Voc = 22 V, Vmp = 18 V, Isc = 12 A → PV-Untergrenze = 18,75 A).
    // 1,5 mm² (I_z = 11,55 A) mit 30-A-Sicherung: I_b ≈ 11,11 A ≤ I_z < I_n = 30 A.
    // Ohne PV-Floor würde AutoFix die 30-A-Sicherung auf 10 A (< Isc) absenken.
    const nodes: Node[] = [
      houseBattery('bat1', 200, 15),
      fixtureNode('pv1', 'solar', { label: 'PV 200W', watts: 200, vmp: 18, voc: 22, isc: 12 }),
      fixtureNode('mppt1', 'mpptController', { label: 'MPPT 100/30', amps: 30, maxPvVoltage: 100 }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-pv-p', 'pv1', 'plus', 'mppt1', 'plus', {
        edgeDomain: 'Solar',
        crossSection: 1.5,
        length: 1,
        fuseSize: 30,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-pv-m', 'mppt1', 'minus', 'pv1', 'minus', {
        edgeDomain: 'Solar',
        crossSection: 1.5,
        length: 1,
      }),
      fixtureEdge('e-bat-p', 'mppt1', 'out', 'bat1', 'plus', {
        crossSection: 10,
        length: 1,
        fuseSize: 40,
        fuseType: 'midi',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-bat-m', 'bat1', 'minus', 'mppt1', 'minus', {
        crossSection: 10,
        length: 1,
      }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const pvPlusDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-pv-p');
    const pvMinusDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-pv-m');

    expect(pvPlusDiff).toBeDefined();
    expect(pvPlusDiff?.proposed.fuseSize).toBeUndefined();
    expect(pvPlusDiff?.proposed.crossSection).toBeGreaterThanOrEqual(10);
    expect(pvMinusDiff?.proposed.crossSection).toBeGreaterThanOrEqual(10);
    expect(
      plan.simulatedReport.events.filter(
        (event) =>
          event.kind === 'VIOLATION' && event.ruleId === 'AMP-001-ib-in-iz' && event.entity.id === 'e-pv-p'
      )
    ).toEqual([]);
  });

  it('senkt eine überdimensionierte PV-Sicherung bei AMP-001 I_n > I_z auf 20 A ab, wenn I_z die 18,75-A-Untergrenze zulässt', () => {
    // 200 W Modul (Isc = 12 A → PV-Untergrenze = 18,75 A) auf 4 mm² (I_z = 21 A) mit 30-A-Sicherung.
    // 20 A liegt im gültigen Koordinationsfenster [18,75 A; 21 A].
    const nodes: Node[] = [
      houseBattery('bat1', 200, 15),
      fixtureNode('pv1', 'solar', { label: 'PV 200W', watts: 200, vmp: 18, voc: 22, isc: 12 }),
      fixtureNode('mppt1', 'mpptController', { label: 'MPPT 100/30', amps: 30, maxPvVoltage: 100 }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-pv-p', 'pv1', 'plus', 'mppt1', 'plus', {
        edgeDomain: 'Solar',
        crossSection: 4,
        length: 1,
        fuseSize: 30,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-pv-m', 'mppt1', 'minus', 'pv1', 'minus', {
        edgeDomain: 'Solar',
        crossSection: 4,
        length: 1,
      }),
      fixtureEdge('e-bat-p', 'mppt1', 'out', 'bat1', 'plus', {
        crossSection: 10,
        length: 1,
        fuseSize: 40,
        fuseType: 'midi',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-bat-m', 'bat1', 'minus', 'mppt1', 'minus', {
        crossSection: 10,
        length: 1,
      }),
    ];

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    const pvPlusDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-pv-p');

    expect(pvPlusDiff).toBeDefined();
    expect(pvPlusDiff?.proposed.fuseSize).toBe(20);
    expect(pvPlusDiff?.proposed.crossSection).toBeUndefined();
    expect(
      plan.simulatedReport.events.filter(
        (event) =>
          event.kind === 'VIOLATION' && event.ruleId === 'AMP-001-ib-in-iz' && event.entity.id === 'e-pv-p'
      )
    ).toEqual([]);
  });

  it('hebt eine zu kleine 5-A-PV-Sicherung bei AMP-001 I_b > I_n mindestens auf 20 A (≥ 1,5625 × Isc) an', () => {
    const buildPlan = (crossSection: number) => {
      const nodes: Node[] = [
        houseBattery('bat1', 200, 15),
        fixtureNode('pv1', 'solar', { label: 'PV 200W', watts: 200, vmp: 18, voc: 22, isc: 12 }),
        fixtureNode('mppt1', 'mpptController', { label: 'MPPT 100/30', amps: 30, maxPvVoltage: 100 }),
      ];
      const edges: PlanEdge[] = [
        fixtureEdge('e-pv-p', 'pv1', 'plus', 'mppt1', 'plus', {
          edgeDomain: 'Solar',
          crossSection,
          length: 1,
          fuseSize: 5,
          fuseType: 'ato',
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-pv-m', 'mppt1', 'minus', 'pv1', 'minus', {
          edgeDomain: 'Solar',
          crossSection,
          length: 1,
        }),
        fixtureEdge('e-bat-p', 'mppt1', 'out', 'bat1', 'plus', {
          crossSection: 10,
          length: 1,
          fuseSize: 40,
          fuseType: 'midi',
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-bat-m', 'bat1', 'minus', 'mppt1', 'minus', {
          crossSection: 10,
          length: 1,
        }),
      ];
      return computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    };

    // Fall A: 4 mm² (I_z = 21 A) erlaubt direktes Anheben auf 20 A (nicht nur 15 A für I_b = 11,1 A)
    const planAdequateCable = buildPlan(4);
    const diffA = planAdequateCable.edgeDiffs.find((diff) => diff.edgeId === 'e-pv-p');
    expect(diffA).toBeDefined();
    expect(diffA?.proposed.fuseSize).toBe(20);
    expect(diffA?.proposed.crossSection).toBeUndefined();
    expect(diffA?.reasons.some((reason) => reason.includes('1,5625 × Isc'))).toBe(true);

    // Fall B: 1,5 mm² (I_z = 11,55 A) hebt Kabel + Rückleiter + Sicherung gemeinsam an
    const planThinCable = buildPlan(1.5);
    const diffB = planThinCable.edgeDiffs.find((diff) => diff.edgeId === 'e-pv-p');
    const diffBReturn = planThinCable.edgeDiffs.find((diff) => diff.edgeId === 'e-pv-m');
    expect(diffB).toBeDefined();
    expect(diffB?.proposed.fuseSize).toBe(20);
    expect(diffB?.proposed.crossSection).toBeGreaterThanOrEqual(4);
    expect(diffBReturn?.proposed.crossSection).toBeGreaterThanOrEqual(4);
    expect(diffB?.reasons.some((reason) => reason.includes('1,5625 × Isc'))).toBe(true);
  });

  it('nutzt auf einer 2-String-Parallel-Sammelleitung die summierte Isc-Untergrenze (37,5 A) statt die Sicherung auf 25 A abzusenken', () => {
    // 2× 200 W parallel (je Isc = 12 A → Σ Isc = 24 A → PV-Untergrenze = 37,5 A → min. 40 A).
    const buildCombinerPlan = (combinerCrossSection: number) => {
      const nodes: Node[] = [
        houseBattery('bat1', 200, 15),
        fixtureNode('pv1', 'solar', { label: 'PV 1', watts: 200, vmp: 18, voc: 22, isc: 12 }),
        fixtureNode('pv2', 'solar', { label: 'PV 2', watts: 200, vmp: 18, voc: 22, isc: 12 }),
        fixtureNode('busP', 'busbar', { label: 'PV Plus', role: 'plus', rating: 100 }),
        fixtureNode('busM', 'busbar', { label: 'PV Minus', role: 'minus', rating: 100 }),
        fixtureNode('mppt1', 'mpptController', { label: 'MPPT 100/50', amps: 50, maxPvVoltage: 100 }),
      ];
      const edges: PlanEdge[] = [
        fixtureEdge('e-pv1-p', 'pv1', 'plus', 'busP', 'plus', {
          edgeDomain: 'Solar',
          crossSection: 4,
          length: 1,
          fuseSize: 20,
          fuseType: 'ato',
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-pv1-m', 'busM', 'minus', 'pv1', 'minus', {
          edgeDomain: 'Solar',
          crossSection: 4,
          length: 1,
        }),
        fixtureEdge('e-pv2-p', 'pv2', 'plus', 'busP', 'plus', {
          edgeDomain: 'Solar',
          crossSection: 4,
          length: 1,
          fuseSize: 20,
          fuseType: 'ato',
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-pv2-m', 'busM', 'minus', 'pv2', 'minus', {
          edgeDomain: 'Solar',
          crossSection: 4,
          length: 1,
        }),
        fixtureEdge('e-comb-p', 'busP', 'plus', 'mppt1', 'plus', {
          edgeDomain: 'Solar',
          crossSection: combinerCrossSection,
          length: 1,
          fuseSize: 50,
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-comb-m', 'mppt1', 'minus', 'busM', 'minus', {
          edgeDomain: 'Solar',
          crossSection: combinerCrossSection,
          length: 1,
        }),
        fixtureEdge('e-bat-p', 'mppt1', 'out', 'bat1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 60,
          fuseType: 'midi',
          fuseOffset: 0.1,
        }),
        fixtureEdge('e-bat-m', 'bat1', 'minus', 'mppt1', 'minus', {
          crossSection: 16,
          length: 1,
        }),
      ];
      return computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    };

    // Fall A: 6 mm² (I_z = 26,6 A < 37,5 A) → darf 50 A nicht auf 25 A senken, sondern hebt Querschnitt auf ≥ 16 mm² an
    const planThin = buildCombinerPlan(6);
    const combThinDiff = planThin.edgeDiffs.find((diff) => diff.edgeId === 'e-comb-p');
    expect(combThinDiff).toBeDefined();
    expect(combThinDiff?.proposed.fuseSize).toBeUndefined();
    expect(combThinDiff?.proposed.crossSection).toBeGreaterThanOrEqual(16);
    expect(
      planThin.simulatedReport.events.filter(
        (event) =>
          event.kind === 'VIOLATION' && event.ruleId === 'AMP-001-ib-in-iz' && event.entity.id === 'e-comb-p'
      )
    ).toEqual([]);

    // Fall B: 10 mm² (I_z = 39,9 A ≥ 37,5 A, aber < 40 A Normstufe) → hebt Querschnitt auf ≥ 16 mm² an
    // und 16 mm² ist bereits ≥ 50 A; bei 10 mm² und 50 A darf also nicht auf 35 A gesenkt werden
    const planTen = buildCombinerPlan(10);
    const combTenDiff = planTen.edgeDiffs.find((diff) => diff.edgeId === 'e-comb-p');
    expect(combTenDiff).toBeDefined();
    expect(combTenDiff?.proposed.fuseSize).toBeUndefined();
    expect(combTenDiff?.proposed.crossSection).toBeGreaterThanOrEqual(16);
  });

  it('hebt bei asymmetrischem DC-Vollkreis (1 m × 16 mm² Plus + 8 m × 1,5 mm² Minus, 10 A / 12 V) gezielt den Minus-Rückleiter auf ≤ 3 % an', () => {
    const nodes: Node[] = [
      fixtureNode('bat1', 'battery', {
        label: 'Aufbaubatterie',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 5,
      }),
      fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 8 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-plus', 'bat1', 'plus', 'load1', 'plus', {
        crossSection: 16,
        length: 1,
        fuseSize: 15,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', {
        crossSection: 1.5,
        length: 8,
      }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];

    const initialReport = verifyPlan({ nodes, edges, options: PRACTICE_OPTIONS });
    const initialVdr1 = initialReport.events.find(
      (ev) => ev.ruleId === 'VDR-001-voltage-drop-edge' && ev.kind === 'VIOLATION'
    );
    expect(initialVdr1?.severity).toBe('CRITICAL_SAFETY');
    expect(initialVdr1?.calculatedValue).toBeCloseTo(8.83, 1);

    const plan = computeAutoFixPlan(nodes, edges, PRACTICE_OPTIONS);
    // Gesunder 16-mm²-Plus-Leiter bleibt unverändert, der 1,5-mm²-Minus-Rückleiter wird auf ≥ 6 mm² angehoben
    expect(plan.edgeDiffs.find((diff) => diff.edgeId === 'e-plus')).toBeUndefined();
    const minusDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-minus');
    expect(minusDiff).toBeDefined();
    expect(minusDiff?.proposed.crossSection).toBeGreaterThanOrEqual(6);
    expect(
      plan.simulatedReport.events.filter(
        (ev) =>
          ev.kind === 'VIOLATION' &&
          (ev.ruleId === 'VDR-001-voltage-drop-edge' || ev.ruleId === 'VDR-002-voltage-drop-path')
      )
    ).toEqual([]);
  });

  it('reicht routeLengthPxByEdgeId in computeAutoFixPlan durch und behebt VDR-Verstöße bei fehlender edge.data.length', () => {
    const nodes: Node[] = [
      fixtureNode('bat1', 'battery', {
        label: 'Aufbaubatterie',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12,
        internalResistance: 5,
      }),
      fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 8 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-plus', 'bat1', 'plus', 'load1', 'plus', {
        crossSection: 1.5,
        fuseSize: 15,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', {
        crossSection: 1.5,
      }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];
    const routeLengthPxByEdgeId = { 'e-plus': 600, 'e-minus': 600 };

    const plan = computeAutoFixPlan(nodes, edges, { ...PRACTICE_OPTIONS, routeLengthPxByEdgeId });
    expect(plan.edgeDiffs.find((diff) => diff.edgeId === 'e-plus')?.proposed.crossSection).toBeGreaterThan(
      1.5
    );
    expect(plan.edgeDiffs.find((diff) => diff.edgeId === 'e-minus')?.proposed.crossSection).toBeGreaterThan(
      1.5
    );
    expect(
      plan.simulatedReport.events.filter(
        (ev) =>
          ev.kind === 'VIOLATION' &&
          (ev.ruleId === 'VDR-001-voltage-drop-edge' || ev.ruleId === 'VDR-002-voltage-drop-path')
      )
    ).toEqual([]);
  });

  it('erzeugt Querschnitts-Upgrade für 12V/120W/4mm²-AutoWire-Kreis mit 1,5m-Annahme und 450px-Route', () => {
    const nodes: Node[] = [
      fixtureNode('bat1', 'battery', {
        label: 'Aufbaubatterie',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12,
        internalResistance: 5,
      }),
      fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 8 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ];
    const edges: PlanEdge[] = [
      fixtureEdge('e-plus', 'bat1', 'plus', 'load1', 'plus', {
        crossSection: 4,
        length: 1.5,
        lengthIsAssumption: true,
        fuseSize: 15,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }),
      fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', {
        crossSection: 4,
        length: 1.5,
        lengthIsAssumption: true,
      }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ];
    const routeLengthPxByEdgeId = new Map<string, number>([
      ['e-plus', 450],
      ['e-minus', 450],
    ]);

    const plan = computeAutoFixPlan(nodes, edges, { ...PRACTICE_OPTIONS, routeLengthPxByEdgeId });
    const upgraded = plan.edgeDiffs.filter(
      (diff) =>
        (diff.edgeId === 'e-plus' || diff.edgeId === 'e-minus') &&
        typeof diff.proposed.crossSection === 'number' &&
        diff.proposed.crossSection > 4
    );
    expect(upgraded.length).toBeGreaterThan(0);
    expect(
      plan.simulatedReport.events.filter(
        (ev) =>
          ev.kind === 'VIOLATION' &&
          (ev.ruleId === 'VDR-001-voltage-drop-edge' || ev.ruleId === 'VDR-002-voltage-drop-path')
      )
    ).toEqual([]);

    // Teilauswahl ohne Patches behält die VDR-Verletzung unter den gerouteten Längen bei.
    const deselected = simulateAutoFixSelection(nodes, edges, plan.edgeDiffs, new Set<string>(), {
      ...PRACTICE_OPTIONS,
      routeLengthPxByEdgeId,
    });
    expect(
      deselected.simulatedReport.events.some(
        (ev) => ev.kind === 'VIOLATION' && ev.ruleId === 'VDR-001-voltage-drop-edge'
      )
    ).toBe(true);
  });

  it('stuft auf einer parallelen Batteriebank Hauptstrang-Sicherung und Querschnitt bei nachgelagerter Selektivitätslücke hoch und konvergiert', () => {
    const nodes: Node[] = [
      fixtureNode('b1', 'battery', {
        label: 'Batterie 1',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'haus',
        bankTopology: 'parallel',
      }),
      fixtureNode('b2', 'battery', {
        label: 'Batterie 2',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'haus',
        bankTopology: 'parallel',
      }),
      fixtureNode('ms', 'mainSwitch', { label: 'Hauptschalter', rating: 250 }),
      fixtureNode('sh', 'shunt', { label: 'Shunt', rating: 500 }),
      fixtureNode('bp', 'busbar', { label: 'Plus-Busbar', role: 'plus', rating: 300 }),
      fixtureNode('bm', 'busbar', { label: 'Minus-Busbar', role: 'minus', rating: 300 }),
      fixtureNode('inv', 'inverter', { label: 'WR 1000W', watts: 1000 }),
      fixtureNode('gnd', 'ground', { label: 'Massepunkt' }),
    ];
    // Hauptstrang 125 A auf 70 mm² (I_z = 120,4 A bei 0,7 bzw. 172 A bei 30 °C) speist
    // 100-A-WR-Zweig → AMP-005 verlangt mindestens 100 A × 1,6 = 160 A auf dem Hauptstrang.
    const edges: PlanEdge[] = [
      fixtureEdge('e-b1-ms', 'b1', 'plus', 'ms', 'plus', {
        crossSection: 70,
        length: 0.2,
        fuseSize: 100,
        fuseType: 'classT',
        fuseOffset: 0,
      }),
      fixtureEdge('e-b2-ms', 'b2', 'plus', 'ms', 'plus', {
        crossSection: 70,
        length: 0.2,
        fuseSize: 100,
        fuseType: 'classT',
        fuseOffset: 0,
      }),
      fixtureEdge('e-b1-sh', 'b1', 'minus', 'sh', 'minus', { crossSection: 70, length: 0.2 }),
      fixtureEdge('e-b2-sh', 'b2', 'minus', 'sh', 'minus', { crossSection: 70, length: 0.2 }),
      fixtureEdge('e-ms-bp', 'ms', 'plus', 'bp', 'plus', {
        crossSection: 70,
        length: 0.2,
        fuseSize: 125,
        fuseType: 'mrbf',
        fuseOffset: 0,
      }),
      fixtureEdge('e-sh-bm', 'sh', 'minus', 'bm', 'minus', { crossSection: 70, length: 0.5 }),
      fixtureEdge('e-bp-inv', 'bp', 'plus', 'inv', 'plus', {
        crossSection: 70,
        length: 1,
        fuseSize: 100,
        fuseType: 'anl',
        fuseOffset: 0,
      }),
      fixtureEdge('e-bm-inv', 'bm', 'minus', 'inv', 'minus', { crossSection: 70, length: 1 }),
      fixtureEdge('e-bond', 'bm', 'minus', 'gnd', 'minus', { crossSection: 16, length: 0.5 }),
    ];

    const plan = computeAutoFixPlan(nodes, edges);
    expect(plan.converged).toBe(true);
    const trunkDiff = plan.edgeDiffs.find((diff) => diff.edgeId === 'e-ms-bp');
    expect(trunkDiff).toBeDefined();
    expect(trunkDiff?.proposed.fuseSize).toBeGreaterThanOrEqual(160);
    expect(
      plan.simulatedReport.events.filter(
        (ev) => ev.kind === 'VIOLATION' && ev.ruleId === 'AMP-005-selectivity'
      )
    ).toEqual([]);
  });
});
