import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import { pageByPath } from '@/lib/seo/inventory';
import { buildPinterestSaveUrl, pinCardsForPath } from '@/lib/seo/pinCards';

import GuidesOverview from './page';

// Mock next/link
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

const LEITFAEDEN = [
  '/guides/ausbau-fahrplan/',
  '/guides/camper-ausbauguide/',
  '/guides/holzausbau/',
] as const;

/** Alle Verweisziele im Hauptbereich — unabhängig von Karten oder Listen. */
function zieleImHauptteil(): string[] {
  const main = screen.getByRole('main');
  return [...main.querySelectorAll('a[href]')].map((link) => link.getAttribute('href') ?? '');
}

describe('Guides-Übersicht', () => {
  it('steht im Inventar und zeigt dessen Hauptüberschrift', () => {
    const entry = pageByPath('/guides/');
    expect(entry, '/guides/ fehlt im SEO-Inventar').toBeDefined();

    render(<GuidesOverview />);

    // Die H1 kommt aus dem Inventar, damit Anzeige und Prüfung nicht
    // auseinanderlaufen (Export-Audit vergleicht beide).
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(entry!.h1);
  });

  it('verweist auf jeden Leitfaden, der unter /guides/ liegt', () => {
    render(<GuidesOverview />);

    const ziele = zieleImHauptteil();
    for (const ziel of LEITFAEDEN) {
      expect(ziele, `Verweis auf ${ziel} fehlt`).toContain(ziel);
    }
  });

  it('führt aus der Übersicht in die Werkzeuge', () => {
    render(<GuidesOverview />);

    expect(zieleImHauptteil()).toContain('/planer/');
  });

  it('zeigt die Brotkrumenspur mit Startseite', () => {
    render(<GuidesOverview />);

    const spur = screen.getByRole('navigation', { name: 'Pfad' });
    expect(spur).toBeInTheDocument();
    expect(spur.querySelector('a[href="/"]')).not.toBeNull();
  });

  it('rendert die zugeordnete Pinterest-Merkkarte samt Save- und PNG-Download-Link', () => {
    const [pin] = pinCardsForPath('/guides/');
    expect(pin).toBeDefined();
    if (!pin) return;

    render(<GuidesOverview />);

    expect(screen.getByRole('heading', { level: 2, name: 'Merkkarte zum Speichern' })).toBeInTheDocument();
    const image = screen.getByRole('img', { name: pin.alt });
    expect(image).toHaveAttribute('src', `/pins/${pin.filename}`);

    const saveLink = screen.getByRole('link', { name: `Auf Pinterest merken: ${pin.title}` });
    expect(saveLink).toHaveAttribute('href', buildPinterestSaveUrl(pin));

    const downloadLink = screen.getByRole('link', { name: `PNG herunterladen: ${pin.title}` });
    expect(downloadLink).toHaveAttribute('href', `/pins/${pin.filename}`);
    expect(downloadLink).toHaveAttribute('download', pin.filename);
  });

  it('rendert den Abschluss-Hinweis als helles redaktionelles Callout statt bg-surface-inverted', () => {
    render(<GuidesOverview />);

    const heading = screen.getByRole('heading', {
      level: 2,
      name: 'Den Fahrplan in einen Schaltplan übersetzen.',
    });
    const section = heading.closest('section');
    expect(section).not.toBeNull();
    expect(section).toHaveClass('border', 'border-rule', 'bg-bone', 'text-ink');
    expect(section).not.toHaveClass('bg-surface-inverted');
  });
});
