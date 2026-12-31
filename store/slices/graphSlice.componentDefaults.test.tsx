import { render, screen } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Node } from '@xyflow/react';
import { usePlannerStore } from '../usePlannerStore';
import { BUILTIN_COMPONENT_SPECS } from '../../components/registry/builtinComponents';
import { BUILTIN_COMPONENT_DEFAULTS } from '../../lib/domain/componentDefaults';
import { createCustomPreset } from '../../lib/domain/customPresets';
import { solarOperatingImpOf } from '../../lib/solar';
import ConduitNode from '../../components/nodes/ConduitNode';
import type { ConduitNodeData } from '../../components/nodes/types';
import type { MockHandleProps } from '../../test-helpers/reactflowMocks';

vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual('@xyflow/react');
  return {
    ...actual,
    Handle: ({ 'data-testid': testId, isConnectable, ...props }: MockHandleProps) => (
      <div data-testid={testId || 'react-flow-handle'} data-type={props.type} data-id={props.id} />
    ),
    Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
    useEdges: () => [],
  };
});

function resetStore(): void {
  usePlannerStore.setState({
    viewMode: 'electric',
    nodes: [],
    edges: [],
    waterNodes: [],
    waterEdges: [],
    selectedNodes: [],
    selectedEdges: [],
    historyPast: [],
    historyFuture: [],
    canUndo: false,
    canRedo: false,
  } as never);
}

