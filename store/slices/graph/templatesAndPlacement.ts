import type { Edge, Node } from '@xyflow/react';
import { nodesWithUniqueDesignators } from '../../../components/nodes/designatorModel';
import type { NodeDataPatch } from '../../../components/nodes/types';
import {
  clearStarterAutoLayoutAnchor,
  isStarterPlan,
  stampStarterAutoLayoutAnchor,
  TEMPLATES_DICT,
} from '../../../components/planner/templates';
import { collidingNodeIds, findNearestFreePosition } from '../../../components/planner/utils/collision';
import { getLayoutedElements } from '../../../components/planner/utils/layout';
import { performAutoWiring } from '../../../lib/autoWire';
import { normalizeCableEdgeType, type CableEdgeData } from '../../../lib/domain/cableEdgeData';
import { getPlacementDefaults } from '../../../lib/domain/componentDefaults';
import { busbarRoleOf } from '../../../lib/domain/connectionPolicy';
import { newEntityId } from '../../../lib/id';
import { sanitizeNodeDataBySchema } from '../../../lib/nodeSchema';
import { requestAutoFit } from '../../../lib/planner/viewportIntent';
import { selectPlannerCapabilities } from '../../plannerCapabilities';
import { withHistory } from '../graphInternals';
import type { GraphSlice } from '../graphSlice';
import type { PlannerSlice } from '../types';
import { clearWaterWarningTimer } from '../uiSlice';
import {
  isLayoutV2SeqCurrent,
  lockedEdgeMutations,
  lockedElectricalEdges,
  nextLayoutV2Seq,
  reportLockedMutation,
} from './shared';

export type TemplatesAndPlacementSlice = Pick<
  GraphSlice,
  'onLayout' | 'applyTemplate' | 'applyCustomPlan' | 'onDrop' | 'onCustomDrop' | 'addNode'
>;

/**
 * Entfernt die Auswahl-Marke nur bei Elementen, die tatsächlich markiert sind,
 * damit unveränderte Objekte und Listen ihre Identität behalten (wie `withSelection`).
 */
function withoutSelection<T extends { selected?: boolean }>(items: T[]): T[] {
  let changed = false;
  const next = items.map((item) => {
    if (!(item.selected ?? false)) return item;
    changed = true;
    return { ...item, selected: false };
  });
  return changed ? next : items;
}

/**
 * QA B-03: Ein Drop legt das Bauteil nicht blind auf andere Bauteile. Die
 * nächste freie Fläche in der aktiven Ansicht gewinnt (dieselbe Regel wie
 * der Klick-Pfad im Canvas).
 */
function freePositionFor(
  state: { viewMode: string; nodes: Node[]; waterNodes: Node[] },
  type: string,
  position: { x: number; y: number }
): { x: number; y: number } {
  const domainNodes = state.viewMode === 'water' ? state.waterNodes : state.nodes;
  const candidate = { id: 'new-component', type, data: {}, position };
  // Ein freier Drop bleibt, wo er fallen gelassen wurde; nur ein Treffer sucht neu.
  if (collidingNodeIds(candidate, domainNodes).length === 0) return position;
  return findNearestFreePosition(candidate, domainNodes);
}

