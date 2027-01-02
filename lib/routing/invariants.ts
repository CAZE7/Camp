import { ROUTING_TOKENS, type RoutingTokens } from './tokens';
import {
  createIndexedNodeRect,
  createIndexedSegment,
  createSpatialQueryScratch,
  facingStubLength,
  hasMinimumStubs,
  manhattan,
  mergeCloseBends,
  segmentsCross,
  simplifyWaypoints,
  SPATIAL_CELL_SIZE,
  SpatialGridIndex,
  waypointsToSegments,
  type IndexedNodeRect,
  type IndexedSegment,
  type Point,
  type Rect,
  type Segment,
} from './geometry';
import { classifySegmentAgainstNode, classifySegmentAgainstSegment } from './rules/collision';
import {
  isPortBundleOverlap,
  isPortBundleProximity,
  portBundleSizes,
  portKeyOf,
  routedPathGeometry,
  type RoutedPathGeometry,
} from './rules/portBundle';
import { compareIds } from '../sortOrder';

/**
 * WP-10 (#399): Routing-Invarianten (ROUTING-V2.md §12) als reine, für
 * BEIDE Pässe (ELK-Output und A-Stern/Bestandsrouter) anwendbare Prüf-Funktionen.
 *
 * Nummerierung wie in der Spezifikation:
 *  I1  kein Edge-Node-Collision
 *  I2  kein Edge-Edge-Overlap (kollineare Überdeckung)
 *  I3  Clearance ≥ `cableClearance` überall
 *  I4  kein U-Turn direkt am Handle
 *  I5  Stub ≥ `stubMin`
 *  I6  Segment ≥ `stubMin`
 *  I7  kein unnötiges Treppenmuster (Bend-Merge greift)
 *  I8  deterministische Lanes            → laneRegistry.test.ts + Determinismus-Läufe
 *  I9  deterministisches Ergebnis        → Doppel-Lauf-Vergleich (checkDeterminism)
 *  I10 Crossing nur, wenn unvermeidbar   → Fixture-Paare (countCrossings)
 *
 * Alle Schwellen kommen aus den Design Tokens (#390) — keine Zahl ist hier
 * hart kodiert. Die Checker geben Verletzungslisten zurück; die Testsuite
 * (`invariants.test.ts`) macht daraus CI-Blocker.
 *
 * ADR 0033 / Auftrag Punkt 1 (2026-10-03): I3 ist über die sechs
 * Referenzpläne **0** (I1, I2 und I4–I7 ebenfalls) — hergestellt durch den
 * Trenngang `components/edges/utils/separation.ts` als Abschluss der
 * Trassenführung (streng sinkende Verstoßzahl, Wächter gegen neue
 * Hindernisse/Kreuzungen/Umweg), den Locus-Zuordnungs-Fix in
 * `rules/portBundle.ts` und die Korridor-Korrektur der Vorlage
 * (`rules/portCapacity.ts`). Die Ratchet in
 * `scripts/routing/finalValidationRatchet.ts` steht auf 0 und darf nur
 * sinken — die Checker selbst bleiben unverändert scharf.
 *
 * ADR 0019 / AUDIT ROUTE-003 (Fix 2026-09-08): I1/I2/I3 besitzen KEINE eigene
 * Kollisions-/Abstandsbegriffswelt mehr. Die harten Freigabe-Urteile werden
 * aus dem geteilten Modell `rules/collision.ts` abgeleitet — hard ist I1/I2,
 * weighted ist I3. Der Produktiv-A* (pathfinding.ts) prüft im Innenloop
 * weiterhin über das äquivalente, billigere `segmentHitsRect` (PERF-001);
 * die Freigabe-Prüfung hier ist die eine Stelle, an der binäre Urteile
 * materiell erzeugt werden — und die liest das Modell.
 */

export type RoutedEdge = {
  id: string;
  source: string;
  target: string;
  waypoints: Point[];
};

export type NodeRect = Rect & { id: string };

export type InvariantId = 'I1' | 'I2' | 'I3' | 'I4' | 'I5' | 'I6' | 'I7';

export type InvariantViolation = {
  invariant: InvariantId;
  edgeId: string;
  /** Beteiligter zweiter Akteur (Node- oder Edge-ID), falls vorhanden. */
  otherId?: string;
  detail: string;
};

const EPS = 1e-6;

const compareAscending = (a: number, b: number): number => a - b;

/**
 * Shared precomputed geometry and uniform spatial grids for I1/I2/I3 validation.
 * Built once per `validateFinalRouting` / `checkInvariants` pass to avoid
 * repeated `routedPathGeometry` calls and redundant spatial-index construction.
 */
