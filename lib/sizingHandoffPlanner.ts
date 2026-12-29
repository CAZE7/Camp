/**
 * lib/sizingHandoffPlanner.ts — Schaltplan-spezifische Handoff-Helfer
 * (Kantenfilterung fuer DC-Kabeluebernahme).
 *
 * Bewusst getrennt von `lib/sizingHandoff.ts`, damit leichtgewichtige
 * Rechner-Seiten wie `/elektrik-planung/` keinen Kanten-/Handle-Domänen-Code
 * in ihr Initial-JS-Budget laden.
 */

import type { BatteryChemistry } from './batterySizing';
import { CAPACITY_STEP_AH } from './batterySizing';
import { sizeCable } from './cableSizing';
import type { Edge, Node } from './domain/graph';
import { edgeDomainOf } from './domain/handleDomains';
import { calculateMaxFuse, maxFuseForDisplay } from './electrical';
import { solarVmpOf, solarWattsOf } from './solar';
import {
  checkHandoffVoltageCompatibility,
  type HandoffVoltageCompatibility,
  type SizingHandoffState,
  type VoltageConflictPolicy,
} from './sizingHandoff';

export interface EffectiveCableCrossSectionHandoff {
  source: 'cable' | 'voltageDrop';
  crossSectionMm2: number | null;
  currentA: number;
  lengthM: number;
  fuseA: number | null;
  exceedsStandardRange: boolean;
  systemVoltageV?: number;
}

/**
 * Effektive Querschnittsempfehlung aus Kabelquerschnitt- oder
 * Spannungsfall-Rechner. Bei beiden Eintraegen gewinnt die neuere Berechnung.
 */
export function effectiveCableCrossSectionHandoff(
  handoff: SizingHandoffState | undefined
): EffectiveCableCrossSectionHandoff | null {
  const cable = handoff?.cable;
  const drop = handoff?.voltageDrop;
  const cableEntry = cable
    ? {
        source: 'cable' as const,
        crossSectionMm2: cable.crossSectionMm2,
        currentA: cable.currentA,
        lengthM: cable.lengthM,
        fuseA: cable.fuseA,
        exceedsStandardRange: false,
        ...(cable.systemVoltageV !== undefined ? { systemVoltageV: cable.systemVoltageV } : {}),
      }
    : null;
  const dropEntry = drop
    ? {
        source: 'voltageDrop' as const,
        crossSectionMm2: drop.recommendedCrossSectionMm2,
        currentA: drop.currentA,
        lengthM: drop.lengthM,
        fuseA: null,
        exceedsStandardRange: drop.recommendedCrossSectionMm2 === null,
        ...(drop.systemVoltageV !== undefined ? { systemVoltageV: drop.systemVoltageV } : {}),
      }
    : null;

  if (cableEntry && dropEntry) {
    return cable!.updatedAt >= drop!.updatedAt ? cableEntry : dropEntry;
  }
  return cableEntry ?? dropEntry;
}

export interface ResolvedBatteryHandoff {
  sourceNominalAh: number;
  sourceVoltageV: number;
  effectiveNominalAh: number;
  effectiveVoltageV: number;
  nextNodeVoltageV: number | undefined;
  newNodeVoltageV: number;
  converted: boolean;
  chemistry: BatteryChemistry;
}

/**
 * Rechnet eine aufgelöste Batterie-Übergabe (Nenn-Ah × effektive Systemspannung)
 * in gerundete Wattstunden für Powerstation-Knoten um.
 */
export function batteryHandoffCapacityWh(battery: ResolvedBatteryHandoff): number {
  return Math.round(battery.effectiveNominalAh * battery.effectiveVoltageV);
}

export interface ResolvedCableHandoff {
  source: 'cable' | 'voltageDrop';
  sourceCrossSectionMm2: number | null;
  sourceVoltageV?: number;
  currentA: number;
  lengthM: number;
  crossSectionMm2: number | null;
  fuseA: number | null;
  maxFuseA: number | null;
  effectiveVoltageV?: number;
  recomputed: boolean;
  exceedsStandardRange: boolean;
  requiredCrossSectionMm2?: number;
}

