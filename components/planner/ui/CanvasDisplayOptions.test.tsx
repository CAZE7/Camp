import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CanvasDisplayOptions } from './CanvasDisplayOptions';

const props = () => ({
  activeDomains: new Set(['DC_12V', 'AC_230V', 'Solar'] as const),
  onToggleDomain: vi.fn(),
  trunkMode: false,
  onToggleTrunkMode: vi.fn(),
  backboneGrouping: true,
  onToggleBackboneGrouping: vi.fn(),
  detailLevel: 'detail' as const,
  onSelectDetailLevel: vi.fn(),
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('CanvasDisplayOptions', () => {
  it('keeps all display switches directly reachable on a wide canvas', () => {
    // Auf breitem Canvas bleibt die Chip-Reihe direkt sichtbar.
    const handlers = props();
    render(<CanvasDisplayOptions {...handlers} />);

    expect(screen.getByRole('button', { name: '12V' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Trassen' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Hauptstromkreis' }));
    expect(handlers.onToggleBackboneGrouping).toHaveBeenCalledTimes(1);
  });

  it('uses a deliberate, 44 px popover trigger on narrow canvases', async () => {
    // AUDIT T1: `const x = window.matchMedia` ist eine ungebundene
    // Methoden-Referenz; spyOn ersetzt dieselbe Methode nachvollziehbar und
    // stellt sie am Ende selbst zurück.
    const matchMediaStub = (query: string) => ({
      matches: query === '(max-width: 2047.98px)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    const matchMediaSpy = vi
      .spyOn(window, 'matchMedia')
      .mockImplementation(matchMediaStub as unknown as typeof window.matchMedia);
    const handlers = props();
    render(<CanvasDisplayOptions {...handlers} />);

    const trigger = await screen.findByTestId('canvas-display-options');
    expect(trigger).toHaveClass('min-h-11');
    expect(trigger).toHaveTextContent('Darstellung');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    // Mehrere Umschalter lassen sich in einer Popover-Sitzung schalten, ohne
    // dass das Panel nach jedem Klick zufällt.
    fireEvent.click(screen.getByRole('button', { name: 'Trassen' }));
    expect(handlers.onToggleTrunkMode).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(screen.getByRole('button', { name: '12V' }));
    expect(handlers.onToggleDomain).toHaveBeenCalledWith('DC_12V');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Ansichtsoptionen schließen' }));
    expect(screen.queryByRole('button', { name: 'Ansichtsoptionen schließen' })).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    matchMediaSpy.mockRestore();
  });

  /**
   * UX-Reset 2026-09 / RECHERCHE C1: Der Detailgrad ist ein bewusster
   * Schalter — bei 30–50 Bauteilen ist die volle Karte das größte
   * Lesbarkeitsproblem, aber automatisch umschalten darf er nicht (M8-1).
   */
  it('bietet den Detailgrad als ausdrücklichen Schalter an', () => {
    const handlers = props();
    render(<CanvasDisplayOptions {...handlers} />);

    expect(screen.getByTestId('detail-level-detail')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('detail-level-overview')).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByTestId('detail-level-overview'));
    expect(handlers.onSelectDetailLevel).toHaveBeenCalledWith('overview');
  });

  it('sperrt Hauptstromkreis mit Hinweis und lässt Domänenfilter sowie Detailgrad aktiv', () => {
    const handlers = props();
    render(
      <CanvasDisplayOptions
        {...handlers}
        variant="flow"
        backboneGroupingDisabled
        backboneGroupingDisabledReason="Nur im Detailplan verfügbar"
      />
    );

    const backboneBtn = screen.getByRole('button', { name: /Hauptstromkreis/ });
    expect(backboneBtn).toBeDisabled();
    expect(backboneBtn).toHaveAttribute('title', 'Nur im Detailplan verfügbar');
    expect(backboneBtn).toHaveAttribute('aria-label', 'Hauptstromkreis — Nur im Detailplan verfügbar');
    expect(screen.getByTestId('backbone-grouping-disabled-note')).toHaveTextContent(
      'Nur im Detailplan verfügbar'
    );

    fireEvent.click(backboneBtn);
    expect(handlers.onToggleBackboneGrouping).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '12V' }));
    expect(handlers.onToggleDomain).toHaveBeenCalledWith('DC_12V');

    fireEvent.click(screen.getByTestId('detail-level-overview'));
    expect(handlers.onSelectDetailLevel).toHaveBeenCalledWith('overview');
  });

  it('nutzt einen neutralen Hinweis, wenn Hauptstromkreis ohne expliziten Grund gesperrt ist', () => {
    const handlers = props();
    render(<CanvasDisplayOptions {...handlers} variant="flow" backboneGroupingDisabled />);

    const backboneBtn = screen.getByRole('button', { name: /Hauptstromkreis/ });
    expect(backboneBtn).toBeDisabled();
    expect(backboneBtn).toHaveAttribute('title', 'Derzeit nicht verfügbar');
    expect(backboneBtn).toHaveAttribute('aria-label', 'Hauptstromkreis — Derzeit nicht verfügbar');

    const note = screen.getByTestId('backbone-grouping-disabled-note');
    expect(note).toHaveTextContent('Hauptstromkreis: Derzeit nicht verfügbar');
    expect(note).not.toHaveTextContent('Nur im Detailplan verfügbar');
  });
});