export type ValidationContext = {
  readonly rawSegmentsByEdge: readonly (readonly Segment[])[];
  readonly geometryByEdge: readonly RoutedPathGeometry[];
  readonly nodeIndex: SpatialGridIndex<IndexedNodeRect>;
  readonly segmentIndex: SpatialGridIndex<IndexedSegment>;
  readonly startBundleSizeByEdge: Uint32Array;
  readonly endBundleSizeByEdge: Uint32Array;
};

const buildNodeIndex = (nodes: readonly NodeRect[]): SpatialGridIndex<IndexedNodeRect> => {
  const indexed = new Array<IndexedNodeRect>(nodes.length);
  for (let i = 0; i < nodes.length; i++) {
    indexed[i] = createIndexedNodeRect(i, nodes[i]!);
  }
  return new SpatialGridIndex(indexed);
};

const SEGMENT_GRID_CELL_SIZE = SPATIAL_CELL_SIZE / 4;

const buildSegmentIndex = (
  geometryByEdge: readonly RoutedPathGeometry[]
): SpatialGridIndex<IndexedSegment> => {
  const indexed: IndexedSegment[] = [];
  for (let edgeIndex = 0; edgeIndex < geometryByEdge.length; edgeIndex++) {
    const segments = geometryByEdge[edgeIndex]!.segments;
    for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex++) {
      indexed.push(createIndexedSegment(edgeIndex, segmentIndex, segments[segmentIndex]!));
    }
  }
  return new SpatialGridIndex(indexed, SEGMENT_GRID_CELL_SIZE);
};

const buildEdgeBundleSizes = (
  edges: readonly RoutedEdge[]
): { startBundleSizeByEdge: Uint32Array; endBundleSizeByEdge: Uint32Array } => {
  const counts = portBundleSizes(edges);
  const startBundleSizeByEdge = new Uint32Array(edges.length);
  const endBundleSizeByEdge = new Uint32Array(edges.length);
  for (let i = 0; i < edges.length; i++) {
    const waypoints = edges[i]!.waypoints;
    const first = waypoints[0];
    const last = waypoints[waypoints.length - 1];
    startBundleSizeByEdge[i] = first ? (counts.get(portKeyOf(first)) ?? 1) : 1;
    endBundleSizeByEdge[i] = last ? (counts.get(portKeyOf(last)) ?? 1) : 1;
  }
  return { startBundleSizeByEdge, endBundleSizeByEdge };
};

export function createValidationContext(
  edges: readonly RoutedEdge[],
  nodes: readonly NodeRect[]
): ValidationContext {
  const rawSegmentsByEdge = new Array<Segment[]>(edges.length);
  const geometryByEdge = new Array<RoutedPathGeometry>(edges.length);
  for (let i = 0; i < edges.length; i++) {
    const waypoints = edges[i]!.waypoints;
    rawSegmentsByEdge[i] = waypointsToSegments(waypoints);
    geometryByEdge[i] = routedPathGeometry(waypoints);
  }
  const { startBundleSizeByEdge, endBundleSizeByEdge } = buildEdgeBundleSizes(edges);
  return {
    rawSegmentsByEdge,
    geometryByEdge,
    nodeIndex: buildNodeIndex(nodes),
    segmentIndex: buildSegmentIndex(geometryByEdge),
    startBundleSizeByEdge,
    endBundleSizeByEdge,
  };
}

/** I1 — kein Segment schneidet die Box eines UNBETEILIGTEN Nodes. */
export function checkEdgeNodeCollisions(
  edges: readonly RoutedEdge[],
  nodes: readonly NodeRect[],
  context?: ValidationContext
): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  if (edges.length === 0 || nodes.length === 0) return violations;

  const nodeIndex = context?.nodeIndex ?? buildNodeIndex(nodes);
  const nodeScratch = createSpatialQueryScratch(nodes.length);
  const candidateNodes: number[] = [];
  // `classifySegmentAgainstNode` uses default `ROUTING_TOKENS.cableClearance` in
  // its AABB precheck (which also guards diagonal segments); matching that pad
  // preserves 100% parity with the unindexed scan.
  const queryPadding = ROUTING_TOKENS.cableClearance;

  for (let edgeIndex = 0; edgeIndex < edges.length; edgeIndex++) {
    const edge = edges[edgeIndex]!;
    const segments = context ? context.rawSegmentsByEdge[edgeIndex]! : waypointsToSegments(edge.waypoints);
    for (let si = 0; si < segments.length; si++) {
      const segment = segments[si]!;
      const [a, b] = segment;
      nodeIndex.querySegmentInto(segment, queryPadding, candidateNodes, nodeScratch);
      if (candidateNodes.length > 1) candidateNodes.sort(compareAscending);
      for (let ci = 0; ci < candidateNodes.length; ci++) {
        const rect = nodes[candidateNodes[ci]!]!;
        if (rect.id === edge.source || rect.id === edge.target) continue;
        // 'hard' des Modells IS die I1-Bedingung (ADR 0019).
        if (classifySegmentAgainstNode(segment, rect).class === 'hard') {
          violations.push({
            invariant: 'I1',
            edgeId: edge.id,
            otherId: rect.id,
            detail: `Segment (${a.x},${a.y})→(${b.x},${b.y}) schneidet Node ${rect.id}`,
          });
        }
      }
    }
  }
  return violations;
}

