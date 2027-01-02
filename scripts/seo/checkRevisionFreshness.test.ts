import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { STATIC_CONTENT_REVISIONS } from '../../lib/seo/staticRevisions';
import {
  checkRevisionFreshness,
  isNonEditorialChange,
  runCheckRevisionFreshness,
  STATIC_CONTENT_FILE_TO_ROUTE,
  STATIC_REVISIONS_FILE,
} from './checkRevisionFreshness';

const tempDirs: string[] = [];

function createTempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'revision-freshness-test-'));
  tempDirs.push(dir);
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@12v-planer.de'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test Author'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

function writeRepoFile(repoDir: string, relativePath: string, content: string): void {
  const fullPath = join(repoDir, relativePath);
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, content, 'utf8');
}

function commitAll(repoDir: string, message: string, isoDate: string): string {
  execFileSync('git', ['add', '-A'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', message], {
    cwd: repoDir,
    stdio: 'ignore',
    env: {
      ...process.env,
      GIT_AUTHOR_DATE: isoDate,
      GIT_COMMITTER_DATE: isoDate,
    },
  });
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoDir, encoding: 'utf8' }).trim();
}

function seedBaseRepo(repoDir: string): string {
  writeRepoFile(
    repoDir,
    'lib/seo/content/solar.ts',
    [
      "import type { ContentPage } from '../types';",
      '',
      'export const SOLAR_PAGE: ContentPage = {',
      "  path: '/camper-elektrik/solar/',",
      "  contentRevision: '2026-10',",
      "  h1: 'Solaranlage im Camper',",
      "  lead: 'Mehr Infos auf https://12v-planer.de/camper-elektrik/solar/',",
      '};',
      '',
    ].join('\n')
  );
  writeRepoFile(
    repoDir,
    'lib/seo/staticContent/home.ts',
    [
      "import type { StaticPageLlmsContent } from './index';",
      '',
      'export function homeLlmsContent(): StaticPageLlmsContent {',
      "  return { lead: 'Startseite Alt', sections: [] };",
      '}',
      '',
    ].join('\n')
  );
  writeRepoFile(
    repoDir,
    STATIC_REVISIONS_FILE,
    [
      'export const STATIC_CONTENT_REVISIONS = {',
      "  '/': '2026-11',",
      "  '/guides/': '2026-10',",
      "  '/impressum/': '2026-11',",
      '} as const;',
      '',
    ].join('\n')
  );
  return commitAll(repoDir, 'chore: seed base content', '2026-11-15T12:00:00Z');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('scripts/seo/checkRevisionFreshness', () => {
  it('deckt jede produktive Datei unter lib/seo/staticContent/ in STATIC_CONTENT_FILE_TO_ROUTE ab', () => {
    const staticFiles = readdirSync(join(process.cwd(), 'lib', 'seo', 'staticContent'))
      .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && name !== 'index.ts')
      .map((name) => `lib/seo/staticContent/${name}`)
      .sort();

    expect(Object.keys(STATIC_CONTENT_FILE_TO_ROUTE).sort()).toEqual(staticFiles);
    for (const route of Object.values(STATIC_CONTENT_FILE_TO_ROUTE)) {
      expect(STATIC_CONTENT_REVISIONS[route], `Unbekannter Routen-Schlüssel ${route}`).toBeDefined();
    }
  });

  it('meldet eine inhaltliche Änderung in lib/seo/content/*.ts ohne aktualisiertes contentRevision', () => {
    const repo = createTempRepo();
    const baseSha = seedBaseRepo(repo);

    writeRepoFile(
      repo,
      'lib/seo/content/solar.ts',
      [
        "import type { ContentPage } from '../types';",
        '',
        'export const SOLAR_PAGE: ContentPage = {',
        "  path: '/camper-elektrik/solar/',",
        "  contentRevision: '2026-10',",
        "  h1: 'Solaranlage im Camper (aktualisiert)',",
        "  lead: 'Mehr Infos auf https://12v-planer.de/camper-elektrik/solar/',",
        '};',
        '',
      ].join('\n')
    );
    commitAll(repo, 'content: update solar copy without revision bump', '2026-12-28T10:00:00Z');

    const out: string[] = [];
    const err: string[] = [];
    const exitCode = runCheckRevisionFreshness(['--base', baseSha], {
      cwd: repo,
      env: {},
      stdout: (msg) => out.push(msg),
      stderr: (msg) => err.push(msg),
    });

    expect(exitCode).toBe(1);
    expect(out.join('')).toBe('');
    const stderr = err.join('');
    expect(stderr).toContain('lib/seo/content/solar.ts');
    expect(stderr).toContain("'2026-10'");
    expect(stderr).toContain("'2026-12'");
    expect(stderr).toContain('YYYY-MM oder YYYY-MM-DD');
  });

  it('besteht, wenn lib/seo/content/*.ts contentRevision auf YYYY-MM oder YYYY-MM-DD aktualisiert', () => {
    const repo = createTempRepo();
    const baseSha = seedBaseRepo(repo);

    writeRepoFile(
      repo,
      'lib/seo/content/solar.ts',
      [
        "import type { ContentPage } from '../types';",
        '',
        'export const SOLAR_PAGE: ContentPage = {',
        "  path: '/camper-elektrik/solar/',",
        "  contentRevision: '2026-12-28',",
        "  h1: 'Solaranlage im Camper (aktualisiert)',",
        "  lead: 'Mehr Infos auf https://12v-planer.de/camper-elektrik/solar/',",
        '};',
        '',
      ].join('\n')
    );
    commitAll(repo, 'content: update solar copy and revision', '2026-12-28T10:00:00Z');

    const out: string[] = [];
    const err: string[] = [];
    const exitCode = runCheckRevisionFreshness(['--base', baseSha], {
      cwd: repo,
      env: {},
      stdout: (msg) => out.push(msg),
      stderr: (msg) => err.push(msg),
    });

    expect(exitCode).toBe(0);
    expect(err.join('')).toBe('');
    expect(out.join('')).toContain('revision:check OK');
  });

  it('meldet eine inhaltliche Änderung in lib/seo/staticContent/*.ts ohne Update in staticRevisions.ts', () => {
    const repo = createTempRepo();
    const baseSha = seedBaseRepo(repo);

    writeRepoFile(
      repo,
      'lib/seo/staticContent/home.ts',
      [
        "import type { StaticPageLlmsContent } from './index';",
        '',
        'export function homeLlmsContent(): StaticPageLlmsContent {',
        "  return { lead: 'Startseite Neu im Dezember', sections: [] };",
        '}',
        '',
      ].join('\n')
    );
    commitAll(repo, 'content: update home static copy', '2026-12-28T10:00:00Z');

    const result = checkRevisionFreshness({ cwd: repo, baseRef: baseSha });
    expect(result.ok).toBe(false);
    expect(result.issues).toEqual([
      {
        file: 'lib/seo/staticContent/home.ts',
        revisionSource: STATIC_REVISIONS_FILE,
        route: '/',
        currentRevision: '2026-11',
        expectedMinMonth: '2026-12',
        reason: 'stale',
      },
    ]);
  });

  it('besteht, wenn eine Änderung in lib/seo/staticContent/*.ts den Routen-Schlüssel in staticRevisions.ts aktualisiert', () => {
    const repo = createTempRepo();
    const baseSha = seedBaseRepo(repo);

    writeRepoFile(
      repo,
      'lib/seo/staticContent/home.ts',
      [
        "import type { StaticPageLlmsContent } from './index';",
        '',
        'export function homeLlmsContent(): StaticPageLlmsContent {',
        "  return { lead: 'Startseite Neu im Dezember', sections: [] };",
        '}',
        '',
      ].join('\n')
    );
    writeRepoFile(
      repo,
      STATIC_REVISIONS_FILE,
      [
        'export const STATIC_CONTENT_REVISIONS = {',
        "  '/': '2026-12',",
        "  '/guides/': '2026-10',",
        "  '/impressum/': '2026-11',",
        '} as const;',
        '',
      ].join('\n')
    );
    commitAll(repo, 'content: update home copy and static revision', '2026-12-28T10:00:00Z');

    const result = checkRevisionFreshness({ cwd: repo, baseRef: baseSha });
    expect(result.ok).toBe(true);
    expect(result.checkedFiles).toEqual(['lib/seo/staticContent/home.ts']);
    expect(result.issues).toEqual([]);
  });

  it('lässt reine Import-/Kommentar-/Whitespace-Refactors ohne künstlichen Datums-Bump durch', () => {
    const repo = createTempRepo();
    const baseSha = seedBaseRepo(repo);

    writeRepoFile(
      repo,
      'lib/seo/content/solar.ts',
      [
        '// Nur ein Refactor-Kommentar',
        "import type { ContentPage } from '../types';",
        "import type { RichText } from '../types';",
        '',
        'export const SOLAR_PAGE: ContentPage = {',
        "  path: '/camper-elektrik/solar/',",
        "  contentRevision: '2026-10',",
        "  h1: 'Solaranlage im Camper',",
        "  lead: 'Mehr Infos auf https://12v-planer.de/camper-elektrik/solar/',",
        '};',
        '',
      ].join('\n')
    );
    commitAll(repo, 'refactor: reformat imports and comments', '2026-12-28T10:00:00Z');

    const result = checkRevisionFreshness({ cwd: repo, baseRef: baseSha });
    expect(result.ok).toBe(true);
    expect(result.nonEditorialFiles).toEqual(['lib/seo/content/solar.ts']);
    expect(result.checkedFiles).toEqual([]);
    expect(result.issues).toEqual([]);

    // URL-Strings mit "//" bleiben substanziell und werden nicht als Kommentar verschluckt.
    expect(
      isNonEditorialChange(
        "const url = 'https://12v-planer.de/alt/';",
        "const url = 'https://12v-planer.de/neu/';"
      )
    ).toBe(false);
  });

  it('unterstützt expliziten Bypass über Commit-Marker, PR-Beschreibung oder --allow-non-editorial', () => {
    const repo = createTempRepo();
    const baseSha = seedBaseRepo(repo);

    writeRepoFile(
      repo,
      'lib/seo/content/solar.ts',
      [
        "import type { ContentPage } from '../types';",
        '',
        'export const SOLAR_PAGE: ContentPage = {',
        "  path: '/camper-elektrik/solar/',",
        "  contentRevision: '2026-10',",
        "  h1: 'Solaranlage im Camper (Typ-Refactor)',",
        "  lead: 'Mehr Infos auf https://12v-planer.de/camper-elektrik/solar/',",
        '};',
        '',
      ].join('\n')
    );
    commitAll(repo, 'refactor: type cleanup without editorial change', '2026-12-28T10:00:00Z');

    // PR-Body-Bypass
    const prBypassOut: string[] = [];
    expect(
      runCheckRevisionFreshness(['--base', baseSha], {
        cwd: repo,
        env: { PR_BODY: 'Reiner TypeScript-Refactor.\nSkip-Revision-Check: true' },
        stdout: (msg) => prBypassOut.push(msg),
      })
    ).toBe(0);
    expect(prBypassOut.join('')).toContain('Skip-Revision-Check: true');

    // CLI-Flag-Bypass
    expect(
      runCheckRevisionFreshness(['--base', baseSha, '--allow-non-editorial'], {
        cwd: repo,
        env: {},
        stdout: () => undefined,
      })
    ).toBe(0);

    // Commit-Message-Bypass
    writeRepoFile(
      repo,
      'lib/seo/content/solar.ts',
      [
        "import type { ContentPage } from '../types';",
        '',
        'export const SOLAR_PAGE: ContentPage = {',
        "  path: '/camper-elektrik/solar/',",
        "  contentRevision: '2026-10',",
        "  h1: 'Solaranlage im Camper (Typ-Refactor 2)',",
        "  lead: 'Mehr Infos auf https://12v-planer.de/camper-elektrik/solar/',",
        '};',
        '',
      ].join('\n')
    );
    commitAll(repo, 'refactor: follow-up [skip-revision-check]', '2026-12-28T11:00:00Z');

    const commitBypassResult = checkRevisionFreshness({ cwd: repo, baseRef: baseSha });
    expect(commitBypassResult.ok).toBe(true);
    expect(commitBypassResult.bypassed).toBe(true);
    expect(commitBypassResult.bypassReason).toBe('[skip-revision-check]');
  });

  it('meldet ungültige Datumsformate mit Hinweis auf YYYY-MM oder YYYY-MM-DD', () => {
    const repo = createTempRepo();
    const baseSha = seedBaseRepo(repo);

    writeRepoFile(
      repo,
      'lib/seo/content/solar.ts',
      [
        "import type { ContentPage } from '../types';",
        '',
        'export const SOLAR_PAGE: ContentPage = {',
        "  path: '/camper-elektrik/solar/',",
        "  contentRevision: '2026-13',",
        "  h1: 'Solaranlage im Camper',",
        "  lead: 'Mehr Infos auf https://12v-planer.de/camper-elektrik/solar/',",
        '};',
        '',
      ].join('\n')
    );
    commitAll(repo, 'content: invalid date format', '2026-12-28T10:00:00Z');

    const result = checkRevisionFreshness({ cwd: repo, baseRef: baseSha });
    expect(result.ok).toBe(false);
    expect(result.issues[0]?.reason).toBe('invalid');
  });
});
