import type { ValidationWarning } from '../hooks/useLiveValidation';
import {
  createPlannerError,
  findingDedupeKey,
  plannerErrorCodeFromRuleId,
  plannerErrorCategoryFromValidation,
} from '../../../lib/planner/plannerError';
import { isRouteLocked } from '../../../lib/electricalGraph/intent';
import { evaluateAcConverterContinuousOverload } from '../../../lib/inverterSizing';
import { verifyWaterPlan, type WaterFinding, type WaterPipeGraphEdge } from '../../../lib/water';
import type { Node as DomainNode } from '../../../lib/domain/graph';

function waterFindingToWarning(finding: WaterFinding): ValidationWarning {
  return {
    id: finding.id,
    category: finding.category,
    type: finding.severity,
    severity: finding.severity,
    status: finding.unverified ? 'incomplete' : 'violated',
    title: finding.title,
    message: finding.message,
    ...(finding.focusId ? { focusId: finding.focusId, focusType: finding.focusType } : {}),
    ruleId: finding.ruleId,
    ...(finding.measuredValue !== undefined ? { measuredValue: finding.measuredValue } : {}),
    ...(finding.expectedValue !== undefined ? { expectedValue: finding.expectedValue } : {}),
    ...(finding.unit !== undefined ? { unit: finding.unit } : {}),
    ...(finding.remedy !== undefined ? { remedy: finding.remedy } : {}),
    ...(finding.unverified ? { unverified: true } : {}),
    source: 'Wasserplan-Hydraulikprüfung (lib/water)',
  };
}

/** Übersetzt einen Prüfbefund in den Store-Typ (eine Quelle für Zählung und Liste). */
export function warningToPlannerError(w: ValidationWarning) {
  return createPlannerError({
    code: plannerErrorCodeFromRuleId(w.ruleId),
    severity: w.type === 'critical' ? 'critical' : w.type === 'warning' ? 'warning' : 'info',
    category: plannerErrorCategoryFromValidation(w.category, w.ruleId),
    nodeIds: w.focusType === 'node' && w.focusId ? [w.focusId] : [],
    edgeIds: w.focusType === 'edge' && w.focusId ? [w.focusId] : [],
    message: w.title ?? w.message,
    explanation: w.message,
    suggestedFix: w.remedy,
    details: {
      ruleId: w.ruleId ?? null,
      measuredValue: w.measuredValue ?? null,
      expectedValue: w.expectedValue ?? null,
      unit: w.unit ?? null,
      source: w.source ?? null,
    },
  });
}

/** Schlüssel wie `dedupePlannerErrors`: gleiche Meldung zählt einmal. */
export function warningDedupeKey(w: ValidationWarning): string {
  return findingDedupeKey(warningToPlannerError(w));
}

const EMPTY_NODES: Array<{
  id: string;
  type?: string;
  data?: Record<string, unknown>;
}> = [];
const EMPTY_EDGES: Array<{
  id: string;
  data?: Record<string, unknown>;
}> = [];
const EMPTY_LOCKED_ERRORS: Array<{
  code: string;
  nodeIds: readonly string[];
  edgeIds: readonly string[];
  message: string;
  suggestedFix?: string;
}> = [];

/**
 * Domänenspezifische Prüfhinweise — EINE Ableitung für Desktop (`PlannerDashboard`)
 * und Handy (`PlannerPhoneShell`, Spec §6.3).
 *
 * Enthält im Elektrikplan die Live-Validierung, blockierte Änderungen an
 * fixierten Leitungen und die Wechselrichter-Dauerlastprüfung; im Wasserplan
 * nur die Wasser-Hinweise (keine Elektrik-Befunde, QA B-12). Gleiche Meldungen
 * werden wie im Store dedupliziert (QA B-04).
 */
