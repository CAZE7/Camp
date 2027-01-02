import type React from 'react';
import { queryElementByTestId } from '../ui/usePhoneSheetFocus';

function isFocusableTrigger(el: HTMLElement | null): el is HTMLElement {
  if (!el || !el.isConnected) return false;
  if (el.hidden || el.closest('[hidden]') || el.closest('[inert]')) return false;
  if ('disabled' in el && (el as HTMLButtonElement).disabled) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  return true;
}

export function resolveKabelplanTriggerElement(
  returnFocusRef?: React.RefObject<HTMLElement | null>,
  triggerTestId?: string | null
): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const refTarget = returnFocusRef?.current ?? null;
  if (isFocusableTrigger(refTarget)) {
    return refTarget;
  }
  const capturedTarget = triggerTestId ? queryElementByTestId(triggerTestId) : null;
  if (isFocusableTrigger(capturedTarget)) {
    return capturedTarget;
  }
  const fallbackTarget = document.querySelector<HTMLElement>('[data-testid="action-kabelplan"]');
  return isFocusableTrigger(fallbackTarget) ? fallbackTarget : null;
}

export function restoreKabelplanTriggerFocus(
  returnFocusRef?: React.RefObject<HTMLElement | null>,
  triggerTestId?: string | null
): boolean {
  const target = resolveKabelplanTriggerElement(returnFocusRef, triggerTestId);
  if (target) {
    target.focus({ preventScroll: true });
    return true;
  }
  return false;
}
