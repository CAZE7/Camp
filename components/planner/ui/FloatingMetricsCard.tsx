import React, { useState } from 'react';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { useAppStore } from '../../../lib/store';
import { useDashboardMetrics } from '../hooks/useDashboardMetrics';
import { useShallow } from 'zustand/react/shallow';
import { ChevronDown } from 'lucide-react';
import { AUTARKY_NOT_CALCULATED } from '../utils/autarky';

export function FloatingMetricsCard() {
  const [expanded, setExpanded] = useState(false);
  const { nodes, edges, season, viewMode } = usePlannerStore(
    useShallow((state) => ({
      nodes: state.nodes,
      edges: state.edges,
      season: state.season,
      viewMode: state.viewMode,
    }))
  );
  const calculatedSolarWatts = useAppStore((state) => state.calculatedSolarWatts);
  const metrics = useDashboardMetrics(nodes, edges, season, calculatedSolarWatts);

  if (viewMode !== 'electric' || nodes.length === 0) return null;

  const seasonLabel = season === 'summer' ? 'Sommer' : 'Winter';
  const countLabel = nodes.length === 1 ? '1 Bauteil' : `${nodes.length} Bauteile`;

  return (
    <aside
      // Keine Glass-Fläche: Die Kennzahlen liegen auf einer deckenden Fläche,
      // die Kante trennt sie vom Raster — dahinter durchscheinende Leitungen
      // würden die Zahlen lesen lassen wie ein HUD aus einem Spiel.
      className="de-hud-card de-hud-card--compact pointer-events-auto relative z-overlay hidden overflow-visible rounded border border-[var(--de-rule-strong)] bg-surface-panel transition-colors duration-150 sm:block"
      aria-label="Aktuelle Kennzahlen des Elektrikplans"
    >
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        className="flex min-h-10 items-center gap-1.5 rounded px-2.5 text-left text-xs font-semibold whitespace-nowrap text-ink transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="sr-only">Aktueller Status</span>
        <span className="flex items-center gap-1">
          <span aria-hidden="true" className="de-hud-card__prefix">
            Status:
          </span>
          <span>
            {seasonLabel} · <span className="tabular-nums">{countLabel}</span>
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-ink-soft transition-transform ${expanded ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {/* UX-Reset 2026-09: Kennzahlen sind tertiär. Eingeklappt bleibt nur
          die schmale Status-Pille im oberen Streifen — der Plan hat die Fläche,
          nicht die Karte. Aufgeklappt öffnet sich die Karte direkt darunter. */}
      {expanded && (
        <div className="absolute top-full right-0 z-popover mt-2 w-80 rounded border border-[var(--de-rule-strong)] bg-surface-panel p-4 shadow-[var(--cad-shadow-overlay)]">
          <div className="mb-2 flex items-baseline justify-between gap-2 border-b border-rule/60 pb-2">
            <span className="text-xs font-bold tracking-wider text-ink-soft uppercase">Aktueller Status</span>
            <span className="text-muted-ink text-xs">
              {season === 'summer' ? 'Sommerannahme' : 'Winterannahme'}
            </span>
          </div>
          <dl className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-sm font-medium text-ink-soft">Autarkie</dt>
              <dd className="rounded-full bg-moss/10 px-2 py-1 text-sm font-bold text-moss">
                {(metrics.autarkyStr ?? '').replace('.', ',')}
                {metrics.autarkyStr === AUTARKY_NOT_CALCULATED && (
                  <span className="text-muted-ink block text-xs font-normal">
                    Bei Verbrauchern die Nutzung in h/Tag eintragen.
                  </span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-sm font-medium text-ink-soft">Tagesverbrauch</dt>
              <dd className="text-right text-sm font-bold text-ink">
                ≈ {(metrics.dailyConsumptionAh ?? 0).toFixed(1).replace('.', ',')} Ah
                <span className="text-muted-ink block text-xs font-normal">geschätzt</span>
              </dd>
            </div>
            <div className="border-t border-rule/50 pt-2" />
            <div className="flex items-center justify-between gap-3">
              <dt className="text-sm text-ink-soft">Ladezeit 0–100 %</dt>
              <dd className="text-right text-sm font-bold text-oxide">
                {(metrics.chargingTimeStr ?? '').replace('.', ',')}
              </dd>
            </div>
            {(calculatedSolarWatts > 0 || metrics.solarNodesCount > 0) && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-sm text-ink-soft">Solarleistung</dt>
                <dd className="text-right text-sm font-bold text-warn-warning">
                  {metrics.solarNodesCount > 0
                    ? `${String(metrics.totalSolarVoltage ?? 0).replace('.', ',')} V / ${(metrics.totalSolarAmps ?? 0).toFixed(1).replace('.', ',')} A`
                    : `${calculatedSolarWatts} W`}
                </dd>
              </div>
            )}
            <p className="rounded-lg bg-accent p-2 text-xs text-foreground">
              {season === 'winter'
                ? 'Winter: reduzierter Solarertrag und höherer Heizbedarf werden berücksichtigt.'
                : 'Sommer: regulärer Solarertrag und Heizbedarf werden angenommen.'}
            </p>
          </dl>
        </div>
      )}
    </aside>
  );
}
