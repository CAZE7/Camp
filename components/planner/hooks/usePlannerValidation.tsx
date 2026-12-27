'use client';

import type React from 'react';
import { createContext, useContext, useEffect, useMemo } from 'react';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { useLiveValidation, useVerificationReport, type ValidationWarning } from './useLiveValidation';
import { buildDomainWarnings, warningToPlannerError } from '../utils/domainWarnings';
import { verificationSummary, type VerificationSummary } from '../utils/verificationWarnings';
import { nextStepSummary } from '../utils/verificationActions';
import {
  useRoutingStatusView,
  type RoutingStatusTone,
  type RoutingStatusView,
} from '../ui/routingStatusView';
import type { VerificationReport } from '../../../lib/verify';

export interface PlannerFindingCounts {
  /** Planbefunde (`domainWarnings`) nach Schweregrad. */
  critical: number;
  warning: number;
  info: number;
  /** Summe der Planbefunde (`critical + warning + info`). */
  total: number;
  /** Kabeltrassen-Befunde aus dem globalen Router (0 im Wasserplan oder bei gültigem Routing). */
  routingFindings: number;
  /** Ton des Kabelrouting-Status (`ok | warn | bad | neutral | null`). */
  routingTone: RoutingStatusTone | null;
  /** Kritische Planbefunde plus fehlgeschlagenes/nicht konvergierendes Routing (`routingTone === 'bad'`). */
  criticalTotal: number;
  /** Warnungs-Planbefunde plus Layout-Regelverletzung (`routingTone === 'warn'`). */
  warningishTotal: number;
  /** Gemeinsame Gesamtzahl aus Planbefunden und Kabeltrassen-Befunden. */
  combinedTotal: number;
  /** `true`, sobald mindestens ein Kabeltrassen-Befund offen ist. */
  hasRoutingFinding: boolean;
}

/**
 * Kanonische Befund-Aggregation — EINE Quelle für Werkzeugleiste
 * (`WarningCenter`), Statuszeile (`PlannerStatusBar`), Menüleiste und
 * Stückliste (`BOMModal` / `assessRelease`).
 */
export function aggregateFindings(
  warnings: readonly ValidationWarning[],
  routingView: RoutingStatusView | null = null
): PlannerFindingCounts {
  let critical = 0;
  let warning = 0;
  let info = 0;
  for (const item of warnings) {
    if (item.type === 'critical') critical += 1;
    else if (item.type === 'warning') warning += 1;
    else info += 1;
  }
  const total = critical + warning + info;
  const routingFindings = routingView?.findingCount ?? 0;
  const routingTone = routingView?.tone ?? null;
  const criticalTotal = critical + (routingTone === 'bad' ? 1 : 0);
  const warningishTotal = warning + (routingTone === 'warn' ? 1 : 0);
  const combinedTotal = total + routingFindings;
  return {
    critical,
    warning,
    info,
    total,
    routingFindings,
    routingTone,
    criticalTotal,
    warningishTotal,
    combinedTotal,
    hasRoutingFinding: routingFindings > 0,
  };
}

function aggregatePlannerErrors(
  plannerErrors: ReadonlyArray<{ severity: string }>,
  routingView: RoutingStatusView | null = null
): PlannerFindingCounts {
  let critical = 0;
  let warning = 0;
  let info = 0;
  for (const error of plannerErrors) {
    if (error.severity === 'error' || error.severity === 'critical') critical += 1;
    else if (error.severity === 'warning') warning += 1;
    else info += 1;
  }
  const total = critical + warning + info;
  const routingFindings = routingView?.findingCount ?? 0;
  const routingTone = routingView?.tone ?? null;
  const criticalTotal = critical + (routingTone === 'bad' ? 1 : 0);
  const warningishTotal = warning + (routingTone === 'warn' ? 1 : 0);
  const combinedTotal = total + routingFindings;
  return {
    critical,
    warning,
    info,
    total,
    routingFindings,
    routingTone,
    criticalTotal,
    warningishTotal,
    combinedTotal,
    hasRoutingFinding: routingFindings > 0,
  };
}

export interface PlannerValidationState {
  verificationReport: VerificationReport | null;
  verificationSummary: VerificationSummary;
  nextStep: string;
  liveWarnings: readonly ValidationWarning[];
  domainWarnings: ValidationWarning[];
  findingCounts: PlannerFindingCounts;
}

const PlannerValidationContext = createContext<PlannerValidationState | null>(null);

