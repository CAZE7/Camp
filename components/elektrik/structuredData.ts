/**
 * components/elektrik/structuredData.ts — maschinenlesbare Beschreibung der
 * Seite „Elektrik-Planung".
 *
 * Die Bausteine (WebPage, Brotkrumen, Fragenblock, Anwendung) stehen seit der
 * SEO-Erweiterung in `lib/seo/jsonLd.ts` — EINE Stelle für alle Seiten. Dieses
 * Modul setzt daraus nur noch den Graphen DIESER Seite zusammen; die
 * öffentliche Schnittstelle (`buildElektrikPlanungJsonLd`, `serializeJsonLd`)
 * bleibt unverändert, damit die bestehende Prüfung weiter greift.
 *
 * Die Texte kommen aus `electricContent.ts`: Was im Akkordeon sichtbar steht,
 * steht auch in der strukturierten Beschreibung.
 */

import { DEFAULT_PREVIEW_IMAGE } from '@/app/siteMetadata';
import { bildZuSchemaKnoten, freigegebeneBilder } from '@/lib/seo/bildSitemap';
import { pageByPath } from '@/lib/seo/inventory';
import {
  breadcrumbNode,
  faqNode,
  jsonLdGraph,
  pageNodeId,
  serializeJsonLd,
  webApplicationNode,
  webPageNode,
} from '@/lib/seo/jsonLd';
import type { JsonLdGraph } from '@/lib/seo/jsonLd';
import { siteUrl } from '@/lib/site';

import { APPLICATION_FEATURES, ELEKTRIK_FAQ, PAGE_DESCRIPTION, PAGE_H1 } from './electricContent';

export type { JsonLdGraph };
export { serializeJsonLd };

/** Pfad der Seite innerhalb der Auslieferung. */
export const ELEKTRIK_PLANUNG_PATH = '/elektrik-planung/';

/** Baut den Beschreibungsgraphen der Seite aus den Anzeigetexten. */
export function buildElektrikPlanungJsonLd(): JsonLdGraph {
  const pageId = pageNodeId(ELEKTRIK_PLANUNG_PATH, 'webpage');
  const applicationId = pageNodeId(ELEKTRIK_PLANUNG_PATH, 'webapplication');
  const faqId = pageNodeId(ELEKTRIK_PLANUNG_PATH, 'faq');
  const breadcrumbId = pageNodeId(ELEKTRIK_PLANUNG_PATH, 'breadcrumb');
  const page = pageByPath(ELEKTRIK_PLANUNG_PATH);
  const contentRevision = page?.contentRevision;
  const bilder = freigegebeneBilder().filter((bild) => bild.seite === ELEKTRIK_PLANUNG_PATH);
  const bildKnoten = bilder.map((bild) => bildZuSchemaKnoten(bild, siteUrl(bild.pfad)));
  const screenshot =
    bildKnoten.length > 0 ? bildKnoten : siteUrl(page?.ogImage?.path ?? DEFAULT_PREVIEW_IMAGE.path);

  return jsonLdGraph([
    webPageNode({
      path: ELEKTRIK_PLANUNG_PATH,
      name: PAGE_H1,
      description: PAGE_DESCRIPTION,
      ...(contentRevision ? { dateModified: contentRevision } : {}),
      mainEntityId: applicationId,
      hasPartIds: [faqId, breadcrumbId],
      breadcrumbId,
    }),
    breadcrumbNode({
      path: ELEKTRIK_PLANUNG_PATH,
      items: [
        { name: 'Startseite', path: '/' },
        { name: 'Elektrik-Planung', path: ELEKTRIK_PLANUNG_PATH },
      ],
    }),
    webApplicationNode({
      path: ELEKTRIK_PLANUNG_PATH,
      name: PAGE_H1,
      description: PAGE_DESCRIPTION,
      subCategory: 'Elektroplanung',
      browserRequirements: 'HTML5, JavaScript',
      features: APPLICATION_FEATURES,
      pageId,
      ...(contentRevision ? { dateModified: contentRevision } : {}),
      screenshot,
    }),
    faqNode({ path: ELEKTRIK_PLANUNG_PATH, entries: ELEKTRIK_FAQ, pageId }),
  ]);
}
