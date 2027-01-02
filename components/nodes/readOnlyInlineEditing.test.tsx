import type React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BatteryNode from './BatteryNode';
import BusbarNode from './BusbarNode';
import { ChargerNodeShell } from './ChargerNodeShell';
import Consumer230VNode from './Consumer230VNode';
import ConsumerNode from './ConsumerNode';
import ElectroblockNode from './ElectroblockNode';
import FuseNode from './FuseNode';
import FusedBusbarNode from './FusedBusbarNode';
import InverterNode from './InverterNode';
import MainSwitchNode from './MainSwitchNode';
import PowerstationNode from './PowerstationNode';
import ShorePowerNode from './ShorePowerNode';
import ShuntNode from './ShuntNode';
import SolarNode from './SolarNode';
import TransferSwitchNode from './TransferSwitchNode';
import { asDivProps, type MockHandleProps } from '../../test-helpers/reactflowMocks';

const mockUpdateNodeData = vi.fn();
let mockReadOnlyShare = false;

vi.mock('../../store/usePlannerStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../store/usePlannerStore')>();
  return {
    ...actual,
    usePlannerStore: vi.fn(
      (
        selector: (state: {
          updateNodeData: typeof mockUpdateNodeData;
          readOnlyShare: boolean;
          nodes: never[];
          edges: never[];
          waterNodes: never[];
          electricalRevision: number;
        }) => unknown
      ) =>
        selector({
          updateNodeData: mockUpdateNodeData,
          readOnlyShare: mockReadOnlyShare,
          nodes: [],
          edges: [],
          waterNodes: [],
          electricalRevision: 0,
        })
    ),
  };
});

vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual('@xyflow/react');
  return {
    ...actual,
    Handle: ({ 'data-testid': testId, isConnectable, ...props }: MockHandleProps) => (
      <div data-testid={testId || 'react-flow-handle'} {...asDivProps(props)} />
    ),
    useNodes: () => [],
    useEdges: () => [],
    useUpdateNodeInternals: () => vi.fn(),
    Position: {
      Left: 'left',
      Right: 'right',
      Top: 'top',
      Bottom: 'bottom',
    },
  };
});

interface ElectricNodeCase {
  name: string;
  renderElement: () => React.ReactElement;
  editableTexts: RegExp[];
}

