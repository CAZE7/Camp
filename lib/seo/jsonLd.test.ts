import { describe, expect, it } from 'vitest';

import { ORGANIZATION_SAME_AS, SITE_NAME, siteNodeId, siteUrl } from '@/lib/site';
import { LEGAL_PLACEHOLDER, SITE_LEGAL } from '@/lib/siteLegal';

import {
  authorRef,
  breadcrumbNode,
  collectionItemListNode,
  dataCatalogNode,
  DEFAULT_SOFTWARE_HELP,
  howToNode,
  itemListNode,
  organizationNode,
  pageNodeId,
  personNode,
  techArticleNode,
  topicAboutNode,
  webApplicationNode,
  webPageNode,
} from './jsonLd';
import { normalizeContentRevision } from './contentRevision';
import { DATA_CATALOG_LICENSE_URL, DATA_CATALOG_REVISION, DATA_SCHEMA_VERSION } from './datasetMeta';
import { LLMS_DATA_DATASETS } from './llms';
import { NORM_CATALOG } from './normCatalog';
import { RECHNER_LEISTE } from './rechnerLeiste';
import { HOME_GUIDES, HOME_TOOLS, homeCollectionItems } from './staticContent/home';
import { DEFAULT_ACTION_PLATFORMS } from './toolDeepLinks';
import { TOPICS, topicOf } from './topics';

describe('breadcrumbNode', () => {
  it('names the BreadcrumbList from the same visible trail without invalid inLanguage', () => {
    const items = [
      { name: 'Startseite', path: '/' },
      { name: 'Camper-Elektrik', path: '/camper-elektrik/' },
      { name: 'Sicherung berechnen', path: '/camper-elektrik/sicherungen/' },
    ] as const;

    const node = breadcrumbNode({ path: '/camper-elektrik/sicherungen/', items });
    expect(node).toEqual({
      '@type': 'BreadcrumbList',
      '@id': pageNodeId('/camper-elektrik/sicherungen/', 'breadcrumb'),
      name: 'Navigationspfad: Startseite › Camper-Elektrik › Sicherung berechnen',
      itemListElement: items.map((item, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: item.name,
        item: siteUrl(item.path),
      })),
    });
    expect('inLanguage' in node).toBe(false);
  });
});

describe('authorRef', () => {
  it('references the site-wide Person node', () => {
    expect(authorRef()).toEqual({ '@id': siteNodeId('author') });
  });
});

describe('personNode', () => {
  it('emits verified author credentials with knowsLanguage and knowsAbout without inLanguage', () => {
    const node = personNode({ basePath: '' });

    expect(node).toEqual({
      '@type': 'Person',
      '@id': siteNodeId('author', ''),
      name: SITE_LEGAL.providerName,
      url: siteUrl('/ueber-12v-planer/#autor', ''),
      jobTitle: 'Selbstausbauer und Betreiber von 12v-planer.de',
      description:
        'Selbstausbauer und Betreiber von 12v-planer.de; nach dem gemeinsamen Ausbau eines VW T6 mit seinem Vater baut er aktuell einen Mercedes Sprinter aus – mit 12-V-System, LiFePO4, Ladebooster und Solaranlage.',
      knowsLanguage: 'de',
      knowsAbout: [
        'Camper-Selbstausbau',
        '12-V-Camper-Elektrik',
        'Kabelquerschnitt',
        'LiFePO4-Batterien',
        'Ladebooster',
        'Camper-Solaranlagen',
      ],
      worksFor: { '@id': siteNodeId('organization', '') },
    });
    expect('inLanguage' in node).toBe(false);
  });

  it('respects a custom basePath for @id, url, and worksFor', () => {
    const node = personNode({ basePath: '/Camp' });
    expect(node['@id']).toBe('https://12v-planer.de/Camp/#author');
    expect(node['url']).toBe('https://12v-planer.de/Camp/ueber-12v-planer/#autor');
    expect(node['worksFor']).toEqual({ '@id': 'https://12v-planer.de/Camp/#organization' });
  });
});

