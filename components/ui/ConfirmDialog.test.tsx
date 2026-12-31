import { useRef, useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AccessibleDialog } from './AccessibleDialog';
import { ConfirmDialogHost, requestConfirm } from './ConfirmDialog';

/**
 * Nachtest 2026-10-16 / PR #536 B-23: Rückfragen laufen als In-App-Dialog
 * (`AccessibleDialog`), nicht als natives `window.confirm` — sonst
 * blockiert die Browser-Rückfrage u. a. das Schließen des Assistenten.
 */
describe('ConfirmDialog (keine nativen Browser-Dialoge)', () => {
  it('resolves true on „Fortfahren“ and renders in-app', async () => {
    render(<ConfirmDialogHost />);
    let answer: Promise<boolean> | undefined;
    act(() => {
      answer = requestConfirm('Plan ersetzen?');
    });

    expect(screen.getByRole('dialog', { name: 'Bitte bestätigen' })).toBeInTheDocument();
    expect(screen.getByText('Plan ersetzen?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fortfahren' }));

    await expect(answer).resolves.toBe(true);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('resolves false on „Abbrechen“ and on Escape', async () => {
    render(<ConfirmDialogHost />);
    let first: Promise<boolean> | undefined;
    act(() => {
      first = requestConfirm('Erste Frage');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await expect(first).resolves.toBe(false);

    let second: Promise<boolean> | undefined;
    act(() => {
      second = requestConfirm('Zweite Frage');
    });
    fireEvent.keyDown(document, { key: 'Escape' });
    await expect(second).resolves.toBe(false);
  });

  it('a newer request declines the one still open', async () => {
    render(<ConfirmDialogHost />);
    let older: Promise<boolean> | undefined;
    let newer: Promise<boolean> | undefined;
    act(() => {
      older = requestConfirm('Alt');
      newer = requestConfirm('Neu');
    });
    await expect(older).resolves.toBe(false);
    expect(screen.getByText('Neu')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fortfahren' }));
    await expect(newer).resolves.toBe(true);
  });

  it('moves focus to returnFocusOnConfirm on confirm when trigger unmounts and returns to trigger on cancel', async () => {
    function ConfirmFocusHarness() {
      const [mounted, setMounted] = useState(true);
      const fallbackRef = useRef<HTMLButtonElement>(null);

      return (
        <div>
          {mounted && (
            <button
              type="button"
              onClick={() => {
                void requestConfirm('Element löschen?', {
                  returnFocusOnConfirm: () => fallbackRef.current,
                }).then((ok) => {
                  if (ok) setMounted(false);
                });
              }}
            >
              Element löschen
            </button>
          )}
          <button ref={fallbackRef} type="button">
            Fallback-Ziel
          </button>
          <ConfirmDialogHost />
        </div>
      );
    }

    render(<ConfirmFocusHarness />);
    const trigger = screen.getByRole('button', { name: 'Element löschen' });
    const fallback = screen.getByRole('button', { name: 'Fallback-Ziel' });

    // Cancel keeps focus on original trigger
    trigger.focus();
    fireEvent.click(trigger);
    expect(await screen.findByRole('dialog', { name: 'Bitte bestätigen' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();

    // Escape keeps focus on original trigger
    fireEvent.click(trigger);
    expect(await screen.findByRole('dialog', { name: 'Bitte bestätigen' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();

    // Confirm unmounts trigger and moves focus to fallback target
    fireEvent.click(trigger);
    expect(await screen.findByRole('dialog', { name: 'Bitte bestätigen' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Element löschen' })).not.toBeInTheDocument();
      expect(fallback).toHaveFocus();
    });
  });

  it('keeps focus inside a parent AccessibleDialog when ConfirmDialog confirms an action that unmounts the trigger', async () => {
    function NestedConfirmHarness() {
      const [rowMounted, setRowMounted] = useState(true);

      return (
        <>
          <main id="main" tabIndex={-1}>
            <button type="button">Hintergrund</button>
          </main>
          <AccessibleDialog open onClose={() => {}} title="Übergeordnetes Modal">
            <button type="button">Überlebende Modal-Aktion</button>
            {rowMounted && (
              <button
                type="button"
                onClick={() => {
                  void requestConfirm('Zeile entfernen?').then((ok) => {
                    if (ok) setRowMounted(false);
                  });
                }}
              >
                Zeile löschen
              </button>
            )}
          </AccessibleDialog>
          <ConfirmDialogHost />
        </>
      );
    }

    render(<NestedConfirmHarness />);
    const parentDialog = screen.getByRole('dialog', { name: 'Übergeordnetes Modal' });
    const rowDelete = screen.getByRole('button', { name: 'Zeile löschen' });
    rowDelete.focus();
    fireEvent.click(rowDelete);

    expect(await screen.findByRole('dialog', { name: 'Bitte bestätigen' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Zeile löschen' })).not.toBeInTheDocument();
      expect(parentDialog.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(document.body);
    });
  });

  it('defers post-confirm rAF until after the confirm promise microtask so slow unmounts do not skip fallback focus', async () => {
    const order: string[] = [];
    const originalRaf = window.requestAnimationFrame.bind(window);

    function DeferredConfirmHarness() {
      const [mounted, setMounted] = useState(true);
      const fallbackRef = useRef<HTMLButtonElement>(null);

      return (
        <div>
          {mounted && (
            <button
              type="button"
              onClick={() => {
                void requestConfirm('Element löschen?', {
                  returnFocusOnConfirm: () => fallbackRef.current,
                }).then((ok) => {
                  order.push('confirm-then');
                  if (ok) setMounted(false);
                });
              }}
            >
              Element löschen
            </button>
          )}
          <button ref={fallbackRef} type="button">
            Fallback-Ziel
          </button>
          <ConfirmDialogHost />
        </div>
      );
    }

    render(<DeferredConfirmHarness />);
    const trigger = screen.getByRole('button', { name: 'Element löschen' });
    const fallback = screen.getByRole('button', { name: 'Fallback-Ziel' });
    trigger.focus();
    fireEvent.click(trigger);

    expect(await screen.findByRole('dialog', { name: 'Bitte bestätigen' })).toBeInTheDocument();

    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      order.push('rAF-scheduled');
      return originalRaf(callback);
    });
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Fortfahren' }));
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: 'Element löschen' })).not.toBeInTheDocument();
        expect(fallback).toHaveFocus();
      });
    } finally {
      rafSpy.mockRestore();
    }

    expect(order.indexOf('confirm-then')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('rAF-scheduled')).toBeGreaterThan(order.indexOf('confirm-then'));
  });

  it('restores fallback focus on a follow-up frame when the first post-confirm rAF fires before the trigger unmount commits', async () => {
    function DelayedUnmountConfirmHarness() {
      const [mounted, setMounted] = useState(true);
      const fallbackRef = useRef<HTMLButtonElement>(null);

      return (
        <div>
          {mounted && (
            <button
              type="button"
              onClick={() => {
                void requestConfirm('Element löschen?', {
                  returnFocusOnConfirm: () => fallbackRef.current,
                }).then((ok) => {
                  if (ok) {
                    window.requestAnimationFrame(() => setMounted(false));
                  }
                });
              }}
            >
              Element löschen
            </button>
          )}
          <button ref={fallbackRef} type="button">
            Fallback-Ziel
          </button>
          <ConfirmDialogHost />
        </div>
      );
    }

    render(<DelayedUnmountConfirmHarness />);
    const trigger = screen.getByRole('button', { name: 'Element löschen' });
    const fallback = screen.getByRole('button', { name: 'Fallback-Ziel' });
    trigger.focus();
    fireEvent.click(trigger);

    expect(await screen.findByRole('dialog', { name: 'Bitte bestätigen' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Element löschen' })).not.toBeInTheDocument();
      expect(fallback).toHaveFocus();
    });
  });
});
