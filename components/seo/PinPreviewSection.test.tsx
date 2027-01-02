import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildPinterestSaveUrl, type PinCard } from '@/lib/seo/pinCards';

import { PinPreviewSection } from './PinPreviewSection';

const SINGLE_PIN: PinCard = {
  id: 'kabelquerschnitt-12v',
  filename: 'kabelquerschnitt-12v.png',
  layout: 'cheatsheet',
  route: '/camper-elektrik/kabelquerschnitt/',
  eyebrow: '12V-PLANER · SPICKZETTEL',
  title: 'Kabelquerschnitt-Tabelle 12 V',
  subtitle: 'Max. 3 % Spannungsfall nach DIN VDE 0298-4.',
  alt: 'Spickzettel Kabelquerschnitt-Tabelle 12 V für Camper',
  caption: 'Merke dir die 12-V-Kabelquerschnitte als Spickzettel.',
  pinDescription:
    'Kabelquerschnitt-Tabelle 12 V für den Camper-Ausbau — kostenlos nachrechnen auf 12v-planer.de.',
};

const SECOND_PIN: PinCard = {
  id: 'sicherungen-12v',
  filename: 'sicherungen-12v.png',
  layout: 'cheatsheet',
  route: '/beispiele/',
  eyebrow: '12V-PLANER · SPICKZETTEL',
  title: 'Sicherungen im Camper (12 V)',
  subtitle: 'Leitungsschutz nach I_B <= I_n <= I_z.',
  alt: 'Spickzettel 12-V-Sicherungen im Camper',
  caption: 'Überblick zu Kabelquerschnitten und Sicherungen.',
  pinDescription: '12-V-Sicherungen im Camper richtig wählen — 12v-planer.de.',
};

describe('PinPreviewSection', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('rendert nichts bei leerem Pin-Array', () => {
    const { container } = render(<PinPreviewSection pins={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('rendert Pinterest-Save-Link, PNG-Download-Link und keine externen Skripte', () => {
    const { container } = render(<PinPreviewSection pins={[SINGLE_PIN]} />);

    expect(screen.getByRole('heading', { level: 2, name: 'Merkkarte zum Speichern' })).toBeInTheDocument();

    const saveLink = screen.getByRole('link', {
      name: `Auf Pinterest merken: ${SINGLE_PIN.title}`,
    });
    expect(saveLink).toHaveAttribute('href', buildPinterestSaveUrl(SINGLE_PIN));
    expect(saveLink).toHaveAttribute('target', '_blank');
    expect(saveLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(saveLink).toHaveTextContent('Auf Pinterest merken');

    const downloadLink = screen.getByRole('link', {
      name: `PNG herunterladen: ${SINGLE_PIN.title}`,
    });
    expect(downloadLink).toHaveAttribute('href', `/pins/${SINGLE_PIN.filename}`);
    expect(downloadLink).toHaveAttribute('download', SINGLE_PIN.filename);
    expect(downloadLink).toHaveTextContent('PNG herunterladen');

    expect(container.querySelector('script')).toBeNull();
  });

  it('vergibt bei mehreren Pins eindeutige barrierefreie Link-Namen pro Karte', () => {
    render(<PinPreviewSection pins={[SINGLE_PIN, SECOND_PIN]} />);

    expect(screen.getByRole('heading', { level: 2, name: 'Merkkarten zum Speichern' })).toBeInTheDocument();

    expect(
      screen.getByRole('link', { name: `Auf Pinterest merken: ${SINGLE_PIN.title}` })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: `Auf Pinterest merken: ${SECOND_PIN.title}` })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: `PNG herunterladen: ${SINGLE_PIN.title}` })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: `PNG herunterladen: ${SECOND_PIN.title}` })).toBeInTheDocument();
  });

  it('übernimmt SITE_BASE_PATH sowohl im Download-Link als auch in der Pinterest-Media-URL', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/Camp');
    vi.resetModules();

    const { PinPreviewSection: PrefixedPinPreviewSection } = await import('./PinPreviewSection');
    render(<PrefixedPinPreviewSection pins={[SINGLE_PIN]} />);

    const downloadLink = screen.getByRole('link', {
      name: `PNG herunterladen: ${SINGLE_PIN.title}`,
    });
    expect(downloadLink).toHaveAttribute('href', `/Camp/pins/${SINGLE_PIN.filename}`);

    const saveLink = screen.getByRole('link', {
      name: `Auf Pinterest merken: ${SINGLE_PIN.title}`,
    });
    const href = saveLink.getAttribute('href');
    expect(href).not.toBeNull();
    if (!href) return;
    const parsed = new URL(href);
    expect(parsed.searchParams.get('url')).toBe(
      `https://12v-planer.de/Camp${SINGLE_PIN.route}?utm_source=pinterest&utm_medium=organic&utm_campaign=kabel-sicherungen-rechner`
    );
    expect(parsed.searchParams.get('media')).toBe(`https://12v-planer.de/Camp/pins/${SINGLE_PIN.filename}`);
  });

  it('rendert bei headingAs="h3" eine h3-Überschrift mit identischer ID und Typografieklasse', () => {
    render(<PinPreviewSection pins={[SINGLE_PIN]} headingAs="h3" />);

    expect(screen.queryByRole('heading', { level: 2, name: 'Merkkarte zum Speichern' })).toBeNull();
    const heading = screen.getByRole('heading', { level: 3, name: 'Merkkarte zum Speichern' });
    expect(heading).toHaveAttribute('id', 'merkkarte-titel');
    expect(heading).toHaveClass('h2');
  });

  it('rendert Einzel-Pins als horizontalen Desktop-Split mit Eyebrow, Titel, Untertitel, Bildunterschrift und Format', () => {
    const { container } = render(<PinPreviewSection pins={[SINGLE_PIN]} />);

    const figure = container.querySelector('figure');
    expect(figure).not.toBeNull();
    expect(figure?.className).toContain('md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]');
    expect(figure?.parentElement?.className).not.toContain('max-w-xs');

    expect(screen.getByText(SINGLE_PIN.eyebrow)).toBeInTheDocument();
    expect(screen.getByText(SINGLE_PIN.title)).toBeInTheDocument();
    expect(screen.getByText(SINGLE_PIN.subtitle)).toBeInTheDocument();
    expect(screen.getByText(SINGLE_PIN.caption)).toBeInTheDocument();
    expect(screen.getByText('1000 × 1500 px PNG')).toBeInTheDocument();
  });

  it('behält bei mehreren Pins das mehrspaltige vertikale Kartenraster bei', () => {
    const { container } = render(<PinPreviewSection pins={[SINGLE_PIN, SECOND_PIN]} />);

    const figures = container.querySelectorAll('figure');
    expect(figures).toHaveLength(2);
    for (const figure of figures) {
      expect(figure.className).toContain('flex-col');
      expect(figure.className).not.toContain('md:grid-cols-');
    }
    expect(figures[0]?.parentElement?.className).toContain('sm:grid-cols-2');
  });
});
