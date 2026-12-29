import { useCallback, useEffect, useRef } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Crosshair,
  Maximize2,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { resolvePlannerDisabledReasons, selectPlannerCapabilities } from '../../../store/plannerCapabilities';
import { getMemoizedSingleLineProjection } from '../../../lib/domain/singleLineProjection';
import { requestFullFit } from '../../../lib/planner/viewportIntent';
import { isPresentationOnlyNode } from '../../edges/utils/routableNodes';
import { confirmDeleteSelection, executePlannerEditCommand } from '../utils/editCommands';
import { focusFirstMenuItem, handleMenuKeyDown } from './menuKeyboard';
import { clampPointToViewport, useClampedPopoverPosition } from './useClampedPopoverPosition';
import { useDismissableLayer } from './useDismissableLayer';

export type ContextMenuState = {
  /** Bildschirmkoordinaten (clientX/clientY) des Rechtsklicks. */
  x: number;
  y: number;
  targetType: 'node' | 'edge' | 'pane';
  targetId?: string;
  label?: string;
};

const MENU_WIDTH = 232;
const VIEWPORT_MARGIN = 8;
const NUDGE_STEP = 16;
const ITEM_BASE_CLASS =
  'flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:text-muted-foreground disabled:opacity-50 disabled:hover:bg-transparent';
const ITEM_CLASS = `${ITEM_BASE_CLASS} text-foreground`;

/**
 * Gemeinsames Kontextmenü: Rechtsklick mit Maus/Trackpad oder stationärer
 * 500-ms-Long-Press auf Touch. Beide Wege nutzen dieselben Aktionen.
 *
 * Positionierung per `fixed` an den Cursor, mit Clamping an den Viewport,
 * damit das Menü am rechten/unteren Rand nicht abgeschnitten wird.
 */
