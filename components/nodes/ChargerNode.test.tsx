import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import ChargerNode from './ChargerNode';
import MpptControllerNode from './MpptControllerNode';
import DcdcChargerNode from './DcdcChargerNode';
import AcBatteryChargerNode from './AcBatteryChargerNode';
import { asDivProps, type MockHandleProps } from '../../test-helpers/reactflowMocks';

// Mock reactflow Handle since it might need a context provider
vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual('@xyflow/react');
  return {
    ...actual,
    Handle: ({ 'data-testid': testId, isConnectable, ...props }: MockHandleProps) => (
      <div data-testid={testId || 'react-flow-handle'} {...asDivProps(props)} />
    ),
    Position: {
      Left: 'left',
      Right: 'right',
      Top: 'top',
      Bottom: 'bottom',
    },
  };
});

describe('ChargerNode Component', () => {
  it('renders default label when no label is provided', () => {
    render(<ChargerNode id="1" data={{}} />);
    expect(screen.getByText('Ladequelle')).toBeInTheDocument();
  });

  it('renders custom label when provided in data', () => {
    render(<ChargerNode id="1" data={{ label: 'Custom Charger' }} />);
    expect(screen.getByText('Custom Charger')).toBeInTheDocument();
  });

  it('renders default amps and canonical 90% efficiency when not provided', () => {
    render(<ChargerNode id="1" data={{}} />);
    expect(screen.getByText('Ladeleistung: 0 A')).toBeInTheDocument();
    expect(screen.getByText('Effizienz: 90%')).toBeInTheDocument();
  });

  it('renders custom amps and efficiency when provided in data', () => {
    render(<ChargerNode id="1" data={{ amps: 50, efficiency: 95 }} />);
    expect(screen.getByText('Ladeleistung: 50 A')).toBeInTheDocument();
    expect(screen.getByText('Effizienz: 95%')).toBeInTheDocument();
  });

  it('normalizes legacy fractional efficiency and falls back to 90% when efficiency is 0', () => {
    const { rerender } = render(<ChargerNode id="1" data={{ amps: 50, efficiency: 0.92 }} />);
    expect(screen.getByText('Effizienz: 92%')).toBeInTheDocument();

    rerender(<ChargerNode id="1" data={{ amps: 50, efficiency: 0 }} />);
    expect(screen.getByText('Effizienz: 90%')).toBeInTheDocument();
  });

  it('applies selected styling when selected is true', () => {
    const { container } = render(<ChargerNode id="1" data={{}} selected={true} />);
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.getAttribute('data-selected')).toBe('true');
    expect(mainDiv.className).toContain('node-card--selected de-node-card--selected');
  });

  it('does not apply selected styling when selected is false', () => {
    const { container } = render(<ChargerNode id="1" data={{}} selected={false} />);
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.getAttribute('data-selected')).toBeNull();
    expect(mainDiv.className).not.toContain('ring-[color:var(--accent-line)]');
  });

  it('renders Handle components with correct props', () => {
    render(<ChargerNode id="1" data={{}} isConnectable={true} />);
    const handles = screen.getAllByTestId('react-flow-handle');
    expect(handles.length).toBe(4);

    // Check types
    const sourceHandles = handles.filter((h) => h.getAttribute('type') === 'source');
    const targetHandles = handles.filter((h) => h.getAttribute('type') === 'target');
    expect(sourceHandles.length).toBe(2);
    expect(targetHandles.length).toBe(2);

    // Check plus/minus ids
    expect(sourceHandles[0]).toHaveAttribute('id', 'plus');
    expect(sourceHandles[1]).toHaveAttribute('id', 'minus');
    expect(targetHandles[0]).toHaveAttribute('id', 'plus');
    expect(targetHandles[1]).toHaveAttribute('id', 'minus');
  });
});

describe('MpptControllerNode Component', () => {
  it('renders MPPT symbol, solar tone, PV/BAT handle labels, and maxPvVoltage when configured', () => {
    const { container } = render(
      <MpptControllerNode id="mppt-1" data={{ amps: 30, maxPvVoltage: 100 }} isConnectable={true} />
    );
    expect(screen.getByText('Solar-Laderegler (MPPT)')).toBeInTheDocument();
    expect(screen.getByTestId('din-code')).toHaveTextContent('MPPT');
    expect(container.querySelector('.node-symbol--solar')).not.toBeNull();
    expect(screen.getByText('Max. PV-Spannung: 100 V')).toBeInTheDocument();
    expect(screen.getByText('PV+ / PV−')).toBeInTheDocument();
    expect(screen.getByText('BAT+ / BAT−')).toBeInTheDocument();

    const handles = screen.getAllByTestId('react-flow-handle');
    expect(handles).toHaveLength(4);
    const targetHandles = handles.filter((h) => h.getAttribute('type') === 'target');
    const sourceHandles = handles.filter((h) => h.getAttribute('type') === 'source');
    expect(targetHandles.map((h) => h.getAttribute('id'))).toEqual(['plus', 'minus']);
    expect(sourceHandles.map((h) => h.getAttribute('id'))).toEqual(['plus', 'minus']);
    expect(targetHandles[0]).toHaveAttribute('title', 'PV+');
    expect(targetHandles[1]).toHaveAttribute('title', 'PV-');
    expect(sourceHandles[0]).toHaveAttribute('title', 'BAT+');
    expect(sourceHandles[1]).toHaveAttribute('title', 'BAT-');
  });

  it('omits maxPvVoltage line when not configured', () => {
    render(<MpptControllerNode id="mppt-2" data={{ amps: 20 }} isConnectable={true} />);
    expect(screen.queryByText(/Max\. PV-Spannung/)).not.toBeInTheDocument();
  });
});

