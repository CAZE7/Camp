import React, { useRef } from 'react';
import { handleDomain, type HandleType } from '../../../lib/domain/handleDomains';
import { usePlannerStore } from '../../../store/usePlannerStore';
import {
  MULTIPORT_SIDE_HANDLE_THRESHOLD,
  resolveHandleHitTargetSpacing,
  separateHandleHitTargets,
} from '../utils/handleHitTargets';

const HANDLE_SIDES = ['left', 'right', 'top', 'bottom'] as const;
type HandleSide = (typeof HANDLE_SIDES)[number];

function setStylePropertyIfChanged(style: CSSStyleDeclaration, property: string, value: string) {
  if (style.getPropertyValue(property) !== value) {
    style.setProperty(property, value);
  }
}

function removeStylePropertyIfPresent(style: CSSStyleDeclaration, property: string) {
  if (style.getPropertyValue(property) !== '') {
    style.removeProperty(property);
  }
}

function setAttributeIfChanged(element: Element, name: string, value: string) {
  if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
}

function removeAttributeIfPresent(element: Element, name: string) {
  if (element.hasAttribute(name)) {
    element.removeAttribute(name);
  }
}

function setTabIndexIfChanged(element: HTMLElement, value: number) {
  if (element.getAttribute('tabindex') !== String(value)) {
    element.tabIndex = value;
  }
}

/**
 * Legt den Bildschirmraum-Trefferbereich außerhalb der unveränderten
 * React-Flow-Port-Geometrie ab. Mehrere Ports derselben Kartenseite werden
 * entlang ihrer Kante auseinandergeschoben, wenn sie bei kleinem Zoom näher
 * als ein Zielmaß zusammenrücken.
 *
 * Alle Layout-Messungen (`getBoundingClientRect`) laufen in einem reinen
 * Lese-Durchgang vor allen Inline-Style-Schreibzugriffen, damit sich keine
 * erzwungenen Style-Neuberechnungen pro Handle aufstauen. Die Variablen
 * `--planner-hit-offset-x/y` wirken laut `planner.css` ausschließlich auf
 * `::before`-Transforms und beeinflussen die Handle-Box selbst nicht.
 */
export function updateHandleHitTargetOffsets(root: ParentNode, viewportZoom: number) {
  const zoom = Number.isFinite(viewportZoom) && viewportZoom > 0 ? viewportZoom : 1;
  const ungroupedHandles: HTMLElement[] = [];
  const groups = new Map<
    string,
    { side: HandleSide; handles: Array<{ element: HTMLElement; center: number }> }
  >();

  // Pass 1 (read-only): measure all connectable handle positions without mutating styles.
  root.querySelectorAll<HTMLElement>('.react-flow__handle').forEach((handle) => {
    if (!handle.classList.contains('connectable')) {
      ungroupedHandles.push(handle);
      return;
    }

    const side = HANDLE_SIDES.find((candidate) =>
      handle.classList.contains(`react-flow__handle-${candidate}`)
    );
    const nodeId = handle.dataset.nodeid;
    if (!side || !nodeId) {
      ungroupedHandles.push(handle);
      return;
    }

    const rect = handle.getBoundingClientRect();
    const center =
      side === 'left' || side === 'right' ? rect.top + rect.height / 2 : rect.left + rect.width / 2;
    const key = `${nodeId}\u0000${side}`;
    const group = groups.get(key) ?? { side, handles: [] };
    group.handles.push({ element: handle, center });
    groups.set(key, group);
  });

  // Pass 2 (write-only): clear stale offsets and apply only changed values.
  ungroupedHandles.forEach((handle) => {
    removeStylePropertyIfPresent(handle.style, '--planner-hit-offset-x');
    removeStylePropertyIfPresent(handle.style, '--planner-hit-offset-y');
    removeStylePropertyIfPresent(handle.style, '--planner-hit-target-screen-height');
  });

  groups.forEach(({ side, handles }) => {
    const centers = handles.map(({ center }) => center);
    const spacing = resolveHandleHitTargetSpacing(centers);
    const offsets = separateHandleHitTargets(centers, spacing);
    const isVerticalSide = side === 'left' || side === 'right';
    const isMultiportVerticalSide = isVerticalSide && handles.length >= MULTIPORT_SIDE_HANDLE_THRESHOLD;
    const offsetProperty = isVerticalSide ? '--planner-hit-offset-y' : '--planner-hit-offset-x';
    const orthogonalProperty = isVerticalSide ? '--planner-hit-offset-x' : '--planner-hit-offset-y';
    offsets.forEach((offset, index) => {
      const handle = handles[index]?.element;
      if (!handle) return;
      removeStylePropertyIfPresent(handle.style, orthogonalProperty);
      if (isMultiportVerticalSide) {
        setStylePropertyIfChanged(handle.style, '--planner-hit-target-screen-height', `${spacing}px`);
      } else {
        removeStylePropertyIfPresent(handle.style, '--planner-hit-target-screen-height');
      }
      if (Math.abs(offset) < 0.5) {
        removeStylePropertyIfPresent(handle.style, offsetProperty);
        return;
      }
      // CSS dimensions and offsets live inside React Flow's scaled viewport;
      // divide by zoom so the visible displacement remains screen-space px.
      setStylePropertyIfChanged(handle.style, offsetProperty, `${offset / zoom}px`);
    });
  });
}

