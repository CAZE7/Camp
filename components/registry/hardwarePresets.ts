import type { NodeDataPatch, PlannerNodeType } from '../nodes/types';
import type { PlannerMode } from './componentRegistry';

/**
 * components/registry/hardwarePresets.ts
 *
 * Kuratierter, 100 % lokaler Hardware-Katalog mit realen Camper-Komponenten
 * (Victron Energy, Renogy, Ective, Seaflo, Shurflo).
 *
 * Architekturregel:
 * Hardware-Modelle sind KEINE eigenen React-Flow-Knotentypen — alle
 * Sicherheits-, AutoWire- und VDE-Prüfungen (`lib/electrical.ts`,
 * `lib/autoWire.ts`, `lib/nodeSchema.ts`) arbeiten auf den kanonischen
 * Typen aus `BUILTIN_COMPONENT_SPECS`. Jeder Eintrag hier verweist auf einen
 * vorhandenen `PlannerNodeType` und liefert einen schemakonformen
 * `NodeDataPatch` mit Datenblattwerten + `presetId` / `manufacturer` / `model`.
 */

export type HardwarePresetNodeType = Extract<
  PlannerNodeType,
  | 'battery'
  | 'mpptController'
  | 'dcdcCharger'
  | 'acBatteryCharger'
  | 'solar'
  | 'inverter'
  | 'electroblock'
  | 'pump'
>;

export interface HardwarePreset {
  /** Eindeutige, stabile Preset-ID (wird als `node.data.presetId` persistiert). */
  id: string;
  /** Kanonischer Node-Typ aus `BUILTIN_COMPONENT_SPECS`. */
  type: HardwarePresetNodeType;
  /** Betriebsart des Planers (`electric` oder `water`). */
  mode: PlannerMode;
  /** Anzeigename in der Palette und als Start-Label auf dem Canvas. */
  label: string;
  /** Herstellername (für Suche, Markenfilter und Inspector-Metadaten). */
  manufacturer: string;
  /** Modellbezeichnung laut Datenblatt. */
  model: string;
  /** Gruppierung in der Sidebar (standardmäßig eingeklappt). */
  category: string;
  /** Kurze Beschreibung für Suche und Screenreader. */
  description: string;
  /** Kompakte technische Eckdaten für die Katalogzeile und die Suche. */
  specsSummary: string;
  /** Unterstützte Systemspannungen für Elektrik-Presets (z. B. `[12]` für 12-V-Modelle). */
  supportedVoltages?: readonly (12 | 24 | 48)[];
  /** Vorbelegte `node.data`-Felder inkl. Preset-Metadaten. */
  data: Readonly<NodeDataPatch>;
}

const makePreset = (
  preset: Omit<HardwarePreset, 'data'> & { data: Readonly<NodeDataPatch> }
): HardwarePreset => ({
  ...preset,
  ...(preset.mode === 'electric' ? { supportedVoltages: preset.supportedVoltages ?? ([12] as const) } : {}),
  data: {
    presetId: preset.id,
    manufacturer: preset.manufacturer,
    model: preset.model,
    ...preset.data,
  },
});

