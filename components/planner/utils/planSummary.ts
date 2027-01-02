import type { Edge, Node } from '@xyflow/react';

import { handlePolarity } from '../../../lib/domain/connectionPolicy';
import {
  parseFusedBusbarSlotHandle,
  readFusedBusbarSlot,
  readFusedBusbarSlots,
  type FusedBusbarSlotNumber,
} from '../../../lib/domain/fusedBusbar';
import { SOLAR_NODE_TYPES } from '../../../lib/domain/handleDomains';
import type { FuseType } from '../../../lib/shortCircuit';
import type { PlannerNodeType } from '../../nodes/types';

/**
 * Kanonische, typgeprüfte Knoten-Typen für Zusammenfassungen (Pinterest-Karten,
 * Stückliste und Forum-Eckdaten).
 *
 * Bewusst unter `components/planner/utils/` statt `lib/`, damit `PlannerNodeType`
 * und React-Flow-Typen verwendet werden können, ohne die `lib/`-Boundary
 * (`scripts/architecture/libBoundary.test.ts`) zu verletzen.
 */
const ELECTRIC_NON_SOLAR_SUMMARY_NODE_TYPES = [
  'battery',
  'powerstation',
  'inverter',
  'fuse',
  'fusedBusbar',
  'dcdcCharger',
] as const satisfies readonly PlannerNodeType[];

export const PINTEREST_ELECTRIC_SUMMARY_NODE_TYPES: readonly string[] = [
  ...ELECTRIC_NON_SOLAR_SUMMARY_NODE_TYPES,
  ...SOLAR_NODE_TYPES,
];

export const PINTEREST_WATER_SUMMARY_NODE_TYPES = [
  'freshWaterTank',
  'pump',
  'grayWaterTank',
  'boiler',
] as const satisfies readonly PlannerNodeType[];

export function isPlannerNodeType<T extends PlannerNodeType>(
  node: Pick<Node, 'type'> | undefined,
  type: T
): boolean {
  return node?.type === type;
}

export function isSolarNode(node: Pick<Node, 'type'> | undefined): boolean {
  return typeof node?.type === 'string' && SOLAR_NODE_TYPES.includes(node.type);
}

function positiveNumberField(data: unknown, key: string): number {
  if (!data || typeof data !== 'object') return 0;
  const raw = (data as Record<string, unknown>)[key];
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : 0;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  return 0;
}

export interface SolarSummary {
  count: number;
  totalWatts: number;
}

/**
 * Aggregiert alle Solarmodule (`SOLAR_NODE_TYPES`: `solar` und `roofSolar`).
 * Nutzt primär `watts` und fällt bei fehlender Wattangabe auf `(vmp || voltage) * amps` zurück.
 */
export function summarizeSolarNodes(nodes: readonly Node[]): SolarSummary {
  let count = 0;
  let totalWatts = 0;

  for (const node of nodes) {
    if (!isSolarNode(node)) continue;
    count += 1;
    const watts = positiveNumberField(node.data, 'watts');
    if (watts > 0) {
      totalWatts += watts;
      continue;
    }
    const vmp = positiveNumberField(node.data, 'vmp') || positiveNumberField(node.data, 'voltage');
    const amps = positiveNumberField(node.data, 'amps');
    if (vmp > 0 && amps > 0) {
      totalWatts += vmp * amps;
    }
  }

  return { count, totalWatts };
}

export interface DcdcChargerSummary {
  count: number;
  totalAmps: number;
}

/** Aggregiert alle Ladebooster (`dcdcCharger`) nach Stückzahl und Summenstrom in A. */
export function summarizeDcdcChargers(nodes: readonly Node[]): DcdcChargerSummary {
  let count = 0;
  let totalAmps = 0;

  for (const node of nodes) {
    if (!isPlannerNodeType(node, 'dcdcCharger')) continue;
    count += 1;
    totalAmps += positiveNumberField(node.data, 'amps');
  }

  return { count, totalAmps };
}

/** Zählt alle Wasserpumpen (`pump`). */
export function countWaterPumps(nodes: readonly Node[]): number {
  let count = 0;
  for (const node of nodes) {
    if (isPlannerNodeType(node, 'pump')) count += 1;
  }
  return count;
}

/** Zählt alle Warmwasser-Boiler (`boiler`). */
export function countWaterBoilers(nodes: readonly Node[]): number {
  let count = 0;
  for (const node of nodes) {
    if (isPlannerNodeType(node, 'boiler')) count += 1;
  }
  return count;
}

