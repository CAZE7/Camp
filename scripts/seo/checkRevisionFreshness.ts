/**
 * scripts/seo/checkRevisionFreshness.ts — Deterministischer Git-Diff-Wächter
 * für redaktionelle Stand-Daten (`contentRevision`).
 *
 * Prüft geänderte Inhaltsmodule unter `lib/seo/content/**` (eigenes Feld
 * `contentRevision`) sowie `lib/seo/staticContent/*.ts` (zugeordneter Routen-
 * Schlüssel in `lib/seo/staticRevisions.ts`) gegen einen Basis-Commit (`--base`).
 *
 * Der Referenzmonat (`YYYY-MM`) wird deterministisch aus dem Commit-Datum von
 * `--head` (Standard: `HEAD`) abgeleitet — niemals über `new Date()`.
 *
 * Nicht-redaktionelle Refactors (reine Import-/Kommentar-/Whitespace-Änderungen)
 * werden automatisch erkannt; für weitergehende Typ-/Refactor-PRs steht ein
 * expliziter Bypass (`[skip-revision-check]` bzw. `Skip-Revision-Check: true` in
 * Commit-Nachricht oder PR-Titel/-Text sowie `--allow-non-editorial`) bereit.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isValidContentRevision } from '../../lib/seo/contentRevision';
import type { StaticCanonicalPath } from '../../lib/seo/staticRevisions';

export const STATIC_REVISIONS_FILE = 'lib/seo/staticRevisions.ts';

/**
 * Zuordnung aller statischen Flaggschiff-Inhaltsmodule zu ihrem Routen-Schlüssel
 * in `lib/seo/staticRevisions.ts`.
 */
export const STATIC_CONTENT_FILE_TO_ROUTE: Readonly<Record<string, StaticCanonicalPath>> = {
  'lib/seo/staticContent/home.ts': '/',
  'lib/seo/staticContent/elektrikPlanung.ts': '/elektrik-planung/',
  'lib/seo/staticContent/planer.ts': '/planer/',
  'lib/seo/staticContent/dach.ts': '/tools/dach/',
  'lib/seo/staticContent/heizung.ts': '/tools/heizung/',
  'lib/seo/staticContent/guidesOverview.ts': '/guides/',
  'lib/seo/staticContent/ausbauFahrplan.ts': '/guides/ausbau-fahrplan/',
  'lib/seo/staticContent/camperAusbauguide.ts': '/guides/camper-ausbauguide/',
  'lib/seo/staticContent/holzausbau.ts': '/guides/holzausbau/',
};

const IGNORED_CONTENT_FILES = new Set([
  'lib/seo/content/index.ts',
  'lib/seo/content/itemListFromSections.ts',
]);

const REFERENCE_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const CONTENT_REVISION_FIELD_PATTERN = /\bcontentRevision:\s*['"]([^'"]+)['"]/;
const BYPASS_INLINE_MARKER_PATTERN = /\[skip-revision-check\]/i;
const BYPASS_TRAILER_PATTERN = /^\s*Skip-Revision-Check:\s*true\s*$/im;

export type StaleRevisionReason = 'missing' | 'invalid' | 'stale' | 'unmapped-static';

export type StaleRevisionIssue = {
  file: string;
  revisionSource: string;
  route?: string;
  currentRevision: string | null;
  expectedMinMonth: string;
  reason: StaleRevisionReason;
};

export type RevisionFreshnessResult = {
  ok: boolean;
  referenceMonth: string;
  bypassed: boolean;
  bypassReason?: string;
  checkedFiles: string[];
  nonEditorialFiles: string[];
  issues: StaleRevisionIssue[];
};

export type CheckRevisionFreshnessOptions = {
  cwd?: string;
  baseRef?: string;
  headRef?: string;
  referenceMonth?: string;
  allowNonEditorial?: boolean;
  prTitle?: string;
  prBody?: string;
};

export type RunCheckRevisionFreshnessOptions = {
  cwd?: string;
  env?: Readonly<Record<string, string | undefined>>;
  stdout?: (message: string) => void;
  stderr?: (message: string) => void;
};

