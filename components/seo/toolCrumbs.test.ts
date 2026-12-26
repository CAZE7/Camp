import { describe, expect, it } from 'vitest';

import { breadcrumbsFor } from '@/components/seo/breadcrumbsFor';
import { pageByPath } from '@/lib/seo/inventory';

import { DACH_CRUMBS, HEIZUNG_CRUMBS } from './toolCrumbs';

describe('Werkzeug-Brotkrumen', () => {
  it('entspricht breadcrumbsFor aus dem Inventar und kündigt BreadcrumbList an', () => {
    const heizung = pageByPath('/tools/heizung/');
    const dach = pageByPath('/tools/dach/');
    expect(heizung?.structuredData).toContain('BreadcrumbList');
    expect(dach?.structuredData).toContain('BreadcrumbList');
    expect(HEIZUNG_CRUMBS).toEqual(breadcrumbsFor(heizung!));
    expect(DACH_CRUMBS).toEqual(breadcrumbsFor(dach!));
    expect(HEIZUNG_CRUMBS.map((crumb) => crumb.name)).toEqual(['Startseite', 'Heizlast']);
    expect(DACH_CRUMBS.map((crumb) => crumb.name)).toEqual(['Startseite', 'Dachplanung']);
  });
});
