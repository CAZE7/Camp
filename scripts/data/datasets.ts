/**
 * scripts/data/datasets.ts — Build-Zeit-Datensätze für KI-Assistenten und
 * maschinenlesbare Referenzabfragen (`/data/*.json`).
 *
 * Alle Konstanten, Tabellen, Formeln, Kataloge und Vorlagen werden direkt aus
 * `lib/` und `components/` importiert — nichts wird von Hand in JSON kopiert.
 * `scripts/data/generate.ts` schreibt die Dateien vor `next build` nach
 * `public/data/`; `scripts/seo/auditExport.ts` prüft den gebauten Export
 * (`out/data/*.json`) über `validateExportedDatasets` gegen den Live-Stand.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  ALTERNATOR_CRITICAL_THRESHOLD_PERCENT,
  ALTERNATOR_WARN_THRESHOLD_PERCENT,
  DEFAULT_DCDC_EFFICIENCY,
  DEFAULT_VEHICLE_BASE_LOAD_AMPS,
} from '../../lib/alternator';
import { formatMaxCrossSectionLabel, formatMaxDesignCurrentLabel } from '../../lib/ampacityFormat';
import { BATTERY_CHEMISTRIES, DEFAULT_CHARGE_WINDOW_HOURS } from '../../lib/batterySizing';
import {
  MAX_STANDARD_CROSS_SECTION_MM2,
  MIN_STANDARD_CROSS_SECTION_MM2,
  SYSTEM_VOLTAGES,
  allowedVoltageDropFor,
  sizeCable,
} from '../../lib/cableSizing';
import { formatHardwarePresetDatasetDescription } from '../../lib/domain/hardwarePresetMetadata';
import {
  DERATE_FACTOR,
  FUSE_MAP,
  FUSE_MAX_UNPROTECTED_LENGTH_M,
  FUSE_MAX_UNPROTECTED_SOURCE,
  MAX_MODELED_AMPACITY_A,
  STANDARD_FUSE_SIZES,
  VDE_AMPACITY,
  VDE_GROUP_FACTORS,
  VDE_GROUP_FACTORS_MAX_N,
  VDE_SIZES,
  VOLTAGE_DROP_PCT_CRITICAL,
  VOLTAGE_DROP_PCT_PLAN_LIMIT,
  VOLTAGE_DROP_PCT_TARGET,
} from '../../lib/electrical';
import {
  DEFAULT_EBL_RETROFIT_CONFIG,
  EBL_BOOSTER_OPTIONS,
  EBL_CAPACITY_OPTIONS,
  EBL_INVERTER_OPTIONS,
  EBL_MODELS,
  EBL_SOLAR_OPTIONS,
} from '../../lib/eblRetrofit';
import { EBL_SHUNT_ROUTINGS, EBL_TRENNRELAIS_MODES } from '../../lib/domain/electroblock';
import { DEFAULT_HEATER, HEATER_CATALOG } from '../../lib/heaterCatalog';
import {
  DEFAULT_HEIZUNG_INSULATION_THICKNESS_MM,
  HEIZLAST_CONSTANTS,
  HEIZUNG_INSULATION_THICKNESS_OPTIONS,
  REFERENZ_AUSSENTEMPERATUR_C,
} from '../../lib/heizlast';
import {
  INVERTER_LOAD_CATEGORIES,
  INVERTER_SURGE_MULTIPLIER_MAX,
  INVERTER_SURGE_MULTIPLIER_MIN,
  LOAD_CATEGORY_LABELS,
  LOAD_CATEGORY_SURGE_MULTIPLIERS,
} from '../../lib/inverterSizing';
import {
  LADEBOOSTER_BOUNDS,
  LADEBOOSTER_CHEMISTRIES,
  LADEBOOSTER_C_RATE_WINDOWS,
  LADEBOOSTER_CV_PHASE_FACTOR,
  LADEBOOSTER_DEFAULTS,
} from '../../lib/ladeboosterSizing';
import {
  COPPER_CONDUCTIVITY_70C_MS_PER_MM2,
  COPPER_CONDUCTIVITY_MS_PER_MM2,
  COPPER_OPERATING_TEMPERATURE_C,
  COPPER_RESISTIVITY_70C_OHM_MM2_PER_M,
  COPPER_RESISTIVITY_OHM_MM2_PER_M,
} from '../../lib/materials';
import { PEUKERT_EXPONENT } from '../../lib/peukert';
import { DATA_SCHEMA_VERSION } from '../../lib/seo/datasetMeta';
import { pageByPath } from '../../lib/seo/inventory';
import {
  ATTRIBUTE,
  EINSATZFAELLE,
  GERAETE,
  KLASSEN,
  PREISSTAND,
  PREIS_MAX_ALTER_TAGE,
} from '../../lib/seo/ladeboosterGeraete';
import {
  LLMS_CALCULATION_DISCLAIMER,
  VERIFICATION_PASS_NAMES,
  findNonTrailingSlashSiteUrls,
} from '../../lib/seo/llms';
import {
  CANONICAL_PLANNER_TEMPLATE_IDS,
  EXAMPLE_PLANNER_TEMPLATE_ID,
  TOOL_DEEP_LINKS,
  VEHICLE_TEMPLATE_IDS,
  toolDeepLinkById,
  toolDeepLinkExampleUrl,
  toolDeepLinkTemplateUrl,
  type ToolDeepLinkId,
} from '../../lib/seo/toolDeepLinks';
import {
  BATTERY_REFERENCE_VOLTAGE_V,
  BATTERY_RI_MILLIOHM_AT_100AH,
  FUSE_SPECS,
  FUSE_TYPE_LABELS,
  type FuseSpec,
  type FuseType,
} from '../../lib/shortCircuit';
import { SITE_NAME, SITE_ORIGIN, siteUrl } from '../../lib/site';
import {
  DEFAULT_SOLAR_REGION_ID,
  DEFAULT_SUMMER_MONTH,
  DEFAULT_WINTER_MONTH,
  REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY,
  SOLAR_MONTHS,
  SOLAR_REGIONS,
  SOLAR_REGION_IDS,
} from '../../lib/solarIrradiance';
import {
  DEFAULT_MPPT_EFFICIENCY,
  DEFAULT_YIELD_KWH_PER_KWP_DAY,
  KWP_REFERENCE_WATTS,
} from '../../lib/solarSizing';
import {
  DEFAULT_SYSTEM_VOLTAGE,
  VDE_BATTERY_DOD,
  VDE_CHARGE_DERATING_FACTOR,
  VDE_DISCHARGE_VOLTAGE_FACTOR,
  VDE_INVERTER_EFFICIENCY,
  VDE_SOLAR_VMP_VOLTAGE,
} from '../../lib/vde-standards';
import { DEFAULT_VEHICLE_TEMPLATE, vehicleTemplates } from '../../lib/vehicleTemplates';
import { RULE_MATRIX } from '../../lib/verify/rules';
import {
  FINDING_KINDS,
  INSTALLATION_CONTEXTS,
  PROVENANCES,
  SEVERITY_ORDER,
  VERIFICATION_PROFILES,
  type PassNumber,
  type Provenance,
  type VerificationSeverity,
} from '../../lib/verify/types';
import {
  BOILER_HEAT_SOURCES,
  BOILER_HEAT_SOURCE_LABELS,
  MAX_PRESSURE_PIPE_VELOCITY_MPS,
  MIN_GRAY_DRAIN_DIAMETER_MM,
  MIN_GRAY_TO_FRESH_RATIO,
  WATER_PIPE_INNER_DIAMETERS,
  WATER_PIPE_TYPES,
  WATER_PIPE_TYPE_LABELS,
  WATER_PRESSURE_DIAMETER_THRESHOLDS,
  WATER_RULE_CATEGORIES,
  WATER_RULE_MATRIX,
  WATER_RULE_SEVERITIES,
  recommendedPressureDiameterMm,
  type WaterFindingSeverity,
  type WaterRuleCategory,
} from '../../lib/water';
import { PLANNER_TEMPLATES, STARTER_TEMPLATE_ID, TEMPLATES_DICT } from '../../components/planner/templates';
import { HARDWARE_PRESETS } from '../../components/registry/hardwarePresets';
import {
  BATTERY_BOUNDS,
  CABLE_SIZING_BOUNDS,
  HEIZUNG_BOUNDS,
  INVERTER_BOUNDS,
  SOLAR_BOUNDS,
  VOLTAGE_DROP_BOUNDS,
} from '../../components/rechner/inputBounds';
import { type Finding } from '../seo/checks';

export { DATA_SCHEMA_VERSION };

/** Dateinamen aller generierten Datensätze unter `/data/`. */
export const DATA_FILE_NAMES = [
  'capabilities.json',
  'cable-sizing-tables.json',
  'battery-solar-constants.json',
  'heater-catalog.json',
  'ladebooster-catalog.json',
  'templates.json',
  'verification-rules.json',
  'hardware-presets.json',
  'water-rules.json',
  'ebl-retrofit-catalog.json',
] as const;

export type DataFileName = (typeof DATA_FILE_NAMES)[number];

/**
 * Einheitlicher Sicherheitshinweis — direkt aus `lib/seo/llms.ts` (wortgleich mit `public/llms.txt`).
 */
export const PLANNING_AID_DISCLAIMER = LLMS_CALCULATION_DISCLAIMER;

/** Referenzströme (A) für die vorberechneten 12V-/24V-/48V-Tabellen. */
export const REFERENCE_TABLE_CURRENTS_A = [5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100] as const;

/** Einfache Leitungslängen (m) für die vorberechneten 12V-/24V-/48V-Tabellen. */
export const REFERENCE_TABLE_LENGTHS_M = [1, 2, 3, 5, 7, 10] as const;

/** Kurze Build-Kennung analog zu `next.config.mjs:shortBuildId()`. */
export function resolveBuildId(): string {
  const explicit = process.env.NEXT_PUBLIC_BUILD_ID || process.env.GITHUB_SHA || '';
  if (explicit.trim() !== '') return explicit.trim().slice(0, 7);
  try {
    const id = execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
    return id || 'dev';
  } catch {
    return 'dev';
  }
}

export interface DatasetEnvelope {
  schemaVersion: string;
  buildId: string;
  site: string;
  source: string;
  dataset: string;
  disclaimer: string;
  modelLimits: readonly string[];
}

function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

/** Öffentliche URL eines Datensatzes unter Berücksichtigung von `SITE_BASE_PATH`. */
function datasetEntry(fileName: DataFileName, description: string) {
  const path = `/data/${fileName}`;
  return {
    id: fileName.replace(/\.json$/, ''),
    file: fileName,
    path,
    url: siteUrl(path),
    canonicalUrl: `${SITE_ORIGIN}${path}`,
    description,
  };
}

