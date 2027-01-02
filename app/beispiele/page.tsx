import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

import { metadataFor } from '@/app/seoMetadata';
import { PageShell } from '@/components/brand/PageShell';
import { SiteSection } from '@/components/brand/SiteSection';
import {
  BeispieleGalleryClient,
  type BeispieleCardItem,
  type BeispieleCardLink,
} from '@/components/seo/BeispieleGalleryClient';
import { vorlagenKennwerte, type BeispielVorlageId } from '@/components/seo/beispielAusVorlage';
import { vorlagenThumbnail } from '@/components/seo/vorlagenThumbnail';
import { breadcrumbsFor } from '@/components/seo/breadcrumbsFor';
import { PageStructuredData } from '@/components/seo/PageStructuredData';
import { PinPreviewSection } from '@/components/seo/PinPreviewSection';
import { PLANNER_TEMPLATES } from '@/lib/planner/templateCatalog';
import { BEISPIELE_HUB } from '@/lib/seo/content/beispiele/hub';
import { pinCardsForPath } from '@/lib/seo/pinCards';

/**
 * app/beispiele/page.tsx — Hub der Planer-Vorlagen.
 *
 * Die Karten, Vergleichswerte und SVG-Vorschauen kommen direkt aus
 * `PLANNER_TEMPLATES` (`lib/planner/templateCatalog.ts`) und den Graphen in
 * `TEMPLATES_DICT`. Detailseiten liegen unter `app/beispiele/[slug]/page.tsx`.
 */
export const metadata: Metadata = metadataFor(BEISPIELE_HUB);

const CARD_BADGE: Record<BeispielVorlageId, string> = {
  minimalist: '12 V · Einstieg',
  kastenwagen: '12 V · Allrounder',
  autark: '12 V · Winter & Autark',
  'autark-24v': '24 V · Hochleistung',
  'autark-48v': '48 V · Schwerlast',
  'nvs-230v': '12 V · 230 V NVS',
  'ebl-retrofit': '12 V · EBL-Nachrüstung',
  'powerstation-hybrid': '12 V · Powerstation Hybrid',
};

const CARD_GUIDES: Partial<Record<BeispielVorlageId, readonly BeispieleCardLink[]>> = {
  minimalist: [{ href: '/camper-elektrik/vw-t6/', label: 'VW T6 & T6.1' }],
  kastenwagen: [
    { href: '/camper-elektrik/fiat-ducato/', label: 'Fiat Ducato' },
    { href: '/camper-elektrik/mercedes-sprinter/', label: 'Mercedes Sprinter' },
    { href: '/camper-elektrik/ford-transit-crafter/', label: 'Transit & Crafter' },
  ],
  'nvs-230v': [{ href: '/camper-elektrik/netzvorrangschaltung/', label: 'NVS-Ratgeber' }],
  'ebl-retrofit': [{ href: '/camper-elektrik/ebl-integration/', label: 'EBL-Leitfaden' }],
  'powerstation-hybrid': [
    { href: '/camper-elektrik/powerstation-oder-festverbau/', label: 'Powerstation vs. Festverbau' },
  ],
};

function formatNumber(value: number): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: 0 });
}

function buildSpecStrip(k: ReturnType<typeof vorlagenKennwerte>): string {
  const parts: string[] = [k.batterySummary];
  if (k.solarWatts !== null) {
    parts.push(`${formatNumber(k.solarWatts)} W Solar`);
  }
  if (k.inverterWatts !== null) {
    parts.push(`${formatNumber(k.inverterWatts)} W WR`);
  } else if (!k.has230v) {
    parts.push('Ohne 230 V');
  } else if (k.isEbl) {
    parts.push('EBL-Integration');
  }
  parts.push(`${formatNumber(k.dailyEnergyWh)} Wh/Tag`);
  return parts.join(' · ');
}

function buildCards(): readonly BeispieleCardItem[] {
  return PLANNER_TEMPLATES.map((template) => {
    const id = template.id as BeispielVorlageId;
    if (!template.detailPath) {
      throw new Error(`Vorlage ${template.id} hat keinen detailPath.`);
    }
    const k = vorlagenKennwerte(id);
    return {
      id: template.id,
      label: template.label,
      description: template.description,
      badge: CARD_BADGE[id],
      href: template.href,
      detailPath: template.detailPath,
      specStrip: buildSpecStrip(k),
      systemVoltage: k.systemVoltage,
      batterySummary: k.batterySummary,
      solarWatts: k.solarWatts,
      inverterWatts: k.inverterWatts,
      dailyEnergyWh: k.dailyEnergyWh,
      componentCount: k.componentCount,
      cableCount: k.cableCount,
      has230v: k.has230v,
      isEbl: k.isEbl,
      isPowerstation: k.isPowerstation,
      thumbnail: vorlagenThumbnail(id),
      guideLinks: CARD_GUIDES[id] ?? [],
    };
  });
}

