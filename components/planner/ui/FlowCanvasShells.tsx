import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { Controls, MiniMap, Panel, type AriaLabelConfig } from '@xyflow/react';
import { Map as MapIcon } from 'lucide-react';

import { cssToken } from '../../edges/utils/edgeColors';
import { isPresentationOnlyNode } from '../../edges/utils/routableNodes';
import { EmptyState } from '../../ui/EmptyState';
import { WATER_VERIFICATION_SCOPE_LONG } from '../../../lib/water/verificationScope';
import { requestAutoFit } from '../../../lib/planner/viewportIntent';
import {
  selectPlannerCapabilities,
  type PlannerCapabilities,
  type PlannerDisabledReasons,
} from '../../../store/plannerCapabilities';
import type { PlannerDetailLevel, PlannerMode, PlanView } from '../../../store/slices/types';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { usePlannerDarkMode } from '../hooks/usePlannerTheme';
import { useSaveFailure } from '../hooks/useSaveFailure';
import { type Domain, nodeMinimapColorFrom, resolveMinimapPalette } from '../utils/domainFilter';
import { ensureBomModalOpenPending, hasPendingBomModalOpen } from '../utils/modalEvents';
import { saveFailureNotice } from '../utils/saveFailureText';
import { CanvasDisplayOptions } from './CanvasDisplayOptions';
import { CanvasSearchBar, type createCanvasSearchSession } from './CanvasSearchBar';
import { FloatingMetricsCard } from './FloatingMetricsCard';
import { PlanViewSwitch } from './PlanViewSwitch';
import { PlannerModeSwitch } from './PlannerModeSwitch';
import { RecoverySnapshotsPanel } from './RecoverySnapshotsPanel';

export const FLOW_ARIA_LABEL_CONFIG = {
  'node.a11yDescription.default':
    'Eingabe oder Leertaste wählt ein Bauteil aus. Entf öffnet die Löschbestätigung; Escape hebt die Auswahl auf.',
  'node.a11yDescription.keyboardDisabled':
    'Eingabe oder Leertaste wählt ein Bauteil aus. Danach verschieben Pfeiltasten das ausgewählte Bauteil. Entf öffnet die Löschbestätigung; Escape hebt die Auswahl auf.',
  'node.a11yDescription.ariaLiveMessage': ({ direction, x, y }) => {
    const directionName: Record<string, string> = {
      up: 'nach oben',
      down: 'nach unten',
      left: 'nach links',
      right: 'nach rechts',
    };
    return `Bauteil ${directionName[direction] ?? direction} verschoben. Neue Position: x ${x}, y ${y}.`;
  },
  'edge.a11yDescription.default':
    'Eingabe oder Leertaste wählt eine Leitung aus. Entf öffnet die Löschbestätigung; Escape hebt die Auswahl auf.',
  'controls.ariaLabel': 'Steuerung der Planansicht',
  'controls.zoomIn.ariaLabel': 'Ansicht vergrößern',
  'controls.zoomOut.ariaLabel': 'Ansicht verkleinern',
  'controls.fitView.ariaLabel': 'Ganzen Plan einpassen',
  'controls.interactive.ariaLabel': 'Interaktion umschalten',
  'minimap.ariaLabel': 'Planübersicht',
  'handle.ariaLabel': 'Anschluss',
} satisfies Partial<AriaLabelConfig>;

// Die Stückliste öffnet nur auf Knopfdruck (planner-show-bom-Event) und zieht
// AccessibleDialog + Registry nach. Als separater lazy Chunk landet sie nicht
// im initialen Planner-Code (PERF-06 / Bundle).
const DynamicBOMModal = dynamic(() => import('../BOMModal').then((mod) => mod.BOMModal), {
  ssr: false,
  loading: () => null,
});

// Auto-Wire-Review-Dialog (Spec #29): öffnet nur, wenn Auto-Wire einen
// Vorschlag mit Konflikten oder offenen Fragen berechnet hat.
const DynamicAutoWireReviewModal = dynamic(
  () => import('../AutoWireReviewModal').then((mod) => mod.AutoWireReviewModal),
  { ssr: false, loading: () => null }
);

export function BOMModalShell() {
  const [mounted, setMounted] = useState(() => hasPendingBomModalOpen());

  useEffect(() => {
    if (mounted) return;
    const onShowBomModal = () => {
      ensureBomModalOpenPending();
      setMounted(true);
    };
    window.addEventListener('show-bom-modal', onShowBomModal);
    return () => window.removeEventListener('show-bom-modal', onShowBomModal);
  }, [mounted]);

  return mounted ? <DynamicBOMModal /> : null;
}

export function AutoWireReviewModalShell() {
  const hasPreview = usePlannerStore((state) => state.autoWirePreview != null);
  return hasPreview ? <DynamicAutoWireReviewModal /> : null;
}