describe('organizationNode', () => {
  it('emits verified trust fields and city-level PostalAddress without streetAddress or inLanguage', () => {
    const node = organizationNode({ basePath: '' });

    expect(node['@type']).toBe('Organization');
    expect(node['@id']).toBe(siteNodeId('organization', ''));
    expect(node['name']).toBe(SITE_NAME);
    expect(node['alternateName']).toEqual([
      '12v-planer.de',
      '12V Planer',
      'Elektroplaner Camper',
      'elektroplaner-camper.de',
    ]);
    expect(node['url']).toBe(siteUrl('/', ''));
    expect(node['founder']).toEqual({ '@id': siteNodeId('author', '') });
    expect(node['knowsLanguage']).toBe('de');
    expect('inLanguage' in node).toBe(false);
    expect(node['sameAs']).toEqual([...ORGANIZATION_SAME_AS]);
    expect(node['email']).toBe(SITE_LEGAL.email);
    expect(node['publishingPrinciples']).toBe(siteUrl('/ueber-12v-planer/#methodik', ''));
    expect(node['correctionsPolicy']).toBe(siteUrl('/ueber-12v-planer/#kontakt', ''));
    expect(node['contactPoint']).toEqual({
      '@type': 'ContactPoint',
      contactType: 'editorial',
      email: SITE_LEGAL.email,
      url: siteUrl('/impressum/', ''),
      availableLanguage: 'de',
    });
    expect(node['address']).toEqual({
      '@type': 'PostalAddress',
      postalCode: '22547',
      addressLocality: 'Hamburg',
      addressCountry: 'DE',
    });
    expect('streetAddress' in (node['address'] as Record<string, unknown>)).toBe(false);
  });

  it('omits email, contactPoint, and address when SITE_LEGAL contains placeholder markers or unparseable city', () => {
    const placeholderNode = organizationNode({
      basePath: '',
      legal: {
        ...SITE_LEGAL,
        email: `${LEGAL_PLACEHOLDER}@example.com`,
        postalCodeAndCity: `${LEGAL_PLACEHOLDER} Musterstadt`,
      },
    });
    expect('email' in placeholderNode).toBe(false);
    expect('contactPoint' in placeholderNode).toBe(false);
    expect('address' in placeholderNode).toBe(false);
    expect(placeholderNode['publishingPrinciples']).toBe(siteUrl('/ueber-12v-planer/#methodik', ''));
    expect(placeholderNode['correctionsPolicy']).toBe(siteUrl('/ueber-12v-planer/#kontakt', ''));

    const unparseableCityNode = organizationNode({
      basePath: '',
      legal: {
        ...SITE_LEGAL,
        postalCodeAndCity: 'Hamburg',
      },
    });
    expect('address' in unparseableCityNode).toBe(false);
    expect(unparseableCityNode['email']).toBe(SITE_LEGAL.email);
  });

  it('keeps combined root JSON-LD growth under 1 KiB compared to legacy Organization and Person nodes', () => {
    const org = organizationNode({ basePath: '' });
    const person = personNode({ basePath: '' });
    const legacyOrg = { ...org };
    delete legacyOrg['email'];
    delete legacyOrg['contactPoint'];
    delete legacyOrg['publishingPrinciples'];
    delete legacyOrg['correctionsPolicy'];
    delete legacyOrg['address'];
    const legacyPerson = {
      '@type': 'Person',
      '@id': person['@id'],
      name: person['name'],
      url: person['url'],
      worksFor: person['worksFor'],
    };

    const currentBytes = Buffer.byteLength(JSON.stringify([org, person]), 'utf8');
    const legacyBytes = Buffer.byteLength(JSON.stringify([legacyOrg, legacyPerson]), 'utf8');
    expect(currentBytes - legacyBytes).toBeLessThan(1024);
  });
});