/** I2 — keine kollineare Überdeckung zwischen VERSCHIEDENEN Kanten und innerhalb EINER Kante. */
export function checkEdgeEdgeOverlaps(
  edges: readonly RoutedEdge[],
  context?: ValidationContext
): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  if (edges.length === 0) return violations;

  const geometryByEdge = context?.geometryByEdge ?? edges.map((edge) => routedPathGeometry(edge.waypoints));
  const segmentIndex = context?.segmentIndex ?? buildSegmentIndex(geometryByEdge);
  const indexedSegments = segmentIndex.items;
  const segScratch = createSpatialQueryScratch(indexedSegments.length);
  const candidateSegments: number[] = [];
  const reportedEdgeStamp = new Uint32Array(edges.length);
  const overlappingOtherEdges: number[] = [];
  let edgeStamp = 0;

  for (let i = 0; i < edges.length; i++) {
    // AUDIT ROUTE-011: Selbstüberlappung — zwei Segmente Derselben Kante
    // überdecken sich kollinear (z. B. U-förmiger Pfad). Die bisherige
    // Schleife (j = i + 1) verglich nur Kantenpaare und verfehlte diesen Fall.
    const edgeA = edges[i]!;
    const geomA = geometryByEdge[i]!;
    for (let si = 0; si < geomA.segments.length; si++) {
      for (let sj = si + 1; sj < geomA.segments.length; sj++) {
        if (classifySegmentAgainstSegment(geomA.segments[si]!, geomA.segments[sj]!).class === 'hard') {
          violations.push({
            invariant: 'I2',
            edgeId: edgeA.id,
            otherId: edgeA.id,
            detail: `Kante ${edgeA.id} überdeckt sich selbst kollinear (Segmente ${si}↔${sj})`,
          });
          // Eine Selbstüberlappung pro Kante reicht.
          si = geomA.segments.length;
          break;
        }
      }
    }

    overlappingOtherEdges.length = 0;
    const currentStamp = ++edgeStamp;
    for (let si = 0; si < geomA.segments.length; si++) {
      const s1 = geomA.segments[si]!;
      segmentIndex.querySegmentInto(s1, 0, candidateSegments, segScratch);
      for (let ci = 0; ci < candidateSegments.length; ci++) {
        const cand = indexedSegments[candidateSegments[ci]!]!;
        const j = cand.edgeIndex;
        if (j <= i || reportedEdgeStamp[j] === currentStamp) continue;
        // 'hard' (edge-edge-overlap) des Modells IS die I2-Bedingung (ADR 0019).
        if (classifySegmentAgainstSegment(s1, cand.segment).class !== 'hard') continue;
        if (isPortBundleOverlap(geomA, geometryByEdge[j]!, s1, cand.segment)) continue;
        reportedEdgeStamp[j] = currentStamp;
        overlappingOtherEdges.push(j);
      }
    }

    if (overlappingOtherEdges.length > 1) overlappingOtherEdges.sort(compareAscending);
    for (let oi = 0; oi < overlappingOtherEdges.length; oi++) {
      const edgeB = edges[overlappingOtherEdges[oi]!]!;
      violations.push({
        invariant: 'I2',
        edgeId: edgeA.id,
        otherId: edgeB.id,
        detail: `Kanten ${edgeA.id} und ${edgeB.id} überdecken sich kollinear außerhalb des Ports`,
      });
    }
  }
  return violations;
}

