import { describe, expect, it } from 'vitest';
import { DEFAULT_PLANNER_GRID_SIZE, snapToGrid } from './grid';

describe('planner grid snap helper', () => {
  it('exports DEFAULT_PLANNER_GRID_SIZE as 16', () => {
    expect(DEFAULT_PLANNER_GRID_SIZE).toBe(16);
  });

  it('snaps positive coordinates to the default 16 px grid', () => {
    expect(snapToGrid(0)).toBe(0);
    expect(snapToGrid(7)).toBe(0);
    expect(snapToGrid(8)).toBe(16);
    expect(snapToGrid(25)).toBe(32);
    expect(snapToGrid(560)).toBe(560);
  });

  it('snaps negative coordinates to the default 16 px grid', () => {
    expect(snapToGrid(-9)).toBe(-16);
    expect(snapToGrid(-25)).toBe(-32);
    expect(snapToGrid(-120)).toBe(-112); // JS: Math.round(-7.5) === -7
  });

  it('snaps coordinates using custom positive grid sizes', () => {
    expect(snapToGrid(13, 10)).toBe(10);
    expect(snapToGrid(15, 10)).toBe(20);
    expect(snapToGrid(-16, 10)).toBe(-20);
    expect(snapToGrid(1.4, 0.5)).toBe(1.5);
  });

  it('normalizes -0 to 0 on all outputs', () => {
    expect(Object.is(snapToGrid(-0), 0)).toBe(true);
    expect(Object.is(snapToGrid(-4), 0)).toBe(true);
    expect(Object.is(snapToGrid(-8), 0)).toBe(true);
    expect(Object.is(snapToGrid(-0, 0), 0)).toBe(true);
    expect(Object.is(snapToGrid(-0, -16), 0)).toBe(true);
    expect(Object.is(snapToGrid(-0, Number.NaN), 0)).toBe(true);
  });

  it('returns 0 for non-finite value inputs', () => {
    expect(Object.is(snapToGrid(Number.NaN), 0)).toBe(true);
    expect(Object.is(snapToGrid(Number.POSITIVE_INFINITY), 0)).toBe(true);
    expect(Object.is(snapToGrid(Number.NEGATIVE_INFINITY), 0)).toBe(true);
    expect(Object.is(snapToGrid(Number.NaN, 0), 0)).toBe(true);
  });

  it('returns normalized value when gridSize is non-finite or <= 0', () => {
    expect(snapToGrid(17, 0)).toBe(17);
    expect(snapToGrid(-17, -16)).toBe(-17);
    expect(snapToGrid(17, Number.NaN)).toBe(17);
    expect(snapToGrid(17, Number.POSITIVE_INFINITY)).toBe(17);
    expect(snapToGrid(17, Number.NEGATIVE_INFINITY)).toBe(17);
  });
});
