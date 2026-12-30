import { describe, expect, it } from 'vitest';

import type { Produktionsbild } from '@/lib/seo/bildSitemap';
import { PIN_HEIGHT, PIN_WIDTH, pinCardsForPath } from '@/lib/seo/pinCards';
import {
  DEFAULT_PREVIEW_IMAGE,
  previewImagesForPage,
  previewImageToSchemaNode,
  structuredDataImagesForPage,
} from '@/lib/seo/previewImages';
import { siteUrl } from '@/lib/site';

describe('lib/seo/previewImages', () => {
  it('bevorzugt explizite page.ogImage für Open Graph, Twitter und JSON-LD und hängt eine primäre Pin-Grafik als zweites og:image an', () => {
    const ogImage = {
      path: '/og/elektrik-planung.png',
      width: 1200,
      height: 630,
      alt: 'Vorschaubild Elektrik-Planung',
    };
    const page = { path: '/elektrik-planung/', ogImage };
    const primaryPin = pinCardsForPath(page.path)[0]!;
    expect(primaryPin).toBeDefined();

    const preview = previewImagesForPage(page);
    expect(preview.openGraphImages).toEqual([
      ogImage,
      {
        path: `/pins/${primaryPin.filename}`,
        width: PIN_WIDTH,
        height: PIN_HEIGHT,
        alt: primaryPin.alt,
      },
    ]);
    expect(preview.twitterImage).toEqual(ogImage);

    const structured = structuredDataImagesForPage(page);
    expect(structured.primaryImageUrl).toBe(siteUrl('/og/elektrik-planung.png'));
    expect(structured.media).toBe(siteUrl('/og/elektrik-planung.png'));
    expect(structured.webPageImages).toEqual([previewImageToSchemaNode(ogImage)]);
  });

  it('liefert für explizite page.ogImage-Routen ohne Pin nur das explizite Vorschaubild', () => {
    const ogImage = {
      path: '/og/elektrik-planung.png',
      width: 1200,
      height: 630,
      alt: '12V-Planer — Schaltplan im Vollbild mit Bauteilkatalog und Zeichenfläche',
    };
    const page = { path: '/pruefseite-ohne-pin/', ogImage };
    expect(pinCardsForPath(page.path)).toEqual([]);

    const preview = previewImagesForPage(page);
    expect(preview.openGraphImages).toEqual([ogImage]);
    expect(preview.twitterImage).toEqual(ogImage);
  });

  it('verhindert doppelte Einträge, wenn page.ogImage bereits auf den Pfad der primären Pin-Grafik zeigt', () => {
    const path = '/elektrik-planung/';
    const primaryPin = pinCardsForPath(path)[0]!;
    expect(primaryPin).toBeDefined();

    const ogImage = {
      path: `/pins/${primaryPin.filename}`,
      width: PIN_WIDTH,
      height: PIN_HEIGHT,
      alt: primaryPin.alt,
    };
    const preview = previewImagesForPage({ path, ogImage });
    expect(preview.openGraphImages).toEqual([ogImage]);
    expect(preview.twitterImage).toEqual(ogImage);
  });

  it('nutzt primäre Pin-Grafik für Open Graph und JSON-LD, hält Twitter aber horizontal auf DEFAULT_PREVIEW_IMAGE', () => {
    const path = '/camper-elektrik/kabelquerschnitt/';
    const primaryPin = pinCardsForPath(path)[0]!;
    expect(primaryPin).toBeDefined();

    const preview = previewImagesForPage({ path });
    expect(preview.openGraphImages).toEqual([
      {
        path: `/pins/${primaryPin.filename}`,
        width: PIN_WIDTH,
        height: PIN_HEIGHT,
        alt: primaryPin.alt,
      },
      DEFAULT_PREVIEW_IMAGE,
    ]);
    expect(preview.twitterImage).toEqual(DEFAULT_PREVIEW_IMAGE);

    const structured = structuredDataImagesForPage({ path });
    const expectedUrl = siteUrl(`/pins/${primaryPin.filename}`);
    expect(structured.primaryImageUrl).toBe(expectedUrl);
    expect(structured.media).toBe(expectedUrl);
    expect(structured.webPageImages).toEqual([
      {
        '@type': 'ImageObject',
        contentUrl: expectedUrl,
        url: expectedUrl,
        description: primaryPin.alt,
        width: PIN_WIDTH,
        height: PIN_HEIGHT,
      },
    ]);
  });

  it('fällt ohne ogImage und ohne Pin auf DEFAULT_PREVIEW_IMAGE zurück', () => {
    const page = { path: '/pruefseite-ohne-pin/' };

    const preview = previewImagesForPage(page);
    expect(preview.openGraphImages).toEqual([DEFAULT_PREVIEW_IMAGE]);
    expect(preview.twitterImage).toEqual(DEFAULT_PREVIEW_IMAGE);

    const structured = structuredDataImagesForPage(page);
    const expectedUrl = siteUrl(DEFAULT_PREVIEW_IMAGE.path);
    expect(structured.primaryImageUrl).toBe(expectedUrl);
    expect(structured.media).toBe(expectedUrl);
    expect(structured.webPageImages).toEqual([previewImageToSchemaNode(DEFAULT_PREVIEW_IMAGE)]);
  });

  it('bevorzugt freigegebene Produktionsfotos vor Pin- und Standard-Vorschaubildern im JSON-LD', () => {
    const freigegebenesFoto: Produktionsbild = {
      pfad: '/bilder/a-01-kabelverlegung-1200.avif',
      seite: '/camper-elektrik/kabelquerschnitt/',
      alt: 'Verlegte 12-V-Leitungen im Wellrohr.',
      bildunterschrift: 'Sauber geführte 12-V-Leitungen entlang des Holms.',
      breite: 1200,
      hoehe: 800,
      rechteGeklaert: true,
    };
    const unfreigegebenesFoto: Produktionsbild = {
      ...freigegebenesFoto,
      pfad: '/bilder/a-02-entwurf-1200.avif',
      rechteGeklaert: false,
    };

    const structured = structuredDataImagesForPage({ path: '/camper-elektrik/kabelquerschnitt/' }, [
      unfreigegebenesFoto,
      freigegebenesFoto,
    ]);
    const expectedUrl = siteUrl(freigegebenesFoto.pfad);
    expect(structured.primaryImageUrl).toBe(expectedUrl);
    expect(structured.webPageImages).toEqual([
      {
        '@type': 'ImageObject',
        contentUrl: expectedUrl,
        url: expectedUrl,
        description: freigegebenesFoto.alt,
        caption: freigegebenesFoto.bildunterschrift,
        width: 1200,
        height: 800,
      },
    ]);
    expect(structured.media).toEqual(structured.webPageImages);
  });
});
