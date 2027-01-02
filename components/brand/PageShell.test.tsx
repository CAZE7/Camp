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

  it('renders Breadcrumbs inside main#main without constraining them by mainClassName', () => {
    const breadcrumbs = [
      { name: 'Startseite', path: '/' },
      { name: 'Elektroplanung', path: '/elektrik-planung/' },
    ] as const;

    render(
      <PageShell variant="article" breadcrumbs={breadcrumbs} mainClassName="container-page">
        <p>Hauptinhalt</p>
      </PageShell>
    );

    const main = screen.getByRole('main');
    const breadcrumbNav = screen.getByRole('navigation', { name: 'Pfad' });

    expect(main).toHaveAttribute('id', 'main');
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(main).toContainElement(breadcrumbNav);

    // Full-bleed Breadcrumb-Streifen liegt direkt in <main> und nicht innerhalb von container-page.
    const breadcrumbStrip = breadcrumbNav.closest('.bg-surface-panel');
    expect(breadcrumbStrip).not.toBeNull();
    expect(breadcrumbStrip?.parentElement).toBe(main);
    expect(breadcrumbStrip?.className).toContain('border-b');
    expect(breadcrumbStrip?.className).toContain('border-rule');
    expect(breadcrumbStrip?.className).not.toContain('container-page');
    expect(breadcrumbNav.closest('.container-page')).toBeNull();

    // mainClassName liegt auf dem inneren Inhalts-Wrapper in <main>, nicht auf <main> selbst.
    expect(main.className).not.toContain('container-page');
    const contentWrapper = screen.getByText('Hauptinhalt').parentElement;
    expect(contentWrapper?.parentElement).toBe(main);
    expect(contentWrapper?.className).toContain('container-page');
    expect(contentWrapper?.className).toContain('flex-1');
  });

  it('applies center and tool flex classes to the inner content wrapper inside main#main', () => {
    const { rerender } = render(
      <PageShell variant="article" center mainClassName="max-w-2xl">
        <p>Zentriert</p>
      </PageShell>
    );

    const centeredMain = screen.getByRole('main');
    const centeredWrapper = screen.getByText('Zentriert').parentElement;
    expect(centeredMain.className).toContain('flex');
    expect(centeredMain.className).toContain('flex-col');
    expect(centeredWrapper?.parentElement).toBe(centeredMain);
    expect(centeredWrapper?.className).toContain('flex-1');
    expect(centeredWrapper?.className).toContain('justify-center');
    expect(centeredWrapper?.className).toContain('max-w-2xl');

    rerender(
      <PageShell variant="tool" mainClassName="pb-16">
        <p>Werkzeugfläche</p>
      </PageShell>
    );

    const toolMain = screen.getByRole('main');
    const toolWrapper = screen.getByText('Werkzeugfläche').parentElement;
    expect(toolWrapper?.parentElement).toBe(toolMain);
    expect(toolWrapper?.className).toContain('flex-1');
    expect(toolWrapper?.className).toContain('flex-col');
    expect(toolWrapper?.className).toContain('pb-16');
  });
});
