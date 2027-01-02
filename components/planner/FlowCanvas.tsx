import React, { useEffect, useMemo, useRef, useState } from 'react';
import { measuredHeight, measuredWidth, nodeHeight, nodeWidth } from '../edges/utils/nodeGeometry';
import {
  ReactFlow,
  BackgroundVariant,
  Background,
  Controls,
  MiniMap,
  Panel,
  useReactFlow,
  useStore,
  type Connection,
  type Edge,
  type FinalConnectionState,
  type OnConnectEnd,
  type Viewport,
  type Node,
  type AriaLabelConfig,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Map as MapIcon } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';

import WaterPipeEdge from '../edges/WaterPipeEdge';
import { CableRouteSync, useCableRoutes } from '../edges/utils/cableRouteStore';
import { cssToken } from '../edges/utils/edgeColors';
import { EmptyState } from '../ui/EmptyState';
import {
  NODE_TYPES,
  EDGE_TYPES,
  PLANNER_MIN_ZOOM,
  PLANNER_MAX_ZOOM,
  PANE_WAIT_FRAMES,
  PLANNER_FIT_PADDING,
  PLANNER_INITIAL_FIT_MIN_ZOOM,
  PLANNER_FOCUS_MAX_ZOOM,
  PLANNER_SNAP_GRID,
  NODE_TOUCH_MARGIN,
} from './constants';
import { usePlannerStore } from '../../store/usePlannerStore';
import { resolvePlannerDisabledReasons, selectPlannerCapabilities } from '../../store/plannerCapabilities';
import { handleDomain, type HandleType } from '../../lib/domain/handleDomains';
import { WATER_VERIFICATION_SCOPE_LONG } from '../../lib/water/verificationScope';
import { FloatingMetricsCard } from './ui/FloatingMetricsCard';
import { SelectionArrangeBar } from './ui/SelectionArrangeBar';
import { useSequentialTapConnect } from './hooks/useSequentialTapConnect';
import {
  connectionRejectionMessage,
  GENERIC_CONNECTION_ERROR,
  sameHandleDirectionMessage,
} from './utils/connectionFeedback';
import { usePlannerDragDrop } from './hooks/usePlannerDragDrop';
import { useCoarsePointer, useMediaQuery } from './hooks/useMediaCapabilities';
import { PHONE_CHROME_QUERY, TABLET_SLIDE_OVER_QUERY } from './ui/breakpoints';
import { usePlannerDarkMode } from './hooks/usePlannerTheme';
import { useSaveFailure } from './hooks/useSaveFailure';
import { RecoverySnapshotsPanel } from './ui/RecoverySnapshotsPanel';
import {
  getFlowInteractionProps,
  pointerModeFromCoarse,
  NODE_DRAG_HANDLE_SELECTOR,
} from './utils/flowInteraction';
import { withNodeDragHandles } from './ui/NodeDragHandle';
import { CanvasContextMenu, type ContextMenuState } from './ui/CanvasContextMenu';
import { applyFocusHighlight } from './utils/focusHighlight';
import {
  applyDomainFilter,
  type Domain,
  nodeMinimapColorFrom,
  resolveMinimapPalette,
} from './utils/domainFilter';
import { CanvasDisplayOptions } from './ui/CanvasDisplayOptions';
import { CanvasSearchBar, createCanvasSearchSession } from './ui/CanvasSearchBar';
import { CANVAS_SEARCH_STATE_EVENT } from './utils/canvasSearch';
import { ensureBomModalOpenPending, hasPendingBomModalOpen } from './utils/modalEvents';
import { PlannerModeSwitch } from './ui/PlannerModeSwitch';
import { PlanViewSwitch } from './ui/PlanViewSwitch';
import { ZoneBandNode } from './ui/ZoneBandNode';
import { withFunctionalZoneBands, ZONE_BAND_NODE_TYPE } from './utils/zoneBands';
import type { SingleLineProjection } from './utils/singleLineProjection';
import { edgeUsesEndpointDistanceFallback, markErrorEdgesZIndex } from './utils/errorEdges';
import { useTouchContextMenu } from './hooks/useTouchContextMenu';
import { applyCircuitTrace, circuitTraceLabel, traceCircuit } from './utils/circuitTrace';
import { collidingNodeIds, findNearestFreePosition } from './utils/collision';
import { getNodeLayoutSize } from './utils/layout';
import { DesignatorContext, designatorMapFor } from '../nodes/designators';
import { withBackboneGroup } from './utils/backboneGroup';
import { isPresentationOnlyNode, PRESENTATION_GROUP_TYPE } from '../edges/utils/routableNodes';
import { withNodeInteractionState } from './utils/nodeInteractionState';
import { withBauteilAria } from './utils/bauteilAria';
import { applyLeitungAria } from './utils/leitungAria';
import { BackboneGroupNode } from './ui/BackboneGroupNode';
import { withNodePresentations } from './ui/NodePresentation';
import {
  MULTIPORT_SIDE_HANDLE_THRESHOLD,
  resolveHandleHitTargetSpacing,
  separateHandleHitTargets,
} from './utils/handleHitTargets';
import dynamic from 'next/dynamic';
import { saveFailureNotice } from './utils/saveFailureText';
import {
  currentUserViewportGeneration,
  noteUserViewportChange,
  requestAutoFit,
} from '../../lib/planner/viewportIntent';

