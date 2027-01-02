import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  CalendarCheck,
  Flame,
  Hammer,
  Ruler,
  ShieldCheck,
  Zap,
  type LucideIcon,
} from 'lucide-react';

import { metadataForPage } from '@/app/seoMetadata';
import { breadcrumbsFor } from '@/components/seo/breadcrumbsFor';
import { InlineLink } from '@/components/seo/InlineLink';
import { PageStructuredData } from '@/components/seo/PageStructuredData';
import { PinPreviewSection } from '@/components/seo/PinPreviewSection';
import { GuideCard } from '@/components/brand/GuideCard';
import { PageShell } from '@/components/brand/PageShell';
import { SiteSection } from '@/components/brand/SiteSection';
import { buttonVariants } from '@/components/ui/button';
import { pageByPath } from '@/lib/seo/inventory';
import { pinCardsForPath } from '@/lib/seo/pinCards';
import {
  GUIDES_OVERVIEW_DISCLAIMER,
  GUIDES_OVERVIEW_ITEMS,
  GUIDES_OVERVIEW_LEAD,
  GUIDES_OVERVIEW_ORDER_LEAD,
  GUIDES_OVERVIEW_PRINCIPLES,
  GUIDES_OVERVIEW_RECHNER_LINK,
  GUIDES_OVERVIEW_TOPICS,
  GUIDES_OVERVIEW_TOPICS_LEAD,
  type GuidesTopicIconId,
} from '@/lib/seo/staticContent/guidesOverview';

/**
 * /guides/ — die Übersicht der Leitfäden.
 *
 * Vorher führte „Guides" in der Kopfleiste auf einen einzelnen Leitfaden
 * (`/guides/ausbau-fahrplan`): Die Rubrik behauptete damit, dieser eine
 * Beitrag sei die ganze Sammlung — und die zwei anderen Leitfäden waren nur
 * über die Startseite zu finden. Diese Seite ist die Ebene dazwischen.
 *
 * Die Überschrift kommt aus dem Inventar (`PAGE.h1`), nicht aus einer zweiten
 * Konstante: Die Prüfung des Exports vergleicht sichtbare H1, Titel und
 * Beschreibung mit dem Inventar — zwei Quellen könnten auseinanderlaufen.
 */

export const metadata: Metadata = metadataForPage('/guides/');

const PAGE = pageByPath('/guides/');

const TOPIC_ICONS: Readonly<Record<GuidesTopicIconId, LucideIcon>> = {
  zap: Zap,
  ruler: Ruler,
  flame: Flame,
  shieldCheck: ShieldCheck,
};

export default function GuidesOverview() {
  if (!PAGE) throw new Error('SEO-Inventar: /guides/ fehlt.');
  const crumbs = breadcrumbsFor(PAGE);
  const pinCards = pinCardsForPath('/guides/');

  return (
    <PageShell
      variant="article"
      breadcrumbs={crumbs}
      mainClassName="container-page w-full px-4 pt-4 pb-12 md:px-5 md:pt-8"
    >
      <PageStructuredData
        path="/guides/"
        breadcrumbItems={crumbs}
        collectionItems={GUIDES_OVERVIEW_ITEMS.map((guide) => ({ name: guide.title, path: guide.href }))}
      />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 md:gap-14">
        <header className="border-b border-rule pb-6">
          <p className="kicker">Ratgeber-Übersicht</p>
          <h1 className="h1 mt-4 max-w-3xl">{PAGE.h1}</h1>
          <p className="prose-measure mt-6 text-base leading-relaxed text-ink-soft md:text-lg">
            {GUIDES_OVERVIEW_LEAD}
          </p>
          <p className="prose-measure mt-4 text-sm leading-relaxed text-ink-soft">
            {GUIDES_OVERVIEW_DISCLAIMER}
          </p>
        </header>

        <SiteSection
          id="reihenfolge"
          kicker="Ausbau-Leitfäden"
          title="In dieser Reihenfolge"
          lead={GUIDES_OVERVIEW_ORDER_LEAD}
          aside={<span className="panel-title">{GUIDES_OVERVIEW_ITEMS.length} LEITFÄDEN</span>}
        >
          <ul className="grid gap-3 md:grid-cols-2">
            {GUIDES_OVERVIEW_ITEMS.map((guide) => (
              <li key={guide.href} className={guide.featured ? 'md:col-span-2' : undefined}>
                <GuideCard
                  href={guide.href}
                  title={guide.title}
                  body={guide.body}
                  index={guide.index}
                  meta={guide.meta}
                  facts={guide.facts}
                />
              </li>
            ))}
          </ul>
        </SiteSection>

        <SiteSection
          id="vertiefung"
          kicker="Weiterführende Themen"
          title="Wohin die Guides führen"
          lead={GUIDES_OVERVIEW_TOPICS_LEAD}
        >
          <ul className="grid gap-3 sm:grid-cols-2">
            {GUIDES_OVERVIEW_TOPICS.map((item) => {
              const Icon = TOPIC_ICONS[item.iconId];
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="node-card group flex h-full items-start gap-3 rounded p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-rule bg-surface-raised text-ink">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-ink">{item.title}</span>
                      <span className="mt-1 block text-sm leading-relaxed text-ink-soft">{item.body}</span>
                    </span>
                    <ArrowRight
                      className="mt-1 ml-auto h-4 w-4 shrink-0 text-copper transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
          <p className="mt-5 text-sm text-ink-soft">
            Zahlen statt Prosa:{' '}
            <InlineLink href={GUIDES_OVERVIEW_RECHNER_LINK.href} variant="accent" className="font-semibold">
              {GUIDES_OVERVIEW_RECHNER_LINK.label}
            </InlineLink>
            .
          </p>
        </SiteSection>

        <SiteSection id="haltung" kicker="Redaktioneller Maßstab" title="Wie diese Guides geschrieben sind">
          <div className="prose-measure flex flex-col gap-4 text-sm leading-relaxed text-ink-soft">
            {GUIDES_OVERVIEW_PRINCIPLES.map((principle) => (
              <p key={principle.heading}>
                <strong className="font-semibold text-ink">{principle.heading}</strong> {principle.body}
              </p>
            ))}
          </div>
        </SiteSection>

        <section className="grid gap-5 rounded border border-rule bg-surface-inverted p-5 text-ink-on-inverted md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:p-8">
          <div>
            <p className="panel-title text-ink-on-inverted-muted">VOM LESEN ZUM PLAN</p>
            <h2 className="h2 mt-2 text-ink-on-inverted">Den Fahrplan in einen Schaltplan übersetzen.</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-on-inverted-muted">
              Bauteile auf die Fläche ziehen, verbinden lassen und Querschnitt, Absicherung und Stückliste
              ablesen. Ohne Konto, im Browser gespeichert.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/planer/" className={buttonVariants({ variant: 'default' })}>
              Planer öffnen
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link href="/guides/ausbau-fahrplan/" className={buttonVariants({ variant: 'outline' })}>
              Fahrplan lesen
              <CalendarCheck className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </section>

        <PinPreviewSection pins={pinCards} />

        <p className="caption-xs flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule pt-4 text-ink-soft">
          <span className="inline-flex items-center gap-1.5">
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            {GUIDES_OVERVIEW_ITEMS.length} Leitfäden
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Hammer className="h-4 w-4" aria-hidden="true" />
            Für den Selbstausbau
          </span>
          {PAGE.contentRevision && (
            <span>
              Inhaltlicher Stand: <time dateTime={PAGE.contentRevision}>{PAGE.contentRevision}</time>
            </span>
          )}
        </p>
      </div>
    </PageShell>
  );
}
