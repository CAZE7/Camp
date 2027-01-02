/**
 * lib/sizingHandoff.ts — Gemeinsames Übergabe-Modell zwischen Einzelrechnern,
 * Dach-Planer und 12V-Schaltplan (`/planer/`).
 *
 * Reine Domänenlogik ohne React-/Store-Abhängigkeit (Rule A & B).
 * Alle Werte aus localStorage werden defensiv geprüft (Rule N): ungültige
 * Felder werden verworfen, niemals still auf 0 gesetzt.
 */

import type { Node } from './domain/graph';
import type { SystemVoltageClass } from './electricalGraph/powerSystem';
import { isHeaterConsumer } from './domain/heater';
import { LEGACY_PLANNER_STORAGE_KEY, PLANNER_STORAGE_KEY } from './storageKeys';
import type { SizingHandoffKey, SizingHandoffState } from './sizingHandoffCore';

export * from './sizingHandoffCore';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Zählt alle aktuell vorgemerkten Rechner-/Dach-Übergaben. */
export function countPendingHandoffs(handoff: SizingHandoffState | undefined): number {
  if (!handoff) return 0;
  let count = 0;
  if (handoff.battery) count += 1;
  if (handoff.roofSolar || handoff.solar) count += 1;
  if (handoff.heater) count += 1;
  if (handoff.inverter) count += 1;
  if (handoff.ladebooster) count += 1;
  if (handoff.cable) count += 1;
  if (handoff.voltageDrop) count += 1;
  return count;
}

export interface QueuedHandoffSummaryItem {
  key: Exclude<SizingHandoffKey, 'solar' | 'roofSolar'>;
  label: string;
}

/**
 * Listet alle vorgemerkten Übergaben außerhalb der Solar-/Dach-Spur
 * (Batterie, Wechselrichter, Heizung, Kabel, Spannungsfall) in stabiler
 * Reihenfolge — gemeinsame Quelle für Zähler und Übersicht im Dach-Planer.
 */
export function listQueuedNonSolarHandoffs(
  handoff: SizingHandoffState | undefined
): QueuedHandoffSummaryItem[] {
  if (!handoff) return [];
  const items: QueuedHandoffSummaryItem[] = [];
  if (handoff.battery) {
    items.push({
      key: 'battery',
      label: `Batterie: ${Math.round(handoff.battery.recommendedNominalAh)} Ah ${handoff.battery.chemistry}`,
    });
  }
  if (handoff.inverter) {
    items.push({
      key: 'inverter',
      label: `Wechselrichter: ${Math.round(handoff.inverter.continuousWatts)} W (${Math.round(handoff.inverter.systemVoltageV)} V)`,
    });
  }
  if (handoff.ladebooster) {
    items.push({
      key: 'ladebooster',
      label: `Ladebooster: ${handoff.ladebooster.deviceClass} (${Math.round(handoff.ladebooster.sizedCurrentA)} A)`,
    });
  }
  if (handoff.heater) {
    items.push({
      key: 'heater',
      label: `Heizung: ${handoff.heater.heaterClassKw} kW Standheizung`,
    });
  }
  if (handoff.cable) {
    items.push({
      key: 'cable',
      label: `Kabel: ${handoff.cable.crossSectionMm2.toFixed(1).replace('.', ',')} mm²`,
    });
  }
  if (handoff.voltageDrop) {
    items.push({
      key: 'voltageDrop',
      label: `Spannungsfall: ${handoff.voltageDrop.crossSectionMm2.toFixed(1).replace('.', ',')} mm²`,
    });
  }
  return items;
}

/** Zählt alle vorgemerkten Übergaben außerhalb der Solar-/Dach-Spur. */
export function countQueuedNonSolarHandoffs(handoff: SizingHandoffState | undefined): number {
  return listQueuedNonSolarHandoffs(handoff).length;
}

export type SolarHandoffSourceChoice = 'roofSolar' | 'solar';

