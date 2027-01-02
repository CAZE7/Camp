import { describe, expect, it } from 'vitest';
import { buildTiledReferencePlan } from '../../benchmarks/tiledReferencePlan';
import { nudgeQuality, type NudgeQuality } from '../../components/edges/utils/nudge';
import {
  countBends,
  EPS,
  pathLength,
  segmentsCross,
  simplifyWaypoints,
  waypointsToSegments,
  type Point,
  type Segment,
} from './geometry';
import { classifySegmentAgainstNode, classifySegmentAgainstSegment } from './rules/collision';
import {
  isPortBundleOverlap,
  isPortBundleProximity,
  portBundleSizes,
  routedPathGeometry,
} from './rules/portBundle';
import { ROUTING_TOKENS, type RoutingTokens } from './tokens';
import {
  checkClearance,
  checkCoreInvariants,
  checkEdgeEdgeOverlaps,
  checkEdgeNodeCollisions,
  checkInvariants,
  countCrossings,
  createValidationContext,
  type InvariantViolation,
  type NodeRect,
  type RoutedEdge,
} from './invariants';
import { validateFinalRouting } from './finalValidation';
import { measureRoutingQuality } from './quality';

// ---------------------------------------------------------------------------
// Reference all-pairs implementations (exact pre-index oracle)
// ---------------------------------------------------------------------------

