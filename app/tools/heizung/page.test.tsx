import type React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import HeatingCalculatorPage from './page';
import { HEIZUNG_BOUNDS } from '@/components/rechner/inputBounds';

// Mock Next.js Link component to avoid errors
vi.mock('next/link', () => {
  return {
    default: ({ children, href }: { children: React.ReactNode; href: string }) => {
      return <a href={href}>{children}</a>;
    },
  };
});

// Since Radix UI Select components rely on ResizeObserver which is not present in JSDOM,
// and are hard to test simply due to portal/overlay behavior, we might need to mock ResizeObserver
// or we can test the inputs that are standard HTML elements (Input, Switch, Slider)
class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
global.ResizeObserver = ResizeObserver;

// Also mock PointerEvent for Radix UI components
if (typeof window !== 'undefined' && !window.PointerEvent) {
  class PointerEvent extends Event {
    button: number;
    ctrlKey: boolean;
    constructor(type: string, params: { button?: number; ctrlKey?: boolean } & EventInit = {}) {
      super(type, params);
      this.button = params.button || 0;
      this.ctrlKey = params.ctrlKey || false;
    }
  }
  (window as unknown as { PointerEvent: unknown }).PointerEvent = PointerEvent;
}

describe('HeatingCalculatorPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the initial layout correctly', () => {
    render(<HeatingCalculatorPage />);

    // Check main titles and headers
    expect(screen.getByRole('heading', { level: 1, name: 'Heizlast-Rechner' })).toBeInTheDocument();
    expect(screen.getByText(/2-kW-Standheizung/i)).toBeInTheDocument();
    expect(screen.getByText(/Wunsch-Temperatur/i)).toBeInTheDocument();
    expect(screen.getByText(/Außen-Temperatur/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Isolierung/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Erweiterte Parameter/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Ergebnisse/i).length).toBeGreaterThan(0);

    // Check back button
    expect(screen.getByText(/Zurück/i)).toBeInTheDocument();
  });

  it('updates temperature values via inputs', () => {
    render(<HeatingCalculatorPage />);

    // Get the temperature inputs
    // We can identify them by their associated labels or their role/id
    const tempInsideInput = screen.getByLabelText(/Temperatur/i, {
      selector: '#temp-inside',
    }) as HTMLInputElement;
    const tempOutsideInput = screen.getByLabelText(/Temperatur/i, {
      selector: '#temp-outside',
    }) as HTMLInputElement;

    // Check default values
    expect(tempInsideInput.value).toBe('20');
    expect(tempOutsideInput.value).toBe('-10');

    // Change inside temperature
    fireEvent.change(tempInsideInput, { target: { value: '25' } });
    expect(tempInsideInput.value).toBe('25');

    // Change outside temperature
    fireEvent.change(tempOutsideInput, { target: { value: '-5' } });
    expect(tempOutsideInput.value).toBe('-5');
  });

  it('updates insulation thickness via buttons', () => {
    render(<HeatingCalculatorPage />);

    // Default 19mm is selected (we can't easily check 'default' variant directly but we can click others)
    const btn6mm = screen.getByRole('button', { name: /6\s*mm/i });
    expect(screen.getByRole('button', { name: /32\s*mm/i })).toBeInTheDocument();

    // Click 6mm button
    fireEvent.click(btn6mm);

    // We verify the value updated by checking if it affects the Q calculation (we do this implicitly below)
    // Or we check classes if needed, but it's easier to check results
  });

  it('updates advanced parameters', () => {
    render(<HeatingCalculatorPage />);

    const windowAreaInput = screen.getByLabelText(/Fensterfläche/i) as HTMLInputElement;
    const coverageInput = screen.getByLabelText(/Abdeckungsgrad der Dämmung/i) as HTMLInputElement;
    const quickHeatSwitch = screen.getByRole('switch', { name: /Aufheizzuschlag/i });

    expect(windowAreaInput.value).toBe('1');
    expect(coverageInput.value).toBe('85');
    expect(quickHeatSwitch).not.toBeChecked();

    fireEvent.change(windowAreaInput, { target: { value: '2' } });
    expect(windowAreaInput.value).toBe('2');

    fireEvent.change(coverageInput, { target: { value: '90' } });
    expect(coverageInput.value).toBe('90');

    fireEvent.click(quickHeatSwitch);
    expect(quickHeatSwitch).toBeChecked();
  });

  it('displays the correct recommendation based on calculated Q_total', () => {
    render(<HeatingCalculatorPage />);

    const tempInsideInput = screen.getByLabelText(/Temperatur/i, { selector: '#temp-inside' });
    const tempOutsideInput = screen.getByLabelText(/Temperatur/i, { selector: '#temp-outside' });

    // Scenario 1: Optimaler Bereich / Modulierend
    fireEvent.change(tempInsideInput, { target: { value: '18' } });
    fireEvent.change(tempOutsideInput, { target: { value: '-2' } });

    // With smaller delta T, Autoterm Air 2D (Diesel) covers the calculated load.
    expect(screen.getByText(/Auslegung passt/i)).toBeInTheDocument();

    // Scenario 2: Underdimensioniert (extremely high load exceeding 2000W of default Autoterm 2D)
    fireEvent.change(tempInsideInput, { target: { value: '25' } });
    fireEvent.change(tempOutsideInput, { target: { value: '-25' } });

    expect(screen.getAllByText(/Heizung zu schwach/i).length).toBeGreaterThan(0);
  });
});

