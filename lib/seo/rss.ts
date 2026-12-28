/**
 * lib/seo/rss.ts — Deterministischer RSS-2.0-Generator für kanonische Sitemap-Seiten.
 *
 * Erzeugt `/rss.xml` direkt aus `indexablePages()` und `SITEMAP_ROUTES` (ohne
 * Startseite und rechtliche Pflichtseiten), mit deterministischen `<pubDate>`-
 * und `<lastBuildDate>`-Werten aus `normalizeContentRevision`
 * (`lib/seo/contentRevision.ts`) — ohne `new Date()` oder Build-Zeitstempel.
 *
 * Kein React, keine App-Importe, kein Dateisystemzugriff (ARCHITECTURE-RULES Rule A).
 */

import { buildDachPublishBatch } from '../pinterest/batchGenerator';
import { DACH_BOARDS, getDachBoardBySlug, type DachBoardSlug } from '../pinterest/dachCatalog';
import { validatePinDraft } from '../pinterest/validation';
import { SITE_BASE_PATH, SITE_NAME, siteUrl } from '../site';
import { normalizeContentRevision } from './contentRevision';
import { EXCLUDED_INTERNAL_ROUTE_PREFIXES, SITEMAP_ROUTES, indexablePages } from './inventory';
import { PIN_HEIGHT, PIN_WIDTH } from './pinCards';
import { topicOf } from './topics';
import type { PageEntry } from './types';

export const PINS_RSS_FEED_PATH = '/pins/rss.xml';

export function boardPinRssPath(slug: DachBoardSlug): string {
  return `/pins/rss/${slug}.xml`;
}

export const PINS_BOARD_RSS_PATHS: readonly string[] = DACH_BOARDS.map((board) =>
  boardPinRssPath(board.slug)
);

/** Abbildung von Pin-PNG-Dateiname (`kabelquerschnitt-12v.png`) auf exakte positive Byte-Größe. */
export type PinByteSizeMap = ReadonlyMap<string, number> | Readonly<Record<string, number>>;

export interface BoardPinsRssFeed {
  readonly slug: DachBoardSlug;
  readonly boardName: string;
  readonly feedPath: string;
  readonly itemCount: number;
  readonly xml: string;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const SAKAMOTO_OFFSETS = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4] as const;

/** Maskiert XML-Sonderzeichen sicher für Elemente und Attribute. */
export function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/**
 * Konvertiert ein normiertes ISO-Datum (`YYYY-MM-DD`) deterministisch in ein
 * RFC-822-Datum (`Day, DD Mon YYYY 00:00:00 GMT`) ohne `new Date()`.
 */
export function isoDateToRfc822(isoDate: string): string {
  const normalized = normalizeContentRevision(isoDate);
  const parts = normalized.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);

  const adjustedYear = month < 3 ? year - 1 : year;
  const offset = SAKAMOTO_OFFSETS[month - 1]!;
  const weekdayIndex =
    (adjustedYear +
      Math.floor(adjustedYear / 4) -
      Math.floor(adjustedYear / 100) +
      Math.floor(adjustedYear / 400) +
      offset +
      day) %
    7;

  const weekday = WEEKDAYS[weekdayIndex]!;
  const monthName = MONTHS[month - 1]!;
  const paddedDay = String(day).padStart(2, '0');
  return `${weekday}, ${paddedDay} ${monthName} ${year} 00:00:00 GMT`;
}

