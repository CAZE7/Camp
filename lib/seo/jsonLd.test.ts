import { describe, expect, it } from 'vitest';

import { siteNodeId, siteUrl } from '@/lib/site';

import { breadcrumbNode, howToNode, pageNodeId, techArticleNode, webPageNode } from './jsonLd';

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

describe('techArticleNode', () => {
  it('builds a TechArticle referencing WebPage, WebSite, and Organization as author and publisher without datePublished', () => {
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
      author: { '@id': siteNodeId('organization') },
      publisher: { '@id': siteNodeId('organization') },
      about: 'Camper-Elektrik',
    });
    expect('datePublished' in node).toBe(false);
    expect('dateModified' in node).toBe(false);
  });

  it('normalizes dateModified from ISO month and ISO date and rejects invalid values', () => {
    const fromMonth = techArticleNode({
      path: '/camper-elektrik/sicherungen/',
      headline: 'Sicherungen im Camper berechnen',
      description: 'Anleitung zur Leitungsabsicherung nach DIN VDE 0298-4.',
      dateModified: '2026-10',
    });
    expect(fromMonth['dateModified']).toBe('2026-10-01');
    expect(fromMonth['author']).toEqual({ '@id': siteNodeId('organization') });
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
});

describe('howToNode', () => {
  it('builds a HowTo with numbered HowToStep items, organization author, and normalized dateModified', () => {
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
      author: { '@id': siteNodeId('organization') },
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
    expect(withoutDate['author']).toEqual({ '@id': siteNodeId('organization') });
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
