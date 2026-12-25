import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../lib/domain/cableEdgeData';
import type { SYSTEM_VOLTAGES } from '../../lib/cableSizing';
import {
  buildVehicleSeedEdges,
  estimateVehicleCableLengths,
  findVehicleTemplate,
} from '../../lib/vehicleCableLengths';
import type { VehicleTemplate } from '../../lib/vehicleTemplates';
import type { PlannerFlowNode } from '../nodes/types';

export type OnboardingSystemVoltage = (typeof SYSTEM_VOLTAGES)[number];
export type OnboardingSourceId = 'solar' | 'booster' | 'landstrom';
export type OnboardingConsumerId = 'kuehlschrank' | 'licht' | 'heizung' | 'wasser' | 'laptop';

/** LiFePO4-Nennspannung einer einzelnen Aufbaubatterie je Systemspannung (4S / 8S / 16S). */
export const NOMINAL_LIFEPO4_VOLTAGE: Readonly<Record<OnboardingSystemVoltage, number>> = {
  12: 12.8,
  24: 25.6,
  48: 51.2,
};

/**
 * Spannungsangepasste Standardleistung des 230-V-Wechselrichters, sodass der
 * Batterie-Hauptstrang innerhalb der 100-A-Sammelschienengrenze bleibt und
 * die Selektivität ≥ 1,6:1 (AMP-005) am Busbar eingehalten wird
 * (siehe `components/planner/templates.ts`).
 */
export const DEFAULT_INVERTER_WATTS: Readonly<Record<OnboardingSystemVoltage, number>> = {
  12: 600,
  24: 1200,
  48: 2000,
};

const INVERTER_IDLE_WATTS: Readonly<Record<OnboardingSystemVoltage, number>> = {
  12: 10,
  24: 15,
  48: 20,
};

interface SolarPreset {
  readonly label: string;
  readonly summaryLabel: string;
  readonly watts: number;
  readonly voltage: number;
  readonly amps: number;
  readonly voc: number;
  readonly isc: number;
  readonly mpptMaxPvVoltage: number;
}

const SOLAR_PRESET_BY_VOLTAGE: Readonly<Record<OnboardingSystemVoltage, SolarPreset>> = {
  12: {
    label: '200W Solar',
    summaryLabel: 'MPPT Solarregler + 200W Solar',
    watts: 200,
    voltage: 18,
    amps: 11.1,
    voc: 22.5,
    isc: 11.7,
    mpptMaxPvVoltage: 75,
  },
  24: {
    label: '200W Solar',
    summaryLabel: 'MPPT Solarregler + 200W Solar',
    watts: 200,
    voltage: 36,
    amps: 5.6,
    voc: 44,
    isc: 6.0,
    mpptMaxPvVoltage: 100,
  },
  48: {
    label: '400W Solar',
    summaryLabel: 'MPPT Solarregler + 400W Solar',
    watts: 400,
    voltage: 72,
    amps: 5.6,
    voc: 88,
    isc: 6.0,
    mpptMaxPvVoltage: 150,
  },
};

const BATTERY_INTERNAL_RESISTANCE_MOHM: Readonly<Record<OnboardingSystemVoltage, number>> = {
  12: 15,
  24: 20,
  48: 30,
};

export interface OnboardingOption<T extends string = string> {
  readonly id: T;
  readonly label: string;
}

export const STROMQUELLEN: readonly OnboardingOption<OnboardingSourceId>[] = [
  { id: 'solar', label: 'Solar' },
  { id: 'booster', label: 'Lichtmaschine mit Ladebooster' },
  { id: 'landstrom', label: 'Landstrom vom Campingplatz' },
] as const;

export const VERBRAUCHER: readonly OnboardingOption<OnboardingConsumerId>[] = [
  { id: 'kuehlschrank', label: 'Kompressorkühlschrank' },
  { id: 'licht', label: 'LED-Beleuchtung' },
  { id: 'heizung', label: 'Standheizung' },
  { id: 'wasser', label: 'Wasserpumpe' },
  { id: 'laptop', label: 'Laptop-Ladegerät' },
] as const;

export interface OnboardingSelection {
  sources: Partial<Record<OnboardingSourceId, boolean>> & Record<string, boolean | undefined>;
  consumers: Partial<Record<OnboardingConsumerId, boolean>> & Record<string, boolean | undefined>;
  systemVoltage?: OnboardingSystemVoltage;
  includeInverter?: boolean;
  vehicleTemplateId?: string | null;
}