// Stromkreis-Tabellenansicht: lädt inkl. circuitTable.ts erst beim Wechsel auf
// die Ansicht „Stromkreise“ (nicht im initialen Canvas-Chunk).
export const DynamicCircuitTableView = dynamic(
  () => import('./CircuitTableView').then((mod) => mod.CircuitTableView),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        aria-live="polite"
        className="flex h-full w-full flex-1 items-center justify-center bg-background text-sm text-muted-foreground"
      >
        Stromkreistabelle wird geladen…
      </div>
    ),
  }
);

type CanvasEmptyStatesProps = {
  viewMode: 'electric' | 'water';
  isCircuitsView: boolean;
  isSingleLineView: boolean;
  electricNodeCount: number;
  waterNodeCount: number;
  capabilities: PlannerCapabilities;
  disabledReasons: PlannerDisabledReasons;
  addNode: ReturnType<typeof usePlannerStore.getState>['addNode'];
  onSelectPlanView: (next: PlanView) => void;
};

export function CanvasEmptyStates({
  viewMode,
  isCircuitsView,
  isSingleLineView,
  electricNodeCount,
  waterNodeCount,
  capabilities,
  disabledReasons,
  addNode,
  onSelectPlanView,
}: CanvasEmptyStatesProps) {
  return (
    <>
      {viewMode === 'electric' && !isCircuitsView && electricNodeCount === 0 && (
        <EmptyState
          className="pb-44 sm:pb-28 lg:pb-0"
          title={
            capabilities.canMutatePlan ? 'Fang mit deiner Batterie an' : 'Keine Bauteile im geteilten Plan'
          }
          description={
            capabilities.canMutatePlan
              ? 'Jede Anlage startet mit der Aufbaubatterie. Danach führt dich der Planer Schritt für Schritt weiter.'
              : 'Dieser schreibgeschützte Plan enthält aktuell keine Bauteile in dieser Ansicht.'
          }
          actionLabel={
            capabilities.canUseComponentPalette
              ? 'Batterie hinzufügen'
              : isSingleLineView && capabilities.canMutatePlan
                ? 'Zum Detailplan'
                : undefined
          }
          onAction={
            capabilities.canUseComponentPalette
              ? () => {
                  if (!selectPlannerCapabilities(usePlannerStore.getState()).canUseComponentPalette) return;
                  addNode('battery', 'Batterie', { x: 0, y: 0 });
                  requestAutoFit();
                }
              : isSingleLineView && capabilities.canMutatePlan
                ? () => onSelectPlanView('detail')
                : undefined
          }
          hint={
            !capabilities.canUseComponentPalette && isSingleLineView && capabilities.canMutatePlan
              ? disabledReasons.componentPalette
              : undefined
          }
        />
      )}
      {viewMode === 'water' && waterNodeCount === 0 && (
        <EmptyState
          className="pb-44 sm:pb-28 lg:pb-0"
          title={
            capabilities.canMutatePlan
              ? 'Starte mit dem Frischwassertank'
              : 'Keine Bauteile im geteilten Wasserplan'
          }
          // Prüfumfang des Wassermodus aus zentraler Quelle, konsistent zu
          // Hilfe-Drawer, Stückliste, Forum-Export und Druckbericht.
          description={
            capabilities.canMutatePlan
              ? `Dein Wassersystem beginnt beim Frischwassertank. Danach folgen Pumpe, Filter und Entnahmestellen. ${WATER_VERIFICATION_SCOPE_LONG}`
              : 'Dieser schreibgeschützte Plan enthält aktuell keine Bauteile im Wasserplan.'
          }
          actionLabel={capabilities.canUseComponentPalette ? 'Frischwassertank hinzufügen' : undefined}
          onAction={
            capabilities.canUseComponentPalette
              ? () => {
                  if (!selectPlannerCapabilities(usePlannerStore.getState()).canUseComponentPalette) return;
                  addNode('freshWaterTank', 'Frischwassertank', { x: 0, y: 0 });
                  requestAutoFit();
                }
              : undefined
          }
        />
      )}
    </>
  );
}

type CanvasTopHudProps = {
  phoneChrome: boolean;
  viewMode: 'electric' | 'water';
  planView: PlanView;
  isSingleLineView: boolean;
  onSelectPlanView: (next: PlanView) => void;
  activeDomains: Set<Domain>;
  onToggleDomain: (domain: Domain) => void;
  trunkMode: boolean;
  onToggleTrunkMode: () => void;
  backboneGrouping: boolean;
  onToggleBackboneGrouping: () => void;
  backboneGroupingDisabled: boolean;
  backboneGroupingDisabledReason?: string;
  detailLevel: PlannerDetailLevel;
  onSelectDetailLevel: (level: PlannerDetailLevel) => void;
  plannerMode: PlannerMode;
  onSelectPlannerMode: (mode: PlannerMode) => void;
  searchSession: ReturnType<typeof createCanvasSearchSession>;
};

