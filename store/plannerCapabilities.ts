/**
 * Zentraler Fähigkeitsvertrag (Capability Contract) des Planers.
 *
 * Alle Desktop- und Mobil-Oberflächen (Menüleiste, Werkzeugleiste, Überlauf,
 * Statusanzeige, Canvas-Overlays, Assistent, Handy-Hülle) leiten ihre
 * Schreib-, Projekt-, Speicher-, Übergabe-, Einführungs- und Reset-Sperren
 * aus genau diesem Modul ab — kein zweiter, abweichender `readOnlyShare`-Pfad.
 */

import type { PlanView } from './slices/types';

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
  /** Darf Bauteile/Leitungen im Graphen löschen, duplizieren, kopieren und einfügen. */
  canEditGraphElements: boolean;
  /** Darf Einzeladern und Detail-Topologie bearbeiten (z. B. Automatisch verbinden). */
  canEditDetailTopology: boolean;
  /** Darf automatische Korrektur-Vorschläge (Auto-Fix) prüfen und übernehmen. */
  canRunAutoFix: boolean;
  /** Darf automatische Anordnung (ELK, Raster) und Kabelrouting-Optimierung ausführen. */
  canRunAutoLayout: boolean;
  /** Darf die Komponentenpalette öffnen und neue Bauteile daraus platzieren. */
  canUseComponentPalette: boolean;
  /** Darf die Hauptstromkreis-Gruppierung (`backboneGrouping`) umschalten. */
  canToggleBackboneGrouping: boolean;
}

export interface PlannerCapabilityState {
  readOnlyShare?: boolean;
  viewMode?: PlannerViewMode;
  planView?: PlanView;
}

export const EDITABLE_PLANNER_CAPABILITIES: Readonly<PlannerCapabilities> = Object.freeze({
  isReadOnly: false,
  canMutatePlan: true,
  canSwitchProject: true,
  canSaveLocally: true,
  canApplySizingHandoff: true,
  canOpenOnboarding: true,
  canResetPlan: true,
  canEditGraphElements: true,
  canEditDetailTopology: true,
  canRunAutoFix: true,
  canRunAutoLayout: true,
  canUseComponentPalette: true,
  canToggleBackboneGrouping: true,
});

export const SINGLE_LINE_PLANNER_CAPABILITIES: Readonly<PlannerCapabilities> = Object.freeze({
  isReadOnly: false,
  canMutatePlan: true,
  canSwitchProject: true,
  canSaveLocally: true,
  canApplySizingHandoff: true,
  canOpenOnboarding: true,
  canResetPlan: true,
  canEditGraphElements: false,
  canEditDetailTopology: false,
  canRunAutoFix: false,
  canRunAutoLayout: false,
  canUseComponentPalette: false,
  canToggleBackboneGrouping: false,
});

export const CIRCUITS_PLANNER_CAPABILITIES: Readonly<PlannerCapabilities> = Object.freeze({
  isReadOnly: false,
  canMutatePlan: true,
  canSwitchProject: true,
  canSaveLocally: true,
  canApplySizingHandoff: true,
  canOpenOnboarding: true,
  canResetPlan: true,
  canEditGraphElements: false,
  canEditDetailTopology: false,
  canRunAutoFix: false,
  canRunAutoLayout: false,
  canUseComponentPalette: false,
  canToggleBackboneGrouping: false,
});

export const WATER_PLANNER_CAPABILITIES: Readonly<PlannerCapabilities> = Object.freeze({
  isReadOnly: false,
  canMutatePlan: true,
  canSwitchProject: true,
  canSaveLocally: true,
  canApplySizingHandoff: true,
  canOpenOnboarding: true,
  canResetPlan: true,
  canEditGraphElements: true,
  canEditDetailTopology: true,
  canRunAutoFix: false,
  canRunAutoLayout: true,
  canUseComponentPalette: true,
  canToggleBackboneGrouping: false,
});

export const READ_ONLY_PLANNER_CAPABILITIES: Readonly<PlannerCapabilities> = Object.freeze({
  isReadOnly: true,
  canMutatePlan: false,
  canSwitchProject: false,
  canSaveLocally: false,
  canApplySizingHandoff: false,
  canOpenOnboarding: false,
  canResetPlan: false,
  canEditGraphElements: false,
  canEditDetailTopology: false,
  canRunAutoFix: false,
  canRunAutoLayout: false,
  canUseComponentPalette: false,
  canToggleBackboneGrouping: false,
});

