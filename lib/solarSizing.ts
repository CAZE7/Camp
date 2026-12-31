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
 *   - Regionale 12-Monats-Flachdachkurven → `lib/solarIrradiance.ts`
 *     (Mitteleuropa Juni 4,20 kWh/kWp/Tag, Dezember 0,63 kWh/kWp/Tag = 15 %)
 *   - Ladezeit-Aufschlag (CC/CV, Wärme)   → `VDE_CHARGE_DERATING_FACTOR`
 *   - MPP-Spannung 18 V je 12-V-Modul     → `VDE_SOLAR_VMP_VOLTAGE`
 *   - Batterieseitige Nennspannung 12,8 V → `DEFAULT_SYSTEM_VOLTAGE`
 *   - MPPT-Reglerwirkungsgrad 95 %        → `DEFAULT_MPPT_EFFICIENCY`
 */

import { DEFAULT_MPPT_EFFICIENCY } from './domain/solarDefaults';
import {
  DEFAULT_SOLAR_REGION_ID,
  DEFAULT_SUMMER_MONTH,
  DEFAULT_WINTER_MONTH,
  getMonthlyFlatRoofYield,
  getSolarRegion,
  MONTH_INITIALS_DE,
  MONTH_LABELS_DE,
  MONTH_SHORT_LABELS_DE,
  REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY,
  SOLAR_MONTHS,
  type SolarMonth,
  type SolarRegionId,
} from './solarIrradiance';
import { DEFAULT_SYSTEM_VOLTAGE, VDE_CHARGE_DERATING_FACTOR, VDE_SOLAR_VMP_VOLTAGE } from './vde-standards';

export { DEFAULT_MPPT_EFFICIENCY };

/**
 * Spezifischer Sommer-Referenzertrag für Flachdach in Mitteleuropa (Juni)
 * in kWh je kWp und Tag — identisch zum 12V-Planer (`lib/solarIrradiance.ts`).
 */
export const DEFAULT_YIELD_KWH_PER_KWP_DAY = REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY;

/** Bezugsleistung, auf die der spezifische Ertrag normiert ist. */
export const KWP_REFERENCE_WATTS = 1000;

export type SolarSizingInput = {
  /** Täglicher Energiebedarf in Wattstunden. */
  dailyEnergyWh: number;
  /**
   * Optionaler manueller Tagesertrag in kWh je kWp und Tag.
   * Überschreibt die regionale Monatskurve vollständig (`isManualYield = true`).
   */
  yieldKwhPerKwpDay?: number;
  /** Europäische Reiseregion (Standard: `'central_europe'`). */
  regionId?: SolarRegionId;
  /** Zielmonat 1–12 (Standard: 12 bei `winterDesign: true`, sonst 6 = Juni). */
  month?: SolarMonth;
  /** Systemspannung in Volt (12, 24 oder 48). */
  systemVoltageV: number;
  /** Modulleistung eines Panels in Watt peak. */
  panelWatts?: number;
  /**
   * Legacy-Schalter für Abwärtskompatibilität: `true` wählt Dezember (Monat 12)
   * der gewählten Region (Standard Mitteleuropa = 0,63 kWh/kWp/Tag), sofern
   * weder `month` noch ein manueller `yieldKwhPerKwpDay` gesetzt sind.
   */
  winterDesign?: boolean;
  /** Verschattungs- oder Ausrichtungsabschlag in Prozent (0…70). */
  deratePercent?: number;
  /** MPPT-Wirkungsgrad als Bruch (0 < η ≤ 1, Standard: `DEFAULT_MPPT_EFFICIENCY` = 0,95). */
  mpptEfficiency?: number;
};

