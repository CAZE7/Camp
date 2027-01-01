/**
 * Zentraler Begründungs-Resolver für deaktivierte Bedienelemente im Planer.
 *
 * Alle Desktop- und Mobil-Oberflächen (Werkzeugleiste, Menüleiste, Dropdowns,
 * Überlaufmenü, Handy-Menü und Handy-Ansicht „Mehr“) beziehen ihre deutschen
 * Sperrbegründungen (`title`, `data-tooltip`, `hint`, `aria-label`) aus genau
 * diesem Modul.
 *
 * Deterministische Vorrangfolge (Priorität 1 → 4):
 * 1. Schreibgeschützte Teilen-Ansicht (`readOnlyShare`)
 * 2. Domänen-Einschränkung (Wasserplan)
 * 3. Ansichts-Einschränkung (Stromkreise- oder Einlinien-Ansicht im Elektrikplan)
 * 4. Inhalts-, Auswahl- oder Beschäftigt-Vorbedingungen (leerer Plan, keine
 *    Leitungen, zu wenige Bauteile ausgewählt, leere Zwischenablage/Historie,
 *    laufende Aktion)
 */

import type { PlannerViewMode } from './plannerCapabilities';
import type { PlanView } from './slices/types';

export type PlannerBusyState = 'export' | 'wire' | 'layout' | 'layoutV2' | 'check' | null;

export interface PlannerDisabledReasonInput {
  readOnlyShare?: boolean;
  viewMode?: PlannerViewMode;
  planView?: PlanView;
  hasActiveNodes?: boolean;
  hasRoutableEdges?: boolean;
  busy?: PlannerBusyState;
  canUndo?: boolean;
  canRedo?: boolean;
  hasSelectedNodes?: boolean;
  hasSelection?: boolean;
  canPaste?: boolean;
  selectedArrangeableCount?: number;
}

export interface PlannerDisabledReasons {
  /** Projektbibliothek / Projekte wechseln (`menubar-projekte`, `phone-menu-projects`, `action-project-library`). */
  projects: string | undefined;
  /** Schreibgeschützte Plan-Mutationen ohne weitere Ansichts-/Inhaltsbedingung. */
  mutatePlan: string | undefined;
  /** Vorlagen laden (Toolbar `action-templates` und Menüeinträge). */
  templates: string | undefined;
  /** Automatisch verbinden (Toolbar `action-autowire`, Menü `action-autowire-menu`, Handy). */
  autoWire: string | undefined;
  /** Kurzer Hinweistext für gesperrtes Automatisch verbinden (Menü & Handy). */
  autoWireHint: string | undefined;
  /** Anordnung anpassen / Am Raster ausrichten (`action-layout-v2-menu`, `action-layout`, Handy). */
  layout: string | undefined;
  /** Kurzer Hinweistext für gesperrtes Layout (Menü & Handy). */
  layoutHint: string | undefined;
  /** Kabelwege optimieren (`action-optimize-routing`, Handy). */
  optimizeRouting: string | undefined;
  /** Kurzer Hinweistext für gesperrte Kabeloptimierung (Menü & Handy). */
  optimizeRoutingHint: string | undefined;
  /** Bild-/SVG-/Pinterest-Export (Toolbar `action-export`, Datei-Menü, Überlauf). */
  exportPlan: string | undefined;
  /** Kurzer Hinweistext für gesperrten Export (Datei-Menü). */
  exportPlanHint: string | undefined;
  /** Kabelplan (Toolbar `action-kabelplan`, Ansicht-Menü `action-kabelplan-menu`). */
  kabelplan: string | undefined;
  /** Rückgängig (`toolbar-undo`, Bearbeiten-Menü). */
  undo: string | undefined;
  /** Wiederholen (`toolbar-redo`, Bearbeiten-Menü). */
  redo: string | undefined;
  /** Duplizieren / Kopieren (Bearbeiten-Menü). */
  copyOrDuplicate: string | undefined;
  /** Kurzer Hinweistext für Graph-Bearbeitung bei Schreibschutz oder Ansichts-Sperre. */
  graphEditHint: string | undefined;
  /** Einfügen (Bearbeiten-Menü). */
  paste: string | undefined;
  /** Auswahl löschen (Bearbeiten-Menü). */
  deleteSelection: string | undefined;
  /** Auswahl-Details öffnen (Handy-Werkzeugleiste `phone-open-detail`, auch schreibgeschützt/Einlinien erlaubt). */
  inspectSelection: string | undefined;
  /** Ausrichten (Bearbeiten-Menü, benötigt >= 2 Bauteile). */
  align: string | undefined;
  /** Verteilen (Bearbeiten-Menü, benötigt >= 3 Bauteile). */
  distribute: string | undefined;
  /** Komponentenpalette / Bauteil hinzufügen (Ansicht- & Planung-Menü). */
  componentPalette: string | undefined;
  /** Hauptstromkreis gruppieren (Werkzeuge-Menü). */
  backboneGrouping: string | undefined;
  /** Reine Schaltplan-Ansicht-Befehle (Gesamtübersicht, Bauteilkarten-Detailgrad, Hauptstromkreis hervorheben). */
  schematicViewOnly: string | undefined;
}

