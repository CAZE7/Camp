import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { ShortcutOverlay } from './ShortcutOverlay';

describe('ShortcutOverlay', () => {
  // B-19 (QA-Bericht): „Hilfe → Tastaturkürzel“ öffnete nichts.
  it('opens when the menu dispatches open-shortcut-overlay (B-19)', () => {
    render(<ShortcutOverlay />);
    expect(screen.queryByRole('dialog', { name: 'Tastaturkürzel' })).not.toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new CustomEvent('open-shortcut-overlay'));
    });

    expect(screen.getByRole('dialog', { name: 'Tastaturkürzel' })).toBeInTheDocument();
  });

  it('ignores bare ? and toggles with Ctrl + / or Cmd + /, closing with Escape', () => {
    render(<ShortcutOverlay />);
    fireEvent.keyDown(window, { key: '?' });
    expect(screen.queryByRole('dialog', { name: 'Tastaturkürzel' })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: '/', ctrlKey: true, altKey: true });
    expect(screen.queryByRole('dialog', { name: 'Tastaturkürzel' })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: '/', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: 'Tastaturkürzel' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: '?', ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole('dialog', { name: 'Tastaturkürzel' })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: '/', metaKey: true });
    expect(screen.getByRole('dialog', { name: 'Tastaturkürzel' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Tastaturkürzel' })).not.toBeInTheDocument();
  });

  it('ignores Ctrl + / when another dialog is already open', () => {
    render(<ShortcutOverlay />);
    const otherDialog = document.createElement('div');
    otherDialog.setAttribute('role', 'dialog');
    document.body.appendChild(otherDialog);
    try {
      fireEvent.keyDown(window, { key: '/', ctrlKey: true });
      expect(screen.queryByRole('dialog', { name: 'Tastaturkürzel' })).not.toBeInTheDocument();
    } finally {
      otherDialog.remove();
    }
  });

  it('renders alternative chords including Strg + Shift + Z and Backspace', () => {
    render(<ShortcutOverlay open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Tastaturkürzel' });
    expect(within(dialog).getByRole('button', { name: 'Tastaturkürzel schließen' })).toBeInTheDocument();
    const kbds = Array.from(dialog.querySelectorAll('kbd')).map((el) => el.textContent);
    expect(kbds).toContain('Shift');
    expect(kbds).toContain('Z');
    expect(kbds).toContain('Backspace');
    expect(within(dialog).getByText('Wiederholen')).toBeInTheDocument();
    expect(within(dialog).getByText('Löschbestätigung öffnen')).toBeInTheDocument();
  });

  it('uses AccessibleDialog stack so Escape closes only the topmost dialog', () => {
    const closeOuter = vi.fn();
    const closeShortcut = vi.fn();
    render(
      <>
        <AccessibleDialog open onClose={closeOuter} title="Äußerer Dialog">
          <p>Inhalt</p>
        </AccessibleDialog>
        <ShortcutOverlay open onClose={closeShortcut} />
      </>
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(closeShortcut).toHaveBeenCalledTimes(1);
    expect(closeOuter).not.toHaveBeenCalled();
  });
});
