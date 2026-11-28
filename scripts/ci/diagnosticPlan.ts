import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Node } from '@xyflow/react';

import {
  DEFAULT_DIAGNOSTIC_CONFIG,
  RoutingDiagnosticSession,
  type RoutingDiagnosticExport,
  type SnapshotNodeInput,
} from '../../lib/routing/diagnostic';
import { ROUTING_TOKENS_VERSION } from '../../components/edges/utils/cableRouteStore';
import {
  nodeHandleBounds,
  nodeHeight,
  nodeOrigin,
  nodeWidth,
} from '../../components/edges/utils/nodeGeometry';
import { NODE_FALLBACK_HEIGHT, NODE_FALLBACK_WIDTH } from '../../components/edges/utils/pathfinding';
import { GOLDEN_PLANS } from '../goldenmaster/plans';

export function diagnosticArgs(defaultOutput: string): { planId: string; outputPath: string } {
  let planId = 'simple';
  let outputPath = defaultOutput;
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--plan=')) planId = arg.slice('--plan='.length);
    else if (arg.startsWith('--output=')) outputPath = arg.slice('--output='.length);
    else throw new Error(`Unbekanntes Argument: ${arg}`);
  }
  getDiagnosticPlan(planId);
  if (!outputPath.trim()) throw new Error('--output darf nicht leer sein');
  return { planId, outputPath };
}

export function getDiagnosticPlan(planId: string) {
  if (!Object.hasOwn(GOLDEN_PLANS, planId)) throw new Error(`Unbekannter Referenzplan: ${planId}`);
  return GOLDEN_PLANS[planId]!;
}

/** Exakt die Geometriegrenze des Routers, nicht erfundene gemessene DOM-Maße. */
export function diagnosticNodes(nodes: readonly Node[]): SnapshotNodeInput[] {
  return nodes.map((node) => {
    const bounds = nodeHandleBounds(node);
    return {
      id: node.id,
      type: node.type,
      position: nodeOrigin(node),
      width: nodeWidth(node, NODE_FALLBACK_WIDTH),
      height: nodeHeight(node, NODE_FALLBACK_HEIGHT),
      handleBounds: bounds ? { source: bounds.source ?? [], target: bounds.target ?? [] } : null,
      data: node.data,
    };
  });
}

export function diagnosticSession(planId: string, repoVersion: string, flags: Record<string, unknown>) {
  return new RoutingDiagnosticSession(
    planId,
    0,
    { ...DEFAULT_DIAGNOSTIC_CONFIG, enabled: true },
    repoVersion,
    {
      routingDiagnostics: true,
      geometryScope: 'headless reference plans; router fallback dimensions, no measured DOM handles',
      metricScope: 'diagnostic geometry metrics; production final validation reported separately',
      ...flags,
    },
    ROUTING_TOKENS_VERSION
  );
}

export function writeDiagnostic(path: string, value: RoutingDiagnosticExport): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}
