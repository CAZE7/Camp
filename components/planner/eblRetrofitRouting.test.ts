import { describe, expect, it } from 'vitest';
import type { Node } from '@xyflow/react';
import {
  buildEblRetrofitPlan,
  DEFAULT_EBL_RETROFIT_CONFIG,
  EBL_MODELS,
  type EblRetrofitConfig,
} from '../../lib/eblRetrofit';
import { NODE_SIZE_BY_TYPE } from './utils/layout';
import { routeAllCables, type RouteEdgeRef } from '../edges/utils/routeAll';
import { nodeObstacleMap } from '../edges/utils/pathfinding';
import { validateFinalRouting } from '../../lib/routing/finalValidation';
import type { NodeRect, RoutedEdge } from '../../lib/routing/invariants';

function runRoutingInvariants(config: EblRetrofitConfig) {
  const plan = buildEblRetrofitPlan(config);
  const nodes: Node[] = plan.nodes.map((n) => {
    const size = NODE_SIZE_BY_TYPE[n.type ?? 'consumer'] ?? { width: 192, height: 146 };
    return {
      ...n,
      width: size.width,
      height: size.height,
    };
  });
  const edges: RouteEdgeRef[] = plan.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle ?? undefined,
    targetHandle: e.targetHandle ?? undefined,
  }));

  const routes = routeAllCables(nodes, edges);
  const routed: RoutedEdge[] = edges.flatMap((edge) => {
    const route = routes.get(edge.id);
    return route
      ? [{ id: edge.id, source: edge.source, target: edge.target, waypoints: route.waypoints }]
      : [];
  });
  const obstacleById = nodeObstacleMap(nodes);
  const rects: NodeRect[] = nodes.flatMap((node) => {
    const rect = obstacleById.get(node.id);
    return rect ? [{ id: node.id, ...rect }] : [];
  });
  return {
    edgeCount: edges.length,
    routedCount: routed.length,
    report: validateFinalRouting(routed, rects),
  };
}

describe('EBL-Umrüstungspläne — Routing-Invarianten (I1=0, I2=0, I3=0)', () => {
  for (const model of EBL_MODELS) {
    it(`${model.label} (Standard-Umrüstung) erfüllt I1=0, I2=0, I3=0`, () => {
      const { edgeCount, routedCount, report } = runRoutingInvariants({
        ...DEFAULT_EBL_RETROFIT_CONFIG,
        eblModelId: model.id,
      });
      expect(routedCount).toBe(edgeCount);
      expect(report.counts.edgeNodeCollisions, `I1 für ${model.id}`).toBe(0);
      expect(report.counts.edgeEdgeOverlaps, `I2 für ${model.id}`).toBe(0);
      expect(report.counts.clearanceViolations, `I3 für ${model.id}`).toBe(0);
      expect(report.status, `Status für ${model.id}`).toBe('VALID');
    });
  }

  it('Vollausbau mit 2000-W-Wechselrichter + NVS + 400-Wp-Solar erfüllt I1=0, I2=0, I3=0', () => {
    const { edgeCount, routedCount, report } = runRoutingInvariants({
      ...DEFAULT_EBL_RETROFIT_CONFIG,
      eblModelId: 'schaudt-ebl-227',
      lifepo4CapacityAh: 280,
      boosterAmps: 50,
      solarWp: 400,
      inverterWatts: 2000,
      enableNvs: true,
      keepShorePower: true,
    });
    expect(routedCount).toBe(edgeCount);
    expect(report.counts.edgeNodeCollisions).toBe(0);
    expect(report.counts.edgeEdgeOverlaps).toBe(0);
    expect(report.counts.clearanceViolations).toBe(0);
    expect(report.status).toBe('VALID');
  });
});
