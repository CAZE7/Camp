import type { Point, Rect } from './pathfinding';
import {
  isOrthogonalPath,
  containsPoint,
  stitchOrthogonal,
  routeDefectScore,
  pathLength,
  simplifyWaypoints,
  waypointsToSegments,
  type Segment,
} from './pathfinding';
import {
  areCollinearWith,
  collinearOverlap,
  countBends,
  createIndexedNodeRect,
  createIndexedSegment,
  createSpatialQueryScratch,
  hasMinimumStubs,
  MutableSpatialGridIndex,
  orientationsOf,
  segmentHitsRect,
  segmentsCross,
  segmentsCrossWith,
  SpatialGridIndex,
  type IndexedNodeRect,
  type IndexedSegment,
  type SpatialQueryScratch,
} from '../../../lib/routing/geometry';
import { ROUTING_TOKENS } from '../../../lib/routing/tokens';
import { compareIds } from '../../../lib/sortOrder';

/**
 * Globales orthogonales Nudging (libavoid-Phase 2).
 *
 * Parallele Innenstücke werden deterministisch auf Lanes verteilt.
 * Handle-Punkte bleiben. Wo ein Stub nicht mitwandern darf, setzt
 * `stitchOrthogonal` einen Ellbogen — der Pfad bleibt rechtwinklig.
 */

export const NUDGE_GAP = ROUTING_TOKENS.laneGrid; // WP-1: Token `laneGrid`
export const NUDGE_THRESHOLD = 10;
export const NUDGE_MIN_OVERLAP = ROUTING_TOKENS.cableClearance; // WP-1: Token `cableClearance`
const MAX_NUDGE_REFLOW_STEPS = 3;
const MAX_NUDGE_REFLOW_PASSES = 2;

const EPS = 1e-6;

/** Gebundener Lesezugriff in abgesicherten Schleifen — siehe pathfinding.at. */
const at = <T>(arr: readonly T[], i: number): T => {
  const v = arr[i];
  if (v === undefined) {
    throw new RangeError(`nudge.at: Index ${i} außerhalb (Länge ${arr.length})`);
  }
  return v;
};

export type NudgePath = { id: string; waypoints: Point[] };

type Seg = {
  path: number;
  i0: number;
  i1: number;
  lo: number;
  hi: number;
  perp: number;
};

const clonePaths = (paths: NudgePath[]): Point[][] =>
  paths.map((p) => p.waypoints.map((pt) => ({ x: pt.x, y: pt.y })));

const rangesOverlap = (aLo: number, aHi: number, bLo: number, bHi: number): boolean =>
  aHi >= bLo + NUDGE_MIN_OVERLAP && bHi >= aLo + NUDGE_MIN_OVERLAP;

/**
 * Segmente zwischen Stub und Gegen-Stub (i = 1 .. n-3).
 * Der lange Lauf eines 5-Punkt-L (Elbow→T2) ist damit dabei.
 * Handles (0, n-1) bleiben unangetastet.
 */
const collectInterior = (pts: Point[], axis: 'h' | 'v'): Seg[] => {
  const n = pts.length;
  if (n < 4) return [];
  const segs: Seg[] = [];
  const last = n - 3;
  for (let i = 1; i <= last; i++) {
    const a = at(pts, i);
    const b = at(pts, i + 1);
    if (axis === 'h') {
      if (Math.abs(a.y - b.y) > EPS) continue;
      segs.push({
        path: -1,
        i0: i,
        i1: i + 1,
        lo: Math.min(a.x, b.x),
        hi: Math.max(a.x, b.x),
        perp: a.y,
      });
    } else {
      if (Math.abs(a.x - b.x) > EPS) continue;
      segs.push({
        path: -1,
        i0: i,
        i1: i + 1,
        lo: Math.min(a.y, b.y),
        hi: Math.max(a.y, b.y),
        perp: a.x,
      });
    }
  }
  return segs;
};