describe('homeCollectionItems', () => {
  it('deduplicates HOME_TOOLS, RECHNER_LEISTE, and HOME_GUIDES into 13 unique visible internal paths', () => {
    const items = homeCollectionItems();
    const paths = items.map((item) => item.path);

    expect(HOME_TOOLS).toHaveLength(4);
    expect(RECHNER_LEISTE).toHaveLength(8);
    expect(HOME_GUIDES).toHaveLength(4);
    expect(items).toHaveLength(13);
    expect(new Set(paths).size).toBe(13);
    expect(paths).toEqual([
      '/planer/',
      '/tools/dach/',
      '/tools/heizung/',
      '/guides/ausbau-fahrplan/',
      '/camper-elektrik/kabelquerschnitt/',
      '/rechner/batteriekapazitaet/',
      '/rechner/solaranlage/',
      '/rechner/spannungsabfall-12v/',
      '/rechner/wechselrichter/',
      '/rechner/ladebooster/',
      '/guides/camper-ausbauguide/',
      '/guides/holzausbau/',
      '/camper-ausbau/',
    ]);

    const listNode = collectionItemListNode({
      path: '/',
      name: 'Camper planen — erst der Plan, dann das Blech.',
      items,
    });
    expect(listNode['numberOfItems']).toBe(13);
    expect(listNode['itemListElement']).toHaveLength(13);
  });
});

