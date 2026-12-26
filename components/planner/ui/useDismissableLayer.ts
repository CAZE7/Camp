import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

export type DismissReason = 'outside-pointer' | 'escape';

export type DismissableLayerTarget = RefObject<HTMLElement | null> | (() => HTMLElement | null);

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
}

/**
 * Shared dismissal hook for planner menus, popovers, and floating panels.
 * Unifies outside-pointer detection on `pointerdown` and preserves per-caller
 * `Escape` phase and propagation semantics.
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
}: UseDismissableLayerOptions): void {
  const latestRef = useRef({ refs, onDismiss });

  useLayoutEffect(() => {
    latestRef.current = { refs, onDismiss };
  });

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      const targets = latestRef.current.refs ?? [];
      const elements = targets
        .map((entry) => (typeof entry === 'function' ? entry() : entry.current))
        .filter((el): el is HTMLElement => el !== null);
      if (elements.length === 0) return;
      if (elements.some((el) => el.contains(target))) return;
      latestRef.current.onDismiss('outside-pointer');
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (respectDefaultPrevented && event.defaultPrevented) return;
      if (preventEscapeDefault) event.preventDefault();
      if (stopEscapePropagation) event.stopPropagation();
      latestRef.current.onDismiss('escape');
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
  ]);
}
