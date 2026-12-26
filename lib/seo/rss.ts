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

import { SITE_BASE_PATH, SITE_NAME, siteUrl } from '../site';
import { normalizeContentRevision } from './contentRevision';
import { EXCLUDED_INTERNAL_ROUTE_PREFIXES, SITEMAP_ROUTES, indexablePages } from './inventory';
import { topicOf } from './topics';
import type { PageEntry } from './types';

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
