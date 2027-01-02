import { describe, it, expect } from 'vitest';
import {
  calculateChargingTime,
  calculateEnergyBalance,
  computeBatteryStats,
  defaultPresetForSeason,
  getSolarYieldPreset,
  MANUAL_YIELD_MAX_KWH_PER_KWP_DAY,
  MANUAL_YIELD_MIN_KWH_PER_KWP_DAY,
  resolvePowerstationChargerPower,
  SOLAR_YIELD_PRESETS,
  solarFactorForPreset,
} from './energyBalance';
import { getMonthlyFlatRoofYield, SOLAR_MONTHS, SOLAR_REGIONS } from './solarIrradiance';
import { sizeSolarArray } from './solarSizing';
import type { Edge, Node } from './domain/graph';
import {
  VDE_BATTERY_DOD,
  VDE_CHARGE_DERATING_FACTOR,
  VDE_DOD_REFERENCE,
  VDE_INVERTER_EFFICIENCY,
} from './vde-standards';

const pos = { x: 0, y: 0 };
const emptyEdges: Edge[] = [];

describe('lib/energyBalance — tägliche Netto-Energiebilanz', () => {
  it('liefert alle vier regionalen/saisonalen Presets inklusive Winter Flachdach (15 %)', () => {
    expect(SOLAR_YIELD_PRESETS.map((p) => p.id)).toEqual([
      'summer_central_eu',
      'transition_central_eu',
      'winter_flat_roof',
      'winter_southern_eu',
    ]);
    const summer = getSolarYieldPreset('summer_central_eu');
    const winterFlat = getSolarYieldPreset('winter_flat_roof');
    expect(winterFlat.yieldKwhPerKwpDay / summer.yieldKwhPerKwpDay).toBeCloseTo(0.15, 2);
    expect(defaultPresetForSeason('summer')).toBe('summer_central_eu');
    expect(defaultPresetForSeason('winter')).toBe('winter_flat_roof');
    expect(solarFactorForPreset('summer_central_eu')).toBe(1);
    expect(solarFactorForPreset('winter_flat_roof')).toBeCloseTo(0.15, 4);
    expect(solarFactorForPreset('transition_central_eu')).toBeCloseTo(2.0 / 4.2, 4);
  });

  it('Sommer-Überschuss: selbsttragend mit 100 % End-of-Day-SoC an allen 5 Tagen', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', position: pos, data: { capacity: 200, chemistry: 'LiFePO4' } },
      { id: 's1', type: 'solar', position: pos, data: { watts: 300, voltage: 20, amps: 15 } },
      { id: 'mppt', type: 'mpptController', position: pos, data: { amps: 30, efficiency: 98 } },
      { id: 'c1', type: 'consumer', position: pos, data: { label: 'Kühlbox', watts: 45, hours: 10 } },
    ];

    const result = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu' },
    });

    // Verbrauch: (45 / 12.8) * 10 = 35.15625 Ah (450 Wh)
    expect(result.consumption.dcConsumersAh).toBeCloseTo(35.156, 3);
    expect(result.consumption.totalWh).toBeCloseTo(450, 2);

    // Solar: 300 Wp * 4.2 kWh/kWp/Tag * 0.98 = 1234.8 Wh → 96.46875 Ah
    expect(result.recharge.solarWh).toBeCloseTo(1234.8, 2);
    expect(result.recharge.solarAh).toBeCloseTo(96.469, 3);

    expect(result.status).toBe('self_sustaining');
    expect(result.netBalanceAh).toBeGreaterThan(0);
    expect(result.netAutonomyDays).toBeNull();
    expect(result.firstDodBreachDay).toBeNull();
    expect(result.fiveDaySoc.every((d) => d.endOfDaySocPercent === 100 && !d.belowDodFloor)).toBe(true);
    expect(result.batterySummary).toBe('200 Ah LiFePO4');
    expect(result.assumptions.dodFloorPercent).toBe(10);
  });

  it('Winter Flachdach (15 %): Defizit markiert den ersten Tag, der die DoD-Grenze unterschreitet', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', position: pos, data: { capacity: 100, chemistry: 'LiFePO4' } },
      { id: 's1', type: 'solar', position: pos, data: { watts: 200, voltage: 20, amps: 10 } },
      { id: 'mppt', type: 'mpptController', position: pos, data: { amps: 20, efficiency: 95 } },
      { id: 'c1', type: 'consumer', position: pos, data: { label: 'Kühlbox', watts: 40, hours: 12 } },
      { id: 'c2', type: 'consumer', position: pos, data: { label: 'Autoterm Heizung', watts: 20, hours: 8 } },
    ];

    const result = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_flat_roof' },
    });

    // Kühlbox: 40*12/12.8 = 37.5 Ah; Heizung im Winter (2x): 20*8*2/12.8 = 25 Ah → 62.5 Ah
    expect(result.consumption.totalAh).toBeCloseTo(62.5, 3);
    expect(result.assumptions.winterHeaterFactorApplied).toBe(true);

    // Solar Winter Flachdach (0.63 kWh/kWp/Tag): 200 * 0.63 * 0.95 = 119.7 Wh → 9.35156 Ah
    expect(result.recharge.solarWh).toBeCloseTo(119.7, 2);
    expect(result.status).toBe('deficit');
    expect(result.netBalanceAh).toBeLessThan(0);

    // Nutzbare Kapazität LiFePO4 100 Ah (DoD 90 %) ≈ 90 Ah; Defizit ≈ 53.15 Ah/Tag → ~1.69 Tage
    expect(result.netAutonomyDays).not.toBeNull();
    expect(result.netAutonomyDays!).toBeCloseTo(1.69, 1);

    // Tag 1 noch über 10 % SoC, Tag 2 erreicht/unterschreitet 10 % SoC → firstDodBreachDay === 2
    expect(result.firstDodBreachDay).toBe(2);
    expect(result.fiveDaySoc[0].belowDodFloor).toBe(false);
    expect(result.fiveDaySoc[0].isFirstDodBreach).toBe(false);
    expect(result.fiveDaySoc[1].belowDodFloor).toBe(true);
    expect(result.fiveDaySoc[1].isFirstDodBreach).toBe(true);
    expect(result.fiveDaySoc[2].belowDodFloor).toBe(true);
    expect(result.fiveDaySoc[2].isFirstDodBreach).toBe(false);
  });

  it('B2B-Fahrtladung (dcdcCharger) und AC-Landstrom nutzen VDE_CHARGE_DERATING_FACTOR und Node-/Override-Stunden', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', position: pos, data: { capacity: 200, chemistry: 'LiFePO4' } },
      { id: 'b2b', type: 'dcdcCharger', position: pos, data: { amps: 30, hours: 1.5 } },
      { id: 'ac', type: 'acBatteryCharger', position: pos, data: { amps: 20, hours: 2 } },
      { id: 'c1', type: 'consumer', position: pos, data: { watts: 64, hours: 10 } }, // 50 Ah
    ];

    // Ohne Override: liest hours direkt aus den Charger-Nodes
    const fromNodes = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'transition_central_eu' },
    });

    expect(fromNodes.recharge.b2bDrivingAh).toBeCloseTo((30 * 1.5) / VDE_CHARGE_DERATING_FACTOR, 4);
    expect(fromNodes.recharge.shoreAcAh).toBeCloseTo((20 * 2) / VDE_CHARGE_DERATING_FACTOR, 4);
    expect(fromNodes.assumptions.drivingHours).toBe(1.5);
    expect(fromNodes.assumptions.shoreHours).toBe(2);
    expect(fromNodes.status).toBe('self_sustaining');

    // Mit Landstrom-Toggle AUS und Fahrzeit-Override 1 h
    const withOverride = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: {
        solarPresetId: 'transition_central_eu',
        drivingHoursOverride: 1,
        shoreChargingEnabled: false,
        shoreHoursOverride: 5,
      },
    });

    expect(withOverride.recharge.b2bDrivingAh).toBeCloseTo((30 * 1) / VDE_CHARGE_DERATING_FACTOR, 4);
    expect(withOverride.recharge.shoreAcAh).toBe(0);
    expect(withOverride.assumptions.shoreEnabled).toBe(false);
    expect(withOverride.assumptions.shoreHours).toBe(0);
    expect(withOverride.status).toBe('deficit');
  });

  it('schließt Starterbatterien (role="starter" und Label) strikt aus Kapazität und SoC aus', () => {
    const nodes: Node[] = [
      {
        id: 'house',
        type: 'battery',
        position: pos,
        data: { label: 'Aufbaubatterie', capacity: 100, chemistry: 'AGM' },
      },
      {
        id: 's1',
        type: 'battery',
        position: pos,
        data: { label: 'Starterbatterie', capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 's2',
        type: 'battery',
        position: pos,
        data: { label: 'Fahrzeugakku', role: 'starter', capacity: 95, chemistry: 'AGM' },
      },
      { id: 'c1', type: 'consumer', position: pos, data: { watts: 12, hours: 25 } }, // 25 Ah @ 12 V
    ];

    const result = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12,
      scenario: { solarPresetId: 'winter_flat_roof' },
    });

    // Nur die 100 Ah AGM Aufbaubatterie zählt (DoD 50 % → 50 Ah nutzbar, DoD-Grenze 50 % SoC)
    expect(result.nominalCapacityAh).toBe(100);
    expect(result.usableCapacityAh).toBeCloseTo(50, 2);
    expect(result.batterySummary).toBe('100 Ah AGM');
    expect(result.assumptions.dodLimitPercent).toBe(50);
    expect(result.assumptions.dodFloorPercent).toBe(50);
    expect(result.netAutonomyDays).toBeCloseTo(2, 2);
    expect(result.firstDodBreachDay).toBe(2);
  });

  it('berechnet 230V-Verbraucher inkl. Wechselrichter-Wirkungsgrad und Leerlauf korrekt', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', position: pos, data: { capacity: 200, chemistry: 'LiFePO4' } },
      { id: 'inv', type: 'inverter', position: pos, data: { idleWatts: 12.8, hours: 10 } },
      { id: 'ac1', type: 'consumer230v', position: pos, data: { watts: 128, hours: 2 } },
    ];

    const result = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_southern_eu', manualYieldKwhPerKwpDay: 3.5 },
      calculatedSolarWatts: 100,
    });

    // 230V: (128 / 12.8) * 2 / 0.85 = 23.5294 Ah
    expect(result.consumption.acConsumersAh).toBeCloseTo(20 / VDE_INVERTER_EFFICIENCY, 3);
    // Leerlauf: (12.8 * 10) / 12.8 = 10 Ah
    expect(result.consumption.inverterIdleAh).toBeCloseTo(10, 3);
    expect(result.consumption.totalAh).toBeCloseTo(20 / VDE_INVERTER_EFFICIENCY + 10, 3);
    // Manueller Ertrag + Dachplaner-Fallback (100 Wp * 3.5 * 0.95 = 332.5 Wh)
    expect(result.assumptions.isManualYield).toBe(true);
    expect(result.assumptions.yieldKwhPerKwpDay).toBe(3.5);
    expect(result.recharge.solarWh).toBeCloseTo(332.5, 2);
  });

  it('akzeptiert manuelle Erträge im Bereich 0–10 und ignoriert Werte außerhalb der Grenzen', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', position: pos, data: { capacity: 200, chemistry: 'LiFePO4' } },
      { id: 'c1', type: 'consumer', position: pos, data: { watts: 20, hours: 5 } },
    ];

    expect(MANUAL_YIELD_MIN_KWH_PER_KWP_DAY).toBe(0);
    expect(MANUAL_YIELD_MAX_KWH_PER_KWP_DAY).toBe(10);

    for (const validYield of [MANUAL_YIELD_MIN_KWH_PER_KWP_DAY, MANUAL_YIELD_MAX_KWH_PER_KWP_DAY]) {
      const result = calculateEnergyBalance({
        nodes,
        edges: emptyEdges,
        systemVoltage: 12.8,
        calculatedSolarWatts: 100,
        scenario: { regionId: 'central_europe', month: 6, manualYieldKwhPerKwpDay: validYield },
      });
      expect(result.assumptions.isManualYield).toBe(true);
      expect(result.assumptions.yieldKwhPerKwpDay).toBe(validYield);
    }

    const fallbackYield = getMonthlyFlatRoofYield('central_europe', 6);
    for (const invalidYield of [-0.1, 10.1, 15, Number.NaN, Number.POSITIVE_INFINITY]) {
      const result = calculateEnergyBalance({
        nodes,
        edges: emptyEdges,
        systemVoltage: 12.8,
        calculatedSolarWatts: 100,
        scenario: { regionId: 'central_europe', month: 6, manualYieldKwhPerKwpDay: invalidYield },
      });
      expect(result.assumptions.isManualYield).toBe(false);
      expect(result.assumptions.yieldKwhPerKwpDay).toBe(fallbackYield);
    }
  });

  it('liefert no_consumption statt unendlicher Autarkie bei Tagesverbrauch 0', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', position: pos, data: { capacity: 200, chemistry: 'LiFePO4' } },
      { id: 'c1', type: 'consumer', position: pos, data: { watts: 45, hours: 0 } },
    ];

    const result = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu' },
    });

    expect(result.status).toBe('no_consumption');
    expect(result.netAutonomyDays).toBeNull();
    expect(result.firstDodBreachDay).toBeNull();
    expect(result.fiveDaySoc.every((d) => d.endOfDaySocPercent === 100)).toBe(true);
  });

  it('behandelt fehlende Aufbaubatterie, ungültige Systemspannung und MPPT ohne Amps robust', () => {
    const nodes: Node[] = [
      { id: 'mppt', type: 'mpptController', position: pos, data: { efficiency: 96 } },
      { id: 's1', type: 'solar', position: pos, data: { voltage: 20, amps: 5 } },
      { id: 'inv', type: 'inverter', position: pos, data: { idleW: 12.8 } },
      { id: 'c1', type: 'consumer230v', position: pos, data: { watts: 128, hours: 1 } },
      { id: 'ch', type: 'charger', position: pos, data: { amps: 10 } },
    ];

    const result = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 0,
      scenario: { solarPresetId: 'winter_flat_roof', shoreHoursOverride: 0 },
    });

    expect(result.assumptions.systemVoltage).toBe(12.8);
    expect(result.assumptions.mpptEfficiency).toBeCloseTo(0.96, 3);
    expect(result.nominalCapacityAh).toBe(0);
    expect(result.batterySummary).toBe('Keine Aufbaubatterie');
    expect(result.status).toBe('deficit');
    expect(result.netAutonomyDays).toBe(0);
    expect(result.firstDodBreachDay).toBe(1);
    expect(result.fiveDaySoc[0].endOfDaySocPercent).toBe(0);
  });

  it('berechnet installierte Solar-Wp ohne watts über solarVmpOf (vmp > voltage > 18 V) inkl. roofSolar', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', position: pos, data: { capacity: 100, chemistry: 'LiFePO4' } },
      { id: 's1', type: 'solar', position: pos, data: { vmp: 24, amps: 5 } }, // 120 Wp
      { id: 'rs1', type: 'roofSolar', position: pos, data: { vmp: 36, amps: 5 } }, // 180 Wp
    ];

    const result = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu' },
    });

    expect(result.assumptions.installedSolarWp).toBe(300);
  });

  it('zeigt Mix-Batteriebank bei gemischten Chemien', () => {
    const nodes: Node[] = [
      {
        id: 'b1',
        type: 'battery',
        position: pos,
        data: { capacity: 100, chemistry: 'LiFePO4', bankId: 'bank-lfp', bankTopology: 'single' },
      },
      {
        id: 'b2',
        type: 'battery',
        position: pos,
        data: { capacity: 100, chemistry: 'AGM', bankId: 'bank-agm', bankTopology: 'single' },
      },
      { id: 'inv', type: 'inverter', position: pos, data: { idleWatts: 10 } },
    ];

    const result = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu' },
    });

    expect(result.batterySummary).toBe('200 Ah Mix');
    expect(result.assumptions.dodLimitPercent).toBe(70); // (0.9 + 0.5) / 2
    // Inverter ohne 230V-Verbraucher und ohne explizite Stunden → 24 h Leerlauf
    expect(result.consumption.inverterIdleWh).toBeCloseTo(240, 2);
  });

  it('berücksichtigt Kombi-Wechselrichter chargerAmps in shoreAcAh nur mit shorePower-Knoten und shoreHours / shoreHoursOverride', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', position: pos, data: { capacity: 200, chemistry: 'LiFePO4' } },
      { id: 'sp1', type: 'shorePower', position: pos, data: { label: 'Landstrom 230V' } },
      {
        id: 'mp',
        type: 'inverter',
        position: pos,
        data: {
          label: 'Victron MultiPlus 12/1600/70',
          continuousPower: 1300,
          chargerAmps: 70,
          hours: 12,
          shoreHours: 2,
          idleWatts: 10,
        },
      },
      { id: 'c1', type: 'consumer', position: pos, data: { watts: 64, hours: 10 } },
    ];

    const enabled = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu', shoreChargingEnabled: true },
    });
    expect(enabled.assumptions.hasShoreCharger).toBe(true);
    expect(enabled.assumptions.shoreHours).toBe(2);
    expect(enabled.recharge.shoreAcAh).toBeCloseTo((70 * 2) / 1.15, 2);

    const overridden = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu', shoreChargingEnabled: true, shoreHoursOverride: 3 },
    });
    expect(overridden.assumptions.shoreHours).toBe(3);
    expect(overridden.recharge.shoreAcAh).toBeCloseTo((70 * 3) / 1.15, 2);

    const disabled = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu', shoreChargingEnabled: false },
    });
    expect(disabled.assumptions.hasShoreCharger).toBe(true);
    expect(disabled.assumptions.shoreHours).toBe(0);
    expect(disabled.recharge.shoreAcAh).toBe(0);
  });

  it('übernimmt opt-in Wasserpumpen- und Elektro-Boiler-Lasten in die Energiebilanz und erkennt doppelte Verbraucher', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', position: pos, data: { capacity: 100, chemistry: 'LiFePO4' } },
      { id: 'c1', type: 'consumer', position: pos, data: { label: 'Kühlbox', watts: 38.4, hours: 10 } }, // 30 Ah @ 12.8 V
    ];
    const waterNodes: Node[] = [
      {
        id: 'wp1',
        type: 'pump',
        position: pos,
        data: { label: 'Seaflo 33', watts: 96, dailyDutyMinutes: 20, syncToEnergyBalance: true }, // 32 Wh = 2.5 Ah
      },
      {
        id: 'wp-off',
        type: 'pump',
        position: pos,
        data: { label: 'Reservepumpe', watts: 60, dailyDutyMinutes: 30, syncToEnergyBalance: false },
      },
      {
        id: 'wb1',
        type: 'boiler',
        position: pos,
        data: {
          label: 'Elgena 12V Boiler',
          boilerHeatSource: 'electric_12v',
          watts: 128,
          dailyDutyMinutes: 30,
          syncToEnergyBalance: true,
        }, // 64 Wh = 5.0 Ah
      },
      {
        id: 'wb-diesel',
        type: 'boiler',
        position: pos,
        data: {
          label: 'Diesel-Boiler',
          boilerHeatSource: 'diesel',
          watts: 500,
          dailyDutyMinutes: 60,
          syncToEnergyBalance: true,
        }, // nicht elektrisch → 0 Ah
      },
    ];

    const withWater = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      waterNodes,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_flat_roof' },
    });

    expect(withWater.consumption.waterLoadsAh).toBeCloseTo(7.5, 3);
    expect(withWater.consumption.waterLoadsWh).toBeCloseTo(96, 2);
    expect(withWater.consumption.totalAh).toBeCloseTo(37.5, 3);
    expect(withWater.duplicateWaterLoads).toEqual([]);

    // Doppelte Erfassung bei manuellem Pumpen-Verbraucher im Elektrikplan
    const withDuplicate = calculateEnergyBalance({
      nodes: [
        ...nodes,
        {
          id: 'c-pump',
          type: 'consumer',
          position: pos,
          data: { label: 'Wasserpumpe', watts: 90, hours: 0.3 },
        },
      ],
      edges: emptyEdges,
      waterNodes,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_flat_roof' },
    });
    expect(withDuplicate.duplicateWaterLoads).toHaveLength(1);
    expect(withDuplicate.duplicateWaterLoads[0]).toMatchObject({
      waterNodeId: 'wp1',
      matchingElectricNodeIds: ['c-pump'],
    });
  });

  it('erzeugt keine Phantom-Landstromladung für autarken MultiPlus (35 A, 12 h Leerlauf) ohne shorePower-Knoten', () => {
    const offGridNodes: Node[] = [
      { id: 'b1', type: 'battery', position: pos, data: { capacity: 200, chemistry: 'LiFePO4' } },
      {
        id: 'mp',
        type: 'inverter',
        position: pos,
        data: {
          label: 'Victron MultiPlus 12/800/35',
          continuousPower: 700,
          chargerAmps: 35,
          hours: 12,
          idleWatts: 8,
        },
      },
      { id: 'c1', type: 'consumer', position: pos, data: { watts: 40, hours: 10 } },
    ];

    const offGrid = calculateEnergyBalance({
      nodes: offGridNodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_flat_roof', shoreChargingEnabled: true },
    });
    expect(offGrid.recharge.shoreAcAh).toBe(0);
    expect(offGrid.assumptions.hasShoreCharger).toBe(false);
    expect(offGrid.assumptions.shoreHours).toBe(0);
    // Leerlaufstunden des Wechselrichters zählen weiterhin zum Verbrauch (8 W * 12 h = 96 Wh)
    expect(offGrid.consumption.inverterIdleWh).toBeCloseTo(96, 2);

    // Auch mit shorePower-Knoten darf data.hours (Leerlauf) ohne shoreHours keine Landstromladung erzeugen
    const withShoreNodeOnly = calculateEnergyBalance({
      nodes: [...offGridNodes, { id: 'sp1', type: 'shorePower', position: pos, data: { label: 'CEE' } }],
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_flat_roof', shoreChargingEnabled: true },
    });
    expect(withShoreNodeOnly.recharge.shoreAcAh).toBe(0);
    expect(withShoreNodeOnly.assumptions.shoreHours).toBe(0);
  });

  it('nutzt deriveBatteryBanks für 2s-, 4s- und 2s2p-Bänke inkl. Peukert-Strangstrom', () => {
    const mkBat = (id: string, extra: Record<string, unknown>): Node => ({
      id,
      type: 'battery',
      position: pos,
      data: {
        role: 'house',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        ...extra,
      },
    });

    // 4s 48V-Bank (vier 100-Ah-LiFePO4-Blöcke): 100 Ah Nennkapazität, 90 Ah nutzbar
    // Bei 50 Ah/Tag Verbrauch (2560 Wh @ 51,2 V) → 90 / 50 = 1,80 Autarkietage
    const nodes4s: Node[] = [
      mkBat('b1', { bankId: 'bank-48v', bankTopology: 'series' }),
      mkBat('b2', { bankId: 'bank-48v', bankTopology: 'series' }),
      mkBat('b3', { bankId: 'bank-48v', bankTopology: 'series' }),
      mkBat('b4', { bankId: 'bank-48v', bankTopology: 'series' }),
      { id: 'c1', type: 'consumer', position: pos, data: { watts: 256, hours: 10 } },
    ];
    const res4s = calculateEnergyBalance({
      nodes: nodes4s,
      edges: emptyEdges,
      systemVoltage: 51.2,
      scenario: { solarPresetId: 'winter_flat_roof' },
    });
    expect(res4s.nominalCapacityAh).toBe(100);
    expect(res4s.usableCapacityAh).toBeCloseTo(90, 2);
    expect(res4s.netAutonomyDays).toBeCloseTo(1.8, 2);
    expect(res4s.batterySummary).toBe('100 Ah LiFePO4');

    // 2s 24V-Bank (zwei 100-Ah-AGM-Blöcke): 100 Ah Nennkapazität, 1 paralleler Strang
    // 240 Ah/Tag (10 A Dauerstrom > C20 = 5 A → voller Strangstrom 10 A für Peukert)
    const nodes2sAgm: Node[] = [
      mkBat('b1', { chemistry: 'AGM', nominalVoltage: 12, bankId: 'bank-24v', bankTopology: 'series' }),
      mkBat('b2', { chemistry: 'AGM', nominalVoltage: 12, bankId: 'bank-24v', bankTopology: 'series' }),
      { id: 'c1', type: 'consumer', position: pos, data: { watts: 240, hours: 24 } }, // 240 Ah @ 24 V → 10 A
    ];
    const res2s = calculateEnergyBalance({
      nodes: nodes2sAgm,
      edges: emptyEdges,
      systemVoltage: 24,
      scenario: { solarPresetId: 'winter_flat_roof' },
    });
    expect(res2s.nominalCapacityAh).toBe(100);
    // Peukert AGM (k=1.12): 100 * 0.5 * (5 / 10)^0.12 ≈ 46.008 Ah
    expect(res2s.usableCapacityAh).toBeCloseTo(50 * Math.pow(0.5, 0.12), 2);

    // 2s2p 24V-Bank (vier 100-Ah-AGM-Blöcke): 200 Ah Nennkapazität, 2 parallele Stränge
    // Bei 240 Ah/Tag (10 A gesamt → 5 A pro 100-Ah-Strang = C20 → kein Peukert-Abzug)
    const spExtra = {
      chemistry: 'AGM',
      nominalVoltage: 12,
      bankId: 'bank-2s2p',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    };
    const nodes2s2p: Node[] = [
      mkBat('b1', spExtra),
      mkBat('b2', spExtra),
      mkBat('b3', spExtra),
      mkBat('b4', spExtra),
      { id: 'c1', type: 'consumer', position: pos, data: { watts: 240, hours: 24 } },
    ];
    const res2s2p = calculateEnergyBalance({
      nodes: nodes2s2p,
      edges: emptyEdges,
      systemVoltage: 24,
      scenario: { solarPresetId: 'winter_flat_roof' },
    });
    expect(res2s2p.nominalCapacityAh).toBe(200);
    expect(res2s2p.usableCapacityAh).toBeCloseTo(100, 2);
    expect(res2s2p.batterySummary).toBe('200 Ah AGM');
  });

  it('normalisiert MPPT-Wirkungsgrade sowohl als Dezimalzahl (0, 1] als auch als Prozentwert (1, 100]', () => {
    const baseNodes = (efficiency: number): Node[] => [
      { id: 'b1', type: 'battery', position: pos, data: { capacity: 100, chemistry: 'LiFePO4' } },
      { id: 's1', type: 'solar', position: pos, data: { watts: 400, voltage: 20, amps: 20 } },
      { id: 'mppt', type: 'mpptController', position: pos, data: { amps: 30, efficiency } },
    ];

    const decimalRes = calculateEnergyBalance({
      nodes: baseNodes(0.95),
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu' },
    });
    const percentRes = calculateEnergyBalance({
      nodes: baseNodes(95),
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu' },
    });

    // 400 Wp * 4.2 kWh/kWp/Tag * 0.95 = 1596 Wh
    expect(decimalRes.assumptions.mpptEfficiency).toBeCloseTo(0.95, 6);
    expect(decimalRes.recharge.solarWh).toBeCloseTo(1596, 2);
    expect(percentRes.assumptions.mpptEfficiency).toBeCloseTo(0.95, 6);
    expect(percentRes.recharge.solarWh).toBeCloseTo(1596, 2);
  });

  it('schließt Legacy-Solar-charger-Knoten aus shoreAcAh und hasShoreCharger aus', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', position: pos, data: { capacity: 100, chemistry: 'LiFePO4' } },
      { id: 'legacy-solar-ch', type: 'charger', position: pos, data: { amps: 25, hours: 4 } },
      { id: 'c1', type: 'consumer', position: pos, data: { watts: 50, hours: 10 } },
    ];

    const result = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_flat_roof', shoreChargingEnabled: true },
    });

    expect(result.assumptions.hasShoreCharger).toBe(false);
    expect(result.assumptions.shoreHours).toBe(0);
    expect(result.recharge.shoreAcAh).toBe(0);
  });

  it('nutzt den Wirkungsgrad des verknüpften Wechselrichters (92 %) für 230-V-Verbrauch und Annahmen', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', position: pos, data: { capacity: 200, chemistry: 'LiFePO4' } },
      { id: 'inv1', type: 'inverter', position: pos, data: { continuousPower: 1500, efficiency: 92 } },
      { id: 'c230', type: 'consumer230v', position: pos, data: { watts: 920, hours: 1 } },
    ];
    const edges = [
      {
        id: 'e-ac',
        source: 'inv1',
        target: 'c230',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V' },
      },
    ];

    const result = calculateEnergyBalance({
      nodes,
      edges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu' },
    });

    // 920 Wh / 0.92 = 1000 Wh DC-seitig; 1000 / 12.8 = 78.125 Ah
    expect(result.consumption.acConsumersWh).toBeCloseTo(1000, 4);
    expect(result.consumption.acConsumersAh).toBeCloseTo(1000 / 12.8, 4);
    expect(result.assumptions.inverterEfficiency).toBeCloseTo(0.92, 6);
  });

  it('berücksichtigt den internen EBL-Lader (electroblock) bei vorhandenem Landstrom und 6-h-Override', () => {
    const eblNodes: Node[] = [
      { id: 'b1', type: 'battery', position: pos, data: { capacity: 200, chemistry: 'LiFePO4' } },
      { id: 'shore', type: 'shorePower', position: pos, data: { label: 'Landstrom 230V', amps: 16 } },
      { id: 'ebl', type: 'electroblock', position: pos, data: { label: 'Schaudt EBL 99', amps: 18 } },
      { id: 'c1', type: 'consumer', position: pos, data: { watts: 120, hours: 4 } },
    ];

    const withShore = calculateEnergyBalance({
      nodes: eblNodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu', shoreChargingEnabled: true, shoreHoursOverride: 6 },
    });
    expect(withShore.assumptions.hasShoreCharger).toBe(true);
    expect(withShore.recharge.shoreAcAh).toBeCloseTo((18 * 6) / 1.15, 4);

    // Ohne shorePower-Knoten keine Phantom-Landstromladung
    const withoutShore = calculateEnergyBalance({
      nodes: eblNodes.filter((n) => n.type !== 'shorePower'),
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu', shoreChargingEnabled: true, shoreHoursOverride: 6 },
    });
    expect(withoutShore.assumptions.hasShoreCharger).toBe(false);
    expect(withoutShore.recharge.shoreAcAh).toBe(0);
  });

  it('berechnet 12-Monats-Autarkiekurven für alle 5 Regionen und liefert Parität mit lib/solarSizing.ts', () => {
    const nodes: Node[] = [
      { id: 'b1', type: 'battery', position: pos, data: { capacity: 200, chemistry: 'LiFePO4' } },
      { id: 's1', type: 'solar', position: pos, data: { watts: 400, voltage: 20, amps: 20 } },
      { id: 'mppt', type: 'mpptController', position: pos, data: { amps: 30, efficiency: 98 } },
      { id: 'c1', type: 'consumer', position: pos, data: { label: 'Verbraucher', watts: 87, hours: 10 } },
    ];

    for (const region of SOLAR_REGIONS) {
      for (const month of SOLAR_MONTHS) {
        const eb = calculateEnergyBalance({
          nodes,
          edges: emptyEdges,
          systemVoltage: 12.8,
          scenario: { regionId: region.id, month },
        });
        const sizing = sizeSolarArray({
          dailyEnergyWh: 870,
          systemVoltageV: 12,
          regionId: region.id,
          month,
        });

        expect(eb.monthlyAutonomy).toHaveLength(12);
        expect(eb.assumptions.yieldKwhPerKwpDay).toBe(getMonthlyFlatRoofYield(region.id, month));
        expect(eb.assumptions.yieldKwhPerKwpDay).toBe(sizing.effectiveYieldKwhPerKwpDay);
        expect(eb.monthlyAutonomy[month - 1]!.dailySolarWh).toBeCloseTo(eb.recharge.solarWh, 6);
      }
    }

    // Mitteleuropa Dezember: exakt 0,63 kWh/kWp/Tag in beiden Werkzeugen
    const decBalance = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { regionId: 'central_europe', month: 12 },
    });
    const decSizing = sizeSolarArray({
      dailyEnergyWh: 870,
      systemVoltageV: 12,
      regionId: 'central_europe',
      month: 12,
    });
    expect(decBalance.assumptions.yieldKwhPerKwpDay).toBe(0.63);
    expect(decSizing.effectiveYieldKwhPerKwpDay).toBe(0.63);
  });

  it('berechnet Powerstation-Landstromladung über chargerAmps, acInputLimitAmps-Fallback, maxDcInAmps-Fallback und shoreHours-Override', () => {
    const baseConsumer: Node = { id: 'c1', type: 'consumer', position: pos, data: { watts: 64, hours: 5 } };
    const shoreNode: Node = { id: 'sp1', type: 'shorePower', position: pos, data: { label: 'CEE 230V' } };

    // 1) Explizite chargerAmps + node shoreHours (4 h) ohne Override
    const psChargerAmps: Node = {
      id: 'ps1',
      type: 'powerstation',
      position: pos,
      data: { capacityWh: 1024, chemistry: 'LiFePO4', chargerAmps: 23, shoreHours: 4 },
    };
    const resCharger = calculateEnergyBalance({
      nodes: [shoreNode, psChargerAmps, baseConsumer],
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_flat_roof', shoreChargingEnabled: true },
    });
    expect(resCharger.assumptions.hasShoreCharger).toBe(true);
    expect(resCharger.assumptions.shoreHours).toBe(4);
    expect(resCharger.recharge.shoreAcAh).toBeCloseTo((23 * 4) / 1.15, 6);

    // 2) Fallback auf acInputLimitAmps (4 A AC -> 4 * 230 * 0.9 / 12.8 = 64.6875 A DC) mit shoreHoursOverride = 2 h
    const psAcIn: Node = {
      id: 'ps2',
      type: 'powerstation',
      position: pos,
      data: { capacityWh: 2048, chemistry: 'LiFePO4', acInputLimitAmps: 4, shoreHours: 1 },
    };
    const resAcIn = calculateEnergyBalance({
      nodes: [shoreNode, psAcIn, baseConsumer],
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_flat_roof', shoreChargingEnabled: true, shoreHoursOverride: 2 },
    });
    expect(resAcIn.assumptions.hasShoreCharger).toBe(true);
    expect(resAcIn.assumptions.shoreHours).toBe(2);
    expect(resAcIn.recharge.shoreAcAh).toBeCloseTo((((4 * 230 * 0.9) / 12.8) * 2) / 1.15, 6);

    // 3) Fallback auf maxDcInAmps (15 A) ohne shoreHours (0 h) -> shoreChargingEnabled=false ergibt 0 Ah
    const psDcIn: Node = {
      id: 'ps3',
      type: 'powerstation',
      position: pos,
      data: { capacityWh: 1024, chemistry: 'LiFePO4', maxDcInAmps: 15 },
    };
    const resDcInDisabled = calculateEnergyBalance({
      nodes: [shoreNode, psDcIn, baseConsumer],
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_flat_roof', shoreChargingEnabled: false, shoreHoursOverride: 3 },
    });
    expect(resDcInDisabled.assumptions.hasShoreCharger).toBe(true);
    expect(resDcInDisabled.recharge.shoreAcAh).toBe(0);

    const resDcInEnabled = calculateEnergyBalance({
      nodes: [shoreNode, psDcIn, baseConsumer],
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_flat_roof', shoreChargingEnabled: true, shoreHoursOverride: 3 },
    });
    expect(resDcInEnabled.recharge.shoreAcAh).toBeCloseTo((15 * 3) / 1.15, 6);

    // 4) Powerstation ohne Ladeleistungsangabe (dcChargeAmps === 0) oder ohne shorePower-Knoten -> keine Landstromladung
    const psNoCharge: Node = {
      id: 'ps4',
      type: 'powerstation',
      position: pos,
      data: { capacityWh: 1024, chemistry: 'LiFePO4' },
    };
    const resNoCharge = calculateEnergyBalance({
      nodes: [shoreNode, psNoCharge, baseConsumer],
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_flat_roof', shoreChargingEnabled: true, shoreHoursOverride: 3 },
    });
    expect(resNoCharge.assumptions.hasShoreCharger).toBe(false);
    expect(resNoCharge.recharge.shoreAcAh).toBe(0);

    const resWithoutShore = calculateEnergyBalance({
      nodes: [psChargerAmps, baseConsumer],
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_flat_roof', shoreChargingEnabled: true, shoreHoursOverride: 3 },
    });
    expect(resWithoutShore.assumptions.hasShoreCharger).toBe(false);
    expect(resWithoutShore.recharge.shoreAcAh).toBe(0);
  });

  it('schließt rein landstromgespeiste 230-V-Verbraucher vom DC-Batteriebedarf aus und erfasst sie separat', () => {
    // Reproduktionsplan: 100 Ah 12,8 V LiFePO4, 12,8 W DC-LED (2 h = 2,0 Ah), 2000 W Landstrom-Heizer (2 h = 4000 Wh)
    const nodes: Node[] = [
      { id: 'bat1', type: 'battery', position: pos, data: { capacity: 100, chemistry: 'LiFePO4' } },
      { id: 'led1', type: 'consumer', position: pos, data: { label: 'LED', watts: 12.8, hours: 2 } },
      { id: 'shore1', type: 'shorePower', position: pos, data: { label: 'Landstrom' } },
      {
        id: 'heater230',
        type: 'consumer230v',
        position: pos,
        data: { label: 'Heizlüfter', watts: 2000, hours: 2 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'e-shore-heater',
        source: 'shore1',
        target: 'heater230',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V' },
      },
    ];

    const result = calculateEnergyBalance({
      nodes,
      edges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu' },
    });

    expect(result.consumption.acConsumersAh).toBe(0);
    expect(result.consumption.acConsumersWh).toBe(0);
    expect(result.consumption.shoreAcConsumersWh).toBe(4000);
    expect(result.consumption.totalAh).toBeCloseTo(2.0, 6);
    expect(result.netAutonomyDays).not.toBeNull();
    expect(result.netAutonomyDays!).toBeGreaterThan(0);
  });

  it('trennt im Mischplan Landstrom- und WR-Kreise inkl. WR-Leerlaufstunden und berücksichtigt ATS-Eingänge', () => {
    const baseNodes: Node[] = [
      { id: 'bat1', type: 'battery', position: pos, data: { capacity: 200, chemistry: 'LiFePO4' } },
      { id: 'shore1', type: 'shorePower', position: pos, data: { label: 'Landstrom' } },
      {
        id: 'inv1',
        type: 'inverter',
        position: pos,
        data: { label: 'WR', continuousPower: 1500, efficiency: 90, idleWatts: 12.8 },
      },
      {
        id: 'coffee',
        type: 'consumer230v',
        position: pos,
        data: { label: 'Kaffeemaschine', watts: 900, hours: 1 },
      },
      {
        id: 'boiler',
        type: 'consumer230v',
        position: pos,
        data: { label: 'Boiler 230V', watts: 1500, hours: 4 },
      },
    ];
    const mixedEdges: Edge[] = [
      {
        id: 'e-shore-boiler',
        source: 'shore1',
        target: 'boiler',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V' },
      },
      {
        id: 'e-inv-coffee',
        source: 'inv1',
        target: 'coffee',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V' },
      },
    ];

    const mixed = calculateEnergyBalance({
      nodes: baseNodes,
      edges: mixedEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu' },
    });

    // Nur Kaffeemaschine (900 W * 1 h / 0,9 / 12,8 V) geht auf DC; Boiler (6000 Wh) nur in shoreAcConsumersWh
    expect(mixed.consumption.acConsumersAh).toBeCloseTo(900 / 0.9 / 12.8, 4);
    expect(mixed.consumption.shoreAcConsumersWh).toBe(6000);
    // WR-Leerlaufstunden richten sich nach maxAcHours der WR-Lasten (1 h), NICHT nach dem 4-h-Landstrom-Boiler
    expect(mixed.consumption.inverterIdleAh).toBeCloseTo((12.8 * 1) / 12.8, 6);

    // Explizite acSourceId auf shorePower ohne Kante
    const explicitShore = calculateEnergyBalance({
      nodes: [
        baseNodes[0]!,
        baseNodes[1]!,
        baseNodes[2]!,
        {
          id: 'boiler-explicit',
          type: 'consumer230v',
          position: pos,
          data: { label: 'Boiler', watts: 1500, hours: 2, acSourceId: 'shore1' },
        },
      ],
      edges: [],
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu' },
    });
    expect(explicitShore.consumption.acConsumersAh).toBe(0);
    expect(explicitShore.consumption.shoreAcConsumersWh).toBe(3000);

    // Verriegelte ATS: mit WR-Eingang → im DC-Bedarf mit WR-Wirkungsgrad; nur Landstrom → 0 Ah DC
    const atsNodes: Node[] = [
      baseNodes[0]!,
      baseNodes[1]!,
      baseNodes[2]!,
      {
        id: 'ats1',
        type: 'transferSwitch',
        position: pos,
        data: { interlocked: true, transferSwitchAmps: 16 },
      },
      {
        id: 'sock1',
        type: 'consumer230v',
        position: pos,
        data: { label: 'Steckdosen', watts: 900, hours: 1 },
      },
    ];
    const atsWithInv = calculateEnergyBalance({
      nodes: atsNodes,
      edges: [
        {
          id: 'e1',
          source: 'shore1',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'ac_shore_in',
          data: { edgeDomain: 'AC_230V' },
        },
        {
          id: 'e2',
          source: 'inv1',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'ac_inv_in',
          data: { edgeDomain: 'AC_230V' },
        },
        {
          id: 'e3',
          source: 'ats1',
          target: 'sock1',
          sourceHandle: 'ac_out',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V' },
        },
      ],
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu' },
    });
    expect(atsWithInv.consumption.acConsumersAh).toBeCloseTo(900 / 0.9 / 12.8, 4);
    expect(atsWithInv.consumption.shoreAcConsumersWh).toBe(0);

    const atsShoreOnly = calculateEnergyBalance({
      nodes: atsNodes,
      edges: [
        {
          id: 'e1',
          source: 'shore1',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'ac_shore_in',
          data: { edgeDomain: 'AC_230V' },
        },
        {
          id: 'e3',
          source: 'ats1',
          target: 'sock1',
          sourceHandle: 'ac_out',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V' },
        },
      ],
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'summer_central_eu' },
    });
    expect(atsShoreOnly.consumption.acConsumersAh).toBe(0);
    expect(atsShoreOnly.consumption.shoreAcConsumersWh).toBe(900);
  });

  it('rechnet bei zwei undeklarierten Aufbaubatterien konservativ mit einer Einzelbatterie und meldet hasAmbiguousTopology', () => {
    const nodes: Node[] = [
      {
        id: 'b1',
        type: 'battery',
        position: pos,
        data: { role: 'house', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'b2',
        type: 'battery',
        position: pos,
        data: { role: 'house', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      { id: 'c1', type: 'consumer', position: pos, data: { watts: 256, hours: 24 } }, // 20 A Dauerlast
    ];

    const result = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_flat_roof' },
    });

    expect(result.hasAmbiguousTopology).toBe(true);
    expect(result.hasMixedVoltages).toBe(false);
    expect(result.nominalCapacityAh).toBe(100);
    expect(result.nominalEnergyWh).toBeCloseTo(1280, 4);
    expect(result.usableCapacityAh).toBeCloseTo(90 * Math.pow(5 / 20, 0.05), 4);
  });

  it('normiert gemischte Bankspannungen (12,8 V + 25,6 V) über Wh in der Energiebilanz und meldet hasMixedVoltages', () => {
    const nodes: Node[] = [
      {
        id: 'b12',
        type: 'battery',
        position: pos,
        data: {
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'bank-12v',
          bankTopology: 'single',
        },
      },
      {
        id: 'b24',
        type: 'battery',
        position: pos,
        data: {
          role: 'house',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 25.6,
          bankId: 'bank-24v',
          bankTopology: 'single',
        },
      },
      { id: 'c1', type: 'consumer', position: pos, data: { watts: 128, hours: 10 } }, // 1280 Wh/Tag
    ];

    const result = calculateEnergyBalance({
      nodes,
      edges: emptyEdges,
      systemVoltage: 12.8,
      scenario: { solarPresetId: 'winter_flat_roof' },
    });

    expect(result.hasMixedVoltages).toBe(true);
    expect(result.hasAmbiguousTopology).toBe(false);
    expect(result.nominalEnergyWh).toBeCloseTo(3840, 4);
    expect(result.nominalCapacityAh).toBeCloseTo(300, 4); // 3840 Wh / 12.8 V (nicht roh 200 Ah)
    expect(result.usableEnergyWh).toBeGreaterThan(3400);
    expect(result.netAutonomyDays).toBeCloseTo(result.usableEnergyWh / 1280, 3);
  });

  it('normalisiert kleingeschriebene und aliased Powerstation-Chemien in computeBatteryStats und calculateEnergyBalance', () => {
    const cases: Array<{ raw: string; canonical: 'AGM' | 'Gel' | 'Blei' | 'LiFePO4'; expectedDod: number }> =
      [
        { raw: 'agm', canonical: 'AGM', expectedDod: VDE_BATTERY_DOD.AGM! },
        { raw: 'gel', canonical: 'Gel', expectedDod: VDE_BATTERY_DOD.Gel! },
        { raw: 'blei', canonical: 'Blei', expectedDod: VDE_BATTERY_DOD.Blei! },
        { raw: 'lead-acid', canonical: 'Blei', expectedDod: VDE_BATTERY_DOD.Blei! },
        { raw: 'lfp', canonical: 'LiFePO4', expectedDod: VDE_BATTERY_DOD.LiFePO4! },
        { raw: 'li-ion', canonical: 'LiFePO4', expectedDod: VDE_BATTERY_DOD.LiFePO4! },
      ];

    for (const { raw, canonical, expectedDod } of cases) {
      const nodes: Node[] = [
        { id: `ps-${raw}`, type: 'powerstation', position: pos, data: { capacityWh: 1000, chemistry: raw } },
        { id: 'c1', type: 'consumer', position: pos, data: { watts: 100, hours: 2 } }, // 200 Wh/Tag
      ];

      const stats = computeBatteryStats(nodes, 200 / 12.8, 12.8);
      expect(stats.effectiveDod).toBeCloseTo(expectedDod, 6);
      expect(stats.usableEnergyWh).toBeCloseTo(1000 * expectedDod, 4);
      expect(stats.usableCapacityAh).toBeCloseTo((1000 * expectedDod) / 12.8, 4);
      expect(stats.batterySummary).toBe(`1000 Wh ${canonical} (Powerstation)`);

      const balance = calculateEnergyBalance({
        nodes,
        edges: emptyEdges,
        systemVoltage: 12.8,
        scenario: { solarPresetId: 'winter_flat_roof' },
      });
      expect(balance.usableEnergyWh).toBeCloseTo(1000 * expectedDod, 4);
      expect(balance.netAutonomyDays).toBeCloseTo((1000 * expectedDod) / 200, 4);
      expect(balance.assumptions.dodFloorPercent).toBe(Math.round((1 - expectedDod) * 100));
      expect(balance.batterySummary).toBe(`1000 Wh ${canonical} (Powerstation)`);
    }
  });

  it('dedupliziert gemischte Schreibweisen derselben Powerstation-Chemie in batterySummary und meldet Mix nur bei verschiedenen Chemien', () => {
    const sameChemistryNodes: Node[] = [
      { id: 'ps1', type: 'powerstation', position: pos, data: { capacityWh: 1000, chemistry: 'AGM' } },
      { id: 'ps2', type: 'powerstation', position: pos, data: { capacityWh: 500, chemistry: 'agm' } },
    ];
    const sameStats = computeBatteryStats(sameChemistryNodes, 0, 12.8);
    expect(sameStats.effectiveDod).toBeCloseTo(VDE_BATTERY_DOD.AGM!, 6);
    expect(sameStats.usableEnergyWh).toBeCloseTo(750, 4);
    expect(sameStats.batterySummary).toBe('1500 Wh AGM (Powerstation)');

    const mixedChemistryNodes: Node[] = [
      { id: 'ps1', type: 'powerstation', position: pos, data: { capacityWh: 1000, chemistry: 'agm' } },
      { id: 'ps2', type: 'powerstation', position: pos, data: { capacityWh: 1000, chemistry: 'lfp' } },
    ];
    const mixedStats = computeBatteryStats(mixedChemistryNodes, 0, 12.8);
    expect(mixedStats.effectiveDod).toBeCloseTo((VDE_BATTERY_DOD.AGM! + VDE_BATTERY_DOD.LiFePO4!) / 2, 6);
    expect(mixedStats.usableEnergyWh).toBeCloseTo(1000 * 0.5 + 1000 * 0.9, 4);
    expect(mixedStats.batterySummary).toBe('2000 Wh Mix (Powerstation)');
  });

  it('ignoriert geerbte Object.prototype-Schlüssel und ungültige Powerstation-Chemien sicher mit LiFePO4-Fallback ohne NaN', () => {
    const invalidChemistries: unknown[] = [
      'toString',
      'constructor',
      'valueOf',
      '__proto__',
      '',
      '   ',
      'unknown-chem',
      undefined,
      null,
      42,
    ];

    for (const chemistry of invalidChemistries) {
      const nodes: Node[] = [
        { id: 'ps1', type: 'powerstation', position: pos, data: { capacityWh: 1000, chemistry } },
        { id: 'c1', type: 'consumer', position: pos, data: { watts: 100, hours: 2 } },
      ];

      const stats = computeBatteryStats(nodes, 200 / 12.8, 12.8);
      expect(Number.isFinite(stats.effectiveDod)).toBe(true);
      expect(Number.isFinite(stats.usableEnergyWh)).toBe(true);
      expect(Number.isFinite(stats.usableCapacityAh)).toBe(true);
      expect(stats.effectiveDod).toBeCloseTo(VDE_DOD_REFERENCE, 6);
      expect(stats.usableEnergyWh).toBeCloseTo(1000 * VDE_DOD_REFERENCE, 4);
      expect(stats.batterySummary).toBe('1000 Wh LiFePO4 (Powerstation)');

      const balance = calculateEnergyBalance({
        nodes,
        edges: emptyEdges,
        systemVoltage: 12.8,
        scenario: { solarPresetId: 'winter_flat_roof' },
      });
      expect(Number.isFinite(balance.usableEnergyWh)).toBe(true);
      expect(balance.netAutonomyDays).not.toBeNull();
      expect(Number.isFinite(balance.netAutonomyDays!)).toBe(true);
      expect(balance.assumptions.dodFloorPercent).toBe(Math.round((1 - VDE_DOD_REFERENCE) * 100));
    }
  });
});

