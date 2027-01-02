import type { Metadata } from 'next';
import Link from 'next/link';
import { Fragment } from 'react';
import { PageShell } from '@/components/brand/PageShell';
import { ContentRevisionStamp } from '@/components/seo/ContentRevisionStamp';
import { PageStructuredData } from '@/components/seo/PageStructuredData';
import { PinPreviewSection } from '@/components/seo/PinPreviewSection';
import { breadcrumbsFor } from '@/components/seo/breadcrumbsFor';
import { AlertTriangle, ArrowRight, Check } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { pageByPath } from '@/lib/seo/inventory';
import { resolveNormCitations } from '@/lib/seo/normCatalog';
import { pinCardsForPath } from '@/lib/seo/pinCards';
import {
  CAMPER_AUSBAUGUIDE_CHAPTERS,
  CAMPER_AUSBAUGUIDE_CTA,
  CAMPER_AUSBAUGUIDE_INTRO,
  type GuideCallout,
} from '@/lib/seo/staticContent/camperAusbauguide';

import { metadataForPage } from '@/app/seoMetadata';

/** Brotkrumen und strukturierte Beschreibung aus dem Inventar. */
const PAGE = pageByPath('/guides/camper-ausbauguide/');

export const metadata: Metadata = metadataForPage('/guides/camper-ausbauguide/');

/** Rendert Inline-Hervorhebungen (`**…**`) ohne rohes HTML im Datenmodell. */
function renderInlineStrong(text: string) {
  const parts = text.split(/\*\*([^*]+)\*\*/g);
  return parts.map((part, index) =>
    index % 2 === 1 ? <strong key={index}>{part}</strong> : <Fragment key={index}>{part}</Fragment>
  );
}

function CalloutBlock({ callout }: { callout: GuideCallout }) {
  if (callout.tone === 'critical') {
    const item = callout.items[0];
    if (!item) return null;
    return (
      <div className="warn-card warn-card-critical my-8">
        <AlertTriangle
          aria-hidden="true"
          focusable="false"
          className="mt-1 h-4 w-4 shrink-0 text-warn-critical"
        />
        <p
          className={cn('text-base leading-relaxed text-warn-critical', callout.boldText && 'font-semibold')}
        >
          {item.label ? (
            <>
              <strong>{item.label}</strong> {renderInlineStrong(item.text)}
            </>
          ) : (
            renderInlineStrong(item.text)
          )}
        </p>
      </div>
    );
  }

  if (callout.items.length > 1) {
    return (
      <div className="warn-card warn-card-warning my-10 flex-col">
        {callout.items.map((item, idx) => (
          <div key={item.label || idx} className={cn('flex items-start gap-3', idx > 0 && 'mt-3')}>
            <p className="text-base leading-relaxed text-warn-warning">
              {item.label && (
                <>
                  <strong>{item.label}</strong>{' '}
                </>
              )}
              {renderInlineStrong(item.text)}
            </p>
          </div>
        ))}
      </div>
    );
  }

  const item = callout.items[0];
  if (!item) return null;
  return (
    <div className="warn-card warn-card-warning my-8">
      <p className="text-base leading-relaxed text-warn-warning">
        {item.label && (
          <>
            <strong>{item.label}</strong>{' '}
          </>
        )}
        {renderInlineStrong(item.text)}
      </p>
    </div>
  );
}

