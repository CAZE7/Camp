import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import KiAssistent, { metadata } from './page';

describe('Planungshilfe (/ki-assistent/)', () => {
  it('rendert eine sichtbare Hauptüberschrift und alle direkten Werkzeug- und Guide-Verweise', () => {
    const { container } = render(<KiAssistent />);

    const heading = screen.getByRole('heading', { level: 1, name: 'Planungshilfe & Werkzeuge' });
    expect(heading).toBeVisible();
    expect(heading.className).not.toContain('sr-only');

    const main = container.querySelector('main');
    expect(main).not.toBeNull();
    const hrefs = [...main!.querySelectorAll('a[href]')].map((link) => {
      const raw = link.getAttribute('href') ?? '';
      return raw.endsWith('/') ? raw : `${raw}/`;
    });
    expect(hrefs).toEqual(
      expect.arrayContaining(['/planer/', '/rechner/', '/tools/dach/', '/tools/heizung/', '/guides/'])
    );
  });

  it('enthält keinen Entwickler- oder Konfigurationsjargon', () => {
    const { container } = render(<KiAssistent />);
    const text = container.textContent ?? '';

    expect(text).not.toContain('/api/chat');
    expect(text).not.toContain('NEXT_PUBLIC_CHAT_API_URL');
    expect(text).not.toContain('.env.example');
  });

  it('bleibt für Suchmaschinen auf noindex', () => {
    expect(metadata.robots).toEqual({ index: false, follow: true });
  });
});
