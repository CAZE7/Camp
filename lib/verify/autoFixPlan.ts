/**
 * lib/verify/autoFixPlan.ts — DETERMINISTISCHER AUTO-FIX-PLANER (REINE DOMÄNE).
 *
 * Simuliert gekoppelte Querschnitts-, Sicherungs- und Einbauort-Korrekturen
 * auf einer Kopie der Kanten (maximal `MAX_AUTO_FIX_PASSES` = 3 Durchläufe)
 * und prüft nach jedem Durchlauf erneut über `verifyPlan`.
 *
 * Schichten- und Sicherheitsgrenzen:
 *   - Regel A: reine `lib/`-Domäne, kein React, kein Store, keine UI.
 *   - Regel K: vollständig deterministisch (`String.localeCompare` auf Edge-IDs).
 *   - Regel M: keine erfundenen Datenblattwerte, kein Überschreiten der
 *     VDE-Querschnittstabelle oder Bauform-Grenzen, kein Hinzufügen neuer
 *     Schutzorgane, keine Knoten- oder Geometrie-Änderungen (Regel C).
 */

import { STANDARD_MCB_RATINGS_A } from '../acProtection';
import { FUSE_MAX_UNPROTECTED_LENGTH_M, STANDARD_FUSE_SIZES, VDE_SIZES } from '../electrical';
import { cableIzFor, clearDatasheetOnCrossSectionChange, tableCableIzFor } from '../cableConditions';
import type { CableEdgeData } from '../domain/cableEdgeData';
import { resolveFusedBusbarPlusSlotForEdge } from '../domain/fusedBusbar';
import type { Node } from '../domain/graph';
import { findingDedupeKey, type PlannerErrorSeverity } from '../planner/plannerError';
import {
  FUSE_SPECS,
  FUSE_TYPE_LABELS,
  isFuseType,
  isFuseTypeRatedForCurrent,
  maxCurrentAOfFuseType,
  maxVoltageVOfFuseType,
} from '../shortCircuit';
import {
  solarArrayTopologyOf,
  solarEdgeFuseFloorOf,
  type SolarArrayTopology,
  type SolarEdgeFuseStatus,
} from '../solar';
import { mm2, toNumber } from '../units';

import {
  bundledCircuitsFor,
  cableConditionsFor,
  createPassContext,
  dcReturnPairsFor,
  verificationOptions,
  type PassContext,
  type VerificationOptions,
} from './context';
import { isOvercurrentProtection } from './deviceClasses';
import { isCoverageEvent } from './events';
import {
  buildConductionGraph,
  labelOfNode,
  nominalVoltageOfCable,
  type PlanEdge,
  type RouteLengthPxByEdgeId,
} from './graph';
import { sortedCables, upstreamChain, type OvercurrentPlacement, type UpstreamDevice } from './pathSearch';
import { SELECTIVITY_RATIO_HEURISTIC, effectiveAmpacityA, voltageDropBudgetPercent } from './physics';
import { verifyPlan } from './pipeline';
import {
  dropOfCable,
  findAcModePathsToComponent,
  findLowestDropPathToComponent,
  type VoltageDropPathResult,
} from './powerPath';
import { buildPortGraph, type PortGraph } from './topology';
import type {
  AuditEvent,
  CableModel,
  EntityKind,
  FindingKind,
  RuleId,
  VerificationReport,
  VerificationSeverity,
  VerificationVerdict,
} from './types';

/** Maximale Anzahl an Simulations-Durchläufen (gebundenes Konvergenz-Budget). */
export const MAX_AUTO_FIX_PASSES = 3;

/** Regel-IDs, für die dieser Planer deterministische Kanten-Korrekturen simuliert. */
export const AUTO_FIXABLE_RULE_IDS = [
  'AMP-001-ib-in-iz',
  'AMP-003-source-protection-position',
  'AMP-005-selectivity',
  'VDR-001-voltage-drop-edge',
  'VDR-002-voltage-drop-path',
] as const;

export type AutoFixableRuleId = (typeof AUTO_FIXABLE_RULE_IDS)[number];

const EPSILON = 1e-9;

/** Mindest-Nennstrom für die 1,6:1-Selektivitätsheuristik (wie `ampacity.ts`). */
const MIN_SELECTIVITY_UPSTREAM_A = 16;

/** Klartext-Hinweis im Review-Dialog, wenn eine Datenblatt-Strombelastbarkeit verworfen wird. */
const DATASHEET_CLEARED_REASON =
  'Datenblatt-Strombelastbarkeit wurde zurückgesetzt, da sich der Leitungsquerschnitt geändert hat.';

/** Atomares Kanten-Patch-Payload für die Übernahme im Store. */
export interface AutoFixEdgePatch {
  edgeId: string;
  crossSection?: number;
  fuseSize?: number;
  fuseOffset?: number;
}

/** Vorher-/Nachher-Werte einer einzelnen geänderten Leitung. */
export interface AutoFixEdgeValues {
  crossSection?: number;
  fuseSize?: number;
  fuseOffset?: number;
}

/** Strukturierter Diff für eine betroffene Leitung in der Korrektur-Vorschau. */
export interface AutoFixEdgeDiff {
  edgeId: string;
  label: string;
  initial: AutoFixEdgeValues;
  proposed: AutoFixEdgeValues;
  patch: AutoFixEdgePatch;
  reasons: readonly string[];
  ruleIds: readonly RuleId[];
}

/** Verbleibender manueller Punkt nach der Simulation. */
export interface AutoFixManualItem {
  ruleId: RuleId;
  entityKind: EntityKind;
  entityId: string;
  severity: VerificationSeverity;
  kind: FindingKind;
  message: string;
  remedy: string;
}

/** Kompakte Zusammenfassung eines `VerificationReport` für Vorher/Nachher. */
export interface AutoFixReportSummary {
  verdict: VerificationVerdict;
  criticalCount: number;
  violationCount: number;
  incompleteCount: number;
  totalEventCount: number;
  certificateHash: string;
}

/** Gesamtergebnis der deterministischen Korrektur-Simulation. */
export interface AutoFixPlan {
  passesExecuted: number;
  converged: boolean;
  initialSummary: AutoFixReportSummary;
  simulatedSummary: AutoFixReportSummary;
  simulatedReport: VerificationReport;
  edgeDiffs: readonly AutoFixEdgeDiff[];
  remainingManualItems: readonly AutoFixManualItem[];
}

/** Ergebnis einer Teil-Simulation (z. B. wenn der Nutzer einzelne Kanten abwählt). */
export interface AutoFixSelectionSimulation {
  simulatedSummary: AutoFixReportSummary;
  simulatedReport: VerificationReport;
  remainingManualItems: readonly AutoFixManualItem[];
}

interface EdgeChangeTracker {
  reasons: Set<string>;
  ruleIds: Set<RuleId>;
}

interface EdgePatchStep {
  edgeId: string;
  crossSection?: number;
  fuseSize?: number;
  clearI2A?: boolean;
  fuseOffset?: number;
  ruleId: RuleId;
  reason: string;
}

interface CandidateMutation {
  key: string;
  ruleId: RuleId;
  entityKind: EntityKind;
  entityId: string;
  steps: readonly EdgePatchStep[];
}

type FuseCatalogResult =
  | {
      kind: 'ok';
      ratings: readonly number[];
      isAc: boolean;
      fuseTypeLabel: string | null;
      minCurrentA: number | null;
      maxCurrentA: number | null;
    }
  | {
      kind: 'voltage-exceeded';
      fuseTypeLabel: string;
      maxVoltageV: number;
      edgeVoltageV: number;
      isSolar?: boolean;
    }
  | {
      kind: 'unresolved-voltage';
      fuseTypeLabel: string | null;
      status: CableModel['dcIslandStatus'];
      solarStatus?: SolarEdgeFuseStatus;
    };

type FuseCoordinationResult =
  | {
      kind: 'matched';
      rating: number;
    }
  | {
      kind: 'below-min-current';
      fuseTypeLabel: string;
      minCurrentA: number;
      minRequiredA: number;
      maxAllowedA: number;
    }
  | {
      kind: 'above-max-current';
      fuseTypeLabel: string;
      maxCurrentA: number;
      minRequiredA: number;
    }
  | {
      kind: 'no-coordinated-rating';
      minStandardFuse: number | null;
    };

function formatDe(value: number, decimals = 1): string {
  const fixed = value.toFixed(decimals);
  return fixed.replace('.', ',');
}

function cloneEdges(edges: readonly PlanEdge[]): PlanEdge[] {
  return edges.map((edge) => ({
    ...edge,
    data: edge.data ? { ...edge.data } : {},
  }));
}

function cloneTrackers(trackers: ReadonlyMap<string, EdgeChangeTracker>): Map<string, EdgeChangeTracker> {
  const copy = new Map<string, EdgeChangeTracker>();
  for (const [edgeId, entry] of trackers.entries()) {
    copy.set(edgeId, {
      reasons: new Set(entry.reasons),
      ruleIds: new Set(entry.ruleIds),
    });
  }
  return copy;
}

function buildEdgeMap(edges: readonly PlanEdge[]): Map<string, PlanEdge> {
  const map = new Map<string, PlanEdge>();
  for (const edge of edges) {
    map.set(edge.id, edge);
  }
  return map;
}

function auditEventDedupeKey(event: AuditEvent): string {
  const severity: PlannerErrorSeverity =
    event.kind === 'UNVERIFIABLE' ? 'info' : event.severity === 'CRITICAL_SAFETY' ? 'critical' : 'warning';
  return findingDedupeKey({
    ruleId: event.ruleId,
    severity,
    nodeIds: event.entity.kind === 'node' ? [event.entity.id] : [],
    edgeIds: event.entity.kind === 'edge' ? [event.entity.id] : [],
  });
}

