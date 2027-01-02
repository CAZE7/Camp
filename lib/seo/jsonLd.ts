/**
 * lib/seo/jsonLd.ts — EINE Stelle für die strukturierte Beschreibung.
 *
 * Vorher baute `components/elektrik/structuredData.ts` den Graphen der Seite
 * „Elektrik-Planung" von Hand; jede weitere Seite hätte dieselben Muster
 * (WebPage + Brotkrumen + Fragen) ein zweites Mal geschrieben. Hier stehen die
 * Bausteine, aus denen Seiten ihren Graphen zusammensetzen — die Regeln, die
 * der Prüfer kennt (`checkStructuredData`), gelten damit für alle Seiten
 * gleich.
 *
 * Grundsätze:
 *   - Verweise über `@id`, nicht über wiederholte Adressen.
 *   - Nur Typen, die der sichtbare Inhalt belegt (keine erfundenen Bewertungen;
 *     der benannte Autor stammt aus `SITE_LEGAL` und `/ueber-12v-planer/#autor`).
 *   - Preise sind seit dem Ladebooster-Vergleich auf der Seite sichtbar,
 *     stehen aber bewusst NICHT im Schema: Ein beobachteter Straßenpreis mit
 *     Stand-Datum würde als maschinelle Zusage veralten. Deshalb kein `Offer`,
 *     kein `Review`, kein `aggregateRating` und keine fremde URL als Seitenadresse.
 *     `sameAs` an der Organisation, kuratierte Norm-Herausgeber in
 *     `TechArticle.citation` und kuratierte SPDX-Lizenz-URLs in
 *     `DataCatalog.license` / `Dataset.license` sind die einzigen dokumentierten
 *     Ausnahmen in `json-ld-adresse`.
 *   - Texte kommen aus derselben Quelle wie die Anzeige; sonst beschreibt die
 *     Maschinenfassung etwas anderes als die Seite.
 */

import { ORGANIZATION_SAME_AS, SITE_AUTHOR_PROFILE_PATH, SITE_NAME, siteNodeId, siteUrl } from '@/lib/site';
import { SITE_LEGAL, isPlaceholderText, type SiteLegal } from '@/lib/siteLegal';

import { normalizeContentRevision } from './contentRevision';
import { DATA_CATALOG_LICENSE_URL, DATA_CATALOG_REVISION, DATA_SCHEMA_VERSION } from './datasetMeta';
import { LLMS_DATA_DATASETS } from './llms';
import type { NormEntry } from './normCatalog';
import { DEFAULT_ACTION_PLATFORMS, type WebApplicationPotentialActionInput } from './toolDeepLinks';
import { topicOf, type Topic } from './topics';
import type { FaqEntry, StructuredDataType } from './types';

export type { WebApplicationPotentialActionInput };

export type JsonLdNode = Record<string, unknown>;

export type JsonLdGraph = {
  '@context': 'https://schema.org';
  '@graph': JsonLdNode[];
};

/** Kennung eines Seitenknotens (`…/pfad/#webpage`). */
export const pageNodeId = (path: string, fragment: string): string => `${siteUrl(path)}#${fragment}`;

/** Setzt einen Graphen aus Knoten zusammen. */
export function jsonLdGraph(nodes: readonly JsonLdNode[]): JsonLdGraph {
  return { '@context': 'https://schema.org', '@graph': [...nodes] };
}

/** Verweis auf die Website, die der Wurzel-Layout beschreibt. */
export const websiteRef = (): { '@id': string } => ({ '@id': siteNodeId('website') });

/** Verweis auf die Organisation, die der Wurzel-Layout beschreibt. */
export const publisherRef = (): { '@id': string } => ({ '@id': siteNodeId('organization') });

/** Verweis auf den benannten Autor (`Person`), den das Wurzel-Layout beschreibt. */
export const authorRef = (): { '@id': string } => ({ '@id': siteNodeId('author') });

function parsePostalCodeAndCity(
  postalCodeAndCity: string
): { postalCode: string; addressLocality: string } | undefined {
  if (isPlaceholderText(postalCodeAndCity)) return undefined;
  const match = /^\s*(\d{5})\s+(.+?)\s*$/.exec(postalCodeAndCity);
  if (!match) return undefined;
  return { postalCode: match[1]!, addressLocality: match[2]! };
}

