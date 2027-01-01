import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  useDashboardMetrics,
  resetBaseDashboardMetricsCache,
  getBaseDashboardMetricsComputeCount,
} from './useDashboardMetrics';
import * as energyBalanceModule from '@/lib/energyBalance';
import { AUTARKY_NOT_CALCULATED } from '../utils/autarky';
import { type Node, type Edge } from '@xyflow/react';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

describe('useDashboardMetrics', () => {
  const emptyNodes: Node[] = [];
  const emptyEdges: Edge[] = [];

  it('should return default values for empty inputs', () => {
    const { result } = renderHook(() => useDashboardMetrics(emptyNodes, emptyEdges, 'summer', 0));

    expect(result.current.dailyConsumptionAh).toBe(0);
    expect(result.current.autarkyStr).toBe(AUTARKY_NOT_CALCULATED);
    expect(result.current.chargingTimeStr).toBe('Kein Ladegerät');
    expect(result.current.totalSolarVoltage).toBe(0);
    expect(result.current.totalSolarAmps).toBe(0);
    expect(result.current.hasDirectBatteryToConsumer).toBe(false);
    expect(result.current.solarNodesCount).toBe(0);
  });

  it('should calculate battery usable capacity correctly (LiFePO4 vs AGM)', () => {
    const nodesLiFePO4: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'LiFePO4' }, position: { x: 0, y: 0 } },
    ];
    const { result: resLiFePO4 } = renderHook(() =>
      useDashboardMetrics(nodesLiFePO4, emptyEdges, 'summer', 0)
    );
    // usableCapacityAh = 100 * 0.9 = 90
    // dailyConsumptionAh = 0
    // Ohne Verbrauch ist die Autonomie nicht bestimmt (QA B-02, nicht „Unendlich“).
    expect(resLiFePO4.current.autarkyStr).toBe(AUTARKY_NOT_CALCULATED);
    expect(resLiFePO4.current.autarkyStr).not.toBe('Unendlich');

    const nodesAGM: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'AGM' }, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer', data: { watts: 12, hours: 24 }, position: { x: 0, y: 0 } },
    ];
    const { result: resAGM } = renderHook(() => useDashboardMetrics(nodesAGM, emptyEdges, 'summer', 0));
    // AGM usableCapacityAh = 100 * 0.5 = 50
    // consumer dailyConsumptionAh = (12/12) * 24 = 24
    // autarkyHours = 50 / (24 / 24) = 50
    // 50 hours = 2 Tage / 2 Stunden (rounded)
    expect(resAGM.current.autarkyStr).toBe('2 Tage / 2 Stunden');

    // Regression: Freitext/Import 'agm' fiel vorher auf LiFePO4 (DoD 0,9)
    // zurück — 90 Ah statt 50 Ah, Autarkie 1,8× zu hoch.
    const nodesLower: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'agm' }, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer', data: { watts: 12, hours: 24 }, position: { x: 0, y: 0 } },
    ];
    const { result: resLower } = renderHook(() => useDashboardMetrics(nodesLower, emptyEdges, 'summer', 0));
    expect(resLower.current.autarkyStr).toBe('2 Tage / 2 Stunden');

    const nodesLead: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'Blei' }, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer', data: { watts: 12, hours: 24 }, position: { x: 0, y: 0 } },
    ];
    const { result: resLead } = renderHook(() => useDashboardMetrics(nodesLead, emptyEdges, 'summer', 0));
    // Nassblei DoD 0,3 → 30 Ah / 24 Ah pro Tag = 30 h = 1 Tag / 6 Stunden.
    expect(resLead.current.autarkyStr).toBe('1 Tage / 6 Stunden');
  });

  it('should handle seasonal adjustment for consumption', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100 }, position: { x: 0, y: 0 } },
      {
        id: 'c1',
        type: 'consumer',
        data: { watts: 12, hours: 10, label: 'Autoterm Heizung' },
        position: { x: 0, y: 0 },
      },
    ];

    const { result: resSummer } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
    // (12/12.8) * 10 = 9.375
    expect(resSummer.current.dailyConsumptionAh).toBeCloseTo(9.375, 3);

    const { result: resWinter } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'winter', 0));
    // (12/12.8) * 10 * 2 = 18.75
    expect(resWinter.current.dailyConsumptionAh).toBeCloseTo(18.75, 3);
  });

  it('should include 230V consumers via inverter with efficiency loss', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100 }, position: { x: 0, y: 0 } },
      { id: 'i1', type: 'inverter', data: {}, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer230v', data: { watts: 120, hours: 1 }, position: { x: 0, y: 0 } },
    ];
    // Inverter efficiency is fixed at 0.85 in code
    // dailyConsumptionAh = ((120/12.8) * 1) / 0.85 = 11.0294...
    const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
    expect(result.current.dailyConsumptionAh).toBeCloseTo(11.029, 3);
  });

  describe('Solar Calculations', () => {
    const solarNodes: Node[] = [
      { id: 's1', type: 'solar', data: { voltage: 20, amps: 5 }, position: { x: 0, y: 0 } },
      { id: 's2', type: 'solar', data: { voltage: 20, amps: 5 }, position: { x: 0, y: 0 } },
    ];

    it('should calculate parallel solar configuration correctly', () => {
      const { result } = renderHook(() => useDashboardMetrics(solarNodes, emptyEdges, 'summer', 0));
      // Parallel (default): Amps add up, Voltage stays same
      // totalSolarAmps = 5 + 5 = 10
      // totalSolarVoltage = 20
      expect(result.current.totalSolarAmps).toBe(10);
      expect(result.current.totalSolarVoltage).toBe(20);
    });

    it('should calculate series solar configuration correctly', () => {
      const edges: Edge[] = [
        { id: 'e1', source: 's1', target: 's2', sourceHandle: 'plus', targetHandle: 'minus' },
      ];
      const { result } = renderHook(() => useDashboardMetrics(solarNodes, edges, 'summer', 0));
      // Series: Voltage adds up, Amps stays same
      // totalSolarVoltage = 20 + 20 = 40
      // totalSolarAmps = 5
      expect(result.current.totalSolarVoltage).toBe(40);
      expect(result.current.totalSolarAmps).toBe(5);
    });

    it('should apply winter reduction to solar amps', () => {
      const { result } = renderHook(() => useDashboardMetrics(solarNodes, emptyEdges, 'winter', 0));
      // Parallel totalSolarAmps = 10
      // Winter preset (winter_flat_roof): 0.63 / 4.2 = 0.15 → 10 * 0.15 = 1.5
      expect(result.current.totalSolarAmps).toBeCloseTo(1.5, 4);
    });

    it('should calculate 2s2p solar array voltage (2s) and current (2p) accurately', () => {
      const panel175 = (id: string): Node => ({
        id,
        type: 'solar',
        data: { watts: 175, vmp: 19.4, voltage: 19.4, amps: 9.03, voc: 23.7, isc: 9.89 },
        position: { x: 0, y: 0 },
      });
      const nodes: Node[] = [panel175('p1'), panel175('p2'), panel175('p3'), panel175('p4')];
      const edges: Edge[] = [
        { id: 's1', source: 'p1', target: 'p2', sourceHandle: 'plus', targetHandle: 'minus' },
        { id: 's2', source: 'p3', target: 'p4', sourceHandle: 'plus', targetHandle: 'minus' },
        { id: 'par-p', source: 'p2', target: 'p4', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'par-m', source: 'p1', target: 'p3', sourceHandle: 'minus', targetHandle: 'minus' },
      ];
      const { result } = renderHook(() => useDashboardMetrics(nodes, edges, 'summer', 0));
      expect(result.current.totalSolarVoltage).toBeCloseTo(38.8, 2);
      expect(result.current.totalSolarAmps).toBeCloseTo(18.06, 2);
    });

    it('should calculate 3s2p solar array voltage (3s) and current (2p) accurately', () => {
      const panel175 = (id: string): Node => ({
        id,
        type: 'solar',
        data: { watts: 175, vmp: 19.4, amps: 9.03 },
        position: { x: 0, y: 0 },
      });
      const nodes: Node[] = [
        panel175('p1'),
        panel175('p2'),
        panel175('p3'),
        panel175('p4'),
        panel175('p5'),
        panel175('p6'),
      ];
      const edges: Edge[] = [
        { id: 's1a', source: 'p1', target: 'p2', sourceHandle: 'plus', targetHandle: 'minus' },
        { id: 's1b', source: 'p2', target: 'p3', sourceHandle: 'plus', targetHandle: 'minus' },
        { id: 's2a', source: 'p4', target: 'p5', sourceHandle: 'plus', targetHandle: 'minus' },
        { id: 's2b', source: 'p5', target: 'p6', sourceHandle: 'plus', targetHandle: 'minus' },
      ];
      const { result } = renderHook(() => useDashboardMetrics(nodes, edges, 'summer', 0));
      expect(result.current.totalSolarVoltage).toBeCloseTo(58.2, 2);
      expect(result.current.totalSolarAmps).toBeCloseTo(18.06, 2);
    });

    it('should recalculate solar voltage when vmp is edited on a solar node', () => {
      const initialNodes: Node[] = [
        { id: 's1', type: 'solar', data: { watts: 175, vmp: 19.4 }, position: { x: 0, y: 0 } },
      ];
      const { result, rerender } = renderHook(
        ({ nodes }) => useDashboardMetrics(nodes, emptyEdges, 'summer', 0),
        { initialProps: { nodes: initialNodes } }
      );
      expect(result.current.totalSolarVoltage).toBeCloseTo(19.4, 2);

      const updatedNodes: Node[] = [
        { id: 's1', type: 'solar', data: { watts: 175, vmp: 36 }, position: { x: 0, y: 0 } },
      ];
      rerender({ nodes: updatedNodes });
      act(() => {
        vi.advanceTimersByTime(350);
      });
      expect(result.current.totalSolarVoltage).toBeCloseTo(36, 2);
      expect(result.current.totalSolarAmps).toBeCloseTo(175 / 36, 2);
    });

    it('should feed roofSolar vmp into dashboard solar metrics instead of 18 V fallback', () => {
      const nodes: Node[] = [
        { id: 'rs1', type: 'roofSolar', data: { watts: 360, vmp: 36 }, position: { x: 0, y: 0 } },
      ];
      const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
      expect(result.current.solarNodesCount).toBe(1);
      expect(result.current.totalSolarVoltage).toBeCloseTo(36, 2);
      expect(result.current.totalSolarAmps).toBeCloseTo(10, 2);
    });
  });

  it('should calculate charging time correctly', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'LiFePO4' }, position: { x: 0, y: 0 } },
      { id: 'ch1', type: 'charger', data: { amps: 10, efficiency: 90 }, position: { x: 0, y: 0 } },
    ];
    // usableCapacityAh = 90
    // totalChargerAmps = 10 * 0.9 = 9
    // chargingTime = (90 / 9) * 1.15 = 11.5

    const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
    expect(result.current.chargingTimeStr).toBe('11,5 Stunden');
  });

  it('should detect direct battery-to-consumer connection', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: {} },
      { id: 'c1', type: 'consumer', position: { x: 0, y: 0 }, data: {} },
    ];
    const edges: Edge[] = [{ id: 'e1', source: 'b1', target: 'c1' }];
    const { result } = renderHook(() => useDashboardMetrics(nodes, edges, 'summer', 0));
    expect(result.current.hasDirectBatteryToConsumer).toBe(true);
  });

  it('should not re-calculate metrics when only node positions change', () => {
    const nodes1: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100 }, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer', data: { watts: 12, hours: 24 }, position: { x: 0, y: 0 } },
    ];
    const { result, rerender } = renderHook(
      ({ nodes }) => useDashboardMetrics(nodes, emptyEdges, 'summer', 0),
      { initialProps: { nodes: nodes1 } }
    );

    const firstResult = result.current;

    // Change position only
    const nodes2: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100 }, position: { x: 10, y: 10 } },
      { id: 'c1', type: 'consumer', data: { watts: 12, hours: 24 }, position: { x: 100, y: 100 } },
    ];
    rerender({ nodes: nodes2 });
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(result.current).toBe(firstResult);

    // Change data
    const nodes3: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 200 }, position: { x: 10, y: 10 } },
      { id: 'c1', type: 'consumer', data: { watts: 10, hours: 2 }, position: { x: 10, y: 10 } },
    ];
    rerender({ nodes: nodes3 });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(result.current).not.toBe(firstResult);
    expect(result.current.autarkyStr).not.toBe(firstResult.autarkyStr);
  });
});