export interface ResolvedEdgeFuseUpdate {
  previousFuseSize: number | null;
  nextFuseSize: number | null;
  maxSafeFuseA: number | null;
  changed: boolean;
  clamped: boolean;
}

export interface ResolvedSizingHandoff {
  voltageCompatibility: HandoffVoltageCompatibility;
  appliedVoltagePolicy: VoltageConflictPolicy | null;
  shouldConvertVoltage: boolean;
  effectiveSchematicVoltageV: number;
  keptSchematicVoltageV: number;
  battery: ResolvedBatteryHandoff | null;
  cable: ResolvedCableHandoff | null;
}

function safeMaxFuseForCrossSection(crossSectionMm2: number | null): number | null {
  if (crossSectionMm2 === null || !Number.isFinite(crossSectionMm2) || crossSectionMm2 <= 0) return null;
  try {
    return calculateMaxFuse(crossSectionMm2);
  } catch {
    const fallback = maxFuseForDisplay(crossSectionMm2);
    return fallback > 0 ? fallback : null;
  }
}

/**
 * Gemeinsamer reiner Resolver für `SizingHandoffBar` (Vorschau) und
 * `applySizingHandoff` (Mutation): berechnet effektive Batterie-Ah sowie
 * Kabelquerschnitt und Sicherung für die gewählte Konflikt-Strategie und
 * Bordnetzspannung.
 */
