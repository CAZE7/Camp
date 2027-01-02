'use client';

import { useId, useMemo, useState, type RefObject } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, ClipboardList } from 'lucide-react';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { Button } from '@/components/ui/button';
import type { Node } from '../../../lib/domain/graph';
import type { PlanEdge, RouteLengthPxByEdgeId } from '../../../lib/verify/graph';
import { useSettledCableRouteLengths } from '../../edges/utils/cableRouteStore';
import {
  simulateAutoFixSelection,
  type AutoFixEdgeDiff,
  type AutoFixEdgePatch,
  type AutoFixPlan,
  type AutoFixReportSummary,
} from '../../../lib/verify/autoFixPlan';
import { PLANNER_VERIFICATION_OPTIONS } from '../utils/verificationWarnings';
import { toPlainGerman } from '../utils/plainGerman';

export interface AutoFixReviewDialogProps {
  open: boolean;
  onClose: () => void;
  plan: AutoFixPlan | null;
  nodes: readonly Node[];
  edges: readonly PlanEdge[];
  routeLengthPxByEdgeId?: RouteLengthPxByEdgeId;
  canMutatePlan: boolean;
  onApply: (patches: readonly AutoFixEdgePatch[]) => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

function formatNumberDe(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
}

function formatEdgeDiffLine(diff: AutoFixEdgeDiff): string {
  const parts: string[] = [];
  if (diff.proposed.crossSection !== undefined) {
    const before =
      diff.initial.crossSection !== undefined ? `${formatNumberDe(diff.initial.crossSection)} mm²` : '—';
    const after = `${formatNumberDe(diff.proposed.crossSection)} mm²`;
    parts.push(`Querschnitt: ${before} → ${after}`);
  }
  if (diff.proposed.fuseSize !== undefined) {
    const before = diff.initial.fuseSize !== undefined ? `${formatNumberDe(diff.initial.fuseSize)} A` : '—';
    const after = `${formatNumberDe(diff.proposed.fuseSize)} A`;
    parts.push(`Sicherung: ${before} → ${after}`);
  }
  if (diff.proposed.fuseOffset !== undefined) {
    const before =
      diff.initial.fuseOffset !== undefined ? `${formatNumberDe(diff.initial.fuseOffset)} m` : '—';
    const after =
      diff.proposed.fuseOffset === 0 ? '0,0 m (am Pol)' : `${formatNumberDe(diff.proposed.fuseOffset)} m`;
    parts.push(`Sicherungsort: ${before} → ${after}`);
  }
  return parts.join(' · ');
}

function statusHeadline(summary: AutoFixReportSummary): string {
  if (summary.criticalCount > 0) return 'Anlage nicht sicher';
  if (summary.violationCount > 0) return 'Prüfverstöße offen';
  return 'Keine kritischen Fehler';
}

function statusDetail(summary: AutoFixReportSummary): string {
  if (summary.criticalCount > 0) {
    return summary.criticalCount === 1 ? '1 kritischer Fehler' : `${summary.criticalCount} kritische Fehler`;
  }
  if (summary.violationCount > 0) {
    return summary.violationCount === 1 ? '1 Verstoß' : `${summary.violationCount} Verstöße`;
  }
  return '0 Verstöße';
}

/**
 * Zweispaltiger Review-Dialog für gekoppelte Auto-Fix-Vorschläge:
 * Links wählbare Leitungs- und Sicherungs-Diffs, rechts das live neu
 * simulierte Sicherheitsurteil sowie verbleibende manuelle Punkte.
 */
export function AutoFixReviewDialog({
  open,
  onClose,
  plan,
  nodes,
  edges,
  routeLengthPxByEdgeId,
  canMutatePlan,
  onApply,
  returnFocusRef,
}: AutoFixReviewDialogProps) {
  const idPrefix = useId();
  const settledRouteLengths = useSettledCableRouteLengths();
  const effectiveRouteLengths = routeLengthPxByEdgeId ?? settledRouteLengths;
  const planSignature = plan
    ? `${plan.initialSummary.certificateHash}:${plan.edgeDiffs.map((diff) => diff.edgeId).join(',')}`
    : '';
  const [syncedSignature, setSyncedSignature] = useState(planSignature);
  const [deselectedEdgeIds, setDeselectedEdgeIds] = useState<ReadonlySet<string>>(() => new Set());

  if (syncedSignature !== planSignature) {
    setSyncedSignature(planSignature);
    setDeselectedEdgeIds(new Set());
  }

  const selectedEdgeIds = useMemo(() => {
    const set = new Set<string>();
    if (!plan) return set;
    for (const diff of plan.edgeDiffs) {
      if (!deselectedEdgeIds.has(diff.edgeId)) {
        set.add(diff.edgeId);
      }
    }
    return set;
  }, [plan, deselectedEdgeIds]);

  const activeSimulation = useMemo(() => {
    if (!plan) return null;
    if (deselectedEdgeIds.size === 0) {
      return {
        simulatedSummary: plan.simulatedSummary,
        remainingManualItems: plan.remainingManualItems,
      };
    }
    const hasRouteLengths =
      effectiveRouteLengths instanceof Map
        ? effectiveRouteLengths.size > 0
        : Object.keys(effectiveRouteLengths).length > 0;
    return simulateAutoFixSelection(nodes, edges, plan.edgeDiffs, selectedEdgeIds, {
      ...PLANNER_VERIFICATION_OPTIONS,
      ...(hasRouteLengths ? { routeLengthPxByEdgeId: effectiveRouteLengths } : {}),
    });
  }, [plan, deselectedEdgeIds.size, nodes, edges, selectedEdgeIds, effectiveRouteLengths]);

  if (!open || !plan || !activeSimulation) {
    return null;
  }

  const totalDiffCount = plan.edgeDiffs.length;
  const selectedCount = selectedEdgeIds.size;
  const subtitle = `${totalDiffCount} gekoppelte Leitungs- und Sicherungsänderung${
    totalDiffCount === 1 ? '' : 'en'
  } geprüft (${plan.passesExecuted} ${plan.passesExecuted === 1 ? 'Prüflauf' : 'Prüfläufe'})`;

  const toggleEdge = (edgeId: string) => {
    setDeselectedEdgeIds((prev) => {
      const next = new Set(prev);
      if (next.has(edgeId)) {
        next.delete(edgeId);
      } else {
        next.add(edgeId);
      }
      return next;
    });
  };

  const handleConfirm = () => {
    if (!canMutatePlan || selectedCount === 0) return;
    const patches = plan.edgeDiffs
      .filter((diff) => selectedEdgeIds.has(diff.edgeId))
      .map((diff) => diff.patch);
    onApply(patches);
    onClose();
  };

  const initialHasCritical = plan.initialSummary.criticalCount > 0;
  const simulatedClean =
    activeSimulation.simulatedSummary.criticalCount === 0 &&
    activeSimulation.simulatedSummary.violationCount === 0;
  const simulatedHasCritical = activeSimulation.simulatedSummary.criticalCount > 0;

  return (
    <AccessibleDialog
      open={open}
      onClose={onClose}
      title="Korrektur-Vorschau"
      description={subtitle}
      data-testid="auto-fix-review-dialog"
      {...(returnFocusRef ? { returnFocusRef } : {})}
      className="flex max-h-[min(42rem,90dvh)] w-full max-w-[960px] flex-col overflow-hidden"
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
        {/* Linke Spalte (60 %): Vorgeschlagene Änderungen */}
        <section
          aria-label="Vorgeschlagene Änderungen"
          className="flex shrink-0 flex-col border-b border-border md:min-h-0 md:w-[60%] md:shrink md:border-r md:border-b-0"
        >
          <div className="shrink-0 border-b border-border bg-muted/40 px-5 py-3">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
              Vorgeschlagene Änderungen
            </h3>
          </div>
          <div className="flex-1 space-y-3 p-5 md:overflow-y-auto">
            {plan.edgeDiffs.map((diff, index) => {
              const checked = selectedEdgeIds.has(diff.edgeId);
              const plainReasons = diff.reasons.map((reason) => toPlainGerman(reason));
              const labelId = `${idPrefix}-diff-${index}-label`;
              const valuesId = `${idPrefix}-diff-${index}-values`;
              const reasonId = `${idPrefix}-diff-${index}-reason`;
              return (
                <label
                  key={diff.edgeId}
                  data-testid={`auto-fix-edge-card-${diff.edgeId}`}
                  className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:border-control-border"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleEdge(diff.edgeId)}
                    className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-primary"
                    aria-labelledby={labelId}
                    aria-describedby={`${valuesId} ${reasonId}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div id={labelId} className="text-sm font-semibold break-words text-foreground">
                      {diff.label}
                    </div>
                    <div
                      id={valuesId}
                      className="mt-1.5 rounded border border-border bg-muted/50 px-2.5 py-1.5 font-mono text-xs font-medium text-foreground tabular-nums"
                    >
                      {formatEdgeDiffLine(diff)}
                    </div>
                    {plainReasons.length > 1 ? (
                      <ul
                        id={reasonId}
                        className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-muted-foreground tabular-nums"
                      >
                        {plainReasons.map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                    ) : (
                      <p
                        id={reasonId}
                        className="mt-2 text-xs leading-relaxed text-muted-foreground tabular-nums"
                      >
                        {plainReasons[0] ?? 'Aktualisiert Leitungsparameter gemäß Prüfbericht'}
                      </p>
                    )}
                  </div>
                </label>
              );
            })}
          </div>
        </section>

        {/* Rechte Spalte (40 %): Simuliertes Ergebnis & manuelle Punkte */}
        <section className="flex shrink-0 flex-col bg-muted/20 md:min-h-0 md:w-[40%] md:shrink">
          <div className="shrink-0 border-b border-border bg-muted/40 px-5 py-3">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground">
              Ergebnis nach Übernahme
            </h3>
          </div>
          <div
            tabIndex={0}
            role="region"
            aria-label="Ergebnis nach Übernahme"
            className="flex-1 space-y-4 p-5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset md:overflow-y-auto"
          >
            <div className="space-y-3">
              <div
                data-testid="auto-fix-before-summary"
                className={`flex items-start gap-2.5 rounded-lg border p-3.5 ${
                  initialHasCritical
                    ? 'border-warn-critical-border bg-warn-critical-bg'
                    : 'border-warn-warning-border bg-warn-warning-bg'
                }`}
              >
                {initialHasCritical ? (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warn-critical" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn-warning" aria-hidden="true" />
                )}
                <p className="text-xs leading-relaxed font-medium text-foreground">
                  Aktuell: {statusHeadline(plan.initialSummary)} · {statusDetail(plan.initialSummary)}
                </p>
              </div>

              <div
                data-testid="auto-fix-simulated-verdict"
                role="status"
                aria-live="polite"
                aria-atomic="true"
                className={`flex items-start gap-2.5 rounded-lg border p-3.5 ${
                  simulatedClean
                    ? 'border-border bg-card'
                    : simulatedHasCritical
                      ? 'border-warn-critical-border bg-warn-critical-bg'
                      : 'border-warn-warning-border bg-warn-warning-bg'
                }`}
              >
                {simulatedClean ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-moss" aria-hidden="true" />
                ) : simulatedHasCritical ? (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warn-critical" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn-warning" aria-hidden="true" />
                )}
                <p className="text-xs leading-relaxed font-semibold text-foreground">
                  Nach Übernahme: {statusHeadline(activeSimulation.simulatedSummary)} ·{' '}
                  {statusDetail(activeSimulation.simulatedSummary)}
                </p>
              </div>
            </div>

            <hr className="border-border" />

            <div data-testid="auto-fix-manual-items">
              <div role="status" aria-live="polite" aria-atomic="true">
                <h4 className="mb-2.5 text-xs font-semibold text-foreground">
                  Verbleibende manuelle Punkte ({activeSimulation.remainingManualItems.length})
                </h4>
              </div>
              {activeSimulation.remainingManualItems.length === 0 ? (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Keine verbleibenden manuellen Punkte.
                </p>
              ) : (
                <ul className="space-y-2">
                  {activeSimulation.remainingManualItems.map((item, index) => (
                    <li
                      key={`${item.ruleId}-${item.entityKind}-${item.entityId}-${index}`}
                      className="flex items-start gap-2.5 rounded-lg border border-border bg-card p-3"
                    >
                      <ClipboardList
                        className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {toPlainGerman(item.message)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Footer */}
      <div className="flex shrink-0 flex-col gap-3 border-t border-border bg-card px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-xs text-muted-foreground">
          Alle Änderungen lassen sich mit einem Schritt rückgängig machen
        </span>
        <div className="flex items-center justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose} className="min-h-11">
            Abbrechen
          </Button>
          <Button
            type="button"
            onClick={handleConfirm}
            disabled={selectedCount === 0 || !canMutatePlan}
            data-testid="auto-fix-apply-btn"
            className="min-h-11"
          >
            {selectedCount === 1 ? '1 Änderung übernehmen' : `${selectedCount} Änderungen übernehmen`}
          </Button>
        </div>
      </div>
    </AccessibleDialog>
  );
}