/**
 * Ermittelt den semantischen deutschen Anschlussnamen für Screenreader:
 * 1. Explizites `data-handle-label` (gesetzt von `ElectricTerminal`).
 * 2. Fallback über `handleDomain` (liest den Knotentyp vom umschließenden
 *    `.react-flow__node`-Element), damit Alt- oder Fremd-Handles nie als
 *    „Plus" angekündigt werden, wenn sie 230 V führen.
 * 3. Legacy-Fallback nach Handle-ID für Wasser- oder generische Handles.
 */
export function resolveHandleAccessibleName(handle: HTMLElement): string {
  const explicit = handle.dataset.handleLabel?.trim();
  if (explicit) return explicit;

  const id = handle.dataset.handleid || '';
  const handleType: HandleType = handle.classList.contains('source') ? 'source' : 'target';
  const nodeElement = handle.closest<HTMLElement>('.react-flow__node');
  const nodeTypeClass = nodeElement
    ? Array.from(nodeElement.classList).find((cls) => cls.startsWith('react-flow__node-'))
    : undefined;
  const nodeType = nodeElement?.dataset.nodeType ?? nodeTypeClass?.slice('react-flow__node-'.length);

  if (nodeType) {
    if (nodeType === 'transferSwitch') {
      if (id === 'ac_shore_in') return 'Land – Landstrom 230V';
      if (id === 'ac_inv_in') return 'WR – Wechselrichter 230V';
      if (id === 'ac_out') return '230V';
    }
    const domain = handleDomain(nodeType, id, handleType);
    if (domain === 'AC_230V') {
      if (nodeType === 'inverter' && id === 'ac_in' && handleType === 'target') {
        return '230V Landstrom';
      }
      return '230V';
    }
    if (domain === 'Solar') {
      return id.includes('minus') ? 'PV− Solar Minus' : 'PV+ Solar Plus';
    }
    if (nodeType === 'ground') return 'GND Masse';
  }

  return id.includes('plus')
    ? 'Plus'
    : id.includes('minus')
      ? 'Minus'
      : id.includes('ac')
        ? '230V'
        : id === 'in'
          ? 'Wassereingang'
          : id === 'out'
            ? 'Wasserausgang'
            : id;
}