export function CanvasTopHud({
  phoneChrome,
  viewMode,
  planView,
  isSingleLineView,
  onSelectPlanView,
  activeDomains,
  onToggleDomain,
  trunkMode,
  onToggleTrunkMode,
  backboneGrouping,
  onToggleBackboneGrouping,
  backboneGroupingDisabled,
  backboneGroupingDisabledReason,
  detailLevel,
  onSelectDetailLevel,
  plannerMode,
  onSelectPlannerMode,
  searchSession,
}: CanvasTopHudProps) {
  const modeCaption =
    plannerMode === 'physisch'
      ? 'Physisch: Wo liegt es? Leitungslängen sind eingeblendet (Schätzmaßstab 100 px = 1 m).'
      : plannerMode === 'pruefung'
        ? 'Prüfung: Stimmt es? Bauteile und Leitungen mit Befunden sind markiert, unauffällige abgedunkelt.'
        : 'Planung: Was gehört elektrisch zusammen?';

  return (
    <Panel
      position="top-left"
      data-testid="canvas-top-hud"
      className="planner-canvas-hud pointer-events-none z-popover flex flex-col gap-2 p-2 sm:p-3"
    >
      {!phoneChrome && viewMode === 'electric' && (
        <div className="pointer-events-none flex flex-wrap items-start justify-between gap-2">
          <div className="planner-canvas-hud__switches pointer-events-auto flex flex-col items-start gap-1.5">
            <PlanViewSwitch view={planView} onSelect={onSelectPlanView} />
            {isSingleLineView && (
              <div
                role="status"
                data-testid="single-line-view-notice"
                className="flex flex-wrap items-center gap-2 border border-rule-strong bg-surface-raised px-2.5 py-1 font-sans text-xs text-ink-soft"
              >
                <span>
                  <strong className="font-medium text-ink">Einlinien-Übersicht:</strong> Detailbearbeitung im
                  Detailplan.
                </span>
                <button
                  type="button"
                  data-testid="single-line-return-to-detail"
                  onClick={() => onSelectPlanView('detail')}
                  className="cad-btn cad-btn--line min-h-8 shrink-0 px-2.5 text-xs font-medium text-ink"
                >
                  Zum Detailplan
                </button>
              </div>
            )}
          </div>
          <div className="planner-canvas-hud__tools pointer-events-none ml-auto flex flex-wrap items-center justify-end gap-2">
            <div className="pointer-events-auto relative z-popover">
              <CanvasDisplayOptions
                activeDomains={activeDomains}
                onToggleDomain={onToggleDomain}
                trunkMode={trunkMode}
                onToggleTrunkMode={onToggleTrunkMode}
                backboneGrouping={backboneGrouping}
                onToggleBackboneGrouping={onToggleBackboneGrouping}
                backboneGroupingDisabled={backboneGroupingDisabled}
                backboneGroupingDisabledReason={backboneGroupingDisabledReason}
                detailLevel={detailLevel}
                onSelectDetailLevel={onSelectDetailLevel}
              />
            </div>
            <FloatingMetricsCard />
          </div>
        </div>
      )}

      {!phoneChrome && viewMode === 'electric' && (
        <div className="pointer-events-none flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="planner-canvas-hud__switches pointer-events-none flex min-w-0 flex-1 flex-col items-start">
            <div className="pointer-events-auto">
              <PlannerModeSwitch mode={plannerMode} onSelect={onSelectPlannerMode} />
            </div>
            {/* Nachtest Bug 16: Der aktive Modus erklärt sich sichtbar —
              vorher wechselten die Knöpfe ohne erkennbaren Effekt. */}
            <p
              data-testid="planner-mode-caption"
              title={modeCaption}
              className="planner-mode-caption pointer-events-none mt-1 max-w-[min(92vw,30rem)] border border-rule-strong bg-surface-panel px-2 py-1 text-left text-xs leading-snug text-ink-soft"
            >
              {modeCaption}
            </p>
          </div>
        </div>
      )}

      <div className="planner-canvas-hud__search pointer-events-none flex w-full max-w-full justify-start md:w-auto">
        <CanvasSearchBar variant="slot" session={searchSession} />
      </div>
    </Panel>
  );
}

type CanvasNoticesProps = {
  readOnlyShare: boolean;
  viewMode: 'electric' | 'water';
  waterWarning: string | null;
};

