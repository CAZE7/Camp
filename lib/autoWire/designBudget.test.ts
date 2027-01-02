/**
 * P0 / V2-BMS-002 — BMS als Design-Constraint (Review 2026-11).
 *
 * Der Kernbefund: `sizeDcEdges` dimensionierte gegen den Laststrom, die
 * BMS-Grenze war nur eine nachgelagerte Live-Warnung. Diese Tests nageln
 * fest, dass AutoWire einen Überschreitungsfall KRITISCH im Review meldet,
 * die vier Aussagen (Kabel / Sicherung / Batterie / Gesamtsystem) trennt und
 * trotzdem NICHT auf das BMS-Budget herunterdimensioniert.
 */
import { describe, expect, it } from 'vitest';
import { evaluateDesignBudget, addDesignBudgetConflicts, DESIGN_BUDGET_RULES } from './designBudget';
import { createConflictCollector, hasCriticalConflict } from './conflicts';
import type { CableEdge } from './primitives';
import type { Node } from '../domain/graph';
import { performAutoWiring } from '../autoWire';
import type { Volts } from '../units';

const SYS_VOLTAGE = 12.8 as Volts;

const battery = (overrides: Record<string, unknown> = {}): Node => ({
  id: 'bat',
  type: 'battery',
  position: { x: 0, y: 0 },
  data: {
    label: 'Aufbaubatterie',
    capacity: 100,
    chemistry: 'LiFePO4',
    nominalVoltage: 12.8,
    bmsContinuousDischarge: 50,
    bmsContinuousCharge: 50,
    ...overrides,
  },
});

/** Batterie → Schiene → Verbraucher; 720 W ⇒ 60 A bei 12 V Entladeschluss. */
const plan = (
  options: { watts?: number; bms?: number | null; crossSection?: number; fuseSize?: number } = {}
) => {
  const { watts = 720, bms = 50, crossSection = 35, fuseSize = 63 } = options;
  const nodes: Node[] = [
    battery(
      bms === null
        ? { bmsContinuousDischarge: undefined, bmsContinuousCharge: undefined }
        : { bmsContinuousDischarge: bms }
    ),
    { id: 'bus', type: 'busbar', position: { x: 300, y: 0 }, data: { rating: 200 } },
    { id: 'load', type: 'consumer', position: { x: 600, y: 0 }, data: { watts } },
  ];
  const cable = (id: string, source: string, target: string, handle: string, extra = {}): CableEdge => ({
    id,
    source,
    target,
    sourceHandle: handle,
    targetHandle: handle,
    data: { edgeDomain: 'DC_12V', crossSection, length: 1, ...extra },
  });
  const edges: CableEdge[] = [
    cable('e-plus', 'bat', 'bus', 'plus', { fuseSize }),
    cable('e-minus', 'bus', 'bat', 'minus'),
    cable('e-load-plus', 'bus', 'load', 'plus'),
    cable('e-load-minus', 'bus', 'load', 'minus'),
  ];
  return { nodes, edges };
};