function runGit(args: readonly string[], cwd: string): string {
  return execFileSync('git', [...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function tryRunGit(args: readonly string[], cwd: string): string | null {
  try {
    return runGit(args, cwd);
  } catch {
    return null;
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isTrackedContentFile(filePath: string): boolean {
  if (!filePath.endsWith('.ts') || filePath.endsWith('.test.ts')) return false;
  if (IGNORED_CONTENT_FILES.has(filePath)) return false;
  if (filePath.startsWith('lib/seo/content/fotos/')) return false;
  return (
    /^lib\/seo\/content\/[^/]+\.ts$/.test(filePath) ||
    /^lib\/seo\/content\/beispiele\/[^/]+\.ts$/.test(filePath)
  );
}

export function isTrackedStaticContentFile(filePath: string): boolean {
  if (!filePath.endsWith('.ts') || filePath.endsWith('.test.ts')) return false;
  if (filePath === 'lib/seo/staticContent/index.ts') return false;
  return /^lib\/seo\/staticContent\/[^/]+\.ts$/.test(filePath);
}

export function extractContentRevision(source: string): string | null {
  const match = CONTENT_REVISION_FIELD_PATTERN.exec(source);
  return match?.[1] ?? null;
}

export function extractStaticRevision(source: string, route: string): string | null {
  const pattern = new RegExp(`['"]${escapeRegExp(route)}['"]\\s*:\\s*['"]([^'"]+)['"]`);
  const match = pattern.exec(source);
  return match?.[1] ?? null;
}

/**
 * Entfernt Kommentare (`//`, `/* ... *\/`) ohne String-Literale zu beschädigen,
 * entfernt `import`-Anweisungen und normalisiert Whitespace. Identische
 * Ergebnisse zwischen Basis und Ziel zeigen eine rein nicht-redaktionelle
 * Änderung (Formatierung, Kommentare, Imports).
 */
export function normalizeForEditorialComparison(source: string): string {
  let withoutComments = '';
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i]!;
    const next = source[i + 1];

    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      withoutComments += ch;
      i += 1;
      while (i < len) {
        const inner = source[i]!;
        withoutComments += inner;
        if (inner === '\\' && i + 1 < len) {
          withoutComments += source[i + 1]!;
          i += 2;
          continue;
        }
        i += 1;
        if (inner === quote) break;
      }
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i = Math.min(len, i + 2);
      continue;
    }

    withoutComments += ch;
    i += 1;
  }

  const withoutImports = withoutComments
    .replace(/^\s*import\s+(?:type\s+)?[\s\S]*?from\s+['"][^'"]+['"]\s*;?/gm, '')
    .replace(/^\s*import\s+['"][^'"]+['"]\s*;?/gm, '');

  return withoutImports.replace(/\s+/g, ' ').trim();
}

export function isNonEditorialChange(baseSource: string | null, headSource: string): boolean {
  if (baseSource === null) return false;
  return normalizeForEditorialComparison(baseSource) === normalizeForEditorialComparison(headSource);
}

export function detectBypassMarker(texts: readonly (string | undefined)[]): string | null {
  for (const text of texts) {
    if (!text) continue;
    if (BYPASS_INLINE_MARKER_PATTERN.test(text)) return '[skip-revision-check]';
    if (BYPASS_TRAILER_PATTERN.test(text)) return 'Skip-Revision-Check: true';
  }
  return null;
}

function resolveDefaultBaseRef(cwd: string, headRef: string): string {
  if (tryRunGit(['rev-parse', '--verify', '--quiet', 'origin/main'], cwd) !== null) {
    return 'origin/main';
  }
  if (tryRunGit(['rev-parse', '--verify', '--quiet', 'main'], cwd) !== null) {
    return 'main';
  }
  return `${headRef}~1`;
}

function resolveReferenceMonth(cwd: string, headRef: string, explicitMonth?: string): string {
  if (explicitMonth !== undefined && explicitMonth.trim() !== '') {
    const trimmed = explicitMonth.trim();
    if (!REFERENCE_MONTH_PATTERN.test(trimmed)) {
      throw new RangeError(`Ungültiger Referenzmonat "${trimmed}": erwartet wird YYYY-MM (z. B. 2026-12).`);
    }
    return trimmed;
  }

  const commitDate = runGit(['show', '-s', '--format=%cs', headRef], cwd).trim();
  const month = commitDate.slice(0, 7);
  if (!REFERENCE_MONTH_PATTERN.test(month)) {
    throw new Error(`Konnte Referenzmonat aus Git-Commit "${headRef}" nicht bestimmen ("${commitDate}").`);
  }
  return month;
}

function resolveDiffRange(cwd: string, baseRef: string, headRef: string): string {
  const mergeBase = tryRunGit(['merge-base', baseRef, headRef], cwd)?.trim();
  if (mergeBase) return `${mergeBase}..${headRef}`;
  return `${baseRef}..${headRef}`;
}

function listChangedFiles(cwd: string, range: string): string[] {
  const output = runGit(['diff', '--name-only', '--diff-filter=AM', range], cwd);
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .sort();
}

function readFileAtRef(cwd: string, ref: string, filePath: string): string | null {
  return tryRunGit(['show', `${ref}:${filePath}`], cwd);
}

function readHeadFile(cwd: string, headRef: string, filePath: string): string {
  const fromGit = readFileAtRef(cwd, headRef, filePath);
  if (fromGit !== null) return fromGit;
  return readFileSync(join(cwd, filePath), 'utf8');
}

function evaluateRevision(
  file: string,
  revisionSource: string,
  currentRevision: string | null,
  referenceMonth: string,
  route?: string
): StaleRevisionIssue | null {
  if (currentRevision === null) {
    return {
      file,
      revisionSource,
      ...(route ? { route } : {}),
      currentRevision: null,
      expectedMinMonth: referenceMonth,
      reason: 'missing',
    };
  }

  if (!isValidContentRevision(currentRevision)) {
    return {
      file,
      revisionSource,
      ...(route ? { route } : {}),
      currentRevision,
      expectedMinMonth: referenceMonth,
      reason: 'invalid',
    };
  }

  const revisionMonth = currentRevision.slice(0, 7);
  if (revisionMonth < referenceMonth) {
    return {
      file,
      revisionSource,
      ...(route ? { route } : {}),
      currentRevision,
      expectedMinMonth: referenceMonth,
      reason: 'stale',
    };
  }

  return null;
}

export function checkRevisionFreshness(options: CheckRevisionFreshnessOptions = {}): RevisionFreshnessResult {
  const cwd = options.cwd ?? process.cwd();
  const headRef = options.headRef ?? 'HEAD';
  const baseRef = options.baseRef ?? resolveDefaultBaseRef(cwd, headRef);
  const referenceMonth = resolveReferenceMonth(cwd, headRef, options.referenceMonth);
  const range = resolveDiffRange(cwd, baseRef, headRef);

  if (options.allowNonEditorial) {
    return {
      ok: true,
      referenceMonth,
      bypassed: true,
      bypassReason: '--allow-non-editorial',
      checkedFiles: [],
      nonEditorialFiles: [],
      issues: [],
    };
  }

  const commitMessages = tryRunGit(['log', '--format=%B', range], cwd) ?? '';
  const bypassMarker = detectBypassMarker([commitMessages, options.prTitle, options.prBody]);
  if (bypassMarker !== null) {
    return {
      ok: true,
      referenceMonth,
      bypassed: true,
      bypassReason: bypassMarker,
      checkedFiles: [],
      nonEditorialFiles: [],
      issues: [],
    };
  }

  const changedFiles = listChangedFiles(cwd, range);
  const compareBaseRef = range.split('..')[0] ?? baseRef;
  const checkedFiles: string[] = [];
  const nonEditorialFiles: string[] = [];
  const issues: StaleRevisionIssue[] = [];
  let cachedStaticRevisionsSource: string | null = null;

  for (const file of changedFiles) {
    if (isTrackedContentFile(file)) {
      const headSource = readHeadFile(cwd, headRef, file);
      const baseSource = readFileAtRef(cwd, compareBaseRef, file);
      if (isNonEditorialChange(baseSource, headSource)) {
        nonEditorialFiles.push(file);
        continue;
      }

      checkedFiles.push(file);
      const currentRevision = extractContentRevision(headSource);
      const issue = evaluateRevision(file, file, currentRevision, referenceMonth);
      if (issue) issues.push(issue);
      continue;
    }

    if (isTrackedStaticContentFile(file)) {
      const headSource = readHeadFile(cwd, headRef, file);
      const baseSource = readFileAtRef(cwd, compareBaseRef, file);
      if (isNonEditorialChange(baseSource, headSource)) {
        nonEditorialFiles.push(file);
        continue;
      }

      checkedFiles.push(file);
      const route = STATIC_CONTENT_FILE_TO_ROUTE[file];
      if (!route) {
        issues.push({
          file,
          revisionSource: STATIC_REVISIONS_FILE,
          currentRevision: null,
          expectedMinMonth: referenceMonth,
          reason: 'unmapped-static',
        });
        continue;
      }

      if (cachedStaticRevisionsSource === null) {
        cachedStaticRevisionsSource = readHeadFile(cwd, headRef, STATIC_REVISIONS_FILE);
      }
      const currentRevision = extractStaticRevision(cachedStaticRevisionsSource, route);
      const issue = evaluateRevision(file, STATIC_REVISIONS_FILE, currentRevision, referenceMonth, route);
      if (issue) issues.push(issue);
    }
  }

  return {
    ok: issues.length === 0,
    referenceMonth,
    bypassed: false,
    checkedFiles,
    nonEditorialFiles,
    issues,
  };
}

function parseCliArgs(args: readonly string[]): {
  baseRef?: string;
  headRef?: string;
  referenceMonth?: string;
  allowNonEditorial: boolean;
} {
  let baseRef: string | undefined;
  let headRef: string | undefined;
  let referenceMonth: string | undefined;
  let allowNonEditorial = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === '--allow-non-editorial') {
      allowNonEditorial = true;
    } else if (arg === '--base' && i + 1 < args.length) {
      baseRef = args[i + 1];
      i += 1;
    } else if (arg.startsWith('--base=')) {
      baseRef = arg.slice('--base='.length);
    } else if (arg === '--head' && i + 1 < args.length) {
      headRef = args[i + 1];
      i += 1;
    } else if (arg.startsWith('--head=')) {
      headRef = arg.slice('--head='.length);
    } else if (arg === '--reference-month' && i + 1 < args.length) {
      referenceMonth = args[i + 1];
      i += 1;
    } else if (arg.startsWith('--reference-month=')) {
      referenceMonth = arg.slice('--reference-month='.length);
    }
  }

  return {
    ...(baseRef ? { baseRef } : {}),
    ...(headRef ? { headRef } : {}),
    ...(referenceMonth ? { referenceMonth } : {}),
    allowNonEditorial,
  };
}

