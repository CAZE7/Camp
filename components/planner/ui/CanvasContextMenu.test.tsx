import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Node } from '@xyflow/react';
import { CanvasContextMenu } from './CanvasContextMenu';

const store = vi.hoisted(() => ({
  nodes: [] as Node[],
  waterNodes: [] as Node[],
  viewMode: 'electric' as 'electric' | 'water',
  planView: 'detail' as 'detail' | 'single-line' | 'circuits',
  readOnlyShare: false,
  onNodesChange: vi.fn(),
  onWaterNodesChange: vi.fn(),
  focusElement: vi.fn(),
  setInspectorOpen: vi.fn(),
  setSelectedNodes: vi.fn(),
  setSelectedEdges: vi.fn(),
  deleteSelected: vi.fn(),
  duplicateSelected: vi.fn(),
}));

const requestConfirmMock = vi.hoisted(() => vi.fn<() => Promise<boolean>>());

vi.mock('../../../store/usePlannerStore', () => ({
  usePlannerStore: { getState: () => store },
}));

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
    store.waterNodes = [];
    store.viewMode = 'electric';
    store.planView = 'detail';
    store.readOnlyShare = false;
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
    expect(items).toHaveLength(9);
    expect(items[0]).toHaveFocus();
    expect(screen.queryByRole('menuitem', { name: 'Verschieben aktivieren' })).not.toBeInTheDocument();
    expect(screen.getByRole('separator')).toBeInTheDocument();

    // Headings inside role="menu" must be presentational so axe aria-required-children passes.
    expect(screen.getByText('Batterie')).toHaveAttribute('role', 'presentation');
    expect(screen.getByText('Fein verschieben')).toHaveAttribute('role', 'presentation');

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(screen.getByRole('menuitem', { name: 'Batterie nach links verschieben' })).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'End' });
    expect(screen.getByRole('menuitem', { name: 'Auswahl aufheben' })).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'Home' });
    expect(screen.getByRole('menuitem', { name: 'Batterie nach oben verschieben' })).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(screen.getByRole('menuitem', { name: 'Auswahl aufheben' })).toHaveFocus();

    // Changing the context target refocuses the first item of the updated menu.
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

  it('shows bundled conductor count in menu item and delete confirmation in single-line view', () => {
    store.nodes = [
      { id: 'bat-1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
      { id: 'inv-1', type: 'inverter', position: { x: 300, y: 0 }, data: { label: 'WR' } },
    ];
    (store as Record<string, unknown>).edges = [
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
    (store as Record<string, unknown>).electricalRevision = 42;
    store.planView = 'single-line';
    requestConfirmMock.mockResolvedValueOnce(false);

    render(
      <CanvasContextMenu
        state={{ x: 100, y: 100, targetType: 'edge', targetId: 'e-plus', label: 'Leitung' }}
        onClose={vi.fn()}
      />
    );

    const deleteItem = screen.getByRole('menuitem', { name: 'Bündel löschen (2 Leiter)' });
    expect(deleteItem).toBeInTheDocument();
    fireEvent.click(deleteItem);

    expect(requestConfirmMock).toHaveBeenCalledWith(
      'Dieses Leitungsbündel (2 Leiter) wirklich löschen? Alle gebündelten Leiter werden gemeinsam entfernt. Du kannst die Aktion anschließend mit Rückgängig wiederherstellen.'
    );
  });
});