describe('graphSlice · addNode component defaults', () => {
  beforeEach(resetStore);

  it('initializes every default-bearing built-in electric component to match BUILTIN_COMPONENT_SPECS[].defaults', () => {
    const specsWithDefaults = BUILTIN_COMPONENT_SPECS.filter(
      (spec) => spec.mode === 'electric' && spec.defaults !== undefined
    );
    expect(specsWithDefaults.length).toBeGreaterThanOrEqual(7);

    specsWithDefaults.forEach((spec, index) => {
      usePlannerStore.getState().addNode(spec.id, spec.label, { x: index * 320, y: 0 });
      const added = (usePlannerStore.getState().nodes as Node[]).at(-1)!;
      expect(added.type).toBe(spec.id);
      expect(added.data).toMatchObject(spec.defaults!);
    });
  });

  it('applies exact expected defaults for all electric component types including non-registry fields', () => {
    const expectedCases: Array<[string, Record<string, unknown>]> = [
      ['battery', { capacity: 100, chemistry: 'LiFePO4' }],
      ['busbar', { role: 'positive', rating: 250 }],
      ['consumer', { watts: 50, hours: 2 }],
      ['mpptController', { amps: 30, efficiency: 95 }],
      ['dcdcCharger', { amps: 30, efficiency: 90 }],
      ['acBatteryCharger', { amps: 20, efficiency: 90 }],
      ['charger', { amps: 10, efficiency: 90 }],
      ['solar', { watts: 200, vmp: 18, amps: 11.1 }],
      ['inverter', { watts: 1000, continuousPower: 1000, efficiency: 85, hasTransferSwitch: false }],
      ['consumer230v', { watts: 500, hours: 0.5 }],
      ['fuse', { rating: 100 }],
      ['mainSwitch', { rating: 250 }],
      ['shorePower', { hasRcd: false }],
      ['transferSwitch', { transferSwitchAmps: 16, interlocked: true }],
      ['conduit', { conduitType: 'EN 20' }],
    ];

    expectedCases.forEach(([type, expected], index) => {
      usePlannerStore.getState().addNode(type, `Test ${type}`, { x: index * 320, y: 0 });
      const added = (usePlannerStore.getState().nodes as Node[]).at(-1)!;
      expect(added.data).toMatchObject(expected);
      expect(BUILTIN_COMPONENT_DEFAULTS[type as keyof typeof BUILTIN_COMPONENT_DEFAULTS]).toEqual(expected);
    });
  });

  it('infers negative busbar role from label while keeping default rating', () => {
    usePlannerStore.getState().addNode('busbar', 'Minus-Sammelschiene', { x: 0, y: 0 });
    const added = (usePlannerStore.getState().nodes as Node[]).at(-1)!;
    expect(added.data).toMatchObject({ role: 'negative', rating: 250 });
  });

  it('overrides default 200 W on solar when explicit watts are passed and recalculates amps at 18 V', () => {
    usePlannerStore.getState().addNode('solar', 'Solarmodul 300 W', { x: 0, y: 0 }, 300);
    const added = (usePlannerStore.getState().nodes as Node[]).at(-1)!;
    expect(added.data).toMatchObject({
      watts: 300,
      vmp: 18,
      amps: 16.7,
    });
  });

  it('preserves caller-supplied watts override on consumer and consumer230v while keeping hours', () => {
    usePlannerStore.getState().addNode('consumer', 'Kühlbox', { x: 0, y: 0 }, 45);
    const dcConsumer = (usePlannerStore.getState().nodes as Node[]).at(-1)!;
    expect(dcConsumer.data).toMatchObject({ watts: 45, hours: 2 });

    usePlannerStore.getState().addNode('consumer230v', 'Kaffeemaschine', { x: 400, y: 0 }, 1200);
    const acConsumer = (usePlannerStore.getState().nodes as Node[]).at(-1)!;
    expect(acConsumer.data).toMatchObject({ watts: 1200, hours: 0.5 });
  });

  it('places a conduit with conduitType EN 20 so ConduitNode renders without unknown-type warning', () => {
    usePlannerStore.getState().addNode('conduit', 'Leerrohr', { x: 0, y: 0 });
    const placed = (usePlannerStore.getState().nodes as Node[]).at(-1)!;
    expect(placed.data.conduitType).toBe('EN 20');

    render(<ConduitNode id={placed.id} data={placed.data as ConduitNodeData} />);
    expect(screen.getByText('Leerrohr (EN 20)')).toBeInTheDocument();
    expect(screen.queryByText(/Typ nicht angegeben/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/kein Typ hinterlegt/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Innendurchmesser in der Tabelle/i)).not.toBeInTheDocument();
  });

  it('leaves amps unset on a 400 W / 31.2 V custom solar preset so solarOperatingImpOf derives 12.8 A', () => {
    const { created } = createCustomPreset([], {
      type: 'solar',
      manufacturer: 'CustomSolar',
      model: 'CS-400',
      data: {
        watts: 400,
        vmp: 31.2,
        voc: 37.5,
        isc: 13.5,
      },
    });

    usePlannerStore.getState().addNode('solar', created.label, { x: 0, y: 0 }, 400, created.data);
    const placed = (usePlannerStore.getState().nodes as Node[]).at(-1)!;
    expect(placed.data.watts).toBe(400);
    expect(placed.data.vmp).toBe(31.2);
    expect(placed.data.voc).toBe(37.5);
    expect(placed.data.isc).toBe(13.5);
    expect(placed.data.amps).toBeUndefined();
    expect(Math.round(solarOperatingImpOf(placed) * 10) / 10).toBe(12.8);
  });

  it('computes non-preset solar default amps from explicit vmp or legacy voltage', () => {
    usePlannerStore.getState().addNode('solar', 'Hochvolt-Modul', { x: 0, y: 0 }, 400, { vmp: 31.2 });
    const withVmp = (usePlannerStore.getState().nodes as Node[]).at(-1)!;
    expect(withVmp.data).toMatchObject({ watts: 400, vmp: 31.2, amps: 12.8 });

    usePlannerStore
      .getState()
      .addNode('solar', 'Legacy-Hochvolt-Modul', { x: 400, y: 0 }, 400, { voltage: 31.2 });
    const withLegacyVoltage = (usePlannerStore.getState().nodes as Node[]).at(-1)!;
    expect(withLegacyVoltage.data.vmp).toBeUndefined();
    expect(withLegacyVoltage.data).toMatchObject({ watts: 400, voltage: 31.2, amps: 12.8 });
  });

  it('preserves non-managed plan-context defaults when placing custom fusedBusbar and electroblock presets', () => {
    const { created: customFusedBusbar } = createCustomPreset([], {
      type: 'fusedBusbar',
      manufacturer: 'CustomDist',
      model: 'FB-500',
      data: {
        rating: 500,
        slot1Rating: 200,
        slot1FuseType: 'mega',
      },
    });
    expect(customFusedBusbar.data.slot1Label).toBeUndefined();

    usePlannerStore
      .getState()
      .addNode('fusedBusbar', customFusedBusbar.label, { x: 0, y: 0 }, undefined, customFusedBusbar.data);
    const placedBusbar = (usePlannerStore.getState().nodes as Node[]).at(-1)!;
    expect(placedBusbar.data.rating).toBe(500);
    expect(placedBusbar.data.slot1Rating).toBe(200);
    expect(placedBusbar.data.slot2Rating).toBeUndefined();
    expect(placedBusbar.data.slot1Label).toBe(BUILTIN_COMPONENT_DEFAULTS.fusedBusbar.slot1Label);
    expect(placedBusbar.data.slot2Label).toBe(BUILTIN_COMPONENT_DEFAULTS.fusedBusbar.slot2Label);
    expect(placedBusbar.data.slot3Label).toBe(BUILTIN_COMPONENT_DEFAULTS.fusedBusbar.slot3Label);
    expect(placedBusbar.data.slot4Label).toBe(BUILTIN_COMPONENT_DEFAULTS.fusedBusbar.slot4Label);

    const { created: customElectroblock } = createCustomPreset([], {
      type: 'electroblock',
      manufacturer: 'CustomEBL',
      model: 'EBL-18',
      data: {
        eblModel: 'CustomEBL EBL-18',
        amps: 18,
        hasInternalTrennrelais: true,
        trennrelaisMode: 'dplus',
      },
    });
    expect(customElectroblock.data.trennrelaisDisabled).toBeUndefined();
    expect(customElectroblock.data.trennrelaisMode).toBeUndefined();
    expect(customElectroblock.data.shuntRouting).toBeUndefined();

    usePlannerStore
      .getState()
      .addNode(
        'electroblock',
        customElectroblock.label,
        { x: 400, y: 0 },
        undefined,
        customElectroblock.data
      );
    const placedEbl = (usePlannerStore.getState().nodes as Node[]).at(-1)!;
    expect(placedEbl.data.amps).toBe(18);
    expect(placedEbl.data.efficiency).toBeUndefined();
    expect(placedEbl.data.trennrelaisDisabled).toBe(
      BUILTIN_COMPONENT_DEFAULTS.electroblock.trennrelaisDisabled
    );
    expect(placedEbl.data.trennrelaisMode).toBe(BUILTIN_COMPONENT_DEFAULTS.electroblock.trennrelaisMode);
    expect(placedEbl.data.shuntRouting).toBe(BUILTIN_COMPONENT_DEFAULTS.electroblock.shuntRouting);
  });
});
