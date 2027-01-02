import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';

import { REQUIRED_STATUS_CHECK_CONTEXTS } from '../maintenance/syncMainRuleset';

/**
 * Statische Prüfung der GitHub-Actions-Workflows (AGENTS.md K6).
 *
 * Diese Tests ersetzen keinen echten CI-Lauf, halten aber die Eigenschaften
 * fest, die das Qualitäts-Gate ausmachen. Fällt eine davon weg, schlägt der
 * Test fehl, statt dass ein ungeprüfter Deploy durchrutscht.
 */

const WORKFLOW_DIR = join(process.cwd(), '.github', 'workflows');
const DOCS_WORKFLOW_DIR = join(process.cwd(), 'docs', 'ci', 'workflows');

type Step = {
  id?: string;
  name?: string;
  if?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  'continue-on-error'?: boolean;
};

type Job = {
  if?: string;
  name?: string;
  uses?: string;
  with?: Record<string, unknown>;
  needs?: string | string[];
  permissions?: Record<string, string> | string;
  outputs?: Record<string, string>;
  steps?: Step[];
  'runs-on'?: string;
  'timeout-minutes'?: number;
  strategy?: {
    'fail-fast'?: boolean;
    matrix?: Record<string, unknown>;
  };
  environment?: unknown;
};

type Workflow = {
  name?: string;
  on?: Record<string, unknown>;
  concurrency?: Record<string, unknown>;
  permissions?: Record<string, string> | string;
  jobs: Record<string, Job>;
};

function readWorkflow(file: string, dir: string = WORKFLOW_DIR): Workflow {
  const raw = readFileSync(join(dir, file), 'utf8');
  const parsed = load(raw);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error(`${file} ist kein gültiges YAML-Objekt`);
  }
  return parsed as Workflow;
}

function rawWorkflow(file: string, dir: string = WORKFLOW_DIR): string {
  return readFileSync(join(dir, file), 'utf8');
}

/**
 * Wie `rawWorkflow`, aber ohne reine Kommentarzeilen. Verbots-Regeln dürfen
 * nicht an einem Kommentar scheitern, der genau erklärt, warum es die Regel
 * gibt ("kein Fallback auf npm install").
 */
function rawWorkflowCode(file: string, dir: string = WORKFLOW_DIR): string {
  return rawWorkflow(file, dir)
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');
}

function allSteps(workflow: Workflow): Step[] {
  return Object.values(workflow.jobs).flatMap((job) => job.steps ?? []);
}

function needsOf(job: Job): string[] {
  if (!job.needs) return [];
  return Array.isArray(job.needs) ? job.needs : [job.needs];
}

// Die Verzeichnisliste statt einer Handliste: eine neue Workflow-Datei kann
// sich so nicht den Prüfungen unten entziehen (Pinning, npm ci, .nvmrc,
// persist-credentials, Minimalrechte).
const WORKFLOW_FILES = readdirSync(WORKFLOW_DIR)
  .filter((file) => file.endsWith('.yml'))
  .sort();

