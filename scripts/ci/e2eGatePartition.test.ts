import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';

/**
 * Wächter über die Trennung von blockierendem und meldendem E2E-Lauf.
 *
 * `quality.yml` zerlegt die Playwright-Suite in zwei Jobs: der blockierende
 * `e2e` fährt die funktionalen Szenarien, der meldende `visual` die
 * Pixelvergleiche. Getrennt wird über `--grep` mit einem Titeltext. Beide
 * Gate-Jobs bleiben echte CI-Ergebnisse; diese Prüfung hält genau diesen Text
 * an drei Stellen zusammen —
 * Konstante, Specs, Workflow.
 *
 * Anlass: `visual-de.spec.ts` wurde am 02.10.2026 mit Pixelvergleichen ergänzt,
 * ohne die Kennzeichnung zu übernehmen. Ohne `--grep-invert`-Treffer landen
 * Bildvergleiche im funktionalen Lauf. Der separate Visual-Job meldet Pixel-
 * und Lighthouse-Befunde getrennt und darf Fehler nicht abfangen.
 */

const E2E_DIR = join(process.cwd(), 'tests', 'e2e');
const WORKFLOW = join(process.cwd(), '.github', 'workflows', 'quality.yml');

function pixelMarker(): string {
  const source = readFileSync(join(E2E_DIR, 'pixelMarker.ts'), 'utf8');
  const literal = source.match(/export const PIXEL_MARKER = '([^']+)'/)?.[1];
  if (!literal) throw new Error('pixelMarker.ts exportiert kein String-Literal PIXEL_MARKER');
  return literal;
}