export function CanvasContextMenu({ state, onClose }: { state: ContextMenuState; onClose: () => void }) {
  const {
    nodes,
    edges,
    waterNodes,
    selectedNodes,
    selectedEdges,
    clipboardNodes,
    clipboardDomain,
    viewMode,
    planView,
    electricalRevision,
    readOnlyShare,
  } = usePlannerStore(
    useShallow((store) => ({
      nodes: store.nodes ?? [],
      edges: store.edges ?? [],
      waterNodes: store.waterNodes ?? [],
      selectedNodes: store.selectedNodes ?? [],
      selectedEdges: store.selectedEdges ?? [],
      clipboardNodes: store.clipboardNodes ?? [],
      clipboardDomain: store.clipboardDomain ?? null,
      viewMode: store.viewMode ?? 'electric',
      planView: store.planView ?? 'detail',
      electricalRevision: store.electricalRevision ?? 0,
      readOnlyShare: Boolean(store.readOnlyShare),
    }))
  );

  const activeDomainNodes = (viewMode === 'water' ? waterNodes : nodes).filter(
    (node) => !isPresentationOnlyNode(node)
  );
  const selectedNodeIds = new Set(selectedNodes.map((node) => node.id));
  const selectedEdgeIds = new Set(selectedEdges.map((edge) => edge.id));
  const selectedDomainNodes = activeDomainNodes.filter((node) => selectedNodeIds.has(node.id));
  const totalSelectedCount = selectedNodes.length + selectedEdges.length;

  const targetId = state.targetId;
  const isTargetInSelection =
    (state.targetType === 'node' && targetId !== undefined && selectedNodeIds.has(targetId)) ||
    (state.targetType === 'edge' && targetId !== undefined && selectedEdgeIds.has(targetId));
  const isMultiSelectionTarget = isTargetInSelection && totalSelectedCount > 1;
  const isMultiNodeTarget =
    state.targetType === 'node' &&
    targetId !== undefined &&
    selectedNodeIds.has(targetId) &&
    selectedDomainNodes.length > 1;

  const capabilities = selectPlannerCapabilities({ readOnlyShare, viewMode, planView });
  const canEditGraphElements = capabilities.canEditGraphElements;

  const canPaste =
    canEditGraphElements &&
    clipboardNodes.length > 0 &&
    (clipboardDomain === null || clipboardDomain === undefined || clipboardDomain === viewMode);
  const pasteDisabled = !canPaste;
  const pasteTooltip = resolvePlannerDisabledReasons({
    readOnlyShare,
    viewMode,
    planView,
    canPaste,
  }).paste;
  const fitViewDisabled = activeDomainNodes.length === 0;
  const clearSelectionDisabled = totalSelectedCount === 0;

  const headerLabel = isMultiSelectionTarget
    ? selectedEdges.length === 0 && selectedDomainNodes.length > 1
      ? `${selectedDomainNodes.length} Bauteile ausgewählt`
      : selectedDomainNodes.length === 0 && selectedEdges.length > 1
        ? `${selectedEdges.length} Leitungen ausgewählt`
        : `${totalSelectedCount} Elemente ausgewählt`
    : state.label;

  const nudgeTargetLabel = isMultiNodeTarget
    ? `${selectedDomainNodes.length} Bauteile`
    : state.label || 'Bauteil';
  const nudgeGroupLabel = isMultiNodeTarget
    ? `${selectedDomainNodes.length} Bauteile in 16-Pixel-Schritten verschieben`
    : 'Bauteil in 16-Pixel-Schritten verschieben';
  const duplicateLabel = isMultiNodeTarget
    ? `${selectedDomainNodes.length} Bauteile duplizieren`
    : 'Duplizieren';
  const copyLabel = isMultiNodeTarget ? `${selectedDomainNodes.length} Bauteile kopieren` : 'Kopieren';
  const bundledConductorCount = (() => {
    if (
      state.targetType !== 'edge' ||
      !state.targetId ||
      viewMode !== 'electric' ||
      planView !== 'single-line'
    ) {
      return 1;
    }
    const projection = getMemoizedSingleLineProjection(nodes, edges, electricalRevision);
    const primaryId = projection.edgeIdToPrimaryId.get(state.targetId) ?? state.targetId;
    const bundledIds = projection.primaryIdToBundledIds.get(primaryId);
    return bundledIds && bundledIds.length > 1 ? bundledIds.length : 1;
  })();

  const deleteLabel = isMultiSelectionTarget
    ? `${totalSelectedCount} Elemente löschen`
    : state.targetType === 'edge' && bundledConductorCount > 1
      ? `Bündel löschen (${bundledConductorCount} Leiter)`
      : 'Löschen';

  const canReconnectInInspector =
    !readOnlyShare &&
    state.targetType === 'edge' &&
    Boolean(state.targetId) &&
    viewMode !== 'water' &&
    planView !== 'single-line';
  const targetEdge =
    state.targetType === 'edge' && state.targetId
      ? edges.find((edge) => edge.id === state.targetId)
      : undefined;
  const lockedWaypoints = (targetEdge?.data as { lockedWaypoints?: readonly unknown[] } | undefined)
    ?.lockedWaypoints;
  const canResetRoute =
    !readOnlyShare &&
    state.targetType === 'edge' &&
    Boolean(state.targetId) &&
    viewMode !== 'water' &&
    planView !== 'single-line' &&
    Array.isArray(lockedWaypoints) &&
    lockedWaypoints.length >= 2;
  const ref = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const pointerDownInsideRef = useRef(false);
  const restoringFocusRef = useRef(false);

  const closeMenu = useCallback(
    (restoreFocus = false) => {
      onClose();
      if (restoreFocus) {
        const target = previousFocusRef.current;
        if (target?.isConnected) {
          restoringFocusRef.current = true;
          try {
            target.focus();
          } finally {
            restoringFocusRef.current = false;
          }
        }
      }
    },
    [onClose]
  );

  useEffect(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && !ref.current?.contains(active)) {
      previousFocusRef.current = active;
    }
  }, []);

  useEffect(() => {
    const resetPointerDown = () => {
      pointerDownInsideRef.current = false;
    };
    window.addEventListener('pointerup', resetPointerDown, true);
    window.addEventListener('pointercancel', resetPointerDown, true);
    return () => {
      window.removeEventListener('pointerup', resetPointerDown, true);
      window.removeEventListener('pointercancel', resetPointerDown, true);
    };
  }, []);

  // Capture: React Flow schluckt Escape auf dem Weg nach oben.
  useDismissableLayer({
    open: true,
    refs: [ref],
    escapeCapture: true,
    preventEscapeDefault: true,
    stopEscapePropagation: true,
    onDismiss: (reason) => closeMenu(reason === 'escape'),
  });

  const place = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const { left, top } = clampPointToViewport({
      x: state.x,
      y: state.y,
      width: rect.width || MENU_WIDTH,
      height: rect.height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      margin: VIEWPORT_MARGIN,
    });
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }, [state.x, state.y]);

  useClampedPopoverPosition({
    open: true,
    onPosition: place,
    repositionKey: `${state.targetType}:${state.targetId ?? ''}:${headerLabel ?? ''}:${deleteLabel}:${String(readOnlyShare)}:${String(canEditGraphElements)}:${String(pasteDisabled)}:${String(fitViewDisabled)}:${String(clearSelectionDisabled)}:${String(canResetRoute)}`,
  });

  useEffect(() => {
    // Fokus in das Menü, damit Pfeiltasten und Escape sofort greifen (Tastatur-Parität).
    focusFirstMenuItem(ref.current);
  }, [state.targetType, state.targetId, state.x, state.y]);

  const ensureNodeSelectionForCommand = (
    store: ReturnType<typeof usePlannerStore.getState>,
    targetId: string
  ): boolean => {
    const currentSelectedNodes = store.selectedNodes ?? [];
    if (currentSelectedNodes.some((item) => item.id === targetId)) {
      return true;
    }
    const node =
      (store.nodes ?? []).find((item) => item.id === targetId) ||
      (store.waterNodes ?? []).find((item) => item.id === targetId);
    if (!node) return false;
    store.setSelectedNodes([node]);
    store.setSelectedEdges([]);
    return true;
  };

  const deleteTarget = async () => {
    const store = usePlannerStore.getState();
    if (!selectPlannerCapabilities(store).canEditGraphElements) return;
    // Menü zuerst ohne Fokus-Rückgabe schließen: Die Rückfrage ist ein eigener
    // Dialog — Fokus darf nicht hinter das Modal zurückspringen.
    closeMenu(false);

    const prevSelectedNodes = store.selectedNodes ?? [];
    const prevSelectedEdges = store.selectedEdges ?? [];
    let replacedSelection = false;

    if (state.targetType === 'node' && state.targetId) {
      if (!prevSelectedNodes.some((item) => item.id === state.targetId)) {
        const node =
          (store.nodes ?? []).find((item) => item.id === state.targetId) ||
          (store.waterNodes ?? []).find((item) => item.id === state.targetId);
        if (!node) return;
        store.setSelectedNodes([node]);
        store.setSelectedEdges([]);
        replacedSelection = true;
      }
    } else if (state.targetType === 'edge' && state.targetId) {
      if (!prevSelectedEdges.some((item) => item.id === state.targetId)) {
        const edge =
          (store.edges ?? []).find((item) => item.id === state.targetId) ||
          (store.waterEdges ?? []).find((item) => item.id === state.targetId);
        if (!edge) return;
        store.setSelectedNodes([]);
        store.setSelectedEdges([edge]);
        replacedSelection = true;
      }
    } else {
      return;
    }

    const deleted = await confirmDeleteSelection();
    if (!deleted && replacedSelection) {
      const latest = usePlannerStore.getState();
      latest.setSelectedNodes(prevSelectedNodes);
      latest.setSelectedEdges(prevSelectedEdges);
    }
  };

  const focusTarget = () => {
    if (state.targetId)
      usePlannerStore.getState().focusElement(state.targetId, state.targetType === 'edge' ? 'edge' : 'node');
    closeMenu(true);
  };

  const reconnectTarget = () => {
    if (state.targetType !== 'edge' || !state.targetId) return;
    const store = usePlannerStore.getState();
    store.focusElement(state.targetId, 'edge');
    store.setInspectorOpen?.(true);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('planner-open-edge-endpoints', { detail: { edgeId: state.targetId } })
      );
    }
    closeMenu(false);
  };

  const resetRouteTarget = () => {
    if (!canResetRoute || !state.targetId) return;
    const store = usePlannerStore.getState();
    if (store.readOnlyShare) return;
    store.setEdgeIntent(state.targetId, 'auto');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('planner-action-feedback', {
          detail: {
            type: 'info',
            message: 'Kabelverlauf zurückgesetzt.',
          },
        })
      );
    }
    closeMenu(true);
  };

  const duplicateTarget = () => {
    if (state.targetType !== 'node' || !state.targetId) return;
    const store = usePlannerStore.getState();
    if (!selectPlannerCapabilities(store).canEditGraphElements) return;
    if (ensureNodeSelectionForCommand(store, state.targetId)) {
      executePlannerEditCommand('duplicate');
    }
    closeMenu(true);
  };

  const copyTarget = () => {
    if (state.targetType !== 'node' || !state.targetId) return;
    const store = usePlannerStore.getState();
    if (!selectPlannerCapabilities(store).canEditGraphElements) return;
    if (ensureNodeSelectionForCommand(store, state.targetId)) {
      executePlannerEditCommand('copy');
    }
    closeMenu(true);
  };

  const pasteTarget = () => {
    const store = usePlannerStore.getState();
    if (!selectPlannerCapabilities(store).canEditGraphElements) return;
    executePlannerEditCommand('paste');
    closeMenu(true);
  };

  /**
   * A single-tap alternative for fine positioning. It keeps every move on the
   * same 16 px grid as drag-and-drop and goes through the graph slice, so each
   * move is undoable. This is especially useful when a finger cannot perform a
   * precise drag reliably (WCAG 2.5.7).
   */
  const nudgeTarget = (x: number, y: number) => {
    if (state.targetType !== 'node' || !state.targetId) return;
    const store = usePlannerStore.getState();
    if (store.readOnlyShare) return;
    const allNodes = store.nodes ?? [];
    const allWaterNodes = store.waterNodes ?? [];
    const targetNode =
      allNodes.find((item) => item.id === state.targetId) ||
      allWaterNodes.find((item) => item.id === state.targetId);
    if (!targetNode) return;
    const isWater = allWaterNodes.some((item) => item.id === targetNode.id);
    const domainList = isWater ? allWaterNodes : allNodes;
    const currentSelectedIds = new Set((store.selectedNodes ?? []).map((item) => item.id));
    const selectedTargets = currentSelectedIds.has(targetNode.id)
      ? domainList.filter((item) => currentSelectedIds.has(item.id) && !isPresentationOnlyNode(item))
      : [];
    const nodesToMove = selectedTargets.length > 0 ? selectedTargets : [targetNode];
    const changes = nodesToMove.map((item) => ({
      type: 'position' as const,
      id: item.id,
      position: { x: item.position.x + x, y: item.position.y + y },
      dragging: false,
    }));
    if (isWater) store.onWaterNodesChange(changes);
    else store.onNodesChange(changes);
    navigator.vibrate?.(8);
  };

  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Kontextmenü der Arbeitsfläche"
      className="fixed z-popover max-h-[calc(100dvh-16px)] overflow-y-auto rounded border border-rule-strong bg-card p-2 shadow-[var(--cad-shadow-overlay)]"
      style={{
        left: Math.max(VIEWPORT_MARGIN, state.x),
        top: Math.max(VIEWPORT_MARGIN, state.y),
        width: MENU_WIDTH,
      }}
      onPointerDownCapture={() => {
        pointerDownInsideRef.current = true;
      }}
      onKeyDown={(event) =>
        handleMenuKeyDown(event, closeMenu, {
          horizontalGroupSelector: '[data-menu-horizontal-group="true"]',
        })
      }
      onBlur={(event) => {
        if (restoringFocusRef.current) return;
        const nextFocused = event.relatedTarget as Node | null;
        if (nextFocused && ref.current?.contains(nextFocused)) return;
        if (nextFocused === null && pointerDownInsideRef.current) return;
        closeMenu(false);
      }}
    >
      {headerLabel && (
        <p
          role="presentation"
          className="px-3 py-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
        >
          {headerLabel}
        </p>
      )}

      {state.targetType !== 'pane' && (
        <>
          {!readOnlyShare && state.targetType === 'node' && state.targetId && (
            <div className="px-3 py-2" role="presentation">
              <p role="presentation" className="mb-1 text-xs font-semibold text-muted-foreground">
                Fein verschieben
              </p>
              <div
                className="grid grid-cols-3 gap-1"
                role="group"
                aria-label={nudgeGroupLabel}
                data-menu-horizontal-group="true"
              >
                <span aria-hidden="true" />
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => nudgeTarget(0, -NUDGE_STEP)}
                  aria-label={`${nudgeTargetLabel} nach oben verschieben`}
                >
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </button>
                <span aria-hidden="true" />
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  data-menu-axis="horizontal"
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => nudgeTarget(-NUDGE_STEP, 0)}
                  aria-label={`${nudgeTargetLabel} nach links verschieben`}
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <span aria-hidden="true" />
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  data-menu-axis="horizontal"
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => nudgeTarget(NUDGE_STEP, 0)}
                  aria-label={`${nudgeTargetLabel} nach rechts verschieben`}
                >
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <span aria-hidden="true" />
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => nudgeTarget(0, NUDGE_STEP)}
                  aria-label={`${nudgeTargetLabel} nach unten verschieben`}
                >
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </button>
                <span aria-hidden="true" />
              </div>
            </div>
          )}
          {canEditGraphElements && state.targetType === 'node' && state.targetId && (
            <>
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={ITEM_CLASS}
                onClick={duplicateTarget}
              >
                <CopyPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                {duplicateLabel}
              </button>
              <button type="button" role="menuitem" tabIndex={-1} className={ITEM_CLASS} onClick={copyTarget}>
                <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                {copyLabel}
              </button>
            </>
          )}
          {!capabilities.isReadOnly && state.targetType === 'node' && state.targetId && (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={ITEM_CLASS}
              disabled={pasteDisabled}
              aria-disabled={pasteDisabled ? 'true' : undefined}
              title={pasteTooltip}
              onClick={pasteTarget}
            >
              <ClipboardPaste className="h-4 w-4 shrink-0" aria-hidden="true" />
              Einfügen
            </button>
          )}
          {canReconnectInInspector && (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={ITEM_CLASS}
              onClick={reconnectTarget}
            >
              <ArrowLeftRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              Verbindung umhängen
            </button>
          )}
          {canResetRoute && (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={ITEM_CLASS}
              onClick={resetRouteTarget}
            >
              <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
              Verlauf zurücksetzen
            </button>
          )}
          <button type="button" role="menuitem" tabIndex={-1} className={ITEM_CLASS} onClick={focusTarget}>
            <Crosshair className="h-4 w-4 shrink-0" aria-hidden="true" />
            Ansehen und markieren
          </button>
          {canEditGraphElements && (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={`${ITEM_BASE_CLASS} text-destructive`}
              onClick={() => void deleteTarget()}
            >
              <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              {deleteLabel}
            </button>
          )}
          <div className="my-1 border-t border-border" role="separator" />
        </>
      )}

      {!capabilities.isReadOnly && state.targetType === 'pane' && (
        <>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={ITEM_CLASS}
            disabled={pasteDisabled}
            aria-disabled={pasteDisabled ? 'true' : undefined}
            title={pasteTooltip}
            onClick={pasteTarget}
          >
            <ClipboardPaste className="h-4 w-4 shrink-0" aria-hidden="true" />
            Einfügen
          </button>
          <div className="my-1 border-t border-border" role="separator" />
        </>
      )}

      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className={ITEM_CLASS}
        disabled={fitViewDisabled}
        aria-disabled={fitViewDisabled ? 'true' : undefined}
        onClick={() => {
          requestFullFit();
          closeMenu(true);
        }}
      >
        <Maximize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        Ganzen Plan einpassen
      </button>
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className={ITEM_CLASS}
        disabled={clearSelectionDisabled}
        aria-disabled={clearSelectionDisabled ? 'true' : undefined}
        onClick={() => {
          const store = usePlannerStore.getState();
          store.setSelectedNodes([]);
          store.setSelectedEdges([]);
          closeMenu(true);
        }}
      >
        <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        Auswahl aufheben
      </button>
    </div>
  );
}
