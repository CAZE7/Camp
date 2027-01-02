import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Node } from '@xyflow/react';
import type { RoofNodeData } from '@/components/nodes/types';
import DachPlanerPage from './page';
import DachPlanerInner from './DachPlanerInner';
import { DachPanel } from './components/DachPanel';
import { useAppStore } from '@/lib/store';
import {
  DACH_ONBOARDING_DISMISSED_KEY,
  DACH_PLANER_STORAGE_KEY,
  PLANNER_STORAGE_KEY,
} from '@/lib/storageKeys';

const { screenToFlowPositionMock, zoomInMock, zoomOutMock, fitViewMock, rfStoreSetStateMock, rfMockState } =
  vi.hoisted(() => ({
    screenToFlowPositionMock: vi.fn(({ x, y }: { x: number; y: number }) => ({
      x: x - 60,
      y: y + 100,
    })),
    zoomInMock: vi.fn(),
    zoomOutMock: vi.fn(),
    fitViewMock: vi.fn(),
    rfStoreSetStateMock: vi.fn(),
    rfMockState: {
      latestNodes: [] as Node<RoofNodeData>[],
      latestOnNodesDelete: undefined as ((nodes: Node<RoofNodeData>[]) => void) | undefined,
      shouldThrow: false,
      storeState: {
        nodesDraggable: true,
        nodesConnectable: true,
        elementsSelectable: true,
        transform: [0, 0, 1] as [number, number, number],
        minZoom: 0.2,
        maxZoom: 2,
      },
    },
  }));

// Mock Zustand store
vi.mock('@/lib/store', () => {
  const storeState = {
    calculatedSolarWatts: 0,
    setCalculatedSolarWatts: vi.fn((watts: number) => {
      storeState.calculatedSolarWatts = watts;
    }),
  };

  return {
    useAppStore: vi.fn(() => storeState),
  };
});

// Mock Next/Link
vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    onClick,
    ...rest
  }: {
    children: React.ReactNode;
    href?: string;
    onClick?: React.MouseEventHandler<HTMLAnchorElement>;
  } & Record<string, unknown>) => (
    <a
      href={href ?? '#'}
      onClick={(e) => {
        e.preventDefault();
        onClick?.(e);
      }}
      {...rest}
    >
      {children}
    </a>
  ),
}));

// Mock next/dynamic to resolve DachPlanerInner synchronously in JSDOM tests
vi.mock('next/dynamic', () => ({
  default: (loader: () => Promise<unknown>) => {
    if (loader.toString().includes('DachPlanerInner')) {
      return function DynamicDachPlanerInnerStub() {
        return <DachPlanerInner />;
      };
    }
    return () => null;
  },
}));

// Mock React Flow
vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual('@xyflow/react');
  const React = await import('react');
  return {
    ...actual,
    useReactFlow: () => ({
      screenToFlowPosition: screenToFlowPositionMock,
      zoomIn: zoomInMock,
      zoomOut: zoomOutMock,
      fitView: fitViewMock,
    }),
    useStore: <T,>(selector: (state: typeof rfMockState.storeState) => T) => selector(rfMockState.storeState),
    useStoreApi: () => ({
      setState: rfStoreSetStateMock,
    }),
    ReactFlow: ({
      children,
      nodes,
      onNodesChange,
      onNodesDelete,
      onDrop,
      onDragOver,
    }: {
      children: React.ReactNode;
      nodes?: Node<RoofNodeData>[];
      onNodesChange?: (changes: Array<{ type: string; id: string; selected?: boolean }>) => void;
      onNodesDelete?: (nodes: Node<RoofNodeData>[]) => void;
      onDrop?: React.DragEventHandler;
      onDragOver?: React.DragEventHandler;
    }) => {
      if (rfMockState.shouldThrow) {
        throw new Error('Simulated ReactFlow crash');
      }
      rfMockState.latestNodes = nodes ?? [];
      rfMockState.latestOnNodesDelete = onNodesDelete;
      return (
        <div
          data-testid="react-flow-wrapper"
          className="react-flow-mock"
          onDrop={(e) => {
            if (onDrop) onDrop(e);
          }}
          onDragOver={(e) => {
            if (onDragOver) onDragOver(e);
          }}
        >
          {(nodes ?? [])
            .filter((n) => n.type === 'roofSolar' || n.type === 'roofWindow')
            .map((n) => (
              <div
                key={n.id}
                data-id={n.id}
                data-testid={`mock-node-${n.id}`}
                tabIndex={0}
                className="react-flow__node"
                onClick={(event) => {
                  const additive = event.shiftKey || event.ctrlKey || event.metaKey;
                  onNodesChange?.(
                    (nodes ?? [])
                      .filter((item) => item.type === 'roofSolar' || item.type === 'roofWindow')
                      .map((item) => ({
                        type: 'select',
                        id: item.id,
                        selected: additive
                          ? item.id === n.id
                            ? true
                            : Boolean(item.selected)
                          : item.id === n.id,
                      }))
                  );
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Backspace' && event.key !== 'Delete') return;
                  const selected = (nodes ?? []).filter((item) => item.selected);
                  if (selected.length === 0) return;
                  onNodesChange?.(selected.map((item) => ({ type: 'remove', id: item.id })));
                  onNodesDelete?.(selected);
                }}
              />
            ))}
          {children}
        </div>
      );
    },
    Background: () => <div data-testid="rf-background" />,
    Controls: ({
      children,
      'aria-label': ariaLabel,
    }: {
      children?: React.ReactNode;
      'aria-label'?: string;
    }) => (
      <div data-testid="rf-controls" aria-label={ariaLabel}>
        {children}
      </div>
    ),
    ControlButton: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
      <button {...props}>{children}</button>
    ),
    Panel: ({ children }: { children: React.ReactNode }) => <div data-testid="rf-panel">{children}</div>,
    useNodesState: (initialNodes: unknown[] | (() => unknown[])) => {
      const [nodes, setNodes] = React.useState(
        typeof initialNodes === 'function' ? initialNodes() : initialNodes
      );

      const onNodesChange = () => {};

      return [nodes, setNodes, onNodesChange];
    },
    applyNodeChanges: (
      changes: Array<{ type: string; id?: string; selected?: boolean }>,
      nodes: Array<{ id: string; selected?: boolean }>
    ) => {
      const removedIds = new Set(
        changes.filter((c) => c.type === 'remove' && typeof c.id === 'string').map((c) => c.id as string)
      );
      return nodes
        .filter((node) => !removedIds.has(node.id))
        .map((node) => {
          const selectChange = changes.find((c) => c.type === 'select' && c.id === node.id);
          return selectChange ? { ...node, selected: selectChange.selected } : node;
        });
    },
    ReactFlowProvider: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="rf-provider">{children}</div>
    ),
  };
});

// Mock ResizeObserver
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

