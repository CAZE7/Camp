import type React from 'react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Breadcrumbs, type Crumb } from './Breadcrumbs';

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
