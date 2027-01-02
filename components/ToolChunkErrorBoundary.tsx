'use client';

import type { ReactNode } from 'react';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { isChunkLoadError } from '@/lib/chunkLoadError';

export type ToolChunkErrorBoundaryProps = {
  children: ReactNode;
  toolName: string;
  preservedContent?: ReactNode;
  titleHeading?: ReactNode;
  variant?: 'panel' | 'tool' | 'planner';
  preservePlanNotice?: boolean;
};

const BTN_PRIMARY =
  'inline-flex min-h-11 items-center justify-center rounded bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';
const BTN_SECONDARY =
  'inline-flex min-h-11 items-center justify-center rounded border border-control-border bg-surface-raised px-4 py-2 text-sm font-medium text-ink hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

function reloadPage(): void {
  if (typeof window !== 'undefined') window.location.reload();
}

/**
 * Lokale Fehlergrenze für lazy nachgeladene Werkzeuge.
 */
export function ToolChunkErrorBoundary({
  children,
  toolName,
  preservedContent,
  titleHeading,
  variant = 'panel',
  preservePlanNotice = false,
}: ToolChunkErrorBoundaryProps) {
  const isPlanner = variant === 'planner';
  const isTool = variant === 'tool';

  return (
    <ErrorBoundary
      fallback={(reset, error) => {
        const chunkError = isChunkLoadError(error);
        const heading = chunkError
          ? `Der ${toolName} konnte nicht geladen werden.`
          : `Im ${toolName} ist ein unerwarteter Fehler aufgetreten.`;
        const planNote = preservePlanNotice ? ' Dein lokal gespeicherter Plan bleibt dabei erhalten.' : '';
        const description = chunkError
          ? `Ein Modul konnte nicht geladen werden – etwa wegen einer Verbindungsstörung oder einer neuen Version der Seite.${planNote || ' Lade die Seite neu, um den aktuellen Stand abzurufen.'}`
          : `Die Ansicht konnte nicht dargestellt werden.${planNote} Lade die Seite neu oder versuche es erneut.`;

        const card = (
          <>
            <p className={isPlanner ? 'panel-title' : 'kicker text-ink-soft'}>
              {isPlanner ? 'Fehlerschutz' : 'Ladehinweis'}
            </p>
            <p className="mt-1.5 text-base font-semibold text-ink">{heading}</p>
            <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-ink-soft">{description}</p>
            <div
              className={`mt-4 flex flex-wrap items-center gap-3 ${isPlanner || isTool ? 'justify-center' : ''}`}
            >
              <button
                type="button"
                data-testid="tool-chunk-error-reload"
                onClick={reloadPage}
                className={isPlanner ? 'cad-btn cad-btn--primary min-h-11 px-3' : BTN_PRIMARY}
              >
                Seite neu laden
              </button>
              {!chunkError && (
                <button
                  type="button"
                  data-testid="tool-chunk-error-retry"
                  onClick={reset}
                  className={isPlanner ? 'cad-btn cad-btn--line min-h-11 px-3' : BTN_SECONDARY}
                >
                  Erneut versuchen
                </button>
              )}
            </div>
          </>
        );

        if (isPlanner) {
          return (
            <div
              role="alert"
              data-testid="tool-chunk-error-fallback"
              className="flex min-h-[320px] w-full flex-1 flex-col items-center justify-center bg-background p-6 text-center"
            >
              {card}
            </div>
          );
        }

        return (
          <div className={isTool ? 'flex min-h-[50vh] flex-col' : 'space-y-4'}>
            {titleHeading}
            <div
              role="alert"
              data-testid="tool-chunk-error-fallback"
              className={
                isTool
                  ? 'flex flex-1 flex-col items-center justify-center bg-paper px-6 py-12 text-center'
                  : 'border border-rule bg-bone p-5 md:p-6'
              }
            >
              {isTool ? <div className="w-full max-w-lg border border-rule bg-bone p-6">{card}</div> : card}
            </div>
            {preservedContent}
          </div>
        );
      }}
    >
      {children}
    </ErrorBoundary>
  );
}
