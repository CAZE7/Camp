import { describe, expect, it } from 'vitest';

import { CONTENT_PAGES } from './content';
import {
  collectPageNormCitations,
  findCatalogedNormMentions,
  findUnlinkedSourceNorms,
  NORM_CATALOG,
  NORM_PUBLISHER_ORIGINS,
  resolveNormCitations,
  type NormId,
} from './normCatalog';

describe('normCatalog', () => {
  it('stores valid HTTPS primary URLs matching expected publisher paths for every catalog entry', () => {
    const entries = Object.entries(NORM_CATALOG) as Array<[NormId, (typeof NORM_CATALOG)[NormId]]>;
    expect(entries.length).toBeGreaterThanOrEqual(14);

    const expectedPathPrefixByOrigin: Readonly<Record<string, string>> = {
      'https://www.vde-verlag.de': '/suche',
      'https://www.dinmedia.de': '/de/erweiterte-suche',
      'https://webstore.iec.ch': '/en/iec-search/result',
      'https://www.iso.org': '/standard/',
      'https://www.nfpa.org': '/codes-and-standards/',
      'https://www.gesetze-im-internet.de': '/stvzo_2012/',
    };
    const retiredPathPrefixes = ['/normen/suchergebnis.html', '/de/suche', '/en/search/'];

    for (const [key, entry] of entries) {
      expect(entry.id).toBe(key);
      expect(entry.code.trim().length).toBeGreaterThan(0);
      expect(entry.title.trim().length).toBeGreaterThan(0);
      expect(entry.publisher.trim().length).toBeGreaterThan(0);
      const parsed = new URL(entry.url);
      expect(parsed.protocol).toBe('https:');
      expect(NORM_PUBLISHER_ORIGINS).toContain(parsed.origin);

      const expectedPrefix = expectedPathPrefixByOrigin[parsed.origin];
      expect(expectedPrefix, `Unexpected publisher origin for ${key}: ${parsed.origin}`).toBeDefined();
      expect(parsed.pathname.startsWith(expectedPrefix!)).toBe(true);

      for (const retiredPrefix of retiredPathPrefixes) {
        expect(parsed.pathname.startsWith(retiredPrefix)).toBe(false);
      }

      if (parsed.origin === 'https://www.vde-verlag.de') {
        expect(parsed.searchParams.get('q')?.trim().length).toBeGreaterThan(0);
        expect(parsed.searchParams.get('tab')).toBe('norms');
      } else if (parsed.origin === 'https://www.dinmedia.de') {
        expect(parsed.searchParams.get('query')?.trim().length).toBeGreaterThan(0);
      } else if (parsed.origin === 'https://webstore.iec.ch') {
        expect(parsed.searchParams.get('q')?.trim().length).toBeGreaterThan(0);
      }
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

  it('detects cataloged norm mentions while ignoring withdrawn historical norms and plain text', () => {
    expect(
      findCatalogedNormMentions(
        'Mindest-Sicherung 1,5625 × Isc (NEC 690.8/690.9) und Prüfung nach DIN VDE 0100-600 / 0100-721.'
      )
    ).toEqual(['din-vde-0100-721', 'din-vde-0100-600', 'nec-690']);

    expect(
      findCatalogedNormMentions(
        'Historisch ISO 10133:2000 §8.1 (zurückgezogen); keine Heizlastberechnung nach DIN EN 12831.'
      )
    ).toEqual([]);
  });

  it('flags sources mentioning cataloged norms without matching normId and passes linked sources', () => {
    expect(
      findUnlinkedSourceNorms([
        {
          label: 'Solar-Faktoren',
          detail: 'Mindest-Sicherung 1,5625 × Isc (NEC 690.8/690.9).',
        },
        {
          label: 'Historische Norm',
          detail: 'ISO 13297:2020 Clause 12.1; historisch ISO 10133:2000 §8.1 (zurückgezogen).',
          normId: 'iso-13297-2020',
        },
      ])
    ).toEqual([{ sourceLabel: 'Solar-Faktoren', missingNormId: 'nec-690' }]);
  });

  it('verifies every CONTENT_PAGES entry links all cataloged norms referenced in sources and page text', () => {
    const unlinkedSources: Array<{ path: string; sourceLabel: string; missingNormId: NormId }> = [];
    const uncitedPageMentions: Array<{ path: string; missingNormId: NormId }> = [];

    for (const page of CONTENT_PAGES) {
      for (const finding of findUnlinkedSourceNorms(page.sources)) {
        unlinkedSources.push({ path: page.path, ...finding });
      }

      const citedIds = new Set(collectPageNormCitations(page.sources).map((entry) => entry.id));
      const pageText = JSON.stringify({
        lead: page.lead,
        sections: page.sections,
        faq: page.faq,
        sources: page.sources,
        assumptions: page.assumptions,
        limits: page.limits,
      });
      for (const normId of findCatalogedNormMentions(pageText)) {
        if (!citedIds.has(normId)) {
          uncitedPageMentions.push({ path: page.path, missingNormId: normId });
        }
      }
    }

    expect(unlinkedSources).toEqual([]);
    expect(uncitedPageMentions).toEqual([]);
  });
});