export function useAccessibleHandles(viewportZoom: number) {
  const viewportZoomRef = useRef(viewportZoom);
  const frameScheduledRef = useRef(false);
  const pendingFrameRef = useRef<number | null>(null);
  const needsEnhanceRef = useRef(false);
  const needsHitTargetUpdateRef = useRef(false);
  const scheduleRef = useRef<(kind: 'enhance' | 'hitTargets') => void>(() => {});

  React.useEffect(() => {
    // Scope: der ReactFlow-Root, sofern vorhanden — Tests rendern gemockte
    // Canvasse ohne diesen; dann auf das Dokument ausweichen.
    const scope = (): ParentNode => document.querySelector('.react-flow') ?? document;
    const enhanceAttributes = (root: ParentNode) => {
      const firstTappedHandle = usePlannerStore.getState()?.firstTappedHandle ?? null;
      root.querySelectorAll<HTMLElement>('.react-flow__handle').forEach((handle) => {
        // Invisible, non-connectable geometry handles (e.g. conduit anchors)
        // are implementation details, not buttons or tab stops.
        if (!handle.classList.contains('connectable')) {
          setTabIndexIfChanged(handle, -1);
          removeAttributeIfPresent(handle, 'role');
          removeAttributeIfPresent(handle, 'aria-label');
          removeAttributeIfPresent(handle, 'aria-pressed');
          setAttributeIfChanged(handle, 'aria-hidden', 'true');
          return;
        }
        removeAttributeIfPresent(handle, 'aria-hidden');
        setTabIndexIfChanged(handle, 0);
        setAttributeIfChanged(handle, 'role', 'button');
        const isArmed =
          firstTappedHandle !== null &&
          handle.dataset.nodeid === firstTappedHandle.nodeId &&
          handle.dataset.handleid === firstTappedHandle.handleId;
        setAttributeIfChanged(handle, 'aria-pressed', isArmed ? 'true' : 'false');
        const direction = handle.classList.contains('source') ? 'Ausgang' : 'Eingang';
        const name = resolveHandleAccessibleName(handle);
        setAttributeIfChanged(
          handle,
          'aria-label',
          `${direction}: ${name}. Eingabetaste oder Leertaste drücken, um eine Verbindung zu beginnen oder abzuschließen.`
        );
      });
      // React Flow exposes these control labels through ariaLabelConfig, but
      // keep the DOM labels explicit for German screen-reader users as well.
      const controlLabels = [
        ['.react-flow__controls-zoomin', 'Ansicht vergrößern'],
        ['.react-flow__controls-zoomout', 'Ansicht verkleinern'],
        ['.react-flow__controls-fitview', 'Ganzen Plan einpassen'],
      ] as const;
      controlLabels.forEach(([selector, label]) => {
        root.querySelectorAll<HTMLElement>(selector).forEach((control) => {
          setAttributeIfChanged(control, 'aria-label', label);
          setAttributeIfChanged(control, 'title', label);
        });
      });
    };
    const flush = () => {
      const shouldEnhance = needsEnhanceRef.current;
      const shouldUpdateHitTargets = needsHitTargetUpdateRef.current;
      needsEnhanceRef.current = false;
      needsHitTargetUpdateRef.current = false;
      if (!shouldEnhance && !shouldUpdateHitTargets) return;
      const root = shouldEnhance ? scope() : document.querySelector('.react-flow');
      if (!root) return;
      // Measure and update hit-target offsets before writing ARIA attributes
      // so DOM attribute mutations cannot dirty style before getBoundingClientRect().
      updateHandleHitTargetOffsets(root, viewportZoomRef.current);
      if (shouldEnhance) {
        enhanceAttributes(root);
      }
    };
    const schedule = (kind: 'enhance' | 'hitTargets') => {
      if (kind === 'enhance') {
        needsEnhanceRef.current = true;
      }
      needsHitTargetUpdateRef.current = true;
      if (frameScheduledRef.current) return;
      frameScheduledRef.current = true;
      const frameId = window.requestAnimationFrame(() => {
        frameScheduledRef.current = false;
        pendingFrameRef.current = null;
        flush();
      });
      if (frameScheduledRef.current) {
        pendingFrameRef.current = frameId;
      }
    };
    scheduleRef.current = schedule;

    const initialRoot = scope();
    updateHandleHitTargetOffsets(initialRoot, viewportZoomRef.current);
    enhanceAttributes(initialRoot);

    // Der Observer befeuert enhance() während Node-Drags pro Frame mit allen
    // Handles — ohne Rasterung kostet das bei 100+ Bauteilen messbar Frame-
    // zeit (M11-9). Mutationen und Zoom-Ticks pro Frame zu einem Durchlauf bündeln.
    const observer = new MutationObserver(() => {
      schedule('enhance');
    });
    observer.observe(initialRoot, { childList: true, subtree: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Escape') return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const handle = target.closest<HTMLElement>('.react-flow__handle.connectable');
      if (!handle) return;
      if (event.key === 'Escape') {
        const state = usePlannerStore.getState();
        if (
          state?.firstTappedHandle &&
          !state.focusMode &&
          !document.querySelector(
            '[role="dialog"], [data-testid="canvas-search-bar"], [data-testid="kabelplan-drawer"]'
          )
        ) {
          event.preventDefault();
          event.stopPropagation();
          state.setFirstTappedHandle(null);
          state.setPlannerMessage?.({ type: 'info', message: 'Verbindung abgebrochen.' });
        }
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      handle.click();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      observer.disconnect();
      if (pendingFrameRef.current !== null) {
        window.cancelAnimationFrame(pendingFrameRef.current);
        pendingFrameRef.current = null;
      }
      frameScheduledRef.current = false;
      needsEnhanceRef.current = false;
      needsHitTargetUpdateRef.current = false;
      scheduleRef.current = () => {};
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

  // Nur die Zoomänderung muss neu berechnet werden: Translation/Panning
  // verschiebt alle Handles gleich und ändert ihre gegenseitige Distanz nicht.
  React.useEffect(() => {
    viewportZoomRef.current = viewportZoom;
    if (!document.querySelector('.react-flow')) return;
    scheduleRef.current('hitTargets');
  }, [viewportZoom]);
}
