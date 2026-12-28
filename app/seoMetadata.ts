import type { Metadata } from 'next';

import { DEFAULT_PREVIEW_IMAGE, pageMetadata, type PreviewImage } from '@/app/siteMetadata';
import { normalizeContentRevision } from '@/lib/seo/contentRevision';
import { expectedOgTypeFor, pageByPath } from '@/lib/seo/inventory';
import { PIN_HEIGHT, PIN_WIDTH, pinCardsForPath } from '@/lib/seo/pinCards';
import type { PageEntry, SeoPageContent } from '@/lib/seo/types';
import { SITE_NAME } from '@/lib/site';

/**
 * Leitet die Open-Graph- und Twitter-Vorschaubilder einer Route ab:
 * 1. Explizites `page.ogImage` (statische Routen) gilt für Open Graph und Twitter.
 * 2. Routen ohne `page.ogImage`, aber mit Pin-Karte(n), liefern die primäre
 *    1000×1500-Pin-Grafik als erstes `og:image`, gefolgt von `DEFAULT_PREVIEW_IMAGE`
 *    als horizontalem Open-Graph-Fallback und alleinigem `twitter:image`.
 * 3. Alle übrigen Routen verwenden `DEFAULT_PREVIEW_IMAGE`.
 */
export function previewImagesForPage(page: Pick<PageEntry, 'path' | 'ogImage'>): {
  readonly openGraphImages: readonly PreviewImage[];
  readonly twitterImage: PreviewImage;
} {
  if (page.ogImage) {
    return {
      openGraphImages: [page.ogImage],
      twitterImage: page.ogImage,
    };
  }

  const primaryPin = pinCardsForPath(page.path)[0];
  if (primaryPin) {
    const pinImage: PreviewImage = {
      path: `/pins/${primaryPin.filename}`,
      width: PIN_WIDTH,
      height: PIN_HEIGHT,
      alt: primaryPin.alt,
    };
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

/**
 * Brücke zwischen Seiteninventar und Next-Metadaten.
 *
 * `lib/seo/inventory.ts` ist die Quelle der statischen Routenkopfdaten; Inhalte
 * aus `lib/seo/content/` liefern ihre Werte an dasselbe Inventar. Canonical,
 * robots, Open Graph und Twitter werden anschließend ausschließlich vom
 * zentralen Builder in `app/siteMetadata.ts` erzeugt.
 */
export function metadataForPage(path: string): Metadata {
  const page = pageByPath(path);
  if (!page) throw new Error(`Route "${path}" fehlt im SEO-Inventar.`);

  const ogType = expectedOgTypeFor(page);
  const articleDate =
    ogType === 'article' && page.contentRevision ? normalizeContentRevision(page.contentRevision) : undefined;
  const preview = previewImagesForPage(page);

  return pageMetadata({
    title: page.title,
    description: page.description,
    path: page.path,
    ...(page.canonicalPath ? { canonicalPath: page.canonicalPath } : {}),
    absoluteTitle: page.absoluteTitle ?? false,
    index: page.indexability === 'index',
    ogType,
    ...(articleDate
      ? {
          publishedTime: articleDate,
          modifiedTime: articleDate,
        }
      : {}),
    ...(ogType === 'article' ? { authors: [SITE_NAME] } : {}),
    image: preview.twitterImage,
    openGraphImages: preview.openGraphImages,
  });
}

/** Übergang für datengetriebene Routen; Inhalt und Inventar müssen übereinstimmen. */
export function metadataFor(content: SeoPageContent, path: string = content.path): Metadata {
  const page = pageByPath(path);
  if (!page) throw new Error(`Inhaltsroute "${path}" fehlt im SEO-Inventar.`);
  if (page.title !== content.title || page.description !== content.description) {
    throw new Error(`Metadaten und Inhalt für "${path}" weichen voneinander ab.`);
  }
  return metadataForPage(path);
}
