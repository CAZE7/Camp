/**
 * lib/domain/componentDefaults.ts
 *
 * Gemeinsame Startwerte für alle eingebauten Elektrik-Bauteile.
 *
 * Warum ein eigenes Modul in `lib/domain/` (ADR 0008 / ARCH-001):
 * Sowohl die Komponenten-Registry (`components/registry/builtinComponents.ts`)
 * als auch der Store (`store/slices/graphSlice.ts`) benötigen dieselben
 * Anfangswerte beim Platzieren neuer Bauteile. Ein Import der Registry aus dem
 * Store würde React-/Icon-Komponenten in die Store-Schicht ziehen; diese Datei
 * hält reine Daten ohne UI-Abhängigkeiten, damit Registry und `addNode` nicht
 * auseinanderdriften.
 */

import { DEFAULT_CONVERTER_EFFICIENCY_PERCENT } from './converterEfficiency';
import { ELECTROBLOCK_DEFAULTS } from './electroblock';
import { PRESET_MANAGED_KEYS_BY_TYPE, type HardwarePresetNodeType } from './hardwarePresetMetadata';

/** Übliche MPP-Betriebsspannung (V) zur Ableitung des Solar-Arbeitsstroms. */
export const DEFAULT_SOLAR_VOLTAGE = 18;

/** Berechnet den Solar-Arbeitsstrom (A) gerundet auf 0,1 A. */
export function solarAmpsForWatts(watts: number, voltage = DEFAULT_SOLAR_VOLTAGE): number {
  return Math.round((watts / voltage) * 10) / 10;
}

const DEFAULT_SOLAR_WATTS = 200;

/**
 * Reine Default-Werte für alle eingebauten Elektrik-Bauteiltypen mit
 * Startwerten (inkl. Alt-Typ `charger` sowie Platzierungsfeldern wie `hours`,
 * `hasRcd` und `continuousPower`).
 */
export const BUILTIN_COMPONENT_DEFAULTS = {
  battery: { capacity: 100, chemistry: 'LiFePO4' },
  powerstation: {
    capacityWh: 2048,
    chemistry: 'LiFePO4',
    nominalVoltage: 12.8,
    maxPvVoltage: 60,
    maxPvIsc: 15,
    maxDcInAmps: 50,
    maxDcOutAmps: 30,
    continuousPower: 2400,
    surgePower: 4800,
    idleWatts: 25,
    efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter,
    neutralEarthBond: 'never',
    hasRcd: false,
    hasTransferSwitch: false,
  },
  busbar: { role: 'positive', rating: 250 },
  fusedBusbar: {
    rating: 1000,
    slot1Rating: 250,
    slot1FuseType: 'mega',
    slot1Label: 'Wechselrichter',
    slot2Rating: 60,
    slot2FuseType: 'mega',
    slot2Label: 'Ladebooster',
    slot3Rating: 50,
    slot3FuseType: 'mega',
    slot3Label: 'MPPT Solar',
    slot4Rating: 40,
    slot4FuseType: 'mega',
    slot4Label: '12V Verbraucher',
  },
  consumer: { watts: 50, hours: 2 },
  mpptController: { amps: 30, efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.mpptController },
  dcdcCharger: { amps: 30, efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.dcdcCharger },
  acBatteryCharger: { amps: 20, efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.acBatteryCharger },
  charger: { amps: 10, efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.charger },
  solar: {
    watts: DEFAULT_SOLAR_WATTS,
    vmp: DEFAULT_SOLAR_VOLTAGE,
    amps: solarAmpsForWatts(DEFAULT_SOLAR_WATTS),
  },
  inverter: {
    watts: 1000,
    continuousPower: 1000,
    efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter,
    hasTransferSwitch: false,
  },
  consumer230v: { watts: 500, hours: 0.5 },
  fuse: { rating: 100 },
  mainSwitch: { rating: 250 },
  shunt: { rating: 500 },
  shorePower: { hasRcd: false },
  transferSwitch: { transferSwitchAmps: 16, interlocked: true },
  electroblock: {
    eblModel: 'Schaudt EBL 227',
    amps: ELECTROBLOCK_DEFAULTS.amps,
    efficiency: ELECTROBLOCK_DEFAULTS.efficiency,
    hasInternalTrennrelais: ELECTROBLOCK_DEFAULTS.hasInternalTrennrelais,
    trennrelaisDisabled: ELECTROBLOCK_DEFAULTS.trennrelaisDisabled,
    trennrelaisMode: ELECTROBLOCK_DEFAULTS.trennrelaisMode,
    hasInternalShunt: ELECTROBLOCK_DEFAULTS.hasInternalShunt,
    shuntRouting: ELECTROBLOCK_DEFAULTS.shuntRouting,
  },
  conduit: { conduitType: 'EN 20' },
} as const satisfies Record<string, Readonly<Record<string, unknown>>>;

export type DefaultedComponentType = keyof typeof BUILTIN_COMPONENT_DEFAULTS;

