/**
 * Additional tests for usePlannerStore covering unique functions
 * that are NOT covered by store/usePlannerStore.test.ts:
 *   - onLayout
 *   - handleChangeLength / handleChangeFuseSize
 *   - setWaterNodes / setWaterEdges (array + function updater)
 *   - onWaterNodesChange / onWaterEdgesChange
 *   - setWaterWarning
 *   - getDerivedSystemState (direct export, smoke tests)
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from '@testing-library/react';
import { usePlannerStore, getDerivedSystemState } from './usePlannerStore';
import { TEMPLATE_MINIMALIST } from '../components/planner/templates';
import * as layoutUtils from '../components/planner/utils/layout';
import { applyAdvancedLayout } from '../lib/planner/routingV2Adapter';
import type { LayoutV2Outcome } from './slices/types';
import type { Node, Edge } from '@xyflow/react';
import { resetViewportIntentForTests } from '../lib/planner/viewportIntent';
import { type CableEdgeData } from '../components/edges/CableEdge';

vi.mock('../components/planner/utils/layout', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/planner/utils/layout')>();
  return {
    ...actual,
    getLayoutedElements: vi.fn((nodes: Node[], edges: Edge<CableEdgeData>[]) => ({
      nodes: nodes.map((n: Node) => ({ ...n, position: { x: n.position.x + 10, y: n.position.y + 20 } })),
      edges,
    })),
  };
});

// AUDIT ROUTE-003 / ADR 0018: Der ELK/Dagre-Adapter wird für die
// Store-Verträge gemockt — eigene Läufe des echten ELK stehen in
// lib/planner/routingV2Adapter.test.ts.
vi.mock('../lib/planner/routingV2Adapter', () => ({
  applyAdvancedLayout: vi.fn(),
}));

describe('usePlannerStore - extended coverage', () => {
  let originalRandomUUID: typeof crypto.randomUUID;
  let idCounter: number;

  beforeEach(() => {
    // Modulzustand der Ansichts-Zuständigkeit: ein früher angeforderter Frame darf nicht in den nächsten Test hineinwirken.
    resetViewportIntentForTests();
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: TEMPLATE_MINIMALIST.nodes,
      edges: TEMPLATE_MINIMALIST.edges,
      waterNodes: [],
      waterEdges: [],
      season: 'summer',
      waterWarning: null,
      firstTappedHandle: null,
      selectedNodes: [],
      selectedEdges: [],
    });

    // AUDIT T1 (unbound-method): die Referenz wird zum Zurückspielen
    // gespeichert — gebunden, damit `this` nicht versehentlich abweicht.
    originalRandomUUID = crypto.randomUUID.bind(crypto);
    idCounter = 0;
    crypto.randomUUID = vi.fn(() => `uuid-${idCounter++}`) as typeof crypto.randomUUID;

    vi.clearAllMocks();
  });

  afterEach(() => {
    crypto.randomUUID = originalRandomUUID;
    vi.restoreAllMocks();
  });

  describe('onLayout', () => {
    it('should call getLayoutedElements with current nodes/edges and update positions', () => {
      const node: Node = { id: 'n1', type: 'battery', position: { x: 0, y: 0 }, data: {} };
      usePlannerStore.setState({ nodes: [node], edges: [] });

      act(() => {
        usePlannerStore.getState().onLayout();
      });

      expect(layoutUtils.getLayoutedElements).toHaveBeenCalled();
      const args = vi.mocked(layoutUtils.getLayoutedElements).mock.calls[0]!;
      expect(Array.isArray(args[0])).toBe(true);
      expect(Array.isArray(args[1])).toBe(true);
      expect(usePlannerStore.getState().nodes[0]!.position).toEqual({ x: 10, y: 20 });
    });

    it('layouts water nodes when viewMode is water', () => {
      const node: Node = { id: 'w1', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: {} };
      usePlannerStore.setState({
        viewMode: 'water',
        waterNodes: [node],
        waterEdges: [],
        nodes: [],
        edges: [],
      });

      act(() => {
        usePlannerStore.getState().onLayout();
      });

      expect(layoutUtils.getLayoutedElements).toHaveBeenCalled();
      const args = vi.mocked(layoutUtils.getLayoutedElements).mock.calls[0]!;
      expect(args[0]).toEqual([node]);
      expect(usePlannerStore.getState().waterNodes[0]!.position).toEqual({ x: 10, y: 20 });
      expect(usePlannerStore.getState().nodes).toEqual([]);
    });

    it('should dispatch planner-fit-view via requestAnimationFrame', () => {
      const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        cb(0);
        return 0;
      });
      const dispatchSpy = vi.spyOn(window, 'dispatchEvent');

      act(() => {
        usePlannerStore.getState().onLayout();
      });

      expect(raf).toHaveBeenCalled();
      const fitEvents = dispatchSpy.mock.calls.map((c) => c[0]).filter((e) => e.type === 'planner-fit-view');
      expect(fitEvents.length).toBeGreaterThanOrEqual(1);

      raf.mockRestore();
      dispatchSpy.mockRestore();
    });
  });

  /**
   * AUDIT ROUTE-003 / ADR 0018: onLayoutV2 ist der verdrahtete ELK-Produktivpfad.
   * Vertrag: letzte Anfrage gewinnt (veraltete Läufe schreiben nie),
   * Engine-Transparenz im Ergebnis, Wasser-Modus schreibt waterNodes,
   * leerer Plan und Doppelfehler sind ehrliche Verweigerungen.
   */
  describe('onLayoutV2', () => {
    const shift10 = (nodes: readonly Node[], edges: readonly Edge[]) => ({
      nodes: nodes.map((n) => ({ ...n, position: { x: n.position.x + 10, y: n.position.y + 20 } })),
      edges: [...edges],
      engine: 'elk' as const,
    });

    beforeEach(() => {
      vi.mocked(applyAdvancedLayout).mockImplementation((nodes, edges) =>
        Promise.resolve(shift10(nodes as Node[], edges as Edge[]))
      );
      usePlannerStore.setState({ viewMode: 'electric' });
    });

    it('applies ELK positions with history and reports the engine', async () => {
      const node: Node = { id: 'n1', type: 'battery', position: { x: 0, y: 0 }, data: {} };
      usePlannerStore.setState({ nodes: [node], edges: [] });

      let outcome: LayoutV2Outcome | undefined;
      await act(async () => {
        outcome = await usePlannerStore.getState().onLayoutV2();
      });

      expect(outcome).toEqual({ applied: true, engine: 'elk' });
      const state = usePlannerStore.getState();
      expect(state.nodes[0]!.position).toEqual({ x: 10, y: 20 });
      expect(state.isLayoutPending).toBe(false);
      expect(state.canUndo).toBe(true);
    });

    it('reports the Dagre fallback instead of silently claiming ELK', async () => {
      const node: Node = { id: 'n1', type: 'battery', position: { x: 0, y: 0 }, data: {} };
      usePlannerStore.setState({ nodes: [node], edges: [] });
      vi.mocked(applyAdvancedLayout).mockImplementation((nodes, edges) =>
        Promise.resolve({ ...shift10(nodes as Node[], edges as Edge[]), engine: 'dagre' as const })
      );

      let outcome: LayoutV2Outcome | undefined;
      await act(async () => {
        outcome = await usePlannerStore.getState().onLayoutV2();
      });

      expect(outcome).toEqual({ applied: true, engine: 'dagre' });
    });

    it('layouts water nodes when viewMode is water', async () => {
      const waterNode: Node = {
        id: 'w1',
        type: 'freshWaterTank',
        position: { x: 0, y: 0 },
        data: {},
      };
      usePlannerStore.setState({
        viewMode: 'water',
        waterNodes: [waterNode],
        waterEdges: [],
        nodes: [],
        edges: [],
      });

      let outcome: LayoutV2Outcome | undefined;
      await act(async () => {
        outcome = await usePlannerStore.getState().onLayoutV2();
      });

      expect(outcome).toEqual({ applied: true, engine: 'elk' });
      expect(usePlannerStore.getState().waterNodes[0]!.position).toEqual({ x: 10, y: 20 });
      expect(usePlannerStore.getState().nodes).toEqual([]);
    });

    it('refuses an empty plan without calling the adapter', async () => {
      usePlannerStore.setState({ nodes: [], edges: [] });
      vi.mocked(applyAdvancedLayout).mockClear();

      let outcome: LayoutV2Outcome | undefined;
      await act(async () => {
        outcome = await usePlannerStore.getState().onLayoutV2();
      });

      expect(outcome).toEqual({ applied: false, reason: 'empty' });
      expect(applyAdvancedLayout).not.toHaveBeenCalled();
    });

    it('letzte Anfrage gewinnt: ein veralteter Lauf schreibt nie (P-6, ADR 0018)', async () => {
      const node: Node = { id: 'n1', type: 'battery', position: { x: 0, y: 0 }, data: {} };
      usePlannerStore.setState({ nodes: [node], edges: [] });

      // Lauf 1 bleibt offen, Lauf 2 gewinnt sofort mit +10/+20.
      let resolveFirst!: (value: ReturnType<typeof shift10>) => void;
      vi.mocked(applyAdvancedLayout)
        .mockImplementationOnce(
          (_nodes, _edges) =>
            new Promise((resolve) => {
              resolveFirst = resolve;
            })
        )
        .mockImplementation((nodes, edges) => Promise.resolve(shift10(nodes as Node[], edges as Edge[])));

      const firstPromise = usePlannerStore.getState().onLayoutV2();
      let second: LayoutV2Outcome | undefined;
      await act(async () => {
        second = await usePlannerStore.getState().onLayoutV2();
      });
      expect(second).toEqual({ applied: true, engine: 'elk' });
      expect(usePlannerStore.getState().nodes[0]!.position).toEqual({ x: 10, y: 20 });

      // Der veraltete Lauf kehrt jetzt zurück — mit abweichendem Ergebnis,
      // damit ein unerlaubter Schreibzugriff sichtbar würde.
      let first: LayoutV2Outcome | undefined;
      await act(async () => {
        resolveFirst({
          nodes: [{ id: 'n1', type: 'battery', position: { x: 100, y: 200 }, data: {} }],
          edges: [],
          engine: 'elk',
        });
        first = await firstPromise;
      });

      expect(first).toEqual({ applied: false, reason: 'stale' });
      // Positionen unverändert — der jüngere Lauf bleibt die Wahrheit.
      expect(usePlannerStore.getState().nodes[0]!.position).toEqual({ x: 10, y: 20 });
      expect(usePlannerStore.getState().isLayoutPending).toBe(false);
    });

    it('reports error when both engines fail and releases the pending state', async () => {
      const node: Node = { id: 'n1', type: 'battery', position: { x: 0, y: 0 }, data: {} };
      usePlannerStore.setState({ nodes: [node], edges: [] });
      vi.mocked(applyAdvancedLayout).mockRejectedValueOnce(new Error('beide Engines unten'));

      let outcome: LayoutV2Outcome | undefined;
      await act(async () => {
        outcome = await usePlannerStore.getState().onLayoutV2();
      });

      expect(outcome).toEqual({ applied: false, reason: 'error' });
      expect(usePlannerStore.getState().isLayoutPending).toBe(false);
      expect(usePlannerStore.getState().nodes[0]!.position).toEqual({ x: 0, y: 0 });
    });
  });

  describe('handleChangeLength', () => {
    it('should update the length field on the matching edge and preserve other data', () => {
      const edge: Edge<CableEdgeData> = {
        id: 'e1',
        source: 'a',
        target: 'b',
        data: { length: 3, crossSection: 2.5 },
      };
      usePlannerStore.setState({ edges: [edge] });

      usePlannerStore.getState().handleChangeLength('e1', 7.5);

      const updated = usePlannerStore.getState().edges[0];
      if (!updated) throw new Error('Kante e1 fehlt nach Update');
      expect(updated.id).toBe('e1');
      expect(updated.data?.length).toBe(7.5);
      expect(updated.data?.crossSection).toBe(2.5);
    });

    it('nimmt einer Planungsannahme den Annahme-Status (dreißigste Fassung)', () => {
      // AutoWire legt seine Längen als Annahme an (`lengthIsAssumption: true`).
      // Sobald der Nutzer einen Wert einträgt, ist es sein Messwert — bliebe die
      // Kennzeichnung stehen, stünde seine eigene Zahl als „Planungsannahme" da.
      const edge: Edge<CableEdgeData> = {
        id: 'e-annahme',
        source: 'a',
        target: 'b',
        data: { length: 3, lengthIsAssumption: true, crossSection: 2.5 },
      };
      usePlannerStore.setState({ edges: [edge] });

      usePlannerStore.getState().handleChangeLength('e-annahme', 2);

      const updated = usePlannerStore.getState().edges[0];
      if (!updated) throw new Error('Kante fehlt nach Update');
      expect(updated.data?.length).toBe(2);
      expect(updated.data?.lengthIsAssumption).toBe(false);
      expect(updated.data?.crossSection, 'andere Felder bleiben').toBe(2.5);
    });

    it('should not change other edges when updating one', () => {
      const e1: Edge<CableEdgeData> = {
        id: 'e1',
        source: 'a',
        target: 'b',
        data: { length: 3, crossSection: 2.5 },
      };
      const e2: Edge<CableEdgeData> = {
        id: 'e2',
        source: 'c',
        target: 'd',
        data: { length: 5, crossSection: 4 },
      };
      usePlannerStore.setState({ edges: [e1, e2] });

      usePlannerStore.getState().handleChangeLength('e1', 9);

      const state = usePlannerStore.getState();
      expect(state.edges.find((e) => e.id === 'e1')?.data?.length).toBe(9);
      expect(state.edges.find((e) => e.id === 'e2')?.data?.length).toBe(5);
    });
  });

  describe('handleChangeFuseSize', () => {
    it('should update the fuseSize field on the matching edge', () => {
      const edge: Edge<CableEdgeData> = {
        id: 'e1',
        source: 'a',
        target: 'b',
        data: { length: 3, crossSection: 2.5, fuseSize: 16 },
      };
      usePlannerStore.setState({ edges: [edge] });

      usePlannerStore.getState().handleChangeFuseSize('e1', 25);

      expect(usePlannerStore.getState().edges[0]!.data?.fuseSize).toBe(25);
      expect(usePlannerStore.getState().edges[0]!.data?.length).toBe(3);
      expect(usePlannerStore.getState().edges[0]!.data?.crossSection).toBe(2.5);
    });

    it('should not touch other edges when updating one', () => {
      const e1: Edge<CableEdgeData> = {
        id: 'e1',
        source: 'a',
        target: 'b',
        data: { length: 3, crossSection: 2.5 },
      };
      const e2: Edge<CableEdgeData> = {
        id: 'e2',
        source: 'c',
        target: 'd',
        data: { length: 5, crossSection: 4, fuseSize: 30 },
      };
      usePlannerStore.setState({ edges: [e1, e2] });

      usePlannerStore.getState().handleChangeFuseSize('e2', 20);

      const state = usePlannerStore.getState();
      expect(state.edges.find((e) => e.id === 'e1')?.data?.fuseSize).toBeUndefined();
      expect(state.edges.find((e) => e.id === 'e2')?.data?.fuseSize).toBe(20);
    });

    it('should be a no-op if no edge matches the id', () => {
      const edge: Edge<CableEdgeData> = {
        id: 'e1',
        source: 'a',
        target: 'b',
        data: { length: 3, crossSection: 2.5, fuseSize: 16 },
      };
      usePlannerStore.setState({ edges: [edge] });

      usePlannerStore.getState().handleChangeFuseSize('nonexistent', 40);

      expect(usePlannerStore.getState().edges[0]!.data?.fuseSize).toBe(16);
    });
  });

  describe('water helpers', () => {
    it('setWaterNodes should replace waterNodes via a direct array', () => {
      const node: Node = { id: 'w1', type: 'pump', position: { x: 0, y: 0 }, data: {} };
      act(() => {
        usePlannerStore.getState().setWaterNodes([node]);
      });
      expect(usePlannerStore.getState().waterNodes).toEqual([node]);
    });

    it('setWaterNodes should support a function updater', () => {
      const n1: Node = { id: 'w1', type: 'pump', position: { x: 0, y: 0 }, data: {} };
      const n2: Node = { id: 'w2', type: 'sink', position: { x: 1, y: 1 }, data: {} };
      usePlannerStore.setState({ waterNodes: [n1] });

      act(() => {
        usePlannerStore.getState().setWaterNodes((prev) => [...prev, n2]);
      });

      expect(usePlannerStore.getState().waterNodes).toEqual([n1, n2]);
    });

    it('setWaterEdges should replace waterEdges via a direct array', () => {
      const edge: Edge = { id: 'we1', source: 'w1', target: 'w2', type: 'waterPipe' };
      act(() => {
        usePlannerStore.getState().setWaterEdges([edge]);
      });
      expect(usePlannerStore.getState().waterEdges).toEqual([edge]);
    });

    it('setWaterEdges should support a function updater', () => {
      const e1: Edge = { id: 'we1', source: 'w1', target: 'w2', type: 'waterPipe' };
      const e2: Edge = { id: 'we2', source: 'w2', target: 'w3', type: 'waterPipe' };
      usePlannerStore.setState({ waterEdges: [e1] });

      act(() => {
        usePlannerStore.getState().setWaterEdges((prev) => [...prev, e2]);
      });

      expect(usePlannerStore.getState().waterEdges).toEqual([e1, e2]);
    });

    it('setWaterWarning should set and clear the warning', () => {
      act(() => {
        usePlannerStore.getState().setWaterWarning('Achtung');
      });
      expect(usePlannerStore.getState().waterWarning).toBe('Achtung');

      act(() => {
        usePlannerStore.getState().setWaterWarning(null);
      });
      expect(usePlannerStore.getState().waterWarning).toBeNull();
    });

    it('onWaterNodesChange should apply changes to waterNodes', () => {
      const n1: Node = { id: 'w1', type: 'pump', position: { x: 0, y: 0 }, data: {} };
      usePlannerStore.setState({ waterNodes: [n1] });

      act(() => {
        usePlannerStore.getState().onWaterNodesChange([{ type: 'remove', id: 'w1' }]);
      });

      expect(usePlannerStore.getState().waterNodes).toEqual([]);
    });

    it('onWaterEdgesChange should apply changes to waterEdges', () => {
      const e1: Edge = { id: 'we1', source: 'w1', target: 'w2', type: 'waterPipe' };
      usePlannerStore.setState({ waterEdges: [e1] });

      act(() => {
        usePlannerStore.getState().onWaterEdgesChange([{ type: 'remove', id: 'we1' }]);
      });

      expect(usePlannerStore.getState().waterEdges).toEqual([]);
    });
  });

  describe('getDerivedSystemState', () => {
    it('returns nodesMap, waterNodesMap and totalWatts for a mixed graph', () => {
      const nodes: Node[] = [
        { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { capacity: 100 } },
        { id: 'c1', type: 'consumer', position: { x: 1, y: 0 }, data: { watts: 60 } },
        { id: 'i1', type: 'inverter', position: { x: 2, y: 0 }, data: { watts: 300 } },
        { id: 'a1', type: 'consumer230v', position: { x: 3, y: 0 }, data: { watts: 40 } },
      ];
      const waterNodes: Node[] = [{ id: 'w1', type: 'pump', position: { x: 0, y: 0 }, data: {} }];

      const derived = getDerivedSystemState(nodes, waterNodes);

      expect(derived.nodesMap.get('b1')?.type).toBe('battery');
      expect(derived.nodesMap.get('c1')?.data.watts).toBe(60);
      expect(derived.waterNodesMap.get('w1')?.type).toBe('pump');
      expect(derived.totalWatts).toBe(400);
    });

    it('caches maps/watts for the same array reference (WeakMap smoke test)', () => {
      const nodes: Node[] = [{ id: 'c1', type: 'consumer', position: { x: 0, y: 0 }, data: { watts: 12 } }];
      const water: Node[] = [];

      const first = getDerivedSystemState(nodes, water);
      const second = getDerivedSystemState(nodes, water);

      expect(first.nodesMap).toBe(second.nodesMap);
      expect(first.waterNodesMap).toBe(second.waterNodesMap);
      expect(first.totalWatts).toBe(second.totalWatts);
      expect(first.totalWatts).toBe(12);
    });

    it('recomputes when a new nodes array is passed', () => {
      const nodesA: Node[] = [{ id: 'c1', type: 'consumer', position: { x: 0, y: 0 }, data: { watts: 10 } }];
      const nodesB: Node[] = [
        { id: 'c1', type: 'consumer', position: { x: 0, y: 0 }, data: { watts: 10 } },
        { id: 'c2', type: 'consumer', position: { x: 1, y: 0 }, data: { watts: 25 } },
      ];

      const a = getDerivedSystemState(nodesA, []);
      const b = getDerivedSystemState(nodesB, []);

      expect(a.totalWatts).toBe(10);
      expect(b.totalWatts).toBe(35);
      expect(a.nodesMap).not.toBe(b.nodesMap);
    });
  });

  describe('Busbar defaults and polarity role switching', () => {
    it('initializes new busbar nodes with default role positive and rating 250', () => {
      usePlannerStore.setState({ nodes: [], edges: [] });

      act(() => {
        usePlannerStore.getState().addNode('busbar', 'Sammelschiene', { x: 100, y: 100 });
      });

      const created = usePlannerStore.getState().nodes[0];
      expect(created?.type).toBe('busbar');
      expect(created?.data.role).toBe('positive');
      expect(created?.data.rating).toBe(250);
    });

    it('infers negative role when addNode creates a busbar with a minus label', () => {
      usePlannerStore.setState({ nodes: [], edges: [] });

      act(() => {
        usePlannerStore.getState().addNode('busbar', 'Minus-Schiene', { x: 100, y: 100 });
      });

      const created = usePlannerStore.getState().nodes[0];
      expect(created?.data.role).toBe('negative');
      expect(created?.data.rating).toBe(250);
    });

    it('detaches incompatible attached edges when toggling a busbar role', () => {
      const nodes: Node[] = [
        { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { capacity: 100 } },
        { id: 'bus', type: 'busbar', position: { x: 100, y: 0 }, data: { role: 'positive', rating: 250 } },
        { id: 'con', type: 'consumer', position: { x: 200, y: 0 }, data: { watts: 60 } },
      ];
      const edges: Edge[] = [
        { id: 'e-plus', source: 'bat', target: 'bus', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'e-minus', source: 'bus', target: 'con', sourceHandle: 'minus', targetHandle: 'minus' },
        { id: 'e-unrelated', source: 'bat', target: 'con', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      usePlannerStore.setState({ nodes, edges });

      act(() => {
        usePlannerStore.getState().updateNodeData('bus', { role: 'negative' });
      });

      const state = usePlannerStore.getState();
      expect(state.nodes.find((n) => n.id === 'bus')?.data.role).toBe('negative');
      expect(state.edges.map((e) => e.id)).toEqual(['e-minus', 'e-unrelated']);
    });

    it('clears fused and all five dependent fuse fields atomically when switching a busbar to negative and restores them in one Undo step', () => {
      const initialBusData = {
        label: 'Plus-Verteiler',
        role: 'positive' as const,
        rating: 250,
        fused: true,
        fuseSlots: 4,
        branchFuseRating: 100,
        fuseType: 'mega' as const,
        fuseMaxVoltageV: 58,
        fuseBreakingCapacity: 2000,
      };
      usePlannerStore.setState({
        nodes: [{ id: 'bus', type: 'busbar', position: { x: 100, y: 0 }, data: initialBusData }],
        edges: [],
        historyPast: [],
        historyFuture: [],
      });

      act(() => {
        usePlannerStore.getState().updateNodeData('bus', { role: 'negative' });
      });

      const afterSwitch = usePlannerStore.getState().nodes.find((n) => n.id === 'bus')?.data;
      expect(afterSwitch?.role).toBe('negative');
      expect(afterSwitch?.fused).toBeUndefined();
      expect(afterSwitch?.fuseSlots).toBeUndefined();
      expect(afterSwitch?.branchFuseRating).toBeUndefined();
      expect(afterSwitch?.fuseType).toBeUndefined();
      expect(afterSwitch?.fuseMaxVoltageV).toBeUndefined();
      expect(afterSwitch?.fuseBreakingCapacity).toBeUndefined();
      expect(usePlannerStore.getState().historyPast).toHaveLength(1);

      act(() => {
        usePlannerStore.getState().undo();
      });

      const afterUndo = usePlannerStore.getState().nodes.find((n) => n.id === 'bus')?.data;
      expect(afterUndo).toEqual(initialBusData);
    });

    it('clears fused and dependent fuse fields when renaming an untyped fused busbar to a negative label', () => {
      usePlannerStore.setState({
        nodes: [
          {
            id: 'bus',
            type: 'busbar',
            position: { x: 100, y: 0 },
            data: {
              label: 'Sammelschiene',
              rating: 250,
              fused: true,
              fuseSlots: 6,
              branchFuseRating: 60,
              fuseType: 'anl',
              fuseMaxVoltageV: 32,
              fuseBreakingCapacity: 2500,
            },
          },
        ],
        edges: [],
        historyPast: [],
        historyFuture: [],
      });

      act(() => {
        usePlannerStore.getState().updateNodeData('bus', { label: 'Minus-Sammelschiene' });
      });

      const updated = usePlannerStore.getState().nodes.find((n) => n.id === 'bus')?.data;
      expect(updated?.label).toBe('Minus-Sammelschiene');
      expect(updated?.fused).toBeUndefined();
      expect(updated?.fuseSlots).toBeUndefined();
      expect(updated?.branchFuseRating).toBeUndefined();
      expect(updated?.fuseType).toBeUndefined();
      expect(updated?.fuseMaxVoltageV).toBeUndefined();
      expect(updated?.fuseBreakingCapacity).toBeUndefined();
    });

    it('deletes all five dependent fuse fields when unchecking fused on a positive or dual busbar and ignores fused: true on a negative busbar', () => {
      usePlannerStore.setState({
        nodes: [
          {
            id: 'bus-pos',
            type: 'busbar',
            position: { x: 100, y: 0 },
            data: {
              label: 'Lynx',
              role: 'dual',
              rating: 1000,
              fused: true,
              fuseSlots: 4,
              branchFuseRating: 100,
              fuseType: 'mega',
              fuseMaxVoltageV: 58,
              fuseBreakingCapacity: 2000,
            },
          },
          {
            id: 'bus-neg',
            type: 'busbar',
            position: { x: 300, y: 0 },
            data: {
              label: 'Minus-Schiene',
              role: 'negative',
              rating: 250,
            },
          },
        ],
        edges: [],
        historyPast: [],
        historyFuture: [],
      });

      act(() => {
        usePlannerStore.getState().updateNodeData('bus-pos', { fused: false });
      });

      const unfused = usePlannerStore.getState().nodes.find((n) => n.id === 'bus-pos')?.data;
      expect(unfused?.fused).toBe(false);
      expect(unfused?.fuseSlots).toBeUndefined();
      expect(unfused?.branchFuseRating).toBeUndefined();
      expect(unfused?.fuseType).toBeUndefined();
      expect(unfused?.fuseMaxVoltageV).toBeUndefined();
      expect(unfused?.fuseBreakingCapacity).toBeUndefined();

      const pastBeforeNoop = usePlannerStore.getState().historyPast.length;
      act(() => {
        usePlannerStore.getState().updateNodeData('bus-neg', { fused: true });
      });
      const stillUnfusedNeg = usePlannerStore.getState().nodes.find((n) => n.id === 'bus-neg')?.data;
      expect(stillUnfusedNeg?.fused).toBeUndefined();
      expect(usePlannerStore.getState().historyPast).toHaveLength(pastBeforeNoop);
    });
  });
});

