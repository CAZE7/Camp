import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  BackgroundVariant,
  Background,
  Panel,
  type Connection,
  type Edge,
  type FinalConnectionState,
  type OnConnectEnd,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useShallow } from 'zustand/react/shallow';

import WaterPipeEdge from '../edges/WaterPipeEdge';
import { CableRouteSync, useCableRoutes } from '../edges/utils/cableRouteStore';
import { isPresentationOnlyNode, PRESENTATION_GROUP_TYPE } from '../edges/utils/routableNodes';
import { DesignatorContext } from '../nodes/designators';
import type { HandleType } from '../../lib/domain/handleDomains';
import { noteUserViewportChange } from '../../lib/planner/viewportIntent';
import { resolvePlannerDisabledReasons, selectPlannerCapabilities } from '../../store/plannerCapabilities';
import { usePlannerStore } from '../../store/usePlannerStore';
import { NODE_TYPES, EDGE_TYPES, PLANNER_MIN_ZOOM, PLANNER_MAX_ZOOM, PLANNER_SNAP_GRID } from './constants';
import { useCanvasGraphProjection } from './hooks/useCanvasGraphProjection';
import { useCanvasViewportEvents } from './hooks/useCanvasViewportEvents';
import { useCoarsePointer, useMediaQuery } from './hooks/useMediaCapabilities';
import { usePlannerDragDrop } from './hooks/usePlannerDragDrop';
import { useSequentialTapConnect } from './hooks/useSequentialTapConnect';
import { BackboneGroupNode } from './ui/BackboneGroupNode';
import { PHONE_CHROME_QUERY } from './ui/breakpoints';
import { CanvasContextMenu } from './ui/CanvasContextMenu';
import { CanvasSearchBar, createCanvasSearchSession } from './ui/CanvasSearchBar';
import { TouchZoomFix, ViewportZoomSync } from './ui/CanvasViewportShims';
import {
  AutoWireReviewModalShell,
  BOMModalShell,
  CanvasControlsAndMinimap,
  CanvasEmptyStates,
  CanvasNotices,
  CanvasTopHud,
  DynamicCircuitTableView,
  FLOW_ARIA_LABEL_CONFIG,
} from './ui/FlowCanvasShells';
import { withNodeDragHandles } from './ui/NodeDragHandle';
import { withNodePresentations } from './ui/NodePresentation';
import { PlanViewSwitch } from './ui/PlanViewSwitch';
import { SelectionArrangeBar } from './ui/SelectionArrangeBar';
import { ZoneBandNode } from './ui/ZoneBandNode';
import { CANVAS_SEARCH_STATE_EVENT } from './utils/canvasSearch';
import {
  connectionRejectionMessage,
  GENERIC_CONNECTION_ERROR,
  sameHandleDirectionMessage,
} from './utils/connectionFeedback';
import type { Domain } from './utils/domainFilter';
import { getFlowInteractionProps, pointerModeFromCoarse } from './utils/flowInteraction';
import { ZONE_BAND_NODE_TYPE } from './utils/zoneBands';

export { resolveHandleAccessibleName } from './hooks/useAccessibleHandles';

const REACT_FLOW_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--canvas-bg)',
};

