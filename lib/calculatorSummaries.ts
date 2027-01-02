/**
 * lib/calculatorSummaries.ts — Statische Standard-Referenzrechnungen für die
 * eingebetteten Rechner (`components/rechner/CalculatorRenderer.tsx`).
 *
 * Warum hier und nicht in der UI-Komponente (ARCHITECTURE-RULES Rule A / D):
 *   - Alle Rechenwerte stammen unmittelbar aus den bestehenden Modulen unter
 *     `lib/` (`sizeCable`, `voltageDropFor`, `sizeBattery`, `sizeSolarArray`,
 *     `sizeInverter`) — keine doppelten Formeln in der Anzeige.
 *   - Im statischen HTML-Export (`out/`) liefern diese Zusammenfassungen
 *     Eingaben, Formel und Referenzwerte bereits vor der Client-Hydration,
 *     ohne dass die interaktiven Rechner-Bundles in den Erstaufbau rutschen.
 */

import { sizeBattery } from './batterySizing';
import { sizeCable, voltageDropFor } from './cableSizing';
import { VOLTAGE_DROP_PCT_PLAN_LIMIT } from './electrical';
import { sizeInverter } from './inverterSizing';
import {
  calculateLadeboosterSizing,
  LADEBOOSTER_CV_PHASE_FACTOR,
  LADEBOOSTER_DEFAULTS,
} from './ladeboosterSizing';
import { COPPER_CONDUCTIVITY_70C_MS_PER_MM2, COPPER_OPERATING_TEMPERATURE_C } from './materials';
import type { CalculatorId } from './seo/types';
import { DEFAULT_MPPT_EFFICIENCY, DEFAULT_YIELD_KWH_PER_KWP_DAY, sizeSolarArray } from './solarSizing';
import { VDE_BATTERY_DOD, VDE_CHARGE_DERATING_FACTOR } from './vde-standards';

export interface SummaryPair {
  readonly label: string;
  readonly value: string;
}

export interface CalculatorSummary {
  readonly id: CalculatorId;
  readonly title: string;
  readonly subtitle: string;
  readonly formula: string;
  readonly formulaNote: string;
  readonly defaultInputs: readonly SummaryPair[];
  readonly referenceOutputs: readonly SummaryPair[];
}

/** Deterministische deutsche Zahlenformatierung (identisch in SSR und Browser). */
function formatDe(value: number, digits: number): string {
  const fixed = value.toFixed(digits);
  const [intPart = '0', decPart] = fixed.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return decPart !== undefined ? `${grouped},${decPart}` : grouped;
}

function buildKabelquerschnittSummary(): CalculatorSummary {
  const currentA = 10;
  const lengthM = 5;
  const systemVoltageV = 12;
  const sizing = sizeCable(currentA, lengthM, systemVoltageV);

  return {
    id: 'kabelquerschnitt',
    title: 'Kabelquerschnitt-Rechner (12 V / 24 V / 48 V)',
    subtitle:
      'Referenzbeispiel mit Standardannahmen nach DIN VDE 0298-4 (Derating 0,7) und 3 % Spannungsfall.',
    formula: `A = (2 · L · I) / (κ · ΔU)  mit κ ≈ ${formatDe(COPPER_CONDUCTIVITY_70C_MS_PER_MM2, 2)} m/(Ω·mm²) (${COPPER_OPERATING_TEMPERATURE_C} °C), ΔU ≤ ${VOLTAGE_DROP_PCT_PLAN_LIMIT} %`,
    formulaNote:
      'Der Faktor 2 berücksichtigt Hin- und Rückleitung; die Empfehlung wählt die strengere Grenze aus Spannungsfall und Strombelastbarkeit.',
    defaultInputs: [
      { label: 'Betriebsstrom I', value: `${formatDe(currentA, 0)} A` },
      { label: 'Einfache Leitungslänge L', value: `${formatDe(lengthM, 0)} m` },
      { label: 'Systemspannung U', value: `${systemVoltageV} V` },
    ],
    referenceOutputs: [
      { label: 'Empfohlener Querschnitt', value: `${formatDe(sizing.crossSectionMm2, 1)} mm²` },
      {
        label: 'Spannungsfall ΔU',
        value: `${formatDe(sizing.voltageDropV, 2)} V (${formatDe(sizing.voltageDropPercent, 2)} %)`,
      },
      {
        label: 'Empfohlene Sicherung',
        value: sizing.fuseA !== null ? `${sizing.fuseA} A` : 'Normreihe überschritten',
      },
    ],
  };
}

