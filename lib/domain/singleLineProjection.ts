import type { CableEdgeData } from './cableEdgeData';
import { parseFusedBusbarSlotHandle } from './fusedBusbar';
import type { PlannerEdge, PlannerNode } from './graph';
import { getEdgeDomain } from '../electrical';
import { compareIds } from '../sortOrder';

export type SingleLineCableEdgeData = CableEdgeData & {
  /** Anzahl gebündelter Leiter für die DIN-EN-61082-Adernzahl-Kerbe (1, 2, 3 …). */
  singleLineConductorCount?: number;
  /** Kanonische Edge-IDs aus dem Store, die diese Einlinien-Kante repräsentiert. */
  singleLineBundledEdgeIds?: readonly string[];
  /** Kanonische Primärkante für Inspector und Selektion. */
  singleLinePrimaryEdgeId?: string;
};

export interface SingleLineProjection<
  E extends PlannerEdge<SingleLineCableEdgeData> = PlannerEdge<SingleLineCableEdgeData>,
> {
  /** Gebündelte Kanten (reine Lese-Ableitung, kanonische Store-Kanten bleiben unberührt). */
  edges: E[];
  /**
   * Knoten-IDs, die im Einlinien-Modus ausgeblendet werden (z. B. reine
   * Minus-Sammelschiene, wenn alle ihre Kanten in gepaarte Plus-Leitungen
   * gebündelt wurden).
   */
  hiddenNodeIds: ReadonlySet<string>;
  /** Jede kanonische Edge-ID (auch gebündelte Minus-Adern) → sichtbare Primär-ID. */
  edgeIdToPrimaryId: ReadonlyMap<string, string>;
  /** Jede sichtbare Primär-ID → alle kanonischen Edge-IDs im Bündel. */
  primaryIdToBundledIds: ReadonlyMap<string, readonly string[]>;
}

const SOLAR_NODE_TYPES = new Set(['solar', 'roofSolar']);

function isMinusHandle(handle: string | null | undefined): boolean {
  if (!handle) return false;
  const normalized = handle.toLowerCase();
  return (
    normalized.includes('minus') ||
    normalized === 'n' ||
    normalized === 'neutral' ||
    normalized === 'output_n'
  );
}

function isMinusEdge(edge: PlannerEdge<CableEdgeData>): boolean {
  return isMinusHandle(edge.sourceHandle) || isMinusHandle(edge.targetHandle);
}

function resolveDomain(
  edge: PlannerEdge<CableEdgeData>,
  nodeById: ReadonlyMap<string, PlannerNode>
): 'DC_12V' | 'AC_230V' | 'Solar' {
  const sourceType = nodeById.get(edge.source)?.type;
  const targetType = nodeById.get(edge.target)?.type;
  if ((sourceType && SOLAR_NODE_TYPES.has(sourceType)) || (targetType && SOLAR_NODE_TYPES.has(targetType))) {
    return 'Solar';
  }
  const stored = edge.data?.edgeDomain;
  if (stored === 'DC_12V' || stored === 'AC_230V' || stored === 'Solar') return stored;
  return getEdgeDomain(sourceType, targetType, edge.sourceHandle, edge.targetHandle);
}

function unorderedPairKey(a: string, b: string): string {
  return compareIds(a, b) <= 0 ? `${a}::${b}` : `${b}::${a}`;
}

function otherEndpoint(edge: PlannerEdge<CableEdgeData>, nodeId: string): string | null {
  if (edge.source === nodeId) return edge.target;
  if (edge.target === nodeId) return edge.source;
  return null;
}

function fusedBusbarSlotTags(
  edge: PlannerEdge<CableEdgeData>,
  nodeById: ReadonlyMap<string, PlannerNode>
): Map<string, string> {
  const tags = new Map<string, string>();
  const endpoints: Array<[string, string | null | undefined]> = [
    [edge.source, edge.sourceHandle],
    [edge.target, edge.targetHandle],
  ];
  for (const [nodeId, handle] of endpoints) {
    if (nodeById.get(nodeId)?.type !== 'fusedBusbar') continue;
    const parsed = parseFusedBusbarSlotHandle(handle);
    tags.set(nodeId, parsed ? `slot-${parsed.slot}` : 'main');
  }
  return tags;
}

