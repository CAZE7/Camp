/**
 * Reziprozitäts-Wächter für `Organization.sameAs`.
 *
 * Prüft im **Deploy**-Workflow (`.github/workflows/deploy.yml`, Job `build`,
 * vor dem Build), ob die externen Identitätssignale mit der Auslieferung unter
 * `12v-planer.de` übereinstimmen:
 *   1. Ist `NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY` gesetzt, solange ein
 *      Pinterest-Profil in `ORGANIZATION_SAME_AS` steht?
 *   2. Stimmen `description`, `homepage` und `topics` des GitHub-Repositories
 *      (`CAZE7/Camp`) mit `package.json` überein?
 *
 * Stufe — konfigurierbar über `SAMEAS_RECIPROCITY_GATE`:
 *   - `warn` (Default im Skript): meldet Abweichungen über GitHub-Actions-
 *     Annotationen (`::warning::`) sowie eine Markdown-Tabelle in
 *     `$GITHUB_STEP_SUMMARY` und beendet sich mit Exit-Code `0`.
 *   - `block`: stoppt den Deploy mit Exit-Code `1` (und `::error::`), sobald
 *     mindestens eine bestätigte Abweichung (`status: 'warn'`) vorliegt
 *     (z. B. GitHub-Metadaten-Drift oder leeres `NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY`).
 *
 * HTTP 403, Rate-Limits (HTTP 429), Netzwerkfehler externer Hosts sowie manuelle
 * Profilprüfungen (Reddit / Pinterest) werden stets als `inconclusive`
 * protokolliert und bleiben auch im `block`-Modus bei Exit-Code `0`.
 *
 * Aufruf (CI):    npx tsx scripts/ci/verifySameAsReciprocity.ts
 * Aufruf (lokal): npm run ci:verify-sameas-reciprocity
 * Doku:           docs/seo/SAMEAS-RECIPROCITY.md
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ORGANIZATION_SAME_AS } from '../../lib/site';

export const RECIPROCITY_DOC_PATH = 'docs/seo/SAMEAS-RECIPROCITY.md';
export const DEFAULT_GITHUB_REPO = 'CAZE7/Camp';

export type CheckStatus = 'ok' | 'warn' | 'inconclusive';

/**
 * `warn` meldet, `block` stoppt den Deploy bei bestätigter Drift (`status: 'warn'`).
 * Default ist `warn` — ein unbekannter Wert fällt auf `warn` zurück und meldet das.
 */
export type ReciprocityGateMode = 'warn' | 'block';

export type ReciprocityCheckItem = {
  id: 'pinterest-domain-verify' | 'github-repo-metadata' | 'external-profiles';
  label: string;
  status: CheckStatus;
  summary: string;
  warningTitle?: string;
  warningMessage?: string;
};

export type CanonicalPackageMetadata = {
  repo: string;
  description: string;
  homepage: string;
  keywords: string[];
};

export type LiveGithubRepoMetadata = {
  description: string | null;
  homepage: string | null;
  topics: string[];
};

export type FetchGithubRepoResult =
  | { kind: 'ok'; data: LiveGithubRepoMetadata }
  | { kind: 'inconclusive'; statusCode?: number; reason: string };

export type ReciprocityDecision = {
  exitCode: 0 | 1;
  mode: ReciprocityGateMode;
  items: ReciprocityCheckItem[];
  annotations: string[];
  summary: string;
};

/** Liest die Gate-Stufe aus der Umgebung; Unbekanntes fällt auf `warn` (mit Hinweis). */
export function reciprocityGateModeFromEnv(env: Readonly<Record<string, string | undefined>> = process.env): {
  mode: ReciprocityGateMode;
  /** Nur gesetzt, wenn der Env-Wert nicht erkannt wurde. */
  notice: string | null;
} {
  const raw = (env.SAMEAS_RECIPROCITY_GATE ?? '').trim().toLowerCase();
  if (raw === 'block') return { mode: 'block', notice: null };
  if (raw === '' || raw === 'warn') return { mode: 'warn', notice: null };
  return {
    mode: 'warn',
    notice: `SAMEAS_RECIPROCITY_GATE='${raw}' ist unbekannt (erwartet: warn | block) — gemeldet wird mit 'warn'.`,
  };
}

