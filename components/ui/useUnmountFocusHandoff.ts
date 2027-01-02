'use client';

import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { hasValidActiveFocus, restoreFallbackFocus } from './AccessibleDialog';

const OPEN_DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"]';

export interface UseUnmountFocusHandoffOptions {
  /**
   * Ob das bedingte Steuerelement aktuell sichtbar/gerendert ist.
   * Beim Wechsel von `true` auf `false` nach einer fokussierten Aktivierung
   * wird nach dem Commit der Fokus über `restoreFallbackFocus` übergeben.
   */
  visible: boolean;
  /**
   * Bevorzugtes Fokusziel nach dem Ausblenden oder Unmounten.
   * Fällt über `restoreFallbackFocus` auf den obersten offenen Dialog und
   * zuletzt auf `<main id="main">` zurück.
   */
  resolveReturnFocus?: () => HTMLElement | null;
  /**
   * Ob `focus({ preventScroll })` verwendet werden soll (Standard: `true`),
   * damit mobile Viewports nicht hinter `MobileBottomNav` springen.
   */
  preventScroll?: boolean;
}

export interface UnmountFocusHandoff<T extends HTMLElement = HTMLButtonElement> {
  /** Ref auf das auslösende Steuerelement (oder dessen Container) zur Fokusbesitz-Prüfung. */
  triggerRef: RefObject<T | null>;
  /**
   * Prüft vor der Zustandsänderung, ob `document.activeElement` aktuell
   * innerhalb von `triggerRef` liegt, und merkt die Fokus-Übergabe vor.
   */
  markUnmountPending: () => void;
  /**
   * Wickelt den Aktivierungs-Handler ein: prüft vorab den Fokusbesitz und
   * führt anschließend `callback` aus.
   */
  wrapAction: <Args extends unknown[]>(callback?: (...args: Args) => void) => (...args: Args) => void;
}

/**
 * Gemeinsamer Fokus-Handoff für bedingte Steuerelemente, die sich nach
 * Aktivierung selbst ausblenden oder unmounten (WCAG 2.2 SC 2.4.3).
 *
 * Merkt sich vor dem Zustands-Update, ob `document.activeElement` auf dem
 * aktivierten Steuerelement (`triggerRef`) liegt, und stellt nach dem Commit
 * (bei `visible: true -> false` oder vollständigem React-Unmount) über
 * `hasValidActiveFocus()` und `restoreFallbackFocus(...)` einen gültigen Fokus
 * wieder her, ohne Fokus von externen Steuerelementen oder offenen Dialogen
 * zu stehlen.
 */
export function useUnmountFocusHandoff<T extends HTMLElement = HTMLButtonElement>({
  visible,
  resolveReturnFocus,
  preventScroll = true,
}: UseUnmountFocusHandoffOptions): UnmountFocusHandoff<T> {
  const triggerRef = useRef<T | null>(null);
  const pendingFocusRestoreRef = useRef(false);
  const wasInsideDialogRef = useRef(false);
  const prevVisibleRef = useRef(visible);
  const resolveReturnFocusRef = useRef(resolveReturnFocus);
  const preventScrollRef = useRef(preventScroll);

  useEffect(() => {
    resolveReturnFocusRef.current = resolveReturnFocus;
    preventScrollRef.current = preventScroll;
  }, [resolveReturnFocus, preventScroll]);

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
      preventScroll: preventScrollRef.current,
    });
  }, []);

  const markUnmountPending = useCallback(() => {
    const trigger = triggerRef.current;
    const activeElement = typeof document !== 'undefined' ? document.activeElement : null;
    const ownsFocus = Boolean(
      trigger && activeElement && (activeElement === trigger || trigger.contains(activeElement))
    );
    pendingFocusRestoreRef.current = ownsFocus;
    wasInsideDialogRef.current = ownsFocus && Boolean(trigger?.closest(OPEN_DIALOG_SELECTOR));
  }, []);

  const wrapAction = useCallback(
    <Args extends unknown[]>(callback?: (...args: Args) => void) =>
      (...args: Args) => {
        markUnmountPending();
        callback?.(...args);
      },
    [markUnmountPending]
  );

  useEffect(() => {
    const wasVisible = prevVisibleRef.current;
    prevVisibleRef.current = visible;
    if (wasVisible && !visible) {
      flushPendingFocusRestore();
    }
  }, [visible, flushPendingFocusRestore]);

  useEffect(() => {
    return () => {
      flushPendingFocusRestore();
    };
  }, [flushPendingFocusRestore]);

  return {
    triggerRef,
    markUnmountPending,
    wrapAction,
  };
}
