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

import type { Edge, Node } from './domain/graph';
import {
  DEFAULT_CONVERTER_EFFICIENCY_FRACTION,
  normalizeEfficiencyFraction,
} from './domain/converterEfficiency';
import { deriveBatteryBanks, type BatteryBank, type BatteryBankModel } from './electricalGraph/batteryBank';
import { STANDARD_FUSE_SIZES } from './electrical';
import { normalizeBatteryChemistry } from './peukert';
import { toNumber, volts } from './units';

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

const DECOUPLING_CONVERTER_TYPES = new Set(['dcdcCharger', 'inverter', 'acBatteryCharger']);

const isStarterBattery = (node: Node): boolean => {
  const data = node.data as Record<string, unknown> | undefined;
  if (data?.role === 'starter') return true;
  if (data?.role === 'house') return false;
  return typeof data?.label === 'string' && /start/i.test(data.label);
};

const explicitNominalVoltageOf = (node: Node): number | null => {
  const raw = (node.data as Record<string, unknown> | undefined)?.nominalVoltage;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return null;
  return raw;
};

const chemistryDefaultVoltageOf = (node: Node): number => {
  const chemistry = normalizeBatteryChemistry((node.data as Record<string, unknown> | undefined)?.chemistry);
  return chemistry === 'AGM' || chemistry === 'Gel' || chemistry === 'Blei' ? 12.0 : 12.8;
};

/**
 * Ermittelt die Eingangs- (Starterseite) und Ausgangsspannung (Aufbauseite)
 * eines DC-DC-Ladeboosters anhand der verbundenen Batterien.
 *
 * - Durchläuft DC-Kanten per BFS ab dem Eingang (`edge.target === chargerId`)
 *   bzw. Ausgang (`edge.source === chargerId`), ohne über Wandler hinweg zu
 *   queren.
 * - Ohne Kanten oder ohne erreichbare Batterie auf einer Seite greift der
 *   Fallback auf Starter- bzw. Aufbaubatterien im Plan.
 * - Trägt KEINE der verbundenen Batterien eine explizite `nominalVoltage`,
 *   liefert die Funktion `{ vIn: fallbackSystemVoltageV, vOut: fallbackSystemVoltageV }`
 *   (Verhältnis 1,0 — abwärtskompatibel für bestehende 12-V-Pläne ohne
 *   explizite Spannungsangabe).
 */
