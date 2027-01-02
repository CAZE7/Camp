import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { VerificationSeal } from './VerificationSeal';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { verificationSummary } from '../utils/verificationWarnings';
import { verifyPlan } from '@/lib/verify';
import { healthyDcPlan, islandPlan, type FixturePlan } from '@/lib/verify/planFixtures';

/**
 * PRÜFSIEGEL — was der Nutzer über den Prüfstand erfährt.
 *
 * Die Warn-Zentrale kann nur zeigen, was sie GEFUNDEN hat. Sie kann nicht
 * zeigen, was sie NICHT geprüft hat: »keine Hinweise« sah aus wie »alles in
 * Ordnung«. Das Siegel macht die Lücke sichtbar — Verdikt, Abdeckung,
 * Modellgrenzen, Zertifikat — und benennt die Zahlen der Engine, ohne sie
 * umzudeuten (»ohne Gegenstand« ist NICHT »bestanden«).
 */
const summaryFor = (fixture: FixturePlan) =>
  verificationSummary(
    verifyPlan({
      nodes: fixture.nodes as never,
      edges: fixture.edges as never,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    })
  );

const open = (fixture: FixturePlan) => {
  render(<VerificationSeal summary={summaryFor(fixture)} />);
  fireEvent.click(screen.getByTestId('verification-seal-toggle'));
};

