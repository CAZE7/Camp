'use client';

import type React from 'react';
import { useRef } from 'react';

export interface PlannerSegmentedSwitchOption<T extends string> {
  value: T;
  label: string;
  /** Kurzwort für schmale Ansichten (< 768 px). */
  short: string;
  title: string;
  testId: string;
  Icon: React.ComponentType<{ 'aria-hidden'?: 'true' | boolean; className?: string }>;
}

export interface PlannerSegmentedSwitchProps<T extends string> {
  groupLabel: string;
  groupTestId?: string;
  options: readonly PlannerSegmentedSwitchOption<T>[];
  value: T;
  onSelect: (value: T) => void;
}

/**
 * Berechnet den Zielindex für Pfeiltasten- sowie Pos1/Ende-Navigation.
 * Gibt `null` zurück, wenn die Liste leer ist oder die Taste nicht navigiert.
 */
export function resolveSegmentedSwitchNextIndex(
  key: string,
  index: number,
  optionCount: number
): number | null {
  if (optionCount <= 0) return null;
  if (key === 'ArrowRight') return (index + 1) % optionCount;
  if (key === 'ArrowLeft') return (index - 1 + optionCount) % optionCount;
  if (key === 'Home') return 0;
  if (key === 'End') return optionCount - 1;
  return null;
}

/**
 * Gemeinsamer segmentierter Umschalter für die Planer-Werkzeugleisten
 * (z. B. `PlannerModeSwitch` und `PlanViewSwitch`).
 *
 * Erfüllt einheitliche Touch- (≥ 44 px), Tastatur- (Pfeiltasten, Home/End mit
 * gruppeninternem Fokuswechsel) und WCAG-2.5.3-Regeln.
 */
export function PlannerSegmentedSwitch<T extends string>({
  groupLabel,
  groupTestId,
  options,
  value,
  onSelect,
}: PlannerSegmentedSwitchProps<T>) {
  const groupRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const nextIndex = resolveSegmentedSwitchNextIndex(event.key, index, options.length);
    if (nextIndex === null) return;
    event.preventDefault();
    const target = options[nextIndex];
    if (!target) return;
    onSelect(target.value);
    const nextButton = groupRef.current?.querySelectorAll<HTMLButtonElement>('button')[nextIndex];
    nextButton?.focus();
  };

  return (
    <div
      ref={groupRef}
      role="group"
      aria-label={groupLabel}
      {...(groupTestId ? { 'data-testid': groupTestId } : {})}
      className="flex w-full items-stretch gap-0.5 border border-rule-strong bg-surface-panel p-0.5 sm:w-auto"
    >
      {options.map((option, index) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            data-testid={option.testId}
            aria-pressed={active}
            // WCAG 2.5.3: Je nach Breite ist `label` oder `short` sichtbar —
            // beide stehen als ganze Wörter im zugänglichen Namen.
            aria-label={`${option.label}, ${option.short}`}
            title={option.title}
            onClick={() => onSelect(option.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={`cad-btn min-h-11 min-w-0 flex-1 px-1.5 text-xs sm:flex-none sm:px-2.5 sm:text-sm ${active ? 'cad-btn--active' : ''}`}
          >
            <option.Icon aria-hidden="true" className="planner-mode-icon h-4 w-4 shrink-0" />
            <span className="planner-mode-label">{option.label}</span>
            <span className="planner-mode-short" aria-hidden="true">
              {option.short}
            </span>
          </button>
        );
      })}
    </div>
  );
}