describe('evaluateDesignBudget — vier getrennte Aussagen', () => {
  it('Kabel trägt, Sicherung passt, Batterie kann NICHT liefern ⇒ BMS ist die kleinste Grenze', () => {
    const { nodes, edges } = plan();
    const verdict = evaluateDesignBudget(nodes, edges, SYS_VOLTAGE, 'bat');

    expect(verdict.requiredCurrent).toBeCloseTo(60, 6);
    expect(verdict.cableCanCarry).toBe(true);
    expect(verdict.fuseSuitable).toBe(true);
    expect(verdict.batteryCanSupply).toBe(false);
    expect(verdict.budget.limitedBy).toBe('bms');
    expect(verdict.budget.allowedCurrent).toBe(50);
    expect(verdict.assessment).toBe('critical');
    expect(verdict.feasibility.feasible).toBe(false);
  });

  it('E-1: ungültiger BMS-Grenzwert bleibt verworfen und wird als Konflikt sichtbar', () => {
    const { nodes, edges } = plan({ bms: null });
    const batteryNode = nodes.find((node) => node.id === 'bat')!;
    batteryNode.data = { ...batteryNode.data, bmsContinuousDischarge: '50 A' };

    const verdict = evaluateDesignBudget(nodes, edges, SYS_VOLTAGE, 'bat');
    expect(verdict.bmsLimit).toBeUndefined();
    expect(verdict.notAssessable.join(' ')).toContain('bmsContinuousDischarge');
    expect(verdict.assessment).toBe('not-assessable');

    const collector = createConflictCollector();
    addDesignBudgetConflicts(nodes, edges, SYS_VOLTAGE, 'bat', collector);
    const conflict = collector
      .report()
      .conflicts.find((item) => item.ruleId === DESIGN_BUDGET_RULES.invalidConstraint);
    expect(conflict?.severity).toBe('warning');
    expect(conflict?.message).toContain('wurde nicht für die Auslegung verwendet');
  });

  it('E-1: aggregiert Fehler mehrerer Komponenten über mehrere Plus-Leitungen ohne Duplikate', () => {
    const { nodes, edges } = plan({ bms: null });
    const batteryNode = nodes.find((node) => node.id === 'bat')!;
    batteryNode.data = { ...batteryNode.data, bmsContinuousDischarge: '50 A' };
    const bus = nodes.find((node) => node.id === 'bus')!;
    bus.data = { ...bus.data, rating: 0 };
    const secondPlus = {
      ...edges.find((edge) => edge.id === 'e-plus')!,
      id: 'e-plus-duplicate-path',
    };

    const collector = createConflictCollector();
    const verdict = evaluateDesignBudget(nodes, [...edges, secondPlus], SYS_VOLTAGE, 'bat');
    addDesignBudgetConflicts(nodes, [...edges, secondPlus], SYS_VOLTAGE, 'bat', collector);
    const rejected = verdict.notAssessable.filter((item) => item.startsWith('Bauteil „'));
    const warnings = collector
      .report()
      .conflicts.filter((item) => item.ruleId === DESIGN_BUDGET_RULES.invalidConstraint);

    expect(rejected).toHaveLength(2);
    expect(rejected.join(' ')).toContain('bmsContinuousDischarge');
    expect(rejected.join(' ')).toContain('rating');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toContain('bmsContinuousDischarge');
    expect(warnings[0]?.message).toContain('rating');
  });

  it('ohne BMS-Angabe ist die Lieferfähigkeit nicht bewertbar — kein stilles „ok"', () => {
    const { nodes, edges } = plan({ bms: null });
    const verdict = evaluateDesignBudget(nodes, edges, SYS_VOLTAGE, 'bat');
    expect(verdict.bmsLimit).toBeUndefined();
    expect(verdict.batteryCanSupply).toBeUndefined();
    expect(verdict.notAssessable.join(' ')).toContain('BMS-Dauerentladestrom');
  });

  it('K-4: Kabelgrenze berücksichtigt die Verlegebedingungen statt den pauschalen Designwert', () => {
    const { nodes, edges } = plan({ watts: 720, bms: 100, crossSection: 16, fuseSize: 63 });
    const hotEdges = edges.map((edge) =>
      edge.id === 'e-plus'
        ? {
            ...edge,
            data: { ...edge.data, installationCondition: 'engine-bay' },
          }
        : edge
    ) as CableEdge[];

    const verdict = evaluateDesignBudget(nodes, hotEdges, SYS_VOLTAGE, 'bat');
    expect(verdict.cableLimit).toBeCloseTo(34.5, 1);
    expect(verdict.cableCanCarry).toBe(false);
    expect(verdict.notAssessable).toEqual([]);
  });

  it('240-mm²-Importkabel unter Motorraum-Bedingungen wirft keinen RangeError und nutzt 185-mm²-Modellgrenze', () => {
    const { nodes, edges } = plan({ watts: 720, bms: 150, crossSection: 240, fuseSize: 80 });
    const hot240Edges = edges.map((edge) =>
      edge.id === 'e-plus'
        ? {
            ...edge,
            data: { ...edge.data, installationCondition: 'engine-bay' },
          }
        : edge
    ) as CableEdge[];

    expect(() => evaluateDesignBudget(nodes, hot240Edges, SYS_VOLTAGE, 'bat')).not.toThrow();
    const verdict = evaluateDesignBudget(nodes, hot240Edges, SYS_VOLTAGE, 'bat');
    // 185 mm² bei 60 °C / PVC: 294 A × 0,5 = 147 A (konservative Modellgrenze)
    expect(verdict.cableLimit).toBeCloseTo(147, 1);
    expect(verdict.cableCanCarry).toBe(true);
    expect(verdict.notAssessable).toEqual([]);
  });

  it('Grenzen fehlen ⇒ kein erfundener Ersatzwert', () => {
    const { nodes, edges } = plan();
    const bareEdges = edges.map((edge) => ({
      ...edge,
      data: { edgeDomain: 'DC_12V' as const },
    })) as CableEdge[];
    const verdict = evaluateDesignBudget(nodes, bareEdges, SYS_VOLTAGE, 'bat');
    expect(verdict.cableLimit).toBeUndefined();
    expect(verdict.fuseLimit).toBeUndefined();
    expect(verdict.notAssessable.length).toBeGreaterThan(1);
  });

  it('parallele Bank addiert die BMS-Grenzen statt zu raten', () => {
    const { nodes, edges } = plan({ watts: 1020, bms: 50, crossSection: 70, fuseSize: 100 });
    const withSecondBattery: Node[] = nodes.map((node) =>
      node.type === 'battery'
        ? { ...node, data: { ...node.data, bankId: 'bank-a', bankTopology: 'parallel' } }
        : node
    );
    withSecondBattery.push({
      id: 'bat2',
      type: 'battery',
      position: { x: 0, y: 200 },
      data: {
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bmsContinuousDischarge: 50,
        bankId: 'bank-a',
        bankTopology: 'parallel',
      },
    });
    const withSecondEdge: CableEdge[] = [
      ...edges,
      {
        id: 'e-plus-2',
        source: 'bat2',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 70, fuseSize: 100, length: 1 },
      },
    ];
    const verdict = evaluateDesignBudget(withSecondBattery, withSecondEdge, SYS_VOLTAGE, 'bat');
    expect(verdict.bankId).toBe('bank-a');
    expect(verdict.bmsLimit).toBe(100);
    expect(verdict.batteryCanSupply).toBe(true);
    expect(verdict.assessment).toBe('ok');
  });
});

