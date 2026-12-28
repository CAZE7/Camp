import type React from 'react';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const usePathnameMock = vi.fn<() => string | null>(() => '/');

vi.mock('next/navigation', () => ({
  usePathname: () => usePathnameMock(),
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...rest
  }: {
    children: React.ReactNode;
    href: string;
    className?: string;
    'aria-current'?: 'page';
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { MobileBottomNav } from './MobileBottomNav';

describe('MobileBottomNav', () => {
  beforeEach(() => {
    usePathnameMock.mockReturnValue('/');
  });

  it('renders Schnellnavigation with five equal tabs and safe-area padding', () => {
    render(<MobileBottomNav />);

    const nav = screen.getByRole('navigation', { name: 'Schnellnavigation' });
    expect(nav).toHaveAttribute('data-mobile-bottom-nav');
    expect(nav.className).toContain('md:hidden');
    expect(nav.className).toContain('pb-[env(safe-area-inset-bottom)]');
    expect(nav.firstElementChild?.className).toContain('grid-cols-5');

    const links = within(nav).getAllByRole('link');
    expect(links).toHaveLength(5);

    const startLink = within(nav).getByRole('link', { name: 'Start' });
    expect(startLink).toHaveAttribute('href', '/');
    const startIconPath = startLink.querySelector('svg path')?.getAttribute('d');
    expect(startIconPath).toBe('M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10');

    expect(within(nav).getByRole('link', { name: 'Elektrik' })).toHaveAttribute('href', '/camper-elektrik');
    expect(within(nav).getByRole('link', { name: 'Rechner' })).toHaveAttribute('href', '/rechner');
    expect(within(nav).getByRole('link', { name: 'Guides' })).toHaveAttribute('href', '/guides');

    const planerLink = within(nav).getByRole('link', { name: 'Planer' });
    expect(planerLink).toHaveAttribute('href', '/planer');
    expect(planerLink.className).toContain('text-oxide');
  });

  it('marks Start active only on "/"', () => {
    usePathnameMock.mockReturnValue('/');
    render(<MobileBottomNav />);

    expect(screen.getByRole('link', { name: 'Start' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Elektrik' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Rechner' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Guides' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Planer' })).not.toHaveAttribute('aria-current');
  });

  it('marks Elektrik active on /camper-elektrik and nested routes', () => {
    usePathnameMock.mockReturnValue('/camper-elektrik/solar/');
    render(<MobileBottomNav />);

    expect(screen.getByRole('link', { name: 'Elektrik' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Start' })).not.toHaveAttribute('aria-current');
  });

  it('marks Rechner active on /rechner and /tools/* routes', () => {
    usePathnameMock.mockReturnValue('/rechner/wechselrichter/');
    const { rerender } = render(<MobileBottomNav />);

    expect(screen.getByRole('link', { name: 'Start' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Rechner' })).toHaveAttribute('aria-current', 'page');

    usePathnameMock.mockReturnValue('/tools/dach/');
    rerender(<MobileBottomNav />);
    expect(screen.getByRole('link', { name: 'Rechner' })).toHaveAttribute('aria-current', 'page');

    usePathnameMock.mockReturnValue('/tools/heizung/');
    rerender(<MobileBottomNav />);
    expect(screen.getByRole('link', { name: 'Rechner' })).toHaveAttribute('aria-current', 'page');
  });

  it('marks Guides active on /guides/* and /beispiele/* routes', () => {
    usePathnameMock.mockReturnValue('/guides/ausbau-fahrplan/');
    const { rerender } = render(<MobileBottomNav />);

    expect(screen.getByRole('link', { name: 'Guides' })).toHaveAttribute('aria-current', 'page');

    usePathnameMock.mockReturnValue('/beispiele/ducato-l2h2/');
    rerender(<MobileBottomNav />);
    expect(screen.getByRole('link', { name: 'Guides' })).toHaveAttribute('aria-current', 'page');
  });

  it('marks Planer active on /planer', () => {
    usePathnameMock.mockReturnValue('/planer');
    render(<MobileBottomNav />);

    expect(screen.getByRole('link', { name: 'Planer' })).toHaveAttribute('aria-current', 'page');
  });

  it('marks no link active when pathname is null or does not match a tab', () => {
    usePathnameMock.mockReturnValue(null);
    const { rerender } = render(<MobileBottomNav />);

    for (const link of screen.getAllByRole('link')) {
      expect(link).not.toHaveAttribute('aria-current');
    }

    usePathnameMock.mockReturnValue('/impressum/');
    rerender(<MobileBottomNav />);
    for (const link of screen.getAllByRole('link')) {
      expect(link).not.toHaveAttribute('aria-current');
    }
  });
});
