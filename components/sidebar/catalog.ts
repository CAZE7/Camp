import React, { useSyncExternalStore } from 'react';
import {
  Droplets,
  CookingPot,
  Coffee,
  Refrigerator,
  Flame,
  Fan,
  Lightbulb,
  Laptop,
  Smartphone,
  Box,
} from 'lucide-react';
import {
  getComponentSpec,
  listHardwarePresets,
  listSelectableSpecs,
  type ComponentSpec,
  type HardwarePreset,
} from '../registry';
import {
  loadCustomPresets,
  subscribeCustomPresets,
  type CustomHardwarePreset,
} from '../../lib/domain/customPresets';
import type { NodeDataPatch } from '../nodes/types';

export type Comp = {
  type: string;
  label: string;
  category: string;
  description: string;
  icon: React.ElementType;
  watts?: number;
  /** Optionale Preset-ID für kuratierte Hardware-Modelle. */
  presetId?: string;
  /** Kennzeichnet benutzerdefinierte lokale Modelle (Eigene Modelle). */
  isCustomPreset?: boolean;
  /** Herstellername (für Suche und Markenfilter). */
  manufacturer?: string;
  /** Modellbezeichnung laut Datenblatt. */
  model?: string;
  /** Kompakte Eckdaten-Zeile für die Kataloganzeige und Suche. */
  specsSummary?: string;
  /** Unterstützte Systemspannungen in Volt (z. B. `[12]`). */
  supportedVoltages?: readonly number[];
  /** Markiert Presets, deren Nennspannung nicht zur aktiven Systemspannung passt. */
  voltageMismatch?: boolean;
  /** Vollständiger Datenblatt-Patch für `node.data` beim Platzieren. */
  data?: Readonly<NodeDataPatch>;
};

/**
 * Bauteil-Katalog aus der Registry (K4).
 *
 * Vorher standen Label, Kategorie, Beschreibung und Icon hier — und dieselben
 * Labels nochmal in der Stückliste. Jetzt gibt es eine Quelle:
 * `components/registry`. Ein dort registriertes Bauteil erscheint
 * automatisch in dieser Liste.
 */
const toComp = (spec: ComponentSpec): Comp => ({
  type: spec.id,
  label: spec.label,
  category: spec.category,
  description: spec.description,
  icon: spec.icon,
});

/**
 * Der Katalog wird bei jedem Rendern aus der Registry gelesen, nicht einmalig
 * beim Laden des Moduls. Sonst wäre ein nachträglich registriertes Bauteil
 * (Plugin, Test, künftige Lazy-Registrierung) unsichtbar — genau das hat der
 * Registry-Test aufgedeckt.
 */
export const useComponentCatalog = (mode: 'electric' | 'water'): Comp[] =>
  React.useMemo(() => listSelectableSpecs(mode).map(toComp), [mode]);

export interface HardwarePresetCatalogOptions {
  /** Aktive Systemspannung des Plans (12, 24 oder 48 V). */
  systemVoltage?: number;
  /** Inkompatible Presets (z. B. 12-V-Modelle im 24-/48-V-Plan) trotzdem einblenden. */
  includeIncompatible?: boolean;
}

export function isPresetCompatibleWithVoltage(
  supportedVoltages: readonly number[] | undefined,
  systemVoltage: number
): boolean {
  if (!supportedVoltages || supportedVoltages.length === 0) return true;
  return supportedVoltages.includes(systemVoltage);
}

const toPresetComp = (preset: HardwarePreset, voltageMismatch = false): Comp => {
  const spec = getComponentSpec(preset.type);
  const watts = typeof preset.data.watts === 'number' ? preset.data.watts : undefined;
  return {
    type: preset.type,
    label: preset.label,
    category: preset.category,
    description: preset.description,
    icon: spec?.icon ?? Box,
    ...(watts !== undefined ? { watts } : {}),
    presetId: preset.id,
    manufacturer: preset.manufacturer,
    model: preset.model,
    specsSummary: preset.specsSummary,
    ...(preset.supportedVoltages ? { supportedVoltages: preset.supportedVoltages } : {}),
    ...(voltageMismatch ? { voltageMismatch: true } : {}),
    data: preset.data,
  };
};

