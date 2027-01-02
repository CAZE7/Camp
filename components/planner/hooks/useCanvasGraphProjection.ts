import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Edge, Node } from '@xyflow/react';

import { nodeHeight, nodeWidth } from '../../edges/utils/nodeGeometry';
import type { PathResult } from '../../edges/utils/pathfinding';
import { isPresentationOnlyNode } from '../../edges/utils/routableNodes';
import { designatorMapFor } from '../../nodes/designators';
import type { PlannerMode, PlanView } from '../../../store/slices/types';
import { usePlannerStore } from '../../../store/usePlannerStore';
import type { PlannerError } from '../../../lib/planner/plannerError';
import { withBackboneGroup } from '../utils/backboneGroup';
import { withBauteilAria } from '../utils/bauteilAria';
import { applyCircuitTrace, circuitTraceLabel, traceCircuit } from '../utils/circuitTrace';
import { applyDomainFilter, type Domain } from '../utils/domainFilter';
import { edgeUsesEndpointDistanceFallback, markErrorEdgesZIndex } from '../utils/errorEdges';
import { NODE_DRAG_HANDLE_SELECTOR } from '../utils/flowInteraction';
import { applyFocusHighlight } from '../utils/focusHighlight';
import { applyLeitungAria } from '../utils/leitungAria';
import { withNodeInteractionState } from '../utils/nodeInteractionState';
import type { SingleLineProjection } from '../utils/singleLineProjection';
import { withFunctionalZoneBands } from '../utils/zoneBands';

export type SingleLineProjectorFn =
  typeof import('../utils/singleLineProjection').getMemoizedSingleLineProjection;

type UseCanvasGraphProjectionParams = {
  viewMode: 'electric' | 'water';
  planView: PlanView;
  nodes: Node[];
  edges: Edge[];
  waterNodes: Node[];
  waterEdges: Edge[];
  electricalRevision: number;
  highlightedNodeId: string | null;
  highlightedEdgeId: string | null;
  selectedNodes: Node[];
  selectedEdges: Edge[];
  activeDomains: Set<Domain>;
  backboneGrouping: boolean;
  plannerMode: PlannerMode;
  plannerErrors: readonly PlannerError[] | undefined;
  collidingNodeId: string | null;
  requiresDragHandle: boolean;
  cableRoutes: ReadonlyMap<string, PathResult>;
};

export function useCanvasGraphProjection({
  viewMode,
  planView,
  nodes,
  edges,
  waterNodes,
  waterEdges,
  electricalRevision,
  highlightedNodeId,
  highlightedEdgeId,
  selectedNodes,
  selectedEdges,
  activeDomains,
  backboneGrouping,
  plannerMode,
  plannerErrors,
  collidingNodeId,
  requiresDragHandle,
  cableRoutes,
}: UseCanvasGraphProjectionParams) {
  const isSingleLineView = viewMode === 'electric' && planView === 'single-line';
  const singleLineProjectorRef = useRef<SingleLineProjectorFn | null>(null);
  const [singleLineProjector, setSingleLineProjector] = useState<SingleLineProjectorFn | null>(null);

  const loadSingleLineProjector = useCallback((): Promise<SingleLineProjectorFn> => {
    if (singleLineProjectorRef.current) {
      return Promise.resolve(singleLineProjectorRef.current);
    }
    return import('../utils/singleLineProjection').then((mod) => {
      singleLineProjectorRef.current = mod.getMemoizedSingleLineProjection;
      return mod.getMemoizedSingleLineProjection;
    });
  }, []);

  useEffect(() => {
    if (!isSingleLineView || singleLineProjector) return;
    let cancelled = false;
    void loadSingleLineProjector().then((projector) => {
      if (!cancelled) {
        setSingleLineProjector(() => projector);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isSingleLineView, singleLineProjector, loadSingleLineProjector]);

  const singleLineProjection: SingleLineProjection | null = useMemo(
    () =>
      isSingleLineView && singleLineProjector ? singleLineProjector(nodes, edges, electricalRevision) : null,
    [isSingleLineView, singleLineProjector, nodes, edges, electricalRevision]
  );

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
      const mitInteraktion = !requiresDragHandle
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
  }, [groupedNodes, collidingNodeId, requiresDragHandle, designators]);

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

  return {
    isSingleLineView,
    singleLineProjection,
    singleLineProjectorRef,
    loadSingleLineProjector,
    rawNodes,
    designators,
    translateExtent,
    traceLabel,
    reviewNodes,
    reviewEdges,
  };
}