const ELECTRIC_NODE_CASES: ElectricNodeCase[] = [
  {
    name: 'BatteryNode',
    renderElement: () => (
      <BatteryNode id="bat-1" data={{ label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }} />
    ),
    editableTexts: [/^Aufbaubatterie$/, /Kapazität: 200 Ah/, /Chemie: LiFePO4/],
  },
  {
    name: 'BusbarNode',
    renderElement: () => <BusbarNode id="bus-1" data={{ label: 'Plus-Schiene', rating: 250 }} />,
    editableTexts: [/^Plus-Schiene$/, /Max Strom: 250 A/],
  },
  {
    name: 'ChargerNodeShell',
    renderElement: () => (
      <ChargerNodeShell
        id="chg-1"
        data={{ label: 'MPPT Regler', amps: 30 }}
        symbolKind="mpptController"
        defaultLabel="MPPT-Solarladeregler"
      >
        <div />
      </ChargerNodeShell>
    ),
    editableTexts: [/^MPPT Regler$/, /Ladeleistung: 30 A/],
  },
  {
    name: 'Consumer230VNode',
    renderElement: () => (
      <Consumer230VNode id="c230-1" data={{ label: 'Kaffeemaschine', watts: 1200, hours: 1 }} />
    ),
    editableTexts: [/^Kaffeemaschine$/, /Leistung: 1\.200 W/, /Nutzung: 1 h\/Tag/],
  },
  {
    name: 'ConsumerNode',
    renderElement: () => <ConsumerNode id="c12-1" data={{ label: 'Kühlbox', watts: 45, hours: 8 }} />,
    editableTexts: [/^Kühlbox$/, /Leistung: 45 W/, /Nutzung: 8 h\/Tag/],
  },
  {
    name: 'ElectroblockNode',
    renderElement: () => <ElectroblockNode id="ebl-1" data={{ label: 'Schaudt EBL 99' }} />,
    editableTexts: [/^Schaudt EBL 99$/],
  },
  {
    name: 'FuseNode',
    renderElement: () => <FuseNode id="fuse-1" data={{ label: 'Hauptsicherung', rating: 100 }} />,
    editableTexts: [/^Hauptsicherung$/, /Sicherung: 100 A/],
  },
  {
    name: 'FusedBusbarNode',
    renderElement: () => <FusedBusbarNode id="fbus-1" data={{ label: 'Lynx Verteiler', rating: 1000 }} />,
    editableTexts: [/^Lynx Verteiler$/, /1000 A Bus/],
  },
  {
    name: 'InverterNode',
    renderElement: () => <InverterNode id="inv-1" data={{ label: 'Sinus-Wechselrichter' }} />,
    editableTexts: [/^Sinus-Wechselrichter$/],
  },
  {
    name: 'MainSwitchNode',
    renderElement: () => <MainSwitchNode id="sw-1" data={{ label: 'Hauptschalter', rating: 275 }} />,
    editableTexts: [/^Hauptschalter$/, /Dauerstrom: 275 A/],
  },
  {
    name: 'PowerstationNode',
    renderElement: () => <PowerstationNode id="ps-1" data={{ label: 'EcoFlow Delta' }} />,
    editableTexts: [/^EcoFlow Delta$/],
  },
  {
    name: 'ShorePowerNode',
    renderElement: () => <ShorePowerNode id="sp-1" data={{ label: 'CEE Landstrom' }} />,
    editableTexts: [/^CEE Landstrom$/],
  },
  {
    name: 'ShuntNode',
    renderElement: () => <ShuntNode id="sh-1" data={{ label: 'SmartShunt', rating: 500 }} />,
    editableTexts: [/^SmartShunt$/, /Dauerstrom: 500 A/],
  },
  {
    name: 'SolarNode',
    renderElement: () => <SolarNode id="sol-1" data={{ label: 'Dachpanel', vmp: 18, amps: 10 }} />,
    editableTexts: [/^Dachpanel$/, /Spannung: 18 V/, /Strom: 10 A/],
  },
  {
    name: 'TransferSwitchNode',
    renderElement: () => <TransferSwitchNode id="ats-1" data={{ label: 'Netzvorrang' }} />,
    editableTexts: [/^Netzvorrang$/],
  },
];

describe('Read-only inline editing gating across all 15 electric nodes', () => {
  let errorEvents: CustomEvent[];
  const collectError = (e: Event) => {
    errorEvents.push(e as CustomEvent);
  };

  beforeEach(() => {
    mockUpdateNodeData.mockClear();
    mockReadOnlyShare = false;
    errorEvents = [];
    window.addEventListener('planner-input-error', collectError);
  });

  afterEach(() => {
    window.removeEventListener('planner-input-error', collectError);
  });

  it.each(ELECTRIC_NODE_CASES)(
    '$name: omits cursor-text and blocks inline editors on double-click in read-only mode',
    ({ renderElement, editableTexts }) => {
      mockReadOnlyShare = true;
      const { container, getByText } = render(renderElement());

      expect(container.querySelectorAll('.cursor-text')).toHaveLength(0);

      for (const pattern of editableTexts) {
        fireEvent.doubleClick(getByText(pattern));
      }

      expect(container.querySelectorAll('input, select')).toHaveLength(0);
      expect(mockUpdateNodeData).not.toHaveBeenCalled();
      expect(errorEvents).toHaveLength(0);
    }
  );

  it.each(ELECTRIC_NODE_CASES)(
    '$name: keeps cursor-text and opens inline editor on double-click in editable mode',
    ({ renderElement, editableTexts }) => {
      mockReadOnlyShare = false;
      const { container, getByText } = render(renderElement());

      expect(container.querySelectorAll('.cursor-text').length).toBe(editableTexts.length);

      fireEvent.doubleClick(getByText(editableTexts[0]!));
      expect(container.querySelectorAll('input, select')).toHaveLength(1);
    }
  );
});