/**
 * Kuratierte Hardware-Presets für die aktive Betriebsart — liegen bewusst
 * über der Registry, ohne doppelte React-Flow-Node-Typen zu registrieren.
 * Filtert in 24-/48-V-Plänen inkompatible 12-V-Presets standardmäßig aus.
 */
export const useHardwarePresetCatalog = (
  mode: 'electric' | 'water',
  options?: HardwarePresetCatalogOptions
): Comp[] => {
  const systemVoltage = options?.systemVoltage ?? 12;
  const includeIncompatible = options?.includeIncompatible ?? false;
  return React.useMemo(() => {
    const presets = listHardwarePresets(mode);
    if (mode !== 'electric') {
      return presets.map((preset) => toPresetComp(preset, false));
    }
    const result: Comp[] = [];
    for (const preset of presets) {
      const compatible = isPresetCompatibleWithVoltage(preset.supportedVoltages, systemVoltage);
      if (!compatible && !includeIncompatible) continue;
      result.push(toPresetComp(preset, !compatible));
    }
    return result;
  }, [mode, systemVoltage, includeIncompatible]);
};

const EMPTY_CUSTOM_PRESETS: readonly CustomHardwarePreset[] = [];
let cachedCustomPresetsRaw: string | null | undefined;
let cachedCustomPresetsList: readonly CustomHardwarePreset[] = EMPTY_CUSTOM_PRESETS;

function getCustomPresetsSnapshot(): readonly CustomHardwarePreset[] {
  if (typeof window === 'undefined') return EMPTY_CUSTOM_PRESETS;
  let raw: string | null;
  try {
    raw = window.localStorage.getItem('camp-custom-hardware-presets-v1');
  } catch {
    return EMPTY_CUSTOM_PRESETS;
  }
  if (raw === cachedCustomPresetsRaw) return cachedCustomPresetsList;
  cachedCustomPresetsRaw = raw;
  cachedCustomPresetsList = loadCustomPresets();
  return cachedCustomPresetsList;
}

const getServerCustomPresetsSnapshot = (): readonly CustomHardwarePreset[] => EMPTY_CUSTOM_PRESETS;

const toCustomPresetComp = (preset: CustomHardwarePreset): Comp => {
  const spec = getComponentSpec(preset.type);
  const watts = typeof preset.data.watts === 'number' ? preset.data.watts : undefined;
  return {
    type: preset.type,
    label: preset.label,
    category: 'Eigene Modelle',
    description: `${preset.manufacturer} · ${preset.model}`,
    icon: spec?.icon ?? Box,
    ...(watts !== undefined ? { watts } : {}),
    presetId: preset.id,
    isCustomPreset: true,
    manufacturer: preset.manufacturer,
    model: preset.model,
    specsSummary: preset.specsSummary,
    data: preset.data as Readonly<NodeDataPatch>,
  };
};

/**
 * Benutzerdefinierte lokale Hardware-Modelle („Eigene Modelle“) für die
 * aktive Betriebsart, reaktiv synchronisiert mit `localStorage`.
 */
export const useCustomPresetCatalog = (mode: 'electric' | 'water'): Comp[] => {
  const allPresets = useSyncExternalStore(
    subscribeCustomPresets,
    getCustomPresetsSnapshot,
    getServerCustomPresetsSnapshot
  );
  return React.useMemo(
    () => allPresets.filter((preset) => preset.mode === mode).map(toCustomPresetComp),
    [allPresets, mode]
  );
};

/**
 * Suchabgleich über Bezeichnung, Beschreibung, Hersteller, Modell, Eckdaten
 * und Kategorie (case-insensitive, Token-basiert bei mehreren Suchwörtern).
 */
