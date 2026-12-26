/**
 * lib/sizingHandoff.ts — Gemeinsames Übergabe-Modell zwischen Einzelrechnern,
 * Dach-Planer und 12V-Schaltplan (`/planer/`).
 *
 * Reine Domänenlogik ohne React-/Store-Abhängigkeit (Rule A & B).
 * Alle Werte aus localStorage werden defensiv geprüft (Rule N): ungültige
 * Felder werden verworfen, niemals still auf 0 gesetzt.
 */

import type { BatteryChemistry } from './batterySizing';
import type { CableSizing, VoltageDropResult } from './cableSizing';
import type { Node } from './domain/graph';
import { isHeaterConsumer } from './domain/heater';
import { LEGACY_PLANNER_STORAGE_KEY, PLANNER_STORAGE_KEY } from './storageKeys';

export interface BatteryHandoff {
  recommendedNominalAh: number;
  chemistry: BatteryChemistry;
  systemVoltageV: number;
  chargeCurrentA: number;
  dailyEnergyWh: number;
  autonomyDays: number;
  updatedAt: number;
}

export interface SolarHandoff {
  recommendedPeakWatts: number;
  panelWatts: number;
  panelCount: number;
  expectedChargeCurrentA: number;
  winterDesign: boolean;
  updatedAt: number;
}

export interface RoofSolarHandoff {
  totalWatts: number;
  panelCount: number;
  vehicleId?: string;
  updatedAt: number;
}

export type HeaterFuelType = 'Diesel' | 'Gas' | 'Elektro';

export interface HeaterHandoff {
  heaterId?: string;
  heaterName: string;
  heaterClassKw: number;
  fuelType: HeaterFuelType;
  heatLoadW: number;
  /** Elektrische 12-V-Aufnahme für den Schaltplan-Verbraucher (z. B. 40 W Gebläse/Pumpe). */
  electricWatts: number;
  updatedAt: number;
}

export interface VoltageDropHandoff {
  currentA: number;
  lengthM: number;
  crossSectionMm2: number;
  dropV: number;
  dropPercent: number;
  recommendedCrossSectionMm2: number | null;
  verdict: VoltageDropResult['verdict'];
  updatedAt: number;
}

export interface CableHandoff {
  currentA: number;
  lengthM: number;
  crossSectionMm2: number;
  fuseA: number | null;
  maxFuseA: number | null;
  voltageDropPercent: number;
  criterion: CableSizing['criterion'];
  updatedAt: number;
}

export interface InverterHandoff {
  continuousWatts: number;
  peakSurgeWatts: number;
  dcInputAmps: number;
  systemVoltageV: number;
  updatedAt: number;
}

export interface SizingHandoffState {
  battery?: BatteryHandoff;
  solar?: SolarHandoff;
  roofSolar?: RoofSolarHandoff;
  heater?: HeaterHandoff;
  inverter?: InverterHandoff;
  voltageDrop?: VoltageDropHandoff;
  cable?: CableHandoff;
}

export type SizingHandoffKey = keyof SizingHandoffState;

export const EMPTY_SIZING_HANDOFF: SizingHandoffState = {};

const VALID_CHEMISTRIES: ReadonlySet<string> = new Set(['LiFePO4', 'AGM', 'Gel', 'Blei']);
const VALID_FUEL_TYPES: ReadonlySet<string> = new Set(['Diesel', 'Gas', 'Elektro']);
const VALID_VERDICTS: ReadonlySet<string> = new Set(['ziel', 'planungsgrenze', 'verstoss', 'kritisch']);
const VALID_CRITERIA: ReadonlySet<string> = new Set(['voltageDrop', 'ampacity', 'standardMinimum']);

const isPositiveFinite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const isNonNegativeFinite = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function sanitizeBattery(raw: unknown): BatteryHandoff | undefined {
  if (!isRecord(raw)) return undefined;
  if (
    !isPositiveFinite(raw.recommendedNominalAh) ||
    typeof raw.chemistry !== 'string' ||
    !VALID_CHEMISTRIES.has(raw.chemistry) ||
    !isPositiveFinite(raw.systemVoltageV) ||
    !isNonNegativeFinite(raw.chargeCurrentA) ||
    !isPositiveFinite(raw.dailyEnergyWh) ||
    !isPositiveFinite(raw.autonomyDays) ||
    !isNonNegativeFinite(raw.updatedAt)
  ) {
    return undefined;
  }
  return {
    recommendedNominalAh: raw.recommendedNominalAh,
    chemistry: raw.chemistry as BatteryChemistry,
    systemVoltageV: raw.systemVoltageV,
    chargeCurrentA: raw.chargeCurrentA,
    dailyEnergyWh: raw.dailyEnergyWh,
    autonomyDays: raw.autonomyDays,
    updatedAt: raw.updatedAt,
  };
}

