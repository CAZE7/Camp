import React from 'react';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Position, ReactFlowProvider, useStoreApi, type Edge, type Node } from '@xyflow/react';
import {
  CableRouteSync,
  clearCableRoutes,
  computeCableRouteFinalValidation,
  createCableRouteSignatureSelector,
  createThrottledRunner,
  edgeTopologySignature,
  getCableRoute,
  getCableRouteFinalValidation,
  getSettledCableRouteLengths,
  nodeLayoutSignature,
  publishCableRoutes,
  publishCableRouteFinalValidation,
  requestCableRouteOptimization,
  ROUTE_THROTTLE_MS,
  setCableRouteDragActive,
  useSettledCableRouteLengths,
  type CableRouteSignatureSelectorState,
} from './cableRouteStore';
import { ROUTING_DEBUG_GLOBAL } from './routingDebug';
import { collectRoutableNodes } from './routableNodes';
import type { RouteEdgeRef } from './routeAll';
import type { RoutableNode } from './nodeGeometry';
import { NODE_FALLBACK_HEIGHT, NODE_FALLBACK_WIDTH, type PathResult } from './pathfinding';
import { totalViolations, validateFinalRouting } from '../../../lib/routing/finalValidation';
import type { NodeRect, RoutedEdge } from '../../../lib/routing/invariants';

/**
 * R-9 (Cache-/Re-Routing-Korrektheit): Für jede Invalidierungsquelle —
 * Move, Resize, Delete, Connect, Undo/Redo — muss die Layout-Signatur
 * springen, damit CableRouteSync neu routet. Regression: die alte
 * `nodeVersion` war eine Positionssumme; ein Verschieben um (+10, −10)
 * ließ sie unverändert und die Kabel blieben auf der alten Trasse.
 */

const makeNode = (id: string, x: number, y: number, width = 192, height = 120): Node => ({
  id,
  position: { x, y },
  width,
  height,
  data: {},
});

const makeEdge = (id: string, source: string, target: string): Edge => ({ id, source, target, data: {} });

const nodeSet = (nodes: Node[]): Node[] => nodes;

