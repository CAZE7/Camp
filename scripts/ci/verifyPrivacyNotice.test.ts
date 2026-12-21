import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { load } from 'js-yaml';
import type { Ga4PrivacyConfig } from '../../lib/sitePrivacy';
import {
  checkPrivacyNotice,
  decidePrivacyNoticeGate,
  privacyGateModeFromEnv,
  PRIVACY_CONFIG_PATH,
  PRIVACY_PAGE_PATH,
} from './verifyPrivacyNotice';

const released: Ga4PrivacyConfig = { retentionMonths: 14, legallyReviewed: true };
const cleanSource = '<p>Speicherdauer: 14 Monate.</p>';

describe('checkPrivacyNotice', () => {
  it('akzeptiert eine echte Frist, Rechtsprüfung und placeholdersfreien Text', () => {
    const result = checkPrivacyNotice(released, cleanSource);
    expect(result.ok).toBe(true);
    expect(result.missing).toEqual([]);
  });

  it('meldet offene Property-Einstellung und fehlende Rechtsprüfung', () => {
    const result = checkPrivacyNotice({ retentionMonths: null, legallyReviewed: false }, cleanSource);
    expect(result.ok).toBe(false);
    expect(result.missing).toContain('GA4-Aufbewahrungsfrist');
    expect(result.missing).toContain('rechtliche Freigabe');
    expect(result.message).toContain(PRIVACY_CONFIG_PATH);
    expect(result.message).toContain(PRIVACY_PAGE_PATH);
  });

  it('meldet einen Launch-Platzhalter auch bei vollständiger Konfiguration', () => {
    const result = checkPrivacyNotice(released, '<p>Sie wird vor dem Livegang hier ergänzt.</p>');
    expect(result.ok).toBe(false);
    expect(result.missing).toContain('Platzhalter in der Datenschutzerklärung');
  });

  it('findet im echten Datenschutz-Text keinen ungetaggten Launch-Platzhalter', () => {
    const source = readFileSync(join(process.cwd(), PRIVACY_PAGE_PATH), 'utf8');
    expect(source).not.toMatch(/\bTODO\b/i);
    expect(source).not.toMatch(/vor dem Livegang/i);
    expect(checkPrivacyNotice(released, source).ok).toBe(true);
  });
});

describe('privacyGateModeFromEnv', () => {
  it('Default ist warn, block wird explizit erkannt', () => {
    expect(privacyGateModeFromEnv({}).mode).toBe('warn');
    expect(privacyGateModeFromEnv({ PRIVACY_NOTICE_GATE: ' BLOCK ' }).mode).toBe('block');
  });

  it('ein unbekannter Wert fällt sichtbar auf warn zurück', () => {
    const decision = privacyGateModeFromEnv({ PRIVACY_NOTICE_GATE: 'hart' });
    expect(decision.mode).toBe('warn');
    expect(decision.notice).toMatch(/unbekannt/);
  });
});

describe('decidePrivacyNoticeGate', () => {
  const open = checkPrivacyNotice({ retentionMonths: null, legallyReviewed: false }, cleanSource);

  it('block stoppt den Deploy bei offener Freigabe', () => {
    const decision = decidePrivacyNoticeGate({ result: open, mode: 'block' });
    expect(decision.exitCode).toBe(1);
    expect(decision.summary).toContain('Deploy gestoppt');
  });

  it('warn meldet, lässt aber keinen aktiven GA4-Zustand zu', () => {
    const decision = decidePrivacyNoticeGate({ result: open, mode: 'warn' });
    expect(decision.exitCode).toBe(0);
    expect(decision.annotation).toMatch(/^::warning/);
    expect(decision.summary).toContain('GA4 bleibt bis zur Freigabe deaktiviert');
  });

  it('eine vollständige Freigabe läuft auch mit block durch', () => {
    expect(
      decidePrivacyNoticeGate({ result: checkPrivacyNotice(released, cleanSource), mode: 'block' }).exitCode
    ).toBe(0);
  });
});

describe('Deploy-Workflow', () => {
  it('verankert den Wächter mit block vor dem Build', () => {
    const deploy = load(readFileSync(join(process.cwd(), '.github/workflows/deploy.yml'), 'utf8')) as {
      jobs: Record<string, { steps?: Array<{ name?: string; env?: Record<string, string>; run?: string }> }>;
    };
    const steps = Object.values(deploy.jobs).flatMap((job) => job.steps ?? []);
    const gate = steps.find((step) => step.run?.includes('ci:verify-privacy-notice'));
    expect(gate).toBeDefined();
    expect(gate?.env?.PRIVACY_NOTICE_GATE).toBe('block');
    const build = steps.find((step) => step.run?.includes('npm run build'));
    expect(build).toBeDefined();
    expect(steps.indexOf(gate!)).toBeLessThan(steps.indexOf(build!));
  });
});
