import type { Metadata } from 'next';

import { metadataFor } from '@/app/seoMetadata';
import { CalculatorRenderer } from '@/components/rechner/CalculatorRenderer';
import { SeoPage } from '@/components/seo/SeoPage';
import { KABELQUERSCHNITT_CONTENT } from '@/lib/seo/content/kabelquerschnitt';

/**
 * app/camper-elektrik/kabelquerschnitt/page.tsx — eigene statische Route für
 * den Kabelquerschnitt-Ratgeber mit eingebettetem Kabelquerschnitt-Rechner.
 *
 * Bewusst aus `app/camper-elektrik/[slug]/page.tsx` herausgelöst, damit der
 * Rechner-Client-Loader ausschließlich auf Seiten mit Rechner gebündelt wird
 * und nicht auf den übrigen 24 rechnerfreien `/camper-elektrik/*`-Seiten.
 */
export const metadata: Metadata = metadataFor(KABELQUERSCHNITT_CONTENT);

export default function KabelquerschnittPage() {
  return (
    <SeoPage
      page={KABELQUERSCHNITT_CONTENT}
      calculatorSlots={{
        kabelquerschnitt: <CalculatorRenderer calculator="kabelquerschnitt" />,
      }}
    />
  );
}