export interface SolarHandoffComparison {
  roofWatts: number;
  calculatorWatts: number;
  defaultSource: SolarHandoffSourceChoice;
  differs: boolean;
}

/**
 * Vergleicht Dachbelegung (`roofSolar`) und Solarrechner-Ziel (`solar`),
 * wenn beide Werte vorliegen — damit `/planer/` beide Quellen nebeneinander
 * anzeigen und dem Nutzer die Wahl lassen kann.
 */
export function compareSolarHandoffSources(
  handoff: SizingHandoffState | undefined
): SolarHandoffComparison | null {
  const roof = handoff?.roofSolar;
  const solar = handoff?.solar;
  if (!roof || !solar) return null;
  const roofWatts = Math.round(roof.totalWatts);
  const calculatorWatts = Math.round(solar.recommendedPeakWatts);
  const defaultSource: SolarHandoffSourceChoice = roof.updatedAt >= solar.updatedAt ? 'roofSolar' : 'solar';
  return {
    roofWatts,
    calculatorWatts,
    defaultSource,
    differs: roofWatts !== calculatorWatts,
  };
}

/**
 * Effektive Solarleistung für den Schaltplan: Dachbelegung (`roofSolar`) hat
 * Vorrang als physische Prüfung, es sei denn der Solarrechner wurde später
 * aktualisiert oder der Nutzer wählt explizit eine Quelle (`preferredSource`).
 * Ohne `sizingHandoff` dient ein legacy `calculatedSolarWatts` (> 0) als Fallback.
 */
export function effectiveSolarHandoff(
  handoff: SizingHandoffState | undefined,
  fallbackCalculatedSolarWatts = 0,
  preferredSource?: SolarHandoffSourceChoice
): { watts: number; source: 'roofSolar' | 'solar' | 'legacyRoof'; vehicleId?: string } | null {
  const roof = handoff?.roofSolar;
  const solar = handoff?.solar;
  const roofEntry = roof
    ? {
        watts: roof.totalWatts,
        source: 'roofSolar' as const,
        ...(roof.vehicleId ? { vehicleId: roof.vehicleId } : {}),
      }
    : null;
  if (roofEntry && solar) {
    if (preferredSource === 'solar') {
      return { watts: solar.recommendedPeakWatts, source: 'solar' };
    }
    if (preferredSource === 'roofSolar') {
      return roofEntry;
    }
    return roof!.updatedAt >= solar.updatedAt
      ? roofEntry
      : { watts: solar.recommendedPeakWatts, source: 'solar' };
  }
  if (roofEntry) return roofEntry;
  if (solar) return { watts: solar.recommendedPeakWatts, source: 'solar' };
  if (Number.isFinite(fallbackCalculatedSolarWatts) && fallbackCalculatedSolarWatts > 0) {
    return { watts: fallbackCalculatedSolarWatts, source: 'legacyRoof' };
  }
  return null;
}

export type VoltageConflictPolicy = 'keep-schematic' | 'apply-handoff';

export interface HandoffVoltageConflictSource {
  source: 'battery' | 'inverter' | 'ladebooster' | 'cable' | 'voltageDrop';
  systemVoltageV: number;
  voltageClass: SystemVoltageClass;
}

export interface HandoffVoltageCompatibility {
  compatible: boolean;
  hasExistingSchematicVoltage: boolean;
  schematicVoltageV: number;
  schematicVoltageClass: SystemVoltageClass;
  conflicts: HandoffVoltageConflictSource[];
  targetVoltageV: number | null;
}

function voltagesConflict(
  handoffVoltageV: number,
  handoffClass: SystemVoltageClass,
  schematicVoltageV: number,
  schematicClass: SystemVoltageClass
): boolean {
  if (handoffClass !== 'unknown' && schematicClass !== 'unknown') {
    return handoffClass !== schematicClass;
  }
  return Math.abs(handoffVoltageV - schematicVoltageV) > 0.5;
}

