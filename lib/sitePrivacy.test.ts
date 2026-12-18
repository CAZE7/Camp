import { describe, expect, it } from 'vitest';

import { GA4_PRIVACY_CONFIG, ga4RetentionText, isGa4ReleaseConfigured } from './sitePrivacy';

describe('GA4-Freigabe', () => {
  it('bleibt im Baum solange deaktiviert, bis echte Angaben eingetragen sind', () => {
    expect(GA4_PRIVACY_CONFIG.retentionMonths).toBeNull();
    expect(GA4_PRIVACY_CONFIG.legallyReviewed).toBe(false);
    expect(isGa4ReleaseConfigured()).toBe(false);
  });

  it('akzeptiert nur eine positive ganze Frist zusammen mit der Rechtsprüfung', () => {
    expect(isGa4ReleaseConfigured({ retentionMonths: 14, legallyReviewed: true })).toBe(true);
    expect(isGa4ReleaseConfigured({ retentionMonths: 14, legallyReviewed: false })).toBe(false);
    expect(isGa4ReleaseConfigured({ retentionMonths: 0, legallyReviewed: true })).toBe(false);
    expect(isGa4ReleaseConfigured({ retentionMonths: 1.5, legallyReviewed: true })).toBe(false);
    expect(isGa4ReleaseConfigured({ retentionMonths: null, legallyReviewed: true })).toBe(false);
  });

  it('nennt im offenen Zustand keinen erfundenen Zeitraum', () => {
    expect(ga4RetentionText()).toContain('noch nicht freigegeben');
    expect(ga4RetentionText()).not.toMatch(/\d+ Monate/);
    expect(ga4RetentionText({ retentionMonths: 2, legallyReviewed: true })).toBe(
      'Die Aufbewahrungsfrist für Nutzer- und Ereignisdaten beträgt 2 Monate.'
    );
  });
});
