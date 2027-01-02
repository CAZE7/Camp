import type { NodeDataPatch, PlannerNodeType } from '../nodes/types';
import { getComponentSpec, type PlannerMode } from './componentRegistry';
import { BUILTIN_COMPONENT_DEFAULTS } from '../../lib/domain/componentDefaults';
import { DEFAULT_CONVERTER_EFFICIENCY_PERCENT } from '../../lib/domain/converterEfficiency';
import type { CustomHardwarePreset } from '../../lib/domain/customPresets';
import {
  HARDWARE_PRESET_MANUFACTURER_ALIASES,
  PRESET_MANAGED_KEYS_BY_TYPE,
  type HardwarePresetManufacturer,
  type HardwarePresetNodeType as DomainHardwarePresetNodeType,
} from '../../lib/domain/hardwarePresetMetadata';

export { PRESET_MANAGED_KEYS_BY_TYPE };

/**
 * components/registry/hardwarePresets.ts
 *
 * Kuratierter, 100 % lokaler Hardware-Katalog mit realen Camper-Komponenten
 * (Victron Energy, Renogy, Ective, Votronic, Büttner, Liontron, Supervolt,
 * Blue Sea Systems, Mennekes, Schaudt / Lippert, CBE, Nordelettronica,
 * Seaflo, Shurflo).
 *
 * Architekturregel:
 * Hardware-Modelle sind KEINE eigenen React-Flow-Knotentypen — alle
 * Sicherheits-, AutoWire- und VDE-Prüfungen (`lib/electrical.ts`,
 * `lib/autoWire.ts`, `lib/nodeSchema.ts`) arbeiten auf den kanonischen
 * Typen aus `BUILTIN_COMPONENT_SPECS`. Jeder Eintrag hier verweist auf einen
 * vorhandenen `PlannerNodeType` und liefert einen schemakonformen
 * `NodeDataPatch` mit Datenblattwerten + `presetId` / `manufacturer` / `model`.
 *
 * Regel M (keine geratenen Datenblattwerte):
 * `neutralEarthBond`, `internalResistance` und `peukertExponent` werden nur
 * gesetzt, wenn ein belegter Hersteller-Datenblattwert vorliegt. Modelle mit
 * unpublizierten oder bloßen Obergrenzen (z. B. „≤ 20 mΩ“) lassen das Feld
 * bewusst leer, damit Sicherheits- und Kurzschlussprüfungen ehrlich bleiben.
 */

export type HardwarePresetNodeType = Extract<PlannerNodeType, DomainHardwarePresetNodeType>;

export type SupportedSystemVoltage = 12 | 24 | 48;

export interface HardwarePreset {
  /** Eindeutige, stabile Preset-ID (wird als `node.data.presetId` persistiert). */
  id: string;
  /** Kanonischer Node-Typ aus `BUILTIN_COMPONENT_SPECS`. */
  type: HardwarePresetNodeType;
  /** Betriebsart des Planers (`electric` oder `water`). */
  mode: PlannerMode;
  /** Anzeigename in der Palette und als Start-Label auf dem Canvas. */
  label: string;
  /** Kanonischer Herstellername (für Suche, Markenfilter und Inspector-Metadaten). */
  manufacturer: HardwarePresetManufacturer;
  /** Modellbezeichnung laut Datenblatt. */
  model: string;
  /** Gruppierung in der Sidebar (standardmäßig eingeklappt). */
  category: string;
  /** Kurze Beschreibung für Suche und Screenreader. */
  description: string;
  /** Kompakte technische Eckdaten für die Katalogzeile und die Suche. */
  specsSummary: string;
  /** Unterstützte Systemspannungen für Elektrik-Presets (z. B. `[12, 24]`). */
  supportedVoltages?: readonly SupportedSystemVoltage[];
  /** Vorbelegte `node.data`-Felder inkl. Preset-Metadaten. */
  data: Readonly<NodeDataPatch>;
}

/**
 * Einheitlicher Preset-Typ für eingebaute und benutzerdefinierte Modelle
 * (`custom-*`), die im Picker, beim Modellwechsel und im Drift-Vergleich
 * gemeinsam aufgelöst werden.
 */
export interface ResolvableHardwarePreset {
  id: string;
  type: HardwarePresetNodeType;
  mode: PlannerMode;
  label: string;
  manufacturer: string;
  model: string;
  category: string;
  description: string;
  specsSummary: string;
  supportedVoltages?: readonly SupportedSystemVoltage[];
  data: Readonly<NodeDataPatch>;
  /** `true` für nutzerdefinierte Modelle aus der lokalen Bibliothek. */
  isCustom?: boolean;
}

type ElectricPresetInput = Omit<HardwarePreset, 'data' | 'mode' | 'supportedVoltages'> & {
  mode: 'electric';
  supportedVoltages: readonly [SupportedSystemVoltage, ...SupportedSystemVoltage[]];
  data: Readonly<NodeDataPatch>;
};

type WaterPresetInput = Omit<HardwarePreset, 'data' | 'mode' | 'supportedVoltages'> & {
  mode: 'water';
  data: Readonly<NodeDataPatch>;
};

const makePreset = (preset: ElectricPresetInput | WaterPresetInput): HardwarePreset => ({
  ...preset,
  data: {
    presetId: preset.id,
    manufacturer: preset.manufacturer,
    model: preset.model,
    ...preset.data,
  },
});