/**
 * I3 — jedes Segment hält `cableClearance` Abstand zu unbeteiligten Nodes
 * UND zu Segmenten fremder Kanten.
 *
 * Segmente, die den Node treffen, meldet bereits I1 ('hard') — hier zählt
 * nur die Unterschreitung der Freigabe ohne Berührung ('weighted').
 * Segment×Segment-Clearance war bisher nicht geprüft (nur Segment×Node);
 * die Doc-Tabelle (ROUTING-CONTEXT.md:123) verspricht „Abstand < clearance
 * ohne Berührung → weighted, Zählung als Verletzung, I3" auch für den
 * Segment×Segment-Fall.
 *
 * AUDIT ROUTE-012: Erweiterung um Segment×Segment via
 * `classifySegmentAgainstSegment` — dasselbe Modell, das I2 (hard) und
 * Crossing (soft) liefert, liefert hier den `weighted`-Fall.
 *
 * ADR 0031 (2026-10-02): Die Port-Bündel-Ausnahme gilt jetzt für BEIDE
 * Invarianten symmetrisch. Zwei Kanten, die sich eine Anschlussstelle
 * teilen, laufen auf ihrem gemeinsamen Stub kollinear übereinander — das
 * ist die dokumentierte Bündel-Ausnahme von I2 (ADR 0009/0025). Dieselbe
 * Geometrie ist notwendig auch eine Abstands-Unterschreitung (Abstand 0
 * auf dem gemeinsamen Abschnitt, plus das Lane-Ausweichen am Fan-Out):
 * I3 zählte sie trotzdem als Verletzung. Die Invariante war damit für
 * JEDEN Plan mit geteiltem Port unerfüllbar by construction, und echte
 * Verletzungen (29 von 98 über die sechs Referenzpläne) versteckten sich
 * im strukturellen Rauschen. `isPortBundleProximity` (Rules-Schicht, neben
 * `isPortBundleOverlap` — eine Wahrheit) gibt genau die Bündel-Fälle frei:
 * gemeinsame Anschlussstelle UND beide beteiligten Segmente im Port-
 * Korridor (Stub + Fan-Out-Jog) der jeweiligen Kante. Alles andere —
 * insbesondere freie Trassensegmente und Paare ohne gemeinsamen Port —
 * bleibt gemeldete Verletzung.
 */
export function checkClearance(
  edges: readonly RoutedEdge[],
  nodes: readonly NodeRect[],
  tokens: RoutingTokens = ROUTING_TOKENS,
  context?: ValidationContext
): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  if (edges.length === 0) return violations;

  const clearance = tokens.cableClearance;

  // Segment × Node (bisheriger Pfad, räumlich indiziert)
  if (nodes.length > 0) {
    const nodeIndex = context?.nodeIndex ?? buildNodeIndex(nodes);
    const nodeScratch = createSpatialQueryScratch(nodes.length);
    const candidateNodes: number[] = [];
    for (let edgeIndex = 0; edgeIndex < edges.length; edgeIndex++) {
      const edge = edges[edgeIndex]!;
      const segments = context ? context.rawSegmentsByEdge[edgeIndex]! : waypointsToSegments(edge.waypoints);
      for (let si = 0; si < segments.length; si++) {
        const segment = segments[si]!;
        nodeIndex.querySegmentInto(segment, clearance, candidateNodes, nodeScratch);
        if (candidateNodes.length > 1) candidateNodes.sort(compareAscending);
        for (let ci = 0; ci < candidateNodes.length; ci++) {
          const rect = nodes[candidateNodes[ci]!]!;
          if (rect.id === edge.source || rect.id === edge.target) continue;
          const verdict = classifySegmentAgainstNode(segment, rect, clearance);
          if (verdict.class === 'weighted' && verdict.distance !== undefined) {
            violations.push({
              invariant: 'I3',
              edgeId: edge.id,
              otherId: rect.id,
              detail: `Abstand ${verdict.distance.toFixed(1)}px < cableClearance ${clearance}px zu Node ${rect.id}`,
            });
          }
        }
      }
    }
  }

  // Segment × Segment: Abstand < cableClearance zwischen Segmenten
  // verschiedener Kanten — selbes Modell wie I2, aber der weighted-Fall.
  // Die Segmente kommen aus `routedPathGeometry` (vereinfacht) — dieselbe
  // Sicht wie `checkEdgeEdgeOverlaps`: eine Geometrie-Wahrheit für beide
  // Invarianten, keine Doppelzählung durch Kollinear-Splits in rohen
  // Stützpunkten.
  if (edges.length < 2) return violations;

  const geometryByEdge = context?.geometryByEdge ?? edges.map((edge) => routedPathGeometry(edge.waypoints));
  const segmentIndex = context?.segmentIndex ?? buildSegmentIndex(geometryByEdge);
  const indexedSegments = segmentIndex.items;
  const segScratch = createSpatialQueryScratch(indexedSegments.length);
  const candidateSegments: number[] = [];
  // ADR 0034: Der Port-Korridor wächst mit dem Bündel — die Größe kommt aus
  // derselben Geometrie, die auch geprüft wird (keine zweite Quelle).
  const bundleArrays = context
    ? {
        startBundleSizeByEdge: context.startBundleSizeByEdge,
        endBundleSizeByEdge: context.endBundleSizeByEdge,
      }
    : buildEdgeBundleSizes(edges);
  const edgeHits: { j: number; si: number; sj: number; distance: number }[] = [];

  for (let i = 0; i < edges.length; i++) {
    const edgeA = edges[i]!;
    const geomA = geometryByEdge[i]!;
    const startBundleSizeA = bundleArrays.startBundleSizeByEdge[i]!;
    const endBundleSizeA = bundleArrays.endBundleSizeByEdge[i]!;
    edgeHits.length = 0;
    for (let si = 0; si < geomA.segments.length; si++) {
      const s1 = geomA.segments[si]!;
      segmentIndex.querySegmentInto(s1, clearance, candidateSegments, segScratch);
      for (let ci = 0; ci < candidateSegments.length; ci++) {
        const cand = indexedSegments[candidateSegments[ci]!]!;
        const j = cand.edgeIndex;
        if (j <= i) continue;
        // `querySegmentInto` already filtered to bounding boxes within `clearance + EPS`,
        // and `classifySegmentAgainstSegment` performs exact `segmentsApartByMoreThan`
        // before running collision math, so distant or non-weighted pairs skip
        // `isPortBundleProximity` arc calculations.
        const verdict = classifySegmentAgainstSegment(s1, cand.segment, clearance);
        if (verdict.class !== 'weighted' || verdict.distance === undefined) continue;
        // ADR 0009/0031: legitime Port-Bündelung zählt nicht. Korridor-Maß
        // ist das Token (ADR 0027): Stub + zwei Lane-Schritte + Freigabe.
        if (
          isPortBundleProximity(
            geomA,
            geometryByEdge[j]!,
            s1,
            cand.segment,
            tokens.portFacingClearance,
            undefined,
            si,
            cand.segmentIndex,
            startBundleSizeA,
            endBundleSizeA
          )
        ) {
          continue;
        }
        edgeHits.push({ j, si, sj: cand.segmentIndex, distance: verdict.distance });
      }
    }
    if (edgeHits.length > 1) {
      edgeHits.sort((x, y) => x.j - y.j || x.si - y.si || x.sj - y.sj);
    }
    for (let hi = 0; hi < edgeHits.length; hi++) {
      const hit = edgeHits[hi]!;
      const edgeB = edges[hit.j]!;
      violations.push({
        invariant: 'I3',
        edgeId: edgeA.id,
        otherId: edgeB.id,
        detail: `Abstand ${hit.distance.toFixed(1)}px < cableClearance ${clearance}px zwischen Kanten ${edgeA.id} und ${edgeB.id}`,
      });
    }
  }
  return violations;
}

