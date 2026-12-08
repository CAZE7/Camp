/**
 * IndexNow-Ping nach einem erfolgreichen Produktions-Deploy.
 *
 *   node scripts/seo/pingIndexNow.mjs list ./out/sitemap.xml
 *     schreibt `urls=<base64-json>` nach stdout (für $GITHUB_OUTPUT).
 *
 *   INDEXNOW_URLS_B64=… node scripts/seo/pingIndexNow.mjs ping
 *     POSTet die URLs an api.indexnow.org. HTTP-Fehler, leere Listen und
 *     Netzwerkfehler werden geloggt; der Prozess endet immer mit 0.
 *     Der Deploy-Schritt setzt zusätzlich continue-on-error.
 */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const INDEXNOW_HOST = '12v-planer.de';
export const INDEXNOW_KEY = '37ce9e92b31c0d6f334d4d4a57b4f225';
export const INDEXNOW_KEY_FILE = `public/${INDEXNOW_KEY}.txt`;
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
export const INDEXNOW_KEY_LOCATION = `https://${INDEXNOW_HOST}/${INDEXNOW_KEY}.txt`;

/** `<loc>`-Einträge, deren Host exakt `host` ist. Reihenfolge wie in der Sitemap. */
export function urlsFromSitemapXml(xml, host = INDEXNOW_HOST) {
  const urls = [];
  for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const raw = match[1]?.trim() ?? '';
    try {
      const parsed = new URL(raw);
      if (parsed.hostname === host) urls.push(parsed.href);
    } catch {
      // Kaputte loc-Zeile auslassen — der Ping soll daran nicht scheitern.
    }
  }
  return urls;
}

export function indexNowPayload(urls, key = INDEXNOW_KEY) {
  return {
    host: INDEXNOW_HOST,
    key,
    keyLocation: INDEXNOW_KEY_LOCATION,
    urlList: urls,
  };
}

/**
 * @param {typeof fetch} fetchImpl
 * @param {ReturnType<typeof indexNowPayload>} payload
 */
export async function postIndexNow(payload, fetchImpl = fetch) {
  const response = await fetchImpl(INDEXNOW_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.text();
  return { status: response.status, body };
}

function readKey() {
  return readFileSync(INDEXNOW_KEY_FILE, 'utf8').trim();
}

/**
 * @param {string[]} argv
 * @param {{ log: (message: string) => void, fetchImpl?: typeof fetch, env?: Record<string, string | undefined> }} io
 */
export async function runIndexNow(argv, io) {
  const command = argv[2];
  try {
    if (command === 'list') {
      const file = argv[3];
      if (!file) throw new Error('list erwartet den Pfad zur sitemap.xml');
      const urls = urlsFromSitemapXml(readFileSync(file, 'utf8'));
      const encoded = Buffer.from(JSON.stringify(urls), 'utf8').toString('base64');
      io.log(`urls=${encoded}`);
      return 0;
    }

    if (command === 'ping') {
      const encoded = io.env?.INDEXNOW_URLS_B64 ?? '';
      if (!encoded.trim()) {
        io.log('IndexNow: keine URL-Liste (INDEXNOW_URLS_B64 leer) — kein Ping.');
        return 0;
      }
      const parsed = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
      if (!Array.isArray(parsed) || parsed.some((entry) => typeof entry !== 'string')) {
        io.log('IndexNow: URL-Liste ist kein String-Array — kein Ping.');
        return 0;
      }
      const urls = parsed.filter((entry) => {
        try {
          return new URL(entry).hostname === INDEXNOW_HOST;
        } catch {
          return false;
        }
      });
      if (urls.length === 0) {
        io.log('IndexNow: keine URLs für 12v-planer.de — kein Ping.');
        return 0;
      }
      const key = readKey();
      const payload = indexNowPayload(urls, key);
      const result = await postIndexNow(payload, io.fetchImpl);
      io.log(
        `IndexNow: HTTP ${result.status} für ${urls.length} URLs. Antwort: ${result.body.slice(0, 2000)}`
      );
      if (result.status < 200 || result.status >= 300) {
        io.log(`IndexNow: Status ${result.status} wird toleriert, der Deploy läuft weiter.`);
      }
      return 0;
    }

    io.log('IndexNow: unbekannter Befehl (erwartet list oder ping) — kein Ping.');
    return 0;
  } catch (error) {
    io.log(
      `IndexNow fehlgeschlagen, Deploy läuft weiter: ${error instanceof Error ? error.message : String(error)}`
    );
    return 0;
  }
}

const isCli = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  const code = await runIndexNow(process.argv, {
    log: (message) => {
      process.stdout.write(`${message}\n`);
    },
    env: process.env,
  });
  process.exitCode = code;
}
