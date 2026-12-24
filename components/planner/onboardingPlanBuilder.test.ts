import { describe, expect, it } from 'vitest';
import { performAutoWiring } from '../../lib/autoWire';
import { nodesWithUniqueDesignators } from '../nodes/designatorModel';
import { buildOnboardingPlan, STROMQUELLEN, VERBRAUCHER } from './onboardingPlanBuilder';

describe('buildOnboardingPlan', () => {
  it('erzeugt die 12V-Kernkomponenten ohne ungeprüfte optionale Geräte bei leerer Auswahl', () => {
    const { nodes, summary } = buildOnboardingPlan({ sources: {}, consumers: {} });
    const types = nodes.map((node) => node.type);

    expect(summary.totalSelected).toBe(0);
    expect(summary.batteryCapacityAh).toBe(100);
    expect(types).toContain('battery');
    expect(types).toContain('busbar');
    expect(types).toContain('shunt');
    expect(types).toContain('fuse');
    expect(types).not.toContain('solar');
    expect(types).not.toContain('mpptController');
    expect(types).not.toContain('dcdcCharger');
    expect(types).not.toContain('shorePower');
    expect(types).not.toContain('acBatteryCharger');
    expect(types).not.toContain('consumer');
    expect(types).not.toContain('inverter');
  });

  it('mappt ausgewählte Stromquellen und Verbraucher exakt und verdrahtet alle Geräte über performAutoWiring', () => {
    const { nodes, summary } = buildOnboardingPlan({
      sources: { solar: true, booster: true },
      consumers: { kuehlschrank: true, licht: true, heizung: true },
    });

    expect(summary.batteryCapacityAh).toBe(100);
    expect(summary.coreAndSourceItems).toContain('MPPT Solarregler + 200W Solar');
    expect(summary.coreAndSourceItems).toContain('DC-DC Ladebooster 30A');
    expect(summary.consumerItems).toEqual(['Kompressorkühlschrank', 'LED-Beleuchtung', 'Standheizung']);

    const ids = nodes.map((node) => node.id);
    expect(ids).toContain('solar-1');
    expect(ids).toContain('mppt-1');
    expect(ids).toContain('starter-1');
    expect(ids).toContain('dcdc-1');
    expect(ids).toContain('cons-kuehlschrank');
    expect(ids).toContain('cons-licht');
    expect(ids).toContain('cons-heizung');
    // Unselected optional devices must not be present
    expect(ids).not.toContain('shore-1');
    expect(ids).not.toContain('ac-charger-1');
    expect(ids).not.toContain('cons-wasser');
    expect(ids).not.toContain('cons-laptop');

    const wired = performAutoWiring(nodesWithUniqueDesignators(nodes), []);
    expect(wired).not.toBeNull();
    const connectedIds = new Set(wired!.edges.flatMap((edge) => [edge.source, edge.target]));
    for (const node of wired!.nodes) {
      expect(connectedIds.has(node.id)).toBe(true);
    }
  });

  it('erzeugt bei Landstrom einen 230V-Ladepfad ohne fremde Autark-Geräte', () => {
    const { nodes, summary } = buildOnboardingPlan({
      sources: { landstrom: true },
      consumers: { kuehlschrank: true },
    });

    expect(summary.coreAndSourceItems).toContain('Landstrom 230V + 20A Ladegerät');
    expect(nodes.some((node) => node.type === 'shorePower')).toBe(true);
    expect(nodes.some((node) => node.type === 'acBatteryCharger')).toBe(true);
    expect(nodes.some((node) => node.type === 'inverter')).toBe(false);
    expect(nodes.some((node) => node.type === 'consumer230v')).toBe(false);
    expect(nodes.some((node) => node.type === 'solar')).toBe(false);

    const wired = performAutoWiring(nodesWithUniqueDesignators(nodes), []);
    expect(wired).not.toBeNull();
    const connectedIds = new Set(wired!.edges.flatMap((edge) => [edge.source, edge.target]));
    expect(connectedIds.has('shore-1')).toBe(true);
    expect(connectedIds.has('ac-charger-1')).toBe(true);
    expect(connectedIds.has('cons-kuehlschrank')).toBe(true);
    // Shore power -> AC charger 230V edge must exist
    expect(
      wired!.edges.some(
        (edge) =>
          edge.source === 'shore-1' && edge.target === 'ac-charger-1' && edge.data?.edgeDomain === 'AC_230V'
      )
    ).toBe(true);
  });

  it('dimensioniert bei hohem Tagesbedarf auf 200Ah LiFePO4 und verdrahtet alle Optionen fehlerfrei', () => {
    const allSources = Object.fromEntries(STROMQUELLEN.map((item) => [item.id, true]));
    const allConsumers = Object.fromEntries(VERBRAUCHER.map((item) => [item.id, true]));

    const { nodes, summary } = buildOnboardingPlan({
      sources: allSources,
      consumers: allConsumers,
    });

    expect(summary.batteryCapacityAh).toBe(200);
    expect(summary.dailyDemandWh).toBeGreaterThan(600);
    expect(summary.consumerItems).toHaveLength(VERBRAUCHER.length);

    const wired = performAutoWiring(nodesWithUniqueDesignators(nodes), []);
    expect(wired).not.toBeNull();
    const connectedIds = new Set(wired!.edges.flatMap((edge) => [edge.source, edge.target]));
    for (const node of wired!.nodes) {
      expect(connectedIds.has(node.id)).toBe(true);
    }
  });
});
