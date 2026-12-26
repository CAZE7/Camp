/**
 * lib/domain/customPresets.ts — Reine Daten- und Persistenzschicht für
 * benutzerdefinierte Hardware-Modelle (Eigene Modelle).
 *
 * Architekturregel (ARCH-001 / ADR 0008):
 * Dieses Modul liegt in `lib/domain/` und importiert ausschließlich aus `lib/`.
 * Jeder Patch wird über `sanitizeNodeDataBySchema` gegen das zentrale
 * Node-Schema validiert, bevor er gespeichert, geladen oder exportiert wird.
 */

import { isKnownNodeType, sanitizeNodeDataBySchema } from '../nodeSchema';
import { WATER_NODE_TYPES } from './connectionPolicy';

export const CUSTOM_PRESETS_STORAGE_KEY = 'camp-custom-hardware-presets-v1';

export type CustomPresetMode = 'electric' | 'water';

export interface CustomHardwarePreset {
  /** Eindeutige, stabile ID (`custom:<slug>-<suffix>`). */
  id: string;
  /** Kanonischer Node-Typ aus `NODE_DATA_SCHEMA`. */
  type: string;
  /** Betriebsart (`electric` oder `water`). */
  mode: CustomPresetMode;
  /** Anzeigename in der Sidebar und als Start-Label beim Platzieren. */
  label: string;
  /** Herstellername (für Suche & Markenfilter). */
  manufacturer: string;
  /** Modellbezeichnung. */
  model: string;
  /** Kompakte technische Eckdaten für die Katalogzeile. */
  specsSummary: string;
  /** Schemakonformer `node.data`-Patch. */
  data: Record<string, unknown>;
  /** Erstellungszeitpunkt (ISO-String). */
  createdAt: string;
}

const EPHEMERAL_NODE_FIELDS = new Set(['designator', 'starterAutoLayoutX', 'starterAutoLayoutY']);
const MAX_CUSTOM_PRESETS = 200;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const listeners = new Set<() => void>();

function notifyCustomPresetListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function defaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function cleanText(raw: unknown, maxLength: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ').slice(0, maxLength);
}

