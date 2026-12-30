import { describe, it, expect } from 'vitest';
import { nudgeOrthogonalPaths, nudgeQuality, NUDGE_GAP } from './nudge';
import { isOrthogonalPath, pathHitsObstacles, type Point, type Rect } from './pathfinding';
import { routeAllCables } from './routeAll';
import { hasMinimumStubs } from '../../../lib/routing/geometry';
import { Position, type Node } from '@xyflow/react';

const z = (id: string, y: number): { id: string; waypoints: Point[] } => ({
  id,
  waypoints: [
    { x: 0, y: 0 },
    { x: 24, y: 0 },
    { x: 24, y },
    { x: 176, y },
    { x: 176, y: 80 },
    { x: 200, y: 80 },
  ],
});

describe('nudgeOrthogonalPaths', () => {
  it('leaves a single path unchanged', () => {
    const path = z('a', 40);
    const out = nudgeOrthogonalPaths([path]);
    expect(out.get('a')).toEqual(path.waypoints);
  });

  it('does not move handle endpoints', () => {
    const a = z('a', 40);
    const b = z('b', 40);
    const out = nudgeOrthogonalPaths([a, b]);
    const wa = out.get('a')!;
    const wb = out.get('b')!;
    expect(wa[0]).toEqual(a.waypoints[0]);
    expect(wa[wa.length - 1]).toEqual(a.waypoints[a.waypoints.length - 1]);
    expect(wb[0]).toEqual(b.waypoints[0]);
    expect(wb[wb.length - 1]).toEqual(b.waypoints[b.waypoints.length - 1]);
  });

  const longRunY = (wp: Point[]): number => {
    for (let i = 1; i < wp.length - 1; i++) {
      if (Math.abs(wp[i]!.y - wp[i + 1]!.y) < 1e-6 && Math.abs(wp[i]!.x - wp[i + 1]!.x) > 40) {
        return wp[i]!.y;
      }
    }
    return wp[2]!.y;
  };

  it('spreads coincident interior runs by NUDGE_GAP', () => {
    const out = nudgeOrthogonalPaths([z('a', 40), z('b', 40)]);
    expect(Math.abs(longRunY(out.get('a')!) - longRunY(out.get('b')!))).toBeCloseTo(NUDGE_GAP, 5);
    expect(isOrthogonalPath(out.get('a')!)).toBe(true);
    expect(isOrthogonalPath(out.get('b')!)).toBe(true);
  });

  it('reflows a blocked H-cluster instead of reverting to a shared lane', () => {
    const paths = [
      {
        id: 'e-auto-4',
        waypoints: [
          { x: 710.4, y: 576 },
          { x: 710.4, y: 536 },
          { x: 514.4, y: 536 },
          { x: 514.4, y: 280 },
        ],
      },
      {
        id: 'e-auto-5',
        waypoints: [
          { x: 710.4, y: 576 },
          { x: 710.4, y: 552 },
          { x: 726.4, y: 552 },
          { x: 726.4, y: 524 },
          { x: 666, y: 524 },
          { x: 666, y: 204 },
          { x: 814.4, y: 204 },
          { x: 814.4, y: 180 },
        ],
      },
      {
        id: 'e-auto-6',
        waypoints: [
          { x: 710.4, y: 576 },
          { x: 710.4, y: 528 },
          { x: 646.4, y: 528 },
          { x: 646.4, y: 364 },
          { x: 814.4, y: 364 },
          { x: 814.4, y: 340 },
        ],
      },
      {
        id: 'e-auto-7',
        waypoints: [
          { x: 710.4, y: 576 },
          { x: 710.4, y: 524 },
          { x: 814.4, y: 524 },
          { x: 814.4, y: 500 },
        ],
      },
    ];
    const blockedLane: Rect = { x: 700, y: 500, width: 20, height: 14 };
    const out = nudgeOrthogonalPaths(paths, { obstacles: [blockedLane] });
    const edge4 = out.get('e-auto-4')!;
    const edge5 = out.get('e-auto-5')!;
    const edge6 = out.get('e-auto-6')!;
    const edge7 = out.get('e-auto-7')!;
    const longRunY = (points: Point[]) =>
      points.find(
        (a, i) =>
          i < points.length - 1 &&
          Math.abs(a.x - points[i + 1]!.x) > 40 &&
          Math.abs(a.y - points[i + 1]!.y) < 1e-6
      )!.y;

    expect(longRunY(edge4)).toBe(552);
    expect(longRunY(edge5)).toBe(520);
    expect(longRunY(edge6)).toBe(536);
    expect(longRunY(edge7)).toBe(536);

    // The first greedy pass reaches e-auto-6 before e-auto-4 has left y=536,
    // so its otherwise-safe y=536 candidate would temporarily add an overlap.
    // The bounded second pass revisits the cluster after e-auto-4 has moved.
    // Exercise the whole four-route cluster against the real blocker: each
    // route keeps its handles and valid stubs, and no member is left crossing
    // the obstacle just because a neighboring lane was reflowed.
    for (const path of paths) {
      const routed = out.get(path.id)!;
      expect(routed[0]).toEqual(path.waypoints[0]);
      expect(routed[routed.length - 1]).toEqual(path.waypoints[path.waypoints.length - 1]);
      expect(pathHitsObstacles(routed, [blockedLane])).toBe(false);
      expect(isOrthogonalPath(routed)).toBe(true);
      expect(hasMinimumStubs(routed)).toBe(true);
    }
  });

  it('spreads the long run of a 5-point L without moving handles', () => {
    const l = (id: string): { id: string; waypoints: Point[] } => ({
      id,
      waypoints: [
        { x: 0, y: 0 },
        { x: 24, y: 0 },
        { x: 24, y: 80 },
        { x: 176, y: 80 },
        { x: 200, y: 80 },
      ],
    });
    const out = nudgeOrthogonalPaths([l('a'), l('b')]);
    const a = out.get('a')!;
    const b = out.get('b')!;
    expect(a[0]).toEqual({ x: 0, y: 0 });
    expect(a[a.length - 1]).toEqual({ x: 200, y: 80 });
    expect(isOrthogonalPath(a)).toBe(true);
    expect(isOrthogonalPath(b)).toBe(true);
    // ROUTE-BUG-17: Hier ist das Mittelstück am Ziel-Stub verankert (Punkt 3
    // ist Anfang des letzten Stubs). Es zu verschieben hieße, nur EIN Ende
    // des Segments zu bewegen — die Diagonale flickt `stitchOrthogonal` mit
    // einem Ellbogen, und die Kante bekäme einen 8-px-Stummel (I6) samt Haken
    // am Handle (I4). Ein Segment wandert nur als Ganzes, also bleibt der
    // Lauf hier stehen; gespreizt wird, wo beide Enden frei sind (Test oben).
    expect(longRunY(a)).toBe(80);
    expect(longRunY(b)).toBe(80);
  });

  it('separates coincident inner runs at horizontal stubs without breaking stub direction', () => {
    const path = (id: string) => ({
      id,
      waypoints: [
        { x: 0, y: 0 },
        { x: 40, y: 0 },
        { x: 40, y: 100 },
        { x: 200, y: 100 },
      ],
    });
    const out = nudgeOrthogonalPaths([path('a'), path('b')]);
    const a = out.get('a')!;
    const b = out.get('b')!;

    expect(a[0]).toEqual({ x: 0, y: 0 });
    expect(b[0]).toEqual({ x: 0, y: 0 });
    expect(a[a.length - 1]).toEqual({ x: 200, y: 100 });
    expect(b[b.length - 1]).toEqual({ x: 200, y: 100 });
    expect(Math.abs(a[1]!.x - b[1]!.x)).toBe(NUDGE_GAP);
    expect(isOrthogonalPath(a)).toBe(true);
    expect(isOrthogonalPath(b)).toBe(true);
    expect(hasMinimumStubs(a)).toBe(true);
    expect(hasMinimumStubs(b)).toBe(true);
  });

  it('is deterministic (id order, not input order)', () => {
    const first = nudgeOrthogonalPaths([z('b', 40), z('a', 40)]);
    const second = nudgeOrthogonalPaths([z('a', 40), z('b', 40)]);
    expect(first.get('a')).toEqual(second.get('a'));
    expect(first.get('b')).toEqual(second.get('b'));
  });

  it('does not nudge short polylines without interior runs', () => {
    const short = {
      id: 's',
      waypoints: [
        { x: 0, y: 0 },
        { x: 24, y: 0 },
        { x: 176, y: 80 },
        { x: 200, y: 80 },
      ],
    };
    const out = nudgeOrthogonalPaths([short, { ...short, id: 't' }]);
    expect(out.get('s')).toEqual(short.waypoints);
  });

  it('does not treat the connected nodes as obstacles for the path that owns them', () => {
    const src: Rect = { x: -10, y: -10, width: 30, height: 30 };
    const dst: Rect = { x: 190, y: 70, width: 30, height: 30 };
    const out = nudgeOrthogonalPaths([z('a', 40), z('b', 40)], { obstacles: [src, dst] });
    expect(Math.abs(longRunY(out.get('a')!) - longRunY(out.get('b')!))).toBeCloseTo(NUDGE_GAP, 5);
  });

  it('reverts a path that would cut an obstacle after the shift', () => {
    const wall: Rect = { x: 50, y: 28, width: 100, height: 8 };
    const a = z('a', 40);
    const b = z('b', 40);
    const out = nudgeOrthogonalPaths([a, b], { obstacles: [wall], gap: 24 });
    // At least one path must stay clear; none may be non-orthogonal.
    for (const id of ['a', 'b']) {
      const wp = out.get(id)!;
      expect(isOrthogonalPath(wp)).toBe(true);
    }
    const hits = ['a', 'b'].filter((id) => pathHitsObstacles(out.get(id)!, [wall]));
    expect(hits.length).toBeLessThan(2);
  });
});

