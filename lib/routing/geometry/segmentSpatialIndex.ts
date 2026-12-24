import { EPS, type Point, type Rect, type Segment } from './types';

/**
 * R-4 (Routing-Qualität): Spatialer Index für den Kreuzungs-Scan.
 *
 * Bisher warf `CableEdge` bei mehr als CROSSING_SCAN_EDGE_LIMIT (120)
 * Kanten die Kreuzungsprüfung komplett weg — große Pläne verloren damit
 * still die Kreuzungsvermeidung. Der O(E²)-Vergleich pro Kante ist dafür
 * nicht nötig: dieser uniforme Gitter-Index ordnet jedes Segment den
 * Zellen seiner Bounding-Box zu; eine Kante fragt nur noch die Segmente
 * ihrer eigenen Umgebung ab. Der Scan bleibt in großen Plänen aktiv.
 *
 * Rein und framework-frei; Index-Bau O(S), Abfrage O(Treffer).
 *
 * Heimat: seit 2026-09-08 (ARCH-Rest / ehem. ROUTE-003-Migrationsblock)
 * in `lib/routing/geometry` — vorher `components/edges/utils`. Der
 * type-only-Import des Kostenmodells war die letzte verbliebene
 * Allowlist-Typkante der App-Grenze (ADR 0008) und ist damit geheilt.
 */

/** Zellgröße des Gitters in px (≈ 2 Kabelabschnitte plus Freigabe). */
export const SPATIAL_CELL_SIZE = 160;

const cellKey = (cx: number, cy: number): string => `${cx}:${cy}`;

/**
 * Packed integer cell key for zero-allocation lookups in hot loops.
 * Supports cell coordinates in [-33_554_432, 33_554_431] (~±5.3e9 px at 160 px/cell)
 * while staying within Number.MAX_SAFE_INTEGER (2^53 - 1).
 */
const CELL_COORD_BIAS = 0x2000000; // 2^25
const CELL_COORD_STRIDE = 0x4000000; // 2^26
const MAX_GRID_CELLS_PER_ITEM = 4096;
const MAX_GRID_CELLS_PER_QUERY = 4096;

const packedCellKey = (cx: number, cy: number): number =>
  (cx + CELL_COORD_BIAS) * CELL_COORD_STRIDE + (cy + CELL_COORD_BIAS);

const isPackableCell = (c: number): boolean => c >= -CELL_COORD_BIAS && c < CELL_COORD_BIAS;

/** Axis-aligned bounding box shared by all spatially indexed items. */
export type SpatialBounds = {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
};

/** Segment tagged with edge and segment indices plus precomputed bounding box. */
export type IndexedSegment = SpatialBounds & {
  readonly edgeIndex: number;
  readonly segmentIndex: number;
  readonly segment: Segment;
};

/** Node rectangle tagged with its original index plus precomputed bounding box. */
export type IndexedNodeRect = SpatialBounds & {
  readonly nodeIndex: number;
  readonly rect: Rect;
};

/** Reusable per-query deduplication buffer for zero-allocation hot scans. */
export type SpatialQueryScratch = {
  visited: Uint32Array;
  stamp: number;
};

export function createSpatialQueryScratch(capacity: number): SpatialQueryScratch {
  return { visited: new Uint32Array(capacity), stamp: 0 };
}

