import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { KabelquerschnittRechner } from '@/components/elektrik/KabelquerschnittRechner';
import { LadeboosterVergleich } from '@/components/seo/LadeboosterVergleich';
import { useAppStore } from '@/lib/store';
import { BatteriekapazitaetRechner } from './BatteriekapazitaetRechner';
import { CALCULATOR_SELECT_CLASS } from './CalculatorPrimitives';
import { SolaranlageRechner } from './SolaranlageRechner';
import { SpannungsabfallRechner } from './SpannungsabfallRechner';
import { WechselrichterRechner } from './WechselrichterRechner';
import {
  BATTERY_BOUNDS,
  CABLE_SIZING_BOUNDS,
  HEIZUNG_BOUNDS,
  SOLAR_BOUNDS,
  VOLTAGE_DROP_BOUNDS,
  calculatorFieldError,
  fieldIssue,
  isWithinBounds,
  parseCalculatorInput,
  parseDecimal,
  rangeMessage,
  summarizeFieldErrors,
} from './inputBounds';

/**
 * Regressionstest Audit 2026-11-02.
 *
 * Vorher: `DecimalInput` erzwingt `type="text"`, deshalb wirkte das HTML-`max`
 * nicht. Auf der Live-Seite ergaben 840 autarke Tage (Feld sagt `max="14"`)
 * „EMPFOHLENE NENNKAPAZITÄT 77780 Ah" und ein 30.000-Wp-Panel
 * (`max="600"`) „Erwarteter Ladestrom 1666,7 A" — ohne jeden Hinweis.
 * Dazu: „1 Panels à 100 Wp" und Zahlen ohne Tausendergruppen.
 */

const status = () => screen.getByRole('status');

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('Eingabebereiche der Rechner', () => {
  it('meldet zu viele autarke Tage inline, behält das letzte gültige Ergebnis und sperrt die Übergabe', () => {
    const { container } = render(<BatteriekapazitaetRechner />);
    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Autarke Tage ohne Ladung'), { target: { value: '840' } });

    const errorNode = container.querySelector('#batterie-tage-fehler');
    expect(errorNode).toBeInTheDocument();
    expect(errorNode).toHaveClass('text-signal');
    expect(errorNode?.textContent).toContain('Die Zahl autarker Tage liegt zwischen 0,5 und 14.');
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');
    expect(status().textContent).toContain('Empfohlene Nennkapazität');
    expect(status().textContent).not.toContain('77.780 Ah');
    expect(screen.getByRole('button', { name: /In den Schaltplan übernehmen/i })).toBeDisabled();
  });

  it('meldet einen Tagesbedarf über der Obergrenze inline am Feld', () => {
    const { container } = render(<BatteriekapazitaetRechner />);
    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '9999999' } });

    const errorNode = container.querySelector('#batterie-energie-fehler');
    expect(errorNode).toBeInTheDocument();
    expect(errorNode?.textContent).toContain('Der Tagesbedarf liegt zwischen 1 und 20.000 Wh.');
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');
  });

  it('verwirft einen negativen Reservezuschlag mit Inline-Bereichsmeldung', () => {
    const { container } = render(<BatteriekapazitaetRechner />);
    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Reserve für Alterung und Kälte in Prozent'), {
      target: { value: '-5' },
    });

    const errorNode = container.querySelector('#batterie-reserve-fehler');
    expect(errorNode).toBeInTheDocument();
    expect(errorNode?.textContent).toContain('Der Reservezuschlag liegt zwischen 0 und 50 %.');
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');
  });

  it('meldet ein Panel über der Obergrenze inline statt 1.666,7 A Ladestrom zu zeigen', () => {
    const { container } = render(<SolaranlageRechner />);
    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Panel in Wp'), { target: { value: '30000' } });

    const errorNode = container.querySelector('#solar-panel-fehler');
    expect(errorNode).toBeInTheDocument();
    expect(errorNode).toHaveClass('text-signal');
    expect(errorNode?.textContent).toContain('Ein Panel liegt zwischen 5 und 600 Wp.');
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');
    expect(status().textContent).toContain('Nötige Modulleistung');
    expect(status().textContent).not.toContain('1.666,7 A');
    expect(screen.getByTestId('solar-monthly-coverage')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /In den Schaltplan übernehmen/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Auf dem Dach planen/i })).toBeDisabled();
    expect(screen.queryByRole('link', { name: /Auf dem Dach planen/i })).not.toBeInTheDocument();

    // Nach Korrektur sind beide Übergabe-Links wieder aktiv.
    fireEvent.change(screen.getByLabelText('Panel in Wp'), { target: { value: '200' } });
    expect(screen.getByRole('link', { name: /In den Schaltplan übernehmen/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Auf dem Dach planen/i })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/tools\/dach\/?$/)
    );
  });

  it('meldet einen spezifischen Ertrag außerhalb des Bereichs inline am Feld', () => {
    const { container } = render(<SolaranlageRechner />);
    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Spezifischer Ertrag in kWh je kWp und Tag'), {
      target: { value: '400' },
    });

    const errorNode = container.querySelector('#solar-ertrag-fehler');
    expect(errorNode).toBeInTheDocument();
    expect(errorNode?.textContent).toContain('Der spezifische Ertrag liegt zwischen 0,1 und 8 kWh/kWp/Tag.');
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');
  });

  it('zeigt im veralteten Solar-Zustand das Stale-Banner ohne opacity-70 auf der Monatskarte', () => {
    const { container } = render(<SolaranlageRechner />);
    const energyInput = screen.getByLabelText('Tagesbedarf in Wattstunden');
    fireEvent.change(energyInput, { target: { value: '9999999' } });

    const errorNode = container.querySelector('#solar-energie-fehler');
    expect(errorNode).toBeInTheDocument();
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');

    const coverageCard = screen.getByTestId('solar-monthly-coverage-card');
    expect(coverageCard).not.toHaveClass('opacity-70');
    expect(coverageCard).toHaveClass('border-dashed');
    expect(screen.getByTestId('solar-monthly-coverage').closest('.opacity-70')).toBeNull();

    // Nach Korrektur entfällt die gestrichelte Stale-Markierung wieder.
    fireEvent.change(energyInput, { target: { value: '1000' } });
    expect(coverageCard).not.toHaveClass('border-dashed');
    expect(coverageCard).not.toHaveClass('opacity-70');
  });

  it('lässt gültige Eingaben unverändert durchrechnen', () => {
    render(<SolaranlageRechner />);
    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '1000' } });

    expect(status().textContent).toContain('Nötige Modulleistung');
  });

  it('spiegelt die Bereichsgrenzen in den Feld-Attributen', () => {
    render(<BatteriekapazitaetRechner />);
    const days = screen.getByLabelText('Autarke Tage ohne Ladung') as HTMLInputElement;
    expect(days.getAttribute('min')).toBe(String(BATTERY_BOUNDS.autonomyDays.min));
    expect(days.getAttribute('max')).toBe(String(BATTERY_BOUNDS.autonomyDays.max));

    render(<SolaranlageRechner />);
    const panel = screen.getByLabelText('Panel in Wp') as HTMLInputElement;
    expect(panel.getAttribute('max')).toBe(String(SOLAR_BOUNDS.panelWatts.max));
  });
});