function sanitizeSolar(raw: unknown): SolarHandoff | undefined {
  if (!isRecord(raw)) return undefined;
  if (
    !isPositiveFinite(raw.recommendedPeakWatts) ||
    !isPositiveFinite(raw.panelWatts) ||
    !isPositiveFinite(raw.panelCount) ||
    !isNonNegativeFinite(raw.expectedChargeCurrentA) ||
    typeof raw.winterDesign !== 'boolean' ||
    !isNonNegativeFinite(raw.updatedAt)
  ) {
    return undefined;
  }
  return {
    recommendedPeakWatts: raw.recommendedPeakWatts,
    panelWatts: raw.panelWatts,
    panelCount: raw.panelCount,
    expectedChargeCurrentA: raw.expectedChargeCurrentA,
    winterDesign: raw.winterDesign,
    updatedAt: raw.updatedAt,
  };
}

function sanitizeRoofSolar(raw: unknown): RoofSolarHandoff | undefined {
  if (!isRecord(raw)) return undefined;
  if (
    !isPositiveFinite(raw.totalWatts) ||
    !isNonNegativeFinite(raw.panelCount) ||
    !isNonNegativeFinite(raw.updatedAt)
  ) {
    return undefined;
  }
  return {
    totalWatts: raw.totalWatts,
    panelCount: raw.panelCount,
    ...(typeof raw.vehicleId === 'string' && raw.vehicleId.length > 0 ? { vehicleId: raw.vehicleId } : {}),
    updatedAt: raw.updatedAt,
  };
}

function sanitizeHeater(raw: unknown): HeaterHandoff | undefined {
  if (!isRecord(raw)) return undefined;
  if (
    typeof raw.heaterName !== 'string' ||
    raw.heaterName.trim().length === 0 ||
    !isPositiveFinite(raw.heaterClassKw) ||
    typeof raw.fuelType !== 'string' ||
    !VALID_FUEL_TYPES.has(raw.fuelType) ||
    !isPositiveFinite(raw.heatLoadW) ||
    !isPositiveFinite(raw.electricWatts) ||
    !isNonNegativeFinite(raw.updatedAt)
  ) {
    return undefined;
  }
  return {
    ...(typeof raw.heaterId === 'string' && raw.heaterId.length > 0 ? { heaterId: raw.heaterId } : {}),
    heaterName: raw.heaterName,
    heaterClassKw: raw.heaterClassKw,
    fuelType: raw.fuelType as HeaterFuelType,
    heatLoadW: raw.heatLoadW,
    electricWatts: raw.electricWatts,
    updatedAt: raw.updatedAt,
  };
}

function sanitizeVoltageDrop(raw: unknown): VoltageDropHandoff | undefined {
  if (!isRecord(raw)) return undefined;
  const rec = raw.recommendedCrossSectionMm2;
  const validRec = rec === null || isPositiveFinite(rec);
  if (
    !isPositiveFinite(raw.currentA) ||
    !isPositiveFinite(raw.lengthM) ||
    !isPositiveFinite(raw.crossSectionMm2) ||
    !isNonNegativeFinite(raw.dropV) ||
    !isNonNegativeFinite(raw.dropPercent) ||
    !validRec ||
    typeof raw.verdict !== 'string' ||
    !VALID_VERDICTS.has(raw.verdict) ||
    !isNonNegativeFinite(raw.updatedAt)
  ) {
    return undefined;
  }
  return {
    currentA: raw.currentA,
    lengthM: raw.lengthM,
    crossSectionMm2: raw.crossSectionMm2,
    dropV: raw.dropV,
    dropPercent: raw.dropPercent,
    recommendedCrossSectionMm2: rec,
    verdict: raw.verdict as VoltageDropResult['verdict'],
    updatedAt: raw.updatedAt,
  };
}