export interface OnboardingPlanSummary {
  systemVoltage: OnboardingSystemVoltage;
  nominalVoltage: number;
  batteryCapacityAh: number;
  dailyDemandWh: number;
  includeInverter: boolean;
  inverterWatts: number | null;
  vehicleTemplate: VehicleTemplate | null;
  estimatedMainCableLengthM: number | null;
  sourceCount: number;
  consumerCount: number;
  totalSelected: number;
  coreAndSourceItems: string[];
  consumerItems: string[];
}

export interface BuiltOnboardingPlan {
  nodes: PlannerFlowNode[];
  seededEdges: Edge<CableEdgeData>[];
  summary: OnboardingPlanSummary;
}

interface ConsumerSpec {
  id: string;
  label: string;
  watts: number;
  hours: number;
}

const CONSUMER_SPECS: Record<OnboardingConsumerId, ConsumerSpec> = {
  kuehlschrank: {
    id: 'cons-kuehlschrank',
    label: 'Kompressorkühlschrank',
    watts: 45,
    hours: 8,
  },
  licht: {
    id: 'cons-licht',
    label: 'LED-Beleuchtung',
    watts: 20,
    hours: 4,
  },
  heizung: {
    id: 'cons-heizung',
    label: 'Standheizung',
    watts: 40,
    hours: 3,
  },
  wasser: {
    id: 'cons-wasser',
    label: 'Wasserpumpe',
    watts: 40,
    hours: 0.5,
  },
  laptop: {
    id: 'cons-laptop',
    label: 'Laptop-Ladegerät',
    watts: 65,
    hours: 3,
  },
};

/**
 * Erzeugt aus den gewählten Stromquellen und Geräten deterministisch eine
 * vollständige Bauteil-Liste für `performAutoWiring` + ELK-Layout.
 *
 * Jede Komponente trägt plausible Startwerte (Leistung, Nutzungsdauer,
 * Panel-Arbeitspunkt, MPPT-Grenze, Batteriekapazität), sodass der Plan nach
 * der automatischen Verdrahtung sofort prüfbar und direkt bearbeitbar ist.
 * Nicht ausgewählte optionale Geräte werden bewusst nicht hinzugefügt.
 */