describe('Spannungsfall-Rechner', () => {
  it('verweigert Eingaben außerhalb der Feldgrenzen inline, erhält das letzte Ergebnis und sperrt die Übergabe', () => {
    const { container } = render(<SpannungsabfallRechner />);
    fireEvent.change(screen.getByLabelText('Betriebsstrom I in Ampere'), { target: { value: '501' } });
    fireEvent.change(screen.getByLabelText('Einfache Leitungslänge L in Metern'), {
      target: { value: '5' },
    });

    const errorNode = container.querySelector('#spannung-strom-fehler');
    expect(errorNode).toBeInTheDocument();
    expect(errorNode?.textContent).toContain('Der Betriebsstrom liegt zwischen 0,1 und 500 A.');
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');
    expect(status().textContent).toContain('Spannungsfall der Leitung');
    expect(screen.getByRole('button', { name: /Für Schaltplan-Kabel vormerken/i })).toBeDisabled();
  });

  it('zeigt bei einer Strecke jenseits der Normreihe keine 185,0-mm²-Empfehlung, sperrt Übergabe und hält Link kopieren aktiv', () => {
    render(<SpannungsabfallRechner />);
    fireEvent.change(screen.getByLabelText('Betriebsstrom I in Ampere'), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText('Einfache Leitungslänge L in Metern'), {
      target: { value: '100' },
    });
    fireEvent.change(screen.getByLabelText('Vorhandener Querschnitt in mm²'), {
      target: { value: '2.5' },
    });

    expect(status().textContent).toContain('außerhalb der Normreihe');
    expect(status().textContent).toContain('größte modellierte Normgröße');
    expect(status().textContent).not.toContain('185,0 mm²');
    expect(screen.queryByRole('link', { name: /Für Schaltplan-Kabel vormerken/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Für Schaltplan-Kabel vormerken/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Link kopieren/i })).toBeEnabled();
  });

  it('sperrt die Planer-Übergabe bei 200 A, 10 m, 2,5 mm² und 12 V, damit kein 2,5-mm²-Fallback übergeben wird, und hält Link kopieren aktiv', () => {
    render(<SpannungsabfallRechner />);
    fireEvent.change(screen.getByLabelText('Betriebsstrom I in Ampere'), { target: { value: '200' } });
    fireEvent.change(screen.getByLabelText('Einfache Leitungslänge L in Metern'), {
      target: { value: '10' },
    });
    fireEvent.change(screen.getByLabelText('Vorhandener Querschnitt in mm²'), {
      target: { value: '2.5' },
    });
    fireEvent.change(screen.getByLabelText('Systemspannung'), { target: { value: '12' } });

    expect(status().textContent).toContain('außerhalb der Normreihe');
    expect(status().textContent).toContain('größte modellierte Normgröße');
    expect(screen.queryByRole('link', { name: /Für Schaltplan-Kabel vormerken/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Für Schaltplan-Kabel vormerken/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Link kopieren/i })).toBeEnabled();
  });

  it('KabelquerschnittRechner nennt bei Überschreitung die aktuelle 185-mm²- und 205,8-A-Grenze statt 70 mm² und hält Link kopieren aktiv', () => {
    render(<KabelquerschnittRechner />);
    fireEvent.change(screen.getByLabelText('Betriebsstrom I in Ampere'), { target: { value: '250' } });
    fireEvent.change(screen.getByLabelText('Einfache Leitungslänge L in Metern'), { target: { value: '1' } });

    expect(status().textContent).toContain('185 mm²');
    expect(status().textContent).toContain('205,8 A');
    expect(status().textContent).not.toContain('70 mm²');
    expect(screen.getByRole('button', { name: /Für Schaltplan-Kabel vormerken/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Link kopieren/i })).toBeEnabled();

    fireEvent.change(screen.getByLabelText('Betriebsstrom I in Ampere'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Einfache Leitungslänge L in Metern'), {
      target: { value: '25' },
    });

    expect(status().textContent).toContain('die Reihe endet bei 185 mm²');
    expect(status().textContent).not.toContain('70 mm²');
    expect(screen.getByRole('button', { name: /Für Schaltplan-Kabel vormerken/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Link kopieren/i })).toBeEnabled();
  });

  it('kopiert bei Überschreitung der Normreihe in KabelquerschnittRechner und SpannungsabfallRechner den gültigen shareQuery-Link', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const { unmount } = render(<KabelquerschnittRechner />);
    fireEvent.change(screen.getByLabelText('Betriebsstrom I in Ampere'), { target: { value: '250' } });
    fireEvent.change(screen.getByLabelText('Einfache Leitungslänge L in Metern'), { target: { value: '1' } });
    expect(screen.getByRole('button', { name: /Für Schaltplan-Kabel vormerken/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Link kopieren/i }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(writeText.mock.calls[0]?.[0]).toContain('currentA=250');
    expect(writeText.mock.calls[0]?.[0]).toContain('lengthM=1');
    unmount();

    render(<SpannungsabfallRechner />);
    fireEvent.change(screen.getByLabelText('Betriebsstrom I in Ampere'), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText('Einfache Leitungslänge L in Metern'), {
      target: { value: '100' },
    });
    expect(screen.getByRole('button', { name: /Für Schaltplan-Kabel vormerken/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Link kopieren/i }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(2);
    });
    expect(writeText.mock.calls[1]?.[0]).toContain('currentA=30');
    expect(writeText.mock.calls[1]?.[0]).toContain('lengthM=100');
  });

  it('WechselrichterRechner warnt erst oberhalb von 205,8 A mit Verweis auf 185 mm²', () => {
    render(<WechselrichterRechner />);
    const firstWattsInput = screen.getAllByLabelText('Leistung in Watt')[0]!;
    fireEvent.change(firstWattsInput, { target: { value: '2500' } });

    expect(status().textContent).toContain('205,8 A');
    expect(status().textContent).toContain('185 mm²');
    expect(status().textContent).not.toContain('70 mm²');
  });

  it('KabelquerschnittRechner prüft CABLE_SIZING_BOUNDS und formatiert große Werte mit Tausenderpunkt', () => {
    const { container } = render(<KabelquerschnittRechner />);
    const current = screen.getByLabelText('Betriebsstrom I in Ampere') as HTMLInputElement;
    const length = screen.getByLabelText('Einfache Leitungslänge L in Metern') as HTMLInputElement;
    expect(current.getAttribute('min')).toBe(String(CABLE_SIZING_BOUNDS.currentA.min));
    expect(current.getAttribute('max')).toBe(String(CABLE_SIZING_BOUNDS.currentA.max));
    expect(length.getAttribute('min')).toBe(String(CABLE_SIZING_BOUNDS.lengthM.min));
    expect(length.getAttribute('max')).toBe(String(CABLE_SIZING_BOUNDS.lengthM.max));

    fireEvent.change(current, { target: { value: '501' } });
    expect(container.querySelector('#rechner-strom-fehler')?.textContent).toContain(
      'Der Betriebsstrom liegt zwischen 0,1 und 500 A.'
    );
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');

    fireEvent.change(current, { target: { value: '10' } });
    fireEvent.change(length, { target: { value: '101' } });
    expect(container.querySelector('#rechner-laenge-fehler')?.textContent).toContain(
      'Die einfache Leitungslänge liegt zwischen 0,1 und 100 m.'
    );

    fireEvent.change(current, { target: { value: '500' } });
    fireEvent.change(length, { target: { value: '100' } });
    expect(status().textContent).toMatch(/\d{1,3}(\.\d{3})+,\d mm²/);
  });

  it('spiegelt die Bereichsgrenzen in den Feld-Attributen', () => {
    render(<SpannungsabfallRechner />);
    const current = screen.getByLabelText('Betriebsstrom I in Ampere') as HTMLInputElement;
    const length = screen.getByLabelText('Einfache Leitungslänge L in Metern') as HTMLInputElement;
    expect(current.getAttribute('max')).toBe(String(VOLTAGE_DROP_BOUNDS.currentA.max));
    expect(length.getAttribute('max')).toBe(String(VOLTAGE_DROP_BOUNDS.lengthM.max));
  });
});

describe('Zahlen- und Wortformat der Rechner', () => {
  it('gruppiert Tausender in der deutschen Schreibweise', () => {
    render(<BatteriekapazitaetRechner />);
    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '20000' } });
    fireEvent.change(screen.getByLabelText('Autarke Tage ohne Ladung'), { target: { value: '14' } });

    expect(status().textContent).toMatch(/\d{1,3}(\.\d{3})+ Ah/);
    expect(status().textContent).not.toMatch(/\d{4,} Ah/);
  });

  it('schreibt einen Singular, wenn genau ein Panel nötig ist', () => {
    render(<SolaranlageRechner />);
    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '1' } });

    expect(status().textContent).toContain('1 Panel à');
    expect(status().textContent).not.toContain('1 Panels');
  });

  it('lässt den Plural ab zwei Panels stehen', () => {
    render(<SolaranlageRechner />);
    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '1000' } });

    expect(status().textContent).toMatch(/\d+ Panels à/);
  });
});