function directDcPairKey(
  edge: PlannerEdge<CableEdgeData>,
  nodeById: ReadonlyMap<string, PlannerNode>
): string {
  const baseKey = unorderedPairKey(edge.source, edge.target);
  const slotTags = fusedBusbarSlotTags(edge, nodeById);
  if (slotTags.size === 0) return baseKey;
  const suffix = [...slotTags.entries()]
    .sort(([idA], [idB]) => compareIds(idA, idB))
    .map(([nodeId, tag]) => `${nodeId}:${tag}`)
    .join('|');
  return `${baseKey}|${suffix}`;
}

function hasConflictingFusedBusbarSlot(
  plusEdge: PlannerEdge<CableEdgeData>,
  minusEdge: PlannerEdge<CableEdgeData>,
  nodeById: ReadonlyMap<string, PlannerNode>
): boolean {
  const plusTags = fusedBusbarSlotTags(plusEdge, nodeById);
  if (plusTags.size === 0) return false;
  const minusTags = fusedBusbarSlotTags(minusEdge, nodeById);
  for (const [nodeId, plusTag] of plusTags.entries()) {
    const minusTag = minusTags.get(nodeId);
    if (minusTag !== undefined && minusTag !== plusTag) {
      return true;
    }
  }
  return false;
}

/**
 * Reine, deterministische Projektion des kanonischen Elektrikgraphen in die
 * Einlinien-Darstellung (DIN EN 61082).
 *
 * Verändert weder `nodes` noch `edges` im Store. Bündelt:
 *   1. Mehradrige AC-230V-Kanten zwischen denselben Knoten (Adernzahl ≥ 3: L/N/PE).
 *   2. Direkte DC-/Solar-Plus+Minus-Paare zwischen denselben Endknoten (Adernzahl 2;
 *      bei `fusedBusbar` nur bei übereinstimmender Slot-Nummer).
 *   3. Gepaarte Sammelschienen-Abgänge (`busbar-plus` / `busbar-minus` → Bauteil X).
 *   4. Verbraucher-Rückleiter (Minus-Schiene/Masse → Verbraucher) auf deren
 *      abgesicherte Plus-Zuleitung.
 *   5. Batterie-Hauptstrang-Rückleiter in die Minus-Sammelschiene auf den
 *      zugehörigen Hauptstrang-Plusleiter in die Plus-Sammelschiene.
 */
