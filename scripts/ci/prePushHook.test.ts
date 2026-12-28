import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Review-Fund6: Der Pre-Push-Hook behauptete „exakt dasselbe Gate wie die
 * CI", lief aber ohne `routing:audit` und `perf:edge-routing` — zwei
 * blockierende Schritte in quality.yml. Lokal grün, CI rot. Dieser Wächter
 * hält Hook und Workflow zusammen: Jedes harte Routing-Gate der CI muss im
 * Hook stehen, und der Hook darf die Parität nicht anders behaupten, als er
 * sie einlöst.
 *
 * Zusätzlich sichern diese Tests den nativen `pre-commit`-Hook, das
 * Fail-Fast-Verhalten bei Node.js < 22 im `pre-push`-Hook sowie die
 * fehlertransparente Hook-Installation über `scripts/git-hooks/install-hooks.mjs`.
 */

const REPO_ROOT = resolve(__dirname, '..', '..');
const prePushPath = resolve(REPO_ROOT, 'scripts/git-hooks/pre-push');
const preCommitPath = resolve(REPO_ROOT, 'scripts/git-hooks/pre-commit');
const installHooksPath = resolve(REPO_ROOT, 'scripts/git-hooks/install-hooks.mjs');
const hook = readFileSync(prePushPath, 'utf8');
const quality = readFileSync(resolve(REPO_ROOT, '.github/workflows/quality.yml'), 'utf8');
const pkg = JSON.parse(readFileSync(resolve(REPO_ROOT, 'package.json'), 'utf8')) as {
  scripts?: Record<string, string>;
};

/** Schritte, die in quality.yml blockierend laufen und lokal nicht fehlen dürfen. */
const SHARED_GATES = ['routing:audit', 'perf:edge-routing'] as const;

describe('Pre-Push-Hook und Quality Gate', () => {
  for (const gate of SHARED_GATES) {
    it(`führt \`npm run ${gate}\` aus — dasselbe Gate wie quality.yml`, () => {
      expect(hook).toContain(`run ${gate}`);
      expect(quality).toContain(`npm run ${gate}`);
    });
  }

  it('prüft eingecheckte LLMs-Artefakte schreibfrei über `npm run check` (`seo:llms:check`)', () => {
    expect(pkg.scripts?.['seo:llms:check']).toBe('tsx scripts/seo/generateLlms.ts --check');
    expect(pkg.scripts?.check).toContain('npm run seo:llms:check');
    expect(hook).toContain('run check');
  });

  it('behauptet keine unzutreffende CI-Parität (CI prüft zusätzlich Build/E2E/M-13)', () => {
    expect(hook).not.toContain('exakt dasselbe Gate wie die CI');
  });

  it('bricht beim ersten Fehlschlag ab — kein stiller Weiterlauf, kein „|| true“', () => {
    expect(hook).toContain('set -eu');
    expect(hook).not.toContain('|| true');
  });

  it('erzwingt Node.js 22+ ohne permissiven Typecheck-only-Fallback', () => {
    expect(hook).toContain('node scripts/check-node-version.mjs');
    expect(hook).toContain('.nvmrc');
    expect(hook).toContain('exit 1');
    expect(hook).not.toContain('Lokale Prüfung eingeschränkt');
    expect(hook).not.toContain('Führe nur den Typecheck aus');
    expect(hook).not.toContain('run typecheck');
  });
});

describe('Pre-Commit-Hook', () => {
  it('existiert, ist ausführbar und nutzt set -eu ohne „|| true“', () => {
    expect(existsSync(preCommitPath)).toBe(true);
    const mode = statSync(preCommitPath).mode;
    expect(mode & 0o111).not.toBe(0);

    const preCommit = readFileSync(preCommitPath, 'utf8');
    expect(preCommit).toContain('set -eu');
    expect(preCommit).not.toContain('|| true');
  });

  it('prüft Node.js 22+ und validiert gestagte Dateien mit Prettier, ESLint und Typecheck', () => {
    const preCommit = readFileSync(preCommitPath, 'utf8');
    expect(preCommit).toContain('node scripts/check-node-version.mjs');
    expect(preCommit).toContain('git diff --cached --name-only --diff-filter=ACMR');
    expect(preCommit).toContain('prettier --check --ignore-unknown');
    expect(preCommit).toContain('eslint --no-warn-ignored');
    expect(preCommit).toContain('run typecheck');
  });
});

describe('Hook-Installation (postinstall)', () => {
  it('ruft in package.json `scripts/git-hooks/install-hooks.mjs` mit Existenzprüfung statt stummem catch-Block auf', () => {
    expect(existsSync(installHooksPath)).toBe(true);
    expect(pkg.scripts?.postinstall).toContain('scripts/git-hooks/install-hooks.mjs');
    expect(pkg.scripts?.postinstall).toContain('existsSync');
    expect(pkg.scripts?.postinstall).not.toContain('catch');
  });

  it('bricht in isolierten Sandboxes ohne scripts/git-hooks/install-hooks.mjs (z. B. ci:verify-lockfile-gate) nicht ab', () => {
    const emptyDir = mkdtempSync(join(tmpdir(), 'postinstall-sandbox-test-'));
    try {
      const result = spawnSync(pkg.scripts?.postinstall ?? '', {
        cwd: emptyDir,
        shell: true,
        encoding: 'utf8',
      });
      expect(result.status).toBe(0);
      expect(result.stderr).toBe('');
    } finally {
      rmSync(emptyDir, { recursive: true, force: true });
    }
  });

  it('überspringt die Einrichtung unter CI=true still mit Exit 0', () => {
    const result = spawnSync(process.execPath, [installHooksPath], {
      cwd: REPO_ROOT,
      env: { ...process.env, CI: 'true' },
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
  });

  it('loggt eine sichtbare Warnung auf stderr, wenn git config lokal fehlschlägt', () => {
    const fakeBinDir = mkdtempSync(join(tmpdir(), 'install-hooks-test-'));
    try {
      const result = spawnSync(process.execPath, [installHooksPath], {
        cwd: REPO_ROOT,
        env: {
          ...process.env,
          CI: '',
          PATH: fakeBinDir,
        },
        encoding: 'utf8',
      });
      expect(result.status).toBe(0);
      expect(result.stderr).toContain('core.hooksPath');
      expect(result.stderr).toContain('scripts/git-hooks');
    } finally {
      rmSync(fakeBinDir, { recursive: true, force: true });
    }
  });
});
