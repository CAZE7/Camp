import type React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import { usePlannerStore } from '../usePlannerStore';

describe('graphSlice · addNode atomic selection', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
      selectedNodes: [],
      selectedEdges: [],
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
    } as never);
  });

  it('selects the newly added node atomically in electric mode and clears prior node/edge selection', () => {
    const selectedNode: Node = {
      id: 'bat-1',
      type: 'battery',
      position: { x: 0, y: 0 },
      selected: true,
      data: { label: 'Batterie', designator: 'G1' },
    };
    const unselectedNode: Node = {
      id: 'load-1',
      type: 'consumer',
      position: { x: 400, y: 0 },
      data: { label: 'Licht', watts: 20, designator: 'E1' },
    };
    const selectedEdge: Edge = {
      id: 'e-1',
      source: 'bat-1',
      target: 'load-1',
      selected: true,
      data: {},
    };
    const unselectedEdge: Edge = {
      id: 'e-2',
      source: 'load-1',
      target: 'bat-1',
      data: {},
    };

    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: [selectedNode, unselectedNode],
      edges: [selectedEdge, unselectedEdge],
      selectedNodes: [selectedNode],
      selectedEdges: [selectedEdge],
      historyPast: [],
    } as never);

    let notifications = 0;
    let seenAtomicSelection = false;
    const unsubscribe = usePlannerStore.subscribe((state) => {
      notifications += 1;
      const added = state.nodes[state.nodes.length - 1];
      seenAtomicSelection =
        state.nodes.length === 3 &&
        added?.selected === true &&
        state.selectedNodes.length === 1 &&
        state.selectedNodes[0] === added &&
        state.selectedEdges.length === 0;
    });

    usePlannerStore.getState().addNode('consumer', 'Kühlbox', { x: 800, y: 0 }, 45);
    unsubscribe();

    const state = usePlannerStore.getState();
    const added = state.nodes[2];
    expect(added).toBeDefined();
    expect(added?.selected).toBe(true);
    expect(state.selectedNodes).toEqual([added]);
    expect(state.selectedNodes[0]).toBe(added);
    expect(state.selectedEdges).toEqual([]);

    // Previously selected node/edge are deselected; unchanged ones keep object identity.
    expect(state.nodes[0]?.selected).toBe(false);
    expect(state.nodes[1]).toBe(unselectedNode);
    expect(state.edges[0]?.selected).toBe(false);
    expect(state.edges[1]).toBe(unselectedEdge);

    // Single atomic state transition and single history checkpoint.
    expect(notifications).toBe(1);
    expect(seenAtomicSelection).toBe(true);
    expect(state.historyPast).toHaveLength(1);
  });

  it('preserves the edges array reference when no electrical edge was selected', () => {
    const existingEdge: Edge = {
      id: 'e-1',
      source: 'bat-1',
      target: 'load-1',
      data: {},
    };
    const edgesBefore = [existingEdge];
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: [],
      edges: edgesBefore,
      selectedNodes: [],
      selectedEdges: [],
    } as never);

    usePlannerStore.getState().addNode('battery', 'Batterie', { x: 0, y: 0 });

    const state = usePlannerStore.getState();
    expect(state.edges).toBe(edgesBefore);
  });

  it('selects the newly added water node atomically in water mode and clears prior water selection', () => {
    const electricNode: Node = {
      id: 'bat-1',
      type: 'battery',
      position: { x: 0, y: 0 },
      selected: false,
      data: { label: 'Batterie' },
    };
    const selectedWaterNode: Node = {
      id: 'tank-1',
      type: 'freshWaterTank',
      position: { x: 0, y: 0 },
      selected: true,
      data: { label: 'Frischwassertank' },
    };
    const unselectedWaterNode: Node = {
      id: 'filter-1',
      type: 'waterFilter',
      position: { x: 400, y: 0 },
      data: { label: 'Filter' },
    };
    const selectedWaterEdge: Edge = {
      id: 'we-1',
      source: 'tank-1',
      target: 'filter-1',
      selected: true,
      data: {},
    };
    const unselectedWaterEdge: Edge = {
      id: 'we-2',
      source: 'filter-1',
      target: 'tank-1',
      data: {},
    };
    const electricNodesBefore = [electricNode];
    const electricEdgesBefore: Edge[] = [];

    usePlannerStore.setState({
      viewMode: 'water',
      nodes: electricNodesBefore,
      edges: electricEdgesBefore,
      waterNodes: [selectedWaterNode, unselectedWaterNode],
      waterEdges: [selectedWaterEdge, unselectedWaterEdge],
      selectedNodes: [selectedWaterNode],
      selectedEdges: [selectedWaterEdge],
      historyPast: [],
    } as never);

    let notifications = 0;
    const unsubscribe = usePlannerStore.subscribe(() => {
      notifications += 1;
    });

    usePlannerStore.getState().addNode('pump', 'Pumpe', { x: 800, y: 0 });
    unsubscribe();

    const state = usePlannerStore.getState();
    const added = state.waterNodes[2];
    expect(added).toBeDefined();
    expect(added?.selected).toBe(true);
    expect(state.selectedNodes).toEqual([added]);
    expect(state.selectedNodes[0]).toBe(added);
    expect(state.selectedEdges).toEqual([]);

    expect(state.waterNodes[0]?.selected).toBe(false);
    expect(state.waterNodes[1]).toBe(unselectedWaterNode);
    expect(state.waterEdges[0]?.selected).toBe(false);
    expect(state.waterEdges[1]).toBe(unselectedWaterEdge);

    // Electric domain remains untouched.
    expect(state.nodes).toBe(electricNodesBefore);
    expect(state.edges).toBe(electricEdgesBefore);
    expect(notifications).toBe(1);
    expect(state.historyPast).toHaveLength(1);
  });

  it('respects { select: false } in electric mode without modifying selection state', () => {
    const selectedNode: Node = {
      id: 'bat-1',
      type: 'battery',
      position: { x: 0, y: 0 },
      selected: true,
      data: { label: 'Batterie', designator: 'G1' },
    };
    const selectedEdge: Edge = {
      id: 'e-1',
      source: 'bat-1',
      target: 'bat-1',
      selected: true,
      data: {},
    };
    const selectedNodesBefore = [selectedNode];
    const selectedEdgesBefore = [selectedEdge];

    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: [selectedNode],
      edges: [selectedEdge],
      selectedNodes: selectedNodesBefore,
      selectedEdges: selectedEdgesBefore,
    } as never);

    usePlannerStore.getState().addNode('consumer', 'Licht', { x: 500, y: 0 }, 20, undefined, {
      select: false,
    });

    const state = usePlannerStore.getState();
    const added = state.nodes[1];
    expect(added).toBeDefined();
    expect(added?.selected).toBeUndefined();
    expect(state.nodes[0]).toBe(selectedNode);
    expect(state.nodes[0]?.selected).toBe(true);
    expect(state.edges[0]).toBe(selectedEdge);
    expect(state.edges[0]?.selected).toBe(true);
    expect(state.selectedNodes).toBe(selectedNodesBefore);
    expect(state.selectedEdges).toBe(selectedEdgesBefore);
  });

  it('respects { select: false } in water mode without modifying selection state', () => {
    const selectedWaterNode: Node = {
      id: 'tank-1',
      type: 'freshWaterTank',
      position: { x: 0, y: 0 },
      selected: true,
      data: { label: 'Frischwassertank' },
    };
    const selectedWaterEdge: Edge = {
      id: 'we-1',
      source: 'tank-1',
      target: 'tank-1',
      selected: true,
      data: {},
    };
    const selectedNodesBefore = [selectedWaterNode];
    const selectedEdgesBefore = [selectedWaterEdge];

    usePlannerStore.setState({
      viewMode: 'water',
      waterNodes: [selectedWaterNode],
      waterEdges: [selectedWaterEdge],
      selectedNodes: selectedNodesBefore,
      selectedEdges: selectedEdgesBefore,
    } as never);

    usePlannerStore.getState().addNode('pump', 'Pumpe', { x: 500, y: 0 }, undefined, undefined, {
      select: false,
    });

    const state = usePlannerStore.getState();
    const added = state.waterNodes[1];
    expect(added).toBeDefined();
    expect(added?.selected).toBeUndefined();
    expect(state.waterNodes[0]).toBe(selectedWaterNode);
    expect(state.waterNodes[0]?.selected).toBe(true);
    expect(state.waterEdges[0]).toBe(selectedWaterEdge);
    expect(state.waterEdges[0]?.selected).toBe(true);
    expect(state.selectedNodes).toBe(selectedNodesBefore);
    expect(state.selectedEdges).toBe(selectedEdgesBefore);
  });

  it('selects dropped nodes via onDrop and onCustomDrop', () => {
    const priorNode: Node = {
      id: 'bat-1',
      type: 'battery',
      position: { x: 0, y: 0 },
      selected: true,
      data: { label: 'Batterie' },
    };
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: [priorNode],
      edges: [],
      selectedNodes: [priorNode],
      selectedEdges: [],
    } as never);

    const dataMap: Record<string, string> = {
      'application/reactflow': 'consumer',
      'application/reactflow-label': 'USB-Steckdose',
      'application/reactflow-watts': '15',
    };
    const dragEvent = {
      preventDefault: () => {},
      clientX: 400,
      clientY: 200,
      dataTransfer: {
        getData: (key: string) => dataMap[key] ?? '',
      },
    } as unknown as React.DragEvent;

    usePlannerStore.getState().onDrop(dragEvent, ({ x, y }) => ({ x, y }));

    let state = usePlannerStore.getState();
    const dropped = state.nodes[1];
    expect(dropped?.selected).toBe(true);
    expect(state.nodes[0]?.selected).toBe(false);
    expect(state.selectedNodes).toEqual([dropped]);
    expect(state.selectedEdges).toEqual([]);

    usePlannerStore.getState().onCustomDrop(
      new CustomEvent('custom-node-drop', {
        detail: { clientX: 800, clientY: 200, type: 'solar', label: 'Solarmodul', watts: 120 },
      }),
      ({ x, y }) => ({ x, y })
    );

    state = usePlannerStore.getState();
    const customDropped = state.nodes[2];
    expect(customDropped?.selected).toBe(true);
    expect(state.nodes[1]?.selected).toBe(false);
    expect(state.selectedNodes).toEqual([customDropped]);
    expect(state.selectedEdges).toEqual([]);
  });
});
