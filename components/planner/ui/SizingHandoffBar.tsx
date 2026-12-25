'use client';

import { useMemo } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  effectiveSolarHandoff,
  findUndersizedMpptControllers,
  isHeaterConsumerNode,
  schematicSolarWattsOf,
  type SizingHandoffState,
} from '@/lib/sizingHandoff';
import { getSystemVoltage } from '@/lib/vde-standards';
import type { PlannerFlowNode } from '@/components/nodes/types';

/**
 * components/planner/ui/SizingHandoffBar.tsx — kompakte Übergabe-Leiste am
 * unteren Rand des Schaltplans (`/planer/`).
 *
 * Ersetzt das frühere passive Dachplaner-Banner: zeigt alle vorgemerkten Werte
 * aus den Einzelrechnern und dem Dach-Planer im Vergleich zum aktuellen
 * Schaltplan an, warnt vor unterdimensionierten MPPT-Ladereglern und übernimmt
 * alles mit einem Klick als einzigen Undo-Schritt — ohne den bestehenden Plan
 * jemals stillschweigend zu überschreiben.
 */

export interface SizingHandoffBarProps {
  handoff: SizingHandoffState;
  calculatedSolarWatts: number;
  nodes: readonly PlannerFlowNode[];
  onApply: () => void;
  onDismiss: () => void;
}

const formatDe = (value: number, digits: number): string =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export function SizingHandoffBar({
  handoff,
  calculatedSolarWatts,
  nodes,
  onApply,
  onDismiss,
}: SizingHandoffBarProps) {
  const solarTarget = useMemo(
    () => effectiveSolarHandoff(handoff, calculatedSolarWatts),
    [handoff, calculatedSolarWatts]
  );

  const previewItems = useMemo(() => {
    const items: Array<{ key: string; label: string; detail: string; appliesToNode: boolean }> = [];

    if (handoff.battery) {
      const existingBattery =
        nodes.find((n) => n.type === 'battery' && n.data?.role !== 'starter') ??
        nodes.find((n) => n.type === 'battery');
      const currentAh =
        typeof existingBattery?.data?.capacity === 'number' ? existingBattery.data.capacity : null;
      const nextText = `${formatDe(handoff.battery.recommendedNominalAh, 0)} Ah ${handoff.battery.chemistry}`;
      items.push({
        key: 'battery',
        label: 'Batterie',
        detail: currentAh !== null ? `${formatDe(currentAh, 0)} Ah → ${nextText}` : `neu: ${nextText}`,
        appliesToNode: true,
      });
    }

    if (solarTarget) {
      const currentSolar = schematicSolarWattsOf(nodes);
      const sourceLabel = solarTarget.source === 'solar' ? 'Solarrechner' : 'Dach-Planer';
      items.push({
        key: 'solar',
        label: `Solar (${sourceLabel})`,
        detail:
          currentSolar !== null
            ? `${formatDe(currentSolar, 0)} W → ${formatDe(solarTarget.watts, 0)} W`
            : `neu: ${formatDe(solarTarget.watts, 0)} W`,
        appliesToNode: true,
      });
    }

    if (handoff.heater) {
      const existingHeater = nodes.find((n) => isHeaterConsumerNode(n));
      const nextText = `Standheizung ${handoff.heater.heaterClassKw} kW (${handoff.heater.electricWatts} W 12 V)`;
      items.push({
        key: 'heater',
        label: 'Heizung',
        detail: existingHeater ? `aktualisieren → ${nextText}` : `neu: ${nextText}`,
        appliesToNode: true,
      });
    }

    if (handoff.inverter) {
      const existingInverter = nodes.find((n) => n.type === 'inverter');
      const currentWatts =
        typeof existingInverter?.data?.continuousPower === 'number' &&
        Number.isFinite(existingInverter.data.continuousPower) &&
        existingInverter.data.continuousPower > 0
          ? existingInverter.data.continuousPower
          : typeof existingInverter?.data?.watts === 'number' &&
              Number.isFinite(existingInverter.data.watts) &&
              existingInverter.data.watts > 0
            ? existingInverter.data.watts
            : null;
      const nextText = `${formatDe(handoff.inverter.continuousWatts, 0)} W (${formatDe(handoff.inverter.peakSurgeWatts, 0)} W Spitze)`;
      items.push({
        key: 'inverter',
        label: 'Wechselrichter',
        detail: existingInverter
          ? currentWatts !== null
            ? `${formatDe(currentWatts, 0)} W → ${nextText}`
            : `aktualisieren → ${nextText}`
          : `neu: ${nextText}`,
        appliesToNode: true,
      });
    }

    if (handoff.cable) {
      items.push({
        key: 'cable',
        label: 'Kabelquerschnitt',
        detail: `${formatDe(handoff.cable.crossSectionMm2, 1)} mm²${handoff.cable.fuseA !== null ? ` · ${formatDe(handoff.cable.fuseA, 0)} A Sicherung` : ''}`,
        appliesToNode: false,
      });
    }

    if (handoff.voltageDrop) {
      const rec = handoff.voltageDrop.recommendedCrossSectionMm2;
      items.push({
        key: 'voltageDrop',
        label: 'Spannungsfall',
        detail: `${formatDe(handoff.voltageDrop.crossSectionMm2, 1)} mm² (${formatDe(handoff.voltageDrop.dropPercent, 1)} %)${rec !== null ? ` · empf. ${formatDe(rec, 1)} mm²` : ''}`,
        appliesToNode: false,
      });
    }

    return items;
  }, [handoff, nodes, solarTarget]);

  const undersizedMppt = useMemo(() => {
    if (!solarTarget) return [];
    const sysV = getSystemVoltage(nodes as PlannerFlowNode[]);
    return findUndersizedMpptControllers(nodes, solarTarget.watts, sysV);
  }, [nodes, solarTarget]);

  if (previewItems.length === 0) return null;

  const hasNodeChanges = previewItems.some((item) => item.appliesToNode);

  return (
    <div
      data-testid="sizing-handoff-bar"
      role="region"
      aria-label="Rechner-Übergabe für den Schaltplan"
      className="border border-rule-strong bg-surface-panel p-3 text-xs text-foreground shadow-lg"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="kicker text-copper">Schaltplan-Übergabe</span>
            <span className="text-ink-soft">
              {previewItems.length === 1
                ? '1 vorgemerkter Wert bereit'
                : `${previewItems.length} vorgemerkte Werte bereit`}
            </span>
          </div>

          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {previewItems.map((item) => (
              <li key={item.key} className="flex items-baseline gap-1.5">
                <span className="font-semibold text-ink">{item.label}:</span>
                <span className="measure font-mono text-ink-soft">{item.detail}</span>
              </li>
            ))}
          </ul>

          {undersizedMppt.length > 0 && (
            <p className="text-warn flex items-start gap-1.5" role="alert">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {undersizedMppt
                  .map(
                    (m) =>
                      `${m.label} (${m.ratedAmps} A) ist für ${solarTarget!.watts} W zu klein (mind. ${formatDe(m.requiredAmps, 1)} A)`
                  )
                  .join(' · ')}
              </span>
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            onClick={onApply}
            data-testid="sizing-handoff-apply"
            className="min-h-9 gap-1 px-3 text-xs"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            {hasNodeChanges ? 'Übernehmen' : 'Verstanden'}
          </Button>
          <button
            type="button"
            onClick={onDismiss}
            data-testid="sizing-handoff-dismiss"
            aria-label="Übergabe verwerfen"
            className="flex h-9 w-9 shrink-0 items-center justify-center border border-rule text-ink-soft hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
