'use client';

import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { hasValidActiveFocus, restoreFallbackFocus } from '@/components/ui/AccessibleDialog';

const OPEN_DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"]';

export interface UseDismissFocusHandoffOptions {
  /**
   * Ob das Banner aktuell sichtbar ist. Bei Wechsel von `true` auf `false`
   * (persistente Live-Region oder bedingter Rückgabewert `null`) wird nach
   * dem Commit geprüft, ob der Fokus wiederhergestellt werden muss.
   */
  visible: boolean;
  /**
   * Optionales bevorzugtes Fokusziel nach dem Ausblenden oder Unmounten.
   * Fällt über `restoreFallbackFocus` auf den obersten offenen Dialog und
   * zuletzt auf `<main id="main">` zurück.
   */
  resolveReturnFocus?: () => HTMLElement | null;
}

export interface DismissFocusHandoff<T extends HTMLElement = HTMLElement> {
  /** Container-Ref des Banners zur Erkennung, ob der Fokus im Banner lag. */
  containerRef: RefObject<T | null>;
  /**
   * Markiert eine ausstehende Fokus-Übergabe, wenn `document.activeElement`
   * aktuell innerhalb von `containerRef` liegt.
   */
  markDismissPending: () => void;
  /**
   * Wickelt eine Schließen-, Verwerfen-, Minimieren- oder Übernehmen-Aktion ein,
   * prüft vorab den Fokusbesitz im Banner und führt anschließend `callback` aus.
   */
  wrapDismissAction: <Args extends unknown[]>(callback?: (...args: Args) => void) => (...args: Args) => void;
}

/**
 * Gemeinsamer Fokus-Handoff für ausblendbare Planer-Banner (WCAG 2.2 SC 2.4.3).
 *
 * Erkennt Fokusbesitz über das gesamte Banner (`containerRef`) statt nur über
 * einen einzelnen Button und stellt nach dem Commit (sowohl bei `visible: true -> false`
 * als auch bei vollständigem React-Unmount) einen gültigen Fokus über
 * `hasValidActiveFocus()` und `restoreFallbackFocus({ preventScroll: true })`
 * wieder her, ohne Fokus aus geöffneten Dialogen oder von externen Kontrollen
 * zu stehlen.
 */
export function useDismissFocusHandoff<T extends HTMLElement = HTMLElement>({
  visible,
  resolveReturnFocus,
}: UseDismissFocusHandoffOptions): DismissFocusHandoff<T> {
  const containerRef = useRef<T | null>(null);
  const pendingFocusRestoreRef = useRef(false);
  const wasInsideDialogRef = useRef(false);
  const resolveReturnFocusRef = useRef(resolveReturnFocus);

  useEffect(() => {
    resolveReturnFocusRef.current = resolveReturnFocus;
  }, [resolveReturnFocus]);

  const flushPendingFocusRestore = useCallback(() => {
    if (!pendingFocusRestoreRef.current) return;
    pendingFocusRestoreRef.current = false;
    const wasInsideDialog = wasInsideDialogRef.current;
    wasInsideDialogRef.current = false;

    if (typeof document === 'undefined') return;
    if (hasValidActiveFocus()) return;
    if (!wasInsideDialog && document.querySelector(OPEN_DIALOG_SELECTOR) !== null) {
      return;
    }

    restoreFallbackFocus({
      resolveReturnFocus: resolveReturnFocusRef.current,
      preventScroll: true,
    });
  }, []);

  const markDismissPending = useCallback(() => {
    const container = containerRef.current;
    const activeElement = typeof document !== 'undefined' ? document.activeElement : null;
    const ownsFocus = Boolean(
      container && activeElement && (activeElement === container || container.contains(activeElement))
    );
    pendingFocusRestoreRef.current = ownsFocus;
    wasInsideDialogRef.current = ownsFocus && Boolean(container?.closest(OPEN_DIALOG_SELECTOR));
  }, []);

  const wrapDismissAction = useCallback(
    <Args extends unknown[]>(callback?: (...args: Args) => void) =>
      (...args: Args) => {
        markDismissPending();
        callback?.(...args);
      },
    [markDismissPending]
  );

  // Persistente Container (z. B. Live-Regionen) oder bedingtes `return null`:
  // Fokus-Übergabe ausführen, sobald `visible` nach Commit `false` ist.
  useEffect(() => {
    if (!visible) {
      flushPendingFocusRestore();
    }
  }, [visible, flushPendingFocusRestore]);

  // Vollständiger React-Unmount (z. B. bedingt gerenderte Handoff-Leisten):
  // Cleanup läuft nach Entfernen der DOM-Knoten im Commit.
  useEffect(() => {
    return () => {
      flushPendingFocusRestore();
    };
  }, [flushPendingFocusRestore]);

  return {
    containerRef,
    markDismissPending,
    wrapDismissAction,
  };
}
