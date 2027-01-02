import React, { Profiler } from 'react';
import { act, render } from '@testing-library/react';
import { Position, useReactFlow, type Edge } from '@xyflow/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CableEdge, { type CableEdgeData } from './CableEdge';
import {
  usePlannerStore,
  getElectricalSnapshot,
  getSnapshotCumulativeDrop,
} from '../../store/usePlannerStore';
import type { PlannerFlowNode } from '../../store/slices/types';
import { clearCableRoutes, publishCableRoutes } from './utils/cableRouteStore';
import type { PathResult } from './utils/pathfinding';
import { crossingSegmentsNear } from './utils/routingCache';
import * as currentFlow from '../../lib/electricalGraph/currentFlow';
import * as dcVoltageIslands from '../../lib/electricalGraph/dcVoltageIslands';
import * as vdeStandards from '../../lib/vde-standards';
import * as terminals from '../../lib/domain/terminals';
import { assessCableSelection } from '../../lib/electrical';
import { type MockBaseEdgeProps } from '../../test-helpers/reactflowMocks';

const baseEdgeRenderCounts = new Map<string, number>();

vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual<typeof import('@xyflow/react')>('@xyflow/react');
  return {
    ...actual,
    BaseEdge: vi.fn(({ id, path, style, markerEnd }: MockBaseEdgeProps) => {
      if (id) {
        baseEdgeRenderCounts.set(id, (baseEdgeRenderCounts.get(id) ?? 0) + 1);
      }
      return (
        <path
          data-testid={`base-edge-${id ?? 'unknown'}`}
          id={id}
          d={path}
          style={style}
          markerEnd={markerEnd}
        />
      );
    }),
    EdgeLabelRenderer: vi.fn(({ children }: { children?: React.ReactNode }) => (
      <div data-testid="edge-label-renderer">{children}</div>
    )),
    useReactFlow: vi.fn(),
  };
});

vi.mock('./utils/routingCache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./utils/routingCache')>();
  return {
    ...actual,
    crossingSegmentsNear: vi.fn(actual.crossingSegmentsNear),
  };
});

const mockReactFlow = (partial: object) =>
  vi.mocked(useReactFlow).mockReturnValue(partial as unknown as ReturnType<typeof useReactFlow>);

function makePublishedRoute(edgeIndex: number): PathResult {
  const y = 40 + edgeIndex * 60;
  return {
    path: `M 0,${y} L 200,${y}`,
    waypoints: [
      { x: 0, y },
      { x: 200, y },
    ],
    labelX: 100,
    labelY: y,
    offsetX: 0,
    offsetY: 0,
    length: 200,
    bends: 0,
    crossings: 0,
    usedSearch: 'astar',
  };
}

function buildMultiNodePlan(): {
  nodes: PlannerFlowNode[];
  edges: Edge<CableEdgeData>[];
  routes: Map<string, PathResult>;
} {
  const nodes: PlannerFlowNode[] = [
    {
      id: 'n1',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { label: 'Batterie', nominalVoltage: 12.8 },
    },
    { id: 'n2', type: 'shunt', position: { x: 240, y: 0 }, data: { label: 'Shunt' } },
    { id: 'n3', type: 'busbar', position: { x: 480, y: 0 }, data: { label: 'Schiene' } },
    { id: 'n4', type: 'fuse', position: { x: 720, y: 0 }, data: { label: 'Sicherung' } },
    { id: 'n5', type: 'consumer', position: { x: 960, y: 0 }, data: { label: 'Kühlschrank', watts: 60 } },
    { id: 'n6', type: 'consumer', position: { x: 960, y: 180 }, data: { label: 'Licht', watts: 24 } },
  ];

  const edges: Edge<CableEdgeData>[] = [
    {
      id: 'e1',
      source: 'n1',
      target: 'n2',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 1, crossSection: 25, fuseSize: 100, edgeDomain: 'DC_12V' },
    },
    {
      id: 'e2',
      source: 'n2',
      target: 'n3',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 1, crossSection: 25, fuseSize: 100, edgeDomain: 'DC_12V' },
    },
    {
      id: 'e3',
      source: 'n3',
      target: 'n4',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 1.5, crossSection: 16, fuseSize: 60, edgeDomain: 'DC_12V' },
    },
    {
      id: 'e4',
      source: 'n4',
      target: 'n5',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 3, crossSection: 4, fuseSize: 15, edgeDomain: 'DC_12V' },
    },
    {
      id: 'e5',
      source: 'n4',
      target: 'n6',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 4, crossSection: 2.5, fuseSize: 10, edgeDomain: 'DC_12V' },
    },
  ];

  const routes = new Map<string, PathResult>();
  edges.forEach((edge, idx) => {
    routes.set(edge.id, makePublishedRoute(idx));
  });

  return { nodes, edges, routes };
}

