/**
 * lib/water/types.ts — Reines Typ- und Konstantenmodell für den Wasserplan.
 *
 * Schichtenregel (ADR-0008 / ARCHITECTURE-RULES Regel A & B):
 * Keine Imports aus `components/`, `store/`, `app/` oder `@xyflow/react`.
 */

import type { Edge, Node } from '../domain/graph';

/** Unterstützte Wasserleitungs-Typen. */
export const WATER_PIPE_TYPES = ['fresh', 'hot', 'gray'] as const;
export type WaterPipeType = (typeof WATER_PIPE_TYPES)[number];

/** Gängige Innendurchmesser (mm) für Camper-Wasserleitungen. */
export const WATER_PIPE_INNER_DIAMETERS = [10, 12, 16, 19, 25] as const;
export type WaterPipeInnerDiameterMm = (typeof WATER_PIPE_INNER_DIAMETERS)[number];

/** Wärmequellen für Warmwasser-Boiler im Camper. */
export const BOILER_HEAT_SOURCES = [
  'electric_12v',
  'electric_230v',
  'gas',
  'diesel',
  'engine_coolant',
  'combo',
] as const;
export type BoilerHeatSource = (typeof BOILER_HEAT_SOURCES)[number];

export const BOILER_HEAT_SOURCE_LABELS: Readonly<Record<BoilerHeatSource, string>> = Object.freeze({
  electric_12v: '12 V elektrisch',
  electric_230v: '230 V elektrisch',
  gas: 'Gas',
  diesel: 'Diesel',
  engine_coolant: 'Motorwärme (Wärmetauscher)',
  combo: 'Kombi (Gas/Diesel + elektrisch)',
});

export const WATER_PIPE_TYPE_LABELS: Readonly<Record<WaterPipeType, string>> = Object.freeze({
  fresh: 'Kaltwasser / Frischwasser',
  hot: 'Warmwasser',
  gray: 'Abwasser / Grauwasser',
});

/** Mindestverhältnis Abwassertank / Frischwassertank (70 %). */
export const MIN_GRAY_TO_FRESH_RATIO = 0.7;

/** Mindest-Innendurchmesser (mm) für drucklose Abwasserleitungen. */
export const MIN_GRAY_DRAIN_DIAMETER_MM = 19;

/** Maximal empfohlene Strömungsgeschwindigkeit in Druckleitungen (m/s). */
export const MAX_PRESSURE_PIPE_VELOCITY_MPS = 2.0;

/** Strukturierte Kanten-Daten einer Wasserleitung. */
export interface WaterPipeEdgeData {
  pipeType?: WaterPipeType;
  /** Innendurchmesser in mm (Standardreihe: 10, 12, 16, 19, 25). */
  innerDiameterMm?: number;
  /** Leitungslänge in Metern. */
  length?: number;
  [key: string]: unknown;
}

export type WaterPipeGraphEdge = Edge<WaterPipeEdgeData>;

export type WaterFindingSeverity = 'critical' | 'warning' | 'info';

export type WaterRuleId =
  | 'WATER-ORDER-PREFILTER'
  | 'WATER-ORDER-ACCUMULATOR'
  | 'WATER-TANK-CAPACITY-MISSING'
  | 'WATER-TANK-RATIO'
  | 'WATER-PIPE-DIAMETER-MISSING'
  | 'WATER-PIPE-DIAMETER-FLOW'
  | 'WATER-PIPE-DRAIN-DIAMETER'
  | 'WATER-PRESSURE-MISSING'
  | 'WATER-BOILER-OVERPRESSURE'
  | 'WATER-HOT-SEPARATION'
  | 'WATER-FROST-DRAIN-MISSING'
  | 'WATER-ENERGY-DUPLICATE';

export interface WaterFinding {
  id: string;
  ruleId: WaterRuleId;
  severity: WaterFindingSeverity;
  category: 'safety' | 'topology' | 'estimation';
  title: string;
  message: string;
  focusId?: string;
  focusType?: 'node' | 'edge';
  measuredValue?: string;
  expectedValue?: string;
  unit?: string;
  remedy?: string;
  /** true, wenn der Befund eine fehlende Eingabe meldet (Regel M). */
  unverified?: boolean;
}

export interface WaterVerificationSummary {
  freshTankLiters: number | null;
  grayTankLiters: number | null;
  /** Verhältnis Grauwasser / Frischwasser in Prozent (z. B. 80), oder null bei fehlenden Angaben. */
  tankRatioPercent: number | null;
  tankRatioOk: boolean | null;
  hasFrostDrain: boolean;
  frostDrainRequired: boolean;
  boilerPressureMismatch: {
    pumpBar: number;
    boilerMaxBar: number;
    boilerNodeId: string;
  } | null;
  syncedLoadAhPerDay: number;
}

export interface WaterVerificationReport {
  findings: readonly WaterFinding[];
  summary: WaterVerificationSummary;
}

export interface WaterVerificationInput {
  waterNodes: readonly Node[];
  waterEdges: readonly WaterPipeGraphEdge[];
  /** Optionale elektrische Knoten zur Duplikat-Erkennung bei aktivierter Pumpen-/Boiler-Kopplung. */
  electricNodes?: readonly Node[];
  /** Systemspannung für die Ah/Tag-Zusammenfassung (Standard: 12,8 V). */
  systemVoltage?: number;
}
