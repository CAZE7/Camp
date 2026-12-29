import type { Metadata } from 'next';
import Link from 'next/link';
import { Fragment } from 'react';
import RoadTripAnimationLazy from './RoadTripAnimationLazy';
import { PageShell } from '@/components/brand/PageShell';
import { ContentRevisionStamp } from '@/components/seo/ContentRevisionStamp';
import { PageStructuredData } from '@/components/seo/PageStructuredData';
import { PinPreviewSection } from '@/components/seo/PinPreviewSection';
import { breadcrumbsFor } from '@/components/seo/breadcrumbsFor';
import { Check } from 'lucide-react';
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

// Outfit wird lokal über @fontsource-variable/outfit gebündelt (offline-fähiger Build).
const outfit = { className: 'font-outfit' };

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
        <span
          aria-hidden="true"
          className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-warn-critical text-xs font-bold text-paper"
        >
          !
        </span>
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
    // Dieselbe Basis wie die anderen Leitfäden: Kopf, Brotkrumen und Fuß aus
    // einem Stück. Die Reiseanimation bleibt dort, wo sie war — sie sucht
    // `#ausbau-page` und hängt an keiner Shell-Klasse.
    <PageShell variant="article" breadcrumbs={crumbs} mainClassName="flex flex-col">
      <PageStructuredData
        path="/guides/camper-ausbauguide/"
        breadcrumbItems={crumbs}
        citations={resolveNormCitations('din-vde-0100-721')}
      />
      <div id="ausbau-page" className="relative flex-1 overflow-hidden bg-paper px-4 pt-8 pb-24 sm:px-6">
        {/* GSAP-Animation als Hintergrundspur — nachgeladen, siehe Wrapper */}
        <RoadTripAnimationLazy />

        {/* Main Content Area - Shifted slightly to the right to make room for the fixed animation on larger screens */}
        <div className="relative z-20 mx-auto max-w-3xl lg:ml-56 xl:mx-auto">
          <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link href="/guides/" className="inline-flex min-h-11 items-center text-sm text-copper">
              ← Alle Guides
            </Link>
            <Link
              href="/guides/ausbau-fahrplan/"
              className="inline-flex min-h-11 items-center text-sm text-ink-soft hover:text-ink"
            >
              Ausbau-Fahrplan
            </Link>
          </div>

          {/* Paper-like container */}
          <div className="border border-rule bg-bone p-8 shadow-sm md:p-12">
            {/* Die Überschrift bleibt zweizeilig und trägt den Akzent im
                zweiten Teil; die Größe kommt jetzt aus der gemeinsamen
                Skala (.h1) statt aus einer eigenen. */}
            <h1 className={cn('h1 mt-2 mb-6 leading-tight', outfit.className)}>
              Camper-Ausbau: <br />
              <span className="text-copper">Planung, Technik und Zulassung</span>
            </h1>

            <div className="space-y-6 text-base leading-relaxed text-ink-soft md:text-lg">
              <h2 className={cn('mt-10 mb-4 text-2xl font-semibold text-ink md:text-2xl', outfit.className)}>
                {CAMPER_AUSBAUGUIDE_INTRO.heading}
              </h2>
              {CAMPER_AUSBAUGUIDE_INTRO.paragraphs.map((paragraph) => (
                <p key={paragraph}>{renderInlineStrong(paragraph)}</p>
              ))}

              {CAMPER_AUSBAUGUIDE_CHAPTERS.map((chapter) => (
                <Fragment key={chapter.id}>
                  <hr className="my-12 border-rule" />

                  <h2
                    className={cn('mt-12 mb-4 text-2xl font-semibold text-ink md:text-2xl', outfit.className)}
                  >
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
                          'text-xl font-semibold text-ink md:text-2xl',
                          outfit.className
                        )}
                      >
                        {sub.heading}
                      </h3>

                      {sub.paragraphs?.map((paragraph) => (
                        <p key={paragraph}>{renderInlineStrong(paragraph)}</p>
                      ))}

                      {sub.orderedList && (
                        <ol className="list-decimal space-y-3 border border-rule bg-paper p-6 pl-10 font-medium text-ink-soft">
                          {sub.orderedList.map((item) => (
                            <li key={item.label}>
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
                        <div className="mt-8 mb-12 grid gap-8 md:grid-cols-2">
                          <div className="border border-rule bg-paper p-6">
                            <h4 className={cn('mb-4 text-lg font-semibold text-oxide', outfit.className)}>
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
                          <div className="border border-rule bg-paper p-6">
                            <h4
                              className={cn('mb-4 text-lg font-semibold text-copper-deep', outfit.className)}
                            >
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
                      className="mt-10 border border-rule bg-bone p-6"
                      aria-labelledby={chapter.aside.id}
                    >
                      <h3
                        id={chapter.aside.id}
                        className={cn('text-xl font-semibold text-ink', outfit.className)}
                      >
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

              <div className="mt-24 border border-rule bg-surface-inverted p-10 text-center text-ink-on-inverted shadow-lg md:p-14">
                <h3
                  className={cn(
                    'mb-4 text-2xl font-semibold text-ink-on-inverted md:text-2xl',
                    outfit.className
                  )}
                >
                  {CAMPER_AUSBAUGUIDE_CTA.heading}
                </h3>
                <p className="mx-auto mb-8 max-w-2xl text-base leading-relaxed text-ink-on-inverted-muted md:text-lg">
                  {CAMPER_AUSBAUGUIDE_CTA.body}
                </p>
                <Link
                  href={CAMPER_AUSBAUGUIDE_CTA.href}
                  className="inline-flex min-h-12 items-center border border-ink-on-inverted bg-ink-on-inverted px-6 py-3 text-sm font-semibold text-surface-inverted hover:bg-ink-on-inverted/90 focus-visible:ring-2 focus-visible:ring-ink-on-inverted focus-visible:ring-offset-2 focus-visible:ring-offset-surface-inverted focus-visible:outline-none"
                >
                  {CAMPER_AUSBAUGUIDE_CTA.label} →
                </Link>
              </div>
              <PinPreviewSection pins={pinCards} className="mt-12" />
              <ContentRevisionStamp
                path="/guides/camper-ausbauguide/"
                className="mt-8 border-t border-rule pt-4"
              />
            </div>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