export function buildDomainWarnings({
  viewMode = 'electric',
  nodes = EMPTY_NODES,
  edges = EMPTY_EDGES,
  waterNodes = EMPTY_NODES,
  waterEdges = EMPTY_EDGES,
  liveWarnings,
  lockedMutationErrors = EMPTY_LOCKED_ERRORS,
  waterWarning = null,
}: {
  viewMode?: string;
  nodes?: ReadonlyArray<{ id: string; type?: string; data?: Record<string, unknown> }>;
  edges?: ReadonlyArray<{ id: string; data?: Record<string, unknown> }>;
  waterNodes?: ReadonlyArray<{ id: string; type?: string; data?: Record<string, unknown> }>;
  waterEdges?: ReadonlyArray<{
    id: string;
    source?: string;
    target?: string;
    data?: Record<string, unknown>;
  }>;
  liveWarnings: readonly ValidationWarning[];
  lockedMutationErrors?: ReadonlyArray<{
    code: string;
    nodeIds: readonly string[];
    edgeIds: readonly string[];
    message: string;
    suggestedFix?: string;
  }>;
  waterWarning?: string | null;
}): ValidationWarning[] {
  const waterReport =
    waterNodes.length > 0 || waterEdges.length > 0
      ? verifyWaterPlan({
          waterNodes: waterNodes as readonly DomainNode[],
          waterEdges: waterEdges.filter(
            (e): e is WaterPipeGraphEdge => typeof e.source === 'string' && typeof e.target === 'string'
          ),
          electricNodes: nodes as readonly DomainNode[],
        })
      : null;

  if (viewMode === 'water') {
    const hydraulicWarnings = (waterReport?.findings ?? []).map(waterFindingToWarning);
    if (waterWarning) {
      hydraulicWarnings.unshift({
        id: 'water-flow-hint',
        category: 'topology',
        type: 'info',
        title: 'Wasserfluss verbessern',
        ruleId: 'WATER-FLOW-DIRECT',
        message: `${waterWarning} Ergänze zwischen Pumpe und Entnahmestelle ein Druckausgleichsgefäß.`,
      } satisfies ValidationWarning);
    }
    return hydraulicWarnings;
  }

  const lockedMutationWarnings: ValidationWarning[] = lockedMutationErrors.flatMap((error) => {
    if (error.code !== 'ROUTING_LOCKED_MUTATION' && error.code !== 'ROUTING_LOCKED_MISSING_PATH') return [];
    return error.edgeIds.flatMap((edgeId) => {
      const edge = edges.find((candidate) => candidate.id === edgeId);
      if (!edge) return [];
      if (
        error.code === 'ROUTING_LOCKED_MUTATION' &&
        !isRouteLocked(edge as Parameters<typeof isRouteLocked>[0])
      )
        return [];
      return [
        {
          id: `locked-mutation-${error.code}-${edgeId}-${error.nodeIds.join('-')}`,
          category: 'routing',
          type: 'warning',
          title:
            error.code === 'ROUTING_LOCKED_MISSING_PATH'
              ? 'Leitung konnte nicht fixiert werden'
              : 'Änderung an fixierter Leitung blockiert',
          focusId: edgeId,
          focusType: 'edge',
          ruleId:
            error.code === 'ROUTING_LOCKED_MISSING_PATH' ? 'ROUTE-LOCK-MISSING-PATH' : 'ROUTE-LOCK-MUTATION',
          source: 'Plan-Store: blockierte Mutation an einer explizit fixierten Leitung',
          remedy: error.suggestedFix,
          message: error.message,
        } satisfies ValidationWarning,
      ];
    });
  });

  const supplemental: ValidationWarning[] = [];
  // Landstrom/RCD wird nicht dupliziert: die kanonische Regel `missing-rcd-*`
  // liefert useLiveValidation (Rule A2) — inklusive Node-Fokus.
  nodes
    .filter((node) => node.type === 'inverter' || node.type === 'powerstation')
    .forEach((node) => {
      const overload = evaluateAcConverterContinuousOverload(node, nodes);
      if (overload.isOverloaded && overload.continuousPower !== null) {
        const isPowerstation = node.type === 'powerstation';
        supplemental.push({
          id: isPowerstation ? `powerstation-overload-${node.id}` : `inverter-overload-${node.id}`,
          category: 'safety',
          type: 'critical',
          title: isPowerstation ? 'Powerstation überlastet' : 'Wechselrichter überlastet',
          focusId: node.id,
          focusType: 'node',
          // AUD-005: Diese Prüfung betrifft die Dauerleistung des Geräts.
          // Kabel und Schutzorgane werden unabhängig davon für die volle
          // angeschlossene Insel-Last ausgelegt — der Hinweis sagt das, damit
          // Karte, Warn-Zentrale und Kabelauslegung nicht zweierlei erzählen.
          message: isPowerstation
            ? `Die gleichzeitig ausgewählten Geräte benötigen ${overload.selectedWatts} W, die Powerstation liefert dauerhaft nur ${overload.continuousPower} W. Reduziere die gleichzeitige Nutzung oder plane eine stärkere Powerstation. Hinweis: Kabel und Sicherung werden für alle angeschlossenen 230-V-Verbraucher dieser Insel ausgelegt, nicht nur für die Auswahl.`
            : `Die gleichzeitig ausgewählten Geräte benötigen ${overload.selectedWatts} W, der Wechselrichter liefert dauerhaft nur ${overload.continuousPower} W. Reduziere die gleichzeitige Nutzung oder plane ein stärkeres Gerät. Hinweis: Kabel und Sicherung werden für alle angeschlossenen 230-V-Verbraucher dieser Insel ausgelegt, nicht nur für die Auswahl.`,
        });
      }
    });

  const duplicateWaterWarnings = (waterReport?.findings ?? [])
    .filter((f) => f.ruleId === 'WATER-ENERGY-DUPLICATE')
    .map(waterFindingToWarning);

  const seen = new Set<string>();
  return [...liveWarnings, ...lockedMutationWarnings, ...supplemental, ...duplicateWaterWarnings].filter(
    (w) => {
      const key = warningDedupeKey(w);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }
  );
}