/**
 * Beschreibung der Organisation (`#organization`) im Wurzel-Graphen.
 *
 * Alle Kontakt-, Orts- und Redaktionsangaben stammen ausschließlich aus
 * `SITE_LEGAL` (`lib/siteLegal.ts`) und `/ueber-12v-planer/` (`#methodik`,
 * `#kontakt`). Die Straßenanschrift wird bewusst NICHT site-weit emittiert
 * (nur Ortsebene), und Platzhalterwerte in `SITE_LEGAL` unterdrücken
 * `email`, `contactPoint` und `address`.
 */
export function organizationNode(input?: { legal?: SiteLegal; basePath?: string }): JsonLdNode {
  const legal = input?.legal ?? SITE_LEGAL;
  const basePath = input?.basePath;
  const trimmedEmail = legal.email.trim();
  const hasEmail = !isPlaceholderText(legal.email) && trimmedEmail.length > 0;
  const cityAddress = parsePostalCodeAndCity(legal.postalCodeAndCity);

  return {
    '@type': 'Organization',
    '@id': siteNodeId('organization', basePath),
    name: SITE_NAME,
    // Varianten der Marke/Domain sowie frühere Bezeichnung (Namensbrücke für Suchmaschinen).
    alternateName: ['12v-planer.de', '12V Planer', 'Elektroplaner Camper', 'elektroplaner-camper.de'],
    description:
      'Werkstatt und Planungswerkzeuge für den Camper-Ausbau: 12-V-, 24-V-, 48-V- und 230-V-Schaltplan nach DIN-VDE-Modellen inkl. Wechselrichter, Kombi-Wechselrichter/Ladegerät und automatischer Netzvorrangschaltung (ATS), Kabelquerschnitt, Batterie- und Solarauslegung, Dachbelegung und Heizlast.',
    url: siteUrl('/', basePath),
    founder: { '@id': siteNodeId('author', basePath) },
    knowsLanguage: 'de',
    knowsAbout: [
      'Camper-Elektrik 12 V, 24 V, 48 V und 230 V',
      'Wechselrichter, Kombi-Wechselrichter/Ladegerät und automatische Netzvorrangschaltung (ATS)',
      'DIN VDE 0100-721',
      'DIN VDE 0298-4',
      'Kabelquerschnitt- und Spannungsfallberechnung',
      'LiFePO4- und AGM-Batterieauslegung',
      'Solaranlagen und MPPT-Laderegler für Wohnmobile',
      'Camper-Heizlast und Dämmung',
      'Wohnmobil-Dachplanung und Selbstausbau',
    ],
    areaServed: [
      { '@type': 'Country', name: 'Deutschland' },
      { '@type': 'Country', name: 'Österreich' },
      { '@type': 'Country', name: 'Schweiz' },
    ],
    sameAs: [...ORGANIZATION_SAME_AS],
    publishingPrinciples: siteUrl('/ueber-12v-planer/#methodik', basePath),
    correctionsPolicy: siteUrl('/ueber-12v-planer/#kontakt', basePath),
    ...(hasEmail
      ? {
          email: trimmedEmail,
          contactPoint: {
            '@type': 'ContactPoint',
            contactType: 'editorial',
            email: trimmedEmail,
            url: siteUrl('/impressum/', basePath),
            availableLanguage: 'de',
          },
        }
      : {}),
    ...(cityAddress
      ? {
          address: {
            '@type': 'PostalAddress',
            postalCode: cityAddress.postalCode,
            addressLocality: cityAddress.addressLocality,
            addressCountry: 'DE',
          },
        }
      : {}),
    logo: {
      '@type': 'ImageObject',
      url: siteUrl('/og/12v-planer-mark.png', basePath),
      width: 512,
      height: 512,
    },
  };
}

/**
 * Beschreibung des benannten Autors (`#author`) im Wurzel-Graphen.
 *
 * Rolle, Kurzbeschreibung und Themenfelder entsprechen den veröffentlichten
 * Angaben unter `/ueber-12v-planer/#autor` und `SITE_LEGAL.providerName`.
 */
