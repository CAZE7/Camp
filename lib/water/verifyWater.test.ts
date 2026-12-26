import { describe, it, expect } from 'vitest';
import type { Node } from '../domain/graph';
import type { WaterPipeEdgeData, WaterPipeGraphEdge } from './types';
import {
  isElectricBoilerHeatSource,
  isLikelyElectricBoilerConsumer,
  isLikelyWaterPumpConsumer,
  recommendedPressureDiameterMm,
  resolveWaterPipeType,
  syncedWaterNodeDailyAh,
  verifyWaterPlan,
} from './verifyWater';

const pos = { x: 0, y: 0 };

function waterNode(id: string, type: string, data: Record<string, unknown> = {}): Node {
  return { id, type, position: pos, data: { label: id, ...data } };
}

function waterEdge(
  id: string,
  source: string,
  target: string,
  data: WaterPipeEdgeData = {}
): WaterPipeGraphEdge {
  return { id, source, target, type: 'waterPipeEdge', data };
}

describe('lib/water/verifyWater — Hydraulik-Prüfung', () => {
  it('liefert leeren Bericht ohne Befunde für leeren Wasserplan', () => {
    const report = verifyWaterPlan({ waterNodes: [], waterEdges: [] });
    expect(report.findings).toEqual([]);
    expect(report.summary.tankRatioPercent).toBeNull();
    expect(report.summary.hasFrostDrain).toBe(false);
    expect(report.summary.syncedLoadAhPerDay).toBe(0);
  });

  it('prüft Tankverhältnis (< 70 % Warnung, >= 70 % OK) und fehlende Tank-Kapazitäten (Regel M)', () => {
    const tooSmall = verifyWaterPlan({
      waterNodes: [
        waterNode('fw', 'freshWaterTank', { label: 'Frischwasser', capacityLiters: 100 }),
        waterNode('gw', 'grayWaterTank', { label: 'Grauwasser', capacityLiters: 50 }),
      ],
      waterEdges: [],
    });
    expect(tooSmall.summary.tankRatioPercent).toBe(50);
    expect(tooSmall.summary.tankRatioOk).toBe(false);
    expect(tooSmall.findings.some((f) => f.ruleId === 'WATER-TANK-RATIO' && f.severity === 'warning')).toBe(
      true
    );

    const okRatio = verifyWaterPlan({
      waterNodes: [
        waterNode('fw', 'freshWaterTank', { capacityLiters: 100 }),
        waterNode('gw', 'grayWaterTank', { capacityLiters: 80 }),
      ],
      waterEdges: [],
    });
    expect(okRatio.summary.tankRatioPercent).toBe(80);
    expect(okRatio.summary.tankRatioOk).toBe(true);
    expect(okRatio.findings.some((f) => f.ruleId === 'WATER-TANK-RATIO')).toBe(false);

    const missingCap = verifyWaterPlan({
      waterNodes: [waterNode('fw', 'freshWaterTank', { label: 'Frischwassertank' })],
      waterEdges: [],
    });
    expect(
      missingCap.findings.some((f) => f.ruleId === 'WATER-TANK-CAPACITY-MISSING' && f.severity === 'info')
    ).toBe(true);
  });

  it('prüft Bauteilreihenfolge: Vorfilter vor Pumpe und Druckausgleichsbehälter nach Pumpe', () => {
    const missingBoth = verifyWaterPlan({
      waterNodes: [
        waterNode('fw', 'freshWaterTank', { capacityLiters: 100 }),
        waterNode('p1', 'pump', { flowRateLpm: 11.3, cutoffPressureBar: 3.1 }),
        waterNode('s1', 'sink'),
      ],
      waterEdges: [
        waterEdge('e1', 'fw', 'p1', { pipeType: 'fresh', innerDiameterMm: 12 }),
        waterEdge('e2', 'p1', 's1', { pipeType: 'fresh', innerDiameterMm: 12 }),
      ],
    });
    expect(missingBoth.findings.some((f) => f.ruleId === 'WATER-ORDER-PREFILTER')).toBe(true);
    expect(missingBoth.findings.some((f) => f.ruleId === 'WATER-ORDER-ACCUMULATOR')).toBe(true);

    // Vorfilter hinter der Pumpe (falsche Reihenfolge)
    const wrongOrder = verifyWaterPlan({
      waterNodes: [
        waterNode('fw', 'freshWaterTank', { capacityLiters: 100 }),
        waterNode('p1', 'pump', { flowRateLpm: 11.3, cutoffPressureBar: 3.1 }),
        waterNode('pf', 'preFilter'),
        waterNode('acc', 'accumulator'),
      ],
      waterEdges: [
        waterEdge('e1', 'fw', 'p1', { pipeType: 'fresh', innerDiameterMm: 12 }),
        waterEdge('e2', 'p1', 'pf', { pipeType: 'fresh', innerDiameterMm: 12 }),
        waterEdge('e3', 'pf', 'acc', { pipeType: 'fresh', innerDiameterMm: 12 }),
      ],
    });
    expect(wrongOrder.findings.some((f) => f.ruleId === 'WATER-ORDER-PREFILTER')).toBe(true);

    // Korrekte Reihenfolge: Tank → Vorfilter → Pumpe → Druckausgleichsbehälter
    const correctOrder = verifyWaterPlan({
      waterNodes: [
        waterNode('fw', 'freshWaterTank', { capacityLiters: 100 }),
        waterNode('pf', 'preFilter'),
        waterNode('p1', 'pump', { flowRateLpm: 11.3, cutoffPressureBar: 3.1 }),
        waterNode('acc', 'accumulator'),
      ],
      waterEdges: [
        waterEdge('e1', 'fw', 'pf', { pipeType: 'fresh', innerDiameterMm: 12 }),
        waterEdge('e2', 'pf', 'p1', { pipeType: 'fresh', innerDiameterMm: 12 }),
        waterEdge('e3', 'p1', 'acc', { pipeType: 'fresh', innerDiameterMm: 12 }),
      ],
    });
    expect(correctOrder.findings.some((f) => f.ruleId === 'WATER-ORDER-PREFILTER')).toBe(false);
    expect(correctOrder.findings.some((f) => f.ruleId === 'WATER-ORDER-ACCUMULATOR')).toBe(false);
  });

  it('prüft Abschaltdruck der Pumpe gegen zulässigen Boiler-Betriebsdruck und meldet fehlende Druckwerte (Regel M)', () => {
    const overPressure = verifyWaterPlan({
      waterNodes: [
        waterNode('p1', 'pump', { label: 'Seaflo 33', flowRateLpm: 11.3, cutoffPressureBar: 3.1 }),
        waterNode('b1', 'boiler', { label: 'Truma Boiler', boilerVolumeLiters: 10, maxPressureBar: 2.8 }),
      ],
      waterEdges: [],
    });
    expect(
      overPressure.findings.some((f) => f.ruleId === 'WATER-BOILER-OVERPRESSURE' && f.severity === 'critical')
    ).toBe(true);
    expect(overPressure.summary.boilerPressureMismatch).toEqual({
      pumpBar: 3.1,
      boilerMaxBar: 2.8,
      boilerNodeId: 'b1',
    });

    const safePressure = verifyWaterPlan({
      waterNodes: [
        waterNode('p1', 'pump', { flowRateLpm: 7.0, cutoffPressureBar: 2.1 }),
        waterNode('b1', 'boiler', { boilerVolumeLiters: 10, maxPressureBar: 2.8 }),
      ],
      waterEdges: [],
    });
    expect(safePressure.findings.some((f) => f.ruleId === 'WATER-BOILER-OVERPRESSURE')).toBe(false);
    expect(safePressure.summary.boilerPressureMismatch).toBeNull();

    const missingBoilerPressure = verifyWaterPlan({
      waterNodes: [
        waterNode('p1', 'pump', { flowRateLpm: 7.0, cutoffPressureBar: 2.1 }),
        waterNode('b1', 'boiler', { label: 'Boiler' }),
      ],
      waterEdges: [],
    });
    expect(
      missingBoilerPressure.findings.some(
        (f) => f.ruleId === 'WATER-PRESSURE-MISSING' && f.severity === 'info'
      )
    ).toBe(true);
  });

  it('prüft Rohr-Innendurchmesser für Druckleitungen, Abwasser (≥ 19 mm) und fehlende Durchmesser (Regel M)', () => {
    expect(recommendedPressureDiameterMm(7)).toBe(10);
    expect(recommendedPressureDiameterMm(11.3)).toBe(12);
    expect(recommendedPressureDiameterMm(16)).toBe(16);

    const report = verifyWaterPlan({
      waterNodes: [
        waterNode('p1', 'pump', { flowRateLpm: 11.3, cutoffPressureBar: 2.1 }),
        waterNode('s1', 'sink'),
        waterNode('gw', 'grayWaterTank', { capacityLiters: 80 }),
      ],
      waterEdges: [
        waterEdge('e-small-pressure', 'p1', 's1', { pipeType: 'fresh', innerDiameterMm: 10 }),
        waterEdge('e-small-drain', 's1', 'gw', { pipeType: 'gray', innerDiameterMm: 12 }),
        waterEdge('e-missing-dia', 'p1', 's1', { pipeType: 'fresh' }),
      ],
    });
    expect(
      report.findings.some((f) => f.ruleId === 'WATER-PIPE-DIAMETER-FLOW' && f.severity === 'warning')
    ).toBe(true);
    expect(
      report.findings.some((f) => f.ruleId === 'WATER-PIPE-DRAIN-DIAMETER' && f.severity === 'warning')
    ).toBe(true);
    expect(
      report.findings.some((f) => f.ruleId === 'WATER-PIPE-DIAMETER-MISSING' && f.severity === 'info')
    ).toBe(true);
  });

  it('prüft Warmwasser-Trennung und Frostschutz-Ablassventil', () => {
    const boilerNoHotPipeNoFrost = verifyWaterPlan({
      waterNodes: [
        waterNode('fw', 'freshWaterTank', { capacityLiters: 100 }),
        waterNode('b1', 'boiler', { boilerVolumeLiters: 10, maxPressureBar: 2.8 }),
        waterNode('sh', 'shower'),
      ],
      waterEdges: [
        waterEdge('e1', 'fw', 'b1', { pipeType: 'fresh', innerDiameterMm: 12 }),
        waterEdge('e2', 'b1', 'sh', { pipeType: 'fresh', innerDiameterMm: 12 }),
      ],
    });
    expect(boilerNoHotPipeNoFrost.findings.some((f) => f.ruleId === 'WATER-HOT-SEPARATION')).toBe(true);
    expect(boilerNoHotPipeNoFrost.findings.some((f) => f.ruleId === 'WATER-FROST-DRAIN-MISSING')).toBe(true);
    expect(boilerNoHotPipeNoFrost.summary.hasFrostDrain).toBe(false);

    const withFrostAndHot = verifyWaterPlan({
      waterNodes: [
        waterNode('fw', 'freshWaterTank', { capacityLiters: 100 }),
        waterNode('b1', 'boiler', { boilerVolumeLiters: 10, maxPressureBar: 2.8 }),
        waterNode('fd', 'frostDrain', { frostDrainProtected: true }),
        waterNode('sh', 'shower'),
      ],
      waterEdges: [
        waterEdge('e1', 'fw', 'b1', { pipeType: 'fresh', innerDiameterMm: 12 }),
        waterEdge('e2', 'b1', 'sh', { pipeType: 'hot', innerDiameterMm: 12 }),
      ],
    });
    expect(withFrostAndHot.findings.some((f) => f.ruleId === 'WATER-HOT-SEPARATION')).toBe(false);
    expect(withFrostAndHot.findings.some((f) => f.ruleId === 'WATER-FROST-DRAIN-MISSING')).toBe(false);
    expect(withFrostAndHot.summary.hasFrostDrain).toBe(true);
  });

  it('erkennt doppelte elektrische Verbraucher bei aktivierter Energiebilanz-Synchronisation', () => {
    const pump = waterNode('p1', 'pump', {
      label: 'Seaflo 33',
      watts: 90,
      dailyDutyMinutes: 15,
      syncToEnergyBalance: true,
    });
    const electricNodes: Node[] = [
      {
        id: 'c1',
        type: 'consumer',
        position: pos,
        data: { label: 'Druckwasserpumpe', watts: 84, hours: 0.3 },
      },
    ];
    const report = verifyWaterPlan({
      waterNodes: [pump],
      waterEdges: [],
      electricNodes,
      systemVoltage: 12.8,
    });
    expect(
      report.findings.some((f) => f.ruleId === 'WATER-ENERGY-DUPLICATE' && f.severity === 'warning')
    ).toBe(true);
    expect(report.summary.syncedLoadAhPerDay).toBeCloseTo((90 * (15 / 60)) / 12.8, 3);
  });

  it('Hilfsfunktionen für Leitungstyp, Energie-Sync und Duplikat-Matching funktionieren deterministisch', () => {
    const nodeById = new Map<string, Node>([
      ['b1', waterNode('b1', 'boiler')],
      ['gw', waterNode('gw', 'grayWaterTank')],
      ['fw', waterNode('fw', 'freshWaterTank')],
    ]);
    expect(resolveWaterPipeType(waterEdge('e1', 'b1', 'fw'), nodeById)).toBe('hot');
    expect(resolveWaterPipeType(waterEdge('e2', 'fw', 'gw'), nodeById)).toBe('gray');
    expect(resolveWaterPipeType(waterEdge('e3', 'fw', 'gw', { pipeType: 'fresh' }), nodeById)).toBe('fresh');

    expect(isElectricBoilerHeatSource('electric_12v')).toBe(true);
    expect(isElectricBoilerHeatSource('electric_230v')).toBe(true);
    expect(isElectricBoilerHeatSource('diesel')).toBe(false);

    expect(isLikelyWaterPumpConsumer(waterNode('c1', 'consumer', { label: 'Druckwasserpumpe 12V' }))).toBe(
      true
    );
    expect(isLikelyWaterPumpConsumer(waterNode('c2', 'consumer', { label: 'Shurflo Trail King' }))).toBe(
      true
    );
    expect(isLikelyWaterPumpConsumer(waterNode('c3', 'consumer', { label: 'Kompressor-Kühlbox' }))).toBe(
      false
    );

    expect(
      isLikelyElectricBoilerConsumer(waterNode('c4', 'consumer230v', { label: 'Warmwasser-Boiler 230V' }))
    ).toBe(true);
    expect(isLikelyElectricBoilerConsumer(waterNode('c5', 'consumer', { label: 'LED-Leiste' }))).toBe(false);

    const optOutPump = waterNode('p0', 'pump', {
      watts: 90,
      dailyDutyMinutes: 20,
      syncToEnergyBalance: false,
    });
    expect(syncedWaterNodeDailyAh(optOutPump, 12.8)).toBe(0);
    const optInBoiler230 = waterNode('b230', 'boiler', {
      boilerHeatSource: 'electric_230v',
      watts: 850,
      dailyDutyMinutes: 30,
      syncToEnergyBalance: true,
    });
    expect(syncedWaterNodeDailyAh(optInBoiler230, 12.8)).toBeCloseTo((850 * 0.5) / 0.85 / 12.8, 3);
  });
});
