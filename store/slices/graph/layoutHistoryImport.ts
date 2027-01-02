import { nodesWithUniqueDesignators } from '../../../components/nodes/designatorModel';
import {
  clearStarterAutoLayoutAnchor,
  isStarterPlan,
  stampStarterAutoLayoutAnchor,
} from '../../../components/planner/templates';
import { relevantCumulativeDrop } from '../../../lib/autoWire';
import { volts } from '../../../lib/units';
import { pruneConduitNodes } from '../../../lib/conduitAssignments';
import { applyAdvancedLayout } from '../../../lib/planner/routingV2Adapter'; // ELK/Dagre-Layout
import { currentUserViewportGeneration, requestAutoFit } from '../../../lib/planner/viewportIntent';
import { DEFAULT_SOLAR_REGION_ID, isSolarMonth, isSolarRegionId } from '../../../lib/solarIrradiance';
import { getSystemVoltage } from '../../../lib/vde-standards';
import {
  captureLayoutBaseline,
  getNodeMap,
  graphSnapshot,
  HISTORY_LIMIT,
  isLayoutBaselineCurrent,
  pathDropCache,
  plannerGraphSignature,
  resetHistoryCoalescing,
  withHistory,
} from '../graphInternals';
import type { GraphSlice } from '../graphSlice';
import { normalizeLegacyChargerEdges } from '../persistence';
import type { LayoutV2Outcome, PlannerSlice } from '../types';
import { clearWaterWarningTimer } from '../uiSlice';
import {
  carryCurrentSelection,
  isLayoutV2SeqCurrent,
  lockedEdgeMutations,
  lockedElectricalEdges,
  nextLayoutV2Seq,
  reportLockedMutation,
} from './shared';

export type LayoutHistoryImportSlice = Pick<
  GraphSlice,
  'onLayoutV2' | 'undo' | 'redo' | 'clearPlan' | 'importProject' | 'calculatePathVoltageDrop'
>;

