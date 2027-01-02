import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SYSTEM_VOLTAGES } from '@/lib/cableSizing';
import { SITE_BASE_PATH } from '@/lib/site';

import KiAssistent, { metadata } from './page';

describe('Planungshilfe (/ki-assistent/)', () => {
  it('rendert eine sichtbare Hauptüberschrift und alle direkten Werkzeug- und Guide-Verweise', () => {
    const { container } = render(<KiAssistent />);

    const heading = screen.getByRole('heading', { level: 1, name: 'Planungshilfe & Werkzeuge' });
    expect(heading).toBeVisible();
    expect(heading.className).not.toContain('sr-only');

    const main = container.querySelector('main');
    expect(main).not.toBeNull();
    const rawHrefs = [...main!.querySelectorAll('a[href]')].map((link) => link.getAttribute('href') ?? '');
    const hrefs = rawHrefs.map((raw) => (raw.endsWith('/') ? raw : `${raw}/`));
    expect(hrefs).toEqual(
      expect.arrayContaining([
        '/planer/',
        '/rechner/',
        '/tools/dach/',
        '/tools/heizung/',
        '/guides/',
        '/ueber-12v-planer/',
      ])
    );
    expect(rawHrefs).toContain(`${SITE_BASE_PATH}/llms.txt`);
  });

  it('spiegelt die ausgelieferten Spannungen, Rechner und Dach-Funktionen ohne veraltete Versprechen', () => {
    const { container } = render(<KiAssistent />);
    const main = container.querySelector('main');
    expect(main).not.toBeNull();
    const text = main!.textContent ?? '';

    expect(text).not.toContain('Markise');
    for (const voltage of SYSTEM_VOLTAGES) {
      expect(text).toContain(`${voltage}-V-`);
    }
    expect(text).toContain('230-V-Anlage');
    for (const calculator of [
      'Kabelquerschnitt',
      'Spannungsabfall',
      'Batteriekapazität',
      'Solaranlage',
      'Wechselrichter',
      'Ladebooster',
    ]) {
      expect(text).toContain(calculator);
    }
  });

  it('enthält keinen Entwickler- oder Konfigurationsjargon', () => {
    const { container } = render(<KiAssistent />);
    const text = container.textContent ?? '';

    expect(text).not.toContain('/api/chat');
    expect(text).not.toContain('NEXT_PUBLIC_CHAT_API_URL');
    expect(text).not.toContain('.env.example');
    expect(text).not.toContain('DIREKTZUGRIFF // WERKZEUGE');
    expect(text).not.toMatch(/\b01\s*Schaltplan-Planer/);
  });

  it('bleibt für Suchmaschinen auf noindex', () => {
    expect(metadata.robots).toEqual({ index: false, follow: true });
  });
});