export function personNode(input?: { legal?: SiteLegal; basePath?: string }): JsonLdNode {
  const legal = input?.legal ?? SITE_LEGAL;
  const basePath = input?.basePath;

  return {
    '@type': 'Person',
    '@id': siteNodeId('author', basePath),
    name: legal.providerName,
    url: siteUrl(SITE_AUTHOR_PROFILE_PATH, basePath),
    jobTitle: 'Selbstausbauer und Betreiber von 12v-planer.de',
    description:
      'Selbstausbauer und Betreiber von 12v-planer.de; nach dem gemeinsamen Ausbau eines VW T6 mit seinem Vater baut er aktuell einen Mercedes Sprinter aus – mit 12-V-System, LiFePO4, Ladebooster und Solaranlage.',
    knowsLanguage: 'de',
    knowsAbout: [
      'Camper-Selbstausbau',
      '12-V-Camper-Elektrik',
      'Kabelquerschnitt',
      'LiFePO4-Batterien',
      'Ladebooster',
      'Camper-Solaranlagen',
    ],
    worksFor: { '@id': siteNodeId('organization', basePath) },
  };
}

/**
 * Beschreibung einer Seite. `mainEntity` ist das, was der Nutzer auf dieser
 * Seite eigentlich vorhat (Rechner, Anwendung oder Sammlungsliste). `hasPartIds`
 * darf nach Schema.org ausschließlich `CreativeWork`-Untertypen referenzieren
 * (z. B. `WebApplication`, `TechArticle`, `HowTo`, `FAQPage`) — niemals
 * `BreadcrumbList` (gehört in `breadcrumbId` / `WebPage.breadcrumb`) oder
 * `ItemList` (gehört auf Übersichtsseiten in `mainEntityId` / `WebPage.mainEntity`).
 */
export function webPageNode(input: {
  path: string;
  name: string;
  description: string;
  mainEntityId?: string;
  hasPartIds?: readonly string[];
  breadcrumbId?: string;
  /**
   * Verschachtelte `ImageObject`-Knoten aus `lib/seo/bildSitemap.ts`. Bewusst
   * KEINE eigenen Top-Level-Knoten: Das Gate `json-ld-inventar` erwartet je
   * angekündigtem Typ genau einen Knoten, und eine Seite kann mehrere Bilder
   * haben. Die verschachtelte Form kann außerdem nicht etwas behaupten, das
   * die sichtbare Seite nicht zeigt.
   */
  images?: readonly JsonLdNode[];
  /** `CollectionPage` für Übersichten, sonst `WebPage`. */
  type?: Extract<StructuredDataType, 'WebPage' | 'CollectionPage'>;
  /** Redaktioneller Stand (`YYYY-MM` oder `YYYY-MM-DD`), normiert auf `YYYY-MM-DD`. */
  dateModified?: string;
}): JsonLdNode {
  const url = siteUrl(input.path);
  const node: JsonLdNode = {
    '@type': input.type ?? 'WebPage',
    '@id': pageNodeId(input.path, 'webpage'),
    url,
    name: input.name,
    description: input.description,
    inLanguage: 'de-DE',
    isPartOf: websiteRef(),
    publisher: publisherRef(),
  };
  if (input.dateModified) node['dateModified'] = normalizeContentRevision(input.dateModified);
  if (input.mainEntityId) node['mainEntity'] = { '@id': input.mainEntityId };
  if (input.hasPartIds && input.hasPartIds.length > 0) {
    node['hasPart'] = input.hasPartIds.map((id) => ({ '@id': id }));
  }
  if (input.breadcrumbId) node['breadcrumb'] = { '@id': input.breadcrumbId };
  if (input.images && input.images.length > 0) node['image'] = [...input.images];
  return node;
}

/**
 * Rangliste der Vergleichsseite. Bewusst EIN ItemList-Knoten mit verschachtelten
 * Product-Einträgen statt neun Top-Level-Knoten: Das Gate `json-ld-inventar`
 * erwartet je angekündigtem Typ genau einen Knoten.
 *
 * Keine Preise, keine Bewertungen, keine fremden Adressen: Ein beobachteter
 * Straßenpreis mit Stand-Datum würde als maschinelle Zusage veralten, und
 * `json-ld-adresse` meldet jede fremde Origin als Fehler. Die `@id`s zeigen
 * auf Anker derselben Seite — dadurch kann die Maschinenfassung nicht etwas
 * behaupten, das die sichtbare Rangliste nicht zeigt.
 */
