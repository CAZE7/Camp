import type { KeyboardEvent } from 'react';

/** Selector matching enabled ARIA menu items across popup and context menus. */
export const MENU_ITEM_SELECTOR = [
  '[role="menuitem"]:not(:disabled):not([aria-disabled="true"])',
  '[role="menuitemcheckbox"]:not(:disabled):not([aria-disabled="true"])',
  '[role="menuitemradio"]:not(:disabled):not([aria-disabled="true"])',
].join(', ');

export type MenubarNavigationKey = 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End';

export interface MenuKeyDownOptions {
  onArrowLeft?: () => void;
  onArrowRight?: () => void;
}

/** Moves focus to the first enabled menu item inside a menu container. */
export function focusFirstMenuItem(container: HTMLElement | null): void {
  container?.querySelector<HTMLElement>(MENU_ITEM_SELECTOR)?.focus();
}

/** Moves focus to the last enabled menu item inside a menu container. */
export function focusLastMenuItem(container: HTMLElement | null): void {
  const items = container ? Array.from(container.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR)) : [];
  items.at(-1)?.focus();
}

/** Computes the next index for horizontal menubar navigation with wrapping at both ends. */
export function getNextMenubarIndex(currentIndex: number, length: number, key: MenubarNavigationKey): number {
  if (length <= 0) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  if (key === 'ArrowRight') return currentIndex < 0 ? 0 : (currentIndex + 1) % length;
  return currentIndex < 0 ? length - 1 : (currentIndex - 1 + length) % length;
}

/** Returns the previous or next enabled menubar item, wrapping at the ends. */
export function getAdjacentMenubarItem<T>(
  enabledIds: readonly T[],
  currentId: T,
  direction: 'prev' | 'next'
): T | undefined {
  if (enabledIds.length === 0) return undefined;
  const currentIndex = enabledIds.indexOf(currentId);
  const nextIndex = getNextMenubarIndex(
    currentIndex,
    enabledIds.length,
    direction === 'next' ? 'ArrowRight' : 'ArrowLeft'
  );
  return enabledIds[nextIndex];
}

function isMenubarNavigationKey(key: string): key is MenubarNavigationKey {
  return key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Home' || key === 'End';
}

/** Handles horizontal WAI-ARIA menubar navigation (`ArrowLeft`, `ArrowRight`, `Home`, `End`). */
export function handleMenubarKeyDown<T>(
  event: KeyboardEvent<HTMLElement>,
  enabledIds: readonly T[],
  currentId: T,
  onSelect: (nextId: T) => void
): boolean {
  if (!isMenubarNavigationKey(event.key) || enabledIds.length === 0) return false;
  const currentIndex = enabledIds.indexOf(currentId);
  const nextIndex = getNextMenubarIndex(currentIndex, enabledIds.length, event.key);
  const nextId = enabledIds[nextIndex];
  if (nextId === undefined) return false;

  event.preventDefault();
  event.stopPropagation();
  onSelect(nextId);
  return true;
}

/** Keyboard navigation shared by the planner's popup menus. */
export function handleMenuKeyDown(
  event: KeyboardEvent<HTMLElement>,
  onClose: (restoreFocus?: boolean) => void,
  options?: MenuKeyDownOptions
): void {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    onClose(true);
    return;
  }

  if (event.key === 'ArrowLeft' && options?.onArrowLeft) {
    event.preventDefault();
    event.stopPropagation();
    options.onArrowLeft();
    return;
  }

  if (event.key === 'ArrowRight' && options?.onArrowRight) {
    event.preventDefault();
    event.stopPropagation();
    options.onArrowRight();
    return;
  }

  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;

  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR));
  if (items.length === 0) return;

  const active = document.activeElement;
  const currentIndex = active instanceof HTMLElement ? items.indexOf(active) : -1;
  let nextIndex: number;
  if (event.key === 'Home') nextIndex = 0;
  else if (event.key === 'End') nextIndex = items.length - 1;
  else if (event.key === 'ArrowDown') nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
  else if (event.key === 'ArrowUp')
    nextIndex = currentIndex < 0 ? items.length - 1 : (currentIndex - 1 + items.length) % items.length;
  else return;

  event.preventDefault();
  event.stopPropagation();
  items[nextIndex]?.focus();
}
