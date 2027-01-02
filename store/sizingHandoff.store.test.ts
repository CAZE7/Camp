import { beforeEach, describe, expect, it } from 'vitest';
import { usePlannerStore } from './usePlannerStore';
import type { SizingHandoffState } from '../lib/sizingHandoff';
import { DEFAULT_CONVERTER_EFFICIENCY_PERCENT } from '../lib/domain/converterEfficiency';
import { PRESET_MANAGED_KEYS_BY_TYPE } from '../lib/domain/hardwarePresetMetadata';
import { summarizeHouseBankCapacity } from '../lib/electricalGraph/houseBankCapacity';
import { internalResistanceMilliOhmOf } from '../lib/shortCircuit';
import { solarDesignCurrentOf, solarFuseFloorOf, solarIscOf } from '../lib/solar';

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

  it('creates and updates a dcdcCharger node from ladebooster handoff', () => {
    const handoff: SizingHandoffState = {
      ladebooster: {
        sizedCurrentA: 99,
        targetCurrentA: 79.2,
        deviceClass: '90-A-Klasse',
        totalAlternatorLoadA: 130,
        alternatorUtilizationPercent: 72.2,
        alternatorA: 180,
        batteryAh: 330,
        chemistry: 'lifepo4',
        driveHours: 5,
        updatedAt: 1000,
      },
    };

    const createdResult = usePlannerStore.getState().applySizingHandoff(handoff);
    expect(createdResult.appliedCount).toBe(1);
    expect(createdResult.createdNodeIds).toHaveLength(1);
    const createdBooster = usePlannerStore.getState().nodes.find((n) => n.type === 'dcdcCharger');
    expect(createdBooster?.data.label).toBe('Ladebooster 99 A');
    expect(createdBooster?.data.amps).toBe(99);
    expect(createdBooster?.data.hours).toBe(5);
    expect(createdBooster?.data.efficiency).toBe(DEFAULT_CONVERTER_EFFICIENCY_PERCENT.dcdcCharger);

    const updatedResult = usePlannerStore.getState().applySizingHandoff({
      ladebooster: {
        ...handoff.ladebooster!,
        sizedCurrentA: 60,
        deviceClass: '60–70-A-Klasse',
        driveHours: 3.5,
        updatedAt: 2000,
      },
    });
    expect(updatedResult.appliedCount).toBe(1);
    expect(updatedResult.updatedNodeIds).toEqual([createdBooster!.id]);
    const updatedBooster = usePlannerStore.getState().nodes.find((n) => n.id === createdBooster!.id);
    expect(updatedBooster?.data.label).toBe('Ladebooster 60 A');
    expect(updatedBooster?.data.amps).toBe(60);
    expect(updatedBooster?.data.hours).toBe(3.5);
    expect(updatedBooster?.data.efficiency).toBe(DEFAULT_CONVERTER_EFFICIENCY_PERCENT.dcdcCharger);

    // Single-step undo reverts the update back to the created booster values
    usePlannerStore.getState().undo();
    const afterFirstUndo = usePlannerStore.getState().nodes.find((n) => n.id === createdBooster!.id);
    expect(afterFirstUndo?.data.label).toBe('Ladebooster 99 A');
    expect(afterFirstUndo?.data.amps).toBe(99);
    expect(afterFirstUndo?.data.hours).toBe(5);

    // Second undo reverts the initial creation
    usePlannerStore.getState().undo();
    expect(usePlannerStore.getState().nodes).toHaveLength(0);
    expect(usePlannerStore.getState().canUndo).toBe(false);
  });

  it('preserves custom labels, custom efficiency, and guards out-of-range driveHours on ladebooster handoff', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'b2b-1',
          type: 'dcdcCharger',
          position: { x: 0, y: 0 },
          data: {
            label: 'Victron Orion-Tr Smart 30A',
            amps: 30,
            efficiency: 94,
            hours: 2,
          },
        },
      ],
    });

    const result = usePlannerStore.getState().applySizingHandoff({
      ladebooster: {
        sizedCurrentA: 50,
        targetCurrentA: 48,
        deviceClass: '50-A-Klasse',
        totalAlternatorLoadA: 90,
        alternatorUtilizationPercent: 50,
        alternatorA: 180,
        batteryAh: 200,
        chemistry: 'lifepo4',
        driveHours: 4,
        updatedAt: 1000,
      },
    });
    expect(result.appliedCount).toBe(1);
    expect(result.updatedNodeIds).toEqual(['b2b-1']);

    const booster = usePlannerStore.getState().nodes.find((n) => n.id === 'b2b-1');
    expect(booster?.data.label).toBe('Victron Orion-Tr Smart 30A');
    expect(booster?.data.amps).toBe(50);
    expect(booster?.data.efficiency).toBe(94);
    expect(booster?.data.hours).toBe(4);

    // Out-of-range driveHours (> 24 or < 0) must not overwrite valid hours
    usePlannerStore.getState().applySizingHandoff({
      ladebooster: {
        sizedCurrentA: 70,
        targetCurrentA: 65,
        deviceClass: '70-A-Klasse',
        totalAlternatorLoadA: 110,
        alternatorUtilizationPercent: 61,
        alternatorA: 180,
        batteryAh: 200,
        chemistry: 'lifepo4',
        driveHours: 30,
        updatedAt: 2000,
      },
    });
    const afterInvalidHours = usePlannerStore.getState().nodes.find((n) => n.id === 'b2b-1');
    expect(afterInvalidHours?.data.amps).toBe(70);
    expect(afterInvalidHours?.data.hours).toBe(4);
    expect(afterInvalidHours?.data.label).toBe('Victron Orion-Tr Smart 30A');
    expect(afterInvalidHours?.data.efficiency).toBe(94);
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

  it('persists systemVoltageV on inverter nodes and preserves roofSolar.vehicleId in vehicleTemplateId', () => {
    usePlannerStore.setState({ vehicleTemplateId: null });

    const result = usePlannerStore.getState().applySizingHandoff({
      inverter: {
        continuousWatts: 1200,
        peakSurgeWatts: 2400,
        dcInputAmps: 120,
        systemVoltageV: 12,
        updatedAt: 1000,
      },
      roofSolar: {
        totalWatts: 400,
        panelCount: 2,
        vehicleId: 'ducato-l2h2',
        updatedAt: 2000,
      },
    });

    expect(result.preservedVehicleId).toBe('ducato-l2h2');
    const state = usePlannerStore.getState();
    const inverter = state.nodes.find((n) => n.type === 'inverter');
    expect(inverter?.data.systemVoltageV).toBe(12);
    expect(inverter?.data.nominalVoltage).toBe(12);
    expect(state.vehicleTemplateId).toBe('ducato-l2h2');
  });

  it('blocks silent voltage overwrite on 12 V schematic when 24 V battery/inverter handoff is applied without confirmation', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-house',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Aufbaubatterie',
            capacity: 100,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            role: 'house',
          },
        },
        {
          id: 'inv-1',
          type: 'inverter',
          position: { x: 200, y: 0 },
          data: {
            label: '500W Inverter',
            continuousPower: 500,
            watts: 500,
            systemVoltageV: 12,
            nominalVoltage: 12,
          },
        },
      ],
    });

    const result = usePlannerStore.getState().applySizingHandoff({
      battery: {
        recommendedNominalAh: 200,
        chemistry: 'LiFePO4',
        systemVoltageV: 24,
        chargeCurrentA: 40,
        dailyEnergyWh: 2400,
        autonomyDays: 2,
        updatedAt: 100,
      },
      inverter: {
        continuousWatts: 2000,
        peakSurgeWatts: 4000,
        dcInputAmps: 95,
        systemVoltageV: 24,
        updatedAt: 200,
      },
    });

    expect(result.voltageConflict).toBe(true);
    expect(result.appliedVoltagePolicy).toBe('keep-schematic');

    const state = usePlannerStore.getState();
    const battery = state.nodes.find((n) => n.id === 'bat-house');
    const inverter = state.nodes.find((n) => n.id === 'inv-1');
    expect(battery?.data.capacity).toBe(375);
    expect(battery?.data.nominalVoltage).toBe(12.8);
    expect(inverter?.data.continuousPower).toBe(2000);
    expect(inverter?.data.systemVoltageV).toBe(12);
  });

  it('converts compatible house battery and inverter nodes to 24 V on explicit apply-handoff confirmation while preserving starter battery, in one undo step', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-starter',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Starterbatterie', capacity: 90, nominalVoltage: 12, role: 'starter' },
        },
        {
          id: 'bat-house',
          type: 'battery',
          position: { x: 150, y: 0 },
          data: {
            label: 'Aufbaubatterie',
            capacity: 100,
            chemistry: 'AGM',
            nominalVoltage: 12,
            role: 'house',
          },
        },
        {
          id: 'inv-1',
          type: 'inverter',
          position: { x: 300, y: 0 },
          data: {
            label: '500W Inverter',
            continuousPower: 500,
            watts: 500,
            systemVoltageV: 12,
            nominalVoltage: 12,
          },
        },
      ],
    });

    const result = usePlannerStore.getState().applySizingHandoff(
      {
        inverter: {
          continuousWatts: 2000,
          peakSurgeWatts: 4000,
          dcInputAmps: 95,
          systemVoltageV: 24,
          updatedAt: 200,
        },
      },
      0,
      { voltagePolicy: 'apply-handoff' }
    );

    expect(result.voltageConflict).toBe(true);
    expect(result.appliedVoltagePolicy).toBe('apply-handoff');
    const state = usePlannerStore.getState();
    expect(state.historyPast).toHaveLength(1);
    expect(state.nodes.find((n) => n.id === 'bat-starter')?.data.nominalVoltage).toBe(12);
    expect(state.nodes.find((n) => n.id === 'bat-house')?.data.nominalVoltage).toBe(24);
    expect(state.nodes.find((n) => n.id === 'inv-1')?.data.systemVoltageV).toBe(24);

    usePlannerStore.getState().undo();
    const reverted = usePlannerStore.getState();
    expect(reverted.nodes.find((n) => n.id === 'bat-house')?.data.nominalVoltage).toBe(12);
    expect(reverted.nodes.find((n) => n.id === 'inv-1')?.data.systemVoltageV).toBe(12);
  });

  it('applies cable and voltageDrop cross-section to a target DC cable edge in the same single undo step', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Akku', nominalVoltage: 12, capacity: 100 },
        },
        { id: 'bus-1', type: 'busbar', position: { x: 200, y: 0 }, data: { label: 'Plus Busbar' } },
      ],
      edges: [
        {
          id: 'e-dc-1',
          source: 'bat-1',
          target: 'bus-1',
          data: { edgeDomain: 'DC_12V', crossSection: 10, length: 2 },
        },
      ],
    });

    const result = usePlannerStore.getState().applySizingHandoff(
      {
        battery: {
          recommendedNominalAh: 200,
          chemistry: 'LiFePO4',
          systemVoltageV: 12,
          chargeCurrentA: 40,
          dailyEnergyWh: 1200,
          autonomyDays: 2,
          updatedAt: 100,
        },
        cable: {
          currentA: 60,
          lengthM: 2,
          crossSectionMm2: 16,
          fuseA: 80,
          maxFuseA: 80,
          voltageDropPercent: 1.4,
          criterion: 'voltageDrop',
          updatedAt: 200,
        },
      },
      0,
      { targetEdgeId: 'e-dc-1' }
    );

    expect(result.updatedNodeIds).toEqual(['bat-1']);
    expect(result.updatedEdgeIds).toEqual(['e-dc-1']);
    expect(result.appliedCount).toBe(2);

    const state = usePlannerStore.getState();
    expect(state.historyPast).toHaveLength(1);
    expect(state.nodes.find((n) => n.id === 'bat-1')?.data.capacity).toBe(200);
    expect(state.edges.find((e) => e.id === 'e-dc-1')?.data?.crossSection).toBe(16);

    usePlannerStore.getState().undo();
    const reverted = usePlannerStore.getState();
    expect(reverted.nodes.find((n) => n.id === 'bat-1')?.data.capacity).toBe(100);
    expect(reverted.edges.find((e) => e.id === 'e-dc-1')?.data?.crossSection).toBe(10);
  });

  it('converts 48 V 112 Ah battery to 420 Ah on a 12.8 V schematic and 12 V 445 Ah to 105 Ah on a 51.2 V schematic under keep-schematic', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-12',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Aufbaubatterie',
            capacity: 100,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            role: 'house',
          },
        },
      ],
    });

    const res1 = usePlannerStore.getState().applySizingHandoff({
      battery: {
        recommendedNominalAh: 112,
        chemistry: 'LiFePO4',
        systemVoltageV: 48,
        chargeCurrentA: 30,
        dailyEnergyWh: 2688,
        autonomyDays: 2,
        updatedAt: 100,
      },
    });
    expect(res1.voltageConflict).toBe(true);
    expect(res1.appliedVoltagePolicy).toBe('keep-schematic');
    const bat12 = usePlannerStore.getState().nodes.find((n) => n.id === 'bat-12');
    expect(bat12?.data.capacity).toBe(420);
    expect(bat12?.data.nominalVoltage).toBe(12.8);

    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-48',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Aufbaubatterie 48V',
            capacity: 200,
            chemistry: 'LiFePO4',
            nominalVoltage: 51.2,
            role: 'house',
          },
        },
      ],
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
    });

    const res2 = usePlannerStore.getState().applySizingHandoff({
      battery: {
        recommendedNominalAh: 445,
        chemistry: 'LiFePO4',
        systemVoltageV: 12,
        chargeCurrentA: 80,
        dailyEnergyWh: 2670,
        autonomyDays: 2,
        updatedAt: 200,
      },
    });
    expect(res2.voltageConflict).toBe(true);
    expect(res2.appliedVoltagePolicy).toBe('keep-schematic');
    const bat48 = usePlannerStore.getState().nodes.find((n) => n.id === 'bat-48');
    expect(bat48?.data.capacity).toBe(105);
    expect(bat48?.data.nominalVoltage).toBe(51.2);
  });

  it('recomputes 48 V cable handoff (30 A, 6 m) to 25 mm² on 12.8 V schematic under keep-schematic and syncs fuseSize', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Akku', nominalVoltage: 12.8, capacity: 200, role: 'house' },
        },
        { id: 'bus-1', type: 'busbar', position: { x: 200, y: 0 }, data: { label: 'Plus Busbar' } },
      ],
      edges: [
        {
          id: 'e-dc-1',
          source: 'bat-1',
          target: 'bus-1',
          data: { edgeDomain: 'DC_12V', crossSection: 16, fuseSize: 40, length: 6 },
        },
      ],
    });

    const result = usePlannerStore.getState().applySizingHandoff(
      {
        cable: {
          currentA: 30,
          lengthM: 6,
          crossSectionMm2: 10,
          fuseA: 32,
          maxFuseA: 32,
          voltageDropPercent: 1.34,
          criterion: 'ampacity',
          systemVoltageV: 48,
          updatedAt: 100,
        },
      },
      0,
      { targetEdgeId: 'e-dc-1' }
    );

    expect(result.voltageConflict).toBe(true);
    expect(result.appliedVoltagePolicy).toBe('keep-schematic');
    expect(result.updatedEdgeIds).toEqual(['e-dc-1']);
    expect(result.cableSkippedExceedsStandardRange).toBe(false);

    const edge = usePlannerStore.getState().edges.find((e) => e.id === 'e-dc-1');
    expect(edge?.data?.crossSection).toBe(25);
    expect(edge?.data?.fuseSize).toBeLessThanOrEqual(60);
    expect(edge?.data?.fuseSize).toBeGreaterThanOrEqual(30);
  });

  it('skips mutating edge and records warning when recomputed cable exceeds 70 mm² range under keep-schematic', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Akku', nominalVoltage: 12.8, capacity: 200, role: 'house' },
        },
        { id: 'bus-1', type: 'busbar', position: { x: 200, y: 0 }, data: { label: 'Plus Busbar' } },
      ],
      edges: [
        {
          id: 'e-dc-1',
          source: 'bat-1',
          target: 'bus-1',
          data: { edgeDomain: 'DC_12V', crossSection: 16, fuseSize: 40, length: 10 },
        },
      ],
    });

    const result = usePlannerStore.getState().applySizingHandoff(
      {
        cable: {
          currentA: 150,
          lengthM: 15,
          crossSectionMm2: 95,
          fuseA: 150,
          maxFuseA: 150,
          voltageDropPercent: 1.5,
          criterion: 'ampacity',
          systemVoltageV: 48,
          updatedAt: 100,
        },
      },
      0,
      { targetEdgeId: 'e-dc-1' }
    );

    expect(result.cableSkippedExceedsStandardRange).toBe(true);
    expect(result.updatedEdgeIds).toEqual([]);
    const edge = usePlannerStore.getState().edges.find((e) => e.id === 'e-dc-1');
    expect(edge?.data?.crossSection).toBe(16);
    expect(edge?.data?.fuseSize).toBe(40);
    expect(
      usePlannerStore
        .getState()
        .plannerErrors.some((e) => e.edgeIds.includes('e-dc-1') && e.severity === 'warning')
    ).toBe(true);
  });

  it('skips mutating edge and emits CABLE_OVERLOAD warning for stale voltageDrop handoff with null recommendedCrossSectionMm2', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Akku', nominalVoltage: 12.8, capacity: 200, role: 'house' },
        },
        { id: 'bus-1', type: 'busbar', position: { x: 200, y: 0 }, data: { label: 'Plus Busbar' } },
      ],
      edges: [
        {
          id: 'e-dc-1',
          source: 'bat-1',
          target: 'bus-1',
          data: { edgeDomain: 'DC_12V', crossSection: 16, fuseSize: 40, length: 10 },
        },
      ],
      plannerErrors: [],
    });

    const result = usePlannerStore.getState().applySizingHandoff(
      {
        voltageDrop: {
          currentA: 200,
          lengthM: 10,
          crossSectionMm2: 2.5,
          dropV: 28.57,
          dropPercent: 238.1,
          recommendedCrossSectionMm2: null,
          verdict: 'kritisch',
          systemVoltageV: 12,
          updatedAt: 100,
        },
      },
      0,
      { targetEdgeId: 'e-dc-1' }
    );

    expect(result.cableSkippedExceedsStandardRange).toBe(true);
    expect(result.updatedEdgeIds).toEqual([]);
    const edge = usePlannerStore.getState().edges.find((e) => e.id === 'e-dc-1');
    expect(edge?.data?.crossSection).toBe(16);
    expect(edge?.data?.fuseSize).toBe(40);
    expect(
      usePlannerStore
        .getState()
        .plannerErrors.some(
          (e) => e.code === 'CABLE_OVERLOAD' && e.edgeIds.includes('e-dc-1') && e.severity === 'warning'
        )
    ).toBe(true);
  });

  it('clamps oversized fuseSize (40 A -> 32 A) when shrinking a 16 mm² edge to 10 mm² via voltageDrop handoff in one undo step', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Akku', nominalVoltage: 12.8, capacity: 200, role: 'house' },
        },
        { id: 'bus-1', type: 'busbar', position: { x: 200, y: 0 }, data: { label: 'Plus Busbar' } },
      ],
      edges: [
        {
          id: 'e-dc-1',
          source: 'bat-1',
          target: 'bus-1',
          data: { edgeDomain: 'DC_12V', crossSection: 16, fuseSize: 40, i2A: 64, length: 3 },
        },
      ],
    });

    const result = usePlannerStore.getState().applySizingHandoff(
      {
        voltageDrop: {
          currentA: 20,
          lengthM: 3,
          crossSectionMm2: 10,
          dropV: 0.21,
          dropPercent: 1.78,
          recommendedCrossSectionMm2: 10,
          verdict: 'planungsgrenze',
          systemVoltageV: 12,
          updatedAt: 100,
        },
      },
      0,
      { targetEdgeId: 'e-dc-1' }
    );

    expect(result.updatedEdgeIds).toEqual(['e-dc-1']);
    expect(result.adjustedFuseEdges).toEqual([
      { edgeId: 'e-dc-1', previousFuseSize: 40, nextFuseSize: 32, clamped: true },
    ]);

    const edge = usePlannerStore.getState().edges.find((e) => e.id === 'e-dc-1');
    expect(edge?.data?.crossSection).toBe(10);
    expect(edge?.data?.fuseSize).toBe(32);
    expect(edge?.data?.i2A).toBeUndefined();

    usePlannerStore.getState().undo();
    const reverted = usePlannerStore.getState().edges.find((e) => e.id === 'e-dc-1');
    expect(reverted?.data?.crossSection).toBe(16);
    expect(reverted?.data?.fuseSize).toBe(40);
  });

  it('does not mutate a starter-only battery node and creates a new house battery instead', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-starter',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Starterbatterie', capacity: 90, nominalVoltage: 12, role: 'starter' },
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
    });

    expect(result.updatedNodeIds).toEqual([]);
    expect(result.createdNodeIds).toHaveLength(1);
    const starter = usePlannerStore.getState().nodes.find((n) => n.id === 'bat-starter');
    expect(starter?.data.capacity).toBe(90);
    const house = usePlannerStore.getState().nodes.find((n) => n.data?.role === 'house');
    expect(house?.data.capacity).toBe(200);
  });

  it('prefers inverter nominalVoltage over stale systemVoltageV under keep-schematic', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-24',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Aufbaubatterie',
            capacity: 200,
            chemistry: 'LiFePO4',
            nominalVoltage: 25.6,
            role: 'house',
          },
        },
        {
          id: 'inv-1',
          type: 'inverter',
          position: { x: 240, y: 0 },
          data: {
            label: 'MultiPlus 24/2000',
            continuousPower: 1600,
            watts: 1600,
            nominalVoltage: 24,
            systemVoltageV: 12,
          },
        },
      ],
    });

    const result = usePlannerStore.getState().applySizingHandoff(
      {
        inverter: {
          continuousWatts: 2000,
          peakSurgeWatts: 4000,
          dcInputAmps: 190,
          systemVoltageV: 12,
          updatedAt: 500,
        },
      },
      0,
      { voltagePolicy: 'keep-schematic' }
    );

    expect(result.updatedNodeIds).toEqual(['inv-1']);
    const inverter = usePlannerStore.getState().nodes.find((n) => n.id === 'inv-1');
    expect(inverter?.data.nominalVoltage).toBe(24);
    expect(inverter?.data.systemVoltageV).toBe(24);
    expect(inverter?.data.continuousPower).toBe(2000);
  });

  it('updates an existing powerstation in place for battery and inverter handoffs in one undo step without duplicating nodes', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'ps-1',
          type: 'powerstation',
          position: { x: 300, y: 120 },
          data: {
            label: 'EcoFlow DELTA 2 Max',
            capacityWh: 2048,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            continuousPower: 2400,
            watts: 2400,
            maxPvVoltage: 60,
            maxDcOutAmps: 30,
          },
        },
        {
          id: 'starter-1',
          type: 'battery',
          position: { x: 0, y: 120 },
          data: { label: 'Starterbatterie', capacity: 90, nominalVoltage: 12, role: 'starter' },
        },
      ],
      edges: [],
    });

    const result = usePlannerStore.getState().applySizingHandoff({
      battery: {
        recommendedNominalAh: 250,
        chemistry: 'LiFePO4',
        systemVoltageV: 12,
        chargeCurrentA: 50,
        dailyEnergyWh: 1800,
        autonomyDays: 2,
        updatedAt: 1000,
      },
      inverter: {
        continuousWatts: 3000,
        peakSurgeWatts: 6000,
        dcInputAmps: 270,
        systemVoltageV: 12,
        updatedAt: 1001,
      },
    });

    expect(result.updatedNodeIds).toEqual(['ps-1']);
    expect(result.createdNodeIds).toEqual([]);
    expect(usePlannerStore.getState().nodes).toHaveLength(2);

    const ps = usePlannerStore.getState().nodes.find((n) => n.id === 'ps-1');
    expect(ps?.data.capacityWh).toBe(3000);
    expect(ps?.data.chemistry).toBe('LiFePO4');
    expect(ps?.data.continuousPower).toBe(3000);
    expect(ps?.data.watts).toBe(3000);
    expect(ps?.data.surgePower).toBe(6000);
    expect(ps?.data.nominalVoltage).toBe(12.8);

    // One-step undo restores previous capacityWh and continuousPower
    usePlannerStore.getState().undo();
    const revertedPs = usePlannerStore.getState().nodes.find((n) => n.id === 'ps-1');
    expect(revertedPs?.data.capacityWh).toBe(2048);
    expect(revertedPs?.data.continuousPower).toBe(2400);
  });

  it('creates discrete battery and inverter nodes on a powerstation plan when powerstationTarget is discrete', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'ps-1',
          type: 'powerstation',
          position: { x: 300, y: 120 },
          data: {
            label: 'EcoFlow DELTA 2 Max',
            capacityWh: 2048,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            continuousPower: 2400,
            watts: 2400,
          },
        },
      ],
      edges: [],
    });

    const result = usePlannerStore.getState().applySizingHandoff(
      {
        battery: {
          recommendedNominalAh: 200,
          chemistry: 'LiFePO4',
          systemVoltageV: 12,
          chargeCurrentA: 40,
          dailyEnergyWh: 1500,
          autonomyDays: 2,
          updatedAt: 1000,
        },
        inverter: {
          continuousWatts: 1600,
          peakSurgeWatts: 3200,
          dcInputAmps: 150,
          systemVoltageV: 12,
          updatedAt: 1001,
        },
      },
      0,
      { powerstationTarget: 'discrete' }
    );

    expect(result.updatedNodeIds).toEqual([]);
    expect(result.createdNodeIds).toHaveLength(2);
    expect(usePlannerStore.getState().nodes).toHaveLength(3);
    const ps = usePlannerStore.getState().nodes.find((n) => n.id === 'ps-1');
    expect(ps?.data.capacityWh).toBe(2048);
    expect(ps?.data.continuousPower).toBe(2400);
    expect(
      usePlannerStore.getState().nodes.some((n) => n.type === 'battery' && n.data?.role === 'house')
    ).toBe(true);
    expect(usePlannerStore.getState().nodes.some((n) => n.type === 'inverter')).toBe(true);
  });

  it('clears stale preset datasheet fields when upgrading victron-bluesolar-115w-mono to 400 W', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'sol-victron',
          type: 'solar',
          position: { x: 100, y: 40 },
          data: {
            label: 'Victron BlueSolar 115W Mono',
            presetId: 'victron-bluesolar-115w-mono',
            watts: 115,
            vmp: 19.0,
            amps: 6.04,
            voc: 23.32,
            isc: 6.61,
            tempCoefficient: -0.0035,
          },
        },
      ],
      edges: [],
    });

    const result = usePlannerStore.getState().applySizingHandoff({
      solar: {
        recommendedPeakWatts: 400,
        panelWatts: 200,
        panelCount: 2,
        expectedChargeCurrentA: 25,
        winterDesign: false,
        updatedAt: 1000,
      },
    });

    expect(result.appliedCount).toBe(1);
    expect(result.updatedNodeIds).toEqual(['sol-victron']);
    expect(result.createdNodeIds).toEqual([]);

    const updated = usePlannerStore.getState().nodes.find((n) => n.id === 'sol-victron');
    expect(updated?.data.watts).toBe(400);
    expect(updated?.data.vmp).toBe(19.0);
    expect(updated?.data.amps).toBe(21.1);
    expect(updated?.data.isc).toBeUndefined();
    expect(updated?.data.voc).toBeUndefined();
    expect(updated?.data.tempCoefficient).toBeUndefined();
    expect(updated?.data.presetId).toBeUndefined();

    // Downstream conservative sizing: Isc = 1.25 * 21.1 = 26.375 A,
    // design current = 1.25 * Isc ≈ 32.97 A, fuse floor = 1.5625 * Isc ≈ 41.21 A.
    expect(Number(solarIscOf(updated))).toBeCloseTo(21.1 * 1.25, 4);
    expect(Number(solarDesignCurrentOf(updated))).toBeGreaterThanOrEqual(32.9);
    expect(Number(solarFuseFloorOf(updated))).toBeGreaterThanOrEqual(41.1);

    // Single-step undo restores original preset datasheet values
    usePlannerStore.getState().undo();
    const reverted = usePlannerStore.getState().nodes.find((n) => n.id === 'sol-victron');
    expect(reverted?.data.watts).toBe(115);
    expect(reverted?.data.isc).toBe(6.61);
    expect(reverted?.data.voc).toBe(23.32);
    expect(reverted?.data.tempCoefficient).toBe(-0.0035);
    expect(reverted?.data.presetId).toBe('victron-bluesolar-115w-mono');
  });

  it('preserves preset datasheet fields when re-applying the same solar wattage', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'sol-victron',
          type: 'solar',
          position: { x: 100, y: 40 },
          data: {
            label: 'Victron BlueSolar 115W Mono',
            presetId: 'victron-bluesolar-115w-mono',
            watts: 115,
            vmp: 19.0,
            amps: 6.04,
            voc: 23.32,
            isc: 6.61,
            tempCoefficient: -0.0035,
          },
        },
      ],
      edges: [],
    });

    const result = usePlannerStore.getState().applySizingHandoff({
      solar: {
        recommendedPeakWatts: 115,
        panelWatts: 115,
        panelCount: 1,
        expectedChargeCurrentA: 8,
        winterDesign: false,
        updatedAt: 1000,
      },
    });

    expect(result.updatedNodeIds).toEqual(['sol-victron']);
    const unchanged = usePlannerStore.getState().nodes.find((n) => n.id === 'sol-victron');
    expect(unchanged?.data.watts).toBe(115);
    expect(unchanged?.data.amps).toBe(6.04);
    expect(unchanged?.data.isc).toBe(6.61);
    expect(unchanged?.data.voc).toBe(23.32);
    expect(unchanged?.data.tempCoefficient).toBe(-0.0035);
    expect(unchanged?.data.presetId).toBe('victron-bluesolar-115w-mono');
  });

  it('updates an existing roofSolar node in place and clears stale datasheet fields instead of creating a duplicate solar node', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'roof-sol-1',
          type: 'roofSolar',
          position: { x: 120, y: 60 },
          data: {
            label: 'Dach-Solarmodul',
            presetId: 'renogy-100w-mono',
            watts: 100,
            vmp: 20.4,
            amps: 4.91,
            voc: 24.3,
            isc: 5.21,
            tempCoefficient: -0.003,
          },
        },
      ],
      edges: [],
    });

    const result = usePlannerStore.getState().applySizingHandoff({
      solar: {
        recommendedPeakWatts: 300,
        panelWatts: 150,
        panelCount: 2,
        expectedChargeCurrentA: 20,
        winterDesign: false,
        updatedAt: 1000,
      },
    });

    expect(result.appliedCount).toBe(1);
    expect(result.updatedNodeIds).toEqual(['roof-sol-1']);
    expect(result.createdNodeIds).toEqual([]);

    const state = usePlannerStore.getState();
    expect(state.nodes).toHaveLength(1);
    expect(state.nodes[0]?.type).toBe('roofSolar');
    expect(state.nodes[0]?.data.watts).toBe(300);
    expect(state.nodes[0]?.data.vmp).toBe(20.4);
    expect(state.nodes[0]?.data.amps).toBe(14.7);
    expect(state.nodes[0]?.data.isc).toBeUndefined();
    expect(state.nodes[0]?.data.voc).toBeUndefined();
    expect(state.nodes[0]?.data.tempCoefficient).toBeUndefined();
    expect(state.nodes[0]?.data.presetId).toBeUndefined();
    expect(state.nodes[0]?.data.manufacturer).toBeUndefined();
    expect(state.nodes[0]?.data.model).toBeUndefined();
    // Custom label 'Dach-Solarmodul' did not match renogy-100w-mono preset label, so it is preserved
    expect(state.nodes[0]?.data.label).toBe('Dach-Solarmodul');
  });

  it('clears preset battery datasheet fields and recalculates short-circuit Ri and house bank capacity on resize', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-preset',
          type: 'battery',
          position: { x: 100, y: 200 },
          data: {
            label: 'Liontron LX Smart BMS 12,8V 100Ah',
            designator: 'BAT-G1',
            role: 'house',
            bankId: 'bank-main',
            bankRole: 'primary',
            presetId: 'liontron-lx-smart-12-100',
            manufacturer: 'Liontron',
            model: 'LX Smart BMS 12,8V 100Ah LiFePO4',
            capacity: 100,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            internalResistance: 4.5,
            peukertExponent: 1.05,
            hasInternalBms: true,
            hasExternalBms: false,
            bmsContinuousDischarge: 150,
            bmsPeakDischarge: 200,
            bmsContinuousCharge: 100,
          },
        },
      ],
      edges: [],
    });

    const beforeBat = usePlannerStore.getState().nodes[0];
    expect(internalResistanceMilliOhmOf(beforeBat)).toBe(4.5);

    usePlannerStore.getState().applySizingHandoff({
      battery: {
        recommendedNominalAh: 200,
        chemistry: 'AGM',
        systemVoltageV: 12,
        chargeCurrentA: 40,
        dailyEnergyWh: 1200,
        autonomyDays: 2,
        updatedAt: 1000,
      },
    });

    const updated = usePlannerStore.getState().nodes.find((n) => n.id === 'bat-preset');
    expect(updated?.data.capacity).toBe(200);
    expect(updated?.data.chemistry).toBe('AGM');
    expect(updated?.data.nominalVoltage).toBe(12);
    expect(updated?.data.label).toBe('Aufbaubatterie');
    expect(updated?.data.presetId).toBeUndefined();
    expect(updated?.data.manufacturer).toBeUndefined();
    expect(updated?.data.model).toBeUndefined();
    expect(updated?.data.internalResistance).toBeUndefined();
    expect(updated?.data.peukertExponent).toBeUndefined();
    expect(updated?.data.hasInternalBms).toBeUndefined();
    expect(updated?.data.hasExternalBms).toBeUndefined();
    expect(updated?.data.bmsContinuousDischarge).toBeUndefined();
    expect(updated?.data.bmsPeakDischarge).toBeUndefined();
    expect(updated?.data.bmsContinuousCharge).toBeUndefined();
    // User-owned context fields remain intact
    expect(updated?.data.role).toBe('house');
    expect(updated?.data.designator).toBe('BAT-G1');
    expect(updated?.data.bankId).toBe('bank-main');
    expect(updated?.data.bankRole).toBe('primary');

    // Downstream short-circuit Ri recalculates from new AGM 200 Ah 12 V (5 mΩ × 100/200 = 2.5 mΩ) instead of stale 4.5 mΩ
    expect(internalResistanceMilliOhmOf(updated)).not.toBe(4.5);
    expect(internalResistanceMilliOhmOf(updated)).toBeCloseTo(2.5, 4);

    // Downstream houseBankCapacity recalculates Peukert exponent from AGM default (~1.15) instead of stale 1.05
    const bankSummary = summarizeHouseBankCapacity(usePlannerStore.getState().nodes);
    expect(bankSummary.maxPeukertExponent).toBeGreaterThan(1.1);

    // Single-step undo restores preset metadata and datasheet fields
    usePlannerStore.getState().undo();
    const reverted = usePlannerStore.getState().nodes.find((n) => n.id === 'bat-preset');
    expect(reverted?.data.presetId).toBe('liontron-lx-smart-12-100');
    expect(reverted?.data.internalResistance).toBe(4.5);
    expect(reverted?.data.peukertExponent).toBe(1.05);
    expect(reverted?.data.bmsContinuousDischarge).toBe(150);
  });

  it('clears preset inverter datasheet fields on resize while preserving acSourceId, designator, and custom label', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'inv-preset',
          type: 'inverter',
          position: { x: 680, y: 440 },
          data: {
            label: 'Mein Heckgaragen-WR',
            designator: 'INV-U1',
            acSourceId: 'ac-bus-1',
            presetId: 'victron-multiplus-12-1600-70',
            manufacturer: 'Victron Energy',
            model: 'MultiPlus 12/1600/70-16',
            nominalVoltage: 12,
            systemVoltageV: 12,
            continuousPower: 1300,
            watts: 1300,
            surgePower: 2800,
            idleWatts: 10,
            efficiency: 85,
            chargerAmps: 70,
            chargerEfficiency: 90,
            hasTransferSwitch: true,
            transferSwitchAmps: 16,
            acInputLimitAmps: 16,
            hasRcd: true,
            rcdType: 'A',
            rcdProofNoSmoothDc: true,
            neutralEarthBond: 'dynamic',
          },
        },
      ],
      edges: [],
    });

    usePlannerStore.getState().applySizingHandoff({
      inverter: {
        continuousWatts: 2000,
        peakSurgeWatts: 4000,
        dcInputAmps: 195,
        systemVoltageV: 12,
        updatedAt: 1000,
      },
    });

    const updated = usePlannerStore.getState().nodes.find((n) => n.id === 'inv-preset');
    expect(updated?.data.continuousPower).toBe(2000);
    expect(updated?.data.watts).toBe(2000);
    expect(updated?.data.surgePower).toBe(4000);
    expect(updated?.data.nominalVoltage).toBe(12);
    expect(updated?.data.systemVoltageV).toBe(12);
    // Custom label and context fields preserved
    expect(updated?.data.label).toBe('Mein Heckgaragen-WR');
    expect(updated?.data.designator).toBe('INV-U1');
    expect(updated?.data.acSourceId).toBe('ac-bus-1');
    // Preset metadata and datasheet fields cleared
    expect(updated?.data.presetId).toBeUndefined();
    expect(updated?.data.manufacturer).toBeUndefined();
    expect(updated?.data.model).toBeUndefined();
    expect(updated?.data.idleWatts).toBeUndefined();
    expect(updated?.data.efficiency).toBeUndefined();
    expect(updated?.data.chargerAmps).toBeUndefined();
    expect(updated?.data.chargerEfficiency).toBeUndefined();
    expect(updated?.data.hasTransferSwitch).toBeUndefined();
    expect(updated?.data.transferSwitchAmps).toBeUndefined();
    expect(updated?.data.acInputLimitAmps).toBeUndefined();
    expect(updated?.data.hasRcd).toBeUndefined();
    expect(updated?.data.rcdType).toBeUndefined();
    expect(updated?.data.rcdProofNoSmoothDc).toBeUndefined();
    expect(updated?.data.neutralEarthBond).toBeUndefined();
  });

  it('clears preset powerstation datasheet fields not written by handoff', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'ps-preset',
          type: 'powerstation',
          position: { x: 300, y: 120 },
          data: {
            label: 'EcoFlow DELTA 2 Max',
            designator: 'PS-1',
            presetId: 'ecoflow-delta-2-max',
            manufacturer: 'EcoFlow',
            model: 'DELTA 2 Max',
            capacityWh: 2048,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            continuousPower: 2400,
            watts: 2400,
            surgePower: 4800,
            idleWatts: 25,
            efficiency: 85,
            maxPvVoltage: 60,
            maxPvIsc: 15,
            maxDcInAmps: 50,
            maxDcOutAmps: 30,
            neutralEarthBond: 'never',
            hasRcd: false,
            rcdType: 'A',
            rcdProofNoSmoothDc: false,
            hasTransferSwitch: true,
            transferSwitchAmps: 10,
            acInputLimitAmps: 10,
            chargerAmps: 60,
            chargerEfficiency: 90,
          },
        },
      ],
      edges: [],
    });

    usePlannerStore.getState().applySizingHandoff({
      battery: {
        recommendedNominalAh: 300,
        chemistry: 'LiFePO4',
        systemVoltageV: 12,
        chargeCurrentA: 60,
        dailyEnergyWh: 2400,
        autonomyDays: 2,
        updatedAt: 1000,
      },
      inverter: {
        continuousWatts: 3000,
        peakSurgeWatts: 6000,
        dcInputAmps: 270,
        systemVoltageV: 12,
        updatedAt: 1001,
      },
    });

    const updated = usePlannerStore.getState().nodes.find((n) => n.id === 'ps-preset');
    expect(updated?.data.capacityWh).toBe(3600);
    expect(updated?.data.chemistry).toBe('LiFePO4');
    expect(updated?.data.continuousPower).toBe(3000);
    expect(updated?.data.watts).toBe(3000);
    expect(updated?.data.surgePower).toBe(6000);
    expect(updated?.data.designator).toBe('PS-1');
    expect(updated?.data.presetId).toBeUndefined();
    expect(updated?.data.manufacturer).toBeUndefined();
    expect(updated?.data.model).toBeUndefined();

    const writtenKeys = new Set(['capacityWh', 'chemistry', 'continuousPower', 'watts', 'surgePower']);
    for (const key of PRESET_MANAGED_KEYS_BY_TYPE.powerstation) {
      if (writtenKeys.has(key)) continue;
      expect(updated?.data[key]).toBeUndefined();
    }
  });

  it('clears preset dcdcCharger datasheet fields on amps change while preserving hours', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'b2b-preset',
          type: 'dcdcCharger',
          position: { x: 260, y: 40 },
          data: {
            label: 'Victron Orion-Tr Smart 12/12-30A',
            designator: 'B2B-1',
            presetId: 'victron-orion-tr-smart-12-12-30',
            manufacturer: 'Victron Energy',
            model: 'Orion-Tr Smart 12/12-30A',
            amps: 30,
            efficiency: 87,
            controlSignal: 'voltage',
            dplusRequirement: 'optional',
            hours: 3,
          },
        },
      ],
      edges: [],
    });

    usePlannerStore.getState().applySizingHandoff({
      ladebooster: {
        sizedCurrentA: 50,
        targetCurrentA: 48,
        deviceClass: '50-A-Klasse',
        totalAlternatorLoadA: 90,
        alternatorUtilizationPercent: 50,
        alternatorA: 180,
        batteryAh: 200,
        chemistry: 'lifepo4',
        driveHours: Number.NaN,
        updatedAt: 1000,
      },
    });

    const updated = usePlannerStore.getState().nodes.find((n) => n.id === 'b2b-preset');
    expect(updated?.data.amps).toBe(50);
    expect(updated?.data.hours).toBe(3);
    expect(updated?.data.designator).toBe('B2B-1');
    expect(updated?.data.presetId).toBeUndefined();
    expect(updated?.data.manufacturer).toBeUndefined();
    expect(updated?.data.model).toBeUndefined();
    expect(updated?.data.efficiency).toBeUndefined();
    expect(updated?.data.controlSignal).toBeUndefined();
    expect(updated?.data.dplusRequirement).toBeUndefined();
  });

  it('preserves all datasheet fields and metadata on no-op handoffs matching primary sizing values', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-preset',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Liontron LX Smart BMS 12,8V 100Ah',
            presetId: 'liontron-lx-smart-12-100',
            manufacturer: 'Liontron',
            model: 'LX Smart BMS 12,8V 100Ah LiFePO4',
            capacity: 100,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            role: 'house',
            internalResistance: 6.5,
            peukertExponent: 1.05,
            hasInternalBms: true,
            bmsContinuousDischarge: 150,
          },
        },
        {
          id: 'inv-preset',
          type: 'inverter',
          position: { x: 200, y: 0 },
          data: {
            label: 'Victron MultiPlus 12/1600/70',
            presetId: 'victron-multiplus-12-1600-70',
            manufacturer: 'Victron Energy',
            model: 'MultiPlus 12/1600/70-16',
            nominalVoltage: 12,
            systemVoltageV: 12,
            continuousPower: 1300,
            watts: 1300,
            surgePower: 2800,
            idleWatts: 10,
            chargerAmps: 70,
            hasTransferSwitch: true,
            neutralEarthBond: 'dynamic',
          },
        },
        {
          id: 'b2b-preset',
          type: 'dcdcCharger',
          position: { x: 400, y: 0 },
          data: {
            label: 'Victron Orion-Tr Smart 12/12-30A',
            presetId: 'victron-orion-tr-smart-12-12-30',
            manufacturer: 'Victron Energy',
            model: 'Orion-Tr Smart 12/12-30A',
            amps: 30,
            efficiency: 87,
            controlSignal: 'voltage',
            dplusRequirement: 'optional',
            hours: 2,
          },
        },
      ],
      edges: [],
    });

    usePlannerStore.getState().applySizingHandoff({
      battery: {
        recommendedNominalAh: 100,
        chemistry: 'LiFePO4',
        systemVoltageV: 12,
        chargeCurrentA: 30,
        dailyEnergyWh: 600,
        autonomyDays: 2,
        updatedAt: 1000,
      },
      inverter: {
        continuousWatts: 1300,
        peakSurgeWatts: 2800,
        dcInputAmps: 125,
        systemVoltageV: 12,
        updatedAt: 1001,
      },
      ladebooster: {
        sizedCurrentA: 30,
        targetCurrentA: 30,
        deviceClass: '30-A-Klasse',
        totalAlternatorLoadA: 70,
        alternatorUtilizationPercent: 40,
        alternatorA: 180,
        batteryAh: 100,
        chemistry: 'lifepo4',
        driveHours: 2,
        updatedAt: 1002,
      },
    });

    const state = usePlannerStore.getState();
    const bat = state.nodes.find((n) => n.id === 'bat-preset');
    expect(bat?.data.presetId).toBe('liontron-lx-smart-12-100');
    expect(bat?.data.manufacturer).toBe('Liontron');
    expect(bat?.data.model).toBe('LX Smart BMS 12,8V 100Ah LiFePO4');
    expect(bat?.data.nominalVoltage).toBe(12.8);
    expect(bat?.data.internalResistance).toBe(6.5);
    expect(bat?.data.peukertExponent).toBe(1.05);
    expect(bat?.data.bmsContinuousDischarge).toBe(150);

    const inv = state.nodes.find((n) => n.id === 'inv-preset');
    expect(inv?.data.presetId).toBe('victron-multiplus-12-1600-70');
    expect(inv?.data.idleWatts).toBe(10);
    expect(inv?.data.chargerAmps).toBe(70);
    expect(inv?.data.neutralEarthBond).toBe('dynamic');

    const b2b = state.nodes.find((n) => n.id === 'b2b-preset');
    expect(b2b?.data.presetId).toBe('victron-orion-tr-smart-12-12-30');
    expect(b2b?.data.efficiency).toBe(87);
    expect(b2b?.data.controlSignal).toBe('voltage');
    expect(b2b?.data.dplusRequirement).toBe('optional');
  });

  it('clears incompatible preset metadata and datasheet limits on house batteries and inverters during confirmed voltage conversion while leaving starter batteries untouched', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-house-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Liontron LX Smart BMS 12,8V 100Ah',
            presetId: 'liontron-lx-smart-12-100',
            manufacturer: 'Liontron',
            model: 'LX Smart BMS 12,8V 100Ah LiFePO4',
            capacity: 100,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            role: 'house',
            internalResistance: 6.5,
            hasInternalBms: true,
            bmsContinuousDischarge: 150,
          },
        },
        {
          id: 'bat-starter-1',
          type: 'battery',
          position: { x: 0, y: 150 },
          data: {
            label: 'Starterbatterie 12V',
            presetId: 'starter-preset',
            manufacturer: 'Varta',
            model: 'Silver Dynamic 95Ah',
            capacity: 95,
            chemistry: 'AGM',
            nominalVoltage: 12,
            role: 'starter',
            internalResistance: 5.0,
          },
        },
        {
          id: 'inv-12v',
          type: 'inverter',
          position: { x: 300, y: 0 },
          data: {
            label: 'Victron MultiPlus 12/1600/70',
            presetId: 'victron-multiplus-12-1600-70',
            manufacturer: 'Victron Energy',
            model: 'MultiPlus 12/1600/70-16',
            nominalVoltage: 12,
            systemVoltageV: 12,
            continuousPower: 1300,
            watts: 1300,
            surgePower: 2800,
            idleWatts: 10,
            chargerAmps: 70,
            hasTransferSwitch: true,
            neutralEarthBond: 'dynamic',
          },
        },
      ],
      edges: [],
    });

    // Convert 12 V schematic to 24 V via a 24 V battery handoff
    usePlannerStore.getState().applySizingHandoff(
      {
        battery: {
          recommendedNominalAh: 100,
          chemistry: 'LiFePO4',
          systemVoltageV: 24,
          chargeCurrentA: 30,
          dailyEnergyWh: 1200,
          autonomyDays: 2,
          updatedAt: 1000,
        },
      },
      0,
      { voltagePolicy: 'apply-handoff' }
    );

    const state = usePlannerStore.getState();
    const houseBat = state.nodes.find((n) => n.id === 'bat-house-1');
    expect(houseBat?.data.nominalVoltage).toBe(24);
    expect(houseBat?.data.capacity).toBe(100);
    expect(houseBat?.data.chemistry).toBe('LiFePO4');
    expect(houseBat?.data.presetId).toBeUndefined();
    expect(houseBat?.data.manufacturer).toBeUndefined();
    expect(houseBat?.data.model).toBeUndefined();
    expect(houseBat?.data.internalResistance).toBeUndefined();
    expect(houseBat?.data.bmsContinuousDischarge).toBeUndefined();
    expect(houseBat?.data.label).toBe('Aufbaubatterie');

    const inv = state.nodes.find((n) => n.id === 'inv-12v');
    expect(inv?.data.nominalVoltage).toBe(24);
    expect(inv?.data.systemVoltageV).toBe(24);
    expect(inv?.data.continuousPower).toBe(1300);
    expect(inv?.data.watts).toBe(1300);
    expect(inv?.data.surgePower).toBe(2800);
    expect(inv?.data.presetId).toBeUndefined();
    expect(inv?.data.manufacturer).toBeUndefined();
    expect(inv?.data.model).toBeUndefined();
    expect(inv?.data.chargerAmps).toBeUndefined();
    expect(inv?.data.hasTransferSwitch).toBeUndefined();
    expect(inv?.data.neutralEarthBond).toBeUndefined();
    expect(inv?.data.label).toBe('Wechselrichter');

    // Starter battery must remain completely untouched
    const starterBat = state.nodes.find((n) => n.id === 'bat-starter-1');
    expect(starterBat?.data.nominalVoltage).toBe(12);
    expect(starterBat?.data.presetId).toBe('starter-preset');
    expect(starterBat?.data.manufacturer).toBe('Varta');
    expect(starterBat?.data.internalResistance).toBe(5.0);

    // Single undo step reverts both house battery and inverter
    usePlannerStore.getState().undo();
    const revertedInv = usePlannerStore.getState().nodes.find((n) => n.id === 'inv-12v');
    expect(revertedInv?.data.nominalVoltage).toBe(12);
    expect(revertedInv?.data.presetId).toBe('victron-multiplus-12-1600-70');
    expect(revertedInv?.data.chargerAmps).toBe(70);
  });

  it('clears stale manufacturerIzA and datasheet condition when cable handoff changes crossSection, preserves custom environmental fields, and supports undo', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Akku', nominalVoltage: 12, capacity: 100 },
        },
        { id: 'bus-1', type: 'busbar', position: { x: 200, y: 0 }, data: { label: 'Plus Busbar' } },
      ],
      edges: [
        {
          id: 'e-dc-ds',
          source: 'bat-1',
          target: 'bus-1',
          data: {
            edgeDomain: 'DC_12V',
            crossSection: 2.5,
            length: 2,
            fuseSize: 20,
            installationCondition: 'datasheet',
            manufacturerIzA: 15,
          },
        },
        {
          id: 'e-dc-custom',
          source: 'bat-1',
          target: 'bus-1',
          data: {
            edgeDomain: 'DC_12V',
            crossSection: 10,
            length: 2,
            fuseSize: 40,
            installationCondition: 'custom',
            ambientC: 55,
            bundledCircuits: 2,
            cableInsulation: 'FLR2X-B',
            manufacturerIzA: 50,
          },
        },
      ],
    });

    const dsResult = usePlannerStore.getState().applySizingHandoff(
      {
        cable: {
          currentA: 40,
          lengthM: 2,
          crossSectionMm2: 16,
          fuseA: 50,
          maxFuseA: 50,
          voltageDropPercent: 1.5,
          criterion: 'voltageDrop',
          updatedAt: 300,
        },
      },
      0,
      { targetEdgeId: 'e-dc-ds' }
    );
    expect(dsResult.updatedEdgeIds).toEqual(['e-dc-ds']);
    const updatedDs = usePlannerStore.getState().edges.find((e) => e.id === 'e-dc-ds')!.data!;
    expect(updatedDs.crossSection).toBe(16);
    expect(updatedDs.manufacturerIzA).toBeUndefined();
    expect(updatedDs.installationCondition).toBeUndefined();

    // Undo restores crossSection, installationCondition, and manufacturerIzA
    usePlannerStore.getState().undo();
    const revertedDs = usePlannerStore.getState().edges.find((e) => e.id === 'e-dc-ds')!.data!;
    expect(revertedDs.crossSection).toBe(2.5);
    expect(revertedDs.installationCondition).toBe('datasheet');
    expect(revertedDs.manufacturerIzA).toBe(15);

    // Custom environmental fields are preserved while manufacturerIzA is cleared
    const customResult = usePlannerStore.getState().applySizingHandoff(
      {
        cable: {
          currentA: 60,
          lengthM: 2,
          crossSectionMm2: 25,
          fuseA: 80,
          maxFuseA: 80,
          voltageDropPercent: 1.2,
          criterion: 'voltageDrop',
          updatedAt: 400,
        },
      },
      0,
      { targetEdgeId: 'e-dc-custom' }
    );
    expect(customResult.updatedEdgeIds).toEqual(['e-dc-custom']);
    const updatedCustom = usePlannerStore.getState().edges.find((e) => e.id === 'e-dc-custom')!.data!;
    expect(updatedCustom.crossSection).toBe(25);
    expect(updatedCustom.manufacturerIzA).toBeUndefined();
    expect(updatedCustom.installationCondition).toBe('custom');
    expect(updatedCustom.ambientC).toBe(55);
    expect(updatedCustom.bundledCircuits).toBe(2);
    expect(updatedCustom.cableInsulation).toBe('FLR2X-B');
  });
});
