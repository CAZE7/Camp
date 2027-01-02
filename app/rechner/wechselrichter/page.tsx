import type { Metadata } from 'next';

import { metadataFor } from '@/app/seoMetadata';
import { CalculatorRenderer } from '@/components/rechner/CalculatorRenderer';
import { SeoPage } from '@/components/seo/SeoPage';
import { RECHNER_WECHSELRICHTER_CONTENT } from '@/lib/seo/content/rechner-wechselrichter';

/** app/rechner/wechselrichter/page.tsx — Rechner für Wechselrichter-Größe und Anlaufspitze. */
export const metadata: Metadata = metadataFor(RECHNER_WECHSELRICHTER_CONTENT);

export default function WechselrichterRechnerPage() {
  return (
    <SeoPage
      page={RECHNER_WECHSELRICHTER_CONTENT}
      calculatorSlots={{
        wechselrichter: <CalculatorRenderer calculator="wechselrichter" />,
      }}
    />
  );
}
