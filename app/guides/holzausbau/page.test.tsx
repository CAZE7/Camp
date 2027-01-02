import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { buildPinterestSaveUrl, pinCardsForPath } from '@/lib/seo/pinCards';
import HolzausbauGuide from './page';

describe('HolzausbauGuide Component', () => {
  it('renders the main heading correctly', () => {
    render(<HolzausbauGuide />);

    // Check if the main h1 heading is present
    const mainHeading = screen.getByRole('heading', { level: 1 });
    expect(mainHeading).toBeInTheDocument();
    expect(mainHeading).toHaveTextContent('Holzausbau im Camper: sechs Schritte');
  });

  it('renders all 6 section headings', () => {
    render(<HolzausbauGuide />);

    // Define the expected section headings (number + German step title)
    const expectedHeadings = [
      '01 Trennwand entfernen, Rost behandeln',
      '02 Kabel ziehen vor der Isolation',
      '03 Löcher in die Karosserie schneiden',
      '04 Verstärkungen für schwere Möbel anbringen',
      '05 Wassertanks und Geräte installieren',
      '06 Wandverkleidung und Möbelbau',
    ];

    // Check if all expected h2 headings are present
    const h2Headings = screen.getAllByRole('heading', { level: 2 });

    // Ensure we found exactly 6 headings
    expect(h2Headings).toHaveLength(6);

    // Verify each heading text
    expectedHeadings.forEach((text, index) => {
      expect(h2Headings[index]).toHaveTextContent(text);
    });
  });

  it('renders the introductory paragraph', () => {
    render(<HolzausbauGuide />);

    // Check if the intro text is present
    const introText = screen.getByText(
      /Reihenfolge: entkernen, Kabel, Luken, Verankerung, Wasser, dann Holz/i
    );
    expect(introText).toBeInTheDocument();
  });

  it('renders the Holzausbau pin card under an h3 heading without breaking the 6-h2 contract', () => {
    const [pin] = pinCardsForPath('/guides/holzausbau/');
    expect(pin).toBeDefined();
    if (!pin) return;

    render(<HolzausbauGuide />);

    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(6);
    expect(screen.getByRole('heading', { level: 3, name: 'Merkkarte zum Speichern' })).toBeInTheDocument();

    const image = screen.getByRole('img', { name: pin.alt });
    expect(image).toHaveAttribute('src', `/pins/${pin.filename}`);

    const saveLink = screen.getByRole('link', { name: `Auf Pinterest merken: ${pin.title}` });
    expect(saveLink).toHaveAttribute('href', buildPinterestSaveUrl(pin));

    const downloadLink = screen.getByRole('link', { name: `PNG herunterladen: ${pin.title}` });
    expect(downloadLink).toHaveAttribute('href', `/pins/${pin.filename}`);
    expect(downloadLink).toHaveAttribute('download', pin.filename);
  });

  it('renders the bottom CTA as a lighter bg-bone editorial callout without adding an h2', () => {
    render(<HolzausbauGuide />);

    const title = screen.getByText('Erst die Reihenfolge, dann der Schaltplan.');
    expect(title.tagName.toLowerCase()).toBe('p');
    const section = title.closest('section');
    expect(section).not.toBeNull();
    expect(section).toHaveClass('border', 'border-rule', 'bg-bone', 'text-ink');
    expect(section).not.toHaveClass('bg-surface-inverted');
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(6);
  });
});
