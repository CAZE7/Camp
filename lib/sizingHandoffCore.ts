/**
 * lib/sizingHandoffCore.ts — Kern-Typen und defensive Validierung für
 * `sizingHandoff` (Rule A, B & N).
 *
 * Bewusst schlank gehalten, damit `lib/store.ts` auf leichtgewichtigen
 * Rechner-Seiten wie `/elektrik-planung/` keinen Planer-/Dach-Übergabe-Code
 * in das Initial-JS-Budget zieht. `lib/sizingHandoff.ts` re-exportiert alle
 * Symbole unverändert.
 */

import type { BatteryChemistry } from './batterySizing';
import type { CableSizing, VoltageDropResult } from './cableSizing';
import type { LadeboosterChemistry } from './ladeboosterSizing';
import { isSolarMonth, isSolarRegionId, type SolarMonth, type SolarRegionId } from './solarIrradiance';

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
  regionId?: SolarRegionId;
  month?: SolarMonth;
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
  /** Elektrische Betriebsaufnahme für den Schaltplan-Verbraucher (z. B. Gebläse/Pumpe). */
  electricWatts: number;
  /** Optionale unterstützte Bordnetzspannungen in Volt (z. B. [12] oder [12, 24]). */
  supportedVoltages?: readonly number[];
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
  systemVoltageV?: number;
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
  systemVoltageV?: number;
  updatedAt: number;
}

export interface InverterHandoff {
  continuousWatts: number;
  peakSurgeWatts: number;
  dcInputAmps: number;
  systemVoltageV: number;
  updatedAt: number;
}

export interface LadeboosterHandoff {
  sizedCurrentA: number;
  targetCurrentA: number;
  deviceClass: string;
  totalAlternatorLoadA: number;
  alternatorUtilizationPercent: number;
  alternatorA: number;
  batteryAh: number;
  chemistry: LadeboosterChemistry;
  driveHours: number;
  updatedAt: number;
}

export interface SizingHandoffState {
  battery?: BatteryHandoff;
  solar?: SolarHandoff;
  roofSolar?: RoofSolarHandoff;
  heater?: HeaterHandoff;
  inverter?: InverterHandoff;
  ladebooster?: LadeboosterHandoff;
  voltageDrop?: VoltageDropHandoff;
  cable?: CableHandoff;
}

export type SizingHandoffKey = keyof SizingHandoffState;

export const EMPTY_SIZING_HANDOFF: SizingHandoffState = {};

const VALID_CHEMISTRIES: ReadonlySet<string> = new Set(['LiFePO4', 'AGM', 'Gel', 'Blei']);
const VALID_LADEBOOSTER_CHEMISTRIES: ReadonlySet<string> = new Set(['lifepo4', 'lead']);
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
  const regionId = isSolarRegionId(raw.regionId) ? raw.regionId : undefined;
  const month = isSolarMonth(raw.month) ? raw.month : undefined;
  return {
    recommendedPeakWatts: raw.recommendedPeakWatts,
    panelWatts: raw.panelWatts,
    panelCount: raw.panelCount,
    expectedChargeCurrentA: raw.expectedChargeCurrentA,
    winterDesign: raw.winterDesign,
    ...(regionId !== undefined ? { regionId } : {}),
    ...(month !== undefined ? { month } : {}),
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
  const supportedVoltages =
    Array.isArray(raw.supportedVoltages) &&
    raw.supportedVoltages.length > 0 &&
    raw.supportedVoltages.every(isPositiveFinite)
      ? raw.supportedVoltages
      : undefined;
  return {
    ...(typeof raw.heaterId === 'string' && raw.heaterId.length > 0 ? { heaterId: raw.heaterId } : {}),
    heaterName: raw.heaterName,
    heaterClassKw: raw.heaterClassKw,
    fuelType: raw.fuelType as HeaterFuelType,
    heatLoadW: raw.heatLoadW,
    electricWatts: raw.electricWatts,
    ...(supportedVoltages ? { supportedVoltages } : {}),
    updatedAt: raw.updatedAt,
  };
}

