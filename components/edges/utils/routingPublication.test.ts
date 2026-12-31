import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearCableRoutes,
  completeCableRouteGeneration,
  getCableRoute,
  getCableRouteFinalValidation,
  getCableRouteGeneration,
  publishCableRouteGeneration,
} from './cableRouteStore';
import { routeAllCables } from './routeAll';
import * as routeValidation from './routeValidation';
import type { RouteGenerationStatus } from '../../../lib/routing/generation';
import type { FinalValidationReport } from '../../../lib/routing/finalValidation';
import { selectRoutingPublication } from '../../../lib/routing/publication';

const nodes = [
  { id: 'a', data: {}, position: { x: 0, y: 0 }, width: 192, height: 120 },
  { id: 'b', data: {}, position: { x: 500, y: 0 }, width: 192, height: 120 },
];
const edges = [{ id: 'e', source: 'a', target: 'b' }];
const status: RouteGenerationStatus = {
  hash: 'first',
  generation: 1,
  revision: 1,
  allowed: true,
  converged: true,
};
beforeEach(clearCableRoutes);
afterEach(() => {
  vi.restoreAllMocks();
});
function publishInitial() {
  publishCableRouteGeneration(status);
  completeCableRouteGeneration(nodes, edges, status, routeAllCables(nodes, edges));
}
describe('transactional routing publication', () => {
  it('publishes valid geometry and verdict together', () => {
    publishInitial();
    expect(getCableRouteFinalValidation()?.status).toBe('VALID');
    expect(getCableRouteGeneration()?.geometryHash).toBe('first');
    expect(getCableRouteGeneration()?.state).toBe('valid');
  });
  it('retains the previous valid geometry on incomplete candidate or exception', () => {
    publishInitial();
    const original = getCableRoute('e');
    completeCableRouteGeneration(nodes, edges, status, new Map());
    expect(getCableRoute('e')).toBe(original);
    expect(getCableRouteGeneration()?.state).toBe('retained');
    completeCableRouteGeneration(nodes, edges, status, undefined, 'search failed');
    expect(getCableRoute('e')).toBe(original);
    expect(getCableRouteGeneration()?.reason).toBe('search failed');
  });
  it('revalidates retained geometry after moving a device and marks it stale', () => {
    publishInitial();
    const next = { ...status, hash: 'moved', generation: 2, geometryHash: 'first' };
    publishCableRouteGeneration(next);
    const moved = nodes.map((node) => (node.id === 'b' ? { ...node, position: { x: 600, y: 0 } } : node));
    completeCableRouteGeneration(moved, edges, next, new Map());
    expect(getCableRouteFinalValidation()?.status).toBe('INVALID');
    expect(getCableRouteGeneration()?.state).toBe('stale');
    expect(getCableRouteGeneration()?.geometryHash).toBe('first');
  });
  it('rejects late results without changing the snapshot', () => {
    publishInitial();
    publishCableRouteGeneration({ ...status, hash: 'new', generation: 2 });
    expect(completeCableRouteGeneration(nodes, edges, status, new Map())).toBe(false);
    expect(getCableRouteGeneration()?.hash).toBe('new');
    expect(getCableRoute('e')).toBeDefined();
  });
  it('marks failure with no previous generation as error, not VALID', () => {
    publishCableRouteGeneration(status);
    completeCableRouteGeneration(nodes, edges, status, undefined, 'budget exhausted');
    expect(getCableRouteGeneration()?.state).toBe('error');
    expect(getCableRouteFinalValidation()?.status).toBe('INVALID');
  });
  it('does not retain deleted cables', () => {
    publishInitial();
    completeCableRouteGeneration(nodes, [], status, new Map());
    expect(getCableRoute('e')).toBeUndefined();
    expect(getCableRouteFinalValidation()?.status).toBe('VALID');
  });
  it('validates once on valid publish with populated previous routes and twice on invalid fallback', () => {
    publishInitial();
    const validationSpy = vi.spyOn(routeValidation, 'computeCableRouteFinalValidation');
    const next = { ...status, hash: 'second', generation: 2 };
    publishCableRouteGeneration(next);
    completeCableRouteGeneration(nodes, edges, next, routeAllCables(nodes, edges));
    expect(validationSpy).toHaveBeenCalledTimes(1);
    expect(getCableRouteGeneration()?.state).toBe('valid');

    validationSpy.mockClear();
    completeCableRouteGeneration(nodes, edges, next, new Map());
    expect(validationSpy).toHaveBeenCalledTimes(2);
    expect(getCableRouteGeneration()?.state).toBe('retained');
  });
  it('reuses a precomputed candidate report without re-running validation on valid publish', () => {
    publishInitial();
    const routes = routeAllCables(nodes, edges);
    const precomputed = routeValidation.computeCableRouteFinalValidation(nodes, edges, routes);
    const validationSpy = vi.spyOn(routeValidation, 'computeCableRouteFinalValidation');
    const next = { ...status, hash: 'optimized', generation: 2 };
    publishCableRouteGeneration(next);
    completeCableRouteGeneration(nodes, edges, next, routes, undefined, precomputed);
    expect(validationSpy).not.toHaveBeenCalled();
    expect(getCableRouteFinalValidation()).toBe(precomputed);
    expect(getCableRouteGeneration()?.state).toBe('valid');
  });
});

