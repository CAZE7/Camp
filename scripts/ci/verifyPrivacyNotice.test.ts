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
const disabled: Ga4PrivacyConfig = { retentionMonths: null, legallyReviewed: false };
const cleanSource = '<p>Speicherdauer: 14 Monate.</p>';
const placeholderSource = '<p>Sie wird vor dem Livegang hier ergänzt.</p>';

describe('checkPrivacyNotice', () => {
  it('klassifiziert eine echte Frist, Rechtsprüfung und platzhalterfreien Text als released', () => {
    const result = checkPrivacyNotice(released, cleanSource);
    expect(result.status).toBe('released');
    expect(result.ok).toBe(true);
    expect(result.missing).toEqual([]);
  });

  it('klassifiziert explizit deaktiviertes GA4 ohne Platzhalter als disabled', () => {
    const result = checkPrivacyNotice(disabled, cleanSource);
    expect(result.status).toBe('disabled');
    expect(result.ok).toBe(true);
    expect(result.missing).toContain('GA4-Aufbewahrungsfrist');
    expect(result.missing).toContain('rechtliche Freigabe');
    expect(result.message).toContain(PRIVACY_CONFIG_PATH);
    expect(result.message).toContain(PRIVACY_PAGE_PATH);
    expect(result.message).toContain('inaktiv');
  });

  it.each<[string, Ga4PrivacyConfig]>([
    ['Aufbewahrungsfrist ohne Rechtsprüfung', { retentionMonths: 14, legallyReviewed: false }],
    ['Rechtsprüfung ohne Aufbewahrungsfrist', { retentionMonths: null, legallyReviewed: true }],
  ])('klassifiziert Teilkonfiguration (%s) als blocked', (_label, config) => {
    const result = checkPrivacyNotice(config, cleanSource);
    expect(result.status).toBe('blocked');
    expect(result.ok).toBe(false);
    expect(result.missing.length).toBeGreaterThan(0);
  });

  it.each<[string, Ga4PrivacyConfig]>([
    ['retentionMonths = 0 (unreviewed)', { retentionMonths: 0, legallyReviewed: false }],
    ['retentionMonths = -1 (unreviewed)', { retentionMonths: -1, legallyReviewed: false }],
    ['retentionMonths = 1.5 (unreviewed)', { retentionMonths: 1.5, legallyReviewed: false }],
    ['retentionMonths = NaN (unreviewed)', { retentionMonths: Number.NaN, legallyReviewed: false }],
    ['retentionMonths = 0 (reviewed)', { retentionMonths: 0, legallyReviewed: true }],
    ['retentionMonths = -6 (reviewed)', { retentionMonths: -6, legallyReviewed: true }],
    ['retentionMonths = 2.5 (reviewed)', { retentionMonths: 2.5, legallyReviewed: true }],
  ])('klassifiziert ungültige Aufbewahrungsfrist (%s) als blocked', (_label, config) => {
    const result = checkPrivacyNotice(config, cleanSource);
    expect(result.status).toBe('blocked');
    expect(result.ok).toBe(false);
    expect(result.missing).toContain('ungültige GA4-Aufbewahrungsfrist');
  });

  it.each<[string, Ga4PrivacyConfig, string]>([
    ['released + vor dem Livegang', released, placeholderSource],
    ['disabled + vor dem Livegang', disabled, placeholderSource],
    ['disabled + TODO', disabled, '<p>TODO: Datenschutztext prüfen</p>'],
    ['partial + vor dem Livegang', { retentionMonths: 14, legallyReviewed: false }, placeholderSource],
  ])('klassifiziert Launch-Platzhalter (%s) immer als blocked', (_label, config, source) => {
    const result = checkPrivacyNotice(config, source);
    expect(result.status).toBe('blocked');
    expect(result.ok).toBe(false);
    expect(result.missing).toContain('Platzhalter in der Datenschutzerklärung');
  });

  it('findet im echten Datenschutz-Text keinen ungetaggten Launch-Platzhalter', () => {
    const source = readFileSync(join(process.cwd(), PRIVACY_PAGE_PATH), 'utf8');
    expect(source).not.toMatch(/\bTODO\b/i);
    expect(source).not.toMatch(/vor dem Livegang/i);
    expect(checkPrivacyNotice(released, source).status).toBe('released');
    expect(checkPrivacyNotice(disabled, source).status).toBe('disabled');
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
  const releasedResult = checkPrivacyNotice(released, cleanSource);
  const disabledResult = checkPrivacyNotice(disabled, cleanSource);
  const blockedCases: Array<[string, ReturnType<typeof checkPrivacyNotice>]> = [
    [
      'Teilkonfiguration (nur Frist)',
      checkPrivacyNotice({ retentionMonths: 14, legallyReviewed: false }, cleanSource),
    ],
    [
      'Teilkonfiguration (nur Rechtsprüfung)',
      checkPrivacyNotice({ retentionMonths: null, legallyReviewed: true }, cleanSource),
    ],
    [
      'ungültige Aufbewahrungsfrist (0)',
      checkPrivacyNotice({ retentionMonths: 0, legallyReviewed: false }, cleanSource),
    ],
    [
      'ungültige Aufbewahrungsfrist (-1)',
      checkPrivacyNotice({ retentionMonths: -1, legallyReviewed: false }, cleanSource),
    ],
    [
      'ungültige Aufbewahrungsfrist (1.5)',
      checkPrivacyNotice({ retentionMonths: 1.5, legallyReviewed: false }, cleanSource),
    ],
    [
      'ungültige Aufbewahrungsfrist (NaN)',
      checkPrivacyNotice({ retentionMonths: Number.NaN, legallyReviewed: false }, cleanSource),
    ],
    [
      'Platzhalter "TODO" bei deaktiviertem GA4',
      checkPrivacyNotice(disabled, '<p>TODO: Datenschutztext prüfen</p>'),
    ],
    [
      'Platzhalter "vor dem Livegang" bei deaktiviertem GA4',
      checkPrivacyNotice(disabled, '<p>vor dem Livegang</p>'),
    ],
    [
      'Platzhalter "wird vor dem Livegang hier ergänzt" bei deaktiviertem GA4',
      checkPrivacyNotice(disabled, placeholderSource),
    ],
    ['Platzhalter bei freigegebenem GA4', checkPrivacyNotice(released, placeholderSource)],
  ];

  it('released läuft unter warn und block ohne Warnung durch', () => {
    for (const mode of ['warn', 'block'] as const) {
      const decision = decidePrivacyNoticeGate({ result: releasedResult, mode });
      expect(decision.exitCode).toBe(0);
      expect(decision.annotation).toBeNull();
      expect(decision.summary).toContain('Vollständig freigegeben');
    }
  });

  it('disabled läuft unter warn und block mit Exit 0, Warn-Annotation und Inaktiv-Hinweis durch', () => {
    for (const mode of ['warn', 'block'] as const) {
      const decision = decidePrivacyNoticeGate({ result: disabledResult, mode });
      expect(decision.exitCode).toBe(0);
      expect(decision.annotation).toMatch(/^::warning /);
      expect(decision.annotation).toContain('inaktiv');
      expect(decision.summary).toContain('GA4 bleibt deaktiviert');
      expect(decision.summary).toContain('inaktiv');
    }
  });

  it.each(blockedCases)('block stoppt den Deploy bei %s mit Exit 1', (_label, result) => {
    const decision = decidePrivacyNoticeGate({ result, mode: 'block' });
    expect(decision.exitCode).toBe(1);
    expect(decision.annotation).toMatch(/^::error /);
    expect(decision.summary).toContain('Deploy gestoppt');
  });

  it.each(blockedCases)('warn meldet %s mit Exit 0 und Warn-Annotation', (_label, result) => {
    const decision = decidePrivacyNoticeGate({ result, mode: 'warn' });
    expect(decision.exitCode).toBe(0);
    expect(decision.annotation).toMatch(/^::warning /);
    expect(decision.summary).toContain('PRIVACY_NOTICE_GATE=warn');
  });
});

describe('Workflow-Verankerung', () => {
  it('verankert den Wächter mit block vor dem Build in deploy.yml', () => {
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

  it('verankert den Wächter mit block früh vor Lint und Build in quality.yml', () => {
    const quality = load(readFileSync(join(process.cwd(), '.github/workflows/quality.yml'), 'utf8')) as {
      jobs: Record<string, { steps?: Array<{ name?: string; env?: Record<string, string>; run?: string }> }>;
    };
    const steps = quality.jobs.quality?.steps ?? [];
    const gate = steps.find((step) => step.run?.includes('ci:verify-privacy-notice'));
    expect(gate).toBeDefined();
    expect(gate?.env?.PRIVACY_NOTICE_GATE).toBe('block');
    const lint = steps.find((step) => step.run?.includes('npm run lint'));
    const build = steps.find((step) => step.run?.includes('npm run build'));
    expect(lint).toBeDefined();
    expect(build).toBeDefined();
    expect(steps.indexOf(gate!)).toBeLessThan(steps.indexOf(lint!));
    expect(steps.indexOf(gate!)).toBeLessThan(steps.indexOf(build!));
  });
});
