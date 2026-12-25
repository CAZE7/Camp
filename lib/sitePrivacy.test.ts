import { describe, expect, it } from 'vitest';

import { GA4_PRIVACY_CONFIG, ga4RetentionText, isGa4ReleaseConfigured } from './sitePrivacy';

describe('GA4-Freigabe', () => {
  it('ist im Baum mit geprüfter Aufbewahrungsfrist und Rechtsprüfung freigegeben', () => {
    expect(GA4_PRIVACY_CONFIG.retentionMonths).toBe(14);
    expect(GA4_PRIVACY_CONFIG.legallyReviewed).toBe(true);
    expect(isGa4ReleaseConfigured()).toBe(true);
  });

  it('akzeptiert nur eine positive ganze Frist zusammen mit der Rechtsprüfung', () => {
    expect(isGa4ReleaseConfigured({ retentionMonths: 14, legallyReviewed: true })).toBe(true);
    expect(isGa4ReleaseConfigured({ retentionMonths: 14, legallyReviewed: false })).toBe(false);
    expect(isGa4ReleaseConfigured({ retentionMonths: 0, legallyReviewed: true })).toBe(false);
    expect(isGa4ReleaseConfigured({ retentionMonths: 1.5, legallyReviewed: true })).toBe(false);
    expect(isGa4ReleaseConfigured({ retentionMonths: null, legallyReviewed: true })).toBe(false);
    expect(isGa4ReleaseConfigured({ retentionMonths: null, legallyReviewed: false })).toBe(false);
  });

  it('nennt im freigegebenen Zustand die Frist und im offenen Zustand keinen erfundenen Zeitraum', () => {
    expect(ga4RetentionText()).toBe(
      'Die Aufbewahrungsfrist für Nutzer- und Ereignisdaten beträgt 14 Monate.'
    );
    expect(ga4RetentionText({ retentionMonths: null, legallyReviewed: false })).toContain(
      'noch nicht freigegeben'
    );
    expect(ga4RetentionText({ retentionMonths: null, legallyReviewed: false })).not.toMatch(/\d+ Monate/);
    expect(ga4RetentionText({ retentionMonths: 2, legallyReviewed: true })).toBe(
      'Die Aufbewahrungsfrist für Nutzer- und Ereignisdaten beträgt 2 Monate.'
    );
  });
});
