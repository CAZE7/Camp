import { Profiler, type ReactNode } from 'react';
import { act, render, screen } from '@testing-library/react';
import { Position, useReactFlow, type Edge } from '@xyflow/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import InverterNode from './InverterNode';
import ConduitNode from './ConduitNode';
import WaterPipeEdge, { type WaterPipeEdgeData } from '../edges/WaterPipeEdge';
import { usePlannerStore } from '../../store/usePlannerStore';
import type { PlannerFlowNode, PlannerWaterEdge } from '../../store/slices/types';
import { clearCableRoutes, publishCableRoutes } from '../edges/utils/cableRouteStore';
import type { PathResult } from '../edges/utils/pathfinding';
import { asDivProps, type MockBaseEdgeProps, type MockHandleProps } from '../../test-helpers/reactflowMocks';

const mockUpdateNodeInternals = vi.fn();

vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual<typeof import('@xyflow/react')>('@xyflow/react');
  return {
    ...actual,
    Handle: ({ 'data-testid': testId, isConnectable, ...props }: MockHandleProps) => {
      const { position, ...rest } = props;
      return <div data-testid={testId || 'react-flow-handle'} {...asDivProps(rest)} />;
    },
    BaseEdge: vi.fn(({ id, path, style, markerEnd }: MockBaseEdgeProps) => (
      <path
        data-testid={`base-edge-${id ?? 'unknown'}`}
        id={id}
        d={path}
        style={style}
        markerEnd={markerEnd}
      />
    )),
    EdgeLabelRenderer: vi.fn(({ children }: { children?: ReactNode }) => (
      <div data-testid="edge-label-renderer">{children}</div>
    )),
    useReactFlow: vi.fn(),
    useUpdateNodeInternals: () => mockUpdateNodeInternals,
  };
});

