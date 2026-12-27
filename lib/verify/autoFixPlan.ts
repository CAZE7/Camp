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
 *     70-mm²-VDE-Tabelle, kein Hinzufügen neuer Schutzorgane, keine
 *     Knoten- oder Geometrie-Änderungen (Regel C).
 */

import { FUSE_MAX_UNPROTECTED_LENGTH_M, STANDARD_FUSE_SIZES, VDE_SIZES, selectFuseSize } from '../electrical';
import { cableIzFor } from '../cableConditions';
import type { CableEdgeData } from '../domain/cableEdgeData';
import { resolveFusedBusbarPlusSlotForEdge } from '../domain/fusedBusbar';
import type { Node } from '../domain/graph';
import { findingDedupeKey, type PlannerErrorSeverity } from '../planner/plannerError';
import { mm2 } from '../units';

import {
  bundledCircuitsFor,
  cableConditionsFor,
  verificationOptions,
  type PassContext,
  type VerificationOptions,
} from './context';
import { isCoverageEvent } from './events';
import { buildConductionGraph, labelOfNode, nominalVoltageOfCable, type PlanEdge } from './graph';
import { effectiveAmpacityA, voltageDropPercent, voltageDropVolts } from './physics';
import { verifyPlan } from './pipeline';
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
  'VDR-001-voltage-drop-edge',
  'VDR-002-voltage-drop-path',
] as const;

export type AutoFixableRuleId = (typeof AUTO_FIXABLE_RULE_IDS)[number];

const EPSILON = 1e-9;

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

function extractManualItems(report: VerificationReport): AutoFixManualItem[] {
  return dedupeActiveEvents(report).map((event) => ({
    ruleId: event.ruleId,
    entityKind: event.entity.kind,
    entityId: event.entity.id,
    severity: event.severity,
    kind: event.kind,
    message: event.message,
    remedy: event.autoFixRemedy,
  }));
}

/** Nächster größerer Normquerschnitt in `VDE_SIZES` (max. 70 mm²), sonst `null`. */
function nextVdeCrossSection(currentMm2: number): number | null {
  for (const size of VDE_SIZES) {
    if (size > currentMm2 + EPSILON) return size;
  }
  return null;
}