export function createIndexedSegment(
  edgeIndex: number,
  segmentIndex: number,
  segment: Segment
): IndexedSegment {
  const [a, b] = segment;
  return {
    edgeIndex,
    segmentIndex,
    segment,
    minX: Math.min(a.x, b.x),
    maxX: Math.max(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxY: Math.max(a.y, b.y),
  };
}

export function createIndexedNodeRect(nodeIndex: number, rect: Rect): IndexedNodeRect {
  return {
    nodeIndex,
    rect,
    minX: rect.x,
    maxX: rect.x + rect.width,
    minY: rect.y,
    maxY: rect.y + rect.height,
  };
}

/**
 * Uniform spatial grid for bounded items (tagged segments, node rectangles, etc.).
 *
 * Pure and framework-free; build is O(N) for local items and queries reuse
 * caller-owned `outIndices` and `SpatialQueryScratch` to avoid per-query heap
 * allocations in validation and nudging hot loops.
 */
export class SpatialGridIndex<T extends SpatialBounds> {
  readonly items: readonly T[];
  private readonly cells = new Map<number, number[]>();
  private readonly overflow: number[] = [];
  private readonly cellSize: number;

  constructor(items: readonly T[], cellSize: number = SPATIAL_CELL_SIZE) {
    this.items = items;
    this.cellSize = cellSize;
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      if (
        !Number.isFinite(item.minX) ||
        !Number.isFinite(item.maxX) ||
        !Number.isFinite(item.minY) ||
        !Number.isFinite(item.maxY)
      ) {
        this.overflow.push(i);
        continue;
      }
      const minCx = Math.floor(item.minX / cellSize);
      const maxCx = Math.floor(item.maxX / cellSize);
      const minCy = Math.floor(item.minY / cellSize);
      const maxCy = Math.floor(item.maxY / cellSize);
      const spanX = maxCx - minCx + 1;
      const spanY = maxCy - minCy + 1;
      if (
        !isPackableCell(minCx) ||
        !isPackableCell(maxCx) ||
        !isPackableCell(minCy) ||
        !isPackableCell(maxCy) ||
        spanX <= 0 ||
        spanY <= 0 ||
        spanX * spanY > MAX_GRID_CELLS_PER_ITEM
      ) {
        this.overflow.push(i);
        continue;
      }
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = minCy; cy <= maxCy; cy++) {
          const key = packedCellKey(cx, cy);
          const bucket = this.cells.get(key);
          if (bucket) {
            bucket.push(i);
          } else {
            this.cells.set(key, [i]);
          }
        }
      }
    }
  }

  get size(): number {
    return this.items.length;
  }

  /**
   * Collects indices of all items whose bounding box intersects
   * `[minX - padding, maxX + padding] × [minY - padding, maxY + padding]`
   * (with `EPS` tolerance to prevent cell-boundary misses).
   */
  queryBoundsInto(
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    padding: number,
    outIndices: number[],
    scratch: SpatialQueryScratch
  ): void {
    outIndices.length = 0;
    const n = this.items.length;
    if (n === 0) return;

    const pad = Math.max(0, padding) + EPS;
    const qMinX = minX - pad;
    const qMaxX = maxX + pad;
    const qMinY = minY - pad;
    const qMaxY = maxY + pad;

    if (
      !Number.isFinite(qMinX) ||
      !Number.isFinite(qMaxX) ||
      !Number.isFinite(qMinY) ||
      !Number.isFinite(qMaxY)
    ) {
      for (let i = 0; i < n; i++) outIndices.push(i);
      return;
    }

    const minCx = Math.floor(qMinX / this.cellSize);
    const maxCx = Math.floor(qMaxX / this.cellSize);
    const minCy = Math.floor(qMinY / this.cellSize);
    const maxCy = Math.floor(qMaxY / this.cellSize);
    const spanX = maxCx - minCx + 1;
    const spanY = maxCy - minCy + 1;

    if (
      !isPackableCell(minCx) ||
      !isPackableCell(maxCx) ||
      !isPackableCell(minCy) ||
      !isPackableCell(maxCy) ||
      spanX <= 0 ||
      spanY <= 0 ||
      spanX * spanY > MAX_GRID_CELLS_PER_QUERY
    ) {
      for (let i = 0; i < n; i++) {
        const item = this.items[i]!;
        if (item.maxX < qMinX || item.minX > qMaxX || item.maxY < qMinY || item.minY > qMaxY) {
          continue;
        }
        outIndices.push(i);
      }
      return;
    }

    if (scratch.visited.length < n) {
      scratch.visited = new Uint32Array(n);
      scratch.stamp = 0;
    }
    let stamp = ++scratch.stamp;
    if (stamp === 0xffffffff) {
      scratch.visited.fill(0);
      stamp = 1;
      scratch.stamp = 1;
    }
    const visited = scratch.visited;

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const bucket = this.cells.get(packedCellKey(cx, cy));
        if (!bucket) continue;
        for (let bi = 0; bi < bucket.length; bi++) {
          const idx = bucket[bi]!;
          if (visited[idx] === stamp) continue;
          visited[idx] = stamp;
          const item = this.items[idx]!;
          if (item.maxX < qMinX || item.minX > qMaxX || item.maxY < qMinY || item.minY > qMaxY) {
            continue;
          }
          outIndices.push(idx);
        }
      }
    }

    for (let oi = 0; oi < this.overflow.length; oi++) {
      const idx = this.overflow[oi]!;
      if (visited[idx] === stamp) continue;
      visited[idx] = stamp;
      const item = this.items[idx]!;
      if (item.maxX < qMinX || item.minX > qMaxX || item.maxY < qMinY || item.minY > qMaxY) {
        continue;
      }
      outIndices.push(idx);
    }
  }

  /** Convenience query for a segment expanded by `padding` in all directions. */
  querySegmentInto(
    segment: Segment,
    padding: number,
    outIndices: number[],
    scratch: SpatialQueryScratch
  ): void {
    const [a, b] = segment;
    this.queryBoundsInto(
      Math.min(a.x, b.x),
      Math.max(a.x, b.x),
      Math.min(a.y, b.y),
      Math.max(a.y, b.y),
      padding,
      outIndices,
      scratch
    );
  }
}

