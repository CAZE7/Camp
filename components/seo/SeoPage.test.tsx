import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { DEFAULT_PREVIEW_IMAGE } from '@/app/siteMetadata';
import { CONTENT_PAGES } from '@/lib/seo/content';
import { AUSAUS_DOKUMENTATION_CONTENT } from '@/lib/seo/content/ausbau-dokumentation';
import { NORM_CATALOG } from '@/lib/seo/normCatalog';
import { ELECTRICAL_CALCULATOR_DEEP_LINKS, toolDeepLinkTemplateUrl } from '@/lib/seo/toolDeepLinks';
import type { SeoPageContent } from '@/lib/seo/types';
import { siteNodeId, siteUrl } from '@/lib/site';
import { buttonVariants } from '@/components/ui/button';

import { jsonLdFor, SeoPage } from './SeoPage';

/**
 * Der Tisch-Scrollbereich ist der einzige Ort im Gerüst, an dem Inhalt breiter
 * als der Text werden kann. Er muss per Tastatur erreichbar sein — die
 * axe-Regel `scrollable-region-focusable` hat genau das im
 * Barrierefreiheitslauf angemahnt (WCAG 2.1.1). Dieser Test hält die
 * Eigenschaft ohne Browser fest; der eigentliche Nachweis läuft in
 * `tests/e2e/a11y.spec.ts`.
 */
const SEITE: SeoPageContent = {
  path: '/pruefseite/',
  slug: 'pruefseite',
  topicId: 'camper-elektrik',
  kind: 'cluster',
  title: 'Prüfseite',
  description: 'Eine Seite für den Test des Gerüsts, ohne Aussage über die Anwendung selbst.',
  h1: 'Prüfseite',
  lead: 'Einleitungstext.',
  priority: 'P3',
  sections: [
    {
      id: 'tabelle',
      heading: 'Spannungsfall je Querschnitt',
      table: {
        caption: 'Modellrechnung bei 12 V',
        head: ['Querschnitt', 'ΔU'],
        rows: [['2,5 mm²', '5,75 %']],
      },
    },
    {
      id: 'liste',
      heading: 'Reihenfolge',
      list: { items: ['Erst rechnen', 'Dann verlegen'], ordered: true },
    },
  ],
  related: [{ href: '/camper-elektrik/', label: 'Überblick' }],
  contentRevision: '2026-10',
  changeFrequency: 'monthly',
  sitemapPriority: 0.5,
};

