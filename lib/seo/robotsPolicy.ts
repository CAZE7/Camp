/**
 * Crawler-Regeln für den statischen Next-Export.
 *
 * Next 16 schreibt neben jedes `index.html` eine RSC-Nutzlast `index.txt`
 * und Segment-Dateien `__next*.txt` (siehe `convertSegmentPathToStaticExportFilename`
 * in Next: `` `__next${segmentPath}.txt` ``). Der Client hängt außerdem
 * `?_rsc=` bzw. `&_rsc` an Prefetch-URLs. Das sind keine Seiten. Google hat
 * solche Adressen indexiert.
 *
 * Blockiert wird nur diese Nutzlast. Nicht blockiert: HTML-Seiten, `/llms.txt`,
 * `/llms-full.txt`, `/robots.txt`, die IndexNow-Schlüsseldatei, `sitemap.xml`,
 * sowie JS, CSS, Bilder und Schriften unter `/_next/` — die braucht Google zum Rendern.
 *
 * Kein pauschales `Allow: /` vor den Disallows: Next schreibt Allow-Zeilen
 * vor Disallow-Zeilen, und Bing nimmt die erste passende Regel. Ein `Allow: /`
 * an erster Stelle würde jede spätere Sperre für Bing wirkungslos machen.
 * Ohne passende Regel gilt der Robots-Standard „erlaubt".
 */

import { DACH_BOARDS } from '../pinterest/dachCatalog';
import { INDEXNOW_KEY_PATH } from './indexnow';

const PINS_BOARD_RSS_PATHS: readonly string[] = DACH_BOARDS.map((board) => `/pins/rss/${board.slug}.xml`);
const PINS_BOARD_RSS_PATH_SET: ReadonlySet<string> = new Set(PINS_BOARD_RSS_PATHS);

/**
 * Relevante KI-Crawler, die ausdrücklich erlaubt bleiben (mit derselben
 * Allow-/Disallow-Struktur wie `*`, damit RSC-Nutzlast gesperrt bleibt).
 */
export const AI_CRAWLER_USER_AGENTS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-Web',
  'PerplexityBot',
  'Google-Extended',
  'Applebot-Extended',
] as const;

/**
 * Länger als `/*.txt$`, damit diese Dateien die Sperre schlagen.
 * `/robots.txt` steht dabei: Die Regeln selbst müssen abrufbar bleiben.
 */
export const ROBOTS_ALLOW = [
  INDEXNOW_KEY_PATH,
  '/llms.txt',
  '/llms-full.txt',
  '/llms-tools.txt',
  '/llms-elektrik.txt',
  '/llms-elektrik-praxis.txt',
  '/llms-beispiele.txt',
  '/llms-ausbau.txt',
  '/.well-known/llms.txt',
  '/robots.txt',
] as const;

/**
 * `/*.txt$` und `/*.rsc$` treffen die Export-Nutzlast. `/*?_rsc` und `/*&_rsc`
 * treffen den Cache-Buster, auch ohne Wert (`?_rsc`).
 */
export const ROBOTS_DISALLOW = ['/*.txt$', '/*.rsc$', '/*?_rsc', '/*&_rsc'] as const;

type RobotsRule = { kind: 'allow' | 'disallow'; pattern: string };

const RULES: readonly RobotsRule[] = [
  ...ROBOTS_ALLOW.map((pattern) => ({ kind: 'allow' as const, pattern })),
  ...ROBOTS_DISALLOW.map((pattern) => ({ kind: 'disallow' as const, pattern })),
];

/** Google-Glob: `*` beliebig, `$` nur am Ende Anker, sonst Präfix. */
export function robotsPatternMatches(pattern: string, pathAndQuery: string): boolean {
  let source = '^';
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === undefined) break;
    if (char === '*') {
      source += '.*';
      continue;
    }
    if (char === '$' && index === pattern.length - 1) {
      source += '$';
      break;
    }
    source += char.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(source).test(pathAndQuery);
}

/**
 * Google: die längste passende Regel gewinnt, bei gleicher Länge Allow.
 * Keine passende Regel: erlaubt.
 */
export function robotsAllows(pathAndQuery: string, rules: readonly RobotsRule[] = RULES): boolean {
  let winner: RobotsRule | undefined;
  for (const rule of rules) {
    if (!robotsPatternMatches(rule.pattern, pathAndQuery)) continue;
    if (!winner || rule.pattern.length > winner.pattern.length) winner = rule;
    else if (rule.pattern.length === winner.pattern.length && rule.kind === 'allow') winner = rule;
  }
  return winner?.kind !== 'disallow';
}