function buildSpannungsabfallSummary(): CalculatorSummary {
  const currentA = 10;
  const lengthM = 5;
  const crossSectionMm2 = 2.5;
  const systemVoltageV = 12;
  const result = voltageDropFor(currentA, lengthM, crossSectionMm2, systemVoltageV);

  return {
    id: 'spannungsabfall',
    title: 'Spannungsabfall-Rechner (12 V / 24 V / 48 V)',
    subtitle: 'Referenzrechnung für eine bestehende Kupferleitung (Hin- und Rückweg über Faktor 2).',
    formula: `ΔU = (2 · L · I) / (κ · A)  mit κ ≈ ${formatDe(COPPER_CONDUCTIVITY_70C_MS_PER_MM2, 2)} m/(Ω·mm²) (${COPPER_OPERATING_TEMPERATURE_C} °C)`,
    formulaNote: `Planungsgrenze im 12-V-Bordnetz: ${VOLTAGE_DROP_PCT_PLAN_LIMIT} % (${formatDe((systemVoltageV * VOLTAGE_DROP_PCT_PLAN_LIMIT) / 100, 2)} V).`,
    defaultInputs: [
      { label: 'Betriebsstrom I', value: `${formatDe(currentA, 0)} A` },
      { label: 'Einfache Leitungslänge L', value: `${formatDe(lengthM, 0)} m` },
      { label: 'Leitungsquerschnitt A', value: `${formatDe(crossSectionMm2, 1)} mm²` },
      { label: 'Systemspannung U', value: `${systemVoltageV} V` },
    ],
    referenceOutputs: [
      { label: 'Spannungsabfall ΔU', value: `${formatDe(result.dropV, 2)} V` },
      { label: 'Anteil an Nennspannung', value: `${formatDe(result.dropPercent, 2)} %` },
      { label: 'Zulässige Grenze (3 %)', value: `${formatDe(result.allowedDropV, 2)} V` },
      {
        label: 'Empfohlener Querschnitt',
        value:
          result.recommendedCrossSectionMm2 !== null
            ? `${formatDe(result.recommendedCrossSectionMm2, 1)} mm²`
            : 'Normreihe überschritten',
      },
    ],
  };
}

function buildBatteriekapazitaetSummary(): CalculatorSummary {
  const dailyEnergyWh = 1000;
  const autonomyDays = 2;
  const systemVoltageV = 12;
  const chemistry = 'LiFePO4' as const;
  const result = sizeBattery({
    dailyEnergyWh,
    autonomyDays,
    systemVoltageV,
    chemistry,
    reservePercent: 0,
  });

  const lifepo4DodPct = Math.round(result.dodFraction * 100);
  const agmDodPct = Math.round((VDE_BATTERY_DOD.AGM ?? 0.5) * 100);

  return {
    id: 'batteriekapazitaet',
    title: 'Batteriekapazität-Rechner (LiFePO4, AGM, Gel, Blei)',
    subtitle: 'Referenzbemessung aus Tagesverbrauch, Autarkietagen und zulässiger Entladetiefe (DoD).',
    formula: 'C_erf = (E_Tag · Tage) / (U · DoD) · (1 + Reserve)',
    formulaNote: `LiFePO4-Entladetiefe im Modell: ${lifepo4DodPct} % (AGM/Gel/Blei: ${agmDodPct} %).`,
    defaultInputs: [
      { label: 'Tagesbedarf', value: `${formatDe(dailyEnergyWh, 0)} Wh/Tag` },
      { label: 'Autarkietage', value: `${formatDe(autonomyDays, 0)} Tage` },
      { label: 'Systemspannung / Chemie', value: `${systemVoltageV} V · ${chemistry}` },
    ],
    referenceOutputs: [
      { label: 'Empfohlene Nennkapazität', value: `${formatDe(result.recommendedNominalAh, 0)} Ah` },
      { label: 'Nutzbare Energie', value: `${formatDe(result.requiredUsableWh, 0)} Wh` },
      { label: 'Ladestrom (5-h-Fenster)', value: `${formatDe(result.chargeCurrentA, 1)} A` },
    ],
  };
}