export type SolarMonthlyCoverage = {
  month: SolarMonth;
  monthLabel: string;
  monthShortLabel: string;
  monthInitial: string;
  /** Regionaler Flachdach-Grundertrag (kWh/kWp/Tag) vor Verschattungsabschlag. */
  baseYieldKwhPerKwpDay: number;
  /** Effektiver Tagesertrag (kWh/kWp/Tag) nach Verschattungsabschlag. */
  effectiveYieldKwhPerKwpDay: number;
  /** Erwarteter Tagesertrag der empfohlenen Modulleistung in Wh. */
  expectedDailyYieldWh: number;
  /** Deckungsfaktor gegen den Design-Bedarf (`dailyEnergyWh * 1,15`). */
  coverageFactor: number;
  /** true, wenn der empfohlene Generator den Design-Bedarf im Monat voll deckt. */
  isSelfSustaining: boolean;
  /** true, wenn dieser Monat den manuellen Ertrag statt der regionalen Flachdachkurve nutzt. */
  isManualOverride: boolean;
};

export type SolarSizingResult = {
  /** Tagesbedarf in Wh, mit dem gerechnet wurde. */
  dailyEnergyWh: number;
  /** Aktive europäische Reiseregion. */
  regionId: SolarRegionId;
  /** Deutscher Name der aktiven Region. */
  regionLabel: string;
  /** Breitengrad-Angabe der aktiven Region (z. B. „48°N“). */
  regionLatitudeLabel: string;
  /** Aktiver Zielmonat (1–12). */
  month: SolarMonth;
  /** Deutscher Monatsname (z. B. „Dezember“). */
  monthLabel: string;
  /** true, wenn der Ertrag manuell überschrieben wurde. */
  isManualYield: boolean;
  /** Angesetzter spezifischer Ertrag (kWh/kWp/Tag) nach Abschlag. */
  effectiveYieldKwhPerKwpDay: number;
  /**
   * Relativer Ertragsfaktor bezogen auf den Mitteleuropa-Sommerreferenzwert
   * (4,20 kWh/kWp/Tag; Mitteleuropa Dezember = 0,15).
   */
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
   * Ladezeit-Aufschlag (1,15).
   */
  coverageFactor: number;
  /** 12-Monats-Deckungsübersicht (Jan–Dez) der empfohlenen Modulleistung in der aktiven Region. */
  monthlyCoverage: readonly SolarMonthlyCoverage[];
};

/**
 * Bemessung der Solarinsel auf Basis der regionalen Flachdach-Monatskurven
 * oder eines expliziten manuellen Ertragswerts.
 *
 * Rechenweg:
 *   Ertrag_je_1000_Wp = Ertrag_kWh/kWp/Tag · 1000 Wh/kWh · (1 − Abschlag) · η_MPPT
 *   P_erf = Bedarf_Wh / Ertrag_je_1000_Wp · 1000 Wp · Ladezeit-Aufschlag
 *
 * @throws RangeError bei ungültigen Eingaben (Rule M).
 */
