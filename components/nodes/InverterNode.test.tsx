import { act, render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Edge } from '@xyflow/react';
import InverterNode from './InverterNode';
import { asDivProps, type MockHandleProps } from '../../test-helpers/reactflowMocks';
import { usePlannerStore } from '../../store/usePlannerStore';
import type { PlannerFlowNode } from '../../store/slices/types';

const mockUpdateNodeInternals = vi.fn();

// Mock reactflow
vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual('@xyflow/react');
  return {
    ...actual,
    Handle: ({ 'data-testid': testId, isConnectable, ...props }: MockHandleProps) => {
      // Destructure and exclude isConnectable and other reactflow-specific props to avoid React warnings
      const { position, ...rest } = props;
      return <div data-testid={testId || 'react-flow-handle'} {...asDivProps(rest)} />;
    },
    Position: {
      Left: 'left',
      Right: 'right',
      Top: 'top',
      Bottom: 'bottom',
    },
    useUpdateNodeInternals: () => mockUpdateNodeInternals,
  };
});

function setPlannerGraph(nodes: PlannerFlowNode[], edges: Edge[] = []): void {
  act(() => {
    usePlannerStore.setState((state) => ({
      nodes,
      edges,
      waterNodes: [],
      waterEdges: [],
      electricalRevision: state.electricalRevision + 1,
    }));
  });
}

