import type { Edge } from '@xyflow/react';
import { normalizeLockedWaypoints } from '../../../components/edges/utils/segmentDrag';
import { clearDatasheetOnCrossSectionChange } from '../../../lib/cableConditions';
import { pruneConduitNodes } from '../../../lib/conduitAssignments';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import {
  allowedPoleForNode,
  busbarFuseKeysToClear,
  handlePolarity,
} from '../../../lib/domain/connectionPolicy';
import { isEdgeDataFieldValid } from '../../../lib/edgeSchema';
import { isRouteLocked } from '../../../lib/electricalGraph/intent';
import { isNodeDataFieldValid } from '../../../lib/nodeSchema';
import { createPlannerError } from '../../../lib/planner/plannerError';
import { isFuseType } from '../../../lib/shortCircuit';
import type { AutoFixEdgePatch } from '../../../lib/verify/autoFixPlan';
import { selectPlannerCapabilities } from '../../plannerCapabilities';
import { withHistoryIfChanged } from '../graphInternals';
import type { GraphSlice } from '../graphSlice';
import type { PlannerSlice } from '../types';
import {
  expandSingleLineEdgeIds,
  reportLockedMutation,
  validLockedWaypoints,
  withElectricalRevisionIfChanged,
} from './shared';

export type MutationsAutoFixSlice = Pick<
  GraphSlice,
  | 'updateNodeData'
  | 'handleChangeLength'
  | 'handleChangeCrossSection'
  | 'handleChangeFuseSize'
  | 'handleChangeFuseOffset'
  | 'applyAutoFixPlan'
  | 'handleChangeFuseType'
  | 'handleChangeCableConditions'
  | 'handleChangeFuseI2'
  | 'setEdgeIntent'
  | 'captureLockedWaypoints'
  | 'setEdgeLockedWaypoints'
  | 'handleChangeAcProtection'
>;

