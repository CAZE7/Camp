import { describe, expect, it } from 'vitest';

import type { Edge, Node } from '../domain/graph';
import { resolveDcReturnPairs } from './dcReturnPairs';

function node(id: string, type: string, data: Record<string, unknown> = {}): Node {
  return { id, type, position: { x: 0, y: 0 }, data };
}

function edge(
  id: string,
  source: string,
  sourceHandle: string,
  target: string,
  targetHandle: string,
  data: Record<string, unknown> = {}
): Edge {
  return { id, source, target, sourceHandle, targetHandle, data };
}

describe('lib/electricalGraph/dcReturnPairs', () => {
  it('paart direkte Endpunkte (powerstation → fusedBusbar und fusedBusbar-Slots → Verbraucher)', () => {
    const nodes: Node[] = [
      node('ps', 'powerstation', { capacityWh: 2048 }),
      node('fb', 'fusedBusbar', { rating: 400 }),
      node('c1', 'consumer', { watts: 60 }),
      node('c2', 'consumer', { watts: 60 }),
    ];
    const edges: Edge[] = [
      edge('e-ps-fb-p', 'ps', 'dc_out_plus', 'fb', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-ps-fb-m', 'ps', 'dc_out_minus', 'fb', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-fb-c1-p', 'fb', 'slot-1-plus', 'c1', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-fb-c1-m', 'fb', 'slot-1-minus', 'c1', 'minus', { edgeDomain: 'DC_12V' }),
      // Verbraucher 2 nutzt den gemeinsamen minus-Anschluss des fusedBusbar
      edge('e-fb-c2-p', 'fb', 'slot-2-plus', 'c2', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-fb-c2-m', 'fb', 'minus', 'c2', 'minus', { edgeDomain: 'DC_12V' }),
    ];

    const model = resolveDcReturnPairs(nodes, edges);

    expect(model.byNegativeEdgeId.get('e-ps-fb-m')).toEqual({
      negativeEdgeId: 'e-ps-fb-m',
      positiveEdgeIds: ['e-ps-fb-p'],
      reason: 'direct-endpoints',
      isGroundTie: false,
    });
    expect(model.byNegativeEdgeId.get('e-fb-c1-m')).toEqual({
      negativeEdgeId: 'e-fb-c1-m',
      positiveEdgeIds: ['e-fb-c1-p'],
      reason: 'direct-endpoints',
      isGroundTie: false,
    });
    expect(model.byNegativeEdgeId.get('e-fb-c2-m')).toEqual({
      negativeEdgeId: 'e-fb-c2-m',
      positiveEdgeIds: ['e-fb-c2-p'],
      reason: 'direct-endpoints',
      isGroundTie: false,
    });
    expect(model.negativeEdgeIdsByPositiveEdgeId.get('e-ps-fb-p')).toEqual(['e-ps-fb-m']);
  });

  it('paart Durchgangsketten (battery → mainSwitch → fusedBusbar ↔ battery → shunt → fusedBusbar) trotz Massekante am Shunt', () => {
    const nodes: Node[] = [
      node('bat', 'battery', { capacity: 200 }),
      node('sw', 'mainSwitch', { rating: 250 }),
      node('shunt', 'shunt', { rating: 500 }),
      node('fb', 'fusedBusbar', { rating: 400 }),
      node('gnd', 'ground', {}),
    ];
    const edges: Edge[] = [
      edge('e-bat-sw', 'bat', 'plus', 'sw', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-sw-fb', 'sw', 'plus', 'fb', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-shunt', 'bat', 'minus', 'shunt', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-fb', 'shunt', 'minus', 'fb', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-gnd', 'shunt', 'minus', 'gnd', 'minus', { edgeDomain: 'DC_12V' }),
    ];

    const model = resolveDcReturnPairs(nodes, edges);

    expect(model.byNegativeEdgeId.get('e-bat-shunt')).toEqual({
      negativeEdgeId: 'e-bat-shunt',
      positiveEdgeIds: ['e-bat-sw', 'e-sw-fb'],
      reason: 'pass-through-chain',
      isGroundTie: false,
    });
    expect(model.byNegativeEdgeId.get('e-shunt-fb')).toEqual({
      negativeEdgeId: 'e-shunt-fb',
      positiveEdgeIds: ['e-bat-sw', 'e-sw-fb'],
      reason: 'pass-through-chain',
      isGroundTie: false,
    });
    expect(model.byNegativeEdgeId.get('e-shunt-gnd')).toEqual({
      negativeEdgeId: 'e-shunt-gnd',
      positiveEdgeIds: [],
      reason: 'reference-tie',
      isGroundTie: true,
    });
    expect(model.negativeEdgeIdsByPositiveEdgeId.get('e-bat-sw')).toEqual(['e-bat-shunt', 'e-shunt-fb']);
    expect(model.negativeEdgeIdsByPositiveEdgeId.get('e-sw-fb')).toEqual(['e-bat-shunt', 'e-shunt-fb']);
  });

  it('paart Split-Plus-/Minus-Sammelschienen inkl. Shunt-Hauptstrang, Verbraucher, Wechselrichter und Ladebooster', () => {
    const nodes: Node[] = [
      node('bat', 'battery', { capacity: 200 }),
      node('starter', 'battery', { capacity: 90, role: 'starter' }),
      node('sw', 'mainSwitch', { rating: 250 }),
      node('shunt', 'shunt', { rating: 500 }),
      node('busP', 'busbar', { label: 'Plus-Schiene' }),
      node('busM', 'busbar', { label: 'Minus-Schiene' }),
      node('fuse', 'fuse', { label: 'Sicherungskasten' }),
      node('load', 'consumer', { watts: 60 }),
      node('inv', 'inverter', { continuousPower: 1000 }),
      node('dcdc', 'dcdcCharger', { amps: 30 }),
    ];
    const edges: Edge[] = [
      edge('e-bat-sw', 'bat', 'plus', 'sw', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-sw-busP', 'sw', 'plus', 'busP', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-shunt', 'bat', 'minus', 'shunt', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-busM', 'shunt', 'minus', 'busM', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-busP-fuse', 'busP', 'plus', 'fuse', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-fuse-load', 'fuse', 'plus', 'load', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-busM-load', 'busM', 'minus', 'load', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-busP-inv', 'busP', 'plus', 'inv', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-busM-inv', 'busM', 'minus', 'inv', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-starter-dcdc-p', 'starter', 'plus', 'dcdc', 'dc_in_plus', { edgeDomain: 'DC_12V' }),
      edge('e-starter-dcdc-m', 'starter', 'minus', 'dcdc', 'dc_in_minus', { edgeDomain: 'DC_12V' }),
      edge('e-dcdc-busP', 'dcdc', 'dc_out_plus', 'busP', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-dcdc-busM', 'dcdc', 'dc_out_minus', 'busM', 'minus', { edgeDomain: 'DC_12V' }),
    ];

    const model = resolveDcReturnPairs(nodes, edges);

    expect(model.plusBusbarByMinusBusbarId.get('busM')).toBe('busP');
    expect(model.byNegativeEdgeId.get('e-bat-shunt')?.positiveEdgeIds).toEqual(['e-bat-sw', 'e-sw-busP']);
    expect(model.byNegativeEdgeId.get('e-bat-shunt')?.reason).toBe('split-busbar-feeder');
    expect(model.byNegativeEdgeId.get('e-shunt-busM')?.positiveEdgeIds).toEqual(['e-bat-sw', 'e-sw-busP']);
    expect(model.byNegativeEdgeId.get('e-busM-load')?.positiveEdgeIds).toEqual(['e-fuse-load']);
    expect(model.byNegativeEdgeId.get('e-busM-load')?.reason).toBe('branch-terminal');
    expect(model.byNegativeEdgeId.get('e-busM-inv')?.positiveEdgeIds).toEqual(['e-busP-inv']);
    expect(model.byNegativeEdgeId.get('e-starter-dcdc-m')?.positiveEdgeIds).toEqual(['e-starter-dcdc-p']);
    expect(model.byNegativeEdgeId.get('e-dcdc-busM')?.positiveEdgeIds).toEqual(['e-dcdc-busP']);
  });

  it('paart Quell-Shunt-Hauptstrang ohne Minus-Sammelschiene (battery → shunt → load bei battery → fuse → load)', () => {
    const nodes: Node[] = [
      node('bat', 'battery', { capacity: 200 }),
      node('shunt', 'shunt', { rating: 500 }),
      node('fuse', 'fuse', { rating: 20 }),
      node('load', 'consumer', { watts: 100 }),
    ];
    const edges: Edge[] = [
      edge('e-bat-fuse', 'bat', 'plus', 'fuse', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-fuse-load', 'fuse', 'plus', 'load', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-shunt', 'bat', 'minus', 'shunt', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-load', 'shunt', 'minus', 'load', 'minus', { edgeDomain: 'DC_12V' }),
    ];

    const model = resolveDcReturnPairs(nodes, edges);
    expect(model.byNegativeEdgeId.get('e-shunt-load')).toEqual({
      negativeEdgeId: 'e-shunt-load',
      positiveEdgeIds: ['e-fuse-load'],
      reason: 'branch-terminal',
      isGroundTie: false,
    });
    expect(model.byNegativeEdgeId.get('e-bat-shunt')).toEqual({
      negativeEdgeId: 'e-bat-shunt',
      positiveEdgeIds: ['e-bat-fuse'],
      reason: 'source-shunt-feeder',
      isGroundTie: false,
    });
  });

  it('meldet unmatched bei offenem Rückleiter und ambiguous bei mehrdeutigen Plus-Kreisen, und ignoriert Solar/AC', () => {
    const nodes: Node[] = [
      node('bat', 'battery', { capacity: 200 }),
      node('busP1', 'busbar', { label: 'Plus 1' }),
      node('busP2', 'busbar', { label: 'Plus 2' }),
      node('loadAmb', 'consumer', { watts: 60 }),
      node('loadOpen', 'consumer', { watts: 60 }),
      node('pv', 'solar', { watts: 200 }),
      node('mppt', 'mpptController', { amps: 20 }),
      node('shore', 'shorePower', { rating: 16 }),
      node('acLoad', 'consumer230v', { watts: 500 }),
    ];
    const edges: Edge[] = [
      edge('e-p1', 'busP1', 'plus', 'loadAmb', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-p2', 'busP2', 'plus', 'loadAmb', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-amb-m', 'bat', 'minus', 'loadAmb', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-open-m', 'bat', 'minus', 'loadOpen', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-pv-p', 'pv', 'plus', 'mppt', 'pv_plus', { edgeDomain: 'Solar' }),
      edge('e-pv-m', 'pv', 'minus', 'mppt', 'pv_minus', { edgeDomain: 'Solar' }),
      edge('e-ac', 'shore', 'plus', 'acLoad', 'plus', { edgeDomain: 'AC_230V' }),
    ];

    const model = resolveDcReturnPairs(nodes, edges);
    expect(model.byNegativeEdgeId.get('e-amb-m')?.reason).toBe('ambiguous');
    expect(model.byNegativeEdgeId.get('e-open-m')).toEqual({
      negativeEdgeId: 'e-open-m',
      positiveEdgeIds: [],
      reason: 'unmatched',
      isGroundTie: false,
    });
    expect(model.byNegativeEdgeId.has('e-pv-m')).toBe(false);
    expect(model.byNegativeEdgeId.has('e-ac')).toBe(false);
  });

  it('paart Minus-Sammelschiene über Fuse-Hub als Fallback wenn keine Plus-Sammelschiene existiert, und markiert Gleichstand als ambiguous', () => {
    const nodesFuseFallback: Node[] = [
      node('bat', 'battery', { capacity: 100 }),
      node('shunt', 'shunt', { rating: 500 }),
      node('busM', 'busbar', { label: 'Minus' }),
      node('fuse', 'fuse', { label: 'Sicherungskasten' }),
      node('c1', 'consumer', { watts: 30 }),
      node('c2', 'consumer', { watts: 30 }),
    ];
    const edgesFuseFallback: Edge[] = [
      edge('e-bat-fuse', 'bat', 'plus', 'fuse', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-fuse-c1', 'fuse', 'plus', 'c1', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-fuse-c2', 'fuse', 'plus', 'c2', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-shunt', 'bat', 'minus', 'shunt', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-busM', 'shunt', 'minus', 'busM', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-busM-c1', 'busM', 'minus', 'c1', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-busM-c2', 'busM', 'minus', 'c2', 'minus', { edgeDomain: 'DC_12V' }),
    ];

    const fallbackModel = resolveDcReturnPairs(nodesFuseFallback, edgesFuseFallback);
    expect(fallbackModel.plusBusbarByMinusBusbarId.get('busM')).toBe('fuse');
    expect(fallbackModel.byNegativeEdgeId.get('e-bat-shunt')?.positiveEdgeIds).toEqual(['e-bat-fuse']);
    expect(fallbackModel.byNegativeEdgeId.get('e-shunt-busM')?.positiveEdgeIds).toEqual(['e-bat-fuse']);

    // Gleichstand zwischen zwei Plus-Sammelschienen -> ambiguous
    const nodesTie: Node[] = [
      node('bat', 'battery', { capacity: 100 }),
      node('busP1', 'busbar', { label: 'Plus 1' }),
      node('busP2', 'busbar', { label: 'Plus 2' }),
      node('busM', 'busbar', { label: 'Minus' }),
      node('c1', 'consumer', { watts: 30 }),
      node('c2', 'consumer', { watts: 30 }),
    ];
    const edgesTie: Edge[] = [
      edge('e-p1-c1', 'busP1', 'plus', 'c1', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-p2-c2', 'busP2', 'plus', 'c2', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-busM', 'bat', 'minus', 'busM', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-busM-c1', 'busM', 'minus', 'c1', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-busM-c2', 'busM', 'minus', 'c2', 'minus', { edgeDomain: 'DC_12V' }),
    ];

    const tieModel = resolveDcReturnPairs(nodesTie, edgesTie);
    expect(tieModel.plusBusbarByMinusBusbarId.has('busM')).toBe(false);
    expect(tieModel.byNegativeEdgeId.get('e-bat-busM')?.reason).toBe('ambiguous');
  });

  it('deckt parallele Plus-Hauptstränge, umgekehrte Kantenrichtungen, Fuse-Hub-Gleichstand und nicht-elektrische Kanten ab', () => {
    const nodes: Node[] = [
      node('bat', 'battery', { capacity: 200 }),
      node('sw1', 'mainSwitch', { rating: 250 }),
      node('sw2', 'mainSwitch', { rating: 250 }),
      node('shunt', 'shunt', { rating: 500 }),
      node('fb', 'fusedBusbar', { rating: 400 }),
      node('fuse1', 'fuse', { rating: 30 }),
      node('fuse2', 'fuse', { rating: 30 }),
      node('busM', 'busbar', { label: 'Minus' }),
      node('c1', 'consumer', { watts: 30 }),
      node('c2', 'consumer', { watts: 30 }),
      node('tank', 'freshWaterTank', {}),
    ];
    const edges: Edge[] = [
      // Zwei parallele Plus-Hauptstränge bat -> fb -> mehrdeutig für den einzelnen Shunt-Rückleiter
      edge('e-p1a', 'bat', 'plus', 'sw1', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-p1b', 'sw1', 'plus', 'fb', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-p2a', 'bat', 'plus', 'sw2', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-p2b', 'sw2', 'plus', 'fb', 'plus', { edgeDomain: 'DC_12V' }),
      // Umgekehrte Kantenrichtung auf Shunt-Kette
      edge('e-shunt-bat-rev', 'shunt', 'minus', 'bat', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-fb-shunt-rev', 'fb', 'minus', 'shunt', 'minus', { edgeDomain: 'DC_12V' }),
      // Fuse-Hub-Gleichstand (fuse1 und fuse2 haben je 1 Überlappung mit busM)
      edge('e-bat-f1', 'bat', 'plus', 'fuse1', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-f1-c1', 'fuse1', 'plus', 'c1', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-f2', 'bat', 'plus', 'fuse2', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-f2-c2', 'fuse2', 'plus', 'c2', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-busM-c1', 'busM', 'minus', 'c1', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-busM-c2', 'busM', 'minus', 'c2', 'minus', { edgeDomain: 'DC_12V' }),
      // Ungültige / nicht-elektrische / gemischt-polige Kanten werden ignoriert
      edge('e-dangling', 'missing', 'minus', 'bat', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-water', 'tank', 'minus', 'bat', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-series', 'bat', 'plus', 'fb', 'minus', { edgeDomain: 'DC_12V' }),
    ];

    const model = resolveDcReturnPairs(nodes, edges);
    expect(model.byNegativeEdgeId.get('e-shunt-bat-rev')?.reason).toBe('ambiguous');
    expect(model.byNegativeEdgeId.get('e-fb-shunt-rev')?.reason).toBe('ambiguous');
    expect(model.plusBusbarByMinusBusbarId.has('busM')).toBe(false);
    expect(model.byNegativeEdgeId.has('e-dangling')).toBe(false);
    expect(model.byNegativeEdgeId.has('e-water')).toBe(false);
    expect(model.byNegativeEdgeId.has('e-series')).toBe(false);
  });

  it('behandelt mehrere Minus-Sammelschienen, parallele Split-Busbar-Direktpfade und mehrdeutige Shunt-Ketten deterministisch', () => {
    const nodes: Node[] = [
      node('bat', 'battery', { capacity: 200 }),
      node('sw1', 'mainSwitch', { rating: 250 }),
      node('sw2', 'mainSwitch', { rating: 250 }),
      node('shunt', 'shunt', { rating: 500 }),
      node('busP1', 'busbar', { label: 'Plus 1' }),
      node('busP2', 'busbar', { label: 'Plus 2' }),
      node('busM1', 'busbar', { label: 'Minus 1' }),
      node('busM2', 'busbar', { label: 'Minus 2' }),
      node('c1', 'consumer', { watts: 30 }),
      node('c2', 'consumer', { watts: 30 }),
      node('c3', 'consumer', { watts: 30 }),
      node('c4', 'consumer', { watts: 30 }),
    ];
    const edges: Edge[] = [
      // busM1 hat eindeutigen Partner busP1 (über c1, c2), aber zwei parallele Plus-Direktpfade bat -> busP1
      edge('e-bat-sw1', 'bat', 'plus', 'sw1', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-sw1-p1', 'sw1', 'plus', 'busP1', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-sw2', 'bat', 'plus', 'sw2', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-sw2-p1', 'sw2', 'plus', 'busP1', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-p1-c1', 'busP1', 'plus', 'c1', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-p1-c2', 'busP1', 'plus', 'c2', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-m1', 'bat', 'minus', 'busM1', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-m1-c1', 'busM1', 'minus', 'c1', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-m1-c2', 'busM1', 'minus', 'c2', 'minus', { edgeDomain: 'DC_12V' }),
      // busM2 hat Gleichstand (je 2 gemeinsame Knoten: bat+c1 mit busP1 vs. c3+c4 mit busP2) und wird über Shunt angefahren
      edge('e-p2-c3', 'busP2', 'plus', 'c3', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-p2-c4', 'busP2', 'plus', 'c4', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-bat-shunt', 'bat', 'minus', 'shunt', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-m2', 'shunt', 'minus', 'busM2', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-m2-c1', 'busM2', 'minus', 'c1', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-m2-c3', 'busM2', 'minus', 'c3', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-m2-c4', 'busM2', 'minus', 'c4', 'minus', { edgeDomain: 'DC_12V' }),
    ];

    const model = resolveDcReturnPairs(nodes, edges);
    expect(model.plusBusbarByMinusBusbarId.get('busM1')).toBe('busP1');
    expect(model.plusBusbarByMinusBusbarId.has('busM2')).toBe(false);
    expect(model.byNegativeEdgeId.get('e-bat-m1')?.reason).toBe('ambiguous');
    expect(model.byNegativeEdgeId.get('e-bat-shunt')?.reason).toBe('ambiguous');
    expect(model.byNegativeEdgeId.get('e-shunt-m2')?.reason).toBe('ambiguous');
  });

  it('paart parallele Aufbaubatterien über gemeinsamen Shunt und Hauptschalter auf die gemeinsame Plus-Sammelleitung', () => {
    const nodes: Node[] = [
      node('b1', 'battery', { capacity: 100, bankId: 'haus', bankTopology: 'parallel' }),
      node('b2', 'battery', { capacity: 100, bankId: 'haus', bankTopology: 'parallel' }),
      node('sw', 'mainSwitch', { rating: 250 }),
      node('shunt', 'shunt', { rating: 500 }),
      node('busP', 'busbar', { label: 'Plus' }),
      node('busM', 'busbar', { label: 'Minus' }),
      node('c1', 'consumer', { watts: 60 }),
    ];
    const edges: Edge[] = [
      edge('e-b1-sw', 'b1', 'plus', 'sw', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-b2-sw', 'b2', 'plus', 'sw', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-sw-busP', 'sw', 'plus', 'busP', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-b1-shunt', 'b1', 'minus', 'shunt', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-b2-shunt', 'b2', 'minus', 'shunt', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-busM', 'shunt', 'minus', 'busM', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-busP-c1', 'busP', 'plus', 'c1', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-busM-c1', 'busM', 'minus', 'c1', 'minus', { edgeDomain: 'DC_12V' }),
    ];

    const model = resolveDcReturnPairs(nodes, edges);
    expect(model.byNegativeEdgeId.get('e-b1-shunt')?.positiveEdgeIds).toEqual(['e-b1-sw']);
    expect(model.byNegativeEdgeId.get('e-b2-shunt')?.positiveEdgeIds).toEqual(['e-b2-sw']);
    expect(model.byNegativeEdgeId.get('e-shunt-busM')).toEqual({
      negativeEdgeId: 'e-shunt-busM',
      positiveEdgeIds: ['e-sw-busP'],
      reason: 'split-busbar-feeder',
      isGroundTie: false,
    });
  });

  it('behandelt umgekehrte Shunt-Kanten, direkte Zielknoten sowie Sonderfälle bei parallelen Quellen und isolierten Minus-Sammelschienen', () => {
    // 1) Umgekehrte Kante shunt -> bat (Quell-Shunt-Hauptstrang ohne Minus-Busbar)
    const revNodes: Node[] = [
      node('bat', 'battery', { capacity: 100 }),
      node('shunt', 'shunt', { rating: 500 }),
      node('fuse', 'fuse', { rating: 100 }),
      node('c1', 'consumer', { watts: 60 }),
    ];
    const revEdges: Edge[] = [
      edge('e-bat-fuse', 'bat', 'plus', 'fuse', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-fuse-c1', 'fuse', 'plus', 'c1', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-bat', 'shunt', 'minus', 'bat', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-c1', 'shunt', 'minus', 'c1', 'minus', { edgeDomain: 'DC_12V' }),
    ];
    const revModel = resolveDcReturnPairs(revNodes, revEdges);
    expect(revModel.byNegativeEdgeId.get('e-shunt-bat')).toEqual({
      negativeEdgeId: 'e-shunt-bat',
      positiveEdgeIds: ['e-bat-fuse'],
      reason: 'source-shunt-feeder',
      isGroundTie: false,
    });

    // 2) Parallele Quellen am Shunt mit umgekehrter Kante fb -> shunt (direkter Zielknoten -> pass-through-chain)
    const directNodes: Node[] = [
      node('b1', 'battery', { capacity: 100 }),
      node('b2', 'battery', { capacity: 100 }),
      node('sw', 'mainSwitch', { rating: 250 }),
      node('shunt', 'shunt', { rating: 500 }),
      node('fb', 'fusedBusbar', { rating: 400 }),
    ];
    const directEdges: Edge[] = [
      edge('e-b1-sw', 'b1', 'plus', 'sw', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-b2-sw', 'b2', 'plus', 'sw', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-sw-fb', 'sw', 'plus', 'fb', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-b1', 'shunt', 'minus', 'b1', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-b2', 'shunt', 'minus', 'b2', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-fb-shunt', 'fb', 'minus', 'shunt', 'minus', { edgeDomain: 'DC_12V' }),
    ];
    const directModel = resolveDcReturnPairs(directNodes, directEdges);
    expect(directModel.byNegativeEdgeId.get('e-fb-shunt')).toEqual({
      negativeEdgeId: 'e-fb-shunt',
      positiveEdgeIds: ['e-sw-fb'],
      reason: 'pass-through-chain',
      isGroundTie: false,
    });

    // 3) Parallele Quellen am Shunt ohne gemeinsame Plus-Kante (disjunkte Direktpfade) -> unmatched
    const disjointEdges: Edge[] = [
      edge('e-b1-fb', 'b1', 'plus', 'fb', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-b2-fb', 'b2', 'plus', 'fb', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-b1', 'shunt', 'minus', 'b1', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-b2', 'shunt', 'minus', 'b2', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-fb-shunt', 'fb', 'minus', 'shunt', 'minus', { edgeDomain: 'DC_12V' }),
    ];
    expect(resolveDcReturnPairs(directNodes, disjointEdges).byNegativeEdgeId.get('e-fb-shunt')?.reason).toBe(
      'unmatched'
    );

    // 4) Parallele Quellen am Shunt, aber zweite Batterie hat keinen Plus-Pfad -> unmatched
    const missingPathEdges: Edge[] = [
      edge('e-b1-sw', 'b1', 'plus', 'sw', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-sw-fb', 'sw', 'plus', 'fb', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-b1', 'shunt', 'minus', 'b1', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-b2', 'shunt', 'minus', 'b2', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-fb-shunt', 'fb', 'minus', 'shunt', 'minus', { edgeDomain: 'DC_12V' }),
    ];
    expect(
      resolveDcReturnPairs(directNodes, missingPathEdges).byNegativeEdgeId.get('e-fb-shunt')?.reason
    ).toBe('unmatched');

    // 5) Parallele Quellen am Shunt an mehrdeutiger Minus-Sammelschiene -> ambiguous
    const ambNodes: Node[] = [
      node('b1', 'battery', { capacity: 100 }),
      node('b2', 'battery', { capacity: 100 }),
      node('shunt', 'shunt', { rating: 500 }),
      node('busP1', 'busbar', { label: 'Plus 1' }),
      node('busP2', 'busbar', { label: 'Plus 2' }),
      node('busM', 'busbar', { label: 'Minus' }),
      node('c1', 'consumer', { watts: 30 }),
      node('c2', 'consumer', { watts: 30 }),
    ];
    const ambEdges: Edge[] = [
      edge('e-p1-c1', 'busP1', 'plus', 'c1', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-p2-c2', 'busP2', 'plus', 'c2', 'plus', { edgeDomain: 'DC_12V' }),
      edge('e-b1-shunt', 'b1', 'minus', 'shunt', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-b2-shunt', 'b2', 'minus', 'shunt', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-shunt-busM', 'shunt', 'minus', 'busM', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-busM-c1', 'busM', 'minus', 'c1', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-busM-c2', 'busM', 'minus', 'c2', 'minus', { edgeDomain: 'DC_12V' }),
    ];
    expect(resolveDcReturnPairs(ambNodes, ambEdges).byNegativeEdgeId.get('e-shunt-busM')?.reason).toBe(
      'ambiguous'
    );

    // 6) Minus-Sammelschiene nur an Masse bzw. ohne passenden Plus-Partner oder Fuse-Hub -> kein Partner
    const isoNodes: Node[] = [
      node('busM-gnd', 'busbar', { label: 'Nur Masse' }),
      node('gnd', 'ground', {}),
      node('busM-lonely', 'busbar', { label: 'Ohne Plus' }),
      node('cLonely', 'consumer', { watts: 20 }),
    ];
    const isoEdges: Edge[] = [
      edge('e-bm-gnd', 'busM-gnd', 'minus', 'gnd', 'minus', { edgeDomain: 'DC_12V' }),
      edge('e-bm-c', 'busM-lonely', 'minus', 'cLonely', 'minus', { edgeDomain: 'DC_12V' }),
    ];
    const isoModel = resolveDcReturnPairs(isoNodes, isoEdges);
    expect(isoModel.plusBusbarByMinusBusbarId.size).toBe(0);
    expect(isoModel.byNegativeEdgeId.get('e-bm-gnd')?.reason).toBe('reference-tie');
    expect(isoModel.byNegativeEdgeId.get('e-bm-c')?.reason).toBe('unmatched');
  });
});
