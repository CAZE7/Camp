import { describe, expect, it, beforeEach } from 'vitest';
import {
  BUILTIN_COMPONENT_SPECS,
  HARDWARE_PRESETS,
  componentCount,
  getComponentSpec,
  hasComponentSpec,
  listHardwarePresets,
  listPresetManufacturers,
} from './index';
import { sanitizeNodeDataBySchema } from '../../lib/nodeSchema';
import { usePlannerStore } from '../../store/usePlannerStore';

describe('Hardware-Preset-Katalog (components/registry/hardwarePresets.ts)', () => {
  it('registriert keine doppelten React-Flow-Knotentypen in der Registry', () => {
    expect(componentCount()).toBe(BUILTIN_COMPONENT_SPECS.length);
  });

  it('hat eindeutige Preset-IDs und verweist ausschließlich auf bekannte Registry-Typen', () => {
    const ids = HARDWARE_PRESETS.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(HARDWARE_PRESETS.length).toBeGreaterThanOrEqual(20);

    for (const preset of HARDWARE_PRESETS) {
      expect(hasComponentSpec(preset.type), `${preset.id}: unbekannter Typ ${preset.type}`).toBe(true);
      const spec = getComponentSpec(preset.type);
      expect(spec?.mode, `${preset.id}: Mode stimmt nicht mit Spec überein`).toBe(preset.mode);
      expect(spec?.selectable, `${preset.id}: zeigt auf nicht-auswählbaren Typ`).not.toBe(false);
    }
  });

  it('jedes Preset besteht sanitizeNodeDataBySchema ohne entfernte Felder', () => {
    for (const preset of HARDWARE_PRESETS) {
      const { data, removedFields } = sanitizeNodeDataBySchema(
        preset.type,
        preset.data as Record<string, unknown>
      );
      expect(removedFields, `${preset.id}: entfernte Felder ${removedFields.join(', ')}`).toEqual([]);
      expect(data.presetId).toBe(preset.id);
      expect(data.manufacturer).toBe(preset.manufacturer);
      expect(data.model).toBe(preset.model);
    }
  });

  it('deckt alle geforderten Marken und Hardware-Kategorien mit technischen Eckdaten ab', () => {
    const electricManufacturers = listPresetManufacturers('electric');
    expect(electricManufacturers).toEqual(expect.arrayContaining(['Victron Energy', 'Renogy', 'Ective']));
    const waterManufacturers = listPresetManufacturers('water');
    expect(waterManufacturers).toContain('Seaflo');

    const batteries = HARDWARE_PRESETS.filter((p) => p.type === 'battery');
    expect(batteries.some((b) => b.data.chemistry === 'LiFePO4')).toBe(true);
    expect(batteries.some((b) => b.data.chemistry === 'AGM')).toBe(true);
    for (const battery of batteries) {
      expect(typeof battery.data.capacity).toBe('number');
      expect(typeof battery.data.nominalVoltage).toBe('number');
      if (battery.data.chemistry === 'LiFePO4') {
        expect(typeof battery.data.bmsContinuousDischarge).toBe('number');
        expect(typeof battery.data.bmsPeakDischarge).toBe('number');
        expect(typeof battery.data.bmsContinuousCharge).toBe('number');
      }
    }

    const mppts = HARDWARE_PRESETS.filter((p) => p.type === 'mpptController');
    expect(mppts.length).toBeGreaterThan(0);
    for (const mppt of mppts) {
      expect(typeof mppt.data.amps).toBe('number');
      expect(typeof mppt.data.efficiency).toBe('number');
      expect(typeof mppt.data.maxPvVoltage).toBe('number');
    }

    const dcdc = HARDWARE_PRESETS.filter((p) => p.type === 'dcdcCharger');
    expect(dcdc.length).toBeGreaterThan(0);
    for (const charger of dcdc) {
      expect(typeof charger.data.amps).toBe('number');
      expect(typeof charger.data.efficiency).toBe('number');
    }

    const acChargers = HARDWARE_PRESETS.filter((p) => p.type === 'acBatteryCharger');
    expect(acChargers.length).toBeGreaterThan(0);
    for (const charger of acChargers) {
      expect(typeof charger.data.amps).toBe('number');
      expect(typeof charger.data.efficiency).toBe('number');
    }

    const panels = HARDWARE_PRESETS.filter((p) => p.type === 'solar');
    expect(panels.length).toBeGreaterThan(0);
    for (const panel of panels) {
      expect(typeof panel.data.watts).toBe('number');
      expect(typeof panel.data.vmp).toBe('number');
      expect(panel.data.voltage).toBeUndefined();
      expect(typeof panel.data.amps).toBe('number');
      expect(typeof panel.data.voc).toBe('number');
      expect(typeof panel.data.isc).toBe('number');
      expect(typeof panel.data.tempCoefficient).toBe('number');
      // Kanonische Einheit: Bruch pro Kelvin (z. B. -0.0035), nicht Prozentwert (-0.35).
      expect(Math.abs(panel.data.tempCoefficient as number)).toBeLessThan(0.02);
    }

    const inverters = HARDWARE_PRESETS.filter((p) => p.type === 'inverter');
    expect(inverters.length).toBeGreaterThan(0);
    for (const inverter of inverters) {
      expect(typeof inverter.data.continuousPower).toBe('number');
      expect(typeof inverter.data.watts).toBe('number');
      expect(typeof inverter.data.idleWatts).toBe('number');
      expect(typeof inverter.data.surgePower).toBe('number');
    }

    const mp1600 = HARDWARE_PRESETS.find((p) => p.id === 'victron-multiplus-12-1600-70');
    expect(mp1600?.data).toMatchObject({
      chargerAmps: 70,
      hasTransferSwitch: true,
      transferSwitchAmps: 16,
      acInputLimitAmps: 16,
    });
    const mp2000 = HARDWARE_PRESETS.find((p) => p.id === 'victron-multiplus-12-2000-80');
    expect(mp2000?.data).toMatchObject({
      chargerAmps: 80,
      hasTransferSwitch: true,
      transferSwitchAmps: 32,
      acInputLimitAmps: 32,
    });
    const mp3000 = HARDWARE_PRESETS.find((p) => p.id === 'victron-multiplus-12-3000-120-50');
    expect(mp3000?.data).toMatchObject({
      continuousPower: 2400,
      chargerAmps: 120,
      hasTransferSwitch: true,
      transferSwitchAmps: 50,
    });

    const pumps = listHardwarePresets('water').filter((p) => p.type === 'pump');
    expect(pumps.length).toBeGreaterThan(0);

    const electricPresets = listHardwarePresets('electric');
    expect(electricPresets.length).toBeGreaterThanOrEqual(45);
    for (const preset of electricPresets) {
      expect(
        preset.supportedVoltages && preset.supportedVoltages.length > 0,
        `${preset.id}: supportedVoltages fehlt`
      ).toBe(true);
      expect(preset.supportedVoltages, `${preset.id}: muss 12 V einschließen`).toContain(12);
    }

    const lynx = HARDWARE_PRESETS.find((p) => p.id === 'victron-lynx-distributor-1000');
    expect(lynx?.data).toMatchObject({
      role: 'dual',
      rating: 1000,
      fused: true,
      fuseSlots: 4,
      fuseType: 'mega',
    });
    expect(lynx?.supportedVoltages).toEqual([12, 24, 48]);

    const smartShunt = HARDWARE_PRESETS.find((p) => p.id === 'victron-smartshunt-500');
    expect(smartShunt?.data).toMatchObject({ rating: 500 });
    expect(smartShunt?.supportedVoltages).toEqual([12, 24, 48]);

    const brands = new Set(electricPresets.map((p) => p.manufacturer));
    for (const requiredBrand of [
      'Victron Energy',
      'Votronic',
      'Büttner',
      'Liontron',
      'Supervolt',
      'Blue Sea Systems',
    ]) {
      expect(brands.has(requiredBrand), `Hersteller fehlt: ${requiredBrand}`).toBe(true);
    }
  });
});