export class SegmentSpatialIndex {
  private readonly cells = new Map<string, Segment[]>();
  private readonly cellSize: number;
  private readonly count: number;

  constructor(segments: Segment[], cellSize: number = SPATIAL_CELL_SIZE) {
    this.cellSize = cellSize;
    this.count = segments.length;
    for (const segment of segments) {
      const [a, b] = segment;
      const minCx = Math.floor(Math.min(a.x, b.x) / cellSize);
      const maxCx = Math.floor(Math.max(a.x, b.x) / cellSize);
      const minCy = Math.floor(Math.min(a.y, b.y) / cellSize);
      const maxCy = Math.floor(Math.max(a.y, b.y) / cellSize);
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = minCy; cy <= maxCy; cy++) {
          const key = cellKey(cx, cy);
          const bucket = this.cells.get(key);
          if (bucket) {
            if (bucket[bucket.length - 1] !== segment) bucket.push(segment);
          } else {
            this.cells.set(key, [segment]);
          }
        }
      }
    }
  }

  /** Zahl der indexierten Segmente. */
  get size(): number {
    return this.count;
  }

  /**
   * Alle Segmente, deren Bounding-Box das Abfrage-Rechteck berührt.
   * (Grobe Vorfilterung — exakte Schnittprüfung macht der Aufrufer mit
   * `segmentsIntersect`.)
   */
  queryRect(rect: Rect): Segment[] {
    const out: Segment[] = [];
    this.queryRectInto(rect, out, new Set<Segment>());
    return out;
  }

  /**
   * Reusable-output variant for hot scans. The caller owns `out` and `seen`
   * and may reuse them for the next rectangle after consuming this result.
   */
  queryRectInto(rect: Rect, out: Segment[], seen: Set<Segment>): void {
    out.length = 0;
    seen.clear();
    const minCx = Math.floor(rect.x / this.cellSize);
    const maxCx = Math.floor((rect.x + rect.width) / this.cellSize);
    const minCy = Math.floor(rect.y / this.cellSize);
    const maxCy = Math.floor((rect.y + rect.height) / this.cellSize);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const bucket = this.cells.get(cellKey(cx, cy));
        if (!bucket) continue;
        for (const segment of bucket) {
          if (seen.has(segment)) continue;
          seen.add(segment);
          out.push(segment);
        }
      }
    }
  }

  /**
   * Segmente nahe der Strecke a→b: Abfragebox = Bounding-Box der Strecke,
   * um `padding` in alle Richtungen erweitert.
   */
  queryNear(a: Point, b: Point, padding: number): Segment[] {
    return this.queryRect({
      x: Math.min(a.x, b.x) - padding,
      y: Math.min(a.y, b.y) - padding,
      width: Math.abs(a.x - b.x) + 2 * padding,
      height: Math.abs(a.y - b.y) + 2 * padding,
    });
  }
}
