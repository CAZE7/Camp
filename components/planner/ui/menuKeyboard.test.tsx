import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { focusFirstMenuItem, handleMenuKeyDown } from './menuKeyboard';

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
});
