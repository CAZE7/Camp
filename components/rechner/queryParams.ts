'use client';

/**
 * components/rechner/queryParams.ts — Client-seitige Query-Parameter-Hydration
 * für alle sechs eigenständigen Elektro-Rechner.
 *
 * Parameter-Namen entsprechen exakt den Definitionen in
 * `scripts/data/datasets.ts` (`/data/capabilities.json`).
 *
 * Bewusst ohne Laufzeit-Importe aus `lib/batterySizing`, `lib/inverterSizing`
 * oder `lib/electrical`: jeder Rechner übergibt seine bereits importierte
 * Enum-Liste, damit keine fremden Rechenmodule in Seiten-Bundles landen
 * (`initial-js-budget` & `checkCalculatorBundles`).
 */

import { useSyncExternalStore } from 'react';

import type { BatteryChemistry } from '@/lib/batterySizing';
import type { InverterLoadCategory } from '@/lib/inverterSizing';
import type { LadeboosterChemistry } from '@/lib/ladeboosterSizing';
import type { SolarMonth, SolarRegionId } from '@/lib/solarIrradiance';

const subscribeNoop = () => () => {};
const getServerSearch = () => '';
const getClientSearch = () => (typeof window !== 'undefined' ? window.location.search : '');

/** Liest `window.location.search` hydration-sicher auf dem Client (`''` im SSR). */
export function useLocationSearch(): string {
  return useSyncExternalStore(subscribeNoop, getClientSearch, getServerSearch);
}

/**
 * Parst eine endliche Dezimalzahl aus einem Query-Parameter (akzeptiert `.` und `,`).
 * Ungültige oder nicht-numerische Werte liefern `undefined` (sicherer Fallback).
 */
function parseNumericParam(params: URLSearchParams, key: string): string | undefined {
  const raw = params.get(key);
  if (raw === null) return undefined;
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  const normalized = trimmed.replace(',', '.');
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return undefined;
  return normalized;
}

/** Parst einen numerischen Enum-Parameter gegen eine erlaubte Werteliste. */
function parseNumberEnumParam(
  params: URLSearchParams,
  key: string,
  allowedValues: readonly number[]
): string | undefined {
  const raw = params.get(key);
  if (raw === null) return undefined;
  const parsed = Number(raw.trim().replace(',', '.'));
  if (!Number.isFinite(parsed)) return undefined;
  return allowedValues.includes(parsed) ? String(parsed) : undefined;
}

/** Parst einen String-Enum-Parameter case-insensitiv gegen eine erlaubte Werteliste. */
function parseStringEnumParam<T extends string>(
  raw: string | null,
  allowedValues: readonly T[]
): T | undefined {
  if (raw === null) return undefined;
  const normalized = raw.trim().toLowerCase();
  return allowedValues.find((entry) => entry.toLowerCase() === normalized);
}

/** Parst einen booleschen Query-Parameter (`true`/`1` bzw. `false`/`0`). */
function parseBooleanParam(params: URLSearchParams, key: string): boolean | undefined {
  const raw = params.get(key);
  if (raw === null) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  return undefined;
}

export interface CableSizingQueryValues {
  currentRaw?: string;
  lengthRaw?: string;
  voltage?: string;
}

export function parseCableSizingQuery(
  search: string,
  allowedVoltages: readonly number[]
): CableSizingQueryValues {
  if (!search) return {};
  const params = new URLSearchParams(search);
  return {
    currentRaw: parseNumericParam(params, 'currentA'),
    lengthRaw: parseNumericParam(params, 'lengthM'),
    voltage: parseNumberEnumParam(params, 'systemVoltageV', allowedVoltages),
  };
}

export interface VoltageDropQueryValues {
  currentRaw?: string;
  lengthRaw?: string;
  crossSection?: string;
  voltage?: string;
}

export function parseVoltageDropQuery(
  search: string,
  allowedVoltages: readonly number[],
  allowedSections: readonly number[]
): VoltageDropQueryValues {
  if (!search) return {};
  const params = new URLSearchParams(search);
  return {
    currentRaw: parseNumericParam(params, 'currentA'),
    lengthRaw: parseNumericParam(params, 'lengthM'),
    crossSection: parseNumberEnumParam(params, 'crossSectionMm2', allowedSections),
    voltage: parseNumberEnumParam(params, 'systemVoltageV', allowedVoltages),
  };
}

export interface BatterySizingQueryValues {
  energyRaw?: string;
  daysRaw?: string;
  voltage?: string;
  chemistry?: BatteryChemistry;
  reserveRaw?: string;
}

export function parseBatterySizingQuery(
  search: string,
  allowedVoltages: readonly number[],
  allowedChemistries: readonly BatteryChemistry[]
): BatterySizingQueryValues {
  if (!search) return {};
  const params = new URLSearchParams(search);
  return {
    energyRaw: parseNumericParam(params, 'dailyEnergyWh'),
    daysRaw: parseNumericParam(params, 'autonomyDays'),
    voltage: parseNumberEnumParam(params, 'systemVoltageV', allowedVoltages),
    chemistry: parseStringEnumParam(params.get('chemistry'), allowedChemistries),
    reserveRaw: parseNumericParam(params, 'reservePercent'),
  };
}