describe('techArticleNode', () => {
  it('builds a TechArticle referencing WebPage, WebSite, Person author, and Organization publisher without datePublished', () => {
    const node = techArticleNode({
      path: '/camper-elektrik/sicherungen/',
      headline: 'Sicherungen im Camper berechnen',
      description: 'Anleitung zur Leitungsabsicherung nach DIN VDE 0298-4.',
      about: 'Camper-Elektrik',
    });

    expect(node).toEqual({
      '@type': 'TechArticle',
      '@id': pageNodeId('/camper-elektrik/sicherungen/', 'article'),
      url: siteUrl('/camper-elektrik/sicherungen/'),
      headline: 'Sicherungen im Camper berechnen',
      name: 'Sicherungen im Camper berechnen',
      description: 'Anleitung zur Leitungsabsicherung nach DIN VDE 0298-4.',
      inLanguage: 'de-DE',
      mainEntityOfPage: { '@id': pageNodeId('/camper-elektrik/sicherungen/', 'webpage') },
      isPartOf: { '@id': siteNodeId('website') },
      author: { '@id': siteNodeId('author') },
      publisher: { '@id': siteNodeId('organization') },
      about: 'Camper-Elektrik',
    });
    expect('datePublished' in node).toBe(false);
    expect('dateModified' in node).toBe(false);
    expect('citation' in node).toBe(false);
  });

  it('emits schema.org CreativeWork citation entries when norm citations are provided', () => {
    const node = techArticleNode({
      path: '/camper-elektrik/sicherungen/',
      headline: 'Sicherungen im Camper berechnen',
      description: 'Anleitung zur Leitungsabsicherung nach DIN VDE 0298-4.',
      citations: [NORM_CATALOG['din-vde-0298-4'], NORM_CATALOG['iso-13297-2020']],
    });

    expect(node['citation']).toEqual([
      {
        '@type': 'CreativeWork',
        name: NORM_CATALOG['din-vde-0298-4'].code,
        url: NORM_CATALOG['din-vde-0298-4'].url,
        publisher: { '@type': 'Organization', name: NORM_CATALOG['din-vde-0298-4'].publisher },
      },
      {
        '@type': 'CreativeWork',
        name: NORM_CATALOG['iso-13297-2020'].code,
        url: NORM_CATALOG['iso-13297-2020'].url,
        publisher: { '@type': 'Organization', name: NORM_CATALOG['iso-13297-2020'].publisher },
      },
    ]);

    const emptyCitations = techArticleNode({
      path: '/camper-elektrik/sicherungen/',
      headline: 'Sicherungen im Camper berechnen',
      description: 'Anleitung zur Leitungsabsicherung nach DIN VDE 0298-4.',
      citations: [],
    });
    expect('citation' in emptyCitations).toBe(false);
  });

  it('normalizes dateModified from ISO month and ISO date and rejects invalid values', () => {
    const fromMonth = techArticleNode({
      path: '/camper-elektrik/sicherungen/',
      headline: 'Sicherungen im Camper berechnen',
      description: 'Anleitung zur Leitungsabsicherung nach DIN VDE 0298-4.',
      dateModified: '2026-10',
    });
    expect(fromMonth['dateModified']).toBe('2026-10-01');
    expect(fromMonth['author']).toEqual({ '@id': siteNodeId('author') });
    expect('datePublished' in fromMonth).toBe(false);

    const fromDate = techArticleNode({
      path: '/camper-elektrik/sicherungen/',
      headline: 'Sicherungen im Camper berechnen',
      description: 'Anleitung zur Leitungsabsicherung nach DIN VDE 0298-4.',
      dateModified: '2026-11-18',
    });
    expect(fromDate['dateModified']).toBe('2026-11-18');

    expect(() =>
      techArticleNode({
        path: '/camper-elektrik/sicherungen/',
        headline: 'Sicherungen im Camper berechnen',
        description: 'Anleitung zur Leitungsabsicherung nach DIN VDE 0298-4.',
        dateModified: '2026-13',
      })
    ).toThrow(RangeError);
  });

  it('normalizes datePublished, rejects invalid values, and emits image URL or ImageObject list', () => {
    const withUrlImage = techArticleNode({
      path: '/camper-elektrik/sicherungen/',
      headline: 'Sicherungen im Camper berechnen',
      description: 'Anleitung zur Leitungsabsicherung nach DIN VDE 0298-4.',
      datePublished: '2026-10',
      dateModified: '2026-11-18',
      image: siteUrl('/og/12v-planer.png'),
    });
    expect(withUrlImage['datePublished']).toBe('2026-10-01');
    expect(withUrlImage['dateModified']).toBe('2026-11-18');
    expect(withUrlImage['image']).toBe(siteUrl('/og/12v-planer.png'));

    const imageObject = {
      '@type': 'ImageObject',
      url: siteUrl('/bilder/sicherung-1200.avif'),
      contentUrl: siteUrl('/bilder/sicherung-1200.avif'),
    };
    const withImageNodes = techArticleNode({
      path: '/camper-elektrik/sicherungen/',
      headline: 'Sicherungen im Camper berechnen',
      description: 'Anleitung zur Leitungsabsicherung nach DIN VDE 0298-4.',
      datePublished: '2026-11-18',
      image: [imageObject],
    });
    expect(withImageNodes['datePublished']).toBe('2026-11-18');
    expect(withImageNodes['image']).toEqual([imageObject]);

    const withEmptyImage = techArticleNode({
      path: '/camper-elektrik/sicherungen/',
      headline: 'Sicherungen im Camper berechnen',
      description: 'Anleitung zur Leitungsabsicherung nach DIN VDE 0298-4.',
      image: [],
    });
    expect('image' in withEmptyImage).toBe(false);

    expect(() =>
      techArticleNode({
        path: '/camper-elektrik/sicherungen/',
        headline: 'Sicherungen im Camper berechnen',
        description: 'Anleitung zur Leitungsabsicherung nach DIN VDE 0298-4.',
        datePublished: '2026-02-30',
      })
    ).toThrow(RangeError);
  });

  it('emits structured DefinedTerm about entity with parent taxonomy chain when given a Topic', () => {
    const childTopic = topicOf('lifepo4-umruesten');
    const node = techArticleNode({
      path: '/camper-elektrik/lifepo4-umruesten/',
      headline: 'Von AGM auf LiFePO4 umrüsten',
      description: 'Umrüst-Checkliste.',
      about: childTopic,
    });

    expect(node['about']).toEqual({
      '@type': 'DefinedTerm',
      '@id': siteNodeId('topic-lifepo4-umruesten'),
      name: childTopic.label,
      description: childTopic.summary,
      url: siteUrl('/camper-elektrik/lifepo4-umruesten/'),
      inDefinedTermSet: {
        '@type': 'DefinedTermSet',
        '@id': siteNodeId('topic-set-lifepo4'),
        name: topicOf('lifepo4').label,
        description: topicOf('lifepo4').summary,
        url: siteUrl('/camper-elektrik/lifepo4/'),
        isPartOf: {
          '@type': 'DefinedTermSet',
          '@id': siteNodeId('topic-set-batterie'),
          name: topicOf('batterie').label,
          description: topicOf('batterie').summary,
          url: siteUrl('/camper-elektrik/batterie/'),
          isPartOf: {
            '@type': 'DefinedTermSet',
            '@id': siteNodeId('topic-set-camper-elektrik'),
            name: topicOf('camper-elektrik').label,
            description: topicOf('camper-elektrik').summary,
            url: siteUrl('/camper-elektrik/'),
          },
        },
      },
    });

    const topicWithoutPath = topicAboutNode(topicOf('rechtliches'));
    expect(topicWithoutPath).toEqual({
      '@type': 'DefinedTerm',
      '@id': siteNodeId('topic-rechtliches'),
      name: topicOf('rechtliches').label,
      description: topicOf('rechtliches').summary,
    });
    expect('url' in topicWithoutPath).toBe(false);
    expect('inDefinedTermSet' in topicWithoutPath).toBe(false);
  });

  it('emits disjoint DefinedTerm (#topic-<id>) and DefinedTermSet (#topic-set-<id>) @id sets across all TOPICS', () => {
    expect(TOPICS).toHaveLength(47);
    const termIds = new Set<string>();
    const termSetIds = new Set<string>();

    const collectTermSets = (raw: unknown): void => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      const record = raw as Record<string, unknown>;
      expect(record['@type']).toBe('DefinedTermSet');
      const id = record['@id'];
      expect(typeof id).toBe('string');
      expect(id).toContain('#topic-set-');
      termSetIds.add(id as string);
      if (record['isPartOf'] !== undefined) {
        collectTermSets(record['isPartOf']);
      }
    };

    for (const topic of TOPICS) {
      const node = topicAboutNode(topic);
      expect(node['@type']).toBe('DefinedTerm');
      expect(node['@id']).toBe(siteNodeId(`topic-${topic.id}`));
      termIds.add(node['@id'] as string);
      if (node['inDefinedTermSet'] !== undefined) {
        collectTermSets(node['inDefinedTermSet']);
      }
    }

    expect(termIds.size).toBe(TOPICS.length);
    expect(termSetIds.size).toBeGreaterThan(0);
    for (const id of termSetIds) {
      expect(termIds.has(id)).toBe(false);
    }
  });
});

