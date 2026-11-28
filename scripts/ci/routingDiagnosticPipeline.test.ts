import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { RoutingDiagnosticExport } from '../../lib/routing/diagnostic';
import { ROUTING_TOKENS } from '../../lib/routing/tokens';

let directory: string;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'camp-diagnostic-'));
});
afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

function cli(script: string, args: string[]) {
  return spawnSync(process.execPath, ['--import', 'tsx', resolve('scripts/ci', script), ...args], {
    encoding: 'utf8',
    timeout: 30_000,
  });
}
function readExport(path: string): RoutingDiagnosticExport {
  return JSON.parse(readFileSync(path, 'utf8')) as RoutingDiagnosticExport;
}

describe('R-028 — echte Diagnostic-CLI-Strecke statt null/0-Platzhaltern', () => {
  it.each(['simple', 'camper', 'solar', 'inverter', 'acdc', 'complex'])(
    '%s: aktuelle A–E-Messung gegen unveränderte eingefrorene E-Geometrie',
    (plan) => {
      const current = join(directory, 'current.json');
      const baseline = join(directory, 'baseline.json');
      const fixture = readFileSync(`knownPlans/${plan}.json`);
      const before = createHash('sha256').update(fixture).digest('hex');
      const reference = cli('generate-golden-master.ts', [`--plan=${plan}`, `--output=${baseline}`]);
      expect(reference.status, reference.stderr).toBe(0);
      const expected = readExport(baseline);
      expect(expected.meta.planId).toBe(plan);
      expect(expected.meta.featureFlags.referenceFixtureSha256).toBe(before);
      expect(expected.snapshots.E?.counts.routes).toBeGreaterThan(0);
      expect(expected.metrics.E?.totalCableLength).toBeGreaterThan(0);
      // Die eingefrorenen Dateien enthalten keine historischen A–D-Phasen.
      for (const state of ['A', 'B', 'C', 'D'] as const) expect(expected.snapshots[state]).toBeNull();

      const run = cli('run-diagnostic.ts', [`--plan=${plan}`, `--output=${current}`]);
      expect(run.status, run.stderr).toBe(0);
      const actual = readExport(current);
      expect(actual.meta.planId).toBe(plan);
      expect(actual.captureErrors).toEqual([]);
      for (const state of ['A', 'B', 'C', 'D', 'E'] as const) {
        expect(actual.snapshots[state], state).not.toBeNull();
        expect(actual.metrics[state], state).not.toBeNull();
      }
      expect(actual.snapshots.A?.counts.nodes).toBeGreaterThan(0);
      expect(actual.snapshots.B?.counts.edges).toBeGreaterThan(0);
      for (const state of ['C', 'D', 'E'] as const) {
        expect(actual.snapshots[state]!.counts.routes).toBe(actual.snapshots.B!.counts.edges);
        expect(actual.metrics[state]!.totalCableLength).toBeGreaterThan(0);
        expect(actual.metrics[state]!.notMeasurable).not.toContain('routing-geometry');
      }
      expect(actual.validations.some((v) => v.validatorId === 'computeCableRouteFinalValidation')).toBe(true);
      // knownPlans friert Punkte auf 2 Nachkommastellen ein (pipeline.ts),
      // während die Diagnose bewusst die ungerundeten Routerdaten behält.
      // Jede Kante/jeder Punkt bleibt geprüft; weder Reihenfolge der Edge-Liste
      // noch binäres 214.39999999999998 statt 214.4 ist eine andere Geometrie.
      const geometry = (value: RoutingDiagnosticExport) =>
        Object.fromEntries(
          value.snapshots.E!.routes.map((route) => [
            route.edgeId,
            route.waypoints.map((point) => ({
              x: Math.round(point.x * 100) / 100,
              y: Math.round(point.y * 100) / 100,
            })),
          ])
        );
      expect(geometry(actual)).toEqual(geometry(expected));
      expect(actual.configuration.routingTokens).toMatchObject(ROUTING_TOKENS);
      expect(actual.metrics.E!.totalCableLength).toBeCloseTo(expected.metrics.E!.totalCableLength, 4);
      const check = cli('diagnostic-regression-check.ts', [`--baseline=${baseline}`, `--current=${current}`]);
      expect(check.status, check.stdout + check.stderr).toBe(0);
      expect(
        createHash('sha256')
          .update(readFileSync(`knownPlans/${plan}.json`))
          .digest('hex')
      ).toBe(before);
    }
  );

  it.each(['generate-golden-master.ts', 'run-diagnostic.ts'])(
    '%s: unbekannter Plan wird nicht still zu simple',
    (script) => {
      const result = cli(script, ['--plan=does-not-exist', `--output=${join(directory, 'invalid.json')}`]);
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('Unbekannter Referenzplan');
    }
  );

  it('der Referenzgenerator führt nicht heimlich die aktuelle Pipeline als eigene Wahrheit aus', () => {
    const source = readFileSync('scripts/ci/generate-golden-master.ts', 'utf8');
    expect(source).not.toContain('routeAllCables');
    expect(source).not.toContain('captureGoldenMaster');
    expect(source).toContain('readFrozenDiagnostic');
  });
});