export function buildCapabilitiesDataset(buildId: string) {
  const maxDesignCurrentA = roundTo(MAX_MODELED_AMPACITY_A * DERATE_FACTOR, 2);
  const deepLinkFor = (id: ToolDeepLinkId) => {
    const spec = toolDeepLinkById(id);
    return {
      template: toolDeepLinkTemplateUrl(spec),
      exampleUrl: toolDeepLinkExampleUrl(spec),
      queryParams: [...spec.queryParams],
    };
  };

  return {
    schemaVersion: DATA_SCHEMA_VERSION,
    buildId,
    site: SITE_NAME,
    source: siteUrl('/'),
    dataset: 'capabilities',
    disclaimer: PLANNING_AID_DISCLAIMER,
    modelLimits: [
      `Statischer Export ohne Server-Laufzeit: alle Referenzdatensätze werden zur Build-Zeit aus lib/ erzeugt.`,
      `Leitungsmodell umfasst DIN-VDE-0298-4-Normquerschnitte von ${MIN_STANDARD_CROSS_SECTION_MM2} bis ${MAX_STANDARD_CROSS_SECTION_MM2} mm² (max. ${maxDesignCurrentA} A bei ${Math.round(DERATE_FACTOR * 100)} % Derating).`,
      `230-V-Anlagen erfordern zwingend eine Erstprüfung durch eine Elektrofachkraft.`,
    ],
    datasets: [
      datasetEntry(
        'capabilities.json',
        'Übersicht aller Rechner, Eingabeparameter, Einheiten, gültigen Bereiche, Formeln, Modellgrenzen und Datensatz-Links.'
      ),
      datasetEntry(
        'cable-sizing-tables.json',
        'DIN-VDE-0298-4-Normquerschnitte, Strombelastbarkeiten, Derating, Sicherungszuordnung, DC-Sicherungsbauformen, Batterie-Innenwiderstandskonstanten, Häufungsfaktoren und vorberechnete 12V-/24V-/48V-Tabellen.'
      ),
      datasetEntry(
        'battery-solar-constants.json',
        'Entladetiefen (DoD), Peukert-Exponenten, Ladezeit-Derating, regionale 12-Monats-Solar-Flachdachkurven (5 Regionen), MPP-Spannung und Wechselrichter-Kennwerte.'
      ),
      datasetEntry(
        'heater-catalog.json',
        'Standheizungs-Katalog, Camper-Fahrzeugvorlagen, Referenz-Außentemperatur, thermodynamische Konstanten und Heizlast-Formeln.'
      ),
      datasetEntry(
        'ladebooster-catalog.json',
        'Ladebooster-Katalog mit neun verglichenen Modellen (30–120 A), Leistungsklassen, Attributen, Einsatzfällen, Preisstand und Hersteller-/Handbuch-Links.'
      ),
      datasetEntry(
        'templates.json',
        'Kanonische Schaltplan-Vorlagen mit Metadaten, Deep-Links und vereinfachten Knoten- und Leitungszusammenfassungen.'
      ),
      datasetEntry(
        'verification-rules.json',
        `Alle ${RULE_MATRIX.length} deterministischen Prüfregeln des Planers über 5 Passes mit Normbezügen, Provenance, Schweregraden, formalen Tests und Modellgrenzen.`
      ),
      datasetEntry('hardware-presets.json', formatHardwarePresetDatasetDescription()),
      datasetEntry(
        'water-rules.json',
        `Alle ${WATER_RULE_MATRIX.length} deterministischen Hydraulik- und Winterfestigkeitsregeln des Wasserplaners mit Rohr-Innendurchmessern (${WATER_PIPE_INNER_DIAMETERS[0]}–${WATER_PIPE_INNER_DIAMETERS[WATER_PIPE_INNER_DIAMETERS.length - 1]} mm), Tankverhältnis-Grenzwert (${Math.round(MIN_GRAY_TO_FRESH_RATIO * 100)} %), Druckleitungs-Staffelung und Energiebilanz-Kopplungsformel.`
      ),
      datasetEntry(
        'ebl-retrofit-catalog.json',
        `OEM-Elektroblock-Katalog mit ${EBL_MODELS.length} Modellen (Schaudt EBL 99/119/211/227, CBE DS300, Nordelettronica NE355), Nachrüstoptionen für LiFePO4, Ladebooster, Solar und Wechselrichter sowie Herstellerhandbuch-Hinweisen.`
      ),
    ],
    calculators: [
      {
        id: 'cable-sizing',
        name: 'Kabelquerschnitt- & Sicherungsrechner',
        pagePath: '/camper-elektrik/kabelquerschnitt/',
        pageUrl: siteUrl('/camper-elektrik/kabelquerschnitt/'),
        deepLink: deepLinkFor('cable-sizing'),
        datasetPath: '/data/cable-sizing-tables.json',
        datasetUrl: siteUrl('/data/cable-sizing-tables.json'),
        inputs: [
          {
            name: 'currentA',
            type: 'number',
            unit: 'A',
            required: true,
            bounds: CABLE_SIZING_BOUNDS.currentA,
            description: `Betriebsstrom der Leitung in Ampere (Eingabegrenze bis ${CABLE_SIZING_BOUNDS.currentA.max} A; modellierter Dauerstrom bis ${maxDesignCurrentA} A bei ${MAX_STANDARD_CROSS_SECTION_MM2} mm² und ${Math.round(DERATE_FACTOR * 100)} % Derating).`,
          },
          {
            name: 'lengthM',
            type: 'number',
            unit: 'm',
            required: true,
            bounds: CABLE_SIZING_BOUNDS.lengthM,
            description: 'Einfache Leitungslänge in Metern (Hin- und Rückleitung = 2 × L).',
          },
          {
            name: 'systemVoltageV',
            type: 'number',
            unit: 'V',
            required: false,
            default: 12,
            enum: [...SYSTEM_VOLTAGES],
            description: 'DC-Systemspannung in Volt (12, 24 oder 48 V).',
          },
        ],
        outputs: [
          { name: 'crossSectionMm2', unit: 'mm²' },
          { name: 'requiredCrossSectionMm2', unit: 'mm²' },
          { name: 'voltageDropV', unit: 'V' },
          { name: 'voltageDropPercent', unit: '%' },
          { name: 'fuseA', unit: 'A' },
          { name: 'maxFuseA', unit: 'A' },
          { name: 'criterion', unit: 'enum(voltageDrop|ampacity|standardMinimum)' },
        ],
        formulas: {
          allowedVoltageDropV: `ΔU_zul = systemVoltageV * (${VOLTAGE_DROP_PCT_PLAN_LIMIT} / 100)`,
          requiredCrossSectionVoltageDrop: `A_drop = (currentA * 2 * lengthM) / (${COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2)} * ΔU_zul)`,
          designAmpacity: `I_z,design = VDE_AMPACITY[A] * ${DERATE_FACTOR}`,
          actualVoltageDrop: `ΔU = (currentA * 2 * lengthM) / (${COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2)} * A)`,
          fuseCoordination:
            'I_B <= I_n <= I_z,design (kleinste Norm-Sicherung >= ceil(I_B) und <= FUSE_MAP[A])',
        },
        modelLimits: [
          `Normreihe von ${MIN_STANDARD_CROSS_SECTION_MM2} bis ${MAX_STANDARD_CROSS_SECTION_MM2} mm² (Kupfer, PVC, Verlegeart B2, 30 °C, 2 belastete Adern).`,
          `Pauschales Derating von ${DERATE_FACTOR} (max. modellierter Dauerstrom ${maxDesignCurrentA} A bei ${MAX_STANDARD_CROSS_SECTION_MM2} mm²).`,
          `Oberhalb von ${formatMaxCrossSectionLabel()} oder ${formatMaxDesignCurrentLabel()} wird exceedsStandardRange / beyondModeledRange gemeldet und keine Sicherung ausgegeben.`,
        ],
        disclaimer: PLANNING_AID_DISCLAIMER,
      },
      {
        id: 'voltage-drop',
        name: 'Spannungsabfall-Rechner',
        pagePath: '/rechner/spannungsabfall-12v/',
        pageUrl: siteUrl('/rechner/spannungsabfall-12v/'),
        deepLink: deepLinkFor('voltage-drop'),
        datasetPath: '/data/cable-sizing-tables.json',
        datasetUrl: siteUrl('/data/cable-sizing-tables.json'),
        inputs: [
          {
            name: 'currentA',
            type: 'number',
            unit: 'A',
            required: true,
            bounds: VOLTAGE_DROP_BOUNDS.currentA,
            description: 'Betriebsstrom in Ampere.',
          },
          {
            name: 'lengthM',
            type: 'number',
            unit: 'm',
            required: true,
            bounds: VOLTAGE_DROP_BOUNDS.lengthM,
            description: 'Einfache Leitungslänge in Metern.',
          },
          {
            name: 'crossSectionMm2',
            type: 'number',
            unit: 'mm²',
            required: true,
            enum: [...VDE_SIZES],
            description: 'Vorhandener oder geplanter Leiterquerschnitt in mm².',
          },
          {
            name: 'systemVoltageV',
            type: 'number',
            unit: 'V',
            required: false,
            default: 12,
            enum: [...SYSTEM_VOLTAGES],
            description: 'DC-Systemspannung in Volt.',
          },
        ],
        outputs: [
          { name: 'dropV', unit: 'V' },
          { name: 'dropPercent', unit: '%' },
          { name: 'verdict', unit: 'enum(ziel|planungsgrenze|verstoss|kritisch)' },
          { name: 'recommendedCrossSectionMm2', unit: 'mm²|null' },
        ],
        formulas: {
          voltageDropV: `ΔU = (currentA * 2 * lengthM) / (${COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2)} * crossSectionMm2)`,
          voltageDropPercent: 'ΔU_% = (ΔU / systemVoltageV) * 100',
          verdictThresholds: `<= ${VOLTAGE_DROP_PCT_TARGET}% ziel, <= ${VOLTAGE_DROP_PCT_PLAN_LIMIT}% planungsgrenze, <= ${VOLTAGE_DROP_PCT_CRITICAL}% verstoss, > ${VOLTAGE_DROP_PCT_CRITICAL}% kritisch`,
        },
        modelLimits: [
          `Kupferleitfähigkeit κ ≈ ${COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2).replace('.', ',')} m/(Ω·mm²) bei ${COPPER_OPERATING_TEMPERATURE_C} °C Leiter-Betriebstemperatur (ρ = ${COPPER_RESISTIVITY_70C_OHM_MM2_PER_M} Ω·mm²/m).`,
          'Bewertet Hin- und Rückleitung gemeinsam (Faktor 2).',
        ],
        disclaimer: PLANNING_AID_DISCLAIMER,
      },
      {
        id: 'battery-sizing',
        name: 'Batteriekapazitäts-Rechner',
        pagePath: '/rechner/batteriekapazitaet/',
        pageUrl: siteUrl('/rechner/batteriekapazitaet/'),
        deepLink: deepLinkFor('battery-sizing'),
        datasetPath: '/data/battery-solar-constants.json',
        datasetUrl: siteUrl('/data/battery-solar-constants.json'),
        inputs: [
          {
            name: 'dailyEnergyWh',
            type: 'number',
            unit: 'Wh/Tag',
            required: true,
            bounds: BATTERY_BOUNDS.energyWh,
            description: 'Täglicher Energiebedarf in Wattstunden.',
          },
          {
            name: 'autonomyDays',
            type: 'number',
            unit: 'Tage',
            required: true,
            bounds: BATTERY_BOUNDS.autonomyDays,
            description: 'Gewünschte Autarkietage ohne Nachladung.',
          },
          {
            name: 'systemVoltageV',
            type: 'number',
            unit: 'V',
            required: true,
            enum: [...SYSTEM_VOLTAGES],
            description: 'Systemspannung des Bordnetzes in Volt.',
          },
          {
            name: 'chemistry',
            type: 'string',
            unit: 'enum',
            required: true,
            enum: [...BATTERY_CHEMISTRIES],
            description: 'Batteriechemie (bestimmt DoD und Peukert-Exponent).',
          },
          {
            name: 'reservePercent',
            type: 'number',
            unit: '%',
            required: false,
            default: 0,
            bounds: BATTERY_BOUNDS.reservePercent,
            description: 'Optionaler Reservezuschlag für Alterung/Kälte.',
          },
          {
            name: 'chargeWindowHours',
            type: 'number',
            unit: 'h',
            required: false,
            urlParam: false,
            default: DEFAULT_CHARGE_WINDOW_HOURS,
            bounds: { min: 0.5, max: 24 },
            description:
              'Ladefenster pro Tag in Stunden (nur Bibliotheksparameter, kein URL-Query-Parameter).',
          },
        ],
        outputs: [
          { name: 'requiredUsableWh', unit: 'Wh' },
          { name: 'requiredNominalAh', unit: 'Ah' },
          { name: 'recommendedNominalAh', unit: 'Ah' },
          { name: 'peukertFactor', unit: '1' },
          { name: 'usableAhOfRecommendation', unit: 'Ah' },
          { name: 'chargeCurrentA', unit: 'A' },
        ],
        formulas: {
          requiredNominalAh:
            'C_erf = (dailyEnergyWh * autonomyDays) / (systemVoltageV * VDE_BATTERY_DOD[chemistry])',
          withReserve: 'C_res = C_erf * (1 + reservePercent / 100), gerundet auf 5-Ah-Stufen',
          peukertFactor: 'f_P = min(1, ((C_20 / 20) / I_ref)^(k - 1))',
          chargeCurrentA: `I_lade = (dailyEnergyWh / (systemVoltageV * chargeWindowHours)) * ${VDE_CHARGE_DERATING_FACTOR}`,
        },
        modelLimits: [
          'Keine Alterungs-, Temperatur- oder Zyklenmodellierung (über reservePercent abzubilden).',
          'Peukert-Exponenten sind chemiespezifische Faustwerte; Datenblattwerte haben Vorrang.',
          'BMS-Abschaltschwellen sind nicht modelliert.',
        ],
        disclaimer: PLANNING_AID_DISCLAIMER,
      },
      {
        id: 'solar-sizing',
        name: 'Solaranlagen-Rechner',
        pagePath: '/rechner/solaranlage/',
        pageUrl: siteUrl('/rechner/solaranlage/'),
        deepLink: deepLinkFor('solar-sizing'),
        datasetPath: '/data/battery-solar-constants.json',
        datasetUrl: siteUrl('/data/battery-solar-constants.json'),
        inputs: [
          {
            name: 'dailyEnergyWh',
            type: 'number',
            unit: 'Wh/Tag',
            required: true,
            bounds: SOLAR_BOUNDS.energyWh,
            description: 'Täglicher Energiebedarf in Wattstunden.',
          },
          {
            name: 'region',
            type: 'string',
            unit: 'regionId',
            required: false,
            default: DEFAULT_SOLAR_REGION_ID,
            enum: [...SOLAR_REGION_IDS],
            description:
              'Europäische Reiseregion für die statische 12-Monats-Flachdachkurve (0° Dachneigung).',
          },
          {
            name: 'month',
            type: 'number',
            unit: 'Monat (1–12)',
            required: false,
            default: DEFAULT_SUMMER_MONTH,
            enum: [...SOLAR_MONTHS],
            description:
              'Zielmonat 1–12 für die regionale Flachdachkurve (Standard: 6 = Juni; bei winterDesign=true ohne month: 12 = Dezember).',
          },
          {
            name: 'yieldKwhPerKwpDay',
            type: 'number',
            unit: 'kWh/(kWp·Tag)',
            required: false,
            default: DEFAULT_YIELD_KWH_PER_KWP_DAY,
            bounds: SOLAR_BOUNDS.yieldKwhPerKwpDay,
            description:
              'Optionaler manueller Tagesertrag pro kWp; überschreibt die regionale Flachdachkurve vollständig.',
          },
          {
            name: 'systemVoltageV',
            type: 'number',
            unit: 'V',
            required: true,
            enum: [...SYSTEM_VOLTAGES],
            description: 'DC-Systemspannung in Volt.',
          },
          {
            name: 'panelWatts',
            type: 'number',
            unit: 'Wp',
            required: false,
            default: 100,
            bounds: SOLAR_BOUNDS.panelWatts,
            description: 'Nennleistung eines einzelnen Solarmoduls.',
          },
          {
            name: 'winterDesign',
            type: 'boolean',
            unit: 'boolean',
            required: false,
            default: false,
            description: `Legacy-Schalter für Abwärtskompatibilität: wählt Monat ${DEFAULT_WINTER_MONTH} (Dezember) der gewählten Region (Standard Mitteleuropa: 0,63 kWh/kWp/Tag = 15 % des Juni-Referenzwerts), sofern weder month noch yieldKwhPerKwpDay gesetzt sind.`,
          },
          {
            name: 'deratePercent',
            type: 'number',
            unit: '%',
            required: false,
            default: 0,
            bounds: SOLAR_BOUNDS.deratePercent,
            description: 'Verschattungs- oder Ausrichtungsabschlag.',
          },
          {
            name: 'mpptEfficiency',
            type: 'number',
            unit: '1',
            required: false,
            urlParam: false,
            default: DEFAULT_MPPT_EFFICIENCY,
            bounds: { min: 0.01, max: 1 },
            description:
              'Wirkungsgrad des MPPT-Solarladereglers (nur Bibliotheksparameter, kein URL-Query-Parameter).',
          },
        ],
        outputs: [
          { name: 'regionId', unit: 'regionId' },
          { name: 'month', unit: 'Monat (1–12)' },
          { name: 'seasonFactor', unit: '1' },
          { name: 'effectiveYieldKwhPerKwpDay', unit: 'kWh/(kWp·Tag)' },
          { name: 'requiredPeakWatts', unit: 'Wp' },
          { name: 'recommendedPeakWatts', unit: 'Wp' },
          { name: 'panelCount', unit: 'Stück' },
          { name: 'expectedChargeCurrentA', unit: 'A' },
          { name: 'coverageFactor', unit: '1' },
          { name: 'monthlyCoverage', unit: '12-Monats-Liste' },
        ],
        formulas: {
          effectiveYield: `E_eff = (yieldKwhPerKwpDay ?? SOLAR_REGIONS[region].monthlyYieldKwhPerKwpDay[(month ?? (winterDesign ? ${DEFAULT_WINTER_MONTH} : ${DEFAULT_SUMMER_MONTH})) - 1]) * (1 - deratePercent / 100)`,
          seasonFactor: `f_saison = baseYieldKwhPerKwpDay / ${REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY}`,
          requiredPeakWatts: `P_erf = (dailyEnergyWh / (E_eff * 1000 * ${DEFAULT_MPPT_EFFICIENCY})) * ${KWP_REFERENCE_WATTS} * ${VDE_CHARGE_DERATING_FACTOR}`,
          effectiveChargeVoltageV: `U_bat = ${Number(DEFAULT_SYSTEM_VOLTAGE)} * (systemVoltageV / 12)`,
          expectedChargeCurrentA: `I_bat = (recommendedPeakWatts * ${DEFAULT_MPPT_EFFICIENCY}) / U_bat`,
        },
        modelLimits: [
          'Fünf europäische Reiseregionen (SOLAR_REGIONS) bilden statische 12-Monats-Flachdachwerte (0° Dachneigung) ab; lokale Neigung, Azimut und Verschattung werden über yieldKwhPerKwpDay und deratePercent abgebildet.',
          `Der MPPT-Wirkungsgrad von ${Math.round(DEFAULT_MPPT_EFFICIENCY * 100)} % gilt sowohl für den batterieseitigen Solarertrag (requiredPeakWatts, monthlyCoverage) als auch für den batterieseitigen MPPT-Ladestrom (expectedChargeCurrentA, gerechnet mit ${Number(DEFAULT_SYSTEM_VOLTAGE).toLocaleString('de-DE')} V Nennspannung je 12-V-Systemstufe).`,
        ],
        disclaimer: PLANNING_AID_DISCLAIMER,
      },
      {
        id: 'inverter-sizing',
        name: 'Wechselrichter-Rechner',
        pagePath: '/rechner/wechselrichter/',
        pageUrl: siteUrl('/rechner/wechselrichter/'),
        deepLink: deepLinkFor('inverter-sizing'),
        datasetPath: '/data/battery-solar-constants.json',
        datasetUrl: siteUrl('/data/battery-solar-constants.json'),
        inputs: [
          {
            name: 'loads[].name',
            type: 'string',
            unit: 'text',
            required: false,
            urlParam: true,
            maxLength: 60,
            description:
              'Optionale Bezeichnung eines gleichzeitig laufenden 230-V-Verbrauchers (max. 60 Zeichen).',
          },
          {
            name: 'loads[].watts',
            type: 'number',
            unit: 'W',
            required: true,
            bounds: INVERTER_BOUNDS.watts,
            description: 'Nennleistung eines gleichzeitig laufenden 230-V-Verbrauchers.',
          },
          {
            name: 'loads[].loadCategory',
            type: 'string',
            unit: 'enum',
            required: false,
            enum: [...INVERTER_LOAD_CATEGORIES],
            description: 'Lastkategorie zur Bestimmung des Anlaufstrom-Multiplikators.',
          },
          {
            name: 'loads[].surgeMultiplier',
            type: 'number',
            unit: '1',
            required: false,
            bounds: { min: INVERTER_SURGE_MULTIPLIER_MIN, max: INVERTER_SURGE_MULTIPLIER_MAX },
            description: 'Optionale Überschreibung des Anlaufstrom-Multiplikators.',
          },
          {
            name: 'systemVoltageV',
            type: 'number',
            unit: 'V',
            required: true,
            enum: [...SYSTEM_VOLTAGES],
            description: 'DC-Systemspannung in Volt.',
          },
          {
            name: 'efficiency',
            type: 'number',
            unit: '1',
            required: false,
            urlParam: false,
            default: VDE_INVERTER_EFFICIENCY,
            bounds: { min: 0.01, max: 1 },
            description:
              'Wirkungsgrad des Wechselrichters (nur Bibliotheksparameter, kein URL-Query-Parameter).',
          },
        ],
        outputs: [
          { name: 'continuousWatts', unit: 'W' },
          { name: 'peakSurgeWatts', unit: 'W' },
          { name: 'dcInputAmps', unit: 'A' },
          { name: 'peakDcInputAmps', unit: 'A' },
          { name: 'floorVoltageV', unit: 'V' },
        ],
        formulas: {
          peakSurgeWatts: 'P_peak = sum(P_i) + max_i(P_i * (k_i - 1))',
          floorVoltageV: `U_min = systemVoltageV * ${VDE_DISCHARGE_VOLTAGE_FACTOR}`,
          dcInputAmps: 'I_dc = continuousWatts / (U_min * efficiency)',
        },
        modelLimits: [
          `Standard-Wirkungsgrad η = ${VDE_INVERTER_EFFICIENCY} (konservativ).`,
          'Kabelquerschnitte und Sicherungen richten sich nach dem Dauerstrom, nicht nach dem kurzzeitigen Anlaufstrom.',
          '230-V-Ausgangskreise (FI/LS, Schutzleiter) erfordern eine Prüfung durch eine Elektrofachkraft.',
        ],
        disclaimer: PLANNING_AID_DISCLAIMER,
      },
      {
        id: 'ladebooster-sizing',
        name: 'Ladestrom-Rechner (Ladebooster)',
        pagePath: '/rechner/ladebooster/',
        pageUrl: siteUrl('/rechner/ladebooster/'),
        deepLink: deepLinkFor('ladebooster-sizing'),
        datasetPath: '/data/ladebooster-catalog.json',
        datasetUrl: siteUrl('/data/ladebooster-catalog.json'),
        inputs: [
          {
            name: 'batteryAh',
            type: 'number',
            unit: 'Ah',
            required: true,
            default: LADEBOOSTER_DEFAULTS.batteryAh,
            bounds: LADEBOOSTER_BOUNDS.batteryAh,
            description: 'Nennkapazität der Aufbaubatterie in Amperestunden.',
          },
          {
            name: 'chemistry',
            type: 'string',
            unit: 'enum',
            required: false,
            default: LADEBOOSTER_DEFAULTS.chemistry,
            enum: [...LADEBOOSTER_CHEMISTRIES],
            description: 'Batteriechemie (lifepo4: 0,3–0,5 C; lead: 0,2–0,3 C).',
          },
          {
            name: 'driveHours',
            type: 'number',
            unit: 'h',
            required: true,
            default: LADEBOOSTER_DEFAULTS.driveHours,
            bounds: LADEBOOSTER_BOUNDS.driveHours,
            description: 'Gewünschte Fahrzeit bis zur Nachladung in Stunden.',
          },
          {
            name: 'alternatorA',
            type: 'number',
            unit: 'A',
            required: true,
            default: LADEBOOSTER_DEFAULTS.alternatorA,
            bounds: LADEBOOSTER_BOUNDS.alternatorA,
            description: 'Nennstrom der Fahrzeug-Lichtmaschine in Ampere.',
          },
        ],
        outputs: [
          { name: 'targetCurrentA', unit: 'A' },
          { name: 'cRate', unit: 'C' },
          { name: 'deviceClass', unit: 'string' },
          { name: 'totalAlternatorLoadA', unit: 'A' },
          { name: 'alternatorUtilizationPercent', unit: '%' },
          { name: 'alternatorState', unit: 'enum(ok|warn|bad)' },
        ],
        formulas: {
          targetCurrentA: `I_ziel = (batteryAh / driveHours) * ${LADEBOOSTER_CV_PHASE_FACTOR}`,
          cRate: 'C = I_ziel / batteryAh',
          sizedCurrentA: `I_bemessung = clamp(I_ziel, batteryAh * c_min, batteryAh * c_max) (LiFePO4: ${LADEBOOSTER_C_RATE_WINDOWS.lifepo4.min}–${LADEBOOSTER_C_RATE_WINDOWS.lifepo4.max} C, Blei: ${LADEBOOSTER_C_RATE_WINDOWS.lead.min}–${LADEBOOSTER_C_RATE_WINDOWS.lead.max} C)`,
          boosterInputA: `I_in = I_bemessung / ${DEFAULT_DCDC_EFFICIENCY}`,
          totalAlternatorLoadA: `I_lima = I_in + ${DEFAULT_VEHICLE_BASE_LOAD_AMPS}`,
          alternatorUtilizationPercent: 'Auslastung_% = (I_lima / alternatorA) * 100',
          alternatorStateThresholds: `<= ${ALTERNATOR_WARN_THRESHOLD_PERCENT}% ok, > ${ALTERNATOR_WARN_THRESHOLD_PERCENT}% warn, > ${ALTERNATOR_CRITICAL_THRESHOLD_PERCENT}% bad`,
        },
        modelLimits: [
          `Faustregel ohne Messung: ${Math.round(DEFAULT_DCDC_EFFICIENCY * 100)} % DC-DC-Wirkungsgrad, ${DEFAULT_VEHICLE_BASE_LOAD_AMPS} A Fahrzeug-Grundlast und ${Math.round((LADEBOOSTER_CV_PHASE_FACTOR - 1) * 100)} % Zuschlag für die Konstantspannungsphase.`,
          `C-Raten-Fenster: ${LADEBOOSTER_C_RATE_WINDOWS.lifepo4.min}–${LADEBOOSTER_C_RATE_WINDOWS.lifepo4.max} C für LiFePO4, ${LADEBOOSTER_C_RATE_WINDOWS.lead.min}–${LADEBOOSTER_C_RATE_WINDOWS.lead.max} C für AGM/Gel/Blei.`,
          `Lichtmaschinen-Schwellen: > ${ALTERNATOR_WARN_THRESHOLD_PERCENT} % Warnung (Reserve knapp), > ${ALTERNATOR_CRITICAL_THRESHOLD_PERCENT} % rechnerische Überlast.`,
          'Ersetzt weder das Batteriedatenblatt / BMS noch die Prüfung von Lichtmaschine, Leerlaufdrehzahl und Verkabelung.',
        ],
        disclaimer: PLANNING_AID_DISCLAIMER,
      },
      {
        id: 'heat-load',
        name: 'Heizlast-Rechner Camper',
        pagePath: '/tools/heizung/',
        pageUrl: siteUrl('/tools/heizung/'),
        deepLink: deepLinkFor('heat-load'),
        datasetPath: '/data/heater-catalog.json',
        datasetUrl: siteUrl('/data/heater-catalog.json'),
        inputs: [
          {
            name: 'vehicle',
            type: 'string',
            unit: 'vehicleId',
            required: false,
            urlParam: true,
            default: DEFAULT_VEHICLE_TEMPLATE.id,
            enum: [...VEHICLE_TEMPLATE_IDS],
            description: 'Fahrzeugvorlage zur Vorauswahl der Innenmaße (URL-Query-Parameter ?vehicle=...).',
          },
          {
            name: 'heater',
            type: 'string',
            unit: 'heaterId',
            required: false,
            urlParam: true,
            default: DEFAULT_HEATER.id,
            enum: HEATER_CATALOG.map((heater) => heater.id),
            description:
              'Heizgerätemodell aus dem Katalog (/data/heater-catalog.json) für die Leistungs- und Taktungsprüfung.',
          },
          {
            name: 'vehicle.length',
            type: 'number',
            unit: 'm',
            required: true,
            urlParam: false,
            description: 'Innenlänge des Laderaums in Metern (kein URL-Query-Parameter).',
          },
          {
            name: 'vehicle.width',
            type: 'number',
            unit: 'm',
            required: true,
            urlParam: false,
            description: 'Innenbreite des Laderaums in Metern (kein URL-Query-Parameter).',
          },
          {
            name: 'vehicle.height',
            type: 'number',
            unit: 'm',
            required: true,
            urlParam: false,
            description: 'Innenhöhe des Laderaums in Metern (kein URL-Query-Parameter).',
          },
          {
            name: 'insulationThicknessMm',
            type: 'number',
            unit: 'mm',
            required: true,
            urlParam: true,
            default: DEFAULT_HEIZUNG_INSULATION_THICKNESS_MM,
            enum: [...HEIZUNG_INSULATION_THICKNESS_OPTIONS],
            description: 'Armaflex-Dämmstärke in Millimetern (0 = ungedämmt; 5 diskrete Stufen).',
          },
          {
            name: 'tempInsideC',
            type: 'number',
            unit: '°C',
            required: true,
            urlParam: true,
            bounds: HEIZUNG_BOUNDS.tempInsideC,
            description: 'Gewünschte Innentemperatur in °C.',
          },
          {
            name: 'tempOutsideC',
            type: 'number',
            unit: '°C',
            required: true,
            urlParam: true,
            bounds: HEIZUNG_BOUNDS.tempOutsideC,
            description: 'Auslegungs-Außentemperatur in °C.',
          },
          {
            name: 'windowAreaM2',
            type: 'number',
            unit: 'm²',
            required: true,
            urlParam: true,
            bounds: HEIZUNG_BOUNDS.windowAreaM2,
            description: 'Summe der Glasflächen in m².',
          },
          {
            name: 'insulationCoveragePercent',
            type: 'number',
            unit: '%',
            required: true,
            urlParam: true,
            bounds: HEIZUNG_BOUNDS.insulationCoveragePercent,
            description: 'Anteil der gedämmten Innenfläche in Prozent.',
          },
          {
            name: 'quickHeat',
            type: 'boolean',
            unit: 'boolean',
            required: false,
            urlParam: true,
            default: false,
            description: `Aufheizzuschlag (Faktor ${HEIZLAST_CONSTANTS.AUFHEIZZUSCHLAG}).`,
          },
        ],
        outputs: [
          { name: 'area', unit: 'm²' },
          { name: 'volume', unit: 'm³' },
          { name: 'U_mix', unit: 'W/(m²·K)' },
          { name: 'Q_trans', unit: 'W' },
          { name: 'Q_luft', unit: 'W' },
          { name: 'Q_total', unit: 'W' },
          { name: 'referenceLoadAtMinus10C', unit: 'W' },
        ],
        formulas: {
          area: 'A = 2 * (l * h + w * h + l * w)',
          volume: 'V = l * w * h',
          uInsulated: `U_iso = 1 / (${HEIZLAST_CONSTANTS.R_OBERFLAECHEN} + (d_mm / 1000) / ${HEIZLAST_CONSTANTS.K_ARMAFLEX})`,
          transmissionLoss: `Q_trans = (${HEIZLAST_CONSTANTS.U_FENSTER} * A_fenster + U_iso * A_iso + ${HEIZLAST_CONSTANTS.U_BLANK} * A_blank) * ΔT`,
          ventilationLoss: `Q_luft = ${HEIZLAST_CONSTANTS.LUFTWAERME_KAPAZIT} * V * (${HEIZLAST_CONSTANTS.LUFTWECHSEL_BASIS} + min(${HEIZLAST_CONSTANTS.LUFTWECHSEL_ZUSATZ_MAX}, A_fenster * ${HEIZLAST_CONSTANTS.LUFTWECHSEL_PRO_FENSTER})) * ΔT`,
          totalHeatLoad: `Q_total = (Q_trans + Q_luft) * (quickHeat ? ${HEIZLAST_CONSTANTS.AUFHEIZZUSCHLAG} : 1)`,
        },
        modelLimits: [
          'U-Werte und λ sind Faustwerte für Armaflex-Ausbauten ohne separaten Wärmebrückenzuschlag.',
          'Bei ΔT <= 0 liefert das Modell kein Ergebnis (no-heating-demand), statt einen Mindestwert zu erfinden.',
          `Zusätzlich wird immer die Referenzlast bei ${REFERENZ_AUSSENTEMPERATUR_C} °C berechnet.`,
        ],
        disclaimer: PLANNING_AID_DISCLAIMER,
      },
    ],
    tools: [
      (() => {
        const page = pageByPath('/planer/');
        const verificationSummary = summarizeVerificationRules();
        const verificationFeature = `Live-Verifikation mit ${verificationSummary.totalRules} deterministischen Prüfregeln in ${verificationSummary.passes.length} Passes (${verificationSummary.passes.map((entry) => `Pass ${entry.pass}: ${entry.name} (${entry.ruleCount})`).join(', ')})`;
        const rawFeatures = page?.webApplication?.features
          ? [...page.webApplication.features]
          : [
              '12-V-, 24-V- und 230-V-Schaltplan interaktiv im Browser zeichnen',
              'Automatische Verdrahtung von Batterie, Shunt, Sammelschienen und Sicherungskasten',
              'Kabelquerschnitt und Sicherung nach DIN VDE 0298-4 und Spannungsfall berechnen',
              'Live-Prüfung auf Überlast, Absicherung, Leerrohr-Füllgrad und RCD-Schutz',
            ];
        const features = rawFeatures.map((feature) =>
          feature.startsWith('Live-Prüfung') ? verificationFeature : feature
        );
        if (!features.includes(verificationFeature)) {
          features.push(verificationFeature);
        }
        return {
          id: 'wiring-planner',
          name: page?.h1 ?? 'Camper-Schaltplan kostenlos erstellen',
          pagePath: '/planer/',
          pageUrl: siteUrl('/planer/'),
          deepLink: deepLinkFor('wiring-planner'),
          description:
            page?.description ??
            'Interaktiver Schaltplan-Editor für 12-V-, 24-V-, 48-V- und 230-V-Camper-Elektrik mit automatischer Verdrahtung, Querschnitts- und Sicherungsprüfung.',
          features,
          verification: {
            totalRules: verificationSummary.totalRules,
            passes: verificationSummary.passes,
            byGroup: verificationSummary.summary.byGroup,
            bySeverity: verificationSummary.summary.bySeverity,
            byProvenance: verificationSummary.summary.byProvenance,
            datasetPath: '/data/verification-rules.json',
            datasetUrl: siteUrl('/data/verification-rules.json'),
          },
          datasets: [
            { path: '/data/cable-sizing-tables.json', url: siteUrl('/data/cable-sizing-tables.json') },
            {
              path: '/data/battery-solar-constants.json',
              url: siteUrl('/data/battery-solar-constants.json'),
            },
            { path: '/data/templates.json', url: siteUrl('/data/templates.json') },
            { path: '/data/verification-rules.json', url: siteUrl('/data/verification-rules.json') },
            { path: '/data/hardware-presets.json', url: siteUrl('/data/hardware-presets.json') },
            { path: '/data/water-rules.json', url: siteUrl('/data/water-rules.json') },
            { path: '/data/ebl-retrofit-catalog.json', url: siteUrl('/data/ebl-retrofit-catalog.json') },
          ],
          modelLimits: [
            'Läuft vollständig lokal im Browser ohne Konto oder Server-Speicherung.',
            'Automatische Verdrahtung und Prüfregeln stützen sich auf DIN VDE 0298-4 (Verlegeart B2, 30 °C, 70 % Derating) und ersetzen keine Abnahme durch eine Elektrofachkraft.',
          ],
          disclaimer: PLANNING_AID_DISCLAIMER,
        };
      })(),
      (() => {
        const page = pageByPath('/tools/dach/');
        return {
          id: 'roof-planner',
          name: page?.h1 ?? 'Dach-Planer',
          pagePath: '/tools/dach/',
          pageUrl: siteUrl('/tools/dach/'),
          deepLink: deepLinkFor('roof-planner'),
          description:
            page?.description ??
            'Solarpanels, Dachluken und Kabeldurchlässe auf der Dachfläche platzieren, Belegung prüfen und die Gesamtleistung in Watt ablesen.',
          features: page?.webApplication?.features
            ? [...page.webApplication.features]
            : [
                'Fahrzeugvorlagen für gängige Kastenwagen-Dachmaße auswählen',
                'Solarpanels und Dachluken maßstabsgetreu auf der Dachfläche platzieren',
                'Randabstände (Safe Zone) und Überschneidungen live prüfen',
                'Installierte Solar-Gesamtleistung in Watt direkt ablesen',
              ],
          datasets: [
            {
              path: '/data/battery-solar-constants.json',
              url: siteUrl('/data/battery-solar-constants.json'),
            },
            { path: '/data/heater-catalog.json', url: siteUrl('/data/heater-catalog.json') },
          ],
          modelLimits: [
            'Fahrzeugmaße sind Richtwerte gängiger Kastenwagen-Modelle; reale Dachkonturen, Sicken und Dachlastgrenzen müssen am Fahrzeug geprüft werden.',
            'Keine statische Traglast- oder Windlastberechnung.',
          ],
          disclaimer: PLANNING_AID_DISCLAIMER,
        };
      })(),
    ],
  };
}