export const HARDWARE_PRESETS: readonly HardwarePreset[] = [
  // ── Batterien (LiFePO4 & AGM, 12 V / 24 V / 48 V) ─────────────────────────
  makePreset({
    id: 'victron-lifepo4-12-100-smart',
    type: 'battery',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Victron LiFePO4 12,8V 100Ah Smart',
    manufacturer: 'Victron Energy',
    model: 'LiFePO4 Battery 12,8V/100Ah Smart',
    category: 'Modelle: Batterien',
    description: '12,8-V-LiFePO4-Aufbaubatterie mit externem BMS und Bluetooth-Überwachung.',
    specsSummary: '100 Ah · LiFePO4 · 12,8 V · 200 A BMS',
    // Peukert 1,05 laut Victron Lithium Battery Smart Handbuch; Ri im Datenblatt nicht ausgewiesen.
    data: {
      capacity: 100,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      role: 'house',
      hasInternalBms: false,
      hasExternalBms: true,
      bmsContinuousDischarge: 200,
      bmsPeakDischarge: 300,
      bmsContinuousCharge: 100,
      peukertExponent: 1.05,
    },
  }),
  makePreset({
    id: 'victron-lifepo4-12-200-smart',
    type: 'battery',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Victron LiFePO4 12,8V 200Ah Smart',
    manufacturer: 'Victron Energy',
    model: 'LiFePO4 Battery 12,8V/200Ah Smart',
    category: 'Modelle: Batterien',
    description: 'Hochstromfähige 200-Ah-LiFePO4-Aufbaubatterie für autarke Camper.',
    specsSummary: '200 Ah · LiFePO4 · 12,8 V · 400 A BMS',
    data: {
      capacity: 200,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      role: 'house',
      hasInternalBms: false,
      hasExternalBms: true,
      bmsContinuousDischarge: 400,
      bmsPeakDischarge: 600,
      bmsContinuousCharge: 200,
      peukertExponent: 1.05,
    },
  }),
  makePreset({
    id: 'victron-lifepo4-24-200-smart',
    type: 'battery',
    mode: 'electric',
    supportedVoltages: [24],
    label: 'Victron LiFePO4 25,6V 200Ah Smart',
    manufacturer: 'Victron Energy',
    model: 'LiFePO4 Battery 25,6V/200Ah Smart',
    category: 'Modelle: Batterien',
    description: '25,6-V-LiFePO4-Aufbaubatterie (5,12 kWh) mit externem BMS für 24-V-Bordnetze.',
    specsSummary: '200 Ah · LiFePO4 · 25,6 V · 400 A BMS',
    data: {
      capacity: 200,
      chemistry: 'LiFePO4',
      nominalVoltage: 25.6,
      role: 'house',
      hasInternalBms: false,
      hasExternalBms: true,
      bmsContinuousDischarge: 400,
      bmsPeakDischarge: 600,
      bmsContinuousCharge: 200,
      peukertExponent: 1.05,
    },
  }),
  makePreset({
    id: 'renogy-core-12-100-lifepo4',
    type: 'battery',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Renogy Core 12V 100Ah LiFePO4',
    manufacturer: 'Renogy',
    model: 'Core 12V 100Ah LiFePO4',
    category: 'Modelle: Batterien',
    description: 'Kompakte 100-Ah-LiFePO4-Batterie mit integriertem 100-A-BMS.',
    specsSummary: '100 Ah · LiFePO4 · 12,8 V · 100 A BMS',
    data: {
      capacity: 100,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      role: 'house',
      hasInternalBms: true,
      hasExternalBms: false,
      bmsContinuousDischarge: 100,
      bmsPeakDischarge: 200,
      bmsContinuousCharge: 100,
    },
  }),
  makePreset({
    id: 'renogy-core-12-200-lifepo4',
    type: 'battery',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Renogy Core 12V 200Ah LiFePO4',
    manufacturer: 'Renogy',
    model: 'Core 12V 200Ah LiFePO4',
    category: 'Modelle: Batterien',
    description: '200-Ah-LiFePO4-Aufbaubatterie mit integriertem 200-A-BMS.',
    specsSummary: '200 Ah · LiFePO4 · 12,8 V · 200 A BMS',
    data: {
      capacity: 200,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      role: 'house',
      hasInternalBms: true,
      hasExternalBms: false,
      bmsContinuousDischarge: 200,
      bmsPeakDischarge: 400,
      bmsContinuousCharge: 100,
    },
  }),
  makePreset({
    id: 'renogy-core-24-100-lifepo4',
    type: 'battery',
    mode: 'electric',
    supportedVoltages: [24],
    label: 'Renogy Core 24V 100Ah LiFePO4',
    manufacturer: 'Renogy',
    model: 'Core 24V 100Ah LiFePO4',
    category: 'Modelle: Batterien',
    description: 'Native 25,6-V-LiFePO4-Aufbaubatterie (2,56 kWh) mit integriertem 100-A-BMS.',
    specsSummary: '100 Ah · LiFePO4 · 25,6 V · 100 A BMS',
    data: {
      capacity: 100,
      chemistry: 'LiFePO4',
      nominalVoltage: 25.6,
      role: 'house',
      hasInternalBms: true,
      hasExternalBms: false,
      bmsContinuousDischarge: 100,
      bmsPeakDischarge: 200,
      bmsContinuousCharge: 50,
    },
  }),
  makePreset({
    id: 'renogy-core-48-100-lifepo4',
    type: 'battery',
    mode: 'electric',
    supportedVoltages: [48],
    label: 'Renogy Core 48V 100Ah LiFePO4',
    manufacturer: 'Renogy',
    model: 'Core 48V 100Ah LiFePO4',
    category: 'Modelle: Batterien',
    description: 'Native 51,2-V-LiFePO4-Aufbaubatterie (5,12 kWh) mit integriertem 100-A-BMS.',
    specsSummary: '100 Ah · LiFePO4 · 51,2 V · 100 A BMS',
    data: {
      capacity: 100,
      chemistry: 'LiFePO4',
      nominalVoltage: 51.2,
      role: 'house',
      hasInternalBms: true,
      hasExternalBms: false,
      bmsContinuousDischarge: 100,
      bmsPeakDischarge: 200,
      bmsContinuousCharge: 50,
    },
  }),
  makePreset({
    id: 'ective-lc-100-lt-lifepo4',
    type: 'battery',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Ective LC 100 LT LiFePO4',
    manufacturer: 'Ective',
    model: 'LC 100 LT (100Ah LiFePO4)',
    category: 'Modelle: Batterien',
    description: 'Winterfeste 100-Ah-LiFePO4-Batterie mit Heizfunktion und internem BMS.',
    specsSummary: '100 Ah · LiFePO4 · 12,8 V · 100 A BMS',
    data: {
      capacity: 100,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      role: 'house',
      hasInternalBms: true,
      hasExternalBms: false,
      bmsContinuousDischarge: 100,
      bmsPeakDischarge: 200,
      bmsContinuousCharge: 50,
    },
  }),
  makePreset({
    id: 'victron-agm-12-110',
    type: 'battery',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Victron AGM Deep Cycle 12V 110Ah',
    manufacturer: 'Victron Energy',
    model: 'AGM Deep Cycle 12V/110Ah',
    category: 'Modelle: Batterien',
    description: 'Wartungsfreie zyklenfeste 110-Ah-AGM-Versorgungsbatterie.',
    specsSummary: '110 Ah · AGM · 12 V',
    // Peukert 1,25 laut Victron BMV/AGM-Dokumentation; exakter Ri nicht im Summenblatt ausgewiesen.
    data: {
      capacity: 110,
      chemistry: 'AGM',
      nominalVoltage: 12,
      role: 'house',
      hasInternalBms: false,
      hasExternalBms: false,
      peukertExponent: 1.25,
    },
  }),
  makePreset({
    id: 'ective-edc-120-agm',
    type: 'battery',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Ective EDC 120 Deep Cycle AGM',
    manufacturer: 'Ective',
    model: 'EDC 120 Deep Cycle AGM 120Ah',
    category: 'Modelle: Batterien',
    description: 'Robuste 120-Ah-AGM-Versorgungsbatterie für Camper-Einsteiger.',
    specsSummary: '120 Ah · AGM · 12 V · Ri 4,5 mΩ',
    // Innenwiderstand 4,5 mΩ (25 °C, vollgeladen) laut Ective EDC 120 Datenblatt.
    data: {
      capacity: 120,
      chemistry: 'AGM',
      nominalVoltage: 12,
      role: 'house',
      hasInternalBms: false,
      hasExternalBms: false,
      internalResistance: 4.5,
    },
  }),
  makePreset({
    id: 'liontron-lx-smart-12-100',
    type: 'battery',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Liontron LX Smart BMS 12,8V 100Ah',
    manufacturer: 'Liontron',
    model: 'LX Smart BMS 12,8V 100Ah LiFePO4',
    category: 'Modelle: Batterien',
    description: 'Modulare 100-Ah-LiFePO4-Untersitzbatterie mit Bluetooth-BMS (DACH-Standard).',
    specsSummary: '100 Ah · LiFePO4 · 12,8 V · 150 A BMS',
    data: {
      capacity: 100,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      role: 'house',
      hasInternalBms: true,
      hasExternalBms: false,
      bmsContinuousDischarge: 150,
      bmsPeakDischarge: 200,
      bmsContinuousCharge: 100,
    },
  }),
  makePreset({
    id: 'liontron-lx-smart-12-200',
    type: 'battery',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Liontron LX Smart BMS 12,8V 200Ah',
    manufacturer: 'Liontron',
    model: 'LX Smart BMS 12,8V 200Ah LiFePO4',
    category: 'Modelle: Batterien',
    description: 'Hochstromfähige 200-Ah-LiFePO4-Untersitzbatterie mit internem 200-A-BMS.',
    specsSummary: '200 Ah · LiFePO4 · 12,8 V · 200 A BMS',
    data: {
      capacity: 200,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      role: 'house',
      hasInternalBms: true,
      hasExternalBms: false,
      bmsContinuousDischarge: 200,
      bmsPeakDischarge: 300,
      bmsContinuousCharge: 150,
    },
  }),
  makePreset({
    id: 'supervolt-lifepo4-12-100',
    type: 'battery',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Supervolt LiFePO4 12,8V 100Ah',
    manufacturer: 'Supervolt',
    model: 'SX100 LiFePO4 12,8V 100Ah',
    category: 'Modelle: Batterien',
    description: 'Kompakte 100-Ah-LiFePO4-Aufbaubatterie mit 160-A-Dauerentladestrom.',
    specsSummary: '100 Ah · LiFePO4 · 12,8 V · 160 A BMS',
    data: {
      capacity: 100,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      role: 'house',
      hasInternalBms: true,
      hasExternalBms: false,
      bmsContinuousDischarge: 160,
      bmsPeakDischarge: 300,
      bmsContinuousCharge: 100,
    },
  }),
  makePreset({
    id: 'supervolt-lifepo4-12-150',
    type: 'battery',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Supervolt LiFePO4 12,8V 150Ah',
    manufacturer: 'Supervolt',
    model: 'SX150 LiFePO4 12,8V 150Ah',
    category: 'Modelle: Batterien',
    description: '150-Ah-LiFePO4-Untersitzbatterie mit 200-A-BMS für Wechselrichterbetrieb.',
    specsSummary: '150 Ah · LiFePO4 · 12,8 V · 200 A BMS',
    data: {
      capacity: 150,
      chemistry: 'LiFePO4',
      nominalVoltage: 12.8,
      role: 'house',
      hasInternalBms: true,
      hasExternalBms: false,
      bmsContinuousDischarge: 200,
      bmsPeakDischarge: 350,
      bmsContinuousCharge: 150,
    },
  }),

  // ── Ladetechnik (MPPT, DC-DC, 230-V-Ladegeräte) ───────────────────────────
  makePreset({
    id: 'victron-smartsolar-mppt-75-15',
    type: 'mpptController',
    mode: 'electric',
    supportedVoltages: [12, 24],
    label: 'Victron SmartSolar MPPT 75/15',
    manufacturer: 'Victron Energy',
    model: 'SmartSolar MPPT 75/15',
    category: 'Modelle: Ladetechnik',
    description: 'Kompakter 12/24-V-MPPT-Solarladeregler bis 75 V PV-Spannung und 15 A Ladestrom.',
    specsSummary: '15 A · 12/24 V · max. 75 V PV · 98 % Wirkungsgrad',
    data: {
      amps: 15,
      maxPvVoltage: 75,
      maxPvIsc: 15,
      startupVoltageOffset: 5,
      efficiency: 98,
    },
  }),
  makePreset({
    id: 'victron-smartsolar-mppt-100-20',
    type: 'mpptController',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Victron SmartSolar MPPT 100/20',
    manufacturer: 'Victron Energy',
    model: 'SmartSolar MPPT 100/20',
    category: 'Modelle: Ladetechnik',
    description: '12/24/48-V-MPPT-Solarladeregler bis 100 V PV-Eingangsspannung und 20 A Ladestrom.',
    specsSummary: '20 A · 12/24/48 V · max. 100 V PV · 98 % Wirkungsgrad',
    data: {
      amps: 20,
      maxPvVoltage: 100,
      maxPvIsc: 20,
      startupVoltageOffset: 5,
      efficiency: 98,
    },
  }),
  makePreset({
    id: 'victron-smartsolar-mppt-100-30',
    type: 'mpptController',
    mode: 'electric',
    supportedVoltages: [12, 24],
    label: 'Victron SmartSolar MPPT 100/30',
    manufacturer: 'Victron Energy',
    model: 'SmartSolar MPPT 100/30',
    category: 'Modelle: Ladetechnik',
    description: 'Beliebter 12/24-V-MPPT-Solarladeregler (30 A) für mittlere Dachanlagen bis 100 V PV.',
    specsSummary: '30 A · 12/24 V · max. 100 V PV · 98 % Wirkungsgrad',
    data: {
      amps: 30,
      maxPvVoltage: 100,
      maxPvIsc: 35,
      startupVoltageOffset: 5,
      efficiency: 98,
    },
  }),
  makePreset({
    id: 'victron-smartsolar-mppt-100-50',
    type: 'mpptController',
    mode: 'electric',
    supportedVoltages: [12, 24],
    label: 'Victron SmartSolar MPPT 100/50',
    manufacturer: 'Victron Energy',
    model: 'SmartSolar MPPT 100/50',
    category: 'Modelle: Ladetechnik',
    description: 'Leistungsstarker 12/24-V-MPPT-Solarladeregler (50 A) bis 100 V PV-Spannung.',
    specsSummary: '50 A · 12/24 V · max. 100 V PV · 98 % Wirkungsgrad',
    data: {
      amps: 50,
      maxPvVoltage: 100,
      maxPvIsc: 60,
      startupVoltageOffset: 5,
      efficiency: 98,
    },
  }),
  makePreset({
    id: 'victron-smartsolar-mppt-150-35',
    type: 'mpptController',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Victron SmartSolar MPPT 150/35',
    manufacturer: 'Victron Energy',
    model: 'SmartSolar MPPT 150/35',
    category: 'Modelle: Ladetechnik',
    description: '12/24/48-V-MPPT-Solarladeregler (35 A) bis 150 V PV-Spannung für Reihenstrings.',
    specsSummary: '35 A · 12/24/48 V · max. 150 V PV · 98 % Wirkungsgrad',
    data: {
      amps: 35,
      maxPvVoltage: 150,
      maxPvIsc: 40,
      startupVoltageOffset: 5,
      efficiency: 98,
    },
  }),
  makePreset({
    id: 'renogy-rover-40a-mppt',
    type: 'mpptController',
    mode: 'electric',
    supportedVoltages: [12, 24],
    label: 'Renogy Rover 40A MPPT',
    manufacturer: 'Renogy',
    model: 'Rover Li 40A MPPT',
    category: 'Modelle: Ladetechnik',
    description: '12/24-V-MPPT-Solarladeregler (40 A) mit 100 V max. PV-Eingangsspannung.',
    specsSummary: '40 A · 12/24 V · max. 100 V PV · 98 % Wirkungsgrad',
    data: {
      amps: 40,
      maxPvVoltage: 100,
      maxPvIsc: 40,
      startupVoltageOffset: 5,
      efficiency: 98,
    },
  }),
  makePreset({
    id: 'ective-sc-20-silent-mppt',
    type: 'mpptController',
    mode: 'electric',
    supportedVoltages: [12, 24],
    label: 'Ective SC 20 Silent MPPT',
    manufacturer: 'Ective',
    model: 'SC 20 Silent MPPT',
    category: 'Modelle: Ladetechnik',
    description: 'Lüfterloser 12/24-V-MPPT-Solarladeregler (20 A) bis 100 V PV-Spannung.',
    specsSummary: '20 A · 12/24 V · max. 100 V PV · 98 % Wirkungsgrad',
    data: {
      amps: 20,
      maxPvVoltage: 100,
      maxPvIsc: 20,
      startupVoltageOffset: 5,
      efficiency: 98,
    },
  }),
  makePreset({
    id: 'votronic-mpp-350-duo-digital',
    type: 'mpptController',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Votronic MPP 350 Duo Digital',
    manufacturer: 'Votronic',
    model: 'MPP 350 Duo Digital (25 A)',
    category: 'Modelle: Ladetechnik',
    description: 'Kompakter MPPT-Solarregler bis 350 Wp mit Nebenausgang für Starterbatterie.',
    specsSummary: '25 A · max. 50 V PV · 95 % Wirkungsgrad',
    data: {
      amps: 25,
      maxPvVoltage: 50,
      maxPvIsc: 21,
      startupVoltageOffset: 2,
      efficiency: 95,
    },
  }),
  makePreset({
    id: 'buettner-mt-350-pp',
    type: 'mpptController',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Büttner MT 350 PP Solarregler',
    manufacturer: 'Büttner',
    model: 'MT 350 PP (MPP, 25 A)',
    category: 'Modelle: Ladetechnik',
    description: 'MPP-Solarladeregler für Reisemobile bis 350 Wp PV-Leistung.',
    specsSummary: '25 A · max. 50 V PV · 95 % Wirkungsgrad',
    data: {
      amps: 25,
      maxPvVoltage: 50,
      maxPvIsc: 21,
      startupVoltageOffset: 2,
      efficiency: 95,
    },
  }),
  makePreset({
    id: 'votronic-vcc-1212-30',
    type: 'dcdcCharger',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Votronic VCC 1212-30 Ladebooster',
    manufacturer: 'Votronic',
    model: 'VCC 1212-30 (30 A)',
    category: 'Modelle: Ladetechnik',
    description: 'Klassischer 30-A-DC-DC-Ladebooster mit D+-Steuerung für Euro-6-Fahrzeuge.',
    specsSummary: '30 A · DC-DC · D+ · 93 % Wirkungsgrad',
    data: {
      amps: 30,
      efficiency: 93,
      outputVoltageV: 12,
      controlSignal: 'dplus',
      dplusRequirement: 'D+-Steuereingang erforderlich bei Euro-6-Lichtmaschine',
    },
  }),
  makePreset({
    id: 'votronic-vcc-1212-50',
    type: 'dcdcCharger',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Votronic VCC 1212-50 Ladebooster',
    manufacturer: 'Votronic',
    model: 'VCC 1212-50 (50 A)',
    category: 'Modelle: Ladetechnik',
    description: 'Leistungsstarker 50-A-DC-DC-Ladebooster mit D+-Eingang und LiFePO4-Kennlinie.',
    specsSummary: '50 A · DC-DC · D+ · 93 % Wirkungsgrad',
    data: {
      amps: 50,
      efficiency: 93,
      outputVoltageV: 12,
      controlSignal: 'dplus',
      dplusRequirement: 'D+-Steuereingang erforderlich bei Euro-6-Lichtmaschine',
    },
  }),
  makePreset({
    id: 'buettner-mt-lb-45',
    type: 'dcdcCharger',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Büttner MT-LB 45 Ladebooster',
    manufacturer: 'Büttner',
    model: 'MT-LB 45 (45 A)',
    category: 'Modelle: Ladetechnik',
    description: '45-A-Ladebooster für Reisemobile mit Euro-6-Lichtmaschinensteuerung.',
    specsSummary: '45 A · DC-DC · D+ · 93 % Wirkungsgrad',
    data: {
      amps: 45,
      efficiency: 93,
      outputVoltageV: 12,
      controlSignal: 'dplus',
      dplusRequirement: 'D+-Signal empfohlen für stabilen Ladebetrieb',
    },
  }),
  makePreset({
    id: 'victron-orion-tr-smart-12-12-30',
    type: 'dcdcCharger',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Victron Orion-Tr Smart 12/12-30A',
    manufacturer: 'Victron Energy',
    model: 'Orion-Tr Smart 12/12-30A',
    category: 'Modelle: Ladetechnik',
    description: '30-A-DC-DC-Ladebooster für intelligente Lichtmaschinen (Euro 6).',
    specsSummary: '30 A · 12→12 V · 87 % Wirkungsgrad',
    data: {
      amps: 30,
      efficiency: 87,
      outputVoltageV: 12,
      controlSignal: 'voltage',
      dplusRequirement: 'Spannungserkennung ab Werk; bei Euro 6 Remote-Eingang (D+ / IGN) empfohlen',
    },
  }),
  makePreset({
    id: 'victron-orion-xs-12-12-50',
    type: 'dcdcCharger',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Victron Orion XS 12/12-50A',
    manufacturer: 'Victron Energy',
    model: 'Orion XS 12/12-50A',
    category: 'Modelle: Ladetechnik',
    description: 'Hocheffizienter 50-A-DC-DC-Ladebooster mit konfigurierbarem Ladestrom.',
    specsSummary: '50 A · 12→12 V · 98,5 % Wirkungsgrad',
    data: {
      amps: 50,
      efficiency: 98.5,
      outputVoltageV: 12,
      controlSignal: 'voltage',
      dplusRequirement: 'Spannungserkennung ab Werk; bei Euro 6 Remote-Eingang (D+ / IGN) empfohlen',
    },
  }),
  makePreset({
    id: 'victron-orion-tr-smart-12-24-15',
    type: 'dcdcCharger',
    mode: 'electric',
    supportedVoltages: [24],
    label: 'Victron Orion-Tr Smart 12/24-15A',
    manufacturer: 'Victron Energy',
    model: 'Orion-Tr Smart 12/24-15A',
    category: 'Modelle: Ladetechnik',
    description: '15-A-DC-DC-Ladebooster von 12-V-Starterbatterie auf 24-V-Aufbaubatterie.',
    specsSummary: '15 A · 12→24 V · 88 % Wirkungsgrad',
    data: {
      amps: 15,
      efficiency: 88,
      outputVoltageV: 24,
      controlSignal: 'voltage',
      dplusRequirement: 'Spannungserkennung ab Werk; bei Euro 6 Remote-Eingang (D+ / IGN) empfohlen',
    },
  }),
  makePreset({
    id: 'victron-orion-tr-smart-24-24-17',
    type: 'dcdcCharger',
    mode: 'electric',
    supportedVoltages: [24],
    label: 'Victron Orion-Tr Smart 24/24-17A',
    manufacturer: 'Victron Energy',
    model: 'Orion-Tr Smart 24/24-17A',
    category: 'Modelle: Ladetechnik',
    description: '17-A-DC-DC-Ladebooster für 24-V-Basisfahrzeuge (LKW / Expeditionsmobil).',
    specsSummary: '17 A · 24→24 V · 89 % Wirkungsgrad',
    data: {
      amps: 17,
      efficiency: 89,
      outputVoltageV: 24,
      controlSignal: 'voltage',
      dplusRequirement: 'Spannungserkennung ab Werk; bei Euro 6 Remote-Eingang (D+ / IGN) empfohlen',
    },
  }),
  makePreset({
    id: 'victron-orion-tr-24-48-8-5',
    type: 'dcdcCharger',
    mode: 'electric',
    supportedVoltages: [48],
    label: 'Victron Orion-Tr 24/48-8,5A',
    manufacturer: 'Victron Energy',
    model: 'Orion-Tr 24/48-8,5A (400W)',
    category: 'Modelle: Ladetechnik',
    description: 'Galvanisch getrennter 400-W-DC-DC-Wandler zur Ladung einer 48-V-Aufbaubank.',
    specsSummary: '8,5 A · 24→48 V · 89 % Wirkungsgrad',
    data: {
      amps: 8.5,
      efficiency: 89,
      outputVoltageV: 48,
      controlSignal: 'ign',
      dplusRequirement: 'Remote-Eingang (D+ / IGN) zur Freigabe bei laufendem Motor erforderlich',
    },
  }),
  makePreset({
    id: 'renogy-dcdc-40a',
    type: 'dcdcCharger',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Renogy DC-DC 40A Ladebooster',
    manufacturer: 'Renogy',
    model: '12V 40A DC-DC On-Board Battery Charger',
    category: 'Modelle: Ladetechnik',
    description: '40-A-Ladebooster für LiFePO4-, AGM- und Gel-Aufbaubatterien.',
    specsSummary: '40 A · 12→12 V · 94 % Wirkungsgrad',
    data: {
      amps: 40,
      efficiency: 94,
      outputVoltageV: 12,
      controlSignal: 'ign',
      dplusRequirement: 'IGN-Signalleitung (Klemme 15) bei intelligenten Euro-6-Lichtmaschinen erforderlich',
    },
  }),
  makePreset({
    id: 'ective-bb-30',
    type: 'dcdcCharger',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Ective BB 30 Ladebooster',
    manufacturer: 'Ective',
    model: 'BB 30 (30A DC-DC)',
    category: 'Modelle: Ladetechnik',
    description: '30-A-DC-DC-Ladebooster für die Fahrtladung über die Lichtmaschine.',
    specsSummary: '30 A · 12→12 V · 92 % Wirkungsgrad',
    data: {
      amps: 30,
      efficiency: 92,
      outputVoltageV: 12,
      controlSignal: 'dplus',
      dplusRequirement: 'D+-Signal (8–16 V) für den Betrieb erforderlich',
    },
  }),
  makePreset({
    id: 'victron-bluesmart-ip22-12-15',
    type: 'acBatteryCharger',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Victron Blue Smart IP22 12/15',
    manufacturer: 'Victron Energy',
    model: 'Blue Smart IP22 Charger 12/15',
    category: 'Modelle: Ladetechnik',
    description: '230-V-Landstrom-Ladegerät mit 15 A Ladestrom und Bluetooth.',
    specsSummary: '15 A · 12 V · 230 V AC · 93 % Wirkungsgrad',
    data: {
      amps: 15,
      efficiency: 93,
    },
  }),
  makePreset({
    id: 'victron-bluesmart-ip22-12-30',
    type: 'acBatteryCharger',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Victron Blue Smart IP22 12/30',
    manufacturer: 'Victron Energy',
    model: 'Blue Smart IP22 Charger 12/30',
    category: 'Modelle: Ladetechnik',
    description: '230-V-Landstrom-Ladegerät mit 30 A Ladestrom für größere Batteriebänke.',
    specsSummary: '30 A · 12 V · 230 V AC · 93 % Wirkungsgrad',
    data: {
      amps: 30,
      efficiency: 93,
    },
  }),
  makePreset({
    id: 'victron-bluesmart-ip22-24-16',
    type: 'acBatteryCharger',
    mode: 'electric',
    supportedVoltages: [24],
    label: 'Victron Blue Smart IP22 24/16',
    manufacturer: 'Victron Energy',
    model: 'Blue Smart IP22 Charger 24/16',
    category: 'Modelle: Ladetechnik',
    description: '230-V-Landstrom-Ladegerät für 24-V-Batteriebänke mit 16 A Ladestrom.',
    specsSummary: '16 A · 24 V · 230 V AC · 94 % Wirkungsgrad',
    data: {
      amps: 16,
      efficiency: 94,
    },
  }),
  makePreset({
    id: 'victron-skylla-tg-48-25',
    type: 'acBatteryCharger',
    mode: 'electric',
    supportedVoltages: [48],
    label: 'Victron Skylla-TG 48/25',
    manufacturer: 'Victron Energy',
    model: 'Skylla-TG 48/25',
    category: 'Modelle: Ladetechnik',
    description: '230-V-Landstrom-Ladegerät für 48-V-Batteriebänke mit 25 A Ladestrom.',
    specsSummary: '25 A · 48 V · 230 V AC · 90 % Wirkungsgrad',
    data: {
      amps: 25,
      efficiency: 90,
    },
  }),
  makePreset({
    id: 'ective-multiload-20',
    type: 'acBatteryCharger',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Ective Multiload 20Pro',
    manufacturer: 'Ective',
    model: 'Multiload 20Pro (20A)',
    category: 'Modelle: Ladetechnik',
    description: '20-A-Automatikladegerät für 230-V-Landstrom (LiFePO4 & AGM).',
    specsSummary: '20 A · 12 V · 230 V AC · 90 % Wirkungsgrad',
    data: {
      amps: 20,
      efficiency: 90,
    },
  }),

  // ── Solarmodule (12 V / 24 V / 48 V via MPPT / Reihenschaltung) ───────────
  makePreset({
    id: 'victron-bluesolar-115w-mono',
    type: 'solar',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Victron BlueSolar 115W Mono',
    manufacturer: 'Victron Energy',
    model: 'BlueSolar 115W-12V Mono',
    category: 'Modelle: Solarmodule',
    description: 'Monokristallines 115-W-Solarmodul mit Datenblattwerten für Kalt-Voc.',
    specsSummary: '115 W · Vmp 19,0 V · Voc 23,3 V · Isc 6,6 A',
    data: {
      watts: 115,
      vmp: 19.0,
      amps: 6.04,
      voc: 23.32,
      isc: 6.61,
      tempCoefficient: -0.0035,
    },
  }),
  makePreset({
    id: 'victron-bluesolar-175w-mono',
    type: 'solar',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Victron BlueSolar 175W Mono',
    manufacturer: 'Victron Energy',
    model: 'BlueSolar 175W-12V Mono',
    category: 'Modelle: Solarmodule',
    description: 'Monokristallines 175-W-Solarmodul für Camper-Dächer.',
    specsSummary: '175 W · Vmp 19,4 V · Voc 23,7 V · Isc 9,9 A',
    data: {
      watts: 175,
      vmp: 19.4,
      amps: 9.03,
      voc: 23.7,
      isc: 9.89,
      tempCoefficient: -0.0035,
    },
  }),
  makePreset({
    id: 'renogy-100w-mono',
    type: 'solar',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Renogy 100W Mono',
    manufacturer: 'Renogy',
    model: '100W 12V Monocrystalline',
    category: 'Modelle: Solarmodule',
    description: 'Klassisches 100-W-Monokristallin-Modul für kompakte Camper.',
    specsSummary: '100 W · Vmp 20,4 V · Voc 24,3 V · Isc 5,2 A',
    data: {
      watts: 100,
      vmp: 20.4,
      amps: 4.91,
      voc: 24.3,
      isc: 5.21,
      tempCoefficient: -0.003,
    },
  }),
  makePreset({
    id: 'renogy-200w-mono',
    type: 'solar',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Renogy 200W Mono',
    manufacturer: 'Renogy',
    model: '200W 12V Monocrystalline',
    category: 'Modelle: Solarmodule',
    description: '200-W-Hochleistungsmodul mit kompletten STC-Datenblattwerten.',
    specsSummary: '200 W · Vmp 19,2 V · Voc 23,0 V · Isc 11,1 A',
    data: {
      watts: 200,
      vmp: 19.2,
      amps: 10.42,
      voc: 23.0,
      isc: 11.05,
      tempCoefficient: -0.003,
    },
  }),
  makePreset({
    id: 'ective-msp-120-black',
    type: 'solar',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Ective MSP 120 Black',
    manufacturer: 'Ective',
    model: 'MSP 120 Black (120W Mono)',
    category: 'Modelle: Solarmodule',
    description: 'Schwarzes 120-W-Monokristallin-Solarmodul mit Schindelzellentechnik.',
    specsSummary: '120 W · Vmp 19,8 V · Voc 23,7 V · Isc 6,5 A',
    data: {
      watts: 120,
      vmp: 19.8,
      amps: 6.06,
      voc: 23.7,
      isc: 6.45,
      tempCoefficient: -0.0034,
    },
  }),

  // ── Wechselrichter (12 V / 24 V / 48 V) ───────────────────────────────────
  makePreset({
    id: 'victron-phoenix-12-500',
    type: 'inverter',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Victron Phoenix 12/500 VE.Direct',
    manufacturer: 'Victron Energy',
    model: 'Phoenix Inverter 12/500 VE.Direct',
    category: 'Modelle: Wechselrichter',
    description: 'Reiner Sinus-Wechselrichter (400 W Dauerleistung, 900 W Spitze).',
    specsSummary: '400 W Dauer · 900 W Spitze · 12 V · 6 W Leerlauf',
    data: {
      nominalVoltage: 12,
      continuousPower: 400,
      watts: 400,
      surgePower: 900,
      idleWatts: 6,
      // UNVERIFIED: Hersteller-Datenblatt-Wirkungsgrad lokal nicht verifiziert — VDE-Standard (85 %).
      efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter,
    },
  }),
  makePreset({
    id: 'victron-phoenix-12-1200',
    type: 'inverter',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Victron Phoenix 12/1200 VE.Direct',
    manufacturer: 'Victron Energy',
    model: 'Phoenix Inverter 12/1200 VE.Direct',
    category: 'Modelle: Wechselrichter',
    description: 'Reiner Sinus-Wechselrichter (1000 W Dauerleistung, 2200 W Spitze).',
    specsSummary: '1000 W Dauer · 2200 W Spitze · 12 V · 8 W Leerlauf',
    data: {
      nominalVoltage: 12,
      continuousPower: 1000,
      watts: 1000,
      surgePower: 2200,
      idleWatts: 8,
      // UNVERIFIED: Hersteller-Datenblatt-Wirkungsgrad lokal nicht verifiziert — VDE-Standard (85 %).
      efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter,
    },
  }),
  makePreset({
    id: 'victron-phoenix-24-1200',
    type: 'inverter',
    mode: 'electric',
    supportedVoltages: [24],
    label: 'Victron Phoenix 24/1200 VE.Direct',
    manufacturer: 'Victron Energy',
    model: 'Phoenix Inverter 24/1200 VE.Direct',
    category: 'Modelle: Wechselrichter',
    description: '24-V-Sinus-Wechselrichter (1000 W Dauerleistung, 2200 W Spitze).',
    specsSummary: '1000 W Dauer · 2200 W Spitze · 24 V · 9 W Leerlauf',
    data: {
      nominalVoltage: 24,
      continuousPower: 1000,
      watts: 1000,
      surgePower: 2200,
      idleWatts: 9,
      // UNVERIFIED: Hersteller-Datenblatt-Wirkungsgrad lokal nicht verifiziert — VDE-Standard (85 %).
      efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter,
    },
  }),
  makePreset({
    id: 'victron-phoenix-48-1200',
    type: 'inverter',
    mode: 'electric',
    supportedVoltages: [48],
    label: 'Victron Phoenix 48/1200 VE.Direct',
    manufacturer: 'Victron Energy',
    model: 'Phoenix Inverter 48/1200 VE.Direct',
    category: 'Modelle: Wechselrichter',
    description: '48-V-Sinus-Wechselrichter (1000 W Dauerleistung, 2200 W Spitze).',
    specsSummary: '1000 W Dauer · 2200 W Spitze · 48 V · 10 W Leerlauf',
    data: {
      nominalVoltage: 48,
      continuousPower: 1000,
      watts: 1000,
      surgePower: 2200,
      idleWatts: 10,
      // UNVERIFIED: Hersteller-Datenblatt-Wirkungsgrad lokal nicht verifiziert — VDE-Standard (85 %).
      efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter,
    },
  }),
  makePreset({
    id: 'victron-multiplus-12-1600-70',
    type: 'inverter',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Victron MultiPlus 12/1600/70',
    manufacturer: 'Victron Energy',
    model: 'MultiPlus 12/1600/70-16',
    category: 'Modelle: Wechselrichter',
    description:
      'Wechselrichter-Ladegerät-Kombi (1300 W Dauer, 2800 W Spitze, 70 A Lader, 16 A ATS, Erdungsrelais).',
    specsSummary: '1300 W Dauer · 12 V · 70 A Lader · 16 A ATS',
    // Integriertes automatisches Erdungsrelais (N-PE im Inselbetrieb) laut Victron MultiPlus Datenblatt.
    data: {
      nominalVoltage: 12,
      continuousPower: 1300,
      watts: 1300,
      surgePower: 2800,
      idleWatts: 10,
      // UNVERIFIED: Hersteller-Datenblatt-Wirkungsgrad lokal nicht verifiziert — VDE-Standard (85 %).
      efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter,
      chargerAmps: 70,
      chargerEfficiency: 90,
      hasTransferSwitch: true,
      transferSwitchAmps: 16,
      acInputLimitAmps: 16,
      neutralEarthBond: 'dynamic',
    },
  }),
  makePreset({
    id: 'victron-multiplus-12-2000-80',
    type: 'inverter',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Victron MultiPlus 12/2000/80',
    manufacturer: 'Victron Energy',
    model: 'MultiPlus 12/2000/80-32',
    category: 'Modelle: Wechselrichter',
    description:
      'Leistungsstarke MultiPlus-Kombi (1600 W Dauer, 3500 W Spitze, 80 A Lader, 32 A ATS, Erdungsrelais).',
    specsSummary: '1600 W Dauer · 12 V · 80 A Lader · 32 A ATS',
    data: {
      nominalVoltage: 12,
      continuousPower: 1600,
      watts: 1600,
      surgePower: 3500,
      idleWatts: 11,
      // UNVERIFIED: Hersteller-Datenblatt-Wirkungsgrad lokal nicht verifiziert — VDE-Standard (85 %).
      efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter,
      chargerAmps: 80,
      chargerEfficiency: 90,
      hasTransferSwitch: true,
      transferSwitchAmps: 32,
      acInputLimitAmps: 32,
      neutralEarthBond: 'dynamic',
    },
  }),
  makePreset({
    id: 'victron-multiplus-12-3000-120-50',
    type: 'inverter',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Victron MultiPlus 12/3000/120-50',
    manufacturer: 'Victron Energy',
    model: 'MultiPlus 12/3000/120-50',
    category: 'Modelle: Wechselrichter',
    description:
      'Hochleistungs-Wechselrichter-Ladegerät-Kombi (2400 W Dauer, 6000 W Spitze, 120 A Lader, 50 A ATS, Erdungsrelais).',
    specsSummary: '2400 W Dauer · 12 V · 120 A Lader · 50 A ATS',
    data: {
      nominalVoltage: 12,
      continuousPower: 2400,
      watts: 2400,
      surgePower: 6000,
      idleWatts: 20,
      // UNVERIFIED: Hersteller-Datenblatt-Wirkungsgrad lokal nicht verifiziert — VDE-Standard (85 %).
      efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter,
      chargerAmps: 120,
      chargerEfficiency: 90,
      hasTransferSwitch: true,
      transferSwitchAmps: 50,
      acInputLimitAmps: 50,
      neutralEarthBond: 'dynamic',
    },
  }),
  makePreset({
    id: 'victron-multiplus-24-3000-70-50',
    type: 'inverter',
    mode: 'electric',
    supportedVoltages: [24],
    label: 'Victron MultiPlus 24/3000/70-50',
    manufacturer: 'Victron Energy',
    model: 'MultiPlus 24/3000/70-50',
    category: 'Modelle: Wechselrichter',
    description:
      '24-V-Wechselrichter-Ladegerät-Kombi (2400 W Dauer, 6000 W Spitze, 70 A Lader, 50 A ATS, Erdungsrelais).',
    specsSummary: '2400 W Dauer · 24 V · 70 A Lader · 50 A ATS',
    data: {
      nominalVoltage: 24,
      continuousPower: 2400,
      watts: 2400,
      surgePower: 6000,
      idleWatts: 22,
      // UNVERIFIED: Hersteller-Datenblatt-Wirkungsgrad lokal nicht verifiziert — VDE-Standard (85 %).
      efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter,
      chargerAmps: 70,
      chargerEfficiency: 90,
      hasTransferSwitch: true,
      transferSwitchAmps: 50,
      acInputLimitAmps: 50,
      neutralEarthBond: 'dynamic',
    },
  }),
  makePreset({
    id: 'victron-multiplus-ii-48-3000-35-32',
    type: 'inverter',
    mode: 'electric',
    supportedVoltages: [48],
    label: 'Victron MultiPlus-II 48/3000/35-32',
    manufacturer: 'Victron Energy',
    model: 'MultiPlus-II 48/3000/35-32',
    category: 'Modelle: Wechselrichter',
    description:
      '48-V-Wechselrichter-Ladegerät-Kombi (2400 W Dauer, 5500 W Spitze, 35 A Lader, 32 A ATS, Erdungsrelais).',
    specsSummary: '2400 W Dauer · 48 V · 35 A Lader · 32 A ATS',
    data: {
      nominalVoltage: 48,
      continuousPower: 2400,
      watts: 2400,
      surgePower: 5500,
      idleWatts: 11,
      // UNVERIFIED: Hersteller-Datenblatt-Wirkungsgrad lokal nicht verifiziert — VDE-Standard (85 %).
      efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter,
      chargerAmps: 35,
      chargerEfficiency: 95,
      hasTransferSwitch: true,
      transferSwitchAmps: 32,
      acInputLimitAmps: 32,
      neutralEarthBond: 'dynamic',
    },
  }),
  makePreset({
    id: 'ective-ssi-15-1500w',
    type: 'inverter',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Ective SSI 15 1500W',
    manufacturer: 'Ective',
    model: 'SSI 15 (1500W Kombi)',
    category: 'Modelle: Wechselrichter',
    description:
      'Wechselrichter-Ladegerät-Kombi mit Netzvorrangschaltung (1500 W Dauer, 3000 W Spitze, 20 A Lader, 16 A ATS).',
    specsSummary: '1500 W Dauer · 12 V · 20 A Lader · 16 A ATS',
    data: {
      nominalVoltage: 12,
      continuousPower: 1500,
      watts: 1500,
      surgePower: 3000,
      idleWatts: 15,
      // UNVERIFIED: Hersteller-Datenblatt-Wirkungsgrad lokal nicht verifiziert — VDE-Standard (85 %).
      efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter,
      chargerAmps: 20,
      chargerEfficiency: 88,
      hasTransferSwitch: true,
      transferSwitchAmps: 16,
      acInputLimitAmps: 16,
    },
  }),
  makePreset({
    id: 'renogy-2000w-pure-sine',
    type: 'inverter',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Renogy 2000W Pure Sine Wave',
    manufacturer: 'Renogy',
    model: '2000W 12V Pure Sine Wave Inverter',
    category: 'Modelle: Wechselrichter',
    description: '2000-W-Sinuswechselrichter mit 4000 W Spitzenleistung.',
    specsSummary: '2000 W Dauer · 4000 W Spitze · 12 V · 20 W Leerlauf',
    data: {
      nominalVoltage: 12,
      continuousPower: 2000,
      watts: 2000,
      surgePower: 4000,
      idleWatts: 20,
      // UNVERIFIED: Hersteller-Datenblatt-Wirkungsgrad lokal nicht verifiziert — VDE-Standard (85 %).
      efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter,
    },
  }),
  makePreset({
    id: 'ective-si-15-1500w',
    type: 'inverter',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Ective SI 15 1500W',
    manufacturer: 'Ective',
    model: 'SI 15 (1500W Sinus)',
    category: 'Modelle: Wechselrichter',
    description: 'Reiner Sinuswechselrichter mit 1500 W Dauer- und 3000 W Spitzenleistung.',
    specsSummary: '1500 W Dauer · 3000 W Spitze · 12 V · 12 W Leerlauf',
    data: {
      nominalVoltage: 12,
      continuousPower: 1500,
      watts: 1500,
      surgePower: 3000,
      idleWatts: 12,
      // UNVERIFIED: Hersteller-Datenblatt-Wirkungsgrad lokal nicht verifiziert — VDE-Standard (85 %).
      efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter,
    },
  }),
  makePreset({
    id: 'buettner-mt-1700-si-n',
    type: 'inverter',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Büttner MT 1700 SI-N',
    manufacturer: 'Büttner',
    model: 'MT 1700 SI-N (1700W Sinus + NVS)',
    category: 'Modelle: Wechselrichter',
    description: '1700-W-Sinuswechselrichter mit integrierter 16-A-Netzvorrangschaltung.',
    specsSummary: '1700 W Dauer · 3000 W Spitze · 16 A NVS',
    data: {
      nominalVoltage: 12,
      continuousPower: 1700,
      watts: 1700,
      surgePower: 3000,
      idleWatts: 18,
      hasTransferSwitch: true,
      transferSwitchAmps: 16,
      acInputLimitAmps: 16,
      // UNVERIFIED: Hersteller-Datenblatt-Wirkungsgrad lokal nicht verifiziert — VDE-Standard (85 %).
      efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.inverter,
    },
  }),

  // ── Verteilung & Schutz (Sicherungsverteiler, Sammelschienen, Shunts, Schalter, Sicherungen, ATS) ──
  makePreset({
    id: 'victron-lynx-distributor-m10',
    type: 'fusedBusbar',
    mode: 'electric',
    label: 'Victron Lynx Distributor (M10)',
    manufacturer: 'Victron Energy',
    model: 'Lynx Distributor (M10, 1000 A)',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Zweipoliger 1000-A-DC-Sicherungsverteiler mit 4 MEGA-Sicherungsplätzen (32 V DC).',
    specsSummary: '1000 A Bus · 4× MEGA (250/60/50/40 A) · 12/24 V',
    supportedVoltages: [12, 24] as const,
    data: {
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
  }),
  makePreset({
    id: 'victron-lynx-distributor-m10-48v',
    type: 'fusedBusbar',
    mode: 'electric',
    label: 'Victron Lynx Distributor 48V (58V MEGA)',
    manufacturer: 'Victron Energy',
    model: 'Lynx Distributor (M10, 1000 A, 58 V MEGA)',
    category: 'Modelle: Schutz & Verteilung',
    description:
      'Zweipoliger 1000-A-DC-Sicherungsverteiler für 48-V-Systeme mit 4 vorbestückten 58-V-MEGA-Sicherungsplätzen (2 kA AIC).',
    specsSummary: '1000 A Bus · 4× 58 V MEGA (125/60/50/40 A) · 48 V',
    supportedVoltages: [48] as const,
    data: {
      rating: 1000,
      slot1Rating: 125,
      slot1FuseType: 'mega',
      slot1Label: 'Wechselrichter',
      slot1MaxVoltageV: 58,
      slot1BreakingCapacityA: 2_000,
      slot2Rating: 60,
      slot2FuseType: 'mega',
      slot2Label: 'DC-DC Wandler',
      slot2MaxVoltageV: 58,
      slot2BreakingCapacityA: 2_000,
      slot3Rating: 50,
      slot3FuseType: 'mega',
      slot3Label: 'MPPT Solar',
      slot3MaxVoltageV: 58,
      slot3BreakingCapacityA: 2_000,
      slot4Rating: 40,
      slot4FuseType: 'mega',
      slot4Label: '48V Verbraucher',
      slot4MaxVoltageV: 58,
      slot4BreakingCapacityA: 2_000,
    },
  }),
  makePreset({
    id: 'blue-sea-safetyhub-150',
    type: 'fusedBusbar',
    mode: 'electric',
    label: 'Blue Sea SafetyHub 150',
    manufacturer: 'Blue Sea Systems',
    model: 'SafetyHub 150 Fuse Block (7748)',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Kompakter zweipoliger Sicherungsverteiler bis 200 A mit 4 MIDI-Hochstromabgängen.',
    specsSummary: '200 A Bus · 4× MIDI (100/60/40/30 A) · 12/24 V',
    supportedVoltages: [12, 24] as const,
    data: {
      rating: 200,
      slot1Rating: 100,
      slot1FuseType: 'midi',
      slot1Label: 'Wechselrichter',
      slot2Rating: 60,
      slot2FuseType: 'midi',
      slot2Label: 'Ladebooster',
      slot3Rating: 40,
      slot3FuseType: 'midi',
      slot3Label: 'Solarregler',
      slot4Rating: 30,
      slot4FuseType: 'midi',
      slot4Label: '12V Verteiler',
    },
  }),
  makePreset({
    id: 'blue-sea-powerbar-600a',
    type: 'busbar',
    mode: 'electric',
    label: 'Blue Sea PowerBar 600A',
    manufacturer: 'Blue Sea Systems',
    model: 'PowerBar 600A BusBar (2104)',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Hochstrom-Sammelschiene aus verzinntem Kupfer für bis zu 600 A Dauerstrom.',
    specsSummary: '600 A Dauerstrom · 12/24/48 V',
    supportedVoltages: [12, 24, 48] as const,
    data: {
      rating: 600,
    },
  }),
  makePreset({
    id: 'blue-sea-dualbus-plus-150a',
    type: 'busbar',
    mode: 'electric',
    label: 'Blue Sea DualBus Plus 150A',
    manufacturer: 'Blue Sea Systems',
    model: 'DualBus Plus 150A (2722)',
    category: 'Modelle: Schutz & Verteilung',
    description:
      'Kompakte zweipolige 150-A-Sammelschiene (Plus & Minus) mit isolierter Abdeckung für Nebenverteiler.',
    specsSummary: '150 A Dauerstrom · Zweipolig (+/-) · 12/24/48 V',
    supportedVoltages: [12, 24, 48] as const,
    data: {
      role: 'dual',
      rating: 150,
    },
  }),
  makePreset({
    id: 'victron-smartshunt-500a',
    type: 'shunt',
    mode: 'electric',
    label: 'Victron SmartShunt 500A',
    manufacturer: 'Victron Energy',
    model: 'SmartShunt 500A/50mV',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Bluetooth-Batteriemonitor (Shunt) bis 500 A Dauerstrom für 12/24/48-V-Systeme.',
    specsSummary: '500 A Dauerstrom · Shunt · 12/24/48 V',
    supportedVoltages: [12, 24, 48] as const,
    data: {
      rating: 500,
    },
  }),
  makePreset({
    id: 'victron-smartshunt-300a',
    type: 'shunt',
    mode: 'electric',
    label: 'Victron SmartShunt 300A',
    manufacturer: 'Victron Energy',
    model: 'SmartShunt 300A/50mV',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Kompakter Bluetooth-Batteriemonitor (Shunt) bis 300 A Dauerstrom.',
    specsSummary: '300 A Dauerstrom · Shunt · 12/24/48 V',
    supportedVoltages: [12, 24, 48] as const,
    data: {
      rating: 300,
    },
  }),
  makePreset({
    id: 'votronic-battery-computer-400s',
    type: 'shunt',
    mode: 'electric',
    label: 'Votronic Batterie-Computer 400 S',
    manufacturer: 'Votronic',
    model: 'LCD-Batterie-Computer 400 S (400 A Shunt)',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Präzisions-Messshunt bis 400 A Dauerstrom mit LCD-Anzeige für Reisemobile.',
    specsSummary: '400 A Dauerstrom · Shunt · 12/24 V',
    supportedVoltages: [12, 24] as const,
    data: {
      rating: 400,
    },
  }),
  makePreset({
    id: 'blue-sea-m-series-6006',
    type: 'mainSwitch',
    mode: 'electric',
    label: 'Blue Sea m-Series 6006 (300A)',
    manufacturer: 'Blue Sea Systems',
    model: 'm-Series Mini On-Off 6006 (300 A)',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Kompakter Batterie-Hauptschalter mit 300 A Dauerstrombelastbarkeit.',
    specsSummary: '300 A Dauerstrom · Hauptschalter · 12/24/48 V',
    supportedVoltages: [12, 24, 48] as const,
    data: {
      rating: 300,
    },
  }),
  makePreset({
    id: 'victron-battery-switch-275a',
    type: 'mainSwitch',
    mode: 'electric',
    label: 'Victron Battery Switch 275A',
    manufacturer: 'Victron Energy',
    model: 'Battery Switch ON/OFF 275A',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Batterie-Trennschalter bis 275 A Dauerstrom (bis 48 V DC).',
    specsSummary: '275 A Dauerstrom · Hauptschalter · 12/24/48 V',
    supportedVoltages: [12, 24, 48] as const,
    data: {
      rating: 275,
    },
  }),
  makePreset({
    id: 'blue-sea-mrbf-250a',
    type: 'fuse',
    mode: 'electric',
    label: 'Blue Sea MRBF Polsicherung 250A',
    manufacturer: 'Blue Sea Systems',
    model: 'MRBF Terminal Fuse Block + 250A',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Kompakte Hochstrom-Polsicherung direkt am Batteriepol (10 kA @ 14 V).',
    specsSummary: '250 A · MRBF · 12/24/48 V',
    supportedVoltages: [12, 24, 48] as const,
    data: {
      rating: 250,
      fuseType: 'mrbf',
    },
  }),
  makePreset({
    id: 'ective-us-12-ats',
    type: 'transferSwitch',
    mode: 'electric',
    label: 'Ective US 12 Netzvorrangschaltung',
    manufacturer: 'Ective',
    model: 'US 12 (12 A / 2700 W NVS)',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Automatische, verriegelte 230-V-Netzvorrangschaltung bis 12 A Dauerstrom.',
    specsSummary: '12 A · 230 V ATS · verriegelt',
    supportedVoltages: [12, 24, 48] as const,
    data: {
      transferSwitchAmps: 12,
      interlocked: true,
    },
  }),

  // ── Schutz & Verteilung (Sicherungen, Hauptschalter, Busbars, Shunts, ATS, Landstrom) ──
  makePreset({
    id: 'bluesea-mrbf-150a',
    type: 'fuse',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Blue Sea MRBF 150A Pol-Sicherung',
    manufacturer: 'Blue Sea Systems',
    model: 'MRBF Terminal Fuse 150A (5185)',
    category: 'Modelle: Schutz & Verteilung',
    description:
      'Kompakte Batteriepol-Sicherung bis 58 V DC (AIC spannungsabhängig: 10 kA@14 V / 5 kA@32 V / 2 kA@58 V).',
    specsSummary: '150 A · MRBF · bis 58 V DC',
    data: {
      rating: 150,
      fuseType: 'mrbf',
    },
  }),
  makePreset({
    id: 'bluesea-class-t-200a',
    type: 'fuse',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Blue Sea Class T 200A Hauptsicherung',
    manufacturer: 'Blue Sea Systems',
    model: 'Class T Fuse 200A (5117)',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Hochstrom-Hauptsicherung für LiFePO4-Bänke mit 20 kA Abschaltvermögen bis 160 V DC.',
    specsSummary: '200 A · Class T · 20 kA AIC · bis 160 V DC',
    data: {
      rating: 200,
      fuseType: 'classT',
      fuseBreakingCapacity: 20_000,
    },
  }),
  makePreset({
    id: 'victron-mega-fuse-200a-32v',
    type: 'fuse',
    mode: 'electric',
    supportedVoltages: [12, 24],
    label: 'Victron MEGA-Fuse 200A / 32V',
    manufacturer: 'Victron Energy',
    model: 'MEGA-fuse 200A/32V',
    category: 'Modelle: Schutz & Verteilung',
    description:
      'Hochstrom-Streifensicherung (200 A) für 12-V- und 24-V-Hauptleitungen (2 kA AIC @ 32 V DC).',
    specsSummary: '200 A · MEGA · 12/24 V · 2 kA AIC',
    data: {
      rating: 200,
      fuseType: 'mega',
      fuseBreakingCapacity: 2_000,
    },
  }),
  makePreset({
    id: 'victron-midi-fuse-60a-32v',
    type: 'fuse',
    mode: 'electric',
    supportedVoltages: [12, 24],
    label: 'Victron MIDI-Fuse 60A / 32V',
    manufacturer: 'Victron Energy',
    model: 'MIDI-fuse 60A/32V',
    category: 'Modelle: Schutz & Verteilung',
    description: 'MIDI-Sicherung (60 A) für Ladebooster- und MPPT-Zuleitungen in 12/24-V-Anlagen.',
    specsSummary: '60 A · MIDI · 12/24 V · 2 kA AIC',
    data: {
      rating: 60,
      fuseType: 'midi',
      fuseBreakingCapacity: 2_000,
    },
  }),
  makePreset({
    id: 'littelfuse-spf-15a-gpv',
    type: 'fuse',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Littelfuse SPF 15A gPV (10×38 mm)',
    manufacturer: 'Littelfuse',
    model: 'SPF 15A 1000V DC (0SPF015.T)',
    category: 'Modelle: Schutz & Verteilung',
    description:
      'IEC 60269-6 10×38-mm-PV-Zylindersicherung (15 A) für Hochvolt-Solarstränge bis 1 000 V DC (10 kA AIC).',
    specsSummary: '15 A · gPV 10×38 mm · bis 1 000 V DC · 10 kA AIC',
    data: {
      rating: 15,
      fuseType: 'gpv',
      fuseMaxVoltageV: 1_000,
      fuseBreakingCapacity: 10_000,
    },
  }),
  makePreset({
    id: 'littelfuse-spf-30a-gpv',
    type: 'fuse',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Littelfuse SPF 30A gPV (10×38 mm)',
    manufacturer: 'Littelfuse',
    model: 'SPF 30A 1000V DC (0SPF030.T)',
    category: 'Modelle: Schutz & Verteilung',
    description:
      'IEC 60269-6 10×38-mm-PV-Zylindersicherung (30 A) für parallele Solarstränge bis 1 000 V DC (10 kA AIC).',
    specsSummary: '30 A · gPV 10×38 mm · bis 1 000 V DC · 10 kA AIC',
    data: {
      rating: 30,
      fuseType: 'gpv',
      fuseMaxVoltageV: 1_000,
      fuseBreakingCapacity: 10_000,
    },
  }),
  makePreset({
    id: 'victron-lynx-power-in-1000a',
    type: 'busbar',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Victron Lynx Power In (1000A)',
    manufacturer: 'Victron Energy',
    model: 'Lynx Power In M8/M10 (1000A)',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Modulare 1000-A-DC-Sammelschiene für 12-, 24- und 48-V-Systeme.',
    specsSummary: '1000 A · 12/24/48 V DC · Plus-Schiene',
    data: {
      role: 'positive',
      rating: 1000,
    },
  }),
  makePreset({
    id: 'bluesea-2301-busbar-150a',
    type: 'busbar',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Blue Sea 2301 Common BusBar 150A',
    manufacturer: 'Blue Sea Systems',
    model: 'Common 150A BusBar (2301)',
    category: 'Modelle: Schutz & Verteilung',
    description: '150-A-Minus-Sammelschiene mit 10 Abgängen bis 48 V DC.',
    specsSummary: '150 A · 12/24/48 V DC · Minus-Schiene',
    data: {
      role: 'negative',
      rating: 150,
    },
  }),
  makePreset({
    id: 'victron-bmv-712-smart-500a',
    type: 'shunt',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Victron BMV-712 Smart (500A)',
    manufacturer: 'Victron Energy',
    model: 'BMV-712 Smart (500A/50mV)',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Präzisions-Batteriemonitor mit Display und 500-A-Shunt (6,5–70 V DC).',
    specsSummary: '500 A · 6,5–70 V DC · Display & Bluetooth',
    data: {
      rating: 500,
    },
  }),
  makePreset({
    id: 'victron-filax-2-16a',
    type: 'transferSwitch',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Victron Filax 2 (16A ATS)',
    manufacturer: 'Victron Energy',
    model: 'Filax 2 Transfer Switch 230V/16A',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Ultraschnelle, gegeneinander verriegelte 230-V-Netzvorrangschaltung (16 A).',
    specsSummary: '16 A · 230 V AC · verriegelt',
    data: {
      transferSwitchAmps: 16,
      interlocked: true,
    },
  }),
  makePreset({
    id: 'mennekes-cee-16a-shore-rcd',
    type: 'shorePower',
    mode: 'electric',
    supportedVoltages: [12, 24, 48],
    label: 'Mennekes CEE 16A Einspeisung + FI/LS',
    manufacturer: 'Mennekes',
    model: 'CEE 16A 230V Einspeisung mit FI/LS 30mA',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Normgerechte 230-V-CEE-Landstromeinspeisung (16 A, TN-S, mit 30-mA-FI/LS).',
    specsSummary: '16 A · 230 V AC · TN-S · FI 30 mA',
    data: {
      hasRcd: true,
      rcdType: 'A',
      rating: 16,
      systemForm: 'TN-S',
    },
  }),

  // ── Wasserpumpen ──────────────────────────────────────────────────────────
  makePreset({
    id: 'seaflo-33-series-12v',
    type: 'pump',
    mode: 'water',
    label: 'Seaflo 33-Series 12V',
    manufacturer: 'Seaflo',
    model: 'SFDP1-030-045-33 (11,3 L/min, 3,1 bar)',
    category: 'Modelle: Wasserpumpen',
    description: 'Selbstansaugende 3-Kammer-Druckwasserpumpe (11,3 L/min, 45 PSI).',
    specsSummary: '11,3 L/min · 3,1 bar · 12 V · 96 W',
    data: {
      watts: 96,
      flowRateLpm: 11.3,
      cutoffPressureBar: 3.1,
      dailyDutyMinutes: 15,
      kind: 'fresh',
    },
  }),
  makePreset({
    id: 'seaflo-42-series-12v',
    type: 'pump',
    mode: 'water',
    label: 'Seaflo 42-Series 12V',
    manufacturer: 'Seaflo',
    model: 'SFDP1-030-055-42 (11,3 L/min, 3,8 bar)',
    category: 'Modelle: Wasserpumpen',
    description: 'Leise 4-Kammer-Druckwasserpumpe mit Bypass (11,3 L/min, 55 PSI).',
    specsSummary: '11,3 L/min · 3,8 bar · 12 V · 90 W',
    data: {
      watts: 90,
      flowRateLpm: 11.3,
      cutoffPressureBar: 3.8,
      dailyDutyMinutes: 15,
      kind: 'fresh',
    },
  }),
  makePreset({
    id: 'seaflo-51-series-12v',
    type: 'pump',
    mode: 'water',
    label: 'Seaflo 51-Series 12V',
    manufacturer: 'Seaflo',
    model: 'SFDP1-050-060-51 (18,9 L/min, 4,2 bar)',
    category: 'Modelle: Wasserpumpen',
    description: 'Leistungsstarke 5-Kammer-Druckwasserpumpe für Dusche & Spüle (18,9 L/min).',
    specsSummary: '18,9 L/min · 4,2 bar · 12 V · 180 W',
    data: {
      watts: 180,
      flowRateLpm: 18.9,
      cutoffPressureBar: 4.2,
      dailyDutyMinutes: 15,
      kind: 'fresh',
    },
  }),
  makePreset({
    id: 'shurflo-trail-king-7',
    type: 'pump',
    mode: 'water',
    label: 'Shurflo Trail King 7 12V',
    manufacturer: 'Shurflo',
    model: 'Trail King 7 (7 L/min, 1,4 bar)',
    category: 'Modelle: Wasserpumpen',
    description: 'Bewährte 12-V-Membranpumpe für kleine Frischwassersysteme.',
    specsSummary: '7,0 L/min · 1,4 bar · 12 V · 60 W',
    data: {
      watts: 60,
      flowRateLpm: 7.0,
      cutoffPressureBar: 1.4,
      dailyDutyMinutes: 15,
      kind: 'fresh',
    },
  }),

  // ── Elektroblöcke (EBL / Verteilermodule) ─────────────────────────────────
  makePreset({
    id: 'schaudt-ebl-99',
    type: 'electroblock',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Schaudt EBL 99',
    manufacturer: 'Schaudt / Lippert',
    model: 'EBL 99 (LAS 1218)',
    category: 'Modelle: Elektroblock (EBL)',
    description:
      'Klassischer Wohnmobil-Elektroblock mit 18-A-Lademodul (Blei/Gel), internem Trennrelais und Mess-Shunt. Pinbelegung laut Herstellerhandbuch prüfen.',
    specsSummary: '18 A Lader · Internes Trennrelais · Interner Shunt · 12 V',
    data: {
      eblModel: 'schaudt-ebl-99',
      amps: 18,
      efficiency: 88,
      hasInternalTrennrelais: true,
      trennrelaisDisabled: false,
      trennrelaisMode: 'active',
      hasInternalShunt: true,
      shuntRouting: 'external',
    },
  }),
  makePreset({
    id: 'schaudt-ebl-119',
    type: 'electroblock',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Schaudt EBL 119',
    manufacturer: 'Schaudt / Lippert',
    model: 'EBL 119 (LAS 1218 Bus)',
    category: 'Modelle: Elektroblock (EBL)',
    description:
      'Serien-Elektroblock mit 18-A-Lademodul, integriertem Trennrelais und Batteriestrom-Shunt. Pinbelegung laut Herstellerhandbuch prüfen.',
    specsSummary: '18 A Lader · Internes Trennrelais · Interner Shunt · 12 V',
    data: {
      eblModel: 'schaudt-ebl-119',
      amps: 18,
      efficiency: 88,
      hasInternalTrennrelais: true,
      trennrelaisDisabled: false,
      trennrelaisMode: 'active',
      hasInternalShunt: true,
      shuntRouting: 'external',
    },
  }),
  makePreset({
    id: 'schaudt-ebl-211',
    type: 'electroblock',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Schaudt EBL 211',
    manufacturer: 'Schaudt / Lippert',
    model: 'EBL 211 (LAS 1218)',
    category: 'Modelle: Elektroblock (EBL)',
    description:
      'Kompakter Kastenwagen-Elektroblock mit 18-A-Lademodul und internem Trennrelais (ohne internen Batteriemonitor-Shunt). Pinbelegung laut Herstellerhandbuch prüfen.',
    specsSummary: '18 A Lader · Internes Trennrelais · Kein interner Shunt · 12 V',
    data: {
      eblModel: 'schaudt-ebl-211',
      amps: 18,
      efficiency: 88,
      hasInternalTrennrelais: true,
      trennrelaisDisabled: false,
      trennrelaisMode: 'active',
      hasInternalShunt: false,
      shuntRouting: 'external',
    },
  }),
  makePreset({
    id: 'schaudt-ebl-227',
    type: 'electroblock',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Schaudt EBL 227',
    manufacturer: 'Schaudt / Lippert',
    model: 'EBL 227 (LAS 1218 Bus)',
    category: 'Modelle: Elektroblock (EBL)',
    description:
      'OVP-fähiger Elektroblock mit 18-A-Lademodul, internem Trennrelais und Mess-Shunt. Pinbelegung laut Herstellerhandbuch prüfen.',
    specsSummary: '18 A Lader · Internes Trennrelais · Interner Shunt · 12 V',
    data: {
      eblModel: 'schaudt-ebl-227',
      amps: 18,
      efficiency: 88,
      hasInternalTrennrelais: true,
      trennrelaisDisabled: false,
      trennrelaisMode: 'active',
      hasInternalShunt: true,
      shuntRouting: 'external',
    },
  }),
  makePreset({
    id: 'cbe-ds300',
    type: 'electroblock',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'CBE DS300 (+ CB516)',
    manufacturer: 'CBE',
    model: 'DS300 Verteiler + CB516-3 (16 A)',
    category: 'Modelle: Elektroblock (EBL)',
    description:
      'Verteilermodul DS300 mit 16-A-Landstromlader und internem Trennrelais (Brücke R37 laut CBE-Handbuch bei Ladebooster beachten).',
    specsSummary: '16 A Lader · Internes Trennrelais · Kein interner Shunt · 12 V',
    data: {
      eblModel: 'cbe-ds300',
      amps: 16,
      efficiency: 88,
      hasInternalTrennrelais: true,
      trennrelaisDisabled: false,
      trennrelaisMode: 'active',
      hasInternalShunt: false,
      shuntRouting: 'external',
    },
  }),
  makePreset({
    id: 'nordelettronica-ne355',
    type: 'electroblock',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Nordelettronica NE355 (+ NE287)',
    manufacturer: 'Nordelettronica',
    model: 'NE355 Verteiler + NE287 (17 A)',
    category: 'Modelle: Elektroblock (EBL)',
    description:
      'Sicherungs- und Verteilermodul NE355 mit 17-A-Lader, internem Trennrelais und Strommessung. Pinbelegung laut Herstellerhandbuch prüfen.',
    specsSummary: '17 A Lader · Internes Trennrelais · Interner Shunt · 12 V',
    data: {
      eblModel: 'nordelettronica-ne355',
      amps: 17,
      efficiency: 88,
      hasInternalTrennrelais: true,
      trennrelaisDisabled: false,
      trennrelaisMode: 'active',
      hasInternalShunt: true,
      shuntRouting: 'external',
    },
  }),

  // ── Weitere DACH-Marken: Büttner ──────────────────────────────────────────
  makePreset({
    id: 'buettner-mt-lb-50',
    type: 'dcdcCharger',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Büttner MT LB 50 Lade-Booster',
    manufacturer: 'Büttner',
    model: 'MT LB 50 (50 A B2B)',
    category: 'Modelle: Ladebooster',
    description: '50-A-Ladebooster aus dem DACH-Wohnmobil-Standardprogramm mit LiFePO4-Kennlinie.',
    specsSummary: '50 A · 12 V → 12 V · D+ · 93 %',
    data: {
      amps: 50,
      efficiency: 93,
      outputVoltageV: 12,
      controlSignal: 'dplus',
      dplusRequirement: 'D+-Signal zur sicheren Trennung bei stehendem Motor empfohlen.',
    },
  }),
  makePreset({
    id: 'buettner-mt-mpp-360',
    type: 'mpptController',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Büttner MT MPP 360',
    manufacturer: 'Büttner',
    model: 'MT MPP 360 (22 A / 50 V)',
    category: 'Modelle: Solar-Laderegler',
    description: 'MPPT-Solarladeregler für Camper-Anlagen bis 360 Wp.',
    specsSummary: '22 A · max. 50 V PV · 96 %',
    data: {
      amps: 22,
      efficiency: 96,
      maxPvVoltage: 50,
      maxPvIsc: 25,
      startupVoltageOffset: 2,
    },
  }),

  // ── Erweiterte Verteilung, Zweipol-Verteiler & Shunts ─────────────────────
  makePreset({
    id: 'victron-smartshunt-1000',
    type: 'shunt',
    mode: 'electric',
    label: 'Victron SmartShunt 1000 A',
    manufacturer: 'Victron Energy',
    model: 'SmartShunt 1000A/50mV',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Hochstrom-Batteriemonitor (1000 A) für große Wechselrichter- und Lithium-Systeme.',
    specsSummary: '1000 A · 50 mV · Bluetooth',
    supportedVoltages: [12, 24, 48],
    data: {
      rating: 1000,
    },
  }),
  makePreset({
    id: 'votronic-smart-shunt-200',
    type: 'shunt',
    mode: 'electric',
    label: 'Votronic Smart-Shunt 200 S',
    manufacturer: 'Votronic',
    model: 'Smart-Shunt 200 S (200 A)',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Präzisions-Messshunt bis 200 A Dauerstrom für Votronic Batterie-Computer.',
    specsSummary: '200 A · Dauerstrom · Minusleitung',
    supportedVoltages: [12, 24],
    data: {
      rating: 200,
    },
  }),
  makePreset({
    id: 'bluesea-st-blade-6-dual',
    type: 'busbar',
    mode: 'electric',
    label: 'Blue Sea ST Blade 6-fach (Plus/Minus)',
    manufacturer: 'Blue Sea Systems',
    model: 'ST Blade Fuse Block 5025 (6-fach)',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Zweipoliger Sicherungshalter mit 6 ATO/ATC-Abgängen und integrierter Minus-Sammelschiene.',
    specsSummary: '100 A · Zweipolig (+/-) · 6× ATO',
    supportedVoltages: [12, 24],
    data: {
      role: 'dual',
      rating: 100,
      fused: true,
      fuseSlots: 6,
      branchFuseRating: 15,
      fuseType: 'ato',
    },
  }),
  makePreset({
    id: 'bluesea-st-blade-12-dual',
    type: 'busbar',
    mode: 'electric',
    label: 'Blue Sea ST Blade 12-fach (Plus/Minus)',
    manufacturer: 'Blue Sea Systems',
    model: 'ST Blade Fuse Block 5026 (12-fach)',
    category: 'Modelle: Schutz & Verteilung',
    description:
      'Zweipoliger Sicherungshalter mit 12 ATO/ATC-Abgängen (bis 30 A je Abgang) und integrierter Minus-Sammelschiene.',
    specsSummary: '100 A · Zweipolig (+/-) · 12× ATO',
    supportedVoltages: [12, 24],
    data: {
      role: 'dual',
      rating: 100,
      fused: true,
      fuseSlots: 12,
      branchFuseRating: 15,
      fuseType: 'ato',
    },
  }),
  makePreset({
    id: 'bluesea-minibus-100a',
    type: 'busbar',
    mode: 'electric',
    label: 'Blue Sea MiniBus 100 A',
    manufacturer: 'Blue Sea Systems',
    model: 'MiniBus 2304 (100 A · 5× M4)',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Kompakte einpolige 100-A-Sammelschiene für saubere DC-Unterverteilungen.',
    specsSummary: '100 A · Einpolig (+) · 5 Anschlüsse',
    supportedVoltages: [12, 24, 48],
    data: {
      role: 'positive',
      rating: 100,
    },
  }),
  makePreset({
    id: 'victron-mega-fuse-150a',
    type: 'fuse',
    mode: 'electric',
    label: 'Victron MEGA-Sicherung 150 A',
    manufacturer: 'Victron Energy',
    model: 'MEGA-Fuse 150A/32V',
    category: 'Modelle: Schutz & Verteilung',
    description: 'Hochstrom-Bolzensicherung (MEGA) für Batterie-Hauptleitung oder Wechselrichter.',
    specsSummary: '150 A · MEGA · 32 V DC',
    supportedVoltages: [12, 24],
    data: {
      rating: 150,
      fuseType: 'mega',
    },
  }),
  // ── Powerstations (EcoFlow, Bluetti, Jackery) & kompatible Alternator Charger ─
  makePreset({
    id: 'ecoflow-delta-2-max',
    type: 'powerstation',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'EcoFlow DELTA 2 Max',
    manufacturer: 'EcoFlow',
    model: 'DELTA 2 Max (2048 Wh · 2400 W)',
    category: 'Modelle: Powerstations',
    description:
      'Tragbare 2048-Wh-LiFePO4-Powerstation mit 2400-W-Wechselrichter (IT-Netz), 60-V-PV-Eingang und 30-A-Anderson-12-V-Ausgang.',
    specsSummary: '2048 Wh LiFePO4 · 2400 W AC · 60 V PV · 30 A 12 V',
    data: {
      capacityWh: 2048,
      chemistry: 'LiFePO4',
      nominalVoltage: 12,
      continuousPower: 2400,
      surgePower: 4800,
      idleWatts: 25,
      efficiency: 88,
      maxPvVoltage: 60,
      maxPvIsc: 15,
      maxDcInAmps: 60,
      maxDcOutAmps: 30,
      neutralEarthBond: 'never',
      hasRcd: false,
      hasTransferSwitch: true,
      transferSwitchAmps: 10,
      acInputLimitAmps: 10,
      chargerAmps: 100,
    },
  }),
  makePreset({
    id: 'ecoflow-delta-2',
    type: 'powerstation',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'EcoFlow DELTA 2',
    manufacturer: 'EcoFlow',
    model: 'DELTA 2 (1024 Wh · 1800 W)',
    category: 'Modelle: Powerstations',
    description:
      'Kompakte 1024-Wh-LiFePO4-Powerstation mit 1800-W-Wechselrichter (IT-Netz), 60-V-PV-Eingang und 10-A-12-V-Ausgang.',
    specsSummary: '1024 Wh LiFePO4 · 1800 W AC · 60 V PV · 10 A 12 V',
    data: {
      capacityWh: 1024,
      chemistry: 'LiFePO4',
      nominalVoltage: 12,
      continuousPower: 1800,
      surgePower: 2700,
      idleWatts: 20,
      efficiency: 88,
      maxPvVoltage: 60,
      maxPvIsc: 15,
      maxDcInAmps: 60,
      maxDcOutAmps: 10,
      neutralEarthBond: 'never',
      hasRcd: false,
      hasTransferSwitch: true,
      transferSwitchAmps: 10,
      acInputLimitAmps: 10,
      chargerAmps: 80,
    },
  }),
  makePreset({
    id: 'bluetti-ac200l',
    type: 'powerstation',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Bluetti AC200L',
    manufacturer: 'Bluetti',
    model: 'AC200L (2048 Wh · 2400 W)',
    category: 'Modelle: Powerstations',
    description:
      '2048-Wh-LiFePO4-Powerstation mit 2400-W-Wechselrichter (IT-Netz), 145-V-PV-Eingang und 10-A-12-V-Ausgang.',
    specsSummary: '2048 Wh LiFePO4 · 2400 W AC · 145 V PV · 10 A 12 V',
    data: {
      capacityWh: 2048,
      chemistry: 'LiFePO4',
      nominalVoltage: 12,
      continuousPower: 2400,
      surgePower: 3600,
      idleWatts: 25,
      efficiency: 88,
      maxPvVoltage: 145,
      maxPvIsc: 15,
      maxDcInAmps: 15,
      maxDcOutAmps: 10,
      neutralEarthBond: 'never',
      hasRcd: false,
      hasTransferSwitch: true,
      transferSwitchAmps: 10,
      acInputLimitAmps: 10,
      chargerAmps: 100,
    },
  }),
  makePreset({
    id: 'bluetti-ac180',
    type: 'powerstation',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Bluetti AC180',
    manufacturer: 'Bluetti',
    model: 'AC180 (1152 Wh · 1800 W)',
    category: 'Modelle: Powerstations',
    description:
      '1152-Wh-LiFePO4-Powerstation mit 1800-W-Wechselrichter (IT-Netz), 60-V-PV-Eingang und 10-A-12-V-Ausgang.',
    specsSummary: '1152 Wh LiFePO4 · 1800 W AC · 60 V PV · 10 A 12 V',
    data: {
      capacityWh: 1152,
      chemistry: 'LiFePO4',
      nominalVoltage: 12,
      continuousPower: 1800,
      surgePower: 2700,
      idleWatts: 18,
      efficiency: 88,
      maxPvVoltage: 60,
      maxPvIsc: 10,
      maxDcInAmps: 10,
      maxDcOutAmps: 10,
      neutralEarthBond: 'never',
      hasRcd: false,
      hasTransferSwitch: true,
      transferSwitchAmps: 10,
      acInputLimitAmps: 10,
      chargerAmps: 80,
    },
  }),
  makePreset({
    id: 'jackery-explorer-2000-plus',
    type: 'powerstation',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Jackery Explorer 2000 Plus',
    manufacturer: 'Jackery',
    model: 'Explorer 2000 Plus (2042 Wh · 3000 W)',
    category: 'Modelle: Powerstations',
    description:
      '2042-Wh-LiFePO4-Powerstation mit 3000-W-Wechselrichter (IT-Netz), 60-V-PV-Eingang und 10-A-12-V-Ausgang.',
    specsSummary: '2042 Wh LiFePO4 · 3000 W AC · 60 V PV · 10 A 12 V',
    data: {
      capacityWh: 2042,
      chemistry: 'LiFePO4',
      nominalVoltage: 12,
      continuousPower: 3000,
      surgePower: 6000,
      idleWatts: 25,
      efficiency: 88,
      maxPvVoltage: 60,
      maxPvIsc: 12,
      maxDcInAmps: 12,
      maxDcOutAmps: 10,
      neutralEarthBond: 'never',
      hasRcd: false,
      hasTransferSwitch: true,
      transferSwitchAmps: 10,
      acInputLimitAmps: 10,
      chargerAmps: 100,
    },
  }),
  makePreset({
    id: 'jackery-explorer-1000-v2',
    type: 'powerstation',
    mode: 'electric',
    supportedVoltages: [12],
    label: 'Jackery Explorer 1000 v2',
    manufacturer: 'Jackery',
    model: 'Explorer 1000 v2 (1070 Wh · 1500 W)',
    category: 'Modelle: Powerstations',
    description:
      'Kompakte 1070-Wh-LiFePO4-Powerstation mit 1500-W-Wechselrichter (IT-Netz), 60-V-PV-Eingang und 10-A-12-V-Ausgang.',
    specsSummary: '1070 Wh LiFePO4 · 1500 W AC · 60 V PV · 10 A 12 V',
    data: {
      capacityWh: 1070,
      chemistry: 'LiFePO4',
      nominalVoltage: 12,
      continuousPower: 1500,
      surgePower: 3000,
      idleWatts: 18,
      efficiency: 88,
      maxPvVoltage: 60,
      maxPvIsc: 10.5,
      maxDcInAmps: 10.5,
      maxDcOutAmps: 10,
      neutralEarthBond: 'never',
      hasRcd: false,
      hasTransferSwitch: true,
      transferSwitchAmps: 10,
      acInputLimitAmps: 10,
      chargerAmps: 70,
    },
  }),
  makePreset({
    id: 'ecoflow-alternator-charger-800w',
    type: 'dcdcCharger',
    mode: 'electric',
    supportedVoltages: [12, 24],
    label: 'EcoFlow 800W Alternator Charger',
    manufacturer: 'EcoFlow',
    model: 'Alternator Charger 800W',
    category: 'Modelle: Ladetechnik',
    description:
      'Bidirektionaler 800-W-DC-DC-Ladebooster für EcoFlow-Powerstations über die Fahrzeug-Lichtmaschine.',
    specsSummary: '50 A (800 W) · DC-DC · Spannungserkennung · 93 %',
    data: {
      amps: 50,
      efficiency: 93,
      controlSignal: 'voltage',
    },
  }),
  makePreset({
    id: 'bluetti-charger-1-560w',
    type: 'dcdcCharger',
    mode: 'electric',
    supportedVoltages: [12, 24],
    label: 'Bluetti Charger 1 (560 W)',
    manufacturer: 'Bluetti',
    model: 'Charger 1 (560W DC-DC)',
    category: 'Modelle: Ladetechnik',
    description: '560-W-DC-DC-Lichtmaschinen-Lader für Bluetti- und universelle Powerstations.',
    specsSummary: '40 A (560 W) · DC-DC · Spannungserkennung · 92 %',
    data: {
      amps: 40,
      efficiency: 92,
      controlSignal: 'voltage',
    },
  }),
];

const PRESET_BY_ID: ReadonlyMap<string, HardwarePreset> = new Map(
  HARDWARE_PRESETS.map((preset) => [preset.id, preset])
);

/**
 * Rückwärtskompatible Aliase für entfernte Duplikat-IDs aus gespeicherten
 * Nutzerplänen oder geteilten Links (gleicher Knotentyp, identische Elektrik).
 */
const RETIRED_PRESET_ID_ALIASES: Readonly<Record<string, string>> = {
  'bluesea-m-series-6006-300a': 'blue-sea-m-series-6006',
  'ective-us-12-12a': 'ective-us-12-ats',
};

/**
 * Entfernte Legacy-Presets, die aus dem auswählbaren Katalog genommen wurden,
 * aber für gespeicherte Nutzerpläne weiterhin ohne Typ-Drift auflösbar bleiben
 * (z. B. wenn der Nachfolger einen anderen Knotentyp nutzt).
 */
const RETIRED_LEGACY_PRESETS: ReadonlyMap<string, HardwarePreset> = new Map(
  [
    makePreset({
      id: 'victron-lynx-distributor-1000',
      type: 'busbar',
      mode: 'electric',
      label: 'Victron Lynx Distributor (1000A)',
      manufacturer: 'Victron Energy',
      model: 'Lynx Distributor (1000 A · 4× MEGA)',
      category: 'Modelle: Schutz & Verteilung',
      description:
        'Zweipoliger DC-Stromverteilerblock (Plus & Minus) mit 1000 A Sammelschiene und 4 integrierten MEGA-Sicherungsplätzen (32 V DC).',
      specsSummary: '1000 A · Zweipolig (+/-) · 4× MEGA · 12/24 V',
      supportedVoltages: [12, 24],
      data: {
        role: 'dual',
        rating: 1000,
        fused: true,
        fuseSlots: 4,
        branchFuseRating: 100,
        fuseType: 'mega',
      },
    }),
    makePreset({
      id: 'blue-sea-st-blade-12',
      type: 'fuse',
      mode: 'electric',
      label: 'Blue Sea ST Blade 12-fach Sicherungskasten',
      manufacturer: 'Blue Sea Systems',
      model: 'ST Blade Fuse Block 12 Circuits (5026)',
      category: 'Modelle: Schutz & Verteilung',
      description: '12-fach ATO/ATC-Sicherungskasten bis 100 A Gesamtstrom (30 A je Abgang).',
      specsSummary: '100 A · ATO-Sicherungskasten · 12/24 V',
      supportedVoltages: [12, 24] as const,
      data: {
        rating: 100,
        fuseType: 'ato',
      },
    }),
  ].map((preset) => [preset.id, preset])
);

/** Liefert das Hardware-Preset zu einer `presetId` (inkl. rückwärtskompatibler Aliase & Legacy-Presets) oder `undefined`. */
export function getHardwarePreset(presetId: string | undefined): HardwarePreset | undefined {
  if (!presetId) return undefined;
  const canonicalId = RETIRED_PRESET_ID_ALIASES[presetId] ?? presetId;
  return PRESET_BY_ID.get(canonicalId) ?? RETIRED_LEGACY_PRESETS.get(canonicalId);
}

/** Alias für `getHardwarePreset` zur eindeutigen ID-Auflösung. */
export function getHardwarePresetById(presetId: string | undefined): HardwarePreset | undefined {
  return getHardwarePreset(presetId);
}

/** Konvertiert ein benutzerdefiniertes Modell in die einheitliche Preset-Form. */
export function customPresetToHardwarePreset(custom: CustomHardwarePreset): ResolvableHardwarePreset {
  return {
    id: custom.id,
    type: custom.type,
    mode: custom.mode,
    label: custom.label,
    manufacturer: custom.manufacturer,
    model: custom.model,
    category: custom.category,
    description: custom.description,
    specsSummary: custom.specsSummary,
    ...(custom.supportedVoltages ? { supportedVoltages: custom.supportedVoltages } : {}),
    data: {
      presetId: custom.id,
      manufacturer: custom.manufacturer,
      model: custom.model,
      ...custom.data,
    } as Readonly<NodeDataPatch>,
    isCustom: true,
  };
}

/** Löst ein benutzerdefiniertes oder eingebautes Hardware-Preset anhand seiner `presetId` auf. */
export function resolveHardwarePreset(
  presetId: string | undefined,
  customPresets?: readonly CustomHardwarePreset[]
): ResolvableHardwarePreset | undefined {
  if (!presetId) return undefined;
  if (customPresets && customPresets.length > 0) {
    const custom = customPresets.find((preset) => preset.id === presetId);
    if (custom) return customPresetToHardwarePreset(custom);
  }
  return getHardwarePreset(presetId);
}

/** Alle Hardware-Presets für einen bestimmten Knotentyp (stabile Reihenfolge). */
export function listHardwarePresetsForType(nodeType: string | null | undefined): HardwarePreset[] {
  if (!nodeType) return [];
  return HARDWARE_PRESETS.filter((preset) => preset.type === nodeType);
}

/**
 * Alle verfügbaren Hardware-Presets für einen Knotentyp: zuerst passende
 * benutzerdefinierte Modelle (`isCustom: true`), danach die eingebauten
 * Standardmodelle in stabiler Reihenfolge.
 */
export function listAllHardwarePresetsForType(
  nodeType: string | null | undefined,
  customPresets?: readonly CustomHardwarePreset[]
): ResolvableHardwarePreset[] {
  if (!nodeType) return [];
  const customMatches = (customPresets ?? [])
    .filter((preset) => preset.type === nodeType)
    .map(customPresetToHardwarePreset);
  const builtinMatches = listHardwarePresetsForType(nodeType);
  return [...customMatches, ...builtinMatches];
}

/**
 * Nutzer- und planungsbezogene Felder, die beim Wechsel eines Hardware-Modells
 * niemals überschrieben oder gelöscht werden dürfen.
 */
export const USER_OWNED_PRESET_SWAP_KEYS: ReadonlySet<string> = new Set([
  'designator',
  'starterAutoLayoutX',
  'starterAutoLayoutY',
  'bankId',
  'bankTopology',
  'bankSeries',
  'bankParallel',
  'hours',
  'shoreHours',
  'acSourceId',
  'concurrentDevices',
  'shuntRouting',
  'trennrelaisDisabled',
  'trennrelaisMode',
  'slot1Label',
  'slot2Label',
  'slot3Label',
  'slot4Label',
]);

/**
 * Typ-spezifische Nutzerfelder, die nur für bestimmte Knotentypen beim
 * Modellwechsel erhalten bleiben (z. B. `role` für Starter-/Aufbaubatterien,
 * nicht aber für Sammelschienen-Polaritäten).
 */
export const USER_OWNED_PRESET_SWAP_KEYS_BY_TYPE: Readonly<
  Partial<Record<HardwarePresetNodeType, ReadonlySet<string>>>
> = {
  battery: new Set(['role']),
};

export function isUserOwnedPresetSwapKey(nodeType: HardwarePresetNodeType, key: string): boolean {
  return (
    USER_OWNED_PRESET_SWAP_KEYS.has(key) || (USER_OWNED_PRESET_SWAP_KEYS_BY_TYPE[nodeType]?.has(key) ?? false)
  );
}

/**
 * Erzeugt einen `NodeDataPatch`, der ein Hardware-Preset sauber auf einen
 * bestehenden Knoten anwendet:
 * - löscht veraltete Datenblatt-Felder des vorherigen Modells (`undefined`)
 * - bewahrt nutzereigene Felder (`designator`, `bank*`, `hours`, `acSourceId`,
 *   sowie `role` bei Batterien)
 * - aktualisiert `label` nur, wenn das bisherige Label leer ist, dem
 *   Bauteil-Standardnamen entspricht oder dem Namen des vorherigen Presets gleicht.
 */
export function buildHardwarePresetPatch(
  preset: ResolvableHardwarePreset,
  currentData?: Record<string, unknown>,
  defaultComponentLabel?: string,
  customPresets?: readonly CustomHardwarePreset[],
  targetNodeType?: string | null
): NodeDataPatch {
  if (typeof targetNodeType === 'string' && targetNodeType.trim() !== '' && targetNodeType !== preset.type) {
    return {};
  }

  const patch: Record<string, unknown> = {};

  for (const managedKey of PRESET_MANAGED_KEYS_BY_TYPE[preset.type]) {
    patch[managedKey] = undefined;
  }

  for (const [key, value] of Object.entries(preset.data)) {
    if (isUserOwnedPresetSwapKey(preset.type, key)) {
      if (currentData && currentData[key] !== undefined) continue;
    }
    patch[key] = value;
  }

  if (preset.type === 'busbar' && preset.data.role === undefined) {
    const existingRole = currentData?.role;
    patch.role =
      existingRole === 'positive' || existingRole === 'negative' || existingRole === 'dual'
        ? existingRole
        : BUILTIN_COMPONENT_DEFAULTS.busbar.role;
  }

  patch.presetId = preset.id;
  patch.manufacturer = preset.manufacturer;
  patch.model = preset.model;

  const currentLabel = typeof currentData?.label === 'string' ? currentData.label.trim() : '';
  const resolvedDefaultLabel = (defaultComponentLabel ?? getComponentSpec(preset.type)?.label ?? '').trim();
  const previousPresetId = typeof currentData?.presetId === 'string' ? currentData.presetId.trim() : '';
  const previousPresetLabel = previousPresetId
    ? (resolveHardwarePreset(previousPresetId, customPresets)?.label.trim() ?? '')
    : '';

  const shouldUpdateLabel =
    currentLabel === '' ||
    (resolvedDefaultLabel !== '' && currentLabel === resolvedDefaultLabel) ||
    (previousPresetLabel !== '' && currentLabel === previousPresetLabel);

  if (shouldUpdateLabel) {
    patch.label = preset.label;
  }

  return patch as NodeDataPatch;
}

/**
 * Erzeugt den Patch zum Lösen eines Knotens von seinem verknüpften Hardware-Modell.
 * Alle numerischen/elektrischen Werte bleiben unverändert erhalten.
 */
export function buildDetachHardwarePresetPatch(): NodeDataPatch {
  return {
    presetId: undefined,
    manufacturer: undefined,
    model: undefined,
  };
}

/** Alle Hardware-Presets für die aktive Betriebsart (`electric` oder `water`). */
export function listHardwarePresets(mode: PlannerMode): HardwarePreset[] {
  return HARDWARE_PRESETS.filter((preset) => preset.mode === mode);
}

const NORMALIZED_MANUFACTURER_ALIASES: ReadonlyMap<string, HardwarePresetManufacturer> = new Map(
  Object.entries(HARDWARE_PRESET_MANUFACTURER_ALIASES).map(([alias, canonical]) => [
    alias.trim().toLowerCase(),
    canonical,
  ])
);

/** Normalisiert Herstellernamen (z. B. Alt-Alias „Blue Sea“ → „Blue Sea Systems“). */
export function normalizePresetManufacturer(manufacturer: string): string {
  const trimmed = manufacturer.trim();
  if (!trimmed) return '';
  return NORMALIZED_MANUFACTURER_ALIASES.get(trimmed.toLowerCase()) ?? trimmed;
}

/** Eindeutige Herstellerliste der aktiven Betriebsart (stabile Reihenfolge, normalisiert dedupliziert). */
export function listPresetManufacturers(mode: PlannerMode): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const preset of HARDWARE_PRESETS) {
    if (preset.mode !== mode) continue;
    const canonical = normalizePresetManufacturer(preset.manufacturer);
    const key = canonical.toLowerCase();
    if (canonical && !seen.has(key)) {
      seen.add(key);
      out.push(canonical);
    }
  }
  return out;
}

