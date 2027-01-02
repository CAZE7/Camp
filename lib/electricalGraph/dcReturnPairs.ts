/**
 * lib/electricalGraph/dcReturnPairs.ts — EINHEITLICHE ZUORDNUNG VON
 * DC-MINUS-RÜCKLEITERN ZU IHREN GEPAARTEN PLUS-ZULEITUNGEN.
 *
 * Warum dieses Modul existiert:
 * AutoWire (`lib/autoWire/sizing.ts`), die Verifikations-Engine
 * (`lib/verify/ampacity.ts`) und AutoFix (`lib/verify/autoFixPlan.ts`) brauchen
 * dieselbe, deterministische Wahrheit darüber, welche DC-Plus-Leitung(en) zu
 * welchem DC-Minus-Rückleiter gehören:
 *
 *   1. AutoWire muss bei jeder Querschnittsanhebung (Spannungsfall,
 *      Slot-Sicherung, Sicherungs-Machbarkeit, 1,6:1-Selektivität,
 *      Hauptschalter-Sync) die zugehörigen Rückleiter symmetrisch anheben.
 *   2. AMP-001 (`I_b ≤ I_n ≤ I_z`) und AMP-002 (`I_2 ≤ 1,45 · I_z`) müssen
 *      unabgesicherte DC-Minus-Rückleiter gegen das wirksame Schutzorgan ihres
 *      gepaarten Plus-Stromkreises prüfen — und bei unklarer/mehrdeutiger
 *      Zuordnung `UNVERIFIABLE` melden (Regel M, kein stilles `PASS`).
 *   3. AutoFix muss bei Querschnittserhöhungen auf Plus-Haupt- und Zweigleitungen
 *      auch Shunt-geführte und Split-Busbar-Rückleiter symmetrisch anheben.
 *
 * Abgrenzung:
 *   - Nur DC (`DC_12V`). Solar-Zuleitungen (`Solar`) und 230-V-AC (`AC_230V`)
 *     besitzen eigene Domänenregeln und bleiben hier bewusst außen vor.
 *   - Reine Masse-/Referenzverbindungen zu `ground`-Knoten werden als
 *     `reference-tie` markiert (`isGroundTie: true`) und brechen keine
 *     Shunt-/Sammelschienen-Durchgangsketten auf.
 *
 * Schicht (ADR 0008): reine Domäne, keine UI-/Store-/React-Flow-/Verify-Importe.
 */

import { ELECTRIC_NODE_TYPES, handlePolarity } from '../domain/connectionPolicy';
import { parseFusedBusbarSlotHandle } from '../domain/fusedBusbar';
import type { Edge, Node } from '../domain/graph';
import { edgeDomainOf } from '../domain/handleDomains';
import { compareIds } from '../sortOrder';

const ELECTRIC_TYPE_SET: ReadonlySet<string> = new Set(ELECTRIC_NODE_TYPES);

/** Zwei-Pol-Zweigklemmen (Verbraucher, Wandler, Lader) — keine Verteiler/Durchführungen. */
const BRANCH_TERMINAL_TYPES: ReadonlySet<string> = new Set([
  'consumer',
  'inverter',
  'mpptController',
  'acBatteryCharger',
  'charger',
  'dcdcCharger',
]);

/** DC-Quellenknoten. */
const DC_SOURCE_TYPES: ReadonlySet<string> = new Set(['battery', 'powerstation']);

/** Begründung der Zuordnung eines DC-Minus-Rückleiters. */
export type DcReturnPairReason =
  | 'direct-endpoints'
  | 'split-busbar-partner-direct'
  | 'branch-terminal'
  | 'pass-through-chain'
  | 'split-busbar-feeder'
  | 'source-shunt-feeder'
  | 'reference-tie'
  | 'unmatched'
  | 'ambiguous';

/** Aufgelöste Paarung für genau eine negative DC-Kante. */
export interface DcReturnPairEntry {
  readonly negativeEdgeId: string;
  /** Deterministisch sortierte IDs der zugeordneten positiven DC-Kanten. */
  readonly positiveEdgeIds: readonly string[];
  readonly reason: DcReturnPairReason;
  /** `true`, wenn mindestens ein Endknoten vom Typ `ground` ist. */
  readonly isGroundTie: boolean;
}

/** Vollständiges DC-Rückleiter-Paarungsmodell eines Plans. */
export interface DcReturnPairModel {
  /** Negative DC-Kanten-ID → aufgelöster Paarungseintrag. */
  readonly byNegativeEdgeId: ReadonlyMap<string, DcReturnPairEntry>;
  /** Positive DC-Kanten-ID → sortierte Liste zugeordneter negativer Rückleiter-IDs. */
  readonly negativeEdgeIdsByPositiveEdgeId: ReadonlyMap<string, readonly string[]>;
  /** Split-Busbar-Zuordnung: Minus-Sammelschiene → zugeordnete Plus-Sammelschiene (oder Fuse-Hub). */
  readonly plusBusbarByMinusBusbarId: ReadonlyMap<string, string>;
}

