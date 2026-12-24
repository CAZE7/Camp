#!/usr/bin/env node
/**
 * Konfiguriert `core.hooksPath` lokal auf `scripts/git-hooks`, damit
 * `pre-commit` und `pre-push` automatisch greifen.
 *
 * Überspringt still in CI-Umgebungen (`CI` gesetzt) oder außerhalb eines
 * Git-Checkouts (kein `.git`), damit `npm ci` in GitHub Actions und Containern
 * nie blockiert wird. Schlägt `git config` lokal fehl, wird eine sichtbare
 * Warnung auf stderr ausgegeben statt den Fehler stumm zu verschlucken.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ciEnv = process.env.CI?.trim().toLowerCase();
if (ciEnv && ciEnv !== '0' && ciEnv !== 'false') {
  process.exit(0);
}

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
if (!existsSync(join(repoRoot, '.git'))) {
  process.exit(0);
}

try {
  execFileSync('git', ['config', 'core.hooksPath', 'scripts/git-hooks'], {
    cwd: repoRoot,
    stdio: 'pipe',
  });
} catch (error) {
  const details =
    error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unbekannter Fehler';
  console.error(
    '⚠ [install-hooks] Konnte Git-Hooks nicht automatisch einrichten (git config core.hooksPath scripts/git-hooks).'
  );
  console.error(`  Ursache: ${details}`);
  console.error('  Bitte manuell ausführen: git config core.hooksPath scripts/git-hooks');
}