describe('Invalidierungs-Signaturen (R-9)', () => {
  it('Move: Positionsänderung ändert die Signatur — auch summenneutral (+10, −10)', () => {
    const before = nodeLayoutSignature(nodeSet([makeNode('a', 0, 0), makeNode('b', 100, 100)]));
    const moved = nodeLayoutSignature(nodeSet([makeNode('a', 10, -10), makeNode('b', 100, 100)]));
    expect(moved).not.toBe(before); // alte Summen-Version: 200 === 200 → kein Re-Route (Bug)
  });

  it('Resize: width/height-Änderung ändert die Signatur', () => {
    const before = nodeLayoutSignature(nodeSet([makeNode('a', 0, 0)]));
    const resized = nodeLayoutSignature(nodeSet([makeNode('a', 0, 0, 240, 160)]));
    expect(resized).not.toBe(before);
  });

  it('eine Messung derselben effektiven Fallback-Größe invalidiert das Routing nicht', () => {
    const unmeasured = { id: 'a', position: { x: 0, y: 0 } };
    const measuredAtFallback = {
      ...unmeasured,
      measured: { width: NODE_FALLBACK_WIDTH, height: NODE_FALLBACK_HEIGHT },
    };
    const measuredAtNewSize = { ...unmeasured, measured: { width: 240, height: 160 } };

    expect(nodeLayoutSignature([measuredAtFallback])).toBe(nodeLayoutSignature([unmeasured]));
    expect(nodeLayoutSignature([measuredAtNewSize])).not.toBe(nodeLayoutSignature([unmeasured]));
  });

  it('Delete: fehlender Node ändert die Signatur', () => {
    const before = nodeLayoutSignature(nodeSet([makeNode('a', 0, 0), makeNode('b', 100, 100)]));
    const after = nodeLayoutSignature(nodeSet([makeNode('a', 0, 0)]));
    expect(after).not.toBe(before);
  });

  it('Undo/Redo: die restaurierte Geometrie ergibt exakt die Ausgangssignatur', () => {
    const initial = nodeLayoutSignature(nodeSet([makeNode('a', 0, 0), makeNode('b', 100, 100)]));
    const moved = nodeLayoutSignature(nodeSet([makeNode('a', 42, 17), makeNode('b', 100, 100)]));
    const undone = nodeLayoutSignature(nodeSet([makeNode('a', 0, 0), makeNode('b', 100, 100)]));
    expect(moved).not.toBe(initial);
    expect(undone).toBe(initial);
  });

  it('positionAbsolute schlägt position, wenn vorhanden (React-Flow-Messung)', () => {
    const a = { ...makeNode('a', 0, 0), positionAbsolute: { x: 5, y: 7 } };
    const plain = makeNode('a', 0, 0);
    expect(nodeLayoutSignature([a])).not.toBe(nodeLayoutSignature([plain]));
  });

  it('Änderungen an gemessenen Handle-Rechtecken invalidieren das Routing', () => {
    const withHandleAt = (y: number) => ({
      ...makeNode('a', 0, 0),
      internals: {
        handleBounds: {
          source: [{ id: 'port', x: -15, y, width: 10, height: 10, position: Position.Left }],
        },
      },
    });

    const at15 = nodeLayoutSignature([withHandleAt(15)]);
    const at45 = nodeLayoutSignature([withHandleAt(45)]);

    expect(at45).not.toBe(at15);
  });

  it('Knotentypen invalidieren Backbone-Hop-Prioritäten', () => {
    const battery = { ...makeNode('a', 0, 0), type: 'battery' };
    const consumer = { ...makeNode('a', 0, 0), type: 'consumer' };

    expect(nodeLayoutSignature([consumer])).not.toBe(nodeLayoutSignature([battery]));
  });

  it('Connect/Delete/Topologie: jede Kantensignatur-Änderung ist sichtbar', () => {
    const base = edgeTopologySignature([makeEdge('e1', 'a', 'b')]);
    // Connect: neue Kante
    const connected = edgeTopologySignature([makeEdge('e1', 'a', 'b'), makeEdge('e2', 'b', 'c')]);
    // Delete: Kante weg
    const deleted = edgeTopologySignature([]);
    // Re-Connect: Ziel getauscht
    const retargeted = edgeTopologySignature([makeEdge('e1', 'a', 'c')]);
    expect(connected).not.toBe(base);
    expect(deleted).not.toBe(base);
    expect(retargeted).not.toBe(base);
  });

  it('Handles fließen in die Kantensignatur ein', () => {
    const plain = edgeTopologySignature([
      { id: 'e1', source: 'a', target: 'b', sourceHandle: null, targetHandle: null },
    ]);
    const handled = edgeTopologySignature([makeEdge('e1', 'a', 'b')]);
    const withHandle = edgeTopologySignature([
      { id: 'e1', source: 'a', target: 'b', sourceHandle: 'plus', targetHandle: 'plus' },
    ]);
    expect(plain).not.toBe(withHandle);
    expect(handled).not.toBe(withHandle);
  });

  it('vollständige fixierte Wegpunktkoordinaten invalidieren den Routing-Hash', () => {
    const base = {
      ...makeEdge('e1', 'a', 'b'),
      data: {
        locked: true,
        intent: 'locked',
        lockedWaypoints: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ],
      },
    };
    const movedSnapshot = {
      ...base,
      data: {
        ...base.data,
        lockedWaypoints: [
          { x: 0, y: 0 },
          { x: 100, y: 10 },
        ],
      },
    };
    expect(edgeTopologySignature([movedSnapshot])).not.toBe(edgeTopologySignature([base]));
  });

  it('Hop-Prioritätsmerkmale invalidieren die Kantensignatur', () => {
    const base = {
      ...makeEdge('e1', 'a', 'b'),
      data: { edgeDomain: 'AC_230V', crossSection: 2.5, locked: false },
    };
    const changedDomain = { ...base, data: { ...base.data, edgeDomain: 'DC_12V' } };
    const changedSection = { ...base, data: { ...base.data, crossSection: 35 } };
    const locked = { ...base, data: { ...base.data, locked: true } };
    const signature = edgeTopologySignature([base]);

    expect(edgeTopologySignature([changedDomain])).not.toBe(signature);
    expect(edgeTopologySignature([changedSection])).not.toBe(signature);
    expect(edgeTopologySignature([locked])).not.toBe(signature);
  });
});

