'use client';

import { Fragment, useEffect, useRef, useState, type RefObject } from 'react';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { isShortcutOverlayToggleEvent, PLANNER_SHORTCUTS } from '../hooks/usePlannerActions';

export interface ShortcutOverlayProps {
  open?: boolean;
  onClose?: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * D-6: Shortcut-Overlay per `Strg + /` bzw. `Cmd + /` (erlaubt auch `?` mit Modifier).
 *
 * Verwendet `AccessibleDialog` für Stapelverwaltung (Escape/Tab nur im obersten
 * Dialog, Hintergrund-`inert`) und Fokus-Rückgabe. Das Hilfe-Menü öffnet
 * dieselbe Ansicht über `open-shortcut-overlay`.
 */
export function ShortcutOverlay({
  open: controlledOpen,
  onClose,
  returnFocusRef: externalReturnFocusRef,
}: ShortcutOverlayProps = {}) {
  const isControlled = controlledOpen !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const internalReturnFocusRef = useRef<HTMLElement | null>(null);
  const returnFocusRef = externalReturnFocusRef ?? internalReturnFocusRef;
  const openRef = useRef(open);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    if (isControlled) return;
    const rememberFocus = () => {
      const active = document.activeElement;
      internalReturnFocusRef.current = active instanceof HTMLElement ? active : null;
    };
    const openFromMenu = () => {
      rememberFocus();
      setUncontrolledOpen(true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable;
      if (!isShortcutOverlayToggleEvent(event) || typing) return;
      if (!openRef.current && document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      if (openRef.current) {
        setUncontrolledOpen(false);
      } else {
        rememberFocus();
        setUncontrolledOpen(true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('open-shortcut-overlay', openFromMenu);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('open-shortcut-overlay', openFromMenu);
    };
  }, [isControlled]);

  const close = () => {
    if (isControlled) onClose?.();
    else setUncontrolledOpen(false);
  };

  return (
    <AccessibleDialog
      open={open}
      onClose={close}
      title="Tastaturkürzel"
      closeLabel="Tastaturkürzel schließen"
      returnFocusRef={returnFocusRef}
      backdropClassName="shortcut-overlay"
      className="shortcut-overlay__card"
    >
      <div
        tabIndex={0}
        role="region"
        aria-label="Liste der Tastaturkürzel"
        className="min-h-0 overflow-y-auto py-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
      >
        {PLANNER_SHORTCUTS.map((row) => {
          const chords = row.keys.split(' / ');
          return (
            <div key={row.keys} className="shortcut-overlay__row">
              <span>{row.label}</span>
              <span className="flex flex-wrap items-center justify-end gap-1">
                {chords.map((chord, chordIndex) => (
                  <Fragment key={chord}>
                    {chordIndex > 0 && (
                      <span className="px-0.5 text-xs text-muted-foreground" aria-hidden="true">
                        /
                      </span>
                    )}
                    <span className="flex items-center gap-1">
                      {chord
                        .split('+')
                        .map((part) => part.trim())
                        .filter(Boolean)
                        .map((key) => (
                          <kbd key={`${chord}-${key}`} className="shortcut-key">
                            {key}
                          </kbd>
                        ))}
                    </span>
                  </Fragment>
                ))}
              </span>
            </div>
          );
        })}
      </div>
    </AccessibleDialog>
  );
}
