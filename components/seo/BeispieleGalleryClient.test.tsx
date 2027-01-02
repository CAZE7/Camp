import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { BeispieleGalleryClient, type BeispieleCardItem } from './BeispieleGalleryClient';
import type { VorlagenThumbnail } from './vorlagenThumbnail';

const sampleThumbnail: VorlagenThumbnail = {
  width: 280,
  height: 128,
  nodes: [
    { id: 'battery-1', group: 'storage', tag: 'BAT', x: 10, y: 50, w: 30, h: 13 },
    { id: 'fusebox-1', group: 'distribution', tag: 'FUSE', x: 125, y: 50, w: 30, h: 13 },
    { id: 'cons-1', group: 'load', tag: 'DC', x: 240, y: 50, w: 30, h: 13 },
  ],
  edges: [
    { id: 'e-1', domain: 'dc', d: 'M 40 56.5 H 125' },
    { id: 'e-2', domain: 'dc', d: 'M 155 56.5 H 240' },
  ],
};

const sampleItems: readonly BeispieleCardItem[] = [
  {
    id: 'van-12v-basis',
    label: '12 V Basis-Ausbau',
    description: 'Kompaktes 12-V-System mit LiFePO4 und Ladebooster.',
    badge: '12 V · 100 Ah',
    href: '/planer/?template=van-12v-basis',
    detailPath: '/beispiele/van-12v-basis/',
    specStrip: '12 V · 100 Ah LiFePO4 · 30 A Booster',
    systemVoltage: 12,
    batterySummary: '100 Ah LiFePO4',
    solarWatts: null,
    inverterWatts: null,
    dailyEnergyWh: 512,
    componentCount: 6,
    cableCount: 5,
    has230v: false,
    isEbl: false,
    isPowerstation: false,
    thumbnail: sampleThumbnail,
    guideLinks: [],
  },
  {
    id: 'van-12v-autark',
    label: '12 V Autark mit 230 V',
    description: '12-V-System mit Wechselrichter und Landstrom.',
    badge: '12 V · 200 Ah · 230 V',
    href: '/planer/?template=van-12v-autark',
    detailPath: '/beispiele/van-12v-autark/',
    specStrip: '12 V · 200 Ah LiFePO4 · 1600 VA WR',
    systemVoltage: 12,
    batterySummary: '200 Ah LiFePO4',
    solarWatts: 400,
    inverterWatts: 1600,
    dailyEnergyWh: 1010,
    componentCount: 15,
    cableCount: 15,
    has230v: true,
    isEbl: false,
    isPowerstation: false,
    thumbnail: sampleThumbnail,
    guideLinks: [],
  },
  {
    id: 'expedition-24v',
    label: '24 V Expeditionsmobil',
    description: '24-V-Bordnetz mit Solar und Wechselrichter.',
    badge: '24 V · 200 Ah · 230 V',
    href: '/planer/?template=expedition-24v',
    detailPath: '/beispiele/expedition-24v/',
    specStrip: '24 V · 200 Ah LiFePO4 · 3000 VA WR',
    systemVoltage: 24,
    batterySummary: '200 Ah LiFePO4',
    solarWatts: 400,
    inverterWatts: 3000,
    dailyEnergyWh: 1260,
    componentCount: 16,
    cableCount: 16,
    has230v: true,
    isEbl: false,
    isPowerstation: false,
    thumbnail: sampleThumbnail,
    guideLinks: [],
  },
  {
    id: 'powerstation-hybrid',
    label: 'Powerstation Hybrid (12 V + 230 V)',
    description: 'All-in-One Powerstation mit Solar, Alternator Charger und 12-V-Unterverteilung.',
    badge: '12 V · Powerstation Hybrid',
    href: '/planer/?template=powerstation-hybrid',
    detailPath: '/beispiele/powerstation-hybrid/',
    specStrip: '2.048 Wh LiFePO4 · 400 W Solar · 2.400 W WR',
    systemVoltage: 12,
    batterySummary: '2.048 Wh LiFePO4',
    solarWatts: 400,
    inverterWatts: 2400,
    dailyEnergyWh: 810,
    componentCount: 9,
    cableCount: 13,
    has230v: true,
    isEbl: false,
    isPowerstation: true,
    thumbnail: sampleThumbnail,
    guideLinks: [],
  },
];

