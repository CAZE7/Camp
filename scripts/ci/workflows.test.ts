import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';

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
};

type Job = {
  if?: string;
  name?: string;
  uses?: string;
  needs?: string | string[];
  permissions?: Record<string, string> | string;
  steps?: Step[];
  'runs-on'?: string;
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
 * `quality.yml` hat eine absichtliche PR-only-Erweiterung, die nicht in
 * `docs/ci/workflows` gespiegelt wird. Normalisiert werden nur dieser Schritt
 * und die benachbarten Coverage-Kommentare zu seinen Testdateien; der übrige
 * Inhalt bleibt bytegenau mit der Dokumentationskopie vergleichbar.
 */
function normalizeWorkflowMirror(file: string, source: string): string {
  if (file !== 'quality.yml') return source;

  const lines = source.split('\n');
  const coverageStep = lines.findIndex(
    (line) => line.trim() === '- name: Unit- und Komponententests (mit Coverage-Gate für lib/**)'
  );
  if (coverageStep >= 0) {
    const coverageRun = lines.findIndex(
      (line, index) => index > coverageStep && line.trim() === 'run: npm run test:coverage'
    );
    if (coverageRun > coverageStep) {
      const executableLines = lines
        .slice(coverageStep + 1, coverageRun)
        .filter((line) => !line.trimStart().startsWith('#'));
      lines.splice(coverageStep + 1, coverageRun - coverageStep - 1, ...executableLines);
    }
  }

  const m13Step = lines.findIndex(
    (line) => line.trim() === '- name: M-13 Produktivrouter-Verifikation (PR-only)'
  );
  if (m13Step >= 0) {
    const m14Step = lines.findIndex(
      (line, index) => index > m13Step && line.trim() === '- name: M-14 Accessibility (axe a11y)'
    );
    if (m14Step < 0)
      throw new Error('M-13 benötigt für den Workflow-Abgleich einen nachfolgenden M-14-Schritt');
    let end = m14Step;
    while (end > m13Step && lines[end - 1]?.trim() !== '') end -= 1;
    lines.splice(m13Step, end - m13Step);
  }

  return lines.join('\n');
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

  it('docs/ci/workflows spiegelt aktive Workflows; M-13 ist eine PR-only Ausnahme', () => {
    for (const file of WORKFLOW_FILES) {
      const active = normalizeWorkflowMirror(file, rawWorkflow(file, WORKFLOW_DIR));
      const docCopy = normalizeWorkflowMirror(file, rawWorkflow(file, DOCS_WORKFLOW_DIR));
      expect(docCopy, `${file} in docs/ci/workflows weicht von .github/workflows ab`).toBe(active);
    }
  });

  it('Routing-Diagnostic vergleicht alle sechs eingefrorenen Pläne ohne Cache-/Schreibpfad', () => {
    const workflow = readWorkflow('routing-diagnostic.yml');
    const source = rawWorkflowCode('routing-diagnostic.yml');
    expect(workflow.jobs).not.toHaveProperty('update-golden-master');
    expect(source).not.toMatch(/git (push|commit)|continue-on-error:\s*true|actions\/cache@/);
    const job = workflow.jobs['regression-check'] as Job & { strategy?: { matrix?: { plan?: string[] } } };
    expect(job.strategy?.matrix?.plan).toEqual(['simple', 'camper', 'solar', 'inverter', 'acdc', 'complex']);
    const runs = (job.steps ?? []).map((step) => step.run ?? '').join('\n');
    for (const script of ['diagnostic:generate-golden-master', 'diagnostic:run']) {
      expect(runs).toContain(`npm run ${script} -- --plan=\"\${{ matrix.plan }}\"`);
    }
    expect(runs).toContain('npx tsx scripts/ci/diagnostic-regression-check.ts');
    expect(runs).toContain('git diff --exit-code -- knownPlans');
    expect(allSteps(workflow).find((step) => step.uses?.startsWith('actions/upload-artifact'))?.if).toBe(
      'always()'
    );
    for (const event of ['pull_request', 'push']) {
      const trigger = workflow.on?.[event] as { paths?: string[] };
      for (const path of [
        'scripts/ci/**',
        'scripts/goldenmaster/**',
        'knownPlans/**',
        'package-lock.json',
        '.github/workflows/routing-diagnostic.yml',
      ]) {
        expect(trigger.paths, `${event}: ${path}`).toContain(path);
      }
    }
  });

  it('M-13 Routing-Verifikation läuft nur auf Pull Requests', () => {
    const quality = readWorkflow('quality.yml');
    const m13 = allSteps(quality).find((step) => step.name === 'M-13 Produktivrouter-Verifikation (PR-only)');
    expect(m13?.if).toBe("github.event_name == 'pull_request'");
    expect(m13?.run).toBe('npm run ci:verify-routing');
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

  it('quality.yml prüft Lint, Format, Typecheck, Tests (mit Coverage), Perf-Gate und Build', () => {
    const workflow = readWorkflow('quality.yml');
    const runs = allSteps(workflow).map((step) => step.run ?? '');
    expect(runs.some((run) => run.includes('npm run lint'))).toBe(true);
    expect(runs.some((run) => run.includes('npm run format:check'))).toBe(true);
    expect(runs.some((run) => run.includes('npm run typecheck'))).toBe(true);
    expect(runs.some((run) => run.trim() === 'npm run test:coverage')).toBe(true);
    expect(runs.some((run) => run.includes('npm run perf:edge-routing'))).toBe(true);
    expect(runs.some((run) => run.includes('npm run build'))).toBe(true);
    expect(runs.some((run) => run.includes('npm ci'))).toBe(true);
  });

  it('Lighthouse nutzt denselben gepinnten Browser wie E2E und bewahrt Rohberichte auf', () => {
    const steps = allSteps(readWorkflow('quality.yml'));
    const lighthouse = steps.find((step) => step.name === 'Lighthouse-Budget (M11-5, Berichtsgate)');
    expect(lighthouse?.run).toContain("require('playwright').chromium.executablePath()");
    expect(lighthouse?.run).toContain('CHROME_PATH=');
    const evidence = steps.find((step) => step.name === 'Diff-Artefakt für die Bewertung');
    expect(evidence?.if).toBe('always()');
    expect(evidence?.with?.path).toContain('test-results');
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

  it('ci.yml triggert nur auf PRs und workflow_dispatch zur Vermeidung von Doppelläufen (D07)', () => {
    const workflow = readWorkflow('ci.yml');
    expect(workflow.on).toHaveProperty('pull_request');
    expect(workflow.on).toHaveProperty('workflow_dispatch');
    expect(workflow.on).not.toHaveProperty('push');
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
    expect(raw).not.toMatch(/continue-on-error:\s*true/);
    // `if: always()` würde Jobs auch nach rotem Gate starten.
    expect(raw).not.toMatch(/always\(\)/);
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
    // workflow_dispatch-Läufe von anderen Branches ab.
    for (const jobId of ['quality', 'build', 'deploy']) {
      expect(workflow.jobs[jobId]?.if, `${jobId} ohne Default-Branch-Schutz`).toBe(
        "github.ref == format('refs/heads/{0}', github.event.repository.default_branch)"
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

  it('Schreibrechte gibt es nur in den Pages-Jobs', () => {
    const workflow = readWorkflow('deploy.yml');
    for (const [jobId, job] of Object.entries(workflow.jobs)) {
      const permissions = job.permissions;
      if (typeof permissions !== 'object' || permissions === null) continue;
      const writeScopes = Object.entries(permissions)
        .filter(([, value]) => value === 'write')
        .map(([scope]) => scope);
      if (writeScopes.length === 0) continue;
      expect(['build', 'deploy'], `Job ${jobId} hat unerwartete Schreibrechte`).toContain(jobId);
      if (jobId === 'build') {
        // build-Job braucht nur pages:write für upload-pages-artifact.
        // id-token:write ist bewusst NICHT gesetzt (Least-Privilege).
        expect(writeScopes.sort()).toEqual(['pages']);
      } else {
        expect(writeScopes.sort()).toEqual(['id-token', 'pages']);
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

  it('id-token:write ist ausschließlich auf dem deploy-Job (nicht build)', () => {
    const workflow = readWorkflow('deploy.yml');
    for (const [jobId, job] of Object.entries(workflow.jobs)) {
      if (job.uses) continue; // Reusable-Workflow-Aufruf: Permissions kommen vom Caller.
      const permissions = job.permissions;
      if (typeof permissions !== 'object' || permissions === null) continue;
      const hasIdToken = (permissions as Record<string, string>)['id-token'] === 'write';
      if (hasIdToken) {
        expect(jobId, 'id-token:write darf nur auf dem deploy-Job stehen').toBe('deploy');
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

  it('Jobs haben ein Zeitlimit, damit hängende Läufe nicht das Gate blockieren', () => {
    for (const file of ['quality.yml', 'deploy.yml']) {
      const workflow = readWorkflow(file);
      for (const [jobId, job] of Object.entries(workflow.jobs)) {
        if (job.uses) continue; // Reusable-Workflow-Aufruf erbt sein Limit.
        expect(
          (job as unknown as { 'timeout-minutes'?: number })['timeout-minutes'],
          `${file}/${jobId} ohne timeout-minutes`
        ).toBeGreaterThan(0);
      }
    }
  });
});
