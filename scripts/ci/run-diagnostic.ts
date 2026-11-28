#!/usr/bin/env node
/** Echte A–E-Diagnose der bestehenden Golden-Master-Pipeline, kein Browserlauf. */
import {
  enableRoutingDiagnostics,
  getActiveDiagnosticSession,
  isRoutingDiagnosticsEnabled,
  recordFinalState,
  recordInitialState,
  recordPostAutoWireState,
  setActiveDiagnosticSession,
} from '../../lib/routing/diagnostic';
import {
  clearCableRoutes,
  getCableRoute,
  getCableRouteFinalValidation,
  publishCableRouteFinalValidation,
  publishCableRoutes,
} from '../../components/edges/utils/cableRouteStore';
import { computeCableRouteFinalValidation } from '../../components/edges/utils/routeValidation';
import { captureGoldenMaster } from '../goldenmaster/pipeline';
import {
  diagnosticArgs,
  diagnosticNodes,
  diagnosticSession,
  getDiagnosticPlan,
  writeDiagnostic,
} from './diagnosticPlan';

function runDiagnostic(planId: string) {
  const previousEnabled = isRoutingDiagnosticsEnabled();
  const previousSession = getActiveDiagnosticSession();
  const session = diagnosticSession(planId, process.env.GITHUB_SHA ?? 'local', {
    pipeline: 'captureGoldenMaster → computeCableRouteFinalValidation → publishCableRoutes',
  });
  enableRoutingDiagnostics(true);
  setActiveDiagnosticSession(session);
  clearCableRoutes();
  try {
    captureGoldenMaster(structuredClone(getDiagnosticPlan(planId)), {
      onInput: (nodes, edges) => recordInitialState(diagnosticNodes(nodes), edges),
      onAutoWire: (nodes, edges) => recordPostAutoWireState(diagnosticNodes(nodes), edges),
      // C/D werden innerhalb des echten routeAllCables gemessen.
      onRouting: (nodes, edges, routes) => {
        const report = computeCableRouteFinalValidation(nodes, edges, routes);
        publishCableRoutes(routes);
        publishCableRouteFinalValidation(report);
        const publishedReport = getCableRouteFinalValidation();
        if (publishedReport !== report) throw new Error('Finalvalidierung wurde nicht veröffentlicht');
        session.addValidation({
          stateId: 'E',
          validatorId: 'computeCableRouteFinalValidation',
          status: report.status === 'VALID' ? 'pass' : 'fail',
          severity: 'hard',
          affectedEntities: [...new Set(report.violations.flatMap((v) => (v.edgeId ? [v.edgeId] : [])))],
          measuredValues: { ...report.counts, edgeCount: report.edgeCount, status: report.status },
          detail:
            'Unverändertes produktives Final-Gate; bekannte I3-Restbefunde werden nicht zu PASS umgedeutet.',
        });
        recordFinalState(
          diagnosticNodes(nodes),
          edges,
          edges.map((edge) => {
            const route = getCableRoute(edge.id);
            if (!route) throw new Error(`Veröffentlichte Route fehlt: ${edge.id}`);
            return { edgeId: edge.id, source: edge.source, target: edge.target, ...route };
          })
        );
      },
    });
    const result = session.export();
    if (
      !session.isComplete() ||
      result.captureErrors.length ||
      Object.values(result.metrics).some((m) => m === null)
    ) {
      throw new Error(
        `Unvollständige Routing-Diagnose: ${session.getCapturedStates().join(', ')}; ${result.captureErrors.join('; ')}`
      );
    }
    return result;
  } finally {
    clearCableRoutes();
    setActiveDiagnosticSession(previousSession);
    enableRoutingDiagnostics(previousEnabled);
  }
}

try {
  const { planId, outputPath } = diagnosticArgs('current-diagnostic.json');
  writeDiagnostic(outputPath, runDiagnostic(planId));
  console.log(`A–E-Diagnose für ${planId} geschrieben: ${outputPath}`);
} catch (error) {
  console.error('Routing-Diagnose fehlgeschlagen:', error);
  process.exitCode = 2;
}
