import { describe, it, expect } from 'vitest';
import {
  BUILTIN_COMPONENT_DEFAULTS,
  DEFAULT_SOLAR_VOLTAGE,
  getComponentDefaults,
  solarAmpsForWatts,
} from './componentDefaults';

describe('lib/domain/componentDefaults', () => {
  it('derives solar current rounded to 0.1 A from voltage', () => {
    expect(DEFAULT_SOLAR_VOLTAGE).toBe(18);
    expect(solarAmpsForWatts(200)).toBe(11.1);
    expect(solarAmpsForWatts(300)).toBe(16.7);
    expect(solarAmpsForWatts(0)).toBe(0);
  });

  it('returns defaults for all built-in electric component types', () => {
    expect(getComponentDefaults('battery')).toEqual(BUILTIN_COMPONENT_DEFAULTS.battery);
    expect(getComponentDefaults('busbar')).toEqual({ role: 'positive', rating: 250 });
    expect(getComponentDefaults('consumer')).toEqual({ watts: 50, hours: 2 });
    expect(getComponentDefaults('mpptController')).toEqual({ amps: 30, efficiency: 95 });
    expect(getComponentDefaults('dcdcCharger')).toEqual({ amps: 30, efficiency: 90 });
    expect(getComponentDefaults('acBatteryCharger')).toEqual({ amps: 20, efficiency: 90 });
    expect(getComponentDefaults('charger')).toEqual({ amps: 10, efficiency: 90 });
    expect(getComponentDefaults('solar')).toEqual({ watts: 200, vmp: 18, amps: 11.1 });
    expect(getComponentDefaults('inverter')).toEqual({
      watts: 1000,
      continuousPower: 1000,
      efficiency: 85,
      hasTransferSwitch: false,
    });
    expect(getComponentDefaults('consumer230v')).toEqual({ watts: 500, hours: 0.5 });
    expect(getComponentDefaults('fuse')).toEqual({ rating: 100 });
    expect(getComponentDefaults('mainSwitch')).toEqual({ rating: 250 });
    expect(getComponentDefaults('shunt')).toEqual({ rating: 500 });
    expect(getComponentDefaults('shorePower')).toEqual({ hasRcd: false });
    expect(getComponentDefaults('transferSwitch')).toEqual({ transferSwitchAmps: 16, interlocked: true });
    expect(getComponentDefaults('conduit')).toEqual({ conduitType: 'EN 20' });
  });

  it('recalculates solar amps when wattsOverride is provided', () => {
    expect(getComponentDefaults('solar', 300)).toEqual({
      watts: 300,
      vmp: 18,
      amps: 16.7,
    });
    expect(getComponentDefaults('solar', 0)).toEqual({
      watts: 0,
      vmp: 18,
      amps: 0,
    });
  });

  it('returns undefined for types without defaults or prototype keys', () => {
    expect(getComponentDefaults('ground')).toBeUndefined();
    expect(getComponentDefaults('pump')).toBeUndefined();
    expect(getComponentDefaults('toString')).toBeUndefined();
    expect(getComponentDefaults('constructor')).toBeUndefined();
  });
});