describe('CanvasDisplayOptions · Mehrfach-Umschalter und Schließen', () => {
  it('hält das Popover über mehrere Filter-Klicks offen und schließt per Escape oder Klick außerhalb', () => {
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(max-width: 2047.98px)',
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          onchange: null,
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList
    );
    const handlers = props();
    render(<CanvasDisplayOptions {...handlers} />);

    const trigger = screen.getByTestId('canvas-display-options');
    expect(trigger).toHaveTextContent('Darstellung');
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(screen.getByRole('button', { name: '12V' }));
    fireEvent.click(screen.getByRole('button', { name: '230V' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hauptstromkreis' }));
    expect(handlers.onToggleDomain).toHaveBeenCalledTimes(2);
    expect(handlers.onToggleBackboneGrouping).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    fireEvent.pointerDown(document.body);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    matchMediaSpy.mockRestore();
  });

  it('stellt den Fokus beim Schließen per Escape, Schließen-Knopf oder Detailgrad-Wahl wieder her, nicht aber bei Klick außerhalb', () => {
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(max-width: 2047.98px)',
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          onchange: null,
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList
    );
    const handlers = props();
    render(
      <div>
        <CanvasDisplayOptions {...handlers} />
        <button type="button" data-testid="outside-canvas-btn">
          Außen
        </button>
      </div>
    );

    const trigger = screen.getByTestId('canvas-display-options');

    // 1. Escape while focused inside panel restores focus to trigger.
    fireEvent.click(trigger);
    const domainBtn = screen.getByRole('button', { name: '12V' });
    domainBtn.focus();
    expect(document.activeElement).toBe(domainBtn);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);

    // 2. Close button restores focus to trigger.
    fireEvent.click(trigger);
    const closeBtn = screen.getByRole('button', { name: 'Ansichtsoptionen schließen' });
    closeBtn.focus();
    fireEvent.click(closeBtn);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);

    // 3. Detail-level selection closes popover and restores focus to trigger.
    fireEvent.click(trigger);
    const detailBtn = screen.getByTestId('detail-level-overview');
    detailBtn.focus();
    fireEvent.click(detailBtn);
    expect(handlers.onSelectDetailLevel).toHaveBeenCalledWith('overview');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);

    // 4. Outside pointer click dismisses without pulling focus back to trigger.
    fireEvent.click(trigger);
    const outsideBtn = screen.getByTestId('outside-canvas-btn');
    outsideBtn.focus();
    fireEvent.pointerDown(outsideBtn);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(outsideBtn);

    matchMediaSpy.mockRestore();
  });

  it('fängt Escape in der Capture-Phase vor einem Dokument-Bubble-Handler ab und weicht einem offenen Modal aus', () => {
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(max-width: 2047.98px)',
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          onchange: null,
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList
    );
    const bubbleEscapeSpy = vi.fn();
    const bubbleListener = (event: KeyboardEvent) => {
      if (event.key === 'Escape') bubbleEscapeSpy(event.defaultPrevented);
    };
    document.addEventListener('keydown', bubbleListener);

    try {
      const handlers = props();
      render(<CanvasDisplayOptions {...handlers} />);

      const trigger = screen.getByTestId('canvas-display-options');
      fireEvent.click(trigger);
      const domainBtn = screen.getByRole('button', { name: '12V' });
      domainBtn.focus();

      const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      fireEvent(domainBtn, escapeEvent);

      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(escapeEvent.defaultPrevented).toBe(true);
      expect(bubbleEscapeSpy).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(trigger);

      // Bei offenem Modal darf das Popover Escape weder abfangen noch schließen.
      fireEvent.click(trigger);
      expect(trigger).toHaveAttribute('aria-expanded', 'true');
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      document.body.appendChild(modal);
      try {
        const modalEscapeEvent = new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        });
        fireEvent(modal, modalEscapeEvent);

        expect(trigger).toHaveAttribute('aria-expanded', 'true');
        expect(modalEscapeEvent.defaultPrevented).toBe(false);
        expect(bubbleEscapeSpy).toHaveBeenCalledTimes(1);
        expect(bubbleEscapeSpy).toHaveBeenCalledWith(false);
      } finally {
        modal.remove();
      }
    } finally {
      document.removeEventListener('keydown', bubbleListener);
      matchMediaSpy.mockRestore();
    }
  });
});
