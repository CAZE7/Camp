import { describe, expect, it } from 'vitest';
import {
  createIndexedNodeRect,
  createIndexedSegment,
  createSpatialQueryScratch,
  SegmentSpatialIndex,
  SPATIAL_CELL_SIZE,
  SpatialGridIndex,
} from './segmentSpatialIndex';
import type { Segment } from './types';

/**
 * R-4 (Routing-Qualität): Unit-Tests für den Spatial-Index, der den
 * Kreuzungs-Scan in großen Plänen (> 120 Kanten) am Leben hält.
 */

const seg = (x1: number, y1: number, x2: number, y2: number): Segment => [
  { x: x1, y: y1 },
  { x: x2, y: y2 },
];

describe('SegmentSpatialIndex (R-4)', () => {
  it('indexiert alle Segmente und meldet die Anzahl', () => {
    const index = new SegmentSpatialIndex([seg(0, 0, 100, 0), seg(500, 500, 900, 500)]);
    expect(index.size).toBe(2);
  });

  it('findet Segmente in der Abfragebox und keine fernen', () => {
    const near = seg(0, 0, 100, 0);
    const far = seg(5000, 5000, 5100, 5000);
    const index = new SegmentSpatialIndex([near, far]);
    const hits = index.queryRect({ x: -50, y: -50, width: 200, height: 200 });
    expect(hits).toContain(near);
    expect(hits).not.toContain(far);
  });

  it('queryRectInto reuses its buffers and clears stale candidates', () => {
    const near = seg(0, 0, 100, 0);
    const far = seg(1000, 1000, 1100, 1000);
    const index = new SegmentSpatialIndex([near, far]);
    const out: Segment[] = [far];
    const seen = new Set<Segment>([far]);

    index.queryRectInto({ x: -10, y: -10, width: 120, height: 20 }, out, seen);
    expect(out).toEqual([near]);
    expect(out).toEqual(index.queryRect({ x: -10, y: -10, width: 120, height: 20 }));

    index.queryRectInto({ x: 990, y: 990, width: 120, height: 20 }, out, seen);
    expect(out).toEqual([far]);
  });

  it('queryNear padet die Bounding-Box der Strecke in alle Richtungen', () => {
    const above = seg(50, -100, 60, -90);
    const below = seg(50, 300, 60, 310);
    const index = new SegmentSpatialIndex([above, below]);
    expect(index.queryNear({ x: 0, y: 0 }, { x: 100, y: 0 }, 150)).toContain(above);
    expect(index.queryNear({ x: 0, y: 0 }, { x: 100, y: 0 }, 150)).not.toContain(below);
  });

  it('lange Segmente erscheinen in allen überstrichenen Zellen (keine Lücke)', () => {
    // 1000 px langes Segment überspannt mehrere Zellen; eine Abfrage am
    // fernen Ende muss es trotzdem liefern.
    const long = seg(0, 0, 1000, 0);
    const index = new SegmentSpatialIndex([long]);
    expect(index.queryRect({ x: 950, y: 0, width: 10, height: 10 })).toContain(long);
    expect(index.queryRect({ x: 0, y: 0, width: 10, height: 10 })).toContain(long);
  });

  it('liefert keine Duplikate, auch wenn ein Segment in mehreren Zellen liegt', () => {
    const index = new SegmentSpatialIndex([seg(0, 0, 400, 0)]);
    const hits = index.queryRect({ x: 0, y: 0, width: 400, height: 100 });
    expect(hits).toHaveLength(1);
  });

  it('Zellgröße ist dokumentiert und stabil (160 px)', () => {
    expect(SPATIAL_CELL_SIZE).toBe(160);
  });
});

describe('SpatialGridIndex (tagged segments & node rects)', () => {
  it('indexes tagged segments and respects query padding without stale buffer hits', () => {
    const items = [
      createIndexedSegment(0, 0, seg(0, 0, 100, 0)),
      createIndexedSegment(1, 0, seg(0, 10, 100, 10)),
      createIndexedSegment(2, 0, seg(0, 50, 100, 50)),
    ];
    const index = new SpatialGridIndex(items);
    const scratch = createSpatialQueryScratch(index.size);
    const out: number[] = [999];

    index.querySegmentInto(seg(0, 0, 100, 0), 0, out, scratch);
    expect(out).toEqual([0]);

    index.querySegmentInto(seg(0, 0, 100, 0), 12, out, scratch);
    expect(out.sort((a, b) => a - b)).toEqual([0, 1]);

    index.querySegmentInto(seg(0, 0, 100, 0), 60, out, scratch);
    expect(out.sort((a, b) => a - b)).toEqual([0, 1, 2]);
  });

  it('finds segments straddling cell boundaries within EPS tolerance', () => {
    const items = [
      createIndexedSegment(0, 0, seg(0, SPATIAL_CELL_SIZE, 100, SPATIAL_CELL_SIZE)),
      createIndexedSegment(1, 0, seg(0, SPATIAL_CELL_SIZE - 1e-8, 100, SPATIAL_CELL_SIZE - 1e-8)),
    ];
    const index = new SpatialGridIndex(items);
    const scratch = createSpatialQueryScratch(index.size);
    const out: number[] = [];

    index.querySegmentInto(items[0]!.segment, 0, out, scratch);
    expect(out.sort((a, b) => a - b)).toEqual([0, 1]);
  });

  it('indexes node rectangles and handles non-finite overflow coordinates safely', () => {
    const items = [
      createIndexedNodeRect(0, { x: 100, y: 100, width: 192, height: 120 }),
      createIndexedNodeRect(1, { x: 2000, y: 2000, width: 192, height: 120 }),
      createIndexedNodeRect(2, { x: Number.NaN, y: Number.NaN, width: 10, height: 10 }),
    ];
    const index = new SpatialGridIndex(items);
    const scratch = createSpatialQueryScratch(index.size);
    const out: number[] = [];

    index.querySegmentInto(seg(0, 150, 400, 150), 12, out, scratch);
    expect(out).toContain(0);
    expect(out).not.toContain(1);
    expect(out).toContain(2);
  });
});