export default function CamperAusbauguide() {
  if (!PAGE) throw new Error('SEO-Inventar: /guides/camper-ausbauguide/ fehlt.');
  const crumbs = breadcrumbsFor(PAGE);
  const pinCards = pinCardsForPath('/guides/camper-ausbauguide/');

  return (
    <PageShell
      variant="article"
      breadcrumbs={crumbs}
      mainClassName="container-page w-full px-4 pb-12 md:px-5"
    >
      <PageStructuredData
        path="/guides/camper-ausbauguide/"
        breadcrumbItems={crumbs}
        citations={resolveNormCitations('din-vde-0100-721')}
      />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 lg:flex-row lg:items-start lg:gap-10">
        <aside
          aria-label="Kapitelverzeichnis"
          className="hidden w-56 shrink-0 border-r border-rule pr-5 lg:sticky lg:top-16 lg:block"
        >
          <p className="panel-title">Kapitel</p>
          <nav
            aria-label="Kapitel des Ausbauguides"
            className="mt-3 divide-y divide-rule border-t border-rule"
          >
            {CAMPER_AUSBAUGUIDE_CHAPTERS.map((chapter) => (
              <a
                key={chapter.id}
                href={`#${chapter.id}`}
                className="block py-2 text-sm text-ink-soft transition-colors hover:text-ink"
              >
                {chapter.heading}
              </a>
            ))}
          </nav>
          <Link
            href="/guides/ausbau-fahrplan/"
            className="mt-5 inline-flex items-center text-sm font-medium text-copper hover:underline"
          >
            Ausbau-Fahrplan →
          </Link>
        </aside>

        <article className="max-w-3xl min-w-0 flex-1">
          <header className="border-b border-rule pb-6">
            <p className="kicker">Werkstatt-Handbuch</p>
            <h1 className="h1 mt-3 leading-tight">
              Camper-Ausbau: <br />
              <span className="text-copper">Planung, Technik und Zulassung</span>
            </h1>
          </header>

          <div className="space-y-6 text-base leading-relaxed text-ink-soft md:text-md">
            <h2 className="h2 mt-10 mb-4">{CAMPER_AUSBAUGUIDE_INTRO.heading}</h2>
            {CAMPER_AUSBAUGUIDE_INTRO.paragraphs.map((paragraph) => (
              <p key={paragraph}>{renderInlineStrong(paragraph)}</p>
            ))}
            <p className="text-sm text-ink-soft">
              Direkt zur Schritt-für-Schritt-Reihenfolge:{' '}
              <Link
                href="/guides/ausbau-fahrplan/"
                className="text-copper underline underline-offset-2 hover:text-ink"
              >
                Ausbau-Fahrplan →
              </Link>
            </p>

            {CAMPER_AUSBAUGUIDE_CHAPTERS.map((chapter) => (
              <Fragment key={chapter.id}>
                <hr className="my-12 border-rule" />

                <h2 id={chapter.id} className="h2 mt-12 mb-4 scroll-mt-20">
                  {chapter.heading}
                </h2>

                {chapter.paragraphs?.map((paragraph) => (
                  <p key={paragraph}>{renderInlineStrong(paragraph)}</p>
                ))}

                {chapter.subsections?.map((sub, subIdx) => (
                  <Fragment key={sub.heading}>
                    <h3
                      className={cn(
                        subIdx > 0 ? 'mt-10 mb-4' : 'mt-8 mb-4',
                        'font-display text-md font-semibold text-ink'
                      )}
                    >
                      {sub.heading}
                    </h3>

                    {sub.paragraphs?.map((paragraph) => (
                      <p key={paragraph}>{renderInlineStrong(paragraph)}</p>
                    ))}

                    {sub.orderedList && (
                      <ol className="list-decimal space-y-3 border-y border-rule py-5 pl-6 font-medium text-ink-soft marker:font-mono marker:text-oxide">
                        {sub.orderedList.map((item) => (
                          <li key={item.label} className="pl-1">
                            <strong>{item.label}</strong> {renderInlineStrong(item.text)}
                          </li>
                        ))}
                      </ol>
                    )}

                    {sub.unorderedList && (
                      <ul className="mt-6 mb-8 list-disc space-y-3 pl-6 text-ink-soft">
                        {sub.unorderedList.map((item) => (
                          <li key={item.label}>
                            <strong>{item.label}</strong> {renderInlineStrong(item.text)}
                          </li>
                        ))}
                      </ul>
                    )}

                    {sub.toolMaterialGrid && (
                      <div className="mt-8 mb-12 grid gap-8 border-y border-rule py-6 md:grid-cols-2">
                        <div className="md:border-r md:border-rule md:pr-6">
                          <h4 className="mb-4 font-display text-base font-semibold text-oxide">
                            {sub.toolMaterialGrid.toolsHeading}
                          </h4>
                          <ul className="space-y-3 text-base text-ink-soft">
                            {sub.toolMaterialGrid.tools.map((tool) => (
                              <li key={tool.label} className="flex gap-3">
                                <Check aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-oxide" />
                                <span>
                                  <strong>{tool.label}</strong> {renderInlineStrong(tool.text)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <h4 className="mb-4 font-display text-base font-semibold text-copper-deep">
                            {sub.toolMaterialGrid.materialsHeading}
                          </h4>
                          <ul className="space-y-3 text-base text-ink-soft">
                            {sub.toolMaterialGrid.materials.map((material) => (
                              <li key={material.label} className="flex gap-3">
                                <span aria-hidden="true" className="text-copper">
                                  ◆
                                </span>
                                <span>
                                  <strong>{material.label}</strong> {renderInlineStrong(material.text)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}

                    {sub.callout && <CalloutBlock callout={sub.callout} />}
                  </Fragment>
                ))}

                {chapter.callout && <CalloutBlock callout={chapter.callout} />}

                {chapter.aside && (
                  <aside
                    className="mt-10 border-t border-b border-rule py-5"
                    aria-labelledby={chapter.aside.id}
                  >
                    <h3 id={chapter.aside.id} className="font-display text-md font-semibold text-ink">
                      {chapter.aside.heading}
                    </h3>
                    <p className="mt-2 text-base leading-relaxed text-ink-soft">{chapter.aside.intro}</p>
                    <ul className="mt-4 space-y-2">
                      {chapter.aside.links.map((link) => (
                        <li key={link.href}>
                          <Link href={link.href} className="underline underline-offset-2 hover:text-ink">
                            {link.label}
                          </Link>
                          <span className="text-ink-soft">{link.suffix}</span>
                        </li>
                      ))}
                    </ul>
                  </aside>
                )}
              </Fragment>
            ))}

            <hr className="my-12 border-rule" />

            <section className="mt-12 grid gap-5 rounded border border-rule bg-bone p-5 text-ink md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:p-8">
              <div>
                <h3 className="font-display text-md font-semibold text-ink">
                  {CAMPER_AUSBAUGUIDE_CTA.heading}
                </h3>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
                  {CAMPER_AUSBAUGUIDE_CTA.body}
                </p>
              </div>
              <Link href={CAMPER_AUSBAUGUIDE_CTA.href} className={buttonVariants({ variant: 'default' })}>
                {CAMPER_AUSBAUGUIDE_CTA.label}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </section>
            <PinPreviewSection pins={pinCards} className="mt-12" />
            <ContentRevisionStamp
              path="/guides/camper-ausbauguide/"
              className="mt-8 border-t border-rule pt-4"
            />
          </div>
        </article>
      </div>
    </PageShell>
  );
}