function formatIssueLine(issue: StaleRevisionIssue): string {
  const location = issue.route ? `${issue.file} -> ${issue.revisionSource} ['${issue.route}']` : issue.file;
  const current = issue.currentRevision === null ? '(fehlt)' : `'${issue.currentRevision}'`;

  switch (issue.reason) {
    case 'unmapped-static':
      return `  - ${location}: fehlende Routen-Zuordnung in STATIC_CONTENT_FILE_TO_ROUTE (erwartet contentRevision >= '${issue.expectedMinMonth}' im Format YYYY-MM oder YYYY-MM-DD)`;
    case 'missing':
      return `  - ${location}: contentRevision ${current} (erwartet >= '${issue.expectedMinMonth}' im Format YYYY-MM oder YYYY-MM-DD)`;
    case 'invalid':
      return `  - ${location}: ungültiger contentRevision-Wert ${current} (erwartet >= '${issue.expectedMinMonth}' im Format YYYY-MM oder YYYY-MM-DD)`;
    case 'stale':
      return `  - ${location}: aktueller contentRevision ${current} ist älter als '${issue.expectedMinMonth}' (erwartet >= '${issue.expectedMinMonth}' im Format YYYY-MM oder YYYY-MM-DD)`;
  }
}

export function runCheckRevisionFreshness(
  args: readonly string[] = process.argv.slice(2),
  options: RunCheckRevisionFreshnessOptions = {}
): 0 | 1 {
  const env = options.env ?? process.env;
  const stdout =
    options.stdout ??
    ((message: string) => {
      process.stdout.write(message);
    });
  const stderr =
    options.stderr ??
    ((message: string) => {
      process.stderr.write(message);
    });

  const parsed = parseCliArgs(args);
  const referenceMonth = parsed.referenceMonth ?? env.REVISION_FRESHNESS_MONTH;

  const result = checkRevisionFreshness({
    ...(options.cwd ? { cwd: options.cwd } : {}),
    ...(parsed.baseRef ? { baseRef: parsed.baseRef } : {}),
    ...(parsed.headRef ? { headRef: parsed.headRef } : {}),
    ...(referenceMonth ? { referenceMonth } : {}),
    allowNonEditorial: parsed.allowNonEditorial,
    ...(env.PR_TITLE ? { prTitle: env.PR_TITLE } : {}),
    ...(env.PR_BODY ? { prBody: env.PR_BODY } : {}),
  });

  if (result.bypassed) {
    stdout(
      `revision:check übersprungen (nicht-redaktioneller Bypass: ${result.bypassReason ?? 'aktiv'}, Referenzmonat ${result.referenceMonth}).\n`
    );
    return 0;
  }

  if (!result.ok) {
    const details = result.issues.map(formatIssueLine).join('\n');
    stderr(
      `revision:check fehlgeschlagen — geänderte Inhaltsseiten mit veraltetem oder ungültigem contentRevision:\n${details}\n` +
        `Bitte contentRevision auf mindestens '${result.referenceMonth}' (Format YYYY-MM oder YYYY-MM-DD) aktualisieren und anschließend \`npm run seo:llms\` ausführen.\n` +
        `Für rein nicht-redaktionelle Refactors (ohne Inhaltsänderung) den Marker \`[skip-revision-check]\` oder den Trailer \`Skip-Revision-Check: true\` in Commit-Nachricht oder PR-Beschreibung verwenden.\n`
    );
    return 1;
  }

  const nonEditorialNote =
    result.nonEditorialFiles.length > 0
      ? `, ${result.nonEditorialFiles.length} nicht-redaktionelle Änderung(en) übersprungen`
      : '';
  stdout(
    `revision:check OK (${result.checkedFiles.length} Inhaltsdatei(en) geprüft, Referenzmonat ${result.referenceMonth}${nonEditorialNote}).\n`
  );
  return 0;
}

const invokedPath = process.argv[1];
if (invokedPath && resolve(invokedPath) === fileURLToPath(import.meta.url)) {
  process.exitCode = runCheckRevisionFreshness(process.argv.slice(2));
}
