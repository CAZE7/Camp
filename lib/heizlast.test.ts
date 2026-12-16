import { describe, expect, it } from 'vitest';

import {
  REFERENZ_AUSSENTEMPERATUR_C,
  assessHeizlast,
  calculateThermodynamics,
  type HeizlastInputs,
} from './heizlast';

/**
 * lib/heizlast.test.ts — Vertrag der Heizlast-Rechnung.
 *
 * Anlass (Befund 2026-12-15): `app/tools/heizung/page.tsx` gab bei ΔT ≤ 0 den
 * Sentinel-Wert 1 zurück (`calcQ_total <= 0 ? 1 : calcQ_total`), und die Seite
 * stellte „1 Watt" als benötigte Heizleistung dar. Die Zahl war erfunden. Diese
 * Tests halten den Gegenentwurf fest: ΔT ≤ 0 ist ein begründetes Nein, und
 * wenn gerechnet wird, ist Q_total immer > 0.
 */

const BASE: HeizlastInputs = {
  vehicle: { length: 3.2, width: 1.8, height: 1.9 },
  insulationThicknessMm: 19,
  tempInsideC: 20,
  tempOutsideC: -10,
  windowAreaM2: 1,
  insulationCoveragePercent: 85,
  quickHeat: false,
};

const ok = (input: Partial<HeizlastInputs> = {}) => {
  const result = calculateThermodynamics({ ...BASE, ...input });
  if (!result.ok) throw new Error(`erwartete ein Ergebnis, bekam Absage: ${result.reason}`);
  return result;
};

describe('calculateThermodynamics — Absagen statt erfundener Werte', () => {
  it('sagt bei ΔT = 0 ab, statt 1 W auszuweisen', () => {
    const result = calculateThermodynamics({ ...BASE, tempInsideC: 5, tempOutsideC: 5 });

    expect(result).toEqual({ ok: false, reason: 'no-heating-demand' });
  });

  it('sagt bei ΔT < 0 ab (Außentemperatur über der Zieltemperatur)', () => {
    // Genau dieser Fall war über die Feldgrenzen der Seite erreichbar:
    // Wunsch-Temperatur min 5 °C, Außen-Temperatur max 15 °C.
    const result = calculateThermodynamics({ ...BASE, tempInsideC: 5, tempOutsideC: 15 });

    expect(result).toEqual({ ok: false, reason: 'no-heating-demand' });
  });

  it('liefert für keinen zulässigen Eingabewert den Wert 1', () => {
    // Die ehemalige Sentinel-Zahl darf in keiner Kombination erscheinen.
    for (const inside of [5, 10, 15, 20, 30]) {
      for (const outside of [-30, -20, -10, 0, 4.9]) {
        for (const thickness of [0, 6, 19, 25, 32]) {
          const result = calculateThermodynamics({
            ...BASE,
            tempInsideC: inside,
            tempOutsideC: outside,
            insulationThicknessMm: thickness,
          });
          if (!result.ok) {
            expect(result.reason, `inside=${inside} outside=${outside}`).toBe('no-heating-demand');
            continue;
          }
          expect(result.Q_total, `inside=${inside} outside=${outside}`).not.toBe(1);
          expect(result.Q_total).toBeGreaterThan(0);
        }
      }
    }
  });

  it.each([
    ['length 0', { length: 0, width: 1.8, height: 1.9 }],
    ['negative Fläche', { length: -3.2, width: 1.8, height: 1.9 }],
    ['NaN', { length: Number.NaN, width: 1.8, height: 1.9 }],
    ['Infinity', { length: Number.POSITIVE_INFINITY, width: 1.8, height: 1.9 }],
  ])('lehnt unbrauchbare Fahrzeugmaße ab (%s)', (_label, vehicle) => {
    expect(calculateThermodynamics({ ...BASE, vehicle })).toEqual({
      ok: false,
      reason: 'invalid-vehicle-dimensions',
    });
  });

  it('lehnt nicht endliche Temperaturen ab, statt mit NaN zu rechnen', () => {
    expect(calculateThermodynamics({ ...BASE, tempInsideC: Number.NaN })).toEqual({
      ok: false,
      reason: 'invalid-vehicle-dimensions',
    });
  });
});