export function buildCableSizingTablesDataset(buildId: string) {
  const maxModeledDesignCurrentA = roundTo(MAX_MODELED_AMPACITY_A * DERATE_FACTOR, 2);
  const cloneFuseSpec = (spec: FuseSpec): FuseSpec => ({
    ...spec,
    breakingCapacityByVoltage: spec.breakingCapacityByVoltage.map((band) => ({ ...band })),
  });
  const fuseSpecs: Record<FuseType, FuseSpec> = {
    ato: cloneFuseSpec(FUSE_SPECS.ato),
    midi: cloneFuseSpec(FUSE_SPECS.midi),
    mega: cloneFuseSpec(FUSE_SPECS.mega),
    anl: cloneFuseSpec(FUSE_SPECS.anl),
    mrbf: cloneFuseSpec(FUSE_SPECS.mrbf),
    classT: cloneFuseSpec(FUSE_SPECS.classT),
    gpv: cloneFuseSpec(FUSE_SPECS.gpv),
  };

  const allowedVoltageDropV: Record<string, number> = {};
  const referenceTables: Record<
    string,
    {
      systemVoltageV: number;
      allowedVoltageDropV: number;
      currentsA: readonly number[];
      lengthsM: readonly number[];
      entries: Array<{
        currentA: number;
        lengthM: number;
        crossSectionMm2: number;
        requiredCrossSectionMm2: number;
        voltageDropV: number;
        voltageDropPercent: number;
        fuseA: number | null;
        maxFuseA: number | null;
        criterion: string;
        exceedsStandardRange: boolean;
        beyondModeledRange: boolean;
      }>;
    }
  > = {};

  for (const voltage of SYSTEM_VOLTAGES) {
    const allowedDrop = roundTo(allowedVoltageDropFor(voltage), 4);
    allowedVoltageDropV[String(voltage)] = allowedDrop;

    const entries = [];
    for (const currentA of REFERENCE_TABLE_CURRENTS_A) {
      for (const lengthM of REFERENCE_TABLE_LENGTHS_M) {
        const result = sizeCable(currentA, lengthM, voltage);
        entries.push({
          currentA,
          lengthM,
          crossSectionMm2: result.crossSectionMm2,
          requiredCrossSectionMm2: roundTo(result.requiredCrossSectionMm2, 4),
          voltageDropV: roundTo(result.voltageDropV, 4),
          voltageDropPercent: roundTo(result.voltageDropPercent, 4),
          fuseA: result.fuseA,
          maxFuseA: result.maxFuseA,
          criterion: result.criterion,
          exceedsStandardRange: result.exceedsStandardRange,
          beyondModeledRange: result.beyondModeledRange,
        });
      }
    }

    referenceTables[`${voltage}V`] = {
      systemVoltageV: voltage,
      allowedVoltageDropV: allowedDrop,
      currentsA: [...REFERENCE_TABLE_CURRENTS_A],
      lengthsM: [...REFERENCE_TABLE_LENGTHS_M],
      entries,
    };
  }

  return {
    schemaVersion: DATA_SCHEMA_VERSION,
    buildId,
    site: SITE_NAME,
    source: siteUrl('/'),
    dataset: 'cable-sizing-tables',
    disclaimer: PLANNING_AID_DISCLAIMER,
    modelLimits: [
      `Belastbarkeitswerte nach DIN VDE 0298-4 (Verlegeart B2, Kupfer, PVC, 30 °C, 2 belastete Adern) für ${MIN_STANDARD_CROSS_SECTION_MM2}–${MAX_STANDARD_CROSS_SECTION_MM2} mm².`,
      `Einheitliches pauschales Derating: ${DERATE_FACTOR} (max. ${maxModeledDesignCurrentA} A bei ${MAX_STANDARD_CROSS_SECTION_MM2} mm²).`,
      `Häufungsfaktoren VDE_GROUP_FACTORS sind für n = 1…${VDE_GROUP_FACTORS_MAX_N} definiert; n > ${VDE_GROUP_FACTORS_MAX_N} ist außerhalb des Modells.`,
      `Ungeschützte Leitungslänge ab Batteriepol (Planungsvorgabe): ${FUSE_MAX_UNPROTECTED_LENGTH_M} m (${FUSE_MAX_UNPROTECTED_SOURCE}).`,
      'Fahrzeugleitungen (FLRY / ISO 6722) sind nicht separat modelliert; die Werte sind bewusst konservativ.',
    ],
    constants: {
      VDE_SIZES: [...VDE_SIZES],
      VDE_AMPACITY: { ...VDE_AMPACITY },
      DERATE_FACTOR,
      FUSE_MAP: { ...FUSE_MAP },
      STANDARD_FUSE_SIZES: [...STANDARD_FUSE_SIZES],
      FUSE_SPECS: fuseSpecs,
      FUSE_TYPE_LABELS: { ...FUSE_TYPE_LABELS },
      BATTERY_RI_MILLIOHM_AT_100AH: { ...BATTERY_RI_MILLIOHM_AT_100AH },
      BATTERY_REFERENCE_VOLTAGE_V: { ...BATTERY_REFERENCE_VOLTAGE_V },
      VDE_GROUP_FACTORS: { ...VDE_GROUP_FACTORS },
      VDE_GROUP_FACTORS_MAX_N,
      COPPER_CONDUCTIVITY_MS_PER_MM2,
      COPPER_CONDUCTIVITY_70C_MS_PER_MM2,
      COPPER_OPERATING_TEMPERATURE_C,
      COPPER_RESISTIVITY_OHM_MM2_PER_M,
      COPPER_RESISTIVITY_70C_OHM_MM2_PER_M,
      SYSTEM_VOLTAGES: [...SYSTEM_VOLTAGES],
      VOLTAGE_DROP_PCT_TARGET,
      VOLTAGE_DROP_PCT_PLAN_LIMIT,
      VOLTAGE_DROP_PCT_CRITICAL,
      FUSE_MAX_UNPROTECTED_LENGTH_M,
      MIN_STANDARD_CROSS_SECTION_MM2,
      MAX_STANDARD_CROSS_SECTION_MM2,
      MAX_MODELED_AMPACITY_A,
      MAX_MODELED_DESIGN_CURRENT_A: maxModeledDesignCurrentA,
      allowedVoltageDropV,
    },
    formulas: {
      voltageDropV: `ΔU = (2 * L * I) / (${COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2)} * A)`,
      voltageDropPercent: 'ΔU_% = (ΔU / U_sys) * 100',
      requiredCrossSectionVoltageDropMm2: `A_drop = (2 * L * I) / (${COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2)} * ΔU_zul)`,
      designAmpacityA: `I_z,design = VDE_AMPACITY[A] * ${DERATE_FACTOR}`,
      fuseCoordination: 'I_B <= I_n <= I_z,design mit I_n aus STANDARD_FUSE_SIZES und I_n <= FUSE_MAP[A]',
    },
    referenceTables,
  };
}

