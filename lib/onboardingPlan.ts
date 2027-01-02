/**
 * lib/onboardingPlan.ts — Reine Domänenlogik für den Fahrzeug- und
 * Mehrspannungs-Onboarding-Assistenten (12 V / 24 V / 48 V).
 *
 * Frei von React- und React-Flow-Laufzeitimporten (ADR 0008, Rule A/B).
 * Mappt ein optionales `VehicleTemplate` und eine `OnboardingSelection`
 * deterministisch auf Domänenknoten (`PlannerNode`) und realistische
 * Leitungs-Längenschätzungen (`VehicleCableRuns`).
 */

import type { SYSTEM_VOLTAGES } from './cableSizing';
import type { PlannerNode } from './domain/graph';
import { PLANNER_STORAGE_KEY } from './storageKeys';
import { vehicleTemplates, type VehicleTemplate } from './vehicleTemplates';

/**
 * Liest eine gespeicherte `vehicleTemplateId` leichtgewichtig aus dem Browser-Speicher
 * (ohne den vollständigen Planner-Store samt React Flow / Dagre zu bündeln).
 * Gibt `null` zurück, wenn kein gültiges Fahrzeug gespeichert ist oder kein Storage verfügbar ist.
 */
export function readSavedVehicleTemplateId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PLANNER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { state?: { vehicleTemplateId?: unknown } };
    const id = parsed?.state?.vehicleTemplateId;
    if (typeof id === 'string' && vehicleTemplates.some((v) => v.id === id)) {
      return id;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Speichert eine gültige `vehicleTemplateId` leichtgewichtig in `PLANNER_STORAGE_KEY`
 * und bewahrt alle bestehenden Schaltplan-Daten (`nodes`, `edges`, `version` usw.).
 */
export function writeSavedVehicleTemplateId(vehicleTemplateId: string): void {
  if (typeof window === 'undefined') return;
  if (!vehicleTemplates.some((v) => v.id === vehicleTemplateId)) return;
  try {
    const raw = window.localStorage.getItem(PLANNER_STORAGE_KEY);
    let parsed: Record<string, unknown> = {};
    if (raw) {
      const candidate: unknown = JSON.parse(raw);
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        parsed = candidate as Record<string, unknown>;
      }
    }
    const existingState =
      parsed.state && typeof parsed.state === 'object' && !Array.isArray(parsed.state)
        ? (parsed.state as Record<string, unknown>)
        : {};
    const nextPayload = {
      ...parsed,
      state: {
        ...existingState,
        vehicleTemplateId,
      },
      version: typeof parsed.version === 'number' ? parsed.version : 2,
    };
    window.localStorage.setItem(PLANNER_STORAGE_KEY, JSON.stringify(nextPayload));
  } catch {
    // Speicher im Privatmodus oder bei defektem JSON nicht überschreiben.
  }
}

export type SystemVoltage = (typeof SYSTEM_VOLTAGES)[number];

export type OnboardingSourceId = 'solar' | 'booster' | 'landstrom';
export type OnboardingConsumerId = 'kuehlschrank' | 'licht' | 'heizung' | 'wasser' | 'laptop';

export interface OnboardingOption<T extends string = string> {
  readonly id: T;
  readonly label: string;
}

export interface VoltageOption {
  readonly voltage: SystemVoltage;
  readonly nominalBatteryVoltage: number;
  readonly label: string;
  readonly description: string;
  readonly recommendedMaxInverterW: number;
  readonly defaultInverterW: number;
}

export const VOLTAGE_OPTIONS: readonly VoltageOption[] = [
  {
    voltage: 12,
    nominalBatteryVoltage: 12.8,
    label: '12 V',
    description: 'Klassisch bis 600 W Wechselrichter, breite Geräteauswahl.',
    recommendedMaxInverterW: 600,
    defaultInverterW: 600,
  },
  {
    voltage: 24,
    nominalBatteryVoltage: 25.6,
    label: '24 V',
    description: 'Bis 1500 W Wechselrichter, halber Strom und dünnere Kabel.',
    recommendedMaxInverterW: 1500,
    defaultInverterW: 1200,
  },
  {
    voltage: 48,
    nominalBatteryVoltage: 51.2,
    label: '48 V',
    description: 'Bis 2500 W+ für Induktion und Klima, minimale Leitungsverluste.',
    recommendedMaxInverterW: 2500,
    defaultInverterW: 2400,
  },
] as const;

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

