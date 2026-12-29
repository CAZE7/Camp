'use client';

import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from 'react';

export interface RovingFocusItem {
  readonly disabled?: boolean;
}

export type RovingFocusOrientation = 'horizontal' | 'vertical' | 'both';

export interface UseRovingFocusOptions {
  readonly items: readonly RovingFocusItem[];
  readonly initialIndex?: number;
  readonly orientation?: RovingFocusOrientation;
}

export interface UseRovingFocusResult {
  readonly activeIndex: number;
  readonly setActiveIndex: (index: number) => void;
  readonly getTabIndex: (index: number) => 0 | -1;
  readonly getItemRef: (index: number) => (element: HTMLButtonElement | null) => void;
  readonly handleFocus: (index: number) => void;
  readonly handleKeyDown: (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => void;
}

function isElementDisabled(element: HTMLButtonElement | null | undefined): boolean {
  return Boolean(element && (element.disabled || element.getAttribute('aria-disabled') === 'true'));
}

/**
 * Shared roving-tabIndex and keyboard navigation hook for composite ARIA toolbars
 * and button groups (WCAG 2.2 SC 2.1.1 / SC 4.1.2, techniques G202 / G90).
 *
 * - Keeps exactly one enabled control in the Tab sequence (`tabIndex={0}`) and `-1` on siblings.
 * - Wraps on directional arrow keys, `Home`, and `End` across enabled controls, skipping
 *   both prop-`disabled` items and DOM `disabled` / `aria-disabled="true"` controls.
 * - Automatically falls back to the first enabled control if the active tab stop becomes disabled.
 */
export function useRovingFocus({
  items,
  initialIndex = 0,
  orientation = 'horizontal',
}: UseRovingFocusOptions): UseRovingFocusResult {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [focusedIndex, setFocusedIndex] = useState(initialIndex);

  const enabledIndices = useMemo(() => {
    const indices: number[] = [];
    for (let i = 0; i < items.length; i += 1) {
      if (!items[i]?.disabled) {
        indices.push(i);
      }
    }
    return indices;
  }, [items]);

  const activeIndex = useMemo(() => {
    if (enabledIndices.includes(focusedIndex)) return focusedIndex;
    return enabledIndices[0] ?? -1;
  }, [enabledIndices, focusedIndex]);

  const setActiveIndex = useCallback(
    (index: number) => {
      if (enabledIndices.includes(index) && !isElementDisabled(itemRefs.current[index])) {
        setFocusedIndex(index);
      }
    },
    [enabledIndices]
  );

  const getTabIndex = useCallback((index: number): 0 | -1 => (index === activeIndex ? 0 : -1), [activeIndex]);

  const getItemRef = useCallback(
    (index: number) => (element: HTMLButtonElement | null) => {
      itemRefs.current[index] = element;
    },
    []
  );

  const handleFocus = useCallback(
    (index: number) => {
      if (!items[index]?.disabled && !isElementDisabled(itemRefs.current[index])) {
        setFocusedIndex(index);
      }
    },
    [items]
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;

      const navIndices = enabledIndices.filter((index) => !isElementDisabled(itemRefs.current[index]));
      if (navIndices.length === 0) return;

      const supportsHorizontal = orientation === 'horizontal' || orientation === 'both';
      const supportsVertical = orientation === 'vertical' || orientation === 'both';
      const isNext =
        (supportsHorizontal && event.key === 'ArrowRight') || (supportsVertical && event.key === 'ArrowDown');
      const isPrev =
        (supportsHorizontal && event.key === 'ArrowLeft') || (supportsVertical && event.key === 'ArrowUp');

      const currentPos = navIndices.indexOf(currentIndex);
      let nextPos: number;

      if (isNext) {
        nextPos = currentPos < 0 ? 0 : (currentPos + 1) % navIndices.length;
      } else if (isPrev) {
        nextPos =
          currentPos < 0 ? navIndices.length - 1 : (currentPos - 1 + navIndices.length) % navIndices.length;
      } else if (event.key === 'Home') {
        nextPos = 0;
      } else if (event.key === 'End') {
        nextPos = navIndices.length - 1;
      } else {
        return;
      }

      const nextIndex = navIndices[nextPos];
      if (nextIndex === undefined) return;

      event.preventDefault();
      event.stopPropagation();
      setFocusedIndex(nextIndex);
      itemRefs.current[nextIndex]?.focus();
    },
    [enabledIndices, orientation]
  );

  return {
    activeIndex,
    setActiveIndex,
    getTabIndex,
    getItemRef,
    handleFocus,
    handleKeyDown,
  };
}