const EMPTY_VERIFICATION_SUMMARY: VerificationSummary = {
  verdict: 'INCOMPLETE',
  label: 'Ungeprüft',
  tone: 'warn',
  headline: '',
  exercised: 0,
  notApplicable: 0,
  passed: 0,
  failed: 0,
  unprovable: 0,
  decisionRatio: 0,
  certificateHash: '',
  planFingerprintHash: '',
  engineVersion: '',
  profile: 'PRACTICE',
  context: 'VEHICLE',
  passes: [],
  notAppliedRules: [],
  limitations: [],
  findings: [],
};

/**
 * Berechnet Prüfbericht, Live-Validierung und domänenspezifische Warnliste
 * genau EINMAL pro elektrischer Graph-Revision (ohne Neuberechnung bei
 * reinen Positions-, Auswahl- oder Zoom-Updates).
 */
export function useComputePlannerValidation(): PlannerValidationState {
  const electricalRevision = usePlannerStore((state) => state.electricalRevision);
  // Fallback für isolierte Unit-Test-Mocks ohne `electricalRevision`: im
  // produktiven Store ist `electricalRevision` immer eine Zahl, sodass dort
  // keine Subscription auf `state.nodes`/`state.edges` entsteht.
  const fallbackNodes = usePlannerStore((state) =>
    typeof state.electricalRevision === 'number' ? null : state.nodes
  );
  const fallbackEdges = usePlannerStore((state) =>
    typeof state.electricalRevision === 'number' ? null : state.edges
  );
  const viewMode = usePlannerStore((state) => state.viewMode);
  const contentRevision = usePlannerStore((state) => state.contentRevision);
  const fallbackWaterNodes = usePlannerStore((state) =>
    typeof state.contentRevision === 'number' ? null : state.waterNodes
  );
  const fallbackWaterEdges = usePlannerStore((state) =>
    typeof state.contentRevision === 'number' ? null : state.waterEdges
  );
  const waterWarning = usePlannerStore((state) => state.waterWarning);
  const lockedMutationErrors = usePlannerStore((state) => state.lockedMutationErrors);
  const autoWireReport = usePlannerStore((state) => state.autoWireReport);

  const { nodes, edges } = useMemo(() => {
    if (fallbackNodes !== null && fallbackEdges !== null) {
      return { nodes: fallbackNodes, edges: fallbackEdges };
    }
    const state = usePlannerStore.getState();
    return { nodes: state.nodes, edges: state.edges };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Snapshot der elektrischen Knoten/Kanten wird gezielt bei Änderungen von electricalRevision (bzw. fallbackNodes/fallbackEdges in Teil-Mocks) neu gelesen.
  }, [electricalRevision, fallbackNodes, fallbackEdges]);

  const { waterNodes, waterEdges } = useMemo(() => {
    if (fallbackWaterNodes !== null && fallbackWaterEdges !== null) {
      return { waterNodes: fallbackWaterNodes, waterEdges: fallbackWaterEdges };
    }
    const state = usePlannerStore.getState();
    return { waterNodes: state.waterNodes, waterEdges: state.waterEdges };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Snapshot der Wasser-Knoten/-Kanten wird gezielt bei Änderungen von contentRevision (bzw. fallbackWaterNodes/fallbackWaterEdges in Teil-Mocks) neu gelesen.
  }, [contentRevision, fallbackWaterNodes, fallbackWaterEdges]);

  const verificationReport = useVerificationReport(
    nodes,
    edges,
    electricalRevision
  ) as VerificationReport | null;
  const summary = useMemo(
    () => (verificationReport ? verificationSummary(verificationReport) : EMPTY_VERIFICATION_SUMMARY),
    [verificationReport]
  );
  const nextStep = useMemo(
    () => (verificationReport ? nextStepSummary(verificationReport) : ''),
    [verificationReport]
  );
  const liveWarnings = useLiveValidation(
    nodes,
    edges,
    verificationReport ?? undefined,
    autoWireReport,
    electricalRevision
  );
  const routingStatus = useRoutingStatusView();
  const domainWarnings = useMemo(
    () =>
      buildDomainWarnings({
        viewMode,
        nodes,
        edges,
        waterNodes,
        waterEdges,
        liveWarnings,
        lockedMutationErrors,
        waterWarning,
      }),
    [viewMode, nodes, edges, waterNodes, waterEdges, liveWarnings, lockedMutationErrors, waterWarning]
  );
  const routingView = viewMode === 'electric' ? routingStatus : null;
  const findingCounts = useMemo(
    () => aggregateFindings(domainWarnings, routingView),
    [domainWarnings, routingView]
  );

  return useMemo(
    () => ({
      verificationReport,
      verificationSummary: summary,
      nextStep,
      liveWarnings,
      domainWarnings,
      findingCounts,
    }),
    [verificationReport, summary, nextStep, liveWarnings, domainWarnings, findingCounts]
  );
}

