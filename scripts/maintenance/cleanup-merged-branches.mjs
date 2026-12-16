#!/usr/bin/env node
/**
 * scripts/maintenance/cleanup-merged-branches.mjs
 *
 * Löscht Remote-Branches, die AM AUSFÜHRUNGSZEITPUNKT in den Default-Branch
 * gemergt sind. Es gibt bewusst KEINE statatische Kandidatenliste mehr
 * (Review-Fund3): Der Vorgänger las `docs/merged-branch-candidates.txt`, eine
 * am 2026-08-28 gegen den inzwischen entfernten Default-Branch
 * `feature/react-flow-cable-editor-…` verifizierte Liste — eine Liste, die
 * beim Lesen veraltet, ist keine Verifikation. Beim Ausführen wurde zudem mit
 * `|| true` weitergemacht und am Ende „✔ Bereinigung abgeschlossen“ gemeldet,
 * auch wenn jedes Push fehlschlug.
 *
 * Verifikation JE Lauf:
 *   1. Default-Branch von origin per `git ls-remote --symref origin HEAD`
 *      (Fallback: lokaler origin/HEAD-Symref) — nie hartkodiert;
 *   2. `git fetch origin --prune` — frische Remote-Stände (Fehler = Abbruch);
 *   3. Kandidaten = `refs/remotes/origin/*`, die einen Vorläufer des
 *      Default-Branches sind (`for-each-ref --merged`), ohne den
 *      Default-Branch selbst und ohne `origin/HEAD`.
 *
 * Nur `--execute` löscht. Fehlgeschlagene Stapel werden einzeln gemeldet und
 * führen am Ende zu Exit-Code 1 — kein Teil-Erfolg wird als Ganzes verkauft.
 *
 * Usage:
 *   node scripts/maintenance/cleanup-merged-branches.mjs --dry-run
 *   node scripts/maintenance/cleanup-merged-branches.mjs --execute
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const BATCH_SIZE = 25;
const REMOTE_PREFIX = 'origin/';

/**
 * Liest den Default-Branch aus der Ausgabe von
 * `git ls-remote --symref origin HEAD` (`ref: refs/heads/main HEAD`).
 * @param {string} lsRemoteOutput
 * @returns {string | null}
 */
export function parseDefaultBranch(lsRemoteOutput) {
  const match = /^ref:\s+refs\/heads\/(\S+)\s+HEAD$/m.exec(lsRemoteOutput ?? '');
  return match ? match[1] : null;
}

/**
 * Wählt die löschbaren Remote-Branches aus den Zeilen von
 * `git for-each-ref --merged=… refs/remotes/origin`.
 * Ausschlüsse: der Default-Branch selbst, `origin/HEAD`-Aliase, Leerzeilen
 * und Nicht-`origin/`-Refs — gelöscht wird ausschließlich per
 * `git push origin --delete`, nie lokal.
 *
 * @param {string[]} remoteRefs Zeilen wie `origin/feat/x`
 * @param {string} defaultBranch Name des Default-Branches, ohne `origin/`
 * @returns {string[]} Branch-Namen ohne `origin/`-Präfix, sortiert
 */
export function selectDeletable(remoteRefs, defaultBranch) {
  const names = [];
  for (const raw of remoteRefs) {
    const ref = String(raw ?? '').trim();
    if (!ref.startsWith(REMOTE_PREFIX)) continue;
    const name = ref.slice(REMOTE_PREFIX.length);
    if (name === '' || name === 'HEAD' || name === defaultBranch) continue;
    names.push(name);
  }
  return [...new Set(names)].sort();
}

/** @param {string[]} args @returns {string} stdout */
function gitText(args) {
  return execFileSync('git', args, { encoding: 'utf8' });
}

/**
 * Default-Branch von origin — Netzwerk zuerst, lokaler Symref als Fallback.
 * `null` = nicht ermittelbar; dann wird NICHTS gelöscht (kein Hartkodieren).
 * @returns {string | null}
 */
