import type { Metadata } from 'next';
import Link from 'next/link';

import { ContentRevisionStamp } from '@/components/seo/ContentRevisionStamp';
import { InlineLink } from '@/components/seo/InlineLink';
import { PageStructuredData } from '@/components/seo/PageStructuredData';
import { pageByPath } from '@/lib/seo/inventory';
import { dataCatalogNode } from '@/lib/seo/jsonLd';
import { ArrowRight, CalendarCheck, Flame, Sun, Zap, type LucideIcon } from 'lucide-react';
import { metadataForPage } from '@/app/seoMetadata';
import { GuideCard } from '@/components/brand/GuideCard';
import { PageShell } from '@/components/brand/PageShell';
import { PlanPreview } from '@/components/brand/PlanPreview';
import { SiteSection } from '@/components/brand/SiteSection';
import { ToolCard } from '@/components/brand/ToolCard';
import { buttonVariants } from '@/components/ui/button';
import { RechnerLeiste } from '@/components/seo/RechnerLeiste';
import {
  HOME_AC_SCOPE_LABEL,
  HOME_GUIDES,
  HOME_GUIDES_LEAD,
  HOME_LEAD,
  HOME_RECOMMENDED_ORDER,
  HOME_SUBLEAD,
  HOME_TOOLS,
  homeCollectionItems,
  type HomeToolIconId,
} from '@/lib/seo/staticContent/home';
import { AC_230V_PRODUCT_SCOPE_NOTE } from '@/lib/verify/acScope';

/**
 * D-7 Startseite: typografischer Einstieg mit direkt erreichbaren
 * Werkzeugen, Rechnern und Leitfäden. Ein H1, klare technische Einordnung.
 * Das Hero-Foto aus dem Designkonzept 2026-11 folgt in P2 mit eigener
 * Fotografie; bis dahin bleibt die Seite bewusst ohne Platzhalterbild.
 *
 * Aufbau (eine Kante, ein Rhythmus):
 *   1. Kopfzeile mit Einordnung — wo bin ich.
 *   2. Hero: Anspruch links, Inhaltsverzeichnis und Plan-Vorschau rechts.
 *      Rechts steht vorläufig kein Foto: Seit P1 gilt statt des alten
 *      Bildverbots ein Bildvertrag (`ContentImage.test.tsx`). Die Motive sind
 *      eigene Aufnahmen (FOTOMOTIV-KATALOG.pdf); KI-Platzhalter aus dem
 *      Konzept-Prototyp werden laut BILDRECHTE.md nicht ausgeliefert. Die
 *      Vorschau zeigt als Gerüst, was der Planer ausgibt — statt eines
 *      Screenshots, der nach der nächsten Layout-Runde veraltet ist.
 *   3. Die Abschnitte tragen ihre Überschrift über `SiteSection`: eine H2
 *      je Abschnitt, Anker auf die Überschrift, damit die Sprungziele des
 *      Inhaltsverzeichnisses und der Schnellnavigation zusammenpassen.
 */

export const metadata: Metadata = metadataForPage('/');

const HOME_PAGE = pageByPath('/');
if (!HOME_PAGE) throw new Error('Route "/" fehlt im SEO-Inventar.');
const HOME_H1 = HOME_PAGE.h1;

const TOOL_ICONS: Readonly<Record<HomeToolIconId, LucideIcon>> = {
  zap: Zap,
  sun: Sun,
  flame: Flame,
  calendarCheck: CalendarCheck,
};

const PAGE_SECTIONS = [
  {
    title: 'Werkzeuge',
    detail: 'Schaltplan, Dachlayout und Heizlast',
    href: '#werkzeuge-heading',
  },
  {
    title: 'Rechner',
    detail: 'Schneller Zugriff auf Einzelrechner',
    href: '#rechner-leiste-titel',
  },
  {
    title: 'Guides',
    detail: 'Ausbau, Reihenfolge und Zulassung',
    href: '#guides-heading',
  },
];

