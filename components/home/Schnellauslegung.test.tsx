import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { Schnellauslegung } from './Schnellauslegung';

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

/**
 * Die Schnellauslegung rechnet mit `lib/batterySizing.ts` und
 * `lib/solarSizing.ts`. Die Erwartungswerte sind von Hand aus den
 * Modellgrößen nachgerechnet, nicht aus der Implementierung abgeschrieben:
 *
 *   Batterie: 500 Wh / (12 V · 0,9 DoD) = 46,3 Ah → 50 Ah (5-Ah-Raster)
 *   Solar:    500 Wh / 3,0 kWh/kWp/Tag · 1000 Wp · 1,15 = 191,7 Wp → 2 · 100 Wp
 */
describe('Schnellauslegung', () => {
  beforeAll(() => {
    // Der Test läuft mit „reduzierter Bewegung": Die Zahl zählt dann nicht
    // weich hoch, sondern springt auf den Wert. Das macht die Erwartungen
    // deterministisch und hält die Animationsschleife aus dem Test heraus.
    window.matchMedia = vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  });

  beforeEach(() => {
    window.localStorage.clear();
  });

  it('rechnet die Standardwerte sofort aus', () => {
    render(<Schnellauslegung />);

    expect(screen.getByTestId('schnellauslegung-ergebnis')).toHaveTextContent('50 Ah Batterie, 200 Wp Solar');
    expect(screen.getByText(/Solar-Ertrag/)).toBeInTheDocument();
    expect(screen.getByText('600 Wh')).toBeInTheDocument();
  });

  it('rechnet neu, sobald ein Regler bewegt wird', () => {
    render(<Schnellauslegung />);

    const regler = screen.getByLabelText('Tagesbedarf in Wattstunden');
    fireEvent.change(regler, { target: { value: '1000' } });

    // 1000 Wh / (12 V · 0,9) = 92,6 Ah → 95 Ah; Solar: 383,3 Wp → 4 · 100 Wp.
    expect(screen.getByTestId('schnellauslegung-ergebnis')).toHaveTextContent('95 Ah Batterie, 400 Wp Solar');
  });

  it('merkt das Setup auf dem Gerät und meldet es', () => {
    render(<Schnellauslegung />);

    fireEvent.click(screen.getByRole('button', { name: /Setup merken/ }));

    expect(screen.getByTestId('schnellauslegung-meldung')).toHaveTextContent('Setup gemerkt');
    const gespeichert = window.localStorage.getItem('elektroplaner-schnellauslegung-v1');
    expect(gespeichert).not.toBeNull();
    expect(JSON.parse(gespeichert ?? '{}')).toMatchObject({ dailyEnergyWh: 500, autonomyDays: 1 });
  });

  it('übernimmt das gemerkte Setup beim nächsten Besuch', async () => {
    window.localStorage.setItem(
      'elektroplaner-schnellauslegung-v1',
      JSON.stringify({ dailyEnergyWh: 1200, autonomyDays: 3, chemistry: 'AGM', systemVoltageV: 12 })
    );

    render(<Schnellauslegung />);
    // `act` wartet den Microtask ab, über den das gemerkte Setup übernommen
    // wird — sonst liefe die Zustandsänderung außerhalb von act.
    await act(async () => {
      await Promise.resolve();
    });

    // 1200 Wh · 3 Tage / (12 V · 0,5 DoD) = 600 Ah; Solar: 1200/3000 · 1000 Wp
    // · 1,15 = 460 Wp → 5 Module à 100 Wp = 500 Wp.
    await waitFor(() =>
      expect(screen.getByTestId('schnellauslegung-ergebnis')).toHaveTextContent(
        '600 Ah Batterie, 500 Wp Solar'
      )
    );
    expect(screen.getByTestId('schnellauslegung-meldung')).toHaveTextContent('wiederhergestellt');
  });

  it('setzt zurück und löscht das gemerkte Setup', async () => {
    window.localStorage.setItem(
      'elektroplaner-schnellauslegung-v1',
      JSON.stringify({ dailyEnergyWh: 1200, autonomyDays: 3, chemistry: 'AGM', systemVoltageV: 12 })
    );

    render(<Schnellauslegung />);
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole('button', { name: /Zurücksetzen/ }));

    expect(window.localStorage.getItem('elektroplaner-schnellauslegung-v1')).toBeNull();
    expect(screen.getByTestId('schnellauslegung-ergebnis')).toHaveTextContent('50 Ah Batterie, 200 Wp Solar');
    expect(screen.getByTestId('schnellauslegung-meldung')).toHaveTextContent('zurückgesetzt');
  });

  it('zieht den Hinweis „gemerkt" zurück, sobald ein Wert geändert wird', () => {
    render(<Schnellauslegung />);

    fireEvent.click(screen.getByRole('button', { name: /Setup merken/ }));
    expect(screen.getByText(/Auf diesem Gerät gemerkt/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), {
      target: { value: '1000' },
    });

    // Das gemerkte Setup gilt nicht mehr — der Hinweis muss verschwinden.
    expect(screen.queryByText(/Auf diesem Gerät gemerkt/)).not.toBeInTheDocument();
  });

  it('verweist auf die vollständigen Rechner', () => {
    render(<Schnellauslegung />);

    expect(screen.getByRole('link', { name: /Batterie-Rechner/ })).toHaveAttribute(
      'href',
      '/rechner/batteriekapazitaet/'
    );
    expect(screen.getByRole('link', { name: /Solar-Rechner/ })).toHaveAttribute(
      'href',
      '/rechner/solaranlage/'
    );
  });
});
