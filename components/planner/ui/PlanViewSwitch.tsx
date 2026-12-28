'use client';

import { Cable, Table2, Workflow } from 'lucide-react';
import type { PlanView } from '../../../store/slices/types';
import { PlannerSegmentedSwitch, type PlannerSegmentedSwitchOption } from './PlannerSegmentedSwitch';

export const PLAN_VIEWS: readonly {
  view: PlanView;
  label: string;
  /** Kurzwort für schmale Ansichten (< 768 px). */
  short: string;
  description: string;
  testId: string;
  Icon: typeof Cable;
}[] = [
  {
    view: 'detail',
    label: 'Detailplan',
    short: 'Detail',
    description: 'Vollständiger mehrpoliger Schaltplan mit allen Einzeladern',
    testId: 'plan-view-detail',
    Icon: Cable,
  },
  {
    view: 'single-line',
    label: 'Einlinien',
    short: '1-Linie',
    description: 'Einlinien-Übersicht mit gebündelten Leitungen, Adernzahl-Kerben und Funktionszonen',
    testId: 'plan-view-single-line',
    Icon: Workflow,
  },
  {
    view: 'circuits',
    label: 'Stromkreise',
    short: 'Kreise',
    description: 'Synchronisierte Stromkreistabelle mit Sicherungen, Kabeln, Ah/Tag und CSV-Export',
    testId: 'plan-view-circuits',
    Icon: Table2,
  },
];

const PLAN_VIEW_OPTIONS: readonly PlannerSegmentedSwitchOption<PlanView>[] = PLAN_VIEWS.map((option) => ({
  value: option.view,
  label: option.label,
  short: option.short,
  title: option.description,
  testId: option.testId,
  Icon: option.Icon,
}));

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
  return (
    <PlannerSegmentedSwitch
      groupLabel="Darstellungsart"
      groupTestId="plan-view-switch"
      options={PLAN_VIEW_OPTIONS}
      value={view}
      onSelect={onSelect}
    />
  );
}