function dedupeActiveEvents(report: VerificationReport): AuditEvent[] {
  const seen = new Set<string>();
  const out: AuditEvent[] = [];
  for (const event of report.events) {
    if (isCoverageEvent(event)) continue;
    const key = auditEventDedupeKey(event);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(event);
  }
  return out;
}

function violationDedupeKeys(report: VerificationReport): Set<string> {
  const keys = new Set<string>();
  for (const event of dedupeActiveEvents(report)) {
    if (event.kind === 'VIOLATION') {
      keys.add(auditEventDedupeKey(event));
    }
  }
  return keys;
}

function newlyIntroducedViolations(
  baselineReport: VerificationReport,
  candidateReport: VerificationReport
): AuditEvent[] {
  const baselineKeys = violationDedupeKeys(baselineReport);
  return dedupeActiveEvents(candidateReport).filter(
    (event) => event.kind === 'VIOLATION' && !baselineKeys.has(auditEventDedupeKey(event))
  );
}

function safetyRegressionEvents(
  baselineReport: VerificationReport,
  candidateReport: VerificationReport
): AuditEvent[] {
  return newlyIntroducedViolations(baselineReport, candidateReport).filter(
    (event) =>
      event.severity === 'CRITICAL_SAFETY' ||
      event.ruleId === 'AMP-005-selectivity' ||
      event.ruleId === 'RCD-005-loop-impedance'
  );
}

function summarizeReport(report: VerificationReport): AutoFixReportSummary {
  const activeEvents = dedupeActiveEvents(report);
  let criticalCount = 0;
  let violationCount = 0;
  let incompleteCount = 0;
  for (const event of activeEvents) {
    if (event.kind === 'UNVERIFIABLE') {
      incompleteCount += 1;
    } else {
      violationCount += 1;
      if (event.severity === 'CRITICAL_SAFETY') {
        criticalCount += 1;
      }
    }
  }
  return {
    verdict: report.verdict,
    criticalCount,
    violationCount,
    incompleteCount,
    totalEventCount: activeEvents.length,
    certificateHash: report.certificate.certificateHash,
  };
}

function manualNoteKey(ruleId: RuleId, entityKind: EntityKind, entityId: string): string {
  return `${ruleId}:${entityKind}:${entityId}`;
}

function extractManualItems(
  report: VerificationReport,
  manualNotes?: ReadonlyMap<string, string>
): AutoFixManualItem[] {
  return dedupeActiveEvents(report).map((event) => {
    const note = manualNotes?.get(manualNoteKey(event.ruleId, event.entity.kind, event.entity.id));
    return {
      ruleId: event.ruleId,
      entityKind: event.entity.kind,
      entityId: event.entity.id,
      severity: event.severity,
      kind: event.kind,
      message: event.message,
      remedy: note ? `${note} ${event.autoFixRemedy}` : event.autoFixRemedy,
    };
  });
}

/** Nächster größerer Normquerschnitt in `VDE_SIZES`, sonst `null`. */
function nextVdeCrossSection(currentMm2: number): number | null {
  for (const size of VDE_SIZES) {
    if (size > currentMm2 + EPSILON) return size;
  }
  return null;
}

/** Berechnet `I_z` für eine Leitung bei gegebenem Querschnitt unter denselben Lauf-/Kabelbedingungen. */
function effectiveIzForEdge(
  context: PassContext,
  edgeId: string,
  crossSectionMm2: number,
  options?: { useTableAmpacity?: boolean }
): number | null {
  const own = cableConditionsFor(context, edgeId);
  if (own.kind === 'invalid') return null;
  if (own.kind === 'resolved') {
    try {
      return options?.useTableAmpacity
        ? tableCableIzFor(crossSectionMm2, own.conditions).correctedIz
        : cableIzFor(crossSectionMm2, own.conditions).correctedIz;
    } catch {
      return null;
    }
  }
  try {
    const res = effectiveAmpacityA(mm2(crossSectionMm2), {
      ambientC: context.options.ampacity.ambientC,
      insulation: context.options.ampacity.insulation,
      bundledCircuits: bundledCircuitsFor(context, edgeId),
    });
    return res.izA;
  } catch {
    return null;
  }
}

/** Kleinster Normquerschnitt ≥ `minMm2`, dessen `I_z ≥ requiredA` erfüllt. */
function smallestVdeCrossSectionForCurrent(
  context: PassContext,
  edgeId: string,
  minMm2: number,
  requiredA: number
): { size: number; izA: number } | null {
  for (const size of VDE_SIZES) {
    if (size < minMm2 - EPSILON) continue;
    const izA = effectiveIzForEdge(context, edgeId, size, {
      useTableAmpacity: size > minMm2 + EPSILON,
    });
    if (izA !== null && izA + EPSILON >= requiredA) {
      return { size, izA };
    }
  }
  return null;
}

/**
 * Kleinster VDE-Querschnitt > `currentMm2`, der zusammen mit eventuellen
 * synchronisierten Rückleitern (`syncedReturnIds`) den gesamten Kreis- bzw.
 * Pfad-Spannungsfall auf ≤ `budgetPct` bringt. Falls selbst der maximale
 * Normquerschnitt nicht genügt, wird ein einzelner Schritt (`nextVdeCrossSection`)
 * gewählt, damit der nächste Durchlauf weitere Engstellen anheben kann.
 */
function smallestVdeSizeForLoopBudget(
  loopEntries: ReadonlyArray<{
    edgeId: string;
    dropPercent: number;
    measuredMm2: number;
    currentMm2: number;
  }>,
  candidateEdgeId: string,
  currentMm2: number,
  budgetPct: number,
  syncedReturnIds: ReadonlySet<string>
): number | null {
  if (!(budgetPct > 0)) return nextVdeCrossSection(currentMm2);
  for (const size of VDE_SIZES) {
    if (size <= currentMm2 + EPSILON) continue;
    let simulatedPct = 0;
    for (const entry of loopEntries) {
      const effectiveMm2 =
        entry.edgeId === candidateEdgeId
          ? size
          : syncedReturnIds.has(entry.edgeId)
            ? Math.max(entry.currentMm2, size)
            : entry.currentMm2;
      simulatedPct += entry.dropPercent * (entry.measuredMm2 / effectiveMm2);
    }
    if (simulatedPct <= budgetPct + EPSILON) {
      return size;
    }
  }
  return nextVdeCrossSection(currentMm2);
}

/** Kleinster Normquerschnitt ≥ `requiredMm2` und strikt größer als `currentMm2`. */
function smallestVdeCrossSectionAtLeast(currentMm2: number, requiredMm2: number): number | null {
  for (const size of VDE_SIZES) {
    if (size > currentMm2 + EPSILON && size + EPSILON >= requiredMm2) {
      return size;
    }
  }
  return null;
}

/**
 * Bestimmt den zulässigen Nennstrom-Katalog für eine Kante:
 * - 230-V-AC-Leitungen: IEC 60898-1 (`STANDARD_MCB_RATINGS_A`)
 * - Solar-Leitungen: `STANDARD_FUSE_SIZES`, begrenzt durch den vollen
 *   Bauform-Nennstrombereich (`minCurrentA`–`maxCurrentA` aus `FUSE_SPECS`)
 *   und die Bauform-Spannungsgrenze gegen die PV-Kalt-Leerlaufspannung
 *   (`solarFuseContext.coldVocV`, ohne stillen Rückfall auf `Vmp`).
 * - DC-Leitungen: `STANDARD_FUSE_SIZES`, begrenzt durch den vollen
 *   Bauform-Nennstrombereich und die Bauform-Spannungsgrenze gegen die
 *   kantenspezifische Inselspannung (`nominalVoltageOfCable`).
 */
function fuseCatalogForEdge(context: PassContext, edge: PlanEdge): FuseCatalogResult {
  const cable = context.graph.cableById.get(edge.id);
  if (cable?.domain === 'AC_LV') {
    return {
      kind: 'ok',
      ratings: STANDARD_MCB_RATINGS_A,
      isAc: true,
      fuseTypeLabel: null,
      minCurrentA: null,
      maxCurrentA: null,
    };
  }

  const rawFuseType = edge.data?.fuseType;
  const validFuseType = isFuseType(rawFuseType) ? rawFuseType : null;
  const fuseTypeLabel = validFuseType ? FUSE_TYPE_LABELS[validFuseType] : null;
  const isSolar = cable?.carrier === 'solar';
  let edgeVoltageV: number;

  if (isSolar) {
    const pvContext = cable.solarFuseContext;
    if (!pvContext || pvContext.status !== 'resolved') {
      return {
        kind: 'unresolved-voltage',
        fuseTypeLabel,
        status: undefined,
        solarStatus: pvContext?.status ?? 'unresolved-topology',
      };
    }
    edgeVoltageV = pvContext.coldVocV;
  } else {
    if (
      cable &&
      (cable.dcIslandStatus === 'voltage-conflict' ||
        cable.dcIslandStatus === 'unassigned-bank-topology' ||
        cable.dcIslandVoltageV === null)
    ) {
      return {
        kind: 'unresolved-voltage',
        fuseTypeLabel,
        status: cable.dcIslandStatus,
      };
    }

    edgeVoltageV = cable
      ? nominalVoltageOfCable(cable, context.graph.systemVoltageV)
      : context.graph.systemVoltageV;

    if (!Number.isFinite(edgeVoltageV) || edgeVoltageV <= 0) {
      return {
        kind: 'unresolved-voltage',
        fuseTypeLabel,
        status: cable?.dcIslandStatus,
      };
    }
  }

  const explicitMaxV =
    typeof edge.data?.fuseMaxVoltageV === 'number' &&
    Number.isFinite(edge.data.fuseMaxVoltageV) &&
    edge.data.fuseMaxVoltageV > 0
      ? edge.data.fuseMaxVoltageV
      : null;
  const maxVoltageV = explicitMaxV ?? (validFuseType ? maxVoltageVOfFuseType(validFuseType) : null);

  if (maxVoltageV !== null && edgeVoltageV > maxVoltageV + EPSILON) {
    return {
      kind: 'voltage-exceeded',
      fuseTypeLabel: fuseTypeLabel ?? 'Gewählte Sicherungsbauform',
      maxVoltageV,
      edgeVoltageV,
      isSolar,
    };
  }

  const minCurrentA = validFuseType ? FUSE_SPECS[validFuseType].minCurrentA : null;
  const maxCurrentA = validFuseType ? maxCurrentAOfFuseType(validFuseType) : null;
  const ratings = validFuseType
    ? STANDARD_FUSE_SIZES.filter((rating) => isFuseTypeRatedForCurrent(validFuseType, rating))
    : STANDARD_FUSE_SIZES;

  return {
    kind: 'ok',
    ratings,
    isAc: false,
    fuseTypeLabel,
    minCurrentA,
    maxCurrentA,
  };
}

