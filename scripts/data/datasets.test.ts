import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { MAX_MODELED_DESIGN_CURRENT_A } from '../../lib/ampacityFormat';
import { performAutoWiring } from '../../lib/autoWire';
import { DEFAULT_CHARGE_WINDOW_HOURS } from '../../lib/batterySizing';
import { MAX_STANDARD_CROSS_SECTION_MM2, SYSTEM_VOLTAGES, sizeCable } from '../../lib/cableSizing';
import {
  analyzeConduitAssignments,
  countDistinctConduitCircuits,
  estimateConduitLength,
} from '../../lib/conduitAssignments';
import { evaluateConnection } from '../../lib/connectionRules';
import { CUSTOM_PRESET_NODE_TYPES, createCustomPreset } from '../../lib/domain/customPresets';
import { FUSED_BUSBAR_SLOTS, readFusedBusbarSlots } from '../../lib/domain/fusedBusbar';
import {
  HARDWARE_PRESET_MANUFACTURERS,
  HARDWARE_PRESET_MANUFACTURER_ALIASES,
  HARDWARE_PRESET_NODE_TYPES,
  HARDWARE_PRESET_NODE_TYPE_LABELS,
} from '../../lib/domain/hardwarePresetMetadata';
import {
  DEFAULT_EBL_RETROFIT_CONFIG,
  EBL_BOOSTER_OPTIONS,
  EBL_CAPACITY_OPTIONS,
  EBL_INVERTER_OPTIONS,
  EBL_MODELS,
  EBL_SOLAR_OPTIONS,
  buildEblRetrofitPlan,
} from '../../lib/eblRetrofit';
import {
  DERATE_FACTOR,
  FUSE_MAP,
  STANDARD_FUSE_SIZES,
  VDE_AMPACITY,
  VDE_GROUP_FACTORS,
  VDE_SIZES,
  selectFuseSize,
} from '../../lib/electrical';
import {
  findAcBackfeedFindings,
  isCombiTransferInverter,
  isInterlockedTransferSwitch,
} from '../../lib/electricalGraph/acSystem';
import { DECLARABLE_BANK_TOPOLOGIES, deriveBatteryBanks } from '../../lib/electricalGraph/batteryBank';
import {
  DC_ISOLATING_CONVERTER_TYPES,
  resolveDcVoltageIslands,
} from '../../lib/electricalGraph/dcVoltageIslands';
import { serializeHeizungQuery } from '../../components/rechner/queryParams';
import { DEFAULT_HEATER, HEATER_CATALOG } from '../../lib/heaterCatalog';
import {
  DEFAULT_HEIZUNG_INSULATION_THICKNESS_MM,
  HEIZLAST_CONSTANTS,
  HEIZUNG_INSULATION_THICKNESS_OPTIONS,
  REFERENZ_AUSSENTEMPERATUR_C,
} from '../../lib/heizlast';
import {
  COPPER_CONDUCTIVITY_70C_MS_PER_MM2,
  COPPER_CONDUCTIVITY_MS_PER_MM2,
  COPPER_OPERATING_TEMPERATURE_C,
  COPPER_RESISTIVITY_70C_OHM_MM2_PER_M,
} from '../../lib/materials';
import { PEUKERT_EXPONENT } from '../../lib/peukert';
import { pageByPath } from '../../lib/seo/inventory';
import { webApplicationNode } from '../../lib/seo/jsonLd';
import {
  ATTRIBUTE,
  EINSATZFAELLE,
  GERAETE,
  KLASSEN,
  PREISSTAND,
  PREIS_MAX_ALTER_TAGE,
} from '../../lib/seo/ladeboosterGeraete';
import { findNonTrailingSlashSiteUrls, generatePageMarkdownFiles } from '../../lib/seo/llms';
import {
  PLANNER_CAPABILITIES,
  PLANNER_CAPABILITY_MANIFEST_FEATURES,
  type PlannerCapabilityId,
} from '../../lib/seo/plannerCapabilities';
import { VEHICLE_TEMPLATE_IDS, toolDeepLinkById } from '../../lib/seo/toolDeepLinks';
import {
  BATTERY_REFERENCE_VOLTAGE_V,
  BATTERY_RI_MILLIOHM_AT_100AH,
  FUSE_SPECS,
  FUSE_TYPE_LABELS,
} from '../../lib/shortCircuit';
import { siteUrl } from '../../lib/site';
import {
  DEFAULT_SOLAR_REGION_ID,
  DEFAULT_SUMMER_MONTH,
  DEFAULT_WINTER_MONTH,
  REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY,
  SOLAR_MONTHS,
  SOLAR_REGIONS,
  SOLAR_REGION_IDS,
} from '../../lib/solarIrradiance';
import { DEFAULT_MPPT_EFFICIENCY, DEFAULT_YIELD_KWH_PER_KWP_DAY } from '../../lib/solarSizing';
import {
  DEFAULT_SYSTEM_VOLTAGE,
  VDE_BATTERY_DOD,
  VDE_CHARGE_DERATING_FACTOR,
  VDE_SOLAR_VMP_VOLTAGE,
} from '../../lib/vde-standards';
import { DEFAULT_VEHICLE_TEMPLATE, vehicleTemplates } from '../../lib/vehicleTemplates';
import { checkPowerstationDcOutAmpacity } from '../../lib/verify/ampacity';
import { buildConductionGraph } from '../../lib/verify/graph';
import { RCD_SELECTIVITY_RATIO_HEURISTIC } from '../../lib/verify/physics';
import { RULE_MATRIX } from '../../lib/verify/rules';
import { buildPortGraph } from '../../lib/verify/topology';
import { verifyWaterPlan } from '../../lib/water/verifyWater';
import { SINGLE_LINE_PLANNER_CAPABILITIES } from '../../store/plannerCapabilities';
import {
  FINDING_KINDS,
  INSTALLATION_CONTEXTS,
  PROVENANCES,
  SEVERITY_ORDER,
  VERIFICATION_PROFILES,
} from '../../lib/verify/types';
import {
  BOILER_HEAT_SOURCES,
  MAX_PRESSURE_PIPE_VELOCITY_MPS,
  MIN_GRAY_DRAIN_DIAMETER_MM,
  MIN_GRAY_TO_FRESH_RATIO,
  WATER_PIPE_INNER_DIAMETERS,
  WATER_PIPE_TYPES,
  WATER_PRESSURE_DIAMETER_THRESHOLDS,
  WATER_RULE_CATEGORIES,
  WATER_RULE_MATRIX,
  WATER_RULE_SEVERITIES,
  recommendedPressureDiameterMm,
} from '../../lib/water';
import PowerstationNode from '../../components/nodes/PowerstationNode';
import WaterNode from '../../components/nodes/WaterNode';
import { FlowCanvas } from '../../components/planner/FlowCanvas';
import { useLiveValidation } from '../../components/planner/hooks/useLiveValidation';
import {
  PLANNER_TEMPLATES,
  TEMPLATE_POWERSTATION_HYBRID,
  TEMPLATES_DICT,
} from '../../components/planner/templates';
import { AutoFixReviewDialog } from '../../components/planner/ui/AutoFixReviewDialog';
import { CircuitTableView } from '../../components/planner/ui/CircuitTableView';
import { KabelplanDrawer } from '../../components/planner/ui/KabelplanDrawer';
import { ProjectLibraryModal } from '../../components/planner/ui/ProjectLibraryModal';
import { ReadOnlyShareBanner } from '../../components/planner/ui/ReadOnlyShareBanner';
import { RecoverySnapshotsPanel } from '../../components/planner/ui/RecoverySnapshotsPanel';
import { SharePlanModal } from '../../components/planner/ui/SharePlanModal';
import {
  type BomCableLugEntry,
  bomToCsv,
  bomToForumMarkdown,
  bomToJson,
  buildBom,
  buildCableSchedule,
} from '../../components/planner/utils/bom';
import { exportPlanImage } from '../../components/planner/utils/exportPlanImage';
import { buildPrintReportHtml } from '../../components/planner/utils/printReport';
import { CABLE_SIZING_BOUNDS } from '../../components/rechner/inputBounds';
import { HARDWARE_PRESETS } from '../../components/registry/hardwarePresets';
import {
  DATA_FILE_NAMES,
  DATA_SCHEMA_VERSION,
  PLANNING_AID_DISCLAIMER,
  buildAllDatasets,
  buildBatterySolarConstantsDataset,
  buildCableSizingTablesDataset,
  buildCapabilitiesDataset,
  buildEblRetrofitCatalogDataset,
  buildHardwarePresetsDataset,
  buildHeaterCatalogDataset,
  buildLadeboosterCatalogDataset,
  buildTemplatesDataset,
  buildVerificationRulesDataset,
  buildWaterRulesDataset,
  validateExportedDatasets,
} from './datasets';

const tempDirs: string[] = [];

