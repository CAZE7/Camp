import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

export type DismissReason = 'outside-pointer' | 'escape';

export type DismissableLayerTarget = RefObject<HTMLElement | null> | (() => HTMLElement | null);

export type DismissableLayerFocusRestorePolicy = 'escape-if-inside' | 'escape-always' | 'never';

const MODAL_DIALOG_SELECTOR = '[role="dialog"][aria-modal="true"]';
const TOOLTIP_SELECTOR = '[role="tooltip"]:not([data-ending-style]):not([data-closed])';
const MENU_SELECTOR = '[role="menu"]';

interface EscapeLayerSnapshot {
  refs?: ReadonlyArray<DismissableLayerTarget>;
  onDismiss: (reason: DismissReason) => void;
  escapeCapture: boolean;
  preventEscapeDefault: boolean;
  stopEscapePropagation: boolean;
  respectDefaultPrevented: boolean;
  ignoreWhenModalOpen: boolean;
  returnFocusTo?: DismissableLayerTarget;
  restoreFocusPolicy: DismissableLayerFocusRestorePolicy;
}

interface EscapeLayerEntry {
  getSnapshot: () => EscapeLayerSnapshot;
}

/**
 * Shared LIFO stack of currently open Escape-dismissable layers, mirroring
 * `openDialogStack` in `AccessibleDialog.tsx`. Shared capture- and bubble-phase
 * document listeners dispatch Escape only to the topmost layer in its
 * configured phase so newer overlays (menus, popovers, sheets) always close
 * before older background panels while preserving nested-input Escape handling
 * when the topmost layer uses `escapeCapture: false`.
 */
const escapeLayerStack: EscapeLayerEntry[] = [];
const handledEscapeEvents = new WeakSet<KeyboardEvent>();

export function resolveDismissableLayerTarget(
  target: DismissableLayerTarget | undefined
): HTMLElement | null {
  if (!target) return null;
  return typeof target === 'function' ? target() : target.current;
}

function resolveLayerElements(refs: ReadonlyArray<DismissableLayerTarget> | undefined): HTMLElement[] {
  return (refs ?? [])
    .map((entry) => resolveDismissableLayerTarget(entry))
    .filter((el): el is HTMLElement => el !== null);
}

function isElementHidden(element: HTMLElement): boolean {
  if (!element.isConnected) return true;
  if (
    element.hasAttribute('data-ending-style') ||
    element.hasAttribute('data-closed') ||
    element.hasAttribute('hidden') ||
    element.getAttribute('aria-hidden') === 'true'
  ) {
    return true;
  }
  if (element.closest('[hidden], [aria-hidden="true"], [inert]')) {
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return true;
    }
    let parent = element.parentElement;
    while (parent && parent !== document.body) {
      if (window.getComputedStyle(parent).display === 'none') {
        return true;
      }
      parent = parent.parentElement;
    }
  }
  return false;
}

export function hasOpenModalDialog(exclude?: HTMLElement | ReadonlyArray<HTMLElement> | null): boolean {
  if (typeof document === 'undefined') return false;
  if (!exclude) {
    return document.querySelector(MODAL_DIALOG_SELECTOR) !== null;
  }
  const excluded = Array.isArray(exclude) ? exclude : [exclude];
  const dialogs = document.querySelectorAll<HTMLElement>(MODAL_DIALOG_SELECTOR);
  for (const dialog of dialogs) {
    if (!excluded.includes(dialog)) {
      return true;
    }
  }
  return false;
}

export function hasVisibleTooltip(): boolean {
  if (typeof document === 'undefined') return false;
  const tooltips = document.querySelectorAll<HTMLElement>(TOOLTIP_SELECTOR);
  for (const tooltip of tooltips) {
    if (!isElementHidden(tooltip)) {
      return true;
    }
  }
  return false;
}

function hasFocusedExternalMenu(layerElements: HTMLElement[]): boolean {
  if (typeof document === 'undefined') return false;
  const activeElement = document.activeElement;
  if (!(activeElement instanceof HTMLElement)) return false;
  const menu = activeElement.closest<HTMLElement>(MENU_SELECTOR);
  if (!menu || isElementHidden(menu)) return false;
  return !layerElements.some((el) => el.contains(menu) || menu.contains(el));
}

