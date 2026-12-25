'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { X } from 'lucide-react';
import { isShortcutOverlayToggleEvent, PLANNER_SHORTCUTS } from '../hooks/usePlannerActions';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface ShortcutOverlayProps {
  open?: boolean;
  onClose?: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * D-6: Shortcut-Overlay per `Strg + /` bzw. `Cmd + /` (erlaubt auch `?` mit Modifier).
 *
 * Verwendet dieselbe Bedienung per Tastatur wie der Canvas: Tab bleibt im
 * Dialog, Escape schließt ihn und der Fokus kehrt zur Auslöser-Taste zurück.
 * Das Hilfe-Menü öffnet dieselbe Ansicht über `open-shortcut-overlay`.
 */
export function ShortcutOverlay({
  open: controlledOpen,
  onClose,
  returnFocusRef: externalReturnFocusRef,
}: ShortcutOverlayProps = {}) {
  const isControlled = controlledOpen !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const internalReturnFocusRef = useRef<HTMLElement | null>(null);
  const returnFocusRef = externalReturnFocusRef ?? internalReturnFocusRef;
  const openRef = useRef(open);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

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

  useEffect(() => {
    if (!open) return;
    const returnFocus = returnFocusRef.current;
    const frame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (isControlled) onCloseRef.current?.();
        else setUncontrolledOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) {
        event.preventDefault();
        dialog.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (!dialog.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown);
      if (returnFocus?.isConnected) returnFocus.focus();
    };
  }, [isControlled, open, returnFocusRef]);

  if (!open) return null;

  const close = () => {
    if (isControlled) onClose?.();
    else setUncontrolledOpen(false);
  };

  return (
    <div className="shortcut-overlay" role="presentation" onClick={close}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Tastaturkürzel"
        tabIndex={-1}
        className="shortcut-overlay__card"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="panel-header">
          <h2 className="panel-title">Tastaturkürzel</h2>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label="Tastaturkürzel schließen"
            onClick={close}
            className="inline-flex h-11 w-11 items-center justify-center border border-transparent text-muted-foreground hover:border-rule hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="py-2">
          {PLANNER_SHORTCUTS.map((row) => (
            <div key={row.keys} className="shortcut-overlay__row">
              <span>{row.label}</span>
              <span className="flex gap-1">
                {row.keys
                  .split('+')
                  .map((part) => part.trim())
                  .filter(Boolean)
                  .map((key) => (
                    <kbd key={key} className="shortcut-key">
                      {key}
                    </kbd>
                  ))}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