describe('addDesignBudgetConflicts — AutoWire-Review', () => {
  it('Überschreitung ⇒ kritischer Befund mit Lösungswegen', () => {
    const { nodes, edges } = plan();
    const collector = createConflictCollector();
    addDesignBudgetConflicts(nodes, edges, SYS_VOLTAGE, 'bat', collector);
    const report = collector.report();

    expect(hasCriticalConflict(report)).toBe(true);
    const conflict = report.conflicts.find((c) => c.ruleId === DESIGN_BUDGET_RULES.exceeded)!;
    expect(conflict.severity).toBe('critical');
    expect(conflict.message).toContain('Kabel kann die Last tragen');
    expect(conflict.message).toContain('Sicherung passend');
    expect(conflict.message).toContain('Batterie kann die Last NICHT liefern');
    expect(conflict.message).toContain('NICHT geeignet');
    expect(conflict.message).toContain('Batteriebank mit höherem');
    expect(conflict.edgeIds).toContain('e-plus');
    expect(conflict.nodeIds).toContain('bat');
  });

  it('fehlender BMS-Wert ⇒ Warnung + offene Frage, kein kritisches BMS-Urteil', () => {
    const { nodes, edges } = plan({ bms: null });
    const collector = createConflictCollector();
    addDesignBudgetConflicts(nodes, edges, SYS_VOLTAGE, 'bat', collector);
    const report = collector.report();

    expect(report.conflicts.some((c) => c.ruleId === DESIGN_BUDGET_RULES.exceeded)).toBe(false);
    expect(report.conflicts.some((c) => c.ruleId === DESIGN_BUDGET_RULES.missingBms)).toBe(true);
    expect(report.questions.join(' ')).toContain('Dauerentladestrom');
    expect(report.conflicts.find((c) => c.ruleId === DESIGN_BUDGET_RULES.missingBms)!.message).toContain(
      'nicht bewertbar'
    );
  });

  it('knappe Reserve am BMS ⇒ Warnung, kein kritischer Konflikt', () => {
    const { nodes, edges } = plan({ watts: 660, bms: 60 }); // 55 A > 90 % von 60 A
    const collector = createConflictCollector();
    addDesignBudgetConflicts(nodes, edges, SYS_VOLTAGE, 'bat', collector);
    const report = collector.report();
    expect(report.conflicts.some((c) => c.ruleId === DESIGN_BUDGET_RULES.headroom)).toBe(true);
    expect(hasCriticalConflict(report)).toBe(false);
  });
});