export interface VehicleCableRuns {
  /** Strecke Starterbatterie (Motorraum) → Ladebooster / Aufbaubereich in Metern. */
  starterToHouseM: number;
  /** Strecke Dach-Solarmodul → MPPT-Solarregler in Metern. */
  roofToMpptM: number;
  /** Typischer Verbraucher-Abzweig vom Sicherungskasten in Metern. */
  consumerBranchM: number;
  /** Strecke Laderegler/Booster → Sammelschiene in Metern. */
  chargerToBusbarM: number;
  /** Kurze Hochstromstrecke Wechselrichter → Sammelschiene in Metern. */
  inverterToBusbarM: number;
  /** Hauptstrang Batterie → Sammelschiene / Shunt in Metern. */
  backboneM: number;
}

/**
 * Standardlängen ohne Fahrzeugprofil — exakt identisch zu den historischen
 * AutoWire-Annahmen, damit bestehende Pläne ohne `vehicleTemplateId` unverändert bleiben.
 */
export const DEFAULT_CABLE_RUNS: VehicleCableRuns = {
  starterToHouseM: 3,
  roofToMpptM: 5,
  consumerBranchM: 3,
  chargerToBusbarM: 2,
  inverterToBusbarM: 1,
  backboneM: 0.5,
};

export interface OnboardingSelection {
  systemVoltage?: SystemVoltage;
  vehicleTemplateId?: string | null;
  sources: Partial<Record<OnboardingSourceId, boolean>> & Record<string, boolean | undefined>;
  consumers: Partial<Record<OnboardingConsumerId, boolean>> & Record<string, boolean | undefined>;
  /**
   * Optionaler 230-V-Wechselrichter:
   * - `true`: empfohlene Leistung passend zur Systemspannung (600 / 1500 / 2500 W)
   * - positive Zahl: konkrete Dauerleistung in Watt
   * - `false` / `0` / `undefined`: kein Wechselrichter
   */
  inverter?: boolean | number;
}

export interface OnboardingPlanSummary {
  systemVoltage: SystemVoltage;
  batteryNominalVoltage: number;
  batteryCapacityAh: number;
  batteryEnergyWh: number;
  dailyDemandWh: number;
  inverterWatts: number;
  vehicleTemplate: VehicleTemplate | null;
  cableRuns: VehicleCableRuns;
  sourceCount: number;
  consumerCount: number;
  totalSelected: number;
  coreAndSourceItems: string[];
  consumerItems: string[];
}