// Rückwärtskompatibilität für gespeicherte Legacy-Pläne, in denen der abgelöste
// Preset `blue-sea-st-blade-12` noch als `fuse`-Knoten gespeichert ist (Nachfolger: `bluesea-st-blade-12-dual`).
const DISTRIBUTOR_FUSE_PRESET_IDS: ReadonlySet<string> = new Set(['blue-sea-st-blade-12']);
const MULTI_CIRCUIT_FUSE_PATTERN = /\b\d+-fach\b|\b\d+\s+circuits?\b/;

function isDistributorFuseText(value: unknown): boolean {
  if (typeof value !== 'string' || value.trim() === '') return false;
  const normalized = value.toLowerCase();
  return (
    normalized.includes('kasten') ||
    normalized.includes('verteiler') ||
    normalized.includes('sicherungsblock') ||
    MULTI_CIRCUIT_FUSE_PATTERN.test(normalized)
  );
}

/**
 * Unterscheidet einen Sicherungsverteiler/Sicherungskasten (mehrere Abgänge,
 * bekanntes Verteiler-Preset oder entsprechende Bezeichnung/Modellangabe)
 * von einer einzelnen Inline-Sicherung.
 */
export function isDistributorFuseNode(node: Pick<Node, 'data'>, plusOutCount: number): boolean {
  if (plusOutCount > 1) return true;
  const data = node.data as Record<string, unknown> | undefined;
  const presetId = typeof data?.presetId === 'string' ? data.presetId.trim() : '';
  if (presetId !== '' && DISTRIBUTOR_FUSE_PRESET_IDS.has(presetId)) return true;
  return isDistributorFuseText(data?.label) || isDistributorFuseText(data?.model);
}

export interface OccupiedBusbarSlotFuse {
  nodeId: string;
  slot: FusedBusbarSlotNumber;
  ratingA: number;
  fuseType: FuseType | null;
}

export interface InlineFuseEntry {
  nodeId: string;
  ratingA: number | null;
  fuseType: unknown;
}

export interface FusedDcEdgeEntry {
  edgeId: string;
  source: string;
  target: string;
  ratingA: number;
  fuseType: unknown;
}

export interface AcProtectionEdgeEntry {
  edgeId: string;
  kind: 'rcbo' | 'mcb';
  ratingA: number;
}

export interface ProtectionSummary {
  occupiedFusedBusbarSlots: Map<string, Set<FusedBusbarSlotNumber>>;
  wiredFusedBusbarSlotEdgeIds: Set<string>;
  inlineFuseNodeIds: Set<string>;
  busbarSlotFuses: OccupiedBusbarSlotFuse[];
  inlineFuses: InlineFuseEntry[];
  fusedDcEdges: FusedDcEdgeEntry[];
  acProtectionEdges: AcProtectionEdgeEntry[];
  totalCount: number;
}

export interface ProtectionSummaryOptions {
  /**
   * Optionales Prädikat für Aufrufer mit bereits berechneter Kabeltabelle
   * (z. B. `bom.ts`), die `AC_230V` auch ohne explizites `edge.data.edgeDomain` kennen.
   */
  isAcEdge?: (edge: Edge) => boolean;
}

function readAcProtectionKind(data: Record<string, unknown> | undefined): 'rcbo' | 'mcb' | null {
  const raw = data?.acProtection;
  if (!raw || typeof raw !== 'object') return null;
  const kind = (raw as Record<string, unknown>).kind;
  return kind === 'rcbo' ? 'rcbo' : 'mcb';
}

function defaultIsAcEdge(edge: Edge): boolean {
  const data = edge.data as Record<string, unknown> | undefined;
  return data?.edgeDomain === 'AC_230V' || readAcProtectionKind(data) !== null;
}

/**
 * Ermittelt alle Schutzorgane eines Schaltplans konsistent für Stückliste (BOM)
 * und Pinterest-Zusammenfassung ohne Doppelzählung:
 *  - belegte `fusedBusbar`-Sicherungsplätze (über `lib/domain/fusedBusbar.ts`),
 *  - einzelne Inline-`fuse`-Knoten (keine Verteilerkästen),
 *  - DC-Kanten mit `fuseSize` (sofern nicht bereits über Inline-Sicherung oder
 *    verdrahteten `fusedBusbar`-Slot erfasst),
 *  - AC-Schutzorgane aus `edge.data.acProtection` (RCBO/MCB).
 */
