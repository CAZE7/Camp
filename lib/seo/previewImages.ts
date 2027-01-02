/**
 * lib/seo/previewImages.ts — EINE Quelle für Vorschaubilder in Open Graph,
 * Twitter/X und JSON-LD (`WebPage.image`, `TechArticle.image`,
 * `WebApplication.screenshot`).
 *
 * Vorrangregel:
 *   1. Explizites `page.ogImage` (statische Routen wie `/elektrik-planung/`)
 *      steht immer an erster Stelle für Open Graph sowie allein für Twitter/X
 *      und JSON-LD. Existiert zusätzlich eine Pin-Karte mit abweichendem Pfad
 *      in `lib/seo/pins.manifest.json`, wird diese 1000×1500-Pin-Grafik als
 *      zweites `og:image` für Pinterest angehängt.
 *   2. Routen ohne `page.ogImage`, aber mit Pin-Karte(n) in
 *      `lib/seo/pins.manifest.json`, nutzen die primäre 1000×1500-Pin-Grafik
 *      als erstes `og:image` und im JSON-LD; `DEFAULT_PREVIEW_IMAGE` bleibt
 *      horizontales Open-Graph-Fallback und alleiniges `twitter:image`.
 *   3. Alle übrigen Routen nutzen `DEFAULT_PREVIEW_IMAGE`.
 *
 * Für JSON-LD gelten freigegebene Produktionsfotos aus `lib/seo/bildSitemap.ts`
 * vorrangig gegenüber dem abgeleiteten Vorschaubild, sobald welche freigegeben
 * sind.
 *
 * Kein React, keine App-Importe (ARCHITECTURE-RULES Rule A/B).
 */

import { siteUrl } from '../site';

import {
  bildZuSchemaKnoten,
  freigegebeneBilder,
  PRODUKTIONSBILDER,
  type Produktionsbild,
} from './bildSitemap';
import type { JsonLdNode } from './jsonLd';
import { PIN_HEIGHT, PIN_WIDTH, pinCardsForPath } from './pinCards';
import type { PageEntry } from './types';

export type PreviewImage = {
  path: string;
  width: number;
  height: number;
  alt: string;
};

/** Vorschaubild, das gilt, wenn eine Seite kein eigenes mitbringt. */
export const DEFAULT_PREVIEW_IMAGE = {
  path: '/og/12v-planer.png',
  width: 1200,
  height: 630,
  alt: '12V-Planer — Werkzeuge für den Camper-Ausbau: Elektrik, Dach und Heizlast',
} as const;

/**
 * Leitet die Open-Graph- und Twitter-Vorschaubilder einer Route ab:
 * 1. Explizites `page.ogImage` (statische Routen) steht an erster Stelle für
 *    Open Graph und gilt allein für Twitter/X. Existiert zusätzlich eine
 *    primäre Pin-Karte mit abweichendem Pfad, wird diese 1000×1500-Pin-Grafik
 *    als zweites `og:image` angehängt.
 * 2. Routen ohne `page.ogImage`, aber mit Pin-Karte(n), liefern die primäre
 *    1000×1500-Pin-Grafik als erstes `og:image`, gefolgt von `DEFAULT_PREVIEW_IMAGE`
 *    als horizontalem Open-Graph-Fallback und alleinigem `twitter:image`.
 * 3. Alle übrigen Routen verwenden `DEFAULT_PREVIEW_IMAGE`.
 */
export function previewImagesForPage(page: Pick<PageEntry, 'path' | 'ogImage'>): {
  readonly openGraphImages: readonly PreviewImage[];
  readonly twitterImage: PreviewImage;
} {
  const primaryPin = pinCardsForPath(page.path)[0];
  const pinImage: PreviewImage | undefined = primaryPin
    ? {
        path: `/pins/${primaryPin.filename}`,
        width: PIN_WIDTH,
        height: PIN_HEIGHT,
        alt: primaryPin.alt,
      }
    : undefined;

  if (page.ogImage) {
    return {
      openGraphImages:
        pinImage && pinImage.path !== page.ogImage.path ? [page.ogImage, pinImage] : [page.ogImage],
      twitterImage: page.ogImage,
    };
  }

  if (pinImage) {
    return {
      openGraphImages: [pinImage, DEFAULT_PREVIEW_IMAGE],
      twitterImage: DEFAULT_PREVIEW_IMAGE,
    };
  }

  return {
    openGraphImages: [DEFAULT_PREVIEW_IMAGE],
    twitterImage: DEFAULT_PREVIEW_IMAGE,
  };
}

/** Verschachtelter `ImageObject`-Knoten für ein Vorschaubild (`WebPage.image`). */
export function previewImageToSchemaNode(image: PreviewImage, basePath?: string): JsonLdNode {
  const url = siteUrl(image.path, basePath);
  return {
    '@type': 'ImageObject',
    contentUrl: url,
    url,
    description: image.alt,
    width: image.width,
    height: image.height,
  };
}

/**
 * Löst die strukturierten Bildangaben einer Route für JSON-LD auf:
 * - Freigegebene Produktionsfotos (`freigegebeneBilder()`) haben Vorrang und
 *   werden als verschachtelte `ImageObject`-Knoten ausgegeben.
 * - Andernfalls wird das primäre Vorschaubild aus `previewImagesForPage()`
 *   genutzt: als verschachteltes `ImageObject` für `WebPage.image` und als
 *   absolute Same-Origin-URL für `TechArticle.image` und `WebApplication.screenshot`.
 */
export function structuredDataImagesForPage(
  page: Pick<PageEntry, 'path' | 'ogImage'>,
  bilder: readonly Produktionsbild[] = PRODUKTIONSBILDER,
  basePath?: string
): {
  readonly webPageImages: readonly JsonLdNode[];
  readonly media: string | readonly JsonLdNode[];
  readonly primaryImageUrl: string;
} {
  const freigegeben = freigegebeneBilder(bilder).filter((bild) => bild.seite === page.path);
  if (freigegeben.length > 0) {
    const bildKnoten = freigegeben.map((bild) => bildZuSchemaKnoten(bild, siteUrl(bild.pfad, basePath)));
    return {
      webPageImages: bildKnoten,
      media: bildKnoten,
      primaryImageUrl: siteUrl(freigegeben[0]!.pfad, basePath),
    };
  }

  const primaryImage = previewImagesForPage(page).openGraphImages[0]!;
  const primaryImageUrl = siteUrl(primaryImage.path, basePath);
  return {
    webPageImages: [previewImageToSchemaNode(primaryImage, basePath)],
    media: primaryImageUrl,
    primaryImageUrl,
  };
}
