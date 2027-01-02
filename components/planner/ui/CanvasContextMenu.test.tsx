import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import { PLANNER_DISABLED_COPY } from '../../../store/plannerCapabilities';
import type { ConfirmDialogOptions } from '../../ui/ConfirmDialog';
import { CanvasContextMenu } from './CanvasContextMenu';

const store = vi.hoisted(() => {
  const state = {
    nodes: [] as Node[],
    edges: [] as Edge[],
    waterNodes: [] as Node[],
    waterEdges: [] as Edge[],
    selectedNodes: [] as Node[],
    selectedEdges: [] as Edge[],
    clipboardNodes: [] as Node[],
    clipboardDomain: null as 'electric' | 'water' | null,
    plannerMessage: null as { type: 'info' | 'warning' | 'error'; message: string } | null,
    viewMode: 'electric' as 'electric' | 'water',
    planView: 'detail' as 'detail' | 'single-line' | 'circuits',
    electricalRevision: 0,
    readOnlyShare: false,
    onNodesChange: vi.fn(),
    onWaterNodesChange: vi.fn(),
    focusElement: vi.fn(),
    setInspectorOpen: vi.fn(),
    setEdgeIntent: vi.fn(),
    setSelectedNodes: vi.fn((next: Node[]) => {
      state.selectedNodes = next;
    }),
    setSelectedEdges: vi.fn((next: Edge[]) => {
      state.selectedEdges = next;
    }),
    clearSelection: vi.fn(() => {
      state.selectedNodes = [];
      state.selectedEdges = [];
    }),
    setPlannerMessage: vi.fn((msg: { type: 'info' | 'warning' | 'error'; message: string } | null) => {
      state.plannerMessage = msg;
    }),
    deleteSelected: vi.fn(),
    duplicateSelected: vi.fn(),
    copySelected: vi.fn(),
    pasteClipboard: vi.fn(),
  };
  return state;
});

const requestConfirmMock = vi.hoisted(() =>
  vi.fn<(message?: string, options?: ConfirmDialogOptions) => Promise<boolean>>()
);

vi.mock('../../../store/usePlannerStore', () => {
  const usePlannerStore = Object.assign(
    <T,>(selector?: (s: typeof store) => T) => (selector ? selector({ ...store }) : { ...store }),
    { getState: () => ({ ...store }) }
  );
  return { usePlannerStore };
});

vi.mock('../../ui/ConfirmDialog', () => ({
  requestConfirm: requestConfirmMock,
}));

