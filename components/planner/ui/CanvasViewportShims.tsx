import React, { useEffect } from 'react';
import { useReactFlow, useStore } from '@xyflow/react';
import { useAccessibleHandles } from '../hooks/useAccessibleHandles';

/**
 * Der zweite Tipp auf „+“ ging auf dem Handy verloren: Der Browser wertet
 * zwei schnelle Taps als Doppeltipp und schluckt den zweiten `click`, während
 * eine laufende Zoom-Animation denselben Ausgangswert noch einmal ansetzt.
 * Touch und Stift zoomen deshalb sofort (`duration: 0`) auf `pointerup`;
 * der nachfolgende `click` wird verschluckt, damit nicht doppelt gezählt wird.
 * Die Maus bleibt beim React-Flow-`click`.
 */
export function TouchZoomFix() {
  const { zoomIn, zoomOut } = useReactFlow();

  useEffect(() => {
    const root = document.querySelector('.planner-controls');
    if (!root) return;
    let swallowClick = false;
    const onPointerUp = (event: Event) => {
      const pointer = event as PointerEvent;
      if (pointer.pointerType === 'mouse') return;
      const button = (pointer.target as Element | null)?.closest('button');
      if (!button || !root.contains(button)) return;
      const direction = button.classList.contains('react-flow__controls-zoomin')
        ? 1
        : button.classList.contains('react-flow__controls-zoomout')
          ? -1
          : 0;
      if (direction === 0 || button.hasAttribute('disabled')) return;
      pointer.preventDefault();
      swallowClick = true;
      const run = direction > 0 ? zoomIn : zoomOut;
      void run({ duration: 0 });
    };
    const onClick = (event: Event) => {
      if (!swallowClick) return;
      swallowClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    root.addEventListener('pointerup', onPointerUp);
    root.addEventListener('click', onClick, true);
    return () => {
      root.removeEventListener('pointerup', onPointerUp);
      root.removeEventListener('click', onClick, true);
    };
  }, [zoomIn, zoomOut]);

  return null;
}

/**
 * Isoliert die Zoom-Subscription (`state.transform[2]`) als Kind von
 * `<ReactFlow>`, damit Zoom-Frames nicht die gesamte `FlowCanvas`-Komponente
 * neu rendern. Schreibt `--planner-viewport-zoom` direkt per Ref ans DOM und
 * aktualisiert die Handle-Trefferbereiche.
 */
export function ViewportZoomSync({
  canvasWrapperRef,
}: {
  canvasWrapperRef: React.RefObject<HTMLDivElement | null>;
}) {
  const viewportZoom = useStore((state) => state.transform[2]);
  useAccessibleHandles(viewportZoom);

  React.useEffect(() => {
    const wrapper = canvasWrapperRef.current;
    if (!wrapper) return;
    const zoomValue = String(viewportZoom);
    wrapper.style.setProperty('--planner-viewport-zoom', zoomValue);
    const canvas = wrapper.querySelector<HTMLElement>('.planner-canvas');
    if (canvas) {
      canvas.style.setProperty('--planner-viewport-zoom', zoomValue);
    }
  }, [canvasWrapperRef, viewportZoom]);

  return null;
}
