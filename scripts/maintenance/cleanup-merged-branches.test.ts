import { describe, expect, it } from 'vitest';

import { parseDefaultBranch, runCleanup, selectDeletable } from './cleanup-merged-branches.mjs';

/**
 * Review-Fund3: Der Vorgänger löschte nach einer statischen Liste, die beim
 * Lesen veraltete, und meldete Erfolg bei fehlschlagenden Pushes. Geprüft wird
 * hier die Verifikationslogik, die den Lauf aktuell hält: Default-Branch aus
 * der Remote-Antwort (nie hartkodiert) und Auswahl ausschließlich aus den
 * GEMERGTEN refs — plus ehrliche Exit-Codes.
 */
describe('parseDefaultBranch (ls-remote --symref)', () => {
  it('liest den Default-Branch aus der symref-Antwort', () => {
    expect(parseDefaultBranch('ref: refs/heads/main\tHEAD\nabc123\tHEAD\n')).toBe('main');
  });

  it('versteht auch ungewöhnliche Branch-Namen', () => {
    expect(parseDefaultBranch('ref: refs/heads/release/2026-12\tHEAD\n')).toBe('release/2026-12');
  });

  it('liefert null ohne symref-Zeile (nie einen geratenen Wert)', () => {
    expect(parseDefaultBranch('abc123\tHEAD\n')).toBeNull();
    expect(parseDefaultBranch('')).toBeNull();
  });
});

describe('selectDeletable (Kandidaten aus --merged-refs)', () => {
  const refs = [
    'origin/main',
    'origin/HEAD',
    'origin/feat/merged-1',
    'origin/fix/merged-2',
    'origin/dependabot/npm_and_yarn/x',
    '',
    'refs/heads/irgendwas',
  ];

  it('nimmt gemergte Branches, ohne Default-Branch und HEAD-Alias', () => {
    expect(selectDeletable(refs, 'main')).toEqual([
      'dependabot/npm_and_yarn/x',
      'feat/merged-1',
      'fix/merged-2',
    ]);
  });

  it('schützt einen anders benannten Default-Branch', () => {
    expect(selectDeletable(['origin/main', 'origin/trunk'], 'trunk')).toEqual(['main']);
  });

  it('liefert ohne Kandidaten eine leere Liste (nichts zu löschen)', () => {
    expect(selectDeletable(['origin/main', 'origin/HEAD'], 'main')).toEqual([]);
  });

  it('dedupliziert und sortiert deterministisch', () => {
    expect(selectDeletable(['origin/b', 'origin/a', 'origin/b'], 'main')).toEqual(['a', 'b']);
  });
});

describe('runCleanup (Exit-Codes statt Misserfolg als Erfolg)', () => {
  const silent = { log: () => {}, error: () => {} };

  it('beendet mit Code 2 ohne Modus-Argument', () => {
    expect(runCleanup(['node', 'script.mjs'], silent)).toBe(2);
  });

  it('bricht ab, wenn der Default-Branch nicht ermittelbar ist (kein Hartkodieren)', () => {
    const code = runCleanup(['node', 'script.mjs', '--execute'], {
      ...silent,
      resolveDefaultBranchImpl: () => null,
    });
    expect(code).toBe(1);
  });

  it('bricht ab, wenn git fetch fehlschlägt (kein Löschen auf veralteten Ständen)', () => {
    const code = runCleanup(['node', 'script.mjs', '--execute'], {
      ...silent,
      resolveDefaultBranchImpl: () => 'main',
      gitTextImpl: (args) => {
        if (args[0] === 'fetch') throw new Error('network down');
        return '';
      },
    });
    expect(code).toBe(1);
  });

  it('dry-run löscht nicht und meldet Kandidaten aus dem --merged-Lauf', () => {
    const lines: string[] = [];
    const code = runCleanup(['node', 'script.mjs', '--dry-run'], {
      log: (line) => lines.push(line),
      error: () => {},
      resolveDefaultBranchImpl: () => 'main',
      gitTextImpl: (args) => {
        if (args[0] === 'for-each-ref') {
          return 'origin/main\norigin/HEAD\norigin/feat/done\n';
        }
        return '';
      },
    });
    expect(code).toBe(0);
    expect(lines.some((line) => line.includes('würde löschen: origin/feat/done'))).toBe(true);
    expect(lines.some((line) => line.includes('DRY RUN'))).toBe(true);
  });
});