export function buildBatterySolarConstantsDataset(buildId: string) {
  return {
    schemaVersion: DATA_SCHEMA_VERSION,
    buildId,
    site: SITE_NAME,
    source: siteUrl('/'),
    dataset: 'battery-solar-constants',
    disclaimer: PLANNING_AID_DISCLAIMER,
    modelLimits: [
      'Keine Alterungs-, Temperatur- oder Zyklenmodellierung für Batterien (über optionalen Reservezuschlag 0–50 % abzubilden).',
      'Peukert-Exponenten sind chemiespezifische Faustwerte; Hersteller-Datenblätter haben Vorrang.',
      'Der Peukert-Faktor ist nach oben auf 1,0 gedeckelt (kleine Lasten erhöhen die Nennkapazität im Modell nicht).',
      `Solarertrag basiert auf statischen 12-Monats-Flachdachkurven (0° Dachneigung) für fünf europäische Reiseregionen (Referenz Mitteleuropa Juni: ${REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY} kWh/(kWp·Tag), Dezember: 0,63 kWh/(kWp·Tag) = 15 %); lokale Neigung, Azimut und Verschattung werden nicht einzeln gemessen und über optionalen manuellen yieldKwhPerKwpDay oder deratePercent abgebildet.`,
    ],
    constants: {
      VDE_BATTERY_DOD: { ...VDE_BATTERY_DOD },
      PEUKERT_EXPONENT: { ...PEUKERT_EXPONENT },
      VDE_CHARGE_DERATING_FACTOR,
      VDE_SOLAR_VMP_VOLTAGE: Number(VDE_SOLAR_VMP_VOLTAGE),
      DEFAULT_SYSTEM_VOLTAGE: Number(DEFAULT_SYSTEM_VOLTAGE),
      DEFAULT_MPPT_EFFICIENCY,
      DEFAULT_YIELD_KWH_PER_KWP_DAY,
      SOLAR_REGIONS: SOLAR_REGIONS.map((region) => ({
        ...region,
        monthlyYieldKwhPerKwpDay: [...region.monthlyYieldKwhPerKwpDay],
      })),
      SOLAR_REGION_IDS: [...SOLAR_REGION_IDS],
      DEFAULT_SOLAR_REGION_ID,
      DEFAULT_SUMMER_MONTH,
      DEFAULT_WINTER_MONTH,
      REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY,
      DEFAULT_CHARGE_WINDOW_HOURS,
      BATTERY_CHEMISTRIES: [...BATTERY_CHEMISTRIES],
      KWP_REFERENCE_WATTS,
      VDE_INVERTER_EFFICIENCY: Number(VDE_INVERTER_EFFICIENCY),
      VDE_DISCHARGE_VOLTAGE_FACTOR: Number(VDE_DISCHARGE_VOLTAGE_FACTOR),
      LOAD_CATEGORY_SURGE_MULTIPLIERS: { ...LOAD_CATEGORY_SURGE_MULTIPLIERS },
      LOAD_CATEGORY_LABELS: { ...LOAD_CATEGORY_LABELS },
    },
    formulas: {
      batteryRequiredNominalAh:
        'C_erf = (dailyEnergyWh * autonomyDays) / (systemVoltageV * VDE_BATTERY_DOD[chemistry])',
      batteryPeukertFactor: 'f_P = min(1, ((C_20 / 20) / I_ref)^(PEUKERT_EXPONENT[chemistry] - 1))',
      batteryChargeCurrentA: `I_lade = (dailyEnergyWh / (systemVoltageV * chargeWindowHours)) * ${VDE_CHARGE_DERATING_FACTOR}`,
      solarEffectiveYieldKwhPerKwpDay: `E_eff = (yieldKwhPerKwpDay ?? SOLAR_REGIONS[region].monthlyYieldKwhPerKwpDay[(month ?? (winterDesign ? ${DEFAULT_WINTER_MONTH} : ${DEFAULT_SUMMER_MONTH})) - 1]) * (1 - deratePercent / 100)`,
      solarSeasonFactor: `f_saison = baseYieldKwhPerKwpDay / ${REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY}`,
      solarRequiredPeakWatts: `P_erf = (dailyEnergyWh / (E_eff * 1000 * ${DEFAULT_MPPT_EFFICIENCY})) * ${KWP_REFERENCE_WATTS} * ${VDE_CHARGE_DERATING_FACTOR}`,
      solarEffectiveMppVoltageV: `U_mpp = ${VDE_SOLAR_VMP_VOLTAGE} * (systemVoltageV / 12)`,
      solarEffectiveChargeVoltageV: `U_bat = ${Number(DEFAULT_SYSTEM_VOLTAGE)} * (systemVoltageV / 12)`,
      solarExpectedChargeCurrentA: `I_bat = (recommendedPeakWatts * ${DEFAULT_MPPT_EFFICIENCY}) / U_bat`,
      inverterDcInputAmps: `I_dc = continuousWatts / (systemVoltageV * ${VDE_DISCHARGE_VOLTAGE_FACTOR} * ${VDE_INVERTER_EFFICIENCY})`,
    },
  };
}

