import type React from 'react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { indexablePages, pageByPath } from '@/lib/seo/inventory';
import { breadcrumbNode } from '@/lib/seo/jsonLd';
import { siteUrl } from '@/lib/site';

import { Breadcrumbs, type Crumb } from './Breadcrumbs';
import { breadcrumbsFor } from './breadcrumbsFor';

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...rest
  }: {
    children: React.ReactNode;
    href: string;
    className?: string;
    'aria-label'?: string;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const TRAIL: Crumb[] = [
  { name: 'Startseite', path: '/' },
  { name: 'Wechselrichter', path: '/wechselrichter/' },
  { name: 'Wechselrichter-Größe berechnen', path: '/rechner/wechselrichter/' },
];

describe('Breadcrumbs', () => {
  it('renders desktop "/" separators before every item after index 0, including the current page', () => {
    render(<Breadcrumbs items={TRAIL} />);

    const nav = screen.getByRole('navigation', { name: 'Pfad' });
    const list = within(nav).getByRole('list');
    const listItems = within(list).getAllByRole('listitem');

    expect(listItems).toHaveLength(3);
    expect(listItems[0]?.textContent).toBe('Startseite');
    expect(listItems[1]?.textContent).toBe('/Wechselrichter');
    expect(listItems[2]?.textContent).toBe('/Wechselrichter-Größe berechnen');

    const current = within(list).getByText('Wechselrichter-Größe berechnen');
    expect(current).toHaveAttribute('aria-current', 'page');
  });

  it('renders a mobile-only parent link showing "← <Parent Label>" pointing to the parent route', () => {
    render(<Breadcrumbs items={TRAIL} />);

    const nav = screen.getByRole('navigation', { name: 'Pfad' });
    const mobileBackLink = Array.from(nav.querySelectorAll('a')).find((link) =>
      link.className.includes('sm:hidden')
    );

    expect(mobileBackLink).toBeDefined();
    expect(mobileBackLink).toHaveAttribute('href', '/wechselrichter/');
    expect(mobileBackLink?.textContent).toBe('←Wechselrichter');
  });

  it('omits the mobile back link when given a single-crumb trail', () => {
    render(<Breadcrumbs items={[{ name: 'Startseite', path: '/' }]} />);

    const nav = screen.getByRole('navigation', { name: 'Pfad' });
    expect(nav.querySelector('a.sm\\:hidden')).toBeNull();
    expect(within(nav).getByText('Startseite')).toHaveAttribute('aria-current', 'page');
  });

  it('applies WCAG 2.2 SC 2.5.8 minimum target-size classes to mobile and desktop links', () => {
    render(<Breadcrumbs items={TRAIL} />);

    const nav = screen.getByRole('navigation', { name: 'Pfad' });
    const mobileBackLink = Array.from(nav.querySelectorAll('a')).find((link) =>
      link.className.includes('sm:hidden')
    );
    expect(mobileBackLink).toHaveClass('inline-flex', 'min-h-11', 'min-w-6', 'items-center');

    const list = within(nav).getByRole('list');
    const desktopLinks = within(list).getAllByRole('link');
    expect(desktopLinks).toHaveLength(2);
    for (const link of desktopLinks) {
      expect(link).toHaveClass('inline-flex', 'min-h-9', 'min-w-6', 'items-center');
    }

    const current = within(list).getByText('Wechselrichter-Größe berechnen');
    expect(current).toHaveClass('inline-flex', 'min-h-9', 'items-center');
  });
});

describe('Breadcrumb-Abdeckung (UI + BreadcrumbList JSON-LD)', () => {
  const BREADCRUMB_KINDS = new Set(['pillar', 'cluster', 'rechner', 'ratgeber', 'werkzeug']);
  const relevantPages = indexablePages().filter(
    (page) => !page.canonicalPath && BREADCRUMB_KINDS.has(page.kind)
  );

  it('deckt alle relevanten Inhalts-, Rechner-, Beispiel-, Guide- und Tool-Seiten mit BreadcrumbList und Trailing-Slash-URLs ab', () => {
    expect(relevantPages.length).toBeGreaterThanOrEqual(45);

    for (const page of relevantPages) {
      expect(page.structuredData, `BreadcrumbList fehlt im Inventar: ${page.path}`).toContain(
        'BreadcrumbList'
      );

      const crumbs = breadcrumbsFor(page);
      expect(crumbs.length, `Zu kurze Brotkrume für ${page.path}`).toBeGreaterThanOrEqual(2);
      expect(crumbs[0], `Startseite fehlt am Anfang: ${page.path}`).toEqual({
        name: 'Startseite',
        path: '/',
      });
      expect(crumbs[crumbs.length - 1]?.path, `Letzte Station weicht ab: ${page.path}`).toBe(page.path);

      const uniquePaths = new Set(crumbs.map((crumb) => crumb.path));
      expect(uniquePaths.size, `Doppelte Station in ${page.path}`).toBe(crumbs.length);

      for (const crumb of crumbs) {
        expect(crumb.path.startsWith('/'), `Führender Slash fehlt: ${crumb.path}`).toBe(true);
        expect(crumb.path.endsWith('/'), `Trailing Slash fehlt: ${crumb.path}`).toBe(true);
        expect(pageByPath(crumb.path), `Unbekanntes Breadcrumb-Ziel: ${crumb.path}`).toBeDefined();
      }

      const jsonLd = breadcrumbNode({ path: page.path, items: crumbs });
      const elements = jsonLd['itemListElement'] as Array<{
        position: number;
        name: string;
        item: string;
      }>;
      expect(elements).toHaveLength(crumbs.length);
      elements.forEach((entry, index) => {
        expect(entry.position).toBe(index + 1);
        expect(entry.name).toBe(crumbs[index]!.name);
        expect(entry.item).toBe(siteUrl(crumbs[index]!.path));
        expect(entry.item.endsWith('/')).toBe(true);
      });
    }
  });

  it('enthält vollständige Elternebenen für Guides, Planer und Elektrik-Planung', () => {
    for (const guidePath of [
      '/guides/ausbau-fahrplan/',
      '/guides/camper-ausbauguide/',
      '/guides/holzausbau/',
    ] as const) {
      const page = pageByPath(guidePath)!;
      const paths = breadcrumbsFor(page).map((crumb) => crumb.path);
      expect(paths).toEqual(['/', '/guides/', guidePath]);
    }

    for (const elektrikToolPath of ['/planer/', '/elektrik-planung/'] as const) {
      const page = pageByPath(elektrikToolPath)!;
      const paths = breadcrumbsFor(page).map((crumb) => crumb.path);
      expect(paths).toEqual(['/', '/camper-elektrik/', elektrikToolPath]);
    }
  });
});
