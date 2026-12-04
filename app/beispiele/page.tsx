import type { Metadata } from 'next';

import { metadataFor } from '@/app/seoMetadata';
import { SeoPage } from '@/components/seo/SeoPage';
import { BEISPIELE_HUB } from '@/lib/seo/content/beispiele/hub';

/**
 * app/beispiele/page.tsx — Hub der drei Planer-Vorlagen.
 *
 * Die Karten und der CollectionPage-Knoten kommen aus demselben Inhalt.
 * Detailseiten liegen unter `app/beispiele/[slug]/page.tsx`.
 */
export const metadata: Metadata = metadataFor(BEISPIELE_HUB);

export default function BeispielePage() {
  return <SeoPage page={BEISPIELE_HUB} />;
}