describe('SeoPage', () => {
  it('gibt dem scrollbaren Tabellenrahmen einen Tab-Schritt und einen Namen', () => {
    render(<SeoPage page={SEITE} />);

    const region = screen.getByRole('group', { name: 'Tabelle: Spannungsfall je Querschnitt' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region.querySelector('table')).not.toBeNull();
  });

  it('zeigt Tabelle, Bildunterschrift und den weiteren Weg', () => {
    render(<SeoPage page={SEITE} />);

    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('Modellrechnung bei 12 V')).toBeInTheDocument();
    // Next normalisiert im gerenderten href den abschließenden Schrägstrich;
    // im Export steht wieder die volle Adresse (geprüft von scripts/seo/).
    expect(screen.getByRole('link', { name: 'Überblick' })).toHaveAttribute('href', '/camper-elektrik');
  });

  it('nutzt für alle drei Weiter-CTAs den vollständigen Button-Zustandsvertrag (B11)', () => {
    render(<SeoPage page={SEITE} />);

    const primary = screen.getByRole('link', { name: '12V-Planer öffnen' });
    const secondary = [
      screen.getByRole('link', { name: 'Rechner und Normgrundlagen' }),
      screen.getByRole('link', { name: 'Alle Rechner ansehen' }),
    ];
    expect(primary.className).toBe(buttonVariants({ variant: 'default' }));
    for (const link of secondary) {
      expect(link.className).toBe(buttonVariants({ variant: 'outline' }));
    }
  });

  it('rendert section.links mit variant="primary" als primären Button, Standard-Links bleiben Fließtext', () => {
    const mitPrimaryLink: SeoPageContent = {
      ...SEITE,
      sections: [
        {
          id: 'oeffnen',
          heading: 'Vorlage direkt im Planer nutzen',
          links: [
            { href: '/planer/?template=kastenwagen', label: 'Im Planer öffnen', variant: 'primary' },
            { href: '/camper-elektrik/sicherungen/', label: 'Sicherungen dimensionieren' },
          ],
        },
      ],
    };

    render(<SeoPage page={mitPrimaryLink} />);

    const primaryLink = screen.getByRole('link', { name: 'Im Planer öffnen' });
    const plainLink = screen.getByRole('link', { name: 'Sicherungen dimensionieren' });
    expect(primaryLink.className).toBe(buttonVariants({ variant: 'default' }));
    expect(plainLink.className).not.toContain('bg-primary');
  });

  it('beschreibt die Seite in genau einer Hauptüberschrift', () => {
    render(<SeoPage page={SEITE} />);

    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('Prüfseite');
  });

  /**
   * Reihenfolge-Vertrag aus der Agenten-Sitzung „Ladebooster Vergleichsplan":
   * Die Scan-Schicht muss VOR den Ratgeber-Abschnitten stehen, Nachträge
   * (`children`) danach. Sonst rutscht der Vergleich wieder ans Seitenende.
   */
  it('rendert afterHeader vor den Abschnitten und children danach', () => {
    render(<SeoPage page={SEITE} afterHeader={<p>Vergleich zuerst</p>} children={<p>Ratgeber danach</p>} />);

    const text = document.body.textContent ?? '';
    const abschnitt = text.indexOf('Spannungsfall je Querschnitt');
    expect(text.indexOf('Vergleich zuerst')).toBeLessThan(abschnitt);
    expect(text.indexOf('Ratgeber danach')).toBeGreaterThan(abschnitt);
  });

  it('rendert geordnete Listen als <ol> mit list-decimal und ungeordnete Listen als <ul> mit list-disc', () => {
    const seiteMitListen: SeoPageContent = {
      ...SEITE,
      sections: [
        {
          id: 'geordnet',
          heading: 'Geordnete Schritte',
          list: { items: ['Schritt eins', 'Schritt zwei'], ordered: true },
        },
        {
          id: 'ungeordnet',
          heading: 'Ungeordnete Punkte',
          list: { items: ['Punkt A', 'Punkt B'], ordered: false },
        },
      ],
    };

    const { container } = render(<SeoPage page={seiteMitListen} />);

    const orderedSection = container.querySelector('#geordnet');
    expect(orderedSection?.querySelector('ol')).not.toBeNull();
    expect(orderedSection?.querySelector('ol')?.className).toContain('list-decimal');
    expect(orderedSection?.querySelector('ul')).toBeNull();

    const unorderedSection = container.querySelector('#ungeordnet');
    expect(unorderedSection?.querySelector('ul')).not.toBeNull();
    expect(unorderedSection?.querySelector('ul')?.className).toContain('list-disc');
    expect(unorderedSection?.querySelector('ol')).toBeNull();
  });

  it('rendert contentRevision als semantisches <time dateTime>-Element auch ohne Quellen, Annahmen und Grenzen', () => {
    const { container } = render(<SeoPage page={SEITE} />);

    const time = container.querySelector('time');
    expect(time).not.toBeNull();
    expect(time).toHaveAttribute('datetime', '2026-10');
    expect(time).toHaveTextContent('2026-10');
    expect(screen.queryByRole('heading', { name: 'Grundlage, Annahmen und Grenzen' })).toBeNull();
  });

  it('rendert contentRevision im TrustBlock mit Quellen, Annahmen und Grenzen innerhalb von <time>', () => {
    const mitQuellen: SeoPageContent = {
      ...SEITE,
      sources: [{ label: 'DIN VDE 0298-4', detail: 'Strombelastbarkeit' }],
      assumptions: ['Verlegeart B2 bei 30 °C.'],
      limits: ['Keine Fachplanung.'],
    };
    const { container } = render(<SeoPage page={mitQuellen} />);

    expect(screen.getByRole('heading', { name: 'Grundlage, Annahmen und Grenzen' })).toBeInTheDocument();
    const time = container.querySelector('time');
    expect(time).not.toBeNull();
    expect(time).toHaveAttribute('datetime', '2026-10');
    expect(time).toHaveTextContent('2026-10');
  });

  it('passt die Desktop-Spaltenzahl im TrustBlock an 1, 2 oder 3 befüllte Blöcke an', () => {
    const einBlock: SeoPageContent = {
      ...SEITE,
      limits: ['Keine Fachplanung.'],
    };
    const { rerender } = render(<SeoPage page={einBlock} />);
    const gridOne = screen.getByRole('heading', {
      name: 'Grundlage, Annahmen und Grenzen',
    }).nextElementSibling;
    expect(gridOne).not.toBeNull();
    expect(gridOne).toHaveClass('mt-4', 'grid', 'gap-8');
    expect(gridOne).not.toHaveClass('md:grid-cols-2');
    expect(gridOne).not.toHaveClass('md:grid-cols-3');

    const zweiBloecke: SeoPageContent = {
      ...SEITE,
      assumptions: ['Verlegeart B2 bei 30 °C.'],
      limits: ['Keine Fachplanung.'],
    };
    rerender(<SeoPage page={zweiBloecke} />);
    const gridTwo = screen.getByRole('heading', {
      name: 'Grundlage, Annahmen und Grenzen',
    }).nextElementSibling;
    expect(gridTwo).not.toBeNull();
    expect(gridTwo).toHaveClass('mt-4', 'grid', 'gap-8', 'md:grid-cols-2');
    expect(gridTwo).not.toHaveClass('md:grid-cols-3');

    const dreiBloecke: SeoPageContent = {
      ...SEITE,
      sources: [{ label: 'DIN VDE 0298-4', detail: 'Strombelastbarkeit' }],
      assumptions: ['Verlegeart B2 bei 30 °C.'],
      limits: ['Keine Fachplanung.'],
    };
    rerender(<SeoPage page={dreiBloecke} />);
    const gridThree = screen.getByRole('heading', {
      name: 'Grundlage, Annahmen und Grenzen',
    }).nextElementSibling;
    expect(gridThree).not.toBeNull();
    expect(gridThree).toHaveClass('mt-4', 'grid', 'gap-8', 'md:grid-cols-3');
    expect(gridThree).not.toHaveClass('md:grid-cols-2');
  });

  it('gibt datePublished, dateModified, image, WebPage.image, WebPage.hasPart und author im JSON-LD normiert aus', () => {
    const graph = jsonLdFor(SEITE);
    const webPage = graph['@graph'].find((node) => node['@type'] === 'WebPage');
    const article = graph['@graph'].find((node) => node['@type'] === 'TechArticle');
    expect(webPage?.['dateModified']).toBe('2026-10-01');
    expect(webPage?.['image']).toEqual([
      {
        '@type': 'ImageObject',
        contentUrl: siteUrl(DEFAULT_PREVIEW_IMAGE.path),
        url: siteUrl(DEFAULT_PREVIEW_IMAGE.path),
        description: DEFAULT_PREVIEW_IMAGE.alt,
        width: DEFAULT_PREVIEW_IMAGE.width,
        height: DEFAULT_PREVIEW_IMAGE.height,
      },
    ]);
    expect(article?.['datePublished']).toBe('2026-10-01');
    expect(article?.['dateModified']).toBe('2026-10-01');
    expect(article?.['image']).toBe(siteUrl(DEFAULT_PREVIEW_IMAGE.path));
    expect(article?.['author']).toEqual({ '@id': siteNodeId('author') });
    expect(article?.['publisher']).toEqual({ '@id': siteNodeId('organization') });

    const pinBackedPage: SeoPageContent = {
      ...SEITE,
      path: '/camper-elektrik/kabelquerschnitt/',
      slug: 'kabelquerschnitt',
    };
    const pinGraph = jsonLdFor(pinBackedPage);
    const pinWebPage = pinGraph['@graph'].find((node) => node['@type'] === 'WebPage');
    const pinArticle = pinGraph['@graph'].find((node) => node['@type'] === 'TechArticle');
    expect(pinArticle?.['image']).toBe(siteUrl('/pins/kabelquerschnitt-12v.png'));
    expect(pinWebPage?.['image']).toEqual([
      expect.objectContaining({
        '@type': 'ImageObject',
        url: siteUrl('/pins/kabelquerschnitt-12v.png'),
        contentUrl: siteUrl('/pins/kabelquerschnitt-12v.png'),
      }),
    ]);

    const mitEigenemOgBild: SeoPageContent = {
      ...SEITE,
      ogImage: {
        path: '/og/elektrik-planung.png',
        width: 1200,
        height: 630,
        alt: 'Vorschaubild Elektrik-Planung',
      },
    };
    const customGraph = jsonLdFor(mitEigenemOgBild);
    const customWebPage = customGraph['@graph'].find((node) => node['@type'] === 'WebPage');
    const customArticle = customGraph['@graph'].find((node) => node['@type'] === 'TechArticle');
    expect(customArticle?.['image']).toBe(siteUrl('/og/elektrik-planung.png'));
    expect(customWebPage?.['image']).toEqual([
      expect.objectContaining({
        '@type': 'ImageObject',
        url: siteUrl('/og/elektrik-planung.png'),
      }),
    ]);

    const mitRechner: SeoPageContent = {
      ...mitEigenemOgBild,
      sections: [{ id: 'rechner', heading: 'Rechner', calculator: 'spannungsabfall' }],
    };
    const appGraph = jsonLdFor(mitRechner);
    const appWebPage = appGraph['@graph'].find((node) => node['@type'] === 'WebPage');
    const webApp = appGraph['@graph'].find((node) => node['@type'] === 'WebApplication');
    expect(webApp?.['publisher']).toEqual({ '@id': siteNodeId('organization') });
    expect(webApp?.['author']).toEqual({ '@id': siteNodeId('author') });
    expect(webApp?.['isPartOf']).toEqual({ '@id': siteNodeId('website') });
    expect(webApp?.['mainEntityOfPage']).toEqual({ '@id': `${siteUrl(mitRechner.path)}#webpage` });
    expect(webApp?.['dateModified']).toBe('2026-10-01');
    expect(webApp?.['screenshot']).toBe(siteUrl('/og/elektrik-planung.png'));
    expect(appWebPage?.['hasPart']).toEqual(
      expect.arrayContaining([{ '@id': `${siteUrl(mitRechner.path)}#webapplication` }])
    );

    const extraAppGraph = jsonLdFor(pinBackedPage, [
      {
        '@type': 'WebApplication',
        '@id': `${siteUrl(pinBackedPage.path)}#webapplication`,
      },
    ]);
    const extraAppWebPage = extraAppGraph['@graph'].find((node) => node['@type'] === 'WebPage');
    expect(extraAppWebPage?.['hasPart']).toEqual(
      expect.arrayContaining([{ '@id': `${siteUrl(pinBackedPage.path)}#webapplication` }])
    );
  });

  it('nimmt BreadcrumbList und ItemList nicht in hasPart auf, verknüpft sie aber über breadcrumb bzw. mainEntity', () => {
    const standardGraph = jsonLdFor(SEITE, [
      {
        '@type': 'ItemList',
        '@id': `${siteUrl(SEITE.path)}#itemlist`,
        name: 'Vergleichsliste',
        itemListElement: [],
      },
    ]);
    const standardWebPage = standardGraph['@graph'].find((node) => node['@type'] === 'WebPage');
    expect(standardWebPage?.['breadcrumb']).toEqual({ '@id': `${siteUrl(SEITE.path)}#breadcrumb` });
    expect(standardWebPage?.['mainEntity']).toEqual({ '@id': `${siteUrl(SEITE.path)}#article` });
    expect(standardWebPage?.['hasPart']).toEqual([{ '@id': `${siteUrl(SEITE.path)}#article` }]);

    const collectionPage: SeoPageContent = {
      ...SEITE,
      path: '/beispiele-test/',
      slug: 'beispiele-test',
      collection: [{ name: 'Beispiel 1', path: '/camper-elektrik/' }],
    };
    const collectionGraph = jsonLdFor(collectionPage);
    const collectionNode = collectionGraph['@graph'].find((node) => node['@type'] === 'CollectionPage');
    expect(collectionNode?.['breadcrumb']).toEqual({
      '@id': `${siteUrl(collectionPage.path)}#breadcrumb`,
    });
    expect(collectionNode?.['mainEntity']).toEqual({
      '@id': `${siteUrl(collectionPage.path)}#itemlist`,
    });
    expect(collectionNode?.['hasPart']).toBeUndefined();
  });

  it('rendert auf zugeordneten Seiten eine 1000×1500-Merkkarte mit lazy-loading und data-pin-description', () => {
    const mappedPage: SeoPageContent = {
      ...SEITE,
      path: '/camper-elektrik/kabelquerschnitt/',
      slug: 'kabelquerschnitt',
    };
    const { container } = render(<SeoPage page={mappedPage} />);

    const img = container.querySelector('img[src$="/pins/kabelquerschnitt-12v.png"]');
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute('width', '1000');
    expect(img).toHaveAttribute('height', '1500');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img?.getAttribute('alt')?.length).toBeGreaterThan(20);
    expect(img?.getAttribute('data-pin-description')?.length).toBeGreaterThan(20);
  });

  it('rendert auf nicht zugeordneten Seiten keine Pin-Vorschau', () => {
    const { container } = render(<SeoPage page={SEITE} />);
    expect(container.querySelector('img[src*="/pins/"]')).toBeNull();
  });

  it('rendert experience-Callouts mit semantischem Praxiserfahrung-Label', () => {
    const mitErfahrung: SeoPageContent = {
      ...SEITE,
      sections: [
        {
          id: 'praxis',
          heading: 'Praxisabschnitt',
          callout: {
            tone: 'experience',
            text: 'Ein Foto je Kabelkanal vor dem Verkleiden spart spätere Suche.',
          },
        },
      ],
    };
    render(<SeoPage page={mitErfahrung} />);

    const aside = screen.getByRole('complementary', { name: 'Praxiserfahrung: Praxisabschnitt' });
    expect(aside).toHaveTextContent('Praxiserfahrung');
    expect(aside).toHaveTextContent('Ein Foto je Kabelkanal vor dem Verkleiden spart spätere Suche.');
  });

  it('vergibt auf Seiten mit mehreren experience-Callouts eindeutige Landmark-Namen je Abschnitt', () => {
    render(<SeoPage page={AUSAUS_DOKUMENTATION_CONTENT} />);

    const asides = screen.getAllByRole('complementary');
    expect(asides).toHaveLength(2);
    const labels = asides.map((aside) => aside.getAttribute('aria-label'));
    expect(labels).toEqual([
      'Praxiserfahrung: Warum den Ausbau dokumentieren?',
      'Praxiserfahrung: Typische Fehler bei der Dokumentation',
    ]);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('fällt bei leerer Überschrift auf Praxiserfahrung zurück und unterscheidet doppelte Überschriften', () => {
    const mitSonderfaellen: SeoPageContent = {
      ...SEITE,
      sections: [
        {
          id: 'leer',
          heading: '   ',
          callout: { tone: 'experience', text: 'Hinweis ohne Überschrift.' },
        },
        {
          id: 'doppelt-1',
          heading: 'Kabelverlegung',
          callout: { tone: 'experience', text: 'Erste Erfahrung zur Verlegung.' },
        },
        {
          id: 'doppelt-2',
          heading: 'Kabelverlegung',
          callout: { tone: 'experience', text: 'Zweite Erfahrung zur Verlegung.' },
        },
      ],
    };
    render(<SeoPage page={mitSonderfaellen} />);

    const asides = screen.getAllByRole('complementary');
    const labels = asides.map((aside) => aside.getAttribute('aria-label'));
    expect(labels).toEqual([
      'Praxiserfahrung',
      'Praxiserfahrung: Kabelverlegung (1)',
      'Praxiserfahrung: Kabelverlegung (2)',
    ]);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('rendert primäre Norm-Links im TrustBlock mit nofollow und gibt citation im TechArticle-JSON-LD aus', () => {
    const mitNormen: SeoPageContent = {
      ...SEITE,
      sources: [
        {
          label: 'DIN VDE 0298-4',
          detail: 'Strombelastbarkeit von Leitungen.',
          normId: 'din-vde-0298-4',
        },
        {
          label: 'DIN VDE 0100-721 und ISO 13297:2020',
          detail: 'Caravan- und Gleichstromschutz.',
          normId: ['din-vde-0100-721', 'iso-13297-2020'],
        },
      ],
    };
    render(<SeoPage page={mitNormen} />);

    const vdeNorm = NORM_CATALOG['din-vde-0298-4'];
    const vdeLink = screen.getByRole('link', { name: `${vdeNorm.code} (${vdeNorm.publisher})` });
    expect(vdeLink).toHaveAttribute('href', vdeNorm.url);
    expect(vdeLink).toHaveAttribute('rel', 'nofollow noopener noreferrer');
    expect(vdeLink).toHaveAttribute('target', '_blank');

    const isoNorm = NORM_CATALOG['iso-13297-2020'];
    const isoLink = screen.getByRole('link', { name: `${isoNorm.code} (${isoNorm.publisher})` });
    expect(isoLink).toHaveAttribute('href', isoNorm.url);
    expect(isoLink).toHaveAttribute('rel', 'nofollow noopener noreferrer');

    const graph = jsonLdFor(mitNormen);
    const article = graph['@graph'].find((node) => node['@type'] === 'TechArticle');
    expect(article?.['citation']).toEqual([
      {
        '@type': 'CreativeWork',
        name: vdeNorm.code,
        url: vdeNorm.url,
        publisher: { '@type': 'Organization', name: vdeNorm.publisher },
      },
      {
        '@type': 'CreativeWork',
        name: NORM_CATALOG['din-vde-0100-721'].code,
        url: NORM_CATALOG['din-vde-0100-721'].url,
        publisher: { '@type': 'Organization', name: NORM_CATALOG['din-vde-0100-721'].publisher },
      },
      {
        '@type': 'CreativeWork',
        name: isoNorm.code,
        url: isoNorm.url,
        publisher: { '@type': 'Organization', name: isoNorm.publisher },
      },
    ]);
  });

  it('gibt WebApplication.potentialAction auf allen 6 SeoPage-Rechnerseiten aus und lässt es auf /camper-elektrik/batterie/ weg', () => {
    expect(ELECTRICAL_CALCULATOR_DEEP_LINKS).toHaveLength(6);
    for (const spec of ELECTRICAL_CALCULATOR_DEEP_LINKS) {
      const contentPage = CONTENT_PAGES.find((entry) => entry.path === spec.pagePath);
      expect(contentPage, `Content-Seite fehlt für ${spec.pagePath}`).toBeDefined();
      const graph = jsonLdFor(contentPage!);
      const app = graph['@graph'].find((node) => node['@type'] === 'WebApplication');
      expect(app, `WebApplication fehlt auf ${spec.pagePath}`).toBeDefined();
      const action = app?.['potentialAction'] as {
        '@type': string;
        target: { '@type': string; urlTemplate: string; httpMethod: string; actionPlatform: string[] };
      };
      expect(action?.['@type']).toBe('UseAction');
      expect(action?.target['@type']).toBe('EntryPoint');
      expect(action?.target.urlTemplate).toBe(toolDeepLinkTemplateUrl(spec));
      expect(action?.target.httpMethod).toBe('GET');
      expect(action?.target.actionPlatform.length).toBeGreaterThan(0);
    }

    const secondaryBatteryPage = CONTENT_PAGES.find((entry) => entry.path === '/camper-elektrik/batterie/');
    expect(secondaryBatteryPage).toBeDefined();
    const secondaryGraph = jsonLdFor(secondaryBatteryPage!);
    const secondaryApp = secondaryGraph['@graph'].find((node) => node['@type'] === 'WebApplication');
    expect(secondaryApp).toBeDefined();
    expect('potentialAction' in (secondaryApp ?? {})).toBe(false);
    expect(secondaryApp?.['softwareVersion']).toBeTruthy();
    expect(secondaryApp?.['softwareHelp']).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          '@type': 'CreativeWork',
          url: siteUrl('/ueber-12v-planer/#methodik'),
        }),
        expect.objectContaining({
          '@type': 'CreativeWork',
          url: siteUrl('/data/capabilities.json'),
        }),
      ])
    );
  });

  it('gibt strukturiertes TechArticle.about und nicht-exklusives ItemList auf /rechner/ und den 4 Pillar-Hubs aus', () => {
    const hubPaths = [
      '/rechner/',
      '/camper-elektrik/',
      '/heizung-daemmung/',
      '/camper-elektrik/laden/',
      '/wohnmobilzulassung/',
    ] as const;

    for (const hubPath of hubPaths) {
      const contentPage = CONTENT_PAGES.find((entry) => entry.path === hubPath);
      expect(contentPage, `Content-Seite fehlt für ${hubPath}`).toBeDefined();
      const graph = jsonLdFor(contentPage!);
      const webPage = graph['@graph'].find((node) => node['@type'] === 'WebPage');
      const article = graph['@graph'].find((node) => node['@type'] === 'TechArticle');
      const itemList = graph['@graph'].find((node) => node['@type'] === 'ItemList');
      expect(webPage, `WebPage fehlt auf ${hubPath}`).toBeDefined();
      expect(article, `TechArticle fehlt auf ${hubPath}`).toBeDefined();
      expect(itemList, `ItemList fehlt auf ${hubPath}`).toBeDefined();
      expect(itemList?.['numberOfItems']).toBe(contentPage!.itemList?.length);
      expect((itemList?.['numberOfItems'] as number) > 0).toBe(true);
      const about = article?.['about'] as Record<string, unknown>;
      expect(about?.['@type']).toBe('DefinedTerm');
      expect(about?.['@id']).toBe(siteNodeId(`topic-${contentPage!.topicId}`));
      expect(typeof about?.['name']).toBe('string');
      expect(typeof about?.['description']).toBe('string');
    }

    const rechnerHub = CONTENT_PAGES.find((entry) => entry.path === '/rechner/')!;
    expect(rechnerHub.itemList).toHaveLength(8);
  });

  it('rendert den Über-12V-Planer-Link im TrustBlock mit dauerhafter Unterstreichung und Fokusring', () => {
    render(<SeoPage page={SEITE} />);

    const main = screen.getByRole('main');
    const aboutLink = within(main).getByRole('link', { name: 'Über 12V-Planer' });
    expect(aboutLink).toHaveAttribute('href', '/ueber-12v-planer');
    expect(aboutLink).toHaveClass(
      'underline',
      'underline-offset-2',
      'hover:text-ink',
      'focus-visible:outline-2',
      'focus-visible:outline-offset-2',
      'focus-visible:outline-oxide'
    );
  });

  it('rendert übergebene calculatorSlots im zugehörigen Abschnitt und wirft bei fehlendem Slot', () => {
    const mitRechner: SeoPageContent = {
      ...SEITE,
      sections: [{ id: 'rechner', heading: 'Spannungsfall berechnen', calculator: 'spannungsabfall' }],
    };

    render(
      <SeoPage
        page={mitRechner}
        calculatorSlots={{
          spannungsabfall: <div data-testid="slot-spannungsabfall">Eingebetteter Rechner</div>,
        }}
      />
    );
    expect(screen.getByTestId('slot-spannungsabfall')).toHaveTextContent('Eingebetteter Rechner');

    expect(() => render(<SeoPage page={mitRechner} />)).toThrow(
      /verlangt Rechner „spannungsabfall“.*calculatorSlots/
    );
  });

  it('zeigt Autor und Stand (Aktualisierungsdatum) im Seitenkopf auf allen /rechner/-Seiten', () => {
    const rechnerSeite: SeoPageContent = {
      ...SEITE,
      path: '/rechner/batteriekapazitaet/',
      kind: 'rechner',
      contentRevision: '2026-12',
    };

    render(<SeoPage page={rechnerSeite} />);

    const main = screen.getByRole('main');
    const header = main.querySelector('header');
    expect(header).not.toBeNull();
    const authorLink = within(header!).getByRole('link', { name: 'Jonas Rieckhoff' });
    expect(authorLink).toHaveAttribute('href', '/ueber-12v-planer#autor');
    expect(authorLink).toHaveAttribute('rel', 'author');
    const time = header!.querySelector('time');
    expect(time).not.toBeNull();
    expect(time).toHaveAttribute('datetime', '2026-12');
    expect(time).toHaveTextContent('2026-12');
  });

  it('zeigt Autor/Stand-Leiste im Seitenkopf nur auf /rechner/-Seiten, nicht auf regulären Artikeln', () => {
    render(<SeoPage page={SEITE} />);

    const main = screen.getByRole('main');
    const header = main.querySelector('header');
    expect(header).not.toBeNull();
    expect(header!.querySelector('a[rel="author"]')).toBeNull();
    expect(header!.querySelector('time')).toBeNull();
  });

  it('zeigt mobilen Wisch-Hinweis und fixierte erste Tabellenspalte bei SeoPage-Tabellen', () => {
    const { container } = render(<SeoPage page={SEITE} />);

    expect(screen.getByText('Wischen für alle Spalten')).toBeInTheDocument();
    const firstHeader = container.querySelector('thead th');
    const firstCell = container.querySelector('tbody td');
    expect(firstHeader).toHaveClass('sticky', 'left-0', 'bg-bone');
    expect(firstCell).toHaveClass('sticky', 'left-0', 'bg-bone');
  });

  it('passt das Weiter-im-Thema-Raster an gerade, durch 3 teilbare und ungerade Link-Zahlen an', () => {
    const mkRelated = (count: number) =>
      Array.from({ length: count }, (_, idx) => ({
        href: `/thema-${idx + 1}/`,
        label: `Thema ${idx + 1}`,
      }));

    const { rerender } = render(<SeoPage page={{ ...SEITE, related: mkRelated(3) }} />);
    const listThree = screen.getByRole('heading', { name: 'Weiter im Thema' }).nextElementSibling;
    expect(listThree).toHaveClass('md:grid-cols-3');
    expect(listThree).not.toHaveClass('md:grid-cols-2');

    rerender(<SeoPage page={{ ...SEITE, related: mkRelated(5) }} />);
    const listFive = screen.getByRole('heading', { name: 'Weiter im Thema' }).nextElementSibling;
    expect(listFive).toHaveClass('md:grid-cols-2');
    expect(listFive?.querySelectorAll('li')[4]).toHaveClass('last:odd:md:col-span-2');

    rerender(<SeoPage page={{ ...SEITE, related: mkRelated(4) }} />);
    const listFour = screen.getByRole('heading', { name: 'Weiter im Thema' }).nextElementSibling;
    expect(listFour).toHaveClass('md:grid-cols-2');

    rerender(<SeoPage page={{ ...SEITE, related: mkRelated(1) }} />);
    const listOne = screen.getByRole('heading', { name: 'Weiter im Thema' }).nextElementSibling;
    expect(listOne).not.toHaveClass('md:grid-cols-2');
    expect(listOne).not.toHaveClass('md:grid-cols-3');
  });
});
