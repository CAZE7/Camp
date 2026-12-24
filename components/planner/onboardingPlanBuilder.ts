import type { PlannerFlowNode } from '../nodes/types';

export type OnboardingSourceId = 'solar' | 'booster' | 'landstrom';
export type OnboardingConsumerId = 'kuehlschrank' | 'licht' | 'heizung' | 'wasser' | 'laptop';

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
}

export interface OnboardingPlanSummary {
  batteryCapacityAh: number;
  dailyDemandWh: number;
  sourceCount: number;
  consumerCount: number;
  totalSelected: number;
  coreAndSourceItems: string[];
  consumerItems: string[];
}

export interface BuiltOnboardingPlan {
  nodes: PlannerFlowNode[];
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
  const checkedSources = STROMQUELLEN.filter((item) => Boolean(selection.sources[item.id]));
  const checkedConsumers = VERBRAUCHER.filter((item) => Boolean(selection.consumers[item.id]));

  const dailyDemandWh = checkedConsumers.reduce((sum, item) => {
    const spec = CONSUMER_SPECS[item.id];
    return sum + spec.watts * spec.hours;
  }, 0);

  const batteryCapacityAh =
    dailyDemandWh > 600 || (Boolean(selection.sources.landstrom) && checkedConsumers.length >= 3) ? 200 : 100;

  const nodes: PlannerFlowNode[] = [];
  const coreAndSourceItems: string[] = [`${batteryCapacityAh}Ah LiFePO4 Aufbaubatterie`];

  // Aufbaubatterie + zentrale 12V-Verteilung (werden von performAutoWiring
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
        nominalVoltage: 12.8,
        hasInternalBms: true,
        internalResistance: 15,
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
    nodes.push(
      {
        id: 'solar-1',
        type: 'solar',
        position: { x: 80, y: 60 },
        data: {
          label: '200W Solar',
          watts: 200,
          voltage: 18,
          amps: 11.1,
          voc: 22.5,
          isc: 11.7,
        },
      },
      {
        id: 'mppt-1',
        type: 'mpptController',
        position: { x: 380, y: 60 },
        data: {
          label: 'MPPT Solarregler',
          amps: 30,
          maxPvVoltage: 75,
        },
      }
    );
    coreAndSourceItems.push('MPPT Solarregler + 200W Solar');
  }

  if (selection.sources.booster) {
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
          label: 'DC-DC Ladebooster 30A',
          amps: 30,
        },
      }
    );
    coreAndSourceItems.push('DC-DC Ladebooster 30A');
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

  return {
    nodes,
    summary: {
      batteryCapacityAh,
      dailyDemandWh,
      sourceCount: checkedSources.length,
      consumerCount: checkedConsumers.length,
      totalSelected: checkedSources.length + checkedConsumers.length,
      coreAndSourceItems,
      consumerItems,
    },
  };
}
