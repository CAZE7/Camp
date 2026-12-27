'use client';

import { useCallback, useMemo, useRef, type KeyboardEvent } from 'react';

export interface RovingRadioOption<T extends string | number> {
  readonly value: T;
  readonly disabled?: boolean;
}

export interface UseRovingRadioGroupOptions<T extends string | number> {
  readonly options: readonly RovingRadioOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly readOnly?: boolean;
}

export interface UseRovingRadioGroupResult<T extends string | number> {
  readonly activeTabStopIndex: number;
  readonly getTabIndex: (index: number) => 0 | -1;
  readonly getItemRef: (index: number) => (element: HTMLButtonElement | null) => void;
  readonly handleKeyDown: (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => void;
  readonly handleClick: (optionValue: T, optionDisabled?: boolean) => void;
}

/**
 * Shared roving-tabIndex and keyboard navigation hook for custom ARIA radiogroups
 * (WCAG 2.2 SC 2.1.1 / SC 4.1.2, techniques G202 / G90).
 *
 * - Keeps exactly one enabled radio in the Tab sequence (`tabIndex={0}`) and `-1` on siblings.
 * - Handles ArrowRight, ArrowDown, ArrowLeft, ArrowUp, Home, and End with circular wrapping
 *   across enabled options and immediate focus transfer.
 * - In `readOnly` mode, arrow/Home/End keys move focus for inspection without invoking `onChange`.
 */
export function useRovingRadioGroup<T extends string | number>({
  options,
  value,
  onChange,
  readOnly = false,
}: UseRovingRadioGroupOptions<T>): UseRovingRadioGroupResult<T> {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const enabledIndices = useMemo(() => {
    const indices: number[] = [];
    for (let i = 0; i < options.length; i += 1) {
      if (!options[i]?.disabled) {
        indices.push(i);
      }
    }
    return indices;
  }, [options]);

  const activeTabStopIndex = useMemo(() => {
    const checkedIndex = options.findIndex((option) => option.value === value && !option.disabled);
    if (checkedIndex >= 0) return checkedIndex;
    return enabledIndices[0] ?? -1;
  }, [enabledIndices, options, value]);

  const getTabIndex = useCallback(
    (index: number): 0 | -1 => (index === activeTabStopIndex ? 0 : -1),
    [activeTabStopIndex]
  );

  const getItemRef = useCallback(
    (index: number) => (element: HTMLButtonElement | null) => {
      itemRefs.current[index] = element;
    },
    []
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      if (enabledIndices.length === 0) return;

      const currentPos = enabledIndices.indexOf(currentIndex);
      let nextPos: number;

      switch (event.key) {
        case 'ArrowRight':
        case 'ArrowDown':
          nextPos = currentPos < 0 ? 0 : (currentPos + 1) % enabledIndices.length;
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
          nextPos =
            currentPos < 0
              ? enabledIndices.length - 1
              : (currentPos - 1 + enabledIndices.length) % enabledIndices.length;
          break;
        case 'Home':
          nextPos = 0;
          break;
        case 'End':
          nextPos = enabledIndices.length - 1;
          break;
        default:
          return;
      }

      const nextIndex = enabledIndices[nextPos];
      if (nextIndex === undefined) return;
      const nextOption = options[nextIndex];
      if (!nextOption) return;

      event.preventDefault();
      itemRefs.current[nextIndex]?.focus();

      if (!readOnly) {
        onChange(nextOption.value);
      }
    },
    [enabledIndices, onChange, options, readOnly]
  );

  const handleClick = useCallback(
    (optionValue: T, optionDisabled?: boolean) => {
      if (readOnly || optionDisabled) return;
      onChange(optionValue);
    },
    [onChange, readOnly]
  );

  return {
    activeTabStopIndex,
    getTabIndex,
    getItemRef,
    handleKeyDown,
    handleClick,
  };
}
