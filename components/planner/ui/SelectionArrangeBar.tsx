'use client';

import { useMemo, type ComponentType } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
} from 'lucide-react';
import type { AlignMode, DistributeMode } from '../../../lib/planner/alignDistribute';
import { useRovingFocus } from '../../ui/useRovingFocus';

export interface AlignActionDefinition {
  mode: AlignMode;
  label: string;
  testId: string;
  menuTestId: string;
  icon: ComponentType<{ className?: string }>;
}

export interface DistributeActionDefinition {
  mode: DistributeMode;
  label: string;
  shortLabel: string;
  testId: string;
  menuTestId: string;
  icon: ComponentType<{ className?: string }>;
}

export const ALIGN_ACTIONS: readonly AlignActionDefinition[] = [
  {
    mode: 'left',
    label: 'Links ausrichten',
    testId: 'arrange-align-left',
    menuTestId: 'action-align-left',
    icon: AlignStartVertical,
  },
  {
    mode: 'centerX',
    label: 'Horizontal zentrieren',
    testId: 'arrange-align-centerX',
    menuTestId: 'action-align-center-x',
    icon: AlignCenterVertical,
  },
  {
    mode: 'right',
    label: 'Rechts ausrichten',
    testId: 'arrange-align-right',
    menuTestId: 'action-align-right',
    icon: AlignEndVertical,
  },
  {
    mode: 'top',
    label: 'Oben ausrichten',
    testId: 'arrange-align-top',
    menuTestId: 'action-align-top',
    icon: AlignStartHorizontal,
  },
  {
    mode: 'centerY',
    label: 'Vertikal zentrieren',
    testId: 'arrange-align-centerY',
    menuTestId: 'action-align-center-y',
    icon: AlignCenterHorizontal,
  },
  {
    mode: 'bottom',
    label: 'Unten ausrichten',
    testId: 'arrange-align-bottom',
    menuTestId: 'action-align-bottom',
    icon: AlignEndHorizontal,
  },
];

export const DISTRIBUTE_ACTIONS: readonly DistributeActionDefinition[] = [
  {
    mode: 'horizontal',
    label: 'Horizontal verteilen',
    shortLabel: 'Horizontal',
    testId: 'arrange-distribute-horizontal',
    menuTestId: 'action-distribute-horizontal',
    icon: AlignHorizontalSpaceAround,
  },
  {
    mode: 'vertical',
    label: 'Vertikal verteilen',
    shortLabel: 'Vertikal',
    testId: 'arrange-distribute-vertical',
    menuTestId: 'action-distribute-vertical',
    icon: AlignVerticalSpaceAround,
  },
];

export interface SelectionArrangeBarProps {
  selectedCount: number;
  onAlign: (mode: AlignMode) => void;
  onDistribute: (mode: DistributeMode) => void;
}

export function SelectionArrangeBar({ selectedCount, onAlign, onDistribute }: SelectionArrangeBarProps) {
  const canDistribute = selectedCount >= 3;
  const rovingItems = useMemo(
    () => [
      ...ALIGN_ACTIONS.map(() => ({ disabled: false })),
      ...DISTRIBUTE_ACTIONS.map(() => ({ disabled: !canDistribute })),
    ],
    [canDistribute]
  );
  const { getTabIndex, getItemRef, handleFocus, handleKeyDown } = useRovingFocus({
    items: rovingItems,
    orientation: 'horizontal',
  });

  if (selectedCount < 2) return null;

  const distributeOffset = ALIGN_ACTIONS.length;

  return (
    <div
      role="toolbar"
      aria-label="Auswahl anordnen"
      data-testid="selection-arrange-bar"
      className="flex items-center gap-2 rounded border border-border bg-surface-panel px-3 py-1.5 shadow-[var(--cad-shadow-overlay)]"
    >
      <span
        data-testid="selection-arrange-count"
        className="font-mono text-xs font-medium whitespace-nowrap text-muted-foreground"
      >
        {selectedCount} Bauteile ausgewählt
      </span>

      <div className="h-4 w-px bg-border" aria-hidden="true" />

      <div className="flex items-center gap-0.5" role="group" aria-label="Ausrichten">
        {ALIGN_ACTIONS.map(({ mode, label, testId, icon: Icon }, index) => (
          <button
            key={mode}
            ref={getItemRef(index)}
            type="button"
            tabIndex={getTabIndex(index)}
            data-testid={testId}
            title={label}
            aria-label={label}
            onFocus={() => handleFocus(index)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            onClick={() => onAlign(mode)}
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-transparent text-muted-foreground transition-colors hover:border-control-border hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
          </button>
        ))}
      </div>

      <div className="h-4 w-px bg-border" aria-hidden="true" />

      <div className="flex items-center gap-0.5" role="group" aria-label="Verteilen">
        {DISTRIBUTE_ACTIONS.map(({ mode, label, testId, icon: Icon }, offset) => {
          const index = distributeOffset + offset;
          return (
            <button
              key={mode}
              ref={getItemRef(index)}
              type="button"
              tabIndex={getTabIndex(index)}
              data-testid={testId}
              title={canDistribute ? label : `${label} (mind. 3 Bauteile auswählen)`}
              aria-label={label}
              disabled={!canDistribute}
              onFocus={() => handleFocus(index)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              onClick={() => onDistribute(mode)}
              className="inline-flex h-7 w-7 items-center justify-center rounded border border-transparent text-muted-foreground transition-colors hover:border-control-border hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-transparent disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
