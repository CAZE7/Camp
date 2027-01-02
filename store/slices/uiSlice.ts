import type { Edge } from '@xyflow/react';
import { dedupePlannerErrors, type PlannerError } from '../../lib/planner/plannerError';
import type {
  PlannerFlowNode,
  PlannerSlice,
  PlannerState,
  PlannerWaterEdge,
  ReadOnlyShareBackup,
} from './types';
import type { PlannerOverlay, PlannerOverlayId } from '../../components/planner/ui/overlayRoute';
import { DOMAINS } from '../../lib/domain/plannerDomains';
import { nodesWithUniqueDesignators } from '../../components/nodes/designatorModel';
import type { CableEdgeData } from '../../lib/domain/cableEdgeData';
import { setReadOnlyPersistenceSuppressed } from '../readOnlyPersistenceGuard';
import { selectPlannerCapabilities } from '../plannerCapabilities';
import { withHistory } from './graphInternals';
import { DEFAULT_SOLAR_REGION_ID, isSolarMonth, isSolarRegionId } from '../../lib/solarIrradiance';

let waterWarningTimer: ReturnType<typeof setTimeout> | null = null;

export function clearWaterWarningTimer(): void {
  if (waterWarningTimer !== null) {
    clearTimeout(waterWarningTimer);
    waterWarningTimer = null;
  }
}

function sameStringArray(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameErrorDetails(a: PlannerError['details'], b: PlannerError['details']): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || a[key] !== b[key]) return false;
  }
  return true;
}

