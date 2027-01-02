'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, X } from 'lucide-react';
import type { Edge } from '@xyflow/react';
import { formatFixedDe } from '@/components/nodes/formatNumber';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/NativeSelect';
import type { CableEdgeData } from '@/lib/domain/cableEdgeData';
import { formatHeaterVoltageLabel } from '@/lib/heaterCatalog';
import {
  compareSolarHandoffSources,
  effectiveSolarHandoff,
  findUndersizedMpptControllers,
  isHeaterConsumerNode,
  schematicSolarWattsOf,
  type SizingHandoffState,
  type SolarHandoffSourceChoice,
  type VoltageConflictPolicy,
} from '@/lib/sizingHandoff';
import { MAX_STANDARD_CROSS_SECTION_MM2 } from '@/lib/cableSizing';
import { formatGermanList } from '@/lib/domain/hardwarePresetMetadata';
import {
  batteryHandoffCapacityWh,
  collectSizingHandoffDatasheetResets,
  listEligibleDcCableEdges,
  resolveEdgeFuseUpdate,
  resolveSizingHandoffForSchematic,
} from '@/lib/sizingHandoffPlanner';
import { cn } from '@/lib/utils';
import { getSystemVoltage } from '@/lib/vde-standards';
import type { PlannerFlowNode } from '@/components/nodes/types';
import type { ApplySizingHandoffOptions, PowerstationHandoffTarget } from '@/store/slices/types';
import { useDismissFocusHandoff } from './useDismissFocusHandoff';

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

export type SizingHandoffBarVariant = 'floating' | 'docked-desktop' | 'docked-mobile';

export interface SizingHandoffBarProps {
  handoff: SizingHandoffState;
  calculatedSolarWatts: number;
  nodes: readonly PlannerFlowNode[];
  edges?: readonly Edge<CableEdgeData>[];
  onApply: (options: ApplySizingHandoffOptions) => void;
  onDismiss: () => void;
  onMinimize?: () => void;
  /** Optionales bevorzugtes Fokusziel beim Übernehmen, Verwerfen oder Minimieren. */
  resolveReturnFocus?: () => HTMLElement | null;
  variant?: SizingHandoffBarVariant;
}