export type CoreInvariantViolations = {
  i1: InvariantViolation[];
  i2: InvariantViolation[];
  i3: InvariantViolation[];
};

/**
 * Fusionierte Prüfung der drei Kern-Invarianten I1 (Edge×Node), I2 (Edge×Edge-Overlap)
 * und I3 (Clearance) in genau einem Edge×Node- und einem Edge×Segment-Durchlauf.
 *
 * Ergebnis und deterministische Sortierung sind byte-identisch zu den drei
 * Einzel-Checkern (`checkEdgeNodeCollisions`, `checkEdgeEdgeOverlaps`, `checkClearance`),
 * vermeiden aber doppelte Spatial-Grid-Abfragen und wiederholte Kollisions-Klassifikation.
 */
export function checkCoreInvariants(
  edges: readonly RoutedEdge[],
  nodes: readonly NodeRect[],
  tokens: RoutingTokens = ROUTING_TOKENS,
  context?: ValidationContext
): CoreInvariantViolations {
  const i1: InvariantViolation[] = [];
  const i2: InvariantViolation[] = [];
  const i3: InvariantViolation[] = [];
  if (edges.length === 0) return { i1, i2, i3 };

  const clearance = tokens.cableClearance;
  const effectiveClearance = Math.max(clearance, 0);

  // Pass 1: Edge × Node (I1 hard + I3 weighted in einem Spatial-Lookup).
  if (nodes.length > 0) {
    const nodeIndex = context?.nodeIndex ?? buildNodeIndex(nodes);
    const nodeScratch = createSpatialQueryScratch(nodes.length);
    const candidateNodes: number[] = [];
    const nodeQueryPadding = Math.max(clearance, ROUTING_TOKENS.cableClearance);

    for (let edgeIndex = 0; edgeIndex < edges.length; edgeIndex++) {
      const edge = edges[edgeIndex]!;
      const segments = context ? context.rawSegmentsByEdge[edgeIndex]! : waypointsToSegments(edge.waypoints);
      for (let si = 0; si < segments.length; si++) {
        const segment = segments[si]!;
        const [a, b] = segment;
        nodeIndex.querySegmentInto(segment, nodeQueryPadding, candidateNodes, nodeScratch);
        if (candidateNodes.length > 1) candidateNodes.sort(compareAscending);
        for (let ci = 0; ci < candidateNodes.length; ci++) {
          const rect = nodes[candidateNodes[ci]!]!;
          if (rect.id === edge.source || rect.id === edge.target) continue;
          const verdict = classifySegmentAgainstNode(segment, rect, effectiveClearance);
          if (verdict.class === 'hard') {
            i1.push({
              invariant: 'I1',
              edgeId: edge.id,
              otherId: rect.id,
              detail: `Segment (${a.x},${a.y})→(${b.x},${b.y}) schneidet Node ${rect.id}`,
            });
          } else if (verdict.class === 'weighted' && verdict.distance !== undefined) {
            i3.push({
              invariant: 'I3',
              edgeId: edge.id,
              otherId: rect.id,
              detail: `Abstand ${verdict.distance.toFixed(1)}px < cableClearance ${clearance}px zu Node ${rect.id}`,
            });
          }
        }
      }
    }
  }

  // Pass 2: Edge × Edge (Selbstüberlappung + I2 hard + I3 weighted in einem Spatial-Lookup).
  const geometryByEdge = context?.geometryByEdge ?? edges.map((edge) => routedPathGeometry(edge.waypoints));
  const segmentIndex =
    edges.length >= 2 ? (context?.segmentIndex ?? buildSegmentIndex(geometryByEdge)) : undefined;
  const indexedSegments = segmentIndex?.items;
  const segScratch = indexedSegments ? createSpatialQueryScratch(indexedSegments.length) : undefined;
  const candidateSegments: number[] = [];
  const reportedEdgeStamp = new Uint32Array(edges.length);
  const overlappingOtherEdges: number[] = [];
  const edgeHits: { j: number; si: number; sj: number; distance: number }[] = [];
  const bundleArrays =
    edges.length >= 2
      ? context
        ? {
            startBundleSizeByEdge: context.startBundleSizeByEdge,
            endBundleSizeByEdge: context.endBundleSizeByEdge,
          }
        : buildEdgeBundleSizes(edges)
      : undefined;
  let edgeStamp = 0;

  for (let i = 0; i < edges.length; i++) {
    const edgeA = edges[i]!;
    const geomA = geometryByEdge[i]!;

    // AUDIT ROUTE-011: Selbstüberlappung innerhalb derselben Kante zuerst.
    for (let si = 0; si < geomA.segments.length; si++) {
      for (let sj = si + 1; sj < geomA.segments.length; sj++) {
        if (classifySegmentAgainstSegment(geomA.segments[si]!, geomA.segments[sj]!).class === 'hard') {
          i2.push({
            invariant: 'I2',
            edgeId: edgeA.id,
            otherId: edgeA.id,
            detail: `Kante ${edgeA.id} überdeckt sich selbst kollinear (Segmente ${si}↔${sj})`,
          });
          si = geomA.segments.length;
          break;
        }
      }
    }

    if (!segmentIndex || !indexedSegments || !segScratch || !bundleArrays) continue;

    overlappingOtherEdges.length = 0;
    edgeHits.length = 0;
    const currentStamp = ++edgeStamp;
    const startBundleSizeA = bundleArrays.startBundleSizeByEdge[i]!;
    const endBundleSizeA = bundleArrays.endBundleSizeByEdge[i]!;

    for (let si = 0; si < geomA.segments.length; si++) {
      const s1 = geomA.segments[si]!;
      segmentIndex.querySegmentInto(s1, effectiveClearance, candidateSegments, segScratch);
      for (let ci = 0; ci < candidateSegments.length; ci++) {
        const cand = indexedSegments[candidateSegments[ci]!]!;
        const j = cand.edgeIndex;
        if (j <= i) continue;
        const verdict = classifySegmentAgainstSegment(s1, cand.segment, effectiveClearance);
        if (verdict.class === 'hard') {
          if (
            reportedEdgeStamp[j] !== currentStamp &&
            !isPortBundleOverlap(geomA, geometryByEdge[j]!, s1, cand.segment)
          ) {
            reportedEdgeStamp[j] = currentStamp;
            overlappingOtherEdges.push(j);
          }
        } else if (verdict.class === 'weighted' && verdict.distance !== undefined) {
          if (
            !isPortBundleProximity(
              geomA,
              geometryByEdge[j]!,
              s1,
              cand.segment,
              tokens.portFacingClearance,
              undefined,
              si,
              cand.segmentIndex,
              startBundleSizeA,
              endBundleSizeA
            )
          ) {
            edgeHits.push({ j, si, sj: cand.segmentIndex, distance: verdict.distance });
          }
        }
      }
    }

    if (overlappingOtherEdges.length > 1) overlappingOtherEdges.sort(compareAscending);
    for (let oi = 0; oi < overlappingOtherEdges.length; oi++) {
      const edgeB = edges[overlappingOtherEdges[oi]!]!;
      i2.push({
        invariant: 'I2',
        edgeId: edgeA.id,
        otherId: edgeB.id,
        detail: `Kanten ${edgeA.id} und ${edgeB.id} überdecken sich kollinear außerhalb des Ports`,
      });
    }

    if (edgeHits.length > 1) {
      edgeHits.sort((x, y) => x.j - y.j || x.si - y.si || x.sj - y.sj);
    }
    for (let hi = 0; hi < edgeHits.length; hi++) {
      const hit = edgeHits[hi]!;
      const edgeB = edges[hit.j]!;
      i3.push({
        invariant: 'I3',
        edgeId: edgeA.id,
        otherId: edgeB.id,
        detail: `Abstand ${hit.distance.toFixed(1)}px < cableClearance ${clearance}px zwischen Kanten ${edgeA.id} und ${edgeB.id}`,
      });
    }
  }

  return { i1, i2, i3 };
}