export function itemListNode(input: {
  path: string;
  name: string;
  items: readonly {
    id: string;
    anchorId?: string;
    name: string;
    brand: string;
    klasse: string;
    attribute: readonly { label: string; wert: string }[];
  }[];
}): JsonLdNode {
  return {
    '@type': 'ItemList',
    '@id': pageNodeId(input.path, 'itemlist'),
    name: input.name,
    numberOfItems: input.items.length,
    itemListElement: input.items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: {
        '@type': 'Product',
        '@id': pageNodeId(input.path, item.anchorId ?? `product-${item.id}`),
        name: item.name,
        brand: { '@type': 'Brand', name: item.brand },
        category: `Ladebooster ${item.klasse}`,
        additionalProperty: item.attribute.map((attribut) => ({
          '@type': 'PropertyValue',
          name: attribut.label,
          value: attribut.wert,
        })),
      },
    })),
  };
}

/**
 * Übersichtsliste ohne Produktknoten. Die Einträge sind Seiten derselben
 * Auslieferung; fremde Adressen würde das Gate `json-ld-adresse` ablehnen.
 */
export function collectionItemListNode(input: {
  path: string;
  name: string;
  items: readonly { name: string; path: string }[];
}): JsonLdNode {
  return {
    '@type': 'ItemList',
    '@id': pageNodeId(input.path, 'itemlist'),
    name: input.name,
    numberOfItems: input.items.length,
    itemListElement: input.items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      url: siteUrl(item.path),
    })),
  };
}

/** Ein Eintrag der Brotkrumenspur: Anzeigename und Ziel. */
export type BreadcrumbItem = { name: string; path: string };

/**
 * Brotkrumenspur als `BreadcrumbList`. Der letzte Eintrag IST die Seite —
 * er trägt dieselbe Adresse wie der Canonical-Verweis, damit Struktur und
 * sichtbare Navigation nicht auseinanderlaufen können.
 */
export function breadcrumbNode(input: { path: string; items: readonly BreadcrumbItem[] }): JsonLdNode {
  return {
    '@type': 'BreadcrumbList',
    '@id': pageNodeId(input.path, 'breadcrumb'),
    name: `Navigationspfad: ${input.items.map((item) => item.name).join(' › ')}`,
    itemListElement: input.items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: siteUrl(item.path),
    })),
  };
}

/**
 * Fragenblock als `FAQPage`. Es werden ausschließlich Fragen aufgenommen, die
 * auf der Seite sichtbar beantwortet sind — die Texte sind dieselben
 * Zeichenketten wie im Akkordeon.
 */
export function faqNode(input: { path: string; entries: readonly FaqEntry[]; pageId?: string }): JsonLdNode {
  const id = pageNodeId(input.path, 'faq');
  const node: JsonLdNode = {
    '@type': 'FAQPage',
    '@id': id,
    inLanguage: 'de-DE',
    isPartOf: { '@id': input.pageId ?? pageNodeId(input.path, 'webpage') },
    mainEntity: input.entries.map((entry) => ({
      '@type': 'Question',
      name: entry.question,
      acceptedAnswer: { '@type': 'Answer', text: entry.answer },
    })),
  };
  return node;
}

/** Verweis auf eine erstparteiliche Hilfeseite oder Spezifikation einer `WebApplication`. */
export type SoftwareHelpReference = {
  name: string;
  path: string;
};

/** Standard-Hilfeverweise aller 12V-Planer-Werkzeuge (`softwareHelp`). */
export const DEFAULT_SOFTWARE_HELP: readonly SoftwareHelpReference[] = [
  { name: `${SITE_NAME} Methodik, Rechenwege und Grenzen`, path: '/ueber-12v-planer/#methodik' },
  { name: `${SITE_NAME} Rechner-Spezifikationen (JSON)`, path: '/data/capabilities.json' },
];

/**
 * Beschreibung eines Rechenwerkzeugs. `offers` mit Preis 0 ist belegt: Die
 * Rechner sind ohne Anmeldung und ohne Bezahlung nutzbar (kein
 * Fantasie-Preis, sondern der tatsächliche Zugang).
 */
