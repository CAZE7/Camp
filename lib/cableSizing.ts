/**
 * lib/cableSizing.ts — Leitungsbemessung für den öffentlichen Rechner.
 *
 * Warum ein eigenes Modul: Die Einzelschritte der Dimensionierung liegen
 * bereits in `lib/electrical.ts` (Normreihe, Derating, Sicherungsgrenze) und
 * `lib/units.ts` (Physik, geprüfte Einheiten). Der Rechner braucht aber eine
 * Antwort auf die Frage „welche Leitung soll ich verlegen, und wie sichere
 * ich sie ab?" — inklusive der Fälle, in denen die Normreihe nicht mehr
 * ausreicht. Diese Verdichtung ist Domänenlogik und gehört deshalb hierher,
 * nicht in die Anzeige (ARCHITECTURE-RULES Rule D).
 *
 * Zwei Eigenschaften sind bewusst:
 *   1. Es gibt keinen stillen Ersatzwert. Ungültige Eingaben werfen
 *      (`RangeError`) — die Anzeige entscheidet sichtbar, was sie damit tut
 *      (Rule M).
 *   2. Die Empfehlung ist immer eine Normgröße aus `VDE_SIZES`. Reicht selbst
 *      `MAX_STANDARD_CROSS_SECTION_MM2` (185 mm²) nicht (Spannungsfall oder Strom),
 *      meldet das Ergebnis `exceedsStandardRange` — es wird NICHT auf einen
 *      ungeprüften Wert gerundet und auch keine Sicherung dafür ausgewiesen.
 */

import {
  VOLTAGE_DROP_PCT_CRITICAL,
  VOLTAGE_DROP_PCT_PLAN_LIMIT,
  DERATE_FACTOR,
  MAX_MODELED_AMPACITY_A,
  VDE_AMPACITY,
  VDE_SIZES,
  calculateMaxFuse,
  designAmpacity,
  isFuseFeasible,
  selectFuseSize,
  thermalCrossSectionFor,
} from './electrical';
import { COPPER_CONDUCTIVITY_70C_MS_PER_MM2 } from './materials';
import { amps, crossSectionForVoltageDrop, dropPercent, meters, mm2, volts, voltageDrop } from './units';

/** Nennspannung des 12-V-Bordnetzes (Standard für bestehende Aufrufer und Tabellen). */
export const DC_NOMINAL_VOLTAGE_V = 12;

/** Unterstützte DC-Systemspannungen für die öffentlichen Rechner. */
export const SYSTEM_VOLTAGES = [12, 24, 48] as const;

/**
 * Zulässiger Spannungsfall der Dimensionierung in Volt bei gegebener
 * Systemspannung — abgeleitet aus `VOLTAGE_DROP_PCT_PLAN_LIMIT` (3 %):
 * 0,36 V bei 12 V, 0,72 V bei 24 V, 1,44 V bei 48 V.
 */
export function allowedVoltageDropFor(systemVoltageV: number = DC_NOMINAL_VOLTAGE_V): number {
  requirePositive(systemVoltageV, 'Systemspannung');
  return (systemVoltageV * VOLTAGE_DROP_PCT_PLAN_LIMIT) / 100;
}

/** Kleinste und größte Normgröße der Reihe nach DIN VDE 0298-4 (Modell). */
export const MIN_STANDARD_CROSS_SECTION_MM2: number = (() => {
  const first = VDE_SIZES[0];
  if (first === undefined) throw new Error('VDE_SIZES ist leer — kleinste Normgröße nicht bestimmbar');
  return first;
})();

/** Größte Normgröße, die das Modell kennt (`VDE_SIZES`-Ende, derzeit 185 mm²). */
export const MAX_STANDARD_CROSS_SECTION_MM2: number = (() => {
  const last = VDE_SIZES[VDE_SIZES.length - 1];
  if (last === undefined) throw new Error('VDE_SIZES ist leer — größte Normgröße nicht bestimmbar');
  return last;
})();

/** Welches Kriterium die Empfehlung bestimmt hat. */
export type SizingCriterion = 'voltageDrop' | 'ampacity' | 'standardMinimum';