describe('Preset-Platzierung über Store (onCustomDrop & addNode)', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
    });
  });

  it('onCustomDrop übernimmt alle Preset-Daten und bleibt danach editierbar', () => {
    const mppt = HARDWARE_PRESETS.find((p) => p.id === 'victron-smartsolar-mppt-100-30')!;
    const dropEvent = new CustomEvent('custom-node-drop', {
      detail: {
        clientX: 250,
        clientY: 180,
        type: mppt.type,
        label: mppt.label,
        data: mppt.data,
      },
    });

    usePlannerStore.getState().onCustomDrop(dropEvent, (p) => p);

    const nodes = usePlannerStore.getState().nodes;
    expect(nodes).toHaveLength(1);
    const placed = nodes[0]!;
    expect(placed.type).toBe('mpptController');
    expect(placed.data.label).toBe('Victron SmartSolar MPPT 100/30');
    expect(placed.data.presetId).toBe('victron-smartsolar-mppt-100-30');
    expect(placed.data.manufacturer).toBe('Victron Energy');
    expect(placed.data.model).toBe('SmartSolar MPPT 100/30');
    expect(placed.data.amps).toBe(30);
    expect(placed.data.maxPvVoltage).toBe(100);
    expect(placed.data.maxPvIsc).toBe(35);
    expect(placed.data.startupVoltageOffset).toBe(5);
    expect(placed.data.efficiency).toBe(98);

    // Nachbearbeitung im Inspector darf nicht auf Preset-Defaults zurückspringen
    usePlannerStore.getState().updateNodeData(placed.id, { amps: 35, maxPvVoltage: 150 });
    const updated = usePlannerStore.getState().nodes[0]!;
    expect(updated.data.amps).toBe(35);
    expect(updated.data.maxPvVoltage).toBe(150);
    expect(updated.data.presetId).toBe('victron-smartsolar-mppt-100-30');
  });

  it('addNode übernimmt alle Solar- und Wechselrichter-Datenblattwerte ohne Default-Überschreibung', () => {
    const panel = HARDWARE_PRESETS.find((p) => p.id === 'victron-bluesolar-175w-mono')!;
    const inverter = HARDWARE_PRESETS.find((p) => p.id === 'victron-multiplus-12-1600-70')!;

    usePlannerStore
      .getState()
      .addNode(panel.type, panel.label, { x: 100, y: 100 }, panel.data.watts as number, panel.data);
    usePlannerStore
      .getState()
      .addNode(
        inverter.type,
        inverter.label,
        { x: 500, y: 100 },
        inverter.data.watts as number,
        inverter.data
      );

    const [placedPanel, placedInverter] = usePlannerStore.getState().nodes;
    expect(placedPanel?.data.watts).toBe(175);
    expect(placedPanel?.data.vmp).toBe(19.4);
    expect(placedPanel?.data.voltage).toBeUndefined();
    expect(placedPanel?.data.amps).toBe(9.03);
    expect(placedPanel?.data.voc).toBe(23.7);
    expect(placedPanel?.data.isc).toBe(9.89);
    expect(placedPanel?.data.tempCoefficient).toBe(-0.0035);

    expect(placedInverter?.data.continuousPower).toBe(1300);
    expect(placedInverter?.data.watts).toBe(1300);
    expect(placedInverter?.data.surgePower).toBe(2800);
    expect(placedInverter?.data.idleWatts).toBe(10);
  });
});
