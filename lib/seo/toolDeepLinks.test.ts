import { describe, expect, it } from 'vitest';

import { PLANNER_TEMPLATES, STARTER_TEMPLATE_ID } from '@/components/planner/templates';
import {
  parseHeizungQuery,
  parseSolarSizingQuery,
  serializeHeizungQuery,
} from '@/components/rechner/queryParams';
import { SYSTEM_VOLTAGES } from '@/lib/cableSizing';
import { DEFAULT_HEATER, HEATER_CATALOG } from '@/lib/heaterCatalog';
import {
  DEFAULT_HEIZUNG_INSULATION_THICKNESS_MM,
  HEIZUNG_INSULATION_THICKNESS_OPTIONS,
} from '@/lib/heizlast';
import { SITE_ORIGIN, siteUrl } from '@/lib/site';
import { DEFAULT_SOLAR_REGION_ID, DEFAULT_SUMMER_MONTH } from '@/lib/solarIrradiance';
import { vehicleTemplates } from '@/lib/vehicleTemplates';

import { CALCULATOR_DEEP_LINKS } from './llms';
import {
  CANONICAL_PLANNER_TEMPLATE_IDS,
  DEFAULT_ACTION_PLATFORMS,
  ELECTRICAL_CALCULATOR_DEEP_LINKS,
  EXAMPLE_PLANNER_TEMPLATE_ID,
  EXAMPLE_VEHICLE_TEMPLATE_ID,
  FLAGSHIP_TOOL_DEEP_LINKS,
  TOOL_DEEP_LINKS,
  VEHICLE_TEMPLATE_IDS,
  potentialActionInputForTool,
  toolDeepLinkById,
  toolDeepLinkByPath,
  toolDeepLinkExampleUrl,
  toolDeepLinkTemplateUrl,
  type ToolDeepLinkId,
} from './toolDeepLinks';

