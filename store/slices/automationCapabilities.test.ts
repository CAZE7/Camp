import { beforeEach, describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../lib/domain/cableEdgeData';
import type { PlannerFlowNode } from './types';
import { usePlannerStore } from '../usePlannerStore';

function makeBatteryNode(): PlannerFlowNode {
  return {
    id: 'bat-1',
    type: 'battery',
    position: { x: 0, y: 0 },
    data: { label: 'Aufbaubatterie', capacity: 200, voltage: 12 },
  } as unknown as PlannerFlowNode;
}

function makeConsumerNode(): PlannerFlowNode {
  return {
    id: 'load-1',
    type: 'consumer',
    position: { x: 300, y: 0 },
    data: { label: 'Kühlbox', watts: 60, hours: 8 },
  } as unknown as PlannerFlowNode;
}

function makeEdge(): Edge<CableEdgeData> {
  return {
    id: 'e1',
    source: 'bat-1',
    target: 'load-1',
    sourceHandle: 'plus',
    targetHandle: 'plus',
    data: { crossSection: 16, fuseSize: 80, fuseOffset: 0.45 },
  };
}

describe('store — zentrale Automations-Fähigkeiten (Auto-Wire, Auto-Fix, setPlanView)', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      nodes: [makeBatteryNode(), makeConsumerNode()],
      edges: [makeEdge()],
      waterNodes: [],
      waterEdges: [],
      viewMode: 'electric',
      planView: 'detail',
      readOnlyShare: false,
      autoWirePreview: null,
      plannerErrors: [],
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      electricalRevision: 1,
    });
  });

  it('blockiert autoWireSystem, previewAutoWire und applyAutoWirePreview in single-line, circuits, water und readOnlyShare und leert autoWirePreview', () => {
    const blockedStates = [
      {
        name: 'single-line',
        patch: { viewMode: 'electric' as const, planView: 'single-line' as const, readOnlyShare: false },
        expectsNotice: true,
      },
      {
        name: 'circuits',
        patch: { viewMode: 'electric' as const, planView: 'circuits' as const, readOnlyShare: false },
        expectsNotice: true,
      },
      {
        name: 'water',
        patch: { viewMode: 'water' as const, planView: 'detail' as const, readOnlyShare: false },
        expectsNotice: true,
      },
      {
        name: 'readOnlyShare',
        patch: { viewMode: 'electric' as const, planView: 'detail' as const, readOnlyShare: true },
        expectsNotice: false,
      },
    ];

    for (const scenario of blockedStates) {
      // Zuerst eine echte Vorschau im Detailplan erzeugen
      usePlannerStore.setState({
        nodes: [makeBatteryNode(), makeConsumerNode()],
        edges: [makeEdge()],
        viewMode: 'electric',
        planView: 'detail',
        readOnlyShare: false,
        autoWirePreview: null,
        plannerErrors: [],
        historyPast: [],
        electricalRevision: 1,
      });
      usePlannerStore.getState().previewAutoWire();
      const validPreview = usePlannerStore.getState().autoWirePreview;
      expect(validPreview).not.toBeNull();

      // In die gesperrte Ansicht wechseln (direkt per setState, um den Store-Guard isoliert zu prüfen)
      usePlannerStore.setState({
        ...scenario.patch,
        autoWirePreview: validPreview,
        plannerErrors: [],
      });

      usePlannerStore.getState().autoWireSystem();
      expect(usePlannerStore.getState().autoWirePreview, `${scenario.name}: autoWireSystem`).toBeNull();
      expect(usePlannerStore.getState().edges).toHaveLength(1);
      expect(usePlannerStore.getState().electricalRevision).toBe(1);
      if (scenario.expectsNotice) {
        expect(usePlannerStore.getState().plannerErrors.length).toBeGreaterThan(0);
      }

      usePlannerStore.setState({ autoWirePreview: validPreview, plannerErrors: [] });
      usePlannerStore.getState().previewAutoWire();
      expect(usePlannerStore.getState().autoWirePreview, `${scenario.name}: previewAutoWire`).toBeNull();
      expect(usePlannerStore.getState().edges).toHaveLength(1);
      expect(usePlannerStore.getState().electricalRevision).toBe(1);
      if (scenario.expectsNotice) {
        expect(usePlannerStore.getState().plannerErrors.length).toBeGreaterThan(0);
      }

      usePlannerStore.setState({ autoWirePreview: validPreview });
      usePlannerStore.getState().applyAutoWirePreview();
      expect(usePlannerStore.getState().autoWirePreview, `${scenario.name}: applyAutoWirePreview`).toBeNull();
      expect(usePlannerStore.getState().edges).toHaveLength(1);
      expect(usePlannerStore.getState().historyPast).toHaveLength(0);
      expect(usePlannerStore.getState().electricalRevision).toBe(1);
    }
  });

  it('blockiert applyAutoFixPlan in single-line, circuits, water und readOnlyShare', () => {
    const blockedPatches = [
      { viewMode: 'electric' as const, planView: 'single-line' as const, readOnlyShare: false },
      { viewMode: 'electric' as const, planView: 'circuits' as const, readOnlyShare: false },
      { viewMode: 'water' as const, planView: 'detail' as const, readOnlyShare: false },
      { viewMode: 'electric' as const, planView: 'detail' as const, readOnlyShare: true },
    ];

    for (const patch of blockedPatches) {
      usePlannerStore.setState({
        edges: [makeEdge()],
        historyPast: [],
        electricalRevision: 1,
        ...patch,
      });

      const applied = usePlannerStore
        .getState()
        .applyAutoFixPlan([{ edgeId: 'e1', crossSection: 25, fuseSize: 63, fuseOffset: 0 }]);

      expect(applied).toBe(0);
      const after = usePlannerStore.getState();
      expect(after.edges[0]?.data?.crossSection).toBe(16);
      expect(after.historyPast).toHaveLength(0);
      expect(after.electricalRevision).toBe(1);
    }
  });

  it('leert autoWirePreview in setPlanView beim Wechsel weg vom Detailplan', () => {
    for (const targetView of ['single-line', 'circuits'] as const) {
      usePlannerStore.setState({
        nodes: [makeBatteryNode(), makeConsumerNode()],
        edges: [makeEdge()],
        viewMode: 'electric',
        planView: 'detail',
        readOnlyShare: false,
        autoWirePreview: null,
      });
      usePlannerStore.getState().previewAutoWire();
      expect(usePlannerStore.getState().autoWirePreview).not.toBeNull();

      usePlannerStore.getState().setPlanView(targetView);
      expect(usePlannerStore.getState().planView).toBe(targetView);
      expect(usePlannerStore.getState().autoWirePreview).toBeNull();
    }
  });

  it('blockiert addNode, onDrop und onCustomDrop in single-line, circuits und readOnlyShare', () => {
    const blockedPatches = [
      {
        name: 'single-line',
        patch: { viewMode: 'electric' as const, planView: 'single-line' as const, readOnlyShare: false },
      },
      {
        name: 'circuits',
        patch: { viewMode: 'electric' as const, planView: 'circuits' as const, readOnlyShare: false },
      },
      {
        name: 'readOnlyShare-detail',
        patch: { viewMode: 'electric' as const, planView: 'detail' as const, readOnlyShare: true },
      },
      {
        name: 'readOnlyShare-water',
        patch: { viewMode: 'water' as const, planView: 'detail' as const, readOnlyShare: true },
      },
    ];

    for (const { name, patch } of blockedPatches) {
      usePlannerStore.setState({
        nodes: [],
        edges: [],
        waterNodes: [],
        waterEdges: [],
        historyPast: [],
        electricalRevision: 1,
        ...patch,
      });

      const store = usePlannerStore.getState();
      store.addNode('battery', 'Batterie', { x: 100, y: 100 });

      let prevented = false;
      const dropEvent = {
        preventDefault: () => {
          prevented = true;
        },
        clientX: 120,
        clientY: 140,
        dataTransfer: {
          getData: (key: string) => {
            if (key === 'application/reactflow') return 'battery';
            if (key === 'application/reactflow-label') return 'Batterie';
            return '';
          },
        },
      } as unknown as React.DragEvent;
      store.onDrop(dropEvent, (p) => p);
      expect(prevented, `${name}: onDrop calls preventDefault`).toBe(true);

      const customDropEvent = new CustomEvent('custom-node-drop', {
        detail: { clientX: 120, clientY: 140, type: 'battery', label: 'Batterie' },
      });
      store.onCustomDrop(customDropEvent, (p) => p);

      const after = usePlannerStore.getState();
      expect(after.nodes, `${name}: nodes unchanged`).toHaveLength(0);
      expect(after.waterNodes, `${name}: waterNodes unchanged`).toHaveLength(0);
      expect(after.historyPast, `${name}: historyPast unchanged`).toHaveLength(0);
      expect(after.electricalRevision, `${name}: electricalRevision unchanged`).toBe(1);
    }
  });

  it('erlaubt addNode, onDrop und onCustomDrop im bearbeitbaren Detailplan und im Wasserplan (auch bei planView single-line/circuits)', () => {
    const allowedScenarios = [
      {
        name: 'electric-detail',
        patch: { viewMode: 'electric' as const, planView: 'detail' as const, readOnlyShare: false },
        type: 'battery',
        label: 'Batterie',
        isWater: false,
      },
      {
        name: 'water-detail',
        patch: { viewMode: 'water' as const, planView: 'detail' as const, readOnlyShare: false },
        type: 'freshWaterTank',
        label: 'Frischwassertank',
        isWater: true,
      },
      {
        name: 'water-with-single-line-planView',
        patch: { viewMode: 'water' as const, planView: 'single-line' as const, readOnlyShare: false },
        type: 'freshWaterTank',
        label: 'Frischwassertank',
        isWater: true,
      },
      {
        name: 'water-with-circuits-planView',
        patch: { viewMode: 'water' as const, planView: 'circuits' as const, readOnlyShare: false },
        type: 'freshWaterTank',
        label: 'Frischwassertank',
        isWater: true,
      },
    ];

    for (const { name, patch, type, label, isWater } of allowedScenarios) {
      usePlannerStore.setState({
        nodes: [],
        edges: [],
        waterNodes: [],
        waterEdges: [],
        historyPast: [],
        ...patch,
      });

      const store = usePlannerStore.getState();
      store.addNode(type, label, { x: 0, y: 0 });
      store.onDrop(
        {
          preventDefault: () => {},
          clientX: 300,
          clientY: 0,
          dataTransfer: {
            getData: (key: string) => {
              if (key === 'application/reactflow') return type;
              if (key === 'application/reactflow-label') return label;
              return '';
            },
          },
        } as unknown as React.DragEvent,
        (p) => p
      );
      store.onCustomDrop(
        new CustomEvent('custom-node-drop', {
          detail: { clientX: 600, clientY: 0, type, label },
        }),
        (p) => p
      );

      const after = usePlannerStore.getState();
      const targetNodes = isWater ? after.waterNodes : after.nodes;
      expect(targetNodes, `${name}: all 3 placement actions insert nodes`).toHaveLength(3);
    }
  });
});