export default function BeispielePage() {
  const crumbs = breadcrumbsFor(BEISPIELE_HUB);
  const cards = buildCards();
  const pinCards = pinCardsForPath('/beispiele/');
  const nutzenSection = BEISPIELE_HUB.sections.find((section) => section.id === 'nutzen');

  return (
    <PageShell
      variant="article"
      breadcrumbs={crumbs}
      mainClassName="container-page w-full px-4 pt-3 pb-10 md:px-5 md:pt-8 md:pb-12"
    >
      <PageStructuredData
        path="/beispiele/"
        breadcrumbItems={crumbs}
        collectionItems={BEISPIELE_HUB.collection}
      />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 md:gap-11">
        <header className="border-b border-rule pb-3 md:pb-6">
          <p className="kicker">SCHALTPLAN-BEISPIELE</p>
          <h1 className="h1 mt-1 max-w-3xl md:mt-3">{BEISPIELE_HUB.h1}</h1>
          <p className="prose-measure mt-1.5 text-sm leading-snug text-ink-soft md:mt-4 md:text-lg md:leading-relaxed">
            {BEISPIELE_HUB.lead}
          </p>
        </header>

        <SiteSection
          id="karten"
          kicker="Schaltplan-Vorlagen"
          title={`Alle ${cards.length} Vorlagen`}
          aside={<span className="panel-title">{cards.length} VORLAGEN</span>}
          bodyClassName="mt-3 md:mt-4"
        >
          <BeispieleGalleryClient items={cards} />
        </SiteSection>

        {nutzenSection && (
          <SiteSection id="nutzen" kicker="Ablauf" title={nutzenSection.heading} bodyClassName="mt-3 md:mt-4">
            {nutzenSection.list && (
              <ol className="prose-measure list-decimal space-y-1 pl-5 text-xs leading-relaxed text-ink-soft sm:text-sm">
                {nutzenSection.list.items.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ol>
            )}
            {nutzenSection.links && nutzenSection.links.length > 0 && (
              <ul className="prose-measure mt-3 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-rule pt-2.5">
                {nutzenSection.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="inline-flex min-h-8 items-center text-xs font-medium text-ink underline underline-offset-4 hover:text-copper sm:text-sm"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SiteSection>
        )}

        <SiteSection
          id="weiter"
          kicker="Weiterführende Themen"
          title="Weiter im Thema"
          bodyClassName="mt-3 md:mt-4"
        >
          <ul className="grid grid-cols-2 gap-1.5 sm:gap-2.5 md:gap-3">
            {BEISPIELE_HUB.related.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="node-card group flex h-full items-center justify-between gap-1.5 rounded px-2.5 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide sm:gap-2 sm:px-3.5 sm:py-3 md:p-4"
                >
                  <span className="text-xs leading-snug font-semibold text-ink sm:text-sm">{link.label}</span>
                  <ArrowRight
                    className="h-3.5 w-3.5 shrink-0 text-copper transition-transform group-hover:translate-x-0.5 sm:h-4 sm:w-4"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </SiteSection>

        <PinPreviewSection pins={pinCards} />

        <section aria-labelledby="annahmen-titel" className="border-t border-rule pt-4">
          <h2 id="annahmen-titel" className="panel-title">
            Annahmen &amp; Grenzen
          </h2>
          <div className="prose-measure mt-2 space-y-1 text-xs leading-relaxed text-ink-soft">
            {BEISPIELE_HUB.assumptions?.map((text, index) => (
              <p key={`a-${index}`}>{text}</p>
            ))}
            {BEISPIELE_HUB.limits?.map((text, index) => (
              <p key={`l-${index}`}>{text}</p>
            ))}
          </div>
          <p className="caption-xs mt-2.5 text-ink-soft">
            Inhaltlicher Stand:{' '}
            <time dateTime={BEISPIELE_HUB.contentRevision}>{BEISPIELE_HUB.contentRevision}</time>. Keine
            fachliche Prüfung durch Dritte — Rechenwege, Quellen und Grenzen stehen offen, siehe{' '}
            <Link href="/ueber-12v-planer/" className="underline underline-offset-2 hover:text-ink">
              Über 12V-Planer
            </Link>
            .
          </p>
        </section>
      </div>
    </PageShell>
  );
}
