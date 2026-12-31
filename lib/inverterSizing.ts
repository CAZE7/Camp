/**
 * lib/inverterSizing.ts — Wechselrichter-Dimensionierung inkl. Anlaufstrom (Surge).
 *
 * Framework-freies Domänenmodul (ARCHITECTURE-RULES Rule A / D):
 * Gemeinsame Rechenquelle für den Planer (`InverterInspector`, `useLiveValidation`)
 * und den öffentlichen Rechner (`/rechner/wechselrichter/`).
 *
 * Modell:
 * - Dauerleistung = Summe der Nennleistungen aller gleichzeitig laufenden
 *   230-V-Verbraucher.
 * - Anlaufspitze (Peak Surge) = maximales Anlauf-Maximum eines startenden
 *   Verbrauchers plus Dauerleistung aller übrigen gleichzeitig laufenden Geräte:
 *     P_peak = P_dauer + max_i(P_i · (k_i − 1))
 * - DC-Eingangsstrom = Dauerleistung / (U_min · η), wobei U_min die
 *   Entladeschlussspannung (`systemVoltageV * VDE_DISCHARGE_VOLTAGE_FACTOR`)
 *   und η der Wirkungsgrad (`VDE_INVERTER_EFFICIENCY`) sind.
 *
 * Hinweis: Kabelquerschnitte und Sicherungen richten sich weiterhin nach dem
 * Dauerstrom, nicht nach dem kurzzeitigen Anlaufstrom.
 */

import { VDE_DISCHARGE_VOLTAGE_FACTOR, VDE_INVERTER_EFFICIENCY } from './vde-standards';

/** Unterstützte Lastkategorien für 230-V-Verbraucher. */
export const INVERTER_LOAD_CATEGORIES = ['resistive', 'electronics', 'motor', 'pump', 'compressor'] as const;

export type InverterLoadCategory = (typeof INVERTER_LOAD_CATEGORIES)[number];

/** Typische Anlaufstrom-Multiplikatoren je Lastkategorie. */
export const LOAD_CATEGORY_SURGE_MULTIPLIERS: Readonly<Record<InverterLoadCategory, number>> = {
  resistive: 1,
  electronics: 1.25,
  motor: 3,
  pump: 4,
  compressor: 5,
};

/** Deutsche Bezeichnungen der Lastkategorien für Oberfläche und Rechner. */
export const LOAD_CATEGORY_LABELS: Readonly<Record<InverterLoadCategory, string>> = {
  resistive: 'Ohmscher Verbraucher (1×)',
  electronics: 'Elektronik / Schaltnetzteil (1,25×)',
  motor: 'Motor / Werkzeug (3×)',
  pump: 'Pumpe / Klima (4×)',
  compressor: 'Kompressor / Kühlschrank (5×)',
};

/** Zulässiger Bereich für eine benutzerdefinierte Anlauffaktor-Überschreibung. */
export const INVERTER_SURGE_MULTIPLIER_MIN = 1;
export const INVERTER_SURGE_MULTIPLIER_MAX = 10;

export interface InverterLoadInput {
  /** Dauerleistung des 230-V-Verbrauchers in Watt (≥ 0). */
  watts: number;
  /** Optionale Lastkategorie (Standard ohne Angabe: resistive / 1×). */
  loadCategory?: InverterLoadCategory;
  /** Optionale benutzerdefinierte Überschreibung des Anlauffaktors (1…10). */
  surgeMultiplier?: number;
}

export interface InverterSizingInput {
  /** Gleichzeitig betriebene 230-V-Verbraucher. */
  loads: readonly InverterLoadInput[];
  /** DC-Systemspannung in Volt (typisch 12, 24 oder 48 V). */
  systemVoltageV: number;
  /** Wechselrichter-Wirkungsgrad als Bruch (0 < η ≤ 1; Standard: VDE_INVERTER_EFFICIENCY). */
  efficiency?: number;
}

export interface InverterSizingResult {
  /** Erforderliche Dauerleistung in Watt (Summe der gleichzeitigen Verbraucher). */
  continuousWatts: number;
  /** Erforderliche Spitzenleistung (Anlaufspitze) in Watt. */
  peakSurgeWatts: number;
  /** Geschätzter DC-Eingangsstrom im Dauerbetrieb in Ampere (bei U_min und η). */
  dcInputAmps: number;
  /** Geschätzter kurzzeitiger DC-Spitzenstrom beim Anlauf in Ampere. */
  peakDcInputAmps: number;
  /** Angesetzte Entladeschlussspannung U_min in Volt. */
  floorVoltageV: number;
  /** Angesetzter Wirkungsgrad η (0 < η ≤ 1). */
  efficiency: number;
}

/** Prüft zur Laufzeit, ob ein Wert eine bekannte Lastkategorie ist. */
export function isInverterLoadCategory(value: unknown): value is InverterLoadCategory {
  return typeof value === 'string' && (INVERTER_LOAD_CATEGORIES as readonly string[]).includes(value);
}

/**
 * Effektiver Anlauffaktor eines 230-V-Verbrauchers:
 * 1. Benutzerdefinierte Überschreibung (`surgeMultiplier`), sofern gültig im Bereich [1, 10].
 * 2. Faktor der gewählten Lastkategorie (`loadCategory`).
 * 3. Fallback 1× (ohmsch), wenn nichts angegeben ist.
 */