export function resolveSizingHandoffForSchematic(
  handoff: SizingHandoffState | undefined,
  schematicVoltageV: number | null,
  voltagePolicy?: VoltageConflictPolicy
): ResolvedSizingHandoff {
  const voltageCompatibility = checkHandoffVoltageCompatibility(handoff, schematicVoltageV);
  const appliedVoltagePolicy: VoltageConflictPolicy | null = voltageCompatibility.compatible
    ? null
    : (voltagePolicy ?? 'keep-schematic');
  const shouldConvertVoltage = !voltageCompatibility.compatible && appliedVoltagePolicy === 'apply-handoff';
  const keptSchematicVoltageV = Math.round(voltageCompatibility.schematicVoltageV * 10) / 10;
  const effectiveSchematicVoltageV =
    shouldConvertVoltage && voltageCompatibility.targetVoltageV !== null
      ? voltageCompatibility.targetVoltageV
      : voltageCompatibility.schematicVoltageV;

  let battery: ResolvedBatteryHandoff | null = null;
  if (handoff?.battery) {
    const { recommendedNominalAh, chemistry, systemVoltageV } = handoff.battery;
    const batteryConflicts = voltageCompatibility.conflicts.some((c) => c.source === 'battery');
    const shouldScaleBattery = appliedVoltagePolicy === 'keep-schematic' && batteryConflicts;
    const nextNodeVoltageV =
      voltageCompatibility.compatible || shouldConvertVoltage ? systemVoltageV : undefined;
    if (shouldScaleBattery) {
      const effectiveVoltageV = voltageCompatibility.schematicVoltageV;
      const rawScaledAh = recommendedNominalAh * (systemVoltageV / effectiveVoltageV);
      const effectiveNominalAh = Math.max(
        CAPACITY_STEP_AH,
        Math.ceil((rawScaledAh - 1e-9) / CAPACITY_STEP_AH) * CAPACITY_STEP_AH
      );
      battery = {
        sourceNominalAh: recommendedNominalAh,
        sourceVoltageV: systemVoltageV,
        effectiveNominalAh,
        effectiveVoltageV,
        nextNodeVoltageV: undefined,
        newNodeVoltageV: keptSchematicVoltageV,
        converted: true,
        chemistry,
      };
    } else {
      battery = {
        sourceNominalAh: recommendedNominalAh,
        sourceVoltageV: systemVoltageV,
        effectiveNominalAh: recommendedNominalAh,
        effectiveVoltageV: systemVoltageV,
        nextNodeVoltageV,
        newNodeVoltageV: nextNodeVoltageV ?? keptSchematicVoltageV,
        converted: false,
        chemistry,
      };
    }
  }

  let cable: ResolvedCableHandoff | null = null;
  const cableTarget = effectiveCableCrossSectionHandoff(handoff);
  if (cableTarget) {
    const cableConflicts =
      cableTarget.systemVoltageV !== undefined &&
      voltageCompatibility.conflicts.some((c) => c.source === cableTarget.source);
    const shouldRecomputeCable = appliedVoltagePolicy === 'keep-schematic' && cableConflicts;
    if (cableTarget.exceedsStandardRange || cableTarget.crossSectionMm2 === null) {
      const referenceVoltageV = shouldRecomputeCable
        ? voltageCompatibility.schematicVoltageV
        : (cableTarget.systemVoltageV ?? effectiveSchematicVoltageV);
      let requiredCrossSectionMm2: number | undefined;
      if (
        Number.isFinite(cableTarget.currentA) &&
        cableTarget.currentA > 0 &&
        Number.isFinite(cableTarget.lengthM) &&
        cableTarget.lengthM > 0 &&
        Number.isFinite(referenceVoltageV) &&
        referenceVoltageV > 0
      ) {
        const sizing = sizeCable(cableTarget.currentA, cableTarget.lengthM, referenceVoltageV);
        if (shouldRecomputeCable && !sizing.exceedsStandardRange) {
          cable = {
            source: cableTarget.source,
            sourceCrossSectionMm2: null,
            ...(cableTarget.systemVoltageV !== undefined
              ? { sourceVoltageV: cableTarget.systemVoltageV }
              : {}),
            currentA: cableTarget.currentA,
            lengthM: cableTarget.lengthM,
            crossSectionMm2: sizing.crossSectionMm2,
            fuseA: sizing.fuseA,
            maxFuseA: sizing.maxFuseA,
            effectiveVoltageV: voltageCompatibility.schematicVoltageV,
            recomputed: true,
            exceedsStandardRange: false,
            requiredCrossSectionMm2: sizing.requiredCrossSectionMm2,
          };
        } else if (sizing.exceedsStandardRange) {
          requiredCrossSectionMm2 = sizing.requiredCrossSectionMm2;
        }
      }
      if (!cable) {
        cable = {
          source: cableTarget.source,
          sourceCrossSectionMm2: null,
          ...(cableTarget.systemVoltageV !== undefined ? { sourceVoltageV: cableTarget.systemVoltageV } : {}),
          currentA: cableTarget.currentA,
          lengthM: cableTarget.lengthM,
          crossSectionMm2: null,
          fuseA: null,
          maxFuseA: null,
          ...(shouldRecomputeCable
            ? { effectiveVoltageV: voltageCompatibility.schematicVoltageV }
            : cableTarget.systemVoltageV !== undefined
              ? { effectiveVoltageV: cableTarget.systemVoltageV }
              : {}),
          recomputed: shouldRecomputeCable,
          exceedsStandardRange: true,
          ...(requiredCrossSectionMm2 !== undefined ? { requiredCrossSectionMm2 } : {}),
        };
      }
    } else if (shouldRecomputeCable) {
      const sizing = sizeCable(
        cableTarget.currentA,
        cableTarget.lengthM,
        voltageCompatibility.schematicVoltageV
      );
      cable = {
        source: cableTarget.source,
        sourceCrossSectionMm2: cableTarget.crossSectionMm2,
        ...(cableTarget.systemVoltageV !== undefined ? { sourceVoltageV: cableTarget.systemVoltageV } : {}),
        currentA: cableTarget.currentA,
        lengthM: cableTarget.lengthM,
        crossSectionMm2: sizing.crossSectionMm2,
        fuseA: sizing.fuseA,
        maxFuseA: sizing.maxFuseA,
        effectiveVoltageV: voltageCompatibility.schematicVoltageV,
        recomputed: true,
        exceedsStandardRange: sizing.exceedsStandardRange,
        requiredCrossSectionMm2: sizing.requiredCrossSectionMm2,
      };
    } else {
      const maxFuseA = safeMaxFuseForCrossSection(cableTarget.crossSectionMm2);
      const boundedFuseA =
        cableTarget.fuseA !== null && maxFuseA !== null
          ? Math.min(cableTarget.fuseA, maxFuseA)
          : cableTarget.fuseA;
      cable = {
        source: cableTarget.source,
        sourceCrossSectionMm2: cableTarget.crossSectionMm2,
        ...(cableTarget.systemVoltageV !== undefined ? { sourceVoltageV: cableTarget.systemVoltageV } : {}),
        currentA: cableTarget.currentA,
        lengthM: cableTarget.lengthM,
        crossSectionMm2: cableTarget.crossSectionMm2,
        fuseA: boundedFuseA,
        maxFuseA,
        ...(cableTarget.systemVoltageV !== undefined
          ? { effectiveVoltageV: cableTarget.systemVoltageV }
          : {}),
        recomputed: false,
        exceedsStandardRange: false,
      };
    }
  }

  return {
    voltageCompatibility,
    appliedVoltagePolicy,
    shouldConvertVoltage,
    effectiveSchematicVoltageV,
    keptSchematicVoltageV,
    battery,
    cable,
  };
}