const clustersOf = (segs: Seg[]): number[][] => {
  const n = segs.length;
  const parent = new Array<number>(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (a: number): number => {
    while (at(parent, a) !== a) {
      parent[a] = at(parent, at(parent, a));
      a = at(parent, a);
    }
    return a;
  };
  const union = (a: number, b: number) => {
    a = find(a);
    b = find(b);
    if (a !== b) parent[b] = a;
  };

  const cells = new Map<number, Map<number, number[]>>();
  const seen = new Set<number>();
  const candidateIndices: number[] = [];
  const alongCellSize = NUDGE_MIN_OVERLAP;

  for (let i = 0; i < n; i++) {
    const segment = at(segs, i);
    if (segment.hi - segment.lo < alongCellSize) continue;
    const perpendicularCell = Math.floor(segment.perp / NUDGE_THRESHOLD);
    const minAlongCell = Math.floor(segment.lo / alongCellSize);
    const maxAlongCell = Math.floor(segment.hi / alongCellSize);
    seen.clear();
    candidateIndices.length = 0;

    // Any pair close enough in the perpendicular axis occupies either the
    // same perpendicular cell or one of its neighbors. Overlap >= one along
    // cell guarantees at least one shared along cell. Restore ascending input
    // order before unioning so component roots and downstream lane order match
    // the previous all-pairs scan exactly.
    for (let neighborPerp = perpendicularCell - 1; neighborPerp <= perpendicularCell + 1; neighborPerp++) {
      const perpBuckets = cells.get(neighborPerp);
      if (!perpBuckets) continue;
      for (let alongCell = minAlongCell; alongCell <= maxAlongCell; alongCell++) {
        const bucket = perpBuckets.get(alongCell);
        if (!bucket) continue;
        for (let bucketIndex = 0; bucketIndex < bucket.length; bucketIndex++) {
          const j = at(bucket, bucketIndex);
          if (seen.has(j)) continue;
          seen.add(j);
          candidateIndices.push(j);
        }
      }
    }
    candidateIndices.sort((a, b) => a - b);
    for (let candidateIndex = 0; candidateIndex < candidateIndices.length; candidateIndex++) {
      const j = at(candidateIndices, candidateIndex);
      const other = at(segs, j);
      if (Math.abs(segment.perp - other.perp) > NUDGE_THRESHOLD) continue;
      if (!rangesOverlap(segment.lo, segment.hi, other.lo, other.hi)) continue;
      union(i, j);
    }

    let perpBuckets = cells.get(perpendicularCell);
    if (!perpBuckets) {
      perpBuckets = new Map<number, number[]>();
      cells.set(perpendicularCell, perpBuckets);
    }
    for (let alongCell = minAlongCell; alongCell <= maxAlongCell; alongCell++) {
      const bucket = perpBuckets.get(alongCell);
      if (bucket) bucket.push(i);
      else perpBuckets.set(alongCell, [i]);
    }
  }

  const buckets = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const list = buckets.get(r);
    if (list) list.push(i);
    else buckets.set(r, [i]);
  }
  return Array.from(buckets.values()).filter((g) => g.length > 1);
};

/**
 * Bewegt innere Punkte sowie Stub-Endpunkte nur entlang ihrer Stub-Achse.
 * Damit bleiben Quell-/Ziel-Handle und Austrittsrichtung erhalten.
 */
const isSafeNudgeVertex = (points: Point[], index: number, axis: 'h' | 'v', delta: number): boolean => {
  const n = points.length;
  if (index < 1 || index > n - 2) return false;
  if (index !== 1 && index !== n - 2) return true;
  const first = at(points, index === 1 ? 0 : n - 2);
  const last = at(points, index === 1 ? 1 : n - 1);
  const verticalStub = Math.abs(first.x - last.x) <= EPS;
  if (axis === 'h' ? !verticalStub : verticalStub) return false;
  const before = axis === 'h' ? last.y - first.y : last.x - first.x;
  const after = before + (index === 1 ? delta : -delta);
  return Math.sign(after) === Math.sign(before) && Math.abs(after) >= ROUTING_TOKENS.stubMin - EPS;
};

type ObstacleQueryContext = {
  readonly index: SpatialGridIndex<IndexedNodeRect>;
  readonly scratch: SpatialQueryScratch;
  readonly candidates: number[];
};

const segmentHitsIndexedObstacles = (
  a: Point,
  b: Point,
  start: Point,
  end: Point,
  obstacles: ObstacleQueryContext
): boolean => {
  if (obstacles.index.size === 0) return false;
  // Non-orthogonal fallback matches `segmentHitsRect` (which returns true for any diagonal segment).
  if (Math.abs(a.x - b.x) > EPS && Math.abs(a.y - b.y) > EPS) {
    const items = obstacles.index.items;
    for (let i = 0; i < items.length; i++) {
      const r = items[i]!.rect;
      if (containsPoint(r, start) || containsPoint(r, end)) continue;
      return true;
    }
    return false;
  }
  obstacles.index.queryBoundsInto(
    Math.min(a.x, b.x),
    Math.max(a.x, b.x),
    Math.min(a.y, b.y),
    Math.max(a.y, b.y),
    0,
    obstacles.candidates,
    obstacles.scratch
  );
  const items = obstacles.index.items;
  for (let i = 0; i < obstacles.candidates.length; i++) {
    const r = items[obstacles.candidates[i]!]!.rect;
    if (containsPoint(r, start) || containsPoint(r, end)) continue;
    if (segmentHitsRect(a, b, r)) return true;
  }
  return false;
};

const pathHitsIndexedObstacles = (
  points: Point[],
  start: Point,
  end: Point,
  obstacles: ObstacleQueryContext
): boolean => {
  if (obstacles.index.size === 0) return false;
  for (let i = 0; i < points.length - 1; i++) {
    if (segmentHitsIndexedObstacles(at(points, i), at(points, i + 1), start, end, obstacles)) return true;
  }
  return false;
};

const groupSegmentsAt = (points: Point[], segs: Seg[], indices: number[], axis: 'h' | 'v'): Seg[] => {
  const out: Seg[] = [];
  for (let i = 0; i < indices.length; i++) {
    const seg = at(segs, at(indices, i));
    const a = at(points, seg.i0);
    const b = at(points, seg.i1);
    const aAlong = axis === 'h' ? a.x : a.y;
    const bAlong = axis === 'h' ? b.x : b.y;
    out.push({
      ...seg,
      lo: Math.min(aAlong, bAlong),
      hi: Math.max(aAlong, bAlong),
      perp: axis === 'h' ? a.y : a.x,
    });
  }
  return out;
};

