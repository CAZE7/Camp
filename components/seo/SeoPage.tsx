import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

import { FaqAkkordeon } from '@/components/elektrik/FaqAkkordeon';
import { PageShell } from '@/components/brand/PageShell';
import { buttonVariants } from '@/components/ui/button';
import {
  breadcrumbNode,
  collectionItemListNode,
  faqNode,
  jsonLdGraph,
  pageNodeId,
  serializeJsonLd,
  techArticleNode,
  webApplicationNode,
  webPageNode,
  type JsonLdNode,
} from '@/lib/seo/jsonLd';
import { pageByPath, webApplicationForCalculator } from '@/lib/seo/inventory';
import { collectPageNormCitations, resolveNormCitations } from '@/lib/seo/normCatalog';
import { pinCardsForPath } from '@/lib/seo/pinCards';
import { structuredDataImagesForPage } from '@/lib/seo/previewImages';
import { potentialActionInputForTool, toolDeepLinkByPath } from '@/lib/seo/toolDeepLinks';
import { topicOf } from '@/lib/seo/topics';
import type { CalculatorId, ContentSection, SeoPageContent } from '@/lib/seo/types';
import { SITE_LEGAL } from '@/lib/siteLegal';

import { breadcrumbsFor } from './breadcrumbsFor';
import { InlineLink } from './InlineLink';
import { PinPreviewSection } from './PinPreviewSection';
import { ResponsiveTableFrame } from './ResponsiveTableFrame';
import { RichText } from './RichText';

/**
 * components/seo/SeoPage.tsx — das Gerüst jeder inhaltsgetriebenen Seite.
 *
 * Warum zentral und nicht je Seite: Eine SEO-Seite hat immer dieselben Teile
 * (Brotkrumen, eine Hauptüberschrift, Abschnitte, Fragen, Quellen, Annahmen,
 * Grenzen, verwandte Themen, Weg in den Planer). Wären sie je Seite
 * geschrieben, würde die Prüfung an jeder Kopie neu ansetzen und die
 * strukturierte Beschreibung bei jeder Änderung abweichen.
 *
 * Der Inhalt kommt aus `lib/seo/content/` — hier steht nur, WIE er erscheint.
 */

