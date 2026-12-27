import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

export type DismissReason = 'outside-pointer' | 'escape';

export type DismissableLayerTarget = RefObject<HTMLElement | null> | (() => HTMLElement | null);

export type DismissableLayerFocusRestorePolicy = 'escape-if-inside' | 'escape-always' | 'never';

const MODAL_DIALOG_SELECTOR = '[role="dialog"][aria-modal="true"]';

export function resolveDismissableLayerTarget(
  target: DismissableLayerTarget | undefined
): HTMLElement | null {
  if (!target) return null;
  return typeof target === 'function' ? target() : target.current;
}

export function hasOpenModalDialog(): boolean {
  return document.querySelector(MODAL_DIALOG_SELECTOR) !== null;
}

export interface UseDismissableLayerOptions {
  open: boolean;
  /** Refs or element getters considered inside the dismissable layer. */
  refs?: ReadonlyArray<DismissableLayerTarget>;
  onDismiss: (reason: DismissReason) => void;
  /** Close on document `pointerdown` outside `refs` (default: true). */
  enableOutsidePointer?: boolean;
  /** Close on document `Escape` `keydown` (default: true). */
  enableEscape?: boolean;
  /** Register the `Escape` listener in the capture phase (default: false). */
  escapeCapture?: boolean;
  /** Call `event.preventDefault()` on `Escape` (default: false). */
  preventEscapeDefault?: boolean;
  /** Call `event.stopPropagation()` on `Escape` (default: false). */
  stopEscapePropagation?: boolean;
  /** Ignore `Escape` events that already have `event.defaultPrevented` (default: false). */
  respectDefaultPrevented?: boolean;
  /** Ignore `Escape` when a `[role="dialog"][aria-modal="true"]` element is mounted (default: false). */
  ignoreWhenModalOpen?: boolean;
  /** Element ref or getter to receive focus on keyboard (`Escape`) dismissal. */
  returnFocusTo?: DismissableLayerTarget;
  /**
   * Controls when focus is restored to `returnFocusTo` on dismissal (default: `'escape-if-inside'`).
   * Outside-pointer dismissals never restore focus so pointer clicks keep focus on the clicked target.
   */
  restoreFocusPolicy?: DismissableLayerFocusRestorePolicy;
}

/**
 * Shared dismissal hook for planner menus, popovers, and floating panels.
 * Unifies outside-pointer detection on `pointerdown` and preserves per-caller
 * `Escape` phase, propagation, modal-stacking, and focus-restoration semantics.
 */
export function useDismissableLayer({
  open,
  refs,
  onDismiss,
  enableOutsidePointer = true,
  enableEscape = true,
  escapeCapture = false,
  preventEscapeDefault = false,
  stopEscapePropagation = false,
  respectDefaultPrevented = false,
  ignoreWhenModalOpen = false,
  returnFocusTo,
  restoreFocusPolicy = 'escape-if-inside',
}: UseDismissableLayerOptions): void {
  const latestRef = useRef({ refs, onDismiss, returnFocusTo, restoreFocusPolicy });

  useLayoutEffect(() => {
    latestRef.current = { refs, onDismiss, returnFocusTo, restoreFocusPolicy };
  });

  useEffect(() => {
    if (!open) return;

    const resolveElements = () =>
      (latestRef.current.refs ?? [])
        .map((entry) => resolveDismissableLayerTarget(entry))
        .filter((el): el is HTMLElement => el !== null);

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      const elements = resolveElements();
      if (elements.length === 0) return;
      if (elements.some((el) => el.contains(target))) return;
      latestRef.current.onDismiss('outside-pointer');
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (ignoreWhenModalOpen && hasOpenModalDialog()) return;
      if (respectDefaultPrevented && event.defaultPrevented) return;
      if (preventEscapeDefault) event.preventDefault();
      if (stopEscapePropagation) event.stopPropagation();

      const {
        onDismiss: dismiss,
        returnFocusTo: focusTarget,
        restoreFocusPolicy: policy,
      } = latestRef.current;
      const activeElement = document.activeElement;
      const wasFocusInside =
        activeElement instanceof Node && resolveElements().some((el) => el.contains(activeElement));
      const shouldRestoreFocus =
        Boolean(focusTarget) &&
        (policy === 'escape-always' || (policy === 'escape-if-inside' && wasFocusInside));

      dismiss('escape');

      if (shouldRestoreFocus) {
        const target = resolveDismissableLayerTarget(focusTarget);
        if (target?.isConnected) {
          target.focus({ preventScroll: true });
        }
      }
    };

    if (enableOutsidePointer) {
      document.addEventListener('pointerdown', onPointerDown);
    }
    if (enableEscape) {
      document.addEventListener('keydown', onKeyDown, escapeCapture);
    }

    return () => {
      if (enableOutsidePointer) {
        document.removeEventListener('pointerdown', onPointerDown);
      }
      if (enableEscape) {
        document.removeEventListener('keydown', onKeyDown, escapeCapture);
      }
    };
  }, [
    open,
    enableOutsidePointer,
    enableEscape,
    escapeCapture,
    preventEscapeDefault,
    stopEscapePropagation,
    respectDefaultPrevented,
    ignoreWhenModalOpen,
  ]);
}
