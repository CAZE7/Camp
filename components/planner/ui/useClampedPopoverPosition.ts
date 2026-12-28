import { useLayoutEffect, type RefObject } from 'react';

const DEFAULT_VIEWPORT_MARGIN = 8;

/**
 * Computes the horizontal pixel translation needed to keep a dropdown inside
 * the viewport with the given margin.
 */
export function computeHorizontalOverflowShift(
  rect: Pick<DOMRect, 'left' | 'right'>,
  viewportWidth: number,
  margin = DEFAULT_VIEWPORT_MARGIN
): number {
  const overflowRight = rect.right - (viewportWidth - margin);
  const shiftRight = overflowRight > 0 ? -Math.ceil(overflowRight) : 0;
  const shiftedLeft = rect.left + shiftRight;
  const overflowLeft = margin - shiftedLeft;
  if (overflowLeft > 0) return Math.ceil(margin - rect.left);
  return shiftRight;
}

/**
 * Clamps a 2D floating menu position (`x`, `y`) against the viewport bounds
 * with a uniform margin.
 */
export function clampPointToViewport({
  x,
  y,
  width,
  height,
  viewportWidth,
  viewportHeight,
  margin = DEFAULT_VIEWPORT_MARGIN,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  margin?: number;
}): { left: number; top: number } {
  const maxLeft = Math.max(margin, viewportWidth - width - margin);
  const maxTop = Math.max(margin, viewportHeight - height - margin);
  return {
    left: Math.max(margin, Math.min(x, maxLeft)),
    top: Math.max(margin, Math.min(y, maxTop)),
  };
}

/**
 * Computes trigger-anchored portal coordinates clamped horizontally inside the
 * viewport.
 */
export function computeTriggerAnchoredPosition({
  triggerRect,
  menuWidth,
  viewportWidth,
  offsetY = 4,
  margin = DEFAULT_VIEWPORT_MARGIN,
}: {
  triggerRect: Pick<DOMRect, 'left' | 'bottom'>;
  menuWidth: number;
  viewportWidth: number;
  offsetY?: number;
  margin?: number;
}): { top: number; left: number } {
  const maxLeft = Math.max(margin, viewportWidth - menuWidth - margin);
  return {
    top: Math.round(triggerRect.bottom + offsetY),
    left: Math.round(Math.min(Math.max(triggerRect.left, margin), maxLeft)),
  };
}

/**
 * Computes the vertical anchor below a trigger and any visible chrome elements
 * (toolbar, banners, message slots).
 */
export function computeChromeAnchoredTop({
  triggerBottom,
  chromeRects,
  offsetY = 6,
}: {
  triggerBottom: number;
  chromeRects: ReadonlyArray<Pick<DOMRect, 'height' | 'bottom'>>;
  offsetY?: number;
}): number {
  let anchorBottom = triggerBottom;
  for (const rect of chromeRects) {
    if (rect.height > 0 && rect.bottom > anchorBottom) {
      anchorBottom = rect.bottom;
    }
  }
  return Math.round(anchorBottom + offsetY);
}

export interface UseClampedPopoverPositionOptions {
  open: boolean;
  /** Layout callback that measures and applies positioning styles. */
  onPosition: () => void;
  /** Subscribe to capture-phase scroll events on `window` (default: false). */
  observeScroll?: boolean;
  /** CSS selector for elements to observe with `ResizeObserver` while open. */
  resizeObserverSelector?: string;
  /** Optional element ref to observe with `ResizeObserver` while open (e.g. popover trigger). */
  resizeObserverTargetRef?: RefObject<HTMLElement | null>;
  /** Optional key to trigger re-positioning when menu contents or target state changes. */
  repositionKey?: string | number | boolean;
}

/**
 * Manages `useLayoutEffect` positioning for planner menus and floating panels,
 * coalescing `resize`, optional capture `scroll`, and optional `ResizeObserver`
 * updates through `requestAnimationFrame` with cleanup.
 */
export function useClampedPopoverPosition({
  open,
  onPosition,
  observeScroll = false,
  resizeObserverSelector,
  resizeObserverTargetRef,
  repositionKey,
}: UseClampedPopoverPositionOptions): void {
  useLayoutEffect(() => {
    if (!open) return;
    void repositionKey;
    onPosition();

    let frameScheduled = false;
    let pendingFrameId: number | null = null;
    const schedulePosition = () => {
      if (frameScheduled) return;
      frameScheduled = true;
      const frameId = window.requestAnimationFrame(() => {
        frameScheduled = false;
        pendingFrameId = null;
        onPosition();
      });
      if (frameScheduled) {
        pendingFrameId = frameId;
      }
    };

    window.addEventListener('resize', schedulePosition);
    if (observeScroll) {
      window.addEventListener('scroll', schedulePosition, true);
    }

    let resizeObserver: ResizeObserver | null = null;
    if ((resizeObserverSelector || resizeObserverTargetRef) && typeof ResizeObserver !== 'undefined') {
      const observed = new Set<HTMLElement>();
      if (resizeObserverTargetRef?.current) {
        observed.add(resizeObserverTargetRef.current);
      }
      if (resizeObserverSelector) {
        const targets = document.querySelectorAll<HTMLElement>(resizeObserverSelector);
        targets.forEach((el) => observed.add(el));
      }
      if (observed.size > 0) {
        resizeObserver = new ResizeObserver(schedulePosition);
        observed.forEach((el) => resizeObserver?.observe(el));
      }
    }

    return () => {
      if (pendingFrameId !== null) {
        window.cancelAnimationFrame(pendingFrameId);
        pendingFrameId = null;
      }
      frameScheduled = false;
      window.removeEventListener('resize', schedulePosition);
      if (observeScroll) {
        window.removeEventListener('scroll', schedulePosition, true);
      }
      resizeObserver?.disconnect();
    };
  }, [open, onPosition, observeScroll, resizeObserverSelector, resizeObserverTargetRef, repositionKey]);
}