function resolveDefaultBranch() {
  try {
    const branch = parseDefaultBranch(gitText(['ls-remote', '--symref', 'origin', 'HEAD']));
    if (branch) return branch;
  } catch {
    // Remote nicht erreichbar — Fallback unten.
  }
  try {
    const symref = gitText(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']).trim();
    const name = symref.startsWith(REMOTE_PREFIX) ? symref.slice(REMOTE_PREFIX.length) : symref;
    if (name) return name;
  } catch {
    // Kein lokaler origin/HEAD-Symref.
  }
  return null;
}

/**
 * @param {string[]} argv volle `process.argv`
 * @param {{ log?: (line: string) => void; error?: (line: string) => void; gitTextImpl?: (args: string[]) => string; resolveDefaultBranchImpl?: () => string | null }} [io]
 * @returns {number} Exit-Code
 */
export function runCleanup(argv, io = {}) {
  const log = io.log ?? ((line) => console.log(line));
  const error = io.error ?? ((line) => console.error(line));
  const runGit = io.gitTextImpl ?? gitText;
  const resolveBranch = io.resolveDefaultBranchImpl ?? resolveDefaultBranch;

  const mode = argv[2];
  if (mode !== '--dry-run' && mode !== '--execute') {
    error('Verwendung: cleanup-merged-branches.mjs --dry-run | --execute');
    error('  --dry-run:  Zeigt gemergte Remote-Branches, ohne zu löschen.');
    error('  --execute:  Löscht sie auf origin (Verifikation je Lauf).');
    return 2;
  }

  try {
    runGit(['rev-parse', '--git-dir']);
  } catch {
    error('Kein Git-Repository — Abbruch.');
    return 1;
  }

  const defaultBranch = resolveBranch();
  if (!defaultBranch) {
    error('Default-Branch von origin nicht ermittelbar — Abbruch (kein Hartkodieren, kein Löschen).');
    return 1;
  }

  try {
    runGit(['fetch', 'origin', '--prune']);
  } catch {
    error('git fetch origin --prune fehlgeschlagen — Remote-Stände sind nicht aktuell, Abbruch.');
    return 1;
  }

  let mergedRefs;
  try {
    mergedRefs = runGit([
      'for-each-ref',
      `--merged=refs/remotes/origin/${defaultBranch}`,
      '--format=%(refname:short)',
      'refs/remotes/origin',
    ])
      .split('\n')
      .filter((line) => line.trim() !== '');
  } catch {
    error('for-each-ref fehlgeschlagen — Abbruch.');
    return 1;
  }

  const branches = selectDeletable(mergedRefs, defaultBranch);
  if (branches.length === 0) {
    log(`Keine gemergten Remote-Branches (Default-Branch: origin/${defaultBranch}).`);
    return 0;
  }

  log(`${branches.length} Remote-Branch(es) sind in origin/${defaultBranch} gemergt:`);

  if (mode === '--dry-run') {
    for (const branch of branches) log(`  würde löschen: ${REMOTE_PREFIX}${branch}`);
    log(`DRY RUN beendet — ${branches.length} Kandidat(en), nichts gelöscht.`);
    return 0;
  }

  const failed = [];
  for (let index = 0; index < branches.length; index += BATCH_SIZE) {
    const batch = branches.slice(index, index + BATCH_SIZE);
    log(`Lösche Stapel ${index + 1}–${index + batch.length} von ${branches.length} …`);
    try {
      runGit(['push', 'origin', '--delete', ...batch]);
    } catch {
      failed.push(...batch);
      error(`  ✗ Stapel fehlgeschlagen: ${batch.join(', ')}`);
    }
  }

  if (failed.length > 0) {
    error(`✖ ${failed.length} von ${branches.length} Branches konnten NICHT gelöscht werden:`);
    for (const branch of failed) error(`  - ${REMOTE_PREFIX}${branch}`);
    return 1;
  }
  log(`✔ ${branches.length} Branch(es) gelöscht.`);
  return 0;
}

const isCli = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isCli) {
  process.exitCode = runCleanup(process.argv);
}