/** Berechnet `I_z` für eine Leitung bei gegebenem Querschnitt unter denselben Lauf-/Kabelbedingungen. */
function effectiveIzForEdge(context: PassContext, edgeId: string, crossSectionMm2: number): number | null {
  const own = cableConditionsFor(context, edgeId);
  if (own.kind === 'invalid') return null;
  if (own.kind === 'resolved') {
    try {
      return cableIzFor(crossSectionMm2, own.conditions).correctedIz;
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

/** Kleinster Normquerschnitt (≤ 70 mm²) ≥ `minMm2`, dessen `I_z ≥ requiredA` erfüllt. */
function smallestVdeCrossSectionForCurrent(
  context: PassContext,
  edgeId: string,
  minMm2: number,
  requiredA: number
): { size: number; izA: number } | null {
  for (const size of VDE_SIZES) {
    if (size < minMm2 - EPSILON) continue;
    const izA = effectiveIzForEdge(context, edgeId, size);
    if (izA !== null && izA + EPSILON >= requiredA) {
      return { size, izA };
    }
  }
  return null;
}

/** Kleinster Normquerschnitt (≤ 70 mm²) ≥ `requiredMm2` und strikt größer als `currentMm2`. */
function smallestVdeCrossSectionAtLeast(currentMm2: number, requiredMm2: number): number | null {
  for (const size of VDE_SIZES) {
    if (size > currentMm2 + EPSILON && size + EPSILON >= requiredMm2) {
      return size;
    }
  }
  return null;
}

/** Kleinste Norm-Sicherung ≥ `ibA`, die ≤ `izA` bleibt, oder `null` falls nicht koordinierbar. */
function coordinatedFuseSize(ibA: number, crossSectionMm2: number, izA: number): number | null {
  const candidate = selectFuseSize(ibA, crossSectionMm2);
  if (candidate >= ibA - EPSILON && candidate <= izA + EPSILON) {
    return candidate;
  }
  for (const rating of STANDARD_FUSE_SIZES) {
    if (rating >= ibA - EPSILON && rating <= izA + EPSILON) {
      return rating;
    }
  }
  return null;
}

function dropPercentOfCable(context: PassContext, cable: CableModel): number | null {
  if (
    cable.lengthM === null ||
    cable.crossSectionMm2 === null ||
    cable.currentA === null ||
    !Number.isFinite(cable.lengthM) ||
    cable.lengthM < 0 ||
    !Number.isFinite(cable.crossSectionMm2) ||
    cable.crossSectionMm2 <= 0 ||
    !Number.isFinite(cable.currentA) ||
    cable.currentA < 0
  ) {
    return null;
  }
  const nominalV = nominalVoltageOfCable(cable, context.graph.systemVoltageV);
  if (!Number.isFinite(nominalV) || nominalV <= 0) return null;
  const dropV = voltageDropVolts({
    lengthM: cable.lengthM,
    crossSectionMm2: cable.crossSectionMm2,
    currentA: cable.currentA,
    temperatureC: context.options.voltageDropTemperatureC,
    currentPathFactor: 2,
  });
  return voltageDropPercent(dropV, nominalV);
}

interface PathStep {
  edgeId: string;
  dropPercent: number;
}

/**
 * Rekonstruiert den günstigsten DC-/Solar-Pluspfad zum Verbraucher (identisch zu
 * `powerPath.ts`), um die Kante mit dem größten Einzel-Spannungsfall deterministisch
 * zu identifizieren.
 */
function findLowestDropPathToLoad(
  context: PassContext,
  portGraph: PortGraph,
  loadNodeId: string
): readonly PathStep[] | null {
  const load = context.graph.components.get(loadNodeId);
  if (!load) return null;
  const targetPorts = [...load.ports]
    .filter((port) => port.domain === 'DC_ELV' && port.polarity === 'positive')
    .sort((a, b) => a.key.localeCompare(b.key));
  if (targetPorts.length === 0) return null;

  const sources = new Set<string>();
  for (const component of context.graph.components.values()) {
    if (component.behavior.kind === 'SOURCE' || component.behavior.kind === 'CONVERTER') {
      for (const port of component.ports) {
        if (port.polarity === 'positive') sources.add(port.key);
      }
    }
  }

  let bestSteps: PathStep[] | null = null;
  let bestTotal = Number.POSITIVE_INFINITY;

  for (const targetPort of targetPorts) {
    const best = new Map<string, number>();
    const previous = new Map<string, { from: string; edgeId: string | null; percent: number }>();
    const done = new Set<string>();
    const frontier: Array<{ key: string; cost: number }> = [];

    for (const key of [...sources].sort((a, b) => a.localeCompare(b))) {
      best.set(key, 0);
      frontier.push({ key, cost: 0 });
    }

    while (frontier.length > 0) {
      frontier.sort((a, b) => (a.cost === b.cost ? a.key.localeCompare(b.key) : a.cost - b.cost));
      const current = frontier.shift();
      if (!current || done.has(current.key)) continue;
      done.add(current.key);
      if (current.key === targetPort.key) break;

      for (const adj of portGraph.adjacency.get(current.key) ?? []) {
        let nextKey: string;
        let added = 0;
        let usedEdgeId: string | null = null;
        if (adj.kind === 'series') {
          nextKey = adj.to;
        } else {
          if (!adj.cableId) continue;
          const cable = context.graph.cableById.get(adj.cableId);
          if (!cable) continue;
          if (cable.carrier !== 'dc' && cable.carrier !== 'solar') continue;
          if (cable.from.polarity !== 'positive' || cable.to.polarity !== 'positive') continue;
          const drop = dropPercentOfCable(context, cable);
          if (drop === null) continue;
          nextKey = adj.to;
          added = drop;
          usedEdgeId = cable.edgeId;
        }
        if (done.has(nextKey)) continue;
        const candidate = current.cost + added;
        const known = best.get(nextKey);
        if (known === undefined || candidate < known - 1e-12) {
          best.set(nextKey, candidate);
          previous.set(nextKey, { from: current.key, edgeId: usedEdgeId, percent: added });
          frontier.push({ key: nextKey, cost: candidate });
        }
      }
    }

    const total = best.get(targetPort.key);
    if (total === undefined) continue;
    if (total < bestTotal - 1e-12) {
      const steps: PathStep[] = [];
      let cursor = targetPort.key;
      while (previous.has(cursor)) {
        const step = previous.get(cursor);
        if (!step) break;
        if (step.edgeId !== null) {
          steps.unshift({ edgeId: step.edgeId, dropPercent: step.percent });
        }
        cursor = step.from;
      }
      bestTotal = total;
      bestSteps = steps;
    }
  }

  return bestSteps;
}

function getTracker(map: Map<string, EdgeChangeTracker>, edgeId: string): EdgeChangeTracker {
  let entry = map.get(edgeId);
  if (!entry) {
    entry = { reasons: new Set<string>(), ruleIds: new Set<RuleId>() };
    map.set(edgeId, entry);
  }
  return entry;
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

/**
 * Berechnet einen deterministischen, mehrstufig verifizierten Korrekturplan
 * (maximal 3 Prüfläufe) ohne die Eingabekanten zu mutieren.
 */
export function computeAutoFixPlan(
  nodes: readonly Node[],
  edges: readonly PlanEdge[],
  options?: Partial<VerificationOptions>
): AutoFixPlan {
  const resolvedOptions = verificationOptions(options ?? {});
  const initialEdgeById = new Map<string, PlanEdge>();
  for (const edge of edges) {
    initialEdgeById.set(edge.id, edge);
  }
  const nodesById = new Map<string, Node>();
  for (const node of nodes) {
    nodesById.set(node.id, node);
  }

  const workingEdges = cloneEdges(edges);
  const workingEdgeById = new Map<string, PlanEdge>();
  for (const edge of workingEdges) {
    workingEdgeById.set(edge.id, edge);
  }

  const initialReport = verifyPlan({ nodes, edges: workingEdges, options: resolvedOptions });
  const initialSummary = summarizeReport(initialReport);

  const trackers = new Map<string, EdgeChangeTracker>();
  let currentReport = initialReport;
  let passesExecuted = 0;

  for (let pass = 0; pass < MAX_AUTO_FIX_PASSES; pass += 1) {
    const violations = currentReport.events.filter(isFixableViolation);
    if (violations.length === 0) break;

    const graph = buildConductionGraph(nodes, workingEdges, { context: resolvedOptions.context });
    const context: PassContext = {
      nodes,
      edges: workingEdges,
      graph,
      options: resolvedOptions,
    };
    const portGraph = buildPortGraph(graph);

    let passMutated = false;

    // 1. Querschnitts-Anhebungen zuerst (AMP-001 I_b > I_z, VDR-001, VDR-002),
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
        edge.data.crossSection = target.size;
        const tracker = getTracker(trackers, edge.id);
        tracker.ruleIds.add(event.ruleId);
        tracker.reasons.add(
          `Behebt Überlastung: Betriebsstrom ${formatDe(ib)} A bleibt sicher unter der neuen Belastbarkeit von ${formatDe(target.izA)} A.`
        );
        passMutated = true;
      }
    }

    // 1b. VDR-001 (Einzelleitung-Spannungsfall)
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
      const edge = workingEdgeById.get(event.entity.id);
      const currentMm2 = edge?.data?.crossSection;
      if (!edge || !edge.data || typeof currentMm2 !== 'number' || !Number.isFinite(currentMm2)) continue;

      const requiredMm2 = currentMm2 * (measuredPct / budgetPct);
      const targetSize = smallestVdeCrossSectionAtLeast(currentMm2, requiredMm2);
      if (targetSize !== null) {
        edge.data.crossSection = targetSize;
        const tracker = getTracker(trackers, edge.id);
        tracker.ruleIds.add(event.ruleId);
        tracker.reasons.add(
          `Behebt Spannungsfall: ${formatDe(measuredPct)} % überschreitet das Limit von ${formatDe(budgetPct, 0)} %.`
        );
        passMutated = true;
      }
    }

    // 1c. VDR-002 (kumulierter Pfad-Spannungsfall — größte Einzelbeitrag-Kante hochstufen)
    const vdr002Events = violations
      .filter((event) => event.ruleId === 'VDR-002-voltage-drop-path' && event.entity.kind === 'node')
      .sort((a, b) => a.entity.id.localeCompare(b.entity.id));

    const steppedInThisPassForVdr002 = new Set<string>();
    for (const event of vdr002Events) {
      const steps = findLowestDropPathToLoad(context, portGraph, event.entity.id);
      if (!steps || steps.length === 0) continue;

      const ranked = [...steps].sort((a, b) => {
        const diff = b.dropPercent - a.dropPercent;
        if (Math.abs(diff) > EPSILON) return diff;
        return a.edgeId.localeCompare(b.edgeId);
      });

      for (const candidateStep of ranked) {
        if (steppedInThisPassForVdr002.has(candidateStep.edgeId)) break;
        const edge = workingEdgeById.get(candidateStep.edgeId);
        const currentMm2 = edge?.data?.crossSection;
        if (!edge || !edge.data || typeof currentMm2 !== 'number' || !Number.isFinite(currentMm2)) continue;
        const nextSize = nextVdeCrossSection(currentMm2);
        if (nextSize === null) continue;

        edge.data.crossSection = nextSize;
        steppedInThisPassForVdr002.add(edge.id);
        const tracker = getTracker(trackers, edge.id);
        tracker.ruleIds.add(event.ruleId);
        const loadName = labelOfNode(graph, event.entity.id);
        tracker.reasons.add(`Behebt Pfad-Spannungsfall zu ${loadName}`);
        passMutated = true;
        break;
      }
    }

    // 2. Sicherungskoordination (AMP-001 I_b > I_n und I_n > I_z) auf Basis des
    //    aktuellen Querschnitts der Kante (nur bestehende Kantensicherungen).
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
        const nextFuse = coordinatedFuseSize(ib, currentMm2, currentIz);
        if (nextFuse !== null) {
          if (edge.data.fuseSize !== nextFuse) {
            edge.data.fuseSize = nextFuse;
            edge.data.i2A = undefined;
            const tracker = getTracker(trackers, edge.id);
            tracker.ruleIds.add(event.ruleId);
            tracker.reasons.add(
              `Koordiniert Sicherungsschutz: ${nextFuse}-A-Sicherung deckt den Betriebsstrom von ${formatDe(ib)} A ab.`
            );
            passMutated = true;
          }
        } else {
          // Falls kein passender Sicherungswert ≤ I_z existiert: Querschnitt + Sicherung gemeinsam anheben.
          const minStandardFuse = STANDARD_FUSE_SIZES.find((rating) => rating >= ib - EPSILON);
          if (minStandardFuse !== undefined) {
            const targetCross = smallestVdeCrossSectionForCurrent(
              context,
              edge.id,
              currentMm2,
              minStandardFuse
            );
            if (targetCross && targetCross.size > currentMm2 + EPSILON) {
              edge.data.crossSection = targetCross.size;
              edge.data.fuseSize = minStandardFuse;
              edge.data.i2A = undefined;
              const tracker = getTracker(trackers, edge.id);
              tracker.ruleIds.add(event.ruleId);
              tracker.reasons.add(
                `Koordiniert Querschnitt und Sicherung: ${minStandardFuse}-A-Sicherung deckt ${formatDe(ib)} A Betriebsstrom ab und bleibt unter der neuen Belastbarkeit von ${formatDe(targetCross.izA)} A.`
              );
              passMutated = true;
            }
          }
        }
      } else if (isInOverIz) {
        // Wurde der Querschnitt bereits in diesem Durchlauf ausreichend angehoben?
        if (inA <= currentIz + EPSILON) continue;

        if (hasOwnFuse && ib <= currentIz + EPSILON) {
          const reducedFuse = coordinatedFuseSize(ib, currentMm2, currentIz);
          if (reducedFuse !== null && reducedFuse !== edge.data.fuseSize) {
            edge.data.fuseSize = reducedFuse;
            edge.data.i2A = undefined;
            const tracker = getTracker(trackers, edge.id);
            tracker.ruleIds.add(event.ruleId);
            tracker.reasons.add(
              `Koordiniert Sicherungsschutz: ${reducedFuse}-A-Sicherung bleibt unter der zulässigen Belastbarkeit von ${formatDe(currentIz)} A.`
            );
            passMutated = true;
            continue;
          }
        }

        // Alternativ (z. B. vorgelagerter Sicherungskasten oder I_b > I_z): Querschnitt anheben.
        const targetCross = smallestVdeCrossSectionForCurrent(
          context,
          edge.id,
          currentMm2,
          Math.max(ib, inA)
        );
        if (targetCross && targetCross.size > currentMm2 + EPSILON) {
          edge.data.crossSection = targetCross.size;
          const tracker = getTracker(trackers, edge.id);
          tracker.ruleIds.add(event.ruleId);
          tracker.reasons.add(
            `Sichert Leitungsschutz: ${formatDe(inA, 0)}-A-Sicherung bleibt unter der zulässigen Belastbarkeit von ${formatDe(targetCross.izA)} A.`
          );
          passMutated = true;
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

      edge.data.fuseOffset = 0;
      const tracker = getTracker(trackers, edge.id);
      tracker.ruleIds.add(event.ruleId);
      tracker.reasons.add('Erfüllt 0,2-m-Schutzregel');
      passMutated = true;
    }

    if (!passMutated) break;

    passesExecuted += 1;
    currentReport = verifyPlan({ nodes, edges: workingEdges, options: resolvedOptions });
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
  const converged = remainingFixableViolations.length === 0;

  return {
    passesExecuted,
    converged,
    initialSummary,
    simulatedSummary: summarizeReport(currentReport),
    simulatedReport: currentReport,
    edgeDiffs,
    remainingManualItems: extractManualItems(currentReport),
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
  options?: Partial<VerificationOptions>
): AutoFixSelectionSimulation {
  const resolvedOptions = verificationOptions(options ?? {});
  const patchByEdgeId = new Map<string, AutoFixEdgePatch>();
  for (const diff of diffs) {
    if (selectedEdgeIds.has(diff.edgeId)) {
      patchByEdgeId.set(diff.edgeId, diff.patch);
    }
  }

  const simulatedEdges = edges.map((edge) => {
    const patch = patchByEdgeId.get(edge.id);
    if (!patch) return edge;
    const nextData: CableEdgeData = { ...(edge.data ?? {}) };
    if (patch.crossSection !== undefined) {
      nextData.crossSection = patch.crossSection;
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

  const simulatedReport = verifyPlan({ nodes, edges: simulatedEdges, options: resolvedOptions });
  return {
    simulatedSummary: summarizeReport(simulatedReport),
    simulatedReport,
    remainingManualItems: extractManualItems(simulatedReport),
  };
}
