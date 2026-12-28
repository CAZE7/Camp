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
  /**
   * Optional selector for a nested group inside the menu (e.g. a 2D nudge pad)
   * that supports horizontal `ArrowLeft` / `ArrowRight` movement between enabled
   * menu items. Items marked with `data-menu-axis="horizontal"` are preferred as
   * horizontal targets when present.
   */
  horizontalGroupSelector?: string;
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

  if (event.key === 'Tab') {
    onClose(false);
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

  if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && options?.horizontalGroupSelector) {
    const active = document.activeElement;
    const group =
      active instanceof HTMLElement ? active.closest<HTMLElement>(options.horizontalGroupSelector) : null;
    if (group && event.currentTarget.contains(group)) {
      const groupItems = Array.from(group.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR));
      const horizontalAxisItems = groupItems.filter((item) => item.dataset.menuAxis === 'horizontal');
      const targetItems = horizontalAxisItems.length > 0 ? horizontalAxisItems : groupItems;
      if (targetItems.length > 0) {
        const currentIndex = active instanceof HTMLElement ? targetItems.indexOf(active) : -1;
        let nextIndex: number;
        if (currentIndex >= 0) {
          nextIndex =
            event.key === 'ArrowRight'
              ? (currentIndex + 1) % targetItems.length
              : (currentIndex - 1 + targetItems.length) % targetItems.length;
        } else {
          nextIndex = event.key === 'ArrowLeft' ? 0 : targetItems.length - 1;
        }
        event.preventDefault();
        event.stopPropagation();
        targetItems[nextIndex]?.focus();
      }
    }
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