function samePlannerErrorList(a: readonly PlannerError[], b: readonly PlannerError[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i];
    const right = b[i];
    if (left === right) continue;
    if (!left || !right) return false;
    if (
      left.code !== right.code ||
      left.severity !== right.severity ||
      left.category !== right.category ||
      left.message !== right.message ||
      left.explanation !== right.explanation ||
      left.suggestedFix !== right.suggestedFix ||
      !sameStringArray(left.nodeIds, right.nodeIds) ||
      !sameStringArray(left.edgeIds, right.edgeIds) ||
      !sameErrorDetails(left.details, right.details)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Entfernt `.selected` nur bei tatsächlich markierten Elementen und bewahrt
 * Objekt- sowie Array-Identität für unberührte Elemente (Regel Q).
 */
function clearElementSelection<T extends { selected?: boolean }>(items: T[]): T[] {
  let changed = false;
  const next = items.map((item) => {
    if (!item.selected) return item;
    changed = true;
    return { ...item, selected: false };
  });
  return changed ? next : items;
}

/**
 * Synchronisiert `.selected` mit einer Zielmenge von IDs, ohne unveränderte
 * Elemente oder Arrays zu klonen (Regel Q).
 */
function syncElementSelection<T extends { id: string; selected?: boolean }>(
  items: T[],
  selectedIds: ReadonlySet<string>
): T[] {
  let changed = false;
  const next = items.map((item) => {
    const shouldSelect = selectedIds.has(item.id);
    if ((item.selected ?? false) === shouldSelect) return item;
    changed = true;
    return { ...item, selected: shouldSelect };
  });
  return changed ? next : items;
}

/**
 * UI-Slice: alles, was die Anordnung/Oberfläche des Planers beschreibt —
 * Modus, Panel-Offen-Zustände, Saison, Hinweismeldungen, Selektion und
 * Anzeigeschalter. Bewusst frei von Graphmutationen; die Selektions-Setter
 * schreiben nur Flagnamen des Graph-Slices fort.
 */
export type UiSlice = Pick<
  PlannerState,
  | 'viewMode'
  | 'setViewMode'
  | 'isSidebarOpen'
  | 'setSidebarOpen'
  | 'toggleSidebar'
  | 'isInspectorOpen'
  | 'setInspectorOpen'
  | 'toggleInspector'
  | 'isKabelplanOpen'
  | 'setKabelplanOpen'
  | 'toggleKabelplan'
  | 'isCanvasSearchOpen'
  | 'setCanvasSearchOpen'
  | 'systemMessage'
  | 'setSystemMessage'
  | 'season'
  | 'setSeason'
  | 'energyBalancePresetId'
  | 'setEnergyBalancePresetId'
  | 'energyBalanceRegionId'
  | 'setEnergyBalanceRegionId'
  | 'energyBalanceMonth'
  | 'setEnergyBalanceMonth'
  | 'energyBalanceManualYieldOpen'
  | 'setEnergyBalanceManualYieldOpen'
  | 'energyBalanceManualYieldInput'
  | 'setEnergyBalanceManualYieldInput'
  | 'energyBalanceDrivingHoursOverride'
  | 'setEnergyBalanceDrivingHoursOverride'
  | 'energyBalanceShoreEnabled'
  | 'setEnergyBalanceShoreEnabled'
  | 'energyBalanceShoreHoursOverride'
  | 'setEnergyBalanceShoreHoursOverride'
  | 'vehicleTemplateId'
  | 'setVehicleTemplateId'
  | 'waterWarning'
  | 'setWaterWarning'
  | 'firstTappedHandle'
  | 'setFirstTappedHandle'
  | 'isLayoutPending'
  | 'setIsLayoutPending'
  | 'selectedNodes'
  | 'selectedEdges'
  | 'setSelectedNodes'
  | 'setSelectedEdges'
  | 'clearSelection'
  | 'highlightedNodeId'
  | 'highlightedEdgeId'
  | 'setHighlightedNodeId'
  | 'setHighlightedEdgeId'
  | 'trunkMode'
  | 'setTrunkMode'
  | 'backboneGrouping'
  | 'setBackboneGrouping'
  | 'guidedMode'
  | 'setGuidedMode'
  | 'detailLevel'
  | 'setDetailLevel'
  | 'focusMode'
  | 'setFocusMode'
  | 'plannerMode'
  | 'setPlannerMode'
  | 'planView'
  | 'lastCanvasView'
  | 'setPlanView'
  | 'activeDomains'
  | 'toggleDomain'
  | 'autoWireReport'
  | 'overlay'
  | 'openOverlay'
  | 'closeOverlay'
  | 'plannerMessage'
  | 'setPlannerMessage'
  | 'plannerErrors'
  | 'addPlannerError'
  | 'clearPlannerErrors'
  | 'setPlannerErrors'
  | 'lockedMutationErrors'
  | 'addLockedMutationError'
  | 'clearLockedMutationErrors'
  | 'readOnlyShare'
  | 'readOnlySharePlan'
  | 'readOnlyShareBackup'
  | 'enterReadOnlyShare'
  | 'exitReadOnlyShare'
  | 'promoteReadOnlyShareToEditable'
>;

export const createUiSlice: PlannerSlice<UiSlice> = (set, get) => ({
  viewMode: 'electric',
  setViewMode: (mode) =>
    set((state) => {
      if (state.viewMode === mode) return state;
      clearWaterWarningTimer();
      const nextNodes = clearElementSelection(state.nodes);
      const nextEdges = clearElementSelection(state.edges);
      const nextWaterNodes = clearElementSelection(state.waterNodes);
      const nextWaterEdges = clearElementSelection(state.waterEdges);
      return {
        viewMode: mode,
        waterWarning: null,
        firstTappedHandle: null,
        selectedNodes: state.selectedNodes.length > 0 ? [] : state.selectedNodes,
        selectedEdges: state.selectedEdges.length > 0 ? [] : state.selectedEdges,
        highlightedNodeId: null,
        highlightedEdgeId: null,
        ...(nextNodes !== state.nodes ? { nodes: nextNodes } : {}),
        ...(nextEdges !== state.edges ? { edges: nextEdges } : {}),
        ...(nextWaterNodes !== state.waterNodes ? { waterNodes: nextWaterNodes } : {}),
        ...(nextWaterEdges !== state.waterEdges ? { waterEdges: nextWaterEdges } : {}),
      };
    }),
  isSidebarOpen: true,
  setSidebarOpen: (isOpen) => set({ isSidebarOpen: isOpen }),
  toggleSidebar: () => set((state) => ({ isSidebarOpen: !state.isSidebarOpen })),

  // Standardmäßig sichtbar: ab 1280 px ist der Inspector die dritte Spalte des
  // festen Desktop-Layouts. Auf Tablet/Handy steuert das Layout selbst, ob
  // daraus ein Slide-over oder ein Tab wird.
  isInspectorOpen: true,
  setInspectorOpen: (isOpen) => set({ isInspectorOpen: isOpen }),
  toggleInspector: () => set((state) => ({ isInspectorOpen: !state.isInspectorOpen })),
  isKabelplanOpen: false,
  setKabelplanOpen: (isOpen) => set({ isKabelplanOpen: isOpen }),
  toggleKabelplan: () => set((state) => ({ isKabelplanOpen: !state.isKabelplanOpen })),
  isCanvasSearchOpen: false,
  setCanvasSearchOpen: (isOpen) =>
    set((state) => (state.isCanvasSearchOpen === isOpen ? state : { isCanvasSearchOpen: isOpen })),
  systemMessage: null,
  setSystemMessage: (msg) => set({ systemMessage: msg }),
  plannerErrors: [],
  addPlannerError: (error) =>
    set((state) => ({ plannerErrors: dedupePlannerErrors([...state.plannerErrors, error]) })),
  clearPlannerErrors: () => set({ plannerErrors: [] }),
  setPlannerErrors: (errors) =>
    set((state) => {
      const next = dedupePlannerErrors(errors);
      return samePlannerErrorList(state.plannerErrors, next) ? state : { plannerErrors: next };
    }),
  // Separate Quelle: Dashboard ersetzt `plannerErrors` mit der jeweils
  // aktuellen Validierungsliste; blockierte Lock-Mutationen müssen bis zum
  // expliziten Entsperren trotzdem als Warnung sichtbar bleiben.
  lockedMutationErrors: [],
  addLockedMutationError: (error) =>
    set((state) => ({ lockedMutationErrors: dedupePlannerErrors([...state.lockedMutationErrors, error]) })),
  clearLockedMutationErrors: (edgeId) =>
    set((state) => ({
      lockedMutationErrors:
        edgeId === undefined
          ? []
          : state.lockedMutationErrors.filter((error) => !error.edgeIds.includes(edgeId)),
    })),
  season: 'summer',
  setSeason: (season) => set({ season, energyBalanceMonth: null }),
  energyBalancePresetId: null,
  setEnergyBalancePresetId: (presetId) =>
    set((state) => (state.energyBalancePresetId === presetId ? state : { energyBalancePresetId: presetId })),
  energyBalanceRegionId: 'central_europe',
  setEnergyBalanceRegionId: (regionId) =>
    set((state) => (state.energyBalanceRegionId === regionId ? state : { energyBalanceRegionId: regionId })),
  energyBalanceMonth: null,
  setEnergyBalanceMonth: (month) =>
    set((state) => (state.energyBalanceMonth === month ? state : { energyBalanceMonth: month })),
  energyBalanceManualYieldOpen: false,
  setEnergyBalanceManualYieldOpen: (open) =>
    set((state) => {
      const next = typeof open === 'function' ? open(state.energyBalanceManualYieldOpen) : open;
      return state.energyBalanceManualYieldOpen === next ? state : { energyBalanceManualYieldOpen: next };
    }),
  energyBalanceManualYieldInput: '',
  setEnergyBalanceManualYieldInput: (value) =>
    set((state) =>
      state.energyBalanceManualYieldInput === value ? state : { energyBalanceManualYieldInput: value }
    ),
  energyBalanceDrivingHoursOverride: undefined,
  setEnergyBalanceDrivingHoursOverride: (hours) =>
    set((state) =>
      state.energyBalanceDrivingHoursOverride === hours ? state : { energyBalanceDrivingHoursOverride: hours }
    ),
  energyBalanceShoreEnabled: false,
  setEnergyBalanceShoreEnabled: (enabled) =>
    set((state) => {
      const next = typeof enabled === 'function' ? enabled(state.energyBalanceShoreEnabled) : enabled;
      return state.energyBalanceShoreEnabled === next ? state : { energyBalanceShoreEnabled: next };
    }),
  energyBalanceShoreHoursOverride: undefined,
  setEnergyBalanceShoreHoursOverride: (hours) =>
    set((state) =>
      state.energyBalanceShoreHoursOverride === hours ? state : { energyBalanceShoreHoursOverride: hours }
    ),
  vehicleTemplateId: null,
  setVehicleTemplateId: (vehicleTemplateId) =>
    set((state) => (state.vehicleTemplateId === vehicleTemplateId ? state : { vehicleTemplateId })),
  waterWarning: null,
  setWaterWarning: (warning, autoClearMs) => {
    clearWaterWarningTimer();
    set((state) => (state.waterWarning === warning ? state : { waterWarning: warning }));
    if (warning !== null && autoClearMs !== undefined && autoClearMs > 0) {
      waterWarningTimer = setTimeout(() => {
        waterWarningTimer = null;
        set((state) => (state.waterWarning === null ? state : { waterWarning: null }));
      }, autoClearMs);
    }
  },
  firstTappedHandle: null,
  setFirstTappedHandle: (update) =>
    set({ firstTappedHandle: typeof update === 'function' ? update(get().firstTappedHandle) : update }),
  isLayoutPending: false,
  setIsLayoutPending: (pending) => set({ isLayoutPending: pending }),
  selectedNodes: [],
  selectedEdges: [],
  setSelectedNodes: (nodes) =>
    set((state) => {
      const selectedIds = new Set(nodes.map((node) => node.id));
      const nextNodes = syncElementSelection(state.nodes, selectedIds);
      const nextWaterNodes = syncElementSelection(state.waterNodes, selectedIds);
      if (
        nodes.length === 0 &&
        state.selectedNodes.length === 0 &&
        nextNodes === state.nodes &&
        nextWaterNodes === state.waterNodes
      ) {
        return state;
      }
      return {
        selectedNodes: nodes,
        ...(nextNodes !== state.nodes ? { nodes: nextNodes } : {}),
        ...(nextWaterNodes !== state.waterNodes ? { waterNodes: nextWaterNodes } : {}),
      };
    }),
  setSelectedEdges: (edges) =>
    set((state) => {
      const selectedIds = new Set(edges.map((edge) => edge.id));
      const nextEdges = syncElementSelection(state.edges, selectedIds);
      const nextWaterEdges = syncElementSelection(state.waterEdges, selectedIds);
      if (
        edges.length === 0 &&
        state.selectedEdges.length === 0 &&
        nextEdges === state.edges &&
        nextWaterEdges === state.waterEdges
      ) {
        return state;
      }
      return {
        selectedEdges: edges,
        ...(nextEdges !== state.edges ? { edges: nextEdges } : {}),
        ...(nextWaterEdges !== state.waterEdges ? { waterEdges: nextWaterEdges } : {}),
      };
    }),
  clearSelection: () =>
    set((state) => {
      const nextNodes = clearElementSelection(state.nodes);
      const nextEdges = clearElementSelection(state.edges);
      const nextWaterNodes = clearElementSelection(state.waterNodes);
      const nextWaterEdges = clearElementSelection(state.waterEdges);
      const hasSelectedMirror = state.selectedNodes.length > 0 || state.selectedEdges.length > 0;
      const hasFirstTappedHandle = state.firstTappedHandle !== null;
      if (
        !hasSelectedMirror &&
        !hasFirstTappedHandle &&
        nextNodes === state.nodes &&
        nextEdges === state.edges &&
        nextWaterNodes === state.waterNodes &&
        nextWaterEdges === state.waterEdges
      ) {
        return state;
      }
      return {
        ...(state.selectedNodes.length > 0 ? { selectedNodes: [] } : {}),
        ...(state.selectedEdges.length > 0 ? { selectedEdges: [] } : {}),
        ...(hasFirstTappedHandle ? { firstTappedHandle: null } : {}),
        ...(nextNodes !== state.nodes ? { nodes: nextNodes } : {}),
        ...(nextEdges !== state.edges ? { edges: nextEdges } : {}),
        ...(nextWaterNodes !== state.waterNodes ? { waterNodes: nextWaterNodes } : {}),
        ...(nextWaterEdges !== state.waterEdges ? { waterEdges: nextWaterEdges } : {}),
      };
    }),
  highlightedNodeId: null,
  highlightedEdgeId: null,
  setHighlightedNodeId: (id) => set({ highlightedNodeId: id }),
  setHighlightedEdgeId: (id) => set({ highlightedEdgeId: id }),
  // Domänen-Filter: alle Domänen standardmäßig aktiv (wie bisher im Canvas).
  // Mindestens eine bleibt aktiv — sonst wäre der Plan leer und der Nutzer
  // hätte keinen sichtbaren Weg zurück (Kommentar aus `FlowCanvas`).
  activeDomains: [...DOMAINS],
  toggleDomain: (domain) =>
    set((state) => {
      const next = new Set(state.activeDomains);
      if (next.has(domain)) {
        if (next.size === 1) return {};
        next.delete(domain);
      } else {
        next.add(domain);
      }
      return { activeDomains: [...next] };
    }),
  trunkMode: false,
  setTrunkMode: (enabled) => set({ trunkMode: enabled }),
  backboneGrouping: true,
  setBackboneGrouping: (enabled) => set({ backboneGrouping: enabled }),
  // Nutzer-Entscheidung 2026-11-06: Die Schrittleiste („Anlage · Kern ·
  // Verbinden · Prüfen · Ergebnis") ist entfallen. `guidedMode` steuert
  // deshalb keine Oberfläche mehr.
  //
  // Das Feld bleibt absichtlich bestehen: `store/slices/persistence.ts`
  // (DO-NOT-TOUCH) liest und schreibt es beim Migrieren gespeicherter Pläne.
  // Ein Entfernen würde die Persistenz brechen. Der Default ist `false`,
  // damit ein Altbestand ohne Angabe nicht wie ein aktiver Modus aussieht.
  guidedMode: false,
  setGuidedMode: (enabled) => set({ guidedMode: enabled }),
  // Default ist die volle Karte: Niemand verliert beim ersten Öffnen Werte,
  // die er vorher gesehen hat. „Übersichtlich" ist ein bewusster Klick.
  detailLevel: 'detail',
  setDetailLevel: (level) => set({ detailLevel: level }),
  // Fokusmodus: Der Planer übernimmt das Fenster (eigene Anwendung statt
  // eingebetteter Seitenabschnitt). Reine Anzeigeentscheidung, nicht persistiert.
  focusMode: false,
  setFocusMode: (enabled) => set({ focusMode: enabled }),
  // V2: Einstieg ist die PLANUNG — erst die elektrische Wahrheit, dann der
  // Einbauort, dann die Prüfung. Der Modus ist reine Anzeige (ADR 0008).
  plannerMode: 'planung',
  setPlannerMode: (mode) => set({ plannerMode: mode }),
  // Darstellungsart des Elektrikplans (Detailplan / Einlinien / Stromkreise).
  // Unabhängig von viewMode und plannerMode; reine Lese-Ableitung (Regel Q).
  planView: 'detail',
  lastCanvasView: 'detail',
  setPlanView: (view) =>
    set((state) => {
      if (state.planView === view) return state;
      clearWaterWarningTimer();
      const nextCapabilities = selectPlannerCapabilities({
        readOnlyShare: state.readOnlyShare,
        viewMode: state.viewMode,
        planView: view,
      });
      const shouldClearAutoWirePreview =
        state.autoWirePreview !== null &&
        (!nextCapabilities.canEditDetailTopology || state.viewMode === 'water');
      return {
        planView: view,
        waterWarning: null,
        ...(view !== 'circuits' ? { lastCanvasView: view } : {}),
        ...(shouldClearAutoWirePreview ? { autoWirePreview: null } : {}),
      };
    }),
  // Erst ein Auto-Wire-Lauf erzeugt einen Bericht; `null` heißt „noch nie
  // gelaufen“ und ist bewusst von „gelaufen, keine Konflikte“ unterscheidbar.
  autoWireReport: null,
  // Overlay-Manager: genau eine offene Ebene (siehe `ui/overlayRoute.ts`).
  // Nicht persistiert — eine offene Ebene nach einem Reload wäre ein Zustand,
  // den der Nutzer nicht ausgelöst hat.
  overlay: null,
  openOverlay: (overlay: PlannerOverlay) =>
    set((state) =>
      state.overlay?.id === overlay.id && state.overlay.key === overlay.key ? state : { overlay }
    ),
  closeOverlay: (id?: PlannerOverlayId) =>
    set((state) => {
      if (!state.overlay) return state;
      if (id !== undefined && state.overlay.id !== id) return state;
      return { overlay: null };
    }),
  // EINE Meldung im Meldungsplatz. Einstiegstext und Aktionsmeldung liegen
  // beide hier — eine neue ersetzt die alte, es gibt keine Warteschlange.
  plannerMessage: null,
  setPlannerMessage: (message) => set({ plannerMessage: message }),

  // Schreibgeschützter Teilen-Modus (`#plan=...&view=ro`): hält den geteilten Plan
  // isoliert im Speicher, ohne `PLANNER_STORAGE_KEY` oder IndexedDB zu überschreiben.
  readOnlyShare: false,
  readOnlySharePlan: null,
  readOnlyShareBackup: null,
  enterReadOnlyShare: (plan) => {
    clearWaterWarningTimer();
    setReadOnlyPersistenceSuppressed(true);
    set((state) => {
      const backup: ReadOnlyShareBackup = state.readOnlyShare
        ? (state.readOnlyShareBackup ?? {
            viewMode: state.viewMode,
            season: state.season,
            energyBalanceRegionId: state.energyBalanceRegionId,
            energyBalanceMonth: state.energyBalanceMonth,
            nodes: state.nodes,
            edges: state.edges,
            waterNodes: state.waterNodes,
            waterEdges: state.waterEdges,
            historyPast: state.historyPast,
            historyFuture: state.historyFuture,
            canUndo: state.canUndo,
            canRedo: state.canRedo,
            lockedMutationErrors: state.lockedMutationErrors,
          })
        : {
            viewMode: state.viewMode,
            season: state.season,
            energyBalanceRegionId: state.energyBalanceRegionId,
            energyBalanceMonth: state.energyBalanceMonth,
            nodes: state.nodes,
            edges: state.edges,
            waterNodes: state.waterNodes,
            waterEdges: state.waterEdges,
            historyPast: state.historyPast,
            historyFuture: state.historyFuture,
            canUndo: state.canUndo,
            canRedo: state.canRedo,
            lockedMutationErrors: state.lockedMutationErrors,
          };

      return {
        readOnlyShare: true,
        readOnlySharePlan: plan,
        readOnlyShareBackup: backup,
        viewMode: plan.viewMode,
        waterWarning: null,
        season: plan.season,
        energyBalanceRegionId: isSolarRegionId(plan.energyBalanceRegionId)
          ? plan.energyBalanceRegionId
          : DEFAULT_SOLAR_REGION_ID,
        energyBalanceMonth: isSolarMonth(plan.energyBalanceMonth) ? plan.energyBalanceMonth : null,
        nodes: nodesWithUniqueDesignators(plan.nodes as PlannerFlowNode[]),
        edges: plan.edges as Edge<CableEdgeData>[],
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
        waterNodes: nodesWithUniqueDesignators(plan.waterNodes as PlannerFlowNode[]),
        waterEdges: plan.waterEdges as PlannerWaterEdge[],
        selectedNodes: [],
        selectedEdges: [],
        highlightedNodeId: null,
        highlightedEdgeId: null,
        firstTappedHandle: null,
        historyPast: [],
        historyFuture: [],
        canUndo: false,
        canRedo: false,
        autoStructurePending: false,
        templateStructurePending: false,
        autoWirePreview: null,
        lockedMutationErrors: [],
      };
    });
  },
  exitReadOnlyShare: () => {
    const current = get();
    if (!current.readOnlyShare) return;
    clearWaterWarningTimer();
    const backup = current.readOnlyShareBackup;
    // Während der Wiederherstellung bleibt Persistenz unterdrückt, damit das
    // Zurückschalten keinen überflüssigen Schreibvorgang auslöst.
    setReadOnlyPersistenceSuppressed(true);
    set((state) => ({
      readOnlyShare: false,
      readOnlySharePlan: null,
      readOnlyShareBackup: null,
      waterWarning: null,
      ...(backup
        ? {
            viewMode: backup.viewMode,
            season: backup.season,
            energyBalanceRegionId: backup.energyBalanceRegionId,
            energyBalanceMonth: backup.energyBalanceMonth,
            nodes: backup.nodes,
            edges: backup.edges,
            waterNodes: backup.waterNodes,
            waterEdges: backup.waterEdges,
            historyPast: backup.historyPast,
            historyFuture: backup.historyFuture,
            canUndo: backup.canUndo,
            canRedo: backup.canRedo,
            lockedMutationErrors: backup.lockedMutationErrors,
          }
        : { lockedMutationErrors: [] }),
      electricalRevision: state.electricalRevision + 1,
      contentRevision: (state.contentRevision ?? 0) + 1,
      selectedNodes: [],
      selectedEdges: [],
      highlightedNodeId: null,
      highlightedEdgeId: null,
      firstTappedHandle: null,
      autoStructurePending: false,
      templateStructurePending: false,
      autoWirePreview: null,
    }));
    setReadOnlyPersistenceSuppressed(false);
  },
  promoteReadOnlyShareToEditable: () => {
    const current = get();
    if (!current.readOnlyShare) return false;
    clearWaterWarningTimer();
    const backup = current.readOnlyShareBackup;
    const sharedPlan = current.readOnlySharePlan;
    setReadOnlyPersistenceSuppressed(false);
    set((state) => {
      const baseState: PlannerState = backup
        ? {
            ...state,
            viewMode: backup.viewMode,
            season: backup.season,
            energyBalanceRegionId: backup.energyBalanceRegionId,
            energyBalanceMonth: backup.energyBalanceMonth,
            nodes: backup.nodes,
            edges: backup.edges,
            waterNodes: backup.waterNodes,
            waterEdges: backup.waterEdges,
            historyPast: backup.historyPast,
            historyFuture: backup.historyFuture,
            canUndo: backup.canUndo,
            canRedo: backup.canRedo,
          }
        : state;
      const nextNodes = sharedPlan
        ? nodesWithUniqueDesignators(sharedPlan.nodes as PlannerFlowNode[])
        : state.nodes;
      const nextEdges = sharedPlan ? (sharedPlan.edges as Edge<CableEdgeData>[]) : state.edges;
      const nextWaterNodes = sharedPlan
        ? nodesWithUniqueDesignators(sharedPlan.waterNodes as PlannerFlowNode[])
        : state.waterNodes;
      const nextWaterEdges = sharedPlan ? (sharedPlan.waterEdges as PlannerWaterEdge[]) : state.waterEdges;

      return {
        ...withHistory(baseState, {
          nodes: nextNodes,
          edges: nextEdges,
          waterNodes: nextWaterNodes,
          waterEdges: nextWaterEdges,
          electricalRevision: state.electricalRevision + 1,
          contentRevision: (state.contentRevision ?? 0) + 1,
        }),
        readOnlyShare: false,
        readOnlySharePlan: null,
        readOnlyShareBackup: null,
        viewMode: sharedPlan ? sharedPlan.viewMode : state.viewMode,
        waterWarning: null,
        season: sharedPlan ? sharedPlan.season : state.season,
        energyBalanceRegionId: sharedPlan
          ? isSolarRegionId(sharedPlan.energyBalanceRegionId)
            ? sharedPlan.energyBalanceRegionId
            : DEFAULT_SOLAR_REGION_ID
          : state.energyBalanceRegionId,
        energyBalanceMonth: sharedPlan
          ? isSolarMonth(sharedPlan.energyBalanceMonth)
            ? sharedPlan.energyBalanceMonth
            : null
          : state.energyBalanceMonth,
        selectedNodes: [],
        selectedEdges: [],
        highlightedNodeId: null,
        highlightedEdgeId: null,
        firstTappedHandle: null,
        autoStructurePending: false,
        templateStructurePending: false,
        autoWirePreview: null,
        lockedMutationErrors: [],
      };
    });
    return true;
  },
});
