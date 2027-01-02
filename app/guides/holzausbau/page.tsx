import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Ruler } from 'lucide-react';

import { metadataForPage } from '@/app/seoMetadata';
import { breadcrumbsFor } from '@/components/seo/breadcrumbsFor';
import { ContentRevisionStamp } from '@/components/seo/ContentRevisionStamp';
import { PageStructuredData } from '@/components/seo/PageStructuredData';
import { PinPreviewSection } from '@/components/seo/PinPreviewSection';
import { PageShell } from '@/components/brand/PageShell';
import { buttonVariants } from '@/components/ui/button';
import { pageByPath } from '@/lib/seo/inventory';
import { pinCardsForPath } from '@/lib/seo/pinCards';
import { HOLZAUSBAU_LEAD, HOLZAUSBAU_STEPS } from '@/lib/seo/staticContent/holzausbau';

/**
 * /guides/holzausbau/ — der Möbelbau in sechs Schritten.
 *
 * Die Überschrift kommt aus dem Inventar (`PAGE.h1`): Der Export-Audit
 * vergleicht sichtbare H1, Titel und Beschreibung mit dem Inventar — zwei
 * Quellen würden auseinanderlaufen.
 *
 * Die sechs Schritte sind die einzigen H2 der Seite (Vertrag:
 * `page.test.tsx`). Ein Abschnittslabel darüber ist deshalb bewusst KEIN
 * heading, sondern eine beschriftete Kante — die Gliederung bleibt: eine H1,
 * sechs H2, keine Überschrift dazwischen.
 */

export const metadata: Metadata = metadataForPage('/guides/holzausbau/');

const PAGE = pageByPath('/guides/holzausbau/');

export default function HolzausbauGuide() {
  if (!PAGE) throw new Error('SEO-Inventar: /guides/holzausbau/ fehlt.');
  const crumbs = breadcrumbsFor(PAGE);
  const pinCards = pinCardsForPath('/guides/holzausbau/');
  const howToSteps = HOLZAUSBAU_STEPS.map((step) => ({
    name: `${step.n} ${step.de}`,
    text: step.body,
  }));

  return (
    <PageShell
      variant="article"
      breadcrumbs={crumbs}
      mainClassName="container-page w-full px-4 pb-12 md:px-5"
    >
      <PageStructuredData path="/guides/holzausbau/" breadcrumbItems={crumbs} howToSteps={howToSteps} />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10">
        <header className="grid gap-6 border-b border-rule pb-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(16rem,0.75fr)] lg:items-start lg:gap-10">
          <div>
            <p className="kicker">Leitfaden Möbelbau</p>
            <h1 className="h1 mt-4 max-w-3xl">{PAGE.h1}</h1>
            <p className="prose-measure mt-5 text-base leading-relaxed text-ink-soft md:text-lg">
              {HOLZAUSBAU_LEAD}
            </p>
          </div>
          <nav aria-label="Ablauf der sechs Schritte" className="hidden border-l border-rule pl-6 lg:block">
            <p className="panel-title">Ablauf</p>
            <ol className="mt-2.5 divide-y divide-rule border-t border-rule text-sm">
              {HOLZAUSBAU_STEPS.map((step) => (
                <li key={step.n}>
                  <a
                    href={`#schritt-${step.n}`}
                    className="flex items-baseline gap-2.5 py-1.5 text-ink-soft transition-colors hover:text-ink"
                  >
                    <span className="font-mono text-xs font-medium text-oxide tabular-nums">{step.n}</span>
                    <span className="min-w-0 truncate">{step.de}</span>
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </header>

        <section aria-labelledby="schritte-titel">
          {/* Kein <h2>: die sechs Schritte tragen die Ebenen dieser Seite. */}
          <p id="schritte-titel" className="panel-title border-b border-rule pb-3 tabular-nums">
            Sechs Schritte (01–06)
          </p>
          <ol className="divide-y divide-rule border-b border-rule">
            {HOLZAUSBAU_STEPS.map((step) => (
              <li
                key={step.n}
                id={`schritt-${step.n}`}
                className="grid scroll-mt-20 gap-3 py-6 md:grid-cols-[minmax(0,0.42fr)_minmax(0,0.58fr)] md:items-start md:gap-8"
              >
                <div>
                  <h2 className="font-display text-lg leading-snug font-semibold text-ink">
                    {/* Leerzeichen bewusst als Text, nicht als Abstand: Die
                        Ordnungszahl ist Teil des Verweistextes (Vertrag:
                        page.test.tsx erwartet „01 Trennwand entfernen …"). */}
                    <span className="mr-1 font-mono text-sm text-oxide tabular-nums">{step.n}</span> {step.de}
                  </h2>
                  <p className="caption-xs mt-1.5 text-ink-soft">{step.title}</p>
                </div>
                <p className="text-sm leading-relaxed text-ink-soft md:text-base">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Bewusst keine H2: Die sechs Schritte sind die einzigen H2 dieser
            Seite (Vertrag: page.test.tsx). Die Zeile ist beschriftender Text,
            kein Gliederungspunkt — `aria-labelledby` darf auf beides zeigen. */}
        <section
          aria-labelledby="weiter-holz-titel"
          className="grid gap-5 rounded border border-rule bg-bone p-5 text-ink md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:p-8"
        >
          <div>
            <p className="panel-title">Weiter im Thema</p>
            <p id="weiter-holz-titel" className="h2 mt-2">
              Erst die Reihenfolge, dann der Schaltplan.
            </p>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
              Der Ausbau-Fahrplan ordnet die Gewerke; der Schaltplan rechnet die Elektrik daraus.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/guides/ausbau-fahrplan/" className={buttonVariants({ variant: 'outline' })}>
              Ausbau-Fahrplan
              <Ruler className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link href="/planer/" className={buttonVariants({ variant: 'default' })}>
              Schaltplan zeichnen
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </section>

        <PinPreviewSection pins={pinCards} headingAs="h3" />

        <ContentRevisionStamp path="/guides/holzausbau/" className="border-t border-rule pt-4" />
      </div>
    </PageShell>
  );
}
