import type { Metadata } from 'next';

import { metadataFor } from '@/app/seoMetadata';
import { CalculatorRenderer } from '@/components/rechner/CalculatorRenderer';
import { SeoPage } from '@/components/seo/SeoPage';
import { RECHNER_LADEBOOSTER_CONTENT } from '@/lib/seo/content/rechner-ladebooster';

/** app/rechner/ladebooster/page.tsx — Rechner für Ladebooster-Größe und Lichtmaschinenlast. */
export const metadata: Metadata = metadataFor(RECHNER_LADEBOOSTER_CONTENT);

export default function LadeboosterRechnerPage() {
  return (
    <SeoPage
      page={RECHNER_LADEBOOSTER_CONTENT}
      calculatorSlots={{
        ladebooster: <CalculatorRenderer calculator="ladebooster" />,
      }}
    />
  );
}
