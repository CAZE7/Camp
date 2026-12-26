import { compareIds } from '../sortOrder';

export type AlignMode = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom';

export type DistributeMode = 'horizontal' | 'vertical';

export interface AlignRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SnappedPosition {
  x: number;
  y: number;
}

const DEFAULT_GRID_SIZE = 16;

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

export function snapCoordToGrid(value: number, gridSize = DEFAULT_GRID_SIZE): number {
  if (!Number.isFinite(gridSize) || gridSize <= 0) return normalizeZero(value);
  return normalizeZero(Math.round(value / gridSize) * gridSize);
}

function ceilCoordToGrid(value: number, gridSize = DEFAULT_GRID_SIZE): number {
  if (!Number.isFinite(gridSize) || gridSize <= 0) return normalizeZero(value);
  return normalizeZero(Math.ceil(value / gridSize) * gridSize);
}

/**
 * Computes 16 px grid-snapped target positions for aligning two or more
 * rectangular items along their collective bounding box edges or centers.
 * Preserves the perpendicular axis coordinate unchanged.
 */
export function computeAlignedPositions(
  items: readonly AlignRect[],
  mode: AlignMode,
  gridSize = DEFAULT_GRID_SIZE
): Map<string, SnappedPosition> {
  const result = new Map<string, SnappedPosition>();
  if (items.length < 2) return result;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const item of items) {
    if (item.x < minX) minX = item.x;
    if (item.x + item.width > maxX) maxX = item.x + item.width;
    if (item.y < minY) minY = item.y;
    if (item.y + item.height > maxY) maxY = item.y + item.height;
  }

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  for (const item of items) {
    let x = item.x;
    let y = item.y;

    switch (mode) {
      case 'left':
        x = snapCoordToGrid(minX, gridSize);
        break;
      case 'centerX':
        x = snapCoordToGrid(centerX - item.width / 2, gridSize);
        break;
      case 'right':
        x = snapCoordToGrid(maxX - item.width, gridSize);
        break;
      case 'top':
        y = snapCoordToGrid(minY, gridSize);
        break;
      case 'centerY':
        y = snapCoordToGrid(centerY - item.height / 2, gridSize);
        break;
      case 'bottom':
        y = snapCoordToGrid(maxY - item.height, gridSize);
        break;
    }

    result.set(item.id, { x, y });
  }

  return result;
}

/**
 * Computes 16 px grid-snapped target positions for evenly distributing three or
 * more rectangular items horizontally or vertically.
 *
 * Items are sorted deterministically by their axis coordinate with codepoint
 * `id` tie-breaking. Negative gaps (when total item size exceeds the selection
 * span) are clamped to zero and snapped positions never overlap the preceding
 * item's extent.
 */
export function computeDistributedPositions(
  items: readonly AlignRect[],
  mode: DistributeMode,
  gridSize = DEFAULT_GRID_SIZE
): Map<string, SnappedPosition> {
  const result = new Map<string, SnappedPosition>();
  if (items.length < 3) return result;

  const isHorizontal = mode === 'horizontal';
  const sorted = [...items].sort((a, b) => {
    const delta = isHorizontal ? a.x - b.x : a.y - b.y;
    return delta !== 0 ? delta : compareIds(a.id, b.id);
  });

  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const firstCoord = isHorizontal ? first.x : first.y;
  const lastCoord = isHorizontal ? last.x : last.y;
  const lastEnd = lastCoord + (isHorizontal ? last.width : last.height);

  let totalSize = 0;
  for (const item of sorted) {
    totalSize += isHorizontal ? item.width : item.height;
  }

  const availableGap = lastEnd - firstCoord - totalSize;
  const gap = availableGap > 0 ? availableGap / (sorted.length - 1) : 0;

  const firstSnapped = snapCoordToGrid(firstCoord, gridSize);
  let prevEnd = firstSnapped + (isHorizontal ? first.width : first.height);
  let accumulatedSize = isHorizontal ? first.width : first.height;

  result.set(first.id, isHorizontal ? { x: firstSnapped, y: first.y } : { x: first.x, y: firstSnapped });

  for (let i = 1; i < sorted.length; i++) {
    const item = sorted[i]!;
    const itemSize = isHorizontal ? item.width : item.height;
    const minNonOverlapping = ceilCoordToGrid(prevEnd, gridSize);

    let targetCoord: number;
    if (i === sorted.length - 1 && availableGap > 0) {
      targetCoord = Math.max(snapCoordToGrid(lastCoord, gridSize), minNonOverlapping);
    } else {
      const idealCoord = firstSnapped + accumulatedSize + i * gap;
      targetCoord = Math.max(snapCoordToGrid(idealCoord, gridSize), minNonOverlapping);
    }

    result.set(item.id, isHorizontal ? { x: targetCoord, y: item.y } : { x: item.x, y: targetCoord });
    prevEnd = targetCoord + itemSize;
    accumulatedSize += itemSize;
  }

  return result;
}
