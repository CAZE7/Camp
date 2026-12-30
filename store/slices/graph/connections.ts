import { addEdge } from '@xyflow/react';
import type { Edge } from '@xyflow/react';
import { evaluateConnection as evaluateConnectionRule } from '../../../lib/connectionRules'; // ARCH-002
import { CABLE_EDGE_TYPE, type CableEdgeData } from '../../../lib/domain/cableEdgeData';
import { getEdgeDomain } from '../../../lib/electrical';
import { isRouteLocked } from '../../../lib/electricalGraph/intent';
import { newEntityId } from '../../../lib/id';
import { getDerivedSystemState, withHistory, withHistoryIfChanged } from '../graphInternals';
import type { GraphSlice } from '../graphSlice';
import type { PlannerSlice } from '../types';
import { isElectricSingleLineView, withElectricalRevisionIfChanged } from './shared';

export type ConnectionsSlice = Pick<
  GraphSlice,
  'evaluateConnection' | 'isValidConnection' | 'onConnect' | 'reconnectEdge'
>;

export const createConnectionsSlice: PlannerSlice<ConnectionsSlice> = (set, get) => ({
  evaluateConnection: (connection, options) => {
    // AUDIT ARCH-002: Fachregeln (Domänen-Trennung, Polarität, Serien-,
    // Duplikat-Prüfung) sind als reine Funktion in lib/connectionRules.ts
    // ausgelagert und dort direkt testbar — der Store delegiert nur.
    const { nodes, waterNodes, viewMode, edges, waterEdges } = get();
    const allNodes = [...nodes, ...waterNodes];
    const { nodesMap } = getDerivedSystemState(allNodes, []);
    const activeEdges = viewMode === 'water' ? waterEdges : edges;

    return evaluateConnectionRule({
      connection,
      getNode: (id) => nodesMap.get(id),
      viewMode,
      activeEdges,
      ignoreEdgeId: options?.ignoreEdgeId,
    });
  },
  isValidConnection: (connection) => {
    const current = get();
    if (current.readOnlyShare || isElectricSingleLineView(current)) return false;
    const ignoreEdgeId = 'id' in connection && typeof connection.id === 'string' ? connection.id : undefined;
    return current.evaluateConnection(connection, ignoreEdgeId ? { ignoreEdgeId } : undefined).allowed;
  },
  onConnect: (connection) => {
    const current = get();
    if (current.readOnlyShare || isElectricSingleLineView(current)) return;
    if (!connection.source || !connection.target) return;
    // Selbstschleifen (Quelle = Ziel) lehnen auch React Flows addEdge und
    // die Heilung nicht generell ab — sie wären aber topologisch sinnlos
    // und ließen Spannungsfall-Rekursionen über eine Null-Länge-Kante
    // laufen. Hier schon abfangen, statt sie später „heilen" zu müssen.
    if (connection.source === connection.target) return;

    // AUDIT (Negativ-Test-Befund 2026-09-08): Der UI-Pfad prüft über React
    // Flows isValidConnection — onConnect selbst tat das bisher NICHT. Jeder
    // andere Aufrufer (Heilung, Programmcode, Tests) konnte die fachlichen
    // Negativregeln (Grauwasser→Spüle, AC/DC-Mischung, Polarität) umgehen:
    // die Gegen-Wasserlinie wurde real angelegt. Beglaubigung gehört in den
    // Schreibpfad selbst (Defense in Depth); isConnectionAllowed ist rein.
    if (!get().isValidConnection(connection)) return;

    const { viewMode, waterNodes, nodes } = get();

    if (viewMode === 'water') {
      const { nodesMap, waterNodesMap } = getDerivedSystemState(nodes, waterNodes);
      const sourceNode = nodesMap.get(connection.source || '') || waterNodesMap.get(connection.source || '');
      const targetNode = nodesMap.get(connection.target || '') || waterNodesMap.get(connection.target || '');

      if (sourceNode?.type === 'pump' && targetNode?.type === 'sink') {
        get().setWaterWarning('Ein Accumulator schont die Pumpe und verhindert stotternden Wasserfluss.');
        setTimeout(() => get().setWaterWarning(null), 5000);
      }

      const newEdge: Edge = {
        source: connection.source,
        target: connection.target,
        sourceHandle: connection.sourceHandle,
        targetHandle: connection.targetHandle,
        id: newEntityId(),
        type: 'waterPipe',
        data: {},
      };
      set((state) =>
        withHistory(state, {
          waterEdges: addEdge(newEdge, state.waterEdges),
          contentRevision: (state.contentRevision ?? 0) + 1,
        })
      );

      return;
    }

    const { nodesMap } = getDerivedSystemState(nodes, []);
    const sourceNode = nodesMap.get(connection.source || '');
    const targetNode = nodesMap.get(connection.target || '');
    const edgeDomain = getEdgeDomain(sourceNode?.type, targetNode?.type, connection.sourceHandle);

    const newEdge: Edge<CableEdgeData> = {
      source: connection.source,
      target: connection.target,
      sourceHandle: connection.sourceHandle,
      targetHandle: connection.targetHandle,
      id: newEntityId(),
      type: CABLE_EDGE_TYPE,
      data: {
        // A2: Keine pauschalen 3 m mehr — ohne eingetragene Länge gilt die
        // geroutete Verlegelänge (CableEdge, Bauteil-I/M-Lesungen und BOM
        // schätzen live aus der Route), die ehrlicher ist als eine fiktive
        // Konstante. Der Nutzer kann sie im Inspector überschreiben;
        // selectAutoWiring heilt Nutzer-Kanten später mit einer
        // Geometrie-Schätzung nach.
        // (Früher: `length: 3` — wirkte selbst bei 30-cm- und 8-m-Strecken
        // „eingetragen“.)
        crossSection: edgeDomain === 'AC_230V' ? 1.5 : 2.5,
        edgeDomain,
        // AUDIT D2: Jede im Schreibpfad erzeugte Kante trägt ihre Herkunft als
        // Datenfeld. AutoWire darf eine Nutzerkante nie wieder anhand ihrer ID
        // für eine eigene halten (und löschen) — auch dann nicht, wenn die ID
        // zufällig mit `e-auto-` beginnt.
        autoWired: false,
      },
    };
    set((state) =>
      withHistory(state, {
        edges: addEdge(newEdge, state.edges),
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
      })
    );
  },
  reconnectEdge: (edgeId, newConnection) => {
    const current = get();
    if (current.readOnlyShare) return { status: 'blocked', reason: 'read-only' };
    if (isElectricSingleLineView(current)) return { status: 'blocked', reason: 'single-line' };

    const { viewMode, nodes, edges, waterNodes, waterEdges } = current;
    const nextSourceHandle = newConnection.sourceHandle ?? null;
    const nextTargetHandle = newConnection.targetHandle ?? null;

    if (viewMode === 'water') {
      const existingEdge = waterEdges.find((edge) => edge.id === edgeId);
      if (!existingEdge) return { status: 'blocked', reason: 'not-found' };

      if (
        existingEdge.source === newConnection.source &&
        existingEdge.target === newConnection.target &&
        (existingEdge.sourceHandle ?? null) === nextSourceHandle &&
        (existingEdge.targetHandle ?? null) === nextTargetHandle
      ) {
        return { status: 'unchanged' };
      }

      const evaluation = current.evaluateConnection(newConnection, { ignoreEdgeId: edgeId });
      if (!evaluation.allowed) {
        return { status: 'rejected', reason: evaluation.reason };
      }

      const { nodesMap, waterNodesMap } = getDerivedSystemState(nodes, waterNodes);
      const sourceNode = nodesMap.get(newConnection.source) || waterNodesMap.get(newConnection.source);
      const targetNode = nodesMap.get(newConnection.target) || waterNodesMap.get(newConnection.target);
      if (sourceNode?.type === 'pump' && targetNode?.type === 'sink') {
        current.setWaterWarning('Ein Accumulator schont die Pumpe und verhindert stotternden Wasserfluss.');
        setTimeout(() => get().setWaterWarning(null), 5000);
      }

      set((state) =>
        withHistoryIfChanged(
          state,
          withElectricalRevisionIfChanged(state, {
            waterEdges: state.waterEdges.map((edge) =>
              edge.id === edgeId
                ? {
                    ...edge,
                    source: newConnection.source,
                    target: newConnection.target,
                    sourceHandle: nextSourceHandle,
                    targetHandle: nextTargetHandle,
                  }
                : edge
            ),
          })
        )
      );
      return { status: 'reconnected', unlockedRoute: false };
    }

    const existingEdge = edges.find((edge) => edge.id === edgeId);
    if (!existingEdge) return { status: 'blocked', reason: 'not-found' };

    if (
      existingEdge.source === newConnection.source &&
      existingEdge.target === newConnection.target &&
      (existingEdge.sourceHandle ?? null) === nextSourceHandle &&
      (existingEdge.targetHandle ?? null) === nextTargetHandle
    ) {
      return { status: 'unchanged' };
    }

    const evaluation = current.evaluateConnection(newConnection, { ignoreEdgeId: edgeId });
    if (!evaluation.allowed) {
      return { status: 'rejected', reason: evaluation.reason };
    }

    const { nodesMap } = getDerivedSystemState(nodes, []);
    const sourceNode = nodesMap.get(newConnection.source);
    const targetNode = nodesMap.get(newConnection.target);
    const edgeDomain = getEdgeDomain(sourceNode?.type, targetNode?.type, nextSourceHandle, nextTargetHandle);
    const wasLocked = isRouteLocked(existingEdge);

    if (wasLocked) {
      current.clearLockedMutationErrors(edgeId);
      current.setPlannerErrors(
        current.plannerErrors.filter(
          (error) =>
            !(
              error.edgeIds.includes(edgeId) &&
              (error.code === 'ROUTING_LOCKED_MUTATION' || error.code === 'ROUTING_LOCKED_MISSING_PATH')
            )
        )
      );
    }

    set((state) =>
      withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((edge) => {
            if (edge.id !== edgeId) return edge;
            const previousData = edge.data ?? {};
            const { lockedWaypoints: _staleWaypoints, ...dataWithoutWaypoints } = previousData;
            const prevIntent = previousData.intent;
            const nextIntent =
              wasLocked || !prevIntent || prevIntent === 'auto' || prevIntent === 'suggested'
                ? 'user'
                : prevIntent;
            const nextData: CableEdgeData = {
              ...(wasLocked ? dataWithoutWaypoints : previousData),
              edgeDomain,
              autoWired: false,
              intent: nextIntent,
              ...(wasLocked ? { locked: false } : {}),
            };
            return {
              ...edge,
              source: newConnection.source,
              target: newConnection.target,
              sourceHandle: nextSourceHandle,
              targetHandle: nextTargetHandle,
              data: nextData,
            };
          }),
        })
      )
    );
    return { status: 'reconnected', unlockedRoute: wasLocked };
  },
});
