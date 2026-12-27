import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  focusFirstMenuItem,
  focusLastMenuItem,
  getAdjacentMenubarItem,
  getNextMenubarIndex,
  handleMenubarKeyDown,
  handleMenuKeyDown,
} from './menuKeyboard';

describe('menuKeyboard', () => {
  it('traverses menuitem, menuitemcheckbox, menuitemradio, and link items while skipping disabled and aria-disabled items', () => {
    const onClose = vi.fn();
    render(
      <div role="menu" aria-label="Testmenü" onKeyDown={(event) => handleMenuKeyDown(event, onClose)}>
        <button type="button" role="menuitem" disabled>
          Deaktiviert
        </button>
        <button type="button" role="menuitemcheckbox" aria-checked="true">
          Raster
        </button>
        <button type="button" role="menuitem" aria-disabled="true">
          Gesperrt
        </button>
        <button type="button" role="menuitemradio" aria-checked="false">
          Detail
        </button>
        <a href="/beispiele/" role="menuitem">
          Beispiele
        </a>
      </div>
    );

    const menu = screen.getByRole('menu', { name: 'Testmenü' });
    const checkbox = screen.getByRole('menuitemcheckbox', { name: 'Raster' });
    const radio = screen.getByRole('menuitemradio', { name: 'Detail' });
    const link = screen.getByRole('menuitem', { name: 'Beispiele' });

    focusFirstMenuItem(menu);
    expect(checkbox).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(radio).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(link).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(checkbox).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(link).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'Home' });
    expect(checkbox).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'End' });
    expect(link).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledWith(true);
  });

  it('starts from first item on ArrowDown and last item on ArrowUp when focus is not on an item', () => {
    render(
      <div role="menu" aria-label="Testmenü" onKeyDown={(event) => handleMenuKeyDown(event, vi.fn())}>
        <button type="button" role="menuitem">
          Eins
        </button>
        <button type="button" role="menuitem">
          Zwei
        </button>
      </div>
    );

    const menu = screen.getByRole('menu', { name: 'Testmenü' });
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(screen.getByRole('menuitem', { name: 'Eins' })).toHaveFocus();

    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(screen.getByRole('menuitem', { name: 'Zwei' })).toHaveFocus();
  });

  it('focuses the last enabled menu item with focusLastMenuItem while skipping disabled trailing items', () => {
    render(
      <div role="menu" aria-label="Testmenü">
        <button type="button" role="menuitem">
          Eins
        </button>
        <button type="button" role="menuitemcheckbox" aria-checked="false">
          Zwei
        </button>
        <button type="button" role="menuitem" disabled>
          Drei
        </button>
        <button type="button" role="menuitem" aria-disabled="true">
          Vier
        </button>
      </div>
    );

    const menu = screen.getByRole('menu', { name: 'Testmenü' });
    focusLastMenuItem(menu);
    expect(screen.getByRole('menuitemcheckbox', { name: 'Zwei' })).toHaveFocus();

    focusLastMenuItem(null);
    expect(screen.getByRole('menuitemcheckbox', { name: 'Zwei' })).toHaveFocus();
  });

  it('invokes optional horizontal navigation callbacks on ArrowLeft and ArrowRight in handleMenuKeyDown', () => {
    const onClose = vi.fn();
    const onArrowLeft = vi.fn();
    const onArrowRight = vi.fn();

    render(
      <div
        role="menu"
        aria-label="Testmenü"
        onKeyDown={(event) => handleMenuKeyDown(event, onClose, { onArrowLeft, onArrowRight })}
      >
        <button type="button" role="menuitem">
          Eins
        </button>
      </div>
    );

    const menu = screen.getByRole('menu', { name: 'Testmenü' });
    fireEvent.keyDown(menu, { key: 'ArrowLeft' });
    expect(onArrowLeft).toHaveBeenCalledTimes(1);
    expect(onArrowRight).not.toHaveBeenCalled();

    fireEvent.keyDown(menu, { key: 'ArrowRight' });
    expect(onArrowRight).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('computes wrapped indices and handles horizontal menubar navigation keys', () => {
    expect(getNextMenubarIndex(0, 0, 'ArrowRight')).toBe(-1);
    expect(getNextMenubarIndex(-1, 3, 'ArrowRight')).toBe(0);
    expect(getNextMenubarIndex(-1, 3, 'ArrowLeft')).toBe(2);
    expect(getNextMenubarIndex(2, 3, 'ArrowRight')).toBe(0);
    expect(getNextMenubarIndex(0, 3, 'ArrowLeft')).toBe(2);
    expect(getNextMenubarIndex(1, 3, 'Home')).toBe(0);
    expect(getNextMenubarIndex(1, 3, 'End')).toBe(2);

    const ids = ['projekte', 'datei', 'hilfe'] as const;
    expect(getAdjacentMenubarItem([], 'datei', 'next')).toBeUndefined();
    expect(getAdjacentMenubarItem(ids, 'hilfe', 'next')).toBe('projekte');
    expect(getAdjacentMenubarItem(ids, 'projekte', 'prev')).toBe('hilfe');

    const selected: string[] = [];
    render(
      <div role="menubar" aria-label="Testleiste">
        <button
          type="button"
          role="menuitem"
          onKeyDown={(event) => {
            handleMenubarKeyDown(event, ids, 'datei', (nextId) => selected.push(nextId));
          }}
        >
          Datei
        </button>
      </div>
    );

    const trigger = screen.getByRole('menuitem', { name: 'Datei' });
    fireEvent.keyDown(trigger, { key: 'ArrowRight' });
    fireEvent.keyDown(trigger, { key: 'ArrowLeft' });
    fireEvent.keyDown(trigger, { key: 'Home' });
    fireEvent.keyDown(trigger, { key: 'End' });
    fireEvent.keyDown(trigger, { key: 'Enter' });

    expect(selected).toEqual(['hilfe', 'projekte', 'projekte', 'hilfe']);
  });
});
