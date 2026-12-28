import type React from 'react';

function isFocusableTrigger(el: HTMLElement | null): el is HTMLElement {
  if (!el || !el.isConnected) return false;
  if ('disabled' in el && (el as HTMLButtonElement).disabled) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  return true;
}

export function restoreKabelplanTriggerFocus(returnFocusRef?: React.RefObject<HTMLElement | null>): boolean {
  if (typeof document === 'undefined') return false;
  const refTarget = returnFocusRef?.current ?? null;
  const fallbackTarget = document.querySelector<HTMLElement>('[data-testid="action-kabelplan"]');
  const target = isFocusableTrigger(refTarget)
    ? refTarget
    : isFocusableTrigger(fallbackTarget)
      ? fallbackTarget
      : null;
  if (target) {
    target.focus({ preventScroll: true });
    return true;
  }
  return false;
}
