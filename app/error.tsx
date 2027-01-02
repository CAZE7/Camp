'use client';

import Link from 'next/link';
import { PageShell } from '@/components/brand/PageShell';
import { Button } from '@/components/ui/button';
import { isChunkLoadError } from '@/lib/chunkLoadError';

const LINKS = [
  { href: '/', label: 'Zur Startseite' },
  { href: '/planer/', label: 'Schaltplan' },
  { href: '/rechner/', label: 'Alle Rechner' },
  { href: '/tools/dach/', label: 'Dach-Planer' },
  { href: '/tools/heizung/', label: 'Heizlast' },
];

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const chunkError = isChunkLoadError(error);
  const handlePageReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  return (
    <PageShell variant="article" center mainClassName="mx-auto w-full max-w-2xl px-5 py-16">
      <div role="alert" data-testid="app-error-fallback">
        <p className="kicker">Fehlerschutz</p>
        <h1 className="h1 mt-3">Etwas ist schiefgelaufen.</h1>
        <p className="mt-3 text-base text-ink-soft">
          {chunkError
            ? 'Ein Seitenmodul konnte nicht geladen werden – zum Beispiel nach einer Aktualisierung oder bei instabiler Verbindung. Lade die Seite neu, um den aktuellen Stand abzurufen.'
            : 'Beim Laden dieser Ansicht ist ein unerwarteter Fehler aufgetreten. Du kannst die Seite neu laden, es erneut versuchen oder direkt zu einem der Werkzeuge wechseln.'}
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant={chunkError ? 'default' : 'outline'}
            data-testid="app-error-reload"
            onClick={handlePageReload}
            className="min-h-11"
          >
            Seite neu laden
          </Button>
          <Button
            type="button"
            variant={chunkError ? 'outline' : 'default'}
            data-testid="app-error-retry"
            onClick={reset}
            className="min-h-11"
          >
            Erneut versuchen
          </Button>
        </div>

        <ul className="mt-8 divide-y divide-rule border border-rule bg-bone">
          {LINKS.map((link) => (
            <li key={link.href}>
              <Link
                href={link.href}
                className="flex min-h-14 items-center justify-between px-5 py-3 text-sm hover:bg-paper focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none focus-visible:ring-inset"
              >
                <span className="font-medium text-ink">{link.label}</span>
                <span aria-hidden="true" className="text-copper">
                  →
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </PageShell>
  );
}