describe('performAutoWiring — BMS als Design-Constraint (Review-Beispiel)', () => {
  const reviewPlan = (bms?: number) =>
    [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: '12,8-V-Batterie',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          ...(bms === undefined ? {} : { bmsContinuousDischarge: bms, bmsContinuousCharge: bms }),
        },
      },
      {
        id: 'inv',
        type: 'inverter',
        position: { x: 400, y: 0 },
        data: { label: '1500-W-Wechselrichter', continuousPower: 1500, watts: 1500 },
      },
      {
        id: 'ac',
        type: 'consumer230v',
        position: { x: 800, y: 0 },
        data: { label: 'Kaffeemaschine', watts: 900 },
      },
    ] as Node[];

  it('12,8 V · 50-A-BMS · 1500 W ⇒ kritischer BMS-Konflikt im Review', () => {
    const result = performAutoWiring(reviewPlan(50));
    expect(result).not.toBeNull();
    const conflict = result!.report.conflicts.find((c) => c.ruleId === DESIGN_BUDGET_RULES.exceeded)!;
    expect(conflict).toBeDefined();
    expect(conflict.severity).toBe('critical');
    expect(conflict.message).toContain('BMS-Grenze');
    expect(conflict.message).toContain('Batterie kann die Last NICHT liefern');
    expect(hasCriticalConflict(result!.report)).toBe(true);

    // Die physikalische Dimensionierung bleibt beim LASTSTROM: kein
    // Herunterkappen auf 50 A, das Kabel wäre sonst gefährlich unterbemessen.
    const mainPlus = result!.edges.find((edge) => edge.source === 'bat' && edge.sourceHandle === 'plus')!;
    expect(mainPlus.data?.crossSection).toBeGreaterThan(35);
    expect(mainPlus.data?.fuseSize).toBeGreaterThan(50);
  });

  it('ausreichendes BMS ⇒ kein BMS-Konflikt', () => {
    const result = performAutoWiring(reviewPlan(300));
    expect(result).not.toBeNull();
    expect(result!.report.conflicts.some((c) => c.ruleId === DESIGN_BUDGET_RULES.exceeded)).toBe(false);
  });

  it('ohne BMS-Angabe ⇒ offene Frage statt „geeignet"', () => {
    const result = performAutoWiring(reviewPlan());
    expect(result!.report.questions.join(' ')).toContain('Dauerentladestrom');
    expect(result!.report.conflicts.some((c) => c.ruleId === DESIGN_BUDGET_RULES.missingBms)).toBe(true);
  });

  it('deterministisch: zwei Läufe liefern dieselben BMS-Befunde', () => {
    const first = performAutoWiring(reviewPlan(50))!.report;
    const second = performAutoWiring(reviewPlan(50))!.report;
    expect(first.conflicts).toEqual(second.conflicts);
  });
});

