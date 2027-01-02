import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/dynamic', () => ({
  default: () =>
    function BrokenDynamicDachPlaner(): never {
      const err = new TypeError('Failed to fetch dynamically imported module: /_next/static/chunks/dach.js');
      throw err;
    },
}));

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

import { DachPlanerClient } from './DachPlanerClient';
import { DachSeoContent } from './DachSeoContent';

describe('DachPlanerClient Chunk-Fehlergrenze', () => {
  const consoleError = vi.spyOn(console, 'error');

  beforeEach(() => {
    consoleError.mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('fängt Chunk-Ladefehler lokal ab, behält DachSeoContent sichtbar und bietet Seiten-Neuladen an', () => {
    const reloadMock = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, reload: reloadMock },
    });

    try {
      render(
        <div>
          <DachPlanerClient />
          <DachSeoContent />
        </div>
      );

      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('Der Dach-Planer konnte nicht geladen werden.');
      const heading = screen.getByRole('heading', { level: 1, name: 'Dach-Planer' });
      expect(heading).toBeInTheDocument();
      expect(heading).toHaveClass('h1');
      expect(heading).not.toHaveClass('text-xl');
      expect(heading).not.toHaveClass('md:text-2xl');
      // Statische Fachdokumentation bleibt unterhalb des Werkzeugbereichs lesbar
      expect(
        screen.getByRole('heading', { level: 2, name: /Methodik der Dachplanung: Safe Zone/i })
      ).toBeInTheDocument();

      const reloadBtn = screen.getByTestId('tool-chunk-error-reload');
      expect(reloadBtn).toHaveClass('min-h-11');
      fireEvent.click(reloadBtn);
      expect(reloadMock).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
  });
});