export function resolveDcdcSideVoltages(
  chargerId: string,
  nodes: readonly Node[],
  edges?: readonly Edge[],
  fallbackSystemVoltageV = 12.8
): { vIn: number; vOut: number } {
  const safeFallback =
    Number.isFinite(fallbackSystemVoltageV) && fallbackSystemVoltageV > 0 ? fallbackSystemVoltageV : 12.8;
  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  const isDcEdge = (edge: Edge): boolean => {
    const domain = (edge.data as { edgeDomain?: string } | undefined)?.edgeDomain;
    return domain !== 'AC_230V' && domain !== 'Solar';
  };

  const isNegativeHandle = (handle: string | null | undefined): boolean =>
    handle === 'minus' || handle === 'output_n';

  // Gemeinsame Minus-Sammelschienen verbinden Starter- und Aufbauseite
  // galvanisch; die Seiten-Auflösung folgt daher ausschließlich Plus- bzw.
  // unspezifizierten DC-Kanten.
  const isPositiveOrUnspecifiedDcEdge = (edge: Edge): boolean =>
    isDcEdge(edge) && !isNegativeHandle(edge.sourceHandle) && !isNegativeHandle(edge.targetHandle);

  const inputSeeds: string[] = [];
  const outputSeeds: string[] = [];
  const adjacency = new Map<string, string[]>();

  if (edges && edges.length > 0) {
    for (const edge of edges) {
      if (!isPositiveOrUnspecifiedDcEdge(edge)) continue;
      if (edge.target === chargerId) inputSeeds.push(edge.source);
      if (edge.source === chargerId) outputSeeds.push(edge.target);

      const fromNeighbors = adjacency.get(edge.source);
      if (fromNeighbors) {
        fromNeighbors.push(edge.target);
      } else {
        adjacency.set(edge.source, [edge.target]);
      }

      if (edge.target !== edge.source) {
        const toNeighbors = adjacency.get(edge.target);
        if (toNeighbors) {
          toNeighbors.push(edge.source);
        } else {
          adjacency.set(edge.target, [edge.source]);
        }
      }
    }
  }

  let allBatteries: Node[] | null = null;
  const getAllBatteries = (): Node[] => {
    allBatteries ??= nodes.filter((n) => n.type === 'battery');
    return allBatteries;
  };

  const findSideBatteries = (side: 'input' | 'output'): Node[] => {
    const found: Node[] = [];
    const seeds = side === 'input' ? inputSeeds : outputSeeds;
    if (seeds.length > 0) {
      const visited = new Set<string>([chargerId]);
      const queue: string[] = [];
      for (const seed of seeds) {
        if (visited.has(seed)) continue;
        visited.add(seed);
        queue.push(seed);
      }
      let head = 0;
      while (head < queue.length) {
        const currentId = queue[head++];
        if (currentId === undefined) break;
        const current = nodeById.get(currentId);
        if (!current) continue;
        if (current.type === 'battery') {
          found.push(current);
          continue;
        }
        if (DECOUPLING_CONVERTER_TYPES.has(current.type ?? '')) continue;
        const neighbors = adjacency.get(currentId);
        if (!neighbors) continue;
        for (const otherId of neighbors) {
          if (visited.has(otherId)) continue;
          visited.add(otherId);
          queue.push(otherId);
        }
      }
    }
    if (found.length > 0) return found;
    const batteries = getAllBatteries();
    return side === 'input'
      ? batteries.filter(isStarterBattery)
      : batteries.filter((b) => !isStarterBattery(b));
  };

  const hasSeriesDeclaration = nodes.some((node) => {
    if (node.type !== 'battery') return false;
    const topology = (node.data as { bankTopology?: unknown } | undefined)?.bankTopology;
    return topology === 'series' || topology === 'series-parallel';
  });

  const bankCacheByFallbackVoltage = new Map<
    number,
    { model: BatteryBankModel; bankById: Map<string, BatteryBank> }
  >();

  const bankVoltageOf = (battery: Node): number | null => {
    if (!hasSeriesDeclaration) return null;
    const fallbackV = chemistryDefaultVoltageOf(battery);
    let cached = bankCacheByFallbackVoltage.get(fallbackV);
    if (!cached) {
      const model = deriveBatteryBanks(nodes, volts(fallbackV));
      const bankById = new Map(model.banks.map((candidate) => [candidate.id, candidate]));
      cached = { model, bankById };
      bankCacheByFallbackVoltage.set(fallbackV, cached);
    }
    const bankId = cached.model.bankOfBattery.get(battery.id);
    if (!bankId) return null;
    const bank = cached.bankById.get(bankId);
    if (!bank || !bank.declared) return null;
    if (bank.topology !== 'series' && bank.topology !== 'series-parallel') return null;
    return toNumber(bank.nominalVoltage);
  };

  const resolvedVoltageOf = (batteries: readonly Node[]): number | null => {
    for (const battery of batteries) {
      const bankV = bankVoltageOf(battery);
      if (bankV !== null) return bankV;
    }
    return batteries.map(explicitNominalVoltageOf).find((v): v is number => v !== null) ?? null;
  };

  const inputBatteries = findSideBatteries('input');
  const outputBatteries = findSideBatteries('output');

  const inExplicit = resolvedVoltageOf(inputBatteries);
  const outExplicit = resolvedVoltageOf(outputBatteries);

  if (inExplicit === null && outExplicit === null) {
    return { vIn: safeFallback, vOut: safeFallback };
  }

  const vIn = inExplicit ?? (inputBatteries[0] ? chemistryDefaultVoltageOf(inputBatteries[0]) : 12.0);
  const vOut =
    outExplicit ?? (outputBatteries[0] ? chemistryDefaultVoltageOf(outputBatteries[0]) : safeFallback);
  return { vIn, vOut };
}
