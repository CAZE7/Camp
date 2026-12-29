import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { BeispieleGalleryClient, type BeispieleCardItem } from './BeispieleGalleryClient';

const sampleItems: readonly BeispieleCardItem[] = [
  {
    id: 'van-12v-basis',
    label: '12 V Basis-Ausbau',
    description: 'Kompaktes 12-V-System mit LiFePO4 und Ladebooster.',
    badge: '12 V · 100 Ah',
    href: '/?template=van-12v-basis',
    detailPath: '/beispiele/van-12v-basis/',
    specStrip: '12 V · 100 Ah LiFePO4 · 30 A Booster',
    systemVoltage: 12,
    has230v: false,
    isEbl: false,
    isPowerstation: false,
    guideLinks: [],
  },
  {
    id: 'van-12v-autark',
    label: '12 V Autark mit 230 V',
    description: '12-V-System mit Wechselrichter und Landstrom.',
    badge: '12 V · 200 Ah · 230 V',
    href: '/?template=van-12v-autark',
    detailPath: '/beispiele/van-12v-autark/',
    specStrip: '12 V · 200 Ah LiFePO4 · 1600 VA WR',
    systemVoltage: 12,
    has230v: true,
    isEbl: false,
    isPowerstation: false,
    guideLinks: [],
  },
  {
    id: 'expedition-24v',
    label: '24 V Expeditionsmobil',
    description: '24-V-Bordnetz mit Solar und Wechselrichter.',
    badge: '24 V · 200 Ah · 230 V',
    href: '/?template=expedition-24v',
    detailPath: '/beispiele/expedition-24v/',
    specStrip: '24 V · 200 Ah LiFePO4 · 3000 VA WR',
    systemVoltage: 24,
    has230v: true,
    isEbl: false,
    isPowerstation: false,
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
    has230v: true,
    isEbl: false,
    isPowerstation: true,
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
});
