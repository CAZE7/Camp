import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type LockedPackage = { version?: string };
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as {
  packages: Record<string, LockedPackage>;
};

/** Versionsratchet für bestätigte Advisories; kein Exploit-/Penetrationstest. */
function requireFixedVersion(name: string, minimumByMajor: Record<number, [number, number]>) {
  const entries = Object.entries(lock.packages).filter(
    ([path]) => path.endsWith(`/node_modules/${name}`) || path === `node_modules/${name}`
  );
  expect(entries.length, `${name} muss im reproduzierbaren Lockfile vorkommen`).toBeGreaterThan(0);
  for (const [path, pkg] of entries) {
    expect(pkg.version, path).toMatch(/^\d+\.\d+\.\d+$/);
    const [major, minor, patch] = pkg.version!.split('.').map(Number) as [number, number, number];
    const minimum = minimumByMajor[major];
    expect(minimum, `${path}@${pkg.version}: nicht geprüfte Hauptversion`).toBeDefined();
    expect(
      minor > minimum![0] || (minor === minimum![0] && patch >= minimum![1]),
      `${path}@${pkg.version}: verwundbare Version`
    ).toBe(true);
  }
}

describe('R-029 — verwundbare transitive Abhängigkeiten nicht erneut einführen', () => {
  it('Undici enthält die TLS-/DoS-Fixes in beiden installierten Hauptlinien (GHSA-2m5v-pch6-74hx u. a.)', () => {
    requireFixedVersion('undici', { 6: [29, 1], 8: [12, 2] });
  });

  it('Minimatch enthält den Amplification-Fix auch in der Lint-Toolchain (GHSA-g3hv-75wg-m249)', () => {
    requireFixedVersion('minimatch', { 11: [0, 1] });
  });

  it('Zod enthält den Ressourcenverbrauch-Fix (GHSA-mrhx-c7xc-m3w5)', () => {
    requireFixedVersion('zod', { 4: [6, 6] });
  });
});