export interface BuiltDomainOnboardingPlan {
  nodes: PlannerNode[];
  cableRuns: VehicleCableRuns;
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

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Prüft, ob eine Kennung einem bekannten Fahrzeugprofil entspricht. */
export function findVehicleTemplate(id: string | null | undefined): VehicleTemplate | null {
  if (!id) return null;
  return vehicleTemplates.find((entry) => entry.id === id) ?? null;
}

/** Liefert die Metadaten für eine unterstützte DC-Systemspannung. */
export function getVoltageOption(voltage: SystemVoltage = 12): VoltageOption {
  const match = VOLTAGE_OPTIONS.find((option) => option.voltage === voltage);
  return match ?? VOLTAGE_OPTIONS[0]!;
}

/**
 * Schätzt typische Leitungswege im Fahrzeug aus Innenlänge, Dachlänge, Höhe und Breite.
 * Ohne Fahrzeugprofil gelten die konservativen Standardlängen (`DEFAULT_CABLE_RUNS`).
 */
export function estimateVehicleCableRuns(vehicle: VehicleTemplate | null | undefined): VehicleCableRuns {
  if (!vehicle) return { ...DEFAULT_CABLE_RUNS };

  return {
    starterToHouseM: roundTenth(Math.max(2.5, vehicle.length * 1.1 + 0.6)),
    roofToMpptM: roundTenth(Math.max(2.5, vehicle.roofLength * 0.7 + vehicle.height + 0.5)),
    consumerBranchM: roundTenth(Math.max(1.5, vehicle.length * 0.85)),
    chargerToBusbarM: roundTenth(Math.max(1.0, Math.min(2.5, vehicle.width * 0.8))),
    inverterToBusbarM: 1,
    backboneM: 0.5,
  };
}

function resolveInverterWatts(inverter: boolean | number | undefined, voltageOption: VoltageOption): number {
  if (inverter === true) return voltageOption.defaultInverterW;
  if (typeof inverter === 'number' && Number.isFinite(inverter) && inverter > 0) {
    return Math.round(inverter);
  }
  return 0;
}

function resolveBatteryCapacityAh(
  systemVoltage: SystemVoltage,
  dailyDemandWh: number,
  hasLandstrom: boolean,
  consumerCount: number,
  inverterWatts: number
): number {
  if (systemVoltage === 48) {
    return dailyDemandWh > 2000 ? 150 : 100;
  }
  if (systemVoltage === 24) {
    return dailyDemandWh > 1200 ? 200 : 100;
  }
  return dailyDemandWh > 600 || inverterWatts > 0 || (hasLandstrom && consumerCount >= 3) ? 200 : 100;
}

function solarSpecForVoltage(systemVoltage: SystemVoltage) {
  if (systemVoltage === 48) {
    return {
      panelLabel: '600W Solar',
      watts: 600,
      voltage: 64,
      amps: 9.4,
      voc: 78,
      isc: 10.2,
      mpptAmps: 20,
      maxPvVoltage: 150,
    };
  }
  if (systemVoltage === 24) {
    return {
      panelLabel: '400W Solar',
      watts: 400,
      voltage: 36,
      amps: 11.1,
      voc: 44,
      isc: 11.7,
      mpptAmps: 30,
      maxPvVoltage: 100,
    };
  }
  return {
    panelLabel: '200W Solar',
    watts: 200,
    voltage: 18,
    amps: 11.1,
    voc: 22.5,
    isc: 11.7,
    mpptAmps: 30,
    maxPvVoltage: 75,
  };
}

function boosterAmpsForVoltage(systemVoltage: SystemVoltage, inverterWatts: number): number {
  if (systemVoltage === 48) return 10;
  if (systemVoltage === 24) return 15;
  // Bei 12 V + 600 W Wechselrichter bleibt der Hauptstrang mit 20 A Booster sicher ≤ 100 A (70 mm²).
  return inverterWatts >= 500 ? 20 : 30;
}

function acChargerAmpsForVoltage(systemVoltage: SystemVoltage): number {
  if (systemVoltage === 48) return 10;
  if (systemVoltage === 24) return 15;
  return 20;
}

/**
 * Erzeugt aus Fahrzeugprofil, Systemspannung, Stromquellen, Geräten und
 * optionalem Wechselrichter eine vollständige, React-Flow-freie Bauteil-Liste
 * für `performAutoWiring` + ELK-Layout.
 */
export function buildVehicleOnboardingPlan(selection: OnboardingSelection): BuiltDomainOnboardingPlan {
  const systemVoltage: SystemVoltage = selection.systemVoltage ?? 12;
  const voltageOption = getVoltageOption(systemVoltage);
  const vehicleTemplate = findVehicleTemplate(selection.vehicleTemplateId);
  const cableRuns = estimateVehicleCableRuns(vehicleTemplate);

  const checkedSources = STROMQUELLEN.filter((item) => Boolean(selection.sources[item.id]));
  const checkedConsumers = VERBRAUCHER.filter((item) => Boolean(selection.consumers[item.id]));
  const inverterWatts = resolveInverterWatts(selection.inverter, voltageOption);

  const dcDemandWh = checkedConsumers.reduce((sum, item) => {
    const spec = CONSUMER_SPECS[item.id];
    return sum + spec.watts * spec.hours;
  }, 0);
  const acConsumerWatts =
    inverterWatts > 0 ? Math.min(1600, inverterWatts, Math.round(inverterWatts * 0.8)) : 0;
  const dailyDemandWh = dcDemandWh + Math.round(acConsumerWatts * 0.5);

  const batteryCapacityAh = resolveBatteryCapacityAh(
    systemVoltage,
    dailyDemandWh,
    Boolean(selection.sources.landstrom),
    checkedConsumers.length,
    inverterWatts
  );
  const batteryEnergyWh = Math.round(batteryCapacityAh * voltageOption.nominalBatteryVoltage);

  const nodes: PlannerNode[] = [];
  const voltagePrefix = systemVoltage === 12 ? '' : `${systemVoltage}V `;
  const batteryLabel = `${batteryCapacityAh}Ah ${voltagePrefix}LiFePO4 Aufbaubatterie`;
  const coreAndSourceItems: string[] = [batteryLabel];

  nodes.push(
    {
      id: 'battery-1',
      type: 'battery',
      position: { x: 80, y: 420 },
      data: {
        label: batteryLabel,
        role: 'house',
        capacity: batteryCapacityAh,
        chemistry: 'LiFePO4',
        nominalVoltage: voltageOption.nominalBatteryVoltage,
        hasInternalBms: true,
        bmsContinuousDischarge: 100,
        internalResistance: 15,
      },
    },
    {
      id: 'shunt-1',
      type: 'shunt',
      position: { x: 260, y: 560 },
      data: { label: 'Smart Shunt', rating: 500 },
    },
    {
      id: 'busbar-plus',
      type: 'busbar',
      position: { x: 420, y: 360 },
      data: { label: 'Plus Busbar', role: 'positive', rating: 250 },
    },
    {
      id: 'busbar-minus',
      type: 'busbar',
      position: { x: 420, y: 540 },
      data: { label: 'Minus Busbar', role: 'negative', rating: 250 },
    },
    {
      id: 'fusebox-1',
      type: 'fuse',
      position: { x: 660, y: 220 },
      data: {
        label: 'Sicherungskasten',
        rating: 40,
        ...(systemVoltage === 48
          ? { fuseBreakingCapacity: 10_000, fuseMaxVoltageV: 80 }
          : { fuseType: 'mrbf' }),
      },
    }
  );

  if (selection.sources.solar) {
    const solar = solarSpecForVoltage(systemVoltage);
    nodes.push(
      {
        id: 'solar-1',
        type: 'solar',
        position: { x: 80, y: 60 },
        data: {
          label: solar.panelLabel,
          watts: solar.watts,
          voltage: solar.voltage,
          amps: solar.amps,
          voc: solar.voc,
          isc: solar.isc,
        },
      },
      {
        id: 'mppt-1',
        type: 'mpptController',
        position: { x: 380, y: 60 },
        data: {
          label: 'MPPT Solarregler',
          amps: solar.mpptAmps,
          maxPvVoltage: solar.maxPvVoltage,
        },
      }
    );
    coreAndSourceItems.push(`MPPT Solarregler + ${solar.panelLabel}`);
  }

  if (selection.sources.booster) {
    const boosterAmps = boosterAmpsForVoltage(systemVoltage, inverterWatts);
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
    const chargerAmps = acChargerAmpsForVoltage(systemVoltage);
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
          label: `230V Ladegerät ${chargerAmps}A`,
          amps: chargerAmps,
          acSourceId: 'shore-1',
        },
      }
    );
    coreAndSourceItems.push(`Landstrom 230V + ${chargerAmps}A Ladegerät`);
  }

  if (inverterWatts > 0) {
    nodes.push({
      id: 'inverter-1',
      type: 'inverter',
      position: { x: 660, y: 500 },
      data: {
        label: `${inverterWatts}W Wechselrichter`,
        watts: inverterWatts,
        continuousPower: inverterWatts,
        idleWatts: 10,
        hasRcd: true,
      },
    });
    coreAndSourceItems.push(`${inverterWatts}W 230V-Wechselrichter`);
  }

  if (selection.sources.landstrom || inverterWatts > 0) {
    nodes.push({
      id: 'ground-1',
      type: 'ground',
      position: { x: 420, y: 700 },
      data: { label: 'Massepunkt' },
    });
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

  if (inverterWatts > 0) {
    const acLabel = `230V-Verbraucher (${acConsumerWatts}W)`;
    nodes.push({
      id: 'cons-230v',
      type: 'consumer230v',
      position: { x: 960, y: 60 + checkedConsumers.length * 150 },
      data: {
        label: acLabel,
        watts: acConsumerWatts,
        hours: 0.5,
        acSourceId: 'inverter-1',
      },
    });
    consumerItems.push(acLabel);
  }

  const totalSelected = checkedSources.length + checkedConsumers.length + (inverterWatts > 0 ? 1 : 0);

  return {
    nodes,
    cableRuns,
    summary: {
      systemVoltage,
      batteryNominalVoltage: voltageOption.nominalBatteryVoltage,
      batteryCapacityAh,
      batteryEnergyWh,
      dailyDemandWh,
      inverterWatts,
      vehicleTemplate,
      cableRuns,
      sourceCount: checkedSources.length,
      consumerCount: checkedConsumers.length + (inverterWatts > 0 ? 1 : 0),
      totalSelected,
      coreAndSourceItems,
      consumerItems,
    },
  };
}
