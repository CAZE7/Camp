import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PlanerSeoContent } from './PlanerSeoContent';

describe('PlanerSeoContent', () => {
  it('nutzt die globale .h2-Skala auf den Abschnittsüberschriften statt text-2xl', () => {
    const { container } = render(<PlanerSeoContent />);

    const anleitungHeading = container.querySelector('#planer-anleitung-titel');
    const tuevHeading = container.querySelector('#planer-tuv-titel');
    expect(anleitungHeading).not.toBeNull();
    expect(tuevHeading).not.toBeNull();
    expect(anleitungHeading).toHaveClass('h2');
    expect(anleitungHeading).not.toHaveClass('text-2xl');
    expect(tuevHeading).toHaveClass('h2');
    expect(tuevHeading).not.toHaveClass('text-2xl');
  });

  it('rendert PLANER_SCHRITTE als nummerierte redaktionelle Liste statt 3-Spalten-Kartenraster', () => {
    const { container } = render(<PlanerSeoContent />);

    const anleitungSection = container.querySelector('section[aria-labelledby="planer-anleitung-titel"]');
    expect(anleitungSection).not.toBeNull();
    const list = anleitungSection!.querySelector('ol');
    expect(list).not.toBeNull();
    expect(list).not.toHaveClass('md:grid-cols-3');
    expect(list).toHaveClass('divide-y', 'divide-border');
    expect(screen.getByText('Schritt 1')).toBeInTheDocument();
  });
});