function refCheckEdgeNodeCollisions(
  edges: readonly RoutedEdge[],
  nodes: readonly NodeRect[]
): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  for (const edge of edges) {
    const rects = nodes.filter((node) => node.id !== edge.source && node.id !== edge.target);
    for (const [a, b] of waypointsToSegments(edge.waypoints)) {
      for (const rect of rects) {
        if (classifySegmentAgainstNode([a, b], rect).class === 'hard') {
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

function refCheckEdgeEdgeOverlaps(edges: readonly RoutedEdge[]): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  const segmentsById = edges.map((edge) => ({ edge, geometry: routedPathGeometry(edge.waypoints) }));
  for (let i = 0; i < segmentsById.length; i++) {
    const own = segmentsById[i]!;
    for (let si = 0; si < own.geometry.segments.length; si++) {
      for (let sj = si + 1; sj < own.geometry.segments.length; sj++) {
        if (
          classifySegmentAgainstSegment(own.geometry.segments[si]!, own.geometry.segments[sj]!).class ===
          'hard'
        ) {
          violations.push({
            invariant: 'I2',
            edgeId: own.edge.id,
            otherId: own.edge.id,
            detail: `Kante ${own.edge.id} überdeckt sich selbst kollinear (Segmente ${si}↔${sj})`,
          });
          si = own.geometry.segments.length;
          break;
        }
      }
    }
    for (let j = i + 1; j < segmentsById.length; j++) {
      const a = segmentsById[i]!;
      const b = segmentsById[j]!;
      let overlapping = false;
      for (const s1 of a.geometry.segments) {
        for (const s2 of b.geometry.segments) {
          if (classifySegmentAgainstSegment(s1, s2).class !== 'hard') continue;
          if (isPortBundleOverlap(a.geometry, b.geometry, s1, s2)) continue;
          overlapping = true;
          break;
        }
        if (overlapping) break;
      }
      if (overlapping) {
        violations.push({
          invariant: 'I2',
          edgeId: a.edge.id,
          otherId: b.edge.id,
          detail: `Kanten ${a.edge.id} und ${b.edge.id} überdecken sich kollinear außerhalb des Ports`,
        });
      }
    }
  }
  return violations;
}

function refCheckClearance(
  edges: readonly RoutedEdge[],
  nodes: readonly NodeRect[],
  tokens: RoutingTokens = ROUTING_TOKENS
): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  const clearance = tokens.cableClearance;
  for (const edge of edges) {
    const rects = nodes.filter((node) => node.id !== edge.source && node.id !== edge.target);
    for (const segment of waypointsToSegments(edge.waypoints)) {
      for (const rect of rects) {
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
  const geometryByEdge = edges.map((edge) => ({ edge, geometry: routedPathGeometry(edge.waypoints) }));
  const bundleSizes = portBundleSizes(edges);
  for (let i = 0; i < geometryByEdge.length; i++) {
    for (let j = i + 1; j < geometryByEdge.length; j++) {
      const a = geometryByEdge[i]!;
      const b = geometryByEdge[j]!;
      for (const s1 of a.geometry.segments) {
        for (const s2 of b.geometry.segments) {
          if (isPortBundleProximity(a.geometry, b.geometry, s1, s2, tokens.portFacingClearance, bundleSizes))
            continue;
          const verdict = classifySegmentAgainstSegment(s1, s2, clearance);
          if (verdict.class === 'weighted' && verdict.distance !== undefined) {
            violations.push({
              invariant: 'I3',
              edgeId: a.edge.id,
              otherId: b.edge.id,
              detail: `Abstand ${verdict.distance.toFixed(1)}px < cableClearance ${clearance}px zwischen Kanten ${a.edge.id} und ${b.edge.id}`,
            });
          }
        }
      }
    }
  }
  return violations;
}

function refCountCrossings(edges: readonly RoutedEdge[]): number {
  let crossings = 0;
  const segmentsById = edges.map((edge) => waypointsToSegments(edge.waypoints));
  for (let i = 0; i < segmentsById.length; i++) {
    for (let j = i + 1; j < segmentsById.length; j++) {
      for (const s1 of segmentsById[i]!) {
        for (const s2 of segmentsById[j]!) {
          if (segmentsCross(s1, s2)) crossings += 1;
        }
      }
    }
  }
  return crossings;
}

const refHasCollinearOverlap = (a: Segment, b: Segment): boolean => {
  const aHorizontal = Math.abs(a[0].y - a[1].y) <= EPS;
  const bHorizontal = Math.abs(b[0].y - b[1].y) <= EPS;
  if (aHorizontal !== bHorizontal) return false;
  if (aHorizontal) {
    if (Math.abs(a[0].y - b[0].y) > EPS) return false;
    return (
      Math.min(Math.max(a[0].x, a[1].x), Math.max(b[0].x, b[1].x)) -
        Math.max(Math.min(a[0].x, a[1].x), Math.min(b[0].x, b[1].x)) >
      EPS
    );
  }
  if (Math.abs(a[0].x - b[0].x) > EPS) return false;
  return (
    Math.min(Math.max(a[0].y, a[1].y), Math.max(b[0].y, b[1].y)) -
      Math.max(Math.min(a[0].y, a[1].y), Math.min(b[0].y, b[1].y)) >
    EPS
  );
};

function refNudgeQuality(paths: Point[][]): NudgeQuality {
  const segments = paths.map((points) => waypointsToSegments(simplifyWaypoints(points)));
  let overlaps = 0;
  let crossings = 0;
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      const a = segments[i]!;
      const b = segments[j]!;
      let hasOverlap = false;
      for (let ai = 1; ai < a.length - 1; ai++) {
        for (let bi = 1; bi < b.length - 1; bi++) {
          if (refHasCollinearOverlap(a[ai]!, b[bi]!)) hasOverlap = true;
        }
      }
      if (hasOverlap) overlaps++;
      for (let ai = 0; ai < a.length; ai++) {
        for (let bi = 0; bi < b.length; bi++) {
          if (segmentsCross(a[ai]!, b[bi]!)) crossings++;
        }
      }
    }
  }
  return {
    overlaps,
    crossings,
    bends: paths.reduce((sum, points) => sum + countBends(points), 0),
    length: paths.reduce((sum, points) => sum + pathLength(points), 0),
  };
}

// ---------------------------------------------------------------------------
// Plan builders (deterministic)
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSeededOrthogonalPlan(seed: number, edgeCount: number, nodeCount: number) {
  const rand = mulberry32(seed);
  const snap = (v: number) => Math.round(v / 4) * 4;
  const nodes: NodeRect[] = [];
  for (let i = 0; i < nodeCount; i++) {
    nodes.push({
      id: `rn-${i}`,
      x: snap(rand() * 800),
      y: snap(rand() * 600),
      width: 80 + snap(rand() * 80),
      height: 60 + snap(rand() * 60),
    });
  }
  // Pool of shared ports so port-bundle overlap/proximity rules get exercised.
  const ports: Point[] = [];
  for (let i = 0; i < Math.max(4, Math.floor(edgeCount / 3)); i++) {
    ports.push({ x: snap(rand() * 800), y: snap(rand() * 600) });
  }
  const edges: RoutedEdge[] = [];
  for (let i = 0; i < edgeCount; i++) {
    const start = ports[Math.floor(rand() * ports.length)]!;
    const waypoints: Point[] = [{ x: start.x, y: start.y }];
    let cur = { x: start.x, y: start.y };
    const steps = 2 + Math.floor(rand() * 5);
    let horizontal = rand() < 0.5;
    for (let s = 0; s < steps; s++) {
      const delta = (rand() < 0.5 ? -1 : 1) * (8 + snap(rand() * 240));
      cur = horizontal ? { x: cur.x + delta, y: cur.y } : { x: cur.x, y: cur.y + delta };
      waypoints.push(cur);
      horizontal = !horizontal;
    }
    edges.push({
      id: `re-${i}`,
      source: `rn-${i % nodeCount}`,
      target: `rn-${(i + 1) % nodeCount}`,
      waypoints,
    });
  }
  return { edges, nodes };
}

// ---------------------------------------------------------------------------
// Differential parity & deterministic 3x count scaling tests
// (Wall-clock 3x/1x runtime scaling ratios live in benchmarks/edgeRoutingPerf.bench.ts)
// ---------------------------------------------------------------------------

describe('spatial-grid differential parity against all-pairs reference', () => {
  it('matches all-pairs reference byte-identically on the 36-node / 134-edge reference plan', () => {
    const { routed, rects } = buildTiledReferencePlan(1);
    const context = createValidationContext(routed, rects);

    expect(checkEdgeNodeCollisions(routed, rects)).toEqual(refCheckEdgeNodeCollisions(routed, rects));
    expect(checkEdgeNodeCollisions(routed, rects, context)).toEqual(
      refCheckEdgeNodeCollisions(routed, rects)
    );

    expect(checkEdgeEdgeOverlaps(routed)).toEqual(refCheckEdgeEdgeOverlaps(routed));
    expect(checkEdgeEdgeOverlaps(routed, context)).toEqual(refCheckEdgeEdgeOverlaps(routed));

    expect(checkClearance(routed, rects)).toEqual(refCheckClearance(routed, rects));
    expect(checkClearance(routed, rects, ROUTING_TOKENS, context)).toEqual(refCheckClearance(routed, rects));

    const fused = checkCoreInvariants(routed, rects, ROUTING_TOKENS, context);
    expect(fused.i1).toEqual(refCheckEdgeNodeCollisions(routed, rects));
    expect(fused.i2).toEqual(refCheckEdgeEdgeOverlaps(routed));
    expect(fused.i3).toEqual(refCheckClearance(routed, rects));
    expect(checkCoreInvariants(routed, rects)).toEqual(fused);

    expect(countCrossings(routed)).toBe(refCountCrossings(routed));

    const paths = routed.map((edge) => edge.waypoints);
    expect(nudgeQuality(paths)).toEqual(refNudgeQuality(paths));
  });

  it('matches all-pairs reference byte-identically on randomized orthogonal plans', () => {
    for (const seed of [1, 7, 42, 1337, 9001]) {
      const { edges, nodes } = buildSeededOrthogonalPlan(seed, 32, 12);
      const context = createValidationContext(edges, nodes);

      const refI1 = refCheckEdgeNodeCollisions(edges, nodes);
      const refI2 = refCheckEdgeEdgeOverlaps(edges);
      const refI3 = refCheckClearance(edges, nodes);

      expect(checkEdgeNodeCollisions(edges, nodes, context)).toEqual(refI1);
      expect(checkEdgeEdgeOverlaps(edges, context)).toEqual(refI2);
      expect(checkClearance(edges, nodes, ROUTING_TOKENS, context)).toEqual(refI3);

      const fused = checkCoreInvariants(edges, nodes, ROUTING_TOKENS, context);
      expect(fused.i1).toEqual(refI1);
      expect(fused.i2).toEqual(refI2);
      expect(fused.i3).toEqual(refI3);

      expect(countCrossings(edges)).toBe(refCountCrossings(edges));

      const paths = edges.map((edge) => edge.waypoints);
      expect(nudgeQuality(paths)).toEqual(refNudgeQuality(paths));
    }
  });

  it('matches standalone and reference checks for custom tokens.cableClearance values', () => {
    const { edges, nodes } = buildSeededOrthogonalPlan(42, 24, 10);
    const context = createValidationContext(edges, nodes);

    for (const customClearance of [0, 4, 24]) {
      const customTokens: RoutingTokens = { ...ROUTING_TOKENS, cableClearance: customClearance };
      const fused = checkCoreInvariants(edges, nodes, customTokens, context);

      expect(fused.i1).toEqual(checkEdgeNodeCollisions(edges, nodes, context));
      expect(fused.i1).toEqual(refCheckEdgeNodeCollisions(edges, nodes));
      expect(fused.i2).toEqual(checkEdgeEdgeOverlaps(edges, context));
      expect(fused.i2).toEqual(refCheckEdgeEdgeOverlaps(edges));
      expect(fused.i3).toEqual(checkClearance(edges, nodes, customTokens, context));
      expect(fused.i3).toEqual(refCheckClearance(edges, nodes, customTokens));

      const invReport = checkInvariants(edges, nodes, customTokens);
      expect(invReport.I1).toEqual(fused.i1);
      expect(invReport.I2).toEqual(fused.i2);
      expect(invReport.I3).toEqual(fused.i3);
    }
  });

  it('preserves I3 hits on remaining segment pairs even after (i, j) already triggered I2', () => {
    // Shared start port (0, 0):
    // - Middle segments overlap collinearly outside stubs (y=120, x=100..200) -> I2 (reported once for pair).
    // - Further segments run parallel 4px apart beyond port corridor (y=200 vs y=204, x=220..320) -> I3.
    const edges: RoutedEdge[] = [
      {
        id: 'e-a',
        source: 'n1',
        target: 'n2',
        waypoints: [
          { x: 0, y: 0 },
          { x: 40, y: 0 },
          { x: 40, y: 120 },
          { x: 220, y: 120 },
          { x: 220, y: 200 },
          { x: 320, y: 200 },
          { x: 320, y: 260 },
        ],
      },
      {
        id: 'e-b',
        source: 'n1',
        target: 'n3',
        waypoints: [
          { x: 0, y: 0 },
          { x: 80, y: 0 },
          { x: 80, y: 120 },
          { x: 200, y: 120 },
          { x: 200, y: 204 },
          { x: 320, y: 204 },
          { x: 320, y: 280 },
        ],
      },
    ];
    const nodes: NodeRect[] = [];
    const context = createValidationContext(edges, nodes);
    const fused = checkCoreInvariants(edges, nodes, ROUTING_TOKENS, context);

    expect(fused.i2).toHaveLength(1);
    expect(fused.i2).toEqual(refCheckEdgeEdgeOverlaps(edges));
    expect(fused.i3.length).toBeGreaterThan(0);
    expect(fused.i3).toEqual(refCheckClearance(edges, nodes));
    expect(fused.i3).toEqual(checkClearance(edges, nodes, ROUTING_TOKENS, context));
  });
});

describe('deterministic 3x count scaling on 1x (134 edges) vs 3x (402 edges) tiled plans', () => {
  it('scales violation, quality, and nudge counts linearly by 3x across disjoint tiled plans', () => {
    const plan1x = buildTiledReferencePlan(1);
    const plan3x = buildTiledReferencePlan(3);

    const report1x = validateFinalRouting(plan1x.routed, plan1x.rects);
    const report3x = validateFinalRouting(plan3x.routed, plan3x.rects);
    expect(report3x.counts.edgeNodeCollisions).toBe(report1x.counts.edgeNodeCollisions * 3);
    expect(report3x.counts.edgeEdgeOverlaps).toBe(report1x.counts.edgeEdgeOverlaps * 3);
    expect(report3x.counts.clearanceViolations).toBe(report1x.counts.clearanceViolations * 3);

    const quality1x = measureRoutingQuality(plan1x.routed, plan1x.rects, report1x);
    const quality3x = measureRoutingQuality(plan3x.routed, plan3x.rects, report3x);
    expect(quality3x.hardViolations).toBe(quality1x.hardViolations * 3);
    expect(quality3x.crossings).toBe(quality1x.crossings * 3);
    expect(quality3x.bends).toBe(quality1x.bends * 3);
    expect(quality3x.defects).toBe(quality1x.defects * 3);

    const nudge1x = nudgeQuality(plan1x.routed.map((edge) => edge.waypoints));
    const nudge3x = nudgeQuality(plan3x.routed.map((edge) => edge.waypoints));
    expect(nudge3x.overlaps).toBe(nudge1x.overlaps * 3);
    expect(nudge3x.crossings).toBe(nudge1x.crossings * 3);
    expect(nudge3x.bends).toBe(nudge1x.bends * 3);
  });
});