/** Kanonische, nicht-rechtliche Sitemap-Seiten, deterministisch sortiert (neuester Stand zuerst, dann Pfad). */
export function canonicalFeedPages(
  pages: readonly PageEntry[] = indexablePages()
): readonly { page: PageEntry; isoDate: string }[] {
  const sitemapPathSet = new Set(
    SITEMAP_ROUTES.filter(
      (route) => !EXCLUDED_INTERNAL_ROUTE_PREFIXES.some((prefix) => route.path.startsWith(prefix))
    ).map((route) => route.path)
  );

  return pages
    .filter(
      (page) =>
        sitemapPathSet.has(page.path) &&
        page.path !== '/' &&
        page.kind !== 'start' &&
        page.kind !== 'rechtliches'
    )
    .map((page) => {
      if (!page.contentRevision) {
        throw new Error(`RSS-Feed-Seite ohne contentRevision: ${page.path}`);
      }
      return {
        page,
        isoDate: normalizeContentRevision(page.contentRevision),
      };
    })
    .sort((a, b) => {
      if (a.isoDate !== b.isoDate) return b.isoDate.localeCompare(a.isoDate, 'en');
      return a.page.path.localeCompare(b.page.path, 'en');
    });
}

/**
 * Erzeugt einen deterministischen RSS-2.0-Feed (`public/rss.xml`) aus allen
 * kanonischen, nicht-rechtlichen Sitemap-Seiten.
 */
