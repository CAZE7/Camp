import { PLANNER_SNAP_GRID } from '../../planner/grid';
import { snapToGrid as snapCoordToGrid } from '../../../lib/planner/grid';
import { EPS, simplifyWaypoints, type Point } from '../../../lib/routing/geometry';

export type SegmentOrientation = 'horizontal' | 'vertical';

/** Coarse keyboard nudge step (4 × 16 px planner snap grid). */
export const SEGMENT_NUDGE_COARSE_STEP = PLANNER_SNAP_GRID[0] * 4;

export interface DraggableSegment {
  /** Index `i` in the normalized waypoint polyline (`waypoints[i] -> waypoints[i + 1]`). */
  index: number;
  orientation: SegmentOrientation;
  midpoint: Point;
  length: number;
}

const clonePoint = (p: Point): Point => ({ x: p.x, y: p.y });

const samePoint = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) <= EPS && Math.abs(a.y - b.y) <= EPS;

/**
 * Snaps a flow-space coordinate to the planner grid step (default 16 px).
 */
export function snapToGrid(value: number, step: number): number {
  return snapCoordToGrid(value, step);
}

/**
 * Removes consecutive duplicate and collinear intermediate points while
 * preserving the exact source (`first`) and target (`last`) port coordinates.
 */
export function normalizeLockedWaypoints(waypoints: readonly Point[]): Point[] {
  if (waypoints.length < 2) return waypoints.map(clonePoint);
  const first = clonePoint(waypoints[0]!);
  const last = clonePoint(waypoints[waypoints.length - 1]!);
  const simplified = simplifyWaypoints(waypoints);
  if (simplified.length < 2) {
    return [first, last];
  }
  simplified[0] = first;
  simplified[simplified.length - 1] = last;
  return simplified;
}

/**
 * Extracts draggable orthogonal segments from a cable's waypoint polyline.
 *
 * Returns an empty array when the cable has fewer than two orthogonal segments
 * (e.g. a straight 2-point connection) so segment drag handles are disabled.
 */
export function extractDraggableSegments(waypoints: readonly Point[]): DraggableSegment[] {
  const normalized = normalizeLockedWaypoints(waypoints);
  if (normalized.length < 3) return [];

  const segments: DraggableSegment[] = [];
  for (let i = 0; i < normalized.length - 1; i++) {
    const a = normalized[i]!;
    const b = normalized[i + 1]!;
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    if (dx <= EPS && dy <= EPS) continue;

    let orientation: SegmentOrientation | null = null;
    if (dy <= EPS && dx > EPS) {
      orientation = 'horizontal';
    } else if (dx <= EPS && dy > EPS) {
      orientation = 'vertical';
    }
    if (!orientation) continue;

    segments.push({
      index: i,
      orientation,
      midpoint: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      length: dx + dy,
    });
  }

  // Guardrail: disable segment drag handles when a cable has fewer than two segments.
  return segments.length >= 2 ? segments : [];
}

/**
 * Moves a single orthogonal segment perpendicular to its orientation, snapped
 * to `grid` (`PLANNER_SNAP_GRID`), while keeping the first and last waypoints
 * fixed at the resolved source and target port coordinates.
 *
 * When dragging a segment adjacent to a port (or adjacent to a parallel
 * segment), inserts a short perpendicular connector stub so the route stays
 * strictly orthogonal and connected to both ports.
 */
