import { PageShell } from '@/components/brand/PageShell';
import { DACH_CRUMBS } from '@/components/seo/toolCrumbs';

import { DachPlanerClient } from './DachPlanerClient';
import { DachSeoContent } from './DachSeoContent';

/**
 * app/tools/dach/page.tsx — Server-Komponente für `/tools/dach/`.
 *
 * Oben liegt der interaktive Dach-Planer (React Flow, Client-Komponente),
 * darunter folgt die statisch vorgerenderte Fachdokumentation (`DachSeoContent`:
 * Methodik, Safe-Zone-Randabstände, Fahrzeug-Dachmaße und FAQ).
 */
export default function DachPlanerPage() {
  return (
    <PageShell variant="tool" breadcrumbs={DACH_CRUMBS}>
      <DachPlanerClient />
      <DachSeoContent />
    </PageShell>
  );
}
