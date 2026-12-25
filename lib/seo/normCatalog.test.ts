import { describe, expect, it } from 'vitest';

import {
  collectPageNormCitations,
  NORM_CATALOG,
  NORM_PUBLISHER_ORIGINS,
  resolveNormCitations,
  type NormId,
} from './normCatalog';

describe('normCatalog', () => {
  it('stores valid HTTPS primary URLs matching NORM_PUBLISHER_ORIGINS for every catalog entry', () => {
    const entries = Object.entries(NORM_CATALOG) as Array<[NormId, (typeof NORM_CATALOG)[NormId]]>;
    expect(entries.length).toBeGreaterThanOrEqual(14);

    for (const [key, entry] of entries) {
      expect(entry.id).toBe(key);
      expect(entry.code.trim().length).toBeGreaterThan(0);
      expect(entry.title.trim().length).toBeGreaterThan(0);
      expect(entry.publisher.trim().length).toBeGreaterThan(0);
      const parsed = new URL(entry.url);
      expect(parsed.protocol).toBe('https:');
      expect(NORM_PUBLISHER_ORIGINS).toContain(parsed.origin);
    }
  });

  it('resolves single, multiple, duplicate, and undefined norm IDs cleanly', () => {
    expect(resolveNormCitations(undefined)).toEqual([]);
    expect(resolveNormCitations('din-vde-0298-4')).toEqual([NORM_CATALOG['din-vde-0298-4']]);
    expect(resolveNormCitations(['din-vde-0298-4', 'iso-13297-2020', 'din-vde-0298-4'])).toEqual([
      NORM_CATALOG['din-vde-0298-4'],
      NORM_CATALOG['iso-13297-2020'],
    ]);
  });

  it('collects and deduplicates norm citations across page sources in first-seen order', () => {
    expect(collectPageNormCitations(undefined)).toEqual([]);
    const citations = collectPageNormCitations([
      { normId: 'din-vde-0298-4' },
      {},
      { normId: ['din-vde-0100-721', 'din-vde-0298-4'] },
    ]);
    expect(citations).toEqual([NORM_CATALOG['din-vde-0298-4'], NORM_CATALOG['din-vde-0100-721']]);
  });
});
