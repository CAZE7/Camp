import { routeAllCables, type RouteEdgeRef } from '../components/edges/utils/routeAll';
import type { RoutableNode } from '../components/edges/utils/nodeGeometry';
import { nodeObstacleMap } from '../components/edges/utils/pathfinding';
import type { NodeRect, RoutedEdge } from '../lib/routing/invariants';

export interface TiledReferencePlan {
  rects: NodeRect[];
  routed: RoutedEdge[];
}

/**
 * Builds a deterministic tiled reference plan by repeating the 36-node /
 * 134-edge base reference plan `tiles` times with disjoint X offsets.
 *
 * Shared between `lib/routing/invariantsSpatialParity.test.ts` (parity and
 * deterministic 3x count checks) and `benchmarks/edgeRoutingPerf.bench.ts`
 * (isolated sub-quadratic 3x/1x scaling gate).
 */
export function buildTiledReferencePlan(tiles: number): TiledReferencePlan {
  const baseNodes: RoutableNode[] = [];
  const baseEdges: RouteEdgeRef[] = [];
  for (let i = 0; i < 36; i++) {
    baseNodes.push({
      id: `n${i}`,
      type: i % 4 === 0 ? 'battery' : i % 4 === 1 ? 'shunt' : i % 4 === 2 ? 'fuse' : 'consumer',
      position: { x: (i % 8) * 220, y: Math.floor(i / 8) * 160 },
      width: 192,
      height: 120,
      data: {},
    } as RoutableNode);
  }
  for (let i = 1; i < 36; i++) {
    for (let j = 0; j < 4; j++) {
      const target = i - 1 - j;
      if (target < 0) break;
      baseEdges.push({
        id: `e${baseEdges.length}`,
        source: `n${target}`,
        target: `n${i}`,
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {},
      });
    }
  }
  const baseRoutes = routeAllCables(baseNodes, baseEdges);
  const obstacleById = nodeObstacleMap(baseNodes);
  const baseRects: NodeRect[] = [];
  for (const node of baseNodes) {
    const rect = obstacleById.get(node.id);
    if (rect) baseRects.push({ id: node.id, ...rect });
  }
  const baseRouted: RoutedEdge[] = [];
  for (const edge of baseEdges) {
    const route = baseRoutes.get(edge.id);
    if (route) {
      baseRouted.push({ id: edge.id, source: edge.source, target: edge.target, waypoints: route.waypoints });
    }
  }

  if (tiles === 1) {
    return { rects: baseRects, routed: baseRouted };
  }

  const tileOffsetX = 4000;
  const rects: NodeRect[] = [];
  const routed: RoutedEdge[] = [];
  for (let t = 0; t < tiles; t++) {
    const ox = t * tileOffsetX;
    const prefix = `t${t}_`;
    for (const rect of baseRects) {
      rects.push({ ...rect, id: `${prefix}${rect.id}`, x: rect.x + ox });
    }
    for (const edge of baseRouted) {
      routed.push({
        id: `${prefix}${edge.id}`,
        source: `${prefix}${edge.source}`,
        target: `${prefix}${edge.target}`,
        waypoints: edge.waypoints.map((p) => ({ x: p.x + ox, y: p.y })),
      });
    }
  }
  return { rects, routed };
}
