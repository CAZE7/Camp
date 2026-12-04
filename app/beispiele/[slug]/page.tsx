import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { metadataFor } from '@/app/seoMetadata';
import { mitVorlagenTabellen, type BeispielVorlageId } from '@/components/seo/beispielAusVorlage';
import { SeoPage } from '@/components/seo/SeoPage';
import { AUTARKER_KASTENWAGEN_CONTENT } from '@/lib/seo/content/beispiele/autarker-kastenwagen';
import { GROSSES_AUTARK_CONTENT } from '@/lib/seo/content/beispiele/grosses-autark-setup';
import { WOCHENEND_CAMPER_CONTENT } from '@/lib/seo/content/beispiele/wochenend-camper';
import type { SeoPageContent } from '@/lib/seo/types';

/**
 * Detailseiten der Beispiel-Schaltpläne. Tabellen und die Tagesenergie
 * kommen aus der jeweiligen Planer-Vorlage, nicht aus abgetippten Zahlen.
 */

const SEITEN: readonly { page: SeoPageContent; templateId: BeispielVorlageId }[] = [
  { page: WOCHENEND_CAMPER_CONTENT, templateId: 'minimalist' },
  { page: AUTARKER_KASTENWAGEN_CONTENT, templateId: 'kastenwagen' },
  { page: GROSSES_AUTARK_CONTENT, templateId: 'autark' },
];

export function generateStaticParams(): { slug: string }[] {
  return SEITEN.map(({ page }) => ({ slug: page.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const entry = SEITEN.find((item) => item.page.slug === slug);
  if (!entry) return {};
  return metadataFor(entry.page);
}

export default async function BeispielSeite({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const entry = SEITEN.find((item) => item.page.slug === slug);
  if (!entry) notFound();
  return <SeoPage page={mitVorlagenTabellen(entry.page, entry.templateId)} />;
}
