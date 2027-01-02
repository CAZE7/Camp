'use client';

import {
  Children,
  Fragment,
  createContext,
  isValidElement,
  useContext,
  useMemo,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { cn } from '@/lib/utils';
import {
  useRovingRadioGroup,
  type RovingRadioOption,
  type UseRovingRadioGroupOptions,
  type UseRovingRadioGroupResult,
} from './useRovingRadioGroup';

export {
  useRovingRadioGroup,
  type RovingRadioOption,
  type UseRovingRadioGroupOptions,
  type UseRovingRadioGroupResult,
};

type RadioValue = string | number;

interface RadioCardGroupContextValue {
  readonly value: RadioValue;
  readonly indexByValue: ReadonlyMap<RadioValue, number>;
  readonly getTabIndex: (index: number) => 0 | -1;
  readonly getItemRef: (index: number) => (element: HTMLButtonElement | null) => void;
  readonly handleKeyDown: (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => void;
  readonly handleClick: (optionValue: RadioValue, optionDisabled?: boolean) => void;
}

const RadioCardGroupContext = createContext<RadioCardGroupContextValue | null>(null);

interface OptionCandidateProps {
  readonly value?: RadioValue;
  readonly disabled?: boolean;
  readonly children?: ReactNode;
}

function collectOptions<T extends RadioValue>(nodes: ReactNode, out: RovingRadioOption<T>[]): void {
  Children.forEach(nodes, (child) => {
    if (!isValidElement<OptionCandidateProps>(child)) return;
    if (child.type === Fragment) {
      collectOptions(child.props.children, out);
      return;
    }
    if (child.props.value !== undefined) {
      out.push({
        value: child.props.value as T,
        disabled: Boolean(child.props.disabled),
      });
    }
  });
}

export interface RadioCardGroupProps<T extends RadioValue> {
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly readOnly?: boolean;
  readonly 'aria-label'?: string;
  readonly 'aria-labelledby'?: string;
  readonly 'aria-describedby'?: string;
  readonly 'data-testid'?: string;
  readonly className?: string;
  readonly children: ReactNode;
}

/**
 * Reusable accessible radiogroup primitive (`role="radiogroup"`) backed by `useRovingRadioGroup`.
 * Supports arbitrary card, badge, or segmented-button layouts via `<RadioCardOption>` children.
 */
export function RadioCardGroup<T extends RadioValue>({
  value,
  onChange,
  readOnly = false,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'data-testid': dataTestId,
  className,
  children,
}: RadioCardGroupProps<T>) {
  const options = useMemo(() => {
    const collected: RovingRadioOption<T>[] = [];
    collectOptions(children, collected);
    return collected;
  }, [children]);

  const indexByValue = useMemo(() => {
    const map = new Map<RadioValue, number>();
    options.forEach((option, index) => {
      map.set(option.value, index);
    });
    return map;
  }, [options]);

  const roving = useRovingRadioGroup({
    options,
    value,
    onChange,
    readOnly,
  });

  const contextValue = useMemo<RadioCardGroupContextValue>(
    () => ({
      value,
      indexByValue,
      getTabIndex: roving.getTabIndex,
      getItemRef: roving.getItemRef,
      handleKeyDown: roving.handleKeyDown,
      handleClick: (optionValue, optionDisabled) => {
        roving.handleClick(optionValue as T, optionDisabled);
      },
    }),
    [indexByValue, roving, value]
  );

  return (
    <RadioCardGroupContext.Provider value={contextValue}>
      <div
        role="radiogroup"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-readonly={readOnly || undefined}
        data-testid={dataTestId}
        className={className}
      >
        {children}
      </div>
    </RadioCardGroupContext.Provider>
  );
}

export interface RadioCardOptionProps<T extends RadioValue> extends Omit<
  ComponentPropsWithoutRef<'button'>,
  'value' | 'children' | 'type' | 'role' | 'onClick' | 'onKeyDown'
> {
  readonly value: T;
  readonly selectedClassName?: string;
  readonly unselectedClassName?: string;
  readonly children: ReactNode | ((state: { readonly selected: boolean }) => ReactNode);
}

export function RadioCardOption<T extends RadioValue>({
  value,
  disabled,
  className,
  selectedClassName,
  unselectedClassName,
  children,
  ...rest
}: RadioCardOptionProps<T>) {
  const ctx = useContext(RadioCardGroupContext);
  if (!ctx) {
    throw new Error('RadioCardOption must be rendered inside a RadioCardGroup.');
  }

  const index = ctx.indexByValue.get(value) ?? -1;
  const selected = ctx.value === value;

  return (
    <button
      {...rest}
      ref={ctx.getItemRef(index)}
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={ctx.getTabIndex(index)}
      disabled={disabled}
      onClick={() => ctx.handleClick(value, disabled)}
      onKeyDown={(event) => ctx.handleKeyDown(event, index)}
      className={cn(
        'transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        !selected && 'border-control-border',
        className,
        selected ? selectedClassName : unselectedClassName
      )}
    >
      {typeof children === 'function' ? children({ selected }) : children}
    </button>
  );
}
