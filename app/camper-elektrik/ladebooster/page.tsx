import type { Metadata } from 'next';

import { metadataFor } from '@/app/seoMetadata';
import { DEFAULT_PREVIEW_IMAGE } from '@/app/siteMetadata';
import { LadeboosterVergleich } from '@/components/seo/LadeboosterVergleich';
import { SeoPage } from '@/components/seo/SeoPage';
import { bildZuSchemaKnoten, freigegebeneBilder } from '@/lib/seo/bildSitemap';
import { CONTENT_PAGES } from '@/lib/seo/content';
import { pageByPath } from '@/lib/seo/inventory';
import { itemListNode, pageNodeId, webApplicationNode } from '@/lib/seo/jsonLd';
import { buildLadeboosterItemListItems } from '@/lib/seo/ladeboosterGeraete';
import { potentialActionInputForTool, toolDeepLinkByPath } from '@/lib/seo/toolDeepLinks';
import type { SeoPageContent } from '@/lib/seo/types';
import { siteUrl } from '@/lib/site';

/**
 * app/camper-elektrik/ladebooster/page.tsx — eigene statische Route für den
 * Ladebooster-Vergleich.
 *
 * Bewusst aus `app/camper-elektrik/[slug]/page.tsx` herausgelöst, damit
 * `LadeboosterVergleich` (und das zugehörige `app/ladebooster-vergleich.css`)
 * ausschließlich für `/camper-elektrik/ladebooster/` gebündelt wird und nicht
 * auf den übrigen 15 `/camper-elektrik/*`-Seiten mitgeladen wird.
 */

function requireLadeboosterPage(): SeoPageContent {
  const page = CONTENT_PAGES.find((entry) => entry.path === '/camper-elektrik/ladebooster/');
  if (!page) {
    throw new Error('Route "/camper-elektrik/ladebooster/" fehlt in CONTENT_PAGES.');
  }
  return page;
}

const LADEBOOSTER_PAGE = requireLadeboosterPage();

export const metadata: Metadata = metadataFor(LADEBOOSTER_PAGE);

export default function LadeboosterPage() {
  // Der Vergleich ist die Scan-Schicht der Seite und gehört deshalb unter die
  // H1, nicht hinter sämtliche Ratgeber-Abschnitte.
  /**
   * Die Rangliste und der Ladestrom-Rechner sind nicht nur sichtbares HTML,
   * sondern JSON-LD-Knoten aus denselben Datenquellen. Preise bleiben außen vor:
   * Eine beobachtete Momentaufnahme darf nicht als maschinelle Zusage veralten.
   * `null`-Werte („nicht belegt") werden gar nicht erst in `additionalProperty`
   * geschrieben.
   */
  const ladeboosterApp = pageByPath(LADEBOOSTER_PAGE.path)?.webApplication;
  const deepLink = toolDeepLinkByPath(LADEBOOSTER_PAGE.path);
  const bilder = freigegebeneBilder().filter((bild) => bild.seite === LADEBOOSTER_PAGE.path);
  const bildKnoten = bilder.map((bild) => bildZuSchemaKnoten(bild, siteUrl(bild.pfad)));
  const screenshot =
    bildKnoten.length > 0
      ? bildKnoten
      : siteUrl(LADEBOOSTER_PAGE.ogImage?.path ?? DEFAULT_PREVIEW_IMAGE.path);
  const zusatzKnoten = [
    webApplicationNode({
      path: LADEBOOSTER_PAGE.path,
      name: LADEBOOSTER_PAGE.h1,
      description: LADEBOOSTER_PAGE.description,
      subCategory: 'Ladestromauslegung',
      pageId: pageNodeId(LADEBOOSTER_PAGE.path, 'webpage'),
      dateModified: LADEBOOSTER_PAGE.contentRevision,
      screenshot,
      ...(ladeboosterApp
        ? {
            features: ladeboosterApp.features,
            browserRequirements: ladeboosterApp.browserRequirements,
          }
        : {}),
      ...(deepLink ? { potentialAction: potentialActionInputForTool(deepLink) } : {}),
    }),
    itemListNode({
      path: LADEBOOSTER_PAGE.path,
      name: 'Ladebooster im Vergleich: 30, 60 oder 90 A?',
      items: buildLadeboosterItemListItems(),
    }),
  ];

  return (
    <SeoPage page={LADEBOOSTER_PAGE} afterHeader={<LadeboosterVergleich />} extraJsonLdNodes={zusatzKnoten} />
  );
}
