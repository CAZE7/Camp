import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RECHNER_LEISTE, RechnerLeiste } from './RechnerLeiste';

describe('RechnerLeiste', () => {
  it('lists all six calculators including Kabelquerschnitt and states six calculators in the subtitle', () => {
    expect(RECHNER_LEISTE).toHaveLength(6);
    expect(RECHNER_LEISTE.some((item) => item.href === '/camper-elektrik/kabelquerschnitt/')).toBe(true);

    render(<RechnerLeiste />);

    expect(screen.getByText(/Sechs Rechner für die Fragen vor dem Plan/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Kabelquerschnitt/ })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/camper-elektrik\/kabelquerschnitt\/?$/)
    );
    expect(screen.getAllByRole('link')).toHaveLength(6);
  });
});
