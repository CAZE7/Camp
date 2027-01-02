import type { Metadata } from 'next';

import { metadataFor } from '@/app/seoMetadata';
import { CalculatorRenderer } from '@/components/rechner/CalculatorRenderer';
import { SeoPage } from '@/components/seo/SeoPage';
import { BATTERIE_CONTENT } from '@/lib/seo/content/batterie';

/**
 * app/camper-elektrik/batterie/page.tsx — eigene statische Route für den
 * Batterie-Ratgeber mit eingebettetem Batteriekapazitäts-Rechner.
 *
 * Bewusst aus `app/camper-elektrik/[slug]/page.tsx` herausgelöst, damit der
 * Rechner-Client-Loader ausschließlich auf Seiten mit Rechner gebündelt wird
 * und nicht auf den übrigen 24 rechnerfreien `/camper-elektrik/*`-Seiten.
 */
export const metadata: Metadata = metadataFor(BATTERIE_CONTENT);

export default function BatteriePage() {
  return (
    <SeoPage
      page={BATTERIE_CONTENT}
      calculatorSlots={{
        batteriekapazitaet: <CalculatorRenderer calculator="batteriekapazitaet" />,
      }}
    />
  );
}
