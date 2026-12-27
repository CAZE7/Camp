import { describe, expect, it } from 'vitest';
import {
  designatorForIndex,
  designatorMapFor,
  nodesWithUniqueDesignators,
  resolvedDesignator,
} from './designators';

/**
 * Nachtest 2026-10-16 + IEC 81346: Jedes Bauteil im Plan bekommt eine eindeutige,
 * 1-basierte sequenzielle Kennung je IEC-81346-Klasse (G1, G2, W1, W2, W3, E1, E2, GND)
 * ohne Punkt-Suffixe, ohne PE auf 12-V-Karosseriemasse, ohne W0 und ohne U1.
 */
describe('designatorMapFor (IEC 81346 sequenziell ohne Kollisionen)', () => {
  it('nummeriert gleiche IEC-81346-Klassen 1-basiert durch ohne Punkt-Suffixe', () => {
    const map = designatorMapFor([
      { id: 'b1', type: 'battery' },
      { id: 'c1', type: 'consumer' },
      { id: 'b2', type: 'battery' },
      { id: 'c2', type: 'consumer' },
      { id: 'c3', type: 'consumer' },
    ]);
    expect(map.get('b1')).toBe('G1');
    expect(map.get('b2')).toBe('G2');
    expect(map.get('c1')).toBe('E1');
    expect(map.get('c2')).toBe('E2');
    expect(map.get('c3')).toBe('E3');
  });

  it('nummeriert mehrere Typen derselben Klasse (G und W) kollisionsfrei durch', () => {
    const map = designatorMapFor([
      { id: 'm1', type: 'mpptController' },
      { id: 'm2', type: 'mpptController' },
      { id: 'd1', type: 'dcdcCharger' },
      { id: 'a1', type: 'acBatteryCharger' },
      { id: 'c1', type: 'charger' },
      { id: 'bus1', type: 'busbar' },
      { id: 'fbus1', type: 'fusedBusbar' },
      { id: 'cond1', type: 'conduit' },
      { id: 'inv1', type: 'inverter' },
      { id: 'ebl1', type: 'electroblock' },
      { id: 'gnd1', type: 'ground' },
      { id: 'gnd2', type: 'ground' },
    ]);
    expect(map.get('m1')).toBe('G1');
    expect(map.get('m2')).toBe('G2');
    expect(map.get('d1')).toBe('G3');
    expect(map.get('a1')).toBe('G4');
    expect(map.get('c1')).toBe('G5');
    expect(map.get('bus1')).toBe('W1');
    expect(map.get('fbus1')).toBe('W2');
    expect(map.get('cond1')).toBe('W3');
    expect(map.get('inv1')).toBe('T1');
    expect(map.get('ebl1')).toBe('A1');
    expect(map.get('gnd1')).toBe('GND');
    expect(map.get('gnd2')).toBe('GND2');
    expect(new Set(map.values()).size).toBe(map.size);
  });

  it('ignoriert unbekannte Typen statt zu raten', () => {
    const map = designatorMapFor([
      { id: 'w1', type: 'pump' },
      { id: 'x1', type: undefined },
    ]);
    expect(map.size).toBe(0);
  });

  it('designatorForIndex nummeriert 1-basiert je Klasse ohne Punkt-Suffix', () => {
    expect(designatorForIndex('W1', 0)).toBe('W1');
    expect(designatorForIndex('W1', 1)).toBe('W2');
    expect(designatorForIndex('W2', 2)).toBe('W3');
    expect(designatorForIndex('GND', 0)).toBe('GND');
    expect(designatorForIndex('GND', 1)).toBe('GND2');
  });

  it('schreibt eindeutige Bezeichnungen auf Vorlagen und doppelte Altpläne', () => {
    const stamped = nodesWithUniqueDesignators([
      { id: 'starter', type: 'battery', data: { label: 'Starterbatterie', designator: 'G1' } },
      { id: 'lithium', type: 'battery', data: { label: 'Lithium', designator: 'G1.2' } },
      { id: 'mppt', type: 'mpptController', data: { label: 'MPPT' } },
      { id: 'booster', type: 'dcdcCharger', data: { label: 'Ladebooster' } },
    ]);
    const labels = stamped.map((node) => (node.data as { designator: string }).designator);
    expect(labels).toEqual(['G1', 'G2', 'G3', 'G4']);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('fällt ohne Kontext auf die gespeicherte Bezeichnung zurück', () => {
    expect(resolvedDesignator(new Map(), 'bat', { designator: 'G2' })).toBe('G2');
    expect(resolvedDesignator(new Map([['bat', 'G1']]), 'bat', { designator: 'G9' })).toBe('G1');
  });
});