describe('InverterNode Component', () => {
  beforeEach(() => {
    setPlannerGraph([], []);
    mockUpdateNodeInternals.mockClear();
  });

  afterEach(() => {
    setPlannerGraph([], []);
  });

  it('renders default label when no label is provided', () => {
    render(<InverterNode id="1" data={{}} />);
    expect(screen.getByText('Wechselrichter')).toBeInTheDocument();
  });

  it('renders custom label when provided in data', () => {
    render(<InverterNode id="1" data={{ label: 'Custom Inverter' }} />);
    expect(screen.getByText('Custom Inverter')).toBeInTheDocument();
  });

  it('renders continuous power when > 0', () => {
    render(<InverterNode id="1" data={{ continuousPower: 1500 }} />);
    expect(screen.getByText('Leistung: 1.500 W')).toBeInTheDocument();
  });

  it('applies selected styling when selected is true and not overloaded', () => {
    const { container } = render(<InverterNode id="1" data={{ continuousPower: 1500 }} selected={true} />);
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.getAttribute('data-selected')).toBe('true');
    expect(mainDiv.className).toContain('node-card--selected de-node-card--selected');
  });

  it('does not apply selected styling when selected is false', () => {
    const { container } = render(<InverterNode id="1" data={{ continuousPower: 1500 }} selected={false} />);
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.getAttribute('data-selected')).toBeNull();
    expect(mainDiv.className).not.toContain('ring-[color:var(--accent-line)]');
  });

  it('does not show overload warning when under continuous power limit', () => {
    setPlannerGraph([{ id: 'c1', type: 'consumer230v', data: { watts: 1000 }, position: { x: 0, y: 0 } }]);
    render(<InverterNode id="1" data={{ continuousPower: 1500, concurrentDevices: ['c1'] }} />);
    expect(screen.queryByText(/Überlastung!/)).not.toBeInTheDocument();
  });

  it('does not double-count duplicate IDs in concurrentDevices', () => {
    setPlannerGraph([{ id: 'c1', type: 'consumer230v', data: { watts: 1000 }, position: { x: 0, y: 0 } }]);
    render(<InverterNode id="1" data={{ continuousPower: 1500, concurrentDevices: ['c1', 'c1'] }} />);
    expect(screen.queryByText(/Überlastung!/)).not.toBeInTheDocument();
  });

  it('shows overload warning and red styling when over continuous power limit', () => {
    setPlannerGraph([{ id: 'c1', type: 'consumer230v', data: { watts: 2000 }, position: { x: 0, y: 0 } }]);
    const { container } = render(
      <InverterNode id="1" data={{ continuousPower: 1500, concurrentDevices: ['c1'] }} />
    );
    expect(screen.getByText(/Überlastung!/)).toBeInTheDocument();

    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.className).toContain('node-card--error de-node-card--error');
    expect(mainDiv.className).toContain('bg-warn-critical-bg');
  });

  it('uses watts fallback when continuousPower is omitted', () => {
    setPlannerGraph([{ id: 'c1', type: 'consumer230v', data: { watts: 1800 }, position: { x: 0, y: 0 } }]);
    const { container } = render(<InverterNode id="1" data={{ watts: 1200, concurrentDevices: ['c1'] }} />);
    expect(screen.getByText('Leistung: 1.200 W')).toBeInTheDocument();
    expect(screen.getByText(/Überlastung!/)).toBeInTheDocument();
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.className).toContain('node-card--error de-node-card--error');
  });

  it('applies selected styling and overload styling together correctly', () => {
    setPlannerGraph([{ id: 'c1', type: 'consumer230v', data: { watts: 2000 }, position: { x: 0, y: 0 } }]);
    const { container } = render(
      <InverterNode id="1" data={{ continuousPower: 1500, concurrentDevices: ['c1'] }} selected={true} />
    );

    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.className).toContain('node-card--error de-node-card--error');
    expect(mainDiv.className).toContain('bg-warn-critical-bg');
    expect(mainDiv.getAttribute('data-selected')).toBe('true');
    expect(mainDiv.className).toContain('node-card--error de-node-card--error');
    expect(mainDiv.className).not.toContain('ring-[color:var(--accent-line)]');
  });

  it('shows amber warning styling and surge banner when peakSurgeWatts exceeds surgePower within continuousPower', () => {
    setPlannerGraph([
      {
        id: 'fridge',
        type: 'consumer230v',
        data: { label: 'Kühlschrank', watts: 350, loadCategory: 'compressor' },
        position: { x: 0, y: 0 },
      },
      {
        id: 'cooker',
        type: 'consumer230v',
        data: { label: 'Kocher', watts: 500 },
        position: { x: 0, y: 120 },
      },
    ]);
    const { container } = render(
      <InverterNode
        id="1"
        data={{ continuousPower: 1600, surgePower: 2000, concurrentDevices: ['fridge', 'cooker'] }}
      />
    );

    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.className).toContain('node-card--warning de-node-card--warning bg-warn-warning-bg');
    expect(mainDiv.className).not.toContain('node-card--error');
    expect(mainDiv.className).not.toContain('bg-warn-critical-bg');

    const banner = screen.getByText('Anlaufspitze zu hoch! Spitzenleistung überschritten.');
    expect(banner).toBeInTheDocument();
    expect(banner.getAttribute('title')).toContain('2250 W');
    expect(banner.getAttribute('title')).toContain('2000 W');
    expect(screen.queryByText(/Überlastung!/)).not.toBeInTheDocument();
    expect(mainDiv.querySelectorAll('[role], [aria-label]')).toHaveLength(0);
  });

  it('keeps red continuous overload styling when both continuousPower and surgePower are exceeded', () => {
    setPlannerGraph([
      {
        id: 'fridge',
        type: 'consumer230v',
        data: { label: 'Kühlschrank', watts: 350, loadCategory: 'compressor' },
        position: { x: 0, y: 0 },
      },
      {
        id: 'heater',
        type: 'consumer230v',
        data: { label: 'Heizlüfter', watts: 1500 },
        position: { x: 0, y: 120 },
      },
    ]);
    const { container } = render(
      <InverterNode
        id="1"
        data={{ continuousPower: 1600, surgePower: 2000, concurrentDevices: ['fridge', 'heater'] }}
      />
    );

    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.className).toContain('node-card--error de-node-card--error');
    expect(mainDiv.className).toContain('bg-warn-critical-bg');
    expect(mainDiv.className).not.toContain('node-card--warning');
    expect(mainDiv.className).not.toContain('bg-warn-warning-bg');
    expect(screen.getByText(/Überlastung!/)).toBeInTheDocument();
    expect(screen.queryByText(/Anlaufspitze zu hoch!/)).not.toBeInTheDocument();
  });

  it('does not show a surge warning when surgePower is omitted', () => {
    setPlannerGraph([
      {
        id: 'fridge',
        type: 'consumer230v',
        data: { label: 'Kühlschrank', watts: 350, loadCategory: 'compressor' },
        position: { x: 0, y: 0 },
      },
      {
        id: 'cooker',
        type: 'consumer230v',
        data: { label: 'Kocher', watts: 500 },
        position: { x: 0, y: 120 },
      },
    ]);
    const { container } = render(
      <InverterNode id="1" data={{ continuousPower: 1600, concurrentDevices: ['fridge', 'cooker'] }} />
    );

    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.className).not.toContain('node-card--warning');
    expect(mainDiv.className).not.toContain('node-card--error');
    expect(screen.queryByText(/Anlaufspitze zu hoch!/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Überlastung!/)).not.toBeInTheDocument();
  });

  it('renders 3 handles without ac_in or top-input label on default standalone inverters', () => {
    render(<InverterNode id="1" data={{}} isConnectable={true} />);
    const handles = screen.getAllByTestId('react-flow-handle');
    expect(handles).toHaveLength(3);
    expect(screen.queryByText('230-V-Eingang oben')).not.toBeInTheDocument();

    // Target plus (12V DC)
    expect(handles[0]).toHaveAttribute('type', 'target');
    expect(handles[0]).toHaveAttribute('id', 'plus');

    // Target minus
    expect(handles[1]).toHaveAttribute('type', 'target');
    expect(handles[1]).toHaveAttribute('id', 'minus');

    // Source plus (230V AC out)
    expect(handles[2]).toHaveAttribute('type', 'source');
    expect(handles[2]).toHaveAttribute('id', 'plus');
  });

  it('renders 4 handles including ac_in and top-input label on combi inverters', () => {
    const { rerender } = render(
      <InverterNode id="1" data={{ hasTransferSwitch: true }} isConnectable={true} />
    );
    let handles = screen.getAllByTestId('react-flow-handle');
    expect(handles).toHaveLength(4);
    expect(handles[0]).toHaveAttribute('type', 'target');
    expect(handles[0]).toHaveAttribute('id', 'ac_in');
    expect(screen.getByText('230-V-Eingang oben')).toBeInTheDocument();

    rerender(<InverterNode id="1" data={{ chargerAmps: 70 }} isConnectable={true} />);
    handles = screen.getAllByTestId('react-flow-handle');
    expect(handles).toHaveLength(4);
    expect(handles[0]).toHaveAttribute('type', 'target');
    expect(handles[0]).toHaveAttribute('id', 'ac_in');
    expect(screen.getByText('230-V-Eingang oben')).toBeInTheDocument();
  });

  it('keeps ac_in handle mounted on standalone inverters when an existing edge targets ac_in', () => {
    setPlannerGraph(
      [],
      [
        {
          id: 'e-legacy-ac-in',
          source: 'shore-1',
          target: '1',
          sourceHandle: 'plus',
          targetHandle: 'ac_in',
        },
      ]
    );
    render(<InverterNode id="1" data={{ hasTransferSwitch: false }} isConnectable={true} />);
    const handles = screen.getAllByTestId('react-flow-handle');
    expect(handles).toHaveLength(4);
    expect(handles[0]).toHaveAttribute('type', 'target');
    expect(handles[0]).toHaveAttribute('id', 'ac_in');
    expect(screen.getByText('230-V-Eingang oben')).toBeInTheDocument();
  });

  it('zeigt die dynamische Systemspannung (12 V, 24 V, 48 V) als Eingangsspannung an', () => {
    const { rerender } = render(<InverterNode id="1" data={{}} />);
    expect(screen.getByText('12 V Eingang / 230 V Ausgang')).toBeInTheDocument();

    setPlannerGraph([
      {
        id: 'b1',
        type: 'battery',
        data: { label: '24V LiFePO4', nominalVoltage: 25.6, chemistry: 'LiFePO4' },
        position: { x: 0, y: 0 },
      },
    ]);
    rerender(<InverterNode id="1" data={{}} />);
    expect(screen.getByText('24 V Eingang / 230 V Ausgang')).toBeInTheDocument();

    setPlannerGraph([
      {
        id: 'b1',
        type: 'battery',
        data: { label: '48V LiFePO4', nominalVoltage: 51.2, chemistry: 'LiFePO4' },
        position: { x: 0, y: 0 },
      },
    ]);
    rerender(<InverterNode id="1" data={{}} />);
    expect(screen.getByText('48 V Eingang / 230 V Ausgang')).toBeInTheDocument();
  });

  it('zeigt die eigene Nennspannung des Wechselrichters vor einer abweichenden Batteriespannung an', () => {
    setPlannerGraph([
      {
        id: 'b1',
        type: 'battery',
        data: { label: '12V LiFePO4', nominalVoltage: 12.8, chemistry: 'LiFePO4' },
        position: { x: 0, y: 0 },
      },
    ]);

    const { rerender } = render(<InverterNode id="1" data={{ nominalVoltage: 24, systemVoltageV: 48 }} />);
    expect(screen.getByText('24 V Eingang / 230 V Ausgang')).toBeInTheDocument();

    rerender(<InverterNode id="1" data={{ nominalVoltage: 25.6 }} />);
    expect(screen.getByText('25,6 V Eingang / 230 V Ausgang')).toBeInTheDocument();
  });

  it('fällt bei fehlender oder ungültiger nominalVoltage auf systemVoltageV und sonst auf die Systemspannung zurück', () => {
    setPlannerGraph([
      {
        id: 'b1',
        type: 'battery',
        data: { label: '12V LiFePO4', nominalVoltage: 12.8, chemistry: 'LiFePO4' },
        position: { x: 0, y: 0 },
      },
    ]);

    const { rerender } = render(<InverterNode id="1" data={{ systemVoltageV: 48 }} />);
    expect(screen.getByText('48 V Eingang / 230 V Ausgang')).toBeInTheDocument();

    rerender(<InverterNode id="1" data={{ nominalVoltage: 0, systemVoltageV: 24 }} />);
    expect(screen.getByText('24 V Eingang / 230 V Ausgang')).toBeInTheDocument();

    rerender(<InverterNode id="1" data={{ nominalVoltage: Number.NaN, systemVoltageV: 24 }} />);
    expect(screen.getByText('24 V Eingang / 230 V Ausgang')).toBeInTheDocument();

    rerender(<InverterNode id="1" data={{ nominalVoltage: 0, systemVoltageV: -12 }} />);
    expect(screen.getByText('12 V Eingang / 230 V Ausgang')).toBeInTheDocument();

    rerender(<InverterNode id="1" data={{ nominalVoltage: Number.NaN, systemVoltageV: Number.NaN }} />);
    expect(screen.getByText('12 V Eingang / 230 V Ausgang')).toBeInTheDocument();
  });

  it('renders canonical 85% default, normalizes legacy fractional efficiency, and renders custom efficiency', () => {
    const { rerender } = render(<InverterNode id="1" data={{}} />);
    expect(screen.getByText('Effizienz: 85%')).toBeInTheDocument();

    rerender(<InverterNode id="1" data={{ efficiency: 0.85 }} />);
    expect(screen.getByText('Effizienz: 85%')).toBeInTheDocument();

    rerender(<InverterNode id="1" data={{ efficiency: 92 }} />);
    expect(screen.getByText('Effizienz: 92%')).toBeInTheDocument();
  });

  it('renders RCD badge states accurately for missing, Type AC, unverified A/F/omitted, and proven A/F or Type B', () => {
    const { rerender } = render(<InverterNode id="1" data={{ hasRcd: false }} />);
    const missingBadge = screen.getByTestId('inverter-rcd-badge');
    expect(missingBadge).toHaveTextContent('RCD (30mA): Fehlt');
    expect(missingBadge).toHaveAttribute('data-rcd-status', 'missing');
    expect(missingBadge.className).toContain('text-warn-critical');
    expect(missingBadge.className).toContain('bg-warn-critical-bg');

    rerender(<InverterNode id="1" data={{ hasRcd: true, rcdType: 'AC' }} />);
    const invalidBadge = screen.getByTestId('inverter-rcd-badge');
    expect(invalidBadge).toHaveTextContent('RCD (30mA): Typ AC (unzulässig)');
    expect(invalidBadge).toHaveAttribute('data-rcd-status', 'invalid');
    expect(invalidBadge.className).toContain('text-warn-critical');
    expect(invalidBadge.className).toContain('bg-warn-critical-bg');
    expect(invalidBadge.className).toContain('border-warn-critical-border');

    rerender(<InverterNode id="1" data={{ hasRcd: true }} />);
    const omittedTypeBadge = screen.getByTestId('inverter-rcd-badge');
    expect(omittedTypeBadge).toHaveTextContent('RCD (30mA): Typ ungeklärt');
    expect(omittedTypeBadge).toHaveAttribute('data-rcd-status', 'unverified');
    expect(omittedTypeBadge.className).toContain('text-warn-warning');
    expect(omittedTypeBadge.className).toContain('bg-warn-warning-bg');
    expect(omittedTypeBadge.className).toContain('border-warn-warning-border');

    rerender(<InverterNode id="1" data={{ hasRcd: true, rcdType: 'A' }} />);
    const unprovenABadge = screen.getByTestId('inverter-rcd-badge');
    expect(unprovenABadge).toHaveTextContent('RCD (30mA): Typ A (ungeprüft)');
    expect(unprovenABadge).toHaveAttribute('data-rcd-status', 'unverified');
    expect(unprovenABadge.className).toContain('text-warn-warning');

    rerender(<InverterNode id="1" data={{ hasRcd: true, rcdType: 'F', rcdProofNoSmoothDc: false }} />);
    const unprovenFBadge = screen.getByTestId('inverter-rcd-badge');
    expect(unprovenFBadge).toHaveTextContent('RCD (30mA): Typ F (ungeprüft)');
    expect(unprovenFBadge).toHaveAttribute('data-rcd-status', 'unverified');
    expect(unprovenFBadge.className).toContain('text-warn-warning');

    rerender(<InverterNode id="1" data={{ hasRcd: true, rcdType: 'A', rcdProofNoSmoothDc: true }} />);
    const provenABadge = screen.getByTestId('inverter-rcd-badge');
    expect(provenABadge).toHaveTextContent('RCD (30mA): Typ A');
    expect(provenABadge).toHaveAttribute('data-rcd-status', 'ok');
    expect(provenABadge.className).toContain('text-success');

    rerender(<InverterNode id="1" data={{ hasRcd: true, rcdType: 'F', rcdProofNoSmoothDc: true }} />);
    const provenFBadge = screen.getByTestId('inverter-rcd-badge');
    expect(provenFBadge).toHaveTextContent('RCD (30mA): Typ F');
    expect(provenFBadge).toHaveAttribute('data-rcd-status', 'ok');
    expect(provenFBadge.className).toContain('text-success');

    rerender(<InverterNode id="1" data={{ hasRcd: true, rcdType: 'B' }} />);
    const okBadge = screen.getByTestId('inverter-rcd-badge');
    expect(okBadge).toHaveTextContent('RCD (30mA): Typ B');
    expect(okBadge).toHaveAttribute('data-rcd-status', 'ok');
    expect(okBadge.className).toContain('text-success');
  });

  describe('DC-Spannungsinsel-Auflösung', () => {
    const primary12vBattery = {
      id: 'bat-12',
      type: 'battery',
      data: {
        label: '12V Hauptbank',
        nominalVoltage: 12.8,
        capacity: 200,
        chemistry: 'LiFePO4',
        bankId: 'bank-12',
        bankTopology: 'single',
      },
      position: { x: 0, y: 0 },
    };

    const secondary24vBattery = {
      id: 'bat-24',
      type: 'battery',
      data: {
        label: '24V Sekundärbank',
        nominalVoltage: 25.6,
        capacity: 200,
        chemistry: 'LiFePO4',
        bankId: 'bank-24',
        bankTopology: 'single',
      },
      position: { x: 0, y: 160 },
    };

    const secondary48vBattery = {
      id: 'bat-48',
      type: 'battery',
      data: {
        label: '48V Sekundärbank',
        nominalVoltage: 51.2,
        capacity: 100,
        chemistry: 'LiFePO4',
        bankId: 'bank-48',
        bankTopology: 'single',
      },
      position: { x: 0, y: 320 },
    };

    const inverterNode = {
      id: 'inv-1',
      type: 'inverter',
      data: { label: 'Wechselrichter', continuousPower: 2400 },
      position: { x: 260, y: 160 },
    };

    it('zeigt die Spannung der angeschlossenen 24-V- oder 48-V-Sekundärinsel statt globaler 12 V an', () => {
      setPlannerGraph(
        [primary12vBattery, secondary24vBattery, inverterNode],
        [
          {
            id: 'e-bat24-inv',
            source: 'bat-24',
            sourceHandle: 'plus',
            target: 'inv-1',
            targetHandle: 'plus',
            data: { edgeDomain: 'DC_12V' },
          },
        ]
      );

      const { rerender } = render(<InverterNode id="inv-1" data={inverterNode.data} />);
      expect(screen.getByText('24 V Eingang / 230 V Ausgang')).toBeInTheDocument();

      setPlannerGraph(
        [primary12vBattery, secondary48vBattery, inverterNode],
        [
          {
            id: 'e-bat48-inv',
            source: 'bat-48',
            sourceHandle: 'plus',
            target: 'inv-1',
            targetHandle: 'plus',
            data: { edgeDomain: 'DC_12V' },
          },
        ]
      );

      rerender(<InverterNode id="inv-1" data={{ ...inverterNode.data }} />);
      expect(screen.getByText('48 V Eingang / 230 V Ausgang')).toBeInTheDocument();
    });

    it('fällt bei unverbundenem Wechselrichter weiterhin auf die globale Systemspannung zurück', () => {
      setPlannerGraph([primary12vBattery, secondary24vBattery, inverterNode], []);

      render(<InverterNode id="inv-1" data={inverterNode.data} />);
      expect(screen.getByText('12 V Eingang / 230 V Ausgang')).toBeInTheDocument();
    });

    it('bevorzugt explizite nominalVoltage oder systemVoltageV vor der verbundenen DC-Insel', () => {
      setPlannerGraph(
        [primary12vBattery, secondary24vBattery, inverterNode],
        [
          {
            id: 'e-bat24-inv',
            source: 'bat-24',
            sourceHandle: 'plus',
            target: 'inv-1',
            targetHandle: 'plus',
            data: { edgeDomain: 'DC_12V' },
          },
        ]
      );

      const { rerender } = render(
        <InverterNode id="inv-1" data={{ ...inverterNode.data, nominalVoltage: 48 }} />
      );
      expect(screen.getByText('48 V Eingang / 230 V Ausgang')).toBeInTheDocument();

      rerender(<InverterNode id="inv-1" data={{ ...inverterNode.data, systemVoltageV: 48 }} />);
      expect(screen.getByText('48 V Eingang / 230 V Ausgang')).toBeInTheDocument();
    });

    it('zeigt bei Spannungskonflikt oder ungeklärter Banktopologie ein neutrales Label ohne 12-V-Fallback', () => {
      const busbar = {
        id: 'bus-conflict',
        type: 'busbar',
        data: { label: 'Plus-Schiene', polarity: 'plus' },
        position: { x: 140, y: 120 },
      };

      // Spannungskonflikt: 12-V- und 48-V-Batterie auf derselben DC-Insel
      setPlannerGraph(
        [primary12vBattery, secondary48vBattery, busbar, inverterNode],
        [
          {
            id: 'e-12-bus',
            source: 'bat-12',
            sourceHandle: 'plus',
            target: 'bus-conflict',
            targetHandle: 'in',
            data: { edgeDomain: 'DC_12V' },
          },
          {
            id: 'e-48-bus',
            source: 'bat-48',
            sourceHandle: 'plus',
            target: 'bus-conflict',
            targetHandle: 'in',
            data: { edgeDomain: 'DC_12V' },
          },
          {
            id: 'e-bus-inv',
            source: 'bus-conflict',
            sourceHandle: 'out',
            target: 'inv-1',
            targetHandle: 'plus',
            data: { edgeDomain: 'DC_12V' },
          },
        ]
      );

      const { rerender } = render(<InverterNode id="inv-1" data={inverterNode.data} />);
      expect(screen.getByText('DC-Eingang (ungeklärt) / 230 V Ausgang')).toBeInTheDocument();
      expect(screen.queryByText(/12 V Eingang/)).not.toBeInTheDocument();

      // Ungeklärte Banktopologie: zwei gleichspannige Batterien ohne deklarierte Verschaltung
      const batA = {
        id: 'bat-a',
        type: 'battery',
        data: { label: 'Bat A', nominalVoltage: 12.8, capacity: 100, chemistry: 'LiFePO4' },
        position: { x: 0, y: 0 },
      };
      const batB = {
        id: 'bat-b',
        type: 'battery',
        data: { label: 'Bat B', nominalVoltage: 12.8, capacity: 100, chemistry: 'LiFePO4' },
        position: { x: 0, y: 120 },
      };
      setPlannerGraph(
        [batA, batB, busbar, inverterNode],
        [
          {
            id: 'e-a-bus',
            source: 'bat-a',
            sourceHandle: 'plus',
            target: 'bus-conflict',
            targetHandle: 'in',
            data: { edgeDomain: 'DC_12V' },
          },
          {
            id: 'e-b-bus',
            source: 'bat-b',
            sourceHandle: 'plus',
            target: 'bus-conflict',
            targetHandle: 'in',
            data: { edgeDomain: 'DC_12V' },
          },
          {
            id: 'e-bus-inv-unassigned',
            source: 'bus-conflict',
            sourceHandle: 'out',
            target: 'inv-1',
            targetHandle: 'plus',
            data: { edgeDomain: 'DC_12V' },
          },
        ]
      );

      rerender(<InverterNode id="inv-1" data={{ ...inverterNode.data }} />);
      expect(screen.getByText('DC-Eingang (ungeklärt) / 230 V Ausgang')).toBeInTheDocument();
      expect(screen.queryByText(/12 V Eingang/)).not.toBeInTheDocument();
    });
  });
});
