/**
 * scripts/seo/generateLlms.ts — Schreibt `public/llms.txt`, `public/llms-full.txt`,
 * die themenspezifischen `public/llms-*.txt`-Pakete, `public/.well-known/llms.txt`,
 * `public/rss.xml` sowie eine statische `.md`-Datei je kanonischer Route
 * deterministisch aus dem SEO-Inventar und `CONTENT_PAGES`.
 *
 * Aufruf:
 * - `npm run seo:llms` (erzeugt Dateien; läuft außerdem automatisch am Anfang von `npm run build`)
 * - `npm run seo:llms:check` (`--check`: vergleicht `public/llms.txt`, `public/llms-full.txt`
 *   und alle `public/llms-*.txt`-Pakete schreibfrei im Speicher gegen den eingecheckten Stand)
 */

import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { hydrateBeispielPage } from '../../components/seo/beispielAusVorlage';
import {
  findNonTrailingSlashSiteUrls,
  generateLlmsFullTxt,
  generateLlmsTopicBundles,
  generateLlmsTxt,
  generatePageMarkdownFiles,
  LLMS_TOPIC_BUNDLES,
} from '../../lib/seo/llms';
import { PIN_CARDS } from '../../lib/seo/pinCards';
import { generateBoardPinsRssFeeds, generatePinsRssXml, generateRssXml } from '../../lib/seo/rss';

const PUBLIC_DIR = 'public';
const DEFAULT_PINS_DIR = join(PUBLIC_DIR, 'pins');

export type LlmsArtifactIssue = {
  path: string;
  reason: 'missing' | 'drifted' | 'trailing-slash';
  details?: string;
};

export type LlmsCheckResult = {
  ok: boolean;
  issues: LlmsArtifactIssue[];
};

export type RunGenerateLlmsOptions = {
  publicDir?: string;
  pinsDir?: string;
  stdout?: (message: string) => void;
  stderr?: (message: string) => void;
};

/**
 * Liest die exakten positiven Byte-Größen aller in `lib/seo/pins.manifest.json`
 * deklarierten PNG-Grafiken aus `pinsDir` (`public/pins`).
 */
export function readPinByteSizes(pinsDir: string = DEFAULT_PINS_DIR): ReadonlyMap<string, number> {
  const sizes = new Map<string, number>();
  for (const card of PIN_CARDS) {
    const filePath = join(pinsDir, card.filename);
    const stat = statSync(filePath);
    if (!stat.isFile() || stat.size <= 0) {
      throw new Error(`Ungültige oder leere Pin-Grafik "${filePath}" (${stat.size} B).`);
    }
    sizes.set(card.filename, stat.size);
  }
  return sizes;
}

function normalizeLineEndings(value: string): string {
  return value.replace(/\r\n/g, '\n');
}

function isEnoentError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as NodeJS.ErrnoException).code === 'ENOENT';
}

/**
 * Prüft `public/llms.txt`, `public/llms-full.txt` und alle themenspezifischen
 * `public/llms-*.txt`-Pakete schreibfrei gegen die deterministisch im Speicher
 * erzeugten Inhalte. Ignorierte Build-Artefakte (`public/.well-known/`,
 * `public/rss.xml`, `public/**\/*.md`) bleiben bewusst unberührt, weil nur die
 * eingecheckten LLMs-Dateien von CI geprüft werden.
 */
export function checkLlmsArtifacts(publicDir: string = PUBLIC_DIR): LlmsCheckResult {
  const topicBundles = generateLlmsTopicBundles(undefined, hydrateBeispielPage);
  const expectedFiles: readonly { path: string; content: string }[] = [
    { path: join(publicDir, 'llms.txt'), content: generateLlmsTxt() },
    { path: join(publicDir, 'llms-full.txt'), content: generateLlmsFullTxt(undefined, hydrateBeispielPage) },
    ...topicBundles.map((bundle) => ({
      path: join(publicDir, bundle.fileName),
      content: bundle.content,
    })),
  ];

  const issues: LlmsArtifactIssue[] = [];

  for (const file of expectedFiles) {
    let actual: string;
    try {
      actual = readFileSync(file.path, 'utf8');
    } catch (error) {
      if (isEnoentError(error)) {
        issues.push({ path: file.path, reason: 'missing' });
        continue;
      }
      throw error;
    }

    if (normalizeLineEndings(actual) !== normalizeLineEndings(file.content)) {
      issues.push({ path: file.path, reason: 'drifted' });
    }

    const nonTrailingUrls = findNonTrailingSlashSiteUrls(file.content);
    if (nonTrailingUrls.length > 0) {
      issues.push({
        path: file.path,
        reason: 'trailing-slash',
        details: nonTrailingUrls.join(', '),
      });
    }
  }

  return {
    ok: issues.length === 0,
    issues,
  };
}

