import type { Metadata } from 'next';
import { AlertTriangle, ChevronDown } from 'lucide-react';
import Link from 'next/link';

import { metadataForPage } from '@/app/seoMetadata';
import { PageShell } from '@/components/brand/PageShell';
import { ContentRevisionStamp } from '@/components/seo/ContentRevisionStamp';
import { PageStructuredData } from '@/components/seo/PageStructuredData';
import { PinPreviewSection } from '@/components/seo/PinPreviewSection';
import { breadcrumbsFor } from '@/components/seo/breadcrumbsFor';
import { pageByPath } from '@/lib/seo/inventory';
import { pinCardsForPath } from '@/lib/seo/pinCards';
import {
  AUSBAU_FAHRPLAN_LEAD,
  AUSBAU_FAHRPLAN_STEPS,
  type AusbauFahrplanStep,
} from '@/lib/seo/staticContent/ausbauFahrplan';
import { siteUrl } from '@/lib/site';

import { AusbauFahrplanDiagram } from './AusbauFahrplanDiagram';

export const metadata: Metadata = metadataForPage('/guides/ausbau-fahrplan/');

/** Hauptüberschrift und Brotkrumen kommen aus dem Inventar. */
const PAGE = pageByPath('/guides/ausbau-fahrplan/');

const StepModule = ({ step }: { step: AusbauFahrplanStep }) => (
  <section id={step.id} className="scroll-mt-24 border-t border-rule py-10 first:border-t-0 first:pt-0">
    <h2 className="h2 mb-4 border-b border-rule pb-3">{step.title}</h2>

    <div className="mb-6 space-y-2">
      <p className="text-base leading-relaxed text-ink md:text-md">{step.ziel}</p>
      <p className="text-sm leading-relaxed text-ink-soft">
        <span className="font-medium text-ink">Warum jetzt:</span> {step.warumJetzt}
      </p>
    </div>

    <div className="mb-6 grid grid-cols-1 gap-6 border-t border-rule pt-5 lg:grid-cols-[minmax(0,0.38fr)_minmax(0,0.62fr)] lg:gap-8">
      <div className="lg:border-r lg:border-rule lg:pr-6">
        <h3 className="mb-3 text-sm font-semibold text-ink">Werkzeug &amp; Material</h3>
        <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-ink-soft">
          {step.werkzeugMaterial.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      </div>

      <div className="border-t border-rule pt-5 lg:border-t-0 lg:pt-0">
        <h3 className="mb-3 text-sm font-semibold text-ink">Schritt für Schritt</h3>
        <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-ink-soft marker:font-mono marker:font-medium marker:text-ink">
          {step.schrittFuerSchritt.map((item, index) => (
            <li key={index} className="pl-1">
              {item}
            </li>
          ))}
        </ol>
      </div>
    </div>

    {step.zusatzInfo && (
      <div className="mb-6 border-l-2 border-copper bg-bone p-4 print:break-inside-avoid">
        <h3 className="mb-1 text-sm font-semibold text-copper">Zusatzinfo</h3>
        <p className="text-sm leading-relaxed text-ink-soft">{step.zusatzInfo}</p>
      </div>
    )}

    {step.comparison && (
      <div className="mb-6 print:break-inside-avoid">
        <h3 className="mb-3 text-sm font-semibold text-ink">{step.comparison.title}</h3>
        <div
          className={`grid grid-cols-1 gap-px border border-rule bg-rule ${
            step.comparison.items.length === 2 ? 'sm:grid-cols-2 lg:grid-cols-2' : 'lg:grid-cols-3'
          }`}
        >
          {step.comparison.items.map((item, index) => (
            <div key={index} className="bg-paper p-5 print:break-inside-avoid">
              <h4 className="mb-2 font-display text-base font-semibold tracking-[-0.02em] text-ink">
                {item.name}
              </h4>
              <p className="text-sm leading-relaxed text-ink-soft">{item.description}</p>
            </div>
          ))}
        </div>
      </div>
    )}

    <div className="mb-6 border-t border-rule pt-4 print:break-inside-avoid">
      <h3 className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-warn-warning">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" focusable="false" />
        Typische Fehler
      </h3>
      <p className="text-sm leading-relaxed text-ink-soft">{step.typischeFehler}</p>
    </div>

    {step.kaufhilfe && (
      <div className="border-t border-rule pt-4 print:break-inside-avoid">
        <h3 className="mb-1.5 text-sm font-semibold text-ink">Kaufhilfe</h3>
        <p className="text-sm leading-relaxed text-ink-soft">{step.kaufhilfe}</p>
      </div>
    )}

    {step.links && step.links.length > 0 && (
      <div className="mt-6 space-y-2 border-t border-rule pt-4">
        <h3 className="mb-2 text-sm font-semibold text-ink">Weiterführende Anleitung</h3>
        <ul className="space-y-2">
          {step.links.map((link) => (
            <li key={link.href}>
              <Link
                href={link.href}
                className="inline-flex items-center text-sm font-medium text-copper hover:underline"
              >
                {link.label} →
              </Link>
              {link.description && <p className="mt-0.5 text-sm text-ink-soft">{link.description}</p>}
            </li>
          ))}
        </ul>
      </div>
    )}
  </section>
);

export default function AusbauFahrplanPage() {
  if (!PAGE) throw new Error('SEO-Inventar: /guides/ausbau-fahrplan/ fehlt.');
  const crumbs = breadcrumbsFor(PAGE);
  const pinCards = pinCardsForPath('/guides/ausbau-fahrplan/');
  const howToSteps = AUSBAU_FAHRPLAN_STEPS.map((step) => ({
    name: step.title,
    text: `${step.ziel} ${step.schrittFuerSchritt.join('; ')}.`,
    url: `${siteUrl('/guides/ausbau-fahrplan/')}#${step.id}`,
  }));

  return (
    // Dieselbe Basis wie alle Inhaltsseiten (PageShell): Kopf, Brotkrumen,
    // Fuß aus einem Stück. Vorher baute die Seite ihr Gerüst selbst und
    // trug damit einen eigenen Fuß und eine eigene Breite.
    <PageShell variant="article" breadcrumbs={crumbs} mainClassName="flex flex-col">
      <PageStructuredData path="/guides/ausbau-fahrplan/" breadcrumbItems={crumbs} howToSteps={howToSteps} />
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-5 py-6 md:flex-row md:gap-10 md:px-5 md:py-10 print:block print:max-w-none print:px-0 print:py-0">
        <aside
          className="hidden w-56 flex-shrink-0 border-r border-rule md:block print:hidden"
          aria-label="Kapitel"
        >
          {/* 48 px = Höhe des klebenden Website-Kopfs. Mit `top-0` verschwand
              die Überschrift „Inhalt“ beim Scrollen hinter dem Kopf
              (Designkonzept 2026-10, Befund Ausbau-Fahrplan). */}
          <div className="sticky top-12 md:pt-1 md:pr-5">
            <h2 className="text-sm font-medium">Inhalt</h2>
            <nav className="mt-3 space-y-1" aria-label="Sprungmarken">
              {AUSBAU_FAHRPLAN_STEPS.map((step) => (
                <a
                  key={step.id}
                  href={`#${step.id}`}
                  className="flex min-h-11 items-center py-1 text-sm text-ink-soft hover:text-ink"
                >
                  {step.title}
                </a>
              ))}
            </nav>
            <Link href="/guides/" className="mt-6 inline-flex min-h-11 items-center text-sm text-copper">
              Alle Guides
            </Link>
            <Link href="/guides/holzausbau/" className="mt-2 flex min-h-11 items-center text-sm text-copper">
              Holzausbau →
            </Link>
            <Link href="/planer/" className="mt-2 flex min-h-11 items-center text-sm text-copper">
              Schaltplan zeichnen →
            </Link>
          </div>
        </aside>

        <div className="min-w-0 flex-1 md:pl-5 print:pl-0">
          <header className="border-b border-rule pb-5 md:pb-6">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="text-xs font-semibold text-copper">Leitfaden Reihenfolge</p>
              <p className="font-mono text-xs text-ink-soft tabular-nums">
                {AUSBAU_FAHRPLAN_STEPS.length} Gewerke · Planung bis Küche
              </p>
            </div>
            <h1 className="h1 mt-3 md:mt-4">{PAGE.h1}</h1>
            <p className="prose-measure mt-3 text-base leading-relaxed text-ink-soft md:mt-5 md:text-lg">
              {AUSBAU_FAHRPLAN_LEAD}
            </p>
          </header>

          <details className="group mt-4 border border-rule bg-bone md:hidden print:hidden">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-3.5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-oxide [&::-webkit-details-marker]:hidden">
              <span>Inhalt: {AUSBAU_FAHRPLAN_STEPS.length} Gewerke</span>
              <ChevronDown
                className="h-4 w-4 shrink-0 text-ink-soft transition-transform duration-150 group-open:rotate-180"
                aria-hidden="true"
                focusable="false"
              />
            </summary>
            <div className="border-t border-rule bg-paper px-3.5 py-2">
              <nav className="divide-y divide-rule" aria-label="Kapitel mobil">
                {AUSBAU_FAHRPLAN_STEPS.map((step) => (
                  <a
                    key={step.id}
                    href={`#${step.id}`}
                    className="flex min-h-11 items-center py-1 text-sm text-ink-soft hover:text-ink"
                  >
                    {step.title}
                  </a>
                ))}
              </nav>
              <div className="mt-2 border-t border-rule pt-2">
                <Link
                  href="/guides/"
                  className="flex min-h-11 items-center text-sm text-copper hover:underline"
                >
                  Alle Guides
                </Link>
                <Link
                  href="/guides/holzausbau/"
                  className="flex min-h-11 items-center text-sm text-copper hover:underline"
                >
                  Holzausbau →
                </Link>
                <Link
                  href="/planer/"
                  className="flex min-h-11 items-center text-sm text-copper hover:underline"
                >
                  Schaltplan zeichnen →
                </Link>
              </div>
            </div>
          </details>

          <AusbauFahrplanDiagram />

          <div className="mt-8">
            {AUSBAU_FAHRPLAN_STEPS.map((step) => (
              <StepModule key={step.id} step={step} />
            ))}
          </div>
          <PinPreviewSection pins={pinCards} className="mt-8" />
          <ContentRevisionStamp path="/guides/ausbau-fahrplan/" className="mt-8 border-t border-rule pt-4" />
        </div>
      </div>
    </PageShell>
  );
}
