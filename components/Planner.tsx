'use client';

import Link from 'next/link';
import dynamic from 'next/dynamic';

/**
 * components/Planner.tsx — Zugang zur Zeichenanwendung.
 *
 * Der Planer ist eine reine Client-Anwendung (React Flow, Zustand, lokale
 * Persistenz); sie wird deshalb nicht serverseitig gerendert. Was der Server
 * stattdessen ausliefert, ist dieser Startbildschirm: Er ist kein Platzhalter,
 * sondern der Zustand, den ein Besuch auf langsamer Verbindung tatsächlich
 * sieht — mit derselben Aussage, die auch die Seite trägt (was der Planer tut,
 * wo der Plan liegt) und einem Weg zurück auf die Website, solange die
 * Menüleiste der Anwendung noch nicht da ist.
 *
 * Zwei Zusicherungen hängen an diesem Text, beide maschinell geprüft
 * (`scripts/seo/auditExport.ts`):
 *   - `hauptinhalt-duenn`: Eine indexierbare Seite braucht sichtbaren Inhalt im
 *     `<main>` der Auslieferung. Die Anwendungsroute rendert außer der
 *     screenreader-Überschrift nur diesen Zustand statisch.
 *   - `seite-ohne-outbound`: Jede indexierbare Seite verlinkt mindestens eine
 *     andere. Der Verweis unten ist derselbe, den die Menüleiste nach der
 *     Hydration trägt.
 */
function PlannerStartScreen() {
  return (
    <div data-testid="planner-ssr-header" className="flex h-dvh w-full flex-col bg-paper text-ink">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-rule bg-surface-panel px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="font-mono text-sm font-semibold tracking-tight text-ink underline-offset-4 hover:underline"
          >
            12V-Planer
          </Link>
          <span className="panel-title border border-rule px-2 py-0.5">12V · 24V · 48V · 230V</span>
        </div>
        <nav
          aria-label="Planer-Kontext"
          className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-soft"
        >
          <Link href="/beispiele/" className="underline-offset-4 hover:text-ink hover:underline">
            Schaltplan-Beispiele
          </Link>
          <Link href="/rechner/" className="underline-offset-4 hover:text-ink hover:underline">
            Rechner
          </Link>
          <a href="#planer-anleitung-titel" className="underline-offset-4 hover:text-ink hover:underline">
            Anleitung &amp; FAQ
          </a>
        </nav>
      </header>

      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center gap-6 px-6 py-8">
        <div>
          <p className="kicker">12V-PLANER // INTERAKTIVER SCHALTPLAN</p>
          <p className="h1 mt-3 max-w-3xl">Camper-Schaltplan kostenlos erstellen</p>
          <p className="prose-measure mt-4 text-base leading-relaxed text-ink-soft">
            Interaktiver Elektroplaner für 12V-, 24V-, 48V- und 230V-Anlagen im Camper: 105 Hardware-Presets,
            40 Prüfregeln nach DIN VDE 0298-4, automatische Verdrahtung, Kabelquerschnitte und Stückliste —
            lokal im Browser ohne Konto.
          </p>
        </div>

        <div
          role="status"
          aria-live="polite"
          className="max-w-2xl rounded border border-rule bg-surface-panel p-4 text-sm leading-relaxed text-ink-soft"
        >
          <p className="font-medium text-ink">Interaktive Zeichenfläche wird vorbereitet</p>
          <p className="mt-1">
            Der 12V-Planer lädt: Bauteilkatalog, Zeichenfläche und Stückliste erscheinen, sobald das Modul
            bereit ist. Dein Plan bleibt lokal im Browser — ohne Konto, ohne Server.
          </p>
          <p className="mt-3">
            <Link
              href="/elektrik-planung/"
              className="font-medium text-ink underline underline-offset-4 hover:text-ink-soft"
            >
              Zur Seite „Camper-Elektrik berechnen“
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

const DynamicPlannerInner = dynamic(() => import('./PlannerInner'), {
  ssr: false,
  loading: () => <PlannerStartScreen />,
});

export default function Planner() {
  return <DynamicPlannerInner />;
}
