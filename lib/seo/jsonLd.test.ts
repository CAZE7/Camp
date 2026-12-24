import { describe, expect, it } from 'vitest';

import { siteUrl } from '@/lib/site';

import { breadcrumbNode, pageNodeId, webPageNode } from './jsonLd';

describe('breadcrumbNode', () => {
  it('names the BreadcrumbList from the same visible trail used for its entries', () => {
    const items = [
      { name: 'Startseite', path: '/' },
      { name: 'Camper-Elektrik', path: '/camper-elektrik/' },
      { name: 'Sicherung berechnen', path: '/camper-elektrik/sicherungen/' },
    ] as const;

    expect(breadcrumbNode({ path: '/camper-elektrik/sicherungen/', items })).toEqual({
      '@type': 'BreadcrumbList',
      '@id': pageNodeId('/camper-elektrik/sicherungen/', 'breadcrumb'),
      name: 'Navigationspfad: Startseite › Camper-Elektrik › Sicherung berechnen',
      inLanguage: 'de-DE',
      itemListElement: items.map((item, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: item.name,
        item: siteUrl(item.path),
      })),
    });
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