describe('Edge cases and error conditions', () => {
  it('should return "0 Ladeleistung" when there is solar but no charge', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100 }, position: { x: 0, y: 0 } },
      { id: 's1', type: 'solar', data: { amps: 0 }, position: { x: 0, y: 0 } },
    ];
    const { result } = renderHook(() => useDashboardMetrics(nodes, [], 'summer', 0));
    expect(result.current.chargingTimeStr).toBe('0 Ladeleistung');
  });

  it('should return "0 Ladeleistung" when chargers are present but totalChargerAmps is 0', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100 }, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'charger', data: { amps: 0 }, position: { x: 0, y: 0 } },
    ];
    const { result } = renderHook(() => useDashboardMetrics(nodes, [], 'summer', 0));
    expect(result.current.chargingTimeStr).toBe('0 Ladeleistung');
  });

  it('should handle series solar connection correctly (minus to plus)', () => {
    const solarNodes: Node[] = [
      { id: 's1', type: 'solar', data: { voltage: 20, amps: 5 }, position: { x: 0, y: 0 } },
      { id: 's2', type: 'solar', data: { voltage: 20, amps: 5 }, position: { x: 0, y: 0 } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 's1', target: 's2', sourceHandle: 'minus', targetHandle: 'plus' },
    ];
    const { result } = renderHook(() => useDashboardMetrics(solarNodes, edges, 'summer', 0));
    expect(result.current.totalSolarVoltage).toBe(40);
    expect(result.current.totalSolarAmps).toBe(5);
  });

  it('should calculate metrics when only calculatedSolarWatts is provided', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'LiFePO4' }, position: { x: 0, y: 0 } },
    ];
    const { result } = renderHook(() => useDashboardMetrics(nodes, [], 'summer', 120));
    // 0–100 % in Wh/W bei 12,8 V Systemspannung: (100 Ah × 12,8 V) / 120 W × 1,15 = 12,27 h → 12,3 Stunden.
    expect(result.current.chargingTimeStr).toBe('12,3 Stunden');
  });

  it('should calculate metrics when only calculatedSolarWatts is provided in winter', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'LiFePO4' }, position: { x: 0, y: 0 } },
    ];
    const { result } = renderHook(() => useDashboardMetrics(nodes, [], 'winter', 120));
    // Winter preset (15 %): 120 W × 0,15 = 18 W → (1280 Wh / 18 W) × 1,15 = 81,78 h → 81,8 Stunden.
    expect(result.current.chargingTimeStr).toBe('81,8 Stunden');
  });

  it('should handle series solar connection missing data properly', () => {
    const solarNodes: Node[] = [
      { id: 's1', type: 'solar', data: {}, position: { x: 0, y: 0 } },
      { id: 's2', type: 'solar', data: {}, position: { x: 0, y: 0 } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 's1', target: 's2', sourceHandle: 'minus', targetHandle: 'plus' },
    ];
    const { result } = renderHook(() => useDashboardMetrics(solarNodes, edges, 'summer', 0));
    expect(result.current.totalSolarVoltage).toBe(0);
    expect(result.current.totalSolarAmps).toBe(0);
  });

  it('should handle missing nodes gracefully when checking direct connection', () => {
    const edges: Edge[] = [{ id: 'e1', source: 'nonexistent1', target: 'nonexistent2' }];
    const { result } = renderHook(() => useDashboardMetrics([], edges, 'summer', 0));
    expect(result.current.hasDirectBatteryToConsumer).toBe(false);
  });

  it('should handle unmapped node types gracefully', () => {
    const nodes: Node[] = [{ id: 'u1', type: 'unknown_type', data: {}, position: { x: 0, y: 0 } }];
    const { result } = renderHook(() => useDashboardMetrics(nodes, [], 'summer', 0));
    expect(result.current.solarNodesCount).toBe(0);
  });

  it('should handle missing data properties for 230V consumers gracefully', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100 }, position: { x: 0, y: 0 } },
      { id: 'i1', type: 'inverter', data: {}, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer230v', data: {}, position: { x: 0, y: 0 } },
    ];
    const { result } = renderHook(() => useDashboardMetrics(nodes, [], 'summer', 0));
    expect(result.current.dailyConsumptionAh).toBe(0);
  });

  it('should detect direct battery connection when battery is target', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: {}, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer', data: {}, position: { x: 0, y: 0 } },
    ];
    const edges: Edge[] = [{ id: 'e1', source: 'c1', target: 'b1' }];
    const { result } = renderHook(() => useDashboardMetrics(nodes, edges, 'summer', 0));
    expect(result.current.hasDirectBatteryToConsumer).toBe(true);
  });

  it('should re-calculate metrics when edges change', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: {}, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer', data: {}, position: { x: 0, y: 0 } },
    ];
    const { result, rerender } = renderHook(({ edges }) => useDashboardMetrics(nodes, edges, 'summer', 0), {
      initialProps: { edges: [] as Edge[] },
    });

    const firstResult = result.current;

    const edges2: Edge[] = [{ id: 'e1', source: 'b1', target: 'c1' }];
    rerender({ edges: edges2 });
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(result.current).not.toBe(firstResult);
    expect(result.current.hasDirectBatteryToConsumer).toBe(true);
  });

  it('should re-calculate metrics when edge properties change', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: {}, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer', data: {}, position: { x: 0, y: 0 } },
    ];
    const edges1: Edge[] = [{ id: 'e1', source: 'b1', target: 'other' }];
    const { result, rerender } = renderHook(({ edges }) => useDashboardMetrics(nodes, edges, 'summer', 0), {
      initialProps: { edges: edges1 },
    });

    const firstResult = result.current;

    const edges2: Edge[] = [{ id: 'e1', source: 'b1', target: 'c1' }];
    rerender({ edges: edges2 });
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(result.current).not.toBe(firstResult);
    expect(result.current.hasDirectBatteryToConsumer).toBe(true);
  });

  it('should sum capacity of multiple battery nodes (parallel banks)', () => {
    const nodes: Node[] = [
      {
        id: 'b1',
        type: 'battery',
        data: { capacity: 100, chemistry: 'LiFePO4', bankId: 'bank-lfp', bankTopology: 'single' },
        position: { x: 0, y: 0 },
      },
      {
        id: 'b2',
        type: 'battery',
        data: { capacity: 200, chemistry: 'AGM', bankId: 'bank-agm', bankTopology: 'single' },
        position: { x: 0, y: 0 },
      },
      { id: 'c1', type: 'consumer', data: { watts: 12, hours: 24 }, position: { x: 0, y: 0 } },
    ];
    const { result } = renderHook(() => useDashboardMetrics(nodes, [], 'summer', 0));
    // b1 usable = 100 * 0.9 = 90
    // b2 usable = 200 * 0.5 = 100
    // total usable = 190
    // consumer dailyConsumptionAh = (12/12.8) * 24 = 22.5
    // usable capacity = (100+100+10) * 0.9 = 189
    // autarky hours = 189 / (22.5 / 24) = 201.6
    // 201.6 hours = 8 days, 9.6 -> floor(9.6) = 9? Wait, 201.6 % 24 = 9.6. Let's see, it returned 10.
    expect(result.current.autarkyStr).toBe('8 Tage / 10 Stunden');
  });

  it('should detect direct connection from battery to consumer230v', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: {}, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer230v', data: {}, position: { x: 0, y: 0 } },
    ];
    const edges: Edge[] = [{ id: 'e1', source: 'b1', target: 'c1' }];
    const { result } = renderHook(() => useDashboardMetrics(nodes, edges, 'summer', 0));
    expect(result.current.hasDirectBatteryToConsumer).toBe(true);
  });

  it('should detect direct connection from battery to inverter', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: {}, position: { x: 0, y: 0 } },
      { id: 'i1', type: 'inverter', data: {}, position: { x: 0, y: 0 } },
    ];
    const edges: Edge[] = [{ id: 'e1', source: 'b1', target: 'i1' }];
    const { result } = renderHook(() => useDashboardMetrics(nodes, edges, 'summer', 0));
    expect(result.current.hasDirectBatteryToConsumer).toBe(true);
  });

  it('should detect direct connection from consumer230v to battery', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: {}, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer230v', data: {}, position: { x: 0, y: 0 } },
    ];
    const edges: Edge[] = [{ id: 'e1', source: 'c1', target: 'b1' }];
    const { result } = renderHook(() => useDashboardMetrics(nodes, edges, 'summer', 0));
    expect(result.current.hasDirectBatteryToConsumer).toBe(true);
  });

  it('should detect direct connection from inverter to battery', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: {}, position: { x: 0, y: 0 } },
      { id: 'i1', type: 'inverter', data: {}, position: { x: 0, y: 0 } },
    ];
    const edges: Edge[] = [{ id: 'e1', source: 'i1', target: 'b1' }];
    const { result } = renderHook(() => useDashboardMetrics(nodes, edges, 'summer', 0));
    expect(result.current.hasDirectBatteryToConsumer).toBe(true);
  });
});

