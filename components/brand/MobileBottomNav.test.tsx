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

  it('renders Schnellnavigation with all four quick links', () => {
    render(<MobileBottomNav />);

    const nav = screen.getByRole('navigation', { name: 'Schnellnavigation' });
    expect(nav).toHaveAttribute('data-mobile-bottom-nav');
    const links = within(nav).getAllByRole('link');

    expect(links).toHaveLength(4);
    expect(within(nav).getByRole('link', { name: 'Start' })).toHaveAttribute('href', '/');
    expect(within(nav).getByRole('link', { name: 'Elektrik' })).toHaveAttribute('href', '/camper-elektrik');
    expect(within(nav).getByRole('link', { name: 'Dach' })).toHaveAttribute('href', '/tools/dach');
    expect(within(nav).getByRole('link', { name: 'Rechner' })).toHaveAttribute('href', '/rechner');
  });

  it('marks Start active only on "/"', () => {
    usePathnameMock.mockReturnValue('/');
    render(<MobileBottomNav />);

    expect(screen.getByRole('link', { name: 'Start' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Elektrik' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Dach' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Rechner' })).not.toHaveAttribute('aria-current');
  });

  it('marks Rechner active on nested calculator routes', () => {
    usePathnameMock.mockReturnValue('/rechner/wechselrichter/');
    render(<MobileBottomNav />);

    expect(screen.getByRole('link', { name: 'Start' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Rechner' })).toHaveAttribute('aria-current', 'page');
  });

  it('marks Dach active on /tools/dach/', () => {
    usePathnameMock.mockReturnValue('/tools/dach/');
    render(<MobileBottomNav />);

    expect(screen.getByRole('link', { name: 'Dach' })).toHaveAttribute('aria-current', 'page');
  });

  it('marks no link active when pathname is null or does not match a tab', () => {
    usePathnameMock.mockReturnValue(null);
    const { rerender } = render(<MobileBottomNav />);

    for (const link of screen.getAllByRole('link')) {
      expect(link).not.toHaveAttribute('aria-current');
    }

    usePathnameMock.mockReturnValue('/tools/heizung/');
    rerender(<MobileBottomNav />);
    for (const link of screen.getAllByRole('link')) {
      expect(link).not.toHaveAttribute('aria-current');
    }
  });
});
