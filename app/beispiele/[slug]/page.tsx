import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { metadataFor } from '@/app/seoMetadata';
import { beispielVorlageIdForPath, hydrateBeispielPage } from '@/components/seo/beispielAusVorlage';
import { BeispielSchaltplanVorschau } from '@/components/seo/BeispielSchaltplanVorschau';
import { SeoPage } from '@/components/seo/SeoPage';
import { AUTARK_24V_CONTENT } from '@/lib/seo/content/beispiele/autark-24v';
import { AUTARKER_KASTENWAGEN_CONTENT } from '@/lib/seo/content/beispiele/autarker-kastenwagen';
import { EBL_NACHRUESTUNG_CONTENT } from '@/lib/seo/content/beispiele/ebl-nachruestung';
import { EXPEDITION_48V_CONTENT } from '@/lib/seo/content/beispiele/expedition-48v';
import { GROSSES_AUTARK_CONTENT } from '@/lib/seo/content/beispiele/grosses-autark-setup';
import { NETZVORRANGSCHALTUNG_230V_CONTENT } from '@/lib/seo/content/beispiele/netzvorrangschaltung-230v';
import { POWERSTATION_HYBRID_CONTENT } from '@/lib/seo/content/beispiele/powerstation-hybrid';
import { WOCHENEND_CAMPER_CONTENT } from '@/lib/seo/content/beispiele/wochenend-camper';
import type { SeoPageContent } from '@/lib/seo/types';

/**
 * Detailseiten der Beispiel-Schaltpläne. Tabellen und die Tagesenergie
 * kommen aus der jeweiligen Planer-Vorlage, nicht aus abgetippten Zahlen.
 */

const SEITEN: readonly SeoPageContent[] = [
  WOCHENEND_CAMPER_CONTENT,
  AUTARKER_KASTENWAGEN_CONTENT,
  GROSSES_AUTARK_CONTENT,
  AUTARK_24V_CONTENT,
  EXPEDITION_48V_CONTENT,
  NETZVORRANGSCHALTUNG_230V_CONTENT,
  EBL_NACHRUESTUNG_CONTENT,
  POWERSTATION_HYBRID_CONTENT,
];

export function generateStaticParams(): { slug: string }[] {
  return SEITEN.map((page) => ({ slug: page.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const page = SEITEN.find((item) => item.slug === slug);
  if (!page) return {};
  return metadataFor(page);
}

export default async function BeispielSeite({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = SEITEN.find((item) => item.slug === slug);
  if (!page) notFound();
  const templateId = beispielVorlageIdForPath(page.path);
  return (
    <SeoPage
      page={hydrateBeispielPage(page)}
      afterHeader={
        templateId ? <BeispielSchaltplanVorschau templateId={templateId} title={page.h1} /> : undefined
      }
    />
  );
}
