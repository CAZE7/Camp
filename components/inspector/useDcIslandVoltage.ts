import { useMemo } from 'react';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../lib/domain/cableEdgeData';
import type { Edge as DomainEdge, Node as DomainNode } from '../../lib/domain/graph';
import {
  resolveDcVoltageIslands,
  type DcVoltageIsland,
  type DcVoltageIslandModel,
} from '../../lib/electricalGraph/dcVoltageIslands';
import { getSystemVoltage } from '../../lib/vde-standards';
import type { PlannerFlowNode } from '../nodes/types';
import { normalizeDisplayVoltage } from '../planner/utils/systemVoltageLabel';

const EMPTY_NODES: readonly PlannerFlowNode[] = [];
const EMPTY_EDGES: readonly Edge[] = [];

function isUnresolvedIslandStatus(island: DcVoltageIsland): boolean {
  return island.status === 'voltage-conflict' || island.status === 'unassigned-bank-topology';
}

function resolvedIslandNominalVoltage(island: DcVoltageIsland | undefined): number | undefined {
  if (!island || isUnresolvedIslandStatus(island)) return undefined;
  const voltage = island.nominalVoltageV;
  if (typeof voltage !== 'number' || !Number.isFinite(voltage) || voltage <= 0) {
    return undefined;
  }
  return voltage;
}

/**
 * Löst das DC-Spannungsinsel-Modell einmal pro `nodes`/`edges`-Referenzwechsel auf.
 *
 * Wenn ein übergeordneter Inspector bereits ein `existingModel` berechnet hat,
 * wird dieses direkt wiederverwendet, ohne `resolveDcVoltageIslands` erneut auszuführen.
 */
export function useDcIslandVoltage(
  nodes?: readonly PlannerFlowNode[],
  edges?: readonly Edge[],
  existingModel?: DcVoltageIslandModel
): DcVoltageIslandModel {
  const safeNodes = nodes ?? EMPTY_NODES;
  const safeEdges = edges ?? EMPTY_EDGES;

  return useMemo(() => {
    if (existingModel) return existingModel;
    const fallbackVoltageV = safeNodes.length > 0 ? getSystemVoltage(safeNodes as DomainNode[]) : undefined;
    return resolveDcVoltageIslands(
      safeNodes as readonly DomainNode[],
      safeEdges as readonly DomainEdge<CableEdgeData>[],
      fallbackVoltageV !== undefined ? { fallbackVoltageV } : undefined
    );
  }, [existingModel, safeNodes, safeEdges]);
}

/**
 * Löst die DC-Insel-Nennspannung (V) für einen Knoten im Inspector auf.
 *
 * - Reguläre Knoten und einseitige DC-Wandler: `islandIdByNodeId`.
 * - Zweiseitige spannungstrennende Wandler (z. B. `dcdcCharger`): `converterOutputIslandId`.
 * - Regel M (kein stiller Fallback bei Sicherheitskonflikt): Bei
 *   `voltage-conflict` oder `unassigned-bank-topology` wird `undefined` geliefert.
 * - Unverbundene Knoten ohne Inselzuordnung fallen für die Ersteinrichtung auf
 *   `getSystemVoltage(nodes)` zurück.
 */
export function resolveInspectorNodeDcVoltage(
  nodeId: string,
  islandModel: DcVoltageIslandModel,
  nodes?: readonly PlannerFlowNode[]
): number | undefined {
  const islandId =
    islandModel.islandIdByNodeId.get(nodeId) ?? islandModel.converterOutputIslandId.get(nodeId);
  if (islandId !== undefined) {
    return resolvedIslandNominalVoltage(islandModel.islandById.get(islandId));
  }
  return nodes && nodes.length > 0 ? getSystemVoltage(nodes as DomainNode[]) : undefined;
}

/**
 * Normalisiert die aufgelöste DC-Inselspannung eines Knotens auf die
 * Anzeige-Spannungsklasse (12, 24 oder 48 V) für Hardware-Presets.
 */
export function resolveInspectorNodeDcDisplayVoltage(
  nodeId: string,
  islandModel: DcVoltageIslandModel,
  nodes?: readonly PlannerFlowNode[]
): number | undefined {
  const nominalVoltage = resolveInspectorNodeDcVoltage(nodeId, islandModel, nodes);
  return nominalVoltage !== undefined ? normalizeDisplayVoltage(nominalVoltage) : undefined;
}

/**
 * Löst die DC-Insel-Nennspannung (V) für eine Leitung im Inspector auf.
 *
 * Liefert `undefined`, wenn die Leitung keiner DC-Insel angehört oder auf einer
 * konflikthaften / nicht zugeordneten Insel liegt (Regel M).
 */
export function resolveInspectorEdgeDcVoltage(
  edgeId: string,
  islandModel: DcVoltageIslandModel
): number | undefined {
  const islandId = islandModel.islandIdByEdgeId.get(edgeId);
  if (islandId === undefined) return undefined;
  return resolvedIslandNominalVoltage(islandModel.islandById.get(islandId));
}

/**
 * Normalisiert die aufgelöste DC-Inselspannung einer Leitung auf 12, 24 oder 48 V
 * für Anzeige-Badges (z. B. im `ConduitInspector`).
 */
export function resolveInspectorEdgeDcDisplayVoltage(
  edgeId: string,
  islandModel: DcVoltageIslandModel
): number | undefined {
  const nominalVoltage = resolveInspectorEdgeDcVoltage(edgeId, islandModel);
  return nominalVoltage !== undefined ? normalizeDisplayVoltage(nominalVoltage) : undefined;
}