/** Kleinste Katalog-Stufe ≥ `minRequiredA`, die ≤ `maxAllowedA` bleibt, oder `null`. */
function coordinatedOvercurrentRating(
  ratings: readonly number[],
  minRequiredA: number,
  maxAllowedA: number
): number | null {
  for (const rating of ratings) {
    if (rating >= minRequiredA - EPSILON && rating <= maxAllowedA + EPSILON) {
      return rating;
    }
  }
  return null;
}

/** Kleinste Katalog-Stufe ≥ `minRequiredA`, oder `null`. */
function smallestRatingAtLeast(ratings: readonly number[], minRequiredA: number): number | null {
  for (const rating of ratings) {
    if (rating >= minRequiredA - EPSILON) {
      return rating;
    }
  }
  return null;
}

/**
 * Prüft, ob im zulässigen Bauform-Katalog ein koordinierbarer Sicherungswert
 * existiert, und liefert andernfalls einen strukturierten Eskalationsgrund
 * (z. B. Unterschreitung von `minCurrentA` oder Überschreitung von `maxCurrentA`).
 */
function selectCoordinatedFuseFromCatalog(
  catalog: Extract<FuseCatalogResult, { kind: 'ok' }>,
  minRequiredA: number,
  maxAllowedA: number
): FuseCoordinationResult {
  const matched = coordinatedOvercurrentRating(catalog.ratings, minRequiredA, maxAllowedA);
  if (matched !== null) {
    return { kind: 'matched', rating: matched };
  }
  const requiredStandardRating = catalog.isAc
    ? smallestRatingAtLeast(STANDARD_MCB_RATINGS_A, minRequiredA)
    : smallestRatingAtLeast(STANDARD_FUSE_SIZES, minRequiredA);
  if (
    catalog.minCurrentA !== null &&
    requiredStandardRating !== null &&
    requiredStandardRating < catalog.minCurrentA - EPSILON &&
    maxAllowedA < catalog.minCurrentA - EPSILON
  ) {
    return {
      kind: 'below-min-current',
      fuseTypeLabel: catalog.fuseTypeLabel ?? 'Gewählte Sicherungsbauform',
      minCurrentA: catalog.minCurrentA,
      minRequiredA,
      maxAllowedA,
    };
  }
  const minStandardFuse = smallestRatingAtLeast(catalog.ratings, minRequiredA);
  if (minStandardFuse === null && catalog.fuseTypeLabel !== null && catalog.maxCurrentA !== null) {
    return {
      kind: 'above-max-current',
      fuseTypeLabel: catalog.fuseTypeLabel,
      maxCurrentA: catalog.maxCurrentA,
      minRequiredA,
    };
  }
  return { kind: 'no-coordinated-rating', minStandardFuse };
}

function formatVoltageExceededNote(
  catalog: Extract<FuseCatalogResult, { kind: 'voltage-exceeded' }>
): string {
  if (catalog.isSolar) {
    return `Bauform-Spannungsgrenze überschritten: ${catalog.fuseTypeLabel} ist nur bis ${formatDe(catalog.maxVoltageV, 0)} V DC zugelassen (PV-Kalt-Leerlaufspannung ${formatDe(catalog.edgeVoltageV, 2)} V bei −20 °C, Modellannahme). Bitte PV-geeignete Sicherung manuell wählen oder Bauform („fuseType“) leeren und Datenblattwerte (fuseMaxVoltageV / fuseBreakingCapacity) eintragen.`;
  }
  return `Bauform-Spannungsgrenze überschritten: ${catalog.fuseTypeLabel} ist nur bis ${formatDe(catalog.maxVoltageV, 0)} V DC zugelassen (Inselspannung ${formatDe(catalog.edgeVoltageV)} V). Bitte Sicherungsbauform manuell wechseln (z. B. MRBF oder Class T).`;
}

function formatUnresolvedVoltageNote(
  catalog: Extract<FuseCatalogResult, { kind: 'unresolved-voltage' }>
): string {
  if (catalog.solarStatus !== undefined) {
    if (catalog.solarStatus === 'missing-voc') {
      return 'PV-Kalt-Leerlaufspannung nicht bestimmbar (Modul-Voc fehlt): Automatische Sicherungsanpassung wurde blockiert. Bitte die Datenblatt-Leerlaufspannung (Voc) an jedem Solarmodul eintragen.';
    }
    if (catalog.solarStatus === 'uncomputable-voc') {
      return 'PV-Kalt-Leerlaufspannung nicht berechenbar: Automatische Sicherungsanpassung wurde blockiert. Bitte Leerlaufspannung (Voc) und negativen Temperaturkoeffizienten der Solarmodule prüfen.';
    }
    return 'PV-Sicherungskontext nicht eindeutig bestimmbar: Automatische Sicherungsanpassung wurde blockiert. Bitte PV-Topologie und Modul-Datenblattwerte (Voc, Isc) prüfen.';
  }
  if (catalog.status === 'voltage-conflict') {
    return 'Inselspannung nicht eindeutig (Spannungskonflikt): Automatische Sicherungsanpassung wurde blockiert. Bitte Batterien oder DC-DC-Wandler unterschiedlicher Nennspannung trennen bzw. eine einheitliche Spannung festlegen.';
  }
  if (catalog.status === 'no-battery') {
    return 'Ausgangsspannung des DC-DC-Wandlers fehlt: Automatische Sicherungsanpassung wurde blockiert. Bitte die Nenn-Ausgangsspannung (V) am speisenden DC-DC-Wandler eintragen.';
  }
  return 'Inselspannung nicht eindeutig (Banktopologie unentschieden): Automatische Sicherungsanpassung wurde blockiert. Bitte die Batteriebank-Topologie (parallel, seriell oder seriell-parallel) im Batterie-Inspektor festlegen.';
}

function formatMinCurrentEscalationNote(
  escalation: Extract<FuseCoordinationResult, { kind: 'below-min-current' }>
): string {
  return `Bauform-Mindeststrom unterschritten: ${escalation.fuseTypeLabel} beginnt im Katalog erst ab ${escalation.minCurrentA} A, die Leitung erlaubt hier jedoch nur ${formatDe(escalation.minRequiredA)} A bis ${formatDe(escalation.maxAllowedA)} A. Bitte Sicherungsbauform manuell auf eine für kleinere Ströme geeignete Bauform umstellen (z. B. ATO / Flachsicherung).`;
}

function formatMaxCurrentEscalationNote(
  escalation: Extract<FuseCoordinationResult, { kind: 'above-max-current' }>
): string {
  return `Bauform-Stromgrenze überschritten: ${escalation.fuseTypeLabel} ist auf maximal ${escalation.maxCurrentA} A begrenzt, der benötigte Betriebsstrom beträgt jedoch ${formatDe(escalation.minRequiredA)} A. Bitte Sicherungsbauform manuell auf eine höher belastbare Bauform umstellen (z. B. MIDI, MEGA, ANL, MRBF oder Class T).`;
}

/**
 * Ermittelt je Kante die Selektivitäts-Untergrenze (A) für ihre eigene Sicherung,
 * abgeleitet aus den nächstgelegenen nachgelagerten Überstrom-Schutzorganen nach
 * denselben Topologieregeln wie `checkSelectivity` (`lib/verify/ampacity.ts`).
 */
function downstreamSelectivityFloorMap(
  context: PassContext,
  portGraph: PortGraph,
  workingEdgeById: ReadonlyMap<string, PlanEdge>
): ReadonlyMap<string, number> {
  const floorByEdgeId = new Map<string, number>();

  for (const cable of sortedCables(context.graph)) {
    const ownOvercurrent = cable.protections
      .filter((placement): placement is OvercurrentPlacement => isOvercurrentProtection(placement.device))
      .map((placement) => {
        if (placement.host === 'edge-data') {
          const liveFuse = workingEdgeById.get(placement.hostId)?.data?.fuseSize;
          if (typeof liveFuse === 'number' && Number.isFinite(liveFuse) && liveFuse > 0) {
            return { placement, ratedCurrentA: liveFuse };
          }
        }
        return { placement, ratedCurrentA: placement.device.ratedCurrentA };
      })
      .filter((entry) => entry.ratedCurrentA > 0)
      .sort((a, b) => {
        const byRating = a.ratedCurrentA - b.ratedCurrentA;
        if (byRating !== 0) return byRating;
        return `${a.placement.host}:${a.placement.hostId}`.localeCompare(
          `${b.placement.host}:${b.placement.hostId}`
        );
      });

    const downstream = ownOvercurrent[0];
    if (!downstream) continue;

    const chain = upstreamChain(context.graph, portGraph, cable);
    const nearestUpstream = chain.devices
      .filter((entry): entry is UpstreamDevice & { placement: OvercurrentPlacement } =>
        isOvercurrentProtection(entry.placement.device)
      )
      .sort((a, b) => {
        const aDist = a.distanceFromStartM ?? Number.POSITIVE_INFINITY;
        const bDist = b.distanceFromStartM ?? Number.POSITIVE_INFINITY;
        if (aDist !== bDist) return aDist - bDist;
        return a.placement.device.ratedCurrentA - b.placement.device.ratedCurrentA;
      })[0];

    if (!nearestUpstream || nearestUpstream.placement.host !== 'edge-data') continue;

    const requiredUpstreamA = Math.max(
      MIN_SELECTIVITY_UPSTREAM_A,
      downstream.ratedCurrentA * SELECTIVITY_RATIO_HEURISTIC
    );
    const prev = floorByEdgeId.get(nearestUpstream.hostId) ?? 0;
    if (requiredUpstreamA > prev) {
      floorByEdgeId.set(nearestUpstream.hostId, requiredUpstreamA);
    }
  }

  return floorByEdgeId;
}

