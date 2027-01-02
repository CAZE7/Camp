import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CIRCUIT_MAP_NODES, RechnerSchaltplanKarte } from './RechnerSchaltplanKarte';

describe('RechnerSchaltplanKarte', () => {
  it('verlinkt alle sechs Elektro-Rechner und die Lichtmaschine als statisches SVG-Schaltschema', () => {
    const { container } = render(<RechnerSchaltplanKarte />);

    const section = screen.getByTestId('rechner-circuit-map');
    expect(section).toBeInTheDocument();

    const svg = container.querySelector('svg');
    expect(svg).toBeInTheDocument();

    const hrefs = Array.from(svg?.querySelectorAll('a') ?? []).map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(CIRCUIT_MAP_NODES.map((node) => node.href));

    const expectedRoutes = [
      '/rechner/ladebooster/',
      '/rechner/batteriekapazitaet/',
      '/rechner/solaranlage/',
      '/camper-elektrik/kabelquerschnitt/',
      '/rechner/spannungsabfall-12v/',
      '/rechner/wechselrichter/',
    ];

    for (const route of expectedRoutes) {
      expect(hrefs).toContain(route);
    }

    // Alle SVG-Texte bleiben >= 12 px
    const texts = Array.from(svg?.querySelectorAll('text') ?? []);
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) {
      const fontSize = Number(
        text.getAttribute('font-size') ?? text.parentElement?.getAttribute('font-size')
      );
      expect(fontSize).toBeGreaterThanOrEqual(12);
    }
  });
});
