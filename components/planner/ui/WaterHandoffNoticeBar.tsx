'use client';

import { useMemo } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { SizingHandoffState } from '@/lib/sizingHandoff';
import { useDismissFocusHandoff } from './useDismissFocusHandoff';

/**
 * components/planner/ui/WaterHandoffNoticeBar.tsx — kompakte Hinweis-Leiste im
 * Wassermodus, wenn noch vorgemerkte Werte aus elektrischen Rechnern oder dem
 * Dach-Planer warten.
 *
 * Bleibt im Dokumentfluss (Desktop über der Statuszeile, Mobil über der
 * Meldungsleiste), hält den Nutzer im Wassermodus und bietet einen direkten
 * Wechsel zurück zur Elektrik oder das Verwerfen der Übergabe.
 */

export type WaterHandoffNoticeVariant = 'docked-desktop' | 'docked-mobile';

export interface WaterHandoffNoticeBarProps {
  variant: WaterHandoffNoticeVariant;
  handoff: SizingHandoffState;
  calculatedSolarWatts: number;
  pendingCount: number;
  onSwitchToElectric: () => void;
  onDismiss: () => void;
  onMinimize?: () => void;
  /** Optionales bevorzugtes Fokusziel beim Verwerfen, Minimieren oder Moduswechsel. */
  resolveReturnFocus?: () => HTMLElement | null;
}

function listPendingCategoryLabels(handoff: SizingHandoffState, calculatedSolarWatts: number): string[] {
  const labels: string[] = [];
  if (handoff.battery) labels.push('Batterie');
  if (handoff.roofSolar || handoff.solar || calculatedSolarWatts > 0) labels.push('Solar');
  if (handoff.inverter) labels.push('Wechselrichter');
  if (handoff.ladebooster) labels.push('Ladebooster');
  if (handoff.heater) labels.push('Heizung');
  if (handoff.cable) labels.push('Kabelquerschnitt');
  if (handoff.voltageDrop) labels.push('Spannungsfall');
  return labels;
}

export function WaterHandoffNoticeBar({
  variant,
  handoff,
  calculatedSolarWatts,
  pendingCount,
  onSwitchToElectric,
  onDismiss,
  onMinimize,
  resolveReturnFocus,
}: WaterHandoffNoticeBarProps) {
  const visible = pendingCount > 0;
  const { containerRef, wrapDismissAction } = useDismissFocusHandoff<HTMLElement>({
    visible,
    resolveReturnFocus,
  });

  const categorySummary = useMemo(
    () => listPendingCategoryLabels(handoff, calculatedSolarWatts).join(' · '),
    [calculatedSolarWatts, handoff]
  );

  if (!visible) return null;

  const handleDismiss = wrapDismissAction(onDismiss);
  const handleSwitchToElectric = wrapDismissAction(onSwitchToElectric);
  const handleMinimize = onMinimize ? wrapDismissAction(onMinimize) : undefined;

  const waitingText =
    pendingCount === 1
      ? '1 vorgemerkter Wert wartet in der Elektrik'
      : `${pendingCount} vorgemerkte Werte warten in der Elektrik`;

  if (variant === 'docked-desktop') {
    return (
      <section
        ref={containerRef}
        data-testid="water-handoff-notice-bar"
        data-variant={variant}
        role="region"
        aria-label="Hinweis zu vorgemerkter Elektrik-Übergabe"
        className="flex min-h-11 w-full shrink-0 items-center justify-between gap-4 border-t border-rule-strong bg-surface-panel px-4 py-1.5 text-xs text-foreground"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="kicker shrink-0 text-copper">Schaltplan-Übergabe</span>
          <span className="truncate font-medium text-ink">{waitingText}</span>
          {categorySummary && (
            <span className="hidden shrink-0 text-ink-soft lg:inline">{categorySummary}</span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleDismiss}
            data-testid="water-handoff-dismiss"
            className="h-7 px-2.5 text-xs"
          >
            Verwerfen
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleSwitchToElectric}
            data-testid="water-handoff-switch-electric"
            className="h-7 px-3 text-xs"
          >
            Zur Elektrik wechseln
          </Button>
          <button
            type="button"
            onClick={handleDismiss}
            data-testid="water-handoff-close"
            aria-label="Übergabe verwerfen"
            className="flex h-7 w-7 shrink-0 items-center justify-center border border-control-border bg-paper text-ink-soft hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      ref={containerRef}
      data-testid="water-handoff-notice-bar"
      data-variant={variant}
      role="region"
      aria-label="Hinweis zu vorgemerkter Elektrik-Übergabe"
      className="w-full shrink-0 border-t border-rule-strong bg-surface-panel text-xs text-foreground"
    >
      <div className="flex items-center justify-between gap-2 border-b border-rule px-3.5 py-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="kicker text-copper">Schaltplan-Übergabe</span>
            <span className="font-medium text-ink">{waitingText}</span>
          </div>
          {categorySummary && <span className="truncate text-ink-soft">{categorySummary}</span>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {handleMinimize && (
            <button
              type="button"
              onClick={handleMinimize}
              data-testid="water-handoff-minimize"
              aria-label="Übergabe minimieren"
              className="flex h-9 w-9 shrink-0 items-center justify-center border border-control-border text-ink-soft hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
            >
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={handleDismiss}
            data-testid="water-handoff-close"
            aria-label="Übergabe verwerfen"
            className="flex h-9 w-9 shrink-0 items-center justify-center border border-control-border text-ink-soft hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 bg-paper/70 px-3.5 py-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleDismiss}
          data-testid="water-handoff-dismiss"
          className="min-h-10 px-3 text-xs"
        >
          Verwerfen
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={handleSwitchToElectric}
          data-testid="water-handoff-switch-electric"
          className="min-h-10 px-3 text-xs"
        >
          Zur Elektrik wechseln
        </Button>
      </div>
    </section>
  );
}