/**
 * Findet die zugehörige DC-/Solar-Minus-Rückleitung(en) einer positiven Leitung,
 * damit Querschnittserhöhungen auf Hin- und Rückleiter symmetrisch bleiben.
 *
 * DC-Kanten delegieren an den gemeinsamen Rückleiter-Resolver
 * (`dcReturnPairsFor`, `lib/electricalGraph/dcReturnPairs.ts`), damit auch
 * Shunt-geführte und Split-Busbar-Hauptstränge symmetrisch angehoben werden.
 */
function findPairedNegativeReturnEdgeIds(context: PassContext, posEdgeId: string): readonly string[] {
  const posCable = context.graph.cableById.get(posEdgeId);
  if (!posCable) return [];
  if (posCable.from.polarity !== 'positive' || posCable.to.polarity !== 'positive') return [];

  if (posCable.carrier === 'dc') {
    return dcReturnPairsFor(context).negativeEdgeIdsByPositiveEdgeId.get(posEdgeId) ?? [];
  }

  if (posCable.carrier !== 'solar') return [];

  // Solar-Rückleiter: direkte Endpunkt-Paarung (eigene Domänenregeln).
  const directMatches: string[] = [];
  for (const cable of sortedCables(context.graph)) {
    if (cable.edgeId === posEdgeId) continue;
    if (cable.carrier !== 'solar') continue;
    if (cable.from.polarity !== 'negative' || cable.to.polarity !== 'negative') continue;
    const sameOrder = cable.from.nodeId === posCable.from.nodeId && cable.to.nodeId === posCable.to.nodeId;
    const reverseOrder = cable.from.nodeId === posCable.to.nodeId && cable.to.nodeId === posCable.from.nodeId;
    if (sameOrder || reverseOrder) {
      directMatches.push(cable.edgeId);
    }
  }
  return directMatches;
}

function buildPairedReturnSteps(
  context: PassContext,
  workingEdgeById: ReadonlyMap<string, PlanEdge>,
  posEdgeId: string,
  targetCrossSectionMm2: number,
  ruleId: RuleId
): EdgePatchStep[] {
  const steps: EdgePatchStep[] = [];
  for (const returnEdgeId of findPairedNegativeReturnEdgeIds(context, posEdgeId)) {
    const returnEdge = workingEdgeById.get(returnEdgeId);
    const returnMm2 = returnEdge?.data?.crossSection;
    if (!returnEdge || !returnEdge.data || typeof returnMm2 !== 'number' || !Number.isFinite(returnMm2)) {
      continue;
    }
    if (returnMm2 + EPSILON >= targetCrossSectionMm2) continue;
    steps.push({
      edgeId: returnEdgeId,
      crossSection: targetCrossSectionMm2,
      ruleId,
      reason: `Synchronisiert Rückleiter: Querschnitt wird passend zur Plusleitung auf ${formatDe(targetCrossSectionMm2, targetCrossSectionMm2 % 1 === 0 ? 0 : 1)} mm² angehoben.`,
    });
  }
  return steps;
}

function getTracker(map: Map<string, EdgeChangeTracker>, edgeId: string): EdgeChangeTracker {
  let entry = map.get(edgeId);
  if (!entry) {
    entry = { reasons: new Set<string>(), ruleIds: new Set<RuleId>() };
    map.set(edgeId, entry);
  }
  return entry;
}

function applyCandidateMutation(
  workingEdgeById: ReadonlyMap<string, PlanEdge>,
  trackers: Map<string, EdgeChangeTracker>,
  mutation: CandidateMutation
): boolean {
  let mutated = false;
  for (const step of mutation.steps) {
    const edge = workingEdgeById.get(step.edgeId);
    if (!edge?.data) continue;
    let stepChanged = false;
    let clearedDatasheet = false;
    if (step.crossSection !== undefined && edge.data.crossSection !== step.crossSection) {
      const invalidated = clearDatasheetOnCrossSectionChange(
        edge.data,
        edge.data.crossSection,
        step.crossSection
      );
      edge.data = { ...invalidated.data, crossSection: step.crossSection };
      clearedDatasheet = invalidated.cleared;
      stepChanged = true;
    }
    if (step.fuseSize !== undefined && edge.data.fuseSize !== step.fuseSize) {
      edge.data.fuseSize = step.fuseSize;
      if (step.clearI2A) {
        edge.data.i2A = undefined;
      }
      stepChanged = true;
    }
    if (step.fuseOffset !== undefined && edge.data.fuseOffset !== step.fuseOffset) {
      edge.data.fuseOffset = step.fuseOffset;
      stepChanged = true;
    }
    if (stepChanged) {
      const tracker = getTracker(trackers, edge.id);
      tracker.ruleIds.add(step.ruleId);
      tracker.reasons.add(step.reason);
      if (clearedDatasheet) {
        tracker.reasons.add(DATASHEET_CLEARED_REASON);
      }
      mutated = true;
    }
  }
  return mutated;
}

function isFixableViolation(event: AuditEvent): boolean {
  if (event.kind !== 'VIOLATION' || isCoverageEvent(event)) return false;
  return (AUTO_FIXABLE_RULE_IDS as readonly string[]).includes(event.ruleId);
}

function edgeLabelFor(nodesById: ReadonlyMap<string, Node>, edge: PlanEdge): string {
  const fromNode = nodesById.get(edge.source);
  const toNode = nodesById.get(edge.target);
  const fromRaw =
    fromNode?.data && typeof fromNode.data === 'object'
      ? (fromNode.data as { label?: unknown }).label
      : undefined;
  const toRaw =
    toNode?.data && typeof toNode.data === 'object' ? (toNode.data as { label?: unknown }).label : undefined;
  const fromLabel =
    typeof fromRaw === 'string' && fromRaw.trim() !== '' ? fromRaw.trim() : (fromNode?.type ?? edge.source);
  const toLabel =
    typeof toRaw === 'string' && toRaw.trim() !== '' ? toRaw.trim() : (toNode?.type ?? edge.target);
  return `${fromLabel} → ${toLabel}`;
}

function formatRegressionExplanation(regressions: readonly AuditEvent[]): string {
  const ruleIds = [...new Set(regressions.map((event) => event.ruleId))].sort((a, b) => a.localeCompare(b));
  if (ruleIds.includes('RCD-005-loop-impedance')) {
    return 'Automatische Anpassung verworfen: Ein größerer Leitungsschutzschalter würde die Abschaltbedingung (Schleifenimpedanz, RCD-005) verletzen. Bitte Leitungslänge, Querschnitt, Charakteristik oder FI-Schutz manuell prüfen.';
  }
  if (ruleIds.includes('AMP-005-selectivity')) {
    return 'Automatische Anpassung verworfen: Die Änderung würde die Selektivität zu nachgelagerten Schutzorganen (AMP-005) verletzen. Bitte Schutzkaskade und Querschnitt manuell abstimmen.';
  }
  return `Automatische Anpassung verworfen: Die Änderung würde einen neuen Sicherheitsverstoß (${ruleIds.join(', ')}) auslösen. Bitte Leitung und Schutzorgan manuell prüfen.`;
}

/** Optionen für `computeAutoFixPlan` und `simulateAutoFixSelection`. */
export type AutoFixOptions = Partial<VerificationOptions> & {
  /** Optionale geroutete Kabellängen in Canvas-Pixeln (`edgeId` → px aus `routeAllCables()`). */
  routeLengthPxByEdgeId?: RouteLengthPxByEdgeId;
};

/**
 * Berechnet einen deterministischen, mehrstufig verifizierten Korrekturplan
 * (maximal 3 Prüfläufe) ohne die Eingabekanten zu mutieren.
 */
