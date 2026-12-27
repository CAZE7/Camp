import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RECHNER_LEISTE, RechnerLeiste } from './RechnerLeiste';

describe('RechnerLeiste', () => {
  it('lists all eight calculators including Kabelquerschnitt, Wechselrichter and Ladebooster and states eight calculators in the subtitle', () => {
    expect(RECHNER_LEISTE).toHaveLength(8);
    expect(RECHNER_LEISTE.some((item) => item.href === '/camper-elektrik/kabelquerschnitt/')).toBe(true);
    expect(RECHNER_LEISTE.some((item) => item.href === '/rechner/wechselrichter/')).toBe(true);
    expect(RECHNER_LEISTE.some((item) => item.href === '/rechner/ladebooster/')).toBe(true);

    render(<RechnerLeiste />);

    expect(screen.getByText(/Acht Rechner für die Fragen vor dem Plan/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Kabelquerschnitt/ })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/camper-elektrik\/kabelquerschnitt\/?$/)
    );
    expect(screen.getByRole('link', { name: /Wechselrichter/ })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/rechner\/wechselrichter\/?$/)
    );
    expect(screen.getByRole('link', { name: /Ladebooster/ })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/rechner\/ladebooster\/?$/)
    );
    expect(screen.getAllByRole('link')).toHaveLength(8);
  });
});
