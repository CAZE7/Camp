import { act, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CircuitTableView } from './CircuitTableView';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { TEMPLATE_KASTENWAGEN } from '../templates';
import { resetCircuitTableCache } from '../utils/circuitTable';
import type { PlannerFlowNode } from '../../../store/slices/types';

describe('CircuitTableView', () => {
  beforeEach(() => {
    resetCircuitTableCache();
    usePlannerStore.setState({
      nodes: TEMPLATE_KASTENWAGEN.nodes as PlannerFlowNode[],
      edges: TEMPLATE_KASTENWAGEN.edges,
      electricalRevision: 1,
      season: 'summer',
      plannerErrors: [],
      selectedNodes: [],
      selectedEdges: [],
      planView: 'circuits',
      viewMode: 'electric',
    });
  });

  it('renders circuit rows and totals footer and updates after Inspector edits', () => {
    render(<CircuitTableView />);
    expect(screen.getByTestId('circuit-table-view')).toBeInTheDocument();
    expect(screen.getByTestId('circuit-row-cons-fridge')).toBeInTheDocument();
    expect(screen.getByTestId('circuit-table-totals')).toHaveTextContent('Summe (4 Kreise)');
    expect(screen.getByTestId('circuit-row-cons-fridge')).toHaveTextContent('37,5 Ah/Tag');

    // Simulate Inspector edit doubling fridge watts and bumping electricalRevision
    act(() => {
      usePlannerStore.getState().updateNodeData('cons-fridge', { watts: 120 });
    });
    expect(screen.getByTestId('circuit-row-cons-fridge')).toHaveTextContent('75 Ah/Tag');
  });

  it('selects circuit nodes and edges when clicking a row and jumps back to canvas on button click', () => {
    const focusSpy = vi.spyOn(usePlannerStore.getState(), 'focusElement');
    render(<CircuitTableView returnCanvasView="single-line" />);

    fireEvent.click(screen.getByTestId('circuit-row-cons-fridge'));
    const stateAfterRowClick = usePlannerStore.getState();
    expect(stateAfterRowClick.selectedNodes[0]?.id).toBe('cons-fridge');
    expect(stateAfterRowClick.selectedNodes.length).toBeGreaterThanOrEqual(2);
    expect(stateAfterRowClick.selectedEdges.some((e) => e.id === 'e-fuse-fridge')).toBe(true);
    expect(screen.getByTestId('circuit-row-cons-fridge')).toHaveAttribute('data-selected', 'true');

    fireEvent.click(screen.getByTestId('circuit-jump-cons-fridge'));
    expect(usePlannerStore.getState().planView).toBe('single-line');
    expect(focusSpy).toHaveBeenCalledWith('cons-fridge', 'node');
    focusSpy.mockRestore();
  });

  it('exports CSV when clicking the export button', () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-csv');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    try {
      render(<CircuitTableView />);
      fireEvent.click(screen.getByTestId('circuit-table-export-csv'));
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-csv');
    } finally {
      createObjectURL.mockRestore();
      revokeObjectURL.mockRestore();
      clickSpy.mockRestore();
    }
  });

  it('renders stacked circuit cards with sort controls and totals on mobile viewports (< 768px)', () => {
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(max-width: 767px)',
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList
    );

    const focusSpy = vi.spyOn(usePlannerStore.getState(), 'focusElement');
    try {
      render(<CircuitTableView returnCanvasView="detail" />);

      // Semantic table is replaced by stacked cards on mobile
      expect(screen.queryByRole('table')).not.toBeInTheDocument();

      const fridgeCard = screen.getByTestId('circuit-row-cons-fridge');
      expect(fridgeCard.tagName).toBe('ARTICLE');
      expect(fridgeCard).toHaveTextContent('Kompressorkühlschrank');
      expect(fridgeCard).toHaveTextContent('Sicherung');
      expect(fridgeCard).toHaveTextContent('Querschnitt');
      expect(fridgeCard).toHaveTextContent('Länge / Adern');
      expect(fridgeCard).toHaveTextContent('Tagesbedarf');
      expect(fridgeCard).toHaveTextContent('37,5 Ah/Tag');
      expect(fridgeCard).toHaveTextContent('OK');

      // Totals summary preserves data-testid and values
      const totals = screen.getByTestId('circuit-table-totals');
      expect(totals).toHaveTextContent('Summe (4 Kreise)');
      expect(totals).toHaveTextContent('4 OK');

      // Compact sort control reorders cards across sortable fields
      const sortSelect = screen.getByTestId('circuit-mobile-sort-key');
      const sortDirBtn = screen.getByTestId('circuit-mobile-sort-dir');
      fireEvent.change(sortSelect, { target: { value: 'dailyAh' } });
      fireEvent.click(sortDirBtn); // desc -> highest dailyAh first (fridge 37,5 Ah/Tag)
      const cardsDesc = screen.getAllByTestId(/^circuit-row-/);
      expect(cardsDesc[0]).toHaveAttribute('data-testid', 'circuit-row-cons-fridge');

      // Tapping a card selects the circuit; tapping Im Plan jumps back to canvas
      fireEvent.click(fridgeCard);
      expect(usePlannerStore.getState().selectedNodes[0]?.id).toBe('cons-fridge');
      expect(fridgeCard).toHaveAttribute('data-selected', 'true');

      fireEvent.click(screen.getByTestId('circuit-jump-cons-fridge'));
      expect(usePlannerStore.getState().planView).toBe('detail');
      expect(focusSpy).toHaveBeenCalledWith('cons-fridge', 'node');
    } finally {
      focusSpy.mockRestore();
      matchMediaSpy.mockRestore();
    }
  });

  it('zeigt 24 V DC statt 12 V DC für einen 25,6-V-LiFePO4-Plan an', () => {
    const nodes24 = TEMPLATE_KASTENWAGEN.nodes.map((node) =>
      node.type === 'battery' ? { ...node, data: { ...node.data, nominalVoltage: 25.6 } } : node
    );
    act(() => {
      usePlannerStore.setState({
        nodes: nodes24 as PlannerFlowNode[],
        electricalRevision: 2,
      });
    });

    render(<CircuitTableView />);
    const fridgeRow = screen.getByTestId('circuit-row-cons-fridge');
    expect(fridgeRow).toHaveTextContent('24 V DC');
    expect(fridgeRow).not.toHaveTextContent('12 V DC');
  });

  it('renders PlanViewSwitch on mobile when focusMode is active and PhoneCanvasTools is hidden', () => {
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(max-width: 767px)',
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList
    );

    try {
      act(() => {
        usePlannerStore.setState({ focusMode: true, planView: 'circuits' });
      });
      render(<CircuitTableView />);
      expect(screen.getByTestId('plan-view-switch')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('plan-view-detail'));
      expect(usePlannerStore.getState().planView).toBe('detail');
    } finally {
      act(() => {
        usePlannerStore.setState({ focusMode: false, planView: 'circuits' });
      });
      matchMediaSpy.mockRestore();
    }
  });

  it('uses native aria-pressed selection buttons and does not block Enter/Space on Im Plan (desktop)', () => {
    const focusSpy = vi.spyOn(usePlannerStore.getState(), 'focusElement');
    const setSelectedNodesSpy = vi.spyOn(usePlannerStore.getState(), 'setSelectedNodes');
    try {
      render(<CircuitTableView returnCanvasView="detail" />);

      const fridgeRow = screen.getByTestId('circuit-row-cons-fridge');
      expect(fridgeRow).not.toHaveAttribute('tabindex');
      expect(fridgeRow).toHaveAttribute('data-selected', 'false');

      const selectButton = within(fridgeRow).getByRole('button', { name: 'Kompressorkühlschrank' });
      expect(selectButton).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(selectButton);
      expect(selectButton).toHaveAttribute('aria-pressed', 'true');
      expect(fridgeRow).toHaveAttribute('data-selected', 'true');
      expect(setSelectedNodesSpy).toHaveBeenCalledTimes(1);

      const jumpButton = screen.getByTestId('circuit-jump-cons-fridge');
      const enterEvent = createEvent.keyDown(jumpButton, { key: 'Enter' });
      fireEvent(jumpButton, enterEvent);
      expect(enterEvent.defaultPrevented).toBe(false);

      const spaceEvent = createEvent.keyDown(jumpButton, { key: ' ' });
      fireEvent(jumpButton, spaceEvent);
      expect(spaceEvent.defaultPrevented).toBe(false);

      // Native browser click synthesis on non-prevented Enter/Space exits to canvas
      fireEvent.click(jumpButton);
      expect(usePlannerStore.getState().planView).toBe('detail');
      expect(focusSpy).toHaveBeenCalledWith('cons-fridge', 'node');
    } finally {
      focusSpy.mockRestore();
      setSelectedNodesSpy.mockRestore();
    }
  });

  it('uses native aria-pressed selection buttons and does not block Enter/Space on Im Plan (mobile)', () => {
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(max-width: 767px)',
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList
    );
    const focusSpy = vi.spyOn(usePlannerStore.getState(), 'focusElement');
    const setSelectedNodesSpy = vi.spyOn(usePlannerStore.getState(), 'setSelectedNodes');

    try {
      render(<CircuitTableView returnCanvasView="single-line" />);

      const fridgeCard = screen.getByTestId('circuit-row-cons-fridge');
      expect(fridgeCard.tagName).toBe('ARTICLE');
      expect(fridgeCard).not.toHaveAttribute('tabindex');
      expect(fridgeCard).toHaveAttribute('data-selected', 'false');

      const heading = within(fridgeCard).getByRole('heading', { level: 3 });
      const selectButton = within(heading).getByRole('button', { name: 'Kompressorkühlschrank' });
      expect(selectButton).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(selectButton);
      expect(selectButton).toHaveAttribute('aria-pressed', 'true');
      expect(fridgeCard).toHaveAttribute('data-selected', 'true');
      expect(setSelectedNodesSpy).toHaveBeenCalledTimes(1);

      const jumpButton = screen.getByTestId('circuit-jump-cons-fridge');
      const enterEvent = createEvent.keyDown(jumpButton, { key: 'Enter' });
      fireEvent(jumpButton, enterEvent);
      expect(enterEvent.defaultPrevented).toBe(false);

      const spaceEvent = createEvent.keyDown(jumpButton, { key: ' ' });
      fireEvent(jumpButton, spaceEvent);
      expect(spaceEvent.defaultPrevented).toBe(false);

      fireEvent.click(jumpButton);
      expect(usePlannerStore.getState().planView).toBe('single-line');
      expect(focusSpy).toHaveBeenCalledWith('cons-fridge', 'node');
    } finally {
      focusSpy.mockRestore();
      setSelectedNodesSpy.mockRestore();
      matchMediaSpy.mockRestore();
    }
  });

  it('renders full error and warning status messages inline without title or truncate on desktop and mobile', () => {
    const longErrorMessage =
      'Querschnitt 1,5 mm² ist für 35 A Sicherung und 6,0 m Leitungslänge unzulässig unterdimensioniert';
    const longWarningMessage =
      'Spannungsfall 4,8 % überschreitet den empfohlenen Richtwert von 3,0 % für diesen DC-Verbraucher';

    act(() => {
      usePlannerStore.setState({
        electricalRevision: 3,
        plannerErrors: [
          {
            code: 'CABLE_OVERLOAD',
            severity: 'critical',
            category: 'cable',
            message: longErrorMessage,
            nodeIds: ['cons-fridge'],
            edgeIds: [],
          },
          {
            code: 'VOLTAGE_DROP_EXCEEDED',
            severity: 'warning',
            category: 'voltage-drop',
            message: longWarningMessage,
            nodeIds: ['cons-light'],
            edgeIds: [],
          },
        ],
      });
    });

    const { unmount } = render(<CircuitTableView />);

    const desktopErrorText = screen.getByText(longErrorMessage);
    expect(desktopErrorText).toBeInTheDocument();
    expect(desktopErrorText).not.toHaveClass('truncate');
    expect(desktopErrorText.closest('[title]')).toBeNull();

    const desktopWarningText = screen.getByText(longWarningMessage);
    expect(desktopWarningText).toBeInTheDocument();
    expect(desktopWarningText).not.toHaveClass('truncate');
    expect(desktopWarningText.closest('[title]')).toBeNull();

    unmount();

    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(max-width: 767px)',
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList
    );

    try {
      render(<CircuitTableView />);

      const mobileErrorText = screen.getByText(longErrorMessage);
      expect(mobileErrorText).toBeInTheDocument();
      expect(mobileErrorText).not.toHaveClass('truncate');
      expect(mobileErrorText.closest('[title]')).toBeNull();

      const mobileWarningText = screen.getByText(longWarningMessage);
      expect(mobileWarningText).toBeInTheDocument();
      expect(mobileWarningText).not.toHaveClass('truncate');
      expect(mobileWarningText.closest('[title]')).toBeNull();
    } finally {
      matchMediaSpy.mockRestore();
    }
  });
});