const onProfilerRender = (counts: Map<string, number>) => (id: string) => {
  counts.set(id, (counts.get(id) ?? 0) + 1);
};

interface EdgeSlotProps {
  edge: Edge<CableEdgeData>;
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  onRender: (id: string) => void;
}

const MemoizedEdgeSlot = React.memo(function MemoizedEdgeSlot({
  edge,
  sourceX,
  sourceY,
  targetX,
  targetY,
  onRender,
}: EdgeSlotProps) {
  return (
    <Profiler id={edge.id} onRender={onRender}>
      <CableEdge
        id={edge.id}
        source={edge.source}
        target={edge.target}
        sourceX={sourceX}
        sourceY={sourceY}
        targetX={targetX}
        targetY={targetY}
        sourcePosition={Position.Right}
        targetPosition={Position.Left}
        data={edge.data}
        selected={false}
        sourceHandle={edge.sourceHandle}
        targetHandle={edge.targetHandle}
      />
    </Profiler>
  );
});

describe('CableEdge drag render performance & lazy fallback routing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    baseEdgeRenderCounts.clear();
    const getNode = vi.fn((id: string) => usePlannerStore.getState().nodes.find((n) => n.id === id));
    const getNodes = vi.fn(() => usePlannerStore.getState().nodes);
    mockReactFlow({ getNode, getNodes });
    act(() => {
      clearCableRoutes();
      usePlannerStore.setState({ nodes: [], edges: [], waterNodes: [], waterEdges: [] });
    });
  });

  afterEach(() => {
    act(() => {
      clearCableRoutes();
      usePlannerStore.setState({ nodes: [], edges: [], waterNodes: [], waterEdges: [] });
    });
  });

  it('does not re-render unrelated CableEdge instances or call crossingSegmentsNear during node drag frames when globalRoute is active', () => {
    const { nodes, edges, routes } = buildMultiNodePlan();
    const profilerCounts = new Map<string, number>();
    const handleRender = onProfilerRender(profilerCounts);

    act(() => {
      usePlannerStore.setState({ nodes, edges });
      publishCableRoutes(routes);
    });

    const renderPlan = (draggedSourceX = 0, draggedSourceY = 0) => (
      <svg>
        {edges.map((edge, index) => (
          <MemoizedEdgeSlot
            key={edge.id}
            edge={edge}
            sourceX={edge.id === 'e1' ? draggedSourceX : index * 200}
            sourceY={edge.id === 'e1' ? draggedSourceY : 0}
            targetX={(index + 1) * 200}
            targetY={0}
            onRender={handleRender}
          />
        ))}
      </svg>
    );

    const { rerender } = render(renderPlan());

    // Initial mount with active globalRoute must never invoke crossingSegmentsNear.
    expect(vi.mocked(crossingSegmentsNear)).toHaveBeenCalledTimes(0);

    // Reset counters after initial mount.
    profilerCounts.clear();
    baseEdgeRenderCounts.clear();

    // Simulate 5 pointer-move drag frames for node n1 (connected only to e1).
    for (let frame = 1; frame <= 5; frame++) {
      act(() => {
        usePlannerStore.getState().onNodesChange([
          {
            type: 'position',
            id: 'n1',
            position: { x: frame * 12, y: frame * 8 },
            dragging: true,
          },
        ]);
      });
      // React Flow updates sourceX/sourceY only for edges attached to the dragged node (e1).
      rerender(renderPlan(frame * 12, frame * 8));
    }

    // Unrelated edges (e2..e5) must perform zero React re-renders across all drag frames.
    for (const unrelatedId of ['e2', 'e3', 'e4', 'e5']) {
      expect(profilerCounts.get(unrelatedId) ?? 0).toBe(0);
      expect(baseEdgeRenderCounts.get(unrelatedId) ?? 0).toBe(0);
    }

    // Connected edge e1 re-rendered due to its own prop updates, yet crossingSegmentsNear
    // must still never be called while globalRoute is active.
    expect(baseEdgeRenderCounts.get('e1')).toBe(5);
    expect(vi.mocked(crossingSegmentsNear)).toHaveBeenCalledTimes(0);
  });

  it('computes fallback route via crossingSegmentsNear when globalRoute is absent, then stops calling it once globalRoute publishes', () => {
    const { nodes, edges, routes } = buildMultiNodePlan();

    act(() => {
      usePlannerStore.setState({ nodes, edges });
      clearCableRoutes();
    });

    const edge = edges[0]!;
    const { getByTestId } = render(
      <svg>
        <CableEdge
          id={edge.id}
          source={edge.source}
          target={edge.target}
          sourceX={0}
          sourceY={0}
          targetX={240}
          targetY={0}
          sourcePosition={Position.Right}
          targetPosition={Position.Left}
          data={edge.data}
          selected={false}
          sourceHandle={edge.sourceHandle}
          targetHandle={edge.targetHandle}
        />
      </svg>
    );

    expect(vi.mocked(crossingSegmentsNear)).toHaveBeenCalledTimes(1);
    const fallbackPath = getByTestId('base-edge-e1').getAttribute('d') ?? '';
    expect(fallbackPath.startsWith('M')).toBe(true);

    // Publish globalRoute and drag an unrelated node: crossingSegmentsNear must not be called again.
    vi.mocked(crossingSegmentsNear).mockClear();
    act(() => {
      publishCableRoutes(routes);
      usePlannerStore.getState().onNodesChange([
        {
          type: 'position',
          id: 'n5',
          position: { x: 1020, y: 40 },
          dragging: true,
        },
      ]);
    });

    expect(vi.mocked(crossingSegmentsNear)).toHaveBeenCalledTimes(0);
    expect(getByTestId('base-edge-e1').getAttribute('d')).toBe(routes.get('e1')?.path);
  });

  it('still re-renders and recomputes electrical values when a node electrical property changes', () => {
    const { nodes, edges, routes } = buildMultiNodePlan();

    act(() => {
      usePlannerStore.setState({ nodes, edges });
      publishCableRoutes(routes);
    });

    const edge = edges[3]!; // n4 -> n5 (consumer with 60 W)
    const { getByText } = render(
      <svg>
        <CableEdge
          id={edge.id}
          source={edge.source}
          target={edge.target}
          sourceX={720}
          sourceY={0}
          targetX={960}
          targetY={0}
          sourcePosition={Position.Right}
          targetPosition={Position.Left}
          data={{ length: 3, edgeDomain: 'DC_12V' }}
          selected={true}
          sourceHandle={edge.sourceHandle}
          targetHandle={edge.targetHandle}
        />
      </svg>
    );

    baseEdgeRenderCounts.clear();

    // Increasing consumer power from 60 W to 480 W must trigger re-render and raise recommended cross-section.
    act(() => {
      usePlannerStore.getState().updateNodeData('n5', { watts: 480 });
    });

    expect(baseEdgeRenderCounts.get('e4') ?? 0).toBeGreaterThanOrEqual(1);
    expect(getByText(/16 mm² · 3,0 m/)).toBeInTheDocument();
  });

  it('zeigt nach einer Wirkungsgrad-Änderung am ENTFERNTEN Wechselrichter keinen veralteten Strom', () => {
    // `efficiency` steht nicht in plannerGraphSignature, und e1 (Batterie → Shunt)
    // hat den Wechselrichter nicht als Endpunkt: Kein Endpunkt-Trigger, kein
    // Signatur-Trigger. Der Strom muss trotzdem dem Modell folgen.
    const nodes: PlannerFlowNode[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { nominalVoltage: 12.8 } },
      { id: 'sh', type: 'shunt', position: { x: 240, y: 0 }, data: { label: 'Shunt' } },
      { id: 'inv', type: 'inverter', position: { x: 480, y: 0 }, data: { watts: 1000, efficiency: 0.95 } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e1',
        source: 'bat',
        target: 'sh',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e2',
        source: 'sh',
        target: 'inv',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, edgeDomain: 'DC_12V' },
      },
    ];
    const currentOf = () => {
      const state = usePlannerStore.getState();
      return (
        currentFlow.getCableCurrents(state.nodes, state.edges).byEdgeId.get('e1')?.operatingCurrent ?? null
      );
    };

    act(() => {
      usePlannerStore.setState({ nodes, edges });
      publishCableRoutes(new Map([['e1', makePublishedRoute(0)]]));
    });
    const { container } = render(
      <svg>
        <CableEdge
          id="e1"
          source="bat"
          target="sh"
          sourceX={0}
          sourceY={0}
          targetX={240}
          targetY={0}
          sourcePosition={Position.Right}
          targetPosition={Position.Left}
          data={edges[0]!.data}
          selected={true}
          sourceHandle="plus"
          targetHandle="plus"
        />
      </svg>
    );

    // Das Label nennt keinen Strom, sondern den daraus empfohlenen Querschnitt.
    const shown = (amps: number) =>
      `${String(assessCableSelection(amps, 1, undefined, 'DC_12V').installedCrossSection).replace('.', ',')} mm²`;
    const before = currentOf();
    expect(before).not.toBeNull();
    expect(container.textContent).toContain(shown(before!));

    act(() => {
      usePlannerStore.getState().updateNodeData('inv', { efficiency: 0.4 });
    });

    const after = currentOf();
    expect(after!).toBeGreaterThan(before!);
    expect(shown(after!)).not.toBe(shown(before!));
    expect(container.textContent).toContain(shown(after!));
    expect(container.textContent).not.toContain(shown(before!));
  });

  it('aktualisiert kumulierte Spannungsfall-Fehler in CableEdge sofort nach einer Wirkungsgrad-Änderung', () => {
    // e1 (bat -> sh: 2 m, 16 mm²) + e2 (sh -> inv: 0,5 m, 16 mm²) mit 800 W Wechselrichter.
    // Bei efficiency 0,95 liegt der Gesamt-Drop unter 3 %; bei 0,40 überschreitet der
    // kumulierte Drop an sh + e2 das 3 %-Limit, obwohl state.edges referenzgleich bleibt.
    const nodes: PlannerFlowNode[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { nominalVoltage: 12.8, capacity: 200 } },
      { id: 'sh', type: 'shunt', position: { x: 240, y: 0 }, data: { label: 'Shunt' } },
      {
        id: 'inv',
        type: 'inverter',
        position: { x: 480, y: 0 },
        data: { watts: 800, continuousPower: 800, efficiency: 0.95 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e1',
        source: 'bat',
        target: 'sh',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1.5, crossSection: 16, fuseSize: 100, edgeDomain: 'DC_12V' },
      },
      {
        id: 'e2',
        source: 'sh',
        target: 'inv',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 0.5, crossSection: 16, fuseSize: 100, edgeDomain: 'DC_12V' },
      },
    ];

    act(() => {
      usePlannerStore.setState({ nodes, edges });
      publishCableRoutes(
        new Map([
          ['e1', makePublishedRoute(0)],
          ['e2', makePublishedRoute(1)],
        ])
      );
    });

    const { container } = render(
      <svg>
        <CableEdge
          id="e2"
          source="sh"
          target="inv"
          sourceX={240}
          sourceY={0}
          targetX={480}
          targetY={0}
          sourcePosition={Position.Right}
          targetPosition={Position.Left}
          data={edges[1]!.data}
          selected={true}
          sourceHandle="plus"
          targetHandle="plus"
        />
      </svg>
    );

    const edgesRefBefore = usePlannerStore.getState().edges;
    expect(container.querySelector('.edge-label--error')).toBeNull();

    act(() => {
      usePlannerStore.getState().updateNodeData('inv', { efficiency: 0.4 });
    });

    expect(usePlannerStore.getState().edges).toBe(edgesRefBefore);
    expect(container.querySelector('.edge-label--error')).not.toBeNull();
    expect(container.textContent).toContain('Gesamt-Drop');

    act(() => {
      usePlannerStore.getState().updateNodeData('inv', { efficiency: 0.95 });
    });

    expect(container.querySelector('.edge-label--error')).toBeNull();
  });

  it('does not re-render unrelated CableEdge instances when presentation-only label or notes change', () => {
    const { nodes, edges, routes } = buildMultiNodePlan();
    const profilerCounts = new Map<string, number>();
    const handleRender = onProfilerRender(profilerCounts);

    act(() => {
      usePlannerStore.setState({ nodes, edges });
      publishCableRoutes(routes);
    });

    render(
      <svg>
        {edges.map((edge, index) => (
          <MemoizedEdgeSlot
            key={edge.id}
            edge={edge}
            sourceX={index * 200}
            sourceY={0}
            targetX={(index + 1) * 200}
            targetY={0}
            onRender={handleRender}
          />
        ))}
      </svg>
    );

    profilerCounts.clear();
    baseEdgeRenderCounts.clear();

    // Editing label/notes on n5 (connected only to e4) must not re-render unrelated edges (e1, e2, e3, e5).
    act(() => {
      usePlannerStore
        .getState()
        .updateNodeData('n5', { label: 'Kompressorkühlbox', notes: 'Unter dem Bett' });
    });

    for (const unrelatedId of ['e1', 'e2', 'e3', 'e5']) {
      expect(profilerCounts.get(unrelatedId) ?? 0).toBe(0);
      expect(baseEdgeRenderCounts.get(unrelatedId) ?? 0).toBe(0);
    }
  });

  it('invokes getCableCurrents and getSystemVoltage zero times across 20 position-only drag frames and updates on electrical mutation', () => {
    const { nodes, edges, routes } = buildMultiNodePlan();
    const profilerCounts = new Map<string, number>();
    const handleRender = onProfilerRender(profilerCounts);

    act(() => {
      usePlannerStore.setState({ nodes, edges, electricalRevision: 1 });
      publishCableRoutes(routes);
    });

    const getCableCurrentsSpy = vi.spyOn(currentFlow, 'getCableCurrents');
    const resolveDcVoltageIslandsSpy = vi.spyOn(dcVoltageIslands, 'resolveDcVoltageIslands');
    const getSystemVoltageSpy = vi.spyOn(vdeStandards, 'getSystemVoltage');
    const formatWireIdSpy = vi.spyOn(terminals, 'formatWireId');

    const { container } = render(
      <svg>
        {edges.map((edge, index) => (
          <MemoizedEdgeSlot
            key={edge.id}
            edge={edge}
            sourceX={index * 200}
            sourceY={0}
            targetX={(index + 1) * 200}
            targetY={0}
            onRender={handleRender}
          />
        ))}
      </svg>
    );

    const mountSnapshot = getElectricalSnapshot(usePlannerStore.getState());
    expect(getSystemVoltageSpy).toHaveBeenCalled();
    expect(mountSnapshot.dcSystemVoltage).toBe(12.8);
    expect(mountSnapshot.totalWatts).toBe(84);
    expect(mountSnapshot.wireIdByEdgeId.get('e1')).toBe('-W01');
    expect(mountSnapshot.wireIdByEdgeId.get('e4')).toBe('-W04');

    // Clear counts after initial mount and run 20 position-only drag frames.
    getCableCurrentsSpy.mockClear();
    resolveDcVoltageIslandsSpy.mockClear();
    getSystemVoltageSpy.mockClear();
    formatWireIdSpy.mockClear();
    profilerCounts.clear();

    for (let frame = 1; frame <= 20; frame++) {
      act(() => {
        usePlannerStore.getState().onNodesChange([
          {
            type: 'position',
            id: 'n5',
            position: { x: 960 + frame * 10, y: frame * 6 },
            dragging: frame < 20,
          },
        ]);
      });
      expect(getElectricalSnapshot(usePlannerStore.getState())).toBe(mountSnapshot);
    }

    expect(getCableCurrentsSpy).toHaveBeenCalledTimes(0);
    expect(resolveDcVoltageIslandsSpy).toHaveBeenCalledTimes(0);
    expect(getSystemVoltageSpy).toHaveBeenCalledTimes(0);
    expect(formatWireIdSpy).toHaveBeenCalledTimes(0);

    // Mutate electrical properties -> electricalRevision increments and snapshot + mounted edges update.
    const revBeforeMutation = usePlannerStore.getState().electricalRevision;
    const dropBefore = getSnapshotCumulativeDrop(mountSnapshot, 'n4');
    const currentBefore = mountSnapshot.currentModel.byEdgeId.get('e4')?.operatingCurrent ?? 0;

    act(() => {
      usePlannerStore.getState().updateNodeData('n5', { watts: 480 });
    });

    const stateAfterWatts = usePlannerStore.getState();
    expect(stateAfterWatts.electricalRevision).toBe(revBeforeMutation + 1);
    const snapshotAfterWatts = getElectricalSnapshot(stateAfterWatts);
    expect(snapshotAfterWatts).not.toBe(mountSnapshot);
    expect(snapshotAfterWatts.totalWatts).toBe(504);
    expect(snapshotAfterWatts.currentModel.byEdgeId.get('e4')?.operatingCurrent).toBeGreaterThan(
      currentBefore
    );
    expect(getSnapshotCumulativeDrop(snapshotAfterWatts, 'n4')).toBeGreaterThan(dropBefore);

    // Change battery voltage -> dcSystemVoltage updates.
    act(() => {
      usePlannerStore.getState().updateNodeData('n1', { nominalVoltage: 25.6 });
    });
    const snapshotAfterVoltage = getElectricalSnapshot(usePlannerStore.getState());
    expect(snapshotAfterVoltage.dcSystemVoltage).toBe(25.6);

    // Reorder edges -> wireId updates.
    const reorderedEdges = [...edges.slice(1), edges[0]!];
    act(() => {
      usePlannerStore.getState().setEdges(reorderedEdges);
    });
    const snapshotAfterEdges = getElectricalSnapshot(usePlannerStore.getState());
    expect(snapshotAfterEdges.wireIdByEdgeId.get('e1')).toBe('-W05');
    expect(snapshotAfterEdges.wireIdByEdgeId.get('e2')).toBe('-W01');
    expect(container.textContent).toContain('-W05');

    getCableCurrentsSpy.mockRestore();
    resolveDcVoltageIslandsSpy.mockRestore();
    getSystemVoltageSpy.mockRestore();
    formatWireIdSpy.mockRestore();
  });

  it('invalidates the electrical snapshot when waterNodes change even while electricalRevision stays unchanged', () => {
    const { nodes, edges } = buildMultiNodePlan();
    const waterNodeA: PlannerFlowNode = {
      id: 'w-tank',
      type: 'freshWaterTank',
      position: { x: 0, y: 0 },
      data: { label: 'Frischwasser A' },
    };
    const waterNodeB: PlannerFlowNode = {
      id: 'w-tank',
      type: 'freshWaterTank',
      position: { x: 50, y: 0 },
      data: { label: 'Frischwasser B' },
    };

    act(() => {
      usePlannerStore.setState({ nodes, edges, waterNodes: [waterNodeA], electricalRevision: 3 });
    });
    const revBefore = usePlannerStore.getState().electricalRevision;
    const snapBefore = getElectricalSnapshot(usePlannerStore.getState());
    expect(snapBefore.waterNodesMap.get('w-tank')?.data.label).toBe('Frischwasser A');

    act(() => {
      usePlannerStore.getState().setWaterNodes([waterNodeB]);
    });
    expect(usePlannerStore.getState().electricalRevision).toBe(revBefore);
    const snapAfter = getElectricalSnapshot(usePlannerStore.getState());
    expect(snapAfter).not.toBe(snapBefore);
    expect(snapAfter.waterNodesMap.get('w-tank')?.data.label).toBe('Frischwasser B');
  });

  it('renders a healthy 230 V AC inverter output without false voltage drop error despite heavy 48 V DC upstream drop', () => {
    const nodes: PlannerFlowNode[] = [
      {
        id: 'bat-48',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: '48V Bank', nominalVoltage: 51.2, capacity: 100, chemistry: 'LiFePO4', role: 'house' },
      },
      {
        id: 'inv-48',
        type: 'inverter',
        position: { x: 250, y: 0 },
        data: { label: 'WR 3000W', watts: 3000, continuousPower: 3000 },
      },
      {
        id: 'ac-load',
        type: 'consumer230v',
        position: { x: 500, y: 0 },
        data: { label: 'Steckdose', watts: 2000 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-dc-heavy',
        source: 'bat-48',
        target: 'inv-48',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { edgeDomain: 'DC_12V', length: 12, crossSection: 6, fuseSize: 80, fuseType: 'mega' },
      },
      {
        id: 'e-ac-healthy',
        source: 'inv-48',
        target: 'ac-load',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        type: 'cableEdge',
        data: {
          edgeDomain: 'AC_230V',
          length: 10,
          crossSection: 2.5,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
        },
      },
    ];

    act(() => {
      usePlannerStore.setState({ nodes, edges, waterNodes: [], electricalRevision: 10 });
    });

    const snapshot = getElectricalSnapshot(usePlannerStore.getState());
    expect(Number(getSnapshotCumulativeDrop(snapshot, 'inv-48', 'DC_12V'))).toBeGreaterThan(2);
    expect(Number(getSnapshotCumulativeDrop(snapshot, 'inv-48', 'AC_230V'))).toBe(0);

    const { container } = render(
      <svg>
        <CableEdge
          id="e-ac-healthy"
          source="inv-48"
          target="ac-load"
          sourceX={250}
          sourceY={0}
          targetX={500}
          targetY={0}
          sourcePosition={Position.Right}
          targetPosition={Position.Left}
          sourceHandleId="ac_out"
          targetHandleId="ac_in"
          data={edges[1]!.data}
        />
      </svg>
    );

    expect(container.textContent).not.toContain('Spannungsfall');
  });
});
