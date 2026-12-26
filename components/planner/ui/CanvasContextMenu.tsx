import { requestConfirm } from '../../ui/ConfirmDialog';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  CopyPlus,
  Crosshair,
  Maximize2,
  Trash2,
  XCircle,
} from 'lucide-react';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { requestFullFit } from '../../../lib/planner/viewportIntent';
import { focusFirstMenuItem, handleMenuKeyDown } from './menuKeyboard';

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
const ITEM_CLASS =
  'flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * Gemeinsames Kontextmenü: Rechtsklick mit Maus/Trackpad oder stationärer
 * 500-ms-Long-Press auf Touch. Beide Wege nutzen dieselben Aktionen.
 *
 * Positionierung per `fixed` an den Cursor, mit Clamping an den Viewport,
 * damit das Menü am rechten/unteren Rand nicht abgeschnitten wird.
 */
export function CanvasContextMenu({ state, onClose }: { state: ContextMenuState; onClose: () => void }) {
  const storeSnapshot = usePlannerStore.getState();
  const readOnlyShare = Boolean(storeSnapshot.readOnlyShare);
  const canReconnectInInspector =
    !readOnlyShare &&
    state.targetType === 'edge' &&
    Boolean(state.targetId) &&
    storeSnapshot.viewMode !== 'water' &&
    storeSnapshot.planView !== 'single-line';
  const ref = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const closeMenu = useCallback(
    (restoreFocus = false) => {
      onClose();
      if (restoreFocus) {
        const target = previousFocusRef.current;
        if (target?.isConnected) {
          target.focus();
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
    const onPointerDown = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) closeMenu(false);
    };
    // Capture: React Flow schluckt Escape auf dem Weg nach oben.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [closeMenu]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const rect = el.getBoundingClientRect();
      const width = rect.width || MENU_WIDTH;
      const height = rect.height;
      const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
      const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);
      const left = Math.max(VIEWPORT_MARGIN, Math.min(state.x, maxLeft));
      const top = Math.max(VIEWPORT_MARGIN, Math.min(state.y, maxTop));
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [state.x, state.y, state.targetType, state.targetId, state.label, readOnlyShare]);

  useEffect(() => {
    // Fokus in das Menü, damit Pfeiltasten und Escape sofort greifen (Tastatur-Parität).
    focusFirstMenuItem(ref.current);
  }, [state.targetType, state.targetId, state.x, state.y]);

  const deleteTarget = async () => {
    const targetLabel = state.targetType === 'node' ? state.label || 'Dieses Bauteil' : 'Diese Leitung';
    // Menü zuerst ohne Fokus-Rückgabe schließen: Die Rückfrage ist ein eigener
    // Dialog — Fokus darf nicht hinter das Modal zurückspringen.
    closeMenu(false);
    if (
      !(await requestConfirm(
        `${targetLabel} wirklich löschen? Du kannst die Aktion anschließend mit Rückgängig wiederherstellen.`
      ))
    )
      return;
    const store = usePlannerStore.getState();
    if (state.targetType === 'node' && state.targetId) {
      const node =
        store.nodes.find((item) => item.id === state.targetId) ||
        store.waterNodes.find((item) => item.id === state.targetId);
      if (node) {
        store.setSelectedNodes([node]);
        store.setSelectedEdges([]);
        store.deleteSelected();
      }
    } else if (state.targetType === 'edge' && state.targetId) {
      const edge =
        store.edges.find((item) => item.id === state.targetId) ||
        store.waterEdges.find((item) => item.id === state.targetId);
      if (edge) {
        store.setSelectedNodes([]);
        store.setSelectedEdges([edge]);
        store.deleteSelected();
      }
    }
    onClose();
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

  const duplicateTarget = () => {
    if (state.targetType !== 'node' || !state.targetId) return;
    const store = usePlannerStore.getState();
    const node =
      store.nodes.find((item) => item.id === state.targetId) ||
      store.waterNodes.find((item) => item.id === state.targetId);
    if (node) {
      store.setSelectedNodes([node]);
      store.setSelectedEdges([]);
      store.duplicateSelected();
    }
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
    const node =
      store.nodes.find((item) => item.id === state.targetId) ||
      store.waterNodes.find((item) => item.id === state.targetId);
    if (!node) return;
    const change = [
      {
        type: 'position' as const,
        id: node.id,
        position: { x: node.position.x + x, y: node.position.y + y },
        dragging: false,
      },
    ];
    if (store.waterNodes.some((item) => item.id === node.id)) store.onWaterNodesChange(change);
    else store.onNodesChange(change);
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
      onKeyDown={(event) => handleMenuKeyDown(event, closeMenu)}
    >
      {state.label && (
        <p
          role="presentation"
          className="px-3 py-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
        >
          {state.label}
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
                aria-label="Bauteil in 16-Pixel-Schritten verschieben"
              >
                <span aria-hidden="true" />
                <button
                  type="button"
                  role="menuitem"
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => nudgeTarget(0, -NUDGE_STEP)}
                  aria-label={`${state.label || 'Bauteil'} nach oben verschieben`}
                >
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </button>
                <span aria-hidden="true" />
                <button
                  type="button"
                  role="menuitem"
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => nudgeTarget(-NUDGE_STEP, 0)}
                  aria-label={`${state.label || 'Bauteil'} nach links verschieben`}
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <span aria-hidden="true" />
                <button
                  type="button"
                  role="menuitem"
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => nudgeTarget(NUDGE_STEP, 0)}
                  aria-label={`${state.label || 'Bauteil'} nach rechts verschieben`}
                >
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <span aria-hidden="true" />
                <button
                  type="button"
                  role="menuitem"
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => nudgeTarget(0, NUDGE_STEP)}
                  aria-label={`${state.label || 'Bauteil'} nach unten verschieben`}
                >
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </button>
                <span aria-hidden="true" />
              </div>
            </div>
          )}
          {!readOnlyShare && state.targetType === 'node' && state.targetId && (
            <button type="button" role="menuitem" className={ITEM_CLASS} onClick={duplicateTarget}>
              <CopyPlus className="h-4 w-4" aria-hidden="true" />
              Duplizieren
            </button>
          )}
          {canReconnectInInspector && (
            <button type="button" role="menuitem" className={ITEM_CLASS} onClick={reconnectTarget}>
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              Verbindung umhängen
            </button>
          )}
          <button type="button" role="menuitem" className={ITEM_CLASS} onClick={focusTarget}>
            <Crosshair className="h-4 w-4" aria-hidden="true" />
            Ansehen und markieren
          </button>
          {!readOnlyShare && (
            <button
              type="button"
              role="menuitem"
              className={`${ITEM_CLASS} text-destructive`}
              onClick={() => void deleteTarget()}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Löschen
            </button>
          )}
          <div className="my-1 border-t border-border" role="separator" />
        </>
      )}

      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => {
          requestFullFit();
          closeMenu(true);
        }}
      >
        <Maximize2 className="h-4 w-4" aria-hidden="true" />
        Ganzen Plan einpassen
      </button>
      <button
        type="button"
        role="menuitem"
        className={ITEM_CLASS}
        onClick={() => {
          const store = usePlannerStore.getState();
          store.setSelectedNodes([]);
          store.setSelectedEdges([]);
          closeMenu(true);
        }}
      >
        <XCircle className="h-4 w-4" aria-hidden="true" />
        Auswahl aufheben
      </button>
    </div>
  );
}