describe('DachPlanerPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    rfMockState.latestNodes = [];
    rfMockState.latestOnNodesDelete = undefined;
    rfMockState.shouldThrow = false;
    rfMockState.storeState.nodesDraggable = true;
    rfMockState.storeState.nodesConnectable = true;
    rfMockState.storeState.elementsSelectable = true;
    rfMockState.storeState.transform = [0, 0, 1];
    screenToFlowPositionMock.mockImplementation(({ x, y }: { x: number; y: number }) => ({
      x: x - 60,
      y: y + 100,
    }));
  });

  it('renders without crashing', async () => {
    render(<DachPlanerPage />);

    // Check header — H1 im HAUPTBEREICH prüfen, da Fußzeile und Merkkarte
    // denselben Namen („Dach-Planer") tragen.
    expect(
      await within(screen.getByRole('main')).findByRole('heading', { level: 1, name: /Dach-Planer/ })
    ).toBeInTheDocument();

    // Check standard layout
    expect(screen.getByText('Fahrzeug Modell')).toBeInTheDocument();
    expect(screen.getByText('Komponenten')).toBeInTheDocument();
    expect(screen.getAllByText('Solarpanel')[0]).toBeInTheDocument();
    expect(screen.getAllByText('Dachfenster')[0]).toBeInTheDocument();
  });

  it('syncs total roof solar watts on load', () => {
    render(<DachPlanerPage />);

    // There are multiple "200 W" (in sidebar and system check), so use getAllByText
    expect(screen.getAllByText(/200 W/i).length).toBeGreaterThan(0);

    // The initial nodes contain one solar panel with 200W
    const store = useAppStore();
    expect(store.setCalculatedSolarWatts).toHaveBeenCalledWith(200);
  });

  it('handles drag start from sidebar components', async () => {
    render(<DachPlanerPage />);

    // Wait for the UI to be fully rendered
    const solarPanelTexts = await screen.findAllByText('Solarpanel');
    const solarCard = solarPanelTexts[0]!.closest('.cursor-grab');
    expect(solarCard).toBeInTheDocument();

    const setDataMock = vi.fn();
    fireEvent.dragStart(solarCard!, {
      dataTransfer: {
        setData: setDataMock,
        effectAllowed: '',
      },
    });

    expect(setDataMock).toHaveBeenCalledWith('application/reactflow', 'roofSolar');
  });

  it('handles drop into the canvas using screenToFlowPosition and centers the node', async () => {
    screenToFlowPositionMock.mockReturnValue({ x: 140, y: 340 });
    render(<DachPlanerPage />);

    expect(screen.getAllByText(/200 W/i).length).toBeGreaterThan(0);

    const wrapper = document.querySelector('.react-flow-wrapper');
    expect(wrapper).toBeInTheDocument();

    const getDataMock = vi.fn().mockReturnValue('roofSolar');
    const mockReactFlow =
      document.querySelector('.react-flow-mock') ||
      document.querySelector('.react-flow-wrapper > div') ||
      document.querySelector('.react-flow-wrapper');

    const dropEvent = new MouseEvent('drop', {
      bubbles: true,
      cancelable: true,
      clientX: 420,
      clientY: 510,
    });
    Object.defineProperty(dropEvent, 'dataTransfer', {
      value: {
        getData: getDataMock,
        dropEffect: 'move',
      },
    });
    fireEvent(mockReactFlow!, dropEvent);

    expect(getDataMock).toHaveBeenCalledWith('application/reactflow');
    expect(screenToFlowPositionMock).toHaveBeenCalledWith({ x: 420, y: 510 });

    const droppedSolar = rfMockState.latestNodes.find((n) => n.type === 'roofSolar' && n.id !== 'solar-1');
    expect(droppedSolar).toBeDefined();
    // 200x120 centered on (140, 340) => (40, 280)
    expect(droppedSolar?.position).toEqual({ x: 40, y: 280 });
    expect(droppedSolar?.data.isInvalid).toBe(false);

    // Wait for the DOM to update the total watts (200W initial + 200W added = 400W).
    expect(await screen.findByText(/400 W/i)).toBeInTheDocument();

    const store = useAppStore();
    expect(store.setCalculatedSolarWatts).toHaveBeenCalledWith(400);
  });

  it('immediately validates out-of-bounds drops and excludes invalid watts', async () => {
    // Dropped far outside the right edge of Ducato L1H1 (280px wide)
    screenToFlowPositionMock.mockReturnValue({ x: 400, y: 300 });
    render(<DachPlanerPage />);

    const mockReactFlow = document.querySelector('.react-flow-mock')!;
    const dropEvent = new MouseEvent('drop', {
      bubbles: true,
      cancelable: true,
      clientX: 600,
      clientY: 300,
    });
    Object.defineProperty(dropEvent, 'dataTransfer', {
      value: {
        getData: vi.fn().mockReturnValue('roofSolar'),
        dropEffect: 'move',
      },
    });
    fireEvent(mockReactFlow, dropEvent);

    expect(await screen.findByText(/ragt .* über die rechte Kante/i)).toBeInTheDocument();
    const store = useAppStore();
    expect(store.setCalculatedSolarWatts).toHaveBeenLastCalledWith(200);
  });

  it('immediately validates overlapping nodes when adding via button', async () => {
    render(<DachPlanerPage />);

    const addSolarBtn = screen.getByRole('button', { name: /Solarpanel aufs Dach setzen/i });
    fireEvent.click(addSolarBtn);

    // The newly added solar panel starts at (40, 60) and overlaps solar-1 at (40, 100).
    const overlapWarnings = await screen.findAllByText(/überlappt sich mit einem anderen Element/i);
    expect(overlapWarnings.length).toBe(2);
  });

  it('exposes role="alert" on warning containers wrapping semantic ul/li lists', async () => {
    screenToFlowPositionMock.mockReturnValue({ x: 400, y: 300 });
    render(<DachPlanerPage />);

    // Trigger an out-of-bounds critical placement warning
    const mockReactFlow = document.querySelector('.react-flow-mock')!;
    const dropEvent = new MouseEvent('drop', {
      bubbles: true,
      cancelable: true,
      clientX: 600,
      clientY: 300,
    });
    Object.defineProperty(dropEvent, 'dataTransfer', {
      value: {
        getData: vi.fn().mockReturnValue('roofSolar'),
        dropEffect: 'move',
      },
    });
    fireEvent(mockReactFlow, dropEvent);

    // Trigger overlap warnings
    const addSolarBtn = screen.getByRole('button', { name: /Solarpanel aufs Dach setzen/i });
    fireEvent.click(addSolarBtn);

    expect(await screen.findByText(/ragt .* über die rechte Kante/i)).toBeInTheDocument();
    expect(
      (await screen.findAllByText(/überlappt sich mit einem anderen Element/i)).length
    ).toBeGreaterThanOrEqual(2);

    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(2);

    const criticalAlert = alerts.find((el) =>
      within(el).queryByRole('heading', { level: 2, name: 'Hinweise' })
    );
    const overlapAlert = alerts.find((el) =>
      within(el).queryByRole('heading', { level: 2, name: 'Überlappung' })
    );

    expect(criticalAlert).toBeDefined();
    expect(overlapAlert).toBeDefined();

    for (const alertContainer of [criticalAlert!, overlapAlert!]) {
      expect(alertContainer.tagName).toBe('DIV');
      const list = within(alertContainer).getByRole('list');
      expect(list.tagName).toBe('UL');
      expect(list).not.toHaveAttribute('role');
      const items = within(list).getAllByRole('listitem');
      expect(items.length).toBeGreaterThanOrEqual(1);
      for (const item of items) {
        expect(item.tagName).toBe('LI');
      }
    }
  });

  it('restores persisted layout from localStorage on mount', async () => {
    window.localStorage.setItem(
      DACH_PLANER_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        selectedVehicleId: 'sprinter-l2',
        nodes: [
          {
            id: 'solar-saved',
            type: 'roofSolar',
            position: { x: 30, y: 60 },
            width: 200,
            height: 120,
            data: { label: 'Solarpanel', watts: 450, width: 100, height: 60 },
          },
        ],
      })
    );

    render(<DachPlanerPage />);

    expect(await screen.findByText(/450 W/i)).toBeInTheDocument();
    expect(screen.getByText(/135 × 337 cm/)).toBeInTheDocument();
  });

  it('catches ReactFlow render errors in ErrorBoundary and supports retry and reset to defaults', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.localStorage.setItem(
      DACH_PLANER_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        selectedVehicleId: 'sprinter-l2',
        nodes: [
          {
            id: 'solar-saved',
            type: 'roofSolar',
            position: { x: 30, y: 60 },
            width: 200,
            height: 120,
            data: { label: 'Solarpanel', watts: 450, width: 100, height: 60 },
          },
        ],
      })
    );

    rfMockState.shouldThrow = true;
    render(<DachPlanerPage />);

    expect(await screen.findByTestId('dach-canvas-error-fallback')).toBeInTheDocument();
    expect(screen.getByText(/Die Dachansicht konnte nicht dargestellt werden/i)).toBeInTheDocument();

    // Retry while fixed recovers the canvas
    rfMockState.shouldThrow = false;
    fireEvent.click(screen.getByTestId('dach-error-retry'));
    expect(screen.getByTestId('react-flow-wrapper')).toBeInTheDocument();

    // Trigger another crash and reset to defaults
    rfMockState.shouldThrow = true;
    render(<DachPlanerPage />);
    const resetButtons = screen.getAllByTestId('dach-error-reset');
    rfMockState.shouldThrow = false;
    fireEvent.click(resetButtons[resetButtons.length - 1]!);

    // Defaults restored: Ducato L1H1 (140 x 267 cm) and 200 W
    expect(await screen.findByText(/140 × 267 cm/)).toBeInTheDocument();
    const persistedAfterReset = JSON.parse(window.localStorage.getItem(DACH_PLANER_STORAGE_KEY) ?? '{}') as {
      selectedVehicleId?: string;
      nodes?: Array<{ id: string }>;
    };
    expect(persistedAfterReset.selectedVehicleId).toBe('ducato-l1h1');
    expect(persistedAfterReset.nodes?.map((n) => n.id)).toEqual(['solar-1']);

    consoleErrorSpy.mockRestore();
  });

  it('allows changing vehicle model via select and updates roof dimensions and persisted state', () => {
    render(<DachPlanerPage />);

    const selectTrigger = screen.getByRole('combobox', { name: 'Fahrzeug Modell' }) as HTMLSelectElement;
    expect(selectTrigger).toBeInTheDocument();
    expect(selectTrigger.tagName).toBe('SELECT');
    expect(screen.getByText(/140 × 267 cm/)).toBeInTheDocument();

    fireEvent.change(selectTrigger, { target: { value: 'sprinter-l2' } });
    expect(selectTrigger.value).toBe('sprinter-l2');
    expect(screen.getByText(/135 × 337 cm/)).toBeInTheDocument();

    const persisted = JSON.parse(window.localStorage.getItem(DACH_PLANER_STORAGE_KEY) ?? '{}') as {
      selectedVehicleId?: string;
    };
    expect(persisted.selectedVehicleId).toBe('sprinter-l2');
  });

  it('exposes named aside landmark, h2 section headings, and polite live regions', () => {
    render(<DachPlanerPage />);

    const aside = screen.getByRole('complementary', { name: 'Dach-Planer Werkzeuge' });
    expect(aside).toBeInTheDocument();
    expect(aside).toHaveAttribute('tabindex', '0');

    const komponentenHeading = within(aside).getByRole('heading', { level: 2, name: 'Komponenten' });
    expect(komponentenHeading.tagName).toBe('H2');

    const safeZoneStatus = within(aside).getByRole('status');
    expect(safeZoneStatus).toHaveAttribute('aria-live', 'polite');
    expect(safeZoneStatus).toHaveTextContent(/Safe Zone/i);

    const liveWattRegions = document.querySelectorAll('[aria-live="polite"]');
    // Header total watts + DachPanel total watts + safe-zone confirmation
    expect(liveWattRegions.length).toBeGreaterThanOrEqual(3);
  });

  it('renders a single primary handoff CTA, widened sidebar, full-width vehicle trigger, and non-shrinking Plus icons', () => {
    render(<DachPlanerPage />);

    // Competing sub-header / sidebar "Im Schaltplan öffnen" buttons are removed
    expect(screen.queryByText(/Im Schaltplan öffnen/i)).not.toBeInTheDocument();
    const heading = screen.getByRole('heading', { level: 1, name: 'Dach-Planer' });
    expect(heading).toHaveClass('h1');
    expect(heading).not.toHaveClass('text-xl');
    expect(heading).not.toHaveClass('md:text-2xl');

    const handoffCard = screen.getByTestId('dach-handoff-card');
    expect(handoffCard).toBeInTheDocument();
    expect(handoffCard).toHaveClass(
      'bg-surface-raised',
      'text-ink',
      'border-rule-strong',
      'rounded-none',
      'ring-0'
    );
    expect(handoffCard.outerHTML).not.toContain('bg-surface-inverted');
    expect(handoffCard.outerHTML).not.toContain('-on-inverted');
    expect(screen.getByText(/Dach in Schaltplan übernehmen/i)).toBeInTheDocument();

    const aside = screen.getByRole('complementary', { name: 'Dach-Planer Werkzeuge' });
    expect(aside.className).toContain('lg:w-80');

    const trigger = screen.getByRole('combobox', { name: 'Fahrzeug Modell' });
    expect(trigger.className).toContain('w-full');

    const solarBtn = screen.getByRole('button', { name: /Solarpanel aufs Dach setzen/i });
    const windowBtn = screen.getByRole('button', { name: /Dachfenster aufs Dach setzen/i });
    expect(solarBtn.className).toContain('shrink-0');
    expect(windowBtn.className).toContain('shrink-0');
    expect(solarBtn.querySelector('svg')?.getAttribute('class')).toContain('shrink-0');
    expect(windowBtn.querySelector('svg')?.getAttribute('class')).toContain('shrink-0');
  });

  it('hydrates vehicle from PLANNER_STORAGE_KEY after mount', async () => {
    window.localStorage.setItem(
      PLANNER_STORAGE_KEY,
      JSON.stringify({
        state: {
          vehicleTemplateId: 'sprinter-l2',
          nodes: [{ id: 'battery-1', type: 'battery', position: { x: 0, y: 0 }, data: {} }],
        },
        version: 2,
      })
    );

    render(<DachPlanerPage />);

    // Sprinter L2H2 usable roof dimensions: 135 x 337 cm
    expect(await screen.findByText(/135 × 337 cm/)).toBeInTheDocument();
  });

  it('renders mobile vehicle bar, docked bottom sheet, and no floating overlay on < lg viewports', () => {
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(max-width: 1023px)',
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
      const { container } = render(<DachPlanerPage />);

      // Vehicle strip sits above the canvas and floating ReactFlow Panel is omitted
      expect(screen.getByTestId('dach-mobile-vehicle-bar')).toBeInTheDocument();
      expect(screen.queryByTestId('rf-panel')).not.toBeInTheDocument();
      const canvasWrapper = container.querySelector('.react-flow-wrapper');
      expect(canvasWrapper).not.toBeNull();
      expect(canvasWrapper).not.toHaveAttribute('inert');
      expect(canvasWrapper).not.toHaveAttribute('aria-hidden');
      expect(screen.getByTestId('rf-controls')).toBeInTheDocument();

      const dock = screen.getByTestId('dach-mobile-dock');
      expect(dock).toBeInTheDocument();
      expect(dock.className).toContain('flex-col-reverse');
      // No duplicate DachHandoffCard below the dock; handoff lives exclusively in the handoff sheet
      expect(screen.queryByTestId('dach-handoff-card')).not.toBeInTheDocument();

      const componentsBtn = screen.getByRole('button', { name: /Bauteile/i });
      const editorBtn = screen.getByRole('button', { name: /Anpassen/i });
      const handoffBtn = screen.getByRole('button', { name: /Übernehmen\s*200 W/i });

      // Collapsed buttons expose aria-expanded="false" without dangling aria-controls
      for (const btn of [componentsBtn, editorBtn, handoffBtn]) {
        expect(btn).toHaveAttribute('aria-expanded', 'false');
        expect(btn).not.toHaveAttribute('aria-controls');
      }

      // Open component picker sheet: focus moves to sheet, canvas is inert, controls are hidden
      fireEvent.click(componentsBtn);
      const sheet = screen.getByTestId('dach-mobile-sheet');
      expect(sheet).toBeInTheDocument();
      expect(sheet).toHaveAttribute('id', 'dach-mobile-sheet-panel');
      expect(sheet).toHaveAttribute('tabindex', '0');
      expect(componentsBtn).toHaveAttribute('aria-expanded', 'true');
      expect(componentsBtn).toHaveAttribute('aria-controls', 'dach-mobile-sheet-panel');
      expect(editorBtn).not.toHaveAttribute('aria-controls');
      expect(handoffBtn).not.toHaveAttribute('aria-controls');
      expect(Boolean(componentsBtn.compareDocumentPosition(sheet) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(
        true
      );
      expect(document.activeElement).toBe(sheet);
      expect(canvasWrapper).toHaveAttribute('inert');
      expect(canvasWrapper).toHaveAttribute('aria-hidden', 'true');
      expect(screen.queryByTestId('rf-controls')).not.toBeInTheDocument();

      // Switching tabs transfers focus back to the sheet, keeps canvas inert, and moves aria-controls
      const closeBtn = screen.getByRole('button', { name: 'Unteres Panel schließen' });
      closeBtn.focus();
      expect(document.activeElement).toBe(closeBtn);
      fireEvent.click(editorBtn);
      expect(editorBtn).toHaveAttribute('aria-expanded', 'true');
      expect(editorBtn).toHaveAttribute('aria-controls', 'dach-mobile-sheet-panel');
      expect(componentsBtn).not.toHaveAttribute('aria-controls');
      expect(document.activeElement).toBe(sheet);
      expect(canvasWrapper).toHaveAttribute('inert');
      expect(canvasWrapper).toHaveAttribute('aria-hidden', 'true');
      expect(screen.queryByTestId('rf-controls')).not.toBeInTheDocument();

      // Escape dismisses the sheet, restores canvas interactivity/controls, and returns focus
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByTestId('dach-mobile-sheet')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(editorBtn);
      expect(editorBtn).not.toHaveAttribute('aria-controls');
      expect(canvasWrapper).not.toHaveAttribute('inert');
      expect(canvasWrapper).not.toHaveAttribute('aria-hidden');
      expect(screen.getByTestId('rf-controls')).toBeInTheDocument();

      // Re-open components sheet and close via explicit close button -> focus and canvas restore
      fireEvent.click(componentsBtn);
      expect(document.activeElement).toBe(screen.getByTestId('dach-mobile-sheet'));
      expect(canvasWrapper).toHaveAttribute('inert');
      expect(screen.queryByTestId('rf-controls')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Unteres Panel schließen' }));
      expect(screen.queryByTestId('dach-mobile-sheet')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(componentsBtn);
      expect(canvasWrapper).not.toHaveAttribute('inert');
      expect(canvasWrapper).not.toHaveAttribute('aria-hidden');
      expect(screen.getByTestId('rf-controls')).toBeInTheDocument();

      // Re-open components sheet and add a window -> closes sheet and restores focus and canvas
      fireEvent.click(componentsBtn);
      expect(screen.getByTestId('dach-mobile-sheet')).toBeInTheDocument();
      expect(canvasWrapper).toHaveAttribute('inert');
      expect(screen.queryByTestId('rf-controls')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Dachfenster aufs Dach setzen/i }));
      expect(rfMockState.latestNodes.some((n) => n.type === 'roofWindow')).toBe(true);
      expect(screen.queryByTestId('dach-mobile-sheet')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(componentsBtn);
      expect(canvasWrapper).not.toHaveAttribute('inert');
      expect(canvasWrapper).not.toHaveAttribute('aria-hidden');
      expect(screen.getByTestId('rf-controls')).toBeInTheDocument();

      // Open handoff sheet — still keeps single unique dach-handoff-card and disables canvas
      fireEvent.click(handoffBtn);
      expect(handoffBtn).toHaveAttribute('aria-controls', 'dach-mobile-sheet-panel');
      const mobileHandoffCards = screen.getAllByTestId('dach-handoff-card');
      expect(mobileHandoffCards).toHaveLength(1);
      expect(mobileHandoffCards[0]).toHaveClass(
        'bg-surface-raised',
        'text-ink',
        'border-rule-strong',
        'rounded-none',
        'ring-0'
      );
      expect(mobileHandoffCards[0]?.outerHTML).not.toContain('bg-surface-inverted');
      expect(mobileHandoffCards[0]?.outerHTML).not.toContain('-on-inverted');
      expect(screen.getByText(/Dach in Schaltplan übernehmen/i)).toBeInTheDocument();
      expect(canvasWrapper).toHaveAttribute('inert');
      expect(canvasWrapper).toHaveAttribute('aria-hidden', 'true');
      expect(screen.queryByTestId('rf-controls')).not.toBeInTheDocument();

      // Closing handoff sheet restores canvas and controls and unmounts the single handoff card
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(canvasWrapper).not.toHaveAttribute('inert');
      expect(canvasWrapper).not.toHaveAttribute('aria-hidden');
      expect(screen.getByTestId('rf-controls')).toBeInTheDocument();
      expect(screen.queryByTestId('dach-handoff-card')).not.toBeInTheDocument();
    } finally {
      matchMediaSpy.mockRestore();
    }
  });

  it('surfaces active roof warnings in the sticky mobile dock and announces them via compact live regions', () => {
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(max-width: 1023px)',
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
      render(<DachPlanerPage />);

      // Initially no warnings -> warning strip is absent, compact live regions are mounted and empty
      expect(screen.queryByTestId('dach-mobile-warning-strip')).not.toBeInTheDocument();
      const warningAlert = screen.getByTestId('dach-mobile-warning-alert');
      const warningStatus = screen.getByTestId('dach-mobile-warning-status');
      expect(warningAlert).toHaveAttribute('role', 'alert');
      expect(warningAlert).toHaveAttribute('aria-atomic', 'true');
      expect(warningAlert).toHaveTextContent('');
      expect(warningStatus).toHaveAttribute('role', 'status');
      expect(warningStatus).toHaveAttribute('aria-live', 'polite');
      expect(warningStatus).toHaveAttribute('aria-atomic', 'true');
      expect(warningStatus).toHaveTextContent('');

      // Add a second solar panel -> overlaps solar-1 inside safe zone
      fireEvent.click(screen.getByRole('button', { name: /Bauteile/i }));
      fireEvent.click(screen.getByRole('button', { name: /Solarpanel aufs Dach setzen/i }));

      const warningStrip = screen.getByTestId('dach-mobile-warning-strip');
      expect(warningStrip).toBeInTheDocument();
      expect(warningStrip).toHaveAttribute('aria-expanded', 'false');
      expect(warningStrip).not.toHaveAttribute('role');
      expect(warningStrip).not.toHaveAttribute('aria-live');
      expect(warningStrip).toHaveTextContent(/2 Hinweise · Überlappung/i);
      expect(screen.getByTestId('dach-mobile-warning-count')).toHaveTextContent('2');

      // Compact alert live region announces the summary before the warnings sheet opens,
      // while detailed warning lists remain unmounted outside dach-mobile-sheet
      expect(warningAlert).toHaveTextContent('Dachprüfung: 2 Hinweise · Überlappung.');
      expect(warningStatus).toHaveTextContent('');
      expect(screen.queryByText(/überlappt sich mit einem anderen Element/i)).not.toBeInTheDocument();

      // Move the selected panel outside the Safe Zone via the editor sheet -> alert escalates
      fireEvent.click(screen.getByRole('button', { name: /Anpassen/i }));
      fireEvent.change(screen.getByLabelText(/Position X \(cm\)/i), { target: { value: '0' } });
      expect(warningStrip).toHaveTextContent(/3 Hinweise · Safe Zone & Überlappung/i);
      expect(warningAlert).toHaveTextContent('Dachprüfung: 3 Hinweise · Safe Zone & Überlappung.');

      // Tapping the warning strip opens the warnings tab in dach-mobile-sheet and suppresses compact alert
      fireEvent.click(warningStrip);
      const sheet = screen.getByTestId('dach-mobile-sheet');
      expect(sheet).toBeInTheDocument();
      expect(warningStrip).toHaveAttribute('aria-expanded', 'true');
      expect(warningStrip).toHaveAttribute('aria-controls', 'dach-mobile-sheet-panel');
      expect(warningAlert).toHaveTextContent('');
      expect(within(sheet).getAllByText(/überlappt sich mit einem anderen Element/i)).toHaveLength(2);
      expect(within(sheet).getByText(/ragt .* über die linke Kante/i)).toBeInTheDocument();

      // Escape closes the warnings sheet, returns focus to the warning strip, and restores compact alert
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByTestId('dach-mobile-sheet')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(warningStrip);
      expect(warningAlert).toHaveTextContent('Dachprüfung: 3 Hinweise · Safe Zone & Überlappung.');

      // Deleting the conflicting panel clears warnings and announces recovery in compact status live region
      fireEvent.click(screen.getByRole('button', { name: /Anpassen/i }));
      fireEvent.click(screen.getByRole('button', { name: /Solarpanel entfernen/i }));
      expect(screen.queryByTestId('dach-mobile-warning-strip')).not.toBeInTheDocument();
      expect(warningAlert).toHaveTextContent('');
      expect(warningStatus).toHaveTextContent(
        'Alle Elemente liegen sicher und ohne Überlappung in der Safe Zone.'
      );
    } finally {
      matchMediaSpy.mockRestore();
    }
  });

  it('does not mount compact warning live regions on desktop viewports', () => {
    render(<DachPlanerPage />);

    expect(screen.queryByTestId('dach-mobile-warning-alert')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dach-mobile-warning-status')).not.toBeInTheDocument();
  });

  it('clamps repeated addNode placements inside SAFE_MARGINS and auto-selects each newly added node', () => {
    render(<DachPlanerPage />);

    const addSolarBtn = screen.getByRole('button', { name: /Solarpanel aufs Dach setzen/i });

    // Add 5 panels on default Ducato L1H1 (140 x 267 cm -> safe X: [10..270], safe Y: [30..524])
    for (let i = 0; i < 5; i += 1) {
      fireEvent.click(addSolarBtn);
    }

    const solarNodes = rfMockState.latestNodes.filter((n) => n.type === 'roofSolar');
    expect(solarNodes).toHaveLength(6);

    // Every single panel must stay strictly within SAFE_MARGINS (zero overrun warnings)
    expect(solarNodes.every((n) => !n.data?.isInvalid)).toBe(true);
    expect(screen.queryByText(/ragt .* über die/i)).not.toBeInTheDocument();

    // Only the most recently added panel is selected, so the editor is immediately active for it
    const selectedNodes = rfMockState.latestNodes.filter((n) => n.selected);
    expect(selectedNodes).toHaveLength(1);
    expect(selectedNodes[0]?.id).toBe(solarNodes[solarNodes.length - 1]?.id);
    expect(screen.getByText('Solarpanel anpassen')).toBeInTheDocument();
  });

  it('never inverts clamped addNode coordinates on narrow roofs', () => {
    render(<DachPlanerPage />);

    // Select a narrower vehicle (VW T6 KR: 125 x 245 cm -> roofWidthPx = 250, safeMaxX = 240, safeMinX = 10)
    const selectTrigger = screen.getByRole('combobox', { name: 'Fahrzeug Modell' });
    fireEvent.change(selectTrigger, { target: { value: 'vw-t6-kr' } });

    const addSolarBtn = screen.getByRole('button', { name: /Solarpanel aufs Dach setzen/i });
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(addSolarBtn);
    }

    const addedSolars = rfMockState.latestNodes.filter((n) => n.type === 'roofSolar' && n.id !== 'solar-1');
    expect(addedSolars).toHaveLength(4);
    for (const node of addedSolars) {
      expect(node.position.x).toBeGreaterThanOrEqual(10);
      expect(node.position.y).toBeGreaterThanOrEqual(30);
      expect(node.position.x + 200).toBeLessThanOrEqual(240);
      expect(node.data?.isInvalid).toBe(false);
    }
  });

  it('exposes German canvas controls without English fallback labels', () => {
    render(<DachPlanerPage />);

    const controls = screen.getByTestId('rf-controls');
    expect(controls).toHaveAttribute('aria-label', 'Kartensteuerung');

    for (const label of ['Vergrößern', 'Verkleinern', 'Ansicht einpassen', 'Interaktivität umschalten']) {
      const btn = within(controls).getByRole('button', { name: label });
      expect(btn).toHaveAttribute('title', label);
    }

    for (const english of ['Zoom In', 'Zoom Out', 'Fit View', 'Toggle Interactivity']) {
      expect(screen.queryByRole('button', { name: english })).not.toBeInTheDocument();
    }

    fireEvent.click(within(controls).getByRole('button', { name: 'Vergrößern' }));
    fireEvent.click(within(controls).getByRole('button', { name: 'Verkleinern' }));
    fireEvent.click(within(controls).getByRole('button', { name: 'Ansicht einpassen' }));
    fireEvent.click(within(controls).getByRole('button', { name: 'Interaktivität umschalten' }));

    expect(zoomInMock).toHaveBeenCalledTimes(1);
    expect(zoomOutMock).toHaveBeenCalledTimes(1);
    expect(fitViewMock).toHaveBeenCalledTimes(1);
    expect(rfStoreSetStateMock).toHaveBeenCalledWith({
      nodesDraggable: false,
      nodesConnectable: false,
      elementsSelectable: false,
    });
  });

  it('deletes a selected roof item on desktop, announces removal, persists state, and manages focus', () => {
    render(<DachPlanerPage />);

    // Add a second item (roofWindow) so deleting solar-1 moves focus to the remaining node
    fireEvent.click(screen.getByRole('button', { name: /Dachfenster aufs Dach setzen/i }));
    const windowNode = rfMockState.latestNodes.find((n) => n.type === 'roofWindow');
    expect(windowNode).toBeDefined();

    // Select solar-1
    fireEvent.click(screen.getByTestId('mock-node-solar-1'));
    const deleteBtn = screen.getByRole('button', { name: 'Solarpanel entfernen' });
    expect(deleteBtn.className).toContain('min-h-11');
    expect(deleteBtn.className).toContain('border-destructive');
    expect(deleteBtn.className).toContain('text-destructive');

    fireEvent.click(deleteBtn);

    expect(rfMockState.latestNodes.some((n) => n.id === 'solar-1')).toBe(false);
    expect(screen.getByTestId('dach-status-announcement')).toHaveTextContent(
      /Solarpanel wurde entfernt\. Noch 1 Element auf dem Dach\./
    );
    expect(document.activeElement).toBe(screen.getByTestId(`mock-node-${windowNode!.id}`));
    expect(document.activeElement).not.toBe(document.body);

    const store = useAppStore();
    expect(store.setCalculatedSolarWatts).toHaveBeenLastCalledWith(0);

    // Select and delete the remaining window -> focus moves to desktop sidebar
    fireEvent.click(screen.getByTestId(`mock-node-${windowNode!.id}`));
    fireEvent.click(screen.getByRole('button', { name: 'Dachfenster entfernen' }));

    expect(screen.getByTestId('dach-status-announcement')).toHaveTextContent(
      /Dachfenster wurde entfernt\. Keine Elemente mehr auf dem Dach\./
    );
    const aside = screen.getByRole('complementary', { name: 'Dach-Planer Werkzeuge' });
    expect(document.activeElement).toBe(aside);
    expect(document.activeElement).not.toBe(document.body);

    const persisted = JSON.parse(window.localStorage.getItem(DACH_PLANER_STORAGE_KEY) ?? '{}') as {
      nodes?: Array<{ id: string }>;
    };
    expect(persisted.nodes).toEqual([]);
  });

  it('deletes a selected roof item from the mobile editor sheet and returns focus to the Anpassen dock trigger', () => {
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(max-width: 1023px)',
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
      render(<DachPlanerPage />);

      // Select solar-1 and open the mobile editor sheet
      fireEvent.click(screen.getByTestId('mock-node-solar-1'));
      const editorBtn = screen.getByRole('button', { name: /Anpassen/i });
      fireEvent.click(editorBtn);

      const deleteBtn = screen.getByRole('button', { name: 'Solarpanel entfernen' });
      fireEvent.click(deleteBtn);

      expect(screen.queryByTestId('dach-mobile-sheet')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(editorBtn);
      expect(document.activeElement).not.toBe(document.body);
      expect(screen.getByTestId('dach-status-announcement')).toHaveTextContent(/Solarpanel wurde entfernt\./);
    } finally {
      matchMediaSpy.mockRestore();
    }
  });

  it('recovers focus and updates status announcement on desktop keyboard Backspace deletion', () => {
    render(<DachPlanerPage />);

    // Add a roof window so deleting solar-1 via Backspace moves focus to the remaining window node
    fireEvent.click(screen.getByRole('button', { name: /Dachfenster aufs Dach setzen/i }));
    const windowNode = rfMockState.latestNodes.find((n) => n.type === 'roofWindow');
    expect(windowNode).toBeDefined();

    const solarNodeEl = screen.getByTestId('mock-node-solar-1');
    solarNodeEl.focus();
    fireEvent.click(solarNodeEl);
    fireEvent.keyDown(solarNodeEl, { key: 'Backspace' });

    expect(rfMockState.latestNodes.some((n) => n.id === 'solar-1')).toBe(false);
    expect(screen.getByTestId('dach-status-announcement')).toHaveTextContent(
      'Solarpanel wurde entfernt. Noch 1 Element auf dem Dach.'
    );
    const windowNodeEl = screen.getByTestId(`mock-node-${windowNode!.id}`);
    expect(document.activeElement).toBe(windowNodeEl);
    expect(document.activeElement).not.toBe(document.body);

    // Delete the final node via Delete key -> focus moves to desktop sidebar
    fireEvent.click(windowNodeEl);
    fireEvent.keyDown(windowNodeEl, { key: 'Delete' });

    expect(screen.getByTestId('dach-status-announcement')).toHaveTextContent(
      'Dachfenster wurde entfernt. Keine Elemente mehr auf dem Dach.'
    );
    const aside = screen.getByRole('complementary', { name: 'Dach-Planer Werkzeuge' });
    expect(document.activeElement).toBe(aside);
    expect(document.activeElement).not.toBe(document.body);
  });

  it('announces multi-node keyboard deletion in plural form and ignores roofBackground deletions', () => {
    render(<DachPlanerPage />);

    fireEvent.click(screen.getByRole('button', { name: /Dachfenster aufs Dach setzen/i }));
    const windowNode = rfMockState.latestNodes.find((n) => n.type === 'roofWindow');
    expect(windowNode).toBeDefined();

    // Select both solar-1 and the newly added window, then press Backspace
    const solarNodeEl = screen.getByTestId('mock-node-solar-1');
    const windowNodeEl = screen.getByTestId(`mock-node-${windowNode!.id}`);
    fireEvent.click(solarNodeEl);
    fireEvent.click(windowNodeEl, { shiftKey: true });
    fireEvent.keyDown(windowNodeEl, { key: 'Backspace' });

    expect(
      rfMockState.latestNodes.filter((n) => n.type === 'roofSolar' || n.type === 'roofWindow')
    ).toHaveLength(0);
    expect(screen.getByTestId('dach-status-announcement')).toHaveTextContent(
      '2 Elemente wurden entfernt. Keine Elemente mehr auf dem Dach.'
    );
    expect(document.activeElement).toBe(screen.getByRole('complementary', { name: 'Dach-Planer Werkzeuge' }));

    // Deleting a non-placed roofBackground node must not overwrite the status announcement
    const bgNode = rfMockState.latestNodes.find((n) => n.type === 'roofBackground');
    expect(bgNode).toBeDefined();
    rfMockState.latestOnNodesDelete?.([bgNode!]);
    expect(screen.getByTestId('dach-status-announcement')).toHaveTextContent(
      '2 Elemente wurden entfernt. Keine Elemente mehr auf dem Dach.'
    );
  });

  it('recovers focus to next node or Bauteile dock trigger on compact-viewport keyboard deletion with sheet closed', () => {
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(max-width: 1023px)',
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
      render(<DachPlanerPage />);

      // Open components sheet, add a roof window (which auto-closes the sheet), leaving 2 placed items
      const componentsBtn = screen.getByRole('button', { name: /Bauteile/i });
      fireEvent.click(componentsBtn);
      fireEvent.click(screen.getByRole('button', { name: /Dachfenster aufs Dach setzen/i }));
      expect(screen.queryByTestId('dach-mobile-sheet')).not.toBeInTheDocument();

      const windowNode = rfMockState.latestNodes.find((n) => n.type === 'roofWindow');
      expect(windowNode).toBeDefined();

      // Delete solar-1 via Backspace with mobile sheet closed -> focus moves to remaining window node
      const solarNodeEl = screen.getByTestId('mock-node-solar-1');
      solarNodeEl.focus();
      fireEvent.click(solarNodeEl);
      fireEvent.keyDown(solarNodeEl, { key: 'Backspace' });

      expect(screen.getByTestId('dach-status-announcement')).toHaveTextContent(
        'Solarpanel wurde entfernt. Noch 1 Element auf dem Dach.'
      );
      const windowNodeEl = screen.getByTestId(`mock-node-${windowNode!.id}`);
      expect(document.activeElement).toBe(windowNodeEl);
      expect(document.activeElement).not.toBe(document.body);

      // Delete the last remaining node via Backspace -> focus falls back to Bauteile dock trigger
      fireEvent.click(windowNodeEl);
      fireEvent.keyDown(windowNodeEl, { key: 'Backspace' });

      expect(screen.getByTestId('dach-status-announcement')).toHaveTextContent(
        'Dachfenster wurde entfernt. Keine Elemente mehr auf dem Dach.'
      );
      expect(document.activeElement).toBe(componentsBtn);
      expect(document.activeElement).not.toBe(document.body);
    } finally {
      matchMediaSpy.mockRestore();
    }
  });

  it('announces placed roof items in the polite live region on addNode and onDrop with incrementing counts', () => {
    screenToFlowPositionMock.mockReturnValue({ x: 140, y: 340 });
    render(<DachPlanerPage />);

    const status = screen.getByTestId('dach-status-announcement');
    const addSolarBtn = screen.getByRole('button', { name: /Solarpanel aufs Dach setzen/i });

    // Consecutive clicks on the same add button must produce distinct live-region text
    fireEvent.click(addSolarBtn);
    const firstAnnouncement = status.textContent;
    expect(firstAnnouncement).toBe('Solarpanel wurde auf das Dach gesetzt. 2 Elemente auf dem Dach.');

    fireEvent.click(addSolarBtn);
    const secondAnnouncement = status.textContent;
    expect(secondAnnouncement).toBe('Solarpanel wurde auf das Dach gesetzt. 3 Elemente auf dem Dach.');
    expect(secondAnnouncement).not.toBe(firstAnnouncement);

    // Drag-and-drop placement also updates the live region
    const mockReactFlow = document.querySelector('.react-flow-mock')!;
    const dropEvent = new MouseEvent('drop', {
      bubbles: true,
      cancelable: true,
      clientX: 420,
      clientY: 510,
    });
    Object.defineProperty(dropEvent, 'dataTransfer', {
      value: {
        getData: vi.fn().mockReturnValue('roofWindow'),
        dropEffect: 'move',
      },
    });
    fireEvent(mockReactFlow, dropEvent);

    expect(status).toHaveTextContent('Dachfenster wurde auf das Dach gesetzt. 4 Elemente auf dem Dach.');
  });
});

