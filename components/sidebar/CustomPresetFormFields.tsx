'use client';

import type React from 'react';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import { DecimalInput } from '../ui/DecimalInput';
import { isPendingDecimalText } from '../ui/ValidatingInput';
import { formatNumericBoundsError, isNumericValueWithinBounds } from '../../lib/domain/customPresets';
import type { NumericFieldBounds } from '../../lib/nodeSchema';

export function parseOptionalNumber(raw: string): number | undefined {
  const trimmed = raw.trim().replace(',', '.');
  if (trimmed === '') return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function numValue(data: Record<string, unknown>, key: string): string {
  const val = data[key];
  return typeof val === 'number' && Number.isFinite(val) ? String(val) : '';
}

export function strValue(data: Record<string, unknown>, key: string): string {
  const val = data[key];
  return typeof val === 'string' ? val : '';
}

export function DraftDecimalInput({
  value,
  onValueChange,
  onFocus,
  onBlur,
  ...props
}: Omit<React.ComponentProps<typeof DecimalInput>, 'value' | 'onChange'> & {
  value: string;
  onValueChange: (value: number | undefined) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  const [prevValue, setPrevValue] = useState(value);

  if (prevValue !== value) {
    setPrevValue(value);
    if (!focused) {
      setDraft(value);
    }
  }

  return (
    <DecimalInput
      {...props}
      value={draft}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onChange={(event) => {
        const nextText = event.target.value;
        setDraft(nextText);
        if (nextText.trim() === '') {
          onValueChange(undefined);
          return;
        }
        if (isPendingDecimalText(nextText)) {
          return;
        }
        const parsed = parseOptionalNumber(nextText);
        if (parsed !== undefined) {
          onValueChange(parsed);
        }
      }}
      onBlur={(event) => {
        setFocused(false);
        const trimmed = draft.trim();
        if (trimmed === '') {
          setDraft('');
          if (value !== '') {
            onValueChange(undefined);
          }
        } else {
          const parsed = parseOptionalNumber(trimmed);
          if (parsed !== undefined) {
            onValueChange(parsed);
            setDraft(String(parsed));
          } else {
            setDraft(value);
          }
        }
        onBlur?.(event);
      }}
    />
  );
}

export function NumberField({
  id,
  label,
  value,
  bounds,
  error,
  placeholder,
  inputClassName,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  bounds?: NumericFieldBounds | null;
  error?: string;
  placeholder?: string;
  inputClassName?: string;
  onChange: (value: number | undefined) => void;
}) {
  const parsed = parseOptionalNumber(value);
  const boundsError =
    bounds && parsed !== undefined && !isNumericValueWithinBounds(parsed, bounds)
      ? formatNumericBoundsError(bounds)
      : undefined;
  const activeError = error ?? boundsError;
  const errorId = `${id}-error`;

  return (
    <div className="flex flex-col">
      <label htmlFor={id} className="mb-1 text-xs font-medium text-foreground">
        {label}
      </label>
      <DraftDecimalInput
        id={id}
        min={bounds?.min}
        max={bounds?.max}
        placeholder={placeholder}
        aria-invalid={activeError ? 'true' : undefined}
        aria-describedby={activeError ? errorId : undefined}
        value={value}
        onValueChange={onChange}
        className={cn(
          'h-9 rounded border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:outline-none md:text-xs',
          activeError
            ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive'
            : 'border-control-border focus-visible:border-ring focus-visible:ring-ring',
          inputClassName
        )}
      />
      {activeError && (
        <p id={errorId} className="mt-1 text-xs font-medium text-destructive">
          {activeError}
        </p>
      )}
    </div>
  );
}