export function SizingHandoffBar({
  handoff,
  calculatedSolarWatts,
  nodes,
  edges = [],
  onApply,
  onDismiss,
  onMinimize,
  resolveReturnFocus,
  variant = 'floating',
}: SizingHandoffBarProps) {
  const { containerRef, wrapDismissAction } = useDismissFocusHandoff<HTMLElement>({
    visible: true,
    resolveReturnFocus,
  });
  const [voltagePolicy, setVoltagePolicy] = useState<VoltageConflictPolicy>('keep-schematic');
  const [userPickedEdgeId, setUserPickedEdgeId] = useState<string | undefined>(undefined);
  const [powerstationTarget, setPowerstationTarget] = useState<PowerstationHandoffTarget>('powerstation');
  const [userPickedSolarSource, setUserPickedSolarSource] = useState<SolarHandoffSourceChoice | undefined>(
    undefined
  );

  const solarComparison = useMemo(() => compareSolarHandoffSources(handoff), [handoff]);
  const selectedSolarSource = solarComparison?.differs
    ? (userPickedSolarSource ?? solarComparison.defaultSource)
    : undefined;

  const solarTarget = useMemo(
    () => effectiveSolarHandoff(handoff, calculatedSolarWatts, selectedSolarSource),
    [handoff, calculatedSolarWatts, selectedSolarSource]
  );

  const schematicVoltageV = useMemo(
    () => (nodes.length > 0 ? Number(getSystemVoltage(nodes as PlannerFlowNode[])) : null),
    [nodes]
  );

  const resolvedHandoff = useMemo(
    () => resolveSizingHandoffForSchematic(handoff, schematicVoltageV, voltagePolicy),
    [handoff, schematicVoltageV, voltagePolicy]
  );

  const datasheetResetTargets = useMemo(
    () =>
      collectSizingHandoffDatasheetResets({
        nodes,
        handoff,
        resolvedHandoff,
        solarTargetWatts: solarTarget ? solarTarget.watts : null,
        powerstationTarget,
      }),
    [handoff, nodes, powerstationTarget, resolvedHandoff, solarTarget]
  );

  const voltageCompatibility = resolvedHandoff.voltageCompatibility;
  const cableTarget = resolvedHandoff.cable;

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

  const selectedTargetEdge = useMemo(
    () => (selectedTargetEdgeId ? edges.find((edge) => edge.id === selectedTargetEdgeId) : undefined),
    [edges, selectedTargetEdgeId]
  );

  const selectedEdgeFuseUpdate = useMemo(() => {
    if (
      !cableTarget ||
      cableTarget.exceedsStandardRange ||
      cableTarget.crossSectionMm2 === null ||
      !selectedTargetEdge
    ) {
      return null;
    }
    return resolveEdgeFuseUpdate(selectedTargetEdge.data?.fuseSize, cableTarget);
  }, [cableTarget, selectedTargetEdge]);

  const existingPowerstation = useMemo(() => nodes.find((n) => n.type === 'powerstation'), [nodes]);
  const existingHouseBattery = useMemo(
    () => nodes.find((n) => n.type === 'battery' && n.data?.role !== 'starter'),
    [nodes]
  );
  const existingInverter = useMemo(() => nodes.find((n) => n.type === 'inverter'), [nodes]);

  const canTargetPowerstationForBattery = Boolean(
    resolvedHandoff.battery && !existingHouseBattery && existingPowerstation
  );
  const canTargetPowerstationForInverter = Boolean(
    handoff.inverter && !existingInverter && existingPowerstation
  );
  const showPowerstationTargetToggle = canTargetPowerstationForBattery || canTargetPowerstationForInverter;

  const powerstationDisplayName = useMemo(() => {
    const rawLabel =
      typeof existingPowerstation?.data?.label === 'string' && existingPowerstation.data.label.trim() !== ''
        ? existingPowerstation.data.label.trim()
        : typeof existingPowerstation?.data?.model === 'string' &&
            existingPowerstation.data.model.trim() !== ''
          ? existingPowerstation.data.model.trim()
          : '';
    return rawLabel ? `Powerstation (${rawLabel})` : 'Powerstation';
  }, [existingPowerstation]);

  const nodePreviewItems = useMemo(() => {
    const items: Array<{
      key: string;
      label: string;
      detail: string;
      suffix?: string;
      isNew: boolean;
    }> = [];

    const targetPowerstationForBattery =
      canTargetPowerstationForBattery && powerstationTarget === 'powerstation';
    const targetPowerstationForInverter =
      canTargetPowerstationForInverter && powerstationTarget === 'powerstation';

    if (resolvedHandoff.battery) {
      const bat = resolvedHandoff.battery;
      if (targetPowerstationForBattery && existingPowerstation) {
        const currentWh =
          typeof existingPowerstation.data?.capacityWh === 'number' &&
          Number.isFinite(existingPowerstation.data.capacityWh) &&
          existingPowerstation.data.capacityWh > 0
            ? existingPowerstation.data.capacityWh
            : null;
        const nextWh = batteryHandoffCapacityWh(bat);
        const nextText = `${formatFixedDe(nextWh, 0)} Wh ${bat.chemistry}`;
        const suffix = bat.converted
          ? `(${formatFixedDe(bat.effectiveNominalAh, 0)} Ah @ ${formatFixedDe(bat.effectiveVoltageV, 1)} V · umgerechnet aus ${formatFixedDe(bat.sourceNominalAh, 0)} Ah @ ${formatFixedDe(bat.sourceVoltageV, 0)} V)`
          : `(${formatFixedDe(bat.effectiveNominalAh, 0)} Ah @ ${formatFixedDe(bat.effectiveVoltageV, 0)} V)`;
        items.push({
          key: 'battery',
          label: `${powerstationDisplayName} · Kapazität`,
          detail:
            currentWh !== null
              ? `${formatFixedDe(currentWh, 0)} Wh → ${nextText}`
              : `aktualisieren → ${nextText}`,
          suffix,
          isNew: false,
        });
      } else {
        const currentAh =
          typeof existingHouseBattery?.data?.capacity === 'number'
            ? existingHouseBattery.data.capacity
            : null;
        const nextText = `${formatFixedDe(bat.effectiveNominalAh, 0)} Ah ${bat.chemistry}`;
        const suffix = bat.converted
          ? `(${formatFixedDe(bat.effectiveVoltageV, 1)} V · umgerechnet aus ${formatFixedDe(bat.sourceNominalAh, 0)} Ah @ ${formatFixedDe(bat.sourceVoltageV, 0)} V)`
          : `(${formatFixedDe(bat.effectiveVoltageV, 0)} V)`;
        items.push({
          key: 'battery',
          label: 'Batterie',
          detail: currentAh !== null ? `${formatFixedDe(currentAh, 0)} Ah → ${nextText}` : `neu: ${nextText}`,
          suffix,
          isNew: !existingHouseBattery,
        });
      }
    }

    if (solarTarget) {
      const currentSolar = schematicSolarWattsOf(nodes);
      const sourceLabel = solarTarget.source === 'solar' ? 'Solarrechner' : 'Dach-Planer';
      const comparisonSuffix = solarComparison?.differs
        ? solarTarget.source === 'solar'
          ? `(Dach-Planer: ${formatFixedDe(solarComparison.roofWatts, 0)} W)`
          : `(Solarrechner-Ziel: ${formatFixedDe(solarComparison.calculatorWatts, 0)} Wp)`
        : undefined;
      items.push({
        key: 'solar',
        label: `Solar (${sourceLabel})`,
        detail:
          currentSolar !== null
            ? `${formatFixedDe(currentSolar, 0)} W → ${formatFixedDe(solarTarget.watts, 0)} W`
            : `neu: ${formatFixedDe(solarTarget.watts, 0)} W`,
        ...(comparisonSuffix ? { suffix: comparisonSuffix } : {}),
        isNew: currentSolar === null,
      });
    }

    if (handoff.inverter) {
      const nextText = `${formatFixedDe(handoff.inverter.continuousWatts, 0)} W (${formatFixedDe(handoff.inverter.peakSurgeWatts, 0)} W Spitze)`;
      if (targetPowerstationForInverter && existingPowerstation) {
        const currentWatts =
          typeof existingPowerstation.data?.continuousPower === 'number' &&
          Number.isFinite(existingPowerstation.data.continuousPower) &&
          existingPowerstation.data.continuousPower > 0
            ? existingPowerstation.data.continuousPower
            : typeof existingPowerstation.data?.watts === 'number' &&
                Number.isFinite(existingPowerstation.data.watts) &&
                existingPowerstation.data.watts > 0
              ? existingPowerstation.data.watts
              : null;
        items.push({
          key: 'inverter',
          label: `${powerstationDisplayName} · AC`,
          detail:
            currentWatts !== null
              ? `${formatFixedDe(currentWatts, 0)} W → ${nextText}`
              : `aktualisieren → ${nextText}`,
          suffix: `(${formatFixedDe(handoff.inverter.systemVoltageV, 0)} V)`,
          isNew: false,
        });
      } else {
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

    if (handoff.ladebooster) {
      const existingBooster = nodes.find((n) => n.type === 'dcdcCharger');
      const currentAmps =
        typeof existingBooster?.data?.amps === 'number' &&
        Number.isFinite(existingBooster.data.amps) &&
        existingBooster.data.amps > 0
          ? existingBooster.data.amps
          : null;
      const sizedAmps = Math.round(handoff.ladebooster.sizedCurrentA);
      const nextText = `${formatFixedDe(sizedAmps, 0)} A (${handoff.ladebooster.deviceClass})`;
      items.push({
        key: 'ladebooster',
        label: 'Ladebooster',
        detail: existingBooster
          ? currentAmps !== null
            ? `${formatFixedDe(currentAmps, 0)} A → ${nextText}`
            : `aktualisieren → ${nextText}`
          : `neu: ${nextText}`,
        suffix: `(${formatFixedDe(handoff.ladebooster.totalAlternatorLoadA, 0)} A Lima · ${formatFixedDe(handoff.ladebooster.alternatorUtilizationPercent, 0)} %)`,
        isNew: !existingBooster,
      });
    }

    return items;
  }, [
    canTargetPowerstationForBattery,
    canTargetPowerstationForInverter,
    existingHouseBattery,
    existingInverter,
    existingPowerstation,
    handoff,
    nodes,
    powerstationDisplayName,
    powerstationTarget,
    resolvedHandoff.battery,
    solarComparison,
    solarTarget,
  ]);

  const cableReferenceItems = useMemo(() => {
    const items: Array<{ key: string; label: string; detail: string }> = [];
    if (handoff.cable) {
      const isResolvedCable = cableTarget?.source === 'cable';
      if (
        isResolvedCable &&
        cableTarget.recomputed &&
        !cableTarget.exceedsStandardRange &&
        cableTarget.crossSectionMm2 !== null
      ) {
        items.push({
          key: 'cable',
          label: 'Kabelquerschnitt',
          detail: `${formatFixedDe(cableTarget.crossSectionMm2, 1)} mm²${cableTarget.fuseA !== null ? ` · ${formatFixedDe(cableTarget.fuseA, 0)} A` : ''} (neu berechnet für ${formatFixedDe(cableTarget.effectiveVoltageV ?? voltageCompatibility.schematicVoltageV, 1)} V, statt ${formatFixedDe(handoff.cable.crossSectionMm2, 1)} mm²)`,
        });
      } else {
        const displayFuseA = isResolvedCable ? cableTarget.fuseA : handoff.cable.fuseA;
        items.push({
          key: 'cable',
          label: 'Kabelquerschnitt',
          detail: `${formatFixedDe(handoff.cable.crossSectionMm2, 1)} mm²${displayFuseA !== null ? ` · ${formatFixedDe(displayFuseA, 0)} A` : ''}${handoff.cable.systemVoltageV !== undefined ? ` (${formatFixedDe(handoff.cable.systemVoltageV, 0)} V)` : ''}`,
        });
      }
    }
    if (handoff.voltageDrop) {
      const isResolvedDrop = cableTarget?.source === 'voltageDrop';
      if (
        isResolvedDrop &&
        cableTarget.recomputed &&
        !cableTarget.exceedsStandardRange &&
        cableTarget.crossSectionMm2 !== null
      ) {
        items.push({
          key: 'voltageDrop',
          label: 'Spannungsfall',
          detail: `${formatFixedDe(cableTarget.crossSectionMm2, 1)} mm²${cableTarget.fuseA !== null ? ` · ${formatFixedDe(cableTarget.fuseA, 0)} A` : ''} (neu berechnet für ${formatFixedDe(cableTarget.effectiveVoltageV ?? voltageCompatibility.schematicVoltageV, 1)} V)`,
        });
      } else {
        const rec = handoff.voltageDrop.recommendedCrossSectionMm2;
        items.push({
          key: 'voltageDrop',
          label: 'Spannungsfall',
          detail: `${formatFixedDe(handoff.voltageDrop.crossSectionMm2, 1)} mm² (${formatFixedDe(handoff.voltageDrop.dropPercent, 1)} %)${rec !== null ? ` · empf. ${formatFixedDe(rec, 1)} mm²` : ' · außerhalb der Normreihe'}${handoff.voltageDrop.systemVoltageV !== undefined ? ` (${formatFixedDe(handoff.voltageDrop.systemVoltageV, 0)} V)` : ''}`,
        });
      }
    }
    return items;
  }, [cableTarget, handoff, voltageCompatibility.schematicVoltageV]);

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

  const willUpdateCableEdge = Boolean(
    cableTarget && !cableTarget.exceedsStandardRange && selectedTargetEdgeId.length > 0
  );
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

  const handleApplyClick = wrapDismissAction(() => {
    onApply({
      ...(!voltageCompatibility.compatible ? { voltagePolicy } : {}),
      ...(willUpdateCableEdge ? { targetEdgeId: selectedTargetEdgeId } : { targetEdgeId: null }),
      ...(showPowerstationTargetToggle ? { powerstationTarget } : {}),
      ...(solarComparison?.differs && selectedSolarSource ? { solarSource: selectedSolarSource } : {}),
    });
  });
  const handleDismissClick = wrapDismissAction(onDismiss);
  const handleMinimizeClick = onMinimize ? wrapDismissAction(onMinimize) : undefined;

  const isDockedDesktop = variant === 'docked-desktop';
  const isDockedMobile = variant === 'docked-mobile';
  const isDocked = isDockedDesktop || isDockedMobile;

  const hasVoltageConflict = !voltageCompatibility.compatible && voltageCompatibility.targetVoltageV !== null;

  const voltageConflictControls = hasVoltageConflict ? (
    <div
      data-testid="sizing-handoff-voltage-conflict"
      role="alert"
      className={
        isDockedDesktop
          ? 'flex flex-wrap items-center gap-2'
          : 'mx-3.5 mt-2 flex flex-wrap items-center justify-between gap-2 border border-warn/40 bg-warn/10 px-2.5 py-1.5'
      }
    >
      <div
        className={
          isDockedDesktop
            ? 'inline-flex items-center gap-1.5 border border-warn/40 bg-warn/10 px-2 py-0.5 font-semibold text-ink'
            : 'flex items-center gap-1.5 font-semibold text-ink'
        }
      >
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warn" aria-hidden="true" />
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
              ? 'border border-ink bg-surface-panel px-2 py-0.5 text-xs font-semibold text-ink'
              : 'px-2 py-0.5 text-xs font-medium text-ink-soft hover:text-ink'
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
              ? 'border border-ink bg-surface-panel px-2 py-0.5 text-xs font-semibold text-ink'
              : 'px-2 py-0.5 text-xs font-medium text-ink-soft hover:text-ink'
          }
        >
          Auf {targetVoltageDisplay} V umstellen
        </button>
      </div>
    </div>
  ) : null;

  const powerstationTargetControls = showPowerstationTargetToggle ? (
    <div
      data-testid="sizing-handoff-powerstation-target"
      role="group"
      aria-label="Ziel für Powerstation-Übergabe wählen"
      className={
        isDockedDesktop
          ? 'inline-flex flex-wrap items-center gap-1'
          : 'mx-3.5 mt-2 flex flex-wrap items-center gap-1.5'
      }
    >
      <button
        type="button"
        data-testid="powerstation-target-update"
        aria-pressed={powerstationTarget === 'powerstation'}
        onClick={() => setPowerstationTarget('powerstation')}
        className={cn(
          'inline-flex min-h-11 items-center rounded border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide',
          powerstationTarget === 'powerstation'
            ? 'border-ink bg-ink text-paper'
            : 'border-control-border bg-surface-raised text-ink hover:border-ink'
        )}
      >
        Powerstation aktualisieren
      </button>
      <button
        type="button"
        data-testid="powerstation-target-discrete"
        aria-pressed={powerstationTarget === 'discrete'}
        onClick={() => setPowerstationTarget('discrete')}
        className={cn(
          'inline-flex min-h-11 items-center rounded border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide',
          powerstationTarget === 'discrete'
            ? 'border-ink bg-ink text-paper'
            : 'border-control-border bg-surface-raised text-ink hover:border-ink'
        )}
      >
        Getrennte Bauteile ergänzen
      </button>
    </div>
  ) : null;

  const solarSourceControls =
    solarComparison?.differs && selectedSolarSource ? (
      <div
        data-testid="sizing-handoff-solar-comparison"
        role="group"
        aria-label="Solarquelle für den Schaltplan wählen"
        className={
          isDockedDesktop
            ? 'inline-flex flex-wrap items-center gap-1'
            : 'mx-3.5 mt-2 flex flex-wrap items-center gap-1.5'
        }
      >
        <button
          type="button"
          data-testid="solar-source-roof"
          aria-pressed={selectedSolarSource === 'roofSolar'}
          onClick={() => setUserPickedSolarSource('roofSolar')}
          className={cn(
            'inline-flex min-h-11 items-center rounded border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide',
            selectedSolarSource === 'roofSolar'
              ? 'border-ink bg-ink text-paper'
              : 'border-control-border bg-surface-raised text-ink hover:border-ink'
          )}
        >
          Dach-Planer ({formatFixedDe(solarComparison.roofWatts, 0)} W)
        </button>
        <button
          type="button"
          data-testid="solar-source-calculator"
          aria-pressed={selectedSolarSource === 'solar'}
          onClick={() => setUserPickedSolarSource('solar')}
          className={cn(
            'inline-flex min-h-11 items-center rounded border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide',
            selectedSolarSource === 'solar'
              ? 'border-ink bg-ink text-paper'
              : 'border-control-border bg-surface-raised text-ink hover:border-ink'
          )}
        >
          Solarrechner ({formatFixedDe(solarComparison.calculatorWatts, 0)} Wp)
        </button>
      </div>
    ) : null;

  const warningsSection = (
    <>
      {/* Cable Exceeds Standard Range Warning */}
      {cableTarget?.exceedsStandardRange && (
        <p
          data-testid="sizing-handoff-cable-exceeds-range"
          className={
            isDockedDesktop
              ? 'mt-1.5 flex items-start gap-1.5 text-warn'
              : 'mx-3.5 mb-2 flex items-start gap-1.5 text-warn'
          }
          role="alert"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            Bei{' '}
            {cableTarget.recomputed
              ? schematicVoltageDisplay
              : formatFixedDe(cableTarget.effectiveVoltageV ?? schematicNominalV, 0)}{' '}
            V überschreitet diese Leitung ({formatFixedDe(cableTarget.currentA, 0)} A,{' '}
            {formatFixedDe(cableTarget.lengthM, 1)} m) die {MAX_STANDARD_CROSS_SECTION_MM2}-mm²-Normreihe
            {cableTarget.requiredCrossSectionMm2 !== undefined
              ? ` (erf. ${formatFixedDe(cableTarget.requiredCrossSectionMm2, 1)} mm²)`
              : ''}
            . Das Zielkabel wird nicht verändert —{' '}
            {targetVoltageDisplay
              ? `bitte auf ${targetVoltageDisplay} V umstellen oder Leitung aufteilen.`
              : 'bitte Leitung aufteilen, Strecke verkürzen oder eine höhere Spannungsebene prüfen.'}
          </span>
        </p>
      )}

      {/* Fuse Change Preview / Warning */}
      {selectedEdgeFuseUpdate?.changed &&
        selectedEdgeFuseUpdate.nextFuseSize !== null &&
        cableTarget !== null &&
        cableTarget.crossSectionMm2 !== null && (
          <p
            data-testid="sizing-handoff-fuse-change"
            className={
              selectedEdgeFuseUpdate.clamped
                ? isDockedDesktop
                  ? 'mt-1.5 flex items-start gap-1.5 text-warn'
                  : 'mx-3.5 mb-2 flex items-start gap-1.5 text-warn'
                : isDockedDesktop
                  ? 'mt-1.5 flex items-start gap-1.5 text-ink-soft'
                  : 'mx-3.5 mb-2 flex items-start gap-1.5 text-ink-soft'
            }
            role={selectedEdgeFuseUpdate.clamped ? 'alert' : undefined}
          >
            {selectedEdgeFuseUpdate.clamped && (
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>
              {selectedEdgeFuseUpdate.previousFuseSize !== null
                ? `Sicherung wird angepasst: ${formatFixedDe(selectedEdgeFuseUpdate.previousFuseSize, 0)} A → ${formatFixedDe(selectedEdgeFuseUpdate.nextFuseSize, 0)} A${selectedEdgeFuseUpdate.maxSafeFuseA !== null ? ` (max. ${formatFixedDe(selectedEdgeFuseUpdate.maxSafeFuseA, 0)} A für ${formatFixedDe(cableTarget.crossSectionMm2, 1)} mm²)` : ''}`
                : `Sicherung wird auf ${formatFixedDe(selectedEdgeFuseUpdate.nextFuseSize, 0)} A gesetzt`}
            </span>
          </p>
        )}

      {/* Preset Datasheet Reset Notice */}
      {datasheetResetTargets.length > 0 && (
        <p
          data-testid="sizing-handoff-datasheet-reset"
          className={
            isDockedDesktop
              ? 'mt-1.5 flex items-start gap-1.5 text-ink-soft'
              : 'mx-3.5 mb-2 flex items-start gap-1.5 text-ink-soft'
          }
          role="status"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" aria-hidden="true" />
          <span>
            Beim Übernehmen werden hinterlegte Modell-Datenblattwerte für{' '}
            {formatGermanList(datasheetResetTargets.map((item) => item.displayLabel))} zurückgesetzt und auf
            konservative Standardwerte umgestellt.
          </span>
        </p>
      )}

      {/* Undersized MPPT Warning */}
      {undersizedMppt.length > 0 && (
        <p
          className={
            isDockedDesktop
              ? 'mt-1.5 flex items-start gap-1.5 text-warn'
              : 'mx-3.5 mb-2 flex items-start gap-1.5 text-warn'
          }
          role="alert"
        >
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
    </>
  );

  if (isDockedDesktop) {
    return (
      <section
        ref={containerRef}
        data-testid="sizing-handoff-bar"
        data-variant={variant}
        role="region"
        aria-label="Rechner-Übergabe für den Schaltplan"
        className="w-full shrink-0 border-t border-rule-strong bg-surface-panel px-4 py-2 text-xs text-foreground"
      >
        {/* Top Row: Kicker, count, inline voltage conflict + segmented toggle, dismiss */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <span className="kicker text-copper">Schaltplan-Übergabe</span>
            <span className="text-ink-soft">
              {totalItemCount === 1
                ? '1 vorgemerkter Wert bereit'
                : `${totalItemCount} vorgemerkte Werte bereit`}
            </span>
            {voltageConflictControls}
            {powerstationTargetControls}
            {solarSourceControls}
          </div>
          <button
            type="button"
            onClick={handleDismissClick}
            data-testid="sizing-handoff-dismiss"
            aria-label="Übergabe verwerfen"
            className="flex h-6 w-6 shrink-0 items-center justify-center border border-control-border bg-paper text-ink-soft hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Bottom Row: Compact summary + cable selector on left, primary actions on right */}
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <div className="min-w-0 flex-1 space-y-1">
            {nodePreviewItems.length > 0 && (
              <ul className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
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

            {cableReferenceItems.length > 0 && (
              <div
                data-testid="sizing-handoff-cable-section"
                className="flex flex-wrap items-center gap-x-3 gap-y-1"
              >
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  {cableReferenceItems.map((item) => (
                    <div key={item.key} className="flex flex-wrap items-baseline gap-x-1.5">
                      <span className="text-ink-soft">{item.label}:</span>
                      <span className="measure font-mono font-semibold text-ink">{item.detail}</span>
                    </div>
                  ))}
                </div>

                {eligibleCableEdges.length > 0 ? (
                  <div className="flex max-w-full min-w-0 flex-wrap items-center gap-1.5">
                    <label htmlFor="sizing-handoff-target-cable" className="text-ink-soft">
                      Zielkabel:
                    </label>
                    <NativeSelect
                      id="sizing-handoff-target-cable"
                      data-testid="sizing-handoff-target-cable"
                      value={selectedTargetEdgeId}
                      onChange={(e) => setUserPickedEdgeId(e.target.value)}
                      wrapperClassName="w-auto min-w-[12rem] max-w-full"
                      className="border-control-border bg-paper py-1.5 pr-8 pl-2 font-mono text-xs font-medium text-ink focus:border-copper"
                    >
                      {eligibleCableEdges.map((edge) => (
                        <option key={edge.id} value={edge.id}>
                          {edge.label}
                        </option>
                      ))}
                      <option value="">Nur als Hinweis merken</option>
                    </NativeSelect>
                  </div>
                ) : (
                  <span
                    data-testid="sizing-handoff-cable-reference-note"
                    className="border border-rule bg-paper px-2 py-0.5 text-xs text-ink-soft"
                  >
                    Hinweis · kein DC-Kabel im Plan
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleDismissClick}
              className="h-7 px-3 text-xs"
            >
              Verwerfen
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleApplyClick}
              data-testid="sizing-handoff-apply"
              className="h-7 gap-1.5 px-3 text-xs"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              {hasMutations ? 'Übernehmen' : 'Verstanden'}
            </Button>
          </div>
        </div>

        {warningsSection}
      </section>
    );
  }

  return (
    <section
      ref={containerRef}
      data-testid="sizing-handoff-bar"
      data-variant={variant}
      role="region"
      aria-label="Rechner-Übergabe für den Schaltplan"
      className={
        isDocked
          ? 'w-full shrink-0 border-t border-rule-strong bg-surface-panel text-xs text-foreground'
          : 'border border-rule-strong bg-surface-panel text-xs text-foreground shadow-[var(--cad-shadow-overlay)]'
      }
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2 border-b border-rule px-3.5 py-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <span className="kicker text-copper">Schaltplan-Übergabe</span>
          <span className="text-ink-soft">
            {totalItemCount === 1
              ? '1 vorgemerkter Wert bereit'
              : `${totalItemCount} vorgemerkte Werte bereit`}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {handleMinimizeClick && (
            <button
              type="button"
              onClick={handleMinimizeClick}
              data-testid="sizing-handoff-minimize"
              aria-label="Übergabe minimieren"
              className={
                isDockedMobile
                  ? 'flex h-9 w-9 shrink-0 items-center justify-center border border-control-border text-ink-soft hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none'
                  : 'flex h-7 w-7 shrink-0 items-center justify-center border border-control-border text-ink-soft hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none'
              }
            >
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={handleDismissClick}
            data-testid="sizing-handoff-dismiss"
            aria-label="Übergabe verwerfen"
            className={
              isDockedMobile
                ? 'flex h-9 w-9 shrink-0 items-center justify-center border border-control-border text-ink-soft hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none'
                : 'flex h-7 w-7 shrink-0 items-center justify-center border border-control-border text-ink-soft hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none'
            }
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Inline Voltage-Conflict Strip */}
      {voltageConflictControls}

      {/* Inline Powerstation Target Toggle */}
      {powerstationTargetControls}

      {/* Inline Solar Source Comparison Toggle */}
      {solarSourceControls}

      {/* Node Updates List */}
      {nodePreviewItems.length > 0 && (
        <ul
          className={
            isDockedMobile ? 'max-h-28 space-y-1 overflow-y-auto px-3.5 py-2' : 'space-y-1 px-3.5 py-2.5'
          }
        >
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
            <div className="flex max-w-full min-w-0 flex-wrap items-center gap-1.5">
              <label htmlFor="sizing-handoff-target-cable" className="text-ink-soft">
                Zielkabel:
              </label>
              <NativeSelect
                id="sizing-handoff-target-cable"
                data-testid="sizing-handoff-target-cable"
                value={selectedTargetEdgeId}
                onChange={(e) => setUserPickedEdgeId(e.target.value)}
                wrapperClassName="w-auto min-w-[12rem] max-w-full"
                className="border-control-border bg-paper py-1.5 pr-8 pl-2 font-mono text-xs font-medium text-ink focus:border-copper"
              >
                {eligibleCableEdges.map((edge) => (
                  <option key={edge.id} value={edge.id}>
                    {edge.label}
                  </option>
                ))}
                <option value="">Nur als Hinweis merken</option>
              </NativeSelect>
            </div>
          ) : (
            <span
              data-testid="sizing-handoff-cable-reference-note"
              className="border border-rule bg-paper px-2 py-0.5 text-xs text-ink-soft"
            >
              Hinweis · kein DC-Kabel im Plan
            </span>
          )}
        </div>
      )}

      {warningsSection}

      {/* Footer Action Row */}
      <div className="flex items-center justify-end gap-2 border-t border-rule bg-paper/70 px-3.5 py-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleDismissClick}
          className={isDockedMobile ? 'min-h-10 px-3 text-xs' : 'h-8 px-3 text-xs'}
        >
          Verwerfen
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={handleApplyClick}
          data-testid="sizing-handoff-apply"
          className={isDockedMobile ? 'min-h-10 gap-1.5 px-3 text-xs' : 'h-8 gap-1.5 px-3 text-xs'}
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          {hasMutations ? 'Übernehmen' : 'Verstanden'}
        </Button>
      </div>
    </section>
  );
}