describe('DachPanel non-drag position controls', () => {
  const selectedSolarNode: Node<RoofNodeData> = {
    id: 'solar-1',
    type: 'roofSolar',
    position: { x: 40, y: 100 }, // 20cm, 50cm
    selected: true,
    data: { watts: 200, width: 100, height: 60 },
  };

  it('renders X/Y coordinate inputs and 44x44px nudge buttons for a selected node', () => {
    const updatePosition = vi.fn();
    const nudgeNode = vi.fn();

    render(
      <DachPanel
        selectedNode={selectedSolarNode}
        updateSelectedNodeWatts={vi.fn()}
        updateSelectedNodeWidth={vi.fn()}
        updateSelectedNodeHeight={vi.fn()}
        updateSelectedNodePosition={updatePosition}
        nudgeSelectedNode={nudgeNode}
        totalRoofSolarWatts={200}
      />
    );

    const xInput = screen.getByLabelText('Position X (cm)') as HTMLInputElement;
    const yInput = screen.getByLabelText('Position Y (cm)') as HTMLInputElement;
    expect(xInput.value).toBe('20');
    expect(yInput.value).toBe('50');

    // Ignores empty and non-numeric values
    fireEvent.change(xInput, { target: { value: '' } });
    fireEvent.change(xInput, { target: { value: 'abc' } });
    expect(updatePosition).not.toHaveBeenCalled();

    // Accepts numeric cm values
    fireEvent.change(xInput, { target: { value: '35' } });
    fireEvent.change(yInput, { target: { value: '60' } });
    expect(updatePosition).toHaveBeenCalledWith('x', 35);
    expect(updatePosition).toHaveBeenCalledWith('y', 60);

    // Nudge buttons trigger 5cm steps and use 44x44px (h-11 w-11) icon sizing
    const leftBtn = screen.getByRole('button', { name: '5 cm nach links verschieben' });
    const upBtn = screen.getByRole('button', { name: '5 cm nach oben verschieben' });
    const downBtn = screen.getByRole('button', { name: '5 cm nach unten verschieben' });
    const rightBtn = screen.getByRole('button', { name: '5 cm nach rechts verschieben' });

    for (const btn of [leftBtn, upBtn, downBtn, rightBtn]) {
      expect(btn.className).toContain('h-11');
      expect(btn.className).toContain('w-11');
    }

    fireEvent.click(leftBtn);
    fireEvent.click(upBtn);
    fireEvent.click(downBtn);
    fireEvent.click(rightBtn);

    expect(nudgeNode).toHaveBeenNthCalledWith(1, -5, 0);
    expect(nudgeNode).toHaveBeenNthCalledWith(2, 0, -5);
    expect(nudgeNode).toHaveBeenNthCalledWith(3, 0, 5);
    expect(nudgeNode).toHaveBeenNthCalledWith(4, 5, 0);
  });

  it('lists and counts queued inverter handoffs in DachPanel', () => {
    const mockedStore = vi.mocked(useAppStore);
    const prevImpl = mockedStore.getMockImplementation();
    mockedStore.mockImplementation((selector) => {
      const state = {
        calculatedSolarWatts: 0,
        sizingHandoff: {
          inverter: {
            continuousWatts: 2000,
            peakSurgeWatts: 4000,
            dcInputAmps: 180,
            systemVoltageV: 12,
            updatedAt: 1000,
          },
        },
      };
      return typeof selector === 'function' ? selector(state as never) : state;
    });

    try {
      render(
        <DachPanel
          selectedNode={undefined}
          updateSelectedNodeWatts={vi.fn()}
          updateSelectedNodeWidth={vi.fn()}
          updateSelectedNodeHeight={vi.fn()}
          updateSelectedNodePosition={vi.fn()}
          nudgeSelectedNode={vi.fn()}
          totalRoofSolarWatts={400}
          solarPanelCount={2}
          vehicleId="ducato-l2h2"
        />
      );

      expect(screen.getByText('Wechselrichter: 2000 W (12 V)')).toBeInTheDocument();
      expect(screen.getByText(/Alle 2 Werte in Schaltplan übernehmen/i)).toBeInTheDocument();
    } finally {
      if (prevImpl) {
        mockedStore.mockImplementation(prevImpl);
      } else {
        mockedStore.mockReset();
      }
    }
  });

  it('validates watts, width, and height via ValidatingInput with aria-invalid, merged aria-describedby, and role=alert', () => {
    const updateWatts = vi.fn();
    const updateWidth = vi.fn();
    const updateHeight = vi.fn();

    render(
      <DachPanel
        selectedNode={selectedSolarNode}
        updateSelectedNodeWatts={updateWatts}
        updateSelectedNodeWidth={updateWidth}
        updateSelectedNodeHeight={updateHeight}
        updateSelectedNodePosition={vi.fn()}
        nudgeSelectedNode={vi.fn()}
        deleteSelectedNode={vi.fn()}
        totalRoofSolarWatts={200}
      />
    );

    const wattsInput = screen.getByLabelText('Leistung (Wp)') as HTMLInputElement;
    const widthInput = screen.getByLabelText('Breite (cm)') as HTMLInputElement;
    const heightInput = screen.getByLabelText('Länge (cm)') as HTMLInputElement;

    // Invalid negative wattage
    fireEvent.focus(wattsInput);
    fireEvent.change(wattsInput, { target: { value: '-50' } });
    expect(wattsInput).toHaveAttribute('aria-invalid', 'true');
    expect(wattsInput).toHaveAttribute('aria-describedby', 'watts-unit dach-watts-input-error');
    const wattsError = document.getElementById('dach-watts-input-error');
    expect(wattsError).toHaveAttribute('role', 'alert');
    expect(wattsError).toHaveTextContent('Wert darf nicht negativ sein.');
    expect(updateWatts).not.toHaveBeenCalled();

    // Blur reverts invalid text back to last valid value
    fireEvent.blur(wattsInput);
    expect(wattsInput.value).toBe('200');
    expect(wattsInput).not.toHaveAttribute('aria-invalid');

    // Invalid negative width
    fireEvent.focus(widthInput);
    fireEvent.change(widthInput, { target: { value: '-10' } });
    expect(widthInput).toHaveAttribute('aria-invalid', 'true');
    expect(widthInput).toHaveAttribute('aria-describedby', 'width-unit dach-width-input-error');
    const widthError = document.getElementById('dach-width-input-error');
    expect(widthError).toHaveAttribute('role', 'alert');
    expect(widthError).toHaveTextContent('Wert muss mindestens 10 cm betragen.');
    expect(updateWidth).not.toHaveBeenCalled();

    // Invalid below-minimum height
    fireEvent.focus(heightInput);
    fireEvent.change(heightInput, { target: { value: '-10' } });
    expect(heightInput).toHaveAttribute('aria-invalid', 'true');
    expect(heightInput).toHaveAttribute('aria-describedby', 'height-unit dach-height-input-error');
    const heightError = document.getElementById('dach-height-input-error');
    expect(heightError).toHaveAttribute('role', 'alert');
    expect(heightError).toHaveTextContent('Wert muss mindestens 10 cm betragen.');
    expect(updateHeight).not.toHaveBeenCalled();

    // Valid values pass through
    fireEvent.change(wattsInput, { target: { value: '350' } });
    fireEvent.change(widthInput, { target: { value: '120' } });
    fireEvent.change(heightInput, { target: { value: '80' } });
    expect(updateWatts).toHaveBeenCalledWith(350);
    expect(updateWidth).toHaveBeenCalledWith(120);
    expect(updateHeight).toHaveBeenCalledWith(80);
  });
});

