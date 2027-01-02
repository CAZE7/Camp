import { describe, expect, it } from 'vitest';

import { SITE_AUTHOR_PROFILE_PATH, siteUrl } from '@/lib/site';

import { DEFAULT_PREVIEW_IMAGE, pageMetadata } from './siteMetadata';

/**
 * Die Kopfdaten sind eine Zusage an Suchmaschinen und Vorschau-Dienste.
 * Geprüft werden die Felder, deren Fehlen in einem Audit zuerst auffällt:
 * Bezugsadresse und Verweis auf die Seite selbst, Bild mit Maßen und
 * Alternativtext, Anweisung an Crawler sowie die Unterscheidung zwischen
 * „Titel wird ergänzt" und „Titel ist vollständig".
 */
describe('pageMetadata', () => {
  const minimal = pageMetadata({
    title: 'Dach-Planer',
    description: 'Beschreibung der Seite.',
    path: '/tools/dach/',
  });

  it('verweist auf die eigene Adresse', () => {
    expect(minimal.alternates?.canonical).toBe(siteUrl('/tools/dach/'));
    expect(minimal.alternates?.types?.['text/markdown']).toEqual([
      {
        url: siteUrl('/tools/dach.md'),
        title: 'Dach-Planer (Markdown)',
      },
    ]);
    expect(minimal.openGraph?.url).toBe(siteUrl('/tools/dach/'));
  });

  it('setzt keinen text/markdown-Verweis für noindex- oder Weiterleitungsseiten', () => {
    const noindex = pageMetadata({
      title: 'Intern',
      description: 'Nicht indexierbar.',
      path: '/ki-assistent/',
      index: false,
    });
    expect(noindex.alternates?.types).toBeUndefined();

    const alias = pageMetadata({
      title: 'Alias',
      description: 'Weiterleitung.',
      path: '/ueber-werft/',
      canonicalPath: '/ueber-12v-planer/',
    });
    expect(alias.alternates?.types).toBeUndefined();
  });

  it('gibt ein vollständiges Vorschaubild an, wenn keines übergeben wird', () => {
    const images = minimal.openGraph?.images as Array<{
      url: string;
      width: number;
      height: number;
      alt: string;
    }>;

    expect(images).toHaveLength(1);
    expect(images[0]?.url).toBe(siteUrl(DEFAULT_PREVIEW_IMAGE.path));
    expect(images[0]?.width).toBe(1200);
    expect(images[0]?.height).toBe(630);
    expect(images[0]?.alt).not.toBe('');
    expect(minimal.twitter).toMatchObject({ card: 'summary_large_image' });
  });

  it('unterstützt mehrere geordnete Open-Graph-Bilder und hält Twitter auf dem horizontalen Vorschaubild', () => {
    const pinImage = {
      path: '/pins/kabelquerschnitt-12v.png',
      width: 1000,
      height: 1500,
      alt: 'Spickzettel Kabelquerschnitt-Tabelle 12 V',
    };
    const meta = pageMetadata({
      title: 'Kabelquerschnitt 12 V',
      description: 'Kabelquerschnitt berechnen.',
      path: '/camper-elektrik/kabelquerschnitt/',
      openGraphImages: [pinImage, DEFAULT_PREVIEW_IMAGE],
    });

    expect(meta.openGraph?.images).toEqual([
      {
        url: siteUrl(pinImage.path),
        width: 1000,
        height: 1500,
        alt: pinImage.alt,
      },
      {
        url: siteUrl(DEFAULT_PREVIEW_IMAGE.path),
        width: DEFAULT_PREVIEW_IMAGE.width,
        height: DEFAULT_PREVIEW_IMAGE.height,
        alt: DEFAULT_PREVIEW_IMAGE.alt,
      },
    ]);
    expect(meta.twitter?.images).toEqual([
      {
        url: siteUrl(DEFAULT_PREVIEW_IMAGE.path),
        alt: DEFAULT_PREVIEW_IMAGE.alt,
      },
    ]);
  });

  it('überlässt den Titel der Vorlage des Wurzel-Layouts', () => {
    expect(minimal.title).toBe('Dach-Planer');
  });

  it('kennzeichnet einen vollständigen Titel als absolut', () => {
    const absolute = pageMetadata({
      title: 'Vollständiger Titel ohne Zusatz',
      description: 'Beschreibung der Seite.',
      path: '/',
      absoluteTitle: true,
    });

    expect(absolute.title).toEqual({ absolute: 'Vollständiger Titel ohne Zusatz' });
  });

  it('erlaubt das Indexieren ausdrücklich und großzügig', () => {
    expect(minimal.robots).toEqual({
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
      'max-video-preview': -1,
    });
  });

  it('nimmt Ansichten ohne eigenen Inhalt aus dem Index, ohne sie abzuschneiden', () => {
    const internal = pageMetadata({
      title: 'Design-System',
      description: 'Interne Übersicht.',
      path: '/design-system/',
      index: false,
    });

    expect(internal.robots).toEqual({ index: false, follow: true });
  });

  it('setzt openGraph.type standardmäßig auf website und unterstützt article', () => {
    expect((minimal.openGraph as { type?: string } | undefined)?.type).toBe('website');

    const article = pageMetadata({
      title: 'Ausbau-Fahrplan',
      description: 'Beschreibung des Leitfadens.',
      path: '/guides/ausbau-fahrplan/',
      ogType: 'article',
    });
    expect(article.openGraph).toMatchObject({
      type: 'article',
      authors: [siteUrl(SITE_AUTHOR_PROFILE_PATH)],
    });
    expect('publishedTime' in (article.openGraph ?? {})).toBe(false);
    expect('modifiedTime' in (article.openGraph ?? {})).toBe(false);
  });

  it('gibt publishedTime, modifiedTime und authors nur bei ogType="article" aus', () => {
    const article = pageMetadata({
      title: 'Sicherungen im Camper',
      description: 'Leitungsabsicherung nach DIN VDE 0298-4.',
      path: '/camper-elektrik/sicherungen/',
      ogType: 'article',
      publishedTime: '2026-10-01',
      modifiedTime: '2026-11-15',
      authors: ['Redaktion 12V-Planer'],
    });
    expect(article.openGraph).toMatchObject({
      type: 'article',
      publishedTime: '2026-10-01',
      modifiedTime: '2026-11-15',
      authors: ['Redaktion 12V-Planer'],
    });

    const website = pageMetadata({
      title: 'Dach-Planer',
      description: 'Beschreibung der Seite.',
      path: '/tools/dach/',
      ogType: 'website',
      publishedTime: '2026-10-01',
      modifiedTime: '2026-11-15',
      authors: ['Redaktion 12V-Planer'],
    });
    expect((website.openGraph as { type?: string } | undefined)?.type).toBe('website');
    expect('publishedTime' in (website.openGraph ?? {})).toBe(false);
    expect('modifiedTime' in (website.openGraph ?? {})).toBe(false);
    expect('authors' in (website.openGraph ?? {})).toBe(false);
  });
});
