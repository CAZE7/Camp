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

  it('stellt Skip-Link-Ziel main#main, h1-Überschrift und dauerhafte Status-Region außerhalb von role="alert" bereit', () => {
    render(<PlanerError error={new Error('Render crash')} reset={vi.fn()} />);

    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main');
    expect(main).toHaveAttribute('tabindex', '-1');

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Der 12V-Planer konnte nicht geladen werden.',
    });
    expect(heading).toBeInTheDocument();

    const alert = screen.getByTestId('planner-crash-fallback');
    expect(alert).toHaveAttribute('role', 'alert');
    expect(alert).toContainElement(heading);

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('');
    expect(status).toHaveClass('sr-only');
    expect(alert).not.toContainElement(status);
  });

  it('meldet fehlenden Plan über die dauerhafte Status-Region nach Klick auf Backup', () => {
    render(<PlanerError error={new Error('Render crash')} reset={vi.fn()} />);

    const status = screen.getByRole('status');
    expect(status).toHaveClass('sr-only');

    fireEvent.click(screen.getByTestId('planner-crash-backup'));

    expect(status).toHaveTextContent('Kein lokal gespeicherter Plan zum Sichern gefunden.');
    expect(status).not.toHaveClass('sr-only');
    expect(status).toHaveClass('text-xs', 'text-foreground');
  });

  it('lädt gespeicherten Plan als Backup herunter und aktualisiert die dauerhafte Status-Region', () => {
    const savedPlan = JSON.stringify({ state: { nodes: [{ id: 'bat-1' }] }, version: 2 });
    window.localStorage.setItem(PLANNER_STORAGE_KEY, savedPlan);

    const originalCreateObjectURLDesc = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const originalRevokeObjectURLDesc = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    const createObjectURLMock = vi.fn(() => 'blob:camp-backup');
    const revokeObjectURLMock = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURLMock,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURLMock,
    });

    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.useFakeTimers();

    try {
      render(<PlanerError error={new Error('Render crash')} reset={vi.fn()} />);

      const status = screen.getByRole('status');
      expect(status).toHaveClass('sr-only');

      fireEvent.click(screen.getByTestId('planner-crash-backup'));

      expect(createObjectURLMock).toHaveBeenCalledTimes(1);
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      expect(status).toHaveTextContent(
        'Backup-Datei heruntergeladen. Du kannst den Plan jetzt gefahrlos zurücksetzen.'
      );
      expect(status).not.toHaveClass('sr-only');
      expect(status).toHaveClass('text-xs', 'text-foreground');

      vi.runAllTimers();
      expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:camp-backup');
    } finally {
      vi.useRealTimers();
      anchorClickSpy.mockRestore();
      if (originalCreateObjectURLDesc) {
        Object.defineProperty(URL, 'createObjectURL', originalCreateObjectURLDesc);
      } else {
        Reflect.deleteProperty(URL, 'createObjectURL');
      }
      if (originalRevokeObjectURLDesc) {
        Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectURLDesc);
      } else {
        Reflect.deleteProperty(URL, 'revokeObjectURL');
      }
    }
  });
});