describe('howToNode', () => {
  it('builds a HowTo with numbered HowToStep items, Person author, Organization publisher, and normalized dateModified', () => {
    const node = howToNode({
      path: '/guides/holzausbau/',
      name: 'Holzausbau im Camper: sechs Schritte',
      description: 'Möbelbau im Camper in sechs Schritten.',
      dateModified: '2026-10',
      steps: [
        { name: '01 Trennwand entfernen', text: 'Innenraum entkernen und Rost behandeln.' },
        {
          name: '02 Kabel verlegen',
          text: 'Leerrohre vor der Dämmung ziehen.',
          url: `${siteUrl('/guides/holzausbau/')}#kabel`,
        },
      ],
    });

    expect(node).toEqual({
      '@type': 'HowTo',
      '@id': pageNodeId('/guides/holzausbau/', 'howto'),
      url: siteUrl('/guides/holzausbau/'),
      name: 'Holzausbau im Camper: sechs Schritte',
      description: 'Möbelbau im Camper in sechs Schritten.',
      inLanguage: 'de-DE',
      mainEntityOfPage: { '@id': pageNodeId('/guides/holzausbau/', 'webpage') },
      author: { '@id': siteNodeId('author') },
      publisher: { '@id': siteNodeId('organization') },
      dateModified: '2026-10-01',
      step: [
        {
          '@type': 'HowToStep',
          position: 1,
          name: '01 Trennwand entfernen',
          text: 'Innenraum entkernen und Rost behandeln.',
        },
        {
          '@type': 'HowToStep',
          position: 2,
          name: '02 Kabel verlegen',
          text: 'Leerrohre vor der Dämmung ziehen.',
          url: `${siteUrl('/guides/holzausbau/')}#kabel`,
        },
      ],
    });
    expect('datePublished' in node).toBe(false);

    const withoutDate = howToNode({
      path: '/guides/holzausbau/',
      name: 'Holzausbau im Camper: sechs Schritte',
      description: 'Möbelbau im Camper in sechs Schritten.',
      steps: [{ name: '01 Schritt', text: 'Text.' }],
    });
    expect('dateModified' in withoutDate).toBe(false);
    expect(withoutDate['author']).toEqual({ '@id': siteNodeId('author') });
  });
});

