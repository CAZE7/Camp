import { describe, expect, it } from 'vitest';

import { siteUrl } from '../site';
import { CONTENT_PAGES } from './content';
import { normalizeContentRevision } from './contentRevision';
import { escapeXml, generateRssXml, isoDateToRfc822 } from './rss';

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

describe('generateRssXml', () => {
  const xml = generateRssXml('');

  it('erzeugt deterministisches, byte-identisches RSS 2.0 XML', () => {
    expect(generateRssXml('')).toBe(xml);
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">');
    expect(xml).toContain('<language>de-DE</language>');
    expect(xml).toContain(
      `<atom:link href="${siteUrl('/rss.xml', '')}" rel="self" type="application/rss+xml" />`
    );
  });

  it('enthält jede kanonische CONTENT_PAGES-Seite mit deterministischem pubDate und korrekt maskiertem Text', () => {
    const itemCount = (xml.match(/<item>/g) ?? []).length;
    expect(itemCount).toBe(CONTENT_PAGES.length);

    for (const page of CONTENT_PAGES) {
      const url = siteUrl(page.path, '');
      expect(xml).toContain(`<link>${escapeXml(url)}</link>`);
      expect(xml).toContain(`<guid isPermaLink="true">${escapeXml(url)}</guid>`);
      expect(xml).toContain(`<title>${escapeXml(page.title)}</title>`);
      expect(xml).toContain(
        `<pubDate>${isoDateToRfc822(normalizeContentRevision(page.contentRevision))}</pubDate>`
      );
    }

    const latestIso = CONTENT_PAGES.map((p) => normalizeContentRevision(p.contentRevision)).sort((a, b) =>
      b.localeCompare(a, 'en')
    )[0]!;
    expect(xml).toContain(`<lastBuildDate>${isoDateToRfc822(latestIso)}</lastBuildDate>`);
  });

  it('berücksichtigt einen Basis-Pfad für Channel-Link, Self-Link und Item-URLs', () => {
    const withBase = generateRssXml('/Camp');
    expect(withBase).toContain('<link>https://12v-planer.de/Camp/</link>');
    expect(withBase).toContain('href="https://12v-planer.de/Camp/rss.xml"');
    expect(withBase).toContain('<link>https://12v-planer.de/Camp/camper-elektrik/kabelquerschnitt/</link>');
  });
});