describe('inputBounds-Helfer', () => {
  it('ist an den Grenzen noch innerhalb, knapp darüber außerhalb', () => {
    expect(isWithinBounds(14, BATTERY_BOUNDS.autonomyDays)).toBe(true);
    expect(isWithinBounds(0.5, BATTERY_BOUNDS.autonomyDays)).toBe(true);
    expect(isWithinBounds(14.1, BATTERY_BOUNDS.autonomyDays)).toBe(false);
  });

  it('setzt die Einheit nur mit Leerzeichen an', () => {
    expect(rangeMessage('Der Abschlag', SOLAR_BOUNDS.deratePercent, '%')).toBe(
      'Der Abschlag liegt zwischen 0 und 70 %.'
    );
    expect(rangeMessage('Ein Panel', SOLAR_BOUNDS.panelWatts, 'Wp')).toBe(
      'Ein Panel liegt zwischen 5 und 600 Wp.'
    );
    expect(rangeMessage('Die Zahl autarker Tage', BATTERY_BOUNDS.autonomyDays)).toBe(
      'Die Zahl autarker Tage liegt zwischen 0,5 und 14.'
    );
  });

  // Nachzieh-Audit 2026-12-15: /tools/heizung/ hatte dieselbe Feld-Dekoration
  // wie die anderen Rechner vor 2026-11-02, aber keine Prüfung.
  it('kennt die Grenzen des Heizlast-Rechners und prüft sie in einer Funktion', () => {
    expect(HEIZUNG_BOUNDS.tempInsideC).toEqual({ min: 5, max: 30 });
    expect(HEIZUNG_BOUNDS.tempOutsideC).toEqual({ min: -30, max: 15 });

    expect(fieldIssue('20', 'Die Wunsch-Temperatur', HEIZUNG_BOUNDS.tempInsideC)).toBeNull();
    expect(fieldIssue('5', 'Die Wunsch-Temperatur', HEIZUNG_BOUNDS.tempInsideC)).toBeNull();
    expect(fieldIssue('30.5', 'Die Wunsch-Temperatur', HEIZUNG_BOUNDS.tempInsideC)).toBe(
      'Die Wunsch-Temperatur liegt zwischen 5 und 30.'
    );
    expect(fieldIssue('-31', 'Die Außen-Temperatur', HEIZUNG_BOUNDS.tempOutsideC)).toBe(
      'Die Außen-Temperatur liegt zwischen -30 und 15.'
    );
  });

  it('unterscheidet leeren Text von der Zahl 0 — kein stiller Default', () => {
    expect(parseDecimal('')).toBeNull();
    expect(parseDecimal('   ')).toBeNull();
    expect(parseDecimal('abc')).toBeNull();
    expect(parseDecimal('0')).toBe(0);

    const leer = fieldIssue('', 'Die Fensterfläche', HEIZUNG_BOUNDS.windowAreaM2, 'm²');
    expect(leer).toBe('Die Fensterfläche braucht eine Zahl zwischen 0 und 5 m².');
    // 0 ist innerhalb der Grenze und damit ausdrücklich kein Problem.
    expect(fieldIssue('0', 'Die Fensterfläche', HEIZUNG_BOUNDS.windowAreaM2, 'm²')).toBeNull();
  });

  it('parseCalculatorInput akzeptiert Komma- und Punkt-Dezimalzahlen und trennt 0 von null', () => {
    expect(parseCalculatorInput('3,5')).toBe(3.5);
    expect(parseCalculatorInput(' 12,25 ')).toBe(12.25);
    expect(parseCalculatorInput('3.5')).toBe(3.5);
    expect(parseCalculatorInput('0')).toBe(0);
    expect(parseCalculatorInput('0,0')).toBe(0);
    expect(parseCalculatorInput('')).toBeNull();
    expect(parseCalculatorInput('   ')).toBeNull();
    expect(parseCalculatorInput('abc')).toBeNull();
    expect(parseCalculatorInput('Infinity')).toBeNull();
    expect(parseCalculatorInput('NaN')).toBeNull();
    expect(parseCalculatorInput('1,2,3')).toBeNull();
    // parseDecimal bleibt unverändert ohne Komma-Ersetzung.
    expect(parseDecimal('3,5')).toBeNull();
  });

  it('calculatorFieldError prüft deutsche Kommazahlen und liefert feldbezogene Fehlermeldungen', () => {
    expect(
      calculatorFieldError('2,5', 'Die Zahl autarker Tage', BATTERY_BOUNDS.autonomyDays)
    ).toBeUndefined();
    expect(calculatorFieldError('840', 'Die Zahl autarker Tage', BATTERY_BOUNDS.autonomyDays)).toBe(
      'Die Zahl autarker Tage liegt zwischen 0,5 und 14.'
    );
    expect(calculatorFieldError('abc', 'Der Tagesbedarf', BATTERY_BOUNDS.energyWh, 'Wh')).toBe(
      'Der Tagesbedarf braucht eine Zahl zwischen 1 und 20.000 Wh.'
    );
    expect(calculatorFieldError('', 'Der Betriebsstrom', VOLTAGE_DROP_BOUNDS.currentA, 'A')).toBe(
      'Der Betriebsstrom braucht eine Zahl zwischen 0,1 und 500 A.'
    );

    expect(summarizeFieldErrors([undefined, undefined])).toBeUndefined();
    expect(summarizeFieldErrors([undefined, 'Fehler A'])).toBe('Fehler A');
    expect(summarizeFieldErrors(['Fehler A', 'Fehler B'])).toBe(
      'Mehrere Eingaben sind ungültig — Hinweise stehen direkt unter den markierten Feldern.'
    );
  });
});

