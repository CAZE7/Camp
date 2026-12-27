/**
 * lib/conduitAssignments.ts — Reine Hilfsfunktionen für Leerrohr-Zuordnungen.
 *
 * Eine einzige, framework-freie Quelle (ARCH-Regel A, Regel D, Regel Q) für:
 *   1. Bereinigung veralteter, leerer, ungültiger oder doppelter Kanten-IDs in
 *      `conduit.data.assignedEdges` mit strikter Referenzstabilität (Regel Q).
 *   2. Zählung eigenständiger belasteter Stromkreise im Leerrohr (ohne rohe
 *      Kantenanzahl mit Stromkreisen zu verwechseln: Plus- und Minusleiter
 *      desselben DC-Zweigs sind EIN Stromkreis).
 *   3. Ableitung einer geschätzten Leerrohrlänge aus den zugeordneten Kabeln
 *      (parallele Führung ⇒ Maximum der bekannten Kabellängen).
 */

import { handlePolarity } from './domain/connectionPolicy';
import type { CableEdgeData } from './domain/cableEdgeData';

/** Minimale Knotenschnittstelle (kompatibel mit Domain-Node und React-Flow-Node). */
export interface ConduitLikeNode {
  id: string;
  type?: string;
  data?: Record<string, unknown>;
}

/** Minimale Kantenschnittstelle für Zuordnungs- und Stromkreis-Analysen. */
export interface ConduitLikeEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  data?: CableEdgeData | Record<string, unknown>;
}

export interface ConduitAssignmentAnalysis {
  /** Bereinigte, eindeutige, vorhandene Kanten-IDs in ursprünglicher Reihenfolge. */
  validEdgeIds: string[];
  /** Anzahl nicht-string oder leerer Einträge. */
  invalidEntryCount: number;
  /** Anzahl doppelter gültiger Kanten-IDs. */
  duplicateCount: number;
  /** Eindeutige Kanten-IDs, die in `presentEdgeIds` fehlen. */
  missingEdgeIds: string[];
  /** Gesamtzahl der zu bereinigenden Einträge (fehlend + doppelt + ungültig). */
  staleCount: number;
  /** `true`, sobald mindestens ein Eintrag bereinigt werden müsste. */
  needsCleanup: boolean;
}

/**
 * Analysiert `conduit.data.assignedEdges` gegen die aktuell vorhandenen Kanten-IDs.
 * Rein funktional, mutiert die Eingabe nicht.
 */
export function analyzeConduitAssignments(
  assignedEdges: unknown,
  presentEdgeIds: ReadonlySet<string>
): ConduitAssignmentAnalysis {
  if (!Array.isArray(assignedEdges) || assignedEdges.length === 0) {
    return {
      validEdgeIds: [],
      invalidEntryCount: 0,
      duplicateCount: 0,
      missingEdgeIds: [],
      staleCount: 0,
      needsCleanup: false,
    };
  }

  const validEdgeIds: string[] = [];
  const missingEdgeIds: string[] = [];
  const seen = new Set<string>();
  let invalidEntryCount = 0;
  let duplicateCount = 0;

  for (const entry of assignedEdges) {
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      invalidEntryCount += 1;
      continue;
    }
    if (seen.has(entry)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(entry);
    if (presentEdgeIds.has(entry)) {
      validEdgeIds.push(entry);
    } else {
      missingEdgeIds.push(entry);
    }
  }

  const staleCount = invalidEntryCount + duplicateCount + missingEdgeIds.length;
  return {
    validEdgeIds,
    invalidEntryCount,
    duplicateCount,
    missingEdgeIds,
    staleCount,
    needsCleanup: staleCount > 0,
  };
}

/**
 * Bereinigt `data.assignedEdges` aller Leerrohr-Knoten gegen die vorhandenen Kanten.
 *
 * Regel Q (Referenzstabilität):
 *   - Ändert sich kein Leerrohr-Knoten, wird exakt dieselbe `nodes`-Referenz
 *     zurückgegeben.
 *   - Jeder unveränderte Knoten (auch unveränderte Leerrohre) behält exakt
 *     dieselbe Objektreferenz.
 */
export function pruneConduitNodes<TNode extends ConduitLikeNode>(
  nodes: readonly TNode[],
  edges: readonly { id: string }[]
): TNode[] {
  let hasConduitWithAssignments = false;
  for (const node of nodes) {
    if (
      node.type === 'conduit' &&
      Array.isArray(node.data?.assignedEdges) &&
      node.data.assignedEdges.length > 0
    ) {
      hasConduitWithAssignments = true;
      break;
    }
  }
  if (!hasConduitWithAssignments) return nodes as TNode[];

  const presentEdgeIds = new Set<string>();
  for (const edge of edges) {
    presentEdgeIds.add(edge.id);
  }

  let changed = false;
  const nextNodes = nodes.map((node) => {
    if (node.type !== 'conduit' || !Array.isArray(node.data?.assignedEdges)) {
      return node;
    }
    const analysis = analyzeConduitAssignments(node.data.assignedEdges, presentEdgeIds);
    if (!analysis.needsCleanup) {
      return node;
    }
    changed = true;
    return {
      ...node,
      data: {
        ...node.data,
        assignedEdges: analysis.validEdgeIds,
      },
    };
  });

  return changed ? nextNodes : (nodes as TNode[]);
}