function makePublishedRoute(index: number): PathResult {
  const y = 40 + index * 60;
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

const onProfilerRender = (counts: Map<string, number>) => (id: string) => {
  counts.set(id, (counts.get(id) ?? 0) + 1);
};

describe('Targeted snapshot selectors render performance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useReactFlow).mockReturnValue({
      getNode: (id: string) =>
        usePlannerStore.getState().waterNodes.find((n) => n.id === id) ??
        usePlannerStore.getState().nodes.find((n) => n.id === id) ??
        null,
      getNodes: () => usePlannerStore.getState().waterNodes,
    } as unknown as ReturnType<typeof useReactFlow>);
    act(() => {
      clearCableRoutes();
      usePlannerStore.setState((state) => ({
        nodes: [],
        edges: [],
        waterNodes: [],
        waterEdges: [],
        electricalRevision: state.electricalRevision + 1,
      }));
    });
  });

  afterEach(() => {
    act(() => {
      clearCableRoutes();
      usePlannerStore.setState((state) => ({
        nodes: [],
        edges: [],
        waterNodes: [],
        waterEdges: [],
        electricalRevision: state.electricalRevision + 1,
      }));
    });
  });

  it('causes 0 InverterNode re-renders across 60 unrelated drag frames and still reacts to electrical updates', () => {
    const nodes: PlannerFlowNode[] = [
      {
        id: 'bat-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12.8, capacity: 200, chemistry: 'LiFePO4' },
      },
      {
        id: 'inv-1',
        type: 'inverter',
        position: { x: 260, y: 0 },
        data: { label: 'Wechselrichter', continuousPower: 1500, concurrentDevices: ['ac-1'] },
      },
      {
        id: 'ac-1',
        type: 'consumer230v',
        position: { x: 520, y: 0 },
        data: { label: 'Kaffeemaschine', watts: 1000 },
      },
      {
        id: 'dc-load',
        type: 'consumer',
        position: { x: 260, y: 200 },
        data: { label: 'Licht', watts: 24 },
      },
    ];
    const edges: Edge[] = [
      {
        id: 'e-bat-inv',
        source: 'bat-1',
        target: 'inv-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 35, length: 1 },
      },
    ];

    act(() => {
      usePlannerStore.setState((state) => ({
        nodes,
        edges,
        electricalRevision: state.electricalRevision + 1,
      }));
    });

    const profilerCounts = new Map<string, number>();
    const inverterData = nodes[1]!.data;

    render(
      <Profiler id="inv-1" onRender={onProfilerRender(profilerCounts)}>
        <InverterNode id="inv-1" data={inverterData} />
      </Profiler>
    );

    expect(screen.getByText('12 V Eingang / 230 V Ausgang')).toBeInTheDocument();
    expect(screen.queryByText(/Überlastung!/)).not.toBeInTheDocument();

    profilerCounts.clear();

    for (let frame = 1; frame <= 60; frame++) {
      act(() => {
        usePlannerStore.getState().onNodesChange([
          {
            type: 'position',
            id: 'dc-load',
            position: { x: 260 + frame * 5, y: 200 + frame * 3 },
            dragging: frame < 60,
          },
        ]);
      });
    }

    expect(profilerCounts.get('inv-1') ?? 0).toBe(0);

    // Mutating a concurrent consumer's wattage must still trigger an update and show overload.
    act(() => {
      usePlannerStore.getState().updateNodeData('ac-1', { watts: 1800 });
    });
    expect(profilerCounts.get('inv-1') ?? 0).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Überlastung!/)).toBeInTheDocument();
  });

  it('causes 0 InverterNode and ConduitNode re-renders across 60 unrelated edge-array updates and reacts to assigned edge changes', () => {
    const nodes: PlannerFlowNode[] = [
      {
        id: 'bat-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', nominalVoltage: 12.8 },
      },
      {
        id: 'inv-1',
        type: 'inverter',
        position: { x: 260, y: 0 },
        data: { label: 'Wechselrichter', continuousPower: 1500 },
      },
      {
        id: 'cond-1',
        type: 'conduit',
        position: { x: 260, y: 200 },
        data: { label: 'Leerrohr', conduitType: 'EN 20', assignedEdges: ['e-assigned'] },
      },
    ];
    const baseEdges: Edge[] = [
      {
        id: 'e-assigned',
        source: 'bat-1',
        target: 'inv-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 1.5, length: 2 },
      },
      {
        id: 'e-unrelated',
        source: 'n-a',
        target: 'n-b',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 2.5, length: 1 },
      },
    ];

    act(() => {
      usePlannerStore.setState((state) => ({
        nodes,
        edges: baseEdges,
        electricalRevision: state.electricalRevision + 1,
      }));
    });

    const profilerCounts = new Map<string, number>();
    const handleRender = onProfilerRender(profilerCounts);

    render(
      <>
        <Profiler id="inv-1" onRender={handleRender}>
          <InverterNode id="inv-1" data={nodes[1]!.data} />
        </Profiler>
        <Profiler id="cond-1" onRender={handleRender}>
          <ConduitNode id="cond-1" data={nodes[2]!.data} />
        </Profiler>
      </>
    );

    expect(screen.getByText(/Füllgrad: 2,0%/i)).toBeInTheDocument();

    profilerCounts.clear();

    for (let i = 1; i <= 60; i++) {
      act(() => {
        usePlannerStore.getState().setEdges([
          baseEdges[0]!,
          {
            ...baseEdges[1]!,
            data: { edgeDomain: 'DC_12V', crossSection: 2.5, length: 1 + i * 0.1 },
          },
        ]);
      });
    }

    expect(profilerCounts.get('inv-1') ?? 0).toBe(0);
    expect(profilerCounts.get('cond-1') ?? 0).toBe(0);

    // Changing the assigned edge's crossSection must update ConduitNode.
    act(() => {
      usePlannerStore.getState().setEdges([
        {
          ...baseEdges[0]!,
          data: { edgeDomain: 'DC_12V', crossSection: 50, length: 2 },
        },
        baseEdges[1]!,
      ]);
    });
    expect(profilerCounts.get('cond-1') ?? 0).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByText('Kanal überfüllt! Gefahr durch Hitzestau in der Kabelbündelung.')
    ).toBeInTheDocument();

    // Attaching an ac_in edge to inv-1 must update InverterNode.
    act(() => {
      usePlannerStore.getState().setEdges([
        ...usePlannerStore.getState().edges,
        {
          id: 'e-ac-in',
          source: 'shore-1',
          target: 'inv-1',
          sourceHandle: 'plus',
          targetHandle: 'ac_in',
        },
      ]);
    });
    expect(profilerCounts.get('inv-1') ?? 0).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('230-V-Eingang oben')).toBeInTheDocument();
  });

  it('causes 0 WaterPipeEdge re-renders on untouched pipes across 60 unrelated water-edge edits and updates when a parallel sibling is added', () => {
    const waterNodes: PlannerFlowNode[] = [
      { id: 'tank', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: { label: 'Tank' } },
      { id: 'pump', type: 'waterPump', position: { x: 240, y: 0 }, data: { label: 'Pumpe' } },
      { id: 'sink', type: 'sink', position: { x: 480, y: 0 }, data: { label: 'Spüle' } },
    ];
    const pipe1: PlannerWaterEdge = {
      id: 'pipe-1',
      source: 'tank',
      target: 'pump',
      type: 'waterPipe',
      data: { pipeType: 'fresh', length: 2 },
    };
    const pipe2: PlannerWaterEdge = {
      id: 'pipe-2',
      source: 'pump',
      target: 'sink',
      type: 'waterPipe',
      data: { pipeType: 'fresh', length: 3 },
    };

    act(() => {
      usePlannerStore.setState({
        waterNodes,
        waterEdges: [pipe1, pipe2],
      });
      publishCableRoutes(
        new Map([
          ['pipe-1', makePublishedRoute(0)],
          ['pipe-2', makePublishedRoute(1)],
        ])
      );
    });

    const profilerCounts = new Map<string, number>();

    render(
      <svg>
        <Profiler id="pipe-1" onRender={onProfilerRender(profilerCounts)}>
          <WaterPipeEdge
            id="pipe-1"
            source="tank"
            target="pump"
            sourceX={0}
            sourceY={0}
            targetX={240}
            targetY={0}
            sourcePosition={Position.Right}
            targetPosition={Position.Left}
            data={pipe1.data as WaterPipeEdgeData}
            selected={false}
          />
        </Profiler>
      </svg>
    );

    profilerCounts.clear();

    for (let i = 1; i <= 60; i++) {
      act(() => {
        usePlannerStore.getState().setWaterEdges([
          pipe1,
          {
            ...pipe2,
            data: { pipeType: 'fresh', length: 3 + i * 0.1 },
          },
        ]);
      });
    }

    expect(profilerCounts.get('pipe-1') ?? 0).toBe(0);

    // Adding a parallel sibling pipe between tank and pump changes pipe-1's labelNudgeY and must re-render it.
    act(() => {
      usePlannerStore.getState().setWaterEdges([
        pipe1,
        {
          id: 'pipe-1b',
          source: 'tank',
          target: 'pump',
          type: 'waterPipe',
          data: { pipeType: 'fresh', length: 2.5 },
        },
        pipe2,
      ]);
    });

    expect(profilerCounts.get('pipe-1') ?? 0).toBeGreaterThanOrEqual(1);
  });
});
