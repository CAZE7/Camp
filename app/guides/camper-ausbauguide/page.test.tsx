import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildPinterestSaveUrl, pinCardsForPath } from '@/lib/seo/pinCards';
import { CAMPER_AUSBAUGUIDE_CTA } from '@/lib/seo/staticContent/camperAusbauguide';

import CamperAusbauguide from './page';

describe('CamperAusbauguide', () => {
  it('rendert die zugeordnete Pinterest-Merkkarte samt Save- und PNG-Download-Link', () => {
    const [pin] = pinCardsForPath('/guides/camper-ausbauguide/');
    expect(pin).toBeDefined();
    if (!pin) return;

    render(<CamperAusbauguide />);

    expect(screen.getByRole('heading', { level: 2, name: 'Merkkarte zum Speichern' })).toBeInTheDocument();

    const image = screen.getByRole('img', { name: pin.alt });
    expect(image).toHaveAttribute('src', `/pins/${pin.filename}`);

    const saveLink = screen.getByRole('link', { name: `Auf Pinterest merken: ${pin.title}` });
    expect(saveLink).toHaveAttribute('href', buildPinterestSaveUrl(pin));

    const downloadLink = screen.getByRole('link', { name: `PNG herunterladen: ${pin.title}` });
    expect(downloadLink).toHaveAttribute('href', `/pins/${pin.filename}`);
    expect(downloadLink).toHaveAttribute('download', pin.filename);
  });

  it('nutzt eine monoton absteigende Überschriften-Skala ohne doppelte Zurück-Zeile', () => {
    const { container } = render(<CamperAusbauguide />);

    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveClass('h1');

    const h2s = screen.getAllByRole('heading', { level: 2 });
    expect(h2s.length).toBeGreaterThan(0);
    for (const h2 of h2s) {
      expect(h2).toHaveClass('h2');
      expect(h2).not.toHaveClass('text-2xl');
    }

    const h3s = screen.getAllByRole('heading', { level: 3 });
    expect(h3s.length).toBeGreaterThan(0);
    for (const h3 of h3s) {
      expect(h3).toHaveClass('text-md');
      expect(h3).not.toHaveClass('text-xl');
      expect(h3).not.toHaveClass('text-2xl');
    }

    const h4s = screen.getAllByRole('heading', { level: 4 });
    expect(h4s.length).toBeGreaterThan(0);
    for (const h4 of h4s) {
      expect(h4).toHaveClass('text-base');
      expect(h4).not.toHaveClass('text-lg');
    }

    expect(screen.queryByRole('link', { name: /← Alle Guides/ })).not.toBeInTheDocument();
    expect(
      screen.getAllByRole('link', { name: /Ausbau-Fahrplan/ }).some((link) => {
        const href = link.getAttribute('href');
        return href === '/guides/ausbau-fahrplan/' || href === '/guides/ausbau-fahrplan';
      })
    ).toBe(true);
    expect(container.querySelector('.road-trip-animation')).toBeNull();
  });

  it('rendert das Abschluss-CTA als flaches bg-bone-Callout ohne bg-surface-inverted und ohne runde Warn-Badges', () => {
    const { container } = render(<CamperAusbauguide />);

    const ctaHeading = screen.getByRole('heading', {
      level: 3,
      name: CAMPER_AUSBAUGUIDE_CTA.heading,
    });
    const ctaSection = ctaHeading.closest('section');
    expect(ctaSection).not.toBeNull();
    expect(ctaSection).toHaveClass('border', 'border-rule', 'bg-bone', 'text-ink');
    expect(ctaSection).not.toHaveClass('bg-surface-inverted');

    expect(container.querySelectorAll('.bg-surface-inverted')).toHaveLength(0);
    expect(container.querySelectorAll('.warn-card-critical .rounded-full')).toHaveLength(0);
  });
});