/**
 * Endgeräte-Typen, an denen eine Plus- und eine Minusleitung zusammen
 * denselben DC-/Solar-Stromkreis (Hin- und Rückleiter) bilden.
 * Verteilungsknoten (Sammelschiene, Sicherungskasten, Shunt, Hauptschalter)
 * zählen bewusst NICHT als gemeinsames Endgerät, weil dort verschiedene
 * Abgangsstromkreise zusammenlaufen.
 */
const CIRCUIT_TERMINAL_NODE_TYPES = new Set<string>([
  'consumer',
  'inverter',
  'mpptController',
  'dcdcCharger',
  'acBatteryCharger',
  'charger',
  'solar',
  'roofSolar',
  'battery',
]);

export interface ConduitCircuitSummary {
  /** Anzahl eigenständiger belasteter Stromkreise im Leerrohr. */
  circuitCount: number;
  /** IDs der belasteten Leitungen im Leerrohr (ohne reine PE-/Masse-Potentialausgleichsleiter). */
  loadedEdgeIds: string[];
  /** IDs der belasteten 230-V-AC-Leitungen (Band II) im Leerrohr. */
  acEdgeIds: string[];
  /** IDs der belasteten DC-/Solar-Leitungen (Band I) im Leerrohr. */
  dcEdgeIds: string[];
  /** `true`, wenn sowohl AC- als auch DC-Leitungen gemeinsam im Leerrohr liegen. */
  hasMixedVoltageBands: boolean;
}

function edgePairKey(source: string, target: string): string {
  return source <= target ? `${source}::${target}` : `${target}::${source}`;
}

function edgePolarityOf(edge: ConduitLikeEdge): 'plus' | 'minus' | null {
  return handlePolarity(edge.sourceHandle) ?? handlePolarity(edge.targetHandle);
}

function isAcEdgeLike(edge: ConduitLikeEdge): boolean {
  const domain = (edge.data as CableEdgeData | undefined)?.edgeDomain;
  return domain === 'AC_230V';
}

function isGroundBondEdge(
  edge: ConduitLikeEdge,
  nodeTypeById: ReadonlyMap<string, string | undefined>
): boolean {
  return nodeTypeById.get(edge.source) === 'ground' || nodeTypeById.get(edge.target) === 'ground';
}

/**
 * Zählt eigenständige belastete Stromkreise unter den zugeordneten Leitungen
 * eines Leerrohrs.
 *
 * Regeln:
 *   - Reine Masse-/PE-Potentialausgleichsleitungen (`ground`) tragen keinen
 *     Dauerlaststrom und werden nicht als eigener belasteter Stromkreis gezählt.
 *   - 230-V-AC-Leitungen (3-adrig L/N/PE) sind jeweils ein eigener Stromkreis
 *     (außer zwei parallele Kanten zwischen demselben Knotenpaar).
 *   - Bei DC-/Solar-Leitungen bilden ein Plus- und ein Minusleiter, die
 *     dasselbe Knotenpaar verbinden oder an demselben Endgerät (z. B. Verbraucher,
 *     Batterie, Ladegerät, Wechselrichter, Solarmodul) enden, zusammen 1 Stromkreis
 *     (1:1-Paarung, sodass 2 Plus-Abgänge + 1 Rückleiter weiterhin 2 Stromkreise sind).
 */
