import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import BatteryNode from './BatteryNode';
import { asDivProps, type MockHandleProps } from '../../test-helpers/reactflowMocks';

const mockUpdateNodeData = vi.fn();
vi.mock('../../store/usePlannerStore', () => ({
  usePlannerStore: vi.fn((selector: (state: { updateNodeData: unknown }) => unknown) =>
    selector({ updateNodeData: mockUpdateNodeData })
  ),
}));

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

describe('BatteryNode Component', () => {
  beforeEach(() => {
    mockUpdateNodeData.mockClear();
  });

  it('renders default label when no label is provided', () => {
    render(<BatteryNode id="1" data={{}} />);
    expect(screen.getByText('Batterie')).toBeInTheDocument();
  });

  it('renders custom label when provided in data', () => {
    render(<BatteryNode id="1" data={{ label: 'Custom Battery' }} />);
    expect(screen.getByText('Custom Battery')).toBeInTheDocument();
  });

  it('renders default capacity when no capacity is provided', () => {
    render(<BatteryNode id="1" data={{}} />);
    expect(screen.getByText('Kapazität: 0 Ah')).toBeInTheDocument();
  });

  it('renders custom capacity when provided in data', () => {
    render(<BatteryNode id="1" data={{ capacity: 200 }} />);
    expect(screen.getByText('Kapazität: 200 Ah')).toBeInTheDocument();
  });

  it('renders default chemistry when no chemistry is provided', () => {
    render(<BatteryNode id="1" data={{}} />);
    expect(screen.getByText('Chemie: LiFePO4')).toBeInTheDocument();
  });

  it('renders custom chemistry when provided in data', () => {
    render(<BatteryNode id="1" data={{ chemistry: 'AGM' }} />);
    expect(screen.getByText('Chemie: AGM')).toBeInTheDocument();
  });

  it('applies selected styling when selected is true', () => {
    const { container } = render(<BatteryNode id="1" data={{}} selected={true} />);
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.getAttribute('data-selected')).toBe('true');
    expect(mainDiv.className).toContain('node-card--selected de-node-card--selected');
  });

  it('does not apply selected styling when selected is false', () => {
    const { container } = render(<BatteryNode id="1" data={{}} selected={false} />);
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.getAttribute('data-selected')).toBeNull();
    expect(mainDiv.className).not.toContain('ring-[color:var(--accent-line)]');
  });

  it('renders 4 Handle components with correct props', () => {
    render(<BatteryNode id="1" data={{}} isConnectable={true} />);
    const handles = screen.getAllByTestId('react-flow-handle');
    expect(handles).toHaveLength(4);

    // Source Plus
    expect(handles[0]).toHaveAttribute('type', 'source');
    expect(handles[0]).toHaveAttribute('id', 'plus');

    // Source Minus
    expect(handles[1]).toHaveAttribute('type', 'source');
    expect(handles[1]).toHaveAttribute('id', 'minus');

    // Target Plus
    expect(handles[2]).toHaveAttribute('type', 'target');
    expect(handles[2]).toHaveAttribute('id', 'plus');

    // Target Minus
    expect(handles[3]).toHaveAttribute('type', 'target');
    expect(handles[3]).toHaveAttribute('id', 'minus');
  });

  it('opens a constrained chemistry select on double-click and commits Blei', () => {
    render(<BatteryNode id="bat-1" data={{ chemistry: 'LiFePO4' }} />);

    fireEvent.doubleClick(screen.getByText(/Chemie: LiFePO4/));
    const select = screen.getByRole('combobox', { name: /Chemie/i }) as HTMLSelectElement;
    const options = Array.from(select.options).map((o) => o.value);
    expect(options).toEqual(['LiFePO4', 'AGM', 'Gel', 'Blei']);

    fireEvent.change(select, { target: { value: 'Blei' } });
    fireEvent.blur(select);

    expect(mockUpdateNodeData).toHaveBeenCalledWith('bat-1', { chemistry: 'Blei' });
  });

  it('normalizes legacy unnormalized chemistry strings cleanly when opening inline editor', () => {
    render(<BatteryNode id="bat-2" data={{ chemistry: 'lead-acid' }} />);
    expect(screen.getByText('Chemie: lead-acid')).toBeInTheDocument();

    fireEvent.doubleClick(screen.getByText('Chemie: lead-acid'));
    const select = screen.getByRole('combobox', { name: /Chemie/i }) as HTMLSelectElement;
    expect(select.value).toBe('Blei');
  });

  it('renders nominalVoltage and starter/house role badges when configured', () => {
    const { rerender } = render(<BatteryNode id="bat-3" data={{ nominalVoltage: 25.6, role: 'house' }} />);
    expect(screen.getByTestId('battery-voltage-badge')).toHaveTextContent('25,6 V');
    const houseBadge = screen.getByTestId('battery-role-badge');
    expect(houseBadge).toHaveTextContent('Aufbaubatterie');
    expect(houseBadge).toHaveAttribute('data-battery-role', 'house');

    rerender(<BatteryNode id="bat-3" data={{ nominalVoltage: 12, role: 'starter' }} />);
    expect(screen.getByTestId('battery-voltage-badge')).toHaveTextContent('12 V');
    const starterBadge = screen.getByTestId('battery-role-badge');
    expect(starterBadge).toHaveTextContent('Starterbatterie');
    expect(starterBadge).toHaveAttribute('data-battery-role', 'starter');
  });

  it('renders bankId, bankTopology, and BMS limits when configured', () => {
    const { rerender } = render(
      <BatteryNode
        id="bat-bank"
        data={{
          bankId: 'house-main',
          bankTopology: 'series-parallel',
          bankSeries: 2,
          bankParallel: 3,
          bmsContinuousDischarge: 150,
          bmsContinuousCharge: 100,
        }}
      />
    );
    expect(screen.getByTestId('battery-bank-id')).toHaveTextContent('Bank: house-main');
    expect(screen.getByTestId('battery-bank-topology')).toHaveTextContent(
      'Verschaltung: Reihe-Parallel (2S3P)'
    );
    expect(screen.getByTestId('battery-bms-discharge')).toHaveTextContent('BMS Entladen: 150 A');
    expect(screen.getByTestId('battery-bms-charge')).toHaveTextContent('BMS Laden: 100 A');

    rerender(<BatteryNode id="bat-bank" data={{ bankTopology: 'parallel' }} />);
    expect(screen.queryByTestId('battery-bank-id')).not.toBeInTheDocument();
    expect(screen.getByTestId('battery-bank-topology')).toHaveTextContent('Verschaltung: Parallel');
    expect(screen.queryByTestId('battery-bms-discharge')).not.toBeInTheDocument();
    expect(screen.queryByTestId('battery-bms-charge')).not.toBeInTheDocument();

    rerender(<BatteryNode id="bat-bank" data={{ bankTopology: 'series' }} />);
    expect(screen.getByTestId('battery-bank-topology')).toHaveTextContent('Verschaltung: Reihe');

    rerender(<BatteryNode id="bat-bank" data={{ bankTopology: 'single' }} />);
    expect(screen.getByTestId('battery-bank-topology')).toHaveTextContent('Verschaltung: Einzeln');
  });

  it('omits bankId, bankTopology, and BMS limits when absent or non-positive', () => {
    render(
      <BatteryNode
        id="bat-empty"
        data={{
          bankId: '   ',
          bmsContinuousDischarge: 0,
          bmsContinuousCharge: -10,
        }}
      />
    );
    expect(screen.queryByTestId('battery-bank-id')).not.toBeInTheDocument();
    expect(screen.queryByTestId('battery-bank-topology')).not.toBeInTheDocument();
    expect(screen.queryByTestId('battery-bms-discharge')).not.toBeInTheDocument();
    expect(screen.queryByTestId('battery-bms-charge')).not.toBeInTheDocument();
  });

  it('infers starter role badge from label when role is unset and omits badge for non-starter or blank labels', () => {
    const { rerender } = render(<BatteryNode id="bat-inferred" data={{ label: 'Starterbatterie' }} />);
    const inferredBadge = screen.getByTestId('battery-role-badge');
    expect(inferredBadge).toHaveTextContent('Starterbatterie');
    expect(inferredBadge).toHaveAttribute('data-battery-role', 'starter');

    rerender(<BatteryNode id="bat-inferred" data={{ label: '   ' }} />);
    expect(screen.queryByTestId('battery-role-badge')).not.toBeInTheDocument();

    rerender(<BatteryNode id="bat-inferred" data={{ label: 123 as unknown as string }} />);
    expect(screen.queryByTestId('battery-role-badge')).not.toBeInTheDocument();

    rerender(<BatteryNode id="bat-inferred" data={{ label: 'Aufbaubatterie' }} />);
    expect(screen.queryByTestId('battery-role-badge')).not.toBeInTheDocument();
  });

  it('gives explicit house role precedence over a starter-like label and keeps bank metadata visible', () => {
    render(
      <BatteryNode
        id="bat-explicit-house"
        data={{
          label: 'Starterbatterie',
          role: 'house',
          bankId: 'house-main',
          bankTopology: 'parallel',
        }}
      />
    );
    const badge = screen.getByTestId('battery-role-badge');
    expect(badge).toHaveTextContent('Aufbaubatterie');
    expect(badge).toHaveAttribute('data-battery-role', 'house');
    expect(screen.getByTestId('battery-bank-id')).toHaveTextContent('Bank: house-main');
    expect(screen.getByTestId('battery-bank-topology')).toHaveTextContent('Verschaltung: Parallel');
  });

  it('hides stale bank metadata on explicit and label-inferred starter batteries while keeping BMS limits', () => {
    const { rerender } = render(
      <BatteryNode
        id="bat-starter-bank"
        data={{
          label: 'Fahrzeugbatterie',
          role: 'starter',
          bankId: 'house-main',
          bankTopology: 'series-parallel',
          bankSeries: 2,
          bankParallel: 2,
          bmsContinuousDischarge: 120,
          bmsContinuousCharge: 80,
        }}
      />
    );
    expect(screen.getByTestId('battery-role-badge')).toHaveAttribute('data-battery-role', 'starter');
    expect(screen.queryByTestId('battery-bank-id')).not.toBeInTheDocument();
    expect(screen.queryByTestId('battery-bank-topology')).not.toBeInTheDocument();
    expect(screen.getByTestId('battery-bms-discharge')).toHaveTextContent('BMS Entladen: 120 A');
    expect(screen.getByTestId('battery-bms-charge')).toHaveTextContent('BMS Laden: 80 A');

    rerender(
      <BatteryNode
        id="bat-starter-bank"
        data={{
          label: 'Startbatterie',
          bankId: 'house-main',
          bankTopology: 'parallel',
          bmsContinuousDischarge: 120,
        }}
      />
    );
    expect(screen.getByTestId('battery-role-badge')).toHaveAttribute('data-battery-role', 'starter');
    expect(screen.queryByTestId('battery-bank-id')).not.toBeInTheDocument();
    expect(screen.queryByTestId('battery-bank-topology')).not.toBeInTheDocument();
    expect(screen.getByTestId('battery-bms-discharge')).toHaveTextContent('BMS Entladen: 120 A');
  });
});
