'use client';

import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ReactFlowProvider } from '@xyflow/react';
import { usePlannerDarkMode } from './planner/hooks/usePlannerTheme';
import '@xyflow/react/dist/style.css';
import { PlannerSidebar } from './planner/PlannerSidebar';
import { PlannerInspector } from './planner/PlannerInspector';
import type { EdgeEndpointsOpenRequest } from './inspector/EdgeInspector';
import { PlannerDashboard } from './planner/PlannerDashboard';
import { FlowCanvas } from './planner/FlowCanvas';
import { restoreKabelplanTriggerFocus } from './planner/utils/kabelplanFocus';
import { PlannerStatusBar } from './planner/ui/PlannerStatusBar';
import { SizingHandoffBar } from './planner/ui/SizingHandoffBar';
import { WaterHandoffNoticeBar } from './planner/ui/WaterHandoffNoticeBar';
import { usePlannerEntryPlan } from './planner/hooks/usePlannerEntryPlan';
import { isShortcutOverlayToggleEvent } from './planner/hooks/usePlannerActions';
import {
  PlannerPhoneHeader,
  PlannerPhoneLayer,
  PlannerPhoneMessageBar,
  PlannerPhoneNav,
  PHONE_CHROME_QUERY,
  PHONE_SHELL_ATTRIBUTE,
  type PhoneView,
} from './planner/ui/PlannerPhoneShell';
import { PhoneCanvasTools } from './planner/ui/PhoneCanvasTools';
import { queryElementByTestId, usePhoneSheetFocus } from './planner/ui/usePhoneSheetFocus';

import { ErrorBoundary } from './ErrorBoundary';
import { PlannerCrashFallback } from './planner/ui/PlannerCrashFallback';
import { ExpertPanel } from './planner/ExpertPanel';
import type { OnboardingOutcome } from './planner/OnboardingWizard';
import {
  CANVAS_SEARCH_STATE_EVENT,
  CLOSE_CANVAS_SEARCH_EVENT,
  OPEN_CANVAS_SEARCH_EVENT,
} from './planner/utils/canvasSearch';
import { ConfirmDialogHost } from './ui/ConfirmDialog';
import { getPendingProjectImport, subscribeProjectImport } from './ui/projectImportEvents';
import { ReadOnlyShareBanner } from './planner/ui/ReadOnlyShareBanner';
import {
  ensureShareModalOpenPending,
  hasPendingShareModalOpen,
  OPEN_EBL_WIZARD_EVENT,
} from './planner/utils/modalEvents';
import { isReadOnlyShareHash } from '../store/sharePlan';
import { CanvasSkeleton } from './ui/Skeleton';
import { Lock, Minimize2, X } from 'lucide-react';
import { useAppStore } from '../lib/store';
import { countPendingHandoffs, EMPTY_SIZING_HANDOFF, type SizingHandoffState } from '../lib/sizingHandoff';
import { usePlannerStore } from '../store/usePlannerStore';
import type { ApplySizingHandoffOptions } from '../store/slices/types';
import { selectPlannerCapabilities } from '../store/plannerCapabilities';
import { selectActiveProjectTitle, useProjectLibraryStore } from '../store/useProjectLibraryStore';
import { forgetAuxiliaryBrowserStorage, plannerStorageState, restoreFirstVisit } from '../store/freshVisit';
import { getSaveFailure, subscribePlannerStorageCleared } from '../store/storage';
import { saveFailureNotice } from './planner/utils/saveFailureText';
import { PlannerValidationProvider } from './planner/hooks/usePlannerValidation';
import { track } from './analytics/Analytics';
import { isStarterPlan } from './planner/templates';
import { confirmDeleteSelection, executePlannerEditCommand } from './planner/utils/editCommands';
import {
  currentUserViewportGeneration,
  hasPendingAutoFit,
  requestAutoFit,
  requestFullFit,
} from '../lib/planner/viewportIntent';

/**
 * Layout-Container des Planers — drei Geräteklassen, ein DOM-Baum.
 *
 * Die Umschaltung passiert bewusst in CSS (Tailwind-Breakpoints) und nicht in
 * JavaScript: so stimmt das Layout schon beim ersten Frame (kein Flackern nach
 * der Hydration) und es gibt keine „falsche“ Geräteklasse beim Fenster-Resize.
 *
 *  < 768 px  (Handy)   : Zeichenfläche füllt den Arbeitsbereich; Palette und
 *                        Eigenschaften legen sich als Blätter darüber
 *                        (`max-md:absolute inset-0`, Umschaltung über die
 *                        Fußleiste). Der Canvas bleibt montiert — er behält
 *                        seine gemessene Größe und ist nach dem Schließen
 *                        sofort wieder bedienbar.
 *  768–1279 px (Tablet): Palette (260 px) + Canvas; Inspector als Slide-over
 *                        von rechts (320 px, mit Backdrop).
 *  ≥ 1280 px (Desktop) : feste 3 Spalten — Palette 248 px | Canvas flex-1
 *                        (min. 600 px) | Eigenschaften 288 px (ab 1536: 320 px).
 *
 * Aufbau der Anwendungsshell (oben nach unten): Menüleiste, Werkzeugleiste,
 * Arbeitsbereich (Palette | Zeichenfläche | Eigenschaften), Statuszeile. Nur
 * Panels scrollen — die Seite selbst nie (Höhe aus `app/globals.css`:
 * `100dvh` mit `100vh`-Rückfall, `overflow: hidden`).
 *
 * Warum der Inspector erst ab 1280 px andockt (und nicht ab 1024 px):
 * 1024 − 248 − 288 = 488 px Canvas. Das verletzt die geforderte Mindestbreite
 * von 600 px und macht den Plan unbrauchbar. Zwischen 768 und 1279 px bleibt
 * er deshalb Slide-over; der Canvas behält dort die volle Restbreite.
 *
 * Warum auf dem Handy Blätter statt Tabs (M12):
 * Vorher ersetzte der Katalog die Zeichenfläche (`hidden`). Das war nicht nur
 * ein Wechsel der Ansicht: React Flow verlor seine gemessene Größe, ein
 * hinzugefügtes Bauteil wartete 30 Frames auf eine messbare Pane
 * (`PANE_WAIT_FRAMES`) und landete ohne sie auf einem festen Raster. Als Blatt
 * bleibt die Zeichenfläche die ganze Zeit im Layout — der Zusatz sitzt sofort
 * dort, wo der Nutzer ihn erwartet, und die Geste (Pan/Pinch) arbeitet auf
 * einer unveränderten Größe weiter.
 */
/**
 * Die Provider-Grenze liegt VOR dem eigentlichen Shell-Baum: `useStore` aus
 * React Flow (Zoom für die Statuszeile) ist nur innerhalb eines
 * `ReactFlowProvider` erlaubt. Läge der Aufruf in derselben Komponente, die den
 * Provider rendert, gäbe es keinen Kontext — deshalb zwei Ebenen.
 */
const DynamicOnboardingWizard = dynamic(
  () => import('./planner/OnboardingWizard').then((mod) => mod.OnboardingWizard),
  { ssr: false, loading: () => null }
);

const DynamicEblRetrofitWizard = dynamic(
  () => import('./planner/EblRetrofitWizard').then((mod) => mod.EblRetrofitWizard),
  { ssr: false, loading: () => null }
);

const DynamicProjectLibraryModal = dynamic(
  () => import('./planner/ui/ProjectLibraryModal').then((mod) => mod.ProjectLibraryModal),
  { ssr: false, loading: () => null }
);

const DynamicSharePlanModal = dynamic(
  () => import('./planner/ui/SharePlanModal').then((mod) => mod.SharePlanModal),
  { ssr: false, loading: () => null }
);

const DynamicShortcutOverlay = dynamic(
  () => import('./planner/ui/ShortcutOverlay').then((mod) => mod.ShortcutOverlay),
  { ssr: false, loading: () => null }
);

const DynamicProjectImportDialogHost = dynamic(
  () => import('./ui/ProjectImportDialog').then((mod) => mod.ProjectImportDialogHost),
  { ssr: false, loading: () => null }
);

const DynamicKabelplanDrawer = dynamic(
  () => import('./planner/ui/KabelplanDrawer').then((mod) => mod.KabelplanDrawer),
  { ssr: false, loading: () => null }
);

function ProjectLibraryModalShell() {
  const modalOpen = useProjectLibraryStore((state) => state.modalOpen);
  return modalOpen ? <DynamicProjectLibraryModal /> : null;
}

function SharePlanModalShell() {
  const [mounted, setMounted] = useState(() => hasPendingShareModalOpen());

  useEffect(() => {
    if (mounted) return;
    const onShowShareModal = () => {
      ensureShareModalOpenPending();
      setMounted(true);
    };
    window.addEventListener('show-share-modal', onShowShareModal);
    return () => window.removeEventListener('show-share-modal', onShowShareModal);
  }, [mounted]);

  return mounted ? <DynamicSharePlanModal /> : null;
}

function EblRetrofitWizardShell() {
  const [open, setOpen] = useState(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onOpen = () => {
      const active = document.activeElement;
      returnFocusRef.current = active instanceof HTMLElement ? active : null;
      setOpen(true);
    };
    window.addEventListener(OPEN_EBL_WIZARD_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EBL_WIZARD_EVENT, onOpen);
  }, []);

  return open ? (
    <DynamicEblRetrofitWizard open={open} onClose={() => setOpen(false)} returnFocusRef={returnFocusRef} />
  ) : null;
}

