'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore as useFlowStore } from '@xyflow/react';
import {
  ChevronLeft,
  ChevronRight,
  Droplets,
  Frame,
  Minimize2,
  Redo2,
  Search,
  Undo2,
  Zap,
} from 'lucide-react';

import { usePlannerStore } from '../../../store/usePlannerStore';
import { selectDomainCapabilities, selectPlannerCapabilities } from '../../../store/plannerCapabilities';
import { CanvasDisplayOptions } from './CanvasDisplayOptions';
import { PlannerModeSwitch } from './PlannerModeSwitch';
import { PlanViewSwitch } from './PlanViewSwitch';
import { OPEN_CANVAS_SEARCH_EVENT } from '../utils/canvasSearch';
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
 * Zwei Zeilen im Hochformat: Verlauf/Zoom, dann Planbereich und Modus. Im
 * flachen Querformat (Höhe ≤ 500 px) bleibt es eine waagerecht scrollbare
 * Zeile. „Darstellung“ ist ein zugeklappter Bereich DIESER Zone: Aufklappen
 * vergrößert die Zone und verkleinert die Fläche — es entsteht kein
 * `fixed`-Popover über dem Plan.
 *
 * Die Modus-Erklärung steht als eine gekürzte Zeile hier (voller Satz in
 * `title` und `aria-label`), damit das schwebende Kärtchen im Canvas auf dem
 * Handy entfallen kann.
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
  const [displayOpen, setDisplayOpen] = useState(false);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const selectionCount = usePlannerStore((state) => state.selectedNodes.length + state.selectedEdges.length);

  const isSingleLineView = viewMode === 'electric' && planView === 'single-line';
  const isCircuitsView = viewMode === 'electric' && planView === 'circuits';
  const showElectricDisplayControls = !isCircuitsView && domainCapabilities.hasElectricDisplayControls;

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
  }, [updateScrollCues, viewMode, planView, displayOpen]);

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
      className={`cad-btn cad-btn--line min-h-11 shrink-0 ${isCircuitsView ? 'ml-auto' : ''}`}
    >
      Details{selectionCount > 0 ? ` (${selectionCount})` : ''}
    </button>
  );

  return (
    <div className="planner-phone-toolbar-wrap relative flex min-w-0 shrink-0 items-stretch border-b border-border bg-surface-panel">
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
        // Die Zone liegt IM Fluss und darf die Fläche nicht auffressen. Im
        // flachen Querformat (393 px hoch) schob der aufgeklappte Bereich
        // „Darstellung“ die Zeichenfläche auf 0 px und lief unter die Fußleiste
        // (gemessen 852×393). Deshalb scrollt die Zone ab einer Höhengrenze in
        // sich (`overscroll-behavior: contain`) — der Deckel setzt CSS, weil er
        // von der Fensterhöhe abhängt (33dvh, nie bis zur Fußleiste).
        className="planner-phone-toolbar flex min-w-0 flex-1 flex-col overflow-x-auto overflow-y-auto overscroll-contain bg-surface-panel"
      >
        {/*
        Hochformat: Die Zeile BRICHT UM, statt seitlich zu scrollen (Spec §6.2
        sieht Scrollen nur im flachen Querformat vor). Bei 320 px passen neun
        Knöpfe à 44 px nicht in eine Zeile; „Übersicht“ und „Darstellung“
        lagen hinter dem rechten Rand (gemessen: rechte Kante 339 bzw. 494 px
        im 320-px-Fenster) und waren damit unerreichbar. Im Querformat bleibt
        es bei EINER Zeile, dort scrollt sie waagerecht.
      */}
        <div className="flex flex-wrap items-center gap-1 overflow-x-auto overscroll-x-contain px-2 py-1">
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
          <span className="cad-toolbar__sep shrink-0" aria-hidden="true" />
          <button
            type="button"
            data-testid="phone-search"
            onClick={() => window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT))}
            aria-label="Im Plan suchen"
            aria-pressed={isCanvasSearchOpen}
            title="Im Plan suchen"
            className={`cad-btn min-h-11 min-w-11 shrink-0 justify-center ${
              isCanvasSearchOpen ? 'cad-btn--active' : 'cad-btn--line'
            }`}
          >
            <Search size={18} aria-hidden="true" />
          </button>
          {isCircuitsView ? (
            <>
              {areaTabs}
              {detailButton}
            </>
          ) : (
            <>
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
              <button
                type="button"
                // Alte Kennung bewusst beibehalten: Die E2E-Suite misst „Übersicht“
                // seit der ersten Handy-Runde unter `mobile-overview`; die Aktion
                // ist dieselbe (`planner-fit-view`, volle Ansicht).
                data-testid="mobile-overview"
                onClick={onFitView}
                className="cad-btn cad-btn--line min-h-11 shrink-0"
              >
                Übersicht
              </button>
              {/*
              Eigenschaften der Auswahl. Im Handy-Entwurf öffnete ein ZWEITES
              Antippen auf dem Schaltplan das Detail (Spec §7); auf einer
              Zeichenfläche mit Pan- und Verbindungsgesten ist ein Doppeltipp
              jedoch nicht verlässlich von „zwei Verbindungsversuchen“ zu
              unterscheiden. Der Weg ist deshalb ein sichtbarer Knopf — dieselbe
              Ebene, dieselbe Store-Auswahl, nur ohne Gestenrisiko.
            */}
              {detailButton}
              {domainCapabilities.hasElectricDisplayControls && (
                <button
                  type="button"
                  data-testid="phone-display-toggle"
                  aria-expanded={displayOpen}
                  aria-controls="phone-display-options"
                  onClick={() => setDisplayOpen((open) => !open)}
                  className="cad-btn cad-btn--line min-h-11 shrink-0"
                >
                  Darstellung
                </button>
              )}
              <button
                type="button"
                data-testid="phone-focus-toggle"
                aria-pressed={focusMode}
                aria-label={focusMode ? 'Fokusmodus verlassen' : 'Vollbild (Fokusmodus)'}
                onClick={() => setFocusMode(!focusMode)}
                className="cad-btn cad-btn--line min-h-11 min-w-11 shrink-0 justify-center"
              >
                {focusMode ? (
                  <Minimize2 size={18} aria-hidden="true" />
                ) : (
                  <Frame size={18} aria-hidden="true" />
                )}
              </button>
            </>
          )}
        </div>

        {!isCircuitsView && (
          <div className="flex items-center gap-1 border-t border-rule px-2 py-1">
            {areaTabs}
            {domainCapabilities.hasElectricDisplayControls && (
              <>
                <span className="cad-toolbar__sep shrink-0" aria-hidden="true" />
                <div className="min-w-0 shrink-0">
                  <PlannerModeSwitch mode={plannerMode} onSelect={setPlannerMode} />
                </div>
              </>
            )}
          </div>
        )}

        {viewMode === 'electric' && (
          <div className="flex items-center border-t border-rule px-2 py-1">
            <PlanViewSwitch view={planView} onSelect={setPlanView} />
          </div>
        )}

        {showElectricDisplayControls && (
          <p
            data-testid="planner-mode-caption"
            title={caption}
            aria-label={caption}
            className="truncate border-t border-rule px-2 py-1 text-xs text-ink-soft"
          >
            {caption}
          </p>
        )}

        {showElectricDisplayControls && displayOpen && (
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
