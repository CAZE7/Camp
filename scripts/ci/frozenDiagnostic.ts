import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { captureStateSnapshot, type RoutingDiagnosticExport } from '../../lib/routing/diagnostic';
import { compareIds } from '../../lib/sortOrder';
import type { GoldenMaster } from '../goldenmaster/pipeline';
import { diagnosticNodes, diagnosticSession, getDiagnosticPlan } from './diagnosticPlan';

/**
 * Liest ausschließlich eingefrorene Geometrie. KEIN AutoWire/Router-Aufruf.
 * Die alten Fixtures haben nur den finalen Routingzustand; A–D werden daher
 * nicht erfunden. Beide E-Geometrien werden mit demselben heutigen Lineal
 * vermessen, nicht mit vermeintlich historischen Metrik-Implementierungen.
 */
export function readFrozenDiagnostic(planId: string): RoutingDiagnosticExport {
  getDiagnosticPlan(planId); // Keine frei wählbaren Pfade/kein stiller Default.
  const path = resolve('knownPlans', `${planId}.json`);
  const content = readFileSync(path);
  const fixture = JSON.parse(content.toString('utf8')) as GoldenMaster;
  if (fixture.fixtureVersion !== 1 || !fixture.autoWire?.edges?.length || !fixture.routing) {
    throw new Error(`Unvollständige eingefrorene Referenz: ${path}`);
  }
  const edges = [...fixture.autoWire.edges].sort((a, b) => compareIds(a.id, b.id));
  if (Object.keys(fixture.routing).length !== edges.length) {
    throw new Error(`Referenz enthält nicht für jede Leitung genau eine Route: ${path}`);
  }
  const routes = edges.map((edge) => {
    const route = fixture.routing[edge.id];
    if (
      !route ||
      route.waypoints.length < 2 ||
      route.waypoints.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))
    ) {
      throw new Error(`Unvollständige eingefrorene Route: ${edge.id}`);
    }
    return { edgeId: edge.id, source: edge.source, target: edge.target, ...route };
  });
  const sha256 = createHash('sha256').update(content).digest('hex');
  const session = diagnosticSession(planId, `frozen-fixture:${sha256}`, {
    referenceFixtureSha256: sha256,
    referenceFile: `knownPlans/${planId}.json`,
    referenceStates: ['E'],
    referenceEvaluation: 'frozen geometry with current diagnostic evaluator; no historical A–D available',
  });
  session.recordState(
    captureStateSnapshot({
      stateId: 'E',
      stateLabel: 'E — eingefrorene Golden-Master-Geometrie (ohne historische A–D)',
      nodes: diagnosticNodes(fixture.autoWire.nodes),
      edges,
      routes,
    })
  );
  const result = session.export();
  if (result.captureErrors.length || !result.metrics.E || result.metrics.E.totalCableLength <= 0) {
    throw new Error(`Nicht messbare eingefrorene Referenz: ${result.captureErrors.join('; ')}`);
  }
  return result;
}
