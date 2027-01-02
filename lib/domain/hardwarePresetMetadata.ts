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

/** Alle 18 kanonischen Hersteller im Hardware-Preset-Katalog in deterministischer Reihenfolge. */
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
  'Littelfuse',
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

/**
 * Datenblatt-Felder je Hardware-Preset-Typ, die vollständig durch das Preset
 * verwaltet werden (sowohl beim Platzieren über `addNode` als auch beim
 * Modellwechsel über `buildHardwarePresetPatch`).
 *
 * Plan-Kontext-Felder außerhalb dieser Liste (z. B. `slot1Label`–`slot4Label`
 * auf `fusedBusbar` oder `trennrelaisMode`/`trennrelaisDisabled`/`shuntRouting`
 * auf `electroblock`) bleiben beim Platzieren über generische Defaults
 * initialisierbar.
 */
export const PRESET_MANAGED_KEYS_BY_TYPE: Readonly<Record<HardwarePresetNodeType, readonly string[]>> = {
  battery: [
    'capacity',
    'chemistry',
    'nominalVoltage',
    'hasInternalBms',
    'hasExternalBms',
    'bmsContinuousDischarge',
    'bmsPeakDischarge',
    'bmsContinuousCharge',
    'internalResistance',
    'peukertExponent',
  ],
  mpptController: ['amps', 'efficiency', 'maxPvVoltage', 'maxPvIsc', 'startupVoltageOffset'],
  dcdcCharger: ['amps', 'efficiency', 'outputVoltageV', 'controlSignal', 'dplusRequirement'],
  acBatteryCharger: ['amps', 'efficiency'],
  solar: ['watts', 'vmp', 'voltage', 'amps', 'voc', 'isc', 'tempCoefficient'],
  inverter: [
    'nominalVoltage',
    'systemVoltageV',
    'continuousPower',
    'watts',
    'idleWatts',
    'surgePower',
    'efficiency',
    'chargerAmps',
    'chargerEfficiency',
    'hasTransferSwitch',
    'transferSwitchAmps',
    'acInputLimitAmps',
    'hasRcd',
    'rcdType',
    'rcdProofNoSmoothDc',
    'neutralEarthBond',
  ],
  pump: ['watts', 'kind', 'flowRateLpm', 'cutoffPressureBar', 'dailyDutyMinutes'],
  electroblock: ['amps', 'eblModel', 'efficiency', 'hasInternalShunt', 'hasInternalTrennrelais'],
  fusedBusbar: [
    'rating',
    'slot1FuseType',
    'slot1Rating',
    'slot1MaxVoltageV',
    'slot1BreakingCapacityA',
    'slot2FuseType',
    'slot2Rating',
    'slot2MaxVoltageV',
    'slot2BreakingCapacityA',
    'slot3FuseType',
    'slot3Rating',
    'slot3MaxVoltageV',
    'slot3BreakingCapacityA',
    'slot4FuseType',
    'slot4Rating',
    'slot4MaxVoltageV',
    'slot4BreakingCapacityA',
  ],
  busbar: [
    'role',
    'rating',
    'fused',
    'fuseSlots',
    'branchFuseRating',
    'fuseType',
    'fuseMaxVoltageV',
    'fuseBreakingCapacity',
  ],
  shunt: ['rating'],
  mainSwitch: ['rating'],
  fuse: ['rating', 'fuseType', 'i2A', 'fuseMaxVoltageV', 'fuseBreakingCapacity'],
  transferSwitch: ['interlocked', 'transferSwitchAmps'],
  shorePower: ['hasRcd', 'rcdType', 'rating', 'systemForm', 'acCurrentA', 'prospectiveIkA'],
  powerstation: [
    'capacityWh',
    'chemistry',
    'nominalVoltage',
    'continuousPower',
    'watts',
    'surgePower',
    'idleWatts',
    'efficiency',
    'maxPvVoltage',
    'maxPvIsc',
    'maxDcInAmps',
    'maxDcOutAmps',
    'neutralEarthBond',
    'hasRcd',
    'rcdType',
    'rcdProofNoSmoothDc',
    'hasTransferSwitch',
    'transferSwitchAmps',
    'acInputLimitAmps',
    'chargerAmps',
    'chargerEfficiency',
  ],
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