export function computeAutoFixPlan(
  nodes: readonly Node[],
  edges: readonly PlanEdge[],
  options?: AutoFixOptions
): AutoFixPlan {
  const { routeLengthPxByEdgeId, ...verificationOverrides } = options ?? {};
  const resolvedOptions = verificationOptions(verificationOverrides);
  const initialEdgeById = buildEdgeMap(edges);
  const nodesById = new Map<string, Node>();
  for (const node of nodes) {
    nodesById.set(node.id, node);
  }

  let workingEdges = cloneEdges(edges);
  let workingEdgeById = buildEdgeMap(workingEdges);

  const initialReport = verifyPlan({
    nodes,
    edges: workingEdges,
    options: resolvedOptions,
    ...(routeLengthPxByEdgeId !== undefined ? { routeLengthPxByEdgeId } : {}),
  });
  const initialSummary = summarizeReport(initialReport);

  let trackers = new Map<string, EdgeChangeTracker>();
  const manualNotes = new Map<string, string>();
  const blockedMutationKeys = new Set<string>();
  let currentReport = initialReport;
  let passesExecuted = 0;

  for (let pass = 0; pass < MAX_AUTO_FIX_PASSES; pass += 1) {
    const violations = currentReport.events.filter(isFixableViolation);
    if (violations.length === 0) break;

    const passStartEdges = cloneEdges(workingEdges);
    const passStartTrackers = cloneTrackers(trackers);
    const passMutations: CandidateMutation[] = [];

    const graph = buildConductionGraph(nodes, workingEdges, {
      context: resolvedOptions.context,
      ...(routeLengthPxByEdgeId !== undefined ? { routeLengthPxByEdgeId } : {}),
    });
    const context = createPassContext(nodes, workingEdges, graph, resolvedOptions);
    const portGraph = buildPortGraph(graph);

    const recordAndApply = (mutation: CandidateMutation): boolean => {
      if (blockedMutationKeys.has(mutation.key)) return false;
      const changed = applyCandidateMutation(workingEdgeById, trackers, mutation);
      if (changed) {
        passMutations.push(mutation);
      }
      return changed;
    };

    let crossSectionMutatedBeforeVdr002 = false;

    // 1. Querschnitts-Anhebungen zuerst (AMP-001 I_b > I_z, VDR-001, danach frisch geprüftes VDR-002),
    //    deterministisch in stabiler Edge-ID-Reihenfolge (`String.localeCompare`).
    const edgeViolations = violations
      .filter((event) => event.entity.kind === 'edge')
      .sort((a, b) => {
        const byEdge = a.entity.id.localeCompare(b.entity.id);
        if (byEdge !== 0) return byEdge;
        return a.ruleId.localeCompare(b.ruleId);
      });

    // 1a. AMP-001 (I_b > I_z)
    for (const event of edgeViolations) {
      if (event.ruleId !== 'AMP-001-ib-in-iz') continue;
      const ib = event.details?.ibA;
      const iz = event.details?.izA;
      if (typeof ib !== 'number' || typeof iz !== 'number' || !(ib > iz + EPSILON)) continue;
      // Sicherstellen, dass es sich um den I_b > I_z-Befund handelt (nicht I_b > I_n oder I_n > I_z)
      if (event.equation.includes('I_b > I_n') || event.equation.includes('I_n > I_z')) continue;

      const edge = workingEdgeById.get(event.entity.id);
      const currentMm2 = edge?.data?.crossSection;
      if (!edge || !edge.data || typeof currentMm2 !== 'number' || !Number.isFinite(currentMm2)) continue;

      const target = smallestVdeCrossSectionForCurrent(context, edge.id, currentMm2, ib);
      if (target && target.size > currentMm2 + EPSILON) {
        const mutation: CandidateMutation = {
          key: `amp001-cs:${edge.id}:${target.size}`,
          ruleId: event.ruleId,
          entityKind: 'edge',
          entityId: edge.id,
          steps: [
            {
              edgeId: edge.id,
              crossSection: target.size,
              ruleId: event.ruleId,
              reason: `Behebt Überlastung: Betriebsstrom ${formatDe(ib)} A bleibt sicher unter der neuen Belastbarkeit von ${formatDe(target.izA)} A.`,
            },
            ...buildPairedReturnSteps(context, workingEdgeById, edge.id, target.size, event.ruleId),
          ],
        };
        if (recordAndApply(mutation)) {
          crossSectionMutatedBeforeVdr002 = true;
        }
      }
    }

    // 1b. VDR-001 (Einzelleitung- / DC-Vollkreis-Spannungsfall)
    for (const event of edgeViolations) {
      if (event.ruleId !== 'VDR-001-voltage-drop-edge') continue;
      const measuredPct = event.calculatedValue;
      const budgetPct = event.allowedLimit;
      if (
        typeof measuredPct !== 'number' ||
        typeof budgetPct !== 'number' ||
        !(budgetPct > 0) ||
        !(measuredPct > budgetPct + EPSILON)
      ) {
        continue;
      }
      const posCable = context.graph.cableById.get(event.entity.id);
      if (posCable?.carrier === 'dc') {
        const posDrop = dropOfCable(context, posCable, 1);
        const pairedNegIds = findPairedNegativeReturnEdgeIds(context, posCable.edgeId);
        const loopEntries: Array<{
          edgeId: string;
          dropPercent: number;
          measuredMm2: number;
          currentMm2: number;
        }> = [];
        for (const loopEdgeId of [posCable.edgeId, ...pairedNegIds]) {
          const loopCable = context.graph.cableById.get(loopEdgeId);
          const workingLoopEdge = workingEdgeById.get(loopEdgeId);
          const workingMm2 = workingLoopEdge?.data?.crossSection;
          if (!loopCable || typeof workingMm2 !== 'number' || !Number.isFinite(workingMm2)) continue;
          const drop = dropOfCable(
            context,
            loopCable,
            1,
            loopEdgeId === posCable.edgeId ? undefined : posDrop?.trace.currentA
          );
          if (!drop || loopCable.crossSectionMm2 === null) continue;
          loopEntries.push({
            edgeId: loopEdgeId,
            dropPercent: drop.percent,
            measuredMm2: loopCable.crossSectionMm2,
            currentMm2: workingMm2,
          });
        }
        const rankedLoop = [...loopEntries].sort((a, b) => {
          const diff = b.dropPercent - a.dropPercent;
          if (Math.abs(diff) > EPSILON) return diff;
          return a.edgeId.localeCompare(b.edgeId);
        });
        for (const candidate of rankedLoop) {
          const targetEdge = workingEdgeById.get(candidate.edgeId);
          const currentMm2 = targetEdge?.data?.crossSection;
          if (
            !targetEdge ||
            !targetEdge.data ||
            typeof currentMm2 !== 'number' ||
            !Number.isFinite(currentMm2)
          ) {
            continue;
          }
          const syncedReturnIds = new Set(findPairedNegativeReturnEdgeIds(context, targetEdge.id));
          const targetSize = smallestVdeSizeForLoopBudget(
            loopEntries,
            targetEdge.id,
            currentMm2,
            budgetPct,
            syncedReturnIds
          );
          if (targetSize === null) continue;
          const mutation: CandidateMutation = {
            key: `vdr001-cs:${targetEdge.id}:${targetSize}`,
            ruleId: event.ruleId,
            entityKind: 'edge',
            entityId: event.entity.id,
            steps: [
              {
                edgeId: targetEdge.id,
                crossSection: targetSize,
                ruleId: event.ruleId,
                reason: `Behebt Spannungsfall: ${formatDe(measuredPct)} % überschreitet das Limit von ${formatDe(budgetPct, 0)} %.`,
              },
              ...buildPairedReturnSteps(context, workingEdgeById, targetEdge.id, targetSize, event.ruleId),
            ],
          };
          if (recordAndApply(mutation)) {
            crossSectionMutatedBeforeVdr002 = true;
            break;
          }
        }
        continue;
      }

      const edge = workingEdgeById.get(event.entity.id);
      const currentMm2 = edge?.data?.crossSection;
      if (!edge || !edge.data || typeof currentMm2 !== 'number' || !Number.isFinite(currentMm2)) continue;

      const measuredMm2 = context.graph.cableById.get(edge.id)?.crossSectionMm2 ?? currentMm2;
      const requiredMm2 = measuredMm2 * (measuredPct / budgetPct);
      const targetSize = smallestVdeCrossSectionAtLeast(currentMm2, requiredMm2);
      if (targetSize !== null) {
        const mutation: CandidateMutation = {
          key: `vdr001-cs:${edge.id}:${targetSize}`,
          ruleId: event.ruleId,
          entityKind: 'edge',
          entityId: edge.id,
          steps: [
            {
              edgeId: edge.id,
              crossSection: targetSize,
              ruleId: event.ruleId,
              reason: `Behebt Spannungsfall: ${formatDe(measuredPct)} % überschreitet das Limit von ${formatDe(budgetPct, 0)} %.`,
            },
            ...buildPairedReturnSteps(context, workingEdgeById, edge.id, targetSize, event.ruleId),
          ],
        };
        if (recordAndApply(mutation)) {
          crossSectionMutatedBeforeVdr002 = true;
        }
      }
    }

    // 1c. VDR-002 (kumulierter Pfad-Spannungsfall — nach eventuellen 1a/1b-Änderungen neu verifizieren,
    //     damit VDR-002 niemals auf veralteten Vor-Pass-Daten eine bereits korrigierte Leitung doppelt hochstuft).
    const sortVdr002Events = (a: AuditEvent, b: AuditEvent): number => {
      const entityCmp = a.entity.id.localeCompare(b.entity.id);
      if (entityCmp !== 0) return entityCmp;
      return (a.counterexample?.[0] ?? '').localeCompare(b.counterexample?.[0] ?? '');
    };
    let vdr002Events = violations
      .filter((event) => event.ruleId === 'VDR-002-voltage-drop-path' && event.entity.kind === 'node')
      .sort(sortVdr002Events);

    let vdr002Context = context;
    let vdr002PortGraph = portGraph;

    if (vdr002Events.length > 0 && crossSectionMutatedBeforeVdr002) {
      const preVdr002Report = verifyPlan({
        nodes,
        edges: workingEdges,
        options: resolvedOptions,
        ...(routeLengthPxByEdgeId !== undefined ? { routeLengthPxByEdgeId } : {}),
      });
      vdr002Events = preVdr002Report.events
        .filter(
          (event) =>
            isFixableViolation(event) &&
            event.ruleId === 'VDR-002-voltage-drop-path' &&
            event.entity.kind === 'node'
        )
        .sort(sortVdr002Events);
      if (vdr002Events.length > 0) {
        const refreshedGraph = buildConductionGraph(nodes, workingEdges, {
          context: resolvedOptions.context,
          ...(routeLengthPxByEdgeId !== undefined ? { routeLengthPxByEdgeId } : {}),
        });
        vdr002Context = createPassContext(nodes, workingEdges, refreshedGraph, resolvedOptions);
        vdr002PortGraph = buildPortGraph(refreshedGraph);
      }
    }

    const selectViolatingAcPath = (event: AuditEvent): VoltageDropPathResult | null => {
      const acBudget = event.allowedLimit ?? voltageDropBudgetPercent('standard', 'ac');
      const violatingModePaths = findAcModePathsToComponent(
        vdr002Context,
        vdr002PortGraph,
        event.entity.id
      ).filter(
        (entry) =>
          entry.path !== null && entry.path.steps.length > 0 && entry.path.totalPercent > acBudget + EPSILON
      );
      if (violatingModePaths.length === 0) return null;

      const counterexampleSource = event.counterexample?.[0];
      if (counterexampleSource) {
        const matched = violatingModePaths.find((entry) => {
          const firstFromNodeId = entry.path?.steps[0]?.cable.from.nodeId;
          return (
            firstFromNodeId !== undefined &&
            labelOfNode(vdr002Context.graph, firstFromNodeId) === counterexampleSource
          );
        });
        if (matched?.path) return matched.path;
      }

      violatingModePaths.sort((a, b) => {
        const diff = (b.path?.totalPercent ?? 0) - (a.path?.totalPercent ?? 0);
        if (Math.abs(diff) > EPSILON) return diff;
        return a.mode.localeCompare(b.mode);
      });
      return violatingModePaths[0]?.path ?? null;
    };

    const steppedInThisPassForVdr002 = new Set<string>();
    for (const event of vdr002Events) {
      const domain = event.allowedLimit === voltageDropBudgetPercent('standard', 'ac') ? 'AC_LV' : 'DC_ELV';
      const path =
        domain === 'AC_LV'
          ? selectViolatingAcPath(event)
          : findLowestDropPathToComponent(vdr002Context, vdr002PortGraph, event.entity.id, domain);
      if (!path || path.steps.length === 0) continue;

      const ranked = [...path.steps].sort((a, b) => {
        const diff = b.dropPercent - a.dropPercent;
        if (Math.abs(diff) > EPSILON) return diff;
        return a.cable.edgeId.localeCompare(b.cable.edgeId);
      });

      const budgetPct = event.allowedLimit;
      const pathEntries = path.steps
        .map((step) => {
          const workingEdge = workingEdgeById.get(step.cable.edgeId);
          const workingMm2 = workingEdge?.data?.crossSection;
          const measuredMm2 = step.cable.crossSectionMm2;
          if (
            typeof workingMm2 !== 'number' ||
            !Number.isFinite(workingMm2) ||
            measuredMm2 === null ||
            !Number.isFinite(measuredMm2)
          ) {
            return null;
          }
          return {
            edgeId: step.cable.edgeId,
            dropPercent: step.dropPercent,
            measuredMm2,
            currentMm2: workingMm2,
          };
        })
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

      for (const candidateStep of ranked) {
        const candidateEdgeId = candidateStep.cable.edgeId;
        if (steppedInThisPassForVdr002.has(candidateEdgeId)) break;
        const edge = workingEdgeById.get(candidateEdgeId);
        const currentMm2 = edge?.data?.crossSection;
        if (!edge || !edge.data || typeof currentMm2 !== 'number' || !Number.isFinite(currentMm2)) continue;
        const syncedReturnIds = new Set(findPairedNegativeReturnEdgeIds(vdr002Context, edge.id));
        const nextSize =
          typeof budgetPct === 'number' && budgetPct > 0
            ? smallestVdeSizeForLoopBudget(pathEntries, edge.id, currentMm2, budgetPct, syncedReturnIds)
            : nextVdeCrossSection(currentMm2);
        if (nextSize === null) continue;

        const loadName = labelOfNode(vdr002Context.graph, event.entity.id);
        const mutation: CandidateMutation = {
          key: `vdr002-cs:${edge.id}:${nextSize}`,
          ruleId: event.ruleId,
          entityKind: 'node',
          entityId: event.entity.id,
          steps: [
            {
              edgeId: edge.id,
              crossSection: nextSize,
              ruleId: event.ruleId,
              reason: `Behebt Pfad-Spannungsfall zu ${loadName}`,
            },
            ...buildPairedReturnSteps(vdr002Context, workingEdgeById, edge.id, nextSize, event.ruleId),
          ],
        };
        if (recordAndApply(mutation)) {
          steppedInThisPassForVdr002.add(edge.id);
          break;
        }
      }
    }

    // 2. Sicherungskoordination (AMP-001 I_b > I_n und I_n > I_z) auf Basis des
    //    aktuellen Querschnitts der Kante (nur bestehende Kantensicherungen).
    let selectivityFloorCache: ReadonlyMap<string, number> | null = null;
    const getSelectivityFloorA = (edgeId: string): number => {
      if (selectivityFloorCache === null) {
        selectivityFloorCache = downstreamSelectivityFloorMap(context, portGraph, workingEdgeById);
      }
      return selectivityFloorCache.get(edgeId) ?? 0;
    };
    let solarTopologyCache: SolarArrayTopology | null = null;
    const getSolarFuseFloorA = (edge: PlanEdge): number => {
      const cable = context.graph.cableById.get(edge.id);
      if (cable?.carrier !== 'solar') return 0;
      if (solarTopologyCache === null) {
        solarTopologyCache = solarArrayTopologyOf(nodes, workingEdges);
      }
      return toNumber(solarEdgeFuseFloorOf(nodes, edge, workingEdges, solarTopologyCache));
    };

    for (const event of edgeViolations) {
      if (event.ruleId !== 'AMP-001-ib-in-iz') continue;
      const isIbOverIn = event.equation.includes('I_b > I_n');
      const isInOverIz = event.equation.includes('I_n > I_z');
      if (!isIbOverIn && !isInOverIz) continue;

      const ib = event.details?.ibA;
      const inA = event.details?.inA;
      if (typeof ib !== 'number' || typeof inA !== 'number') continue;

      const edge = workingEdgeById.get(event.entity.id);
      const currentMm2 = edge?.data?.crossSection;
      if (!edge || !edge.data || typeof currentMm2 !== 'number' || !Number.isFinite(currentMm2)) continue;

      const currentIz = effectiveIzForEdge(context, edge.id, currentMm2);
      if (currentIz === null) continue;

      const isFusedBusbarSlotEdge =
        resolveFusedBusbarPlusSlotForEdge(edge, nodesById.get(edge.source), nodesById.get(edge.target)) !==
        null;
      const hasOwnFuse =
        !isFusedBusbarSlotEdge &&
        typeof edge.data.fuseSize === 'number' &&
        Number.isFinite(edge.data.fuseSize) &&
        edge.data.fuseSize > 0;

      if (isIbOverIn) {
        if (!hasOwnFuse) continue;
        const catalog = fuseCatalogForEdge(context, edge);
        if (catalog.kind === 'voltage-exceeded') {
          manualNotes.set(manualNoteKey(event.ruleId, 'edge', edge.id), formatVoltageExceededNote(catalog));
          continue;
        }
        if (catalog.kind === 'unresolved-voltage') {
          manualNotes.set(manualNoteKey(event.ruleId, 'edge', edge.id), formatUnresolvedVoltageNote(catalog));
          continue;
        }

        const solarFloorA = getSolarFuseFloorA(edge);
        const minFuseA = Math.max(ib, solarFloorA);
        const usesSolarFloor = solarFloorA > ib + EPSILON;
        const coordination = selectCoordinatedFuseFromCatalog(catalog, minFuseA, currentIz);
        if (coordination.kind === 'matched') {
          if (edge.data.fuseSize !== coordination.rating) {
            const mutation: CandidateMutation = {
              key: `amp001-fuse-up:${edge.id}:${coordination.rating}`,
              ruleId: event.ruleId,
              entityKind: 'edge',
              entityId: edge.id,
              steps: [
                {
                  edgeId: edge.id,
                  fuseSize: coordination.rating,
                  clearI2A: true,
                  ruleId: event.ruleId,
                  reason: usesSolarFloor
                    ? `Koordiniert PV-Sicherungsschutz: ${coordination.rating}-A-Sicherung erfüllt die PV-Mindestabsicherung von ${formatDe(solarFloorA)} A (1,5625 × Isc).`
                    : `Koordiniert Sicherungsschutz: ${coordination.rating}-A-Sicherung deckt den Betriebsstrom von ${formatDe(ib)} A ab.`,
                },
              ],
            };
            recordAndApply(mutation);
          }
        } else if (coordination.kind === 'below-min-current') {
          manualNotes.set(
            manualNoteKey(event.ruleId, 'edge', edge.id),
            formatMinCurrentEscalationNote(coordination)
          );
          continue;
        } else if (coordination.kind === 'above-max-current') {
          manualNotes.set(
            manualNoteKey(event.ruleId, 'edge', edge.id),
            formatMaxCurrentEscalationNote(coordination)
          );
          continue;
        } else if (coordination.minStandardFuse !== null) {
          // Falls kein passender Sicherungswert ≤ I_z existiert: Querschnitt + Sicherung gemeinsam anheben,
          // aber nur innerhalb des zulässigen Katalogs der installierten Bauform.
          const minStandardFuse = coordination.minStandardFuse;
          const targetCross = smallestVdeCrossSectionForCurrent(
            context,
            edge.id,
            currentMm2,
            minStandardFuse
          );
          if (targetCross && targetCross.size > currentMm2 + EPSILON) {
            const mutation: CandidateMutation = {
              key: `amp001-cs-fuse:${edge.id}:${targetCross.size}:${minStandardFuse}`,
              ruleId: event.ruleId,
              entityKind: 'edge',
              entityId: edge.id,
              steps: [
                {
                  edgeId: edge.id,
                  crossSection: targetCross.size,
                  fuseSize: minStandardFuse,
                  clearI2A: true,
                  ruleId: event.ruleId,
                  reason: usesSolarFloor
                    ? `Koordiniert PV-Querschnitt und Sicherung: ${minStandardFuse}-A-Sicherung erfüllt die PV-Mindestabsicherung von ${formatDe(solarFloorA)} A (1,5625 × Isc) und bleibt unter der neuen Belastbarkeit von ${formatDe(targetCross.izA)} A.`
                    : `Koordiniert Querschnitt und Sicherung: ${minStandardFuse}-A-Sicherung deckt ${formatDe(ib)} A Betriebsstrom ab und bleibt unter der neuen Belastbarkeit von ${formatDe(targetCross.izA)} A.`,
                },
                ...buildPairedReturnSteps(context, workingEdgeById, edge.id, targetCross.size, event.ruleId),
              ],
            };
            recordAndApply(mutation);
          }
        }
      } else if (isInOverIz) {
        // Wurde der Querschnitt bereits in diesem Durchlauf ausreichend angehoben?
        if (inA <= currentIz + EPSILON) continue;

        if (hasOwnFuse && ib <= currentIz + EPSILON) {
          const catalog = fuseCatalogForEdge(context, edge);
          if (catalog.kind === 'voltage-exceeded') {
            manualNotes.set(manualNoteKey(event.ruleId, 'edge', edge.id), formatVoltageExceededNote(catalog));
            continue;
          }
          if (catalog.kind === 'unresolved-voltage') {
            manualNotes.set(
              manualNoteKey(event.ruleId, 'edge', edge.id),
              formatUnresolvedVoltageNote(catalog)
            );
            continue;
          }

          const selectivityFloorA = getSelectivityFloorA(edge.id);
          const solarFloorA = getSolarFuseFloorA(edge);
          const minFuseA = Math.max(ib, selectivityFloorA, solarFloorA);
          const coordination = selectCoordinatedFuseFromCatalog(catalog, minFuseA, currentIz);
          if (coordination.kind === 'matched' && coordination.rating !== edge.data.fuseSize) {
            const mutation: CandidateMutation = {
              key: `amp001-fuse-down:${edge.id}:${coordination.rating}`,
              ruleId: event.ruleId,
              entityKind: 'edge',
              entityId: edge.id,
              steps: [
                {
                  edgeId: edge.id,
                  fuseSize: coordination.rating,
                  clearI2A: true,
                  ruleId: event.ruleId,
                  reason: `Koordiniert Sicherungsschutz: ${coordination.rating}-A-Sicherung bleibt unter der zulässigen Belastbarkeit von ${formatDe(currentIz)} A.`,
                },
              ],
            };
            if (recordAndApply(mutation)) {
              continue;
            }
          } else if (coordination.kind === 'below-min-current') {
            manualNotes.set(
              manualNoteKey(event.ruleId, 'edge', edge.id),
              formatMinCurrentEscalationNote(coordination)
            );
            continue;
          } else if (coordination.kind === 'above-max-current') {
            manualNotes.set(
              manualNoteKey(event.ruleId, 'edge', edge.id),
              formatMaxCurrentEscalationNote(coordination)
            );
            continue;
          }
        }

        // Alternativ (z. B. vorgelagerter Sicherungskasten, Selektivitäts-Untergrenze oder I_b > I_z):
        // Querschnitt anheben (inkl. gepaartem Rückleiter).
        const targetCross = smallestVdeCrossSectionForCurrent(
          context,
          edge.id,
          currentMm2,
          Math.max(ib, inA)
        );
        if (targetCross && targetCross.size > currentMm2 + EPSILON) {
          const mutation: CandidateMutation = {
            key: `amp001-cs-for-in:${edge.id}:${targetCross.size}`,
            ruleId: event.ruleId,
            entityKind: 'edge',
            entityId: edge.id,
            steps: [
              {
                edgeId: edge.id,
                crossSection: targetCross.size,
                ruleId: event.ruleId,
                reason: `Sichert Leitungsschutz: ${formatDe(inA, 0)}-A-Sicherung bleibt unter der zulässigen Belastbarkeit von ${formatDe(targetCross.izA)} A.`,
              },
              ...buildPairedReturnSteps(context, workingEdgeById, edge.id, targetCross.size, event.ruleId),
            ],
          };
          recordAndApply(mutation);
        }
      }
    }

    // 3. AMP-003 (Einbauort der vorhandenen Sicherung an den Quellenpol setzen)
    for (const event of edgeViolations) {
      if (event.ruleId !== 'AMP-003-source-protection-position') continue;
      const edge = workingEdgeById.get(event.entity.id);
      if (!edge?.data) continue;
      const isFusedBusbarSlotEdge =
        resolveFusedBusbarPlusSlotForEdge(edge, nodesById.get(edge.source), nodesById.get(edge.target)) !==
        null;
      const hasOwnFuse =
        !isFusedBusbarSlotEdge &&
        typeof edge.data.fuseSize === 'number' &&
        Number.isFinite(edge.data.fuseSize) &&
        edge.data.fuseSize > 0;
      const offset = edge.data.fuseOffset;
      if (!hasOwnFuse || typeof offset !== 'number' || !Number.isFinite(offset)) continue;
      if (offset <= FUSE_MAX_UNPROTECTED_LENGTH_M + EPSILON) continue;

      const mutation: CandidateMutation = {
        key: `amp003-offset:${edge.id}:0`,
        ruleId: event.ruleId,
        entityKind: 'edge',
        entityId: edge.id,
        steps: [
          {
            edgeId: edge.id,
            fuseOffset: 0,
            ruleId: event.ruleId,
            reason: 'Erfüllt 0,2-m-Schutzregel',
          },
        ],
      };
      recordAndApply(mutation);
    }

    // 4. AMP-005 (Selektivität: vorgelagerte Kantensicherung und bei Bedarf
    //    deren Querschnitt + gepaarten Rückleiter anheben)
    for (const event of edgeViolations) {
      if (event.ruleId !== 'AMP-005-selectivity') continue;
      const downstreamCable = context.graph.cableById.get(event.entity.id);
      if (!downstreamCable) continue;

      const ownOvercurrent = downstreamCable.protections
        .filter((placement): placement is OvercurrentPlacement => isOvercurrentProtection(placement.device))
        .map((placement) => {
          if (placement.host === 'edge-data') {
            const liveFuse = workingEdgeById.get(placement.hostId)?.data?.fuseSize;
            if (typeof liveFuse === 'number' && Number.isFinite(liveFuse) && liveFuse > 0) {
              return { placement, ratedCurrentA: liveFuse };
            }
          }
          return { placement, ratedCurrentA: placement.device.ratedCurrentA };
        })
        .filter((entry) => entry.ratedCurrentA > 0)
        .sort((a, b) => {
          const byRating = a.ratedCurrentA - b.ratedCurrentA;
          if (byRating !== 0) return byRating;
          return `${a.placement.host}:${a.placement.hostId}`.localeCompare(
            `${b.placement.host}:${b.placement.hostId}`
          );
        });
      const downstream = ownOvercurrent[0];
      if (!downstream) continue;

      const chain = upstreamChain(context.graph, portGraph, downstreamCable);
      const nearestUpstream = chain.devices
        .filter((entry): entry is UpstreamDevice & { placement: OvercurrentPlacement } =>
          isOvercurrentProtection(entry.placement.device)
        )
        .sort((a, b) => {
          const aDist = a.distanceFromStartM ?? Number.POSITIVE_INFINITY;
          const bDist = b.distanceFromStartM ?? Number.POSITIVE_INFINITY;
          if (aDist !== bDist) return aDist - bDist;
          return a.placement.device.ratedCurrentA - b.placement.device.ratedCurrentA;
        })[0];
      if (!nearestUpstream || nearestUpstream.placement.host !== 'edge-data') continue;

      const upstreamEdge = workingEdgeById.get(nearestUpstream.hostId);
      const upstreamMm2 = upstreamEdge?.data?.crossSection;
      if (
        !upstreamEdge ||
        !upstreamEdge.data ||
        typeof upstreamMm2 !== 'number' ||
        !Number.isFinite(upstreamMm2)
      ) {
        continue;
      }
      const isFusedBusbarSlotEdge =
        resolveFusedBusbarPlusSlotForEdge(
          upstreamEdge,
          nodesById.get(upstreamEdge.source),
          nodesById.get(upstreamEdge.target)
        ) !== null;
      const hasOwnFuse =
        !isFusedBusbarSlotEdge &&
        typeof upstreamEdge.data.fuseSize === 'number' &&
        Number.isFinite(upstreamEdge.data.fuseSize) &&
        upstreamEdge.data.fuseSize > 0;
      if (!hasOwnFuse) continue;

      const catalog = fuseCatalogForEdge(context, upstreamEdge);
      if (catalog.kind === 'voltage-exceeded') {
        manualNotes.set(
          manualNoteKey(event.ruleId, 'edge', event.entity.id),
          formatVoltageExceededNote(catalog)
        );
        continue;
      }
      if (catalog.kind === 'unresolved-voltage') {
        manualNotes.set(
          manualNoteKey(event.ruleId, 'edge', event.entity.id),
          formatUnresolvedVoltageNote(catalog)
        );
        continue;
      }

      const upstreamIz = effectiveIzForEdge(context, upstreamEdge.id, upstreamMm2);
      if (upstreamIz === null) continue;

      const upstreamCable = context.graph.cableById.get(upstreamEdge.id);
      const upstreamIb = upstreamCable?.currentA ?? 0;
      const requiredUpstreamA = Math.max(
        MIN_SELECTIVITY_UPSTREAM_A,
        downstream.ratedCurrentA * SELECTIVITY_RATIO_HEURISTIC
      );
      const minFuseA = Math.max(
        requiredUpstreamA,
        upstreamIb,
        getSolarFuseFloorA(upstreamEdge),
        getSelectivityFloorA(upstreamEdge.id)
      );
      const coordination = selectCoordinatedFuseFromCatalog(catalog, minFuseA, upstreamIz);

      if (coordination.kind === 'matched') {
        if (upstreamEdge.data.fuseSize !== coordination.rating) {
          const mutation: CandidateMutation = {
            key: `amp005-fuse-up:${upstreamEdge.id}:${coordination.rating}`,
            ruleId: event.ruleId,
            entityKind: 'edge',
            entityId: event.entity.id,
            steps: [
              {
                edgeId: upstreamEdge.id,
                fuseSize: coordination.rating,
                clearI2A: true,
                ruleId: event.ruleId,
                reason: `Stellt Selektivität her: ${coordination.rating}-A-Sicherung erfüllt ≥ 1,6 × ${formatDe(downstream.ratedCurrentA, 0)} A (${formatDe(requiredUpstreamA)} A).`,
              },
            ],
          };
          recordAndApply(mutation);
        }
      } else if (coordination.kind === 'below-min-current') {
        manualNotes.set(
          manualNoteKey(event.ruleId, 'edge', event.entity.id),
          formatMinCurrentEscalationNote(coordination)
        );
      } else if (coordination.kind === 'above-max-current') {
        manualNotes.set(
          manualNoteKey(event.ruleId, 'edge', event.entity.id),
          formatMaxCurrentEscalationNote(coordination)
        );
      } else if (coordination.minStandardFuse !== null) {
        const minStandardFuse = coordination.minStandardFuse;
        const targetCross = smallestVdeCrossSectionForCurrent(
          context,
          upstreamEdge.id,
          upstreamMm2,
          minStandardFuse
        );
        if (targetCross && targetCross.size > upstreamMm2 + EPSILON) {
          const mutation: CandidateMutation = {
            key: `amp005-cs-fuse:${upstreamEdge.id}:${targetCross.size}:${minStandardFuse}`,
            ruleId: event.ruleId,
            entityKind: 'edge',
            entityId: event.entity.id,
            steps: [
              {
                edgeId: upstreamEdge.id,
                crossSection: targetCross.size,
                fuseSize: minStandardFuse,
                clearI2A: true,
                ruleId: event.ruleId,
                reason: `Stellt Selektivität her: hebt Querschnitt und vorgelagerte Sicherung auf ${minStandardFuse} A an (≥ 1,6 × ${formatDe(downstream.ratedCurrentA, 0)} A, Belastbarkeit ${formatDe(targetCross.izA)} A).`,
              },
              ...buildPairedReturnSteps(
                context,
                workingEdgeById,
                upstreamEdge.id,
                targetCross.size,
                event.ruleId
              ),
            ],
          };
          recordAndApply(mutation);
        }
      }
    }

    if (passMutations.length === 0) break;

    // Monotones Regressions-Gate: Schnellpfad prüft den gesamten Durchlauf einmalig.
    // Nur wenn neue Sicherheitsverstöße (CRITICAL_SAFETY, AMP-005, RCD-005) auftreten,
    // werden die einzelnen Kandidaten-Mutationen schrittweise geprüft und regressierende
    // Änderungen atomar zurückgerollt.
    const candidateReport = verifyPlan({
      nodes,
      edges: workingEdges,
      options: resolvedOptions,
      ...(routeLengthPxByEdgeId !== undefined ? { routeLengthPxByEdgeId } : {}),
    });
    const passRegressions = safetyRegressionEvents(currentReport, candidateReport);

    if (passRegressions.length === 0) {
      passesExecuted += 1;
      currentReport = candidateReport;
      continue;
    }

    // Rückfallpfad: Durchlauf zurückrollen und Kandidaten einzeln gegen das Gate prüfen.
    workingEdges = passStartEdges;
    workingEdgeById = buildEdgeMap(workingEdges);
    trackers = passStartTrackers;

    let stepReport = currentReport;
    let committedAnyInPass = false;

    for (const mutation of passMutations) {
      const beforeStepEdges = cloneEdges(workingEdges);
      const beforeStepTrackers = cloneTrackers(trackers);

      const applied = applyCandidateMutation(workingEdgeById, trackers, mutation);
      if (!applied) continue;

      const trialReport = verifyPlan({
        nodes,
        edges: workingEdges,
        options: resolvedOptions,
        ...(routeLengthPxByEdgeId !== undefined ? { routeLengthPxByEdgeId } : {}),
      });
      const stepRegressions = safetyRegressionEvents(stepReport, trialReport);

      if (stepRegressions.length === 0) {
        stepReport = trialReport;
        committedAnyInPass = true;
      } else {
        workingEdges = beforeStepEdges;
        workingEdgeById = buildEdgeMap(workingEdges);
        trackers = beforeStepTrackers;
        blockedMutationKeys.add(mutation.key);
        manualNotes.set(
          manualNoteKey(mutation.ruleId, mutation.entityKind, mutation.entityId),
          formatRegressionExplanation(stepRegressions)
        );
      }
    }

    if (!committedAnyInPass) break;

    passesExecuted += 1;
    currentReport = stepReport;
  }

  const edgeDiffs: AutoFixEdgeDiff[] = [];
  const sortedEdgeIds = workingEdges.map((edge) => edge.id).sort((a, b) => a.localeCompare(b));

  for (const edgeId of sortedEdgeIds) {
    const initialEdge = initialEdgeById.get(edgeId);
    const finalEdge = workingEdgeById.get(edgeId);
    if (!initialEdge || !finalEdge) continue;

    const initialData: CableEdgeData = initialEdge.data ?? {};
    const finalData: CableEdgeData = finalEdge.data ?? {};

    const crossSectionChanged = finalData.crossSection !== initialData.crossSection;
    const fuseSizeChanged = finalData.fuseSize !== initialData.fuseSize;
    const fuseOffsetChanged = finalData.fuseOffset !== initialData.fuseOffset;

    if (!crossSectionChanged && !fuseSizeChanged && !fuseOffsetChanged) continue;

    const initial: AutoFixEdgeValues = {};
    const proposed: AutoFixEdgeValues = {};
    const patch: AutoFixEdgePatch = { edgeId };

    if (crossSectionChanged) {
      initial.crossSection = initialData.crossSection;
      proposed.crossSection = finalData.crossSection;
      patch.crossSection = finalData.crossSection;
    }
    if (fuseSizeChanged) {
      initial.fuseSize = initialData.fuseSize;
      proposed.fuseSize = finalData.fuseSize;
      patch.fuseSize = finalData.fuseSize;
    }
    if (fuseOffsetChanged) {
      initial.fuseOffset = initialData.fuseOffset;
      proposed.fuseOffset = finalData.fuseOffset;
      patch.fuseOffset = finalData.fuseOffset;
    }

    const tracker = trackers.get(edgeId);
    const reasons = tracker ? [...tracker.reasons] : [];
    if (
      crossSectionChanged &&
      clearDatasheetOnCrossSectionChange(initialData, initialData.crossSection, finalData.crossSection)
        .cleared &&
      !reasons.includes(DATASHEET_CLEARED_REASON)
    ) {
      reasons.push(DATASHEET_CLEARED_REASON);
    }
    const ruleIds = tracker ? [...tracker.ruleIds].sort((a, b) => a.localeCompare(b)) : [];

    edgeDiffs.push({
      edgeId,
      label: edgeLabelFor(nodesById, initialEdge),
      initial,
      proposed,
      patch,
      reasons,
      ruleIds,
    });
  }

  const remainingFixableViolations = currentReport.events.filter(isFixableViolation);
  const newViolations = newlyIntroducedViolations(initialReport, currentReport);
  const converged = remainingFixableViolations.length === 0 && newViolations.length === 0;

  return {
    passesExecuted,
    converged,
    initialSummary,
    simulatedSummary: summarizeReport(currentReport),
    simulatedReport: currentReport,
    edgeDiffs,
    remainingManualItems: extractManualItems(currentReport, manualNotes),
  };
}

