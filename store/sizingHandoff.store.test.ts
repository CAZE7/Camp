import { beforeEach, describe, expect, it } from 'vitest';
import { usePlannerStore } from './usePlannerStore';
import type { SizingHandoffState } from '../lib/sizingHandoff';

describe('usePlannerStore.applySizingHandoff', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      plannerErrors: [],
    });
  });

  it('creates missing battery, solar, and heater nodes in a single undoable step', () => {
    const handoff: SizingHandoffState = {
      battery: {
        recommendedNominalAh: 200,
        chemistry: 'LiFePO4',
        systemVoltageV: 12,
        chargeCurrentA: 40,
        dailyEnergyWh: 1200,
        autonomyDays: 2,
        updatedAt: 1000,
      },
      roofSolar: {
        totalWatts: 400,
        panelCount: 2,
        updatedAt: 2000,
      },
      heater: {
        heaterId: 'autoterm-2d',
        heaterName: 'Autoterm Air 2D (Diesel)',
        heaterClassKw: 2,
        fuelType: 'Diesel',
        heatLoadW: 1600,
        electricWatts: 40,
        updatedAt: 3000,
      },
    };

    const result = usePlannerStore.getState().applySizingHandoff(handoff);
    expect(result.appliedCount).toBe(3);
    expect(result.createdNodeIds).toHaveLength(3);
    expect(result.updatedNodeIds).toHaveLength(0);

    const stateAfter = usePlannerStore.getState();
    expect(stateAfter.nodes).toHaveLength(3);
    expect(stateAfter.historyPast).toHaveLength(1);
    expect(stateAfter.canUndo).toBe(true);

    const battery = stateAfter.nodes.find((n) => n.type === 'battery');
    const solar = stateAfter.nodes.find((n) => n.type === 'solar');
    const heater = stateAfter.nodes.find((n) => n.type === 'consumer');
    expect(battery?.data.capacity).toBe(200);
    expect(battery?.data.chemistry).toBe('LiFePO4');
    expect(solar?.data.watts).toBe(400);
    expect(solar?.data.vmp).toBe(18);
    expect(solar?.data.voltage).toBeUndefined();
    expect(heater?.data.label).toBe('Standheizung 2 kW');
    expect(heater?.data.watts).toBe(40);

    // Single-step undo restores empty schematic
    usePlannerStore.getState().undo();
    expect(usePlannerStore.getState().nodes).toHaveLength(0);
    expect(usePlannerStore.getState().canUndo).toBe(false);
  });

  it('updates existing battery, solar, and heater nodes and flags undersized MPPT controllers', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Aufbaubatterie', capacity: 100, chemistry: 'AGM', role: 'house' },
        },
        {
          id: 'sol-1',
          type: 'solar',
          position: { x: 200, y: 0 },
          data: { label: 'Solarmodul', watts: 100, voltage: 18, amps: 5.6 },
        },
        {
          id: 'mppt-1',
          type: 'mpptController',
          position: { x: 200, y: 150 },
          data: { label: 'MPPT 10A', amps: 10 },
        },
        {
          id: 'heat-1',
          type: 'consumer',
          position: { x: 400, y: 0 },
          data: { label: 'Standheizung', watts: 35, hours: 3 },
        },
      ],
    });

    const result = usePlannerStore.getState().applySizingHandoff({
      battery: {
        recommendedNominalAh: 200,
        chemistry: 'LiFePO4',
        systemVoltageV: 12,
        chargeCurrentA: 40,
        dailyEnergyWh: 1200,
        autonomyDays: 2,
        updatedAt: 100,
      },
      roofSolar: { totalWatts: 300, panelCount: 2, updatedAt: 200 },
      heater: {
        heaterName: 'Autoterm Air 4D (Diesel)',
        heaterClassKw: 4,
        fuelType: 'Diesel',
        heatLoadW: 3200,
        electricWatts: 40,
        updatedAt: 300,
      },
    });

    expect(result.appliedCount).toBe(3);
    expect(result.updatedNodeIds).toEqual(['bat-1', 'sol-1', 'heat-1']);
    expect(result.createdNodeIds).toEqual([]);
    expect(result.undersizedMppt).toHaveLength(1);
    expect(result.undersizedMppt[0]?.nodeId).toBe('mppt-1');

    const state = usePlannerStore.getState();
    expect(state.nodes).toHaveLength(4);
    expect(state.nodes.find((n) => n.id === 'bat-1')?.data.capacity).toBe(200);
    expect(state.nodes.find((n) => n.id === 'sol-1')?.data.watts).toBe(300);
    expect(state.nodes.find((n) => n.id === 'sol-1')?.data.vmp).toBe(18);
    expect(state.nodes.find((n) => n.id === 'sol-1')?.data.voltage).toBeUndefined();
    expect(state.nodes.find((n) => n.id === 'heat-1')?.data.label).toBe('Standheizung 4 kW');
    expect(state.plannerErrors.some((e) => e.nodeIds.includes('mppt-1'))).toBe(true);

    // Single-step undo reverts all updated values
    usePlannerStore.getState().undo();
    const reverted = usePlannerStore.getState();
    expect(reverted.nodes.find((n) => n.id === 'bat-1')?.data.capacity).toBe(100);
    expect(reverted.nodes.find((n) => n.id === 'sol-1')?.data.watts).toBe(100);
    expect(reverted.nodes.find((n) => n.id === 'heat-1')?.data.label).toBe('Standheizung');
  });

  it('creates a new inverter node in one undoable step', () => {
    const result = usePlannerStore.getState().applySizingHandoff({
      inverter: {
        continuousWatts: 220,
        peakSurgeWatts: 700,
        dcInputAmps: 23,
        systemVoltageV: 12,
        updatedAt: 1000,
      },
    });

    expect(result.appliedCount).toBe(1);
    expect(result.createdNodeIds).toHaveLength(1);
    expect(result.updatedNodeIds).toEqual([]);

    const state = usePlannerStore.getState();
    expect(state.nodes).toHaveLength(1);
    expect(state.historyPast).toHaveLength(1);
    const inverter = state.nodes[0];
    expect(inverter?.type).toBe('inverter');
    expect(inverter?.data.label).toBe('220W Wechselrichter');
    expect(inverter?.data.continuousPower).toBe(220);
    expect(inverter?.data.watts).toBe(220);
    expect(inverter?.data.surgePower).toBe(700);

    usePlannerStore.getState().undo();
    expect(usePlannerStore.getState().nodes).toHaveLength(0);
    expect(usePlannerStore.getState().canUndo).toBe(false);
  });

  it('updates only the first inverter node, updates auto labels, preserves custom labels, and reverts in one undo', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'inv-1',
          type: 'inverter',
          position: { x: 0, y: 0 },
          data: { label: '500W Inverter', continuousPower: 500, watts: 500, surgePower: 1000 },
        },
        {
          id: 'inv-2',
          type: 'inverter',
          position: { x: 300, y: 0 },
          data: { label: 'MultiPlus Sitzbank', continuousPower: 1200, watts: 1200, surgePower: 2400 },
        },
      ],
    });

    const result = usePlannerStore.getState().applySizingHandoff({
      inverter: {
        continuousWatts: 1500,
        peakSurgeWatts: 3000,
        dcInputAmps: 156.9,
        systemVoltageV: 12,
        updatedAt: 2000,
      },
    });

    expect(result.appliedCount).toBe(1);
    expect(result.updatedNodeIds).toEqual(['inv-1']);
    expect(result.createdNodeIds).toEqual([]);

    const updated = usePlannerStore.getState();
    const first = updated.nodes.find((n) => n.id === 'inv-1');
    const second = updated.nodes.find((n) => n.id === 'inv-2');
    expect(first?.data.label).toBe('1500W Inverter');
    expect(first?.data.continuousPower).toBe(1500);
    expect(first?.data.watts).toBe(1500);
    expect(first?.data.surgePower).toBe(3000);
    expect(second?.data.label).toBe('MultiPlus Sitzbank');
    expect(second?.data.continuousPower).toBe(1200);

    usePlannerStore.getState().undo();
    const reverted = usePlannerStore.getState();
    expect(reverted.nodes.find((n) => n.id === 'inv-1')?.data).toMatchObject({
      label: '500W Inverter',
      continuousPower: 500,
      watts: 500,
      surgePower: 1000,
    });

    // Custom user label on first inverter is preserved
    usePlannerStore.setState({
      nodes: [
        {
          id: 'inv-custom',
          type: 'inverter',
          position: { x: 0, y: 0 },
          data: { label: 'MultiPlus Sitzbank', continuousPower: 800, watts: 800 },
        },
      ],
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
    });

    usePlannerStore.getState().applySizingHandoff({
      inverter: {
        continuousWatts: 1200,
        peakSurgeWatts: 2400,
        dcInputAmps: 125.5,
        systemVoltageV: 12,
        updatedAt: 3000,
      },
    });

    const customAfter = usePlannerStore.getState().nodes.find((n) => n.id === 'inv-custom');
    expect(customAfter?.data.label).toBe('MultiPlus Sitzbank');
    expect(customAfter?.data.continuousPower).toBe(1200);
    expect(customAfter?.data.watts).toBe(1200);
    expect(customAfter?.data.surgePower).toBe(2400);
  });

  it('skips inverter mutations when readOnlyShare is active', () => {
    usePlannerStore.setState({ readOnlyShare: true });
    const result = usePlannerStore.getState().applySizingHandoff({
      inverter: {
        continuousWatts: 500,
        peakSurgeWatts: 1000,
        dcInputAmps: 52.3,
        systemVoltageV: 12,
        updatedAt: 4000,
      },
    });
    expect(result.appliedCount).toBe(0);
    expect(usePlannerStore.getState().nodes).toHaveLength(0);
    usePlannerStore.setState({ readOnlyShare: false });
  });
});
