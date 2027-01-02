import { describe, expect, it } from 'vitest';

import type { CableEdgeData } from '../domain/cableEdgeData';
import type { Edge, Node } from '../domain/graph';
import {
  classifyConverterHandleSide,
  resolveDcdcSideVoltages,
  resolveDcVoltageIslands,
} from './dcVoltageIslands';

function makeNode(id: string, type: string, data: Record<string, unknown> = {}): Node {
  return { id, type, position: { x: 0, y: 0 }, data };
}

function makeEdge(
  id: string,
  source: string,
  target: string,
  sourceHandle = 'plus',
  targetHandle = 'plus',
  data: Partial<CableEdgeData> = {}
): Edge<CableEdgeData> {
  return {
    id,
    source,
    target,
    sourceHandle,
    targetHandle,
    data: { edgeDomain: 'DC_12V', ...data } as CableEdgeData,
  };
}

describe('lib/electricalGraph/dcVoltageIslands', () => {
  it('trennt 12-V-Starter- und 48-V-Aufbauinsel am DC-DC-Ladebooster', () => {
    const nodes: Node[] = [
      makeNode('starter', 'battery', {
        label: 'Starterbatterie',
        role: 'starter',
        nominalVoltage: 12,
        capacity: 80,
        chemistry: 'AGM',
      }),
      makeNode('house', 'battery', {
        label: '48V Aufbaubank',
        role: 'house',
        nominalVoltage: 51.2,
        capacity: 100,
        chemistry: 'LiFePO4',
      }),
      makeNode('dcdc', 'dcdcCharger', { label: 'Orion 12/48', amps: 15 }),
      makeNode('radio', 'consumer', { label: 'Radio', watts: 60 }),
      makeNode('fridge', 'consumer', { label: 'Kühlschrank', watts: 60 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('e-st-dcdc', 'starter', 'dcdc', 'plus', 'plus'),
      makeEdge('e-st-radio', 'starter', 'radio', 'plus', 'plus'),
      makeEdge('e-dcdc-house', 'dcdc', 'house', 'plus', 'plus'),
      makeEdge('e-house-fridge', 'house', 'fridge', 'plus', 'plus'),
    ];

    const model = resolveDcVoltageIslands(nodes, edges);
    expect(model.islands).toHaveLength(2);

    const starterIslandId = model.islandIdByEdgeId.get('e-st-radio')!;
    const houseIslandId = model.islandIdByEdgeId.get('e-house-fridge')!;
    expect(starterIslandId).not.toBe(houseIslandId);

    const starterIsland = model.islandById.get(starterIslandId)!;
    const houseIsland = model.islandById.get(houseIslandId)!;

    expect(starterIsland.status).toBe('resolved');
    expect(starterIsland.nominalVoltageV).toBe(12);
    expect(starterIsland.role).toBe('starter');
    expect(starterIsland.supplyingBank?.batteryIds).toEqual(['starter']);

    expect(houseIsland.status).toBe('resolved');
    expect(houseIsland.nominalVoltageV).toBe(51.2);
    expect(houseIsland.role).toBe('house');
    expect(houseIsland.supplyingBank?.batteryIds).toEqual(['house']);

    expect(model.islandIdByEdgeId.get('e-st-dcdc')).toBe(starterIslandId);
    expect(model.islandIdByEdgeId.get('e-dcdc-house')).toBe(houseIslandId);
    expect(model.converterInputIslandId.get('dcdc')).toBe(starterIslandId);
    expect(model.converterOutputIslandId.get('dcdc')).toBe(houseIslandId);
  });

  it('nutzt den Chemie-Default (12,0 V) für AGM-Starterbatterie ohne explizites nominalVoltage trotz 48-V-Aufbaubank', () => {
    const nodes: Node[] = [
      makeNode('starter', 'battery', { label: 'Starter', role: 'starter', capacity: 80, chemistry: 'AGM' }),
      makeNode('house', 'battery', {
        label: 'Haus',
        role: 'house',
        nominalVoltage: 51.2,
        capacity: 100,
        chemistry: 'LiFePO4',
      }),
      makeNode('dcdc', 'dcdcCharger', { label: 'Booster', amps: 15 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('e-in', 'starter', 'dcdc', 'plus', 'plus'),
      makeEdge('e-out', 'dcdc', 'house', 'plus', 'plus'),
    ];

    const model = resolveDcVoltageIslands(nodes, edges);
    const starterIsland = model.islandById.get(model.islandIdByEdgeId.get('e-in')!)!;
    const houseIsland = model.islandById.get(model.islandIdByEdgeId.get('e-out')!)!;
    expect(starterIsland.nominalVoltageV).toBe(12.0);
    expect(houseIsland.nominalVoltageV).toBe(51.2);
  });

  it('verschmilzt Plus-Inseln nicht über eine gemeinsame Minus-Sammelschiene oder Fahrzeugmasse und ordnet Minus-Rückleitungen zu', () => {
    const nodes: Node[] = [
      makeNode('starter', 'battery', {
        label: 'Starter',
        role: 'starter',
        nominalVoltage: 12,
        capacity: 80,
        chemistry: 'AGM',
      }),
      makeNode('house', 'battery', {
        label: 'Haus',
        role: 'house',
        nominalVoltage: 51.2,
        capacity: 100,
        chemistry: 'LiFePO4',
      }),
      makeNode('dcdc', 'dcdcCharger', { label: 'Booster', amps: 15 }),
      makeNode('radio', 'consumer', { label: 'Radio', watts: 60 }),
      makeNode('fridge', 'consumer', { label: 'Kühlschrank', watts: 60 }),
      makeNode('shunt', 'shunt', { label: 'Smart Shunt', rating: 500 }),
      makeNode('neg-bus', 'busbar', { label: 'Gemeinsame Minus-Schiene', role: 'negative' }),
      makeNode('chassis', 'ground', { label: 'Fahrzeugmasse' }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('e-st-dcdc', 'starter', 'dcdc', 'plus', 'plus'),
      makeEdge('e-st-radio', 'starter', 'radio', 'plus', 'plus'),
      makeEdge('e-dcdc-house', 'dcdc', 'house', 'plus', 'plus'),
      makeEdge('e-house-fridge', 'house', 'fridge', 'plus', 'plus'),
      // Gemeinsame Minus-Infrastruktur
      makeEdge('e-st-neg', 'starter', 'neg-bus', 'minus', 'minus'),
      makeEdge('e-radio-neg', 'radio', 'neg-bus', 'minus', 'minus'),
      makeEdge('e-house-shunt', 'house', 'shunt', 'minus', 'minus'),
      makeEdge('e-shunt-neg', 'shunt', 'neg-bus', 'minus', 'minus'),
      makeEdge('e-fridge-neg', 'fridge', 'neg-bus', 'minus', 'minus'),
      makeEdge('e-neg-chassis', 'neg-bus', 'chassis', 'minus', 'minus'),
    ];

    const model = resolveDcVoltageIslands(nodes, edges);
    const starterIslandId = model.islandIdByEdgeId.get('e-st-radio')!;
    const houseIslandId = model.islandIdByEdgeId.get('e-house-fridge')!;

    expect(starterIslandId).not.toBe(houseIslandId);
    // Rückleitungen erben ihre jeweilige Insel
    expect(model.islandIdByEdgeId.get('e-st-neg')).toBe(starterIslandId);
    expect(model.islandIdByEdgeId.get('e-radio-neg')).toBe(starterIslandId);
    expect(model.islandIdByEdgeId.get('e-house-shunt')).toBe(houseIslandId);
    expect(model.islandIdByEdgeId.get('e-shunt-neg')).toBe(houseIslandId);
    expect(model.islandIdByEdgeId.get('e-fridge-neg')).toBe(houseIslandId);
    // Shunt gehört eindeutig zur Haus-Insel, geteilte Sammelschiene & Masse bleiben geteilt
    expect(model.islandIdByNodeId.get('shunt')).toBe(houseIslandId);
    expect(model.islandIdByNodeId.get('neg-bus')).toBeUndefined();
    expect(model.islandIdByNodeId.get('chassis')).toBeUndefined();
    expect(model.islandIdByEdgeId.get('e-neg-chassis')).toBeUndefined();
  });

  it('markiert gemeinsame Minus-Sammelschiene auch bei asymmetrischer Hop-Tiefe (Haus-Shunt) und löst explizite Wandler-Minus-Handles auf', () => {
    const nodes: Node[] = [
      makeNode('starter', 'battery', {
        label: 'Starter',
        role: 'starter',
        nominalVoltage: 12,
        capacity: 80,
        chemistry: 'AGM',
      }),
      makeNode('house', 'battery', {
        label: '48V Aufbaubank',
        role: 'house',
        nominalVoltage: 51.2,
        capacity: 100,
        chemistry: 'LiFePO4',
      }),
      makeNode('dcdc', 'dcdcCharger', { label: 'Orion 12/48', amps: 15 }),
      makeNode('shunt', 'shunt', { label: 'Haus-Shunt', rating: 500 }),
      makeNode('negBus', 'busbar', { label: 'Gemeinsame Minus-Schiene', role: 'negative' }),
    ];
    // Keine direkten Haus-Verbraucher an negBus: Starter liegt 1 Hop von negBus,
    // Aufbaubatterie 2 Hops über den Shunt.
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('e_st_dcdc', 'starter', 'dcdc', 'plus', 'dc_in_plus'),
      makeEdge('e_dcdc_house', 'dcdc', 'house', 'dc_out_plus', 'plus'),
      makeEdge('e_st_neg', 'starter', 'negBus', 'minus', 'minus'),
      makeEdge('e_house_shunt', 'house', 'shunt', 'minus', 'minus'),
      makeEdge('e_shunt_neg', 'shunt', 'negBus', 'minus', 'minus'),
      makeEdge('e_in_m', 'dcdc', 'negBus', 'dc_in_minus', 'minus'),
      makeEdge('e_out_m', 'dcdc', 'negBus', 'dc_out_minus', 'minus'),
    ];

    const model = resolveDcVoltageIslands(nodes, edges);
    const starterIslandId = model.islandIdByEdgeId.get('e_st_dcdc')!;
    const houseIslandId = model.islandIdByEdgeId.get('e_dcdc_house')!;

    expect(starterIslandId).not.toBe(houseIslandId);
    expect(model.islandById.get(starterIslandId)?.nominalVoltageV).toBe(12);
    expect(model.islandById.get(houseIslandId)?.nominalVoltageV).toBe(51.2);

    // Gemeinsame Minus-Sammelschiene bleibt geteilt, Shunt & Shunt-Kabel gehören zu 51,2 V
    expect(model.islandIdByNodeId.get('negBus')).toBeUndefined();
    expect(model.islandIdByNodeId.get('shunt')).toBe(houseIslandId);
    expect(model.islandIdByEdgeId.get('e_house_shunt')).toBe(houseIslandId);
    expect(model.islandIdByEdgeId.get('e_shunt_neg')).toBe(houseIslandId);
    expect(model.islandIdByEdgeId.get('e_st_neg')).toBe(starterIslandId);
    // Explizite Wandler-Minus-Kabel erben ihre jeweilige Wandlerseite
    expect(model.islandIdByEdgeId.get('e_in_m')).toBe(starterIslandId);
    expect(model.islandIdByEdgeId.get('e_out_m')).toBe(houseIslandId);
  });

  it('erkennt asymmetrische gemeinsame Minus-Sammelschiene auch ohne Wandler-Minuskabel', () => {
    const nodes: Node[] = [
      makeNode('starter', 'battery', {
        label: 'Starter',
        role: 'starter',
        nominalVoltage: 12,
        capacity: 80,
        chemistry: 'AGM',
      }),
      makeNode('house', 'battery', {
        label: '48V Aufbaubank',
        role: 'house',
        nominalVoltage: 51.2,
        capacity: 100,
        chemistry: 'LiFePO4',
      }),
      makeNode('dcdc', 'dcdcCharger', { label: 'Orion 12/48', amps: 15 }),
      makeNode('shunt', 'shunt', { label: 'Haus-Shunt', rating: 500 }),
      makeNode('negBus', 'busbar', { label: 'Gemeinsame Minus-Schiene', role: 'negative' }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('e_st_dcdc', 'starter', 'dcdc', 'plus', 'dc_in_plus'),
      makeEdge('e_dcdc_house', 'dcdc', 'house', 'dc_out_plus', 'plus'),
      makeEdge('e_st_neg', 'starter', 'negBus', 'minus', 'minus'),
      makeEdge('e_house_shunt', 'house', 'shunt', 'minus', 'minus'),
      makeEdge('e_shunt_neg', 'shunt', 'negBus', 'minus', 'minus'),
    ];

    const model = resolveDcVoltageIslands(nodes, edges);
    const starterIslandId = model.islandIdByEdgeId.get('e_st_dcdc')!;
    const houseIslandId = model.islandIdByEdgeId.get('e_dcdc_house')!;

    expect(model.islandIdByNodeId.get('negBus')).toBeUndefined();
    expect(model.islandIdByNodeId.get('shunt')).toBe(houseIslandId);
    expect(model.islandIdByEdgeId.get('e_shunt_neg')).toBe(houseIslandId);
    expect(model.islandIdByEdgeId.get('e_st_neg')).toBe(starterIslandId);
  });

  it('lässt einen Nicht-Sammelpunkt (Shunt) geteilt, wenn zwei Inseln direkt darauf treffen, und lässt generische Wandler-Minus-Kanten zu geteilten Schienen unzugeordnet', () => {
    const nodes: Node[] = [
      makeNode('starter', 'battery', {
        label: 'Starter',
        role: 'starter',
        nominalVoltage: 12,
        capacity: 80,
        chemistry: 'AGM',
      }),
      makeNode('house', 'battery', {
        label: '48V Aufbaubank',
        role: 'house',
        nominalVoltage: 51.2,
        capacity: 100,
        chemistry: 'LiFePO4',
      }),
      makeNode('dcdc', 'dcdcCharger', { label: 'Orion 12/48', amps: 15 }),
      makeNode('sharedShunt', 'shunt', { label: 'Direkt geteilter Shunt', rating: 500 }),
      makeNode('negBus', 'busbar', { label: 'Gemeinsame Minus-Schiene', role: 'negative' }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('e_st_dcdc', 'starter', 'dcdc', 'plus', 'dc_in_plus'),
      makeEdge('e_dcdc_house', 'dcdc', 'house', 'dc_out_plus', 'plus'),
      // Zwei Inseln treffen direkt am Shunt aufeinander
      makeEdge('e_st_shunt', 'starter', 'sharedShunt', 'minus', 'minus'),
      makeEdge('e_house_shunt', 'house', 'sharedShunt', 'minus', 'minus'),
      // Gemeinsame Schiene + generisches Wandler-Minus-Handle
      makeEdge('e_st_neg', 'starter', 'negBus', 'minus', 'minus'),
      makeEdge('e_house_neg', 'house', 'negBus', 'minus', 'minus'),
      makeEdge('e_dcdc_generic_neg', 'dcdc', 'negBus', 'minus', 'minus'),
    ];

    const model = resolveDcVoltageIslands(nodes, edges);
    expect(model.islandIdByNodeId.get('sharedShunt')).toBeUndefined();
    expect(model.islandIdByNodeId.get('negBus')).toBeUndefined();
    expect(model.islandIdByEdgeId.get('e_dcdc_generic_neg')).toBeUndefined();
  });

  it('stoppt an inverter, mpptController und acBatteryCharger und ordnet deren DC-Seite eindeutig zu', () => {
    const nodes: Node[] = [
      makeNode('house', 'battery', {
        label: 'Haus',
        role: 'house',
        nominalVoltage: 25.6,
        capacity: 100,
        chemistry: 'LiFePO4',
      }),
      makeNode('inv', 'inverter', { label: 'WR', continuousPower: 1000 }),
      makeNode('mppt', 'mpptController', { label: 'MPPT', amps: 30 }),
      makeNode('acChg', 'acBatteryCharger', { label: 'AC-Lader', amps: 20 }),
      makeNode('pv', 'solar', { label: 'PV', watts: 400 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('e-house-inv', 'house', 'inv', 'plus', 'plus'),
      makeEdge('e-mppt-house', 'mppt', 'house', 'plus', 'plus'),
      makeEdge('e-ac-house', 'acChg', 'house', 'plus', 'plus'),
      makeEdge('e-pv-mppt', 'pv', 'mppt', 'plus', 'plus', { edgeDomain: 'Solar' }),
    ];

    const model = resolveDcVoltageIslands(nodes, edges);
    const houseIslandId = model.islandIdByEdgeId.get('e-house-inv')!;
    expect(model.islandIdByNodeId.get('inv')).toBe(houseIslandId);
    expect(model.islandIdByNodeId.get('mppt')).toBe(houseIslandId);
    expect(model.islandIdByNodeId.get('acChg')).toBe(houseIslandId);
    expect(model.islandById.get(houseIslandId)?.nominalVoltageV).toBe(25.6);
    // Solar-Kante gehört keiner DC-Insel an
    expect(model.islandIdByEdgeId.get('e-pv-mppt')).toBeUndefined();
  });

  it('meldet voltage-conflict (nominalVoltageV = null) bei gemischten Batteriespannungen in derselben Insel', () => {
    const nodes: Node[] = [
      makeNode('b1', 'battery', {
        label: '12V',
        role: 'house',
        nominalVoltage: 12.8,
        capacity: 100,
        chemistry: 'LiFePO4',
        bankId: 'mixed',
        bankTopology: 'parallel',
      }),
      makeNode('b2', 'battery', {
        label: '24V',
        role: 'house',
        nominalVoltage: 25.6,
        capacity: 100,
        chemistry: 'LiFePO4',
        bankId: 'mixed',
        bankTopology: 'parallel',
      }),
      makeNode('bus', 'busbar', { label: 'Plus', role: 'positive' }),
      makeNode('load', 'consumer', { label: 'Last', watts: 60 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('e1', 'b1', 'bus', 'plus', 'plus'),
      makeEdge('e2', 'b2', 'bus', 'plus', 'plus'),
      makeEdge('e3', 'bus', 'load', 'plus', 'plus'),
    ];

    const model = resolveDcVoltageIslands(nodes, edges);
    const island = model.islandById.get(model.islandIdByEdgeId.get('e3')!)!;
    expect(island.status).toBe('voltage-conflict');
    expect(island.nominalVoltageV).toBeNull();
    expect(island.cellVoltageV).toBeNull();
    expect(island.supplyingBank).toBeNull();
  });

  it('meldet unassigned-bank-topology (nominalVoltageV = null) bei undeklarierter Mehrbatterie-Insel', () => {
    const nodes: Node[] = [
      makeNode('b1', 'battery', {
        label: 'Haus 1',
        role: 'house',
        nominalVoltage: 12.8,
        capacity: 100,
        chemistry: 'LiFePO4',
      }),
      makeNode('b2', 'battery', {
        label: 'Haus 2',
        role: 'house',
        nominalVoltage: 12.8,
        capacity: 100,
        chemistry: 'LiFePO4',
      }),
      makeNode('bus', 'busbar', { label: 'Plus', role: 'positive' }),
      makeNode('load', 'consumer', { label: 'Last', watts: 60 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      makeEdge('e1', 'b1', 'bus', 'plus', 'plus'),
      makeEdge('e2', 'b2', 'bus', 'plus', 'plus'),
      makeEdge('e3', 'bus', 'load', 'plus', 'plus'),
    ];

    const model = resolveDcVoltageIslands(nodes, edges);
    const island = model.islandById.get(model.islandIdByEdgeId.get('e3')!)!;
    expect(island.status).toBe('unassigned-bank-topology');
    expect(island.nominalVoltageV).toBeNull();
    expect(island.cellVoltageV).toBe(12.8);
    expect(island.supplyingBank).toBeNull();
  });

  it('respektiert explizite systemVoltageOverrideV für Test-Überschreibungen', () => {
    const nodes: Node[] = [
      makeNode('b1', 'battery', { label: 'Bat', role: 'house', nominalVoltage: 12.8, capacity: 100 }),
      makeNode('load', 'consumer', { label: 'Last', watts: 60 }),
    ];
    const edges: Edge<CableEdgeData>[] = [makeEdge('e1', 'b1', 'load', 'plus', 'plus')];

    const model = resolveDcVoltageIslands(nodes, edges, { systemVoltageOverrideV: 24 });
    const island = model.islandById.get(model.islandIdByEdgeId.get('e1')!)!;
    expect(island.status).toBe('resolved');
    expect(island.nominalVoltageV).toBe(24);
  });

  describe('resolveDcdcSideVoltages — Regel M auf mehrdeutigen Inseln', () => {
    it('liefert undefined bei voltage-conflict auf der Ausgangsseite', () => {
      const nodes: Node[] = [
        makeNode('starter', 'battery', {
          label: 'Starter',
          role: 'starter',
          nominalVoltage: 12,
          capacity: 80,
          chemistry: 'AGM',
        }),
        makeNode('dcdc', 'dcdcCharger', { label: 'Booster', amps: 30, efficiency: 92 }),
        makeNode('bus', 'busbar', { label: 'Aufbau Plus', role: 'positive' }),
        makeNode('b1', 'battery', {
          label: 'Haus 12V',
          role: 'house',
          nominalVoltage: 12.8,
          capacity: 100,
          chemistry: 'LiFePO4',
        }),
        makeNode('b2', 'battery', {
          label: 'Haus 24V',
          role: 'house',
          nominalVoltage: 25.6,
          capacity: 100,
          chemistry: 'LiFePO4',
        }),
      ];
      const edges: Edge<CableEdgeData>[] = [
        makeEdge('e-in', 'starter', 'dcdc', 'plus', 'plus'),
        makeEdge('e-out', 'dcdc', 'bus', 'plus', 'plus'),
        makeEdge('e-b1', 'bus', 'b1', 'plus', 'plus'),
        makeEdge('e-b2', 'bus', 'b2', 'plus', 'plus'),
      ];

      expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 12.8)).toBeUndefined();
    });

    it('liefert undefined bei unassigned-bank-topology auf der Ausgangsseite', () => {
      const nodes: Node[] = [
        makeNode('starter', 'battery', {
          label: 'Starter',
          role: 'starter',
          nominalVoltage: 12,
          capacity: 80,
          chemistry: 'AGM',
        }),
        makeNode('dcdc', 'dcdcCharger', { label: 'Booster', amps: 30, efficiency: 92 }),
        makeNode('bus', 'busbar', { label: 'Aufbau Plus', role: 'positive' }),
        makeNode('b1', 'battery', {
          label: 'Haus 1',
          role: 'house',
          nominalVoltage: 12.8,
          capacity: 100,
          chemistry: 'LiFePO4',
        }),
        makeNode('b2', 'battery', {
          label: 'Haus 2',
          role: 'house',
          nominalVoltage: 12.8,
          capacity: 100,
          chemistry: 'LiFePO4',
        }),
      ];
      const edges: Edge<CableEdgeData>[] = [
        makeEdge('e-in', 'starter', 'dcdc', 'plus', 'plus'),
        makeEdge('e-out', 'dcdc', 'bus', 'plus', 'plus'),
        makeEdge('e-b1', 'bus', 'b1', 'plus', 'plus'),
        makeEdge('e-b2', 'bus', 'b2', 'plus', 'plus'),
      ];

      expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 12.8)).toBeUndefined();
    });

    it('liefert undefined bei voltage-conflict auf der Eingangsseite', () => {
      const nodes: Node[] = [
        makeNode('s1', 'battery', {
          label: 'Starter 12V',
          role: 'starter',
          nominalVoltage: 12,
          capacity: 80,
          chemistry: 'AGM',
        }),
        makeNode('s2', 'battery', {
          label: 'Starter 24V',
          role: 'starter',
          nominalVoltage: 24,
          capacity: 80,
          chemistry: 'AGM',
        }),
        makeNode('in-bus', 'busbar', { label: 'Starter Plus', role: 'positive' }),
        makeNode('dcdc', 'dcdcCharger', { label: 'Booster', amps: 30, efficiency: 92 }),
        makeNode('house', 'battery', {
          label: 'Haus',
          role: 'house',
          nominalVoltage: 25.6,
          capacity: 100,
          chemistry: 'LiFePO4',
        }),
      ];
      const edges: Edge<CableEdgeData>[] = [
        makeEdge('e-s1', 's1', 'in-bus', 'plus', 'plus'),
        makeEdge('e-s2', 's2', 'in-bus', 'plus', 'plus'),
        makeEdge('e-in', 'in-bus', 'dcdc', 'plus', 'plus'),
        makeEdge('e-out', 'dcdc', 'house', 'plus', 'plus'),
      ];

      expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 25.6)).toBeUndefined();
    });

    it('liefert undefined bei unassigned-bank-topology auf der Eingangsseite', () => {
      const nodes: Node[] = [
        makeNode('s1', 'battery', {
          label: 'Starter 1',
          role: 'starter',
          nominalVoltage: 12,
          capacity: 80,
          chemistry: 'AGM',
          bankId: 'starter-bank',
        }),
        makeNode('s2', 'battery', {
          label: 'Starter 2',
          role: 'starter',
          nominalVoltage: 12,
          capacity: 80,
          chemistry: 'AGM',
          bankId: 'starter-bank',
        }),
        makeNode('in-bus', 'busbar', { label: 'Starter Plus', role: 'positive' }),
        makeNode('dcdc', 'dcdcCharger', { label: 'Booster', amps: 30, efficiency: 92 }),
        makeNode('house', 'battery', {
          label: 'Haus',
          role: 'house',
          nominalVoltage: 25.6,
          capacity: 100,
          chemistry: 'LiFePO4',
        }),
      ];
      const edges: Edge<CableEdgeData>[] = [
        makeEdge('e-s1', 's1', 'in-bus', 'plus', 'plus'),
        makeEdge('e-s2', 's2', 'in-bus', 'plus', 'plus'),
        makeEdge('e-in', 'in-bus', 'dcdc', 'plus', 'plus'),
        makeEdge('e-out', 'dcdc', 'house', 'plus', 'plus'),
      ];

      expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 25.6)).toBeUndefined();
    });
  });

  describe('classifyConverterHandleSide & explizite Wandler-Handles (Vorwärts / Rückwärts / Gemischt)', () => {
    it('klassifiziert explizite Eingangs- und Ausgangs-Handles unabhängig von der Kantenrichtung', () => {
      for (const handle of ['dc_in_plus', 'dc_in_minus', 'ac_in']) {
        expect(classifyConverterHandleSide(handle, 'target')).toBe('input');
        expect(classifyConverterHandleSide(handle, 'source')).toBe('input');
      }
      for (const handle of ['dc_out_plus', 'dc_out_minus', 'ac_out']) {
        expect(classifyConverterHandleSide(handle, 'source')).toBe('output');
        expect(classifyConverterHandleSide(handle, 'target')).toBe('output');
      }
      for (const handle of ['plus', 'minus', null, undefined]) {
        expect(classifyConverterHandleSide(handle, 'target')).toBe('input');
        expect(classifyConverterHandleSide(handle, 'source')).toBe('output');
      }
    });

    it.each(['forward', 'reversed', 'mixed-in-rev', 'mixed-out-rev'] as const)(
      'liefert identische Inseln und { vIn: 12, vOut: 25.6 } bei Orientierung "%s"',
      (orientation) => {
        const nodes: Node[] = [
          makeNode('starter', 'battery', {
            label: 'Starter 12V',
            role: 'starter',
            nominalVoltage: 12,
            capacity: 80,
            chemistry: 'AGM',
          }),
          makeNode('dcdc', 'dcdcCharger', {
            label: 'Booster 12/24',
            amps: 30,
            efficiency: 90,
          }),
          makeNode('house', 'battery', {
            label: 'Aufbau 24V',
            role: 'house',
            nominalVoltage: 25.6,
            capacity: 100,
            chemistry: 'LiFePO4',
          }),
        ];

        const inReversed = orientation === 'reversed' || orientation === 'mixed-in-rev';
        const outReversed = orientation === 'reversed' || orientation === 'mixed-out-rev';

        const edges: Edge<CableEdgeData>[] = [
          inReversed
            ? makeEdge('e-in', 'dcdc', 'starter', 'dc_in_plus', 'plus')
            : makeEdge('e-in', 'starter', 'dcdc', 'plus', 'dc_in_plus'),
          outReversed
            ? makeEdge('e-out', 'house', 'dcdc', 'plus', 'dc_out_plus')
            : makeEdge('e-out', 'dcdc', 'house', 'dc_out_plus', 'plus'),
        ];

        const model = resolveDcVoltageIslands(nodes, edges);
        const starterIslandId = model.islandIdByEdgeId.get('e-in')!;
        const houseIslandId = model.islandIdByEdgeId.get('e-out')!;

        expect(starterIslandId).not.toBe(houseIslandId);
        expect(model.converterInputIslandId.get('dcdc')).toBe(starterIslandId);
        expect(model.converterOutputIslandId.get('dcdc')).toBe(houseIslandId);
        expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 12.8, model)).toEqual({
          vIn: 12,
          vOut: 25.6,
        });
      }
    );

    it('wahrt Regel M wenn zwei verschiedene Spannungsinseln an derselben expliziten Wandlerseite hängen', () => {
      const nodes: Node[] = [
        makeNode('starter1', 'battery', {
          label: 'Starter 1',
          role: 'starter',
          nominalVoltage: 12,
          capacity: 80,
          chemistry: 'AGM',
        }),
        makeNode('starter2', 'battery', {
          label: 'Starter 2',
          role: 'starter',
          nominalVoltage: 24,
          capacity: 80,
          chemistry: 'AGM',
        }),
        makeNode('dcdc', 'dcdcCharger', { label: 'Booster', amps: 30, efficiency: 90 }),
        makeNode('house', 'battery', {
          label: 'Aufbau',
          role: 'house',
          nominalVoltage: 25.6,
          capacity: 100,
          chemistry: 'LiFePO4',
        }),
      ];
      // Zwei getrennte Inseln am dc_in_plus (eine vorwärts, eine rückwärts)
      const edges: Edge<CableEdgeData>[] = [
        makeEdge('e-in-1', 'starter1', 'dcdc', 'plus', 'dc_in_plus'),
        makeEdge('e-in-2', 'dcdc', 'starter2', 'dc_in_plus', 'plus'),
        makeEdge('e-out', 'dcdc', 'house', 'dc_out_plus', 'plus'),
      ];

      const model = resolveDcVoltageIslands(nodes, edges);
      expect(model.converterInputIslandId.get('dcdc')).toBeUndefined();
      expect(model.converterOutputIslandId.get('dcdc')).toBe(model.islandIdByEdgeId.get('e-out'));
    });

    it('klassifiziert bei einer Selbstschleife am Wandler jeden Endpunkt anhand seines eigenen Handles', () => {
      const nodes: Node[] = [makeNode('dcdc', 'dcdcCharger', { label: 'Booster', amps: 30 })];
      const edges: Edge<CableEdgeData>[] = [makeEdge('e-loop', 'dcdc', 'dcdc', 'dc_out_plus', 'dc_in_plus')];

      const model = resolveDcVoltageIslands(nodes, edges);
      const loopIslandId = model.islandIdByEdgeId.get('e-loop')!;
      expect(model.converterInputIslandId.get('dcdc')).toBe(loopIslandId);
      expect(model.converterOutputIslandId.get('dcdc')).toBe(loopIslandId);
    });
  });

  describe('Batterielose DC-DC-Ausgangsinseln (outputVoltageV + Regel M)', () => {
    it('löst batterielose Ausgangsinsel über dcdcCharger.outputVoltageV auf und behält batteryIds: []', () => {
      const nodes: Node[] = [
        makeNode('house', 'battery', {
          label: '48V Hausbatterie',
          role: 'house',
          nominalVoltage: 51.2,
          capacity: 100,
          chemistry: 'LiFePO4',
        }),
        makeNode('dcdc', 'dcdcCharger', {
          label: 'Orion 48/12-30',
          amps: 30,
          efficiency: 90,
          outputVoltageV: 12,
        }),
        makeNode('load', 'consumer', { label: '12V Verbraucher', watts: 240 }),
      ];
      const edges: Edge<CableEdgeData>[] = [
        makeEdge('in_p', 'house', 'dcdc', 'plus', 'dc_in_plus'),
        makeEdge('in_m', 'house', 'dcdc', 'minus', 'dc_in_minus'),
        makeEdge('out_p', 'dcdc', 'load', 'dc_out_plus', 'plus'),
        makeEdge('out_m', 'dcdc', 'load', 'dc_out_minus', 'minus'),
      ];

      const model = resolveDcVoltageIslands(nodes, edges, { fallbackVoltageV: 51.2 });
      const outIslandId = model.converterOutputIslandId.get('dcdc')!;
      const outIsland = model.islandById.get(outIslandId)!;

      expect(outIsland.batteryIds).toEqual([]);
      expect(outIsland.status).toBe('no-battery');
      expect(outIsland.nominalVoltageV).toBe(12);
      expect(outIsland.cellVoltageV).toBe(12);
      expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 51.2, model)).toEqual({
        vIn: 51.2,
        vOut: 12,
      });
    });

    it('setzt nominalVoltageV: null und resolveDcdcSideVoltages: undefined wenn outputVoltageV fehlt (Regel M)', () => {
      const nodes: Node[] = [
        makeNode('house', 'battery', {
          label: '48V Hausbatterie',
          role: 'house',
          nominalVoltage: 51.2,
          capacity: 100,
          chemistry: 'LiFePO4',
        }),
        makeNode('dcdc', 'dcdcCharger', {
          label: 'Generischer DC-DC',
          amps: 30,
          efficiency: 90,
        }),
        makeNode('load', 'consumer', { label: '12V Verbraucher', watts: 240 }),
      ];
      const edges: Edge<CableEdgeData>[] = [
        makeEdge('in_p', 'house', 'dcdc', 'plus', 'dc_in_plus'),
        makeEdge('in_m', 'house', 'dcdc', 'minus', 'dc_in_minus'),
        makeEdge('out_p', 'dcdc', 'load', 'dc_out_plus', 'plus'),
        makeEdge('out_m', 'dcdc', 'load', 'dc_out_minus', 'minus'),
      ];

      const model = resolveDcVoltageIslands(nodes, edges, { fallbackVoltageV: 51.2 });
      const outIslandId = model.converterOutputIslandId.get('dcdc')!;
      const outIsland = model.islandById.get(outIslandId)!;

      expect(outIsland.batteryIds).toEqual([]);
      expect(outIsland.status).toBe('no-battery');
      expect(outIsland.nominalVoltageV).toBeNull();
      expect(outIsland.cellVoltageV).toBeNull();
      expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 51.2, model)).toBeUndefined();

      // Mit explizitem systemVoltageOverrideV greift der Override weiterhin
      const overrideModel = resolveDcVoltageIslands(nodes, edges, { systemVoltageOverrideV: 12 });
      const overrideOut = overrideModel.islandById.get(overrideModel.converterOutputIslandId.get('dcdc')!)!;
      expect(overrideOut.nominalVoltageV).toBe(12);
    });

    it('erkennt voltage-conflict wenn zwei dcdcCharger unterschiedliche outputVoltageV auf dieselbe batterielose Insel speisen', () => {
      const nodes: Node[] = [
        makeNode('house', 'battery', {
          label: '48V Hausbatterie',
          role: 'house',
          nominalVoltage: 51.2,
          capacity: 100,
          chemistry: 'LiFePO4',
        }),
        makeNode('dcdc1', 'dcdcCharger', { label: 'Wandler 12V', amps: 30, outputVoltageV: 12 }),
        makeNode('dcdc2', 'dcdcCharger', { label: 'Wandler 24V', amps: 20, outputVoltageV: 24 }),
        makeNode('bus', 'busbar', { label: 'Ausgangsschiene', role: 'positive', rating: 100 }),
        makeNode('load', 'consumer', { label: 'Last', watts: 120 }),
      ];
      const edges: Edge<CableEdgeData>[] = [
        makeEdge('in1', 'house', 'dcdc1', 'plus', 'dc_in_plus'),
        makeEdge('in2', 'house', 'dcdc2', 'plus', 'dc_in_plus'),
        makeEdge('out1', 'dcdc1', 'bus', 'dc_out_plus', 'plus'),
        makeEdge('out2', 'dcdc2', 'bus', 'dc_out_plus', 'plus'),
        makeEdge('load-p', 'bus', 'load', 'plus', 'plus'),
      ];

      const model = resolveDcVoltageIslands(nodes, edges, { fallbackVoltageV: 51.2 });
      const outIslandId = model.converterOutputIslandId.get('dcdc1')!;
      const outIsland = model.islandById.get(outIslandId)!;

      expect(model.converterOutputIslandId.get('dcdc2')).toBe(outIslandId);
      expect(outIsland.batteryIds).toEqual([]);
      expect(outIsland.status).toBe('voltage-conflict');
      expect(outIsland.nominalVoltageV).toBeNull();
      expect(outIsland.cellVoltageV).toBeNull();
      expect(resolveDcdcSideVoltages('dcdc1', nodes, edges, 51.2, model)).toBeUndefined();
      expect(resolveDcdcSideVoltages('dcdc2', nodes, edges, 51.2, model)).toBeUndefined();
    });

    it('behält fallbackVoltageV für batterielose Inseln ohne speisenden dcdcCharger (z. B. Powerstation)', () => {
      const nodes: Node[] = [
        makeNode('ps', 'powerstation', { label: 'Powerstation', capacityWh: 1024, nominalVoltage: 12 }),
        makeNode('load', 'consumer', { label: 'Kühlbox', watts: 60 }),
      ];
      const edges: Edge<CableEdgeData>[] = [
        makeEdge('ps-out-p', 'ps', 'load', 'dc_out_plus', 'plus'),
        makeEdge('ps-out-m', 'ps', 'load', 'dc_out_minus', 'minus'),
      ];

      const model = resolveDcVoltageIslands(nodes, edges, { fallbackVoltageV: 12.8 });
      const outIsland = model.islandById.get(model.islandIdByEdgeId.get('ps-out-p')!)!;

      expect(outIsland.batteryIds).toEqual([]);
      expect(outIsland.status).toBe('no-battery');
      expect(outIsland.nominalVoltageV).toBe(12.8);
    });

    it('löst DC-DC-Ausgangsinsel zu einer Powerstation über deren nominalVoltage auf, wenn dcdcCharger kein festes outputVoltageV hat', () => {
      const nodes: Node[] = [
        makeNode('starter', 'battery', {
          label: 'Starterbatterie',
          role: 'starter',
          nominalVoltage: 12,
          capacity: 90,
          chemistry: 'AGM',
        }),
        makeNode('dcdc', 'dcdcCharger', {
          label: 'EcoFlow Alternator Charger',
          amps: 50,
          efficiency: 93,
        }),
        makeNode('ps', 'powerstation', {
          label: 'EcoFlow DELTA 2 Max',
          capacityWh: 2048,
          nominalVoltage: 12,
        }),
      ];
      const edges: Edge<CableEdgeData>[] = [
        makeEdge('in-p', 'starter', 'dcdc', 'plus', 'plus'),
        makeEdge('in-m', 'starter', 'dcdc', 'minus', 'minus'),
        makeEdge('out-p', 'dcdc', 'ps', 'plus', 'dc_in_plus'),
        makeEdge('out-m', 'dcdc', 'ps', 'minus', 'dc_in_minus'),
      ];

      const model = resolveDcVoltageIslands(nodes, edges, { fallbackVoltageV: 12.8 });
      const outIslandId = model.converterOutputIslandId.get('dcdc')!;
      const outIsland = model.islandById.get(outIslandId)!;

      expect(outIsland.batteryIds).toEqual([]);
      expect(outIsland.status).toBe('no-battery');
      expect(outIsland.nominalVoltageV).toBe(12);
      expect(outIsland.cellVoltageV).toBe(12);
      expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 12.8, model)).toEqual({
        vIn: 12,
        vOut: 12,
      });
    });

    it('erkennt voltage-conflict wenn dcdcCharger.outputVoltageV der nominalVoltage einer gespeisten Powerstation widerspricht', () => {
      const nodes: Node[] = [
        makeNode('starter', 'battery', {
          label: 'Starterbatterie',
          role: 'starter',
          nominalVoltage: 12,
          capacity: 90,
          chemistry: 'AGM',
        }),
        makeNode('dcdc', 'dcdcCharger', {
          label: '24V Booster',
          amps: 20,
          efficiency: 90,
          outputVoltageV: 24,
        }),
        makeNode('ps', 'powerstation', {
          label: '12V Powerstation',
          capacityWh: 1024,
          nominalVoltage: 12,
        }),
      ];
      const edges: Edge<CableEdgeData>[] = [
        makeEdge('in-p', 'starter', 'dcdc', 'plus', 'dc_in_plus'),
        makeEdge('out-p', 'dcdc', 'ps', 'dc_out_plus', 'dc_in_plus'),
      ];

      const model = resolveDcVoltageIslands(nodes, edges, { fallbackVoltageV: 12.8 });
      const outIsland = model.islandById.get(model.converterOutputIslandId.get('dcdc')!)!;

      expect(outIsland.status).toBe('voltage-conflict');
      expect(outIsland.nominalVoltageV).toBeNull();
      expect(outIsland.cellVoltageV).toBeNull();
      expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 12.8, model)).toBeUndefined();
    });

    it('akzeptiert 12-V-DC-DC-Lader an einer 12,8-V-LiFePO4-Powerstation und behält 12,8 V als Nennspannung bei', () => {
      const nodes: Node[] = [
        makeNode('starter', 'battery', {
          label: 'Starterbatterie',
          role: 'starter',
          nominalVoltage: 12,
          capacity: 90,
          chemistry: 'AGM',
        }),
        makeNode('dcdc', 'dcdcCharger', {
          label: '12V Ladebooster',
          amps: 30,
          efficiency: 90,
          outputVoltageV: 12,
        }),
        makeNode('ps', 'powerstation', {
          label: 'LiFePO4 Powerstation',
          capacityWh: 1024,
          nominalVoltage: 12.8,
        }),
      ];
      const edges: Edge<CableEdgeData>[] = [
        makeEdge('in-p', 'starter', 'dcdc', 'plus', 'dc_in_plus'),
        makeEdge('out-p', 'dcdc', 'ps', 'dc_out_plus', 'dc_in_plus'),
      ];

      const model = resolveDcVoltageIslands(nodes, edges, { fallbackVoltageV: 12.8 });
      const outIsland = model.islandById.get(model.converterOutputIslandId.get('dcdc')!)!;

      expect(outIsland.status).toBe('no-battery');
      expect(outIsland.nominalVoltageV).toBe(12.8);
      expect(outIsland.cellVoltageV).toBe(12.8);
      expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 12.8, model)).toEqual({
        vIn: 12,
        vOut: 12.8,
      });
    });
  });

  describe('DC-DC-Ausgangsspannung auf batteriegestützten Inseln (Spannungsklassen)', () => {
    it.each([
      { outputVoltageV: 24, batteryVoltageV: 12, chemistry: 'AGM', label: '24V-Lader an 12V-AGM-Batterie' },
      {
        outputVoltageV: 48,
        batteryVoltageV: 12.8,
        chemistry: 'LiFePO4',
        label: '48V-Lader an 12,8V-LiFePO4-Batterie',
      },
      {
        outputVoltageV: 6,
        batteryVoltageV: 80,
        chemistry: 'LiFePO4',
        label: 'unbekannte Nicht-Standard-Spannungen (6V an 80V)',
      },
    ])(
      'meldet voltage-conflict bei $label (auch mit systemVoltageOverrideV)',
      ({ outputVoltageV, batteryVoltageV, chemistry }) => {
        const nodes: Node[] = [
          makeNode('starter', 'battery', {
            label: 'Starterbatterie',
            role: 'starter',
            nominalVoltage: 12,
            capacity: 80,
            chemistry: 'AGM',
          }),
          makeNode('dcdc', 'dcdcCharger', {
            label: `Booster ${outputVoltageV}V`,
            amps: 15,
            efficiency: 90,
            outputVoltageV,
          }),
          makeNode('house', 'battery', {
            label: 'Aufbaubatterie',
            role: 'house',
            nominalVoltage: batteryVoltageV,
            capacity: 100,
            chemistry,
          }),
        ];
        const edges: Edge<CableEdgeData>[] = [
          makeEdge('in-p', 'starter', 'dcdc', 'plus', 'dc_in_plus'),
          makeEdge('out-p', 'dcdc', 'house', 'dc_out_plus', 'plus'),
        ];

        const model = resolveDcVoltageIslands(nodes, edges);
        const outIsland = model.islandById.get(model.converterOutputIslandId.get('dcdc')!)!;

        expect(outIsland.status).toBe('voltage-conflict');
        expect(outIsland.nominalVoltageV).toBeNull();
        expect(outIsland.cellVoltageV).toBeNull();
        expect(outIsland.supplyingBank).toBeNull();
        expect(outIsland.role).toBeNull();
        expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 12.8, model)).toBeUndefined();

        // Explizites systemVoltageOverrideV darf keinen realen DC-DC-Konflikt überdecken
        const overrideModel = resolveDcVoltageIslands(nodes, edges, { systemVoltageOverrideV: 12 });
        const overrideOut = overrideModel.islandById.get(overrideModel.converterOutputIslandId.get('dcdc')!)!;
        expect(overrideOut.status).toBe('voltage-conflict');
        expect(overrideOut.nominalVoltageV).toBeNull();
      }
    );

    it.each([
      { outputVoltageV: 12, batteryVoltageV: 12.8 },
      { outputVoltageV: 24, batteryVoltageV: 25.6 },
      { outputVoltageV: 48, batteryVoltageV: 51.2 },
    ])(
      'akzeptiert klassengleichen $outputVoltageV-V-DC-DC-Lader an $batteryVoltageV-V-LiFePO4-Batterie',
      ({ outputVoltageV, batteryVoltageV }) => {
        const nodes: Node[] = [
          makeNode('starter', 'battery', {
            label: 'Starterbatterie',
            role: 'starter',
            nominalVoltage: 12,
            capacity: 80,
            chemistry: 'AGM',
          }),
          makeNode('dcdc', 'dcdcCharger', {
            label: `Booster ${outputVoltageV}V`,
            amps: 30,
            efficiency: 90,
            outputVoltageV,
          }),
          makeNode('house', 'battery', {
            label: 'Aufbaubatterie',
            role: 'house',
            nominalVoltage: batteryVoltageV,
            capacity: 100,
            chemistry: 'LiFePO4',
          }),
        ];
        const edges: Edge<CableEdgeData>[] = [
          makeEdge('in-p', 'starter', 'dcdc', 'plus', 'dc_in_plus'),
          makeEdge('out-p', 'dcdc', 'house', 'dc_out_plus', 'plus'),
        ];

        const model = resolveDcVoltageIslands(nodes, edges);
        const outIsland = model.islandById.get(model.converterOutputIslandId.get('dcdc')!)!;

        expect(outIsland.status).toBe('resolved');
        expect(outIsland.nominalVoltageV).toBe(batteryVoltageV);
        expect(resolveDcdcSideVoltages('dcdc', nodes, edges, 12.8, model)).toEqual({
          vIn: 12,
          vOut: batteryVoltageV,
        });
      }
    );

    it('ignoriert fehlendes outputVoltageV auf batteriegestützten Inseln (z. B. variabler Lader / Altpläne)', () => {
      const nodes: Node[] = [
        makeNode('starter', 'battery', {
          label: 'Starterbatterie',
          role: 'starter',
          nominalVoltage: 12,
          capacity: 80,
          chemistry: 'AGM',
        }),
        makeNode('dcdc', 'dcdcCharger', {
          label: 'Variabler Ladebooster',
          amps: 30,
          efficiency: 90,
        }),
        makeNode('house', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          nominalVoltage: 12.8,
          capacity: 100,
          chemistry: 'LiFePO4',
        }),
      ];
      const edges: Edge<CableEdgeData>[] = [
        makeEdge('in-p', 'starter', 'dcdc', 'plus', 'dc_in_plus'),
        makeEdge('out-p', 'dcdc', 'house', 'dc_out_plus', 'plus'),
      ];

      const model = resolveDcVoltageIslands(nodes, edges);
      const outIsland = model.islandById.get(model.converterOutputIslandId.get('dcdc')!)!;

      expect(outIsland.status).toBe('resolved');
      expect(outIsland.nominalVoltageV).toBe(12.8);
    });

    it('meldet voltage-conflict wenn zwei DC-DC-Lader mit unterschiedlichen Spannungsklassen dieselbe Batterieinsel speisen', () => {
      const nodes: Node[] = [
        makeNode('starter', 'battery', {
          label: 'Starterbatterie',
          role: 'starter',
          nominalVoltage: 12,
          capacity: 80,
          chemistry: 'AGM',
        }),
        makeNode('dcdc1', 'dcdcCharger', { label: 'Booster 12V', amps: 20, outputVoltageV: 12 }),
        makeNode('dcdc2', 'dcdcCharger', { label: 'Booster 24V', amps: 15, outputVoltageV: 24 }),
        makeNode('bus', 'busbar', { label: 'Aufbau Plus', role: 'positive' }),
        makeNode('house', 'battery', {
          label: 'Aufbaubatterie',
          role: 'house',
          nominalVoltage: 12.8,
          capacity: 100,
          chemistry: 'LiFePO4',
        }),
      ];
      const edges: Edge<CableEdgeData>[] = [
        makeEdge('in1', 'starter', 'dcdc1', 'plus', 'dc_in_plus'),
        makeEdge('in2', 'starter', 'dcdc2', 'plus', 'dc_in_plus'),
        makeEdge('out1', 'dcdc1', 'bus', 'dc_out_plus', 'plus'),
        makeEdge('out2', 'dcdc2', 'bus', 'dc_out_plus', 'plus'),
        makeEdge('bus-house', 'bus', 'house', 'plus', 'plus'),
      ];

      const model = resolveDcVoltageIslands(nodes, edges);
      const outIsland = model.islandById.get(model.converterOutputIslandId.get('dcdc1')!)!;

      expect(outIsland.status).toBe('voltage-conflict');
      expect(outIsland.nominalVoltageV).toBeNull();
    });
  });
});
