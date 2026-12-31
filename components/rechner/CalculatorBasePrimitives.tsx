'use client';

import type { ReactNode } from 'react';

import { DecimalInput } from '@/components/ui/DecimalInput';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

/**
 * Domänenfreie Basis-UI-Bausteine für alle Dimensionierungsrechner
 * (Elektro-Rechner und Heizlast-Rechner).
 *
 * Bewusst ohne Laufzeit-Importe aus `lib/cableSizing` oder anderen
 * Elektro-Rechenmodulen, damit Nicht-Elektro-Werkzeuge wie `/tools/heizung/`
 * keine fremden Rechenmodule im initialen JS-Bundle laden (`rechner-sizing-bundle`).
 */

export type CalculatorPanelState =
  { kind: 'empty' } | { kind: 'invalid'; message: string } | { kind: 'result' };

export function CalculatorStaleBanner() {
  return (
    <p className="border border-rule bg-bone px-3 py-2 text-xs text-ink-soft">
      Letztes gültiges Ergebnis — Eingabe vervollständigen.
    </p>
  );
}

export function CalculatorField({
  id,
  label,
  labelSuffix,
  unit,
  inputClassName,
  value,
  onChange,
  onBlur,
  name,
  placeholder,
  min,
  max,
  step,
  invalid = false,
  error,
  hint,
  hintId,
  errorId,
  spacing = 'default',
}: {
  id: string;
  label: string;
  labelSuffix?: ReactNode;
  unit?: string;
  inputClassName?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  name?: string;
  placeholder?: string;
  min?: number | string;
  max?: number | string;
  step?: number | string;
  invalid?: boolean;
  error?: string;
  hint?: ReactNode;
  hintId?: string;
  errorId?: string;
  spacing?: 'default' | 'compact';
}) {
  const isInvalid = invalid || !!error;
  const resolvedHintId = hint ? (hintId ?? `${id}-hinweis`) : undefined;
  const resolvedErrorId = error ? `${id}-fehler` : isInvalid ? errorId : undefined;
  const unitId = unit ? `${id}-einheit` : undefined;
  const describedBy =
    resolvedHintId && resolvedErrorId
      ? `${resolvedHintId} ${resolvedErrorId}`
      : (resolvedHintId ?? resolvedErrorId ?? unitId);

  const inputElement = (
    <DecimalInput
      id={id}
      name={name}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      aria-invalid={isInvalid || undefined}
      aria-describedby={describedBy}
      placeholder={placeholder}
      className={cn(unit && 'pr-10', inputClassName)}
    />
  );

  return (
    <div className={cn('min-w-0', spacing === 'compact' ? 'space-y-1' : 'space-y-2')}>
      {labelSuffix ? (
        <div className="flex items-center gap-2">
          <Label htmlFor={id}>{label}</Label>
          {labelSuffix}
        </div>
      ) : (
        <Label htmlFor={id}>{label}</Label>
      )}
      {unit ? (
        <div className="relative">
          {inputElement}
          <span
            id={unitId}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm font-semibold text-ink-soft"
          >
            {unit}
          </span>
        </div>
      ) : (
        inputElement
      )}
      {hint && (
        <p id={resolvedHintId} className="caption-xs text-ink-soft">
          {hint}
        </p>
      )}
      {error && (
        <p id={resolvedErrorId} role="alert" className="caption-xs font-medium text-signal">
          {error}
        </p>
      )}
    </div>
  );
}