export const PLANNER_DISABLED_COPY = Object.freeze({
  readOnlyReason: 'Schreibgeschützte Ansicht — zum Bearbeiten „Als Kopie bearbeiten“ wählen',
  readOnlyHint: 'Schreibgeschützt',
  waterAutoWireReason: 'Nur im Elektrikplan — Wasserleitungen verbindest du von Hand',
  waterTemplatesReason: 'Nur im Elektrikplan verfügbar — Wasserpläne werden frei gezeichnet',
  waterElectricOnlyReason: 'Nur im Elektrikplan verfügbar',
  waterElectricOnlyHint: 'nur im Elektrikplan',
  detailPlanOnlyReason: 'Nur im Detailplan verfügbar',
  detailPlanOnlyHint: 'Nur im Detailplan',
  schematicViewOnlyReason: 'Nur im Schaltplan (Detailplan oder Einlinien) verfügbar',
  exportCircuitsReason: 'Bildexport erfordert eine Schaltplan-Ansicht (Detailplan oder Einlinien).',
  exportCircuitsHint: 'Nur im Schaltplan',
  emptyPlanReason: 'Plan ist leer — füge zuerst mindestens ein Bauteil hinzu',
  emptyPlanHint: 'Plan ist leer',
  noEdgesReason: 'Noch keine Leitungen im Plan — verbinde zuerst Bauteile',
  noEdgesHint: 'Keine Leitungen',
  busyReason: 'Eine Aktion läuft gerade — bitte kurz warten',
  busyExportReason: 'Bildexport läuft gerade — bitte kurz warten',
  busyHint: 'Läuft gerade',
  noUndoReason: 'Keine Änderung zum Rückgängigmachen',
  noRedoReason: 'Keine Änderung zum Wiederholen',
  noNodeSelectionReason: 'Wähle zuerst mindestens ein Bauteil aus',
  noSelectionReason: 'Wähle zuerst ein Bauteil oder eine Leitung aus',
  emptyClipboardReason: 'Zwischenablage ist leer — kopiere zuerst ein Bauteil',
  alignMinSelectionReason: 'Wähle mindestens 2 Bauteile zum Ausrichten aus',
  distributeMinSelectionReason: 'Wähle mindestens 3 Bauteile zum Verteilen aus',
});

/**
 * Löst die aktiven Sperrbegründungen für alle geschützten Planer-Bedienelemente
 * nach der festen 4-Stufen-Vorrangfolge auf.
 */
