'use client';

import { useCallback, useMemo, useState } from 'react';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { selectPlannerCapabilities } from '../../../store/plannerCapabilities';
import {
  AUTO_FIXABLE_RULE_IDS,
  computeAutoFixPlan,
  type AutoFixEdgePatch,
  type AutoFixPlan,
} from '../../../lib/verify/autoFixPlan';
import type { Node } from '../../../lib/domain/graph';
import type { PlanEdge, RouteLengthPxByEdgeId } from '../../../lib/verify/graph';
import { useSettledCableRouteLengths } from '../../edges/utils/cableRouteStore';
import type { ValidationWarning } from './useLiveValidation';
import { PLANNER_VERIFICATION_OPTIONS } from '../utils/verificationWarnings';
import { isUnverifiedFinding } from '../utils/unverifiedFinding';

export interface UseAutoFixReviewOptions {
  warnings: readonly ValidationWarning[];
  /**
   * True solange die aufnehmende Prüf-Ansicht (`WarningCenter`-Popover oder
   * `PhoneCheckView`) sichtbar ist. Bei `false` (und geschlossenem Dialog) laufen
   * keine zusätzlichen `computeAutoFixPlan`/`verifyPlan`-Durchläufe.
   */
  active: boolean;
}

export interface AutoFixReviewContext {
  plan: AutoFixPlan;
  nodes: readonly Node[];
  edges: readonly PlanEdge[];
  routeLengthPxByEdgeId?: RouteLengthPxByEdgeId;
}

export interface UseAutoFixReviewResult {
  autoFixOpen: boolean;
  openAutoFixReview: () => void;
  closeAutoFixReview: () => void;
  canOpenAutoFixReview: boolean;
  canRunAutoFix: boolean;
  canMutatePlan: boolean;
  autoFixContext: AutoFixReviewContext | null;
  handleApplyAutoFix: (patches: readonly AutoFixEdgePatch[]) => void;
}

export function useAutoFixReview({ warnings, active }: UseAutoFixReviewOptions): UseAutoFixReviewResult {
  const [autoFixOpen, setAutoFixOpen] = useState(false);
  const capabilities = usePlannerStore(selectPlannerCapabilities);
  const canRunAutoFix = capabilities.canRunAutoFix;
  const electricalRevision = usePlannerStore((state) => state.electricalRevision);
  const routeLengthPxByEdgeId = useSettledCableRouteLengths();

  // AUDIT T1 (react-hooks/set-state-in-effect): Wenn die aktive Ansicht
  // `canRunAutoFix` verliert (z. B. Wechsel in Einlinien-, Stromkreise-,
  // Wasser- oder Schreibschutz-Ansicht), Dialog zur Render-Zeit schließen.
  if (autoFixOpen && !canRunAutoFix) {
    setAutoFixOpen(false);
  }
  const effectiveAutoFixOpen = autoFixOpen && canRunAutoFix;

  const hasCandidateFixableViolation = useMemo(
    () =>
      warnings.some(
        (warning) =>
          warning.status !== 'incomplete' &&
          !isUnverifiedFinding(warning) &&
          typeof warning.ruleId === 'string' &&
          (AUTO_FIXABLE_RULE_IDS as readonly string[]).includes(warning.ruleId)
      ),
    [warnings]
  );

  // Lazy + pro `electricalRevision` memoisiert: Solange Prüf-Ansicht und
  // Korrektur-Vorschau geschlossen sind, laufen keine zusätzlichen
  // `verifyPlan`-Durchläufe (hält die Single-Run-Invariante auf dem Canvas).
  const autoFixContext = useMemo<AutoFixReviewContext | null>(() => {
    if ((!active && !effectiveAutoFixOpen) || !canRunAutoFix || !hasCandidateFixableViolation) {
      return null;
    }
    const state = usePlannerStore.getState();
    const nodes = state.nodes ?? [];
    const edges = state.edges ?? [];
    if (nodes.length === 0 || edges.length === 0) return null;
    const plan = computeAutoFixPlan(nodes, edges, {
      ...PLANNER_VERIFICATION_OPTIONS,
      ...(routeLengthPxByEdgeId.size > 0 ? { routeLengthPxByEdgeId } : {}),
    });
    return {
      plan,
      nodes,
      edges,
      ...(routeLengthPxByEdgeId.size > 0 ? { routeLengthPxByEdgeId } : {}),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `electricalRevision` erfasst alle elektrischen Graph-Änderungen; `routeLengthPxByEdgeId` aktualisiert erst nach Abschluss des Ziehens.
  }, [
    active,
    effectiveAutoFixOpen,
    canRunAutoFix,
    hasCandidateFixableViolation,
    electricalRevision,
    routeLengthPxByEdgeId,
  ]);

  const canOpenAutoFixReview =
    canRunAutoFix && autoFixContext !== null && autoFixContext.plan.edgeDiffs.length > 0;

  const openAutoFixReview = useCallback(() => {
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canRunAutoFix) return;
    setAutoFixOpen(true);
  }, []);
  const closeAutoFixReview = useCallback(() => setAutoFixOpen(false), []);

  const handleApplyAutoFix = useCallback((patches: readonly AutoFixEdgePatch[]) => {
    const state = usePlannerStore.getState();
    if (!selectPlannerCapabilities(state).canRunAutoFix) return;
    const applied = state.applyAutoFixPlan?.(patches) ?? 0;
    if (applied > 0) {
      state.setPlannerMessage?.({
        type: 'success',
        message:
          applied === 1
            ? '1 Leitungsänderung aus der Korrektur-Vorschau übernommen.'
            : `${applied} Leitungsänderungen aus der Korrektur-Vorschau übernommen.`,
      });
    }
  }, []);

  return {
    autoFixOpen: effectiveAutoFixOpen,
    openAutoFixReview,
    closeAutoFixReview,
    canOpenAutoFixReview,
    canRunAutoFix,
    canMutatePlan: capabilities.canMutatePlan,
    autoFixContext,
    handleApplyAutoFix,
  };
}
