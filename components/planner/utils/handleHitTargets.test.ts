import { describe, expect, it } from 'vitest';
import {
  HANDLE_HIT_TARGET_SCREEN_PX,
  HANDLE_MIN_TARGET_SCREEN_PX,
  resolveHandleHitTargetSpacing,
  separateHandleHitTargets,
} from './handleHitTargets';

describe('screen-space handle targets', () => {
  it('uses 44 px enhanced and 24 px minimum WCAG 2.2 target sizes', () => {
    expect(HANDLE_HIT_TARGET_SCREEN_PX).toBe(44);
    expect(HANDLE_MIN_TARGET_SCREEN_PX).toBe(24);
  });

  it('keeps 44 px spacing for single and two-port sides even when close', () => {
    expect(resolveHandleHitTargetSpacing([10])).toBe(HANDLE_HIT_TARGET_SCREEN_PX);
    expect(resolveHandleHitTargetSpacing([10, 25])).toBe(HANDLE_HIT_TARGET_SCREEN_PX);
  });

  it('caps multi-port sides (3+ handles) to 24 px when 44 px would shift targets off their rows', () => {
    // 5 Powerstation left handles at ~0.55 zoom (~26.4 px apart)
    expect(resolveHandleHitTargetSpacing([0, 26, 52, 78, 104])).toBe(HANDLE_MIN_TARGET_SCREEN_PX);
    // Out-of-order dense group
    expect(resolveHandleHitTargetSpacing([52, 0, 26])).toBe(HANDLE_MIN_TARGET_SCREEN_PX);
  });

  it('keeps 44 px spacing on spacious multi-port sides (>= 44 px pitch)', () => {
    // 5 Powerstation left handles at 100% zoom (48 px apart)
    expect(resolveHandleHitTargetSpacing([0, 48, 96, 144, 192])).toBe(HANDLE_HIT_TARGET_SCREEN_PX);
  });

  it('keeps already separated ports in place', () => {
    expect(separateHandleHitTargets([10, 60])).toEqual([0, 0]);
  });

  it('separates close plus/minus targets symmetrically at low zoom', () => {
    const offsets = separateHandleHitTargets([5, 23]);
    const centers = [5 + (offsets[0] ?? 0), 23 + (offsets[1] ?? 0)];

    expect(offsets).toEqual([-13, 13]);
    expect(centers[1]! - centers[0]!).toBe(HANDLE_HIT_TARGET_SCREEN_PX);
  });

  it('preserves input order while resolving an out-of-order group', () => {
    const offsets = separateHandleHitTargets([23, 5]);
    const centers = [23 + (offsets[0] ?? 0), 5 + (offsets[1] ?? 0)].sort((a, b) => a - b);

    expect(offsets).toEqual([13, -13]);
    expect(centers[1]! - centers[0]!).toBe(HANDLE_HIT_TARGET_SCREEN_PX);
  });

  it('separates chains of nearby handles with the smallest centered correction', () => {
    const offsets = separateHandleHitTargets([0, 20, 40]);
    const centers = [0 + (offsets[0] ?? 0), 20 + (offsets[1] ?? 0), 40 + (offsets[2] ?? 0)];

    expect(offsets).toEqual([-24, 0, 24]);
    expect(centers[1]! - centers[0]!).toBe(HANDLE_HIT_TARGET_SCREEN_PX);
    expect(centers[2]! - centers[1]!).toBe(HANDLE_HIT_TARGET_SCREEN_PX);
  });
});