export type CableSizing = {
  /** Empfohlener Querschnitt als Normgröße in mm². */
  crossSectionMm2: number;
  /** Ungerundeter Querschnitt, den Spannungsfall bzw. Strom fordern (mm²). */
  requiredCrossSectionMm2: number;
  /** Spannungsfall der empfohlenen Leitung in Volt. */
  voltageDropV: number;
  /** Spannungsfall der empfohlenen Leitung in Prozent der Nennspannung. */
  voltageDropPercent: number;
  /** Systemspannung, auf die dimensioniert wurde (V). */
  systemVoltageV: number;
  /** Zulässiger Spannungsfall der 3-%-Planungsgrenze in Volt. */
  allowedVoltageDropV: number;
  /** Nächstgrößere Sicherung, die Strom und Kabelgrenze erfüllt (A); null außerhalb der Normreihe. */
  fuseA: number | null;
  /** Größte Sicherung, die der empfohlene Querschnitt zulässt (A); null außerhalb der Normreihe. */
  maxFuseA: number | null;
  /** Bestimmendes Kriterium: Spannungsfall, Strombelastbarkeit oder Norm-Minimum. */
  criterion: SizingCriterion;
  /** true = selbst `MAX_STANDARD_CROSS_SECTION_MM2` (185 mm²) erfüllt die Forderung nicht (Leitung teilen / 24 V prüfen). */
  exceedsStandardRange: boolean;
  /**
   * true = der Strom liegt oberhalb der hinterlegten Belastbarkeitstabelle
   * (Modellgrenze 185 mm² / 205,8 A). Dann gibt es KEINE Querschnitts- oder
   * Sicherungsempfehlung — die Anzeige muss das sagen, statt 185 mm² als
   * scheinbar gültige Antwort zu präsentieren.
   */
  beyondModeledRange: boolean;
  /** true = der Spannungsfall allein fordert mehr als `MAX_STANDARD_CROSS_SECTION_MM2` (dann ist die Drop-Meldung präziser). */
  voltageDropRequiresBeyondStandard: boolean;
  /** Größter Strom, den die Tabelle im Design (× Derating) noch trägt. */
  maximumModeledCurrentA: number;
};

/**
 * Prüft eine Eingabe auf „endlich und positiv" (Rule M).
 *
 * Die Einheitenkonstruktoren in `lib/units.ts` sichern den Typ, nicht den
 * Wertebereich: `meters(0)` ist ein gültiger Wert des Typs `Meters`, aber
 * keine sinnvolle Leitung. Ohne diese Prüfung entstünde aus einer Länge von
 * null ein Strom von unendlich — eine stille Ersatzantwort statt eines
 * Fehlers.
 */
