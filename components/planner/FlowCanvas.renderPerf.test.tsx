import React from 'react';
import { render, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Edge, Node, NodeProps, NodeTypes } from '@xyflow/react';
import { FlowCanvas } from './FlowCanvas';
import * as errorEdgesModule from './utils/errorEdges';
import { ERROR_EDGE_Z_INDEX } from './utils/errorEdges';
import * as leitungAriaModule from './utils/leitungAria';
import { LEITUNG_ROLLENBESCHREIBUNG } from './utils/leitungAria';
import * as circuitTraceModule from './utils/circuitTrace';
import { resetSingleLineProjectionCache } from './utils/singleLineProjection';
import * as currentFlow from '../../lib/electricalGraph/currentFlow';
import type { PathResult } from '../edges/utils/pathfinding';
import type { PlannerState } from '../../store/usePlannerStore';
import type { AppState } from '../../lib/store';

const metrics = vi.hoisted(() => ({
  flowCanvasRenderCount: 0,
  nodeRenderCounts: new Map<string, number>(),
  observedDesignatorMaps: new Set<ReadonlyMap<string, string>>(),
  lastDesignatorMap: null as ReadonlyMap<string, string> | null,
  lastEdgesProp: [] as Edge[],
  calculatePathVoltageDropCalls: 0,
}));

// Reactive zoom store to simulate React Flow's useStore((s) => s.transform[2])
let currentZoom = 1;
const zoomListeners = new Set<() => void>();
function setMockZoom(zoom: number) {
  currentZoom = zoom;
  zoomListeners.forEach((listener) => listener());
}

let mockCoarsePointer = true;
let mockCableRoutes = new Map<string, PathResult>();

// Reactive planner store
let plannerState: PlannerState;
const plannerListeners = new Set<() => void>();
function updatePlannerState(patch: Partial<PlannerState>) {
  plannerState = { ...plannerState, ...patch };
  plannerListeners.forEach((listener) => listener());
}

vi.mock('next/dynamic', () => ({
  default: () => () => null,
}));

vi.mock('./constants', async () => {
  const ReactMod = await import('react');
  const { DesignatorContext: Ctx, resolvedDesignator: resolve } = await import('../nodes/designators');
  const actual = await vi.importActual<typeof import('./constants')>('./constants');

  // Mirrors electrical node components (e.g. BatteryNode): React.memo + useContext(DesignatorContext)
  const TrackedElectricalNode = ReactMod.memo(function TrackedElectricalNode({ id, data }: NodeProps) {
    const designators = ReactMod.useContext(Ctx);
    metrics.observedDesignatorMaps.add(designators);
    metrics.lastDesignatorMap = designators;
    metrics.nodeRenderCounts.set(id, (metrics.nodeRenderCounts.get(id) ?? 0) + 1);
    const code = resolve(designators, id, data as { designator?: unknown });
    return (
      <div data-testid={`node-${id}`} data-designator={code ?? ''}>
        {String((data as { label?: string })?.label ?? id)}
      </div>
    );
  });

  return {
    ...actual,
    NODE_TYPES: {
      ...actual.NODE_TYPES,
      battery: TrackedElectricalNode,
      consumer: TrackedElectricalNode,
      fuse: TrackedElectricalNode,
      solar: TrackedElectricalNode,
    },
  };
});

vi.mock('./hooks/useMediaCapabilities', () => ({
  useCoarsePointer: () => mockCoarsePointer,
  useMediaQuery: () => false,
}));

vi.mock('./hooks/usePlannerDragDrop', () => ({
  usePlannerDragDrop: () => {
    metrics.flowCanvasRenderCount += 1;
    return { onDragOver: vi.fn(), onDrop: vi.fn() };
  },
}));

vi.mock('./hooks/useDashboardMetrics', () => ({
  useDashboardMetrics: () => ({
    dailyConsumptionAh: 0,
    autarkyStr: '—',
    solarNodesCount: 0,
    totalSolarVoltage: 0,
    totalSolarAmps: 0,
    hasDirectBatteryToConsumer: false,
  }),
}));

const emptyMockRouteLengths = new Map<string, number>();
vi.mock('../edges/utils/cableRouteStore', () => ({
  CableRouteSync: () => null,
  useCableRoute: (id: string) => mockCableRoutes.get(id),
  useCableRoutes: () => mockCableRoutes,
  publishCableRoutes: vi.fn(),
  getCableRoute: (id: string) => mockCableRoutes.get(id),
  getSettledCableRouteLengths: () => emptyMockRouteLengths,
  useSettledCableRouteLengths: () => emptyMockRouteLengths,
}));

vi.mock('../../store/usePlannerStore', () => {
  const usePlannerStore = <T,>(selector: (state: PlannerState) => T): T => {
    const snap = React.useSyncExternalStore(
      (cb) => {
        plannerListeners.add(cb);
        return () => plannerListeners.delete(cb);
      },
      () => plannerState,
      () => plannerState
    );
    return selector(snap);
  };
  Object.assign(usePlannerStore, {
    getState: () => plannerState,
  });
  return { usePlannerStore };
});

vi.mock('../../lib/store', () => ({
  useAppStore: <T,>(selector: (state: AppState) => T): T =>
    selector({ calculatedSolarWatts: 0 } as unknown as AppState),
}));

vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual<typeof import('@xyflow/react')>('@xyflow/react');
  return {
    ...actual,
    useReactFlow: () => ({
      fitView: vi.fn(),
      screenToFlowPosition: vi.fn((pos: { x: number; y: number }) => pos),
      getViewport: () => ({ x: 0, y: 0, zoom: currentZoom }),
      setViewport: vi.fn(),
      zoomTo: vi.fn(),
      getNode: vi.fn(),
      setCenter: vi.fn(),
    }),
    useStore: <T,>(selector: (state: { transform: [number, number, number] }) => T): T => {
      const z = React.useSyncExternalStore(
        (cb) => {
          zoomListeners.add(cb);
          return () => zoomListeners.delete(cb);
        },
        () => currentZoom,
        () => currentZoom
      );
      return selector({ transform: [0, 0, z] });
    },
    Background: () => null,
    Controls: () => null,
    MiniMap: () => null,
    Panel: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    ReactFlow: ({
      children,
      nodes = [],
      edges = [],
      nodeTypes = {},
      className,
      style,
    }: {
      children?: React.ReactNode;
      nodes?: Node[];
      edges?: Edge[];
      nodeTypes?: NodeTypes;
      className?: string;
      style?: React.CSSProperties;
    }) => {
      metrics.lastEdgesProp = edges;
      return (
        <div data-testid="react-flow-mock" className={`react-flow ${className ?? ''}`} style={style}>
          {nodes.map((node) => {
            const Comp = node.type ? nodeTypes[node.type] : undefined;
            if (!Comp) return null;
            return (
              <Comp
                key={node.id}
                id={node.id}
                type={node.type ?? 'default'}
                data={node.data}
                selected={Boolean(node.selected)}
                dragging={Boolean(node.dragging)}
                draggable
                selectable
                deletable
                isConnectable
                zIndex={0}
                positionAbsoluteX={node.position.x}
                positionAbsoluteY={node.position.y}
              />
            );
          })}
          {children}
        </div>
      );
    },
  };
});

