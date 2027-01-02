import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import BusbarNode from './BusbarNode';
import { usePlannerStore } from '../../store/usePlannerStore';
import { asDivProps, type MockHandleProps } from '../../test-helpers/reactflowMocks';

// Mock the Zustand store
vi.mock('../../store/usePlannerStore', () => ({
  usePlannerStore: vi.fn(),
}));

const mockUpdateNodeInternals = vi.fn();

// Mock reactflow Handle since it might need a context provider
vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual('@xyflow/react');
  return {
    ...actual,
    useUpdateNodeInternals: () => mockUpdateNodeInternals,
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

describe('BusbarNode Component', () => {
  const mockUpdateNodeData = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    // AUDIT T1: `ReturnType<typeof vi.fn>` ist `any` — der Selektor und seine
    // Rückgabe waren untypt. Die Mock-Signatur steht jetzt ausdrücklich da.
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
    render(<BusbarNode id="1" data={{}} />);
    expect(screen.getByText('Sammelschiene')).toBeInTheDocument();
  });

  it('renders custom label when provided in data', () => {
    render(<BusbarNode id="1" data={{ label: 'Custom Busbar' }} />);
    expect(screen.getByText('Custom Busbar')).toBeInTheDocument();
  });

  it('renders unset rating message when no rating is provided (no silent 250 A fallback)', () => {
    render(<BusbarNode id="1" data={{}} />);
    expect(screen.getByText('Max Strom: nicht angegeben')).toBeInTheDocument();
  });

  it('renders custom rating when provided in data', () => {
    render(<BusbarNode id="1" data={{ rating: 500 }} />);
    expect(screen.getByText('Max Strom: 500 A')).toBeInTheDocument();
  });

  it('applies selected styling when selected is true', () => {
    const { container } = render(<BusbarNode id="1" data={{}} selected={true} />);
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.getAttribute('data-selected')).toBe('true');
    expect(mainDiv.className).toContain('node-card--selected de-node-card--selected');
  });

  it('does not apply selected styling when selected is false', () => {
    const { container } = render(<BusbarNode id="1" data={{}} selected={false} />);
    const mainDiv = container.firstChild as HTMLElement;
    expect(mainDiv.getAttribute('data-selected')).toBeNull();
    expect(mainDiv.className).not.toContain('ring-[color:var(--accent-line)]');
  });

  it('renders all four Handle components and open polarity badge for legacy busbars without role', () => {
    render(<BusbarNode id="1" data={{}} isConnectable={true} />);

    expect(screen.getByTestId('busbar-role-badge')).toHaveTextContent('Polung offen');

    const handles = screen.getAllByTestId('react-flow-handle');
    expect(handles).toHaveLength(4);

    // Target plus
    const targetPlus = handles.find((h) => h.getAttribute('type') === 'target' && h.id === 'plus');
    expect(targetPlus).toBeInTheDocument();

    // Target minus
    const targetMinus = handles.find((h) => h.getAttribute('type') === 'target' && h.id === 'minus');
    expect(targetMinus).toBeInTheDocument();

    // Source plus
    const sourcePlus = handles.find((h) => h.getAttribute('type') === 'source' && h.id === 'plus');
    expect(sourcePlus).toBeInTheDocument();

    // Source minus
    const sourceMinus = handles.find((h) => h.getAttribute('type') === 'source' && h.id === 'minus');
    expect(sourceMinus).toBeInTheDocument();
  });

  it('renders only plus handles and Plus (+) badge when role is positive', () => {
    render(<BusbarNode id="1" data={{ label: 'Plus-Schiene', role: 'positive' }} isConnectable={true} />);

    expect(screen.getByTestId('busbar-role-badge')).toHaveTextContent('Plus (+)');
    const handles = screen.getAllByTestId('react-flow-handle');
    expect(handles).toHaveLength(2);
    expect(handles.find((h) => h.getAttribute('type') === 'target' && h.id === 'plus')).toBeInTheDocument();
    expect(handles.find((h) => h.getAttribute('type') === 'source' && h.id === 'plus')).toBeInTheDocument();
    expect(handles.find((h) => h.id === 'minus')).toBeUndefined();
  });

  it('renders only minus handles and Minus (−) badge when role is negative', () => {
    render(<BusbarNode id="1" data={{ label: 'Minus-Schiene', role: 'negative' }} isConnectable={true} />);

    expect(screen.getByTestId('busbar-role-badge')).toHaveTextContent('Minus (−)');
    const handles = screen.getAllByTestId('react-flow-handle');
    expect(handles).toHaveLength(2);
    expect(handles.find((h) => h.getAttribute('type') === 'target' && h.id === 'minus')).toBeInTheDocument();
    expect(handles.find((h) => h.getAttribute('type') === 'source' && h.id === 'minus')).toBeInTheDocument();
    expect(handles.find((h) => h.id === 'plus')).toBeUndefined();
  });

  it('infers busbar role from legacy label when explicit role is absent', () => {
    render(<BusbarNode id="1" data={{ label: 'Minus-Verteiler' }} isConnectable={true} />);

    expect(screen.getByTestId('busbar-role-badge')).toHaveTextContent('Minus (−)');
    const handles = screen.getAllByTestId('react-flow-handle');
    expect(handles).toHaveLength(2);
    expect(handles.every((h) => h.id === 'minus')).toBe(true);
  });

  it('calls updateNodeInternals only when role changes after initial mount', () => {
    const { rerender } = render(
      <BusbarNode id="busbar-1" data={{ label: 'Plus-Schiene', role: 'positive' }} isConnectable={true} />
    );
    expect(mockUpdateNodeInternals).not.toHaveBeenCalled();

    rerender(
      <BusbarNode id="busbar-1" data={{ label: 'Minus-Schiene', role: 'negative' }} isConnectable={true} />
    );
    expect(mockUpdateNodeInternals).toHaveBeenCalledTimes(1);
    expect(mockUpdateNodeInternals).toHaveBeenCalledWith('busbar-1');
  });

  describe('Interactions', () => {
    it('enters edit mode for label on double click and updates data on blur', () => {
      render(<BusbarNode id="test-1" data={{ label: 'Old Label' }} isConnectable={true} />);

      const labelDiv = screen.getByText('Old Label');
      fireEvent.doubleClick(labelDiv);

      const input = screen.getByDisplayValue('Old Label');
      expect(input).toBeInTheDocument();

      fireEvent.change(input, { target: { value: 'New Label' } });
      fireEvent.blur(input);

      expect(mockUpdateNodeData).toHaveBeenCalledWith('test-1', { label: 'New Label' });
    });

    it('enters edit mode for label on double click and updates data on Enter key', () => {
      render(<BusbarNode id="test-1" data={{ label: 'Old Label' }} isConnectable={true} />);

      const labelDiv = screen.getByText('Old Label');
      fireEvent.doubleClick(labelDiv);

      const input = screen.getByDisplayValue('Old Label');

      fireEvent.change(input, { target: { value: 'New Label 2' } });
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

      expect(mockUpdateNodeData).toHaveBeenCalledWith('test-1', { label: 'New Label 2' });
    });

    it('enters edit mode for rating on double click and updates data on blur as a number', () => {
      render(<BusbarNode id="test-1" data={{ rating: 100 }} isConnectable={true} />);

      const ratingDiv = screen.getByText('Max Strom: 100 A');
      fireEvent.doubleClick(ratingDiv);

      const input = screen.getByDisplayValue('100');
      expect(input).toBeInTheDocument();

      fireEvent.change(input, { target: { value: '300' } });
      fireEvent.blur(input);

      expect(mockUpdateNodeData).toHaveBeenCalledWith('test-1', { rating: 300 });
    });

    it('rejects an invalid rating on blur', () => {
      render(<BusbarNode id="test-1" data={{ rating: 100 }} isConnectable={true} />);

      const ratingDiv = screen.getByText('Max Strom: 100 A');
      fireEvent.doubleClick(ratingDiv);

      const input = screen.getByDisplayValue('100');

      fireEvent.change(input, { target: { value: 'invalid' } });
      fireEvent.blur(input);

      expect(mockUpdateNodeData).not.toHaveBeenCalled();
    });
  });

  describe('dual-pole and integrated fuses', () => {
    it('renders dual-pole badge, fuse summary, rail indicators, and both plus/minus handles', () => {
      render(
        <BusbarNode
          id="lynx-1"
          data={{
            label: 'Victron Lynx Distributor',
            role: 'dual',
            rating: 1000,
            fused: true,
            fuseSlots: 4,
            branchFuseRating: 100,
            fuseType: 'mega',
          }}
          isConnectable={true}
        />
      );

      expect(screen.getByTestId('busbar-role-badge')).toHaveTextContent('Zweipolig (+/-) · Abgesichert');
      expect(screen.getByTestId('busbar-fuse-summary')).toHaveTextContent('Sicherungen: 4× 100 A MEGA');
      expect(screen.getByTestId('busbar-dual-rails')).toBeInTheDocument();

      const handles = screen.getAllByTestId('react-flow-handle');
      expect(handles).toHaveLength(4);
      expect(handles.filter((h) => h.getAttribute('id') === 'plus')).toHaveLength(2);
      expect(handles.filter((h) => h.getAttribute('id') === 'minus')).toHaveLength(2);
    });

    it('renders Zweipolig (+/-) and both plus/minus handles for Blue Sea DualBus Plus 150A', () => {
      render(
        <BusbarNode
          id="dualbus-1"
          data={{
            label: 'Blue Sea DualBus Plus 150A',
            role: 'dual',
            rating: 150,
          }}
          isConnectable={true}
        />
      );

      expect(screen.getByTestId('busbar-role-badge')).toHaveTextContent('Zweipolig (+/-)');
      expect(screen.getByText('Max Strom: 150 A')).toBeInTheDocument();

      const handles = screen.getAllByTestId('react-flow-handle');
      expect(handles).toHaveLength(4);
      expect(handles.filter((h) => h.getAttribute('id') === 'plus')).toHaveLength(2);
      expect(handles.filter((h) => h.getAttribute('id') === 'minus')).toHaveLength(2);
    });

    it('never renders fused attributes, Abgesichert badge, or fuse summary for a negative busbar with legacy fused data', () => {
      const { container } = render(
        <BusbarNode
          id="neg-legacy-fused"
          data={{
            label: 'Minus-Sammelschiene',
            role: 'negative',
            rating: 250,
            fused: true,
            fuseSlots: 4,
            branchFuseRating: 100,
            fuseType: 'mega',
          }}
          isConnectable={true}
        />
      );

      const mainDiv = container.firstChild as HTMLElement;
      expect(mainDiv.getAttribute('data-busbar-role')).toBe('negative');
      expect(mainDiv.getAttribute('data-busbar-fused')).toBeNull();
      expect(screen.getByTestId('busbar-role-badge')).toHaveTextContent('Minus (−)');
      expect(screen.getByTestId('busbar-role-badge')).not.toHaveTextContent('Abgesichert');
      expect(screen.queryByTestId('busbar-fuse-summary')).not.toBeInTheDocument();
    });
  });
});
