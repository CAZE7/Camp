/**
 * lib/seo/toolDeepLinks.ts — Einheitliche Deep-Link-Registry für alle neun
 * kanonischen parametrisierten Werkzeuge (6 Elektro-Rechner + 3 Flaggschiff-Tools).
 *
 * Eine einzige Quelle für:
 *   - Schema.org `WebApplication.potentialAction` (`UseAction` + `EntryPoint`),
 *   - `public/llms.txt` (Abschnitt für KI-Assistenten),
 *   - `public/data/capabilities.json` (`calculators[].deepLink` & `tools[].deepLink`),
 *   - Export-Prüfungen (`scripts/seo/auditExport.ts`, `scripts/data/datasets.ts`).
 *
 * Kein React, keine App- oder Komponenten-Importe — ADR-0008 (`libBoundary.test.ts`)
 * bleibt strikt eingehalten.
 */

import { DEFAULT_HEATER } from '../heaterCatalog';
import { DEFAULT_HEIZUNG_INSULATION_THICKNESS_MM } from '../heizlast';
import { SITE_BASE_PATH, siteUrl } from '../site';
import { vehicleTemplates } from '../vehicleTemplates';

/** Kanonische Starter-Schaltplan-Vorlagen-IDs (synchron mit `components/planner/templates.ts`, geprüft in CI). */
export const CANONICAL_PLANNER_TEMPLATE_IDS = [
  'minimalist',
  'kastenwagen',
  'autark',
  'autark-24v',
  'autark-48v',
  'nvs-230v',
  'ebl-retrofit',
  'powerstation-hybrid',
] as const;

export type CanonicalPlannerTemplateId = (typeof CANONICAL_PLANNER_TEMPLATE_IDS)[number];

/** Standard-Vorlage für Beispiel-Deep-Links in den Schaltplan-Planer (`?template=kastenwagen`). */
export const EXAMPLE_PLANNER_TEMPLATE_ID: CanonicalPlannerTemplateId = 'kastenwagen';

/** Alle gültigen Fahrzeug-Vorlagen-IDs direkt aus `lib/vehicleTemplates.ts`. */
export const VEHICLE_TEMPLATE_IDS: readonly string[] = vehicleTemplates.map((template) => template.id);

/** Beispiel-Fahrzeug-ID für Dach-Planer und Heizlast-Rechner (`?vehicle=ducato-l2h2`). */
export const EXAMPLE_VEHICLE_TEMPLATE_ID = (() => {
  const preferred = 'ducato-l2h2';
  const match = vehicleTemplates.find((template) => template.id === preferred);
  if (!match) {
    throw new Error(`Beispiel-Fahrzeug "${preferred}" fehlt in lib/vehicleTemplates.ts.`);
  }
  return match.id;
})();

/** Standard-Plattformen für Schema.org `EntryPoint.actionPlatform` (Text-Werte ohne fremde URL-Origin). */
export const DEFAULT_ACTION_PLATFORMS = ['DesktopWebPlatform', 'MobileWebPlatform'] as const;

export type ToolDeepLinkKind = 'calculator' | 'flagship';

export type ToolDeepLinkId =
  | 'cable-sizing'
  | 'voltage-drop'
  | 'battery-sizing'
  | 'solar-sizing'
  | 'inverter-sizing'
  | 'ladebooster-sizing'
  | 'heat-load'
  | 'wiring-planner'
  | 'roof-planner';

export interface ToolDeepLinkSpec {
  readonly id: ToolDeepLinkId;
  readonly kind: ToolDeepLinkKind;
  readonly name: string;
  readonly pagePath: string;
  readonly queryTemplate: string;
  readonly exampleQuery: string;
  readonly queryParams: readonly string[];
  readonly actionName: string;
  readonly actionPlatform: readonly string[];
  readonly parameterSourceDataset?: '/data/templates.json' | '/data/heater-catalog.json';
}

export interface WebApplicationPotentialActionInput {
  readonly name?: string;
  readonly urlTemplate: string;
  readonly httpMethod?: 'GET';
  readonly actionPlatform?: readonly string[];
}

/**
 * Alle neun kanonischen parametrisierten Werkzeuge der Auslieferung.
 *
 * Die drei sekundären Einbettungsseiten (`/elektrik-planung/`,
 * `/camper-elektrik/batterie/` und `/camper-elektrik/ladebooster/`) stehen
 * bewusst NICHT in dieser Liste, damit KI-Assistenten und Schema.org-Consumer
 * immer auf die kanonische Einzel-URL routen.
 */