describe('Gedrosseltes Live-Re-Routing (R-9)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('führt Bursts zu genau einem trailing Run aus und läuft sofort bei Abstand', () => {
    const runs: number[] = [];
    const runner = createThrottledRunner(() => runs.push(Date.now()), ROUTE_THROTTLE_MS);

    // Erster Aufruf: sofort (leading).
    runner.schedule();
    expect(runs).toHaveLength(1);

    // Burst innerhalb des Fensters: kein weiterer Run ...
    vi.advanceTimersByTime(10);
    runner.schedule();
    vi.advanceTimersByTime(10);
    runner.schedule();
    expect(runs).toHaveLength(1);

    // ... aber genau einer nach Ablauf des Fensters (trailing).
    vi.advanceTimersByTime(ROUTE_THROTTLE_MS);
    expect(runs).toHaveLength(2);

    // Nach dem Fenster (und außerhalb des trailing-Runs): der nächste
    // Aufruf ist wieder sofort.
    vi.advanceTimersByTime(ROUTE_THROTTLE_MS);
    runner.schedule();
    expect(runs).toHaveLength(3);
  });

  it('cancel verwirft den ausstehenden trailing Run', () => {
    const runs: number[] = [];
    const runner = createThrottledRunner(() => runs.push(Date.now()), ROUTE_THROTTLE_MS);
    runner.schedule();
    runner.schedule(); // trailing geplant
    runner.cancel();
    vi.advanceTimersByTime(ROUTE_THROTTLE_MS * 2);
    expect(runs).toHaveLength(1);
  });
});

