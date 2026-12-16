'use client';

import Link from 'next/link';
import { BookOpen, Calculator, FileStack, Sun, Zap } from 'lucide-react';

/**
 * Gemeinsamer Website-Chrom der Studie (Kopf, Fuß, mobile Schnellnavigation).
 * Dieselben Ziele wie im Produkt, damit Kopf und Navigation vergleichbar sind.
 */

const NAV = [
  { label: 'Elektrik', href: '/camper-elektrik/' },
  { label: 'Rechner', href: '/design-2/rechner/' },
  { label: 'Dach', href: '/tools/dach/' },
  { label: 'Heizlast', href: '/tools/heizung/' },
  { label: 'Guides', href: '/guides/' },
];

export function SiteHeader({ active }: { active?: string }) {
  return (
    <header className="d2-site__head">
      <Link className="d2-mark" href="/design-2/start/" aria-label="Camp DS 2.0 Prototyp — Startseite">
        <span className="d2-mark__glyph" aria-hidden="true">
          12
        </span>
        12V-Planer
      </Link>
      <nav className="d2-nav" aria-label="Hauptnavigation">
        {NAV.map((item) => (
          <a key={item.label} href={item.href} aria-current={active === item.label ? 'page' : undefined}>
            {item.label}
          </a>
        ))}
      </nav>
      <div className="d2-head-tools">
        <span className="d2-chip" title="Arbeitsfläche hell; die Zeichenfläche kann auf Dunkelblatt wechseln">
          <Zap size={12} aria-hidden="true" />
          Light Workspace
        </span>
        <Link className="d2-btn d2-btn--primary d2-btn--sm" href="/design-2/planer/">
          Planer öffnen
        </Link>
      </div>
    </header>
  );
}

export function Crumbs({ items }: { items: readonly { label: string; href?: string }[] }) {
  return (
    <nav className="d2-crumbs" aria-label="Brotkrumen">
      {items.map((item, index) => (
        <span key={item.label} style={{ display: 'contents' }}>
          {index > 0 ? (
            <span className="d2-crumbs__sep" aria-hidden="true">
              /
            </span>
          ) : null}
          {item.href ? (
            <a href={item.href}>{item.label}</a>
          ) : (
            <span className="d2-crumbs__now" aria-current="page">
              {item.label}
            </span>
          )}
        </span>
      ))}
    </nav>
  );
}

export function SiteFooter() {
  return (
    <footer className="d2-site__foot">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--d2-s-6)', alignItems: 'baseline' }}>
        <span className="d2-mark">
          <span className="d2-mark__glyph" aria-hidden="true">
            12
          </span>
          12V-Planer
        </span>
        <span className="d2-micro">
          Planen, rechnen und dokumentieren — im Browser, ohne Konto, ohne Server.
        </span>
      </div>
      <nav aria-label="Rechtliches und Orientierung">
        <a href="/impressum/">Impressum</a>
        <a href="/datenschutz/">Datenschutz</a>
        <a href="/ueber-12v-planer/">Über den Planer</a>
        <a href="/camper-elektrik/spannungsabfall/">Ratgeber Spannungsfall</a>
      </nav>
      <p className="d2-micro" style={{ margin: 0, color: 'var(--d2-ink-3)' }}>
        Rechnerwerte unterstützen die Vorbereitung; Abnahme und Einbau bleiben die fachliche Prüfung.
      </p>
    </footer>
  );
}

export function BottomNav() {
  const items = [
    { label: 'Guides', href: '/guides/', icon: BookOpen },
    { label: 'Planer', href: '/design-2/planer/', icon: FileStack },
    { label: 'Dach', href: '/tools/dach/', icon: Sun },
    { label: 'Rechner', href: '/design-2/rechner/', icon: Calculator },
  ];
  return (
    <nav className="d2-bottomnav" aria-label="Schnellnavigation">
      {items.map((item) => (
        <a key={item.label} href={item.href}>
          <item.icon size={18} aria-hidden="true" />
          {item.label}
        </a>
      ))}
    </nav>
  );
}