export function writeLlmsArtifacts(
  publicDir: string = PUBLIC_DIR,
  stdout: (message: string) => void = (message) => {
    process.stdout.write(message);
  },
  pinsDir: string = DEFAULT_PINS_DIR
): void {
  mkdirSync(publicDir, { recursive: true });

  const pinByteSizes = readPinByteSizes(pinsDir);
  const llmsTxt = generateLlmsTxt();
  const llmsFullTxt = generateLlmsFullTxt(undefined, hydrateBeispielPage);
  const topicBundles = generateLlmsTopicBundles(undefined, hydrateBeispielPage);
  const rssXml = generateRssXml();
  const pinsRssXml = generatePinsRssXml(pinByteSizes);
  const boardPinsRssFeeds = generateBoardPinsRssFeeds(pinByteSizes);
  const markdownFiles = generatePageMarkdownFiles(undefined, hydrateBeispielPage);

  const indexPath = join(publicDir, 'llms.txt');
  const fullPath = join(publicDir, 'llms-full.txt');
  const wellKnownPath = join(publicDir, '.well-known', 'llms.txt');
  const rssPath = join(publicDir, 'rss.xml');
  const pinsRssPath = join(publicDir, 'pins', 'rss.xml');

  writeFileSync(indexPath, llmsTxt, 'utf8');
  writeFileSync(fullPath, llmsFullTxt, 'utf8');

  const bundleLogs: string[] = [];
  for (const bundle of topicBundles) {
    const bundlePath = join(publicDir, bundle.fileName);
    writeFileSync(bundlePath, bundle.content, 'utf8');
    bundleLogs.push(`${bundlePath} (${Buffer.byteLength(bundle.content, 'utf8')} B)`);
  }

  mkdirSync(dirname(wellKnownPath), { recursive: true });
  writeFileSync(wellKnownPath, llmsTxt, 'utf8');
  writeFileSync(rssPath, rssXml, 'utf8');
  mkdirSync(dirname(pinsRssPath), { recursive: true });
  writeFileSync(pinsRssPath, pinsRssXml, 'utf8');

  const boardRssLogs: string[] = [];
  for (const feed of boardPinsRssFeeds) {
    const targetPath = join(publicDir, feed.feedPath.replace(/^\/+/, ''));
    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, feed.xml, 'utf8');
    boardRssLogs.push(`${targetPath} (${feed.itemCount} Pins, ${Buffer.byteLength(feed.xml, 'utf8')} B)`);
  }

  for (const entry of markdownFiles) {
    const targetPath = join(publicDir, entry.markdownPath.replace(/^\/+/, ''));
    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, entry.content, 'utf8');
  }

  stdout(
    `llms: ${indexPath} (${Buffer.byteLength(llmsTxt, 'utf8')} B), ${wellKnownPath} (byte-identisch), ${fullPath} (${Buffer.byteLength(llmsFullTxt, 'utf8')} B), ${bundleLogs.join(', ')}, ${rssPath} (${Buffer.byteLength(rssXml, 'utf8')} B), ${pinsRssPath} (${Buffer.byteLength(pinsRssXml, 'utf8')} B), ${boardPinsRssFeeds.length} Board-RSS-Feeds (${boardRssLogs.join(', ')}), ${markdownFiles.length} Markdown-Seiten\n`
  );
}

export function runGenerateLlms(
  args: readonly string[] = process.argv.slice(2),
  options: RunGenerateLlmsOptions = {}
): 0 | 1 {
  const publicDir = options.publicDir ?? PUBLIC_DIR;
  const pinsDir = options.pinsDir ?? DEFAULT_PINS_DIR;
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

  if (args.includes('--check')) {
    const result = checkLlmsArtifacts(publicDir);
    if (!result.ok) {
      const details = result.issues
        .map((issue) => {
          const reasonLabel =
            issue.reason === 'missing'
              ? 'fehlt'
              : issue.reason === 'trailing-slash'
                ? `Seiten-URL ohne Trailing Slash: ${issue.details ?? ''}`
                : 'weicht ab';
          return `  - ${issue.path} (${reasonLabel})`;
        })
        .join('\n');
      stderr(
        `llms:check fehlgeschlagen — eingecheckte LLMs-Artefakte sind nicht synchron:\n${details}\nBitte lokal \`npm run seo:llms\` ausführen und die aktualisierten Dateien committen.\n`
      );
      return 1;
    }

    const checkedPaths = [
      join(publicDir, 'llms.txt'),
      join(publicDir, 'llms-full.txt'),
      ...LLMS_TOPIC_BUNDLES.map((bundle) => join(publicDir, bundle.fileName)),
    ];
    stdout(`llms:check OK (${checkedPaths.join(', ')})\n`);
    return 0;
  }

  writeLlmsArtifacts(publicDir, stdout, pinsDir);
  return 0;
}

const invokedPath = process.argv[1];
if (invokedPath && resolve(invokedPath) === fileURLToPath(import.meta.url)) {
  process.exitCode = runGenerateLlms(process.argv.slice(2));
}
