import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

  it('renders the shortcut list as a focusable region with inset focus ring', () => {
    render(<ShortcutOverlay open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Tastaturkürzel' });
    const scrollRegion = within(dialog).getByRole('region', { name: 'Liste der Tastaturkürzel' });

    expect(scrollRegion).toHaveAttribute('tabindex', '0');
    expect(scrollRegion).toHaveClass(
      'overflow-y-auto',
      'focus-visible:ring-2',
      'focus-visible:ring-ring',
      'focus-visible:outline-none',
      'focus-visible:ring-inset'
    );
  });

  it('cycles Tab and Shift+Tab focus between the close button and the scrollable region', async () => {
    render(<ShortcutOverlay open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Tastaturkürzel' });
    const closeButton = within(dialog).getByRole('button', { name: 'Tastaturkürzel schließen' });
    const scrollRegion = within(dialog).getByRole('region', { name: 'Liste der Tastaturkürzel' });

    await waitFor(() => {
      expect(closeButton).toHaveFocus();
    });

    // Tab from closeButton is not prevented by the focus trap so browser focus advances to scrollRegion.
    const tabFromClose = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    fireEvent(document, tabFromClose);
    expect(tabFromClose.defaultPrevented).toBe(false);

    // Shift+Tab from closeButton wraps to the last focusable element (scrollRegion).
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(scrollRegion).toHaveFocus();

    // Tab from scrollRegion wraps back to closeButton.
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(closeButton).toHaveFocus();
  });
});
