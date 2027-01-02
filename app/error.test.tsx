import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AppError from './error';
import GlobalError from './global-error';
import NotFound from './not-found';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

function stubLocationReload() {
  const reloadMock = vi.fn();
  const originalLocation = window.location;
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...originalLocation, reload: reloadMock },
  });
  return {
    reloadMock,
    restore: () => {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    },
  };
}

describe('AppError (app/error.tsx)', () => {
  it('renders German recovery UI, supports retry and full-page reload, and links to core tools with trailing slashes', () => {
    const { reloadMock, restore } = stubLocationReload();
    try {
      const reset = vi.fn();
      render(<AppError error={new Error('Testfehler')} reset={reset} />);

      expect(screen.getByTestId('app-error-fallback')).toHaveAttribute('role', 'alert');
      expect(screen.getByRole('heading', { name: /Etwas ist schiefgelaufen/i })).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('app-error-retry'));
      expect(reset).toHaveBeenCalledTimes(1);

      const reloadBtn = screen.getByTestId('app-error-reload');
      expect(reloadBtn).toHaveClass('min-h-11');
      fireEvent.click(reloadBtn);
      expect(reloadMock).toHaveBeenCalledTimes(1);

      const startLinks = screen.getAllByRole('link', { name: /Zur Startseite/i });
      expect(startLinks.some((el) => el.getAttribute('href') === '/')).toBe(true);

      const planerLinks = screen.getAllByRole('link', { name: /Schaltplan/i });
      expect(planerLinks.some((el) => el.getAttribute('href') === '/planer/')).toBe(true);

      const rechnerLinks = screen.getAllByRole('link', { name: /Alle Rechner/i });
      expect(rechnerLinks.some((el) => el.getAttribute('href') === '/rechner/')).toBe(true);

      const dachLinks = screen.getAllByRole('link', { name: /Dach-Planer/i });
      expect(dachLinks.some((el) => el.getAttribute('href') === '/tools/dach/')).toBe(true);

      const heizungLinks = screen.getAllByRole('link', { name: /Heizlast/i });
      expect(heizungLinks.some((el) => el.getAttribute('href') === '/tools/heizung/')).toBe(true);
    } finally {
      restore();
    }
  });

  it('erkennt Chunk-Fehler und bietet gezielten Ladehinweis mit Seiten-Neuladen an', () => {
    const chunkError = new Error('Loading chunk 12 failed.');
    chunkError.name = 'ChunkLoadError';
    render(<AppError error={chunkError} reset={vi.fn()} />);

    expect(screen.getByTestId('app-error-fallback')).toHaveTextContent(/Seitenmodul konnte nicht geladen/i);
    expect(screen.getByTestId('app-error-reload')).toHaveClass('bg-primary');
  });
});

describe('GlobalError (app/global-error.tsx)', () => {
  it('renders minimal German recovery fallback with full-page reload, retry, and link to /', () => {
    const { reloadMock, restore } = stubLocationReload();
    const reset = vi.fn();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      render(<GlobalError error={new Error('Root layout failure')} reset={reset} />);

      expect(screen.getByTestId('global-error-fallback')).toHaveAttribute('role', 'alert');
      expect(
        screen.getByRole('heading', { name: /Die Anwendung konnte nicht geladen werden/i })
      ).toBeInTheDocument();

      const reloadBtn = screen.getByTestId('global-error-reload');
      expect(reloadBtn).toHaveClass('min-h-11');
      fireEvent.click(reloadBtn);
      expect(reloadMock).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByTestId('global-error-retry'));
      expect(reset).toHaveBeenCalledTimes(1);

      const homeLink = screen.getByRole('link', { name: /Zur Startseite/i });
      expect(homeLink).toHaveAttribute('href', '/');
    } finally {
      consoleErrorSpy.mockRestore();
      restore();
    }
  });
});

describe('NotFound (app/not-found.tsx)', () => {
  it('includes /rechner/ and uses trailing slashes on all internal fallback routes', () => {
    render(<NotFound />);

    const expectedRoutes = [
      '/',
      '/tools/dach/',
      '/tools/heizung/',
      '/planer/',
      '/rechner/',
      '/guides/ausbau-fahrplan/',
    ];

    const hrefs = screen.getAllByRole('link').map((el) => el.getAttribute('href'));
    for (const route of expectedRoutes) {
      expect(hrefs).toContain(route);
    }
  });
});
