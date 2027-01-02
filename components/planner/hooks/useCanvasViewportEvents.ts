import React, { useMemo, useRef, useState } from 'react';
import { useReactFlow, type Node, type Viewport } from '@xyflow/react';

import { measuredHeight, measuredWidth, nodeHeight, nodeWidth } from '../../edges/utils/nodeGeometry';
import { isPresentationOnlyNode } from '../../edges/utils/routableNodes';
import {
  currentUserViewportGeneration,
  noteUserViewportChange,
  requestAutoFit,
} from '../../../lib/planner/viewportIntent';
import { selectPlannerCapabilities } from '../../../store/plannerCapabilities';
import type { PlanView } from '../../../store/slices/types';
import { usePlannerStore } from '../../../store/usePlannerStore';
import {
  NODE_TOUCH_MARGIN,
  PANE_WAIT_FRAMES,
  PLANNER_FIT_PADDING,
  PLANNER_FOCUS_MAX_ZOOM,
  PLANNER_INITIAL_FIT_MIN_ZOOM,
  PLANNER_MAX_ZOOM,
  PLANNER_MIN_ZOOM,
} from '../constants';
import { TABLET_SLIDE_OVER_QUERY } from '../ui/breakpoints';
import type { ContextMenuState } from '../ui/CanvasContextMenu';
import { collidingNodeIds, findNearestFreePosition } from '../utils/collision';
import { getNodeLayoutSize } from '../utils/layout';
import type { SingleLineProjection } from '../utils/singleLineProjection';
import type { SingleLineProjectorFn } from './useCanvasGraphProjection';
import { useTouchContextMenu } from './useTouchContextMenu';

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

type UseCanvasViewportEventsParams = {
  viewMode: 'electric' | 'water';
  planView: PlanView;
  isCircuitsView: boolean;
  isSingleLineView: boolean;
  nodes: Node[];
  waterNodes: Node[];
  singleLineProjection: SingleLineProjection | null;
  singleLineProjectorRef: React.RefObject<SingleLineProjectorFn | null>;
  loadSingleLineProjector: () => Promise<SingleLineProjectorFn>;
  isLayoutPending: boolean;
  autoStructurePending: boolean;
  templateStructurePending: boolean;
  structureAutoWiring: () => Promise<void>;
  phoneChrome: boolean;
  coarsePointer: boolean;
  compactViewport: boolean;
  isKabelplanOpen: boolean;
  readOnlyShare: boolean;
  firstTappedHandle: { nodeId: string; handleId: string } | null;
  setCollidingNodeId: React.Dispatch<React.SetStateAction<string | null>>;
  canvasWrapperRef: React.RefObject<HTMLDivElement | null>;
  showConnectionFeedback: (message: string, timeout?: number) => void;
};

export function useCanvasViewportEvents({
  viewMode,
  planView,
  isCircuitsView,
  isSingleLineView,
  nodes,
  waterNodes,
  singleLineProjection,
  singleLineProjectorRef,
  loadSingleLineProjector,
  isLayoutPending,
  autoStructurePending,
  templateStructurePending,
  structureAutoWiring,
  phoneChrome,
  coarsePointer,
  compactViewport,
  isKabelplanOpen,
  readOnlyShare,
  firstTappedHandle,
  setCollidingNodeId,
  canvasWrapperRef,
  showConnectionFeedback,
}: UseCanvasViewportEventsParams) {
  const { screenToFlowPosition, fitView, getNode, setCenter, getViewport, setViewport, zoomTo } =
    useReactFlow();

  /** Grenzen wie am Canvas (`PLANNER_MIN_ZOOM`/`PLANNER_MAX_ZOOM`), eine Quelle. */
  const clampZoom = React.useCallback(
    (zoom: number) => Math.min(PLANNER_MAX_ZOOM, Math.max(PLANNER_MIN_ZOOM, zoom)),
    []
  );
  const viewportsRef = useRef<Partial<Record<'electric' | 'water', Viewport>>>({});
  const previousViewMode = useRef<'electric' | 'water' | null>(null);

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

  const [pendingFocus, setPendingFocus] = useState<{
    id: string;
    elementType: 'node' | 'edge';
    since: number;
  } | null>(null);
  const isCircuitsViewRef = useRef(false);
  const focusEpochRef = useRef(0);

  const cancelPendingFocus = React.useCallback(() => {
    focusEpochRef.current += 1;
    setPendingFocus(null);
  }, []);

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
      return loadSingleLineProjector().then((loadedProjector) => {
        const latestState = usePlannerStore.getState();
        const latestIsElectricSingleLine =
          latestState.viewMode === 'electric' && latestState.planView === 'single-line';
        const resolvedEdgeId = latestIsElectricSingleLine
          ? (loadedProjector(
              latestState.nodes,
              latestState.edges,
              latestState.electricalRevision ?? 0
            ).edgeIdToPrimaryId.get(target.id) ?? target.id)
          : target.id;
        return focusEdgeById(latestState, resolvedEdgeId);
      });
    },
    [getNode, setCenter, singleLineProjectorRef, loadSingleLineProjector]
  );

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
  }, [canvasWrapperRef]);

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

  React.useEffect(() => {
    document.querySelectorAll<HTMLElement>('.react-flow__handle').forEach((handle) => {
      const isConnectable = handle.classList.contains('connectable');
      const isArmed =
        isConnectable &&
        firstTappedHandle != null &&
        handle.dataset.nodeid === firstTappedHandle.nodeId &&
        handle.dataset.handleid === firstTappedHandle.handleId;
      handle.classList.toggle('tap-connect-selected', isArmed);
      if (isConnectable) {
        const nextPressed = isArmed ? 'true' : 'false';
        if (handle.getAttribute('aria-pressed') !== nextPressed) {
          handle.setAttribute('aria-pressed', nextPressed);
        }
      } else if (handle.hasAttribute('aria-pressed')) {
        handle.removeAttribute('aria-pressed');
      }
    });
  }, [firstTappedHandle]);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const openTouchContextMenu = React.useCallback((state: ContextMenuState) => {
    setContextMenu(state);
  }, []);
  useTouchContextMenu(coarsePointer, openTouchContextMenu);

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
    [readOnlyShare, viewMode, setCollidingNodeId]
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
    [readOnlyShare, viewMode, showConnectionFeedback, setCollidingNodeId]
  );

  return {
    screenToFlowPosition,
    fitMinZoom,
    fitPanelPadding,
    hasPendingFocus: pendingFocus !== null,
    cancelPendingFocus,
    minimapOpen,
    setMinimapOpen,
    compactCanvasControls,
    contextMenu,
    setContextMenu,
    handleNodeContextMenu,
    handleEdgeContextMenu,
    handlePaneContextMenu,
    handleNodeDrag,
    handleNodeDragStop,
  };
}
