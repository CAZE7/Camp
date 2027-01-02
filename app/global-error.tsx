'use client';

import './globals.css';

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const handlePageReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  return (
    <html lang="de">
      <body className="min-h-dvh bg-paper font-sans text-ink">
        <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center px-5 py-16">
          <div
            role="alert"
            data-testid="global-error-fallback"
            className="border border-rule bg-bone p-6 sm:p-8"
          >
            <p className="kicker">Fehlerschutz</p>
            <h1 className="h1 mt-3">Die Anwendung konnte nicht geladen werden.</h1>
            <p className="mt-3 text-base text-ink-soft">
              Ein unerwarteter Fehler hat den Seitenaufbau unterbrochen. Lade die Seite neu, versuche es
              erneut oder kehre zur Startseite zurück.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-testid="global-error-reload"
                onClick={handlePageReload}
                className="inline-flex min-h-11 items-center justify-center border border-ink bg-ink px-4 py-2 text-sm font-semibold text-paper hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
              >
                Seite neu laden
              </button>
              <button
                type="button"
                data-testid="global-error-retry"
                onClick={reset}
                className="inline-flex min-h-11 items-center justify-center border border-control-border bg-paper px-4 py-2 text-sm font-medium text-ink hover:bg-bone focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
              >
                Erneut versuchen
              </button>
              <a
                href="/"
                className="inline-flex min-h-11 items-center justify-center border border-control-border bg-paper px-4 py-2 text-sm font-medium text-ink hover:bg-bone focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
              >
                Zur Startseite
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
