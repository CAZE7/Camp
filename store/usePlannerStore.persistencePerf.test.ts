import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Node } from '@xyflow/react';
import { LEGACY_PLANNER_STORAGE_KEY, PLANNER_STORAGE_KEY } from '../lib/storageKeys';
import * as persistence from './slices/persistence';
import type { PlannerState } from './slices/types';

// Echte Wanduhr-Zeit sichern, bevor `vi.useFakeTimers()` Timer-APIs ersetzt.
const realHrtimeNs = process.hrtime.bigint.bind(process.hrtime);

function makeMeasuredNodes(count: number): Node[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `node-${i}`,
    type: 'battery',
    position: { x: (i % 10) * 240, y: Math.floor(i / 10) * 160 },
    data: {
      label: `Bauteil ${i}`,
      designator: `G${i + 1}`,
      capacity: 100 + i,
      watts: 50 + (i % 10) * 10,
      notes: `Notiz für Bauteil ${i} mit realistischer Nutzlast`,
    },
    measured: { width: 220, height: 110 },
    width: 220,
    height: 110,
  }));
}

describe('usePlannerStore — verzögerte Persistenz-Serialisierung', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('ephemere UI-Aktionen lösen weder JSON.stringify noch localStorage.setItem aus', async () => {
    const initialNodes = makeMeasuredNodes(20);
    window.localStorage.setItem(
      PLANNER_STORAGE_KEY,
      JSON.stringify({
        state: {
          viewMode: 'electric',
          season: 'summer',
          nodes: initialNodes.map(persistence.stripNodeMeasurement),
          edges: [],
          waterNodes: [],
          waterEdges: [],
          isSidebarOpen: true,
          isInspectorOpen: true,
          backboneGrouping: true,
          guidedMode: false,
          detailLevel: 'detail',
        },
        version: persistence.PLANNER_STORAGE_VERSION,
      })
    );

    const persistenceModule = await import('./slices/persistence');
    const { usePlannerStore } = await import('./usePlannerStore');
    const stringifySpy = vi.spyOn(JSON, 'stringify');
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const stripSpy = vi.spyOn(persistenceModule, 'stripNodeMeasurement');

    const state = usePlannerStore.getState();
    state.setHighlightedNodeId('node-0');
    state.setSelectedNodes([initialNodes[0]!] as unknown as PlannerState['selectedNodes']);
    state.setSelectedEdges([]);
    state.openOverlay({ id: 'help' });
    state.setPlannerMessage({ type: 'info', message: 'Hinweis' });
    state.setPlannerErrors([
      {
        code: 'PLAN_INCOMPLETE',
        severity: 'warning',
        category: 'battery',
        message: 'Testwarnung',
        edgeIds: [],
        nodeIds: ['node-0'],
      },
    ]);

    vi.advanceTimersByTime(250);

    expect(stripSpy).not.toHaveBeenCalled();
    expect(stringifySpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it('übernimmt Alt-Pläne von werft-planner-v1 nach elektroplaner-planner-v1', async () => {
    const legacyPayload = JSON.stringify({
      state: {
        viewMode: 'electric',
        nodes: [{ id: 'legacy-bat', type: 'battery', position: { x: 10, y: 20 }, data: {} }],
        edges: [],
        waterNodes: [],
        waterEdges: [],
      },
      version: persistence.PLANNER_STORAGE_VERSION,
    });
    window.localStorage.setItem(LEGACY_PLANNER_STORAGE_KEY, legacyPayload);

    const { usePlannerStore } = await import('./usePlannerStore');
    expect(usePlannerStore.getState().nodes.map((node) => node.id)).toEqual(['legacy-bat']);

    vi.advanceTimersByTime(200);
    expect(window.localStorage.getItem(PLANNER_STORAGE_KEY)).toBe(legacyPayload);
  });

  it('60 aufeinanderfolgende onNodesChange-Position-Updates innerhalb von 200 ms serialisieren einmal beim Flush', async () => {
    const nodes = makeMeasuredNodes(100);
    const persistenceModule = await import('./slices/persistence');
    const { usePlannerStore } = await import('./usePlannerStore');
    usePlannerStore.setState({ nodes });
    vi.advanceTimersByTime(200);

    const stringifySpy = vi.spyOn(JSON, 'stringify');
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const stripSpy = vi.spyOn(persistenceModule, 'stripNodeMeasurement');

    for (let frame = 1; frame <= 60; frame += 1) {
      usePlannerStore.getState().onNodesChange([
        {
          id: 'node-0',
          type: 'position',
          position: { x: frame * 4, y: frame * 2 },
          dragging: true,
        },
      ]);
    }

    // Während der 60 Drag-Frames: keine Serialisierung und kein Strippen.
    expect(stringifySpy).not.toHaveBeenCalled();
    expect(stripSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();

    // Nach dem 200-ms-Debounce-Fenster: genau ein Flush.
    vi.advanceTimersByTime(200);

    expect(stringifySpy).toHaveBeenCalledTimes(1);
    expect(stripSpy).toHaveBeenCalledTimes(100);
    expect(setItemSpy).toHaveBeenCalledTimes(1);

    const raw = window.localStorage.getItem(PLANNER_STORAGE_KEY);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!) as {
      version: number;
      state: { nodes: Array<Record<string, unknown>> };
    };
    expect(parsed.version).toBe(persistence.PLANNER_STORAGE_VERSION);
    expect(parsed.state.nodes).toHaveLength(100);
    expect(parsed.state.nodes[0]!.position).toEqual({ x: 240, y: 120 });
    expect('measured' in parsed.state.nodes[0]!).toBe(false);
    expect('width' in parsed.state.nodes[0]!).toBe(false);
    expect('height' in parsed.state.nodes[0]!).toBe(false);
  });

  it.each(['pagehide', 'beforeunload', 'visibilitychange'] as const)(
    'flusht ausstehende unserialisierte Änderungen sofort bei %s',
    async (eventName) => {
      const nodes = makeMeasuredNodes(10);
      const { usePlannerStore } = await import('./usePlannerStore');
      usePlannerStore.setState({ nodes });
      vi.advanceTimersByTime(200);

      usePlannerStore.getState().onNodesChange([
        {
          id: 'node-0',
          type: 'position',
          position: { x: 777, y: 888 },
          dragging: true,
        },
      ]);

      // Noch nicht geschrieben, bevor das Lifecycle-Event feuert.
      const beforeRaw = window.localStorage.getItem(PLANNER_STORAGE_KEY);
      expect(beforeRaw).not.toContain('777');

      if (eventName === 'visibilitychange') {
        const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        try {
          document.dispatchEvent(new Event('visibilitychange'));
        } finally {
          hidden.mockRestore();
        }
      } else {
        window.dispatchEvent(new Event(eventName));
      }

      const afterRaw = window.localStorage.getItem(PLANNER_STORAGE_KEY);
      expect(afterRaw).not.toBeNull();
      const parsed = JSON.parse(afterRaw!) as {
        version: number;
        state: { nodes: Array<Record<string, unknown>> };
      };
      expect(parsed.version).toBe(persistence.PLANNER_STORAGE_VERSION);
      expect(parsed.state.nodes[0]!.position).toEqual({ x: 777, y: 888 });
      expect('measured' in parsed.state.nodes[0]!).toBe(false);
    }
  );

  it('Benchmark: 100-Knoten-Plan mit 60 Drag-Ticks und 60 UI-Updates hat nahezu null synchronen Serialisierungs-Overhead', async () => {
    const nodes = makeMeasuredNodes(100);
    const { usePlannerStore } = await import('./usePlannerStore');
    usePlannerStore.setState({ nodes });
    vi.advanceTimersByTime(200);

    const stringifySpy = vi.spyOn(JSON, 'stringify');

    const startNs = realHrtimeNs();
    for (let frame = 1; frame <= 60; frame += 1) {
      usePlannerStore.getState().onNodesChange([
        {
          id: 'node-0',
          type: 'position',
          position: { x: frame * 3, y: frame * 2 },
          dragging: true,
        },
      ]);
      usePlannerStore.getState().setHighlightedNodeId(`node-${frame % 100}`);
    }
    const syncMs = Number(realHrtimeNs() - startNs) / 1_000_000;
    const syncStringifyCalls = stringifySpy.mock.calls.length;

    vi.advanceTimersByTime(200);
    const totalStringifyCalls = stringifySpy.mock.calls.length;

    expect(syncStringifyCalls).toBe(0);
    expect(totalStringifyCalls).toBe(1);
    expect(syncMs).toBeGreaterThanOrEqual(0);
  });
});
