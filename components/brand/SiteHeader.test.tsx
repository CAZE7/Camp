import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SiteHeader } from './SiteHeader';

let currentPathname = '/';

vi.mock('next/navigation', () => ({
  usePathname: () => currentPathname,
}));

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

describe('SiteHeader', () => {
  const originalMatchMediaDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');

  beforeEach(() => {
    currentPathname = '/';
  });

  afterEach(() => {
    if (originalMatchMediaDescriptor) {
      Object.defineProperty(window, 'matchMedia', originalMatchMediaDescriptor);
    } else {
      Reflect.deleteProperty(window, 'matchMedia');
    }
  });

  it('behält ARIA-Attribute und Landmarks beim Öffnen und Schließen bei', () => {
    render(<SiteHeader />);

    expect(screen.getByRole('navigation', { name: 'Hauptnavigation' })).toBeInTheDocument();

    const toggle = screen.getByRole('button', { name: 'Menü öffnen' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'site-mobile-nav');
    expect(document.getElementById('site-mobile-nav')).toBeNull();

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-label', 'Menü schließen');
    const mobileNav = screen.getByRole('navigation', { name: 'Mobilnavigation' });
    expect(mobileNav).toHaveAttribute('id', 'site-mobile-nav');
    expect(within(mobileNav).getByRole('link', { name: 'Beispiele' })).toHaveAttribute('href', '/beispiele');
    expect(within(mobileNav).getByRole('link', { name: 'Planer öffnen' })).toBeInTheDocument();

    const mainNav = screen.getByRole('navigation', { name: 'Hauptnavigation' });
    expect(within(mainNav).getByRole('link', { name: 'Beispiele' })).toHaveAttribute('href', '/beispiele');
  });

  it('schließt #site-mobile-nav bei Escape und setzt Fokus auf den Menü-Toggle zurück', () => {
    render(<SiteHeader />);

    const toggle = screen.getByRole('button', { name: 'Menü öffnen' });
    fireEvent.click(toggle);

    const mobileNav = screen.getByRole('navigation', { name: 'Mobilnavigation' });
    const lastLink = within(mobileNav).getByRole('link', { name: 'Planer öffnen' });
    lastLink.focus();
    expect(document.activeElement).toBe(lastLink);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(document.getElementById('site-mobile-nav')).toBeNull();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(toggle);
  });

  it('schließt #site-mobile-nav, wenn Tastaturfokus den Header verlässt, bleibt aber bei Fokuswechsel im Header offen', () => {
    render(
      <div>
        <SiteHeader />
        <main>
          <a href="#ziel">Weiter im Inhalt</a>
        </main>
      </div>
    );

    const toggle = screen.getByRole('button', { name: 'Menü öffnen' });
    fireEvent.click(toggle);

    const mobileNav = screen.getByRole('navigation', { name: 'Mobilnavigation' });
    const firstLink = within(mobileNav).getByRole('link', { name: 'Elektrik' });
    const lastLink = within(mobileNav).getByRole('link', { name: 'Planer öffnen' });

    // Fokuswechsel innerhalb von <header> lässt das Menü offen.
    fireEvent.blur(firstLink, { relatedTarget: lastLink });
    expect(document.getElementById('site-mobile-nav')).not.toBeNull();

    // Fokuswechsel in <main> schließt das Menü.
    const mainLink = screen.getByRole('link', { name: 'Weiter im Inhalt' });
    fireEvent.blur(lastLink, { relatedTarget: mainLink });
    expect(document.getElementById('site-mobile-nav')).toBeNull();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('schließt #site-mobile-nav bei Pointer-Klick außerhalb von <header>, nicht innerhalb', () => {
    render(
      <div>
        <SiteHeader />
        <main data-testid="outside-area">Inhalt</main>
      </div>
    );

    const toggle = screen.getByRole('button', { name: 'Menü öffnen' });
    fireEvent.click(toggle);

    const mobileNav = screen.getByRole('navigation', { name: 'Mobilnavigation' });
    fireEvent.pointerDown(mobileNav);
    expect(document.getElementById('site-mobile-nav')).not.toBeNull();

    fireEvent.pointerDown(screen.getByTestId('outside-area'));
    expect(document.getElementById('site-mobile-nav')).toBeNull();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('schließt #site-mobile-nav automatisch bei Routenwechsel (pathname)', () => {
    const { rerender } = render(<SiteHeader />);

    const toggle = screen.getByRole('button', { name: 'Menü öffnen' });
    fireEvent.click(toggle);
    expect(document.getElementById('site-mobile-nav')).not.toBeNull();

    currentPathname = '/guides';
    rerender(<SiteHeader />);

    expect(document.getElementById('site-mobile-nav')).toBeNull();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('schließt #site-mobile-nav, wenn der Viewport auf >= 640 px verbreitert wird', () => {
    let mediaChangeListener: ((event: MediaQueryListEvent) => void) | null = null;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
          mediaChangeListener = listener;
        },
        removeEventListener: vi.fn(),
      })),
    });

    render(<SiteHeader />);

    const toggle = screen.getByRole('button', { name: 'Menü öffnen' });
    fireEvent.click(toggle);
    expect(document.getElementById('site-mobile-nav')).not.toBeNull();
    expect(mediaChangeListener).not.toBeNull();

    act(() => {
      mediaChangeListener?.({ matches: true, media: '(min-width: 640px)' } as MediaQueryListEvent);
    });

    expect(document.getElementById('site-mobile-nav')).toBeNull();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });
});