function buildSolaranlageSummary(): CalculatorSummary {
  const dailyEnergyWh = 1000;
  const systemVoltageV = 12;
  const panelWatts = 100;
  const result = sizeSolarArray({
    dailyEnergyWh,
    yieldKwhPerKwpDay: DEFAULT_YIELD_KWH_PER_KWP_DAY,
    systemVoltageV,
    panelWatts,
    winterDesign: false,
    deratePercent: 0,
  });

  return {
    id: 'solaranlage',
    title: 'Solaranlage-Rechner (Wp & Modulanzahl)',
    subtitle: 'Referenzauslegung für mitteleuropäischen Sommerertrag mit Ladezeit-Aufschlag.',
    formula: `P_erf = (E_Tag / (Ertrag_kWh/kWp/Tag · η_MPPT)) · ${formatDe(VDE_CHARGE_DERATING_FACTOR, 2)}`,
    formulaNote: `Flachdach-Referenz Mitteleuropa: ${formatDe(DEFAULT_YIELD_KWH_PER_KWP_DAY, 2)} kWh/kWp/Tag im Juni, 0,63 kWh/kWp/Tag (15 %) im Dezember (5 Reiseregionen, 12 Monate), MPPT-Wirkungsgrad η_MPPT = ${Math.round(DEFAULT_MPPT_EFFICIENCY * 100)} %.`,
    defaultInputs: [
      { label: 'Tagesbedarf', value: `${formatDe(dailyEnergyWh, 0)} Wh/Tag` },
      { label: 'Spezifischer Ertrag', value: `${formatDe(DEFAULT_YIELD_KWH_PER_KWP_DAY, 1)} kWh/kWp/Tag` },
      { label: 'Systemspannung / Modul', value: `${systemVoltageV} V · ${panelWatts} Wp` },
    ],
    referenceOutputs: [
      {
        label: 'Empfohlene Modulleistung',
        value: `${formatDe(result.recommendedPeakWatts, 0)} Wp (${result.panelCount} × ${panelWatts} Wp)`,
      },
      { label: 'Rechnerischer Bedarf', value: `${formatDe(result.requiredPeakWatts, 0)} Wp` },
      {
        label: `Erwarteter MPPT-Ladestrom (${formatDe(result.effectiveChargeVoltageV, 1)} V)`,
        value: `${formatDe(result.expectedChargeCurrentA, 1)} A`,
      },
    ],
  };
}

