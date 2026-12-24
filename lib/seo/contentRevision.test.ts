import { describe, expect, it } from 'vitest';

import {
  isNormalizedContentRevision,
  isValidContentRevision,
  normalizeContentRevision,
} from './contentRevision';

describe('contentRevision', () => {
  it('akzeptiert gültige ISO-Monate und ISO-Daten inklusive Schaltjahren', () => {
    expect(isValidContentRevision('2026-01')).toBe(true);
    expect(isValidContentRevision('2026-10')).toBe(true);
    expect(isValidContentRevision('2026-12')).toBe(true);
    expect(isValidContentRevision('2026-11-30')).toBe(true);
    expect(isValidContentRevision('2024-02-29')).toBe(true);
    expect(isValidContentRevision('2000-02-29')).toBe(true);
  });

  it('weist ungültige Formate, Monate und Kalendertage ab', () => {
    for (const invalid of [
      '',
      '2026',
      '2026-1',
      '2026-00',
      '2026-13',
      '2026-04-31',
      '2026-06-31',
      '2026-09-31',
      '2026-11-31',
      '2026-02-29',
      '1900-02-29',
      '2026-10-00',
      '2026-10-32',
      '2026-10-01T00:00:00Z',
      'heute',
    ]) {
      expect(isValidContentRevision(invalid), `Sollte ungültig sein: ${invalid}`).toBe(false);
    }
  });

  it('normiert YYYY-MM deterministisch auf den Monatsersten und lässt YYYY-MM-DD unverändert', () => {
    expect(normalizeContentRevision('2026-10')).toBe('2026-10-01');
    expect(normalizeContentRevision('2026-12')).toBe('2026-12-01');
    expect(normalizeContentRevision('2026-10-15')).toBe('2026-10-15');
    expect(normalizeContentRevision('2024-02-29')).toBe('2024-02-29');
  });

  it('wirft bei ungültigen Angaben einen RangeError', () => {
    expect(() => normalizeContentRevision('2026-13')).toThrow(RangeError);
    expect(() => normalizeContentRevision('2026-02-29')).toThrow(RangeError);
    expect(() => normalizeContentRevision('')).toThrow(RangeError);
  });

  it('erkennt vollständig normierte ISO-Daten (YYYY-MM-DD)', () => {
    expect(isNormalizedContentRevision('2026-10-01')).toBe(true);
    expect(isNormalizedContentRevision('2026-10')).toBe(false);
    expect(isNormalizedContentRevision('2026-02-29')).toBe(false);
  });
});
