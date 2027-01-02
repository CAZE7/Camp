import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import SolarNode from './SolarNode';
import { asDivProps, type MockHandleProps } from '../../test-helpers/reactflowMocks';
import { usePlannerStore } from '../../store/usePlannerStore';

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

describe('SolarNode Component', () => {
  it('renders default label when no label is provided', () => {
    render(<SolarNode id="1" data={{}} />);
    expect(screen.getByText('Solarmodul')).toBeInTheDocument();
  });

  it('renders custom label when provided in data', () => {
    render(<SolarNode id="1" data={{ label: 'Custom Solar Panel' }} />);
    expect(screen.getByText('Custom Solar Panel')).toBeInTheDocument();
  });

  it('renders default voltage and amps when not provided', () => {
    render(<SolarNode id="1" data={{}} />);
    expect(screen.getByText('Spannung: 0 V')).toBeInTheDocument();
    expect(screen.getByText('Strom: 0 A')).toBeInTheDocument();
  });

  it('renders custom voltage and amps when provided in data', () => {
    render(<SolarNode id="1" data={{ voltage: 12, amps: 5.5 }} />);
    expect(screen.getByText('Spannung: 12 V')).toBeInTheDocument();
    expect(screen.getByText('Strom: 5,5 A')).toBeInTheDocument();
  });

  it('prefers vmp over legacy voltage and commits vmp while clearing voltage on inline edit', () => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'solar-edit-1',
          type: 'solar',
          position: { x: 0, y: 0 },
          data: { watts: 175, vmp: 19.4, voltage: 18, amps: 9.03 },
        },
      ],
      edges: [],
    });

    render(<SolarNode id="solar-edit-1" data={{ watts: 175, vmp: 19.4, voltage: 18, amps: 9.03 }} />);
    const voltageDisplay = screen.getByText('Spannung: 19,4 V');
    fireEvent.doubleClick(voltageDisplay);

    const input = screen.getByDisplayValue('19.4');
    fireEvent.change(input, { target: { value: '36' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    const updated = usePlannerStore.getState().nodes.find((n) => n.id === 'solar-edit-1');
    expect(updated?.data.vmp).toBe(36);
    expect(updated?.data.voltage).toBeUndefined();
    expect(updated?.data.watts).toBe(325);
  });

  it('updates watts when amps is edited inline and updates displayed Leistung', () => {
    const initialData = { watts: 180, vmp: 18, amps: 10 };
    usePlannerStore.setState({
      nodes: [
        {
          id: 'solar-edit-amps',
          type: 'solar',
          position: { x: 0, y: 0 },
          data: initialData,
        },
      ],
      edges: [],
    });

    const { rerender } = render(<SolarNode id="solar-edit-amps" data={initialData} />);
    fireEvent.doubleClick(screen.getByText('Strom: 10 A'));

    const input = screen.getByDisplayValue('10');
    fireEvent.change(input, { target: { value: '12,5' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    const updated = usePlannerStore.getState().nodes.find((n) => n.id === 'solar-edit-amps');
    expect(updated?.data.amps).toBe(12.5);
    expect(updated?.data.watts).toBe(225);

    rerender(<SolarNode id="solar-edit-amps" data={updated?.data ?? {}} />);
    expect(screen.getByText('Leistung: 225 W')).toBeInTheDocument();
  });

  it('allows inline editing of Leistung (watts) and recalculates amps from watts / vmp', () => {
    const initialData = { watts: 200, vmp: 20, amps: 10 };
    usePlannerStore.setState({
      nodes: [
        {
          id: 'solar-edit-watts',
          type: 'solar',
          position: { x: 0, y: 0 },
          data: initialData,
        },
      ],
      edges: [],
    });

    const { rerender } = render(<SolarNode id="solar-edit-watts" data={initialData} />);
    fireEvent.doubleClick(screen.getByText('Leistung: 200 W'));

    const input = screen.getByDisplayValue('200');
    fireEvent.change(input, { target: { value: '350' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    const updated = usePlannerStore.getState().nodes.find((n) => n.id === 'solar-edit-watts');
    expect(updated?.data.watts).toBe(350);
    expect(updated?.data.vmp).toBe(20);
    expect(updated?.data.amps).toBe(17.5);

    rerender(<SolarNode id="solar-edit-watts" data={updated?.data ?? {}} />);
    expect(screen.getByText('Leistung: 350 W')).toBeInTheDocument();
    expect(screen.getByText('Strom: 17,5 A')).toBeInTheDocument();
  });

  it('rejects out-of-range vmp on a legacy solar node with error toast and preserves legacy voltage', () => {
    const errors: string[] = [];
    const onError = (event: Event) => {
      errors.push((event as CustomEvent<string>).detail);
    };
    window.addEventListener('planner-input-error', onError);

    try {
      usePlannerStore.setState({
        nodes: [
          {
            id: 'solar-legacy-1',
            type: 'solar',
            position: { x: 0, y: 0 },
            data: { watts: 175, voltage: 18, amps: 9.7 },
          },
        ],
        edges: [],
      });

      render(<SolarNode id="solar-legacy-1" data={{ watts: 175, voltage: 18, amps: 9.7 }} />);
      const voltageDisplay = screen.getByText('Spannung: 18 V');
      fireEvent.doubleClick(voltageDisplay);

      const input = screen.getByDisplayValue('18');
      fireEvent.change(input, { target: { value: '2000' } });
      fireEvent.keyDown(input, { key: 'Enter' });

      expect(errors).toEqual(['Der Wert darf höchstens 1.500 betragen.']);
      const unchanged = usePlannerStore.getState().nodes.find((n) => n.id === 'solar-legacy-1');
      expect(unchanged?.data.voltage).toBe(18);
      expect(unchanged?.data.vmp).toBeUndefined();
    } finally {
      window.removeEventListener('planner-input-error', onError);
    }
  });

  it('applies selected styling when selected is true', () => {
    const { container } = render(<SolarNode id="1" data={{}} selected={true} />);
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.getAttribute('data-selected')).toBe('true');
    expect(mainDiv.className).toContain('node-card--selected de-node-card--selected');
  });

  it('does not apply selected styling when selected is false', () => {
    const { container } = render(<SolarNode id="1" data={{}} selected={false} />);
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.getAttribute('data-selected')).toBeNull();
    expect(mainDiv.className).not.toContain('ring-[color:var(--accent-line)]');
  });

  it('renders 4 Handle components with correct props', () => {
    render(<SolarNode id="1" data={{}} isConnectable={true} />);
    const handles = screen.getAllByTestId('react-flow-handle');
    expect(handles).toHaveLength(4);

    // Target plus
    expect(handles[0]).toHaveAttribute('type', 'target');
    expect(handles[0]).toHaveAttribute('id', 'plus');

    // Target minus
    expect(handles[1]).toHaveAttribute('type', 'target');
    expect(handles[1]).toHaveAttribute('id', 'minus');

    // Source plus
    expect(handles[2]).toHaveAttribute('type', 'source');
    expect(handles[2]).toHaveAttribute('id', 'plus');

    // Source minus
    expect(handles[3]).toHaveAttribute('type', 'source');
    expect(handles[3]).toHaveAttribute('id', 'minus');
  });
});