/**
 * Prüft, ob die vorgemerkten Systemspannungen von Batterie und Wechselrichter
 * zur bestehenden Bordnetzspannung des Schaltplans passen (`getSystemVoltage`).
 *
 * Auf einem leeren Plan (`nodes.length === 0`) gibt es noch keine bestehende
 * Plan-Spannung, daher entsteht kein Konflikt.
 */
function classifyHandoffVoltage(value: number): SystemVoltageClass {
  if (!Number.isFinite(value)) return 'unknown';
  if (value >= 10 && value < 18) return '12V';
  if (value >= 18 && value < 36) return '24V';
  if (value >= 36 && value < 72) return '48V';
  return 'unknown';
}

export function checkHandoffVoltageCompatibility(
  handoff: SizingHandoffState | undefined,
  schematicVoltageV: number | null
): HandoffVoltageCompatibility {
  const hasExistingSchematicVoltage =
    typeof schematicVoltageV === 'number' && Number.isFinite(schematicVoltageV) && schematicVoltageV > 0;
  const resolvedSchematicVoltageV = hasExistingSchematicVoltage ? schematicVoltageV : 12;
  const schematicVoltageClass = classifyHandoffVoltage(resolvedSchematicVoltageV);
  const conflicts: HandoffVoltageConflictSource[] = [];

  if (handoff && hasExistingSchematicVoltage) {
    if (handoff.battery) {
      const cls = classifyHandoffVoltage(handoff.battery.systemVoltageV);
      if (
        voltagesConflict(
          handoff.battery.systemVoltageV,
          cls,
          resolvedSchematicVoltageV,
          schematicVoltageClass
        )
      ) {
        conflicts.push({
          source: 'battery',
          systemVoltageV: handoff.battery.systemVoltageV,
          voltageClass: cls,
        });
      }
    }
    if (handoff.inverter) {
      const cls = classifyHandoffVoltage(handoff.inverter.systemVoltageV);
      if (
        voltagesConflict(
          handoff.inverter.systemVoltageV,
          cls,
          resolvedSchematicVoltageV,
          schematicVoltageClass
        )
      ) {
        conflicts.push({
          source: 'inverter',
          systemVoltageV: handoff.inverter.systemVoltageV,
          voltageClass: cls,
        });
      }
    }
    if (handoff.ladebooster) {
      const ladeboosterVoltageV = 12;
      const cls = classifyHandoffVoltage(ladeboosterVoltageV);
      if (voltagesConflict(ladeboosterVoltageV, cls, resolvedSchematicVoltageV, schematicVoltageClass)) {
        conflicts.push({
          source: 'ladebooster',
          systemVoltageV: ladeboosterVoltageV,
          voltageClass: cls,
        });
      }
    }
    if (
      handoff.cable?.systemVoltageV !== undefined &&
      Number.isFinite(handoff.cable.systemVoltageV) &&
      handoff.cable.systemVoltageV > 0
    ) {
      const cls = classifyHandoffVoltage(handoff.cable.systemVoltageV);
      if (
        voltagesConflict(handoff.cable.systemVoltageV, cls, resolvedSchematicVoltageV, schematicVoltageClass)
      ) {
        conflicts.push({
          source: 'cable',
          systemVoltageV: handoff.cable.systemVoltageV,
          voltageClass: cls,
        });
      }
    }
    if (
      handoff.voltageDrop?.systemVoltageV !== undefined &&
      Number.isFinite(handoff.voltageDrop.systemVoltageV) &&
      handoff.voltageDrop.systemVoltageV > 0
    ) {
      const cls = classifyHandoffVoltage(handoff.voltageDrop.systemVoltageV);
      if (
        voltagesConflict(
          handoff.voltageDrop.systemVoltageV,
          cls,
          resolvedSchematicVoltageV,
          schematicVoltageClass
        )
      ) {
        conflicts.push({
          source: 'voltageDrop',
          systemVoltageV: handoff.voltageDrop.systemVoltageV,
          voltageClass: cls,
        });
      }
    }
  }

  return {
    compatible: conflicts.length === 0,
    hasExistingSchematicVoltage,
    schematicVoltageV: resolvedSchematicVoltageV,
    schematicVoltageClass,
    conflicts,
    targetVoltageV: conflicts[0]?.systemVoltageV ?? null,
  };
}

