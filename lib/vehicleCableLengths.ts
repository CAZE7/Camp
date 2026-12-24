import type { Edge, Node } from './domain/graph';
import type { CableEdgeData } from './domain/cableEdgeData';
import { vehicleTemplates, type VehicleTemplate } from './vehicleTemplates';

/**
 * Realistische Leitungs-Planungslängen (in Metern) abgeleitet aus den
 * Innenabmessungen eines Fahrzeugs (`VehicleTemplate.length` / `.width`).
 *
 * Bewusst reine Domänenlogik ohne React-Flow-Laufzeitimporte (ADR 0008).
 * Batterieschrank-Verbindungen bleiben bei ≤ 0,2 m (Polsicherungsregel),
 * während Fahrzeugstrecken (Solar vom Dach, Starterbatterie → Booster,
 * Verbraucher-Abzweige) mit Länge und Breite des Kastenwagens skalieren.
 */
export interface VehicleCableLengths {
  readonly batteryToMainSwitch: number;
  readonly mainSwitchToBusbar: number;
  readonly batteryToShunt: number;
  readonly shuntToBusbar: number;
  readonly busbarToFusebox: number;
  readonly busbarToInverter: number;
  readonly solarToMppt: number;
  readonly mpptToBusbar: number;
  readonly starterToBooster: number;
  readonly boosterToBusbar: number;
  readonly shoreToCharger: number;
  readonly chargerToBusbar: number;
  readonly shoreToInverter: number;
  readonly consumerRun: number;
  /** Repräsentative Hauptleitungslänge (Starter/Aufbau-Trasse) für die Vorschau. */
  readonly mainRunEstimate: number;
}

export interface VehicleBrandGroup {
  readonly brand: string;
  readonly vehicles: readonly VehicleTemplate[];
}

function roundToTenth(metersValue: number): number {
  return Math.round(metersValue * 10) / 10;
}

/** Sucht ein Fahrzeug anhand seiner Kennung aus `vehicleTemplates`. */
export function findVehicleTemplate(
  vehicleTemplateId: string | null | undefined,
  templates: readonly VehicleTemplate[] = vehicleTemplates
): VehicleTemplate | undefined {
  if (!vehicleTemplateId) return undefined;
  return templates.find((template) => template.id === vehicleTemplateId);
}

/** Gruppiert Fahrzeugvorlagen stabil nach Hersteller (Reihenfolge wie in `vehicleTemplates`). */
export function groupVehicleTemplatesByBrand(
  templates: readonly VehicleTemplate[] = vehicleTemplates
): VehicleBrandGroup[] {
  const groups = new Map<string, VehicleTemplate[]>();
  for (const template of templates) {
    const existing = groups.get(template.brand);
    if (existing) {
      existing.push(template);
    } else {
      groups.set(template.brand, [template]);
    }
  }
  return Array.from(groups.entries()).map(([brand, vehicles]) => ({ brand, vehicles }));
}

/** Kompakte Fahrzeugbezeichnung für Badges und Hinweise (z. B. „Sprinter L3“). */
export function formatVehicleShortLabel(vehicle: VehicleTemplate): string {
  const shortModel = vehicle.model.split('(')[0]?.trim() || vehicle.model;
  const shortVersion = vehicle.version.split('(')[0]?.trim() || vehicle.version;
  return `${shortModel} ${shortVersion}`.trim();
}

/**
 * Berechnet deterministische Leitungs-Planungslängen aus Innenlänge und
 * Innenbreite eines Fahrzeugs.
 *
 * Beispiel Mercedes-Benz Sprinter L3 (4,41 m × 1,78 m):
 * - Starterbatterie → Ladebooster / Haupttrasse: 0,7 × 4,41 + 0,6 × 1,78 = 4,2 m
 * - Solarmodul → MPPT: 0,8 × 4,41 + 0,6 × 1,78 = 4,6 m
 * - Verbraucher-Abzweige: 0,65 × 4,41 + 0,5 × 1,78 = 3,8 m
 */
export function estimateVehicleCableLengths(vehicle: VehicleTemplate): VehicleCableLengths {
  const length = vehicle.length;
  const width = vehicle.width;
  if (!Number.isFinite(length) || length <= 0 || !Number.isFinite(width) || width <= 0) {
    throw new RangeError(
      `Ungültige Fahrzeugmaße für ${vehicle.id}: length=${String(length)}, width=${String(width)}`
    );
  }

  const starterToBooster = roundToTenth(Math.max(1.5, length * 0.7 + width * 0.6));
  const solarToMppt = roundToTenth(Math.max(2.0, length * 0.8 + width * 0.6));
  const shoreRun = roundToTenth(Math.max(1.5, length * 0.5 + width * 0.5));
  const consumerRun = roundToTenth(Math.max(1.5, length * 0.65 + width * 0.5));
  const cabinetBranch = roundToTenth(Math.max(0.8, width * 0.6));

  return {
    batteryToMainSwitch: 0.2,
    mainSwitchToBusbar: 0.2,
    batteryToShunt: 0.2,
    shuntToBusbar: 0.4,
    busbarToFusebox: roundToTenth(Math.max(0.5, width * 0.4)),
    busbarToInverter: roundToTenth(Math.max(0.6, width * 0.5)),
    solarToMppt,
    mpptToBusbar: cabinetBranch,
    starterToBooster,
    boosterToBusbar: cabinetBranch,
    shoreToCharger: shoreRun,
    chargerToBusbar: cabinetBranch,
    shoreToInverter: shoreRun,
    consumerRun,
    mainRunEstimate: starterToBooster,
  };
}

