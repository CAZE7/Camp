import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { restoreFallbackFocus } from '../../ui/AccessibleDialog';
import {
  hasOpenModalDialog,
  resolveDismissableLayerTarget,
  useDismissableLayer,
  type DismissableLayerTarget,
} from './useDismissableLayer';

export interface UsePhoneSheetFocusOptions {
  open: boolean;
  /** Optional key identifying the active sheet tab/view; changing it while `open` is `true` moves focus to `initialFocusTarget` or `sheetRef`. */
  focusKey?: string | number | null;
  /** Sheet container ref (`tabIndex={-1}` or `tabIndex={0}`) to focus with `preventScroll: true` when opened. */
  sheetRef?: RefObject<HTMLElement | null>;
  /** Optional initial focus target (ref, getter, or CSS selector) preferred over `sheetRef` when opened. */
  initialFocusTarget?: DismissableLayerTarget | string;
  /**
   * Register the `Escape` listener in the `document` capture phase (default: `true`).
   * Set to `false` for sheets containing inline-edit inputs (e.g. `LengthCellInput`)
   * that intercept and stop the first `Escape` in the bubble phase.
   */
  escapeCapture?: boolean;
  /** Called when `Escape` is pressed while open and no modal dialog is mounted above the sheet. */
  onClose?: () => void;
  /** Trigger element ref or getter to restore focus to after `open` transitions from `true` to `false`. */
  returnFocusTo?: DismissableLayerTarget;
}

export function queryElementByTestId(testId: string | null | undefined): HTMLElement | null {
  if (!testId || typeof document === 'undefined') return null;
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(testId)
      : testId.replaceAll('"', '\\"');
  return document.querySelector<HTMLElement>(`[data-testid="${escaped}"]`);
}

function isFocusableElement(el: HTMLElement | null): el is HTMLElement {
  if (!el || !el.isConnected) return false;
  if (el.hidden || el.closest('[hidden]') || el.closest('[inert]')) return false;
  if ('disabled' in el && (el as HTMLButtonElement).disabled) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  return true;
}

function resolveInitialFocusTarget(
  initialFocusTarget: DismissableLayerTarget | string | undefined,
  sheetRef: RefObject<HTMLElement | null> | undefined
): HTMLElement | null {
  let candidate: HTMLElement | null = null;
  if (typeof initialFocusTarget === 'string') {
    if (typeof document !== 'undefined') {
      candidate =
        sheetRef?.current?.querySelector<HTMLElement>(initialFocusTarget) ??
        document.querySelector<HTMLElement>(initialFocusTarget);
    }
  } else if (initialFocusTarget) {
    candidate = resolveDismissableLayerTarget(initialFocusTarget);
  }

  if (isFocusableElement(candidate)) {
    return candidate;
  }

  const sheet = sheetRef?.current ?? null;
  return isFocusableElement(sheet) ? sheet : null;
}

function isNativelyOrExplicitlyFocusable(el: HTMLElement): boolean {
  if (el.tabIndex >= 0) return true;
  return el.hasAttribute('tabindex');
}

function shouldRestoreSheetFocus(
  closedViaEscape: boolean,
  sheetEl: HTMLElement | null,
  lastSheetEl: HTMLElement | null
): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  const excludedModals = [sheetEl, lastSheetEl].filter((el): el is HTMLElement => el !== null);
  if (hasOpenModalDialog(excludedModals)) return false;
  if (closedViaEscape) return true;

  const active = document.activeElement;
  if (!active || active === document.body || active === document.documentElement) return true;
  if (!(active instanceof HTMLElement) || !active.isConnected || active.closest('[inert]')) return true;
  if (!isNativelyOrExplicitlyFocusable(active)) return true;
  if (sheetEl && sheetEl.contains(active)) return true;
  if (lastSheetEl && active === lastSheetEl) return true;
  return false;
}

function tryFocusElement(target: HTMLElement | null): boolean {
  if (!isFocusableElement(target)) return false;
  target.focus({ preventScroll: true });
  return document.activeElement === target;
}