export function generateRssXml(basePath: string = SITE_BASE_PATH): string {
  const items = canonicalFeedPages();
  const latestIsoDate = items[0]?.isoDate ?? '2026-01-01';
  const lastBuildDate = isoDateToRfc822(latestIsoDate);
  const channelLink = siteUrl('/', basePath);
  const selfLink = siteUrl('/rss.xml', basePath);

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(`${SITE_NAME} — Guides & Rechner für Camper-Elektrik`)}</title>`,
    `    <link>${escapeXml(channelLink)}</link>`,
    `    <description>${escapeXml('Kanonische Ratgeber, Norm-Referenzen und Rechner für 12-V-, 24-V-, 48-V- und 230-V-Camper-Elektrik sowie Ausbau-Planung.')}</description>`,
    '    <language>de-DE</language>',
    `    <lastBuildDate>${lastBuildDate}</lastBuildDate>`,
    `    <atom:link href="${escapeXml(selfLink)}" rel="self" type="application/rss+xml" />`,
  ];

  for (const { page, isoDate } of items) {
    const itemUrl = siteUrl(page.path, basePath);
    const topicLabel = topicOf(page.topicId).label;
    lines.push(
      '    <item>',
      `      <title>${escapeXml(page.title)}</title>`,
      `      <link>${escapeXml(itemUrl)}</link>`,
      `      <guid isPermaLink="true">${escapeXml(itemUrl)}</guid>`,
      `      <description>${escapeXml(page.description)}</description>`,
      `      <category>${escapeXml(topicLabel)}</category>`,
      `      <pubDate>${isoDateToRfc822(isoDate)}</pubDate>`,
      '    </item>'
    );
  }

  lines.push('  </channel>', '</rss>');
  return `${lines.join('\n')}\n`;
}

function applyBasePathToAbsoluteUrl(canonicalUrl: string, basePath: string): string {
  if (!basePath) return canonicalUrl;
  const parsed = new URL(canonicalUrl);
  const withBase = siteUrl(parsed.pathname, basePath);
  return parsed.search ? `${withBase}${parsed.search}` : withBase;
}

function pinFilenameFromImageUrl(imageUrl: string): string {
  const parsed = new URL(imageUrl);
  return parsed.pathname.slice('/pins/'.length);
}

function pinGuidFromImageUrl(imageUrl: string): string {
  const filename = pinFilenameFromImageUrl(imageUrl);
  const slug = filename.replace(/\.png$/i, '');
  return `12v-planer:pin:${slug}`;
}

function isReadonlyMap(value: PinByteSizeMap): value is ReadonlyMap<string, number> {
  return value instanceof Map;
}

function resolvePinByteSize(filename: string, pinByteSizes: PinByteSizeMap): number {
  const rawSize: number | undefined = isReadonlyMap(pinByteSizes)
    ? pinByteSizes.get(filename)
    : pinByteSizes[filename];
  if (typeof rawSize !== 'number' || !Number.isInteger(rawSize) || rawSize <= 0) {
    throw new Error(
      `Fehlende oder ungültige Dateigröße für Pin-Bild "${filename}" (erwartet positive Ganzzahl in Bytes, erhalten: ${String(rawSize)}).`
    );
  }
  return rawSize;
}

interface PinFeedItem {
  readonly title: string;
  readonly description: string;
  readonly boardName: string;
  readonly guid: string;
  readonly link: string;
  readonly imageUrl: string;
  readonly isoDate: string;
  readonly byteSize: number;
}

function buildValidatedPinFeedItems(pinByteSizes: PinByteSizeMap, basePath: string): readonly PinFeedItem[] {
  const batch = buildDachPublishBatch();
  const routeRevisionByPath = new Map(
    SITEMAP_ROUTES.filter(
      (route): route is (typeof SITEMAP_ROUTES)[number] & { contentRevision: string } =>
        route.contentRevision !== undefined
    ).map((route) => [route.path, normalizeContentRevision(route.contentRevision)])
  );

  return batch.pins.map((pin, index) => {
    const validation = validatePinDraft(pin, index);
    if (
      validation.issues.length > 0 ||
      !validation.canonicalDestinationUrl ||
      !validation.routePath ||
      !validation.imageUrl
    ) {
      const summary = validation.issues.map((issue) => `${issue.field}: ${issue.message}`).join('; ');
      throw new Error(`Ungültiger Pinterest-Pin an Index ${index} ("${pin.title}"): ${summary}`);
    }

    const isoDate = routeRevisionByPath.get(validation.routePath);
    if (!isoDate) {
      throw new Error(
        `Keine normierbare contentRevision für Pin-Zielroute "${validation.routePath}" in SITEMAP_ROUTES.`
      );
    }

    const filename = pinFilenameFromImageUrl(validation.imageUrl);
    const byteSize = resolvePinByteSize(filename, pinByteSizes);

    return {
      title: pin.title,
      description: pin.description,
      boardName: pin.boardName,
      guid: pinGuidFromImageUrl(validation.imageUrl),
      link: applyBasePathToAbsoluteUrl(validation.canonicalDestinationUrl, basePath),
      imageUrl: applyBasePathToAbsoluteUrl(validation.imageUrl, basePath),
      isoDate,
      byteSize,
    };
  });
}

function renderPinsRssXml(params: {
  title: string;
  description: string;
  feedPath: string;
  basePath: string;
  items: readonly PinFeedItem[];
}): string {
  const latestIsoDate =
    [...params.items].map((item) => item.isoDate).sort((a, b) => b.localeCompare(a, 'en'))[0] ?? '2026-01-01';
  const lastBuildDate = isoDateToRfc822(latestIsoDate);
  const channelLink = siteUrl('/', params.basePath);
  const selfLink = siteUrl(params.feedPath, params.basePath);

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">',
    '  <channel>',
    `    <title>${escapeXml(params.title)}</title>`,
    `    <link>${escapeXml(channelLink)}</link>`,
    `    <description>${escapeXml(params.description)}</description>`,
    '    <language>de-DE</language>',
    `    <lastBuildDate>${lastBuildDate}</lastBuildDate>`,
    `    <atom:link href="${escapeXml(selfLink)}" rel="self" type="application/rss+xml" />`,
  ];

  for (const item of params.items) {
    lines.push(
      '    <item>',
      `      <title>${escapeXml(item.title)}</title>`,
      `      <link>${escapeXml(item.link)}</link>`,
      `      <guid isPermaLink="false">${escapeXml(item.guid)}</guid>`,
      `      <description>${escapeXml(item.description)}</description>`,
      `      <category>${escapeXml(item.boardName)}</category>`,
      `      <pubDate>${isoDateToRfc822(item.isoDate)}</pubDate>`,
      `      <enclosure url="${escapeXml(item.imageUrl)}" length="${item.byteSize}" type="image/png" />`,
      `      <media:content url="${escapeXml(item.imageUrl)}" medium="image" type="image/png" width="${PIN_WIDTH}" height="${PIN_HEIGHT}" />`,
      '    </item>'
    );
  }

  lines.push('  </channel>', '</rss>');
  return `${lines.join('\n')}\n`;
}

/**
 * Erzeugt einen deterministischen, medienangereicherten Sammel-RSS-2.0-Feed
 * (`public/pins/rss.xml`) mit allen 43 validierten Pins aus
 * `buildDachPublishBatch()` und exakten PNG-Byte-Größen im `<enclosure>`.
 */
export function generatePinsRssXml(pinByteSizes: PinByteSizeMap, basePath: string = SITE_BASE_PATH): string {
  const items = buildValidatedPinFeedItems(pinByteSizes, basePath);
  return renderPinsRssXml({
    title: `${SITE_NAME} — Pinterest-Pins für Camper-Elektrik`,
    description:
      'Vertikale 1000×1500-Spickzettel, Schaltplan-Vorlagen und Rechner-Grafiken für 12-V-, 24-V-, 48-V- und 230-V-Camper-Elektrik auf 12v-planer.de.',
    feedPath: PINS_RSS_FEED_PATH,
    basePath,
    items,
  });
}

/**
 * Erzeugt je DACH-Board in `DACH_BOARDS` einen eigenen RSS-2.0-Feed unter
 * `/pins/rss/<board-slug>.xml` für Pinterest RSS Auto-Publish (1 Feed-URL = 1 Board).
 */
export function generateBoardPinsRssFeeds(
  pinByteSizes: PinByteSizeMap,
  basePath: string = SITE_BASE_PATH
): readonly BoardPinsRssFeed[] {
  const allItems = buildValidatedPinFeedItems(pinByteSizes, basePath);
  const itemsByBoardName = new Map<string, PinFeedItem[]>();
  for (const board of DACH_BOARDS) {
    itemsByBoardName.set(board.name, []);
  }

  for (const item of allItems) {
    const bucket = itemsByBoardName.get(item.boardName);
    if (!bucket) {
      throw new Error(
        `Pinterest-Pin "${item.title}" verweist auf unbekanntes Board "${item.boardName}" außerhalb von DACH_BOARDS.`
      );
    }
    bucket.push(item);
  }

  return DACH_BOARDS.map((board) => {
    const boardItems = itemsByBoardName.get(board.name) ?? [];
    if (boardItems.length === 0) {
      throw new Error(`DACH-Board "${board.slug}" (${board.name}) enthält keine Pins für den RSS-Feed.`);
    }
    const feedPath = boardPinRssPath(board.slug);
    return {
      slug: board.slug,
      boardName: board.name,
      feedPath,
      itemCount: boardItems.length,
      xml: renderPinsRssXml({
        title: `${SITE_NAME} — ${board.name}`,
        description: board.description,
        feedPath,
        basePath,
        items: boardItems,
      }),
    };
  });
}

/**
 * Erzeugt den deterministischen RSS-2.0-Feed für ein einzelnes DACH-Board
 * unter `/pins/rss/<board-slug>.xml`.
 */
export function generateBoardPinsRssXml(
  boardSlug: DachBoardSlug,
  pinByteSizes: PinByteSizeMap,
  basePath: string = SITE_BASE_PATH
): string {
  const board = getDachBoardBySlug(boardSlug);
  if (!board) {
    throw new Error(`Unbekannter DACH-Board-Slug für RSS-Feed: "${String(boardSlug)}".`);
  }
  const feed = generateBoardPinsRssFeeds(pinByteSizes, basePath).find((entry) => entry.slug === boardSlug);
  if (!feed) {
    throw new Error(`Kein Board-RSS-Feed für "${boardSlug}" erzeugt.`);
  }
  return feed.xml;
}