export const TOOL_DEEP_LINKS = [
  {
    id: 'cable-sizing',
    kind: 'calculator',
    name: 'Kabelquerschnitt- & Sicherungsrechner',
    pagePath: '/camper-elektrik/kabelquerschnitt/',
    queryTemplate: '?currentA={currentA}&lengthM={lengthM}&systemVoltageV={systemVoltageV}',
    exampleQuery: '?currentA=15&lengthM=6&systemVoltageV=12',
    queryParams: ['currentA', 'lengthM', 'systemVoltageV'] as const,
    actionName: 'Kabelquerschnitt und Sicherung berechnen',
    actionPlatform: DEFAULT_ACTION_PLATFORMS,
  },
  {
    id: 'voltage-drop',
    kind: 'calculator',
    name: 'Spannungsabfall-Rechner',
    pagePath: '/rechner/spannungsabfall-12v/',
    queryTemplate:
      '?currentA={currentA}&lengthM={lengthM}&crossSectionMm2={crossSectionMm2}&systemVoltageV={systemVoltageV}',
    exampleQuery: '?currentA=10&lengthM=5&crossSectionMm2=4&systemVoltageV=12',
    queryParams: ['currentA', 'lengthM', 'crossSectionMm2', 'systemVoltageV'] as const,
    actionName: 'Spannungsabfall berechnen',
    actionPlatform: DEFAULT_ACTION_PLATFORMS,
  },
  {
    id: 'battery-sizing',
    kind: 'calculator',
    name: 'Batteriekapazitäts-Rechner',
    pagePath: '/rechner/batteriekapazitaet/',
    queryTemplate:
      '?dailyEnergyWh={dailyEnergyWh}&autonomyDays={autonomyDays}&systemVoltageV={systemVoltageV}&chemistry={chemistry}&reservePercent={reservePercent}',
    exampleQuery: '?dailyEnergyWh=1000&autonomyDays=2&systemVoltageV=12&chemistry=LiFePO4&reservePercent=10',
    queryParams: ['dailyEnergyWh', 'autonomyDays', 'systemVoltageV', 'chemistry', 'reservePercent'] as const,
    actionName: 'Batteriekapazität berechnen',
    actionPlatform: DEFAULT_ACTION_PLATFORMS,
  },
  {
    id: 'solar-sizing',
    kind: 'calculator',
    name: 'Solaranlagen-Rechner',
    pagePath: '/rechner/solaranlage/',
    queryTemplate:
      '?dailyEnergyWh={dailyEnergyWh}&region={region}&month={month}&yieldKwhPerKwpDay={yieldKwhPerKwpDay}&systemVoltageV={systemVoltageV}&panelWatts={panelWatts}&winterDesign={winterDesign}&deratePercent={deratePercent}',
    exampleQuery:
      '?dailyEnergyWh=1000&region=central_europe&month=6&systemVoltageV=12&panelWatts=200&deratePercent=10',
    queryParams: [
      'dailyEnergyWh',
      'region',
      'month',
      'yieldKwhPerKwpDay',
      'systemVoltageV',
      'panelWatts',
      'winterDesign',
      'deratePercent',
    ] as const,
    actionName: 'Solaranlage dimensionieren',
    actionPlatform: DEFAULT_ACTION_PLATFORMS,
  },
  {
    id: 'inverter-sizing',
    kind: 'calculator',
    name: 'Wechselrichter-Rechner',
    pagePath: '/rechner/wechselrichter/',
    queryTemplate:
      '?systemVoltageV={systemVoltageV}&loads[0].name={name}&loads[0].watts={watts}&loads[0].loadCategory={loadCategory}&loads[0].surgeMultiplier={surgeMultiplier}',
    exampleQuery:
      '?systemVoltageV=12&loads[0].watts=1000&loads[0].loadCategory=resistive&loads[1].watts=120&loads[1].loadCategory=compressor',
    queryParams: [
      'systemVoltageV',
      'loads[0].name',
      'loads[0].watts',
      'loads[0].loadCategory',
      'loads[0].surgeMultiplier',
    ] as const,
    actionName: 'Wechselrichter dimensionieren',
    actionPlatform: DEFAULT_ACTION_PLATFORMS,
  },
  {
    id: 'ladebooster-sizing',
    kind: 'calculator',
    name: 'Ladestrom-Rechner (Ladebooster)',
    pagePath: '/rechner/ladebooster/',
    queryTemplate:
      '?batteryAh={batteryAh}&chemistry={chemistry}&driveHours={driveHours}&alternatorA={alternatorA}',
    exampleQuery: '?batteryAh=330&chemistry=lifepo4&driveHours=5&alternatorA=180',
    queryParams: ['batteryAh', 'chemistry', 'driveHours', 'alternatorA'] as const,
    actionName: 'Ladebooster-Ladestrom und Lichtmaschinenlast berechnen',
    actionPlatform: DEFAULT_ACTION_PLATFORMS,
  },
  {
    id: 'heat-load',
    kind: 'flagship',
    name: 'Heizlast-Rechner Camper',
    pagePath: '/tools/heizung/',
    queryTemplate:
      '?vehicle={vehicle}&heater={heater}&insulationThicknessMm={insulationThicknessMm}&tempInsideC={tempInsideC}&tempOutsideC={tempOutsideC}&windowAreaM2={windowAreaM2}&insulationCoveragePercent={insulationCoveragePercent}&quickHeat={quickHeat}',
    exampleQuery: `?vehicle=${EXAMPLE_VEHICLE_TEMPLATE_ID}&heater=${DEFAULT_HEATER.id}&insulationThicknessMm=${DEFAULT_HEIZUNG_INSULATION_THICKNESS_MM}&tempInsideC=20&tempOutsideC=-5&windowAreaM2=2&insulationCoveragePercent=80&quickHeat=false`,
    queryParams: [
      'vehicle',
      'heater',
      'insulationThicknessMm',
      'tempInsideC',
      'tempOutsideC',
      'windowAreaM2',
      'insulationCoveragePercent',
      'quickHeat',
    ] as const,
    actionName: 'Camper-Heizlast für Fahrzeug berechnen',
    actionPlatform: DEFAULT_ACTION_PLATFORMS,
    parameterSourceDataset: '/data/heater-catalog.json',
  },
  {
    id: 'wiring-planner',
    kind: 'flagship',
    name: '12V-Planer (Schaltplan-Editor)',
    pagePath: '/planer/',
    queryTemplate: '?template={template}',
    exampleQuery: `?template=${EXAMPLE_PLANNER_TEMPLATE_ID}`,
    queryParams: ['template'] as const,
    actionName: 'Camper-Schaltplan aus Vorlage öffnen',
    actionPlatform: DEFAULT_ACTION_PLATFORMS,
    parameterSourceDataset: '/data/templates.json',
  },
  {
    id: 'roof-planner',
    kind: 'flagship',
    name: 'Dach-Planer',
    pagePath: '/tools/dach/',
    queryTemplate: '?vehicle={vehicle}',
    exampleQuery: `?vehicle=${EXAMPLE_VEHICLE_TEMPLATE_ID}`,
    queryParams: ['vehicle'] as const,
    actionName: 'Dachbelegung für Fahrzeug planen',
    actionPlatform: DEFAULT_ACTION_PLATFORMS,
    parameterSourceDataset: '/data/heater-catalog.json',
  },
] as const satisfies readonly ToolDeepLinkSpec[];