export function ShortcutOverlayShell() {
  const [open, setOpen] = useState(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const openRef = useRef(open);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    const rememberFocus = () => {
      const active = document.activeElement;
      returnFocusRef.current = active instanceof HTMLElement ? active : null;
    };
    const openFromMenu = () => {
      rememberFocus();
      setOpen(true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable;
      if (!isShortcutOverlayToggleEvent(event) || typing) return;
      if (!openRef.current && document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      if (openRef.current) {
        setOpen(false);
      } else {
        rememberFocus();
        setOpen(true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('open-shortcut-overlay', openFromMenu);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('open-shortcut-overlay', openFromMenu);
    };
  }, []);

  const close = useCallback(() => setOpen(false), []);

  return open ? <DynamicShortcutOverlay open onClose={close} returnFocusRef={returnFocusRef} /> : null;
}

function ProjectImportDialogShell() {
  const [hasPending, setHasPending] = useState(() => getPendingProjectImport() !== null);

  useEffect(() => {
    return subscribeProjectImport((next) => setHasPending(next !== null));
  }, []);

  return hasPending ? <DynamicProjectImportDialogHost /> : null;
}

/**
 * Liefert das bevorzugte Fokusziel nach dem Entfernen der `SizingHandoffBar`
 * oder `WaterHandoffNoticeBar` (WCAG 2.2 SC 2.4.3): aktualisierte Knoten im
 * Schaltplan, sonst `.de-canvas[tabindex="-1"]` (mit Fallback auf `<main id="main">`
 * über `useDismissFocusHandoff` / `restoreFallbackFocus`).
 */
function resolvePlannerCanvasFocusTarget(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  return document.querySelector<HTMLElement>('.de-canvas[tabindex="-1"]');
}

function resolvePreferredNodeFocusTarget(preferredNodeIds: readonly string[]): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  for (const nodeId of preferredNodeIds) {
    const escaped =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(nodeId)
        : nodeId.replace(/["\\]/g, '\\$&');
    const nodeEl = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${escaped}"]`);
    if (nodeEl && nodeEl.isConnected && !nodeEl.closest('[inert]')) {
      return nodeEl;
    }
  }
  return resolvePlannerCanvasFocusTarget();
}

function captureActiveTriggerTestId(): string | null {
  if (typeof document === 'undefined') return null;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return null;
  return active.getAttribute('data-testid');
}

/**
 * Isoliert die `nodes`/`edges`-Abos für die Übergabe-Leiste von `PlannerShell`,
 * damit Ziehen/Zoomen auf der Zeichenfläche `PlannerShell` 0× neu rendert.
 */
function DockedSizingHandoffBar({
  variant,
  handoff,
  calculatedSolarWatts,
  onApply,
  onDismiss,
  onMinimize,
  resolveReturnFocus,
}: {
  variant: 'docked-desktop' | 'docked-mobile';
  handoff: SizingHandoffState;
  calculatedSolarWatts: number;
  onApply: (options?: ApplySizingHandoffOptions) => void;
  onDismiss: () => void;
  onMinimize?: () => void;
  resolveReturnFocus?: () => HTMLElement | null;
}) {
  const nodes = usePlannerStore((state) => state.nodes);
  const edges = usePlannerStore((state) => state.edges);
  return (
    <SizingHandoffBar
      variant={variant}
      handoff={handoff}
      calculatedSolarWatts={calculatedSolarWatts}
      nodes={nodes}
      edges={edges}
      onApply={onApply}
      onDismiss={onDismiss}
      onMinimize={onMinimize}
      resolveReturnFocus={resolveReturnFocus}
    />
  );
}

export default function PlannerInner() {
  return (
    <ErrorBoundary fallback={(reset) => <PlannerCrashFallback onRetry={reset} />}>
      <ReactFlowProvider>
        <PlannerValidationProvider>
          <PlannerShell />
        </PlannerValidationProvider>
      </ReactFlowProvider>
    </ErrorBoundary>
  );
}

function PlannerShell() {
  const [activeTab, setActiveTab] = useState<'sidebar' | 'canvas' | 'inspector'>('canvas');
  /**
   * Handy-Ansicht (Spezifikation §5–§7): Startansicht ist **Bauteile**.
   *
   * Der Zustand liegt hier und nicht im Store: Er ist reine Darstellung des
   * Geräts, nicht Teil des Plans, und darf einen Reload nicht überleben
   * (ein gespeicherter „Mehr“-Zustand wäre beim nächsten Öffnen eine
   * Überraschung). Ein Ansichtswechsel wird nicht persistiert.
   */
  const [phoneView, setPhoneView] = useState<PhoneView>('bauteile');
  const [phoneChrome, setPhoneChrome] = useState(false);
  const [isOverlayInspector, setIsOverlayInspector] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(PHONE_CHROME_QUERY);
    const apply = () => setPhoneChrome(query.matches);
    apply();
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, []);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(max-width: 1279px)');
    const apply = () => setIsOverlayInspector(query.matches);
    apply();
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, []);
  const viewMode = usePlannerStore((state) => state.viewMode);
  const capabilities = usePlannerStore(selectPlannerCapabilities);

  // Eigene Pläne starten beim ersten echten Graph-Edit — auf Desktop UND Handy
  // (in der Handy-Hülle ist `PlannerDashboard` nicht montiert). `track`
  // dedupliziert pro Seitenaufruf, das Microtask lässt `usePlannerActions`
  // geladene Vorlagen zuerst als `template` melden.
  useEffect(() => {
    if (typeof usePlannerStore.subscribe !== 'function') return;
    return usePlannerStore.subscribe((state, previousState) => {
      if (state.readOnlyShare || previousState.readOnlyShare) return;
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

  /**
   * Ansichtswechsel → Fläche EINMAL beim ersten Öffnen des Schaltplans
   * einpassen, oder auf das ausgewählte Element zentrieren (Spec §7).
   *
   * Die Handy-Ansichten liegen ÜBER der Fläche: In „Bauteile“, „Prüfung“ und
   * „Mehr“ hat die Fläche eine andere freie Höhe als im „Schaltplan“ (mit
   * Werkzeugzone). Beim ersten Öffnen des Schaltplans eines Plans wird einmal
   * neu eingepasst; spätere Ansichtswechsel (z. B. Prüfung → Schaltplan)
   * lassen den vom Nutzer gewählten Ausschnitt unverändert stehen — außer es
   * ist genau ein Element ausgewählt, dann zentriert `focusElement` darauf
   * (Spec §7: „`planner-fit-view` bleibt die Gesamtübersicht und ist nicht
   * dieser Schritt“).
   */
  const previousPhoneView = useRef<PhoneView | null>(null);
  const fittedInPhoneCanvasRef = useRef(false);
  const skipNextPhoneFocusRef = useRef(false);
  useEffect(() => {
    const onFit = () => {
      if (phoneView !== 'schaltplan') {
        fittedInPhoneCanvasRef.current = false;
      }
    };
    const onTemplateLoaded = () => {
      fittedInPhoneCanvasRef.current = false;
      if (phoneChrome) {
        setActiveTab('canvas');
        setPhoneView('bauteile');
      }
    };
    window.addEventListener('planner-fit-view', onFit);
    window.addEventListener('planner-template-loaded', onTemplateLoaded);
    return () => {
      window.removeEventListener('planner-fit-view', onFit);
      window.removeEventListener('planner-template-loaded', onTemplateLoaded);
    };
  }, [phoneChrome, phoneView]);

  useEffect(() => {
    const previous = previousPhoneView.current;
    previousPhoneView.current = phoneView;
    if (previous === null || previous === phoneView || phoneView !== 'schaltplan') return;
    if (typeof window === 'undefined') return;
    const state = usePlannerStore.getState();
    const skipFocus = skipNextPhoneFocusRef.current;
    skipNextPhoneFocusRef.current = false;
    const totalSelected = (state.selectedNodes?.length ?? 0) + (state.selectedEdges?.length ?? 0);
    if (
      totalSelected === 1 &&
      !skipFocus &&
      !hasPendingAutoFit() &&
      typeof state.focusElement === 'function'
    ) {
      const targetId = state.selectedNodes?.[0]?.id ?? state.selectedEdges?.[0]?.id;
      const targetType: 'node' | 'edge' = (state.selectedNodes?.length ?? 0) === 1 ? 'node' : 'edge';
      if (targetId) {
        const frame = window.requestAnimationFrame(() => state.focusElement(targetId, targetType));
        return () => window.cancelAnimationFrame(frame);
      }
    }
    if (fittedInPhoneCanvasRef.current) return;
    fittedInPhoneCanvasRef.current = true;
    // Zwei Frames warten, bis sich die Fläche der Ansicht gesetzt hat. Die Nutzer-
    // Generation wird beim Ansichtswechsel erfasst: ein Zoom danach verwirft den Einpass.
    const since = currentUserViewportGeneration();
    let cancelled = false;
    const frame = window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        if (!cancelled) requestAutoFit({ since });
      })
    );
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
  }, [phoneView]);

  const hasOnboarded = useAppStore((state) => state.hasOnboarded);
  const calculatedSolarWatts = useAppStore((state) => state.calculatedSolarWatts) ?? 0;
  const sizingHandoff = useAppStore((state) => state.sizingHandoff) ?? EMPTY_SIZING_HANDOFF;
  const pendingHandoffArrival = useAppStore((state) => state.pendingHandoffArrival) ?? false;
  const [handoffDismissed, setHandoffDismissed] = useState(false);
  const [handoffMinimized, setHandoffMinimized] = useState(false);
  const [manualOnboardingOpen, setManualOnboardingOpen] = useState(false);
  const pendingHandoffCount =
    countPendingHandoffs(sizingHandoff) +
    (!sizingHandoff.solar && !sizingHandoff.roofSolar && calculatedSolarWatts > 0 && !handoffDismissed
      ? 1
      : 0);
  const hasPendingHandoff =
    countPendingHandoffs(sizingHandoff) > 0 || (calculatedSolarWatts > 0 && !handoffDismissed);
  useEffect(() => {
    const onOpenOnboarding = () => {
      if (!selectPlannerCapabilities(usePlannerStore.getState()).canOpenOnboarding) return;
      setManualOnboardingOpen(true);
    };
    window.addEventListener('planner-open-onboarding', onOpenOnboarding);
    return () => window.removeEventListener('planner-open-onboarding', onOpenOnboarding);
  }, []);
  const isInspectorOpen = usePlannerStore((state) => state.isInspectorOpen);
  const setInspectorOpen = usePlannerStore((state) => state.setInspectorOpen);
  const isKabelplanOpen = usePlannerStore((state) => state.isKabelplanOpen);
  const setKabelplanOpen = usePlannerStore((state) => state.setKabelplanOpen);
  const planView = usePlannerStore((state) => state.planView ?? 'detail');
  const focusMode = usePlannerStore((state) => state.focusMode);
  const setFocusMode = usePlannerStore((state) => state.setFocusMode);
  // Die zwei Stufen der Strukturierung: Vorlage lädt/verbindet
  // (`templateStructurePending`), „Automatisch verbinden“ ordnet (`isLayoutPending`).
  const templateStructurePending = usePlannerStore((state) => state.templateStructurePending);
  const isLayoutPending = usePlannerStore((state) => state.isLayoutPending);
  // Einstieg: geteilter Plan (#plan=) → Vorlage (?template=) → Beispiel-Setup
  // beim ersten Besuch. Keine Stufe überschreibt einen eigenen Plan still.
  const {
    notice: entryNotice,
    dismissNotice: dismissEntryNotice,
    entryPending: isEntryPlanPending,
    sharedPlanActive: isSharedPlanActive,
  } = usePlannerEntryPlan();
  const plannerNodeCount = usePlannerStore((state) => state.nodes.length);
  const plannerWaterNodeCount = usePlannerStore((state) => state.waterNodes.length);

  /**
   * Einstieg abgeschlossen? — der EINE Zustand, den ein Bild der Anwendung
   * abwarten muss.
   *
   * Die Hülle ist lange vor ihrem Inhalt fertig: Sie steht schon da, während
   * `usePlannerEntryPlan` im Hintergrund den Starter-Fingerprint baut und die
   * Vorlage lädt, und während `structureAutoWiring` die ELK-Struktur rechnet
   * (`templateStructurePending`, danach `isLayoutPending`). In dieser Zeit
   * zeigt der Meldungsplatz noch niemanden, die Karten stehen unverbunden und
   * die Zahl der Leitungen folgt erst später: Ein Foto in diesem Fenster zeigt
   * einen halb aufgebauten Plan (gemessen am 2026-12-11: Hülle nach ~200 ms,
   * Vorlage nach ~900 ms, Struktur nach ~2,2 s).
   *
   * Deshalb hängt an der Hülle ein Attribut, das GENAU das sagt. Es ist keine
   * Anzeige-Eigenschaft und ändert nichts am Verhalten; es macht den Zustand
   * abfragbar, den ein Screenshot-Werkzeug (oder ein Nutzer mit langsamer
   * Verbindung) ohnedies erlebt. Vertrag: `components/PlannerInner.test.tsx`.
   */
  const planSettled = !templateStructurePending && !isLayoutPending && !isEntryPlanPending;

  /**
   * Einstiegsmeldung → Meldungsplatz.
   *
   * Vorher lag „Beispiel geladen: …“ als absolut positionierter Streifen über
   * den Karten, blieb nach einem Vorlagenwechsel stehen und widersprach der
   * Erfolgsmeldung der neuen Vorlage (Ist-Befund 2026-11-10). Jetzt schreibt
   * der Einstieg in DENSELBEN Platz wie jede Aktionsmeldung; eine frische
   * Aktionsmeldung hat Vorrang (`resolvePlannerMessage`), und der Text ist an
   * den aktuellen Plan gebunden (der Hook verwirft ihn beim Leeren).
   */
  const setPlannerMessage = usePlannerStore((state) => state.setPlannerMessage);

  /**
   * Der eine Kanal für Aktionsmeldungen (`planner-action-feedback`) und für
   * „Plan gespeichert“ (`planner-save`).
   *
   * Der Listener stand in `PlannerDashboard` — und das wird in der Handy-Hülle
   * gar nicht gerendert. Auf dem Handy kam deshalb KEINE Aktionsmeldung im
   * Meldungsplatz an (im Browser gemessen 2026-11-10: „Kabel optimieren“
   * feuerte das Ereignis, im Platz stand weiter die Einstiegsmeldung). Die
   * Shell lebt auf beiden Geräteklassen; hier ist der Kanal für beide.
   */
  useEffect(() => {
    let disposed = false;
    const onActionFeedback = (event: Event) => {
      const detail = (
        event as CustomEvent<{ type?: 'success' | 'warning' | 'error' | 'info'; message?: string }>
      ).detail;
      if (!detail?.message) return;
      setPlannerMessage({ type: detail.type ?? 'info', message: detail.message });
    };
    const onSave = () => {
      if (!selectPlannerCapabilities(usePlannerStore.getState()).canSaveLocally) return;
      void (async () => {
        await useProjectLibraryStore.getState().flushActiveProject();
        if (disposed) return;
        const failure = getSaveFailure();
        if (failure) {
          setPlannerMessage({ type: 'error', message: saveFailureNotice(failure) });
          return;
        }
        setPlannerMessage({ type: 'success', message: 'Plan gespeichert (lokal in diesem Browser).' });
      })();
    };
    const onDismissEntry = () => dismissEntryNotice();
    const onOpenWarningCenter = () => {
      if (phoneChrome) {
        setActiveTab('canvas');
        setPhoneView('pruefung');
      }
    };
    window.addEventListener('planner-action-feedback', onActionFeedback);
    window.addEventListener('planner-save', onSave);
    window.addEventListener('planner-dismiss-entry-notice', onDismissEntry);
    window.addEventListener('open-warning-center', onOpenWarningCenter);
    return () => {
      disposed = true;
      window.removeEventListener('planner-action-feedback', onActionFeedback);
      window.removeEventListener('planner-save', onSave);
      window.removeEventListener('planner-dismiss-entry-notice', onDismissEntry);
      window.removeEventListener('open-warning-center', onOpenWarningCenter);
    };
  }, [dismissEntryNotice, phoneChrome, setPlannerMessage]);

  useEffect(() => {
    if (!entryNotice) return;
    setPlannerMessage({
      type: entryNotice.type,
      message: entryNotice.message,
      persistent: true,
    });
  }, [entryNotice, setPlannerMessage]);

  // „Beispiel geladen“ beschreibt den Plan auf der Fläche. Wird er geleert
  // (Assistent, Datei → Neuer Plan), ist die Aussage falsch — sie lag dann
  // als 44-px-Streifen über dem leeren Zustand und verdeckte dessen Text.
  // Fehlermeldungen bleiben stehen, bis sie geschlossen werden.
  useEffect(() => {
    if (!entryNotice || entryNotice.type === 'error') return;
    if (plannerNodeCount === 0 && plannerWaterNodeCount === 0) {
      dismissEntryNotice();
      if (usePlannerStore.getState().plannerMessage?.persistent) {
        setPlannerMessage(null);
      }
    }
  }, [entryNotice, plannerNodeCount, plannerWaterNodeCount, dismissEntryNotice, setPlannerMessage]);

  // „Clear site data“ leert localStorage, während der Plan noch im Speicher
  // der offenen Seite liegt. Ohne diese Wache schreibt der Flush ihn zurück
  // und der Assistent bleibt aus. IndexedDB, Cache und Service Worker halten
  // hier keinen Plan — sie werden beim **nachweisbaren** Leeren mit vergessen.
  // Ein Lesefehler (`'error'`, z. B. blockiertes Storage) ist KEIN Leerstand:
  // er löscht nichts und setzt den Plan nicht zurück (Review-Fund2).
  useEffect(() => {
    let cancelled = false;
    const initial = plannerStorageState();
    let seen = initial === 'present';
    const startLibrary = async () => {
      // Im schreibgeschützten Teilen-Modus (`#plan=...&view=ro`) keine
      // Projektbibliothek-Initialisierung oder Storage-Bereinigung auslösen.
      if (isReadOnlyShareHash(window.location.hash) || usePlannerStore.getState().readOnlyShare) return;
      if (initial === 'empty') await forgetAuxiliaryBrowserStorage();
      if (cancelled) return;
      if (usePlannerStore.getState().readOnlyShare) return;
      await useProjectLibraryStore.getState().initialize();
      if (cancelled) return;
      const { storageMode, fallbackNotice } = useProjectLibraryStore.getState();
      if (storageMode === 'fallback' && fallbackNotice) {
        setPlannerMessage({ type: 'info', message: fallbackNotice, persistent: true });
      }
    };
    void startLibrary();

    const restore = () => {
      seen = false;
      setManualOnboardingOpen(false);
      setHandoffDismissed(false);
      setHandoffMinimized(false);
      useProjectLibraryStore.getState().resetOnSiteDataCleared();
      restoreFirstVisit();
      void forgetAuxiliaryBrowserStorage().then(() => {
        if (!cancelled) void useProjectLibraryStore.getState().initialize();
      });
    };
    const unsubscribe = subscribePlannerStorageCleared(() => restore());
    const timer = window.setInterval(() => {
      const state = plannerStorageState();
      if (state === 'error') return; // Inhalt unbekannt — weder „gelöscht“ noch „vorhanden“.
      if (seen && state === 'empty') restore();
      else seen = state === 'present';
    }, 400);
    return () => {
      cancelled = true;
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [setPlannerMessage]);

  // Auswahl öffnet den Inspector, leere Auswahl schließt ihn — dokumentierte
  // Slide-over-Semantik unterhalb des Andock-Breakpoints. Das Effect hängt an
  // der Auswahl-SIGNATUR, nicht an ihrer Länge (Tausch A→B bleibt offen).
  const selectionSignature = usePlannerStore((state) =>
    [...state.selectedNodes.map((n) => n.id), ...state.selectedEdges.map((e) => e.id)].join('|')
  );
  useEffect(() => {
    setInspectorOpen(selectionSignature !== '');
  }, [selectionSignature, setInspectorOpen]);

  // Fokusmodus: Die Seite dahinter darf nicht scrollen, solange der Planer das
  // Fenster hält (eigenständige Anwendung, kein Dokumentenfluss).
  useEffect(() => {
    if (!focusMode) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [focusMode]);

  const canvasSearchOpenRef = useRef(false);
  const canvasInertRef = useRef(false);
  const kabelplanTriggerRef = useRef<HTMLElement | null>(null);
  const kabelplanTriggerTestIdRef = useRef<string | null>(null);
  const shouldRestoreKabelplanFocusRef = useRef(false);
  const sidebarSlotRef = useRef<HTMLDivElement>(null);
  const inspectorPanelRef = useRef<HTMLElement>(null);
  const catalogTriggerTestIdRef = useRef<string | null>(null);
  const inspectorTriggerTestIdRef = useRef<string | null>(null);
  const tabletInspectorTriggerRef = useRef<HTMLElement | null>(null);
  const phoneChromeRef = useRef(phoneChrome);
  const sheetOpenRef = useRef(false);
  const phoneKabelplanOpenRef = useRef(false);
  const expertOpenRef = useRef(false);

  useEffect(() => {
    const onSearchState = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail;
      canvasSearchOpenRef.current = detail?.open === true;
    };
    window.addEventListener(CANVAS_SEARCH_STATE_EVENT, onSearchState);
    return () => window.removeEventListener(CANVAS_SEARCH_STATE_EVENT, onSearchState);
  }, []);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const hasOpenDialog = () => document.querySelector('[role="dialog"]') !== null;
      const isCanvasShortcutBlocked = () => canvasInertRef.current || hasOpenDialog();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
        if (isCanvasShortcutBlocked()) return;
        event.preventDefault();
        window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
        return;
      }
      // `event.target` kann auch das Document sein (kein fokussiertes Element)
      // — dann gibt es kein `matches`, und der Handler darf trotzdem nicht werfen.
      const target = event.target as HTMLElement | null;
      if (target?.matches?.('input, textarea, select, [contenteditable="true"]')) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'z') {
        if (isCanvasShortcutBlocked()) return;
        if (!selectPlannerCapabilities(usePlannerStore.getState()).canMutatePlan) return;
        event.preventDefault();
        executePlannerEditCommand(event.shiftKey ? 'redo' : 'undo');
      } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'y') {
        if (isCanvasShortcutBlocked()) return;
        if (!selectPlannerCapabilities(usePlannerStore.getState()).canMutatePlan) return;
        event.preventDefault();
        executePlannerEditCommand('redo');
      } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 's') {
        if (isCanvasShortcutBlocked()) return;
        // Der Plan wird ohnehin laufend lokal gespeichert; Ctrl+S bestätigt das
        // nur sichtbar, statt den Browser-Speichern-Dialog zu öffnen.
        event.preventDefault();
        if (!selectPlannerCapabilities(usePlannerStore.getState()).canSaveLocally) return;
        window.dispatchEvent(new CustomEvent('planner-save'));
      } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'd') {
        if (isCanvasShortcutBlocked()) return;
        if (!selectPlannerCapabilities(usePlannerStore.getState()).canEditGraphElements) return;
        event.preventDefault();
        executePlannerEditCommand('duplicate');
      } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'c') {
        if (isCanvasShortcutBlocked()) return;
        if (!selectPlannerCapabilities(usePlannerStore.getState()).canEditGraphElements) return;
        if (window.getSelection()?.toString()) return;
        event.preventDefault();
        executePlannerEditCommand('copy');
      } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'v') {
        if (isCanvasShortcutBlocked()) return;
        if (!selectPlannerCapabilities(usePlannerStore.getState()).canEditGraphElements) return;
        event.preventDefault();
        executePlannerEditCommand('paste');
      } else if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        // Ein offener Dialog (Stückliste, Reset-Rückfrage, Onboarding) hat
        // Vorrang — sonst würden zwei Ebenen gleichzeitig schließen.
        if (hasOpenDialog()) return;
        const state = usePlannerStore.getState();
        if (
          canvasSearchOpenRef.current ||
          state.isCanvasSearchOpen ||
          document.querySelector('[data-testid="canvas-search-bar"]') !== null
        ) {
          event.preventDefault();
          event.stopImmediatePropagation();
          window.dispatchEvent(new CustomEvent(CLOSE_CANVAS_SEARCH_EVENT));
          return;
        }
        if (
          phoneChromeRef.current &&
          (sheetOpenRef.current || phoneKabelplanOpenRef.current || expertOpenRef.current)
        ) {
          // Auf dem Handy übernehmen `usePhoneSheetFocus` (Katalog, Detail,
          // Kabelplan) und `ExpertPanelDrawer` das Escape-Schließen inklusive
          // Fokus-Rückkehr — auch wenn der Fokus in einem Eingabefeld liegt.
          return;
        }
        const kabelplanDrawerEl =
          state.isKabelplanOpen && state.viewMode === 'electric' && state.planView !== 'circuits'
            ? document.querySelector('[data-testid="kabelplan-drawer"]')
            : null;
        if (kabelplanDrawerEl) {
          event.preventDefault();
          const activeEl = document.activeElement;
          const focusWasInsideDrawer = Boolean(
            activeEl instanceof Node && kabelplanDrawerEl.contains(activeEl)
          );
          if (focusWasInsideDrawer) {
            const restored = restoreKabelplanTriggerFocus(kabelplanTriggerRef);
            if (!restored) {
              shouldRestoreKabelplanFocusRef.current = true;
            }
          }
          state.setKabelplanOpen?.(false);
          return;
        }
        if (state.focusMode) {
          state.setFocusMode(false);
          return;
        }
        if (canvasInertRef.current) return;
        // Escape hebt die Auswahl im Store und auf den kontrollierten
        // React-Flow-Elementen zentral auf und schließt den Inspector
        // (Overlay/Drawer auf Mobil/Tablet sowie zugehörige Spalte am Desktop,
        // wenn er ohne Auswahl geöffnet war).
        state.clearSelection();
        state.setInspectorOpen(false);
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        if (isCanvasShortcutBlocked()) return;
        const state = usePlannerStore.getState();
        if (!selectPlannerCapabilities(state).canEditGraphElements) return;
        if (state.selectedNodes.length > 0 || state.selectedEdges.length > 0) {
          event.preventDefault();
          void confirmDeleteSelection();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleMobileAdd = () => {
    // Der Einstiegsstatus ist nur bis zur ersten Bearbeitung nützlich. Er liegt
    // über der Zeichenfläche und könnte sonst einen Anschluss verdecken, der
    // direkt nach dem Hinzufügen per Touch gewählt werden soll. Fehlermeldungen
    // bleiben dagegen stehen, bis sie ausdrücklich geschlossen werden.
    if (entryNotice && entryNotice.type !== 'error') {
      dismissEntryNotice();
    }
    // Handy: Nach dem Hinzufügen öffnet sich das Detail des neuen Bauteils
    // (Spec §6.1, Schritt 2). Der Auswahl-Effekt hat den Inspector bereits
    // geöffnet — hier wird nur die Ebene sichtbar, in der er liegt. Beim
    // anschließenden Wechsel auf „Schaltplan“ soll `placeAtCanvasCenter` /
    // `requestAutoFit` den Ausschnitt halten statt ihn mit einem 115-%-Fokus
    // auf nur das neue Bauteil zu überschreiben.
    if (phoneChrome) {
      skipNextPhoneFocusRef.current = true;
      inspectorTriggerTestIdRef.current = null;
    }
    setActiveTab(phoneChrome ? 'inspector' : 'canvas');
  };

  /**
   * Ist das Expertenblatt offen? Auf dem Handy ist es ein nicht-modales
   * Arbeitsbereichs-Blatt (Spec §7) — die Shell steuert Öffnen und Schließen
   * direkt, damit jeder Fußtab es in einem Tippen schließen kann.
   */
  const [expertOpen, setExpertOpen] = useState(false);

  const closePanels = useCallback(() => setActiveTab('canvas'), []);
  const closePhoneInspector = useCallback(() => {
    setInspectorOpen(false);
    setActiveTab('canvas');
  }, [setInspectorOpen]);
  const closeTabletInspector = useCallback(() => {
    const state = usePlannerStore.getState();
    state.clearSelection();
    state.setInspectorOpen(false);
  }, []);

  /**
   * Handy: Katalog und Detail sind volle Ebenen über der Ansicht.
   *
   * Der Katalog ist der BESTEHENDE (`Sidebar`) — dieselbe Suche, dieselben
   * Kategorien, dieselbe Einfügeposition („am sichtbaren Mittelpunkt“). Er
   * wird nur anders geöffnet: als Blatt über der Ansicht, nicht als Spalte.
   * Nach dem Hinzufügen schließt `handleMobileAdd` das Blatt und die Ansicht
   * „Schaltplan“ zeigt den neuen Knoten dort, wo er eingefügt wurde
   * (Spec §6.1, Schritt 1–3 übernimmt der bestehende Auswahl-Effekt).
   */
  const openPhoneCatalog = () => {
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canUseComponentPalette) return;
    catalogTriggerTestIdRef.current = captureActiveTriggerTestId();
    setExpertOpen(false);
    setActiveTab('sidebar');
    usePlannerStore.getState().setSidebarOpen(true);
  };
  const openPhoneDetail = () => {
    inspectorTriggerTestIdRef.current = captureActiveTriggerTestId();
    setExpertOpen(false);
    setActiveTab('inspector');
    usePlannerStore.getState().setInspectorOpen(true);
  };

  const [edgeEndpointsOpenRequest, setEdgeEndpointsOpenRequest] = useState<EdgeEndpointsOpenRequest | null>(
    null
  );
  const consumeEdgeEndpointsOpenRequest = useCallback((nonce: number) => {
    setEdgeEndpointsOpenRequest((prev) => (prev?.nonce === nonce ? null : prev));
  }, []);

  useEffect(() => {
    let pendingFocusFrame: number | null = null;
    let cancelled = false;
    const cancelPendingFocus = () => {
      if (pendingFocusFrame !== null) {
        window.cancelAnimationFrame(pendingFocusFrame);
        pendingFocusFrame = null;
      }
    };

    const openEdgeEndpoints = (event: Event) => {
      const detail = (event as CustomEvent<{ edgeId?: unknown }>).detail;
      const requestedEdgeId =
        typeof detail?.edgeId === 'string' && detail.edgeId.length > 0 ? detail.edgeId : null;
      inspectorTriggerTestIdRef.current = captureActiveTriggerTestId();
      setExpertOpen(false);
      setActiveTab('inspector');
      setEdgeEndpointsOpenRequest((prev) => ({
        edgeId: requestedEdgeId,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
      usePlannerStore.getState().setInspectorOpen(true);

      cancelPendingFocus();
      const maxFocusAttempts = 120;
      let attempts = 0;
      const tryFocusEndpoint = () => {
        pendingFocusFrame = null;
        if (cancelled || !usePlannerStore.getState().isInspectorOpen) return;
        const select =
          document.getElementById('edge-target-endpoint') ?? document.getElementById('edge-source-endpoint');
        if (select instanceof HTMLElement) {
          select.focus();
          select.scrollIntoView({ block: 'nearest' });
          return;
        }
        attempts += 1;
        if (attempts < maxFocusAttempts) {
          pendingFocusFrame = window.requestAnimationFrame(tryFocusEndpoint);
        }
      };
      pendingFocusFrame = window.requestAnimationFrame(tryFocusEndpoint);
    };
    window.addEventListener('planner-open-edge-endpoints', openEdgeEndpoints);
    return () => {
      cancelled = true;
      cancelPendingFocus();
      window.removeEventListener('planner-open-edge-endpoints', openEdgeEndpoints);
    };
  }, []);

  /**
   * „Bauteile hinzufügen" aus der Schrittleiste (UX-Reset 2026-09).
   *
   * Der Katalog ist je Geräteklasse etwas anderes: Auf dem Handy ein eigener
   * Tab, ab 768 px eine einklappbare Spalte. Beides wird hier bedient, danach
   * geht der Fokus ins Suchfeld — der nächste Schritt ist damit ohne Suchen
   * erreichbar. Der Fokus liegt im Frame danach, weil der Tab-Bereich auf dem
   * Handy erst mit diesem Render sichtbar wird.
   */
  useEffect(() => {
    const openCatalog = () => {
      if (!selectPlannerCapabilities(usePlannerStore.getState()).canUseComponentPalette) return;
      catalogTriggerTestIdRef.current = captureActiveTriggerTestId();
      setExpertOpen(false);
      setActiveTab('sidebar');
      usePlannerStore.getState().setSidebarOpen(true);
      if (!phoneChromeRef.current) {
        window.requestAnimationFrame(() => {
          document.getElementById('component-search')?.focus();
        });
      }
    };
    window.addEventListener('planner-open-catalog', openCatalog);
    return () => window.removeEventListener('planner-open-catalog', openCatalog);
  }, []);

  if (!isInspectorOpen && edgeEndpointsOpenRequest !== null) {
    setEdgeEndpointsOpenRequest(null);
  }

  // Render-Zeit-Abgleich statt setState im Effect (react-hooks/set-state-in-effect):
  // Wenn die aktive Ansicht `canUseComponentPalette` verliert (z. B. Wechsel in
  // Einlinien-, Stromkreise- oder Schreibschutz-Ansicht), Katalogblatt schließen.
  if (activeTab === 'sidebar' && !capabilities.canUseComponentPalette) {
    setActiveTab('canvas');
  }

  const effectiveActiveTab =
    activeTab === 'sidebar' && !capabilities.canUseComponentPalette ? 'canvas' : activeTab;

  // 56 px Kantenlänge – deutlich über den geforderten 44 px Touch-Target.
  /**
   * Eigenschaften-Spalte: auf jeder Geräteklasse dieselbe Box, drei Zustände.
   *
   *  < 768 px  : Blatt über dem Arbeitsbereich (`max-md:absolute inset-0`),
   *              Sichtbarkeit über den Fußleisten-Schalter (`activeTab`).
   *  768–1279  : Slide-over von rechts, 320 px, mit Backdrop (`md:absolute
   *              md:inset-y-0 md:right-0`), verankert im relativen
   *              `planner-workspace`. Dadurch schließt es bündig mit dem
   *              Backdrop unterhalb von Menüleiste, Werkzeugleiste sowie
   *              dynamischen Bannern (`PlannerMessageSlot`, `ReadOnlyShareBanner`)
   *              ab, ohne deren Bedienelemente zu überdecken.
   *  ≥ 1280 px : dritte Spalte; eingeklappt bleibt sie als 0-px-Spalte im
   *              Layout (kein Overlay, kein Schatten), `invisible` nimmt sie
   *              aus der Tastatur-Reihenfolge.
   *
   * `max-md:`-Varianten sind Absicht: Ohne sie würde das mobile `inset-0` auch
   * am Tablet greifen und das Slide-over auf volle Breite ziehen.
   */
  const inspectorClass = [
    'min-h-0 flex-col bg-surface-panel',
    effectiveActiveTab === 'inspector'
      ? 'max-md:absolute max-md:inset-0 max-md:z-sheet max-md:flex'
      : 'max-md:hidden',
    isInspectorOpen
      ? 'md:absolute md:inset-y-0 md:right-0 md:z-sheet md:flex md:w-80 md:flex-none md:border-l md:border-border'
      : 'md:hidden',
    isInspectorOpen
      ? 'xl:static xl:z-auto xl:flex xl:w-[288px] xl:flex-none 2xl:w-[320px]'
      : 'xl:static xl:invisible xl:flex xl:w-0 xl:flex-none xl:overflow-hidden xl:border-l-0',
  ].join(' ');

  const isDarkPlanner = usePlannerDarkMode();

  const activeProjectTitle = useProjectLibraryStore(selectActiveProjectTitle);
  const projectName = activeProjectTitle ?? (viewMode === 'water' ? 'Wasserplan' : 'Elektrikplan');
  const entryMessage = entryNotice ? { type: entryNotice.type, message: entryNotice.message } : null;
  /** Katalog/Detail sind auf dem Handy volle Ebenen (Spec §7) — dann schweigt die Ansicht. */
  const sheetOpen = effectiveActiveTab !== 'canvas';
  const canShowKabelplan =
    Boolean(isKabelplanOpen) && viewMode === 'electric' && !focusMode && planView !== 'circuits';
  const phoneKabelplanOpen = phoneChrome && canShowKabelplan;
  const isTabletOverlayInspector = isOverlayInspector && !phoneChrome && isInspectorOpen;
  const canvasInert =
    (phoneChrome && (phoneView !== 'schaltplan' || sheetOpen || expertOpen || phoneKabelplanOpen)) ||
    isTabletOverlayInspector;
  const prevTabletOverlayInspectorRef = useRef(false);

  useEffect(() => {
    if (phoneChrome || isTabletOverlayInspector) return;
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (inspectorPanelRef.current?.contains(target)) return;
      tabletInspectorTriggerRef.current = target;
      inspectorTriggerTestIdRef.current = target.getAttribute('data-testid');
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, [phoneChrome, isTabletOverlayInspector]);

  useLayoutEffect(() => {
    const wasTabletOpen = prevTabletOverlayInspectorRef.current;
    prevTabletOverlayInspectorRef.current = isTabletOverlayInspector;
    if (isTabletOverlayInspector && !wasTabletOpen) {
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== document.documentElement &&
        !inspectorPanelRef.current?.contains(active)
      ) {
        tabletInspectorTriggerRef.current = active;
        inspectorTriggerTestIdRef.current = active.getAttribute('data-testid');
      }
    }
    phoneChromeRef.current = phoneChrome;
    sheetOpenRef.current = sheetOpen;
    phoneKabelplanOpenRef.current = phoneKabelplanOpen;
    expertOpenRef.current = expertOpen;
    canvasInertRef.current = canvasInert;
  }, [phoneChrome, sheetOpen, phoneKabelplanOpen, expertOpen, canvasInert, isTabletOverlayInspector]);

  usePhoneSheetFocus({
    open: phoneChrome && effectiveActiveTab === 'sidebar',
    sheetRef: sidebarSlotRef,
    initialFocusTarget: '#component-search',
    escapeCapture: false,
    onClose: closePanels,
    returnFocusTo: () => queryElementByTestId(catalogTriggerTestIdRef.current),
  });

  usePhoneSheetFocus({
    open: phoneChrome ? effectiveActiveTab === 'inspector' : isTabletOverlayInspector,
    sheetRef: inspectorPanelRef,
    escapeCapture: false,
    onClose: phoneChrome ? closePhoneInspector : closeTabletInspector,
    returnFocusTo: phoneChrome
      ? () => queryElementByTestId(inspectorTriggerTestIdRef.current)
      : () =>
          tabletInspectorTriggerRef.current?.isConnected
            ? tabletInspectorTriggerRef.current
            : queryElementByTestId(inspectorTriggerTestIdRef.current),
  });

  const prevCanShowKabelplanRef = useRef(canShowKabelplan);

  useEffect(() => {
    const wasOpen = prevCanShowKabelplanRef.current;
    prevCanShowKabelplanRef.current = canShowKabelplan;

    if (canShowKabelplan && !wasOpen) {
      const activeEl = document.activeElement;
      const activeTestId = activeEl instanceof HTMLElement ? activeEl.getAttribute('data-testid') : null;
      if (activeEl instanceof HTMLElement && activeTestId === 'action-kabelplan') {
        kabelplanTriggerRef.current = activeEl;
      } else {
        kabelplanTriggerRef.current = null;
      }
      kabelplanTriggerTestIdRef.current = activeTestId ?? (phoneChrome ? 'action-kabelplan' : null);
      shouldRestoreKabelplanFocusRef.current = false;
      return;
    }

    if (!canShowKabelplan && wasOpen && shouldRestoreKabelplanFocusRef.current) {
      shouldRestoreKabelplanFocusRef.current = false;
      if (!phoneChrome) {
        restoreKabelplanTriggerFocus(kabelplanTriggerRef, kabelplanTriggerTestIdRef.current);
      }
    }
  }, [canShowKabelplan, phoneChrome]);
  const activeDomainList = usePlannerStore((state) => state.activeDomains);
  const toggleDomain = usePlannerStore((state) => state.toggleDomain);
  const activeDomains = useMemo(() => new Set(activeDomainList), [activeDomainList]);
  const canvasPanelId = `${useId()}-canvas-panel`;
  const inspectorHeadingId = `${useId()}-inspector-heading`;
  const [activeCanvasDomainTabId, setActiveCanvasDomainTabId] = useState<string | null>(null);
  const handleActiveCanvasDomainTabIdChange = useCallback((tabId: string | null) => {
    setActiveCanvasDomainTabId(tabId);
  }, []);

  /**
   * Dokument-Sperre: Der Planer IST das Dokument auf `/planer/`, kein Abschnitt
   * einer Seite. `html`/`body` dürfen deshalb nicht mitscrollen — sonst schiebt
   * ein Touch-Drag am Canvas-Rand die gesamte Anwendung samt Werkzeugleiste aus
   * dem Bild (Gummiband-Effekt) und die Scrollposition ist nach dem Schließen
   * eines Panels eine andere als davor. Die Klasse wird nur hier gesetzt und
   * beim Unmount entfernt; alle anderen Routen bleiben unberührt.
   */
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('planner-root-active');
    return () => root.classList.remove('planner-root-active');
  }, []);

  // Frische Übergabe aus einem elektrischen Rechner oder dem Dach-Planer:
  // Einmalig in den Elektrik-Modus wechseln, sobald der Einstieg entschieden
  // ist, Schreibrechte bestehen und kein geteilter Plan den Modus vorgibt.
  // Danach das Ankunfts-Flag konsumieren, damit spätere Reloads oder manuelle
  // Wechsel in den Wassermodus nicht wieder überschrieben werden.
  useEffect(() => {
    if (isEntryPlanPending || !pendingHandoffArrival) return;
    if (!capabilities.canApplySizingHandoff) return;

    const hasSharedHash = typeof window !== 'undefined' && window.location.hash.includes('plan=');
    if (isSharedPlanActive || hasSharedHash) {
      useAppStore.getState().consumeSizingHandoffArrival?.();
      return;
    }

    if (hasPendingHandoff && viewMode !== 'electric') {
      usePlannerStore.getState().setViewMode?.('electric');
    }
    useAppStore.getState().consumeSizingHandoffArrival?.();
  }, [
    capabilities.canApplySizingHandoff,
    hasPendingHandoff,
    isEntryPlanPending,
    isSharedPlanActive,
    pendingHandoffArrival,
    viewMode,
  ]);

  const showSizingHandoff =
    viewMode === 'electric' && capabilities.canApplySizingHandoff && hasPendingHandoff;
  const showWaterHandoffFallback =
    viewMode === 'water' && capabilities.canApplySizingHandoff && hasPendingHandoff;
  const showAnySizingHandoff = showSizingHandoff || showWaterHandoffFallback;

  const pendingHandoffFocusNodeIdsRef = useRef<readonly string[]>([]);

  const resolveSizingHandoffReturnFocus = useCallback(() => {
    const nodeIds = pendingHandoffFocusNodeIdsRef.current;
    pendingHandoffFocusNodeIdsRef.current = [];
    return resolvePreferredNodeFocusTarget(nodeIds);
  }, []);

  const resolveWaterHandoffReturnFocus = useCallback(() => {
    if (typeof document === 'undefined') return null;
    return (
      document.querySelector<HTMLElement>('[data-testid="sizing-handoff-apply"]') ??
      resolvePlannerCanvasFocusTarget()
    );
  }, []);

  const handleSwitchToElectricForHandoff = useCallback(() => {
    const planner = usePlannerStore.getState();
    if (!selectPlannerCapabilities(planner).canApplySizingHandoff) return;
    pendingHandoffFocusNodeIdsRef.current = [];
    planner.setViewMode?.('electric');
    setHandoffMinimized(false);
  }, []);

  const handleApplySizingHandoff = useCallback(
    (options?: ApplySizingHandoffOptions) => {
      const planner = usePlannerStore.getState();
      if (!selectPlannerCapabilities(planner).canApplySizingHandoff) return;
      const result = planner.applySizingHandoff?.(
        sizingHandoff,
        handoffDismissed ? 0 : calculatedSolarWatts,
        options
      );
      useAppStore.getState().clearSizingHandoff?.();
      setHandoffDismissed(true);
      setHandoffMinimized(false);
      pendingHandoffFocusNodeIdsRef.current = result
        ? [...result.updatedNodeIds, ...result.createdNodeIds]
        : [];
      if (!result) return;
      if (result.undersizedMppt.length > 0) {
        const first = result.undersizedMppt[0]!;
        planner.setPlannerMessage?.({
          type: 'error',
          message: `Werte übernommen — Achtung: ${first.label} (${first.ratedAmps} A) ist unterdimensioniert (mind. ${first.requiredAmps} A).`,
        });
      } else if (result.cableSkippedExceedsStandardRange) {
        planner.setPlannerMessage?.({
          type: 'error',
          message:
            'Kabelübergabe übersprungen: Bei der beibehaltenen Spannung überschreitet die Leitung die zulässige Normreihe.',
        });
      } else if (result.appliedCount > 0) {
        const nodeCount = result.updatedNodeIds.length + result.createdNodeIds.length;
        const edgeCount = result.updatedEdgeIds.length;
        const summary =
          nodeCount > 0 && edgeCount > 0
            ? `${nodeCount} Bauteil${nodeCount === 1 ? '' : 'e'} und ${edgeCount} Leitung${edgeCount === 1 ? '' : 'en'}`
            : edgeCount > 0
              ? `${edgeCount} Leitung${edgeCount === 1 ? '' : 'en'}`
              : `${nodeCount} Bauteil${nodeCount === 1 ? '' : 'e'}`;
        const clampedFuse = result.adjustedFuseEdges.find((entry) => entry.clamped);
        if (clampedFuse) {
          planner.setPlannerMessage?.({
            type: 'info',
            message: `${summary} übernommen — Sicherung wurde zum Leitungsschutz von ${clampedFuse.previousFuseSize} A auf ${clampedFuse.nextFuseSize} A begrenzt (Rückgängig verfügbar).`,
          });
        } else {
          planner.setPlannerMessage?.({
            type: 'success',
            message: `${summary} aus der Rechner-Übergabe im Schaltplan übernommen (Rückgängig verfügbar).`,
          });
        }
      } else {
        planner.setPlannerMessage?.({
          type: 'info',
          message: 'Leitungsreferenz aus dem Rechner zur Kenntnis genommen.',
        });
      }
    },
    [calculatedSolarWatts, handoffDismissed, sizingHandoff]
  );

  const handleDismissSizingHandoff = useCallback(() => {
    const planner = usePlannerStore.getState();
    if (!selectPlannerCapabilities(planner).canApplySizingHandoff) return;
    pendingHandoffFocusNodeIdsRef.current = [];
    useAppStore.getState().clearSizingHandoff?.();
    setHandoffDismissed(true);
    setHandoffMinimized(false);
    planner.setPlannerMessage?.({
      type: 'info',
      message: 'Rechner-Übergabe verworfen.',
    });
  }, []);

  const handleMinimizeSizingHandoff = useCallback(() => {
    pendingHandoffFocusNodeIdsRef.current = [];
    setHandoffMinimized(true);
  }, []);

  const showOnboardingWizard =
    capabilities.canOpenOnboarding &&
    (manualOnboardingOpen || (!hasOnboarded && !hasPendingHandoff && !handoffDismissed));

  const handleOnboardingComplete = useCallback(
    (outcome: OnboardingOutcome) => {
      setManualOnboardingOpen(false);
      if (phoneChrome && (outcome === 'custom' || outcome === 'template')) {
        setActiveTab('canvas');
        setPhoneView('schaltplan');
      }
    },
    [phoneChrome]
  );

  return (
    <div
      data-testid="planner-shell"
      data-panel-open={effectiveActiveTab === 'canvas' ? 'false' : 'true'}
      data-active-tab={effectiveActiveTab}
      /* „fertig aufgebaut“ — siehe `planSettled` oben. Kein Anzeigezustand,
         nur die ehrliche Antwort auf die Frage, ob Einstieg und Struktur
         durch sind. */
      data-plan-settled={planSettled ? 'true' : 'false'}
      // Handy-Hülle: Der Arbeitsbereich bleibt montiert, aber die schwebenden
      // Canvas-Griffe gehören zur Desktop-Bedienung und entfallen (CSS).
      {...{ [PHONE_SHELL_ATTRIBUTE]: phoneChrome ? 'true' : 'false' }}
      className={`planner-shell relative flex h-dvh min-h-0 w-full shrink-0 flex-col overflow-hidden bg-background font-sans ${focusMode ? 'planner-shell--focus' : ''} ${isDarkPlanner ? 'dark' : ''}`.trimEnd()}
    >
      {showOnboardingWizard && <DynamicOnboardingWizard onComplete={handleOnboardingComplete} />}
      <ConfirmDialogHost />
      <ProjectImportDialogShell />
      <ProjectLibraryModalShell />
      <SharePlanModalShell />
      <EblRetrofitWizardShell />
      <ShortcutOverlayShell />

      {/*
        Zwei Geräteklassen, ein Baum: Ab `md` (und ohne flaches Fenster) steht
        die bestehende Chrome-Leiste. Darunter übernimmt die Handy-Hülle mit
        eigener Kopfzeile, vier Ansichten und Fußleiste (Spezifikation §5).
        Beide lesen denselben Store; die Grenze ist derselbe Ausdruck wie in
        `PHONE_CHROME_QUERY` — kein zweites Kriterium.
      */}
      {!phoneChrome && (
        <div data-testid="planner-desktop-chrome" className="flex shrink-0 flex-col">
          <PlannerDashboard
            domainPanelId={canvasPanelId}
            onActiveDomainTabIdChange={handleActiveCanvasDomainTabIdChange}
          />
        </div>
      )}
      {phoneChrome && <PlannerPhoneHeader projectName={projectName} />}
      <ReadOnlyShareBanner />

      <div
        data-testid="planner-workspace"
        // `relative`: Bezug für die Blätter auf dem Handy, die Panel-Umschalter
        // und den Fokusmodus-Ausstieg — damit liegt er unterhalb eines
        // sichtbaren Nur-Lese-Banners statt dessen Aktionen zu überdecken.
        className="planner-workspace relative flex min-h-0 min-w-0 flex-1 flex-col md:flex-row"
      >
        {focusMode && (
          <button
            type="button"
            data-testid="focus-mode-exit"
            onClick={() => setFocusMode(false)}
            className="planner-focus-exit cad-btn cad-btn--line min-h-11 min-w-11 justify-center"
            aria-label="Fokusmodus verlassen"
            title="Fokusmodus verlassen"
          >
            <Minimize2 size={18} aria-hidden="true" />
          </button>
        )}
        {/* Kein `w-auto`: die exakte Spaltenbreite (260 px Tablet / 248 px
            Desktop) setzt das einklappbare Panel selbst, damit „eingeklappt“
            auch wirklich 0 px Spaltenbreite bedeutet. */}
        <div
          ref={sidebarSlotRef}
          tabIndex={phoneChrome ? -1 : undefined}
          data-testid="planner-sidebar-slot"
          inert={isTabletOverlayInspector ? true : undefined}
          aria-hidden={isTabletOverlayInspector ? true : undefined}
          className={`min-h-0 w-full flex-1 md:flex md:w-fit md:flex-none ${
            effectiveActiveTab === 'sidebar'
              ? 'max-md:absolute max-md:inset-0 max-md:z-sheet max-md:flex max-md:flex-col'
              : 'hidden md:flex'
          }`}
        >
          <PlannerSidebar onMobileAdd={handleMobileAdd} onCloseMobile={closePanels} />
        </div>

        {/* Zeichenfläche: auf jeder Breite sichtbar und montiert. `isolate`
            hält die schwebenden Canvas-Griffe (Undo/Redo, Expertenschalter,
            z-chrome) in dieser Spalte — sie dürfen nicht über die Blätter des
            Handys zeichnen, die eine Ebene höher liegen. */}
        <div
          data-testid="planner-canvas-column"
          inert={isTabletOverlayInspector ? true : undefined}
          aria-hidden={isTabletOverlayInspector ? true : undefined}
          className="isolate flex min-h-0 min-w-0 flex-1 flex-col xl:min-w-[600px]"
        >
          {/* Werkzeugzone des Handy-Schaltplans: liegt IM Fluss über der
              Fläche (Spec §6.2) und nur in der Ansicht „Schaltplan“ — sonst
              wäre sie hinter Katalog/Detail eine zweite, unsichtbare Leiste.
              Bei offenem Fokusmodus entfällt sie wie Kopf und Fuß. */}
          {phoneChrome && phoneView === 'schaltplan' && !focusMode && !expertOpen && !phoneKabelplanOpen && (
            <PhoneCanvasTools
              onFitView={() => requestFullFit()}
              onOpenDetail={openPhoneDetail}
              activeDomains={activeDomains}
              onToggleDomain={toggleDomain}
              domainPanelId={canvasPanelId}
              onActiveDomainTabIdChange={handleActiveCanvasDomainTabIdChange}
            />
          )}
          {/*
            `inert` + `aria-hidden` gehören auf DIE FLÄCHE, nicht auf den
            Workspace und nicht auf die Shell: Liegt eine Handy-Ansicht ODER
            eine volle Ebene (Katalog, Detail, Fachwissen) darüber, ist die Zeichenfläche
            unsichtbar und nicht bedienbar (Spec §5/§7) — die Ebene selbst bleibt Geschwister dieses Blocks
            und damit anklickbar. (Lag `inert` auf dem Workspace, ignorierte
            der Browser jeden Klick in der Ebene; `pointer-events: none` auf
            `<main>` nahm zusätzlich der ganzen Seite die Klicks — beides im
            Browser gemessen 2026-11-10.)
          */}
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            <div
              id={canvasPanelId}
              role="tabpanel"
              aria-labelledby={activeCanvasDomainTabId ?? undefined}
              aria-label={
                activeCanvasDomainTabId ? undefined : viewMode === 'water' ? 'Wasserplan' : 'Elektrikplan'
              }
              data-testid="planner-canvas-surface"
              className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
              inert={canvasInert ? true : undefined}
              aria-hidden={canvasInert ? true : undefined}
            >
              <React.Suspense fallback={<CanvasSkeleton />}>
                {/* Fehlergrenze: Ein Werfen in einer Node-/Routing-Komponente
                  reißt nicht mehr die ganze Planer-Seite. Der Plan liegt im
                  Store/localStorage und bleibt über Katalog und Export
                  erreichbar. */}
                <ErrorBoundary
                  fallback={(reset) => (
                    <PlannerCrashFallback
                      title="Die Planansicht konnte nicht dargestellt werden."
                      description="Dein Plan ist nicht verloren — sichere die gespeicherten Rohdaten als Backup oder setze den Plan zurück."
                      onRetry={reset}
                    />
                  )}
                >
                  <FlowCanvas />
                </ErrorBoundary>
              </React.Suspense>
            </div>
            {/*
              Handy-Ansichten über der FLÄCHE (Spec §5, §7) — nicht über der
              ganzen Shell: Der Bezug ist dieser relative Block, also bleiben
              Kopfzeile und Fußleiste sichtbar und bedienbar. (Vorher lag die
              Ebene `absolute inset-0` in der Shell und fing die Klicks auf die
              Fußleiste ab — im Browser gemessen 2026-11-10.)
            */}
            {/* Expertenwissen („Hilfe & Fachwissen“ aus „Mehr“): Auf dem Handy
                liegt es als EIGENE EBENE über der Fläche wie Katalog und
                Detail — läge es im `inert`-Block der Fläche, wäre es
                unsichtbar und nicht bedienbar; als Karte in der 346-px-Fläche
                blieb davon 0×0 px (im Browser gemessen 2026-11-10). */}
            <ExpertPanel open={expertOpen} onOpenChange={setExpertOpen} phoneSheet={phoneChrome} />
            {phoneKabelplanOpen && (
              <DynamicKabelplanDrawer
                phoneSheet
                returnFocusRef={kabelplanTriggerRef}
                returnFocusTestIdRef={kabelplanTriggerTestIdRef}
                onSelectRowMobile={() => {
                  setKabelplanOpen?.(false);
                  setPhoneView('schaltplan');
                }}
              />
            )}
            {phoneChrome &&
              !expertOpen &&
              !phoneKabelplanOpen &&
              phoneView !== 'schaltplan' &&
              !sheetOpen && (
                <PlannerPhoneLayer
                  view={phoneView}
                  onSelectView={setPhoneView}
                  onOpenCatalog={openPhoneCatalog}
                  onOpenDetail={openPhoneDetail}
                />
              )}
          </div>

          {/* Synchronisierter Kabelplan-Drawer unterhalb der Zeichenfläche */}
          {!phoneChrome && canShowKabelplan && (
            <DynamicKabelplanDrawer
              returnFocusRef={kabelplanTriggerRef}
              onClose={() => {
                shouldRestoreKabelplanFocusRef.current = true;
              }}
            />
          )}

          {/* Angedockte Rechner-Übergabe im Dokumentfluss über der Statuszeile */}
          {!phoneChrome && showSizingHandoff && (
            <DockedSizingHandoffBar
              variant="docked-desktop"
              handoff={sizingHandoff}
              calculatedSolarWatts={handoffDismissed ? 0 : calculatedSolarWatts}
              onApply={handleApplySizingHandoff}
              onDismiss={handleDismissSizingHandoff}
              resolveReturnFocus={resolveSizingHandoffReturnFocus}
            />
          )}

          {/* Kompakter Wasser-Modus-Hinweis über der Statuszeile bei wartender Elektrik-Übergabe */}
          {!phoneChrome && showWaterHandoffFallback && (
            <WaterHandoffNoticeBar
              variant="docked-desktop"
              handoff={sizingHandoff}
              calculatedSolarWatts={handoffDismissed ? 0 : calculatedSolarWatts}
              pendingCount={pendingHandoffCount}
              onSwitchToElectric={handleSwitchToElectricForHandoff}
              onDismiss={handleDismissSizingHandoff}
              resolveReturnFocus={resolveWaterHandoffReturnFocus}
            />
          )}

          {/* Statuszeile unter der Zeichenfläche: Cursor, Zoom, Raster,
              Prüfstatus — wie in Konstruktionswerkzeugen üblich. In der
              Handy-Hülle gibt es sie nicht: Dort trägt die Werkzeugzone den
              Zoom, der Fuß die Prüfzahl (Spec §5.2). */}
          {!phoneChrome && <PlannerStatusBar />}
        </div>

        {/* Backdrop nur im Slide-over-Bereich (768–1279 px). Ab 1280 px ist der
            Inspector eine normale Spalte und darf den Canvas nicht abdecken. */}
        {isInspectorOpen && (
          // Reine Zeiger-Affordanz: `aria-hidden`, damit Screenreader nicht
          // zwei gleichnamige „Schließen“-Elemente ansagen. Der barrierefreie
          // Weg sind der Schließen-Knopf im Panel und die Escape-Taste.
          <div
            data-testid="inspector-backdrop"
            aria-hidden="true"
            onClick={() => setInspectorOpen(false)}
            className="absolute inset-0 z-chrome hidden bg-ink/25 md:block xl:hidden"
          />
        )}

        <aside
          ref={inspectorPanelRef}
          id="inspector-panel"
          data-testid="inspector-panel"
          role={isTabletOverlayInspector ? 'dialog' : undefined}
          aria-modal={isTabletOverlayInspector ? true : undefined}
          tabIndex={phoneChrome || isTabletOverlayInspector ? -1 : undefined}
          className={inspectorClass}
          aria-labelledby={isOverlayInspector ? inspectorHeadingId : undefined}
          aria-label={isOverlayInspector ? undefined : 'Eigenschaften'}
        >
          {/* Kopfzeile des Overlays — auf dem Handy (Blatt) und am Tablet
              (Slide-over) derselbe Weg nach draußen. Am Desktop gehört sie zur
              Spalte und entfällt (`xl:hidden`). */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2 xl:hidden">
            <div className="flex min-w-0 items-center gap-2">
              <h2 id={inspectorHeadingId} className="panel-title">
                Eigenschaften
              </h2>
              {isOverlayInspector && capabilities.isReadOnly && (
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground"
                  data-testid="inspector-readonly-badge"
                >
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  Schreibgeschützt
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setInspectorOpen(false);
                closePanels();
              }}
              className="cad-btn h-11 w-11 justify-center"
              aria-label="Eigenschaften schließen"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <PlannerInspector
            hideHeader={isOverlayInspector}
            edgeEndpointsOpenRequest={edgeEndpointsOpenRequest}
            onConsumeEdgeEndpointsOpenRequest={consumeEdgeEndpointsOpenRequest}
          />
        </aside>
      </div>

      {/*
        Handy-Ansichten über der Fläche (Spec §6). Die Zeichenfläche bleibt
        darunter montiert und gemessen; sie wird `inert`, solange eine andere
        Ansicht sichtbar ist — genau eine Ebene ist bedienbar. „Schaltplan“
        braucht keine eigene Ansicht: Dort IST die Fläche die Ansicht.
      */}
      {/* Auf dem Schaltplan ist die Fläche selbst die Ansicht — der
          Meldungsplatz steht dann im Fluss darunter, nicht in einer Ebene
          darüber (Spec §5.3). */}
      {/* Genau EIN Meldungsplatz, immer in der Hülle: Auf dem Schaltplan
          zwischen Fläche und Fußleiste, unter den anderen Ansichten unter der
          Ansicht — in beiden Fällen schiebt er den Inhalt nach oben, statt ihn
          zu überdecken (Spec §5.3). Vorher lag er zusätzlich im Layer, und
          nach dem Schließen eines Blattes fehlte er in der Hülle. */}
      {phoneChrome && showSizingHandoff && !handoffMinimized && (
        <DockedSizingHandoffBar
          variant="docked-mobile"
          handoff={sizingHandoff}
          calculatedSolarWatts={handoffDismissed ? 0 : calculatedSolarWatts}
          onApply={handleApplySizingHandoff}
          onDismiss={handleDismissSizingHandoff}
          onMinimize={handleMinimizeSizingHandoff}
          resolveReturnFocus={resolveSizingHandoffReturnFocus}
        />
      )}

      {phoneChrome && showWaterHandoffFallback && !handoffMinimized && (
        <WaterHandoffNoticeBar
          variant="docked-mobile"
          handoff={sizingHandoff}
          calculatedSolarWatts={handoffDismissed ? 0 : calculatedSolarWatts}
          pendingCount={pendingHandoffCount}
          onSwitchToElectric={handleSwitchToElectricForHandoff}
          onDismiss={handleDismissSizingHandoff}
          onMinimize={handleMinimizeSizingHandoff}
          resolveReturnFocus={resolveWaterHandoffReturnFocus}
        />
      )}

      {phoneChrome && <PlannerPhoneMessageBar entryMessage={entryMessage} />}

      {phoneChrome && (
        <PlannerPhoneNav
          activeView={phoneView}
          pendingHandoffCount={showAnySizingHandoff && handoffMinimized ? pendingHandoffCount : 0}
          // Ein Fußziel schließt offene Blätter (Katalog/Detail): Danach ist
          // genau die gewählte Ansicht sichtbar (Spec §7, „eine Ebene“).
          onSelectView={(view) => {
            closePanels();
            setExpertOpen(false);
            setKabelplanOpen?.(false);
            setPhoneView(view);
            if (view === 'schaltplan' && handoffMinimized) {
              setHandoffMinimized(false);
            }
          }}
        />
      )}
    </div>
  );
}