describe('calculateThermodynamics — Rechengrößen', () => {
  it('addiert Transmission und Lüftung zum Total', () => {
    const result = ok();

    expect(result.Q_total).toBeCloseTo(result.Q_trans + result.Q_luft, 6);
    expect(result.Q_trans).toBeGreaterThan(0);
    expect(result.Q_luft).toBeGreaterThan(0);
  });

  it('wendet den Aufheizzuschlag als exakten Faktor 1,3 an', () => {
    const ohne = ok({ quickHeat: false });
    const mit = ok({ quickHeat: true });

    expect(mit.Q_total).toBeCloseTo(ohne.Q_total * 1.3, 6);
    // Der Zuschlag verändert die Verlustanteile selbst nicht, nur die Summe.
    expect(mit.Q_trans).toBeCloseTo(ohne.Q_trans, 9);
    expect(mit.Q_luft).toBeCloseTo(ohne.Q_luft, 9);
  });

  it('steigt monoton mit der Temperaturdifferenz', () => {
    const milde = ok({ tempOutsideC: 0 });
    const winter = ok({ tempOutsideC: -10 });
    const extrem = ok({ tempOutsideC: -30 });

    expect(milde.Q_total).toBeLessThan(winter.Q_total);
    expect(winter.Q_total).toBeLessThan(extrem.Q_total);
    expect(extrem.deltaT).toBe(BASE.tempInsideC + 30);
  });

  it('senkt die Last mit dickerer Dämmung', () => {
    const duenn = ok({ insulationThicknessMm: 6 });
    const dick = ok({ insulationThicknessMm: 32 });

    expect(dick.Q_total).toBeLessThan(duenn.Q_total);
    expect(dick.U_mix).toBeLessThan(duenn.U_mix);
  });

  it('erhöht die Last mit Fensterfläche (U-Wert des Glases ist schlechter als die Dämmung)', () => {
    const wenig = ok({ windowAreaM2: 0.2 });
    const viel = ok({ windowAreaM2: 4 });

    expect(viel.Q_total).toBeGreaterThan(wenig.Q_total);
  });

  it('hebt den Luftwechsel mit der Fensterfläche, aber über der Obergrenze nicht weiter', () => {
    const dicht = ok({ windowAreaM2: 0 });
    const mittel = ok({ windowAreaM2: 2 });
    const gross = ok({ windowAreaM2: 5 });
    const ueberSteig = ok({ windowAreaM2: 40 });

    expect(mittel.airChangeRate).toBeGreaterThan(dicht.airChangeRate);
    // Zuschlag ist auf 0,5 /h begrenzt: 0,5 + 0,5 = 1,0.
    expect(gross.airChangeRate).toBeCloseTo(1, 9);
    expect(ueberSteig.airChangeRate).toBeCloseTo(1, 9);
  });

  it('ohne Dämmung gilt nur der Oberflächen-Widerstand — nahezu, aber nicht gleich dem Blech-U', () => {
    // Dokumentierte Modellgrenze: ungedämmte Armaflex-Fläche und Blech sind
    // fast derselbe Fall, aber nicht identisch — U_BLANK ist der gerundete
    // Tabellenwert 5,88, die Rechnung aus R_OBERFLAECHEN ergibt 5,882.
    const ungedaemmt = ok({
      insulationThicknessMm: 0,
      insulationCoveragePercent: 100,
      windowAreaM2: 0,
    });

    expect(ungedaemmt.U_mix).toBeCloseTo(1 / 0.17, 9);
    expect(ungedaemmt.U_mix).not.toBeCloseTo(5.88, 3);
  });

  it('begrenzt die Fensterfläche auf die Hüllfläche', () => {
    const result = ok({ windowAreaM2: 10_000 });
    const { area } = result;

    // Mit Fenster = ganze Fläche ist der Anteil ungedämmter Wand 0.
    expect(result.Q_trans).toBeCloseTo(3.0 * area * result.deltaT, 6);
  });

  it('begrenzt den Abdeckungsgrad auf 0–100 Prozent', () => {
    const ueber = ok({ insulationCoveragePercent: 150 });
    const voll = ok({ insulationCoveragePercent: 100 });

    expect(ueber.Q_total).toBeCloseTo(voll.Q_total, 9);
    expect(ok({ insulationCoveragePercent: -20 }).Q_total).toBeGreaterThan(voll.Q_total);
  });

  it('ist deterministisch: gleiche Eingabe, bitgleiches Ergebnis', () => {
    expect(ok()).toEqual(ok());
  });
});

describe('assessHeizlast — Auslegungsurteil inklusive Referenzlast', () => {
  it('liefert die Hauptlast und die Extremwetterlast bei −10 °C', () => {
    const assessment = assessHeizlast(BASE);

    expect(assessment.ok).toBe(true);
    if (!assessment.ok) return;
    expect(assessment.metrics.Q_total).toBeGreaterThan(0);
    // BASE liegt bereits bei −10 °C Außentemperatur: Referenz = Hauptlast.
    expect(assessment.referenceLoadAtMinus10C).toBeCloseTo(assessment.metrics.Q_total, 9);
  });

  it('nutzt für die Referenz immer −10 °C, nicht den Eingabewert', () => {
    const assessment = assessHeizlast({ ...BASE, tempOutsideC: 0 });
    const direct = ok({ tempOutsideC: 0 });
    const reference = ok({ tempOutsideC: REFERENZ_AUSSENTEMPERATUR_C });

    expect(assessment.ok).toBe(true);
    if (!assessment.ok) return;
    expect(assessment.metrics.Q_total).toBeCloseTo(direct.Q_total, 9);
    expect(assessment.referenceLoadAtMinus10C).toBeCloseTo(reference.Q_total, 9);
    expect(assessment.referenceLoadAtMinus10C).toBeGreaterThan(direct.Q_total);
  });

  it('gibt die Absage weiter, statt ein Ergebnis mit 0-W-Referenz zu bauen', () => {
    const assessment = assessHeizlast({ ...BASE, tempInsideC: 5, tempOutsideC: 15 });

    expect(assessment).toEqual({ ok: false, reason: 'no-heating-demand' });
  });

  it('sagt die Referenzlast ab, wenn die Zieltemperatur unter −10 °C liegen soll', () => {
    // Nur möglich außerhalb der Feldgrenzen der Seite; die Rechnung darf
    // trotzdem nicht schweigen oder eine 0 vorgeben.
    const assessment = assessHeizlast({ ...BASE, tempInsideC: -10, tempOutsideC: -20 });

    expect(assessment).toEqual({ ok: false, reason: 'no-heating-demand' });
  });
});
