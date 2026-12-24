'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { FileDiff } from 'lucide-react';

import { DESIGN_2_SCREENS, type Design2ScreenId } from './model';
import { PlanerScreen } from './screen-planer';
import { RatgeberScreen } from './screen-ratgeber';
import { RechnerScreen } from './screen-rechner';
import { StartScreen } from './screen-start';

/**
 * Rahmen der Design-2-Studie: eine Studienleiste mit den fünf Ansichten und
 * darunter eine einzige Meta-Zeile (Route, Viewport, Raster, Inhaltsherkunft).
 * Der Prototyp beginnt unterhalb dieser Zeile und ist wie ein Bildschirmrand
 * gefasst, damit sichtbar bleibt: das hier ist eine Ansicht, keine Produktseite.
 *
 * Auf der Anwendungsroute ist der Chrom zusätzlich verdichtet (`.d2-note--compact`)
 * und die Leiste füllt den Bildschirm — sonst wäre die CAD-Shell 90 px niedriger
 * als das Produkt und damit nicht vergleichbar.
 */
export default function Design2Prototype({ screen }: { screen: Design2ScreenId }) {
  const [viewport, setViewport] = useState('—');
  const isApp = screen === 'planer';

  useEffect(() => {
    const update = () => setViewport(`${window.innerWidth} × ${window.innerHeight}`);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  return (
    <main
      id="main"
      className={`d2 d2-frame ${isApp ? 'd2-frame--app' : ''}`}
      data-ds2-screen={screen}
      data-ds2="study-frame"
    >
      <div className="d2-studybar">
        <Link className="d2-studybar__brand" href="/design-2/" aria-label="Camp DS 2.0 — Systemtafel">
          <span className="d2-studybar__mark" aria-hidden="true">
            2.0
          </span>
          <span>
            Camp <span style={{ color: 'var(--d2-ink-3)' }}>/</span> Werkbank
          </span>
        </Link>
        <nav className="d2-studybar__nav" aria-label="Seiten der Studie">
          <Link href="/design-2/" aria-current={screen === 'system' ? 'page' : undefined}>
            Systemtafel
          </Link>
          {DESIGN_2_SCREENS.map((item) => (
            <Link key={item.id} href={item.route} aria-current={screen === item.id ? 'page' : undefined}>
              {item.label}
            </Link>
          ))}
        </nav>
        <span className="d2-studybar__id">
          DS-2.0 · Industrial Premium · <span style={{ color: 'var(--d2-ink-3)' }}>Vorschlag</span>
        </span>
        <span className="d2-studybar__flag">Nicht freigegeben</span>
      </div>

      <p className={`d2-note ${isApp ? 'd2-note--compact' : ''}`} role="note">
        <span>
          <strong>Vorschlag, keine Freigabe.</strong> Isolierter Prototyp — nicht Variante A, B oder C des
          Visual Labs. Produktseiten, Tokens, Routing und elektrische Rechnung sind unverändert.
        </span>
        <span className="d2-note__route">
          <FileDiff size={14} aria-hidden="true" />
          <span className="d2-mono-id">
            /design-2/{screen}/ · Viewport {viewport} · Raster 4 px
          </span>
        </span>
        <span className="d2-note__short">
          <strong>Vorschlag, keine Freigabe.</strong> {`/design-2/${screen}/`}
        </span>
        <span className="d2-note__src">Inhalt wie im Bestand: {contentSourceFor(screen)}</span>
      </p>

      <div className="d2-frame__body">
        {screen === 'start' ? <StartScreen /> : null}
        {screen === 'ratgeber' ? <RatgeberScreen /> : null}
        {screen === 'rechner' ? <RechnerScreen /> : null}
        {screen === 'planer' ? <PlanerScreen /> : null}
      </div>
    </main>
  );
}

/** Beleg der Vergleichbarkeit: dieselbe Inhaltsherkunft wie die Produktseite. */
function contentSourceFor(screen: Design2ScreenId): string {
  if (screen === 'start') return 'app/page.tsx — Werkzeuge, Guides, Reihenfolge';
  if (screen === 'ratgeber') return 'lib/seo/content/spannungsabfall.ts — unverändert';
  if (screen === 'rechner') return 'lib/cableSizing.ts + lib/seo/content/spannungsabfall-12v.ts';
  if (screen === 'planer') return 'knownPlans/solar.json — read-only projiziert';
  return 'Design-System-Grundlagen aus docs/ und app/globals.css';
}