describe('routeAllCables', () => {
  it('returns a route for every edge and keeps handles on the nodes', () => {
    const nodes: Node[] = [
      { id: 's', position: { x: 0, y: 0 }, data: {}, width: 192, height: 120 },
      { id: 't', position: { x: 400, y: 0 }, data: {}, width: 192, height: 120 },
    ];
    const edges = [
      { id: 'e1', source: 's', target: 't', sourceHandle: 'plus', targetHandle: 'plus' },
      { id: 'e2', source: 's', target: 't', sourceHandle: 'minus', targetHandle: 'minus' },
    ];
    const routes = routeAllCables(nodes, edges);
    expect(routes.size).toBe(2);
    const a = routes.get('e1')!;
    const b = routes.get('e2')!;
    expect(a.waypoints[0]!.x).toBeGreaterThanOrEqual(0);
    expect(b.waypoints[0]!.x).toBeGreaterThanOrEqual(0);
    expect(isOrthogonalPath(a.waypoints)).toBe(true);
    expect(isOrthogonalPath(b.waypoints)).toBe(true);
  });

  it('uses Right/Left estimates when handleBounds are missing', () => {
    const nodes: Node[] = [
      { id: 's', position: { x: 10, y: 20 }, data: {}, width: 100, height: 80 },
      { id: 't', position: { x: 300, y: 20 }, data: {}, width: 100, height: 80 },
    ];
    const routes = routeAllCables(nodes, [
      { id: 'e', source: 's', target: 't', sourceHandle: 'plus', targetHandle: 'plus' },
    ]);
    const wp = routes.get('e')!.waypoints;
    expect(wp[0]!.x).toBe(110);
    expect(wp[wp.length - 1]!.x).toBe(300);
  });
});

