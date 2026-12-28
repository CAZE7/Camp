import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { hydrateBeispielPage } from '../../components/seo/beispielAusVorlage';
import { PLANNER_TEMPLATES } from '../../lib/planner/templateCatalog';
import {
  generateLlmsFullTxt,
  generateLlmsTopicBundles,
  generateLlmsTxt,
  LLMS_TOPIC_BUNDLES,
  markdownPathForRoute,
} from '../../lib/seo/llms';
import { checkEmptyMarkdownTables, checkUnexpandedTemplateTokens } from './checks';
import { checkLlmsArtifacts, runGenerateLlms } from './generateLlms';

const tempDirs: string[] = [];

function createTempDir(prefix: string = 'generate-llms-test-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function seedCheckedInLlmsFiles(
  dir: string,
  transform: (content: string) => string = (value) => value
): void {
  writeFileSync(join(dir, 'llms.txt'), transform(generateLlmsTxt()), 'utf8');
  writeFileSync(
    join(dir, 'llms-full.txt'),
    transform(generateLlmsFullTxt(undefined, hydrateBeispielPage)),
    'utf8'
  );
  for (const bundle of generateLlmsTopicBundles(undefined, hydrateBeispielPage)) {
    writeFileSync(join(dir, bundle.fileName), transform(bundle.content), 'utf8');
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('scripts/seo/generateLlms --check', () => {
  it('besteht bei übereinstimmenden llms-Dateien und ignoriert fehlende/zusätzliche Build-Artefakte', () => {
    const dir = createTempDir();
    seedCheckedInLlmsFiles(dir);
    // Ignorierte Build-Artefakte wie rss.xml, pins/rss.xml oder *.md dürfen --check nicht beeinflussen.
    writeFileSync(join(dir, 'rss.xml'), 'stale-untracked-rss', 'utf8');
    mkdirSync(join(dir, 'pins'), { recursive: true });
    writeFileSync(join(dir, 'pins', 'rss.xml'), 'stale-untracked-pins-rss', 'utf8');
    writeFileSync(join(dir, 'extra.md'), '# untracked', 'utf8');

    const check = checkLlmsArtifacts(dir);
    expect(check).toEqual({ ok: true, issues: [] });

    const out: string[] = [];
    const err: string[] = [];
    const exitCode = runGenerateLlms(['--check'], {
      publicDir: dir,
      stdout: (msg) => out.push(msg),
      stderr: (msg) => err.push(msg),
    });

    expect(exitCode).toBe(0);
    expect(out.join('')).toContain('llms:check OK');
    for (const bundle of LLMS_TOPIC_BUNDLES) {
      expect(out.join('')).toContain(bundle.fileName);
    }
    expect(err.join('')).toBe('');
    expect(existsSync(join(dir, '.well-known'))).toBe(false);
    expect(readFileSync(join(dir, 'rss.xml'), 'utf8')).toBe('stale-untracked-rss');
    expect(readFileSync(join(dir, 'pins', 'rss.xml'), 'utf8')).toBe('stale-untracked-pins-rss');
  });

  it('meldet bei CRLF-Zeilenenden auf der Platte keinen Fehlalarm', () => {
    const dir = createTempDir();
    seedCheckedInLlmsFiles(dir, (value) => value.replace(/\n/g, '\r\n'));

    const check = checkLlmsArtifacts(dir);
    expect(check).toEqual({ ok: true, issues: [] });
  });

  it('bricht mit Exit 1 bei Abweichung ab, verweist auf `npm run seo:llms` und lässt die Platte unverändert', () => {
    const dir = createTempDir();
    seedCheckedInLlmsFiles(dir);
    const driftedIndex = `${generateLlmsTxt()}\n<!-- drift -->\n`;
    const validFull = generateLlmsFullTxt(undefined, hydrateBeispielPage);
    writeFileSync(join(dir, 'llms.txt'), driftedIndex, 'utf8');

    const out: string[] = [];
    const err: string[] = [];
    const exitCode = runGenerateLlms(['--check'], {
      publicDir: dir,
      stdout: (msg) => out.push(msg),
      stderr: (msg) => err.push(msg),
    });

    expect(exitCode).toBe(1);
    expect(out.join('')).toBe('');
    expect(err.join('')).toContain(join(dir, 'llms.txt'));
    expect(err.join('')).toContain('npm run seo:llms');
    // Schreibfrei: Dateien und Verzeichnisinhalt bleiben exakt unverändert.
    expect(readFileSync(join(dir, 'llms.txt'), 'utf8')).toBe(driftedIndex);
    expect(readFileSync(join(dir, 'llms-full.txt'), 'utf8')).toBe(validFull);
    expect(readdirSync(dir).sort()).toEqual(
      ['llms.txt', 'llms-full.txt', ...LLMS_TOPIC_BUNDLES.map((bundle) => bundle.fileName)].sort()
    );
  });

  it('behandelt fehlende Dateien und ein fehlendes Verzeichnis sauber mit Exit 1 statt ENOENT-Absturz', () => {
    const baseDir = createTempDir();
    const missingDir = join(baseDir, 'nonexistent-public');

    const out: string[] = [];
    const err: string[] = [];
    const exitCode = runGenerateLlms(['--check'], {
      publicDir: missingDir,
      stdout: (msg) => out.push(msg),
      stderr: (msg) => err.push(msg),
    });

    expect(exitCode).toBe(1);
    expect(out.join('')).toBe('');
    expect(err.join('')).toContain('llms.txt');
    expect(err.join('')).toContain('llms-full.txt');
    for (const bundle of LLMS_TOPIC_BUNDLES) {
      expect(err.join('')).toContain(bundle.fileName);
    }
    expect(err.join('')).toContain('npm run seo:llms');
    // Kein mkdirSync im --check-Modus.
    expect(existsSync(missingDir)).toBe(false);
  });

  it('erkennt eine einzelne fehlende Datei (llms-full.txt) ohne die Platte zu verändern', () => {
    const dir = createTempDir();
    seedCheckedInLlmsFiles(dir);
    rmSync(join(dir, 'llms-full.txt'));

    const check = checkLlmsArtifacts(dir);
    expect(check.ok).toBe(false);
    expect(check.issues).toEqual([{ path: join(dir, 'llms-full.txt'), reason: 'missing' }]);
    expect(existsSync(join(dir, 'llms-full.txt'))).toBe(false);
  });

  it('schreibt im Standardmodus alle llms-Dateien inkl. Themenpakete und protokolliert Byte-Größen', () => {
    const dir = createTempDir();
    const out: string[] = [];
    const exitCode = runGenerateLlms([], {
      publicDir: dir,
      stdout: (msg) => out.push(msg),
    });

    expect(exitCode).toBe(0);
    expect(checkLlmsArtifacts(dir)).toEqual({ ok: true, issues: [] });
    const log = out.join('');
    for (const bundle of LLMS_TOPIC_BUNDLES) {
      expect(existsSync(join(dir, bundle.fileName))).toBe(true);
      expect(log).toContain(bundle.fileName);
    }
    expect(existsSync(join(dir, 'pins', 'rss.xml'))).toBe(true);
    expect(log).toContain(join(dir, 'pins', 'rss.xml'));
    expect(readFileSync(join(dir, 'pins', 'rss.xml'), 'utf8')).toContain(
      'xmlns:media="http://search.yahoo.com/mrss/"'
    );

    const fullContent = readFileSync(join(dir, 'llms-full.txt'), 'utf8');
    const elektrikContent = readFileSync(join(dir, 'llms-elektrik.txt'), 'utf8');
    const beispieleContent = readFileSync(join(dir, 'llms-beispiele.txt'), 'utf8');
    expect(checkUnexpandedTemplateTokens(join(dir, 'llms-full.txt'), fullContent)).toEqual([]);
    expect(checkEmptyMarkdownTables(join(dir, 'llms-full.txt'), fullContent)).toEqual([]);
    expect(checkUnexpandedTemplateTokens(join(dir, 'llms-elektrik.txt'), elektrikContent)).toEqual([]);
    expect(checkEmptyMarkdownTables(join(dir, 'llms-elektrik.txt'), elektrikContent)).toEqual([]);
    expect(checkUnexpandedTemplateTokens(join(dir, 'llms-beispiele.txt'), beispieleContent)).toEqual([]);
    expect(checkEmptyMarkdownTables(join(dir, 'llms-beispiele.txt'), beispieleContent)).toEqual([]);

    for (const template of PLANNER_TEMPLATES) {
      expect(template.detailPath).toBeDefined();
      const mdPath = join(dir, markdownPathForRoute(template.detailPath!).replace(/^\/+/, ''));
      expect(existsSync(mdPath), mdPath).toBe(true);
      const mdContent = readFileSync(mdPath, 'utf8');
      expect(checkUnexpandedTemplateTokens(mdPath, mdContent)).toEqual([]);
      expect(checkEmptyMarkdownTables(mdPath, mdContent)).toEqual([]);
    }

    expect(
      checkUnexpandedTemplateTokens(
        'llms-beispiele.txt',
        `${beispieleContent}\nVerbrauch: {{tagesWh}} Wh`
      ).map((finding) => finding.rule)
    ).toEqual(['llms-platzhalter']);
    expect(
      checkEmptyMarkdownTables(
        'llms-beispiele.txt',
        `${beispieleContent}\n| Bauteil | Wert |\n| --- | --- |\n`
      ).map((finding) => finding.rule)
    ).toEqual(['markdown-tabelle-leer']);
  });
});