export function projectSingleLineGraph(
  nodes: readonly PlannerNode[],
  edges: readonly PlannerEdge<CableEdgeData>[]
): SingleLineProjection {
  const nodeById = new Map<string, PlannerNode>();
  for (const node of nodes) {
    nodeById.set(node.id, node);
  }

  const sortedEdges = [...edges].sort((a, b) => compareIds(a.id, b.id));
  const domainByEdgeId = new Map<string, 'DC_12V' | 'AC_230V' | 'Solar'>();
  for (const edge of sortedEdges) {
    domainByEdgeId.set(edge.id, resolveDomain(edge, nodeById));
  }

  // Sammelschienen-Paar erkennen: eine reine Minus-Busbar + eine Plus-Busbar.
  const busbars = nodes.filter((node) => node.type === 'busbar').sort((a, b) => compareIds(a.id, b.id));
  let plusBusbarId: string | null = null;
  let minusBusbarId: string | null = null;
  if (busbars.length >= 2) {
    for (const bar of busbars) {
      const incident = sortedEdges.filter((edge) => edge.source === bar.id || edge.target === bar.id);
      if (incident.length === 0) continue;
      const allMinus = incident.every((edge) => isMinusEdge(edge));
      const allPlus = incident.every((edge) => !isMinusEdge(edge));
      if (allMinus && !minusBusbarId) minusBusbarId = bar.id;
      else if (allPlus && !plusBusbarId) plusBusbarId = bar.id;
    }
  }

  const absorbedByPrimary = new Map<string, string[]>();
  const absorbedEdgeIds = new Set<string>();
  const acConductorCount = new Map<string, number>();

  const attachToPrimary = (primaryId: string, secondaryId: string): void => {
    if (primaryId === secondaryId || absorbedEdgeIds.has(secondaryId)) return;
    absorbedEdgeIds.add(secondaryId);
    const list = absorbedByPrimary.get(primaryId) ?? [];
    list.push(secondaryId);
    absorbedByPrimary.set(primaryId, list);
  };

  // 1. AC-230V-Kanten zwischen denselben Knoten bündeln (min. 3 Adern: L/N/PE).
  const acGroups = new Map<string, PlannerEdge<CableEdgeData>[]>();
  for (const edge of sortedEdges) {
    if (domainByEdgeId.get(edge.id) !== 'AC_230V') continue;
    const key = unorderedPairKey(edge.source, edge.target);
    const list = acGroups.get(key) ?? [];
    list.push(edge);
    acGroups.set(key, list);
  }
  for (const group of acGroups.values()) {
    const primary = group.find((edge) => !isMinusEdge(edge)) ?? group[0];
    if (!primary) continue;
    for (const edge of group) {
      if (edge.id !== primary.id) attachToPrimary(primary.id, edge.id);
    }
    acConductorCount.set(primary.id, Math.max(3, group.length));
  }

  // Hilfslisten für nicht-AC-Kanten
  const dcPlusEdges = sortedEdges.filter(
    (edge) => domainByEdgeId.get(edge.id) !== 'AC_230V' && !isMinusEdge(edge)
  );
  const dcMinusEdges = sortedEdges.filter(
    (edge) => domainByEdgeId.get(edge.id) !== 'AC_230V' && isMinusEdge(edge)
  );

  // 2. Direkte Plus+Minus-Paare zwischen denselben Endknoten (inkl. fusedBusbar-Slot-Abgleich).
  const plusByPair = new Map<string, PlannerEdge<CableEdgeData>[]>();
  for (const edge of dcPlusEdges) {
    const key = directDcPairKey(edge, nodeById);
    const list = plusByPair.get(key) ?? [];
    list.push(edge);
    plusByPair.set(key, list);
  }
  for (const minusEdge of dcMinusEdges) {
    const key = directDcPairKey(minusEdge, nodeById);
    const candidates = plusByPair.get(key);
    const primary = candidates?.find((candidate) => (absorbedByPrimary.get(candidate.id)?.length ?? 0) === 0);
    if (primary) {
      attachToPrimary(primary.id, minusEdge.id);
    }
  }

  // 3. Gepaarte Sammelschienen-Leitungen (X ↔ minusBusbar mit X ↔ plusBusbar).
  if (plusBusbarId && minusBusbarId) {
    const plusBusbarByOther = new Map<string, PlannerEdge<CableEdgeData>>();
    for (const plusEdge of dcPlusEdges) {
      const other = otherEndpoint(plusEdge, plusBusbarId);
      if (other && !plusBusbarByOther.has(other)) {
        plusBusbarByOther.set(other, plusEdge);
      }
    }
    for (const minusEdge of dcMinusEdges) {
      if (absorbedEdgeIds.has(minusEdge.id)) continue;
      const other = otherEndpoint(minusEdge, minusBusbarId);
      if (!other) continue;
      const companion = plusBusbarByOther.get(other);
      if (companion) {
        attachToPrimary(companion.id, minusEdge.id);
      }
    }
  }

  // 4. Verbraucher-Rückleiter auf die Plus-Zuleitung desselben Verbrauchers bündeln.
  const plusFeedByConsumer = new Map<string, PlannerEdge<CableEdgeData>>();
  for (const plusEdge of dcPlusEdges) {
    const targetNode = nodeById.get(plusEdge.target);
    if (targetNode?.type === 'consumer' && !plusFeedByConsumer.has(targetNode.id)) {
      plusFeedByConsumer.set(targetNode.id, plusEdge);
    }
  }
  for (const minusEdge of dcMinusEdges) {
    if (absorbedEdgeIds.has(minusEdge.id)) continue;
    const targetNode = nodeById.get(minusEdge.target);
    const sourceNode = nodeById.get(minusEdge.source);
    const consumerId =
      targetNode?.type === 'consumer'
        ? targetNode.id
        : sourceNode?.type === 'consumer'
          ? sourceNode.id
          : null;
    if (!consumerId) continue;
    const feed = plusFeedByConsumer.get(consumerId);
    if (feed && !hasConflictingFusedBusbarSlot(feed, minusEdge, nodeById)) {
      attachToPrimary(feed.id, minusEdge.id);
    }
  }

  // 5. Batterie-Hauptstrang-Rückleiter (shunt/battery → minusBusbar) mit
  //    Hauptstrang-Plusleiter (mainSwitch/battery → plusBusbar) bündeln.
  if (plusBusbarId && minusBusbarId) {
    const backbonePlusTypes = new Set(['battery', 'mainSwitch']);
    const backboneMinusTypes = new Set(['battery', 'shunt']);
    const primaryBackbonePlus = dcPlusEdges.find((edge) => {
      const other = otherEndpoint(edge, plusBusbarId);
      const otherType = other ? nodeById.get(other)?.type : undefined;
      return otherType !== undefined && backbonePlusTypes.has(otherType);
    });
    if (primaryBackbonePlus) {
      for (const minusEdge of dcMinusEdges) {
        if (absorbedEdgeIds.has(minusEdge.id)) continue;
        const other = otherEndpoint(minusEdge, minusBusbarId);
        const otherType = other ? nodeById.get(other)?.type : undefined;
        if (otherType && backboneMinusTypes.has(otherType)) {
          attachToPrimary(primaryBackbonePlus.id, minusEdge.id);
        }
      }
    }
  }

  // Ergebnis-Kanten und Mapping-Tabellen aufbauen.
  const edgeIdToPrimaryId = new Map<string, string>();
  const primaryIdToBundledIds = new Map<string, readonly string[]>();
  const projectedEdges: PlannerEdge<SingleLineCableEdgeData>[] = [];

  for (const edge of sortedEdges) {
    if (absorbedEdgeIds.has(edge.id)) continue;
    const absorbed = absorbedByPrimary.get(edge.id) ?? [];
    const bundledIds = [edge.id, ...absorbed];
    const conductorCount = acConductorCount.get(edge.id) ?? bundledIds.length;

    for (const bundledId of bundledIds) {
      edgeIdToPrimaryId.set(bundledId, edge.id);
    }
    primaryIdToBundledIds.set(edge.id, bundledIds);

    projectedEdges.push({
      ...edge,
      data: {
        ...edge.data,
        singleLineConductorCount: conductorCount,
        singleLineBundledEdgeIds: bundledIds,
        singleLinePrimaryEdgeId: edge.id,
      },
    });
  }

  // Minus-Sammelschiene nur ausblenden, wenn JEDE ihrer Kanten gebündelt wurde.
  const hiddenNodeIds = new Set<string>();
  if (minusBusbarId && plusBusbarId) {
    const remainingOnMinusBar = projectedEdges.some(
      (edge) => edge.source === minusBusbarId || edge.target === minusBusbarId
    );
    if (!remainingOnMinusBar) {
      hiddenNodeIds.add(minusBusbarId);
    }
  }

  return {
    edges: projectedEdges,
    hiddenNodeIds,
    edgeIdToPrimaryId,
    primaryIdToBundledIds,
  };
}