export const HARDWARE_PRESETS: readonly HardwarePreset[] = [
  // ── Batterien (LiFePO4 & AGM) ─────────────────────────────────────────────
  makePreset({
    id: 'victron-lifepo4-12-100-smart',
    type: 'battery',
    mode: 'electric',
    label: 'Victron LiFePO4 12,8V 100Ah Smart',
    manufacturer: 'Victron Energy',
    model: 'LiFePO4 Battery 12,8V/100Ah Smart',
    category: 'Modelle: Batterien',
    description: '12,8-V-LiFePO4-Aufbaubatterie mit externem BMS und Bluetooth-Überwachung.',
    specsSummary: '100 Ah · LiFePO4 · 12,8 V · 200 A BMS',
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
    },
  }),
  makePreset({
    id: 'victron-lifepo4-12-200-smart',
    type: 'battery',
    mode: 'electric',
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
    },
  }),
  makePreset({
    id: 'renogy-core-12-100-lifepo4',
    type: 'battery',
    mode: 'electric',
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
    id: 'ective-lc-100-lt-lifepo4',
    type: 'battery',
    mode: 'electric',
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
    label: 'Victron AGM Deep Cycle 12V 110Ah',
    manufacturer: 'Victron Energy',
    model: 'AGM Deep Cycle 12V/110Ah',
    category: 'Modelle: Batterien',
    description: 'Wartungsfreie zyklenfeste 110-Ah-AGM-Versorgungsbatterie.',
    specsSummary: '110 Ah · AGM · 12 V',
    data: {
      capacity: 110,
      chemistry: 'AGM',
      nominalVoltage: 12,
      role: 'house',
      hasInternalBms: false,
      hasExternalBms: false,
    },
  }),
  makePreset({
    id: 'ective-edc-120-agm',
    type: 'battery',
    mode: 'electric',
    label: 'Ective EDC 120 Deep Cycle AGM',
    manufacturer: 'Ective',
    model: 'EDC 120 Deep Cycle AGM 120Ah',
    category: 'Modelle: Batterien',
    description: 'Robuste 120-Ah-AGM-Versorgungsbatterie für Camper-Einsteiger.',
    specsSummary: '120 Ah · AGM · 12 V',
    data: {
      capacity: 120,
      chemistry: 'AGM',
      nominalVoltage: 12,
      role: 'house',
      hasInternalBms: false,
      hasExternalBms: false,
    },
  }),

  // ── Ladetechnik (MPPT, DC-DC, 230-V-Ladegeräte) ───────────────────────────
  makePreset({
    id: 'victron-smartsolar-mppt-75-15',
    type: 'mpptController',
    mode: 'electric',
    label: 'Victron SmartSolar MPPT 75/15',
    manufacturer: 'Victron Energy',
    model: 'SmartSolar MPPT 75/15',
    category: 'Modelle: Ladetechnik',
    description: 'Kompakter MPPT-Solarladeregler bis 75 V PV-Spannung und 15 A Ladestrom.',
    specsSummary: '15 A · max. 75 V PV · 98 % Wirkungsgrad',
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
    label: 'Victron SmartSolar MPPT 100/20',
    manufacturer: 'Victron Energy',
    model: 'SmartSolar MPPT 100/20',
    category: 'Modelle: Ladetechnik',
    description: 'MPPT-Solarladeregler bis 100 V PV-Eingangsspannung und 20 A Ladestrom.',
    specsSummary: '20 A · max. 100 V PV · 98 % Wirkungsgrad',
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
    label: 'Victron SmartSolar MPPT 100/30',
    manufacturer: 'Victron Energy',
    model: 'SmartSolar MPPT 100/30',
    category: 'Modelle: Ladetechnik',
    description: 'Beliebter 30-A-MPPT-Solarladeregler für mittlere Dachanlagen bis 100 V PV.',
    specsSummary: '30 A · max. 100 V PV · 98 % Wirkungsgrad',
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
    label: 'Victron SmartSolar MPPT 100/50',
    manufacturer: 'Victron Energy',
    model: 'SmartSolar MPPT 100/50',
    category: 'Modelle: Ladetechnik',
    description: 'Leistungsstarker 50-A-MPPT-Solarladeregler bis 100 V PV-Spannung.',
    specsSummary: '50 A · max. 100 V PV · 98 % Wirkungsgrad',
    data: {
      amps: 50,
      maxPvVoltage: 100,
      maxPvIsc: 60,
      startupVoltageOffset: 5,
      efficiency: 98,
    },
  }),
  makePreset({
    id: 'renogy-rover-40a-mppt',
    type: 'mpptController',
    mode: 'electric',
    label: 'Renogy Rover 40A MPPT',
    manufacturer: 'Renogy',
    model: 'Rover Li 40A MPPT',
    category: 'Modelle: Ladetechnik',
    description: '40-A-MPPT-Solarladeregler mit 100 V max. PV-Eingangsspannung.',
    specsSummary: '40 A · max. 100 V PV · 98 % Wirkungsgrad',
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
    label: 'Ective SC 20 Silent MPPT',
    manufacturer: 'Ective',
    model: 'SC 20 Silent MPPT',
    category: 'Modelle: Ladetechnik',
    description: 'Lüfterloser 20-A-MPPT-Solarladeregler bis 100 V PV-Spannung.',
    specsSummary: '20 A · max. 100 V PV · 98 % Wirkungsgrad',
    data: {
      amps: 20,
      maxPvVoltage: 100,
      maxPvIsc: 20,
      startupVoltageOffset: 5,
      efficiency: 98,
    },
  }),
  makePreset({
    id: 'victron-orion-tr-smart-12-12-30',
    type: 'dcdcCharger',
    mode: 'electric',
    label: 'Victron Orion-Tr Smart 12/12-30A',
    manufacturer: 'Victron Energy',
    model: 'Orion-Tr Smart 12/12-30A',
    category: 'Modelle: Ladetechnik',
    description: '30-A-DC-DC-Ladebooster für intelligente Lichtmaschinen (Euro 6).',
    specsSummary: '30 A · DC-DC · 87 % Wirkungsgrad',
    data: {
      amps: 30,
      efficiency: 87,
      controlSignal: 'voltage',
      dplusRequirement: 'Spannungserkennung ab Werk; bei Euro 6 Remote-Eingang (D+ / IGN) empfohlen',
    },
  }),
  makePreset({
    id: 'victron-orion-xs-12-12-50',
    type: 'dcdcCharger',
    mode: 'electric',
    label: 'Victron Orion XS 12/12-50A',
    manufacturer: 'Victron Energy',
    model: 'Orion XS 12/12-50A',
    category: 'Modelle: Ladetechnik',
    description: 'Hocheffizienter 50-A-DC-DC-Ladebooster mit konfigurierbarem Ladestrom.',
    specsSummary: '50 A · DC-DC · 98,5 % Wirkungsgrad',
    data: {
      amps: 50,
      efficiency: 98.5,
      controlSignal: 'voltage',
      dplusRequirement: 'Spannungserkennung ab Werk; bei Euro 6 Remote-Eingang (D+ / IGN) empfohlen',
    },
  }),
  makePreset({
    id: 'renogy-dcdc-40a',
    type: 'dcdcCharger',
    mode: 'electric',
    label: 'Renogy DC-DC 40A Ladebooster',
    manufacturer: 'Renogy',
    model: '12V 40A DC-DC On-Board Battery Charger',
    category: 'Modelle: Ladetechnik',
    description: '40-A-Ladebooster für LiFePO4-, AGM- und Gel-Aufbaubatterien.',
    specsSummary: '40 A · DC-DC · 94 % Wirkungsgrad',
    data: {
      amps: 40,
      efficiency: 94,
      controlSignal: 'ign',
      dplusRequirement: 'IGN-Signalleitung (Klemme 15) bei intelligenten Euro-6-Lichtmaschinen erforderlich',
    },
  }),
  makePreset({
    id: 'ective-bb-30',
    type: 'dcdcCharger',
    mode: 'electric',
    label: 'Ective BB 30 Ladebooster',
    manufacturer: 'Ective',
    model: 'BB 30 (30A DC-DC)',
    category: 'Modelle: Ladetechnik',
    description: '30-A-DC-DC-Ladebooster für die Fahrtladung über die Lichtmaschine.',
    specsSummary: '30 A · DC-DC · 92 % Wirkungsgrad',
    data: {
      amps: 30,
      efficiency: 92,
      controlSignal: 'dplus',
      dplusRequirement: 'D+-Signal (8–16 V) für den Betrieb erforderlich',
    },
  }),
  makePreset({
    id: 'victron-bluesmart-ip22-12-15',
    type: 'acBatteryCharger',
    mode: 'electric',
    label: 'Victron Blue Smart IP22 12/15',
    manufacturer: 'Victron Energy',
    model: 'Blue Smart IP22 Charger 12/15',
    category: 'Modelle: Ladetechnik',
    description: '230-V-Landstrom-Ladegerät mit 15 A Ladestrom und Bluetooth.',
    specsSummary: '15 A · 230 V AC · 93 % Wirkungsgrad',
    data: {
      amps: 15,
      efficiency: 93,
    },
  }),
  makePreset({
    id: 'victron-bluesmart-ip22-12-30',
    type: 'acBatteryCharger',
    mode: 'electric',
    label: 'Victron Blue Smart IP22 12/30',
    manufacturer: 'Victron Energy',
    model: 'Blue Smart IP22 Charger 12/30',
    category: 'Modelle: Ladetechnik',
    description: '230-V-Landstrom-Ladegerät mit 30 A Ladestrom für größere Batteriebänke.',
    specsSummary: '30 A · 230 V AC · 93 % Wirkungsgrad',
    data: {
      amps: 30,
      efficiency: 93,
    },
  }),
  makePreset({
    id: 'ective-multiload-20',
    type: 'acBatteryCharger',
    mode: 'electric',
    label: 'Ective Multiload 20Pro',
    manufacturer: 'Ective',
    model: 'Multiload 20Pro (20A)',
    category: 'Modelle: Ladetechnik',
    description: '20-A-Automatikladegerät für 230-V-Landstrom (LiFePO4 & AGM).',
    specsSummary: '20 A · 230 V AC · 90 % Wirkungsgrad',
    data: {
      amps: 20,
      efficiency: 90,
    },
  }),

  // ── Solarmodule ───────────────────────────────────────────────────────────
  makePreset({
    id: 'victron-bluesolar-115w-mono',
    type: 'solar',
    mode: 'electric',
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

  // ── Wechselrichter ────────────────────────────────────────────────────────
  makePreset({
    id: 'victron-phoenix-12-500',
    type: 'inverter',
    mode: 'electric',
    label: 'Victron Phoenix 12/500 VE.Direct',
    manufacturer: 'Victron Energy',
    model: 'Phoenix Inverter 12/500 VE.Direct',
    category: 'Modelle: Wechselrichter',
    description: 'Reiner Sinus-Wechselrichter (400 W Dauerleistung, 900 W Spitze).',
    specsSummary: '400 W Dauer · 900 W Spitze · 6 W Leerlauf',
    data: {
      continuousPower: 400,
      watts: 400,
      surgePower: 900,
      idleWatts: 6,
    },
  }),
  makePreset({
    id: 'victron-phoenix-12-1200',
    type: 'inverter',
    mode: 'electric',
    label: 'Victron Phoenix 12/1200 VE.Direct',
    manufacturer: 'Victron Energy',
    model: 'Phoenix Inverter 12/1200 VE.Direct',
    category: 'Modelle: Wechselrichter',
    description: 'Reiner Sinus-Wechselrichter (1000 W Dauerleistung, 2200 W Spitze).',
    specsSummary: '1000 W Dauer · 2200 W Spitze · 8 W Leerlauf',
    data: {
      continuousPower: 1000,
      watts: 1000,
      surgePower: 2200,
      idleWatts: 8,
    },
  }),
  makePreset({
    id: 'victron-multiplus-12-1600-70',
    type: 'inverter',
    mode: 'electric',
    label: 'Victron MultiPlus 12/1600/70',
    manufacturer: 'Victron Energy',
    model: 'MultiPlus 12/1600/70-16',
    category: 'Modelle: Wechselrichter',
    description: 'Wechselrichter-Ladegerät-Kombi (1300 W Dauer, 2800 W Spitze, 70 A Lader, 16 A ATS).',
    specsSummary: '1300 W Dauer · 70 A Lader · 16 A ATS',
    data: {
      continuousPower: 1300,
      watts: 1300,
      surgePower: 2800,
      idleWatts: 10,
      chargerAmps: 70,
      chargerEfficiency: 90,
      hasTransferSwitch: true,
      transferSwitchAmps: 16,
      acInputLimitAmps: 16,
    },
  }),
  makePreset({
    id: 'victron-multiplus-12-2000-80',
    type: 'inverter',
    mode: 'electric',
    label: 'Victron MultiPlus 12/2000/80',
    manufacturer: 'Victron Energy',
    model: 'MultiPlus 12/2000/80-32',
    category: 'Modelle: Wechselrichter',
    description: 'Leistungsstarke MultiPlus-Kombi (1600 W Dauer, 3500 W Spitze, 80 A Lader, 32 A ATS).',
    specsSummary: '1600 W Dauer · 80 A Lader · 32 A ATS',
    data: {
      continuousPower: 1600,
      watts: 1600,
      surgePower: 3500,
      idleWatts: 11,
      chargerAmps: 80,
      chargerEfficiency: 90,
      hasTransferSwitch: true,
      transferSwitchAmps: 32,
      acInputLimitAmps: 32,
    },
  }),
  makePreset({
    id: 'victron-multiplus-12-3000-120-50',
    type: 'inverter',
    mode: 'electric',
    label: 'Victron MultiPlus 12/3000/120-50',
    manufacturer: 'Victron Energy',
    model: 'MultiPlus 12/3000/120-50',
    category: 'Modelle: Wechselrichter',
    description:
      'Hochleistungs-Wechselrichter-Ladegerät-Kombi (2400 W Dauer, 6000 W Spitze, 120 A Lader, 50 A ATS).',
    specsSummary: '2400 W Dauer · 120 A Lader · 50 A ATS',
    data: {
      continuousPower: 2400,
      watts: 2400,
      surgePower: 6000,
      idleWatts: 20,
      chargerAmps: 120,
      chargerEfficiency: 90,
      hasTransferSwitch: true,
      transferSwitchAmps: 50,
      acInputLimitAmps: 50,
    },
  }),
  makePreset({
    id: 'ective-ssi-15-1500w',
    type: 'inverter',
    mode: 'electric',
    label: 'Ective SSI 15 1500W',
    manufacturer: 'Ective',
    model: 'SSI 15 (1500W Kombi)',
    category: 'Modelle: Wechselrichter',
    description:
      'Wechselrichter-Ladegerät-Kombi mit Netzvorrangschaltung (1500 W Dauer, 3000 W Spitze, 20 A Lader, 16 A ATS).',
    specsSummary: '1500 W Dauer · 20 A Lader · 16 A ATS',
    data: {
      continuousPower: 1500,
      watts: 1500,
      surgePower: 3000,
      idleWatts: 15,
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
    label: 'Renogy 2000W Pure Sine Wave',
    manufacturer: 'Renogy',
    model: '2000W 12V Pure Sine Wave Inverter',
    category: 'Modelle: Wechselrichter',
    description: '2000-W-Sinuswechselrichter mit 4000 W Spitzenleistung.',
    specsSummary: '2000 W Dauer · 4000 W Spitze · 20 W Leerlauf',
    data: {
      continuousPower: 2000,
      watts: 2000,
      surgePower: 4000,
      idleWatts: 20,
    },
  }),
  makePreset({
    id: 'ective-si-15-1500w',
    type: 'inverter',
    mode: 'electric',
    label: 'Ective SI 15 1500W',
    manufacturer: 'Ective',
    model: 'SI 15 (1500W Sinus)',
    category: 'Modelle: Wechselrichter',
    description: 'Reiner Sinuswechselrichter mit 1500 W Dauer- und 3000 W Spitzenleistung.',
    specsSummary: '1500 W Dauer · 3000 W Spitze · 12 W Leerlauf',
    data: {
      continuousPower: 1500,
      watts: 1500,
      surgePower: 3000,
      idleWatts: 12,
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
      kind: 'fresh',
    },
  }),

  // ── Elektroblöcke (EBL / Verteilermodule) ─────────────────────────────────
  makePreset({
    id: 'schaudt-ebl-99',
    type: 'electroblock',
    mode: 'electric',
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
];

/** Alle Hardware-Presets für die aktive Betriebsart (`electric` oder `water`). */
export function listHardwarePresets(mode: PlannerMode): HardwarePreset[] {
  return HARDWARE_PRESETS.filter((preset) => preset.mode === mode);
}

/** Eindeutige Herstellerliste der aktiven Betriebsart (stabile Reihenfolge). */
export function listPresetManufacturers(mode: PlannerMode): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const preset of HARDWARE_PRESETS) {
    if (preset.mode !== mode) continue;
    if (!seen.has(preset.manufacturer)) {
      seen.add(preset.manufacturer);
      out.push(preset.manufacturer);
    }
  }
  return out;
}