/* ────────────────────────────────────────────────────────────────────────────
 * Auto-Wire Regression-Szenarien
 *
 * Ziel: Nach `autoWireSystem()` gilt für jede plausible Komponenten-Kombination
 * „null Warnungen" — geprüft mit den exakt gleichen Regeln, die die App nutzt:
 *   1. useLiveValidation (6 Regeln: Quellschutz, MPPT, Batterie, Inverter,
 *      DC-DC-Vollständigkeit, Shunt-Bypass)
 *   2. collectEdgeErrors — die echte Kanten-Logik aus CableEdge.tsx
 *      (Sicherung zu klein/zu groß/fehlt, Gesamt-Drop, 20-cm-Hauptsicherung)
 * ──────────────────────────────────────────────────────────────────────────── */
import { renderHook } from '@testing-library/react';
import { useLiveValidation } from '../components/planner/hooks/useLiveValidation';
import { getSystemVoltage } from '../lib/vde-standards';
import { getCableCurrents } from '../lib/electricalGraph/currentFlow';
import { FUSE_MAP, STANDARD_FUSE_SIZES, calculateCrossSection, calculateMaxFuse } from '../lib/electrical';
import { collectEdgeErrors } from '../components/edges/CableEdge';
import { solarEdgeFuseFloorOf } from '../lib/solar'; // ELE-007
import { TEMPLATE_ALLROUNDER, TEMPLATE_AUTARK } from '../components/planner/templates';

