/**
 * Zero-dependency coordinate grid snapping helper shared across planner
 * domain (`lib/`) and UI (`components/`) modules.
 */
export const DEFAULT_PLANNER_GRID_SIZE = 16;

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

/**
 * Snaps a coordinate to the nearest multiple of `gridSize` (default 16 px).
 *
 * Returns `0` when `value` is not finite, returns normalized `value` when
 * `gridSize` is not finite or `<= 0`, and normalizes `-0` to `0` on all outputs.
 */
export function snapToGrid(value: number, gridSize = DEFAULT_PLANNER_GRID_SIZE): number {
  if (!Number.isFinite(value)) return 0;
  if (!Number.isFinite(gridSize) || gridSize <= 0) return normalizeZero(value);
  return normalizeZero(Math.round(value / gridSize) * gridSize);
}