describe('webPageNode', () => {
  it('normiert dateModified aus ISO-Monat und ISO-Datum deterministisch', () => {
    const fromMonth = webPageNode({
      path: '/camper-elektrik/',
      name: 'Camper-Elektrik',
      description: 'Beschreibung',
      dateModified: '2026-10',
    });
    expect(fromMonth['dateModified']).toBe('2026-10-01');

    const fromDate = webPageNode({
      path: '/camper-elektrik/',
      name: 'Camper-Elektrik',
      description: 'Beschreibung',
      dateModified: '2026-11-18',
    });
    expect(fromDate['dateModified']).toBe('2026-11-18');
  });

  it('lässt dateModified weg, wenn kein Stand übergeben wurde, und lehnt ungültige Werte ab', () => {
    const withoutDate = webPageNode({
      path: '/camper-elektrik/',
      name: 'Camper-Elektrik',
      description: 'Beschreibung',
    });
    expect(withoutDate).not.toHaveProperty('dateModified');

    expect(() =>
      webPageNode({
        path: '/camper-elektrik/',
        name: 'Camper-Elektrik',
        description: 'Beschreibung',
        dateModified: '2026-13',
      })
    ).toThrow(RangeError);
  });
});

describe('webApplicationNode', () => {
  it('emits attribution, site/page references, normalized dateModified, and screenshot URL or ImageObject list', () => {
    const withUrl = webApplicationNode({
      path: '/planer/',
      name: 'Camper-Schaltplan kostenlos erstellen',
      description: 'Interaktiver Schaltplan-Editor.',
      subCategory: 'Elektroplanung',
      browserRequirements: 'HTML5, JavaScript',
      features: ['Schaltplan zeichnen'],
      dateModified: '2026-12',
      screenshot: siteUrl('/og/elektrik-planung.png'),
    });

    expect(withUrl).toEqual({
      '@type': 'WebApplication',
      '@id': pageNodeId('/planer/', 'webapplication'),
      url: siteUrl('/planer/'),
      name: 'Camper-Schaltplan kostenlos erstellen',
      description: 'Interaktiver Schaltplan-Editor.',
      applicationCategory: 'UtilityApplication',
      applicationSubCategory: 'Elektroplanung',
      operatingSystem: 'All',
      browserRequirements: 'HTML5, JavaScript',
      softwareVersion: DATA_SCHEMA_VERSION,
      softwareHelp: DEFAULT_SOFTWARE_HELP.map((ref) => ({
        '@type': 'CreativeWork',
        name: ref.name,
        url: siteUrl(ref.path),
      })),
      inLanguage: 'de-DE',
      mainEntityOfPage: { '@id': pageNodeId('/planer/', 'webpage') },
      isPartOf: { '@id': siteNodeId('website') },
      author: { '@id': siteNodeId('author') },
      publisher: { '@id': siteNodeId('organization') },
      dateModified: '2026-12-01',
      screenshot: siteUrl('/og/elektrik-planung.png'),
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      featureList: ['Schaltplan zeichnen'],
    });

    const imageObject = {
      '@type': 'ImageObject',
      url: siteUrl('/bilder/planer-1200.avif'),
      contentUrl: siteUrl('/bilder/planer-1200.avif'),
    };
    const withImages = webApplicationNode({
      path: '/planer/',
      name: 'Camper-Schaltplan kostenlos erstellen',
      description: 'Interaktiver Schaltplan-Editor.',
      pageId: pageNodeId('/planer/', 'custom-page'),
      dateModified: '2026-12-15',
      screenshot: [imageObject],
    });
    expect(withImages['mainEntityOfPage']).toEqual({ '@id': pageNodeId('/planer/', 'custom-page') });
    expect(withImages['dateModified']).toBe('2026-12-15');
    expect(withImages['screenshot']).toEqual([imageObject]);

    const minimal = webApplicationNode({
      path: '/planer/',
      name: 'Camper-Schaltplan kostenlos erstellen',
      description: 'Interaktiver Schaltplan-Editor.',
      screenshot: [],
    });
    expect('dateModified' in minimal).toBe(false);
    expect('screenshot' in minimal).toBe(false);

    expect(() =>
      webApplicationNode({
        path: '/planer/',
        name: 'Camper-Schaltplan kostenlos erstellen',
        description: 'Interaktiver Schaltplan-Editor.',
        dateModified: '2026-13',
      })
    ).toThrow(RangeError);

    const customHelp = webApplicationNode({
      path: '/tools/heizung/',
      name: 'Heizlast-Rechner',
      description: 'Heizlast berechnen.',
      softwareVersion: '2.0.0',
      softwareHelp: [{ name: 'Heizungs-Leitfaden', path: '/heizung-daemmung/' }],
    });
    expect(customHelp['softwareVersion']).toBe('2.0.0');
    expect(customHelp['softwareHelp']).toEqual([
      {
        '@type': 'CreativeWork',
        name: 'Heizungs-Leitfaden',
        url: siteUrl('/heizung-daemmung/'),
      },
    ]);
  });
});

