import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { KabelquerschnittRechner } from '@/components/elektrik/KabelquerschnittRechner';
import { BatteriekapazitaetRechner } from './BatteriekapazitaetRechner';
import { SolaranlageRechner } from './SolaranlageRechner';
import { SpannungsabfallRechner } from './SpannungsabfallRechner';
import { WechselrichterRechner } from './WechselrichterRechner';
import {
  BATTERY_BOUNDS,
  HEIZUNG_BOUNDS,
  SOLAR_BOUNDS,
  VOLTAGE_DROP_BOUNDS,
  fieldIssue,
  isWithinBounds,
  parseDecimal,
  rangeMessage,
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

describe('Eingabebereiche der Rechner', () => {
  it('meldet zu viele autarke Tage statt sie durchzurechnen', () => {
    render(<BatteriekapazitaetRechner />);
    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Autarke Tage ohne Ladung'), { target: { value: '840' } });

    expect(status().textContent).toContain('Die Zahl autarker Tage liegt zwischen 0,5 und 14.');
    expect(status().textContent).not.toContain('Nennkapazität');
  });

  it('meldet einen Tagesbedarf über der Obergrenze', () => {
    render(<BatteriekapazitaetRechner />);
    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '9999999' } });

    expect(status().textContent).toContain('Der Tagesbedarf liegt zwischen 1 und 20.000 Wh.');
  });

  it('verwirft einen negativen Reservezuschlag mit Bereichsmeldung', () => {
    render(<BatteriekapazitaetRechner />);
    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Reserve für Alterung und Kälte in Prozent'), {
      target: { value: '-5' },
    });

    expect(status().textContent).toContain('Der Reservezuschlag liegt zwischen 0 und 50 %.');
  });

  it('meldet ein Panel über der Obergrenze statt 1.666,7 A Ladestrom zu zeigen', () => {
    render(<SolaranlageRechner />);
    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Panel in Wp'), { target: { value: '30000' } });

    expect(status().textContent).toContain('Ein Panel liegt zwischen 5 und 600 Wp.');
    expect(status().textContent).not.toContain('Ladestrom');
  });

  it('meldet einen spezifischen Ertrag außerhalb des Bereichs', () => {
    render(<SolaranlageRechner />);
    fireEvent.change(screen.getByLabelText('Tagesbedarf in Wattstunden'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Spezifischer Ertrag in kWh je kWp und Tag'), {
      target: { value: '400' },
    });

    expect(status().textContent).toContain('Der spezifische Ertrag liegt zwischen 0,1 und 8 kWh/kWp/Tag.');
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
  it('verweigert Eingaben außerhalb der Feldgrenzen statt sie durchzurechnen', () => {
    render(<SpannungsabfallRechner />);
    fireEvent.change(screen.getByLabelText('Betriebsstrom I in Ampere'), { target: { value: '501' } });
    fireEvent.change(screen.getByLabelText('Einfache Leitungslänge L in Metern'), {
      target: { value: '5' },
    });

    expect(status().textContent).toContain('Der Betriebsstrom liegt zwischen 0,1 und 500 A.');
    expect(status().textContent).not.toContain('Spannungsfall der Leitung');
  });

  it('zeigt bei einer Strecke jenseits der Normreihe keine 70,0-mm²-Empfehlung', () => {
    render(<SpannungsabfallRechner />);
    fireEvent.change(screen.getByLabelText('Betriebsstrom I in Ampere'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Einfache Leitungslänge L in Metern'), {
      target: { value: '100' },
    });
    fireEvent.change(screen.getByLabelText('Vorhandener Querschnitt in mm²'), {
      target: { value: '2.5' },
    });

    expect(status().textContent).toContain('außerhalb der Normreihe');
    expect(status().textContent).toContain('größte modellierte Normgröße');
    expect(status().textContent).not.toContain('70,0 mm²');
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
    expect(status().textContent).toContain('22,2 A');
    expect(status().textContent).toContain('MPP 18 V');

    fireEvent.change(select, { target: { value: '48' } });
    expect(status().textContent).toContain('5,6 A');
    expect(status().textContent).toContain('MPP 72 V');
    expect(status().textContent).toContain('48 V');
    expect(status().textContent).toContain('1,44 V');
  });

  it('WechselrichterRechner berechnet Dauerleistung, Anlaufspitze und DC-Strom für 12 V / 24 V / 48 V', () => {
    render(<WechselrichterRechner />);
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

    // Ungültige Leistung oberhalb der Obergrenze wird mit Bereichsmeldung abgewiesen
    const wattsInputs = screen.getAllByLabelText('Leistung in Watt');
    fireEvent.change(wattsInputs[0]!, { target: { value: '50000' } });
    expect(status().textContent).toContain('Die Verbraucherleistung liegt zwischen 1 und 10.000 W.');
  });
});
