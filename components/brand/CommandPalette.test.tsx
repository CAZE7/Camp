import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CommandPalette, CommandPaletteTrigger } from './CommandPalette';

const { geklickt } = vi.hoisted(() => ({ geklickt: [] as string[] }));

// next/link wird durch einen einfachen Anker ersetzt: Der Test prüft das
// Verhalten der Palette, nicht die Navigation von Next. `preventDefault`
// hält jsdom davon ab, eine echte Navigation zu versuchen.
vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    onClick,
    ...rest
  }: {
    children: React.ReactNode;
    href: string;
    onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  }) => (
    <a
      href={href}
      onClick={(event) => {
        event.preventDefault();
        geklickt.push(href);
        onClick?.(event);
      }}
      {...rest}
    >
      {children}
    </a>
  ),
}));

/**
 * Der Dialog wird genau einmal gerendert, die Auslöser dürfen mehrfach
 * stehen. Deshalb wird hier beides zusammen gerendert — wie auf der Seite.
 */
function renderPalette() {
  return render(
    <>
      <CommandPalette />
      <CommandPaletteTrigger />
      <CommandPaletteTrigger variant="hero" />
    </>
  );
}

describe('CommandPalette', () => {
  it('öffnet und schließt mit ⌘K', () => {
    renderPalette();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: 'k', metaKey: true });
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: 'k', metaKey: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('öffnet genau EINEN Dialog, auch wenn mehrere Auslöser im Dokument stehen', () => {
    renderPalette();

    fireEvent.keyDown(document.body, { key: 'k', metaKey: true });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);

    fireEvent.keyDown(document.body, { key: 'k', metaKey: true });
    expect(screen.queryAllByRole('dialog')).toHaveLength(0);
  });

  it('öffnet über jeden Auslöser den einen Dialog', () => {
    renderPalette();

    const ausloeser = screen.getAllByRole('button', { name: /Befehlspalette öffnen/ });
    expect(ausloeser).toHaveLength(2);

    const [kopfleiste, hero] = ausloeser;
    if (!kopfleiste || !hero) throw new Error('zwei Auslöser erwartet');

    fireEvent.click(kopfleiste);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.keyDown(document.body, { key: 'Escape' });

    fireEvent.click(hero);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('öffnet auch mit Strg+K und lässt die Taste in Textfeldern', () => {
    renderPalette();

    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });

    // In einem Eingabefeld gehört die Taste dem Feld, nicht der Palette.
    const feld = document.createElement('input');
    document.body.appendChild(feld);
    fireEvent.keyDown(feld, { key: 'k', metaKey: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    feld.remove();
  });

  it('findet Werkzeuge, Rechner und Vorlagen', () => {
    renderPalette();
    fireEvent.keyDown(document.body, { key: 'k', metaKey: true });

    const feld = screen.getByRole('combobox');
    fireEvent.change(feld, { target: { value: 'dach' } });

    const treffer = screen.getAllByRole('option');
    expect(treffer.length).toBeGreaterThan(0);
    expect(treffer[0]).toHaveTextContent('Dach belegen');
  });

  it('meldet, wenn nichts gefunden wurde', () => {
    renderPalette();
    fireEvent.keyDown(document.body, { key: 'k', metaKey: true });

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'xyz-ohne-treffer' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText(/Nichts gefunden/)).toBeInTheDocument();
  });

  it('wandert mit den Pfeiltasten und öffnet den Treffer mit Enter', () => {
    geklickt.length = 0;
    renderPalette();
    fireEvent.keyDown(document.body, { key: 'k', metaKey: true });

    const feld = screen.getByRole('combobox');
    fireEvent.change(feld, { target: { value: 'dach' } });

    const treffer = screen.getAllByRole('option');
    expect(treffer[0]).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(feld, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(feld, { key: 'Enter' });
    expect(geklickt).toHaveLength(1);
    expect(geklickt[0]).toContain('dach');
    // Die Palette schließt sich nach der Auswahl.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('öffnet die Palette auch über den Bus der Seite', () => {
    renderPalette();
    // Ein Auslöser außerhalb der Palette meldet über den Bus.
    fireEvent(window, new CustomEvent('camp:palette-open'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