export function buildHeaterCatalogDataset(buildId: string) {
  return {
    schemaVersion: DATA_SCHEMA_VERSION,
    buildId,
    site: SITE_NAME,
    source: siteUrl('/'),
    dataset: 'heater-catalog',
    disclaimer: PLANNING_AID_DISCLAIMER,
    modelLimits: [
      'U-Werte und Wärmeleitfähigkeit (Armaflex) sind Faustwerte für Camper-Ausbauten ohne separaten Wärmebrückenzuschlag.',
      'Der Luftwechsel hängt im Modell an Grundlüftung und Fensterfläche; reale Undichtigkeiten werden nicht einzeln gemessen.',
      `quickHeat addiert pauschal +${Math.round((HEIZLAST_CONSTANTS.AUFHEIZZUSCHLAG - 1) * 100)} % Aufheizzuschlag (Faktor ${HEIZLAST_CONSTANTS.AUFHEIZZUSCHLAG}).`,
      'Bei ΔT <= 0 wird kein Heizbedarf ausgewiesen (no-heating-demand).',
    ],
    REFERENZ_AUSSENTEMPERATUR_C,
    thermodynamicConstants: { ...HEIZLAST_CONSTANTS },
    inputBounds: {
      tempInsideC: { ...HEIZUNG_BOUNDS.tempInsideC },
      tempOutsideC: { ...HEIZUNG_BOUNDS.tempOutsideC },
      windowAreaM2: { ...HEIZUNG_BOUNDS.windowAreaM2 },
      insulationCoveragePercent: { ...HEIZUNG_BOUNDS.insulationCoveragePercent },
    },
    formulas: {
      envelopeAreaM2: 'A = 2 * (l * h + w * h + l * w)',
      interiorVolumeM3: 'V = l * w * h',
      insulatedAreaM2: 'A_iso = (A - A_fenster) * (coveragePercent / 100)',
      blankAreaM2: 'A_blank = (A - A_fenster) * (1 - coveragePercent / 100)',
      uInsulatedWPerM2K: `U_iso = 1 / (${HEIZLAST_CONSTANTS.R_OBERFLAECHEN} + (d_mm / 1000) / ${HEIZLAST_CONSTANTS.K_ARMAFLEX})`,
      transmissionLossW: `Q_trans = (${HEIZLAST_CONSTANTS.U_FENSTER} * A_fenster + U_iso * A_iso + ${HEIZLAST_CONSTANTS.U_BLANK} * A_blank) * (T_innen - T_aussen)`,
      airChangeRatePerH: `n = ${HEIZLAST_CONSTANTS.LUFTWECHSEL_BASIS} + min(${HEIZLAST_CONSTANTS.LUFTWECHSEL_ZUSATZ_MAX}, A_fenster * ${HEIZLAST_CONSTANTS.LUFTWECHSEL_PRO_FENSTER})`,
      ventilationLossW: `Q_luft = ${HEIZLAST_CONSTANTS.LUFTWAERME_KAPAZIT} * V * n * (T_innen - T_aussen)`,
      totalHeatLoadW: `Q_total = (Q_trans + Q_luft) * (quickHeat ? ${HEIZLAST_CONSTANTS.AUFHEIZZUSCHLAG} : 1)`,
    },
    defaultHeaterId: DEFAULT_HEATER.id,
    heaters: HEATER_CATALOG.map((heater) => ({ ...heater })),
    defaultVehicleTemplateId: DEFAULT_VEHICLE_TEMPLATE.id,
    vehicleTemplates: vehicleTemplates.map((template) => ({ ...template })),
  };
}

