'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore as useFlowStore } from '@xyflow/react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Frame,
  Minimize2,
  Redo2,
  Search,
  SlidersHorizontal,
  Undo2,
  Zap,
} from 'lucide-react';

import { usePlannerStore } from '../../../store/usePlannerStore';
import { selectDomainCapabilities, selectPlannerCapabilities } from '../../../store/plannerCapabilities';
import { useMediaQuery } from '../hooks/useMediaCapabilities';
import { PHONE_LANDSCAPE_QUERY } from './breakpoints';
import { CanvasDisplayOptions } from './CanvasDisplayOptions';
import { PLANNER_MODES, PlannerModeSwitch } from './PlannerModeSwitch';
import { PLAN_VIEWS, PlanViewSwitch } from './PlanViewSwitch';
import { useDismissableLayer } from './useDismissableLayer';
import { CLOSE_CANVAS_SEARCH_EVENT, OPEN_CANVAS_SEARCH_EVENT } from '../utils/canvasSearch';
import type { Domain } from '../utils/domainFilter';

function LivePhoneZoomReadout() {
  const zoom = useFlowStore((state) => state.transform[2] ?? 1);
  return (
    <span
      className="min-w-10 shrink-0 text-center text-xs text-ink-soft tabular-nums"
      data-testid="phone-zoom"
    >
      {Math.round(zoom * 100)} %
    </span>
  );
}

/**
 * Werkzeugzone des Handy-Schaltplans — IM Fluss, nicht darüber (Spec §6.2).
 *
 * Eine kompakte, nicht umbrechende Primärzeile (≤ 60 px hoch) im Hoch- wie
 * Querformat. Sekundäre Steuerungen (Bereich, Arbeitsmodus, Darstellungsart,
 * Zoom, Fokus, Darstellungsoptionen, Modus-Hinweis) liegen im Hochformat in
 * einem aufklappbaren, höhenbegrenzten Blatt (`max-height: 45dvh`) direkt
 * unterhalb der Primärzeile im normalen Fluss. Im flachen Querformat stehen
 * Modus- und Ansichtsumschalter kompakt neben den Primäraktionen; Zoom,
 * Bereich, Fokus und „Darstellung“ öffnen über den kompakten Auslöser.
 */
