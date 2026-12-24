import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AppError from './error';
import GlobalError from './global-error';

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

describe('AppError (app/error.tsx)', () => {
  it('renders German recovery UI, invokes reset on retry, and links to core tools', () => {
    const reset = vi.fn();
    render(<AppError error={new Error('Testfehler')} reset={reset} />);

    expect(screen.getByTestId('app-error-fallback')).toHaveAttribute('role', 'alert');
    expect(screen.getByRole('heading', { name: /Etwas ist schiefgelaufen/i })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('app-error-retry'));
    expect(reset).toHaveBeenCalledTimes(1);

    const startLinks = screen.getAllByRole('link', { name: /Zur Startseite/i });
    expect(startLinks.some((el) => el.getAttribute('href') === '/')).toBe(true);

    const planerLinks = screen.getAllByRole('link', { name: /Schaltplan/i });
    expect(planerLinks.some((el) => el.getAttribute('href') === '/planer')).toBe(true);

    const dachLinks = screen.getAllByRole('link', { name: /Dach-Planer/i });
    expect(dachLinks.some((el) => el.getAttribute('href') === '/tools/dach')).toBe(true);

    const heizungLinks = screen.getAllByRole('link', { name: /Heizlast/i });
    expect(heizungLinks.some((el) => el.getAttribute('href') === '/tools/heizung')).toBe(true);
  });
});

describe('GlobalError (app/global-error.tsx)', () => {
  it('renders minimal German recovery fallback with retry and link to /', () => {
    const reset = vi.fn();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<GlobalError error={new Error('Root layout failure')} reset={reset} />);

    expect(screen.getByTestId('global-error-fallback')).toHaveAttribute('role', 'alert');
    expect(
      screen.getByRole('heading', { name: /Die Anwendung konnte nicht geladen werden/i })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('global-error-retry'));
    expect(reset).toHaveBeenCalledTimes(1);

    const homeLink = screen.getByRole('link', { name: /Zur Startseite/i });
    expect(homeLink).toHaveAttribute('href', '/');

    consoleErrorSpy.mockRestore();
  });
});
