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

    expect(screen.getByRole('navigation', { name: 'Schnellnavigation' })).toBeInTheDocument();
    expect(container.firstElementChild?.className).toContain('pb-16');
    expect(container.firstElementChild?.className).toContain('md:pb-0');
  });

  it('renders MobileBottomNav and mobile bottom padding by default for tool variant', () => {
    const { container } = render(
      <PageShell variant="tool">
        <p>Werkzeug</p>
      </PageShell>
    );

    expect(screen.getByRole('navigation', { name: 'Schnellnavigation' })).toBeInTheDocument();
    expect(container.firstElementChild?.className).toContain('pb-16');
  });

  it('omits MobileBottomNav and pb-16 for app variant', () => {
    const { container } = render(
      <PageShell variant="app">
        <p>Planer</p>
      </PageShell>
    );

    expect(screen.queryByRole('navigation', { name: 'Schnellnavigation' })).not.toBeInTheDocument();
    expect(container.firstElementChild?.className).not.toContain('pb-16');
  });

  it('allows opting out of MobileBottomNav and pb-16 via bottomNav={null}', () => {
    const { container } = render(
      <PageShell variant="article" bottomNav={null}>
        <p>Ohne Leiste</p>
      </PageShell>
    );

    expect(screen.queryByRole('navigation', { name: 'Schnellnavigation' })).not.toBeInTheDocument();
    expect(container.firstElementChild?.className).not.toContain('pb-16');
  });
});
