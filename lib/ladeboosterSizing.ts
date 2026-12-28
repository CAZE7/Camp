/**
 * lib/ladeboosterSizing.ts — Reine Faustregel-Berechnung für den
 * Ladestrom-Rechner auf `/camper-elektrik/ladebooster/`.
 *
 * Eine Wahrheit (ADR-0008): Konstanten, Eingabegrenzen, C-Raten-Fenster,
 * Konstantspannungs-Zuschlag, Geräteklassen und Lichtmaschinen-Auslastung
 * werden zentral hier gepflegt und sowohl vom Client-Verhalten
 * (`components/seo/LadeboosterVergleichBehavior.tsx`) als auch von den
 * Build-Zeit-Manifesten (`scripts/data/datasets.ts`, `lib/seo/llms.ts`)
 * bezogen. Importiert ausschließlich `lib/alternator.ts`.
 */

import {
  calculateAlternatorUtilization,
  calculateBoosterInputCurrent,
  DEFAULT_DCDC_EFFICIENCY,
  DEFAULT_VEHICLE_BASE_LOAD_AMPS,
  type AlternatorLoadState,
} from './alternator';

/** Unterstützte Batteriechemien im Ladestrom-Rechner. */
export const LADEBOOSTER_CHEMISTRIES = ['lifepo4', 'lead'] as const;

export type LadeboosterChemistry = (typeof LADEBOOSTER_CHEMISTRIES)[number];

/** Erlaubte Eingabegrenzen des Ladestrom-Rechners (identisch zu den HTML-Feldern). */
export const LADEBOOSTER_BOUNDS = {
  batteryAh: { min: 50, max: 1200 },
  driveHours: { min: 1, max: 24 },
  alternatorA: { min: 40, max: 400 },
} as const;

/** Standardwerte der Eingabefelder des Ladestrom-Rechners. */
export const LADEBOOSTER_DEFAULTS = {
  batteryAh: 330,
  chemistry: 'lifepo4' as LadeboosterChemistry,
  driveHours: 5,
  alternatorA: 180,
} as const;

/** Zuschlagfaktor (20 %) für die Konstantspannungsphase (CV-Phase). */
export const LADEBOOSTER_CV_PHASE_FACTOR = 1.2;

/** Typische C-Raten-Fenster je Batteriechemie. */
export const LADEBOOSTER_C_RATE_WINDOWS = {
  lifepo4: { min: 0.3, max: 0.5, label: 'LiFePO4-Fenster' },
  lead: { min: 0.2, max: 0.3, label: 'Blei-Fenster' },
} as const satisfies Record<
  LadeboosterChemistry,
  { readonly min: number; readonly max: number; readonly label: string }
>;

/** Obere Stromschwellen für die Zuordnung zu den Ladebooster-Geräteklassen. */
export const LADEBOOSTER_DEVICE_CLASS_THRESHOLDS = [
  { maxCurrentA: 35, label: '30-A-Klasse' },
  { maxCurrentA: 75, label: '60–70-A-Klasse' },
  { maxCurrentA: 100, label: '90-A-Klasse' },
  { maxCurrentA: 130, label: '100–120-A-Klasse' },
] as const;

/** Einordnung oberhalb der höchsten Standard-Geräteklasse (> 130 A). */
export const LADEBOOSTER_DEVICE_CLASS_FALLBACK = 'über 120 A – Einzelfall prüfen';

export interface LadeboosterSizingInput {
  /** Kapazität der Aufbaubatterie in Ah (50–1200). */
  batteryAh: number;
  /** Batteriechemie (`lifepo4` oder `lead`). */
  chemistry: LadeboosterChemistry;
  /** Gewünschte Fahrzeit bis zur Nachladung in Stunden (1–24). */
  driveHours: number;
  /** Nennstrom der Lichtmaschine in Ampere (40–400). */
  alternatorA: number;
}

export type LadeboosterWindowPosition = 'below' | 'within' | 'above';

export interface LadeboosterSizingResult {
  cMin: number;
  cMax: number;
  windowName: string;
  minCurrentA: number;
  maxCurrentA: number;
  targetCurrentA: number;
  sizedCurrentA: number;
  cRate: number;
  deviceClass: string;
  windowPosition: LadeboosterWindowPosition;
  boosterInputA: number;
  totalAlternatorLoadA: number;
  alternatorUtilizationPercent: number;
  alternatorState: AlternatorLoadState;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Ordnet einen Auslegungs-Ladestrom in Ampere einer Ladebooster-Geräteklasse zu. */
export function classifyLadeboosterDeviceClass(currentA: number): string {
  for (const threshold of LADEBOOSTER_DEVICE_CLASS_THRESHOLDS) {
    if (currentA <= threshold.maxCurrentA) {
      return threshold.label;
    }
  }
  return LADEBOOSTER_DEVICE_CLASS_FALLBACK;
}

/**
 * Berechnet Ziel-Ladestrom, C-Rate, Geräteklasse und Lichtmaschinenlast
 * nach der Faustregel des Ladestrom-Rechners.
 */
export function calculateLadeboosterSizing(input: LadeboosterSizingInput): LadeboosterSizingResult {
  const { batteryAh, chemistry, driveHours, alternatorA } = input;
  const windowSpec = LADEBOOSTER_C_RATE_WINDOWS[chemistry];
  const minCurrentA = batteryAh * windowSpec.min;
  const maxCurrentA = batteryAh * windowSpec.max;
  const targetCurrentA = (batteryAh / driveHours) * LADEBOOSTER_CV_PHASE_FACTOR;
  const sizedCurrentA = clamp(targetCurrentA, minCurrentA, maxCurrentA);
  const cRate = targetCurrentA / batteryAh;

  const boosterInputA = calculateBoosterInputCurrent({
    outputAmps: sizedCurrentA,
    efficiency: DEFAULT_DCDC_EFFICIENCY,
  });
  const alternatorStats = calculateAlternatorUtilization({
    boosterInputCurrentsA: [boosterInputA],
    alternatorAmps: alternatorA,
    vehicleBaseLoadAmps: DEFAULT_VEHICLE_BASE_LOAD_AMPS,
  });

  const windowPosition: LadeboosterWindowPosition =
    targetCurrentA > maxCurrentA ? 'above' : targetCurrentA < minCurrentA ? 'below' : 'within';

  return {
    cMin: windowSpec.min,
    cMax: windowSpec.max,
    windowName: windowSpec.label,
    minCurrentA,
    maxCurrentA,
    targetCurrentA,
    sizedCurrentA,
    cRate,
    deviceClass: classifyLadeboosterDeviceClass(sizedCurrentA),
    windowPosition,
    boosterInputA,
    totalAlternatorLoadA: alternatorStats.totalLoadAmps,
    alternatorUtilizationPercent: alternatorStats.utilizationPercent,
    alternatorState: alternatorStats.state,
  };
}