/** Normalisiert Topics/Keywords für einen eindeutigen Mengenvergleich. */
export function normalizeTopics(entries: readonly string[]): string[] {
  return [
    ...new Set(entries.map((entry) => entry.trim().toLowerCase()).filter((entry) => entry.length > 0)),
  ].sort();
}

/** Extrahiert `owner/repo` aus einer GitHub-URL (oder liefert `null`). */
export function parseGithubRepoSlug(urlString: string): string | null {
  try {
    const cleaned = urlString.replace(/^git\+/, '').replace(/\.git$/i, '');
    const parsed = new URL(cleaned);
    if (parsed.hostname.toLowerCase() !== 'github.com') return null;
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    return `${parts[0]}/${parts[1]}`;
  } catch {
    return null;
  }
}

/** Prüft, ob die `sameAs`-Liste ein Pinterest-Profil enthält. */
export function hasPinterestSameAs(sameAs: readonly string[]): boolean {
  return sameAs.some((entry) => {
    try {
      const host = new URL(entry).hostname.toLowerCase();
      return host === 'pinterest.com' || host.endsWith('.pinterest.com');
    } catch {
      return false;
    }
  });
}

/**
 * Klassifiziert HTTP-Antworten externer Hosts (GitHub API, Reddit, etc.).
 * HTTP 403 und HTTP 429 gelten ausdrücklich als `inconclusive` (kein Fehler).
 */
export function classifyExternalHttpStatus(
  status: number,
  hostLabel: string
): { status: 'ok' | 'inconclusive'; reason: string } {
  if (status >= 200 && status < 300) {
    return { status: 'ok', reason: `${hostLabel} antwortete mit HTTP ${status}.` };
  }
  if (status === 403 || status === 429) {
    return {
      status: 'inconclusive',
      reason: `${hostLabel} antwortete mit HTTP ${status} (Zugriff/Rate-Limit) — nicht prüfbar, kein Deploy-Fehler.`,
    };
  }
  return {
    status: 'inconclusive',
    reason: `${hostLabel} antwortete mit HTTP ${status} — Prüfung nicht abschließend möglich, kein Deploy-Fehler.`,
  };
}

/** Liest kanonische Projektmetadaten aus `package.json`. */
export function readCanonicalPackageMetadata(packageJsonPath: string): CanonicalPackageMetadata {
  const raw = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as {
    description?: unknown;
    homepage?: unknown;
    keywords?: unknown;
    repository?: unknown;
  };
  const description = typeof raw.description === 'string' ? raw.description.trim() : '';
  const homepage = typeof raw.homepage === 'string' ? raw.homepage.trim() : '';
  const keywords = Array.isArray(raw.keywords)
    ? normalizeTopics(raw.keywords.filter((item): item is string => typeof item === 'string'))
    : [];

  let repo = DEFAULT_GITHUB_REPO;
  if (typeof raw.repository === 'string') {
    repo = parseGithubRepoSlug(raw.repository) ?? DEFAULT_GITHUB_REPO;
  } else if (raw.repository && typeof raw.repository === 'object') {
    const repoUrl = (raw.repository as { url?: unknown }).url;
    if (typeof repoUrl === 'string') {
      repo = parseGithubRepoSlug(repoUrl) ?? DEFAULT_GITHUB_REPO;
    }
  }

  return { repo, description, homepage, keywords };
}

const PINTEREST_DOMAIN_VERIFY_TOKEN_RE = /^[A-Za-z0-9_-]+$/;

/**
 * Prüft, ob ein Pinterest-Domain-Verifizierungstoken das erwartete nackte
 * Token-Format hat (keine `<meta>`-Tags, Anführungszeichen oder Leerzeichen).
 */