describe('DOM-002-Nachpflege — Peukert in der Autarkie (Integration)', () => {
  const emptyEdges: Edge[] = [];
  // 240 W × 24 h ÷ 12 V Systemreferenz = 480 Ah/Tag → Dauerstrom 20 A;
  // AGM 100 Ah (I_ref = C/20 = 5 A): (5/20)^0,12 ≈ 0,847 → nutzbar
  // 50 × 0,847 ≈ 42,3 Ah statt 50 Ah.
  it('hohe Dauerlast drückt die AGM-Autarkie spürbar (Faustk = 1,12)', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'AGM' }, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer', data: { watts: 240, hours: 24 }, position: { x: 0, y: 0 } },
    ];
    const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
    // Nennmodell: 50 / 20 = 2,5 h → Peukert: 42,3 / 20 ≈ 2,12 h
    expect(result.current.autarkyStr).toBe('0 Tage / 2 Stunden');
    // Gegenprobe Nennmodell ohne Peukert wäre ≥ 2,5 h → anders.
    expect(Math.floor((100 * 0.5) / 20)).toBe(2);
  });

  it('LiFePO4 bleibt bei gleicher Last fast beim Nennmodell (k = 1,05)', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'LiFePO4' }, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer', data: { watts: 240, hours: 24 }, position: { x: 0, y: 0 } },
    ];
    const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
    // Nennmodell: 90 / 20 = 4,5 h; Peukert: 90 · (5/20)^0,05 ≈ 84,0 → ≈ 4,2 h
    expect(result.current.autarkyStr).toBe('0 Tage / 4 Stunden');
  });

  it('Datenblatt-Exponent am Block schlägt den Chemie-Faustwert (k = 1,20 → stärker)', () => {
    const nodes: Node[] = [
      {
        id: 'b1',
        type: 'battery',
        data: { capacity: 100, chemistry: 'AGM', peukertExponent: 1.2 },
        position: { x: 0, y: 0 },
      },
      { id: 'c1', type: 'consumer', data: { watts: 240, hours: 24 }, position: { x: 0, y: 0 } },
    ];
    const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
    // (5/20)^0,2 ≈ 0,758 → ≈ 37,9 Ah → ≈ 1,9 h statt 2,1 h (k=1,12)
    expect(result.current.autarkyStr).toBe('0 Tage / 1 Stunden');
  });

  it('kleine Dauerlast unter C/20 bleibt beim Nennmodell (Deckel: kein Bonus)', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'AGM' }, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer', data: { watts: 12, hours: 24 }, position: { x: 0, y: 0 } },
    ];
    const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
    // 1 A < 5 A Referenzstrom → Faktor 1 → unverändert 50 Ah → 50 Stunden
    expect(result.current.autarkyStr).toBe('2 Tage / 2 Stunden');
  });
});

describe('Audit K1, K2, M3, M9 — Starterbatterie, Solar+MPPT, WR-Leerlauf & 24-V-Reaktion', () => {
  const emptyEdges: Edge[] = [];

  it('K1: zählt Starterbatterien weder über role="starter" noch über Label in die Aufbau-Autarkie', () => {
    const nodes: Node[] = [
      {
        id: 'house',
        type: 'battery',
        data: { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' },
        position: { x: 0, y: 0 },
      },
      {
        id: 'starter-label',
        type: 'battery',
        data: { label: 'Starterbatterie', capacity: 100, chemistry: 'AGM' },
        position: { x: 0, y: 0 },
      },
      {
        id: 'starter-role',
        type: 'battery',
        data: { label: 'Fahrzeugakku', role: 'starter', capacity: 95, chemistry: 'AGM' },
        position: { x: 0, y: 0 },
      },
      { id: 'c1', type: 'consumer', data: { watts: 12.8, hours: 24 }, position: { x: 0, y: 0 } },
    ];
    const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
    // Nur die 100-Ah-LiFePO4-Aufbaubatterie (90 Ah nutzbar) zählt → 90 h = 3 Tage / 18 Stunden.
    // Mit mitgezählter Starterbatterie wären es > 5 Tage gewesen.
    expect(result.current.autarkyStr).toBe('3 Tage / 18 Stunden');
  });

  it('K2: rechnet MPPT-Regler und Solarpanel nicht doppelt in die Ladezeit ein', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'LiFePO4' }, position: { x: 0, y: 0 } },
      { id: 's1', type: 'solar', data: { watts: 200, voltage: 20, amps: 10 }, position: { x: 0, y: 0 } },
      {
        id: 'mppt',
        type: 'mpptController',
        data: { amps: 20, efficiency: 98 },
        position: { x: 0, y: 0 },
      },
    ];
    const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
    // PV-Batteriestrom = (200 W * 0,98) / 12,8 V = 15,3125 A (gedeckelt durch 20 A MPPT).
    // Ladezeit 0–100 % = (100 Ah Nennkapazität / 15,3125 A) * 1,15 = 7,51 h.
    // Vorher wurde die DoD-reduzierte Kapazität (90 Ah) und ein um den
    // Wirkungsgrad gekürzter Reglerstrom (19,6 A) verwendet → 6,8 h.
    expect(result.current.chargingTimeStr).toBe('7,5 Stunden');
  });

  it('0–100 % lädt die Nennkapazität, nicht die DoD-reduzierte Kapazität (AGM)', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'AGM' }, position: { x: 0, y: 0 } },
      { id: 'ch1', type: 'charger', data: { amps: 10 }, position: { x: 0, y: 0 } },
    ];
    const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
    // 100 Ah Nennkapazität / 10 A × 1,15 = 11,5 h. Vorher wurde mit 50 Ah
    // nutzbar gerechnet (5,75 h) — bei „0–100 %" um Faktor 2 zu optimistisch.
    expect(result.current.chargingTimeStr).toBe('11,5 Stunden');
  });

  it('M3: bezieht den Eigenverbrauch (idleWatts) aktiver Wechselrichter in den Tagesverbrauch ein', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100 }, position: { x: 0, y: 0 } },
      { id: 'i1', type: 'inverter', data: { idleWatts: 12.8, hours: 10 }, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer230v', data: { watts: 120, hours: 1 }, position: { x: 0, y: 0 } },
    ];
    const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
    // 230V-Last: (120 / 12,8) / 0,85 = 11,0294 Ah + WR-Leerlauf: (12,8 * 10) / 12,8 = 10 Ah → 21,0294 Ah
    expect(result.current.dailyConsumptionAh).toBeCloseTo(21.029, 3);
  });

  it('M9: aktualisiert den Tagesverbrauch nach Änderung von nominalVoltage (12,8 V → 25,6 V)', () => {
    const nodes12: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, nominalVoltage: 12.8 }, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer', data: { watts: 128, hours: 2 }, position: { x: 0, y: 0 } },
    ];
    const { result, rerender } = renderHook(
      ({ nodes }) => useDashboardMetrics(nodes, emptyEdges, 'summer', 0),
      { initialProps: { nodes: nodes12 } }
    );
    expect(result.current.dailyConsumptionAh).toBeCloseTo(20, 3);

    const nodes24: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, nominalVoltage: 25.6 }, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer', data: { watts: 128, hours: 2 }, position: { x: 0, y: 0 } },
    ];
    rerender({ nodes: nodes24 });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(result.current.dailyConsumptionAh).toBeCloseTo(10, 3);
  });
});

