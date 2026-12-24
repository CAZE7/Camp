import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Node } from '@xyflow/react';
import { CanvasContextMenu } from './CanvasContextMenu';

const store = vi.hoisted(() => ({
  nodes: [] as Node[],
  waterNodes: [] as Node[],
  onNodesChange: vi.fn(),
  onWaterNodesChange: vi.fn(),
  focusElement: vi.fn(),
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
    expect(items).toHaveLength(10);
    expect(items[0]).toHaveFocus();
    expect(screen.getByRole('separator')).toBeInTheDocument();

    // Headings inside role="menu" must be presentational so axe aria-required-children passes.
    expect(screen.getByText('Batterie')).toHaveAttribute('role', 'presentation');
    expect(screen.getByText('Fein verschieben')).toHaveAttribute('role', 'presentation');

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(screen.getByRole('menuitem', { name: 'Batterie nach oben verschieben' })).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'End' });
    expect(screen.getByRole('menuitem', { name: 'Auswahl aufheben' })).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'Home' });
    expect(screen.getByRole('menuitem', { name: 'Verschieben aktivieren' })).toHaveFocus();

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

      expect(screen.getByRole('menuitem', { name: 'Verschieben aktivieren' })).toHaveFocus();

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
});