type ProjectionCacheEntry = {
  electricalRevision: number;
  nodeCount: number;
  edgeCount: number;
  edgesRef: readonly PlannerEdge<CableEdgeData>[];
  result: SingleLineProjection;
};

let projectionCache: ProjectionCacheEntry | null = null;
let projectionComputeCount = 0;

/** Memoisierte Einlinien-Projektion, gekeyt auf `electricalRevision`. */
export function getMemoizedSingleLineProjection(
  nodes: readonly PlannerNode[],
  edges: readonly PlannerEdge<CableEdgeData>[],
  electricalRevision: number
): SingleLineProjection {
  if (
    projectionCache &&
    projectionCache.electricalRevision === electricalRevision &&
    projectionCache.nodeCount === nodes.length &&
    projectionCache.edgeCount === edges.length &&
    projectionCache.edgesRef === edges
  ) {
    return projectionCache.result;
  }
  projectionComputeCount += 1;
  const result = projectSingleLineGraph(nodes, edges);
  projectionCache = {
    electricalRevision,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    edgesRef: edges,
    result,
  };
  return result;
}

/** Nur für Tests: Cache zurücksetzen und Berechnungszähler lesen. */
export function resetSingleLineProjectionCache(): void {
  projectionCache = null;
  projectionComputeCount = 0;
}

export function getSingleLineProjectionComputeCount(): number {
  return projectionComputeCount;
}
