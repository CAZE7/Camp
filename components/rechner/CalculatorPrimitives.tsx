'use client';

import type { ReactNode } from 'react';

import { DecimalInput } from '@/components/ui/DecimalInput';
import { Label } from '@/components/ui/label';
import { SYSTEM_VOLTAGES } from '@/lib/cableSizing';
import { cn } from '@/lib/utils';

/**
 * Gemeinsame, zusammensetzbare UI-Bausteine der fünf Elektro-Dimensionierungsrechner.
 */

export const CALCULATOR_SELECT_CLASS =
  'h-11 w-full border border-control-border bg-bone px-2.5 text-base text-ink outline-none focus-visible:border-ink focus-visible:ring-2 focus-visible:ring-ink md:text-sm';

type CalculatorPanelState = { kind: 'empty' } | { kind: 'invalid'; message: string } | { kind: 'result' };

export function CalculatorShell({ inputs, result }: { inputs: ReactNode; result: ReactNode }) {
  return (
    <div className="grid gap-6 border border-rule bg-bone p-5 md:grid-cols-2 md:p-6">
      <div className="space-y-5">{inputs}</div>
      {result}
    </div>
  );
}

export function CalculatorResultPanel({
  state,
  emptyMessage,
  errorId,
  sticky = false,
  children,
}: {
  state: CalculatorPanelState;
  emptyMessage: string;
  errorId: string;
  sticky?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex min-h-64 flex-col justify-start border border-rule bg-surface-raised p-5',
        sticky && 'md:sticky md:top-20 md:self-start'
      )}
    >
      {state.kind === 'empty' && <p className="text-md text-ink-soft">{emptyMessage}</p>}
      {state.kind === 'invalid' && (
        <p id={errorId} className="text-md text-signal">
          {state.message}
        </p>
      )}
      {state.kind === 'result' && children}
    </div>
  );
}

export function SystemVoltageSelect({
  id,
  value,
  onChange,
  hint,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Systemspannung</Label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={CALCULATOR_SELECT_CLASS}
      >
        {SYSTEM_VOLTAGES.map((v) => (
          <option key={v} value={String(v)}>
            {v} V
          </option>
        ))}
      </select>
      {hint && <p className="caption-xs text-ink-soft">{hint}</p>}
    </div>
  );
}

export function CalculatorField({
  id,
  label,
  value,
  onChange,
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
  describeError,
  spacing = 'default',
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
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
  describeError?: boolean;
  spacing?: 'default' | 'compact';
}) {
  const isInvalid = invalid || !!error;
  const resolvedHintId = hint ? (hintId ?? `${id}-hinweis`) : undefined;
  const resolvedErrorId = error ? (errorId ?? `${id}-fehler`) : errorId;
  const linkError = (!!error || (describeError ?? isInvalid)) && !!resolvedErrorId;
  const describedBy =
    [resolvedHintId, linkError ? resolvedErrorId : undefined].filter(Boolean).join(' ') || undefined;

  return (
    <div className={spacing === 'compact' ? 'space-y-1' : 'space-y-2'}>
      <Label htmlFor={id}>{label}</Label>
      <DecimalInput
        id={id}
        name={name}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={isInvalid || undefined}
        aria-describedby={describedBy}
        placeholder={placeholder}
      />
      {hint && (
        <p id={resolvedHintId} className="caption-xs text-ink-soft">
          {hint}
        </p>
      )}
      {error && (
        <p id={resolvedErrorId} className="caption-xs font-medium text-signal">
          {error}
        </p>
      )}
    </div>
  );
}

export interface CalculatorPresetOption {
  readonly id: string;
  readonly label: string;
  readonly active: boolean;
  readonly onSelect: () => void;
}

export function CalculatorPresetStrip({
  label = 'Schnellauswahl:',
  contextNote,
  presets,
}: {
  label?: string;
  contextNote?: string;
  presets: readonly CalculatorPresetOption[];
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap justify-between gap-2">
        <span className="text-xs font-medium text-ink-soft">{label}</span>
        {contextNote && <span className="text-xs text-ink-soft">{contextNote}</span>}
      </div>
      <div role="group" aria-label="Schnellauswahl" className="flex flex-wrap gap-2">
        {presets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            aria-pressed={preset.active}
            onClick={preset.onSelect}
            className={cn(
              'border px-2.5 py-1.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide',
              preset.active
                ? 'border-ink bg-surface-hover font-medium text-ink'
                : 'border-control-border bg-surface-raised text-ink hover:border-ink'
            )}
          >
            {preset.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function CalculatorMetricList({
  items,
}: {
  items: readonly (readonly [label: ReactNode, value: ReactNode])[];
}) {
  return (
    <dl className="space-y-2 text-base">
      {items.map(([label, value], index) => (
        <div
          key={typeof label === 'string' ? label : index}
          className="flex items-baseline justify-between gap-4 border-t border-rule pt-2"
        >
          <dt className="text-ink-soft">{label}</dt>
          <dd className="font-mono text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