describe('evaluateDesignBudget — DC-Backbone-Verteilung (Hauptschalter, Plus/Minus-Schiene, Shunt)', () => {
  const backbonePlan = (ratings: {
    mainSwitch?: number;
    plusBusbar?: number;
    shunt?: number;
    minusBusbar?: number;
  }) => {
    const nodes: Node[] = [
      battery({ bmsContinuousDischarge: 200, bmsContinuousCharge: 200 }),
      {
        id: 'sw',
        type: 'mainSwitch',
        position: { x: 150, y: 0 },
        data: {
          label: 'Hauptschalter',
          ...(ratings.mainSwitch !== undefined ? { rating: ratings.mainSwitch } : {}),
        },
      },
      {
        id: 'bus-plus',
        type: 'busbar',
        position: { x: 300, y: 0 },
        data: {
          label: 'Plus-Schiene',
          role: 'positive',
          ...(ratings.plusBusbar !== undefined ? { rating: ratings.plusBusbar } : {}),
        },
      },
      {
        id: 'shunt',
        type: 'shunt',
        position: { x: 150, y: 120 },
        data: { label: 'Smart Shunt', ...(ratings.shunt !== undefined ? { rating: ratings.shunt } : {}) },
      },
      {
        id: 'bus-minus',
        type: 'busbar',
        position: { x: 300, y: 120 },
        data: {
          label: 'Minus-Schiene',
          role: 'negative',
          ...(ratings.minusBusbar !== undefined ? { rating: ratings.minusBusbar } : {}),
        },
      },
      { id: 'load', type: 'consumer', position: { x: 600, y: 0 }, data: { watts: 720 } },
    ];
    const cable = (id: string, source: string, target: string, handle: string, extra = {}): CableEdge => ({
      id,
      source,
      target,
      sourceHandle: handle,
      targetHandle: handle,
      data: { edgeDomain: 'DC_12V', crossSection: 50, length: 0.5, ...extra },
    });
    const edges: CableEdge[] = [
      cable('e-bat-sw', 'bat', 'sw', 'plus', { fuseSize: 150 }),
      cable('e-sw-plus', 'sw', 'bus-plus', 'plus'),
      cable('e-plus-load', 'bus-plus', 'load', 'plus'),
      cable('e-bat-shunt', 'bat', 'shunt', 'minus'),
      cable('e-shunt-minus', 'shunt', 'bus-minus', 'minus'),
      cable('e-minus-load', 'bus-minus', 'load', 'minus'),
    ];
    return { nodes, edges };
  };

  it('erkennt Engpass an Plus-Sammelschiene hinter dem Batterie-Hauptschalter', () => {
    const { nodes, edges } = backbonePlan({ mainSwitch: 300, plusBusbar: 50, shunt: 500, minusBusbar: 250 });
    const verdict = evaluateDesignBudget(nodes, edges, SYS_VOLTAGE, 'bat');
    expect(verdict.componentLimit).toBe(50);
    expect(verdict.budget.limitedBy).toBe('component');
    expect(verdict.feasibility.feasible).toBe(false);
  });

  it('erkennt Engpass an der Minus-Sammelschiene hinter dem Shunt', () => {
    const { nodes, edges } = backbonePlan({ mainSwitch: 300, plusBusbar: 250, shunt: 500, minusBusbar: 40 });
    const verdict = evaluateDesignBudget(nodes, edges, SYS_VOLTAGE, 'bat');
    expect(verdict.componentLimit).toBe(40);
    expect(verdict.budget.limitedBy).toBe('component');
    expect(verdict.feasibility.feasible).toBe(false);
  });

  it('erkennt Engpass am Batterie-Shunt im Minus-Backbone', () => {
    const { nodes, edges } = backbonePlan({ mainSwitch: 300, plusBusbar: 250, shunt: 45, minusBusbar: 250 });
    const verdict = evaluateDesignBudget(nodes, edges, SYS_VOLTAGE, 'bat');
    expect(verdict.componentLimit).toBe(45);
    expect(verdict.budget.limitedBy).toBe('component');
    expect(verdict.feasibility.feasible).toBe(false);
  });

  it('meldet fehlende Dauerstrom-Angaben auf Backbone-Verteilorganen in notAssessable', () => {
    const { nodes, edges } = backbonePlan({
      mainSwitch: 300,
      plusBusbar: undefined,
      shunt: undefined,
      minusBusbar: 250,
    });
    const verdict = evaluateDesignBudget(nodes, edges, SYS_VOLTAGE, 'bat');
    expect(verdict.notAssessable.some((msg) => msg.includes('Plus-Schiene'))).toBe(true);
    expect(verdict.notAssessable.some((msg) => msg.includes('Smart Shunt'))).toBe(true);
    expect(verdict.assessment).toBe('not-assessable');
  });

  describe('Sicherungsverteiler (fusedBusbar) im DC-Backbone', () => {
    const fusedBusbarBackbonePlan = (options: { rating?: unknown } = {}) => {
      const nodes: Node[] = [
        battery({ bmsContinuousDischarge: 200, bmsContinuousCharge: 200 }),
        {
          id: 'sw',
          type: 'mainSwitch',
          position: { x: 150, y: 0 },
          data: { label: 'Hauptschalter', rating: 300 },
        },
        {
          id: 'shunt',
          type: 'shunt',
          position: { x: 150, y: 120 },
          data: { label: 'Smart Shunt', rating: 500 },
        },
        {
          id: 'lynx',
          type: 'fusedBusbar',
          position: { x: 320, y: 60 },
          data: {
            label: 'Lynx Distributor',
            ...(options.rating !== undefined ? { rating: options.rating } : {}),
          },
        },
        {
          id: 'inv',
          type: 'inverter',
          position: { x: 600, y: 60 },
          data: { label: '1500-W-Wechselrichter', continuousPower: 1500, watts: 1500 },
        },
      ];
      const cable = (
        id: string,
        source: string,
        target: string,
        sourceHandle: string,
        targetHandle: string,
        extra = {}
      ): CableEdge => ({
        id,
        source,
        target,
        sourceHandle,
        targetHandle,
        data: { edgeDomain: 'DC_12V', crossSection: 120, length: 0.5, ...extra },
      });
      const edges: CableEdge[] = [
        cable('e-bat-sw', 'bat', 'sw', 'plus', 'plus', { fuseSize: 200 }),
        cable('e-sw-lynx', 'sw', 'lynx', 'plus', 'plus'),
        cable('e-bat-shunt', 'bat', 'shunt', 'minus', 'minus'),
        cable('e-shunt-lynx', 'shunt', 'lynx', 'minus', 'minus'),
        cable('e-lynx-inv-plus', 'lynx', 'inv', 'slot-1-plus', 'plus'),
        cable('e-lynx-inv-minus', 'lynx', 'inv', 'slot-1-minus', 'minus'),
      ];
      return { nodes, edges };
    };

    it('erkennt überlasteten 100-A-Sicherungsverteiler als Engpass und meldet AUTO-BUDGET-001', () => {
      const { nodes, edges } = fusedBusbarBackbonePlan({ rating: 100 });
      const verdict = evaluateDesignBudget(nodes, edges, SYS_VOLTAGE, 'bat');

      expect(verdict.requiredCurrent).toBeGreaterThan(140);
      expect(verdict.componentLimit).toBe(100);
      expect(verdict.budget.limitedBy).toBe('component');
      expect(verdict.budget.allowedCurrent).toBe(100);
      expect(verdict.feasibility.feasible).toBe(false);
      expect(verdict.assessment).toBe('critical');

      const collector = createConflictCollector();
      addDesignBudgetConflicts(nodes, edges, SYS_VOLTAGE, 'bat', collector);
      const conflict = collector
        .report()
        .conflicts.find((item) => item.ruleId === DESIGN_BUDGET_RULES.otherLimit);
      expect(conflict).toBeDefined();
      expect(conflict?.message).toContain('100 A');
    });

    it('meldet fehlende Dauerstrom-Angabe am Sicherungsverteiler einmalig in notAssessable', () => {
      const { nodes, edges } = fusedBusbarBackbonePlan({ rating: undefined });
      const verdict = evaluateDesignBudget(nodes, edges, SYS_VOLTAGE, 'bat');

      const lynxNotices = verdict.notAssessable.filter((msg) => msg.includes('Lynx Distributor'));
      expect(lynxNotices).toHaveLength(1);
      expect(lynxNotices[0]).toContain('Sicherungsverteiler „Lynx Distributor“');
      expect(lynxNotices[0]).toContain('zulässiger Dauerstrom fehlt');
      expect(verdict.assessment).toBe('not-assessable');
    });

    it('verwirft ungültigen Dauerstrom am Sicherungsverteiler ohne doppelte Fehlend-Meldung', () => {
      const { nodes, edges } = fusedBusbarBackbonePlan({ rating: '100 A' });
      const verdict = evaluateDesignBudget(nodes, edges, SYS_VOLTAGE, 'bat');

      expect(
        verdict.notAssessable.some((msg) => msg.includes('Bauteil „lynx“') && msg.includes('rating'))
      ).toBe(true);
      expect(verdict.notAssessable.some((msg) => msg.includes('zulässiger Dauerstrom fehlt'))).toBe(false);
      expect(verdict.assessment).toBe('not-assessable');
    });
  });
});
