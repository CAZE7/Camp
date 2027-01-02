/**
 * lib/alternator.ts — Gemeinsame, framework-freie Berechnungen für
 * DC-DC-Ladebooster-Eingangsströme, Lichtmaschinen-Auslastung und
 * Euro-6-Steuersignale (D+ / IGN).
 *
 * Eine Wahrheit (ARCHITECTURE-RULES A, B, D): genutzt vom interaktiven Planer
 * (`lib/electricalGraph/currentFlow.ts`, `lib/vde-standards.ts`,
 * `components/planner/hooks/useLiveValidation.ts`,
 * `components/inspector/NodeInspectors.tsx`) und vom SEO-Ladebooster-Rechner
 * (`components/seo/LadeboosterVergleichBehavior.tsx`).
 */

import {
  DEFAULT_CONVERTER_EFFICIENCY_FRACTION,
  normalizeEfficiencyFraction,
} from './domain/converterEfficiency';
import { STANDARD_FUSE_SIZES } from './electrical';

/** Standard-Fahrzeug-Grundlast (Steuergeräte, Licht, Lüftung) in Ampere. */
export const DEFAULT_VEHICLE_BASE_LOAD_AMPS = 20;

/** Konservativer Standard-Wirkungsgrad für DC-DC-Ladebooster (90 %). */
export const DEFAULT_DCDC_EFFICIENCY = DEFAULT_CONVERTER_EFFICIENCY_FRACTION.dcdcCharger;

/** Warnschwelle der Lichtmaschinen-Auslastung in Prozent (> 80 %). */
export const ALTERNATOR_WARN_THRESHOLD_PERCENT = 80;

/** Überlastschwelle der Lichtmaschinen-Auslastung in Prozent (> 100 %). */
export const ALTERNATOR_CRITICAL_THRESHOLD_PERCENT = 100;

/** Zulässige Steuersignal-Werte für DC-DC-Ladebooster. */
export const DCDC_CONTROL_SIGNALS = ['dplus', 'ign', 'voltage', 'none'] as const;

export type DcdcControlSignal = (typeof DCDC_CONTROL_SIGNALS)[number];

export type AlternatorLoadState = 'ok' | 'warn' | 'bad';

export interface BoosterInputCurrentParams {
  /** Ausgangs-Ladestrom des Boosters in Ampere (aufbauseitig). */
  outputAmps: number;
  /** Wirkungsgrad als Bruch (0 < η ≤ 1) oder Prozentwert (1 < η ≤ 100). */
  efficiency?: number | null;
  /** Nennspannung der Eingangs-/Starterseite in Volt (Default: 12 V). */
  vIn?: number | null;
  /** Nennspannung der Ausgangs-/Aufbauseite in Volt (Default: wie vIn). */
  vOut?: number | null;
}

export interface AlternatorUtilizationParams {
  /** Starterseitige Eingangsströme aller angeschlossenen Ladebooster in Ampere. */
  boosterInputCurrentsA: readonly number[];
  /** Nennstrom der Lichtmaschine in Ampere (> 0). */
  alternatorAmps: number;
  /** Fahrzeug-Grundlast in Ampere (Default: 20 A). */
  vehicleBaseLoadAmps?: number | null;
}

export interface AlternatorUtilizationResult {
  /** Summe der Booster-Eingangsströme in Ampere. */
  boosterInputSumA: number;
  /** Angesetzte Fahrzeug-Grundlast in Ampere. */
  vehicleBaseLoadAmps: number;
  /** Gesamte Lichtmaschinenlast (Booster-Eingang + Fahrzeug-Grundlast) in Ampere. */
  totalLoadAmps: number;
  /** Nennstrom der Lichtmaschine in Ampere. */
  alternatorAmps: number;
  /** Rechnerische Auslastung in Prozent. */
  utilizationPercent: number;
  /** Bewertung: 'ok' (≤ 80 %), 'warn' (> 80 % bis 100 %), 'bad' (> 100 %). */
  state: AlternatorLoadState;
}

/**
 * Normalisiert einen Wirkungsgrad in den Bereich (0, 1].
 *
 * - Legacy-Dezimalwerte `0 < raw <= 1` bleiben unverändert (inkl. `1` = 100 %).
 * - Prozentwerte `1 < raw <= 100` werden durch 100 geteilt (z. B. `87` → `0.87`,
 *   `98.5` → `0.985`, `100` → `1.0`).
 * - Fehlende, nicht-endliche oder unphysikalische Werte (`<= 0` oder `> 100`)
 *   fallen auf `fallback` zurück.
 */
