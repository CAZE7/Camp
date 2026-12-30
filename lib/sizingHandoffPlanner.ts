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
import { PRESET_MANAGED_KEYS_BY_TYPE, type HardwarePresetNodeType } from './domain/hardwarePresetMetadata';
import { calculateMaxFuse, maxFuseForDisplay } from './electrical';
import { normalizeBatteryChemistry } from './peukert';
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

export type SizingHandoffPresetNodeType =
  'battery' | 'powerstation' | 'inverter' | 'dcdcCharger' | 'solar' | 'roofSolar';

export const PRESET_METADATA_KEYS = ['presetId', 'manufacturer', 'model'] as const;

const NUMERIC_TOLERANCE = 1e-6;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function finitePositiveOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function numbersDiffer(current: unknown, next: number): boolean {
  const currentNum = typeof current === 'number' && Number.isFinite(current) ? current : null;
  if (currentNum === null) return true;
  return Math.abs(currentNum - next) > NUMERIC_TOLERANCE;
}

function classifyNominalVoltage(value: number): '12V' | '24V' | '48V' | 'unknown' {
  if (!Number.isFinite(value)) return 'unknown';
  if (value >= 10 && value < 18) return '12V';
  if (value >= 18 && value < 36) return '24V';
  if (value >= 36 && value < 72) return '48V';
  return 'unknown';
}

function voltagesDiffer(current: unknown, next: number): boolean {
  const currentNum = finitePositiveOrNull(current) ?? 12;
  const currentClass = classifyNominalVoltage(currentNum);
  const nextClass = classifyNominalVoltage(next);
  if (currentClass !== 'unknown' && nextClass !== 'unknown') {
    return currentClass !== nextClass;
  }
  return Math.abs(currentNum - next) > 0.5;
}

function chemistriesDiffer(current: unknown, next: string): boolean {
  const currentNormalized = normalizeBatteryChemistry(current);
  const nextNormalized = normalizeBatteryChemistry(next);
  if (currentNormalized !== null && nextNormalized !== null) {
    return currentNormalized !== nextNormalized;
  }
  const currentStr = isNonEmptyString(current) ? current.trim().toLowerCase() : '';
  return currentStr !== next.trim().toLowerCase();
}

function managedPresetTypeOf(nodeType: SizingHandoffPresetNodeType): HardwarePresetNodeType {
  return nodeType === 'roofSolar' ? 'solar' : nodeType;
}

/**
 * Prüft, ob ein Knoten über Preset-Metadaten (`presetId`, `manufacturer` oder
 * `model`) an ein konkretes Hardware-Modell gebunden ist.
 */
export function hasPresetMetadata(data: Record<string, unknown> | undefined): boolean {
  if (!data) return false;
  return PRESET_METADATA_KEYS.some((key) => isNonEmptyString(data[key]));
}

export interface PrimarySizingValues {
  capacity?: number;
  capacityWh?: number;
  chemistry?: BatteryChemistry;
  nominalVoltage?: number;
  continuousPower?: number;
  surgePower?: number;
  amps?: number;
  watts?: number;
}

/**
 * Erkennt, ob eine Größenübergabe mindestens einen primären
 * Dimensionierungsparameter eines vorhandenen Bauteils verändert.
 */
