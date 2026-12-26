import { describe, expect, it } from 'vitest';
import {
  countPendingHandoffs,
  effectiveSolarHandoff,
  findUndersizedMpptControllers,
  isHeaterConsumerNode,
  readPersistedSchematicSolarWatts,
  sanitizeSizingHandoff,
  schematicSolarWattsOf,
  type SizingHandoffState,
} from './sizingHandoff';
import { PLANNER_STORAGE_KEY } from './storageKeys';

describe('lib/sizingHandoff', () => {
  describe('sanitizeSizingHandoff', () => {
    it('returns empty object for non-object inputs', () => {
      expect(sanitizeSizingHandoff(null)).toEqual({});
      expect(sanitizeSizingHandoff(undefined)).toEqual({});
      expect(sanitizeSizingHandoff('bad')).toEqual({});
      expect(sanitizeSizingHandoff([])).toEqual({});
    });

    it('keeps valid payloads for all seven calculators and strips invalid ones', () => {
      const valid: SizingHandoffState = {
        battery: {
          recommendedNominalAh: 200,
          chemistry: 'LiFePO4',
          systemVoltageV: 12,
          chargeCurrentA: 40,
          dailyEnergyWh: 1200,
          autonomyDays: 2,
          updatedAt: 1000,
        },
        solar: {
          recommendedPeakWatts: 300,
          panelWatts: 100,
          panelCount: 3,
          expectedChargeCurrentA: 16.7,
          winterDesign: false,
          updatedAt: 2000,
        },
        roofSolar: {
          totalWatts: 400,
          panelCount: 2,
          vehicleId: 'ducato-l2h2',
          updatedAt: 3000,
        },
        heater: {
          heaterId: 'autoterm-2d',
          heaterName: 'Autoterm Air 2D (Diesel)',
          heaterClassKw: 2,
          fuelType: 'Diesel',
          heatLoadW: 1650,
          electricWatts: 40,
          updatedAt: 4000,
        },
        inverter: {
          continuousWatts: 220,
          peakSurgeWatts: 700,
          dcInputAmps: 23,
          systemVoltageV: 12,
          updatedAt: 4500,
        },
        voltageDrop: {
          currentA: 10,
          lengthM: 5,
          crossSectionMm2: 2.5,
          dropV: 0.69,
          dropPercent: 5.75,
          recommendedCrossSectionMm2: 6,
          verdict: 'verstoss',
          updatedAt: 5000,
        },
        cable: {
          currentA: 12,
          lengthM: 4,
          crossSectionMm2: 4,
          fuseA: 20,
          maxFuseA: 25,
          voltageDropPercent: 2.3,
          criterion: 'voltageDrop',
          updatedAt: 6000,
        },
      };

      expect(sanitizeSizingHandoff(valid)).toEqual(valid);

      const malformed = {
        battery: { recommendedNominalAh: -10, chemistry: 'Unknown' },
        solar: { recommendedPeakWatts: 'abc' },
        roofSolar: { totalWatts: 0, panelCount: 1, updatedAt: 1 },
        heater: { heaterName: '', heaterClassKw: 2, fuelType: 'Nuclear' },
        inverter: {
          continuousWatts: 0,
          peakSurgeWatts: 700,
          dcInputAmps: 23,
          systemVoltageV: 12,
          updatedAt: 100,
        },
        voltageDrop: { currentA: 10, verdict: 'invalid' },
        cable: { currentA: 10, criterion: 'bogus' },
      };
      expect(sanitizeSizingHandoff(malformed)).toEqual({});
    });

    it('rejects non-positive, non-finite, and malformed inverter payloads', () => {
      const base = {
        continuousWatts: 1200,
        peakSurgeWatts: 2400,
        dcInputAmps: 125.5,
        systemVoltageV: 12,
        updatedAt: 1000,
      };
      expect(sanitizeSizingHandoff({ inverter: 'bad' })).toEqual({});
      expect(sanitizeSizingHandoff({ inverter: { ...base, continuousWatts: 0 } })).toEqual({});
      expect(sanitizeSizingHandoff({ inverter: { ...base, continuousWatts: -100 } })).toEqual({});
      expect(sanitizeSizingHandoff({ inverter: { ...base, continuousWatts: Number.NaN } })).toEqual({});
      expect(sanitizeSizingHandoff({ inverter: { ...base, peakSurgeWatts: 0 } })).toEqual({});
      expect(
        sanitizeSizingHandoff({ inverter: { ...base, peakSurgeWatts: Number.POSITIVE_INFINITY } })
      ).toEqual({});
      expect(sanitizeSizingHandoff({ inverter: { ...base, dcInputAmps: 0 } })).toEqual({});
      expect(sanitizeSizingHandoff({ inverter: { ...base, systemVoltageV: -12 } })).toEqual({});
      expect(sanitizeSizingHandoff({ inverter: { ...base, updatedAt: -1 } })).toEqual({});
    });

    it('allows null recommendedCrossSectionMm2 and null fuses', () => {
      const sanitized = sanitizeSizingHandoff({
        voltageDrop: {
          currentA: 200,
          lengthM: 20,
          crossSectionMm2: 70,
          dropV: 2,
          dropPercent: 16,
          recommendedCrossSectionMm2: null,
          verdict: 'kritisch',
          updatedAt: 100,
        },
        cable: {
          currentA: 5,
          lengthM: 2,
          crossSectionMm2: 1.5,
          fuseA: null,
          maxFuseA: null,
          voltageDropPercent: 1.1,
          criterion: 'standardMinimum',
          updatedAt: 200,
        },
      });
      expect(sanitized.voltageDrop?.recommendedCrossSectionMm2).toBeNull();
      expect(sanitized.cable?.fuseA).toBeNull();
    });
  });

  describe('countPendingHandoffs & effectiveSolarHandoff', () => {
    it('counts roofSolar and solar as one solar handoff slot', () => {
      expect(countPendingHandoffs(undefined)).toBe(0);
      expect(
        countPendingHandoffs({
          battery: {
            recommendedNominalAh: 150,
            chemistry: 'LiFePO4',
            systemVoltageV: 12,
            chargeCurrentA: 30,
            dailyEnergyWh: 900,
            autonomyDays: 2,
            updatedAt: 1,
          },
          solar: {
            recommendedPeakWatts: 200,
            panelWatts: 100,
            panelCount: 2,
            expectedChargeCurrentA: 11.1,
            winterDesign: false,
            updatedAt: 2,
          },
          roofSolar: { totalWatts: 400, panelCount: 2, updatedAt: 3 },
          heater: {
            heaterName: 'Autoterm Air 2D (Diesel)',
            heaterClassKw: 2,
            fuelType: 'Diesel',
            heatLoadW: 1500,
            electricWatts: 40,
            updatedAt: 4,
          },
          inverter: {
            continuousWatts: 220,
            peakSurgeWatts: 700,
            dcInputAmps: 23,
            systemVoltageV: 12,
            updatedAt: 5,
          },
        })
      ).toBe(4);
    });

    it('prefers newer solar source between roofSolar and solar, with legacy fallback', () => {
      expect(effectiveSolarHandoff({}, 0)).toBeNull();
      expect(effectiveSolarHandoff({}, 250)).toEqual({ watts: 250, source: 'legacyRoof' });
      expect(
        effectiveSolarHandoff({
          solar: {
            recommendedPeakWatts: 300,
            panelWatts: 100,
            panelCount: 3,
            expectedChargeCurrentA: 16,
            winterDesign: false,
            updatedAt: 100,
          },
          roofSolar: { totalWatts: 200, panelCount: 1, updatedAt: 200 },
        })
      ).toEqual({ watts: 200, source: 'roofSolar' });
      expect(
        effectiveSolarHandoff({
          solar: {
            recommendedPeakWatts: 300,
            panelWatts: 100,
            panelCount: 3,
            expectedChargeCurrentA: 16,
            winterDesign: false,
            updatedAt: 300,
          },
          roofSolar: { totalWatts: 200, panelCount: 1, updatedAt: 200 },
        })
      ).toEqual({ watts: 300, source: 'solar' });

      // Einzelquellen: nur roofSolar bzw. nur solar
      expect(
        effectiveSolarHandoff({
          roofSolar: { totalWatts: 220, panelCount: 2, updatedAt: 50 },
        })
      ).toEqual({ watts: 220, source: 'roofSolar' });
      expect(
        effectiveSolarHandoff({
          solar: {
            recommendedPeakWatts: 360,
            panelWatts: 180,
            panelCount: 2,
            expectedChargeCurrentA: 20,
            winterDesign: true,
            updatedAt: 50,
          },
        })
      ).toEqual({ watts: 360, source: 'solar' });

      // Zählt voltageDrop und cable mit
      expect(
        countPendingHandoffs({
          voltageDrop: {
            currentA: 10,
            lengthM: 4,
            crossSectionMm2: 4,
            dropV: 0.35,
            dropPercent: 2.7,
            recommendedCrossSectionMm2: 4,
            verdict: 'ziel',
            updatedAt: 10,
          },
          cable: {
            currentA: 10,
            lengthM: 4,
            crossSectionMm2: 4,
            fuseA: 15,
            maxFuseA: 25,
            voltageDropPercent: 2.7,
            criterion: 'voltageDrop',
            updatedAt: 11,
          },
        })
      ).toBe(2);
    });
  });

  describe('schematicSolarWattsOf, isHeaterConsumerNode & findUndersizedMpptControllers', () => {
    it('sums solar and roofSolar nodes and returns null when none exist', () => {
      expect(schematicSolarWattsOf([])).toBeNull();
      expect(
        schematicSolarWattsOf([
          { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 100 } },
          { id: 's2', type: 'roofSolar', position: { x: 0, y: 0 }, data: { watts: 150 } },
          { id: 's3', type: 'solar', position: { x: 0, y: 0 }, data: { watts: Number.NaN } },
          { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { capacity: 100 } },
        ])
      ).toBe(250);
    });

    it('detects heater consumer nodes by label including Autoterm and heiz', () => {
      expect(isHeaterConsumerNode({ type: 'consumer', data: { label: 'Standheizung' } })).toBe(true);
      expect(isHeaterConsumerNode({ type: 'consumer', data: { label: 'Diesel Heater 2kW' } })).toBe(true);
      expect(isHeaterConsumerNode({ type: 'consumer', data: { label: 'Autoterm Air 2D' } })).toBe(true);
      expect(isHeaterConsumerNode({ type: 'consumer', data: { label: 'Heizmatte' } })).toBe(true);
      expect(isHeaterConsumerNode({ type: 'consumer', data: { label: 'Kühlbox' } })).toBe(false);
      expect(isHeaterConsumerNode({ type: 'consumer', data: {} })).toBe(false);
      expect(isHeaterConsumerNode({ type: 'battery', data: { label: 'Standheizung' } })).toBe(false);
    });

    it('flags undersized single MPPT controllers and evaluates combined capacity across parallel MPPTs', () => {
      const singleSmall = [
        {
          id: 'mppt-small',
          type: 'mpptController',
          position: { x: 0, y: 0 },
          data: { label: 'MPPT 10A', amps: 10 },
        },
        {
          id: 'b1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { capacity: 100 },
        },
      ];
      expect(findUndersizedMpptControllers(singleSmall, 200, 12)).toEqual([
        {
          nodeId: 'mppt-small',
          label: 'MPPT 10A',
          ratedAmps: 10,
          requiredAmps: 16.7,
        },
      ]);

      const singleUnlabeled = [
        {
          id: 'mppt-unlabeled',
          type: 'mpptController',
          position: { x: 0, y: 0 },
          data: { label: '   ' },
        },
      ];
      expect(findUndersizedMpptControllers(singleUnlabeled, 200, 12)).toEqual([
        {
          nodeId: 'mppt-unlabeled',
          label: 'MPPT-Laderegler',
          ratedAmps: 0,
          requiredAmps: 16.7,
        },
      ]);

      // Zwei 30-A-MPPTs (60 A gesamt) reichen für 600 W bei 12 V (50 A benötigt)
      const dualAdequate = [
        {
          id: 'mppt-1',
          type: 'mpptController',
          position: { x: 0, y: 0 },
          data: { label: 'MPPT 1', amps: 30 },
        },
        {
          id: 'mppt-2',
          type: 'mpptController',
          position: { x: 0, y: 0 },
          data: { label: 'MPPT 2', amps: 30 },
        },
      ];
      expect(findUndersizedMpptControllers(dualAdequate, 600, 12)).toEqual([]);

      // Zwei 20-A-MPPTs (40 A gesamt) sind für 600 W bei 12 V (50 A benötigt) unterdimensioniert
      const dualUndersized = [
        {
          id: 'mppt-1',
          type: 'mpptController',
          position: { x: 0, y: 0 },
          data: { label: 'MPPT 1', amps: 20 },
        },
        {
          id: 'mppt-2',
          type: 'mpptController',
          position: { x: 0, y: 0 },
          data: { label: 'MPPT 2', amps: 20 },
        },
      ];
      expect(findUndersizedMpptControllers(dualUndersized, 600, 12)).toEqual([
        { nodeId: 'mppt-1', label: 'MPPT 1', ratedAmps: 20, requiredAmps: 25 },
        { nodeId: 'mppt-2', label: 'MPPT 2', ratedAmps: 20, requiredAmps: 25 },
      ]);

      expect(findUndersizedMpptControllers(singleSmall, 0, 12)).toEqual([]);
      expect(findUndersizedMpptControllers([], 600, 12)).toEqual([]);
    });

    it('reads persisted schematic solar watts safely from storage', () => {
      const fakeStorage = {
        getItem: (key: string) =>
          key === PLANNER_STORAGE_KEY
            ? JSON.stringify({
                state: {
                  nodes: [
                    { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 100 } },
                    { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { capacity: 100 } },
                  ],
                },
              })
            : null,
      };
      expect(readPersistedSchematicSolarWatts(fakeStorage)).toBe(100);
      expect(readPersistedSchematicSolarWatts({ getItem: () => '{bad json' })).toBeNull();
      expect(readPersistedSchematicSolarWatts({ getItem: () => '{}' })).toBeNull();
      expect(
        readPersistedSchematicSolarWatts({ getItem: () => JSON.stringify({ state: { nodes: 'bad' } }) })
      ).toBeNull();
      expect(readPersistedSchematicSolarWatts({ getItem: () => null })).toBeNull();
      expect(readPersistedSchematicSolarWatts(null)).toBeNull();
    });
  });
});
