import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import ShorePowerNode from './ShorePowerNode';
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

describe('ShorePowerNode Component', () => {
  it('renders default label when no label is provided', () => {
    render(<ShorePowerNode id="1" data={{}} />);
    expect(screen.getByText('Landstromanschluss')).toBeInTheDocument();
  });

  it('renders custom label when provided in data', () => {
    render(<ShorePowerNode id="1" data={{ label: 'Custom Shore Power' }} />);
    expect(screen.getByText('Custom Shore Power')).toBeInTheDocument();
  });

  it('renders RCD status correctly when hasRcd is true', () => {
    render(<ShorePowerNode id="1" data={{ hasRcd: true }} />);
    expect(screen.getByText('RCD (30mA): Ja')).toBeInTheDocument();
  });

  it('renders RCD status correctly when hasRcd is false', () => {
    render(<ShorePowerNode id="1" data={{ hasRcd: false }} />);
    expect(screen.getByText('RCD (30mA): Nein')).toBeInTheDocument();
  });

  it('applies selected styling when selected is true', () => {
    const { container } = render(<ShorePowerNode id="1" data={{}} selected={true} />);
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.getAttribute('data-selected')).toBe('true');
    expect(mainDiv.className).toContain('node-card--selected de-node-card--selected');
  });

  it('does not apply selected styling when selected is false', () => {
    const { container } = render(<ShorePowerNode id="1" data={{}} selected={false} />);
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.getAttribute('data-selected')).toBeNull();
    expect(mainDiv.className).not.toContain('ring-[color:var(--accent-line)]');
  });

  it('renders a Handle component with correct props', () => {
    render(<ShorePowerNode id="1" data={{}} isConnectable={true} />);
    const handle = screen.getByTestId('react-flow-handle');
    expect(handle).toBeInTheDocument();
    expect(handle).toHaveAttribute('type', 'source');
    expect(handle).toHaveAttribute('id', 'plus');
    expect(handle).toHaveAttribute('data-handle-domain', 'AC_230V');
    expect(handle).toHaveAttribute('data-handle-label', '230V');
  });

  it('displays rating, systemForm, and high-visibility warning styling when hasRcd is false', () => {
    render(<ShorePowerNode id="1" data={{ hasRcd: false, rating: 16, systemForm: 'TN-S' }} />);
    expect(screen.getByText('Absicherung: 16 A')).toBeInTheDocument();
    expect(screen.getByText('Netzform: TN-S')).toBeInTheDocument();
    const rcdBadge = screen.getByTestId('shore-rcd-badge');
    expect(rcdBadge).toHaveAttribute('data-rcd-status', 'missing');
    expect(rcdBadge.className).toContain('text-warn-critical');
    expect(rcdBadge.className).toContain('bg-warn-critical-bg');
  });

  it('renders RCD type label when hasRcd is true and rcdType is configured', () => {
    const { rerender } = render(<ShorePowerNode id="1" data={{ hasRcd: true, rcdType: 'A' }} />);
    const badge = screen.getByTestId('shore-rcd-badge');
    expect(badge).toHaveTextContent('RCD (30mA): Typ A');
    expect(badge).toHaveAttribute('data-rcd-status', 'ok');

    rerender(<ShorePowerNode id="1" data={{ hasRcd: true, rcdType: 'B' }} />);
    expect(screen.getByTestId('shore-rcd-badge')).toHaveTextContent('RCD (30mA): Typ B');

    rerender(<ShorePowerNode id="1" data={{ hasRcd: false, rcdType: 'B' }} />);
    expect(screen.getByTestId('shore-rcd-badge')).toHaveTextContent('RCD (30mA): Nein');
  });
});
