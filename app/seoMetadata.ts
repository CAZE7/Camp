import type { Metadata } from 'next';

import { pageMetadata } from '@/app/siteMetadata';
import { normalizeContentRevision } from '@/lib/seo/contentRevision';
import { expectedOgTypeFor, pageByPath } from '@/lib/seo/inventory';
import { previewImagesForPage } from '@/lib/seo/previewImages';
import type { SeoPageContent } from '@/lib/seo/types';
import { SITE_NAME } from '@/lib/site';

export { previewImagesForPage };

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