/**
 * Simuliert die Auswirkung einer Teilmenge der vorgeschlagenen Kanten-Patches
 * (z. B. nach Abwählen einzelner Leitungen im Review-Dialog) und liefert das
 * neu berechnete Verifikationsergebnis.
 */
export function simulateAutoFixSelection(
  nodes: readonly Node[],
  edges: readonly PlanEdge[],
  diffs: readonly AutoFixEdgeDiff[],
  selectedEdgeIds: ReadonlySet<string>,
  options?: AutoFixOptions
): AutoFixSelectionSimulation {
  const { routeLengthPxByEdgeId, ...verificationOverrides } = options ?? {};
  const resolvedOptions = verificationOptions(verificationOverrides);
  const patchByEdgeId = new Map<string, AutoFixEdgePatch>();
  for (const diff of diffs) {
    if (selectedEdgeIds.has(diff.edgeId)) {
      patchByEdgeId.set(diff.edgeId, diff.patch);
    }
  }

  const simulatedEdges = edges.map((edge) => {
    const patch = patchByEdgeId.get(edge.id);
    if (!patch) return edge;
    let nextData: CableEdgeData = { ...(edge.data ?? {}) };
    if (patch.crossSection !== undefined && patch.crossSection !== nextData.crossSection) {
      const invalidated = clearDatasheetOnCrossSectionChange(
        nextData,
        nextData.crossSection,
        patch.crossSection
      );
      nextData = { ...invalidated.data, crossSection: patch.crossSection };
    }
    if (patch.fuseSize !== undefined) {
      nextData.fuseSize = patch.fuseSize;
      nextData.i2A = undefined;
    }
    if (patch.fuseOffset !== undefined) {
      nextData.fuseOffset = patch.fuseOffset;
    }
    return { ...edge, data: nextData };
  });

  const simulatedReport = verifyPlan({
    nodes,
    edges: simulatedEdges,
    options: resolvedOptions,
    ...(routeLengthPxByEdgeId !== undefined ? { routeLengthPxByEdgeId } : {}),
  });
  return {
    simulatedSummary: summarizeReport(simulatedReport),
    simulatedReport,
    remainingManualItems: extractManualItems(simulatedReport),
  };
}