describe('selectRoutingPublication lazy previousReport resolution', () => {
  const validReport: FinalValidationReport = {
    status: 'VALID',
    counts: { edgeNodeCollisions: 0, edgeEdgeOverlaps: 0, clearanceViolations: 0 },
    violations: [],
    edgeCount: 1,
  };
  const invalidReport: FinalValidationReport = {
    status: 'INVALID',
    counts: { edgeNodeCollisions: 1, edgeEdgeOverlaps: 0, clearanceViolations: 0 },
    violations: [],
    edgeCount: 1,
  };

  it('skips previousReport callback when candidateReport is VALID', () => {
    const previousReport = vi.fn(() => invalidReport);
    const choice = selectRoutingPublication({
      candidate: 'next',
      candidateReport: validReport,
      previous: 'prev',
      previousReport,
      hasPrevious: true,
    });
    expect(previousReport).not.toHaveBeenCalled();
    expect(choice).toEqual({ routes: 'next', report: validReport, state: 'valid' });
  });

  it('skips previousReport callback when hasPrevious is false and candidateReport is defined', () => {
    const previousReport = vi.fn(() => validReport);
    const choice = selectRoutingPublication({
      candidate: 'next',
      candidateReport: invalidReport,
      previous: 'prev',
      previousReport,
      hasPrevious: false,
    });
    expect(previousReport).not.toHaveBeenCalled();
    expect(choice.state).toBe('invalid');
    expect(choice.report).toBe(invalidReport);
  });

  it('invokes previousReport callback once on fallback when hasPrevious is true', () => {
    const previousReport = vi.fn(() => validReport);
    const choice = selectRoutingPublication({
      candidate: 'next',
      candidateReport: invalidReport,
      previous: 'prev',
      previousReport,
      hasPrevious: true,
    });
    expect(previousReport).toHaveBeenCalledTimes(1);
    expect(choice.state).toBe('retained');
    expect(choice.report).toBe(validReport);
  });

  it('invokes previousReport callback when hasPrevious is false and candidateReport is undefined', () => {
    const previousReport = vi.fn(() => invalidReport);
    const choice = selectRoutingPublication({
      candidate: undefined,
      candidateReport: undefined,
      previous: 'prev',
      previousReport,
      hasPrevious: false,
      error: 'worker failed',
    });
    expect(previousReport).toHaveBeenCalledTimes(1);
    expect(choice.state).toBe('error');
    expect(choice.report).toBe(invalidReport);
  });
});

it('owns immutable published waypoint snapshots, independent of the candidate cache', () => {
  const routes = routeAllCables(nodes, edges);
  const point = { ...routes.get('e')!.waypoints[0]! };
  publishCableRouteGeneration(status);
  completeCableRouteGeneration(nodes, edges, status, routes);
  routes.get('e')!.waypoints[0]!.x += 123;
  expect(getCableRoute('e')!.waypoints[0]).toEqual(point);
  expect(Object.isFrozen(getCableRoute('e')!.waypoints)).toBe(true);
  expect(Object.isFrozen(getCableRoute('e')!.waypoints[0])).toBe(true);
});
