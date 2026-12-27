/**
 * lib/domain/electroblock.ts — Kanonischer Domänenvertrag für Werks-Elektroblöcke (EBL).
 *
 * Regel A (ARCH-001): Reines Domänenmodul ohne UI-/Store-/App-Importe.
 * Gemeinsame Quelle der Wahrheit für Schema (`lib/nodeSchema.ts`),
 * Defaults (`lib/domain/componentDefaults.ts`), EBL-Umrüstungsgenerator
 * (`lib/eblRetrofit.ts`), Verifikation (`lib/verify/graph.ts`),
 * Persistenz-/Import-Migration (`store/slices/persistence.ts`, `store/projectFile.ts`,
 * `lib/domain/customPresets.ts`) sowie Node-Karte und Inspektor.
 */

export const EBL_TRENNRELAIS_MODES = ['disabled', 'booster-loop', 'active'] as const;

export type ElectroblockTrennrelaisMode = (typeof EBL_TRENNRELAIS_MODES)[number];

export const EBL_SHUNT_ROUTINGS = ['external', 'internal'] as const;

export type ElectroblockShuntRouting = (typeof EBL_SHUNT_ROUTINGS)[number];

export const ELECTROBLOCK_DEFAULTS = {
  amps: 18,
  efficiency: 88,
  hasInternalTrennrelais: true,
  trennrelaisDisabled: false,
  trennrelaisMode: 'active' as ElectroblockTrennrelaisMode,
  hasInternalShunt: true,
  shuntRouting: 'external' as ElectroblockShuntRouting,
} as const;

const LEGACY_TRENNRELAIS_ALIASES: Readonly<Record<string, ElectroblockTrennrelaisMode>> = {
  bypassed: 'booster-loop',
};

const LEGACY_SHUNT_ROUTING_ALIASES: Readonly<Record<string, ElectroblockShuntRouting>> = {
  ebl_internal: 'internal',
};

/**
 * Normalisiert `trennrelaisMode` inkl. Legacy-Alias `'bypassed'` → `'booster-loop'`.
 * Unbekannte oder ungültige Werte liefern `undefined` (kein stiller Fallback).
 */
export function normalizeElectroblockTrennrelaisMode(
  value: unknown
): ElectroblockTrennrelaisMode | undefined {
  if (typeof value !== 'string') return undefined;
  if ((EBL_TRENNRELAIS_MODES as readonly string[]).includes(value)) {
    return value as ElectroblockTrennrelaisMode;
  }
  return LEGACY_TRENNRELAIS_ALIASES[value];
}

/**
 * Normalisiert `shuntRouting` inkl. Legacy-Alias `'ebl_internal'` → `'internal'`.
 * Unbekannte oder ungültige Werte liefern `undefined` (kein stiller Fallback).
 */
export function normalizeElectroblockShuntRouting(value: unknown): ElectroblockShuntRouting | undefined {
  if (typeof value !== 'string') return undefined;
  if ((EBL_SHUNT_ROUTINGS as readonly string[]).includes(value)) {
    return value as ElectroblockShuntRouting;
  }
  return LEGACY_SHUNT_ROUTING_ALIASES[value];
}

/**
 * Migriert bekannte Legacy-Enum-Aliase an Persistenz-/Import-Grenzen vor
 * `sanitizeNodeDataBySchema`.
 *
 * - Für andere Knotentypen als `'electroblock'` wird `data` unverändert zurückgegeben.
 * - Ungültige Werte bleiben unverändert stehen, damit `sanitizeNodeDataBySchema`
 *   sie gemäß Regel N strikt verwerfen und melden kann.
 * - Bei bereits kanonischen Daten wird die ursprüngliche Objektreferenz beibehalten.
 */
export function normalizeElectroblockNodeData(
  nodeType: string | null | undefined,
  data: Record<string, unknown>
): Record<string, unknown> {
  if (nodeType !== 'electroblock') return data;

  const rawTrennrelais = data.trennrelaisMode;
  const normalizedTrennrelais = normalizeElectroblockTrennrelaisMode(rawTrennrelais);
  const trennrelaisChanged = normalizedTrennrelais !== undefined && normalizedTrennrelais !== rawTrennrelais;

  const rawShunt = data.shuntRouting;
  const normalizedShunt = normalizeElectroblockShuntRouting(rawShunt);
  const shuntChanged = normalizedShunt !== undefined && normalizedShunt !== rawShunt;

  if (!trennrelaisChanged && !shuntChanged) return data;

  return {
    ...data,
    ...(trennrelaisChanged ? { trennrelaisMode: normalizedTrennrelais } : {}),
    ...(shuntChanged ? { shuntRouting: normalizedShunt } : {}),
  };
}
