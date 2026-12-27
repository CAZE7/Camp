import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { withSelector } from '../../test-helpers/reactflowMocks';
import { PlannerSidebar } from './PlannerSidebar';

// Mock usePlannerStore
const mockToggleSidebar = vi.fn();
// AUDIT T1: Zustand als Modul-Konstante, damit der Selektor einen Typ hat
// (Name beginnt mit `mock`, damit Vitest die Referenz in der Factory erlaubt).
const mockSidebarStoreState = {
  viewMode: 'electric' as 'electric' | 'water',
  planView: 'detail' as 'detail' | 'single-line' | 'circuits',
  isSidebarOpen: true,
  toggleSidebar: mockToggleSidebar,
  readOnlyShare: false,
};
vi.mock('../../store/usePlannerStore', () => ({
  usePlannerStore: vi.fn((selector: (state: typeof mockSidebarStoreState) => unknown) =>
    selector(mockSidebarStoreState)
  ),
}));

// Mock Sidebar component
vi.mock('../Sidebar', () => ({
  Sidebar: ({ mode }: { mode: string }) => <div data-testid="sidebar-mock">Sidebar Mode: {mode}</div>,
}));

describe('PlannerSidebar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSidebarStoreState.viewMode = 'electric';
    mockSidebarStoreState.planView = 'detail';
    mockSidebarStoreState.isSidebarOpen = true;
    mockSidebarStoreState.readOnlyShare = false;
  });

  it('renders correctly initially with sidebar open', () => {
    render(<PlannerSidebar />);

    // Check if the mock Sidebar is rendered with the correct mode
    expect(screen.getByTestId('sidebar-mock')).toHaveTextContent('Sidebar Mode: electric');

    // Check if the toggle button is present and has the correct title for "open" state
    const toggleButton = screen.getByTitle('Sidebar einklappen');
    expect(toggleButton).toBeInTheDocument();
    expect(toggleButton).toHaveClass('h-11', 'w-11');
    expect(toggleButton).toHaveAttribute('aria-controls', 'component-palette-panel');
    expect(document.getElementById('component-palette-panel')).toBeInTheDocument();
  });

  it('keeps a collapsed desktop palette out of keyboard navigation while preserving its mobile tab layout', () => {
    mockSidebarStoreState.isSidebarOpen = false;
    render(<PlannerSidebar />);

    const panel = document.getElementById('component-palette-panel');
    expect(panel).toHaveClass('w-full', 'md:invisible', 'md:w-0');
  });

  it('toggles sidebar state when button is clicked', () => {
    render(<PlannerSidebar />);

    const toggleButton = screen.getByRole('button');

    // Initially open (isSidebarOpen=true in mock)
    expect(toggleButton).toHaveAttribute('title', 'Sidebar einklappen');

    // Clicking should call toggleSidebar from store
    fireEvent.click(toggleButton);
    expect(mockToggleSidebar).toHaveBeenCalledTimes(1);
  });

  it('renders nothing when readOnlyShare is active', () => {
    mockSidebarStoreState.readOnlyShare = true;
    const { container } = render(<PlannerSidebar />);

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByTestId('sidebar-mock')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Sidebar einklappen')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Sidebar ausklappen')).not.toBeInTheDocument();
  });

  it('hides the component palette and collapse handle in electric single-line view and reappears in detail view', () => {
    mockSidebarStoreState.planView = 'single-line';
    const { container, rerender } = render(<PlannerSidebar />);

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByTestId('sidebar-mock')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Sidebar einklappen')).not.toBeInTheDocument();

    mockSidebarStoreState.planView = 'detail';
    rerender(<PlannerSidebar />);
    expect(screen.getByTestId('sidebar-mock')).toHaveTextContent('Sidebar Mode: electric');
    expect(screen.getByTitle('Sidebar einklappen')).toBeInTheDocument();
  });

  it('keeps the component palette visible in water mode even when electric planView is single-line', () => {
    mockSidebarStoreState.viewMode = 'water';
    mockSidebarStoreState.planView = 'single-line';
    render(<PlannerSidebar />);

    expect(screen.getByTestId('sidebar-mock')).toHaveTextContent('Sidebar Mode: water');
  });

  it('passes the correct viewMode from store to Sidebar', async () => {
    // Change mock to return 'water' mode
    const { usePlannerStore } = await import('../../store/usePlannerStore');
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        viewMode: 'water',
        isSidebarOpen: true,
        toggleSidebar: vi.fn(),
      }) as typeof usePlannerStore
    );

    render(<PlannerSidebar />);

    expect(screen.getByTestId('sidebar-mock')).toHaveTextContent('Sidebar Mode: water');
  });
});
