/**
 * Zentraler Fähigkeitsvertrag (Capability Contract) des Planers.
 *
 * Alle Desktop- und Mobil-Oberflächen (Menüleiste, Werkzeugleiste, Überlauf,
 * Statusanzeige, Canvas-Overlays, Assistent, Handy-Hülle) leiten ihre
 * Schreib-, Projekt-, Speicher-, Übergabe-, Einführungs- und Reset-Sperren
 * aus genau diesem Modul ab — kein zweiter, abweichender `readOnlyShare`-Pfad.
 */

export interface PlannerCapabilities {
  /** Schreibgeschützte Teilen-Ansicht (`#plan=...&view=ro`) aktiv. */
  isReadOnly: boolean;
  /** Darf Bauteile/Leitungen ändern, anordnen, rückgängig machen, Vorlagen/Dateien laden. */
  canMutatePlan: boolean;
  /** Darf zwischen gespeicherten Projekten wechseln oder die Projektbibliothek öffnen. */
  canSwitchProject: boolean;
  /** Darf lokal speichern, den Speicher-Flush anstoßen und Speicher-Status anzeigen. */
  canSaveLocally: boolean;
  /** Darf ausstehende Rechner-Übergaben (`sizingHandoff`) anzeigen, übernehmen oder verwerfen. */
  canApplySizingHandoff: boolean;
  /** Darf die Einführung (`OnboardingWizard`) öffnen oder neu starten. */
  canOpenOnboarding: boolean;
  /** Darf den Plan leeren (`clearPlan` / Reset-Dialog). */
  canResetPlan: boolean;
}

export interface PlannerCapabilityState {
  readOnlyShare?: boolean;
}

export const EDITABLE_PLANNER_CAPABILITIES: Readonly<PlannerCapabilities> = Object.freeze({
  isReadOnly: false,
  canMutatePlan: true,
  canSwitchProject: true,
  canSaveLocally: true,
  canApplySizingHandoff: true,
  canOpenOnboarding: true,
  canResetPlan: true,
});

export const READ_ONLY_PLANNER_CAPABILITIES: Readonly<PlannerCapabilities> = Object.freeze({
  isReadOnly: true,
  canMutatePlan: false,
  canSwitchProject: false,
  canSaveLocally: false,
  canApplySizingHandoff: false,
  canOpenOnboarding: false,
  canResetPlan: false,
});

/**
 * Zustand-Selektor für den Fähigkeitsvertrag des Planers.
 *
 * Gibt immer eine von zwei eingefrorenen Konstanten zurück — referenziell
 * stabil ohne `useShallow` und fehlertolerant gegenüber Teil-Mocks in Tests.
 */
export function selectPlannerCapabilities(
  state: PlannerCapabilityState | null | undefined
): PlannerCapabilities {
  return state?.readOnlyShare ? READ_ONLY_PLANNER_CAPABILITIES : EDITABLE_PLANNER_CAPABILITIES;
}