export function moveOrthogonalSegment(
  waypoints: readonly Point[],
  segmentIndex: number,
  pointer: Point,
  grid: readonly [number, number] = PLANNER_SNAP_GRID
): Point[] {
  const normalized = normalizeLockedWaypoints(waypoints);
  if (normalized.length < 3) return normalized;
  if (segmentIndex < 0 || segmentIndex >= normalized.length - 1) return normalized;

  const a = normalized[segmentIndex]!;
  const b = normalized[segmentIndex + 1]!;
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  const isHorizontal = dy <= EPS && dx > EPS;
  const isVertical = dx <= EPS && dy > EPS;
  if (!isHorizontal && !isVertical) return normalized;

  const first = clonePoint(normalized[0]!);
  const last = clonePoint(normalized[normalized.length - 1]!);
  const isFirstSegment = segmentIndex === 0;
  const isLastSegment = segmentIndex === normalized.length - 2;

  const prefix = normalized.slice(0, segmentIndex).map(clonePoint);
  const suffix = normalized.slice(segmentIndex + 2).map(clonePoint);

  const nextPoints: Point[] = [...prefix];

  if (isHorizontal) {
    const targetY = snapToGrid(pointer.y, grid[1]);
    if (Math.abs(targetY - a.y) <= EPS) return normalized;

    const movedA: Point = { x: a.x, y: targetY };
    const movedB: Point = { x: b.x, y: targetY };

    if (isFirstSegment) {
      // Keep source port fixed and insert a vertical connector stub.
      nextPoints.push(first);
      if (!samePoint(first, movedA)) nextPoints.push(movedA);
    } else {
      const prev = normalized[segmentIndex - 1]!;
      const prevIsVertical = Math.abs(prev.x - a.x) <= EPS;
      if (!prevIsVertical) {
        nextPoints.push(clonePoint(a));
      }
      nextPoints.push(movedA);
    }

    if (isLastSegment) {
      // Insert a vertical connector stub before keeping target port fixed.
      if (!samePoint(movedB, last)) nextPoints.push(movedB);
      nextPoints.push(last);
    } else {
      const next = normalized[segmentIndex + 2]!;
      const nextIsVertical = Math.abs(next.x - b.x) <= EPS;
      nextPoints.push(movedB);
      if (!nextIsVertical) {
        nextPoints.push(clonePoint(b));
      }
    }
  } else {
    const targetX = snapToGrid(pointer.x, grid[0]);
    if (Math.abs(targetX - a.x) <= EPS) return normalized;

    const movedA: Point = { x: targetX, y: a.y };
    const movedB: Point = { x: targetX, y: b.y };

    if (isFirstSegment) {
      // Keep source port fixed and insert a horizontal connector stub.
      nextPoints.push(first);
      if (!samePoint(first, movedA)) nextPoints.push(movedA);
    } else {
      const prev = normalized[segmentIndex - 1]!;
      const prevIsHorizontal = Math.abs(prev.y - a.y) <= EPS;
      if (!prevIsHorizontal) {
        nextPoints.push(clonePoint(a));
      }
      nextPoints.push(movedA);
    }

    if (isLastSegment) {
      // Insert a horizontal connector stub before keeping target port fixed.
      if (!samePoint(movedB, last)) nextPoints.push(movedB);
      nextPoints.push(last);
    } else {
      const next = normalized[segmentIndex + 2]!;
      const nextIsHorizontal = Math.abs(next.y - b.y) <= EPS;
      nextPoints.push(movedB);
      if (!nextIsHorizontal) {
        nextPoints.push(clonePoint(b));
      }
    }
  }

  nextPoints.push(...suffix);
  return normalizeLockedWaypoints(nextPoints);
}

/**
 * Nudges a single orthogonal segment perpendicular to its orientation by a signed
 * pixel delta, snapped to `grid` (`PLANNER_SNAP_GRID`).
 */
export function nudgeOrthogonalSegment(
  waypoints: readonly Point[],
  segmentIndex: number,
  deltaPx: number,
  grid: readonly [number, number] = PLANNER_SNAP_GRID
): Point[] {
  const normalized = normalizeLockedWaypoints(waypoints);
  if (!Number.isFinite(deltaPx) || deltaPx === 0) return normalized;

  const segments = extractDraggableSegments(normalized);
  const segment = segments.find((candidate) => candidate.index === segmentIndex);
  if (!segment) return normalized;

  const targetPoint: Point =
    segment.orientation === 'horizontal'
      ? { x: segment.midpoint.x, y: segment.midpoint.y + deltaPx }
      : { x: segment.midpoint.x + deltaPx, y: segment.midpoint.y };

  return moveOrthogonalSegment(normalized, segmentIndex, targetPoint, grid);
}

/**
 * Finds the new index of a nudged segment after waypoint normalization (for example,
 * when inserting or collapsing a port connector stub shifts segment indices).
 */
export function findShiftedSegmentIndex(
  nextWaypoints: readonly Point[],
  previousSegment: DraggableSegment,
  deltaPx: number,
  grid: readonly [number, number] = PLANNER_SNAP_GRID
): number | null {
  const nextSegments = extractDraggableSegments(nextWaypoints);
  if (nextSegments.length === 0) return null;

  const isHorizontal = previousSegment.orientation === 'horizontal';
  const expectedPerp = isHorizontal
    ? snapToGrid(previousSegment.midpoint.y + deltaPx, grid[1])
    : snapToGrid(previousSegment.midpoint.x + deltaPx, grid[0]);
  const prevParallel = isHorizontal ? previousSegment.midpoint.x : previousSegment.midpoint.y;

  let best: { index: number; distance: number } | null = null;
  for (const candidate of nextSegments) {
    if (candidate.orientation !== previousSegment.orientation) continue;
    const candidatePerp = isHorizontal ? candidate.midpoint.y : candidate.midpoint.x;
    if (Math.abs(candidatePerp - expectedPerp) > EPS) continue;
    const candidateParallel = isHorizontal ? candidate.midpoint.x : candidate.midpoint.y;
    const distance = Math.abs(candidateParallel - prevParallel);
    if (!best || distance < best.distance) {
      best = { index: candidate.index, distance };
    }
  }

  return best ? best.index : null;
}

/**
 * Shallow coordinate equality check for two waypoint arrays.
 */
export function waypointsEqual(a: readonly Point[], b: readonly Point[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i]!.x !== b[i]!.x || a[i]!.y !== b[i]!.y) return false;
  }
  return true;
}
