import { render, screen, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import Home from './page';
import { AC_230V_PRODUCT_SCOPE_NOTE } from '@/lib/verify/acScope';

// Mock next/link
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

describe('Home Page', () => {
  it('renders the main sections', () => {
    render(<Home />);

    const heading = screen.getByRole('heading', {
      name: /12V-Planer: Camper-Elektrik, 12V-Schaltplan & Wohnmobil-Elektroplaner/i,
      level: 1,
    });
    expect(heading).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Fokus-Themen/i, level: 2 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Wissen für den Ausbau/i, level: 2 })).toBeInTheDocument();
    expect(
      screen.getByText(
        /12V-Planer ist dein Camper-Elektroplaner: Dach, Elektrik, Heizung und Sicherheit an einem Ort\./
      )
    ).toBeInTheDocument();
  });

  it('keeps one H1, enforces the image contract, and shows page index and quick navigation', () => {
    render(<Home />);

    // Designkonzept 2026-11, P1: Das alte Bildverbot ist durch einen
    // Bildvertrag ersetzt. Die Startseite bleibt bis P2 absichtlich ohne
    // Foto — die Motive sind eigene Aufnahmen, KI-Platzhalter werden nicht
    // ausgeliefert (BILDRECHTE.md). Sobald P2 das Hero-Foto setzt, greift
    // dieser Guard: Alt-Text, feste Maße und Bildunterschrift sind Pflicht.
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    for (const img of document.querySelectorAll('img')) {
      expect(img).toHaveAttribute('alt');
      expect(img).toHaveAttribute('width');
      expect(img).toHaveAttribute('height');
      expect(img.closest('figure')?.querySelector('figcaption') ?? null).not.toBeNull();
    }
    const index = screen.getByRole('navigation', { name: /Inhaltsverzeichnis der Startseite/i });
    expect(within(index).getByRole('link', { name: /Werkzeuge/ })).toHaveAttribute(
      'href',
      '#werkzeuge-heading'
    );
    expect(screen.getByRole('navigation', { name: /Schnellnavigation/i })).toBeInTheDocument();
  });

  it('renders the tool links', () => {
    render(<Home />);

    const main = screen.getByRole('main');
    // Hero-CTA und Werkzeug-Karte teilen sich das Ziel — mindestens 1× je Tool.
    expect(within(main).getAllByRole('link', { name: /Schaltplan/ }).length).toBeGreaterThan(0);
    expect(within(main).getByRole('link', { name: /Schaltplan-Beispiele/i })).toHaveAttribute(
      'href',
      '/beispiele'
    );
    expect(within(main).getAllByRole('link', { name: /Dach/ }).length).toBeGreaterThan(0);
    expect(within(main).getAllByRole('link', { name: /Heizlast/ }).length).toBeGreaterThan(0);
    // KI-Assistent wurde entfernt (toter Link auf /ki-assistent/, Audit D10).
    // Negativ-Assertion hält fest, dass er nicht zurückkommt, ohne neue Seite.
    expect(within(main).queryByRole('link', { name: /Assistent/ })).not.toBeInTheDocument();
  });

  it('renders the guide links', () => {
    render(<Home />);

    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: /Camper-Ausbauguide/ })).toBeInTheDocument();
    // "Ausbau-Fahrplan" erscheint als Empfehlung UND als Guide-Link — mindestens 1×.
    expect(within(main).getAllByRole('link', { name: /Ausbau-Fahrplan/ }).length).toBeGreaterThan(0);
    expect(within(main).getByRole('link', { name: /Holzausbau in sechs Schritten/ })).toBeInTheDocument();
  });

  it('rendert Inhaltsverzeichnis ohne 01–03-Kästchen und Abschluss-CTA als flaches bg-bone-Callout', () => {
    render(<Home />);

    const index = screen.getByRole('navigation', { name: /Inhaltsverzeichnis der Startseite/i });
    expect(index.textContent).not.toContain('01—03');
    expect(index.querySelector('.lg\\:h-10.lg\\:w-10')).toBeNull();

    const ctaHeading = screen.getByRole('heading', {
      level: 2,
      name: 'Vom Überblick zum eigenen Schaltplan.',
    });
    const ctaSection = ctaHeading.closest('section');
    expect(ctaSection).not.toBeNull();
    expect(ctaSection).toHaveClass('border', 'border-rule', 'bg-bone', 'text-ink');
    expect(ctaSection).not.toHaveClass('bg-surface-inverted');
  });
});

/**
 * AUD-002 — die Leistungszusage „12 V- und 230 V-Anlage" durfte nicht ohne
 * die Modellgrenze stehen. Die Engine weist sie aus (NET-003); die Startseite
 * muss dieselbe Grenze nennen, sonst hält ein Laie den 230-V-Plan für geprüft.
 */
describe('Home Page — AUD-002 230-V-Modellgrenze', () => {
  it('nennt die 230-V-Grenze dort, wo die Leistung beworben wird', () => {
    render(<Home />);
    const note = screen.getByTestId('ac-scope-note');
    expect(note.textContent).toContain(AC_230V_PRODUCT_SCOPE_NOTE);
    expect(note.textContent).toContain('einleiterig');
    expect(note.textContent).toContain('Elektrofachkraft');
  });

  it('verwendet denselben Wortlaut wie die Engine (kein Drift)', () => {
    render(<Home />);
    // Die Startseite darf die Grenze nicht selbst umformulieren.
    expect(screen.getByTestId('ac-scope-note').textContent).toContain(AC_230V_PRODUCT_SCOPE_NOTE);
    expect(AC_230V_PRODUCT_SCOPE_NOTE.length).toBeGreaterThan(120);
  });
});
