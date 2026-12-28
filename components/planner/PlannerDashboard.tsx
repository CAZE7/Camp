'use client';

import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { track } from '@/components/analytics/Analytics';
import { usePlannerStore } from '../../store/usePlannerStore';
import { selectPlannerCapabilities } from '../../store/plannerCapabilities';
import { selectActiveProjectTitle, useProjectLibraryStore } from '../../store/useProjectLibraryStore';
import type { ValidationWarning } from './hooks/useLiveValidation';
import { WithPlannerValidation, type PlannerValidationState } from './hooks/usePlannerValidation';
import { usePlannerActions, type PlannerMenuId } from './hooks/usePlannerActions';
import { PlannerMenubar, PlannerPhoneMenu } from './ui/PlannerMenubar';
import { PlannerToolbar } from './ui/PlannerToolbar';
import { SaveIndicator } from './ui/SaveIndicator';
import { WarningCenter } from './ui/WarningCenter';
import { PlannerMessageSlot, type PlannerMessage } from './ui/PlannerMessageSlot';
import { PHONE_CHROME_QUERY } from './ui/breakpoints';
import { canOpenOverlay } from './ui/overlayRoute';
import { VerificationSeal } from './ui/VerificationSeal';
import { warningDedupeKey } from './utils/domainWarnings';
import { isStarterPlan } from './templates';

export { warningDedupeKey };

/**
 * Chrome-Leiste des Planers: Menüleiste + Werkzeugleiste + geführte Schrittleiste.
 *
 * Die Datei hält nur noch die Komposition und den einen Zustand, den alle
 * Zugänge teilen (offenes Menü, Rückmeldung, Reset-Rückfrage). Die Aktionen
 * selbst stehen in `hooks/usePlannerActions` — Menüleiste, Werkzeugleiste und
 * `⋯`-Überlauf zeigen dieselbe Beschreibung, es gibt keinen zweiten
 * Aktionspfad (und damit auch keinen zweiten, der abdriften könnte).
 */

/** Eine Meldung im Meldungsplatz (siehe `ui/PlannerMessageSlot.tsx`). */
type ActionFeedback = PlannerMessage;

export interface PlannerDashboardProps {
  domainPanelId?: string;
  onActiveDomainTabIdChange?: (tabId: string | null) => void;
}

export function PlannerDashboard({ domainPanelId, onActiveDomainTabIdChange }: PlannerDashboardProps = {}) {
  return (
    <WithPlannerValidation>
      {(validation) => (
        <PlannerDashboardContent
          validation={validation}
          domainPanelId={domainPanelId}
          onActiveDomainTabIdChange={onActiveDomainTabIdChange}
        />
      )}
    </WithPlannerValidation>
  );
}