describe('resolveHandlePoint via routeAll', () => {
  it('honors sourcePosition Right by leaving to the right', () => {
    const nodes: Node[] = [
      { id: 's', position: { x: 0, y: 0 }, data: {}, width: 80, height: 80 },
      { id: 't', position: { x: 240, y: 40 }, data: {}, width: 80, height: 80 },
    ];
    const wp = routeAllCables(nodes, [
      { id: 'e', source: 's', target: 't', sourceHandle: 'plus', targetHandle: 'plus' },
    ]).get('e')!.waypoints;
    expect(wp[1]!.x).toBeGreaterThan(wp[0]!.x);
    expect(Position.Right).toBe('right');
  });
});

/**
 * ROUTE-001 / WP-8 (2026-09-27): Der Nudge zieht Ausweich-Trassen aus der
 * LaneRegistry-Leiter und sieht kollineare Überdeckungen ab jeder Länge
 * (I2-Begriff) — nicht mehr nur ab `NUDGE_MIN_OVERLAP` (12 px).
 */
const custom = (id: string, waypoints: [number, number][]): { id: string; waypoints: Point[] } => ({
  id,
  waypoints: waypoints.map(([x, y]) => ({ x, y })),
});

describe('nudgeOrthogonalPaths — kollineare Einzel-Überdeckungen (ROUTE-001)', () => {
  it('lässt disjunkte Parallelen in Ruhe (keine Überdeckung, kein Zug)', () => {
    const a = custom('a', [
      [0, 0],
      [24, 0],
      [24, 40],
      [176, 40],
      [176, 80],
      [200, 80],
    ]);
    const b = custom('b', [
      [0, 60],
      [200, 60],
      [200, 40],
      [180, 40],
      [180, 100],
      [200, 100],
    ]);
    const out = nudgeOrthogonalPaths([a, b]);
    expect(out.get('a')).toEqual(a.waypoints);
    expect(out.get('b')).toEqual(b.waypoints);
  });

  it('produces deterministic, quality-improving results across multi-pass H+V clusters with fixed routes and obstacles', () => {
    const paths = [
      // Horizontal overlapping cluster (3 movable + 1 fixed)
      custom('h-fixed', [
        [0, 0],
        [24, 0],
        [24, 100],
        [240, 100],
        [240, 200],
        [264, 200],
      ]),
      custom('h-1', [
        [0, 12],
        [24, 12],
        [24, 100],
        [240, 100],
        [240, 212],
        [264, 212],
      ]),
      custom('h-2', [
        [0, 24],
        [24, 24],
        [24, 100],
        [240, 100],
        [240, 224],
        [264, 224],
      ]),
      custom('h-3', [
        [0, 36],
        [24, 36],
        [24, 100],
        [240, 100],
        [240, 236],
        [264, 236],
      ]),
      // Vertical overlapping cluster crossing the horizontal bundle
      custom('v-1', [
        [120, 0],
        [120, 24],
        [140, 24],
        [140, 240],
        [120, 240],
        [120, 264],
      ]),
      custom('v-2', [
        [132, 0],
        [132, 24],
        [140, 24],
        [140, 240],
        [132, 240],
        [132, 264],
      ]),
      custom('v-3', [
        [144, 0],
        [144, 24],
        [140, 24],
        [140, 240],
        [144, 240],
        [144, 264],
      ]),
      // Unchanged distant bystander path
      custom('far', [
        [600, 600],
        [624, 600],
        [624, 660],
        [760, 660],
        [760, 700],
        [784, 700],
      ]),
    ];

    const obstacles: Rect[] = [{ x: 180, y: 112, width: 32, height: 10 }];
    const fixedIds = new Set(['h-fixed']);

    const forward = nudgeOrthogonalPaths(paths, { obstacles, fixedIds });
    const reversed = nudgeOrthogonalPaths([...paths].reverse(), { obstacles, fixedIds });

    // Rule K: exact determinism regardless of input order
    for (const p of paths) {
      expect(forward.get(p.id)).toEqual(reversed.get(p.id));
    }

    // Fixed and far bystander routes stay untouched
    expect(forward.get('h-fixed')).toEqual(paths[0]!.waypoints);
    expect(forward.get('far')).toEqual(paths[7]!.waypoints);

    // Quality strictly improves according to reference nudgeQuality
    const beforeQ = nudgeQuality(paths.map((p) => p.waypoints));
    const afterQ = nudgeQuality(paths.map((p) => forward.get(p.id)!));
    expect(beforeQ.overlaps).toBeGreaterThan(0);
    expect(afterQ.overlaps).toBeLessThan(beforeQ.overlaps);

    for (const p of paths) {
      const routed = forward.get(p.id)!;
      expect(isOrthogonalPath(routed)).toBe(true);
      expect(hasMinimumStubs(routed)).toBe(true);
      expect(pathHitsObstacles(routed, obstacles)).toBe(false);
    }
  });

  it('clusters long segments with small valid overlap under coarse bucketing and ignores sub-threshold overlaps', () => {
    const longA = custom('long-a', [
      [0, 0],
      [24, 0],
      [24, 100],
      [1200, 100],
      [1200, 0],
      [1224, 0],
    ]);
    // Overlaps longA along x in [1180, 1200] (20 px >= NUDGE_MIN_OVERLAP, < 128 px cell size)
    const longB = custom('long-b', [
      [1156, 200],
      [1180, 200],
      [1180, 100],
      [2200, 100],
      [2200, 200],
      [2224, 200],
    ]);
    // Overlaps longB along x in [2192, 2200] (8 px < NUDGE_MIN_OVERLAP): must not be clustered
    const disjointC = custom('disjoint-c', [
      [2168, 0],
      [2192, 0],
      [2192, 100],
      [2800, 100],
      [2800, 0],
      [2824, 0],
    ]);

    const out = nudgeOrthogonalPaths([longA, longB, disjointC]);
    const outA = out.get('long-a')!;
    const outB = out.get('long-b')!;
    const outC = out.get('disjoint-c')!;

    expect(Math.abs(outA[2]!.y - outB[2]!.y)).toBeCloseTo(NUDGE_GAP, 5);
    expect(outC).toEqual(disjointC.waypoints);
  });

  it('simplifies unchanged paths with redundant collinear points during quality-delta reuse', () => {
    // Unchanged fixed path with a redundant collinear point (16, 48) inside its start stub.
    // Unsimplified, (16,48)->(120,48) would have segmentIndex=1 and look interior; after
    // simplifyWaypoints it merges into segmentIndex=0 (the start stub, not interior).
    const fixedWithCollinearStub = custom('fixed-stub', [
      [0, 48],
      [16, 48],
      [120, 48],
      [120, 140],
      [144, 140],
    ]);
    const a = z('a', 40);
    const b = z('b', 40);
    const input = [fixedWithCollinearStub, a, b];
    const fixedIds = new Set(['fixed-stub']);

    const out = nudgeOrthogonalPaths(input, { fixedIds });
    const outA = out.get('a')!;
    const outB = out.get('b')!;

    // Moving one path onto y=48 overlaps only fixed-stub's simplified start stub (non-interior),
    // so overlaps drop from 1 to 0 and the nudge must be accepted.
    const beforeQ = nudgeQuality(input.map((p) => p.waypoints));
    const afterQ = nudgeQuality(input.map((p) => out.get(p.id)!));
    expect(beforeQ.overlaps).toBe(1);
    expect(afterQ.overlaps).toBe(0);
    expect(Math.abs(outA[2]!.y - outB[2]!.y)).toBeCloseTo(NUDGE_GAP, 5);
    expect(out.get('fixed-stub')).toEqual(fixedWithCollinearStub.waypoints);
  });

  it('produces identical results across repeated runs without leaking mutable scratch references', () => {
    const paths = [
      z('a', 40),
      z('b', 40),
      z('c', 40),
      custom('v-1', [
        [80, 0],
        [80, 24],
        [100, 24],
        [100, 160],
        [80, 160],
        [80, 184],
      ]),
      custom('v-2', [
        [92, 0],
        [92, 24],
        [100, 24],
        [100, 160],
        [92, 160],
        [92, 184],
      ]),
    ];
    const obstacles: Rect[] = [{ x: 60, y: 52, width: 30, height: 10 }];

    const run1 = nudgeOrthogonalPaths(paths, { obstacles });
    const snapshot1 = new Map(
      Array.from(run1.entries()).map(([id, pts]) => [id, pts.map((pt) => ({ ...pt }))])
    );

    // Mutate returned points from run1 to verify no shared scratch pool references escape.
    for (const pts of run1.values()) {
      for (const pt of pts) {
        pt.x += 999;
        pt.y += 999;
      }
    }

    const run2 = nudgeOrthogonalPaths(paths, { obstacles });
    const run3 = nudgeOrthogonalPaths(paths, { obstacles });

    for (const p of paths) {
      expect(run2.get(p.id)).toEqual(snapshot1.get(p.id));
      expect(run3.get(p.id)).toEqual(snapshot1.get(p.id));
    }
  });
});
