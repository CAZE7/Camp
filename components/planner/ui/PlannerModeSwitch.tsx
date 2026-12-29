'use client';

import { CircuitBoard, Ruler, ShieldCheck } from 'lucide-react';
import type { PlannerMode } from '../../../store/slices/types';
import { PlannerSegmentedSwitch, type PlannerSegmentedSwitchOption } from './PlannerSegmentedSwitch';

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
  testId: string;
  Icon: typeof CircuitBoard;
}[] = [
  {
    mode: 'planung',
    label: 'Planung',
    short: 'Plan',
    question: 'Was gehört elektrisch zusammen? (Bänke, Stromkreise, Verbindungen)',
    testId: 'planner-mode-planung',
    Icon: CircuitBoard,
  },
  {
    mode: 'physisch',
    label: 'Physisch',
    short: 'Lage',
    question: 'Wo liegt es? (Einbauorte, Leitungslängen, Kabelführung)',
    testId: 'planner-mode-physisch',
    Icon: Ruler,
  },
  {
    mode: 'pruefung',
    label: 'Prüfung',
    short: 'Prüf',
    question: 'Stimmt es? (Befunde, Grenzen, offene Entscheidungen)',
    testId: 'planner-mode-pruefung',
    Icon: ShieldCheck,
  },
];

const PLANNER_MODE_OPTIONS: readonly PlannerSegmentedSwitchOption<PlannerMode>[] = PLANNER_MODES.map(
  (option) => ({
    value: option.mode,
    label: option.label,
    short: option.short,
    title: option.question,
    testId: option.testId,
    Icon: option.Icon,
  })
);

type PlannerModeSwitchProps = {
  mode: PlannerMode;
  onSelect: (mode: PlannerMode) => void;
};

export function PlannerModeSwitch({ mode, onSelect }: PlannerModeSwitchProps) {
  return (
    <PlannerSegmentedSwitch
      groupLabel="Arbeitsmodus"
      options={PLANNER_MODE_OPTIONS}
      value={mode}
      onSelect={onSelect}
    />
  );
}
