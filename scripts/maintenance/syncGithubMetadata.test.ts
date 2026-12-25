import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  buildGhRepoEditArgs,
  formatDryRunPreview,
  parseCliArgs,
  readPackageGithubMetadata,
} from './syncGithubMetadata';

describe('syncGithubMetadata', () => {
  it('standardmäßig ist --dry-run aktiv; --execute aktiviert die Ausführung', () => {
    expect(parseCliArgs([])).toEqual({ execute: false });
    expect(parseCliArgs(['--dry-run'])).toEqual({ execute: false });
    expect(parseCliArgs(['--execute'])).toEqual({ execute: true });
    expect(parseCliArgs(['--repo', 'CAZE7/Camp'])).toEqual({ execute: false, repoOverride: 'CAZE7/Camp' });
    expect(() => parseCliArgs(['--dry-run', '--execute'])).toThrow(/schließen sich gegenseitig aus/);
    expect(() => parseCliArgs(['--unknown'])).toThrow(/Unbekannte Option/);
  });

  it('liest description, homepage und alle 7 keywords aus package.json für CAZE7/Camp', () => {
    const repoRoot = resolve(__dirname, '..', '..');
    const metadata = readPackageGithubMetadata(join(repoRoot, 'package.json'));

    expect(metadata.repo).toBe('CAZE7/Camp');
    expect(metadata.description).toBe(
      '12V-Planer: Kostenloser Schaltplan- und Elektrik-Planer für den Camper-Ausbau (12v-planer.de)'
    );
    expect(metadata.homepage).toBe('https://12v-planer.de/');
    expect(metadata.topics).toEqual([
      '12v-planer',
      'camper-elektrik',
      'wohnmobil',
      'vanlife',
      'schaltplan',
      'vde',
      'nextjs',
    ]);
  });

  it('erzeugt die vollständige gh-repo-edit-Argumentliste und eine lesbare Dry-Run-Vorschau', () => {
    const repoRoot = resolve(__dirname, '..', '..');
    const metadata = readPackageGithubMetadata(join(repoRoot, 'package.json'));

    const args = buildGhRepoEditArgs(metadata);
    expect(args.slice(0, 7)).toEqual([
      'repo',
      'edit',
      'CAZE7/Camp',
      '--description',
      metadata.description,
      '--homepage',
      'https://12v-planer.de/',
    ]);
    for (const topic of metadata.topics) {
      const idx = args.indexOf(topic);
      expect(idx).toBeGreaterThan(6);
      expect(args[idx - 1]).toBe('--add-topic');
    }

    const preview = formatDryRunPreview(metadata);
    expect(preview).toContain('DRY-RUN');
    expect(preview).toContain('CAZE7/Camp');
    expect(preview).toContain(metadata.description);
    expect(preview).toContain('https://12v-planer.de/');
    expect(preview).toContain('Topics (7)');
    for (const topic of metadata.topics) {
      expect(preview).toContain(topic);
    }
  });
});