export function webApplicationNode(input: {
  path: string;
  name: string;
  description: string;
  subCategory?: string;
  features?: readonly string[];
  browserRequirements?: string;
  pageId?: string;
  /** Redaktioneller Stand (`YYYY-MM` oder `YYYY-MM-DD`), normiert auf `YYYY-MM-DD`. */
  dateModified?: string;
  /** Vorschaubild(er) als absolute URL derselben Origin oder als `ImageObject`-Knoten. */
  screenshot?: string | readonly JsonLdNode[];
  potentialAction?: WebApplicationPotentialActionInput;
  /** Version der Anwendungs-/Datenspezifikation (Standard: `DATA_SCHEMA_VERSION`). */
  softwareVersion?: string;
  /** Erstparteiliche Hilfeverweise (Standard: `/ueber-12v-planer/#methodik` und `/data/capabilities.json`). */
  softwareHelp?: readonly SoftwareHelpReference[];
}): JsonLdNode {
  const url = siteUrl(input.path);
  const screenshot =
    typeof input.screenshot === 'string'
      ? input.screenshot.trim() || undefined
      : input.screenshot && input.screenshot.length > 0
        ? [...input.screenshot]
        : undefined;
  const potentialAction = input.potentialAction
    ? {
        '@type': 'UseAction',
        ...(input.potentialAction.name ? { name: input.potentialAction.name } : {}),
        target: {
          '@type': 'EntryPoint',
          urlTemplate: input.potentialAction.urlTemplate,
          httpMethod: input.potentialAction.httpMethod ?? 'GET',
          actionPlatform: [...(input.potentialAction.actionPlatform ?? DEFAULT_ACTION_PLATFORMS)],
        },
      }
    : undefined;
  const softwareVersion = input.softwareVersion?.trim() || DATA_SCHEMA_VERSION;
  const helpRefs =
    input.softwareHelp && input.softwareHelp.length > 0 ? input.softwareHelp : DEFAULT_SOFTWARE_HELP;
  const softwareHelp = helpRefs.map((ref) => ({
    '@type': 'CreativeWork',
    name: ref.name,
    url: siteUrl(ref.path),
  }));
  return {
    '@type': 'WebApplication',
    '@id': pageNodeId(input.path, 'webapplication'),
    url,
    name: input.name,
    description: input.description,
    applicationCategory: 'UtilityApplication',
    ...(input.subCategory ? { applicationSubCategory: input.subCategory } : {}),
    operatingSystem: 'All',
    ...(input.browserRequirements ? { browserRequirements: input.browserRequirements } : {}),
    softwareVersion,
    softwareHelp,
    inLanguage: 'de-DE',
    mainEntityOfPage: { '@id': input.pageId ?? pageNodeId(input.path, 'webpage') },
    isPartOf: websiteRef(),
    author: authorRef(),
    publisher: publisherRef(),
    ...(input.dateModified ? { dateModified: normalizeContentRevision(input.dateModified) } : {}),
    ...(screenshot ? { screenshot } : {}),
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
    ...(input.features && input.features.length > 0 ? { featureList: [...input.features] } : {}),
    ...(potentialAction ? { potentialAction } : {}),
  };
}

/** Baut die übergeordnete Taxonomie-Ebene eines Themas als `DefinedTermSet` auf `SITE_ORIGIN`. */
function topicTermSetNode(topic: Topic): JsonLdNode {
  const parent = topic.parent ? topicOf(topic.parent) : undefined;
  return {
    '@type': 'DefinedTermSet',
    '@id': siteNodeId(`topic-set-${topic.id}`),
    name: topic.label,
    description: topic.summary,
    ...(topic.path ? { url: siteUrl(topic.path) } : {}),
    ...(parent ? { isPartOf: topicTermSetNode(parent) } : {}),
  };
}

/**
 * Baut einen strukturierten Erstpartei-Themenknoten (`DefinedTerm`) aus `lib/seo/topics.ts`
 * inklusive optionaler Ziel-URL und verknüpfter Eltern-Taxonomie (`inDefinedTermSet`).
 */
export function topicAboutNode(topic: Topic): JsonLdNode {
  const parent = topic.parent ? topicOf(topic.parent) : undefined;
  return {
    '@type': 'DefinedTerm',
    '@id': siteNodeId(`topic-${topic.id}`),
    name: topic.label,
    description: topic.summary,
    ...(topic.path ? { url: siteUrl(topic.path) } : {}),
    ...(parent ? { inDefinedTermSet: topicTermSetNode(parent) } : {}),
  };
}