/**
 * Berechnet den sicheren Sicherungswert einer DC-Zielkante nach einer
 * Kabel-Übergabe: schreibt `resolvedCable.fuseA` (begrenzt auf `calculateMaxFuse`),
 * oder klemmt eine vorhandene zu große Sicherung auf `calculateMaxFuse`.
 */
export function resolveEdgeFuseUpdate(
  existingFuseSize: unknown,
  resolvedCable: Pick<ResolvedCableHandoff, 'crossSectionMm2' | 'fuseA' | 'maxFuseA'>
): ResolvedEdgeFuseUpdate {
  const previousFuseSize =
    typeof existingFuseSize === 'number' && Number.isFinite(existingFuseSize) && existingFuseSize > 0
      ? existingFuseSize
      : null;
  const maxSafeFuseA = resolvedCable.maxFuseA ?? safeMaxFuseForCrossSection(resolvedCable.crossSectionMm2);

  if (resolvedCable.fuseA !== null) {
    const boundedFuseA =
      maxSafeFuseA !== null ? Math.min(resolvedCable.fuseA, maxSafeFuseA) : resolvedCable.fuseA;
    return {
      previousFuseSize,
      nextFuseSize: boundedFuseA,
      maxSafeFuseA,
      changed: previousFuseSize !== boundedFuseA,
      clamped: previousFuseSize !== null && boundedFuseA < previousFuseSize,
    };
  }

  if (previousFuseSize !== null && maxSafeFuseA !== null && previousFuseSize > maxSafeFuseA) {
    return {
      previousFuseSize,
      nextFuseSize: maxSafeFuseA,
      maxSafeFuseA,
      changed: true,
      clamped: true,
    };
  }

  return {
    previousFuseSize,
    nextFuseSize: previousFuseSize,
    maxSafeFuseA,
    changed: false,
    clamped: false,
  };
}

export interface EligibleDcCableEdgeOption {
  id: string;
  label: string;
  currentCrossSectionMm2: number | null;
  selected: boolean;
}

function nodeEndpointLabel(node: Node | undefined, fallbackId: string): string {
  const designator = typeof node?.data?.designator === 'string' ? node.data.designator.trim() : '';
  if (designator.length > 0) return designator;
  const label = typeof node?.data?.label === 'string' ? node.data.label.trim() : '';
  if (label.length > 0) return label;
  return fallbackId;
}

/**
 * Filtert alle DC-Kabelkanten (`DC_12V`) im Schaltplan als waehlbare Ziele
 * fuer die Uebernahme eines Kabelquerschnitts aus den Einzelrechnern.
 */
export function listEligibleDcCableEdges(
  edges: readonly Edge[],
  nodes: readonly Node[]
): EligibleDcCableEdgeOption[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const options: EligibleDcCableEdgeOption[] = [];

  for (const edge of edges) {
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    const data = (edge.data ?? {}) as Record<string, unknown>;
    const explicitDomain = data.edgeDomain;
    const domain: 'DC_12V' | 'AC_230V' | 'Solar' =
      explicitDomain === 'DC_12V' || explicitDomain === 'AC_230V' || explicitDomain === 'Solar'
        ? explicitDomain
        : edgeDomainOf(sourceNode?.type, targetNode?.type, edge.sourceHandle, edge.targetHandle);
    if (domain !== 'DC_12V') continue;

    const sourceLabel = nodeEndpointLabel(sourceNode, edge.source);
    const targetLabel = nodeEndpointLabel(targetNode, edge.target);
    const rawCrossSection = data.crossSection;
    const currentCrossSectionMm2 =
      typeof rawCrossSection === 'number' && Number.isFinite(rawCrossSection) && rawCrossSection > 0
        ? rawCrossSection
        : null;
    const suffix =
      currentCrossSectionMm2 !== null ? ` (${String(currentCrossSectionMm2).replace('.', ',')} mm²)` : '';

    options.push({
      id: edge.id,
      label: `${sourceLabel} → ${targetLabel}${suffix}`,
      currentCrossSectionMm2,
      selected: Boolean(edge.selected),
    });
  }

  return options;
}