interface DcEdgeInfo {
  readonly edge: Edge;
  readonly id: string;
  readonly polarity: 'plus' | 'minus';
  readonly sourceId: string;
  readonly targetId: string;
  readonly sourceSide: string;
  readonly targetSide: string;
  readonly isGroundTie: boolean;
}

interface EndpointKey {
  readonly nodeId: string;
  readonly side: string;
}

function edgeDomainFor(edge: Edge, nodeById: ReadonlyMap<string, Node>): string {
  const stored = (edge.data as { edgeDomain?: unknown } | undefined)?.edgeDomain;
  if (stored === 'DC_12V' || stored === 'AC_230V' || stored === 'Solar') return stored;
  return edgeDomainOf(
    nodeById.get(edge.source)?.type,
    nodeById.get(edge.target)?.type,
    edge.sourceHandle,
    edge.targetHandle
  );
}

/**
 * Bestimmt die DC-Anschlussseite eines Ports, damit mehrseitige Wandler
 * (`dcdcCharger`, `powerstation`) niemals Eingangs- und Ausgangskreise
 * kreuzweise paaren.
 */
function portSide(nodeType: string | undefined, handleId: string | null | undefined): string {
  if (nodeType === 'powerstation' || nodeType === 'dcdcCharger') {
    if (handleId === 'dc_in_plus' || handleId === 'dc_in_minus') return 'dc_in';
    if (handleId === 'dc_out_plus' || handleId === 'dc_out_minus') return 'dc_out';
    return 'default';
  }
  if (nodeType === 'fusedBusbar') {
    const slot = parseFusedBusbarSlotHandle(handleId);
    if (slot) return `slot-${slot.slot}`;
    return 'main';
  }
  return 'default';
}

function sideCompatible(nodeType: string | undefined, sideA: string, sideB: string): boolean {
  if (sideA === sideB) return true;
  // Auf einem `fusedBusbar` liegen `minus` und `slot-N-minus` elektrisch auf
  // derselben Minus-Schiene: eine Last an `slot-1-plus` darf auf `minus` zurückführen.
  if (nodeType === 'fusedBusbar') return true;
  return false;
}

function otherEnd(info: DcEdgeInfo, nodeId: string): EndpointKey {
  if (info.sourceId === nodeId) {
    return { nodeId: info.targetId, side: info.targetSide };
  }
  return { nodeId: info.sourceId, side: info.sourceSide };
}

function sideAt(info: DcEdgeInfo, nodeId: string): string {
  return info.sourceId === nodeId ? info.sourceSide : info.targetSide;
}

function uniqueSorted(ids: Iterable<string>): string[] {
  return [...new Set(ids)].sort(compareIds);
}

function buildAdjacency(edges: readonly DcEdgeInfo[]): Map<string, DcEdgeInfo[]> {
  const map = new Map<string, DcEdgeInfo[]>();
  for (const edge of edges) {
    for (const nodeId of [edge.sourceId, edge.targetId]) {
      const list = map.get(nodeId);
      if (list) list.push(edge);
      else map.set(nodeId, [edge]);
    }
  }
  for (const list of map.values()) {
    list.sort((a, b) => compareIds(a.id, b.id));
  }
  return map;
}

/**
 * Verfolgt eine lineare Durchgangskette ab `(startEdge, fromNodeId)` durch
 * reine Durchgangsknoten (`passthroughTypes`, Grad 2 im jeweiligen Teilgraphen).
 */
function traceChainFrom(
  startEdge: DcEdgeInfo,
  startNodeId: string,
  adj: ReadonlyMap<string, readonly DcEdgeInfo[]>,
  nodeById: ReadonlyMap<string, Node>,
  passthroughTypes: ReadonlySet<string>
): { end: EndpointKey; edgeIds: string[] } {
  const visitedEdges = new Set<string>([startEdge.id]);
  const edgeIds: string[] = [startEdge.id];
  let currentEnd = otherEnd(startEdge, startNodeId);

  while (true) {
    const node = nodeById.get(currentEnd.nodeId);
    if (!node || !passthroughTypes.has(node.type ?? '')) break;
    const incident = adj.get(currentEnd.nodeId) ?? [];
    if (incident.length !== 2) break;
    const nextEdge = incident.find((candidate) => !visitedEdges.has(candidate.id));
    if (!nextEdge) break;
    visitedEdges.add(nextEdge.id);
    edgeIds.push(nextEdge.id);
    currentEnd = otherEnd(nextEdge, currentEnd.nodeId);
  }

  return { end: currentEnd, edgeIds };
}

