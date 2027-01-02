import { lazy, Suspense } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolChunkErrorBoundary } from './ToolChunkErrorBoundary';

function stubLocationReload() {
  const reloadMock = vi.fn();
  const originalLocation = window.location;
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...originalLocation, reload: reloadMock },
  });
  return {
    reloadMock,
    restore: () => {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    },
  };
}

describe('ToolChunkErrorBoundary', () => {
  const consoleError = vi.spyOn(console, 'error');

  beforeEach(() => {
    consoleError.mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('fängt fehlgeschlagene Lazy-Chunks ab, zeigt deutschen Hinweis mit role="alert" und lädt Seite neu', async () => {
    const { reloadMock, restore } = stubLocationReload();
    try {
      const BrokenLazy = lazy(() => Promise.reject(new Error('Loading chunk 42 failed.')));

      render(
        <ToolChunkErrorBoundary
          toolName="Rechner"
          preservedContent={<div data-testid="static-summary">Statische Referenzrechnung</div>}
        >
          <Suspense fallback={<div>Lädt …</div>}>
            <BrokenLazy />
          </Suspense>
        </ToolChunkErrorBoundary>
      );

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Der Rechner konnte nicht geladen werden.');
      expect(alert).toHaveTextContent(/Verbindungsstörung|neuen Version/i);
      expect(screen.getByTestId('static-summary')).toBeInTheDocument();
      expect(screen.queryByTestId('tool-chunk-error-retry')).not.toBeInTheDocument();

      const reloadBtn = screen.getByTestId('tool-chunk-error-reload');
      expect(reloadBtn).toHaveClass('min-h-11');
      fireEvent.click(reloadBtn);
      expect(reloadMock).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }
  });

  it('bietet bei normalen Render-Fehlern zusätzlich „Erneut versuchen“ an', () => {
    let shouldThrow = true;
    const FlakyTool = () => {
      if (shouldThrow) {
        throw new Error('Unerwarteter Render-Fehler');
      }
      return <div data-testid="recovered-tool">Werkzeug bereit</div>;
    };

    render(
      <ToolChunkErrorBoundary toolName="Dach-Planer" variant="tool">
        <FlakyTool />
      </ToolChunkErrorBoundary>
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Im Dach-Planer ist ein unerwarteter Fehler aufgetreten.'
    );
    const retryBtn = screen.getByTestId('tool-chunk-error-retry');
    expect(retryBtn).toHaveClass('min-h-11');

    shouldThrow = false;
    fireEvent.click(retryBtn);
    expect(screen.getByTestId('recovered-tool')).toBeInTheDocument();
  });

  it('rendert die Planer-Variante mit cad-btn--primary und Datensicherheits-Hinweis', () => {
    const { reloadMock, restore } = stubLocationReload();
    try {
      const chunkErr = new Error('Loading chunk planner-inner failed.');
      chunkErr.name = 'ChunkLoadError';
      const ThrowingPlanner = (): never => {
        throw chunkErr;
      };

      render(
        <ToolChunkErrorBoundary toolName="12V-Planer" variant="planner" preservePlanNotice>
          <ThrowingPlanner />
        </ToolChunkErrorBoundary>
      );

      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('Der 12V-Planer konnte nicht geladen werden.');
      expect(alert).toHaveTextContent(/gespeicherter Plan bleibt dabei erhalten/i);

      const reloadBtn = screen.getByTestId('tool-chunk-error-reload');
      expect(reloadBtn).toHaveClass('cad-btn', 'cad-btn--primary', 'min-h-11');
      fireEvent.click(reloadBtn);
      expect(reloadMock).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }
  });
});