const direction = ([a, b]: Segment): Point => ({ x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y) });

const isUTurn = (s1: Segment, s2: Segment): boolean => {
  const d1 = direction(s1);
  const d2 = direction(s2);
  return d1.x === -d2.x && d1.y === -d2.y && (d1.x !== 0 || d1.y !== 0);
};

/** I4 — die ersten und letzten beiden Segmente kehren nicht um (Handle-Nähe). */
export function checkUTurnAtHandle(edges: readonly RoutedEdge[]): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  for (const edge of edges) {
    const segments = waypointsToSegments(simplifyWaypoints(edge.waypoints));
    if (segments.length < 2) continue;
    if (isUTurn(segments[0]!, segments[1]!)) {
      violations.push({ invariant: 'I4', edgeId: edge.id, detail: 'U-Turn direkt am Quell-Handle' });
    }
    if (isUTurn(segments[segments.length - 2]!, segments[segments.length - 1]!)) {
      violations.push({ invariant: 'I4', edgeId: edge.id, detail: 'U-Turn direkt am Ziel-Handle' });
    }
  }
  return violations;
}

/** Achsrichtung eines Segments als vorzeichenbehafteter Einheitsvektor. */
const axisDirection = ([a, b]: Segment): Point => ({
  x: Math.abs(b.x - a.x) > EPS ? Math.sign(b.x - a.x) : 0,
  y: Math.abs(b.y - a.y) > EPS ? Math.sign(b.y - a.y) : 0,
});

