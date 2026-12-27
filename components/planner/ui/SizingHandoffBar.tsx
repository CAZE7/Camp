'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import type { Edge } from '@xyflow/react';
import { formatFixedDe } from '@/components/nodes/formatNumber';
import { Button } from '@/components/ui/button';
import type { CableEdgeData } from '@/lib/domain/cableEdgeData';
import { formatHeaterVoltageLabel } from '@/lib/heaterCatalog';
import {
  checkHandoffVoltageCompatibility,
  effectiveSolarHandoff,
  findUndersizedMpptControllers,
  isHeaterConsumerNode,
  schematicSolarWattsOf,
  type SizingHandoffState,
  type VoltageConflictPolicy,
} from '@/lib/sizingHandoff';
import { effectiveCableCrossSectionHandoff, listEligibleDcCableEdges } from '@/lib/sizingHandoffPlanner';
import { getSystemVoltage } from '@/lib/vde-standards';
import type { PlannerFlowNode } from '@/components/nodes/types';
import type { ApplySizingHandoffOptions } from '@/store/slices/types';

/**
 * components/planner/ui/SizingHandoffBar.tsx — kompakte Übergabe-Leiste am
 * unteren Rand des Schaltplans (`/planer/`).
 *
 * Zeigt alle vorgemerkten Werte aus den Einzelrechnern und dem Dach-Planer im
 * Vergleich zum aktuellen Schaltplan an, erkennt Spannungskonflikte vor jeder
 * Mutation, erlaubt die direkte Anwendung von Kabelquerschnitten auf eine
 * wählbare DC-Leitung (oder kennzeichnet sie als Hinweis) und übernimmt alles
 * in einem einzigen Undo-Schritt.
 */

export interface SizingHandoffBarProps {
  handoff: SizingHandoffState;
  calculatedSolarWatts: number;
  nodes: readonly PlannerFlowNode[];
  edges?: readonly Edge<CableEdgeData>[];
  onApply: (options: ApplySizingHandoffOptions) => void;
  onDismiss: () => void;
}