export const createTemplatesAndPlacementSlice: PlannerSlice<TemplatesAndPlacementSlice> = (set, get) => ({
  onLayout: () => {
    if (get().readOnlyShare) return;
    // Synchroner Lauf: überholt einen offenen asynchronen Auftrag.
    const mySeq = nextLayoutV2Seq();
    const initialState = get();
    const wasUnmodifiedStarter =
      initialState.viewMode !== 'water' &&
      isStarterPlan(initialState.nodes, initialState.edges, {
        layoutPending: initialState.templateStructurePending,
      });
    // Wie bei onLayoutV2: Das Aufräumen erledigt die Auto-Wire-Struktur mit.
    if (initialState.autoStructurePending || initialState.templateStructurePending)
      set({ autoStructurePending: false, templateStructurePending: false });
    const { viewMode, nodes, edges, waterNodes, waterEdges } = get();
    if (viewMode !== 'water') {
      const locked = lockedElectricalEdges(edges);
      if (locked.length > 0) {
        for (const edge of locked) reportLockedMutation(get(), edge, 'layout');
        set({ isLayoutPending: false });
        return;
      }
    }
    if (viewMode === 'water') {
      const { nodes: layoutedNodes, edges: layoutedEdges } = getLayoutedElements(
        waterNodes,
        waterEdges,
        'LR'
      );
      set((state) =>
        withHistory(state, {
          waterNodes: [...layoutedNodes],
          waterEdges: [...layoutedEdges],
          contentRevision: (state.contentRevision ?? 0) + 1,
          isLayoutPending: true,
        })
      );
    } else {
      const { nodes: layoutedNodes, edges: layoutedEdges } = getLayoutedElements(nodes, edges, 'LR');
      const anchoredNodes = wasUnmodifiedStarter
        ? stampStarterAutoLayoutAnchor(layoutedNodes)
        : clearStarterAutoLayoutAnchor(layoutedNodes);
      set((state) =>
        withHistory(state, {
          nodes: [...anchoredNodes],
          edges: [...layoutedEdges],
          electricalRevision: state.electricalRevision + 1,
          contentRevision: (state.contentRevision ?? 0) + 1,
          isLayoutPending: true,
        })
      );
    }
    // Nur der eigene Lauf beendet das Pending-Flag. Ein inzwischen gestarteter
    // neuerer Auftrag behält es (AP-1: keine Pending-Flags eines neueren Laufs löschen).
    const clearOwnPending = (): void => {
      if (isLayoutV2SeqCurrent(mySeq)) set({ isLayoutPending: false });
    };
    requestAutoFit();
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        window.setTimeout(clearOwnPending, 300);
      });
    } else {
      clearOwnPending();
    }
  },
  /**
   * Lädt eine offizielle Vorlage — und zwar so, wie sie nach
   * „Automatisch verbinden“ aussieht.
   *
   * Warum der Umweg über AutoWire: Die Vorlagen in `components/planner/templates.ts`
   * beschreiben die logische Stückliste (Bauteile, Nutzerleitungen, feste
   * Startpositionen). „Automatisch verbinden“ ergänzt danach Bauteile (Smart
   * Shunt, fehlende Schienen, Rückleitungen), setzt Sicherungen/Querschnitte
   * nach dem bestehenden Modell und strukturiert den Plan per ELK neu. Genau
   * das erwartet der Nutzer von einer fertigen Vorlage — heute änderte sich die
   * Anordnung beim ersten Klick auf „Automatisch verbinden“ (Ist-Befund
   * 2026-11-10). Deshalb läuft dieselbe Funktion, kein zweiter Pfad, keine
   * zweiten Positionszahlen in `templates.ts`.
   *
   * Der Review-Dialog bleibt aus: Eine Vorlage ist das Produktversprechen
   * „fertig verkabelt“, sie fragt nicht nach ihren eigenen Ergänzungen. Die
   * ELK-Struktur wartet wie bei `autoWireSystem` auf gemessene Kartenmaße
   * (`templateStructurePending` → `structureAutoWiring` im Canvas).
   *
   * Rückgabe `false`, wenn die Vorlage unbekannt ist oder wegen fixierter
   * Leitungen nicht ersetzt werden durfte — der Aufrufer meldet das.
   */
  applyTemplate: (templateId: string, options): boolean => {
    if (get().readOnlyShare) return false;
    const template = TEMPLATES_DICT[templateId];
    if (!template) return false;
    const current = get();
    const templateNodes = nodesWithUniqueDesignators(template.nodes);
    const templateEdges = [...template.edges] as Edge<CableEdgeData>[];
    const lockedMutations = lockedEdgeMutations(current.nodes, current.edges, templateNodes, templateEdges);
    if (lockedMutations.length > 0) {
      for (const mutation of lockedMutations) {
        reportLockedMutation(current, mutation.edge, 'replace-plan', mutation.nodeId);
      }
      return false;
    }

    const nextVehicleTemplateId =
      options && 'vehicleTemplateId' in options
        ? (options.vehicleTemplateId ?? null)
        : current.vehicleTemplateId;

    // Derselbe Pfad wie „Automatisch verbinden“: `performAutoWiring` prüft
    // den Graphen und ergänzt ihn; danach gilt der Vorschlag als übernommen
    // (hier ohne Dialog, weil es eine offizielle Vorlage ist).
    const wired = performAutoWiring(templateNodes, templateEdges, {
      vehicleTemplateId: nextVehicleTemplateId,
    });

    // Eine neue Vorlage überholt einen laufenden Strukturierungs-/Layout-Auftrag:
    // dessen Ergebnis gehört zum ersetzten Plan (AP-1). Der Canvas startet den
    // neuen Lauf, sobald `isLayoutPending` zurückfällt (siehe FlowCanvas).
    nextLayoutV2Seq();
    clearWaterWarningTimer();
    set((state) =>
      withHistory(state, {
        isLayoutPending: false,
        viewMode: 'electric',
        waterWarning: null,
        planView: state.planView === 'circuits' ? 'detail' : state.planView,
        nodes: wired ? wired.nodes : templateNodes,
        edges: wired ? wired.edges : templateEdges,
        vehicleTemplateId: nextVehicleTemplateId,
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
        ...(wired ? { autoWireReport: wired.report } : {}),
        // Wasserbewusst NICHT zurücksetzen: die Templates beschreiben nur
        // den Elektrikplan. Ein stiller Kollateralschaden auf waterNodes/
        // waterEdges war Datenverlust (nur über Undo erkennbar zurückholbar).
        selectedNodes: [],
        selectedEdges: [],
        // Eine offene (alte) Automatik-Anforderung gehört zum ersetzten Plan;
        // die neue ELK-Struktur der Vorlage wird hier angefordert.
        autoStructurePending: false,
        templateStructurePending: wired !== null,
        activeTemplateId: templateId,
      })
    );

    // „Fertig verkabelt“ ist erst wahr, wenn ELK mit gemessenen Karten gelaufen
    // ist. Der Canvas startet den Lauf; ohne ihn bleibt die Rohposition aus
    // `templates.ts` stehen und der nächste Klick auf „Automatisch verbinden“
    // würde den Plan trotzdem verschieben.
    return true;
  },
  applyCustomPlan: (nodes, options): boolean => {
    if (get().readOnlyShare) return false;
    if (nodes.length === 0) return false;
    const current = get();
    const planNodes = nodesWithUniqueDesignators(nodes);
    const lockedMutations = lockedEdgeMutations(current.nodes, current.edges, planNodes, []);
    if (lockedMutations.length > 0) {
      for (const mutation of lockedMutations) {
        reportLockedMutation(current, mutation.edge, 'replace-plan', mutation.nodeId);
      }
      return false;
    }

    const nextVehicleTemplateId =
      options && 'vehicleTemplateId' in options
        ? (options.vehicleTemplateId ?? null)
        : current.vehicleTemplateId;

    if (options?.edges) {
      const prebuiltEdges = options.edges.map((edge) => {
        const normalizedType = normalizeCableEdgeType(edge.type);
        return normalizedType === edge.type ? edge : { ...edge, type: normalizedType };
      });
      nextLayoutV2Seq();
      clearWaterWarningTimer();
      set((state) =>
        withHistory(state, {
          isLayoutPending: false,
          viewMode: 'electric',
          waterWarning: null,
          planView: state.planView === 'circuits' ? 'detail' : state.planView,
          nodes: planNodes,
          edges: prebuiltEdges,
          vehicleTemplateId: nextVehicleTemplateId,
          electricalRevision: state.electricalRevision + 1,
          contentRevision: (state.contentRevision ?? 0) + 1,
          selectedNodes: [],
          selectedEdges: [],
          autoStructurePending: false,
          templateStructurePending: prebuiltEdges.length > 0,
          activeTemplateId: null,
        })
      );
      return true;
    }

    const wired = performAutoWiring(planNodes, [], { vehicleTemplateId: nextVehicleTemplateId });
    nextLayoutV2Seq();
    clearWaterWarningTimer();
    set((state) =>
      withHistory(state, {
        isLayoutPending: false,
        viewMode: 'electric',
        waterWarning: null,
        planView: state.planView === 'circuits' ? 'detail' : state.planView,
        nodes: wired ? wired.nodes : planNodes,
        edges: wired ? wired.edges : [],
        vehicleTemplateId: nextVehicleTemplateId,
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
        ...(wired ? { autoWireReport: wired.report } : {}),
        selectedNodes: [],
        selectedEdges: [],
        autoStructurePending: false,
        templateStructurePending: wired !== null,
        activeTemplateId: null,
      })
    );
    return true;
  },
  onDrop: (event, screenToFlowPosition) => {
    event.preventDefault();
    if (!selectPlannerCapabilities(get()).canUseComponentPalette) return;

    const type = event.dataTransfer.getData('application/reactflow');
    const label = event.dataTransfer.getData('application/reactflow-label');
    const wattsStr = event.dataTransfer.getData('application/reactflow-watts');
    const dataStr = event.dataTransfer.getData('application/reactflow-data');

    if (typeof type === 'undefined' || !type) {
      return;
    }

    let parsedData: NodeDataPatch | undefined;
    if (dataStr) {
      try {
        const raw: unknown = JSON.parse(dataStr);
        if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
          parsedData = raw as NodeDataPatch;
        }
      } catch {
        // Ignoriere ungültiges JSON aus externem Drag-Transfer.
      }
    }

    const position = screenToFlowPosition({
      x: event.clientX,
      y: event.clientY,
    });

    const watts = wattsStr ? Number(wattsStr) : undefined;
    const freePos = freePositionFor(get(), type, position);
    if (parsedData) {
      get().addNode(type, label, freePos, watts, parsedData);
    } else {
      get().addNode(type, label, freePos, watts);
    }
  },
  onCustomDrop: (event, screenToFlowPosition) => {
    if (!selectPlannerCapabilities(get()).canUseComponentPalette) return;
    // AUDIT T1: `event as CustomEvent` ist `CustomEvent<any>` — damit liefen
    // Typ, Label und Watts ungeprüft als `any` in `addNode`. Das Event kommt
    // von einer DOM-Grenze (components/sidebar/drag.ts dispatcht es), also
    // wird die Detail-Form hier geprüft statt vorausgesetzt. Ein Drop ohne
    // verwertbaren Typ legt keinen Knoten an (wie `onDrop` oben).
    const detail = (event as CustomEvent<unknown>).detail as
      | {
          clientX?: unknown;
          clientY?: unknown;
          type?: unknown;
          label?: unknown;
          watts?: unknown;
          data?: unknown;
        }
      | undefined;
    const clientX = Number(detail?.clientX);
    const clientY = Number(detail?.clientY);
    const type = typeof detail?.type === 'string' ? detail.type : '';
    if (type === '' || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
    const label = typeof detail?.label === 'string' && detail.label !== '' ? detail.label : type;
    const watts =
      typeof detail?.watts === 'number' && Number.isFinite(detail.watts) ? detail.watts : undefined;
    const initialData =
      typeof detail?.data === 'object' && detail.data !== null && !Array.isArray(detail.data)
        ? (detail.data as NodeDataPatch)
        : undefined;

    const position = screenToFlowPosition({
      x: clientX,
      y: clientY,
    });

    const freePos = freePositionFor(get(), type, position);
    if (initialData) {
      get().addNode(type, label, freePos, watts, initialData);
    } else {
      get().addNode(type, label, freePos, watts);
    }
  },
  addNode: (
    type,
    label,
    position,
    watts?: number,
    initialData?: NodeDataPatch,
    options?: { select?: boolean }
  ) => {
    if (!selectPlannerCapabilities(get()).canUseComponentPalette) return;
    // Nachtest 2026-10-16: „Überlappung neuer Teile“ — der freie Drop legte
    // das Bauteil exakt auf ein vorhandenes; nur der Tipp-Zusatz über die
    // Canvas-Mitte wich Kollisionen aus. Jetzt gilt dieselbe Regel für
    // jeden Zugang (Drop, Tipp, Tastatur): freie Stelle bleibt, Treffer
    // sucht die nächste freie Rasterposition.
    const shouldSelect = options?.select ?? true;
    const domainNodes = get().viewMode === 'water' ? get().waterNodes : get().nodes;
    const candidate = { id: 'new-component', type, data: {}, position } as Node;
    const freePosition =
      collidingNodeIds(candidate, domainNodes as Node[]).length === 0
        ? position
        : findNearestFreePosition(candidate, domainNodes as Node[]);

    const sanitizedInitial = initialData
      ? sanitizeNodeDataBySchema(type, initialData as Record<string, unknown>).data
      : undefined;

    const newNode: Node = {
      id: `${type}-${newEntityId()}`,
      type,
      position: freePosition,
      ...(shouldSelect ? { selected: true } : {}),
      data: {
        ...sanitizedInitial,
        label,
        ...(watts !== undefined ? { watts } : {}),
      },
    };

    const resolvedWatts =
      watts ?? (typeof sanitizedInitial?.watts === 'number' ? sanitizedInitial.watts : undefined);
    const hasPresetId =
      typeof sanitizedInitial?.presetId === 'string' && sanitizedInitial.presetId.trim() !== '';
    const defaults = getPlacementDefaults(type, sanitizedInitial, resolvedWatts);
    if (defaults) {
      if (type === 'busbar' && !hasPresetId) {
        const inferredRole = busbarRoleOf({ ...newNode.data, label });
        newNode.data = {
          ...defaults,
          ...(inferredRole !== 'unknown' ? { role: inferredRole } : {}),
          ...newNode.data,
        };
      } else {
        newNode.data = { ...defaults, ...newNode.data };
      }
    }

    const { viewMode } = get();
    if (viewMode === 'water') {
      set((state) => {
        if (!shouldSelect) {
          return withHistory(state, {
            waterNodes: nodesWithUniqueDesignators(state.waterNodes.concat(newNode)),
            contentRevision: (state.contentRevision ?? 0) + 1,
          });
        }
        const waterNodes = nodesWithUniqueDesignators(withoutSelection(state.waterNodes).concat(newNode));
        const waterEdges = withoutSelection(state.waterEdges);
        const addedNode = waterNodes[waterNodes.length - 1] ?? newNode;
        return withHistory(state, {
          waterNodes,
          waterEdges,
          contentRevision: (state.contentRevision ?? 0) + 1,
          selectedNodes: [addedNode],
          selectedEdges: state.selectedEdges.length === 0 ? state.selectedEdges : [],
        });
      });
    } else {
      set((state) => {
        if (!shouldSelect) {
          const nodes = nodesWithUniqueDesignators(state.nodes.concat(newNode));
          return withHistory(state, {
            nodes,
            electricalRevision: state.electricalRevision + 1,
            contentRevision: (state.contentRevision ?? 0) + 1,
          });
        }
        const nodes = nodesWithUniqueDesignators(withoutSelection(state.nodes).concat(newNode));
        const edges = withoutSelection(state.edges);
        const addedNode = nodes[nodes.length - 1] ?? newNode;
        return withHistory(state, {
          nodes,
          edges,
          electricalRevision: state.electricalRevision + 1,
          contentRevision: (state.contentRevision ?? 0) + 1,
          selectedNodes: [addedNode],
          selectedEdges: state.selectedEdges.length === 0 ? state.selectedEdges : [],
        });
      });
    }
  },
});
