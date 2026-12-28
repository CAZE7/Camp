'use client';
import { useId, type KeyboardEvent } from 'react';

export interface InlineNodeInputProps {
  /** Sichtbare (Metrik) oder sr-only (Titel) Beschriftung für das native `<label>`. */
  label: string;
  /** Aktueller Eingabewert. */
  value: string;
  /** Änderungs-Callback mit dem neuen Zeichenkettenwert. */
  onChange: (value: string) => void;
  /** Blur-Handler zum Übernehmen des Werts. */
  onBlur: () => void;
  /** KeyDown-Handler (Enter übernimmt, Escape bricht ab). */
  onKeyDown: (event: KeyboardEvent) => void;
  /**
   * Darstellungsvariante:
   * - `title`: Überschrift-Eingabe mit `<label className="sr-only">`
   * - `metric`: Kennwert-Zeile mit sichtbarem Präfix und optionaler Einheit
   */
  variant: 'title' | 'metric';
  /** Optionale Einheit hinter dem Metrik-Eingabefeld (z. B. `Ah`, `A`, `W`, `V`, `h/Tag`). */
  unit?: string;
  /** HTML-Input-Typ (Standard: `text`). */
  type?: 'text' | 'number';
  /** Optionale Überschreibung der CSS-Klassen des `<input>`. */
  className?: string;
  /** Versteckt das sichtbare Präfix-Span bei `variant="metric"` visuell (`sr-only`), behält aber das native `<label>`. */
  hideLabel?: boolean;
}

const TITLE_INPUT_CLASS =
  'mb-2 min-h-11 w-full rounded border border-border px-1 text-center text-sm font-bold';
const METRIC_INPUT_CLASS = 'min-h-11 w-16 rounded border border-border px-1 text-xs';

export function InlineNodeInput({
  label,
  value,
  onChange,
  onBlur,
  onKeyDown,
  variant,
  unit,
  type = 'text',
  className,
  hideLabel = false,
}: InlineNodeInputProps) {
  const inputId = useId();

  if (variant === 'metric') {
    return (
      <label htmlFor={inputId} className="flex items-center gap-1">
        <span className={hideLabel ? 'sr-only' : undefined}>{label}</span>
        <input
          id={inputId}
          autoFocus
          type={type}
          className={className ?? METRIC_INPUT_CLASS}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          onKeyDown={onKeyDown}
        />
        {unit ? <span>{unit}</span> : null}
      </label>
    );
  }

  return (
    <>
      <label htmlFor={inputId} className="sr-only">
        {label}
      </label>
      <input
        id={inputId}
        autoFocus
        type={type}
        className={className ?? TITLE_INPUT_CLASS}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
    </>
  );
}