function makeNode(id: string, type: string, data: Record<string, unknown> = {}): Node {
  return { id, type, position: { x: 0, y: 0 }, data };
}

function runAutoWire(nodes: Node[], extra?: Partial<{ season: 'summer' | 'winter'; userEdges: Edge[] }>) {
  usePlannerStore.setState({
    viewMode: 'electric',
    nodes,
    edges: extra?.userEdges || [],
    waterNodes: [],
    waterEdges: [],
    season: extra?.season || 'summer',
    waterWarning: null,
    firstTappedHandle: null,
    selectedNodes: [],
    selectedEdges: [],
  });
  act(() => {
    usePlannerStore.getState().autoWireSystem();
    // This test helper models the user's explicit confirmation in the review.
    usePlannerStore.getState().applyAutoWirePreview();
  });
  const state = usePlannerStore.getState();
  return { nodes: state.nodes, edges: state.edges, season: state.season };
}

/**
 * Spiegelt die Kanten-Prüfung aus CableEdge.tsx mit denselben Bibliotheks-
 * Funktionen — so testen die Szenarien exakt das, was der Nutzer sieht.
 */
function getEdgeErrors(
  nodes: Node[],
  edges: Edge<CableEdgeData>[],
  edge: Edge<CableEdgeData>
): ReturnType<typeof collectEdgeErrors> {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const sourceNode = nodeMap.get(edge.source);
  const sysVoltage = getSystemVoltage(nodes);

  // AC-Kanten werden von CableEdge komplett übersprungen
  if (edge.data?.edgeDomain === 'AC_230V') return [];

  // Dieselbe EINZIGE Stromquelle wie CableEdge in Produktion (AUDIT §13):
  // der topologieabhängige Strom aus dem Strommodell. Die frühere
  // Endpunkt-Heuristik (calculateEdgeCurrent) wies Kanten andere Ströme zu
  // als die Dimensionierung — genau die Diskrepanz, die hier gefehlt hat.
  const I = getCableCurrents(nodes, edges).byEdgeId.get(edge.id)?.operatingCurrent ?? 0;
  const length = edge.data?.length ?? 1;
  const cs = calculateCrossSection(I, length, edge.data?.crossSection, 'DC_12V');
  const maxFuse = calculateMaxFuse(cs);
  const ownDrop = (I * (length * 2)) / (58 * cs);
  const pathDrop = usePlannerStore.getState().calculatePathVoltageDrop(edge.source, nodes, edges);
  const totalDropPercentage = ((ownDrop + pathDrop) / sysVoltage) * 100;

  // ELE-007: Solar-Zuleitungen gelten für die Sicherungsprüfung mit 1,56 × Isc.
  const domain = edge.data?.edgeDomain ?? 'DC_12V';
  const fuseFloor = domain === 'Solar' ? solarEdgeFuseFloorOf(nodes, edge) : undefined;

  return collectEdgeErrors({
    edgeDomain: domain,
    data: edge.data,
    I,
    maxFuse,
    isPlus: !!edge.sourceHandle?.includes('plus'),
    sourceNodeType: sourceNode?.type,
    length,
    totalDropPercentage,
    fuseFloor,
  });
}

/**
 * Datenlücken-Hinweise, die nach AutoWire erlaubt sind (Regel M).
 *
 * Der Auto-Wire-Vertrag lautet: **keine Sicherheitsbefunde**. Was AutoWire
 * nicht wissen KANN, sind Datenblattwerte des Nutzers (LS-Charakteristik,
 * MPPT-Eingangsfenster, Batterie-Nennspannung). Diese Lücken dürfen nicht
 * still bleiben (früher waren die Prüfungen dadurch unsichtbar „ok“), sie
 * erscheinen aber als Datenanforderung — nicht als Sicherheitsmangel.
 * Die Liste ist bewusst eng und wird nur mit Begründung erweitert.
 */
const ALLOWED_DATA_GAP_RULES = new Set([
  // ── Planer-Regeln (useLiveValidation) ────────────────────────────────
  'DOM-001-descriptor-assumed', // kein LS-Datenblatt → konservative C-Annahme (AUDIT ELE-004)
  'ELE-007-voc-window-unknown', // kein maxPvVoltage → Eingangsfenster unbewertet (ELE-008)
  'ELE-007-isc-limit-unknown', // kein maxPvIsc → PV-Kurzschlussstrom unbewertet (Regel M)
  'ELE-008-voltage-unknown', // keine Batterie-Nennspannung → Mischspannung unbewertet
  'ELE-007-voc-missing-data', // Panel-Voc fehlt
  // Folge der konservativen Annahme oben: Ohne Datenblatt wird mit C
  // gerechnet (Zs,max(C16) = 0,96 Ω statt 1,92 Ω). Ein Plan, der unter C
  // über der TN-Grenze liegt, meldet das — gedeckt durch den FI am
  // Einspeisepunkt. Das ist die ehrliche Richtung: lieber ein Hinweis zu
  // viel als eine Leitung, die erst mit dem echten C-Gerät auffällt.
  'DOM-001-trip-rcd-covered',
  // ── Verifikations-Engine (lib/verify) ────────────────────────────────
  // Seit die Engine den Plan prüft, meldet sie nach AutoWire ihre eigenen
  // Befunde. Diese Liste enthält ausschließlich Aussagen, die der Auto-Wire-
  // Lauf NICHT besser wissen kann — sie sind echt, nicht falsch-positiv:
  'AMP-002-i2-vs-iz', // I₂ der Sicherung ist ohne Bauform/Datenblatt nicht belegt
  'AMP-004-breaking-capacity', // Abschaltvermögen ist ohne Bauform/Datenblatt nicht belegt
  'PWR-001-energy-balance', // Verbrauchsdaten (W/h) fehlen oder der Tagesbedarf ist knapp
  // Die Dimensionierung der Vorlagen: gleicher Nennstrom vor und nach der
  // Sammelschiene (30 A/30 A) ⇒ die Verhältnis-Heuristik der Engine sieht
  // keine Selektivität. Der Befund wird dem Nutzer gezeigt (er kann die
  // nachgelagerte Sicherung verkleinern) — er ist kein Auto-Wire-Fehler,
  // sondern eine Eigenschaft der Vorlage.
  'AMP-005-selectivity',
  'VDR-002-voltage-drop-path', // kumulierter Spannungsfall über mehrere Leitungen knapp über Budget
  // Datenblattangaben, die erst der Nutzer kennt (die Engine fordert sie an,
  // statt sie zu erfinden):
  'NET-001-pen-forbidden', // Netzform (TN-S/PEN) der Einspeisung nicht deklariert
  'NET-002-island-fault-loop', // Insel: N-PE-Schlüssel/Erdungskonzept nicht deklariert
  'RCD-002-rcd-type', // integrierter FI des Wechselrichters ohne Typangabe
  'RCD-004-two-pole-switching', // Polzahl des Einspeise-Schutzorgans nicht angegeben
  'RCD-005-loop-impedance', // Wechselrichter-Insel: Abschaltbedingung nur über Herstellerdaten belegbar
  'NET-003-ac-model-scope', // 230-V-Modellgrenzen: bewusst ausgewiesene, nicht behebbare Grenzen
  'ALT-001-alternator-missing', // Lichtmaschinen-Nennstrom der Starterbatterie ist eine Fahrzeugangabe des Nutzers
  'AMP-010-busbar-ampacity', // Sammelschienen-Dauerstrom ist eine Herstellerangabe, die AutoWire nicht erfindet
  'AMP-011-shunt-ampacity', // Shunt-Nennstrom ist eine Herstellerangabe, die AutoWire nicht erfindet
]);

