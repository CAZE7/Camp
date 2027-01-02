'use client';

/**
 * components/rechner/cableSizingQueryParams.ts — Gemeinsame URL-Sync-Hooks und
 * Query-Parameter-Helfer für den Kabelquerschnitt-Rechner (`/elektrik-planung/`).
 *
 * Ausgelagert aus `queryParams.ts`, damit `/elektrik-planung/` im Erstaufbau
 * nicht die Parser/Serializer der übrigen fünf Rechner bündelt (`initial-js-budget`).
 * `queryParams.ts` re-exportiert alle öffentlichen Symbole unverändert.
 */

import { useEffect, useRef, useSyncExternalStore } from 'react';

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

export function toQueryString(params: URLSearchParams): string {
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
export function parseNumericParam(params: URLSearchParams, key: string): string | undefined {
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
export function parseNumberEnumParam(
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