export function hasPrimarySizingChanged(
  nodeType: SizingHandoffPresetNodeType,
  currentData: Record<string, unknown> | undefined,
  nextPrimary: PrimarySizingValues
): boolean {
  const data = currentData ?? {};
  switch (nodeType) {
    case 'battery': {
      if (nextPrimary.capacity !== undefined && numbersDiffer(data.capacity, nextPrimary.capacity)) {
        return true;
      }
      if (nextPrimary.chemistry !== undefined && chemistriesDiffer(data.chemistry, nextPrimary.chemistry)) {
        return true;
      }
      if (
        nextPrimary.nominalVoltage !== undefined &&
        voltagesDiffer(data.nominalVoltage, nextPrimary.nominalVoltage)
      ) {
        return true;
      }
      return false;
    }
    case 'inverter': {
      const currentContinuous =
        finitePositiveOrNull(data.continuousPower) ?? finitePositiveOrNull(data.watts);
      if (
        nextPrimary.continuousPower !== undefined &&
        numbersDiffer(currentContinuous, nextPrimary.continuousPower)
      ) {
        return true;
      }
      if (nextPrimary.surgePower !== undefined && numbersDiffer(data.surgePower, nextPrimary.surgePower)) {
        return true;
      }
      if (nextPrimary.nominalVoltage !== undefined) {
        const currentVoltage =
          finitePositiveOrNull(data.nominalVoltage) ?? finitePositiveOrNull(data.systemVoltageV);
        if (voltagesDiffer(currentVoltage, nextPrimary.nominalVoltage)) {
          return true;
        }
      }
      return false;
    }
    case 'powerstation': {
      if (nextPrimary.capacityWh !== undefined && numbersDiffer(data.capacityWh, nextPrimary.capacityWh)) {
        return true;
      }
      if (nextPrimary.chemistry !== undefined && chemistriesDiffer(data.chemistry, nextPrimary.chemistry)) {
        return true;
      }
      const currentContinuous =
        finitePositiveOrNull(data.continuousPower) ?? finitePositiveOrNull(data.watts);
      if (
        nextPrimary.continuousPower !== undefined &&
        numbersDiffer(currentContinuous, nextPrimary.continuousPower)
      ) {
        return true;
      }
      if (nextPrimary.surgePower !== undefined && numbersDiffer(data.surgePower, nextPrimary.surgePower)) {
        return true;
      }
      if (
        nextPrimary.nominalVoltage !== undefined &&
        voltagesDiffer(data.nominalVoltage, nextPrimary.nominalVoltage)
      ) {
        return true;
      }
      return false;
    }
    case 'dcdcCharger': {
      return nextPrimary.amps !== undefined && numbersDiffer(data.amps, nextPrimary.amps);
    }
    case 'solar':
    case 'roofSolar': {
      return nextPrimary.watts !== undefined && numbersDiffer(data.watts, nextPrimary.watts);
    }
  }
}

export interface BuildSizingHandoffPresetResetOptions {
  nodeType: SizingHandoffPresetNodeType;
  currentData: Record<string, unknown> | undefined;
  handoffPatch: Record<string, unknown>;
  primarySizingChanged: boolean;
  preservedKeys?: readonly string[];
  previousPresetLabel?: string;
  fallbackLabel?: string;
}

export interface SizingHandoffPresetResetResult {
  patch: Record<string, unknown>;
  willClearDatasheetFields: boolean;
}

/**
 * Erzeugt das Daten-Patch für eine Größenübergabe oder bestätigte
 * Spannungsumstellung auf einem bestehenden Knoten.
 *
 * Ändert sich mindestens ein primärer Dimensionierungsparameter auf einem
 * Preset-gebundenen Knoten, werden alle nicht vom Handoff geschriebenen
 * `PRESET_MANAGED_KEYS_BY_TYPE`-Felder sowie `presetId`, `manufacturer` und
 * `model` explizit auf `undefined` gesetzt. Nutzereigene Kontextfelder
 * (`role`, `designator`, `hours`, `bank*`, `acSourceId`, eigene Labels) bleiben
 * unberührt. Ein unverändertes Preset-Label wird auf `fallbackLabel`
 * zurückgesetzt.
 */
export function buildSizingHandoffPresetResetPatch({
  nodeType,
  currentData,
  handoffPatch,
  primarySizingChanged,
  preservedKeys,
  previousPresetLabel,
  fallbackLabel,
}: BuildSizingHandoffPresetResetOptions): SizingHandoffPresetResetResult {
  if (!primarySizingChanged || !hasPresetMetadata(currentData)) {
    return {
      patch: { ...handoffPatch },
      willClearDatasheetFields: false,
    };
  }

  const managedKeys = PRESET_MANAGED_KEYS_BY_TYPE[managedPresetTypeOf(nodeType)];
  const preserved = new Set(preservedKeys ?? []);
  const patch: Record<string, unknown> = {};

  for (const key of managedKeys) {
    if (Object.prototype.hasOwnProperty.call(handoffPatch, key) || preserved.has(key)) continue;
    patch[key] = undefined;
  }

  for (const metaKey of PRESET_METADATA_KEYS) {
    patch[metaKey] = undefined;
  }

  Object.assign(patch, handoffPatch);

  if (
    !Object.prototype.hasOwnProperty.call(handoffPatch, 'label') &&
    isNonEmptyString(previousPresetLabel) &&
    isNonEmptyString(fallbackLabel)
  ) {
    const currentLabel = isNonEmptyString(currentData?.label) ? currentData.label.trim() : '';
    if (currentLabel === previousPresetLabel.trim()) {
      patch.label = fallbackLabel;
    }
  }

  return {
    patch,
    willClearDatasheetFields: true,
  };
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
  manufacturer?: undefined;
  model?: undefined;
  label?: string;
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
  return (
    hasNumericField(data.isc) ||
    hasNumericField(data.voc) ||
    hasNumericField(data.tempCoefficient) ||
    hasPresetMetadata(data)
  );
}

