import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Review-Fund6: Der Pre-Push-Hook behauptete „exakt dasselbe Gate wie die
 * CI", lief aber ohne `routing:audit` und `perf:edge-routing` — zwei
 * blockierende Schritte in quality.yml. Lokal grün, CI rot. Dieser Wächter
 * hält Hook und Workflow zusammen: Jedes harte Routing-Gate der CI muss im
 * Hook stehen, und der Hook darf die Parität nicht anders behaupten, als er
 * sie einlöst.
 */

const REPO_ROOT = resolve(__dirname, '..', '..');
const hook = readFileSync(resolve(REPO_ROOT, 'scripts/git-hooks/pre-push'), 'utf8');
const quality = readFileSync(resolve(REPO_ROOT, '.github/workflows/quality.yml'), 'utf8');

/** Schritte, die in quality.yml blockierend laufen und lokal nicht fehlen dürfen. */
const SHARED_GATES = ['routing:audit', 'perf:edge-routing'] as const;

describe('Pre-Push-Hook und Quality Gate', () => {
  for (const gate of SHARED_GATES) {
    it(`führt \`npm run ${gate}\` aus — dasselbe Gate wie quality.yml`, () => {
      expect(hook).toContain(`run ${gate}`);
      expect(quality).toContain(`npm run ${gate}`);
    });
  }

  it('behauptet keine unzutreffende CI-Parität (CI prüft zusätzlich Build/E2E/M-13)', () => {
    expect(hook).not.toContain('exakt dasselbe Gate wie die CI');
  });

  it('bricht beim ersten Fehlschlag ab — kein stiller Weiterlauf, kein „|| true“', () => {
    expect(hook).toContain('set -eu');
    expect(hook).not.toContain('|| true');
  });
});
