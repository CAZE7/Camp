/**
 * scripts/maintenance/syncGithubMetadata.ts
 *
 * Lokales Betreiber-Skript zum Synchronisieren der GitHub-Repository-Metadaten
 * (`description`, `homepage`, `topics`) von `CAZE7/Camp` aus `package.json`
 * über die GitHub CLI (`gh repo edit`).
 *
 * Standardmäßig läuft das Skript im `--dry-run`-Modus und verändert nichts.
 * Erst mit `--execute` wird `gh repo edit` tatsächlich ausgeführt.
 *
 * Aufruf:
 *   npm run maintenance:sync-github-metadata
 *   npm run maintenance:sync-github-metadata -- --dry-run
 *   npm run maintenance:sync-github-metadata -- --execute
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_REPO = 'CAZE7/Camp';

export type PackageGithubMetadata = {
  repo: string;
  description: string;
  homepage: string;
  topics: string[];
};

export type CliOptions = {
  execute: boolean;
  repoOverride?: string;
};

/** Parst CLI-Flags; Standard ist immer `--dry-run`. */
export function parseCliArgs(argv: readonly string[]): CliOptions {
  let dryRun = false;
  let execute = false;
  let repoOverride: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--execute') {
      execute = true;
    } else if (arg === '--repo') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Option --repo erfordert einen Wert im Format owner/repo.');
      }
      repoOverride = next.trim();
      i += 1;
    } else {
      throw new Error(`Unbekannte Option: ${arg} (erlaubt: --dry-run, --execute, --repo <owner/repo>)`);
    }
  }

  if (dryRun && execute) {
    throw new Error('--dry-run und --execute schließen sich gegenseitig aus.');
  }

  return { execute, ...(repoOverride ? { repoOverride } : {}) };
}

/** Extrahiert `owner/repo` aus `package.json`-Repository-URLs. */
function extractRepoSlug(repository: unknown): string {
  const url =
    typeof repository === 'string'
      ? repository
      : repository &&
          typeof repository === 'object' &&
          typeof (repository as { url?: unknown }).url === 'string'
        ? (repository as { url: string }).url
        : '';
  if (!url) return DEFAULT_REPO;
  try {
    const parsed = new URL(url.replace(/^git\+/, '').replace(/\.git$/i, ''));
    if (parsed.hostname.toLowerCase() !== 'github.com') return DEFAULT_REPO;
    const parts = parsed.pathname.split('/').filter(Boolean);
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : DEFAULT_REPO;
  } catch {
    return DEFAULT_REPO;
  }
}

/** Liest und validiert `description`, `homepage` und `keywords` aus `package.json`. */
export function readPackageGithubMetadata(
  packageJsonPath: string,
  repoOverride?: string
): PackageGithubMetadata {
  const raw = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as {
    description?: unknown;
    homepage?: unknown;
    keywords?: unknown;
    repository?: unknown;
  };

  const description = typeof raw.description === 'string' ? raw.description.trim() : '';
  const homepage = typeof raw.homepage === 'string' ? raw.homepage.trim() : '';
  const rawKeywords = Array.isArray(raw.keywords)
    ? raw.keywords.filter((item): item is string => typeof item === 'string')
    : [];
  const topics = [...new Set(rawKeywords.map((item) => item.trim().toLowerCase()).filter(Boolean))];

  if (!description) throw new Error('package.json enthält keine gültige description.');
  if (!homepage) throw new Error('package.json enthält keine gültige homepage.');
  if (topics.length === 0) throw new Error('package.json enthält keine keywords für GitHub-Topics.');

  return {
    repo: repoOverride || extractRepoSlug(raw.repository),
    description,
    homepage,
    topics,
  };
}

/** Erzeugt die exakte Argumentliste für `gh repo edit`. */
export function buildGhRepoEditArgs(metadata: PackageGithubMetadata): string[] {
  return [
    'repo',
    'edit',
    metadata.repo,
    '--description',
    metadata.description,
    '--homepage',
    metadata.homepage,
    ...metadata.topics.flatMap((topic) => ['--add-topic', topic]),
  ];
}

function shellQuote(value: string): string {
  return /^[a-zA-Z0-9._/:=-]+$/.test(value) ? value : JSON.stringify(value);
}

/** Formatiert die Dry-Run-Vorschau mit exakten Werten aus `package.json`. */
export function formatDryRunPreview(metadata: PackageGithubMetadata): string {
  const args = buildGhRepoEditArgs(metadata);
  const command = ['gh', ...args.map(shellQuote)].join(' ');
  return [
    `[sync-github-metadata] Modus: DRY-RUN (keine Änderungen auf GitHub; zum Ausführen --execute übergeben)`,
    `Repository:  ${metadata.repo}`,
    `Description: ${metadata.description}`,
    `Homepage:    ${metadata.homepage}`,
    `Topics (${metadata.topics.length}):  ${metadata.topics.join(', ')}`,
    `Befehl:      ${command}`,
  ].join('\n');
}

function main(): void {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const options = parseCliArgs(process.argv.slice(2));
  const metadata = readPackageGithubMetadata(join(repoRoot, 'package.json'), options.repoOverride);

  if (!options.execute) {
    console.log(formatDryRunPreview(metadata));
    return;
  }

  const args = buildGhRepoEditArgs(metadata);
  console.log(`[sync-github-metadata] Synchronisiere ${metadata.repo} via gh repo edit...`);
  execFileSync('gh', args, { stdio: 'inherit' });
  console.log(
    `[sync-github-metadata] Fertig. Verifizieren mit: gh repo view ${metadata.repo} --json name,description,homepageUrl,repositoryTopics`
  );
}

const invokedPath = process.argv[1];
if (invokedPath && resolve(invokedPath) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`[sync-github-metadata] Fehler: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