/**
 * Findet alle über positive DC-Kanten erreichbaren 2-Pol-Knoten ausgehend von
 * einem positiven Verteilerknoten (`busbar` oder `fuse`), ohne durch andere
 * Batterien/Quellen oder Wandler hindurchzulaufen.
 */
function collectPositiveReachableTwoPoleNodes(
  startNodeId: string,
  plusAdj: ReadonlyMap<string, readonly DcEdgeInfo[]>,
  nodeById: ReadonlyMap<string, Node>
): Set<string> {
  const reachedTwoPole = new Set<string>();
  const visited = new Set<string>([startNodeId]);
  const queue: string[] = [startNodeId];
  let head = 0;

  while (head < queue.length) {
    const current = queue[head++]!;
    const incident = plusAdj.get(current) ?? [];
    for (const edge of incident) {
      const nextId = edge.sourceId === current ? edge.targetId : edge.sourceId;
      if (visited.has(nextId)) continue;
      visited.add(nextId);
      const nextType = nodeById.get(nextId)?.type ?? '';
      if (
        DC_SOURCE_TYPES.has(nextType) ||
        BRANCH_TERMINAL_TYPES.has(nextType) ||
        nextType === 'fusedBusbar' ||
        nextType === 'electroblock'
      ) {
        reachedTwoPole.add(nextId);
        // Nicht durch Quellen/Lasten/Wandler weiterlaufen.
        continue;
      }
      if (nextType === 'mainSwitch' || nextType === 'fuse') {
        queue.push(nextId);
      }
    }
  }
  return reachedTwoPole;
}

/**
 * Sammelt alle 2-Pol-Knoten, die an eine Minus-Sammelschiene `minusBusbarId`
 * (direkt oder über einen `shunt`) angebunden sind.
 */
function collectMinusConnectedTwoPoleNodes(
  minusBusbarId: string,
  minusAdj: ReadonlyMap<string, readonly DcEdgeInfo[]>,
  nodeById: ReadonlyMap<string, Node>
): Set<string> {
  const reached = new Set<string>();
  const visited = new Set<string>([minusBusbarId]);
  const queue: string[] = [minusBusbarId];
  let head = 0;

  while (head < queue.length) {
    const current = queue[head++]!;
    const incident = minusAdj.get(current) ?? [];
    for (const edge of incident) {
      const nextId = edge.sourceId === current ? edge.targetId : edge.sourceId;
      if (visited.has(nextId)) continue;
      visited.add(nextId);
      const nextType = nodeById.get(nextId)?.type ?? '';
      if (
        DC_SOURCE_TYPES.has(nextType) ||
        BRANCH_TERMINAL_TYPES.has(nextType) ||
        nextType === 'fusedBusbar' ||
        nextType === 'electroblock'
      ) {
        reached.add(nextId);
        continue;
      }
      if (nextType === 'shunt') {
        queue.push(nextId);
      }
    }
  }
  return reached;
}

/**
 * Ermittelt für jede reine Minus-Sammelschiene (`busbar` ohne Plus-Kanten)
 * ihren eindeutigen Plus-Partner (bevorzugt reine Plus-`busbar`, sonst ein
 * Plus-`fuse`-Verteiler mit ≥ 2 Kanten). Bei Gleichstand bleibt der Partner
 * als mehrdeutig markiert (`ambiguousMinusBusbars`).
 */
