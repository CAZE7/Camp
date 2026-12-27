import { describe, expect, it } from 'vitest';
import type { Edge, Node } from './graph';
import {
  calculateInverterDcInputCurrent,
  converterEfficiencyFraction,
  converterEfficiencyPercent,
  DEFAULT_CONVERTER_EFFICIENCY_FRACTION,
  DEFAULT_CONVERTER_EFFICIENCY_PERCENT,
  normalizeEfficiencyFraction,
  resolveConsumer230vEfficiency,
  resolveConsumer230vInverter,
  resolveConverterEfficiency,
} from './converterEfficiency';

const pos = { x: 0, y: 0 };

function makeNode(id: string, type: string, data: Record<string, unknown> = {}): Node {
  return { id, type, position: pos, data };
}

function makeEdge(id: string, source: string, target: string, extra: Partial<Edge> = {}): Edge {
  return { id, source, target, ...extra };
}

describe('lib/domain/converterEfficiency', () => {
  it('defines canonical defaults in percent and fraction for all converter kinds', () => {
    expect(DEFAULT_CONVERTER_EFFICIENCY_PERCENT).toEqual({
      inverter: 85,
      inverterCharger: 90,
      mpptController: 95,
      dcdcCharger: 90,
      acBatteryCharger: 90,
      charger: 90,
    });
    expect(DEFAULT_CONVERTER_EFFICIENCY_FRACTION).toEqual({
      inverter: 0.85,
      inverterCharger: 0.9,
      mpptController: 0.95,
      dcdcCharger: 0.9,
      acBatteryCharger: 0.9,
      charger: 0.9,
    });
  });

  it('normalizes legacy fractions (0, 1] and percentages (1, 100] consistently', () => {
    expect(resolveConverterEfficiency('inverter', 0.85)).toEqual({
      fraction: 0.85,
      percent: 85,
      isDefault: false,
    });
    expect(resolveConverterEfficiency('inverter', 92)).toEqual({
      fraction: 0.92,
      percent: 92,
      isDefault: false,
    });
    expect(resolveConverterEfficiency('mpptController', 98.5)).toEqual({
      fraction: 0.985,
      percent: 98.5,
      isDefault: false,
    });
    expect(resolveConverterEfficiency('dcdcCharger', 1)).toEqual({
      fraction: 1,
      percent: 100,
      isDefault: false,
    });
    expect(resolveConverterEfficiency('dcdcCharger', 100)).toEqual({
      fraction: 1,
      percent: 100,
      isDefault: false,
    });
    expect(converterEfficiencyFraction('inverter', 0.92)).toBeCloseTo(0.92, 6);
    expect(converterEfficiencyPercent('inverter', 0.92)).toBe(92);
  });

  it('falls back to canonical defaults and flags isDefault on missing or invalid values', () => {
    for (const bad of [undefined, null, 0, -10, 101, Number.NaN, Number.POSITIVE_INFINITY, '90']) {
      expect(resolveConverterEfficiency('inverter', bad)).toEqual({
        fraction: 0.85,
        percent: 85,
        isDefault: true,
      });
      expect(resolveConverterEfficiency('mpptController', bad)).toEqual({
        fraction: 0.95,
        percent: 95,
        isDefault: true,
      });
      expect(resolveConverterEfficiency('dcdcCharger', bad)).toEqual({
        fraction: 0.9,
        percent: 90,
        isDefault: true,
      });
      expect(resolveConverterEfficiency('acBatteryCharger', bad)).toEqual({
        fraction: 0.9,
        percent: 90,
        isDefault: true,
      });
      expect(resolveConverterEfficiency('charger', bad)).toEqual({
        fraction: 0.9,
        percent: 90,
        isDefault: true,
      });
    }
    expect(normalizeEfficiencyFraction(undefined, 0.88)).toBe(0.88);
  });

  it('computes inverter DC input current via shared helper', () => {
    expect(calculateInverterDcInputCurrent(1000, 12, 85)).toBeCloseTo(1000 / (12 * 0.85), 6);
    expect(calculateInverterDcInputCurrent(1000, 12, 92)).toBeCloseTo(1000 / (12 * 0.92), 6);
    expect(calculateInverterDcInputCurrent(1000, 12, 0.92)).toBeCloseTo(1000 / (12 * 0.92), 6);
    expect(calculateInverterDcInputCurrent(1000, 12, undefined)).toBeCloseTo(1000 / (12 * 0.85), 6);
    expect(calculateInverterDcInputCurrent(0, 12, 92)).toBe(0);
    expect(calculateInverterDcInputCurrent(1000, 0, 92)).toBe(0);
  });

  it('resolves consumer230v efficiency via explicit acSourceId', () => {
    const inv92 = makeNode('inv-1', 'inverter', { efficiency: 92 });
    const inv88 = makeNode('inv-2', 'inverter', { efficiency: 88 });
    const shore = makeNode('shore-1', 'shorePower', {});
    const load1 = makeNode('c1', 'consumer230v', { watts: 1000, acSourceId: 'inv-1' });
    const loadShore = makeNode('c2', 'consumer230v', { watts: 1000, acSourceId: 'shore-1' });
    const nodes = [inv92, inv88, shore, load1, loadShore];

    expect(resolveConsumer230vInverter(load1, nodes)?.id).toBe('inv-1');
    expect(resolveConsumer230vEfficiency(load1, nodes)).toEqual({
      fraction: 0.92,
      percent: 92,
      isDefault: false,
    });
    // Explicitly linked to shorePower → no inverter linked → fallback 85%
    expect(resolveConsumer230vInverter(loadShore, nodes)).toBeUndefined();
    expect(resolveConsumer230vEfficiency(loadShore, nodes)).toEqual({
      fraction: 0.85,
      percent: 85,
      isDefault: true,
    });
  });

  it('resolves consumer230v efficiency via connected AC island and excludes inverter ac_in', () => {
    const inv92 = makeNode('inv-1', 'inverter', { efficiency: 92 });
    const acBus = makeNode('bus-ac', 'busbar', {});
    const loadOnInv = makeNode('c-inv', 'consumer230v', { watts: 500 });
    const shore = makeNode('shore-1', 'shorePower', {});
    const loadOnShore = makeNode('c-shore', 'consumer230v', { watts: 500 });
    const isolated = makeNode('c-iso', 'consumer230v', { watts: 500 });

    const nodes = [inv92, acBus, loadOnInv, shore, loadOnShore, isolated];
    const edges: Edge[] = [
      makeEdge('e-out', 'inv-1', 'bus-ac', {
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V' },
      }),
      makeEdge('e-load', 'bus-ac', 'c-inv', {
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V' },
      }),
      // Shore feeds inverter ac_in and also feeds c-shore directly
      makeEdge('e-shore-inv', 'shore-1', 'inv-1', {
        sourceHandle: 'plus',
        targetHandle: 'ac_in',
        data: { edgeDomain: 'AC_230V' },
      }),
      makeEdge('e-shore-load', 'shore-1', 'c-shore', {
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V' },
      }),
    ];

    expect(resolveConsumer230vInverter(loadOnInv, nodes, edges)?.id).toBe('inv-1');
    expect(resolveConsumer230vEfficiency(loadOnInv, nodes, edges).fraction).toBeCloseTo(0.92, 6);

    // c-shore is upstream of inv-1's ac_in → should NOT match inv-1
    expect(resolveConsumer230vInverter(loadOnShore, nodes, edges)).toBeUndefined();
    expect(resolveConsumer230vEfficiency(loadOnShore, nodes, edges).isDefault).toBe(true);

    // Unconnected consumer falls back to 85%
    expect(resolveConsumer230vInverter(isolated, nodes, edges)).toBeUndefined();
    expect(resolveConsumer230vEfficiency(isolated, nodes, edges).fraction).toBe(0.85);
  });

  it('picks the conservative lowest-efficiency inverter deterministically when multiple inverters share an AC island', () => {
    const invA = makeNode('inv-a', 'inverter', { efficiency: 94 });
    const invB = makeNode('inv-b', 'inverter', { efficiency: 89 });
    const bus = makeNode('bus-ac', 'busbar', {});
    const load = makeNode('c1', 'consumer230v', { watts: 500 });
    const edges: Edge[] = [
      makeEdge('e1', 'inv-a', 'bus-ac', { sourceHandle: 'plus', data: { edgeDomain: 'AC_230V' } }),
      makeEdge('e2', 'inv-b', 'bus-ac', { sourceHandle: 'plus', data: { edgeDomain: 'AC_230V' } }),
      makeEdge('e3', 'bus-ac', 'c1', { sourceHandle: 'plus', data: { edgeDomain: 'AC_230V' } }),
    ];

    expect(resolveConsumer230vInverter(load, [invA, invB, bus, load], edges)?.id).toBe('inv-b');
    expect(resolveConsumer230vEfficiency(load, [invA, invB, bus, load], edges).fraction).toBeCloseTo(0.89, 6);
  });
});