/** Summe der Solarleistung aller `solar`- und `roofSolar`-Knoten im Schaltplan (`null`, wenn kein Modul vorhanden). */
export function schematicSolarWattsOf(nodes: readonly Node[]): number | null {
  const solarNodes = nodes.filter((n) => n.type === 'solar' || n.type === 'roofSolar');
  if (solarNodes.length === 0) return null;
  return solarNodes.reduce((sum, n) => {
    const w = typeof n.data?.watts === 'number' && Number.isFinite(n.data.watts) ? n.data.watts : 0;
    return sum + w;
  }, 0);
}

/**
 * Liest die aktuelle Solarleistung des gespeicherten Schaltplans leichtgewichtig
 * aus dem Browser-Speicher, ohne den gesamten Planer-Store (ELK/Dagre/AutoWire)
 * in andere Routen wie `/tools/dach/` zu bundeln.
 */
export function readPersistedSchematicSolarWatts(storage?: Pick<Storage, 'getItem'> | null): number | null {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return null;
  try {
    const raw = store.getItem(PLANNER_STORAGE_KEY) ?? store.getItem(LEGACY_PLANNER_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !isRecord(parsed.state)) return null;
    const nodes = parsed.state.nodes;
    if (!Array.isArray(nodes)) return null;
    return schematicSolarWattsOf(nodes as Node[]);
  } catch {
    return null;
  }
}

/** Prüft, ob ein `consumer`-Knoten eine Standheizung darstellt. */
export function isHeaterConsumerNode(node: Pick<Node, 'type' | 'data'>): boolean {
  return isHeaterConsumer(node);
}

export interface UndersizedMpptFinding {
  nodeId: string;
  label: string;
  ratedAmps: number;
  requiredAmps: number;
}

/**
 * Findet MPPT-Laderegler im Schaltplan, deren (gemeinsamer) Nenn-Ladestrom
 * (`data.amps`) für die übernommene Solarleistung bei der Systemspannung nicht
 * ausreicht.
 */
export function findUndersizedMpptControllers(
  nodes: readonly Node[],
  solarWatts: number,
  systemVoltageV: number
): UndersizedMpptFinding[] {
  if (
    !Number.isFinite(solarWatts) ||
    solarWatts <= 0 ||
    !Number.isFinite(systemVoltageV) ||
    systemVoltageV <= 0
  ) {
    return [];
  }
  const mpptNodes = nodes.filter((node) => node.type === 'mpptController');
  if (mpptNodes.length === 0) return [];

  const requiredAmps = Math.ceil((solarWatts / systemVoltageV) * 10) / 10;
  const totalRatedAmps = mpptNodes.reduce((sum, node) => {
    const rated = typeof node.data?.amps === 'number' && Number.isFinite(node.data.amps) ? node.data.amps : 0;
    return sum + Math.max(0, rated);
  }, 0);

  if (totalRatedAmps >= requiredAmps) {
    return [];
  }

  const perControllerRequiredAmps = Math.ceil((requiredAmps / mpptNodes.length) * 10) / 10;
  const findings: UndersizedMpptFinding[] = [];
  for (const node of mpptNodes) {
    const rated = typeof node.data?.amps === 'number' && Number.isFinite(node.data.amps) ? node.data.amps : 0;
    if (rated < perControllerRequiredAmps) {
      const label =
        typeof node.data?.label === 'string' && node.data.label.trim().length > 0
          ? node.data.label
          : 'MPPT-Laderegler';
      findings.push({
        nodeId: node.id,
        label,
        ratedAmps: rated,
        requiredAmps: perControllerRequiredAmps,
      });
    }
  }
  return findings;
}
