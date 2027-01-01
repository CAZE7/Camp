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

import { useEffect, useRef, useSyncExternalStore } from 'react';

import type { BatteryChemistry } from '@/lib/batterySizing';
import type { InverterLoadCategory } from '@/lib/inverterSizing';
import type { LadeboosterChemistry } from '@/lib/ladeboosterSizing';
import type { SolarMonth, SolarRegionId } from '@/lib/solarIrradiance';

const URL_SYNC_DEBOUNCE_MS = 250;
const INVERTER_LOAD_PARAM_PATTERN = /^loads\[(\d+)\]\.(watts|loadCategory|surgeMultiplier|name)$/;

const KNOWN_CALCULATOR_QUERY_KEYS: ReadonlySet<string> = new Set([
  'currentA',
  'lengthM',
  'crossSectionMm2',
  'systemVoltageV',
  'dailyEnergyWh',
  'autonomyDays',
  'chemistry',
  'reservePercent',
  'yieldKwhPerKwpDay',
  'region',
  'month',
  'panelWatts',
  'deratePercent',
  'winterDesign',
  'winter',
  'batteryAh',
  'driveHours',
  'alternatorA',
  'vehicle',
  'heater',
  'insulationThicknessMm',
  'tempInsideC',
  'tempOutsideC',
  'windowAreaM2',
  'insulationCoveragePercent',
  'quickHeat',
]);

const subscribeNoop = () => () => {};
const getServerSearch = () => '';
const getClientSearch = () => (typeof window !== 'undefined' ? window.location.search : '');

function toQueryString(params: URLSearchParams): string {
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

/**
 * Führt Rechner-Query-Parameter mit bestehenden fremden Parametern
 * (z. B. `utm_*`, `fbclid`, `gclid`) zusammen. Veraltete bekannte Rechner-Keys
 * sowie `loads[n].*`-Einträge werden vorher entfernt, damit abgewählte optionale
 * Parameter nicht in der URL zurückbleiben.
 */
function mergeCalculatorQuerySearch(currentSearch: string, calculatorQuery: string): string {
  const merged = new URLSearchParams(currentSearch);
  for (const key of [...merged.keys()]) {
    if (KNOWN_CALCULATOR_QUERY_KEYS.has(key) || INVERTER_LOAD_PARAM_PATTERN.test(key)) {
      merged.delete(key);
    }
  }
  const nextParams = new URLSearchParams(calculatorQuery);
  for (const [key, value] of nextParams.entries()) {
    merged.set(key, value);
  }
  return toQueryString(merged);
}

function writeCalculatorQueryToUrl(queryString: string): void {
  if (typeof window === 'undefined') return;
  const nextSearch = mergeCalculatorQuerySearch(window.location.search, queryString);
  if (window.location.search === nextSearch) return;
  const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
  try {
    window.history.replaceState(window.history.state, '', nextUrl);
  } catch {
    // WebKit-History-Rate-Limits (`SecurityError`) oder gesperrte History-Umgebungen
    // dürfen den Rechner niemals zum Absturz bringen.
  }
}

/** Liest `window.location.search` hydration-sicher auf dem Client (`''` im SSR). */
export function useLocationSearch(): string {
  return useSyncExternalStore(subscribeNoop, getClientSearch, getServerSearch);
}

/**
 * Synchronisiert gültige Nutzereingaben debounced (250 ms) per `history.replaceState`
 * in die URL, ohne History-Einträge anzulegen, erst nach Hydration + Nutzereingabe,
 * unter Erhalt fremder Query-Parameter und mit Flush beim Unmount.
 */
export function useSyncCalculatorQuery(queryString: string | null, shouldSync: boolean): void {
  const timerRef = useRef<number | null>(null);
  const pendingQueryRef = useRef<string | null>(null);
  const mountedPathnameRef = useRef<string | null>(null);

  useEffect(() => {
    if (!shouldSync || queryString === null || typeof window === 'undefined') {
      pendingQueryRef.current = null;
      return;
    }

    pendingQueryRef.current = queryString;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      pendingQueryRef.current = null;
      writeCalculatorQueryToUrl(queryString);
    }, URL_SYNC_DEBOUNCE_MS);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [queryString, shouldSync]);

  useEffect(() => {
    mountedPathnameRef.current = typeof window !== 'undefined' ? window.location.pathname : null;
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (pendingQueryRef.current !== null) {
        const pendingQuery = pendingQueryRef.current;
        pendingQueryRef.current = null;
        if (
          typeof window !== 'undefined' &&
          (mountedPathnameRef.current === null || window.location.pathname === mountedPathnameRef.current)
        ) {
          writeCalculatorQueryToUrl(pendingQuery);
        }
      }
    };
  }, []);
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

export interface CableSizingQueryInput {
  currentA: number;
  lengthM: number;
  systemVoltageV: number;
}

export function serializeCableSizingQuery(values: CableSizingQueryInput): string {
  const params = new URLSearchParams();
  params.set('currentA', String(values.currentA));
  params.set('lengthM', String(values.lengthM));
  params.set('systemVoltageV', String(values.systemVoltageV));
  return toQueryString(params);
}

export interface VoltageDropQueryInput {
  currentA: number;
  lengthM: number;
  crossSectionMm2: number;
  systemVoltageV: number;
}

export function serializeVoltageDropQuery(values: VoltageDropQueryInput): string {
  const params = new URLSearchParams();
  params.set('currentA', String(values.currentA));
  params.set('lengthM', String(values.lengthM));
  params.set('crossSectionMm2', String(values.crossSectionMm2));
  params.set('systemVoltageV', String(values.systemVoltageV));
  return toQueryString(params);
}