function sanitizeCable(raw: unknown): CableHandoff | undefined {
  if (!isRecord(raw)) return undefined;
  const fuseA = raw.fuseA === null ? null : isPositiveFinite(raw.fuseA) ? raw.fuseA : undefined;
  const maxFuseA = raw.maxFuseA === null ? null : isPositiveFinite(raw.maxFuseA) ? raw.maxFuseA : undefined;
  if (
    !isPositiveFinite(raw.currentA) ||
    !isPositiveFinite(raw.lengthM) ||
    !isPositiveFinite(raw.crossSectionMm2) ||
    fuseA === undefined ||
    maxFuseA === undefined ||
    !isNonNegativeFinite(raw.voltageDropPercent) ||
    typeof raw.criterion !== 'string' ||
    !VALID_CRITERIA.has(raw.criterion) ||
    !isNonNegativeFinite(raw.updatedAt)
  ) {
    return undefined;
  }
  return {
    currentA: raw.currentA,
    lengthM: raw.lengthM,
    crossSectionMm2: raw.crossSectionMm2,
    fuseA,
    maxFuseA,
    voltageDropPercent: raw.voltageDropPercent,
    criterion: raw.criterion as CableSizing['criterion'],
    updatedAt: raw.updatedAt,
  };
}

function sanitizeInverter(raw: unknown): InverterHandoff | undefined {
  if (!isRecord(raw)) return undefined;
  if (
    !isPositiveFinite(raw.continuousWatts) ||
    !isPositiveFinite(raw.peakSurgeWatts) ||
    !isPositiveFinite(raw.dcInputAmps) ||
    !isPositiveFinite(raw.systemVoltageV) ||
    !isNonNegativeFinite(raw.updatedAt)
  ) {
    return undefined;
  }
  return {
    continuousWatts: raw.continuousWatts,
    peakSurgeWatts: raw.peakSurgeWatts,
    dcInputAmps: raw.dcInputAmps,
    systemVoltageV: raw.systemVoltageV,
    updatedAt: raw.updatedAt,
  };
}

/**
 * Validiert ein persistiertes `sizingHandoff`-Objekt defensiv (Rule N).
 * Ungültige Einträge werden entfernt, gültige bleiben unverändert erhalten.
 */
export function sanitizeSizingHandoff(raw: unknown): SizingHandoffState {
  if (!isRecord(raw)) return {};
  const out: SizingHandoffState = {};
  const battery = sanitizeBattery(raw.battery);
  if (battery) out.battery = battery;
  const solar = sanitizeSolar(raw.solar);
  if (solar) out.solar = solar;
  const roofSolar = sanitizeRoofSolar(raw.roofSolar);
  if (roofSolar) out.roofSolar = roofSolar;
  const heater = sanitizeHeater(raw.heater);
  if (heater) out.heater = heater;
  const inverter = sanitizeInverter(raw.inverter);
  if (inverter) out.inverter = inverter;
  const voltageDrop = sanitizeVoltageDrop(raw.voltageDrop);
  if (voltageDrop) out.voltageDrop = voltageDrop;
  const cable = sanitizeCable(raw.cable);
  if (cable) out.cable = cable;
  return out;
}

/** Zählt alle aktuell vorgemerkten Rechner-/Dach-Übergaben. */
export function countPendingHandoffs(handoff: SizingHandoffState | undefined): number {
  if (!handoff) return 0;
  let count = 0;
  if (handoff.battery) count += 1;
  if (handoff.roofSolar || handoff.solar) count += 1;
  if (handoff.heater) count += 1;
  if (handoff.inverter) count += 1;
  if (handoff.cable) count += 1;
  if (handoff.voltageDrop) count += 1;
  return count;
}

/**
 * Effektive Solarleistung für den Schaltplan: Dachbelegung (`roofSolar`) hat
 * Vorrang als physische Prüfung, es sei denn der Solarrechner wurde später
 * aktualisiert. Ohne `sizingHandoff` dient ein legacy `calculatedSolarWatts`
 * (> 0) als Fallback.
 */
