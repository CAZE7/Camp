'use client';

import type React from 'react';
import { Cable, Table2, Workflow } from 'lucide-react';
import type { PlanView } from '../../../store/slices/types';

export const PLAN_VIEWS: readonly {
  view: PlanView;
  label: string;
  /** Kurzwort für schmale Ansichten (< 768 px). */
  short: string;
  description: string;
  Icon: typeof Cable;
}[] = [
  {
    view: 'detail',
    label: 'Detailplan',
    short: 'Detail',
    description: 'Vollständiger mehrpoliger Schaltplan mit allen Einzeladern',
    Icon: Cable,
  },
  {
    view: 'single-line',
    label: 'Einlinien',
    short: '1-Linie',
    description: 'Einlinien-Übersicht mit gebündelten Leitungen, Adernzahl-Kerben und Funktionszonen',
    Icon: Workflow,
  },
  {
    view: 'circuits',
    label: 'Stromkreise',
    short: 'Kreise',
    description: 'Synchronisierte Stromkreistabelle mit Sicherungen, Kabeln, Ah/Tag und CSV-Export',
    Icon: Table2,
  },
];

type PlanViewSwitchProps = {
  view: PlanView;
  onSelect: (view: PlanView) => void;
};

/**
 * Segmentierter Umschalter für die Darstellungsart des Elektrikplans
 * (`Detailplan` / `Einlinien` / `Stromkreise`).
 *
 * Erfüllt dieselben Touch- (≥ 44 px), Tastatur- (Pfeiltasten, Home/End) und
 * WCAG-2.5.3-Regeln wie `PlannerModeSwitch`.
 */
export function PlanViewSwitch({ view, onSelect }: PlanViewSwitchProps) {
  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % PLAN_VIEWS.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + PLAN_VIEWS.length) % PLAN_VIEWS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = PLAN_VIEWS.length - 1;

    if (nextIndex === null) return;
    event.preventDefault();
    const target = PLAN_VIEWS[nextIndex];
    if (!target) return;
    onSelect(target.view);
    const parent = event.currentTarget.parentElement;
    const nextButton = parent?.querySelectorAll<HTMLButtonElement>('button')[nextIndex];
    nextButton?.focus();
  };

  return (
    <div
      role="group"
      aria-label="Darstellungsart"
      data-testid="plan-view-switch"
      className="flex w-full items-stretch gap-0.5 border border-rule-strong bg-surface-panel p-0.5 sm:w-auto"
    >
      {PLAN_VIEWS.map((option, index) => {
        const active = option.view === view;
        return (
          <button
            key={option.view}
            type="button"
            data-testid={`plan-view-${option.view}`}
            aria-pressed={active}
            // WCAG 2.5.3: Je nach Breite ist `label` oder `short` sichtbar —
            // beide stehen als ganze Wörter im zugänglichen Namen.
            aria-label={`${option.label}, ${option.short}`}
            title={option.description}
            onClick={() => onSelect(option.view)}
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