describe('dataCatalogNode', () => {
  it('builds a single DataCatalog node with SPDX license and all 10 nested Dataset entries (including water-rules.json and ebl-retrofit-catalog.json) with license, version, and dateModified', () => {
    const node = dataCatalogNode({ basePath: '' });
    const expectedDateModified = normalizeContentRevision(DATA_CATALOG_REVISION);
    expect(node['@type']).toBe('DataCatalog');
    expect(node['@id']).toBe(siteNodeId('datacatalog', ''));
    expect(node['url']).toBe(siteUrl('/data/capabilities.json', ''));
    expect(node['inLanguage']).toBe('de-DE');
    expect(node['license']).toBe(DATA_CATALOG_LICENSE_URL);
    expect('dateModified' in node).toBe(false);
    expect(node['isPartOf']).toEqual({ '@id': siteNodeId('website', '') });
    expect(node['publisher']).toEqual({ '@id': siteNodeId('organization', '') });

    const datasets = node['dataset'] as Array<Record<string, unknown>>;
    expect(datasets).toHaveLength(10);
    expect(datasets).toHaveLength(LLMS_DATA_DATASETS.length);
    const catalogDescription = node['description'] as string;
    expect(catalogDescription).toContain('Wasser-Prüfregeln');
    expect(catalogDescription).toContain('EBL-Umrüstungs-Katalog');
    for (const entry of LLMS_DATA_DATASETS) {
      expect(catalogDescription).toContain(`/data/${entry.file}`);
    }
    expect(datasets.some((ds) => ds['url'] === siteUrl('/data/ladebooster-catalog.json', ''))).toBe(true);
    expect(datasets.some((ds) => ds['url'] === siteUrl('/data/verification-rules.json', ''))).toBe(true);
    expect(datasets.some((ds) => ds['url'] === siteUrl('/data/hardware-presets.json', ''))).toBe(true);
    expect(datasets.some((ds) => ds['url'] === siteUrl('/data/water-rules.json', ''))).toBe(true);
    expect(datasets.some((ds) => ds['url'] === siteUrl('/data/ebl-retrofit-catalog.json', ''))).toBe(true);
    for (const [index, entry] of LLMS_DATA_DATASETS.entries()) {
      const ds = datasets[index]!;
      const expectedUrl = siteUrl(`/data/${entry.file}`, '');
      expect(ds['@type']).toBe('Dataset');
      expect(ds['name']).toBe(entry.label);
      expect(ds['description']).toBe(entry.description);
      expect(ds['url']).toBe(expectedUrl);
      expect(ds['license']).toBe(DATA_CATALOG_LICENSE_URL);
      expect(ds['version']).toBe(DATA_SCHEMA_VERSION);
      expect(ds['dateModified']).toBe(expectedDateModified);
      expect(ds['isAccessibleForFree']).toBe(true);
      expect(ds['includedInDataCatalog']).toEqual({ '@id': siteNodeId('datacatalog', '') });
      expect(ds['variableMeasured']).toEqual([...entry.variableMeasured]);
      expect(ds['measurementTechnique']).toBe(entry.measurementTechnique);
      expect(ds['keywords']).toEqual([...entry.keywords]);
      expect(ds['distribution']).toEqual({
        '@type': 'DataDownload',
        encodingFormat: 'application/json',
        contentUrl: expectedUrl,
      });
    }
  });

  it('berücksichtigt einen gesetzten Basis-Pfad für Katalog- und Datensatz-URLs', () => {
    const node = dataCatalogNode({ basePath: '/Camp' });
    expect(node['url']).toBe('https://12v-planer.de/Camp/data/capabilities.json');
    const datasets = node['dataset'] as Array<Record<string, unknown>>;
    expect((datasets[0]!['distribution'] as Record<string, unknown>)['contentUrl']).toBe(
      'https://12v-planer.de/Camp/data/capabilities.json'
    );
  });
});