type PathSegmentIndexContext = {
  readonly index: MutableSpatialGridIndex<IndexedSegment>;
  readonly segmentsByPath: Segment[][];
  readonly slotsByPath: number[][];
  readonly queryScratch: SpatialQueryScratch;
  readonly countedState: SpatialQueryScratch;
  readonly candidates: number[];
};

const createPathSegmentIndexContext = (paths: readonly Point[][]): PathSegmentIndexContext => {
  const index = new MutableSpatialGridIndex<IndexedSegment>();
  const segmentsByPath = new Array<Segment[]>(paths.length);
  const slotsByPath = new Array<number[]>(paths.length);
  for (let pathIdx = 0; pathIdx < paths.length; pathIdx++) {
    const segs = waypointsToSegments(at(paths, pathIdx));
    segmentsByPath[pathIdx] = segs;
    const slots = new Array<number>(segs.length);
    for (let si = 0; si < segs.length; si++) {
      slots[si] = index.insert(createIndexedSegment(pathIdx, si, at(segs, si)));
    }
    slotsByPath[pathIdx] = slots;
  }
  return {
    index,
    segmentsByPath,
    slotsByPath,
    queryScratch: createSpatialQueryScratch(index.slotCapacity),
    countedState: createSpatialQueryScratch(index.slotCapacity),
    candidates: [],
  };
};

const updatePathSegmentIndex = (
  ctx: PathSegmentIndexContext,
  pathIdx: number,
  newSegments: Segment[]
): void => {
  const oldSlots = at(ctx.slotsByPath, pathIdx);
  for (let i = 0; i < oldSlots.length; i++) {
    ctx.index.remove(at(oldSlots, i));
  }
  ctx.segmentsByPath[pathIdx] = newSegments;
  const newSlots = new Array<number>(newSegments.length);
  for (let si = 0; si < newSegments.length; si++) {
    newSlots[si] = ctx.index.insert(createIndexedSegment(pathIdx, si, at(newSegments, si)));
  }
  ctx.slotsByPath[pathIdx] = newSlots;
};

const segmentsOverlapOrCross = (a: Segment, b: Segment): boolean => {
  const a0 = a[0];
  const a1 = a[1];
  const b0 = b[0];
  const b1 = b[1];
  const aHoriz = Math.abs(a0.y - a1.y) <= EPS;
  const aVert = Math.abs(a0.x - a1.x) <= EPS;
  const bHoriz = Math.abs(b0.y - b1.y) <= EPS;
  const bVert = Math.abs(b0.x - b1.x) <= EPS;

  if (aHoriz && bHoriz && !aVert && !bVert) {
    if (Math.abs(a0.y - b0.y) > EPS) return false;
    return (
      Math.min(Math.max(a0.x, a1.x), Math.max(b0.x, b1.x)) -
        Math.max(Math.min(a0.x, a1.x), Math.min(b0.x, b1.x)) >
      EPS
    );
  }
  if (aVert && bVert && !aHoriz && !bHoriz) {
    if (Math.abs(a0.x - b0.x) > EPS) return false;
    return (
      Math.min(Math.max(a0.y, a1.y), Math.max(b0.y, b1.y)) -
        Math.max(Math.min(a0.y, a1.y), Math.min(b0.y, b1.y)) >
      EPS
    );
  }
  if (aHoriz && bVert && !aVert && !bHoriz) {
    const minAx = Math.min(a0.x, a1.x);
    const maxAx = Math.max(a0.x, a1.x);
    const minBy = Math.min(b0.y, b1.y);
    const maxBy = Math.max(b0.y, b1.y);
    if (b0.x > minAx + EPS && b0.x < maxAx - EPS && a0.y > minBy + EPS && a0.y < maxBy - EPS) {
      return true;
    }
    if (b0.x < minAx - EPS || b0.x > maxAx + EPS || a0.y < minBy - EPS || a0.y > maxBy + EPS) {
      return false;
    }
  } else if (aVert && bHoriz && !aHoriz && !bVert) {
    const minBx = Math.min(b0.x, b1.x);
    const maxBx = Math.max(b0.x, b1.x);
    const minAy = Math.min(a0.y, a1.y);
    const maxAy = Math.max(a0.y, a1.y);
    if (a0.x > minBx + EPS && a0.x < maxBx - EPS && b0.y > minAy + EPS && b0.y < maxAy - EPS) {
      return true;
    }
    if (a0.x < minBx - EPS || a0.x > maxBx + EPS || b0.y < minAy - EPS || b0.y > maxAy + EPS) {
      return false;
    }
  }
  const o = orientationsOf(a, b);
  return (areCollinearWith(o) && collinearOverlap(a, b)) || segmentsCrossWith(o);
};

