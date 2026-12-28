import React from 'react';
import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import Inspector from '../Inspector';
import { usePlannerStore } from '../../store/usePlannerStore';
import { selectPlannerCapabilities, selectPlannerContentCapabilities } from '../../store/plannerCapabilities';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../lib/store';
import { getMemoizedSingleLineProjection } from '../../lib/domain/singleLineProjection';
import { useDashboardMetrics } from './hooks/useDashboardMetrics';
import { getCableRoute } from '../edges/utils/cableRouteStore';

export function PlannerInspector({ hideHeader = false }: { hideHeader?: boolean } = {}) {
  const {
    nodes,
    waterNodes,
    edges,
    waterEdges,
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
    reconnectEdge,
    deleteSelected,
    duplicateSelected,
    alignSelectedNodes,
    distributeSelectedNodes,
    updateNodeData,
    isInspectorOpen,
    toggleInspector,
    readOnlyShare,
    vehicleTemplateId,
    setVehicleTemplateId,
    autoWireSystem,
  } = usePlannerStore(
    useShallow((state) => ({
      nodes: state.nodes,
      waterNodes: state.waterNodes,
      edges: state.edges,
      waterEdges: state.waterEdges,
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
      reconnectEdge: state.reconnectEdge,
      deleteSelected: state.deleteSelected,
      duplicateSelected: state.duplicateSelected,
      alignSelectedNodes: state.alignSelectedNodes,
      distributeSelectedNodes: state.distributeSelectedNodes,
      updateNodeData: state.updateNodeData,
      isInspectorOpen: state.isInspectorOpen,
      toggleInspector: state.toggleInspector,
      readOnlyShare: state.readOnlyShare,
      vehicleTemplateId: state.vehicleTemplateId ?? null,
      setVehicleTemplateId: state.setVehicleTemplateId,
      autoWireSystem: state.autoWireSystem,
    }))
  );

  const calculatedSolarWatts = useAppStore((state) => state.calculatedSolarWatts);

  const domainEdges = viewMode === 'water' ? (waterEdges ?? []) : edges;
  const domainNodes = viewMode === 'water' ? waterNodes : nodes;
  const domainEdgeIds = new Set(domainEdges.map((e) => e.id));
  const domainNodeIds = new Set(domainNodes.map((n) => n.id));

  const domainSelectedEdges = selectedEdges.filter((e) => domainEdgeIds.has(e.id));
  const domainSelectedNodes = selectedNodes.filter((n) => domainNodeIds.has(n.id));

  const selectedEdgeId = domainSelectedEdges.at(0)?.id ?? null;
  const selectedNodeId = domainSelectedNodes.at(0)?.id ?? null;

  const selectedEdge = domainEdges.find((e) => e.id === selectedEdgeId) ?? null;
  const selectedNode = domainNodes.find((n) => n.id === selectedNodeId) ?? null;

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

  const handleChangeIntent = React.useCallback(
    (id: string, intent: 'auto' | 'user' | 'locked') => {
      const waypoints = intent === 'locked' ? getCableRoute(id)?.waypoints : undefined;
      setEdgeIntent(id, intent, waypoints);
    },
    [setEdgeIntent]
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

      {/* Die Spaltenbreite setzt der Container in PlannerInner (Slide-over vs.
          Spalte); hier füllt das Panel nur noch den zugewiesenen Platz. */}
      <div className="relative z-chrome flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-surface-panel">
        <div className="h-full w-full">
          <Inspector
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
            onReconnectEdge={
              readOnlyShare || (viewMode === 'electric' && planView === 'single-line')
                ? undefined
                : reconnectEdge
            }
            allowRouteReset={!(viewMode === 'electric' && planView === 'single-line')}
            onAlign={alignSelectedNodes}
            onDistribute={distributeSelectedNodes}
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
    </>
  );
}