describe('DcdcChargerNode Component', () => {
  it('renders DC-DC symbol, DC tone, and four DC handles', () => {
    const { container } = render(<DcdcChargerNode id="dc-1" data={{ amps: 30 }} isConnectable={true} />);
    expect(screen.getByText('Ladebooster (DC-DC)')).toBeInTheDocument();
    expect(screen.getByTestId('din-code')).toHaveTextContent('DC-DC');
    expect(container.querySelector('.node-symbol--dc')).not.toBeNull();

    const handles = screen.getAllByTestId('react-flow-handle');
    expect(handles).toHaveLength(4);
    expect(handles.filter((h) => h.getAttribute('type') === 'target')).toHaveLength(2);
    expect(handles.filter((h) => h.getAttribute('type') === 'source')).toHaveLength(2);
    expect(screen.queryByTestId('dcdc-control-signal')).not.toBeInTheDocument();
  });

  it('renders controlSignal label through ChargerNodeShell when configured', () => {
    const { rerender } = render(
      <DcdcChargerNode id="dc-2" data={{ amps: 30, controlSignal: 'dplus' }} isConnectable={true} />
    );
    expect(screen.getByTestId('dcdc-control-signal')).toHaveTextContent('Steuersignal: D+ (Lichtmaschine)');

    rerender(<DcdcChargerNode id="dc-2" data={{ amps: 30, controlSignal: 'ign' }} isConnectable={true} />);
    expect(screen.getByTestId('dcdc-control-signal')).toHaveTextContent('Steuersignal: Zündplus (IGN)');

    rerender(
      <DcdcChargerNode id="dc-2" data={{ amps: 30, controlSignal: 'voltage' }} isConnectable={true} />
    );
    expect(screen.getByTestId('dcdc-control-signal')).toHaveTextContent('Steuersignal: Spannungserkennung');

    rerender(<DcdcChargerNode id="dc-2" data={{ amps: 30, controlSignal: 'none' }} isConnectable={true} />);
    expect(screen.getByTestId('dcdc-control-signal')).toHaveTextContent('Steuersignal: Kein Steuersignal');
  });

  it('renders outputVoltageV formatted via formatNumberDe when positive and omits it otherwise', () => {
    const { rerender } = render(
      <DcdcChargerNode id="dc-3" data={{ amps: 30, outputVoltageV: 24 }} isConnectable={true} />
    );
    expect(screen.getByTestId('dcdc-output-voltage')).toHaveTextContent('Ausgang: 24 V');
    expect(screen.queryByTestId('dcdc-control-signal')).not.toBeInTheDocument();

    rerender(
      <DcdcChargerNode
        id="dc-3"
        data={{ amps: 30, outputVoltageV: 13.8, controlSignal: 'dplus' }}
        isConnectable={true}
      />
    );
    expect(screen.getByTestId('dcdc-output-voltage')).toHaveTextContent('Ausgang: 13,8 V');
    expect(screen.getByTestId('dcdc-control-signal')).toHaveTextContent('Steuersignal: D+ (Lichtmaschine)');

    rerender(<DcdcChargerNode id="dc-3" data={{ amps: 30 }} isConnectable={true} />);
    expect(screen.queryByTestId('dcdc-output-voltage')).not.toBeInTheDocument();

    rerender(<DcdcChargerNode id="dc-3" data={{ amps: 30, outputVoltageV: 0 }} isConnectable={true} />);
    expect(screen.queryByTestId('dcdc-output-voltage')).not.toBeInTheDocument();

    rerender(<DcdcChargerNode id="dc-3" data={{ amps: 30, outputVoltageV: -12 }} isConnectable={true} />);
    expect(screen.queryByTestId('dcdc-output-voltage')).not.toBeInTheDocument();
  });
});

describe('AcBatteryChargerNode Component', () => {
  it('renders AC CHG symbol, AC tone, and exactly three handles (centered ac_in left + plus/minus right)', () => {
    const { container } = render(<AcBatteryChargerNode id="ac-1" data={{ amps: 20 }} isConnectable={true} />);
    expect(screen.getByText('230-V-Ladegerät')).toBeInTheDocument();
    expect(screen.getByTestId('din-code')).toHaveTextContent('AC CHG');
    expect(container.querySelector('.node-symbol--ac')).not.toBeNull();

    const handles = screen.getAllByTestId('react-flow-handle');
    expect(handles).toHaveLength(3);

    const targetHandles = handles.filter((h) => h.getAttribute('type') === 'target');
    const sourceHandles = handles.filter((h) => h.getAttribute('type') === 'source');
    expect(targetHandles).toHaveLength(1);
    expect(targetHandles[0]).toHaveAttribute('id', 'ac_in');
    expect(targetHandles[0]).toHaveAttribute('position', 'left');
    expect((targetHandles[0] as HTMLElement).style.top).toBe('50%');

    expect(sourceHandles).toHaveLength(2);
    expect(sourceHandles.map((h) => h.getAttribute('id'))).toEqual(['plus', 'minus']);
  });
});