/** Wie pathfinding.countCrossings, aber ohne die für Nudge irrelevante Clearance-Distanz — räumlich indiziert. */
const crossingOrOverlapCountIndexed = (
  own: readonly Segment[],
  excludePath: number,
  ctx: PathSegmentIndexContext,
  limit: number = Number.POSITIVE_INFINITY
): number => {
  if (own.length === 0) return 0;

  const segmentIndex = ctx.index;
  const indexed = segmentIndex.items;
  const slotCapacity = segmentIndex.slotCapacity;
  const countedState = ctx.countedState;
  if (countedState.visited.length < slotCapacity) {
    countedState.visited = new Uint32Array(slotCapacity);
    countedState.stamp = 0;
  }
  let stamp = ++countedState.stamp;
  if (stamp === 0xffffffff) {
    countedState.visited.fill(0);
    stamp = 1;
    countedState.stamp = 1;
  }
  const counted = countedState.visited;
  const candidates = ctx.candidates;
  const queryScratch = ctx.queryScratch;
  let count = 0;

  for (let j = 0; j < own.length; j++) {
    const self = at(own, j);
    segmentIndex.querySegmentInto(self, 0, candidates, queryScratch);
    for (let ci = 0; ci < candidates.length; ci++) {
      const idx = candidates[ci]!;
      if (counted[idx] === stamp) continue;
      const cand = indexed[idx];
      if (!cand || cand.edgeIndex === excludePath) continue;
      if (segmentsOverlapOrCross(self, cand.segment)) {
        counted[idx] = stamp;
        if (++count > limit) return count;
      }
    }
  }

  return count;
};

const addPlacedSegments = (placedByBucket: Map<number, Seg[]>, segments: readonly Seg[]): void => {
  for (let i = 0; i < segments.length; i++) {
    const seg = at(segments, i);
    const bucketKey = Math.floor(seg.perp);
    const bucket = placedByBucket.get(bucketKey);
    if (bucket) bucket.push(seg);
    else placedByBucket.set(bucketKey, [seg]);
  }
};

const conflictsWithPlacedBeforeClone = (
  currentPath: readonly Point[],
  segs: readonly Seg[],
  list: readonly number[],
  axis: 'h' | 'v',
  delta: number,
  movedVisited: Uint32Array,
  movedStamp: number,
  placedByBucket: ReadonlyMap<number, readonly Seg[]>
): boolean => {
  if (placedByBucket.size === 0) return false;
  for (let i = 0; i < list.length; i++) {
    const seg = at(segs, at(list, i));
    const a = at(currentPath, seg.i0);
    const b = at(currentPath, seg.i1);
    const aAlong = axis === 'h' ? a.x : a.y;
    const bAlong = axis === 'h' ? b.x : b.y;
    const lo = Math.min(aAlong, bAlong);
    const hi = Math.max(aAlong, bAlong);
    const perp = (axis === 'h' ? a.y : a.x) + (movedVisited[seg.i0] === movedStamp ? delta : 0);
    const baseBucket = Math.floor(perp);
    for (let bucketKey = baseBucket - 1; bucketKey <= baseBucket + 1; bucketKey++) {
      const bucket = placedByBucket.get(bucketKey);
      if (!bucket) continue;
      for (let j = 0; j < bucket.length; j++) {
        const other = at(bucket, j);
        if (other.path === seg.path) continue;
        if (Math.abs(perp - other.perp) <= EPS && Math.min(hi, other.hi) - Math.max(lo, other.lo) > EPS) {
          return true;
        }
      }
    }
  }
  return false;
};

type CandidateSafetyContext = {
  start: Point;
  end: Point;
  obstacles: ObstacleQueryContext;
  originalDefect: number;
  originalHitsObstacles: boolean;
};

const pathHitsChangedSegments = (
  points: Point[],
  original: Point[],
  start: Point,
  end: Point,
  obstacles: ObstacleQueryContext
): boolean => {
  if (points.length !== original.length) return pathHitsIndexedObstacles(points, start, end, obstacles);
  for (let i = 0; i < points.length - 1; i++) {
    const segStart = at(points, i);
    const segEnd = at(points, i + 1);
    const originalStart = at(original, i);
    const originalEnd = at(original, i + 1);
    if (
      segStart.x !== originalStart.x ||
      segStart.y !== originalStart.y ||
      segEnd.x !== originalEnd.x ||
      segEnd.y !== originalEnd.y
    ) {
      if (segmentHitsIndexedObstacles(segStart, segEnd, start, end, obstacles)) return true;
    }
  }
  return false;
};

const candidateIsSafe = (
  candidate: Point[],
  original: Point[],
  context: CandidateSafetyContext
): Point[] | null => {
  const repaired = stitchOrthogonal(candidate);
  if (!isOrthogonalPath(repaired) || !hasMinimumStubs(repaired)) return null;
  if (context.obstacles.index.size > 0) {
    const hitsObstacles = context.originalHitsObstacles
      ? pathHitsIndexedObstacles(repaired, context.start, context.end, context.obstacles)
      : pathHitsChangedSegments(repaired, original, context.start, context.end, context.obstacles);
    if (hitsObstacles) return null;
  }
  return routeDefectScore(repaired) <= context.originalDefect + EPS ? repaired : null;
};