describe('VerificationSeal', () => {
  it('zeigt das Verdikt und die Zahl der angewandten Regeln', () => {
    render(<VerificationSeal summary={summaryFor(healthyDcPlan())} />);
    const button = screen.getByTestId('verification-seal-toggle');
    expect(button).toHaveTextContent('Prüfbericht:');
    expect(button).toHaveTextContent('Bestanden');
    const gesund = summaryFor(healthyDcPlan());
    expect(button.textContent).toMatch(
      // Der Katalog nennt alle Regeln, angewandt nur die mit Gegenstand im Plan.
      new RegExp(`${gesund.exercised} von ${gesund.exercised + gesund.notApplicable} Regeln angewandt`)
    );
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('klappt den Bericht auf und wieder zu', () => {
    render(<VerificationSeal summary={summaryFor(healthyDcPlan())} />);
    const button = screen.getByTestId('verification-seal-toggle');
    expect(screen.queryByTestId('verification-seal-panel')).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(screen.getByTestId('verification-seal-panel')).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(button);
    expect(screen.queryByTestId('verification-seal-panel')).not.toBeInTheDocument();
  });

  it('weist »kommt nicht vor« getrennt von »erfüllt« aus', () => {
    open(healthyDcPlan());
    const panel = screen.getByTestId('verification-seal-panel');
    expect(panel).toHaveTextContent('kommt nicht vor');
    // Die Kennzahl sagt im Klartext, dass »nicht angewandt« kein »bestanden«
    // ist — sonst läse sich ein Plan mit neun ungeprüften Regeln als grün.
    expect(screen.getByTitle(/NICHT als erfüllt/)).toBeInTheDocument();
  });

  it('nennt die fünf Durchgänge mit ihrem Zustand', () => {
    open(islandPlan());
    const panel = screen.getByTestId('verification-seal-panel');
    expect(panel).toHaveTextContent('1. Syntax & Konnektivität');
    expect(panel).toHaveTextContent('5. Erdung & Personenschutz');
    expect(panel).toHaveTextContent('nicht erfüllt');
    expect(panel).toHaveTextContent(/11 Regeln/);
  });

  it('zeigt die Modellgrenzen und das Zertifikat', () => {
    const summary = summaryFor(healthyDcPlan());
    render(<VerificationSeal summary={summary} />);
    fireEvent.click(screen.getByTestId('verification-seal-toggle'));
    const panel = screen.getByTestId('verification-seal-panel');
    expect(panel).toHaveTextContent('Modellgrenzen');
    expect(panel).toHaveTextContent('EINLEITERIG');
    expect(panel).toHaveTextContent(summary.certificateHash);
    expect(panel).toHaveTextContent(summary.planFingerprintHash);
    expect(panel).toHaveTextContent('PRACTICE');
    expect(panel).toHaveTextContent('VEHICLE');
  });

  it('meldet ein negatives Verdikt farblich und im Klartext', () => {
    render(<VerificationSeal summary={summaryFor(islandPlan())} />);
    const button = screen.getByTestId('verification-seal-toggle');
    expect(button).toHaveTextContent('Nicht bestanden');
    expect(button.className).toContain('border-warn-critical');
  });

  it('zeigt das Verdikt genau so, wie der Adapter es ausgibt (keine Zweitdeutung)', () => {
    // Die Bewertung eines unbekannten Verdikts prüft der Adapter
    // (`verificationWarnings.test.ts`); hier gilt nur: Das Siegel zeigt die
    // übergebene Beschriftung und Färbung unverändert an.
    const healthy = summaryFor(healthyDcPlan());
    render(
      <VerificationSeal
        summary={{ ...healthy, verdict: 'UNKNOWN_VERDICT' as never, label: 'Nicht bestanden', tone: 'bad' }}
      />
    );
    const button = screen.getByTestId('verification-seal-toggle');
    expect(button).toHaveTextContent('Nicht bestanden');
    expect(button.className).toContain('border-warn-critical');
  });
});

describe('VerificationSeal — nächster Schritt', () => {
  it('zeigt den Handlungssatz im Bericht, wenn er übergeben wird', () => {
    render(
      <VerificationSeal
        summary={summaryFor(islandPlan())}
        nextStep="3 Angabe(n) fehlen oder sind zu korrigieren. Erster Schritt: Länge eintragen."
      />
    );
    fireEvent.click(screen.getByTestId('verification-seal-toggle'));
    expect(screen.getByTestId('verification-next-step')).toHaveTextContent('Erster Schritt');
  });

  it('ohne Handlungssatz bleibt das Siegel unverändert (kein leerer Platzhalter)', () => {
    render(<VerificationSeal summary={summaryFor(healthyDcPlan())} />);
    fireEvent.click(screen.getByTestId('verification-seal-toggle'));
    expect(screen.queryByTestId('verification-next-step')).toBeNull();
  });
});

describe('VerificationSeal — Portal & dynamische Verankerung', () => {
  it('rendert das Panel als Portal am Body und verankert es unter aktiven Bannern', () => {
    const banner = document.createElement('div');
    banner.setAttribute('data-testid', 'readonly-share-banner');
    banner.getBoundingClientRect = () =>
      ({ top: 95, bottom: 135, left: 0, right: 1280, width: 1280, height: 40 }) as DOMRect;
    document.body.appendChild(banner);

    try {
      const { container } = render(<VerificationSeal summary={summaryFor(healthyDcPlan())} />);
      const trigger = screen.getByTestId('verification-seal-toggle');
      trigger.getBoundingClientRect = () =>
        ({ top: 50, bottom: 94, left: 1000, right: 1060, width: 60, height: 44 }) as DOMRect;

      fireEvent.click(trigger);

      const panel = screen.getByTestId('verification-seal-panel');
      expect(panel.parentElement).toBe(document.body);
      expect(container.contains(panel)).toBe(false);
      expect(panel.style.getPropertyValue('--planner-verification-top')).toBe('141px');
    } finally {
      banner.remove();
    }
  });

  afterEach(() => {
    usePlannerStore.setState({ readOnlyShare: false, plannerMessage: null });
  });

  it('beobachtet Trigger und Chrome-Leisten per ResizeObserver, überspringt unveränderte CSS-Writes und liest bei 100 Canvas-Mutationen kein Layout', async () => {
    const toolbar = document.createElement('div');
    toolbar.setAttribute('data-testid', 'planner-toolbar');
    let toolbarBottom = 88;
    const toolbarRectSpy = vi.fn(
      () => ({ top: 40, bottom: toolbarBottom, left: 0, right: 1280, width: 1280, height: 48 }) as DOMRect
    );
    toolbar.getBoundingClientRect = toolbarRectSpy;
    document.body.appendChild(toolbar);

    const canvasNode = document.createElement('div');
    canvasNode.className = 'react-flow__node';
    document.body.appendChild(canvasNode);

    const observedElements: Element[] = [];
    let resizeCallback: ResizeObserverCallback | null = null;
    const disconnectSpy = vi.fn();
    const OriginalResizeObserver = globalThis.ResizeObserver;
    class MockResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        resizeCallback = callback;
      }
      observe = vi.fn((el: Element) => {
        observedElements.push(el);
      });
      disconnect = disconnectSpy;
      unobserve = vi.fn();
    }
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    const rafQueue: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    const cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    const mutationObserveSpy = vi.spyOn(MutationObserver.prototype, 'observe');

    try {
      const { unmount } = render(<VerificationSeal summary={summaryFor(healthyDcPlan())} />);
      const trigger = screen.getByTestId('verification-seal-toggle');
      const triggerRectSpy = vi.fn(
        () => ({ top: 44, bottom: 84, left: 1000, right: 1060, width: 60, height: 40 }) as DOMRect
      );
      trigger.getBoundingClientRect = triggerRectSpy;

      fireEvent.click(trigger);

      const panel = screen.getByTestId('verification-seal-panel');
      expect(panel.style.getPropertyValue('--planner-verification-top')).toBe('94px');
      expect(observedElements).toContain(trigger);
      expect(observedElements).toContain(toolbar);
      expect(mutationObserveSpy).not.toHaveBeenCalledWith(document.body, expect.anything());

      // 100 unrelated canvas attribute & child mutations must trigger zero layout reads
      toolbarRectSpy.mockClear();
      triggerRectSpy.mockClear();
      const setPropertySpy = vi.spyOn(panel.style, 'setProperty');

      await act(async () => {
        for (let i = 0; i < 100; i += 1) {
          canvasNode.setAttribute('style', `transform: translate(${i}px, ${i}px)`);
          const child = document.createElement('span');
          canvasNode.appendChild(child);
          child.remove();
          await Promise.resolve();
        }
      });

      expect(toolbarRectSpy).not.toHaveBeenCalled();
      expect(triggerRectSpy).not.toHaveBeenCalled();
      expect(setPropertySpy).not.toHaveBeenCalled();

      // Triggering ResizeObserver with unchanged geometry skips writing --planner-verification-top
      const triggerResize = resizeCallback as ResizeObserverCallback | null;
      expect(triggerResize).not.toBeNull();
      act(() => {
        triggerResize?.([], {} as ResizeObserver);
        const queued = rafQueue.splice(0, rafQueue.length);
        queued.forEach((cb) => cb(16));
      });
      expect(toolbarRectSpy).toHaveBeenCalledTimes(1);
      expect(setPropertySpy).not.toHaveBeenCalled();

      // Changing chrome height updates --planner-verification-top on the next rAF
      toolbarBottom = 120;
      act(() => {
        triggerResize?.([], {} as ResizeObserver);
        const queued = rafQueue.splice(0, rafQueue.length);
        queued.forEach((cb) => cb(32));
      });
      expect(setPropertySpy).toHaveBeenCalledWith('--planner-verification-top', '126px');
      expect(panel.style.getPropertyValue('--planner-verification-top')).toBe('126px');

      // Toggling readOnlyShare / plannerMessage chrome state re-runs positioning via repositionKey
      const banner = document.createElement('div');
      banner.setAttribute('data-testid', 'readonly-share-banner');
      banner.getBoundingClientRect = () =>
        ({ top: 120, bottom: 160, left: 0, right: 1280, width: 1280, height: 40 }) as DOMRect;
      document.body.appendChild(banner);
      try {
        act(() => {
          usePlannerStore.setState({ readOnlyShare: true });
        });
        expect(panel.style.getPropertyValue('--planner-verification-top')).toBe('166px');
        expect(observedElements).toContain(banner);
      } finally {
        banner.remove();
      }

      unmount();
      expect(disconnectSpy).toHaveBeenCalled();
    } finally {
      globalThis.ResizeObserver = OriginalResizeObserver;
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
      mutationObserveSpy.mockRestore();
      toolbar.remove();
      canvasNode.remove();
    }
  });
});