export function effectiveSurgeMultiplier(
  load: Pick<InverterLoadInput, 'loadCategory' | 'surgeMultiplier'>
): number {
  if (
    typeof load.surgeMultiplier === 'number' &&
    Number.isFinite(load.surgeMultiplier) &&
    load.surgeMultiplier >= INVERTER_SURGE_MULTIPLIER_MIN &&
    load.surgeMultiplier <= INVERTER_SURGE_MULTIPLIER_MAX
  ) {
    return load.surgeMultiplier;
  }
  if (isInverterLoadCategory(load.loadCategory)) {
    return LOAD_CATEGORY_SURGE_MULTIPLIERS[load.loadCategory];
  }
  return LOAD_CATEGORY_SURGE_MULTIPLIERS.resistive;
}

export interface AcConverterNodeInput {
  data?: {
    continuousPower?: unknown;
    watts?: unknown;
    concurrentDevices?: unknown;
  };
}

export interface AcConsumerNodeInput {
  id: string;
  type?: string;
  data?: {
    watts?: unknown;
  };
}

export interface AcConverterContinuousOverloadResult {
  /** true, wenn eine gültige Dauerleistung (> 0) vorliegt und die Summe der ausgewählten 230-V-Geräte sie überschreitet. */
  isOverloaded: boolean;
  /** Summe der Nennleistungen (W) aller ausgewählten 230-V-Verbraucher. */
  selectedWatts: number;
  /** Aufgelöste Dauerleistung (`continuousPower ?? watts`) in Watt, oder `null` bei fehlendem/ungültigem Wert. */
  continuousPower: number | null;
}

function positiveFiniteNumber(value: unknown): number | null {
  const numeric =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

/**
 * Prüft die gleichzeitige Dauerlast eines AC-Wandlers (`inverter` oder `powerstation`)
 * anhand seiner `concurrentDevices`-Auswahl gegen `continuousPower ?? watts`.
 *
 * Erfindet keinen Standardwert, wenn sowohl `continuousPower` als auch `watts`
 * fehlen oder nicht positiv sind (`continuousPower: null`, `isOverloaded: false`).
 */
export function evaluateAcConverterContinuousOverload(
  converter: AcConverterNodeInput,
  consumerNodes: readonly AcConsumerNodeInput[]
): AcConverterContinuousOverloadResult {
  const continuousPower = positiveFiniteNumber(converter.data?.continuousPower ?? converter.data?.watts);
  const rawConcurrent = converter.data?.concurrentDevices;
  const selectedIds = new Set<string>(
    Array.isArray(rawConcurrent) ? rawConcurrent.filter((id): id is string => typeof id === 'string') : []
  );

  let selectedWatts = 0;
  if (selectedIds.size > 0) {
    for (const consumer of consumerNodes) {
      if (consumer.type !== 'consumer230v' || !selectedIds.has(consumer.id)) continue;
      const watts = positiveFiniteNumber(consumer.data?.watts);
      if (watts !== null) {
        selectedWatts += watts;
      }
    }
  }

  return {
    isOverloaded: continuousPower !== null && selectedWatts > continuousPower + 1e-9,
    selectedWatts,
    continuousPower,
  };
}

/**
 * Berechnet Dauerleistung, Anlaufspitze und DC-Eingangsstrom für eine Liste
 * gleichzeitig laufender 230-V-Verbraucher.
 */
export function sizeInverter(input: InverterSizingInput): InverterSizingResult {
  const { loads, systemVoltageV, efficiency = VDE_INVERTER_EFFICIENCY } = input;

  if (!Number.isFinite(systemVoltageV) || systemVoltageV <= 0) {
    throw new RangeError('Systemspannung muss eine endliche Zahl größer 0 sein.');
  }
  if (!Number.isFinite(efficiency) || efficiency <= 0 || efficiency > 1) {
    throw new RangeError('Wirkungsgrad muss größer 0 und höchstens 1 sein.');
  }

  let continuousWatts = 0;
  let maxExtraSurgeWatts = 0;

  for (const load of loads) {
    if (!Number.isFinite(load.watts) || load.watts < 0) {
      throw new RangeError('Verbraucherleistung muss eine endliche Zahl ≥ 0 sein.');
    }
    if (load.watts === 0) continue;

    const multiplier = effectiveSurgeMultiplier(load);
    continuousWatts += load.watts;

    const extraSurge = load.watts * (multiplier - 1);
    if (extraSurge > maxExtraSurgeWatts) {
      maxExtraSurgeWatts = extraSurge;
    }
  }

  const peakSurgeWatts = continuousWatts + maxExtraSurgeWatts;
  const floorVoltageV = systemVoltageV * VDE_DISCHARGE_VOLTAGE_FACTOR;
  const dcInputAmps = continuousWatts > 0 ? continuousWatts / (floorVoltageV * efficiency) : 0;
  const peakDcInputAmps = peakSurgeWatts > 0 ? peakSurgeWatts / (floorVoltageV * efficiency) : 0;

  return {
    continuousWatts,
    peakSurgeWatts,
    dcInputAmps,
    peakDcInputAmps,
    floorVoltageV,
    efficiency,
  };
}
