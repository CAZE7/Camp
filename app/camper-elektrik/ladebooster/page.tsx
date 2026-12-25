import type { Metadata } from 'next';

import { metadataFor } from '@/app/seoMetadata';
import { LadeboosterVergleich } from '@/components/seo/LadeboosterVergleich';
import { SeoPage } from '@/components/seo/SeoPage';
import { CONTENT_PAGES } from '@/lib/seo/content';
import { itemListNode } from '@/lib/seo/jsonLd';
import { buildLadeboosterItemListItems } from '@/lib/seo/ladeboosterGeraete';
import type { SeoPageContent } from '@/lib/seo/types';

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
   * Die Rangliste ist nicht nur sichtbares HTML, sondern ein ItemList-Knoten
   * aus derselben Datenquelle. Preise bleiben außen vor: Eine beobachtete
   * Momentaufnahme darf nicht als maschinelle Zusage veralten. `null`-Werte
   * („nicht belegt") werden gar nicht erst in `additionalProperty` geschrieben.
   */
  const ranglisteKnoten = [
    itemListNode({
      path: LADEBOOSTER_PAGE.path,
      name: 'Ladebooster im Vergleich: 30, 60 oder 90 A?',
      items: buildLadeboosterItemListItems(),
    }),
  ];

  return (
    <SeoPage
      page={LADEBOOSTER_PAGE}
      afterHeader={<LadeboosterVergleich />}
      extraJsonLdNodes={ranglisteKnoten}
    />
  );
}