describe('GitHub-Actions-Workflows', () => {
  it('alle Workflow-Dateien sind syntaktisch gültiges YAML mit jobs', () => {
    for (const file of WORKFLOW_FILES) {
      expect(existsSync(join(WORKFLOW_DIR, file)), `${file} fehlt in .github/workflows`).toBe(true);
      expect(existsSync(join(DOCS_WORKFLOW_DIR, file)), `${file} fehlt in docs/ci/workflows`).toBe(true);
      const workflow = readWorkflow(file);
      expect(workflow.jobs, `${file} hat keine Jobs`).toBeTruthy();
      expect(Object.keys(workflow.jobs).length).toBeGreaterThan(0);
    }
  });

  it('docs/ci/workflows ist ein bytegenauer Spiegel aller aktiven Workflows', () => {
    for (const file of WORKFLOW_FILES) {
      const active = rawWorkflow(file, WORKFLOW_DIR);
      const docCopy = rawWorkflow(file, DOCS_WORKFLOW_DIR);
      expect(docCopy, `${file} in docs/ci/workflows weicht von .github/workflows ab`).toBe(active);
    }
  });

  it('M-13 Routing-Verifikation läuft auf PRs und im Main-Deploy', () => {
    const quality = readWorkflow('quality.yml');
    const m13 = allSteps(quality).find((step) => step.name === 'M-13 Produktivrouter-Verifikation');
    expect(m13).toBeDefined();
    expect(m13?.if).toBeUndefined();
    expect(m13?.run).toBe('npm run ci:verify-routing');
  });

  it('quality.yml blockiert npm-Advisories ab high', () => {
    const quality = readWorkflow('quality.yml');
    const runs = allSteps(quality).map((step) => step.run ?? '');
    expect(runs.some((run) => run.includes('npm audit --audit-level=high'))).toBe(true);
  });

  it('package.json pinnt lighthouse als devDependency und lighthouseGate.ts hat keinen npx-Fallback', () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
      devDependencies?: Record<string, string>;
    };
    const version = pkg.devDependencies?.lighthouse;
    expect(version, 'lighthouse fehlt in devDependencies').toBeDefined();
    expect(version, 'lighthouse muss exakt gepinnt sein (ohne ^/~/*)').toMatch(/^\d+\.\d+\.\d+$/);

    const gateSource = readFileSync(join(process.cwd(), 'scripts', 'ci', 'lighthouseGate.ts'), 'utf8');
    expect(gateSource, 'lighthouseGate.ts darf keinen npx -y Fallback enthalten').not.toMatch(/npx\s+-y/);
    expect(gateSource, 'lighthouseGate.ts darf npx nicht als Fallback spawnen').not.toMatch(/\bnpx\b/);
  });

  it('kein Workflow enthält verbotene Lockfile-Manipulationen', () => {
    for (const file of WORKFLOW_FILES) {
      const raw = rawWorkflowCode(file);
      expect(raw, `${file} löscht das Lockfile`).not.toMatch(/rm\s+(-\w+\s+)*package-lock\.json/);
      expect(raw, `${file} fällt auf npm install zurück`).not.toMatch(/npm\s+install\b/);
    }
  });

  it('jeder Install-Schritt verwendet npm ci', () => {
    for (const file of WORKFLOW_FILES) {
      const workflow = readWorkflow(file);
      const installSteps = allSteps(workflow).filter((step) => step.run?.includes('npm '));
      for (const step of installSteps) {
        const run = step.run ?? '';
        if (!run.includes('npm ci')) continue;
        expect(run, `${file}: npm ci mit Fallback`).not.toMatch(/\|\|/);
      }
    }
  });

  it('kein Workflow installiert Python-Pakete unpinned oder ohne Hash-Prüfung per pip', () => {
    const PIP_INSTALL_RE = /(?:(?:^|[\s"'/;])pip3?(?:["'])?|\s-m\s+pip)\s+install\b/;
    for (const file of WORKFLOW_FILES) {
      const workflow = readWorkflow(file);
      for (const step of allSteps(workflow)) {
        const run = step.run ?? '';
        const codeLines = run
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line.length > 0 && !line.startsWith('#'));
        for (const line of codeLines) {
          if (!PIP_INSTALL_RE.test(line)) continue;
          expect(line, `${file}: pip install ohne -r/--requirement Lockfile`).toMatch(
            /(?:-r|--requirement)\s+\S+/
          );
          expect(line, `${file}: pip install ohne --require-hashes`).toMatch(/--require-hashes\b/);
          expect(line, `${file}: pip install ohne --no-deps`).toMatch(/--no-deps\b/);
          expect(line, `${file}: pip install mit Fallback`).not.toMatch(/\|\|/);
        }
      }
    }
  });

  it('quality.yml installiert Pin-Abhängigkeiten hash-gesperrt aus scripts/design/requirements-pins.txt mit Pip-Cache', () => {
    const workflow = readWorkflow('quality.yml');
    const qualitySteps = workflow.jobs.quality?.steps ?? [];

    const pythonVersionIndex = qualitySteps.findIndex((step) => step.id === 'python-version');
    expect(
      pythonVersionIndex,
      'python-version-Schritt für Pip-Cache fehlt in quality.yml'
    ).toBeGreaterThanOrEqual(0);
    expect(qualitySteps[pythonVersionIndex]?.run).toContain('GITHUB_OUTPUT');

    const pipCacheIndex = qualitySteps.findIndex(
      (step) => step.uses?.startsWith('actions/cache@') && step.with?.['path'] === '~/.cache/pip'
    );
    expect(pipCacheIndex, 'actions/cache-Schritt für ~/.cache/pip fehlt in quality.yml').toBeGreaterThan(
      pythonVersionIndex
    );
    const pipCacheKey = qualitySteps[pipCacheIndex]?.with?.['key'];
    expect(typeof pipCacheKey).toBe('string');
    expect(pipCacheKey).toContain('runner.os');
    expect(pipCacheKey).toContain('steps.python-version.outputs.version');
    expect(pipCacheKey).toContain("hashFiles('scripts/design/requirements-pins.txt')");

    const pinsCheckIndex = qualitySteps.findIndex((step) => step.run?.includes('npm run design:pins:check'));
    expect(pinsCheckIndex, 'Pin-Check-Schritt muss nach dem Pip-Cache laufen').toBeGreaterThan(pipCacheIndex);
    const pinsRun = qualitySteps[pinsCheckIndex]?.run ?? '';
    expect(pinsRun).toContain('--require-hashes');
    expect(pinsRun).toContain('--no-deps');
    expect(pinsRun).toContain('-r scripts/design/requirements-pins.txt');
    expect(qualitySteps[pinsCheckIndex]?.['continue-on-error']).not.toBe(true);
  });

  it('scripts/design/requirements-pins.txt pinnt alle Pin-Pakete exakt per == und --hash=sha256', () => {
    const reqPath = join(process.cwd(), 'scripts', 'design', 'requirements-pins.txt');
    expect(existsSync(reqPath), 'scripts/design/requirements-pins.txt fehlt').toBe(true);
    const raw = readFileSync(reqPath, 'utf8');

    const entries: string[] = [];
    let current = '';
    for (const rawLine of raw.split('\n')) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) {
        if (current) {
          entries.push(current.trim());
          current = '';
        }
        continue;
      }
      if (trimmed.endsWith('\\')) {
        current += `${trimmed.slice(0, -1).trim()} `;
      } else {
        current += trimmed;
        entries.push(current.trim());
        current = '';
      }
    }
    if (current.trim()) entries.push(current.trim());

    expect(entries.length).toBeGreaterThanOrEqual(3);

    const pinnedPackages = new Set<string>();
    const EXACT_PIN_RE = /^([A-Za-z0-9._-]+)==[A-Za-z0-9._+-]+$/;
    const SHA256_HASH_RE = /^--hash=sha256:[0-9a-f]{64}$/;

    for (const entry of entries) {
      const tokens = entry.split(/\s+/);
      const spec = tokens[0] ?? '';
      const specMatch = EXACT_PIN_RE.exec(spec);
      expect(
        specMatch,
        `Ungepinnter oder ungültiger Eintrag in requirements-pins.txt: "${spec}"`
      ).not.toBeNull();
      pinnedPackages.add(specMatch![1]!.toLowerCase());

      const hashTokens = tokens.slice(1);
      expect(hashTokens.length, `Fehlender SHA-256-Hash für "${spec}"`).toBeGreaterThan(0);
      for (const token of hashTokens) {
        expect(token, `Ungültiges Hash-Token für "${spec}": "${token}"`).toMatch(SHA256_HASH_RE);
      }
    }

    for (const requiredPkg of ['pillow', 'fonttools', 'brotli']) {
      expect(
        pinnedPackages.has(requiredPkg),
        `Pflichtpaket "${requiredPkg}" fehlt in requirements-pins.txt`
      ).toBe(true);
    }
  });

  it('.github/dependabot.yml überwacht Python-Abhängigkeiten unter /scripts/design', () => {
    const dependabotPath = join(process.cwd(), '.github', 'dependabot.yml');
    const parsed = load(readFileSync(dependabotPath, 'utf8')) as {
      version?: number;
      updates?: Array<{
        'package-ecosystem'?: string;
        directory?: string;
        schedule?: { interval?: string };
        labels?: string[];
      }>;
    };
    expect(parsed.version).toBe(2);
    const pipEntry = parsed.updates?.find(
      (update) => update['package-ecosystem'] === 'pip' && update.directory === '/scripts/design'
    );
    expect(pipEntry, 'pip-Eintrag für /scripts/design fehlt in .github/dependabot.yml').toBeDefined();
    expect(['weekly', 'monthly']).toContain(pipEntry?.schedule?.interval);
    expect(pipEntry?.labels).toContain('dependencies');
    expect(pipEntry?.labels).toContain('python');
  });

  it('Node-Version kommt überall aus .nvmrc', () => {
    const nvmrc = readFileSync(join(process.cwd(), '.nvmrc'), 'utf8').trim();
    expect(nvmrc).toMatch(/^\d+/);

    for (const file of WORKFLOW_FILES) {
      const workflow = readWorkflow(file);
      const setupSteps = allSteps(workflow).filter((step) => step.uses?.startsWith('actions/setup-node'));
      for (const step of setupSteps) {
        expect(step.with?.['node-version-file'], `${file}: setup-node ohne node-version-file`).toBe('.nvmrc');
        expect(step.with?.['node-version'], `${file}: hartkodierte Node-Version`).toBeUndefined();
      }
    }
  });

  it('quality.yml prüft Lint, Format, Typecheck, Tests (mit Coverage), Perf-Gate, Build und LLMs-Sync', () => {
    const workflow = readWorkflow('quality.yml');
    const steps = allSteps(workflow);
    const runs = steps.map((step) => step.run ?? '');
    expect(runs.some((run) => run.includes('npm run lint'))).toBe(true);
    expect(runs.some((run) => run.includes('npm run format:check'))).toBe(true);
    expect(runs.some((run) => run.includes('npm run typecheck'))).toBe(true);
    expect(runs.some((run) => run.trim() === 'npm run test:coverage')).toBe(true);
    expect(runs.some((run) => run.includes('npm run perf:edge-routing'))).toBe(true);
    expect(runs.some((run) => run.includes('npm run build'))).toBe(true);
    expect(runs.some((run) => run.includes('npm ci'))).toBe(true);
    const qualitySteps = workflow.jobs.quality?.steps ?? [];
    const llmsCheckIndex = qualitySteps.findIndex((step) => step.run?.trim() === 'npm run seo:llms:check');
    const buildIndex = qualitySteps.findIndex((step) => step.run?.trim() === 'npm run build');
    expect(
      llmsCheckIndex,
      'LLMs-Sync-Schritt (`npm run seo:llms:check`) fehlt in quality.yml'
    ).toBeGreaterThanOrEqual(0);
    expect(
      buildIndex,
      '`npm run seo:llms:check` muss vor `npm run build` laufen, da der Build `public/llms*.txt` überschreibt'
    ).toBeGreaterThan(llmsCheckIndex);
    expect(qualitySteps[llmsCheckIndex]?.['continue-on-error']).not.toBe(true);
    const pinsCheckIndex = qualitySteps.findIndex((step) => step.run?.includes('npm run design:pins:check'));
    expect(
      pinsCheckIndex,
      'Pinterest-Pin-Sync-Schritt (`npm run design:pins:check`) fehlt in quality.yml'
    ).toBeGreaterThanOrEqual(0);
    expect(qualitySteps[pinsCheckIndex]?.['continue-on-error']).not.toBe(true);
    const batchCheckIndex = qualitySteps.findIndex(
      (step) => step.run?.trim() === 'npm run pinterest:generate-batch -- --check'
    );
    expect(
      batchCheckIndex,
      'Pinterest-Batch-Sync-Schritt (`npm run pinterest:generate-batch -- --check`) fehlt in quality.yml'
    ).toBe(pinsCheckIndex + 1);
    expect(qualitySteps[batchCheckIndex]?.['continue-on-error']).not.toBe(true);
    const revisionCheckIndex = qualitySteps.findIndex((step) =>
      step.run?.includes('npm run seo:revision:check')
    );
    expect(
      revisionCheckIndex,
      'contentRevision-Freshness-Schritt (`npm run seo:revision:check`) fehlt in quality.yml'
    ).toBeGreaterThanOrEqual(0);
    expect(qualitySteps[revisionCheckIndex]?.if).toContain("github.event_name == 'pull_request'");
    expect(qualitySteps[revisionCheckIndex]?.if).toContain("github.event_name == 'merge_group'");
    expect(qualitySteps[revisionCheckIndex]?.['continue-on-error']).not.toBe(true);
    const qualityCheckout = qualitySteps.find((step) => step.uses?.startsWith('actions/checkout@'));
    expect(
      qualityCheckout?.with?.['fetch-depth'],
      'quality-Job braucht fetch-depth: 0 für den Git-Diff-Freshness-Check'
    ).toBe(0);
  });

  it('quality.yml ist als wiederverwendbarer Workflow aufrufbar', () => {
    const workflow = readWorkflow('quality.yml');
    expect(workflow.on).toHaveProperty('workflow_call');
  });

  it('ci.yml und deploy.yml nutzen denselben Quality Gate', () => {
    for (const file of ['ci.yml', 'deploy.yml']) {
      const workflow = readWorkflow(file);
      const usesQuality = Object.values(workflow.jobs).some((job) =>
        job.uses?.includes('.github/workflows/quality.yml')
      );
      expect(usesQuality, `${file} ruft quality.yml nicht auf`).toBe(true);
    }
  });

  it('run-visual ist in quality.yml standardmäßig aktiv, in ci.yml nicht deaktiviert und in deploy.yml deaktiviert', () => {
    const quality = readWorkflow('quality.yml');
    const workflowCall = quality.on?.workflow_call as
      { inputs?: Record<string, { type?: string; required?: boolean; default?: unknown }> } | undefined;
    const runVisualInput = workflowCall?.inputs?.['run-visual'];

    expect(runVisualInput).toBeDefined();
    expect(runVisualInput?.type).toBe('boolean');
    expect(runVisualInput?.required).toBe(false);
    expect(runVisualInput?.default).toBe(true);

    expect(quality.jobs.visual?.if).toBe('${{ inputs.run-visual }}');
    for (const [jobId, job] of Object.entries(quality.jobs)) {
      if (jobId === 'visual') continue;
      expect(job.if ?? '', `Job ${jobId} darf nicht durch run-visual gegatet werden`).not.toContain(
        'run-visual'
      );
    }
    for (const jobId of ['quality', 'workflow-lint', 'requirements-matrix-check', 'e2e-build', 'e2e-shard']) {
      expect(quality.jobs[jobId]?.if, `Job ${jobId} darf kein if-Gate tragen`).toBeUndefined();
    }

    const ci = readWorkflow('ci.yml');
    const ciQualityJob = Object.values(ci.jobs).find((job) =>
      job.uses?.includes('.github/workflows/quality.yml')
    );
    expect(ciQualityJob).toBeDefined();
    expect(ciQualityJob?.with?.['run-visual']).not.toBe(false);

    const deploy = readWorkflow('deploy.yml');
    const deployQualityJob = Object.values(deploy.jobs).find((job) =>
      job.uses?.includes('.github/workflows/quality.yml')
    );
    expect(deployQualityJob).toBeDefined();
    expect(deployQualityJob?.with?.['run-visual']).toBe(false);
  });

  it('ci.yml triggert auf PRs, merge_group und workflow_dispatch ohne push-Doppelläufe (D07)', () => {
    const workflow = readWorkflow('ci.yml');
    expect(workflow.on).toHaveProperty('pull_request');
    expect(workflow.on).toHaveProperty('merge_group');
    expect(workflow.on).toHaveProperty('workflow_dispatch');
    expect(workflow.on).not.toHaveProperty('push');
  });

  it('routing-diagnostic.yml unterstützt merge_group inkl. Browser-Verifikation', () => {
    const workflow = readWorkflow('routing-diagnostic.yml');
    expect(workflow.on).toHaveProperty('pull_request');
    expect(workflow.on).toHaveProperty('merge_group');

    const steps = allSteps(workflow);
    for (const expectedCommand of ['npm run build', 'npx playwright install', 'npm run ci:verify-routing']) {
      const step = steps.find((candidate) => candidate.run?.includes(expectedCommand));
      expect(step, `Schritt mit "${expectedCommand}" fehlt in routing-diagnostic.yml`).toBeDefined();
      expect(
        step?.if,
        `Schritt "${step?.name ?? expectedCommand}" muss auf pull_request und merge_group laufen`
      ).toContain("github.event_name == 'pull_request'");
      expect(
        step?.if,
        `Schritt "${step?.name ?? expectedCommand}" muss auf pull_request und merge_group laufen`
      ).toContain("github.event_name == 'merge_group'");
    }
  });

  it('auto-merge-stitch.yml nutzt --squash passend zur Merge-Queue-Konfiguration', () => {
    const workflow = readWorkflow('auto-merge-stitch.yml');
    const runs = allSteps(workflow).map((step) => step.run ?? '');
    expect(runs.some((run) => /gh pr merge\b[^\n]*--auto\b[^\n]*--squash\b/.test(run))).toBe(true);
  });

  it('quality.yml/requirements-matrix-check schützt github.event.pull_request für merge_group-Läufe', () => {
    const quality = readWorkflow('quality.yml');
    const matrixJob = quality.jobs['requirements-matrix-check'];
    expect(matrixJob, 'requirements-matrix-check fehlt in quality.yml').toBeDefined();

    const steps = matrixJob?.steps ?? [];
    const baselineStep = steps.find((step) => step.id === 'matrix-baseline');
    expect(baselineStep, 'matrix-baseline-Schritt fehlt in requirements-matrix-check').toBeDefined();
    expect(baselineStep?.if).toBe("github.event_name == 'pull_request'");

    for (const step of steps) {
      if (step.id === 'matrix-baseline') continue;
      const serialized = JSON.stringify(step);
      expect(
        serialized,
        `Schritt "${step.name ?? ''}" darf außerhalb von pull_request nicht auf github.event.pull_request zugreifen`
      ).not.toContain('github.event.pull_request');
    }
  });

  it('Deploy hängt transitiv am Quality Gate', () => {
    const workflow = readWorkflow('deploy.yml');
    const qualityJobId = Object.entries(workflow.jobs).find(([, job]) =>
      job.uses?.includes('quality.yml')
    )?.[0];
    expect(qualityJobId).toBeDefined();

    // Transitive Hülle der needs-Kette ab dem Deploy-Job bilden.
    const reachable = new Set<string>();
    const queue = needsOf(workflow.jobs.deploy!);
    while (queue.length > 0) {
      const current = queue.shift() as string;
      if (reachable.has(current)) continue;
      reachable.add(current);
      queue.push(...needsOf(workflow.jobs[current] ?? {}));
    }
    expect(reachable.has(qualityJobId as string)).toBe(true);
  });

  it('Deploy hat keinen Notausgang, der Tests überspringt', () => {
    const raw = rawWorkflowCode('deploy.yml');
    expect(raw).not.toMatch(/skip_tests/);
    // `if: always()` würde Jobs auch nach rotem Gate starten.
    expect(raw).not.toMatch(/always\(\)/);
    // continue-on-error nur am IndexNow-Ping: ein abgelehnter Ping darf den
    // bereits erfolgreichen Deploy nicht rot färben. Jeder andere Schritt
    // bleibt hart.
    const lines = raw.split('\n');
    const hits = lines
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => /continue-on-error:\s*true/.test(line));
    expect(hits).toHaveLength(1);
    const window = lines.slice(Math.max(0, hits[0]!.index - 12), hits[0]!.index + 1).join('\n');
    expect(window).toContain('name: IndexNow');
  });

  it('baselines.yml scheitert fail-fast, prüft Snapshots und lädt Artefakte strikt hoch', () => {
    const raw = rawWorkflowCode('baselines.yml');
    expect(raw, 'baselines.yml darf keine Fehler mit continue-on-error: true maskieren').not.toMatch(
      /continue-on-error:\s*true/
    );

    const workflow = readWorkflow('baselines.yml');
    const steps = allSteps(workflow);
    for (const step of steps) {
      expect(
        step['continue-on-error'],
        `baselines.yml: Schritt "${step.name ?? ''}" darf continue-on-error nicht setzen`
      ).not.toBe(true);
    }

    const hashStep = steps.find((step) => step.name === 'Baseline-Hash protokollieren');
    expect(hashStep, 'Baseline-Hash-Schritt fehlt in baselines.yml').toBeDefined();
    expect(hashStep?.if, 'Baseline-Hash darf nicht mit if: always() laufen').toBeUndefined();

    const verifyIndex = steps.findIndex(
      (step) =>
        step.run?.includes('tests/e2e/visual.spec.ts-snapshots') &&
        step.run?.includes('tests/e2e/visual-de-pixel.spec.ts-snapshots') &&
        step.run?.includes('*.png') &&
        step.run?.includes('exit 1')
    );
    const uploadIndex = steps.findIndex((step) => step.uses?.startsWith('actions/upload-artifact@'));
    expect(verifyIndex, 'Snapshot-Prüfschritt vor dem Upload fehlt in baselines.yml').toBeGreaterThanOrEqual(
      0
    );
    expect(uploadIndex, 'actions/upload-artifact fehlt in baselines.yml').toBeGreaterThan(verifyIndex);

    const uploadStep = steps[uploadIndex]!;
    expect(
      uploadStep.if,
      'actions/upload-artifact in baselines.yml darf kein if: always() setzen'
    ).toBeUndefined();
    expect(uploadStep.with?.['if-no-files-found']).toBe('error');

    const summaryStep = steps.find((step) => step.name === 'Befund zusammenfassen');
    expect(summaryStep, 'Befund-Zusammenfassung fehlt in baselines.yml').toBeDefined();
    expect(summaryStep?.if).toBe('always()');
  });

  it('Deploy triggert per Push auf den Ziel-Default-Branch `main`', () => {
    const workflow = readWorkflow('deploy.yml');
    const push = (workflow.on as { push?: { branches?: string[]; 'branches-ignore'?: string[] } }).push;
    // Actions kann in `branches` keine Ausdrücke auswerten — die Liste muss
    // dem Default-Branch des Repos entsprechen und bei einem Wechsel des
    // Default-Branches manuell mitziehen (Kommentar in deploy.yml).
    // `branches-ignore` hat zuvor auf 100+ Agent-/Dependabot-Branches Runs
    // erzeugt, in denen alle Jobs übersprungen wurden (Skipped-Rauschen).
    // `main` ist der Zielstand: Der Trigger zeigt vor der tatsächlichen
    // Umstellung des Default-Branches auf `main`; bis dahin meldet der
    // Wächter `ci:verify-deploy-trigger` die Abweichung (beabsichtigt).
    // Reihenfolge der Umstellung: docs/default-branch-auf-main-umstellen.md
    expect(push?.branches, 'Push-Trigger muss exakt den Ziel-Default-Branch listen').toEqual(['main']);
    expect(
      push?.['branches-ignore'],
      'branches-ignore triggert auf jedem Agent-Branch (Skipped-Rauschen)'
    ).toBeUndefined();
    // Der Default-Branch-Schutz an den Jobs bleibt: er fängt u. a.
    // workflow_dispatch-Läufe von anderen Branches ab. `quality`, `build` und
    // `deploy` verlangen zusätzlich `needs.check-freshness.outputs.should_deploy == 'true'`.
    const defaultBranchGuard =
      "github.ref == format('refs/heads/{0}', github.event.repository.default_branch)";
    expect(workflow.jobs['check-freshness']?.if, 'check-freshness ohne Default-Branch-Schutz').toBe(
      defaultBranchGuard
    );
    for (const jobId of ['quality', 'build', 'deploy']) {
      expect(workflow.jobs[jobId]?.if, `${jobId} ohne Default-Branch- und Freshness-Schutz`).toBe(
        `${defaultBranchGuard} && needs.check-freshness.outputs.should_deploy == 'true'`
      );
    }
  });

  it('Deploy fängt Auto-Merges per workflow_run + schedule ab und prüft Aktualität read-only', () => {
    const workflow = readWorkflow('deploy.yml');
    const triggers = workflow.on as {
      workflow_run?: { workflows?: string[]; types?: string[]; branches?: string[] };
      schedule?: Array<{ cron?: string }>;
      workflow_dispatch?: unknown;
    };

    expect(triggers.workflow_run?.workflows).toEqual(['CI']);
    expect(triggers.workflow_run?.types).toEqual(['completed']);
    expect(triggers.workflow_run?.branches).toEqual(['main']);
    expect(triggers.schedule).toEqual([{ cron: '*/15 * * * *' }]);
    expect(workflow.on).toHaveProperty('workflow_dispatch');

    const freshnessJob = workflow.jobs['check-freshness'];
    expect(freshnessJob, 'check-freshness-Job fehlt in deploy.yml').toBeDefined();
    expect(freshnessJob?.['timeout-minutes']).toBe(5);
    expect(freshnessJob?.permissions).toEqual({
      contents: 'read',
      actions: 'read',
    });
    expect(freshnessJob?.outputs?.['should_deploy']).toBe('${{ steps.freshness.outputs.should_deploy }}');

    const freshnessStep = (freshnessJob?.steps ?? []).find((step) => step.id === 'freshness');
    expect(freshnessStep, 'freshness-Schritt fehlt in check-freshness').toBeDefined();
    expect(freshnessStep?.env).toEqual({
      EVENT_NAME: '${{ github.event_name }}',
      GITHUB_TOKEN: '${{ github.token }}',
      GITHUB_REPOSITORY: '${{ github.repository }}',
      DEFAULT_BRANCH: '${{ github.event.repository.default_branch }}',
    });
    const runScript = freshnessStep?.run ?? '';
    expect(runScript).toContain('set -euo pipefail');
    expect(runScript).toContain('workflow_dispatch');
    expect(runScript).toContain('commits/${DEFAULT_BRANCH}');
    expect(runScript).toContain('actions/workflows/deploy.yml/runs');
    expect(runScript).toContain('status=success');
    expect(runScript).toContain('should_deploy=true');
    expect(runScript).toContain('should_deploy=false');
    expect(runScript).not.toContain('${{');

    for (const jobId of ['quality', 'build', 'deploy']) {
      expect(needsOf(workflow.jobs[jobId]!), `${jobId} muss direkt von check-freshness abhängen`).toContain(
        'check-freshness'
      );
    }
  });

  it('Deploy enthält einen Post-Deploy Smoke-Check (HTTP 200) (D08)', () => {
    const workflow = readWorkflow('deploy.yml');
    const deploySteps = workflow.jobs.deploy?.steps ?? [];
    const smokeStep = deploySteps.find((step) => step.name?.includes('Smoke-Check'));
    expect(smokeStep, 'Smoke-Check-Schritt fehlt im deploy-Job').toBeDefined();
    expect(smokeStep?.run).toContain('curl');
    expect(smokeStep?.run).toContain('200');
  });

  it('Post-Deploy Smoke-Check prüft p:domain_verify im Live-HTML, wenn die Variable gesetzt ist', () => {
    const workflow = readWorkflow('deploy.yml');
    const deploySteps = workflow.jobs.deploy?.steps ?? [];
    const smokeStep = deploySteps.find((step) => step.name?.includes('Smoke-Check'));
    expect(smokeStep, 'Smoke-Check-Schritt fehlt im deploy-Job').toBeDefined();
    expect(smokeStep?.env?.['PINTEREST_DOMAIN_VERIFY']).toBe(
      '${{ vars.NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY }}'
    );
    expect(smokeStep?.run).toContain('p:domain_verify');
    expect(smokeStep?.run).toContain('PINTEREST_DOMAIN_VERIFY');
    expect(smokeStep?.run).not.toContain('${{');
  });

  it('laufende Produktiv-Deploys werden nie abgebrochen, neue Runs reihen sich ein', () => {
    const workflow = readWorkflow('deploy.yml');
    // Befund aus den echten Runs: mit cancel-in-progress: true in der
    // Default-Branch-Gruppe gingen am 31.08.2026 zwei Produktiv-Deploys
    // nach schnell aufeinanderfolgenden Merges verloren
    // (Runs 33373496497 / 33373509862: „Canceling since a higher priority
    // waiting request for pages exists“). Produktiv-Deploys dürfen nicht
    // canceln — Warteschlange statt Abbruch.
    expect(workflow.concurrency).toEqual({
      group: 'pages',
      'cancel-in-progress': false,
    });
  });

  it('Pages-Build läuft ohne Basis-Pfad — eigene Domain statt github.io/Camp', () => {
    // Regressionsschutz für den Canonical-Befund: Mit dem von configure-pages
    // gelieferten `/Camp` zeigten Canonical, Sitemap und Assets unter
    // 12v-planer.de ins Leere, und Google bekam zuvor die
    // github.io-Adresse als Original genannt.
    const workflow = readWorkflow('deploy.yml');
    const buildSteps = workflow.jobs.build?.steps ?? [];
    // configure-pages ist per SHA gepinnt — suche nach dem Action-Namen ohne Ref.
    const configurePages = buildSteps.find((step) => step.uses?.startsWith('actions/configure-pages@'));
    const staticBuild = buildSteps.find((step) => step.run?.trim() === 'npm run build');

    expect(configurePages?.id).toBe('pages');
    // Ohne `static_site_generator` patcht die Action next.config.mjs nicht.
    expect(configurePages?.with?.static_site_generator).toBeUndefined();
    expect(staticBuild?.with).toBeUndefined();
    expect(staticBuild?.env).toEqual({
      NEXT_PUBLIC_BASE_PATH: '',
      NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY: '${{ vars.NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY }}',
    });
    expect(readFileSync(join(process.cwd(), 'public', 'CNAME'), 'utf8').trim()).toBe('12v-planer.de');
  });

  it('basePath steht in Paarform — configure-pages ersetzt sonst den Schlüssel', () => {
    // Die Pipeline patcht die Next-Konfiguration über configure-pages
    // (`output`, `basePath`, `images.unoptimized`). Der Patch ersetzt den
    // Wertknoten der gefundenen Eigenschaft. In Kurzschreibweise (`basePath,`)
    // ist der Wertknoten der Schlüssel selbst: Es entstünde `"/Camp",` — eine
    // ungültige Datei, die den Build abbricht. Befund vom 2026-10-03.
    const config = readFileSync(join(process.cwd(), 'next.config.mjs'), 'utf8');
    expect(config).toMatch(/basePath:\s*\S/);
    expect(config).not.toMatch(/^\s*basePath,\s*$/m);
  });

  it('Next-Konfiguration liegt in einer Endung, die keine Schattenkopie provoziert', () => {
    // Die Action (und jede Nachahmung) erzeugt eine `next.config.js`, wenn
    // keine `.js`/`.cjs`/`.mjs`-Konfiguration existiert. Genau diese Kopie
    // verdrängt die eigene Konfiguration — deshalb darf es sie nicht geben.
    const configs = readdirSync(process.cwd()).filter((name) => name.startsWith('next.config.'));
    expect(configs).toHaveLength(1);
    expect(['.js', '.cjs', '.mjs'].some((extension) => configs[0]!.endsWith(extension))).toBe(true);
  });

  it('Berechtigungen sind minimal: Standard nur contents:read', () => {
    for (const file of WORKFLOW_FILES) {
      const workflow = readWorkflow(file);
      expect(workflow.permissions, `${file} ohne Top-Level-permissions`).toEqual({ contents: 'read' });
    }
  });

  it('Schreibrechte gibt es nur in der expliziten Job-Allowlist', () => {
    const ALLOWED_WRITE_SCOPES: Record<string, readonly string[]> = {
      // build-Job braucht pages:write (upload-pages-artifact) sowie
      // id-token:write + attestations:write für actions/attest-build-provenance.
      'deploy.yml/build': ['attestations', 'id-token', 'pages'],
      // deploy-Job braucht pages:write + id-token:write für actions/deploy-pages.
      'deploy.yml/deploy': ['id-token', 'pages'],
      // analyze-Job lädt SARIF-Ergebnisse nach GitHub Code Scanning hoch.
      'codeql.yml/analyze': ['security-events'],
    };

    for (const file of WORKFLOW_FILES) {
      const workflow = readWorkflow(file);
      if (typeof workflow.permissions === 'string') {
        expect(
          workflow.permissions,
          `${file} darf top-level keine String-Schreibrechte (${workflow.permissions}) setzen`
        ).not.toMatch(/write/i);
      }
      for (const [jobId, job] of Object.entries(workflow.jobs)) {
        const permissions = job.permissions;
        if (typeof permissions === 'string') {
          expect(
            permissions,
            `${file}/${jobId} darf keine String-Schreibrechte (${permissions}) setzen`
          ).not.toMatch(/write/i);
          continue;
        }
        if (typeof permissions !== 'object' || permissions === null) continue;
        const writeScopes = Object.entries(permissions)
          .filter(([, value]) => value === 'write')
          .map(([scope]) => scope)
          .sort();
        if (writeScopes.length === 0) continue;
        const key = `${file}/${jobId}`;
        const allowed = ALLOWED_WRITE_SCOPES[key];
        expect(allowed, `Job ${key} hat unerwartete Schreibrechte: ${writeScopes.join(', ')}`).toBeDefined();
        expect(writeScopes, `Job ${key} weicht von der Write-Permission-Allowlist ab`).toEqual(allowed);
      }
    }
  });

  it('Checkout speichert keine Credentials im Runner', () => {
    for (const file of WORKFLOW_FILES) {
      const workflow = readWorkflow(file);
      const checkouts = allSteps(workflow).filter((step) => step.uses?.startsWith('actions/checkout'));
      for (const step of checkouts) {
        expect(step.with?.['persist-credentials'], `${file}: Checkout ohne persist-credentials:false`).toBe(
          false
        );
      }
    }
  });

  it('id-token:write ist ausschließlich auf deploy.yml build/deploy und attestations:write nur auf deploy.yml build', () => {
    for (const file of WORKFLOW_FILES) {
      const workflow = readWorkflow(file);
      if (typeof workflow.permissions === 'string') {
        expect(
          workflow.permissions,
          `${file} darf top-level keine String-Schreibrechte (${workflow.permissions}) setzen`
        ).not.toMatch(/write/i);
      } else if (typeof workflow.permissions === 'object' && workflow.permissions !== null) {
        expect(
          workflow.permissions['id-token'],
          `${file} darf top-level kein id-token:write tragen`
        ).not.toBe('write');
        expect(
          workflow.permissions['attestations'],
          `${file} darf top-level kein attestations:write tragen`
        ).not.toBe('write');
      }
      for (const [jobId, job] of Object.entries(workflow.jobs)) {
        const permissions = job.permissions;
        if (typeof permissions === 'string') {
          expect(
            permissions,
            `${file}/${jobId} darf keine String-Schreibrechte (${permissions}) setzen`
          ).not.toMatch(/write/i);
          continue;
        }
        if (typeof permissions !== 'object' || permissions === null) continue;
        if (permissions['id-token'] === 'write') {
          expect(file, `${file}/${jobId} darf kein id-token:write tragen`).toBe('deploy.yml');
          expect(['build', 'deploy'], 'id-token:write darf nur auf build und deploy stehen').toContain(jobId);
        }
        if (permissions['attestations'] === 'write') {
          expect(file, `${file}/${jobId} darf kein attestations:write tragen`).toBe('deploy.yml');
          expect(jobId, 'attestations:write darf nur auf dem build-Job stehen').toBe('build');
        }
      }
    }
    const deployWorkflow = readWorkflow('deploy.yml');
    const buildPerms = deployWorkflow.jobs.build?.permissions as Record<string, string> | undefined;
    const deployPerms = deployWorkflow.jobs.deploy?.permissions as Record<string, string> | undefined;
    expect(buildPerms?.['attestations']).toBe('write');
    expect(buildPerms?.['id-token']).toBe('write');
    expect(deployPerms?.['id-token']).toBe('write');
    expect(deployPerms?.['attestations']).toBeUndefined();
  });

  it('Pages-Build erzeugt SHA-256-Manifest, signiert SLSA-Provenance und zeigt Digest im Deploy-Summary', () => {
    const SHA_RE = /^[0-9a-f]{40}$/;
    const workflow = readWorkflow('deploy.yml');
    const buildJob = workflow.jobs.build;
    const buildSteps = buildJob?.steps ?? [];

    const nojekyllIndex = buildSteps.findIndex((step) => step.run?.includes('./out/.nojekyll'));
    const removeMapsIndex = buildSteps.findIndex((step) => step.run?.includes('*.map'));
    const checksumIndex = buildSteps.findIndex(
      (step) => step.run?.includes('sha256sum') && step.run?.includes('LC_ALL=C')
    );
    const provenanceIndex = buildSteps.findIndex((step) =>
      step.uses?.startsWith('actions/attest-build-provenance@')
    );
    const uploadChecksumsIndex = buildSteps.findIndex(
      (step) => step.uses?.startsWith('actions/upload-artifact@') && step.with?.['name'] === 'pages-checksums'
    );
    const uploadPagesIndex = buildSteps.findIndex((step) =>
      step.uses?.startsWith('actions/upload-pages-artifact@')
    );

    expect(nojekyllIndex).toBeGreaterThanOrEqual(0);
    expect(removeMapsIndex).toBeGreaterThan(nojekyllIndex);
    expect(
      checksumIndex,
      'SHA-256-Manifest-Schritt fehlt nach .nojekyll/Source-Map-Bereinigung'
    ).toBeGreaterThan(removeMapsIndex);
    expect(
      provenanceIndex,
      'actions/attest-build-provenance fehlt vor upload-pages-artifact'
    ).toBeGreaterThan(checksumIndex);
    expect(provenanceIndex).toBeLessThan(uploadPagesIndex);
    expect(uploadChecksumsIndex, 'pages-checksums-Artefakt-Upload fehlt').toBeGreaterThan(checksumIndex);

    const checksumStep = buildSteps[checksumIndex]!;
    expect(checksumStep.run).toContain('sort');
    expect(checksumStep.run).toContain('RUNNER_TEMP');
    expect(checksumStep.run).not.toMatch(/>\s*"?\.\/out\//);

    const provenanceStep = buildSteps[provenanceIndex]!;
    const [, provenanceRef] = provenanceStep.uses!.split('@');
    expect(provenanceRef).toMatch(SHA_RE);
    expect(provenanceStep.with?.['subject-path']).toBeTruthy();

    const uploadChecksumsStep = buildSteps[uploadChecksumsIndex]!;
    const [, uploadRef] = uploadChecksumsStep.uses!.split('@');
    expect(uploadRef).toMatch(SHA_RE);
    expect(uploadChecksumsStep.with?.['name']).toBe('pages-checksums');
    expect(uploadChecksumsStep.with?.['name']).not.toBe('github-pages');

    expect(buildJob?.outputs?.['manifest_sha256']).toBeTruthy();
    expect(buildJob?.outputs?.['attestation_url']).toBeTruthy();

    const deploySteps = workflow.jobs.deploy?.steps ?? [];
    const summaryStep = deploySteps.find((step) => step.run?.includes('GITHUB_STEP_SUMMARY'));
    expect(summaryStep, 'Zusammenfassung im deploy-Job fehlt').toBeDefined();
    expect(summaryStep?.env?.['MANIFEST_SHA256']).toContain('needs.build.outputs.manifest_sha256');
    expect(summaryStep?.env?.['ATTESTATION_URL']).toContain('needs.build.outputs.attestation_url');
    expect(summaryStep?.run).toContain('MANIFEST_SHA256');
    expect(summaryStep?.run).toContain('ATTESTATION_URL');
    expect(summaryStep?.run).not.toContain('${{');
  });

  it('quality.yml prüft Workflows mit actionlint (inkl. shellcheck) und Shell-Skripte mit shellcheck', () => {
    const quality = readWorkflow('quality.yml');
    const lintJob = quality.jobs['workflow-lint'];
    expect(lintJob, 'quality.yml hat keinen workflow-lint-Job').toBeDefined();
    expect(lintJob?.if).toBeUndefined();
    expect(lintJob?.permissions).toEqual({ contents: 'read' });
    expect(lintJob?.['timeout-minutes']).toBeGreaterThan(0);

    const steps = lintJob?.steps ?? [];
    const actionlintStep = steps.find((step) => step.uses?.includes('actionlint@'));
    expect(actionlintStep, 'actionlint-Schritt fehlt in quality.yml/workflow-lint').toBeDefined();
    expect(actionlintStep?.with?.['shellcheck']).toBe(true);
    expect(actionlintStep?.with?.['fail-on-error']).not.toBe(false);
    expect(actionlintStep?.['continue-on-error']).not.toBe(true);

    const shellcheckStep = steps.find((step) => step.run?.includes('shellcheck'));
    expect(shellcheckStep, 'shellcheck-Schritt fehlt in quality.yml/workflow-lint').toBeDefined();
    expect(shellcheckStep?.run).toContain('scripts/git-hooks/pre-commit');
    expect(shellcheckStep?.run).toContain('scripts/git-hooks/pre-push');
    expect(shellcheckStep?.run).toContain('scripts/maintenance/cleanup-merged-branches.sh');
    expect(shellcheckStep?.['continue-on-error']).not.toBe(true);
  });

  it('codeql.yml scannt javascript-typescript und actions und beschränkt security-events:write auf analyze', () => {
    expect(WORKFLOW_FILES).toContain('codeql.yml');
    const codeql = readWorkflow('codeql.yml');

    expect(codeql.on).toHaveProperty('pull_request');
    expect(codeql.on).toHaveProperty('merge_group');
    expect(codeql.on).toHaveProperty('schedule');
    const push = (codeql.on as { push?: { branches?: string[] } }).push;
    expect(push?.branches).toEqual(['main']);
    expect(codeql.permissions).toEqual({ contents: 'read' });

    const analyzeJob = codeql.jobs['analyze'];
    expect(analyzeJob, 'codeql.yml hat keinen analyze-Job').toBeDefined();
    expect(analyzeJob?.['timeout-minutes']).toBeGreaterThan(0);
    expect(analyzeJob?.permissions).toEqual({
      actions: 'read',
      contents: 'read',
      'security-events': 'write',
    });

    const languages = analyzeJob?.strategy?.matrix?.['language'];
    expect(Array.isArray(languages)).toBe(true);
    expect(languages).toContain('javascript-typescript');
    expect(languages).toContain('actions');

    const analyzeSteps = analyzeJob?.steps ?? [];
    const initStep = analyzeSteps.find((step) => step.uses?.startsWith('github/codeql-action/init@'));
    const runAnalyzeStep = analyzeSteps.find((step) =>
      step.uses?.startsWith('github/codeql-action/analyze@')
    );
    expect(initStep, 'github/codeql-action/init fehlt in codeql.yml').toBeDefined();
    expect(runAnalyzeStep, 'github/codeql-action/analyze fehlt in codeql.yml').toBeDefined();
    for (const step of analyzeSteps) {
      expect(step['continue-on-error']).not.toBe(true);
    }

    for (const [jobId, job] of Object.entries(codeql.jobs)) {
      if (jobId === 'analyze') continue;
      const perms = typeof job.permissions === 'object' && job.permissions !== null ? job.permissions : {};
      expect(perms['security-events'], `codeql.yml/${jobId} darf kein security-events:write tragen`).not.toBe(
        'write'
      );
    }

    for (const file of WORKFLOW_FILES.filter((file) => file !== 'codeql.yml')) {
      const wf = readWorkflow(file);
      const topPerms = typeof wf.permissions === 'object' && wf.permissions !== null ? wf.permissions : {};
      expect(
        topPerms['security-events'],
        `${file} darf top-level kein security-events:write tragen`
      ).not.toBe('write');
      for (const [jobId, job] of Object.entries(wf.jobs)) {
        const jobPerms =
          typeof job.permissions === 'object' && job.permissions !== null ? job.permissions : {};
        expect(
          jobPerms['security-events'],
          `${file}/${jobId} darf kein security-events:write tragen`
        ).not.toBe('write');
      }
    }
  });

  it('alle Actions sind per Commit-SHA gepinnt (keine reinen Tag-Referenzen)', () => {
    // Nur Actions mit erhöhten Permissions (pages:write, id-token:write) auditieren.
    // SHA-Format: 40 Hex-Zeichen. Reine Tags wie "@v4" sind nicht erlaubt.
    const SHA_RE = /^[0-9a-f]{40}$/;
    for (const file of WORKFLOW_FILES) {
      const workflow = readWorkflow(file);
      const steps = allSteps(workflow);
      for (const step of steps) {
        if (!step.uses) continue;
        // Lokale Workflow-Referenzen (./.github/...) haben keine SHA-Pins.
        if (step.uses.startsWith('./')) continue;
        const [, ref] = step.uses.split('@');
        expect(ref, `${file}: Action "${step.uses}" ist nicht per SHA gepinnt`).toMatch(SHA_RE);
      }
    }
  });

  it('auto-merge-stitch.yml nutzt ein SHA-gepinntes GitHub-App-Token statt secrets.GITHUB_TOKEN', () => {
    expect(WORKFLOW_FILES).toContain('auto-merge-stitch.yml');
    const raw = rawWorkflowCode('auto-merge-stitch.yml');
    expect(raw, 'auto-merge-stitch.yml darf secrets.GITHUB_TOKEN nicht verwenden').not.toContain(
      'secrets.GITHUB_TOKEN'
    );

    const workflow = readWorkflow('auto-merge-stitch.yml');
    expect(workflow.permissions).toEqual({ contents: 'read' });

    const job = workflow.jobs['enable-auto-merge'];
    expect(job, 'enable-auto-merge-Job fehlt in auto-merge-stitch.yml').toBeDefined();
    expect(job?.['timeout-minutes']).toBeGreaterThan(0);
    expect(job?.permissions).toEqual({ contents: 'read' });

    const steps = job?.steps ?? [];
    expect(
      steps.some((step) => step.uses?.startsWith('actions/checkout')),
      'auto-merge-stitch.yml darf kein actions/checkout einführen'
    ).toBe(false);

    const configIndex = steps.findIndex(
      (step) =>
        step.env?.['AUTO_MERGE_APP_ID']?.includes('vars.AUTO_MERGE_APP_ID') &&
        step.env?.['AUTO_MERGE_APP_PRIVATE_KEY_SET']?.includes('secrets.AUTO_MERGE_APP_PRIVATE_KEY')
    );
    expect(configIndex, 'Konfigurations-Prüfschritt für App-ID und Private Key fehlt').toBeGreaterThanOrEqual(
      0
    );
    const configStep = steps[configIndex]!;
    expect(configStep.id).toBeTruthy();

    const tokenIndex = steps.findIndex((step) => step.uses?.startsWith('actions/create-github-app-token@'));
    expect(tokenIndex, 'actions/create-github-app-token-Schritt fehlt').toBeGreaterThan(configIndex);
    const tokenStep = steps[tokenIndex]!;
    const [, tokenRef] = tokenStep.uses!.split('@');
    expect(tokenRef).toMatch(/^[0-9a-f]{40}$/);
    expect(tokenStep.id).toBeTruthy();
    expect(tokenStep.if).toContain(`steps.${configStep.id}.outputs.`);
    expect(tokenStep.with?.['app-id']).toBe('${{ vars.AUTO_MERGE_APP_ID }}');
    expect(tokenStep.with?.['private-key']).toBe('${{ secrets.AUTO_MERGE_APP_PRIVATE_KEY }}');
    expect(tokenStep.with?.['permission-contents']).toBe('write');
    expect(tokenStep.with?.['permission-pull-requests']).toBe('write');

    const mergeIndex = steps.findIndex(
      (step) => step.run?.includes('gh pr merge') && step.run?.includes('--auto --squash --delete-branch')
    );
    expect(mergeIndex, 'gh pr merge-Schritt fehlt in auto-merge-stitch.yml').toBeGreaterThan(tokenIndex);
    const mergeStep = steps[mergeIndex]!;
    expect(mergeStep.if).toContain(`steps.${configStep.id}.outputs.`);
    const tokenEnvValue = mergeStep.env?.['GH_TOKEN'] ?? mergeStep.env?.['GITHUB_TOKEN'] ?? '';
    expect(tokenEnvValue).toBe(`\${{ steps.${tokenStep.id}.outputs.token }}`);
  });

  it('Jobs haben ein Zeitlimit, damit hängende Läufe nicht das Gate blockieren', () => {
    for (const file of WORKFLOW_FILES) {
      const workflow = readWorkflow(file);
      for (const [jobId, job] of Object.entries(workflow.jobs)) {
        if (job.uses) continue; // Reusable-Workflow-Aufruf erbt sein Limit.
        expect(job['timeout-minutes'], `${file}/${jobId} ohne timeout-minutes`).toBeGreaterThan(0);
      }
    }
  });

  it('auto-merge-stitch.yml serialisiert PR-Läufe per concurrency und maskiert keine gh-pr-merge-Fehler', () => {
    const workflow = readWorkflow('auto-merge-stitch.yml');
    expect(workflow.concurrency).toEqual({
      group: 'auto-merge-stitch-${{ github.event.pull_request.number }}',
      'cancel-in-progress': true,
    });

    const raw = rawWorkflowCode('auto-merge-stitch.yml');
    expect(raw, 'auto-merge-stitch.yml darf keine Fehler mit continue-on-error: true maskieren').not.toMatch(
      /continue-on-error:\s*true/
    );

    const steps = allSteps(workflow);
    for (const step of steps) {
      expect(
        step['continue-on-error'],
        `auto-merge-stitch.yml: Schritt "${step.name ?? ''}" darf continue-on-error nicht setzen`
      ).not.toBe(true);
    }

    const mergeStep = steps.find((step) => step.run?.includes('gh pr merge'));
    expect(mergeStep, 'gh pr merge-Schritt fehlt in auto-merge-stitch.yml').toBeDefined();
    const runScript = mergeStep?.run ?? '';
    expect(runScript).toContain('set -euo pipefail');
    expect(runScript, 'gh pr merge darf nicht per if-Bedingung maskiert werden').not.toMatch(
      /\bif\s+gh\s+pr\s+merge\b/
    );
    expect(runScript, 'gh pr merge darf keinen ||-Fallback enthalten').not.toMatch(
      /gh\s+pr\s+merge[^\n]*\|\|/
    );
  });

  it('REQUIRED_STATUS_CHECK_CONTEXTS deckt alle deterministischen blockierenden Jobs aus quality.yml und codeql.yml ab', () => {
    const ci = readWorkflow('ci.yml');
    const quality = readWorkflow('quality.yml');
    const codeql = readWorkflow('codeql.yml');

    expect(codeql.on).toHaveProperty('merge_group');

    const ciQualityJob = Object.values(ci.jobs).find((job) =>
      job.uses?.includes('.github/workflows/quality.yml')
    );
    expect(ciQualityJob?.name, 'ci.yml muss quality.yml mit einem Job-Namen aufrufen').toBeTruthy();
    const qualityPrefix = `${ciQualityJob!.name} / `;

    const blockingQualityJobIds = ['quality', 'workflow-lint', 'requirements-matrix-check', 'e2e'] as const;

    const expectedContexts: string[] = [];
    for (const jobId of blockingQualityJobIds) {
      const job = quality.jobs[jobId];
      expect(job, `Blockierender Job "${jobId}" fehlt in quality.yml`).toBeDefined();
      expect(job?.name, `Blockierender Job "${jobId}" hat keinen Namen in quality.yml`).toBeTruthy();
      if (jobId !== 'e2e') {
        expect(job?.if, `Blockierender Job "${jobId}" darf kein if-Gate tragen`).toBeUndefined();
      }
      expectedContexts.push(`${qualityPrefix}${job!.name}`);
    }

    const analyzeJob = codeql.jobs['analyze'];
    expect(analyzeJob?.name, 'codeql.yml/analyze hat keinen Namen').toBeTruthy();
    const languages = analyzeJob?.strategy?.matrix?.['language'];
    expect(Array.isArray(languages)).toBe(true);
    for (const language of languages as string[]) {
      const resolvedName = analyzeJob!.name!.replace('${{ matrix.language }}', language);
      expectedContexts.push(resolvedName);
    }

    for (const context of expectedContexts) {
      expect(
        REQUIRED_STATUS_CHECK_CONTEXTS,
        `REQUIRED_STATUS_CHECK_CONTEXTS fehlt blockierender Check "${context}"`
      ).toContain(context);
    }

    expect([...REQUIRED_STATUS_CHECK_CONTEXTS].sort()).toEqual([...expectedContexts].sort());

    const visualJob = quality.jobs['visual'];
    expect(visualJob?.name).toBeTruthy();
    expect(
      REQUIRED_STATUS_CHECK_CONTEXTS,
      'Visuelles Gate bleibt bewusst advisory (run-visual: false in deploy.yml, TEST-005)'
    ).not.toContain(`${qualityPrefix}${visualJob!.name}`);

    for (const context of REQUIRED_STATUS_CHECK_CONTEXTS) {
      expect(context, `Check "${context}" darf kein "CI / "-Präfix tragen`).not.toMatch(/^CI \/ /);
    }
  });
});
