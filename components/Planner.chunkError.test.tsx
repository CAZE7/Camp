import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANNER_STORAGE_KEY } from '@/lib/storageKeys';

vi.mock('./PlannerInner', () => ({
  default: (): never => {
    const err = new Error('Loading chunk planner-inner failed.');
    err.name = 'ChunkLoadError';
    throw err;
  },
}));

import Planner from './Planner';

describe('Planner Chunk-Fehlergrenze', () => {
  const consoleError = vi.spyOn(console, 'error');

  beforeEach(() => {
    consoleError.mockImplementation(() => {});
    window.localStorage.clear();
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('fängt Chunk-Ladefehler lokal ab, lässt statischen Inhalt und gespeicherten Plan unangetastet', async () => {
    const savedPlan = JSON.stringify({ state: { nodes: [{ id: 'bat-1' }] }, version: 2 });
    window.localStorage.setItem(PLANNER_STORAGE_KEY, savedPlan);

    const reloadMock = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, reload: reloadMock },
    });

    try {
      render(
        <main>
          <section aria-label="12V-Planer">
            <Planner fallback={<div>Lädt Planer …</div>} />
          </section>
          <section data-testid="planer-static-seo">
            <h2>Camper-Schaltplan online zeichnen</h2>
          </section>
        </main>
      );

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Der 12V-Planer konnte nicht geladen werden.');
      expect(alert).toHaveTextContent(/gespeicherter Plan bleibt dabei erhalten/i);
      expect(screen.getByTestId('planer-static-seo')).toBeInTheDocument();

      // Gespeicherter Plan darf nicht automatisch gelöscht werden
      expect(window.localStorage.getItem(PLANNER_STORAGE_KEY)).toBe(savedPlan);

      const reloadBtn = screen.getByTestId('tool-chunk-error-reload');
      expect(reloadBtn).toHaveClass('cad-btn--primary', 'min-h-11');
      fireEvent.click(reloadBtn);
      expect(reloadMock).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
  });
});