/**
 * Technischer Fachbeitrag als `TechArticle`. Als Autor wird der benannte
 * Betreiber aus `SITE_LEGAL` (`/ueber-12v-planer/#autor`) über `authorRef()`
 * referenziert, als Herausgeber weiterhin die Organisation; `datePublished`
 * und `dateModified` spiegeln den normierten redaktionellen Stand, `image`
 * verweist auf freigegebene Seitenbilder oder das Vorschaubild derselben Origin
 * und `citation` listet die verlinkten Primärnormen aus `lib/seo/normCatalog.ts`.
 */
export function techArticleNode(input: {
  path: string;
  headline: string;
  description: string;
  about?: Topic | string;
  pageId?: string;
  /** Redaktioneller Erst-/Veröffentlichungsstand (`YYYY-MM` oder `YYYY-MM-DD`), normiert auf `YYYY-MM-DD`. */
  datePublished?: string;
  /** Redaktioneller Stand (`YYYY-MM` oder `YYYY-MM-DD`), normiert auf `YYYY-MM-DD`. */
  dateModified?: string;
  /** Seitenbild(er) als absolute URL derselben Origin oder als `ImageObject`-Knoten. */
  image?: string | readonly JsonLdNode[];
  /** Zitierte Primärnormen aus `lib/seo/normCatalog.ts`. */
  citations?: readonly NormEntry[];
}): JsonLdNode {
  const url = siteUrl(input.path);
  const image =
    typeof input.image === 'string'
      ? input.image.trim() || undefined
      : input.image && input.image.length > 0
        ? [...input.image]
        : undefined;
  const about =
    input.about === undefined
      ? undefined
      : typeof input.about === 'string'
        ? input.about
        : topicAboutNode(input.about);
  const citation =
    input.citations && input.citations.length > 0
      ? input.citations.map((norm) => ({
          '@type': 'CreativeWork',
          name: norm.code,
          url: norm.url,
          publisher: { '@type': 'Organization', name: norm.publisher },
        }))
      : undefined;
  return {
    '@type': 'TechArticle',
    '@id': pageNodeId(input.path, 'article'),
    url,
    headline: input.headline,
    name: input.headline,
    description: input.description,
    inLanguage: 'de-DE',
    mainEntityOfPage: { '@id': input.pageId ?? pageNodeId(input.path, 'webpage') },
    isPartOf: websiteRef(),
    author: authorRef(),
    publisher: publisherRef(),
    ...(input.datePublished ? { datePublished: normalizeContentRevision(input.datePublished) } : {}),
    ...(input.dateModified ? { dateModified: normalizeContentRevision(input.dateModified) } : {}),
    ...(image ? { image } : {}),
    ...(about ? { about } : {}),
    ...(citation ? { citation } : {}),
  };
}

/** Ein sichtbarer Schritt einer Schritt-für-Schritt-Anleitung (`HowToStep`). */
export type HowToStep = {
  name: string;
  text: string;
  url?: string;
};

/**
 * Schritt-für-Schritt-Anleitung als `HowTo`. Die Schritte müssen aus demselben
 * Datenarray stammen, das die sichtbaren Schritte der Seite rendert.
 */
export function howToNode(input: {
  path: string;
  name: string;
  description: string;
  steps: readonly HowToStep[];
  pageId?: string;
  /** Redaktioneller Stand (`YYYY-MM` oder `YYYY-MM-DD`), normiert auf `YYYY-MM-DD`. */
  dateModified?: string;
}): JsonLdNode {
  const url = siteUrl(input.path);
  return {
    '@type': 'HowTo',
    '@id': pageNodeId(input.path, 'howto'),
    url,
    name: input.name,
    description: input.description,
    inLanguage: 'de-DE',
    mainEntityOfPage: { '@id': input.pageId ?? pageNodeId(input.path, 'webpage') },
    author: authorRef(),
    publisher: publisherRef(),
    ...(input.dateModified ? { dateModified: normalizeContentRevision(input.dateModified) } : {}),
    step: input.steps.map((step, index) => ({
      '@type': 'HowToStep',
      position: index + 1,
      name: step.name,
      text: step.text,
      ...(step.url ? { url: step.url } : {}),
    })),
  };
}

