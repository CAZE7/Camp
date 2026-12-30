import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useEdges, useNodes } from '@xyflow/react';
import InverterNode from './InverterNode';
import { asDivProps, type MockHandleProps } from '../../test-helpers/reactflowMocks';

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
    useNodes: vi.fn(),
    useEdges: vi.fn(),
    useUpdateNodeInternals: () => mockUpdateNodeInternals,
  };
});

describe('InverterNode Component', () => {
  beforeEach(() => {
    vi.mocked(useNodes).mockReturnValue([]);
    vi.mocked(useEdges).mockReturnValue([]);
    mockUpdateNodeInternals.mockClear();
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
    vi.mocked(useNodes).mockReturnValue([
      { id: 'c1', type: 'consumer230v', data: { watts: 1000 }, position: { x: 0, y: 0 } },
    ]);
    render(<InverterNode id="1" data={{ continuousPower: 1500, concurrentDevices: ['c1'] }} />);
    expect(screen.queryByText(/Überlastung!/)).not.toBeInTheDocument();
  });

  it('shows overload warning and red styling when over continuous power limit', () => {
    vi.mocked(useNodes).mockReturnValue([
      { id: 'c1', type: 'consumer230v', data: { watts: 2000 }, position: { x: 0, y: 0 } },
    ]);
    const { container } = render(
      <InverterNode id="1" data={{ continuousPower: 1500, concurrentDevices: ['c1'] }} />
    );
    expect(screen.getByText(/Überlastung!/)).toBeInTheDocument();

    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.className).toContain('node-card--error de-node-card--error');
    expect(mainDiv.className).toContain('bg-warn-critical-bg');
  });

  it('uses watts fallback when continuousPower is omitted', () => {
    vi.mocked(useNodes).mockReturnValue([
      { id: 'c1', type: 'consumer230v', data: { watts: 1800 }, position: { x: 0, y: 0 } },
    ]);
    const { container } = render(<InverterNode id="1" data={{ watts: 1200, concurrentDevices: ['c1'] }} />);
    expect(screen.getByText('Leistung: 1.200 W')).toBeInTheDocument();
    expect(screen.getByText(/Überlastung!/)).toBeInTheDocument();
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.className).toContain('node-card--error de-node-card--error');
  });

  it('applies selected styling and overload styling together correctly', () => {
    vi.mocked(useNodes).mockReturnValue([
      { id: 'c1', type: 'consumer230v', data: { watts: 2000 }, position: { x: 0, y: 0 } },
    ]);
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
    vi.mocked(useEdges).mockReturnValue([
      {
        id: 'e-legacy-ac-in',
        source: 'shore-1',
        target: '1',
        sourceHandle: 'plus',
        targetHandle: 'ac_in',
      },
    ]);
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

    vi.mocked(useNodes).mockReturnValue([
      {
        id: 'b1',
        type: 'battery',
        data: { label: '24V LiFePO4', nominalVoltage: 25.6, chemistry: 'LiFePO4' },
        position: { x: 0, y: 0 },
      },
    ]);
    rerender(<InverterNode id="1" data={{}} />);
    expect(screen.getByText('24 V Eingang / 230 V Ausgang')).toBeInTheDocument();

    vi.mocked(useNodes).mockReturnValue([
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
    vi.mocked(useNodes).mockReturnValue([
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
    vi.mocked(useNodes).mockReturnValue([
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

  it('renders RCD warning badge when hasRcd is false and RCD type badge when configured', () => {
    const { rerender } = render(<InverterNode id="1" data={{ hasRcd: false }} />);
    const missingBadge = screen.getByTestId('inverter-rcd-badge');
    expect(missingBadge).toHaveTextContent('RCD (30mA): Fehlt');
    expect(missingBadge).toHaveAttribute('data-rcd-status', 'missing');
    expect(missingBadge.className).toContain('text-warn-critical');

    rerender(<InverterNode id="1" data={{ hasRcd: true, rcdType: 'B' }} />);
    const okBadge = screen.getByTestId('inverter-rcd-badge');
    expect(okBadge).toHaveTextContent('RCD (30mA): Typ B');
    expect(okBadge).toHaveAttribute('data-rcd-status', 'ok');
    expect(okBadge.className).toContain('text-success');
  });
});
