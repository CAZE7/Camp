import { describe, expect, it } from 'vitest';
import { BUILTIN_COMPONENT_SPECS } from '../../components/registry/builtinComponents';
import type { PlannerNodeType } from '../../components/nodes/types';
import {
  BUSBAR_FUSE_DEPENDENT_KEYS,
  ELECTRIC_NODE_TYPES,
  NON_CONNECTABLE_NODE_TYPES,
  WATER_GRAY_SOURCE_TYPES,
  WATER_GRAY_TARGET_TYPES,
  WATER_NODE_TYPES,
  allowedPoleForNode,
  busbarFuseKeysToClear,
  busbarRoleOf,
  handlePolarity,
  isBusbarFused,
  isConnectableNodeType,
  isGrayWaterBackflow,
} from './connectionPolicy';
import { SOLAR_NODE_TYPES } from './handleDomains';

/**
 * lib/domain/connectionPolicy.test.ts — die Deny-by-default-Liste wird gemessen.
 *
 * AUDIT V1: `isConnectionAllowed` war fail-open, weil nichts deklarieren musste,
 * welche Bauteiltypen der Planer überhaupt kennt. Diese Liste lebt jetzt in
 * `lib/domain/connectionPolicy.ts` — und nach ARCH-001 darf `lib/` nicht von
 * `components/` abhängen, also ist sie eine zweite Tabelle neben der Registry.
 * Dasselbe Muster wie bei `handleDomains.test.ts`: Der Test hält beide zusammen,
 * damit keine Kopie unbemerkt auseinanderläuft.
 */

/** Typen, die der Planer kennt, die aber KEIN Katalog-Bauteil sind. */
const NON_REGISTRY_TYPES: readonly string[] = ['roofSolar', 'roofWindow', 'roofBackground'];