export interface SolarHandoffDataPatch {
  watts: number;
  vmp: number;
  voltage: undefined;
  amps: number;
  isc?: undefined;
  voc?: undefined;
  tempCoefficient?: undefined;
  presetId?: undefined;
}

export interface ResolvedSolarHandoffTarget {
  targetNode: Node | null;
  watts: number;
  vmp: number;
  amps: number;
  wattsChanged: boolean;
  willClearDatasheetFields: boolean;
  dataPatch: SolarHandoffDataPatch;
}

function hasSolarDatasheetFields(node: Node): boolean {
  const data = node.data as Record<string, unknown> | undefined;
  if (!data) return false;
  const hasNumericField = (value: unknown): boolean =>
    typeof value === 'number' && Number.isFinite(value) && value !== 0;
  const hasPresetId = typeof data.presetId === 'string' && data.presetId.trim().length > 0;
  return (
    hasNumericField(data.isc) ||
    hasNumericField(data.voc) ||
    hasNumericField(data.tempCoefficient) ||
    hasPresetId
  );
}

/**
 * Löst das Ziel-Solarmodul (`solar` oder `roofSolar`) für eine Solar-Übergabe
 * auf und liefert das reine Daten-Patch-Objekt.
 *
 * Ändert sich die Modulleistung eines vorhandenen Panels, werden veraltete
 * Datenblatt-/Preset-Felder (`isc`, `voc`, `tempCoefficient`, `presetId`)
 * explizit geleert, damit nachgelagerte Auslegung und MPPT-Prüfung nicht mit
 * veralteten Kurzschluss- oder Leerlaufwerten rechnen. Bei unveränderter
 * Leistung bleiben vorhandene Datenblattwerte erhalten.
 */
export function resolveSolarHandoffTarget(
  nodes: readonly Node[],
  targetWatts: number
): ResolvedSolarHandoffTarget {
  const targetNode =
    nodes.find((n) => n.type === 'solar') ?? nodes.find((n) => n.type === 'roofSolar') ?? null;

  if (!targetNode) {
    const vmp = 18;
    const amps = Math.round((targetWatts / vmp) * 10) / 10;
    return {
      targetNode: null,
      watts: targetWatts,
      vmp,
      amps,
      wattsChanged: false,
      willClearDatasheetFields: false,
      dataPatch: {
        watts: targetWatts,
        vmp,
        voltage: undefined,
        amps,
      },
    };
  }

  const currentWatts = Number(solarWattsOf(targetNode));
  const wattsChanged = Math.abs(currentWatts - targetWatts) > 1e-6;
  const vmp = Number(solarVmpOf(targetNode));
  const existingAmps =
    typeof targetNode.data?.amps === 'number' &&
    Number.isFinite(targetNode.data.amps) &&
    targetNode.data.amps > 0
      ? targetNode.data.amps
      : null;
  const amps =
    !wattsChanged && existingAmps !== null ? existingAmps : Math.round((targetWatts / vmp) * 10) / 10;
  const willClearDatasheetFields = wattsChanged && hasSolarDatasheetFields(targetNode);

  const dataPatch: SolarHandoffDataPatch = wattsChanged
    ? {
        watts: targetWatts,
        vmp,
        voltage: undefined,
        amps,
        isc: undefined,
        voc: undefined,
        tempCoefficient: undefined,
        presetId: undefined,
      }
    : {
        watts: targetWatts,
        vmp,
        voltage: undefined,
        amps,
      };

  return {
    targetNode,
    watts: targetWatts,
    vmp,
    amps,
    wattsChanged,
    willClearDatasheetFields,
    dataPatch,
  };
}