const RENDER_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.css',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.ico',
  '.webmanifest',
  '.woff',
  '.woff2',
]);

function extensionOf(path: string): string {
  const clean = path.split('?')[0] ?? path;
  const slash = clean.lastIndexOf('/');
  const base = slash >= 0 ? clean.slice(slash + 1) : clean;
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot).toLowerCase() : '';
}

export type RobotsExportViolation = { path: string; message: string };

/**
 * Prüft Export-Pfade und die bekannten RSC-Query-Varianten gegen die Regeln.
 * `path` ist der URL-Pfad ab der Wurzel (`/index.txt`, `/_next/static/a.js`).
 */
export function robotsExportViolations(
  paths: readonly string[],
  rules: readonly RobotsRule[] = RULES
): RobotsExportViolation[] {
  const violations: RobotsExportViolation[] = [];
  const consider = (path: string, mustAllow: boolean, reason: string) => {
    const allowed = robotsAllows(path, rules);
    if (allowed !== mustAllow) {
      violations.push({
        path,
        message: mustAllow ? `${reason} wäre gesperrt: ${path}` : `${reason} wäre indexierbar: ${path}`,
      });
    }
  };

  for (const path of paths) {
    const ext = extensionOf(path);
    if (
      path === '/sitemap.xml' ||
      path === '/rss.xml' ||
      path === '/pins/rss.xml' ||
      PINS_BOARD_RSS_PATH_SET.has(path) ||
      path === '/robots.txt' ||
      path === INDEXNOW_KEY_PATH ||
      path === '/llms.txt' ||
      path === '/llms-full.txt' ||
      path === '/llms-tools.txt' ||
      path === '/llms-elektrik.txt' ||
      path === '/llms-elektrik-praxis.txt' ||
      path === '/llms-beispiele.txt' ||
      path === '/llms-ausbau.txt' ||
      path === '/.well-known/llms.txt'
    ) {
      consider(path, true, 'erlaubte Datei');
      continue;
    }
    if (ext === '.txt' || ext === '.rsc' || path.includes('__next')) {
      consider(path, false, 'Next-Nutzlast');
      continue;
    }
    if (ext === '.json') {
      consider(path, true, path.startsWith('/data/') ? 'JSON-Referenzdatensatz' : 'JSON-Datei');
      continue;
    }
    if (ext === '.md') {
      consider(path, true, 'Markdown-Seite');
      continue;
    }
    if (RENDER_EXTENSIONS.has(ext) || ext === '.html' || ext === '.xml') {
      consider(path, true, 'Seite oder Render-Asset');
    }
  }

  for (const query of ['/?_rsc=1', '/planer/?_rsc', '/tools/heizung/?foo=1&_rsc=abc']) {
    consider(query, false, 'RSC-Query');
  }
  consider('/camper-elektrik/kabelquerschnitt/', true, 'Inhaltsseite');
  consider('/camper-elektrik/kabelquerschnitt.md', true, 'Markdown-Seite');
  consider('/.well-known/llms.txt', true, 'LLMs-Index (.well-known)');
  consider('/llms-tools.txt', true, 'LLMs-Themenpaket (Werkzeuge)');
  consider('/llms-elektrik.txt', true, 'LLMs-Themenpaket (Elektrik)');
  consider('/llms-elektrik-praxis.txt', true, 'LLMs-Themenpaket (Elektrik-Praxis)');
  consider('/llms-beispiele.txt', true, 'LLMs-Themenpaket (Beispiele)');
  consider('/llms-ausbau.txt', true, 'LLMs-Themenpaket (Ausbau)');
  consider('/rss.xml', true, 'RSS-Feed');
  consider('/pins/rss.xml', true, 'Pinterest-RSS-Feed');
  for (const boardFeedPath of PINS_BOARD_RSS_PATHS) {
    consider(boardFeedPath, true, 'Pinterest-Board-RSS-Feed');
  }
  consider('/data/capabilities.json', true, 'JSON-Referenzdatensatz');
  consider('/manifest.webmanifest', true, 'Web-App-Manifest');
  consider('/_next/static/chunks/app.js', true, 'JavaScript');
  consider('/_next/static/chunks/app.css', true, 'Stylesheet');

  return violations;
}
