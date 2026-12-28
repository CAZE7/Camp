import { beforeEach, describe, expect, it } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import type { CableEdgeData } from '../../components/edges/CableEdge';
import { usePlannerStore } from '../usePlannerStore';

function makeNode(id: string, type: string, data: Record<string, unknown> = {}): Node {
  return {
    id,
    type,
    position: { x: 0, y: 0 },
    data: { label: id, ...data },
  };
}

function makeEdge(
  id: string,
  source: string,
  target: string,
  data: Partial<CableEdgeData> = {}
): Edge<CableEdgeData> {
  return {
    id,
    source,
    target,
    sourceHandle: 'plus',
    targetHandle: 'plus',
    type: 'cableEdge',
    data: { length: 2.5, crossSection: 4, edgeDomain: 'DC_12V', ...data } as CableEdgeData,
  };
}

describe('graphSlice — Lebenszyklus-Bereinigung von conduit.data.assignedEdges', () => {
  beforeEach(() => {
    usePlannerStore.getState().clearPlan();
  });

  it('entfernt verwaiste Kanten-IDs beim Löschen eines Knotens über onNodesChange', () => {
    const bat = makeNode('bat', 'battery', { label: 'Batterie', capacity: 100 });
    const load1 = makeNode('load1', 'consumer', { label: 'Kühlbox', watts: 45 });
    const load2 = makeNode('load2', 'consumer', { label: 'LED', watts: 15 });
    const conduit = makeNode('k1', 'conduit', {
      label: 'Leerrohr',
      conduitType: 'EN 20',
      assignedEdges: ['e1', 'e2'],
    });
    const e1 = makeEdge('e1', 'bat', 'load1');
    const e2 = makeEdge('e2', 'bat', 'load2');

    usePlannerStore.setState({ nodes: [bat, load1, load2, conduit], edges: [e1, e2] });
    usePlannerStore.getState().onNodesChange([{ id: 'load1', type: 'remove' }]);

    const updatedConduit = usePlannerStore.getState().nodes.find((n) => n.id === 'k1');
    expect(updatedConduit?.data?.assignedEdges).toEqual(['e2']);
  });

  it('entfernt gelöschte Kanten-IDs über onEdgesChange und wahrt Regel Q bei unbeteiligten Kanten', () => {
    const bat = makeNode('bat', 'battery');
    const load1 = makeNode('load1', 'consumer');
    const load2 = makeNode('load2', 'consumer');
    const conduit = makeNode('k1', 'conduit', {
      conduitType: 'EN 20',
      assignedEdges: ['e1'],
    });
    const e1 = makeEdge('e1', 'bat', 'load1');
    const e2 = makeEdge('e2', 'bat', 'load2');

    usePlannerStore.setState({ nodes: [bat, load1, load2, conduit], edges: [e1, e2] });
    const nodesBeforeUnrelated = usePlannerStore.getState().nodes;

    // Löschen einer unbeteiligten Kante darf die nodes-Referenz nicht ändern (Regel Q).
    usePlannerStore.getState().onEdgesChange([{ id: 'e2', type: 'remove' }]);
    expect(usePlannerStore.getState().nodes).toBe(nodesBeforeUnrelated);

    // Löschen der zugeordneten Kante bereinigt assignedEdges.
    usePlannerStore.getState().onEdgesChange([{ id: 'e1', type: 'remove' }]);
    const updatedConduit = usePlannerStore.getState().nodes.find((n) => n.id === 'k1');
    expect(updatedConduit?.data?.assignedEdges).toEqual([]);
  });

  it('entfernt gelöschte Kanten-IDs über deleteSelected', () => {
    const bat = makeNode('bat', 'battery');
    const load1 = makeNode('load1', 'consumer');
    const conduit = makeNode('k1', 'conduit', {
      conduitType: 'EN 20',
      assignedEdges: ['e1'],
    });
    const e1 = makeEdge('e1', 'bat', 'load1');

    usePlannerStore.setState({
      nodes: [bat, load1, conduit],
      edges: [e1],
      selectedNodes: [],
      selectedEdges: [e1],
    });
    usePlannerStore.getState().deleteSelected();

    const updatedConduit = usePlannerStore.getState().nodes.find((n) => n.id === 'k1');
    expect(updatedConduit?.data?.assignedEdges).toEqual([]);
  });

  it('entfernt fehlende Kanten-IDs über setEdges und behält unveränderte Leerrohr-Referenzen bei', () => {
    const bat = makeNode('bat', 'battery');
    const load1 = makeNode('load1', 'consumer');
    const kClean = makeNode('k-clean', 'conduit', { conduitType: 'EN 20', assignedEdges: ['e1'] });
    const kStale = makeNode('k-stale', 'conduit', { conduitType: 'EN 25', assignedEdges: ['e1', 'e2'] });
    const e1 = makeEdge('e1', 'bat', 'load1');
    const e2 = makeEdge('e2', 'bat', 'load1');

    usePlannerStore.setState({ nodes: [bat, load1, kClean, kStale], edges: [e1, e2] });
    usePlannerStore.getState().setEdges([e1]);

    const state = usePlannerStore.getState();
    expect(state.nodes.find((n) => n.id === 'k-clean')).toBe(kClean);
    expect(state.nodes.find((n) => n.id === 'k-stale')?.data?.assignedEdges).toEqual(['e1']);
  });

  it('bereinigt veraltete IDs beim Übernehmen von applyAutoWirePreview und erhält gültige IDs', () => {
    const bat = makeNode('bat', 'battery', { label: 'Batterie', capacity: 100 });
    const load = makeNode('load', 'consumer', { label: 'Kühlbox', watts: 45 });
    const conduit = makeNode('k1', 'conduit', {
      label: 'Leerrohr',
      conduitType: 'EN 20',
      assignedEdges: ['user-edge', 'obsolete-auto-edge'],
    });
    const userEdge = makeEdge('user-edge', 'bat', 'load', { autoWired: false });

    usePlannerStore.setState({
      nodes: [bat, load, conduit],
      edges: [userEdge],
      autoWirePreview: {
        nodes: [bat, load, conduit],
        edges: [userEdge],
        report: { conflicts: [], autoWiredEdgeCount: 0, preservedUserEdgeCount: 1, summary: '' } as never,
        previousEdgeCount: 1,
        previousNodeCount: 3,
      },
    });
    usePlannerStore.getState().applyAutoWirePreview();

    const updatedConduit = usePlannerStore.getState().nodes.find((n) => n.id === 'k1');
    expect(updatedConduit?.data?.assignedEdges).toEqual(['user-edge']);
  });

  it('bereinigt veraltete, doppelte und leere IDs beim Projektimport über importProject', () => {
    const bat = makeNode('bat', 'battery');
    const load = makeNode('load', 'consumer');
    const conduit = makeNode('k1', 'conduit', {
      conduitType: 'EN 32',
      assignedEdges: ['e1', 'missing-id', 'e1', ''],
    });
    const e1 = makeEdge('e1', 'bat', 'load');

    const ok = usePlannerStore.getState().importProject({
      nodes: [bat, load, conduit],
      edges: [e1],
      waterNodes: [],
      waterEdges: [],
      season: 'summer',
      viewMode: 'electric',
    });

    expect(ok).toBe(true);
    const importedConduit = usePlannerStore.getState().nodes.find((n) => n.id === 'k1');
    expect(importedConduit?.data?.assignedEdges).toEqual(['e1']);
  });

  it('entfernt abgetrennte Kanten-IDs aus Leerrohren beim Polaritätswechsel einer Sammelschiene', () => {
    const bat = makeNode('bat', 'battery');
    const bus = makeNode('bus', 'busbar', { role: 'positive', rating: 250 });
    const load = makeNode('load', 'consumer', { watts: 60 });
    const kAffected = makeNode('k-affected', 'conduit', {
      conduitType: 'EN 20',
      assignedEdges: ['e-plus', 'e-minus'],
    });
    const kUnrelated = makeNode('k-unrelated', 'conduit', {
      conduitType: 'EN 25',
      assignedEdges: ['e-minus'],
    });
    const ePlus = makeEdge('e-plus', 'bat', 'bus');
    const eMinus: Edge<CableEdgeData> = {
      ...makeEdge('e-minus', 'bus', 'load'),
      sourceHandle: 'minus',
      targetHandle: 'minus',
    };

    usePlannerStore.setState({
      nodes: [bat, bus, load, kAffected, kUnrelated],
      edges: [ePlus, eMinus],
    });

    usePlannerStore.getState().updateNodeData('bus', { role: 'negative' });

    const state = usePlannerStore.getState();
    expect(state.nodes.find((n) => n.id === 'bus')?.data?.role).toBe('negative');
    expect(state.edges.map((e) => e.id)).toEqual(['e-minus']);
    expect(state.nodes.find((n) => n.id === 'k-affected')?.data?.assignedEdges).toEqual(['e-minus']);
    expect(state.nodes.find((n) => n.id === 'k-unrelated')).toBe(kUnrelated);
  });
});