describe('Dach-Planer solar target banner and shortfall handoff', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  function mockSolarStore(sizingHandoff: Record<string, unknown>) {
    const mockedStore = vi.mocked(useAppStore);
    const prevImpl = mockedStore.getMockImplementation();
    const prevGetState = (useAppStore as unknown as { getState?: unknown }).getState;

    const state = {
      calculatedSolarWatts: 0,
      sizingHandoff,
      setCalculatedSolarWatts: vi.fn((watts: number) => {
        state.calculatedSolarWatts = watts;
      }),
      setSizingHandoff: vi.fn((key: string, payload: unknown) => {
        state.sizingHandoff = { ...state.sizingHandoff, [key]: payload };
      }),
      clearSizingHandoff: vi.fn((key?: string) => {
        if (!key) {
          state.sizingHandoff = {};
          return;
        }
        const next = { ...state.sizingHandoff };
        delete next[key];
        state.sizingHandoff = next;
      }),
      markSizingHandoffArrival: vi.fn(),
    };

    mockedStore.mockImplementation((selector) =>
      typeof selector === 'function' ? selector(state as never) : (state as never)
    );
    (useAppStore as unknown as { getState: () => typeof state }).getState = () => state;

    return {
      state,
      restore: () => {
        if (prevImpl) {
          mockedStore.mockImplementation(prevImpl);
        } else {
          mockedStore.mockReset();
        }
        if (prevGetState !== undefined) {
          (useAppStore as unknown as { getState?: unknown }).getState = prevGetState;
        } else {
          delete (useAppStore as unknown as { getState?: unknown }).getState;
        }
      },
    };
  }

  it('renders solar target banner and places calculated panels inside SAFE_MARGINS on one click', () => {
    const { restore } = mockSolarStore({
      solar: {
        recommendedPeakWatts: 400,
        panelWatts: 200,
        panelCount: 2,
        expectedChargeCurrentA: 24,
        winterDesign: false,
        updatedAt: 1000,
      },
    });

    try {
      render(<DachPlanerPage />);

      const banner = screen.getByTestId('dach-solar-target-banner');
      expect(banner).toHaveTextContent('Ziel vom Solarrechner: 400 Wp (2 × 200 Wp)');
      expect(screen.getByTestId('dach-solar-target-progress-text')).toHaveTextContent('200 / 400 Wp (50 %)');

      fireEvent.click(screen.getByTestId('dach-place-target-panels'));

      const solarNodes = rfMockState.latestNodes.filter((n) => n.type === 'roofSolar');
      expect(solarNodes).toHaveLength(2);
      expect(solarNodes.every((n) => !n.data?.isInvalid && !n.data?.isOverlapping)).toBe(true);
      expect(screen.getByTestId('dach-solar-target-progress-text')).toHaveTextContent('400 / 400 Wp (100 %)');
      expect(screen.queryByTestId('dach-solar-shortfall-notice')).not.toBeInTheDocument();

      // Dismissing hides the banner and restores focus to #dach-vehicle-select
      const dismissButton = screen.getByTestId('dach-dismiss-target-banner');
      dismissButton.focus();
      expect(document.activeElement).toBe(dismissButton);

      fireEvent.click(dismissButton);
      expect(screen.queryByTestId('dach-solar-target-banner')).not.toBeInTheDocument();
      const vehicleSelect = document.getElementById('dach-vehicle-select');
      expect(vehicleSelect).toBeInTheDocument();
      expect(document.activeElement).toBe(vehicleSelect);
    } finally {
      restore();
    }
  });

  it('preserves persisted custom roof layout on load and asks inline confirmation before replacing solar panels', () => {
    window.localStorage.setItem(
      DACH_PLANER_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        selectedVehicleId: 'ducato-l2h2',
        nodes: [
          {
            id: 'custom-solar-1',
            type: 'roofSolar',
            position: { x: 40, y: 120 },
            width: 200,
            height: 120,
            data: { label: 'Bestandsmodul', watts: 150, width: 100, height: 60 },
          },
          {
            id: 'custom-window-1',
            type: 'roofWindow',
            position: { x: 100, y: 40 },
            width: 80,
            height: 80,
            data: { label: 'Dachfenster', width: 40, height: 40 },
          },
        ],
      })
    );

    const { restore } = mockSolarStore({
      solar: {
        recommendedPeakWatts: 400,
        panelWatts: 200,
        panelCount: 2,
        expectedChargeCurrentA: 24,
        winterDesign: false,
        updatedAt: 2000,
      },
    });

    try {
      render(<DachPlanerPage />);

      // Persisted custom layout remains untouched on mount
      expect(rfMockState.latestNodes.some((n) => n.id === 'custom-solar-1')).toBe(true);
      expect(rfMockState.latestNodes.some((n) => n.id === 'custom-window-1')).toBe(true);

      const expectedPrompt =
        'Vorhandene Solarmodule durch 2 × 200 Wp ersetzen? Dachfenster bleiben erhalten.';
      const placeButton = screen.getByTestId('dach-place-target-panels');
      const liveRegion = screen.getByTestId('dach-status-announcement');

      // Clicking "Module aufs Dach setzen" opens inline confirmation with role="alert" and live announcement
      fireEvent.click(placeButton);
      const confirmBanner = screen.getByTestId('dach-replace-solar-confirm');
      expect(confirmBanner).toBeInTheDocument();
      expect(confirmBanner).toHaveAttribute('role', 'alert');
      expect(liveRegion).toHaveTextContent(expectedPrompt);
      expect(rfMockState.latestNodes.some((n) => n.id === 'custom-solar-1')).toBe(true);

      // Canceling restores focus to dach-place-target-panels and updates live region so reopening re-announces
      const cancelButton = screen.getByTestId('dach-replace-solar-cancel');
      cancelButton.focus();
      expect(document.activeElement).toBe(cancelButton);
      fireEvent.click(cancelButton);

      expect(screen.queryByTestId('dach-replace-solar-confirm')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(placeButton);
      expect(liveRegion).toHaveTextContent('Ersetzen der Solarmodule abgebrochen.');

      // Reopening re-announces the confirmation prompt
      fireEvent.click(placeButton);
      expect(screen.getByTestId('dach-replace-solar-confirm')).toHaveAttribute('role', 'alert');
      expect(liveRegion).toHaveTextContent(expectedPrompt);

      // Confirming replaces solar panels while preserving existing roof window and restores focus
      const confirmButton = screen.getByTestId('dach-replace-solar-confirm-btn');
      confirmButton.focus();
      expect(document.activeElement).toBe(confirmButton);
      fireEvent.click(confirmButton);

      expect(screen.queryByTestId('dach-replace-solar-confirm')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(placeButton);
      expect(rfMockState.latestNodes.some((n) => n.id === 'custom-window-1')).toBe(true);
      const solarNodes = rfMockState.latestNodes.filter((n) => n.type === 'roofSolar');
      expect(solarNodes).toHaveLength(2);
      expect(solarNodes.every((n) => !n.data?.isInvalid && !n.data?.isOverlapping)).toBe(true);
    } finally {
      restore();
    }
  });

  it('does not steal focus from #dach-vehicle-select when vehicle change closes replace confirmation', () => {
    window.localStorage.setItem(
      DACH_PLANER_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        selectedVehicleId: 'ducato-l2h2',
        nodes: [
          {
            id: 'custom-solar-1',
            type: 'roofSolar',
            position: { x: 40, y: 120 },
            width: 200,
            height: 120,
            data: { label: 'Bestandsmodul', watts: 150, width: 100, height: 60 },
          },
        ],
      })
    );

    const { restore } = mockSolarStore({
      solar: {
        recommendedPeakWatts: 400,
        panelWatts: 200,
        panelCount: 2,
        expectedChargeCurrentA: 24,
        winterDesign: false,
        updatedAt: 2500,
      },
    });

    try {
      render(<DachPlanerPage />);

      fireEvent.click(screen.getByTestId('dach-place-target-panels'));
      expect(screen.getByTestId('dach-replace-solar-confirm')).toBeInTheDocument();

      const vehicleSelect = document.getElementById('dach-vehicle-select') as HTMLSelectElement;
      expect(vehicleSelect).toBeInTheDocument();
      vehicleSelect.focus();
      expect(document.activeElement).toBe(vehicleSelect);

      fireEvent.change(vehicleSelect, { target: { value: 'vw-t6-kr' } });

      expect(screen.queryByTestId('dach-replace-solar-confirm')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(vehicleSelect);
    } finally {
      restore();
    }
  });

  it('announces plain German shortfall notice via role=status when compact roof cannot fit full target', () => {
    window.localStorage.setItem(
      DACH_PLANER_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        selectedVehicleId: 'vw-t6-kr',
        nodes: [
          {
            id: 'mid-window',
            type: 'roofWindow',
            position: { x: 84, y: 200 }, // 42cm, 100cm on 125x245cm roof
            width: 80,
            height: 80,
            data: { label: 'Dachfenster', width: 40, height: 40 },
          },
        ],
      })
    );

    const { restore } = mockSolarStore({
      solar: {
        recommendedPeakWatts: 600,
        panelWatts: 200,
        panelCount: 3,
        expectedChargeCurrentA: 36,
        winterDesign: false,
        updatedAt: 3000,
      },
    });

    try {
      render(<DachPlanerPage />);

      // No solar panels yet -> no replacement confirmation needed
      fireEvent.click(screen.getByTestId('dach-place-target-panels'));

      const solarNodes = rfMockState.latestNodes.filter((n) => n.type === 'roofSolar');
      expect(solarNodes).toHaveLength(2);
      expect(solarNodes.every((n) => !n.data?.isInvalid && !n.data?.isOverlapping)).toBe(true);

      const shortfallNotice = screen.getByTestId('dach-solar-shortfall-notice');
      expect(shortfallNotice).toHaveAttribute('role', 'status');
      expect(shortfallNotice).toHaveTextContent(
        'Auf dem gewählten Fahrzeugdach passen nur 2 von 3 Modulen (400 Wp statt 600 Wp) ohne Überlappung in die Safe Zone.'
      );
    } finally {
      restore();
    }
  });

  it('shows shortfall warning and dual non-destructive handoff actions in DachHandoffCard', () => {
    const { state, restore } = mockSolarStore({
      solar: {
        recommendedPeakWatts: 600,
        panelWatts: 200,
        panelCount: 3,
        expectedChargeCurrentA: 36,
        winterDesign: false,
        updatedAt: 4000,
      },
    });

    try {
      render(
        <DachPanel
          selectedNode={undefined}
          updateSelectedNodeWatts={vi.fn()}
          updateSelectedNodeWidth={vi.fn()}
          updateSelectedNodeHeight={vi.fn()}
          updateSelectedNodePosition={vi.fn()}
          nudgeSelectedNode={vi.fn()}
          totalRoofSolarWatts={400}
          solarPanelCount={2}
          vehicleId="vw-t6-kr"
        />
      );

      expect(screen.getByTestId('dach-handoff-solar-target')).toHaveTextContent('600 Wp');
      expect(screen.getByTestId('dach-handoff-shortfall-warning')).toHaveTextContent(
        '200 W unter dem Solarziel'
      );

      // Progress bar anchored to 600 Wp target -> 400 / 600 = 67%
      const progressBar = screen.getByRole('progressbar', { name: 'Solarleistung Dachbelegung' });
      expect(progressBar).toHaveAttribute('aria-valuenow', '67');

      // Secondary action keeps sizingHandoff.solar intact without writing roofSolar
      const keepTargetLink = screen.getByTestId('dach-handoff-keep-solar-target');
      expect(keepTargetLink).toHaveTextContent('Mit Solarziel (600 Wp) zum Schaltplan');
      fireEvent.click(keepTargetLink);

      expect(state.setSizingHandoff).not.toHaveBeenCalledWith('roofSolar', expect.anything());
      expect(state.sizingHandoff.solar).toEqual(expect.objectContaining({ recommendedPeakWatts: 600 }));
      expect(state.markSizingHandoffArrival).toHaveBeenCalledTimes(1);

      // Primary action writes roofSolar explicitly
      fireEvent.click(screen.getByTestId('dach-handoff-transfer-roof'));
      expect(state.setSizingHandoff).toHaveBeenCalledWith(
        'roofSolar',
        expect.objectContaining({ totalWatts: 400, panelCount: 2, vehicleId: 'vw-t6-kr' })
      );
    } finally {
      restore();
    }
  });
});

