import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CalculatorSummaryFallback } from './CalculatorRenderer';

vi.mock('@/components/rechner/SolaranlageRechner', () => ({
  SolaranlageRechner: () => {
    const err = new Error('Loading chunk solaranlage failed.');
    err.name = 'ChunkLoadError';
    throw err;
  },
}));

import { CalculatorClientLoader } from './CalculatorClientLoader';

describe('CalculatorClientLoader Chunk-Fehlergrenze', () => {
  const consoleError = vi.spyOn(console, 'error');

  beforeEach(() => {
    consoleError.mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('fängt Chunk-Ladefehler lokal ab, hält Referenzrechnung und umgebenden Guide sichtbar und lädt Seite neu', async () => {
    const reloadMock = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, reload: reloadMock },
    });

    try {
      render(
        <article>
          <CalculatorClientLoader
            calculator="solaranlage"
            fallback={<CalculatorSummaryFallback calculator="solaranlage" />}
          />
          <section data-testid="calculator-guide-content">
            <h2>Praxis-Leitfaden Solaranlage</h2>
          </section>
        </article>
      );

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Der Rechner konnte nicht geladen werden.');
      expect(screen.getByText('Standard-Referenzrechnung')).toBeInTheDocument();
      expect(screen.getByTestId('calculator-guide-content')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('tool-chunk-error-reload'));
      expect(reloadMock).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
  });
});