/** Beschreibung dieser Seite als `@graph` — Texte aus derselben Quelle wie die Anzeige. */
export function jsonLdFor(page: SeoPageContent, extraNodes: readonly JsonLdNode[] = []) {
  const breadcrumb = breadcrumbsFor(page);
  const pageId = pageNodeId(page.path, 'webpage');
  const hasCalculator = page.sections.some((section) => section.calculator !== undefined);
  const calculatorId = page.sections.find((section) => section.calculator)?.calculator;

  const faqEntries = page.faq ?? [];
  const collection = page.collection ?? [];
  const isCollection = collection.length > 0;
  const itemListEntries = isCollection ? collection : (page.itemList ?? []);
  const itemListId = itemListEntries.length > 0 ? pageNodeId(page.path, 'itemlist') : undefined;
  const articleId = isCollection ? undefined : pageNodeId(page.path, 'article');
  const topic = topicOf(page.topicId);
  const appCapabilities = calculatorId
    ? (pageByPath(page.path)?.webApplication ?? webApplicationForCalculator(calculatorId))
    : undefined;
  const deepLink = toolDeepLinkByPath(page.path);
  const { webPageImages, media: articleImage } = structuredDataImagesForPage(page);
  const articleCitations = collectPageNormCitations(page.sources);

  const hasExtraWebApplication = extraNodes.some((node) => node['@type'] === 'WebApplication');
  const hasWebApplication = hasCalculator || hasExtraWebApplication;
  const applicationId = hasWebApplication ? pageNodeId(page.path, 'webapplication') : undefined;

  return jsonLdGraph([
    webPageNode({
      path: page.path,
      name: page.h1,
      description: page.description,
      dateModified: page.contentRevision,
      breadcrumbId: pageNodeId(page.path, 'breadcrumb'),
      type: isCollection ? 'CollectionPage' : 'WebPage',
      mainEntityId: isCollection ? itemListId : (applicationId ?? articleId),
      images: webPageImages,
      hasPartIds: [
        ...(applicationId ? [applicationId] : []),
        ...(articleId ? [articleId] : []),
        ...(faqEntries.length > 0 ? [pageNodeId(page.path, 'faq')] : []),
        pageNodeId(page.path, 'breadcrumb'),
        ...(itemListId || extraNodes.some((node) => node['@type'] === 'ItemList')
          ? [pageNodeId(page.path, 'itemlist')]
          : []),
      ],
    }),
    breadcrumbNode({ path: page.path, items: breadcrumb }),
    ...(articleId
      ? [
          techArticleNode({
            path: page.path,
            headline: page.h1,
            description: page.description,
            datePublished: page.contentRevision,
            dateModified: page.contentRevision,
            image: articleImage,
            about: topic,
            pageId,
            ...(articleCitations.length > 0 ? { citations: articleCitations } : {}),
          }),
        ]
      : []),
    ...(hasCalculator && calculatorId
      ? [
          webApplicationNode({
            path: page.path,
            name: page.h1,
            description: page.description,
            subCategory:
              calculatorId === 'batteriekapazitaet'
                ? 'Batterieauslegung'
                : calculatorId === 'solaranlage'
                  ? 'Solarauslegung'
                  : calculatorId === 'spannungsabfall'
                    ? 'Spannungsfall'
                    : calculatorId === 'wechselrichter'
                      ? 'Wechselrichterauslegung'
                      : calculatorId === 'ladebooster'
                        ? 'Ladestromauslegung'
                        : 'Leitungsbemessung',
            pageId,
            dateModified: page.contentRevision,
            screenshot: articleImage,
            ...(appCapabilities
              ? {
                  features: appCapabilities.features,
                  browserRequirements: appCapabilities.browserRequirements,
                }
              : {}),
            ...(deepLink ? { potentialAction: potentialActionInputForTool(deepLink) } : {}),
          }),
        ]
      : []),
    ...(faqEntries.length > 0 ? [faqNode({ path: page.path, entries: faqEntries, pageId })] : []),
    ...(itemListId
      ? [collectionItemListNode({ path: page.path, name: page.h1, items: itemListEntries })]
      : []),
    ...extraNodes,
  ]);
}

