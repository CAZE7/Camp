import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { buildPinterestSaveUrl, pinCardsForPath } from '@/lib/seo/pinCards';

import CamperAusbauguide from './page';

vi.mock('./RoadTripAnimationLazy', () => ({
  default: () => null,
}));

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
});
