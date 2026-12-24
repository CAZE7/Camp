'use client';

import type React from 'react';
import { createContext, useContext, useEffect, useMemo } from 'react';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { useLiveValidation, useVerificationReport, type ValidationWarning } from './useLiveValidation';
import { buildDomainWarnings, warningToPlannerError } from '../utils/domainWarnings';
import { verificationSummary, type VerificationSummary } from '../utils/verificationWarnings';
import { nextStepSummary } from '../utils/verificationActions';
import type { VerificationReport } from '../../../lib/verify';

export interface PlannerValidationState {
  verificationReport: VerificationReport | null;
  verificationSummary: VerificationSummary;
  nextStep: string;
  liveWarnings: readonly ValidationWarning[];
  domainWarnings: ValidationWarning[];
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
  const domainWarnings = useMemo(
    () =>
      buildDomainWarnings({
        viewMode,
        nodes,
        edges,
        liveWarnings,
        lockedMutationErrors,
        waterWarning,
      }),
    [viewMode, nodes, edges, liveWarnings, lockedMutationErrors, waterWarning]
  );

  return useMemo(
    () => ({
      verificationReport,
      verificationSummary: summary,
      nextStep,
      liveWarnings,
      domainWarnings,
    }),
    [verificationReport, summary, nextStep, liveWarnings, domainWarnings]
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