export function sizeSolarArray(input: SolarSizingInput): SolarSizingResult {
  const {
    dailyEnergyWh,
    yieldKwhPerKwpDay,
    regionId = DEFAULT_SOLAR_REGION_ID,
    month,
    systemVoltageV,
    panelWatts = 100,
    winterDesign = false,
    deratePercent = 0,
    mpptEfficiency = DEFAULT_MPPT_EFFICIENCY,
  } = input;

  const resolvedRegion = getSolarRegion(regionId);
  const resolvedMonth: SolarMonth = month ?? (winterDesign ? DEFAULT_WINTER_MONTH : DEFAULT_SUMMER_MONTH);
  const isManualYield = yieldKwhPerKwpDay !== undefined;
  const baseYieldKwhPerKwpDay = isManualYield
    ? yieldKwhPerKwpDay
    : getMonthlyFlatRoofYield(resolvedRegion.id, resolvedMonth);

  assertPositive('Tagesbedarf', dailyEnergyWh);
  assertPositive('Spezifischer Ertrag', baseYieldKwhPerKwpDay);
  assertPositive('Systemspannung', systemVoltageV);
  assertPositive('Modulleistung', panelWatts);
  if (!(deratePercent >= 0 && deratePercent <= 70)) {
    throw new RangeError(`Abschlag muss zwischen 0 und 70 % liegen, war ${deratePercent}`);
  }
  if (!Number.isFinite(mpptEfficiency) || mpptEfficiency <= 0 || mpptEfficiency > 1) {
    throw new RangeError(`MPPT-Wirkungsgrad muss zwischen 0 und 1 liegen, war ${mpptEfficiency}`);
  }

  const derateFactor = 1 - deratePercent / 100;
  const seasonFactor = baseYieldKwhPerKwpDay / REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY;
  const effectiveYieldKwhPerKwpDay = baseYieldKwhPerKwpDay * derateFactor;
  if (effectiveYieldKwhPerKwpDay <= 0) {
    throw new RangeError('Der angesetzte Ertrag ist nach Abschlag 0 — Auslegung unmöglich');
  }

  // Batterieseitiger Ertrag je 1000 Wp und Tag in Wh (inkl. MPPT-Wirkungsgrad),
  // danach der Ladezeit-Aufschlag des Modells.
  const yieldWhPerKwpDay = effectiveYieldKwhPerKwpDay * 1000 * mpptEfficiency;
  const requiredPeakWatts =
    (dailyEnergyWh / yieldWhPerKwpDay) * KWP_REFERENCE_WATTS * VDE_CHARGE_DERATING_FACTOR;

  const panelCount = Math.max(1, Math.ceil(requiredPeakWatts / panelWatts));
  const recommendedPeakWatts = panelCount * panelWatts;

  // Batterieseitiger MPPT-Ladestrom: I_bat = (P_PV · η_MPPT) / U_bat.
  const effectiveMppVoltageV = VDE_SOLAR_VMP_VOLTAGE * (systemVoltageV / 12);
  const effectiveChargeVoltageV = DEFAULT_SYSTEM_VOLTAGE * (systemVoltageV / 12);
  const expectedChargeCurrentA = (recommendedPeakWatts * mpptEfficiency) / effectiveChargeVoltageV;

  const designDemandWh = dailyEnergyWh * VDE_CHARGE_DERATING_FACTOR;
  const expectedYieldWh = (recommendedPeakWatts / KWP_REFERENCE_WATTS) * yieldWhPerKwpDay;

  const monthlyCoverage: SolarMonthlyCoverage[] = SOLAR_MONTHS.map((m) => {
    const isManualOverride = isManualYield && m === resolvedMonth;
    const mBaseYield = isManualOverride
      ? baseYieldKwhPerKwpDay
      : getMonthlyFlatRoofYield(resolvedRegion.id, m);
    const mEffectiveYield = mBaseYield * derateFactor;
    const mExpectedWh =
      (recommendedPeakWatts / KWP_REFERENCE_WATTS) * mEffectiveYield * 1000 * mpptEfficiency;
    const mCoverageFactor = mExpectedWh / designDemandWh;
    return {
      month: m,
      monthLabel: MONTH_LABELS_DE[m],
      monthShortLabel: MONTH_SHORT_LABELS_DE[m],
      monthInitial: MONTH_INITIALS_DE[m],
      baseYieldKwhPerKwpDay: mBaseYield,
      effectiveYieldKwhPerKwpDay: mEffectiveYield,
      expectedDailyYieldWh: mExpectedWh,
      coverageFactor: mCoverageFactor,
      isSelfSustaining: mCoverageFactor >= 1 - 1e-9,
      isManualOverride,
    };
  });

  return {
    dailyEnergyWh,
    regionId: resolvedRegion.id,
    regionLabel: resolvedRegion.label,
    regionLatitudeLabel: resolvedRegion.latitudeLabel,
    month: resolvedMonth,
    monthLabel: MONTH_LABELS_DE[resolvedMonth],
    isManualYield,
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
    coverageFactor: expectedYieldWh / designDemandWh,
    monthlyCoverage,
  };
}

function assertPositive(label: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} muss eine positive Zahl sein, war ${value}`);
  }
}
