import React from 'react';
import dynamic from 'next/dynamic';
import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import type { EdgeEndpointsOpenRequest } from '../inspector/EdgeInspector';
import { Skeleton } from '../ui/Skeleton';
import type { PlannerState } from '../../store/slices/types';
import { usePlannerStore } from '../../store/usePlannerStore';
import { selectPlannerCapabilities, selectPlannerContentCapabilities } from '../../store/plannerCapabilities';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../lib/store';
import { getMemoizedSingleLineProjection } from '../../lib/domain/singleLineProjection';
import { useDashboardMetrics } from './hooks/useDashboardMetrics';
import { useRevisionGatedSnapshot } from './hooks/useRevisionGatedSnapshot';
import { getCableRoute } from '../edges/utils/cableRouteStore';

const EMPTY_NODES: PlannerState['nodes'] = [];
const EMPTY_EDGES: PlannerState['edges'] = [];
const EMPTY_WATER_NODES: PlannerState['waterNodes'] = [];
const EMPTY_WATER_EDGES: PlannerState['waterEdges'] = [];

export function InspectorLoadingFallback() {
  return (
    <div
      role="status"
      aria-label="Eigenschaften werden geladen"
      data-testid="inspector-loading-fallback"
      className="flex h-full w-full flex-col gap-3 p-4"
    >
      <Skeleton className="h-6 w-36" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-9 w-4/5" />
    </div>
  );
}

const DynamicInspector = dynamic(() => import('../Inspector'), {
  ssr: false,
  loading: InspectorLoadingFallback,
});

function readInspectorGraph(state: PlannerState) {
  return {
    nodes: state.nodes ?? EMPTY_NODES,
    waterNodes: state.waterNodes ?? EMPTY_WATER_NODES,
    edges: state.edges ?? EMPTY_EDGES,
    waterEdges: state.waterEdges ?? EMPTY_WATER_EDGES,
  };
}

function selectInspectorGraphInvalidationKey(state: PlannerState): string {
  return `${state.viewMode}:${state.electricalRevision ?? 0}:${state.nodes?.length ?? 0}:${state.edges?.length ?? 0}:${state.waterNodes?.length ?? 0}:${state.waterEdges?.length ?? 0}`;
}