const applyAxisPass = (
  clones: Point[][],
  originals: Point[][],
  pathIds: string[],
  axis: 'h' | 'v',
  gap: number,
  safetyByPath: CandidateSafetyContext[],
  fixedIds: ReadonlySet<string>,
  segmentContext: PathSegmentIndexContext
): boolean => {
  let changed = false;
  const segs: Seg[] = [];
  for (let p = 0; p < originals.length; p++) {
    const found = collectInterior(at(originals, p), axis);
    for (let k = 0; k < found.length; k++) {
      const seg = at(found, k);
      seg.path = p;
      segs.push(seg);
    }
  }
  if (segs.length < 2) return false;

  const movedScratch = createSpatialQueryScratch(16);
  const movedIndices: number[] = [];
  const groups = clustersOf(segs);
  for (let g = 0; g < groups.length; g++) {
    const group = at(groups, g);
    const byPath = new Map<number, number[]>();
    for (let t = 0; t < group.length; t++) {
      const si = at(group, t);
      const p = at(segs, si).path;
      const list = byPath.get(p);
      if (list) list.push(si);
      else byPath.set(p, [si]);
    }
    if (byPath.size < 2) continue;

    const firstSegIndexOf = (pathIdx: number): number => at(byPath.get(pathIdx)!, 0);
    const pathOrder = Array.from(byPath.keys()).sort((pa, pb) => {
      const da = at(segs, firstSegIndexOf(pa)).perp - at(segs, firstSegIndexOf(pb)).perp;
      if (Math.abs(da) > EPS) return da;
      return compareIds(at(pathIds, pa), at(pathIds, pb));
    });

    let mean = 0;
    for (let i = 0; i < pathOrder.length; i++) {
      mean += at(segs, firstSegIndexOf(at(pathOrder, i))).perp;
    }
    mean /= pathOrder.length;

    // A centered assignment can be locally impossible: the lane may shorten
    // a target stub below stubMin, or an obstacle may occupy it. Reflow in
    // stable laneGrid increments instead of reverting each blocked path to
    // its overlapping original lane (the Camper I2 regression).
    const placed = new Map<number, Seg[]>();
    // Locked routes keep their exact geometry but still reserve their lane so
    // movable siblings route around the user's fixed choice.
    for (const p of pathOrder) {
      if (!fixedIds.has(at(pathIds, p))) continue;
      addPlacedSegments(placed, groupSegmentsAt(at(clones, p), segs, byPath.get(p)!, axis));
    }
    const laneStep = Math.abs(gap);
    for (let k = 0; k < pathOrder.length; k++) {
      const p = at(pathOrder, k);
      if (fixedIds.has(at(pathIds, p))) continue;
      const first = at(segs, firstSegIndexOf(p));
      const ideal = mean + (k - (pathOrder.length - 1) / 2) * gap;
      const originalPath = at(originals, p);
      const currentPath = at(clones, p);
      const list = byPath.get(p)!;
      const currentLane = axis === 'h' ? at(currentPath, first.i0).y : at(currentPath, first.i0).x;
      let currentCrossings: number | undefined;
      let accepted: Point[] | undefined;
      let acceptedSegments: Seg[] | undefined;
      // Bound the local search in laneGrid units. If no candidate survives all
      // geometry, obstacle, stub, crossing and placed-lane checks, keep this
      // member's existing route rather than accepting an unsafe detour.
      const maxSearch = Math.min(pathOrder.length, MAX_NUDGE_REFLOW_STEPS);

      for (let distance = 0; distance <= maxSearch && !accepted; distance++) {
        const offsets = distance === 0 ? [0] : [distance * laneStep, -distance * laneStep];
        for (let oi = 0; oi < offsets.length; oi++) {
          const target = ideal + at(offsets, oi);
          const delta = target - currentLane;

          if (movedScratch.visited.length < currentPath.length) {
            movedScratch.visited = new Uint32Array(currentPath.length);
            movedScratch.stamp = 0;
          }
          let movedStamp = ++movedScratch.stamp;
          if (movedStamp === 0xffffffff) {
            movedScratch.visited.fill(0);
            movedStamp = 1;
            movedScratch.stamp = 1;
          }
          const movedVisited = movedScratch.visited;
          movedIndices.length = 0;

          for (let s = 0; s < list.length; s++) {
            const seg = at(segs, at(list, s));
            if (
              !isSafeNudgeVertex(originalPath, seg.i0, axis, delta) ||
              !isSafeNudgeVertex(originalPath, seg.i1, axis, delta)
            ) {
              continue;
            }
            if (movedVisited[seg.i0] !== movedStamp) {
              movedVisited[seg.i0] = movedStamp;
              movedIndices.push(seg.i0);
            }
            if (movedVisited[seg.i1] !== movedStamp) {
              movedVisited[seg.i1] = movedStamp;
              movedIndices.push(seg.i1);
            }
          }

          if (movedIndices.length === 0 && Math.abs(delta) > EPS) continue;
          if (
            conflictsWithPlacedBeforeClone(
              currentPath,
              segs,
              list,
              axis,
              delta,
              movedVisited,
              movedStamp,
              placed
            )
          ) {
            continue;
          }

          let candidate: Point[];
          if (movedIndices.length === 0) {
            candidate = currentPath;
          } else {
            candidate = new Array<Point>(currentPath.length);
            for (let ci = 0; ci < currentPath.length; ci++) {
              const pt = at(currentPath, ci);
              candidate[ci] = { x: pt.x, y: pt.y };
            }
            for (let mi = 0; mi < movedIndices.length; mi++) {
              const idx = at(movedIndices, mi);
              if (axis === 'h') at(candidate, idx).y += delta;
              else at(candidate, idx).x += delta;
            }
          }

          const repaired = candidateIsSafe(candidate, originalPath, at(safetyByPath, p));
          if (!repaired) continue;
          const repairedSameAsCurrent =
            repaired.length === currentPath.length &&
            repaired.every((pt, idx) => pt.x === at(currentPath, idx).x && pt.y === at(currentPath, idx).y);
          if (!repairedSameAsCurrent) {
            if (currentCrossings === undefined) {
              currentCrossings = crossingOrOverlapCountIndexed(
                at(segmentContext.segmentsByPath, p),
                p,
                segmentContext
              );
            }
            const candidateCrossings = crossingOrOverlapCountIndexed(
              waypointsToSegments(repaired),
              p,
              segmentContext,
              currentCrossings
            );
            if (candidateCrossings > currentCrossings) continue;
          }
          accepted = candidate;
          acceptedSegments = groupSegmentsAt(candidate, segs, list, axis);
          break;
        }
      }

      if (accepted && acceptedSegments) {
        let pathChanged = false;
        for (let i = 0; i < currentPath.length; i++) {
          if (at(currentPath, i).x !== at(accepted, i).x || at(currentPath, i).y !== at(accepted, i).y) {
            pathChanged = true;
            changed = true;
          }
          at(currentPath, i).x = at(accepted, i).x;
          at(currentPath, i).y = at(accepted, i).y;
        }
        if (pathChanged) {
          updatePathSegmentIndex(segmentContext, p, waypointsToSegments(currentPath));
        }
        addPlacedSegments(placed, acceptedSegments);
      } else {
        // Keep the existing path, but reserve its actual lane so later members
        // do not choose the same blocked slot.
        addPlacedSegments(placed, groupSegmentsAt(currentPath, segs, list, axis));
      }
    }
  }
  return changed;
};