/**
 * Regression Audit 2026-12-15 — zwei Befunde, ein Formular.
 *
 * 1. `calculateThermodynamics` gab bei ΔT ≤ 0 den Sentinel-Wert 1 zurück
 *    (`calcQ_total <= 0 ? 1 : calcQ_total`), und die Seite stellte daraus
 *    „Benötigte Heizleistung: 1 Watt — das ist die Leistung, die deine Heizung
 *    am kältesten Tag mindestens bringen muss" her. Erfundene Zahl, falsches
 *    Urteil, keine Rückmeldung.
 * 2. Die Felder trugen `min`/`max` an einem `DecimalInput`, das `type="text"`
 *    erzwingt — die Grenzen waren Dekoration, genau der Befund, den
 *    `components/rechner/inputBounds.ts` für die anderen Rechner schon 2026-11-02
 *    beschrieben und behoben hatte.
 */
describe('Heizlast — keine erfundene Leistung bei ΔT ≤ 0', () => {
  const inside = () => screen.getByLabelText(/Temperatur/i, { selector: '#temp-inside' });
  const outside = () => screen.getByLabelText(/Temperatur/i, { selector: '#temp-outside' });

  it('zeigt einen Hinweis statt „1 Watt", wenn außen wärmer ist als innen', () => {
    render(<HeatingCalculatorPage />);

    // Beide Werte liegen exakt an den eigenen Feldgrenzen (innen min 5, außen max 15).
    fireEvent.change(inside(), { target: { value: '5' } });
    fireEvent.change(outside(), { target: { value: '15' } });

    expect(screen.getByText(/Kein Heizbedarf bei diesen Temperaturen/i)).toBeInTheDocument();
    // Die Ergebnis-Karte mit der erfundenen Zahl darf gar nicht erst erscheinen.
    expect(screen.queryByText(/Heizleistung \(Q_total\)/)).toBeNull();
    expect(screen.queryByText(/Das ist die Leistung, die deine Heizung/i)).toBeNull();
    expect(screen.queryByText(/Auslegung passt/i)).toBeNull();
  });

  it('stuft den Fall als Hinweis ein, nicht als Fehler (ΔT = 0)', () => {
    render(<HeatingCalculatorPage />);

    fireEvent.change(inside(), { target: { value: '12' } });
    fireEvent.change(outside(), { target: { value: '12' } });

    const notice = screen.getByText(/Kein Heizbedarf bei diesen Temperaturen/i).closest('[role]');
    expect(notice?.getAttribute('role')).toBe('status');
  });

  it('rechnet ganz normal, sobald ΔT > 0 ist', () => {
    render(<HeatingCalculatorPage />);

    fireEvent.change(inside(), { target: { value: '20' } });
    fireEvent.change(outside(), { target: { value: '19' } });

    expect(screen.getByText(/Benötigte Heizleistung/i)).toBeInTheDocument();
    expect(screen.queryByText(/Kein Heizbedarf/i)).toBeNull();
  });
});

describe('Heizlast — Eingabegrenzen sind geprüft, nicht beschriftet', () => {
  it('meldet eine Außen-Temperatur über der Obergrenze, statt sie durchzurechnen', () => {
    render(<HeatingCalculatorPage />);

    fireEvent.change(screen.getByLabelText(/Temperatur/i, { selector: '#temp-outside' }), {
      target: { value: '40' },
    });

    expect(screen.getAllByText(/Außen-Temperatur liegt zwischen/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Heizleistung \(Q_total\)/)).toBeNull();
  });

  it('meldt eine leere Wunsch-Temperatur, statt still 0 °C zu nehmen', () => {
    render(<HeatingCalculatorPage />);

    fireEvent.change(screen.getByLabelText(/Temperatur/i, { selector: '#temp-inside' }), {
      target: { value: '' },
    });

    // 0 °C wäre ein gültiger Eingabewert und dürfte nicht aus leerem Text entstehen.
    expect(screen.getAllByText(/Wunsch-Temperatur braucht eine Zahl/i).length).toBe(1);
    expect(screen.queryByText(/Heizleistung \(Q_total\)/)).toBeNull();
  });

  it('meldt Unsinn im Textfeld ebenso wie eine Zahl außerhalb des Bereichs', () => {
    render(<HeatingCalculatorPage />);

    fireEvent.change(screen.getByLabelText(/Fensterfläche/i), { target: { value: 'abc' } });
    expect(screen.getAllByText(/Die Fensterfläche braucht eine Zahl/i).length).toBe(1);

    fireEvent.change(screen.getByLabelText(/Fensterfläche/i), { target: { value: '9' } });
    expect(screen.getAllByText(/Fensterfläche liegt zwischen 0 und 5/i).length).toBe(1);
    expect(screen.queryByText(/Heizleistung \(Q_total\)/)).toBeNull();
  });

  it('weist an jedem Feld genau dieselbe Grenze aus, die es prüft', () => {
    render(<HeatingCalculatorPage />);

    // Einmal Quelle für Feld und Prüfung — der Kern von `inputBounds.ts`.
    // Die Attribute wirken nicht (Textfeld), dürfen aber auch nicht widersprechen.
    const fields: Array<[string, { min: number; max: number }]> = [
      ['temp-inside', HEIZUNG_BOUNDS.tempInsideC],
      ['temp-outside', HEIZUNG_BOUNDS.tempOutsideC],
      ['window-area', HEIZUNG_BOUNDS.windowAreaM2],
      ['insulation-coverage', HEIZUNG_BOUNDS.insulationCoveragePercent],
    ];
    for (const [id, bounds] of fields) {
      const input = document.getElementById(id) as HTMLInputElement | null;
      expect(input, `Feld #${id} fehlt`).not.toBeNull();
      expect(Number(input?.getAttribute('min')), `#${id} min`).toBe(bounds.min);
      expect(Number(input?.getAttribute('max')), `#${id} max`).toBe(bounds.max);
    }
  });
});