export function normalizeEfficiency(
  raw: number | null | undefined,
  fallback: number = DEFAULT_DCDC_EFFICIENCY
): number {
  return normalizeEfficiencyFraction(raw, fallback);
}

/**
 * Berechnet den starterseitigen Eingangsstrom eines DC-DC-Ladeboosters:
 *
 *   I_in = (I_out * (V_out / V_in)) / η
 *
 * Berücksichtigt sowohl das Spannungs-Übersetzungsverhältnis (z. B. 12 V → 24 V
 * verdoppelt den Eingangsstrom) als auch den normalisierten Wirkungsgrad.
 */
export function calculateBoosterInputCurrent({
  outputAmps,
  efficiency,
  vIn,
  vOut,
}: BoosterInputCurrentParams): number {
  if (!Number.isFinite(outputAmps) || outputAmps <= 0) return 0;
  const eta = normalizeEfficiency(efficiency, DEFAULT_DCDC_EFFICIENCY);
  const inputV = typeof vIn === 'number' && Number.isFinite(vIn) && vIn > 0 ? vIn : 12;
  const outputV = typeof vOut === 'number' && Number.isFinite(vOut) && vOut > 0 ? vOut : inputV;
  return (outputAmps * (outputV / inputV)) / eta;
}

/**
 * Berechnet die Gesamtlast und prozentuale Auslastung der Lichtmaschine:
 *
 *   I_gesamt = Σ(I_booster_in) + I_fahrzeug_grundlast
 *   Auslastung = (I_gesamt / I_lichtmaschine) * 100
 *
 * Schwellen:
 * - > 100 % → 'bad' (Überlast)
 * - > 80 %  → 'warn' (nahe Nennleistung)
 * - ≤ 80 %  → 'ok'
 */
export function calculateAlternatorUtilization({
  boosterInputCurrentsA,
  alternatorAmps,
  vehicleBaseLoadAmps,
}: AlternatorUtilizationParams): AlternatorUtilizationResult {
  const safeAlternator =
    typeof alternatorAmps === 'number' && Number.isFinite(alternatorAmps) && alternatorAmps > 0
      ? alternatorAmps
      : 0;
  const baseLoad =
    typeof vehicleBaseLoadAmps === 'number' &&
    Number.isFinite(vehicleBaseLoadAmps) &&
    vehicleBaseLoadAmps >= 0
      ? vehicleBaseLoadAmps
      : DEFAULT_VEHICLE_BASE_LOAD_AMPS;
  const boosterInputSumA = boosterInputCurrentsA.reduce(
    (sum, current) => sum + (Number.isFinite(current) && current > 0 ? current : 0),
    0
  );
  const totalLoadAmps = boosterInputSumA + baseLoad;
  const utilizationPercent = safeAlternator > 0 ? (totalLoadAmps / safeAlternator) * 100 : 0;
  const state: AlternatorLoadState =
    utilizationPercent > ALTERNATOR_CRITICAL_THRESHOLD_PERCENT
      ? 'bad'
      : utilizationPercent > ALTERNATOR_WARN_THRESHOLD_PERCENT
        ? 'warn'
        : 'ok';

  return {
    boosterInputSumA,
    vehicleBaseLoadAmps: baseLoad,
    totalLoadAmps,
    alternatorAmps: safeAlternator,
    utilizationPercent,
    state,
  };
}

/**
 * Prüft, ob ein DC-DC-Steuersignal für intelligente Euro-6-Lichtmaschinen
 * geeignet ist (D+ oder Zündplus / IGN Klemme 15).
 */
export function hasSmartAlternatorControlSignal(controlSignal: unknown): boolean {
  return controlSignal === 'dplus' || controlSignal === 'ign';
}

/**
 * Liefert die kleinste Norm-Sicherungsgröße (STANDARD_FUSE_SIZES), die den
 * Betriebsstrom `currentA` dauerhaft tragen kann (I_n ≥ I_B).
 */
export function recommendMinimumFuseAmps(currentA: number): number | null {
  if (!Number.isFinite(currentA) || currentA <= 0) return null;
  return STANDARD_FUSE_SIZES.find((rating) => rating >= currentA - 1e-9) ?? null;
}

/**
 * Prüft zur Laufzeit, ob ein Wert ein bekannter DcdcControlSignal-Schlüssel ist.
 */
export function isDcdcControlSignal(value: unknown): value is DcdcControlSignal {
  return typeof value === 'string' && (DCDC_CONTROL_SIGNALS as readonly string[]).includes(value);
}