describe('Final-Validation-Publikation (AUDIT F-07)', () => {
  it('publiziert den Report des letzten Routinglaufs und clearCableRoutes löscht ihn', () => {
    clearCableRoutes();
    expect(getCableRouteFinalValidation()).toBeUndefined();

    const routed: RoutedEdge[] = [
      {
        id: 'e1',
        source: 'a',
        target: 'b',
        waypoints: [
          { x: 0, y: 70 },
          { x: 300, y: 70 },
        ],
      },
    ];
    const rects: NodeRect[] = [
      { id: 'a', x: 0, y: 0, width: 100, height: 100 },
      { id: 'b', x: 200, y: 0, width: 100, height: 100 },
      { id: 'obstacle', x: 140, y: 0, width: 100, height: 100 },
    ];
    const report = validateFinalRouting(routed, rects);
    expect(report.status).toBe('INVALID');

    publishCableRouteFinalValidation(report);
    expect(getCableRouteFinalValidation()).toMatchObject({
      status: 'INVALID',
      edgeCount: 1,
      counts: { edgeNodeCollisions: 1, edgeEdgeOverlaps: 0, clearanceViolations: 0 },
    });

    clearCableRoutes();
    expect(getCableRouteFinalValidation()).toBeUndefined();
  });

  it('publiziert auch ein VALID-Ergebnis, damit der grüne Status sichtbar ist', () => {
    clearCableRoutes();
    const routed: RoutedEdge[] = [
      {
        id: 'e1',
        source: 'a',
        target: 'b',
        waypoints: [
          { x: 0, y: 70 },
          { x: 300, y: 70 },
        ],
      },
    ];
    const rects: NodeRect[] = [
      { id: 'a', x: 0, y: 0, width: 100, height: 100 },
      { id: 'b', x: 200, y: 0, width: 100, height: 100 },
    ];
    const report = validateFinalRouting(routed, rects);
    expect(report.status).toBe('VALID');
    publishCableRouteFinalValidation(report);
    expect(getCableRouteFinalValidation()?.status).toBe('VALID');
    clearCableRoutes();
  });

  it('computeCableRouteFinalValidation bildet aus den UI-Waypoints denselben I1-Report', () => {
    const nodes = [
      makeNode('a', 0, 0, 100, 100),
      makeNode('b', 200, 0, 100, 100),
      makeNode('obstacle', 140, 0, 100, 100),
    ] as unknown as RoutableNode[];
    const edges = [
      {
        id: 'e1',
        source: 'a',
        target: 'b',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {},
      },
    ] as unknown as RouteEdgeRef[];
    const routes = new Map<string, PathResult>([
      [
        'e1',
        {
          path: 'M 100 30 L 200 30',
          waypoints: [
            { x: 100, y: 30 },
            { x: 200, y: 30 },
          ],
          labelX: 150,
          labelY: 75,
          offsetX: 0,
          offsetY: 0,
          length: 300,
          bends: 0,
          crossings: 0,
          usedSearch: 'catalog',
        },
      ],
    ]);
    const report = computeCableRouteFinalValidation(nodes, edges, routes);
    expect(report.status).toBe('INVALID');
    expect(report.counts).toEqual({
      edgeNodeCollisions: 1,
      edgeEdgeOverlaps: 0,
      clearanceViolations: 0,
      sanityViolations: 0,
    });
  });

  /**
   * Statische Regression: Ein Rahmen, der irrtümlich als Bauteil in
   * `validateFinalRouting` oder `routeAllCables` landet, kann die Ausgabe
   * ändern. Dieser Unit-Test belegt die Filterwirkung; er belegt NICHT, dass
   * der Rahmen die gemeldete Browser-Oszillation verursacht hat.
   */
  describe('Darstellungs-Knoten sind kein Routing-Input', () => {
    // Entspricht `withBackboneGroup`: deklarierte width/height und style
    // stehen bereits vor der DOM-Messung. Eine tatsächliche Messung darf
    // abweichen; der Diagnose-Snapshot sieht sie, die Route-Signatur nicht.
    const frameAt = (measured: boolean, width = 844, height = 392) => ({
      id: '__planner-backbone-group',
      type: 'backboneGroup',
      position: { x: -44, y: -56 },
      width: 844,
      height: 392,
      style: { width: 844, height: 392 },
      ...(measured ? { measured: { width, height } } : {}),
      data: { label: 'Hauptstromkreis', presentationOnly: true },
    });

    /** Zwei Bauteile mit einer Leitung dazwischen — und einem Rahmen darum. */
    const plan = () => ({
      nodes: [
        makeNode('a', 100, 100, 120, 80),
        makeNode('b', 600, 100, 120, 80),
      ] as unknown as RoutableNode[],
      edges: [
        { id: 'e1', source: 'a', target: 'b', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
      ] as unknown as RouteEdgeRef[],
      routes: new Map<string, PathResult>([
        [
          'e1',
          {
            path: 'M 220 124 L 600 124',
            waypoints: [
              { x: 220, y: 124 },
              { x: 600, y: 124 },
            ],
            labelX: 410,
            labelY: 145,
            offsetX: 0,
            offsetY: 0,
            length: 380,
            bends: 0,
            crossings: 0,
            usedSearch: 'catalog',
          },
        ],
      ]),
    });

    it('zählt den Rahmen nicht als Bauteil (I1 bleibt 0)', () => {
      const { nodes, edges, routes } = plan();
      const withoutFrame = computeCableRouteFinalValidation(nodes, edges, routes);
      const withFrame = computeCableRouteFinalValidation(
        [...nodes, frameAt(true) as unknown as RoutableNode],
        edges,
        routes
      );

      expect(withoutFrame.status).toBe('VALID');
      // Vorher: der Rahmen umschließt beide Enden, die Leitung schneidet
      // seinen Rand ⇒ I1 ≥ 1, obwohl kein Kabel durch ein Bauteil läuft.
      expect(withFrame.counts).toEqual(withoutFrame.counts);
      expect(withFrame.status).toBe('VALID');
    });

    it('Kontrollprobe: derselbe Kasten als Bauteil ist eine echte Verletzung', () => {
      const { nodes, edges, routes } = plan();
      const asComponent = {
        ...frameAt(true),
        type: 'conduit',
        data: { label: 'Leerrohr' },
      } as unknown as RoutableNode;

      const report = computeCableRouteFinalValidation([...nodes, asComponent], edges, routes);

      expect(report.status).toBe('INVALID');
      expect(totalViolations(report.counts)).toBeGreaterThan(0);
    });

    it('eine Messabweichung des Rahmens wird beobachtbar, löst aber kein Routing aus', () => {
      const { nodes } = plan();
      const measured = [...nodes, frameAt(true, 900, 420) as unknown as RoutableNode];
      const unmeasured = [...nodes, frameAt(false) as unknown as RoutableNode];

      // Kontrollprobe: ohne Filter würde eine von den deklarierten Maßen
      // abweichende DOM-Messung die Geometrie-Signatur ändern.
      expect(nodeLayoutSignature(measured)).not.toBe(nodeLayoutSignature(unmeasured));

      const signature = (input: RoutableNode[]) => nodeLayoutSignature(collectRoutableNodes(input).routable);
      expect(signature(measured)).toBe(signature(unmeasured));
      expect(signature(measured)).toBe(nodeLayoutSignature(nodes as unknown as RoutableNode[]));
    });
  });

  // ROUTE-BUG-23: Der Report zählt separat, wie viele finale Leitungen die
  // normale Bauteil-Reserve unterschreiten. Das ist nicht automatisch eine
  // I3-Verletzung; der verbindliche Mindestabstand bleibt ein eigenes Gate.
  it('computeCableRouteFinalValidation zählt tightMarginUsed-Leitungen', () => {
    const nodes = [
      makeNode('a', 0, 0, 100, 100),
      makeNode('b', 400, 0, 100, 100),
    ] as unknown as RoutableNode[];
    const edges = [
      { id: 'e1', source: 'a', target: 'b', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
      { id: 'e2', source: 'a', target: 'b', sourceHandle: 'minus', targetHandle: 'minus', data: {} },
    ] as unknown as RouteEdgeRef[];
    const route = (tight?: boolean): PathResult => ({
      path: 'M 100 50 L 400 50',
      waypoints: [
        { x: 100, y: 50 },
        { x: 400, y: 50 },
      ],
      labelX: 250,
      labelY: 55,
      offsetX: 0,
      offsetY: 0,
      length: 300,
      bends: 0,
      crossings: 0,
      usedSearch: 'astar',
      ...(tight ? { tightMarginUsed: true } : {}),
    });
    const report = computeCableRouteFinalValidation(
      nodes,
      edges,
      new Map<string, PathResult>([
        ['e1', route()],
        ['e2', route(true)],
      ])
    );
    expect(report.tightMarginRoutes).toBe(1);
  });
});

describe('cableRouteStore-Publikation (R-9)', () => {
  it('publish ersetzt den Bestand vollständig — gelöschte Kanten verschwinden', () => {
    clearCableRoutes();
    publishCableRoutes(
      new Map([
        [
          'e1',
          {
            path: 'M 0 0',
            waypoints: [],
            labelX: 0,
            labelY: 0,
            offsetX: 0,
            offsetY: 0,
            length: 0,
            bends: 0,
            crossings: 0,
            usedSearch: 'catalog',
          },
        ],
      ])
    );
    expect(getCableRoute('e1')).toBeDefined();
    publishCableRoutes(new Map());
    expect(getCableRoute('e1')).toBeUndefined();
    clearCableRoutes();
  });

  it('requestCableRouteOptimization meldet bei null Kanten kein „Kabelführung verbessert.“', () => {
    clearCableRoutes();
    const feedbackSpy = vi.fn();
    window.addEventListener('planner-action-feedback', feedbackSpy);
    try {
      render(
        React.createElement(ReactFlowProvider, {
          initialNodes: [],
          initialEdges: [],
          children: React.createElement(CableRouteSync),
        })
      );
      requestCableRouteOptimization();
      expect(feedbackSpy).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('planner-action-feedback', feedbackSpy);
      cleanup();
      clearCableRoutes();
    }
  });
});

type TestInternalNode = {
  id: string;
  type: string;
  position: { x: number; y: number };
  measured: { width: number; height: number };
  data: Record<string, unknown>;
  internals: {
    positionAbsolute: { x: number; y: number };
    handleBounds: {
      source?: { id: string; x: number; y: number; width: number; height: number; position: Position }[];
      target?: { id: string; x: number; y: number; width: number; height: number; position: Position }[];
    };
  };
};

const makeInternalNode = (id: string, x: number, y: number): TestInternalNode => ({
  id,
  type: 'battery',
  position: { x, y },
  measured: { width: 192, height: 120 },
  data: {},
  internals: {
    positionAbsolute: { x, y },
    handleBounds: {
      source: [{ id: 'plus', x: 192, y: 24, width: 10, height: 10, position: Position.Right }],
      target: [{ id: 'minus', x: 0, y: 24, width: 10, height: 10, position: Position.Left }],
    },
  },
});

describe('createCableRouteSignatureSelector Memoisierung', () => {
  const debugGlobal = globalThis as Record<string, unknown>;

  afterEach(() => {
    delete debugGlobal[ROUTING_DEBUG_GLOBAL];
    vi.restoreAllMocks();
  });

  it('verwendet den Cache bei unveränderten Graph-Referenzen (Pan/Zoom) ohne JSON.stringify', () => {
    const selector = createCableRouteSignatureSelector();
    const nodeA = makeInternalNode('a', 0, 0);
    const nodeB = makeInternalNode('b', 300, 0);
    const nodeLookup = new Map<string, TestInternalNode>([
      ['a', nodeA],
      ['b', nodeB],
    ]);
    const edges = [makeEdge('e1', 'a', 'b')];
    const state: CableRouteSignatureSelectorState = { nodeLookup, edges };

    const first = selector(state);
    expect(first.diagnosticGeometry).toBe('');

    const stringifySpy = vi.spyOn(JSON, 'stringify');
    for (let frame = 0; frame < 60; frame += 1) {
      // Simuliert Viewport-Updates: neues Store-Objekt mit denselben Graph-Referenzen.
      const next = selector({ nodeLookup, edges });
      expect(next).toBe(first);
    }
    expect(stringifySpy).not.toHaveBeenCalled();
  });

  it('invalidiert bei in-place-Ersetzung eines Eintrags in nodeLookup', () => {
    const selector = createCableRouteSignatureSelector();
    const nodeLookup = new Map<string, TestInternalNode>([
      ['a', makeInternalNode('a', 0, 0)],
      ['b', makeInternalNode('b', 300, 0)],
    ]);
    const edges = [makeEdge('e1', 'a', 'b')];

    const before = selector({ nodeLookup, edges });
    nodeLookup.set('a', makeInternalNode('a', 80, 40));
    const after = selector({ nodeLookup, edges });

    expect(after).not.toBe(before);
    expect(after.routing).not.toBe(before.routing);
  });

  it('invalidiert bei in-place-Größenänderung von nodeLookup (Add/Delete)', () => {
    const selector = createCableRouteSignatureSelector();
    const nodeLookup = new Map<string, TestInternalNode>([
      ['a', makeInternalNode('a', 0, 0)],
      ['b', makeInternalNode('b', 300, 0)],
    ]);
    const edges = [makeEdge('e1', 'a', 'b')];

    const before = selector({ nodeLookup, edges });
    nodeLookup.set('c', makeInternalNode('c', 600, 0));
    const added = selector({ nodeLookup, edges });
    expect(added.routing).not.toBe(before.routing);

    nodeLookup.delete('c');
    const removed = selector({ nodeLookup, edges });
    expect(removed.routing).toBe(before.routing);
  });

  it('invalidiert bei in-place-Update von internals.positionAbsolute', () => {
    const selector = createCableRouteSignatureSelector();
    const nodeA = makeInternalNode('a', 0, 0);
    const nodeLookup = new Map<string, TestInternalNode>([['a', nodeA]]);
    const edges: Edge[] = [];

    const before = selector({ nodeLookup, edges });
    nodeA.internals.positionAbsolute = { x: 45, y: 90 };
    const after = selector({ nodeLookup, edges });

    expect(after).not.toBe(before);
    expect(after.routing).not.toBe(before.routing);
  });

  it('invalidiert bei in-place-Update von internals.handleBounds', () => {
    const selector = createCableRouteSignatureSelector();
    const nodeA = makeInternalNode('a', 0, 0);
    const nodeLookup = new Map<string, TestInternalNode>([['a', nodeA]]);
    const edges: Edge[] = [];

    const before = selector({ nodeLookup, edges });
    nodeA.internals.handleBounds = {
      ...nodeA.internals.handleBounds,
      source: [{ id: 'plus', x: 192, y: 64, width: 10, height: 10, position: Position.Right }],
    };
    const after = selector({ nodeLookup, edges });

    expect(after).not.toBe(before);
    expect(after.routing).not.toBe(before.routing);
  });

  it('invalidiert bei in-place-Update von node.measured', () => {
    const selector = createCableRouteSignatureSelector();
    const nodeA = makeInternalNode('a', 0, 0);
    const nodeLookup = new Map<string, TestInternalNode>([['a', nodeA]]);
    const edges: Edge[] = [];

    const before = selector({ nodeLookup, edges });
    nodeA.measured = { width: 260, height: 150 };
    const after = selector({ nodeLookup, edges });

    expect(after).not.toBe(before);
    expect(after.routing).not.toBe(before.routing);
  });

  it('invalidiert bei Änderung der edges-Referenz', () => {
    const selector = createCableRouteSignatureSelector();
    const nodeLookup = new Map<string, TestInternalNode>([
      ['a', makeInternalNode('a', 0, 0)],
      ['b', makeInternalNode('b', 300, 0)],
    ]);
    const edgesBefore = [makeEdge('e1', 'a', 'b')];
    const edgesAfter = [makeEdge('e1', 'a', 'b'), makeEdge('e2', 'b', 'a')];

    const before = selector({ nodeLookup, edges: edgesBefore });
    const after = selector({ nodeLookup, edges: edgesAfter });

    expect(after).not.toBe(before);
    expect(after.routing).not.toBe(before.routing);
  });

  it('invalidiert sofort beim Umschalten von globalThis.__PLANNER_ROUTING_DEBUG__', () => {
    const selector = createCableRouteSignatureSelector();
    const nodeLookup = new Map<string, TestInternalNode>([['a', makeInternalNode('a', 0, 0)]]);
    const edges: Edge[] = [];

    const debugOff = selector({ nodeLookup, edges });
    expect(debugOff.diagnosticGeometry).toBe('');

    debugGlobal[ROUTING_DEBUG_GLOBAL] = true;
    const debugOn = selector({ nodeLookup, edges });
    expect(debugOn).not.toBe(debugOff);
    expect(debugOn.routing).toBe(debugOff.routing);
    expect(debugOn.diagnosticGeometry.length).toBeGreaterThan(0);

    debugGlobal[ROUTING_DEBUG_GLOBAL] = false;
    const debugOffAgain = selector({ nodeLookup, edges });
    expect(debugOffAgain).not.toBe(debugOn);
    expect(debugOffAgain.diagnosticGeometry).toBe('');
  });

  it('trennt Caches zwischen unabhängigen Selektor-Instanzen', () => {
    const firstSelector = createCableRouteSignatureSelector();
    const secondSelector = createCableRouteSignatureSelector();
    const nodeLookup = new Map<string, TestInternalNode>([['a', makeInternalNode('a', 0, 0)]]);
    const edges: Edge[] = [];

    const a = firstSelector({ nodeLookup, edges });
    const b = secondSelector({ nodeLookup, edges });

    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });

  it('CableRouteSync führt bei reinen Viewport-Transform-Updates kein JSON.stringify aus', () => {
    clearCableRoutes();
    let capturedStore: ReturnType<typeof useStoreApi> | null = null;
    function StoreProbe() {
      capturedStore = useStoreApi();
      return null;
    }

    try {
      render(
        React.createElement(ReactFlowProvider, {
          initialNodes: [makeNode('a', 0, 0), makeNode('b', 300, 0)],
          initialEdges: [makeEdge('e1', 'a', 'b')],
          children: React.createElement(
            React.Fragment,
            null,
            React.createElement(StoreProbe),
            React.createElement(CableRouteSync)
          ),
        })
      );

      expect(capturedStore).not.toBeNull();
      const stringifySpy = vi.spyOn(JSON, 'stringify');
      for (let frame = 1; frame <= 10; frame += 1) {
        capturedStore!.setState({ transform: [frame * 12, frame * -8, 1 + frame * 0.05] });
      }
      expect(stringifySpy).not.toHaveBeenCalled();
    } finally {
      cleanup();
      clearCableRoutes();
    }
  });
});

describe('getSettledCableRouteLengths / useSettledCableRouteLengths', () => {
  afterEach(() => {
    cleanup();
    clearCableRoutes();
  });

  const makeRoute = (length: number): PathResult => ({
    path: `M 0 0 L ${length} 0`,
    labelX: length / 2,
    labelY: 0,
    offsetX: 0,
    offsetY: 0,
    waypoints: [
      { x: 0, y: 0 },
      { x: length, y: 0 },
    ],
    length,
    bends: 0,
    crossings: 0,
    usedSearch: 'catalog',
    fallbackHitsObstacles: false,
    tightMarginUsed: false,
    locked: false,
  });

  it('filtert positive endliche Längen und benachrichtigt nur bei tatsächlicher Änderung', () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useSettledCableRouteLengths();
    });

    expect(result.current.size).toBe(0);
    const initialRenders = renders;

    act(() => {
      publishCableRoutes(
        new Map<string, PathResult>([
          ['e1', makeRoute(450)],
          ['e-zero', makeRoute(0)],
          ['e-neg', makeRoute(-20)],
          ['e-nan', makeRoute(Number.NaN)],
        ])
      );
    });

    expect(result.current.size).toBe(1);
    expect(result.current.get('e1')).toBe(450);
    expect(getSettledCableRouteLengths().get('e1')).toBe(450);
    expect(renders).toBe(initialRenders + 1);

    // Identische Längen lösen keinen erneuten Render aus
    const snapshotBefore = result.current;
    act(() => {
      publishCableRoutes(new Map<string, PathResult>([['e1', makeRoute(450)]]));
    });
    expect(renders).toBe(initialRenders + 1);
    expect(result.current).toBe(snapshotBefore);
  });

  it('unterdrückt Updates während eines aktiven Drags und liefert nach Drag-Ende den Endstand', () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useSettledCableRouteLengths();
    });

    act(() => {
      publishCableRoutes(new Map<string, PathResult>([['e1', makeRoute(150)]]));
    });
    expect(result.current.get('e1')).toBe(150);
    const rendersBeforeDrag = renders;

    act(() => {
      setCableRouteDragActive(true);
      publishCableRoutes(new Map<string, PathResult>([['e1', makeRoute(300)]]));
      publishCableRoutes(new Map<string, PathResult>([['e1', makeRoute(450)]]));
    });
    expect(renders).toBe(rendersBeforeDrag);
    expect(result.current.get('e1')).toBe(150);

    act(() => {
      setCableRouteDragActive(false);
    });
    expect(renders).toBe(rendersBeforeDrag + 1);
    expect(result.current.get('e1')).toBe(450);
  });
});
