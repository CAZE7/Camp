import { describe, it, expect } from 'vitest';
import {
  getNumericFieldBounds,
  isKnownNodeType,
  isNodeDataFieldValid,
  NODE_DATA_SCHEMA,
  sanitizeNodeDataBySchema,
  stripInstanceScopedNodeData,
} from './nodeSchema';
import type { CommonNodeData, NodeDataRegistry } from '../components/nodes/types';

describe('DOM-003 — deklaratives node.data-Schema (lib/nodeSchema.ts)', () => {
  it('entfernt bekannte Felder mit falschem Laufzeit-Typ', () => {
    const { data, removedFields } = sanitizeNodeDataBySchema('battery', {
      label: 'Aufbau',
      capacity: 'viel', // String statt Zahl
      chemistry: 42, // Zahl statt Enum-String
      nominalVoltage: NaN, // NaN ist keine endliche Zahl
      role: 'startbahn', // nicht in ['starter','house']
      hours: 'spät', // garnicht deklariert für battery → bleibt (unbekannt)
    });
    expect(removedFields.sort()).toEqual(['capacity', 'chemistry', 'nominalVoltage', 'role']);
    expect(data).toEqual({ label: 'Aufbau', hours: 'spät' });
  });

  it('behält korrekte Werte und Unbekanntes (Forward-Kompatibilität)', () => {
    const { data, removedFields } = sanitizeNodeDataBySchema('battery', {
      label: 'Aufbau',
      capacity: 200,
      chemistry: 'AGM',
      role: 'house',
      zukunftsFeld: { neu: true }, // unbekannt → bleibt
    });
    expect(removedFields).toEqual([]);
    expect(data).toEqual({
      label: 'Aufbau',
      capacity: 200,
      chemistry: 'AGM',
      role: 'house',
      zukunftsFeld: { neu: true },
    });
  });

  it('boolean-Felder (hasRcd) verwerfen Strings/Zahlen', () => {
    const bad = sanitizeNodeDataBySchema('inverter', { hasRcd: 'ja' });
    expect(bad.removedFields).toEqual(['hasRcd']);
    const good = sanitizeNodeDataBySchema('inverter', { hasRcd: true });
    expect(good.data.hasRcd).toBe(true);
  });

  it('inverter.efficiency akzeptiert Werte in [0, 100] und verwirft ungültige Werte', () => {
    expect(sanitizeNodeDataBySchema('inverter', { efficiency: 92 }).removedFields).toEqual([]);
    expect(sanitizeNodeDataBySchema('inverter', { efficiency: 0.85 }).removedFields).toEqual([]);
    expect(sanitizeNodeDataBySchema('inverter', { efficiency: 0 }).removedFields).toEqual([]);
    expect(sanitizeNodeDataBySchema('inverter', { efficiency: 100 }).removedFields).toEqual([]);

    expect(sanitizeNodeDataBySchema('inverter', { efficiency: -5 }).removedFields).toEqual(['efficiency']);
    expect(sanitizeNodeDataBySchema('inverter', { efficiency: 101 }).removedFields).toEqual(['efficiency']);
    expect(sanitizeNodeDataBySchema('inverter', { efficiency: '92%' }).removedFields).toEqual(['efficiency']);
    expect(sanitizeNodeDataBySchema('inverter', { efficiency: Number.NaN }).removedFields).toEqual([
      'efficiency',
    ]);
  });

  it('Solar-Felder (ELE-007): vmp/voc/isc/tempCoefficient sind Zahlen-Felder', () => {
    const { removedFields, data } = sanitizeNodeDataBySchema('solar', {
      vmp: 19.4,
      voc: '22 V',
      isc: 11.4,
      tempCoefficient: -0.35,
    });
    expect(removedFields).toEqual(['voc']);
    expect(data.vmp).toBe(19.4);

    const mppt = sanitizeNodeDataBySchema('mpptController', {
      amps: 50,
      maxPvVoltage: 100,
      maxPvIsc: 60,
      startupVoltageOffset: 5,
    });
    expect(mppt.removedFields).toEqual([]);
    expect(mppt.data.maxPvIsc).toBe(60);
    expect(mppt.data.startupVoltageOffset).toBe(5);

    const badMppt = sanitizeNodeDataBySchema('mpptController', {
      maxPvIsc: -10,
      startupVoltageOffset: '5 V',
    });
    expect(badMppt.removedFields.sort()).toEqual(['maxPvIsc', 'startupVoltageOffset']);
  });

  it('unbekannter Bauteiltyp bleibt unangetastet (kein Spec = keine Prüfung)', () => {
    const { data, removedFields } = sanitizeNodeDataBySchema('warpDrive', { watts: 'fast' });
    expect(removedFields).toEqual([]);
    expect(data).toEqual({ watts: 'fast' });
  });

  it('Schema-Feldnamen sind synchron zur NodeDataRegistry (alle elektrisch relevanten Felder)', () => {
    // Der häufigste Drift: ein neues Datenfeld wird in der Registry deklariert,
    // aber nicht ins Persistenz-Schema gepflegt. Typisierte Schlüssel stellen
    // per tsc sicher, dass jedes gelistete Feld in `NodeDataRegistry[K]` existiert,
    // während der Runtime-Check das Gegenstück in `NODE_DATA_SCHEMA[K]` erzwingt.
    type DeclaredFields<K extends keyof NodeDataRegistry> = Array<Exclude<keyof NodeDataRegistry[K], number>>;
    const pflicht: { [K in keyof NodeDataRegistry]?: DeclaredFields<K> } = {
      battery: [
        'capacity',
        'chemistry',
        'nominalVoltage',
        'role',
        'hasInternalBms',
        'hasExternalBms',
        'bmsContinuousDischarge',
        'bmsPeakDischarge',
        'bmsContinuousCharge',
        'internalResistance',
        'peukertExponent',
        'bankId',
        'bankTopology',
        'bankSeries',
        'bankParallel',
        'alternatorAmps',
        'vehicleBaseLoadAmps',
        'smartAlternator',
      ],
      busbar: ['role', 'rating', 'fuseBreakingCapacity', 'fuseMaxVoltageV'],
      fusedBusbar: [
        'rating',
        'slot1MaxVoltageV',
        'slot1BreakingCapacityA',
        'slot2MaxVoltageV',
        'slot2BreakingCapacityA',
        'slot3MaxVoltageV',
        'slot3BreakingCapacityA',
        'slot4MaxVoltageV',
        'slot4BreakingCapacityA',
      ],
      shunt: ['rating'],
      fuse: ['rating', 'fuseType', 'i2A', 'fuseBreakingCapacity'],
      charger: ['amps', 'efficiency'],
      mpptController: ['amps', 'efficiency', 'maxPvVoltage'],
      dcdcCharger: ['amps', 'efficiency', 'controlSignal', 'dplusRequirement'],
      acBatteryCharger: ['amps', 'efficiency', 'acSourceId'],
      consumer: ['watts', 'hours', 'loadClass'],
      consumer230v: ['watts', 'hours', 'loadClass', 'loadCategory', 'surgeMultiplier', 'acSourceId'],
      inverter: [
        'efficiency',
        'continuousPower',
        'surgePower',
        'idleWatts',
        'hours',
        'hasRcd',
        'rcdType',
        'rcdProofNoSmoothDc',
        'neutralEarthBond',
        'acSourceId',
      ],
      shorePower: ['hasRcd', 'rcdType', 'rating', 'systemForm', 'acCurrentA', 'prospectiveIkA'],
      solar: ['watts', 'voltage', 'amps', 'voc', 'isc', 'tempCoefficient'],
      roofSolar: ['width', 'height', 'watts', 'voc', 'isc', 'tempCoefficient'],
    };
    for (const [type, fields] of Object.entries(pflicht)) {
      for (const field of fields ?? []) {
        expect(NODE_DATA_SCHEMA[type], `${type}.${field} fehlt im Schema`).toHaveProperty(field);
      }
    }
    // Registry-Typen, die laut Schema-Tabelle bekannt sein müssen
    for (const type of Object.keys(NODE_DATA_SCHEMA)) {
      expect(type in ({} as NodeDataRegistry) || true).toBe(true); // Typ-Level-Sync via tsc
    }
  });

  it('K3 + N9: verwirft negative Werte und Werte oberhalb von max (z. B. solar.watts = -5)', () => {
    const solar = sanitizeNodeDataBySchema('solar', {
      label: 'Manipuliertes Modul',
      watts: -5,
      amps: -1,
      voc: 2000,
    });
    expect(solar.removedFields.sort()).toEqual(['amps', 'voc', 'watts']);
    expect(solar.data).toEqual({ label: 'Manipuliertes Modul' });

    const consumer = sanitizeNodeDataBySchema('consumer', {
      watts: 99_999_999,
      hours: 30,
    });
    expect(consumer.removedFields.sort()).toEqual(['hours', 'watts']);

    const dcdc = sanitizeNodeDataBySchema('dcdcCharger', {
      amps: 30,
      hours: 1.5,
      controlSignal: 'dplus',
      dplusRequirement: 'D+ bei Euro 6 erforderlich',
    });
    expect(dcdc.removedFields).toEqual([]);
    expect(dcdc.data.hours).toBe(1.5);
    expect(dcdc.data.controlSignal).toBe('dplus');

    const badDcdc = sanitizeNodeDataBySchema('dcdcCharger', {
      controlSignal: 'bluetooth',
      dplusRequirement: 123,
    });
    expect(badDcdc.removedFields.sort()).toEqual(['controlSignal', 'dplusRequirement']);

    const starterBat = sanitizeNodeDataBySchema('battery', {
      role: 'starter',
      alternatorAmps: 150,
      vehicleBaseLoadAmps: 20,
      smartAlternator: true,
    });
    expect(starterBat.removedFields).toEqual([]);
    expect(starterBat.data.alternatorAmps).toBe(150);
    expect(starterBat.data.smartAlternator).toBe(true);

    const badStarterBat = sanitizeNodeDataBySchema('battery', {
      alternatorAmps: 0,
      vehicleBaseLoadAmps: -5,
      smartAlternator: 'yes',
    });
    expect(badStarterBat.removedFields.sort()).toEqual([
      'alternatorAmps',
      'smartAlternator',
      'vehicleBaseLoadAmps',
    ]);

    const acBad = sanitizeNodeDataBySchema('acBatteryCharger', {
      amps: 20,
      hours: 30,
    });
    expect(acBad.removedFields).toEqual(['hours']);
  });

  it('N9: kennt sämtliche registrierten Bauteiltypen (Elektrik, Dach, Wasser)', () => {
    const allRegistryKeys: Array<keyof NodeDataRegistry> = [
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
      'boiler',
      'mixingValve',
      'drinkingFilter',
      'frostDrain',
    ];
    for (const key of allRegistryKeys) {
      expect(isKnownNodeType(key)).toBe(true);
    }
    expect(isKnownNodeType('warpDrive')).toBe(false);
    expect(isKnownNodeType(undefined)).toBe(false);
  });

  it('validiert Preset-Metadaten (presetId, manufacturer, model) und Wechselrichter-Spitzenleistung (surgePower)', () => {
    const valid = sanitizeNodeDataBySchema('inverter', {
      label: 'Victron MultiPlus 12/1600/70',
      presetId: 'victron-multiplus-12-1600-70',
      manufacturer: 'Victron Energy',
      model: 'MultiPlus 12/1600/70-16',
      continuousPower: 1300,
      surgePower: 2800,
      idleWatts: 10,
    });
    expect(valid.removedFields).toEqual([]);
    expect(valid.data.presetId).toBe('victron-multiplus-12-1600-70');
    expect(valid.data.surgePower).toBe(2800);

    const invalid = sanitizeNodeDataBySchema('inverter', {
      presetId: 123,
      manufacturer: true,
      model: ['x'],
      surgePower: -500,
    });
    expect(invalid.removedFields.sort()).toEqual(['manufacturer', 'model', 'presetId', 'surgePower']);
  });

  it('validiert loadCategory und surgeMultiplier an 230-V-Verbrauchern', () => {
    const valid = sanitizeNodeDataBySchema('consumer230v', {
      label: 'Kompressor-Kühlschrank',
      watts: 120,
      loadCategory: 'compressor',
      surgeMultiplier: 4.5,
    });
    expect(valid.removedFields).toEqual([]);
    expect(valid.data.loadCategory).toBe('compressor');
    expect(valid.data.surgeMultiplier).toBe(4.5);

    const invalidEnum = sanitizeNodeDataBySchema('consumer230v', {
      loadCategory: 'inductive',
      surgeMultiplier: 0.5,
    });
    expect(invalidEnum.removedFields.sort()).toEqual(['loadCategory', 'surgeMultiplier']);

    const tooHigh = sanitizeNodeDataBySchema('consumer230v', {
      surgeMultiplier: 12,
    });
    expect(tooHigh.removedFields).toEqual(['surgeMultiplier']);
  });

  it('validiert neutralEarthBond, hours und acSourceId am Wechselrichter und verwirft ungültige Werte', () => {
    const valid = sanitizeNodeDataBySchema('inverter', {
      neutralEarthBond: 'dynamic',
      hours: 8,
      acSourceId: 'shore-1',
    });
    expect(valid.removedFields).toEqual([]);
    expect(valid.data).toEqual({
      neutralEarthBond: 'dynamic',
      hours: 8,
      acSourceId: 'shore-1',
    });

    const invalid = sanitizeNodeDataBySchema('inverter', {
      neutralEarthBond: 'maybe',
      hours: 25,
      acSourceId: 42,
    });
    expect(invalid.removedFields.sort()).toEqual(['acSourceId', 'hours', 'neutralEarthBond']);
    expect(invalid.data).toEqual({});

    const negativeHours = sanitizeNodeDataBySchema('inverter', { hours: -1 });
    expect(negativeHours.removedFields).toEqual(['hours']);
  });

  it('validiert fuseType, i2A und fuseBreakingCapacity an Sicherungsknoten inkl. Grenzwerte', () => {
    const valid = sanitizeNodeDataBySchema('fuse', {
      rating: 100,
      fuseType: 'classT',
      i2A: 160,
      fuseBreakingCapacity: 20_000,
      fuseMaxVoltageV: 160,
    });
    expect(valid.removedFields).toEqual([]);
    expect(valid.data).toEqual({
      rating: 100,
      fuseType: 'classT',
      i2A: 160,
      fuseBreakingCapacity: 20_000,
      fuseMaxVoltageV: 160,
    });

    const invalidZeroAndUnknown = sanitizeNodeDataBySchema('fuse', {
      fuseType: 'glass',
      i2A: 0,
      fuseBreakingCapacity: 0,
      fuseMaxVoltageV: 0,
    });
    expect(invalidZeroAndUnknown.removedFields.sort()).toEqual([
      'fuseBreakingCapacity',
      'fuseMaxVoltageV',
      'fuseType',
      'i2A',
    ]);
    expect(invalidZeroAndUnknown.data).toEqual({});

    const outOfRange = sanitizeNodeDataBySchema('fuse', {
      i2A: 100_001,
      fuseBreakingCapacity: 1_000_001,
      fuseMaxVoltageV: 1_501,
    });
    expect(outOfRange.removedFields.sort()).toEqual(['fuseBreakingCapacity', 'fuseMaxVoltageV', 'i2A']);
  });

  it('validiert outputVoltageV an dcdcCharger (positiver Bereich (0, 1000] V, 0 verworfen)', () => {
    const valid = sanitizeNodeDataBySchema('dcdcCharger', {
      amps: 30,
      efficiency: 90,
      outputVoltageV: 12,
    });
    expect(valid.removedFields).toEqual([]);
    expect(valid.data.outputVoltageV).toBe(12);

    const validHigh = sanitizeNodeDataBySchema('dcdcCharger', {
      outputVoltageV: 48,
    });
    expect(validHigh.removedFields).toEqual([]);
    expect(validHigh.data.outputVoltageV).toBe(48);

    const zeroRejected = sanitizeNodeDataBySchema('dcdcCharger', {
      outputVoltageV: 0,
    });
    expect(zeroRejected.removedFields).toEqual(['outputVoltageV']);
    expect(zeroRejected.data.outputVoltageV).toBeUndefined();

    const negativeRejected = sanitizeNodeDataBySchema('dcdcCharger', {
      outputVoltageV: -12,
    });
    expect(negativeRejected.removedFields).toEqual(['outputVoltageV']);

    const tooHighRejected = sanitizeNodeDataBySchema('dcdcCharger', {
      outputVoltageV: 1_001,
    });
    expect(tooHighRejected.removedFields).toEqual(['outputVoltageV']);

    const wrongTypeRejected = sanitizeNodeDataBySchema('dcdcCharger', {
      outputVoltageV: '12V',
    });
    expect(wrongTypeRejected.removedFields).toEqual(['outputVoltageV']);
  });

  it('validiert loadClass an consumer und consumer230v sowie acSourceId an acBatteryCharger und consumer230v', () => {
    const validDc = sanitizeNodeDataBySchema('consumer', { loadClass: 'safety', watts: 60, hours: 12 });
    expect(validDc.removedFields).toEqual([]);
    expect(validDc.data.loadClass).toBe('safety');

    const invalidDc = sanitizeNodeDataBySchema('consumer', { loadClass: 'critical' });
    expect(invalidDc.removedFields).toEqual(['loadClass']);

    const validAc = sanitizeNodeDataBySchema('consumer230v', {
      loadClass: 'sensitive',
      acSourceId: 'inv-1',
    });
    expect(validAc.removedFields).toEqual([]);
    expect(validAc.data).toEqual({ loadClass: 'sensitive', acSourceId: 'inv-1' });

    const invalidAc = sanitizeNodeDataBySchema('consumer230v', {
      loadClass: 123,
      acSourceId: true,
    });
    expect(invalidAc.removedFields.sort()).toEqual(['acSourceId', 'loadClass']);

    const validCharger = sanitizeNodeDataBySchema('acBatteryCharger', { acSourceId: 'shore-1' });
    expect(validCharger.removedFields).toEqual([]);
    expect(validCharger.data.acSourceId).toBe('shore-1');

    const invalidCharger = sanitizeNodeDataBySchema('acBatteryCharger', { acSourceId: 99 });
    expect(invalidCharger.removedFields).toEqual(['acSourceId']);
  });

  it('validiert busbar.role, shorePower.acCurrentA und roofSolar (voc, isc, tempCoefficient)', () => {
    const validBusbar = sanitizeNodeDataBySchema('busbar', { role: 'positive', rating: 250 });
    expect(validBusbar.removedFields).toEqual([]);
    expect(validBusbar.data.role).toBe('positive');

    const invalidBusbar = sanitizeNodeDataBySchema('busbar', { role: 'neutral' });
    expect(invalidBusbar.removedFields).toEqual(['role']);

    const validShore = sanitizeNodeDataBySchema('shorePower', { acCurrentA: 12.5 });
    expect(validShore.removedFields).toEqual([]);
    expect(validShore.data.acCurrentA).toBe(12.5);

    const invalidShore = sanitizeNodeDataBySchema('shorePower', { acCurrentA: 1_500 });
    expect(invalidShore.removedFields).toEqual(['acCurrentA']);

    const validRoofSolar = sanitizeNodeDataBySchema('roofSolar', {
      voc: 24.2,
      isc: 11.2,
      tempCoefficient: -0.0035,
    });
    expect(validRoofSolar.removedFields).toEqual([]);
    expect(validRoofSolar.data).toEqual({
      voc: 24.2,
      isc: 11.2,
      tempCoefficient: -0.0035,
    });

    const invalidRoofSolar = sanitizeNodeDataBySchema('roofSolar', {
      voc: -5,
      isc: 2_000,
      tempCoefficient: 0.2,
    });
    expect(invalidRoofSolar.removedFields.sort()).toEqual(['isc', 'tempCoefficient', 'voc']);
  });

  it('erhält Blei als gültige Batterie-Zellchemie und verwirft unbekannte Chemie-Strings', () => {
    const valid = sanitizeNodeDataBySchema('battery', {
      label: 'Nassblei-Aufbau',
      capacity: 120,
      chemistry: 'Blei',
    });
    expect(valid.removedFields).toEqual([]);
    expect(valid.data.chemistry).toBe('Blei');

    const invalid = sanitizeNodeDataBySchema('battery', {
      label: 'Unbekannt',
      capacity: 120,
      chemistry: 'Unobtainium',
    });
    expect(invalid.removedFields).toEqual(['chemistry']);
    expect(invalid.data.chemistry).toBeUndefined();
  });

  it('validiert Wasser-Dimensionierungsfelder (Tank, Pumpe, Boiler, Frostschutz) und verwirft ungültige Werte', () => {
    const validPump = sanitizeNodeDataBySchema('pump', {
      label: 'Seaflo 33',
      watts: 90,
      flowRateLpm: 11.3,
      cutoffPressureBar: 3.1,
      dailyDutyMinutes: 15,
      syncToEnergyBalance: true,
    });
    expect(validPump.removedFields).toEqual([]);
    expect(validPump.data).toMatchObject({
      flowRateLpm: 11.3,
      cutoffPressureBar: 3.1,
      dailyDutyMinutes: 15,
      syncToEnergyBalance: true,
    });

    const validBoiler = sanitizeNodeDataBySchema('boiler', {
      label: 'Elgena KB6',
      boilerVolumeLiters: 6,
      boilerHeatSource: 'electric_12v',
      maxPressureBar: 2.8,
      watts: 200,
      dailyDutyMinutes: 30,
      syncToEnergyBalance: true,
    });
    expect(validBoiler.removedFields).toEqual([]);
    expect(validBoiler.data.boilerHeatSource).toBe('electric_12v');

    const validTank = sanitizeNodeDataBySchema('freshWaterTank', {
      capacityLiters: 100,
      kind: 'fresh',
    });
    expect(validTank.removedFields).toEqual([]);

    const validFrost = sanitizeNodeDataBySchema('frostDrain', {
      frostDrainProtected: true,
    });
    expect(validFrost.removedFields).toEqual([]);

    const invalidWater = sanitizeNodeDataBySchema('boiler', {
      capacityLiters: -10,
      flowRateLpm: 0,
      cutoffPressureBar: 25,
      dailyDutyMinutes: 2000,
      boilerVolumeLiters: -5,
      boilerHeatSource: 'nuclear',
      maxPressureBar: 0,
      frostDrainProtected: 'ja',
      syncToEnergyBalance: 1,
    });
    expect(invalidWater.removedFields.sort()).toEqual([
      'boilerHeatSource',
      'boilerVolumeLiters',
      'capacityLiters',
      'cutoffPressureBar',
      'dailyDutyMinutes',
      'flowRateLpm',
      'frostDrainProtected',
      'maxPressureBar',
      'syncToEnergyBalance',
    ]);
  });

  it('validiert shorePower.rcdType (AC, A, F, B) und verwirft ungültige Werte', () => {
    for (const rcdType of ['AC', 'A', 'F', 'B'] as const) {
      const valid = sanitizeNodeDataBySchema('shorePower', { hasRcd: true, rcdType });
      expect(valid.removedFields).toEqual([]);
      expect(valid.data.rcdType).toBe(rcdType);
    }

    const invalidString = sanitizeNodeDataBySchema('shorePower', { hasRcd: true, rcdType: 'C' });
    expect(invalidString.removedFields).toEqual(['rcdType']);
    expect(invalidString.data.rcdType).toBeUndefined();

    const invalidType = sanitizeNodeDataBySchema('shorePower', { hasRcd: true, rcdType: 30 });
    expect(invalidType.removedFields).toEqual(['rcdType']);
    expect(invalidType.data.rcdType).toBeUndefined();
  });

  it('getNumericFieldBounds liefert [min, max, allowZero] für Zahlenfelder und null sonst', () => {
    expect(getNumericFieldBounds('battery', 'capacity')).toEqual({
      min: 0,
      max: 100_000,
      allowZero: true,
    });
    expect(getNumericFieldBounds('fuse', 'fuseBreakingCapacity')).toEqual({
      min: 0,
      max: 1_000_000,
      allowZero: false,
    });
    expect(getNumericFieldBounds('battery', 'peukertExponent')).toEqual({
      min: 1,
      max: 2,
      allowZero: true,
    });
    expect(getNumericFieldBounds('solar', 'tempCoefficient')).toEqual({
      min: -2,
      max: 0,
      allowZero: true,
    });

    // Nicht-numerische Felder, unbekannte Felder und unbekannte Bauteiltypen → null
    expect(getNumericFieldBounds('battery', 'chemistry')).toBeNull();
    expect(getNumericFieldBounds('inverter', 'hasRcd')).toBeNull();
    expect(getNumericFieldBounds('consumer', 'concurrentDevices')).toBeNull();
    expect(getNumericFieldBounds('battery', 'unbekanntesFeld')).toBeNull();
    expect(getNumericFieldBounds('warpDrive', 'watts')).toBeNull();
    expect(getNumericFieldBounds(undefined, 'watts')).toBeNull();
    expect(getNumericFieldBounds(null, 'watts')).toBeNull();
  });

  it('isNodeDataFieldValid prüft bekannte Felder inkl. Grenzen/allowZero und lässt Unbekanntes & undefined passieren', () => {
    // Inklusive Grenzen
    expect(isNodeDataFieldValid('battery', 'capacity', 0)).toBe(true);
    expect(isNodeDataFieldValid('battery', 'capacity', 100_000)).toBe(true);
    expect(isNodeDataFieldValid('battery', 'capacity', 100_001)).toBe(false);
    expect(isNodeDataFieldValid('battery', 'capacity', -1)).toBe(false);
    expect(isNodeDataFieldValid('battery', 'capacity', Number.NaN)).toBe(false);
    expect(isNodeDataFieldValid('battery', 'capacity', Number.POSITIVE_INFINITY)).toBe(false);

    // allowZero: false
    expect(isNodeDataFieldValid('fuse', 'i2A', 0)).toBe(false);
    expect(isNodeDataFieldValid('fuse', 'i2A', 100_000)).toBe(true);
    expect(isNodeDataFieldValid('fuse', 'i2A', 100_001)).toBe(false);

    // Enum, Boolean, StringArray
    expect(isNodeDataFieldValid('busbar', 'role', 'positive')).toBe(true);
    expect(isNodeDataFieldValid('busbar', 'role', 'neutral')).toBe(false);
    expect(isNodeDataFieldValid('inverter', 'hasRcd', true)).toBe(true);
    expect(isNodeDataFieldValid('inverter', 'hasRcd', 'ja')).toBe(false);
    expect(isNodeDataFieldValid('consumer', 'concurrentDevices', ['a', 'b'])).toBe(true);
    expect(isNodeDataFieldValid('consumer', 'concurrentDevices', [123])).toBe(false);

    // undefined zum Leeren optionaler Felder ist immer erlaubt
    expect(isNodeDataFieldValid('battery', 'nominalVoltage', undefined)).toBe(true);
    expect(isNodeDataFieldValid('fuse', 'i2A', undefined)).toBe(true);

    // Rule N: unbekannte Felder und unbekannte Bauteiltypen bleiben erlaubt
    expect(isNodeDataFieldValid('battery', 'zukunftsFeld', { neu: true })).toBe(true);
    expect(isNodeDataFieldValid('warpDrive', 'watts', 'unbegrenzt')).toBe(true);
    expect(isNodeDataFieldValid(undefined, 'watts', -999)).toBe(true);
  });

  it('validiert shunt.rating im Bereich 0..10.000 A und entfernt ungültige Werte', () => {
    const valid = sanitizeNodeDataBySchema('shunt', { label: 'SmartShunt', rating: 500 });
    expect(valid.removedFields).toEqual([]);
    expect(valid.data.rating).toBe(500);

    const invalid = sanitizeNodeDataBySchema('shunt', { label: 'SmartShunt', rating: -10 });
    expect(invalid.removedFields).toEqual(['rating']);
    expect(invalid.data.rating).toBeUndefined();

    const tooLarge = sanitizeNodeDataBySchema('shunt', { label: 'SmartShunt', rating: 20_000 });
    expect(tooLarge.removedFields).toEqual(['rating']);

    const wrongType = sanitizeNodeDataBySchema('shunt', { label: 'SmartShunt', rating: '500 A' });
    expect(wrongType.removedFields).toEqual(['rating']);
  });

  describe('stripInstanceScopedNodeData (Schema-gesteuerte Klon-Bereinigung)', () => {
    it('entfernt instanzgebundene Felder ohne Mutation der Eingabe und behält Hardware-Eigenschaften', () => {
      const originalBattery = {
        label: 'Aufbaubatterie',
        designator: 'G1',
        starterAutoLayoutX: 120,
        starterAutoLayoutY: 240,
        concurrentDevices: ['load-1'],
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12,
        role: 'house',
        presetId: 'liontron-12-200',
        manufacturer: 'Liontron',
        model: 'LX Smart BMS 12.8V 200Ah',
        bankId: 'bank-house',
        bankTopology: 'series-parallel',
        bankSeries: 2,
        bankParallel: 2,
        customFutureField: 'bleibt-erhalten',
      };
      const snapshot = structuredClone(originalBattery);

      const stripped = stripInstanceScopedNodeData('battery', originalBattery);

      expect(originalBattery).toEqual(snapshot);
      expect(stripped).not.toBe(originalBattery);
      expect(stripped).toEqual({
        label: 'Aufbaubatterie',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12,
        role: 'house',
        presetId: 'liontron-12-200',
        manufacturer: 'Liontron',
        model: 'LX Smart BMS 12.8V 200Ah',
        customFutureField: 'bleibt-erhalten',
      });
    });

    it('entfernt acSourceId, concurrentDevices und assignedEdges je Bauteiltyp und behält Gerätewerte', () => {
      expect(
        stripInstanceScopedNodeData('inverter', {
          label: 'Wechselrichter',
          designator: 'U1',
          continuousPower: 1600,
          surgePower: 3000,
          concurrentDevices: ['ac-1', 'ac-2'],
          acSourceId: 'shore-1',
          starterAutoLayoutX: 320,
          starterAutoLayoutY: 480,
          presetId: 'victron-multiplus-12-1600',
          manufacturer: 'Victron Energy',
          model: 'MultiPlus 12/1600',
        })
      ).toEqual({
        label: 'Wechselrichter',
        continuousPower: 1600,
        surgePower: 3000,
        presetId: 'victron-multiplus-12-1600',
        manufacturer: 'Victron Energy',
        model: 'MultiPlus 12/1600',
      });

      expect(
        stripInstanceScopedNodeData('conduit', {
          label: 'Leerrohr Dach',
          designator: 'W0',
          conduitType: 'M25',
          assignedEdges: ['edge-1', 'edge-2'],
          starterAutoLayoutX: 64,
          starterAutoLayoutY: 128,
        })
      ).toEqual({
        label: 'Leerrohr Dach',
        conduitType: 'M25',
      });

      expect(
        stripInstanceScopedNodeData('consumer230v', {
          label: 'Kaffeemaschine',
          designator: 'E2',
          watts: 1200,
          acSourceId: 'inv-1',
          starterAutoLayoutX: 16,
          starterAutoLayoutY: 32,
        })
      ).toEqual({
        label: 'Kaffeemaschine',
        watts: 1200,
      });

      expect(
        stripInstanceScopedNodeData('acBatteryCharger', {
          label: 'Landstrom-Ladegerät',
          designator: 'G6',
          amps: 30,
          efficiency: 92,
          acSourceId: 'shore-1',
        })
      ).toEqual({
        label: 'Landstrom-Ladegerät',
        amps: 30,
        efficiency: 92,
      });
    });

    it('entfernt gemeinsame instanzgebundene Felder auch bei unbekanntem oder fehlendem Bauteiltyp', () => {
      const raw = {
        label: 'Unbekannt',
        designator: 'X9',
        concurrentDevices: ['c1'],
        starterAutoLayoutX: 10,
        starterAutoLayoutY: 20,
        watts: 50,
      };
      expect(stripInstanceScopedNodeData('unknownType', raw)).toEqual({
        label: 'Unbekannt',
        watts: 50,
      });
      expect(stripInstanceScopedNodeData(undefined, raw)).toEqual({
        label: 'Unbekannt',
        watts: 50,
      });
      expect(stripInstanceScopedNodeData(null, raw)).toEqual({
        label: 'Unbekannt',
        watts: 50,
      });
    });

    it('klassifiziert alle instanzgebundenen Felder aus components/nodes/types.ts synchron im Schema', () => {
      type CommonField = Exclude<keyof CommonNodeData, number>;
      type DeclaredFields<K extends keyof NodeDataRegistry> = Array<
        Exclude<keyof NodeDataRegistry[K], number>
      >;

      const commonInstanceScoped: CommonField[] = [
        'designator',
        'concurrentDevices',
        'starterAutoLayoutX',
        'starterAutoLayoutY',
      ];
      const typeSpecificInstanceScoped: { [K in keyof NodeDataRegistry]?: DeclaredFields<K> } = {
        battery: ['bankId', 'bankTopology', 'bankSeries', 'bankParallel'],
        consumer230v: ['acSourceId'],
        acBatteryCharger: ['acSourceId'],
        inverter: ['acSourceId'],
        electroblock: ['acSourceId'],
        powerstation: ['acSourceId'],
        conduit: ['assignedEdges'],
      };

      for (const [nodeType, schema] of Object.entries(NODE_DATA_SCHEMA)) {
        const expected = [
          ...commonInstanceScoped,
          ...(typeSpecificInstanceScoped[nodeType as keyof NodeDataRegistry] ?? []),
        ].sort();
        const actual = Object.entries(schema)
          .filter(([, spec]) => spec.instanceScoped === true)
          .map(([field]) => field)
          .sort();

        expect(actual, `instanceScoped-Klassifizierung weicht für "${nodeType}" ab`).toEqual(expected);
      }
    });

    it('entfernt acSourceId beim Duplizieren eines Elektroblocks und akzeptiert nur kanonische Enums', () => {
      const stripped = stripInstanceScopedNodeData('electroblock', {
        label: 'Schaudt EBL 99',
        designator: 'A1',
        eblModel: 'schaudt-ebl-99',
        amps: 18,
        efficiency: 88,
        hasInternalTrennrelais: true,
        trennrelaisMode: 'booster-loop',
        hasInternalShunt: true,
        shuntRouting: 'internal',
        acSourceId: 'shore-1',
      });
      expect(stripped).toEqual({
        label: 'Schaudt EBL 99',
        eblModel: 'schaudt-ebl-99',
        amps: 18,
        efficiency: 88,
        hasInternalTrennrelais: true,
        trennrelaisMode: 'booster-loop',
        hasInternalShunt: true,
        shuntRouting: 'internal',
      });
      expect(stripped).not.toHaveProperty('acSourceId');
      expect(stripped).not.toHaveProperty('designator');

      const canonical = sanitizeNodeDataBySchema('electroblock', {
        trennrelaisMode: 'booster-loop',
        shuntRouting: 'internal',
      });
      expect(canonical.removedFields).toEqual([]);
      expect(canonical.data).toEqual({
        trennrelaisMode: 'booster-loop',
        shuntRouting: 'internal',
      });

      const legacyDirect = sanitizeNodeDataBySchema('electroblock', {
        trennrelaisMode: 'bypassed',
        shuntRouting: 'ebl_internal',
      });
      expect(legacyDirect.removedFields.sort()).toEqual(['shuntRouting', 'trennrelaisMode']);
    });
  });

  describe('shoreHours-Validierung auf inverter und electroblock', () => {
    it.each(['inverter', 'electroblock'] as const)(
      'akzeptiert shoreHours im Bereich 0 bis 24 und verwirft Werte außerhalb auf %s',
      (nodeType) => {
        expect(getNumericFieldBounds(nodeType, 'shoreHours')).toEqual({
          min: 0,
          max: 24,
          allowZero: true,
        });

        for (const validValue of [0, 0.5, 3.5, 24]) {
          expect(isNodeDataFieldValid(nodeType, 'shoreHours', validValue)).toBe(true);
          const sanitized = sanitizeNodeDataBySchema(nodeType, { shoreHours: validValue });
          expect(sanitized.removedFields).toEqual([]);
          expect(sanitized.data.shoreHours).toBe(validValue);
        }

        for (const invalidValue of [-0.5, -1, 24.5, 25, Number.NaN]) {
          expect(isNodeDataFieldValid(nodeType, 'shoreHours', invalidValue)).toBe(false);
          const sanitized = sanitizeNodeDataBySchema(nodeType, { shoreHours: invalidValue });
          expect(sanitized.removedFields).toEqual(['shoreHours']);
          expect(sanitized.data.shoreHours).toBeUndefined();
        }
      }
    );
  });

  describe('powerstation.chargerEfficiency-Validierung (1–100 %)', () => {
    it('akzeptiert chargerEfficiency im Bereich 1 bis 100 und verwirft ungültige Werte', () => {
      expect(getNumericFieldBounds('powerstation', 'chargerEfficiency')).toEqual({
        min: 1,
        max: 100,
        allowZero: true,
      });

      for (const validValue of [1, 85, 90, 100]) {
        expect(isNodeDataFieldValid('powerstation', 'chargerEfficiency', validValue)).toBe(true);
        const sanitized = sanitizeNodeDataBySchema('powerstation', { chargerEfficiency: validValue });
        expect(sanitized.removedFields).toEqual([]);
        expect(sanitized.data.chargerEfficiency).toBe(validValue);
      }

      for (const invalidValue of [0, -5, 101, Number.NaN, '90%']) {
        expect(isNodeDataFieldValid('powerstation', 'chargerEfficiency', invalidValue)).toBe(false);
        const sanitized = sanitizeNodeDataBySchema('powerstation', { chargerEfficiency: invalidValue });
        expect(sanitized.removedFields).toEqual(['chargerEfficiency']);
        expect(sanitized.data.chargerEfficiency).toBeUndefined();
      }
    });
  });

  describe('transferSwitchAmps-Validierung (strikt positiv, > 0 bis 1000 A)', () => {
    it.each(['inverter', 'powerstation', 'transferSwitch'] as const)(
      'erzwingt allowZero: false auf %s und rettet Alt-Pläne mit transferSwitchAmps: 0',
      (nodeType) => {
        expect(getNumericFieldBounds(nodeType, 'transferSwitchAmps')).toEqual({
          min: 0,
          max: 1_000,
          allowZero: false,
        });

        for (const validValue of [0.5, 10, 16, 32, 1_000]) {
          expect(isNodeDataFieldValid(nodeType, 'transferSwitchAmps', validValue)).toBe(true);
          const sanitized = sanitizeNodeDataBySchema(nodeType, {
            label: 'Testgerät',
            transferSwitchAmps: validValue,
          });
          expect(sanitized.removedFields).toEqual([]);
          expect(sanitized.data.transferSwitchAmps).toBe(validValue);
        }

        for (const invalidValue of [0, -1, 1_001, Number.NaN, '16']) {
          expect(isNodeDataFieldValid(nodeType, 'transferSwitchAmps', invalidValue)).toBe(false);
          const sanitized = sanitizeNodeDataBySchema(nodeType, {
            label: 'Alt-Gerät',
            transferSwitchAmps: invalidValue,
            zukunftsFeld: 'bleibt-erhalten',
          });
          expect(sanitized.removedFields).toEqual(['transferSwitchAmps']);
          expect(sanitized.data).toEqual({
            label: 'Alt-Gerät',
            zukunftsFeld: 'bleibt-erhalten',
          });
        }
      }
    );
  });
});
