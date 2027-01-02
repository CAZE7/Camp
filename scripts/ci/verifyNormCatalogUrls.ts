/**
 * Live-HTTP-Wächter für `NORM_CATALOG` (`lib/seo/normCatalog.ts`).
 *
 * Prüft vor dem Deploy (oder manuell lokal), ob die offiziellen Herausgeber-URLs
 * im Normenkatalog erreichbar sind oder dauerhaft weggefallen sind (HTTP 404/410).
 *
 * Stufe — konfigurierbar über `NORM_URLS_GATE`:
 *   - `warn` (Default im Skript): meldet bestätigte tote URLs (HTTP 404/410)
 *     über GitHub-Actions-Annotationen (`::warning::`) sowie eine Markdown-Tabelle
 *     in `$GITHUB_STEP_SUMMARY` und beendet sich mit Exit-Code `0`.
 *   - `block`: stoppt den Deploy mit Exit-Code `1` (und `::error::`), sobald
 *     mindestens eine URL mit bestätigtem HTTP 404 oder 410 antwortet.
 *
 * HTTP 403 (z. B. Cloudflare-Challenge bei ISO), HTTP 429 (Rate-Limit),
 * Serverfehler (5xx) sowie Netzwerkfehler/Timeouts werden als `inconclusive`
 * protokolliert und blockieren auch im `block`-Modus nicht.
 *
 * Aufruf (CI):    npx tsx scripts/ci/verifyNormCatalogUrls.ts
 * Aufruf (lokal): npm run ci:verify-norm-urls
 */
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { NORM_CATALOG, type NormEntry } from '../../lib/seo/normCatalog';

export const DEFAULT_NORM_URL_TIMEOUT_MS = 10_000;

export type NormUrlCheckStatus = 'ok' | 'fail' | 'inconclusive';

/**
 * `warn` meldet bestätigte tote Links (404/410), `block` stoppt den Deploy.
 * Default ist `warn` — ein unbekannter Wert fällt auf `warn` zurück und meldet das.
 */
export type NormUrlsGateMode = 'warn' | 'block';

export type NormUrlCheckItem = {
  id: string;
  code: string;
  publisher: string;
  url: string;
  status: NormUrlCheckStatus;
  httpStatus?: number;
  summary: string;
  warningTitle?: string;
  warningMessage?: string;
};

export type NormUrlsDecision = {
  exitCode: 0 | 1;
  mode: NormUrlsGateMode;
  items: NormUrlCheckItem[];
  annotations: string[];
  summary: string;
};

/** Liest die Gate-Stufe aus der Umgebung; Unbekanntes fällt auf `warn` (mit Hinweis). */
export function normUrlsGateModeFromEnv(env: Readonly<Record<string, string | undefined>> = process.env): {
  mode: NormUrlsGateMode;
  /** Nur gesetzt, wenn der Env-Wert nicht erkannt wurde. */
  notice: string | null;
} {
  const raw = (env.NORM_URLS_GATE ?? '').trim().toLowerCase();
  if (raw === 'block') return { mode: 'block', notice: null };
  if (raw === '' || raw === 'warn') return { mode: 'warn', notice: null };
  return {
    mode: 'warn',
    notice: `NORM_URLS_GATE='${raw}' ist unbekannt (erwartet: warn | block) — gemeldet wird mit 'warn'.`,
  };
}

/**
 * Klassifiziert HTTP-Statuscodes externer Norm-Herausgeber:
 *   - 2xx -> `ok`
 *   - 404, 410 -> `fail` (bestätigt toter/entfernter Endpunkt)
 *   - 403, 429 und sonstige Statuscodes -> `inconclusive` (Bot-Schutz, Rate-Limit, temporär)
 */
export function classifyNormHttpStatus(
  status: number,
  label: string
): { status: NormUrlCheckStatus; reason: string } {
  if (status >= 200 && status < 300) {
    return { status: 'ok', reason: `HTTP ${status} (${label}).` };
  }
  if (status === 404 || status === 410) {
    return {
      status: 'fail',
      reason: `HTTP ${status} — Zielseite bei ${label} nicht mehr vorhanden.`,
    };
  }
  if (status === 403 || status === 429) {
    return {
      status: 'inconclusive',
      reason: `HTTP ${status} (Zugriffsschutz/Rate-Limit bei ${label}) — nicht abschließend prüfbar, kein Deploy-Fehler.`,
    };
  }
  return {
    status: 'inconclusive',
    reason: `HTTP ${status} (${label}) — nicht abschließend prüfbar, kein Deploy-Fehler.`,
  };
}