export type PlannerViewMode = 'electric' | 'water';

/**
 * Domänen-Fähigkeitsvertrag (Elektrik vs. Wasser).
 *
 * Alle Desktop- und Mobil-Oberflächen (Werkzeugleiste, Menüleiste, Überlauf,
 * Fachwissen-Panel, Teilen-Dialog, Handy-Werkzeuge) leiten daraus ab, welche
 * Aktionen, Darstellungsoptionen und Prüfhinweise zur aktiven Domäne gehören.
 */
export interface PlannerDomainCapabilities {
  /** Aktive Planungsdomäne. */
  viewMode: PlannerViewMode;
  /** Elektrische Vorlagen laden (Toolbar, Menü, `loadTemplateAsync`). */
  canLoadTemplates: boolean;
  /** Automatisch verbinden (Auto-Wire) und Auto-Wire-Zusammenfassung. */
  canAutoWire: boolean;
  /** Kabelwege optimieren (Elektrik-Kabelrouting). */
  canOptimizeRouting: boolean;
  /** Elektrische Struktur-Optionen (Hauptstromkreis hervorheben/gruppieren). */
  hasStructureOptions: boolean;
  /** Saison-Auswahl (Sommer/Winter für Solar-Energiebilanz). */
  hasSeasonSelection: boolean;
  /** Bauteilkarten-Detailgrad (Messwerte ein-/ausblenden). */
  hasCardDetailLevel: boolean;
  /** Kabelplan-Ansicht (Leitungsliste, Querschnitte und Kabelschuhe). */
  hasKabelplan: boolean;
  /** Elektrische Darstellungsoptionen und Arbeitsmodus-Untertitel. */
  hasElectricDisplayControls: boolean;
  /** Fachliche Elektro-Prüfung, 12-V-Empfehlungskarte und 230-V-Warnhinweis. */
  hasElectricalVerification: boolean;
}

export interface PlannerDomainCapabilityState {
  viewMode?: PlannerViewMode;
}

export const ELECTRIC_DOMAIN_CAPABILITIES: Readonly<PlannerDomainCapabilities> = Object.freeze({
  viewMode: 'electric',
  canLoadTemplates: true,
  canAutoWire: true,
  canOptimizeRouting: true,
  hasStructureOptions: true,
  hasSeasonSelection: true,
  hasCardDetailLevel: true,
  hasKabelplan: true,
  hasElectricDisplayControls: true,
  hasElectricalVerification: true,
});

export const WATER_DOMAIN_CAPABILITIES: Readonly<PlannerDomainCapabilities> = Object.freeze({
  viewMode: 'water',
  canLoadTemplates: false,
  canAutoWire: false,
  canOptimizeRouting: false,
  hasStructureOptions: false,
  hasSeasonSelection: false,
  hasCardDetailLevel: false,
  hasKabelplan: false,
  hasElectricDisplayControls: false,
  hasElectricalVerification: false,
});

/**
 * Liefert den eingefrorenen Domänen-Fähigkeitsvertrag für `'electric' | 'water'`.
 * Referenziell stabil und fehlertolerant gegenüber fehlendem `viewMode`.
 */
export function getDomainCapabilities(
  viewMode: PlannerViewMode | null | undefined
): PlannerDomainCapabilities {
  return viewMode === 'water' ? WATER_DOMAIN_CAPABILITIES : ELECTRIC_DOMAIN_CAPABILITIES;
}

/**
 * Zustand-Selektor für den Domänen-Fähigkeitsvertrag des Planers.
 */
export function selectDomainCapabilities(
  state: PlannerDomainCapabilityState | null | undefined
): PlannerDomainCapabilities {
  return getDomainCapabilities(state?.viewMode);
}

/**
 * Zustand-Selektor für den Fähigkeitsvertrag des Planers.
 *
 * Gibt immer eine eingefrorene Konstante zurück — referenziell stabil ohne
 * `useShallow` und fehlertolerant gegenüber Teil-Mocks in Tests.
 */
