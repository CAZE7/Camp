import { useEffect, useRef, useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AccessibleDialog, getDialogOpenSnapshot, subscribeDialogOpen } from './AccessibleDialog';

function renderDialog(onClose = vi.fn()) {
  render(
    <AccessibleDialog open onClose={onClose} title="Testdialog" description="Beschreibung">
      <button type="button">Erste Aktion</button>
      <button type="button">Letzte Aktion</button>
    </AccessibleDialog>
  );
  return onClose;
}

describe('AccessibleDialog', () => {
  it('exposes modal dialog semantics and labels', () => {
    renderDialog();
    const dialog = screen.getByRole('dialog', { name: 'Testdialog' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByText('Beschreibung')).toBeInTheDocument();
  });

  it('supports a custom closeLabel for the header close button', () => {
    const onClose = vi.fn();
    render(
      <AccessibleDialog open onClose={onClose} title="Tastaturkürzel" closeLabel="Tastaturkürzel schließen">
        <p>Inhalt</p>
      </AccessibleDialog>
    );
    const closeButton = screen.getByRole('button', { name: 'Tastaturkürzel schließen' });
    fireEvent.click(closeButton);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape', () => {
    const onClose = renderDialog();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps tab focus inside the dialog', () => {
    renderDialog();
    const first = screen.getByRole('button', { name: 'Dialog schließen' });
    const last = screen.getByRole('button', { name: 'Letzte Aktion' });
    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(first).toHaveFocus();
  });

  it('wraps Shift+Tab from the dialog container to the last focusable element', () => {
    renderDialog();
    const dialog = screen.getByRole('dialog', { name: 'Testdialog' });
    const last = screen.getByRole('button', { name: 'Letzte Aktion' });
    dialog.focus();
    expect(dialog).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
  });

  it('wraps Tab and Shift+Tab from outside focus back into the dialog', () => {
    render(
      <div>
        <button type="button">Hintergrund</button>
        <AccessibleDialog open onClose={vi.fn()} title="Testdialog">
          <button type="button">Erste Aktion</button>
          <button type="button">Letzte Aktion</button>
        </AccessibleDialog>
      </div>
    );

    const first = screen.getByRole('button', { name: 'Dialog schließen' });
    const last = screen.getByRole('button', { name: 'Letzte Aktion' });

    document.body.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(first).toHaveFocus();

    document.body.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
  });

  it('skips hidden, aria-hidden, inert, disabled, and type=hidden elements', () => {
    render(
      <AccessibleDialog open onClose={vi.fn()} title="Filtertest" showClose={false}>
        <input type="hidden" value="secret" />
        <button type="button" hidden>
          Versteckt per hidden
        </button>
        <button type="button" style={{ display: 'none' }}>
          Versteckt per CSS
        </button>
        <button type="button" aria-hidden="true">
          Versteckt per aria-hidden
        </button>
        <button type="button" disabled>
          Deaktiviert
        </button>
        <button type="button">Sichtbar Eins</button>
        <button type="button">Sichtbar Zwei</button>
        <div inert>
          <button type="button">Inert Knopf</button>
        </div>
      </AccessibleDialog>
    );

    const dialog = screen.getByRole('dialog', { name: 'Filtertest' });
    const firstVisible = screen.getByRole('button', { name: 'Sichtbar Eins' });
    const lastVisible = screen.getByRole('button', { name: 'Sichtbar Zwei' });

    dialog.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(lastVisible).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab' });
    expect(firstVisible).toHaveFocus();
  });

  it('marks background siblings inert while open and handles nested dialogs', () => {
    function NestedHarness() {
      const [outerOpen, setOuterOpen] = useState(true);
      const [innerOpen, setInnerOpen] = useState(false);
      return (
        <>
          <main data-testid="app-background">
            <button type="button">Hintergrund-Aktion</button>
          </main>
          <AccessibleDialog open={outerOpen} onClose={() => setOuterOpen(false)} title="Äußerer Dialog">
            <button type="button" onClick={() => setInnerOpen(true)}>
              Rückfrage öffnen
            </button>
          </AccessibleDialog>
          <AccessibleDialog open={innerOpen} onClose={() => setInnerOpen(false)} title="Innerer Dialog">
            <button type="button">Bestätigen</button>
          </AccessibleDialog>
        </>
      );
    }

    render(<NestedHarness />);
    const bgRoot = screen.getByTestId('app-background').parentElement!;
    const outerBackdrop = screen.getByRole('dialog', { name: 'Äußerer Dialog' }).parentElement!;

    expect(bgRoot).toHaveAttribute('inert');
    expect(outerBackdrop).not.toHaveAttribute('inert');

    fireEvent.click(screen.getByRole('button', { name: 'Rückfrage öffnen' }));
    expect(screen.getByRole('dialog', { name: 'Innerer Dialog' })).toBeInTheDocument();
    expect(outerBackdrop).toHaveAttribute('inert');
    expect(bgRoot).toHaveAttribute('inert');

    // Escape closes only the topmost dialog and un-inerts the lower dialog
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Innerer Dialog' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Äußerer Dialog' })).toBeInTheDocument();
    expect(outerBackdrop).not.toHaveAttribute('inert');
    expect(bgRoot).toHaveAttribute('inert');

    // Closing the last dialog removes inert from the background
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Äußerer Dialog' })).not.toBeInTheDocument();
    expect(bgRoot).not.toHaveAttribute('inert');
  });

  it('restores focus via returnFocusRef fallback when the trigger remounts on close', async () => {
    function RemountingTriggerHarness() {
      const [open, setOpen] = useState(false);
      const triggerRef = useRef<HTMLButtonElement>(null);
      return (
        <div>
          {!open && (
            <button ref={triggerRef} type="button" onClick={() => setOpen(true)}>
              Auslöser
            </button>
          )}
          <AccessibleDialog
            open={open}
            onClose={() => setOpen(false)}
            title="Blatt"
            returnFocusRef={triggerRef}
          >
            <button type="button">Inhalt</button>
          </AccessibleDialog>
        </div>
      );
    }

    render(<RemountingTriggerHarness />);
    const trigger = screen.getByRole('button', { name: 'Auslöser' });
    trigger.focus();
    fireEvent.click(trigger);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Dialog schließen' })).toHaveFocus();
    });

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Auslöser' })).toHaveFocus();
  });

  it('includes details > summary:first-of-type in the Tab and Shift+Tab focus trap', () => {
    render(
      <AccessibleDialog open onClose={vi.fn()} title="Details-Dialog">
        <details>
          <summary>Technische Details</summary>
          <p>Nachweis-Daten</p>
        </details>
      </AccessibleDialog>
    );

    const closeButton = screen.getByRole('button', { name: 'Dialog schließen' });
    const summary = screen.getByText('Technische Details');

    closeButton.focus();
    expect(closeButton).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(summary).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab' });
    expect(closeButton).toHaveFocus();
  });

  it('notifies dialog-open subscribers across nested, inline, and custom-portal dialogs', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeDialogOpen(listener);
    const customPortal = document.createElement('div');
    customPortal.className = 'planner-shell';
    document.body.appendChild(customPortal);

    try {
      expect(getDialogOpenSnapshot()).toBe(false);

      function MultiDialogHarness() {
        const [portalOpen, setPortalOpen] = useState(false);
        const [inlineOpen, setInlineOpen] = useState(false);
        return (
          <div>
            <button type="button" onClick={() => setPortalOpen((value) => !value)}>
              Portal umschalten
            </button>
            <button type="button" onClick={() => setInlineOpen((value) => !value)}>
              Inline umschalten
            </button>
            <AccessibleDialog
              open={portalOpen}
              onClose={() => setPortalOpen(false)}
              title="Warnzentrale"
              portalContainer={customPortal}
            >
              <p>Portal-Inhalt</p>
            </AccessibleDialog>
            <AccessibleDialog
              open={inlineOpen}
              onClose={() => setInlineOpen(false)}
              title="Experten-Panel"
              portalContainer={null}
            >
              <p>Inline-Inhalt</p>
            </AccessibleDialog>
          </div>
        );
      }

      const { unmount } = render(<MultiDialogHarness />);
      expect(getDialogOpenSnapshot()).toBe(false);

      fireEvent.click(screen.getByRole('button', { name: 'Portal umschalten' }));
      expect(getDialogOpenSnapshot()).toBe(true);
      expect(listener).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole('button', { name: 'Inline umschalten' }));
      expect(getDialogOpenSnapshot()).toBe(true);
      expect(listener).toHaveBeenCalledTimes(2);

      // Closing one dialog while another remains open keeps snapshot true
      fireEvent.click(screen.getByRole('button', { name: 'Inline umschalten' }));
      expect(getDialogOpenSnapshot()).toBe(true);
      expect(listener).toHaveBeenCalledTimes(3);

      // Closing the last dialog resets snapshot to false
      fireEvent.click(screen.getByRole('button', { name: 'Portal umschalten' }));
      expect(getDialogOpenSnapshot()).toBe(false);
      expect(listener).toHaveBeenCalledTimes(4);

      unmount();
    } finally {
      unsubscribe();
      customPortal.remove();
    }
  });

  it('restores focus via resolveReturnFocus when the original trigger unmounts on close', async () => {
    function FallbackResolverHarness() {
      const [open, setOpen] = useState(false);
      const [triggerMounted, setTriggerMounted] = useState(true);
      const fallbackRef = useRef<HTMLButtonElement>(null);

      return (
        <div>
          {triggerMounted && (
            <button type="button" onClick={() => setOpen(true)}>
              Löschen-Auslöser
            </button>
          )}
          <button ref={fallbackRef} type="button">
            Überlebende Aktion
          </button>
          <AccessibleDialog
            open={open}
            onClose={() => {
              setTriggerMounted(false);
              setOpen(false);
            }}
            resolveReturnFocus={() => fallbackRef.current}
            title="Löschdialog"
          >
            <button type="button">Bestätigen</button>
          </AccessibleDialog>
        </div>
      );
    }

    render(<FallbackResolverHarness />);
    const trigger = screen.getByRole('button', { name: 'Löschen-Auslöser' });
    trigger.focus();
    fireEvent.click(trigger);

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Löschdialog' })).toBeInTheDocument();
    });

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Überlebende Aktion' })).toHaveFocus();
    });
  });

  it('keeps focus inside the parent dialog in openDialogStack when a nested dialog closes after its trigger unmounts', async () => {
    function NestedUnmountHarness() {
      const [outerOpen, setOuterOpen] = useState(true);
      const [innerOpen, setInnerOpen] = useState(false);
      const [rowMounted, setRowMounted] = useState(true);

      return (
        <>
          <main id="main" tabIndex={-1} data-testid="app-background">
            <button type="button">Hintergrund</button>
          </main>
          <AccessibleDialog open={outerOpen} onClose={() => setOuterOpen(false)} title="Äußeres Modal">
            <button type="button">Neues Element</button>
            {rowMounted && (
              <button type="button" onClick={() => setInnerOpen(true)}>
                Eintrag löschen
              </button>
            )}
          </AccessibleDialog>
          <AccessibleDialog
            open={innerOpen}
            onClose={() => {
              setRowMounted(false);
              setInnerOpen(false);
            }}
            title="Innerer Bestätigungsdialog"
            showClose={false}
          >
            <button
              type="button"
              onClick={() => {
                setRowMounted(false);
                setInnerOpen(false);
              }}
            >
              Fortfahren
            </button>
          </AccessibleDialog>
        </>
      );
    }

    render(<NestedUnmountHarness />);
    const bgRoot = screen.getByTestId('app-background').parentElement!;
    const outerDialog = screen.getByRole('dialog', { name: 'Äußeres Modal' });
    const rowDeleteButton = screen.getByRole('button', { name: 'Eintrag löschen' });
    rowDeleteButton.focus();
    fireEvent.click(rowDeleteButton);

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Innerer Bestätigungsdialog' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Innerer Bestätigungsdialog' })).not.toBeInTheDocument();
      expect(outerDialog.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(document.body);
    });
    expect(bgRoot).toHaveAttribute('inert');
  });

  it('falls back to main#main when trigger and custom fallbacks are unavailable', async () => {
    function MainFallbackHarness() {
      const [open, setOpen] = useState(false);
      const [triggerMounted, setTriggerMounted] = useState(true);

      return (
        <main id="main" tabIndex={-1}>
          {triggerMounted && (
            <button type="button" onClick={() => setOpen(true)}>
              Einziger Auslöser
            </button>
          )}
          <AccessibleDialog
            open={open}
            onClose={() => {
              setTriggerMounted(false);
              setOpen(false);
            }}
            title="Hinweisdialog"
          >
            <button type="button">OK</button>
          </AccessibleDialog>
        </main>
      );
    }

    render(<MainFallbackHarness />);
    const trigger = screen.getByRole('button', { name: 'Einziger Auslöser' });
    trigger.focus();
    fireEvent.click(trigger);

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Hinweisdialog' })).toBeInTheDocument();
    });

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(document.querySelector('main#main')).toHaveFocus();
    });
  });

  it('restores focus to a remounting returnFocusRef trigger on the next animation frame even when main#main is present', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });

    function RemountingUnmountedDialogHarness() {
      const [open, setOpen] = useState(false);
      const [showTrigger, setShowTrigger] = useState(true);
      const triggerRef = useRef<HTMLButtonElement>(null);

      useEffect(() => {
        if (!open) {
          setShowTrigger(true);
        }
      }, [open]);

      return (
        <main id="main" tabIndex={-1}>
          {showTrigger && (
            <button
              ref={triggerRef}
              type="button"
              onClick={() => {
                setShowTrigger(false);
                setOpen(true);
              }}
            >
              Hilfe &amp; Fachwissen
            </button>
          )}
          {open && (
            <AccessibleDialog
              open
              onClose={() => setOpen(false)}
              title="Fachwissen"
              returnFocusRef={triggerRef}
            >
              <button type="button">Inhalt</button>
            </AccessibleDialog>
          )}
        </main>
      );
    }

    try {
      render(<RemountingUnmountedDialogHarness />);
      const trigger = screen.getByRole('button', { name: 'Hilfe & Fachwissen' });
      trigger.focus();
      fireEvent.click(trigger);

      expect(screen.getByRole('dialog', { name: 'Fachwissen' })).toBeInTheDocument();
      // Flush the dialog-open initial focus rAF.
      act(() => {
        rafCallbacks.splice(0).forEach((callback) => callback(0));
      });
      expect(screen.getByRole('button', { name: 'Dialog schließen' })).toHaveFocus();

      // Close via Escape: dialog unmounts while triggerRef.current is still null during cleanup,
      // then the trigger remounts before the next animation frame.
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog', { name: 'Fachwissen' })).not.toBeInTheDocument();
      expect(document.querySelector('main#main')).not.toHaveFocus();
      expect(rafCallbacks.length).toBeGreaterThan(0);

      act(() => {
        rafCallbacks.splice(0).forEach((callback) => callback(16));
      });

      expect(screen.getByRole('button', { name: 'Hilfe & Fachwissen' })).toHaveFocus();
    } finally {
      rafSpy.mockRestore();
    }
  });

  it('does not snap focus back to the old trigger or main#main if another focusable button is focused before the next animation frame', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });

    function ImmediateOtherFocusHarness() {
      const [open, setOpen] = useState(false);
      const [showTrigger, setShowTrigger] = useState(true);
      const triggerRef = useRef<HTMLButtonElement>(null);

      useEffect(() => {
        if (!open) {
          setShowTrigger(true);
        }
      }, [open]);

      return (
        <main id="main" tabIndex={-1}>
          {showTrigger && (
            <button
              ref={triggerRef}
              type="button"
              onClick={() => {
                setShowTrigger(false);
                setOpen(true);
              }}
            >
              Alter Auslöser
            </button>
          )}
          <button type="button">Andere Aktion</button>
          {open && (
            <AccessibleDialog
              open
              onClose={() => setOpen(false)}
              title="Schließender Dialog"
              returnFocusRef={triggerRef}
            >
              <button type="button">Inhalt</button>
            </AccessibleDialog>
          )}
        </main>
      );
    }

    try {
      render(<ImmediateOtherFocusHarness />);
      const trigger = screen.getByRole('button', { name: 'Alter Auslöser' });
      const otherButton = screen.getByRole('button', { name: 'Andere Aktion' });
      trigger.focus();
      fireEvent.click(trigger);

      act(() => {
        rafCallbacks.splice(0).forEach((callback) => callback(0));
      });

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(rafCallbacks.length).toBeGreaterThan(0);

      // User immediately clicks/focuses another interactive control before the next frame.
      otherButton.focus();
      expect(otherButton).toHaveFocus();

      act(() => {
        rafCallbacks.splice(0).forEach((callback) => callback(16));
      });

      expect(otherButton).toHaveFocus();
    } finally {
      rafSpy.mockRestore();
    }
  });

  it('aborts pending next-frame focus restoration when another dialog opens before the frame runs', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });

    function SequentialDialogsHarness() {
      const [firstOpen, setFirstOpen] = useState(false);
      const [secondOpen, setSecondOpen] = useState(false);
      const [showFirstTrigger, setShowFirstTrigger] = useState(true);
      const firstTriggerRef = useRef<HTMLButtonElement>(null);

      useEffect(() => {
        if (!firstOpen) {
          setShowFirstTrigger(true);
        }
      }, [firstOpen]);

      return (
        <main id="main" tabIndex={-1}>
          {showFirstTrigger && (
            <button
              ref={firstTriggerRef}
              type="button"
              onClick={() => {
                setShowFirstTrigger(false);
                setFirstOpen(true);
              }}
            >
              Erster Auslöser
            </button>
          )}
          <button type="button" onClick={() => setSecondOpen(true)}>
            Zweiten Dialog öffnen
          </button>
          {firstOpen && (
            <AccessibleDialog
              open
              onClose={() => setFirstOpen(false)}
              title="Erster Dialog"
              returnFocusRef={firstTriggerRef}
            >
              <button type="button">Erster Inhalt</button>
            </AccessibleDialog>
          )}
          {secondOpen && (
            <AccessibleDialog open onClose={() => setSecondOpen(false)} title="Zweiter Dialog">
              <button type="button">Zweiter Inhalt</button>
            </AccessibleDialog>
          )}
        </main>
      );
    }

    try {
      render(<SequentialDialogsHarness />);
      const firstTrigger = screen.getByRole('button', { name: 'Erster Auslöser' });
      firstTrigger.focus();
      fireEvent.click(firstTrigger);

      act(() => {
        rafCallbacks.splice(0).forEach((callback) => callback(0));
      });

      // Close first dialog -> queues rAF focus restore.
      fireEvent.keyDown(document, { key: 'Escape' });
      const pendingRestoreCallbacks = rafCallbacks.splice(0);
      expect(pendingRestoreCallbacks.length).toBeGreaterThan(0);

      // Immediately open second dialog before the pending restore frame runs.
      fireEvent.click(screen.getByRole('button', { name: 'Zweiten Dialog öffnen' }));
      const secondDialog = screen.getByRole('dialog', { name: 'Zweiter Dialog' });

      // Flush second dialog's initial focus rAF, then run the stale restore callback from the first dialog.
      act(() => {
        rafCallbacks.splice(0).forEach((callback) => callback(8));
        pendingRestoreCallbacks.forEach((callback) => callback(16));
      });

      expect(secondDialog.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(document.querySelector('main#main'));
    } finally {
      rafSpy.mockRestore();
    }
  });
});