function PlannerDashboardContent({
  validation,
  domainPanelId,
  onActiveDomainTabIdChange,
}: {
  validation: PlannerValidationState;
  domainPanelId?: string;
  onActiveDomainTabIdChange?: (tabId: string | null) => void;
}) {
  // EINE Meldung für den ganzen Planer (Meldungsplatz): Aktionsmeldungen und
  // Einstiegstext schreiben in denselben Store-Eintrag. Kein zweiter Kanal.
  const feedback = usePlannerStore((state) => state.plannerMessage) as ActionFeedback | null;
  const setFeedback = usePlannerStore((state) => state.setPlannerMessage);
  const [resetOpen, setResetOpenRaw] = useState(false);
  const setResetOpen = useCallback((open: boolean) => setResetOpenRaw(open), []);
  const [phoneChrome, setPhoneChrome] = useState(false);
  // Overlay-Manager: Menü und `⋯` sind DIESELBE Ebene. Zwei sichtbare Menüs
  // (eines aus der Menüleiste, eines aus der Werkzeugleiste) gibt es nicht —
  // das war auf dem Desktop ein Dauerzustand, sobald der Nutzer beide öffnete.
  const overlay = usePlannerStore((state) => state.overlay);
  const openOverlay = usePlannerStore((state) => state.openOverlay);
  const closeOverlay = usePlannerStore((state) => state.closeOverlay);
  const openMenu: PlannerMenuId | 'more' | null =
    overlay?.id === 'menu' ? ((overlay.key as PlannerMenuId | 'more' | undefined) ?? null) : null;
  const setOpenMenu = useCallback(
    (menu: PlannerMenuId | 'more' | null) => {
      if (menu === null) {
        closeOverlay('menu');
        return;
      }
      if (!canOpenOverlay(overlay, 'menu')) return;
      openOverlay({ id: 'menu', key: menu });
    },
    [closeOverlay, openOverlay, overlay]
  );

  useLayoutEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(PHONE_CHROME_QUERY);
    const apply = () => setPhoneChrome(query.matches);
    apply();
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, []);

  const {
    viewMode,
    setViewMode,
    planView,
    planNodeCount,
    planEdgeCount,
    hasElectricNodes,
    undo,
    redo,
    canUndo,
    canRedo,
    clearPlan,
    focusMode,
    setFocusMode,
    isKabelplanOpen,
    isCanvasSearchOpen,
  } = usePlannerStore(
    useShallow((state) => {
      const isWater = state.viewMode === 'water';
      return {
        viewMode: state.viewMode,
        setViewMode: state.setViewMode,
        planView: state.planView ?? 'detail',
        planNodeCount: isWater ? (state.waterNodes?.length ?? 0) : (state.nodes?.length ?? 0),
        planEdgeCount: isWater ? (state.waterEdges?.length ?? 0) : (state.edges?.length ?? 0),
        hasElectricNodes: (state.nodes?.length ?? 0) > 0,
        undo: state.undo,
        redo: state.redo,
        canUndo: state.canUndo,
        canRedo: state.canRedo,
        clearPlan: state.clearPlan,
        focusMode: state.focusMode,
        setFocusMode: state.setFocusMode,
        isKabelplanOpen: state.isKabelplanOpen,
        isCanvasSearchOpen: state.isCanvasSearchOpen ?? false,
      };
    })
  );

  // Eigene Pläne starten beim ersten echten Graph-Edit. Das Microtask lässt
  // den expliziten Template-Aufruf in `usePlannerActions` zuerst messen, damit
  // ein geladenes Muster nicht fälschlich als eigener Plan etikettiert wird.
  useEffect(() => {
    return usePlannerStore.subscribe((state, previousState) => {
      if (state.readOnlyShare || previousState.readOnlyShare) return;
      const hasRevisionTracking =
        typeof state.contentRevision === 'number' &&
        typeof previousState.contentRevision === 'number' &&
        typeof state.saveRevision === 'number' &&
        typeof previousState.saveRevision === 'number';
      if (hasRevisionTracking) {
        const revisionChanged =
          state.contentRevision !== previousState.contentRevision ||
          state.saveRevision !== previousState.saveRevision;
        if (!revisionChanged) return;
      }
      const graphChanged = state.nodes !== previousState.nodes || state.edges !== previousState.edges;
      if (
        !graphChanged ||
        state.nodes.length === 0 ||
        isStarterPlan(state.nodes, state.edges, { layoutPending: state.templateStructurePending })
      )
        return;
      window.queueMicrotask(() => track('planner_start', { start_type: 'eigener_plan' }));
    });
  }, []);

  // Zentraler Prüfbericht & Warn-Liste aus `PlannerShell` (kein Zweitlauf am Desktop).
  const verification = validation.verificationSummary;
  const nextStep = validation.nextStep;
  const warnings = validation.domainWarnings;

  const handleFix = useCallback((warning: ValidationWarning) => {
    if (warning.focusId && warning.focusType) {
      usePlannerStore.getState().focusElement(warning.focusId, warning.focusType);
    }
  }, []);

  const handleFeedback = useCallback(
    (next: ActionFeedback | null) => {
      setFeedback(next);
    },
    [setFeedback]
  );

  const handleRequestReset = useCallback(() => {
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canResetPlan) return;
    setResetOpen(true);
  }, [setResetOpen]);

  // Der Kanal für `planner-action-feedback` / `planner-save` und die
  // Befund-Synchronisation (`plannerErrors`) liegen in `PlannerInner` — die
  // Shell lebt auf beiden Geräteklassen, diese Leiste nicht (Handy-Hülle,
  // Spec §5). Zweite Kopien hier würden dieselbe Meldung doppelt schreiben.
  const actions = usePlannerActions({
    warnings,
    onFeedback: handleFeedback,
    onRequestReset: handleRequestReset,
  });
  const capabilities = actions.capabilities;

  useEffect(() => {
    if (!feedback || feedback.persistent) return;
    const timer = window.setTimeout(() => setFeedback(null), 5000);
    return () => window.clearTimeout(timer);
  }, [feedback, setFeedback]);

  /**
   * Ein sichtbarer modaler Dialog hat Vorrang (Overlay-Regel 1 und 3): Der
   * Meldungsplatz zeichnet dann nichts, damit kein Toast über einem
   * Bestätigungsdialog klebt. Beobachtet wird das DOM — Dialoge kommen aus
   * vielen Komponenten (`AccessibleDialog`, `ConfirmDialog`, BoM, Review) und
   * melden sich bewusst nicht über die Route, weil sie ihre Vorgängerebene
   * beim Schließen wiederherstellen.
   */
  const [dialogOpen, setDialogOpen] = useState(false);
  useEffect(() => {
    const sync = () => setDialogOpen(document.querySelector('[role="dialog"]') !== null);
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true, attributes: false });
    return () => observer.disconnect();
  }, []);

  const activeProjectTitle = useProjectLibraryStore(selectActiveProjectTitle);
  const openProjectsModal = useProjectLibraryStore((state) => state.openModal);

  const criticalCount = validation.findingCounts.critical;
  const projectName = activeProjectTitle ?? (viewMode === 'water' ? 'Wasserplan' : 'Elektrikplan');

  return (
    <div data-testid="planner-dashboard" className="flex shrink-0 flex-col">
      <PlannerMenubar
        menus={actions.menus}
        projectName={projectName}
        showMenus={!phoneChrome}
        openMenu={typeof openMenu === 'string' && openMenu !== 'more' ? openMenu : null}
        onOpenMenu={(menu) => setOpenMenu(menu)}
        onOpenProjects={openProjectsModal}
        projectsDisabled={!capabilities.canSwitchProject}
        projectsDisabledReason={actions.disabledReasons.projects}
        status={
          <span className="hidden items-center gap-2 sm:flex">
            {/* B-12 (QA-Bericht): Die Kopfzeile zählt die Ansicht, die offen ist —
                im Wasser-Tab keine Elektrik-Zähler und keine Elektrik-Warnungen. */}
            <span className="text-muted-foreground">
              {planNodeCount} {planNodeCount === 1 ? 'Bauteil' : 'Bauteile'} · {planEdgeCount}{' '}
              {planEdgeCount === 1 ? 'Leitung' : 'Leitungen'}
            </span>
            {viewMode !== 'water' && criticalCount > 0 && (
              <span className="text-destructive">{criticalCount} kritisch</span>
            )}
          </span>
        }
      />

      <PlannerToolbar
        busy={actions.busy}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onAutoWire={actions.runAutoWire}
        autoWireDisabled={actions.autoWireDisabled}
        onCheck={actions.runCheck}
        onBom={actions.openBom}
        isKabelplanOpen={isKabelplanOpen}
        onToggleKabelplan={actions.toggleKabelplan}
        onExport={() => void actions.exportImage()}
        exportDisabled={actions.exportDisabled}
        onShare={() => void actions.sharePlan()}
        onLoadTemplate={actions.loadTemplate}
        onOpenEblWizard={actions.openEblWizard}
        readOnly={!capabilities.canMutatePlan}
        disabledReasons={actions.disabledReasons}
        viewMode={viewMode}
        onSelectViewMode={setViewMode}
        domainPanelId={domainPanelId}
        onActiveDomainTabIdChange={onActiveDomainTabIdChange}
        planView={planView}
        focusMode={focusMode}
        onToggleFocusMode={() => setFocusMode(!focusMode)}
        onSearch={actions.toggleSearch}
        isSearchOpen={isCanvasSearchOpen}
        overflow={actions.overflow}
        openMenu={openMenu}
        onOpenMenu={setOpenMenu}
        leading={
          <PlannerPhoneMenu
            menus={actions.menus}
            onOpenProjects={openProjectsModal}
            projectsDisabled={!capabilities.canSwitchProject}
            projectsDisabledReason={actions.disabledReasons.projects}
          />
        }
        statusArea={
          /*
            Statuschips rechts in der Werkzeugleiste — festgenagelt, nie
            weggescrollt (siehe `PlannerToolbar`/`.cad-toolbar__status`).

            Die Chips folgen dem gemessenen Breitenbudget der Leiste
            (`app/globals.css` §7a), nicht Tailwind-Breakpoints: Die Leiste ist
            in jeder Breite 100 % des Fensters breit.
              · Speicherzustand  — Symbol immer; Text ab 1980 px
                                   (`.cad-tb-explain`).
              · Prüf-Einstieg    — EINE Zahl für alle Befunde: Planungsprüfung
                                   UND Kabeltrassen (Nutzer-Rückmeldung
                                   2026-10-26: „2 Regelverl.“ und „20“ standen
                                   als zwei gleich aussehende Zahl-Plaketten
                                   nebeneinander). Der Bericht zeigt die
                                   Trassen-Regelverletzungen als eigenen
                                   Abschnitt; sie zählen in dieselbe Zahl.
              · „Kabel optimieren“ steht NICHT mehr hier: Der Chip lag neben
                                   „Vorschlag prüfen“ wie ein zweiter
                                   Automatikknopf (Nutzer-Rückmeldung
                                   2026-10-26). Die Aktion lebt in der
                                   Menügruppe „Automatik“ (Menüleiste →
                                   Werkzeuge und `⋯`, `action-optimize-routing`)
                                   — auf jeder Breite derselbe Weg, deshalb
                                   braucht sie keine Breitenregel mehr.
              · Prüfsiegel       — erst ab 768 px: Auf dem Handy ist der Weg zum
                                   Bericht der Prüfknopf in der Schrittleiste
                                   bzw. „Prüfbericht öffnen“ im `⋯`-Menü.
              · Warnzentrale     — immer: Sie ist der einzige sichtbare Zugang
                                   zum Prüfbericht mit Zahl; unter 1400 px zeigt
                                   sie nur die Zahl der schwersten Stufe
                                   (`.cad-warn-chip__count`), der vollständige
                                   Satz steht im `aria-label`.
          */
          <>
            <SaveIndicator readOnly={!capabilities.canSaveLocally} />
            {viewMode === 'electric' && hasElectricNodes && (
              <span className="inline-flex" data-testid="verification-seal-mobile-access">
                <VerificationSeal summary={verification} nextStep={nextStep} />
              </span>
            )}
            <WarningCenter warnings={warnings} onFix={handleFix} includeRouting={viewMode === 'electric'} />
          </>
        }
      />

      {/* Meldungsplatz: EINE Meldung im Fluss, direkt unter der Kopfleiste.
          Auf jeder Geräteklasse derselbe Ort — kein `position: fixed`, keine
          Überdeckung von Zoom, Rückgängig oder Karten. Während ein modaler
          Dialog offen ist, bleibt der Platz leer; der Text wartet. */}
      <PlannerMessageSlot
        message={feedback}
        onDismiss={() => {
          if (feedback?.persistent) {
            window.dispatchEvent(new CustomEvent('planner-dismiss-entry-notice'));
          }
          setFeedback(null);
        }}
        hidden={dialogOpen}
        className="planner-message-slot--desktop"
      />

      <AccessibleDialog
        open={resetOpen && capabilities.canResetPlan}
        onClose={() => setResetOpen(false)}
        title="Neuen leeren Plan starten?"
        description="Alle Komponenten und Leitungen werden entfernt. Du kannst die Aktion mit Strg+Z oder dem Rückgängig-Button rückgängig machen."
        className="max-w-md"
      >
        <div className="flex flex-col-reverse gap-3 p-5 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => setResetOpen(false)}
            className="cad-btn cad-btn--line min-h-11"
          >
            Abbrechen
          </button>
          <button
            type="button"
            onClick={() => {
              if (!selectPlannerCapabilities(usePlannerStore.getState()).canResetPlan) {
                setResetOpen(false);
                return;
              }
              clearPlan?.();
              setResetOpen(false);
              const after = usePlannerStore.getState();
              if (
                selectPlannerCapabilities(after).canResetPlan &&
                after.nodes.length === 0 &&
                after.waterNodes.length === 0
              ) {
                setFeedback({
                  type: 'success',
                  message: 'Leerer Plan gestartet.',
                  actionLabel: 'Rückgängig',
                  onAction: undo,
                });
              }
            }}
            className="cad-btn cad-btn--line min-h-11 border-destructive text-destructive"
          >
            Plan leeren
          </button>
        </div>
      </AccessibleDialog>
    </div>
  );
}