export function buildOnboardingPlan(selection: OnboardingSelection): BuiltOnboardingPlan {
  const systemVoltage: OnboardingSystemVoltage = selection.systemVoltage ?? 12;
  const nominalVoltage = NOMINAL_LIFEPO4_VOLTAGE[systemVoltage];
  const includeInverter = Boolean(selection.includeInverter);
  const inverterWatts = includeInverter ? DEFAULT_INVERTER_WATTS[systemVoltage] : null;
  const vehicleTemplate = findVehicleTemplate(selection.vehicleTemplateId) ?? null;

  const checkedSources = STROMQUELLEN.filter((item) => Boolean(selection.sources[item.id]));
  const checkedConsumers = VERBRAUCHER.filter((item) => Boolean(selection.consumers[item.id]));

  const dailyDemandWh = checkedConsumers.reduce((sum, item) => {
    const spec = CONSUMER_SPECS[item.id];
    return sum + spec.watts * spec.hours;
  }, 0);

  const batteryCapacityAh =
    systemVoltage === 48
      ? 100
      : dailyDemandWh > 600 ||
          includeInverter ||
          (Boolean(selection.sources.landstrom) && checkedConsumers.length >= 3)
        ? 200
        : 100;

  const nodes: PlannerFlowNode[] = [];
  const coreAndSourceItems: string[] = [`${batteryCapacityAh}Ah LiFePO4 Aufbaubatterie`];

  // Aufbaubatterie + zentrale DC-Verteilung (werden von performAutoWiring
  // direkt wiederverwendet und normgerecht abgesichert).
  nodes.push(
    {
      id: 'battery-1',
      type: 'battery',
      position: { x: 80, y: 420 },
      data: {
        label: `${batteryCapacityAh}Ah LiFePO4 Aufbaubatterie`,
        role: 'house',
        capacity: batteryCapacityAh,
        chemistry: 'LiFePO4',
        nominalVoltage,
        hasInternalBms: true,
        bmsContinuousDischarge: 100,
        internalResistance: BATTERY_INTERNAL_RESISTANCE_MOHM[systemVoltage],
      },
    },
    {
      id: 'shunt-1',
      type: 'shunt',
      position: { x: 260, y: 560 },
      data: { label: 'Smart Shunt' },
    },
    {
      id: 'busbar-plus',
      type: 'busbar',
      position: { x: 420, y: 360 },
      data: { label: 'Plus Busbar', role: 'positive' },
    },
    {
      id: 'busbar-minus',
      type: 'busbar',
      position: { x: 420, y: 540 },
      data: { label: 'Minus Busbar', role: 'negative' },
    },
    {
      id: 'fusebox-1',
      type: 'fuse',
      position: { x: 660, y: 220 },
      data: { label: 'Sicherungskasten', rating: 40, fuseType: 'classT' },
    }
  );

  if (selection.sources.solar) {
    const solarPreset = SOLAR_PRESET_BY_VOLTAGE[systemVoltage];
    nodes.push(
      {
        id: 'solar-1',
        type: 'solar',
        position: { x: 80, y: 60 },
        data: {
          label: solarPreset.label,
          watts: solarPreset.watts,
          voltage: solarPreset.voltage,
          amps: solarPreset.amps,
          voc: solarPreset.voc,
          isc: solarPreset.isc,
        },
      },
      {
        id: 'mppt-1',
        type: 'mpptController',
        position: { x: 380, y: 60 },
        data: {
          label: 'MPPT Solarregler',
          amps: 30,
          maxPvVoltage: solarPreset.mpptMaxPvVoltage,
          maxPvIsc: 35,
        },
      }
    );
    coreAndSourceItems.push(solarPreset.summaryLabel);
  }

  if (selection.sources.booster) {
    const boosterAmps = systemVoltage === 48 ? 15 : systemVoltage === 12 && includeInverter ? 20 : 30;
    nodes.push(
      {
        id: 'starter-1',
        type: 'battery',
        position: { x: 80, y: 240 },
        data: {
          label: 'Starterbatterie',
          role: 'starter',
          capacity: 90,
          chemistry: 'AGM',
          nominalVoltage: 12,
        },
      },
      {
        id: 'dcdc-1',
        type: 'dcdcCharger',
        position: { x: 380, y: 200 },
        data: {
          label: `DC-DC Ladebooster ${boosterAmps}A`,
          amps: boosterAmps,
        },
      }
    );
    coreAndSourceItems.push(`DC-DC Ladebooster ${boosterAmps}A`);
  }

  if (selection.sources.landstrom) {
    nodes.push(
      {
        id: 'shore-1',
        type: 'shorePower',
        position: { x: 80, y: 620 },
        data: {
          label: 'Landstrom',
          hasRcd: true,
          rating: 16,
          systemForm: 'TN-S',
          prospectiveIkA: 1500,
        },
      },
      {
        id: 'ac-charger-1',
        type: 'acBatteryCharger',
        position: { x: 380, y: 680 },
        data: {
          label: '230V Ladegerät 20A',
          amps: 20,
          acSourceId: 'shore-1',
        },
      }
    );
    coreAndSourceItems.push('Landstrom 230V + 20A Ladegerät');
  }

  if (includeInverter && inverterWatts !== null) {
    nodes.push({
      id: 'inverter-1',
      type: 'inverter',
      position: { x: 660, y: 440 },
      data: {
        label: `${inverterWatts}W Wechselrichter`,
        watts: inverterWatts,
        continuousPower: inverterWatts,
        idleWatts: INVERTER_IDLE_WATTS[systemVoltage],
        hasRcd: true,
      },
    });
    coreAndSourceItems.push(`230 V Wechselrichter (${inverterWatts} W)`);
  }

  coreAndSourceItems.push('Plus/Minus Busbar & Smart Shunt', 'Sicherungskasten');

  const consumerItems: string[] = [];
  checkedConsumers.forEach((consumer, index) => {
    const spec = CONSUMER_SPECS[consumer.id];
    nodes.push({
      id: spec.id,
      type: 'consumer',
      position: { x: 960, y: 60 + index * 150 },
      data: {
        label: spec.label,
        watts: spec.watts,
        hours: spec.hours,
      },
    });
    consumerItems.push(spec.label);
  });

  const seededEdges = vehicleTemplate
    ? (buildVehicleSeedEdges(nodes, vehicleTemplate) as Edge<CableEdgeData>[])
    : [];
  const estimatedMainCableLengthM = vehicleTemplate
    ? estimateVehicleCableLengths(vehicleTemplate).mainRunEstimate
    : null;

  return {
    nodes,
    seededEdges,
    summary: {
      systemVoltage,
      nominalVoltage,
      batteryCapacityAh,
      dailyDemandWh,
      includeInverter,
      inverterWatts,
      vehicleTemplate,
      estimatedMainCableLengthM,
      sourceCount: checkedSources.length,
      consumerCount: checkedConsumers.length + (includeInverter ? 1 : 0),
      totalSelected: checkedSources.length + checkedConsumers.length + (includeInverter ? 1 : 0),
      coreAndSourceItems,
      consumerItems,
    },
  };
}
