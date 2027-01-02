'use client';

import type React from 'react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import Link from 'next/link';
import {
  ChevronRight,
  Cpu,
  Home,
  Layers,
  LayoutTemplate,
  MoreHorizontal,
  ScanSearch,
  SlidersHorizontal,
  Workflow,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

import { usePlannerStore } from '../../../store/usePlannerStore';
import {
  resolvePlannerDisabledReasons,
  selectDomainCapabilities,
  selectPlannerCapabilities,
  selectPlannerContentCapabilities,
} from '../../../store/plannerCapabilities';
import { useProjectLibraryStore } from '../../../store/useProjectLibraryStore';
import { useAppStore } from '../../../lib/store';
import { SaveIndicator } from './SaveIndicator';
import { PlannerDomainTablist } from './PlannerDomainTablist';
import {
  PlannerMessageSlot,
  resolvePlannerMessage,
  useDialogOpen,
  type PlannerMessage,
} from './PlannerMessageSlot';
import { getAutomationHints, usePlannerActions, type PlannerActions } from '../hooks/usePlannerActions';
import { useAutoFixReview } from '../hooks/useAutoFixReview';
import type { ValidationWarning } from '../hooks/useLiveValidation';
import {
  WithPlannerValidation,
  useSharedPlannerValidation,
  type PlannerValidationState,
} from '../hooks/usePlannerValidation';
import { VerificationSeal } from './VerificationSeal';
import { PLANNER_TEMPLATES } from '../templates';
import { PHONE_CHROME_QUERY as PHONE_CHROME_QUERY_SOURCE } from './breakpoints';
import { usePhoneSheetFocus } from './usePhoneSheetFocus';
import { hasOpenModalDialog } from './useDismissableLayer';
import { requestConfirm } from '../../ui/ConfirmDialog';
import {
  buildFindingDisplayEntries,
  nextStep as formatFindingNextStep,
  toPlainFindingText,
} from '../utils/findingPresentation';
import { useRoutingStatusView } from './routingStatusView';
import { RoutingStatusSummary } from './RoutingStatusSummary';
import { labelOfType } from '../../registry';
import { EnergyBalanceView, FloatingMetricsCard, useEnergyBalanceState } from './FloatingMetricsCard';
import { AutoFixReviewDialog } from './AutoFixReviewDialog';

/**
 * Handy-Hülle des Planers — vier Ansichten, ein Meldungsplatz, eine Fußleiste.
 *
 * Spezifikation §5–§8 („Mobile Planer Design“, PR #610) und Erweiterung §16.
 * Die Hülle hat eine andere Informationsarchitektur als Desktop und Tablet
 * (Liste statt Fläche, Ansichten statt Menüs). Sie liegt deshalb in eigenen
 * Komponenten; das Desktop-Markup (`PlannerDashboard`) bleibt unverändert.
 *
 * Grenze: `(max-width: 767px), (max-height: 500px)` — dieselbe Abfrage wie
 * beim Erscheinen der Hülle (`PlannerInner`), siehe `PHONE_CHROME_QUERY`.
 *
 * Die Zeichenfläche bleibt in JEDER Ansicht montiert und im Layout: Sie wird
 * beim Ansichtswechsel nicht ausgehängt (sonst verliert React Flow seine
 * gemessene Pane-Größe) — sie liegt unter der Ansicht und wird `inert`.
 */

export type PhoneView = 'bauteile' | 'schaltplan' | 'pruefung' | 'mehr';

export const PHONE_CHROME_QUERY = PHONE_CHROME_QUERY_SOURCE;

/**
 * Markierung der Anwendungsshell für die Handy-Hülle.
 *
 * Die Hülle bringt eigene Werkzeuge mit (Zoom, Undo, Modus, Darstellung).
 * Damit die schwebenden Canvas-Griffe (React-Flow-`Controls`, MiniMap,
 * Undo-Leiste, Experten-FAB, Modus-/Ansichtskärtchen) nicht ein zweites Mal
 * über der Fläche liegen, setzt `PlannerInner` dieses Attribut an der Shell.
 * `app/globals.css` blendet die Griffe danach aus — CSS ist hier die eine
 * Wahrheit, weil dieselbe Grenze auch `md:`-Klassen betrifft.
 */
export const PHONE_SHELL_ATTRIBUTE = 'data-phone-shell';

export const PHONE_VIEW_TESTIDS: Record<PhoneView, string> = {
  bauteile: 'nav-tab-bauteile',
  schaltplan: 'nav-tab-schaltplan',
  pruefung: 'nav-tab-pruefung',
  mehr: 'nav-tab-mehr',
};

export const PHONE_VIEW_LABELS: Record<PhoneView, string> = {
  bauteile: 'Bauteile',
  schaltplan: 'Schaltplan',
  pruefung: 'Prüfung',
  mehr: 'Mehr',
};

/** Kopfzeile: Home, Projektname, Speicherzustand — sonst nichts (Spec §5.1). */
export function PlannerPhoneHeader({ projectName }: { projectName: string }) {
  const capabilities = usePlannerStore(selectPlannerCapabilities);
  return (
    <header
      data-testid="planner-phone-header"
      className="planner-phone-header flex shrink-0 items-center gap-2 border-b border-border bg-surface-panel px-2 py-1"
    >
      <Link
        href="/"
        aria-label="Zur Startseite"
        title="Zur Startseite"
        className="cad-btn min-h-11 min-w-11 justify-center"
      >
        <Home size={18} aria-hidden="true" />
      </Link>
      <span className="min-w-0 flex-1 truncate text-center text-sm font-semibold text-foreground">
        {projectName}
      </span>
      <SaveIndicator readOnly={!capabilities.canSaveLocally} />
    </header>
  );
}

/**
 * Fußnavigation: vier Ziele, je mindestens 56 × 56 px (Spec §5.2).
 *
 * Der Badge an „Prüfung“ ist die bestehende Zahl kritischer Befunde — sie
 * steht zusätzlich im `aria-label`, damit sie nicht nur eine Farbe ist.
 * Quelle ist der bereits synchronisierte `plannerErrors`-Bestand des Stores;
 * diese Leiste rechnet bewusst keine Prüfung nach.
 */
export function PlannerPhoneNav({
  activeView,
  onSelectView,
  pendingHandoffCount = 0,
}: {
  activeView: PhoneView;
  onSelectView: (view: PhoneView) => void;
  pendingHandoffCount?: number;
}) {
  const sharedValidation = useSharedPlannerValidation();
  const storeCriticalCount = usePlannerStore(
    (state) => state.plannerErrors.filter((error) => error.severity === 'critical').length
  );
  const criticalCount = sharedValidation
    ? sharedValidation.domainWarnings.filter((warning) => warning.type === 'critical').length
    : storeCriticalCount;
  const icons: Record<PhoneView, React.ReactNode> = {
    bauteile: <Layers size={20} aria-hidden="true" />,
    schaltplan: <Workflow size={20} aria-hidden="true" />,
    pruefung: <ScanSearch size={20} aria-hidden="true" />,
    mehr: <MoreHorizontal size={20} aria-hidden="true" />,
  };
  const order: PhoneView[] = ['bauteile', 'schaltplan', 'pruefung', 'mehr'];

  return (
    <nav
      data-testid="planner-bottom-nav"
      className="planner-bottom-nav z-chrome flex shrink-0 items-center border-t border-border bg-surface-panel"
      aria-label="Planerbereiche"
    >
      {order.map((view) => {
        const active = activeView === view;
        const badge = view === 'pruefung' ? criticalCount : view === 'schaltplan' ? pendingHandoffCount : 0;
        const badgeText = badge > 9 ? '9+' : String(badge);
        const label = PHONE_VIEW_LABELS[view];
        const ariaLabel =
          badge > 0
            ? view === 'pruefung'
              ? `${label}, ${badgeText} kritisch${badge > 9 ? `, genau ${badge}` : ''}`
              : `${label}, ${badgeText} vorgemerkte ${badge === 1 ? 'Übergabe' : 'Übergaben'}${badge > 9 ? `, genau ${badge}` : ''}`
            : undefined;
        return (
          <button
            key={view}
            type="button"
            // Dynamisch, aber mit stabilem Präfix — dieselbe Kennung wie im
            // Vertragstest (`components/e2eSelectors.test.tsx`).
            data-testid={`nav-tab-${view}`}
            aria-current={active ? 'page' : undefined}
            // WCAG 2.5.3: Der Name enthält den sichtbaren Text „Prüfung 9+“; die
            // genaue Zahl steht ab zehn Befunden dahinter.
            aria-label={ariaLabel}
            onClick={() => onSelectView(view)}
            className={`relative flex min-h-14 min-w-14 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1 text-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
              active ? 'bg-accent text-foreground' : 'text-muted-foreground'
            }`}
          >
            {icons[view]}
            <span>{label}</span>{' '}
            {badge > 0 ? (
              <span
                data-testid={view === 'schaltplan' ? 'nav-tab-schaltplan-handoff-badge' : undefined}
                className={
                  view === 'schaltplan'
                    ? 'absolute top-1 right-1 flex min-h-4 min-w-4 items-center justify-center border border-copper bg-copper px-0.5 text-xs leading-none font-semibold text-paper'
                    : 'absolute top-1 right-1 flex min-h-4 min-w-4 items-center justify-center border border-border bg-surface-panel px-0.5 text-xs leading-none text-foreground'
                }
                aria-hidden="true"
              >
                {badgeText}
              </span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}

export interface PlannerPhoneViewProps {
  view: Exclude<PhoneView, 'schaltplan'>;
  actions: PlannerActions;
  validation?: PlannerValidationState;
  onSelectView: (view: PhoneView) => void;
  onOpenCatalog: () => void;
  onOpenDetail: () => void;
}

export interface PlannerPhoneLayerProps {
  view: Exclude<PhoneView, 'schaltplan'>;
  onSelectView: (view: PhoneView) => void;
  onOpenCatalog: () => void;
  onOpenDetail: () => void;
}

/**
 * Handy-Ebene: die Ansicht (falls ≠ Schaltplan).
 *
 * Der Meldungsplatz liegt NICHT hier, sondern in der Hülle (`PlannerInner`):
 * Er muss unter jeder Ansicht im Fluss stehen und die Ansicht nach oben
 * schieben; im Layer schwebte er über der Zeichenfläche (gemessen 375×667).
 *
 * Beides lag einmal HIER, weil der Platz unter JEDER Ansicht stehen muss — auch
 * unter dem Schaltplan (Spec §5.3: Verbindungshinweise benutzen denselben
 * Platz). Auf dem Desktop sitzt derselbe Platz unter der Werkzeugleiste.
 */
export function PlannerPhoneLayer(props: PlannerPhoneLayerProps) {
  return (
    <WithPlannerValidation>
      {(validation) => <PlannerPhoneLayerContent {...props} validation={validation} />}
    </WithPlannerValidation>
  );
}

function PlannerPhoneLayerContent({
  view,
  validation,
  onSelectView,
  onOpenCatalog,
  onOpenDetail,
}: PlannerPhoneLayerProps & { validation: PlannerValidationState }) {
  const actions = usePhoneActions(validation.domainWarnings);
  return (
    <div
      data-testid="planner-phone-layer"
      className="absolute inset-0 z-sheet flex min-h-0 flex-col bg-surface-panel"
    >
      {/* `flex-1` + `min-h-0`: Die Ansicht füllt die Fläche, der Meldungsplatz
          nimmt nur seine eigene Höhe. Er schiebt die Ansicht nach oben,
          statt sie zu überdecken (Spec §5.3). */}
      <PlannerPhoneView
        view={view}
        actions={actions}
        validation={validation}
        onSelectView={onSelectView}
        onOpenCatalog={onOpenCatalog}
        onOpenDetail={onOpenDetail}
      />
      {/* Der Meldungsplatz steht NICHT hier, sondern einmal in der Hülle
          (`PlannerInner`): Er muss die Ansicht nach oben schieben (Spec §5.3).
          Im Layer schwebte er über der Zeichenfläche — nach dem Schließen des
          Katalogs lag er dort bei y = 532, während der Arbeitsbereich bis
          616 px wuchs und ihn verdeckte (gemessen 375×667). */}
    </div>
  );
}

/**
 * Der EINE Meldungsplatz der Handy-Hülle.
 *
 * Reihenfolge (Spec §5.3): eine Meldung, im Fluss zwischen Ansicht und
 * Fußleiste. Ist ein Dialog offen, bleibt der Platz leer und der Text wartet
 * im Store. Eine Aktionsmeldung hat Vorrang vor dem Einstiegstext — nie
 * stehen zwei planbezogene Aussagen gleichzeitig da (AC-O2).
 */
export function PlannerPhoneMessageBar({ entryMessage }: { entryMessage: PlannerMessage | null }) {
  const message = usePlannerStore((state) => state.plannerMessage);
  const setMessage = usePlannerStore((state) => state.setPlannerMessage);
  const dialogOpen = useDialogOpen();
  return (
    <PlannerMessageSlot
      message={resolvePlannerMessage(message, entryMessage)}
      onDismiss={() => {
        if (message?.persistent || (!message && entryMessage)) {
          window.dispatchEvent(new CustomEvent('planner-dismiss-entry-notice'));
        }
        setMessage(null);
      }}
      hidden={dialogOpen}
      resolveReturnFocus={() => document.querySelector<HTMLElement>('.de-canvas[tabindex="-1"]')}
      className="planner-message-slot--phone"
    />
  );
}

function FindingNextStepLine({ warning }: { warning: ValidationWarning }) {
  const stepText = formatFindingNextStep(warning);
  const prefix = 'So löst du es: ';
  if (stepText.startsWith(prefix)) {
    return (
      <p className="mt-1.5 text-xs leading-relaxed text-foreground">
        <span className="font-bold">So löst du es:</span> {stepText.slice(prefix.length)}
      </p>
    );
  }
  return <p className="mt-1.5 text-xs leading-relaxed font-medium text-foreground">{stepText}</p>;
}

function PhoneFindingCard({
  warning,
  onShowInCanvas,
  nested = false,
}: {
  warning: ValidationWarning;
  onShowInCanvas: (warning: ValidationWarning) => void;
  nested?: boolean;
}) {
  return (
    <li className={nested ? 'rounded border border-border bg-card px-3 py-2.5' : 'px-3 py-3'}>
      <p className="text-sm font-semibold text-foreground">
        {toPlainFindingText(warning.title ?? warning.message)}
      </p>
      {warning.title && warning.message && (
        <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">{toPlainFindingText(warning.message)}</p>
      )}
      <FindingNextStepLine warning={warning} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span
          className={`text-xs font-semibold ${
            warning.type === 'critical'
              ? 'text-warn-critical'
              : warning.type === 'warning'
                ? 'text-warn-warning'
                : 'text-warn-info'
          }`}
        >
          {warning.type === 'critical' ? 'Kritisch' : warning.type === 'warning' ? 'Warnung' : 'Hinweis'}
        </span>
        {warning.focusId && (
          <button
            type="button"
            onClick={() => onShowInCanvas(warning)}
            className="cad-btn cad-btn--line min-h-11 text-xs"
          >
            Im Schaltplan zeigen
          </button>
        )}
      </div>
    </li>
  );
}

/**
 * Aktionen der Handy-Hülle — derselbe Hook wie die Chrome-Leiste, damit
 * Handler und `data-testid`s identisch bleiben (Spec §6.4). Der Hook wird nur
 * auf dem Handy aufgerufen; am Desktop bleibt es bei EINER Instanz in
 * `PlannerDashboard` (kein zweites Menümodell).
 */
function usePhoneActions(warnings: ValidationWarning[]): PlannerActions {
  const setPlannerMessage = usePlannerStore((state) => state.setPlannerMessage);
  return usePlannerActions({
    warnings,
    onFeedback: setPlannerMessage,
    onRequestReset: () => {
      if (!selectPlannerCapabilities(usePlannerStore.getState()).canResetPlan) return;
      void requestConfirm(
        'Neuen leeren Plan starten? Alle Komponenten und Leitungen werden entfernt. Du kannst die Aktion mit Strg+Z oder dem Rückgängig-Button rückgängig machen.'
      ).then((ok) => {
        if (ok && selectPlannerCapabilities(usePlannerStore.getState()).canResetPlan) {
          usePlannerStore.getState().clearPlan?.();
        }
      });
    },
  });
}

/**
 * Inhalt einer Handy-Ansicht über der (montierten) Zeichenfläche.
 *
 * Der Meldungsplatz liegt hier als letztes Flex-Kind: Er schiebt die Ansicht
 * nach oben, statt sie zu überdecken (Spec §5.3).
 */
export function PlannerPhoneView({
  view,
  actions,
  validation,
  onSelectView,
  onOpenCatalog,
  onOpenDetail,
}: PlannerPhoneViewProps) {
  const viewSectionRef = useRef<HTMLElement>(null);
  const pendingInViewFocusRef = useRef(false);

  const handleInViewSelect = useCallback(
    (nextView: PhoneView) => {
      pendingInViewFocusRef.current = nextView !== 'schaltplan' && nextView !== view;
      onSelectView(nextView);
    },
    [onSelectView, view]
  );

  useEffect(() => {
    if (!pendingInViewFocusRef.current) return;
    pendingInViewFocusRef.current = false;
    if (hasOpenModalDialog()) return;
    viewSectionRef.current?.focus({ preventScroll: true });
  }, [view]);

  return (
    <section
      ref={viewSectionRef}
      tabIndex={-1}
      data-testid="planner-phone-view"
      data-phone-view={view}
      aria-label={PHONE_VIEW_LABELS[view]}
      className="planner-phone-view flex min-h-0 flex-1 flex-col focus:outline-none"
    >
      {view === 'bauteile' && <PhonePartsList onOpenCatalog={onOpenCatalog} onOpenDetail={onOpenDetail} />}
      {view === 'pruefung' &&
        (validation ? (
          <PhoneCheckView validation={validation} onSelectView={handleInViewSelect} />
        ) : (
          <WithPlannerValidation>
            {(resolved) => <PhoneCheckView validation={resolved} onSelectView={handleInViewSelect} />}
          </WithPlannerValidation>
        ))}
      {view === 'mehr' && <PhoneMoreView actions={actions} onSelectView={handleInViewSelect} />}
    </section>
  );
}

/** Ansicht **Bauteile** — Startansicht (Spec §6.1), gesetzte Bauteile des Bereichs. */
function PhonePartsList({
  onOpenCatalog,
  onOpenDetail,
}: {
  onOpenCatalog: () => void;
  onOpenDetail: () => void;
}) {
  const nodes = usePlannerStore((state) => state.nodes);
  const waterNodes = usePlannerStore((state) => state.waterNodes);
  const edges = usePlannerStore((state) => state.edges);
  const waterEdges = usePlannerStore((state) => state.waterEdges);
  const viewMode = usePlannerStore((state) => state.viewMode);
  const planView = usePlannerStore((state) => state.planView ?? 'detail');
  const setViewMode = usePlannerStore((state) => state.setViewMode);
  const selectedNodes = usePlannerStore((state) => state.selectedNodes);
  const setSelectedNodes = usePlannerStore((state) => state.setSelectedNodes);
  const setSelectedEdges = usePlannerStore((state) => state.setSelectedEdges);
  const capabilities = usePlannerStore(selectPlannerCapabilities);
  const disabledReasons = resolvePlannerDisabledReasons({
    readOnlyShare: capabilities.isReadOnly,
    viewMode,
    planView,
  });
  const paletteDisabled = !capabilities.canUseComponentPalette;
  const paletteDisabledReason = paletteDisabled ? disabledReasons.componentPalette : undefined;

  const list = viewMode === 'water' ? waterNodes : nodes;
  const wires = viewMode === 'water' ? waterEdges : edges;
  const isWater = viewMode === 'water';
  const partsBaseId = useId();
  const partsPanelId = `${partsBaseId}-panel`;
  const partsTabPrefix = `${partsBaseId}-tab`;
  const activePartsTabId = `${partsTabPrefix}-${viewMode}`;
  const addDisabledReasonId = `${partsBaseId}-add-disabled-reason`;

  const domainSwitcher = (
    <PlannerDomainTablist
      variant="phone-parts"
      viewMode={viewMode}
      onSelectViewMode={setViewMode}
      panelId={partsPanelId}
      idPrefix={partsTabPrefix}
    />
  );

  if (list.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {domainSwitcher}
        <div
          id={partsPanelId}
          role="tabpanel"
          aria-labelledby={activePartsTabId}
          className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
        >
          <h2 className="text-base font-semibold text-foreground">
            {!capabilities.canMutatePlan
              ? 'Keine Bauteile im geteilten Plan'
              : isWater
                ? 'Fang mit deinem Frischwassertank an'
                : 'Fang mit deiner Batterie an'}
          </h2>
          <p className="max-w-xs text-sm text-ink-soft">
            {!capabilities.canMutatePlan
              ? 'Dieser schreibgeschützte Plan enthält aktuell keine Bauteile in dieser Ansicht.'
              : isWater
                ? 'Ein Wasserplan entsteht von der Quelle zu den Entnahmestellen. Setze zuerst einen Frischwassertank oder eine Wasserpumpe — alles Weitere baut darauf auf.'
                : 'Ein Plan entsteht von der Quelle zu den Verbrauchern. Setze zuerst eine Batterie — alles Weitere baut darauf auf.'}
          </p>
          {capabilities.canMutatePlan && (
            <>
              <button
                type="button"
                data-testid="phone-add-battery"
                onClick={onOpenCatalog}
                disabled={paletteDisabled}
                title={paletteDisabledReason}
                aria-describedby={paletteDisabledReason ? addDisabledReasonId : undefined}
                className="cad-btn cad-btn--primary min-h-11"
              >
                {isWater ? 'Wasserquelle hinzufügen' : 'Batterie hinzufügen'}
              </button>
              {paletteDisabledReason && (
                <p id={addDisabledReasonId} className="max-w-xs text-xs text-ink-soft">
                  {paletteDisabledReason}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {domainSwitcher}
      <div
        id={partsPanelId}
        role="tabpanel"
        aria-labelledby={activePartsTabId}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
          <h2 className="text-xs font-semibold tracking-wide text-ink-soft uppercase">
            {viewMode === 'water' ? 'Wasser' : 'Elektrik'} · {list.length}{' '}
            {list.length === 1 ? 'Bauteil' : 'Bauteile'} · {wires.length}{' '}
            {wires.length === 1 ? 'Leitung' : 'Leitungen'}
          </h2>
          {capabilities.canMutatePlan && (
            <button
              type="button"
              onClick={onOpenCatalog}
              disabled={paletteDisabled}
              title={paletteDisabledReason}
              aria-describedby={paletteDisabledReason ? addDisabledReasonId : undefined}
              className="cad-btn cad-btn--line min-h-11"
              data-testid="phone-add"
            >
              Hinzufügen
            </button>
          )}
        </div>
        {capabilities.canMutatePlan && paletteDisabledReason && (
          <p
            id={addDisabledReasonId}
            className="shrink-0 border-b border-border px-3 py-1.5 text-xs text-ink-soft"
          >
            {paletteDisabledReason}
          </p>
        )}
        <div className="relative flex min-h-0 flex-1 flex-col">
          <ul
            data-testid="phone-parts-list"
            className="min-h-0 flex-1 scroll-pb-6 divide-y divide-border overflow-y-auto overscroll-contain pb-6"
          >
            {list.map((node) => {
              const selected = selectedNodes.some((entry) => entry.id === node.id);
              const typeLabel = labelOfType(node.type, 'Bauteil');
              const label = String((node.data as { label?: string } | undefined)?.label ?? typeLabel);
              return (
                <li key={node.id}>
                  <button
                    type="button"
                    data-testid={`phone-part-${node.id}`}
                    aria-current={selected ? 'true' : undefined}
                    onClick={() => {
                      setSelectedNodes([node]);
                      setSelectedEdges([]);
                      onOpenDetail();
                    }}
                    className={`flex min-h-14 w-full items-center gap-2 px-3 py-2 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                      selected ? 'bg-accent' : ''
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-foreground">{label}</span>
                      <span className="block truncate text-xs text-ink-soft">{typeLabel}</span>
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-ink-soft" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-surface-panel to-transparent"
          />
        </div>
        <p
          className="shrink-0 border-t border-border px-3 py-2 text-xs text-ink-soft"
          data-testid="phone-selection-hint"
        >
          {selectedNodes.length === 0
            ? 'Zeile antippen öffnet die Eigenschaften.'
            : `${selectedNodes.length} Element${selectedNodes.length === 1 ? '' : 'e'} gewählt.`}
        </p>
      </div>
    </div>
  );
}

/**
 * Ansicht **Prüfung** — der volle Bericht als eigene Ansicht (Spec §6.3).
 *
 * Inhalt aus den bestehenden Quellen: Warnliste der Live-Validierung, Verdikt
 * und nächster Schritt der Verifikations-Engine. Dieses Modul rechnet nichts
 * nach und formuliert keine Norm.
 */
function PhoneCheckView({
  validation,
  onSelectView,
}: {
  validation: PlannerValidationState;
  onSelectView: (view: PhoneView) => void;
}) {
  const viewMode = usePlannerStore((state) => state.viewMode);
  const domainCapabilities = usePlannerStore(selectDomainCapabilities);
  const focusElement = usePlannerStore((state) => state.focusElement);
  const summary = validation.verificationSummary;
  const next = validation.nextStep;
  const warnings = validation.domainWarnings;
  const routingView = useRoutingStatusView();
  const routing = viewMode === 'electric' ? routingView : null;
  const [expandedRuleGroups, setExpandedRuleGroups] = useState<Record<string, boolean>>({});
  const displayEntries = useMemo(() => buildFindingDisplayEntries(warnings), [warnings]);
  const autoFixTriggerRef = useRef<HTMLButtonElement>(null);
  const {
    autoFixOpen,
    openAutoFixReview,
    closeAutoFixReview,
    canOpenAutoFixReview,
    canRunAutoFix,
    autoFixContext,
    handleApplyAutoFix,
  } = useAutoFixReview({ warnings, active: true });

  const showInCanvas = (warning: ValidationWarning) => {
    if (warning.focusId && warning.focusType) focusElement(warning.focusId, warning.focusType);
    onSelectView('schaltplan');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-border px-3 py-2.5">
        <h2 className="text-sm font-bold text-foreground">Prüfung</h2>
        {domainCapabilities.hasElectricalVerification ? (
          <>
            <p
              className={`text-xs font-semibold ${summary.tone === 'bad' ? 'text-warn-critical' : 'text-moss'}`}
              data-testid="phone-check-verdict"
            >
              {summary.label}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">{next}</p>
            {/* Siegel und Prüfbericht: Am Desktop sitzt das Siegel in der
                Werkzeugleiste, die es in der Hülle nicht gibt (Spec §5.2). Ohne
                diesen Zugang wäre der Bericht — Verdikt, Abdeckung, Modellgrenzen,
                Zertifikat — auf dem Handy unerreichbar; die Fußleiste trägt nur die
                Zahl. Dasselbe Bauteil, dieselbe Zusammenfassung, kein zweiter
                Rechenweg. */}
            <div className="mt-2.5">
              <VerificationSeal summary={summary} nextStep={next} variant="panel" />
            </div>
          </>
        ) : (
          <p className="mt-0.5 text-xs leading-relaxed text-ink-soft" data-testid="phone-check-water-note">
            Im Wasserplan gibt es kein elektrisches Prüfsiegel — unten stehen die Hinweise zum Wassersystem.
          </p>
        )}
        {canOpenAutoFixReview && (
          <div className="mt-2.5 border-t border-border pt-2.5">
            <Button
              ref={autoFixTriggerRef}
              type="button"
              variant="outline"
              data-testid="open-auto-fix-review"
              onClick={openAutoFixReview}
              className="min-h-11 w-full justify-center gap-2 text-xs font-semibold"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              Korrektur-Vorschau öffnen
            </Button>
          </div>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        {viewMode === 'electric' && (
          <div className="shrink-0 border-b border-border px-3 py-2">
            <FloatingMetricsCard mobile />
          </div>
        )}
        {routing && (
          <div className="shrink-0 border-b border-border px-3 py-2">
            <RoutingStatusSummary view={routing} headingAs="h3" />
          </div>
        )}
        {displayEntries.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="text-sm font-semibold text-foreground">Keine offenen Befunde.</p>
            <p className="max-w-xs text-xs text-ink-soft">
              Der Bericht wird bei jeder Änderung neu gerechnet. Was der Plan nicht entscheiden kann, steht
              als Lücke im Bericht — nicht als „in Ordnung“.
            </p>
          </div>
        ) : (
          <ul data-testid="phone-check-list" className="divide-y divide-border">
            {displayEntries.map((entry) => {
              if (entry.kind === 'single') {
                return (
                  <PhoneFindingCard
                    key={entry.warning.id}
                    warning={entry.warning}
                    onShowInCanvas={showInCanvas}
                  />
                );
              }
              const representative = entry.warnings[0]!;
              const isExpanded = Boolean(expandedRuleGroups[entry.key]);
              const groupToneClass =
                representative.type === 'critical'
                  ? 'border-warn-critical-border bg-warn-critical-bg'
                  : representative.type === 'warning'
                    ? 'border-warn-warning-border bg-warn-warning-bg'
                    : 'border-warn-info-border bg-warn-info-bg';
              return (
                <li
                  key={`group-${entry.key}`}
                  data-testid={`phone-check-group-${entry.key}`}
                  className={`rounded border px-3 py-3 ${groupToneClass}`}
                >
                  <span className="inline-block rounded bg-muted px-2 py-0.5 font-mono text-xs font-semibold text-foreground">
                    {entry.warnings.length}× gleichartiger Hinweis
                  </span>
                  <p className="mt-1.5 text-sm font-bold text-foreground">
                    {toPlainFindingText(representative.title ?? representative.message)}
                  </p>
                  {!isExpanded && representative.title && representative.message && (
                    <p className="mt-1 text-xs leading-relaxed text-ink-soft">
                      {toPlainFindingText(representative.message)}
                    </p>
                  )}
                  <FindingNextStepLine warning={representative} />
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedRuleGroups((prev) => ({ ...prev, [entry.key]: !prev[entry.key] }))
                    }
                    aria-expanded={isExpanded}
                    className="cad-btn cad-btn--line mt-2.5 min-h-11 text-xs"
                  >
                    {isExpanded
                      ? 'Einzelne Leitungen einklappen'
                      : `Alle ${entry.warnings.length} betroffenen Stellen einzeln anzeigen`}
                  </button>
                  {isExpanded && (
                    <ul className="mt-2.5 flex flex-col gap-2 border-t border-border pt-2.5">
                      {entry.warnings.map((warning) => (
                        <PhoneFindingCard
                          key={warning.id}
                          warning={warning}
                          onShowInCanvas={showInCanvas}
                          nested
                        />
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {viewMode === 'water' && (
        <p className="shrink-0 border-t border-border px-3 py-2 text-xs text-ink-soft">
          Wasserplan: Es gelten die Wasser-Hinweise; die elektrische Trassenprüfung läuft hier nicht.
        </p>
      )}
      <AutoFixReviewDialog
        open={autoFixOpen && canRunAutoFix}
        onClose={closeAutoFixReview}
        plan={autoFixContext?.plan ?? null}
        nodes={autoFixContext?.nodes ?? []}
        edges={autoFixContext?.edges ?? []}
        routeLengthPxByEdgeId={autoFixContext?.routeLengthPxByEdgeId}
        canMutatePlan={canRunAutoFix}
        onApply={handleApplyAutoFix}
        returnFocusRef={autoFixTriggerRef}
      />
    </div>
  );
}

function PhoneEnergyBalanceSheet({
  onClose,
  sheetRef,
}: {
  onClose: () => void;
  sheetRef?: RefObject<HTMLDivElement | null>;
}) {
  const state = useEnergyBalanceState();

  return (
    <div
      ref={sheetRef}
      tabIndex={-1}
      data-testid="phone-energy-balance-sheet"
      role="region"
      aria-label="Energiebilanz"
      className="flex min-h-0 flex-1 flex-col bg-surface-panel focus:outline-none"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-foreground">Energiebilanz</h2>
          <p className="text-xs text-ink-soft">Tagesbilanz & 5-Tage-Batterieverlauf</p>
        </div>
        <button
          type="button"
          data-testid="phone-energy-balance-close"
          onClick={onClose}
          aria-label="Energiebilanz schließen"
          className="cad-btn min-h-11 min-w-11 justify-center"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain p-3 pb-6">
        {state.nodes.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center">
            <p className="text-sm font-semibold text-foreground">Noch keine Bauteile im Plan.</p>
            <p className="max-w-xs text-xs text-ink-soft">
              Füge zuerst eine Batterie und Verbraucher hinzu, um Tagesverbrauch, Solarertrag und 5-Tage-SoC
              zu berechnen.
            </p>
          </div>
        ) : (
          <EnergyBalanceView state={state} showHeading={false} />
        )}
      </div>
    </div>
  );
}

/**
 * Ansicht **Mehr** — die einzige Stelle für Plan-Aktionen (Spec §6.4).
 *
 * Quelle ist `usePlannerActions` im Elternbauteil: dieselben Handler und
 * `data-testid`s wie Desktop, hier genau einmal sichtbar (AC-K1).
 */
function PhoneMoreView({
  actions,
  onSelectView,
}: {
  actions: PlannerActions;
  onSelectView: (view: PhoneView) => void;
}) {
  const detailLevel = usePlannerStore((state) => state.detailLevel);
  const setDetailLevel = usePlannerStore((state) => state.setDetailLevel);
  const season = usePlannerStore((state) => state.season);
  const setSeason = usePlannerStore((state) => state.setSeason);
  const storeCapabilities = usePlannerStore(selectPlannerCapabilities);
  const storeDomainCapabilities = usePlannerStore(selectDomainCapabilities);
  const storeContentCapabilities = usePlannerStore(selectPlannerContentCapabilities);
  const storePlanView = usePlannerStore((state) => state.planView ?? 'detail');
  const capabilities = actions.capabilities ?? storeCapabilities;
  const domainCapabilities = actions.domainCapabilities ?? storeDomainCapabilities;
  const isSingleLineView =
    actions.isSingleLineView ??
    (domainCapabilities.viewMode === 'electric' && storePlanView === 'single-line');
  const isCircuitsView =
    actions.isCircuitsView ?? (domainCapabilities.viewMode === 'electric' && storePlanView === 'circuits');
  const planView = isCircuitsView ? 'circuits' : isSingleLineView ? 'single-line' : 'detail';
  const disabledReasons =
    actions.disabledReasons ??
    resolvePlannerDisabledReasons({
      readOnlyShare: capabilities.isReadOnly,
      viewMode: domainCapabilities.viewMode,
      planView,
      hasActiveNodes: storeContentCapabilities.hasActiveNodes,
      hasRoutableEdges: storeContentCapabilities.hasRoutableEdges,
      busy: actions.busy,
      hasSelectedNodes: !actions.copyDisabled && !actions.duplicateDisabled,
      canPaste: !actions.pasteDisabled,
    });
  const automationHints =
    actions.automationHints ??
    getAutomationHints({
      readOnlyShare: capabilities.isReadOnly,
      domainCapabilities,
      isSingleLineView,
      isCircuitsView,
      hasActiveNodes: storeContentCapabilities.hasActiveNodes,
      hasRoutableEdges: storeContentCapabilities.hasRoutableEdges,
      busy: actions.busy,
    });
  const isAutoWireDisabled =
    actions.autoWireMenuDisabled ?? (actions.autoWireDisabled || actions.busy !== null);
  const isLayoutDisabled = actions.layoutMenuDisabled ?? (actions.layoutDisabled || actions.busy !== null);
  const isOptimizeRoutingDisabled =
    actions.optimizeRoutingMenuDisabled ?? (actions.optimizeRoutingDisabled || actions.busy !== null);
  const isExportDisabled =
    actions.exportMenuDisabled ?? (actions.exportDisabled || actions.busy === 'export');
  const setHasOnboarded = useAppStore((state) => state.setHasOnboarded);
  const [resetOpen, setResetOpen] = useState(false);
  const [energyBalanceOpen, setEnergyBalanceOpen] = useState(false);
  const energyBalanceTriggerRef = useRef<HTMLButtonElement>(null);
  const energyBalanceSheetRef = useRef<HTMLDivElement>(null);
  const isEnergyBalanceSheetOpen = domainCapabilities.viewMode === 'electric' && energyBalanceOpen;
  const closeEnergyBalance = useCallback(() => setEnergyBalanceOpen(false), []);

  usePhoneSheetFocus({
    open: isEnergyBalanceSheetOpen,
    sheetRef: energyBalanceSheetRef,
    onClose: closeEnergyBalance,
    returnFocusTo: energyBalanceTriggerRef,
  });

  if (isEnergyBalanceSheetOpen) {
    return <PhoneEnergyBalanceSheet sheetRef={energyBalanceSheetRef} onClose={closeEnergyBalance} />;
  }

  const row = (
    label: string,
    hint: string | undefined,
    onClick: () => void,
    testId: string,
    disabled = false
  ) => (
    <button
      key={testId}
      ref={testId === 'phone-energy-balance' ? energyBalanceTriggerRef : undefined}
      type="button"
      data-testid={testId}
      disabled={disabled}
      title={disabled ? hint || undefined : undefined}
      onClick={onClick}
      className="flex min-h-12 w-full items-center gap-3 border-b border-border px-3 py-2 text-left text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span className="min-w-0 flex-1">
        <span className="block">{label}</span>
        {hint && <span className="block text-xs text-ink-soft">{hint}</span>}
      </span>
      <ChevronRight size={16} className="shrink-0 text-ink-soft" aria-hidden="true" />
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-border px-3 py-2">
        <h2 className="text-sm font-bold text-foreground">Mehr</h2>
        <p className="text-xs text-ink-soft">Aktionen und Einstellungen — alles an einem Ort.</p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4">
        {domainCapabilities.viewMode === 'electric' && (
          <section aria-label="Energie">
            <p className="px-3 pt-3 text-xs font-semibold tracking-wide text-ink-soft uppercase">Energie</p>
            {row(
              'Energiebilanz',
              'Tagesverbrauch, Solarertrag & 5-Tage-SoC',
              () => setEnergyBalanceOpen(true),
              'phone-energy-balance'
            )}
          </section>
        )}

        <section aria-label="Automatik">
          <p className="px-3 pt-3 text-xs font-semibold tracking-wide text-ink-soft uppercase">Automatik</p>
          {capabilities.canMutatePlan &&
            row(
              'Automatisch verbinden',
              automationHints.autoWire,
              actions.runAutoWire,
              'action-autowire',
              isAutoWireDisabled
            )}
          {capabilities.canMutatePlan &&
            row(
              'Anordnung anpassen',
              automationHints.layoutV2,
              () => void actions.runLayoutV2(),
              'action-layout-v2-menu',
              isLayoutDisabled
            )}
          {capabilities.canMutatePlan &&
            row(
              'Kabelwege optimieren',
              automationHints.optimizeRouting,
              actions.runOptimizeRouting,
              'action-optimize-routing',
              isOptimizeRoutingDisabled
            )}
          {row(
            'Prüfung',
            'Befunde und Empfehlungen',
            () => {
              actions.runCheck();
              onSelectView('pruefung');
            },
            'action-check'
          )}
          {capabilities.canMutatePlan &&
            row(
              'Am Raster ausrichten',
              automationHints.gridLayout,
              actions.runGridLayout,
              'action-layout',
              isLayoutDisabled
            )}
        </section>

        {capabilities.canMutatePlan && domainCapabilities.canLoadTemplates && (
          <section aria-label="Vorlagen">
            <p className="px-3 pt-3 text-xs font-semibold tracking-wide text-ink-soft uppercase">Vorlagen</p>
            <div className="px-3 py-2">
              <button
                type="button"
                data-testid="action-template-ebl-wizard"
                onClick={actions.openEblWizard}
                className="mb-2 flex w-full items-start gap-2.5 border border-l-[3px] border-control-border border-l-oxide bg-surface-raised px-3 py-2.5 text-left text-sm transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <Cpu size={16} className="mt-0.5 shrink-0 text-oxide" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-foreground">EBL-Umrüstung planen</span>
                  <span className="block text-xs text-ink-soft">
                    Schaudt EBL oder CBE DS300 in 4 Schritten auf LiFePO4, Ladebooster und Solar umrüsten.
                  </span>
                </span>
                <ChevronRight size={16} className="shrink-0 self-center text-ink-soft" aria-hidden="true" />
              </button>
              {PLANNER_TEMPLATES.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  data-testid={`action-template-${template.id}`}
                  onClick={() => actions.loadTemplate(template.id)}
                  className="mb-2 flex w-full items-start gap-2 border border-control-border bg-surface-panel px-3 py-2 text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <LayoutTemplate size={16} className="mt-0.5 shrink-0 text-oxide" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{template.label}</span>
                    <span className="block text-xs text-ink-soft">{template.description}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {capabilities.canMutatePlan && (
          <section aria-label="Bearbeiten">
            <p className="px-3 pt-3 text-xs font-semibold tracking-wide text-ink-soft uppercase">
              Bearbeiten
            </p>
            {row(
              'Kopieren',
              !capabilities.canEditGraphElements || actions.copyDisabled
                ? disabledReasons.copyOrDuplicate
                : 'Ausgewählte Bauteile in die Zwischenablage kopieren',
              actions.copySelected,
              'action-copy',
              !capabilities.canEditGraphElements || actions.copyDisabled
            )}
            {row(
              'Einfügen',
              !capabilities.canEditGraphElements || actions.pasteDisabled
                ? disabledReasons.paste
                : 'Bauteile aus der Zwischenablage einfügen',
              actions.pasteClipboard,
              'action-paste',
              !capabilities.canEditGraphElements || actions.pasteDisabled
            )}
            {row(
              'Duplizieren',
              !capabilities.canEditGraphElements || actions.duplicateDisabled
                ? disabledReasons.copyOrDuplicate
                : 'Ausgewählte Bauteile direkt verdoppeln',
              actions.duplicateSelected,
              'action-duplicate',
              !capabilities.canEditGraphElements || actions.duplicateDisabled
            )}
          </section>
        )}

        <section aria-label="Ausgabe">
          <p className="px-3 pt-3 text-xs font-semibold tracking-wide text-ink-soft uppercase">Ausgabe</p>
          {row('Stückliste', '', actions.openBom, 'action-bom')}
          {row(
            'Kabelplan',
            !domainCapabilities.hasKabelplan
              ? disabledReasons.kabelplan
              : 'Leitungsliste, Querschnitte und Kabelschuhe',
            () => {
              if (!domainCapabilities.hasKabelplan) return;
              if (typeof actions.toggleKabelplan === 'function') {
                actions.toggleKabelplan();
                return;
              }
              const current = usePlannerStore.getState();
              if (current.planView === 'circuits') {
                current.setPlanView?.(current.lastCanvasView ?? 'detail');
              }
              current.setKabelplanOpen?.(true);
            },
            'action-kabelplan',
            !domainCapabilities.hasKabelplan
          )}
          {row(
            'Plan als Bild exportieren',
            isExportDisabled
              ? (disabledReasons.exportPlanHint ?? 'PNG, für Foren und Doku')
              : 'PNG, für Foren und Doku',
            () => void actions.exportImage(),
            'action-export-image',
            isExportDisabled
          )}
          {row(
            'Plan als Vektorgrafik exportieren (SVG)',
            isExportDisabled
              ? (disabledReasons.exportPlanHint ?? 'Skalierbarer Schaltplan für Druck & Doku')
              : 'Skalierbarer Schaltplan für Druck & Doku',
            () => void actions.exportSvg(),
            'action-export-svg',
            isExportDisabled
          )}
          {row(
            'Pinterest-Pin exportieren (2:3, 1000 × 1500)',
            isExportDisabled
              ? (disabledReasons.exportPlanHint ?? 'Hochformat-Karte zum Teilen oder Hochladen')
              : 'Hochformat-Karte zum Teilen oder Hochladen',
            () => void actions.exportPinterest(),
            'action-export-pinterest',
            isExportDisabled
          )}
          {row(
            'Teilen & Forum-Export…',
            'Nur-Lese-Link & Forum-Markdown',
            () => void actions.sharePlan(),
            'action-share-plan'
          )}
          {row('Projekt speichern (.json)', '', actions.saveProject, 'action-project-save')}
          {capabilities.canMutatePlan &&
            row('Projekt öffnen (.json)', '', () => void actions.openProject(), 'action-project-open')}
          {/* Kein zweiter Katalog-Einstieg: „Hinzufügen“ steht genau einmal in
              der Ansicht **Bauteile** (Spec §6.1, AC-K1). */}
        </section>

        {(domainCapabilities.hasCardDetailLevel || domainCapabilities.hasSeasonSelection) && (
          <section aria-label="Darstellung">
            <p className="px-3 pt-3 text-xs font-semibold tracking-wide text-ink-soft uppercase">
              Darstellung
            </p>
            {domainCapabilities.hasCardDetailLevel &&
              row(
                detailLevel === 'detail' ? 'Messwerte ausblenden' : 'Messwerte einblenden',
                isCircuitsView ? disabledReasons.schematicViewOnly : 'Detailgrad der Bauteilkarte',
                () => {
                  if (isCircuitsView) return;
                  setDetailLevel(detailLevel === 'detail' ? 'overview' : 'detail');
                },
                'phone-detail-level',
                isCircuitsView
              )}
            {domainCapabilities.hasSeasonSelection && (
              <div className="flex gap-2 border-b border-border px-3 py-2">
                <button
                  type="button"
                  onClick={() => setSeason('summer')}
                  aria-pressed={season === 'summer'}
                  className={`cad-btn min-h-11 flex-1 ${season === 'summer' ? 'cad-btn--active' : 'cad-btn--line'}`}
                >
                  Sommer
                </button>
                <button
                  type="button"
                  onClick={() => setSeason('winter')}
                  aria-pressed={season === 'winter'}
                  className={`cad-btn min-h-11 flex-1 ${season === 'winter' ? 'cad-btn--active' : 'cad-btn--line'}`}
                >
                  Winter
                </button>
              </div>
            )}
          </section>
        )}

        <section aria-label="Hilfe">
          <p className="px-3 pt-3 text-xs font-semibold tracking-wide text-ink-soft uppercase">Hilfe</p>
          {row(
            'Hilfe & Fachwissen',
            'Experten-Panel',
            () => window.dispatchEvent(new CustomEvent('planner-open-expert-panel')),
            'action-help'
          )}
          {row('Tastaturkürzel', '', actions.openShortcuts, 'action-shortcuts')}
          {row(
            'Einführung erneut öffnen',
            !capabilities.canOpenOnboarding ? disabledReasons.mutatePlan : '',
            () => {
              if (!selectPlannerCapabilities(usePlannerStore.getState()).canOpenOnboarding) return;
              setHasOnboarded(false);
              window.dispatchEvent(new CustomEvent('planner-open-onboarding'));
            },
            'phone-onboarding',
            !capabilities.canOpenOnboarding
          )}
        </section>

        {(capabilities.canSwitchProject || capabilities.canResetPlan) && (
          <section aria-label="Plan">
            <p className="px-3 pt-3 text-xs font-semibold tracking-wide text-ink-soft uppercase">Plan</p>
            {capabilities.canSwitchProject &&
              row(
                'Projekte',
                'Gespeicherte Pläne wechseln, duplizieren oder neu anlegen',
                () => {
                  if (!selectPlannerCapabilities(usePlannerStore.getState()).canSwitchProject) return;
                  useProjectLibraryStore.getState().openModal();
                },
                'action-projects'
              )}
            {capabilities.canResetPlan &&
              row(
                'Neuen leeren Plan starten',
                'Fragt vor dem Ersetzen',
                () => setResetOpen(true),
                'action-reset'
              )}
            {resetOpen && capabilities.canResetPlan && (
              <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-raised px-3 py-2">
                <span className="min-w-0 flex-1 text-xs text-ink-soft">Neuen leeren Plan starten?</span>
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
                    const store = usePlannerStore.getState();
                    if (!selectPlannerCapabilities(store).canResetPlan) {
                      setResetOpen(false);
                      return;
                    }
                    store.clearPlan?.();
                    setResetOpen(false);
                    const after = usePlannerStore.getState();
                    if (
                      selectPlannerCapabilities(after).canResetPlan &&
                      after.nodes.length === 0 &&
                      after.waterNodes.length === 0
                    ) {
                      // Dieselbe Rückmeldung wie am Desktop (`PlannerDashboard`):
                      // Ohne sie bleibt die Einstiegsmeldung stehen, obwohl der
                      // Plan leer ist (im Handy-Lauf gemessen). Der Meldungsplatz
                      // liegt in der Hülle und zeigt sie sofort.
                      store.setPlannerMessage?.({
                        type: 'success',
                        message: 'Leerer Plan gestartet.',
                        actionLabel: 'Rückgängig',
                        onAction: store.undo,
                      });
                    }
                  }}
                  className="cad-btn cad-btn--line min-h-11 border-destructive text-destructive"
                >
                  Plan leeren
                </button>
              </div>
            )}
          </section>
        )}

        <section aria-label="Am Desktop verfügbar" className="px-3 py-3">
          <p className="text-xs font-semibold tracking-wide text-ink-soft uppercase">Am Desktop verfügbar</p>
          <ul className="mt-1 list-disc pl-5 text-xs leading-relaxed text-ink-soft">
            <li>MiniMap und Werkzeugleiste mit Zoom</li>
            <li>Eigenschaften als feste Spalte neben dem Plan</li>
            <li>Menüleiste mit Datei, Bearbeiten, Ansicht, Werkzeuge, Planung, Hilfe</li>
            <li>Vollständige Statuszeile unter dem Plan</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
