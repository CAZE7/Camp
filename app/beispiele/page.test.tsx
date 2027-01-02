import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PLANNER_TEMPLATES } from '@/lib/planner/templateCatalog';
import { buildPinterestSaveUrl, pinCardsForPath } from '@/lib/seo/pinCards';

import BeispielePage from './page';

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

vi.mock('next/navigation', () => ({
  usePathname: () => '/beispiele/',
}));

describe('/beispiele/ Galerie', () => {
  it('zeigt alle 7 Vorlagen als Karten mit primärem Planer-Button und Detail-Link', () => {
    render(<BeispielePage />);

    const articles = screen.getAllByRole('article');
    expect(articles).toHaveLength(PLANNER_TEMPLATES.length);

    for (const template of PLANNER_TEMPLATES) {
      const heading = screen.getByRole('heading', { name: template.label, level: 3 });
      const card = heading.closest('article')!;
      expect(within(card).getByRole('link', { name: /Im Planer öffnen/i })).toHaveAttribute(
        'href',
        template.href
      );
      expect(within(card).getByRole('link', { name: /Details & Stückliste/i })).toHaveAttribute(
        'href',
        template.detailPath
      );
    }
  });

  it('filtert die Vorlagen nach Spannung, 230 V und EBL-Nachrüstung', () => {
    render(<BeispielePage />);

    const filterGroup = screen.getByRole('group', { name: 'Vorlagen filtern' });

    fireEvent.click(within(filterGroup).getByRole('button', { name: '24 V' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Autark 24 V', level: 3 })).toBeInTheDocument();

    fireEvent.click(within(filterGroup).getByRole('button', { name: '48 V' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Expedition 48 V', level: 3 })).toBeInTheDocument();

    fireEvent.click(within(filterGroup).getByRole('button', { name: 'EBL-Nachrüstung' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'EBL-Nachrüstung', level: 3 })).toBeInTheDocument();

    fireEvent.click(within(filterGroup).getByRole('button', { name: 'Mit 230 V' }));
    expect(screen.getAllByRole('article')).toHaveLength(7);

    fireEvent.click(within(filterGroup).getByRole('button', { name: '12 V' }));
    expect(screen.getAllByRole('article')).toHaveLength(6);

    fireEvent.click(within(filterGroup).getByRole('button', { name: 'Alle (8)' }));
    expect(screen.getAllByRole('article')).toHaveLength(8);
  });

  it('rendert zugeordnete Pinterest-Merkkarten nur dann, wenn /beispiele/ Pins im Manifest besitzt', () => {
    const pins = pinCardsForPath('/beispiele/');
    render(<BeispielePage />);

    if (pins.length === 0) {
      expect(screen.queryByRole('heading', { name: /Merkkarte/i })).toBeNull();
      return;
    }

    expect(
      screen.getByRole('heading', {
        level: 2,
        name: pins.length > 1 ? 'Merkkarten zum Speichern' : 'Merkkarte zum Speichern',
      })
    ).toBeInTheDocument();

    for (const pin of pins) {
      const image = screen.getByRole('img', { name: pin.alt });
      expect(image).toHaveAttribute('src', `/pins/${pin.filename}`);

      const saveLink = screen.getByRole('link', { name: `Auf Pinterest merken: ${pin.title}` });
      expect(saveLink).toHaveAttribute('href', buildPinterestSaveUrl(pin));

      const downloadLink = screen.getByRole('link', { name: `PNG herunterladen: ${pin.title}` });
      expect(downloadLink).toHaveAttribute('href', `/pins/${pin.filename}`);
      expect(downloadLink).toHaveAttribute('download', pin.filename);
    }
  });

  it('rendert Weiter im Thema als flache Haarlinien-Zeilen ohne node-card-Boxen', () => {
    render(<BeispielePage />);

    const heading = screen.getByRole('heading', { level: 2, name: 'Weiter im Thema' });
    const section = heading.closest('section')!;
    expect(section.querySelectorAll('.node-card')).toHaveLength(0);

    const items = within(section).getAllByRole('listitem');
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item).toHaveClass('border-t', 'border-rule');
    }
  });
});
