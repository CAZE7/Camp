import { render, screen, fireEvent } from '@testing-library/react';
import { withSelector } from '../../test-helpers/reactflowMocks';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PlannerInspector } from './PlannerInspector';

// Mock usePlannerStore
const mockToggleInspector = vi.fn();
const mockPlannerStoreState = {
  nodes: [
    { id: 'node-1', data: { label: 'Node 1' } },
    { id: 'node-2', data: { label: 'Node 2' } },
  ],
  waterNodes: [],
  edges: [{ id: 'edge-1', source: 'node-1', target: 'node-2' }],
  viewMode: 'electric' as const,
  season: 'summer',
  selectedNodes: [{ id: 'node-1' }],
  selectedEdges: [],
  handleChangeLength: vi.fn(),
  deleteSelected: vi.fn(),
  updateNodeData: vi.fn(),
  isInspectorOpen: true,
  toggleInspector: mockToggleInspector,
  autoWireSystem: vi.fn(),
};

vi.mock('../../store/usePlannerStore', () => ({
  // AUDIT T1: Selektor-Typ aus dem Mock-Zustand statt implizit `any`.
  usePlannerStore: vi.fn((selector: (state: typeof mockPlannerStoreState) => unknown) =>
    selector(mockPlannerStoreState)
  ),
}));

// Mock useAppStore
const mockAppStoreState = {
  calculatedSolarWatts: 500,
};

vi.mock('../../lib/store', () => ({
  useAppStore: vi.fn((selector: (state: typeof mockAppStoreState) => unknown) => selector(mockAppStoreState)),
}));

// Mock useDashboardMetrics
vi.mock('./hooks/useDashboardMetrics', () => ({
  useDashboardMetrics: vi.fn(() => ({
    chargingTimeStr: '5h 30m',
  })),
}));

type InspectorMockProps = {
  selectedNode?: { id: string } | null;
  selectedEdge?: { id: string } | null;
  selectedNodesCount?: number;
  selectedEdgesCount?: number;
  chargingTimeStr?: string;
  calculatedSolarWatts?: number;
  nodes?: unknown[];
  edges?: unknown[];
  viewMode?: 'electric' | 'water';
  hideHeader?: boolean;
  onRecalculateCableLengths?: () => void;
};

// Mock Inspector component
vi.mock('../Inspector', () => ({
  default: (props: InspectorMockProps) => (
    <div data-testid="inspector-mock">
      <span data-testid="prop-selectedNodeId">{props.selectedNode?.id || 'none'}</span>
      <span data-testid="prop-selectedEdgeId">{props.selectedEdge?.id || 'none'}</span>
      <span data-testid="prop-selectedNodesCount">{props.selectedNodesCount ?? 0}</span>
      <span data-testid="prop-selectedEdgesCount">{props.selectedEdgesCount ?? 0}</span>
      <span data-testid="prop-chargingTimeStr">{props.chargingTimeStr}</span>
      <span data-testid="prop-calculatedSolarWatts">{props.calculatedSolarWatts}</span>
      <span data-testid="prop-nodesLength">{props.nodes?.length || 0}</span>
      <span data-testid="prop-edgesLength">{props.edges?.length || 0}</span>
      <span data-testid="prop-viewMode">{props.viewMode}</span>
      <span data-testid="prop-hideHeader">{String(Boolean(props.hideHeader))}</span>
      <span data-testid="prop-hasRecalculateCableLengths">
        {String(typeof props.onRecalculateCableLengths === 'function')}
      </span>
    </div>
  ),
}));