describe('webApplicationNode', () => {
  it('lässt potentialAction weg, wenn keines übergeben wurde', () => {
    const node = webApplicationNode({
      path: '/elektrik-planung/',
      name: 'Camper-Elektrik berechnen',
      description: 'Beschreibung.',
      browserRequirements: 'HTML5, JavaScript',
      features: ['Querschnitt berechnen'],
    });
    expect(node['@type']).toBe('WebApplication');
    expect('potentialAction' in node).toBe(false);
  });

  it('serialisiert potentialAction als Schema.org UseAction mit EntryPoint, urlTemplate, GET und actionPlatform', () => {
    const urlTemplate = `${siteUrl('/tools/dach/')}?vehicle={vehicle}`;
    const node = webApplicationNode({
      path: '/tools/dach/',
      name: 'Dach-Planer',
      description: 'Solarpanels und Dachluken platzieren.',
      browserRequirements: 'HTML5, JavaScript',
      features: ['Dachbelegung prüfen'],
      potentialAction: {
        name: 'Dachbelegung für Fahrzeug planen',
        urlTemplate,
      },
    });

    expect(node['potentialAction']).toEqual({
      '@type': 'UseAction',
      name: 'Dachbelegung für Fahrzeug planen',
      target: {
        '@type': 'EntryPoint',
        urlTemplate,
        httpMethod: 'GET',
        actionPlatform: [...DEFAULT_ACTION_PLATFORMS],
      },
    });
  });
});

describe('itemListNode', () => {
  it('uses anchorId when provided and falls back to product-<id> otherwise', () => {
    const node = itemListNode({
      path: '/camper-elektrik/ladebooster/',
      name: 'Ladebooster-Vergleich',
      items: [
        {
          id: 'orion-30',
          anchorId: 'p-orion-30',
          name: 'Victron Orion-Tr Smart 30 A',
          brand: 'Victron Energy',
          klasse: '30 A',
          attribute: [{ label: 'Ladestrom', wert: '30 A' }],
        },
        {
          id: 'fallback-60',
          name: 'Testgerät 60 A',
          brand: 'Test',
          klasse: '60 A',
          attribute: [{ label: 'Ladestrom', wert: '60 A' }],
        },
      ],
    });
    const elements = node['itemListElement'] as Array<{ item: { '@id': string } }>;
    expect(elements[0]?.item['@id']).toBe(pageNodeId('/camper-elektrik/ladebooster/', 'p-orion-30'));
    expect(elements[1]?.item['@id']).toBe(pageNodeId('/camper-elektrik/ladebooster/', 'product-fallback-60'));
  });
});