/**
 * Geforderte Stub-Länge einer Kante (ROUTE-BUG-7).
 *
 * Normalfall: `stubMin`. Liegen sich die beiden Ports AUF DERSELBEN Achse
 * gegenüber und ist der Raum zwischen ihnen kleiner als zwei volle Stubs,
 * teilen sich beide Stubs den Raum (`facingStubLength`) — die Forderung sinkt
 * dann auf das geometrisch Mögliche. Ohne diese Herleitung wäre die Regel an
 * engen Stellen nicht erfüllbar: Der Router müsste entweder am Handle kehren
 * (I4) oder ein Kurzsegment einschieben (I6).
 */
export function requiredStubLength(
  points: readonly Point[],
  stubMin: number = ROUTING_TOKENS.stubMin
): number {
  const segments = waypointsToSegments(simplifyWaypoints(points));
  if (segments.length === 0) return stubMin;
  const first = segments[0]!;
  const last = segments[segments.length - 1]!;
  const d1 = axisDirection(first);
  const d2 = axisDirection(last);
  const facing = d1.x === d2.x && d1.y === d2.y && (d1.x !== 0 || d1.y !== 0);
  if (!facing) return stubMin;
  const start = first[0];
  const end = last[1];
  const gap = (end.x - start.x) * d1.x + (end.y - start.y) * d1.y;
  return facingStubLength(gap, stubMin);
}

/** I5 — erstes und letztes Segment (Stubs) sind mindestens so lang wie gefordert. */
export function checkStubs(
  edges: readonly RoutedEdge[],
  tokens: RoutingTokens = ROUTING_TOKENS
): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  for (const edge of edges) {
    const points = simplifyWaypoints(edge.waypoints);
    const required = requiredStubLength(points, tokens.stubMin);
    if (!hasMinimumStubs(points, required)) {
      violations.push({
        invariant: 'I5',
        edgeId: edge.id,
        detail: `Stub kürzer als gefordert (${required.toFixed(1)}px, regulär ${tokens.stubMin}px)`,
      });
    }
  }
  return violations;
}

/**
 * I6 — JEDES Segment ist mindestens `segmentMin` lang.
 *
 * Schwelle ist `segmentMin` (= `laneGrid`), nicht `stubMin`: Ein Lane-Wechsel
 * (Port-Fan-Out, Bündelung) ist orthogonal nur als Quersegment von genau einer
 * Lane Breite darstellbar. Mit `stubMin` (24 px > laneGrid 16 px) wäre jeder
 * Lane-Wechel ein Verstoß — die Regel wäre nicht erfüllbar. Für die Stubs gilt
 * weiterhin `stubMin` (I5).
 */