function PlannerInspectorBody({
  hideHeader,
  edgeEndpointsOpenRequest,
  onConsumeEdgeEndpointsOpenRequest,
}: {
  hideHeader: boolean;
  edgeEndpointsOpenRequest?: EdgeEndpointsOpenRequest | null;
  onConsumeEdgeEndpointsOpenRequest?: (nonce: number) => void;
}) {
  const {
    rawElectricalRevision,
    electricalRevision,
    viewMode,
    planView,
    season,
    selectedNodes,
    selectedEdges,
    handleChangeLength,
    handleChangeFuseSize,
    handleChangeFuseOffset,
    handleChangeFuseType,
    handleChangeCableConditions,
    handleChangeFuseI2,
    handleChangeAcProtection,
    setEdgeIntent,
    setEdgeLockedWaypoints,
    reconnectEdge,
    deleteSelected,
    duplicateSelected,
    alignSelectedNodes,
    distributeSelectedNodes,
    updateNodeData,
    readOnlyShare,
    vehicleTemplateId,
    setVehicleTemplateId,
    autoWireSystem,
  } = usePlannerStore(
    useShallow((state) => ({
      rawElectricalRevision: state.electricalRevision,
      electricalRevision: state.electricalRevision ?? 0,
      viewMode: state.viewMode,
      planView: state.planView ?? 'detail',
      season: state.season,
      selectedNodes: state.selectedNodes,
      selectedEdges: state.selectedEdges,
      handleChangeLength: state.handleChangeLength,
      handleChangeFuseSize: state.handleChangeFuseSize,
      handleChangeFuseOffset: state.handleChangeFuseOffset,
      handleChangeFuseType: state.handleChangeFuseType,
      handleChangeCableConditions: state.handleChangeCableConditions,
      handleChangeFuseI2: state.handleChangeFuseI2,
      handleChangeAcProtection: state.handleChangeAcProtection,
      setEdgeIntent: state.setEdgeIntent,
      setEdgeLockedWaypoints: state.setEdgeLockedWaypoints,
      reconnectEdge: state.reconnectEdge,
      deleteSelected: state.deleteSelected,
      duplicateSelected: state.duplicateSelected,
      alignSelectedNodes: state.alignSelectedNodes,
      distributeSelectedNodes: state.distributeSelectedNodes,
      updateNodeData: state.updateNodeData,
      readOnlyShare: state.readOnlyShare,
      vehicleTemplateId: state.vehicleTemplateId ?? null,
      setVehicleTemplateId: state.setVehicleTemplateId,
      autoWireSystem: state.autoWireSystem,
    }))
  );

  const { snapshot: graph } = useRevisionGatedSnapshot(
    'contentRevision',
    readInspectorGraph,
    selectInspectorGraphInvalidationKey
  );
  const { nodes, waterNodes, edges, waterEdges } = graph;

  const calculatedSolarWatts = useAppStore((state) => state.calculatedSolarWatts);

  const { domainSelectedEdges, domainSelectedNodes, selectedEdge, selectedNode } = React.useMemo(() => {
    const domainEdges = viewMode === 'water' ? waterEdges : edges;
    const domainNodes = viewMode === 'water' ? waterNodes : nodes;
    const domainEdgeIds = new Set(domainEdges.map((e) => e.id));
    const domainNodeIds = new Set(domainNodes.map((n) => n.id));

    const filteredEdges = selectedEdges.filter((e) => domainEdgeIds.has(e.id));
    const filteredNodes = selectedNodes.filter((n) => domainNodeIds.has(n.id));

    const edgeId = filteredEdges.at(0)?.id ?? null;
    const nodeId = filteredNodes.at(0)?.id ?? null;

    return {
      domainSelectedEdges: filteredEdges,
      domainSelectedNodes: filteredNodes,
      selectedEdge: domainEdges.find((e) => e.id === edgeId) ?? null,
      selectedNode: domainNodes.find((n) => n.id === nodeId) ?? null,
    };
  }, [viewMode, waterEdges, edges, waterNodes, nodes, selectedEdges, selectedNodes]);

  const singleLineProjection = React.useMemo(
    () =>
      viewMode === 'electric' && planView === 'single-line'
        ? getMemoizedSingleLineProjection(nodes, edges, electricalRevision)
        : null,
    [viewMode, planView, nodes, edges, electricalRevision]
  );

  const bundledConductorCount = React.useMemo(() => {
    if (!singleLineProjection || !selectedEdge) return undefined;
    const primaryId = singleLineProjection.edgeIdToPrimaryId.get(selectedEdge.id) ?? selectedEdge.id;
    const bundledIds = singleLineProjection.primaryIdToBundledIds.get(primaryId);
    return bundledIds && bundledIds.length > 1 ? bundledIds.length : undefined;
  }, [singleLineProjection, selectedEdge]);

  const multiSelectionBundledConductorCount = React.useMemo(() => {
    if (!singleLineProjection || domainSelectedEdges.length === 0) return undefined;
    const expanded = new Set<string>();
    for (const edge of domainSelectedEdges) {
      const primaryId = singleLineProjection.edgeIdToPrimaryId.get(edge.id) ?? edge.id;
      const bundledIds = singleLineProjection.primaryIdToBundledIds.get(primaryId);
      if (bundledIds && bundledIds.length > 0) {
        for (const id of bundledIds) expanded.add(id);
      } else {
        expanded.add(edge.id);
      }
    }
    return expanded.size > domainSelectedEdges.length ? expanded.size : undefined;
  }, [singleLineProjection, domainSelectedEdges]);

  const metrics = useDashboardMetrics(nodes, edges, season, calculatedSolarWatts, undefined, waterNodes, {
    electricalRevision: rawElectricalRevision,
    includeEnergyBalance: false,
  });
  const capabilities = usePlannerStore(selectPlannerCapabilities);
  const contentCapabilities = usePlannerStore(selectPlannerContentCapabilities);
  const isCircuitsView = viewMode === 'electric' && planView === 'circuits';
  const canArrangeNodes = capabilities.canMutatePlan && !isCircuitsView;

  const handleChangeIntent = React.useCallback(
    (id: string, intent: 'auto' | 'user' | 'locked') => {
      const waypoints = intent === 'locked' ? getCableRoute(id)?.waypoints : undefined;
      setEdgeIntent(id, intent, waypoints);
    },
    [setEdgeIntent]
  );

  return (
    /* Die Spaltenbreite setzt der Container in PlannerInner (Slide-over vs.
       Spalte); hier füllt das Panel nur noch den zugewiesenen Platz. */
    <div className="relative z-chrome flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-surface-panel">
      <div className="h-full w-full">
        <DynamicInspector
          selectedEdge={selectedEdge}
          selectedNode={selectedNode}
          selectedNodes={domainSelectedNodes}
          selectedNodesCount={domainSelectedNodes.length}
          selectedEdgesCount={domainSelectedEdges.length}
          bundledConductorCount={bundledConductorCount}
          multiSelectionBundledConductorCount={multiSelectionBundledConductorCount}
          onChangeLength={handleChangeLength}
          onChangeFuseSize={handleChangeFuseSize}
          onChangeFuseOffset={handleChangeFuseOffset}
          onChangeFuseType={handleChangeFuseType}
          onChangeCableConditions={handleChangeCableConditions}
          onChangeFuseI2={handleChangeFuseI2}
          onChangeAcProtection={handleChangeAcProtection}
          onChangeIntent={handleChangeIntent}
          onChangeLockedWaypoints={capabilities.canEditDetailTopology ? setEdgeLockedWaypoints : undefined}
          onReconnectEdge={capabilities.canEditDetailTopology ? reconnectEdge : undefined}
          allowRouteReset={capabilities.canEditDetailTopology}
          edgeEndpointsOpenRequest={edgeEndpointsOpenRequest}
          onConsumeEdgeEndpointsOpenRequest={onConsumeEdgeEndpointsOpenRequest}
          onAlign={canArrangeNodes ? alignSelectedNodes : undefined}
          onDistribute={canArrangeNodes ? distributeSelectedNodes : undefined}
          onDuplicate={capabilities.canEditGraphElements ? duplicateSelected : undefined}
          onDelete={capabilities.canEditGraphElements ? deleteSelected : undefined}
          onUpdateNodeData={updateNodeData}
          edges={edges}
          chargingTimeStr={metrics.chargingTimeStr}
          calculatedSolarWatts={calculatedSolarWatts}
          nodes={nodes}
          viewMode={viewMode}
          readOnly={readOnlyShare}
          hideHeader={hideHeader}
          vehicleTemplateId={vehicleTemplateId}
          onChangeVehicleTemplateId={readOnlyShare ? undefined : setVehicleTemplateId}
          onRecalculateCableLengths={contentCapabilities.canAutoWirePlan ? autoWireSystem : undefined}
        />
      </div>
    </div>
  );
}