export function SeoPage({
  page,
  children,
  afterHeader,
  extraJsonLdNodes,
  calculatorSlots,
}: {
  page: SeoPageContent;
  /** Zusätzlicher Inhalt zwischen Abschnitten und Fragen (z. B. Themenverzeichnis). */
  children?: React.ReactNode;
  /**
   * Inhalt direkt unter der Kopfzeile (Überschrift und Einleitung) und VOR den
   * Abschnitten — gedacht für den Schnellzugriff auf die Einzelrechner
   * (`RechnerLeiste`) und für die Scan-Schicht einer Vergleichsseite
   * (`LadeboosterVergleich`: Rangliste zuerst, Ratgeber darunter). Bewusst ein
   * eigener Slot und nicht Teil der Abschnitte: Die Reihenfolge „was ist das
   * hier zuerst, was kann ich hier rechnen bzw. vergleichen" ist eine Layout-,
   * keine Inhaltsentscheidung. `children` bleibt der Platz für Nachträge HINTER
   * den Abschnitten.
   */
  afterHeader?: React.ReactNode;
  /** Seitenspezifische Knoten (z. B. die Rangliste des Ladebooster-Vergleichs). */
  extraJsonLdNodes?: readonly JsonLdNode[];
  /**
   * Routenspezifische Rechner-Slots für Abschnitte mit `section.calculator`.
   * Bewusst injiziert statt statisch importiert, damit rechnerfreie Seiten
   * keine Rechner-Client-Bundles oder Berechnungsmodule mitladen.
   */
  calculatorSlots?: Partial<Record<CalculatorId, React.ReactNode>>;
}) {
  const breadcrumb = breadcrumbsFor(page);
  const topic = topicOf(page.topicId);
  const pinCards = pinCardsForPath(page.path);
  const experienceLabels = resolveExperienceCalloutLabels(page.sections);
  const isRechnerPage = page.path.startsWith('/rechner/');

  // Jede inhaltsgetriebene Seite teilt das Gerüst (PageShell): Kopf,
  // Brotkrumen unter dem Kopf, Lesespalte an derselben Kante, Fuß.
  return (
    <PageShell variant="article" breadcrumbs={breadcrumb}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLdFor(page, extraJsonLdNodes)) }}
      />
      <div className="container-page space-y-14">
        {/* Kopf mit Einordnung: Thema, eine H1, die Einleitung darunter. Ab
            Desktop steht rechts ein kompaktes Kapitelverzeichnis am Rand,
            damit keine leere Spalte entsteht; auf 375 px bleibt der Einstieg
            kompakt oberhalb der Falz. */}
        <header
          className={
            page.sections.length >= 3
              ? 'grid gap-6 border-b border-rule pb-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(15rem,0.7fr)] lg:items-start lg:gap-10'
              : 'prose-measure border-b border-rule pb-6'
          }
        >
          <div className="prose-measure">
            <p className="kicker">{topic.label}</p>
            <h1 className="h1 mt-4">{page.h1}</h1>
            <p className="mt-5 text-md leading-relaxed text-ink-soft md:text-lg">
              <RichText text={page.lead} />
            </p>
            {isRechnerPage && (
              <p className="caption-xs mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-soft">
                <span>
                  Autor:{' '}
                  <InlineLink href="/ueber-12v-planer/#autor" rel="author">
                    {SITE_LEGAL.providerName}
                  </InlineLink>
                </span>
                <span>
                  Stand: <time dateTime={page.contentRevision}>{page.contentRevision}</time>
                </span>
              </p>
            )}
          </div>
          {page.sections.length >= 3 && (
            <nav aria-label="Inhaltsverzeichnis" className="hidden border-l border-rule pl-6 lg:block">
              <p className="panel-title">Auf dieser Seite</p>
              <ol className="mt-2.5 divide-y divide-rule border-t border-rule text-sm">
                {page.sections.slice(0, 6).map((section) => (
                  <li key={section.id}>
                    <a
                      href={`#${section.id}`}
                      className="block py-2 text-ink-soft transition-colors hover:text-ink"
                    >
                      {section.heading}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          )}
        </header>

        {afterHeader}

        {page.sections.map((section, index) => (
          <Section
            key={section.id}
            section={section}
            pagePath={page.path}
            calculatorSlots={calculatorSlots}
            experienceLabel={experienceLabels[index]}
          />
        ))}

        {children}

        {(page.faq?.length ?? 0) > 0 && (
          <section aria-labelledby="faq-titel" className="scroll-mt-20">
            <h2 id="faq-titel" className="h2 border-b border-rule pb-3">
              Häufige Fragen
            </h2>
            <div className="mt-5 max-w-3xl">
              <FaqAkkordeon entries={page.faq ?? []} />
            </div>
          </section>
        )}

        {pinCards.length > 0 && <PinPreviewSection pins={pinCards} />}

        <TrustBlock page={page} />

        <section aria-labelledby="weiter-titel">
          <h2 id="weiter-titel" className="h2 border-b border-rule pb-3">
            Weiter im Thema
          </h2>
          {(() => {
            const relatedCount = page.related.length;
            const useThreeCols = relatedCount >= 3 && relatedCount % 3 === 0;
            const gridClassName =
              relatedCount <= 1
                ? 'mt-4 grid gap-x-8'
                : useThreeCols
                  ? 'mt-4 grid gap-x-8 md:grid-cols-3'
                  : 'mt-4 grid gap-x-8 md:grid-cols-2';
            const itemClassName =
              relatedCount > 1 && !useThreeCols
                ? 'border-t border-rule last:odd:md:col-span-2'
                : 'border-t border-rule';

            return (
              <ul className={gridClassName}>
                {page.related.map((link) => (
                  <li key={link.href} className={itemClassName}>
                    <Link
                      href={link.href}
                      className="group flex h-full flex-col gap-1 py-3.5 transition-colors hover:bg-surface-panel/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
                    >
                      <span className="inline-flex items-center gap-1 text-sm font-semibold text-ink group-hover:text-oxide">
                        <RichText text={link.label} />
                        <ArrowRight
                          className="h-4 w-4 shrink-0 text-copper transition-transform group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </span>
                      {link.description && (
                        <span className="text-sm leading-relaxed text-ink-soft">
                          <RichText text={link.description} />
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            );
          })()}
        </section>

        {/* Eigene Kennung, damit sie nicht mit einer Abschnittsüberschrift
              zusammenfällt, die ebenfalls „planer" heißt (§ Barrierefreiheit:
              doppelte IDs sind ungültig). */}
        <section
          aria-labelledby="weiter-planer-titel"
          className="border-y border-rule bg-bone px-5 py-6 md:px-6"
        >
          <h2 id="weiter-planer-titel" className="panel-title">
            Im Planer weiterrechnen
          </h2>
          <p className="mt-2 max-w-3xl text-md text-ink-soft">
            Der 12V-Planer prüft dieselben Zusammenhänge für die ganze Anlage: Querschnitt, Spannungsfall,
            Sicherung und Energiebilanz je Leitung — und erzeugt daraus die Stückliste. Läuft im Browser, ohne
            Anmeldung.
          </p>
          {/*
              Drei Ziele, in dieser Reihenfolge: die Zeichenanwendung (eigene
              Route `/planer/`, volles Browserfenster), die Wissensseite mit
              Rechner und Normgrundlagen (`/elektrik-planung/`) und der
              Rechner-Überblick. Der mittlere Verweis ist nicht Zierde: Die
              Linkgraph-Prüfung `rechner-ohne-planner-link` verlangt von jeder
              Seite mit eingebettetem Rechner einen kontextuellen Verweis auf
              die 12V-Planer-Wissensseite (PLANNER_PATH in
              `scripts/seo/linkGraph.ts`).
            */}
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href="/planer/" className={buttonVariants({ variant: 'default' })}>
              12V-Planer öffnen
            </Link>
            <Link href="/elektrik-planung/" className={buttonVariants({ variant: 'outline' })}>
              Rechner und Normgrundlagen
            </Link>
            <Link href="/rechner/" className={buttonVariants({ variant: 'outline' })}>
              Alle Rechner ansehen
            </Link>
          </div>
        </section>
      </div>
    </PageShell>
  );
}

/**
 * Vergibt eindeutige Landmark-Namen für alle `experience`-Hinweise einer Seite
 * (WCAG 2.2 SC 1.3.1 / ARIA11, axe `landmark-unique`).
 */
function resolveExperienceCalloutLabels(sections: readonly ContentSection[]): (string | undefined)[] {
  const baseLabels = sections.map((section) => {
    if (section.callout?.tone !== 'experience') return undefined;
    const heading = section.heading.trim();
    return heading ? `Praxiserfahrung: ${heading}` : 'Praxiserfahrung';
  });

  const totalByBase = new Map<string, number>();
  for (const label of baseLabels) {
    if (label !== undefined) {
      totalByBase.set(label, (totalByBase.get(label) ?? 0) + 1);
    }
  }

  const seenByBase = new Map<string, number>();
  const usedLabels = new Set<string>();
  return baseLabels.map((baseLabel) => {
    if (baseLabel === undefined) return undefined;
    if ((totalByBase.get(baseLabel) ?? 0) === 1 && !usedLabels.has(baseLabel)) {
      usedLabels.add(baseLabel);
      return baseLabel;
    }
    let occurrence = (seenByBase.get(baseLabel) ?? 0) + 1;
    let candidate = `${baseLabel} (${occurrence})`;
    while (usedLabels.has(candidate)) {
      occurrence += 1;
      candidate = `${baseLabel} (${occurrence})`;
    }
    seenByBase.set(baseLabel, occurrence);
    usedLabels.add(candidate);
    return candidate;
  });
}

/** Ein Abschnitt: Überschrift, Inhaltsteile in fester Reihenfolge, Verweise. */
function Section({
  section,
  pagePath,
  calculatorSlots,
  experienceLabel,
}: {
  section: ContentSection;
  pagePath: string;
  calculatorSlots?: Partial<Record<CalculatorId, React.ReactNode>>;
  experienceLabel?: string;
}) {
  const headingId = `${section.id}-titel`;
  if (section.table?.rowIds && section.table.rowIds.length !== section.table.rows.length) {
    throw new Error(
      `Tabelle „${section.heading}“: ${section.table.rowIds.length} Sprungmarken für ${section.table.rows.length} Zeilen.`
    );
  }
  const calculatorSlot = section.calculator ? calculatorSlots?.[section.calculator] : undefined;
  if (section.calculator && calculatorSlot == null) {
    throw new Error(
      `Abschnitt „${section.heading}“ auf ${pagePath} verlangt Rechner „${section.calculator}“, aber kein passender Eintrag in calculatorSlots wurde übergeben.`
    );
  }

  return (
    <section id={section.id} aria-labelledby={headingId} className="scroll-mt-20">
      {/* Dieselbe Überschriftenform wie auf den Markenseiten (.h2) statt einer
          eigenen Größe: Eine Abschnittsüberschrift soll überall gleich groß
          sein, damit die Ebene trägt und nicht die Schriftgröße. */}
      <h2 id={headingId} className="h2 border-b border-rule pb-3">
        {section.heading}
      </h2>

      {section.body && (
        <div className="prose-measure mt-3 space-y-3 text-md leading-relaxed text-ink-soft">
          {section.body.map((paragraph, index) => (
            <p key={index}>
              <RichText text={paragraph} />
            </p>
          ))}
        </div>
      )}

      {section.calculator && <div className="mt-5">{calculatorSlot}</div>}

      {section.definitions && (
        <dl className="prose-measure mt-4 space-y-2 text-md">
          {section.definitions.map((entry) => (
            <div key={entry.term} className="border-t border-rule pt-2">
              <dt className="font-medium text-ink">{entry.term}</dt>
              <dd className="text-ink-soft">
                <RichText text={entry.description} />
              </dd>
            </div>
          ))}
        </dl>
      )}

      {section.list &&
        (section.list.ordered ? (
          <ol className="prose-measure mt-3 list-decimal space-y-2 pl-5 text-md text-ink-soft">
            {(section.list.items ?? []).map((item, index) => (
              <li key={index}>
                <RichText text={item} />
              </li>
            ))}
          </ol>
        ) : (
          <ul className="prose-measure mt-3 list-disc space-y-2 pl-5 text-md text-ink-soft">
            {(section.list.items ?? []).map((item, index) => (
              <li key={index}>
                <RichText text={item} />
              </li>
            ))}
          </ul>
        ))}

      {section.anchors && section.anchors.length > 0 && (
        <nav aria-label="Ströme" className="mt-4 flex max-w-3xl flex-wrap gap-x-3 gap-y-1 text-sm">
          {section.anchors.map((anchor) => (
            <a key={anchor.id} href={`#${anchor.id}`} className="underline underline-offset-2 hover:text-ink">
              {anchor.label}
            </a>
          ))}
        </nav>
      )}

      {section.table && (
        <figure className="mt-4 max-w-3xl">
          {/*
            Auf schmalen Geräten ist die Tabelle breiter als der Text und wird
            seitlich scrollbar. Ohne Fokussierbarkeit wäre sie per Tastatur
            nicht erreichbar — genau das meldet die axe-Regel
            `scrollable-region-focusable` (WCAG 2.1.1) und ließ den
            Barrierefreiheitslauf rot werden. Deshalb: eigener Tab-Schritt mit
            sichtbarem Fokusring und einem Namen, der die Tabelle benennt.
            `role="group"` statt eines nackten `<div>`: Ein Element ohne Rolle
            darf kein `aria-label` tragen.
          */}
          <ResponsiveTableFrame
            role="group"
            ariaLabel={`Tabelle: ${section.heading}`}
            caption={section.table.caption}
            captionAs="figcaption"
          >
            <table className="w-full text-base">
              <thead>
                <tr className="border-b border-rule">
                  {section.table.head.map((cell, cellIndex) => (
                    <th
                      key={cell}
                      scope="col"
                      className={
                        cellIndex === 0
                          ? 'sticky left-0 z-1 border-r border-rule bg-bone px-3 py-2 text-left font-medium text-ink md:static md:border-r-0'
                          : 'px-3 py-2 text-left font-medium text-ink'
                      }
                    >
                      {cell}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="text-ink-soft">
                {section.table.rows.map((row, rowIndex) => {
                  const rowId = section.table?.rowIds?.[rowIndex];
                  return (
                    <tr
                      key={rowId ?? rowIndex}
                      id={rowId}
                      className="scroll-mt-20 border-b border-rule last:border-b-0"
                    >
                      {row.map((cell, cellIndex) => {
                        const text = typeof cell === 'string' ? cell : cell.text;
                        const colSpan = typeof cell === 'string' ? undefined : cell.colSpan;
                        const isStickyFirstCol = cellIndex === 0 && !colSpan;
                        return (
                          <td
                            key={cellIndex}
                            colSpan={colSpan}
                            className={
                              colSpan
                                ? 'px-3 py-2 text-ink'
                                : isStickyFirstCol
                                  ? 'sticky left-0 z-1 border-r border-rule bg-bone px-3 py-2 font-mono text-ink tabular-nums md:static md:border-r-0'
                                  : 'px-3 py-2 font-mono tabular-nums'
                            }
                          >
                            {text}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ResponsiveTableFrame>
          {section.table.note && (
            <p className="mt-2 text-base text-ink-soft">
              <RichText text={section.table.note} />
            </p>
          )}
        </figure>
      )}

      {section.formula && (
        <figure className="mt-4 max-w-3xl border border-rule bg-bone px-5 py-4">
          <p className="font-mono text-md text-ink">{section.formula.expression}</p>
          {section.formula.caption && (
            <figcaption className="mt-2 text-base text-ink-soft">
              <RichText text={section.formula.caption} />
            </figcaption>
          )}
        </figure>
      )}

      {section.callout &&
        (section.callout.tone === 'experience' ? (
          <aside
            aria-label={experienceLabel ?? 'Praxiserfahrung'}
            className="warn-card warn-card-info mt-4 max-w-3xl flex-col gap-1 border-l-2 border-l-oxide"
          >
            <p className="kicker">Praxiserfahrung</p>
            <p className="text-md text-ink-soft">
              <RichText text={section.callout.text} />
            </p>
          </aside>
        ) : (
          <div
            className={`mt-4 max-w-3xl ${section.callout.tone === 'warning' ? 'warn-card warn-card-warning' : 'warn-card warn-card-info'}`}
          >
            <p className="text-md">
              <RichText text={section.callout.text} />
            </p>
          </div>
        ))}

      {section.subsections?.map((subsection) => (
        <div key={subsection.heading} className="prose-measure mt-6">
          <h3 className="text-lg font-semibold text-ink">{subsection.heading}</h3>
          {subsection.body.map((paragraph, index) => (
            <p key={index} className="mt-2 text-md leading-relaxed text-ink-soft">
              <RichText text={paragraph} />
            </p>
          ))}
        </div>
      ))}

      {section.links && section.links.length > 0 && (
        <ul className="prose-measure mt-4 space-y-2">
          {section.links.map((link) =>
            link.variant === 'primary' ? (
              <li key={link.href} className="pt-1">
                <Link href={link.href} className={buttonVariants({ variant: 'default' })}>
                  {link.label}
                  <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                </Link>
                {link.description && (
                  <p className="mt-2 text-base text-ink-soft">
                    <RichText text={link.description} />
                  </p>
                )}
              </li>
            ) : (
              <li key={link.href} className="border-t border-rule pt-2">
                <Link href={link.href} className="font-medium text-ink underline-offset-2 hover:underline">
                  {link.label}
                </Link>
                {link.description && (
                  <span className="ml-2 text-base text-ink-soft">
                    <RichText text={link.description} />
                  </span>
                )}
              </li>
            )
          )}
        </ul>
      )}
    </section>
  );
}

/** Quellen, Annahmen, Grenzen und Stand — die Transparenz des Fachteils (§18). */
function TrustBlock({ page }: { page: SeoPageContent }) {
  const hasSources = (page.sources?.length ?? 0) > 0;
  const hasAssumptions = (page.assumptions?.length ?? 0) > 0;
  const hasLimits = (page.limits?.length ?? 0) > 0;
  const hasDetails = hasSources || hasAssumptions || hasLimits;

  const revisionLine = (
    <p className={hasDetails ? 'caption-xs mt-4 text-ink-soft' : 'caption-xs text-ink-soft'}>
      Inhaltlicher Stand: <time dateTime={page.contentRevision}>{page.contentRevision}</time>. Keine fachliche
      Prüfung durch Dritte — Rechenwege, Quellen und Grenzen stehen offen, siehe{' '}
      <InlineLink href="/ueber-12v-planer/">Über 12V-Planer</InlineLink>.
    </p>
  );

  if (!hasDetails) return revisionLine;

  const populatedCount = Number(hasSources) + Number(hasAssumptions) + Number(hasLimits);
  const trustGridClassName =
    populatedCount === 1
      ? 'mt-4 grid gap-8'
      : populatedCount === 2
        ? 'mt-4 grid gap-8 md:grid-cols-2'
        : 'mt-4 grid gap-8 md:grid-cols-3';

  return (
    <section aria-labelledby="transparenz-titel" className="scroll-mt-20">
      <h2 id="transparenz-titel" className="h2 border-b border-rule pb-3">
        Grundlage, Annahmen und Grenzen
      </h2>
      <div className={trustGridClassName}>
        {hasSources && (
          <div>
            <h3 className="panel-title">Quellen</h3>
            <dl className="mt-2 space-y-3 text-base">
              {page.sources!.map((source) => {
                const norms = resolveNormCitations(source.normId);
                return (
                  <div key={source.label} className="border-t border-rule pt-2">
                    <dt className="font-medium text-ink">{source.label}</dt>
                    <dd className="text-ink-soft">
                      <RichText text={source.detail} />
                      {norms.length > 0 && (
                        <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
                          {norms.map((norm) => (
                            <InlineLink key={norm.id} href={norm.url}>
                              {norm.code} ({norm.publisher})
                            </InlineLink>
                          ))}
                        </span>
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
        )}
        {hasAssumptions && (
          <div>
            <h3 className="panel-title">Annahmen</h3>
            <ul className="mt-2 list-disc space-y-2 pl-5 text-base text-ink-soft">
              {page.assumptions!.map((assumption, index) => (
                <li key={index}>
                  <RichText text={assumption} />
                </li>
              ))}
            </ul>
          </div>
        )}
        {hasLimits && (
          <div>
            <h3 className="panel-title">Grenzen</h3>
            <ul className="mt-2 list-disc space-y-2 pl-5 text-base text-ink-soft">
              {page.limits!.map((limit, index) => (
                <li key={index}>
                  <RichText text={limit} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {revisionLine}
    </section>
  );
}