describe('Systemspannung 12 V / 24 V / 48 V in allen vier Rechnern', () => {
  it('KabelquerschnittRechner bietet 12 V / 24 V / 48 V und passt Querschnitt und Planungsgrenze an', () => {
    render(<KabelquerschnittRechner />);
    const select = screen.getByLabelText('Systemspannung') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['12', '24', '48']);

    fireEvent.change(screen.getByLabelText('Betriebsstrom I in Ampere'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Einfache Leitungslänge L in Metern'), {
      target: { value: '5' },
    });
    expect(status().textContent).toContain('6,0 mm²');
    expect(status().textContent).toContain('0,36 V');

    fireEvent.change(select, { target: { value: '24' } });
    expect(status().textContent).toContain('2,5 mm²');
    expect(status().textContent).toContain('0,72 V');

    fireEvent.change(select, { target: { value: '48' } });
    expect(status().textContent).toContain('1,5 mm²');
    expect(status().textContent).toContain('1,44 V');
    expect(status().textContent).toContain('48 V');
  });

  it('SpannungsabfallRechner bietet 12 V / 24 V / 48 V und aktualisiert Grenze und Empfehlung', () => {
    render(<SpannungsabfallRechner />);
    const select = screen.getByLabelText('Systemspannung') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['12', '24', '48']);

    fireEvent.change(screen.getByLabelText('Betriebsstrom I in Ampere'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Einfache Leitungslänge L in Metern'), {
      target: { value: '5' },
    });
    expect(status().textContent).toContain('0,36 V');
    expect(status().textContent).toContain('6,0 mm²');

    fireEvent.change(select, { target: { value: '48' } });
    expect(status().textContent).toContain('1,44 V');
    expect(status().textContent).toContain('48 V');
    expect(status().textContent).toContain('1,5 mm²');
  });

  it('BatteriekapazitaetRechner bietet 12 V / 24 V / 48 V und viertelt die Ah-Kapazität bei 48 V', () => {
    render(<BatteriekapazitaetRechner />);
    const select = screen.getByLabelText('Systemspannung') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['12', '24', '48']);

    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Autarke Tage ohne Ladung'), { target: { value: '1' } });
    // 1000 Wh / (12 V * 0.90 DoD) = 92,6 Ah → 95 Ah
    expect(status().textContent).toContain('95 Ah');

    fireEvent.change(select, { target: { value: '48' } });
    // 1000 Wh / (48 V * 0.90 DoD) = 23,1 Ah → 25 Ah
    expect(status().textContent).toContain('25 Ah');
    expect(status().textContent).toContain('48 V');
    expect(status().textContent).toContain('1,44 V');
  });

  it('SolaranlageRechner bietet 12 V / 24 V / 48 V und aktualisiert Ladestrom und Planungsgrenze', () => {
    render(<SolaranlageRechner />);
    const select = screen.getByLabelText('Systemspannung') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['12', '24', '48']);

    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '1000' } });
    // Mitteleuropa Juni (4,20 kWh/kWp/Tag): 1000 Wh → 300 Wp → (300 * 0,95) / 12,8 = 22,3 A
    expect(status().textContent).toContain('22,3 A');
    expect(status().textContent).toContain('MPPT-Ladestrom (12,8 V)');
    expect(screen.getByTestId('solar-monthly-coverage').querySelectorAll('button[data-month]')).toHaveLength(
      12
    );

    fireEvent.change(select, { target: { value: '48' } });
    expect(status().textContent).toContain('5,6 A');
    expect(status().textContent).toContain('MPPT-Ladestrom (51,2 V)');
    expect(status().textContent).toContain('48 V');
    expect(status().textContent).toContain('1,44 V');
  });

  it('SolaranlageRechner gleicht manuellen Ertrag im Monatschart ab, behält ihn beim Balkenklick und nutzt CALCULATOR_SELECT_CLASS', () => {
    render(<SolaranlageRechner />);

    const regionSelect = screen.getByLabelText('Reiseregion (Flachdach)');
    const monthSelect = screen.getByLabelText('Zielmonat');
    expect(regionSelect).toHaveClass(CALCULATOR_SELECT_CLASS);
    expect(monthSelect).toHaveClass(CALCULATOR_SELECT_CLASS);

    expect(screen.getByText('100 %')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '1000' } });
    fireEvent.change(monthSelect, { target: { value: '12' } });
    const yieldInput = screen.getByLabelText('Spezifischer Ertrag in kWh je kWp und Tag') as HTMLInputElement;
    fireEvent.change(yieldInput, { target: { value: '2,0' } });

    expect(screen.getByTestId('solar-manual-chart-note')).toHaveTextContent(
      'Zielmonat manuell (2,00 kWh/kWp/Tag) · übrige Monate: Flachdach'
    );
    expect(screen.getByTestId('solar-selected-month-readout')).toHaveTextContent(
      'Dezember (Manuell): 116 % Deckung · 1.330 Wh/Tag'
    );
    expect(status().textContent).toContain('700 Wp');

    const chart = screen.getByTestId('solar-monthly-coverage');
    const decBar = chart.querySelector('button[data-month="12"]') as HTMLButtonElement;
    expect(decBar).toHaveAttribute('data-status', 'self_sustaining');
    expect(decBar).toHaveAttribute('data-manual', 'true');

    // Klick auf einen anderen Monatsbalken behält den manuellen Ertrag bei und verschiebt ihn auf den gewählten Monat.
    const novBar = chart.querySelector('button[data-month="11"]') as HTMLButtonElement;
    fireEvent.click(novBar);
    expect(yieldInput.value).toBe('2.0');
    expect(screen.getByTestId('solar-manual-badge')).toBeInTheDocument();
    expect(screen.getByTestId('solar-manual-chart-note')).toBeInTheDocument();
    expect(screen.getByTestId('solar-selected-month-readout')).toHaveTextContent(
      'November (Manuell): 116 % Deckung · 1.330 Wh/Tag'
    );
    expect(novBar).toHaveAttribute('data-status', 'self_sustaining');
    expect(novBar).toHaveAttribute('data-manual', 'true');
    expect(decBar).not.toHaveAttribute('data-manual');
    expect(status().textContent).toContain('700 Wp');

    // Explizites Zurücksetzen über „Regionswert nutzen“ hebt den manuellen Ertrag auf.
    fireEvent.click(screen.getByRole('button', { name: /Regionswert nutzen/i }));
    expect(screen.queryByTestId('solar-manual-badge')).not.toBeInTheDocument();
    expect(screen.queryByTestId('solar-manual-chart-note')).not.toBeInTheDocument();
    expect(screen.getByTestId('solar-selected-month-readout')).not.toHaveTextContent('(Manuell)');
  });

  it('WechselrichterRechner berechnet Dauerleistung, Anlaufspitze und DC-Strom für 12 V / 24 V / 48 V', () => {
    const { container } = render(<WechselrichterRechner />);
    const select = screen.getByLabelText('Systemspannung') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['12', '24', '48']);

    // Default: Kompressor-Kühlschrank 120 W (5x) + Laptop 100 W (1.25x)
    // Dauer: 220 W; Anlaufspitze: 120 * 5 + 100 = 700 W; DC bei 12 V: 220 / (11.25 * 0.85) = 23,0 A
    expect(status().textContent).toContain('220 W');
    expect(status().textContent).toContain('700 W');
    expect(status().textContent).toContain('23,0 A');

    // Bei 24 V halbiert sich der DC-Strom auf 11,5 A
    fireEvent.change(select, { target: { value: '24' } });
    expect(status().textContent).toContain('11,5 A');

    // Bei 48 V viertelt sich der DC-Strom auf 5,8 A
    fireEvent.change(select, { target: { value: '48' } });
    expect(status().textContent).toContain('5,8 A');

    // Ungültige Leistung oberhalb der Obergrenze wird mit Inline-Bereichsmeldung abgewiesen und behält letztes Ergebnis
    const wattsInputs = screen.getAllByLabelText('Leistung in Watt');
    fireEvent.change(wattsInputs[0]!, { target: { value: '50000' } });
    expect(container.querySelector('#wechselrichter-leistung-1-fehler')?.textContent).toContain(
      'Die Verbraucherleistung liegt zwischen 1 und 10.000 W.'
    );
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');
    expect(status().textContent).toContain('220 W');
    expect(screen.getByRole('button', { name: /In den Schaltplan übernehmen/i })).toBeDisabled();
  });
});

