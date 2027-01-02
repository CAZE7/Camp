import { describe, expect, it } from 'vitest';

import { buildDachPublishBatch } from '../pinterest/batchGenerator';
import { DACH_BOARDS, type DachBoardSlug } from '../pinterest/dachCatalog';
import { siteUrl } from '../site';
import { normalizeContentRevision } from './contentRevision';
import { EXCLUDED_INTERNAL_ROUTE_PREFIXES, SITEMAP_ROUTES, indexablePages } from './inventory';
import { PIN_CARDS, PIN_HEIGHT, PIN_WIDTH } from './pinCards';
import {
  boardPinRssPath,
  canonicalFeedPages,
  escapeXml,
  generateBoardPinsRssFeeds,
  generateBoardPinsRssXml,
  generatePinsRssXml,
  generateRssXml,
  isoDateToRfc822,
  PINS_BOARD_RSS_PATHS,
} from './rss';

function makeDeterministicPinByteSizes(): ReadonlyMap<string, number> {
  return new Map(PIN_CARDS.map((card, index) => [card.filename, 80_000 + index * 731]));
}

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

describe('generatePinsRssXml', () => {
  const pinByteSizes = makeDeterministicPinByteSizes();
  const xml = generatePinsRssXml(pinByteSizes, '');
  const batch = buildDachPublishBatch();

  it('erzeugt deterministisches RSS 2.0 XML mit Atom- und Media-Namespaces', () => {
    expect(generatePinsRssXml(pinByteSizes, '')).toBe(xml);
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain(
      '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">'
    );
    expect(xml).toContain('<language>de-DE</language>');
    expect(xml).toContain(
      `<atom:link href="${siteUrl('/pins/rss.xml', '')}" rel="self" type="application/rss+xml" />`
    );
  });

  it('enthält alle 55 Pins mit XML-maskierten UTM-Links, guid, Board-Kategorie, pubDate, positiver Enclosure-Größe und media:content', () => {
    const itemCount = (xml.match(/<item>/g) ?? []).length;
    expect(itemCount).toBe(55);
    expect(itemCount).toBe(batch.pins.length);
    expect(xml).not.toContain('length="0"');

    const revisionByPath = new Map(
      SITEMAP_ROUTES.filter(
        (route): route is (typeof SITEMAP_ROUTES)[number] & { contentRevision: string } =>
          route.contentRevision !== undefined
      ).map((route) => [route.path, normalizeContentRevision(route.contentRevision)])
    );

    const seenGuids = new Set<string>();
    for (const pin of batch.pins) {
      const parsedLink = new URL(pin.destinationUrl);
      const isoDate = revisionByPath.get(parsedLink.pathname)!;
      const filename = new URL(pin.imageUrl).pathname.slice('/pins/'.length);
      const slug = filename.replace(/\.png$/i, '');
      const guid = `12v-planer:pin:${slug}`;
      const expectedBytes = pinByteSizes.get(filename)!;
      seenGuids.add(guid);

      expect(xml).toContain(`<title>${escapeXml(pin.title)}</title>`);
      expect(xml).toContain(`<link>${escapeXml(pin.destinationUrl)}</link>`);
      expect(xml).toContain('utm_source=pinterest&amp;utm_medium=organic&amp;utm_campaign=');
      expect(xml).toContain(`<guid isPermaLink="false">${escapeXml(guid)}</guid>`);
      expect(xml).toContain(`<description>${escapeXml(pin.description)}</description>`);
      expect(xml).toContain(`<category>${escapeXml(pin.boardName)}</category>`);
      expect(xml).toContain(`<pubDate>${isoDateToRfc822(isoDate)}</pubDate>`);
      expect(xml).toContain(
        `<enclosure url="${escapeXml(pin.imageUrl)}" length="${expectedBytes}" type="image/png" />`
      );
      expect(xml).toContain(
        `<media:content url="${escapeXml(pin.imageUrl)}" medium="image" type="image/png" width="${PIN_WIDTH}" height="${PIN_HEIGHT}" />`
      );
    }

    expect(seenGuids.size).toBe(55);
    expect(xml).not.toMatch(/utm_source=pinterest&utm_medium=/);
  });

  it('berücksichtigt einen Basis-Pfad für Channel-Link, Self-Link, Item-Links und Bild-URLs', () => {
    const withBase = generatePinsRssXml(pinByteSizes, '/Camp');
    expect(withBase).toContain('<link>https://12v-planer.de/Camp/</link>');
    expect(withBase).toContain('href="https://12v-planer.de/Camp/pins/rss.xml"');
    expect(withBase).toContain('url="https://12v-planer.de/Camp/pins/kabelquerschnitt-12v.png"');
    expect(withBase).toContain(
      '<link>https://12v-planer.de/Camp/camper-elektrik/kabelquerschnitt/?utm_source=pinterest&amp;utm_medium=organic&amp;utm_campaign=kabel-sicherungen-rechner</link>'
    );
  });

  it('wirft bei fehlender oder nicht-positiver Pin-Dateigröße einen expliziten Fehler', () => {
    const missingMap = new Map(pinByteSizes);
    missingMap.delete(PIN_CARDS[0]!.filename);
    expect(() => generatePinsRssXml(missingMap, '')).toThrow(/Fehlende oder ungültige Dateigröße/);

    const zeroRecord: Record<string, number> = Object.fromEntries(pinByteSizes);
    zeroRecord[PIN_CARDS[0]!.filename] = 0;
    expect(() => generatePinsRssXml(zeroRecord, '')).toThrow(/Fehlende oder ungültige Dateigröße/);
  });
});

