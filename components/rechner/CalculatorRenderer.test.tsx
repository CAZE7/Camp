import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CalculatorRenderer, CalculatorSummaryFallback } from './CalculatorRenderer';

describe('CalculatorRenderer', () => {
  it('rendert den ausgewählten Rechner, ohne die anderen Formulare einzublenden', async () => {
    render(<CalculatorRenderer calculator="batteriekapazitaet" />);

    expect(await screen.findByLabelText('Tagesbedarf in Wattstunden')).toBeInTheDocument();
    expect(screen.getByLabelText('Autarke Tage ohne Ladung')).toBeInTheDocument();
    expect(screen.queryByLabelText('Spezifischer Ertrag in kWh je kWp und Tag')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Betriebsstrom I in Ampere')).not.toBeInTheDocument();
  });

  it('rendert den Wechselrichter-Rechner über CalculatorRenderer', async () => {
    render(<CalculatorRenderer calculator="wechselrichter" />);

    expect(await screen.findByLabelText('Systemspannung')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Gerät hinzufügen/i })).toBeInTheDocument();
  });

  it('zeigt im SSR-Fallback Standardeingaben, Formel und Referenzergebnisse statt nur Ladehinweis', () => {
    const { container } = render(<CalculatorSummaryFallback calculator="kabelquerschnitt" />);

    expect(container.querySelector('[data-calculator-summary="kabelquerschnitt"]')).not.toBeNull();
    expect(screen.getByText('Standard-Referenzrechnung')).toBeInTheDocument();
    expect(screen.getByText(/Kabelquerschnitt-Rechner/i)).toBeInTheDocument();
    expect(screen.getByText(/A = \(2 · L · I\)/)).toBeInTheDocument();
    expect(screen.getByText(/Empfohlener Querschnitt/)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/Interaktiver Rechner wird geladen/);
  });
});