export function buildLadeboosterCatalogDataset(buildId: string) {
  return {
    schemaVersion: DATA_SCHEMA_VERSION,
    buildId,
    site: SITE_NAME,
    source: siteUrl('/'),
    dataset: 'ladebooster-catalog',
    disclaimer: PLANNING_AID_DISCLAIMER,
    modelLimits: [
      `Beobachtete Straßenpreise sind redaktionelle Momentaufnahmen (Stand ${PREISSTAND}, inkl. MwSt.) und keine Live-Preise oder Kaufangebote.`,
      `Preisbeobachtungen gelten nach ${PREIS_MAX_ALTER_TAGE} Tagen als veraltet.`,
      'Nicht belegte Herstellerangaben sind bewusst als null gespeichert und werden nicht geschätzt.',
      'Der Gerätevergleich ersetzt keine Prüfung von Lichtmaschinenleistung, D+-Signal, BMS-Grenzen und Leitungsquerschnitt am konkreten Fahrzeug.',
    ],
    pagePath: '/camper-elektrik/ladebooster/',
    pageUrl: siteUrl('/camper-elektrik/ladebooster/'),
    PREISSTAND,
    PREIS_MAX_ALTER_TAGE,
    KLASSEN: KLASSEN.map((klasse) => ({ ...klasse })),
    ATTRIBUTE: ATTRIBUTE.map((attribut) => ({ ...attribut })),
    EINSATZFAELLE: EINSATZFAELLE.map((einsatzfall) => ({ ...einsatzfall })),
    GERAETE: GERAETE.map((geraet) => ({
      ...geraet,
      specs: { ...geraet.specs },
      links: geraet.links.map((link) => ({ ...link })),
    })),
  };
}

function summarizeNodeData(data: Record<string, unknown> | undefined) {
  const summary: Record<string, string | number | boolean> = {};
  if (!data) return summary;

  const keys = [
    'label',
    'designator',
    'role',
    'presetId',
    'capacity',
    'capacityWh',
    'chemistry',
    'voltage',
    'nominalVoltage',
    'watts',
    'amps',
    'alternatorAmps',
    'rating',
    'fused',
    'fuseSlots',
    'branchFuseRating',
    'fuseType',
    'fuseBreakingCapacity',
    'fuseMaxVoltageV',
    'i2A',
    'hours',
    'hoursPerDay',
    'vmp',
    'voc',
    'isc',
    'maxCurrent',
    'maxDcInAmps',
    'maxDcOutAmps',
    'efficiency',
    'controlSignal',
    'loadCategory',
    'loadClass',
    'unswitched',
    'acSourceId',
    'internalResistance',
    'hasInternalBms',
    'bmsContinuousDischarge',
    'maxPvVoltage',
    'maxPvIsc',
    'continuousPower',
    'surgePower',
    'idleWatts',
    'hasRcd',
    'rcdType',
    'rcdProofNoSmoothDc',
    'neutralEarthBond',
    'systemForm',
    'prospectiveIkA',
    'chargerAmps',
    'chargerEfficiency',
    'hasTransferSwitch',
    'interlocked',
    'transferSwitchAmps',
    'acInputLimitAmps',
    'eblModel',
    'manufacturer',
    'model',
    'hasInternalTrennrelais',
    'trennrelaisMode',
    'trennrelaisDisabled',
    'hasInternalShunt',
    'shuntRouting',
  ] as const;

  for (const key of keys) {
    const value = data[key];
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      summary[key] = value;
    }
  }
  return summary;
}

export function buildTemplatesDataset(buildId: string) {
  const templates = PLANNER_TEMPLATES.map((meta) => {
    const graph = TEMPLATES_DICT[meta.id];
    if (!graph) {
      throw new Error(`Vorlage "${meta.id}" aus PLANNER_TEMPLATES fehlt in TEMPLATES_DICT.`);
    }

    const nodes = graph.nodes.map((node) => {
      const data = node.data as Record<string, unknown> | undefined;
      return {
        id: node.id,
        type: node.type ?? 'unknown',
        ...summarizeNodeData(data),
      };
    });

    const edges = graph.edges.map((edge) => {
      const edgeSummary: {
        id: string;
        source: string;
        sourceHandle?: string;
        target: string;
        targetHandle?: string;
        lengthM?: number;
        crossSectionMm2?: number;
        fuseSizeA?: number;
        fuseType?: string;
        fuseBreakingCapacity?: number;
        fuseMaxVoltageV?: number;
        i2A?: number;
        edgeDomain?: string;
        acProtection?: Record<string, unknown>;
      } = {
        id: edge.id,
        source: edge.source,
        target: edge.target,
      };
      if (typeof edge.sourceHandle === 'string' && edge.sourceHandle.length > 0) {
        edgeSummary.sourceHandle = edge.sourceHandle;
      }
      if (typeof edge.targetHandle === 'string' && edge.targetHandle.length > 0) {
        edgeSummary.targetHandle = edge.targetHandle;
      }
      if (typeof edge.data?.length === 'number') {
        edgeSummary.lengthM = edge.data.length;
      }
      if (typeof edge.data?.crossSection === 'number') {
        edgeSummary.crossSectionMm2 = edge.data.crossSection;
      }
      if (typeof edge.data?.fuseSize === 'number') {
        edgeSummary.fuseSizeA = edge.data.fuseSize;
      }
      if (typeof edge.data?.fuseType === 'string' && edge.data.fuseType.length > 0) {
        edgeSummary.fuseType = edge.data.fuseType;
      }
      if (
        typeof edge.data?.fuseBreakingCapacity === 'number' &&
        Number.isFinite(edge.data.fuseBreakingCapacity) &&
        edge.data.fuseBreakingCapacity > 0
      ) {
        edgeSummary.fuseBreakingCapacity = edge.data.fuseBreakingCapacity;
      }
      if (
        typeof edge.data?.fuseMaxVoltageV === 'number' &&
        Number.isFinite(edge.data.fuseMaxVoltageV) &&
        edge.data.fuseMaxVoltageV > 0
      ) {
        edgeSummary.fuseMaxVoltageV = edge.data.fuseMaxVoltageV;
      }
      if (typeof edge.data?.i2A === 'number') {
        edgeSummary.i2A = edge.data.i2A;
      }
      if (typeof edge.data?.edgeDomain === 'string' && edge.data.edgeDomain.length > 0) {
        edgeSummary.edgeDomain = edge.data.edgeDomain;
      }
      if (edge.data?.acProtection && typeof edge.data.acProtection === 'object') {
        edgeSummary.acProtection = { ...(edge.data.acProtection as Record<string, unknown>) };
      }
      return edgeSummary;
    });

    return {
      id: meta.id,
      label: meta.label,
      description: meta.description,
      aliases: [...meta.aliases],
      href: meta.href,
      url: siteUrl(meta.href),
      canonicalUrl: `${SITE_ORIGIN}${meta.href}`,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      nodes,
      edges,
    };
  });

  return {
    schemaVersion: DATA_SCHEMA_VERSION,
    buildId,
    site: SITE_NAME,
    source: siteUrl('/'),
    dataset: 'templates',
    disclaimer: PLANNING_AID_DISCLAIMER,
    modelLimits: [
      'Vorlagen enthalten plausible Startwerte (Nutzungsdauer, Arbeitspunkte, Sicherungen) als Ausgangspunkt, keine Gerätedatenblätter.',
      'Jeder reale Ausbau muss auf konkrete Bauteildatenblätter, Leitungslängen und Umgebungseinflüsse angepasst werden.',
      '230-V-Bestandteile (z. B. Landstrom, FI/LS, Wechselrichter) ersetzen keine Prüfung durch eine Elektrofachkraft.',
    ],
    starterTemplateId: STARTER_TEMPLATE_ID,
    templates,
  };
}

const VERIFICATION_PASS_ORDER: readonly PassNumber[] = [1, 2, 3, 4, 5];

function summarizeVerificationRules() {
  const byPass: Record<string, number> = {};
  for (const pass of VERIFICATION_PASS_ORDER) {
    byPass[String(pass)] = 0;
  }

  const byGroup: Record<string, number> = {};
  const bySeverity: Record<VerificationSeverity, number> = {
    CRITICAL_SAFETY: 0,
    CODE_VIOLATION: 0,
    EFFICIENCY_WARNING: 0,
  };
  const byProvenance: Record<Provenance, number> = {
    VERIFIED_NORM: 0,
    VERIFIED_DATASHEET: 0,
    MODEL_ASSUMPTION: 0,
    UNVERIFIED: 0,
    DERIVED: 0,
  };

  for (const rule of RULE_MATRIX) {
    const passKey = String(rule.pass);
    byPass[passKey] = (byPass[passKey] ?? 0) + 1;

    const group = rule.id.split('-')[0] ?? rule.id;
    byGroup[group] = (byGroup[group] ?? 0) + 1;

    bySeverity[rule.severity] += 1;
    byProvenance[rule.provenance] += 1;
  }

  const passes = VERIFICATION_PASS_ORDER.map((pass) => ({
    pass,
    name: VERIFICATION_PASS_NAMES[pass],
    ruleCount: byPass[String(pass)] ?? 0,
  }));

  return {
    totalRules: RULE_MATRIX.length,
    passes,
    summary: {
      totalRules: RULE_MATRIX.length,
      byPass,
      byGroup,
      bySeverity,
      byProvenance,
    },
  };
}