function dispatchStackedEscapeKeyDown(event: KeyboardEvent, capturePhase: boolean): void {
  if (event.key !== 'Escape') return;
  if (handledEscapeEvents.has(event)) return;
  const topEntry = escapeLayerStack[escapeLayerStack.length - 1];
  if (!topEntry) return;

  const {
    refs,
    onDismiss,
    escapeCapture,
    preventEscapeDefault,
    stopEscapePropagation,
    respectDefaultPrevented,
    ignoreWhenModalOpen,
    returnFocusTo,
    restoreFocusPolicy,
  } = topEntry.getSnapshot();

  if (escapeCapture !== capturePhase) return;
  const elements = resolveLayerElements(refs);
  if (ignoreWhenModalOpen && hasOpenModalDialog(elements)) return;
  if (hasVisibleTooltip()) return;
  if (hasFocusedExternalMenu(elements)) return;

  if (respectDefaultPrevented && event.defaultPrevented) return;
  handledEscapeEvents.add(event);
  if (preventEscapeDefault) event.preventDefault();
  if (stopEscapePropagation) event.stopPropagation();

  const activeElement = document.activeElement;
  const wasFocusInside = activeElement instanceof Node && elements.some((el) => el.contains(activeElement));
  const shouldRestoreFocus =
    Boolean(returnFocusTo) &&
    (restoreFocusPolicy === 'escape-always' || (restoreFocusPolicy === 'escape-if-inside' && wasFocusInside));

  onDismiss('escape');

  if (shouldRestoreFocus) {
    const target = resolveDismissableLayerTarget(returnFocusTo);
    if (target?.isConnected) {
      target.focus({ preventScroll: true });
    }
  }
}

function handleCaptureEscapeKeyDown(event: KeyboardEvent): void {
  dispatchStackedEscapeKeyDown(event, true);
}

function handleBubbleEscapeKeyDown(event: KeyboardEvent): void {
  dispatchStackedEscapeKeyDown(event, false);
}

function pushEscapeLayer(entry: EscapeLayerEntry): void {
  escapeLayerStack.push(entry);
  if (escapeLayerStack.length === 1) {
    document.addEventListener('keydown', handleCaptureEscapeKeyDown, true);
    document.addEventListener('keydown', handleBubbleEscapeKeyDown, false);
  }
}

function removeEscapeLayer(entry: EscapeLayerEntry): void {
  const index = escapeLayerStack.indexOf(entry);
  if (index === -1) return;
  escapeLayerStack.splice(index, 1);
  if (escapeLayerStack.length === 0) {
    document.removeEventListener('keydown', handleCaptureEscapeKeyDown, true);
    document.removeEventListener('keydown', handleBubbleEscapeKeyDown, false);
  }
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
  /**
   * Dispatch `Escape` in the `document` capture phase when this layer is on top
   * of the LIFO stack (default: false, which dispatches in the bubble phase so
   * nested inputs can handle `Escape` first).
   */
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
 * Unifies outside-pointer detection on `pointerdown` and routes `Escape`
 * through a shared LIFO layer stack while yielding to open modal dialogs,
 * visible tooltips (WCAG 2.2 SC 1.4.13), and focused external menus.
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
  const latestRef = useRef<EscapeLayerSnapshot>({
    refs,
    onDismiss,
    escapeCapture,
    preventEscapeDefault,
    stopEscapePropagation,
    respectDefaultPrevented,
    ignoreWhenModalOpen,
    returnFocusTo,
    restoreFocusPolicy,
  });

  useLayoutEffect(() => {
    latestRef.current = {
      refs,
      onDismiss,
      escapeCapture,
      preventEscapeDefault,
      stopEscapePropagation,
      respectDefaultPrevented,
      ignoreWhenModalOpen,
      returnFocusTo,
      restoreFocusPolicy,
    };
  });

  useEffect(() => {
    if (!open || !enableOutsidePointer) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      const elements = resolveLayerElements(latestRef.current.refs);
      if (elements.length === 0) return;
      if (elements.some((el) => el.contains(target))) return;
      latestRef.current.onDismiss('outside-pointer');
    };

    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, enableOutsidePointer]);

  useEffect(() => {
    if (!open || !enableEscape) return;

    const entry: EscapeLayerEntry = {
      getSnapshot: () => latestRef.current,
    };
    pushEscapeLayer(entry);

    return () => {
      removeEscapeLayer(entry);
    };
  }, [open, enableEscape]);
}
