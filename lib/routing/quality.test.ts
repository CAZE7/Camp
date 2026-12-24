import { expect, it } from 'vitest';
import { improvesRoutingQuality, measureRoutingQuality, type RoutingQuality } from './quality';
import { validateFinalRouting } from './finalValidation';
import type { NodeRect, RoutedEdge } from './invariants';
const baseline: RoutingQuality = {
  valid: true,
  hardViolations: 0,
  lengthPx: 100,
  crossings: 2,
  bends: 4,
  defects: 0,
};
it('never exchanges hard conditions for better soft metrics', () => {
  expect(
    improvesRoutingQuality(
      { ...baseline, valid: false, hardViolations: 1, lengthPx: 1, crossings: 0, bends: 0 },
      baseline
    )
  ).toBe(false);
});
it('rejects cosmetic tradeoffs and equal quality; accepts strict Pareto improvement', () => {
  expect(improvesRoutingQuality({ ...baseline, lengthPx: 101, crossings: 0 }, baseline)).toBe(false);
  expect(improvesRoutingQuality(baseline, baseline)).toBe(false);
  expect(improvesRoutingQuality({ ...baseline, crossings: 1 }, baseline)).toBe(true);
});
it('measureRoutingQuality counts I4-I7 defects and crossings from the provided report without rerunning I1-I3', () => {
  const routes: RoutedEdge[] = [
    {
      id: 'e1',
      source: 'n1',
      target: 'n2',
      // Short stub (4px < stubMin) triggers I5 and I6
      waypoints: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 100 },
        { x: 100, y: 100 },
      ],
    },
    {
      id: 'e2',
      source: 'n3',
      target: 'n4',
      waypoints: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
    },
  ];
  const nodes: NodeRect[] = [];
  const report = validateFinalRouting(routes, nodes);
  const quality = measureRoutingQuality(routes, nodes, report);
  expect(quality.valid).toBe(true);
  expect(quality.hardViolations).toBe(0);
  expect(quality.crossings).toBe(1);
  expect(quality.defects).toBeGreaterThan(0);
});
