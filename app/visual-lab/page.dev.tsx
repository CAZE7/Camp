import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight, Layers3, ScanLine } from 'lucide-react';

import { VISUAL_SCREENS, VISUAL_VARIANTS } from './model';

export const metadata: Metadata = {
  title: 'VIS-PR-01 · Industrial Premium Design Exploration',
  description: 'Isolierte visuelle Exploration für Camp. Keine Produktfreigabe.',
  robots: { index: false, follow: false },
};

export default function VisualLabIndex() {
  return (
    <main id="main" className="cp-lab-shell cp-index-shell">
      <header className="cp-studybar cp-studybar--index">
        <Link href="/visual-lab/" className="cp-study-brand" aria-label="Camp Visual Lab Übersicht">
          <span className="cp-study-brand__mark" aria-hidden="true">
            C
          </span>
          <span>
            Camp <span className="cp-study-brand__slash">/</span> Visual Lab
          </span>
        </Link>
        <span className="cp-study-label">
          VIS-PR-01 <span>·</span> Industrial Premium
        </span>
      </header>

      <section className="cp-index-intro" aria-labelledby="cp-index-title">
        <div className="cp-index-kicker">
          <ScanLine aria-hidden="true" /> VISUELLE EXPLORATION · PHASE A—E
        </div>
        <h1 id="cp-index-title">
          Drei Richtungen.
          <br />
          <em>Ein echtes Camp.</em>
        </h1>
        <p className="cp-index-lead">
          Dieselben vier Camp-Aufgaben, dieselben Inhalte und Zustände — in drei eigenständigen Ausprägungen
          von Industrial Premium. Öffne jede Route, vergleiche in Ruhe und kombiniere Elemente nach Bereich.
        </p>
        <div className="cp-no-approval" role="note">
          <span className="cp-no-approval__mark" aria-hidden="true">
            <Layers3 />
          </span>
          <p>
            <strong>Exploration, keine Auswahl.</strong> Keine Variante, Farbwelt oder produktive Gestaltung
            ist freigegeben. Die Produktseiten, Tokens und Berechnungslogik bleiben unverändert.
          </p>
        </div>
      </section>

      <section className="cp-variant-grid" aria-label="Die drei Designrichtungen">
        {VISUAL_VARIANTS.map((variant) => (
          <article className="cp-variant-card" data-variant={variant.id} key={variant.id}>
            <div className={`cp-mini-preview cp-mini-preview--${variant.id}`} aria-hidden="true">
              <div className="cp-mini-preview__top">
                <span />
                <span />
                <span />
              </div>
              <div className="cp-mini-preview__body">
                <div className="cp-mini-preview__copy">
                  <i />
                  <b />
                  <b />
                  <small />
                </div>
                <div className="cp-mini-preview__diagram">
                  <span className="cp-mini-node cp-mini-node--one" />
                  <span className="cp-mini-node cp-mini-node--two" />
                  <span className="cp-mini-node cp-mini-node--three" />
                  <span className="cp-mini-wire cp-mini-wire--one" />
                  <span className="cp-mini-wire cp-mini-wire--two" />
                </div>
              </div>
              <div className="cp-mini-preview__foot">
                <span />
                <span />
                <span />
              </div>
            </div>
            <div className="cp-variant-card__header">
              <span className="cp-variant-letter">{variant.label}</span>
              <p className="cp-variant-signature">{variant.signature}</p>
            </div>
            <h2>{variant.name}</h2>
            <p className="cp-variant-summary">{variant.concept}</p>
            <nav className="cp-variant-routes" aria-label={`${variant.name}: Prototypseiten`}>
              {VISUAL_SCREENS.map((screen) => (
                <Link href={`/visual-lab/${variant.id}/${screen.id}/`} key={screen.id}>
                  <span>{screen.label}</span>
                  <ArrowUpRight aria-hidden="true" />
                </Link>
              ))}
            </nav>
          </article>
        ))}
      </section>

      <section className="cp-feedback-guide" aria-labelledby="cp-feedback-title">
        <div>
          <p className="cp-index-kicker">RÜCKMELDUNG · BAUSTEINWEISE</p>
          <h2 id="cp-feedback-title">Du kannst mischen.</h2>
          <p>
            Eine Entscheidung muss nicht für alle Flächen gelten. Nenne einfach Variante, Seite und Element —
            zum Beispiel „Navigation A, Rechner C, Planer-Arbeitsfläche B“ — und beschreibe die gewünschte
            Änderung.
          </p>
        </div>
        <div className="cp-feedback-fields" aria-label="Mögliche Vergleichsbereiche">
          <span>Navigation</span>
          <span>Redaktion</span>
          <span>Rechner</span>
          <span>Canvas</span>
          <span>Inspector</span>
          <span>Typografie</span>
          <span>Zustände</span>
        </div>
      </section>

      <footer className="cp-index-footer">
        <p>
          Repräsentative Seiten: <code>/</code> · <code>/camper-elektrik/spannungsabfall/</code> ·{' '}
          <code>/rechner/spannungsabfall-12v/</code> · <code>/planer/</code>
        </p>
        <p>Browsermatrix: 1440 × 900 · 1024 × 768 · 768 × 1024 · 390 × 844</p>
      </footer>
    </main>
  );
}