function buildPlan25Nodes(): Node[] {
  const types = ['battery', 'consumer', 'fuse', 'solar'] as const;
  return Array.from({ length: 25 }, (_, i) => ({
    id: `node-${i}`,
    type: types[i % types.length],
    position: { x: (i % 5) * 240, y: Math.floor(i / 5) * 180 },
    data: { label: `Component ${i}`, nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4', watts: 60 },
  }));
}

function createInitialPlannerState(nodes: Node[], edges?: Edge[]): PlannerState {
  return {
    viewMode: 'electric',
    nodes,
    edges: edges ?? [
      {
        id: 'e-0-1',
        source: 'node-0',
        target: 'node-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 2.5, length: 5 },
      },
    ],
    waterNodes: [],
    waterEdges: [],
    waterWarning: '',
    season: 'summer',
    onNodesChange: vi.fn(),
    onEdgesChange: vi.fn(),
    onWaterNodesChange: vi.fn(),
    onWaterEdgesChange: vi.fn(),
    onConnect: vi.fn(),
    evaluateConnection: vi.fn(() => ({ allowed: true })),
    isValidConnection: vi.fn(() => true),
    onSelectionChange: vi.fn(),
    onDrop: vi.fn(),
    onCustomDrop: vi.fn(),
    setFirstTappedHandle: vi.fn(),
    addNode: vi.fn(),
    highlightedNodeId: null,
    highlightedEdgeId: null,
    setHighlightedNodeId: vi.fn(),
    setHighlightedEdgeId: vi.fn(),
    trunkMode: false,
    setTrunkMode: vi.fn(),
    activeDomains: ['DC_12V', 'AC_230V', 'Solar'],
    toggleDomain: vi.fn(),
    backboneGrouping: false,
    setBackboneGrouping: vi.fn(),
    detailLevel: 'detail',
    setDetailLevel: vi.fn(),
    plannerMode: 'planung',
    setPlannerMode: vi.fn(),
    plannerErrors: [],
    isLayoutPending: false,
    autoStructurePending: false,
    templateStructurePending: false,
    structureAutoWiring: vi.fn(async () => {}),
    selectedNodes: [],
    selectedEdges: [],
    setSelectedNodes: vi.fn(),
    setSelectedEdges: vi.fn(),
    calculatePathVoltageDrop: vi.fn(() => {
      metrics.calculatePathVoltageDropCalls += 1;
      return 0;
    }),
  } as unknown as PlannerState;
}

describe('FlowCanvas render-count and isolation regressions', () => {
  beforeEach(() => {
    metrics.flowCanvasRenderCount = 0;
    metrics.nodeRenderCounts.clear();
    metrics.observedDesignatorMaps.clear();
    metrics.lastDesignatorMap = null;
    metrics.lastEdgesProp = [];
    metrics.calculatePathVoltageDropCalls = 0;
    currentZoom = 1;
    mockCoarsePointer = true;
    mockCableRoutes = new Map<string, PathResult>();
    resetSingleLineProjectionCache();
    plannerState = createInitialPlannerState(buildPlan25Nodes());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps DesignatorContext referentially equal and causes zero unrelated node re-renders during a 30-frame drag', () => {
    const { container } = render(<FlowCanvas />);

    // Both withNodePresentations and withNodeDragHandles wrappers are active (coarsePointer = true)
    expect(container.querySelectorAll('.node-presentation-shell')).toHaveLength(25);
    expect(container.querySelectorAll('.node-drag-shell')).toHaveLength(25);
    expect(container.querySelector('[data-node-kind="battery"]')).toBeInTheDocument();

    const initialDesignatorMap = metrics.lastDesignatorMap;
    expect(initialDesignatorMap).toBeInstanceOf(Map);

    // Reset counters after initial mount
    metrics.nodeRenderCounts.clear();
    metrics.observedDesignatorMaps.clear();

    // 30-frame drag of node-0
    for (let frame = 1; frame <= 30; frame += 1) {
      act(() => {
        const nextNodes = plannerState.nodes.map((node) =>
          node.id === 'node-0' ? { ...node, position: { x: frame * 10, y: frame * 5 } } : node
        );
        updatePlannerState({ nodes: nextNodes });
      });
    }

    // Dragged node updates on every frame; all 24 unrelated electrical nodes stay untouched
    expect(metrics.nodeRenderCounts.get('node-0')).toBe(30);
    for (let i = 1; i < 25; i += 1) {
      expect(metrics.nodeRenderCounts.get(`node-${i}`) ?? 0).toBe(0);
    }

    // DesignatorContext kept the exact same Map instance across all 30 frames
    expect(metrics.observedDesignatorMaps.size).toBe(1);
    expect(metrics.lastDesignatorMap).toBe(initialDesignatorMap);
  });

  it('recomputes designators immediately when nodes are added, removed, reordered, or change type, but not on data edits', () => {
    plannerState = createInitialPlannerState([
      { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Bat 1' } },
      { id: 'b2', type: 'battery', position: { x: 240, y: 0 }, data: { label: 'Bat 2' } },
    ]);

    const { getByTestId } = render(<FlowCanvas />);
    expect(getByTestId('node-b1')).toHaveAttribute('data-designator', 'G1');
    expect(getByTestId('node-b2')).toHaveAttribute('data-designator', 'G2');
    const initialMap = metrics.lastDesignatorMap;

    // Pure data edit preserves DesignatorContext identity
    act(() => {
      updatePlannerState({
        nodes: plannerState.nodes.map((n) =>
          n.id === 'b1' ? { ...n, data: { label: 'Bat 1 Renamed' } } : n
        ),
      });
    });
    expect(metrics.lastDesignatorMap).toBe(initialMap);

    // Adding a node recomputes immediately
    act(() => {
      updatePlannerState({
        nodes: [
          ...plannerState.nodes,
          { id: 'b3', type: 'battery', position: { x: 480, y: 0 }, data: { label: 'Bat 3' } },
        ],
      });
    });
    const afterAddMap = metrics.lastDesignatorMap;
    expect(afterAddMap).not.toBe(initialMap);
    expect(getByTestId('node-b3')).toHaveAttribute('data-designator', 'G3');

    // Reordering nodes recomputes immediately
    act(() => {
      updatePlannerState({
        nodes: [plannerState.nodes[2]!, plannerState.nodes[0]!, plannerState.nodes[1]!],
      });
    });
    const afterReorderMap = metrics.lastDesignatorMap;
    expect(afterReorderMap).not.toBe(afterAddMap);
    expect(getByTestId('node-b3')).toHaveAttribute('data-designator', 'G1');
    expect(getByTestId('node-b1')).toHaveAttribute('data-designator', 'G2');

    // Changing a node's type recomputes immediately
    act(() => {
      updatePlannerState({
        nodes: plannerState.nodes.map((n) => (n.id === 'b3' ? { ...n, type: 'consumer' } : n)),
      });
    });
    const afterTypeChangeMap = metrics.lastDesignatorMap;
    expect(afterTypeChangeMap).not.toBe(afterReorderMap);
    expect(getByTestId('node-b3')).toHaveAttribute('data-designator', 'E1');
    expect(getByTestId('node-b1')).toHaveAttribute('data-designator', 'G1');

    // Removing a node recomputes immediately
    act(() => {
      updatePlannerState({
        nodes: plannerState.nodes.filter((n) => n.id !== 'b1'),
      });
    });
    expect(metrics.lastDesignatorMap).not.toBe(afterTypeChangeMap);
    expect(getByTestId('node-b2')).toHaveAttribute('data-designator', 'G1');
  });

  it('updates --planner-viewport-zoom and handle hit-target offsets across 30 zoom frames without re-rendering FlowCanvas', () => {
    // Run requestAnimationFrame callbacks synchronously so updateHandleHitTargetOffsets executes deterministically
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const { container } = render(<FlowCanvas />);
    const wrapper = container.querySelector<HTMLElement>('.de-canvas');
    const canvas = container.querySelector<HTMLElement>('.planner-canvas');
    expect(wrapper).not.toBeNull();
    expect(canvas).not.toBeNull();

    // Add two closely spaced connectable handles on the right side of node-0
    const handlePlus = document.createElement('div');
    handlePlus.className = 'react-flow__handle react-flow__handle-right connectable source';
    handlePlus.dataset.nodeid = 'node-0';
    handlePlus.dataset.handleid = 'plus';
    const handleMinus = document.createElement('div');
    handleMinus.className = 'react-flow__handle react-flow__handle-right connectable source';
    handleMinus.dataset.nodeid = 'node-0';
    handleMinus.dataset.handleid = 'minus';
    canvas!.appendChild(handlePlus);
    canvas!.appendChild(handleMinus);

    // Centers are only 10 px apart (< 44 px screen target), so zoom changes must update --planner-hit-offset-y
    vi.spyOn(handlePlus, 'getBoundingClientRect').mockReturnValue({
      top: 100,
      bottom: 108,
      left: 200,
      right: 208,
      width: 8,
      height: 8,
      x: 200,
      y: 100,
      toJSON: () => ({}),
    });
    vi.spyOn(handleMinus, 'getBoundingClientRect').mockReturnValue({
      top: 110,
      bottom: 118,
      left: 200,
      right: 208,
      width: 8,
      height: 8,
      x: 200,
      y: 110,
      toJSON: () => ({}),
    });

    // Reset render counters after mount
    metrics.flowCanvasRenderCount = 0;
    metrics.nodeRenderCounts.clear();

    // 30-frame zoom sequence
    for (let frame = 1; frame <= 30; frame += 1) {
      const nextZoom = Number((0.25 + frame * 0.05).toFixed(2));
      act(() => {
        setMockZoom(nextZoom);
      });
    }

    // FlowCanvas and all 25 electrical nodes did NOT re-render during zoom
    expect(metrics.flowCanvasRenderCount).toBe(0);
    expect(metrics.nodeRenderCounts.size).toBe(0);

    // Final zoom (0.25 + 30 * 0.05 = 1.75) is written directly to DOM CSS custom properties
    expect(wrapper!.style.getPropertyValue('--planner-viewport-zoom')).toBe('1.75');
    expect(canvas!.style.getPropertyValue('--planner-viewport-zoom')).toBe('1.75');

    // Handle hit-target offsets were updated using the latest zoom
    const plusOffsetAt175 = handlePlus.style.getPropertyValue('--planner-hit-offset-y');
    const minusOffsetAt175 = handleMinus.style.getPropertyValue('--planner-hit-offset-y');
    expect(plusOffsetAt175).not.toBe('');
    expect(minusOffsetAt175).not.toBe('');

    // Zooming out to 0.5 scales the CSS offset inversely (still without re-rendering FlowCanvas)
    act(() => {
      setMockZoom(0.5);
    });
    expect(metrics.flowCanvasRenderCount).toBe(0);
    expect(wrapper!.style.getPropertyValue('--planner-viewport-zoom')).toBe('0.5');
    expect(handlePlus.style.getPropertyValue('--planner-hit-offset-y')).not.toBe(plusOffsetAt175);
  });

  it('batches all handle getBoundingClientRect reads before any inline style writes', () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const { container } = render(<FlowCanvas />);
    const canvas = container.querySelector<HTMLElement>('.react-flow');
    expect(canvas).not.toBeNull();

    const makeRect = (top: number, left: number): DOMRect => ({
      top,
      bottom: top + 8,
      left,
      right: left + 8,
      width: 8,
      height: 8,
      x: left,
      y: top,
      toJSON: () => ({}),
    });

    const handlePlus = document.createElement('div');
    handlePlus.className = 'react-flow__handle react-flow__handle-right connectable source';
    handlePlus.dataset.nodeid = 'node-0';
    handlePlus.dataset.handleid = 'plus';
    handlePlus.style.setProperty('--planner-hit-offset-x', '12px');
    handlePlus.style.setProperty('--planner-hit-offset-y', '-5px');

    const handleMinus = document.createElement('div');
    handleMinus.className = 'react-flow__handle react-flow__handle-right connectable source';
    handleMinus.dataset.nodeid = 'node-0';
    handleMinus.dataset.handleid = 'minus';
    handleMinus.style.setProperty('--planner-hit-offset-y', '5px');

    const handleAnchor = document.createElement('div');
    handleAnchor.className = 'react-flow__handle react-flow__handle-right source';
    handleAnchor.dataset.nodeid = 'node-0';
    handleAnchor.dataset.handleid = 'anchor';
    handleAnchor.style.setProperty('--planner-hit-offset-x', '8px');
    handleAnchor.style.setProperty('--planner-hit-offset-y', '8px');

    const handleTopA = document.createElement('div');
    handleTopA.className = 'react-flow__handle react-flow__handle-top connectable target';
    handleTopA.dataset.nodeid = 'node-1';
    handleTopA.dataset.handleid = 'in-a';
    handleTopA.style.setProperty('--planner-hit-offset-y', '9px');

    const handleTopB = document.createElement('div');
    handleTopB.className = 'react-flow__handle react-flow__handle-top connectable target';
    handleTopB.dataset.nodeid = 'node-1';
    handleTopB.dataset.handleid = 'in-b';

    const allHandles = [handlePlus, handleMinus, handleAnchor, handleTopA, handleTopB];
    allHandles.forEach((h) => canvas!.appendChild(h));

    const events: Array<'read' | 'write'> = [];
    vi.spyOn(handlePlus, 'getBoundingClientRect').mockImplementation(() => {
      events.push('read');
      return makeRect(100, 200);
    });
    vi.spyOn(handleMinus, 'getBoundingClientRect').mockImplementation(() => {
      events.push('read');
      return makeRect(110, 200);
    });
    vi.spyOn(handleTopA, 'getBoundingClientRect').mockImplementation(() => {
      events.push('read');
      return makeRect(50, 100);
    });
    vi.spyOn(handleTopB, 'getBoundingClientRect').mockImplementation(() => {
      events.push('read');
      return makeRect(50, 112);
    });

    allHandles.forEach((handle) => {
      const origSet = handle.style.setProperty.bind(handle.style);
      const origRemove = handle.style.removeProperty.bind(handle.style);
      vi.spyOn(handle.style, 'setProperty').mockImplementation((prop, val, priority) => {
        events.push('write');
        return origSet(prop, val, priority);
      });
      vi.spyOn(handle.style, 'removeProperty').mockImplementation((prop) => {
        events.push('write');
        return origRemove(prop);
      });
    });

    act(() => {
      setMockZoom(0.5);
    });

    const readCount = events.filter((e) => e === 'read').length;
    const writeCount = events.filter((e) => e === 'write').length;
    expect(readCount).toBe(4);
    expect(writeCount).toBeGreaterThan(0);
    expect(events.lastIndexOf('read')).toBeLessThan(events.indexOf('write'));

    // Stale orthogonal and non-connectable offsets were cleared in the write pass
    expect(handleAnchor.style.getPropertyValue('--planner-hit-offset-x')).toBe('');
    expect(handleAnchor.style.getPropertyValue('--planner-hit-offset-y')).toBe('');
    expect(handlePlus.style.getPropertyValue('--planner-hit-offset-x')).toBe('');
    expect(handlePlus.style.getPropertyValue('--planner-hit-offset-y')).not.toBe('');
    expect(handleTopA.style.getPropertyValue('--planner-hit-offset-y')).toBe('');
    expect(handleTopA.style.getPropertyValue('--planner-hit-offset-x')).not.toBe('');
  });

  it('clears stale offsets on separation, side switch, or non-connectable transition and skips unchanged frames', async () => {
    const queuedFrames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      queuedFrames.push(cb);
      return queuedFrames.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const flushFrames = () => {
      while (queuedFrames.length > 0) {
        const cb = queuedFrames.shift();
        cb?.(0);
      }
    };

    const { container } = render(<FlowCanvas />);
    const canvas = container.querySelector<HTMLElement>('.react-flow');
    expect(canvas).not.toBeNull();
    flushFrames();

    const makeRect = (top: number, left: number): DOMRect => ({
      top,
      bottom: top + 8,
      left,
      right: left + 8,
      width: 8,
      height: 8,
      x: left,
      y: top,
      toJSON: () => ({}),
    });

    let rectPlus = makeRect(100, 200);
    let rectMinus = makeRect(110, 200);

    const handlePlus = document.createElement('div');
    handlePlus.className = 'react-flow__handle react-flow__handle-right connectable source';
    handlePlus.dataset.nodeid = 'node-0';
    handlePlus.dataset.handleid = 'plus';
    const handleMinus = document.createElement('div');
    handleMinus.className = 'react-flow__handle react-flow__handle-right connectable source';
    handleMinus.dataset.nodeid = 'node-0';
    handleMinus.dataset.handleid = 'minus';
    canvas!.appendChild(handlePlus);
    canvas!.appendChild(handleMinus);

    const plusRectSpy = vi.spyOn(handlePlus, 'getBoundingClientRect').mockImplementation(() => rectPlus);
    const minusRectSpy = vi.spyOn(handleMinus, 'getBoundingClientRect').mockImplementation(() => rectMinus);

    act(() => {
      setMockZoom(0.5);
    });
    await Promise.resolve();
    flushFrames();

    expect(handlePlus.style.getPropertyValue('--planner-hit-offset-y')).not.toBe('');
    expect(handleMinus.style.getPropertyValue('--planner-hit-offset-y')).not.toBe('');

    // Re-running with unchanged positions and zoom performs zero redundant style writes
    // and zero redundant ARIA attribute writes
    const plusSetStyleSpy = vi.spyOn(handlePlus.style, 'setProperty');
    const plusRemoveStyleSpy = vi.spyOn(handlePlus.style, 'removeProperty');
    const minusSetStyleSpy = vi.spyOn(handleMinus.style, 'setProperty');
    const minusRemoveStyleSpy = vi.spyOn(handleMinus.style, 'removeProperty');
    const plusSetAttrSpy = vi.spyOn(handlePlus, 'setAttribute');
    const plusRemoveAttrSpy = vi.spyOn(handlePlus, 'removeAttribute');

    // Trigger both a DOM mutation and a zoom tick before the next animation frame
    plusRectSpy.mockClear();
    minusRectSpy.mockClear();
    const dummy = document.createElement('div');
    canvas!.appendChild(dummy);
    await Promise.resolve();
    act(() => {
      setMockZoom(0.5);
    });
    expect(queuedFrames).toHaveLength(1);
    flushFrames();

    // Coalesced into a single pass, with zero redundant style or ARIA writes
    expect(plusRectSpy).toHaveBeenCalledTimes(1);
    expect(minusRectSpy).toHaveBeenCalledTimes(1);
    expect(plusSetStyleSpy).not.toHaveBeenCalled();
    expect(plusRemoveStyleSpy).not.toHaveBeenCalled();
    expect(minusSetStyleSpy).not.toHaveBeenCalled();
    expect(minusRemoveStyleSpy).not.toHaveBeenCalled();
    expect(plusSetAttrSpy).not.toHaveBeenCalled();
    expect(plusRemoveAttrSpy).not.toHaveBeenCalled();

    // 1) Separating handles beyond HANDLE_HIT_TARGET_SCREEN_PX clears stale offsets
    rectPlus = makeRect(100, 200);
    rectMinus = makeRect(200, 200);
    act(() => {
      setMockZoom(0.6);
    });
    flushFrames();
    expect(handlePlus.style.getPropertyValue('--planner-hit-offset-y')).toBe('');
    expect(handleMinus.style.getPropertyValue('--planner-hit-offset-y')).toBe('');

    // 2) Switching from vertical (right) to horizontal (top) clears the orthogonal axis
    rectPlus = makeRect(100, 200);
    rectMinus = makeRect(110, 200);
    act(() => {
      setMockZoom(0.5);
    });
    flushFrames();
    expect(handlePlus.style.getPropertyValue('--planner-hit-offset-y')).not.toBe('');

    handlePlus.classList.remove('react-flow__handle-right');
    handlePlus.classList.add('react-flow__handle-top');
    handleMinus.classList.remove('react-flow__handle-right');
    handleMinus.classList.add('react-flow__handle-top');
    rectPlus = makeRect(100, 200);
    rectMinus = makeRect(100, 210);
    act(() => {
      setMockZoom(0.75);
    });
    flushFrames();
    expect(handlePlus.style.getPropertyValue('--planner-hit-offset-y')).toBe('');
    expect(handlePlus.style.getPropertyValue('--planner-hit-offset-x')).not.toBe('');

    // 3) Becoming non-connectable clears remaining inline offsets
    handlePlus.classList.remove('connectable');
    act(() => {
      setMockZoom(0.8);
    });
    flushFrames();
    expect(handlePlus.style.getPropertyValue('--planner-hit-offset-x')).toBe('');
    expect(handlePlus.style.getPropertyValue('--planner-hit-offset-y')).toBe('');
  });

  it('does not re-run markErrorEdgesZIndex on node/edge hover while preserving error edge zIndex', () => {
    // High load + long thin cable triggers voltage drop > 3 % -> ERROR_EDGE_Z_INDEX
    const nodes: Node[] = [
      {
        id: 'battery-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'consumer-1',
        type: 'consumer',
        position: { x: 300, y: 0 },
        data: { label: 'Verbraucher', watts: 600 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'cable-error',
        source: 'battery-1',
        target: 'consumer-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 1.5, length: 10 },
      },
    ];
    plannerState = createInitialPlannerState(nodes, edges);

    render(<FlowCanvas />);
    expect(metrics.lastEdgesProp[0]?.zIndex).toBe(ERROR_EDGE_Z_INDEX);
    const callsAfterMount = metrics.calculatePathVoltageDropCalls;
    expect(callsAfterMount).toBeGreaterThan(0);

    // Hover node, leave, hover edge, leave
    act(() => {
      updatePlannerState({ highlightedNodeId: 'battery-1' });
    });
    expect(metrics.lastEdgesProp[0]?.zIndex).toBe(ERROR_EDGE_Z_INDEX);

    act(() => {
      updatePlannerState({ highlightedNodeId: null });
    });
    act(() => {
      updatePlannerState({ highlightedEdgeId: 'cable-error' });
    });
    expect(metrics.lastEdgesProp[0]?.zIndex).toBe(ERROR_EDGE_Z_INDEX);

    act(() => {
      updatePlannerState({ highlightedEdgeId: null });
    });
    expect(metrics.lastEdgesProp[0]?.zIndex).toBe(ERROR_EDGE_Z_INDEX);

    // Voltage drop calculation was NOT re-run on any hover transition
    expect(metrics.calculatePathVoltageDropCalls).toBe(callsAfterMount);
  });

  it('skips markErrorEdgesZIndex on every drag frame in detail view when edges have explicit lengths', () => {
    const nodes: Node[] = [
      {
        id: 'battery-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'consumer-1',
        type: 'consumer',
        position: { x: 300, y: 0 },
        data: { label: 'Verbraucher', watts: 600 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'cable-error',
        source: 'battery-1',
        target: 'consumer-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 1.5, length: 10 },
      },
    ];
    plannerState = { ...createInitialPlannerState(nodes, edges), electricalRevision: 1 };
    const markSpy = vi.spyOn(errorEdgesModule, 'markErrorEdgesZIndex');

    render(<FlowCanvas />);
    expect(metrics.lastEdgesProp[0]?.zIndex).toBe(ERROR_EDGE_Z_INDEX);
    const markCallsAfterMount = markSpy.mock.calls.length;
    const dropCallsAfterMount = metrics.calculatePathVoltageDropCalls;
    expect(markCallsAfterMount).toBeGreaterThan(0);

    // 30 drag frames update node positions without bumping electricalRevision
    for (let frame = 1; frame <= 30; frame += 1) {
      act(() => {
        const nextNodes = plannerState.nodes.map((node) =>
          node.id === 'consumer-1' ? { ...node, position: { x: 300 + frame * 10, y: frame * 5 } } : node
        );
        updatePlannerState({ nodes: nextNodes });
      });
    }

    expect(markSpy).toHaveBeenCalledTimes(markCallsAfterMount);
    expect(metrics.calculatePathVoltageDropCalls).toBe(dropCallsAfterMount);
    expect(metrics.lastEdgesProp[0]?.zIndex).toBe(ERROR_EDGE_Z_INDEX);

    // An electrical edit increments electricalRevision and recomputes error edges
    act(() => {
      const nextNodes = plannerState.nodes.map((node) =>
        node.id === 'consumer-1' ? { ...node, data: { ...node.data, watts: 12 } } : node
      );
      updatePlannerState({ nodes: nextNodes, electricalRevision: 2 });
    });
    expect(markSpy).toHaveBeenCalledTimes(markCallsAfterMount + 1);
    expect(metrics.lastEdgesProp[0]?.zIndex).toBeUndefined();
  });

  it('skips markErrorEdgesZIndex on drag frames when edges rely on cached cableRoutes', () => {
    const nodes: Node[] = [
      {
        id: 'battery-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'consumer-1',
        type: 'consumer',
        position: { x: 10, y: 0 },
        data: { label: 'Verbraucher', watts: 600 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'cable-routed',
        source: 'battery-1',
        target: 'consumer-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 2.5 },
      },
    ];
    mockCableRoutes = new Map<string, PathResult>([
      [
        'cable-routed',
        {
          path: 'M 0,0 L 1000,0',
          waypoints: [
            { x: 0, y: 0 },
            { x: 1000, y: 0 },
          ],
          labelX: 500,
          labelY: 0,
          offsetX: 0,
          offsetY: 0,
          length: 1000,
          bends: 0,
          crossings: 0,
          usedSearch: 'astar',
        },
      ],
    ]);
    plannerState = { ...createInitialPlannerState(nodes, edges), electricalRevision: 1 };
    const markSpy = vi.spyOn(errorEdgesModule, 'markErrorEdgesZIndex');

    render(<FlowCanvas />);
    expect(metrics.lastEdgesProp[0]?.zIndex).toBe(ERROR_EDGE_Z_INDEX);
    const markCallsAfterMount = markSpy.mock.calls.length;

    for (let frame = 1; frame <= 15; frame += 1) {
      act(() => {
        const nextNodes = plannerState.nodes.map((node) =>
          node.id === 'consumer-1' ? { ...node, position: { x: 10 + frame * 12, y: 0 } } : node
        );
        updatePlannerState({ nodes: nextNodes });
      });
    }

    expect(markSpy).toHaveBeenCalledTimes(markCallsAfterMount);
    expect(metrics.lastEdgesProp[0]?.zIndex).toBe(ERROR_EDGE_Z_INDEX);
  });

  it('reuses canonical getCableCurrents cache and skips markErrorEdgesZIndex during single-line view drags', async () => {
    const nodes: Node[] = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'c1',
        type: 'consumer',
        position: { x: 300, y: 0 },
        data: { label: 'Verbraucher', watts: 600 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'e-plus',
        source: 'bat',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 1.5, length: 10 },
      },
      {
        id: 'e-minus',
        source: 'bat',
        target: 'c1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', crossSection: 1.5, length: 10 },
      },
    ];

    // Warm up canonical cache before mounting single-line view
    const warmModel = currentFlow.getCableCurrents(nodes, edges);
    const currentsSpy = vi.spyOn(currentFlow, 'getCableCurrents');

    plannerState = {
      ...createInitialPlannerState(nodes, edges),
      planView: 'single-line',
      electricalRevision: 1,
    };
    const markSpy = vi.spyOn(errorEdgesModule, 'markErrorEdgesZIndex');

    render(<FlowCanvas />);

    // Wait for async singleLineProjector import to settle and bundle the two edges into one
    await waitFor(() => {
      expect(metrics.lastEdgesProp).toHaveLength(1);
    });

    // Single-line evaluation hit canonical modelCache (same model object, 0 extra solves)
    // and marked the error edge identically to detail view
    expect(currentsSpy).toHaveBeenCalled();
    for (const result of currentsSpy.mock.results) {
      expect(result.value).toBe(warmModel);
    }
    expect(metrics.lastEdgesProp[0]?.zIndex).toBe(ERROR_EDGE_Z_INDEX);

    const markCallsAfterProjection = markSpy.mock.calls.length;
    const dropCallsAfterProjection = metrics.calculatePathVoltageDropCalls;

    for (let frame = 1; frame <= 20; frame += 1) {
      act(() => {
        const nextNodes = plannerState.nodes.map((node) =>
          node.id === 'c1' ? { ...node, position: { x: 300 + frame * 10, y: frame * 4 } } : node
        );
        updatePlannerState({ nodes: nextNodes });
      });
    }

    expect(markSpy).toHaveBeenCalledTimes(markCallsAfterProjection);
    expect(metrics.calculatePathVoltageDropCalls).toBe(dropCallsAfterProjection);
    expect(metrics.lastEdgesProp[0]?.zIndex).toBe(ERROR_EDGE_Z_INDEX);
  });

  it('recomputes endpoint-distance fallback edges during drag when neither length nor cableRoutes exist', () => {
    const nodes: Node[] = [
      {
        id: 'battery-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'consumer-1',
        type: 'consumer',
        position: { x: 10, y: 0 },
        data: { label: 'Verbraucher', watts: 600 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'cable-unrouted',
        source: 'battery-1',
        target: 'consumer-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 2.5 },
      },
    ];
    plannerState = { ...createInitialPlannerState(nodes, edges), electricalRevision: 1 };

    render(<FlowCanvas />);
    // 10 px = 0.1 m -> under 3 % voltage drop limit
    expect(metrics.lastEdgesProp[0]?.zIndex).toBeUndefined();

    // Drag consumer far away (1000 px = 10 m) -> exceeds 3 % voltage drop limit
    act(() => {
      const farNodes = plannerState.nodes.map((node) =>
        node.id === 'consumer-1' ? { ...node, position: { x: 1000, y: 0 } } : node
      );
      updatePlannerState({ nodes: farNodes });
    });
    expect(metrics.lastEdgesProp[0]?.zIndex).toBe(ERROR_EDGE_Z_INDEX);

    // Drag consumer back close (10 px = 0.1 m) -> clears error zIndex
    act(() => {
      const nearNodes = plannerState.nodes.map((node) =>
        node.id === 'consumer-1' ? { ...node, position: { x: 10, y: 0 } } : node
      );
      updatePlannerState({ nodes: nearNodes });
    });
    expect(metrics.lastEdgesProp[0]?.zIndex).toBeUndefined();
  });

  it('skips applyLeitungAria and getCableCurrents on 30 drag frames in detail view with stored lengths', () => {
    const nodes: Node[] = [
      {
        id: 'battery-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'consumer-1',
        type: 'consumer',
        position: { x: 300, y: 0 },
        data: { label: 'Verbraucher', watts: 600 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'cable-explicit',
        source: 'battery-1',
        target: 'consumer-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 6, length: 2.5 },
      },
    ];
    plannerState = { ...createInitialPlannerState(nodes, edges), electricalRevision: 1 };
    const ariaSpy = vi.spyOn(leitungAriaModule, 'applyLeitungAria');
    const currentsSpy = vi.spyOn(currentFlow, 'getCableCurrents');

    render(<FlowCanvas />);
    const initialEdge = metrics.lastEdgesProp[0];
    expect(initialEdge?.ariaLabel).toBe('Gleichstromleitung, 6 Quadratmillimeter, 2,5 Meter');
    expect(
      (initialEdge?.domAttributes as Record<string, string | undefined> | undefined)?.['aria-roledescription']
    ).toBe(LEITUNG_ROLLENBESCHREIBUNG);

    const ariaCallsAfterMount = ariaSpy.mock.calls.length;
    const currentsCallsAfterMount = currentsSpy.mock.calls.length;
    expect(ariaCallsAfterMount).toBeGreaterThan(0);

    for (let frame = 1; frame <= 30; frame += 1) {
      act(() => {
        const nextNodes = plannerState.nodes.map((node) =>
          node.id === 'consumer-1' ? { ...node, position: { x: 300 + frame * 10, y: frame * 5 } } : node
        );
        updatePlannerState({ nodes: nextNodes });
      });
    }

    expect(ariaSpy).toHaveBeenCalledTimes(ariaCallsAfterMount);
    expect(currentsSpy).toHaveBeenCalledTimes(currentsCallsAfterMount);
    expect(metrics.lastEdgesProp[0]?.ariaLabel).toBe('Gleichstromleitung, 6 Quadratmillimeter, 2,5 Meter');
    expect(
      (metrics.lastEdgesProp[0]?.domAttributes as Record<string, string | undefined> | undefined)?.[
        'aria-roledescription'
      ]
    ).toBe(LEITUNG_ROLLENBESCHREIBUNG);
  });

  it('skips applyLeitungAria and getCableCurrents on 15 drag frames with cached cableRoutes', () => {
    const nodes: Node[] = [
      {
        id: 'battery-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'consumer-1',
        type: 'consumer',
        position: { x: 10, y: 0 },
        data: { label: 'Verbraucher', watts: 120 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'cable-routed-aria',
        source: 'battery-1',
        target: 'consumer-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 4 },
      },
    ];
    mockCableRoutes = new Map<string, PathResult>([
      [
        'cable-routed-aria',
        {
          path: 'M 0,0 L 350,0',
          waypoints: [
            { x: 0, y: 0 },
            { x: 350, y: 0 },
          ],
          labelX: 175,
          labelY: 0,
          offsetX: 0,
          offsetY: 0,
          length: 350,
          bends: 0,
          crossings: 0,
          usedSearch: 'astar',
        },
      ],
    ]);
    plannerState = { ...createInitialPlannerState(nodes, edges), electricalRevision: 1 };
    const ariaSpy = vi.spyOn(leitungAriaModule, 'applyLeitungAria');
    const currentsSpy = vi.spyOn(currentFlow, 'getCableCurrents');

    render(<FlowCanvas />);
    const expectedLabel = metrics.lastEdgesProp[0]?.ariaLabel;
    expect(expectedLabel).toContain('Gleichstromleitung, 4 Quadratmillimeter, 3,5 Meter');
    expect(
      (metrics.lastEdgesProp[0]?.domAttributes as Record<string, string | undefined> | undefined)?.[
        'aria-roledescription'
      ]
    ).toBe(LEITUNG_ROLLENBESCHREIBUNG);

    const ariaCallsAfterMount = ariaSpy.mock.calls.length;
    const currentsCallsAfterMount = currentsSpy.mock.calls.length;

    for (let frame = 1; frame <= 15; frame += 1) {
      act(() => {
        const nextNodes = plannerState.nodes.map((node) =>
          node.id === 'consumer-1' ? { ...node, position: { x: 10 + frame * 12, y: frame * 3 } } : node
        );
        updatePlannerState({ nodes: nextNodes });
      });
    }

    expect(ariaSpy).toHaveBeenCalledTimes(ariaCallsAfterMount);
    expect(currentsSpy).toHaveBeenCalledTimes(currentsCallsAfterMount);
    expect(metrics.lastEdgesProp[0]?.ariaLabel).toBe(expectedLabel);
    expect(
      (metrics.lastEdgesProp[0]?.domAttributes as Record<string, string | undefined> | undefined)?.[
        'aria-roledescription'
      ]
    ).toBe(LEITUNG_ROLLENBESCHREIBUNG);
  });

  it('skips applyLeitungAria and getCableCurrents on 20 drag frames in single-line view while preserving ARIA', async () => {
    const nodes: Node[] = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'c1',
        type: 'consumer',
        position: { x: 300, y: 0 },
        data: { label: 'Verbraucher', watts: 600 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'e-plus',
        source: 'bat',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 10, length: 4 },
      },
      {
        id: 'e-minus',
        source: 'bat',
        target: 'c1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', crossSection: 10, length: 4 },
      },
    ];

    plannerState = {
      ...createInitialPlannerState(nodes, edges),
      planView: 'single-line',
      electricalRevision: 1,
    };
    const ariaSpy = vi.spyOn(leitungAriaModule, 'applyLeitungAria');
    const currentsSpy = vi.spyOn(currentFlow, 'getCableCurrents');

    render(<FlowCanvas />);
    await waitFor(() => {
      expect(metrics.lastEdgesProp).toHaveLength(1);
    });

    const expectedLabel = metrics.lastEdgesProp[0]?.ariaLabel;
    expect(expectedLabel).toBe('Gleichstromleitung, 10 Quadratmillimeter, 4,0 Meter');
    expect(
      (metrics.lastEdgesProp[0]?.domAttributes as Record<string, string | undefined> | undefined)?.[
        'aria-roledescription'
      ]
    ).toBe(LEITUNG_ROLLENBESCHREIBUNG);

    const ariaCallsAfterProjection = ariaSpy.mock.calls.length;
    const currentsCallsAfterProjection = currentsSpy.mock.calls.length;

    for (let frame = 1; frame <= 20; frame += 1) {
      act(() => {
        const nextNodes = plannerState.nodes.map((node) =>
          node.id === 'c1' ? { ...node, position: { x: 300 + frame * 10, y: frame * 4 } } : node
        );
        updatePlannerState({ nodes: nextNodes });
      });
    }

    expect(ariaSpy).toHaveBeenCalledTimes(ariaCallsAfterProjection);
    expect(currentsSpy).toHaveBeenCalledTimes(currentsCallsAfterProjection);
    expect(metrics.lastEdgesProp[0]?.ariaLabel).toBe(expectedLabel);
    expect(
      (metrics.lastEdgesProp[0]?.domAttributes as Record<string, string | undefined> | undefined)?.[
        'aria-roledescription'
      ]
    ).toBe(LEITUNG_ROLLENBESCHREIBUNG);
  });

  it('updates ariaLabel live when dragging an endpoint-distance fallback edge and when electricalRevision increments', () => {
    const nodes: Node[] = [
      {
        id: 'battery-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'consumer-1',
        type: 'consumer',
        position: { x: 200, y: 0 },
        data: { label: 'Verbraucher', watts: 60 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'cable-fallback-aria',
        source: 'battery-1',
        target: 'consumer-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
    ];
    plannerState = { ...createInitialPlannerState(nodes, edges), electricalRevision: 1 };

    render(<FlowCanvas />);
    expect(metrics.lastEdgesProp[0]?.ariaLabel).toContain('2,0 Meter');

    // Drag consumer to x = 800 (8.0 m) -> endpoint-distance fallback updates ariaLabel live
    act(() => {
      const farNodes = plannerState.nodes.map((node) =>
        node.id === 'consumer-1' ? { ...node, position: { x: 800, y: 0 } } : node
      );
      updatePlannerState({ nodes: farNodes });
    });
    expect(metrics.lastEdgesProp[0]?.ariaLabel).toContain('8,0 Meter');

    // Now set an explicit length and bump electricalRevision -> electrical edit refreshes ariaLabel
    act(() => {
      const updatedEdges = plannerState.edges.map((edge) =>
        edge.id === 'cable-fallback-aria'
          ? { ...edge, data: { ...edge.data, length: 3, crossSection: 16 } }
          : edge
      );
      updatePlannerState({ edges: updatedEdges, electricalRevision: 2 });
    });
    expect(metrics.lastEdgesProp[0]?.ariaLabel).toBe('Gleichstromleitung, 16 Quadratmillimeter, 3,0 Meter');

    // Electrical edit on node watts with auto-sized crossSection updates ariaLabel when electricalRevision increments
    act(() => {
      const autoSizedEdges = plannerState.edges.map((edge) =>
        edge.id === 'cable-fallback-aria'
          ? { ...edge, data: { edgeDomain: 'DC_12V' as const, length: 5 } }
          : edge
      );
      updatePlannerState({ edges: autoSizedEdges, electricalRevision: 3 });
    });
    const lowLoadLabel = metrics.lastEdgesProp[0]?.ariaLabel;
    expect(lowLoadLabel).toContain('5,0 Meter');

    act(() => {
      const highLoadNodes = plannerState.nodes.map((node) =>
        node.id === 'consumer-1' ? { ...node, data: { ...node.data, watts: 600 } } : node
      );
      updatePlannerState({ nodes: highLoadNodes, electricalRevision: 4 });
    });
    const highLoadLabel = metrics.lastEdgesProp[0]?.ariaLabel;
    expect(highLoadLabel).toContain('5,0 Meter');
    expect(highLoadLabel).not.toBe(lowLoadLabel);
  });

  it('skips traceCircuit, circuitTraceLabel, and getCableCurrents on 30 drag frames with a selected node or edge in detail view', () => {
    const nodes: Node[] = [
      {
        id: 'battery-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'consumer-1',
        type: 'consumer',
        position: { x: 300, y: 0 },
        data: { label: 'Verbraucher', watts: 600 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'cable-trace-detail',
        source: 'battery-1',
        target: 'consumer-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 6, length: 2.5 },
      },
    ];
    plannerState = {
      ...createInitialPlannerState(nodes, edges),
      electricalRevision: 1,
      selectedNodes: nodes.slice(1, 2) as PlannerState['selectedNodes'],
      selectedEdges: [],
    };

    const traceSpy = vi.spyOn(circuitTraceModule, 'traceCircuit');
    const labelSpy = vi.spyOn(circuitTraceModule, 'circuitTraceLabel');
    const currentsSpy = vi.spyOn(currentFlow, 'getCableCurrents');

    const { getByTestId } = render(<FlowCanvas />);
    expect(getByTestId('circuit-trace-info')).toHaveTextContent('Batterie → Verbraucher');
    expect(getByTestId('circuit-trace-info')).toHaveTextContent('6 mm²');

    const traceCallsAfterMount = traceSpy.mock.calls.length;
    const labelCallsAfterMount = labelSpy.mock.calls.length;
    const currentsCallsAfterMount = currentsSpy.mock.calls.length;
    expect(traceCallsAfterMount).toBeGreaterThan(0);
    expect(labelCallsAfterMount).toBeGreaterThan(0);

    for (let frame = 1; frame <= 30; frame += 1) {
      act(() => {
        const nextNodes = plannerState.nodes.map((node) =>
          node.id === 'consumer-1' ? { ...node, position: { x: 300 + frame * 10, y: frame * 5 } } : node
        );
        updatePlannerState({
          nodes: nextNodes,
          selectedNodes: nextNodes.filter((node) => node.id === 'consumer-1'),
        });
      });
    }

    expect(traceSpy).toHaveBeenCalledTimes(traceCallsAfterMount);
    expect(labelSpy).toHaveBeenCalledTimes(labelCallsAfterMount);
    expect(currentsSpy).toHaveBeenCalledTimes(currentsCallsAfterMount);
    expect(getByTestId('circuit-trace-info')).toHaveTextContent('Batterie → Verbraucher');

    // Switch to selected edge and verify 30 drag frames also skip trace/label/current recomputation
    act(() => {
      updatePlannerState({ selectedNodes: [], selectedEdges: plannerState.edges.slice(0, 1) });
    });
    const traceCallsAfterEdgeSelect = traceSpy.mock.calls.length;
    const labelCallsAfterEdgeSelect = labelSpy.mock.calls.length;
    const currentsCallsAfterEdgeSelect = currentsSpy.mock.calls.length;
    expect(traceCallsAfterEdgeSelect).toBe(traceCallsAfterMount + 1);
    expect(labelCallsAfterEdgeSelect).toBe(labelCallsAfterMount + 1);

    for (let frame = 1; frame <= 30; frame += 1) {
      act(() => {
        const nextNodes = plannerState.nodes.map((node) =>
          node.id === 'consumer-1' ? { ...node, position: { x: 600 + frame * 10, y: frame * 3 } } : node
        );
        updatePlannerState({ nodes: nextNodes, selectedEdges: plannerState.edges.slice(0, 1) });
      });
    }

    expect(traceSpy).toHaveBeenCalledTimes(traceCallsAfterEdgeSelect);
    expect(labelSpy).toHaveBeenCalledTimes(labelCallsAfterEdgeSelect);
    expect(currentsSpy).toHaveBeenCalledTimes(currentsCallsAfterEdgeSelect);
    expect(getByTestId('circuit-trace-info')).toHaveTextContent('Batterie → Verbraucher');
  });

  it('skips traceCircuit, circuitTraceLabel, and getCableCurrents on 30 drag frames with a selected node in single-line view', async () => {
    const nodes: Node[] = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'c1',
        type: 'consumer',
        position: { x: 300, y: 0 },
        data: { label: 'Verbraucher', watts: 600 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'e-plus',
        source: 'bat',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 10, length: 4 },
      },
      {
        id: 'e-minus',
        source: 'bat',
        target: 'c1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', crossSection: 10, length: 4 },
      },
    ];

    plannerState = {
      ...createInitialPlannerState(nodes, edges),
      planView: 'single-line',
      electricalRevision: 1,
      selectedNodes: nodes.slice(1, 2) as PlannerState['selectedNodes'],
      selectedEdges: [],
    };

    const traceSpy = vi.spyOn(circuitTraceModule, 'traceCircuit');
    const labelSpy = vi.spyOn(circuitTraceModule, 'circuitTraceLabel');
    const currentsSpy = vi.spyOn(currentFlow, 'getCableCurrents');

    const { getByTestId } = render(<FlowCanvas />);
    await waitFor(() => {
      expect(metrics.lastEdgesProp).toHaveLength(1);
    });

    expect(getByTestId('circuit-trace-info')).toHaveTextContent('Batterie → Verbraucher');
    expect(getByTestId('circuit-trace-info')).toHaveTextContent('10 mm²');

    const traceCallsAfterProjection = traceSpy.mock.calls.length;
    const labelCallsAfterProjection = labelSpy.mock.calls.length;
    const currentsCallsAfterProjection = currentsSpy.mock.calls.length;

    for (let frame = 1; frame <= 30; frame += 1) {
      act(() => {
        const nextNodes = plannerState.nodes.map((node) =>
          node.id === 'c1' ? { ...node, position: { x: 300 + frame * 10, y: frame * 4 } } : node
        );
        updatePlannerState({
          nodes: nextNodes,
          selectedNodes: nextNodes.filter((node) => node.id === 'c1'),
        });
      });
    }

    expect(traceSpy).toHaveBeenCalledTimes(traceCallsAfterProjection);
    expect(labelSpy).toHaveBeenCalledTimes(labelCallsAfterProjection);
    expect(currentsSpy).toHaveBeenCalledTimes(currentsCallsAfterProjection);
    expect(getByTestId('circuit-trace-info')).toHaveTextContent('Batterie → Verbraucher');
    expect(getByTestId('circuit-trace-info')).toHaveTextContent('10 mm²');
  });

  it('updates traceLabel on node label edits, electrical edits, selection changes, view switches, and water-mode edits', async () => {
    const nodes: Node[] = [
      {
        id: 'battery-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'consumer-1',
        type: 'consumer',
        position: { x: 300, y: 0 },
        data: { label: 'Verbraucher', watts: 64 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'e-plus',
        source: 'battery-1',
        target: 'consumer-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 2.5, length: 3 },
      },
      {
        id: 'e-minus',
        source: 'battery-1',
        target: 'consumer-1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', crossSection: 2.5, length: 3 },
      },
    ];
    const waterNodes: Node[] = [
      { id: 'tank-1', type: 'waterTank', position: { x: 0, y: 0 }, data: { label: 'Frischwasser' } },
      { id: 'tap-1', type: 'waterTap', position: { x: 240, y: 0 }, data: { label: 'Wasserhahn' } },
    ];
    const waterEdges: Edge[] = [{ id: 'w-1', source: 'tank-1', target: 'tap-1', data: { crossSection: 10 } }];

    plannerState = {
      ...createInitialPlannerState(nodes, edges),
      waterNodes,
      waterEdges,
      electricalRevision: 1,
      selectedNodes: nodes.slice(1, 2) as PlannerState['selectedNodes'],
      selectedEdges: [],
    };

    const { getByTestId, queryByTestId } = render(<FlowCanvas />);
    const initialTraceText = getByTestId('circuit-trace-info').textContent ?? '';
    expect(initialTraceText).toContain('Batterie → Verbraucher');
    expect(initialTraceText).toContain('12 V');
    expect(initialTraceText).toContain('2,5 mm²');

    // Node label edit increments electricalRevision -> traceLabel updates immediately
    act(() => {
      const renamedNodes = plannerState.nodes.map((node) =>
        node.id === 'consumer-1' ? { ...node, data: { ...node.data, label: 'Kühlbox' } } : node
      );
      updatePlannerState({
        nodes: renamedNodes,
        selectedNodes: renamedNodes.filter((node) => node.id === 'consumer-1'),
        electricalRevision: 2,
      });
    });
    const renamedTraceText = getByTestId('circuit-trace-info').textContent ?? '';
    expect(renamedTraceText).toContain('Batterie → Kühlbox');
    expect(renamedTraceText).toContain('2,5 mm²');

    // Electrical edit increments electricalRevision -> current and cross-section refresh
    act(() => {
      const heavierNodes = plannerState.nodes.map((node) =>
        node.id === 'consumer-1' ? { ...node, data: { ...node.data, watts: 256 } } : node
      );
      const thickerEdges = plannerState.edges.map((edge) => ({
        ...edge,
        data: { ...edge.data, crossSection: 6 },
      }));
      updatePlannerState({
        nodes: heavierNodes,
        edges: thickerEdges,
        selectedNodes: heavierNodes.filter((node) => node.id === 'consumer-1'),
        electricalRevision: 3,
      });
    });
    const electricalEditedText = getByTestId('circuit-trace-info').textContent ?? '';
    expect(electricalEditedText).toContain('Batterie → Kühlbox');
    expect(electricalEditedText).toContain('6 mm²');
    expect(electricalEditedText).not.toBe(renamedTraceText);

    // Clearing selection hides traceLabel; selecting edge restores it
    act(() => {
      updatePlannerState({ selectedNodes: [], selectedEdges: [] });
    });
    expect(queryByTestId('circuit-trace-info')).not.toBeInTheDocument();

    act(() => {
      updatePlannerState({ selectedEdges: plannerState.edges.slice(0, 1) });
    });
    expect(getByTestId('circuit-trace-info')).toHaveTextContent(electricalEditedText);

    // View switch to single-line and back preserves accurate traceLabel
    act(() => {
      updatePlannerState({ planView: 'single-line' });
    });
    await waitFor(() => {
      expect(metrics.lastEdgesProp).toHaveLength(1);
    });
    expect(getByTestId('circuit-trace-info')).toHaveTextContent(electricalEditedText);

    act(() => {
      updatePlannerState({ planView: 'detail' });
    });
    expect(getByTestId('circuit-trace-info')).toHaveTextContent(electricalEditedText);

    // Switching to water mode and editing water node label without bumping electricalRevision updates traceLabel
    act(() => {
      updatePlannerState({
        viewMode: 'water',
        selectedNodes: waterNodes.slice(1, 2) as PlannerState['selectedNodes'],
        selectedEdges: [],
      });
    });
    expect(getByTestId('circuit-trace-info')).toHaveTextContent('Frischwasser → Wasserhahn');

    act(() => {
      const renamedWaterNodes = plannerState.waterNodes.map((node) =>
        node.id === 'tap-1' ? { ...node, data: { ...node.data, label: 'Küchenhahn' } } : node
      );
      updatePlannerState({
        waterNodes: renamedWaterNodes,
        selectedNodes: renamedWaterNodes.filter((node) => node.id === 'tap-1'),
      });
    });
    expect(getByTestId('circuit-trace-info')).toHaveTextContent('Frischwasser → Küchenhahn');
  });
});
