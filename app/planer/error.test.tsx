import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANNER_STORAGE_KEY } from '@/lib/storageKeys';
import PlanerError from './error';

function stubLocationReload() {
  const reloadMock = vi.fn();
  const replaceMock = vi.fn();
  const originalLocation = window.location;
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...originalLocation, reload: reloadMock, replace: replaceMock },
  });
  return {
    reloadMock,
    replaceMock,
    restore: () => {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    },
  };
}

describe('PlanerError (app/planer/error.tsx)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('erkennt Chunk-Fehler, gibt keine Schuld an Planwerten, macht Neuladen primär und stuft Zurücksetzen herab', () => {
    const { reloadMock, restore } = stubLocationReload();
    const savedPlan = JSON.stringify({ state: { nodes: [{ id: 'bat-1' }] }, version: 2 });
    window.localStorage.setItem(PLANNER_STORAGE_KEY, savedPlan);

    try {
      const chunkError = new Error('Loading chunk app-planer failed.');
      chunkError.name = 'ChunkLoadError';
      const reset = vi.fn();

      render(<PlanerError error={chunkError} reset={reset} />);

      const alert = screen.getByTestId('planner-crash-fallback');
      expect(alert).toHaveAttribute('role', 'alert');
      expect(alert).toHaveTextContent(/Verbindungsstörung|neuen Version/i);
      expect(alert).toHaveTextContent(/gespeicherter Plan bleibt dabei erhalten/i);
      expect(alert).not.toHaveTextContent(/ungültiger Planwert/i);

      const pageReloadBtn = screen.getByTestId('planner-crash-page-reload');
      expect(pageReloadBtn).toHaveClass('cad-btn--primary', 'min-h-11');
      expect(pageReloadBtn).toHaveTextContent('Seite neu laden');

      const resetBtn = screen.getByTestId('planner-crash-reset');
      expect(resetBtn).toHaveClass('cad-btn--line', 'min-h-11');
      expect(resetBtn).not.toHaveClass('cad-btn--primary');

      const backupBtn = screen.getByTestId('planner-crash-backup');
      expect(backupBtn).toHaveClass('cad-btn--line', 'min-h-11');

      // Bei Chunk-Fehlern wird kein wirkungsloses reset() angeboten
      expect(screen.queryByTestId('planner-crash-reload')).not.toBeInTheDocument();

      fireEvent.click(pageReloadBtn);
      expect(reloadMock).toHaveBeenCalledTimes(1);
      // localStorage bleibt unangetastet
      expect(window.localStorage.getItem(PLANNER_STORAGE_KEY)).toBe(savedPlan);
    } finally {
      restore();
    }
  });

  it('bietet bei normalen Fehlern Neuladen, Erneut versuchen, Backup und sekundäres Zurücksetzen an', () => {
    const { reloadMock, restore } = stubLocationReload();
    try {
      const reset = vi.fn();
      render(<PlanerError error={new Error('Render crash')} reset={reset} />);

      const alert = screen.getByTestId('planner-crash-fallback');
      expect(alert).toHaveTextContent(/unerwarteter Fehler/i);

      const pageReloadBtn = screen.getByTestId('planner-crash-page-reload');
      expect(pageReloadBtn).toHaveClass('cad-btn--primary', 'min-h-11');

      const retryBtn = screen.getByTestId('planner-crash-reload');
      expect(retryBtn).toHaveClass('cad-btn--line', 'min-h-11');
      fireEvent.click(retryBtn);
      expect(reset).toHaveBeenCalledTimes(1);

      const resetBtn = screen.getByTestId('planner-crash-reset');
      expect(resetBtn).toHaveClass('cad-btn--line', 'min-h-11');
      expect(resetBtn).not.toHaveClass('cad-btn--primary');

      fireEvent.click(pageReloadBtn);
      expect(reloadMock).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }
  });
});
