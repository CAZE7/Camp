import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, within } from '@testing-library/react';
import { ComponentTile } from './ComponentTile';
import type { Comp } from './catalog';
import * as drag from './drag';

const comp = {
  type: 'battery',
  label: 'Batterie',
  description: 'Akku',
  icon: () => null,
} as unknown as Comp;

/**
 * Nachtest 2026-10-16 / B-05: „Klick zum Hinzufügen (Desktop) — nur per
 * Enter möglich.“ Jeder Mausdruck startete den Ghost-Drag und schluckte
 * den Klick. Ein Klick ohne nennenswerte Bewegung muss hinzufügen, ein
 * echtes Ziehen darf es nicht zusätzlich tun.
 */
describe('ComponentTile — Klick fügt hinzu (Nachtest, Desktop)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
  });

  // Der Ghost-Drag hängt einen Klon an <body>; er wird hier nicht per Pointerup entfernt.
  afterEach(() => {
    document.querySelectorAll('body > [style*="position: fixed"]').forEach((node) => node.remove());
  });

  it('meldet den echten Auswahlzustand an der gültigen option-Rolle', () => {
    const onSelect = vi.fn();
    const { container } = render(<ComponentTile comp={comp} accent="default" selected onSelect={onSelect} />);
    const tile = within(container).getByRole('option', {
      name: /Hinzufügen: Batterie\./,
      selected: true,
    });

    expect(tile).toHaveAttribute('aria-selected', 'true');
    fireEvent.focus(tile);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('a desktop click without moving adds the component at the visible centre', () => {
    const addSpy = vi.spyOn(drag, 'addAtVisibleCenter').mockImplementation(() => {});
    const { container } = render(<ComponentTile comp={comp} accent="default" />);
    const tile = within(container).getByRole('option', { name: /Hinzufügen: Batterie\./ });

    fireEvent.pointerDown(tile, { pointerType: 'mouse', clientX: 100, clientY: 100 });
    fireEvent.click(tile, { clientX: 101, clientY: 100 });

    expect(addSpy).toHaveBeenCalledTimes(1);
  });

  it('a real drag (release far away) does not add on click', () => {
    const addSpy = vi.spyOn(drag, 'addAtVisibleCenter').mockImplementation(() => {});
    const { container } = render(<ComponentTile comp={comp} accent="default" />);
    const tile = within(container).getByRole('option', { name: /Hinzufügen: Batterie\./ });

    fireEvent.pointerDown(tile, { pointerType: 'mouse', clientX: 100, clientY: 100 });
    fireEvent.click(tile, { clientX: 400, clientY: 300 });

    expect(addSpy).not.toHaveBeenCalled();
  });

  it('enthält den sichtbaren Zeilentext zusammenhängend im zugänglichen Namen (WCAG 2.5.3)', () => {
    const { container } = render(<ComponentTile comp={{ ...comp, watts: 60 }} accent="default" />);
    const tile = within(container).getByRole('option');
    const words = (text: string) =>
      text
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean)
        .join(' ');

    // Der sichtbare Text trennt Bezeichnung und Beschreibung als Wörter …
    expect(words(tile.textContent ?? '')).toContain(words(`${comp.label} 60 W`));
    // … und steht genau so im Namen.
    expect(words(tile.getAttribute('aria-label') ?? '')).toContain(words(tile.textContent ?? ''));
  });

  it('rendert eigene Modelle mit Aktionen als native Buttons ohne role="option" oder aria-selected', () => {
    const customComp = {
      ...comp,
      label: 'Mein Custom Akku',
      isCustomPreset: true,
      presetId: 'custom:akku-1',
    } as unknown as Comp;
    const onRename = vi.fn();
    const onDelete = vi.fn();

    const { container } = render(
      <ComponentTile
        comp={customComp}
        accent="preset"
        selected
        onRenameCustomPreset={onRename}
        onDeleteCustomPreset={onDelete}
      />
    );

    expect(within(container).queryByRole('option')).not.toBeInTheDocument();
    const tile = within(container).getByRole('button', { name: /Hinzufügen: Mein Custom Akku\./ });
    expect(tile).not.toHaveAttribute('role');
    expect(tile).not.toHaveAttribute('aria-selected');
    expect(tile).toHaveAttribute('data-selected', 'true');
    expect(within(container).getByRole('button', { name: /Eigenes Modell umbenennen/ })).toBeInTheDocument();
    expect(within(container).getByRole('button', { name: /Eigenes Modell löschen/ })).toBeInTheDocument();
  });
});
