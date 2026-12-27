import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { DEFAULT_PREVIEW_IMAGE } from '@/app/siteMetadata';
import { normalizeContentRevision } from '@/lib/seo/contentRevision';
import { pageByPath } from '@/lib/seo/inventory';
import { GERAETE, geraetAnker } from '@/lib/seo/ladeboosterGeraete';
import { pageNodeId } from '@/lib/seo/jsonLd';
import { toolDeepLinkById, toolDeepLinkTemplateUrl } from '@/lib/seo/toolDeepLinks';
import { siteNodeId, siteUrl } from '@/lib/site';

import LadeboosterPage from './page';

type GraphNode = Record<string, unknown>;

function readJsonLdGraph(container: HTMLElement): GraphNode[] {
  const script = container.querySelector('script[type="application/ld+json"]');
  expect(script).not.toBeNull();
  const parsed = JSON.parse(script?.textContent ?? '{}') as { '@graph'?: GraphNode[] };
  return parsed['@graph'] ?? [];
}

/**
 * Reihenfolge der Ladebooster-Seite (Befund der Agenten-Sitzung „Ladebooster
 * Vergleichsplan erstellen"): Der Vergleich stand hinter sämtlichen
 * Ratgeber-Abschnitten, obwohl die Leute wegen des Vergleichs kommen. Er
 * hängt jetzt am `afterHeader`-Slot von `SeoPage` auf der dedizierten Route
 * `app/camper-elektrik/ladebooster/page.tsx`. Dieser Test hält die Reihenfolge
 * im gerenderten Baum fest, nicht nur im Quelltext.
 */
describe('Themenseite /camper-elektrik/ladebooster/', () => {
  it('stellt den Vergleich als erste H2 vor die Ratgeber-Abschnitte', () => {
    render(<LadeboosterPage />);

    const vergleich = screen.getByRole('heading', {
      name: 'Ladebooster im Vergleich: 30, 60 oder 90 A?',
    });
    const h2 = screen.getAllByRole('heading', { level: 2 });
    expect(h2[0]).toBe(vergleich);
  });

  it('verknüpft alle neun ItemList-Product-@ids mit gerenderten #p-*-DOM-Ankern', () => {
    const { container } = render(<LadeboosterPage />);
    const graph = readJsonLdGraph(container);
    const itemList = graph.find((node) => node['@type'] === 'ItemList');
    expect(itemList).toBeDefined();

    const elements = (itemList?.['itemListElement'] ?? []) as Array<{ item: { '@id': string } }>;
    expect(elements).toHaveLength(GERAETE.length);
    for (const [index, geraet] of GERAETE.entries()) {
      const expectedAnchor = geraetAnker(geraet.id);
      const idUrl = elements[index]?.item['@id'] ?? '';
      expect(idUrl).toBe(pageNodeId('/camper-elektrik/ladebooster/', expectedAnchor));
      expect(container.querySelector(`#${CSS.escape(expectedAnchor)}`)).not.toBeNull();
    }
  });

  it('gibt WebApplication für den Ladestrom-Rechner aus und verknüpft WebPage.mainEntity', () => {
    const { container } = render(<LadeboosterPage />);
    const graph = readJsonLdGraph(container);
    const webPage = graph.find((node) => node['@type'] === 'WebPage');
    const webApp = graph.find((node) => node['@type'] === 'WebApplication');

    const page = pageByPath('/camper-elektrik/ladebooster/')!;
    expect(webApp).toBeDefined();
    expect(webApp?.['@id']).toBe(pageNodeId('/camper-elektrik/ladebooster/', 'webapplication'));
    expect(webApp?.['name']).toBe(screen.getByRole('heading', { level: 1 }).textContent);
    expect(webApp?.['browserRequirements']).toBe('HTML5, JavaScript');
    expect(webApp?.['publisher']).toEqual({ '@id': siteNodeId('organization') });
    expect(webApp?.['author']).toEqual({ '@id': siteNodeId('author') });
    expect(webApp?.['isPartOf']).toEqual({ '@id': siteNodeId('website') });
    expect(webApp?.['mainEntityOfPage']).toEqual({
      '@id': pageNodeId('/camper-elektrik/ladebooster/', 'webpage'),
    });
    expect(webApp?.['dateModified']).toBe(normalizeContentRevision(page.contentRevision!));
    expect(webApp?.['screenshot']).toBe(siteUrl(page.ogImage?.path ?? DEFAULT_PREVIEW_IMAGE.path));
    expect(Array.isArray(webApp?.['featureList'])).toBe(true);
    expect((webApp?.['featureList'] as string[]).length).toBeGreaterThan(0);
    expect(webPage?.['mainEntity']).toEqual({
      '@id': pageNodeId('/camper-elektrik/ladebooster/', 'webapplication'),
    });

    const spec = toolDeepLinkById('ladebooster-sizing');
    const action = webApp?.['potentialAction'] as {
      '@type': string;
      name: string;
      target: { '@type': string; urlTemplate: string; httpMethod: string; actionPlatform: string[] };
    };
    expect(action?.['@type']).toBe('UseAction');
    expect(action?.name).toBe(spec.actionName);
    expect(action?.target['@type']).toBe('EntryPoint');
    expect(action?.target.urlTemplate).toBe(toolDeepLinkTemplateUrl(spec));
    expect(action?.target.httpMethod).toBe('GET');
    expect(action?.target.actionPlatform.length).toBeGreaterThan(0);
  });
});
