/**
 * lib/solarSizing.ts — Auslegung der Solarinsel für den öffentlichen Rechner
 * (`/rechner/solaranlage/`).
 *
 * Warum ein eigenes Modul: `lib/solar.ts` beschreibt die elektrischen Grenzen
 * einer ANLAGE (Voc-Fenster, Stringströme, Sicherungsfaktoren). Hier geht es um
 * die vorgelagerte Frage „wie viel Modulleistung brauche ich überhaupt?" —
 * dieselbe Trennung wie zwischen `lib/electrical.ts` (Grenzen) und
 * `lib/cableSizing.ts` (Bemessung).
 *
 * Verwendete Modellgrößen (nichts erfunden):
 *   - Winterertrag 35 % des Sommerertrags → `VDE_SOLAR_WINTER_REDUCTION`
 *   - Ladezeit-Aufschlag (CC/CV, Wärme)   → `VDE_CHARGE_DERATING_FACTOR`
 *   - MPP-Spannung 18 V je 12-V-Modul     → `VDE_SOLAR_VMP_VOLTAGE`
 *   - Batterieseitige Nennspannung 12,8 V → `DEFAULT_SYSTEM_VOLTAGE`
 *   - MPPT-Reglerwirkungsgrad 95 %        → `DEFAULT_MPPT_EFFICIENCY`
 *
 * Der spezifische Jahresertrag (kWh je kWp) ist KEINE Projektkonstante: Er
 * hängt von Standort, Ausrichtung und Verschattung ab und ist deshalb ein
 * sichtbarer Eingabewert mit dokumentiertem Standard.
 */

import { DEFAULT_MPPT_EFFICIENCY } from './domain/solarDefaults';
import {
  DEFAULT_SYSTEM_VOLTAGE,
  VDE_CHARGE_DERATING_FACTOR,
  VDE_SOLAR_VMP_VOLTAGE,
  VDE_SOLAR_WINTER_REDUCTION,
} from './vde-standards';

export { DEFAULT_MPPT_EFFICIENCY };

/**
 * Spezifischer Ertrag im Standardfall in kWh je kWp und Tag — entspricht rund
 * 1 100 kWh/kWp im Jahr, dem unteren Rand guter mitteleuropäischer
 * Dachflächen (Dach, Süd, ohne Verschattung, 12-V-Module mit Laderegler).
 * Der Wert ist ein Eingabestandard, keine Messung: Wer einen schlechteren
 * Einbauort hat, setzt ihn im Rechner herunter.
 */
export const DEFAULT_YIELD_KWH_PER_KWP_DAY = 3.0;

/** Bezugsleistung, auf die der spezifische Ertrag normiert ist. */
export const KWP_REFERENCE_WATTS = 1000;

export type SolarSizingInput = {
  /** Täglicher Energiebedarf in Wattstunden. */
  dailyEnergyWh: number;
  /** Spezifischer Ertrag in kWh je kWp und Tag. */
  yieldKwhPerKwpDay?: number;
  /** Systemspannung in Volt (12, 24 oder 48). */
  systemVoltageV: number;
  /** Modulleistung eines Panels in Watt peak. */
  panelWatts?: number;
  /**
   * true = den Winterfall auslegen (35 % des Ertrags nach
   * `VDE_SOLAR_WINTER_REDUCTION`), sonst den Sommerfall.
   */
  winterDesign?: boolean;
  /** Verschattungs- oder Ausrichtungsabschlag in Prozent (0…70). */
  deratePercent?: number;
  /** MPPT-Wirkungsgrad als Bruch (0 < η ≤ 1, Standard: `DEFAULT_MPPT_EFFICIENCY` = 0,95). */
  mpptEfficiency?: number;
};

export type SolarSizingResult = {
  /** Tagesbedarf in Wh, mit dem gerechnet wurde. */
  dailyEnergyWh: number;
  /** Angesetzter spezifischer Ertrag (kWh/kWp/Tag) nach Jahreszeit-Abschlag. */
  effectiveYieldKwhPerKwpDay: number;
  /** Wahrer Jahreszeit-Abschlag (1 = Sommer, 0,35 = Winter). */
  seasonFactor: number;
  /** Notwendige Modulleistung in Watt peak (ungerundet). */
  requiredPeakWatts: number;
  /** Notwendige Modulleistung, auf das Panelraster aufgerundet (Wp). */
  recommendedPeakWatts: number;
  /** Anzahl der Panels, die die Empfehlung ergibt. */
  panelCount: number;
  /** Modulleistung je Panel, mit der gerechnet wurde (Wp). */
  panelWatts: number;
  /** Systemspannung, mit der gerechnet wurde (V). */
  systemVoltageV: number;
  /** Skalierte MPP-Bezugsspannung für die gewählte Systemspannung (V). */
  effectiveMppVoltageV: number;
  /** Batterieseitige Nennspannung für die MPPT-Ladestromberechnung (12,8 / 25,6 / 51,2 V). */
  effectiveChargeVoltageV: number;
  /** Rechnerisch erwarteter MPPT-Ladestrom auf der Batterieseite (A). */
  expectedChargeCurrentA: number;
  /**
   * Faktor, um den der Tagesbedarf im gewählten Fall gedeckt ist (> 1 =
   * Überdeckung, < 1 = Unterdeckung). Bezug ist der DESIGN-Bedarf inklusive
   * Ladezeit-Aufschlag (1,15) — sonst zeigte die Anzeige 120 % Deckung,
   * obwohl die Empfehlung nur 4 % Reserve über dem tatsächlichen Ladebedarf hat.
   */
  coverageFactor: number;
};