export const createLayoutHistoryImportSlice: PlannerSlice<LayoutHistoryImportSlice> = (set, get) => ({
  // ELK-Layout (Knotenpositionen, ADR 0018). Die Kabelgeometrie entsteht
  // danach reaktiv im globalen Routing-Pass (`CableRouteSync`), sobald sich
  // die Layout-Signatur ändert — hier wird bewusst nicht mehr geroutet.
  // ELK-`routes`/`junctions` werden nicht konsumiert (ADR 0014: die
  // Geometrie gehört exklusiv dem A*-Pass).
  onLayoutV2: async (): Promise<LayoutV2Outcome> => {
    if (get().readOnlyShare) return { applied: false, reason: 'read-only' };
    // Letzte Anfrage gewinnt: Jeder Aufruf überholt einen laufenden Auftrag.
    const mySeq = nextLayoutV2Seq();
    // Nutzer-Generation beim Start (AP-2): ein Zoom während des Layouts gewinnt.
    const layoutSince = currentUserViewportGeneration();
    const initialState = get();
    const wasUnmodifiedStarter =
      initialState.viewMode !== 'water' &&
      isStarterPlan(initialState.nodes, initialState.edges, {
        layoutPending: initialState.templateStructurePending,
      });
    // Ein manuelles Layout erledigt die Struktur-Anforderung aus dem
    // Auto-Wire oder aus der Vorlagenladung mit: sonst liefe kurz danach ein
    // zweiter ELK-Pass über den bereits geordneten Plan.
    if (initialState.autoStructurePending || initialState.templateStructurePending)
      set({ autoStructurePending: false, templateStructurePending: false });
    const { viewMode, nodes, edges, waterNodes, waterEdges } = get();
    const sourceNodes = viewMode === 'water' ? waterNodes : nodes;
    const sourceEdges = viewMode === 'water' ? waterEdges : edges;
    if (sourceNodes.length === 0) {
      set({ isLayoutPending: false });
      return { applied: false, reason: 'empty' };
    }
    if (viewMode !== 'water') {
      const locked = lockedElectricalEdges(edges);
      if (locked.length > 0) {
        for (const edge of locked) reportLockedMutation(get(), edge, 'layout');
        set({ isLayoutPending: false });
        return { applied: false, reason: 'locked-edge' };
      }
    }

    // Ausgangszustand der betroffenen Domäne (Elektrik oder Wasser) festhalten.
    const baseline = captureLayoutBaseline(sourceNodes, sourceEdges);
    set({ isLayoutPending: true });
    let result: Awaited<ReturnType<typeof applyAdvancedLayout>>;
    try {
      result = await applyAdvancedLayout(sourceNodes, sourceEdges, 'LR');
    } catch {
      // ELK wirft kontrolliert (Timeout → Adapter fängt über den
      // Dagre-Fallback); landet doch etwas hier, sind beide Engines
      // gescheitert — das ist in der UI eine echte Fehlermeldung wert.
      if (isLayoutV2SeqCurrent(mySeq)) {
        set({ isLayoutPending: false });
        return { applied: false, reason: 'error' };
      }
      return { applied: false, reason: 'stale' };
    }

    if (!isLayoutV2SeqCurrent(mySeq)) {
      // Veraltetes Ergebnis (letzte Anfrage gewinnt): nicht schreiben,
      // Pending löscht der jüngere Lauf.
      return { applied: false, reason: 'stale' };
    }

    const latest = get();
    const latestSourceNodes = viewMode === 'water' ? latest.waterNodes : latest.nodes;
    const latestSourceEdges = viewMode === 'water' ? latest.waterEdges : latest.edges;
    if (!isLayoutBaselineCurrent(baseline, latestSourceNodes, latestSourceEdges)) {
      // Der Plan hat sich seit dem Start verändert (AP-1): Ergebnis verwerfen.
      // Kein Undo-Schritt, keine Überschreibung, und „Erfolg“ wird nicht gemeldet.
      set({ isLayoutPending: false });
      return { applied: false, reason: 'stale' };
    }

    const stillUnmodifiedStarter =
      wasUnmodifiedStarter &&
      latest.viewMode !== 'water' &&
      isStarterPlan(latest.nodes, latest.edges, { layoutPending: true });

    set((state) =>
      withHistory(
        state,
        viewMode === 'water'
          ? {
              waterNodes: carryCurrentSelection([...result.nodes], latest.waterNodes),
              waterEdges: carryCurrentSelection([...result.edges], latest.waterEdges),
              contentRevision: (state.contentRevision ?? 0) + 1,
              isLayoutPending: false,
            }
          : {
              nodes: carryCurrentSelection(
                stillUnmodifiedStarter
                  ? stampStarterAutoLayoutAnchor(result.nodes)
                  : clearStarterAutoLayoutAnchor(result.nodes),
                latest.nodes
              ),
              edges: carryCurrentSelection([...result.edges], latest.edges),
              electricalRevision: state.electricalRevision + 1,
              contentRevision: (state.contentRevision ?? 0) + 1,
              isLayoutPending: false,
            }
      )
    );
    // Genau EIN automatischer Einpass für dieses Layout (AP-2).
    requestAutoFit({ since: layoutSince });
    return { applied: true, engine: result.engine };
  },
  undo: () => {
    if (get().readOnlyShare) return;
    resetHistoryCoalescing();
    const current = get();
    const previous = current.historyPast[current.historyPast.length - 1];
    if (!previous) return;
    const mutations = lockedEdgeMutations(current.nodes, current.edges, previous.nodes, previous.edges, true);
    if (mutations.length > 0) {
      for (const mutation of mutations) {
        reportLockedMutation(current, mutation.edge, mutation.action, mutation.nodeId);
      }
      return;
    }
    set((state) => {
      const nextPast = state.historyPast.slice(0, -1);
      const nextFuture = [graphSnapshot(state), ...state.historyFuture].slice(0, HISTORY_LIMIT);
      return {
        ...previous,
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
        saveRevision: (state.saveRevision ?? 0) + 1,
        selectedNodes: [],
        selectedEdges: [],
        firstTappedHandle: null,
        historyPast: nextPast,
        historyFuture: nextFuture,
        canUndo: nextPast.length > 0,
        canRedo: true,
        // Ein Schritt zurück nimmt eine offene Struktur-Anforderung mit —
        // sonst ordnete ELK einen Plan, den es so nicht mehr gibt.
        autoStructurePending: false,
        templateStructurePending: false,
      };
    });
  },
  redo: () => {
    if (get().readOnlyShare) return;
    resetHistoryCoalescing();
    const current = get();
    const next = current.historyFuture[0];
    if (!next) return;
    const mutations = lockedEdgeMutations(current.nodes, current.edges, next.nodes, next.edges, true);
    if (mutations.length > 0) {
      for (const mutation of mutations) {
        reportLockedMutation(current, mutation.edge, mutation.action, mutation.nodeId);
      }
      return;
    }
    set((state) => {
      const nextPast = [...state.historyPast, graphSnapshot(state)].slice(-HISTORY_LIMIT);
      const nextFuture = state.historyFuture.slice(1);
      return {
        ...next,
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
        saveRevision: (state.saveRevision ?? 0) + 1,
        selectedNodes: [],
        selectedEdges: [],
        firstTappedHandle: null,
        historyPast: nextPast,
        historyFuture: nextFuture,
        canUndo: true,
        canRedo: nextFuture.length > 0,
        autoStructurePending: false,
        templateStructurePending: false,
      };
    });
  },
  clearPlan: () => {
    const current = get();
    if (current.readOnlyShare) return;
    const locked = lockedElectricalEdges(current.edges);
    if (locked.length > 0) {
      for (const edge of locked) reportLockedMutation(current, edge, 'replace-plan');
      return;
    }
    clearWaterWarningTimer();
    set((state) =>
      withHistory(state, {
        nodes: [],
        edges: [],
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
        waterNodes: [],
        waterEdges: [],
        waterWarning: null,
        selectedNodes: [],
        selectedEdges: [],
        firstTappedHandle: null,
        vehicleTemplateId: null,
        // Eine offene ELK-Strukturierung gehört zum gelöschten Plan.
        autoStructurePending: false,
        templateStructurePending: false,
        activeTemplateId: null,
      })
    );
  },
  importProject: (plan) => {
    const current = get();
    if (current.readOnlyShare) return false;
    const locked = lockedElectricalEdges(current.edges);
    if (locked.length > 0) {
      for (const edge of locked) reportLockedMutation(current, edge, 'replace-plan');
      return false;
    }
    clearWaterWarningTimer();
    set((state) => {
      const normalizedEdges = normalizeLegacyChargerEdges(plan.nodes, plan.edges);
      const normalizedNodes = pruneConduitNodes(nodesWithUniqueDesignators(plan.nodes), normalizedEdges);
      return withHistory(state, {
        nodes: normalizedNodes,
        edges: normalizedEdges,
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
        waterNodes: nodesWithUniqueDesignators(plan.waterNodes),
        waterEdges: plan.waterEdges,
        waterWarning: null,
        selectedNodes: [],
        selectedEdges: [],
        firstTappedHandle: null,
        // Eine offene ELK-Strukturierung gehört zum ersetzten Plan.
        autoStructurePending: false,
        templateStructurePending: false,
        activeTemplateId: null,
      });
    });
    // Jahreszeit, Solar-Szenario und Ansichtsmodus gehören zur Projektdatei, aber nicht zur
    // Graph-Historie: Sie werden nach dem undo-fähigen Graph-Austausch gesetzt.
    set({
      season: plan.season,
      viewMode: plan.viewMode,
      energyBalanceRegionId: isSolarRegionId(plan.energyBalanceRegionId)
        ? plan.energyBalanceRegionId
        : DEFAULT_SOLAR_REGION_ID,
      energyBalanceMonth: isSolarMonth(plan.energyBalanceMonth) ? plan.energyBalanceMonth : null,
    });
    return true;
  },
  calculatePathVoltageDrop: (targetNodeId, customNodes, customEdges, domain = 'DC_12V') => {
    const edges = customEdges || get().edges;
    const nodes = customNodes || get().nodes;
    const signature = plannerGraphSignature(nodes, edges);

    let entry = pathDropCache.get(edges);
    if (!entry || entry.signature !== signature) {
      entry = { signature, nodes, map: new Map() };
      pathDropCache.set(edges, entry);
    }
    const cacheKey = `${domain}:${targetNodeId}`;
    const cached = entry.map.get(cacheKey);
    if (cached !== undefined) return cached;

    // Identische Logik wie die Auto-Wire-Dimensionierung (cumulativeDropAt):
    // Versorgungspfad (Batterie/Landstrom) bevorzugt, sonst bester Ladezweig.
    const sysVoltage = domain === 'AC_230V' ? volts(230) : getSystemVoltage(nodes);
    const nodesMap = getNodeMap(nodes, []);
    const value = relevantCumulativeDrop(targetNodeId, nodesMap, edges, nodes, sysVoltage, domain);
    entry.map.set(cacheKey, value);
    return value;
  },
});