export function countDistinctConduitCircuits(
  edges: readonly ConduitLikeEdge[],
  nodes: readonly ConduitLikeNode[]
): ConduitCircuitSummary {
  if (edges.length === 0) {
    return {
      circuitCount: 0,
      loadedEdgeIds: [],
      acEdgeIds: [],
      dcEdgeIds: [],
      hasMixedVoltageBands: false,
    };
  }

  const nodeTypeById = new Map<string, string | undefined>();
  for (const node of nodes) {
    nodeTypeById.set(node.id, node.type);
  }

  const loadedEdges: ConduitLikeEdge[] = [];
  for (const edge of edges) {
    if (isGroundBondEdge(edge, nodeTypeById)) continue;
    loadedEdges.push(edge);
  }

  if (loadedEdges.length === 0) {
    return {
      circuitCount: 0,
      loadedEdgeIds: [],
      acEdgeIds: [],
      dcEdgeIds: [],
      hasMixedVoltageBands: false,
    };
  }

  const acEdgeIds: string[] = [];
  const dcEdgeIds: string[] = [];
  for (const edge of loadedEdges) {
    if (isAcEdgeLike(edge)) {
      acEdgeIds.push(edge.id);
    } else {
      dcEdgeIds.push(edge.id);
    }
  }

  const matched = new Set<string>();
  let circuitCount = 0;

  // 1. Direkte Plus/Minus-Paare zwischen demselben Knotenpaar (Hin- und Rückleiter).
  const byPair = new Map<string, ConduitLikeEdge[]>();
  for (const edge of loadedEdges) {
    const key = edgePairKey(edge.source, edge.target);
    const list = byPair.get(key) ?? [];
    list.push(edge);
    byPair.set(key, list);
  }
  for (const group of byPair.values()) {
    const plusEdges = group.filter((e) => !isAcEdgeLike(e) && edgePolarityOf(e) === 'plus');
    const minusEdges = group.filter((e) => !isAcEdgeLike(e) && edgePolarityOf(e) === 'minus');
    const pairs = Math.min(plusEdges.length, minusEdges.length);
    for (let i = 0; i < pairs; i += 1) {
      const p = plusEdges[i];
      const m = minusEdges[i];
      if (p && m) {
        matched.add(p.id);
        matched.add(m.id);
        circuitCount += 1;
      }
    }
  }

  // 2. Plus/Minus-Paare am selben Endgerät (z. B. Sicherung -> Verbraucher (+)
  //    und Shunt/Schiene -> Verbraucher (−)).
  const remainingPlus = loadedEdges.filter(
    (e) => !matched.has(e.id) && !isAcEdgeLike(e) && edgePolarityOf(e) === 'plus'
  );
  const remainingMinus = loadedEdges.filter(
    (e) => !matched.has(e.id) && !isAcEdgeLike(e) && edgePolarityOf(e) === 'minus'
  );

  const terminalNodesOf = (edge: ConduitLikeEdge): string[] => {
    const terminals: string[] = [];
    if (CIRCUIT_TERMINAL_NODE_TYPES.has(nodeTypeById.get(edge.target) ?? '')) {
      terminals.push(edge.target);
    }
    if (edge.source !== edge.target && CIRCUIT_TERMINAL_NODE_TYPES.has(nodeTypeById.get(edge.source) ?? '')) {
      terminals.push(edge.source);
    }
    return terminals;
  };

  for (const plusEdge of remainingPlus) {
    if (matched.has(plusEdge.id)) continue;
    const plusTerminals = terminalNodesOf(plusEdge);
    if (plusTerminals.length === 0) continue;
    const partner = remainingMinus.find((minusEdge) => {
      if (matched.has(minusEdge.id)) return false;
      const minusTerminals = terminalNodesOf(minusEdge);
      return plusTerminals.some((t) => minusTerminals.includes(t));
    });
    if (partner) {
      matched.add(plusEdge.id);
      matched.add(partner.id);
      circuitCount += 1;
    }
  }

  // 3. Alle übrigen unpaarigen Leitungen (einzelne DC-Abgänge, AC-Kreise, unpolare Kanten).
  for (const edge of loadedEdges) {
    if (!matched.has(edge.id)) {
      circuitCount += 1;
    }
  }

  return {
    circuitCount,
    loadedEdgeIds: loadedEdges.map((e) => e.id),
    acEdgeIds,
    dcEdgeIds,
    hasMixedVoltageBands: acEdgeIds.length > 0 && dcEdgeIds.length > 0,
  };
}

export interface ConduitLengthEstimate {
  /** Geschätzte Leerrohrlänge in Metern (Maximum der bekannten Kabellängen) oder `null`. */
  meters: number | null;
  /** Anzahl gültiger zugeordneter Kabel mit bekannter Länge. */
  measuredCableCount: number;
  /** Anzahl gültiger zugeordneter Kabel insgesamt. */
  totalCableCount: number;
  /** `true`, wenn mindestens ein zugeordnetes Kabel keine bekannte Länge hat. */
  hasMissingCableLengths: boolean;
}

/**
 * Schätzt die Leerrohrlänge aus den Längen der zugeordneten Kabel.
 * Da gebündelte Kabel parallel durch dasselbe Rohr laufen, bestimmt die
 * längste zugeordnete Strecke die Mindestlänge des Leerrohrs (kein blindes Summieren).
 * Ohne bekannte Kabellänge wird `meters: null` zurückgegeben (Regel M).
 */
export function estimateConduitLength(
  validEdgeIds: readonly string[],
  lengthMetersOf: (edgeId: string) => number | null | undefined
): ConduitLengthEstimate {
  let maxMeters: number | null = null;
  let measuredCableCount = 0;

  for (const edgeId of validEdgeIds) {
    const meters = lengthMetersOf(edgeId);
    if (typeof meters === 'number' && Number.isFinite(meters) && meters > 0) {
      measuredCableCount += 1;
      maxMeters = maxMeters === null ? meters : Math.max(maxMeters, meters);
    }
  }

  return {
    meters: maxMeters,
    measuredCableCount,
    totalCableCount: validEdgeIds.length,
    hasMissingCableLengths: validEdgeIds.length === 0 || measuredCableCount < validEdgeIds.length,
  };
}