export function SizingHandoffBar({
  handoff,
  calculatedSolarWatts,
  nodes,
  edges = [],
  onApply,
  onDismiss,
}: SizingHandoffBarProps) {
  const [voltagePolicy, setVoltagePolicy] = useState<VoltageConflictPolicy>('keep-schematic');
  const [userPickedEdgeId, setUserPickedEdgeId] = useState<string | undefined>(undefined);

  const solarTarget = useMemo(
    () => effectiveSolarHandoff(handoff, calculatedSolarWatts),
    [handoff, calculatedSolarWatts]
  );

  const voltageCompatibility = useMemo(
    () =>
      checkHandoffVoltageCompatibility(
        handoff,
        nodes.length > 0 ? Number(getSystemVoltage(nodes as PlannerFlowNode[])) : null
      ),
    [handoff, nodes]
  );

  const cableTarget = useMemo(() => effectiveCableCrossSectionHandoff(handoff), [handoff]);

  const eligibleCableEdges = useMemo(
    () => (cableTarget ? listEligibleDcCableEdges(edges, nodes) : []),
    [cableTarget, edges, nodes]
  );

  const selectedTargetEdgeId = useMemo(() => {
    if (!cableTarget || eligibleCableEdges.length === 0) return '';
    if (userPickedEdgeId === '') return '';
    if (userPickedEdgeId && eligibleCableEdges.some((edge) => edge.id === userPickedEdgeId)) {
      return userPickedEdgeId;
    }
    return eligibleCableEdges.find((edge) => edge.selected)?.id ?? eligibleCableEdges[0]?.id ?? '';
  }, [cableTarget, eligibleCableEdges, userPickedEdgeId]);

  const nodePreviewItems = useMemo(() => {
    const items: Array<{
      key: string;
      label: string;
      detail: string;
      suffix?: string;
      isNew: boolean;
    }> = [];

    if (handoff.battery) {
      const existingBattery =
        nodes.find((n) => n.type === 'battery' && n.data?.role !== 'starter') ??
        nodes.find((n) => n.type === 'battery');
      const currentAh =
        typeof existingBattery?.data?.capacity === 'number' ? existingBattery.data.capacity : null;
      const nextText = `${formatFixedDe(handoff.battery.recommendedNominalAh, 0)} Ah ${handoff.battery.chemistry}`;
      items.push({
        key: 'battery',
        label: 'Batterie',
        detail: currentAh !== null ? `${formatFixedDe(currentAh, 0)} Ah → ${nextText}` : `neu: ${nextText}`,
        suffix: `(${formatFixedDe(handoff.battery.systemVoltageV, 0)} V)`,
        isNew: !existingBattery,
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
            ? `${formatFixedDe(currentSolar, 0)} W → ${formatFixedDe(solarTarget.watts, 0)} W`
            : `neu: ${formatFixedDe(solarTarget.watts, 0)} W`,
        isNew: currentSolar === null,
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
      const nextText = `${formatFixedDe(handoff.inverter.continuousWatts, 0)} W (${formatFixedDe(handoff.inverter.peakSurgeWatts, 0)} W Spitze)`;
      items.push({
        key: 'inverter',
        label: 'Wechselrichter',
        detail: existingInverter
          ? currentWatts !== null
            ? `${formatFixedDe(currentWatts, 0)} W → ${nextText}`
            : `aktualisieren → ${nextText}`
          : `neu: ${nextText}`,
        suffix: `(${formatFixedDe(handoff.inverter.systemVoltageV, 0)} V)`,
        isNew: !existingInverter,
      });
    }

    if (handoff.heater) {
      const existingHeater = nodes.find((n) => isHeaterConsumerNode(n));
      const voltageLabel = formatHeaterVoltageLabel(handoff.heater.supportedVoltages);
      const nextText = `Standheizung ${handoff.heater.heaterClassKw} kW (${handoff.heater.electricWatts} W · ${voltageLabel})`;
      items.push({
        key: 'heater',
        label: 'Heizung',
        detail: existingHeater ? `aktualisieren → ${nextText}` : `neu: ${nextText}`,
        isNew: !existingHeater,
      });
    }

    return items;
  }, [handoff, nodes, solarTarget]);

  const cableReferenceItems = useMemo(() => {
    const items: Array<{ key: string; label: string; detail: string }> = [];
    if (handoff.cable) {
      items.push({
        key: 'cable',
        label: 'Kabelquerschnitt',
        detail: `${formatFixedDe(handoff.cable.crossSectionMm2, 1)} mm²${handoff.cable.fuseA !== null ? ` · ${formatFixedDe(handoff.cable.fuseA, 0)} A` : ''}`,
      });
    }
    if (handoff.voltageDrop) {
      const rec = handoff.voltageDrop.recommendedCrossSectionMm2;
      items.push({
        key: 'voltageDrop',
        label: 'Spannungsfall',
        detail: `${formatFixedDe(handoff.voltageDrop.crossSectionMm2, 1)} mm² (${formatFixedDe(handoff.voltageDrop.dropPercent, 1)} %)${rec !== null ? ` · empf. ${formatFixedDe(rec, 1)} mm²` : ''}`,
      });
    }
    return items;
  }, [handoff]);

  const totalItemCount = nodePreviewItems.length + cableReferenceItems.length;

  const undersizedMppt = useMemo(() => {
    if (!solarTarget) return [];
    const effectiveSysV =
      !voltageCompatibility.compatible &&
      voltagePolicy === 'apply-handoff' &&
      voltageCompatibility.targetVoltageV !== null
        ? voltageCompatibility.targetVoltageV
        : getSystemVoltage(nodes as PlannerFlowNode[]);
    return findUndersizedMpptControllers(nodes, solarTarget.watts, effectiveSysV);
  }, [nodes, solarTarget, voltageCompatibility, voltagePolicy]);

  if (totalItemCount === 0) return null;

  const willUpdateCableEdge = Boolean(cableTarget && selectedTargetEdgeId.length > 0);
  const hasMutations = nodePreviewItems.length > 0 || willUpdateCableEdge;
  const schematicNominalV =
    voltageCompatibility.schematicVoltageClass === '12V'
      ? 12
      : voltageCompatibility.schematicVoltageClass === '24V'
        ? 24
        : voltageCompatibility.schematicVoltageClass === '48V'
          ? 48
          : voltageCompatibility.schematicVoltageV;
  const schematicVoltageDisplay = formatFixedDe(schematicNominalV, 0);
  const targetVoltageDisplay =
    voltageCompatibility.targetVoltageV !== null ? formatFixedDe(voltageCompatibility.targetVoltageV, 0) : '';

  const handleApplyClick = () => {
    onApply({
      ...(!voltageCompatibility.compatible ? { voltagePolicy } : {}),
      ...(willUpdateCableEdge ? { targetEdgeId: selectedTargetEdgeId } : { targetEdgeId: null }),
    });
  };

  return (
    <section
      data-testid="sizing-handoff-bar"
      role="region"
      aria-label="Rechner-Übergabe für den Schaltplan"
      className="border border-rule-strong bg-surface-panel text-xs text-foreground shadow-lg"
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-3 border-b border-rule px-3.5 py-2">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <span className="kicker text-copper">Schaltplan-Übergabe</span>
          <span className="text-ink-soft">
            {totalItemCount === 1
              ? '1 vorgemerkter Wert bereit'
              : `${totalItemCount} vorgemerkte Werte bereit`}
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          data-testid="sizing-handoff-dismiss"
          aria-label="Übergabe verwerfen"
          className="flex h-7 w-7 shrink-0 items-center justify-center border border-rule text-ink-soft hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Inline Voltage-Conflict Strip */}
      {!voltageCompatibility.compatible && voltageCompatibility.targetVoltageV !== null && (
        <div
          data-testid="sizing-handoff-voltage-conflict"
          role="alert"
          className="border-warn/40 bg-warn/10 mx-3.5 mt-2.5 flex flex-wrap items-center justify-between gap-2 border px-2.5 py-1.5"
        >
          <div className="flex items-center gap-1.5 font-semibold text-ink">
            <AlertTriangle className="text-warn h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Spannungskonflikt: Rechner {targetVoltageDisplay} V vs. Plan {schematicVoltageDisplay} V
            </span>
          </div>
          <div
            role="group"
            aria-label="Spannungskonflikt lösen"
            className="inline-flex border border-rule bg-surface-panel p-0.5"
          >
            <button
              type="button"
              data-testid="voltage-policy-keep"
              aria-pressed={voltagePolicy === 'keep-schematic'}
              onClick={() => setVoltagePolicy('keep-schematic')}
              className={
                voltagePolicy === 'keep-schematic'
                  ? 'border border-ink bg-surface-panel px-2 py-0.5 text-[11px] font-semibold text-ink'
                  : 'px-2 py-0.5 text-[11px] font-medium text-ink-soft hover:text-ink'
              }
            >
              {schematicVoltageDisplay} V behalten
            </button>
            <button
              type="button"
              data-testid="voltage-policy-apply"
              aria-pressed={voltagePolicy === 'apply-handoff'}
              onClick={() => setVoltagePolicy('apply-handoff')}
              className={
                voltagePolicy === 'apply-handoff'
                  ? 'border border-ink bg-surface-panel px-2 py-0.5 text-[11px] font-semibold text-ink'
                  : 'px-2 py-0.5 text-[11px] font-medium text-ink-soft hover:text-ink'
              }
            >
              Auf {targetVoltageDisplay} V umstellen
            </button>
          </div>
        </div>
      )}

      {/* Node Updates List */}
      {nodePreviewItems.length > 0 && (
        <ul className="space-y-1 px-3.5 py-2.5">
          {nodePreviewItems.map((item) => (
            <li key={item.key} className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <span
                aria-hidden="true"
                className={
                  item.isNew
                    ? 'inline-block h-1.5 w-1.5 shrink-0 bg-oxide'
                    : 'inline-block h-1.5 w-1.5 shrink-0 bg-copper'
                }
              />
              <span className="font-semibold text-ink">{item.label}:</span>
              <span className="measure font-mono text-ink-soft">{item.detail}</span>
              {item.suffix && <span className="font-mono text-ink-soft">{item.suffix}</span>}
            </li>
          ))}
        </ul>
      )}

      {/* Cable / VoltageDrop Application or Reference Row */}
      {cableReferenceItems.length > 0 && (
        <div
          data-testid="sizing-handoff-cable-section"
          className="mx-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-rule py-2"
        >
          <div className="space-y-0.5">
            {cableReferenceItems.map((item) => (
              <div key={item.key} className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="text-ink-soft">{item.label}:</span>
                <span className="measure font-mono font-semibold text-ink">{item.detail}</span>
              </div>
            ))}
          </div>

          {eligibleCableEdges.length > 0 ? (
            <div className="flex items-center gap-1.5">
              <label htmlFor="sizing-handoff-target-cable" className="text-ink-soft">
                Zielkabel:
              </label>
              <select
                id="sizing-handoff-target-cable"
                data-testid="sizing-handoff-target-cable"
                value={selectedTargetEdgeId}
                onChange={(e) => setUserPickedEdgeId(e.target.value)}
                className="h-7 border border-rule-strong bg-paper px-2 font-mono text-[11px] font-medium text-ink focus:border-copper focus:outline-none"
              >
                {eligibleCableEdges.map((edge) => (
                  <option key={edge.id} value={edge.id}>
                    {edge.label}
                  </option>
                ))}
                <option value="">Nur als Hinweis merken</option>
              </select>
            </div>
          ) : (
            <span
              data-testid="sizing-handoff-cable-reference-note"
              className="border border-rule bg-paper px-2 py-0.5 text-[11px] text-ink-soft"
            >
              Hinweis · kein DC-Kabel im Plan
            </span>
          )}
        </div>
      )}

      {/* Undersized MPPT Warning */}
      {undersizedMppt.length > 0 && (
        <p className="text-warn mx-3.5 mb-2 flex items-start gap-1.5" role="alert">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {undersizedMppt
              .map(
                (m) =>
                  `${m.label} (${m.ratedAmps} A) ist für ${solarTarget!.watts} W zu klein (mind. ${formatFixedDe(m.requiredAmps, 1)} A)`
              )
              .join(' · ')}
          </span>
        </p>
      )}

      {/* Footer Action Row */}
      <div className="flex items-center justify-end gap-2 border-t border-rule bg-paper/70 px-3.5 py-2">
        <Button type="button" size="sm" variant="outline" onClick={onDismiss} className="h-8 px-3 text-xs">
          Verwerfen
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={handleApplyClick}
          data-testid="sizing-handoff-apply"
          className="h-8 gap-1.5 px-3 text-xs"
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          {hasMutations ? 'Übernehmen' : 'Verstanden'}
        </Button>
      </div>
    </section>
  );
}