export interface SolarSizingQueryValues {
  energyRaw?: string;
  yieldRaw?: string;
  voltage?: string;
  panelRaw?: string;
  derateRaw?: string;
  winter?: boolean;
  region?: SolarRegionId;
  month?: SolarMonth;
}

const DEFAULT_ALLOWED_SOLAR_REGIONS: readonly SolarRegionId[] = [
  'scandinavia',
  'northern_germany',
  'central_europe',
  'alpine',
  'southern_europe',
];

function parseMonthParam(params: URLSearchParams, key: string): SolarMonth | undefined {
  const raw = params.get(key);
  if (raw === null) return undefined;
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 12) return undefined;
  return parsed as SolarMonth;
}

export function parseSolarSizingQuery(
  search: string,
  allowedVoltages: readonly number[],
  allowedRegions: readonly SolarRegionId[] = DEFAULT_ALLOWED_SOLAR_REGIONS
): SolarSizingQueryValues {
  if (!search) return {};
  const params = new URLSearchParams(search);
  const winterDesignFlag = parseBooleanParam(params, 'winterDesign');
  const legacyWinterFlag = parseBooleanParam(params, 'winter');
  const winter = winterDesignFlag ?? legacyWinterFlag;

  const parsedRegion = parseStringEnumParam(params.get('region'), allowedRegions);
  const parsedMonth = parseMonthParam(params, 'month');

  // Abwärtskompatibilität: `winter=1` bzw. `winterDesign=true`/`1` ohne explizite
  // Region/Monat bildet auf Mitteleuropa Dezember (0,63 kWh/kWp/Tag) ab.
  const region: SolarRegionId | undefined = parsedRegion ?? (winter === true ? 'central_europe' : undefined);
  const month: SolarMonth | undefined = parsedMonth ?? (winter === true ? 12 : undefined);

  return {
    energyRaw: parseNumericParam(params, 'dailyEnergyWh'),
    yieldRaw: parseNumericParam(params, 'yieldKwhPerKwpDay'),
    voltage: parseNumberEnumParam(params, 'systemVoltageV', allowedVoltages),
    panelRaw: parseNumericParam(params, 'panelWatts'),
    derateRaw: parseNumericParam(params, 'deratePercent'),
    winter,
    ...(region !== undefined ? { region } : {}),
    ...(month !== undefined ? { month } : {}),
  };
}

export interface HydratedInverterLoadRow {
  id: number;
  name: string;
  wattsRaw: string;
  loadCategory: InverterLoadCategory;
  customMultiplierRaw: string;
}

export interface InverterSizingQueryValues {
  voltage?: string;
  appliances?: HydratedInverterLoadRow[];
}

const INVERTER_LOAD_PARAM_PATTERN = /^loads\[(\d+)\]\.(watts|loadCategory|surgeMultiplier|name)$/;
const MAX_HYDRATED_LOADS = 20;

export function parseInverterSizingQuery(
  search: string,
  allowedVoltages: readonly number[],
  allowedCategories: readonly InverterLoadCategory[]
): InverterSizingQueryValues {
  if (!search) return {};
  const params = new URLSearchParams(search);
  const voltage = parseNumberEnumParam(params, 'systemVoltageV', allowedVoltages);

  const indices = new Set<number>();
  for (const key of params.keys()) {
    const match = INVERTER_LOAD_PARAM_PATTERN.exec(key);
    if (!match) continue;
    const index = Number(match[1]);
    if (Number.isInteger(index) && index >= 0 && index < MAX_HYDRATED_LOADS) {
      indices.add(index);
    }
  }

  if (indices.size === 0) {
    return { voltage };
  }

  const sortedIndices = [...indices].sort((a, b) => a - b);
  const appliances: HydratedInverterLoadRow[] = [];

  for (const index of sortedIndices) {
    const wattsRaw = parseNumericParam(params, `loads[${index}].watts`);
    if (wattsRaw === undefined) continue;
    const loadCategory =
      parseStringEnumParam(params.get(`loads[${index}].loadCategory`), allowedCategories) ?? 'resistive';
    const customMultiplierRaw = parseNumericParam(params, `loads[${index}].surgeMultiplier`) ?? '';
    const nameRaw = params.get(`loads[${index}].name`)?.trim().slice(0, 60) ?? '';
    appliances.push({
      id: appliances.length + 1,
      name: nameRaw,
      wattsRaw,
      loadCategory,
      customMultiplierRaw,
    });
  }

  return {
    voltage,
    ...(appliances.length > 0 ? { appliances } : {}),
  };
}

export interface LadeboosterSizingQueryValues {
  batteryAhRaw?: string;
  chemistry?: LadeboosterChemistry;
  driveHoursRaw?: string;
  alternatorARaw?: string;
}

export function parseLadeboosterSizingQuery(
  search: string,
  allowedChemistries: readonly LadeboosterChemistry[]
): LadeboosterSizingQueryValues {
  if (!search) return {};
  const params = new URLSearchParams(search);
  return {
    batteryAhRaw: parseNumericParam(params, 'batteryAh'),
    chemistry: parseStringEnumParam(params.get('chemistry'), allowedChemistries),
    driveHoursRaw: parseNumericParam(params, 'driveHours'),
    alternatorARaw: parseNumericParam(params, 'alternatorA'),
  };
}
