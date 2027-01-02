import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ELEKTRIK_FAQ } from '@/components/elektrik/electricContent';
import ElektrikPlanung from './page';

// Attrappe bleibt absichtlich stehen: Sie ist der Draht, an dem die
// Negativ-Assertion unten erkennt, ob die Anwendung wieder in diese Seite
// eingebettet wird (dasselbe Muster wie in `app/page.test.tsx`).
vi.mock('../../components/Planner', () => ({
  default: () => <div data-testid="mock-planner">Mocked Planner</div>,
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    className,
  }: {
    children: React.ReactNode;
    href: string;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/elektrik-planung',
}));

describe('ElektrikPlanung', () => {
  it('führt die Seite mit genau einer Hauptüberschrift', () => {
    render(<ElektrikPlanung />);

    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('Camper-Elektrik berechnen');
  });

  it('gliedert die Inhalte in Abschnitte mit eigener Überschrift', () => {
    render(<ElektrikPlanung />);

    for (const title of [
      'Kabelquerschnitt und Absicherung berechnen',
      'Physikalische Grundlagen',
      'Absicherung und Normen',
      'Schaltplan zeichnen und automatisch verdrahten',
      'Häufige Fragen zur Wohnmobil-Elektrik',
    ]) {
      expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    }
  });

  it('verlinkt die Schritt-für-Schritt-Tabelle zum Sicherungsrechner', () => {
    render(<ElektrikPlanung />);

    expect(screen.getByRole('link', { name: 'Sicherung berechnen (12 V)' })).toHaveAttribute(
      'href',
      '/camper-elektrik/sicherungen/'
    );
  });

  it('verknüpft jedes Eingabefeld mit Beschriftung und Hilfetext', () => {
    render(<ElektrikPlanung />);

    const current = screen.getByLabelText('Betriebsstrom I in Ampere');
    const length = screen.getByLabelText('Einfache Leitungslänge L in Metern');

    for (const field of [current, length]) {
      // QA B-01: Textfeld mit Dezimal-Tastatur statt type="number" (Dezimalkomma).
      expect(field).toHaveAttribute('type', 'text');
      expect(field).toHaveAttribute('inputmode', 'decimal');

      const describedBy = field.getAttribute('aria-describedby');
      expect(describedBy).toBeTruthy();
      expect(document.getElementById(describedBy!)).not.toBeNull();
    }
  });

  it('nennt nach der Eingabe Querschnitt, Spannungsfall und Sicherung', () => {
    render(<ElektrikPlanung />);

    fireEvent.change(screen.getByLabelText('Betriebsstrom I in Ampere'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Einfache Leitungslänge L in Metern'), { target: { value: '5' } });

    const result = screen.getByRole('status');
    expect(result).toHaveTextContent('6,0 mm²');
    expect(result).toHaveTextContent('0,35 V');
    expect(result).toHaveTextContent('10 A');
  });

  it('meldet Eingaben außerhalb der Normreihe sichtbar', () => {
    render(<ElektrikPlanung />);

    fireEvent.change(screen.getByLabelText('Betriebsstrom I in Ampere'), { target: { value: '200' } });
    fireEvent.change(screen.getByLabelText('Einfache Leitungslänge L in Metern'), {
      target: { value: '10' },
    });

    expect(screen.getByRole('status')).toHaveTextContent('Außerhalb der Normreihe');
  });

  it('zeigt im Akkordeon dieselben Fragen, die maschinenlesbar hinterlegt sind', () => {
    const { container } = render(<ElektrikPlanung />);

    const summaries = Array.from(container.querySelectorAll('summary')).map((element) =>
      element.textContent?.trim()
    );
    expect(summaries).toEqual(ELEKTRIK_FAQ.map((entry) => entry.question));

    const script = container.querySelector('script[type="application/ld+json"]');
    expect(script).not.toBeNull();

    const graph = JSON.parse(script!.textContent ?? '{}') as {
      '@graph': Array<Record<string, unknown>>;
    };
    const faq = graph['@graph'].find((node) => node['@type'] === 'FAQPage');
    const questions = (faq?.['mainEntity'] ?? []) as Array<{ name: string }>;
    expect(questions.map((question) => question.name)).toEqual(summaries);
  });

  it('verweist auf die Planer-Seite, statt die Anwendung einzubetten', () => {
    render(<ElektrikPlanung />);

    // Die Zeichenanwendung hat eine eigene Route (`/planer/`, volles
    // Browserfenster). Steht sie wieder als Block in diesem Artikel, teilen
    // sich Dokument und Editor ein Scroll-Dokument — genau der Zustand, der
    // mit dem Umzug abgeschafft wurde.
    expect(screen.queryByTestId('mock-planner')).not.toBeInTheDocument();

    // `#planer` bleibt als Ankerziel erhalten: Die Themenseiten
    // (`components/seo/SeoPage.tsx`) und die Knöpfe oben auf der Seite
    // verweisen darauf. Ein verschwundenes Fragment meldet die Exportprüfung
    // als `interner-anker-tot`.
    const abschnitt = document.getElementById('planer');
    expect(abschnitt, 'Abschnitt #planer fehlt').not.toBeNull();
    expect(within(abschnitt!).getByRole('link', { name: /Planer im Vollbild öffnen/ })).toHaveAttribute(
      'href',
      '/planer/'
    );
  });

  it('verlinkt weiterführende Themen konsistent mit Trailing Slash inklusive /camper-elektrik/', () => {
    render(<ElektrikPlanung />);

    const nav = screen.getByRole('navigation', { name: 'Weiterführende Themen' });
    const hrefs = within(nav)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));
    expect(hrefs).toEqual([
      '/camper-elektrik/',
      '/guides/camper-ausbauguide/',
      '/tools/heizung/',
      '/tools/dach/',
    ]);
  });

  it('verschachtelt keinen zweiten .container-page-Rahmen innerhalb von PageShell', () => {
    const { container } = render(<ElektrikPlanung />);

    expect(container.querySelectorAll('.container-page')).toHaveLength(1);
    expect(container.querySelector('.container-page .container-page')).toBeNull();
  });

  it('nutzt die gemeinsame .h2-Skala mit Trennlinie für alle sechs Abschnittsüberschriften', () => {
    render(<ElektrikPlanung />);

    const headingIds = [
      'rechner-titel',
      'grundlagen-titel',
      'absicherung-titel',
      'wissen-vertiefen-titel',
      'planer-titel',
      'faq-titel',
    ];
    for (const id of headingIds) {
      const heading = document.getElementById(id);
      expect(heading, `Überschrift #${id} fehlt`).not.toBeNull();
      expect(heading!.tagName).toBe('H2');
      expect(heading).toHaveClass('h2', 'border-b', 'border-rule', 'pb-3');
    }
  });

  it('rahmt die Strombelastbarkeitstabelle analog zu SeoPage und hält sie per Tastatur scrollbar', () => {
    render(<ElektrikPlanung />);

    const tableRegion = screen.getByRole('region', { name: 'Strombelastbarkeit der Normquerschnitte' });
    expect(tableRegion).toHaveAttribute('tabindex', '0');
    expect(tableRegion).toHaveClass(
      'overflow-x-auto',
      'border',
      'border-rule',
      'bg-bone',
      'focus-visible:ring-inset'
    );
  });

  it('nutzt buttonVariants-Klassen für alle vier Einstiegslinks im Abschnitt #planer', () => {
    render(<ElektrikPlanung />);

    const planerSection = document.getElementById('planer');
    expect(planerSection).not.toBeNull();
    const links = within(planerSection!).getAllByRole('link');
    expect(links).toHaveLength(4);

    const [primary, ...secondary] = links;
    expect(primary).toHaveAttribute('href', '/planer/');
    expect(primary).toHaveClass('inline-flex', 'rounded', 'bg-primary', 'text-primary-foreground');

    for (const link of secondary) {
      expect(link).toHaveClass(
        'inline-flex',
        'rounded',
        'border-control-border',
        'bg-surface-raised',
        'h-auto',
        'min-h-11',
        'whitespace-normal',
        'text-left'
      );
      expect(link).not.toHaveClass('whitespace-nowrap');
      expect(link).not.toHaveClass('h-11');
    }
  });
});
