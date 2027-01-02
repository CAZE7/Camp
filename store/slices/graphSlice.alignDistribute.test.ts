import { beforeEach, describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../lib/domain/cableEdgeData';
import type { PlannerFlowNode } from '../../components/nodes/types';
import { PRESENTATION_GROUP_TYPE, PRESENTATION_ONLY_FLAG } from '../../components/edges/utils/routableNodes';
import { usePlannerStore } from '../usePlannerStore';

const makeElectricNodes = (): PlannerFlowNode[] => [
  {
    id: 'cons-1',
    type: 'consumer',
    position: { x: 16, y: 48 },
    measured: { width: 192, height: 160 },
    data: { label: 'Kühlschrank', watts: 45 },
  },
  {
    id: 'cons-2',
    type: 'consumer',
    position: { x: 160, y: 112 },
    measured: { width: 192, height: 160 },
    data: { label: 'LED-Licht', watts: 20 },
  },
  {
    id: 'cons-3',
    type: 'consumer',
    position: { x: 640, y: 16 },
    measured: { width: 192, height: 160 },
    data: { label: 'USB-Dose', watts: 30 },
  },
  {
    id: 'unselected-bat',
    type: 'battery',
    position: { x: 800, y: 300 },
    measured: { width: 192, height: 146 },
    data: { label: 'Aufbaubatterie', nominalVoltage: 12, capacity: 200 },
  },
];

const makeWaterNodes = (): PlannerFlowNode[] => [
  {
    id: 'tank-1',
    type: 'freshWaterTank',
    position: { x: 32, y: 16 },
    measured: { width: 192, height: 64 },
    data: { label: 'Frischwassertank' },
  },
  {
    id: 'pump-1',
    type: 'pump',
    position: { x: 240, y: 96 },
    measured: { width: 192, height: 64 },
    data: { label: 'Druckpumpe' },
  },
  {
    id: 'sink-1',
    type: 'sink',
    position: { x: 608, y: 192 },
    measured: { width: 192, height: 64 },
    data: { label: 'Spüle' },
  },
];

describe('graphSlice alignSelectedNodes & distributeSelectedNodes', () => {
  beforeEach(() => {
    const electric = makeElectricNodes();
    usePlannerStore.setState({
      viewMode: 'electric',
      planView: 'detail',
      readOnlyShare: false,
      nodes: electric,
      edges: [],
      waterNodes: makeWaterNodes(),
      waterEdges: [],
      selectedNodes: electric.slice(0, 3),
      selectedEdges: [],
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      plannerErrors: [],
      plannerMessage: null,
      lockedMutationErrors: [],
      electricalRevision: 0,
    });
  });

  it('aligns selected electric nodes in one undoable step without moving unselected nodes', () => {
    usePlannerStore.getState().alignSelectedNodes('top');

    const after = usePlannerStore.getState();
    expect(after.nodes.find((n) => n.id === 'cons-1')?.position).toEqual({ x: 16, y: 16 });
    expect(after.nodes.find((n) => n.id === 'cons-2')?.position).toEqual({ x: 160, y: 16 });
    expect(after.nodes.find((n) => n.id === 'cons-3')?.position).toEqual({ x: 640, y: 16 });
    expect(after.nodes.find((n) => n.id === 'unselected-bat')?.position).toEqual({ x: 800, y: 300 });
    expect(after.historyPast).toHaveLength(1);
    expect(after.canUndo).toBe(true);
    expect(after.electricalRevision).toBe(0);
    expect(after.plannerMessage).toEqual({
      type: 'info',
      message: '3 Bauteile oben ausgerichtet.',
    });

    after.undo();
    const undone = usePlannerStore.getState();
    expect(undone.nodes.find((n) => n.id === 'cons-1')?.position).toEqual({ x: 16, y: 48 });
    expect(undone.nodes.find((n) => n.id === 'cons-2')?.position).toEqual({ x: 160, y: 112 });
    expect(undone.nodes.find((n) => n.id === 'cons-3')?.position).toEqual({ x: 640, y: 16 });
  });

  it('distributes selected electric nodes horizontally in one undoable step', () => {
    usePlannerStore.getState().distributeSelectedNodes('horizontal');

    const after = usePlannerStore.getState();
    // 16..832 span = 816, widths = 576, available = 240, gap = 120 -> 16, 328 -> 336, 640
    expect(after.nodes.find((n) => n.id === 'cons-1')?.position).toEqual({ x: 16, y: 48 });
    expect(after.nodes.find((n) => n.id === 'cons-2')?.position).toEqual({ x: 336, y: 112 });
    expect(after.nodes.find((n) => n.id === 'cons-3')?.position).toEqual({ x: 640, y: 16 });
    expect(after.historyPast).toHaveLength(1);
    expect(after.plannerMessage).toEqual({
      type: 'info',
      message: '3 Bauteile horizontal verteilt.',
    });
  });

  it('supports water viewMode for both align and distribute', () => {
    const waterNodes = usePlannerStore.getState().waterNodes;
    usePlannerStore.setState({
      viewMode: 'water',
      selectedNodes: waterNodes,
    });

    usePlannerStore.getState().alignSelectedNodes('left');
    let after = usePlannerStore.getState();
    expect(after.waterNodes.map((n) => n.position.x)).toEqual([32, 32, 32]);
    expect(after.historyPast).toHaveLength(1);
    expect(after.plannerMessage).toEqual({
      type: 'info',
      message: '3 Bauteile links ausgerichtet.',
    });

    usePlannerStore.getState().distributeSelectedNodes('vertical');
    after = usePlannerStore.getState();
    // 16..256 span = 240, heights = 192, gap = 24 -> 16, 104 -> 112, 192
    expect(after.waterNodes.map((n) => n.position.y)).toEqual([16, 112, 192]);
    expect(after.historyPast).toHaveLength(2);
    expect(after.plannerMessage).toEqual({
      type: 'info',
      message: '3 Bauteile vertikal verteilt.',
    });
  });

  it('excludes presentation-only nodes from alignment and distribution', () => {
    const frameNode: PlannerFlowNode = {
      id: 'backbone-frame',
      type: PRESENTATION_GROUP_TYPE,
      position: { x: -200, y: -200 },
      data: { label: 'Hauptstromkreis', [PRESENTATION_ONLY_FLAG]: true },
    };
    const current = usePlannerStore.getState();
    usePlannerStore.setState({
      nodes: [frameNode, ...current.nodes],
      selectedNodes: [frameNode, current.nodes[0]!],
    });

    // Only 1 non-presentation node selected -> must be a no-op
    usePlannerStore.getState().alignSelectedNodes('left');
    const after = usePlannerStore.getState();
    expect(after.historyPast).toHaveLength(0);
    expect(after.nodes.find((n) => n.id === 'cons-1')?.position).toEqual({ x: 16, y: 48 });
    expect(after.nodes.find((n) => n.id === 'backbone-frame')?.position).toEqual({ x: -200, y: -200 });
  });

  it('skips moving nodes attached to lockedElectricalEdges, aligns unlocked nodes, and reports warning', () => {
    const lockedEdge: Edge<CableEdgeData> = {
      id: 'edge-locked-1',
      source: 'unselected-bat',
      target: 'cons-2',
      type: 'cableEdge',
      data: {
        length: 2,
        intent: 'locked',
        lockedWaypoints: [
          { x: 800, y: 300 },
          { x: 160, y: 112 },
        ],
      },
    };
    usePlannerStore.setState({ edges: [lockedEdge] });

    usePlannerStore.getState().alignSelectedNodes('left');

    const after = usePlannerStore.getState();
    // cons-1 stays at 16, cons-3 aligns to 16, locked cons-2 stays at 160
    expect(after.nodes.find((n) => n.id === 'cons-1')?.position).toEqual({ x: 16, y: 48 });
    expect(after.nodes.find((n) => n.id === 'cons-2')?.position).toEqual({ x: 160, y: 112 });
    expect(after.nodes.find((n) => n.id === 'cons-3')?.position).toEqual({ x: 16, y: 16 });
    expect(after.historyPast).toHaveLength(1);
    expect(after.lockedMutationErrors).toHaveLength(1);
    expect(after.lockedMutationErrors[0]?.code).toBe('ROUTING_LOCKED_MUTATION');
    expect(after.lockedMutationErrors[0]?.edgeIds).toEqual(['edge-locked-1']);
    expect(after.lockedMutationErrors[0]?.nodeIds).toEqual(['cons-2']);
    expect(after.plannerMessage).toEqual({
      type: 'info',
      message: '2 Bauteile links ausgerichtet.',
    });
  });

  it('stays silent when all movable nodes are blocked by locked routes', () => {
    const lockedEdge: Edge<CableEdgeData> = {
      id: 'edge-locked-only-movable',
      source: 'unselected-bat',
      target: 'cons-2',
      type: 'cableEdge',
      data: {
        length: 2,
        intent: 'locked',
        lockedWaypoints: [
          { x: 800, y: 300 },
          { x: 160, y: 112 },
        ],
      },
    };
    const [cons1, cons2] = usePlannerStore.getState().nodes;
    usePlannerStore.setState({
      edges: [lockedEdge],
      selectedNodes: [cons1!, cons2!],
      plannerMessage: null,
    });

    // cons-1 is already at minX=16, cons-2 is locked -> 0 moved nodes
    usePlannerStore.getState().alignSelectedNodes('left');

    const after = usePlannerStore.getState();
    expect(after.historyPast).toHaveLength(0);
    expect(after.lockedMutationErrors).toHaveLength(1);
    expect(after.plannerMessage).toBeNull();
  });

  it('toggles trailing NBSP when the same arrange action repeats consecutively', () => {
    usePlannerStore.getState().alignSelectedNodes('left');
    const firstMessage = usePlannerStore.getState().plannerMessage?.message;
    expect(firstMessage).toBe('3 Bauteile links ausgerichtet.');

    // Undo restores positions while leaving plannerMessage intact; re-select nodes and align left again
    usePlannerStore.getState().undo();
    const restoredNodes = usePlannerStore.getState().nodes.slice(0, 3);
    usePlannerStore.setState({ selectedNodes: restoredNodes });
    usePlannerStore.getState().alignSelectedNodes('left');
    const secondMessage = usePlannerStore.getState().plannerMessage?.message;
    expect(secondMessage).toBe('3 Bauteile links ausgerichtet.\u00A0');
    expect(secondMessage).not.toBe(firstMessage);
  });

  it('is a no-op in readOnlyShare mode and when positions are already aligned', () => {
    usePlannerStore.setState({ readOnlyShare: true });
    usePlannerStore.getState().alignSelectedNodes('left');
    expect(usePlannerStore.getState().historyPast).toHaveLength(0);
    expect(usePlannerStore.getState().plannerMessage).toBeNull();

    usePlannerStore.setState({ readOnlyShare: false });
    usePlannerStore.getState().alignSelectedNodes('left');
    expect(usePlannerStore.getState().historyPast).toHaveLength(1);
    const firstAlignMessage = usePlannerStore.getState().plannerMessage;
    expect(firstAlignMessage).toEqual({
      type: 'info',
      message: '3 Bauteile links ausgerichtet.',
    });

    // Calling align left again when already aligned creates no extra history step or message change (Rule Q)
    usePlannerStore.getState().alignSelectedNodes('left');
    expect(usePlannerStore.getState().historyPast).toHaveLength(1);
    expect(usePlannerStore.getState().plannerMessage).toBe(firstAlignMessage);
  });

  it('is a no-op in electric circuits view for both align and distribute', () => {
    usePlannerStore.setState({ viewMode: 'electric', planView: 'circuits' });
    const beforePositions = usePlannerStore.getState().nodes.map((n) => ({ id: n.id, position: n.position }));

    usePlannerStore.getState().alignSelectedNodes('top');
    usePlannerStore.getState().distributeSelectedNodes('horizontal');

    const after = usePlannerStore.getState();
    expect(after.nodes.map((n) => ({ id: n.id, position: n.position }))).toEqual(beforePositions);
    expect(after.historyPast).toHaveLength(0);
    expect(after.canUndo).toBe(false);
    expect(after.plannerMessage).toBeNull();
  });

  it('keeps align and distribute active in water view even when planView is circuits', () => {
    const waterNodes = usePlannerStore.getState().waterNodes;
    usePlannerStore.setState({
      viewMode: 'water',
      planView: 'circuits',
      selectedNodes: waterNodes,
    });

    usePlannerStore.getState().alignSelectedNodes('left');
    let after = usePlannerStore.getState();
    expect(after.waterNodes.map((n) => n.position.x)).toEqual([32, 32, 32]);
    expect(after.historyPast).toHaveLength(1);

    usePlannerStore.getState().distributeSelectedNodes('vertical');
    after = usePlannerStore.getState();
    expect(after.waterNodes.map((n) => n.position.y)).toEqual([16, 112, 192]);
    expect(after.historyPast).toHaveLength(2);
  });
});
