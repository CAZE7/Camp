import { DEFAULT_PREVIEW_IMAGE } from '@/app/siteMetadata';
import { bildZuSchemaKnoten, freigegebeneBilder } from '@/lib/seo/bildSitemap';
import {
  breadcrumbNode,
  collectionItemListNode,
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
  type SoftwareHelpReference,
} from '@/lib/seo/jsonLd';
import { pageByPath } from '@/lib/seo/inventory';
import type { NormEntry } from '@/lib/seo/normCatalog';
import { potentialActionInputForTool, toolDeepLinkByPath } from '@/lib/seo/toolDeepLinks';
import { topicOf } from '@/lib/seo/topics';
import type { FaqEntry } from '@/lib/seo/types';
import { siteUrl } from '@/lib/site';

/**
 * Strukturierte WebPage-/CollectionPage-/WebApplication-/TechArticle-/HowTo-Knoten
 * für bestehende statische Seiten.
 *
 * Die sichtbare H1, die Beschreibung, der Pfad und die erwarteten Schema-Typen
 * kommen aus dem SEO-Inventar. Kein `WebApplication` wird auf Seiten ergänzt,
 * die nicht als Anwendung inventarisiert sind.
 *
 * FAQ, Brotkrumen, Sammlungslisten und HowTo-Schritte sind opt-in pro Aufruf
 * und nur dann ehrlich, wenn das Inventar sie ankündigt UND die Seite sie
 * sichtbar zeigt: Die Texte übergibt der Aufrufer aus derselben Quelle wie die
 * sichtbare Darstellung (eine Zeichenkette für Anzeige und Schema).
 */
export function PageStructuredData({
  path,
  faqEntries,
  breadcrumbItems,
  howToSteps,
  collectionItems,
  citations,
  softwareHelp,
}: {
  path: string;
  faqEntries?: readonly FaqEntry[];
  breadcrumbItems?: readonly BreadcrumbItem[];
  howToSteps?: readonly HowToStep[];
  collectionItems?: readonly { name: string; path: string }[];
  citations?: readonly NormEntry[];
  softwareHelp?: readonly SoftwareHelpReference[];
}) {
  const page = pageByPath(path);
  if (!page) throw new Error(`Strukturierte Daten: Route "${path}" fehlt im SEO-Inventar.`);
  const isCollectionPage = page.structuredData.includes('CollectionPage');
  if (page.indexability !== 'index' || (!page.structuredData.includes('WebPage') && !isCollectionPage)) {
    return null;
  }

  const pageId = pageNodeId(page.path, 'webpage');
  const topic = topicOf(page.topicId);
  const hasApplication = page.structuredData.includes('WebApplication');
  const applicationId = hasApplication ? pageNodeId(page.path, 'webapplication') : undefined;
  const deepLink = hasApplication ? toolDeepLinkByPath(page.path) : undefined;
  const hasTechArticle = page.structuredData.includes('TechArticle');
  const articleId = hasTechArticle ? pageNodeId(page.path, 'article') : undefined;
  const hasHowTo = page.structuredData.includes('HowTo') && howToSteps !== undefined && howToSteps.length > 0;
  const howToId = hasHowTo ? pageNodeId(page.path, 'howto') : undefined;
  const hasFaq = page.structuredData.includes('FAQPage') && faqEntries !== undefined && faqEntries.length > 0;
  const faqId = hasFaq ? pageNodeId(page.path, 'faq') : undefined;
  const hasCollectionItems =
    page.structuredData.includes('ItemList') && collectionItems !== undefined && collectionItems.length > 0;
  const collectionId = hasCollectionItems ? pageNodeId(page.path, 'itemlist') : undefined;
  const hasBreadcrumb =
    page.structuredData.includes('BreadcrumbList') &&
    breadcrumbItems !== undefined &&
    breadcrumbItems.length > 0;
  const breadcrumbId = hasBreadcrumb ? pageNodeId(page.path, 'breadcrumb') : undefined;

  const mainEntityId = collectionId ?? applicationId ?? howToId ?? articleId;
  const hasPartIds = [
    ...(applicationId ? [applicationId] : []),
    ...(articleId ? [articleId] : []),
    ...(howToId ? [howToId] : []),
    ...(faqId ? [faqId] : []),
    ...(collectionId ? [collectionId] : []),
    ...(breadcrumbId ? [breadcrumbId] : []),
  ];

  const bilder = freigegebeneBilder().filter((bild) => bild.seite === page.path);
  const bildKnoten = bilder.map((bild) => bildZuSchemaKnoten(bild, siteUrl(bild.pfad)));
  const articleImage =
    bildKnoten.length > 0 ? bildKnoten : siteUrl(page.ogImage?.path ?? DEFAULT_PREVIEW_IMAGE.path);

  const nodes = [
    webPageNode({
      path: page.path,
      name: page.h1,
      description: page.description,
      type: isCollectionPage ? 'CollectionPage' : 'WebPage',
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
            subCategory: topic.label,
            pageId,
            ...(page.contentRevision ? { dateModified: page.contentRevision } : {}),
            screenshot: articleImage,
            ...(page.webApplication
              ? {
                  features: page.webApplication.features,
                  browserRequirements: page.webApplication.browserRequirements,
                }
              : {}),
            ...(deepLink ? { potentialAction: potentialActionInputForTool(deepLink) } : {}),
            ...(softwareHelp && softwareHelp.length > 0 ? { softwareHelp } : {}),
          }),
        ]
      : []),
    ...(hasTechArticle
      ? [
          techArticleNode({
            path: page.path,
            headline: page.h1,
            description: page.description,
            ...(page.contentRevision
              ? { datePublished: page.contentRevision, dateModified: page.contentRevision }
              : {}),
            image: articleImage,
            about: topic,
            pageId,
            ...(citations && citations.length > 0 ? { citations } : {}),
          }),
        ]
      : []),
    ...(hasHowTo
      ? [
          howToNode({
            path: page.path,
            name: page.h1,
            description: page.description,
            ...(page.contentRevision ? { dateModified: page.contentRevision } : {}),
            steps: howToSteps,
            pageId,
          }),
        ]
      : []),
    ...(hasFaq ? [faqNode({ path: page.path, entries: faqEntries, pageId })] : []),
    ...(hasCollectionItems
      ? [collectionItemListNode({ path: page.path, name: page.h1, items: collectionItems })]
      : []),
    ...(hasBreadcrumb ? [breadcrumbNode({ path: page.path, items: breadcrumbItems })] : []),
  ];

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLdGraph(nodes)) }}
    />
  );
}