describe('VerificationSeal — Barrierefreiheit & Fokusführung', () => {
  it('verschiebt den Anfangsfokus in den Dialog, setzt Hintergrund inert und schließt Backdrop aus der Tab-Folge aus', async () => {
    const { container } = render(
      <div>
        <button type="button">Hintergrund-Werkzeug</button>
        <VerificationSeal summary={summaryFor(healthyDcPlan())} />
      </div>
    );

    const trigger = screen.getByTestId('verification-seal-toggle');
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');

    trigger.focus();
    fireEvent.click(trigger);

    const closeButton = screen.getByTestId('verification-seal-close');
    const body = screen.getByTestId('verification-sheet-body');
    const backdrop = screen.getByRole('button', { name: 'Prüfbericht zuklappen' });

    expect(backdrop).toHaveAttribute('tabindex', '-1');
    expect(body).toHaveAttribute('tabindex', '0');
    expect(body).toHaveAttribute('role', 'region');
    expect(body).toHaveAccessibleName('Prüfbericht Inhalt');
    expect(container).toHaveAttribute('inert');

    await waitFor(() => {
      expect(closeButton).toHaveFocus();
    });

    fireEvent.click(backdrop);
    expect(screen.queryByTestId('verification-seal-panel')).not.toBeInTheDocument();
    expect(container).not.toHaveAttribute('inert');
    expect(trigger).toHaveFocus();
  });

  it('hält Tab und Shift+Tab zwischen Schließen, Berichtskörper und Technische Details gefangen', async () => {
    render(<VerificationSeal summary={summaryFor(healthyDcPlan())} />);
    const trigger = screen.getByTestId('verification-seal-toggle');
    trigger.focus();
    fireEvent.click(trigger);

    const closeButton = screen.getByTestId('verification-seal-close');
    const body = screen.getByTestId('verification-sheet-body');
    const summary = screen.getByText('Technische Details');

    await waitFor(() => {
      expect(closeButton).toHaveFocus();
    });

    // Shift+Tab vom ersten Fokus-Ziel springt direkt zum letzten (<summary>).
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(summary).toHaveFocus();

    // Tab vom letzten Fokus-Ziel springt zurück zum Schließen-Knopf.
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(closeButton).toHaveFocus();

    // Berichtskörper ist direkt per Tastatur fokussierbar (Scroll per Pfeiltasten/Bild↓).
    body.focus();
    expect(body).toHaveFocus();
  });

  it('stellt den Fokus beim Schließen per Escape und Schließen-Knopf auf den Auslöser zurück', async () => {
    render(<VerificationSeal summary={summaryFor(healthyDcPlan())} />);
    const trigger = screen.getByTestId('verification-seal-toggle');

    // 1. Schließen per Escape
    trigger.focus();
    fireEvent.click(trigger);
    await waitFor(() => {
      expect(screen.getByTestId('verification-seal-close')).toHaveFocus();
    });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('verification-seal-panel')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // 2. Schließen per Schließen-Knopf
    fireEvent.click(trigger);
    await waitFor(() => {
      expect(screen.getByTestId('verification-seal-close')).toHaveFocus();
    });
    fireEvent.click(screen.getByTestId('verification-seal-close'));
    expect(screen.queryByTestId('verification-seal-panel')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('zeigt in der Panel-Variante Beschriftung, Verdikt und Regel-Abdeckung ohne Toolbar-Ausblendung und leitet den zugänglichen Namen aus dem sichtbaren Text ab', () => {
    const summary = summaryFor(healthyDcPlan());
    const katalogRegeln = summary.exercised + summary.notApplicable;
    const percent = Math.round(summary.decisionRatio * 100);
    render(<VerificationSeal summary={summary} variant="panel" />);

    const trigger = screen.getByTestId('verification-seal-toggle');
    expect(trigger).toHaveClass('w-full', 'min-h-11');
    expect(trigger).not.toHaveAttribute('aria-label');
    expect(trigger).toHaveTextContent(`Prüfbericht · ${summary.label}`);
    expect(trigger).toHaveTextContent(`${summary.exercised}/${katalogRegeln} Regeln`);
    expect(trigger).toHaveAccessibleName(
      `Prüfbericht · ${summary.label} ${summary.exercised}/${katalogRegeln} Regeln · ${percent} %`
    );
    expect(trigger.querySelector('.cad-tb-explain')).toBeNull();
    expect(trigger.querySelector('.cad-seal-badge')).toBeNull();

    fireEvent.click(trigger);
    expect(screen.getByTestId('verification-seal-panel')).toBeInTheDocument();
  });

  it('leitet den zugänglichen Namen der Panel-Variante auch ohne Abdeckungszahlen aus dem sichtbaren Text ab', () => {
    const summary = {
      ...summaryFor(healthyDcPlan()),
      exercised: Number.NaN,
      notApplicable: Number.NaN,
      decisionRatio: Number.NaN,
    };
    render(<VerificationSeal summary={summary} variant="panel" />);

    const trigger = screen.getByTestId('verification-seal-toggle');
    expect(trigger).not.toHaveAttribute('aria-label');
    expect(trigger).toHaveAccessibleName(`Prüfbericht · ${summary.label}`);
  });

  it('behält in der Toolbar-Variante das vollständige aria-label bei', () => {
    const summary = summaryFor(healthyDcPlan());
    const katalogRegeln = summary.exercised + summary.notApplicable;
    const percent = Math.round(summary.decisionRatio * 100);
    const { rerender } = render(<VerificationSeal summary={summary} variant="toolbar" />);

    const trigger = screen.getByTestId('verification-seal-toggle');
    expect(trigger).toHaveAttribute(
      'aria-label',
      `Prüfbericht: ${summary.label}. ${summary.exercised} von ${katalogRegeln} Regeln des Katalogs angewandt, ${percent} % entschieden.`
    );

    rerender(
      <VerificationSeal
        summary={{
          ...summary,
          exercised: Number.NaN,
          notApplicable: Number.NaN,
          decisionRatio: Number.NaN,
        }}
        variant="toolbar"
      />
    );
    expect(trigger).toHaveAttribute('aria-label', `Prüfbericht: ${summary.label}.`);
  });
});
