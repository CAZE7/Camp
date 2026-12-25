import { describe, expect, it } from 'vitest';
import { vehicleTemplates } from './vehicleTemplates';
import {
  buildVehicleSeedEdges,
  estimateVehicleCableLengths,
  findVehicleTemplate,
  formatVehicleShortLabel,
  groupVehicleTemplatesByBrand,
} from './vehicleCableLengths';

describe('vehicleCableLengths', () => {
  it('berechnet positive, deterministische Leitungslängen für alle 12 Fahrzeug-Vorlagen', () => {
    expect(vehicleTemplates).toHaveLength(12);
    for (const vehicle of vehicleTemplates) {
      const lengths = estimateVehicleCableLengths(vehicle);
      expect(lengths.batteryToMainSwitch).toBe(0.2);
      expect(lengths.batteryToShunt).toBe(0.2);
      expect(lengths.starterToBooster).toBeGreaterThanOrEqual(1.5);
      expect(lengths.solarToMppt).toBeGreaterThanOrEqual(2.0);
      expect(lengths.consumerRun).toBeGreaterThanOrEqual(1.5);
      expect(lengths.mainRunEstimate).toBe(lengths.starterToBooster);
    }
  });

  it('skaliert Leitungslängen monoton mit der Fahrzeuginnenlänge', () => {
    const sprinterL1 = findVehicleTemplate('sprinter-l1')!;
    const sprinterL3 = findVehicleTemplate('sprinter-l3')!;
    const sprinterL4 = findVehicleTemplate('sprinter-l4')!;

    const l1 = estimateVehicleCableLengths(sprinterL1);
    const l3 = estimateVehicleCableLengths(sprinterL3);
    const l4 = estimateVehicleCableLengths(sprinterL4);

    expect(l1.starterToBooster).toBeLessThan(l3.starterToBooster);
    expect(l3.starterToBooster).toBeLessThan(l4.starterToBooster);
    expect(l3.mainRunEstimate).toBe(4.2);
    expect(formatVehicleShortLabel(sprinterL3)).toBe('Sprinter L3');

    const t6Kr = findVehicleTemplate('vw-t6-kr')!;
    const t6Lr = findVehicleTemplate('vw-t6-lr')!;
    const krLengths = estimateVehicleCableLengths(t6Kr);
    const lrLengths = estimateVehicleCableLengths(t6Lr);
    expect(krLengths.starterToBooster).toBeLessThan(lrLengths.starterToBooster);
    expect(krLengths.solarToMppt).toBeLessThan(lrLengths.solarToMppt);
    expect(formatVehicleShortLabel(t6Kr)).toBe('T6/T6.1 KR');
    expect(formatVehicleShortLabel(t6Lr)).toBe('T6/T6.1 LR');
  });

  it('gruppiert Fahrzeugvorlagen nach Hersteller ohne Verlust', () => {
    const groups = groupVehicleTemplatesByBrand();
    expect(groups.map((g) => g.brand)).toEqual(['Fiat/PSA', 'Mercedes-Benz', 'Ford', 'VW']);
    const total = groups.reduce((sum, group) => sum + group.vehicles.length, 0);
    expect(total).toBe(vehicleTemplates.length);
  });

  it('erzeugt Auto-Wire-Seed-Kanten mit fahrzeugspezifischen Längen', () => {
    const sprinterL3 = findVehicleTemplate('sprinter-l3')!;
    const lengths = estimateVehicleCableLengths(sprinterL3);
    const seedEdges = buildVehicleSeedEdges(
      [
        { id: 'battery-1', type: 'battery', position: { x: 0, y: 0 }, data: { role: 'house' } },
        { id: 'shunt-1', type: 'shunt', position: { x: 0, y: 0 }, data: {} },
        { id: 'busbar-plus', type: 'busbar', position: { x: 0, y: 0 }, data: { role: 'positive' } },
        { id: 'busbar-minus', type: 'busbar', position: { x: 0, y: 0 }, data: { role: 'negative' } },
        { id: 'fusebox-1', type: 'fuse', position: { x: 0, y: 0 }, data: {} },
        { id: 'solar-1', type: 'solar', position: { x: 0, y: 0 }, data: {} },
        { id: 'mppt-1', type: 'mpptController', position: { x: 0, y: 0 }, data: {} },
        { id: 'starter-1', type: 'battery', position: { x: 0, y: 0 }, data: { role: 'starter' } },
        { id: 'dcdc-1', type: 'dcdcCharger', position: { x: 0, y: 0 }, data: {} },
        { id: 'inverter-1', type: 'inverter', position: { x: 0, y: 0 }, data: {} },
        { id: 'cons-kuehlschrank', type: 'consumer', position: { x: 0, y: 0 }, data: {} },
      ],
      sprinterL3
    );

    expect(seedEdges.every((edge) => edge.data?.autoWired === true)).toBe(true);
    expect(seedEdges.every((edge) => edge.data?.lengthIsAssumption === true)).toBe(true);
    expect(
      seedEdges.find((e) => e.source === 'starter-1' && e.target === 'dcdc-1' && e.sourceHandle === 'plus')
        ?.data?.length
    ).toBe(lengths.starterToBooster);
    expect(
      seedEdges.find((e) => e.source === 'solar-1' && e.target === 'mppt-1' && e.sourceHandle === 'plus')
        ?.data?.length
    ).toBe(lengths.solarToMppt);
    expect(
      seedEdges.find((e) => e.source === 'fusebox-1' && e.target === 'cons-kuehlschrank')?.data?.length
    ).toBe(lengths.consumerRun);
  });
});
