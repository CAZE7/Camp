import type { Edge, Node } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import {
  getMemoizedSingleLineProjection as getDomainMemoizedSingleLineProjection,
  getSingleLineProjectionComputeCount,
  projectSingleLineGraph as projectDomainSingleLineGraph,
  resetSingleLineProjectionCache,
  type SingleLineCableEdgeData,
  type SingleLineProjection as DomainSingleLineProjection,
} from '../../../lib/domain/singleLineProjection';

export type { SingleLineCableEdgeData };
export { getSingleLineProjectionComputeCount, resetSingleLineProjectionCache };

export type SingleLineProjection = DomainSingleLineProjection<Edge<SingleLineCableEdgeData>>;

export function projectSingleLineGraph(
  nodes: readonly Node[],
  edges: readonly Edge<CableEdgeData>[]
): SingleLineProjection {
  return projectDomainSingleLineGraph(nodes, edges) as SingleLineProjection;
}

export function getMemoizedSingleLineProjection(
  nodes: readonly Node[],
  edges: readonly Edge<CableEdgeData>[],
  electricalRevision: number
): SingleLineProjection {
  return getDomainMemoizedSingleLineProjection(nodes, edges, electricalRevision) as SingleLineProjection;
}