export function isValidPinterestDomainVerifyToken(value: string): boolean {
  return PINTEREST_DOMAIN_VERIFY_TOKEN_RE.test(value);
}

/** Prüft, ob `NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY` gesetzt und gültig formatiert ist. */
export function checkPinterestDomainVerify(params: {
  sameAs?: readonly string[];
  verifyToken?: string | null;
}): ReciprocityCheckItem {
  const sameAs = params.sameAs ?? ORGANIZATION_SAME_AS;
  const rawToken = params.verifyToken ?? '';
  const token = rawToken.trim();

  if (!hasPinterestSameAs(sameAs)) {
    return {
      id: 'pinterest-domain-verify',
      label: 'Pinterest Domain Verify (`p:domain_verify`)',
      status: 'ok',
      summary: 'Kein Pinterest-Profil in `Organization.sameAs` — Variable nicht erforderlich.',
    };
  }

  if (token.length === 0) {
    return {
      id: 'pinterest-domain-verify',
      label: 'Pinterest Domain Verify (`p:domain_verify`)',
      status: 'warn',
      summary:
        '`NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY` ist leer, obwohl ein Pinterest-Profil in `Organization.sameAs` steht. ' +
        `Checkliste: \`${RECIPROCITY_DOC_PATH}\`.`,
      warningTitle: 'Pinterest-Domain-Verifizierung fehlt',
      warningMessage:
        'NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY ist leer, während Organization.sameAs ein Pinterest-Profil enthält. ' +
        `Repository-Variable setzen (siehe ${RECIPROCITY_DOC_PATH}).`,
    };
  }

  if (!isValidPinterestDomainVerifyToken(rawToken)) {
    return {
      id: 'pinterest-domain-verify',
      label: 'Pinterest Domain Verify (`p:domain_verify`)',
      status: 'warn',
      summary:
        '`NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY` ist ungültig formatiert (nur den nackten Token-Wert ohne `<meta>`-Tag, Anführungszeichen oder Leerzeichen setzen). ' +
        `Checkliste: \`${RECIPROCITY_DOC_PATH}\`.`,
      warningTitle: 'Pinterest-Domain-Verifizierung ungültig',
      warningMessage:
        'NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY enthält ein ungültiges Format (erwartet wird nur der nackte Token-Wert ohne HTML-Tag, Anführungszeichen oder Leerzeichen). ' +
        `Repository-Variable korrigieren (siehe ${RECIPROCITY_DOC_PATH}).`,
    };
  }

  return {
    id: 'pinterest-domain-verify',
    label: 'Pinterest Domain Verify (`p:domain_verify`)',
    status: 'ok',
    summary:
      '`NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY` ist gesetzt; `<meta name="p:domain_verify">` wird gerendert.',
  };
}

