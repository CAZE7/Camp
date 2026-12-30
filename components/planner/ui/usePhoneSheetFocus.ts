import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import {
  resolveDismissableLayerTarget,
  useDismissableLayer,
  type DismissableLayerTarget,
} from './useDismissableLayer';

export interface UsePhoneSheetFocusOptions {
  open: boolean;
  /** Optional key identifying the active sheet tab/view; changing it while `open` is `true` moves focus to `sheetRef`. */
  focusKey?: string | number | null;
  /** Sheet container ref (`tabIndex={-1}` or `tabIndex={0}`) to focus with `preventScroll: true` when opened. */
  sheetRef?: RefObject<HTMLElement | null>;
  /** Called when `Escape` is pressed while open and no modal dialog is mounted above the sheet. */
  onClose?: () => void;
  /** Trigger element ref or getter to restore focus to after `open` transitions from `true` to `false`. */
  returnFocusTo?: DismissableLayerTarget;
}

/**
 * Shared focus lifecycle hook for in-flow phone sheets (`role="region"`, `tabIndex={-1}` or `tabIndex={0}`).
 *
 * - Moves focus into the sheet container on open (and when `focusKey` changes while open) (`preventScroll: true`).
 * - Delegates `Escape` dismissal to `useDismissableLayer` in the `document` capture phase, ignoring it when a
 *   `[role="dialog"][aria-modal="true"]` modal is open above the sheet or when `defaultPrevented` is already set.
 * - Restores focus to the originating trigger element (`isConnected` guarded,
 *   `preventScroll: true`) after `open` transitions from `true` to `false`.
 */
export function usePhoneSheetFocus({
  open,
  focusKey,
  sheetRef,
  onClose,
  returnFocusTo,
}: UsePhoneSheetFocusOptions): void {
  const prevOpenRef = useRef(false);
  const prevFocusKeyRef = useRef<string | number | null | undefined>(undefined);
  const latestRef = useRef({ sheetRef, onClose, returnFocusTo });

  useLayoutEffect(() => {
    latestRef.current = { sheetRef, onClose, returnFocusTo };
  });

  useDismissableLayer({
    open: open && Boolean(onClose),
    onDismiss: () => {
      latestRef.current.onClose?.();
    },
    enableOutsidePointer: false,
    enableEscape: true,
    escapeCapture: true,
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
      if (!wasOpen || prevFocusKey !== focusKey) {
        const sheet = latestRef.current.sheetRef?.current;
        if (sheet?.isConnected) {
          sheet.focus({ preventScroll: true });
        }
      }
      return;
    }

    if (wasOpen) {
      const target = resolveDismissableLayerTarget(latestRef.current.returnFocusTo);
      if (target?.isConnected) {
        target.focus({ preventScroll: true });
      }
    }
  }, [open, focusKey]);
}
