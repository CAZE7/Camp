import { useEffect, useRef } from 'react';
import { LONG_PRESS_MOVE_TOLERANCE } from '../utils/flowInteraction';
import type { ContextMenuState } from '../ui/CanvasContextMenu';

export const TOUCH_CONTEXT_MENU_MS = 500;
const RECENT_TOUCH_CONTEXT_MS = 1000;

/** Opens the desktop context menu after a stationary 500 ms touch hold. */
export function useTouchContextMenu(enabled: boolean, onOpen: (state: ContextMenuState) => void): void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const touchPointerActive = useRef(false);
  const lastTouchPointerAt = useRef(0);

  useEffect(() => {
    if (!enabled) return;

    const cancel = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      start.current = null;
    };

    const onPointerEnd = () => {
      if (touchPointerActive.current) {
        touchPointerActive.current = false;
        lastTouchPointerAt.current = Date.now();
      }
      cancel();
    };

    const onPointerDown = (event: PointerEvent) => {
      // Mouse/trackpad keeps the normal right-click path on hybrid touch laptops.
      if (event.pointerType === 'mouse') {
        touchPointerActive.current = false;
        lastTouchPointerAt.current = 0;
        cancel();
        return;
      }
      // A second finger means the user is starting a pinch gesture, not a
      // context-menu hold.
      if (!event.isPrimary) {
        cancel();
        return;
      }
      if (event.pointerType && event.pointerType !== 'touch' && event.pointerType !== 'pen') return;

      touchPointerActive.current = true;
      lastTouchPointerAt.current = Date.now();

      const target = event.target as HTMLElement | null;
      if (
        !target ||
        target.closest('button, input, select, textarea, .react-flow__handle, .node-drag-handle')
      )
        return;

      const node = target.closest<HTMLElement>(
        '.react-flow__node:not(.planner-backbone-group-node):not(.planner-zone-band-node)'
      );
      const edge = node ? null : target.closest<HTMLElement>('.react-flow__edge');
      const pane = !node && !edge ? target.closest<HTMLElement>('.react-flow__pane') : null;
      if (!node && !edge && !pane) return;

      const id = (node || edge)?.dataset.id;
      if ((node || edge) && !id) return;
      const x = event.clientX;
      const y = event.clientY;
      start.current = { x, y };
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        navigator.vibrate?.(15);
        if (node && id) {
          // §3.6: Der Accessible Name sitzt am Node-Wrapper, nicht mehr an der
          // Karte. Für das Menü genügt der erste Teil — Typ und Kürzel; eigene
          // Beschriftung und Auswahlzustand würden die Zeile überfüllen.
          const label = (node.getAttribute('aria-label')?.split(',')[0] ?? '').trim() || 'Bauteil';
          onOpen({ x, y, targetType: 'node', targetId: id, label });
        } else if (edge && id) {
          onOpen({ x, y, targetType: 'edge', targetId: id, label: 'Leitung' });
        } else {
          onOpen({ x, y, targetType: 'pane' });
        }
        timer.current = null;
      }, TOUCH_CONTEXT_MENU_MS);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!start.current || !timer.current) return;
      if (
        Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) >
        LONG_PRESS_MOVE_TOLERANCE
      )
        cancel();
    };

    const preventNativeMenu = (event: MouseEvent) => {
      if (!(event.target as HTMLElement | null)?.closest('.react-flow')) return;
      const pointerType = (event as PointerEvent).pointerType;
      if (pointerType === 'mouse') return;
      const isRecentTouchOrPen =
        pointerType === 'touch' ||
        pointerType === 'pen' ||
        touchPointerActive.current ||
        (lastTouchPointerAt.current > 0 && Date.now() - lastTouchPointerAt.current < RECENT_TOUCH_CONTEXT_MS);
      if (!isRecentTouchOrPen) return;
      event.preventDefault();
      event.stopPropagation();
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointermove', onPointerMove, true);
    document.addEventListener('pointerup', onPointerEnd, true);
    document.addEventListener('pointercancel', onPointerEnd, true);
    document.addEventListener('contextmenu', preventNativeMenu, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointermove', onPointerMove, true);
      document.removeEventListener('pointerup', onPointerEnd, true);
      document.removeEventListener('pointercancel', onPointerEnd, true);
      document.removeEventListener('contextmenu', preventNativeMenu, true);
      touchPointerActive.current = false;
      lastTouchPointerAt.current = 0;
      cancel();
    };
  }, [enabled, onOpen]);
}