/** Vergleicht Live-GitHub-Metadaten mit `package.json`. */
export function compareGithubRepoMetadata(params: {
  canonical: CanonicalPackageMetadata;
  live: LiveGithubRepoMetadata;
}): ReciprocityCheckItem {
  const { canonical, live } = params;
  const diffs: string[] = [];

  const liveDescription = (live.description ?? '').trim();
  if (liveDescription !== canonical.description) {
    diffs.push(
      `description weicht ab (GitHub: ${liveDescription ? `"${liveDescription}"` : 'leer'}, package.json: "${canonical.description}")`
    );
  }

  const liveHomepage = (live.homepage ?? '').trim();
  if (liveHomepage !== canonical.homepage) {
    diffs.push(
      `homepage weicht ab (GitHub: ${liveHomepage ? `"${liveHomepage}"` : 'leer'}, package.json: "${canonical.homepage}")`
    );
  }

  const liveTopics = normalizeTopics(live.topics);
  const expectedTopics = normalizeTopics(canonical.keywords);
  const missingTopics = expectedTopics.filter((topic) => !liveTopics.includes(topic));
  const extraTopics = liveTopics.filter((topic) => !expectedTopics.includes(topic));
  if (missingTopics.length > 0 || extraTopics.length > 0) {
    const parts: string[] = [];
    if (missingTopics.length > 0) parts.push(`fehlend: ${missingTopics.join(', ')}`);
    if (extraTopics.length > 0) parts.push(`zusätzlich: ${extraTopics.join(', ')}`);
    diffs.push(`topics weichen ab (${parts.join('; ')})`);
  }

  if (diffs.length === 0) {
    return {
      id: 'github-repo-metadata',
      label: `GitHub-Metadaten (\`${canonical.repo}\`)`,
      status: 'ok',
      summary: `description, homepage (\`${canonical.homepage}\`) und ${expectedTopics.length} Topics stimmen mit \`package.json\` überein.`,
    };
  }

  const detailText = diffs.join('; ');
  return {
    id: 'github-repo-metadata',
    label: `GitHub-Metadaten (\`${canonical.repo}\`)`,
    status: 'warn',
    summary:
      `Abweichung zu \`package.json\`: ${detailText}. ` +
      'Synchronisieren mit `npm run maintenance:sync-github-metadata -- --execute`.',
    warningTitle: `GitHub-Metadaten-Drift (${canonical.repo})`,
    warningMessage:
      `${canonical.repo} weicht von package.json ab: ${detailText}. ` +
      'Lokal synchronisieren via: npm run maintenance:sync-github-metadata -- --execute',
  };
}