function buildWechselrichterSummary(): CalculatorSummary {
  const systemVoltageV = 12;
  const result = sizeInverter({
    loads: [
      { watts: 120, loadCategory: 'compressor' },
      { watts: 100, loadCategory: 'electronics' },
    ],
    systemVoltageV,
  });

  return {
    id: 'wechselrichter',
    title: 'Wechselrichter-Rechner (Dauerleistung & Anlaufspitze)',
    subtitle: 'Referenzbeispiel mit Kompressor-Kühlschrank (120 W, 5×) und Laptop-Netzteil (100 W, 1,25×).',
    formula: 'P_peak = P_dauer + max(P_i · (k_i − 1))  |  I_DC = P_dauer / (U_min · η)',
    formulaNote: `Berechnung bei Entladeschlussspannung U_min = ${formatDe(result.floorVoltageV, 2)} V und Wirkungsgrad η = ${Math.round(result.efficiency * 100)} %.`,
    defaultInputs: [
      { label: 'Kompressor-Kühlschrank', value: '120 W (Anlauf 5×)' },
      { label: 'Laptop-Netzteil', value: '100 W (Anlauf 1,25×)' },
      { label: 'Systemspannung', value: `${systemVoltageV} V` },
    ],
    referenceOutputs: [
      { label: 'Dauerleistung', value: `${formatDe(result.continuousWatts, 0)} W` },
      { label: 'Anlaufspitze (Peak)', value: `${formatDe(result.peakSurgeWatts, 0)} W` },
      { label: 'DC-Dauerstrom', value: `${formatDe(result.dcInputAmps, 1)} A` },
    ],
  };
}

function buildLadeboosterSummary(): CalculatorSummary {
  const result = calculateLadeboosterSizing(LADEBOOSTER_DEFAULTS);
  const chemistryLabel = LADEBOOSTER_DEFAULTS.chemistry === 'lifepo4' ? 'LiFePO4' : 'AGM / Gel / Blei';

  return {
    id: 'ladebooster',
    title: 'Ladebooster-Rechner (Ladestrom & Lichtmaschinenlast)',
    subtitle:
      'Referenz-Faustregel für 330 Ah LiFePO4, 5 h Fahrzeit und 180-A-Lichtmaschine (90 % Wirkungsgrad, 20 A Fahrzeuglast).',
    formula: `I_ziel = (C_Ah / t_h) · ${formatDe(LADEBOOSTER_CV_PHASE_FACTOR, 1)}  |  I_lima = I_booster / 0,9 + 20 A`,
    formulaNote:
      '20 % Zuschlag für die Konstantspannungsphase (CV); C-Fenster 0,3–0,5 C (LiFePO4) bzw. 0,2–0,3 C (Blei).',
    defaultInputs: [
      {
        label: 'Batteriekapazität',
        value: `${formatDe(LADEBOOSTER_DEFAULTS.batteryAh, 0)} Ah (${chemistryLabel})`,
      },
      { label: 'Gewünschte Fahrzeit', value: `${formatDe(LADEBOOSTER_DEFAULTS.driveHours, 0)} h` },
      { label: 'Lichtmaschine', value: `${formatDe(LADEBOOSTER_DEFAULTS.alternatorA, 0)} A` },
    ],
    referenceOutputs: [
      { label: 'Geräteklasse', value: result.deviceClass },
      {
        label: 'Bedarf für deine Fahrzeit',
        value: `${formatDe(result.targetCurrentA, 0)} A · ${formatDe(result.cRate, 2)} C`,
      },
      {
        label: 'Lichtmaschinenlast',
        value: `${formatDe(result.totalAlternatorLoadA, 0)} A · ${formatDe(result.alternatorUtilizationPercent, 0)} %`,
      },
    ],
  };
}

const SUMMARIES: Readonly<Record<CalculatorId, CalculatorSummary>> = {
  kabelquerschnitt: buildKabelquerschnittSummary(),
  spannungsabfall: buildSpannungsabfallSummary(),
  batteriekapazitaet: buildBatteriekapazitaetSummary(),
  solaranlage: buildSolaranlageSummary(),
  wechselrichter: buildWechselrichterSummary(),
  ladebooster: buildLadeboosterSummary(),
};

/** Liefert die statische Referenzrechnung für einen eingebetteten Rechner. */
export function getCalculatorSummary(calculator: CalculatorId): CalculatorSummary {
  return SUMMARIES[calculator];
}