export function buildVerificationRulesDataset(buildId: string) {
  const { passes, summary } = summarizeVerificationRules();
  const rules = RULE_MATRIX.map((rule) => ({
    id: rule.id,
    pass: rule.pass,
    title: rule.title,
    requirement: rule.requirement,
    standard: rule.standard,
    clause: rule.clause,
    provenance: rule.provenance,
    testProvenance: rule.testProvenance,
    formalTest: rule.formalTest,
    abortCriterion: rule.abortCriterion,
    severity: rule.severity,
    defaultKind: rule.defaultKind,
    profile: rule.profile,
    contexts: [...rule.contexts],
    ...(rule.limitation !== undefined ? { limitation: rule.limitation } : {}),
  }));

  return {
    schemaVersion: DATA_SCHEMA_VERSION,
    buildId,
    site: SITE_NAME,
    source: siteUrl('/'),
    dataset: 'verification-rules',
    disclaimer: PLANNING_AID_DISCLAIMER,
    modelLimits: [
      'Das Verifikationsmodell ist einleiterig: L/N/PE bzw. Plus/Minus sind als je eine Kante abgebildet; Aussagen zu einzelnen Leitern stützen sich auf deklarierte Felder.',
      'Klauselnummern (`clause`) stehen nur dort, wo sie im Repository belegt sind; unbelegte Abschnitte bleiben bewusst `null` und werden nie erfunden.',
      'Regeln mit `provenance: "MODEL_ASSUMPTION"` oder `"UNVERIFIED"` stellen dokumentierte Planer-Annahmen bzw. offene Prüfpunkte dar, keine Normzitate.',
      'Die 230-V-Prüfung und Abnahme nach DIN VDE 0100-721 dürfen ausschließlich durch eine Elektrofachkraft erfolgen.',
    ],
    summary,
    passes,
    enums: {
      severities: [...SEVERITY_ORDER],
      findingKinds: [...FINDING_KINDS],
      provenances: [...PROVENANCES],
      profiles: [...VERIFICATION_PROFILES],
      contexts: [...INSTALLATION_CONTEXTS],
    },
    rules,
  };
}

export function buildHardwarePresetsDataset(buildId: string) {
  const byMode: Record<string, number> = {};
  const byManufacturer: Record<string, number> = {};
  const byNodeType: Record<string, number> = {};

  const presets = HARDWARE_PRESETS.map((preset) => {
    byMode[preset.mode] = (byMode[preset.mode] ?? 0) + 1;
    byManufacturer[preset.manufacturer] = (byManufacturer[preset.manufacturer] ?? 0) + 1;
    byNodeType[preset.type] = (byNodeType[preset.type] ?? 0) + 1;

    return {
      id: preset.id,
      type: preset.type,
      mode: preset.mode,
      label: preset.label,
      manufacturer: preset.manufacturer,
      model: preset.model,
      category: preset.category,
      description: preset.description,
      specsSummary: preset.specsSummary,
      supportedVoltages: preset.supportedVoltages ? [...preset.supportedVoltages] : null,
      data: { ...preset.data },
    };
  });

  return {
    schemaVersion: DATA_SCHEMA_VERSION,
    buildId,
    site: SITE_NAME,
    source: siteUrl('/'),
    dataset: 'hardware-presets',
    disclaimer: PLANNING_AID_DISCLAIMER,
    modelLimits: [
      'Hardware-Presets sind kuratierte Startkonfigurationen aus den Hersteller-Datenblättern und ersetzen nicht das aktuelle Original-Datenblatt des verbauten Geräts.',
      'Alle Presets bilden auf die kanonischen Planer-Knotentypen ab; VDE-, AutoWire- und Schutzprüfungen laufen auf denselben konservativen Regeln wie für manuell konfigurierte Bauteile.',
      '230-V-Wechselrichter und Kombi-Geräte erfordern zwingend eine fachgerechte Schutzbeschaltung (FI/LS, Schutzleiter) und Erstprüfung durch eine Elektrofachkraft.',
    ],
    pagePath: '/planer/',
    pageUrl: siteUrl('/planer/'),
    summary: {
      totalCount: presets.length,
      byMode,
      byManufacturer,
      byNodeType,
    },
    presets,
  };
}

const WATER_PRESSURE_FLOW_SAMPLES_LPM = [7, 10, 11.3, 15, 18] as const;
const WATER_SYNC_FALLBACK_SYSTEM_VOLTAGE_V = 12.8;

export function buildWaterRulesDataset(buildId: string) {
  const bySeverity: Record<WaterFindingSeverity, number> = {
    critical: 0,
    warning: 0,
    info: 0,
  };
  const byCategory: Record<WaterRuleCategory, number> = {
    safety: 0,
    topology: 0,
    estimation: 0,
  };

  for (const rule of WATER_RULE_MATRIX) {
    bySeverity[rule.severity] += 1;
    byCategory[rule.category] += 1;
  }

  return {
    schemaVersion: DATA_SCHEMA_VERSION,
    buildId,
    site: SITE_NAME,
    source: siteUrl('/'),
    dataset: 'water-rules',
    disclaimer: PLANNING_AID_DISCLAIMER,
    modelLimits: [
      'Die Hydraulikprüfung bewertet Topologie, Tankverhältnis, Rohrdurchmesser, Boiler-Druckgrenzen, Warmwassertrennung, Frostschutz und Energiebilanz-Duplikate deterministisch auf Basis der eingetragenen Bauteilwerte.',
      'Regel M (keine stillen Defaults): Fehlende Tankvolumen, Fördermengen, Abschaltdrücke, Boiler-Maximaldrücke oder Rohr-Innendurchmesser werden explizit als offene Prüflücken gemeldet.',
      'Druckangaben, Sicherheitsventile und Temperaturbeständigkeiten müssen immer aus den Original-Datenblättern von Pumpe, Boiler und Leitungen übernommen werden.',
    ],
    pagePath: '/planer/',
    pageUrl: siteUrl('/planer/'),
    summary: {
      totalRules: WATER_RULE_MATRIX.length,
      bySeverity,
      byCategory,
    },
    constants: {
      WATER_PIPE_TYPES: [...WATER_PIPE_TYPES],
      WATER_PIPE_TYPE_LABELS: { ...WATER_PIPE_TYPE_LABELS },
      WATER_PIPE_INNER_DIAMETERS: [...WATER_PIPE_INNER_DIAMETERS],
      BOILER_HEAT_SOURCES: [...BOILER_HEAT_SOURCES],
      BOILER_HEAT_SOURCE_LABELS: { ...BOILER_HEAT_SOURCE_LABELS },
      MIN_GRAY_TO_FRESH_RATIO,
      MIN_GRAY_DRAIN_DIAMETER_MM,
      MAX_PRESSURE_PIPE_VELOCITY_MPS,
      VDE_INVERTER_EFFICIENCY,
    },
    pressurePipeSizing: {
      formula: 'v = Q / A <= MAX_PRESSURE_PIPE_VELOCITY_MPS',
      maxVelocityMps: MAX_PRESSURE_PIPE_VELOCITY_MPS,
      thresholds: WATER_PRESSURE_DIAMETER_THRESHOLDS.map((entry) => ({ ...entry })),
      sampleRecommendations: WATER_PRESSURE_FLOW_SAMPLES_LPM.map((flowRateLpm) => ({
        flowRateLpm,
        minInnerDiameterMm: recommendedPressureDiameterMm(flowRateLpm),
      })),
    },
    energyBalanceSync: {
      fallbackSystemVoltageV: WATER_SYNC_FALLBACK_SYSTEM_VOLTAGE_V,
      inverterEfficiency: VDE_INVERTER_EFFICIENCY,
      formulas: {
        hours: 'min(24, dailyDutyMinutes / 60)',
        pump: '(watts / systemVoltage) * hours',
        boilerElectric12v: '(watts / systemVoltage) * hours',
        boilerElectric230v: '((watts / systemVoltage) * hours) / VDE_INVERTER_EFFICIENCY',
        boilerNonElectric:
          '0 (gas, diesel, engine_coolant, combo werden nicht als direkte elektrische Last addiert)',
      },
    },
    enums: {
      severities: [...WATER_RULE_SEVERITIES],
      categories: [...WATER_RULE_CATEGORIES],
    },
    rules: WATER_RULE_MATRIX.map((rule) => ({
      id: rule.id,
      title: rule.title,
      severity: rule.severity,
      severities: [...rule.severities],
      category: rule.category,
      categories: [...rule.categories],
      requirement: rule.requirement,
      threshold: rule.threshold,
      remedy: rule.remedy,
      ...(rule.unverifiedOnMissingInput !== undefined
        ? { unverifiedOnMissingInput: rule.unverifiedOnMissingInput }
        : {}),
    })),
  };
}

export function buildEblRetrofitCatalogDataset(buildId: string) {
  const manufacturers = [...new Set(EBL_MODELS.map((model) => model.manufacturer))].sort();
  const modelsWithInternalTrennrelais = EBL_MODELS.filter((model) => model.hasInternalTrennrelais).length;
  const modelsWithInternalShunt = EBL_MODELS.filter((model) => model.hasInternalShunt).length;

  return {
    schemaVersion: DATA_SCHEMA_VERSION,
    buildId,
    site: SITE_NAME,
    source: siteUrl('/'),
    dataset: 'ebl-retrofit-catalog',
    disclaimer: PLANNING_AID_DISCLAIMER,
    modelLimits: [
      'Physische Steckverbinder-Pinouts, Klemmenbelegungen und Brücken (z. B. zur Trennrelais-Deaktivierung) werden nicht erfunden; maßgeblich ist stets das jeweilige Herstellerhandbuch (Schaudt/Lippert, CBE, Nordelettronica).',
      'Die angegebenen OEM-Ladeströme (chargerAmps) beziehen sich auf die serienmäßigen EBL-/Begleit-Ladegeräte; die Eignung der Ladekennlinie für LiFePO4 muss laut Herstellerhandbuch geprüft werden.',
      'Ein aktives internes EBL-Trennrelais parallel zu einem DC-DC-Ladebooster erzeugt eine Rückstrom-Parallelschleife (Prüfregel TOPO-007-ebl-trennrelais-loop).',
      '230-V-Landstromanschlüsse, Wechselrichter und Netzvorrangschaltungen (NVS) erfordern zwingend eine Prüfung durch eine Elektrofachkraft nach DIN VDE 0100-721.',
    ],
    pagePath: '/camper-elektrik/ebl-integration/',
    pageUrl: siteUrl('/camper-elektrik/ebl-integration/'),
    plannerTemplateId: 'ebl-retrofit',
    plannerTemplateUrl: siteUrl('/planer/?template=ebl-retrofit'),
    oemManualDisclaimer:
      'Physische Steckverbinder-Pinouts und Brücken (z. B. Trennrelais-Deaktivierung oder Shunt-Umgehung) werden nicht erfunden; für jeden Umbau gilt ausschließlich das Original-Herstellerhandbuch des verbauten Elektroblocks.',
    summary: {
      totalModels: EBL_MODELS.length,
      manufacturers,
      modelsWithInternalTrennrelais,
      modelsWithInternalShunt,
    },
    models: EBL_MODELS.map((model) => ({ ...model })),
    options: {
      EBL_CAPACITY_OPTIONS: [...EBL_CAPACITY_OPTIONS],
      EBL_BOOSTER_OPTIONS: [...EBL_BOOSTER_OPTIONS],
      EBL_SOLAR_OPTIONS: [...EBL_SOLAR_OPTIONS],
      EBL_INVERTER_OPTIONS: [...EBL_INVERTER_OPTIONS],
      trennrelaisModes: [...EBL_TRENNRELAIS_MODES],
      shuntModes: [...EBL_SHUNT_ROUTINGS],
    },
    defaultConfig: { ...DEFAULT_EBL_RETROFIT_CONFIG },
  };
}