/**
 * Shared focus lifecycle hook for in-flow phone sheets (`role="region"`, `tabIndex={-1}` or `tabIndex={0}`).
 *
 * - Moves focus into `initialFocusTarget` (if provided and focusable) or `sheetRef` on open
 *   (and when `focusKey` changes while open) (`preventScroll: true`).
 * - Delegates `Escape` dismissal to `useDismissableLayer` (defaulting to the `document` capture phase
 *   to preempt mount-time bubble listeners, or bubble phase when `escapeCapture: false`), ignoring it
 *   when a `[role="dialog"][aria-modal="true"]` modal is open above the sheet or when `defaultPrevented`
 *   is already set.
 * - Restores focus to the originating trigger element (`isConnected` guarded,
 *   `preventScroll: true`) after `open` transitions from `true` to `false` or on unmount while open,
 *   retrying once on `requestAnimationFrame` when the trigger remounts and falling back to
 *   `restoreFallbackFocus` (`<main id="main">`) so focus never strands on `document.body`.
 */
export function usePhoneSheetFocus({
  open,
  focusKey,
  sheetRef,
  initialFocusTarget,
  escapeCapture = true,
  onClose,
  returnFocusTo,
}: UsePhoneSheetFocusOptions): void {
  const prevOpenRef = useRef(false);
  const latestOpenRef = useRef(open);
  const prevFocusKeyRef = useRef<string | number | null | undefined>(undefined);
  const closedViaEscapeRef = useRef(false);
  const lastSheetElRef = useRef<HTMLElement | null>(null);
  const restoreRafRef = useRef<number | null>(null);
  const latestRef = useRef({ sheetRef, initialFocusTarget, onClose, returnFocusTo });

  useLayoutEffect(() => {
    latestOpenRef.current = open;
    latestRef.current = { sheetRef, initialFocusTarget, onClose, returnFocusTo };
    if (open && sheetRef?.current) {
      lastSheetElRef.current = sheetRef.current;
    }
  });

  const cancelPendingRestore = () => {
    if (restoreRafRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(restoreRafRef.current);
      restoreRafRef.current = null;
    }
  };

  const restoreFocusNowOrRetry = () => {
    cancelPendingRestore();
    const closedViaEscape = closedViaEscapeRef.current;
    closedViaEscapeRef.current = false;
    if (!latestRef.current.returnFocusTo) return;
    const sheetEl = latestRef.current.sheetRef?.current ?? null;
    const lastSheetEl = lastSheetElRef.current;

    if (!shouldRestoreSheetFocus(closedViaEscape, sheetEl, lastSheetEl)) return;

    const target = resolveDismissableLayerTarget(latestRef.current.returnFocusTo);
    if (tryFocusElement(target)) {
      return;
    }

    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      restoreFallbackFocus({ preventScroll: true });
      return;
    }

    restoreRafRef.current = window.requestAnimationFrame(() => {
      restoreRafRef.current = null;
      if (latestOpenRef.current) return;
      if (
        !shouldRestoreSheetFocus(closedViaEscape, latestRef.current.sheetRef?.current ?? null, lastSheetEl)
      ) {
        return;
      }
      const retryTarget = resolveDismissableLayerTarget(latestRef.current.returnFocusTo);
      if (tryFocusElement(retryTarget)) {
        return;
      }
      restoreFallbackFocus({ preventScroll: true });
    });
  };

  const restoreFocusRef = useRef(restoreFocusNowOrRetry);
  useLayoutEffect(() => {
    restoreFocusRef.current = restoreFocusNowOrRetry;
  });

  useDismissableLayer({
    open: open && Boolean(onClose),
    refs: sheetRef ? [sheetRef] : undefined,
    onDismiss: () => {
      closedViaEscapeRef.current = true;
      latestRef.current.onClose?.();
    },
    enableOutsidePointer: false,
    enableEscape: true,
    escapeCapture,
    preventEscapeDefault: true,
    stopEscapePropagation: true,
    respectDefaultPrevented: true,
    ignoreWhenModalOpen: true,
    restoreFocusPolicy: 'never',
  });

  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    const prevFocusKey = prevFocusKeyRef.current;
    prevOpenRef.current = open;
    prevFocusKeyRef.current = focusKey;

    if (open) {
      cancelPendingRestore();
      closedViaEscapeRef.current = false;

      if (!wasOpen || prevFocusKey !== focusKey) {
        const focusTarget = resolveInitialFocusTarget(
          latestRef.current.initialFocusTarget,
          latestRef.current.sheetRef
        );
        if (focusTarget) {
          focusTarget.focus({ preventScroll: true });
        }
      }
      return;
    }

    if (wasOpen) {
      restoreFocusRef.current();
    }
  }, [open, focusKey]);

  useEffect(() => {
    return () => {
      if (prevOpenRef.current) {
        prevOpenRef.current = false;
        latestOpenRef.current = false;
        restoreFocusRef.current();
      }
    };
  }, []);
}