/**
 * Liefert die initialen `node.data`-Defaults für einen Bauteiltyp.
 *
 * Für `solar` wird bei explizit übergebener Leistung (`wattsOverride`) der
 * Arbeitsstrom `amps` konsistent aus `DEFAULT_SOLAR_VOLTAGE` (18 V) abgeleitet,
 * statt den 200-W-Standardstrom stehen zu lassen.
 */
export function getComponentDefaults(
  type: string,
  wattsOverride?: number
): Readonly<Record<string, unknown>> | undefined {
  if (!Object.prototype.hasOwnProperty.call(BUILTIN_COMPONENT_DEFAULTS, type)) {
    return undefined;
  }

  if (type === 'solar') {
    const panelWatts = wattsOverride ?? BUILTIN_COMPONENT_DEFAULTS.solar.watts;
    return {
      vmp: DEFAULT_SOLAR_VOLTAGE,
      amps: solarAmpsForWatts(panelWatts),
      watts: panelWatts,
    };
  }

  return BUILTIN_COMPONENT_DEFAULTS[type as DefaultedComponentType];
}

function positiveFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

/**
 * Liefert die beim Platzieren (`addNode`) anzuwendenden Standardwerte für
 * `node.data`:
 *
 * - Enthält `sanitizedInitial` eine nicht-leere `presetId`, werden alle
 *   preset-verwalteten Datenblatt-Schlüssel aus `PRESET_MANAGED_KEYS_BY_TYPE[type]`
 *   aus den generischen Defaults herausgefiltert, damit weggelassene
 *   Preset-Felder (z. B. `solar.amps` oder `inverter.hasTransferSwitch`) nicht
 *   durch generische Defaults überschrieben werden — identisch zu
 *   `buildHardwarePresetPatch`. Nicht-verwaltete Plan-Kontext-Defaults (z. B.
 *   `slot1Label`–`slot4Label` auf `fusedBusbar` oder `trennrelaisDisabled`,
 *   `trennrelaisMode`, `shuntRouting` auf `electroblock`) bleiben erhalten.
 * - Ausnahme `busbar`: Ist `role` im Preset nicht gesetzt, bleibt der
 *   Standardwert `'positive'` erhalten (Parität zu `buildHardwarePresetPatch`).
 * - Für Nicht-Preset-`solar`-Platzierungen mit explizit positiver `vmp` oder
 *   Legacy-`voltage` wird der Standard-Arbeitsstrom `amps` aus dieser Spannung
 *   statt pauschal aus `DEFAULT_SOLAR_VOLTAGE` (18 V) abgeleitet; bei reiner
 *   Legacy-`voltage` ohne `vmp` wird kein generisches `vmp: 18` injiziert.
 */
export function getPlacementDefaults(
  type: string,
  sanitizedInitial?: Readonly<Record<string, unknown>>,
  wattsOverride?: number
): Readonly<Record<string, unknown>> | undefined {
  if (!Object.prototype.hasOwnProperty.call(BUILTIN_COMPONENT_DEFAULTS, type)) {
    return undefined;
  }

  const hasPresetId =
    typeof sanitizedInitial?.presetId === 'string' && sanitizedInitial.presetId.trim() !== '';

  if (hasPresetId) {
    const baseDefaults = getComponentDefaults(type, wattsOverride);
    if (!baseDefaults) return undefined;

    const managedKeys = Object.prototype.hasOwnProperty.call(PRESET_MANAGED_KEYS_BY_TYPE, type)
      ? PRESET_MANAGED_KEYS_BY_TYPE[type as HardwarePresetNodeType]
      : undefined;

    if (!managedKeys || managedKeys.length === 0) {
      return baseDefaults;
    }

    const managedSet = new Set(managedKeys);
    const filtered: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(baseDefaults)) {
      if (managedSet.has(key)) continue;
      filtered[key] = value;
    }

    if (type === 'busbar' && sanitizedInitial?.role === undefined) {
      filtered.role = BUILTIN_COMPONENT_DEFAULTS.busbar.role;
    }

    return Object.keys(filtered).length > 0 ? filtered : undefined;
  }

  if (type === 'solar') {
    const initialWatts =
      typeof sanitizedInitial?.watts === 'number' && Number.isFinite(sanitizedInitial.watts)
        ? sanitizedInitial.watts
        : undefined;
    const panelWatts = wattsOverride ?? initialWatts ?? BUILTIN_COMPONENT_DEFAULTS.solar.watts;
    const explicitVmp = positiveFiniteNumber(sanitizedInitial?.vmp);
    const legacyVoltage =
      explicitVmp === undefined ? positiveFiniteNumber(sanitizedInitial?.voltage) : undefined;
    const voltageForAmps = explicitVmp ?? legacyVoltage ?? DEFAULT_SOLAR_VOLTAGE;

    if (legacyVoltage !== undefined) {
      return {
        amps: solarAmpsForWatts(panelWatts, voltageForAmps),
        watts: panelWatts,
      };
    }

    return {
      vmp: explicitVmp ?? DEFAULT_SOLAR_VOLTAGE,
      amps: solarAmpsForWatts(panelWatts, voltageForAmps),
      watts: panelWatts,
    };
  }

  return getComponentDefaults(type, wattsOverride);
}