describe('CanvasContextMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requestConfirmMock.mockResolvedValue(false);
    store.nodes = [
      { id: 'battery-1', type: 'battery', position: { x: 32, y: 48 }, data: { label: 'Batterie' } },
    ];
    store.edges = [];
    store.waterNodes = [];
    store.waterEdges = [];
    store.selectedNodes = [];
    store.selectedEdges = [];
    store.clipboardNodes = [];
    store.clipboardDomain = null;
    store.plannerMessage = null;
    store.viewMode = 'electric';
    store.planView = 'detail';
    store.electricalRevision = 0;
    store.readOnlyShare = false;
    store.setSelectedNodes.mockImplementation((next: Node[]) => {
      store.selectedNodes = next;
    });
    store.setSelectedEdges.mockImplementation((next: Edge[]) => {
      store.selectedEdges = next;
    });
    store.clearSelection.mockImplementation(() => {
      store.selectedNodes = [];
      store.selectedEdges = [];
    });
    store.setPlannerMessage.mockImplementation(
      (msg: { type: 'info' | 'warning' | 'error'; message: string } | null) => {
        store.plannerMessage = msg;
      }
    );
    store.duplicateSelected.mockImplementation(() => {
      const domainKey = store.viewMode === 'water' ? 'waterNodes' : 'nodes';
      const clones = store.selectedNodes.map((node, index) => ({
        ...node,
        id: `${node.id}-copy-${index + 1}`,
        position: { x: node.position.x + 32, y: node.position.y + 32 },
      }));
      store[domainKey] = [...store[domainKey], ...clones];
      store.selectedNodes = clones;
    });
    store.copySelected.mockImplementation(() => {
      store.clipboardNodes = store.selectedNodes.map((node) => ({ ...node }));
      store.clipboardDomain = store.viewMode;
    });
    store.pasteClipboard.mockImplementation(() => {
      const domainKey = store.viewMode === 'water' ? 'waterNodes' : 'nodes';
      const clones = store.clipboardNodes.map((node, index) => ({
        ...node,
        id: `${node.id}-paste-${index + 1}`,
      }));
      store[domainKey] = [...store[domainKey], ...clones];
      store.selectedNodes = clones;
    });
  });

  it('offers an undoable, one-tap nudge alternative to dragging a node', () => {
    render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('menuitem', { name: 'Batterie nach rechts verschieben' }));

    expect(store.onNodesChange).toHaveBeenCalledWith([
      {
        type: 'position',
        id: 'battery-1',
        position: { x: 48, y: 48 },
        dragging: false,
      },
    ]);
  });

  it('routes a water node nudge through the water graph slice', () => {
    store.nodes = [];
    store.waterNodes = [{ id: 'pump-1', type: 'pump', position: { x: 64, y: 64 }, data: { label: 'Pumpe' } }];
    render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'node', targetId: 'pump-1', label: 'Pumpe' }}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('menuitem', { name: 'Pumpe nach unten verschieben' }));

    expect(store.onWaterNodesChange).toHaveBeenCalledWith([
      {
        type: 'position',
        id: 'pump-1',
        position: { x: 64, y: 80 },
        dragging: false,
      },
    ]);
  });

  it('duplicates the targeted node from the node context menu and closes the menu', () => {
    const onClose = vi.fn();
    render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
        onClose={onClose}
      />
    );

    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplizieren' }));

    expect(store.setSelectedNodes).toHaveBeenCalledWith([store.nodes[0]]);
    expect(store.setSelectedEdges).toHaveBeenCalledWith([]);
    expect(store.duplicateSelected).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not show Duplizieren for edge or pane targets', () => {
    const { rerender } = render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'edge', targetId: 'edge-1', label: 'Leitung' }}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByRole('menuitem', { name: 'Duplizieren' })).not.toBeInTheDocument();

    rerender(<CanvasContextMenu state={{ x: 100, y: 100, targetType: 'pane' }} onClose={vi.fn()} />);
    expect(screen.queryByRole('menuitem', { name: 'Duplizieren' })).not.toBeInTheDocument();
  });

  it('exposes valid menu roles, focuses the first item on open and target change, and supports arrow/Home/End navigation', () => {
    const { rerender } = render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
        onClose={vi.fn()}
      />
    );

    const menu = screen.getByRole('menu', { name: 'Kontextmenü der Arbeitsfläche' });
    const items = screen.getAllByRole('menuitem');
    expect(items).toHaveLength(11);
    expect(items[0]).toHaveFocus();
    expect(screen.queryByRole('menuitem', { name: 'Verschieben aktivieren' })).not.toBeInTheDocument();
    expect(screen.getByRole('separator')).toBeInTheDocument();

    // Headings inside role="menu" must be presentational so axe aria-required-children passes.
    expect(screen.getByText('Batterie')).toHaveAttribute('role', 'presentation');
    expect(screen.getByText('Fein verschieben')).toHaveAttribute('role', 'presentation');

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(screen.getByRole('menuitem', { name: 'Batterie nach links verschieben' })).toHaveFocus();

    // Auswahl aufheben is disabled when nothing is selected, so End focuses Ganzen Plan einpassen.
    fireEvent.keyDown(menu, { key: 'End' });
    expect(screen.getByRole('menuitem', { name: 'Ganzen Plan einpassen' })).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'Home' });
    expect(screen.getByRole('menuitem', { name: 'Batterie nach oben verschieben' })).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(screen.getByRole('menuitem', { name: 'Ganzen Plan einpassen' })).toHaveFocus();

    // Changing the context target refocuses the first enabled item of the updated menu (skipping disabled Einfügen).
    rerender(<CanvasContextMenu state={{ x: 200, y: 200, targetType: 'pane' }} onClose={vi.fn()} />);
    expect(screen.getByRole('menuitem', { name: 'Ganzen Plan einpassen' })).toHaveFocus();
  });

  it('handles Escape in capture phase before bubbling listeners and restores focus', () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'Knoten';
    document.body.appendChild(trigger);
    trigger.focus();

    const bubbleSpy = vi.fn();
    document.addEventListener('keydown', bubbleSpy);

    const onClose = vi.fn();
    try {
      render(
        <CanvasContextMenu
          state={{ x: 100, y: 100, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
          onClose={onClose}
        />
      );

      expect(screen.getByRole('menuitem', { name: 'Batterie nach oben verschieben' })).toHaveFocus();

      fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(bubbleSpy).not.toHaveBeenCalled();
      expect(trigger).toHaveFocus();
    } finally {
      document.removeEventListener('keydown', bubbleSpy);
      trigger.remove();
    }
  });

  it('does not restore focus behind the confirmation modal when deleting', () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'Knoten';
    document.body.appendChild(trigger);
    trigger.focus();

    const onClose = vi.fn();
    try {
      render(
        <CanvasContextMenu
          state={{ x: 100, y: 100, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
          onClose={onClose}
        />
      );

      fireEvent.click(screen.getByRole('menuitem', { name: 'Löschen' }));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(requestConfirmMock).toHaveBeenCalledTimes(1);
      expect(trigger).not.toHaveFocus();
    } finally {
      trigger.remove();
    }
  });

  it('closes immediately on outside pointerdown (touch or mouse) without closing on inside pointerdown', () => {
    const onClose = vi.fn();
    render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
        onClose={onClose}
      />
    );

    const menu = screen.getByRole('menu', { name: 'Kontextmenü der Arbeitsfläche' });
    fireEvent.pointerDown(menu, { pointerType: 'touch' });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.pointerDown(document.body, { pointerType: 'touch' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('clamps to measured menu bounds and enables vertical scrolling on short viewports', () => {
    const origWidth = window.innerWidth;
    const origHeight = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 480 });
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 232,
      height: 464,
      top: 0,
      left: 0,
      bottom: 464,
      right: 232,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    try {
      render(
        <CanvasContextMenu
          state={{ x: 300, y: 420, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
          onClose={vi.fn()}
        />
      );

      const menu = screen.getByRole('menu', { name: 'Kontextmenü der Arbeitsfläche' });
      expect(menu).toHaveClass('max-h-[calc(100dvh-16px)]', 'overflow-y-auto');
      // 360 - 232 - 8 = 120; 480 - 464 - 8 = 8
      expect(menu.style.left).toBe('120px');
      expect(menu.style.top).toBe('8px');
    } finally {
      rectSpy.mockRestore();
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origWidth });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origHeight });
    }
  });

  it('offers Verbindung umhängen for electric edges, focuses the edge, opens inspector, and dispatches endpoint focus event', () => {
    const onClose = vi.fn();
    const openSpy = vi.fn();
    window.addEventListener('planner-open-edge-endpoints', openSpy);
    try {
      render(
        <CanvasContextMenu
          state={{ x: 100, y: 100, targetType: 'edge', targetId: 'edge-42', label: 'Leitung' }}
          onClose={onClose}
        />
      );

      fireEvent.click(screen.getByRole('menuitem', { name: 'Verbindung umhängen' }));

      expect(store.focusElement).toHaveBeenCalledWith('edge-42', 'edge');
      expect(store.setInspectorOpen).toHaveBeenCalledWith(true);
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('planner-open-edge-endpoints', openSpy);
    }
  });

  it('hides Verbindung umhängen for nodes, panes, readOnlyShare, and single-line view', () => {
    const { rerender } = render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByRole('menuitem', { name: 'Verbindung umhängen' })).not.toBeInTheDocument();

    store.planView = 'single-line';
    rerender(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'edge', targetId: 'edge-42', label: 'Leitung' }}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByRole('menuitem', { name: 'Verbindung umhängen' })).not.toBeInTheDocument();

    store.planView = 'detail';
    store.readOnlyShare = true;
    rerender(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'edge', targetId: 'edge-42', label: 'Leitung' }}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByRole('menuitem', { name: 'Verbindung umhängen' })).not.toBeInTheDocument();
  });

  it('offers Verlauf zurücksetzen for editable electric detail-view edges with locked waypoints and resets to auto', () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'Kabel';
    document.body.appendChild(trigger);
    trigger.focus();

    store.edges = [
      {
        id: 'edge-locked',
        source: 'battery-1',
        target: 'bus-1',
        data: {
          edgeDomain: 'DC_12V',
          intent: 'locked',
          locked: true,
          lockedWaypoints: [
            { x: 100, y: 50 },
            { x: 100, y: 112 },
            { x: 300, y: 112 },
          ],
        },
      },
    ];

    const onClose = vi.fn();
    const feedbackSpy = vi.fn();
    window.addEventListener('planner-action-feedback', feedbackSpy);

    try {
      render(
        <CanvasContextMenu
          state={{ x: 100, y: 100, targetType: 'edge', targetId: 'edge-locked', label: 'Leitung' }}
          onClose={onClose}
        />
      );

      const items = screen.getAllByRole('menuitem').map((item) => item.textContent?.trim());
      expect(items.indexOf('Verlauf zurücksetzen')).toBe(items.indexOf('Verbindung umhängen') + 1);

      fireEvent.click(screen.getByRole('menuitem', { name: 'Verlauf zurücksetzen' }));

      expect(store.setEdgeIntent).toHaveBeenCalledWith('edge-locked', 'auto');
      expect(feedbackSpy).toHaveBeenCalledTimes(1);
      const event = feedbackSpy.mock.calls[0]?.[0] as CustomEvent<{ type: string; message: string }>;
      expect(event.detail).toEqual({ type: 'info', message: 'Kabelverlauf zurückgesetzt.' });
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(trigger).toHaveFocus();
    } finally {
      window.removeEventListener('planner-action-feedback', feedbackSpy);
      trigger.remove();
    }
  });

  it('hides Verlauf zurücksetzen without locked waypoints, in readOnlyShare, water mode, single-line view, or non-edge targets', () => {
    const lockedEdge: Edge = {
      id: 'edge-locked',
      source: 'battery-1',
      target: 'bus-1',
      data: {
        edgeDomain: 'DC_12V',
        intent: 'locked',
        locked: true,
        lockedWaypoints: [
          { x: 100, y: 50 },
          { x: 100, y: 112 },
        ],
      },
    };
    const unlockedEdge: Edge = {
      id: 'edge-unlocked',
      source: 'battery-1',
      target: 'bus-1',
      data: { edgeDomain: 'DC_12V', lockedWaypoints: [{ x: 100, y: 50 }] },
    };
    store.edges = [lockedEdge, unlockedEdge];

    const { rerender } = render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'edge', targetId: 'edge-unlocked', label: 'Leitung' }}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByRole('menuitem', { name: 'Verlauf zurücksetzen' })).not.toBeInTheDocument();

    store.readOnlyShare = true;
    rerender(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'edge', targetId: 'edge-locked', label: 'Leitung' }}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByRole('menuitem', { name: 'Verlauf zurücksetzen' })).not.toBeInTheDocument();

    store.readOnlyShare = false;
    store.viewMode = 'water';
    rerender(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'edge', targetId: 'edge-locked', label: 'Leitung' }}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByRole('menuitem', { name: 'Verlauf zurücksetzen' })).not.toBeInTheDocument();

    store.viewMode = 'electric';
    store.planView = 'single-line';
    rerender(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'edge', targetId: 'edge-locked', label: 'Leitung' }}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByRole('menuitem', { name: 'Verlauf zurücksetzen' })).not.toBeInTheDocument();

    store.planView = 'detail';
    rerender(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByRole('menuitem', { name: 'Verlauf zurücksetzen' })).not.toBeInTheDocument();
  });

  it('preserves multi-selection on Duplicate with count-aware labels and live-region feedback', () => {
    const nodeA: Node = {
      id: 'battery-1',
      type: 'battery',
      position: { x: 32, y: 48 },
      data: { label: 'Batterie' },
    };
    const nodeB: Node = {
      id: 'inverter-1',
      type: 'inverter',
      position: { x: 200, y: 48 },
      data: { label: 'Wechselrichter' },
    };
    store.nodes = [nodeA, nodeB];
    store.selectedNodes = [nodeA, nodeB];

    const onClose = vi.fn();
    render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
        onClose={onClose}
      />
    );

    expect(screen.getByText('2 Bauteile ausgewählt')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: '2 Bauteile kopieren' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: '2 Elemente löschen' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: '2 Bauteile duplizieren' }));

    expect(store.setSelectedNodes).not.toHaveBeenCalled();
    expect(store.duplicateSelected).toHaveBeenCalledTimes(1);
    expect(store.nodes).toHaveLength(4);
    expect(store.selectedNodes).toHaveLength(2);
    expect(store.setPlannerMessage).toHaveBeenCalledWith({
      type: 'info',
      message: '2 Bauteile dupliziert.',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('preserves multi-selection on Delete and prompts with plural confirmation via confirmDeleteSelection', async () => {
    const nodeA: Node = {
      id: 'battery-1',
      type: 'battery',
      position: { x: 32, y: 48 },
      data: { label: 'Batterie' },
    };
    const nodeB: Node = {
      id: 'inverter-1',
      type: 'inverter',
      position: { x: 200, y: 48 },
      data: { label: 'Wechselrichter' },
    };
    store.nodes = [nodeA, nodeB];
    store.selectedNodes = [nodeA, nodeB];
    requestConfirmMock.mockResolvedValueOnce(true);

    const onClose = vi.fn();
    render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
        onClose={onClose}
      />
    );

    fireEvent.click(screen.getByRole('menuitem', { name: '2 Elemente löschen' }));

    await waitFor(() => {
      expect(store.deleteSelected).toHaveBeenCalledTimes(1);
    });
    expect(store.setSelectedNodes).not.toHaveBeenCalled();
    expect(requestConfirmMock).toHaveBeenCalledTimes(1);
    expect(requestConfirmMock.mock.calls[0]?.[0]).toBe(
      '2 ausgewählte Elemente wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.'
    );
    expect(typeof requestConfirmMock.mock.calls[0]?.[1]?.returnFocusOnConfirm).toBe('function');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('nudges all selected nodes in electric and water domains when right-clicked node is multi-selected', () => {
    const nodeA: Node = {
      id: 'battery-1',
      type: 'battery',
      position: { x: 32, y: 48 },
      data: { label: 'Batterie' },
    };
    const nodeB: Node = {
      id: 'inverter-1',
      type: 'inverter',
      position: { x: 200, y: 80 },
      data: { label: 'Wechselrichter' },
    };
    store.nodes = [nodeA, nodeB];
    store.selectedNodes = [nodeA, nodeB];

    const { rerender } = render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('menuitem', { name: '2 Bauteile nach rechts verschieben' }));
    expect(store.onNodesChange).toHaveBeenCalledWith([
      { type: 'position', id: 'battery-1', position: { x: 48, y: 48 }, dragging: false },
      { type: 'position', id: 'inverter-1', position: { x: 216, y: 80 }, dragging: false },
    ]);

    const pump: Node = {
      id: 'pump-1',
      type: 'pump',
      position: { x: 64, y: 64 },
      data: { label: 'Pumpe' },
    };
    const tank: Node = {
      id: 'tank-1',
      type: 'freshWaterTank',
      position: { x: 128, y: 96 },
      data: { label: 'Frischwassertank' },
    };
    store.viewMode = 'water';
    store.waterNodes = [pump, tank];
    store.selectedNodes = [pump, tank];

    rerender(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'node', targetId: 'pump-1', label: 'Pumpe' }}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('menuitem', { name: '2 Bauteile nach unten verschieben' }));
    expect(store.onWaterNodesChange).toHaveBeenCalledWith([
      { type: 'position', id: 'pump-1', position: { x: 64, y: 80 }, dragging: false },
      { type: 'position', id: 'tank-1', position: { x: 128, y: 112 }, dragging: false },
    ]);
  });

  it('copies selected nodes to clipboard and enables Paste in both node and pane context menus', () => {
    const nodeA: Node = {
      id: 'battery-1',
      type: 'battery',
      position: { x: 32, y: 48 },
      data: { label: 'Batterie' },
    };
    const nodeB: Node = {
      id: 'inverter-1',
      type: 'inverter',
      position: { x: 200, y: 48 },
      data: { label: 'Wechselrichter' },
    };
    store.nodes = [nodeA, nodeB];
    store.selectedNodes = [nodeA, nodeB];

    const onClose = vi.fn();
    const { rerender } = render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
        onClose={onClose}
      />
    );

    const pasteBeforeCopy = screen.getByRole('menuitem', { name: 'Einfügen' });
    expect(pasteBeforeCopy).toBeDisabled();
    expect(pasteBeforeCopy).toHaveAttribute('aria-disabled', 'true');

    fireEvent.click(screen.getByRole('menuitem', { name: '2 Bauteile kopieren' }));
    expect(store.copySelected).toHaveBeenCalledTimes(1);
    expect(store.clipboardNodes).toHaveLength(2);
    expect(store.setPlannerMessage).toHaveBeenCalledWith({
      type: 'info',
      message: '2 Bauteile kopiert.',
    });

    // Re-render node menu with populated clipboard
    rerender(
      <CanvasContextMenu
        state={{ x: 120, y: 120, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
        onClose={onClose}
      />
    );
    const pasteInNodeMenu = screen.getByRole('menuitem', { name: 'Einfügen' });
    expect(pasteInNodeMenu).not.toBeDisabled();
    expect(pasteInNodeMenu).not.toHaveAttribute('aria-disabled');

    // Re-render pane menu and click Paste
    rerender(<CanvasContextMenu state={{ x: 220, y: 220, targetType: 'pane' }} onClose={onClose} />);
    const pasteInPaneMenu = screen.getByRole('menuitem', { name: 'Einfügen' });
    expect(pasteInPaneMenu).not.toBeDisabled();
    fireEvent.click(pasteInPaneMenu);

    expect(store.pasteClipboard).toHaveBeenCalledTimes(1);
    expect(store.setPlannerMessage).toHaveBeenCalledWith({
      type: 'info',
      message: '2 Bauteile eingefügt.',
    });
  });

  it('scopes actions to only the right-clicked unselected node while 2 other nodes are selected', async () => {
    const nodeA: Node = {
      id: 'battery-1',
      type: 'battery',
      position: { x: 32, y: 48 },
      data: { label: 'Batterie' },
    };
    const nodeB: Node = {
      id: 'inverter-1',
      type: 'inverter',
      position: { x: 200, y: 48 },
      data: { label: 'Wechselrichter' },
    };
    const nodeC: Node = {
      id: 'mppt-1',
      type: 'mppt',
      position: { x: 360, y: 48 },
      data: { label: 'Solarregler' },
    };
    store.nodes = [nodeA, nodeB, nodeC];
    store.selectedNodes = [nodeA, nodeB];

    render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'node', targetId: 'mppt-1', label: 'Solarregler' }}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText('Solarregler')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Duplizieren' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Kopieren' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Löschen' })).toBeInTheDocument();

    // Nudge moves only mppt-1
    fireEvent.click(screen.getByRole('menuitem', { name: 'Solarregler nach links verschieben' }));
    expect(store.onNodesChange).toHaveBeenCalledWith([
      { type: 'position', id: 'mppt-1', position: { x: 344, y: 48 }, dragging: false },
    ]);

    // Delete on unselected node prompts for 1 element and restores previous selection if canceled
    requestConfirmMock.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Löschen' }));
    await waitFor(() => {
      expect(requestConfirmMock).toHaveBeenCalledTimes(1);
    });
    expect(requestConfirmMock.mock.calls[0]?.[0]).toBe(
      '1 ausgewähltes Element wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.'
    );
    expect(typeof requestConfirmMock.mock.calls[0]?.[1]?.returnFocusOnConfirm).toBe('function');
    expect(store.deleteSelected).not.toHaveBeenCalled();
    expect(store.selectedNodes).toEqual([nodeA, nodeB]);
  });

  it('disables Fit View, Clear Selection, and Paste on an empty plan and skips them in keyboard navigation', () => {
    store.nodes = [];
    store.waterNodes = [];
    store.selectedNodes = [];
    store.selectedEdges = [];
    store.clipboardNodes = [];

    render(<CanvasContextMenu state={{ x: 100, y: 100, targetType: 'pane' }} onClose={vi.fn()} />);

    const pasteBtn = screen.getByRole('menuitem', { name: 'Einfügen' });
    const fitBtn = screen.getByRole('menuitem', { name: 'Ganzen Plan einpassen' });
    const clearBtn = screen.getByRole('menuitem', { name: 'Auswahl aufheben' });

    for (const btn of [pasteBtn, fitBtn, clearBtn]) {
      expect(btn).toBeDisabled();
      expect(btn).toHaveAttribute('aria-disabled', 'true');
      expect(btn).not.toHaveFocus();
    }
    expect(pasteBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.emptyClipboardReason);

    const menu = screen.getByRole('menu', { name: 'Kontextmenü der Arbeitsfläche' });
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(pasteBtn).not.toHaveFocus();
    expect(fitBtn).not.toHaveFocus();
    expect(clearBtn).not.toHaveFocus();
  });

  it('hides Paste and pane separator when readOnlyShare is true and explains disabled Paste for another domain', () => {
    store.nodes = [{ id: 'bat-1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } }];
    store.clipboardNodes = [
      { id: 'pump-1', type: 'pump', position: { x: 0, y: 0 }, data: { label: 'Pumpe' } },
    ];
    store.clipboardDomain = 'water';
    store.viewMode = 'electric';

    const { rerender } = render(
      <CanvasContextMenu state={{ x: 100, y: 100, targetType: 'pane' }} onClose={vi.fn()} />
    );

    const wrongDomainPaste = screen.getByRole('menuitem', { name: 'Einfügen' });
    expect(wrongDomainPaste).toBeDisabled();
    expect(wrongDomainPaste).toHaveAttribute('aria-disabled', 'true');
    expect(wrongDomainPaste).toHaveAttribute('title', PLANNER_DISABLED_COPY.emptyClipboardReason);
    expect(screen.getByRole('separator')).toBeInTheDocument();

    store.clipboardDomain = 'electric';
    store.readOnlyShare = true;
    rerender(<CanvasContextMenu state={{ x: 120, y: 120, targetType: 'pane' }} onClose={vi.fn()} />);

    expect(screen.queryByRole('menuitem', { name: 'Einfügen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Ganzen Plan einpassen' })).toHaveFocus();

    rerender(
      <CanvasContextMenu
        state={{ x: 120, y: 120, targetType: 'node', targetId: 'bat-1', label: 'Batterie' }}
        onClose={vi.fn()}
      />
    );

    expect(screen.queryByRole('menuitem', { name: 'Einfügen' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Ansehen und markieren' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Ganzen Plan einpassen' })).toBeInTheDocument();
  });

  it('hides duplicate, copy, paste, and delete on nodes and hides paste with its separator on pane in single-line view', () => {
    store.nodes = [
      { id: 'bat-1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
      { id: 'inv-1', type: 'inverter', position: { x: 300, y: 0 }, data: { label: 'WR' } },
    ];
    store.edges = [
      {
        id: 'e-plus',
        source: 'bat-1',
        sourceHandle: 'plus',
        target: 'inv-1',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-minus',
        source: 'bat-1',
        sourceHandle: 'minus',
        target: 'inv-1',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V' },
      },
    ];
    store.clipboardNodes = [store.nodes[0]!];
    store.clipboardDomain = 'electric';
    store.electricalRevision = 42;
    store.planView = 'single-line';

    const { rerender } = render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'edge', targetId: 'e-plus', label: 'Leitung' }}
        onClose={vi.fn()}
      />
    );

    expect(screen.queryByRole('menuitem', { name: /löschen/i })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Ansehen und markieren' })).toBeInTheDocument();

    rerender(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'node', targetId: 'bat-1', label: 'Batterie' }}
        onClose={vi.fn()}
      />
    );

    expect(screen.queryByRole('menuitem', { name: /duplizieren/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /kopieren/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Einfügen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /löschen/i })).not.toBeInTheDocument();

    rerender(<CanvasContextMenu state={{ x: 100, y: 100, targetType: 'pane' }} onClose={vi.fn()} />);

    expect(screen.queryByRole('menuitem', { name: 'Einfügen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Ganzen Plan einpassen' })).toHaveFocus();
  });

  it('sets tabIndex=-1 on all menuitems, supports 2D horizontal nudge arrows, and dismisses on Tab/Shift+Tab without restoring focus', () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'Knoten';
    document.body.appendChild(trigger);
    trigger.focus();

    const onClose = vi.fn();
    try {
      render(
        <CanvasContextMenu
          state={{ x: 100, y: 100, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
          onClose={onClose}
        />
      );

      const menu = screen.getByRole('menu', { name: 'Kontextmenü der Arbeitsfläche' });
      const items = screen.getAllByRole('menuitem');
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        expect(item).toHaveAttribute('tabindex', '-1');
      }

      const up = screen.getByRole('menuitem', { name: 'Batterie nach oben verschieben' });
      const left = screen.getByRole('menuitem', { name: 'Batterie nach links verschieben' });
      const right = screen.getByRole('menuitem', { name: 'Batterie nach rechts verschieben' });
      expect(up).toHaveFocus();

      fireEvent.keyDown(menu, { key: 'ArrowLeft' });
      expect(left).toHaveFocus();

      fireEvent.keyDown(menu, { key: 'ArrowRight' });
      expect(right).toHaveFocus();

      fireEvent.keyDown(menu, { key: 'ArrowLeft' });
      expect(left).toHaveFocus();

      const tabNotCanceled = fireEvent.keyDown(menu, { key: 'Tab' });
      expect(tabNotCanceled).toBe(true);
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(trigger).not.toHaveFocus();

      const shiftTabNotCanceled = fireEvent.keyDown(menu, { key: 'Tab', shiftKey: true });
      expect(shiftTabNotCanceled).toBe(true);
      expect(onClose).toHaveBeenCalledTimes(2);
      expect(trigger).not.toHaveFocus();
    } finally {
      trigger.remove();
    }
  });

  it('closes on blur outside the menu while tolerating Safari null-relatedTarget blur during inside pointer-down clicks', () => {
    const outsideButton = document.createElement('button');
    outsideButton.textContent = 'Außerhalb';
    document.body.appendChild(outsideButton);

    const onClose = vi.fn();
    try {
      render(
        <CanvasContextMenu
          state={{ x: 100, y: 100, targetType: 'node', targetId: 'battery-1', label: 'Batterie' }}
          onClose={onClose}
        />
      );

      const menu = screen.getByRole('menu', { name: 'Kontextmenü der Arbeitsfläche' });
      const nudgeRight = screen.getByRole('menuitem', { name: 'Batterie nach rechts verschieben' });

      // Moving focus inside the menu does not close it.
      fireEvent.blur(menu, { relatedTarget: nudgeRight });
      expect(onClose).not.toHaveBeenCalled();

      // Safari/WebKit button click: pointerDown inside -> blur with relatedTarget=null -> pointerUp -> click.
      fireEvent.pointerDown(nudgeRight);
      fireEvent.blur(menu, { relatedTarget: null });
      expect(onClose).not.toHaveBeenCalled();
      fireEvent.pointerUp(nudgeRight);
      fireEvent.click(nudgeRight);
      expect(store.onNodesChange).toHaveBeenCalledTimes(1);
      expect(onClose).not.toHaveBeenCalled();

      // Moving focus outside the menu closes it immediately.
      fireEvent.blur(menu, { relatedTarget: outsideButton });
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      outsideButton.remove();
    }
  });

  it('routes Auswahl aufheben in the pane menu through clearSelection', () => {
    store.selectedNodes = [store.nodes[0]!];
    const onClose = vi.fn();

    render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'pane', label: 'Arbeitsfläche' }}
        onClose={onClose}
      />
    );

    const clearButton = screen.getByRole('menuitem', { name: 'Auswahl aufheben' });
    expect(clearButton).toBeEnabled();
    fireEvent.click(clearButton);

    expect(store.clearSelection).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