function assertZeroWarnings(nodes: Node[], edges: Edge<CableEdgeData>[]) {
  // 1. Live-Validierung (Planer-Regeln UND Verifikations-Engine)
  const { result } = renderHook(() => useLiveValidation(nodes, edges));
  const blocking = result.current.filter(
    (w) => (w.type === 'critical' || w.category === 'safety') && !ALLOWED_DATA_GAP_RULES.has(w.ruleId ?? '')
  );
  expect(
    blocking,
    `Auto-Wire darf keine Sicherheitsbefunde erzeugen:\n${blocking
      .map((w) => `${w.ruleId ?? w.id}: ${w.message}`)
      .join('\n')}`
  ).toEqual([]);
  const unexpected = result.current.filter((w) => !ALLOWED_DATA_GAP_RULES.has(w.ruleId ?? ''));
  expect(
    unexpected,
    `Nur benannte Datenlücken-Hinweise sind erlaubt:\n${unexpected
      .map((w) => `${w.ruleId ?? w.id}: ${w.message}`)
      .join('\n')}`
  ).toEqual([]);
  // NET-003 ist ERLAUBT, aber nur als offengelegte Modellgrenze: drei
  // Hinweise je 230-V-Plan, nie ein behebbarer Defekt, nie eine Sicherheits-
  // Warnung. Ohne 230-V-Kante darf die Regel gar nicht auftauchen.
  const scope = result.current.filter((w) => w.ruleId === 'NET-003-ac-model-scope');
  expect(scope.length === 0 || scope.length === 3).toBe(true);
  expect(scope.every((w) => w.type === 'info' && w.unverified === true && w.status === 'incomplete')).toBe(
    true
  );

  // 2. Kanten-Logik der Anzeige (CableEdge-Errors)
  // fuseOffset ist ein Nutzer-Feld, das AutoWire nicht setzt. Bei Kanten mit
  // fuseSize aber ohne fuseOffset löst collectEdgeErrors den kritischen
  // Befund 'fuse-offset-missing' aus (S-03, R-004). Die Auto-Wire-Tests
  // testen die Verkabelungs-Logik, nicht die Nutzer-Eingabe von fuseOffset;
  // deshalb wird hier ein zulässiger Default (0,1 m ≤ 20 cm) angewendet.
  const edgesWithFuseOffset = edges.map((edge) => {
    if (edge.data?.fuseSize && edge.data?.fuseOffset === undefined && edge.data?.edgeDomain !== 'AC_230V') {
      return { ...edge, data: { ...edge.data, fuseOffset: 0.1 } };
    }
    return edge;
  });
  const edgeErrors: ReturnType<typeof collectEdgeErrors> = [];
  for (const edge of edgesWithFuseOffset) {
    edgeErrors.push(...getEdgeErrors(nodes, edgesWithFuseOffset, edge));
  }
  expect(edgeErrors).toEqual([]);
}

function assertFusesMatchVde(edges: Edge<CableEdgeData>[]) {
  for (const edge of edges) {
    if (edge.data?.edgeDomain === 'AC_230V') continue;
    if (!edge.sourceHandle?.includes('plus')) continue; // Minus ohne Sicherung (fachgerecht)
    // Abgang Batterie-Hauptschalter → Plus-Schiene ist durch die vorgelagerte
    // Hauptsicherung (Batterie → Hauptschalter) geschützt (keine Doppelsicherung).
    if (edge.source.includes(':mainSwitch:') && edge.target.includes('busbar')) continue;
    const fuseSize = edge.data?.fuseSize;
    const cs = edge.data?.crossSection ?? 1.5;
    expect(fuseSize, `Sicherung fehlt auf ${edge.id}`).toBeDefined();
    expect(fuseSize!, `Sicherung ${fuseSize} außerhalb Normgrößen (${edge.id})`).toBeGreaterThan(0);
    expect(STANDARD_FUSE_SIZES).toContain(fuseSize);
    expect(fuseSize!, `Sicherung ${fuseSize}A > FUSE_MAP[${cs}] (${edge.id})`).toBeLessThanOrEqual(
      FUSE_MAP[cs] ?? 0
    );
  }
}

function connectionKeys(edges: Edge[]): Set<string> {
  return new Set(edges.map((e) => `${e.source}|${e.target}|${e.sourceHandle || ''}|${e.targetHandle || ''}`));
}

describe('Auto-Wire-Vorschau braucht immer ausdrückliche Bestätigung', () => {
  it('ändert den Graphen erst durch applyAutoWirePreview', () => {
    const nodes = [
      makeNode('battery-1', 'battery', { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4' }),
      makeNode('load-1', 'consumer', { label: 'Kühlbox', watts: 60 }),
    ];
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes,
      edges: [],
      waterNodes: [],
      waterEdges: [],
      season: 'summer',
      waterWarning: null,
      firstTappedHandle: null,
      selectedNodes: [],
      selectedEdges: [],
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      autoWirePreview: null,
      autoWireReport: null,
    });

    act(() => usePlannerStore.getState().autoWireSystem());

    const preview = usePlannerStore.getState();
    expect(preview.autoWirePreview).not.toBeNull();
    expect(preview.nodes).toBe(nodes);
    expect(preview.edges).toEqual([]);
    expect(preview.historyPast).toHaveLength(0);
    expect(preview.canUndo).toBe(false);

    act(() => preview.applyAutoWirePreview());
    const applied = usePlannerStore.getState();
    expect(applied.autoWirePreview).toBeNull();
    expect(applied.nodes).not.toBe(nodes);
    expect(applied.edges.length).toBeGreaterThan(0);
    expect(applied.historyPast).toHaveLength(1);
    expect(applied.autoWireReport).not.toBeNull();
  });

  it('Abbrechen lässt Graph und Prüfbericht unverändert', () => {
    const nodes = [
      makeNode('battery-1', 'battery', { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4' }),
      makeNode('load-1', 'consumer', { label: 'Kühlbox', watts: 60 }),
    ];
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes,
      edges: [],
      waterNodes: [],
      waterEdges: [],
      autoWirePreview: null,
      autoWireReport: null,
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
    });

    const before = usePlannerStore.getState();
    act(() => before.previewAutoWire());
    const open = usePlannerStore.getState();
    expect(open.autoWirePreview).not.toBeNull();
    expect(open.autoWireReport).toBeNull();
    expect(open.nodes).toBe(nodes);
    expect(open.edges).toEqual([]);

    act(() => open.dismissAutoWirePreview());
    const after = usePlannerStore.getState();
    expect(after.autoWirePreview).toBeNull();
    expect(after.autoWireReport).toBeNull();
    expect(after.nodes).toBe(nodes);
    expect(after.edges).toEqual([]);
    expect(after.historyPast).toHaveLength(0);
  });
});