describe('BeispieleGalleryClient', () => {
  it('mounts a silent polite status live region on initial render', () => {
    const { container } = render(<BeispieleGalleryClient items={sampleItems} />);

    const liveRegions = container.querySelectorAll('[role="status"][aria-live="polite"][aria-atomic="true"]');
    expect(liveRegions).toHaveLength(1);
    expect(liveRegions[0]).toHaveClass('sr-only');
    expect(liveRegions[0]?.textContent).toBe('');
  });

  it('announces singular, plural, and zero-result German counts while preserving button focus', () => {
    render(<BeispieleGalleryClient items={sampleItems} />);
    const liveRegion = screen.getByTestId('beispiele-filter-status');

    // Singular (1 Vorlage)
    const btn24v = screen.getByRole('button', { name: '24 V' });
    btn24v.focus();
    fireEvent.click(btn24v);
    expect(btn24v).toHaveAttribute('aria-pressed', 'true');
    expect(btn24v).toHaveFocus();
    expect(liveRegion.textContent).toBe('Filter 24 V: 1 Vorlage angezeigt.');
    expect(screen.getAllByRole('article')).toHaveLength(1);

    // Zero results (0 Vorlagen)
    const btn48v = screen.getByRole('button', { name: '48 V' });
    btn48v.focus();
    fireEvent.click(btn48v);
    expect(btn48v).toHaveAttribute('aria-pressed', 'true');
    expect(btn48v).toHaveFocus();
    expect(liveRegion.textContent).toBe('Filter 48 V: 0 Vorlagen angezeigt.');
    expect(screen.queryAllByRole('article')).toHaveLength(0);

    // Plural (4 Vorlagen) when resetting to Alle
    const btnAll = screen.getByRole('button', { name: 'Alle (4)' });
    btnAll.focus();
    fireEvent.click(btnAll);
    expect(btnAll).toHaveAttribute('aria-pressed', 'true');
    expect(btnAll).toHaveFocus();
    expect(liveRegion.textContent).toBe('Filter Alle: 4 Vorlagen angezeigt.');
    expect(screen.getAllByRole('article')).toHaveLength(4);
  });

  it('filters to Powerstation templates when clicking the Powerstation chip', () => {
    render(<BeispieleGalleryClient items={sampleItems} />);
    const liveRegion = screen.getByTestId('beispiele-filter-status');
    const btnPowerstation = screen.getByRole('button', { name: 'Powerstation' });

    btnPowerstation.focus();
    fireEvent.click(btnPowerstation);
    expect(btnPowerstation).toHaveAttribute('aria-pressed', 'true');
    expect(btnPowerstation).toHaveFocus();
    expect(liveRegion.textContent).toBe('Filter Powerstation: 1 Vorlage angezeigt.');
    const articles = screen.getAllByRole('article');
    expect(articles).toHaveLength(1);
    expect(articles[0]).toHaveTextContent('Powerstation Hybrid (12 V + 230 V)');
  });

  it('mutates DOM text with a non-breaking space when clicking the same filter repeatedly', () => {
    render(<BeispieleGalleryClient items={sampleItems} />);
    const liveRegion = screen.getByTestId('beispiele-filter-status');
    const btn12v = screen.getByRole('button', { name: '12 V' });

    btn12v.focus();
    fireEvent.click(btn12v);
    expect(liveRegion.textContent).toBe('Filter 12 V: 3 Vorlagen angezeigt.');
    expect(btn12v).toHaveFocus();

    fireEvent.click(btn12v);
    expect(liveRegion.textContent).toBe('Filter 12 V: 3 Vorlagen angezeigt.\u00A0');
    expect(btn12v).toHaveFocus();
  });

  it('rendert Passend-dazu-Links mit dauerhafter Unterstreichung, text-copper und Fokusring', () => {
    const itemsWithGuides: readonly BeispieleCardItem[] = [
      {
        ...sampleItems[0]!,
        guideLinks: [
          { href: '/camper-elektrik/kabelquerschnitt/', label: 'Kabelquerschnitt' },
          { href: '/camper-elektrik/sicherungen/', label: 'Sicherungen' },
        ],
      },
    ];

    render(<BeispieleGalleryClient items={itemsWithGuides} />);

    for (const label of ['Kabelquerschnitt', 'Sicherungen']) {
      const link = screen.getByRole('link', { name: label });
      expect(link).toHaveClass(
        'text-copper',
        'underline',
        'underline-offset-4',
        'font-medium',
        'focus-visible:outline-2',
        'focus-visible:outline-offset-2',
        'focus-visible:outline-oxide'
      );
    }
  });

  it('rendert für jede Karte eine nicht-leere Inline-SVG-Vorschau und strukturierte Kennwerte', () => {
    render(<BeispieleGalleryClient items={sampleItems} />);

    const articles = screen.getAllByRole('article');
    expect(articles).toHaveLength(sampleItems.length);

    for (const [index, article] of articles.entries()) {
      const item = sampleItems[index]!;
      const svg = within(article).getByRole('img', {
        name: `Schaltplan-Vorschau ${item.label}: ${item.componentCount} Bauteile und ${item.cableCount} Leitungen`,
      });
      expect(svg.tagName.toLowerCase()).toBe('svg');
      expect(svg.querySelectorAll('rect').length).toBeGreaterThan(0);
      expect(svg.querySelectorAll('path').length).toBeGreaterThan(0);

      expect(article).toHaveTextContent('Spannung');
      expect(article).toHaveTextContent('Batterie');
      expect(article).toHaveTextContent('Solar');
      expect(article).toHaveTextContent('230 V / WR');
      expect(article).toHaveTextContent('Tagesbedarf');
      expect(article).toHaveTextContent(item.batterySummary);
    }
  });

  it('synchronisiert die Vergleichstabelle mit den Filter-Buttons und verlinkt Details sowie Planer', () => {
    render(<BeispieleGalleryClient items={sampleItems} />);

    const table = screen.getByRole('table', { name: /Direktvergleich/i });
    const colHeaders = table.querySelectorAll('thead th[scope="col"]');
    expect(Array.from(colHeaders).map((el) => el.textContent?.trim())).toEqual([
      'Vorlage',
      'Spannung',
      'Batterie',
      'Solar',
      '230 V / WR',
      'Tagesbedarf',
      'Planer',
    ]);

    const bodyRowsAll = table.querySelectorAll<HTMLElement>('tbody tr');
    expect(bodyRowsAll).toHaveLength(4);

    // Filter auf 24 V -> nur 1 Zeile mit Detail- und Planer-Link
    fireEvent.click(screen.getByRole('button', { name: '24 V' }));
    const bodyRows24v = table.querySelectorAll<HTMLElement>('tbody tr');
    expect(bodyRows24v).toHaveLength(1);
    const row24v = bodyRows24v[0]!;
    expect(within(row24v).getByRole('link', { name: '24 V Expeditionsmobil' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/beispiele\/expedition-24v\/?$/)
    );
    expect(within(row24v).getByRole('link', { name: 'Öffnen' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/planer\/?\?template=expedition-24v$/)
    );

    // Filter ohne Treffer (48 V) -> leerer Hinweis in der Tabelle
    fireEvent.click(screen.getByRole('button', { name: '48 V' }));
    expect(table).toHaveTextContent('Keine Vorlage für diesen Filter.');
  });

  it('rendert offene Datenblatt-Zeilen ohne verschachtelte Rahmen, ohne SVG-Text und mit lesbarer Gruppen-Legende vor der Tabelle', () => {
    render(<BeispieleGalleryClient items={sampleItems} />);

    const articles = screen.getAllByRole('article');
    expect(articles).toHaveLength(sampleItems.length);

    const table = screen.getByRole('table', { name: /Direktvergleich/i });
    const firstArticle = articles[0]!;
    // Galerie-Zeilen stehen im DOM vor der Direktvergleich-Tabelle
    expect(firstArticle.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );

    for (const article of articles) {
      expect(article.className).not.toContain('border-rule');
      const svg = within(article).getByRole('img');
      expect(svg.querySelectorAll('text')).toHaveLength(0);
      expect(svg.parentElement?.className).not.toContain('border-rule');

      const dl = article.querySelector('dl');
      expect(dl).not.toBeNull();
      expect(dl?.className).not.toContain('border-rule');
      expect(dl?.className).not.toContain('bg-surface-panel');

      expect(article).toHaveTextContent('Quelle');
      expect(article).toHaveTextContent('Speicher (1)');
      expect(article).toHaveTextContent('Verteilung (1)');
      expect(article).toHaveTextContent('Verbraucher (1)');
    }
  });
});
