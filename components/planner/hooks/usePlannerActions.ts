'use client';

import { type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Cable,
  Camera,
  Check,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Cpu,
  FileCode2,
  Frame,
  Grid3x3,
  Info,
  Keyboard,
  LayoutGrid,
  ListTree,
  Maximize2,
  Network,
  Package,
  PanelRight,
  PlugZap,
  Plus,
  FolderOpen,
  Redo2,
  Route,
  Ruler,
  Save,
  ScanSearch,
  Search,
  Share2,
  LayoutTemplate,
  Sun,
  Snowflake,
  Trash2,
  Undo2,
  Zap,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { track } from '@/components/analytics/Analytics';
import { usePlannerStore } from '../../../store/usePlannerStore';
import {
  PLANNER_DISABLED_COPY,
  resolvePlannerDisabledReasons,
  selectDomainCapabilities,
  selectPlannerCapabilities,
  selectPlannerContentCapabilities,
  type PlannerCapabilities,
  type PlannerDisabledReasons,
  type PlannerDomainCapabilities,
} from '../../../store/plannerCapabilities';
import { useAppStore } from '../../../lib/store';
import type { LayoutV2Outcome, PlannerFlowNode, PlannerWaterEdge } from '../../../store/slices/types';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import { autoWireFeedbackFor } from '../utils/guidedSteps';
import { CLOSE_CANVAS_SEARCH_EVENT, OPEN_CANVAS_SEARCH_EVENT } from '../utils/canvasSearch';
import { confirmDeleteSelection, executePlannerEditCommand } from '../utils/editCommands';
import { openEblRetrofitWizard, requestBomModalOpen, requestShareModalOpen } from '../utils/modalEvents';
import { requestConfirm } from '../../ui/ConfirmDialog';
import { requestProjectImportChoice } from '../../ui/projectImportEvents';
import { useOptimizeRoutingCommand } from '../ui/optimizeRoutingCommand';
import { downloadTextFile, pickTextFile } from '../utils/fileIO';
import { extractUsedCustomPresets, loadCustomPresets } from '../../../lib/domain/customPresets';
import { mergeCustomPresetsIntoLibrary } from '../../sidebar/useCustomPresets';
import { parsePlannerProject, projectFileName, serializePlannerProject } from '../../../store/projectFile';
import { deriveImportProjectTitle } from '../../../store/projectLibraryDb';
import { useProjectLibraryStore } from '../../../store/useProjectLibraryStore';
import { isStarterPlan, PLANNER_TEMPLATES } from '../templates';
import { isPresentationOnlyNode } from '../../edges/utils/routableNodes';
import { ALIGN_ACTIONS, DISTRIBUTE_ACTIONS } from '../ui/SelectionArrangeBar';
import type { ValidationWarning } from './useLiveValidation';
import { usePlannerFindingCounts } from './usePlannerValidation';
import { requestAutoFit, requestFullFit } from '../../../lib/planner/viewportIntent';

/**
 * Werkzeug-/Menü-Modell des Planers.
 *
 * Warum ein eigenes Modul: Menüleiste, Werkzeugleiste und `⋯`-Überlauf zeigen
 * dieselben Aktionen. Zwei Implementierungen derselben Aktion wären zwei
 * Gelegenheiten, sie unterschiedlich zu verdrahten — hier gibt es EINE
 * Beschreibung, die alle drei Zugänge rendern (klassische Anwendungsstruktur:
 * primäre Aktionen sichtbar, sekundäre im Menü).
 */

export interface PlannerMenuAction {
  /** `data-testid` für Tests und E2E-Vertrag (nur wo vereinbart). */
  testId?: string;
  label: string;
  /** Tastenkürzel als reine Anzeige — ausgeführt wird es von den echten Handlern. */
  hint?: string;
  /** Optionaler Tooltip (z. B. Begründung für deaktivierte Einträge). */
  title?: string;
  icon: ComponentType<{ className?: string }>;
  run: () => void;
  disabled?: boolean;
  /** Geschalteter Zustand (Ansicht/Werkzeug) — wird als Häkchen gezeigt. */
  checked?: boolean;
  /** Destruktive Aktion: roter Text nur dort, wo etwas gelöscht wird. */
  danger?: boolean;
}

export interface PlannerMenuGroup {
  label?: string;
  items: PlannerMenuAction[];
}

export type PlannerMenuId = 'datei' | 'bearbeiten' | 'ansicht' | 'werkzeuge' | 'planung' | 'hilfe';

export interface PlannerMenus {
  datei: PlannerMenuGroup[];
  bearbeiten: PlannerMenuGroup[];
  ansicht: PlannerMenuGroup[];
  werkzeuge: PlannerMenuGroup[];
  planung: PlannerMenuGroup[];
  hilfe: PlannerMenuGroup[];
}

export type PlannerBusy = 'export' | 'wire' | 'layout' | 'layoutV2' | 'check' | null;

export interface PlannerAutomationHints {
  autoWire: string;
  layoutV2: string;
  optimizeRouting: string;
  gridLayout: string;
}

/**
 * Modusabhängige Hinweistexte für Automatik-Einträge.
 *
 * Geteilt zwischen Desktop (`menus.werkzeuge` / Überlauf) und Mobil
 * (`PhoneMoreView`), damit gesperrte Einträge im Schreibschutz, Wasserplan,
 * Einlinien- und Stromkreise-Ansicht sowie im Leerplan identische Hinweise zeigen.
 */
export function getAutomationHints({
  readOnlyShare = false,
  domainCapabilities,
  isSingleLineView,
  isCircuitsView,
  hasActiveNodes = true,
  hasRoutableEdges = true,
  busy = null,
}: {
  readOnlyShare?: boolean;
  domainCapabilities: PlannerDomainCapabilities;
  isSingleLineView: boolean;
  isCircuitsView: boolean;
  hasActiveNodes?: boolean;
  hasRoutableEdges?: boolean;
  busy?: PlannerBusy;
}): PlannerAutomationHints {
  const reasons = resolvePlannerDisabledReasons({
    readOnlyShare,
    viewMode: domainCapabilities.viewMode,
    planView: isCircuitsView ? 'circuits' : isSingleLineView ? 'single-line' : 'detail',
    hasActiveNodes,
    hasRoutableEdges,
    busy,
  });
  return {
    autoWire: reasons.autoWireHint ?? 'Übernahme erst nach Bestätigung',
    layoutV2: reasons.layoutHint ?? 'Leitungen bleiben, wie sie sind',
    optimizeRouting: reasons.optimizeRoutingHint ?? 'Geräte bleiben stehen',
    gridLayout: reasons.layoutHint ?? 'einfache Raster-Ordnung',
  };
}

export interface PlannerActions {
  /** Zentraler Fähigkeitsvertrag für Desktop- und Mobil-Oberflächen. */
  capabilities: PlannerCapabilities;
  /** Domänen-Fähigkeitsvertrag (Elektrik vs. Wasser) für Desktop- und Mobil-Oberflächen. */
  domainCapabilities: PlannerDomainCapabilities;
  /** Aufgelöste deutsche Sperrbegründungen für alle deaktivierten Bedienelemente. */
  disabledReasons: PlannerDisabledReasons;
  /** Aktive Einlinien-Ansicht im Elektrikplan. */
  isSingleLineView: boolean;
  /** Aktive Stromkreise-Ansicht im Elektrikplan. */
  isCircuitsView: boolean;
  /** Modusabhängige Hinweistexte für Automatik-Einträge (Desktop-Menü & Mobil-Mehr). */
  automationHints: PlannerAutomationHints;
  menus: PlannerMenus;
  /** Sekundäre Aktionen für den `⋯`-Überlauf der Werkzeugleiste (gleiche Quelle). */
  overflow: PlannerMenuGroup[];
  busy: PlannerBusy;
  runAutoWire: () => void;
  runLayoutV2: () => Promise<void>;
  runCheck: () => void;
  exportImage: () => Promise<void>;
  exportSvg: () => Promise<void>;
  exportPinterest: () => Promise<void>;
  /** Kopiert den teilbaren Plan-Link (`#plan=…`) in die Zwischenablage. */
  sharePlan: () => Promise<void>;
  /** Lädt eine der drei Vorlagen (mit Rückfrage bei eigenem Plan). */
  loadTemplate: (templateId: string) => void;
  /** Öffnet den geführten EBL-Umrüstungs-Assistenten (nur im bearbeitbaren Elektrikplan). */
  openEblWizard: () => void;
  saveProject: () => void;
  openProject: () => Promise<void>;
  openBom: () => void;
  toggleKabelplan: () => void;
  kabelplanDisabled: boolean;
  openWarnings: () => void;
  /** Kabelwege optimieren — dieselbe Sperrbedingung wie der Menüeintrag. */
  runOptimizeRouting: () => void;
  exportDisabled: boolean;
  autoWireDisabled: boolean;
  /** Busy-aware Sperrzustand für Export-Menüeinträge (Desktop-Menü & Mobil-Mehr). */
  exportMenuDisabled: boolean;
  /** Busy-aware Sperrzustand für Auto-Wire-Menüeinträge (Desktop-Menü & Mobil-Mehr). */
  autoWireMenuDisabled: boolean;
  /** Busy-aware Sperrzustand für Layout-Menüeinträge (Desktop-Menü & Mobil-Mehr). */
  layoutMenuDisabled: boolean;
  /** Busy-aware Sperrzustand für Kabeloptimierungs-Menüeinträge (Desktop-Menü & Mobil-Mehr). */
  optimizeRoutingMenuDisabled: boolean;
  layoutDisabled: boolean;
  optimizeRoutingDisabled: boolean;
  /** „Am Raster ausrichten“ (bestehender `onLayout`, ohne ELK). */
  runGridLayout: () => void;
  copySelected: () => void;
  pasteClipboard: () => void;
  duplicateSelected: () => void;
  copyDisabled: boolean;
  pasteDisabled: boolean;
  duplicateDisabled: boolean;
  openShortcuts: () => void;
  openCatalog: () => void;
  openSearch: () => void;
  toggleSearch: () => void;
  requestReset: () => void;
}

export interface UsePlannerActionsOptions {
  warnings: ValidationWarning[];
  onFeedback: (feedback: { type: 'success' | 'error' | 'info'; message: string } | null) => void;
  onRequestReset: () => void;
}

/** Tastaturkürzel des Planers — EINE Liste für Werkzeugleiste, Überlauf und Hilfe. */
export const PLANNER_SHORTCUTS: ReadonlyArray<{ keys: string; label: string }> = [
  { keys: 'Strg + Z', label: 'Rückgängig' },
  { keys: 'Strg + Y / Strg + Shift + Z', label: 'Wiederholen' },
  { keys: 'Strg + D', label: 'Ausgewähltes Bauteil duplizieren' },
  { keys: 'Strg + C', label: 'Ausgewähltes Bauteil kopieren' },
  { keys: 'Strg + V', label: 'Kopiertes Bauteil einfügen' },
  { keys: 'Strg + F', label: 'Im Plan suchen' },
  { keys: 'Strg + S', label: 'Speichern bestätigen (automatisch lokal)' },
  { keys: 'Eingabe / Leertaste', label: 'Bauteil oder Leitung auswählen' },
  { keys: 'Eingabe am Anschluss', label: 'Verbindung beginnen oder abschließen' },
  { keys: 'Pfeiltasten', label: 'Ausgewähltes Bauteil verschieben' },
  { keys: 'Shift + Pfeiltasten', label: 'Bauteil in größeren Schritten verschieben' },
  { keys: 'Entf / Backspace', label: 'Löschbestätigung öffnen' },
  { keys: 'Esc', label: 'Auswahl aufheben / Dialog schließen' },
  { keys: 'Strg + /', label: 'Tastaturkürzel-Übersicht' },
];

/**
 * Prüft, ob ein Tastaturereignis die Tastaturkürzel-Übersicht umschalten soll.
 * Verlangt Strg oder Cmd (ohne Alt) zusammen mit `/` oder `?`, damit
 * Einzelzeichen-Kürzel nicht gegen WCAG 2.2 SC 2.1.4 verstoßen und sowohl
 * QWERTZ (`Strg + Shift + 7` -> `/`) als auch macOS (`Cmd + /`) zuverlässig funktionieren.
 */
export function isShortcutOverlayToggleEvent(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>
): boolean {
  return (event.ctrlKey || event.metaKey) && !event.altKey && (event.key === '/' || event.key === '?');
}

/**
 * Öffnet Ereignisse, die nur der Canvas beantworten kann (Fit, Katalogfokus)
 * bzw. nur das Shell-Layout (Vollbild). Als Custom Events, weil die Auslöser in
 * der Chrome-Leiste und die Wirkung im Canvas bzw. in `PlannerInner` liegt.
 */
export function dispatchPlannerEvent(name: string, detail?: unknown) {
  window.dispatchEvent(new CustomEvent(name, detail === undefined ? undefined : { detail }));
}

/** Nach einem Planwechsel die Gesamtansicht zeigen — leicht verzögert, damit der neue Graph schon liegt. */
function fitViewAfterEntry() {
  requestAutoFit({ delayMs: 50 });
}

export function usePlannerActions({
  warnings,
  onFeedback,
  onRequestReset,
}: UsePlannerActionsOptions): PlannerActions {
  const [busy, setBusy] = useState<PlannerBusy>(null);
  const {
    canUndo,
    canRedo,
    hasSelectedNodes,
    selectedArrangeableCount,
    hasSelection,
    canPaste,
    alignSelectedNodes,
    distributeSelectedNodes,
    autoWireSystem,
    onLayout,
    onLayoutV2,
    viewMode,
    setViewMode,
    planView,
    season,
    setSeason,
    detailLevel,
    setDetailLevel,
    trunkMode,
    setTrunkMode,
    backboneGrouping,
    setBackboneGrouping,
    isSidebarOpen,
    setSidebarOpen,
    isInspectorOpen,
    setInspectorOpen,
    isKabelplanOpen,
    setKabelplanOpen,
    storeToggleKabelplan,
    setPlanView,
    lastCanvasView,
    focusMode,
    setFocusMode,
  } = usePlannerStore(
    // `useShallow`: Der Selektor baut hier ein Objekt aus vielen Feldern. Ohne
    // Vergleich wäre jeder Render ein „neuer" Schnappschuss und React drehte in
    // eine Update-Schleife (Maximum update depth exceeded).
    useShallow((state) => {
      const domainNodes = state.viewMode === 'water' ? (state.waterNodes ?? []) : (state.nodes ?? []);
      const selectedIds = new Set((state.selectedNodes ?? []).map((node) => node.id));
      const selectedArrangeableCount = domainNodes.filter(
        (node) => selectedIds.has(node.id) && !isPresentationOnlyNode(node)
      ).length;
      const hasSelectedNodes = selectedArrangeableCount > 0;
      const hasSelection = (state.selectedNodes?.length ?? 0) > 0 || (state.selectedEdges?.length ?? 0) > 0;
      const canPaste =
        (state.clipboardNodes?.length ?? 0) > 0 &&
        (state.clipboardDomain === null ||
          state.clipboardDomain === undefined ||
          state.clipboardDomain === state.viewMode);
      return {
        canUndo: state.canUndo,
        canRedo: state.canRedo,
        hasSelectedNodes,
        selectedArrangeableCount,
        hasSelection,
        canPaste,
        alignSelectedNodes: state.alignSelectedNodes,
        distributeSelectedNodes: state.distributeSelectedNodes,
        autoWireSystem: state.autoWireSystem,
        onLayout: state.onLayout,
        onLayoutV2: state.onLayoutV2,
        viewMode: state.viewMode,
        setViewMode: state.setViewMode,
        planView: state.planView ?? 'detail',
        season: state.season,
        setSeason: state.setSeason,
        detailLevel: state.detailLevel,
        setDetailLevel: state.setDetailLevel,
        trunkMode: state.trunkMode,
        setTrunkMode: state.setTrunkMode,
        backboneGrouping: state.backboneGrouping,
        setBackboneGrouping: state.setBackboneGrouping,
        isSidebarOpen: state.isSidebarOpen,
        setSidebarOpen: state.setSidebarOpen,
        isInspectorOpen: state.isInspectorOpen,
        setInspectorOpen: state.setInspectorOpen,
        isKabelplanOpen: state.isKabelplanOpen ?? false,
        setKabelplanOpen: state.setKabelplanOpen,
        storeToggleKabelplan: state.toggleKabelplan,
        setPlanView: state.setPlanView,
        lastCanvasView: state.lastCanvasView ?? 'detail',
        focusMode: state.focusMode,
        setFocusMode: state.setFocusMode,
      };
    })
  );
  const capabilities = usePlannerStore(selectPlannerCapabilities);
  const domainCapabilities = usePlannerStore(selectDomainCapabilities);
  const contentCapabilities = usePlannerStore(selectPlannerContentCapabilities);
  const isSingleLineView = viewMode === 'electric' && planView === 'single-line';
  const isCircuitsView = viewMode === 'electric' && planView === 'circuits';
  const disabledReasons = useMemo(
    () =>
      resolvePlannerDisabledReasons({
        readOnlyShare: capabilities.isReadOnly,
        viewMode,
        planView,
        hasActiveNodes: contentCapabilities.hasActiveNodes,
        hasRoutableEdges: contentCapabilities.hasRoutableEdges,
        busy,
        canUndo,
        canRedo,
        hasSelectedNodes,
        hasSelection,
        canPaste,
        selectedArrangeableCount,
      }),
    [
      busy,
      canPaste,
      canRedo,
      canUndo,
      capabilities.isReadOnly,
      contentCapabilities.hasActiveNodes,
      contentCapabilities.hasRoutableEdges,
      hasSelectedNodes,
      hasSelection,
      planView,
      selectedArrangeableCount,
      viewMode,
    ]
  );
  const automationHints = useMemo(
    () =>
      getAutomationHints({
        readOnlyShare: capabilities.isReadOnly,
        domainCapabilities,
        isSingleLineView,
        isCircuitsView,
        hasActiveNodes: contentCapabilities.hasActiveNodes,
        hasRoutableEdges: contentCapabilities.hasRoutableEdges,
        busy,
      }),
    [
      busy,
      capabilities.isReadOnly,
      contentCapabilities.hasActiveNodes,
      contentCapabilities.hasRoutableEdges,
      domainCapabilities,
      isCircuitsView,
      isSingleLineView,
    ]
  );
  const setHasOnboarded = useAppStore((state) => state.setHasOnboarded);
  const busyTimer = useRef<number | null>(null);
  const busyRef = useRef<PlannerBusy>(null);
  const layoutV2RunIdRef = useRef(0);
  const exportInFlightRef = useRef(false);
  const setBusyState = useCallback((next: PlannerBusy) => {
    busyRef.current = next;
    setBusy(next);
  }, []);
  const findingCounts = usePlannerFindingCounts({
    warnings,
    includeRouting: viewMode !== 'water',
  });

  useEffect(
    () => () => {
      if (busyTimer.current !== null) window.clearTimeout(busyTimer.current);
    },
    []
  );

  // Ein langlebiger Listener statt einer Registrierung pro Vorschau: Wird ein
  // Vorschlag abgebrochen, bleibt kein veralteter Erfolgs-Handler zurück.
  useEffect(() => {
    const onApplied = () => onFeedback(autoWireFeedbackFor(usePlannerStore.getState().nodes));
    window.addEventListener('planner-auto-wired', onApplied);
    return () => window.removeEventListener('planner-auto-wired', onApplied);
  }, [onFeedback]);

  /**
   * Kurze Rückmeldung am Werkzeugknopf (150–350 ms). Kein Dauer-Spinner: Die
   * Aktion selbst ist synchron, die Anzeige soll nur die Aufnahme bestätigen.
   */
  const flashBusy = useCallback(
    (state: Exclude<PlannerBusy, null>, ms = 320) => {
      setBusyState(state);
      if (busyTimer.current !== null) window.clearTimeout(busyTimer.current);
      busyTimer.current = window.setTimeout(() => {
        busyTimer.current = null;
        if (busyRef.current === state) {
          setBusyState(null);
        }
      }, ms);
    },
    [setBusyState]
  );

  const runAutoWire = useCallback(() => {
    if (busyRef.current !== null || busy !== null) return;
    const current = usePlannerStore.getState();
    if (!selectPlannerCapabilities(current).canEditDetailTopology) return;
    // N1 (Nachtest): Im Wasserplan erklärt die Aktion sich, statt einen
    // Elektro-Vorschlag zu öffnen. Der Store-Guard in `previewAutoWire`
    // bleibt die harte Grenze; hier kommt nur die sichtbare Rückmeldung.
    if (current.viewMode === 'water') {
      onFeedback({
        type: 'info',
        message:
          'Automatisch verbinden gibt es nur für den Elektrikplan. Im Wasserplan verbindest du von Hand (Anschluss antippen). Der Elektroplan wurde nicht verändert.',
      });
      return;
    }
    flashBusy('wire');
    autoWireSystem();
    const after = usePlannerStore.getState();
    if (!after.autoWirePreview && after.nodes.length > 0) {
      const hasBattery = after.nodes.some((node) => node.type === 'battery');
      const incompleteError = after.plannerErrors?.find((err) => err.code === 'PLAN_INCOMPLETE');
      if (incompleteError || !hasBattery) {
        onFeedback({
          type: 'info',
          message:
            incompleteError?.message ??
            'Bitte zuerst eine Batterie platzieren, bevor Komponenten verbunden werden.',
        });
      }
    }
  }, [autoWireSystem, busy, flashBusy, onFeedback]);

  const runLayoutV2 = useCallback(async () => {
    if (busyRef.current !== null) return;
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canRunAutoLayout) return;
    const runId = ++layoutV2RunIdRef.current;
    setBusyState('layoutV2');
    try {
      let outcome: LayoutV2Outcome;
      try {
        outcome = await onLayoutV2();
      } catch {
        outcome = { applied: false, reason: 'error' };
      }
      if (outcome.applied) {
        // B-15 (QA): Nach dem Anordnen die Gesamtansicht neu einpassen. Der Einpass
        // kommt aus dem Store (`onLayoutV2` → requestAutoFit, genau einmal); hier
        // wird bewusst kein zweiter Auftrag geplant (AP-2).
        onFeedback({
          type: outcome.engine === 'elk' ? 'success' : 'info',
          message:
            outcome.engine === 'elk'
              ? 'Anordnung angepasst. Rückgängig ist möglich.'
              : 'Anordnung war nicht rechtzeitig fertig — stattdessen am Raster ausgerichtet. Rückgängig ist möglich.',
        });
      } else if (outcome.reason === 'empty') {
        onFeedback({ type: 'info', message: 'Keine Bauteile zum Anordnen im Plan.' });
      } else if (outcome.reason === 'error') {
        onFeedback({
          type: 'error',
          message: 'Automatische Anordnung fehlgeschlagen — der Plan konnte nicht neu geordnet werden.',
        });
      }
    } finally {
      if (layoutV2RunIdRef.current === runId && busyRef.current === 'layoutV2') {
        setBusyState(null);
      }
    }
  }, [onLayoutV2, onFeedback, setBusyState]);

  /**
   * EIN Handler für „Prüfung“ (Spezifikation §16.2).
   *
   * Vorher öffnete `runCheck` den Bericht nur bei Befunden, `openWarnings`
   * immer — zwei Einstiege mit ähnlichem, aber unterschiedlichem Verhalten.
   * Genau die Zahl der Live-Befunde ist der aktuelle Stand; der Bericht öffnet
   * bei jedem Aufruf, weil der Nutzer genau das verlangt hat. Ohne Befunde
   * bleibt die Bestätigung im Meldungsplatz, ohne ein leeres Blatt zu öffnen.
   */
  const runCheck = useCallback(() => {
    flashBusy('check');
    if (findingCounts.combinedTotal > 0) {
      dispatchPlannerEvent('open-warning-center');
      return;
    }
    onFeedback({ type: 'success', message: 'Prüfung abgeschlossen: aktuell keine Hinweise.' });
  }, [findingCounts.combinedTotal, flashBusy, onFeedback]);

  const openBom = useCallback(() => requestBomModalOpen(), []);
  const openWarnings = runCheck;
  const openShortcuts = useCallback(() => dispatchPlannerEvent('open-shortcut-overlay'), []);
  const runGridLayout = useCallback(() => {
    if (busyRef.current !== null) return;
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canRunAutoLayout) return;
    flashBusy('layout');
    onLayout();
  }, [flashBusy, onLayout]);

  const toggleBackboneGrouping = useCallback(() => {
    const state = usePlannerStore.getState();
    if (!selectPlannerCapabilities(state).canToggleBackboneGrouping) return;
    setBackboneGrouping(!state.backboneGrouping);
  }, [setBackboneGrouping]);

  const openCatalog = useCallback(() => {
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canUseComponentPalette) return;
    dispatchPlannerEvent('planner-open-catalog');
  }, []);
  const requestReset = useCallback(() => {
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canResetPlan) return;
    onRequestReset();
  }, [onRequestReset]);
  const openOnboarding = useCallback(() => {
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canOpenOnboarding) return;
    setHasOnboarded(false);
    dispatchPlannerEvent('planner-open-onboarding');
  }, [setHasOnboarded]);
  const confirmLocalSave = useCallback(() => {
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canSaveLocally) return;
    dispatchPlannerEvent('planner-save');
  }, []);

  const exportImage = useCallback(async () => {
    const current = usePlannerStore.getState();
    if (current.viewMode === 'electric' && current.planView === 'circuits') {
      onFeedback({ type: 'info', message: PLANNER_DISABLED_COPY.exportCircuitsReason });
      return;
    }
    if (exportInFlightRef.current) return;
    exportInFlightRef.current = true;
    setBusyState('export');
    try {
      const { exportPlanImage } = await import('../utils/exportPlanImage');
      const result = await exportPlanImage();
      onFeedback(result);
    } finally {
      exportInFlightRef.current = false;
      if (busyRef.current === 'export') {
        setBusyState(null);
      }
    }
  }, [onFeedback, setBusyState]);

  const exportSvg = useCallback(async () => {
    const current = usePlannerStore.getState();
    if (current.viewMode === 'electric' && current.planView === 'circuits') {
      onFeedback({ type: 'info', message: PLANNER_DISABLED_COPY.exportCircuitsReason });
      return;
    }
    if (exportInFlightRef.current) return;
    exportInFlightRef.current = true;
    setBusyState('export');
    try {
      const { exportPlanImage } = await import('../utils/exportPlanImage');
      const result = await exportPlanImage('svg');
      onFeedback(result);
    } finally {
      exportInFlightRef.current = false;
      if (busyRef.current === 'export') {
        setBusyState(null);
      }
    }
  }, [onFeedback, setBusyState]);

  const exportPinterest = useCallback(async () => {
    const current = usePlannerStore.getState();
    if (current.viewMode === 'electric' && current.planView === 'circuits') {
      onFeedback({ type: 'info', message: PLANNER_DISABLED_COPY.exportCircuitsReason });
      return;
    }
    if (exportInFlightRef.current) return;
    exportInFlightRef.current = true;
    setBusyState('export');
    try {
      const { exportPlanImage } = await import('../utils/exportPlanImage');
      const result = await exportPlanImage('pinterest');
      onFeedback(result);
    } finally {
      exportInFlightRef.current = false;
      if (busyRef.current === 'export') {
        setBusyState(null);
      }
    }
  }, [onFeedback, setBusyState]);

  /**
   * Öffnet den „Teilen & Forum-Export“-Dialog (Nur-Lese-Link als Standard,
   * bearbeitbarer Link als Alternative sowie kopierbare Markdown-Zusammenfassung).
   */
  const sharePlan = useCallback((): Promise<void> => {
    const state = usePlannerStore.getState();
    if (state.nodes.length === 0 && state.waterNodes.length === 0) {
      onFeedback({
        type: 'info',
        message: 'Noch nichts zu teilen — platziere zuerst Bauteile oder lade eine Vorlage.',
      });
      return Promise.resolve();
    }
    requestShareModalOpen();
    return Promise.resolve();
  }, [onFeedback]);

  /**
   * Vorlage laden (Toolbar „Vorlage laden“, Menü und Onboarding teilen sich
   * diese eine Aktion über den Store). Ein eigener Plan wird nur nach
   * Rückfrage ersetzt; das vorgeladene Beispiel-Setup zählt nicht als eigen.
   */
  const loadTemplateAsync = useCallback(
    async (templateId: string) => {
      const current = usePlannerStore.getState();
      if (!selectPlannerCapabilities(current).canMutatePlan) return;
      if (!selectDomainCapabilities(current).canLoadTemplates) {
        onFeedback({
          type: 'info',
          message:
            'Vorlagen gibt es nur für den Elektrikplan. Wechsle in den Elektrikplan, um eine Vorlage zu laden.',
        });
        return;
      }
      const template = PLANNER_TEMPLATES.find((entry) => entry.id === templateId);
      const hasOwnPlan =
        current.waterNodes.length > 0 ||
        (current.nodes.length > 0 &&
          !isStarterPlan(current.nodes, current.edges, {
            layoutPending: current.templateStructurePending,
          }));
      if (
        hasOwnPlan &&
        !(await requestConfirm(
          'Die Vorlage ersetzt den aktuellen Plan. Du kannst das anschließend rückgängig machen. Fortfahren?'
        ))
      )
        return;
      // Nach der Rückfrage neu lesen: während sie offen ist, kann der Plan
      // weiterbearbeitet worden sein. `current` wäre ein Stand von vorher.
      // `applyTemplate` verdrahtet und strukturiert die Vorlage selbst
      // (siehe Graph-Slice) — kein Review-Dialog, keine zweite Automatik.
      const latest = usePlannerStore.getState();
      if (!selectPlannerCapabilities(latest).canMutatePlan) return;
      if (!selectDomainCapabilities(latest).canLoadTemplates) return;
      const applied = latest.applyTemplate(templateId);
      setHasOnboarded(true);
      if (!applied) {
        onFeedback({
          type: 'error',
          message:
            'Die Vorlage wurde nicht geladen: Der aktuelle Plan enthält fest verdrahtete Leitungen. Siehe Warnungen — oder löse die Fixierung und lade erneut.',
        });
        return;
      }
      track('planner_start', { start_type: 'template', template_id: templateId });
      fitViewAfterEntry();
      dispatchPlannerEvent('planner-template-loaded', { templateId });
      onFeedback({
        type: 'success',
        message: template
          ? `Vorlage „${template.label}“ geladen und automatisch verbunden.`
          : 'Vorlage geladen und automatisch verbunden.',
      });
    },
    [onFeedback, setHasOnboarded]
  );

  /**
   * Bewusst `void` in der Signatur: Menüpunkte und Toolbar übergeben die Aktion
   * an Stellen, die eine synchron endende Funktion erwarten. Die Rückfrage selbst
   * läuft asynchron — der Aufrufer hat nichts abzuwarten, das Ergebnis ist eine
   * Feedback-Zeile im Planer.
   */
  const loadTemplate = useCallback(
    (templateId: string) => {
      void loadTemplateAsync(templateId);
    },
    [loadTemplateAsync]
  );

  const openEblWizard = useCallback(() => {
    const current = usePlannerStore.getState();
    if (!selectPlannerCapabilities(current).canMutatePlan) return;
    if (!selectDomainCapabilities(current).canLoadTemplates) return;
    openEblRetrofitWizard();
  }, []);

  /**
   * Projekt speichern: lädt die Planungsdatei (JSON) herunter. Der Inhalt
   * kommt aus EINEM Store-Snapshot, nicht aus gerenderten Werten.
   */
  const saveProject = useCallback(() => {
    const state = usePlannerStore.getState();
    const usedCustomPresets = extractUsedCustomPresets(
      [...state.nodes, ...state.waterNodes],
      loadCustomPresets()
    );
    const text = serializePlannerProject({
      viewMode: state.viewMode,
      season: state.season,
      energyBalanceRegionId: state.energyBalanceRegionId,
      energyBalanceMonth: state.energyBalanceMonth,
      nodes: state.nodes,
      edges: state.edges,
      waterNodes: state.waterNodes,
      waterEdges: state.waterEdges,
      ...(usedCustomPresets.length > 0 ? { customPresets: usedCustomPresets } : {}),
    });
    downloadTextFile(projectFileName(), text, 'application/json');
    onFeedback({ type: 'success', message: 'Projektdatei gespeichert.' });
  }, [onFeedback]);

  /**
   * Projekt öffnen: Eine Datei wird vollständig geprüft, bevor der Plan
   * angefasst wird. Fehlerhafte Datei ⇒ Plan bleibt unverändert, Grund wird
   * genannt. Der Import ist über Rückgängig zurücknehmbar.
   */
  const openProject = useCallback(async () => {
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canMutatePlan) return;
    let picked: { name: string; text: string } | null;
    try {
      picked = await pickTextFile('.json,application/json');
    } catch {
      onFeedback({
        type: 'error',
        message: 'Die Datei konnte nicht gelesen werden. Der Plan bleibt unverändert.',
      });
      return;
    }
    if (!picked) return;
    const result = parsePlannerProject(picked.text);
    if (!result.ok) {
      onFeedback({
        type: 'error',
        message: `Projektdatei „${picked.name}“ nicht geöffnet: ${result.errors.join(' ')} Der aktuelle Plan bleibt unverändert.`,
      });
      return;
    }
    const mergeImportedPresets = () => {
      if (result.plan.customPresets && result.plan.customPresets.length > 0) {
        mergeCustomPresetsIntoLibrary(result.plan.customPresets);
      }
    };
    const state = usePlannerStore.getState();
    const hasContent = state.nodes.length + state.waterNodes.length > 0;
    const warningNote =
      result.warnings.length > 0
        ? ` ${result.warnings.length} Hinweis(e) zur Bereinigung: ${result.warnings.slice(0, 3).join(' ')}`
        : '';

    const library = useProjectLibraryStore.getState();
    if (hasContent && library.initialized && library.storageMode === 'indexeddb') {
      const suggestedTitle = deriveImportProjectTitle(picked.name);
      const choice = await requestProjectImportChoice({
        fileName: picked.name,
        suggestedTitle,
        hasContent,
      });
      if (choice === 'cancel') return;
      if (choice === 'new') {
        const created = await useProjectLibraryStore
          .getState()
          .importProjectAsNew(result.plan, suggestedTitle);
        if (!created) {
          onFeedback({
            type: 'error',
            message: `Projekt „${picked.name}“ konnte nicht in der Bibliothek gespeichert werden.`,
          });
          return;
        }
        mergeImportedPresets();
        fitViewAfterEntry();
        onFeedback({
          type: result.warnings.length > 0 ? 'info' : 'success',
          message: `Projekt „${created.title}“ als neues Projekt importiert.${warningNote}`,
        });
        return;
      }
    } else if (
      hasContent &&
      !(await requestConfirm(
        `Der aktuelle Plan wird durch „${picked.name}“ ersetzt. Mit Rückgängig (Strg+Z) lässt sich der Wechsel zurücknehmen. Fortfahren?`
      ))
    ) {
      return;
    }

    const latest = usePlannerStore.getState();
    if (!selectPlannerCapabilities(latest).canMutatePlan) return;
    const applied = latest.importProject({
      viewMode: result.plan.viewMode,
      season: result.plan.season,
      energyBalanceRegionId: result.plan.energyBalanceRegionId,
      energyBalanceMonth: result.plan.energyBalanceMonth,
      nodes: result.plan.nodes as PlannerFlowNode[],
      edges: result.plan.edges as Edge<CableEdgeData>[],
      waterNodes: result.plan.waterNodes as PlannerFlowNode[],
      waterEdges: result.plan.waterEdges as PlannerWaterEdge[],
    });
    if (!applied) {
      onFeedback({
        type: 'error',
        message:
          'Projekt nicht geöffnet: Der aktuelle Plan enthält fest verdrahtete Leitungen. Siehe Warnungen.',
      });
      return;
    }
    mergeImportedPresets();
    onFeedback({
      type: result.warnings.length > 0 ? 'info' : 'success',
      message: `Projekt „${picked.name}“ geöffnet.${warningNote}`,
    });
  }, [onFeedback]);

  /* Eine Beschreibung der Sperrbedingung für „Kabel optimieren“ (ein Modul,
     eine Wahrheit). Sie wird im Menümodell gebraucht und deshalb VOR `menus`
     gelesen — der `⋯`-Eintrag und der Menüleisten-Eintrag sind derselbe
     Datensatz und dürfen nie unterschiedlich gesperrt sein. */
  const { disabled: optimizeRoutingCommandDisabled, run: runOptimizeRoutingCommand } =
    useOptimizeRoutingCommand(busy);
  const runOptimizeRouting = useCallback(() => {
    if (busyRef.current !== null) return;
    runOptimizeRoutingCommand();
  }, [runOptimizeRoutingCommand]);
  const exportDisabled = !contentCapabilities.canExportPlan || isCircuitsView;
  const autoWireDisabled = !contentCapabilities.canAutoWirePlan;
  const exportMenuDisabled = exportDisabled || busy === 'export';
  const autoWireMenuDisabled = autoWireDisabled || busy !== null;
  const layoutDisabled = !contentCapabilities.canLayoutPlan || isCircuitsView;
  const layoutMenuDisabled = layoutDisabled || busy !== null;
  const optimizeRoutingDisabled =
    !contentCapabilities.canOptimizeRoutingPlan || optimizeRoutingCommandDisabled || isCircuitsView;
  const optimizeRoutingMenuDisabled = optimizeRoutingDisabled || busy !== null;
  const kabelplanDisabled = !domainCapabilities.hasKabelplan;

  const toggleKabelplan = useCallback(() => {
    const current = usePlannerStore.getState();
    if (!selectDomainCapabilities(current).hasKabelplan) return;
    if (current.planView === 'circuits') {
      const targetView = current.lastCanvasView ?? lastCanvasView ?? 'detail';
      (current.setPlanView ?? setPlanView)?.(targetView);
      (current.setKabelplanOpen ?? setKabelplanOpen)?.(true);
      return;
    }
    const toggle = current.toggleKabelplan ?? storeToggleKabelplan;
    if (typeof toggle === 'function') {
      toggle();
    } else {
      (current.setKabelplanOpen ?? setKabelplanOpen)?.(!isKabelplanOpen);
    }
  }, [isKabelplanOpen, lastCanvasView, setKabelplanOpen, setPlanView, storeToggleKabelplan]);

  const menus = useMemo<PlannerMenus>(
    () => ({
      datei: [
        {
          items: [
            {
              // Nachtest Bug 9: Kein „BOM“ mehr im Nutzertext — der Hint
              // machte den Eintrag zu „Stückliste BOM“.
              label: 'Stückliste',
              icon: Package,
              testId: 'action-bom',
              run: openBom,
            },
            {
              label: 'Plan als Bild exportieren (PNG, für Foren)',
              icon: Camera,
              testId: 'action-export-image',
              disabled: exportMenuDisabled,
              hint: disabledReasons.exportPlanHint,
              title: disabledReasons.exportPlan,
              run: () => void exportImage(),
            },
            {
              label: 'Plan als Vektorgrafik exportieren (SVG)',
              icon: FileCode2,
              testId: 'action-export-svg',
              disabled: exportMenuDisabled,
              hint: disabledReasons.exportPlanHint,
              title: disabledReasons.exportPlan,
              run: () => void exportSvg(),
            },
            {
              label: 'Pinterest-Pin exportieren (2:3, 1000 × 1500)',
              icon: Frame,
              testId: 'action-export-pinterest',
              disabled: exportMenuDisabled,
              hint: disabledReasons.exportPlanHint,
              title: disabledReasons.exportPlan,
              run: () => void exportPinterest(),
            },
            {
              label: 'Teilen & Forum-Export…',
              icon: Share2,
              testId: 'action-share-plan',
              run: () => void sharePlan(),
            },
            {
              label: 'Projekt speichern (.json)',
              icon: Save,
              testId: 'action-project-save',
              run: saveProject,
            },
            {
              label: 'Projekt öffnen (.json)',
              icon: FolderOpen,
              testId: 'action-project-open',
              disabled: !capabilities.canMutatePlan,
              title: disabledReasons.mutatePlan,
              run: () => void openProject(),
            },
            {
              label: 'Projekte verwalten…',
              icon: ListTree,
              testId: 'action-project-library',
              disabled: !capabilities.canSwitchProject,
              title: disabledReasons.projects,
              run: () => {
                if (!selectPlannerCapabilities(usePlannerStore.getState()).canSwitchProject) return;
                useProjectLibraryStore.getState().openModal();
              },
            },
          ],
        },
        {
          label: 'Plan',
          items: [
            {
              label: 'Neuen leeren Plan starten',
              icon: Trash2,
              danger: true,
              disabled: !capabilities.canResetPlan,
              title: disabledReasons.mutatePlan,
              run: requestReset,
            },
          ],
        },
      ],
      bearbeiten: [
        {
          items: [
            {
              label: 'Rückgängig',
              hint: 'Strg + Z',
              title: disabledReasons.undo,
              icon: Undo2,
              run: () => {
                executePlannerEditCommand('undo', { onFeedback });
              },
              disabled: !capabilities.canMutatePlan || !canUndo,
            },
            {
              label: 'Wiederholen',
              hint: 'Strg + Y',
              title: disabledReasons.redo,
              icon: Redo2,
              run: () => {
                executePlannerEditCommand('redo', { onFeedback });
              },
              disabled: !capabilities.canMutatePlan || !canRedo,
            },
          ],
        },
        {
          items: [
            {
              label: 'Duplizieren',
              hint: disabledReasons.graphEditHint ?? 'Strg + D',
              title: disabledReasons.copyOrDuplicate,
              icon: CopyPlus,
              run: () => {
                executePlannerEditCommand('duplicate', { onFeedback });
              },
              disabled: !capabilities.canEditGraphElements || !hasSelectedNodes,
            },
            {
              label: 'Kopieren',
              hint: disabledReasons.graphEditHint ?? 'Strg + C',
              title: disabledReasons.copyOrDuplicate,
              icon: Copy,
              run: () => {
                executePlannerEditCommand('copy', { onFeedback });
              },
              disabled: !capabilities.canEditGraphElements || !hasSelectedNodes,
            },
            {
              label: 'Einfügen',
              hint: disabledReasons.graphEditHint ?? 'Strg + V',
              title: disabledReasons.paste,
              icon: ClipboardPaste,
              run: () => {
                executePlannerEditCommand('paste', { onFeedback });
              },
              disabled: !capabilities.canEditGraphElements || !canPaste,
            },
          ],
        },
        {
          items: [
            {
              label: 'Auswahl löschen',
              hint: disabledReasons.graphEditHint ?? 'Entf',
              title: disabledReasons.deleteSelection,
              icon: Trash2,
              danger: true,
              disabled: !capabilities.canEditGraphElements || !hasSelection,
              run: () => {
                void confirmDeleteSelection();
              },
            },
            {
              label: 'Im Plan suchen',
              hint: 'Strg + F',
              icon: Search,
              testId: 'action-search-menu',
              run: () => dispatchPlannerEvent(OPEN_CANVAS_SEARCH_EVENT),
            },
            {
              // Es gibt keinen separaten Speichern-Knopf: Der Plan liegt laufend
              // lokal im Browser. Strg+S und dieser Eintrag bestätigen das nur.
              label: 'Speichern bestätigen',
              hint: 'Strg + S',
              title: disabledReasons.mutatePlan,
              icon: Check,
              disabled: !capabilities.canSaveLocally,
              run: confirmLocalSave,
            },
          ],
        },
        {
          label: 'Ausrichten',
          items: ALIGN_ACTIONS.map(({ mode, label, menuTestId, icon }) => ({
            label,
            icon,
            testId: menuTestId,
            disabled: !capabilities.canMutatePlan || isCircuitsView || selectedArrangeableCount < 2,
            title: disabledReasons.align,
            run: () => alignSelectedNodes(mode),
          })),
        },
        {
          label: 'Verteilen',
          items: DISTRIBUTE_ACTIONS.map(({ mode, label, menuTestId, icon }) => ({
            label,
            icon,
            testId: menuTestId,
            disabled: !capabilities.canMutatePlan || isCircuitsView || selectedArrangeableCount < 3,
            title: disabledReasons.distribute,
            run: () => distributeSelectedNodes(mode),
          })),
        },
      ],
      ansicht: [
        {
          label: 'Zeichenbereich',
          items: [
            {
              label: 'Gesamtübersicht',
              hint: 'Fit',
              icon: Maximize2,
              disabled: isCircuitsView,
              title: disabledReasons.schematicViewOnly,
              run: () => requestFullFit(),
            },
            {
              label: 'Vollbild (Fokusmodus)',
              icon: Frame,
              checked: focusMode,
              run: () => setFocusMode(!focusMode),
            },
          ],
        },
        {
          label: 'Planbereich',
          items: [
            {
              label: 'Elektrikplan',
              icon: Zap,
              checked: viewMode === 'electric',
              run: () => setViewMode('electric'),
            },
            {
              label: 'Wasserplan',
              icon: ListTree,
              checked: viewMode === 'water',
              run: () => setViewMode('water'),
            },
          ],
        },
        ...(domainCapabilities.hasCardDetailLevel
          ? [
              {
                label: 'Bauteilkarten',
                items: [
                  {
                    label: 'Mit Messwerten',
                    icon: Ruler,
                    checked: detailLevel === 'detail',
                    disabled: isCircuitsView,
                    title: disabledReasons.schematicViewOnly,
                    run: () => setDetailLevel('detail'),
                  },
                  {
                    label: 'Übersichtlich (ohne Werte)',
                    icon: Grid3x3,
                    checked: detailLevel === 'overview',
                    disabled: isCircuitsView,
                    title: disabledReasons.schematicViewOnly,
                    run: () => setDetailLevel('overview'),
                  },
                ],
              },
            ]
          : []),
        {
          label: 'Panels',
          items: [
            {
              label: 'Komponentenpalette',
              icon: PanelRight,
              checked: capabilities.canUseComponentPalette && isSidebarOpen,
              disabled: !capabilities.canUseComponentPalette,
              title: disabledReasons.componentPalette,
              run: () => {
                if (!selectPlannerCapabilities(usePlannerStore.getState()).canUseComponentPalette) return;
                setSidebarOpen(!isSidebarOpen);
              },
            },
            {
              label: 'Eigenschaften',
              icon: PanelRight,
              checked: isInspectorOpen,
              run: () => setInspectorOpen(!isInspectorOpen),
            },
            {
              label: 'Kabelplan',
              icon: Cable,
              testId: 'action-kabelplan-menu',
              checked: domainCapabilities.hasKabelplan && isKabelplanOpen && !isCircuitsView,
              disabled: kabelplanDisabled,
              title: disabledReasons.kabelplan,
              run: toggleKabelplan,
            },
          ],
        },
      ],
      werkzeuge: [
        {
          /* Alle Aktionen, die den Plan von selbst verändern, stehen in EINER
             Gruppe — dieselbe Gruppe rendert auch der `⋯`-Überlauf. In der
             Werkzeugleiste sichtbar bleibt nur „Vorschlag prüfen“ (der
             Auto-Wire-Vorschlag, die Primäraktion des Expertenmodus); Ordnen
             und Kabel-Optimieren sind nachgelagerte Automatikschritte und
             stehen hier statt als eigene Knöpfe in der Leiste. Nutzer-Befund
             2026-10-26: „Optimieren“ und der zweite Automatikknopf nebeneinander
             in der Leiste lasen sich wie zwei widersprüchliche Automatiken. */
          label: 'Automatik',
          items: [
            {
              label: 'Automatisch verbinden',
              icon: PlugZap,
              hint: automationHints.autoWire,
              title: disabledReasons.autoWire,
              testId: 'action-autowire-menu',
              disabled: autoWireMenuDisabled,
              run: runAutoWire,
            },
            {
              label: 'Anordnung anpassen',
              icon: Network,
              hint: automationHints.layoutV2,
              title: disabledReasons.layout,
              testId: 'action-layout-v2-menu',
              disabled: layoutMenuDisabled,
              run: () => void runLayoutV2(),
            },
            {
              label: 'Kabelwege optimieren',
              icon: Route,
              hint: automationHints.optimizeRouting,
              title: disabledReasons.optimizeRouting,
              testId: 'action-optimize-routing',
              disabled: optimizeRoutingMenuDisabled,
              run: runOptimizeRouting,
            },
          ],
        },
        {
          items: [
            { label: 'Prüfung', icon: ScanSearch, testId: 'action-check', run: runCheck },
            {
              label: 'Am Raster ausrichten',
              icon: LayoutGrid,
              hint: automationHints.gridLayout,
              title: disabledReasons.layout,
              testId: 'action-layout',
              disabled: layoutMenuDisabled,
              run: runGridLayout,
            },
          ],
        },
        ...(domainCapabilities.hasStructureOptions
          ? [
              {
                label: 'Struktur',
                items: [
                  {
                    label: 'Hauptstromkreis hervorheben',
                    icon: ListTree,
                    checked: trunkMode,
                    disabled: isCircuitsView,
                    title: disabledReasons.schematicViewOnly,
                    run: () => setTrunkMode(!trunkMode),
                  },
                  {
                    label: 'Hauptstromkreis gruppieren',
                    icon: ListTree,
                    checked: backboneGrouping,
                    disabled: !capabilities.canToggleBackboneGrouping,
                    title: disabledReasons.backboneGrouping,
                    run: toggleBackboneGrouping,
                  },
                ],
              },
            ]
          : []),
      ],
      planung: [
        {
          items: [
            { label: 'Prüfung öffnen', icon: Info, run: openWarnings },
            {
              label: 'Bauteil hinzufügen …',
              icon: Plus,
              disabled: !capabilities.canUseComponentPalette,
              title: disabledReasons.componentPalette,
              run: openCatalog,
            },
          ],
        },
        ...(domainCapabilities.canLoadTemplates
          ? [
              {
                label: 'Vorlage laden',
                items: [
                  ...PLANNER_TEMPLATES.map((template) => ({
                    label: template.label,
                    icon: LayoutTemplate,
                    testId: `action-template-${template.id}`,
                    disabled: !capabilities.canMutatePlan,
                    title: disabledReasons.templates,
                    run: () => loadTemplate(template.id),
                  })),
                  {
                    label: 'EBL-Umrüstung planen',
                    icon: Cpu,
                    testId: 'action-template-ebl-wizard',
                    disabled: !capabilities.canMutatePlan,
                    title: disabledReasons.mutatePlan,
                    run: openEblWizard,
                  },
                ],
              },
            ]
          : []),
        ...(domainCapabilities.hasSeasonSelection
          ? [
              {
                label: 'Jahreszeit',
                items: [
                  {
                    label: 'Sommer',
                    icon: Sun,
                    checked: season === 'summer',
                    run: () => setSeason('summer'),
                  },
                  {
                    label: 'Winter',
                    icon: Snowflake,
                    checked: season === 'winter',
                    run: () => setSeason('winter'),
                  },
                ],
              },
            ]
          : []),
      ],
      hilfe: [
        {
          items: [
            {
              label: 'Hilfe & Fachwissen',
              icon: Info,
              run: () => dispatchPlannerEvent('planner-open-expert-panel'),
            },
            {
              label: 'Tastaturkürzel',
              hint: 'Strg + /',
              icon: Keyboard,
              testId: 'action-shortcuts',
              run: openShortcuts,
            },
            {
              label: 'Version',
              hint: process.env.NEXT_PUBLIC_BUILD_ID || 'dev',
              icon: Info,
              testId: 'planner-build-id',
              disabled: true,
              run: () => undefined,
            },
            {
              label: 'Einführung erneut öffnen',
              icon: Info,
              disabled: !capabilities.canOpenOnboarding,
              title: disabledReasons.mutatePlan,
              run: openOnboarding,
            },
            {
              label: 'Anleitung & FAQ unter dem Plan',
              icon: Info,
              run: () => {
                document
                  .getElementById('planer-anleitung-titel')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              },
            },
          ],
        },
        {
          label: 'Rechtliches',
          items: [
            {
              label: 'Impressum',
              icon: Info,
              run: () => {
                if (typeof window !== 'undefined') window.location.assign('/impressum/');
              },
            },
            {
              label: 'Datenschutz',
              icon: Info,
              run: () => {
                if (typeof window !== 'undefined') window.location.assign('/datenschutz/');
              },
            },
            // Nachtest N6: „Plan leeren …“ stand im Hilfe-Menü und wurde
            // leicht versehentlich angeklickt. Löschen gibt es nur noch
            // unter Datei („Neuen leeren Plan starten“).
          ],
        },
      ],
    }),
    [
      alignSelectedNodes,
      automationHints,
      autoWireMenuDisabled,
      backboneGrouping,
      capabilities,
      domainCapabilities,
      canPaste,
      canRedo,
      canUndo,
      confirmLocalSave,
      detailLevel,
      disabledReasons,
      distributeSelectedNodes,
      exportMenuDisabled,
      exportImage,
      exportSvg,
      exportPinterest,
      sharePlan,
      loadTemplate,
      saveProject,
      openProject,
      focusMode,
      hasSelectedNodes,
      hasSelection,
      isCircuitsView,
      isInspectorOpen,
      isKabelplanOpen,
      isSidebarOpen,
      kabelplanDisabled,
      layoutMenuDisabled,
      onFeedback,
      openBom,
      openCatalog,
      openEblWizard,
      openOnboarding,
      openShortcuts,
      openWarnings,
      optimizeRoutingMenuDisabled,
      requestReset,
      runAutoWire,
      runCheck,
      runGridLayout,
      runLayoutV2,
      runOptimizeRouting,
      season,
      selectedArrangeableCount,
      setDetailLevel,
      setFocusMode,
      setInspectorOpen,
      setSeason,
      setSidebarOpen,
      setTrunkMode,
      setViewMode,
      toggleBackboneGrouping,
      toggleKabelplan,
      trunkMode,
      viewMode,
    ]
  );

  /**
   * Überlauf `⋯`: die sekundären Aktionen der Menüleiste, an EINER Stelle.
   * Die testids bleiben identisch mit denen der Menüleiste — sichtbar ist immer
   * nur ein Menü (die Chrome-Leiste hält genau ein offenes Menü), deshalb gibt es
   * nie zwei Elemente mit derselben Kennung.
   */
  // Dieselbe Sperrbedingung wie der Menüleisten-Eintrag (ein Modul, eine
  // Wahrheit): `menus.werkzeuge` enthält „Kabel optimieren“ bereits, der
  // Überlauf rendert dieselben Datensätze.
  const overflow = useMemo<PlannerMenuGroup[]>(
    () => [
      { label: 'Automatik', items: menus.werkzeuge[0]!.items },
      { items: [menus.bearbeiten[2]!.items[1]!, ...menus.werkzeuge[1]!.items] },
      {
        label: 'Ausgabe',
        items: [
          menus.datei[0]!.items[0]!,
          menus.ansicht[menus.ansicht.length - 1]!.items[2]!,
          menus.datei[0]!.items[1]!,
          menus.datei[0]!.items[3]!,
          menus.datei[0]!.items[4]!,
          {
            label: 'Gesamtübersicht',
            icon: Maximize2,
            testId: 'action-fit-view',
            disabled: isCircuitsView,
            title: disabledReasons.schematicViewOnly,
            run: () => requestFullFit(),
          },
        ],
      },
      {
        label: 'Hilfe',
        items: [
          {
            label: 'Hilfe & Fachwissen',
            icon: Info,
            run: () => dispatchPlannerEvent('planner-open-expert-panel'),
          },
        ],
      },
      ...(domainCapabilities.hasSeasonSelection
        ? [
            {
              label: 'Jahreszeit',
              items: [
                {
                  label: 'Sommer',
                  icon: Sun,
                  checked: season === 'summer',
                  run: () => setSeason('summer'),
                },
                {
                  label: 'Winter',
                  icon: Snowflake,
                  checked: season === 'winter',
                  run: () => setSeason('winter'),
                },
              ],
            },
          ]
        : []),
      {
        // Kein doppeltes „Neuen leeren Plan starten“: Es steht genau einmal in
        // der Chrome (Datei-Menü) und einmal hier im `⋯` — nie beide gleichzeitig
        // sichtbar, weil immer nur EIN Menü offen ist (Overlay-Manager §16.1).
        label: 'Darstellung',
        items: [
          ...(domainCapabilities.hasCardDetailLevel
            ? [
                {
                  label: detailLevel === 'detail' ? 'Messwerte ausblenden' : 'Messwerte einblenden',
                  icon: Ruler,
                  checked: detailLevel === 'detail',
                  disabled: isCircuitsView,
                  title: disabledReasons.schematicViewOnly,
                  run: () => setDetailLevel(detailLevel === 'detail' ? 'overview' : 'detail'),
                },
              ]
            : []),
          {
            label: 'Einführung erneut öffnen',
            icon: Info,
            disabled: !capabilities.canOpenOnboarding,
            title: disabledReasons.mutatePlan,
            run: openOnboarding,
          },
          {
            label: 'Neuen leeren Plan starten',
            icon: Trash2,
            danger: true,
            testId: 'action-reset',
            disabled: !capabilities.canResetPlan,
            title: disabledReasons.mutatePlan,
            run: requestReset,
          },
        ],
      },
    ],
    [
      capabilities,
      detailLevel,
      disabledReasons,
      domainCapabilities,
      isCircuitsView,
      menus,
      openOnboarding,
      requestReset,
      season,
      setDetailLevel,
      setSeason,
    ]
  );

  return {
    capabilities,
    domainCapabilities,
    disabledReasons,
    isSingleLineView,
    isCircuitsView,
    automationHints,
    menus,
    overflow,
    busy,
    runAutoWire,
    runLayoutV2: async () => {
      await runLayoutV2();
    },
    runCheck,
    exportImage,
    exportSvg,
    exportPinterest,
    sharePlan,
    loadTemplate,
    openEblWizard,
    saveProject,
    openProject,
    openBom,
    toggleKabelplan,
    kabelplanDisabled,
    openWarnings,
    openShortcuts,
    openCatalog,
    openSearch: () => dispatchPlannerEvent(OPEN_CANVAS_SEARCH_EVENT),
    toggleSearch: () =>
      dispatchPlannerEvent(
        usePlannerStore.getState().isCanvasSearchOpen ? CLOSE_CANVAS_SEARCH_EVENT : OPEN_CANVAS_SEARCH_EVENT
      ),
    requestReset,
    runOptimizeRouting,
    exportDisabled,
    autoWireDisabled,
    exportMenuDisabled,
    autoWireMenuDisabled,
    layoutMenuDisabled,
    optimizeRoutingMenuDisabled,
    layoutDisabled,
    optimizeRoutingDisabled,
    runGridLayout,
    copySelected: () => {
      executePlannerEditCommand('copy', { onFeedback });
    },
    pasteClipboard: () => {
      executePlannerEditCommand('paste', { onFeedback });
    },
    duplicateSelected: () => {
      executePlannerEditCommand('duplicate', { onFeedback });
    },
    copyDisabled: !capabilities.canEditGraphElements || !hasSelectedNodes,
    pasteDisabled: !capabilities.canEditGraphElements || !canPaste,
    duplicateDisabled: !capabilities.canEditGraphElements || !hasSelectedNodes,
  };
}