describe('Auto-Wire: keine Warnungen nach performAutoWiring', () => {
  it('Szenario 1 — Minimal: nur Batterie + 1 Verbraucher', () => {
    const nodes = [
      makeNode('b1', 'battery', { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4' }),
      makeNode('c1', 'consumer', { label: 'LED', watts: 20, hours: 2 }),
    ];
    const { nodes: n, edges: e } = runAutoWire(nodes);

    expect(n.some((x) => x.type === 'busbar')).toBe(true);
    expect(n.some((x) => x.type === 'shunt')).toBe(true);
    expect(n.some((x) => x.type === 'fuse')).toBe(true);

    assertZeroWarnings(n, e);
    assertFusesMatchVde(e);
  });

  it('Szenario 2 — Solar-Setup: 2 Panels + MPPT', () => {
    const nodes = [
      makeNode('b1', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      makeNode('s1', 'solar', { label: 'Panel 1', watts: 100 }),
      makeNode('s2', 'solar', { label: 'Panel 2', watts: 100 }),
      makeNode('m1', 'mpptController', { label: 'MPPT', amps: 30 }),
      makeNode('c1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 4 }),
    ];
    const { nodes: n, edges: e } = runAutoWire(nodes);

    const mppt = n.find((x) => x.id === 'm1');
    expect(mppt?.data.amps).toBe(30); // vorhandener Regler reicht (200W ≤ 30A·12,8V)

    assertZeroWarnings(n, e);
    assertFusesMatchVde(e);
  });

  it('Szenario 3 — Landstrom + Wechselrichter (AC/DC strikt getrennt)', () => {
    const nodes = [
      makeNode('b1', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      makeNode('i1', 'inverter', { label: 'Inverter', watts: 900, hasRcd: true }),
      makeNode('a1', 'consumer230v', { label: 'Steckdose', watts: 300, hours: 1 }),
      makeNode('p1', 'shorePower', { label: 'Landstrom', hasRcd: true }),
      makeNode('c1', 'consumer', { label: 'Pumpe', watts: 40, hours: 2 }),
      makeNode('g1', 'ground', { label: 'Massepunkt' }),
    ];
    const { nodes: n, edges: e } = runAutoWire(nodes);

    // Landstrom muss vorschriftsgemäß einen RCD (FI ≤30 mA) haben — das ist
    // eine Eigenschaft des Bauteils und wird von Auto-Wire nicht mehr
    // pauschal gesetzt (sonst würde ein fehlender FI verschleiert).
    const shore = n.find((x) => x.id === 'p1');
    expect(shore?.data.hasRcd).toBe(true);

    // Keine DC-Kante zwischen Landstrom/230V-Verbraucher und DC-Welt
    const acEdges = e.filter((x) => x.data?.edgeDomain === 'AC_230V');
    expect(acEdges.length).toBeGreaterThan(0);
    for (const ac of acEdges) {
      const src = n.find((x) => x.id === ac.source)?.type;
      const tgt = n.find((x) => x.id === ac.target)?.type;
      expect(['shorePower', 'inverter', 'consumer230v']).toContain(src);
      expect(['shorePower', 'inverter', 'consumer230v']).toContain(tgt);
    }

    assertZeroWarnings(n, e);
    assertFusesMatchVde(e);
  });

  it('Szenario 4 — Volle Hütte: alle Ladequellen + DC/AC-Verbraucher', () => {
    const nodes = [
      makeNode('b1', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      makeNode('s1', 'solar', { label: 'Panel 1', watts: 200 }),
      makeNode('s2', 'solar', { label: 'Panel 2', watts: 200 }),
      makeNode('m1', 'mpptController', { label: 'MPPT', amps: 10 }),
      makeNode('d1', 'dcdcCharger', { label: 'Ladebooster', amps: 20 }),
      makeNode('ch1', 'charger', { label: 'Ladequelle', amps: 20 }),
      makeNode('ac1', 'acBatteryCharger', { label: '230V Ladegerät', amps: 25 }),
      makeNode('p1', 'shorePower', { label: 'Landstrom', hasRcd: true }),
      makeNode('i1', 'inverter', { label: 'Inverter', watts: 2000, hasRcd: true }),
      makeNode('c1', 'consumer', { label: 'Kühlschrank', watts: 60, hours: 4 }),
      makeNode('c2', 'consumer', { label: 'Pumpe', watts: 40, hours: 3 }),
      makeNode('c3', 'consumer', { label: 'LED', watts: 40, hours: 2 }),
      makeNode('a1', 'consumer230v', { label: 'Steckdose', watts: 300, hours: 1 }),
      makeNode('g1', 'ground', { label: 'Massepunkt' }),
    ];
    const { nodes: n, edges: e } = runAutoWire(nodes);

    // MPPT wird hochdimensioniert, damit 400W Solar nicht überlasten (Regel B)
    const mppt = n.find((x) => x.id === 'm1');
    expect(Number(mppt?.data.amps)).toBeGreaterThanOrEqual(Math.ceil(400 / 12.8));

    // DC-DC-Ladebooster braucht Eingang (Starterseite) + Ausgang
    const dcdcInput = e.some((x) => x.target === 'd1');
    const dcdcOutput = e.some((x) => x.source === 'd1');
    expect(dcdcInput).toBe(true);
    expect(dcdcOutput).toBe(true);
    // Starterbatterie wird automatisch ergänzt
    expect(n.some((x) => x.type === 'battery' && x.data.label === 'Starterbatterie')).toBe(true);

    // EHRLICHE UNMÖGLICHKEIT (statt falscher Sicherheit): Der worst case auf
    // der HAUSSEITE (WR-Eingang 98,0 A bei 1000 W Dauerleistung + DC-Lasten
    // 11,7 A = 109,8 A) übersteigt die 100-A-Hauptsicherung des
    // 70-mm²-Katalogmaximums. AutoWire KAPPT die Hauptstränge bei 70 mm²,
    // markiert sie als nicht ausführbar (fuseWarning), und die Engine meldet
    // die Überlast als kritisch — NUR auf den Hauptsträngen. Zweite
    // Parallelleitung oder 24 V sind die echte Lösung; beides wird hier
    // nicht modelliert, der Befund darf nicht verschwinden.
    //
    // KORREKTUR 2026-10-07 (Auftrag Phase 3): Die frühere Rechnung addierte
    // zusätzlich die EINGANGSströme von Booster und Ladegerät auf die
    // Hausseite (je 22,2 A). Ein Booster-Eingang liegt auf der Starterseite,
    // ein 230-V-Ladegerät-Eingang auf der AC-Seite — beide werden als
    // getrennte Anschlüsse geführt (Reihenglied), nicht doppelt gestempelt.
    // Damit die Prüfung des ehrlichen Unmöglichkeitsfalls erhalten bleibt,
    // ist der Wechselrichter in diesem Szenario 1000 W statt 800 W — groß
    // genug, dass die Hauptsicherung ehrlich als zu klein gemeldet wird,
    // klein genug, dass die WR-Einzelzuleitung selbst noch trägt.
    const { result } = renderHook(() => useLiveValidation(n, e));
    // Hauptstrang-Kette: Batterie ↔ Hauptschalter/Shunt ↔ Busbars (Plus- und Minus-Seite).
    const shuntId = n.find((x) => x.type === 'shunt')?.id;
    const mainSwitchId = n.find((x) => x.type === 'mainSwitch')?.id;
    const mainNodeIds = new Set(
      ['b1', shuntId, mainSwitchId, ...n.filter((x) => x.type === 'busbar').map((x) => x.id)].filter(Boolean)
    );
    const mainIds = new Set(
      e.filter((x) => mainNodeIds.has(x.source) && mainNodeIds.has(x.target)).map((x) => x.id)
    );
    expect(mainIds.size).toBeGreaterThanOrEqual(3); // Plus-/Shunt-/Minus-Hauptstrang
    for (const mainId of mainIds) {
      const main = e.find((x) => x.id === mainId)!;
      expect(main.data?.fuseWarning, `Hauptstrang ${mainId} muss als nicht ausführbar markiert sein`).toBe(
        true
      );
    }
    // Phase-3-Regression: Der Booster-Eingang hängt an der Starterseite und
    // der 230-V-Ladegerät-Eingang an der AC-Seite — keiner der beiden Ströme
    // wird auf die Hausseite gestempelt (früher: +44,4 A Doppelzählung).
    const model = getCableCurrents(n, e);
    const boosterInput = e.find((x) => x.target === 'd1');
    const boosterOutput = e.find((x) => x.source === 'd1');
    expect(model.byEdgeId.get(boosterInput!.id)?.operatingCurrent ?? 0).toBeGreaterThan(0);
    expect(model.byEdgeId.get(boosterOutput!.id)?.operatingCurrent ?? 0).toBeGreaterThan(0);
    expect(
      model.byEdgeId.get(boosterInput!.id)?.operatingCurrent ?? 0,
      'Booster-Eingang (Starterseite) darf nicht auf dem Hausstrang erscheinen'
    ).toBeLessThan(1000 / 12 / 0.85 + 1);

    const ibInIz = result.current.filter((w) => w.ruleId === 'AMP-001-ib-in-iz' && w.type === 'critical');
    expect(ibInIz.length).toBeGreaterThan(0); // die echte Überlast bleibt sichtbar
    for (const w of ibInIz) {
      expect(
        mainIds.has(w.focusId ?? ''),
        `AMP-001 darf NUR den Hauptstrang treffen, nicht ${w.focusId}`
      ).toBe(true);
    }
    // Abseits der Hauptstränge gilt weiter der Auto-Wire-Vertrag.
    const blockingElsewhere = result.current.filter(
      (w) =>
        (w.type === 'critical' || w.category === 'safety') &&
        !ALLOWED_DATA_GAP_RULES.has(w.ruleId ?? '') &&
        !(w.ruleId === 'AMP-001-ib-in-iz' && mainIds.has(w.focusId ?? ''))
    );
    expect(
      blockingElsewhere,
      `Unerwartete Befunde abseits der Hauptstränge:\n${blockingElsewhere.map((w) => `${w.ruleId}: ${w.message}`).join('\n')}`
    ).toEqual([]);
    assertFusesMatchVde(e);
  });

  it('Szenario 5 — Winter-Saison: hohe Lasten', () => {
    const nodes = [
      makeNode('b1', 'battery', { label: 'Batterie', capacity: 300, chemistry: 'LiFePO4' }),
      makeNode('i1', 'inverter', { label: 'Inverter', watts: 800, hasRcd: true }),
      makeNode('a1', 'consumer230v', { label: 'Heizlüfter', watts: 500, hours: 1 }),
      makeNode('c1', 'consumer', { label: 'Standheizung', watts: 80, hours: 4 }),
      makeNode('s1', 'solar', { label: 'Panel', watts: 200 }),
      makeNode('m1', 'mpptController', { label: 'MPPT', amps: 30 }),
      makeNode('g1', 'ground', { label: 'Massepunkt' }),
    ];
    const { nodes: n, edges: e, season } = runAutoWire(nodes, { season: 'winter' });

    expect(season).toBe('winter');

    assertZeroWarnings(n, e);
    assertFusesMatchVde(e);
  });

  it('Idempotenz: zweimaliges Auto-Wire erzeugt keine Duplikate und keine neuen Warnungen', () => {
    const nodes = [
      makeNode('b1', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      makeNode('s1', 'solar', { label: 'Panel', watts: 200 }),
      makeNode('c1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 4 }),
      makeNode('i1', 'inverter', { label: 'Inverter', watts: 900, hasRcd: true }),
      makeNode('a1', 'consumer230v', { label: 'Steckdose', watts: 300, hours: 1 }),
      makeNode('g1', 'ground', { label: 'Massepunkt' }),
    ];

    const first = runAutoWire(nodes);
    assertZeroWarnings(first.nodes, first.edges);
    const firstKeys = connectionKeys(first.edges);

    const second = runAutoWire(first.nodes, { userEdges: first.edges });
    assertZeroWarnings(second.nodes, second.edges);

    expect(second.nodes.length).toBe(first.nodes.length); // keine neuen Nodes
    expect(connectionKeys(second.edges).size).toBe(firstKeys.size); // keine Duplikate
    expect(connectionKeys(second.edges)).toEqual(firstKeys);
  });

  it('Nutzer-Kanten bleiben erhalten; Direktverbindung Batterie→Verbraucher wird über den Sicherungskasten geführt', () => {
    const nodes = [
      makeNode('b1', 'battery', { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4' }),
      makeNode('c1', 'consumer', { label: 'LED', watts: 20, hours: 2 }),
    ];
    const userEdge: Edge<CableEdgeData> = {
      id: 'user-edge-1',
      source: 'b1',
      target: 'c1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 2, crossSection: 2.5 },
    };

    const { edges } = runAutoWire(nodes, { userEdges: [userEdge] });

    expect(edges.some((e) => e.id === 'user-edge-1')).toBe(true); // bleibt erhalten
    const healed = edges.find((e) => e.id === 'user-edge-1');
    expect(healed?.target).toBe('c1');
    expect(healed?.source).not.toBe('b1'); // nicht mehr direkt an der Batterie

    // Keine doppelte Plus-Zuleitung zum Verbraucher
    const dupes = edges.filter(
      (e) => e.target === 'c1' && e.sourceHandle === 'plus' && e.targetHandle === 'plus'
    );
    expect(dupes.length).toBe(1);
  });

  it('Startzustand (Standard-Template): nach Auto-Wire null Warnungen', () => {
    const { nodes: n, edges: e } = runAutoWire(TEMPLATE_MINIMALIST.nodes, {
      userEdges: TEMPLATE_MINIMALIST.edges,
    });

    // Template-Kanten bleiben erhalten, Auto-Kanten kommen hinzu
    for (const ie of TEMPLATE_MINIMALIST.edges) {
      expect(e.some((x) => x.id === ie.id)).toBe(true);
    }
    // keine doppelten Verbindungen
    expect(connectionKeys(e).size).toBe(e.length);

    assertZeroWarnings(n, e);
    assertFusesMatchVde(e);
  });
});

function assertNoSafetyWarnings(nodes: Node[], edges: Edge<CableEdgeData>[]) {
  const { result } = renderHook(() => useLiveValidation(nodes, edges));
  // Erlaubt bleiben die oben begründeten Befunde (Datenlücken + die beiden
  // Dimensionierungs-Aussagen der Vorlagen) — alles andere muss leer sein.
  expect(
    result.current.filter((w) => w.category !== 'estimation' && !ALLOWED_DATA_GAP_RULES.has(w.ruleId ?? ''))
  ).toEqual([]);

  // fuseOffset ist ein Nutzer-Feld, das AutoWire nicht setzt. Bei Kanten mit
  // fuseSize aber ohne fuseOffset löst collectEdgeErrors den kritischen
  // Befund 'fuse-offset-missing' aus (S-03, R-004). Die Auto-Wire-Tests
  // testen die Verkabelungs-Logik, nicht die Nutzer-Eingabe von fuseOffset;
  // deshalb wird hier ein zulässiger Default (0,1 m ≤ 20 cm) angewendet.
  const edgesWithFuseOffset = edges.map((edge) => {
    if (edge.data?.fuseSize && edge.data?.fuseOffset === undefined && edge.data?.edgeDomain !== 'AC_230V') {
      return { ...edge, data: { ...edge.data, fuseOffset: 0.1 } };
    }
    return edge;
  });
  const edgeErrors: ReturnType<typeof collectEdgeErrors> = [];
  for (const edge of edgesWithFuseOffset) {
    edgeErrors.push(...getEdgeErrors(nodes, edgesWithFuseOffset, edge));
  }
  expect(edgeErrors).toEqual([]);
}

describe('Auto-Wire: Topologie-Heilung & reale Templates', () => {
  it('Szenario Minimalist-Template: Shunt-Bypass wird geheilt, Masse über Shunt', () => {
    const { nodes: n, edges: e } = runAutoWire(TEMPLATE_MINIMALIST.nodes, {
      userEdges: TEMPLATE_MINIMALIST.edges,
    });

    // Plus- und Minus-Schiene müssen getrennte Knoten sein (sonst Kurzschluss).
    const busbars = n.filter((x) => x.type === 'busbar');
    const plus = busbars.find((x) => x.data?.role === 'positive');
    const minus = busbars.find((x) => x.data?.role === 'negative');
    expect(busbars.length).toBeGreaterThanOrEqual(2);
    expect(plus).toBeDefined();
    expect(minus).toBeDefined();
    expect(plus!.id).not.toBe(minus!.id);
    expect(n.some((x) => x.type === 'shunt')).toBe(true);

    const house = n.find((x) => x.id === 'battery-1');
    const shunt = n.find((x) => x.type === 'shunt');
    expect(house).toBeDefined();
    expect(shunt).toBeDefined();

    const batteryMinusBypass = e.filter(
      (x) => x.source === 'battery-1' && x.sourceHandle === 'minus' && x.target !== shunt!.id
    );
    expect(batteryMinusBypass).toEqual([]);

    const groundFeed = e.find((x) => x.target === 'ground-1' && x.targetHandle === 'minus');
    expect(groundFeed?.source).toBe(shunt!.id);

    assertNoSafetyWarnings(n, e);
    assertFusesMatchVde(e);
  });

  it('Szenario Allrounder-Template: Plus/Minus-Busbars werden wiederverwendet (keine dritte Schiene)', () => {
    const { nodes: n, edges: e } = runAutoWire(TEMPLATE_ALLROUNDER.nodes, {
      userEdges: TEMPLATE_ALLROUNDER.edges,
    });

    expect(n.filter((x) => x.type === 'busbar').length).toBe(2);
    expect(n.some((x) => x.data.label === 'Main Busbar')).toBe(false);

    const dcdcMinus = e.some(
      (x) => x.source === 'starter-1' && x.target === 'charger-2' && x.sourceHandle === 'minus'
    );
    const dcdcPlus = e.some(
      (x) => x.source === 'starter-1' && x.target === 'charger-2' && x.sourceHandle === 'plus'
    );
    expect(dcdcPlus).toBe(true);
    expect(dcdcMinus).toBe(true);

    assertNoSafetyWarnings(n, e);
    assertFusesMatchVde(e);
  }, 15000);

  it('Szenario Autark-Template: Landstrom-RCD, Busbars wiederverwendet, kein Shunt-Bypass', () => {
    const { nodes: n, edges: e } = runAutoWire(TEMPLATE_AUTARK.nodes, {
      userEdges: TEMPLATE_AUTARK.edges,
    });

    const shore = n.find((x) => x.id === 'shore-1');
    expect(shore?.data.hasRcd).toBe(true);
    expect(n.filter((x) => x.type === 'busbar').length).toBe(2);
    expect(n.some((x) => x.data.label === 'Main Busbar')).toBe(false);

    // Das Template ist so ausgelegt, dass der worst-case Hauptstrang-
    // Betriebsstrom (WR-Eingang + DC-Lasten + Booster-Eingang, s.
    // AUDIT-Block in templates.ts) die 100-A-Hauptsicherung trägt. Deshalb
    // gilt hier die volle Prüfung — der Plan darf keine Sicherheitsbefunde
    // enthalten. (Frühere 900/1500-W-Auslegungen lagen über der Grenze,
    // weil der Booster-Eingangsstrom nicht gezählt wurde.)
    assertNoSafetyWarnings(n, e);
    assertFusesMatchVde(e);
  }, 15000);

  it('Inspektor-Länge an einer Auto-Kante überlebt den nächsten Auto-Wire-Lauf (AUDIT D3)', () => {
    // Gemeldeter Fehler: „wenn ich bei den 5 meter 2 meter eingebe und dann
    // auto wire drücke, springt er wieder auf 5 meter zurück.“ Dieser Test
    // geht exakt den UI-Pfad: verdrahten → handleChangeLength (Inspektor) →
    // verdrahten. Die Solar-Planungslänge von Auto-Wire beträgt 5 m.
    const plan = [
      makeNode('b1', 'battery', { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4' }),
      makeNode('s1', 'solar', { label: 'Panel', watts: 200 }),
      makeNode('m1', 'mpptController', { label: 'MPPT', amps: 30 }),
    ];
    const first = runAutoWire(plan);
    const solar = first.edges.find((edge) => edge.source === 's1' && edge.sourceHandle === 'plus');
    if (!solar) throw new Error('Auto-Wire muss eine Solar-Plus-Kante anlegen');
    expect(solar.data?.length).toBe(5);

    act(() => {
      usePlannerStore.getState().handleChangeLength(solar.id, 2);
    });
    expect(usePlannerStore.getState().edges.find((edge) => edge.id === solar.id)?.data?.length).toBe(2);

    act(() => {
      usePlannerStore.getState().autoWireSystem();
      usePlannerStore.getState().applyAutoWirePreview();
    });
    const after = usePlannerStore
      .getState()
      .edges.find((edge) => edge.source === 's1' && edge.sourceHandle === 'plus');
    expect(after?.data?.length, 'die eingegebenen 2 m müssen stehen bleiben').toBe(2);
    expect(after?.data?.autoWired, 'die Kante bleibt AutoWires Eigentum').toBe(true);

    // Und die Anlage bleibt danach warnungsfrei — die Länge ist kein Sonderfall.
    assertNoSafetyWarnings(usePlannerStore.getState().nodes, usePlannerStore.getState().edges);
  });

  it('Legacy-Laderegler (type charger) wird als MPPT wiederverwendet', () => {
    const nodes = [
      makeNode('b1', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      makeNode('s1', 'solar', { label: 'Panel', watts: 200 }),
      makeNode('ch1', 'charger', { label: 'PWM-Regler', amps: 30 }),
    ];
    const { nodes: n, edges: e } = runAutoWire(nodes);

    expect(n.filter((x) => x.type === 'mpptController')).toHaveLength(0);
    expect(n.filter((x) => x.type === 'charger')).toHaveLength(1);
    expect(e.some((x) => x.source === 's1' && x.target === 'ch1')).toBe(true);

    assertZeroWarnings(n, e);
    assertFusesMatchVde(e);
  });

  it('Zweite Aufbaubatterie wird parallel auf Schiene und Shunt gelegt, nicht als Starter missbraucht', () => {
    // V2: Die Parallelschaltung muss ERKLÄRT sein (bankId + bankTopology) —
    // AutoWire rät sie nicht mehr aus „gleiche Spannung, gleiche Chemie".
    const bank = { bankId: 'haus', bankTopology: 'parallel' };
    const nodes = [
      makeNode('b1', 'battery', { label: 'Batterie 1', capacity: 100, chemistry: 'LiFePO4', ...bank }),
      makeNode('b2', 'battery', { label: 'Batterie 2', capacity: 100, chemistry: 'LiFePO4', ...bank }),
      makeNode('c1', 'consumer', { label: 'LED', watts: 20, hours: 2 }),
    ];
    const { nodes: n, edges: e } = runAutoWire(nodes);

    expect(n.some((x) => x.data.label === 'Starterbatterie')).toBe(false);
    const shunt = n.find((x) => x.type === 'shunt');
    const mainSwitch = n.find((x) => x.type === 'mainSwitch');
    const busbar = n.find((x) => x.type === 'busbar');
    expect(shunt).toBeDefined();
    expect(mainSwitch).toBeDefined();
    expect(busbar).toBeDefined();

    expect(e.some((x) => x.source === 'b2' && x.target === mainSwitch!.id && x.sourceHandle === 'plus')).toBe(
      true
    );
    expect(e.some((x) => x.source === 'b2' && x.target === shunt!.id && x.sourceHandle === 'minus')).toBe(
      true
    );

    assertZeroWarnings(n, e);
    assertFusesMatchVde(e);
  });

  it('erkennt Startbatterie (ohne „er“) und legt keine zweite Starterbatterie an', () => {
    const nodes = [
      makeNode('b1', 'battery', { label: 'Aufbau', capacity: 200, chemistry: 'LiFePO4' }),
      makeNode('b2', 'battery', { label: 'Startbatterie', capacity: 90, chemistry: 'AGM' }),
      makeNode('d1', 'dcdcCharger', { label: 'Booster', amps: 30 }),
    ];
    const { nodes: n, edges: e } = runAutoWire(nodes);

    expect(n.filter((x) => x.type === 'battery')).toHaveLength(2);
    expect(n.some((x) => x.data.label === 'Starterbatterie')).toBe(false);
    expect(e.some((x) => x.source === 'b2' && x.target === 'd1' && x.sourceHandle === 'plus')).toBe(true);
    expect(e.some((x) => x.source === 'b2' && x.target === 'd1' && x.sourceHandle === 'minus')).toBe(true);

    assertZeroWarnings(n, e);
  });

  it('nutzt vorhandene AGM als Starter, wenn ein Ladebooster da ist', () => {
    const nodes = [
      makeNode('b1', 'battery', { label: 'Lithium', capacity: 200, chemistry: 'LiFePO4' }),
      makeNode('b2', 'battery', { label: 'Bord AGM', capacity: 80, chemistry: 'AGM' }),
      makeNode('d1', 'dcdcCharger', { label: 'Booster', amps: 30 }),
    ];
    const { nodes: n, edges: e } = runAutoWire(nodes);

    expect(n.filter((x) => x.type === 'battery')).toHaveLength(2);
    expect(e.some((x) => x.source === 'b2' && x.target === 'd1')).toBe(true);
    const shunt = n.find((x) => x.type === 'shunt');
    expect(e.some((x) => x.source === 'b2' && x.target === shunt?.id)).toBe(false);

    assertZeroWarnings(n, e);
  });

  it('legt gleichartige AGM-Batterien parallel, aber unterschiedliche Chemien nicht', () => {
    const nodes = [
      makeNode('b1', 'battery', { label: 'Lithium', capacity: 200, chemistry: 'LiFePO4' }),
      makeNode('b2', 'battery', { label: 'AGM Reserve', capacity: 80, chemistry: 'AGM' }),
      makeNode('c1', 'consumer', { label: 'LED', watts: 20, hours: 2 }),
    ];
    const { nodes: n, edges: e } = runAutoWire(nodes);

    expect(n.some((x) => x.data.label === 'Starterbatterie')).toBe(false);
    // LiFePO4 + AGM am selben Bus ist fachlich unzulässig (andere Ladespannung).
    // Die AGM-Remote-Batterie wird deshalb NICHT auf die 12-V-Sammelschiene
    // gelegt, statt eine gefährliche Mischchemie-Parallelschaltung zu bauen.
    const shunt = n.find((x) => x.type === 'shunt');
    const busbar = n.find((x) => x.type === 'busbar');
    expect(e.some((x) => x.source === 'b2' && x.target === busbar!.id && x.sourceHandle === 'plus')).toBe(
      false
    );
    expect(e.some((x) => x.source === 'b2' && x.target === shunt!.id && x.sourceHandle === 'minus')).toBe(
      false
    );
  });

  it('erzeugt bei nur Startbatterie + Booster eine Aufbaubatterie (keine zweite Starterbatterie)', () => {
    const nodes = [
      makeNode('b1', 'battery', { label: 'Startbatterie', capacity: 80, chemistry: 'AGM' }),
      makeNode('d1', 'dcdcCharger', { label: 'Booster', amps: 30 }),
    ];
    const { nodes: n } = runAutoWire(nodes);
    const batteries = n.filter((x) => x.type === 'battery');
    // Ein Booster braucht eine getrennte Aufbaubatterie; er darf nicht auf
    // dieselbe Schiene wie die einzige Starterbatterie verdrahtet werden.
    expect(batteries).toHaveLength(2);
    expect(batteries.some((x) => String(x.data?.label ?? '').match(/start/i))).toBe(true);
    expect(batteries.some((x) => !String(x.data?.label ?? '').match(/start/i))).toBe(true);
  });

  it('Unterdimensionierte Nutzer-Sicherung wird angehoben', () => {
    const nodes = [
      makeNode('b1', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      makeNode('c1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 4 }),
    ];
    const userEdge: Edge<CableEdgeData> = {
      id: 'tiny-fuse',
      source: 'b1',
      target: 'c1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 3, crossSection: 1.5, fuseSize: 1 },
    };
    const { edges } = runAutoWire(nodes, { userEdges: [userEdge] });
    const healed = edges.find((x) => x.id === 'tiny-fuse');
    expect(healed?.data?.fuseSize).toBeGreaterThan(1);
    expect(healed?.data?.fuseSize).toBeGreaterThanOrEqual(60 / 12.8);
  });

  it('lange abgesicherte Batterie-Leitung erzeugt keine 20cm-Warnung', () => {
    const errors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 5, fuseSize: 60, crossSection: 16 },
      I: 30,
      maxFuse: 63,
      isPlus: true,
      sourceNodeType: 'battery',
      length: 5,
      totalDropPercentage: 1,
    });
    expect(errors.filter((err) => err.message.includes('20cm'))).toEqual([]);
  });

  it('unabgesicherte lange Batterie-Leitung warnt weiterhin (20cm-Regel)', () => {
    const errors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 5, crossSection: 16 },
      I: 30,
      maxFuse: 63,
      isPlus: true,
      sourceNodeType: 'battery',
      length: 5,
      totalDropPercentage: 1,
    });
    expect(errors.some((err) => err.message.includes('20cm'))).toBe(true);
  });

  it('20cm-Regel gilt auch, wenn die Batterie ZIEL der Leitung ist (Bug 18)', () => {
    // z. B. Laderegler → Batterie: Die Batterie kann über eine ungesicherte
    // Ladeleitung Kurzschlussstrom in ein defektes Kabel liefern.
    const errors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 5, crossSection: 16 },
      I: 30,
      maxFuse: 63,
      isPlus: true,
      targetNodeType: 'battery',
      length: 5,
      totalDropPercentage: 1,
    });
    expect(errors.some((err) => err.message.includes('20cm'))).toBe(true);
  });

  it('fuseSize=0 löst weder „Sicherung zu klein“ noch „Sicherung zu groß“ aus (Bug 7)', () => {
    // 0 ist falsy → die Kante fällt in den „Sicherung fehlt?“-Zweig; der
    // Vergleich `fuseSize < I` darf für 0 nie laufen. Regressionstest für
    // die behauptete, aber nicht reproduzierbare Fehlermeldung.
    const errors = collectEdgeErrors({
      edgeDomain: 'DC_12V',
      data: { length: 3, crossSection: 4, fuseSize: 0 },
      I: 30,
      maxFuse: 25,
      isPlus: true,
      sourceNodeType: 'consumer',
      length: 3,
      totalDropPercentage: 1,
    });
    expect(errors.some((err) => err.message.includes('zu klein'))).toBe(false);
    expect(errors.some((err) => err.message.includes('zu groß'))).toBe(false);
  });

  it('AC-Kante mit hohem Spannungsfall meldet Gesamt-Drop (Bug 10)', () => {
    const errors = collectEdgeErrors({
      edgeDomain: 'AC_230V',
      data: { length: 50, crossSection: 1.5 },
      I: 10,
      maxFuse: 0,
      isPlus: true,
      length: 50,
      totalDropPercentage: 5,
    });
    expect(errors.some((err) => err.message.includes('Gesamt-Drop'))).toBe(true);
  });
});

/* ────────────────────────────────────────────────────────────────────────────
 * M11-1-Regression: autoWireSystem darf kein zusätzliches Re-Layout fahren.
 *
 * performAutoWiring() beendet intern mit applyFlowLayout() (autoWired-Flags
 * gesetzt, nur neu erzeugte Nodes wandern in die Fluß-Spalten). Der Store
 * durfte danach nicht erneut getLayoutedElements() über ALLE Nodes laufen
 * lassen — das hat manuell platzierte Bauteile bei jedem Klick auf
 * „Automatisch verbinden" zurück ins Raster gesogen und die eigene Anordnung
 * zerstört.
 * ──────────────────────────────────────────────────────────────────────────── */
describe('autoWireSystem: erhält die manuelle Node-Position', () => {
  it('verschiebt vorhandene Nodes nicht und legt nur neue an', () => {
    const placed = (id: string, type: string, x: number, y: number): Node => ({
      id,
      type,
      position: { x, y },
      data: { label: type },
    });
    const nodes = [
      placed('b1', 'battery', 640, -160),
      placed('s1', 'solar', 80, 240),
      placed('i1', 'inverter', 960, 320),
    ];
    nodes[0]!.data = { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' };
    nodes[1]!.data = { label: 'Solar', watts: 400 };
    nodes[2]!.data = { label: 'Wechselrichter', watts: 2000 };

    const { nodes: after } = runAutoWire(nodes);

    const byId = new Map(after.map((n) => [n.id, n]));
    for (const before of nodes) {
      expect(byId.get(before.id)!.position, `${before.id} wurde verschoben`).toEqual(before.position);
    }
    // Kanten wurden erzeugt, ohne die bestehenden Nodes zu verrücken:
    expect(after.length, 'Auto-Wire soll keine Nodes verschieben, aber verdrahten').toBeGreaterThanOrEqual(
      nodes.length
    );
  });
});

/* ────────────────────────────────────────────────────────────────────────────
 * M11-1-Regression: applyTemplate ist ein reines Elektrik-Template und darf
 * den Wasserplan nicht stillschweigend leeren (früher: waterNodes/
 * waterEdges: [] im gleichen set()-Aufruf — Datenverlust, nur über Undo
 * wiederherstellbar).
 * ──────────────────────────────────────────────────────────────────────────── */
describe('applyTemplate: lässt den Wasserplan unberührt', () => {
  it('überschreibt nur nodes/edges, waterNodes/waterEdges bleiben erhalten', () => {
    const waterNode: Node = {
      id: 'w-tank',
      type: 'freshWaterTank',
      position: { x: 10, y: 10 },
      data: { label: 'Frischwassertank', capacity: 100 },
    };
    const waterEdge: Edge = {
      id: 'w-pipe',
      source: 'w-tank',
      target: 'w-pump',
      data: { pipeType: 'fresh' },
    };
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: [],
      edges: [],
      waterNodes: [waterNode],
      waterEdges: [waterEdge],
      selectedNodes: [],
      selectedEdges: [],
    });

    act(() => {
      usePlannerStore.getState().applyTemplate('allrounder');
    });

    const state = usePlannerStore.getState();
    expect(state.nodes.length, 'Template soll Elektrik befüllen').toBeGreaterThan(0);
    expect(state.waterNodes).toEqual([waterNode]);
    expect(state.waterEdges).toEqual([waterEdge]);
  });

  it('wechselt aus viewMode water auf electric und erhält waterNodes/waterEdges', () => {
    const waterNode: Node = {
      id: 'w-tank-2',
      type: 'freshWaterTank',
      position: { x: 10, y: 10 },
      data: { label: 'Frischwassertank', capacity: 100 },
    };
    const waterEdge: Edge = {
      id: 'w-pipe-2',
      source: 'w-tank-2',
      target: 'w-pump-2',
      data: { pipeType: 'fresh' },
    };
    usePlannerStore.setState({
      viewMode: 'water',
      planView: 'detail',
      nodes: [],
      edges: [],
      waterNodes: [waterNode],
      waterEdges: [waterEdge],
      selectedNodes: [],
      selectedEdges: [],
    });

    let applied = false;
    act(() => {
      applied = usePlannerStore.getState().applyTemplate('allrounder');
    });

    const state = usePlannerStore.getState();
    expect(applied).toBe(true);
    expect(state.viewMode).toBe('electric');
    expect(state.planView).toBe('detail');
    expect(state.nodes.length).toBeGreaterThan(0);
    expect(state.waterNodes).toEqual([waterNode]);
    expect(state.waterEdges).toEqual([waterEdge]);
  });

  it('wechselt aus planView circuits auf detail und behält single-line bei', () => {
    usePlannerStore.setState({
      viewMode: 'electric',
      planView: 'circuits',
      nodes: [],
      edges: [],
    });

    act(() => {
      expect(usePlannerStore.getState().applyTemplate('minimalist')).toBe(true);
    });
    expect(usePlannerStore.getState().viewMode).toBe('electric');
    expect(usePlannerStore.getState().planView).toBe('detail');

    usePlannerStore.setState({
      viewMode: 'electric',
      planView: 'single-line',
    });

    act(() => {
      expect(usePlannerStore.getState().applyTemplate('allrounder')).toBe(true);
    });
    expect(usePlannerStore.getState().viewMode).toBe('electric');
    expect(usePlannerStore.getState().planView).toBe('single-line');
  });

  it('ändert viewMode und planView nicht bei abgelehntem applyTemplate (readOnlyShare, unbekannte ID, fixierte Leitung)', () => {
    // 1) readOnlyShare
    usePlannerStore.setState({
      readOnlyShare: true,
      viewMode: 'water',
      planView: 'circuits',
      nodes: [],
      edges: [],
    });
    act(() => {
      expect(usePlannerStore.getState().applyTemplate('allrounder')).toBe(false);
    });
    expect(usePlannerStore.getState().viewMode).toBe('water');
    expect(usePlannerStore.getState().planView).toBe('circuits');

    // 2) unbekannte Template-ID
    usePlannerStore.setState({
      readOnlyShare: false,
      viewMode: 'water',
      planView: 'circuits',
    });
    act(() => {
      expect(usePlannerStore.getState().applyTemplate('non-existent-template')).toBe(false);
    });
    expect(usePlannerStore.getState().viewMode).toBe('water');
    expect(usePlannerStore.getState().planView).toBe('circuits');

    // 3) fixierte Leitung im aktuellen Plan
    usePlannerStore.setState({
      readOnlyShare: false,
      viewMode: 'water',
      planView: 'circuits',
      nodes: [
        { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
        { id: 'c1', type: 'consumer', position: { x: 200, y: 0 }, data: { label: 'Licht', watts: 20 } },
      ],
      edges: [
        {
          id: 'e-locked',
          source: 'b1',
          target: 'c1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { intent: 'locked', length: 1, crossSection: 2.5 },
        },
      ],
    });
    act(() => {
      expect(usePlannerStore.getState().applyTemplate('allrounder')).toBe(false);
    });
    expect(usePlannerStore.getState().viewMode).toBe('water');
    expect(usePlannerStore.getState().planView).toBe('circuits');
  });

  describe('handleChangeFuseType / handleChangeFuseOffset (AUDIT ELE-004/DOM-002)', () => {
    const edge: Edge<CableEdgeData> = {
      id: 'e1',
      source: 'n1',
      target: 'n2',
      data: { fuseSize: 100 },
    };

    beforeEach(() => {
      usePlannerStore.setState({ edges: [edge], waterEdges: [] });
    });

    it('setzt und tauscht eine bekannte Bauform (DOM-002)', () => {
      act(() => {
        usePlannerStore.getState().handleChangeFuseType('e1', 'mrbf');
      });
      expect(usePlannerStore.getState().edges[0]!.data?.fuseType).toBe('mrbf');
      act(() => {
        usePlannerStore.getState().handleChangeFuseType('e1', 'classT');
      });
      expect(usePlannerStore.getState().edges[0]!.data?.fuseType).toBe('classT');
    });

    it('lehnt unbekannte Bauform-Strings defensiv ab (Zustand unverändert)', () => {
      act(() => {
        usePlannerStore.getState().handleChangeFuseType('e1', 'mrbf');
      });
      act(() => {
        usePlannerStore.getState().handleChangeFuseType('e1', 'klingeldraht');
      });
      expect(usePlannerStore.getState().edges[0]!.data?.fuseType).toBe('mrbf');
    });

    it('undefined löscht die Bauform wieder (Feld zurücksetzen)', () => {
      act(() => {
        usePlannerStore.getState().handleChangeFuseType('e1', 'ato');
      });
      act(() => {
        usePlannerStore.getState().handleChangeFuseType('e1', undefined);
      });
      expect(usePlannerStore.getState().edges[0]!.data?.fuseType).toBeUndefined();
    });

    /** AUDIT DOM-001: AC-Schutzorgan an AC-Kanten pflegen. */
    it('handleChangeAcProtection setzt, tauscht und löscht das AC-Schutzorgan (DOM-001)', () => {
      usePlannerStore.setState({
        edges: [{ id: 'e1', source: 'n1', target: 'n2', data: { edgeDomain: 'AC_230V', fuseSize: 16 } }],
      });
      act(() => {
        usePlannerStore.getState().handleChangeAcProtection('e1', {
          kind: 'mcb',
          characteristic: 'B',
          breakingCapacityKA: 6,
        });
      });
      expect(usePlannerStore.getState().edges[0]!.data?.acProtection).toEqual({
        kind: 'mcb',
        characteristic: 'B',
        breakingCapacityKA: 6,
      });
      act(() => {
        usePlannerStore.getState().handleChangeAcProtection('e1', {
          kind: 'rcbo',
          characteristic: 'C',
          breakingCapacityKA: 10,
        });
      });
      expect(usePlannerStore.getState().edges[0]!.data?.acProtection?.kind).toBe('rcbo');
      act(() => {
        usePlannerStore.getState().handleChangeAcProtection('e1', undefined);
      });
      expect(usePlannerStore.getState().edges[0]!.data?.acProtection).toBeUndefined();
      // Undo-Sicherheit: Wert ist im History-Snapshot.
      expect(usePlannerStore.getState().canUndo).toBe(true);
    });

    it('fuseOffset: negative oder nicht-endliche Werte ändern den Zustand nicht (ELE-004)', () => {
      act(() => {
        usePlannerStore.getState().handleChangeFuseOffset('e1', 0.15);
      });
      expect(usePlannerStore.getState().edges[0]!.data?.fuseOffset).toBe(0.15);
      act(() => {
        usePlannerStore.getState().handleChangeFuseOffset('e1', -0.5);
        usePlannerStore.getState().handleChangeFuseOffset('e1', Number.NaN);
      });
      expect(usePlannerStore.getState().edges[0]!.data?.fuseOffset).toBe(0.15);
    });
  });

  describe('Wasser-Modus-Negativregeln über den Store (AUDIT Verbindungsregeln)', () => {
    const wn = (id: string, type: string): Node => ({ id, type, position: { x: 0, y: 0 }, data: {} });

    it('Grauwasser-Rückfluss aus Tank, Spüle und Dusche wird über isValidConnection und onConnect blockiert', () => {
      const blockedPairs: Array<readonly [string, string, string, string]> = [
        ['gray', 'grayWaterTank', 'sink', 'sink'],
        ['gray', 'grayWaterTank', 'fresh', 'freshWaterTank'],
        ['gray', 'grayWaterTank', 'pump', 'pump'],
        ['sink', 'sink', 'pump', 'pump'],
        ['sink', 'sink', 'shower', 'shower'],
        ['shower', 'shower', 'boiler', 'boiler'],
        ['shower', 'shower', 'fresh', 'freshWaterTank'],
      ];

      for (const [srcId, srcType, tgtId, tgtType] of blockedPairs) {
        usePlannerStore.setState({
          viewMode: 'water',
          waterNodes: [wn(srcId, srcType), wn(tgtId, tgtType)],
          waterEdges: [],
          waterWarning: null,
        });
        expect(
          usePlannerStore.getState().isValidConnection({
            source: srcId,
            target: tgtId,
            sourceHandle: 'out',
            targetHandle: 'in',
          }),
          `${srcType} -> ${tgtType}`
        ).toBe(false);

        act(() => {
          usePlannerStore
            .getState()
            .onConnect({ source: srcId, target: tgtId, sourceHandle: 'out', targetHandle: 'in' });
        });
        expect(usePlannerStore.getState().waterEdges, `${srcType} -> ${tgtType}`).toEqual([]);
        expect(usePlannerStore.getState().waterWarning).toBeNull();
      }
    });

    it('Spüle, Dusche und Grauwassertank dürfen über onConnect in einen Grauwassertank führen', () => {
      usePlannerStore.setState({
        viewMode: 'water',
        waterNodes: [
          wn('sink', 'sink'),
          wn('shower', 'shower'),
          wn('gray1', 'grayWaterTank'),
          wn('gray2', 'grayWaterTank'),
        ],
        waterEdges: [],
      });

      act(() => {
        usePlannerStore
          .getState()
          .onConnect({ source: 'sink', target: 'gray1', sourceHandle: 'out', targetHandle: 'in' });
        usePlannerStore
          .getState()
          .onConnect({ source: 'shower', target: 'gray1', sourceHandle: 'out', targetHandle: 'in' });
        usePlannerStore
          .getState()
          .onConnect({ source: 'gray1', target: 'gray2', sourceHandle: 'out', targetHandle: 'in' });
      });

      expect(usePlannerStore.getState().waterEdges).toHaveLength(3);
    });

    it('Pumpe → Spüle ohne Accumulator: Hinweis wird gesetzt (Kat. A, Level: Info)', () => {
      usePlannerStore.setState({
        viewMode: 'water',
        waterNodes: [wn('pump1', 'pump'), wn('sink1', 'sink')],
        waterEdges: [],
      });
      act(() => {
        usePlannerStore
          .getState()
          .onConnect({ source: 'pump1', target: 'sink1', sourceHandle: 'out', targetHandle: 'in' });
      });
      expect(usePlannerStore.getState().waterEdges.length).toBe(1);
      expect(usePlannerStore.getState().waterWarning).toContain('Accumulator');
    });

    it('Pumpe → Spüle: erneutes Auslösen setzt den 5000-ms-Timer zurück statt die neue Warnung frühzeitig zu löschen', () => {
      vi.useFakeTimers();
      try {
        usePlannerStore.setState({
          viewMode: 'water',
          waterNodes: [wn('pump1', 'pump'), wn('sink1', 'sink'), wn('sink2', 'sink')],
          waterEdges: [],
        });

        act(() => {
          usePlannerStore
            .getState()
            .onConnect({ source: 'pump1', target: 'sink1', sourceHandle: 'out', targetHandle: 'in' });
        });
        expect(usePlannerStore.getState().waterWarning).toContain('Accumulator');

        vi.advanceTimersByTime(3000);
        expect(usePlannerStore.getState().waterWarning).toContain('Accumulator');

        const edgeId = usePlannerStore.getState().waterEdges[0]!.id;
        act(() => {
          usePlannerStore.getState().reconnectEdge(edgeId, {
            source: 'pump1',
            target: 'sink2',
            sourceHandle: 'out',
            targetHandle: 'in',
          });
        });
        expect(usePlannerStore.getState().waterWarning).toContain('Accumulator');

        // 2500 ms nach dem zweiten Trigger (5500 ms nach dem ersten): alter Timer darf nicht löschen.
        vi.advanceTimersByTime(2500);
        expect(usePlannerStore.getState().waterWarning).toContain('Accumulator');

        // Nach insgesamt 5000 ms seit dem zweiten Trigger wird die Warnung gelöscht.
        vi.advanceTimersByTime(2500);
        expect(usePlannerStore.getState().waterWarning).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('superseded 5000 ms timer does not clear a newer waterWarning', () => {
      vi.useFakeTimers();
      try {
        usePlannerStore.setState({
          viewMode: 'water',
          waterNodes: [wn('pump1', 'pump'), wn('sink1', 'sink')],
          waterEdges: [],
        });

        act(() => {
          usePlannerStore
            .getState()
            .onConnect({ source: 'pump1', target: 'sink1', sourceHandle: 'out', targetHandle: 'in' });
        });
        expect(usePlannerStore.getState().waterWarning).toContain('Accumulator');

        vi.advanceTimersByTime(2000);
        act(() => {
          usePlannerStore.getState().setWaterWarning('Neuere Wasser-Warnung');
        });

        vi.advanceTimersByTime(4000);
        expect(usePlannerStore.getState().waterWarning).toBe('Neuere Wasser-Warnung');
      } finally {
        vi.useRealTimers();
      }
    });

    it('clears waterWarning and pending timer on mode, planView, share, and plan transitions', () => {
      vi.useFakeTimers();
      try {
        const triggerTimedWarning = () => {
          usePlannerStore.setState({
            viewMode: 'water',
            planView: 'detail',
            readOnlyShare: false,
            readOnlySharePlan: null,
            readOnlyShareBackup: null,
            waterNodes: [wn('pump1', 'pump'), wn('sink1', 'sink')],
            waterEdges: [],
          });
          act(() => {
            usePlannerStore
              .getState()
              .onConnect({ source: 'pump1', target: 'sink1', sourceHandle: 'out', targetHandle: 'in' });
          });
          expect(usePlannerStore.getState().waterWarning).toContain('Accumulator');
        };

        // 1. setViewMode
        triggerTimedWarning();
        act(() => {
          usePlannerStore.getState().setViewMode('electric');
        });
        expect(usePlannerStore.getState().waterWarning).toBeNull();
        act(() => {
          usePlannerStore.getState().setWaterWarning('Bleibt erhalten');
        });
        vi.advanceTimersByTime(6000);
        expect(usePlannerStore.getState().waterWarning).toBe('Bleibt erhalten');

        // 2. setPlanView
        triggerTimedWarning();
        act(() => {
          usePlannerStore.getState().setPlanView('single-line');
        });
        expect(usePlannerStore.getState().waterWarning).toBeNull();

        // 3. enterReadOnlyShare (even when shared plan opens directly in water mode)
        triggerTimedWarning();
        act(() => {
          usePlannerStore.getState().enterReadOnlyShare({
            viewMode: 'water',
            season: 'summer',
            nodes: [],
            edges: [],
            waterNodes: [],
            waterEdges: [],
          });
        });
        expect(usePlannerStore.getState().viewMode).toBe('water');
        expect(usePlannerStore.getState().waterWarning).toBeNull();

        // 4. exitReadOnlyShare
        act(() => {
          usePlannerStore.getState().setWaterWarning('Share-Warnung', 5000);
        });
        act(() => {
          usePlannerStore.getState().exitReadOnlyShare();
        });
        expect(usePlannerStore.getState().waterWarning).toBeNull();

        // 5. promoteReadOnlyShareToEditable
        triggerTimedWarning();
        act(() => {
          usePlannerStore.getState().enterReadOnlyShare({
            viewMode: 'water',
            season: 'summer',
            nodes: [],
            edges: [],
            waterNodes: [],
            waterEdges: [],
          });
          usePlannerStore.getState().setWaterWarning('Share-Warnung', 5000);
        });
        act(() => {
          usePlannerStore.getState().promoteReadOnlyShareToEditable();
        });
        expect(usePlannerStore.getState().waterWarning).toBeNull();

        // 6. clearPlan
        triggerTimedWarning();
        act(() => {
          usePlannerStore.getState().clearPlan();
        });
        expect(usePlannerStore.getState().waterWarning).toBeNull();

        // 7. importProject
        triggerTimedWarning();
        act(() => {
          usePlannerStore.getState().importProject({
            viewMode: 'water',
            season: 'winter',
            nodes: [],
            edges: [],
            waterNodes: [],
            waterEdges: [],
          });
        });
        expect(usePlannerStore.getState().viewMode).toBe('water');
        expect(usePlannerStore.getState().waterWarning).toBeNull();

        // 8. applyTemplate
        triggerTimedWarning();
        act(() => {
          usePlannerStore.getState().applyTemplate('minimalist');
        });
        expect(usePlannerStore.getState().viewMode).toBe('electric');
        expect(usePlannerStore.getState().waterWarning).toBeNull();

        // 9. applyCustomPlan (with and without explicit edges)
        triggerTimedWarning();
        act(() => {
          usePlannerStore.getState().applyCustomPlan(TEMPLATE_MINIMALIST.nodes, {
            edges: TEMPLATE_MINIMALIST.edges,
          });
        });
        expect(usePlannerStore.getState().waterWarning).toBeNull();

        triggerTimedWarning();
        act(() => {
          usePlannerStore.getState().applyCustomPlan(TEMPLATE_MINIMALIST.nodes);
        });
        expect(usePlannerStore.getState().waterWarning).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('Solar-Modul → Batterie direkt bleibt im Produktivpfad blockiert (ELE-002-Store-Beweis)', () => {
      const en = (id: string, type: string): Node => ({ id, type, position: { x: 0, y: 0 }, data: {} });
      usePlannerStore.setState({
        viewMode: 'electric',
        nodes: [en('sol', 'solar'), en('bat', 'battery')],
        edges: [],
      });
      const ok = usePlannerStore.getState().isValidConnection({
        source: 'sol',
        target: 'bat',
        sourceHandle: 'plus',
        targetHandle: 'plus',
      });
      expect(ok).toBe(false);
    });
  });
});