function seedEdge(
  id: string,
  source: string,
  target: string,
  sourceHandle: string,
  targetHandle: string,
  length: number,
  edgeDomain: 'DC_12V' | 'AC_230V' | 'Solar'
): Edge<CableEdgeData> {
  return {
    id,
    source,
    target,
    sourceHandle,
    targetHandle,
    type: 'cableEdge',
    data: {
      length,
      lengthIsAssumption: true,
      edgeDomain,
      autoWired: true,
    },
  };
}

/**
 * Erzeugt Auto-Wire-Seed-Kanten mit fahrzeugabgeleiteten Leitungslängen.
 *
 * `performAutoWiring` erkennt diese Kanten über `autoWired: true` als
 * Vorbelegung und überträgt `length` + `lengthIsAssumption` auf die erzeugten
 * Kanten (lib/autoWire.ts), bevor Querschnitte und Sicherungen dimensioniert
 * werden (`planningLength` in lib/autoWire/primitives.ts).
 */
export function buildVehicleSeedEdges(
  nodes: readonly Node[],
  vehicle: VehicleTemplate
): Edge<CableEdgeData>[] {
  const lengths = estimateVehicleCableLengths(vehicle);
  const edges: Edge<CableEdgeData>[] = [];
  let counter = 1;
  const push = (
    source: string,
    target: string,
    sourceHandle: string,
    targetHandle: string,
    length: number,
    edgeDomain: 'DC_12V' | 'AC_230V' | 'Solar' = 'DC_12V'
  ) => {
    edges.push(
      seedEdge(`e-auto-seed-${counter++}`, source, target, sourceHandle, targetHandle, length, edgeDomain)
    );
  };

  const busbarPlus = nodes.find(
    (node) => node.type === 'busbar' && (node.id === 'busbar-plus' || node.data?.role === 'positive')
  );
  const busbarMinus = nodes.find(
    (node) => node.type === 'busbar' && (node.id === 'busbar-minus' || node.data?.role === 'negative')
  );
  const shunt = nodes.find((node) => node.type === 'shunt');
  const fusebox = nodes.find((node) => node.type === 'fuse');
  const mppt = nodes.find((node) => node.type === 'mpptController');
  const starter = nodes.find((node) => node.type === 'battery' && node.data?.role === 'starter');
  const shore = nodes.find((node) => node.type === 'shorePower');

  if (shunt && busbarMinus) {
    push(shunt.id, busbarMinus.id, 'minus', 'minus', lengths.shuntToBusbar, 'DC_12V');
  }
  if (busbarPlus && fusebox) {
    push(busbarPlus.id, fusebox.id, 'plus', 'plus', lengths.busbarToFusebox, 'DC_12V');
  }

  for (const consumer of nodes.filter((node) => node.type === 'consumer')) {
    if (fusebox) {
      push(fusebox.id, consumer.id, 'plus', 'plus', lengths.consumerRun, 'DC_12V');
    }
    if (busbarMinus) {
      push(busbarMinus.id, consumer.id, 'minus', 'minus', lengths.consumerRun, 'DC_12V');
    }
  }

  for (const inverter of nodes.filter((node) => node.type === 'inverter')) {
    if (busbarPlus) {
      push(busbarPlus.id, inverter.id, 'plus', 'plus', lengths.busbarToInverter, 'DC_12V');
    }
    if (busbarMinus) {
      push(busbarMinus.id, inverter.id, 'minus', 'minus', lengths.busbarToInverter, 'DC_12V');
    }
    if (shore) {
      push(shore.id, inverter.id, 'plus', 'ac_in', lengths.shoreToInverter, 'AC_230V');
    }
  }

  if (mppt) {
    for (const solar of nodes.filter((node) => node.type === 'solar')) {
      push(solar.id, mppt.id, 'plus', 'plus', lengths.solarToMppt, 'Solar');
      push(solar.id, mppt.id, 'minus', 'minus', lengths.solarToMppt, 'Solar');
    }
    if (busbarPlus) {
      push(mppt.id, busbarPlus.id, 'plus', 'plus', lengths.mpptToBusbar, 'DC_12V');
    }
    if (busbarMinus) {
      push(mppt.id, busbarMinus.id, 'minus', 'minus', lengths.mpptToBusbar, 'DC_12V');
    }
  }

  for (const booster of nodes.filter((node) => node.type === 'dcdcCharger')) {
    if (starter) {
      push(starter.id, booster.id, 'plus', 'plus', lengths.starterToBooster, 'DC_12V');
      push(starter.id, booster.id, 'minus', 'minus', lengths.starterToBooster, 'DC_12V');
    }
    if (busbarPlus) {
      push(booster.id, busbarPlus.id, 'plus', 'plus', lengths.boosterToBusbar, 'DC_12V');
    }
    if (busbarMinus) {
      push(booster.id, busbarMinus.id, 'minus', 'minus', lengths.boosterToBusbar, 'DC_12V');
    }
  }

  for (const acCharger of nodes.filter((node) => node.type === 'acBatteryCharger')) {
    if (shore) {
      push(shore.id, acCharger.id, 'plus', 'ac_in', lengths.shoreToCharger, 'AC_230V');
    }
    if (busbarPlus) {
      push(acCharger.id, busbarPlus.id, 'plus', 'plus', lengths.chargerToBusbar, 'DC_12V');
    }
    if (busbarMinus) {
      push(acCharger.id, busbarMinus.id, 'minus', 'minus', lengths.chargerToBusbar, 'DC_12V');
    }
  }

  return edges;
}