/**
 * Löst das Ziel-Solarmodul (`solar` oder `roofSolar`) für eine Solar-Übergabe
 * auf und liefert das reine Daten-Patch-Objekt.
 *
 * Ändert sich die Modulleistung eines vorhandenen Panels, werden veraltete
 * Datenblatt-/Preset-Felder (`isc`, `voc`, `tempCoefficient`, `presetId`,
 * `manufacturer`, `model`) explizit geleert, damit nachgelagerte Auslegung und
 * MPPT-Prüfung nicht mit veralteten Kurzschluss- oder Leerlaufwerten rechnen.
 * Bei unveränderter Leistung bleiben vorhandene Datenblattwerte erhalten.
 */
export function resolveSolarHandoffTarget(
  nodes: readonly Node[],
  targetWatts: number,
  previousPresetLabel?: string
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
  const wattsChanged = Math.abs(currentWatts - targetWatts) > NUMERIC_TOLERANCE;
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

  const currentLabel = isNonEmptyString(targetNode.data?.label) ? targetNode.data.label.trim() : '';
  const shouldResetPresetLabel =
    wattsChanged && isNonEmptyString(previousPresetLabel) && currentLabel === previousPresetLabel.trim();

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
        manufacturer: undefined,
        model: undefined,
        ...(shouldResetPresetLabel ? { label: 'Solarmodul' } : {}),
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

export interface SizingHandoffDatasheetResetTarget {
  nodeId: string;
  nodeType: SizingHandoffPresetNodeType;
  displayLabel: string;
}

const HANDOFF_NODE_TYPE_LABEL: Readonly<Record<SizingHandoffPresetNodeType, string>> = {
  battery: 'Aufbaubatterie',
  powerstation: 'Powerstation',
  inverter: 'Wechselrichter',
  dcdcCharger: 'Ladebooster',
  solar: 'Solarmodul',
  roofSolar: 'Solarmodul',
};

function formatDatasheetResetDisplayLabel(
  nodeType: SizingHandoffPresetNodeType,
  data: Record<string, unknown> | undefined
): string {
  const typeLabel = HANDOFF_NODE_TYPE_LABEL[nodeType];
  const nodeLabel = isNonEmptyString(data?.label) ? data.label.trim() : '';
  if (nodeLabel.length > 0 && nodeLabel !== typeLabel) {
    return `${typeLabel} (${nodeLabel})`;
  }
  return typeLabel;
}

export interface CollectSizingHandoffDatasheetResetsInput {
  nodes: readonly Node[];
  handoff: SizingHandoffState | undefined;
  resolvedHandoff: ResolvedSizingHandoff;
  solarTargetWatts: number | null;
  powerstationTarget?: 'powerstation' | 'discrete';
}

/**
 * Ermittelt vor dem Anwenden einer Größenübergabe alle bestehenden Knoten im
 * Schaltplan, bei denen hinterlegte Modell-Datenblattwerte zurückgesetzt werden
 * (inkl. bestätigter Spannungsumstellung).
 */
export function collectSizingHandoffDatasheetResets({
  nodes,
  handoff,
  resolvedHandoff,
  solarTargetWatts,
  powerstationTarget = 'powerstation',
}: CollectSizingHandoffDatasheetResetsInput): SizingHandoffDatasheetResetTarget[] {
  const affected: SizingHandoffDatasheetResetTarget[] = [];
  const seenIds = new Set<string>();
  const addTarget = (node: Node, nodeType: SizingHandoffPresetNodeType) => {
    if (seenIds.has(node.id)) return;
    seenIds.add(node.id);
    affected.push({
      nodeId: node.id,
      nodeType,
      displayLabel: formatDatasheetResetDisplayLabel(
        nodeType,
        node.data as Record<string, unknown> | undefined
      ),
    });
  };

  const preferPowerstationTarget = powerstationTarget !== 'discrete';
  const existingHouseBattery = nodes.find((n) => n.type === 'battery' && n.data?.role !== 'starter');
  const existingInverter = nodes.find((n) => n.type === 'inverter');
  const existingPowerstation = nodes.find((n) => n.type === 'powerstation');

  const targetPowerstationForBattery = Boolean(
    resolvedHandoff.battery && !existingHouseBattery && preferPowerstationTarget && existingPowerstation
  );
  const targetPowerstationForInverter = Boolean(
    handoff?.inverter && !existingInverter && preferPowerstationTarget && existingPowerstation
  );

  if (resolvedHandoff.battery && existingHouseBattery) {
    const data = existingHouseBattery.data as Record<string, unknown> | undefined;
    if (
      hasPresetMetadata(data) &&
      hasPrimarySizingChanged('battery', data, {
        capacity: resolvedHandoff.battery.effectiveNominalAh,
        chemistry: resolvedHandoff.battery.chemistry,
        ...(resolvedHandoff.battery.nextNodeVoltageV !== undefined
          ? { nominalVoltage: resolvedHandoff.battery.nextNodeVoltageV }
          : {}),
      })
    ) {
      addTarget(existingHouseBattery, 'battery');
    }
  }

  if (existingPowerstation && (targetPowerstationForBattery || targetPowerstationForInverter)) {
    const data = existingPowerstation.data as Record<string, unknown> | undefined;
    const primary: PrimarySizingValues = {};
    if (targetPowerstationForBattery && resolvedHandoff.battery) {
      primary.capacityWh = batteryHandoffCapacityWh(resolvedHandoff.battery);
      primary.chemistry = resolvedHandoff.battery.chemistry;
      if (resolvedHandoff.shouldConvertVoltage && resolvedHandoff.battery.nextNodeVoltageV !== undefined) {
        primary.nominalVoltage = resolvedHandoff.battery.nextNodeVoltageV;
      }
    }
    if (targetPowerstationForInverter && handoff?.inverter) {
      primary.continuousPower = handoff.inverter.continuousWatts;
      primary.surgePower = handoff.inverter.peakSurgeWatts;
      if (resolvedHandoff.shouldConvertVoltage) {
        primary.nominalVoltage = handoff.inverter.systemVoltageV;
      }
    }
    if (hasPresetMetadata(data) && hasPrimarySizingChanged('powerstation', data, primary)) {
      addTarget(existingPowerstation, 'powerstation');
    }
  }

  if (solarTargetWatts !== null) {
    const solarResolution = resolveSolarHandoffTarget(nodes, solarTargetWatts);
    if (solarResolution.targetNode && solarResolution.willClearDatasheetFields) {
      const solarType: SizingHandoffPresetNodeType =
        solarResolution.targetNode.type === 'roofSolar' ? 'roofSolar' : 'solar';
      addTarget(solarResolution.targetNode, solarType);
    }
  }

  if (handoff?.inverter && existingInverter) {
    const data = existingInverter.data as Record<string, unknown> | undefined;
    const existingVoltage =
      finitePositiveOrNull(data?.nominalVoltage) ?? finitePositiveOrNull(data?.systemVoltageV);
    const nextVoltage =
      resolvedHandoff.voltageCompatibility.compatible || resolvedHandoff.shouldConvertVoltage
        ? handoff.inverter.systemVoltageV
        : (existingVoltage ?? resolvedHandoff.keptSchematicVoltageV);
    if (
      hasPresetMetadata(data) &&
      hasPrimarySizingChanged('inverter', data, {
        continuousPower: handoff.inverter.continuousWatts,
        surgePower: handoff.inverter.peakSurgeWatts,
        nominalVoltage: nextVoltage,
      })
    ) {
      addTarget(existingInverter, 'inverter');
    }
  }

  if (handoff?.ladebooster) {
    const existingBooster = nodes.find((n) => n.type === 'dcdcCharger');
    if (existingBooster) {
      const data = existingBooster.data as Record<string, unknown> | undefined;
      const sizedAmps = Math.round(handoff.ladebooster.sizedCurrentA);
      if (hasPresetMetadata(data) && hasPrimarySizingChanged('dcdcCharger', data, { amps: sizedAmps })) {
        addTarget(existingBooster, 'dcdcCharger');
      }
    }
  }

  if (resolvedHandoff.shouldConvertVoltage && resolvedHandoff.voltageCompatibility.targetVoltageV !== null) {
    const targetV = resolvedHandoff.voltageCompatibility.targetVoltageV;
    for (const node of nodes) {
      if (node.type === 'battery' && node.data?.role !== 'starter') {
        const data = node.data as Record<string, unknown> | undefined;
        if (
          hasPresetMetadata(data) &&
          hasPrimarySizingChanged('battery', data, { nominalVoltage: targetV })
        ) {
          addTarget(node, 'battery');
        }
      } else if (node.type === 'inverter') {
        const data = node.data as Record<string, unknown> | undefined;
        if (
          hasPresetMetadata(data) &&
          hasPrimarySizingChanged('inverter', data, { nominalVoltage: targetV })
        ) {
          addTarget(node, 'inverter');
        }
      }
    }
  }

  return affected;
}
