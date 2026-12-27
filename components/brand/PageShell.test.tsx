import type React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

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

import { PageShell } from './PageShell';

describe('PageShell', () => {
  it('renders MobileBottomNav and mobile bottom padding by default for article variant', () => {
    const { container } = render(
      <PageShell variant="article">
        <p>Artikelinhalt</p>
      </PageShell>
    );

    const bottomNav = screen.getByRole('navigation', { name: 'Schnellnavigation' });
    expect(bottomNav).toBeInTheDocument();
    expect(bottomNav).toHaveAttribute('data-mobile-bottom-nav');
    expect(container.firstElementChild?.className).toContain('pb-[calc(4rem+env(safe-area-inset-bottom))]');
    expect(container.firstElementChild?.className).toContain('md:pb-0');

    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main');
    expect(main).toHaveAttribute('tabindex', '-1');
  });

  it('renders MobileBottomNav and mobile bottom padding by default for tool variant', () => {
    const { container } = render(
      <PageShell variant="tool">
        <p>Werkzeug</p>
      </PageShell>
    );

    const bottomNav = screen.getByRole('navigation', { name: 'Schnellnavigation' });
    expect(bottomNav).toBeInTheDocument();
    expect(bottomNav).toHaveAttribute('data-mobile-bottom-nav');
    expect(container.firstElementChild?.className).toContain('pb-[calc(4rem+env(safe-area-inset-bottom))]');
    expect(container.firstElementChild?.className).toContain('md:pb-0');
    expect(screen.getByRole('main')).toHaveAttribute('tabindex', '-1');
  });

  it('omits MobileBottomNav and mobile bottom padding for app variant', () => {
    const { container } = render(
      <PageShell variant="app">
        <p>Planer</p>
      </PageShell>
    );

    expect(screen.queryByRole('navigation', { name: 'Schnellnavigation' })).not.toBeInTheDocument();
    expect(container.querySelector('nav[data-mobile-bottom-nav]')).toBeNull();
    expect(container.firstElementChild?.className).not.toContain(
      'pb-[calc(4rem+env(safe-area-inset-bottom))]'
    );
  });

  it('allows opting out of MobileBottomNav and mobile bottom padding via bottomNav={null}', () => {
    const { container } = render(
      <PageShell variant="article" bottomNav={null}>
        <p>Ohne Leiste</p>
      </PageShell>
    );

    expect(screen.queryByRole('navigation', { name: 'Schnellnavigation' })).not.toBeInTheDocument();
    expect(container.querySelector('nav[data-mobile-bottom-nav]')).toBeNull();
    expect(container.firstElementChild?.className).not.toContain(
      'pb-[calc(4rem+env(safe-area-inset-bottom))]'
    );
    expect(screen.getByRole('main')).toHaveAttribute('tabindex', '-1');
  });
});