export function CanvasNotices({ readOnlyShare, viewMode, waterWarning }: CanvasNoticesProps) {
  // AUDIT D3: Ein voller/blockierter localStorage brach den Debounce-Flush
  // bisher still ab — der Plan sah gespeichert aus und war es nicht. Der
  // Adapter meldet den Fehlschlag, hier wird er sichtbar.
  const saveFailure = useSaveFailure();

  return (
    <>
      {!readOnlyShare && (
        <RecoverySnapshotsPanel
          resolveReturnFocus={() => document.querySelector<HTMLElement>('.de-canvas[tabindex="-1"]')}
        />
      )}
      {saveFailure && (
        <div
          role="alert"
          className="absolute top-8 left-1/2 z-overlay w-11/12 -translate-x-1/2 rounded border border-signal bg-signal/10 p-3 text-center text-sm font-semibold text-signal md:w-auto"
        >
          {saveFailureNotice(saveFailure)}
        </div>
      )}
      {viewMode === 'water' && waterWarning && (
        <div
          role="status"
          aria-live="polite"
          className="absolute top-24 left-1/2 z-overlay w-11/12 -translate-x-1/2 rounded border border-warn-warning bg-warn-warning-bg p-3 text-center font-semibold text-warn-warning md:w-auto"
        >
          {waterWarning}
        </div>
      )}
    </>
  );
}

type CanvasControlsAndMinimapProps = {
  phoneChrome: boolean;
  compactCanvasControls: boolean;
  hasNodes: boolean;
  minimapOpen: boolean;
  onToggleMinimap: () => void;
};

export function CanvasControlsAndMinimap({
  phoneChrome,
  compactCanvasControls,
  hasNodes,
  minimapOpen,
  onToggleMinimap,
}: CanvasControlsAndMinimapProps) {
  const isDarkPlanner = usePlannerDarkMode();

  // Einmal pro Mount aufgelöst: getComputedStyle pro Node im
  // Minimap-Callback war bei größeren Plänen spürbar.
  const minimapColors = useMemo(() => {
    void isDarkPlanner;
    return {
      mask: cssToken('--canvas-minimap-mask', 'var(--canvas-minimap-mask)'),
      frameFill: cssToken('--surface-panel', 'var(--surface-panel)'),
      frameLine: cssToken('--rule-strong', 'var(--rule-strong)'),
      palette: resolveMinimapPalette(),
    };
  }, [isDarkPlanner]);

  if (phoneChrome) return null;

  return (
    <>
      <Controls
        showInteractive={false}
        position={compactCanvasControls ? 'bottom-right' : 'bottom-left'}
        orientation={compactCanvasControls ? 'horizontal' : 'vertical'}
        className={
          compactCanvasControls
            ? 'planner-controls planner-controls--compact !right-12 !bottom-3 !left-auto !m-0 overflow-hidden rounded border border-border'
            : 'planner-controls !bottom-32 overflow-hidden rounded border border-border md:!bottom-14'
        }
      />
      {compactCanvasControls && hasNodes && (
        <Panel
          position="bottom-right"
          className="planner-minimap-toggle-panel !right-[192px] !bottom-3 !left-auto !m-0"
        >
          <button
            type="button"
            data-testid="minimap-toggle"
            aria-expanded={minimapOpen}
            aria-label={minimapOpen ? 'Übersicht ausblenden' : 'Übersicht einblenden'}
            title="Übersicht"
            onClick={onToggleMinimap}
            className={`inline-flex !h-9 !min-h-9 items-center gap-1.5 rounded border px-2.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-copper ${
              minimapOpen
                ? 'border-copper bg-copper/10 text-copper'
                : 'border-control-border bg-surface-raised text-foreground hover:bg-surface-hover'
            }`}
          >
            <MapIcon size={14} aria-hidden="true" />
            <span>Übersicht</span>
          </button>
        </Panel>
      )}
      {hasNodes && (!compactCanvasControls || minimapOpen) && (
        <MiniMap
          position={compactCanvasControls ? 'bottom-right' : 'bottom-left'}
          className={
            compactCanvasControls
              ? 'planner-minimap planner-minimap--compact planner-minimap--open !right-12 !bottom-14 !left-auto !m-0 overflow-hidden rounded border border-border'
              : `planner-minimap !bottom-32 !left-16 hidden overflow-hidden rounded border border-border lg:!bottom-14 lg:block ${minimapOpen ? 'planner-minimap--open' : ''}`
          }
          ariaLabel="Miniaturübersicht des Plans"
          nodeColor={(node) =>
            isPresentationOnlyNode(node)
              ? minimapColors.frameFill
              : nodeMinimapColorFrom(minimapColors.palette, node)
          }
          nodeStrokeColor={(node) => (isPresentationOnlyNode(node) ? minimapColors.frameLine : 'transparent')}
          nodeStrokeWidth={1}
          nodeBorderRadius={2}
          maskColor={minimapColors.mask}
          style={{ backgroundColor: 'var(--surface-panel)' }}
        />
      )}
    </>
  );
}
