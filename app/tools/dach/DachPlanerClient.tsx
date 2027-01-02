'use client';

import dynamic from 'next/dynamic';
import { ToolChunkErrorBoundary } from '@/components/ToolChunkErrorBoundary';

function DachPlanerHeaderBar() {
  return (
    <div className="border-b border-rule bg-bone px-5 py-3">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
        <h1 className="font-outfit font-display text-xl font-semibold text-ink md:text-2xl">Dach-Planer</h1>
      </div>
    </div>
  );
}

/**
 * Ladezustand des Dach-Planers, solange der React-Flow-Chunk nachgeladen wird.
 *
 * Hält die `<h1>`-Überschrift und eine ruhige Statusmeldung im statischen HTML,
 * sodass Seitenrahmen, Überschrift und Fachdokumentation sofort erscheinen,
 * während `@xyflow/react` samt Stylesheet erst clientseitig geladen wird.
 */
function DachPlanerLoading() {
  return (
    <div className="flex min-h-[78vh] flex-col">
      <DachPlanerHeaderBar />
      <div className="flex min-h-[60vh] flex-1 flex-col items-center justify-center gap-4 bg-paper px-6 text-center">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-moss" aria-hidden="true" />
        <p role="status" className="max-w-md text-sm leading-relaxed text-ink-soft">
          Der interaktive Dach-Planer lädt: Fahrzeugauswahl, Safe-Zone-Prüfung und Zeichenfläche erscheinen,
          sobald das Modul bereit ist.
        </p>
      </div>
    </div>
  );
}

const DynamicDachPlanerInner = dynamic(() => import('./DachPlanerInner'), {
  ssr: false,
  loading: () => <DachPlanerLoading />,
});

export function DachPlanerClient() {
  return (
    <ToolChunkErrorBoundary toolName="Dach-Planer" variant="tool" titleHeading={<DachPlanerHeaderBar />}>
      <DynamicDachPlanerInner />
    </ToolChunkErrorBoundary>
  );
}
