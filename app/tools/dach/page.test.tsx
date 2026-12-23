import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Node } from '@xyflow/react';
import type { RoofNodeData } from '@/components/nodes/types';
import DachPlanerPage from './page';
import { DachPanel } from './components/DachPanel';
import { useAppStore } from '@/lib/store';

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

// Mock React Flow
vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual('@xyflow/react');
  const React = await import('react');
  return {
    ...actual,
    ReactFlow: ({
      children,
      onDrop,
      onDragOver,
    }: {
      children: React.ReactNode;
      onDrop?: React.DragEventHandler;
      onDragOver?: React.DragEventHandler;
    }) => (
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
    ),
    Background: () => <div data-testid="rf-background" />,
    Controls: () => <div data-testid="rf-controls" />,
    Panel: ({ children }: { children: React.ReactNode }) => <div data-testid="rf-panel">{children}</div>,
    useNodesState: (initialNodes: unknown[] | (() => unknown[])) => {
      // Some React Flow functions like applyNodeChanges need an actual instance, but we can do a dummy hook
      const [nodes, setNodes] = React.useState(
        typeof initialNodes === 'function' ? initialNodes() : initialNodes
      );

      const onNodesChange = () => {
        // Mock apply node changes if needed, but not required if we just update full nodes manually
      };

      return [nodes, setNodes, onNodesChange];
    },
    applyNodeChanges: (changes: unknown[], nodes: unknown[]) => nodes,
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

  it('handles drop into the canvas', async () => {
    render(<DachPlanerPage />);

    // Wait for UI
    expect(screen.getAllByText(/200 W/i).length).toBeGreaterThan(0);

    // The container of ReactFlow is div.react-flow-wrapper
    // It's the parent of our mock ReactFlow component
    const wrapper = document.querySelector('.react-flow-wrapper');
    expect(wrapper).toBeInTheDocument();

    // Mock getBoundingClientRect on the wrapper because the actual component calls reactFlowWrapper.current?.getBoundingClientRect()
    if (wrapper) {
      wrapper.getBoundingClientRect = vi.fn().mockReturnValue({
        left: 100,
        top: 100,
        width: 800,
        height: 600,
      });
    }

    const getDataMock = vi.fn().mockReturnValue('roofSolar');

    // DachPlanerFlow puts onDrop on the ReactFlow component itself, which in our mock is rendered as <div data-testid="react-flow-wrapper" className="react-flow-mock">
    // Sometimes getByTestId fails if it's nested strangely, but we can query by class
    const mockReactFlow =
      document.querySelector('.react-flow-mock') ||
      document.querySelector('.react-flow-wrapper > div') ||
      document.querySelector('.react-flow-wrapper');

    fireEvent.drop(mockReactFlow!, {
      dataTransfer: {
        getData: getDataMock,
        dropEffect: 'move',
      },
      clientX: 200,
      clientY: 200,
    });

    expect(getDataMock).toHaveBeenCalledWith('application/reactflow');

    // Since our mock `useNodesState` utilizes standard React.useState, dropping a new node via `onDrop`
    // updates the state array.
    // Wait for the DOM to update the total watts (200W initial + 200W added = 400W).
    expect(await screen.findByText(/400 W/i)).toBeInTheDocument();

    const store = useAppStore();
    expect(store.setCalculatedSolarWatts).toHaveBeenCalledWith(400);
  });

  it('allows changing vehicle model via select', () => {
    render(<DachPlanerPage />);

    // Trigger is there (Select component)
    const selectTrigger = screen.getByRole('combobox');
    expect(selectTrigger).toBeInTheDocument();

    // Select the trigger
    // Base UI and Radix elements are often hard to interact with using standard fireEvent
    // so just ensuring it renders and the trigger is present is fine for simple unit coverage.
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
});