export function FlowCanvas() {
  const canvasWrapperRef = useRef<HTMLDivElement>(null);
  const cableRoutes = useCableRoutes();
  const coarsePointer = useCoarsePointer();
  const compactViewport = useMediaQuery('(max-width: 1023.98px)');
  const phoneChrome = useMediaQuery(PHONE_CHROME_QUERY);
  const capabilities = usePlannerStore(selectPlannerCapabilities);
  const readOnlyShare = capabilities.isReadOnly;
  const interaction = useMemo(
    () => getFlowInteractionProps(pointerModeFromCoarse(coarsePointer), { readOnly: readOnlyShare }),
    [coarsePointer, readOnlyShare]
  );
  const [collidingNodeId, setCollidingNodeId] = useState<string | null>(null);
  const connectionAttempt = useRef(false);
  const reconnectingEdgeRef = useRef<Edge | null>(null);
  const reconnectSucceededRef = useRef(false);

  const showConnectionFeedback = React.useCallback((message: string, timeout = 0) => {
    void timeout;
    window.dispatchEvent(new CustomEvent('planner-action-feedback', { detail: { type: 'info', message } }));
  }, []);

  const store = usePlannerStore(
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

  const activeDomainList = usePlannerStore((state) => state.activeDomains);
  const toggleDomainStore = usePlannerStore((state) => state.toggleDomain);
  const isKabelplanOpen = usePlannerStore((state) => Boolean(state.isKabelplanOpen));
  const lastCanvasView = usePlannerStore((state) => state.lastCanvasView ?? 'detail');
  const activeDomains = React.useMemo(() => new Set<Domain>(activeDomainList), [activeDomainList]);
  const toggleDomain = React.useCallback((domain: Domain) => toggleDomainStore(domain), [toggleDomainStore]);

  const isCircuitsView = store.viewMode === 'electric' && store.planView === 'circuits';
  const disabledReasons = resolvePlannerDisabledReasons({
    readOnlyShare,
    viewMode: store.viewMode,
    planView: store.planView,
  });

  const {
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
  } = useCanvasGraphProjection({
    viewMode: store.viewMode,
    planView: store.planView,
    nodes: store.nodes,
    edges: store.edges,
    waterNodes: store.waterNodes,
    waterEdges: store.waterEdges,
    electricalRevision: store.electricalRevision,
    highlightedNodeId: store.highlightedNodeId,
    highlightedEdgeId: store.highlightedEdgeId,
    selectedNodes: store.selectedNodes,
    selectedEdges: store.selectedEdges,
    activeDomains,
    backboneGrouping: store.backboneGrouping,
    plannerMode: store.plannerMode,
    plannerErrors: store.plannerErrors,
    collidingNodeId,
    requiresDragHandle: interaction.requiresDragHandle,
    cableRoutes,
  });

  const {
    screenToFlowPosition,
    fitMinZoom,
    fitPanelPadding,
    hasPendingFocus,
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
  } = useCanvasViewportEvents({
    viewMode: store.viewMode,
    planView: store.planView,
    isCircuitsView,
    isSingleLineView,
    nodes: store.nodes,
    waterNodes: store.waterNodes,
    singleLineProjection,
    singleLineProjectorRef,
    loadSingleLineProjector,
    isLayoutPending: store.isLayoutPending,
    autoStructurePending: store.autoStructurePending,
    templateStructurePending: store.templateStructurePending,
    structureAutoWiring: store.structureAutoWiring,
    phoneChrome,
    coarsePointer,
    compactViewport,
    isKabelplanOpen,
    readOnlyShare,
    firstTappedHandle: store.firstTappedHandle,
    setCollidingNodeId,
    canvasWrapperRef,
    showConnectionFeedback,
  });

  const arrangeableSelectedCount = useMemo(() => {
    const domainNodes = store.viewMode === 'water' ? store.waterNodes : store.nodes;
    const domainIds = new Set(domainNodes.map((node) => node.id));
    return store.selectedNodes.filter((node) => domainIds.has(node.id) && !isPresentationOnlyNode(node))
      .length;
  }, [store.viewMode, store.waterNodes, store.nodes, store.selectedNodes]);
  const showSelectionArrangeBar = !phoneChrome && !readOnlyShare && arrangeableSelectedCount >= 2;
  const { onDragOver, onDrop } = usePlannerDragDrop(screenToFlowPosition);
  useSequentialTapConnect(showConnectionFeedback);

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

  const handleSelectPlanView = React.useCallback(
    (next: 'detail' | 'single-line' | 'circuits') => {
      store.setPlanView?.(next);
    },
    [store]
  );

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

  const canConnectNodes = interaction.nodesConnectable && capabilities.canEditDetailTopology;
  const canReconnectEdges = interaction.edgesReconnectable && !isSingleLineView;

  const handleIsValidConnection = React.useCallback(
    (connection: Connection | Edge) => {
      if (readOnlyShare || isSingleLineView) return false;
      const ignoreEdgeId =
        reconnectingEdgeRef.current?.id ??
        ('id' in connection && typeof connection.id === 'string' ? connection.id : undefined);
      if (ignoreEdgeId) {
        return store.evaluateConnection(connection, { ignoreEdgeId }).allowed;
      }
      return store.isValidConnection(connection);
    },
    [readOnlyShare, isSingleLineView, store]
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
      const result = store.reconnectEdge(oldEdge.id, newConnection);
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
    [canReconnectEdges, store, showConnectionFeedback]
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

        const evaluation = store.evaluateConnection(candidate, { ignoreEdgeId: edge.id });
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
    [canReconnectEdges, store, showConnectionFeedback]
  );

  const handleConnect = React.useCallback(
    (connection: Connection) => {
      connectionAttempt.current = false;
      if (readOnlyShare || isSingleLineView) return;
      store.onConnect(connection);
      showConnectionFeedback('Verbindung erstellt.', 2200);
    },
    [isSingleLineView, store, readOnlyShare, showConnectionFeedback]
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

        const evaluation = store.evaluateConnection(candidate);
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
    [store, isSingleLineView, readOnlyShare, showConnectionFeedback]
  );

  return (
    <>
      <CanvasNotices
        readOnlyShare={readOnlyShare}
        viewMode={store.viewMode}
        waterWarning={store.waterWarning}
      />

      <CanvasEmptyStates
        viewMode={store.viewMode}
        isCircuitsView={isCircuitsView}
        isSingleLineView={isSingleLineView}
        electricNodeCount={store.nodes.length}
        waterNodeCount={store.waterNodes.length}
        capabilities={capabilities}
        disabledReasons={disabledReasons}
        addNode={store.addNode}
        onSelectPlanView={handleSelectPlanView}
      />

      <DesignatorContext.Provider value={designators}>
        {isCircuitsView ? (
          <>
            <DynamicCircuitTableView
              returnCanvasView={lastCanvasView}
              headerControls={
                !phoneChrome || store.focusMode ? (
                  <PlanViewSwitch view={store.planView} onSelect={handleSelectPlanView} />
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
            data-planner-mode={store.plannerMode}
            data-plan-view={store.viewMode === 'electric' ? store.planView : 'water'}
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
                  cancelPendingFocus();
                  noteUserViewportChange();
                }
              }}
              onNodesChange={store.viewMode === 'water' ? store.onWaterNodesChange : store.onNodesChange}
              onEdgesChange={store.viewMode === 'water' ? store.onWaterEdgesChange : store.onEdgesChange}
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
              onSelectionChange={store.onSelectionChange}
              onNodeMouseEnter={(_, node) => store.setHighlightedNodeId(node.id)}
              onNodeMouseLeave={() => store.setHighlightedNodeId(null)}
              onEdgeMouseEnter={(_, edge) => store.setHighlightedEdgeId(edge.id)}
              onEdgeMouseLeave={() => store.setHighlightedEdgeId(null)}
              onDragOver={readOnlyShare ? undefined : onDragOver}
              onDrop={readOnlyShare ? undefined : onDrop}
              fitView={!hasPendingFocus}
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
              onlyRenderVisibleElements={rawNodes.length > 50}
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
              connectOnClick={false}
              onNodeContextMenu={handleNodeContextMenu}
              onEdgeContextMenu={handleEdgeContextMenu}
              onPaneContextMenu={handlePaneContextMenu}
              onNodeDrag={handleNodeDrag}
              onNodeDragStop={handleNodeDragStop}
              onPaneClick={() => {
                setContextMenu(null);
                store.clearSelection();
              }}
              aria-label={`${store.viewMode === 'water' ? 'Wasserplan' : 'Elektrik-Schaltplan'} Arbeitsfläche`}
              ariaLabelConfig={FLOW_ARIA_LABEL_CONFIG}
              style={REACT_FLOW_STYLE}
              className={`planner-canvas planner-detail-${store.detailLevel} ${store.isLayoutPending ? 'planner-layout-animating' : ''}`}
            >
              <CableRouteSync />
              <ViewportZoomSync canvasWrapperRef={canvasWrapperRef} />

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
              <CanvasControlsAndMinimap
                phoneChrome={phoneChrome}
                compactCanvasControls={compactCanvasControls}
                hasNodes={rawNodes.length > 0}
                minimapOpen={minimapOpen}
                onToggleMinimap={() => setMinimapOpen((open) => !open)}
              />
              <TouchZoomFix />

              <CanvasTopHud
                phoneChrome={phoneChrome}
                viewMode={store.viewMode}
                planView={store.planView}
                isSingleLineView={isSingleLineView}
                onSelectPlanView={handleSelectPlanView}
                activeDomains={activeDomains}
                onToggleDomain={toggleDomain}
                trunkMode={store.trunkMode}
                onToggleTrunkMode={() => store.setTrunkMode(!store.trunkMode)}
                backboneGrouping={store.backboneGrouping}
                onToggleBackboneGrouping={() => {
                  if (!selectPlannerCapabilities(usePlannerStore.getState()).canToggleBackboneGrouping) {
                    return;
                  }
                  store.setBackboneGrouping(!store.backboneGrouping);
                }}
                backboneGroupingDisabled={!capabilities.canToggleBackboneGrouping}
                backboneGroupingDisabledReason={disabledReasons.backboneGrouping}
                detailLevel={store.detailLevel}
                onSelectDetailLevel={store.setDetailLevel}
                plannerMode={store.plannerMode}
                onSelectPlannerMode={store.setPlannerMode}
                searchSession={searchSession}
              />

              {traceLabel && (
                <Panel position="bottom-left" className="planner-circuit-trace-panel z-overlay">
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
                      onAlign={store.alignSelectedNodes}
                      onDistribute={store.distributeSelectedNodes}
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
