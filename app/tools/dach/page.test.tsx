import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Node } from '@xyflow/react';
import type { RoofNodeData } from '@/components/nodes/types';
import DachPlanerPage from './page';
import DachPlanerInner from './DachPlanerInner';
import { DachPanel } from './components/DachPanel';
import { useAppStore } from '@/lib/store';
import { DACH_PLANER_STORAGE_KEY, PLANNER_STORAGE_KEY } from '@/lib/storageKeys';

const { screenToFlowPositionMock, rfMockState } = vi.hoisted(() => ({
  screenToFlowPositionMock: vi.fn(({ x, y }: { x: number; y: number }) => ({
    x: x - 60,
    y: y + 100,
  })),
  rfMockState: {
    latestNodes: [] as Node<RoofNodeData>[],
    shouldThrow: false,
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
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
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
    }),
    ReactFlow: ({
      children,
      nodes,
      onDrop,
      onDragOver,
    }: {
      children: React.ReactNode;
      nodes?: Node<RoofNodeData>[];
      onDrop?: React.DragEventHandler;
      onDragOver?: React.DragEventHandler;
    }) => {
      if (rfMockState.shouldThrow) {
        throw new Error('Simulated ReactFlow crash');
      }
      rfMockState.latestNodes = nodes ?? [];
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
          {children}
        </div>
      );
    },
    Background: () => <div data-testid="rf-background" />,
    Controls: () => <div data-testid="rf-controls" />,
    Panel: ({ children }: { children: React.ReactNode }) => <div data-testid="rf-panel">{children}</div>,
    useNodesState: (initialNodes: unknown[] | (() => unknown[])) => {
      const [nodes, setNodes] = React.useState(
        typeof initialNodes === 'function' ? initialNodes() : initialNodes
      );

      const onNodesChange = () => {};

      return [nodes, setNodes, onNodesChange];
    },
    applyNodeChanges: (_changes: unknown[], nodes: unknown[]) => nodes,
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
    rfMockState.shouldThrow = false;
    screenToFlowPositionMock.mockImplementation(({ x, y }: { x: number; y: number }) => ({
      x: x - 60,
      y: y + 100,
    }));
  });

  it('renders without crashing', async () => {
    render(<DachPlanerPage />);

    // Check header — im HAUPTBEREICH suchen, nicht im ganzen Dokument: Der
    // Fuß verlinkt denselben Titel („Dach-Planer"), `findByText` fände sonst
    // zwei Treffer und bricht ab.
    expect(await within(screen.getByRole('main')).findByText(/Dach-Planer/)).toBeInTheDocument();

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
    expect(screen.getByTestId('dach-handoff-card')).toBeInTheDocument();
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
      render(<DachPlanerPage />);

      // Vehicle strip sits above the canvas and floating ReactFlow Panel is omitted
      expect(screen.getByTestId('dach-mobile-vehicle-bar')).toBeInTheDocument();
      expect(screen.queryByTestId('rf-panel')).not.toBeInTheDocument();
      const dock = screen.getByTestId('dach-mobile-dock');
      expect(dock).toBeInTheDocument();
      expect(dock.className).toContain('flex-col-reverse');
      expect(screen.getByTestId('dach-handoff-card')).toBeInTheDocument();

      const componentsBtn = screen.getByRole('button', { name: /Bauteile/i });
      const editorBtn = screen.getByRole('button', { name: /Anpassen/i });
      const handoffBtn = screen.getByRole('button', { name: /200 W/i });

      // Collapsed buttons expose aria-expanded="false" without dangling aria-controls
      for (const btn of [componentsBtn, editorBtn, handoffBtn]) {
        expect(btn).toHaveAttribute('aria-expanded', 'false');
        expect(btn).not.toHaveAttribute('aria-controls');
      }

      // Open component picker sheet: focus moves to sheet, DOM places triggers before sheet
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

      // Switching tabs transfers focus back to the sheet and moves aria-controls
      const closeBtn = screen.getByRole('button', { name: 'Unteres Panel schließen' });
      closeBtn.focus();
      expect(document.activeElement).toBe(closeBtn);
      fireEvent.click(editorBtn);
      expect(editorBtn).toHaveAttribute('aria-expanded', 'true');
      expect(editorBtn).toHaveAttribute('aria-controls', 'dach-mobile-sheet-panel');
      expect(componentsBtn).not.toHaveAttribute('aria-controls');
      expect(document.activeElement).toBe(sheet);

      // Escape dismisses the sheet and restores focus to the last-opened tab button
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByTestId('dach-mobile-sheet')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(editorBtn);
      expect(editorBtn).not.toHaveAttribute('aria-controls');

      // Re-open components sheet and close via explicit close button -> focus returns to Bauteile
      fireEvent.click(componentsBtn);
      expect(document.activeElement).toBe(screen.getByTestId('dach-mobile-sheet'));
      fireEvent.click(screen.getByRole('button', { name: 'Unteres Panel schließen' }));
      expect(screen.queryByTestId('dach-mobile-sheet')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(componentsBtn);

      // Re-open components sheet and add a window -> closes sheet and restores focus to Bauteile
      fireEvent.click(componentsBtn);
      expect(screen.getByTestId('dach-mobile-sheet')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Dachfenster aufs Dach setzen/i }));
      expect(rfMockState.latestNodes.some((n) => n.type === 'roofWindow')).toBe(true);
      expect(screen.queryByTestId('dach-mobile-sheet')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(componentsBtn);

      // Open handoff sheet — still keeps single unique dach-handoff-card
      fireEvent.click(handoffBtn);
      expect(handoffBtn).toHaveAttribute('aria-controls', 'dach-mobile-sheet-panel');
      expect(screen.getAllByTestId('dach-handoff-card')).toHaveLength(1);
      expect(screen.getByText(/Dach in Schaltplan übernehmen/i)).toBeInTheDocument();
    } finally {
      matchMediaSpy.mockRestore();
    }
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
});