export const createMutationsAutoFixSlice: PlannerSlice<MutationsAutoFixSlice> = (set, get) => ({
  updateNodeData: (id, data) => {
    const current = get();
    if (current.readOnlyShare) return;

    const filterValidPatch = (
      nodeType: string | null | undefined,
      patch: Record<string, unknown>
    ): Record<string, unknown> => {
      const valid: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(patch)) {
        if (isNodeDataFieldValid(nodeType, key, value)) {
          valid[key] = value;
        }
      }
      return valid;
    };

    const applyNodeDataPatch = (
      currentData: Record<string, unknown>,
      validPatch: Record<string, unknown>
    ): { nextData: Record<string, unknown>; changedKeys: string[] } => {
      const nextData: Record<string, unknown> = { ...currentData };
      const changedKeys: string[] = [];
      for (const [key, value] of Object.entries(validPatch)) {
        if (value === undefined) {
          if (Object.prototype.hasOwnProperty.call(nextData, key)) {
            delete nextData[key];
            changedKeys.push(key);
          }
        } else {
          nextData[key] = value;
          changedKeys.push(key);
        }
      }
      return { nextData, changedKeys };
    };

    const applyBusbarFuseInvariant = (
      currentData: Record<string, unknown>,
      nextData: Record<string, unknown>,
      changedKeys: string[]
    ): { nextData: Record<string, unknown>; changedKeys: string[] } => {
      const keysToClear = busbarFuseKeysToClear(nextData);
      if (keysToClear.length === 0) return { nextData, changedKeys };
      const normalizedData: Record<string, unknown> = { ...nextData };
      const changedSet = new Set(changedKeys);
      for (const key of keysToClear) {
        delete normalizedData[key];
        if (Object.prototype.hasOwnProperty.call(currentData, key)) {
          changedSet.add(key);
        } else {
          changedSet.delete(key);
        }
      }
      return { nextData: normalizedData, changedKeys: Array.from(changedSet) };
    };

    const isIncompatibleBusbarEdge = (
      edge: Edge<CableEdgeData>,
      busbarId: string,
      allowedPole: 'plus' | 'minus'
    ): boolean => {
      if (edge.source === busbarId) {
        const pole = handlePolarity(edge.sourceHandle);
        if (pole !== null && pole !== allowedPole) return true;
      }
      if (edge.target === busbarId) {
        const pole = handlePolarity(edge.targetHandle);
        if (pole !== null && pole !== allowedPole) return true;
      }
      return false;
    };

    let effectivePatch: Record<string, unknown> = data as Record<string, unknown>;
    const targetElectricNode = current.nodes.find((n) => n.id === id);
    if (targetElectricNode?.type === 'busbar') {
      const currentData = targetElectricNode.data as Record<string, unknown>;
      const validPatch = filterValidPatch(targetElectricNode.type, effectivePatch);
      const { nextData, changedKeys } = applyNodeDataPatch(currentData, validPatch);
      const prevAllowedPole = allowedPoleForNode(targetElectricNode.type, currentData);
      const nextAllowedPole = allowedPoleForNode(targetElectricNode.type, nextData);
      if (nextAllowedPole !== null && nextAllowedPole !== prevAllowedPole) {
        const conflictingLockedEdges = current.edges.filter(
          (edge) => isIncompatibleBusbarEdge(edge, id, nextAllowedPole) && isRouteLocked(edge)
        );
        if (conflictingLockedEdges.length > 0) {
          for (const edge of conflictingLockedEdges) {
            reportLockedMutation(current, edge, 'delete', id);
          }
          const restPatch: Record<string, unknown> = { ...effectivePatch };
          if (changedKeys.includes('role')) {
            delete restPatch.role;
          }
          const remainingValidPatch = filterValidPatch(targetElectricNode.type, restPatch);
          const { nextData: remainingData } = applyNodeDataPatch(currentData, remainingValidPatch);
          const remainingAllowedPole = allowedPoleForNode(targetElectricNode.type, remainingData);
          if (
            remainingAllowedPole !== null &&
            remainingAllowedPole !== prevAllowedPole &&
            current.edges.some(
              (edge) => isIncompatibleBusbarEdge(edge, id, remainingAllowedPole) && isRouteLocked(edge)
            )
          ) {
            delete restPatch.label;
          }
          if (Object.keys(restPatch).length === 0) return;
          effectivePatch = restPatch;
        }
      }
    }

    set((state) => {
      if (state.readOnlyShare) return state;

      let electricChanged = false;
      let appliedBusbarRole = false;
      const appliedKeys = new Set<string>();

      const nextNodes = state.nodes.map((n) => {
        if (n.id !== id) return n;
        const currentData = n.data as Record<string, unknown>;
        const validPatch = filterValidPatch(n.type, effectivePatch);
        const patched = applyNodeDataPatch(currentData, validPatch);
        const { nextData, changedKeys } =
          n.type === 'busbar'
            ? applyBusbarFuseInvariant(currentData, patched.nextData, patched.changedKeys)
            : patched;
        if (changedKeys.length === 0) return n;
        electricChanged = true;
        for (const key of changedKeys) appliedKeys.add(key);
        if (n.type === 'busbar') {
          const prevAllowedPole = allowedPoleForNode(n.type, currentData);
          const nextAllowedPole = allowedPoleForNode(n.type, nextData);
          if (nextAllowedPole !== null && nextAllowedPole !== prevAllowedPole) {
            appliedBusbarRole = true;
          }
        }
        return { ...n, data: nextData };
      });

      let waterChanged = false;
      const nextWaterNodes = state.waterNodes.map((n) => {
        if (n.id !== id) return n;
        const validPatch = filterValidPatch(n.type, effectivePatch);
        const { nextData, changedKeys } = applyNodeDataPatch(n.data as Record<string, unknown>, validPatch);
        if (changedKeys.length === 0) return n;
        waterChanged = true;
        for (const key of changedKeys) appliedKeys.add(key);
        return { ...n, data: nextData };
      });

      if (!electricChanged && !waterChanged) return state;

      // Beim Polaritätswechsel einer Sammelschiene werden nicht passende
      // angehängte Leitungen sauber getrennt, damit keine hängenden Alt-Handles
      // auf dem Canvas verbleiben.
      let nextEdges = state.edges;
      if (appliedBusbarRole) {
        const updatedNode = nextNodes.find((n) => n.id === id);
        const allowedPole = allowedPoleForNode(
          updatedNode?.type,
          updatedNode?.data as Record<string, unknown> | undefined
        );
        if (allowedPole !== null) {
          const filtered = state.edges.filter(
            (edge) => isRouteLocked(edge) || !isIncompatibleBusbarEdge(edge, id, allowedPole)
          );
          if (filtered.length !== state.edges.length) {
            nextEdges = filtered;
          }
        }
      }

      const prunedNodes = nextEdges !== state.edges ? pruneConduitNodes(nextNodes, nextEdges) : nextNodes;

      const coalesceKey = appliedKeys.has('presetId')
        ? undefined
        : `node-data:${id}:${Array.from(appliedKeys).sort().join('+')}`;

      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          nodes: electricChanged ? prunedNodes : state.nodes,
          waterNodes: waterChanged ? nextWaterNodes : state.waterNodes,
          ...(nextEdges !== state.edges ? { edges: nextEdges } : {}),
        }),
        // N4 (Nachtest): Tippen in einem Feld = EIN Verlaufsschritt,
        // nicht einer pro Tastendruck (Schlüssel: Bauteil + Feldmenge).
        // Modellwechsel (`presetId`) werden nie zusammengefasst, damit jeder
        // Wechsel sauber einzeln rückgängig gemacht werden kann.
        coalesceKey
      );
    });
  },
  handleChangeLength: (id, length) =>
    set((state) => {
      if (state.readOnlyShare || !isEdgeDataFieldValid('length', length)) return state;
      const targetIds = expandSingleLineEdgeIds(state, [id]);
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((e) => {
            if (targetIds.has(e.id)) {
              // Mit der Nutzereingabe endet der Annahme-Status: Der Wert ist ab
              // jetzt ein Messwert des Nutzers (dreißigste Fassung) — sonst
              // stünde am Ende seine eigene Zahl als „Planungsannahme" da.
              return { ...e, data: { ...e.data!, length, lengthIsAssumption: false } };
            }
            return e;
          }),
          waterEdges: state.waterEdges.map((e) => {
            if (e.id === id) {
              return { ...e, data: { ...e.data!, length } };
            }
            return e;
          }),
        }),
        `edge-length:${id}`
      );
    }),
  handleChangeCrossSection: (id, crossSection) =>
    set((state) => {
      if (state.readOnlyShare || !isEdgeDataFieldValid('crossSection', crossSection)) return state;
      const targetIds = expandSingleLineEdgeIds(state, [id]);
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((e) => {
            if (!targetIds.has(e.id)) return e;
            const currentData = e.data ?? {};
            const invalidated = clearDatasheetOnCrossSectionChange(
              currentData,
              currentData.crossSection,
              crossSection
            );
            return { ...e, data: { ...invalidated.data, crossSection } };
          }),
        }),
        `edge-cross-section:${id}`
      );
    }),
  handleChangeFuseSize: (id, fuseSize) =>
    set((state) => {
      if (state.readOnlyShare || !isEdgeDataFieldValid('fuseSize', fuseSize)) return state;
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          // Eine andere Nennstromstärke ist ein anderes Produkt — ein alter
          // Datenblatt-Prüfstrom darf nicht stillschweigend weiter gelten.
          edges: state.edges.map((e) =>
            e.id === id ? { ...e, data: { ...e.data!, fuseSize, i2A: undefined } } : e
          ),
        }),
        `edge-fuse-size:${id}`
      );
    }),
  handleChangeFuseOffset: (id, fuseOffset) =>
    set((state) => {
      // AUDIT ELE-004: Nur schema-gültige Offsets speichern —
      // ungültige Eingaben ändern den Zustand und den Verlauf nicht.
      if (state.readOnlyShare || !isEdgeDataFieldValid('fuseOffset', fuseOffset)) return state;
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((e) => (e.id === id ? { ...e, data: { ...e.data!, fuseOffset } } : e)),
        }),
        `edge-fuse-offset:${id}`
      );
    }),
  applyAutoFixPlan: (patches) => {
    let appliedCount = 0;
    set((state) => {
      if (!selectPlannerCapabilities(state).canRunAutoFix || patches.length === 0) return state;

      const patchById = new Map<string, AutoFixEdgePatch>();
      for (const patch of patches) {
        patchById.set(patch.edgeId, patch);
      }

      let changed = false;
      const nextEdges = state.edges.map((edge) => {
        const patch = patchById.get(edge.id);
        if (!patch) return edge;

        const currentData = edge.data ?? {};
        let nextData: CableEdgeData = { ...currentData };
        let edgeChanged = false;

        if (
          typeof patch.crossSection === 'number' &&
          Number.isFinite(patch.crossSection) &&
          patch.crossSection > 0 &&
          patch.crossSection !== currentData.crossSection
        ) {
          const invalidated = clearDatasheetOnCrossSectionChange(
            nextData,
            currentData.crossSection,
            patch.crossSection
          );
          nextData = { ...invalidated.data, crossSection: patch.crossSection };
          edgeChanged = true;
        }

        if (
          typeof patch.fuseSize === 'number' &&
          Number.isFinite(patch.fuseSize) &&
          patch.fuseSize > 0 &&
          patch.fuseSize !== currentData.fuseSize
        ) {
          nextData.fuseSize = patch.fuseSize;
          // Produktwechsel: ein alter Datenblatt-Prüfstrom I₂ darf nicht weiter gelten.
          nextData.i2A = undefined;
          edgeChanged = true;
        }

        if (
          typeof patch.fuseOffset === 'number' &&
          Number.isFinite(patch.fuseOffset) &&
          patch.fuseOffset >= 0 &&
          patch.fuseOffset !== currentData.fuseOffset
        ) {
          nextData.fuseOffset = patch.fuseOffset;
          edgeChanged = true;
        }

        if (!edgeChanged) return edge;
        changed = true;
        appliedCount += 1;
        return { ...edge, data: nextData };
      });

      if (!changed) return state;

      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: nextEdges,
        })
      );
    });
    return appliedCount;
  },
  handleChangeFuseType: (id, fuseType) =>
    set((state) =>
      state.readOnlyShare
        ? state
        : withHistoryIfChanged(
            state,
            withElectricalRevisionIfChanged(state, {
              // AUDIT DOM-002: Bauform (Abschaltvermögens-Check) — defensiv gegen
              // unbekannte Werte validiert (Import/Persistenz), leeren String als
              // „Feld zurücksetzen“ lesen. Ein Wechsel der Bauform ändert das
              // Produkt; der produktspezifische Prüfstrom I₂ wird deshalb geleert.
              edges:
                fuseType === undefined || isFuseType(fuseType)
                  ? state.edges.map((e) =>
                      e.id === id ? { ...e, data: { ...e.data!, fuseType, i2A: undefined } } : e
                    )
                  : state.edges,
            })
          )
    ),
  // P0-3: Verlegebedingungen je Leitung. Unbekannte Presets und ungültige
  // Zahlen werden NICHT gespeichert (Regel M: kein stiller Rückfall). Beim
  // Wechsel auf ein Preset werden eigene Zusatzwerte entfernt, damit nicht
  // ein alter 60-°C-Wert unsichtbar weiterwirkt.
  handleChangeCableConditions: (id, patch) =>
    set((state) => {
      if (state.readOnlyShare) return state;
      // Dieselben Grenzen wie EDGE_DATA_SCHEMA: ein Wert, den der Import
      // ohnehin verwerfen würde, darf erst gar nicht in den Plan geschrieben
      // werden. Physisch unzulässige, aber schema-gültige Temperaturen
      // (z. B. 95 °C bei PVC) bleiben absichtlich sichtbar: Inspector und
      // Prüfbericht melden sie als Fehler/UNVERIFIABLE (Regel M).
      const validCondition = isEdgeDataFieldValid('installationCondition', patch.installationCondition);
      const validInsulation = isEdgeDataFieldValid('cableInsulation', patch.cableInsulation);
      const validAmbient = isEdgeDataFieldValid('ambientC', patch.ambientC);
      const validBundling =
        isEdgeDataFieldValid('bundledCircuits', patch.bundledCircuits) &&
        (patch.bundledCircuits === undefined || Number.isInteger(patch.bundledCircuits));
      const validManufacturer = isEdgeDataFieldValid('manufacturerIzA', patch.manufacturerIzA);
      if (!validCondition || !validInsulation || !validAmbient || !validBundling || !validManufacturer)
        return state;
      const nextData = (data: Record<string, unknown>) => {
        if (patch.reset) {
          return {
            ...data,
            installationCondition: undefined,
            ambientC: undefined,
            bundledCircuits: undefined,
            cableInsulation: undefined,
            manufacturerIzA: undefined,
          };
        }
        const switched = patch.installationCondition !== undefined;
        return {
          ...data,
          ...(switched
            ? {
                installationCondition: patch.installationCondition,
                ambientC: undefined,
                bundledCircuits: undefined,
                cableInsulation: undefined,
                manufacturerIzA: undefined,
              }
            : {}),
          ...(patch.ambientC !== undefined ? { ambientC: patch.ambientC } : {}),
          ...(patch.bundledCircuits !== undefined ? { bundledCircuits: patch.bundledCircuits } : {}),
          ...(patch.cableInsulation !== undefined ? { cableInsulation: patch.cableInsulation } : {}),
          ...(patch.manufacturerIzA !== undefined ? { manufacturerIzA: patch.manufacturerIzA } : {}),
        };
      };
      const targetIds = expandSingleLineEdgeIds(state, [id]);
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((edge) =>
            targetIds.has(edge.id) ? { ...edge, data: nextData(edge.data ?? {}) } : edge
          ),
        }),
        `edge-cable-conditions:${id}`
      );
    }),
  handleChangeFuseI2: (id, i2A) =>
    set((state) => {
      // Nur schema-gültige positive Werte speichern; 0/leer setzt den
      // Datenblattwert zurück, dann gilt wieder die Produktnorm.
      if (state.readOnlyShare) return state;
      if (i2A !== 0 && !isEdgeDataFieldValid('i2A', i2A)) return state;
      const nextI2A = i2A === 0 ? undefined : i2A;
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((e) =>
            e.id === id
              ? {
                  ...e,
                  data: {
                    ...e.data!,
                    i2A: nextI2A,
                  },
                }
              : e
          ),
        }),
        `edge-fuse-i2:${id}`
      );
    }),
  // V2-INTENT-002: Die Absicht ist Nutzerwissen, kein abgeleiteter Zustand.
  // Geschrieben werden beide Felder, weil `edgeIntentOf` die Sperre als
  // Tatsache über dem Etikett liest: `locked` ohne `intent` wäre bei einem
  // späteren Herabstufen sonst nicht mehr vom Etikett zu unterscheiden.
  setEdgeIntent: (id, intent, lockedWaypoints) => {
    const current = get();
    if (current.readOnlyShare) return;
    const existingEdge = current.edges.find((edge) => edge.id === id);
    // Ein zweites „Fixiert" ist idempotent — die Route darf nur nach einem
    // expliziten Wechsel auf „Meine Entscheidung“/„Automatik“ neu erfasst werden.
    if (intent === 'locked' && existingEdge && isRouteLocked(existingEdge)) return;
    const existing = existingEdge?.data?.lockedWaypoints;
    const snapshot = lockedWaypoints ?? existing;
    if (intent === 'locked' && !validLockedWaypoints(snapshot)) {
      const error = createPlannerError({
        code: 'ROUTING_LOCKED_MISSING_PATH',
        severity: 'warning',
        category: 'routing',
        edgeIds: [id],
        message: `Leitung „${id}" kann ohne berechneten Kabelweg nicht fixiert werden.`,
        explanation:
          'Die Sperre schützt einen konkreten Wegpunktsnapshot. Ein fehlender Weg würde keine unveränderliche Trasse garantieren.',
        suggestedFix: 'Warte auf das Routing-Ergebnis und fixiere die Leitung anschließend erneut.',
      });
      current.addPlannerError(error);
      current.addLockedMutationError(error);
      return;
    }
    const targetIdsForClear = intent === 'locked' ? new Set([id]) : expandSingleLineEdgeIds(current, [id]);
    if (intent !== 'locked') {
      for (const targetId of targetIdsForClear) {
        current.clearLockedMutationErrors(targetId);
      }
      current.setPlannerErrors(
        current.plannerErrors.filter(
          (error) =>
            !(
              error.edgeIds.some((edgeId) => targetIdsForClear.has(edgeId)) &&
              (error.code === 'ROUTING_LOCKED_MUTATION' || error.code === 'ROUTING_LOCKED_MISSING_PATH')
            )
        )
      );
    }
    set((state) => {
      const targetIds = intent === 'locked' ? new Set([id]) : expandSingleLineEdgeIds(state, [id]);
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((e) => {
            if (!targetIds.has(e.id)) return e;
            const nextIntent = intent === 'auto' ? undefined : intent;
            const nextLocked = intent === 'locked';
            // Nur der explizite Auto-Modus gibt AutoWire wieder das Eigentum.
            // Eine bewusste Nutzerentscheidung beendet dagegen die Herkunft
            // „AutoWire hat diese Kante erzeugt".
            const nextAutoWired = intent === 'auto' ? true : false;
            const previousData = e.data ?? {};
            const snapshot = nextLocked ? (lockedWaypoints ?? previousData.lockedWaypoints) : undefined;
            const { lockedWaypoints: _oldSnapshot, ...unlockedData } = previousData;
            const nextData = {
              ...unlockedData,
              intent: nextIntent,
              locked: nextLocked,
              autoWired: nextAutoWired,
              ...(snapshot === undefined
                ? {}
                : { lockedWaypoints: snapshot.map((point) => ({ x: point.x, y: point.y })) }),
            };
            // Unverändert heißt DASSELBE Objekt — nicht eine gleich aussehende
            // Kopie. Sonst zählt `withHistoryIfChanged` einen Schritt, und React
            // Flow übernimmt die Kante neu (Mess-/Routing-Runde ohne Anlass).
            if (JSON.stringify(previousData) === JSON.stringify(nextData)) return e;
            return { ...e, data: nextData };
          }),
        })
      );
    });
  },
  captureLockedWaypoints: (id, lockedWaypoints) =>
    set((state) => {
      if (state.readOnlyShare) return state;
      if (
        lockedWaypoints.length < 2 ||
        lockedWaypoints.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))
      )
        return state;
      let changed = false;
      const edges = state.edges.map((edge) => {
        if (edge.id !== id || !isRouteLocked(edge) || Array.isArray(edge.data?.lockedWaypoints)) return edge;
        changed = true;
        return {
          ...edge,
          data: {
            ...edge.data,
            lockedWaypoints: lockedWaypoints.map((point) => ({ x: point.x, y: point.y })),
          },
        };
      });
      return changed
        ? {
            edges,
            electricalRevision: state.electricalRevision + 1,
            contentRevision: (state.contentRevision ?? 0) + 1,
            saveRevision: (state.saveRevision ?? 0) + 1,
          }
        : state;
    }),
  setEdgeLockedWaypoints: (id, lockedWaypoints) =>
    set((state) => {
      if (state.readOnlyShare) return state;
      if (!validLockedWaypoints(lockedWaypoints)) return state;
      const normalized = normalizeLockedWaypoints(lockedWaypoints);
      if (!validLockedWaypoints(normalized)) return state;
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          edges: state.edges.map((edge) => {
            if (edge.id !== id) return edge;
            const previousData = edge.data ?? {};
            const nextData = {
              ...previousData,
              intent: 'locked' as const,
              locked: true,
              autoWired: false,
              lockedWaypoints: normalized.map((point) => ({ x: point.x, y: point.y })),
            };
            if (JSON.stringify(previousData) === JSON.stringify(nextData)) return edge;
            return { ...edge, data: nextData };
          }),
        })
      );
    }),
  handleChangeAcProtection: (id, acProtection) =>
    set((state) => {
      if (state.readOnlyShare) return state;
      const targetIds = expandSingleLineEdgeIds(state, [id]);
      return withHistoryIfChanged(
        state,
        withElectricalRevisionIfChanged(state, {
          // AUDIT DOM-001: AC-Schutzorgan (LS/RCBO, B/C, 6/10 kA); die
          // Regelauswertung (A8) validiert defensiv erneut, hier wird die
          // Auswahl des Inspektors ehrlich gespeichert. `undefined` löscht
          // den Stempel — unbewertet ist dann wieder die ehrliche Anzeige.
          edges: state.edges.map((e) =>
            targetIds.has(e.id) ? { ...e, data: { ...e.data!, acProtection } } : e
          ),
        })
      );
    }),
});