const FLOW_ARIA_LABEL_CONFIG = {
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
const DynamicBOMModal = dynamic(() => import('./BOMModal').then((mod) => mod.BOMModal), {
  ssr: false,
  loading: () => null,
});

// Auto-Wire-Review-Dialog (Spec #29): öffnet nur, wenn Auto-Wire einen
// Vorschlag mit Konflikten oder offenen Fragen berechnet hat.
const DynamicAutoWireReviewModal = dynamic(
  () => import('./AutoWireReviewModal').then((mod) => mod.AutoWireReviewModal),
  { ssr: false, loading: () => null }
);

function BOMModalShell() {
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

function AutoWireReviewModalShell() {
  const hasPreview = usePlannerStore((state) => state.autoWirePreview != null);
  return hasPreview ? <DynamicAutoWireReviewModal /> : null;
}

// Stromkreis-Tabellenansicht: lädt inkl. circuitTable.ts erst beim Wechsel auf
// die Ansicht „Stromkreise“ (nicht im initialen Canvas-Chunk).
const DynamicCircuitTableView = dynamic(
  () => import('./ui/CircuitTableView').then((mod) => mod.CircuitTableView),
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

/**
 * Unterkante von Moduszeile, Ansicht und Einstiegsmeldung, wenn sie die obere
 * Zeichenfläche belegen. Neue Bauteile landen dadurch nicht unter einem
 * Hinweis oder einer Steuerleiste. `null`, wenn dort nichts liegt — dann
 * bleibt die Mitte.
 */
function canvasOverlayBottom(bounds: DOMRect): number | null {
  let bottom = bounds.top;
  let found = false;
  const midX = bounds.left + bounds.width / 2;
  for (const selector of [
    '.planner-canvas-hud__switches',
    '.planner-canvas-hud__tools',
    '.planner-mode-switch-panel',
    '.planner-display-options-panel',
    '.planner-entry-notice',
  ]) {
    for (const node of document.querySelectorAll(selector)) {
      if (!(node instanceof HTMLElement)) continue;
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = node.getBoundingClientRect();
      if (rect.height < 8 || rect.width < 8) continue;
      if (rect.bottom <= bounds.top || rect.top >= bounds.top + bounds.height * 0.6) continue;
      if (rect.right < midX - 24 || rect.left > midX + 24) continue;
      bottom = Math.max(bottom, rect.bottom);
      found = true;
    }
  }
  return found ? bottom : null;
}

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
function updateHandleHitTargetOffsets(root: ParentNode, viewportZoom: number) {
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

function useAccessibleHandles(viewportZoom: number) {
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
      root.querySelectorAll<HTMLElement>('.react-flow__handle').forEach((handle) => {
        // Invisible, non-connectable geometry handles (e.g. conduit anchors)
        // are implementation details, not buttons or tab stops.
        if (!handle.classList.contains('connectable')) {
          setTabIndexIfChanged(handle, -1);
          removeAttributeIfPresent(handle, 'role');
          removeAttributeIfPresent(handle, 'aria-label');
          setAttributeIfChanged(handle, 'aria-hidden', 'true');
          return;
        }
        removeAttributeIfPresent(handle, 'aria-hidden');
        setTabIndexIfChanged(handle, 0);
        setAttributeIfChanged(handle, 'role', 'button');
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
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const handle = (event.target as HTMLElement)?.closest<HTMLElement>('.react-flow__handle');
      if (!handle) return;
      event.preventDefault();
      handle.click();
    };
    document.addEventListener('keydown', onKeyDown);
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
      document.removeEventListener('keydown', onKeyDown);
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

/**
 * Der zweite Tipp auf „+“ ging auf dem Handy verloren: Der Browser wertet
 * zwei schnelle Taps als Doppeltipp und schluckt den zweiten `click`, während
 * eine laufende Zoom-Animation denselben Ausgangswert noch einmal ansetzt.
 * Touch und Stift zoomen deshalb sofort (`duration: 0`) auf `pointerup`;
 * der nachfolgende `click` wird verschluckt, damit nicht doppelt gezählt wird.
 * Die Maus bleibt beim React-Flow-`click`.
 */
function TouchZoomFix() {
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

const REACT_FLOW_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--canvas-bg)',
};

/**
 * Isoliert die Zoom-Subscription (`state.transform[2]`) als Kind von
 * `<ReactFlow>`, damit Zoom-Frames nicht die gesamte `FlowCanvas`-Komponente
 * neu rendern. Schreibt `--planner-viewport-zoom` direkt per Ref ans DOM und
 * aktualisiert die Handle-Trefferbereiche.
 */
function ViewportZoomSync({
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

export function FlowCanvas() {
  const { screenToFlowPosition, fitView, getNode, setCenter, getViewport, setViewport, zoomTo } =
    useReactFlow();

  /** Grenzen wie am Canvas (`PLANNER_MIN_ZOOM`/`PLANNER_MAX_ZOOM`), eine Quelle. */
  const clampZoom = React.useCallback(
    (zoom: number) => Math.min(PLANNER_MAX_ZOOM, Math.max(PLANNER_MIN_ZOOM, zoom)),
    []
  );
  const canvasWrapperRef = useRef<HTMLDivElement>(null);
  const cableRoutes = useCableRoutes();
  const viewportsRef = useRef<Partial<Record<'electric' | 'water', Viewport>>>({});
  const previousViewMode = useRef<'electric' | 'water' | null>(null);
  // Zeigerklasse statt Fensterbreite: ein iPad quer ist 1024 px breit und
  // trotzdem Touch. Alle Interaktions-Props hängen hieran, nicht am Layout.
  const coarsePointer = useCoarsePointer();
  const compactViewport = useMediaQuery('(max-width: 1023.98px)');
  // Handy-Hülle: Zoom und Übersicht stehen in der Werkzeugzone im Fluss
  // (Spec §6.2). Die React-Flow-`Controls` und die `MiniMap` werden dort nicht
  // gerendert — eine Bedienung, ein Ort, keine zwei Zoom-Knöpfe übereinander.
  const phoneChrome = useMediaQuery(PHONE_CHROME_QUERY);
  const isDarkPlanner = usePlannerDarkMode();
  /*
   * Der automatische Fit rechnet mit dem Platz, der NACH den schwebenden
   * Bedienelementen bleibt. Am Desktop sind das Kopf-Panels (Modus, Ansicht,
   * Attribution) und unten Zoom/MiniMap — M11: 128/84 px, damit der Plan sie
   * nicht unterläuft.
   *
   * In der Handy-Hülle gibt es diese schwebenden Elemente nicht (Spec §6.2:
   * „Die React-Flow-Controls und die MiniMap werden unter der Handy-Grenze
   * nicht gerendert“); Zoom und Übersicht stehen IM Fluss in der Werkzeugzone.
   * Der Desktop-Abstand frisst dort trotzdem 212 von 298 px Fläche. Gemessen
   * am 2026-11-10 (375 × 667, Vorlage „Kastenwagen“): Der Plan ist 2440 × 816
   * Einheiten groß, der Fit blieb auf der Untergrenze 0,5 stehen und setzte
   * ihn bei x = -422 px ab — ein Drittel lag links außerhalb, Antippen
   * unmöglich. Deshalb: kleine Innenabstände und eine Untergrenze, die den
   * ganzen Plan zeigen DARF (der bewusste „Ganzes Bild“-Knopf ohnehin).
   */
  const fitMinZoom = phoneChrome
    ? PLANNER_MIN_ZOOM
    : coarsePointer || compactViewport
      ? 0.5
      : PLANNER_INITIAL_FIT_MIN_ZOOM;
  // M11: Asymmetrischer Innenabstand hält schwebende Kopf-Panels (Modus/Ansicht/Attribution)
  // und untere Steuerelemente (Zoom/MiniMap) beim automatischen Einpassen frei.
  const fitPanelPadding = useMemo(
    () =>
      phoneChrome
        ? { top: '16px' as const, right: '16px' as const, bottom: '16px' as const, left: '16px' as const }
        : { top: '128px' as const, right: '24px' as const, bottom: '84px' as const, left: '24px' as const },
    [phoneChrome]
  );
  const capabilities = usePlannerStore(selectPlannerCapabilities);
  const readOnlyShare = capabilities.isReadOnly;
  const interaction = useMemo(
    () => getFlowInteractionProps(pointerModeFromCoarse(coarsePointer), { readOnly: readOnlyShare }),
    [coarsePointer, readOnlyShare]
  );
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [collidingNodeId, setCollidingNodeId] = useState<string | null>(null);
  const connectionAttempt = useRef(false);
  const reconnectingEdgeRef = useRef<Edge | null>(null);
  const reconnectSucceededRef = useRef(false);
  const [pendingFocus, setPendingFocus] = useState<{
    id: string;
    elementType: 'node' | 'edge';
    since: number;
  } | null>(null);
  const isCircuitsViewRef = useRef(false);
  const focusEpochRef = useRef(0);
  const singleLineProjectorRef = useRef<
    typeof import('./utils/singleLineProjection').getMemoizedSingleLineProjection | null
  >(null);

  const tryFocusTarget = React.useCallback(
    (target: { id: string; elementType: 'node' | 'edge' }, requireMeasured: boolean): Promise<boolean> => {
      if (target.elementType === 'node') {
        const node = getNode(target.id);
        if (!node) return Promise.resolve(false);
        if (requireMeasured && (measuredWidth(node) === undefined || measuredHeight(node) === undefined)) {
          return Promise.resolve(false);
        }
        // Messgrenze (RF 12): gemessene Größe steht in `measured`.
        const width = nodeWidth(node, 200);
        const height = nodeHeight(node, 120);
        return Promise.resolve(
          setCenter(node.position.x + width / 2, node.position.y + height / 2, {
            zoom: PLANNER_FOCUS_MAX_ZOOM,
            duration: 450,
          })
        ).then((moved) => moved !== false);
      }
      const focusEdgeById = (
        state: ReturnType<typeof usePlannerStore.getState>,
        resolvedEdgeId: string
      ): Promise<boolean> => {
        const edge = [...state.edges, ...state.waterEdges].find((item) => item.id === resolvedEdgeId);
        if (!edge) return Promise.resolve(false);
        const source = getNode(edge.source);
        const targetNode = getNode(edge.target);
        if (!source || !targetNode) return Promise.resolve(false);
        if (
          requireMeasured &&
          (measuredWidth(source) === undefined ||
            measuredHeight(source) === undefined ||
            measuredWidth(targetNode) === undefined ||
            measuredHeight(targetNode) === undefined)
        ) {
          return Promise.resolve(false);
        }
        return Promise.resolve(
          setCenter(
            (source.position.x + targetNode.position.x) / 2 + 100,
            (source.position.y + targetNode.position.y) / 2 + 60,
            { zoom: 1.05, duration: 450 }
          )
        ).then((moved) => moved !== false);
      };

      const state = usePlannerStore.getState();
      const isElectricSingleLine = state.viewMode === 'electric' && state.planView === 'single-line';
      if (!isElectricSingleLine) {
        return focusEdgeById(state, target.id);
      }
      const projector = singleLineProjectorRef.current;
      if (projector) {
        const resolvedEdgeId =
          projector(state.nodes, state.edges, state.electricalRevision ?? 0).edgeIdToPrimaryId.get(
            target.id
          ) ?? target.id;
        return focusEdgeById(state, resolvedEdgeId);
      }
      return import('./utils/singleLineProjection').then((mod) => {
        singleLineProjectorRef.current = mod.getMemoizedSingleLineProjection;
        const latestState = usePlannerStore.getState();
        const latestIsElectricSingleLine =
          latestState.viewMode === 'electric' && latestState.planView === 'single-line';
        const resolvedEdgeId = latestIsElectricSingleLine
          ? (mod
              .getMemoizedSingleLineProjection(
                latestState.nodes,
                latestState.edges,
                latestState.electricalRevision ?? 0
              )
              .edgeIdToPrimaryId.get(target.id) ?? target.id)
          : target.id;
        return focusEdgeById(latestState, resolvedEdgeId);
      });
    },
    [getNode, setCenter]
  );

  const showConnectionFeedback = React.useCallback((message: string, timeout = 0) => {
    // EIN Meldungsplatz für alle Hinweise (Overlay-Regel 3). Der Verbindungs-
    // Hinweis war ein eigenes, fest zentriertes `<div>` über dem Plan
    // (`.planner-mobile-feedback`, Ist-Befund 2026-11-10) und konnte Zoom,
    // Strompfad und andere Toasts gleichzeitig überdecken. Er läuft jetzt über
    // dieselbe Meldung wie „Vorlage geladen“ — eine neue ersetzt die alte.
    // `timeout` bleibt als Signatur erhalten, wird aber nicht mehr gebraucht:
    // Der Platz räumt sich selbst (5 s) bzw. wartet auf den Schließen-Knopf.
    void timeout;
    window.dispatchEvent(new CustomEvent('planner-action-feedback', { detail: { type: 'info', message } }));
  }, []);

  const openTouchContextMenu = React.useCallback((state: ContextMenuState) => {
    setContextMenu(state);
  }, []);
  useTouchContextMenu(coarsePointer, openTouchContextMenu);

  React.useEffect(() => {
    const onInputError = (event: Event) =>
      showConnectionFeedback((event as CustomEvent<string>).detail || 'Ungültiger Wert.');
    window.addEventListener('planner-input-error', onInputError);
    return () => {
      window.removeEventListener('planner-input-error', onInputError);
    };
  }, [showConnectionFeedback]);

  React.useEffect(() => {
    // React Flow gibt für fitView/setCenter/setViewport Promises zurück. Eine
    // Viewport-Animation ist fire-and-forget: Es gibt nichts nachzuholen und
    // keinen Nutzerfehler zu melden — `void` markiert das ausdrücklich,
    // statt das Promise still wegzuschmeißen (AUDIT T1, no-floating-promises).
    // Nachtest Bug 25: Automatische Fits (Vorlage, Auto-verbinden, Ordnen)
    // landeten bei 27–29 % — unlesbar. Sie respektieren die Zoom-
    // Untergrenze; nur die bewusst gewählte Gesamtübersicht
    // (`detail.full`) darf den ganzen Plan einpassen.
    const handleFitView = (event: Event) => {
      const full = (event as CustomEvent<{ full?: boolean }>).detail?.full === true;
      void fitView({
        duration: 400,
        padding: full ? PLANNER_FIT_PADDING : fitPanelPadding,
        ...(full ? {} : { minZoom: fitMinZoom }),
      });
    };
    const handleFocusElement = (event: Event) => {
      const detail = (event as CustomEvent<{ id: string; elementType: 'node' | 'edge' }>).detail;
      if (!detail?.id) return;
      const since = currentUserViewportGeneration();
      const epoch = focusEpochRef.current;
      if (isCircuitsViewRef.current) {
        setPendingFocus({ id: detail.id, elementType: detail.elementType, since });
        return;
      }
      if (detail.elementType === 'node' && !getNode(detail.id)) {
        setPendingFocus({ id: detail.id, elementType: detail.elementType, since });
        return;
      }
      void tryFocusTarget(detail, false).then((moved) => {
        if (focusEpochRef.current !== epoch) return;
        if (moved) {
          setPendingFocus(null);
        } else if (!isCircuitsViewRef.current && currentUserViewportGeneration() === since) {
          setPendingFocus({ id: detail.id, elementType: detail.elementType, since });
        }
      });
    };
    /**
     * Zoom aus der Handy-Werkzeugzone (Spec §6.2).
     *
     * Dort gibt es die React-Flow-`Controls` nicht mehr — die Zone liegt im
     * Fluss über der Fläche. Damit Zoom trotzdem EIN Codepfad bleibt, lösen
     * die Knöpfe dieselben React-Flow-Aufrufe aus wie die eingebauten.
     */
    const zoomBy = (factor: number) => {
      // AP-2: Der Schritt wird sofort (`duration: 0`) ausgeführt. Eine Zoom-
      // Animation hielt `getViewport().zoom` nur als Zwischenstand; zwei
      // Eingaben im selben Tick rechneten vom selben Wert aus und verschluckten
      // einen Schritt (gemessen: ×1,25 statt ×1,5625). Ohne Animation ist der
      // Stand nach jeder Eingabe der echte Stand — kein Zustand, der veralten
      // kann. Gleiches Muster wie `TouchZoomFix` für Touch und Stift.
      focusEpochRef.current += 1;
      setPendingFocus(null);
      noteUserViewportChange();
      const current = getViewport().zoom;
      void zoomTo(clampZoom(current * factor), { duration: 0 });
    };
    const handleZoomIn = () => zoomBy(1.25);
    const handleZoomOut = () => zoomBy(0.8);
    window.addEventListener('planner-fit-view', handleFitView);
    window.addEventListener('planner-focus-element', handleFocusElement);
    window.addEventListener('planner-zoom-in', handleZoomIn);
    window.addEventListener('planner-zoom-out', handleZoomOut);
    return () => {
      window.removeEventListener('planner-fit-view', handleFitView);
      window.removeEventListener('planner-focus-element', handleFocusElement);
      window.removeEventListener('planner-zoom-in', handleZoomIn);
      window.removeEventListener('planner-zoom-out', handleZoomOut);
    };
  }, [fitView, getNode, tryFocusTarget, fitMinZoom, fitPanelPadding, getViewport, zoomTo, clampZoom]);

  const {
    viewMode,
    nodes,
    edges,
    waterNodes,
    waterEdges,
    waterWarning,
    onNodesChange,
    onEdgesChange,
    onWaterNodesChange,
    onWaterEdgesChange,
    onConnect,
    reconnectEdge,
    evaluateConnection,
    isValidConnection,
    onSelectionChange,
    addNode,
    firstTappedHandle,
    selectedNodes,
    selectedEdges,
    clearSelection,
    alignSelectedNodes,
    distributeSelectedNodes,
    highlightedNodeId,
    highlightedEdgeId,
    setHighlightedNodeId,
    setHighlightedEdgeId,
    trunkMode,
    setTrunkMode,
    backboneGrouping,
    setBackboneGrouping,
    detailLevel,
    setDetailLevel,
    plannerMode,
    setPlannerMode,
    planView,
    setPlanView,
    focusMode,
    electricalRevision,
    plannerErrors,
    isLayoutPending,
    autoStructurePending,
    templateStructurePending,
    structureAutoWiring,
  } = usePlannerStore(
    useShallow((state) => ({
      viewMode: state.viewMode,
      nodes: state.nodes,
      edges: state.edges,
      waterNodes: state.waterNodes,
      waterEdges: state.waterEdges,
      waterWarning: state.waterWarning,
      onNodesChange: state.onNodesChange,
      onEdgesChange: state.onEdgesChange,
      onWaterNodesChange: state.onWaterNodesChange,
      onWaterEdgesChange: state.onWaterEdgesChange,
      onConnect: state.onConnect,
      reconnectEdge: state.reconnectEdge,
      evaluateConnection: state.evaluateConnection,
      isValidConnection: state.isValidConnection,
      onSelectionChange: state.onSelectionChange,
      addNode: state.addNode,
      firstTappedHandle: state.firstTappedHandle,
      selectedNodes: state.selectedNodes,
      selectedEdges: state.selectedEdges,
      clearSelection: state.clearSelection,
      alignSelectedNodes: state.alignSelectedNodes,
      distributeSelectedNodes: state.distributeSelectedNodes,
      highlightedNodeId: state.highlightedNodeId,
      highlightedEdgeId: state.highlightedEdgeId,
      setHighlightedNodeId: state.setHighlightedNodeId,
      setHighlightedEdgeId: state.setHighlightedEdgeId,
      trunkMode: state.trunkMode,
      setTrunkMode: state.setTrunkMode,
      backboneGrouping: state.backboneGrouping,
      setBackboneGrouping: state.setBackboneGrouping,
      detailLevel: state.detailLevel,
      setDetailLevel: state.setDetailLevel,
      plannerMode: state.plannerMode,
      setPlannerMode: state.setPlannerMode,
      planView: state.planView ?? 'detail',
      setPlanView: state.setPlanView,
      focusMode: state.focusMode ?? false,
      electricalRevision: state.electricalRevision ?? 0,
      plannerErrors: state.plannerErrors,
      isLayoutPending: state.isLayoutPending,
      autoStructurePending: state.autoStructurePending,
      templateStructurePending: state.templateStructurePending,
      structureAutoWiring: state.structureAutoWiring,
    }))
  );

  const isSingleLineView = viewMode === 'electric' && planView === 'single-line';
  const [singleLineProjector, setSingleLineProjector] = useState<
    typeof import('./utils/singleLineProjection').getMemoizedSingleLineProjection | null
  >(null);

  useEffect(() => {
    if (!isSingleLineView || singleLineProjector) return;
    let cancelled = false;
    void import('./utils/singleLineProjection').then((mod) => {
      if (!cancelled) {
        singleLineProjectorRef.current = mod.getMemoizedSingleLineProjection;
        setSingleLineProjector(() => mod.getMemoizedSingleLineProjection);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isSingleLineView, singleLineProjector]);

  const singleLineProjection: SingleLineProjection | null = useMemo(
    () =>
      isSingleLineView && singleLineProjector ? singleLineProjector(nodes, edges, electricalRevision) : null,
    [isSingleLineView, singleLineProjector, nodes, edges, electricalRevision]
  );

  /**
   * „Automatisch verbinden" strukturiert den Plan nach ELK (Wunsch 2026-09-28).
   *
   * Der Lauf wartet auf die MESSUNG: ELK rechnet mit den gemessenen Kartenmaßen
   * (ADR 0018/0024). Ein frisch erzeugtes Bauteil — der automatisch ergänzte
   * Shunt — ist unmittelbar nach dem Verbinden noch nicht gerendert; ELK bekäme
   * die Engine-Defaults (120 × 80) und legte Karten übereinander (gemessen mit
   * ungemessenen Knoten: I1 = 49). Deshalb fordert `autoWireSystem` nur an
   * (`autoStructurePending`); gestartet wird hier, sobald der Store für ALLE
   * gerenderten Knoten Maße kennt. Im Einlinienplan werden ausgeblendete Knoten
   * (z. B. `busbar-minus`) nicht gemountet und daher vom Mess-Riegel
   * ausgenommen, sobald die Einlinien-Projektion geladen ist. Ohne diesen
   * Riegel bliebe die Struktur aus, wenn ein Knoten nie gemessen wird (Canvas
   * nicht gemountet) — dann passiert bewusst nichts statt eines falsch
   * gerechneten Layouts.
   */
  const allNodesMeasured = React.useMemo(() => {
    if (isSingleLineView && !singleLineProjection) return false;
    const measuredTargets =
      singleLineProjection && singleLineProjection.hiddenNodeIds.size > 0
        ? nodes.filter((node) => !singleLineProjection.hiddenNodeIds.has(node.id))
        : nodes;
    return (
      measuredTargets.length > 0 &&
      measuredTargets.every((node) => measuredWidth(node) !== undefined && measuredHeight(node) !== undefined)
    );
  }, [isSingleLineView, singleLineProjection, nodes]);

  React.useEffect(() => {
    // Zwei Auslöser, ein Lauf: „Automatisch verbinden“ und eine frisch
    // geladene Vorlage (die denselben Verbindungspfad nimmt, aber ohne
    // Review-Dialog). Beide warten auf gemessene Kartenmaße.
    // Solange ein Lauf aktiv ist (`isLayoutPending`), wird nicht erneut gestartet:
    // Eine Messänderung während des Laufs darf keinen zweiten ELK-Pass über
    // einen inzwischen veränderten Plan auslösen. Eine neue Anforderung setzt
    // `isLayoutPending` zurück und löst so den Lauf aus (AP-1).
    if (isLayoutPending) return;
    if ((!autoStructurePending && !templateStructurePending) || !allNodesMeasured) return;
    void structureAutoWiring();
  }, [
    autoStructurePending,
    templateStructurePending,
    allNodesMeasured,
    isLayoutPending,
    structureAutoWiring,
  ]);

  React.useEffect(() => {
    if (previousViewMode.current === null) {
      previousViewMode.current = viewMode;
      return;
    }
    if (previousViewMode.current === viewMode) return;
    viewportsRef.current[previousViewMode.current] = getViewport();
    const saved = viewportsRef.current[viewMode];
    previousViewMode.current = viewMode;
    // AP-2: Wie beim Ansichtswechsel in PlannerInner: Hat der Nutzer seither
    // gezoomt, bleibt seine Eingabe und der gespeicherte Viewport wird nicht eingespielt.
    const since = currentUserViewportGeneration();
    window.requestAnimationFrame(() => {
      if (saved) {
        // Den gespeicherten Ausschnitt nur einspielen, wenn der Nutzer seither nicht gezoomt hat.
        if (currentUserViewportGeneration() === since) void setViewport(saved, { duration: 200 });
        return;
      }
      // Automatischer Einpass über die zentrale Zuständigkeit (viewportIntent). Der
      // Auftrag respektiert die Zoom-Untergrenze über `handleFitView`; nur die
      // bewusste „Gesamtübersicht“ darf weiter herauszoomen.
      requestAutoFit({ since });
    });
  }, [viewMode, getViewport, setViewport]);

  /**
   * Tap/keyboard additions deliberately land in the currently visible canvas
   * area. The old fixed (0, 0) list plus automatic fitView made every add jump
   * the viewport — especially disorienting when switching back from the phone
   * catalogue. The retry budget (`PANE_WAIT_FRAMES`) gives the mobile tab
   * switch time to reveal the React Flow pane before its bounds are read.
   */
  React.useEffect(() => {
    type AddAtCanvasCenterDetail = {
      type?: unknown;
      label?: unknown;
      watts?: unknown;
      data?: unknown;
    };
    let cancelled = false;
    let rafId = 0;

    const placeAtCanvasCenter = (detail: AddAtCanvasCenterDetail, attempt = 0) => {
      if (cancelled) return;
      const state = usePlannerStore.getState();
      if (!selectPlannerCapabilities(state).canUseComponentPalette) return;
      const pane = document.querySelector<HTMLElement>('.planner-canvas .react-flow__pane');
      const bounds = pane?.getBoundingClientRect();
      const type = typeof detail.type === 'string' ? detail.type : '';
      const label = typeof detail.label === 'string' ? detail.label : '';
      const watts = typeof detail.watts === 'number' ? detail.watts : undefined;
      const initialData =
        typeof detail.data === 'object' && detail.data !== null && !Array.isArray(detail.data)
          ? (detail.data as Record<string, string | number | boolean | string[] | undefined | null>)
          : undefined;
      if (!type || !label) return;

      const tabletSlideOver =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia(TABLET_SLIDE_OVER_QUERY).matches;
      const addOptions = tabletSlideOver ? { select: false } : undefined;

      if (!bounds || bounds.width < 1 || bounds.height < 1) {
        // Auf dem Handy ist die Plan-Spalte beim Tippen auf eine Katalog-Kachel
        // noch `hidden` (Katalog ist ein eigener Tab) — der Tab-Wechsel folgt
        // unmittelbar danach. Zwei Frames reichten dafür nicht, also fiel dort
        // JEDER Zusatz auf das feste Raster unten: Bauteile landeten damit
        // außerhalb der sichtbaren Fläche und waren teils unter der Kopfzeile
        // nicht antippbar. Deshalb wird ~0,5 s auf eine messbare Pane gewartet.
        if (attempt < PANE_WAIT_FRAMES) {
          rafId = window.requestAnimationFrame(() => placeAtCanvasCenter(detail, attempt + 1));
          return;
        }
        // Defensive fallback for an interrupted tab switch. It preserves the
        // former deterministic grid rather than dropping the user's action.
        const count = state.viewMode === 'water' ? state.waterNodes.length : state.nodes.length;
        if (addOptions) {
          state.addNode(
            type,
            label,
            { x: (count % 2) * 192, y: count * 144 },
            watts,
            initialData,
            addOptions
          );
        } else if (initialData) {
          state.addNode(type, label, { x: (count % 2) * 192, y: count * 144 }, watts, initialData);
        } else {
          state.addNode(type, label, { x: (count % 2) * 192, y: count * 144 }, watts);
        }
        return;
      }

      const overlayBottom = canvasOverlayBottom(bounds);
      const preferredY = overlayBottom === null ? bounds.top + bounds.height / 2 : overlayBottom + 84;
      const center = screenToFlowPosition({
        x: bounds.left + bounds.width / 2,
        y: Math.min(bounds.bottom - 48, Math.max(bounds.top + 48, preferredY)),
      });
      // Der Kandidat ist noch nicht montiert und damit nirgends gemessen. Seine
      // Box kommt aus der Größen-Tabelle (`utils/layout.ts`); ein einheitlicher
      // Rückfall hielte z. B. eine 202 px hohe Wechselrichterkarte für 120 px und
      // ließe sie auf eine bereits belegte Fläche setzen.
      const candidate: Node = { id: 'new-component', type, data: {}, position: { x: 0, y: 0 } };
      const footprint = getNodeLayoutSize(candidate);
      const initialPosition = {
        x: center.x - footprint.width / 2,
        y: center.y - footprint.height / 2,
      };
      const domainNodes = state.viewMode === 'water' ? state.waterNodes : state.nodes;
      const position = findNearestFreePosition({ ...candidate, position: initialPosition }, domainNodes);
      if (addOptions) {
        state.addNode(type, label, position, watts, initialData, addOptions);
      } else if (initialData) {
        state.addNode(type, label, position, watts, initialData);
      } else {
        state.addNode(type, label, position, watts);
      }
      showConnectionFeedback(`${label} wurde in der aktuellen Ansicht hinzugefügt.`, 2200);

      // `findNearestFreePosition` weicht belegten Flächen aus und darf den
      // Knoten dafür über die sichtbaren Pane-Ränder hinaus schieben. Dann
      // läge der Anschluss unter der Kopf- bzw. Schrittleiste. Der Rand ist in
      // Plan-Pixeln definiert und wird mit dem aktuellen Zoom in Bildschirm-
      // Pixel umgerechnet. Das ist der Abstand zur Viewport-Kante, nicht die
      // separate 44-Bildschirm-px-Anschluss-Trefferschicht. Gefitt wird nur in
      // diesem Fall: Ein bereits sichtbarer Zusatz springt
      // weiterhin nicht (Kommentar oben).
      const hitAreaScreenMargin = NODE_TOUCH_MARGIN * getViewport().zoom;
      const visibleTopLeft = screenToFlowPosition({
        x: bounds.left + hitAreaScreenMargin,
        y: (overlayBottom ?? bounds.top) + hitAreaScreenMargin,
      });
      const visibleBottomRight = screenToFlowPosition({
        x: bounds.right - hitAreaScreenMargin,
        y: bounds.bottom - hitAreaScreenMargin,
      });
      const outsideVisibleArea =
        position.x < visibleTopLeft.x ||
        position.y < visibleTopLeft.y ||
        position.x + footprint.width > visibleBottomRight.x ||
        position.y + footprint.height > visibleBottomRight.y;
      if (outsideVisibleArea) {
        requestAutoFit();
      }
    };

    const onAddAtCanvasCenter = (event: Event) => {
      placeAtCanvasCenter((event as CustomEvent<AddAtCanvasCenterDetail>).detail || {});
    };

    window.addEventListener('planner-add-at-canvas-center', onAddAtCanvasCenter);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('planner-add-at-canvas-center', onAddAtCanvasCenter);
    };
  }, [screenToFlowPosition, showConnectionFeedback, fitView, getViewport]);

  const arrangeableSelectedCount = useMemo(() => {
    const domainNodes = viewMode === 'water' ? waterNodes : nodes;
    const domainIds = new Set(domainNodes.map((node) => node.id));
    return selectedNodes.filter((node) => domainIds.has(node.id) && !isPresentationOnlyNode(node)).length;
  }, [viewMode, waterNodes, nodes, selectedNodes]);
  const showSelectionArrangeBar = !phoneChrome && !readOnlyShare && arrangeableSelectedCount >= 2;
  const { onDragOver, onDrop } = usePlannerDragDrop(screenToFlowPosition);
  useSequentialTapConnect(showConnectionFeedback);

  React.useEffect(() => {
    document
      .querySelectorAll('.react-flow__handle.tap-connect-selected')
      .forEach((element) => element.classList.remove('tap-connect-selected'));
    if (!firstTappedHandle) return;
    document.querySelectorAll<HTMLElement>('.react-flow__handle').forEach((handle) => {
      if (
        handle.dataset.nodeid === firstTappedHandle.nodeId &&
        handle.dataset.handleid === firstTappedHandle.handleId
      ) {
        handle.classList.add('tap-connect-selected');
      }
    });
  }, [firstTappedHandle]);

  const edgeTypes = useMemo(() => ({ ...EDGE_TYPES, waterPipe: WaterPipeEdge }), []);
  // M8-1: eine Darstellung für den gesamten Zoom-Bereich. Touch
  // additionally gets the dedicated drag handle; the visual group never does.
  const nodeTypes = useMemo(() => {
    const presented = withNodePresentations(NODE_TYPES);
    const interactive = coarsePointer ? withNodeDragHandles(presented) : presented;
    return {
      ...interactive,
      [PRESENTATION_GROUP_TYPE]: BackboneGroupNode,
      [ZONE_BAND_NODE_TYPE]: ZoneBandNode,
    };
  }, [coarsePointer]);

  const lastCanvasView = usePlannerStore((state) => state.lastCanvasView ?? 'detail');
  const handleSelectPlanView = React.useCallback(
    (next: 'detail' | 'single-line' | 'circuits') => {
      setPlanView?.(next);
    },
    [setPlanView]
  );

  const isCircuitsView = viewMode === 'electric' && planView === 'circuits';
  const disabledReasons = resolvePlannerDisabledReasons({
    readOnlyShare,
    viewMode,
    planView,
  });
  const [searchSession] = useState(createCanvasSearchSession);

  useEffect(() => {
    return () => {
      if (searchSession.getState().open) {
        searchSession.patch({ open: false, restoreInputFocus: false });
        usePlannerStore.getState().setCanvasSearchOpen?.(false);
        window.dispatchEvent(new CustomEvent(CANVAS_SEARCH_STATE_EVENT, { detail: { open: false } }));
      }
    };
  }, [searchSession]);
  const [prevIsCircuitsView, setPrevIsCircuitsView] = useState(isCircuitsView);
  if (prevIsCircuitsView !== isCircuitsView) {
    setPrevIsCircuitsView(isCircuitsView);
    if (!prevIsCircuitsView && isCircuitsView && pendingFocus !== null) {
      setPendingFocus(null);
    }
  }

  React.useEffect(() => {
    const wasCircuits = isCircuitsViewRef.current;
    isCircuitsViewRef.current = isCircuitsView;
    if (!wasCircuits && isCircuitsView) {
      focusEpochRef.current += 1;
    }
  }, [isCircuitsView]);

  React.useEffect(() => {
    if (!pendingFocus || isCircuitsView) return;
    let cancelled = false;
    let rafId = 0;
    let frames = 0;
    const step = () => {
      if (cancelled) return;
      if (isCircuitsViewRef.current || currentUserViewportGeneration() !== pendingFocus.since) {
        setPendingFocus(null);
        return;
      }
      const requireMeasured = frames < 2;
      void tryFocusTarget(pendingFocus, requireMeasured).then((moved) => {
        if (cancelled) return;
        if (isCircuitsViewRef.current || currentUserViewportGeneration() !== pendingFocus.since) {
          setPendingFocus(null);
          return;
        }
        if (moved) {
          setPendingFocus(null);
          return;
        }
        frames += 1;
        if (frames < PANE_WAIT_FRAMES) {
          rafId = window.requestAnimationFrame(step);
        } else {
          setPendingFocus(null);
        }
      });
    };
    rafId = window.requestAnimationFrame(step);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [pendingFocus, isCircuitsView, planView, nodes, waterNodes, allNodesMeasured, tryFocusTarget]);

  const rawNodes = useMemo(() => {
    if (viewMode === 'water') return waterNodes;
    if (!singleLineProjection || singleLineProjection.hiddenNodeIds.size === 0) return nodes;
    return nodes.filter((node) => !singleLineProjection.hiddenNodeIds.has(node.id));
  }, [viewMode, waterNodes, nodes, singleLineProjection]);
  // Eindeutige Bauteil-Bezeichnungen (Nachtest: doppelte Kürzel) — der
  // Canvas nummeriert pro Art durch und reicht die Karte per Kontext an
  // die Knoten (G1, G1.2 …), siehe components/nodes/designators.ts.
  // Über den Strukturschlüssel aus IDs und Typen bleibt die Map-Referenz
  // bei reinen Positions-Drags und Daten-Edits identisch, sodass
  // React.memo auf allen 12 Elektro-Knoten greift.
  const canonicalNodes = viewMode === 'water' ? waterNodes : nodes;
  const designatorStructureKey = JSON.stringify(canonicalNodes.map((node) => [node.id, node.type ?? null]));
  const designators = React.useMemo(() => {
    const pairs = JSON.parse(designatorStructureKey) as Array<[string, string | null]>;
    return designatorMapFor(pairs.map(([id, type]) => ({ id, type })));
  }, [designatorStructureKey]);
  const rawEdges = useMemo(() => {
    if (viewMode === 'water') return waterEdges;
    if (!singleLineProjection) return edges;
    const selectedById = new Map(edges.map((edge) => [edge.id, edge.selected === true]));
    return singleLineProjection.edges.map((edge) => {
      const bundledIds = singleLineProjection.primaryIdToBundledIds.get(edge.id) ?? [edge.id];
      const isSelected = bundledIds.some((id) => selectedById.get(id) === true);
      return edge.selected === isSelected ? edge : { ...edge, selected: isSelected };
    });
  }, [viewMode, waterEdges, edges, singleLineProjection]);

  // Pan-Begrenzung wächst mit dem Planinhalt. Die frühere feste Grenze
  // [[-3000,-3000],[6000,6000]] machte große Pläne unerreichbar: Auto-Layout
  // und Touch-Hinzufügen stapeln Nodes bei y > 3000, dort war kein Pan mehr
  // möglich. Der Rand von 2000 px lässt weiterhin Platz zum Rangieren, ohne
  // dass man den Plan „verlieren“ kann. Nodes ohne Positionsangabe (teil-
  // korrupte gespeicherte Pläne) werden defensiv übersprungen.
  const translateExtent = useMemo(() => {
    if (rawNodes.length === 0) return undefined;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of rawNodes) {
      const position = (node as Partial<Node> | null)?.position;
      if (!position || typeof position.x !== 'number' || typeof position.y !== 'number') continue;
      const width = nodeWidth(node, 192);
      const height = nodeHeight(node, 120);
      minX = Math.min(minX, position.x);
      minY = Math.min(minY, position.y);
      maxX = Math.max(maxX, position.x + width);
      maxY = Math.max(maxY, position.y + height);
    }
    if (!Number.isFinite(minX)) return undefined;
    const margin = 2000;
    return [
      [minX - margin, minY - margin],
      [maxX + margin, maxY + margin],
    ] as [[number, number], [number, number]];
  }, [rawNodes]);

  // Domänen-Filter (nur Elektrik): Der Zustand liegt seit der Handy-Hülle im
  // Store — die Werkzeugzone DORT (Spec §6.2) und die Chip-Reihe am Desktop
  // müssen dieselben Schalter bedienen. Der Canvas liest nur noch.
  const activeDomainList = usePlannerStore((state) => state.activeDomains);
  const toggleDomainStore = usePlannerStore((state) => state.toggleDomain);
  const isKabelplanOpen = usePlannerStore((state) => Boolean(state.isKabelplanOpen));
  const activeDomains = React.useMemo(() => new Set<Domain>(activeDomainList), [activeDomainList]);
  const [minimapOpen, setMinimapOpen] = useState(false);
  const [isShortCanvas, setIsShortCanvas] = useState(false);
  React.useEffect(() => {
    const el = canvasWrapperRef.current;
    if (!el) return;
    const update = () => {
      const height = el.clientHeight;
      if (height > 0) setIsShortCanvas(height < 480);
    };
    update();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const compactCanvasControls =
    !phoneChrome &&
    ((isKabelplanOpen && viewMode === 'electric' && planView !== 'circuits') || isShortCanvas);
  const [prevCompactControls, setPrevCompactControls] = useState(compactCanvasControls);
  if (prevCompactControls !== compactCanvasControls) {
    setPrevCompactControls(compactCanvasControls);
    if (compactCanvasControls) {
      setMinimapOpen(false);
    }
  }
  React.useEffect(() => {
    const handleToggleMinimap = () => setMinimapOpen((open) => !open);
    window.addEventListener('planner-toggle-minimap', handleToggleMinimap);
    return () => window.removeEventListener('planner-toggle-minimap', handleToggleMinimap);
  }, []);
  const toggleDomain = React.useCallback((domain: Domain) => toggleDomainStore(domain), [toggleDomainStore]);

  // Hover- und Selektions-Hervorhebung. Beim Hover einer Kante werden deren
  // Endknoten als Seeds verwendet, damit alle verbundenen Kabel hervorgehoben werden.
  const hoverSeedIds = React.useMemo(() => {
    if (highlightedEdgeId) {
      const edge = [...edges, ...waterEdges].find((e) => e.id === highlightedEdgeId);
      if (edge) return [edge.source, edge.target];
    }
    if (highlightedNodeId) return [highlightedNodeId];
    return null;
  }, [highlightedEdgeId, highlightedNodeId, edges, waterEdges]);

  const selectedEdgeId =
    selectedEdges?.length === 1 && selectedEdges.at(0)?.id ? selectedEdges.at(0)!.id : null;
  const selectedNodeId =
    selectedNodes?.length === 1 && selectedNodes.at(0)?.id ? selectedNodes.at(0)!.id : null;
  const waterTraceNodes = viewMode === 'water' ? waterNodes : null;
  const waterTraceEdges = viewMode === 'water' ? waterEdges : null;

  // Strompfad-Hervorhebung im Elektrik-Modus wie `errorMarkedEdges`/`ariaEdges`
  // auf `electricalRevision` und `singleLineProjection` keyen, damit reine
  // Drag-Positions-Updates (`nodes`) `traceCircuit` nicht pro Frame auslösen.
  const selectedTrace = useMemo(() => {
    if (!selectedEdgeId && !selectedNodeId) return null;
    let traceNodes: Node[];
    let traceEdges: Edge[];
    if (viewMode === 'water') {
      traceNodes = waterTraceNodes ?? [];
      traceEdges = waterTraceEdges ?? [];
    } else {
      void electricalRevision;
      const state = usePlannerStore.getState();
      traceNodes = state.nodes;
      traceEdges = state.edges;
    }
    const rawTrace = selectedEdgeId
      ? traceCircuit(traceNodes, traceEdges, { edgeId: selectedEdgeId })
      : traceCircuit(traceNodes, traceEdges, { nodeId: selectedNodeId! });
    if (!rawTrace || !singleLineProjection) return rawTrace;
    const mappedEdgeIds = new Set<string>();
    for (const edgeId of rawTrace.edgeIds) {
      mappedEdgeIds.add(singleLineProjection.edgeIdToPrimaryId.get(edgeId) ?? edgeId);
    }
    return { ...rawTrace, edgeIds: mappedEdgeIds };
  }, [
    viewMode,
    electricalRevision,
    singleLineProjection,
    selectedEdgeId,
    selectedNodeId,
    waterTraceNodes,
    waterTraceEdges,
  ]);
  const focusSeedIds = selectedTrace ? null : hoverSeedIds;

  const hasEndpointDistanceFallbackEdge = useMemo(() => {
    if (viewMode !== 'electric') return false;
    return rawEdges.some((edge) => edgeUsesEndpointDistanceFallback(edge, cableRoutes));
  }, [viewMode, rawEdges, cableRoutes]);

  // Nur wenn mindestens eine elektrische Kante weder gespeicherte noch
  // geroutete Länge besitzt, hängt der Spannungsfall von Live-Node-Positionen ab.
  const endpointGeometryNodes = hasEndpointDistanceFallbackEdge ? nodes : null;

  // Fehler-Kanten oberhalb der Nodes rendern — getrennt von Hover-/Fokus-
  // Updates (`focusSeedIds`) und von reinen Drag-Positions-Updates (`nodes`),
  // indem auf `electricalRevision`, `singleLineProjection`, `rawEdges` und
  // `cableRoutes` gekeyt wird.
  const errorMarkedEdges = useMemo(() => {
    if (viewMode !== 'electric') return rawEdges;
    void electricalRevision;
    void singleLineProjection;
    const state = usePlannerStore.getState();
    const modelNodes = endpointGeometryNodes ?? state.nodes;
    const modelEdges = state.edges;
    return markErrorEdgesZIndex(
      rawEdges,
      modelNodes,
      (sourceId, domain) => state.calculatePathVoltageDrop(sourceId, modelNodes, modelEdges, domain),
      (edgeId) => cableRoutes.get(edgeId)?.length,
      modelEdges
    );
  }, [viewMode, electricalRevision, singleLineProjection, rawEdges, cableRoutes, endpointGeometryNodes]);

  const waterAriaNodes = viewMode === 'water' ? waterNodes : null;

  // Leitungs-ARIA-Labels vor `displayedEdges` anbringen — im Elektrik-Modus
  // wie `errorMarkedEdges` auf `electricalRevision`, `singleLineProjection`,
  // `errorMarkedEdges`, `cableRoutes` und `endpointGeometryNodes` gekeyt, damit
  // reine Drag-Positions-Updates bei gespeicherten oder gerouteten Längen keine
  // Neuberechnung auslösen.
  const ariaEdges = useMemo(() => {
    if (viewMode === 'water') {
      return applyLeitungAria(errorMarkedEdges, {
        nodes: waterAriaNodes ?? [],
        edges: errorMarkedEdges,
        viewMode: 'water',
      });
    }
    void electricalRevision;
    void singleLineProjection;
    const state = usePlannerStore.getState();
    const modelNodes = endpointGeometryNodes ?? state.nodes;
    const modelEdges = state.edges;
    return applyLeitungAria(errorMarkedEdges, {
      nodes: modelNodes,
      edges: modelEdges,
      routes: cableRoutes,
      viewMode: 'electric',
    });
  }, [
    viewMode,
    electricalRevision,
    singleLineProjection,
    errorMarkedEdges,
    cableRoutes,
    endpointGeometryNodes,
    waterAriaNodes,
  ]);

  const { nodes: displayedNodes, edges: displayedEdges } = useMemo(() => {
    const focused = selectedTrace
      ? applyCircuitTrace(rawNodes, ariaEdges, selectedTrace)
      : applyFocusHighlight(rawNodes, ariaEdges, focusSeedIds);
    let outNodes = focused.nodes;
    let outEdges = focused.edges;

    if (viewMode === 'electric') {
      const filtered = applyDomainFilter(outNodes, outEdges, activeDomains);
      outNodes = filtered.nodes;
      outEdges = filtered.edges;
    }

    return { nodes: outNodes, edges: outEdges };
  }, [rawNodes, ariaEdges, selectedTrace, focusSeedIds, viewMode, activeDomains]);

  const traceLabel = useMemo(() => {
    if (!selectedTrace) return null;
    if (viewMode === 'water') {
      return circuitTraceLabel(waterTraceNodes ?? [], selectedTrace, waterTraceEdges ?? []);
    }
    void electricalRevision;
    const state = usePlannerStore.getState();
    if (singleLineProjection) {
      const labelNodes =
        singleLineProjection.hiddenNodeIds.size === 0
          ? state.nodes
          : state.nodes.filter((node) => !singleLineProjection.hiddenNodeIds.has(node.id));
      return circuitTraceLabel(labelNodes, selectedTrace, singleLineProjection.edges);
    }
    return circuitTraceLabel(state.nodes, selectedTrace, state.edges);
  }, [viewMode, electricalRevision, singleLineProjection, selectedTrace, waterTraceNodes, waterTraceEdges]);

  /**
   * Darstellungs-Gruppierung als eigener Schritt.
   *
   * `withBackboneGroup` liefert für unveränderte Kern-Geometrie dasselbe
   * Rahmen-Objekt zurück (siehe dort), um unnötige Neuübernahmen zu vermeiden.
   * Der presentation-only-Rahmen ist aus der Routing-Signatur gefiltert; dieser
   * Identitätsvertrag ist eine Schutzmaßnahme, kein Beleg der Oszillationsursache.
   */
  const groupedNodes = useMemo(() => {
    if (viewMode !== 'electric') return displayedNodes;
    if (isSingleLineView) return withFunctionalZoneBands(displayedNodes, true);
    return withBackboneGroup(displayedNodes, backboneGrouping);
  }, [displayedNodes, viewMode, isSingleLineView, backboneGrouping]);

  /**
   * Adds visual grouping, collision state and touch drag semantics.
   *
   * Die Flags laufen über `withNodeInteractionState`, das bei unverändertem
   * Knoten **dasselbe Objekt** zurückgibt. Das vermeidet unnötige Neuübernahmen
   * bei reinen Presentation-Updates. Ob eine frühere Neuübernahme tatsächlich
   * gemessene Routing-Geometrie und die gemeldete Oszillation verändert hat,
   * ist ohne Browser-Runtime-Trace nicht belegt.
   */
  // Nachtest Bug 16: Die Modi „Physisch“/„Prüfung“ sahen exakt gleich aus.
  // Prüfung markiert jetzt Elemente mit Befunden und dunkelt unauffällige
  // ab (nur Anzeige — ADR 0008: keine Geometrie-/Topologie-Änderung).
  // Info-Hinweise markieren nichts (dieselbe Schwelle wie die Kopfzeile).
  const findingSets = useMemo(() => {
    const nodeIds = new Set<string>();
    const edgeIds = new Set<string>();
    if (plannerMode !== 'pruefung') return { nodeIds, edgeIds };
    for (const error of plannerErrors ?? []) {
      if (error.severity === 'info') continue;
      error.nodeIds.forEach((id) => nodeIds.add(id));
      error.edgeIds.forEach((id) => edgeIds.add(id));
    }
    return { nodeIds, edgeIds };
  }, [plannerErrors, plannerMode]);
  const reviewActive =
    plannerMode === 'pruefung' && viewMode === 'electric' && (plannerErrors?.length ?? 0) > 0;

  const interactiveNodes = useMemo(() => {
    return groupedNodes.map((rawNode) => {
      if (isPresentationOnlyNode(rawNode)) return rawNode;
      const collision = rawNode.id === collidingNodeId;
      const mitInteraktion = !interaction.requiresDragHandle
        ? withNodeInteractionState(rawNode, { collision, dragHandle: 'inherit' })
        : withNodeInteractionState(rawNode, {
            collision,
            dragHandle: 'handle',
            handleSelector: NODE_DRAG_HANDLE_SELECTOR,
          });
      // §3.6: Name und Rollenbeschreibung sitzen am Knotenobjekt, weil React
      // Flow sie auf den echten Node-Wrapper legt — nicht auf die Karte.
      return withBauteilAria(mitInteraktion, designators.get(rawNode.id));
    });
  }, [groupedNodes, collidingNodeId, interaction.requiresDragHandle, designators]);

  const reviewNodes = useMemo(() => {
    if (!reviewActive) return interactiveNodes;
    return interactiveNodes.map((node) => ({
      ...node,
      className:
        `${node.className ?? ''} ${findingSets.nodeIds.has(node.id) ? 'planner-node--finding' : 'planner-node--clean'}`.trim(),
    }));
  }, [interactiveNodes, reviewActive, findingSets]);

  const reviewEdges = useMemo(() => {
    if (!reviewActive) return displayedEdges;
    return displayedEdges.map((edge) => ({
      ...edge,
      className:
        `${edge.className ?? ''} ${findingSets.edgeIds.has(edge.id) ? 'planner-edge--finding' : 'planner-edge--clean'}`.trim(),
    }));
  }, [displayedEdges, reviewActive, findingSets]);

  const openContextMenu = React.useCallback(
    (
      event: React.MouseEvent,
      targetType: ContextMenuState['targetType'],
      targetId?: string,
      label?: string
    ) => {
      event.preventDefault();
      setContextMenu({ x: event.clientX, y: event.clientY, targetType, targetId, label });
    },
    []
  );

  const handleNodeContextMenu = React.useCallback(
    (event: React.MouseEvent, node: { id: string; type?: string | null; data?: Record<string, unknown> }) => {
      if (isPresentationOnlyNode(node)) {
        openContextMenu(event, 'pane');
        return;
      }
      const label = typeof node.data?.label === 'string' && node.data.label ? node.data.label : 'Bauteil';
      openContextMenu(event, 'node', node.id, label);
    },
    [openContextMenu]
  );
  const handleEdgeContextMenu = React.useCallback(
    (event: React.MouseEvent, edge: { id: string }) => openContextMenu(event, 'edge', edge.id, 'Leitung'),
    [openContextMenu]
  );
  const handlePaneContextMenu = React.useCallback(
    (event: React.MouseEvent | MouseEvent) => openContextMenu(event as React.MouseEvent, 'pane'),
    [openContextMenu]
  );

  // v12 reicht das native Event durch (v11: React-SyntheticEvent).
  const handleNodeDrag = React.useCallback(
    (_event: MouseEvent | TouchEvent, node: Node) => {
      if (readOnlyShare || isPresentationOnlyNode(node)) return;
      const domainNodes =
        viewMode === 'water' ? usePlannerStore.getState().waterNodes : usePlannerStore.getState().nodes;
      setCollidingNodeId(collidingNodeIds(node, domainNodes).length > 0 ? node.id : null);
    },
    [readOnlyShare, viewMode]
  );

  const handleNodeDragStop = React.useCallback(
    (_event: MouseEvent | TouchEvent, node: Node) => {
      setContextMenu(null);
      if (readOnlyShare || isPresentationOnlyNode(node)) return;
      const state = usePlannerStore.getState();
      const domainNodes = viewMode === 'water' ? state.waterNodes : state.nodes;
      const current = domainNodes.find((candidate) => candidate.id === node.id);
      if (!current) {
        setCollidingNodeId(null);
        return;
      }
      const moved = {
        ...current,
        position: node.position,
        // Kollisionsprüfung braucht die GEMESSENE Größe des gezogenen
        // Knotens; `node.width` ist in RF 12 die gesetzte (meist leere).
        width: measuredWidth(node) ?? current.width,
        height: measuredHeight(node) ?? current.height,
      };
      if (collidingNodeIds(moved, domainNodes).length > 0) {
        const position = findNearestFreePosition(moved, domainNodes);
        const change = [{ type: 'position' as const, id: node.id, position, dragging: false }];
        if (viewMode === 'water') state.onWaterNodesChange(change);
        else state.onNodesChange(change);
        // QA B-14: Die Meldung behauptet nur, was wirklich passiert ist. Hat die
        // Suche keinen freien Platz gefunden, bleibt das Bauteil überlappt — dann
        // sagt die Meldung das ehrlich statt „aufgelöst“.
        const stillColliding = collidingNodeIds({ ...moved, position }, domainNodes).length > 0;
        showConnectionFeedback(
          stillColliding
            ? 'Kein freier Platz in der Nähe gefunden — das Bauteil überlappt noch. Bitte an eine freie Stelle ziehen.'
            : 'Bauteil wurde auf eine freie Stelle verschoben, damit es nicht überlappt.',
          3000
        );
      }
      setCollidingNodeId(null);
    },
    [readOnlyShare, viewMode, showConnectionFeedback]
  );

  // Einmal pro Mount aufgelöst: getComputedStyle pro Node im
  // Minimap-Callback war bei größeren Plänen spürbar. Die Palette hält
  // Maske, Hintergrund und alle Domänenfarben in einem Memo.
  const minimapColors = useMemo(() => {
    void isDarkPlanner;
    return {
      mask: cssToken('--canvas-minimap-mask', 'var(--canvas-minimap-mask)'),
      // Der Darstellungs-Rahmen wird in der Miniatur zur Leselinie statt zur
      // schwarzen Fläche: Panel-Füllung, 1-px-Umriss.
      frameFill: cssToken('--surface-panel', 'var(--surface-panel)'),
      frameLine: cssToken('--rule-strong', 'var(--rule-strong)'),
      palette: resolveMinimapPalette(),
    };
  }, [isDarkPlanner]);

  const canConnectNodes = interaction.nodesConnectable && capabilities.canEditDetailTopology;
  const canReconnectEdges = interaction.edgesReconnectable && !isSingleLineView;

  const handleIsValidConnection = React.useCallback(
    (connection: Connection | Edge) => {
      if (readOnlyShare || isSingleLineView) return false;
      const ignoreEdgeId =
        reconnectingEdgeRef.current?.id ??
        ('id' in connection && typeof connection.id === 'string' ? connection.id : undefined);
      if (ignoreEdgeId) {
        return evaluateConnection(connection, { ignoreEdgeId }).allowed;
      }
      return isValidConnection(connection);
    },
    [readOnlyShare, isSingleLineView, evaluateConnection, isValidConnection]
  );

  const handleReconnectStart = React.useCallback(
    (_event: React.MouseEvent, edge: Edge, _handleType: HandleType) => {
      if (!canReconnectEdges) return;
      reconnectingEdgeRef.current = edge;
      reconnectSucceededRef.current = false;
      showConnectionFeedback('Verbindung umhängen: Ziehe das Kabelende auf einen passenden Anschluss.', 0);
    },
    [canReconnectEdges, showConnectionFeedback]
  );

  const handleReconnect = React.useCallback(
    (oldEdge: Edge, newConnection: Connection) => {
      reconnectSucceededRef.current = true;
      if (!canReconnectEdges) return;
      const result = reconnectEdge(oldEdge.id, newConnection);
      if (result.status === 'reconnected') {
        showConnectionFeedback(
          result.unlockedRoute
            ? 'Verbindung umgehängt. Die Routen-Fixierung wurde gelöst.'
            : 'Verbindung umgehängt.',
          3000
        );
      } else if (result.status === 'rejected') {
        showConnectionFeedback(connectionRejectionMessage(result.reason), 4000);
      }
    },
    [canReconnectEdges, reconnectEdge, showConnectionFeedback]
  );

  const handleReconnectEnd = React.useCallback(
    (
      _event: MouseEvent | TouchEvent,
      edge: Edge,
      _handleType: HandleType,
      connectionState: FinalConnectionState
    ) => {
      reconnectingEdgeRef.current = null;
      if (!canReconnectEdges) {
        reconnectSucceededRef.current = false;
        return;
      }
      if (reconnectSucceededRef.current) {
        reconnectSucceededRef.current = false;
        return;
      }

      // Abbruch auf freier Zeichenfläche: ursprüngliche Leitung bleibt unverändert.
      if (!connectionState?.toNode) return;

      const { fromNode, toNode, fromHandle, toHandle } = connectionState;
      if (fromNode) {
        const isReversed = fromHandle?.type === 'target' && toHandle?.type === 'source';
        const candidate: Connection = isReversed
          ? {
              source: toNode.id,
              target: fromNode.id,
              sourceHandle: toHandle?.id ?? null,
              targetHandle: fromHandle?.id ?? null,
            }
          : {
              source: fromNode.id,
              target: toNode.id,
              sourceHandle: fromHandle?.id ?? null,
              targetHandle: toHandle?.id ?? null,
            };

        const evaluation = evaluateConnection(candidate, { ignoreEdgeId: edge.id });
        if (!evaluation.allowed) {
          showConnectionFeedback(connectionRejectionMessage(evaluation.reason), 4000);
          return;
        }
        if (fromHandle?.type && toHandle?.type && fromHandle.type === toHandle.type) {
          showConnectionFeedback(sameHandleDirectionMessage(toHandle.type), 3000);
          return;
        }
      }

      showConnectionFeedback(GENERIC_CONNECTION_ERROR, 4000);
    },
    [canReconnectEdges, evaluateConnection, showConnectionFeedback]
  );

  const handleConnect = React.useCallback(
    (connection: Connection) => {
      connectionAttempt.current = false;
      if (readOnlyShare || isSingleLineView) return;
      onConnect(connection);
      showConnectionFeedback('Verbindung erstellt.', 2200);
    },
    [isSingleLineView, onConnect, readOnlyShare, showConnectionFeedback]
  );

  const handleConnectEnd = React.useCallback<OnConnectEnd>(
    (_event, connectionState) => {
      if (readOnlyShare || isSingleLineView) {
        connectionAttempt.current = false;
        return;
      }
      if (!connectionAttempt.current) return;
      connectionAttempt.current = false;

      // Abbruch auf freier Zeichenfläche: kein Zielbauteil anvisiert → kein Fehler.
      if (!connectionState?.toNode) return;

      const { fromNode, toNode, fromHandle, toHandle } = connectionState;
      if (fromNode) {
        const isReversed = fromHandle?.type === 'target' && toHandle?.type === 'source';
        const candidate: Connection = isReversed
          ? {
              source: toNode.id,
              target: fromNode.id,
              sourceHandle: toHandle?.id ?? null,
              targetHandle: fromHandle?.id ?? null,
            }
          : {
              source: fromNode.id,
              target: toNode.id,
              sourceHandle: fromHandle?.id ?? null,
              targetHandle: toHandle?.id ?? null,
            };

        const evaluation = evaluateConnection(candidate);
        if (!evaluation.allowed) {
          showConnectionFeedback(connectionRejectionMessage(evaluation.reason), 4000);
          return;
        }
        if (fromHandle?.type && toHandle?.type && fromHandle.type === toHandle.type) {
          showConnectionFeedback(sameHandleDirectionMessage(toHandle.type), 3000);
          return;
        }
      }

      showConnectionFeedback(GENERIC_CONNECTION_ERROR, 4000);
    },
    [evaluateConnection, isSingleLineView, readOnlyShare, showConnectionFeedback]
  );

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

      {viewMode === 'electric' && !isCircuitsView && nodes.length === 0 && (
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
                ? () => handleSelectPlanView('detail')
                : undefined
          }
          hint={
            !capabilities.canUseComponentPalette && isSingleLineView && capabilities.canMutatePlan
              ? disabledReasons.componentPalette
              : undefined
          }
        />
      )}
      {viewMode === 'water' && waterNodes.length === 0 && (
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

      <DesignatorContext.Provider value={designators}>
        {isCircuitsView ? (
          <>
            <DynamicCircuitTableView
              returnCanvasView={lastCanvasView}
              headerControls={
                !phoneChrome || focusMode ? (
                  <PlanViewSwitch view={planView} onSelect={handleSelectPlanView} />
                ) : undefined
              }
            />
            <CanvasSearchBar session={searchSession} />
          </>
        ) : (
          <div
            ref={canvasWrapperRef}
            tabIndex={-1}
            className="de-canvas relative h-full w-full flex-1 focus-visible:outline-offset-[-2px]"
            data-planner-mode={plannerMode}
            data-plan-view={viewMode === 'electric' ? planView : 'water'}
          >
            <ReactFlow
              nodes={reviewNodes}
              edges={reviewEdges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onMoveStart={(event) => {
                // Nur echte Nutzergesten zählen (Pinch, Wheel, Ziehen); programmatische
                // Bewegungen kommen ohne Ereignis und dürfen den Einpass nicht verwerfen.
                if (event) {
                  focusEpochRef.current += 1;
                  setPendingFocus(null);
                  noteUserViewportChange();
                }
              }}
              onNodesChange={viewMode === 'water' ? onWaterNodesChange : onNodesChange}
              onEdgesChange={viewMode === 'water' ? onWaterEdgesChange : onEdgesChange}
              onConnect={handleConnect}
              onConnectStart={() => {
                if (readOnlyShare || isSingleLineView || reconnectingEdgeRef.current) return;
                connectionAttempt.current = true;
                showConnectionFeedback(
                  'Verbindung gestartet: Ziehe zum passenden Anschluss oder tippe ihn an.',
                  0
                );
              }}
              onConnectEnd={handleConnectEnd}
              edgesReconnectable={canReconnectEdges}
              elevateEdgesOnSelect
              reconnectRadius={interaction.reconnectRadius}
              onReconnectStart={canReconnectEdges ? handleReconnectStart : undefined}
              onReconnect={canReconnectEdges ? handleReconnect : undefined}
              onReconnectEnd={canReconnectEdges ? handleReconnectEnd : undefined}
              isValidConnection={handleIsValidConnection}
              onSelectionChange={onSelectionChange}
              onNodeMouseEnter={(_, node) => setHighlightedNodeId(node.id)}
              onNodeMouseLeave={() => setHighlightedNodeId(null)}
              onEdgeMouseEnter={(_, edge) => setHighlightedEdgeId(edge.id)}
              onEdgeMouseLeave={() => setHighlightedEdgeId(null)}
              onDragOver={readOnlyShare ? undefined : onDragOver}
              onDrop={readOnlyShare ? undefined : onDrop}
              fitView={pendingFocus === null}
              fitViewOptions={{ padding: fitPanelPadding, minZoom: fitMinZoom }}
              minZoom={PLANNER_MIN_ZOOM}
              maxZoom={PLANNER_MAX_ZOOM}
              snapToGrid
              snapGrid={PLANNER_SNAP_GRID}
              deleteKeyCode={interaction.deleteKeyCode}
              elementsSelectable={interaction.elementsSelectable}
              nodesFocusable
              edgesFocusable
              translateExtent={translateExtent}
              // Nur sichtbare Elemente rendern (PERF-N3): Bei großen Plänen (100+
              // Knoten) hält React Flow sonst alle Nodes/Kanten im DOM, obwohl nur
              // ein Ausschnitt sichtbar ist. Das beschleunigt Rendering UND Dragging
              // (während eines Drags re-routen nur noch die sichtbaren Kanten).
              onlyRenderVisibleElements={rawNodes.length > 50}
              /* --- Zeiger-abhängige Interaktion, jede Prop begründet in
                 planner/utils/flowInteraction.ts --- */
              panOnDrag={interaction.panOnDrag}
              panOnScroll={interaction.panOnScroll}
              zoomOnScroll={interaction.zoomOnScroll}
              zoomOnPinch={interaction.zoomOnPinch}
              zoomOnDoubleClick={interaction.zoomOnDoubleClick}
              preventScrolling={interaction.preventScrolling}
              connectionRadius={interaction.connectionRadius}
              nodesDraggable={interaction.nodesDraggable}
              nodesConnectable={canConnectNodes}
              nodeDragThreshold={interaction.nodeDragThreshold}
              selectionOnDrag={interaction.selectionOnDrag}
              selectionKeyCode={interaction.selectionKeyCode}
              multiSelectionKeyCode={interaction.multiSelectionKeyCode}
              panActivationKeyCode={interaction.panActivationKeyCode}
              // Tap-to-connect is implemented once in useSequentialTapConnect.
              // React Flow's built-in click connector would otherwise also fire
              // on the same two taps and report a duplicate/invalid connection.
              connectOnClick={false}
              onNodeContextMenu={handleNodeContextMenu}
              onEdgeContextMenu={handleEdgeContextMenu}
              onPaneContextMenu={handlePaneContextMenu}
              onNodeDrag={handleNodeDrag}
              onNodeDragStop={handleNodeDragStop}
              onPaneClick={() => {
                setContextMenu(null);
                clearSelection();
              }}
              aria-label={`${viewMode === 'water' ? 'Wasserplan' : 'Elektrik-Schaltplan'} Arbeitsfläche`}
              ariaLabelConfig={FLOW_ARIA_LABEL_CONFIG}
              style={REACT_FLOW_STYLE}
              /* Detailgrad als Container-Klasse: Die Karten bleiben dieselben
             Komponenten (M8-1: eine Darstellung je Zoomstufe), nur die
             CSS-Ebene entscheidet, ob Messwerte sichtbar sind. */
              className={`planner-canvas planner-detail-${detailLevel} ${isLayoutPending ? 'planner-layout-animating' : ''}`}
            >
              <CableRouteSync />
              <ViewportZoomSync canvasWrapperRef={canvasWrapperRef} />

              {/* Zweistufiges Raster wie im technischen Zeichenbrett: ein feines
              Punktraster auf dem Snap-Maß und kräftigere Linien alle fünf
              Einheiten als Orientierung. Das Raster bleibt zurückhaltend —
              der Plan ist das Produkt, nicht der Hintergrund. */}
              <Background
                id="grid-fine"
                variant={BackgroundVariant.Dots}
                color="var(--canvas-grid)"
                gap={PLANNER_SNAP_GRID[0]}
                size={1}
                style={{ opacity: 0.12 }}
              />
              <Background
                id="grid-coarse"
                variant={BackgroundVariant.Lines}
                color="var(--canvas-grid)"
                gap={PLANNER_SNAP_GRID[0] * 5}
                lineWidth={1}
                style={{ opacity: 0.24 }}
              />
              {/* RF-Panel sitzt bei bottom:0 mit margin:15px — Tailwind-mb
              verliert gegen die Shorthand. !bottom/!left mit !important.
              Mobile: über Undo/Bottom-Nav. Ab md über der Statuszeile.
              MiniMap erst ab lg (sonst ~200 px auf dem 508-px-Tablet-
              Canvas) und mit !left-16 neben den 44-px-Zoom-Controls.
              Bei leerem Plan blendet sie sonst als leere Schwarze/Weiße
              Kachel — sie wird nur mit Inhalt gerendert. */}
              {!phoneChrome && (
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
              )}
              {!phoneChrome && compactCanvasControls && rawNodes.length > 0 && (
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
                    onClick={() => setMinimapOpen((open) => !open)}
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
              <TouchZoomFix />
              {!phoneChrome && rawNodes.length > 0 && (!compactCanvasControls || minimapOpen) && (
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
                  // React Flow schreibt Füllung als Inline-Style — nur über die
                  // Props, nicht über eine CSS-Klasse, wird der Rahmen hell.
                  nodeStrokeColor={(node) =>
                    isPresentationOnlyNode(node) ? minimapColors.frameLine : 'transparent'
                  }
                  nodeStrokeWidth={1}
                  nodeBorderRadius={2}
                  maskColor={minimapColors.mask}
                  style={{ backgroundColor: 'var(--surface-panel)' }}
                />
              )}

              {/* Koordinierte obere Canvas-HUD-Leiste: Darstellungsart, Arbeitsmodus,
              Anzeigeoptionen, Energiebilanz und Plan-Suche teilen sich feste
              Flex-Slots über zwei Zeilen ohne Überlappung. Leerräume bleiben
              `pointer-events-none`, damit die Zeichenfläche darunter verschiebbar
              bleibt. In der Handy-Hülle liegen Modus und Darstellung stattdessen
              im Fluss in der Werkzeugzone (Spec §6.2). */}
              <Panel
                position="top-left"
                data-testid="canvas-top-hud"
                className="planner-canvas-hud pointer-events-none z-popover flex flex-col gap-2 p-2 sm:p-3"
              >
                {!phoneChrome && viewMode === 'electric' && (
                  <div className="pointer-events-none flex flex-wrap items-start justify-between gap-2">
                    <div className="planner-canvas-hud__switches pointer-events-auto flex flex-col items-start gap-1.5">
                      <PlanViewSwitch view={planView} onSelect={handleSelectPlanView} />
                      {isSingleLineView && (
                        <div
                          role="status"
                          data-testid="single-line-view-notice"
                          className="flex flex-wrap items-center gap-2 border border-rule-strong bg-surface-raised px-2.5 py-1 font-sans text-xs text-ink-soft"
                        >
                          <span>
                            <strong className="font-medium text-ink">Einlinien-Übersicht:</strong>{' '}
                            Detailbearbeitung im Detailplan.
                          </span>
                          <button
                            type="button"
                            data-testid="single-line-return-to-detail"
                            onClick={() => handleSelectPlanView('detail')}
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
                          onToggleDomain={toggleDomain}
                          trunkMode={trunkMode}
                          onToggleTrunkMode={() => setTrunkMode(!trunkMode)}
                          backboneGrouping={backboneGrouping}
                          onToggleBackboneGrouping={() => {
                            if (
                              !selectPlannerCapabilities(usePlannerStore.getState()).canToggleBackboneGrouping
                            ) {
                              return;
                            }
                            setBackboneGrouping(!backboneGrouping);
                          }}
                          backboneGroupingDisabled={!capabilities.canToggleBackboneGrouping}
                          backboneGroupingDisabledReason={disabledReasons.backboneGrouping}
                          detailLevel={detailLevel}
                          onSelectDetailLevel={setDetailLevel}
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
                        <PlannerModeSwitch mode={plannerMode} onSelect={setPlannerMode} />
                      </div>
                      {/* Nachtest Bug 16: Der aktive Modus erklärt sich sichtbar —
                        vorher wechselten die Knöpfe ohne erkennbaren Effekt. */}
                      <p
                        data-testid="planner-mode-caption"
                        title={
                          plannerMode === 'physisch'
                            ? 'Physisch: Wo liegt es? Leitungslängen sind eingeblendet (Schätzmaßstab 100 px = 1 m).'
                            : plannerMode === 'pruefung'
                              ? 'Prüfung: Stimmt es? Bauteile und Leitungen mit Befunden sind markiert, unauffällige abgedunkelt.'
                              : 'Planung: Was gehört elektrisch zusammen?'
                        }
                        className="planner-mode-caption pointer-events-none mt-1 max-w-[min(92vw,30rem)] border border-rule-strong bg-surface-panel px-2 py-1 text-left text-xs leading-snug text-ink-soft"
                      >
                        {plannerMode === 'physisch'
                          ? 'Physisch: Wo liegt es? Leitungslängen sind eingeblendet (Schätzmaßstab 100 px = 1 m).'
                          : plannerMode === 'pruefung'
                            ? 'Prüfung: Stimmt es? Bauteile und Leitungen mit Befunden sind markiert, unauffällige abgedunkelt.'
                            : 'Planung: Was gehört elektrisch zusammen?'}
                      </p>
                    </div>
                  </div>
                )}

                <div className="planner-canvas-hud__search pointer-events-none flex w-full max-w-full justify-start md:w-auto">
                  <CanvasSearchBar variant="slot" session={searchSession} />
                </div>
              </Panel>

              {traceLabel && (
                <Panel
                  position="bottom-left"
                  /* Deterministischer Platz neben Controls (md) bzw. MiniMap (ab lg):
                 React Flow setzt `.react-flow__panel { margin: 15px }`, weshalb
                 reine Tailwind-`ml-*`-Klassen überschrieben wurden und die Kachel
                 unter der MiniMap lag. `.planner-circuit-trace-panel` positioniert
                 sie direkt über `left`/`bottom` in `app/globals.css`. */
                  className="planner-circuit-trace-panel z-overlay"
                >
                  <div
                    data-testid="circuit-trace-info"
                    role="status"
                    className="border border-rule-strong bg-surface-panel px-2 py-1 text-xs text-foreground"
                  >
                    <span className="kicker mr-2 text-oxide">Strompfad</span>
                    {traceLabel}
                  </div>
                </Panel>
              )}

              {showSelectionArrangeBar && (
                <Panel
                  position="bottom-center"
                  className="pointer-events-none mb-4 flex flex-col items-center gap-2"
                >
                  <div className="pointer-events-auto">
                    <SelectionArrangeBar
                      selectedCount={arrangeableSelectedCount}
                      onAlign={alignSelectedNodes}
                      onDistribute={distributeSelectedNodes}
                    />
                  </div>
                </Panel>
              )}
            </ReactFlow>
          </div>
        )}
      </DesignatorContext.Provider>

      {contextMenu && <CanvasContextMenu state={contextMenu} onClose={() => setContextMenu(null)} />}

      <BOMModalShell />
      <AutoWireReviewModalShell />
    </>
  );
}