/** Ein Eintrag für den maschinenlesbaren Datenkatalog (`DataCatalog`). */
export type DataCatalogDatasetEntry = {
  file: string;
  label: string;
  description: string;
  variableMeasured?: readonly string[];
  measurementTechnique?: string;
  keywords?: readonly string[];
};

/**
 * Maschinenlesbarer Datenkatalog als ein einzelner Top-Level-`DataCatalog`-Knoten
 * mit verschachtelten `Dataset`- und `DataDownload`-Einträgen.
 *
 * Bewusst EIN `DataCatalog`-Knoten statt zehn Top-Level-`Dataset`-Knoten:
 * Das Gate `json-ld-inventar` bleibt bei einem Knoten pro Typ, und alle
 * Adressen liegen auf `SITE_ORIGIN` (`json-ld-adresse`).
 */
export function dataCatalogNode(input?: {
  datasets?: readonly DataCatalogDatasetEntry[];
  basePath?: string;
}): JsonLdNode {
  const datasets = input?.datasets ?? LLMS_DATA_DATASETS;
  const basePath = input?.basePath;
  const catalogId = siteNodeId('datacatalog', basePath);
  const datasetDateModified = normalizeContentRevision(DATA_CATALOG_REVISION);
  const datasetPaths = datasets.map((entry) => `/data/${entry.file}`).join(', ');
  const description =
    datasets.length > 0
      ? `Maschinenlesbare JSON-Referenzdatensätze (${datasets.length} Dateien) für Camper-Elektrik (DIN VDE 0298-4), Batterie-, Solar-, Wechselrichter-, Heizlast- und Ladebooster-Daten, elektrische Prüfregeln, Wasser-Prüfregeln, Hardware-Presets, EBL-Umrüstungs-Katalog sowie kanonische Schaltplan-Vorlagen: ${datasetPaths}.`
      : 'Maschinenlesbare JSON-Referenzdatensätze für den Camper-Ausbau.';

  return {
    '@type': 'DataCatalog',
    '@id': catalogId,
    name: `${SITE_NAME} Referenzdatensätze (JSON)`,
    description,
    url: siteUrl('/data/capabilities.json', basePath),
    inLanguage: 'de-DE',
    license: DATA_CATALOG_LICENSE_URL,
    isPartOf: { '@id': siteNodeId('website', basePath) },
    publisher: { '@id': siteNodeId('organization', basePath) },
    dataset: datasets.map((entry) => {
      const id = entry.file.replace(/\.json$/i, '');
      const url = siteUrl(`/data/${entry.file}`, basePath);
      return {
        '@type': 'Dataset',
        '@id': siteNodeId(`dataset-${id}`, basePath),
        name: entry.label,
        description: entry.description,
        url,
        inLanguage: 'de-DE',
        license: DATA_CATALOG_LICENSE_URL,
        version: DATA_SCHEMA_VERSION,
        dateModified: datasetDateModified,
        isAccessibleForFree: true,
        includedInDataCatalog: { '@id': catalogId },
        ...(entry.variableMeasured && entry.variableMeasured.length > 0
          ? { variableMeasured: [...entry.variableMeasured] }
          : {}),
        ...(entry.measurementTechnique ? { measurementTechnique: entry.measurementTechnique } : {}),
        ...(entry.keywords && entry.keywords.length > 0 ? { keywords: [...entry.keywords] } : {}),
        creator: { '@id': siteNodeId('organization', basePath) },
        distribution: {
          '@type': 'DataDownload',
          encodingFormat: 'application/json',
          contentUrl: url,
        },
      };
    }),
  };
}

/**
 * Serialisiert den Graphen für die Einbettung in ein `<script>`-Element.
 *
 * `<` wird als `\u003c` ausgegeben: Eine Zeichenfolge wie `</script>` in einem
 * Textfeld würde das Skriptelement sonst vorzeitig beenden. Die Ersetzung ist
 * für JSON-Werkzeuge bedeutungsgleich.
 */
export function serializeJsonLd(graph: JsonLdGraph): string {
  return JSON.stringify(graph).replaceAll('<', '\\u003c');
}