/** Fragt GitHub-Repository-Metadaten lesend (`contents: read`) ab. */
export async function fetchGithubRepoMetadata(params: {
  repo: string;
  token?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<FetchGithubRepoResult> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': '12v-planer-sameas-reciprocity-check',
  };
  const token = (params.token ?? '').trim();
  if (token.length > 0) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const response = await fetchImpl(`https://api.github.com/repos/${params.repo}`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    const classification = classifyExternalHttpStatus(response.status, `GitHub API (${params.repo})`);
    if (classification.status !== 'ok') {
      return {
        kind: 'inconclusive',
        statusCode: response.status,
        reason: classification.reason,
      };
    }
    const payload = (await response.json()) as {
      description?: unknown;
      homepage?: unknown;
      topics?: unknown;
    };
    return {
      kind: 'ok',
      data: {
        description: typeof payload.description === 'string' ? payload.description : null,
        homepage: typeof payload.homepage === 'string' ? payload.homepage : null,
        topics: Array.isArray(payload.topics)
          ? payload.topics.filter((topic): topic is string => typeof topic === 'string')
          : [],
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      kind: 'inconclusive',
      reason: `GitHub API (${params.repo}) nicht erreichbar (${message}) — nicht prüfbar, kein Deploy-Fehler.`,
    };
  }
}

/**
 * Übersetzt alle Einzelprüfungen + Gate-Stufe in Annotationen, Markdown-Summary
 * und Exit-Code.
 *
 * Exit-Code `1` entsteht ausschließlich bei `mode === 'block'` und mindestens
 * einem bestätigten Befund (`status === 'warn'`). `inconclusive`-Einträge
 * (HTTP 403/429, Netzwerkfehler, manuelle Profilprüfungen) bleiben bei `0`.
 */
export function decideSameAsReciprocity(
  items: readonly ReciprocityCheckItem[],
  mode: ReciprocityGateMode = 'warn'
): ReciprocityDecision {
  const hasConfirmedDrift = items.some((item) => item.status === 'warn');
  const shouldBlock = mode === 'block' && hasConfirmedDrift;
  const annotationLevel = shouldBlock ? 'error' : 'warning';

  const annotations: string[] = [];
  for (const item of items) {
    if (item.status === 'warn' && item.warningTitle && item.warningMessage) {
      annotations.push(`::${annotationLevel} title=${item.warningTitle}::${item.warningMessage}`);
    }
  }

  const iconFor = (status: CheckStatus): string => {
    if (status === 'ok') return '✅ OK';
    if (status === 'warn') return '⚠️ Warnung';
    return 'ℹ️ Nicht prüfbar';
  };

  const rows = items
    .map((item) => `| ${item.label} | ${iconFor(item.status)} | ${item.summary} |`)
    .join('\n');
  const consequence = !hasConfirmedDrift
    ? ''
    : shouldBlock
      ? '\n🛑 **Deploy gestoppt** (`SAMEAS_RECIPROCITY_GATE=block`): bestätigte Reziprozitäts-Abweichung beheben und erneut deployen.\n'
      : '\n⚠️ Deploy läuft weiter (`SAMEAS_RECIPROCITY_GATE=warn`) — schaltbar auf `SAMEAS_RECIPROCITY_GATE=block`, sobald GitHub-Metadaten und Pinterest-Verifizierung synchronisiert sind.\n';
  const summary =
    `### Organization.sameAs Reziprozität\n\n` +
    `| Prüfung | Status | Details |\n` +
    `| --- | --- | --- |\n` +
    `${rows}\n${consequence}`;

  return {
    exitCode: shouldBlock ? 1 : 0,
    mode,
    items: [...items],
    annotations,
    summary,
  };
}

/** Führt die vollständige Reziprozitätsprüfung aus. */
export async function runSameAsReciprocityCheck(params: {
  canonical: CanonicalPackageMetadata;
  sameAs?: readonly string[];
  pinterestVerifyToken?: string | null;
  githubToken?: string | null;
  fetchImpl?: typeof fetch;
  mode?: ReciprocityGateMode;
}): Promise<ReciprocityDecision> {
  const sameAs = params.sameAs ?? ORGANIZATION_SAME_AS;
  const mode = params.mode ?? 'warn';
  const pinterestCheck = checkPinterestDomainVerify({
    sameAs,
    verifyToken: params.pinterestVerifyToken,
  });

  const githubResponse = await fetchGithubRepoMetadata({
    repo: params.canonical.repo,
    token: params.githubToken,
    fetchImpl: params.fetchImpl,
  });

  const githubCheck: ReciprocityCheckItem =
    githubResponse.kind === 'ok'
      ? compareGithubRepoMetadata({ canonical: params.canonical, live: githubResponse.data })
      : {
          id: 'github-repo-metadata',
          label: `GitHub-Metadaten (\`${params.canonical.repo}\`)`,
          status: 'inconclusive',
          summary: githubResponse.reason,
        };

  const nonGithubProfiles = sameAs.filter((url) => parseGithubRepoSlug(url) === null);
  const externalNotice: ReciprocityCheckItem = {
    id: 'external-profiles',
    label: 'Externe Profile (Reddit / Pinterest)',
    status: 'inconclusive',
    summary:
      nonGithubProfiles.length > 0
        ? `Manuelle Prüfung erforderlich (${nonGithubProfiles.join(', ')}): Plattformen erfordern Anmeldung oder liefern HTTP 403 auf automatisierte Abrufe. Checkliste: \`${RECIPROCITY_DOC_PATH}\`.`
        : 'Keine weiteren externen Profile in `Organization.sameAs`.',
  };

  return decideSameAsReciprocity([pinterestCheck, githubCheck, externalNotice], mode);
}

async function main(): Promise<void> {
  const { mode, notice } = reciprocityGateModeFromEnv();
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const canonical = readCanonicalPackageMetadata(join(repoRoot, 'package.json'));
  const targetRepo = process.env.GITHUB_REPOSITORY?.trim() || canonical.repo;

  const decision = await runSameAsReciprocityCheck({
    canonical: { ...canonical, repo: targetRepo },
    sameAs: ORGANIZATION_SAME_AS,
    pinterestVerifyToken: process.env.NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY ?? '',
    githubToken: process.env.GITHUB_TOKEN ?? '',
    mode,
  });

  if (notice) {
    console.log(`[sameas-reciprocity] ${notice}`);
  }
  for (const item of decision.items) {
    console.log(`[sameas-reciprocity] [${item.status.toUpperCase()}] ${item.label}: ${item.summary}`);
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