function ComputedPlannerValidationProvider({ children }: { children: React.ReactNode }) {
  const validation = useComputePlannerValidation();
  const setPlannerErrors = usePlannerStore((state) => state.setPlannerErrors);

  useEffect(() => {
    if (typeof setPlannerErrors !== 'function') return;
    setPlannerErrors(validation.domainWarnings.map((warning) => warningToPlannerError(warning)));
  }, [validation.domainWarnings, setPlannerErrors]);

  return <PlannerValidationContext.Provider value={validation}>{children}</PlannerValidationContext.Provider>;
}

export function PlannerValidationProvider({
  value,
  children,
}: {
  value?: PlannerValidationState;
  children: React.ReactNode;
}) {
  if (value !== undefined) {
    return <PlannerValidationContext.Provider value={value}>{children}</PlannerValidationContext.Provider>;
  }
  return <ComputedPlannerValidationProvider>{children}</ComputedPlannerValidationProvider>;
}

/**
 * Liest den zentralen Validierungsstand aus `PlannerShell` (Desktop, Handy-
 * Fußleistenbadge, Ansicht „Prüfung“, Ansicht „Mehr“ und Warn-Zentrale teilen
 * sich exakt dieselbe Berechnung ohne Zweitlauf bei Ansichtswechseln).
 */
export function useSharedPlannerValidation(): PlannerValidationState | null {
  return useContext(PlannerValidationContext);
}

/**
 * Gemeinsamer Befund-Selektor für Werkzeugleiste (`WarningCenter`),
 * Statuszeile (`PlannerStatusBar`) und weitere Oberflächen.
 *
 * - Mit expliziter `warnings`-Liste (z. B. isolierte Komponenten-Tests) wird
 *   genau diese Liste kanonisch über `aggregateFindings` gezählt.
 * - Im Produktivbetrieb unter `PlannerValidationProvider` teilen sich alle
 *   Oberflächen denselben `domainWarnings`-Stand.
 * - Ohne Provider (z. B. isolierter `PlannerStatusBar`-Test) greift der
 *   Store-Fallback auf `state.plannerErrors` mit identischem Schema.
 */
export function usePlannerFindingCounts(options?: {
  warnings?: readonly ValidationWarning[];
  includeRouting?: boolean;
}): PlannerFindingCounts {
  const shared = useSharedPlannerValidation();
  const routingStatus = useRoutingStatusView();
  const includeRouting = options?.includeRouting ?? true;
  const routingView = includeRouting ? routingStatus : null;
  const explicitWarnings = options?.warnings;
  const fallbackPlannerErrors = usePlannerStore((state) =>
    explicitWarnings === undefined && shared === null ? state.plannerErrors : null
  );

  return useMemo(() => {
    if (explicitWarnings !== undefined) {
      return aggregateFindings(explicitWarnings, routingView);
    }
    if (shared !== null) {
      return aggregateFindings(shared.domainWarnings, routingView);
    }
    return aggregatePlannerErrors(fallbackPlannerErrors ?? [], routingView);
  }, [explicitWarnings, shared, fallbackPlannerErrors, routingView]);
}

function FallbackPlannerValidationConsumer({
  children,
}: {
  children: (state: PlannerValidationState) => React.ReactNode;
}) {
  const computed = useComputePlannerValidation();
  return <>{children(computed)}</>;
}

/**
 * Bindet eine Teilkomponente an den zentralen Validierungsstand aus
 * `PlannerShell`. Ist ein `PlannerValidationProvider` montiert (Produktivbetrieb),
 * wird KEIN Hook der Verifikations-Engine erneut aufgerufen; fehlt der Provider
 * (isolierter Komponenten-Unit-Test), übernimmt der Fallback exakt einmal.
 */
export function WithPlannerValidation({
  children,
}: {
  children: (state: PlannerValidationState) => React.ReactNode;
}) {
  const shared = useSharedPlannerValidation();
  if (shared !== null) return <>{children(shared)}</>;
  return <FallbackPlannerValidationConsumer>{children}</FallbackPlannerValidationConsumer>;
}