function sanitizeVoltageDrop(raw: unknown): VoltageDropHandoff | undefined {
  if (!isRecord(raw)) return undefined;
  const rec = raw.recommendedCrossSectionMm2;
  const validRec = rec === null || isPositiveFinite(rec);
  const systemVoltageV =
    raw.systemVoltageV === undefined
      ? undefined
      : isPositiveFinite(raw.systemVoltageV)
        ? raw.systemVoltageV
        : null;
  if (
    !isPositiveFinite(raw.currentA) ||
    !isPositiveFinite(raw.lengthM) ||
    !isPositiveFinite(raw.crossSectionMm2) ||
    !isNonNegativeFinite(raw.dropV) ||
    !isNonNegativeFinite(raw.dropPercent) ||
    !validRec ||
    typeof raw.verdict !== 'string' ||
    !VALID_VERDICTS.has(raw.verdict) ||
    systemVoltageV === null ||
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
    ...(systemVoltageV !== undefined ? { systemVoltageV } : {}),
    updatedAt: raw.updatedAt,
  };
}

function sanitizeCable(raw: unknown): CableHandoff | undefined {
  if (!isRecord(raw)) return undefined;
  const fuseA = raw.fuseA === null ? null : isPositiveFinite(raw.fuseA) ? raw.fuseA : undefined;
  const maxFuseA = raw.maxFuseA === null ? null : isPositiveFinite(raw.maxFuseA) ? raw.maxFuseA : undefined;
  const systemVoltageV =
    raw.systemVoltageV === undefined
      ? undefined
      : isPositiveFinite(raw.systemVoltageV)
        ? raw.systemVoltageV
        : null;
  if (
    !isPositiveFinite(raw.currentA) ||
    !isPositiveFinite(raw.lengthM) ||
    !isPositiveFinite(raw.crossSectionMm2) ||
    fuseA === undefined ||
    maxFuseA === undefined ||
    !isNonNegativeFinite(raw.voltageDropPercent) ||
    typeof raw.criterion !== 'string' ||
    !VALID_CRITERIA.has(raw.criterion) ||
    systemVoltageV === null ||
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
    ...(systemVoltageV !== undefined ? { systemVoltageV } : {}),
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

function sanitizeLadebooster(raw: unknown): LadeboosterHandoff | undefined {
  if (!isRecord(raw)) return undefined;
  if (
    !isPositiveFinite(raw.sizedCurrentA) ||
    !isPositiveFinite(raw.targetCurrentA) ||
    typeof raw.deviceClass !== 'string' ||
    raw.deviceClass.trim().length === 0 ||
    !isPositiveFinite(raw.totalAlternatorLoadA) ||
    !isNonNegativeFinite(raw.alternatorUtilizationPercent) ||
    !isPositiveFinite(raw.alternatorA) ||
    !isPositiveFinite(raw.batteryAh) ||
    typeof raw.chemistry !== 'string' ||
    !VALID_LADEBOOSTER_CHEMISTRIES.has(raw.chemistry) ||
    !isPositiveFinite(raw.driveHours) ||
    !isNonNegativeFinite(raw.updatedAt)
  ) {
    return undefined;
  }
  return {
    sizedCurrentA: raw.sizedCurrentA,
    targetCurrentA: raw.targetCurrentA,
    deviceClass: raw.deviceClass.trim(),
    totalAlternatorLoadA: raw.totalAlternatorLoadA,
    alternatorUtilizationPercent: raw.alternatorUtilizationPercent,
    alternatorA: raw.alternatorA,
    batteryAh: raw.batteryAh,
    chemistry: raw.chemistry as LadeboosterChemistry,
    driveHours: raw.driveHours,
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
  const ladebooster = sanitizeLadebooster(raw.ladebooster);
  if (ladebooster) out.ladebooster = ladebooster;
  const voltageDrop = sanitizeVoltageDrop(raw.voltageDrop);
  if (voltageDrop) out.voltageDrop = voltageDrop;
  const cable = sanitizeCable(raw.cable);
  if (cable) out.cable = cable;
  return out;
}