export function collectProtectionSummary(
  nodes: readonly Node[],
  edges: readonly Edge[],
  options?: ProtectionSummaryOptions
): ProtectionSummary {
  const nodesMap = new Map(nodes.map((node) => [node.id, node]));
  const plusOutCountByNode = new Map<string, number>();
  const occupiedFusedBusbarSlots = new Map<string, Set<FusedBusbarSlotNumber>>();
  const wiredFusedBusbarSlotEdgeIds = new Set<string>();

  const markOccupiedFusedBusbarSlot = (
    node: Node | undefined,
    handleId: string | null | undefined,
    edgeId: string
  ) => {
    if (!isPlannerNodeType(node, 'fusedBusbar')) return;
    const parsed = parseFusedBusbarSlotHandle(handleId);
    if (!parsed) return;
    let slots = occupiedFusedBusbarSlots.get(node!.id);
    if (!slots) {
      slots = new Set<FusedBusbarSlotNumber>();
      occupiedFusedBusbarSlots.set(node!.id, slots);
    }
    slots.add(parsed.slot);
    const slotCfg = readFusedBusbarSlot(node!.data as Record<string, unknown> | undefined, parsed.slot);
    if (slotCfg.rating !== null) {
      wiredFusedBusbarSlotEdgeIds.add(edgeId);
    }
  };

  for (const edge of edges) {
    const edgeData = edge.data as Record<string, unknown> | undefined;
    if (edgeData?.edgeDomain !== 'AC_230V') {
      if (handlePolarity(edge.sourceHandle) === 'plus' || edge.sourceHandle === undefined) {
        plusOutCountByNode.set(edge.source, (plusOutCountByNode.get(edge.source) ?? 0) + 1);
      }
      markOccupiedFusedBusbarSlot(nodesMap.get(edge.source), edge.sourceHandle, edge.id);
      markOccupiedFusedBusbarSlot(nodesMap.get(edge.target), edge.targetHandle, edge.id);
    }
  }

  const inlineFuseNodeIds = new Set<string>();
  const inlineFuses: InlineFuseEntry[] = [];
  const busbarSlotFuses: OccupiedBusbarSlotFuse[] = [];

  for (const node of nodes) {
    if (isPlannerNodeType(node, 'fuse')) {
      const plusOut = plusOutCountByNode.get(node.id) ?? 0;
      if (!isDistributorFuseNode(node, plusOut)) {
        inlineFuseNodeIds.add(node.id);
        const rating = positiveNumberField(node.data, 'rating');
        inlineFuses.push({
          nodeId: node.id,
          ratingA: rating > 0 ? rating : null,
          fuseType: (node.data as Record<string, unknown> | undefined)?.fuseType,
        });
      }
      continue;
    }

    if (isPlannerNodeType(node, 'fusedBusbar')) {
      const occupied = occupiedFusedBusbarSlots.get(node.id);
      if (!occupied || occupied.size === 0) continue;
      for (const slot of readFusedBusbarSlots(node.data as Record<string, unknown> | undefined)) {
        if (!occupied.has(slot.slot)) continue;
        if (slot.rating !== null) {
          busbarSlotFuses.push({
            nodeId: node.id,
            slot: slot.slot,
            ratingA: slot.rating,
            fuseType: slot.fuseType,
          });
        }
      }
    }
  }

  const isAcEdge = options?.isAcEdge ?? defaultIsAcEdge;
  const fusedDcEdges: FusedDcEdgeEntry[] = [];
  const acProtectionEdges: AcProtectionEdgeEntry[] = [];

  for (const edge of edges) {
    const edgeData = edge.data as Record<string, unknown> | undefined;
    if (isAcEdge(edge)) {
      const acKind = readAcProtectionKind(edgeData);
      const acRating = positiveNumberField(edgeData, 'fuseSize');
      if (acKind !== null && acRating > 0) {
        acProtectionEdges.push({
          edgeId: edge.id,
          kind: acKind,
          ratingA: acRating,
        });
      }
      continue;
    }

    const edgeFuseA = positiveNumberField(edgeData, 'fuseSize');
    if (edgeFuseA > 0 && !inlineFuseNodeIds.has(edge.source) && !wiredFusedBusbarSlotEdgeIds.has(edge.id)) {
      fusedDcEdges.push({
        edgeId: edge.id,
        source: edge.source,
        target: edge.target,
        ratingA: edgeFuseA,
        fuseType: edgeData?.fuseType,
      });
    }
  }

  return {
    occupiedFusedBusbarSlots,
    wiredFusedBusbarSlotEdgeIds,
    inlineFuseNodeIds,
    busbarSlotFuses,
    inlineFuses,
    fusedDcEdges,
    acProtectionEdges,
    totalCount: busbarSlotFuses.length + inlineFuses.length + fusedDcEdges.length + acProtectionEdges.length,
  };
}
