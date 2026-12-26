import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { generateLlmsFullTxt, generateLlmsTxt } from '../../lib/seo/llms';
import { checkLlmsArtifacts, runGenerateLlms } from './generateLlms';

const tempDirs: string[] = [];

function createTempDir(prefix: string = 'generate-llms-test-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('scripts/seo/generateLlms --check', () => {
  it('besteht bei übereinstimmenden llms.txt und llms-full.txt und ignoriert fehlende/zusätzliche Build-Artefakte', () => {
    const dir = createTempDir();
    writeFileSync(join(dir, 'llms.txt'), generateLlmsTxt(), 'utf8');
    writeFileSync(join(dir, 'llms-full.txt'), generateLlmsFullTxt(), 'utf8');
    // Ignorierte Build-Artefakte wie rss.xml oder *.md dürfen --check nicht beeinflussen.
    writeFileSync(join(dir, 'rss.xml'), 'stale-untracked-rss', 'utf8');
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
    expect(err.join('')).toBe('');
    expect(existsSync(join(dir, '.well-known'))).toBe(false);
    expect(readFileSync(join(dir, 'rss.xml'), 'utf8')).toBe('stale-untracked-rss');
  });

  it('meldet bei CRLF-Zeilenenden auf der Platte keinen Fehlalarm', () => {
    const dir = createTempDir();
    const crlfIndex = generateLlmsTxt().replace(/\n/g, '\r\n');
    const crlfFull = generateLlmsFullTxt().replace(/\n/g, '\r\n');
    writeFileSync(join(dir, 'llms.txt'), crlfIndex, 'utf8');
    writeFileSync(join(dir, 'llms-full.txt'), crlfFull, 'utf8');

    const check = checkLlmsArtifacts(dir);
    expect(check).toEqual({ ok: true, issues: [] });
  });

  it('bricht mit Exit 1 bei Abweichung ab, verweist auf `npm run seo:llms` und lässt die Platte unverändert', () => {
    const dir = createTempDir();
    const driftedIndex = `${generateLlmsTxt()}\n<!-- drift -->\n`;
    const validFull = generateLlmsFullTxt();
    writeFileSync(join(dir, 'llms.txt'), driftedIndex, 'utf8');
    writeFileSync(join(dir, 'llms-full.txt'), validFull, 'utf8');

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
    expect(readdirSync(dir).sort()).toEqual(['llms-full.txt', 'llms.txt']);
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
    expect(err.join('')).toContain('npm run seo:llms');
    // Kein mkdirSync im --check-Modus.
    expect(existsSync(missingDir)).toBe(false);
  });

  it('erkennt eine einzelne fehlende Datei (llms-full.txt) ohne die Platte zu verändern', () => {
    const dir = createTempDir();
    const validIndex = generateLlmsTxt();
    writeFileSync(join(dir, 'llms.txt'), validIndex, 'utf8');

    const check = checkLlmsArtifacts(dir);
    expect(check.ok).toBe(false);
    expect(check.issues).toEqual([{ path: join(dir, 'llms-full.txt'), reason: 'missing' }]);
    expect(existsSync(join(dir, 'llms-full.txt'))).toBe(false);
  });
});