describe('connectionPolicy — eine Typ-Tabelle, zwei Verbraucher (AUDIT V1)', () => {
  it('jeder Registry-Eintrag steht im richtigen Modus in der Lib-Tabelle', () => {
    const mismatches: string[] = [];
    for (const spec of BUILTIN_COMPONENT_SPECS) {
      const inElectric = ELECTRIC_NODE_TYPES.includes(spec.id);
      const inWater = WATER_NODE_TYPES.includes(spec.id);
      const inNonConnectable = NON_CONNECTABLE_NODE_TYPES.includes(spec.id);
      const hasHandles = spec.handles.length > 0;
      const expectedElectric = hasHandles && spec.mode === 'electric';
      const expectedWater = hasHandles && spec.mode === 'water';
      const expectedNonConnectable = !hasHandles;
      if (
        inElectric !== expectedElectric ||
        inWater !== expectedWater ||
        inNonConnectable !== expectedNonConnectable
      ) {
        mismatches.push(
          `${spec.id}: Registry mode=${spec.mode} handles=${spec.handles.length}, Lib electric=${inElectric} water=${inWater} nonConnectable=${inNonConnectable}`
        );
      }
    }
    expect(
      mismatches,
      'Die Deny-by-default-Liste in lib/domain/connectionPolicy.ts ist nicht mehr deckungsgleich ' +
        'mit components/registry/builtinComponents.ts — bitte nachziehen.\n  ' +
        mismatches.join('\n  ')
    ).toEqual([]);
  });

  it('enthält keinen Typ, den weder Registry noch Dachelemente kennen', () => {
    const known = new Set<string>([...BUILTIN_COMPONENT_SPECS.map((spec) => spec.id), ...NON_REGISTRY_TYPES]);
    const orphans = [...ELECTRIC_NODE_TYPES, ...WATER_NODE_TYPES, ...NON_CONNECTABLE_NODE_TYPES].filter(
      (type) => !known.has(type)
    );
    expect(orphans, 'Toter Eintrag: diesen Bauteiltyp gibt es nirgends').toEqual([]);
  });

  it('deckt jeden deklarierten Node-Typ der App ab (keine Lücke im Deny-by-default)', () => {
    // `PlannerNodeType` ist die Typ-Union der App (components/nodes/types.ts).
    // Ein neuer Bauteiltyp, der hier nicht auftaucht, wäre beim Ziehen
    // unerreichbar — deshalb wird die Abdeckung gegen die Union geprüft.
    const declared: PlannerNodeType[] = [
      'battery',
      'busbar',
      'charger',
      'conduit',
      'consumer',
      'consumer230v',
      'dcdcCharger',
      'acBatteryCharger',
      'mpptController',
      'fuse',
      'ground',
      'inverter',
      'shorePower',
      'transferSwitch',
      'shunt',
      'solar',
      'roofSolar',
      'roofWindow',
      'roofBackground',
      'freshWaterTank',
      'grayWaterTank',
      'pump',
      'accumulator',
      'preFilter',
      'sink',
      'shower',
    ];
    const covered = [...ELECTRIC_NODE_TYPES, ...WATER_NODE_TYPES, ...NON_CONNECTABLE_NODE_TYPES];
    const missing = declared.filter((type) => !covered.includes(type));
    expect(missing, 'Diese Typen sind in keiner Liste — sie wären nie verbindbar').toEqual([]);
  });

  it('Solar-Typen sind elektrisch verbindbar, Dachelemente ohne Anschluss nicht', () => {
    for (const solarType of SOLAR_NODE_TYPES) {
      expect(isConnectableNodeType(solarType, 'electric')).toBe(true);
    }
    expect(isConnectableNodeType('roofWindow', 'electric')).toBe(false);
    expect(isConnectableNodeType('roofBackground', 'electric')).toBe(false);
    expect(isConnectableNodeType('conduit', 'electric')).toBe(false);
    expect(isConnectableNodeType('conduit', 'water')).toBe(false);
    // Modus-Trennung:
    expect(isConnectableNodeType('pump', 'water')).toBe(true);
    expect(isConnectableNodeType('pump', 'electric')).toBe(false);
    expect(isConnectableNodeType('battery', 'water')).toBe(false);
    // Unbekannt/leer:
    expect(isConnectableNodeType(undefined, 'electric')).toBe(false);
    expect(isConnectableNodeType('', 'electric')).toBe(false);
    expect(isConnectableNodeType('dachluke', 'electric')).toBe(false);
  });

  it('Polarität ist eine Rolle, kein Namens-Präfix', () => {
    // Die echten Handle-Ids der Bauteile (components/nodes/*.tsx):
    for (const spec of BUILTIN_COMPONENT_SPECS) {
      for (const handle of spec.handles) {
        const expected =
          handle.id === 'plus' ||
          handle.id === 'pv_plus' ||
          handle.id === 'dc_in_plus' ||
          handle.id === 'dc_out_plus' ||
          /^slot-[1-4]-plus$/.test(handle.id)
            ? 'plus'
            : handle.id === 'minus' ||
                handle.id === 'pv_minus' ||
                handle.id === 'dc_in_minus' ||
                handle.id === 'dc_out_minus' ||
                /^slot-[1-4]-minus$/.test(handle.id)
              ? 'minus'
              : null;
        expect(handlePolarity(handle.id), `${spec.id}.${handle.id}`).toBe(expected);
      }
    }
    // Fantasie-Ids, die `includes('plus')` früher zu Polen machte:
    expect(handlePolarity('in-plus')).toBeNull();
    expect(handlePolarity('surplus')).toBeNull();
    expect(handlePolarity('minus-sensor')).toBeNull();
    expect(handlePolarity(null)).toBeNull();
    expect(handlePolarity(undefined)).toBeNull();
  });

  it('Sammelschienen-Rolle: data.role schlägt Label, Zweipol-Begriffe schlagen Plus/Minus, sonst unknown', () => {
    expect(busbarRoleOf({ role: 'positive' })).toBe('positive');
    expect(busbarRoleOf({ role: 'negative' })).toBe('negative');
    expect(busbarRoleOf({ role: 'dual' })).toBe('dual');
    expect(busbarRoleOf({ label: 'Plus-Schiene' })).toBe('positive');
    expect(busbarRoleOf({ label: 'Minus-Schiene' })).toBe('negative');
    expect(busbarRoleOf({ label: 'Blue Sea DualBus Plus 150A' })).toBe('dual');
    expect(busbarRoleOf({ label: 'Zweipolige Sammelschiene Plus' })).toBe('dual');
    expect(busbarRoleOf({ label: 'Blue Sea ST Blade 6-fach (Plus/Minus)' })).toBe('dual');
    expect(busbarRoleOf({ label: 'Sammelschiene (+/-)' })).toBe('dual');
    expect(busbarRoleOf({ role: 'positive', label: 'Minus-Schiene' })).toBe('positive');
    expect(busbarRoleOf({ role: 'positive', label: 'Blue Sea DualBus Plus 150A' })).toBe('positive');
    expect(busbarRoleOf({ label: 'Blue Sea PowerBar 600A' })).toBe('unknown');
    expect(busbarRoleOf({})).toBe('unknown');
    expect(busbarRoleOf(undefined)).toBe('unknown');
  });

  it('isBusbarFused schließt Minus-Sammelschienen aus und verlangt fused === true', () => {
    expect(isBusbarFused({ role: 'positive', fused: true })).toBe(true);
    expect(isBusbarFused({ role: 'dual', fused: true })).toBe(true);
    expect(isBusbarFused({ label: 'Sammelschiene', fused: true })).toBe(true);
    expect(isBusbarFused({ role: 'negative', fused: true })).toBe(false);
    expect(isBusbarFused({ label: 'Minus-Sammelschiene', fused: true })).toBe(false);
    expect(isBusbarFused({ role: 'positive', fused: false })).toBe(false);
    expect(isBusbarFused({ role: 'positive' })).toBe(false);
    expect(isBusbarFused(undefined)).toBe(false);
  });

  it('busbarFuseKeysToClear identifiziert zu löschende Sicherungsfelder bei Minus-Rolle oder fused !== true', () => {
    expect(BUSBAR_FUSE_DEPENDENT_KEYS).toEqual([
      'fuseSlots',
      'branchFuseRating',
      'fuseType',
      'fuseMaxVoltageV',
      'fuseBreakingCapacity',
    ]);

    const fullFuseData = {
      fused: true,
      fuseSlots: 4,
      branchFuseRating: 100,
      fuseType: 'mega',
      fuseMaxVoltageV: 58,
      fuseBreakingCapacity: 2000,
    };

    expect(busbarFuseKeysToClear({ role: 'positive', ...fullFuseData })).toEqual([]);
    expect(busbarFuseKeysToClear({ role: 'dual', ...fullFuseData })).toEqual([]);
    expect(busbarFuseKeysToClear({ role: 'negative', ...fullFuseData })).toEqual([
      'fused',
      'fuseSlots',
      'branchFuseRating',
      'fuseType',
      'fuseMaxVoltageV',
      'fuseBreakingCapacity',
    ]);
    expect(busbarFuseKeysToClear({ label: 'Minus-Sammelschiene', ...fullFuseData })).toEqual([
      'fused',
      'fuseSlots',
      'branchFuseRating',
      'fuseType',
      'fuseMaxVoltageV',
      'fuseBreakingCapacity',
    ]);
    expect(busbarFuseKeysToClear({ role: 'positive', ...fullFuseData, fused: false })).toEqual([
      'fuseSlots',
      'branchFuseRating',
      'fuseType',
      'fuseMaxVoltageV',
      'fuseBreakingCapacity',
    ]);
    expect(busbarFuseKeysToClear({ role: 'positive', fuseType: 'anl' })).toEqual(['fuseType']);
    expect(busbarFuseKeysToClear(undefined)).toEqual([]);
  });

  it('allowedPoleForNode erzwingt einpolige Bauteile und typisierte Sammelschienen', () => {
    expect(allowedPoleForNode('shunt')).toBe('minus');
    expect(allowedPoleForNode('ground')).toBe('minus');
    expect(allowedPoleForNode('fuse')).toBe('plus');
    expect(allowedPoleForNode('mainSwitch')).toBe('plus');
    expect(allowedPoleForNode('busbar', { role: 'positive' })).toBe('plus');
    expect(allowedPoleForNode('busbar', { role: 'negative' })).toBe('minus');
    expect(allowedPoleForNode('busbar', { role: 'dual' })).toBeNull();
    expect(allowedPoleForNode('busbar', { label: 'Blue Sea DualBus Plus 150A' })).toBeNull();
    expect(allowedPoleForNode('busbar', { label: 'Minus-Schiene' })).toBe('minus');
    expect(allowedPoleForNode('busbar', {})).toBeNull();
    expect(allowedPoleForNode('battery', {})).toBeNull();
    expect(allowedPoleForNode('consumer', {})).toBeNull();
  });

  it('isGrayWaterBackflow blockiert Abwasser-Ausgänge auf Nicht-Grauwasser-Ziele', () => {
    for (const type of [...WATER_GRAY_SOURCE_TYPES, ...WATER_GRAY_TARGET_TYPES]) {
      expect(WATER_NODE_TYPES).toContain(type);
    }

    const nonGrayTargets = WATER_NODE_TYPES.filter((type) => !WATER_GRAY_TARGET_TYPES.includes(type));
    for (const sourceType of WATER_GRAY_SOURCE_TYPES) {
      for (const targetType of nonGrayTargets) {
        expect(isGrayWaterBackflow(sourceType, targetType), `${sourceType} -> ${targetType}`).toBe(true);
      }
      for (const grayTarget of WATER_GRAY_TARGET_TYPES) {
        expect(isGrayWaterBackflow(sourceType, grayTarget), `${sourceType} -> ${grayTarget}`).toBe(false);
      }
    }

    const nonGraySources = WATER_NODE_TYPES.filter((type) => !WATER_GRAY_SOURCE_TYPES.includes(type));
    for (const sourceType of nonGraySources) {
      for (const targetType of WATER_NODE_TYPES) {
        expect(isGrayWaterBackflow(sourceType, targetType), `${sourceType} -> ${targetType}`).toBe(false);
      }
    }

    expect(isGrayWaterBackflow(undefined, 'freshWaterTank')).toBe(false);
    expect(isGrayWaterBackflow('grayWaterTank', undefined)).toBe(false);
    expect(isGrayWaterBackflow('', 'sink')).toBe(false);
    expect(isGrayWaterBackflow('sink', '')).toBe(false);
  });
});