describe('DachPlanerInner — Fokus-Übergabe beim Schließen der Anleitung', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    // Ohne gespeicherten Zustand legt useDachNodes ein Standard-Solarpanel an;
    // ein leerer Dach-Speicherstand blendet das Onboarding-Banner deterministisch ein.
    window.localStorage.setItem(
      DACH_PLANER_STORAGE_KEY,
      JSON.stringify({ version: 1, selectedVehicleId: 'ducato-l1h1', nodes: [] })
    );
    rfMockState.latestNodes = [];
    rfMockState.latestOnNodesDelete = undefined;
    rfMockState.shouldThrow = false;
  });

  it('stellt den Fokus beim Schließen der Anleitung auf #dach-vehicle-select wieder her', () => {
    render(<DachPlanerPage />);

    const dismissButton = screen.getByRole('button', { name: 'Anleitung schließen' });
    dismissButton.focus();
    expect(document.activeElement).toBe(dismissButton);

    fireEvent.click(dismissButton);

    expect(screen.queryByRole('button', { name: 'Anleitung schließen' })).not.toBeInTheDocument();
    const vehicleSelect = document.getElementById('dach-vehicle-select');
    expect(vehicleSelect).toBeInTheDocument();
    expect(document.activeElement).toBe(vehicleSelect);
  });

  it('stiehlt keinen Fokus, wenn das Onboarding durch Platzieren eines Dach-Elements ausgeblendet wird', () => {
    render(<DachPlanerPage />);

    expect(screen.getByRole('button', { name: 'Anleitung schließen' })).toBeInTheDocument();

    const addSolarButton = screen.getByRole('button', { name: 'Solarpanel aufs Dach setzen' });
    addSolarButton.focus();
    expect(document.activeElement).toBe(addSolarButton);

    fireEvent.click(addSolarButton);

    expect(screen.queryByRole('button', { name: 'Anleitung schließen' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(addSolarButton);
  });

  it('merkt sich das Schließen der Anleitung dauerhaft in localStorage über Neuladen hinweg', () => {
    const { unmount } = render(<DachPlanerPage />);

    const dismissButton = screen.getByRole('button', { name: 'Anleitung schließen' });
    fireEvent.click(dismissButton);

    expect(window.localStorage.getItem(DACH_ONBOARDING_DISMISSED_KEY)).toBe('1');
    expect(screen.queryByRole('button', { name: 'Anleitung schließen' })).not.toBeInTheDocument();

    unmount();

    // Remount with empty roof -> onboarding banner stays hidden
    render(<DachPlanerPage />);
    expect(screen.queryByRole('button', { name: 'Anleitung schließen' })).not.toBeInTheDocument();
  });

  it('rendert normal weiter, wenn localStorage beim Lesen oder Schreiben wirft', () => {
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    try {
      expect(() => render(<DachPlanerPage />)).not.toThrow();
      expect(screen.getByRole('combobox', { name: 'Fahrzeug Modell' })).toBeInTheDocument();
    } finally {
      getItemSpy.mockRestore();
      setItemSpy.mockRestore();
    }
  });
});