export function resolvePlannerDisabledReasons(
  input: PlannerDisabledReasonInput | null | undefined = {}
): PlannerDisabledReasons {
  const readOnlyShare = input?.readOnlyShare ?? false;
  const viewMode: PlannerViewMode = input?.viewMode ?? 'electric';
  const planView: PlanView = input?.planView ?? 'detail';
  const hasActiveNodes = input?.hasActiveNodes ?? true;
  const hasRoutableEdges = input?.hasRoutableEdges ?? true;
  const busy: PlannerBusyState = input?.busy ?? null;
  const canUndo = input?.canUndo ?? true;
  const canRedo = input?.canRedo ?? true;
  const hasSelectedNodes = input?.hasSelectedNodes ?? true;
  const hasSelection = input?.hasSelection ?? true;
  const canPaste = input?.canPaste ?? true;
  const selectedArrangeableCount = input?.selectedArrangeableCount ?? 3;

  const isWater = viewMode === 'water';
  const isCircuitsView = !isWater && planView === 'circuits';
  const isSingleLineView = !isWater && planView === 'single-line';
  const isNonDetailElectricView = isSingleLineView || isCircuitsView;

  const projects = readOnlyShare ? PLANNER_DISABLED_COPY.readOnlyReason : undefined;
  const mutatePlan = readOnlyShare ? PLANNER_DISABLED_COPY.readOnlyReason : undefined;

  const templates = readOnlyShare
    ? PLANNER_DISABLED_COPY.readOnlyReason
    : isWater
      ? PLANNER_DISABLED_COPY.waterTemplatesReason
      : undefined;

  let autoWire: string | undefined;
  let autoWireHint: string | undefined;
  if (readOnlyShare) {
    autoWire = PLANNER_DISABLED_COPY.readOnlyReason;
    autoWireHint = PLANNER_DISABLED_COPY.readOnlyHint;
  } else if (isWater) {
    autoWire = PLANNER_DISABLED_COPY.waterAutoWireReason;
    autoWireHint = PLANNER_DISABLED_COPY.waterElectricOnlyHint;
  } else if (isNonDetailElectricView) {
    autoWire = PLANNER_DISABLED_COPY.detailPlanOnlyReason;
    autoWireHint = PLANNER_DISABLED_COPY.detailPlanOnlyHint;
  } else if (!hasActiveNodes) {
    autoWire = PLANNER_DISABLED_COPY.emptyPlanReason;
    autoWireHint = PLANNER_DISABLED_COPY.emptyPlanHint;
  } else if (busy !== null) {
    autoWire = PLANNER_DISABLED_COPY.busyReason;
    autoWireHint = PLANNER_DISABLED_COPY.busyHint;
  }

  let layout: string | undefined;
  let layoutHint: string | undefined;
  if (readOnlyShare) {
    layout = PLANNER_DISABLED_COPY.readOnlyReason;
    layoutHint = PLANNER_DISABLED_COPY.readOnlyHint;
  } else if (isNonDetailElectricView) {
    layout = PLANNER_DISABLED_COPY.detailPlanOnlyReason;
    layoutHint = PLANNER_DISABLED_COPY.detailPlanOnlyHint;
  } else if (!hasActiveNodes) {
    layout = PLANNER_DISABLED_COPY.emptyPlanReason;
    layoutHint = PLANNER_DISABLED_COPY.emptyPlanHint;
  } else if (busy !== null) {
    layout = PLANNER_DISABLED_COPY.busyReason;
    layoutHint = PLANNER_DISABLED_COPY.busyHint;
  }

  let optimizeRouting: string | undefined;
  let optimizeRoutingHint: string | undefined;
  if (readOnlyShare) {
    optimizeRouting = PLANNER_DISABLED_COPY.readOnlyReason;
    optimizeRoutingHint = PLANNER_DISABLED_COPY.readOnlyHint;
  } else if (isWater) {
    optimizeRouting = PLANNER_DISABLED_COPY.waterElectricOnlyReason;
    optimizeRoutingHint = PLANNER_DISABLED_COPY.waterElectricOnlyHint;
  } else if (isNonDetailElectricView) {
    optimizeRouting = PLANNER_DISABLED_COPY.detailPlanOnlyReason;
    optimizeRoutingHint = PLANNER_DISABLED_COPY.detailPlanOnlyHint;
  } else if (!hasRoutableEdges) {
    optimizeRouting = PLANNER_DISABLED_COPY.noEdgesReason;
    optimizeRoutingHint = PLANNER_DISABLED_COPY.noEdgesHint;
  } else if (busy !== null) {
    optimizeRouting = PLANNER_DISABLED_COPY.busyReason;
    optimizeRoutingHint = PLANNER_DISABLED_COPY.busyHint;
  }

  let exportPlan: string | undefined;
  let exportPlanHint: string | undefined;
  if (isCircuitsView) {
    exportPlan = PLANNER_DISABLED_COPY.exportCircuitsReason;
    exportPlanHint = PLANNER_DISABLED_COPY.exportCircuitsHint;
  } else if (busy === 'export') {
    exportPlan = PLANNER_DISABLED_COPY.busyExportReason;
    exportPlanHint = PLANNER_DISABLED_COPY.busyHint;
  } else if (!hasActiveNodes) {
    exportPlan = PLANNER_DISABLED_COPY.emptyPlanReason;
    exportPlanHint = PLANNER_DISABLED_COPY.emptyPlanHint;
  }

  const kabelplan = isWater ? PLANNER_DISABLED_COPY.waterElectricOnlyReason : undefined;

  const undo = readOnlyShare
    ? PLANNER_DISABLED_COPY.readOnlyReason
    : !canUndo
      ? PLANNER_DISABLED_COPY.noUndoReason
      : undefined;

  const redo = readOnlyShare
    ? PLANNER_DISABLED_COPY.readOnlyReason
    : !canRedo
      ? PLANNER_DISABLED_COPY.noRedoReason
      : undefined;

  const graphEditHint = readOnlyShare
    ? PLANNER_DISABLED_COPY.readOnlyHint
    : isNonDetailElectricView
      ? PLANNER_DISABLED_COPY.detailPlanOnlyHint
      : undefined;

  const copyOrDuplicate = readOnlyShare
    ? PLANNER_DISABLED_COPY.readOnlyReason
    : isNonDetailElectricView
      ? PLANNER_DISABLED_COPY.detailPlanOnlyReason
      : !hasSelectedNodes
        ? PLANNER_DISABLED_COPY.noNodeSelectionReason
        : undefined;

  const paste = readOnlyShare
    ? PLANNER_DISABLED_COPY.readOnlyReason
    : isNonDetailElectricView
      ? PLANNER_DISABLED_COPY.detailPlanOnlyReason
      : !canPaste
        ? PLANNER_DISABLED_COPY.emptyClipboardReason
        : undefined;

  const deleteSelection = readOnlyShare
    ? PLANNER_DISABLED_COPY.readOnlyReason
    : isNonDetailElectricView
      ? PLANNER_DISABLED_COPY.detailPlanOnlyReason
      : !hasSelection
        ? PLANNER_DISABLED_COPY.noSelectionReason
        : undefined;

  const inspectSelection = !hasSelection ? PLANNER_DISABLED_COPY.noSelectionReason : undefined;

  const align = readOnlyShare
    ? PLANNER_DISABLED_COPY.readOnlyReason
    : isCircuitsView
      ? PLANNER_DISABLED_COPY.schematicViewOnlyReason
      : selectedArrangeableCount < 2
        ? PLANNER_DISABLED_COPY.alignMinSelectionReason
        : undefined;

  const distribute = readOnlyShare
    ? PLANNER_DISABLED_COPY.readOnlyReason
    : isCircuitsView
      ? PLANNER_DISABLED_COPY.schematicViewOnlyReason
      : selectedArrangeableCount < 3
        ? PLANNER_DISABLED_COPY.distributeMinSelectionReason
        : undefined;

  const componentPalette = readOnlyShare
    ? PLANNER_DISABLED_COPY.readOnlyReason
    : isNonDetailElectricView
      ? PLANNER_DISABLED_COPY.detailPlanOnlyReason
      : undefined;

  const backboneGrouping = readOnlyShare
    ? PLANNER_DISABLED_COPY.readOnlyReason
    : isWater
      ? PLANNER_DISABLED_COPY.waterElectricOnlyReason
      : isNonDetailElectricView
        ? PLANNER_DISABLED_COPY.detailPlanOnlyReason
        : undefined;

  const schematicViewOnly = isCircuitsView ? PLANNER_DISABLED_COPY.schematicViewOnlyReason : undefined;

  return {
    projects,
    mutatePlan,
    templates,
    autoWire,
    autoWireHint,
    layout,
    layoutHint,
    optimizeRouting,
    optimizeRoutingHint,
    exportPlan,
    exportPlanHint,
    kabelplan,
    undo,
    redo,
    copyOrDuplicate,
    graphEditHint,
    paste,
    deleteSelection,
    inspectSelection,
    align,
    distribute,
    componentPalette,
    backboneGrouping,
    schematicViewOnly,
  };
}
