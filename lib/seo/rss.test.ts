import { describe, expect, it } from 'vitest';

import { siteUrl } from '../site';
import { normalizeContentRevision } from './contentRevision';
import { EXCLUDED_INTERNAL_ROUTE_PREFIXES, SITEMAP_ROUTES, indexablePages } from './inventory';
import { canonicalFeedPages, escapeXml, generateRssXml, isoDateToRfc822 } from './rss';

function extractItemLinks(xml: string): string[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((match) => {
    const linkMatch = /<link>([^<]+)<\/link>/.exec(match[1]!);
    return linkMatch?.[1] ?? '';
  });
}

describe('escapeXml', () => {
  it('maskiert alle fünf XML-Sonderzeichen sicher', () => {
    expect(escapeXml(`12V & 24V < "Planer" > 'Camper'`)).toBe(
      '12V &amp; 24V &lt; &quot;Planer&quot; &gt; &apos;Camper&apos;'
    );
  });
});

describe('isoDateToRfc822', () => {
  it('wandelt ISO-Monate und ISO-Daten deterministisch ohne new Date() in RFC-822 um', () => {
    expect(isoDateToRfc822('2026-10')).toBe('Thu, 01 Oct 2026 00:00:00 GMT');
    expect(isoDateToRfc822('2026-12-25')).toBe('Fri, 25 Dec 2026 00:00:00 GMT');
    expect(isoDateToRfc822('2026-01-15')).toBe('Thu, 15 Jan 2026 00:00:00 GMT');
    expect(isoDateToRfc822('2024-02-29')).toBe('Thu, 29 Feb 2024 00:00:00 GMT');
  });

  it('wirft bei ungültigem Datum einen RangeError', () => {
    expect(() => isoDateToRfc822('ungueltig')).toThrow(RangeError);
  });
});

describe('canonicalFeedPages', () => {
  it('wirft einen expliziten Fehler, wenn einer Feed-Seite contentRevision fehlt', () => {
    const sample = indexablePages().find((page) => page.path === '/planer/');
    expect(sample).toBeDefined();
    const { contentRevision: _removed, ...withoutRevision } = sample!;
    expect(() => canonicalFeedPages([withoutRevision])).toThrow(/contentRevision.*\/planer\//);
  });
});

describe('generateRssXml', () => {
  const xml = generateRssXml('');
  const itemLinks = extractItemLinks(xml);
  const sitemapPathSet = new Set(
    SITEMAP_ROUTES.filter(
      (route) => !EXCLUDED_INTERNAL_ROUTE_PREFIXES.some((prefix) => route.path.startsWith(prefix))
    ).map((route) => route.path)
  );
  const expectedFeedPages = indexablePages().filter(
    (page) =>
      sitemapPathSet.has(page.path) &&
      page.path !== '/' &&
      page.kind !== 'start' &&
      page.kind !== 'rechtliches'
  );

  it('erzeugt deterministisches, byte-identisches RSS 2.0 XML', () => {
    expect(generateRssXml('')).toBe(xml);
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">');
    expect(xml).toContain('<language>de-DE</language>');
    expect(xml).toContain(
      `<atom:link href="${siteUrl('/rss.xml', '')}" rel="self" type="application/rss+xml" />`
    );
  });

  it('enthält alle nicht-rechtlichen kanonischen Sitemap-Routen mit deterministischem pubDate', () => {
    expect(expectedFeedPages.length).toBeGreaterThanOrEqual(47);
    expect(itemLinks).toHaveLength(expectedFeedPages.length);

    for (const page of expectedFeedPages) {
      const url = siteUrl(page.path, '');
      expect(itemLinks).toContain(escapeXml(url));
      expect(xml).toContain(`<link>${escapeXml(url)}</link>`);
      expect(xml).toContain(`<guid isPermaLink="true">${escapeXml(url)}</guid>`);
      expect(xml).toContain(`<title>${escapeXml(page.title)}</title>`);
      expect(xml).toContain(
        `<pubDate>${isoDateToRfc822(normalizeContentRevision(page.contentRevision!))}</pubDate>`
      );
    }

    const latestIso = expectedFeedPages
      .map((p) => normalizeContentRevision(p.contentRevision!))
      .sort((a, b) => b.localeCompare(a, 'en'))[0]!;
    expect(xml).toContain(`<lastBuildDate>${isoDateToRfc822(latestIso)}</lastBuildDate>`);
  });

  it('enthält die 8 statischen Kern-Tools und -Guides im Feed', () => {
    const flagshipPaths = [
      '/elektrik-planung/',
      '/planer/',
      '/tools/dach/',
      '/tools/heizung/',
      '/guides/',
      '/guides/ausbau-fahrplan/',
      '/guides/camper-ausbauguide/',
      '/guides/holzausbau/',
    ];

    for (const path of flagshipPaths) {
      expect(itemLinks).toContain(escapeXml(siteUrl(path, '')));
    }
  });

  it('schließt Startseite, Rechtliches, Weiterleitungen und noindex-Routen als Items aus', () => {
    const excludedPaths = [
      '/',
      '/impressum/',
      '/datenschutz/',
      '/ueber-werft/',
      '/ueber-elektroplaner/',
      '/ki-assistent/',
    ];

    for (const path of excludedPaths) {
      expect(itemLinks).not.toContain(escapeXml(siteUrl(path, '')));
    }
  });

  it('berücksichtigt einen Basis-Pfad für Channel-Link, Self-Link und Item-URLs', () => {
    const withBase = generateRssXml('/Camp');
    expect(withBase).toContain('<link>https://12v-planer.de/Camp/</link>');
    expect(withBase).toContain('href="https://12v-planer.de/Camp/rss.xml"');
    expect(withBase).toContain('<link>https://12v-planer.de/Camp/camper-elektrik/kabelquerschnitt/</link>');
    expect(withBase).toContain('<link>https://12v-planer.de/Camp/planer/</link>');
  });
});