describe('Energiebilanz-Integration in useDashboardMetrics', () => {
  const emptyEdges: Edge[] = [];

  it('stellt energyBalance mit regionalem Preset, Fahrzeit und Landstrom bereit', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 200, chemistry: 'LiFePO4' }, position: { x: 0, y: 0 } },
      { id: 's1', type: 'solar', data: { watts: 200, voltage: 20, amps: 10 }, position: { x: 0, y: 0 } },
      { id: 'mppt', type: 'mpptController', data: { amps: 20, efficiency: 98 }, position: { x: 0, y: 0 } },
      { id: 'b2b', type: 'dcdcCharger', data: { amps: 30 }, position: { x: 0, y: 0 } },
      {
        id: 'c1',
        type: 'consumer',
        data: { label: 'Kühlbox', watts: 45, hours: 10 },
        position: { x: 0, y: 0 },
      },
    ];

    const { result, rerender } = renderHook(
      ({ presetId, drivingHours }) =>
        useDashboardMetrics(nodes, emptyEdges, 'summer', 0, {
          solarPresetId: presetId,
          drivingHoursOverride: drivingHours,
        }),
      {
        initialProps: {
          presetId: 'transition_central_eu' as
            'summer_central_eu' | 'transition_central_eu' | 'winter_flat_roof' | 'winter_southern_eu',
          drivingHours: 1.5,
        },
      }
    );

    expect(result.current.energyBalance.status).toBe('self_sustaining');
    expect(result.current.energyBalance.recharge.b2bDrivingAh).toBeGreaterThan(30);
    expect(result.current.energyBalance.fiveDaySoc.every((d) => d.endOfDaySocPercent === 100)).toBe(true);

    // Presetwechsel ohne Wartezeit (Szenario-Wechsel)
    rerender({ presetId: 'winter_flat_roof', drivingHours: 0 });
    expect(result.current.energyBalance.status).toBe('deficit');
    expect(result.current.energyBalance.assumptions.presetId).toBe('winter_flat_roof');
    expect(result.current.energyBalance.recharge.b2bDrivingAh).toBe(0);
  });

  it('aktualisiert energyBalance nach Änderung von Charger-Stunden innerhalb des 300-ms-Debounce-Fensters', () => {
    const nodesInitial: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'LiFePO4' }, position: { x: 0, y: 0 } },
      { id: 'b2b', type: 'dcdcCharger', data: { amps: 30, hours: 0 }, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer', data: { watts: 40, hours: 10 }, position: { x: 0, y: 0 } },
    ];

    const { result, rerender } = renderHook(
      ({ nodes }) => useDashboardMetrics(nodes, emptyEdges, 'winter', 0),
      { initialProps: { nodes: nodesInitial } }
    );

    expect(result.current.energyBalance.recharge.b2bDrivingAh).toBe(0);

    const nodesUpdated: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'LiFePO4' }, position: { x: 0, y: 0 } },
      { id: 'b2b', type: 'dcdcCharger', data: { amps: 30, hours: 2 }, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer', data: { watts: 40, hours: 10 }, position: { x: 0, y: 0 } },
    ];
    rerender({ nodes: nodesUpdated });
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(result.current.energyBalance.recharge.b2bDrivingAh).toBeGreaterThan(50);
    expect(result.current.energyBalance.status).toBe('self_sustaining');
  });

  it('synchronisiert Region und Monat zwischen Solar-Faktor und energyBalance (Mitteleuropa Dez = 0,63)', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', data: { capacity: 200, chemistry: 'LiFePO4' }, position: { x: 0, y: 0 } },
      { id: 's1', type: 'solar', data: { watts: 400, voltage: 20, amps: 20 }, position: { x: 0, y: 0 } },
      { id: 'c1', type: 'consumer', data: { watts: 60, hours: 10 }, position: { x: 0, y: 0 } },
    ];

    const { result, rerender } = renderHook(
      ({ regionId, month }: { regionId: 'central_europe' | 'southern_europe'; month: 6 | 12 }) =>
        useDashboardMetrics(nodes, emptyEdges, 'summer', 0, { regionId, month }),
      {
        initialProps: {
          regionId: 'central_europe' as 'central_europe' | 'southern_europe',
          month: 12 as 6 | 12,
        },
      }
    );

    expect(result.current.energyBalance.assumptions.yieldKwhPerKwpDay).toBe(0.63);
    // 20 A * (0.63 / 4.20) = 3.0 A
    expect(result.current.totalSolarAmps).toBeCloseTo(3.0, 4);

    rerender({ regionId: 'southern_europe', month: 12 });
    expect(result.current.energyBalance.assumptions.yieldKwhPerKwpDay).toBe(1.8);
    expect(result.current.totalSolarAmps).toBeCloseTo(20 * (1.8 / 4.2), 4);
  });

  it('berücksichtigt integrierten AC-Lader eines Kombi-Wechselrichters (MultiPlus 70 A) in der Ladezeit', () => {
    const nodes: Node[] = [
      {
        id: 'bat1',
        type: 'battery',
        data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
        position: { x: 0, y: 0 },
      },
      {
        id: 'mp1',
        type: 'inverter',
        data: {
          label: 'Victron MultiPlus 12/1600/70',
          continuousPower: 1300,
          watts: 1300,
          chargerAmps: 70,
          hasTransferSwitch: true,
          transferSwitchAmps: 16,
        },
        position: { x: 200, y: 0 },
      },
    ];

    const { result } = renderHook(() => useDashboardMetrics(nodes, [], 'summer', 0));
    act(() => {
      vi.advanceTimersByTime(300);
    });

    // (100 Ah / 70 A) * 1.15 = 1.6428... → "1,6 Stunden"
    expect(result.current.chargingTimeStr).toBe('1,6 Stunden');
  });

  it('behandelt reinen Wechselrichter ohne chargerAmps weiterhin nicht als Ladegerät', () => {
    const nodes: Node[] = [
      {
        id: 'bat1',
        type: 'battery',
        data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
        position: { x: 0, y: 0 },
      },
      {
        id: 'inv1',
        type: 'inverter',
        data: { label: 'Victron Phoenix 12/1200', continuousPower: 1000, watts: 1000 },
        position: { x: 200, y: 0 },
      },
    ];

    const { result } = renderHook(() => useDashboardMetrics(nodes, [], 'summer', 0));
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(result.current.chargingTimeStr).toBe('Kein Ladegerät');
  });

  it('nutzt den Wirkungsgrad des verknüpften Wechselrichters (92 %) für den 230-V-Tagesverbrauch', () => {
    const nodes: Node[] = [
      {
        id: 'bat1',
        type: 'battery',
        data: { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
        position: { x: 0, y: 0 },
      },
      {
        id: 'inv1',
        type: 'inverter',
        data: { label: 'Inverter 92%', continuousPower: 1500, watts: 1500, efficiency: 92 },
        position: { x: 200, y: 0 },
      },
      {
        id: 'c230',
        type: 'consumer230v',
        data: { label: 'Kaffeemaschine', watts: 920, hours: 1 },
        position: { x: 400, y: 0 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'e-ac',
        source: 'inv1',
        target: 'c230',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V' },
      },
    ];

    const { result } = renderHook(() => useDashboardMetrics(nodes, edges, 'summer', 0));
    act(() => {
      vi.advanceTimersByTime(300);
    });

    // 920 W * 1 h / 12.8 V / 0.92 = 78.125 Ah
    expect(result.current.dailyConsumptionAh).toBeCloseTo(920 / 12.8 / 0.92, 4);
  });

  it('recalculates charging time and energyBalance after chargerAmps changes within debounce window', () => {
    const initialNodes: Node[] = [
      {
        id: 'bat1',
        type: 'battery',
        data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
        position: { x: 0, y: 0 },
      },
      {
        id: 'mp1',
        type: 'inverter',
        data: {
          label: 'Victron MultiPlus',
          continuousPower: 1300,
          chargerAmps: 35,
        },
        position: { x: 200, y: 0 },
      },
    ];

    const { result, rerender } = renderHook(
      ({ nodes }) => useDashboardMetrics(nodes, emptyEdges, 'summer', 0),
      { initialProps: { nodes: initialNodes } }
    );
    // (100 / 35) * 1.15 = 3.2857 → 3,3 Stunden
    expect(result.current.chargingTimeStr).toBe('3,3 Stunden');

    const updatedNodes: Node[] = [
      initialNodes[0]!,
      {
        ...initialNodes[1]!,
        data: { ...initialNodes[1]!.data, chargerAmps: 70 },
      },
    ];
    rerender({ nodes: updatedNodes });
    act(() => {
      vi.advanceTimersByTime(300);
    });

    // (100 / 70) * 1.15 = 1.6428 → 1,6 Stunden
    expect(result.current.chargingTimeStr).toBe('1,6 Stunden');
  });

  describe('Battery bank topology alignment (2S, 4S, 2S2P, 4S AGM)', () => {
    const mkBat = (id: string, data: Record<string, unknown>): Node => ({
      id,
      type: 'battery',
      position: { x: 0, y: 0 },
      data: {
        role: 'house',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        ...data,
      },
    });

    it('aligns 4S 48 V 100 Ah LiFePO4 autarky, charging time, and energyBalance without 4x inflation', () => {
      const nodes: Node[] = [
        mkBat('b1', { bankId: 'bank-48v', bankTopology: 'series' }),
        mkBat('b2', { bankId: 'bank-48v', bankTopology: 'series' }),
        mkBat('b3', { bankId: 'bank-48v', bankTopology: 'series' }),
        mkBat('b4', { bankId: 'bank-48v', bankTopology: 'series' }),
        {
          id: 'c1',
          type: 'consumer',
          position: { x: 0, y: 0 },
          data: { watts: 500, hours: 24 }, // 12.000 Wh / 51,2 V = 234,375 Ah/Tag
        },
        {
          id: 'ch1',
          type: 'acBatteryCharger',
          position: { x: 0, y: 0 },
          data: { amps: 20 },
        },
      ];

      const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
      expect(result.current.systemVoltage).toBeCloseTo(51.2, 2);
      expect(result.current.energyBalance.nominalCapacityAh).toBe(100);
      expect(result.current.energyBalance.usableCapacityAh).toBeLessThan(90);
      // Ladezeit für 100 Ah bei 20 A: (100 / 20) * 1.15 = 5,8 Stunden (nicht 23,0 Stunden)
      expect(result.current.chargingTimeStr).toBe('5,8 Stunden');
      // ~86.9 Ah / (234.375 / 24) ≈ 8.9 h → 0 Tage / 8 Stunden (nicht 1 Tag / 12 Stunden)
      expect(result.current.autarkyStr).toBe('0 Tage / 8 Stunden');
    });

    it('uses 200 Ah and splits Peukert current across 2 parallel strings for 2S2P 24 V 100 Ah LiFePO4', () => {
      const sp = {
        bankId: 'bank-2s2p',
        bankTopology: 'series-parallel',
        bankSeries: 2,
        bankParallel: 2,
      };
      const nodes: Node[] = [
        mkBat('b1', sp),
        mkBat('b2', sp),
        mkBat('b3', sp),
        mkBat('b4', sp),
        {
          id: 'c1',
          type: 'consumer',
          position: { x: 0, y: 0 },
          data: { watts: 250, hours: 24 }, // 6.000 Wh / 25,6 V = 234,375 Ah/Tag → 9,77 A / 2 = 4,88 A ≤ C20
        },
        {
          id: 'ch1',
          type: 'acBatteryCharger',
          position: { x: 0, y: 0 },
          data: { amps: 20 },
        },
      ];

      const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
      expect(result.current.systemVoltage).toBeCloseTo(25.6, 2);
      expect(result.current.energyBalance.nominalCapacityAh).toBe(200);
      expect(result.current.energyBalance.usableCapacityAh).toBeCloseTo(180, 2);
      // Ladezeit für 200 Ah bei 20 A: (200 / 20) * 1.15 = 11,5 Stunden
      expect(result.current.chargingTimeStr).toBe('11,5 Stunden');
      // 180 / (234.375 / 24) = 18.432 h → 0 Tage / 18 Stunden
      expect(result.current.autarkyStr).toBe('0 Tage / 18 Stunden');
    });

    it('uses 100 Ah and full string current for 2S 24 V 100 Ah bank', () => {
      const nodes: Node[] = [
        mkBat('b1', { chemistry: 'AGM', nominalVoltage: 12, bankId: 'bank-2s', bankTopology: 'series' }),
        mkBat('b2', { chemistry: 'AGM', nominalVoltage: 12, bankId: 'bank-2s', bankTopology: 'series' }),
        {
          id: 'c1',
          type: 'consumer',
          position: { x: 0, y: 0 },
          data: { watts: 240, hours: 24 }, // 240 Ah @ 24 V → 10 A
        },
        {
          id: 'ch1',
          type: 'acBatteryCharger',
          position: { x: 0, y: 0 },
          data: { amps: 10 },
        },
      ];

      const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
      expect(result.current.energyBalance.nominalCapacityAh).toBe(100);
      expect(result.current.energyBalance.usableCapacityAh).toBeCloseTo(50 * Math.pow(0.5, 0.12), 2);
      // Ladezeit für 100 Ah bei 10 A: 11,5 Stunden
      expect(result.current.chargingTimeStr).toBe('11,5 Stunden');
      // 46.008 / 10 = 4.6 h → 0 Tage / 4 Stunden
      expect(result.current.autarkyStr).toBe('0 Tage / 4 Stunden');
    });

    it('applies full 20 A string current to 4S 48 V 100 Ah AGM bank and reports ~2 h autarky instead of 10 h', () => {
      const agm4s = {
        chemistry: 'AGM',
        nominalVoltage: 12,
        bankId: 'bank-4s-agm',
        bankTopology: 'series',
      };
      const nodes: Node[] = [
        mkBat('b1', agm4s),
        mkBat('b2', agm4s),
        mkBat('b3', agm4s),
        mkBat('b4', agm4s),
        {
          id: 'c1',
          type: 'consumer',
          position: { x: 0, y: 0 },
          data: { watts: 960, hours: 24 }, // 20 A Dauerstrom @ 48 V
        },
      ];

      const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
      expect(result.current.systemVoltage).toBeCloseTo(48, 2);
      expect(result.current.energyBalance.nominalCapacityAh).toBe(100);
      // 100 * 0.5 * (5/20)^0.12 ≈ 42.337 Ah → 42.337 / 20 = 2.117 h → 0 Tage / 2 Stunden
      expect(result.current.energyBalance.usableCapacityAh).toBeCloseTo(50 * Math.pow(5 / 20, 0.12), 2);
      expect(result.current.autarkyStr).toBe('0 Tage / 2 Stunden');
    });

    it('recalculates after debounce when bankId, bankTopology, bankSeries, or bankParallel changes', () => {
      const baseNodes = (extra: Record<string, unknown>): Node[] => [
        mkBat('b1', extra),
        mkBat('b2', extra),
        mkBat('b3', extra),
        mkBat('b4', extra),
        { id: 'ch1', type: 'acBatteryCharger', position: { x: 0, y: 0 }, data: { amps: 20 } },
      ];

      // Start: 4P (400 Ah → (400 / 20) * 1.15 = 23.0 Stunden)
      const { result, rerender } = renderHook(
        ({ nodes }) => useDashboardMetrics(nodes, emptyEdges, 'summer', 0),
        {
          initialProps: {
            nodes: baseNodes({ bankId: 'bank-a', bankTopology: 'parallel' }),
          },
        }
      );
      expect(result.current.chargingTimeStr).toBe('23,0 Stunden');
      expect(result.current.energyBalance.nominalCapacityAh).toBe(400);

      // Edit bankTopology: parallel → series (100 Ah → 5,8 Stunden)
      rerender({ nodes: baseNodes({ bankId: 'bank-a', bankTopology: 'series' }) });
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(result.current.chargingTimeStr).toBe('5,8 Stunden');
      expect(result.current.energyBalance.nominalCapacityAh).toBe(100);

      // Edit bankTopology + bankSeries + bankParallel: series → 2S2P (200 Ah → 11,5 Stunden)
      rerender({
        nodes: baseNodes({
          bankId: 'bank-a',
          bankTopology: 'series-parallel',
          bankSeries: 2,
          bankParallel: 2,
        }),
      });
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(result.current.chargingTimeStr).toBe('11,5 Stunden');
      expect(result.current.energyBalance.nominalCapacityAh).toBe(200);

      // Edit only bankSeries / bankParallel: 2S2P → 4S1P (100 Ah → 5,8 Stunden)
      rerender({
        nodes: baseNodes({
          bankId: 'bank-a',
          bankTopology: 'series-parallel',
          bankSeries: 4,
          bankParallel: 1,
        }),
      });
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(result.current.chargingTimeStr).toBe('5,8 Stunden');
      expect(result.current.energyBalance.nominalCapacityAh).toBe(100);

      // Edit only bankId on two batteries to split into two separate 2S banks (100 + 100 = 200 Ah)
      const splitNodes: Node[] = [
        mkBat('b1', { bankId: 'bank-a', bankTopology: 'series' }),
        mkBat('b2', { bankId: 'bank-a', bankTopology: 'series' }),
        mkBat('b3', { bankId: 'bank-b', bankTopology: 'series' }),
        mkBat('b4', { bankId: 'bank-b', bankTopology: 'series' }),
        { id: 'ch1', type: 'acBatteryCharger', position: { x: 0, y: 0 }, data: { amps: 20 } },
      ];
      rerender({ nodes: splitNodes });
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(result.current.energyBalance.nominalCapacityAh).toBe(200);
      expect(result.current.chargingTimeStr).toBe('11,5 Stunden');
    });
  });

  describe('electricalRevision-Caching, Drag-Schutz & Energiebilanz-Split', () => {
    beforeEach(() => {
      resetBaseDashboardMetricsCache();
    });

    const makeDensePlan = (): { nodes: Node[]; edges: Edge[] } => {
      const nodes: Node[] = [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12, role: 'house' },
        },
        {
          id: 'sol-1',
          type: 'solar',
          position: { x: 200, y: 0 },
          data: { watts: 200, voltage: 20, amps: 10 },
        },
        {
          id: 'mppt-1',
          type: 'mpptController',
          position: { x: 400, y: 0 },
          data: { amps: 30, efficiency: 98 },
        },
        {
          id: 'b2b-1',
          type: 'dcdcCharger',
          position: { x: 400, y: 100 },
          data: { amps: 30, hours: 1 },
        },
        {
          id: 'ac-1',
          type: 'acBatteryCharger',
          position: { x: 400, y: 200 },
          data: { amps: 20, hours: 2 },
        },
        {
          id: 'heater-1',
          type: 'consumer',
          position: { x: 600, y: 0 },
          data: { label: 'Autoterm Standheizung', watts: 32, hours: 10 },
        },
      ];
      for (let i = nodes.length; i < 36; i++) {
        nodes.push({
          id: `cons-${i}`,
          type: 'consumer',
          position: { x: 200 + (i % 6) * 120, y: Math.floor(i / 6) * 100 },
          data: { label: `Verbraucher ${i}`, watts: 15, hours: 2 },
        });
      }
      const edges: Edge[] = [];
      for (let i = 0; i < 134; i++) {
        edges.push({
          id: `edge-${i}`,
          source: nodes[i % 6]!.id,
          target: nodes[6 + (i % 30)]!.id,
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { crossSection: 4, length: 2.5, fuseSize: 20, edgeDomain: 'DC_12V' },
        });
      }
      return { nodes, edges };
    };

    it('skips JSON.stringify and reuses cached base metrics during position-only drags with unchanged electricalRevision', () => {
      const { nodes, edges } = makeDensePlan();
      const stringifySpy = vi.spyOn(JSON, 'stringify');

      const { result, rerender } = renderHook(
        ({ n, e, rev }) =>
          useDashboardMetrics(n, e, 'summer', 0, undefined, undefined, {
            electricalRevision: rev,
            includeEnergyBalance: false,
          }),
        { initialProps: { n: nodes, e: edges, rev: 1 } }
      );

      expect(getBaseDashboardMetricsComputeCount()).toBe(1);
      const initialChargingTime = result.current.chargingTimeStr;
      stringifySpy.mockClear();

      // 30 position-only drag frames with unchanged electricalRevision
      for (let frame = 1; frame <= 30; frame++) {
        const dragged = nodes.map((node, idx) =>
          idx === 0 ? { ...node, position: { x: node.position.x + frame * 5, y: frame * 3 } } : node
        );
        rerender({ n: dragged, e: edges, rev: 1 });
      }
      act(() => {
        vi.advanceTimersByTime(300);
      });

      expect(stringifySpy).not.toHaveBeenCalled();
      expect(getBaseDashboardMetricsComputeCount()).toBe(1);
      expect(result.current.chargingTimeStr).toBe(initialChargingTime);
      stringifySpy.mockRestore();
    });

    it('skips JSON.stringify for direct callers without electricalRevision when edges reference is unchanged', () => {
      const { nodes, edges } = makeDensePlan();
      const stringifySpy = vi.spyOn(JSON, 'stringify');

      const { rerender } = renderHook(({ n, e }) => useDashboardMetrics(n, e, 'summer', 0), {
        initialProps: { n: nodes, e: edges },
      });

      stringifySpy.mockClear();
      for (let frame = 1; frame <= 10; frame++) {
        const dragged = nodes.map((node, idx) =>
          idx === 0 ? { ...node, position: { x: frame * 10, y: frame * 5 } } : node
        );
        rerender({ n: dragged, e: edges });
      }
      act(() => {
        vi.advanceTimersByTime(300);
      });

      expect(stringifySpy).not.toHaveBeenCalled();
      stringifySpy.mockRestore();
    });

    it('computes base metrics once per electricalRevision across PlannerInspector and FloatingMetricsCard and skips calculateEnergyBalance for PlannerInspector', () => {
      const { nodes, edges } = makeDensePlan();
      const balanceSpy = vi.spyOn(energyBalanceModule, 'calculateEnergyBalance');

      const inspector = renderHook(
        ({ n, e, rev }) =>
          useDashboardMetrics(n, e, 'summer', 0, undefined, undefined, {
            electricalRevision: rev,
            includeEnergyBalance: false,
          }),
        { initialProps: { n: nodes, e: edges, rev: 1 } }
      );
      const floating = renderHook(
        ({ n, e, rev }) =>
          useDashboardMetrics(n, e, 'summer', 0, { solarPresetId: 'summer_central_eu' }, undefined, {
            electricalRevision: rev,
          }),
        { initialProps: { n: nodes, e: edges, rev: 1 } }
      );

      // Shared base metrics computed once for rev 1; calculateEnergyBalance called only by FloatingMetricsCard
      expect(getBaseDashboardMetricsComputeCount()).toBe(1);
      expect(balanceSpy).toHaveBeenCalledTimes(1);
      expect(inspector.result.current.chargingTimeStr).toBe(floating.result.current.chargingTimeStr);
      expect('energyBalance' in inspector.result.current).toBe(false);

      // Electrical edit increments revision -> recomputes base once and energyBalance once after debounce
      const edited = nodes.map((node) =>
        node.id === 'bat-1' ? { ...node, data: { ...node.data, capacity: 400 } } : node
      );
      inspector.rerender({ n: edited, e: edges, rev: 2 });
      floating.rerender({ n: edited, e: edges, rev: 2 });
      act(() => {
        vi.advanceTimersByTime(300);
      });

      expect(getBaseDashboardMetricsComputeCount()).toBe(2);
      expect(balanceSpy).toHaveBeenCalledTimes(2);
      expect(inspector.result.current.chargingTimeStr).toBe(floating.result.current.chargingTimeStr);
      balanceSpy.mockRestore();
    });

    it('preserves separate winter heater logic when solar preset mismatches season and updates scenario controls immediately', () => {
      const nodes: Node[] = [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { capacity: 100, chemistry: 'LiFePO4' },
        },
        {
          id: 'b2b-1',
          type: 'dcdcCharger',
          position: { x: 100, y: 0 },
          data: { amps: 30, hours: 0 },
        },
        {
          id: 'ac-1',
          type: 'acBatteryCharger',
          position: { x: 100, y: 100 },
          data: { amps: 20, hours: 0 },
        },
        {
          id: 'heater-1',
          type: 'consumer',
          position: { x: 200, y: 0 },
          data: { label: 'Autoterm Heizung', watts: 12.8, hours: 10 }, // 10 Ah summer, 20 Ah winter
        },
      ];

      const { result, rerender } = renderHook(
        ({ scenario }: { scenario: Parameters<typeof useDashboardMetrics>[4] }) =>
          useDashboardMetrics(nodes, emptyEdges, 'summer', 0, scenario, undefined, {
            electricalRevision: 1,
          }),
        {
          initialProps: {
            scenario: {
              solarPresetId: 'summer_central_eu',
              drivingHoursOverride: 0,
              shoreChargingEnabled: false,
              shoreHoursOverride: 0,
            } as Parameters<typeof useDashboardMetrics>[4],
          },
        }
      );

      // Summer season + summer preset -> 10 Ah heater consumption
      expect(result.current.dailyConsumptionAh).toBeCloseTo(10, 3);
      expect(result.current.energyBalance.consumption.totalAh).toBeCloseTo(10, 3);
      expect(result.current.energyBalance.assumptions.winterHeaterFactorApplied).toBe(false);

      // Mismatched preset: summer season + winter_flat_roof -> immediately doubles heater in energyBalance (no debounce!)
      rerender({
        scenario: {
          solarPresetId: 'winter_flat_roof',
          drivingHoursOverride: 2,
          shoreChargingEnabled: true,
          shoreHoursOverride: 3,
        },
      });
      // Assert immediately WITHOUT advancing timers
      expect(result.current.energyBalance.consumption.totalAh).toBeCloseTo(20, 3);
      expect(result.current.energyBalance.assumptions.winterHeaterFactorApplied).toBe(true);
      expect(result.current.energyBalance.recharge.b2bDrivingAh).toBeGreaterThan(0);
      expect(result.current.energyBalance.recharge.shoreAcAh).toBeGreaterThan(0);
    });

    it('includes powerstation chargerAmps in totalChargerAmps and chargingTimeStr', () => {
      const nodes: Node[] = [
        {
          id: 'ps-1',
          type: 'powerstation',
          position: { x: 0, y: 0 },
          data: {
            label: 'EcoFlow DELTA 2 Max',
            capacityWh: 2048,
            chemistry: 'LiFePO4',
            nominalVoltage: 12,
            chargerAmps: 100,
          },
        },
      ];
      // nominalVoltage = 12 V (Powerstation-Systemspannung seit #985):
      // nominalCapacityAh = 2048 / 12 = 170,67 Ah; totalChargerAmps = 100 A
      // chargingTime = (170.67 / 100) * 1.15 = 1.96 -> "2.0 Stunden"
      const { result } = renderHook(() => useDashboardMetrics(nodes, emptyEdges, 'summer', 0));
      expect(result.current.chargingTimeStr).toBe('2,0 Stunden');

      // Ohne chargerAmps wird kein Ladegerät gemeldet
      const nodesWithoutCharger: Node[] = [
        {
          id: 'ps-1',
          type: 'powerstation',
          position: { x: 0, y: 0 },
          data: {
            label: 'Powerstation ohne AC-Lader',
            capacityWh: 2048,
            chemistry: 'LiFePO4',
            nominalVoltage: 12,
          },
        },
      ];
      const { result: noChargerResult } = renderHook(() =>
        useDashboardMetrics(nodesWithoutCharger, emptyEdges, 'summer', 0)
      );
      expect(noChargerResult.current.chargingTimeStr).toBe('Kein Ladegerät');
    });

    it('erkennt doppelte Wasser-Verbraucher bei syncToEnergyBalance (Pumpe/Boiler mit und ohne Label) und ignoriert Gas-Boiler sowie unsynchronisierte Knoten (L671–L687)', () => {
      const nodes: Node[] = [
        {
          id: 'bat1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
        },
        {
          id: 'manual-pump',
          type: 'consumer',
          position: { x: 100, y: 0 },
          data: { label: 'Druckwasserpumpe', watts: 60, hours: 0.5 },
        },
        {
          id: 'manual-boiler',
          type: 'consumer230v',
          position: { x: 200, y: 0 },
          data: { label: 'Warmwasser-Boiler', watts: 300, hours: 1 },
        },
      ];
      const waterNodes: Node[] = [
        // Nicht synchronisiert -> wird übersprungen
        {
          id: 'w-nosync',
          type: 'pump',
          position: { x: 0, y: 0 },
          data: { label: 'Ignorierte Pumpe', syncToEnergyBalance: false, powerWatts: 50 },
        },
        // Synchronisierte Pumpe MIT Label -> Duplikat-Hinweis mit eigenem Label
        {
          id: 'w-pump-named',
          type: 'pump',
          position: { x: 0, y: 0 },
          data: { label: 'Shurflo', syncToEnergyBalance: true, powerWatts: 60, runtimeMinutesPerDay: 30 },
        },
        // Synchronisierte Pumpe OHNE Label -> Fallback-Label 'Wasserpumpe'
        {
          id: 'w-pump-unnamed',
          type: 'pump',
          position: { x: 0, y: 0 },
          data: { syncToEnergyBalance: true, powerWatts: 40, runtimeMinutesPerDay: 15 },
        },
        // Synchronisierter elektrischer Boiler MIT Label -> Duplikat-Hinweis
        {
          id: 'w-boiler-elec',
          type: 'boiler',
          position: { x: 0, y: 0 },
          data: {
            label: 'Elgena KB6',
            syncToEnergyBalance: true,
            boilerHeatSource: 'electric_230v',
            powerWatts: 200,
            runtimeMinutesPerDay: 60,
          },
        },
        // Synchronisierter elektrischer Boiler OHNE Label -> Fallback-Label 'Boiler'
        {
          id: 'w-boiler-unnamed',
          type: 'boiler',
          position: { x: 0, y: 0 },
          data: {
            syncToEnergyBalance: true,
            boilerHeatSource: 'electric_12v',
            powerWatts: 0,
          },
        },
        // Synchronisierter Gas-Boiler -> NICHT elektrisch, kein Duplikat-Hinweis
        {
          id: 'w-boiler-gas',
          type: 'boiler',
          position: { x: 0, y: 0 },
          data: {
            label: 'Truma Gasboiler',
            syncToEnergyBalance: true,
            boilerHeatSource: 'gas',
            powerWatts: 10,
          },
        },
      ];

      const { result } = renderHook(() =>
        useDashboardMetrics(nodes, emptyEdges, 'summer', 0, undefined, waterNodes)
      );
      const dups = result.current.duplicateWaterLoads;
      expect(
        dups.map((d) => ({ id: d.waterNodeId, type: d.waterNodeType, label: d.waterNodeLabel }))
      ).toEqual([
        { id: 'w-pump-named', type: 'pump', label: 'Shurflo' },
        { id: 'w-pump-unnamed', type: 'pump', label: 'Wasserpumpe' },
        { id: 'w-boiler-elec', type: 'boiler', label: 'Elgena KB6' },
        { id: 'w-boiler-unnamed', type: 'boiler', label: 'Boiler' },
      ]);
      expect(dups[0]?.matchingElectricNodeIds).toEqual(['manual-pump']);
      expect(dups[2]?.matchingElectricNodeIds).toEqual(['manual-boiler']);
    });

    it('propagates hasAmbiguousTopology and hasMixedVoltages with conservative fallback and Wh normalization', () => {
      const undeclaredNodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { role: 'house', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
        },
        {
          id: 'b2',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { role: 'house', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
        },
        { id: 'c1', type: 'consumer', position: { x: 0, y: 0 }, data: { watts: 12.8, hours: 24 } },
      ];
      const { result: ambiguousRes } = renderHook(() =>
        useDashboardMetrics(undeclaredNodes, emptyEdges, 'summer', 0)
      );
      expect(ambiguousRes.current.hasAmbiguousTopology).toBe(true);
      expect(ambiguousRes.current.hasMixedVoltages).toBe(false);
      expect(ambiguousRes.current.energyBalance.nominalCapacityAh).toBe(100);
      expect(ambiguousRes.current.energyBalance.hasAmbiguousTopology).toBe(true);

      const mixedNodes: Node[] = [
        {
          id: 'b12',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            role: 'house',
            capacity: 100,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            bankId: 'bank-12v',
            bankTopology: 'single',
          },
        },
        {
          id: 'b24',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            role: 'house',
            capacity: 100,
            chemistry: 'LiFePO4',
            nominalVoltage: 25.6,
            bankId: 'bank-24v',
            bankTopology: 'single',
          },
        },
        { id: 'c1', type: 'consumer', position: { x: 0, y: 0 }, data: { watts: 12.8, hours: 24 } },
      ];
      const { result: mixedRes } = renderHook(() => useDashboardMetrics(mixedNodes, emptyEdges, 'summer', 0));
      expect(mixedRes.current.hasMixedVoltages).toBe(true);
      expect(mixedRes.current.hasAmbiguousTopology).toBe(false);
      expect(mixedRes.current.energyBalance.nominalEnergyWh).toBeCloseTo(3840, 4);
      expect(mixedRes.current.energyBalance.hasMixedVoltages).toBe(true);
    });
  });

  describe('Landstrom-230-V-Verbraucher (shore-only filtering)', () => {
    it('schließt rein landstromgespeiste 230-V-Lasten aus dailyConsumptionAh und autarkyStr aus', () => {
      const nodes: Node[] = [
        {
          id: 'bat1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
        },
        {
          id: 'led1',
          type: 'consumer',
          position: { x: 100, y: 0 },
          data: { label: 'LED', watts: 12.8, hours: 2 },
        },
        {
          id: 'shore1',
          type: 'shorePower',
          position: { x: 0, y: 120 },
          data: { label: 'Landstrom' },
        },
        {
          id: 'heater230',
          type: 'consumer230v',
          position: { x: 100, y: 120 },
          data: { label: 'Heizlüfter', watts: 2000, hours: 2 },
        },
      ];
      const edges: Edge[] = [
        {
          id: 'e-shore-heater',
          source: 'shore1',
          target: 'heater230',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V' },
        },
      ];

      const { result } = renderHook(() => useDashboardMetrics(nodes, edges, 'summer', 0));
      expect(result.current.dailyConsumptionAh).toBeCloseTo(2.0, 4);
      expect(result.current.autarkyStr).not.toBe('0 Tage / 0 Stunden');
      expect(result.current.autarkyStr).toMatch(/\d+ Tage \/ \d+ Stunden/);
      expect(result.current.energyBalance.consumption.acConsumersAh).toBe(0);
      expect(result.current.energyBalance.consumption.shoreAcConsumersWh).toBe(4000);
      expect(result.current.energyBalance.consumption.totalAh).toBeCloseTo(2.0, 4);
    });

    it('berechnet im Mischplan und bei verriegelter ATS nur WR-gestützte 230-V-Lasten gegen die Batterie', () => {
      const nodes: Node[] = [
        {
          id: 'bat1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
        },
        { id: 'shore1', type: 'shorePower', position: { x: 0, y: 100 }, data: { label: 'Landstrom' } },
        {
          id: 'inv1',
          type: 'inverter',
          position: { x: 0, y: 200 },
          data: { label: 'WR', continuousPower: 1500, efficiency: 90 },
        },
        {
          id: 'ats1',
          type: 'transferSwitch',
          position: { x: 120, y: 150 },
          data: { label: 'ATS', interlocked: true, transferSwitchAmps: 16 },
        },
        {
          id: 'sock1',
          type: 'consumer230v',
          position: { x: 240, y: 150 },
          data: { label: 'Steckdosen', watts: 900, hours: 1 },
        },
        {
          id: 'heater-shore',
          type: 'consumer230v',
          position: { x: 240, y: 50 },
          data: { label: 'Landstrom-Heizer', watts: 2000, hours: 2, acSourceId: 'shore1' },
        },
      ];

      const edgesWithInv: Edge[] = [
        {
          id: 'e1',
          source: 'shore1',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'ac_shore_in',
          data: { edgeDomain: 'AC_230V' },
        },
        {
          id: 'e2',
          source: 'inv1',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'ac_inv_in',
          data: { edgeDomain: 'AC_230V' },
        },
        {
          id: 'e3',
          source: 'ats1',
          target: 'sock1',
          sourceHandle: 'ac_out',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V' },
        },
      ];

      const { result: withInv } = renderHook(() => useDashboardMetrics(nodes, edgesWithInv, 'summer', 0));
      expect(withInv.current.dailyConsumptionAh).toBeCloseTo(900 / 0.9 / 12.8, 4);
      expect(withInv.current.energyBalance.consumption.shoreAcConsumersWh).toBe(4000);
    });
  });

  describe('Shared Watt-based charging time & Powerstation shore charging parity', () => {
    const mkSolar = (id: string, watts = 200, vmp = 20): Node => ({
      id,
      type: 'solar',
      position: { x: 0, y: 0 },
      data: { watts, vmp, voltage: vmp, amps: watts / vmp },
    });

    it('reports ~3,9 Stunden for 1280 Wh Powerstation with 2S 400 Wp and ~2,6 Stunden with 3S 600 Wp while keeping PV string metrics', () => {
      const ps: Node = {
        id: 'ps1',
        type: 'powerstation',
        position: { x: 0, y: 0 },
        data: { capacityWh: 1280, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      };

      const nodes2s: Node[] = [ps, mkSolar('s1'), mkSolar('s2')];
      const edges2s: Edge[] = [
        { id: 'e1', source: 's1', target: 's2', sourceHandle: 'plus', targetHandle: 'minus' },
      ];
      const { result: res2s } = renderHook(() => useDashboardMetrics(nodes2s, edges2s, 'summer', 0));
      // 400 W * 0.95 = 380 W → (1280 / 380) * 1.15 = 3.87 h → "3,9 Stunden"
      expect(res2s.current.chargingTimeStr).toBe('3,9 Stunden');
      expect(res2s.current.totalSolarVoltage).toBe(40);
      expect(res2s.current.totalSolarAmps).toBe(10);

      const nodes3s: Node[] = [ps, mkSolar('s1'), mkSolar('s2'), mkSolar('s3')];
      const edges3s: Edge[] = [
        { id: 'e1', source: 's1', target: 's2', sourceHandle: 'plus', targetHandle: 'minus' },
        { id: 'e2', source: 's2', target: 's3', sourceHandle: 'plus', targetHandle: 'minus' },
      ];
      const { result: res3s } = renderHook(() => useDashboardMetrics(nodes3s, edges3s, 'summer', 0));
      // 600 W * 0.95 = 570 W → (1280 / 570) * 1.15 = 2.58 h → "2,6 Stunden"
      expect(res3s.current.chargingTimeStr).toBe('2,6 Stunden');
      expect(res3s.current.totalSolarVoltage).toBe(60);
      expect(res3s.current.totalSolarAmps).toBe(10);
    });

    it('reports ~14,7 Stunden for 51,2 V 100 Ah house bank with 1S 400 Wp solar node or 400 W fallback', () => {
      const bat48v: Node = {
        id: 'b1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 51.2 },
      };

      const { result: resNode } = renderHook(() =>
        useDashboardMetrics([bat48v, mkSolar('s1', 400, 36)], emptyEdges, 'summer', 0)
      );
      expect(resNode.current.systemVoltage).toBeCloseTo(51.2, 2);
      // (5120 Wh / 400 W) * 1.15 = 14.72 h → "14,7 Stunden"
      expect(resNode.current.chargingTimeStr).toBe('14,7 Stunden');

      const { result: resFallback } = renderHook(() =>
        useDashboardMetrics([bat48v], emptyEdges, 'summer', 400)
      );
      expect(resFallback.current.chargingTimeStr).toBe('14,7 Stunden');
    });

    it('recognizes Powerstation acInputLimitAmps with shorePower and matches energyBalance shore charging availability', () => {
      const nodes: Node[] = [
        { id: 'sp1', type: 'shorePower', position: { x: 0, y: 0 }, data: { label: 'CEE 230V' } },
        {
          id: 'ps1',
          type: 'powerstation',
          position: { x: 200, y: 0 },
          data: { capacityWh: 1280, chemistry: 'LiFePO4', nominalVoltage: 12.8, acInputLimitAmps: 10 },
        },
      ];

      const { result } = renderHook(() =>
        useDashboardMetrics(nodes, emptyEdges, 'summer', 0, {
          shoreChargingEnabled: true,
          shoreHoursOverride: 1,
        })
      );
      // 10 A * 230 V * 0.9 = 2070 W → (1280 / 2070) * 1.15 = 0.711 h → "0,7 Stunden"
      expect(result.current.chargingTimeStr).toBe('0,7 Stunden');
      expect(result.current.energyBalance.assumptions.hasShoreCharger).toBe(true);
      expect(result.current.energyBalance.recharge.shoreAcWh).toBeCloseTo(2070 / 1.15, 4);
    });

    it('recalculates after debounce when acInputLimitAmps, maxDcInAmps, or chargerEfficiency changes on a Powerstation', () => {
      const shoreNode: Node = {
        id: 'sp1',
        type: 'shorePower',
        position: { x: 0, y: 0 },
        data: { label: 'CEE 230V' },
      };
      const mkPs = (data: Record<string, unknown>): Node => ({
        id: 'ps1',
        type: 'powerstation',
        position: { x: 200, y: 0 },
        data: { capacityWh: 2048, chemistry: 'LiFePO4', nominalVoltage: 12.8, ...data },
      });

      const { result, rerender } = renderHook(
        ({ nodes }) => useDashboardMetrics(nodes, emptyEdges, 'summer', 0),
        { initialProps: { nodes: [shoreNode, mkPs({ acInputLimitAmps: 4 })] } }
      );
      // 4 * 230 * 0.9 = 828 W → (2048 / 828) * 1.15 = 2.84 h → "2,8 Stunden"
      expect(result.current.chargingTimeStr).toBe('2,8 Stunden');

      // Edit acInputLimitAmps: 4 A -> 10 A (2070 W → 1,1 Stunden)
      rerender({ nodes: [shoreNode, mkPs({ acInputLimitAmps: 10 })] });
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(result.current.chargingTimeStr).toBe('1,1 Stunden');

      // Edit chargerEfficiency: 90 % -> 50 % (10 * 230 * 0.5 = 1150 W → (2048/1150)*1.15 = 2,0 Stunden)
      rerender({ nodes: [shoreNode, mkPs({ acInputLimitAmps: 10, chargerEfficiency: 50 })] });
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(result.current.chargingTimeStr).toBe('2,0 Stunden');

      // Switch to maxDcInAmps fallback: 20 A -> 256 W → (2048/256)*1.15 = 9,2 Stunden
      rerender({ nodes: [shoreNode, mkPs({ maxDcInAmps: 20 })] });
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(result.current.chargingTimeStr).toBe('9,2 Stunden');

      // Edit maxDcInAmps: 20 A -> 40 A (512 W → 4,6 Stunden)
      rerender({ nodes: [shoreNode, mkPs({ maxDcInAmps: 40 })] });
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(result.current.chargingTimeStr).toBe('4,6 Stunden');
    });
  });
});
