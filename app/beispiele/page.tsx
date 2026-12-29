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
import { breadcrumbsFor } from '@/components/seo/breadcrumbsFor';
import { PageStructuredData } from '@/components/seo/PageStructuredData';
import { PinPreviewSection } from '@/components/seo/PinPreviewSection';
import { PLANNER_TEMPLATES } from '@/lib/planner/templateCatalog';
import { BEISPIELE_HUB } from '@/lib/seo/content/beispiele/hub';
import { pinCardsForPath } from '@/lib/seo/pinCards';

/**
 * app/beispiele/page.tsx — Hub der sieben Planer-Vorlagen.
 *
 * Die Karten und ihre Kennwerte kommen direkt aus `PLANNER_TEMPLATES`
 * (`lib/planner/templateCatalog.ts`) und den Graphen in `TEMPLATES_DICT`.
 * Detailseiten liegen unter `app/beispiele/[slug]/page.tsx`.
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

function buildSpecStrip(templateId: BeispielVorlageId): {
  specStrip: string;
  systemVoltage: 12 | 24 | 48;
  has230v: boolean;
  isEbl: boolean;
  isPowerstation: boolean;
} {
  const k = vorlagenKennwerte(templateId);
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
  return {
    specStrip: parts.join(' · '),
    systemVoltage: k.systemVoltage,
    has230v: k.has230v,
    isEbl: k.isEbl,
    isPowerstation: k.isPowerstation,
  };
}

function buildCards(): readonly BeispieleCardItem[] {
  return PLANNER_TEMPLATES.map((template) => {
    const id = template.id as BeispielVorlageId;
    if (!template.detailPath) {
      throw new Error(`Vorlage ${template.id} hat keinen detailPath.`);
    }
    const specs = buildSpecStrip(id);
    return {
      id: template.id,
      label: template.label,
      description: template.description,
      badge: CARD_BADGE[id],
      href: template.href,
      detailPath: template.detailPath,
      specStrip: specs.specStrip,
      systemVoltage: specs.systemVoltage,
      has230v: specs.has230v,
      isEbl: specs.isEbl,
      isPowerstation: specs.isPowerstation,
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
      mainClassName="container-page w-full px-4 pt-4 pb-12 md:px-5 md:pt-8"
    >
      <PageStructuredData
        path="/beispiele/"
        breadcrumbItems={crumbs}
        collectionItems={BEISPIELE_HUB.collection}
      />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 md:gap-14">
        <header className="border-b border-rule pb-6">
          <p className="kicker">SCHALTPLAN-BEISPIELE</p>
          <h1 className="h1 mt-4 max-w-3xl">{BEISPIELE_HUB.h1}</h1>
          <p className="prose-measure mt-5 text-base leading-relaxed text-ink-soft md:text-lg">
            {BEISPIELE_HUB.lead}
          </p>
        </header>

        <SiteSection
          id="karten"
          kicker="VORLAGEN // SCHALTPLÄNE"
          title={`Alle ${cards.length} Vorlagen`}
          aside={<span className="panel-title">{cards.length} VORLAGEN</span>}
        >
          <BeispieleGalleryClient items={cards} />
        </SiteSection>

        {nutzenSection && (
          <SiteSection id="nutzen" kicker="ABLAUF // ANPASSEN" title={nutzenSection.heading}>
            {nutzenSection.list && (
              <ol className="prose-measure list-decimal space-y-2 pl-5 text-sm leading-relaxed text-ink-soft">
                {nutzenSection.list.items.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ol>
            )}
            {nutzenSection.links && nutzenSection.links.length > 0 && (
              <ul className="prose-measure mt-5 space-y-2">
                {nutzenSection.links.map((link) => (
                  <li key={link.href} className="border-t border-rule pt-2">
                    <Link
                      href={link.href}
                      className="text-sm font-medium text-ink underline-offset-2 hover:underline"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SiteSection>
        )}

        <SiteSection id="weiter" kicker="WEITER // THEMEN" title="Weiter im Thema">
          <ul className="grid gap-3 md:grid-cols-2">
            {BEISPIELE_HUB.related.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="node-card group flex h-full items-center justify-between gap-2 rounded p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
                >
                  <span className="text-sm font-semibold text-ink">{link.label}</span>
                  <ArrowRight
                    className="h-4 w-4 shrink-0 text-copper transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </SiteSection>

        <PinPreviewSection pins={pinCards} />

        <section aria-labelledby="annahmen-titel" className="border-t border-rule pt-6">
          <h2 id="annahmen-titel" className="panel-title">
            Annahmen &amp; Grenzen
          </h2>
          <div className="prose-measure mt-3 space-y-2 text-xs leading-relaxed text-ink-soft">
            {BEISPIELE_HUB.assumptions?.map((text, index) => (
              <p key={`a-${index}`}>{text}</p>
            ))}
            {BEISPIELE_HUB.limits?.map((text, index) => (
              <p key={`l-${index}`}>{text}</p>
            ))}
          </div>
          <p className="caption-xs mt-4 text-ink-soft">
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
