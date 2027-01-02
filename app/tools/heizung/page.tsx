import { PageShell } from '@/components/brand/PageShell';
import { HEIZUNG_CRUMBS } from '@/components/seo/toolCrumbs';

import { HeizungRechnerClient } from './HeizungRechnerClient';
import { HeizungSeoContent } from './HeizungSeoContent';

/**
 * app/tools/heizung/page.tsx — Server-Komponente für `/tools/heizung/`.
 *
 * Oben liegt der interaktive Heizlast-Rechner (Client-Komponente), darunter
 * folgt die statisch vorgerenderte Fachdokumentation (`HeizungSeoContent`:
 * Thermodynamik-Modell, Heizgeräte-Katalog und FAQ).
 */
export default function HeatingCalculatorPage() {
  return (
    <PageShell variant="tool" breadcrumbs={HEIZUNG_CRUMBS} mainClassName="pb-16 print:pb-0">
      <HeizungRechnerClient />
      <HeizungSeoContent />
    </PageShell>
  );
}