/**
 * Bemessung der Solarinsel.
 *
 * Rechenweg:
 *   Ertrag_je_1000_Wp = Ertrag_kWh/kWp/Tag · 1000 Wh/kWh · (1 − Abschlag)
 *   P_erf = Bedarf_Wh / Ertrag_je_1000_Wp · 1000 Wp · Ladezeit-Aufschlag
 *
 * @throws RangeError bei ungültigen Eingaben (Rule M).
 */
export function sizeSolarArray(input: SolarSizingInput): SolarSizingResult {
  const {
    dailyEnergyWh,
    yieldKwhPerKwpDay = DEFAULT_YIELD_KWH_PER_KWP_DAY,
    systemVoltageV,
    panelWatts = 100,
    winterDesign = false,
    deratePercent = 0,
    mpptEfficiency = DEFAULT_MPPT_EFFICIENCY,
  } = input;

  assertPositive('Tagesbedarf', dailyEnergyWh);
  assertPositive('Spezifischer Ertrag', yieldKwhPerKwpDay);
  assertPositive('Systemspannung', systemVoltageV);
  assertPositive('Modulleistung', panelWatts);
  if (!(deratePercent >= 0 && deratePercent <= 70)) {
    throw new RangeError(`Abschlag muss zwischen 0 und 70 % liegen, war ${deratePercent}`);
  }
  if (!Number.isFinite(mpptEfficiency) || mpptEfficiency <= 0 || mpptEfficiency > 1) {
    throw new RangeError(`MPPT-Wirkungsgrad muss zwischen 0 und 1 liegen, war ${mpptEfficiency}`);
  }

  const seasonFactor = winterDesign ? VDE_SOLAR_WINTER_REDUCTION : 1;
  const effectiveYieldKwhPerKwpDay = yieldKwhPerKwpDay * seasonFactor * (1 - deratePercent / 100);
  if (effectiveYieldKwhPerKwpDay <= 0) {
    throw new RangeError('Der angesetzte Ertrag ist nach Abschlag 0 — Auslegung unmöglich');
  }

  // Ertrag je 1000 Wp und Tag in Wh, danach der Ladezeit-Aufschlag des Modells.
  const yieldWhPerKwpDay = effectiveYieldKwhPerKwpDay * 1000;
  const requiredPeakWatts =
    (dailyEnergyWh / yieldWhPerKwpDay) * KWP_REFERENCE_WATTS * VDE_CHARGE_DERATING_FACTOR;

  const panelCount = Math.max(1, Math.ceil(requiredPeakWatts / panelWatts));
  const recommendedPeakWatts = panelCount * panelWatts;

  // Batterieseitiger MPPT-Ladestrom: I_bat = (P_PV · η_MPPT) / U_bat.
  // Die nominale Batteriespannung skaliert mit der Systemspannung (12,8 V bei
  // 12 V, 25,6 V bei 24 V, 51,2 V bei 48 V); `effectiveMppVoltageV` bleibt für
  // Abwärtskompatibilität erhalten.
  const effectiveMppVoltageV = VDE_SOLAR_VMP_VOLTAGE * (systemVoltageV / 12);
  const effectiveChargeVoltageV = DEFAULT_SYSTEM_VOLTAGE * (systemVoltageV / 12);
  const expectedChargeCurrentA = (recommendedPeakWatts * mpptEfficiency) / effectiveChargeVoltageV;

  const expectedYieldWh = (recommendedPeakWatts / KWP_REFERENCE_WATTS) * yieldWhPerKwpDay;

  return {
    dailyEnergyWh,
    effectiveYieldKwhPerKwpDay,
    seasonFactor,
    requiredPeakWatts,
    recommendedPeakWatts,
    panelCount,
    panelWatts,
    systemVoltageV,
    effectiveMppVoltageV,
    effectiveChargeVoltageV,
    expectedChargeCurrentA,
    // Deckung gegen den Design-Bedarf (inkl. 1,15 Ladezeit-Aufschlag), damit
    // die Anzeige nicht mehr Deckung suggeriert, als die Empfehlung liefert.
    coverageFactor: expectedYieldWh / (dailyEnergyWh * VDE_CHARGE_DERATING_FACTOR),
  };
}

function assertPositive(label: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} muss eine positive Zahl sein, war ${value}`);
  }
}