export function effectiveSolarHandoff(
  handoff: SizingHandoffState | undefined,
  fallbackCalculatedSolarWatts = 0
): { watts: number; source: 'roofSolar' | 'solar' | 'legacyRoof' } | null {
  const roof = handoff?.roofSolar;
  const solar = handoff?.solar;
  if (roof && solar) {
    return roof.updatedAt >= solar.updatedAt
      ? { watts: roof.totalWatts, source: 'roofSolar' }
      : { watts: solar.recommendedPeakWatts, source: 'solar' };
  }
  if (roof) return { watts: roof.totalWatts, source: 'roofSolar' };
  if (solar) return { watts: solar.recommendedPeakWatts, source: 'solar' };
  if (Number.isFinite(fallbackCalculatedSolarWatts) && fallbackCalculatedSolarWatts > 0) {
    return { watts: fallbackCalculatedSolarWatts, source: 'legacyRoof' };
  }
  return null;
}

/** Summe der Solarleistung aller `solar`- und `roofSolar`-Knoten im Schaltplan (`null`, wenn kein Modul vorhanden). */
export function schematicSolarWattsOf(nodes: readonly Node[]): number | null {
  const solarNodes = nodes.filter((n) => n.type === 'solar' || n.type === 'roofSolar');
  if (solarNodes.length === 0) return null;
  return solarNodes.reduce((sum, n) => {
    const w = typeof n.data?.watts === 'number' && Number.isFinite(n.data.watts) ? n.data.watts : 0;
    return sum + w;
  }, 0);
}

/**
 * Liest die aktuelle Solarleistung des gespeicherten Schaltplans leichtgewichtig
 * aus dem Browser-Speicher, ohne den gesamten Planer-Store (ELK/Dagre/AutoWire)
 * in andere Routen wie `/tools/dach/` zu bundeln.
 */
export function readPersistedSchematicSolarWatts(storage?: Pick<Storage, 'getItem'> | null): number | null {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return null;
  try {
    const raw = store.getItem(PLANNER_STORAGE_KEY) ?? store.getItem(LEGACY_PLANNER_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !isRecord(parsed.state)) return null;
    const nodes = parsed.state.nodes;
    if (!Array.isArray(nodes)) return null;
    return schematicSolarWattsOf(nodes as Node[]);
  } catch {
    return null;
  }
}

/** Prüft, ob ein `consumer`-Knoten eine Standheizung darstellt. */
export function isHeaterConsumerNode(node: Pick<Node, 'type' | 'data'>): boolean {
  return isHeaterConsumer(node);
}

export interface UndersizedMpptFinding {
  nodeId: string;
  label: string;
  ratedAmps: number;
  requiredAmps: number;
}

/**
 * Findet MPPT-Laderegler im Schaltplan, deren (gemeinsamer) Nenn-Ladestrom
 * (`data.amps`) für die übernommene Solarleistung bei der Systemspannung nicht
 * ausreicht.
 */
export function findUndersizedMpptControllers(
  nodes: readonly Node[],
  solarWatts: number,
  systemVoltageV: number
): UndersizedMpptFinding[] {
  if (
    !Number.isFinite(solarWatts) ||
    solarWatts <= 0 ||
    !Number.isFinite(systemVoltageV) ||
    systemVoltageV <= 0
  ) {
    return [];
  }
  const mpptNodes = nodes.filter((node) => node.type === 'mpptController');
  if (mpptNodes.length === 0) return [];

  const requiredAmps = Math.ceil((solarWatts / systemVoltageV) * 10) / 10;
  const totalRatedAmps = mpptNodes.reduce((sum, node) => {
    const rated = typeof node.data?.amps === 'number' && Number.isFinite(node.data.amps) ? node.data.amps : 0;
    return sum + Math.max(0, rated);
  }, 0);

  if (totalRatedAmps >= requiredAmps) {
    return [];
  }

  const perControllerRequiredAmps = Math.ceil((requiredAmps / mpptNodes.length) * 10) / 10;
  const findings: UndersizedMpptFinding[] = [];
  for (const node of mpptNodes) {
    const rated = typeof node.data?.amps === 'number' && Number.isFinite(node.data.amps) ? node.data.amps : 0;
    if (rated < perControllerRequiredAmps) {
      const label =
        typeof node.data?.label === 'string' && node.data.label.trim().length > 0
          ? node.data.label
          : 'MPPT-Laderegler';
      findings.push({
        nodeId: node.id,
        label,
        ratedAmps: rated,
        requiredAmps: perControllerRequiredAmps,
      });
    }
  }
  return findings;
}
