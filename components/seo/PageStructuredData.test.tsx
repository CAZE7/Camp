import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { DEFAULT_PREVIEW_IMAGE } from '@/app/siteMetadata';
import { normalizeContentRevision } from '@/lib/seo/contentRevision';
import { pageByPath } from '@/lib/seo/inventory';
import { NORM_CATALOG, resolveNormCitations } from '@/lib/seo/normCatalog';
import { pinCardsForPath } from '@/lib/seo/pinCards';
import { toolDeepLinkByPath, toolDeepLinkTemplateUrl } from '@/lib/seo/toolDeepLinks';
import { siteNodeId, siteUrl } from '@/lib/site';

import { PageStructuredData } from './PageStructuredData';

describe('PageStructuredData', () => {
  it('gibt TechArticle mit normiertem datePublished, dateModified und same-origin image aus', () => {
    const page = pageByPath('/guides/camper-ausbauguide/')!;
    const { container } = render(
      <PageStructuredData
        path="/guides/camper-ausbauguide/"
        breadcrumbItems={[
          { name: 'Startseite', path: '/' },
          { name: 'Guides', path: '/guides/' },
          { name: page.h1, path: page.path },
        ]}
      />
    );

    const script = container.querySelector('script[type="application/ld+json"]');
    expect(script).not.toBeNull();
    const graph = JSON.parse(script!.textContent ?? '{}') as {
      '@graph': Array<Record<string, unknown>>;
    };
    const webPage = graph['@graph'].find((node) => node['@type'] === 'WebPage');
    const article = graph['@graph'].find((node) => node['@type'] === 'TechArticle');
    expect(article).toBeDefined();

    // Explizites page.ogImage hat Vorrang vor einer vorhandenen Pin-Grafik.
    expect(pinCardsForPath(page.path).length).toBeGreaterThan(0);
    const expectedImageUrl = siteUrl(page.ogImage!.path);
    const expectedDate = normalizeContentRevision(page.contentRevision!);
    expect(article?.['datePublished']).toBe(expectedDate);
    expect(article?.['dateModified']).toBe(expectedDate);
    expect(article?.['image']).toBe(expectedImageUrl);
    expect(webPage?.['image']).toEqual([
      expect.objectContaining({
        '@type': 'ImageObject',
        url: expectedImageUrl,
        contentUrl: expectedImageUrl,
      }),
    ]);
    expect(article?.['author']).toEqual({ '@id': siteNodeId('author') });
    expect(article?.['publisher']).toEqual({ '@id': siteNodeId('organization') });
    expect(article?.['about']).toEqual(
      expect.objectContaining({
        '@type': 'DefinedTerm',
        '@id': siteNodeId(`topic-${page.topicId}`),
      })
    );
    expect(article?.['citation']).toBeUndefined();
  });

  it('leitet nicht-leere citations an TechArticle.citation weiter und lässt leere Listen weg', () => {
    const page = pageByPath('/guides/camper-ausbauguide/')!;
    const vde721 = NORM_CATALOG['din-vde-0100-721'];
    const { container } = render(
      <PageStructuredData
        path="/guides/camper-ausbauguide/"
        breadcrumbItems={[
          { name: 'Startseite', path: '/' },
          { name: 'Guides', path: '/guides/' },
          { name: page.h1, path: page.path },
        ]}
        citations={resolveNormCitations('din-vde-0100-721')}
      />
    );

    const script = container.querySelector('script[type="application/ld+json"]');
    const graph = JSON.parse(script!.textContent ?? '{}') as {
      '@graph': Array<Record<string, unknown>>;
    };
    const article = graph['@graph'].find((node) => node['@type'] === 'TechArticle');
    expect(article?.['citation']).toEqual([
      {
        '@type': 'CreativeWork',
        name: vde721.code,
        url: vde721.url,
        publisher: { '@type': 'Organization', name: vde721.publisher },
      },
    ]);

    const { container: emptyContainer } = render(
      <PageStructuredData path="/guides/camper-ausbauguide/" citations={[]} />
    );
    const emptyScript = emptyContainer.querySelector('script[type="application/ld+json"]');
    const emptyGraph = JSON.parse(emptyScript!.textContent ?? '{}') as {
      '@graph': Array<Record<string, unknown>>;
    };
    const emptyArticle = emptyGraph['@graph'].find((node) => node['@type'] === 'TechArticle');
    expect(emptyArticle?.['citation']).toBeUndefined();
  });

  it('gibt WebApplication mit Zuordnung, mainEntityOfPage, dateModified und screenshot aus', () => {
    const page = pageByPath('/planer/')!;
    const { container } = render(
      <PageStructuredData
        path="/planer/"
        breadcrumbItems={[
          { name: 'Startseite', path: '/' },
          { name: page.h1, path: page.path },
        ]}
      />
    );

    const script = container.querySelector('script[type="application/ld+json"]');
    expect(script).not.toBeNull();
    const graph = JSON.parse(script!.textContent ?? '{}') as {
      '@graph': Array<Record<string, unknown>>;
    };
    const webPage = graph['@graph'].find((node) => node['@type'] === 'WebPage');
    const app = graph['@graph'].find((node) => node['@type'] === 'WebApplication');
    expect(app).toBeDefined();

    const expectedDate = normalizeContentRevision(page.contentRevision!);
    const expectedImageUrl = siteUrl(page.ogImage?.path ?? DEFAULT_PREVIEW_IMAGE.path);
    expect(app?.['publisher']).toEqual({ '@id': siteNodeId('organization') });
    expect(app?.['author']).toEqual({ '@id': siteNodeId('author') });
    expect(app?.['isPartOf']).toEqual({ '@id': siteNodeId('website') });
    expect(app?.['mainEntityOfPage']).toEqual({ '@id': `${siteUrl('/planer/')}#webpage` });
    expect(app?.['dateModified']).toBe(expectedDate);
    expect(app?.['screenshot']).toBe(expectedImageUrl);
    expect(webPage?.['image']).toEqual([
      expect.objectContaining({
        '@type': 'ImageObject',
        url: expectedImageUrl,
        contentUrl: expectedImageUrl,
      }),
    ]);
    expect(webPage?.['hasPart']).toEqual(
      expect.arrayContaining([{ '@id': `${siteUrl('/planer/')}#webapplication` }])
    );
  });

  it('nutzt auf pin-gestützten Seiten ohne explizites ogImage die primäre Pin-Grafik in CollectionPage.image', () => {
    const primaryPin = pinCardsForPath('/guides/')[0]!;
    const expectedImageUrl = siteUrl(`/pins/${primaryPin.filename}`);
    const { container } = render(<PageStructuredData path="/guides/" />);
    const script = container.querySelector('script[type="application/ld+json"]');
    expect(script).not.toBeNull();
    const graph = JSON.parse(script!.textContent ?? '{}') as {
      '@graph': Array<Record<string, unknown>>;
    };
    const collectionPage = graph['@graph'].find((node) => node['@type'] === 'CollectionPage');
    expect(collectionPage?.['image']).toEqual([
      expect.objectContaining({
        '@type': 'ImageObject',
        url: expectedImageUrl,
        contentUrl: expectedImageUrl,
      }),
    ]);
  });

  it('fällt auf DEFAULT_PREVIEW_IMAGE für WebPage.image zurück, wenn weder ogImage noch Pin vorliegen', () => {
    const { container } = render(<PageStructuredData path="/impressum/" />);
    const script = container.querySelector('script[type="application/ld+json"]');
    expect(script).not.toBeNull();
    const graph = JSON.parse(script!.textContent ?? '{}') as {
      '@graph': Array<Record<string, unknown>>;
    };
    const webPage = graph['@graph'].find((node) => node['@type'] === 'WebPage');
    expect(webPage?.['image']).toEqual([
      expect.objectContaining({
        '@type': 'ImageObject',
        url: siteUrl(DEFAULT_PREVIEW_IMAGE.path),
        contentUrl: siteUrl(DEFAULT_PREVIEW_IMAGE.path),
      }),
    ]);
  });

  it('gibt WebApplication.potentialAction für /planer/, /tools/dach/ und /tools/heizung/ aus', () => {
    for (const path of ['/planer/', '/tools/dach/', '/tools/heizung/'] as const) {
      const { container, unmount } = render(<PageStructuredData path={path} />);
      const script = container.querySelector('script[type="application/ld+json"]');
      expect(script).not.toBeNull();
      const graph = JSON.parse(script!.textContent ?? '{}') as {
        '@graph': Array<Record<string, unknown>>;
      };
      const app = graph['@graph'].find((node) => node['@type'] === 'WebApplication');
      expect(app, `WebApplication fehlt auf ${path}`).toBeDefined();

      const spec = toolDeepLinkByPath(path)!;
      const action = app?.['potentialAction'] as {
        '@type': string;
        target: { '@type': string; urlTemplate: string; httpMethod: string; actionPlatform: string[] };
      };
      expect(action?.['@type']).toBe('UseAction');
      expect(action?.target['@type']).toBe('EntryPoint');
      expect(action?.target.urlTemplate).toBe(toolDeepLinkTemplateUrl(spec));
      expect(action?.target.httpMethod).toBe('GET');
      expect(action?.target.actionPlatform.length).toBeGreaterThan(0);
      unmount();
    }
  });

  it('nimmt BreadcrumbList und ItemList nicht in WebPage.hasPart bzw. CollectionPage.hasPart auf', () => {
    const planerPage = pageByPath('/planer/')!;
    const { container: planerContainer, unmount: unmountPlaner } = render(
      <PageStructuredData
        path="/planer/"
        breadcrumbItems={[
          { name: 'Startseite', path: '/' },
          { name: planerPage.h1, path: planerPage.path },
        ]}
      />
    );
    const planerGraph = JSON.parse(
      planerContainer.querySelector('script[type="application/ld+json"]')!.textContent ?? '{}'
    ) as { '@graph': Array<Record<string, unknown>> };
    const planerWebPage = planerGraph['@graph'].find((node) => node['@type'] === 'WebPage');
    expect(planerWebPage?.['breadcrumb']).toEqual({ '@id': `${siteUrl('/planer/')}#breadcrumb` });
    expect(planerWebPage?.['hasPart']).toEqual([{ '@id': `${siteUrl('/planer/')}#webapplication` }]);
    unmountPlaner();

    const guidesPage = pageByPath('/guides/')!;
    const { container: guidesContainer } = render(
      <PageStructuredData
        path="/guides/"
        breadcrumbItems={[
          { name: 'Startseite', path: '/' },
          { name: guidesPage.h1, path: guidesPage.path },
        ]}
        collectionItems={[{ name: 'Camper Ausbauguide', path: '/guides/camper-ausbauguide/' }]}
      />
    );
    const guidesGraph = JSON.parse(
      guidesContainer.querySelector('script[type="application/ld+json"]')!.textContent ?? '{}'
    ) as { '@graph': Array<Record<string, unknown>> };
    const guidesPageNode = guidesGraph['@graph'].find((node) => node['@type'] === 'CollectionPage');
    expect(guidesPageNode?.['breadcrumb']).toEqual({ '@id': `${siteUrl('/guides/')}#breadcrumb` });
    expect(guidesPageNode?.['mainEntity']).toEqual({ '@id': `${siteUrl('/guides/')}#itemlist` });
    expect(guidesPageNode?.['hasPart']).toBeUndefined();
  });
});