function resolveSplitBusbarPartners(
  nodes: readonly Node[],
  plusAdj: ReadonlyMap<string, readonly DcEdgeInfo[]>,
  minusAdj: ReadonlyMap<string, readonly DcEdgeInfo[]>,
  nodeById: ReadonlyMap<string, Node>
): {
  plusBusbarByMinusBusbarId: Map<string, string>;
  ambiguousMinusBusbars: Set<string>;
} {
  const plusBusbarByMinusBusbarId = new Map<string, string>();
  const ambiguousMinusBusbars = new Set<string>();

  const minusOnlyBusbars = nodes
    .filter((node) => {
      if (node.type !== 'busbar') return false;
      const hasMinus = (minusAdj.get(node.id)?.length ?? 0) > 0;
      const hasPlus = (plusAdj.get(node.id)?.length ?? 0) > 0;
      return hasMinus && !hasPlus;
    })
    .sort((a, b) => compareIds(a.id, b.id));

  if (minusOnlyBusbars.length === 0) {
    return { plusBusbarByMinusBusbarId, ambiguousMinusBusbars };
  }

  const plusOnlyBusbars = nodes
    .filter((node) => {
      if (node.type !== 'busbar') return false;
      const hasPlus = (plusAdj.get(node.id)?.length ?? 0) > 0;
      const hasMinus = (minusAdj.get(node.id)?.length ?? 0) > 0;
      return hasPlus && !hasMinus;
    })
    .sort((a, b) => compareIds(a.id, b.id));

  const plusFuseHubs = nodes
    .filter((node) => node.type === 'fuse' && (plusAdj.get(node.id)?.length ?? 0) >= 2)
    .sort((a, b) => compareIds(a.id, b.id));

  const plusReachById = new Map<string, Set<string>>();
  for (const candidate of [...plusOnlyBusbars, ...plusFuseHubs]) {
    plusReachById.set(candidate.id, collectPositiveReachableTwoPoleNodes(candidate.id, plusAdj, nodeById));
  }

  const pickPartner = (
    minusNodes: Set<string>,
    candidates: readonly Node[]
  ): { kind: 'ambiguous' } | { kind: 'matched'; id: string } | { kind: 'none' } => {
    let bestScore = 0;
    const winners: string[] = [];
    for (const candidate of candidates) {
      const plusNodes = plusReachById.get(candidate.id);
      if (!plusNodes) continue;
      let score = 0;
      for (const id of minusNodes) {
        if (plusNodes.has(id)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        winners.length = 0;
        winners.push(candidate.id);
      } else if (score > 0 && score === bestScore) {
        winners.push(candidate.id);
      }
    }
    if (bestScore === 0) return { kind: 'none' };
    if (winners.length > 1) return { kind: 'ambiguous' };
    return { kind: 'matched', id: winners[0]! };
  };

  for (const minusBusbar of minusOnlyBusbars) {
    const minusNodes = collectMinusConnectedTwoPoleNodes(minusBusbar.id, minusAdj, nodeById);
    if (minusNodes.size === 0) continue;

    // Bevorzugt reine Plus-Sammelschiene; nur falls keine passt, auf Fuse-Hub ausweichen.
    const busbarPick = pickPartner(minusNodes, plusOnlyBusbars);
    if (busbarPick.kind === 'ambiguous') {
      ambiguousMinusBusbars.add(minusBusbar.id);
      continue;
    }
    if (busbarPick.kind === 'matched') {
      plusBusbarByMinusBusbarId.set(minusBusbar.id, busbarPick.id);
      continue;
    }

    const fusePick = pickPartner(minusNodes, plusFuseHubs);
    if (fusePick.kind === 'ambiguous') {
      ambiguousMinusBusbars.add(minusBusbar.id);
    } else if (fusePick.kind === 'matched') {
      plusBusbarByMinusBusbarId.set(minusBusbar.id, fusePick.id);
    }
  }

  return { plusBusbarByMinusBusbarId, ambiguousMinusBusbars };
}

/**
 * Findet alle positiven DC-Kantenketten zwischen zwei logischen Endpunkten
 * `(endA, endB)`, wobei `mainSwitch` und (optional) Grad-2-`fuse`-Knoten
 * als Durchgang durchlaufen werden.
 */
function findPositiveChainsBetween(
  endA: EndpointKey,
  endB: EndpointKey,
  plusAdj: ReadonlyMap<string, readonly DcEdgeInfo[]>,
  nodeById: ReadonlyMap<string, Node>,
  passthroughTypes: ReadonlySet<string>
): string[][] {
  const results: string[][] = [];
  const startEdges = plusAdj.get(endA.nodeId) ?? [];
  const nodeAType = nodeById.get(endA.nodeId)?.type;
  const nodeBType = nodeById.get(endB.nodeId)?.type;

  for (const startEdge of startEdges) {
    const startSide = sideAt(startEdge, endA.nodeId);
    if (!sideCompatible(nodeAType, startSide, endA.side)) continue;
    const traced = traceChainFrom(startEdge, endA.nodeId, plusAdj, nodeById, passthroughTypes);
    if (traced.end.nodeId === endB.nodeId && sideCompatible(nodeBType, traced.end.side, endB.side)) {
      results.push(uniqueSorted(traced.edgeIds));
    }
  }
  return results;
}

/**
 * Findet positive Kanten, die direkt (ohne Zwischenknoten) dieselben beiden
 * Endknoten mit kompatiblen Anschlussseiten verbinden.
 */
function findDirectPositiveMatches(
  neg: DcEdgeInfo,
  plusAdj: ReadonlyMap<string, readonly DcEdgeInfo[]>,
  nodeById: ReadonlyMap<string, Node>
): DcEdgeInfo[] {
  const srcType = nodeById.get(neg.sourceId)?.type;
  const tgtType = nodeById.get(neg.targetId)?.type;
  const candidates = plusAdj.get(neg.sourceId) ?? [];
  const matches: DcEdgeInfo[] = [];

  for (const pos of candidates) {
    const sameOrder =
      pos.sourceId === neg.sourceId &&
      pos.targetId === neg.targetId &&
      sideCompatible(srcType, pos.sourceSide, neg.sourceSide) &&
      sideCompatible(tgtType, pos.targetSide, neg.targetSide);
    const reverseOrder =
      pos.sourceId === neg.targetId &&
      pos.targetId === neg.sourceId &&
      sideCompatible(srcType, pos.targetSide, neg.sourceSide) &&
      sideCompatible(tgtType, pos.sourceSide, neg.targetSide);
    if (sameOrder || reverseOrder) {
      matches.push(pos);
    }
  }
  return matches;
}

/**
 * Sammelt alle positiven DC-Kanten, die an einer 2-Pol-Zweigklemme
 * `(nodeId, side)` anliegen.
 */
function findPositiveBranchEdgesAt(
  nodeId: string,
  side: string,
  plusAdj: ReadonlyMap<string, readonly DcEdgeInfo[]>,
  nodeById: ReadonlyMap<string, Node>
): DcEdgeInfo[] {
  const nodeType = nodeById.get(nodeId)?.type;
  const incident = plusAdj.get(nodeId) ?? [];
  return incident.filter((pos) => sideCompatible(nodeType, sideAt(pos, nodeId), side));
}

/**
 * Prüft, ob ausgehend von einer positiven Kante `startEdge` (Richtung weg von
 * `sourceNodeId`) alle angegebenen Ziel-Knoten (Lasten/Wandler) über positive
 * Durchgänge (`mainSwitch`, `fuse`, `busbar`, `fusedBusbar`, `electroblock`)
 * erreichbar sind.
 */
function positiveBranchReachesTargets(
  startEdge: DcEdgeInfo,
  sourceNodeId: string,
  targets: ReadonlySet<string>,
  plusAdj: ReadonlyMap<string, readonly DcEdgeInfo[]>,
  nodeById: ReadonlyMap<string, Node>
): boolean {
  if (targets.size === 0) return false;
  const firstNext = startEdge.sourceId === sourceNodeId ? startEdge.targetId : startEdge.sourceId;
  const visited = new Set<string>([sourceNodeId, firstNext]);
  const queue: string[] = [firstNext];
  let head = 0;

  while (head < queue.length) {
    const current = queue[head++]!;
    const currentType = nodeById.get(current)?.type ?? '';
    if (
      currentType === 'mainSwitch' ||
      currentType === 'fuse' ||
      currentType === 'busbar' ||
      currentType === 'fusedBusbar' ||
      currentType === 'electroblock'
    ) {
      const incident = plusAdj.get(current) ?? [];
      for (const edge of incident) {
        const next = edge.sourceId === current ? edge.targetId : edge.sourceId;
        if (visited.has(next)) continue;
        visited.add(next);
        queue.push(next);
      }
    }
  }

  for (const targetId of targets) {
    if (!visited.has(targetId)) return false;
  }
  return true;
}

/**
 * Löst für alle negativen DC-Leitungen (`DC_12V`) im Plan ihre gepaarten
 * positiven DC-Zuleitungen auf.
 *
 * Deterministisch, rein funktional, frei von Geometrie- oder UI-Abhängigkeiten.
 */
export function resolveDcReturnPairs(nodes: readonly Node[], edges: readonly Edge[]): DcReturnPairModel {
  const nodeById = new Map<string, Node>();
  for (const node of nodes) {
    nodeById.set(node.id, node);
  }

  const positiveEdges: DcEdgeInfo[] = [];
  const negativeEdges: DcEdgeInfo[] = [];
  const groundTieEdges: DcEdgeInfo[] = [];

  for (const edge of edges) {
    const srcNode = nodeById.get(edge.source);
    const tgtNode = nodeById.get(edge.target);
    if (!srcNode || !tgtNode) continue;
    if (!ELECTRIC_TYPE_SET.has(srcNode.type ?? '') || !ELECTRIC_TYPE_SET.has(tgtNode.type ?? '')) continue;
    if (edgeDomainFor(edge, nodeById) !== 'DC_12V') continue;

    const srcPol = handlePolarity(edge.sourceHandle);
    const tgtPol = handlePolarity(edge.targetHandle);
    if (srcPol !== tgtPol || (srcPol !== 'plus' && srcPol !== 'minus')) continue;

    const isGroundTie = srcNode.type === 'ground' || tgtNode.type === 'ground';
    const info: DcEdgeInfo = {
      edge,
      id: edge.id,
      polarity: srcPol,
      sourceId: edge.source,
      targetId: edge.target,
      sourceSide: portSide(srcNode.type, edge.sourceHandle),
      targetSide: portSide(tgtNode.type, edge.targetHandle),
      isGroundTie,
    };

    if (srcPol === 'plus') {
      positiveEdges.push(info);
    } else if (isGroundTie) {
      groundTieEdges.push(info);
    } else {
      negativeEdges.push(info);
    }
  }

  positiveEdges.sort((a, b) => compareIds(a.id, b.id));
  negativeEdges.sort((a, b) => compareIds(a.id, b.id));
  groundTieEdges.sort((a, b) => compareIds(a.id, b.id));

  const plusAdj = buildAdjacency(positiveEdges);
  const minusAdj = buildAdjacency(negativeEdges);

  const { plusBusbarByMinusBusbarId, ambiguousMinusBusbars } = resolveSplitBusbarPartners(
    nodes,
    plusAdj,
    minusAdj,
    nodeById
  );

  const byNegativeEdgeId = new Map<string, DcReturnPairEntry>();
  const posToNegSets = new Map<string, Set<string>>();

  const record = (entry: DcReturnPairEntry): void => {
    byNegativeEdgeId.set(entry.negativeEdgeId, entry);
    for (const posId of entry.positiveEdgeIds) {
      let set = posToNegSets.get(posId);
      if (!set) {
        set = new Set<string>();
        posToNegSets.set(posId, set);
      }
      set.add(entry.negativeEdgeId);
    }
  };

  // 1. Masse-/Referenzverbindungen (ground)
  for (const tie of groundTieEdges) {
    record({
      negativeEdgeId: tie.id,
      positiveEdgeIds: [],
      reason: 'reference-tie',
      isGroundTie: true,
    });
  }

  const PLUS_PASSTHROUGH_ALL = new Set<string>(['mainSwitch', 'fuse']);
  const PLUS_PASSTHROUGH_SWITCH = new Set<string>(['mainSwitch']);
  const MINUS_PASSTHROUGH_SHUNT = new Set<string>(['shunt']);

  const mapMinusEndpointToLogicalPlus = (ep: EndpointKey): EndpointKey | 'ambiguous' => {
    if (ambiguousMinusBusbars.has(ep.nodeId)) return 'ambiguous';
    const partner = plusBusbarByMinusBusbarId.get(ep.nodeId);
    if (partner !== undefined) {
      return { nodeId: partner, side: 'default' };
    }
    return ep;
  };

  for (const neg of negativeEdges) {
    // 2. Direkter Endpunkt-Treffer: gleiche (nodeA, sideA) <-> (nodeB, sideB)
    const directMatches = findDirectPositiveMatches(neg, plusAdj, nodeById);
    if (directMatches.length > 0) {
      record({
        negativeEdgeId: neg.id,
        positiveEdgeIds: uniqueSorted(directMatches.map((m) => m.id)),
        reason: 'direct-endpoints',
        isGroundTie: false,
      });
      continue;
    }

    // 3. Direkter Treffer nach Split-Busbar-Abbildung (z. B. charger-2 → busbar-minus ↔ charger-2 → busbar-plus)
    const logicalSource = mapMinusEndpointToLogicalPlus({ nodeId: neg.sourceId, side: neg.sourceSide });
    const logicalTarget = mapMinusEndpointToLogicalPlus({ nodeId: neg.targetId, side: neg.targetSide });
    if (logicalSource === 'ambiguous' || logicalTarget === 'ambiguous') {
      record({
        negativeEdgeId: neg.id,
        positiveEdgeIds: [],
        reason: 'ambiguous',
        isGroundTie: false,
      });
      continue;
    }

    const usedSplitPartner = logicalSource.nodeId !== neg.sourceId || logicalTarget.nodeId !== neg.targetId;
    if (usedSplitPartner) {
      const splitDirectChains = findPositiveChainsBetween(
        logicalSource,
        logicalTarget,
        plusAdj,
        nodeById,
        PLUS_PASSTHROUGH_SWITCH
      );
      if (splitDirectChains.length === 1) {
        record({
          negativeEdgeId: neg.id,
          positiveEdgeIds: splitDirectChains[0]!,
          reason: 'split-busbar-partner-direct',
          isGroundTie: false,
        });
        continue;
      }
      if (splitDirectChains.length > 1) {
        record({
          negativeEdgeId: neg.id,
          positiveEdgeIds: uniqueSorted(splitDirectChains.flat()),
          reason: 'ambiguous',
          isGroundTie: false,
        });
        continue;
      }
    }

    // 4. Zweig-Rückleiter an einer 2-Pol-Zweigklemme (Verbraucher, Wechselrichter, Laderegler, …)
    const srcType = nodeById.get(neg.sourceId)?.type ?? '';
    const tgtType = nodeById.get(neg.targetId)?.type ?? '';
    const branchEndpoint: EndpointKey | null = BRANCH_TERMINAL_TYPES.has(tgtType)
      ? { nodeId: neg.targetId, side: neg.targetSide }
      : BRANCH_TERMINAL_TYPES.has(srcType)
        ? { nodeId: neg.sourceId, side: neg.sourceSide }
        : null;

    if (branchEndpoint !== null) {
      const branchPositives = findPositiveBranchEdgesAt(
        branchEndpoint.nodeId,
        branchEndpoint.side,
        plusAdj,
        nodeById
      );
      if (branchPositives.length === 1) {
        record({
          negativeEdgeId: neg.id,
          positiveEdgeIds: [branchPositives[0]!.id],
          reason: 'branch-terminal',
          isGroundTie: false,
        });
        continue;
      }
      if (branchPositives.length > 1) {
        // Bei mehreren Plus-Kanten am selben Zweigknoten (z. B. dcdcCharger mit
        // Legacy-`plus`-Handles ohne dc_in/dc_out) nur matchen, wenn genau eine
        // nicht bereits direkt gepaart ist; sonst mehrdeutig.
        record({
          negativeEdgeId: neg.id,
          positiveEdgeIds: uniqueSorted(branchPositives.map((p) => p.id)),
          reason: 'ambiguous',
          isGroundTie: false,
        });
        continue;
      }
      // Keine positive Kante am Zweigknoten → offener Rückleiter (`unmatched`)
      record({
        negativeEdgeId: neg.id,
        positiveEdgeIds: [],
        reason: 'unmatched',
        isGroundTie: false,
      });
      continue;
    }

    // 5. Durchgangskette über `shunt` (z. B. battery → shunt → fusedBusbar oder battery → shunt → busbar-minus)
    const chainEndA = traceChainFrom(neg, neg.targetId, minusAdj, nodeById, MINUS_PASSTHROUGH_SHUNT).end;
    const chainEndB = traceChainFrom(neg, neg.sourceId, minusAdj, nodeById, MINUS_PASSTHROUGH_SHUNT).end;
    const mappedEndA = mapMinusEndpointToLogicalPlus(chainEndA);
    const mappedEndB = mapMinusEndpointToLogicalPlus(chainEndB);

    if (mappedEndA === 'ambiguous' || mappedEndB === 'ambiguous') {
      record({
        negativeEdgeId: neg.id,
        positiveEdgeIds: [],
        reason: 'ambiguous',
        isGroundTie: false,
      });
      continue;
    }

    const usedChainSplit = mappedEndA.nodeId !== chainEndA.nodeId || mappedEndB.nodeId !== chainEndB.nodeId;
    const endAType = nodeById.get(mappedEndA.nodeId)?.type ?? '';
    const endBType = nodeById.get(mappedEndB.nodeId)?.type ?? '';
    const chainPassthrough =
      BRANCH_TERMINAL_TYPES.has(endAType) || BRANCH_TERMINAL_TYPES.has(endBType)
        ? PLUS_PASSTHROUGH_SWITCH
        : PLUS_PASSTHROUGH_ALL;
    const feederChains = findPositiveChainsBetween(
      mappedEndA,
      mappedEndB,
      plusAdj,
      nodeById,
      chainPassthrough
    );
    if (feederChains.length === 1) {
      record({
        negativeEdgeId: neg.id,
        positiveEdgeIds: feederChains[0]!,
        reason: usedChainSplit ? 'split-busbar-feeder' : 'pass-through-chain',
        isGroundTie: false,
      });
      continue;
    }
    if (feederChains.length > 1) {
      record({
        negativeEdgeId: neg.id,
        positiveEdgeIds: uniqueSorted(feederChains.flat()),
        reason: 'ambiguous',
        isGroundTie: false,
      });
      continue;
    }

    // 6. Quell-Shunt-Hauptstrang ohne Minus-Sammelschiene (z. B. healthyDcPlan:
    //    bat1- → shunt1 → load1- bei bat1+ → fuse1 → load1+)
    const sourceEnd: EndpointKey | null =
      DC_SOURCE_TYPES.has(srcType) && tgtType === 'shunt'
        ? { nodeId: neg.sourceId, side: neg.sourceSide }
        : DC_SOURCE_TYPES.has(tgtType) && srcType === 'shunt'
          ? { nodeId: neg.targetId, side: neg.targetSide }
          : null;

    if (sourceEnd !== null) {
      const shuntId = sourceEnd.nodeId === neg.sourceId ? neg.targetId : neg.sourceId;
      const shuntNeighbors = collectMinusConnectedTwoPoleNodes(shuntId, minusAdj, nodeById);
      shuntNeighbors.delete(sourceEnd.nodeId);

      const sourcePosEdges = findPositiveBranchEdgesAt(sourceEnd.nodeId, sourceEnd.side, plusAdj, nodeById);
      const matchingFeeders: string[][] = [];
      for (const posStart of sourcePosEdges) {
        if (positiveBranchReachesTargets(posStart, sourceEnd.nodeId, shuntNeighbors, plusAdj, nodeById)) {
          const traced = traceChainFrom(
            posStart,
            sourceEnd.nodeId,
            plusAdj,
            nodeById,
            PLUS_PASSTHROUGH_SWITCH
          );
          matchingFeeders.push(uniqueSorted(traced.edgeIds));
        }
      }

      if (matchingFeeders.length === 1) {
        record({
          negativeEdgeId: neg.id,
          positiveEdgeIds: matchingFeeders[0]!,
          reason: 'source-shunt-feeder',
          isGroundTie: false,
        });
        continue;
      }
      if (matchingFeeders.length > 1) {
        record({
          negativeEdgeId: neg.id,
          positiveEdgeIds: uniqueSorted(matchingFeeders.flat()),
          reason: 'ambiguous',
          isGroundTie: false,
        });
        continue;
      }
    }

    // 6b. Parallele Quellen an einem gemeinsamen Shunt (z. B. b1-, b2- → shunt → busM
    //     bei b1+, b2+ → mainSwitch → busP): Die gemeinsame Plus-Sammelleitung
    //     (Schnittmenge aller einfachen Plus-Pfade von jeder Quelle zum Ziel) bildet
    //     den gepaarten positiven Hauptstrang für `shunt → busM`.
    const shuntSideId = srcType === 'shunt' ? neg.sourceId : tgtType === 'shunt' ? neg.targetId : null;
    if (shuntSideId !== null && sourceEnd === null) {
      const loadSideEndpoint: EndpointKey =
        shuntSideId === neg.sourceId
          ? { nodeId: neg.targetId, side: neg.targetSide }
          : { nodeId: neg.sourceId, side: neg.sourceSide };
      const mappedLoadEnd = mapMinusEndpointToLogicalPlus(loadSideEndpoint);
      if (mappedLoadEnd === 'ambiguous') {
        record({
          negativeEdgeId: neg.id,
          positiveEdgeIds: [],
          reason: 'ambiguous',
          isGroundTie: false,
        });
        continue;
      }
      const otherShuntNeighbors = (minusAdj.get(shuntSideId) ?? [])
        .filter((e) => e.id !== neg.id)
        .map((e) => (e.sourceId === shuntSideId ? e.targetId : e.sourceId))
        .filter((nid) => nodeById.get(nid)?.type !== 'ground');
      const uniqueSources = uniqueSorted(otherShuntNeighbors);
      if (
        uniqueSources.length >= 2 &&
        uniqueSources.every((nid) => DC_SOURCE_TYPES.has(nodeById.get(nid)?.type ?? ''))
      ) {
        const findMergePaths = (srcId: string, target: EndpointKey): string[][] => {
          const results: string[][] = [];
          const visited = new Set<string>([srcId]);
          const dfs = (currentId: string, path: string[]): void => {
            for (const edge of plusAdj.get(currentId) ?? []) {
              const next = otherEnd(edge, currentId);
              if (next.nodeId === target.nodeId && (target.side === null || next.side === target.side)) {
                results.push([...path, edge.id]);
                continue;
              }
              if (visited.has(next.nodeId)) continue;
              const nextType = nodeById.get(next.nodeId)?.type ?? '';
              if (!PLUS_PASSTHROUGH_ALL.has(nextType)) continue;
              visited.add(next.nodeId);
              dfs(next.nodeId, [...path, edge.id]);
              visited.delete(next.nodeId);
            }
          };
          dfs(srcId, []);
          return results;
        };

        const allPathsFromSources: string[][] = [];
        let allSourcesConnected = true;
        for (const srcId of uniqueSources) {
          const paths = findMergePaths(srcId, mappedLoadEnd);
          if (paths.length === 0) {
            allSourcesConnected = false;
            break;
          }
          allPathsFromSources.push(...paths);
        }
        if (allSourcesConnected && allPathsFromSources.length > 0) {
          let commonEdges = new Set(allPathsFromSources[0]!);
          for (let i = 1; i < allPathsFromSources.length; i += 1) {
            const pathSet = new Set(allPathsFromSources[i]!);
            commonEdges = new Set([...commonEdges].filter((id) => pathSet.has(id)));
          }
          if (commonEdges.size > 0) {
            const usedSplit = mappedLoadEnd.nodeId !== loadSideEndpoint.nodeId;
            record({
              negativeEdgeId: neg.id,
              positiveEdgeIds: uniqueSorted(commonEdges),
              reason: usedSplit ? 'split-busbar-feeder' : 'pass-through-chain',
              isGroundTie: false,
            });
            continue;
          }
        }
      }
    }

    // 7. Keine eindeutige Paarung gefunden (Regel M: offen statt stilles PASS)
    record({
      negativeEdgeId: neg.id,
      positiveEdgeIds: [],
      reason: 'unmatched',
      isGroundTie: false,
    });
  }

  const negativeEdgeIdsByPositiveEdgeId = new Map<string, readonly string[]>();
  for (const [posId, negSet] of posToNegSets) {
    negativeEdgeIdsByPositiveEdgeId.set(posId, uniqueSorted(negSet));
  }

  return {
    byNegativeEdgeId,
    negativeEdgeIdsByPositiveEdgeId,
    plusBusbarByMinusBusbarId,
  };
}