function requirePositive(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} muss eine positive Zahl sein, war ${value}`);
  }
}

/**
 * Bemessung einer 12-V-Leitung.

 * Der Spannungsfall-Term wird mit `crossSectionForVoltageDrop` unabhängig
 * nachgerechnet, obwohl `calculateCrossSection` ihn intern enthält. Grund:
 * Nur so ist erkennbar, ob die Normreihe überhaupt ausreicht — die
 * Querschnittsempfehlung selbst deckelt bei der größten Normgröße und würde
 * einen Überlauf sonst als scheinbar gültige 185 mm² ausgeben.
 *
 * @throws RangeError wenn Strom oder Länge keine gültigen Größen sind
 *   (NaN, unendlich oder negativ — `lib/units.ts` prüft die Einheiten).
 */
export function sizeCable(
  currentA: number,
  lengthM: number,
  systemVoltageV: number = DC_NOMINAL_VOLTAGE_V
): CableSizing {
  requirePositive(currentA, 'Strom');
  requirePositive(lengthM, 'Länge');
  requirePositive(systemVoltageV, 'Systemspannung');

  const current = amps(currentA);
  const length = meters(lengthM);
  const systemVoltage = volts(systemVoltageV);
  const allowedDropV = allowedVoltageDropFor(systemVoltageV);
  const allowedDrop = volts(allowedDropV);

  // Querschnitt, den der Spannungsfall fordert: A = I · 2L / (κ(70 °C) · ΔU).
  const dropArea = crossSectionForVoltageDrop(
    current,
    length,
    allowedDrop,
    COPPER_CONDUCTIVITY_70C_MS_PER_MM2
  );
  // Querschnitt, den die Strombelastbarkeit fordert (Tabellenwert mit Derating).
  // Die Modellgrenze ist ZWEIWERTIG (outside-model): Sie darf nicht als
  // "185 mm² genügt" gelesen werden. Der Modellrand wird deshalb um eine
  // Stufe überschritten (`MAX_STANDARD_CROSS_SECTION_MM2 + 1`), damit
  // `requiredCrossSectionMm2` den Überlauf sichtbar macht; der verbaute
  // Querschnitt bleibt bei `MAX_STANDARD_CROSS_SECTION_MM2` gedeckelt.
  const thermalBoundary = thermalCrossSectionFor(current);
  const beyondModeledRange = thermalBoundary.status === 'outside-model';
  const thermalArea = beyondModeledRange
    ? MAX_STANDARD_CROSS_SECTION_MM2 + 1
    : thermalBoundary.crossSectionMm2;

  const requiredCrossSectionMm2 = Math.max(MIN_STANDARD_CROSS_SECTION_MM2, dropArea, thermalArea);
  let exceedsStandardRange =
    beyondModeledRange || requiredCrossSectionMm2 > MAX_STANDARD_CROSS_SECTION_MM2 + 1e-9;

  let criterion: SizingCriterion =
    dropArea >= thermalArea && dropArea > MIN_STANDARD_CROSS_SECTION_MM2
      ? 'voltageDrop'
      : thermalArea > MIN_STANDARD_CROSS_SECTION_MM2
        ? 'ampacity'
        : 'standardMinimum';

  let crossSectionMm2 =
    VDE_SIZES.find((size) => size >= requiredCrossSectionMm2) ?? MAX_STANDARD_CROSS_SECTION_MM2;

  // Sicherungs-Koordination I_b ≤ I_n ≤ I_z: Reicht der gewählte Querschnitt
  // thermisch, aber keine Normsicherung erfüllt current ≤ I_n ≤ maxFuse
  // (Totzonen zwischen FUSE_MAP und designAmpacity), auf die kleinste
  // realisierbare Normstufe anheben — sonst ehrlich als Überlauf markieren.
  if (!exceedsStandardRange && !isFuseFeasible(current, crossSectionMm2)) {
    const feasibleSize = VDE_SIZES.find((size) => size > crossSectionMm2 && isFuseFeasible(current, size));
    if (feasibleSize !== undefined) {
      crossSectionMm2 = feasibleSize;
      criterion = 'ampacity';
    } else {
      exceedsStandardRange = true;
    }
  }

  const drop = voltageDrop(current, length, mm2(crossSectionMm2), COPPER_CONDUCTIVITY_70C_MS_PER_MM2);

  return {
    crossSectionMm2,
    requiredCrossSectionMm2,
    voltageDropV: drop,
    voltageDropPercent: dropPercent(drop, systemVoltage),
    systemVoltageV,
    allowedVoltageDropV: allowedDropV,
    fuseA: exceedsStandardRange ? null : selectFuseSize(current, crossSectionMm2),
    maxFuseA: exceedsStandardRange ? null : calculateMaxFuse(crossSectionMm2),
    criterion,
    exceedsStandardRange,
    beyondModeledRange,
    voltageDropRequiresBeyondStandard: dropArea > MAX_STANDARD_CROSS_SECTION_MM2 + 1e-9,
    maximumModeledCurrentA: MAX_MODELED_AMPACITY_A * DERATE_FACTOR,
  };
}

/** Bewertung eines Spannungsfalls gegenüber den Grenzen des Modells. */
export type VoltageDropVerdict = 'ziel' | 'planungsgrenze' | 'verstoss' | 'kritisch';

export type VoltageDropResult = {
  /** Querschnitt, für den gerechnet wurde (mm²). */
  crossSectionMm2: number;
  /** Spannungsfall über Hin- und Rückleitung in Volt. */
  dropV: number;
  /** Spannungsfall in Prozent der Systemspannung. */
  dropPercent: number;
  /** Systemspannung, gegen die bewertet wurde (V). */
  systemVoltageV: number;
  /** Zulässiger Spannungsfall der 3-%-Planungsgrenze in Volt. */
  allowedDropV: number;
  /** Einordnung gegen 1 / 3 / 4 % des Modells (`lib/electrical.ts`). */
  verdict: VoltageDropVerdict;
  /**
   * Querschnitt, den die 3-%-Grenze für Strom und Länge fordert (Normgröße).
   * `null`, wenn keine geprüfte Normgröße mehr ausreicht — insbesondere darf
   * dann nicht die größte Tabellenstufe als scheinbar gültige Empfehlung dienen.
   */
  recommendedCrossSectionMm2: number | null;
  /**
   * true = mit dem gewählten Querschnitt wird die 3-%-Planungsgrenze
   * überschritten. Mehr als 3 % ist ein Verstoß; Werte über
   * `VOLTAGE_DROP_PCT_CRITICAL` (4 %) werden als kritisch eingeordnet
   * (Rule M: keine stille Empfehlung).
   */
  exceedsPlanLimit: boolean;
  /** true = der Strom liegt oberhalb der Belastbarkeitstabelle; keine Querschnittsempfehlung. */
  beyondModeledRange: boolean;
  /** true = die Normreihe oder die Belastbarkeitstabelle endet vor einer gültigen Empfehlung. */
  exceedsStandardRange: boolean;
  /** true = bereits der Spannungsfall fordert mehr als die größte Normgröße. */
  voltageDropRequiresBeyondStandard: boolean;
  /** Größter Strom, den die Tabelle im Design noch trägt (A). */
  maximumModeledCurrentA: number;
};

/**
 * Spannungsfall einer bereits gewählten Leitung.
 *
 * Der Unterschied zu `sizeCable`: Dort wird der Querschnitt GESUCHT, hier wird
 * ein vorhandener bewertet. Beide Wege benutzen dieselbe Formel
 * (ΔU = I · 2L / (κ · A), `lib/units.ts`) und dieselben Grenzen
 * (`lib/electrical.ts`) — es gibt keinen zweiten Rechenweg.
 *
 * @throws RangeError wenn Strom, Länge oder Querschnitt keine gültigen Größen
 *   sind (NaN, unendlich oder ≤ 0 — `lib/units.ts` prüft die Einheiten).
 */
export function voltageDropFor(
  currentA: number,
  lengthM: number,
  crossSectionMm2: number,
  systemVoltageV: number = DC_NOMINAL_VOLTAGE_V
): VoltageDropResult {
  requirePositive(currentA, 'Strom');
  requirePositive(lengthM, 'Länge');
  requirePositive(crossSectionMm2, 'Querschnitt');
  requirePositive(systemVoltageV, 'Systemspannung');

  const current = amps(currentA);
  const length = meters(lengthM);
  const section = mm2(crossSectionMm2);
  const system = volts(systemVoltageV);

  const drop = voltageDrop(current, length, section, COPPER_CONDUCTIVITY_70C_MS_PER_MM2);
  const percent = dropPercent(drop, system);
  const verdict: VoltageDropVerdict =
    percent <= 1
      ? 'ziel'
      : percent <= VOLTAGE_DROP_PCT_PLAN_LIMIT
        ? 'planungsgrenze'
        : percent <= VOLTAGE_DROP_PCT_CRITICAL
          ? 'verstoss'
          : 'kritisch';

  const sizing = sizeCable(currentA, lengthM, systemVoltageV);
  return {
    crossSectionMm2,
    dropV: drop,
    dropPercent: percent,
    systemVoltageV,
    allowedDropV: sizing.allowedVoltageDropV,
    verdict,
    recommendedCrossSectionMm2: sizing.exceedsStandardRange ? null : sizing.crossSectionMm2,
    exceedsPlanLimit: percent > VOLTAGE_DROP_PCT_PLAN_LIMIT,
    beyondModeledRange: sizing.beyondModeledRange,
    exceedsStandardRange: sizing.exceedsStandardRange,
    voltageDropRequiresBeyondStandard: sizing.voltageDropRequiresBeyondStandard,
    maximumModeledCurrentA: sizing.maximumModeledCurrentA,
  };
}

/**
 * Größter Strom, den ein Querschnitt auf einer Länge führen darf, ohne die
 * 3-%-Grenze zu überschreiten — die Umkehrung der Spannungsfall-Formel
 * (I = κ · A · ΔU / 2L). Für Tabellen („so weit trägt welcher Querschnitt").
 *
 * @throws RangeError bei ungültigem Querschnitt oder ungültiger Länge.
 */
export function maxCurrentForPlanLimit(
  crossSectionMm2: number,
  lengthM: number,
  systemVoltageV: number = DC_NOMINAL_VOLTAGE_V
): number {
  requirePositive(crossSectionMm2, 'Querschnitt');
  requirePositive(lengthM, 'Länge');
  requirePositive(systemVoltageV, 'Systemspannung');

  const section = mm2(crossSectionMm2);
  const length = meters(lengthM);
  const allowedDrop = (systemVoltageV * VOLTAGE_DROP_PCT_PLAN_LIMIT) / 100;
  return (COPPER_CONDUCTIVITY_70C_MS_PER_MM2 * section * allowedDrop) / (2 * length);
}

/**
 * Strom, den ein Querschnitt thermisch führen darf — Tabellenwert der
 * DIN VDE 0298-4 (Verlegeart B2) mit dem Derating des Modells. Bewusst ein
 * eigener Name: In Tabellen steht daneben der Spannungskriterium-Wert, und
 * beide werden ständig verwechselt („das Kabel darf 38 A" ist ohne
 * Verlegeart keine Aussage).
 */
export function thermalCurrentFor(crossSectionMm2: number): { tableA: number | null; designA: number } {
  requirePositive(crossSectionMm2, 'Querschnitt');

  const tableA = VDE_AMPACITY[crossSectionMm2] ?? null;
  return { tableA, designA: designAmpacity(mm2(crossSectionMm2)) };
}
