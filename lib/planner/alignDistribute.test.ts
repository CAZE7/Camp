import { describe, expect, it } from 'vitest';
import {
  computeAlignedPositions,
  computeDistributedPositions,
  snapCoordToGrid,
  type AlignRect,
} from './alignDistribute';

describe('alignDistribute', () => {
  describe('snapCoordToGrid', () => {
    it('snaps coordinates to 16 px grid and normalizes -0 to 0', () => {
      expect(snapCoordToGrid(0)).toBe(0);
      expect(Object.is(snapCoordToGrid(-4), -0)).toBe(false);
      expect(snapCoordToGrid(-4)).toBe(0);
      expect(snapCoordToGrid(7)).toBe(0);
      expect(snapCoordToGrid(8)).toBe(16);
      expect(snapCoordToGrid(25)).toBe(32);
      expect(snapCoordToGrid(-25)).toBe(-32);
    });
  });

  describe('computeAlignedPositions', () => {
    const sample: AlignRect[] = [
      { id: 'a', x: 10, y: 20, width: 192, height: 120 },
      { id: 'b', x: 250, y: 180, width: 208, height: 160 },
      { id: 'c', x: 120, y: 400, width: 192, height: 80 },
    ];

    it('returns an empty map for fewer than 2 items', () => {
      expect(computeAlignedPositions([], 'left').size).toBe(0);
      expect(computeAlignedPositions([sample[0]!], 'left').size).toBe(0);
    });

    it('aligns left edges to snapped minX while preserving y', () => {
      const result = computeAlignedPositions(sample, 'left');
      // minX = 10 -> snapped 16
      expect(result.get('a')).toEqual({ x: 16, y: 20 });
      expect(result.get('b')).toEqual({ x: 16, y: 180 });
      expect(result.get('c')).toEqual({ x: 16, y: 400 });
    });

    it('aligns horizontal centers (centerX) to snapped bounding box center', () => {
      const result = computeAlignedPositions(sample, 'centerX');
      // minX = 10, maxX = 250 + 208 = 458, centerX = 234
      // a: 234 - 96 = 138 -> 144
      // b: 234 - 104 = 130 -> 128
      // c: 234 - 96 = 138 -> 144
      expect(result.get('a')).toEqual({ x: 144, y: 20 });
      expect(result.get('b')).toEqual({ x: 128, y: 180 });
      expect(result.get('c')).toEqual({ x: 144, y: 400 });
    });

    it('aligns right edges to snapped maxX - width', () => {
      const result = computeAlignedPositions(sample, 'right');
      // maxX = 458
      // a: 458 - 192 = 266 -> 272
      // b: 458 - 208 = 250 -> 256
      // c: 458 - 192 = 266 -> 272
      expect(result.get('a')).toEqual({ x: 272, y: 20 });
      expect(result.get('b')).toEqual({ x: 256, y: 180 });
      expect(result.get('c')).toEqual({ x: 272, y: 400 });
    });

    it('aligns top edges to snapped minY while preserving x', () => {
      const result = computeAlignedPositions(sample, 'top');
      // minY = 20 -> 16
      expect(result.get('a')).toEqual({ x: 10, y: 16 });
      expect(result.get('b')).toEqual({ x: 250, y: 16 });
      expect(result.get('c')).toEqual({ x: 120, y: 16 });
    });

    it('aligns vertical centers (centerY) to snapped bounding box center', () => {
      const result = computeAlignedPositions(sample, 'centerY');
      // minY = 20, maxY = 400 + 80 = 480, centerY = 250
      // a: 250 - 60 = 190 -> 192
      // b: 250 - 80 = 170 -> 176
      // c: 250 - 40 = 210 -> 208
      expect(result.get('a')).toEqual({ x: 10, y: 192 });
      expect(result.get('b')).toEqual({ x: 250, y: 176 });
      expect(result.get('c')).toEqual({ x: 120, y: 208 });
    });

    it('aligns bottom edges to snapped maxY - height', () => {
      const result = computeAlignedPositions(sample, 'bottom');
      // maxY = 480
      // a: 480 - 120 = 360 -> 368
      // b: 480 - 160 = 320 -> 320
      // c: 480 - 80 = 400 -> 400
      expect(result.get('a')).toEqual({ x: 10, y: 368 });
      expect(result.get('b')).toEqual({ x: 250, y: 320 });
      expect(result.get('c')).toEqual({ x: 120, y: 400 });
    });
  });

  describe('computeDistributedPositions', () => {
    it('returns an empty map for fewer than 3 items', () => {
      const two: AlignRect[] = [
        { id: 'a', x: 0, y: 0, width: 192, height: 120 },
        { id: 'b', x: 400, y: 0, width: 192, height: 120 },
      ];
      expect(computeDistributedPositions([], 'horizontal').size).toBe(0);
      expect(computeDistributedPositions(two, 'horizontal').size).toBe(0);
      expect(computeDistributedPositions(two, 'vertical').size).toBe(0);
    });

    it('distributes horizontally with equal gaps snapped to 16 px', () => {
      const items: AlignRect[] = [
        { id: 'c', x: 640, y: 48, width: 192, height: 120 },
        { id: 'a', x: 0, y: 16, width: 192, height: 120 },
        { id: 'b', x: 32, y: 32, width: 192, height: 120 },
      ];
      const result = computeDistributedPositions(items, 'horizontal');
      // Span: 0..832, total width: 576, available gap: 256, gap: 128
      expect(result.get('a')).toEqual({ x: 0, y: 16 });
      expect(result.get('b')).toEqual({ x: 320, y: 32 });
      expect(result.get('c')).toEqual({ x: 640, y: 48 });
    });

    it('distributes vertically with equal gaps snapped to 16 px', () => {
      const items: AlignRect[] = [
        { id: 'top', x: 100, y: 0, width: 192, height: 128 },
        { id: 'mid', x: 120, y: 48, width: 192, height: 128 },
        { id: 'bot', x: 140, y: 512, width: 192, height: 128 },
      ];
      const result = computeDistributedPositions(items, 'vertical');
      // Span: 0..640, total height: 384, available gap: 256, gap: 128
      expect(result.get('top')).toEqual({ x: 100, y: 0 });
      expect(result.get('mid')).toEqual({ x: 120, y: 256 });
      expect(result.get('bot')).toEqual({ x: 140, y: 512 });
    });

    it('breaks ties deterministically by id when axis coordinates are equal', () => {
      const items: AlignRect[] = [
        { id: 'node-c', x: 32, y: 0, width: 192, height: 128 },
        { id: 'node-a', x: 32, y: 0, width: 192, height: 128 },
        { id: 'node-b', x: 32, y: 0, width: 192, height: 128 },
      ];
      const result = computeDistributedPositions(items, 'horizontal');
      // Sorted order: node-a, node-b, node-c; negative gap clamped to 0
      expect(result.get('node-a')).toEqual({ x: 32, y: 0 });
      expect(result.get('node-b')).toEqual({ x: 224, y: 0 });
      expect(result.get('node-c')).toEqual({ x: 416, y: 0 });
    });

    it('prevents overlap when total item size exceeds the selection span or widths are non-grid-aligned', () => {
      const items: AlignRect[] = [
        { id: 'n1', x: 0, y: 0, width: 180, height: 120 },
        { id: 'n2', x: 64, y: 0, width: 180, height: 120 },
        { id: 'n3', x: 128, y: 0, width: 180, height: 120 },
      ];
      const result = computeDistributedPositions(items, 'horizontal');
      const p1 = result.get('n1')!;
      const p2 = result.get('n2')!;
      const p3 = result.get('n3')!;

      expect(p1.x % 16).toBe(0);
      expect(p2.x % 16).toBe(0);
      expect(p3.x % 16).toBe(0);
      expect(p2.x).toBeGreaterThanOrEqual(p1.x + 180);
      expect(p3.x).toBeGreaterThanOrEqual(p2.x + 180);
    });
  });
});