export interface BatterySizingQueryInput {
  dailyEnergyWh: number;
  autonomyDays: number;
  systemVoltageV: number;
  chemistry: BatteryChemistry;
  reservePercent: number;
}

export function serializeBatterySizingQuery(values: BatterySizingQueryInput): string {
  const params = new URLSearchParams();
  params.set('dailyEnergyWh', String(values.dailyEnergyWh));
  params.set('autonomyDays', String(values.autonomyDays));
  params.set('systemVoltageV', String(values.systemVoltageV));
  params.set('chemistry', values.chemistry);
  params.set('reservePercent', String(values.reservePercent));
  return toQueryString(params);
}

export interface SolarSizingQueryInput {
  dailyEnergyWh: number;
  yieldKwhPerKwpDay?: number;
  region?: SolarRegionId;
  month?: SolarMonth;
  systemVoltageV: number;
  panelWatts: number;
  deratePercent: number;
  winterDesign?: boolean;
}

export function serializeSolarSizingQuery(values: SolarSizingQueryInput): string {
  const params = new URLSearchParams();
  params.set('dailyEnergyWh', String(values.dailyEnergyWh));
  if (values.region !== undefined) {
    params.set('region', values.region);
  }
  if (values.month !== undefined) {
    params.set('month', String(values.month));
  }
  if (values.yieldKwhPerKwpDay !== undefined) {
    params.set('yieldKwhPerKwpDay', String(values.yieldKwhPerKwpDay));
  }
  params.set('systemVoltageV', String(values.systemVoltageV));
  params.set('panelWatts', String(values.panelWatts));
  params.set('deratePercent', String(values.deratePercent));
  if (values.winterDesign !== undefined) {
    params.set('winterDesign', values.winterDesign ? 'true' : 'false');
  }
  return toQueryString(params);
}

export interface InverterLoadQueryInput {
  name?: string;
  watts: number;
  loadCategory: InverterLoadCategory;
  surgeMultiplier?: number;
}

export interface InverterSizingQueryInput {
  systemVoltageV: number;
  loads: readonly InverterLoadQueryInput[];
}

export function serializeInverterSizingQuery(values: InverterSizingQueryInput): string {
  const params = new URLSearchParams();
  params.set('systemVoltageV', String(values.systemVoltageV));
  values.loads.slice(0, MAX_HYDRATED_LOADS).forEach((load, index) => {
    params.set(`loads[${index}].watts`, String(load.watts));
    params.set(`loads[${index}].loadCategory`, load.loadCategory);
    if (load.surgeMultiplier !== undefined) {
      params.set(`loads[${index}].surgeMultiplier`, String(load.surgeMultiplier));
    }
    const trimmedName = load.name?.trim().slice(0, 60);
    if (trimmedName) {
      params.set(`loads[${index}].name`, trimmedName);
    }
  });
  return toQueryString(params);
}

export interface LadeboosterSizingQueryInput {
  batteryAh: number;
  chemistry: LadeboosterChemistry;
  driveHours: number;
  alternatorA: number;
}

export function serializeLadeboosterSizingQuery(values: LadeboosterSizingQueryInput): string {
  const params = new URLSearchParams();
  params.set('batteryAh', String(values.batteryAh));
  params.set('chemistry', values.chemistry);
  params.set('driveHours', String(values.driveHours));
  params.set('alternatorA', String(values.alternatorA));
  return toQueryString(params);
}

export interface HeizungQueryValues {
  vehicleId?: string;
  heaterId?: string;
  insulationThicknessMm?: number;
  tempInsideRaw?: string;
  tempOutsideRaw?: string;
  windowAreaRaw?: string;
  insulationCoverageRaw?: string;
  quickHeat?: boolean;
}

export function parseHeizungQuery(
  search: string,
  allowedVehicleIds: readonly string[],
  allowedHeaterIds: readonly string[],
  allowedThicknesses: readonly number[]
): HeizungQueryValues {
  if (!search) return {};
  const params = new URLSearchParams(search);
  const thicknessRaw = parseNumberEnumParam(params, 'insulationThicknessMm', allowedThicknesses);
  return {
    vehicleId: parseStringEnumParam(params.get('vehicle'), allowedVehicleIds),
    heaterId: parseStringEnumParam(params.get('heater'), allowedHeaterIds),
    insulationThicknessMm: thicknessRaw !== undefined ? Number(thicknessRaw) : undefined,
    tempInsideRaw: parseNumericParam(params, 'tempInsideC'),
    tempOutsideRaw: parseNumericParam(params, 'tempOutsideC'),
    windowAreaRaw: parseNumericParam(params, 'windowAreaM2'),
    insulationCoverageRaw: parseNumericParam(params, 'insulationCoveragePercent'),
    quickHeat: parseBooleanParam(params, 'quickHeat'),
  };
}

export interface HeizungQueryInput {
  vehicleId: string;
  heaterId: string;
  insulationThicknessMm: number;
  tempInsideC: number;
  tempOutsideC: number;
  windowAreaM2: number;
  insulationCoveragePercent: number;
  quickHeat: boolean;
}

export function serializeHeizungQuery(values: HeizungQueryInput): string {
  const params = new URLSearchParams();
  params.set('vehicle', values.vehicleId);
  params.set('heater', values.heaterId);
  params.set('insulationThicknessMm', String(values.insulationThicknessMm));
  params.set('tempInsideC', String(values.tempInsideC));
  params.set('tempOutsideC', String(values.tempOutsideC));
  params.set('windowAreaM2', String(values.windowAreaM2));
  params.set('insulationCoveragePercent', String(values.insulationCoveragePercent));
  params.set('quickHeat', values.quickHeat ? 'true' : 'false');
  return toQueryString(params);
}
