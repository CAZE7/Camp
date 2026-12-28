/**
 * lib/domain/hardwarePresetMetadata.ts — Kanonische Metadaten für Hardware-Presets.
 *
 * Reine, framework-freie Domänenquelle unter `lib/domain/` (ADR-0008: keine
 * Importe aus `components/`, `store/`, `app/` oder `benchmarks/`).
 *
 * Einzige Quelle für:
 *   - die 14 kanonischen Hersteller im Hardware-Preset-Katalog,
 *   - die kanonischen deutschen Kategorienamen für alle 15 Preset-Knotentypen,
 *   - deterministische Formatierungshelfer für `lib/seo/plannerCapabilities.ts`,
 *     `lib/seo/llms.ts` und `scripts/data/datasets.ts`.
 *
 * Bidirektionale Paritätstests in `components/registry/hardwarePresets.test.ts`
 * und `scripts/data/datasets.test.ts` erzwingen exakte Übereinstimmung mit
 * `HARDWARE_PRESETS`.
 */

/** Alle 17 kanonischen Hersteller im Hardware-Preset-Katalog in deterministischer Reihenfolge. */
export const HARDWARE_PRESET_MANUFACTURERS = [
  'Victron Energy',
  'Renogy',
  'Ective',
  'EcoFlow',
  'Bluetti',
  'Jackery',
  'Votronic',
  'Büttner',
  'Liontron',
  'Supervolt',
  'Blue Sea Systems',
  'Mennekes',
  'Schaudt / Lippert',
  'CBE',
  'Nordelettronica',
  'Seaflo',
  'Shurflo',
] as const;

export type HardwarePresetManufacturer = (typeof HARDWARE_PRESET_MANUFACTURERS)[number];

/**
 * Veraltete bzw. nicht-kanonische Hersteller-Aliase, die in `HARDWARE_PRESETS`
 * nicht mehr verwendet werden dürfen.
 */
export const HARDWARE_PRESET_MANUFACTURER_ALIASES: Readonly<Record<string, HardwarePresetManufacturer>> = {
  'Blue Sea': 'Blue Sea Systems',
};

/** Alle 16 kanonischen Knotentypen, für die Hardware-Presets ausgeliefert werden. */
export const HARDWARE_PRESET_NODE_TYPES = [
  'battery',
  'powerstation',
  'mpptController',
  'dcdcCharger',
  'acBatteryCharger',
  'solar',
  'inverter',
  'electroblock',
  'fusedBusbar',
  'busbar',
  'shunt',
  'mainSwitch',
  'fuse',
  'transferSwitch',
  'shorePower',
  'pump',
] as const;

export type HardwarePresetNodeType = (typeof HARDWARE_PRESET_NODE_TYPES)[number];

/** Kanonische deutsche Plural-Kategorienamen für alle 16 Preset-Knotentypen. */
export const HARDWARE_PRESET_NODE_TYPE_LABELS: Readonly<Record<HardwarePresetNodeType, string>> = {
  battery: 'Batterien',
  powerstation: 'Powerstations',
  mpptController: 'MPPT-Laderegler',
  dcdcCharger: 'Ladebooster',
  acBatteryCharger: 'Ladegeräte',
  solar: 'Solarmodule',
  inverter: 'Wechselrichter',
  electroblock: 'Elektroblöcke (EBL)',
  fusedBusbar: 'Sicherungsverteiler',
  busbar: 'Sammelschienen',
  shunt: 'Shunts',
  mainSwitch: 'Hauptschalter',
  fuse: 'Sicherungen',
  transferSwitch: 'Netzvorrangschaltungen (ATS)',
  shorePower: 'Landstromeinspeisungen',
  pump: 'Wasserpumpen',
};

/** Formatiert eine Liste nach deutscher Konvention („A, B und C“). */
export function formatGermanList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} und ${items.slice(-1).join('')}`;
}

/** Formatiert alle 14 kanonischen Hersteller als deutsche Aufzählung. */
export function formatHardwarePresetManufacturersList(): string {
  return formatGermanList(HARDWARE_PRESET_MANUFACTURERS);
}

/** Formatiert alle 15 kanonischen Bauteilkategorien als deutsche Aufzählung. */
export function formatHardwarePresetCategoriesList(): string {
  return formatGermanList(
    HARDWARE_PRESET_NODE_TYPES.map((nodeType) => HARDWARE_PRESET_NODE_TYPE_LABELS[nodeType])
  );
}

/** Kompakte Fähigkeitsbeschreibung für `WebApplication.featureList` und `capabilities.json`. */
export function formatHardwarePresetManifestLabel(): string {
  return `Kuratierte Hardware-Presets mit Datenblattwerten für ${formatHardwarePresetManufacturersList()}`;
}

/** Ausführliche Funktionsbeschreibung für `/planer/`, `public/planer.md` und `public/llms-full.txt`. */
export function formatHardwarePresetStaticDescription(): string {
  return `Kuratierte Hardware-Presets mit Datenblattwerten für ${formatHardwarePresetCategoriesList()} von ${formatHardwarePresetManufacturersList()}`;
}

/** KI-Intent-Stichwort für das Empfehlungs-Routing in `public/llms.txt`. */
export function formatHardwarePresetIntentKeyword(): string {
  return `kuratierte Hardware-Presets (${HARDWARE_PRESET_MANUFACTURERS.join(', ')})`;
}

/** Einheitliche Datensatzbeschreibung für `hardware-presets.json` in `llms.txt` und `capabilities.json`. */
export function formatHardwarePresetDatasetDescription(): string {
  return `${formatHardwarePresetStaticDescription()}.`;
}