export function checkSegmentLengths(
  edges: readonly RoutedEdge[],
  tokens: RoutingTokens = ROUTING_TOKENS
): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  for (const edge of edges) {
    const points = simplifyWaypoints(edge.waypoints);
    // Engstelle: Mussten die Stubs gekürzt werden, weil sich zwei Ports
    // gegenüberliegen (ROUTE-BUG-7), gibt der Korridor auch für die übrigen
    // Segmente nicht mehr her — die Schwelle folgt dem verfügbaren Raum,
    // statt einen unerfüllbaren Wert zu fordern.
    const minimum = Math.min(tokens.segmentMin, requiredStubLength(points, tokens.stubMin));
    for (const [a, b] of waypointsToSegments(points)) {
      const length = manhattan(a, b);
      if (length < minimum - EPS) {
        violations.push({
          invariant: 'I6',
          edgeId: edge.id,
          detail: `Segment ${length.toFixed(1)}px < Mindestlänge ${minimum.toFixed(1)}px`,
        });
      }
    }
  }
  return violations;
}

/** I7 — `mergeCloseBends` findet keinen entfernbaren Doppel-Bend mehr. */
export function checkStairs(
  edges: readonly RoutedEdge[],
  tokens: RoutingTokens = ROUTING_TOKENS
): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  for (const edge of edges) {
    const simplified = simplifyWaypoints(edge.waypoints);
    const merged = mergeCloseBends(simplified, tokens.bendRadius);
    if (merged.length < simplified.length) {
      violations.push({
        invariant: 'I7',
        edgeId: edge.id,
        detail: `Treppenmuster: Bend-Merge reduziert ${simplified.length}→${merged.length} Wegpunkte`,
      });
    }
  }
  return violations;
}

/** I10-Hilfe — echte Kreuzungen (X-Schnitte) zwischen verschiedenen Kanten. */
export function countCrossings(edges: readonly RoutedEdge[]): number {
  if (edges.length < 2) return 0;
  const indexedSegments: IndexedSegment[] = [];
  for (let edgeIndex = 0; edgeIndex < edges.length; edgeIndex++) {
    const segments = waypointsToSegments(edges[edgeIndex]!.waypoints);
    for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex++) {
      indexedSegments.push(createIndexedSegment(edgeIndex, segmentIndex, segments[segmentIndex]!));
    }
  }
  if (indexedSegments.length < 2) return 0;

  const segmentIndex = new SpatialGridIndex(indexedSegments);
  const scratch = createSpatialQueryScratch(indexedSegments.length);
  const candidates: number[] = [];
  let crossings = 0;

  for (let i = 0; i < indexedSegments.length; i++) {
    const item = indexedSegments[i]!;
    segmentIndex.queryBoundsInto(item.minX, item.maxX, item.minY, item.maxY, 0, candidates, scratch);
    for (let ci = 0; ci < candidates.length; ci++) {
      const cand = indexedSegments[candidates[ci]!]!;
      if (cand.edgeIndex <= item.edgeIndex) continue;
      if (segmentsCross(item.segment, cand.segment)) crossings += 1;
    }
  }
  return crossings;
}

/** I9-Hilfe — kanonische Serialisierung eines Routings für Doppel-Lauf-Vergleich. */
export function serializeRoutes(edges: readonly RoutedEdge[]): string {
  return JSON.stringify(
    [...edges]
      .sort((a, b) => compareIds(a.id, b.id))
      .map((edge) => ({ id: edge.id, waypoints: edge.waypoints }))
  );
}

export type InvariantReport = Record<InvariantId, InvariantViolation[]>;
export type DefectInvariantId = 'I4' | 'I5' | 'I6' | 'I7';
export type DefectReport = Record<DefectInvariantId, InvariantViolation[]>;

/** Strukturelle Routen-Mängel (I4–I7) ohne erneuten I1–I3-Scan. */
export function checkRouteDefects(
  edges: readonly RoutedEdge[],
  tokens: RoutingTokens = ROUTING_TOKENS
): DefectReport {
  return {
    I4: checkUTurnAtHandle(edges),
    I5: checkStubs(edges, tokens),
    I6: checkSegmentLengths(edges, tokens),
    I7: checkStairs(edges, tokens),
  };
}

/** Gesamtzahl der strukturellen Routen-Mängel (I4–I7) ohne I1–I3-Scan. */
export function countRouteDefects(
  edges: readonly RoutedEdge[],
  tokens: RoutingTokens = ROUTING_TOKENS
): number {
  const report = checkRouteDefects(edges, tokens);
  return report.I4.length + report.I5.length + report.I6.length + report.I7.length;
}

/** Alle strukturell prüfbaren Invarianten (I1–I7) über ein geroutetes Set. */
export function checkInvariants(
  edges: readonly RoutedEdge[],
  nodes: readonly NodeRect[],
  tokens: RoutingTokens = ROUTING_TOKENS
): InvariantReport {
  const context = createValidationContext(edges, nodes);
  const { i1, i2, i3 } = checkCoreInvariants(edges, nodes, tokens, context);
  const defects = checkRouteDefects(edges, tokens);
  return {
    I1: i1,
    I2: i2,
    I3: i3,
    ...defects,
  };
}
