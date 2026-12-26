import type React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { usePlannerStore } from './usePlannerStore';
import { type Node, type Edge } from '@xyflow/react';
import { collidingNodeIds } from '../components/planner/utils/collision';

// Mock the layout utility so Auto-Layout-Aufrufe im Store deterministisch
// bleiben (kein echtes Layout im Test). Partieller Mock: `addNode` prüft
// seit dem Nachtest-Fix Überlappungen über `collision.ts`, das
// `getNodeLayoutSize` aus demselben Modul liest — die echte Funktion
// bleibt dafür erhalten.
vi.mock('../components/planner/utils/layout', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/planner/utils/layout')>();
  return {
    ...actual,
    getLayoutedElements: vi.fn((nodes: Node[], edges: Edge[]) => ({ nodes, edges })),
  };
});

// Lokale Fixtures (die früheren initialNodes/initialEdges aus
// planner/constants waren toter Code und wurden entfernt).
const initialNodes: Node[] = [
  {
    id: 'battery',
    type: 'battery',
    position: { x: 100, y: 100 },
    data: { capacity: 100, chemistry: 'LiFePO4' },
  },
  {
    id: 'fuse-box',
    type: 'fuse',
    position: { x: 400, y: 100 },
    data: { label: 'Sicherungskasten', rating: 100 },
  },
  { id: 'consumer-1', type: 'consumer', position: { x: 700, y: 50 }, data: { watts: 60, hours: 12 } },
];
const initialEdges: Edge[] = [
  {
    id: 'e-battery-fuse',
    source: 'battery',
    target: 'fuse-box',
    sourceHandle: 'plus',
    targetHandle: 'plus',
    type: 'cableEdge',
    data: { length: 0.2, crossSection: 6, fuseSize: 5 },
  },
  {
    id: 'e-fuse-consumer',
    source: 'fuse-box',
    target: 'consumer-1',
    sourceHandle: 'plus',
    targetHandle: 'plus',
    type: 'cableEdge',
    data: { length: 3, crossSection: 2.5, fuseSize: 5 },
  },
];