describe('lib/energyBalance — calculateChargingTime & Powerstation-Ladeleistung', () => {
  it('berechnet Powerstation 1280 Wh mit 2S 400 Wp Solar (~3,9 h) und 3S 600 Wp Solar (~2,6 h) über integrierten MPPT', () => {
    const psNode: Node = {
      id: 'ps1',
      type: 'powerstation',
      position: pos,
      data: { capacityWh: 1280, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
    };
    const panel = (id: string): Node => ({
      id,
      type: 'solar',
      position: pos,
      data: { watts: 200, vmp: 20, voltage: 20, amps: 10 },
    });

    // 2S 400 Wp: 400 W * 0.95 = 380 W → (1280 / 380) * 1.15 = 3.8737 h (~3,9 h)
    const res2s = calculateChargingTime({
      nodes: [psNode, panel('s1'), panel('s2')],
      systemVoltage: 12.8,
      nominalEnergyWh: 1280,
      solarFactor: 1,
    });
    expect(res2s.status).toBe('ok');
    expect(res2s.totalChargingPowerWatts).toBeCloseTo(380, 4);
    expect(res2s.hours!).toBeCloseTo((1280 / 380) * VDE_CHARGE_DERATING_FACTOR, 4);
    expect(res2s.hours!).toBeCloseTo(3.87, 1);

    // 3S 600 Wp: 600 W * 0.95 = 570 W → (1280 / 570) * 1.15 = 2.5825 h (~2,6 h)
    const res3s = calculateChargingTime({
      nodes: [psNode, panel('s1'), panel('s2'), panel('s3')],
      systemVoltage: 12.8,
      nominalEnergyWh: 1280,
      solarFactor: 1,
    });
    expect(res3s.status).toBe('ok');
    expect(res3s.totalChargingPowerWatts).toBeCloseTo(570, 4);
    expect(res3s.hours!).toBeCloseTo((1280 / 570) * VDE_CHARGE_DERATING_FACTOR, 4);
    expect(res3s.hours!).toBeCloseTo(2.58, 1);
  });

  it('berechnet 51,2 V 100 Ah Bank mit 1S 400 Wp Solar oder 400 W Dach-Fallback konsistent (~14,7 h)', () => {
    const bat48v: Node = {
      id: 'b1',
      type: 'battery',
      position: pos,
      data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 51.2 },
    };
    const solar400: Node = {
      id: 's1',
      type: 'solar',
      position: pos,
      data: { watts: 400, vmp: 36, voltage: 36, amps: 400 / 36 },
    };

    const resNode = calculateChargingTime({
      nodes: [bat48v, solar400],
      systemVoltage: 51.2,
      nominalEnergyWh: 5120,
      solarFactor: 1,
    });
    expect(resNode.status).toBe('ok');
    expect(resNode.totalChargingPowerWatts).toBeCloseTo(400, 4);
    expect(resNode.hours!).toBeCloseTo((5120 / 400) * VDE_CHARGE_DERATING_FACTOR, 4);
    expect(resNode.hours!).toBeCloseTo(14.72, 2);

    const resFallback = calculateChargingTime({
      nodes: [bat48v],
      systemVoltage: 51.2,
      nominalEnergyWh: 5120,
      calculatedSolarWatts: 400,
      solarFactor: 1,
    });
    expect(resFallback.status).toBe('ok');
    expect(resFallback.totalChargingPowerWatts).toBeCloseTo(400, 4);
    expect(resFallback.hours!).toBeCloseTo(resNode.hours!, 6);
  });

  it('synchronisiert Powerstation-Landstrom-Ladeleistung zwischen calculateEnergyBalance und calculateChargingTime (acInputLimitAmps, maxDcInAmps, chargerAmps, chargerEfficiency)', () => {
    const shoreNode: Node = { id: 'sp1', type: 'shorePower', position: pos, data: { label: 'CEE 230V' } };
    const cases: Array<{ name: string; data: Record<string, unknown>; expectedPowerW: number }> = [
      {
        name: 'acInputLimitAmps = 10 A (Standard 90 %)',
        data: { capacityWh: 1280, chemistry: 'LiFePO4', nominalVoltage: 12.8, acInputLimitAmps: 10 },
        expectedPowerW: 10 * 230 * 0.9,
      },
      {
        name: 'acInputLimitAmps = 10 A mit chargerEfficiency = 85 %',
        data: {
          capacityWh: 1280,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          acInputLimitAmps: 10,
          chargerEfficiency: 85,
        },
        expectedPowerW: 10 * 230 * 0.85,
      },
      {
        name: 'maxDcInAmps = 25 A Fallback bei vorhandenem shorePower',
        data: { capacityWh: 1280, chemistry: 'LiFePO4', nominalVoltage: 12.8, maxDcInAmps: 25 },
        expectedPowerW: 25 * 12.8,
      },
      {
        name: 'explizites chargerAmps = 40 A vor acInputLimitAmps',
        data: {
          capacityWh: 1280,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          chargerAmps: 40,
          acInputLimitAmps: 10,
        },
        expectedPowerW: 40 * 12.8,
      },
    ];

    for (const tc of cases) {
      const psNode: Node = { id: 'ps1', type: 'powerstation', position: pos, data: tc.data };
      const nodes: Node[] = [shoreNode, psNode];

      const helper = resolvePowerstationChargerPower(tc.data, 12.8, { hasShorePowerNode: true });
      expect(helper.powerWatts, tc.name).toBeCloseTo(tc.expectedPowerW, 6);
      expect(helper.dcChargeAmps, tc.name).toBeCloseTo(tc.expectedPowerW / 12.8, 6);

      const balance = calculateEnergyBalance({
        nodes,
        edges: emptyEdges,
        systemVoltage: 12.8,
        scenario: { solarPresetId: 'summer_central_eu', shoreChargingEnabled: true, shoreHoursOverride: 1 },
      });
      expect(balance.assumptions.hasShoreCharger, tc.name).toBe(true);
      // 1 h Landstromladung: shoreAcWh = powerWatts * 1 h / VDE_CHARGE_DERATING_FACTOR
      const balancePowerWatts = balance.recharge.shoreAcWh * VDE_CHARGE_DERATING_FACTOR;

      const charging = calculateChargingTime({
        nodes,
        systemVoltage: 12.8,
        nominalEnergyWh: 1280,
        solarFactor: 1,
      });
      expect(charging.status, tc.name).toBe('ok');
      expect(charging.totalChargingPowerWatts, tc.name).toBeCloseTo(balancePowerWatts, 6);
      expect(charging.hours!, tc.name).toBeCloseTo(
        (1280 / balancePowerWatts) * VDE_CHARGE_DERATING_FACTOR,
        6
      );
    }

    // Ohne shorePower lösen acInputLimitAmps und maxDcInAmps kein Ladegerät aus
    const noShoreAcIn = calculateChargingTime({
      nodes: [
        {
          id: 'ps-no-shore',
          type: 'powerstation',
          position: pos,
          data: { capacityWh: 1280, chemistry: 'LiFePO4', acInputLimitAmps: 10, maxDcInAmps: 50 },
        },
      ],
      systemVoltage: 12.8,
      nominalEnergyWh: 1280,
      solarFactor: 1,
    });
    expect(noShoreAcIn.status).toBe('no_charger');
    expect(noShoreAcIn.hours).toBeNull();
    expect(noShoreAcIn.totalChargingPowerWatts).toBe(0);
  });
});
