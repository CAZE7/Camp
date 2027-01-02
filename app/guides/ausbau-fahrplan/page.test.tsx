import { render, screen, within } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { AUSBAU_FAHRPLAN_STEPS } from '@/lib/seo/staticContent/ausbauFahrplan';
import AusbauFahrplanPage from './page';

describe('AusbauFahrplanPage', () => {
  it('renders the main title', () => {
    render(<AusbauFahrplanPage />);
    const mainTitle = screen.getByRole('heading', { name: /Ausbau-Fahrplan/i, level: 1 });
    expect(mainTitle).toBeInTheDocument();
  });

  it('renders the desktop sticky sidebar with Inhalt hidden on mobile and print', () => {
    render(<AusbauFahrplanPage />);
    const aside = screen.getByRole('complementary', { name: 'Kapitel' });
    expect(aside).toHaveClass('hidden', 'md:block', 'print:hidden');

    const sidebarHeading = within(aside).getByRole('heading', { name: /Inhalt/i, level: 2 });
    expect(sidebarHeading).toBeInTheDocument();

    for (const step of AUSBAU_FAHRPLAN_STEPS) {
      const link = within(aside).getByRole('link', { name: step.title });
      expect(link).toHaveAttribute('href', `#${step.id}`);
    }
    expect(within(aside).getByRole('link', { name: 'Alle Guides' }).getAttribute('href')).toMatch(
      /^\/guides\/?$/
    );
    expect(
      within(aside)
        .getByRole('link', { name: /Holzausbau/i })
        .getAttribute('href')
    ).toMatch(/^\/guides\/holzausbau\/?$/);
    expect(
      within(aside)
        .getByRole('link', { name: /Schaltplan zeichnen/i })
        .getAttribute('href')
    ).toMatch(/^\/planer\/?$/);
  });

  it('renders the collapsible mobile details TOC below the header with all phase and related links', () => {
    const { container } = render(<AusbauFahrplanPage />);
    const details = container.querySelector('details');
    expect(details).not.toBeNull();
    expect(details).toHaveClass('md:hidden', 'print:hidden');
    expect(details).not.toHaveAttribute('open');

    const summary = details!.querySelector('summary');
    expect(summary).not.toBeNull();
    expect(summary).toHaveClass('min-h-11');
    expect(summary).toHaveTextContent('Inhalt: 9 Gewerke');

    const scoped = within(details!);
    for (const step of AUSBAU_FAHRPLAN_STEPS) {
      const link = scoped.getByRole('link', { name: step.title });
      expect(link).toHaveAttribute('href', `#${step.id}`);
      expect(link).toHaveClass('min-h-11');
    }

    expect(scoped.getByRole('link', { name: 'Alle Guides' }).getAttribute('href')).toMatch(/^\/guides\/?$/);
    expect(scoped.getByRole('link', { name: /Holzausbau/i }).getAttribute('href')).toMatch(
      /^\/guides\/holzausbau\/?$/
    );
    expect(scoped.getByRole('link', { name: /Schaltplan zeichnen/i }).getAttribute('href')).toMatch(
      /^\/planer\/?$/
    );
  });

  it('renders the 9-stage build-dependency SVG diagram before phase 1', () => {
    render(<AusbauFahrplanPage />);
    const diagramHeading = screen.getByRole('heading', {
      name: /Ausbau-Reihenfolge & Abhängigkeiten/i,
      level: 2,
    });
    expect(diagramHeading).toBeInTheDocument();

    const svgs = screen.getAllByRole('img', {
      name: /Ausbau-Reihenfolge und Abhängigkeiten in 9 Gewerken/i,
    });
    expect(svgs.length).toBeGreaterThanOrEqual(1);

    const primarySvg = svgs[0]!;
    for (const label of [
      'Rohbau & Hülle',
      'Technik & Dämmung',
      'Innenausbau',
      '1 Planung',
      '2 Rostschutz',
      '3 Fenster',
      '4 Elektrik',
      '5 Dämmung',
      '6 Boden',
      '7 Wände',
      '8 Möbel',
      '9 Küche',
    ]) {
      expect(primarySvg).toHaveTextContent(label);
    }
  });

  it('renders refactored step modules without repeated kicker headings or amber warning boxes', () => {
    const { container } = render(<AusbauFahrplanPage />);

    // Check headings for some steps
    expect(screen.getByRole('heading', { name: '1. Planung', level: 2 })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '2. Rostschutz & Hohlraumversiegelung', level: 2 })
    ).toBeInTheDocument();

    // Check that step content is rendered
    expect(
      screen.getByText(/Einen detaillierten Grundriss und eine realistische Budgetkalkulation erstellen/i)
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Warum jetzt:/i)).toHaveLength(AUSBAU_FAHRPLAN_STEPS.length);

    // No Ziel / Warum jetzt? h3 headings and no .warn-card-warning boxes
    expect(screen.queryByRole('heading', { name: 'Ziel', level: 3 })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Warum jetzt?', level: 3 })).not.toBeInTheDocument();
    expect(container.querySelectorAll('.warn-card-warning')).toHaveLength(0);

    // Clean sentence-case h3 headings for Werkzeug & Material and Schritt für Schritt
    const werkzeugHeadings = screen.getAllByRole('heading', { name: /Werkzeug & Material/i, level: 3 });
    expect(werkzeugHeadings).toHaveLength(AUSBAU_FAHRPLAN_STEPS.length);
    for (const h3 of werkzeugHeadings) {
      expect(h3).toHaveClass('text-sm', 'font-semibold', 'text-ink');
      expect(h3).not.toHaveClass('kicker');
    }

    const schrittHeadings = screen.getAllByRole('heading', { name: /Schritt für Schritt/i, level: 3 });
    expect(schrittHeadings).toHaveLength(AUSBAU_FAHRPLAN_STEPS.length);
    for (const h3 of schrittHeadings) {
      expect(h3).toHaveClass('text-sm', 'font-semibold', 'text-ink');
      expect(h3).not.toHaveClass('kicker');
    }
  });

  it('renders additional info sections when present', () => {
    render(<AusbauFahrplanPage />);

    // Check for typische fehler (present in multiple places)
    const fehlerHeadings = screen.getAllByText(/Typische Fehler/i);
    expect(fehlerHeadings.length).toBeGreaterThan(0);

    // Check for Kaufhilfe
    const kaufhilfeHeadings = screen.getAllByRole('heading', { name: /Kaufhilfe/i, level: 3 });
    expect(kaufhilfeHeadings.length).toBeGreaterThan(0);

    // Check for Zusatzinfo
    expect(screen.getByRole('heading', { name: /Zusatzinfo/i, level: 3 })).toBeInTheDocument();

    // Check for comparison sections
    expect(
      screen.getByRole('heading', { name: /Vergleich: Fenster & Lüftung/i, level: 3 })
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Vergleich: Dämmstoffe/i, level: 3 })).toBeInTheDocument();
  });

  it('uses content-aware columns for 2-item vs 3-item comparisons and sizes comparison h4 at text-base', () => {
    render(<AusbauFahrplanPage />);

    const twoItemTitles = [/Vergleich: Fenster & Lüftung/i, /Vergleich: Kühlschrank-Systeme/i];
    for (const title of twoItemTitles) {
      const heading = screen.getByRole('heading', { name: title, level: 3 });
      const grid = heading.nextElementSibling;
      expect(grid).not.toBeNull();
      expect(grid).toHaveClass('lg:grid-cols-2');
      expect(grid).not.toHaveClass('lg:grid-cols-3');
    }

    const threeItemHeading = screen.getByRole('heading', { name: /Vergleich: Dämmstoffe/i, level: 3 });
    const threeItemGrid = threeItemHeading.nextElementSibling;
    expect(threeItemGrid).not.toBeNull();
    expect(threeItemGrid).toHaveClass('lg:grid-cols-3');

    const comparisonHeadings = screen.getAllByRole('heading', { level: 4 });
    expect(comparisonHeadings.length).toBeGreaterThan(0);
    for (const h4 of comparisonHeadings) {
      expect(h4).toHaveClass('text-base', 'font-semibold');
      expect(h4).not.toHaveClass('text-lg');
    }
  });

  it('hides decorative warning SVGs inside Typische Fehler headings from assistive technology', () => {
    render(<AusbauFahrplanPage />);

    const fehlerHeadings = screen.getAllByRole('heading', { name: 'Typische Fehler', level: 3 });
    expect(fehlerHeadings).toHaveLength(AUSBAU_FAHRPLAN_STEPS.length);

    for (const heading of fehlerHeadings) {
      const svgs = heading.querySelectorAll('svg');
      expect(svgs).toHaveLength(1);
      for (const svg of svgs) {
        expect(svg).toHaveAttribute('aria-hidden', 'true');
        expect(svg).toHaveAttribute('focusable', 'false');
      }
    }
  });
});