export default function Home() {
  return (
    <PageShell
      variant="article"
      mainClassName="container-page w-full px-4 pt-4 pb-8 md:px-5 md:pt-8 md:pb-12"
    >
      <PageStructuredData
        path="/"
        collectionItems={homeCollectionItems()}
        extraJsonLdNodes={[dataCatalogNode()]}
      />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 md:gap-12">
        <section className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(20rem,0.8fr)] lg:gap-10">
          <div className="lg:py-2">
            <p className="kicker">Camper-Ausbau</p>
            <h1 className="h1 mt-3 max-w-3xl">{HOME_H1}</h1>
            <p className="prose-measure mt-4 text-base leading-relaxed text-ink-soft md:mt-5 md:text-lg">
              {HOME_LEAD}
            </p>
            <p className="prose-measure mt-3 text-sm leading-relaxed text-ink-soft md:mt-4">{HOME_SUBLEAD}</p>
            <div className="mt-6 flex flex-wrap items-center gap-3 md:mt-7">
              <Link href="/planer" className={buttonVariants({ variant: 'default' })}>
                Schaltplan starten
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link href="/beispiele" className={buttonVariants({ variant: 'outline' })}>
                Schaltplan-Beispiele
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link href="/guides/ausbau-fahrplan" className={buttonVariants({ variant: 'outline' })}>
                Erst den Fahrplan lesen
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <p className="caption-xs mt-4 text-ink-soft md:mt-5">{HOME_RECOMMENDED_ORDER}</p>
            {/* AUD-002: Die 230-V-Grenze gehört dorthin, wo der Nutzer die
                Leistungszusage liest — nicht erst ins Warnzentrum. Wortlaut
                kommt aus lib/verify/acScope.ts, damit Produkt und Engine
                dieselbe Grenze nennen.

                Bewusst HINTER den Handlungsbuttons: Vor ihnen stehend hat der
                Hinweis auf 375 px den Haupt-CTA aus dem sichtbaren Bereich
                geschoben (Pixel-Abgleich gegen die Baseline). Die Grenze muss
                vor der Planung lesbar sein, aber sie darf den Einstieg nicht
                verdecken. */}
            <p
              className="prose-measure mt-4 rounded border border-rule bg-paper p-3 text-xs leading-relaxed text-ink-soft md:mt-5"
              data-testid="ac-scope-note"
            >
              <strong className="font-semibold text-ink">{HOME_AC_SCOPE_LABEL}</strong>{' '}
              {AC_230V_PRODUCT_SCOPE_NOTE}
            </p>
          </div>

          <aside className="flex flex-col gap-4 lg:border-l lg:border-rule lg:pl-8">
            <nav
              aria-label="Inhaltsverzeichnis der Startseite"
              className="rounded border border-rule bg-surface-panel p-2.5 lg:p-4"
            >
              <div className="hidden lg:mb-2 lg:flex lg:items-center lg:justify-between lg:gap-3">
                <p className="panel-title">AUF DIESER SEITE</p>
                <span className="panel-title">01—03</span>
              </div>
              <ol className="flex flex-wrap gap-2 lg:block">
                {PAGE_SECTIONS.map((section, index) => (
                  <li key={section.href} className="lg:border-b lg:border-rule lg:last:border-b-0">
                    <Link
                      href={section.href}
                      className="group inline-flex min-h-11 items-center gap-2 rounded border border-control-border bg-surface-raised px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide lg:flex lg:min-h-16 lg:w-full lg:gap-3 lg:rounded-none lg:border-0 lg:bg-transparent lg:px-0 lg:py-3 lg:text-sm"
                    >
                      <span className="font-mono text-xs font-medium text-oxide lg:flex lg:h-10 lg:w-10 lg:shrink-0 lg:items-center lg:justify-center lg:rounded lg:border lg:border-rule lg:bg-surface-raised">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="min-w-0 lg:flex-1">
                        <span className="block font-semibold text-ink">{section.title}</span>
                        <span className="hidden lg:mt-0.5 lg:block lg:text-xs lg:leading-relaxed lg:font-normal lg:text-ink-soft">
                          {section.detail}
                        </span>
                      </span>
                      <ArrowRight
                        className="hidden h-4 w-4 shrink-0 text-copper transition-transform group-hover:translate-x-0.5 lg:block"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                ))}
              </ol>
            </nav>

            <PlanPreview />
          </aside>
        </section>

        <SiteSection
          id="werkzeuge"
          kicker="Werkzeuge"
          title="Fokus-Themen"
          aside={<span className="panel-title">PLANEN · RECHNEN · DOKUMENTIEREN</span>}
        >
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {HOME_TOOLS.map((tool) => (
              <li key={tool.href}>
                <ToolCard
                  href={tool.href}
                  title={tool.title}
                  body={tool.body}
                  cta={tool.cta}
                  icon={TOOL_ICONS[tool.iconId]}
                  primary={tool.primary}
                  badge={tool.recommended ? 'Starte hier' : undefined}
                />
              </li>
            ))}
          </ul>
        </SiteSection>

        <RechnerLeiste variant="inline" className="overflow-hidden rounded" />

        <SiteSection
          id="guides"
          kicker="Anleitungen"
          title="Wissen für den Ausbau"
          lead={HOME_GUIDES_LEAD}
          aside={<span className="panel-title">{HOME_GUIDES.length} BEITRÄGE</span>}
        >
          <ul className="grid gap-3 lg:grid-cols-2">
            {HOME_GUIDES.map((guide, index) => (
              <li key={guide.href}>
                <GuideCard
                  href={guide.href}
                  title={guide.title}
                  body={guide.body}
                  index={String(index + 1).padStart(2, '0')}
                  meta={guide.meta}
                  facts={guide.facts}
                />
              </li>
            ))}
          </ul>
          <p className="mt-5 text-sm text-ink-soft">
            Alle Leitfäden gesammelt:{' '}
            <InlineLink href="/guides" variant="accent" className="font-semibold">
              Zur Guides-Übersicht
            </InlineLink>
            .
          </p>
        </SiteSection>

        <section className="grid gap-5 rounded border border-rule bg-surface-inverted p-5 text-ink-on-inverted md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:p-8">
          <div>
            <p className="panel-title text-ink-on-inverted-muted">Schaltplan</p>
            <h2 className="h2 mt-2 text-ink-on-inverted">Vom Überblick zum eigenen Schaltplan.</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-on-inverted-muted">
              Bauteile verbinden, Angaben strukturieren und den Plan dokumentieren. Vor dem Einbau bleibt eine
              fachliche Prüfung wichtig.
            </p>
          </div>
          <Link href="/planer" className={buttonVariants({ variant: 'default' })}>
            Planer öffnen
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </section>

        <ContentRevisionStamp path="/" className="border-t border-rule pt-4" />
      </div>
    </PageShell>
  );
}