describe('ARIA-Fehlerzustände in allen sechs Rechnern', () => {
  it('BatteriekapazitaetRechner setzt feldspezifische Inline-Fehler für Einzel- und Mehrfachfehler und erhält das Ergebnis', () => {
    const { container } = render(<BatteriekapazitaetRechner />);
    const energy = screen.getByLabelText('Tagesbedarf in Wattstunden');
    const days = screen.getByLabelText('Autarke Tage ohne Ladung');
    const reserve = screen.getByLabelText('Reserve für Alterung und Kälte in Prozent');

    expect(energy).not.toHaveAttribute('aria-invalid');
    expect(energy).toHaveAttribute('aria-describedby', 'batterie-energie-hinweis');
    expect(days).toHaveAttribute('aria-describedby', 'batterie-tage-hinweis');
    expect(reserve).toHaveAttribute('aria-describedby', 'batterie-reserve-hinweis');

    // Einzelfehler: nur betroffenes Feld erhält aria-invalid und eigene Fehler-ID.
    fireEvent.change(energy, { target: { value: '1000' } });
    fireEvent.change(days, { target: { value: '840' } });

    const daysError = container.querySelector('#batterie-tage-fehler');
    expect(daysError).toBeInTheDocument();
    expect(daysError).toHaveClass('text-signal');
    expect(daysError?.textContent).toBe('Die Zahl autarker Tage liegt zwischen 0,5 und 14.');
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');
    expect(days).toHaveAttribute('aria-invalid', 'true');
    expect(days).toHaveAttribute('aria-describedby', 'batterie-tage-hinweis batterie-tage-fehler');
    expect(energy).not.toHaveAttribute('aria-invalid');
    expect(energy).toHaveAttribute('aria-describedby', 'batterie-energie-hinweis');
    expect(reserve).not.toHaveAttribute('aria-invalid');
    expect(reserve).toHaveAttribute('aria-describedby', 'batterie-reserve-hinweis');

    // Mehrfachfehler: beide Felder erhalten eigene Inline-Meldungen und eigene aria-describedby-IDs.
    fireEvent.change(energy, { target: { value: '99999' } });
    fireEvent.change(reserve, { target: { value: '-5' } });

    const energyError = container.querySelector('#batterie-energie-fehler');
    const reserveError = container.querySelector('#batterie-reserve-fehler');
    expect(energyError?.textContent).toBe('Der Tagesbedarf liegt zwischen 1 und 20.000 Wh.');
    expect(container.querySelector('#batterie-tage-fehler')?.textContent).toBe(
      'Die Zahl autarker Tage liegt zwischen 0,5 und 14.'
    );
    expect(reserveError?.textContent).toBe('Der Reservezuschlag liegt zwischen 0 und 50 %.');

    expect(energy).toHaveAttribute('aria-invalid', 'true');
    expect(energy).toHaveAttribute('aria-describedby', 'batterie-energie-hinweis batterie-energie-fehler');
    expect(days).toHaveAttribute('aria-invalid', 'true');
    expect(days).toHaveAttribute('aria-describedby', 'batterie-tage-hinweis batterie-tage-fehler');
    expect(reserve).toHaveAttribute('aria-invalid', 'true');
    expect(reserve).toHaveAttribute('aria-describedby', 'batterie-reserve-hinweis batterie-reserve-fehler');
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');

    // Korrektur aller Felder entfernt Fehler-IDs und stellt das Ergebnis wieder her.
    fireEvent.change(energy, { target: { value: '1000' } });
    fireEvent.change(days, { target: { value: '2' } });
    fireEvent.change(reserve, { target: { value: '10' } });
    expect(energy).not.toHaveAttribute('aria-invalid');
    expect(energy).toHaveAttribute('aria-describedby', 'batterie-energie-hinweis');
    expect(days).not.toHaveAttribute('aria-invalid');
    expect(days).toHaveAttribute('aria-describedby', 'batterie-tage-hinweis');
    expect(reserve).not.toHaveAttribute('aria-invalid');
    expect(reserve).toHaveAttribute('aria-describedby', 'batterie-reserve-hinweis');
    expect(container.querySelector('#batterie-energie-fehler')).not.toBeInTheDocument();
    expect(container.querySelector('#batterie-tage-fehler')).not.toBeInTheDocument();
    expect(container.querySelector('#batterie-reserve-fehler')).not.toBeInTheDocument();
    expect(status().textContent).toContain('Empfohlene Nennkapazität');

    // Leeren aller Pflichtfelder zeigt weiterhin den Leerzustand
    fireEvent.change(energy, { target: { value: '' } });
    fireEvent.change(days, { target: { value: '' } });
    expect(status().textContent).toContain('Tagesbedarf eintragen');
  });

  it('SolaranlageRechner verknüpft ungültige Felder einzeln und gleichzeitig mit eigenen Inline-Fehler-IDs', () => {
    const { container } = render(<SolaranlageRechner />);
    const energy = screen.getByLabelText('Tagesbedarf in Wattstunden');
    const yieldInput = screen.getByLabelText('Spezifischer Ertrag in kWh je kWp und Tag');
    const panel = screen.getByLabelText('Panel in Wp');
    const derate = screen.getByLabelText('Abschlag in Prozent');

    expect(energy).toHaveAttribute('aria-describedby', 'solar-energie-hinweis');
    expect(yieldInput).toHaveAttribute('aria-describedby', 'solar-ertrag-hinweis');
    expect(panel).not.toHaveAttribute('aria-describedby');
    expect(derate).not.toHaveAttribute('aria-describedby');

    // Einzelfehler ohne Hinweis-ID
    fireEvent.change(energy, { target: { value: '1000' } });
    fireEvent.change(panel, { target: { value: '30000' } });

    expect(container.querySelector('#solar-panel-fehler')?.textContent).toBe(
      'Ein Panel liegt zwischen 5 und 600 Wp.'
    );
    expect(panel).toHaveAttribute('aria-invalid', 'true');
    expect(panel).toHaveAttribute('aria-describedby', 'solar-panel-fehler');
    expect(energy).not.toHaveAttribute('aria-invalid');
    expect(energy).toHaveAttribute('aria-describedby', 'solar-energie-hinweis');

    // Mehrfachfehler über alle vier Felder gleichzeitig
    fireEvent.change(energy, { target: { value: '50000' } });
    fireEvent.change(yieldInput, { target: { value: '400' } });
    fireEvent.change(derate, { target: { value: '90' } });

    expect(container.querySelector('#solar-energie-fehler')?.textContent).toBe(
      'Der Tagesbedarf liegt zwischen 1 und 20.000 Wh.'
    );
    expect(container.querySelector('#solar-ertrag-fehler')?.textContent).toBe(
      'Der spezifische Ertrag liegt zwischen 0,1 und 8 kWh/kWp/Tag.'
    );
    expect(container.querySelector('#solar-panel-fehler')?.textContent).toBe(
      'Ein Panel liegt zwischen 5 und 600 Wp.'
    );
    expect(container.querySelector('#solar-abschlag-fehler')?.textContent).toBe(
      'Der Abschlag liegt zwischen 0 und 70 %.'
    );

    expect(energy).toHaveAttribute('aria-invalid', 'true');
    expect(energy).toHaveAttribute('aria-describedby', 'solar-energie-hinweis solar-energie-fehler');
    expect(yieldInput).toHaveAttribute('aria-invalid', 'true');
    expect(yieldInput).toHaveAttribute('aria-describedby', 'solar-ertrag-hinweis solar-ertrag-fehler');
    expect(panel).toHaveAttribute('aria-invalid', 'true');
    expect(panel).toHaveAttribute('aria-describedby', 'solar-panel-fehler');
    expect(derate).toHaveAttribute('aria-invalid', 'true');
    expect(derate).toHaveAttribute('aria-describedby', 'solar-abschlag-fehler');
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');

    // Korrektur aller Felder entfernt Fehler-IDs und stellt das Ergebnis wieder her.
    fireEvent.change(energy, { target: { value: '1000' } });
    fireEvent.change(yieldInput, { target: { value: '3,5' } });
    fireEvent.change(panel, { target: { value: '100' } });
    fireEvent.change(derate, { target: { value: '0' } });

    expect(energy).not.toHaveAttribute('aria-invalid');
    expect(energy).toHaveAttribute('aria-describedby', 'solar-energie-hinweis');
    expect(yieldInput).not.toHaveAttribute('aria-invalid');
    expect(yieldInput).toHaveAttribute('aria-describedby', 'solar-ertrag-hinweis');
    expect(panel).not.toHaveAttribute('aria-invalid');
    expect(panel).not.toHaveAttribute('aria-describedby');
    expect(derate).not.toHaveAttribute('aria-invalid');
    expect(derate).not.toHaveAttribute('aria-describedby');
    expect(container.querySelector('#solar-energie-fehler')).not.toBeInTheDocument();
    expect(container.querySelector('#solar-ertrag-fehler')).not.toBeInTheDocument();
    expect(container.querySelector('#solar-panel-fehler')).not.toBeInTheDocument();
    expect(container.querySelector('#solar-abschlag-fehler')).not.toBeInTheDocument();
    expect(status().textContent).toContain('Nötige Modulleistung');

    // Leeren aller Pflichtfelder zeigt den Leerzustand
    fireEvent.change(energy, { target: { value: '' } });
    fireEvent.change(yieldInput, { target: { value: '' } });
    fireEvent.change(panel, { target: { value: '' } });
    expect(status().textContent).toContain('Tagesbedarf eintragen');
  });

  it('SpannungsabfallRechner setzt und entfernt feldspezifische Inline-Fehler für Einzel- und Mehrfachfehler', () => {
    const { container } = render(<SpannungsabfallRechner />);
    const current = screen.getByLabelText('Betriebsstrom I in Ampere');
    const length = screen.getByLabelText('Einfache Leitungslänge L in Metern');

    expect(current).toHaveAttribute('aria-describedby', 'spannung-strom-hinweis');
    expect(length).toHaveAttribute('aria-describedby', 'spannung-laenge-hinweis');

    fireEvent.change(current, { target: { value: '501' } });
    fireEvent.change(length, { target: { value: '5' } });

    expect(container.querySelector('#spannung-strom-fehler')?.textContent).toBe(
      'Der Betriebsstrom liegt zwischen 0,1 und 500 A.'
    );
    expect(current).toHaveAttribute('aria-invalid', 'true');
    expect(current).toHaveAttribute('aria-describedby', 'spannung-strom-hinweis spannung-strom-fehler');
    expect(length).not.toHaveAttribute('aria-invalid');
    expect(length).toHaveAttribute('aria-describedby', 'spannung-laenge-hinweis');

    // Gleichzeitiger Fehler in Strom und Länge
    fireEvent.change(length, { target: { value: '150' } });
    expect(container.querySelector('#spannung-strom-fehler')?.textContent).toBe(
      'Der Betriebsstrom liegt zwischen 0,1 und 500 A.'
    );
    expect(container.querySelector('#spannung-laenge-fehler')?.textContent).toBe(
      'Die einfache Leitungslänge liegt zwischen 0,1 und 100 m.'
    );
    expect(current).toHaveAttribute('aria-invalid', 'true');
    expect(current).toHaveAttribute('aria-describedby', 'spannung-strom-hinweis spannung-strom-fehler');
    expect(length).toHaveAttribute('aria-invalid', 'true');
    expect(length).toHaveAttribute('aria-describedby', 'spannung-laenge-hinweis spannung-laenge-fehler');
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');

    fireEvent.change(current, { target: { value: '10' } });
    fireEvent.change(length, { target: { value: '5' } });
    expect(current).not.toHaveAttribute('aria-invalid');
    expect(current).toHaveAttribute('aria-describedby', 'spannung-strom-hinweis');
    expect(length).not.toHaveAttribute('aria-invalid');
    expect(length).toHaveAttribute('aria-describedby', 'spannung-laenge-hinweis');
    expect(container.querySelector('#spannung-strom-fehler')).not.toBeInTheDocument();
    expect(container.querySelector('#spannung-laenge-fehler')).not.toBeInTheDocument();
    expect(status().textContent).toContain('Spannungsfall der Leitung');

    // Leeren aller Pflichtfelder zeigt den Leerzustand
    fireEvent.change(current, { target: { value: '' } });
    fireEvent.change(length, { target: { value: '' } });
    expect(status().textContent).toContain('Strom, Länge und Querschnitt eintragen');
  });

  it('KabelquerschnittRechner setzt und entfernt aria-invalid sowie feldbezogenes aria-describedby bei ungültigen Eingaben', () => {
    const { container } = render(<KabelquerschnittRechner />);
    const current = screen.getByLabelText('Betriebsstrom I in Ampere');
    const length = screen.getByLabelText('Einfache Leitungslänge L in Metern');

    expect(current).toHaveAttribute('aria-describedby', 'rechner-strom-hinweis');
    expect(length).toHaveAttribute('aria-describedby', 'rechner-laenge-hinweis');

    fireEvent.change(current, { target: { value: '0' } });
    fireEvent.change(length, { target: { value: '5' } });

    expect(container.querySelector('#rechner-strom-fehler')).toBeInTheDocument();
    expect(current).toHaveAttribute('aria-invalid', 'true');
    expect(current).toHaveAttribute('aria-describedby', 'rechner-strom-hinweis rechner-strom-fehler');
    expect(length).not.toHaveAttribute('aria-invalid');
    expect(length).toHaveAttribute('aria-describedby', 'rechner-laenge-hinweis');
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');

    fireEvent.change(current, { target: { value: '10' } });
    expect(current).not.toHaveAttribute('aria-invalid');
    expect(current).toHaveAttribute('aria-describedby', 'rechner-strom-hinweis');
    expect(container.querySelector('#rechner-strom-fehler')).not.toBeInTheDocument();

    // Leeren aller Pflichtfelder zeigt den Leerzustand
    fireEvent.change(current, { target: { value: '' } });
    fireEvent.change(length, { target: { value: '' } });
    expect(status().textContent).toContain('Strom und Länge eintragen');
  });

  it('LadeboosterVergleich rendert LadeboosterRechner mit Inline-Feldmeldungen, erhaltenem Ergebnis und aria-invalid je Feld', async () => {
    const { container } = render(<LadeboosterVergleich />);
    const ah = await screen.findByLabelText('Batteriekapazität (Ah)');
    const hours = screen.getByLabelText('Gewünschte Fahrzeit (h)');
    const alternator = screen.getByLabelText('Lichtmaschine (A)');

    expect(ah).not.toHaveAttribute('aria-invalid');
    expect(hours).not.toHaveAttribute('aria-invalid');
    expect(alternator).not.toHaveAttribute('aria-invalid');
    expect(screen.getByText('90-A-Klasse')).toBeInTheDocument();

    fireEvent.change(ah, { target: { value: '10' } });
    const ahError = container.querySelector<HTMLElement>('#ladebooster-kapazitaet-fehler');
    expect(ahError).toBeInTheDocument();
    expect(ahError).toHaveAttribute('role', 'alert');
    expect(ahError?.textContent).toContain('zwischen 50 und 1.200 Ah');
    expect(screen.getByText('Letztes gültiges Ergebnis — Eingabe vervollständigen.')).toBeInTheDocument();
    expect(screen.getByText('90-A-Klasse')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /In den Schaltplan übernehmen/i })).toBeDisabled();
    expect(ah).toHaveAttribute('aria-invalid', 'true');
    expect(ah).toHaveAttribute('aria-describedby', 'ladebooster-kapazitaet-fehler');
    expect(hours).not.toHaveAttribute('aria-invalid');
    expect(hours).not.toHaveAttribute('aria-describedby');
    expect(alternator).not.toHaveAttribute('aria-invalid');
    expect(alternator).not.toHaveAttribute('aria-describedby');

    fireEvent.change(hours, { target: { value: '0' } });
    fireEvent.change(alternator, { target: { value: '500' } });
    expect(container.querySelector('#ladebooster-fahrzeit-fehler')).toHaveAttribute('role', 'alert');
    expect(container.querySelector('#ladebooster-lichtmaschine-fehler')).toHaveAttribute('role', 'alert');
    expect(hours).toHaveAttribute('aria-invalid', 'true');
    expect(hours).toHaveAttribute('aria-describedby', 'ladebooster-fahrzeit-fehler');
    expect(alternator).toHaveAttribute('aria-invalid', 'true');
    expect(alternator).toHaveAttribute('aria-describedby', 'ladebooster-lichtmaschine-fehler');

    fireEvent.change(ah, { target: { value: '330' } });
    fireEvent.change(hours, { target: { value: '5' } });
    fireEvent.change(alternator, { target: { value: '180' } });
    expect(container.querySelector('#ladebooster-kapazitaet-fehler')).not.toBeInTheDocument();
    expect(container.querySelector('#ladebooster-fahrzeit-fehler')).not.toBeInTheDocument();
    expect(container.querySelector('#ladebooster-lichtmaschine-fehler')).not.toBeInTheDocument();
    expect(screen.getByText('90-A-Klasse')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /In den Schaltplan übernehmen/i })).toBeInTheDocument();
    expect(ah).not.toHaveAttribute('aria-invalid');
    expect(ah).not.toHaveAttribute('aria-describedby');
    expect(hours).not.toHaveAttribute('aria-invalid');
    expect(hours).not.toHaveAttribute('aria-describedby');
    expect(alternator).not.toHaveAttribute('aria-invalid');
    expect(alternator).not.toHaveAttribute('aria-describedby');
  });

  it('WechselrichterRechner benennt jede Verbrauchergruppe über direktes legend, verknüpft zeilenbezogene Inline-Fehler und stapelt mobil einspaltig', () => {
    const { container } = render(<WechselrichterRechner />);

    const group1 = screen.getByRole('group', { name: /Verbraucher 1/ });
    const group2 = screen.getByRole('group', { name: /Verbraucher 2/ });
    expect(group1.firstElementChild?.tagName).toBe('LEGEND');
    expect(group2.firstElementChild?.tagName).toBe('LEGEND');
    expect(group1.firstElementChild?.textContent).not.toContain('Entfernen');

    // Einspaltiges Mobile-Raster und 44px-Touch-Target am Entfernen-Button
    const removeButtons = screen.getAllByRole('button', { name: /Verbraucher \d+ entfernen/i });
    for (const btn of removeButtons) {
      expect(btn).toHaveClass('min-h-11');
    }
    const cardGrids = group1.querySelectorAll('.grid');
    expect(cardGrids).toHaveLength(2);
    for (const grid of cardGrids) {
      expect(grid).toHaveClass('grid-cols-1', 'sm:grid-cols-2');
    }

    const wattsInputs = screen.getAllByLabelText('Leistung in Watt');
    const factorInputs = screen.getAllByLabelText('Eigener Faktor (optional)');
    const watts1 = wattsInputs[0]!;
    const watts2 = wattsInputs[1]!;
    const factor1 = factorInputs[0]!;
    const factor2 = factorInputs[1]!;

    expect(watts1).not.toHaveAttribute('aria-invalid');
    expect(watts1).not.toHaveAttribute('aria-describedby');
    expect(factor1).not.toHaveAttribute('aria-invalid');
    expect(factor1).not.toHaveAttribute('aria-describedby');

    // Gleichzeitige Fehler in Zeile 1 (Leistung) und Zeile 2 (Leistung + Faktor):
    // Jedes fehlerhafte Feld erhält aria-invalid="true" und seine eigene ${id}-fehler-Verknüpfung.
    fireEvent.change(watts1, { target: { value: '50000' } });
    fireEvent.change(watts2, { target: { value: '0' } });
    fireEvent.change(factor2, { target: { value: '99' } });

    const watts1Error = container.querySelector('#wechselrichter-leistung-1-fehler');
    const watts2Error = container.querySelector('#wechselrichter-leistung-2-fehler');
    const factor2Error = container.querySelector('#wechselrichter-faktor-2-fehler');
    expect(watts1Error).toHaveClass('text-signal');
    expect(watts1Error?.textContent).toBe('Die Verbraucherleistung liegt zwischen 1 und 10.000 W.');
    expect(watts2Error?.textContent).toBe('Die Verbraucherleistung liegt zwischen 1 und 10.000 W.');
    expect(factor2Error).toHaveClass('text-signal');
    expect(factor2Error?.textContent).toBe('Der Anlauffaktor liegt zwischen 1 und 10.');

    expect(watts1).toHaveAttribute('aria-invalid', 'true');
    expect(watts1).toHaveAttribute('aria-describedby', 'wechselrichter-leistung-1-fehler');
    expect(watts2).toHaveAttribute('aria-invalid', 'true');
    expect(watts2).toHaveAttribute('aria-describedby', 'wechselrichter-leistung-2-fehler');
    expect(factor2).toHaveAttribute('aria-invalid', 'true');
    expect(factor2).toHaveAttribute('aria-describedby', 'wechselrichter-faktor-2-fehler');
    expect(factor1).not.toHaveAttribute('aria-invalid');
    expect(factor1).not.toHaveAttribute('aria-describedby');
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');

    // Nach Korrektur von Zeile 1 und Leistung 2 bleibt nur der Faktor-Fehler in Zeile 2 aktiv.
    fireEvent.change(watts1, { target: { value: '120' } });
    fireEvent.change(watts2, { target: { value: '100' } });
    expect(watts1).not.toHaveAttribute('aria-invalid');
    expect(watts1).not.toHaveAttribute('aria-describedby');
    expect(watts2).not.toHaveAttribute('aria-invalid');
    expect(watts2).not.toHaveAttribute('aria-describedby');
    expect(container.querySelector('#wechselrichter-leistung-1-fehler')).not.toBeInTheDocument();
    expect(container.querySelector('#wechselrichter-leistung-2-fehler')).not.toBeInTheDocument();
    expect(factor2).toHaveAttribute('aria-invalid', 'true');
    expect(factor2).toHaveAttribute('aria-describedby', 'wechselrichter-faktor-2-fehler');
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');

    // Nach Korrektur verschwinden alle Fehlerattribute und die Stale-Markierung.
    fireEvent.change(factor2, { target: { value: '2' } });
    expect(factor2).not.toHaveAttribute('aria-invalid');
    expect(factor2).not.toHaveAttribute('aria-describedby');
    expect(container.querySelector('#wechselrichter-faktor-2-fehler')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Letztes gültiges Ergebnis — Eingabe vervollständigen.')
    ).not.toBeInTheDocument();
    expect(status().textContent).toContain('Erforderliche Dauerleistung');

    // Leeren aller Leistungsfelder zeigt weiterhin den Leerzustand.
    fireEvent.change(watts1, { target: { value: '' } });
    expect(container.querySelector('#wechselrichter-leistung-1-fehler')).toBeInTheDocument();
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');
    fireEvent.change(watts2, { target: { value: '' } });
    expect(status().textContent).toContain('Mindestens einen 230-V-Verbraucher');

    // Dynamisch hinzugefügte Zeile erhält ebenfalls einen gültigen Gruppennamen.
    fireEvent.click(screen.getByRole('button', { name: 'Gerät hinzufügen' }));
    const group3 = screen.getByRole('group', { name: /Verbraucher 3/ });
    expect(group3.firstElementChild?.tagName).toBe('LEGEND');
  });

  it('WechselrichterRechner verzögert die Validierung neuer leerer Zeilen bis Eingabe oder Blur und hält das Ergebnis gültig', () => {
    const { container } = render(<WechselrichterRechner />);

    // Ausgangszustand: 220 W Dauerleistung, 700 W Spitze, keine Alerts.
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    expect(status().textContent).toContain('220 W');

    // Klick auf „Gerät hinzufügen“ hängt eine leere Zeile an ohne sofortige Fehlermeldung oder Stale-Zustand.
    fireEvent.click(screen.getByRole('button', { name: 'Gerät hinzufügen' }));

    const newNameInput = container.querySelector<HTMLInputElement>('#wechselrichter-name-3');
    const newWattsInput = container.querySelector<HTMLInputElement>('#wechselrichter-leistung-3');
    expect(newNameInput).toBeInTheDocument();
    expect(newWattsInput).toBeInTheDocument();
    expect(document.activeElement).toBe(newNameInput);
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    expect(
      screen.queryByText('Letztes gültiges Ergebnis — Eingabe vervollständigen.')
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /In den Schaltplan übernehmen/i })).toBeInTheDocument();
    expect(newWattsInput).not.toHaveAttribute('aria-invalid');
    expect(status().textContent).toContain('220 W');
    expect(status().querySelector('.text-2xl')).toHaveClass('text-ink');

    // Erst beim Verlassen (Blur) des leeren Watt-Felds greift die normale Validierung.
    fireEvent.blur(newWattsInput!);
    const watts3Error = container.querySelector('#wechselrichter-leistung-3-fehler');
    expect(watts3Error).toBeInTheDocument();
    expect(watts3Error).toHaveAttribute('role', 'alert');
    expect(newWattsInput).toHaveAttribute('aria-invalid', 'true');
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');
    expect(status().querySelector('.text-2xl')).toHaveClass('text-ink-soft');
    expect(screen.getByRole('button', { name: /In den Schaltplan übernehmen/i })).toBeDisabled();

    // Eine gültige Eingabe hebt den Fehler auf und rechnet sofort neu (220 + 500 = 720 W).
    fireEvent.change(newWattsInput!, { target: { value: '500' } });
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    expect(newWattsInput).not.toHaveAttribute('aria-invalid');
    expect(status().textContent).toContain('720 W');
    expect(screen.getByRole('link', { name: /In den Schaltplan übernehmen/i })).toBeInTheDocument();

    // Bei einer weiteren neuen Zeile löst eine ungültige Eingabe sofort Validierung aus.
    fireEvent.click(screen.getByRole('button', { name: 'Gerät hinzufügen' }));
    const fourthWattsInput = container.querySelector<HTMLInputElement>('#wechselrichter-leistung-4');
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    fireEvent.change(fourthWattsInput!, { target: { value: '0' } });
    expect(container.querySelector('#wechselrichter-leistung-4-fehler')).toHaveAttribute('role', 'alert');
    expect(status().textContent).toContain('Letztes gültiges Ergebnis — Eingabe vervollständigen.');

    // Entfernen der ungültigen Zeile stellt den gültigen Zustand wieder her, Preset-Zeilen rechnen sofort ohne Fehler.
    fireEvent.click(screen.getByRole('button', { name: 'Verbraucher 4 entfernen' }));
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: '+ Kaffeemaschine (1.000 W, 1×)' }));
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    expect(
      screen.queryByText('Letztes gültiges Ergebnis — Eingabe vervollständigen.')
    ).not.toBeInTheDocument();
    expect(status().textContent).toContain('1.720 W');
  });

  it('WechselrichterRechner setzt Fokus beim Entfernen von Zeile 1 von 2 auf das verbleibende Bezeichnungsfeld', () => {
    const { container } = render(<WechselrichterRechner />);
    const removeFirstOfTwo = screen.getByRole('button', { name: 'Verbraucher 1 entfernen' });
    removeFirstOfTwo.focus();
    fireEvent.click(removeFirstOfTwo);

    const remainingNameInput = container.querySelector<HTMLInputElement>('#wechselrichter-name-2');
    expect(remainingNameInput).toBeInTheDocument();
    expect(document.activeElement).toBe(remainingNameInput);
    expect(document.activeElement).not.toBe(document.body);
  });

  it('WechselrichterRechner setzt Fokus beim Entfernen einer mittleren Zeile von 3 auf den Entfernen-Button der nächsten Zeile', () => {
    const { container } = render(<WechselrichterRechner />);
    fireEvent.click(screen.getByRole('button', { name: 'Gerät hinzufügen' }));

    const removeMiddle = screen.getByRole('button', { name: 'Verbraucher 2 entfernen' });
    removeMiddle.focus();
    fireEvent.click(removeMiddle);

    const nextRowRemoveButton = screen.getByRole('button', { name: 'Verbraucher 2 entfernen' });
    expect(container.querySelector('#wechselrichter-name-3')).toBeInTheDocument();
    expect(document.activeElement).toBe(nextRowRemoveButton);
    expect(nextRowRemoveButton.closest('fieldset')?.querySelector('#wechselrichter-name-3')).not.toBeNull();
  });

  it('WechselrichterRechner setzt Fokus beim Entfernen der letzten Zeile von 3 auf den Entfernen-Button der vorherigen Zeile', () => {
    const { container } = render(<WechselrichterRechner />);
    fireEvent.click(screen.getByRole('button', { name: 'Gerät hinzufügen' }));

    const removeLast = screen.getByRole('button', { name: 'Verbraucher 3 entfernen' });
    removeLast.focus();
    fireEvent.click(removeLast);

    const previousRowRemoveButton = screen.getByRole('button', { name: 'Verbraucher 2 entfernen' });
    expect(container.querySelector('#wechselrichter-name-2')).toBeInTheDocument();
    expect(document.activeElement).toBe(previousRowRemoveButton);
    expect(
      previousRowRemoveButton.closest('fieldset')?.querySelector('#wechselrichter-name-2')
    ).not.toBeNull();
  });

  it('WechselrichterRechner übergibt Dauerleistung, Spitze und Systemspannung an den Schaltplan-Store', () => {
    useAppStore.getState().clearSizingHandoff();
    render(<WechselrichterRechner />);

    expect(
      screen.getByText('Übergibt 220 W Dauerleistung (700 W Spitze, 12 V) an den Schaltplan.')
    ).toBeInTheDocument();

    const transferLink = screen.getByRole('link', { name: /In den Schaltplan übernehmen/i });
    expect(transferLink.getAttribute('href')).toMatch(/^\/planer\/?$/);
    fireEvent.click(transferLink);

    const handoff = useAppStore.getState().sizingHandoff.inverter;
    expect(handoff).toBeDefined();
    expect(handoff?.continuousWatts).toBe(220);
    expect(handoff?.peakSurgeWatts).toBe(700);
    expect(handoff?.systemVoltageV).toBe(12);
    expect(handoff?.dcInputAmps).toBeGreaterThan(20);
    expect(handoff?.updatedAt).toBeGreaterThan(0);

    useAppStore.getState().clearSizingHandoff();
  });

  it('KabelquerschnittRechner und SpannungsabfallRechner nutzen präzise Kabel-/Hinweis-Übergabetexte und übergeben systemVoltageV', () => {
    useAppStore.getState().clearSizingHandoff();
    const { unmount } = render(<KabelquerschnittRechner />);
    fireEvent.change(screen.getByLabelText(/Betriebsstrom/i), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText(/Leitungslänge/i), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText(/Systemspannung/i), { target: { value: '48' } });
    const cableLink = screen.getByRole('link', { name: /Für Schaltplan-Kabel vormerken/i });
    expect(cableLink).toBeInTheDocument();
    expect(screen.getByText(/auf ein wählbares DC-Kabel im Schaltplan/i)).toBeInTheDocument();
    fireEvent.click(cableLink);
    expect(useAppStore.getState().sizingHandoff.cable?.systemVoltageV).toBe(48);
    unmount();

    render(<SpannungsabfallRechner />);
    fireEvent.change(screen.getByLabelText(/Betriebsstrom/i), { target: { value: '15' } });
    fireEvent.change(screen.getByLabelText(/Leitungslänge/i), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText(/Systemspannung/i), { target: { value: '24' } });
    const dropLink = screen.getByRole('link', { name: /Für Schaltplan-Kabel vormerken/i });
    expect(dropLink).toBeInTheDocument();
    expect(screen.getByText(/ohne DC-Kabel erscheint der Wert dort als Hinweis/i)).toBeInTheDocument();
    fireEvent.click(dropLink);
    expect(useAppStore.getState().sizingHandoff.voltageDrop?.systemVoltageV).toBe(24);
    useAppStore.getState().clearSizingHandoff();
  });
});
