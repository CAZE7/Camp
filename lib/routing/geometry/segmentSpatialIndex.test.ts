import { describe, expect, it } from 'vitest';
import {
  createIndexedNodeRect,
  createIndexedSegment,
  createSpatialQueryScratch,
  MutableSpatialGridIndex,
  SegmentSpatialIndex,
  SPATIAL_CELL_SIZE,
  SpatialGridIndex,
  type IndexedSegment,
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

describe('MutableSpatialGridIndex', () => {
  it('supports insert, remove, slot reuse, and ignores invalid/duplicate removals', () => {
    const index = new MutableSpatialGridIndex<IndexedSegment>();
    const scratch = createSpatialQueryScratch(4);
    const out: number[] = [];

    const s0 = index.insert(createIndexedSegment(0, 0, seg(0, 0, 100, 0)));
    const s1 = index.insert(createIndexedSegment(1, 0, seg(0, 10, 100, 10)));
    const s2 = index.insert(createIndexedSegment(2, 0, seg(0, 50, 100, 50)));
    expect(index.size).toBe(3);
    expect(index.slotCapacity).toBe(3);

    index.remove(s1);
    expect(index.size).toBe(2);
    expect(index.items[s1]).toBeUndefined();

    // Removing an already-removed or out-of-range slot is a safe no-op.
    index.remove(s1);
    index.remove(-1);
    index.remove(99);
    expect(index.size).toBe(2);

    index.querySegmentInto(seg(0, 0, 100, 0), 15, out, scratch);
    expect(out).toEqual([s0]);

    // Re-inserting reuses the freed slot ID without growing slotCapacity.
    const reused = index.insert(createIndexedSegment(3, 0, seg(0, 8, 100, 8)));
    expect(reused).toBe(s1);
    expect(index.size).toBe(3);
    expect(index.slotCapacity).toBe(3);

    index.querySegmentInto(seg(0, 0, 100, 0), 15, out, scratch);
    expect(out.sort((a, b) => a - b)).toEqual([s0, reused]);

    index.remove(s0);
    index.remove(reused);
    index.remove(s2);
    expect(index.size).toBe(0);
    index.querySegmentInto(seg(0, 0, 100, 0), 100, out, scratch);
    expect(out).toEqual([]);
  });

  it('handles non-finite and wide-span overflow items on insert and remove', () => {
    const index = new MutableSpatialGridIndex<IndexedSegment>();
    const scratch = createSpatialQueryScratch(4);
    const out: number[] = [];

    const normal = index.insert(createIndexedSegment(0, 0, seg(10, 10, 90, 10)));
    const nanItem = index.insert(createIndexedSegment(1, 0, seg(Number.NaN, Number.NaN, 50, 10)));
    // Spans > 4096 cells (1000 cells wide x 10 cells tall = 10000 > MAX_GRID_CELLS_PER_ITEM).
    const wideItem = index.insert(
      createIndexedSegment(2, 0, seg(0, 0, SPATIAL_CELL_SIZE * 1000, SPATIAL_CELL_SIZE * 10))
    );

    index.querySegmentInto(seg(20, 10, 40, 10), 0, out, scratch);
    expect(out.sort((a, b) => a - b)).toEqual([normal, nanItem, wideItem]);

    // Remove the first overflow item (non-LIFO) to exercise swap-and-pop in overflow.
    index.remove(nanItem);
    index.querySegmentInto(seg(20, 10, 40, 10), 0, out, scratch);
    expect(out.sort((a, b) => a - b)).toEqual([normal, wideItem]);

    index.remove(wideItem);
    index.querySegmentInto(seg(20, 10, 40, 10), 0, out, scratch);
    expect(out).toEqual([normal]);
  });

  it('matches SpatialGridIndex identically across deterministic insert/remove/re-insert sequences', () => {
    // Deterministic LCG for reproducible parity verification.
    let state = 1337;
    const nextInt = (min: number, max: number): number => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return min + (state % (max - min + 1));
    };

    const mutable = new MutableSpatialGridIndex<IndexedSegment>();
    const activeBySlot = new Map<number, IndexedSegment>();
    let nextEdge = 0;

    // Perform 80 mutations: inserts, removals, and re-inserts spanning multiple cells and negative coords.
    for (let step = 0; step < 80; step++) {
      if (activeBySlot.size > 12 && nextInt(0, 2) === 0) {
        const slots = Array.from(activeBySlot.keys());
        const victim = slots[nextInt(0, slots.length - 1)]!;
        mutable.remove(victim);
        activeBySlot.delete(victim);
      } else {
        const x1 = nextInt(-600, 1200);
        const y1 = nextInt(-600, 1200);
        const horizontal = nextInt(0, 1) === 0;
        const len = nextInt(10, 500);
        const segment = horizontal ? seg(x1, y1, x1 + len, y1) : seg(x1, y1, x1, y1 + len);
        const item = createIndexedSegment(nextEdge++, step, segment);
        const slot = mutable.insert(item);
        activeBySlot.set(slot, item);
      }
    }

    const staticItems = Array.from(activeBySlot.values());
    const staticIndex = new SpatialGridIndex(staticItems);
    const mutableScratch = createSpatialQueryScratch(2); // intentionally small to test growth
    const staticScratch = createSpatialQueryScratch(staticItems.length);
    const mutableOut: number[] = [];
    const staticOut: number[] = [];

    const keyOf = (item: IndexedSegment): string => `${item.edgeIndex}:${item.segmentIndex}`;

    for (let q = 0; q < 40; q++) {
      const qx = nextInt(-700, 1300);
      const qy = nextInt(-700, 1300);
      const horizontal = nextInt(0, 1) === 0;
      const qLen = nextInt(0, 450);
      const querySeg = horizontal ? seg(qx, qy, qx + qLen, qy) : seg(qx, qy, qx, qy + qLen);
      const padding = nextInt(0, 24);

      mutable.querySegmentInto(querySeg, padding, mutableOut, mutableScratch);
      staticIndex.querySegmentInto(querySeg, padding, staticOut, staticScratch);

      const mutableKeys = mutableOut.map((slot) => keyOf(mutable.items[slot]!)).sort();
      const staticKeys = staticOut.map((idx) => keyOf(staticIndex.items[idx]!)).sort();
      expect(mutableKeys).toEqual(staticKeys);
    }
  });
});
