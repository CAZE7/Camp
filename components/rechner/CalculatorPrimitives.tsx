'use client';

import type { ReactNode } from 'react';

import {
  CalculatorField,
  CalculatorStaleBanner,
  type CalculatorPanelState,
} from '@/components/rechner/CalculatorBasePrimitives';
import { Label } from '@/components/ui/label';
import { SYSTEM_VOLTAGES } from '@/lib/cableSizing';
import { cn } from '@/lib/utils';

export { CalculatorField, CalculatorStaleBanner, type CalculatorPanelState };

/**
 * Gemeinsame, zusammensetzbare UI-Bausteine der sechs Elektro-Dimensionierungsrechner.
 */

export const CALCULATOR_SELECT_CLASS =
  'h-11 w-full border border-control-border bg-bone px-2.5 text-base text-ink outline-none focus-visible:border-ink focus-visible:ring-2 focus-visible:ring-ink md:text-sm';

export function CalculatorShell({ inputs, result }: { inputs: ReactNode; result: ReactNode }) {
  return (
    <div className="grid border-y border-rule bg-bone md:grid-cols-2">
      <div className="min-w-0 space-y-5 px-4 py-5 md:p-6">{inputs}</div>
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
  errorId?: string;
  sticky?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex min-h-64 min-w-0 flex-col border-t border-rule bg-surface-raised px-4 py-5 md:border-t-0 md:border-l md:p-6 print:break-inside-avoid',
        sticky && 'md:sticky md:top-20 md:self-start print:static'
      )}
    >
      {state.kind === 'empty' ? (
        <p className="text-md text-ink-soft">{emptyMessage}</p>
      ) : state.kind === 'invalid' ? (
        <p id={errorId} className="text-md text-signal">
          {state.message}
        </p>
      ) : (
        children
      )}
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
          <option key={v} value={v}>
            {v} V
          </option>
        ))}
      </select>
      {hint && <p className="caption-xs text-ink-soft">{hint}</p>}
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
      <div className="flex flex-wrap justify-between gap-2 text-xs text-ink-soft">
        <span className="font-medium">{label}</span>
        {contextNote && <span>{contextNote}</span>}
      </div>
      <div
        role="group"
        aria-label="Schnellauswahl"
        className={cn('grid grid-cols-1 gap-2', presets.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3')}
      >
        {presets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            aria-pressed={preset.active}
            onClick={preset.onSelect}
            className={cn(
              'min-w-0 border px-2.5 py-2 text-left text-xs leading-snug text-ink transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide sm:text-center',
              preset.active
                ? 'border-ink bg-surface-hover font-medium'
                : 'border-control-border bg-surface-raised hover:border-ink'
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
  stale = false,
}: {
  items: readonly (readonly [label: ReactNode, value: ReactNode])[];
  stale?: boolean;
}) {
  return (
    <dl className="space-y-2 text-base">
      {items.map(([label, value], index) => (
        <div
          key={typeof label === 'string' ? label : index}
          className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-rule pt-2"
        >
          <dt className="min-w-0 text-ink-soft">{label}</dt>
          <dd
            className={cn('min-w-0 text-right font-mono tabular-nums', stale ? 'text-ink-soft' : 'text-ink')}
          >
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
