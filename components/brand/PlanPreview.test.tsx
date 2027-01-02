import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PlanPreview } from './PlanPreview';

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe('PlanPreview', () => {
  it('renders a semantic figure with kastenwagen template SVG, calculated values, and planner link', () => {
    const { container } = render(<PlanPreview />);

    const figure = container.querySelector('figure');
    expect(figure).not.toBeNull();
    expect(figure?.querySelector('figcaption')).not.toBeNull();
    expect(figure?.querySelector('img')).toBeNull();

    const svg = screen.getByRole('img', { name: /Schaltplan-Vorschau: Autarker Kastenwagen/i });
    expect(svg.tagName.toLowerCase()).toBe('svg');

    // Echte Werte aus TEMPLATES_DICT.kastenwagen & leitungsTabelle('kastenwagen')
    expect(svg.textContent).toContain('100 Ah LiFePO4');
    expect(svg.textContent).toContain('70 mm²');
    expect(svg.textContent).toContain('100 A Class T');
    expect(svg.textContent).toContain('25 mm²');
    expect(svg.textContent).toContain('60 A MRBF');
    expect(svg.textContent).toContain('16 mm²');
    expect(svg.textContent).toContain('40 A MIDI');

    // Keine statischen Platzhalter mehr
    expect(container.textContent).not.toContain('Querschnitt · Länge');

    const link = screen.getByRole('link', { name: /Vorlage im Planer öffnen/i });
    expect(link).toHaveAttribute('href', '/planer/?template=kastenwagen');
  });
});