function slugify(value: string): string {
  const normalized = value
    .toLowerCase()
    .replace(/[äöüß]/g, (c) => ({ ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' })[c] ?? c)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return normalized || 'modell';
}

function inferModeForNodeType(nodeType: string): CustomPresetMode {
  return WATER_NODE_TYPES.includes(nodeType) ? 'water' : 'electric';
}

function formatNum(value: number): string {
  return Number.isInteger(value) ? String(value) : String(value).replace('.', ',');
}

/** Erzeugt eine kompakte technische Eckdaten-Zeile aus schemakonformen Node-Daten. */
export function summarizeNodeSpecs(type: string, data: Record<string, unknown>): string {
  const parts: string[] = [];
  const num = (key: string): number | null =>
    typeof data[key] === 'number' && Number.isFinite(data[key]) && (data[key] as number) > 0
      ? (data[key] as number)
      : null;

  switch (type) {
    case 'battery': {
      const voltage = num('nominalVoltage');
      const capacity = num('capacity');
      const bms = num('bmsContinuousDischarge');
      if (voltage !== null) parts.push(`${formatNum(voltage)} V`);
      if (capacity !== null) parts.push(`${formatNum(capacity)} Ah`);
      if (typeof data.chemistry === 'string' && data.chemistry) parts.push(data.chemistry);
      if (bms !== null) parts.push(`${formatNum(bms)} A BMS`);
      break;
    }
    case 'busbar': {
      const rating = num('rating');
      if (data.role === 'dual') parts.push('Zweipolig (+/-)');
      else if (data.role === 'positive') parts.push('Plus (+)');
      else if (data.role === 'negative') parts.push('Minus (−)');
      if (rating !== null) parts.push(`${formatNum(rating)} A`);
      if (data.fused === true) {
        const slots = num('fuseSlots');
        const fuseType = typeof data.fuseType === 'string' ? data.fuseType.toUpperCase() : '';
        const branchA = num('branchFuseRating');
        const fuseSummary = [
          slots !== null ? `${formatNum(slots)}×` : '',
          branchA !== null ? `${formatNum(branchA)} A` : '',
          fuseType,
        ]
          .filter(Boolean)
          .join(' ');
        parts.push(fuseSummary || 'Abgesichert');
      }
      break;
    }
    case 'shunt':
    case 'mainSwitch':
    case 'fuse': {
      const rating = num('rating');
      if (rating !== null) parts.push(`${formatNum(rating)} A`);
      if (typeof data.fuseType === 'string' && data.fuseType) parts.push(data.fuseType.toUpperCase());
      break;
    }
    case 'mpptController':
    case 'dcdcCharger':
    case 'acBatteryCharger':
    case 'charger': {
      const amps = num('amps');
      const maxPv = num('maxPvVoltage');
      if (maxPv !== null) parts.push(`${formatNum(maxPv)} V PV`);
      if (amps !== null) parts.push(`${formatNum(amps)} A`);
      break;
    }
    case 'inverter': {
      const power = num('continuousPower') ?? num('watts');
      const chargerAmps = num('chargerAmps');
      if (power !== null) parts.push(`${formatNum(power)} W`);
      if (chargerAmps !== null) parts.push(`${formatNum(chargerAmps)} A Lader`);
      break;
    }
    case 'transferSwitch': {
      const amps = num('transferSwitchAmps');
      if (amps !== null) parts.push(`${formatNum(amps)} A ATS`);
      break;
    }
    default: {
      const watts = num('watts');
      const amps = num('amps');
      const rating = num('rating');
      if (watts !== null) parts.push(`${formatNum(watts)} W`);
      if (amps !== null) parts.push(`${formatNum(amps)} A`);
      if (rating !== null) parts.push(`${formatNum(rating)} A`);
      break;
    }
  }

  return parts.length > 0 ? parts.join(' · ') : 'Eigenes Modell';
}

function stripEphemeralFields(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (EPHEMERAL_NODE_FIELDS.has(key)) continue;
    if (value === undefined) continue;
    out[key] = value;
  }
  return out;
}

/**
 * Prüft und bereinigt ein rohes Custom-Preset-Objekt gegen `NODE_DATA_SCHEMA`.
 * Liefert `null`, wenn Pflichtfelder fehlen oder der Bauteiltyp unbekannt ist.
 */
export function sanitizeCustomPreset(raw: unknown): CustomHardwarePreset | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = cleanText(obj.id, 100);
  const type = cleanText(obj.type, 64);
  const label = cleanText(obj.label, 120);
  if (!id || !type || !label || !isKnownNodeType(type)) return null;

  const expectedMode = inferModeForNodeType(type);
  const mode: CustomPresetMode = obj.mode === 'water' || obj.mode === 'electric' ? obj.mode : expectedMode;
  if (mode !== expectedMode) return null;

  const manufacturer = cleanText(obj.manufacturer, 80) || 'Eigenes Modell';
  const model = cleanText(obj.model, 100) || label;
  const rawData =
    obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
      ? (obj.data as Record<string, unknown>)
      : {};
  const cleaned = stripEphemeralFields(rawData);
  const { data: sanitized } = sanitizeNodeDataBySchema(type, {
    ...cleaned,
    presetId: id,
    manufacturer,
    model,
  });

  const specsSummary = cleanText(obj.specsSummary, 140) || summarizeNodeSpecs(type, sanitized);
  const createdAt =
    typeof obj.createdAt === 'string' && obj.createdAt.trim() !== ''
      ? obj.createdAt.trim()
      : new Date(0).toISOString();

  return {
    id,
    type,
    mode,
    label,
    manufacturer,
    model,
    specsSummary,
    data: sanitized,
    createdAt,
  };
}

/** Bereinigt eine Liste roher Custom Presets, entfernt Duplikate und zählt verworfene Einträge. */
export function sanitizeCustomPresetList(raw: unknown): {
  presets: CustomHardwarePreset[];
  droppedCount: number;
} {
  if (!Array.isArray(raw)) return { presets: [], droppedCount: raw === undefined ? 0 : 1 };
  const seen = new Set<string>();
  const presets: CustomHardwarePreset[] = [];
  let droppedCount = 0;
  for (const entry of raw) {
    if (presets.length >= MAX_CUSTOM_PRESETS) {
      droppedCount += 1;
      continue;
    }
    const clean = sanitizeCustomPreset(entry);
    if (!clean || seen.has(clean.id)) {
      droppedCount += 1;
      continue;
    }
    seen.add(clean.id);
    presets.push(clean);
  }
  return { presets, droppedCount };
}

/** Erzeugt ein neues schemakonformes Custom Preset aus einem platzierten Canvas-Knoten. */
export function buildCustomPresetFromNode(input: {
  type: string | undefined;
  data?: Record<string, unknown>;
  label: string;
  manufacturer?: string;
  model?: string;
  id?: string;
  createdAt?: string;
}): CustomHardwarePreset | null {
  const type = cleanText(input.type, 64);
  const label = cleanText(input.label, 120);
  if (!type || !label || !isKnownNodeType(type)) return null;
  const manufacturer = cleanText(input.manufacturer, 80) || 'Eigenes Modell';
  const model = cleanText(input.model, 100) || label;
  const now = input.createdAt ?? new Date().toISOString();
  const id =
    cleanText(input.id, 100) ||
    `custom:${slugify(label)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const sourceData = stripEphemeralFields(input.data ?? {});
  const { data: sanitized } = sanitizeNodeDataBySchema(type, {
    ...sourceData,
    label,
    presetId: id,
    manufacturer,
    model,
  });

  return sanitizeCustomPreset({
    id,
    type,
    mode: inferModeForNodeType(type),
    label,
    manufacturer,
    model,
    specsSummary: summarizeNodeSpecs(type, sanitized),
    data: sanitized,
    createdAt: now,
  });
}

function writeCustomPresets(presets: readonly CustomHardwarePreset[], storage?: StorageLike | null): void {
  const target = storage === undefined ? defaultStorage() : storage;
  if (!target) return;
  try {
    target.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // Quota oder gesperrter Speicher — kein Absturz.
  }
}

/** Lädt alle gespeicherten eigenen Modelle aus `localStorage`. */
export function loadCustomPresets(storage?: Pick<Storage, 'getItem'> | null): CustomHardwarePreset[] {
  const target = storage === undefined ? defaultStorage() : storage;
  if (!target) return [];
  try {
    const raw = target.getItem(CUSTOM_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return sanitizeCustomPresetList(parsed).presets;
  } catch {
    return [];
  }
}

/** Speichert oder aktualisiert ein eigenes Modell in `localStorage`. */
export function saveCustomPreset(
  preset: CustomHardwarePreset,
  storage?: StorageLike | null
): CustomHardwarePreset[] {
  const clean = sanitizeCustomPreset(preset);
  const current = loadCustomPresets(storage);
  if (!clean) return current;
  const next = [clean, ...current.filter((item) => item.id !== clean.id)].slice(0, MAX_CUSTOM_PRESETS);
  writeCustomPresets(next, storage);
  notifyCustomPresetListeners();
  return next;
}

/** Benennt ein eigenes Modell um und aktualisiert Label + Daten-Patch. */
export function renameCustomPreset(
  id: string,
  nextLabel: string,
  storage?: StorageLike | null
): CustomHardwarePreset[] {
  const trimmed = cleanText(nextLabel, 120);
  const current = loadCustomPresets(storage);
  if (!trimmed) return current;
  const next = current.map((item) => {
    if (item.id !== id) return item;
    const updated = sanitizeCustomPreset({
      ...item,
      label: trimmed,
      data: { ...item.data, label: trimmed },
    });
    return updated ?? item;
  });
  writeCustomPresets(next, storage);
  notifyCustomPresetListeners();
  return next;
}

/** Entfernt ein eigenes Modell anhand seiner ID. */
export function deleteCustomPreset(id: string, storage?: StorageLike | null): CustomHardwarePreset[] {
  const current = loadCustomPresets(storage);
  const next = current.filter((item) => item.id !== id);
  if (next.length === current.length) return current;
  writeCustomPresets(next, storage);
  notifyCustomPresetListeners();
  return next;
}

/**
 * Fügt aus einer Projektdatei importierte eigene Modelle mit dem lokalen Bestand zusammen.
 * Bereits lokal vorhandene IDs bleiben unverändert, neue IDs werden ergänzt.
 */
export function mergeImportedCustomPresets(
  incoming: readonly CustomHardwarePreset[],
  storage?: StorageLike | null
): CustomHardwarePreset[] {
  const current = loadCustomPresets(storage);
  if (incoming.length === 0) return current;
  const byId = new Map<string, CustomHardwarePreset>();
  for (const item of current) byId.set(item.id, item);
  let changed = false;
  for (const entry of incoming) {
    const clean = sanitizeCustomPreset(entry);
    if (!clean || byId.has(clean.id)) continue;
    byId.set(clean.id, clean);
    changed = true;
  }
  if (!changed) return current;
  const next = Array.from(byId.values()).slice(0, MAX_CUSTOM_PRESETS);
  writeCustomPresets(next, storage);
  notifyCustomPresetListeners();
  return next;
}

/**
 * Extrahiert alle eigenen Modelle, die von mindestens einem Knoten des Plans
 * über `data.presetId` referenziert werden — für den portablen Projektdatei-Export.
 */
export function extractUsedCustomPresets(
  nodes: readonly { data?: Record<string, unknown> }[],
  customPresets: readonly CustomHardwarePreset[]
): CustomHardwarePreset[] {
  if (nodes.length === 0 || customPresets.length === 0) return [];
  const usedIds = new Set<string>();
  for (const node of nodes) {
    const presetId = node.data?.presetId;
    if (typeof presetId === 'string' && presetId.trim() !== '') {
      usedIds.add(presetId);
    }
  }
  if (usedIds.size === 0) return [];
  return customPresets.filter((preset) => usedIds.has(preset.id));
}

/** Abonniert Änderungen am lokalen Custom-Preset-Bestand (inkl. Cross-Tab `storage`-Event). */
export function subscribeCustomPresets(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CUSTOM_PRESETS_STORAGE_KEY) {
      listener();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}