export function selectPlannerCapabilities(
  state: PlannerCapabilityState | null | undefined
): PlannerCapabilities {
  if (state?.readOnlyShare) return READ_ONLY_PLANNER_CAPABILITIES;
  if (state?.viewMode === 'water') return WATER_PLANNER_CAPABILITIES;
  if (state?.planView === 'circuits') return CIRCUITS_PLANNER_CAPABILITIES;
  if (state?.planView === 'single-line') return SINGLE_LINE_PLANNER_CAPABILITIES;
  return EDITABLE_PLANNER_CAPABILITIES;
}

/**
 * Inhaltsabhängiger Fähigkeitsvertrag des Planers (Berechtigung + Domäne + Planinhalt).
 *
 * Alle Desktop- und Mobil-Oberflächen (Werkzeugleiste, Menüleiste, Überlauf,
 * Handy-Hülle und Kabeloptimierungs-Befehl) leiten ihre Leerplan- und
 * Kanten-Sperren aus genau diesem Selektor ab.
 */
export interface PlannerContentCapabilities {
  /** Die aktive Ansicht (Elektrik oder Wasser) enthält mindestens ein Bauteil. */
  hasActiveNodes: boolean;
  /** Der Elektrikplan enthält mindestens eine routbare Leitung. */
  hasRoutableEdges: boolean;
  /** Bild-/SVG-Export ist anhand des Planinhalts möglich (nicht leer). */
  canExportPlan: boolean;
  /** Automatisch verbinden ist anhand Berechtigung, Domäne und Planinhalt möglich. */
  canAutoWirePlan: boolean;
  /** Layout-Aktionen (Anordnung anpassen, Am Raster ausrichten) sind möglich. */
  canLayoutPlan: boolean;
  /** Kabelwege optimieren ist anhand Berechtigung, Domäne und Leitungen möglich. */
  canOptimizeRoutingPlan: boolean;
}

export interface PlannerContentCapabilityState extends PlannerCapabilityState, PlannerDomainCapabilityState {
  nodes?: ReadonlyArray<unknown>;
  edges?: ReadonlyArray<unknown>;
  waterNodes?: ReadonlyArray<unknown>;
}

const PLANNER_CONTENT_CAPABILITY_TABLE: ReadonlyArray<Readonly<PlannerContentCapabilities>> = Array.from(
  { length: 32 },
  (_, key) => {
    const canEditDetailTopology = (key & 1) !== 0;
    const canRunAutoLayout = (key & 2) !== 0;
    const isWater = (key & 4) !== 0;
    const hasActiveNodes = (key & 8) !== 0;
    const hasRoutableEdges = (key & 16) !== 0;
    return Object.freeze({
      hasActiveNodes,
      hasRoutableEdges,
      canExportPlan: hasActiveNodes,
      canAutoWirePlan: canEditDetailTopology && !isWater && hasActiveNodes,
      canLayoutPlan: canRunAutoLayout && hasActiveNodes,
      canOptimizeRoutingPlan: canRunAutoLayout && !isWater && hasRoutableEdges,
    });
  }
);

/**
 * Zustand-Selektor für den inhaltsabhängigen Fähigkeitsvertrag des Planers.
 *
 * Gibt immer eine eingefrorene Konstante aus der 32-Einträge-Tabelle zurück —
 * referenziell stabil ohne `useShallow` und fehlertolerant gegenüber Teil-Mocks.
 */
export function selectPlannerContentCapabilities(
  state: PlannerContentCapabilityState | null | undefined
): PlannerContentCapabilities {
  const capabilities = selectPlannerCapabilities(state);
  const isWater = state?.viewMode === 'water';
  const hasActiveNodes = isWater ? (state?.waterNodes?.length ?? 0) > 0 : (state?.nodes?.length ?? 0) > 0;
  const hasRoutableEdges = !isWater && (state?.edges?.length ?? 0) > 0;
  const key =
    (capabilities.canEditDetailTopology ? 1 : 0) |
    (capabilities.canRunAutoLayout ? 2 : 0) |
    (isWater ? 4 : 0) |
    (hasActiveNodes ? 8 : 0) |
    (hasRoutableEdges ? 16 : 0);
  return PLANNER_CONTENT_CAPABILITY_TABLE[key]!;
}

export {
  PLANNER_DISABLED_COPY,
  resolvePlannerDisabledReasons,
  type PlannerBusyState,
  type PlannerDisabledReasonInput,
  type PlannerDisabledReasons,
} from './plannerDisabledReasons';