describe('PlannerInspector', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders correctly initially with sidebar open', () => {
    render(<PlannerInspector />);

    // Check if toggle button is rendered and has the correct title for "open" state
    const toggleButton = screen.getByTitle('Inspector einklappen');
    expect(toggleButton).toBeInTheDocument();
    expect(toggleButton).toHaveClass('h-11', 'w-11', 'top-1/2', '-translate-y-1/2');
    expect(toggleButton).toHaveAttribute('aria-controls', 'inspector-panel');

    // Inspector mock should be in the document
    expect(screen.getByTestId('inspector-mock')).toBeInTheDocument();
  });

  it('toggles sidebar state when button is clicked', () => {
    render(<PlannerInspector />);

    const toggleButton = screen.getByRole('button');

    // Initially open (isInspectorOpen=true in mock)
    expect(toggleButton).toHaveAttribute('title', 'Inspector einklappen');

    // Click should call store toggleInspector
    fireEvent.click(toggleButton);
    expect(mockToggleInspector).toHaveBeenCalledTimes(1);
  });

  it('passes the correct props to the Inspector component', () => {
    render(<PlannerInspector />);

    // We defined mockPlannerStoreState with selectedNodes: [{ id: 'node-1' }]
    // and no selectedEdges.
    expect(screen.getByTestId('prop-selectedNodeId')).toHaveTextContent('node-1');
    expect(screen.getByTestId('prop-selectedEdgeId')).toHaveTextContent('none');
    expect(screen.getByTestId('prop-selectedNodesCount')).toHaveTextContent('1');
    expect(screen.getByTestId('prop-selectedEdgesCount')).toHaveTextContent('0');

    // We defined mockAppStoreState with calculatedSolarWatts: 500
    expect(screen.getByTestId('prop-calculatedSolarWatts')).toHaveTextContent('500');

    // We defined mock useDashboardMetrics with chargingTimeStr: '5h 30m'
    expect(screen.getByTestId('prop-chargingTimeStr')).toHaveTextContent('5h 30m');

    // We defined mockPlannerStoreState with 2 nodes and 1 edge
    expect(screen.getByTestId('prop-nodesLength')).toHaveTextContent('2');
    expect(screen.getByTestId('prop-edgesLength')).toHaveTextContent('1');
    expect(screen.getByTestId('prop-viewMode')).toHaveTextContent('electric');
  });

  it('updates selectedEdge prop when store changes', async () => {
    // Update the store state for this specific test
    const { usePlannerStore } = await import('../../store/usePlannerStore');
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        ...mockPlannerStoreState,
        selectedNodes: [],
        selectedEdges: [{ id: 'edge-1' }],
      }) as typeof usePlannerStore
    );

    render(<PlannerInspector />);

    // Now selectedNode should be none, and selectedEdge should be edge-1
    expect(screen.getByTestId('prop-selectedNodeId')).toHaveTextContent('none');
    expect(screen.getByTestId('prop-selectedEdgeId')).toHaveTextContent('edge-1');
    expect(screen.getByTestId('prop-selectedNodesCount')).toHaveTextContent('0');
    expect(screen.getByTestId('prop-selectedEdgesCount')).toHaveTextContent('1');
  });

  it('passes multi-selection counts to Inspector when multiple nodes and edges are selected', async () => {
    const { usePlannerStore } = await import('../../store/usePlannerStore');
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        ...mockPlannerStoreState,
        selectedNodes: [{ id: 'node-1' }, { id: 'node-2' }],
        selectedEdges: [{ id: 'edge-1' }],
      }) as typeof usePlannerStore
    );

    render(<PlannerInspector />);

    expect(screen.getByTestId('prop-selectedNodeId')).toHaveTextContent('node-1');
    expect(screen.getByTestId('prop-selectedEdgeId')).toHaveTextContent('edge-1');
    expect(screen.getByTestId('prop-selectedNodesCount')).toHaveTextContent('2');
    expect(screen.getByTestId('prop-selectedEdgesCount')).toHaveTextContent('1');
  });

  it('forwards hideHeader prop to Inspector (defaults to false)', () => {
    const { rerender } = render(<PlannerInspector />);
    expect(screen.getByTestId('prop-hideHeader')).toHaveTextContent('false');

    rerender(<PlannerInspector hideHeader />);
    expect(screen.getByTestId('prop-hideHeader')).toHaveTextContent('true');
  });

  it('ignores stale electric selection when viewMode is water and resolves water selection only', async () => {
    const { usePlannerStore } = await import('../../store/usePlannerStore');
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        ...mockPlannerStoreState,
        viewMode: 'water' as const,
        waterNodes: [{ id: 'water-tank-1', data: { label: 'Frischwasser' } }],
        waterEdges: [{ id: 'water-edge-1', source: 'water-tank-1', target: 'pump-1' }],
        selectedNodes: [{ id: 'node-1' }],
        selectedEdges: [{ id: 'edge-1' }],
      }) as typeof usePlannerStore
    );

    const { rerender } = render(<PlannerInspector />);
    expect(screen.getByTestId('prop-selectedNodeId')).toHaveTextContent('none');
    expect(screen.getByTestId('prop-selectedEdgeId')).toHaveTextContent('none');
    expect(screen.getByTestId('prop-selectedNodesCount')).toHaveTextContent('0');
    expect(screen.getByTestId('prop-selectedEdgesCount')).toHaveTextContent('0');

    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        ...mockPlannerStoreState,
        viewMode: 'water' as const,
        waterNodes: [{ id: 'water-tank-1', data: { label: 'Frischwasser' } }],
        waterEdges: [{ id: 'water-edge-1', source: 'water-tank-1', target: 'pump-1' }],
        selectedNodes: [{ id: 'water-tank-1' }],
        selectedEdges: [{ id: 'water-edge-1' }],
      }) as typeof usePlannerStore
    );

    rerender(<PlannerInspector />);
    expect(screen.getByTestId('prop-selectedNodeId')).toHaveTextContent('water-tank-1');
    expect(screen.getByTestId('prop-selectedEdgeId')).toHaveTextContent('water-edge-1');
    expect(screen.getByTestId('prop-selectedNodesCount')).toHaveTextContent('1');
    expect(screen.getByTestId('prop-selectedEdgesCount')).toHaveTextContent('1');
  });

  it('passes onRecalculateCableLengths only when canAutoWirePlan is true and omits it in single-line, circuits, water, and read-only views', async () => {
    const { usePlannerStore } = await import('../../store/usePlannerStore');

    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        ...mockPlannerStoreState,
        viewMode: 'electric' as const,
        planView: 'detail' as const,
        readOnlyShare: false,
      }) as typeof usePlannerStore
    );
    const { rerender } = render(<PlannerInspector />);
    expect(screen.getByTestId('prop-hasRecalculateCableLengths')).toHaveTextContent('true');

    const blockedStates = [
      { viewMode: 'electric' as const, planView: 'single-line' as const, readOnlyShare: false },
      { viewMode: 'electric' as const, planView: 'circuits' as const, readOnlyShare: false },
      { viewMode: 'water' as const, planView: 'detail' as const, readOnlyShare: false },
      { viewMode: 'electric' as const, planView: 'detail' as const, readOnlyShare: true },
      { viewMode: 'electric' as const, planView: 'detail' as const, readOnlyShare: false, nodes: [] },
    ];

    for (const patch of blockedStates) {
      vi.mocked(usePlannerStore).mockImplementation(
        withSelector({
          ...mockPlannerStoreState,
          ...patch,
        }) as typeof usePlannerStore
      );
      rerender(<PlannerInspector />);
      expect(screen.getByTestId('prop-hasRecalculateCableLengths')).toHaveTextContent('false');
    }
  });
});
