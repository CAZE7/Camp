'use client';

import { CircuitBoard, Ruler, ShieldCheck } from 'lucide-react';
import type { PlannerMode } from '../../../store/slices/types';

/**
 * PlannerModeSwitch — die drei Fragen des Planers, getrennt (V2-UX-001).
 *
 * Vorher beantwortete ein Bildschirm gleichzeitig „was gehört zusammen?",
 * „wo liegt es?" und „stimmt es?". Das Ergebnis war ein Plan, auf dem
 * Topologie, Kabelweg und Befunde um dieselbe Fläche konkurrierten — und auf
 * dem niemand sah, welche Frage er gerade bearbeitet.
 *
 * Der Modus ändert ausschließlich die ANZEIGE. Er verändert weder Topologie
 * noch Geometrie (ADR 0008). Deshalb ist er auch kein „Bearbeitungsmodus":
 * Es gibt nichts, was man in einem Modus kann und im anderen nicht.
 */

export const PLANNER_MODES: readonly {
  mode: PlannerMode;
  label: string;
  /** Kurzwort für die segmentierte Leiste unter 768 px. */
  short: string;
  question: string;
  Icon: typeof CircuitBoard;
}[] = [
  {
    mode: 'planung',
    label: 'Planung',
    short: 'Plan',
    question: 'Was gehört elektrisch zusammen? (Bänke, Stromkreise, Verbindungen)',
    Icon: CircuitBoard,
  },
  {
    mode: 'physisch',
    label: 'Physisch',
    short: 'Lage',
    question: 'Wo liegt es? (Einbauorte, Leitungslängen, Kabelführung)',
    Icon: Ruler,
  },
  {
    mode: 'pruefung',
    label: 'Prüfung',
    short: 'Prüf',
    question: 'Stimmt es? (Befunde, Grenzen, offene Entscheidungen)',
    Icon: ShieldCheck,
  },
];

type PlannerModeSwitchProps = {
  mode: PlannerMode;
  onSelect: (mode: PlannerMode) => void;
};

export function PlannerModeSwitch({ mode, onSelect }: PlannerModeSwitchProps) {
  return (
    <div
      role="group"
      aria-label="Arbeitsmodus"
      className="flex w-full items-stretch gap-0.5 border border-rule-strong bg-surface-panel p-0.5 sm:w-auto"
    >
      {PLANNER_MODES.map((option) => {
        const active = option.mode === mode;
        return (
          <button
            key={option.mode}
            type="button"
            data-testid={`planner-mode-${option.mode}`}
            aria-pressed={active}
            // WCAG 2.5.3: Je nach Breite steht `label` oder `short` da — der Name
            // enthält beide als ganze Wörter. Klammern gingen nicht: Text darin
            // zählt beim Abgleich nicht zum Namen.
            aria-label={`${option.label}, ${option.short}`}
            title={option.question}
            onClick={() => onSelect(option.mode)}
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
