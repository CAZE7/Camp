/**
 * Deploy-Wächter für die GA4-Datenschutzfreigabe.
 *
 * `app/datenschutz/page.tsx` ist öffentlich. Ein offener Aufbewahrungsplatzhalter
 * oder eine Teil-/Fehlkonfiguration der GA4-Freigabe darf nicht ausgeliefert
 * werden. Die Prüfung läuft im Quality-Gate (`quality.yml`) und im
 * Deploy-Workflow (`deploy.yml`) mit `PRIVACY_NOTICE_GATE=block`; lokal meldet
 * der Default `warn`.
 *
 * Drei explizite Zustände:
 * - `released`: Aufbewahrungsfrist (positive Ganzzahl) + rechtliche Freigabe
 *   gesetzt, keine Platzhalter in `app/datenschutz/page.tsx`.
 * - `disabled`: GA4 explizit deaktiviert (`retentionMonths: null`,
 *   `legallyReviewed: false`) und keine Platzhalter in `app/datenschutz/page.tsx`
 *   — Google Analytics bleibt zur Laufzeit vollständig inaktiv, Deploy läuft
 *   mit deutlicher Warnung durch.
 * - `blocked`: Launch-Platzhalter in `app/datenschutz/page.tsx` oder ungültige /
 *   teilfertige GA4-Konfiguration — `PRIVACY_NOTICE_GATE=block` stoppt den Deploy.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GA4_PRIVACY_CONFIG, isGa4ReleaseConfigured, type Ga4PrivacyConfig } from '../../lib/sitePrivacy';

export const PRIVACY_CONFIG_PATH = 'lib/sitePrivacy.ts';
export const PRIVACY_PAGE_PATH = 'app/datenschutz/page.tsx';

export type PrivacyGateMode = 'warn' | 'block';

export type PrivacyNoticeStatus = 'released' | 'disabled' | 'blocked';

export type PrivacyNoticeCheck = {
  status: PrivacyNoticeStatus;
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

function isValidRetentionMonths(value: number | null): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isExplicitlyDisabled(config: Ga4PrivacyConfig): boolean {
  return config.retentionMonths === null && config.legallyReviewed === false;
}

function readPrivacyPageSource(): string {
  return readFileSync(resolve(process.cwd(), PRIVACY_PAGE_PATH), 'utf8');
}

export function checkPrivacyNotice(
  config: Ga4PrivacyConfig = GA4_PRIVACY_CONFIG,
  privacyPageSource: string = readPrivacyPageSource()
): PrivacyNoticeCheck {
  const hasPlaceholder = hasUnreleasedPlaceholder(privacyPageSource);
  const validRetention = isValidRetentionMonths(config.retentionMonths);
  const missing: string[] = [];

  if (!validRetention) {
    missing.push(
      config.retentionMonths === null ? 'GA4-Aufbewahrungsfrist' : 'ungültige GA4-Aufbewahrungsfrist'
    );
  }
  if (!config.legallyReviewed) missing.push('rechtliche Freigabe');
  if (hasPlaceholder) missing.push('Platzhalter in der Datenschutzerklärung');

  if (!hasPlaceholder && isGa4ReleaseConfigured(config)) {
    return {
      status: 'released',
      missing,
      ok: true,
      message: `GA4-Datenschutzfreigabe vollständig: ${config.retentionMonths} Monate, rechtlich geprüft.`,
    };
  }

  if (!hasPlaceholder && isExplicitlyDisabled(config)) {
    return {
      status: 'disabled',
      missing,
      ok: true,
      message:
        `GA4-Datenschutz: Google Analytics ist explizit deaktiviert (${missing.join(', ')} offen; keine Platzhalter in ${PRIVACY_PAGE_PATH}).\n` +
        `Google Analytics bleibt auf der Live-Domain vollständig inaktiv, bis beide Angaben in ${PRIVACY_CONFIG_PATH} eingetragen und rechtlich geprüft sind.`,
    };
  }

  return {
    status: 'blocked',
    missing,
    ok: false,
    message:
      `GA4-Datenschutzfreigabe unvollständig oder ungültig: ${missing.join(', ')}.\n` +
      `Angaben und Freigabe gehören in ${PRIVACY_CONFIG_PATH}; sichtbarer Text in ${PRIVACY_PAGE_PATH}.\n` +
      'Dieser Zustand darf nicht ausgeliefert werden.',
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
  if (result.status === 'released') {
    return {
      exitCode: 0,
      annotation: null,
      summary: `### GA4-Datenschutz\n\n✅ Vollständig freigegeben.\n`,
    };
  }

  if (result.status === 'disabled') {
    const list = result.missing.map((item) => `- ${item}`).join('\n');
    return {
      exitCode: 0,
      annotation: `::warning title=GA4 deaktiviert::Google Analytics bleibt auf der Live-Domain inaktiv (${result.missing.join(', ')} offen) — siehe ${PRIVACY_CONFIG_PATH}`,
      summary:
        `### GA4-Datenschutz\n\n` +
        `⚠️ **GA4 bleibt deaktiviert** — Google Analytics ist zur Laufzeit vollständig inaktiv und \`${PRIVACY_PAGE_PATH}\` enthält keine Platzhalter.\n\n` +
        `Für eine spätere Aktivierung noch offen:\n\n${list}\n\n` +
        `ℹ️ Deploy läuft weiter (\`PRIVACY_NOTICE_GATE=${mode}\`), solange GA4 explizit deaktiviert ist.\n`,
    };
  }

  const list = result.missing.map((item) => `- ${item}`).join('\n');
  const consequence =
    mode === 'block'
      ? '🛑 **Deploy gestoppt** (`PRIVACY_NOTICE_GATE=block`): Platzhalter entfernen bzw. Konfiguration in `lib/sitePrivacy.ts` korrigieren und erneut deployen.'
      : '⚠️ Deploy läuft weiter (`PRIVACY_NOTICE_GATE=warn`) — blockierten Zustand vor Livegang korrigieren.';

  return {
    exitCode: mode === 'block' ? 1 : 0,
    annotation:
      mode === 'block'
        ? `::error title=GA4-Datenschutz blockiert::${result.missing.join(', ')} — siehe ${PRIVACY_CONFIG_PATH} / ${PRIVACY_PAGE_PATH}`
        : `::warning title=GA4-Datenschutz unvollständig::${result.missing.join(', ')} — siehe ${PRIVACY_CONFIG_PATH}`,
    summary: `### GA4-Datenschutz\n\n❗ Blockierter Zustand:\n\n${list}\n\n${consequence}\n`,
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
