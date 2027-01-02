import { describe, expect, it } from 'vitest';

import { DEFAULT_PREVIEW_IMAGE } from '@/app/siteMetadata';
import { CONTENT_PAGES } from '@/lib/seo/content';
import { isNormalizedContentRevision, normalizeContentRevision } from '@/lib/seo/contentRevision';
import { indexablePages, nonIndexablePages, PAGES } from '@/lib/seo/inventory';
import { PIN_HEIGHT, PIN_WIDTH, pinCardsForPath } from '@/lib/seo/pinCards';
import {
  DEFAULT_PREVIEW_IMAGE as LIB_DEFAULT_PREVIEW_IMAGE,
  previewImagesForPage as libPreviewImagesForPage,
  structuredDataImagesForPage,
} from '@/lib/seo/previewImages';
import { SITE_AUTHOR_PROFILE_PATH, siteUrl } from '@/lib/site';

import { metadataFor, metadataForPage, previewImagesForPage } from './seoMetadata';

describe('SEO-Metadaten und Inventar', () => {
  it('hält jede Route eindeutig im Inventar und mit vollständigen Kopfdaten', () => {
    const paths = PAGES.map((page) => page.path);
    expect(new Set(paths).size).toBe(paths.length);

    for (const page of PAGES) {
      const metadata = metadataForPage(page.path);
      expect(page.title.trim(), page.path).not.toBe('');
      expect(page.description.trim(), page.path).not.toBe('');
      expect(metadata.description, page.path).toBe(page.description);
      const canonical = siteUrl(page.canonicalPath ?? page.path);
      expect(metadata.alternates?.canonical, page.path).toBe(canonical);
      expect(metadata.openGraph?.url, page.path).toBe(canonical);
      expect(canonical, page.path).not.toContain('utm_');
      expect(metadata.openGraph?.title, page.path).toBe(page.title);
      expect(metadata.openGraph?.description, page.path).toBe(page.description);
      expect(metadata.twitter?.title, page.path).toBe(page.title);
      expect(metadata.twitter?.description, page.path).toBe(page.description);
    }
  });

  it('kennzeichnet nur die inventarisierten Ansichten als noindex', () => {
    for (const page of indexablePages()) {
      expect(metadataForPage(page.path).robots, page.path).toMatchObject({ index: true, follow: true });
    }
    for (const page of nonIndexablePages()) {
      expect(metadataForPage(page.path).robots, page.path).toEqual({ index: false, follow: true });
    }
    // Weiterleitungsadressen bleiben ohne noindex, signalisieren aber das
    // aktuelle Ziel als Canonical und stehen weiterhin nicht in der Sitemap.
    expect(nonIndexablePages().map((page) => page.path)).toEqual(['/ki-assistent/']);
    for (const path of ['/ueber-werft/', '/ueber-elektroplaner/']) {
      const page = PAGES.find((entry) => entry.path === path)!;
      expect(page.indexability).toBe('index');
      expect(page.canonicalPath).toBe('/ueber-12v-planer/');
      expect(page.sitemap).toBeUndefined();
      expect(metadataForPage(path).robots).toMatchObject({ index: true, follow: true });
    }
  });

  it('stoppt unbekannte Routen und abweichende Inhaltsmetadaten', () => {
    expect(() => metadataForPage('/nicht-im-inventar/')).toThrow(/fehlt im SEO-Inventar/);
    const content = CONTENT_PAGES[0]!;
    expect(() => metadataFor({ ...content, title: `${content.title} abweichend` })).toThrow(
      /Metadaten und Inhalt.*weichen voneinander ab/
    );
  });

  it('leitet die Metadaten datengetriebener Seiten aus demselben Inventareintrag ab', () => {
    for (const content of CONTENT_PAGES) {
      const metadata = metadataFor(content);
      expect(metadata.description).toBe(content.description);
      expect(metadata.alternates?.canonical).toBe(siteUrl(content.path));
    }
  });

  it('setzt og:type auf article für Fachartikel und HowTo-Leitfäden und sonst auf website', () => {
    let articleCount = 0;
    for (const page of PAGES) {
      const metadata = metadataForPage(page.path);
      const openGraph = metadata.openGraph as
        | {
            type?: string;
            publishedTime?: string;
            modifiedTime?: string;
            authors?: string[];
          }
        | undefined;
      const expectsArticle =
        page.structuredData.includes('TechArticle') || page.structuredData.includes('HowTo');
      expect(openGraph?.type, page.path).toBe(expectsArticle ? 'article' : 'website');
      if (expectsArticle) {
        articleCount += 1;
        expect(page.contentRevision, page.path).toBeDefined();
        const expectedDate = normalizeContentRevision(page.contentRevision!);
        expect(isNormalizedContentRevision(openGraph?.publishedTime ?? ''), page.path).toBe(true);
        expect(openGraph?.publishedTime, page.path).toBe(expectedDate);
        expect(openGraph?.modifiedTime, page.path).toBe(expectedDate);
        expect(openGraph?.authors, page.path).toEqual([siteUrl(SITE_AUTHOR_PROFILE_PATH)]);
      } else {
        expect('publishedTime' in (openGraph ?? {}), page.path).toBe(false);
        expect('modifiedTime' in (openGraph ?? {}), page.path).toBe(false);
        expect('authors' in (openGraph ?? {}), page.path).toBe(false);
      }
    }
    expect(articleCount).toBe(50);
  });

  it('leitet primäre 1000×1500-Pin-OG-Bilder ab und hängt Pins auch an explizite ogImage-Routen an', () => {
    let explicitOgWithPinCount = 0;
    let explicitOgWithoutPinCount = 0;
    let derivedPinOgCount = 0;
    let defaultOnlyCount = 0;

    for (const page of PAGES) {
      const metadata = metadataForPage(page.path);
      const ogImages = metadata.openGraph?.images;
      const twitterImages = metadata.twitter?.images;
      const pins = pinCardsForPath(page.path);

      if (page.ogImage) {
        const primaryPin = pins[0];
        const expectedOgImages = [
          {
            url: siteUrl(page.ogImage.path),
            width: page.ogImage.width,
            height: page.ogImage.height,
            alt: page.ogImage.alt,
          },
        ];
        if (primaryPin && `/pins/${primaryPin.filename}` !== page.ogImage.path) {
          explicitOgWithPinCount += 1;
          expectedOgImages.push({
            url: siteUrl(`/pins/${primaryPin.filename}`),
            width: PIN_WIDTH,
            height: PIN_HEIGHT,
            alt: primaryPin.alt,
          });
        } else {
          explicitOgWithoutPinCount += 1;
        }
        expect(ogImages, page.path).toEqual(expectedOgImages);
        expect(twitterImages, page.path).toEqual([
          {
            url: siteUrl(page.ogImage.path),
            alt: page.ogImage.alt,
          },
        ]);
      } else if (pins.length > 0) {
        derivedPinOgCount += 1;
        const primaryPin = pins[0]!;
        expect(ogImages, page.path).toEqual([
          {
            url: siteUrl(`/pins/${primaryPin.filename}`),
            width: PIN_WIDTH,
            height: PIN_HEIGHT,
            alt: primaryPin.alt,
          },
          {
            url: siteUrl(DEFAULT_PREVIEW_IMAGE.path),
            width: DEFAULT_PREVIEW_IMAGE.width,
            height: DEFAULT_PREVIEW_IMAGE.height,
            alt: DEFAULT_PREVIEW_IMAGE.alt,
          },
        ]);
        expect(twitterImages, page.path).toEqual([
          {
            url: siteUrl(DEFAULT_PREVIEW_IMAGE.path),
            alt: DEFAULT_PREVIEW_IMAGE.alt,
          },
        ]);
      } else {
        defaultOnlyCount += 1;
        expect(ogImages, page.path).toEqual([
          {
            url: siteUrl(DEFAULT_PREVIEW_IMAGE.path),
            width: DEFAULT_PREVIEW_IMAGE.width,
            height: DEFAULT_PREVIEW_IMAGE.height,
            alt: DEFAULT_PREVIEW_IMAGE.alt,
          },
        ]);
        expect(twitterImages, page.path).toEqual([
          {
            url: siteUrl(DEFAULT_PREVIEW_IMAGE.path),
            alt: DEFAULT_PREVIEW_IMAGE.alt,
          },
        ]);
      }
    }

    expect(explicitOgWithPinCount).toBe(7);
    expect(explicitOgWithoutPinCount).toBe(0);
    expect(explicitOgWithPinCount + explicitOgWithoutPinCount).toBe(7);
    expect(derivedPinOgCount).toBeGreaterThanOrEqual(14);
    expect(defaultOnlyCount).toBeGreaterThan(0);
  });

  it('re-exportiert DEFAULT_PREVIEW_IMAGE und previewImagesForPage identisch zu lib/seo/previewImages und hält OG/JSON-LD-Parität', () => {
    expect(DEFAULT_PREVIEW_IMAGE).toBe(LIB_DEFAULT_PREVIEW_IMAGE);
    expect(previewImagesForPage).toBe(libPreviewImagesForPage);

    for (const page of PAGES) {
      const ogPreview = previewImagesForPage(page);
      const structured = structuredDataImagesForPage(page);
      expect(structured.primaryImageUrl, page.path).toBe(siteUrl(ogPreview.openGraphImages[0]!.path));
    }
  });
});
