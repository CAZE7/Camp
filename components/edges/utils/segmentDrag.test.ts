import { describe, expect, it } from 'vitest';
import { Position } from '@xyflow/react';
import { isOrthogonalPath } from '../../../lib/routing/geometry';
import { routeAllCables, type RouteEdgeRef } from './routeAll';
import { computeCableRouteFinalValidation } from './routeValidation';
import type { RoutableNode } from './nodeGeometry';
import {
  extractDraggableSegments,
  findShiftedSegmentIndex,
  moveOrthogonalSegment,
  normalizeLockedWaypoints,
  nudgeOrthogonalSegment,
  SEGMENT_NUDGE_COARSE_STEP,
  snapToGrid,
  waypointsEqual,
} from './segmentDrag';

describe('segmentDrag', () => {
  describe('snapToGrid', () => {
    it('snaps coordinates to multiples of 16 px', () => {
      expect(snapToGrid(0, 16)).toBe(0);
      expect(snapToGrid(7, 16)).toBe(0);
      expect(snapToGrid(8, 16)).toBe(16);
      expect(snapToGrid(37, 16)).toBe(32);
      expect(snapToGrid(-9, 16)).toBe(-16);
    });
  });

  describe('extractDraggableSegments', () => {
    it('returns no handles for a straight 2-point cable (< 2 segments)', () => {
      expect(
        extractDraggableSegments([
          { x: 0, y: 0 },
          { x: 160, y: 0 },
        ])
      ).toEqual([]);
    });

    it('returns handles with midpoints and orientations for a U/Z route', () => {
      const segments = extractDraggableSegments([
        { x: 176, y: 320 },
        { x: 176, y: 368 },
        { x: 496, y: 368 },
        { x: 496, y: 320 },
      ]);
      expect(segments).toEqual([
        { index: 0, orientation: 'vertical', midpoint: { x: 176, y: 344 }, length: 48 },
        { index: 1, orientation: 'horizontal', midpoint: { x: 336, y: 368 }, length: 320 },
        { index: 2, orientation: 'vertical', midpoint: { x: 496, y: 344 }, length: 48 },
      ]);
    });

    it('normalizes collinear waypoints before extracting segments', () => {
      const segments = extractDraggableSegments([
        { x: 0, y: 0 },
        { x: 80, y: 0 },
        { x: 160, y: 0 },
      ]);
      expect(segments).toEqual([]);
    });
  });

  describe('moveOrthogonalSegment', () => {
    it('moves an interior horizontal segment vertically on the 16 px grid', () => {
      const start = [
        { x: 176, y: 320 },
        { x: 176, y: 368 },
        { x: 496, y: 368 },
        { x: 496, y: 320 },
      ];
      const moved = moveOrthogonalSegment(start, 1, { x: 250, y: 382 });
      expect(moved).toEqual([
        { x: 176, y: 320 },
        { x: 176, y: 384 },
        { x: 496, y: 384 },
        { x: 496, y: 320 },
      ]);
      expect(isOrthogonalPath(moved)).toBe(true);
    });

    it('moves an interior vertical segment horizontally on the 16 px grid', () => {
      const start = [
        { x: 0, y: 32 },
        { x: 96, y: 32 },
        { x: 96, y: 160 },
        { x: 224, y: 160 },
      ];
      const moved = moveOrthogonalSegment(start, 1, { x: 130, y: 90 });
      expect(moved).toEqual([
        { x: 0, y: 32 },
        { x: 128, y: 32 },
        { x: 128, y: 160 },
        { x: 224, y: 160 },
      ]);
      expect(isOrthogonalPath(moved)).toBe(true);
    });

    it('keeps exact source port endpoint and inserts a perpendicular stub when dragging the first segment', () => {
      const start = [
        { x: 176.5, y: 320.25 },
        { x: 176.5, y: 368 },
        { x: 496.5, y: 368 },
        { x: 496.5, y: 320.25 },
      ];
      const moved = moveOrthogonalSegment(start, 0, { x: 145, y: 344 });
      expect(moved[0]).toEqual({ x: 176.5, y: 320.25 });
      expect(moved[moved.length - 1]).toEqual({ x: 496.5, y: 320.25 });
      expect(moved).toEqual([
        { x: 176.5, y: 320.25 },
        { x: 144, y: 320.25 },
        { x: 144, y: 368 },
        { x: 496.5, y: 368 },
        { x: 496.5, y: 320.25 },
      ]);
      expect(isOrthogonalPath(moved)).toBe(true);
    });

    it('keeps exact target port endpoint and inserts a perpendicular stub when dragging the last segment', () => {
      const start = [
        { x: 176.5, y: 320.25 },
        { x: 176.5, y: 368 },
        { x: 496.5, y: 368 },
        { x: 496.5, y: 320.25 },
      ];
      const moved = moveOrthogonalSegment(start, 2, { x: 527, y: 344 });
      expect(moved[0]).toEqual({ x: 176.5, y: 320.25 });
      expect(moved[moved.length - 1]).toEqual({ x: 496.5, y: 320.25 });
      expect(moved).toEqual([
        { x: 176.5, y: 320.25 },
        { x: 176.5, y: 368 },
        { x: 528, y: 368 },
        { x: 528, y: 320.25 },
        { x: 496.5, y: 320.25 },
      ]);
      expect(isOrthogonalPath(moved)).toBe(true);
    });

    it('collapses collinear points when dragging aligns with an endpoint coordinate', () => {
      const start = [
        { x: 0, y: 0 },
        { x: 96, y: 0 },
        { x: 96, y: 128 },
        { x: 208, y: 128 },
      ];
      const moved = moveOrthogonalSegment(start, 1, { x: 2, y: 64 });
      expect(moved).toEqual([
        { x: 0, y: 0 },
        { x: 0, y: 128 },
        { x: 208, y: 128 },
      ]);
      expect(isOrthogonalPath(moved)).toBe(true);
    });
  });

  describe('nudgeOrthogonalSegment & findShiftedSegmentIndex', () => {
    const uRoute = [
      { x: 176, y: 320 },
      { x: 176, y: 368 },
      { x: 496, y: 368 },
      { x: 496, y: 320 },
    ];

    it('nudges a horizontal segment vertically by standard 16 px and coarse 64 px steps', () => {
      const nudgedDown = nudgeOrthogonalSegment(uRoute, 1, 16);
      expect(nudgedDown).toEqual([
        { x: 176, y: 320 },
        { x: 176, y: 384 },
        { x: 496, y: 384 },
        { x: 496, y: 320 },
      ]);
      expect(isOrthogonalPath(nudgedDown)).toBe(true);

      const nudgedUpCoarse = nudgeOrthogonalSegment(uRoute, 1, -SEGMENT_NUDGE_COARSE_STEP);
      expect(nudgedUpCoarse).toEqual([
        { x: 176, y: 320 },
        { x: 176, y: 304 },
        { x: 496, y: 304 },
        { x: 496, y: 320 },
      ]);
      expect(isOrthogonalPath(nudgedUpCoarse)).toBe(true);
    });

    it('nudges a vertical port-adjacent segment horizontally, preserves port endpoints, and tracks shifted index', () => {
      const segments = extractDraggableSegments(uRoute);
      const firstSegment = segments[0]!;
      const nudgedLeft = nudgeOrthogonalSegment(uRoute, 0, -16);
      expect(nudgedLeft).toEqual([
        { x: 176, y: 320 },
        { x: 160, y: 320 },
        { x: 160, y: 368 },
        { x: 496, y: 368 },
        { x: 496, y: 320 },
      ]);
      expect(isOrthogonalPath(nudgedLeft)).toBe(true);

      const shiftedIndex = findShiftedSegmentIndex(nudgedLeft, firstSegment, -16);
      expect(shiftedIndex).toBe(1);

      // Nudging back right collapses the stub and returns the segment to index 0
      const shiftedSegments = extractDraggableSegments(nudgedLeft);
      const nudgedBack = nudgeOrthogonalSegment(nudgedLeft, 1, 16);
      expect(nudgedBack).toEqual(uRoute);
      expect(findShiftedSegmentIndex(nudgedBack, shiftedSegments[1]!, 16)).toBe(0);
    });

    it('returns normalized waypoints unchanged for zero delta or invalid segment index', () => {
      expect(nudgeOrthogonalSegment(uRoute, 1, 0)).toEqual(uRoute);
      expect(nudgeOrthogonalSegment(uRoute, 99, 16)).toEqual(uRoute);
      expect(nudgeOrthogonalSegment(uRoute, -1, 16)).toEqual(uRoute);
    });
  });

  describe('normalizeLockedWaypoints & waypointsEqual', () => {
    it('strips duplicate and collinear intermediate points while preserving endpoints', () => {
      const normalized = normalizeLockedWaypoints([
        { x: 10.5, y: 20.5 },
        { x: 50, y: 20.5 },
        { x: 100, y: 20.5 },
        { x: 100, y: 20.5 },
        { x: 100, y: 80.25 },
      ]);
      expect(normalized).toEqual([
        { x: 10.5, y: 20.5 },
        { x: 100, y: 20.5 },
        { x: 100, y: 80.25 },
      ]);
      expect(waypointsEqual(normalized, [...normalized])).toBe(true);
    });
  });

  describe('routeAllCables + routeValidation integration', () => {
    it('preserves dragged lockedWaypoints verbatim and passes computeCableRouteFinalValidation without ROUTE-LOCK-ENDPOINT', () => {
      const nodes: RoutableNode[] = [
        {
          id: 'battery',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {},
          measured: { width: 192, height: 120 },
          internals: {
            positionAbsolute: { x: 0, y: 0 },
            handleBounds: {
              source: [{ id: 'plus', x: 192, y: 40, width: 8, height: 8, position: Position.Right }],
              target: [],
            },
          },
        },
        {
          id: 'consumer',
          type: 'consumer',
          position: { x: 400, y: 160 },
          data: {},
          measured: { width: 192, height: 120 },
          internals: {
            positionAbsolute: { x: 400, y: 160 },
            handleBounds: {
              source: [],
              target: [{ id: 'plus', x: 0, y: 40, width: 8, height: 8, position: Position.Left }],
            },
          },
        },
      ];
      const baseEdge: RouteEdgeRef = {
        id: 'e1',
        source: 'battery',
        target: 'consumer',
        sourceHandle: 'plus',
        targetHandle: 'plus',
      };

      const initialRoutes = routeAllCables(nodes, [baseEdge]);
      const initialWaypoints = initialRoutes.get('e1')!.waypoints;
      const segments = extractDraggableSegments(initialWaypoints);
      expect(segments.length).toBeGreaterThanOrEqual(2);

      // Drag the vertical interior segment 32 px to the right
      const verticalSeg = segments.find((s) => s.orientation === 'vertical')!;
      const dragged = moveOrthogonalSegment(initialWaypoints, verticalSeg.index, {
        x: verticalSeg.midpoint.x + 32,
        y: verticalSeg.midpoint.y,
      });

      const lockedEdge: RouteEdgeRef = {
        ...baseEdge,
        data: {
          intent: 'locked',
          locked: true,
          lockedWaypoints: dragged,
        },
      };
      const lockedRoutes = routeAllCables(nodes, [lockedEdge]);
      expect(lockedRoutes.get('e1')?.waypoints).toEqual(dragged);

      const report = computeCableRouteFinalValidation(nodes, [lockedEdge], lockedRoutes);
      expect(report.lockedRouteViolations ?? []).toEqual([]);
      expect(report.status).toBe('VALID');
    });
  });
});