export function PlannerInspector({
  hideHeader = false,
  edgeEndpointsOpenRequest,
  onConsumeEdgeEndpointsOpenRequest,
}: {
  hideHeader?: boolean;
  edgeEndpointsOpenRequest?: EdgeEndpointsOpenRequest | null;
  onConsumeEdgeEndpointsOpenRequest?: (nonce: number) => void;
} = {}) {
  const { isInspectorOpen, toggleInspector } = usePlannerStore(
    useShallow((state) => ({
      isInspectorOpen: state.isInspectorOpen,
      toggleInspector: state.toggleInspector,
    }))
  );

  return (
    <>
      {/* Ein-/Ausklappen der dritten Spalte — nur ab 1280 px, wo der Inspector
          tatsächlich andockt. Darunter ist er ein Slide-over mit eigenem
          Schließen-Knopf (siehe PlannerInner). */}
      <button
        type="button"
        onClick={toggleInspector}
        /* `xl:visible` ist Pflicht, nicht Kosmetik: Der Griff liegt innerhalb
           der `<aside id="inspector-panel">`, und die trägt im eingeklappten
           Zustand `xl:invisible` (damit ihr Inhalt nicht in die Tab-Reihenfolge
           rutscht). `visibility` wird vererbt und ist am Kind nur mit einer
           ausdrücklichen `visible`-Regel aufhebbar — ohne sie war der Griff
           genau dann unsichtbar, wenn er gebraucht wurde: Nach dem Schließen
           ließ sich die Spalte am Desktop nur über eine neue Auswahl öffnen. */
        className={`planner-inspector-toggle cad-btn cad-btn--line absolute top-1/2 z-popover hidden h-11 w-11 -translate-y-1/2 items-center justify-center transition-[right] duration-150 motion-reduce:transition-none xl:visible xl:inline-flex ${
          isInspectorOpen ? 'planner-inspector-toggle--open' : 'right-0.5'
        }`}
        title={isInspectorOpen ? 'Inspector einklappen' : 'Inspector ausklappen'}
        aria-label={isInspectorOpen ? 'Rechte Sidebar einklappen' : 'Rechte Sidebar ausklappen'}
        aria-expanded={isInspectorOpen}
        aria-controls="inspector-panel"
      >
        {isInspectorOpen ? (
          <PanelRightClose size={14} aria-hidden="true" />
        ) : (
          <PanelRightOpen size={14} aria-hidden="true" />
        )}
      </button>

      {isInspectorOpen && (
        <PlannerInspectorBody
          hideHeader={hideHeader}
          edgeEndpointsOpenRequest={edgeEndpointsOpenRequest}
          onConsumeEdgeEndpointsOpenRequest={onConsumeEdgeEndpointsOpenRequest}
        />
      )}
    </>
  );
}
