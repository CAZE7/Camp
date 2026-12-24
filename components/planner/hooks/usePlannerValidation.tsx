'use client';

import type React from 'react';
import { createContext, useContext, useMemo } from 'react';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { useLiveValidation, useVerificationReport, type ValidationWarning } from './useLiveValidation';
import { buildDomainWarnings } from '../utils/domainWarnings';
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
 * genau EINMAL für den aktuellen Graph-Stand in `PlannerShell`.
 */
export function useComputePlannerValidation(): PlannerValidationState {
  const nodes = usePlannerStore((state) => state.nodes);
  const edges = usePlannerStore((state) => state.edges);
  const viewMode = usePlannerStore((state) => state.viewMode);
  const waterWarning = usePlannerStore((state) => state.waterWarning);
  const lockedMutationErrors = usePlannerStore((state) => state.lockedMutationErrors);
  const autoWireReport = usePlannerStore((state) => state.autoWireReport);

  const verificationReport = useVerificationReport(nodes, edges) as VerificationReport | null;
  const summary = useMemo(
    () => (verificationReport ? verificationSummary(verificationReport) : EMPTY_VERIFICATION_SUMMARY),
    [verificationReport]
  );
  const nextStep = useMemo(
    () => (verificationReport ? nextStepSummary(verificationReport) : ''),
    [verificationReport]
  );
  const liveWarnings = useLiveValidation(nodes, edges, verificationReport ?? undefined, autoWireReport);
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

export function PlannerValidationProvider({
  value,
  children,
}: {
  value: PlannerValidationState;
  children: React.ReactNode;
}) {
  return <PlannerValidationContext.Provider value={value}>{children}</PlannerValidationContext.Provider>;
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