describe('generateBoardPinsRssFeeds', () => {
  const pinByteSizes = makeDeterministicPinByteSizes();
  const feeds = generateBoardPinsRssFeeds(pinByteSizes, '');

  it('erzeugt 6 Board-spezifische RSS-Feeds unter /pins/rss/<board-slug>.xml mit exakten Pin-Zahlen (Summe 55) ohne Fehlzuordnung', () => {
    expect(feeds).toHaveLength(6);
    expect(PINS_BOARD_RSS_PATHS).toHaveLength(6);
    expect(feeds.map((feed) => feed.feedPath)).toEqual(PINS_BOARD_RSS_PATHS);
    expect(feeds.map((feed) => feed.itemCount)).toEqual([9, 7, 20, 10, 4, 5]);
    expect(feeds.reduce((sum, feed) => sum + feed.itemCount, 0)).toBe(55);

    const seenGuids = new Set<string>();
    for (const feed of feeds) {
      const board = DACH_BOARDS.find((entry) => entry.slug === feed.slug)!;
      expect(feed.feedPath).toBe(boardPinRssPath(board.slug));
      expect(feed.xml).toContain(
        `<atom:link href="${siteUrl(feed.feedPath, '')}" rel="self" type="application/rss+xml" />`
      );
      expect(feed.xml).not.toContain('length="0"');

      const items = [...feed.xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];
      expect(items).toHaveLength(feed.itemCount);
      for (const itemMatch of items) {
        const block = itemMatch[1]!;
        expect(block).toContain(`<category>${escapeXml(board.name)}</category>`);
        const guid = /<guid isPermaLink="false">([^<]+)<\/guid>/.exec(block)?.[1];
        expect(guid).toBeDefined();
        seenGuids.add(guid!);
      }

      expect(generateBoardPinsRssXml(board.slug, pinByteSizes, '')).toBe(feed.xml);
    }

    expect(seenGuids.size).toBe(55);
    expect(() => generateBoardPinsRssXml('unbekanntes-board' as DachBoardSlug, pinByteSizes, '')).toThrow(
      /Unbekannter DACH-Board-Slug/
    );
  });

  it('berücksichtigt einen Basis-Pfad in den Board-RSS-Feeds', () => {
    const xml = generateBoardPinsRssXml('schaltplan-vorlagen', pinByteSizes, '/Camp');
    expect(xml).toContain('href="https://12v-planer.de/Camp/pins/rss/schaltplan-vorlagen.xml"');
    expect(xml).toContain('url="https://12v-planer.de/Camp/pins/schaltplan-checkliste.png"');
  });
});