function createExportFixture(buildId = 'test123'): string {
  const root = mkdtempSync(join(tmpdir(), 'camp-data-export-'));
  tempDirs.push(root);
  const dataDir = join(root, 'data');
  mkdirSync(dataDir, { recursive: true });

  const datasets = buildAllDatasets(buildId);
  for (const fileName of DATA_FILE_NAMES) {
    writeFileSync(join(dataDir, fileName), `${JSON.stringify(datasets[fileName], null, 2)}\n`, 'utf8');
  }

  const llms = readFileSync(join(process.cwd(), 'public', 'llms.txt'), 'utf8');
  writeFileSync(join(root, 'llms.txt'), llms, 'utf8');
  const llmsFull = readFileSync(join(process.cwd(), 'public', 'llms-full.txt'), 'utf8');
  writeFileSync(join(root, 'llms-full.txt'), llmsFull, 'utf8');
  return root;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('scripts/data/datasets — Build-Zeit-Datensätze', () => {
  it('erzeugt alle zehn Datensätze mit Schema-Version, Build-ID, Disclaimer und Modellgrenzen', () => {
    const datasets = buildAllDatasets('abc1234');
    expect(DATA_FILE_NAMES).toHaveLength(10);
    expect(Object.keys(datasets).sort()).toEqual([...DATA_FILE_NAMES].sort());

    for (const fileName of DATA_FILE_NAMES) {
      const parsed = JSON.parse(JSON.stringify(datasets[fileName])) as Record<string, unknown>;
      expect(parsed.schemaVersion).toBe(DATA_SCHEMA_VERSION);
      expect(parsed.buildId).toBe('abc1234');
      expect(parsed.source).toBe(siteUrl('/'));
      expect(findNonTrailingSlashSiteUrls(JSON.stringify(datasets[fileName]))).toEqual([]);
      expect(parsed.disclaimer).toBe(PLANNING_AID_DISCLAIMER);
      expect(Array.isArray(parsed.modelLimits)).toBe(true);
      expect((parsed.modelLimits as unknown[]).length).toBeGreaterThan(0);
    }
  });

  it('capabilities.json verlinkt alle Datensätze und beschreibt alle Rechner sowie interaktive Werkzeuge', () => {
    const cap = buildCapabilitiesDataset('abc1234');
    expect(cap.datasets.map((entry) => entry.file)).toEqual([...DATA_FILE_NAMES]);
    expect(cap.calculators.map((calc) => calc.id)).toEqual(
      expect.arrayContaining([
        'cable-sizing',
        'voltage-drop',
        'battery-sizing',
        'solar-sizing',
        'inverter-sizing',
        'ladebooster-sizing',
        'heat-load',
      ])
    );
    for (const id of [
      'cable-sizing',
      'voltage-drop',
      'battery-sizing',
      'solar-sizing',
      'inverter-sizing',
      'ladebooster-sizing',
      'heat-load',
    ]) {
      const calc = cap.calculators.find((entry) => entry.id === id);
      expect(calc, `Rechner ${id} fehlt`).toBeDefined();
      const deepLink = (
        calc as { deepLink?: { template: string; exampleUrl: string; queryParams: string[] } }
      ).deepLink;
      expect(deepLink, `deepLink fehlt für ${id}`).toBeDefined();
      expect(deepLink!.template).toContain(calc!.pagePath);
      expect(deepLink!.exampleUrl).toContain(calc!.pagePath);
      expect(deepLink!.queryParams.length).toBeGreaterThan(0);
    }
    expect(cap.tools.map((tool) => tool.pagePath)).toEqual(['/planer/', '/tools/dach/']);
    for (const tool of cap.tools) {
      expect(tool.pageUrl).toContain(tool.pagePath);
      expect(tool.deepLink.template).toContain(tool.pagePath);
      expect(tool.deepLink.exampleUrl).toContain(tool.pagePath);
      expect(tool.deepLink.queryParams.length).toBeGreaterThan(0);
      expect(tool.description.length).toBeGreaterThan(0);
      expect(tool.features.length).toBeGreaterThan(0);
      expect(tool.datasets.length).toBeGreaterThan(0);
    }

    const cableSizingCalc = cap.calculators.find((entry) => entry.id === 'cable-sizing');
    expect(cableSizingCalc).toBeDefined();
    const cableCurrentInput = cableSizingCalc?.inputs.find((input) => input.name === 'currentA');
    const cableLengthInput = cableSizingCalc?.inputs.find((input) => input.name === 'lengthM');
    expect(cableCurrentInput && 'bounds' in cableCurrentInput ? cableCurrentInput.bounds : undefined).toEqual(
      CABLE_SIZING_BOUNDS.currentA
    );
    expect(cableLengthInput && 'bounds' in cableLengthInput ? cableLengthInput.bounds : undefined).toEqual(
      CABLE_SIZING_BOUNDS.lengthM
    );

    const solarCalc = cap.calculators.find((entry) => entry.id === 'solar-sizing');
    expect(solarCalc).toBeDefined();
    expect(solarCalc?.deepLink.queryParams).toEqual(expect.arrayContaining(['region', 'month']));
    const solarRegionInput = solarCalc?.inputs.find((input) => input.name === 'region');
    const solarMonthInput = solarCalc?.inputs.find((input) => input.name === 'month');
    expect(solarRegionInput).toMatchObject({
      name: 'region',
      type: 'string',
      required: false,
      default: DEFAULT_SOLAR_REGION_ID,
      enum: [...SOLAR_REGION_IDS],
    });
    expect(solarMonthInput).toMatchObject({
      name: 'month',
      type: 'number',
      required: false,
      default: DEFAULT_SUMMER_MONTH,
      enum: [...SOLAR_MONTHS],
    });
    const solarMpptEfficiencyInput = solarCalc?.inputs.find((input) => input.name === 'mpptEfficiency');
    expect(solarMpptEfficiencyInput).toMatchObject({
      name: 'mpptEfficiency',
      type: 'number',
      unit: '1',
      required: false,
      urlParam: false,
      default: DEFAULT_MPPT_EFFICIENCY,
      bounds: { min: 0.01, max: 1 },
    });
    expect(solarCalc?.formulas.requiredPeakWatts).toContain(String(DEFAULT_MPPT_EFFICIENCY));
    expect(solarCalc?.formulas.effectiveChargeVoltageV).toContain(String(Number(DEFAULT_SYSTEM_VOLTAGE)));
    expect(solarCalc?.formulas.expectedChargeCurrentA).toContain(String(DEFAULT_MPPT_EFFICIENCY));
    const solarModelLimitsText = solarCalc?.modelLimits.join('\n') ?? '';
    expect(solarModelLimitsText).toContain(Number(DEFAULT_SYSTEM_VOLTAGE).toLocaleString('de-DE'));
    expect(solarModelLimitsText).toContain(`${Math.round(DEFAULT_MPPT_EFFICIENCY * 100)} %`);
    expect(solarModelLimitsText).toContain('requiredPeakWatts');
    expect(solarModelLimitsText).toContain('monthlyCoverage');
    expect(solarCalc?.outputs.map((output) => output.name)).toEqual(
      expect.arrayContaining(['regionId', 'month', 'seasonFactor', 'monthlyCoverage'])
    );
    expect(JSON.stringify(solarCalc)).not.toContain('0.35');
    expect(JSON.stringify(solarCalc)).not.toContain('35 %');

    const heatLoadCalc = cap.calculators.find((entry) => entry.id === 'heat-load');
    expect(heatLoadCalc).toBeDefined();
    const heatLoadDeepLink = toolDeepLinkById('heat-load');
    const serializedHeizungKeys = [
      ...new URLSearchParams(
        serializeHeizungQuery({
          vehicleId: DEFAULT_VEHICLE_TEMPLATE.id,
          heaterId: DEFAULT_HEATER.id,
          insulationThicknessMm: DEFAULT_HEIZUNG_INSULATION_THICKNESS_MM,
          tempInsideC: 20,
          tempOutsideC: -5,
          windowAreaM2: 2,
          insulationCoveragePercent: 80,
          quickHeat: false,
        })
      ).keys(),
    ];
    expect(heatLoadCalc?.deepLink.queryParams).toEqual([...heatLoadDeepLink.queryParams]);
    expect(heatLoadCalc?.deepLink.queryParams).toEqual(serializedHeizungKeys);

    const heatLoadUrlInputs = (heatLoadCalc?.inputs ?? []).filter(
      (input) => 'urlParam' in input && input.urlParam
    );
    expect(heatLoadUrlInputs.map((input) => input.name)).toEqual(serializedHeizungKeys);
    for (const input of heatLoadUrlInputs) {
      expect(input.description).not.toContain('einziger URL-Query-Parameter');
      expect(input.description).not.toContain('kein URL-Query-Parameter');
    }

    const heatLoadVehicleInput = heatLoadCalc?.inputs.find((input) => input.name === 'vehicle');
    expect(heatLoadVehicleInput).toMatchObject({
      name: 'vehicle',
      type: 'string',
      required: false,
      urlParam: true,
      default: DEFAULT_VEHICLE_TEMPLATE.id,
      enum: [...VEHICLE_TEMPLATE_IDS],
    });
    const heatLoadHeaterInput = heatLoadCalc?.inputs.find((input) => input.name === 'heater');
    expect(heatLoadHeaterInput).toMatchObject({
      name: 'heater',
      type: 'string',
      unit: 'heaterId',
      required: false,
      urlParam: true,
      default: DEFAULT_HEATER.id,
      enum: HEATER_CATALOG.map((heater) => heater.id),
    });
    const heatLoadNonUrlInputs = (heatLoadCalc?.inputs ?? []).filter(
      (input) => 'urlParam' in input && input.urlParam === false
    );
    expect(heatLoadNonUrlInputs.map((input) => input.name)).toEqual([
      'vehicle.length',
      'vehicle.width',
      'vehicle.height',
    ]);
    expect(heatLoadUrlInputs.length + heatLoadNonUrlInputs.length).toBe(heatLoadCalc?.inputs.length);
    const heatLoadInsulationInput = heatLoadCalc?.inputs.find(
      (input) => input.name === 'insulationThicknessMm'
    );
    expect(heatLoadInsulationInput).toMatchObject({
      name: 'insulationThicknessMm',
      type: 'number',
      unit: 'mm',
      required: true,
      urlParam: true,
      default: DEFAULT_HEIZUNG_INSULATION_THICKNESS_MM,
      enum: [...HEIZUNG_INSULATION_THICKNESS_OPTIONS],
    });
    expect(heatLoadInsulationInput && 'bounds' in heatLoadInsulationInput).toBe(false);

    const inverterCalc = cap.calculators.find((entry) => entry.id === 'inverter-sizing');
    expect(inverterCalc).toBeDefined();
    expect(inverterCalc?.deepLink.queryParams).toContain('loads[0].name');
    const inverterLoadNameInput = inverterCalc?.inputs.find((input) => input.name === 'loads[].name');
    expect(inverterLoadNameInput).toMatchObject({
      name: 'loads[].name',
      type: 'string',
      required: false,
      urlParam: true,
      maxLength: 60,
    });
    const inverterEfficiencyInput = inverterCalc?.inputs.find((input) => input.name === 'efficiency');
    expect(inverterEfficiencyInput).toMatchObject({ name: 'efficiency', urlParam: false });

    const batteryCalc = cap.calculators.find((entry) => entry.id === 'battery-sizing');
    const chargeWindowInput = batteryCalc?.inputs.find((input) => input.name === 'chargeWindowHours');
    expect(chargeWindowInput).toMatchObject({ name: 'chargeWindowHours', urlParam: false });

    const allCeilingLimits = [...cap.modelLimits, ...(cableSizingCalc?.modelLimits ?? [])].join('\n');
    expect(allCeilingLimits).toContain(`${MAX_STANDARD_CROSS_SECTION_MM2} mm²`);
    expect(allCeilingLimits).toContain(String(MAX_MODELED_DESIGN_CURRENT_A));
    expect(allCeilingLimits).not.toMatch(/70\s*mm²|120[.,]4\s*A/);
    expect(
      cableSizingCalc?.modelLimits.every((line) => line.includes(`${MAX_STANDARD_CROSS_SECTION_MM2} mm²`))
    ).toBe(true);
    expect(cableSizingCalc?.modelLimits.every((line) => !/70\s*mm²|120[.,]4\s*A/.test(line))).toBe(true);
    const wiringPlanner = cap.tools.find((tool) => tool.id === 'wiring-planner') as
      | ((typeof cap.tools)[number] & {
          verification?: {
            totalRules: number;
            passes: Array<{ pass: number; name: string; ruleCount: number }>;
            datasetPath: string;
            datasetUrl: string;
          };
        })
      | undefined;
    expect(wiringPlanner).toBeDefined();
    expect(wiringPlanner!.datasets.some((ds) => ds.path === '/data/verification-rules.json')).toBe(true);
    expect(wiringPlanner!.datasets.some((ds) => ds.path === '/data/hardware-presets.json')).toBe(true);
    expect(wiringPlanner!.datasets.some((ds) => ds.path === '/data/water-rules.json')).toBe(true);
    expect(wiringPlanner!.datasets.some((ds) => ds.path === '/data/ebl-retrofit-catalog.json')).toBe(true);
    expect(wiringPlanner!.verification?.totalRules).toBe(RULE_MATRIX.length);
    expect(wiringPlanner!.verification?.passes).toHaveLength(5);
    expect(wiringPlanner!.verification?.passes.reduce((sum, entry) => sum + entry.ruleCount, 0)).toBe(
      RULE_MATRIX.length
    );
    expect(wiringPlanner!.verification?.datasetPath).toBe('/data/verification-rules.json');
    expect(
      wiringPlanner!.features.some((feature) =>
        feature.includes(`${RULE_MATRIX.length} deterministischen Prüfregeln`)
      )
    ).toBe(true);
    expect(wiringPlanner!.features.some((feature) => feature.includes('Victron Energy'))).toBe(true);
  });

  it('hält capabilities.json, /planer/ WebApplication.featureList und PLANNER_CAPABILITIES exakt synchron', () => {
    const cap = buildCapabilitiesDataset('abc1234');
    const plannerTool = cap.tools.find((tool) => tool.id === 'wiring-planner');
    const plannerPage = pageByPath('/planer/');

    expect(plannerTool).toBeDefined();
    expect(plannerPage?.webApplication).toBeDefined();
    expect(PLANNER_CAPABILITIES).toHaveLength(28);
    expect(new Set(PLANNER_CAPABILITIES.map((entry) => entry.id)).size).toBe(PLANNER_CAPABILITIES.length);

    expect(plannerTool!.features).toHaveLength(PLANNER_CAPABILITY_MANIFEST_FEATURES.length);
    for (const [index, manifestFeature] of PLANNER_CAPABILITY_MANIFEST_FEATURES.entries()) {
      const exportedFeature = plannerTool!.features[index];
      if (manifestFeature.startsWith('Live-Prüfung')) {
        expect(exportedFeature).toContain(`${RULE_MATRIX.length} deterministischen Prüfregeln`);
      } else {
        expect(exportedFeature).toBe(manifestFeature);
      }
    }

    const jsonLdNode = webApplicationNode({
      path: plannerPage!.path,
      name: plannerPage!.h1,
      description: plannerPage!.description,
      subCategory: 'Camper-Elektrik',
      features: plannerPage!.webApplication!.features,
      browserRequirements: plannerPage!.webApplication!.browserRequirements,
    });
    expect(jsonLdNode.featureList).toEqual([...PLANNER_CAPABILITY_MANIFEST_FEATURES]);

    const presetsDatasetMeta = cap.datasets.find((ds) => ds.file === 'hardware-presets.json');
    expect(presetsDatasetMeta).toBeDefined();
    const hardwareFeature = plannerTool!.features.find((feature) => feature.includes('Hardware-Presets'));
    expect(hardwareFeature).toBeDefined();
    for (const manufacturer of HARDWARE_PRESET_MANUFACTURERS) {
      expect(hardwareFeature, `Hersteller ${manufacturer} fehlt in capabilities.json features`).toContain(
        manufacturer
      );
      expect(
        presetsDatasetMeta!.description,
        `Hersteller ${manufacturer} fehlt in capabilities.json datasets[hardware-presets.json]`
      ).toContain(manufacturer);
    }
    for (const nodeType of HARDWARE_PRESET_NODE_TYPES) {
      expect(
        presetsDatasetMeta!.description,
        `Kategorie ${HARDWARE_PRESET_NODE_TYPE_LABELS[nodeType]} fehlt in capabilities.json datasets[hardware-presets.json]`
      ).toContain(HARDWARE_PRESET_NODE_TYPE_LABELS[nodeType]);
    }
  });

  it('belegt jede katalogisierte Planer-Fähigkeit mit existierenden Implementierungssymbolen', () => {
    const sampleLugEntry: BomCableLugEntry = {
      crossSection: '6',
      label: 'Rohrkabelschuh 6 mm²',
      count: 2,
    };
    const backingSymbols: Record<PlannerCapabilityId, readonly unknown[]> = {
      'interactive-schematic': [FlowCanvas],
      'hardware-presets': [HARDWARE_PRESETS, HARDWARE_PRESET_MANUFACTURERS],
      'combi-inverter-ats': [isCombiTransferInverter, isInterlockedTransferSwitch],
      'auto-wiring': [performAutoWiring],
      'cable-fuse-sizing': [sizeCable, selectFuseSize],
      'live-validation': [useLiveValidation],
      'bom-summary': [buildBom],
      'png-export-local-save': [exportPlanImage],
      'kabelplan-drawer': [KabelplanDrawer],
      'cable-lug-schedule': [buildCableSchedule, sampleLugEntry],
      'workshop-print-packet': [buildPrintReportHtml],
      'structured-bom-exports': [bomToJson, bomToCsv, bomToForumMarkdown],
      'battery-bank-topologies': [DECLARABLE_BANK_TOPOLOGIES, deriveBatteryBanks],
      'ac-backfeed-guard': [evaluateConnection, findAcBackfeedFindings],
      'shared-chassis-conduction': [buildConductionGraph, buildPortGraph],
      'water-system-planning': [WaterNode, verifyWaterPlan],
      'ebl-retrofit-wizard': [EBL_MODELS, buildEblRetrofitPlan],
      'fused-busbar-distribution': [FUSED_BUSBAR_SLOTS, readFusedBusbarSlots],
      'custom-hardware-presets': [CUSTOM_PRESET_NODE_TYPES, createCustomPreset],
      'conduit-bundling': [analyzeConduitAssignments, countDistinctConduitCircuits, estimateConduitLength],
      'single-line-mode': [SINGLE_LINE_PLANNER_CAPABILITIES],
      'powerstation-modeling': [
        PowerstationNode,
        TEMPLATE_POWERSTATION_HYBRID,
        checkPowerstationDcOutAmpacity,
      ],
      'dc-voltage-islands': [DC_ISOLATING_CONVERTER_TYPES, resolveDcVoltageIslands],
      'regional-solar-energy-balance': [SOLAR_REGIONS, SOLAR_REGION_IDS],
      'readonly-forum-sharing': [SharePlanModal, ReadOnlyShareBanner],
      'project-library-recovery': [ProjectLibraryModal, RecoverySnapshotsPanel],
      'circuit-table-view': [CircuitTableView],
      'guided-autofix-review': [AutoFixReviewDialog],
    };

    for (const capability of PLANNER_CAPABILITIES) {
      const symbols = backingSymbols[capability.id];
      expect(symbols.length, `Keine Belegsymbole für ${capability.id}`).toBeGreaterThan(0);
      for (const symbol of symbols) {
        expect(symbol, `Fehlendes Belegsymbol für ${capability.id}`).toBeDefined();
      }
    }
    expect(DECLARABLE_BANK_TOPOLOGIES).toEqual(['single', 'series', 'parallel', 'series-parallel']);
  });

  it('cable-sizing-tables.json stimmt exakt mit lib/electrical.ts, lib/shortCircuit.ts, lib/materials.ts und sizeCable() überein', () => {
    const dataset = buildCableSizingTablesDataset('abc1234');
    expect(dataset.constants.VDE_SIZES).toEqual(VDE_SIZES);
    expect(dataset.constants.VDE_AMPACITY).toEqual(VDE_AMPACITY);
    expect(dataset.constants.DERATE_FACTOR).toBe(DERATE_FACTOR);
    expect(dataset.constants.FUSE_MAP).toEqual(FUSE_MAP);
    expect(dataset.constants.STANDARD_FUSE_SIZES).toEqual(STANDARD_FUSE_SIZES);
    expect(dataset.constants.FUSE_SPECS).toEqual(FUSE_SPECS);
    expect(dataset.constants.FUSE_SPECS.mrbf.breakingCapacityByVoltage).toEqual([
      { maxVolts: 16, capacity: 10_000 },
      { maxVolts: 32, capacity: 5_000 },
      { maxVolts: 58, capacity: 2_000 },
    ]);
    expect(dataset.constants.FUSE_SPECS.mrbf).not.toBe(FUSE_SPECS.mrbf);
    expect(dataset.constants.FUSE_SPECS.mrbf.breakingCapacityByVoltage).not.toBe(
      FUSE_SPECS.mrbf.breakingCapacityByVoltage
    );
    expect(dataset.constants.FUSE_SPECS.mrbf.breakingCapacityByVoltage[0]).not.toBe(
      FUSE_SPECS.mrbf.breakingCapacityByVoltage[0]
    );
    expect(dataset.constants.FUSE_TYPE_LABELS).toEqual(FUSE_TYPE_LABELS);
    expect(dataset.constants.BATTERY_RI_MILLIOHM_AT_100AH).toEqual(BATTERY_RI_MILLIOHM_AT_100AH);
    expect(dataset.constants.BATTERY_REFERENCE_VOLTAGE_V).toEqual(BATTERY_REFERENCE_VOLTAGE_V);
    expect(dataset.constants.VDE_GROUP_FACTORS).toEqual(VDE_GROUP_FACTORS);
    expect(dataset.constants.COPPER_CONDUCTIVITY_MS_PER_MM2).toBe(COPPER_CONDUCTIVITY_MS_PER_MM2);
    expect(dataset.constants.COPPER_CONDUCTIVITY_70C_MS_PER_MM2).toBe(COPPER_CONDUCTIVITY_70C_MS_PER_MM2);
    expect(dataset.constants.COPPER_OPERATING_TEMPERATURE_C).toBe(COPPER_OPERATING_TEMPERATURE_C);
    expect(dataset.constants.COPPER_RESISTIVITY_70C_OHM_MM2_PER_M).toBe(COPPER_RESISTIVITY_70C_OHM_MM2_PER_M);
    expect(dataset.constants.SYSTEM_VOLTAGES).toEqual([...SYSTEM_VOLTAGES]);

    for (const voltage of SYSTEM_VOLTAGES) {
      const table = dataset.referenceTables[`${voltage}V`];
      expect(table).toBeDefined();
      expect(table?.systemVoltageV).toBe(voltage);
      const sample = table?.entries.find((e) => e.currentA === 20 && e.lengthM === 5);
      expect(sample).toBeDefined();
      const live = sizeCable(20, 5, voltage);
      expect(sample?.crossSectionMm2).toBe(live.crossSectionMm2);
      expect(sample?.fuseA).toBe(live.fuseA);
      expect(sample?.maxFuseA).toBe(live.maxFuseA);
    }
  });

  it('Parität: jeder fuseType aus templates.json und hardware-presets.json ist in cable-sizing-tables.json definiert', () => {
    const cableDataset = buildCableSizingTablesDataset('abc1234');
    const templatesDataset = buildTemplatesDataset('abc1234');
    const presetsDataset = buildHardwarePresetsDataset('abc1234');

    const fuseTypeKeyPattern = /^(?:fuseType|slot\d+FuseType)$/;
    const referencedFuseTypes = new Set<string>();
    const templateEdgeRefs: string[] = [];
    const templateNodeRefs: string[] = [];
    const presetRefs: string[] = [];

    for (const template of templatesDataset.templates) {
      for (const edge of template.edges) {
        if (typeof edge.fuseType === 'string' && edge.fuseType.length > 0) {
          referencedFuseTypes.add(edge.fuseType);
          templateEdgeRefs.push(edge.fuseType);
        }
      }
      for (const node of template.nodes) {
        for (const [key, value] of Object.entries(node)) {
          if (fuseTypeKeyPattern.test(key) && typeof value === 'string' && value.length > 0) {
            referencedFuseTypes.add(value);
            templateNodeRefs.push(value);
          }
        }
      }
    }

    for (const preset of presetsDataset.presets) {
      for (const [key, value] of Object.entries(preset.data as Record<string, unknown>)) {
        if (fuseTypeKeyPattern.test(key) && typeof value === 'string' && value.length > 0) {
          referencedFuseTypes.add(value);
          presetRefs.push(value);
        }
      }
    }

    expect(templateEdgeRefs.length).toBeGreaterThan(0);
    expect(templateNodeRefs.length).toBeGreaterThan(0);
    expect(presetRefs.length).toBeGreaterThan(0);

    const specKeys = new Set(Object.keys(cableDataset.constants.FUSE_SPECS));
    const labelKeys = new Set(Object.keys(cableDataset.constants.FUSE_TYPE_LABELS));
    for (const fuseType of referencedFuseTypes) {
      expect(specKeys.has(fuseType), `Fehlender FUSE_SPECS-Eintrag für "${fuseType}"`).toBe(true);
      expect(labelKeys.has(fuseType), `Fehlender FUSE_TYPE_LABELS-Eintrag für "${fuseType}"`).toBe(true);
    }
  });

  it('battery-solar-constants.json stimmt exakt mit lib/vde-standards.ts, lib/peukert.ts, lib/batterySizing.ts, lib/solarIrradiance.ts und lib/solarSizing.ts überein', () => {
    const dataset = buildBatterySolarConstantsDataset('abc1234');
    expect(dataset.constants.VDE_BATTERY_DOD).toEqual(VDE_BATTERY_DOD);
    expect(dataset.constants.PEUKERT_EXPONENT).toEqual(PEUKERT_EXPONENT);
    expect(dataset.constants.VDE_CHARGE_DERATING_FACTOR).toBe(VDE_CHARGE_DERATING_FACTOR);
    expect('VDE_SOLAR_WINTER_REDUCTION' in dataset.constants).toBe(false);
    expect(dataset.constants.VDE_SOLAR_VMP_VOLTAGE).toBe(Number(VDE_SOLAR_VMP_VOLTAGE));
    expect(dataset.constants.DEFAULT_SYSTEM_VOLTAGE).toBe(Number(DEFAULT_SYSTEM_VOLTAGE));
    expect(dataset.constants.DEFAULT_MPPT_EFFICIENCY).toBe(DEFAULT_MPPT_EFFICIENCY);
    expect(dataset.constants.DEFAULT_YIELD_KWH_PER_KWP_DAY).toBe(DEFAULT_YIELD_KWH_PER_KWP_DAY);
    expect(dataset.constants.SOLAR_REGIONS).toEqual(
      SOLAR_REGIONS.map((region) => ({
        ...region,
        monthlyYieldKwhPerKwpDay: [...region.monthlyYieldKwhPerKwpDay],
      }))
    );
    expect(dataset.constants.SOLAR_REGION_IDS).toEqual([...SOLAR_REGION_IDS]);
    expect(dataset.constants.DEFAULT_SOLAR_REGION_ID).toBe(DEFAULT_SOLAR_REGION_ID);
    expect(dataset.constants.DEFAULT_SUMMER_MONTH).toBe(DEFAULT_SUMMER_MONTH);
    expect(dataset.constants.DEFAULT_WINTER_MONTH).toBe(DEFAULT_WINTER_MONTH);
    expect(dataset.constants.REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY).toBe(
      REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY
    );
    expect(dataset.constants.DEFAULT_CHARGE_WINDOW_HOURS).toBe(DEFAULT_CHARGE_WINDOW_HOURS);
    expect(dataset.formulas.solarEffectiveYieldKwhPerKwpDay).toContain('SOLAR_REGIONS');
    expect(dataset.formulas.solarEffectiveYieldKwhPerKwpDay).not.toContain('0.35');
    expect(dataset.formulas.solarRequiredPeakWatts).toContain(String(DEFAULT_MPPT_EFFICIENCY));
    expect(dataset.formulas.solarEffectiveChargeVoltageV).toContain(String(Number(DEFAULT_SYSTEM_VOLTAGE)));
    expect(dataset.formulas.solarExpectedChargeCurrentA).toContain(String(DEFAULT_MPPT_EFFICIENCY));
  });

  it('heater-catalog.json stimmt exakt mit lib/heaterCatalog.ts, lib/vehicleTemplates.ts und lib/heizlast.ts überein', () => {
    const dataset = buildHeaterCatalogDataset('abc1234');
    expect(dataset.heaters).toEqual([...HEATER_CATALOG]);
    expect(dataset.vehicleTemplates).toEqual(vehicleTemplates);
    expect(dataset.REFERENZ_AUSSENTEMPERATUR_C).toBe(REFERENZ_AUSSENTEMPERATUR_C);
    expect(dataset.thermodynamicConstants).toEqual(HEIZLAST_CONSTANTS);
  });

  it('ladebooster-catalog.json stimmt exakt mit lib/seo/ladeboosterGeraete.ts überein und erhält null-Werte', () => {
    const dataset = buildLadeboosterCatalogDataset('abc1234');
    expect(dataset.dataset).toBe('ladebooster-catalog');
    expect(dataset.PREISSTAND).toBe(PREISSTAND);
    expect(dataset.PREIS_MAX_ALTER_TAGE).toBe(PREIS_MAX_ALTER_TAGE);
    expect(dataset.KLASSEN).toEqual([...KLASSEN]);
    expect(dataset.ATTRIBUTE).toEqual([...ATTRIBUTE]);
    expect(dataset.EINSATZFAELLE).toEqual([...EINSATZFAELLE]);
    expect(dataset.GERAETE).toEqual([...GERAETE]);
    expect(dataset.GERAETE).toHaveLength(9);
    expect(dataset.EINSATZFAELLE).toHaveLength(4);
    expect(dataset.GERAETE.flatMap((g) => g.links)).toHaveLength(12);
    // null-Werte bleiben im JSON erhalten (werden nicht durch „nicht belegt“ ersetzt).
    const importGeraet = dataset.GERAETE.find((g) => g.id === 'import-120');
    expect(importGeraet?.stromA).toBeNull();
    expect(importGeraet?.specs.kapazitaet).toBeNull();
  });

  it('templates.json enthält alle kanonischen PLANNER_TEMPLATES mit vollständigen Elektro- und Schutzfeldern', () => {
    const dataset = buildTemplatesDataset('abc1234');
    expect(dataset.templates.map((t) => t.id)).toEqual(PLANNER_TEMPLATES.map((t) => t.id));
    let batteryCount = 0;
    let batteryWithNominalVoltage = 0;
    let consumerCount = 0;
    let consumerWithHours = 0;
    let edgesWithFuseType = 0;
    let edgesWithFuseBreakingCapacity = 0;
    let edgesWithFuseMaxVoltageV = 0;
    let edgesWithI2A = 0;
    let edgesWithDomain = 0;
    let edgesWithAcProtection = 0;
    const templatesWithExplicitEdgeFuseRatings = new Set<string>();

    for (const template of dataset.templates) {
      const liveGraph = TEMPLATES_DICT[template.id];
      expect(liveGraph).toBeDefined();
      expect(template.nodeCount).toBe(liveGraph?.nodes.length);
      expect(template.edgeCount).toBe(liveGraph?.edges.length);

      for (const node of template.nodes as Array<Record<string, unknown>>) {
        if (node.type === 'battery') {
          batteryCount += 1;
          if (typeof node.nominalVoltage === 'number') batteryWithNominalVoltage += 1;
        }
        if (node.type === 'consumer' || node.type === 'consumer230v') {
          consumerCount += 1;
          if (typeof node.hours === 'number') consumerWithHours += 1;
        }
      }

      const liveEdgesById = new Map(liveGraph!.edges.map((edge) => [edge.id, edge]));
      for (const edge of template.edges) {
        const liveEdge = liveEdgesById.get(edge.id);
        expect(liveEdge).toBeDefined();
        if (typeof edge.fuseType === 'string') edgesWithFuseType += 1;
        if (typeof edge.fuseBreakingCapacity === 'number') {
          edgesWithFuseBreakingCapacity += 1;
          expect(edge.fuseBreakingCapacity).toBe(liveEdge?.data?.fuseBreakingCapacity);
          templatesWithExplicitEdgeFuseRatings.add(template.id);
        } else {
          expect(liveEdge?.data?.fuseBreakingCapacity).toBeUndefined();
        }
        if (typeof edge.fuseMaxVoltageV === 'number') {
          edgesWithFuseMaxVoltageV += 1;
          expect(edge.fuseMaxVoltageV).toBe(liveEdge?.data?.fuseMaxVoltageV);
          templatesWithExplicitEdgeFuseRatings.add(template.id);
        } else {
          expect(liveEdge?.data?.fuseMaxVoltageV).toBeUndefined();
        }
        if (typeof edge.i2A === 'number') edgesWithI2A += 1;
        if (typeof edge.edgeDomain === 'string') edgesWithDomain += 1;
        if (edge.acProtection && typeof edge.acProtection === 'object') edgesWithAcProtection += 1;
      }
    }

    expect(batteryCount).toBeGreaterThanOrEqual(5);
    expect(batteryWithNominalVoltage).toBe(batteryCount);
    expect(consumerCount).toBeGreaterThanOrEqual(11);
    expect(consumerWithHours).toBe(consumerCount);
    expect(edgesWithFuseType).toBeGreaterThanOrEqual(26);
    expect(edgesWithFuseBreakingCapacity).toBe(17);
    expect(edgesWithFuseMaxVoltageV).toBe(17);
    expect([...templatesWithExplicitEdgeFuseRatings].sort()).toEqual([
      'autark-24v',
      'autark-48v',
      'ebl-retrofit',
      'minimalist',
    ]);
    expect(edgesWithI2A).toBeGreaterThanOrEqual(6);
    expect(edgesWithDomain).toBeGreaterThanOrEqual(5);
    expect(edgesWithAcProtection).toBeGreaterThanOrEqual(3);

    const minimalistEdge = dataset.templates
      .find((t) => t.id === 'minimalist')
      ?.edges.find((e) => e.id === 'e-batt-fuse');
    expect(minimalistEdge?.fuseBreakingCapacity).toBe(10000);
    expect(minimalistEdge?.fuseMaxVoltageV).toBe(32);

    const autarkSolarEdge = dataset.templates
      .find((t) => t.id === 'autark')
      ?.edges.find((e) => e.id === 'e-solar-charger');
    expect(autarkSolarEdge?.fuseType).toBe('gpv');
    expect(autarkSolarEdge?.fuseBreakingCapacity).toBeUndefined();
    expect(autarkSolarEdge?.fuseMaxVoltageV).toBeUndefined();

    const powerstationSolarEdge = dataset.templates
      .find((t) => t.id === 'powerstation-hybrid')
      ?.edges.find((e) => e.id === 'e-solar-ps-plus');
    expect(powerstationSolarEdge?.fuseType).toBe('gpv');
    expect(powerstationSolarEdge?.fuseBreakingCapacity).toBeUndefined();
    expect(powerstationSolarEdge?.fuseMaxVoltageV).toBeUndefined();

    const autark48vSolarEdge = dataset.templates
      .find((t) => t.id === 'autark-48v')
      ?.edges.find((e) => e.id === 'e-solar-charger');
    expect(autark48vSolarEdge?.fuseBreakingCapacity).toBe(10000);
    expect(autark48vSolarEdge?.fuseMaxVoltageV).toBe(160);

    const eblTemplate = dataset.templates.find((t) => t.id === 'ebl-retrofit');
    expect(eblTemplate).toBeDefined();
    const eblNode = (eblTemplate?.nodes as Array<Record<string, unknown>>).find(
      (n) => n.type === 'electroblock'
    );
    expect(eblNode).toBeDefined();
    expect(eblNode?.eblModel).toBe('schaudt-ebl-99');
    expect(eblNode?.manufacturer).toBe('Schaudt / Lippert');
    expect(eblNode?.model).toBe('EBL 99');
    expect(eblNode?.hasInternalTrennrelais).toBe(true);
    expect(eblNode?.trennrelaisMode).toBe('disabled');
    expect(eblNode?.hasInternalShunt).toBe(true);
    expect(eblNode?.shuntRouting).toBe('external');
    expect(eblNode?.presetId).toBe('schaudt-ebl-99');

    const nvsTemplate = dataset.templates.find((t) => t.id === 'nvs-230v');
    expect(nvsTemplate).toBeDefined();
    const atsNode = (nvsTemplate?.nodes as Array<Record<string, unknown>>).find((n) => n.id === 'ats-1');
    expect(atsNode).toBeDefined();
    expect(atsNode?.interlocked).toBe(true);

    const psTemplate = dataset.templates.find((t) => t.id === 'powerstation-hybrid');
    expect(psTemplate).toBeDefined();
    const psNode = (psTemplate?.nodes as Array<Record<string, unknown>>).find((n) => n.id === 'ps-1');
    expect(psNode).toBeDefined();
    expect(psNode?.capacityWh).toBe(2048);
    expect(psNode?.maxDcInAmps).toBe(60);
    expect(psNode?.maxDcOutAmps).toBe(30);
    expect(psNode?.presetId).toBe('ecoflow-delta-2-max');
    const psFuseboxNode = (psTemplate?.nodes as Array<Record<string, unknown>>).find(
      (n) => n.id === 'fusebox-1'
    );
    expect(psFuseboxNode?.fused).toBe(true);
    const psDcdcNode = (psTemplate?.nodes as Array<Record<string, unknown>>).find((n) => n.id === 'dcdc-1');
    expect(psDcdcNode?.controlSignal).toBe('voltage');
    expect(psDcdcNode?.presetId).toBe('ecoflow-alternator-charger-800w');
  });

  it('Drift-Schutz: summarizeNodeData streicht keine primitiven Elektro- oder Schutzfelder aus TEMPLATES_DICT', () => {
    /**
     * Explizit ausgeschlossene reine UI-/Layout-Felder in `node.data`, die nicht
     * in den öffentlichen `templates.json`-Datensatz gehören. Jedes andere
     * primitive Feld (`string`, `number`, `boolean`) in `TEMPLATES_DICT` muss in
     * `summarizeNodeData()` erhalten bleiben.
     */
    const UI_ONLY_NODE_DATA_KEYS: ReadonlySet<string> = new Set([]);

    const dataset = buildTemplatesDataset('abc1234');
    const stripped: string[] = [];

    for (const template of dataset.templates) {
      const liveGraph = TEMPLATES_DICT[template.id];
      expect(liveGraph).toBeDefined();
      const exportedById = new Map(
        (template.nodes as Array<Record<string, unknown>>).map((node) => [String(node.id), node])
      );

      for (const liveNode of liveGraph!.nodes) {
        const liveData = liveNode.data as Record<string, unknown> | undefined;
        if (!liveData) continue;
        const exportedNode = exportedById.get(liveNode.id);
        expect(exportedNode, `Knoten ${template.id}/${liveNode.id} fehlt in templates.json`).toBeDefined();

        for (const [key, value] of Object.entries(liveData)) {
          if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
            continue;
          }
          if (UI_ONLY_NODE_DATA_KEYS.has(key)) continue;
          if (exportedNode?.[key] !== value) {
            stripped.push(`${template.id}.${liveNode.id}.${key}=${JSON.stringify(value)}`);
          }
        }
      }
    }

    expect(stripped, 'Primitive Elektro-/Schutzfelder wurden in summarizeNodeData gestrichen').toEqual([]);
  });

  it('Drift-Schutz: buildTemplatesDataset streicht keine primitiven Elektro- oder Schutzfelder aus edge.data in TEMPLATES_DICT', () => {
    /**
     * Explizit ausgeschlossene reine UI-/Layout-Felder in `edge.data`, die nicht
     * in den öffentlichen `templates.json`-Datensatz gehören. Jedes andere
     * primitive Feld (`string`, `number`, `boolean`) sowie `acProtection` in
     * `TEMPLATES_DICT` muss in `buildTemplatesDataset()` erhalten bleiben.
     */
    const UI_ONLY_EDGE_DATA_KEYS: ReadonlySet<string> = new Set([]);
    const RENAMED_EDGE_DATA_KEYS: Readonly<Record<string, string>> = {
      length: 'lengthM',
      crossSection: 'crossSectionMm2',
      fuseSize: 'fuseSizeA',
    };

    const dataset = buildTemplatesDataset('abc1234');
    const stripped: string[] = [];

    for (const template of dataset.templates) {
      const liveGraph = TEMPLATES_DICT[template.id];
      expect(liveGraph).toBeDefined();
      const exportedById = new Map(
        (template.edges as Array<Record<string, unknown>>).map((edge) => [String(edge.id), edge])
      );

      for (const liveEdge of liveGraph!.edges) {
        const liveData = liveEdge.data as Record<string, unknown> | undefined;
        if (!liveData) continue;
        const exportedEdge = exportedById.get(liveEdge.id);
        expect(exportedEdge, `Kante ${template.id}/${liveEdge.id} fehlt in templates.json`).toBeDefined();

        for (const [key, value] of Object.entries(liveData)) {
          if (UI_ONLY_EDGE_DATA_KEYS.has(key)) continue;
          if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
            const exportedKey = RENAMED_EDGE_DATA_KEYS[key] ?? key;
            if (exportedEdge?.[exportedKey] !== value) {
              stripped.push(`${template.id}.${liveEdge.id}.${key}->${exportedKey}=${JSON.stringify(value)}`);
            }
          } else if (key === 'acProtection' && value && typeof value === 'object') {
            expect(
              exportedEdge?.acProtection,
              `acProtection auf ${template.id}/${liveEdge.id} fehlt oder weicht ab`
            ).toEqual(value);
          }
        }
      }
    }

    expect(
      stripped,
      'Primitive Elektro-/Schutzfelder aus edge.data wurden in buildTemplatesDataset gestrichen'
    ).toEqual([]);
  });

  it('Drift-Schutz (Regel M): useLiveValidation.ts emittiert keine AMP-*-Regel-IDs direkt und AMP-008..012 stehen in RULE_MATRIX', () => {
    const liveValidationSource = readFileSync(
      join(process.cwd(), 'components', 'planner', 'hooks', 'useLiveValidation.ts'),
      'utf8'
    );
    const registeredRuleIds = new Set<string>(RULE_MATRIX.map((spec) => spec.id));
    const emittedAmpRuleIds = new Set<string>();

    for (const match of liveValidationSource.matchAll(/ruleId:\s*['"](AMP-\d{3}-[a-z0-9-]+)['"]/g)) {
      if (match[1]) emittedAmpRuleIds.add(match[1]);
    }

    expect(
      [...emittedAmpRuleIds].sort(),
      'AMP-*-Regeln gehören zentral in lib/verify/ampacity.ts statt doppelt in useLiveValidation.ts (Regel M)'
    ).toEqual([]);

    for (const ruleId of [
      'AMP-008-transfer-switch-ampacity',
      'AMP-009-ac-input-limit',
      'AMP-010-busbar-ampacity',
      'AMP-011-shunt-ampacity',
      'AMP-012-powerstation-dc-out',
    ]) {
      expect(registeredRuleIds.has(ruleId), `${ruleId} fehlt in RULE_MATRIX`).toBe(true);
    }
  });

  it('verification-rules.json stimmt exakt mit RULE_MATRIX überein und erhält clause: null', () => {
    const dataset = buildVerificationRulesDataset('abc1234');
    expect(dataset.dataset).toBe('verification-rules');
    expect(dataset.summary.totalRules).toBe(40);
    expect(dataset.summary.totalRules).toBe(RULE_MATRIX.length);
    expect(dataset.rules).toHaveLength(RULE_MATRIX.length);
    expect(dataset.passes).toHaveLength(5);
    expect(dataset.enums).toEqual({
      severities: [...SEVERITY_ORDER],
      findingKinds: [...FINDING_KINDS],
      provenances: [...PROVENANCES],
      profiles: [...VERIFICATION_PROFILES],
      contexts: [...INSTALLATION_CONTEXTS],
    });

    const sumValues = (record: Record<string, number>) =>
      Object.values(record).reduce((sum, count) => sum + count, 0);
    expect(sumValues(dataset.summary.byPass)).toBe(RULE_MATRIX.length);
    expect(sumValues(dataset.summary.byGroup)).toBe(RULE_MATRIX.length);
    expect(sumValues(dataset.summary.bySeverity)).toBe(RULE_MATRIX.length);
    expect(sumValues(dataset.summary.byProvenance)).toBe(RULE_MATRIX.length);

    for (const [index, spec] of RULE_MATRIX.entries()) {
      const exported = dataset.rules[index];
      expect(exported).toBeDefined();
      expect(exported).toEqual({
        id: spec.id,
        pass: spec.pass,
        title: spec.title,
        requirement: spec.requirement,
        standard: spec.standard,
        clause: spec.clause,
        provenance: spec.provenance,
        testProvenance: spec.testProvenance,
        formalTest: spec.formalTest,
        abortCriterion: spec.abortCriterion,
        severity: spec.severity,
        defaultKind: spec.defaultKind,
        profile: spec.profile,
        contexts: [...spec.contexts],
        ...(spec.limitation !== undefined ? { limitation: spec.limitation } : {}),
      });
    }

    const parsed = JSON.parse(JSON.stringify(dataset)) as {
      rules: Array<{ id: string; clause: string | null }>;
    };
    const nullClauseRules = RULE_MATRIX.filter((spec) => spec.clause === null);
    expect(nullClauseRules.length).toBeGreaterThan(0);
    for (const spec of nullClauseRules) {
      const entry = parsed.rules.find((item) => item.id === spec.id);
      expect(entry?.clause).toBeNull();
    }
    const backfeedRule = parsed.rules.find((item) => item.id === 'NET-004-ac-backfeed');
    expect(backfeedRule).toBeDefined();
    expect(backfeedRule?.clause).toBeNull();

    const amp012Rule = dataset.rules.find((item) => item.id === 'AMP-012-powerstation-dc-out');
    expect(amp012Rule).toBeDefined();
    expect(amp012Rule?.pass).toBe(3);
    expect(amp012Rule?.provenance).toBe('MODEL_ASSUMPTION');
    expect(amp012Rule?.limitation).toBeTruthy();
  });

  it('verification-rules.json spiegelt Live-Semantik für AMP-002, AMP-004, AMP-008, AMP-009, NET-002, RCD-002, RCD-005, RCD-006 und TOPO-007 wider', () => {
    const dataset = buildVerificationRulesDataset('abc1234');

    const amp002 = dataset.rules.find((item) => item.id === 'AMP-002-i2-vs-iz');
    expect(amp002).toBeDefined();
    expect(amp002?.clause).toBe('§433.1 Bedingung (2)');
    expect(amp002?.limitation).toContain('Class T');
    expect(amp002?.limitation).toContain('UL 248-15');
    expect(amp002?.limitation).toContain('1,35 × In');
    expect(amp002?.limitation).toContain('gPV');
    expect(amp002?.limitation).toContain('IEC 60269-6');
    expect(amp002?.limitation).toContain('1,45 × In');
    expect(amp002?.limitation).toContain('VERIFIED_NORM');
    expect(amp002?.limitation).toContain('MIDI, MEGA, ANL, MRBF');
    expect(amp002?.limitation).toContain('fuseType');
    expect(amp002?.limitation).toContain('UNPROVABLE');

    const rcd002 = dataset.rules.find((item) => item.id === 'RCD-002-rcd-type');
    expect(rcd002).toBeDefined();
    expect(rcd002?.clause).toBeNull();
    expect(rcd002?.abortCriterion).toMatch(/Typ AC.*CRITICAL_SAFETY/);
    expect(rcd002?.abortCriterion).not.toContain('Typ AC/A');
    expect(rcd002?.abortCriterion).toMatch(/Typ A\/F.*UNVERIFIABLE/);
    expect(rcd002?.limitation).toBeDefined();
    expect(rcd002?.limitation).not.toMatch(/nicht modelliert/i);
    expect(rcd002?.limitation).toContain('rcdProofNoSmoothDc');
    expect(rcd002?.limitation).toMatch(/integrierten RCD Typ A oder F/i);

    const rcd005 = dataset.rules.find((item) => item.id === 'RCD-005-loop-impedance');
    expect(rcd005).toBeDefined();
    expect(rcd005?.abortCriterion).toContain('breaking-capacity-fail');
    expect(rcd005?.abortCriterion).toMatch(/DC-Sicherung.*230-V-AC/);
    expect(rcd005?.abortCriterion).toContain('CRITICAL_SAFETY');
    expect(rcd005?.abortCriterion).toContain('fehlendes Schutzorgan');
    expect(rcd005?.abortCriterion).toContain('inverter-limited');
    expect(rcd005?.abortCriterion).toContain('breaking-capacity-reach');
    expect(rcd005?.abortCriterion).toContain('descriptorAssumed');
    expect(rcd005?.abortCriterion).toContain('UNVERIFIABLE');
    expect(rcd005?.limitation).toBeDefined();
    expect(rcd005?.limitation).toContain('0,8 Ω');
    expect(rcd005?.limitation).toContain('0,15 Ω');
    expect(rcd005?.limitation).toContain('prospectiveIkA');
    expect(rcd005?.limitation).toMatch(/überschreibt beide Annahmen/i);
    expect(rcd005?.limitation).toContain('inverter-limited');

    const rcd006 = dataset.rules.find((item) => item.id === 'RCD-006-rcd-selectivity');
    expect(rcd006).toBeDefined();
    expect(rcd006?.clause).toBeNull();
    expect(rcd006?.formalTest).toContain('∧');
    expect(rcd006?.formalTest).not.toContain('∨');
    expect(rcd006?.formalTest).toContain(`≥ ${RCD_SELECTIVITY_RATIO_HEURISTIC}`);
    expect(rcd006?.abortCriterion).toContain(
      `nicht selektiv oder Verhältnis < ${RCD_SELECTIVITY_RATIO_HEURISTIC}`
    );
    expect(rcd006?.abortCriterion).not.toContain('nicht selektiv und Verhältnis');
    expect(rcd006?.limitation).toContain(`${RCD_SELECTIVITY_RATIO_HEURISTIC}:1`);

    const amp004 = dataset.rules.find((item) => item.id === 'AMP-004-breaking-capacity');
    expect(amp004).toBeDefined();
    expect(amp004?.clause).toBeNull();
    expect(amp004?.formalTest).toContain('isFuseTypeRatedForCurrent');
    expect(amp004?.formalTest).toContain('fuseType');
    expect(amp004?.abortCriterion).toContain('isFuseTypeRatedForCurrent');
    expect(amp004?.abortCriterion).toContain('fuseType');
    expect(amp004?.abortCriterion).toContain('DC-Insel-Spannungskonflikt');
    expect(amp004?.abortCriterion).toContain('DC-DC-Ausgangsspannungskonflikt');
    expect(amp004?.abortCriterion).toContain('Banktopologie');
    expect(amp004?.limitation).toContain('fuseType');
    expect(amp004?.limitation).toContain('fuseBreakingCapacity');
    expect(amp004?.limitation).toContain('fuseMaxVoltageV');
    expect(amp004?.limitation).toMatch(/geleert|leeren/i);
    expect(amp004?.limitation).toContain('MRBF bis 58 V DC (30–300 A)');
    expect(amp004?.limitation).toContain('Class T bis 160 V DC (100–400 A)');
    expect(amp004?.limitation).toContain('gPV (10×38 mm, 1–30 A) bis 1 000 V DC / 10 kA');

    const amp008 = dataset.rules.find((item) => item.id === 'AMP-008-transfer-switch-ampacity');
    expect(amp008).toBeDefined();
    expect(amp008?.clause).toBeNull();
    expect(amp008?.title).toContain('Powerstation');
    expect(amp008?.requirement).toContain('Powerstation');
    expect(amp008?.standard).toContain('Powerstation');
    expect(amp008?.abortCriterion).toContain('Powerstation');

    const amp009 = dataset.rules.find((item) => item.id === 'AMP-009-ac-input-limit');
    expect(amp009).toBeDefined();
    expect(amp009?.clause).toBeNull();
    expect(amp009?.title).toContain('Powerstation');
    expect(amp009?.requirement).toContain('Powerstation');
    expect(amp009?.standard).toContain('Powerstation');
    expect(amp009?.abortCriterion).toContain('Powerstation');

    const net002 = dataset.rules.find((item) => item.id === 'NET-002-island-fault-loop');
    expect(net002).toBeDefined();
    expect(net002?.clause).toBeNull();
    expect(net002?.requirement).toContain('I_Δn ≤ 30 mA');
    expect(net002?.formalTest).toContain('I_Δn ≤ 30 mA');
    expect(net002?.abortCriterion).toContain('ohne N-PE-Bezug oder ohne RCD ≤ 30 mA');
    expect(net002?.abortCriterion).not.toContain('ohne N-PE-Bezug und ohne RCD');

    const topo007 = dataset.rules.find((item) => item.id === 'TOPO-007-ebl-trennrelais-loop');
    expect(topo007).toBeDefined();
    expect(topo007?.clause).toBeNull();
    expect(topo007?.formalTest).toContain("trennrelaisMode = 'active'");
    expect(topo007?.formalTest).toContain("'disabled'");
    expect(topo007?.formalTest).toContain("'booster-loop'");
    expect(topo007?.abortCriterion).toContain("trennrelaisMode = 'active'");
  });

  it('hardware-presets.json stimmt exakt mit components/registry/hardwarePresets.ts überein', () => {
    const dataset = buildHardwarePresetsDataset('abc1234');
    const expectedByMode: Record<string, number> = {};
    const expectedByManufacturer: Record<string, number> = {};
    const expectedByNodeType: Record<string, number> = {};
    for (const preset of HARDWARE_PRESETS) {
      expectedByMode[preset.mode] = (expectedByMode[preset.mode] ?? 0) + 1;
      expectedByManufacturer[preset.manufacturer] = (expectedByManufacturer[preset.manufacturer] ?? 0) + 1;
      expectedByNodeType[preset.type] = (expectedByNodeType[preset.type] ?? 0) + 1;
    }

    expect(dataset.dataset).toBe('hardware-presets');
    expect(dataset.pagePath).toBe('/planer/');
    expect(dataset.summary.totalCount).toBe(HARDWARE_PRESETS.length);
    expect(dataset.summary.totalCount).toBe(105);
    expect(dataset.summary.byMode).toEqual(expectedByMode);
    expect(dataset.summary.byManufacturer).toEqual(expectedByManufacturer);
    expect(Object.keys(dataset.summary.byManufacturer).sort()).toEqual(
      [...HARDWARE_PRESET_MANUFACTURERS].sort()
    );
    for (const alias of Object.keys(HARDWARE_PRESET_MANUFACTURER_ALIASES)) {
      expect(dataset.summary.byManufacturer[alias]).toBeUndefined();
    }
    expect(dataset.summary.byNodeType).toEqual(expectedByNodeType);
    expect(Object.keys(dataset.summary.byNodeType).sort()).toEqual([...HARDWARE_PRESET_NODE_TYPES].sort());
    expect(dataset.summary.byNodeType.electroblock).toBe(6);
    expect(dataset.presets).toHaveLength(HARDWARE_PRESETS.length);
    expect(new Set(dataset.presets.map((preset) => preset.label)).size).toBe(dataset.presets.length);

    for (const [index, live] of HARDWARE_PRESETS.entries()) {
      const exported = dataset.presets[index]!;
      expect(exported.id).toBe(live.id);
      expect(exported.type).toBe(live.type);
      expect(exported.mode).toBe(live.mode);
      expect(exported.label).toBe(live.label);
      expect(exported.manufacturer).toBe(live.manufacturer);
      expect(exported.model).toBe(live.model);
      expect(exported.category).toBe(live.category);
      expect(exported.description).toBe(live.description);
      expect(exported.specsSummary).toBe(live.specsSummary);
      expect(exported.supportedVoltages).toEqual(live.supportedVoltages ? [...live.supportedVoltages] : null);
      expect(exported.data).toEqual(live.data);
    }
  });

  it('water-rules.json stimmt exakt mit lib/water/ überein und exportiert alle 12 Hydraulikregeln und Konstanten', () => {
    const dataset = buildWaterRulesDataset('abc1234');
    expect(dataset.dataset).toBe('water-rules');
    expect(dataset.summary.totalRules).toBe(12);
    expect(dataset.rules).toHaveLength(WATER_RULE_MATRIX.length);
    expect(dataset.constants.WATER_PIPE_TYPES).toEqual([...WATER_PIPE_TYPES]);
    expect(dataset.constants.WATER_PIPE_INNER_DIAMETERS).toEqual([...WATER_PIPE_INNER_DIAMETERS]);
    expect(dataset.constants.BOILER_HEAT_SOURCES).toEqual([...BOILER_HEAT_SOURCES]);
    expect(dataset.constants.MIN_GRAY_TO_FRESH_RATIO).toBe(MIN_GRAY_TO_FRESH_RATIO);
    expect(dataset.constants.MIN_GRAY_DRAIN_DIAMETER_MM).toBe(MIN_GRAY_DRAIN_DIAMETER_MM);
    expect(dataset.constants.MAX_PRESSURE_PIPE_VELOCITY_MPS).toBe(MAX_PRESSURE_PIPE_VELOCITY_MPS);
    expect(dataset.pressurePipeSizing.thresholds).toEqual([...WATER_PRESSURE_DIAMETER_THRESHOLDS]);
    for (const sample of dataset.pressurePipeSizing.sampleRecommendations) {
      expect(sample.minInnerDiameterMm).toBe(recommendedPressureDiameterMm(sample.flowRateLpm));
    }
    expect(dataset.energyBalanceSync.formulas.boilerElectric230v).toContain('VDE_INVERTER_EFFICIENCY');
    expect(dataset.enums).toEqual({
      severities: [...WATER_RULE_SEVERITIES],
      categories: [...WATER_RULE_CATEGORIES],
    });
    expect(dataset.rules.map((r) => r.id)).toEqual(WATER_RULE_MATRIX.map((r) => r.id));
  });

  it('ebl-retrofit-catalog.json stimmt exakt mit lib/eblRetrofit.ts überein und enthält alle 6 OEM-Modelle', () => {
    const dataset = buildEblRetrofitCatalogDataset('abc1234');
    expect(dataset.dataset).toBe('ebl-retrofit-catalog');
    expect(dataset.summary.totalModels).toBe(6);
    expect(dataset.models).toEqual([...EBL_MODELS]);
    expect(dataset.options.EBL_CAPACITY_OPTIONS).toEqual([...EBL_CAPACITY_OPTIONS]);
    expect(dataset.options.EBL_BOOSTER_OPTIONS).toEqual([...EBL_BOOSTER_OPTIONS]);
    expect(dataset.options.EBL_SOLAR_OPTIONS).toEqual([...EBL_SOLAR_OPTIONS]);
    expect(dataset.options.EBL_INVERTER_OPTIONS).toEqual([...EBL_INVERTER_OPTIONS]);
    expect(dataset.defaultConfig).toEqual(DEFAULT_EBL_RETROFIT_CONFIG);
    expect(dataset.oemManualDisclaimer).toContain('Herstellerhandbuch');
    expect(dataset.plannerTemplateId).toBe('ebl-retrofit');
  });

  it('public/llms.txt, public/llms-full.txt und /planer.md verlinken alle zehn JSON-Datensätze und spiegeln alle 14 Hersteller, 15 Kategorien und 28 PLANNER_CAPABILITIES', () => {
    const llms = readFileSync(join(process.cwd(), 'public', 'llms.txt'), 'utf8');
    const llmsFull = readFileSync(join(process.cwd(), 'public', 'llms-full.txt'), 'utf8');
    const planerMdFile = generatePageMarkdownFiles().find((entry) => entry.markdownPath === '/planer.md');
    expect(planerMdFile).toBeDefined();
    const planerMd = planerMdFile!.content;
    expect(llms).toContain(PLANNING_AID_DISCLAIMER);
    expect(llmsFull).toContain(PLANNING_AID_DISCLAIMER);
    for (const fileName of DATA_FILE_NAMES) {
      expect(llms).toContain(`https://12v-planer.de/data/${fileName}`);
      expect(llmsFull).toContain(`https://12v-planer.de/data/${fileName}`);
    }
    for (const manufacturer of HARDWARE_PRESET_MANUFACTURERS) {
      expect(llms, `Hersteller ${manufacturer} fehlt in public/llms.txt`).toContain(manufacturer);
      expect(llmsFull, `Hersteller ${manufacturer} fehlt in public/llms-full.txt`).toContain(manufacturer);
      expect(planerMd, `Hersteller ${manufacturer} fehlt in public/planer.md`).toContain(manufacturer);
    }
    for (const nodeType of HARDWARE_PRESET_NODE_TYPES) {
      const label = HARDWARE_PRESET_NODE_TYPE_LABELS[nodeType];
      expect(llms, `Kategorie ${label} fehlt in public/llms.txt`).toContain(label);
      expect(llmsFull, `Kategorie ${label} fehlt in public/llms-full.txt`).toContain(label);
      expect(planerMd, `Kategorie ${label} fehlt in public/planer.md`).toContain(label);
    }
    for (const capability of PLANNER_CAPABILITIES) {
      expect(planerMd, `Fähigkeit ${capability.id} fehlt in public/planer.md`).toContain(
        capability.staticDescription
      );
      expect(llmsFull, `Fähigkeit ${capability.id} fehlt in public/llms-full.txt`).toContain(
        capability.staticDescription
      );
      if (capability.intentKeyword) {
        expect(llms, `Intent-Stichwort ${capability.id} fehlt in public/llms.txt`).toContain(
          capability.intentKeyword
        );
      }
    }
  });
});

describe('validateExportedDatasets — Export-Audit & Drift-Erkennung', () => {
  it('besteht für einen vollständig und synchron generierten Export', () => {
    const outDir = createExportFixture('deadbee');
    expect(validateExportedDatasets(outDir)).toEqual([]);
  });

  it('meldet einen Fehler, wenn eine Datensatzdatei fehlt', () => {
    const outDir = createExportFixture('deadbee');
    rmSync(join(outDir, 'data', 'heater-catalog.json'));

    const findings = validateExportedDatasets(outDir);
    expect(findings.some((f) => f.severity === 'fehler' && f.rule === 'data-datei-fehlt')).toBe(true);
  });

  it('meldet einen Fehler bei ungültigem JSON', () => {
    const outDir = createExportFixture('deadbee');
    writeFileSync(join(outDir, 'data', 'templates.json'), '{ kaputt', 'utf8');

    const findings = validateExportedDatasets(outDir);
    expect(findings.some((f) => f.severity === 'fehler' && f.rule === 'data-json-ungueltig')).toBe(true);
  });

  it('meldet einen Fehler bei Schema- oder Konstanten-Drift gegenüber lib/', () => {
    const outDir = createExportFixture('deadbee');
    const filePath = join(outDir, 'data', 'cable-sizing-tables.json');
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as {
      constants: { DERATE_FACTOR: number };
    };
    parsed.constants.DERATE_FACTOR = 0.85;
    writeFileSync(filePath, JSON.stringify(parsed, null, 2), 'utf8');

    const findings = validateExportedDatasets(outDir);
    expect(findings.some((f) => f.severity === 'fehler' && f.rule === 'data-drift')).toBe(true);
  });

  it('meldet einen Fehler bei Drift in hardware-presets.json gegenüber HARDWARE_PRESETS', () => {
    const outDir = createExportFixture('deadbee');
    const filePath = join(outDir, 'data', 'hardware-presets.json');
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as {
      presets: Array<{ label: string }>;
    };
    parsed.presets[0]!.label = 'Veraltetes Preset';
    writeFileSync(filePath, JSON.stringify(parsed, null, 2), 'utf8');

    const findings = validateExportedDatasets(outDir);
    expect(
      findings.some((f) => f.severity === 'fehler' && f.rule === 'data-drift' && f.file === filePath)
    ).toBe(true);
  });

  it('meldet einen Fehler, wenn llms.txt oder llms-full.txt einen Datensatz nicht verlinkt', () => {
    const outDir = createExportFixture('deadbee');
    writeFileSync(join(outDir, 'llms.txt'), '# 12V-Planer\nOhne Datensatz-Links.\n', 'utf8');
    writeFileSync(join(outDir, 'llms-full.txt'), '# 12V-Planer\nOhne Datensatz-Links.\n', 'utf8');

    const findings = validateExportedDatasets(outDir);
    expect(findings.filter((f) => f.rule === 'llms-data-link-fehlt').length).toBe(DATA_FILE_NAMES.length);
    expect(findings.filter((f) => f.rule === 'llms-full-data-link-fehlt').length).toBe(
      DATA_FILE_NAMES.length
    );
    expect(findings.filter((f) => f.rule === 'llms-deep-link-fehlt').length).toBe(9);
  });

  it('meldet einen Fehler, wenn capabilities.json ein Werkzeug-deepLink weglässt', () => {
    const outDir = createExportFixture('deadbee');
    const filePath = join(outDir, 'data', 'capabilities.json');
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as {
      tools: Array<Record<string, unknown>>;
    };
    delete parsed.tools[0]?.['deepLink'];
    writeFileSync(filePath, JSON.stringify(parsed, null, 2), 'utf8');

    const findings = validateExportedDatasets(outDir);
    expect(findings.some((f) => f.severity === 'fehler' && f.rule === 'deep-link-capabilities-drift')).toBe(
      true
    );
  });
});