describe('usePlannerStore', () => {
  beforeEach(() => {
    // Reset store state before each test
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: initialNodes,
      edges: initialEdges,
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
    });
  });

  describe('Initialization and Basic State', () => {
    it('should initialize with default values', () => {
      const { result } = renderHook(() => usePlannerStore());
      expect(result.current.viewMode).toBe('electric');
      expect(result.current.nodes).toEqual(initialNodes);
      expect(result.current.edges).toEqual(initialEdges);
      expect(result.current.waterNodes).toEqual([]);
      expect(result.current.waterEdges).toEqual([]);
      expect(result.current.season).toBe('summer');
      expect(result.current.waterWarning).toBeNull();
      expect(result.current.firstTappedHandle).toBeNull();
      expect(result.current.selectedNodes).toEqual([]);
      expect(result.current.selectedEdges).toEqual([]);
    });

    it('should set view mode', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setViewMode('water');
      });
      expect(result.current.viewMode).toBe('water');
    });

    it('clears stale selection and handle tap state on a view-tab change', () => {
      const selected = { ...initialNodes[0]!, selected: true };
      usePlannerStore.setState({
        nodes: [selected, ...initialNodes.slice(1)],
        selectedNodes: [selected],
        selectedEdges: [{ id: 'e1', source: 'battery', target: 'consumer' }],
        highlightedNodeId: 'battery',
        highlightedEdgeId: 'e1',
        firstTappedHandle: { nodeId: 'battery', handleId: 'plus', handleType: 'source' },
      });
      const { result } = renderHook(() => usePlannerStore());

      act(() => result.current.setViewMode('water'));
      expect(result.current.viewMode).toBe('water');
      expect(result.current.selectedNodes).toEqual([]);
      expect(result.current.selectedEdges).toEqual([]);
      expect(result.current.highlightedNodeId).toBeNull();
      expect(result.current.highlightedEdgeId).toBeNull();
      expect(result.current.firstTappedHandle).toBeNull();
    });

    it('restores the saved view mode when importing a project', () => {
      const applied = usePlannerStore.getState().importProject({
        viewMode: 'water',
        season: 'winter',
        nodes: [],
        edges: [],
        waterNodes: [],
        waterEdges: [],
      });

      expect(applied).toBe(true);
      expect(usePlannerStore.getState().viewMode).toBe('water');
      expect(usePlannerStore.getState().season).toBe('winter');
    });

    it('should set season', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setSeason('winter');
      });
      expect(result.current.season).toBe('winter');
    });
  });

  describe('Handle Interactions', () => {
    it('should set first tapped handle', () => {
      const { result } = renderHook(() => usePlannerStore());
      const handle = { nodeId: '1', handleId: 'a', handleType: 'source' };
      act(() => {
        result.current.setFirstTappedHandle(handle);
      });
      expect(result.current.firstTappedHandle).toEqual(handle);
    });

    it('should set first tapped handle via function', () => {
      const { result } = renderHook(() => usePlannerStore());
      const handle1 = { nodeId: '1', handleId: 'a', handleType: 'source' };
      const handle2 = { nodeId: '2', handleId: 'b', handleType: 'target' };

      act(() => {
        result.current.setFirstTappedHandle(handle1);
      });

      act(() => {
        result.current.setFirstTappedHandle(() => handle2);
      });

      expect(result.current.firstTappedHandle).toEqual(handle2);
    });
  });

  describe('Selection Management', () => {
    it('should set selected nodes and edges', () => {
      const { result } = renderHook(() => usePlannerStore());
      const mockNodes = [{ id: '1', type: 'custom', position: { x: 0, y: 0 }, data: {} }];
      const mockEdges = [{ id: 'e1', source: '1', target: '2' }];

      act(() => {
        result.current.setSelectedNodes(mockNodes);
        result.current.setSelectedEdges(mockEdges);
      });

      expect(result.current.selectedNodes).toEqual(mockNodes);
      expect(result.current.selectedEdges).toEqual(mockEdges);
    });
  });

  describe('Hover Highlighting', () => {
    it('defaults highlight ids to null', () => {
      const { result } = renderHook(() => usePlannerStore());
      expect(result.current.highlightedNodeId).toBeNull();
      expect(result.current.highlightedEdgeId).toBeNull();
    });

    it('sets and clears the highlighted node id', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setHighlightedNodeId('battery');
      });
      expect(result.current.highlightedNodeId).toBe('battery');

      act(() => {
        result.current.setHighlightedNodeId(null);
      });
      expect(result.current.highlightedNodeId).toBeNull();
    });

    it('sets and clears the highlighted edge id', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setHighlightedEdgeId('e1');
      });
      expect(result.current.highlightedEdgeId).toBe('e1');

      act(() => {
        result.current.setHighlightedEdgeId(null);
      });
      expect(result.current.highlightedEdgeId).toBeNull();
    });
  });

  describe('Trunk Mode', () => {
    it('defaults to off and can be toggled', () => {
      const { result } = renderHook(() => usePlannerStore());
      expect(result.current.trunkMode).toBe(false);

      act(() => {
        result.current.setTrunkMode(true);
      });
      expect(result.current.trunkMode).toBe(true);
    });
  });

  describe('guidedMode (nur noch Persistenz-Feld)', () => {
    /**
     * Nutzer-Entscheidung 2026-11-06: Die Schrittleiste ist entfallen. Das Feld
     * bleibt, weil `store/slices/persistence.ts` (DO-NOT-TOUCH) es beim
     * Migrieren gespeicherter Pläne liest und schreibt. Es steuert keine
     * Oberfläche mehr — der Default ist `false`, damit Altbestand ohne Angabe
     * nicht wie ein aktiver Modus aussieht.
     */
    it('ist standardmäßig aus und bleibt für gespeicherte Pläne setzbar', () => {
      const { result } = renderHook(() => usePlannerStore());
      expect(result.current.guidedMode).toBe(false);

      act(() => {
        result.current.setGuidedMode(true);
      });
      expect(result.current.guidedMode).toBe(true);

      act(() => {
        result.current.setGuidedMode(false);
      });
      expect(result.current.guidedMode).toBe(false);
    });
  });

  describe('Detailgrad', () => {
    it('zeigt standardmäßig die volle Karte und lässt sich umschalten', () => {
      const { result } = renderHook(() => usePlannerStore());
      expect(result.current.detailLevel).toBe('detail');

      act(() => {
        result.current.setDetailLevel('overview');
      });
      expect(result.current.detailLevel).toBe('overview');

      act(() => {
        result.current.setDetailLevel('detail');
      });
      expect(result.current.detailLevel).toBe('detail');
    });
  });

  describe('Nodes and Edges Management', () => {
    it('should handle onNodesChange', () => {
      const { result } = renderHook(() => usePlannerStore());
      const initialNodeCount = result.current.nodes.length;

      const newNode = {
        id: 'test-node',
        type: 'battery',
        position: { x: 10, y: 10 },
        data: { label: 'Test' },
      };
      act(() => {
        result.current.setNodes([...result.current.nodes, newNode]);
      });

      expect(result.current.nodes.length).toBe(initialNodeCount + 1);

      const change = { type: 'remove', id: 'test-node' };
      act(() => {
        // @ts-expect-error bewusst Rohform ohne reactflow-Typen getestet — das Shape matcht
        result.current.onNodesChange([change]);
      });

      expect(result.current.nodes.length).toBe(initialNodeCount);
    });

    it('should handle onEdgesChange', () => {
      const { result } = renderHook(() => usePlannerStore());
      const initialEdgeCount = result.current.edges.length;

      const newEdge = {
        id: 'test-edge',
        source: '1',
        target: '2',
        type: 'cableEdge',
        data: { length: 3, crossSection: 2.5 },
      };
      act(() => {
        result.current.setEdges([...result.current.edges, newEdge]);
      });

      expect(result.current.edges.length).toBe(initialEdgeCount + 1);

      const change = { type: 'remove', id: 'test-edge' };
      act(() => {
        // @ts-expect-error bewusst Rohform ohne reactflow-Typen getestet — das Shape matcht
        result.current.onEdgesChange([change]);
      });

      expect(result.current.edges.length).toBe(initialEdgeCount);
    });

    it('should delete selected nodes and edges', () => {
      const { result } = renderHook(() => usePlannerStore());

      const mockNode1 = { id: '1', type: 'custom', position: { x: 0, y: 0 }, data: {} };
      const mockNode2 = { id: '2', type: 'custom', position: { x: 0, y: 0 }, data: {} };
      const mockEdge1 = {
        id: 'e1',
        source: '1',
        target: '2',
        type: 'cableEdge',
        data: { length: 3, crossSection: 2.5 },
      };
      const mockEdge2 = {
        id: 'e2',
        source: '2',
        target: '3',
        type: 'cableEdge',
        data: { length: 3, crossSection: 2.5 },
      };

      act(() => {
        result.current.setNodes([mockNode1, mockNode2]);
        result.current.setEdges([mockEdge1, mockEdge2]);
      });

      act(() => {
        result.current.setSelectedNodes([mockNode1]);
        result.current.setSelectedEdges([mockEdge1]);
      });

      act(() => {
        result.current.deleteSelected();
      });

      // mockNode1 is deleted, so any edge connected to it (mockEdge1) is also deleted.
      // mockEdge1 was also selected explicitly.
      // mockEdge2 connects '2' to '3', so it should remain (since neither 2 nor 3 was deleted).
      expect(result.current.nodes).toEqual([mockNode2]);
      expect(result.current.edges).toEqual([mockEdge2]);
      expect(result.current.selectedNodes).toEqual([]);
      expect(result.current.selectedEdges).toEqual([]);
    });

    it('should update node data', () => {
      const { result } = renderHook(() => usePlannerStore());

      const mockNode = { id: 'test-node', type: 'custom', position: { x: 0, y: 0 }, data: { label: 'Old' } };

      act(() => {
        result.current.setNodes([mockNode]);
      });

      act(() => {
        result.current.updateNodeData('test-node', { label: 'New', value: 10 });
      });

      const updatedNode = result.current.nodes.find((n) => n.id === 'test-node');
      expect(updatedNode?.data).toEqual({ label: 'New', value: 10 });
    });

    it('should handle setNodes with function', () => {
      const { result } = renderHook(() => usePlannerStore());
      const mockNode = { id: 'test-node', type: 'custom', position: { x: 0, y: 0 }, data: {} };

      act(() => {
        result.current.setNodes((prev) => [...prev, mockNode]);
      });

      expect(result.current.nodes).toContainEqual(mockNode);
    });

    it('should handle setEdges with function', () => {
      const { result } = renderHook(() => usePlannerStore());
      const mockEdge = {
        id: 'e1',
        source: '1',
        target: '2',
        type: 'cableEdge',
        data: { length: 3, crossSection: 2.5 },
      };

      act(() => {
        result.current.setEdges((prev) => [...prev, mockEdge]);
      });

      expect(result.current.edges).toContainEqual(mockEdge);
    });
  });

  describe('History and data safety', () => {
    it('can undo and redo a graph change', () => {
      const originalNodes = usePlannerStore.getState().nodes;
      const addedNode = {
        id: 'history-node',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Test' },
      };

      act(() => usePlannerStore.getState().setNodes([...originalNodes, addedNode]));
      expect(usePlannerStore.getState().canUndo).toBe(true);
      expect(usePlannerStore.getState().nodes).toContainEqual(addedNode);

      act(() => usePlannerStore.getState().undo());
      expect(usePlannerStore.getState().nodes).toEqual(originalNodes);
      expect(usePlannerStore.getState().canRedo).toBe(true);

      act(() => usePlannerStore.getState().redo());
      expect(usePlannerStore.getState().nodes).toContainEqual(addedNode);
    });

    it('clears both plan domains and keeps the action undoable', () => {
      usePlannerStore.setState({
        nodes: initialNodes,
        edges: initialEdges,
        waterNodes: [{ id: 'water', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: {} }],
        waterEdges: [],
      });

      act(() => usePlannerStore.getState().clearPlan());
      expect(usePlannerStore.getState().nodes).toEqual([]);
      expect(usePlannerStore.getState().waterNodes).toEqual([]);

      act(() => usePlannerStore.getState().undo());
      expect(usePlannerStore.getState().nodes).toEqual(initialNodes);
      expect(usePlannerStore.getState().waterNodes).toHaveLength(1);
    });
  });

  describe('isValidConnection — Rückleiter statt Zyklusprüfung', () => {
    const nodes = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: {} },
      { id: 'cons', type: 'consumer', position: { x: 100, y: 0 }, data: {} },
    ];
    const plusEdge = {
      id: 'e-plus',
      source: 'bat',
      sourceHandle: 'plus',
      target: 'cons',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: {},
    };

    it('erlaubt den Minus-Rückleiter consumer→battery, wenn die Plus-Leitung existiert', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setNodes(nodes);
        result.current.setEdges([plusEdge]);
      });
      // Ein geschlossener Stromkreis ist topologisch ein Zyklus — die frühere
      // generische Zyklusprüfung hat genau diese Rückleitung blockiert.
      const back = result.current.isValidConnection({
        source: 'cons',
        sourceHandle: 'minus',
        target: 'bat',
        targetHandle: 'minus',
      });
      expect(back).toBe(true);
    });

    it('erlaubt die Plus-Leitung, wenn der Minus-Rückleiter zuerst gezeichnet wurde', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setNodes(nodes);
        result.current.setEdges([
          {
            id: 'e-minus',
            source: 'cons',
            sourceHandle: 'minus',
            target: 'bat',
            targetHandle: 'minus',
            type: 'cableEdge',
            data: {},
          },
        ]);
      });
      const plus = result.current.isValidConnection({
        source: 'bat',
        sourceHandle: 'plus',
        target: 'cons',
        targetHandle: 'plus',
      });
      expect(plus).toBe(true);
    });

    it('blockiert weiterhin eine identische Duplikat-Verbindung', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setNodes(nodes);
        result.current.setEdges([plusEdge]);
      });
      const duplicate = result.current.isValidConnection({
        source: 'bat',
        sourceHandle: 'plus',
        target: 'cons',
        targetHandle: 'plus',
      });
      expect(duplicate).toBe(false);
    });
  });

  describe('onDrop', () => {
    it('should add a node based on drop event', () => {
      const { result } = renderHook(() => usePlannerStore());
      const initialNodeCount = result.current.nodes.length;

      const mockEvent = {
        preventDefault: () => {},
        dataTransfer: {
          getData: (key: string) => {
            if (key === 'application/reactflow') return 'battery';
            if (key === 'application/reactflow-label') return 'My Battery';
            return '';
          },
        },
        // Freie Stelle (kein Fixture-Knoten): Seit dem Nachtest-Fix weicht
        // ein Drop auf ein vorhandenes Bauteil auf die nächste freie
        // Rasterposition aus — die exakte Zielposition gilt nur frei.
        clientX: 1010,
        clientY: 820,
      } as unknown as React.DragEvent<HTMLDivElement>;

      const mockScreenToFlowPosition = ({ x, y }: { x: number; y: number }) => ({ x: x - 10, y: y - 20 });

      act(() => {
        result.current.onDrop(mockEvent, mockScreenToFlowPosition);
      });

      expect(result.current.nodes.length).toBe(initialNodeCount + 1);
      const addedNode = result.current.nodes.at(-1);
      if (!addedNode) throw new Error('addNode hat keinen Knoten angelegt');

      expect(addedNode.type).toBe('battery');
      // QA B-03: Der Drop landet nicht auf einem bestehenden Bauteil.
      expect(
        collidingNodeIds(addedNode as never, result.current.nodes.slice(0, initialNodeCount) as never)
      ).toEqual([]);
      expect(addedNode.data.label).toBe('My Battery');
      expect(addedNode.data.capacity).toBe(100); // Default for battery
      expect(addedNode.data.chemistry).toBe('LiFePO4');
    });

    it('should not add a node if type is missing', () => {
      const { result } = renderHook(() => usePlannerStore());
      const initialNodeCount = result.current.nodes.length;

      const mockEvent = {
        preventDefault: () => {},
        dataTransfer: {
          getData: () => '',
        },
        clientX: 100,
        clientY: 200,
      } as unknown as React.DragEvent<HTMLDivElement>;

      const mockScreenToFlowPosition = ({ x, y }: { x: number; y: number }) => ({ x, y });

      act(() => {
        result.current.onDrop(mockEvent, mockScreenToFlowPosition);
      });

      expect(result.current.nodes.length).toBe(initialNodeCount);
    });
  });

  describe('onCustomDrop', () => {
    it('should add a node based on custom drop event', () => {
      const { result } = renderHook(() => usePlannerStore());
      const initialNodeCount = result.current.nodes.length;

      const mockEvent = {
        detail: {
          clientX: 1010,
          clientY: 820,
          type: 'consumer',
          label: 'My Consumer',
        },
      } as unknown as CustomEvent;

      const mockScreenToFlowPosition = ({ x, y }: { x: number; y: number }) => ({ x: x - 10, y: y - 20 });

      act(() => {
        result.current.onCustomDrop(mockEvent, mockScreenToFlowPosition);
      });

      expect(result.current.nodes.length).toBe(initialNodeCount + 1);
      const addedNode = result.current.nodes.at(-1);
      if (!addedNode) throw new Error('addNode hat keinen Knoten angelegt');

      expect(addedNode.type).toBe('consumer');
      // QA B-03: Der Drop landet nicht auf einem bestehenden Bauteil.
      expect(
        collidingNodeIds(addedNode as never, result.current.nodes.slice(0, initialNodeCount) as never)
      ).toEqual([]);
      expect(addedNode.data.label).toBe('My Consumer');
      expect(addedNode.data.watts).toBe(50); // Default for consumer
      expect(addedNode.data.hours).toBe(2);
    });

    it('should keep watts from the custom drop instead of overwriting defaults', () => {
      const { result } = renderHook(() => usePlannerStore());
      const mockEvent = {
        detail: {
          clientX: 100,
          clientY: 200,
          type: 'consumer230v',
          label: 'Induktion',
          watts: 2000,
        },
      } as unknown as CustomEvent;

      act(() => {
        result.current.onCustomDrop(mockEvent, ({ x, y }) => ({ x, y }));
      });

      const addedNode = result.current.nodes.at(-1);
      if (!addedNode) throw new Error('addNode hat keinen Knoten angelegt');
      expect(addedNode.data.watts).toBe(2000);
      expect(addedNode.data.hours).toBe(0.5);
    });
  });

  describe('AC vs. DC strict separation in isValidConnection', () => {
    it('should allow connecting DC battery to DC consumer', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setNodes([
          { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: {} },
          { id: 'cons', type: 'consumer', position: { x: 100, y: 0 }, data: {} },
        ]);
      });
      const valid = result.current.isValidConnection({
        source: 'bat',
        target: 'cons',
        sourceHandle: 'plus',
        targetHandle: 'plus',
      });
      expect(valid).toBe(true);
    });

    it('should block connecting DC battery to AC consumer230v', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setNodes([
          { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: {} },
          { id: 'ac_cons', type: 'consumer230v', position: { x: 100, y: 0 }, data: {} },
        ]);
      });
      const valid = result.current.isValidConnection({
        source: 'bat',
        target: 'ac_cons',
        sourceHandle: 'plus',
        targetHandle: 'plus',
      });
      expect(valid).toBe(false);
    });

    it('should allow connecting AC inverter output to AC consumer230v', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setNodes([
          { id: 'inv', type: 'inverter', position: { x: 0, y: 0 }, data: {} },
          { id: 'ac_cons', type: 'consumer230v', position: { x: 100, y: 0 }, data: {} },
        ]);
      });
      const valid = result.current.isValidConnection({
        source: 'inv',
        target: 'ac_cons',
        sourceHandle: 'plus', // Right side source AC output
        targetHandle: 'plus',
      });
      expect(valid).toBe(true);
    });

    it('should allow connecting DC battery to DC inverter input', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setNodes([
          { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: {} },
          { id: 'inv', type: 'inverter', position: { x: 100, y: 0 }, data: {} },
        ]);
      });
      const valid = result.current.isValidConnection({
        source: 'bat',
        target: 'inv',
        sourceHandle: 'plus',
        // AUDIT V1: 'in-plus' war eine Fantasie-ID, die es im Node-Markup nie
        // gab (echte IDs: plus, minus, ac_in, in, out). Sie funktionierte nur,
        // weil die Polaritätsprüfung `handleId.includes('plus')` lautete —
        // dieselbe Substring-Logik, die 'surplus' zum Plus-Pol machte.
        targetHandle: 'plus', // Left side target DC input
      });
      expect(valid).toBe(true);
    });

    it('rejects a phantom handle id that only substring matching accepted (AUDIT V1)', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setNodes([
          { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: {} },
          { id: 'inv', type: 'inverter', position: { x: 100, y: 0 }, data: {} },
        ]);
      });
      expect(
        result.current.isValidConnection({
          source: 'bat',
          target: 'inv',
          sourceHandle: 'plus',
          targetHandle: 'in-plus',
        })
      ).toBe(false);
    });

    it('should allow connecting DC battery plus to inverter target plus (actual node handle)', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setNodes([
          { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: {} },
          { id: 'inv', type: 'inverter', position: { x: 100, y: 0 }, data: {} },
        ]);
      });
      const valid = result.current.isValidConnection({
        source: 'bat',
        target: 'inv',
        sourceHandle: 'plus',
        targetHandle: 'plus',
      });
      expect(valid).toBe(true);
    });

    it('should allow connecting shore power to inverter AC input', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setNodes([
          { id: 'shore', type: 'shorePower', position: { x: 0, y: 0 }, data: {} },
          { id: 'inv', type: 'inverter', position: { x: 100, y: 0 }, data: {} },
        ]);
      });
      const valid = result.current.isValidConnection({
        source: 'shore',
        target: 'inv',
        sourceHandle: 'plus',
        targetHandle: 'ac_in',
      });
      expect(valid).toBe(true);
    });

    it('should expose evaluateConnection with structured rejection reasons for active mode, nodes, and edges', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setNodes([
          { id: 'sol', type: 'solar', position: { x: 0, y: 0 }, data: {} },
          { id: 'bat', type: 'battery', position: { x: 100, y: 0 }, data: {} },
          { id: 'con', type: 'consumer', position: { x: 200, y: 0 }, data: {} },
        ]);
        result.current.setEdges([
          {
            id: 'e-existing',
            source: 'bat',
            target: 'con',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            data: {},
          },
        ]);
      });

      expect(
        result.current.evaluateConnection({
          source: 'sol',
          target: 'bat',
          sourceHandle: 'plus',
          targetHandle: 'plus',
        })
      ).toEqual({ allowed: false, reason: 'solar-requires-mppt' });

      expect(
        result.current.evaluateConnection({
          source: 'bat',
          target: 'con',
          sourceHandle: 'plus',
          targetHandle: 'plus',
        })
      ).toEqual({ allowed: false, reason: 'duplicate-edge' });

      expect(
        result.current.evaluateConnection({
          source: 'bat',
          target: 'con',
          sourceHandle: 'minus',
          targetHandle: 'minus',
        })
      ).toEqual({ allowed: true });
    });
  });

  describe('onConnect — Selbstschleifen-Guard', () => {
    it('verwirft eine Kante von einem Knoten auf sich selbst (Elektrik)', () => {
      const { result } = renderHook(() => usePlannerStore());
      const edgeCountBefore = result.current.edges.length;
      act(() => {
        result.current.onConnect({
          source: 'consumer-1',
          target: 'consumer-1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
        });
      });
      expect(result.current.edges).toHaveLength(edgeCountBefore);
    });

    it('verwirft eine Selbstschleife im Wassermodus', () => {
      const { result } = renderHook(() => usePlannerStore());
      act(() => {
        result.current.setViewMode('water');
        result.current.setWaterNodes([{ id: 'p1', type: 'pump', position: { x: 0, y: 0 }, data: {} }]);
      });
      act(() => {
        result.current.onConnect({ source: 'p1', target: 'p1', sourceHandle: null, targetHandle: null });
      });
      expect(result.current.waterEdges).toHaveLength(0);
    });
  });

  describe('Duplicate and Copy-Paste', () => {
    beforeEach(() => {
      usePlannerStore.setState({
        clipboardNodes: [],
        clipboardDomain: null,
      });
    });

    it('duplicates selected nodes with unique IDs, unique designators, grid-snapped non-overlapping positions, and single-step undo/redo', () => {
      const { result } = renderHook(() => usePlannerStore());
      const battery = result.current.nodes.find((n) => n.id === 'battery')!;
      act(() => {
        usePlannerStore.setState({ selectedNodes: [battery] });
        result.current.duplicateSelected();
      });

      expect(result.current.nodes).toHaveLength(initialNodes.length + 1);
      const clone = result.current.selectedNodes[0]!;
      expect(result.current.selectedNodes).toHaveLength(1);
      expect(clone.id).not.toBe(battery.id);
      expect(clone.id.startsWith('battery-')).toBe(true);
      expect(clone.data).toMatchObject({ capacity: 100, chemistry: 'LiFePO4', designator: 'G1.2' });
      expect(result.current.nodes.find((n) => n.id === 'battery')?.data).toMatchObject({
        designator: 'G1',
      });
      expect(clone.position.x % 16).toBe(0);
      expect(clone.position.y % 16).toBe(0);
      expect(collidingNodeIds(clone, result.current.nodes)).toEqual([]);
      expect(result.current.nodes.find((n) => n.id === 'battery')?.selected).toBeFalsy();
      expect(clone.selected).toBe(true);

      // Single-step undo removes the duplicate
      expect(result.current.canUndo).toBe(true);
      act(() => {
        result.current.undo();
      });
      expect(result.current.nodes).toHaveLength(initialNodes.length);

      // Redo restores the duplicate
      expect(result.current.canRedo).toBe(true);
      act(() => {
        result.current.redo();
      });
      expect(result.current.nodes).toHaveLength(initialNodes.length + 1);
      expect(result.current.nodes.some((n) => n.id === clone.id)).toBe(true);
    });

    it('copies selected nodes deeply and offsets repeated pastes without overlapping', () => {
      const { result } = renderHook(() => usePlannerStore());
      const consumer = result.current.nodes.find((n) => n.id === 'consumer-1')!;
      act(() => {
        usePlannerStore.setState({ selectedNodes: [consumer] });
        result.current.copySelected();
      });

      expect(result.current.clipboardNodes).toHaveLength(1);
      expect(result.current.clipboardDomain).toBe('electric');
      expect(result.current.clipboardNodes[0]?.data).not.toBe(consumer.data);

      act(() => {
        result.current.pasteClipboard();
      });
      const firstPaste = result.current.selectedNodes[0]!;
      expect(result.current.nodes).toHaveLength(initialNodes.length + 1);

      act(() => {
        result.current.pasteClipboard();
      });
      const secondPaste = result.current.selectedNodes[0]!;
      expect(result.current.nodes).toHaveLength(initialNodes.length + 2);
      expect(secondPaste.id).not.toBe(firstPaste.id);
      expect(secondPaste.position).not.toEqual(firstPaste.position);
      expect(firstPaste.position.x % 16).toBe(0);
      expect(firstPaste.position.y % 16).toBe(0);
      expect(secondPaste.position.x % 16).toBe(0);
      expect(secondPaste.position.y % 16).toBe(0);
      expect(collidingNodeIds(firstPaste, result.current.nodes)).toEqual([]);
      expect(collidingNodeIds(secondPaste, result.current.nodes)).toEqual([]);
      expect(firstPaste.data).toMatchObject({ designator: 'E1.2' });
      expect(secondPaste.data).toMatchObject({ designator: 'E1.3' });
    });

    it('isolates electric and water domains for copy, paste, and duplicate', () => {
      const { result } = renderHook(() => usePlannerStore());
      const battery = result.current.nodes.find((n) => n.id === 'battery')!;
      act(() => {
        usePlannerStore.setState({ selectedNodes: [battery] });
        result.current.copySelected();
        result.current.setViewMode('water');
      });

      // Cross-domain paste into water view must be ignored
      act(() => {
        result.current.pasteClipboard();
      });
      expect(result.current.waterNodes).toHaveLength(0);
      expect(result.current.nodes).toHaveLength(initialNodes.length);

      // Water node copy/paste stays in waterNodes
      const pump: Node = {
        id: 'pump-1',
        type: 'pump',
        position: { x: 64, y: 64 },
        data: { label: 'Druckpumpe' },
      };
      act(() => {
        usePlannerStore.setState({ waterNodes: [pump], selectedNodes: [pump] });
        result.current.copySelected();
        result.current.pasteClipboard();
      });
      expect(result.current.waterNodes).toHaveLength(2);
      expect(result.current.nodes).toHaveLength(initialNodes.length);
      expect(result.current.clipboardDomain).toBe('water');
    });

    it('ignores presentation-only nodes and leaves locked electrical edges untouched', () => {
      const { result } = renderHook(() => usePlannerStore());
      const presentationNode: Node = {
        id: 'backbone-frame',
        type: 'backboneGroup',
        position: { x: 0, y: 0 },
        data: { presentationOnly: true },
      };
      const lockedEdge: Edge = {
        ...initialEdges[0]!,
        data: { ...initialEdges[0]!.data, intent: 'locked', lockedWaypoints: [{ x: 100, y: 100 }] },
      };
      act(() => {
        usePlannerStore.setState({
          nodes: [...initialNodes, presentationNode],
          edges: [lockedEdge, initialEdges[1]!],
          selectedNodes: [presentationNode],
        });
        result.current.copySelected();
        result.current.duplicateSelected();
      });

      expect(result.current.clipboardNodes).toHaveLength(0);
      expect(result.current.nodes).toHaveLength(initialNodes.length + 1);
      expect(result.current.canUndo).toBe(false);

      // Duplicating a real node connected to a locked edge succeeds without mutating the locked edge
      act(() => {
        usePlannerStore.setState({ selectedNodes: [initialNodes[0]!] });
        result.current.duplicateSelected();
      });
      expect(result.current.nodes).toHaveLength(initialNodes.length + 2);
      expect(result.current.edges[0]).toEqual(lockedEdge);
    });
  });
});