export const matchesCatalogSearch = (item: Comp, rawQuery: string): boolean => {
  const normalized = rawQuery.trim().toLowerCase();
  if (normalized === '') return true;
  const haystack = [
    item.label,
    item.description,
    item.manufacturer ?? '',
    item.model ?? '',
    item.specsSummary ?? '',
    item.category,
  ]
    .join(' ')
    .toLowerCase();
  const tokens = normalized.split(/\s+/);
  return tokens.every((token) => haystack.includes(token));
};

/**
 * Geräte-Vorlagen sind KEINE eigenen Bauteiltypen, sondern vorbelegte
 * Varianten vorhandener Typen (gleicher `type`, anderer Name und Wattwert).
 * Sie bleiben deshalb bewusst eine eigene Liste — eine Registrierung als
 * Bauteil würde doppelte IDs erzeugen.
 */
export const deviceAssistant: Comp[] = [
  {
    type: 'consumer230v',
    label: 'Induktionskochfeld',
    watts: 2000,
    category: 'Geräte-Vorlagen',
    description: 'Typischer starker 230-V-Verbraucher.',
    icon: CookingPot,
  },
  {
    type: 'consumer230v',
    label: 'Kaffeemaschine',
    watts: 1500,
    category: 'Geräte-Vorlagen',
    description: 'Typischer kurzzeitiger 230-V-Verbraucher.',
    icon: Coffee,
  },
  {
    type: 'consumer',
    label: 'Kompressorkühlschrank',
    watts: 60,
    category: 'Geräte-Vorlagen',
    description: 'Effizienter 12-V-Kühlschrank.',
    icon: Refrigerator,
  },
  {
    type: 'consumer',
    label: 'Standheizung',
    watts: 40,
    category: 'Geräte-Vorlagen',
    description: '12-V-Strombedarf einer Dieselheizung.',
    icon: Flame,
  },
  {
    type: 'consumer',
    label: 'Dachventilator',
    watts: 30,
    category: 'Geräte-Vorlagen',
    description: 'Belüftung für den Wohnraum.',
    icon: Fan,
  },
  {
    type: 'consumer',
    label: 'LED-Beleuchtung',
    watts: 20,
    category: 'Geräte-Vorlagen',
    description: 'Sparsame 12-V-Beleuchtung.',
    icon: Lightbulb,
  },
  {
    type: 'consumer230v',
    label: 'Satelliten-Internet',
    watts: 50,
    category: 'Geräte-Vorlagen',
    description: 'Internet-Hardware mit Netzteil.',
    icon: Box,
  },
  {
    type: 'consumer230v',
    label: 'Laptop-Ladegerät',
    watts: 65,
    category: 'Geräte-Vorlagen',
    description: '230-V-Netzteil für einen Laptop.',
    icon: Laptop,
  },
  {
    type: 'consumer',
    label: 'Handyladegerät',
    watts: 18,
    category: 'Geräte-Vorlagen',
    description: 'USB-Ladeanschluss im 12-V-Netz.',
    icon: Smartphone,
  },
  {
    type: 'consumer',
    label: 'Elektrische Wasserpumpe',
    watts: 40,
    category: 'Geräte-Vorlagen',
    description: 'Stromanschluss der Wasserpumpe.',
    icon: Droplets,
  },
];

export const DEFAULT_OPEN_CATEGORY: Record<'electric' | 'water', string> = {
  electric: 'Strom speichern',
  water: 'Speichern',
};

/**
 * Gruppierung nach Kategorie — reine Funktion, damit die Sidebar-Schale
 * schlank bleibt und die Gruppierung separat testbar ist. Die Reihenfolge
 * folgt dem Erstauftreten (Insertion Order) im gefilterten Katalog.
 */
export const groupByCategory = (
  components: Comp[]
): {
  categories: string[];
  byCategory: Record<string, Comp[]>;
} => {
  const categories: string[] = [];
  const byCategory: Record<string, Comp[]> = {};
  for (const component of components) {
    const existing = byCategory[component.category];
    if (!existing) {
      byCategory[component.category] = [component];
      categories.push(component.category);
    } else {
      existing.push(component);
    }
  }
  return { categories, byCategory };
};