/**
 * A single greedy pass can reject a lane only because a later member of the
 * same cluster has not moved yet. Revisit once after all members settle; this
 * bounded second pass uses the updated obstacles/crossing context and cannot
 * loop or change the electrical plan.
 */
const applyAxis = (
  clones: Point[][],
  originals: Point[][],
  pathIds: string[],
  axis: 'h' | 'v',
  gap: number,
  safetyByPath: CandidateSafetyContext[],
  fixedIds: ReadonlySet<string>,
  segmentContext: PathSegmentIndexContext
): void => {
  for (let pass = 0; pass < MAX_NUDGE_REFLOW_PASSES; pass++) {
    if (!applyAxisPass(clones, originals, pathIds, axis, gap, safetyByPath, fixedIds, segmentContext)) break;
  }
};

export type NudgeQuality = { overlaps: number; crossings: number; bends: number; length: number };

type IndexedNudgeSegment = IndexedSegment & {
  readonly isInterior: boolean;
};

const hasCollinearOverlap = (a: Segment, b: Segment): boolean => {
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

export const nudgeQuality = (paths: Point[][]): NudgeQuality => {
  let overlaps = 0;
  let crossings = 0;
  if (paths.length >= 2) {
    const indexedSegments: IndexedNudgeSegment[] = [];
    const pathRanges = new Array<{ start: number; end: number }>(paths.length);
    for (let i = 0; i < paths.length; i++) {
      const start = indexedSegments.length;
      const segs = waypointsToSegments(simplifyWaypoints(at(paths, i)));
      for (let si = 0; si < segs.length; si++) {
        const base = createIndexedSegment(i, si, at(segs, si));
        indexedSegments.push({ ...base, isInterior: si > 0 && si < segs.length - 1 });
      }
      pathRanges[i] = { start, end: indexedSegments.length };
    }

    if (indexedSegments.length >= 2) {
      const segmentIndex = new SpatialGridIndex(indexedSegments);
      const scratch = createSpatialQueryScratch(indexedSegments.length);
      const candidates: number[] = [];
      const overlapEdgeStamp = new Uint32Array(paths.length);
      let edgeStamp = 0;

      for (let i = 0; i < paths.length; i++) {
        const range = pathRanges[i]!;
        if (range.start === range.end) continue;
        const currentStamp = ++edgeStamp;
        for (let idx = range.start; idx < range.end; idx++) {
          const item = indexedSegments[idx]!;
          segmentIndex.queryBoundsInto(item.minX, item.maxX, item.minY, item.maxY, 0, candidates, scratch);
          for (let ci = 0; ci < candidates.length; ci++) {
            const cand = indexedSegments[candidates[ci]!]!;
            const j = cand.edgeIndex;
            if (j <= i) continue;
            if (
              item.isInterior &&
              cand.isInterior &&
              overlapEdgeStamp[j] !== currentStamp &&
              hasCollinearOverlap(item.segment, cand.segment)
            ) {
              overlapEdgeStamp[j] = currentStamp;
              overlaps++;
            }
            if (segmentsCross(item.segment, cand.segment)) {
              crossings++;
            }
          }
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
};

const segmentsCrossFast = (a: Segment, b: Segment): boolean => {
  const a0 = a[0];
  const a1 = a[1];
  const b0 = b[0];
  const b1 = b[1];
  const aHoriz = Math.abs(a0.y - a1.y) <= EPS;
  const aVert = Math.abs(a0.x - a1.x) <= EPS;
  const bHoriz = Math.abs(b0.y - b1.y) <= EPS;
  const bVert = Math.abs(b0.x - b1.x) <= EPS;

  if ((aHoriz && bHoriz) || (aVert && bVert)) return false;
  if (aHoriz && bVert && !aVert && !bHoriz) {
    const minAx = Math.min(a0.x, a1.x);
    const maxAx = Math.max(a0.x, a1.x);
    const minBy = Math.min(b0.y, b1.y);
    const maxBy = Math.max(b0.y, b1.y);
    if (b0.x > minAx + EPS && b0.x < maxAx - EPS && a0.y > minBy + EPS && a0.y < maxBy - EPS) {
      return true;
    }
    if (b0.x < minAx - EPS || b0.x > maxAx + EPS || a0.y < minBy - EPS || a0.y > maxBy + EPS) {
      return false;
    }
  } else if (aVert && bHoriz && !aHoriz && !bVert) {
    const minBx = Math.min(b0.x, b1.x);
    const maxBx = Math.max(b0.x, b1.x);
    const minAy = Math.min(a0.y, a1.y);
    const maxAy = Math.max(a0.y, a1.y);
    if (a0.x > minBx + EPS && a0.x < maxBx - EPS && b0.y > minAy + EPS && b0.y < maxAy - EPS) {
      return true;
    }
    if (a0.x < minBx - EPS || a0.x > maxBx + EPS || b0.y < minAy - EPS || b0.y > maxAy + EPS) {
      return false;
    }
  }
  return segmentsCross(a, b);
};

const countQualityForChangedPaths = (
  index: MutableSpatialGridIndex<IndexedNudgeSegment>,
  slotsByPath: readonly (readonly number[])[],
  changedIndices: readonly number[],
  isChanged: Uint8Array,
  scratch: SpatialQueryScratch,
  candidates: number[],
  overlapEdgeStamp: Uint32Array
): { overlaps: number; crossings: number } => {
  let overlaps = 0;
  let crossings = 0;
  let edgeStamp = 0;
  overlapEdgeStamp.fill(0);

  for (let ci = 0; ci < changedIndices.length; ci++) {
    const i = at(changedIndices, ci);
    const slots = at(slotsByPath, i);
    if (slots.length === 0) continue;
    const currentStamp = ++edgeStamp;
    for (let si = 0; si < slots.length; si++) {
      const item = index.items[at(slots, si)];
      if (!item) continue;
      index.queryBoundsInto(item.minX, item.maxX, item.minY, item.maxY, 0, candidates, scratch);
      for (let ki = 0; ki < candidates.length; ki++) {
        const cand = index.items[candidates[ki]!];
        if (!cand) continue;
        const j = cand.edgeIndex;
        if (j === i) continue;
        if (isChanged[j] && j <= i) continue;
        if (
          item.isInterior &&
          cand.isInterior &&
          overlapEdgeStamp[j] !== currentStamp &&
          hasCollinearOverlap(item.segment, cand.segment)
        ) {
          overlapEdgeStamp[j] = currentStamp;
          overlaps++;
        }
        if (segmentsCrossFast(item.segment, cand.segment)) {
          crossings++;
        }
      }
    }
  }

  return { overlaps, crossings };
};

const nudgeImprovesQualityDelta = (
  originals: readonly Point[][],
  finalPaths: readonly Point[][],
  changedIndices: readonly number[]
): boolean => {
  let overlapsDelta = 0;
  let crossingsDelta = 0;

  if (originals.length >= 2 && changedIndices.length > 0) {
    const index = new MutableSpatialGridIndex<IndexedNudgeSegment>();
    const slotsByPath = new Array<number[]>(originals.length);
    for (let i = 0; i < originals.length; i++) {
      const segs = waypointsToSegments(simplifyWaypoints(at(originals, i)));
      const slots = new Array<number>(segs.length);
      for (let si = 0; si < segs.length; si++) {
        const seg = at(segs, si);
        const a = seg[0];
        const b = seg[1];
        slots[si] = index.insert({
          edgeIndex: i,
          segmentIndex: si,
          segment: seg,
          minX: Math.min(a.x, b.x),
          maxX: Math.max(a.x, b.x),
          minY: Math.min(a.y, b.y),
          maxY: Math.max(a.y, b.y),
          isInterior: si > 0 && si < segs.length - 1,
        });
      }
      slotsByPath[i] = slots;
    }

    const isChanged = new Uint8Array(originals.length);
    for (let ci = 0; ci < changedIndices.length; ci++) {
      isChanged[at(changedIndices, ci)] = 1;
    }

    const scratch = createSpatialQueryScratch(index.slotCapacity);
    const candidates: number[] = [];
    const overlapEdgeStamp = new Uint32Array(originals.length);

    const before = countQualityForChangedPaths(
      index,
      slotsByPath,
      changedIndices,
      isChanged,
      scratch,
      candidates,
      overlapEdgeStamp
    );

    for (let ci = 0; ci < changedIndices.length; ci++) {
      const i = at(changedIndices, ci);
      const oldSlots = at(slotsByPath, i);
      for (let si = 0; si < oldSlots.length; si++) {
        index.remove(at(oldSlots, si));
      }
      const segs = waypointsToSegments(simplifyWaypoints(at(finalPaths, i)));
      const newSlots = new Array<number>(segs.length);
      for (let si = 0; si < segs.length; si++) {
        const seg = at(segs, si);
        const a = seg[0];
        const b = seg[1];
        newSlots[si] = index.insert({
          edgeIndex: i,
          segmentIndex: si,
          segment: seg,
          minX: Math.min(a.x, b.x),
          maxX: Math.max(a.x, b.x),
          minY: Math.min(a.y, b.y),
          maxY: Math.max(a.y, b.y),
          isInterior: si > 0 && si < segs.length - 1,
        });
      }
      slotsByPath[i] = newSlots;
    }

    const after = countQualityForChangedPaths(
      index,
      slotsByPath,
      changedIndices,
      isChanged,
      scratch,
      candidates,
      overlapEdgeStamp
    );

    overlapsDelta = after.overlaps - before.overlaps;
    crossingsDelta = after.crossings - before.crossings;
  }

  if (overlapsDelta !== 0) return overlapsDelta < 0;
  if (crossingsDelta !== 0) return crossingsDelta < 0;

  let bendsDelta = 0;
  let lengthDelta = 0;
  for (let ci = 0; ci < changedIndices.length; ci++) {
    const i = at(changedIndices, ci);
    const beforePts = at(originals, i);
    const afterPts = at(finalPaths, i);
    bendsDelta += countBends(afterPts) - countBends(beforePts);
    lengthDelta += pathLength(afterPts) - pathLength(beforePts);
  }
  if (bendsDelta !== 0) return bendsDelta < 0;
  return lengthDelta < -EPS;
};

/**
 * Schiebt parallele Innenstücke auseinander. Start- und Zielpunkte bleiben.
 * Pfade, die danach ein fremdes Hindernis schneiden, fallen auf das Original zurück.
 */
export function nudgeOrthogonalPaths(
  paths: NudgePath[],
  options?: { obstacles?: Rect[]; gap?: number; fixedIds?: ReadonlySet<string> }
): Map<string, Point[]> {
  const out = new Map<string, Point[]>();
  if (paths.length === 0) return out;

  const originals = clonePaths(paths);
  const clones = clonePaths(paths);
  const ids = paths.map((p) => p.id);
  const gap = options?.gap ?? NUDGE_GAP;
  const obstacles = options?.obstacles ?? [];
  const fixedIds = options?.fixedIds ?? new Set<string>();
  const obstacleIndex = new SpatialGridIndex(obstacles.map((rect, idx) => createIndexedNodeRect(idx, rect)));
  const obstacleContext: ObstacleQueryContext = {
    index: obstacleIndex,
    scratch: createSpatialQueryScratch(obstacleIndex.size),
    candidates: [],
  };
  const safetyByPath = originals.map((original) => {
    const start = at(original, 0);
    const end = at(original, original.length - 1);
    return {
      start,
      end,
      obstacles: obstacleContext,
      originalDefect: routeDefectScore(original),
      originalHitsObstacles: pathHitsIndexedObstacles(original, start, end, obstacleContext),
    };
  });
  const segmentContext = createPathSegmentIndexContext(clones);
  applyAxis(clones, originals, ids, 'h', gap, safetyByPath, fixedIds, segmentContext);
  applyAxis(clones, originals, ids, 'v', gap, safetyByPath, fixedIds, segmentContext);

  for (let i = 0; i < paths.length; i++) {
    const id = at(ids, i);
    const orig = at(originals, i);
    const clone = at(clones, i);
    const start = at(orig, 0);
    const end = at(orig, orig.length - 1);
    clone[0] = { x: start.x, y: start.y };
    clone[clone.length - 1] = { x: end.x, y: end.y };

    const changed = clone.some(
      (p, j) => Math.abs(p.x - at(orig, j).x) > EPS || Math.abs(p.y - at(orig, j).y) > EPS
    );
    const repaired = changed ? stitchOrthogonal(clone) : orig;
    const safety = at(safetyByPath, i);
    // ROUTE-BUG-8: Nudging darf eine Route nur verbessern. Ein verschobener
    // Punkt kann den Ellbogen neben einem Stub entstehen lassen — der Pfad
    // bleibt dann zwar orthogonal, kehrt aber am Handle um (I4) oder baut ein
    // Kurzsegment ein (I6). Solche Varianten werden verworfen: Akzeptiert
    // wird nur, was orthogonal UND hindernisfrei ist und die Mängel-Strafe
    // nicht erhöht.
    const ok =
      isOrthogonalPath(repaired) &&
      hasMinimumStubs(repaired) &&
      (obstacleIndex.size === 0 ||
        !(safety.originalHitsObstacles
          ? pathHitsIndexedObstacles(repaired, safety.start, safety.end, obstacleContext)
          : pathHitsChangedSegments(repaired, orig, safety.start, safety.end, obstacleContext))) &&
      routeDefectScore(repaired) <= safety.originalDefect + EPS;
    out.set(id, ok ? repaired : orig);
  }

  const finalPaths = paths.map((path, index) => out.get(path.id) ?? at(originals, index));
  const changedIndices: number[] = [];
  for (let index = 0; index < finalPaths.length; index++) {
    const points = at(finalPaths, index);
    const original = at(originals, index);
    let isDifferent = points.length !== original.length;
    if (!isDifferent) {
      for (let pointIndex = 0; pointIndex < points.length; pointIndex++) {
        const point = at(points, pointIndex);
        const origPoint = at(original, pointIndex);
        if (Math.abs(point.x - origPoint.x) > EPS || Math.abs(point.y - origPoint.y) > EPS) {
          isDifferent = true;
          break;
        }
      }
    }
    if (isDifferent) changedIndices.push(index);
  }
  if (changedIndices.length > 0 && !nudgeImprovesQualityDelta(originals, finalPaths, changedIndices)) {
    for (let i = 0; i < paths.length; i++) out.set(at(ids, i), at(originals, i));
  }
  return out;
}
