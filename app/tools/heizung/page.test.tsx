import type React from 'react';
import { cleanup, render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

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

    // Check breadcrumb navigation (replaces removed duplicate back link)
    const breadcrumbs = screen.getByRole('navigation', { name: 'Pfad' });
    expect(within(breadcrumbs).getAllByRole('link', { name: /Startseite/i })[0]).toHaveAttribute('href', '/');
    expect(screen.queryByRole('link', { name: /Zurück zur Startseite/i })).not.toBeInTheDocument();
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

    const windowAreaInput = screen.getByLabelText(/Fensterfläche/i, {
      selector: '#window-area',
    }) as HTMLInputElement;
    const coverageInput = screen.getByLabelText(/Abdeckungsgrad der Dämmung/i, {
      selector: '#insulation-coverage',
    }) as HTMLInputElement;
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

  it('updates metrics, validation alerts, and heater description when selecting vehicle and heater via native select', () => {
    render(<HeatingCalculatorPage />);

    const vehicleSelect = screen.getByRole('combobox', { name: 'Fahrzeug' }) as HTMLSelectElement;
    const heaterSelect = screen.getByRole('combobox', { name: 'Heizgerät' }) as HTMLSelectElement;

    expect(vehicleSelect.tagName).toBe('SELECT');
    expect(heaterSelect.tagName).toBe('SELECT');

    // Heater option labels include power range, fuel type, and recommended marker
    const optionTexts = Array.from(heaterSelect.options).map((o) => o.textContent ?? '');
    expect(optionTexts.some((t) => t.includes('800–2000 W') && t.includes('Diesel'))).toBe(true);
    expect(optionTexts.some((t) => t.includes('Empfohlen'))).toBe(true);

    // Selecting a larger vehicle increases volume and surface metrics
    const resultsCard = document.getElementById('section-ergebnis')!;
    const initialVolume = within(resultsCard).getByText('m³').closest('p')?.textContent;
    fireEvent.change(vehicleSelect, { target: { value: 'sprinter-l3' } });
    expect(vehicleSelect.value).toBe('sprinter-l3');
    const updatedVolume = within(resultsCard).getByText('m³').closest('p')?.textContent;
    expect(updatedVolume).not.toBe(initialVolume);

    // Selecting a different heater updates the description card below the selector
    const heaterCard = document.getElementById('section-heizgeraet')!;
    fireEvent.change(heaterSelect, { target: { value: 'truma-combi-4' } });
    expect(heaterSelect.value).toBe('truma-combi-4');
    expect(
      within(heaterCard).getByText(/Kombinierte Gasheizung mit integriertem Warmwasserboiler/i)
    ).toBeInTheDocument();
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

    expect(screen.getByText('Benötigte Heizleistung')).toBeInTheDocument();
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

    const windowAreaInput = screen.getByLabelText(/Fensterfläche/i, { selector: '#window-area' });
    fireEvent.change(windowAreaInput, { target: { value: 'abc' } });
    expect(screen.getAllByText(/Die Fensterfläche braucht eine Zahl/i).length).toBe(1);

    fireEvent.change(windowAreaInput, { target: { value: '9' } });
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

  it('rendert BoundedField-Fehlermeldungen im normalen Dokumentfluss statt absolut positioniert (WCAG 3.3.1 / 1.4.10)', () => {
    render(<HeatingCalculatorPage />);

    const tempInsideInput = screen.getByRole('textbox', { name: 'Innentemperatur' });
    expect(tempInsideInput).toHaveAttribute('aria-describedby', 'temp-inside-einheit');
    expect(tempInsideInput).not.toHaveAttribute('aria-invalid');
    expect(document.getElementById('temp-inside-fehler')).toBeNull();

    fireEvent.change(tempInsideInput, { target: { value: '999' } });

    const errorEl = document.getElementById('temp-inside-fehler');
    expect(errorEl).not.toBeNull();
    expect(errorEl).toHaveAttribute('role', 'alert');
    expect(errorEl?.textContent).toMatch(/Wunsch-Temperatur liegt zwischen 5 und 30 °C/i);
    expect(errorEl).not.toHaveClass('absolute');
    expect(errorEl).not.toHaveClass('top-full');
    expect(tempInsideInput).toHaveAttribute('aria-describedby', 'temp-inside-fehler');
    expect(tempInsideInput).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('Heizlast — eindeutige Namen und programmatische Gruppen (WCAG 2.4.6 / 1.3.1)', () => {
  it('vergibt eindeutige Labels und Fieldset-Gruppen für Innen- und Außentemperatur', () => {
    render(<HeatingCalculatorPage />);

    const insideGroup = screen.getByRole('group', { name: 'Wunsch-Temperatur' });
    const outsideGroup = screen.getByRole('group', { name: 'Außen-Temperatur' });

    expect(insideGroup.tagName).toBe('FIELDSET');
    expect(outsideGroup.tagName).toBe('FIELDSET');

    const insideInput = within(insideGroup).getByRole('textbox', { name: 'Innentemperatur' });
    const outsideInput = within(outsideGroup).getByRole('textbox', { name: 'Außentemperatur' });
    expect(insideInput).toHaveAttribute('id', 'temp-inside');
    expect(outsideInput).toHaveAttribute('id', 'temp-outside');

    expect(
      within(insideGroup).getByRole('slider', { name: 'Innentemperatur Schieberegler' })
    ).toBeInTheDocument();
    expect(
      within(outsideGroup).getByRole('slider', { name: 'Außentemperatur Schieberegler' })
    ).toBeInTheDocument();
  });

  it('vergibt eindeutige Namen für alle vier Regler und ihre Schritt-Tasten', () => {
    render(<HeatingCalculatorPage />);

    const expectedLabels = [
      'Innentemperatur',
      'Außentemperatur',
      'Fensterfläche',
      'Abdeckungsgrad der Dämmung',
    ];

    const sliders = screen.getAllByRole('slider');
    expect(sliders).toHaveLength(expectedLabels.length);

    for (const label of expectedLabels) {
      expect(screen.getByRole('textbox', { name: label })).toBeInTheDocument();
      expect(screen.getByRole('slider', { name: `${label} Schieberegler` })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: `${label} verringern` })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: `${label} erhöhen` })).toBeInTheDocument();
    }
  });

  it('vergibt eindeutige Namen für alle sechs InfoHint-Aufklapper', () => {
    render(<HeatingCalculatorPage />);

    const expectedTitles = [
      'Fensterfläche',
      'Abdeckungsgrad',
      'Luftwechselrate',
      'U-Wert',
      'Transmissionswärmeverlust',
      'Lüftungswärmeverlust',
    ];

    const summaries = Array.from(document.querySelectorAll('details > summary')).filter(
      (el) =>
        !el.closest('[aria-labelledby="heizung-faq-titel"]') &&
        el.parentElement?.getAttribute('data-testid') !== 'heizung-details-disclosure' &&
        el.parentElement?.getAttribute('data-testid') !== 'heizung-advanced-disclosure'
    );
    expect(summaries).toHaveLength(expectedTitles.length);

    const names = summaries.map((el) => el.getAttribute('aria-label'));
    expect(names).toEqual(expectedTitles.map((title) => `Erklärung zu ${title}`));
    expect(new Set(names).size).toBe(expectedTitles.length);
  });

  it('schließt InfoHint per Escape mit Fokusrückgabe auf summary und per Außenklick ohne Fokusverlust', () => {
    render(<HeatingCalculatorPage />);

    const summary = screen.getByLabelText('Erklärung zu Fensterfläche');
    const details = summary.closest('details');
    expect(details).not.toBeNull();

    // Öffnen und Fokus auf den Auslöser legen
    details!.open = true;
    fireEvent(details!, new Event('toggle'));
    summary.focus();
    expect(details!.open).toBe(true);
    expect(document.activeElement).toBe(summary);

    // Escape schließt das Popover und stellt Fokus auf <summary> wieder her
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(details!.open).toBe(false);
    expect(document.activeElement).toBe(summary);

    // Erneut öffnen und außerhalb klicken -> schließt ohne Fokus auf summary zurückzuziehen
    details!.open = true;
    fireEvent(details!, new Event('toggle'));
    const heading = screen.getByRole('heading', { level: 1, name: 'Heizlast-Rechner' });
    heading.tabIndex = -1;
    heading.focus();
    fireEvent.pointerDown(heading);
    expect(details!.open).toBe(false);
    expect(document.activeElement).toBe(heading);
  });

  it('klemmt geöffnete InfoHint-Popovers horizontal auf den Viewport (16 px Rand)', () => {
    const originalInnerWidth = window.innerWidth;
    const originalInnerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { value: 320, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 568, configurable: true });

    try {
      render(<HeatingCalculatorPage />);

      const summary = screen.getByLabelText('Erklärung zu Fensterfläche');
      const details = summary.closest('details')!;
      const panel = details.querySelector('div')!;

      vi.spyOn(summary, 'getBoundingClientRect').mockReturnValue({
        top: 200,
        bottom: 244,
        left: 260,
        right: 304,
        width: 44,
        height: 44,
        x: 260,
        y: 200,
        toJSON: () => ({}),
      });
      vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue({
        top: 248,
        bottom: 348,
        left: 0,
        right: 240,
        width: 240,
        height: 100,
        x: 0,
        y: 248,
        toJSON: () => ({}),
      });

      details.open = true;
      fireEvent(details, new Event('toggle'));

      expect(panel.className).toContain('fixed');
      expect(panel.style.left).toBe('64px');
      expect(panel.style.top).toBe('248px');
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: originalInnerWidth, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: originalInnerHeight, configurable: true });
    }
  });

  it('stellt die primäre Heizleistung als höfliche, atomare Status-Live-Region ohne verschachtelte Alerts bereit (WCAG 4.1.3)', () => {
    render(<HeatingCalculatorPage />);

    const resultHeading = screen.getByText('Benötigte Heizleistung');
    const liveContainer = resultHeading.closest('[role="status"]');
    expect(liveContainer).not.toBeNull();
    expect(liveContainer).toHaveAttribute('aria-live', 'polite');
    expect(liveContainer).toHaveAttribute('aria-atomic', 'true');
    expect(liveContainer?.textContent).toMatch(/Watt/);

    // ValidationCard (role="status" oder role="alert") darf nicht verschachtelt innerhalb der Q_total-Live-Region liegen.
    expect(liveContainer?.querySelector('[role="status"], [role="alert"]')).toBeNull();

    const initialText = liveContainer?.textContent;
    const tempOutsideInput = screen.getByLabelText(/Temperatur/i, { selector: '#temp-outside' });
    fireEvent.change(tempOutsideInput, { target: { value: '-20' } });

    expect(liveContainer?.textContent).not.toBe(initialText);
    expect(liveContainer?.querySelector('[role="status"], [role="alert"]')).toBeNull();
  });

  it('gruppiert die fünf Dämmstärken-Schaltflächen programmatisch mit aria-pressed', () => {
    render(<HeatingCalculatorPage />);

    const insulationGroup = screen.getByRole('group', { name: /Isolierung \(Armaflex-Stärke\)/i });
    const toggleButtons = within(insulationGroup).getAllByRole('button');

    expect(toggleButtons).toHaveLength(5);
    expect(toggleButtons.map((btn) => btn.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'true',
      'false',
      'false',
    ]);
  });
});
