import { describe, expect, it } from 'vitest';
import {
  checkHandoffVoltageCompatibility,
  compareSolarHandoffSources,
  countPendingHandoffs,
  countQueuedNonSolarHandoffs,
  effectiveSolarHandoff,
  findUndersizedMpptControllers,
  isHeaterConsumerNode,
  listQueuedNonSolarHandoffs,
  readPersistedSchematicSolarWatts,
  sanitizeSizingHandoff,
  schematicSolarWattsOf,
  type SizingHandoffState,
} from './sizingHandoff';
import {
  buildSizingHandoffPresetResetPatch,
  collectSizingHandoffDatasheetResets,
  effectiveCableCrossSectionHandoff,
  hasPresetMetadata,
  hasPrimarySizingChanged,
  listEligibleDcCableEdges,
  resolveEdgeFuseUpdate,
  resolveSizingHandoffForSchematic,
  resolveSolarHandoffTarget,
} from './sizingHandoffPlanner';
import { PRESET_MANAGED_KEYS_BY_TYPE } from './domain/hardwarePresetMetadata';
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

    it('validates optional regionId and month on solar handoff and strips invalid values', () => {
      const withRegionMonth = sanitizeSizingHandoff({
        solar: {
          recommendedPeakWatts: 400,
          panelWatts: 200,
          panelCount: 2,
          expectedChargeCurrentA: 24,
          winterDesign: true,
          regionId: 'scandinavia',
          month: 1,
          updatedAt: 2000,
        },
      });
      expect(withRegionMonth.solar).toEqual({
        recommendedPeakWatts: 400,
        panelWatts: 200,
        panelCount: 2,
        expectedChargeCurrentA: 24,
        winterDesign: true,
        regionId: 'scandinavia',
        month: 1,
        updatedAt: 2000,
      });

      const withInvalidRegionMonth = sanitizeSizingHandoff({
        solar: {
          recommendedPeakWatts: 400,
          panelWatts: 200,
          panelCount: 2,
          expectedChargeCurrentA: 24,
          winterDesign: false,
          regionId: 'atlantis',
          month: 13,
          updatedAt: 2000,
        },
      });
      expect(withInvalidRegionMonth.solar).toEqual({
        recommendedPeakWatts: 400,
        panelWatts: 200,
        panelCount: 2,
        expectedChargeCurrentA: 24,
        winterDesign: false,
        updatedAt: 2000,
      });
      expect(withInvalidRegionMonth.solar?.regionId).toBeUndefined();
      expect(withInvalidRegionMonth.solar?.month).toBeUndefined();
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

    it('sanitizes valid ladebooster payloads and rejects invalid ones', () => {
      const valid = {
        sizedCurrentA: 99,
        targetCurrentA: 79.2,
        deviceClass: '90-A-Klasse',
        totalAlternatorLoadA: 130,
        alternatorUtilizationPercent: 72.2,
        alternatorA: 180,
        batteryAh: 330,
        chemistry: 'lifepo4' as const,
        driveHours: 5,
        updatedAt: 1000,
      };
      const sanitized = sanitizeSizingHandoff({ ladebooster: valid });
      expect(sanitized.ladebooster).toEqual(valid);
      expect(countPendingHandoffs(sanitized)).toBe(1);
      expect(listQueuedNonSolarHandoffs(sanitized)).toEqual([
        { key: 'ladebooster', label: 'Ladebooster: 90-A-Klasse (99 A)' },
      ]);

      expect(sanitizeSizingHandoff({ ladebooster: 'bad' })).toEqual({});
      expect(sanitizeSizingHandoff({ ladebooster: { ...valid, sizedCurrentA: 0 } })).toEqual({});
      expect(sanitizeSizingHandoff({ ladebooster: { ...valid, deviceClass: '   ' } })).toEqual({});
      expect(sanitizeSizingHandoff({ ladebooster: { ...valid, chemistry: 'agm' } })).toEqual({});
      expect(sanitizeSizingHandoff({ ladebooster: { ...valid, totalAlternatorLoadA: -5 } })).toEqual({});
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

    it('validates positive finite systemVoltageV on cable and voltageDrop while accepting legacy payloads without it', () => {
      const legacy = sanitizeSizingHandoff({
        cable: {
          currentA: 30,
          lengthM: 6,
          crossSectionMm2: 10,
          fuseA: 32,
          maxFuseA: 32,
          voltageDropPercent: 1.5,
          criterion: 'ampacity',
          updatedAt: 100,
        },
        voltageDrop: {
          currentA: 30,
          lengthM: 6,
          crossSectionMm2: 10,
          dropV: 0.64,
          dropPercent: 1.34,
          recommendedCrossSectionMm2: 10,
          verdict: 'planungsgrenze',
          updatedAt: 200,
        },
      });
      expect(legacy.cable).toBeDefined();
      expect(legacy.cable?.systemVoltageV).toBeUndefined();
      expect(legacy.voltageDrop).toBeDefined();
      expect(legacy.voltageDrop?.systemVoltageV).toBeUndefined();

      const withVoltage = sanitizeSizingHandoff({
        cable: {
          currentA: 30,
          lengthM: 6,
          crossSectionMm2: 10,
          fuseA: 32,
          maxFuseA: 32,
          voltageDropPercent: 1.5,
          criterion: 'ampacity',
          systemVoltageV: 48,
          updatedAt: 100,
        },
        voltageDrop: {
          currentA: 30,
          lengthM: 6,
          crossSectionMm2: 10,
          dropV: 0.64,
          dropPercent: 1.34,
          recommendedCrossSectionMm2: 10,
          verdict: 'planungsgrenze',
          systemVoltageV: 24,
          updatedAt: 200,
        },
      });
      expect(withVoltage.cable?.systemVoltageV).toBe(48);
      expect(withVoltage.voltageDrop?.systemVoltageV).toBe(24);

      expect(
        sanitizeSizingHandoff({
          cable: {
            currentA: 30,
            lengthM: 6,
            crossSectionMm2: 10,
            fuseA: 32,
            maxFuseA: 32,
            voltageDropPercent: 1.5,
            criterion: 'ampacity',
            systemVoltageV: -48,
            updatedAt: 100,
          },
          voltageDrop: {
            currentA: 30,
            lengthM: 6,
            crossSectionMm2: 10,
            dropV: 0.64,
            dropPercent: 1.34,
            recommendedCrossSectionMm2: 10,
            verdict: 'planungsgrenze',
            systemVoltageV: 0,
            updatedAt: 200,
          },
        })
      ).toEqual({});
    });

    it('preserves valid heater.supportedVoltages and strips invalid voltage arrays without dropping legacy heaters', () => {
      const withVoltages = sanitizeSizingHandoff({
        heater: {
          heaterId: 'autoterm-4d',
          heaterName: 'Autoterm Air 4D (Diesel)',
          heaterClassKw: 4,
          fuelType: 'Diesel',
          heatLoadW: 3200,
          electricWatts: 65,
          supportedVoltages: [12, 24],
          updatedAt: 100,
        },
      });
      expect(withVoltages.heater?.supportedVoltages).toEqual([12, 24]);

      const invalidVoltages = sanitizeSizingHandoff({
        heater: {
          heaterName: 'Truma Combi 4 (Gas)',
          heaterClassKw: 4,
          fuelType: 'Gas',
          heatLoadW: 3000,
          electricWatts: 55,
          supportedVoltages: [-12, 'bad'],
          updatedAt: 200,
        },
      });
      expect(invalidVoltages.heater?.electricWatts).toBe(55);
      expect(invalidVoltages.heater?.supportedVoltages).toBeUndefined();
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
          roofSolar: { totalWatts: 200, panelCount: 1, vehicleId: 'ducato-l2h2', updatedAt: 200 },
        })
      ).toEqual({ watts: 200, source: 'roofSolar', vehicleId: 'ducato-l2h2' });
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
          roofSolar: { totalWatts: 200, panelCount: 1, vehicleId: 'ducato-l2h2', updatedAt: 200 },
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

      // Explizite Quellenwahl (preferredSource) und Vergleich beider Quellen
      const bothDifferent: SizingHandoffState = {
        solar: {
          recommendedPeakWatts: 600,
          panelWatts: 200,
          panelCount: 3,
          expectedChargeCurrentA: 36,
          winterDesign: false,
          updatedAt: 100,
        },
        roofSolar: { totalWatts: 400, panelCount: 2, vehicleId: 'vw-t6-kr', updatedAt: 200 },
      };
      expect(compareSolarHandoffSources(bothDifferent)).toEqual({
        roofWatts: 400,
        calculatorWatts: 600,
        defaultSource: 'roofSolar',
        differs: true,
      });
      expect(effectiveSolarHandoff(bothDifferent, 0, 'solar')).toEqual({ watts: 600, source: 'solar' });
      expect(effectiveSolarHandoff(bothDifferent, 0, 'roofSolar')).toEqual({
        watts: 400,
        source: 'roofSolar',
        vehicleId: 'vw-t6-kr',
      });
      expect(
        compareSolarHandoffSources({
          solar: { ...bothDifferent.solar!, recommendedPeakWatts: 400 },
          roofSolar: bothDifferent.roofSolar,
        })
      ).toEqual({
        roofWatts: 400,
        calculatorWatts: 400,
        defaultSource: 'roofSolar',
        differs: false,
      });
      expect(compareSolarHandoffSources({ solar: bothDifferent.solar })).toBeNull();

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

    it('lists and counts all non-solar queued handoffs including inverter', () => {
      expect(listQueuedNonSolarHandoffs(undefined)).toEqual([]);
      expect(countQueuedNonSolarHandoffs(undefined)).toBe(0);

      const state: SizingHandoffState = {
        battery: {
          recommendedNominalAh: 200,
          chemistry: 'LiFePO4',
          systemVoltageV: 12,
          chargeCurrentA: 40,
          dailyEnergyWh: 1200,
          autonomyDays: 2,
          updatedAt: 1,
        },
        inverter: {
          continuousWatts: 1500,
          peakSurgeWatts: 3000,
          dcInputAmps: 150,
          systemVoltageV: 24,
          updatedAt: 2,
        },
        roofSolar: { totalWatts: 400, panelCount: 2, updatedAt: 3 },
        heater: {
          heaterName: 'Autoterm Air 4D (Diesel)',
          heaterClassKw: 4,
          fuelType: 'Diesel',
          heatLoadW: 3200,
          electricWatts: 65,
          updatedAt: 4,
        },
        cable: {
          currentA: 40,
          lengthM: 3,
          crossSectionMm2: 16,
          fuseA: 50,
          maxFuseA: 60,
          voltageDropPercent: 1.5,
          criterion: 'voltageDrop',
          updatedAt: 5,
        },
        voltageDrop: {
          currentA: 15,
          lengthM: 4,
          crossSectionMm2: 6,
          dropV: 0.3,
          dropPercent: 2.5,
          recommendedCrossSectionMm2: 6,
          verdict: 'ziel',
          updatedAt: 6,
        },
      };

      const items = listQueuedNonSolarHandoffs(state);
      expect(items.map((i) => i.key)).toEqual(['battery', 'inverter', 'heater', 'cable', 'voltageDrop']);
      expect(items[1]?.label).toBe('Wechselrichter: 1500 W (24 V)');
      expect(countQueuedNonSolarHandoffs(state)).toBe(5);
    });
  });

  describe('checkHandoffVoltageCompatibility', () => {
    it('reports compatible on an empty schematic even for 24 V handoffs', () => {
      const check = checkHandoffVoltageCompatibility(
        {
          battery: {
            recommendedNominalAh: 200,
            chemistry: 'LiFePO4',
            systemVoltageV: 24,
            chargeCurrentA: 40,
            dailyEnergyWh: 2400,
            autonomyDays: 2,
            updatedAt: 1,
          },
        },
        null
      );
      expect(check.compatible).toBe(true);
      expect(check.hasExistingSchematicVoltage).toBe(false);
    });

    it('treats 12.8 V LiFePO4 schematic as compatible with 12 V handoffs', () => {
      const check = checkHandoffVoltageCompatibility(
        {
          battery: {
            recommendedNominalAh: 200,
            chemistry: 'LiFePO4',
            systemVoltageV: 12,
            chargeCurrentA: 40,
            dailyEnergyWh: 1200,
            autonomyDays: 2,
            updatedAt: 1,
          },
          inverter: {
            continuousWatts: 1000,
            peakSurgeWatts: 2000,
            dcInputAmps: 100,
            systemVoltageV: 12,
            updatedAt: 2,
          },
        },
        12.8
      );
      expect(check.compatible).toBe(true);
      expect(check.conflicts).toEqual([]);
      expect(check.targetVoltageV).toBeNull();
    });

    it('flags voltage conflicts for 24 V battery and inverter handoffs on a 12 V schematic', () => {
      const check = checkHandoffVoltageCompatibility(
        {
          battery: {
            recommendedNominalAh: 200,
            chemistry: 'LiFePO4',
            systemVoltageV: 24,
            chargeCurrentA: 40,
            dailyEnergyWh: 2400,
            autonomyDays: 2,
            updatedAt: 1,
          },
          inverter: {
            continuousWatts: 2000,
            peakSurgeWatts: 4000,
            dcInputAmps: 95,
            systemVoltageV: 24,
            updatedAt: 2,
          },
        },
        12.8
      );
      expect(check.compatible).toBe(false);
      expect(check.targetVoltageV).toBe(24);
      expect(check.conflicts.map((c) => c.source)).toEqual(['battery', 'inverter']);
    });

    it('falls back to numeric comparison for unknown voltage classes', () => {
      const check = checkHandoffVoltageCompatibility(
        {
          inverter: {
            continuousWatts: 1000,
            peakSurgeWatts: 2000,
            dcInputAmps: 10,
            systemVoltageV: 96,
            updatedAt: 1,
          },
        },
        12.8
      );
      expect(check.compatible).toBe(false);
      expect(check.conflicts[0]?.voltageClass).toBe('unknown');
    });

    it('flags voltage conflicts for 48 V cable and voltageDrop handoffs on a 12.8 V schematic', () => {
      const cableCheck = checkHandoffVoltageCompatibility(
        {
          cable: {
            currentA: 30,
            lengthM: 6,
            crossSectionMm2: 10,
            fuseA: 32,
            maxFuseA: 32,
            voltageDropPercent: 1.34,
            criterion: 'ampacity',
            systemVoltageV: 48,
            updatedAt: 100,
          },
        },
        12.8
      );
      expect(cableCheck.compatible).toBe(false);
      expect(cableCheck.targetVoltageV).toBe(48);
      expect(cableCheck.conflicts).toEqual([{ source: 'cable', systemVoltageV: 48, voltageClass: '48V' }]);

      const dropCheck = checkHandoffVoltageCompatibility(
        {
          voltageDrop: {
            currentA: 30,
            lengthM: 6,
            crossSectionMm2: 10,
            dropV: 0.64,
            dropPercent: 1.34,
            recommendedCrossSectionMm2: 10,
            verdict: 'planungsgrenze',
            systemVoltageV: 48,
            updatedAt: 200,
          },
        },
        12.8
      );
      expect(dropCheck.compatible).toBe(false);
      expect(dropCheck.targetVoltageV).toBe(48);
      expect(dropCheck.conflicts).toEqual([
        { source: 'voltageDrop', systemVoltageV: 48, voltageClass: '48V' },
      ]);
    });

    it('accepts ladebooster handoffs on empty and 12.8 V schematics and flags conflicts on 24 V and 48 V schematics', () => {
      const ladeboosterHandoff: SizingHandoffState = {
        ladebooster: {
          sizedCurrentA: 60,
          targetCurrentA: 55,
          deviceClass: '60–70-A-Klasse',
          totalAlternatorLoadA: 100,
          alternatorUtilizationPercent: 55.6,
          alternatorA: 180,
          batteryAh: 200,
          chemistry: 'lifepo4',
          driveHours: 4,
          updatedAt: 300,
        },
      };

      const emptyCheck = checkHandoffVoltageCompatibility(ladeboosterHandoff, null);
      expect(emptyCheck.compatible).toBe(true);
      expect(emptyCheck.hasExistingSchematicVoltage).toBe(false);
      expect(emptyCheck.conflicts).toEqual([]);
      expect(emptyCheck.targetVoltageV).toBeNull();

      const twelveVoltCheck = checkHandoffVoltageCompatibility(ladeboosterHandoff, 12.8);
      expect(twelveVoltCheck.compatible).toBe(true);
      expect(twelveVoltCheck.conflicts).toEqual([]);
      expect(twelveVoltCheck.targetVoltageV).toBeNull();

      const twentyFourVoltCheck = checkHandoffVoltageCompatibility(ladeboosterHandoff, 24);
      expect(twentyFourVoltCheck.compatible).toBe(false);
      expect(twentyFourVoltCheck.targetVoltageV).toBe(12);
      expect(twentyFourVoltCheck.conflicts).toEqual([
        { source: 'ladebooster', systemVoltageV: 12, voltageClass: '12V' },
      ]);

      const fortyEightVoltCheck = checkHandoffVoltageCompatibility(ladeboosterHandoff, 48);
      expect(fortyEightVoltCheck.compatible).toBe(false);
      expect(fortyEightVoltCheck.targetVoltageV).toBe(12);
      expect(fortyEightVoltCheck.conflicts).toEqual([
        { source: 'ladebooster', systemVoltageV: 12, voltageClass: '12V' },
      ]);
    });
  });

  describe('resolveSizingHandoffForSchematic & resolveEdgeFuseUpdate', () => {
    it('scales cross-voltage battery Ah to preserve nominal Wh rounded to 5 Ah steps under keep-schematic', () => {
      const resolved48To12 = resolveSizingHandoffForSchematic(
        {
          battery: {
            recommendedNominalAh: 112,
            chemistry: 'LiFePO4',
            systemVoltageV: 48,
            chargeCurrentA: 30,
            dailyEnergyWh: 2688,
            autonomyDays: 2,
            updatedAt: 100,
          },
        },
        12.8,
        'keep-schematic'
      );
      expect(resolved48To12.battery?.converted).toBe(true);
      expect(resolved48To12.battery?.effectiveNominalAh).toBe(420);
      expect((resolved48To12.battery?.effectiveNominalAh ?? 0) * 12.8).toBeCloseTo(112 * 48, 5);

      const resolved12To48 = resolveSizingHandoffForSchematic(
        {
          battery: {
            recommendedNominalAh: 445,
            chemistry: 'LiFePO4',
            systemVoltageV: 12,
            chargeCurrentA: 80,
            dailyEnergyWh: 2670,
            autonomyDays: 2,
            updatedAt: 100,
          },
        },
        51.2,
        'keep-schematic'
      );
      expect(resolved12To48.battery?.converted).toBe(true);
      expect(resolved12To48.battery?.effectiveNominalAh).toBe(105);

      const resolvedApply = resolveSizingHandoffForSchematic(
        {
          battery: {
            recommendedNominalAh: 112,
            chemistry: 'LiFePO4',
            systemVoltageV: 48,
            chargeCurrentA: 30,
            dailyEnergyWh: 2688,
            autonomyDays: 2,
            updatedAt: 100,
          },
        },
        12.8,
        'apply-handoff'
      );
      expect(resolvedApply.battery?.converted).toBe(false);
      expect(resolvedApply.battery?.effectiveNominalAh).toBe(112);
    });

    it('recomputes conflicting cable sizing for kept schematic voltage and flags exceedsStandardRange', () => {
      const recomputed = resolveSizingHandoffForSchematic(
        {
          cable: {
            currentA: 30,
            lengthM: 6,
            crossSectionMm2: 10,
            fuseA: 32,
            maxFuseA: 32,
            voltageDropPercent: 1.34,
            criterion: 'ampacity',
            systemVoltageV: 48,
            updatedAt: 100,
          },
        },
        12.8,
        'keep-schematic'
      );
      expect(recomputed.cable?.recomputed).toBe(true);
      expect(recomputed.cable?.exceedsStandardRange).toBe(false);
      expect(recomputed.cable?.crossSectionMm2).toBe(25);
      expect(recomputed.cable?.fuseA).not.toBeNull();
      expect(recomputed.cable?.maxFuseA).not.toBeNull();
      expect(recomputed.cable?.fuseA ?? Infinity).toBeLessThanOrEqual(recomputed.cable?.maxFuseA ?? 0);

      const exceeds = resolveSizingHandoffForSchematic(
        {
          cable: {
            currentA: 150,
            lengthM: 15,
            crossSectionMm2: 95,
            fuseA: 150,
            maxFuseA: 150,
            voltageDropPercent: 1.5,
            criterion: 'ampacity',
            systemVoltageV: 48,
            updatedAt: 100,
          },
        },
        12.8,
        'keep-schematic'
      );
      expect(exceeds.cable?.recomputed).toBe(true);
      expect(exceeds.cable?.exceedsStandardRange).toBe(true);
    });

    it('marks voltageDrop handoff with null recommendedCrossSectionMm2 as exceedsStandardRange without falling back to input gauge', () => {
      const resolved = resolveSizingHandoffForSchematic(
        {
          voltageDrop: {
            currentA: 200,
            lengthM: 10,
            crossSectionMm2: 2.5,
            dropV: 28.57,
            dropPercent: 238.1,
            recommendedCrossSectionMm2: null,
            verdict: 'kritisch',
            systemVoltageV: 12,
            updatedAt: 100,
          },
        },
        12.8
      );

      expect(resolved.cable).not.toBeNull();
      expect(resolved.cable?.source).toBe('voltageDrop');
      expect(resolved.cable?.crossSectionMm2).toBeNull();
      expect(resolved.cable?.sourceCrossSectionMm2).toBeNull();
      expect(resolved.cable?.fuseA).toBeNull();
      expect(resolved.cable?.maxFuseA).toBeNull();
      expect(resolved.cable?.exceedsStandardRange).toBe(true);
      expect(resolved.cable?.requiredCrossSectionMm2).toBeGreaterThan(185);
    });

    it('returns valid recomputed sizing when a 12 V out-of-range handoff fits standard range at 24 V or 48 V under keep-schematic', () => {
      const outOfRange12V = {
        voltageDrop: {
          currentA: 200,
          lengthM: 6,
          crossSectionMm2: 185,
          dropV: 0.23,
          dropPercent: 1.9,
          recommendedCrossSectionMm2: null,
          verdict: 'kritisch' as const,
          systemVoltageV: 12,
          updatedAt: 100,
        },
      };

      const resolved24VKeep = resolveSizingHandoffForSchematic(outOfRange12V, 24, 'keep-schematic');
      expect(resolved24VKeep.cable).not.toBeNull();
      expect(resolved24VKeep.cable?.source).toBe('voltageDrop');
      expect(resolved24VKeep.cable?.sourceCrossSectionMm2).toBeNull();
      expect(resolved24VKeep.cable?.sourceVoltageV).toBe(12);
      expect(resolved24VKeep.cable?.effectiveVoltageV).toBe(24);
      expect(resolved24VKeep.cable?.recomputed).toBe(true);
      expect(resolved24VKeep.cable?.exceedsStandardRange).toBe(false);
      expect(resolved24VKeep.cable?.crossSectionMm2).toBe(185);
      expect(resolved24VKeep.cable?.fuseA).toBe(200);
      expect(resolved24VKeep.cable?.maxFuseA).not.toBeNull();
      expect(resolved24VKeep.cable?.fuseA ?? Infinity).toBeLessThanOrEqual(
        resolved24VKeep.cable?.maxFuseA ?? 0
      );
      expect(resolved24VKeep.cable?.requiredCrossSectionMm2).toBeLessThanOrEqual(185);

      const resolved48VKeep = resolveSizingHandoffForSchematic(outOfRange12V, 48, 'keep-schematic');
      expect(resolved48VKeep.cable).not.toBeNull();
      expect(resolved48VKeep.cable?.source).toBe('voltageDrop');
      expect(resolved48VKeep.cable?.sourceCrossSectionMm2).toBeNull();
      expect(resolved48VKeep.cable?.sourceVoltageV).toBe(12);
      expect(resolved48VKeep.cable?.effectiveVoltageV).toBe(48);
      expect(resolved48VKeep.cable?.recomputed).toBe(true);
      expect(resolved48VKeep.cable?.exceedsStandardRange).toBe(false);
      expect(resolved48VKeep.cable?.crossSectionMm2).not.toBeNull();
      expect(resolved48VKeep.cable?.crossSectionMm2 ?? Infinity).toBeLessThanOrEqual(185);
      expect(resolved48VKeep.cable?.fuseA).not.toBeNull();
      expect(resolved48VKeep.cable?.maxFuseA).not.toBeNull();
      expect(resolved48VKeep.cable?.fuseA ?? Infinity).toBeLessThanOrEqual(
        resolved48VKeep.cable?.maxFuseA ?? 0
      );

      const resolved24VApply = resolveSizingHandoffForSchematic(outOfRange12V, 24, 'apply-handoff');
      expect(resolved24VApply.cable).not.toBeNull();
      expect(resolved24VApply.cable?.sourceCrossSectionMm2).toBeNull();
      expect(resolved24VApply.cable?.crossSectionMm2).toBeNull();
      expect(resolved24VApply.cable?.fuseA).toBeNull();
      expect(resolved24VApply.cable?.maxFuseA).toBeNull();
      expect(resolved24VApply.cable?.effectiveVoltageV).toBe(12);
      expect(resolved24VApply.cable?.recomputed).toBe(false);
      expect(resolved24VApply.cable?.exceedsStandardRange).toBe(true);

      const resolved48VApply = resolveSizingHandoffForSchematic(outOfRange12V, 48, 'apply-handoff');
      expect(resolved48VApply.cable).not.toBeNull();
      expect(resolved48VApply.cable?.crossSectionMm2).toBeNull();
      expect(resolved48VApply.cable?.fuseA).toBeNull();
      expect(resolved48VApply.cable?.maxFuseA).toBeNull();
      expect(resolved48VApply.cable?.effectiveVoltageV).toBe(12);
      expect(resolved48VApply.cable?.recomputed).toBe(false);
      expect(resolved48VApply.cable?.exceedsStandardRange).toBe(true);

      const outOfRange12VLong = {
        voltageDrop: {
          currentA: 200,
          lengthM: 10,
          crossSectionMm2: 185,
          dropV: 0.37,
          dropPercent: 3.1,
          recommendedCrossSectionMm2: null,
          verdict: 'kritisch' as const,
          systemVoltageV: 12,
          updatedAt: 100,
        },
      };
      const resolvedLong24VKeep = resolveSizingHandoffForSchematic(outOfRange12VLong, 24, 'keep-schematic');
      expect(resolvedLong24VKeep.cable?.exceedsStandardRange).toBe(false);
      expect(resolvedLong24VKeep.cable?.crossSectionMm2).toBe(185);
      expect(resolvedLong24VKeep.cable?.fuseA).toBe(200);
      expect(resolvedLong24VKeep.cable?.recomputed).toBe(true);
      expect(resolvedLong24VKeep.cable?.sourceCrossSectionMm2).toBeNull();

      const resolvedLong24VApply = resolveSizingHandoffForSchematic(outOfRange12VLong, 24, 'apply-handoff');
      expect(resolvedLong24VApply.cable?.exceedsStandardRange).toBe(true);
      expect(resolvedLong24VApply.cable?.crossSectionMm2).toBeNull();
      expect(resolvedLong24VApply.cable?.recomputed).toBe(false);
      expect(resolvedLong24VApply.cable?.requiredCrossSectionMm2).toBeGreaterThan(185);
    });

    it('keeps exceedsStandardRange when out-of-range handoff still exceeds 185 mm² at higher voltage or has invalid inputs', () => {
      const stillExceedsAt24V = resolveSizingHandoffForSchematic(
        {
          voltageDrop: {
            currentA: 200,
            lengthM: 20,
            crossSectionMm2: 185,
            dropV: 0.77,
            dropPercent: 6.4,
            recommendedCrossSectionMm2: null,
            verdict: 'kritisch',
            systemVoltageV: 12,
            updatedAt: 100,
          },
        },
        24,
        'keep-schematic'
      );
      expect(stillExceedsAt24V.cable).not.toBeNull();
      expect(stillExceedsAt24V.cable?.recomputed).toBe(true);
      expect(stillExceedsAt24V.cable?.effectiveVoltageV).toBe(24);
      expect(stillExceedsAt24V.cable?.exceedsStandardRange).toBe(true);
      expect(stillExceedsAt24V.cable?.crossSectionMm2).toBeNull();
      expect(stillExceedsAt24V.cable?.fuseA).toBeNull();
      expect(stillExceedsAt24V.cable?.maxFuseA).toBeNull();
      expect(stillExceedsAt24V.cable?.requiredCrossSectionMm2).toBeGreaterThan(185);

      const stillExceedsAt48V = resolveSizingHandoffForSchematic(
        {
          voltageDrop: {
            currentA: 250,
            lengthM: 6,
            crossSectionMm2: 185,
            dropV: 0.29,
            dropPercent: 2.4,
            recommendedCrossSectionMm2: null,
            verdict: 'kritisch',
            systemVoltageV: 12,
            updatedAt: 100,
          },
        },
        48,
        'keep-schematic'
      );
      expect(stillExceedsAt48V.cable?.recomputed).toBe(true);
      expect(stillExceedsAt48V.cable?.exceedsStandardRange).toBe(true);
      expect(stillExceedsAt48V.cable?.crossSectionMm2).toBeNull();
      expect(stillExceedsAt48V.cable?.fuseA).toBeNull();
      expect(stillExceedsAt48V.cable?.maxFuseA).toBeNull();
      expect(stillExceedsAt48V.cable?.requiredCrossSectionMm2).toBeGreaterThan(185);

      const invalidInputs = resolveSizingHandoffForSchematic(
        {
          voltageDrop: {
            currentA: Number.NaN,
            lengthM: -5,
            crossSectionMm2: 10,
            dropV: 0,
            dropPercent: 0,
            recommendedCrossSectionMm2: null,
            verdict: 'kritisch',
            systemVoltageV: 12,
            updatedAt: 100,
          },
        },
        24,
        'keep-schematic'
      );
      expect(invalidInputs.cable?.recomputed).toBe(true);
      expect(invalidInputs.cable?.exceedsStandardRange).toBe(true);
      expect(invalidInputs.cable?.crossSectionMm2).toBeNull();
      expect(invalidInputs.cable?.fuseA).toBeNull();
      expect(invalidInputs.cable?.maxFuseA).toBeNull();
      expect(invalidInputs.cable?.requiredCrossSectionMm2).toBeUndefined();
    });

    it('clamps oversized existing edge fuseSize to calculateMaxFuse when shrinking wire gauge', () => {
      const clamped = resolveEdgeFuseUpdate(40, {
        crossSectionMm2: 10,
        fuseA: null,
        maxFuseA: 32,
      });
      expect(clamped).toEqual({
        previousFuseSize: 40,
        nextFuseSize: 32,
        maxSafeFuseA: 32,
        changed: true,
        clamped: true,
      });

      const kept = resolveEdgeFuseUpdate(20, {
        crossSectionMm2: 10,
        fuseA: null,
        maxFuseA: 32,
      });
      expect(kept).toEqual({
        previousFuseSize: 20,
        nextFuseSize: 20,
        maxSafeFuseA: 32,
        changed: false,
        clamped: false,
      });
    });
  });

  describe('effectiveCableCrossSectionHandoff & listEligibleDcCableEdges', () => {
    it('resolves cable vs voltageDrop cross-sections by recency and recommendation', () => {
      expect(effectiveCableCrossSectionHandoff(undefined)).toBeNull();
      expect(
        effectiveCableCrossSectionHandoff({
          voltageDrop: {
            currentA: 10,
            lengthM: 5,
            crossSectionMm2: 2.5,
            dropV: 0.7,
            dropPercent: 5.8,
            recommendedCrossSectionMm2: 6,
            verdict: 'verstoss',
            updatedAt: 200,
          },
        })
      ).toMatchObject({ source: 'voltageDrop', crossSectionMm2: 6 });

      expect(
        effectiveCableCrossSectionHandoff({
          voltageDrop: {
            currentA: 200,
            lengthM: 10,
            crossSectionMm2: 2.5,
            dropV: 28.57,
            dropPercent: 238.1,
            recommendedCrossSectionMm2: null,
            verdict: 'kritisch',
            updatedAt: 300,
          },
          cable: {
            currentA: 40,
            lengthM: 3,
            crossSectionMm2: 16,
            fuseA: 50,
            maxFuseA: 60,
            voltageDropPercent: 1.5,
            criterion: 'voltageDrop',
            updatedAt: 200,
          },
        })
      ).toMatchObject({ source: 'voltageDrop', crossSectionMm2: null, exceedsStandardRange: true });

      expect(
        effectiveCableCrossSectionHandoff({
          voltageDrop: {
            currentA: 10,
            lengthM: 5,
            crossSectionMm2: 2.5,
            dropV: 0.7,
            dropPercent: 5.8,
            recommendedCrossSectionMm2: 6,
            verdict: 'verstoss',
            updatedAt: 100,
          },
          cable: {
            currentA: 40,
            lengthM: 3,
            crossSectionMm2: 16,
            fuseA: 50,
            maxFuseA: 60,
            voltageDropPercent: 1.5,
            criterion: 'voltageDrop',
            updatedAt: 200,
          },
        })
      ).toMatchObject({ source: 'cable', crossSectionMm2: 16, fuseA: 50 });
    });

    it('filters only DC_12V edges and formats readable labels with selection state', () => {
      const nodes = [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { designator: 'G1.2', label: 'Akku' },
        },
        { id: 'bus-1', type: 'busbar', position: { x: 100, y: 0 }, data: { label: 'Plus Busbar' } },
        { id: 'inv-1', type: 'inverter', position: { x: 200, y: 0 }, data: {} },
        { id: 'ac-1', type: 'consumer230v', position: { x: 300, y: 0 }, data: { designator: 'E2' } },
        { id: 'sol-1', type: 'solar', position: { x: 0, y: 100 }, data: { designator: 'G3' } },
        { id: 'mppt-1', type: 'mpptController', position: { x: 100, y: 100 }, data: { designator: 'G4' } },
      ];
      const edges = [
        {
          id: 'e-dc-1',
          source: 'bat-1',
          target: 'bus-1',
          selected: true,
          data: { edgeDomain: 'DC_12V' as const, crossSection: 10 },
        },
        { id: 'e-dc-2', source: 'bus-1', target: 'inv-1', data: {} },
        {
          id: 'e-ac',
          source: 'inv-1',
          target: 'ac-1',
          data: { edgeDomain: 'AC_230V' as const, crossSection: 1.5 },
        },
        {
          id: 'e-sol',
          source: 'sol-1',
          target: 'mppt-1',
          data: { edgeDomain: 'Solar' as const, crossSection: 6 },
        },
      ];

      const eligible = listEligibleDcCableEdges(edges, nodes);
      expect(eligible).toEqual([
        { id: 'e-dc-1', label: 'G1.2 → Plus Busbar (10 mm²)', currentCrossSectionMm2: 10, selected: true },
        { id: 'e-dc-2', label: 'Plus Busbar → inv-1', currentCrossSectionMm2: null, selected: false },
      ]);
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

  describe('resolveSolarHandoffTarget', () => {
    it('clears stale preset datasheet fields when wattage changes on a solar node', () => {
      const presetNode = {
        id: 'sol-preset',
        type: 'solar',
        position: { x: 0, y: 0 },
        data: {
          label: 'Victron BlueSolar 115W Mono',
          presetId: 'victron-bluesolar-115w-mono',
          manufacturer: 'Victron Energy',
          model: 'BlueSolar 115W Mono',
          watts: 115,
          vmp: 19.0,
          amps: 6.04,
          voc: 23.32,
          isc: 6.61,
          tempCoefficient: -0.0035,
        },
      };

      const resolved = resolveSolarHandoffTarget([presetNode], 400, 'Victron BlueSolar 115W Mono');
      expect(resolved.targetNode?.id).toBe('sol-preset');
      expect(resolved.wattsChanged).toBe(true);
      expect(resolved.willClearDatasheetFields).toBe(true);
      expect(resolved.vmp).toBe(19.0);
      expect(resolved.amps).toBe(21.1);
      expect(resolved.dataPatch).toEqual({
        watts: 400,
        vmp: 19.0,
        voltage: undefined,
        amps: 21.1,
        isc: undefined,
        voc: undefined,
        tempCoefficient: undefined,
        presetId: undefined,
        manufacturer: undefined,
        model: undefined,
        label: 'Solarmodul',
      });
      expect('manufacturer' in resolved.dataPatch).toBe(true);
      expect('model' in resolved.dataPatch).toBe(true);
    });

    it('keeps existing datasheet fields and amps intact on idempotent same-wattage re-apply', () => {
      const presetNode = {
        id: 'sol-preset',
        type: 'solar',
        position: { x: 0, y: 0 },
        data: {
          presetId: 'victron-bluesolar-115w-mono',
          manufacturer: 'Victron Energy',
          model: 'BlueSolar 115W Mono',
          watts: 115,
          vmp: 19.0,
          amps: 6.04,
          voc: 23.32,
          isc: 6.61,
          tempCoefficient: -0.0035,
        },
      };

      const resolved = resolveSolarHandoffTarget([presetNode], 115, 'Victron BlueSolar 115W Mono');
      expect(resolved.targetNode?.id).toBe('sol-preset');
      expect(resolved.wattsChanged).toBe(false);
      expect(resolved.willClearDatasheetFields).toBe(false);
      expect(resolved.amps).toBe(6.04);
      expect('isc' in resolved.dataPatch).toBe(false);
      expect('voc' in resolved.dataPatch).toBe(false);
      expect('tempCoefficient' in resolved.dataPatch).toBe(false);
      expect('presetId' in resolved.dataPatch).toBe(false);
      expect('manufacturer' in resolved.dataPatch).toBe(false);
      expect('model' in resolved.dataPatch).toBe(false);
    });

    it('resolves roofSolar when no solar node exists and does not flag datasheet reset without datasheet fields', () => {
      const roofNode = {
        id: 'roof-sol-1',
        type: 'roofSolar',
        position: { x: 0, y: 0 },
        data: { watts: 200, vmp: 18, amps: 11.1 },
      };

      const resolved = resolveSolarHandoffTarget([roofNode], 400);
      expect(resolved.targetNode?.id).toBe('roof-sol-1');
      expect(resolved.wattsChanged).toBe(true);
      expect(resolved.willClearDatasheetFields).toBe(false);
      expect(resolved.dataPatch.isc).toBeUndefined();
      expect('isc' in resolved.dataPatch).toBe(true);
      expect('manufacturer' in resolved.dataPatch).toBe(true);
      expect('model' in resolved.dataPatch).toBe(true);

      const emptyResolved = resolveSolarHandoffTarget([], 300);
      expect(emptyResolved.targetNode).toBeNull();
      expect(emptyResolved.vmp).toBe(18);
      expect(emptyResolved.amps).toBe(16.7);
      expect(emptyResolved.willClearDatasheetFields).toBe(false);
    });
  });

  describe('preset datasheet reset helpers', () => {
    it('detects preset metadata and primary sizing changes with voltage-class equivalence', () => {
      expect(hasPresetMetadata(undefined)).toBe(false);
      expect(hasPresetMetadata({ capacity: 100 })).toBe(false);
      expect(hasPresetMetadata({ presetId: 'liontron-lx-smart-12-100' })).toBe(true);
      expect(hasPresetMetadata({ manufacturer: 'Victron Energy' })).toBe(true);
      expect(hasPresetMetadata({ model: 'MultiPlus 12/1600/70' })).toBe(true);

      // 12.8 V LiFePO4 battery matches 12 V calculator handoff within voltage class
      expect(
        hasPrimarySizingChanged(
          'battery',
          { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
          { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12 }
        )
      ).toBe(false);

      // Voltage class change (12.8 V -> 24 V) is detected
      expect(
        hasPrimarySizingChanged(
          'battery',
          { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
          { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 24 }
        )
      ).toBe(true);

      // Chemistry or capacity change is detected
      expect(
        hasPrimarySizingChanged(
          'battery',
          { capacity: 100, chemistry: 'AGM', nominalVoltage: 12 },
          { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12 }
        )
      ).toBe(true);

      // Inverter surgePower change is detected even if continuousPower matches
      expect(
        hasPrimarySizingChanged(
          'inverter',
          { continuousPower: 1300, surgePower: 2800, nominalVoltage: 12 },
          { continuousPower: 1300, surgePower: 3000, nominalVoltage: 12 }
        )
      ).toBe(true);

      // Ladebooster amps tolerance
      expect(hasPrimarySizingChanged('dcdcCharger', { amps: 30 }, { amps: 30 })).toBe(false);
      expect(hasPrimarySizingChanged('dcdcCharger', { amps: 30 }, { amps: 50 })).toBe(true);
    });

    it('clears all non-updated PRESET_MANAGED_KEYS_BY_TYPE keys and metadata on primary change while preserving custom labels', () => {
      const batteryData = {
        label: 'Liontron LX Smart BMS 12,8V 100Ah',
        presetId: 'liontron-lx-smart-12-100',
        manufacturer: 'Liontron',
        model: 'LX Smart BMS 12,8V 100Ah LiFePO4',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        internalResistance: 6.5,
        peukertExponent: 1.05,
        hasInternalBms: true,
        hasExternalBms: false,
        bmsContinuousDischarge: 150,
        bmsPeakDischarge: 200,
        bmsContinuousCharge: 100,
        role: 'house',
        designator: 'BAT-G1',
      };

      const changed = buildSizingHandoffPresetResetPatch({
        nodeType: 'battery',
        currentData: batteryData,
        handoffPatch: { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12 },
        primarySizingChanged: true,
        previousPresetLabel: 'Liontron LX Smart BMS 12,8V 100Ah',
        fallbackLabel: 'Aufbaubatterie',
      });

      expect(changed.willClearDatasheetFields).toBe(true);
      expect(changed.patch.label).toBe('Aufbaubatterie');
      expect(changed.patch.presetId).toBeUndefined();
      expect(changed.patch.manufacturer).toBeUndefined();
      expect(changed.patch.model).toBeUndefined();
      expect('presetId' in changed.patch).toBe(true);
      expect('manufacturer' in changed.patch).toBe(true);
      expect('model' in changed.patch).toBe(true);
      for (const key of PRESET_MANAGED_KEYS_BY_TYPE.battery) {
        if (key === 'capacity' || key === 'chemistry' || key === 'nominalVoltage') continue;
        expect(key in changed.patch).toBe(true);
        expect(changed.patch[key]).toBeUndefined();
      }

      // Custom label is kept intact
      const customLabelResult = buildSizingHandoffPresetResetPatch({
        nodeType: 'battery',
        currentData: { ...batteryData, label: 'Sitzbank-Batterie' },
        handoffPatch: { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12 },
        primarySizingChanged: true,
        previousPresetLabel: 'Liontron LX Smart BMS 12,8V 100Ah',
        fallbackLabel: 'Aufbaubatterie',
      });
      expect('label' in customLabelResult.patch).toBe(false);

      // No-op keeps everything intact
      const unchanged = buildSizingHandoffPresetResetPatch({
        nodeType: 'battery',
        currentData: batteryData,
        handoffPatch: { capacity: 100, chemistry: 'LiFePO4' },
        primarySizingChanged: false,
        previousPresetLabel: 'Liontron LX Smart BMS 12,8V 100Ah',
        fallbackLabel: 'Aufbaubatterie',
      });
      expect(unchanged.willClearDatasheetFields).toBe(false);
      expect('presetId' in unchanged.patch).toBe(false);
      expect('internalResistance' in unchanged.patch).toBe(false);
    });

    it('clears legacy solar voltage and powerstation watts aliases when primary sizing changes', () => {
      const solarReset = buildSizingHandoffPresetResetPatch({
        nodeType: 'solar',
        currentData: {
          label: 'Victron BlueSolar 115W Mono',
          presetId: 'victron-bluesolar-115w-mono',
          manufacturer: 'Victron Energy',
          model: 'BlueSolar 115W-12V Mono',
          watts: 115,
          voltage: 21.5,
          vmp: 19.0,
        },
        handoffPatch: { watts: 300, vmp: 18.0 },
        primarySizingChanged: true,
      });

      expect(solarReset.willClearDatasheetFields).toBe(true);
      expect('voltage' in solarReset.patch).toBe(true);
      expect(solarReset.patch.voltage).toBeUndefined();
      expect(solarReset.patch.vmp).toBe(18.0);
      expect(solarReset.patch.watts).toBe(300);

      const powerstationReset = buildSizingHandoffPresetResetPatch({
        nodeType: 'powerstation',
        currentData: {
          label: 'EcoFlow DELTA 2 Max',
          presetId: 'ecoflow-delta-2-max',
          manufacturer: 'EcoFlow',
          model: 'DELTA 2 Max (2048 Wh · 2400 W)',
          capacityWh: 2048,
          continuousPower: 2400,
          watts: 1800,
        },
        handoffPatch: { capacityWh: 3600, continuousPower: 3000 },
        primarySizingChanged: true,
      });

      expect(powerstationReset.willClearDatasheetFields).toBe(true);
      expect('watts' in powerstationReset.patch).toBe(true);
      expect(powerstationReset.patch.watts).toBeUndefined();
      expect(powerstationReset.patch.continuousPower).toBe(3000);
      expect(powerstationReset.patch.capacityWh).toBe(3600);
    });

    it('collects affected preset components across handoffs and confirmed voltage conversion without touching starter batteries', () => {
      const nodes = [
        {
          id: 'bat-house',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Liontron LX Smart BMS 12,8V 100Ah',
            presetId: 'liontron-lx-smart-12-100',
            capacity: 100,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            role: 'house',
          },
        },
        {
          id: 'bat-starter',
          type: 'battery',
          position: { x: 0, y: 120 },
          data: {
            label: 'Starterbatterie',
            presetId: 'custom-starter',
            capacity: 90,
            chemistry: 'AGM',
            nominalVoltage: 12,
            role: 'starter',
          },
        },
        {
          id: 'inv-1',
          type: 'inverter',
          position: { x: 200, y: 0 },
          data: {
            label: 'Victron MultiPlus 12/1600/70',
            presetId: 'victron-multiplus-12-1600-70',
            continuousPower: 1300,
            surgePower: 2800,
            nominalVoltage: 12,
          },
        },
      ];

      const handoff: SizingHandoffState = {
        battery: {
          recommendedNominalAh: 100,
          chemistry: 'LiFePO4',
          systemVoltageV: 24,
          chargeCurrentA: 40,
          dailyEnergyWh: 1200,
          autonomyDays: 2,
          updatedAt: 1000,
        },
      };

      const resolvedConvert = resolveSizingHandoffForSchematic(handoff, 12.8, 'apply-handoff');
      const affected = collectSizingHandoffDatasheetResets({
        nodes,
        handoff,
        resolvedHandoff: resolvedConvert,
        solarTargetWatts: null,
      });
      expect(affected.map((a) => a.nodeId)).toEqual(['bat-house', 'inv-1']);
      expect(affected.map((a) => a.displayLabel)).toEqual([
        'Aufbaubatterie (Liontron LX Smart BMS 12,8V 100Ah)',
        'Wechselrichter (Victron MultiPlus 12/1600/70)',
      ]);
    });
  });
});
