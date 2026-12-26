import { useLayoutEffect } from 'react';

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
  /** Observe `document.body` DOM mutations to reposition when chrome changes (default: false). */
  observeMutations?: boolean;
  /** CSS selector for elements to observe with `ResizeObserver` while open. */
  resizeObserverSelector?: string;
  /** Optional key to trigger re-positioning when menu contents or target state changes. */
  repositionKey?: string | number | boolean;
}

/**
 * Manages `useLayoutEffect` positioning for planner menus and floating panels,
 * handling `resize`, optional capture `scroll`, optional `MutationObserver`,
 * and optional `ResizeObserver` cleanup.
 */
export function useClampedPopoverPosition({
  open,
  onPosition,
  observeScroll = false,
  observeMutations = false,
  resizeObserverSelector,
  repositionKey,
}: UseClampedPopoverPositionOptions): void {
  useLayoutEffect(() => {
    if (!open) return;
    void repositionKey;
    onPosition();

    window.addEventListener('resize', onPosition);
    if (observeScroll) {
      window.addEventListener('scroll', onPosition, true);
    }

    let mutationObserver: MutationObserver | null = null;
    if (observeMutations) {
      mutationObserver = new MutationObserver(onPosition);
      mutationObserver.observe(document.body, { childList: true, subtree: true, attributes: true });
    }

    let resizeObserver: ResizeObserver | null = null;
    if (resizeObserverSelector && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(onPosition);
      const targets = document.querySelectorAll<HTMLElement>(resizeObserverSelector);
      targets.forEach((el) => resizeObserver?.observe(el));
    }

    return () => {
      window.removeEventListener('resize', onPosition);
      if (observeScroll) {
        window.removeEventListener('scroll', onPosition, true);
      }
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
    };
  }, [open, onPosition, observeScroll, observeMutations, resizeObserverSelector, repositionKey]);
}
