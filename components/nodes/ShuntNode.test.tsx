import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import ShuntNode from './ShuntNode';
import { usePlannerStore } from '../../store/usePlannerStore';
import { asDivProps, type MockHandleProps } from '../../test-helpers/reactflowMocks';

vi.mock('../../store/usePlannerStore', () => ({
  usePlannerStore: vi.fn(),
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

describe('ShuntNode Component', () => {
  const mockUpdateNodeData = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    (
      usePlannerStore as unknown as Mock<
        (selector: (state: { updateNodeData: typeof mockUpdateNodeData }) => unknown) => unknown
      >
    ).mockImplementation((selector) => {
      if (typeof selector === 'function') {
        return selector({ updateNodeData: mockUpdateNodeData });
      }
      return { updateNodeData: mockUpdateNodeData };
    });
  });

  it('renders default label when no label is provided', () => {
    render(<ShuntNode id="1" data={{}} />);
    expect(screen.getByText('Batteriemonitor (Shunt)')).toBeInTheDocument();
  });

  it('renders custom label when provided in data', () => {
    render(<ShuntNode id="1" data={{ label: 'Custom Shunt' }} />);
    expect(screen.getByText('Custom Shunt')).toBeInTheDocument();
  });

  it('renders description and unset rating when no rating is provided', () => {
    render(<ShuntNode id="1" data={{}} />);
    expect(screen.getByText('Batteriemonitor')).toBeInTheDocument();
    expect(screen.getByText('Dauerstrom: nicht angegeben')).toBeInTheDocument();
  });

  it('renders rating when provided and allows inline editing with a native label', () => {
    render(<ShuntNode id="shunt-1" data={{ rating: 500 }} />);
    const ratingDiv = screen.getByText('Dauerstrom: 500 A');
    expect(ratingDiv).toBeInTheDocument();

    fireEvent.doubleClick(ratingDiv);
    const input = screen.getByLabelText(/Dauerstrom:.*A/) as HTMLInputElement;
    expect(input.value).toBe('500');
    fireEvent.change(input, { target: { value: '300' } });
    fireEvent.blur(input);

    expect(mockUpdateNodeData).toHaveBeenCalledWith('shunt-1', { rating: 300 });
  });

  it('allows inline label editing with a native sr-only label', () => {
    render(<ShuntNode id="shunt-1" data={{ label: 'SmartShunt' }} />);
    fireEvent.doubleClick(screen.getByText('SmartShunt'));

    const input = screen.getByLabelText('Batteriemonitor (Shunt) Bezeichnung') as HTMLInputElement;
    expect(input.value).toBe('SmartShunt');
    fireEvent.change(input, { target: { value: 'Victron SmartShunt 500A' } });
    fireEvent.blur(input);

    expect(mockUpdateNodeData).toHaveBeenCalledWith('shunt-1', { label: 'Victron SmartShunt 500A' });
  });

  it('applies selected styling when selected is true', () => {
    const { container } = render(<ShuntNode id="1" data={{}} selected={true} />);
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.getAttribute('data-selected')).toBe('true');
    expect(mainDiv.className).toContain('node-card--selected de-node-card--selected');
  });

  it('does not apply selected styling when selected is false', () => {
    const { container } = render(<ShuntNode id="1" data={{}} selected={false} />);
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.getAttribute('data-selected')).toBeNull();
    expect(mainDiv.className).not.toContain('ring-[color:var(--accent-line)]');
  });

  it('renders only minus target and source Handle components with correct props', () => {
    render(<ShuntNode id="1" data={{}} isConnectable={true} />);
    const handles = screen.getAllByTestId('react-flow-handle');
    expect(handles.length).toBe(2);

    const targetHandles = handles.filter((h) => h.getAttribute('type') === 'target');
    const sourceHandles = handles.filter((h) => h.getAttribute('type') === 'source');

    expect(targetHandles.length).toBe(1);
    expect(sourceHandles.length).toBe(1);

    expect(targetHandles.find((h) => h.getAttribute('id') === 'minus')).toBeInTheDocument();
    expect(targetHandles.find((h) => h.getAttribute('id') === 'plus')).toBeUndefined();

    expect(sourceHandles.find((h) => h.getAttribute('id') === 'minus')).toBeInTheDocument();
    expect(sourceHandles.find((h) => h.getAttribute('id') === 'plus')).toBeUndefined();
  });

  it('displays configured shunt current rating or open placeholder', () => {
    const { rerender } = render(<ShuntNode id="1" data={{}} />);
    expect(screen.getByTestId('shunt-rating')).toHaveTextContent('Dauerstrom: nicht angegeben');

    rerender(<ShuntNode id="1" data={{ rating: 500 }} />);
    expect(screen.getByTestId('shunt-rating')).toHaveTextContent('Dauerstrom: 500 A');
  });
});