/** Tests einer Spec mit ihrem Titel und dem Textabschnitt ihres Körpers. */
function tests(source: string): Array<{ title: string; body: string }> {
  const re = /\btest(?:\.(?:only|skip|fixme))?\(\s*(?:`([^`]*)`|'([^']*)'|"([^"]*)")/g;
  const found = [...source.matchAll(re)].map((match) => ({
    title: (match[1] ?? match[2] ?? match[3] ?? '').trim(),
    start: match.index ?? 0,
  }));
  return found.map((entry, index) => ({
    title: entry.title,
    body: source.slice(entry.start, found[index + 1]?.start ?? source.length),
  }));
}

type Step = {
  id?: string;
  name?: string;
  if?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
};
type Job = {
  name?: string;
  if?: string;
  needs?: string | string[];
  'continue-on-error'?: boolean;
  strategy?: {
    'fail-fast'?: boolean;
    matrix?: { shard?: number[] };
  };
  steps?: Step[];
};

function grepArgs(job: Job): string[] {
  return (job.steps ?? [])
    .filter((step) => /playwright test/.test(step.run ?? ''))
    .flatMap((step) => step.run!.match(/--grep(?:-invert)?\s+"([^"]+)"/g) ?? []);
}

function needsOf(job: Job): string[] {
  if (!job.needs) return [];
  return Array.isArray(job.needs) ? job.needs : [job.needs];
}

/** Die E2E-Gate-Jobs aus quality.yml; fehlt einer, ist das Gate unvollständig. */
function gateJobs(): { build: Job; shard: Job; aggregator: Job; reporting: Job } {
  const workflow = load(readFileSync(WORKFLOW, 'utf8')) as { jobs?: Record<string, Job> };
  const build = workflow.jobs?.['e2e-build'];
  const shard = workflow.jobs?.['e2e-shard'];
  const aggregator = workflow.jobs?.e2e;
  const reporting = workflow.jobs?.visual;
  if (!build) throw new Error('quality.yml hat keinen Job `e2e-build` (Shared Static Export)');
  if (!shard) throw new Error('quality.yml hat keinen Job `e2e-shard` (geshardeter Lauf)');
  if (!aggregator) throw new Error('quality.yml hat keinen Job `e2e` (Aggregator-Gate)');
  if (!reporting) throw new Error('quality.yml hat keinen Job `visual` (meldender Lauf)');
  return { build, shard, aggregator, reporting };
}

const MARKER = pixelMarker();

describe('E2E-Gate: blockierender und meldender Lauf', () => {
  it('Pixelvergleich und Kennzeichnung decken sich in jedem Test', () => {
    const specs = readdirSync(E2E_DIR).filter((file) => file.endsWith('.spec.ts'));
    expect(specs.length, 'keine E2E-Specs gefunden').toBeGreaterThan(0);
    for (const file of specs) {
      for (const entry of tests(readFileSync(join(E2E_DIR, file), 'utf8'))) {
        const marked = entry.title.includes(MARKER) || entry.title.includes('PIXEL_MARKER');
        const comparesPixels = entry.body.includes('toHaveScreenshot(');
        if (comparesPixels && !marked) {
          expect(
            false,
            `${file}: der Test „${entry.title}” vergleicht Pixel, trägt die Kennzeichnung „${MARKER}” ` +
              `aber nicht. Er läuft damit im blockierenden Job und kann den Deploy stoppen — Titel ` +
              `ergänzen oder den Pixelvergleich in eine eigene Pixel-Spec verschieben.`
          ).toBe(true);
        }
        if (marked && !comparesPixels) {
          expect(
            false,
            `${file}: der Test „${entry.title}” trägt die Kennzeichnung „${MARKER}” ohne Pixelvergleich. ` +
              `Er fiele aus dem blockierenden Job heraus, obwohl er Verhalten prüft.`
          ).toBe(true);
        }
      }
    }
  });

  it('quality.yml trennt mit demselben Text wie die Specs', () => {
    const { shard, reporting } = gateJobs();
    expect(grepArgs(shard), 'Job e2e-shard filtert nicht mit --grep-invert').toEqual([
      `--grep-invert "${MARKER}"`,
    ]);
    expect(grepArgs(reporting), 'Job visual filtert nicht mit --grep').toEqual([`--grep "${MARKER}"`]);
  });

  it('funktionale E2E-Shards teilen einen Build, cachen Chromium und melden über den e2e-Aggregator', () => {
    const { build, shard, aggregator } = gateJobs();

    // Shared Build lädt ./out kurzlebig hoch.
    const buildSteps = build.steps ?? [];
    expect(buildSteps.some((step) => step.run?.includes('npm run build'))).toBe(true);
    const exportUpload = buildSteps.find((step) => step.uses?.startsWith('actions/upload-artifact@'));
    expect(exportUpload?.with?.path).toBe('./out');
    expect(exportUpload?.with?.['retention-days']).toBe(1);

    // 4-fach Matrix mit fail-fast: false, ohne eigenen Build, mit Artifact-Download und Browser-Cache.
    expect(needsOf(shard)).toContain('e2e-build');
    expect(shard.strategy?.['fail-fast']).toBe(false);
    expect(shard.strategy?.matrix?.shard).toEqual([1, 2, 3, 4]);

    const shardSteps = shard.steps ?? [];
    expect(
      shardSteps.some((step) => step.run?.includes('npm run build')),
      'e2e-shard darf den Static Export nicht neu bauen'
    ).toBe(false);
    const downloadStep = shardSteps.find((step) => step.uses?.startsWith('actions/download-artifact@'));
    expect(downloadStep?.with?.name).toBe(exportUpload?.with?.name);
    expect(downloadStep?.with?.path).toBe('./out');

    const cacheStep = shardSteps.find(
      (step) => step.uses?.startsWith('actions/cache@') && step.with?.path === '~/.cache/ms-playwright'
    );
    expect(cacheStep, 'e2e-shard muss ~/.cache/ms-playwright cachen').toBeDefined();
    expect(shardSteps.some((step) => step.run?.includes('npx playwright install-deps chromium'))).toBe(true);

    const testStep = shardSteps.find((step) => step.run?.includes('npx playwright test'));
    expect(testStep?.run).toContain('--shard=${{ matrix.shard }}/4');

    const reportUpload = shardSteps.find((step) => step.uses?.startsWith('actions/upload-artifact@'));
    expect(reportUpload?.with?.name).toBe('playwright-report-shard-${{ matrix.shard }}');

    // Aggregator behält den Branch-Protection-Namen und scheitert, wenn ein Shard nicht grün war.
    expect(aggregator.name).toBe('End-to-End (Playwright)');
    expect(needsOf(aggregator)).toContain('e2e-shard');
    expect(aggregator.if).toBe('always()');
    const aggregatorSteps = aggregator.steps ?? [];
    const checkStep = aggregatorSteps.find(
      (step) =>
        step.env?.SHARD_RESULT?.includes('needs.e2e-shard.result') ||
        step.run?.includes('needs.e2e-shard.result')
    );
    expect(checkStep, 'e2e-Aggregator muss needs.e2e-shard.result prüfen').toBeDefined();
    expect(checkStep?.run).toContain('exit 1');
  });

  it('alle E2E-Gate-Jobs bleiben echte, nicht abgefangene CI-Ergebnisse', () => {
    const { build, shard, aggregator, reporting } = gateJobs();
    expect(build['continue-on-error'], 'Job e2e-build darf Fehler nicht abfangen').toBeFalsy();
    expect(shard['continue-on-error'], 'Job e2e-shard darf Fehler nicht abfangen').toBeFalsy();
    expect(aggregator['continue-on-error'], 'Job e2e darf Fehler nicht abfangen').toBeFalsy();
    expect(reporting['continue-on-error'], 'Job visual darf Fehler nicht abfangen').toBeFalsy();
  });

  it('Pixel- und Lighthouse-Befunde werden nur ihrem fehlgeschlagenen Schritt zugeordnet', () => {
    const { reporting } = gateJobs();
    const steps = reporting.steps ?? [];
    const pixel = steps.find((step) => step.id === 'pixel');
    const lighthouse = steps.find((step) => step.id === 'lighthouse');
    const pixelReport = steps.find((step) => step.name === 'Pixel-Befund melden');
    const lighthouseReport = steps.find((step) => step.name === 'Lighthouse-Befund melden');

    expect(pixel).toBeDefined();
    expect(lighthouse).toBeDefined();
    expect(pixelReport?.if).toContain("steps.pixel.outcome == 'failure'");
    expect(lighthouseReport?.if).toContain("steps.lighthouse.outcome == 'failure'");
    expect(pixelReport?.if).not.toContain('steps.lighthouse');
    expect(lighthouseReport?.if).not.toContain('steps.pixel');
  });
});