/** Die sechs eigenständigen Elektro-Rechner (abgeleitet für `CALCULATOR_DEEP_LINKS`). */
export const ELECTRICAL_CALCULATOR_DEEP_LINKS = TOOL_DEEP_LINKS.filter(
  (spec): spec is Extract<(typeof TOOL_DEEP_LINKS)[number], { kind: 'calculator' }> =>
    spec.kind === 'calculator'
);

/** Die drei Flaggschiff-Werkzeuge (`/planer/`, `/tools/dach/`, `/tools/heizung/`). */
export const FLAGSHIP_TOOL_DEEP_LINKS = TOOL_DEEP_LINKS.filter(
  (spec): spec is Extract<(typeof TOOL_DEEP_LINKS)[number], { kind: 'flagship' }> => spec.kind === 'flagship'
);

const BY_ID = new Map<ToolDeepLinkId, ToolDeepLinkSpec>(TOOL_DEEP_LINKS.map((spec) => [spec.id, spec]));
const BY_PATH = new Map<string, ToolDeepLinkSpec>(TOOL_DEEP_LINKS.map((spec) => [spec.pagePath, spec]));

/** Liefert die Deep-Link-Spezifikation zu einer bekannten Werkzeug-ID. */
export function toolDeepLinkById(id: ToolDeepLinkId): ToolDeepLinkSpec {
  const spec = BY_ID.get(id);
  if (!spec) {
    throw new Error(`Unbekannte Werkzeug-ID in toolDeepLinks: "${id}".`);
  }
  return spec;
}

/** Liefert die Deep-Link-Spezifikation zu einem kanonischen Seitenpfad (oder `undefined`). */
export function toolDeepLinkByPath(path: string): ToolDeepLinkSpec | undefined {
  return BY_PATH.get(path);
}

/** Baut die vollständige URL-Vorlage (`urlTemplate` / `deepLink.template`) auf `SITE_ORIGIN`. */
export function toolDeepLinkTemplateUrl(
  spec: Pick<ToolDeepLinkSpec, 'pagePath' | 'queryTemplate'>,
  basePath: string = SITE_BASE_PATH
): string {
  return `${siteUrl(spec.pagePath, basePath)}${spec.queryTemplate}`;
}

/** Baut die vollständige Beispiel-URL (`deepLink.exampleUrl`) auf `SITE_ORIGIN`. */
export function toolDeepLinkExampleUrl(
  spec: Pick<ToolDeepLinkSpec, 'pagePath' | 'exampleQuery'>,
  basePath: string = SITE_BASE_PATH
): string {
  return `${siteUrl(spec.pagePath, basePath)}${spec.exampleQuery}`;
}

/** Erzeugt die `potentialAction`-Eingabe für `webApplicationNode` aus einem Registry-Eintrag. */
export function potentialActionInputForTool(
  spec: ToolDeepLinkSpec,
  basePath: string = SITE_BASE_PATH
): WebApplicationPotentialActionInput {
  return {
    name: spec.actionName,
    urlTemplate: toolDeepLinkTemplateUrl(spec, basePath),
    httpMethod: 'GET',
    actionPlatform: spec.actionPlatform,
  };
}
