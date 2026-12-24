import {
  breadcrumbNode,
  faqNode,
  howToNode,
  jsonLdGraph,
  pageNodeId,
  serializeJsonLd,
  techArticleNode,
  webApplicationNode,
  webPageNode,
  type BreadcrumbItem,
  type HowToStep,
} from '@/lib/seo/jsonLd';
import { pageByPath } from '@/lib/seo/inventory';
import { topicOf } from '@/lib/seo/topics';
import type { FaqEntry } from '@/lib/seo/types';

/**
 * Strukturierte WebPage-/WebApplication-/TechArticle-/HowTo-Knoten für
 * bestehende statische Seiten.
 *
 * Die sichtbare H1, die Beschreibung, der Pfad und die erwarteten Schema-Typen
 * kommen aus dem SEO-Inventar. Kein `WebApplication` wird auf Seiten ergänzt,
 * die nicht als Anwendung inventarisiert sind.
 *
 * FAQ, Brotkrumen und HowTo-Schritte sind opt-in pro Aufruf und nur dann
 * ehrlich, wenn das Inventar sie ankündigt UND die Seite sie sichtbar zeigt:
 * Die Texte übergibt der Aufrufer aus derselben Quelle wie die sichtbare
 * Darstellung (eine Zeichenkette für Anzeige und Schema).
 */
export function PageStructuredData({
  path,
  faqEntries,
  breadcrumbItems,
  howToSteps,
}: {
  path: string;
  faqEntries?: readonly FaqEntry[];
  breadcrumbItems?: readonly BreadcrumbItem[];
  howToSteps?: readonly HowToStep[];
}) {
  const page = pageByPath(path);
  if (!page) throw new Error(`Strukturierte Daten: Route "${path}" fehlt im SEO-Inventar.`);
  if (page.indexability !== 'index' || !page.structuredData.includes('WebPage')) return null;

  const pageId = pageNodeId(page.path, 'webpage');
  const topicLabel = topicOf(page.topicId).label;
  const hasApplication = page.structuredData.includes('WebApplication');
  const applicationId = hasApplication ? pageNodeId(page.path, 'webapplication') : undefined;
  const hasTechArticle = page.structuredData.includes('TechArticle');
  const articleId = hasTechArticle ? pageNodeId(page.path, 'article') : undefined;
  const hasHowTo = page.structuredData.includes('HowTo') && howToSteps !== undefined && howToSteps.length > 0;
  const howToId = hasHowTo ? pageNodeId(page.path, 'howto') : undefined;
  const hasFaq = page.structuredData.includes('FAQPage') && faqEntries !== undefined && faqEntries.length > 0;
  const faqId = hasFaq ? pageNodeId(page.path, 'faq') : undefined;
  const hasBreadcrumb =
    page.structuredData.includes('BreadcrumbList') &&
    breadcrumbItems !== undefined &&
    breadcrumbItems.length > 0;
  const breadcrumbId = hasBreadcrumb ? pageNodeId(page.path, 'breadcrumb') : undefined;

  const mainEntityId = applicationId ?? howToId ?? articleId;
  const hasPartIds = [
    ...(applicationId ? [applicationId] : []),
    ...(articleId ? [articleId] : []),
    ...(howToId ? [howToId] : []),
    ...(faqId ? [faqId] : []),
    ...(breadcrumbId ? [breadcrumbId] : []),
  ];

  const nodes = [
    webPageNode({
      path: page.path,
      name: page.h1,
      description: page.description,
      ...(page.contentRevision ? { dateModified: page.contentRevision } : {}),
      ...(mainEntityId ? { mainEntityId } : {}),
      ...(hasPartIds.length > 0 ? { hasPartIds } : {}),
      ...(breadcrumbId ? { breadcrumbId } : {}),
    }),
    ...(hasApplication
      ? [
          webApplicationNode({
            path: page.path,
            name: page.h1,
            description: page.description,
            subCategory: topicLabel,
            ...(page.webApplication
              ? {
                  features: page.webApplication.features,
                  browserRequirements: page.webApplication.browserRequirements,
                }
              : {}),
          }),
        ]
      : []),
    ...(hasTechArticle
      ? [
          techArticleNode({
            path: page.path,
            headline: page.h1,
            description: page.description,
            about: topicLabel,
            pageId,
          }),
        ]
      : []),
    ...(hasHowTo
      ? [
          howToNode({
            path: page.path,
            name: page.h1,
            description: page.description,
            steps: howToSteps,
            pageId,
          }),
        ]
      : []),
    ...(hasFaq ? [faqNode({ path: page.path, entries: faqEntries, pageId })] : []),
    ...(hasBreadcrumb ? [breadcrumbNode({ path: page.path, items: breadcrumbItems })] : []),
  ];

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLdGraph(nodes)) }}
    />
  );
}
