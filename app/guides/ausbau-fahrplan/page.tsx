import type { Metadata } from 'next';

import { metadataForPage } from '@/app/seoMetadata';
import Link from 'next/link';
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

export const metadata: Metadata = metadataForPage('/guides/ausbau-fahrplan/');

/** Hauptüberschrift und Brotkrumen kommen aus dem Inventar. */
const PAGE = pageByPath('/guides/ausbau-fahrplan/');

const StepModule = ({ step }: { step: AusbauFahrplanStep }) => (
  <section id={step.id} className="scroll-mt-24 border-t border-rule py-12 first:border-t-0 first:pt-0">
    <h2 className="h2 mb-6 border-b border-rule pb-3">{step.title}</h2>

    <div className="mb-8 grid grid-cols-1 gap-8 md:grid-cols-2">
      <div>
        <h3 className="kicker mb-2 text-copper">Ziel</h3>
        <p className="leading-relaxed text-ink-soft">{step.ziel}</p>
      </div>
      <div>
        <h3 className="kicker mb-2 text-moss">Warum jetzt?</h3>
        <p className="leading-relaxed text-ink-soft">{step.warumJetzt}</p>
      </div>
    </div>

    <div className="mb-8">
      <h3 className="kicker mb-3 text-ink">Werkzeug & Material</h3>
      <ul className="list-disc space-y-1 pl-5 text-ink-soft">
        {step.werkzeugMaterial.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </div>

    <div className="mb-8">
      <h3 className="kicker mb-3 text-ink">Schritt für Schritt</h3>
      <ol className="list-decimal space-y-2 pl-5 text-ink-soft marker:font-medium marker:text-ink">
        {step.schrittFuerSchritt.map((item, index) => (
          <li key={index} className="pl-1">
            {item}
          </li>
        ))}
      </ol>
    </div>

    {step.zusatzInfo && (
      <div className="mb-8 border-l-2 border-copper bg-bone p-4 print:break-inside-avoid">
        <h3 className="kicker mb-1 text-copper">Zusatzinfo</h3>
        <p className="text-sm leading-relaxed text-ink-soft">{step.zusatzInfo}</p>
      </div>
    )}

    {step.comparison && (
      <div className="mb-8 print:break-inside-avoid">
        <h3 className="kicker mb-4 text-ink">{step.comparison.title}</h3>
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

    <div className="mb-8 rounded-r-lg border-l-2 border-signal bg-copper/10 p-5 print:break-inside-avoid">
      <h3 className="mb-2 flex items-center text-sm font-medium text-signal">
        <svg
          className="mr-2 h-4 w-4"
          fill="currentColor"
          viewBox="0 0 20 20"
          aria-hidden="true"
          focusable="false"
        >
          <path
            fillRule="evenodd"
            d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
            clipRule="evenodd"
          />
        </svg>
        Typische Fehler
      </h3>
      <p className="text-ink-soft">{step.typischeFehler}</p>
    </div>

    {step.kaufhilfe && (
      <div className="border border-rule bg-bone p-5 print:break-inside-avoid">
        <h3 className="kicker mb-2 text-ink">Kaufhilfe</h3>
        <p className="text-sm text-ink-soft">{step.kaufhilfe}</p>
      </div>
    )}

    {step.links && step.links.length > 0 && (
      <div className="mt-6 space-y-2 border-t border-rule pt-5">
        <h3 className="kicker mb-2 text-ink">Weiterführende Anleitung</h3>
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
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-5 py-8 md:flex-row md:gap-10 md:px-5 md:py-10 print:block print:max-w-none print:px-0 print:py-0">
        <aside
          className="w-full flex-shrink-0 border-b border-rule md:w-56 md:border-r md:border-b-0 print:hidden"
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
          <header className="border-b border-rule pb-6">
            <p className="kicker">LEITFADEN // REIHENFOLGE</p>
            <h1 className="h1 mt-4">{PAGE.h1}</h1>
            <p className="prose-measure mt-5 text-base leading-relaxed text-ink-soft md:text-lg">
              {AUSBAU_FAHRPLAN_LEAD}
            </p>
          </header>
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
