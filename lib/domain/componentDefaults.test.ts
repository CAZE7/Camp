import { describe, it, expect } from 'vitest';
import {
  BUILTIN_COMPONENT_DEFAULTS,
  DEFAULT_SOLAR_VOLTAGE,
  getComponentDefaults,
  getPlacementDefaults,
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

  describe('getPlacementDefaults', () => {
    it('strips all preset-managed keys for solar presets omitting amps', () => {
      expect(
        getPlacementDefaults(
          'solar',
          {
            presetId: 'custom-solar-400',
            watts: 400,
            vmp: 31.2,
            voc: 37.5,
            isc: 13.5,
          },
          400
        )
      ).toBeUndefined();
    });

    it('strips all preset-managed keys for pure inverter presets omitting hasTransferSwitch', () => {
      expect(
        getPlacementDefaults(
          'inverter',
          {
            presetId: 'victron-phoenix-12-500',
            watts: 400,
            continuousPower: 400,
            efficiency: 90,
          },
          400
        )
      ).toBeUndefined();
    });

    it('preserves non-managed plan-context defaults on fusedBusbar and electroblock presets', () => {
      expect(
        getPlacementDefaults('fusedBusbar', {
          presetId: 'custom-fused-busbar',
          rating: 500,
          slot1Rating: 200,
        })
      ).toEqual({
        slot1Label: BUILTIN_COMPONENT_DEFAULTS.fusedBusbar.slot1Label,
        slot2Label: BUILTIN_COMPONENT_DEFAULTS.fusedBusbar.slot2Label,
        slot3Label: BUILTIN_COMPONENT_DEFAULTS.fusedBusbar.slot3Label,
        slot4Label: BUILTIN_COMPONENT_DEFAULTS.fusedBusbar.slot4Label,
      });

      expect(
        getPlacementDefaults('electroblock', {
          presetId: 'custom-ebl',
          eblModel: 'Custom EBL',
          amps: 18,
          hasInternalTrennrelais: true,
        })
      ).toEqual({
        trennrelaisDisabled: BUILTIN_COMPONENT_DEFAULTS.electroblock.trennrelaisDisabled,
        trennrelaisMode: BUILTIN_COMPONENT_DEFAULTS.electroblock.trennrelaisMode,
        shuntRouting: BUILTIN_COMPONENT_DEFAULTS.electroblock.shuntRouting,
      });
    });

    it('retains default positive role on busbar presets omitting role and omits it when explicit', () => {
      expect(
        getPlacementDefaults('busbar', {
          presetId: 'blue-sea-powerbar-600a',
          rating: 600,
        })
      ).toEqual({ role: 'positive' });

      expect(
        getPlacementDefaults('busbar', {
          presetId: 'bluesea-2301-busbar-150a',
          role: 'negative',
          rating: 150,
        })
      ).toBeUndefined();
    });

    it('computes non-preset solar amps from explicit vmp or legacy voltage instead of 18 V', () => {
      expect(getPlacementDefaults('solar', { vmp: 31.2 }, 400)).toEqual({
        vmp: 31.2,
        amps: 12.8,
        watts: 400,
      });

      expect(getPlacementDefaults('solar', { watts: 400, vmp: 31.2 })).toEqual({
        vmp: 31.2,
        amps: 12.8,
        watts: 400,
      });

      expect(getPlacementDefaults('solar', { voltage: 31.2 }, 400)).toEqual({
        amps: 12.8,
        watts: 400,
      });

      expect(getPlacementDefaults('solar', {}, 400)).toEqual({
        vmp: 18,
        amps: 22.2,
        watts: 400,
      });
    });

    it('treats blank presetId as non-preset and returns undefined for unknown types', () => {
      expect(getPlacementDefaults('solar', { presetId: '   ', vmp: 31.2 }, 400)).toEqual({
        vmp: 31.2,
        amps: 12.8,
        watts: 400,
      });
      expect(getPlacementDefaults('ground', { presetId: 'any' })).toBeUndefined();
      expect(getPlacementDefaults('constructor', { presetId: 'any' })).toBeUndefined();
    });
  });
});