/**
 * Kosmetische, Layout- und Plan-Kontext-Felder, die keine Abweichung vom
 * hinterlegten Hardware-Modell (SKU) darstellen.
 */
const IGNORED_PRESET_COMPARISON_KEYS: ReadonlySet<string> = new Set([
  'label',
  'designator',
  'starterAutoLayoutX',
  'starterAutoLayoutY',
  'presetId',
  'manufacturer',
  'model',
  // Plan-Nutzungs- und Verschaltungskontext (ändert nicht die Hardware-SKU)
  'hours',
  'shoreHours',
  'acSourceId',
  'concurrentDevices',
  'bankId',
  'bankTopology',
  'bankSeries',
  'bankParallel',
  'shuntRouting',
  'trennrelaisDisabled',
  'trennrelaisMode',
  'slot1Label',
  'slot2Label',
  'slot3Label',
  'slot4Label',
]);

export interface PresetComparableNode {
  type?: string | null;
  data?: Record<string, unknown>;
}

export interface PresetFieldDrift {
  field: string;
  presetValue: unknown;
  actualValue: unknown;
}

export interface PresetComparisonResult {
  /** Aufgelöstes Referenz-Preset, falls `data.presetId` bekannt ist und zum Knotentyp passt. */
  preset: ResolvableHardwarePreset | null;
  /** Aufgelöstes Preset bei Typabweichung (für Hinweise im UI, nicht auf den Knoten anwendbar). */
  mismatchedPreset?: ResolvableHardwarePreset | null;
  /** `true`, sobald `data.presetId` am Knoten gesetzt ist (auch bei unbekannter ID oder Typabweichung). */
  hasPresetId: boolean;
  /** `true`, wenn der Knoten elektrisch von seinem passenden Referenz-Preset abweicht. */
  isModified: boolean;
  /** `true`, wenn `data.presetId` auf ein Modell eines anderen Bauteiltyps verweist. */
  isTypeMismatch: boolean;
  /** Liste der abweichenden elektrischen Spezifikationsfelder. */
  changedFields: readonly PresetFieldDrift[];
}

function presetValuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) < 1e-9;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((entry, idx) => Object.is(entry, b[idx]));
  }
  return false;
}

/**
 * Vergleicht die elektrischen Spezifikationsfelder eines Knotens dynamisch
 * gegen sein referenziertes Hardware-Preset (`data.presetId`).
 *
 * Reine Funktion ohne Store-/Persistenz-Abhängigkeit — erkennt Drift sowohl
 * nach Inspector-Edits als auch sofort beim Laden bestehender Pläne ohne
 * Persistenz-Migration. Kosmetische Felder (`label`, `designator`,
 * `starterAutoLayoutX/Y`) und Plan-Kontext (`hours`, `acSourceId`,
 * `bankTopology`, …) werden ignoriert.
 */
export function compareNodeToPreset(
  node: PresetComparableNode | undefined,
  customPresets?: readonly CustomHardwarePreset[]
): PresetComparisonResult {
  const data = node?.data;
  const rawPresetId = typeof data?.presetId === 'string' ? data.presetId.trim() : '';
  if (!rawPresetId) {
    return {
      preset: null,
      mismatchedPreset: null,
      hasPresetId: false,
      isModified: false,
      isTypeMismatch: false,
      changedFields: [],
    };
  }

  const preset = resolveHardwarePreset(rawPresetId, customPresets);
  if (!preset) {
    return {
      preset: null,
      mismatchedPreset: null,
      hasPresetId: true,
      isModified: false,
      isTypeMismatch: false,
      changedFields: [],
    };
  }

  if (node?.type && node.type !== preset.type) {
    return {
      preset: null,
      mismatchedPreset: preset,
      hasPresetId: true,
      isModified: false,
      isTypeMismatch: true,
      changedFields: [{ field: 'type', presetValue: preset.type, actualValue: node.type }],
    };
  }

  const changedFields: PresetFieldDrift[] = [];
  if (data) {
    for (const [key, presetValue] of Object.entries(preset.data)) {
      if (IGNORED_PRESET_COMPARISON_KEYS.has(key)) continue;
      if (key === 'role' && preset.type === 'battery') continue;
      if (presetValue === undefined) continue;
      const actualValue = data[key];
      if (actualValue === undefined) continue;
      if (!presetValuesEqual(presetValue, actualValue)) {
        changedFields.push({ field: key, presetValue, actualValue });
      }
    }
  }

  return {
    preset,
    mismatchedPreset: null,
    hasPresetId: true,
    isModified: changedFields.length > 0,
    isTypeMismatch: false,
    changedFields,
  };
}