/** Prüft eine einzelne Norm-Katalog-URL per HTTP-GET. */
export async function probeNormCatalogUrl(params: {
  entry: Pick<NormEntry, 'id' | 'code' | 'publisher' | 'url'>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<NormUrlCheckItem> {
  const { entry } = params;
  const fetchImpl = params.fetchImpl ?? fetch;
  const timeoutMs = params.timeoutMs ?? DEFAULT_NORM_URL_TIMEOUT_MS;

  try {
    const response = await fetchImpl(entry.url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'User-Agent': '12v-planer-norm-catalog-url-check',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    const classification = classifyNormHttpStatus(response.status, entry.publisher);
    if (classification.status === 'fail') {
      return {
        id: entry.id,
        code: entry.code,
        publisher: entry.publisher,
        url: entry.url,
        status: 'fail',
        httpStatus: response.status,
        summary: classification.reason,
        warningTitle: `Tote Norm-URL (${entry.id})`,
        warningMessage: `${entry.code} (${entry.publisher}) antwortete mit HTTP ${response.status}: ${entry.url}`,
      };
    }

    return {
      id: entry.id,
      code: entry.code,
      publisher: entry.publisher,
      url: entry.url,
      status: classification.status,
      httpStatus: response.status,
      summary: classification.reason,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      id: entry.id,
      code: entry.code,
      publisher: entry.publisher,
      url: entry.url,
      status: 'inconclusive',
      summary: `Netzwerkfehler/Timeout bei ${entry.publisher} (${message}) — nicht prüfbar, kein Deploy-Fehler.`,
    };
  }
}

/**
 * Übersetzt alle Einzelergebnisse + Gate-Stufe in Annotationen, Markdown-Summary
 * und Exit-Code.
 *
 * Exit-Code `1` entsteht ausschließlich bei `mode === 'block'` und mindestens
 * einem bestätigten Befund (`status === 'fail'`, d. h. HTTP 404/410).
 */
export function decideNormCatalogUrls(
  items: readonly NormUrlCheckItem[],
  mode: NormUrlsGateMode = 'warn'
): NormUrlsDecision {
  const hasConfirmedFailure = items.some((item) => item.status === 'fail');
  const shouldBlock = mode === 'block' && hasConfirmedFailure;
  const annotationLevel = shouldBlock ? 'error' : 'warning';

  const annotations: string[] = [];
  for (const item of items) {
    if (item.status === 'fail' && item.warningTitle && item.warningMessage) {
      annotations.push(`::${annotationLevel} title=${item.warningTitle}::${item.warningMessage}`);
    }
  }

  const iconFor = (status: NormUrlCheckStatus): string => {
    if (status === 'ok') return '✅ OK';
    if (status === 'fail') return '❌ Fehler (404/410)';
    return 'ℹ️ Nicht prüfbar';
  };

  const rows = items
    .map((item) => `| \`${item.id}\` | ${item.publisher} | ${iconFor(item.status)} | ${item.summary} |`)
    .join('\n');

  const consequence = !hasConfirmedFailure
    ? ''
    : shouldBlock
      ? '\n🛑 **Deploy gestoppt** (`NORM_URLS_GATE=block`): bestätigte tote Norm-URLs (HTTP 404/410) in `lib/seo/normCatalog.ts` aktualisieren.\n'
      : '\n⚠️ Deploy läuft weiter (`NORM_URLS_GATE=warn`) — bestätigte tote Norm-URLs (HTTP 404/410) in `lib/seo/normCatalog.ts` prüfen.\n';

  const summary =
    `### Norm-Katalog URL-Prüfung\n\n` +
    `| Norm-ID | Herausgeber | Status | Details |\n` +
    `| --- | --- | --- | --- |\n` +
    `${rows}\n${consequence}`;

  return {
    exitCode: shouldBlock ? 1 : 0,
    mode,
    items: [...items],
    annotations,
    summary,
  };
}

/** Prüft alle (oder übergebene) Einträge aus `NORM_CATALOG`. */
export async function runNormCatalogUrlCheck(
  params: {
    entries?: readonly Pick<NormEntry, 'id' | 'code' | 'publisher' | 'url'>[];
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    mode?: NormUrlsGateMode;
  } = {}
): Promise<NormUrlsDecision> {
  const entries = params.entries ?? Object.values(NORM_CATALOG);
  const mode = params.mode ?? 'warn';

  const items = await Promise.all(
    entries.map((entry) =>
      probeNormCatalogUrl({
        entry,
        fetchImpl: params.fetchImpl,
        timeoutMs: params.timeoutMs,
      })
    )
  );

  return decideNormCatalogUrls(items, mode);
}

async function main(): Promise<void> {
  const { mode, notice } = normUrlsGateModeFromEnv();
  const decision = await runNormCatalogUrlCheck({ mode });

  if (notice) {
    console.log(`[norm-urls] ${notice}`);
  }
  for (const item of decision.items) {
    console.log(`[norm-urls] [${item.status.toUpperCase()}] ${item.id} (${item.url}): ${item.summary}`);
  }
  for (const annotation of decision.annotations) {
    console.log(annotation);
  }

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    appendFileSync(summaryPath, `${decision.summary}\n`);
  }

  process.exitCode = decision.exitCode;
}

const invokedPath = process.argv[1];
if (invokedPath && resolve(invokedPath) === fileURLToPath(import.meta.url)) {
  void main();
}