export function buildAllDatasets(buildId: string): Record<DataFileName, unknown> {
  return {
    'capabilities.json': buildCapabilitiesDataset(buildId),
    'cable-sizing-tables.json': buildCableSizingTablesDataset(buildId),
    'battery-solar-constants.json': buildBatterySolarConstantsDataset(buildId),
    'heater-catalog.json': buildHeaterCatalogDataset(buildId),
    'ladebooster-catalog.json': buildLadeboosterCatalogDataset(buildId),
    'templates.json': buildTemplatesDataset(buildId),
    'verification-rules.json': buildVerificationRulesDataset(buildId),
    'hardware-presets.json': buildHardwarePresetsDataset(buildId),
    'water-rules.json': buildWaterRulesDataset(buildId),
    'ebl-retrofit-catalog.json': buildEblRetrofitCatalogDataset(buildId),
  };
}

/**
 * Normalisiert beliebige JSON-Werte (stabile Schlüsselreihenfolge) für
 * deterministische Drift-Vergleiche.
 */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Prüft alle exportierten JSON-Datensätze unter `<outDir>/data/` sowie die
 * Verlinkung in `<outDir>/llms.txt` und `<outDir>/llms-full.txt` gegen die
 * Live-Werte aus `lib/`.
 */
export function validateExportedDatasets(
  outDir: string,
  options?: { llmsTxtContent?: string; llmsFullTxtContent?: string }
): Finding[] {
  const findings: Finding[] = [];
  const dataDir = join(outDir, 'data');

  const parsedFiles = new Map<DataFileName, Record<string, unknown>>();
  let detectedBuildId: string | null = null;

  for (const fileName of DATA_FILE_NAMES) {
    const filePath = join(dataDir, fileName);
    if (!existsSync(filePath)) {
      findings.push({
        severity: 'fehler',
        file: filePath,
        rule: 'data-datei-fehlt',
        message: `Referenzdatensatz /data/${fileName} fehlt im Export.`,
      });
      continue;
    }

    const raw = readFileSync(filePath, 'utf8');
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      findings.push({
        severity: 'fehler',
        file: filePath,
        rule: 'data-json-ungueltig',
        message: `Referenzdatensatz /data/${fileName} ist kein gültiges JSON: ${error instanceof Error ? error.message : String(error)}`,
      });
      continue;
    }

    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      findings.push({
        severity: 'fehler',
        file: filePath,
        rule: 'data-schema-ungueltig',
        message: `Referenzdatensatz /data/${fileName} muss ein JSON-Objekt sein.`,
      });
      continue;
    }

    const record = parsed as Record<string, unknown>;
    if (record.schemaVersion !== DATA_SCHEMA_VERSION) {
      findings.push({
        severity: 'fehler',
        file: filePath,
        rule: 'data-schema-version',
        message: `Erwartete schemaVersion "${DATA_SCHEMA_VERSION}", fand ${JSON.stringify(record.schemaVersion)}.`,
      });
    }

    if (typeof record.buildId !== 'string' || record.buildId.trim().length === 0) {
      findings.push({
        severity: 'fehler',
        file: filePath,
        rule: 'data-build-id',
        message: `buildId fehlt oder ist leer in /data/${fileName}.`,
      });
    } else if (detectedBuildId === null) {
      detectedBuildId = record.buildId;
    } else if (record.buildId !== detectedBuildId) {
      findings.push({
        severity: 'fehler',
        file: filePath,
        rule: 'data-build-id-drift',
        message: `buildId "${record.buildId}" weicht von "${detectedBuildId}" ab.`,
      });
    }

    if (record.disclaimer !== PLANNING_AID_DISCLAIMER) {
      findings.push({
        severity: 'fehler',
        file: filePath,
        rule: 'data-disclaimer',
        message: `Sicherheitshinweis (disclaimer) fehlt oder weicht von llms.txt ab.`,
      });
    }

    if (!Array.isArray(record.modelLimits) || record.modelLimits.length === 0) {
      findings.push({
        severity: 'fehler',
        file: filePath,
        rule: 'data-model-limits',
        message: `modelLimits muss ein nicht-leeres Array sein.`,
      });
    }

    const nonTrailingUrls = findNonTrailingSlashSiteUrls(raw);
    if (nonTrailingUrls.length > 0) {
      findings.push({
        severity: 'fehler',
        file: filePath,
        rule: 'data-trailing-slash',
        message: `Seiten-URL(s) ohne Trailing Slash in /data/${fileName}: ${nonTrailingUrls.join(', ')}`,
      });
    }

    parsedFiles.set(fileName, record);
  }

  if (detectedBuildId !== null) {
    const expectedDatasets = buildAllDatasets(detectedBuildId);
    for (const [fileName, parsed] of parsedFiles) {
      const expected = JSON.parse(JSON.stringify(expectedDatasets[fileName])) as unknown;
      if (canonicalJson(parsed) !== canonicalJson(expected)) {
        findings.push({
          severity: 'fehler',
          file: join(dataDir, fileName),
          rule: 'data-drift',
          message: `Referenzdatensatz /data/${fileName} weicht von den aktuellen Exporten in lib/ ab. Bitte neu generieren (npm run data:generate).`,
        });
      }
    }
  }

  const llmsChecks: readonly {
    label: string;
    file: string;
    content: string | null;
    missingFileRule: string;
    missingLinkRule: string;
  }[] = [
    {
      label: 'llms.txt',
      file: join(outDir, 'llms.txt'),
      content:
        options?.llmsTxtContent ??
        (existsSync(join(outDir, 'llms.txt')) ? readFileSync(join(outDir, 'llms.txt'), 'utf8') : null),
      missingFileRule: 'llms-txt-fehlt',
      missingLinkRule: 'llms-data-link-fehlt',
    },
    {
      label: 'llms-full.txt',
      file: join(outDir, 'llms-full.txt'),
      content:
        options?.llmsFullTxtContent ??
        (existsSync(join(outDir, 'llms-full.txt'))
          ? readFileSync(join(outDir, 'llms-full.txt'), 'utf8')
          : null),
      missingFileRule: 'llms-full-txt-fehlt',
      missingLinkRule: 'llms-full-data-link-fehlt',
    },
  ];

  for (const check of llmsChecks) {
    if (check.content === null) {
      findings.push({
        severity: 'fehler',
        file: check.file,
        rule: check.missingFileRule,
        message: `${check.label} fehlt im Export.`,
      });
    } else {
      for (const fileName of DATA_FILE_NAMES) {
        const expectedUrl = siteUrl(`/data/${fileName}`);
        if (!check.content.includes(expectedUrl)) {
          findings.push({
            severity: 'fehler',
            file: check.file,
            rule: check.missingLinkRule,
            message: `${check.label} verlinkt nicht auf ${expectedUrl}.`,
          });
        }
      }
    }
  }

  // Parität der kanonischen Planer-Vorlagen-IDs zwischen lib/seo/toolDeepLinks.ts
  // und components/planner/templates.ts (verhindert Drift ohne ADR-0008 zu verletzen).
  const livePlannerTemplateIds = PLANNER_TEMPLATES.map((template) => template.id);
  if (
    CANONICAL_PLANNER_TEMPLATE_IDS.length !== livePlannerTemplateIds.length ||
    CANONICAL_PLANNER_TEMPLATE_IDS.some((id, index) => id !== livePlannerTemplateIds[index])
  ) {
    findings.push({
      severity: 'fehler',
      file: join(dataDir, 'templates.json'),
      rule: 'deep-link-vorlagen-drift',
      message: `CANONICAL_PLANNER_TEMPLATE_IDS (${CANONICAL_PLANNER_TEMPLATE_IDS.join(', ')}) weicht von PLANNER_TEMPLATES (${livePlannerTemplateIds.join(', ')}) ab.`,
    });
  }
  if (EXAMPLE_PLANNER_TEMPLATE_ID !== STARTER_TEMPLATE_ID) {
    findings.push({
      severity: 'fehler',
      file: join(dataDir, 'templates.json'),
      rule: 'deep-link-vorlagen-drift',
      message: `EXAMPLE_PLANNER_TEMPLATE_ID ("${EXAMPLE_PLANNER_TEMPLATE_ID}") weicht von STARTER_TEMPLATE_ID ("${STARTER_TEMPLATE_ID}") ab.`,
    });
  }

  // Parität der 8 Werkzeug-Deep-Links in capabilities.json und llms.txt sowie
  // Gültigkeit der Beispiel-Parameter gegen die Laufzeit-Listen.
  const validVehicleIds = new Set(vehicleTemplates.map((template) => template.id));
  const validPlannerTemplateIds = new Set(livePlannerTemplateIds);
  const capabilitiesRecord = parsedFiles.get('capabilities.json');
  const capabilitiesFile = join(dataDir, 'capabilities.json');
  const capabilityEntries = new Map<string, Record<string, unknown>>();
  if (capabilitiesRecord) {
    const calculators = Array.isArray(capabilitiesRecord['calculators'])
      ? (capabilitiesRecord['calculators'] as unknown[])
      : [];
    const tools = Array.isArray(capabilitiesRecord['tools'])
      ? (capabilitiesRecord['tools'] as unknown[])
      : [];
    for (const item of [...calculators, ...tools]) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const record = item as Record<string, unknown>;
        if (typeof record['id'] === 'string') {
          capabilityEntries.set(record['id'], record);
        }
      }
    }
  }

  const llmsTxtContent = llmsChecks[0]?.content ?? null;
  const llmsTxtFile = llmsChecks[0]?.file ?? join(outDir, 'llms.txt');

  for (const spec of TOOL_DEEP_LINKS) {
    const expectedTemplate = toolDeepLinkTemplateUrl(spec);
    const expectedExample = toolDeepLinkExampleUrl(spec);

    // Beispiel-Query gegen reale Laufzeit-Werte prüfen
    const exampleParams = new URLSearchParams(spec.exampleQuery);
    if (spec.id === 'wiring-planner') {
      const templateParam = exampleParams.get('template');
      if (!templateParam || !validPlannerTemplateIds.has(templateParam)) {
        findings.push({
          severity: 'fehler',
          file: capabilitiesFile,
          rule: 'deep-link-beispiel-ungueltig',
          message: `Beispiel-Vorlage "${templateParam ?? ''}" für ${spec.id} existiert nicht in PLANNER_TEMPLATES.`,
        });
      }
    }
    if (spec.id === 'roof-planner' || spec.id === 'heat-load') {
      const vehicleParam = exampleParams.get('vehicle');
      if (!vehicleParam || !validVehicleIds.has(vehicleParam)) {
        findings.push({
          severity: 'fehler',
          file: capabilitiesFile,
          rule: 'deep-link-beispiel-ungueltig',
          message: `Beispiel-Fahrzeug "${vehicleParam ?? ''}" für ${spec.id} existiert nicht in vehicleTemplates.`,
        });
      }
    }

    if (capabilitiesRecord) {
      const entry = capabilityEntries.get(spec.id);
      const deepLink =
        entry &&
        entry['deepLink'] &&
        typeof entry['deepLink'] === 'object' &&
        !Array.isArray(entry['deepLink'])
          ? (entry['deepLink'] as Record<string, unknown>)
          : null;
      const queryParams = Array.isArray(deepLink?.['queryParams']) ? deepLink['queryParams'] : null;
      const paramsMatch =
        queryParams !== null &&
        queryParams.length === spec.queryParams.length &&
        spec.queryParams.every((param, index) => queryParams[index] === param);
      if (
        !deepLink ||
        deepLink['template'] !== expectedTemplate ||
        deepLink['exampleUrl'] !== expectedExample ||
        !paramsMatch
      ) {
        findings.push({
          severity: 'fehler',
          file: capabilitiesFile,
          rule: 'deep-link-capabilities-drift',
          message: `capabilities.json: deepLink für "${spec.id}" fehlt oder weicht von lib/seo/toolDeepLinks.ts ab.`,
        });
      }
    }

    if (llmsTxtContent !== null) {
      if (!llmsTxtContent.includes(expectedTemplate) || !llmsTxtContent.includes(expectedExample)) {
        findings.push({
          severity: 'fehler',
          file: llmsTxtFile,
          rule: 'llms-deep-link-fehlt',
          message: `llms.txt enthält nicht Template und Beispiel-URL für "${spec.id}" (${expectedTemplate}).`,
        });
      }
    }
  }

  return findings;
}