export function PhoneCanvasTools({
  zoomPercent,
  onFitView,
  onOpenDetail,
  activeDomains,
  onToggleDomain,
}: {
  /** Optionaler Zoom-Prozentwert für isolierte Tests; ohne Angabe live aus React Flow. */
  zoomPercent?: number;
  onFitView: () => void;
  /** Öffnet die Eigenschaften der aktuellen Auswahl als volle Ebene. */
  onOpenDetail: () => void;
  activeDomains: Set<Domain>;
  onToggleDomain: (domain: Domain) => void;
}) {
  const undo = usePlannerStore((state) => state.undo);
  const redo = usePlannerStore((state) => state.redo);
  const canUndo = usePlannerStore((state) => state.canUndo);
  const canRedo = usePlannerStore((state) => state.canRedo);
  const capabilities = usePlannerStore(selectPlannerCapabilities);
  const domainCapabilities = usePlannerStore(selectDomainCapabilities);
  const viewMode = usePlannerStore((state) => state.viewMode);
  const setViewMode = usePlannerStore((state) => state.setViewMode);
  const plannerMode = usePlannerStore((state) => state.plannerMode);
  const setPlannerMode = usePlannerStore((state) => state.setPlannerMode);
  const planView = usePlannerStore((state) => state.planView ?? 'detail');
  const setPlanView = usePlannerStore((state) => state.setPlanView);
  const focusMode = usePlannerStore((state) => state.focusMode);
  const setFocusMode = usePlannerStore((state) => state.setFocusMode);
  const trunkMode = usePlannerStore((state) => state.trunkMode);
  const setTrunkMode = usePlannerStore((state) => state.setTrunkMode);
  const backboneGrouping = usePlannerStore((state) => state.backboneGrouping);
  const setBackboneGrouping = usePlannerStore((state) => state.setBackboneGrouping);
  const detailLevel = usePlannerStore((state) => state.detailLevel);
  const setDetailLevel = usePlannerStore((state) => state.setDetailLevel);
  const isCanvasSearchOpen = usePlannerStore((state) => state.isCanvasSearchOpen ?? false);
  const isLandscape = useMediaQuery(PHONE_LANDSCAPE_QUERY);
  const [sheetOpen, setSheetOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const portraitToggleRef = useRef<HTMLButtonElement | null>(null);
  const landscapeToggleRef = useRef<HTMLButtonElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const selectionCount = usePlannerStore((state) => state.selectedNodes.length + state.selectedEdges.length);

  const isSingleLineView = viewMode === 'electric' && planView === 'single-line';
  const isCircuitsView = viewMode === 'electric' && planView === 'circuits';
  const showElectricDisplayControls = !isCircuitsView && domainCapabilities.hasElectricDisplayControls;
  const canOpenSheet = isLandscape ? showElectricDisplayControls : true;

  // Render-Zeit-Abgleich statt setState im Effect (react-hooks/set-state-in-effect):
  // Schließt das Blatt, wenn der Wechsel ins Querformat oder in eine Ansicht
  // ohne Blattinhalt (z. B. Stromkreise/Wasser im Querformat) erfolgt.
  const [syncedSheetAvailability, setSyncedSheetAvailability] = useState({
    isLandscape,
    canOpenSheet,
  });
  if (
    syncedSheetAvailability.isLandscape !== isLandscape ||
    syncedSheetAvailability.canOpenSheet !== canOpenSheet
  ) {
    setSyncedSheetAvailability({ isLandscape, canOpenSheet });
    if (!canOpenSheet || syncedSheetAvailability.isLandscape !== isLandscape) {
      setSheetOpen(false);
    }
  }

  useDismissableLayer({
    open: sheetOpen,
    refs: [wrapRef],
    escapeCapture: true,
    preventEscapeDefault: true,
    stopEscapePropagation: true,
    returnFocusTo: isLandscape ? landscapeToggleRef : portraitToggleRef,
    ignoreWhenModalOpen: true,
    onDismiss: () => setSheetOpen(false),
  });

  useEffect(() => {
    const handleOpenCanvasSearch = () => {
      setSheetOpen(false);
    };
    window.addEventListener(OPEN_CANVAS_SEARCH_EVENT, handleOpenCanvasSearch);
    return () => {
      window.removeEventListener(OPEN_CANVAS_SEARCH_EVENT, handleOpenCanvasSearch);
    };
  }, []);

  const toggleSheet = useCallback(() => {
    const nextOpen = !sheetOpen;
    setSheetOpen(nextOpen);
    if (nextOpen) {
      window.dispatchEvent(new CustomEvent(CLOSE_CANVAS_SEARCH_EVENT));
    }
  }, [sheetOpen]);

  const updateScrollCues = useCallback(() => {
    const el = toolbarRef.current;
    if (!el) return;
    const maxScrollLeft = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(maxScrollLeft > 2 && el.scrollLeft < maxScrollLeft - 2);
  }, []);

  useEffect(() => {
    const el = toolbarRef.current;
    if (!el) return;
    updateScrollCues();
    el.addEventListener('scroll', updateScrollCues, { passive: true });
    window.addEventListener('resize', updateScrollCues);
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => updateScrollCues()) : null;
    observer?.observe(el);
    return () => {
      el.removeEventListener('scroll', updateScrollCues);
      window.removeEventListener('resize', updateScrollCues);
      observer?.disconnect();
    };
  }, [updateScrollCues, viewMode, planView, sheetOpen, isLandscape]);

  const scrollToolbarBy = useCallback((delta: number) => {
    const el = toolbarRef.current;
    if (!el) return;
    if (typeof el.scrollBy === 'function') {
      el.scrollBy({ left: delta, behavior: 'smooth' });
    } else {
      el.scrollLeft += delta;
    }
  }, []);

  const baseCaption =
    plannerMode === 'physisch'
      ? 'Physisch: Wo liegt es? Leitungslängen sind eingeblendet (Schätzmaßstab 100 px = 1 m).'
      : plannerMode === 'pruefung'
        ? 'Prüfung: Stimmt es? Bauteile und Leitungen mit Befunden sind markiert, unauffällige abgedunkelt.'
        : 'Planung: Was gehört elektrisch zusammen?';
  const caption = isSingleLineView
    ? `Einlinien-Übersicht: Detailbearbeitung im Detailplan. ${baseCaption}`
    : baseCaption;

  const activeModeShort = PLANNER_MODES.find((entry) => entry.mode === plannerMode)?.short ?? 'Plan';
  const activeViewShort = PLAN_VIEWS.find((entry) => entry.view === planView)?.short ?? 'Detail';
  const summaryLabel =
    viewMode === 'water'
      ? 'Wasser'
      : isCircuitsView
        ? activeViewShort
        : `${activeModeShort} · ${activeViewShort}`;

  const zoomIn = () => window.dispatchEvent(new CustomEvent('planner-zoom-in'));
  const zoomOut = () => window.dispatchEvent(new CustomEvent('planner-zoom-out'));

  const areaTabs = (
    <div role="tablist" aria-label="Bereich" className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        role="tab"
        aria-selected={viewMode === 'electric'}
        aria-label="Elektrikplan anzeigen"
        data-testid="phone-viewmode-electric"
        onClick={() => setViewMode('electric')}
        className={`cad-btn min-h-11 min-w-11 shrink-0 justify-center ${
          viewMode === 'electric' ? 'cad-btn--active' : 'cad-btn--line'
        }`}
      >
        <Zap size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={viewMode === 'water'}
        aria-label="Wasserplan anzeigen"
        data-testid="phone-viewmode-water"
        onClick={() => setViewMode('water')}
        className={`cad-btn min-h-11 min-w-11 shrink-0 justify-center ${
          viewMode === 'water' ? 'cad-btn--active' : 'cad-btn--line'
        }`}
      >
        <Droplets size={16} aria-hidden="true" />
      </button>
    </div>
  );

  const searchButton = (
    <button
      type="button"
      data-testid="phone-search"
      onClick={() => {
        setSheetOpen(false);
        window.dispatchEvent(
          new CustomEvent(
            usePlannerStore.getState().isCanvasSearchOpen
              ? CLOSE_CANVAS_SEARCH_EVENT
              : OPEN_CANVAS_SEARCH_EVENT
          )
        );
      }}
      aria-label="Im Plan suchen"
      aria-pressed={isCanvasSearchOpen}
      title="Im Plan suchen"
      className={`cad-btn min-h-11 min-w-11 shrink-0 justify-center ${
        isCanvasSearchOpen ? 'cad-btn--active' : 'cad-btn--line'
      }`}
    >
      <Search size={18} aria-hidden="true" />
    </button>
  );

  const detailButton = (
    <button
      type="button"
      data-testid="phone-open-detail"
      onClick={onOpenDetail}
      disabled={selectionCount === 0}
      aria-label={
        selectionCount > 0
          ? `Details (${selectionCount}): Eigenschaften der Auswahl öffnen`
          : 'Details: Eigenschaften der Auswahl öffnen'
      }
      className="cad-btn cad-btn--line min-h-11 shrink-0 px-2 text-xs"
    >
      Details{selectionCount > 0 ? ` (${selectionCount})` : ''}
    </button>
  );

  const zoomControls = (
    <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Zoom">
      <button
        type="button"
        data-testid="phone-zoom-out"
        aria-label="Verkleinern"
        onClick={zoomOut}
        className="cad-btn cad-btn--line min-h-11 min-w-11 shrink-0 justify-center"
      >
        −
      </button>
      {zoomPercent !== undefined ? (
        <span
          className="min-w-10 shrink-0 text-center text-xs text-ink-soft tabular-nums"
          data-testid="phone-zoom"
        >
          {Math.round(zoomPercent)} %
        </span>
      ) : (
        <LivePhoneZoomReadout />
      )}
      <button
        type="button"
        data-testid="phone-zoom-in"
        aria-label="Vergrößern"
        onClick={zoomIn}
        className="cad-btn cad-btn--line min-h-11 min-w-11 shrink-0 justify-center"
      >
        +
      </button>
    </div>
  );

  const focusButton = (
    <button
      type="button"
      data-testid="phone-focus-toggle"
      aria-pressed={focusMode}
      aria-label={focusMode ? 'Fokusmodus verlassen' : 'Vollbild (Fokusmodus)'}
      onClick={() => setFocusMode(!focusMode)}
      className="cad-btn cad-btn--line min-h-11 min-w-11 shrink-0 justify-center"
    >
      {focusMode ? <Minimize2 size={18} aria-hidden="true" /> : <Frame size={18} aria-hidden="true" />}
    </button>
  );

  const displayOptions = (
    <div
      id="phone-display-options"
      data-testid="phone-display-options"
      className="border-t border-border p-2"
    >
      <CanvasDisplayOptions
        variant="flow"
        activeDomains={activeDomains}
        onToggleDomain={onToggleDomain}
        trunkMode={trunkMode}
        onToggleTrunkMode={() => setTrunkMode(!trunkMode)}
        backboneGrouping={backboneGrouping}
        onToggleBackboneGrouping={() => {
          if (!selectPlannerCapabilities(usePlannerStore.getState()).canToggleBackboneGrouping) return;
          setBackboneGrouping(!backboneGrouping);
        }}
        backboneGroupingDisabled={!capabilities.canToggleBackboneGrouping}
        backboneGroupingDisabledReason={
          isSingleLineView ? 'Nur im Detailplan verfügbar — Einlinien nutzt Funktionszonen' : undefined
        }
        detailLevel={detailLevel}
        onSelectDetailLevel={setDetailLevel}
      />
    </div>
  );

  return (
    <div
      ref={wrapRef}
      className="planner-phone-toolbar-wrap relative flex min-w-0 shrink-0 items-stretch border-b border-border bg-surface-panel"
    >
      {canScrollLeft && (
        <button
          type="button"
          data-testid="phone-toolbar-scroll-left"
          aria-label="Werkzeugleiste nach links scrollen"
          onClick={() => scrollToolbarBy(-220)}
          className="planner-phone-toolbar-cue flex min-w-11 shrink-0 items-center justify-center border-r border-border bg-surface-panel text-ink-soft transition-colors hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
      )}
      <div
        ref={toolbarRef}
        data-testid="phone-canvas-toolbar"
        data-overflow-left={canScrollLeft ? 'true' : 'false'}
        data-overflow-right={canScrollRight ? 'true' : 'false'}
        className="planner-phone-toolbar flex min-w-0 flex-1 flex-col overflow-x-auto bg-surface-panel"
      >
        <div className="planner-phone-toolbar__primary flex flex-nowrap items-center gap-1 px-1.5 py-1">
          <button
            type="button"
            data-testid="mobile-undo"
            onClick={undo}
            disabled={!capabilities.canMutatePlan || !canUndo}
            aria-label="Rückgängig"
            className="cad-btn cad-btn--line min-h-11 min-w-11 shrink-0 justify-center"
          >
            <Undo2 size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="mobile-redo"
            onClick={redo}
            disabled={!capabilities.canMutatePlan || !canRedo}
            aria-label="Wiederholen"
            className="cad-btn cad-btn--line min-h-11 min-w-11 shrink-0 justify-center"
          >
            <Redo2 size={18} aria-hidden="true" />
          </button>
          {isLandscape && searchButton}

          {!isCircuitsView && (
            <button
              type="button"
              // Alte Kennung bewusst beibehalten: Die E2E-Suite misst „Übersicht“
              // seit der ersten Handy-Runde unter `mobile-overview`; die Aktion
              // ist dieselbe (`planner-fit-view`, volle Ansicht).
              data-testid="mobile-overview"
              onClick={onFitView}
              className="cad-btn cad-btn--line min-h-11 shrink-0 px-2 text-xs"
            >
              Übersicht
            </button>
          )}

          {detailButton}

          {isLandscape ? (
            <>
              {(isCircuitsView || viewMode === 'water') && (
                <>
                  <span className="cad-toolbar__sep shrink-0" aria-hidden="true" />
                  {areaTabs}
                </>
              )}
              {viewMode === 'water' && (
                <>
                  <span className="cad-toolbar__sep shrink-0" aria-hidden="true" />
                  {zoomControls}
                  {focusButton}
                </>
              )}
              {!isCircuitsView && domainCapabilities.hasElectricDisplayControls && (
                <div className="planner-phone-toolbar__switch shrink-0">
                  <PlannerModeSwitch mode={plannerMode} onSelect={setPlannerMode} />
                </div>
              )}
              {viewMode === 'electric' && (
                <div className="planner-phone-toolbar__switch shrink-0">
                  <PlanViewSwitch view={planView} onSelect={setPlanView} />
                </div>
              )}
              {showElectricDisplayControls && (
                <button
                  ref={landscapeToggleRef}
                  type="button"
                  data-testid="phone-display-toggle"
                  aria-expanded={sheetOpen}
                  aria-controls="phone-controls-sheet"
                  onClick={toggleSheet}
                  className={`cad-btn ml-auto min-h-11 shrink-0 gap-1 px-2 text-xs ${
                    sheetOpen ? 'cad-btn--active' : 'cad-btn--line'
                  }`}
                >
                  <SlidersHorizontal size={14} aria-hidden="true" />
                  <span>Darstellung</span>
                </button>
              )}
            </>
          ) : (
            <button
              ref={portraitToggleRef}
              type="button"
              data-testid="phone-controls-toggle"
              aria-expanded={sheetOpen}
              aria-controls="phone-controls-sheet"
              aria-label={`${summaryLabel}: Ansicht und Darstellung ${sheetOpen ? 'schließen' : 'öffnen'}`}
              onClick={toggleSheet}
              className={`planner-phone-summary-pill cad-btn ml-auto min-h-11 min-w-0 shrink-0 gap-1 rounded-full px-2.5 text-xs font-semibold ${
                sheetOpen ? 'planner-phone-summary-pill--open' : ''
              }`}
            >
              {viewMode === 'water' ? (
                <Droplets size={14} aria-hidden="true" className="shrink-0" />
              ) : (
                <Zap size={14} aria-hidden="true" className="shrink-0" />
              )}
              <span className="truncate">{summaryLabel}</span>
              <ChevronDown
                size={14}
                aria-hidden="true"
                className={`shrink-0 transition-transform ${sheetOpen ? 'rotate-180' : ''}`}
              />
            </button>
          )}
        </div>

        {sheetOpen && canOpenSheet && (
          <div
            id="phone-controls-sheet"
            data-testid="phone-controls-sheet"
            className="planner-phone-controls-sheet flex flex-col border-t border-rule bg-surface-panel"
          >
            {isLandscape ? (
              <>
                <div className="flex flex-wrap items-center gap-2 px-2 py-1.5">
                  {areaTabs}
                  <span className="cad-toolbar__sep shrink-0" aria-hidden="true" />
                  {zoomControls}
                  <div className="ml-auto flex shrink-0 items-center">{focusButton}</div>
                </div>
                {showElectricDisplayControls && (
                  <>
                    <p
                      data-testid="planner-mode-caption"
                      title={caption}
                      aria-label={caption}
                      className="border-t border-rule px-2 py-1 text-xs text-ink-soft"
                    >
                      {caption}
                    </p>
                    {displayOptions}
                  </>
                )}
              </>
            ) : (
              <>
                <div className="flex items-center gap-1.5 px-2 py-1.5">
                  {areaTabs}
                  {!isCircuitsView && domainCapabilities.hasElectricDisplayControls && (
                    <>
                      <span className="cad-toolbar__sep shrink-0" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <PlannerModeSwitch mode={plannerMode} onSelect={setPlannerMode} />
                      </div>
                    </>
                  )}
                  <div className="ml-auto shrink-0">{searchButton}</div>
                </div>

                {viewMode === 'electric' && (
                  <div className="flex items-center border-t border-rule px-2 py-1.5">
                    <PlanViewSwitch view={planView} onSelect={setPlanView} />
                  </div>
                )}

                {!isCircuitsView && (
                  <div className="flex items-center justify-between gap-2 border-t border-rule px-2 py-1.5">
                    {zoomControls}
                    {focusButton}
                  </div>
                )}

                {showElectricDisplayControls && (
                  <>
                    <p
                      data-testid="planner-mode-caption"
                      title={caption}
                      aria-label={caption}
                      className="border-t border-rule px-2 py-1.5 text-xs text-ink-soft"
                    >
                      {caption}
                    </p>
                    {displayOptions}
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {canScrollRight && (
        <button
          type="button"
          data-testid="phone-toolbar-scroll-right"
          aria-label="Werkzeugleiste nach rechts scrollen"
          onClick={() => scrollToolbarBy(220)}
          className="planner-phone-toolbar-cue flex min-w-11 shrink-0 items-center justify-center border-l border-border bg-surface-panel text-ink-soft transition-colors hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
