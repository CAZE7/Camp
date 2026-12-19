/**
 * Deploy-Wächter für die GA4-Datenschutzfreigabe.
 *
 * `app/datenschutz/page.tsx` ist öffentlich. Ein offener Aufbewahrungsplatzhalter
 * oder eine fehlende rechtliche Freigabe darf nicht zusammen mit einem aktiven
 * Google-Tag ausgeliefert werden. Die Prüfung läuft im Deploy-Workflow mit
 * `PRIVACY_NOTICE_GATE=block`; lokal und in PRs meldet der Default `warn`.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GA4_PRIVACY_CONFIG, isGa4ReleaseConfigured, type Ga4PrivacyConfig } from '../../lib/sitePrivacy';

export const PRIVACY_CONFIG_PATH = 'lib/sitePrivacy.ts';
export const PRIVACY_PAGE_PATH = 'app/datenschutz/page.tsx';

export type PrivacyGateMode = 'warn' | 'block';

export type PrivacyNoticeCheck = {
  missing: string[];
  ok: boolean;
  message: string;
};

export type PrivacyGateDecision = {
  exitCode: 0 | 1;
  annotation: string | null;
  summary: string;
};

const PLACEHOLDER_PATTERNS: readonly RegExp[] = [
  /\bTODO\b/i,
  /vor dem Livegang/i,
  /wird vor dem Livegang hier ergänzt/i,
];

/** Reiner Textcheck, damit der Wächter ohne Datei-I/O testbar bleibt. */
function hasUnreleasedPlaceholder(source: string): boolean {
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(source));
}

function readPrivacyPageSource(): string {
  return readFileSync(resolve(process.cwd(), PRIVACY_PAGE_PATH), 'utf8');
}

export function checkPrivacyNotice(
  config: Ga4PrivacyConfig = GA4_PRIVACY_CONFIG,
  privacyPageSource: string = readPrivacyPageSource()
): PrivacyNoticeCheck {
  const missing: string[] = [];
  if (
    typeof config.retentionMonths !== 'number' ||
    !Number.isInteger(config.retentionMonths) ||
    config.retentionMonths <= 0
  ) {
    missing.push('GA4-Aufbewahrungsfrist');
  }
  if (!config.legallyReviewed) missing.push('rechtliche Freigabe');
  if (hasUnreleasedPlaceholder(privacyPageSource)) missing.push('Platzhalter in der Datenschutzerklärung');

  if (!isGa4ReleaseConfigured(config) || hasUnreleasedPlaceholder(privacyPageSource)) {
    return {
      missing,
      ok: false,
      message:
        `GA4-Datenschutzfreigabe unvollständig: ${missing.join(', ')}.\n` +
        `Angaben und Freigabe gehören in ${PRIVACY_CONFIG_PATH}; sichtbarer Text in ${PRIVACY_PAGE_PATH}.\n` +
        'Bis dahin bleibt Google Analytics auf der Live-Domain deaktiviert.',
    };
  }

  return {
    missing,
    ok: true,
    message: `GA4-Datenschutzfreigabe vollständig: ${config.retentionMonths} Monate, rechtlich geprüft.`,
  };
}

export function privacyGateModeFromEnv(env: Record<string, string | undefined> = process.env): {
  mode: PrivacyGateMode;
  notice: string | null;
} {
  const raw = (env.PRIVACY_NOTICE_GATE ?? '').trim().toLowerCase();
  if (raw === 'block') return { mode: 'block', notice: null };
  if (raw === '' || raw === 'warn') return { mode: 'warn', notice: null };
  return {
    mode: 'warn',
    notice: `PRIVACY_NOTICE_GATE='${raw}' ist unbekannt (erwartet: warn | block) — gemeldet wird mit 'warn'.`,
  };
}

export function decidePrivacyNoticeGate(params: {
  result: PrivacyNoticeCheck;
  mode: PrivacyGateMode;
}): PrivacyGateDecision {
  const { result, mode } = params;
  if (result.ok) {
    return {
      exitCode: 0,
      annotation: null,
      summary: `### GA4-Datenschutz\n\n✅ Vollständig freigegeben.\n`,
    };
  }

  const list = result.missing.map((item) => `- ${item}`).join('\n');
  const consequence =
    mode === 'block'
      ? '🛑 **Deploy gestoppt** (`PRIVACY_NOTICE_GATE=block`): Angaben eintragen, rechtlich prüfen und erneut deployen.'
      : '⚠️ Deploy läuft weiter (`PRIVACY_NOTICE_GATE=warn`) — GA4 bleibt bis zur Freigabe deaktiviert.';

  return {
    exitCode: mode === 'block' ? 1 : 0,
    annotation: `::warning title=GA4-Datenschutz unvollständig::${result.missing.join(', ')} — siehe ${PRIVACY_CONFIG_PATH}`,
    summary: `### GA4-Datenschutz\n\n❗ Unvollständig:\n\n${list}\n\n${consequence}\n`,
  };
}

function main(): void {
  const { mode, notice } = privacyGateModeFromEnv();
  const result = checkPrivacyNotice();
  const decision = decidePrivacyNoticeGate({ result, mode });

  if (notice) console.log(`[privacy-notice] ${notice}`);
  console.log(`[privacy-notice] ${result.message}`);
  if (decision.annotation) console.log(decision.annotation);

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) appendFileSync(summaryPath, `${decision.summary}\n`);
  process.exitCode = decision.exitCode;
}

const invokedPath = process.argv[1];
if (invokedPath && resolve(invokedPath) === fileURLToPath(import.meta.url)) {
  main();
}
