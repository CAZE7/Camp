import type { Metadata } from 'next';

import { markdownPathForRoute } from '@/lib/seo/llms';
import { SITE_NAME, siteUrl } from '@/lib/site';

/**
 * app/siteMetadata.ts — die Felder des Kopfbereichs einer Seite entstehen an
 * einer Stelle.
 *
 * Jede Seite braucht dieselben Angaben in gleicher Form: Titel, Beschreibung,
 * die eigene Adresse als Verweis, ein Vorschaubild und — wo nötig — eine
 * Anweisung an Suchmaschinen. Sieben handgeschriebene Objekte wären sieben
 * Gelegenheiten, eines davon zu vergessen; hier gibt es einen Aufruf.
 *
 * Der Titel wird ohne Zusatz übergeben: der Wurzel-Layout hängt `| 12V-Planer` an
 * (Vorlage). Seiten, deren Titel bereits vollständig ist, setzen
 * `absoluteTitle` — dann bleibt der Titel unverändert.
 */

/** Vorschaubild, das gilt, wenn eine Seite kein eigenes mitbringt. */
export const DEFAULT_PREVIEW_IMAGE = {
  path: '/og/12v-planer.png',
  width: 1200,
  height: 630,
  alt: '12V-Planer — Werkzeuge für den Camper-Ausbau: Elektrik, Dach und Heizlast',
} as const;

/**
 * Anweisung für Seiten, die in den Index gehören. `max-image-preview: large`
 * erlaubt große Vorschaubilder in Ergebnislisten; die Längenbegrenzungen für
 * Textauszüge werden aufgehoben, damit die Auswahl beim Verzeichnis liegt.
 */
export const INDEXABLE_ROBOTS = {
  index: true,
  follow: true,
  'max-image-preview': 'large',
  'max-snippet': -1,
  'max-video-preview': -1,
} as const;

/** Anweisung für Ansichten ohne eigenen Inhalt: nicht aufnehmen, aber folgen. */
export const NOINDEX_ROBOTS = { index: false, follow: true } as const;

export type PreviewImage = {
  path: string;
  width: number;
  height: number;
  alt: string;
};

type PageMetadataInput = {
  /** Titel ohne Markenzusatz (der Wurzel-Layout ergänzt ihn). */
  title: string;
  /** Beschreibung für Ergebnislisten und Vorschaukarten. */
  description: string;
  /** Pfad der Seite innerhalb der Auslieferung, z. B. `/tools/dach/`. */
  path: string;
  /** Optionales Canonical-Ziel einer Alias-/Weiterleitungsroute. */
  canonicalPath?: string;
  /** Eigenes Vorschaubild für Twitter/X sowie Fallback für Open Graph; ohne Angabe gilt `DEFAULT_PREVIEW_IMAGE`. */
  image?: PreviewImage;
  /** Optionale geordnete Open-Graph-Bildliste (z. B. primäre Pin-Karte + horizontales Fallback). */
  openGraphImages?: readonly PreviewImage[];
  /** true = der Titel ist vollständig und wird nicht ergänzt. */
  absoluteTitle?: boolean;
  /**
   * false = die Seite wird nicht in den Index aufgenommen (`noindex,
   * follow`): Sie ist eine Ansicht oder ein internes Werkzeug, kein Inhalt,
   * der in Ergebnislisten stehen soll.
   */
  index?: boolean;
  /** Open-Graph-Typ (`article` für Fachartikel und Leitfäden, sonst `website`). */
  ogType?: 'website' | 'article';
  /** Veröffentlichungsdatum für `og:type="article"` (`article:published_time`, ISO-Datum). */
  publishedTime?: string;
  /** Änderungsdatum für `og:type="article"` (`article:modified_time`, ISO-Datum). */
  modifiedTime?: string;
  /** Autoren für `og:type="article"` (`article:author`); Standard ist `[SITE_NAME]`. */
  authors?: readonly string[];
};

/** Baut die Kopfdaten einer Seite aus Titel, Beschreibung und Pfad. */
export function pageMetadata({
  title,
  description,
  path,
  canonicalPath,
  image = DEFAULT_PREVIEW_IMAGE,
  openGraphImages,
  absoluteTitle = false,
  index = true,
  ogType = 'website',
  publishedTime,
  modifiedTime,
  authors,
}: PageMetadataInput): Metadata {
  const url = siteUrl(canonicalPath ?? path);
  const twitterImageUrl = siteUrl(image.path);
  const resolvedOpenGraphImages = openGraphImages && openGraphImages.length > 0 ? openGraphImages : [image];
  const openGraphBase = {
    locale: 'de_DE',
    siteName: SITE_NAME,
    url,
    title,
    description,
    images: resolvedOpenGraphImages.map((ogImage) => ({
      url: siteUrl(ogImage.path),
      width: ogImage.width,
      height: ogImage.height,
      alt: ogImage.alt,
    })),
  };
  const openGraph: NonNullable<Metadata['openGraph']> =
    ogType === 'article'
      ? {
          ...openGraphBase,
          type: 'article',
          ...(publishedTime ? { publishedTime } : {}),
          ...(modifiedTime ? { modifiedTime } : {}),
          authors: authors && authors.length > 0 ? [...authors] : [SITE_NAME],
        }
      : {
          ...openGraphBase,
          type: 'website',
        };

  const isCanonical = index && canonicalPath === undefined;

  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: {
      canonical: url,
      ...(isCanonical
        ? {
            types: {
              'text/markdown': [
                {
                  url: siteUrl(markdownPathForRoute(path)),
                  title: `${title} (Markdown)`,
                },
              ],
            },
          }
        : {}),
    },
    robots: index ? INDEXABLE_ROBOTS : NOINDEX_ROBOTS,
    openGraph,
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [{ url: twitterImageUrl, alt: image.alt }],
    },
  };
}