describe('lib/seo/toolDeepLinks — einheitliche Deep-Link-Registry', () => {
  it('deckt exakt die 9 kanonischen parametrisierten Werkzeuge ab (6 Rechner + 3 Flaggschiff-Tools)', () => {
    expect(TOOL_DEEP_LINKS).toHaveLength(9);
    expect(TOOL_DEEP_LINKS.map((spec) => spec.id)).toEqual([
      'cable-sizing',
      'voltage-drop',
      'battery-sizing',
      'solar-sizing',
      'inverter-sizing',
      'ladebooster-sizing',
      'heat-load',
      'wiring-planner',
      'roof-planner',
    ]);
    expect(ELECTRICAL_CALCULATOR_DEEP_LINKS).toHaveLength(6);
    expect(FLAGSHIP_TOOL_DEEP_LINKS).toHaveLength(3);
    expect(CALCULATOR_DEEP_LINKS).toBe(ELECTRICAL_CALCULATOR_DEEP_LINKS);
  });

  it('schließt die drei sekundären Einbettungsseiten explizit aus', () => {
    expect(toolDeepLinkByPath('/elektrik-planung/')).toBeUndefined();
    expect(toolDeepLinkByPath('/camper-elektrik/batterie/')).toBeUndefined();
    expect(toolDeepLinkByPath('/camper-elektrik/ladebooster/')).toBeUndefined();
  });

  it('dokumentiert loads[0].name in queryTemplate und queryParams des Wechselrichter-Rechners', () => {
    const inverterSpec = toolDeepLinkById('inverter-sizing');
    expect(inverterSpec.queryTemplate).toContain('loads[0].name={name}');
    expect(inverterSpec.queryParams).toContain('loads[0].name');
  });

  it('dokumentiert region und month im Solaranlagen-Rechner synchron zu parseSolarSizingQuery', () => {
    const solarSpec = toolDeepLinkById('solar-sizing');
    expect(solarSpec.queryTemplate).toContain('region={region}');
    expect(solarSpec.queryTemplate).toContain('month={month}');
    expect(solarSpec.queryParams).toEqual(expect.arrayContaining(['region', 'month']));
    expect(solarSpec.exampleQuery).not.toContain('yieldKwhPerKwpDay=3');

    const parsed = parseSolarSizingQuery(solarSpec.exampleQuery, SYSTEM_VOLTAGES);
    expect(parsed.region).toBe(DEFAULT_SOLAR_REGION_ID);
    expect(parsed.month).toBe(DEFAULT_SUMMER_MONTH);
    expect(parsed.yieldRaw).toBeUndefined();
    expect(parsed.energyRaw).toBe('1000');
  });

  it('hält heat-load Deep-Link-Parameter und Beispiel-Query exakt synchron zu parseHeizungQuery/serializeHeizungQuery', () => {
    const heatSpec = toolDeepLinkById('heat-load');
    const serialized = serializeHeizungQuery({
      vehicleId: EXAMPLE_VEHICLE_TEMPLATE_ID,
      heaterId: DEFAULT_HEATER.id,
      insulationThicknessMm: DEFAULT_HEIZUNG_INSULATION_THICKNESS_MM,
      tempInsideC: 20,
      tempOutsideC: -5,
      windowAreaM2: 2,
      insulationCoveragePercent: 80,
      quickHeat: false,
    });
    const serializedKeys = [...new URLSearchParams(serialized).keys()];

    expect([...heatSpec.queryParams]).toEqual(serializedKeys);
    for (const key of serializedKeys) {
      expect(heatSpec.queryTemplate).toContain(`${key}={${key}}`);
    }

    const parsed = parseHeizungQuery(
      heatSpec.exampleQuery,
      VEHICLE_TEMPLATE_IDS,
      HEATER_CATALOG.map((heater) => heater.id),
      HEIZUNG_INSULATION_THICKNESS_OPTIONS
    );
    expect(parsed.vehicleId).toBe(EXAMPLE_VEHICLE_TEMPLATE_ID);
    expect(parsed.heaterId).toBe(DEFAULT_HEATER.id);
    expect(parsed.insulationThicknessMm).toBe(DEFAULT_HEIZUNG_INSULATION_THICKNESS_MM);
    expect(parsed.tempInsideRaw).toBe('20');
    expect(parsed.tempOutsideRaw).toBe('-5');
    expect(parsed.windowAreaRaw).toBe('2');
    expect(parsed.insulationCoverageRaw).toBe('80');
    expect(parsed.quickHeat).toBe(false);

    const roundTripped = serializeHeizungQuery({
      vehicleId: parsed.vehicleId!,
      heaterId: parsed.heaterId!,
      insulationThicknessMm: parsed.insulationThicknessMm!,
      tempInsideC: Number(parsed.tempInsideRaw),
      tempOutsideC: Number(parsed.tempOutsideRaw),
      windowAreaM2: Number(parsed.windowAreaRaw),
      insulationCoveragePercent: Number(parsed.insulationCoverageRaw),
      quickHeat: parsed.quickHeat!,
    });
    expect(roundTripped).toBe(heatSpec.exampleQuery);
  });

  it('löst IDs und Pfade deterministisch auf und lehnt unbekannte IDs ab', () => {
    for (const spec of TOOL_DEEP_LINKS) {
      expect(toolDeepLinkById(spec.id)).toBe(spec);
      expect(toolDeepLinkByPath(spec.pagePath)).toBe(spec);
    }
    expect(() => toolDeepLinkById('unknown-tool' as ToolDeepLinkId)).toThrow(/Unbekannte Werkzeug-ID/);
  });

  it('hält Planer-Vorlagen-IDs und Fahrzeug-IDs exakt synchron mit den Laufzeit-Quellen', () => {
    expect([...CANONICAL_PLANNER_TEMPLATE_IDS]).toEqual(PLANNER_TEMPLATES.map((template) => template.id));
    expect(EXAMPLE_PLANNER_TEMPLATE_ID).toBe(STARTER_TEMPLATE_ID);
    expect(VEHICLE_TEMPLATE_IDS).toEqual(vehicleTemplates.map((template) => template.id));
    expect(VEHICLE_TEMPLATE_IDS).toContain(EXAMPLE_VEHICLE_TEMPLATE_ID);

    const plannerSpec = toolDeepLinkById('wiring-planner');
    expect(new URLSearchParams(plannerSpec.exampleQuery).get('template')).toBe(STARTER_TEMPLATE_ID);

    const roofSpec = toolDeepLinkById('roof-planner');
    expect(new URLSearchParams(roofSpec.exampleQuery).get('vehicle')).toBe(EXAMPLE_VEHICLE_TEMPLATE_ID);

    const heatSpec = toolDeepLinkById('heat-load');
    expect(new URLSearchParams(heatSpec.exampleQuery).get('vehicle')).toBe(EXAMPLE_VEHICLE_TEMPLATE_ID);
  });

  it('erzeugt SITE_ORIGIN-konforme urlTemplate-, Beispiel- und potentialAction-Objekte (mit und ohne basePath)', () => {
    for (const spec of TOOL_DEEP_LINKS) {
      const templateUrl = toolDeepLinkTemplateUrl(spec, '');
      const exampleUrl = toolDeepLinkExampleUrl(spec, '');
      expect(new URL(templateUrl).origin).toBe(SITE_ORIGIN);
      expect(new URL(exampleUrl).origin).toBe(SITE_ORIGIN);
      expect(templateUrl).toBe(`${siteUrl(spec.pagePath, '')}${spec.queryTemplate}`);
      expect(exampleUrl).toBe(`${siteUrl(spec.pagePath, '')}${spec.exampleQuery}`);

      const action = potentialActionInputForTool(spec, '/Camp');
      expect(action).toEqual({
        name: spec.actionName,
        urlTemplate: `${siteUrl(spec.pagePath, '/Camp')}${spec.queryTemplate}`,
        httpMethod: 'GET',
        actionPlatform: DEFAULT_ACTION_PLATFORMS,
      });
      expect(new URL(action.urlTemplate).origin).toBe(SITE_ORIGIN);
    }
  });
});
