import type { Metadata } from 'next';

import { metadataFor } from '@/app/seoMetadata';
import { RechnerLeiste } from '@/components/seo/RechnerLeiste';
import { RechnerSchaltplanKarte } from '@/components/seo/RechnerSchaltplanKarte';
import { SeoPage } from '@/components/seo/SeoPage';
import { RECHNER_HUB_CONTENT } from '@/lib/seo/content/rechner-hub';

/** app/rechner/page.tsx — Übersicht aller Rechenwerkzeuge der Auslieferung. */
export const metadata: Metadata = metadataFor(RECHNER_HUB_CONTENT);

export default function RechnerPage() {
  return (
    <SeoPage
      page={RECHNER_HUB_CONTENT}
      afterHeader={
        <div className="space-y-6">
          <RechnerSchaltplanKarte />
          <RechnerLeiste variant="inline" />
        </div>
      }
    />
  );
}
