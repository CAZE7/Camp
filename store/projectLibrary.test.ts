import { beforeEach, describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../lib/domain/cableEdgeData';
import {
  LEGACY_PLANNER_STORAGE_KEY,
  PLANNER_STORAGE_KEY,
  PROJECT_LIBRARY_MANIFEST_KEY,
  type MinimalStorage,
} from '../lib/storageKeys';
import { sanitizePlannerProjectContent, type PlannerProjectContent } from './projectFile';
import { readProjectLibraryManifest, type ProjectSnapshotStore } from './projectLibraryDb';
import type { PlannerFlowNode, PlannerWaterEdge } from './slices/types';
import { usePlannerStore } from './usePlannerStore';
import {
  configureProjectLibraryForTests,
  INDEXEDDB_FALLBACK_NOTICE,
  useProjectLibraryStore,
} from './useProjectLibraryStore';

function createMemoryStorage(): MinimalStorage & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

function createMemorySnapshotStore(options?: {
  available?: boolean;
  failOnOpen?: boolean;
  failOnPut?: boolean;
  failOnGet?: boolean;
  failOnDelete?: boolean;
}): ProjectSnapshotStore & {
  records: Map<string, PlannerProjectContent>;
  failOnPut: boolean;
  failOnGet: boolean;
  failOnDelete: boolean;
  failPutOnCall?: number;
} {
  const records = new Map<string, PlannerProjectContent>();
  const available = options?.available ?? true;
  let putCallCount = 0;
  const mockStore: ProjectSnapshotStore & {
    records: Map<string, PlannerProjectContent>;
    failOnPut: boolean;
    failOnGet: boolean;
    failOnDelete: boolean;
    failPutOnCall?: number;
  } = {
    records,
    failOnPut: options?.failOnPut ?? false,
    failOnGet: options?.failOnGet ?? false,
    failOnDelete: options?.failOnDelete ?? false,
    isAvailable: () => available,
    openCheck: () => {
      if (!available || options?.failOnOpen) {
        return Promise.reject(new Error('IndexedDB blocked'));
      }
      return Promise.resolve();
    },
    get: (id) => {
      if (mockStore.failOnGet) return Promise.reject(new Error('Read failed'));
      const found = records.get(id);
      return Promise.resolve(found ? sanitizePlannerProjectContent(found) : null);
    },
    put: (id, content) => {
      putCallCount += 1;
      if (mockStore.failOnPut || mockStore.failPutOnCall === putCallCount) {
        return Promise.reject(new Error('Write failed'));
      }
      records.set(id, sanitizePlannerProjectContent(content));
      return Promise.resolve();
    },
    delete: (id) => {
      if (mockStore.failOnDelete) return Promise.reject(new Error('Delete failed'));
      records.delete(id);
      return Promise.resolve();
    },
  };
  return mockStore;
}

function batteryNode(id: string, capacity = 200): PlannerFlowNode {
  return {
    id,
    type: 'battery',
    position: { x: 100, y: 120 },
    data: { label: 'Batterie', capacity, voltage: 12 },
  } as PlannerFlowNode;
}

function consumerNode(id: string, watts = 60): PlannerFlowNode {
  return {
    id,
    type: 'consumer',
    position: { x: 320, y: 120 },
    data: { label: 'Kühlbox', watts },
  } as PlannerFlowNode;
}

function waterTankNode(id: string): PlannerFlowNode {
  return {
    id,
    type: 'freshWaterTank',
    position: { x: 140, y: 140 },
    data: { label: 'Frischwasser', liters: 100 },
  } as PlannerFlowNode;
}

function waterPumpNode(id: string): PlannerFlowNode {
  return {
    id,
    type: 'pump',
    position: { x: 340, y: 140 },
    data: { label: 'Druckpumpe' },
  } as PlannerFlowNode;
}

describe('ProjectLibrary — IndexedDB Multi-Project Store', () => {
  beforeEach(() => {
    window.localStorage.clear();
    usePlannerStore.setState({
      viewMode: 'electric',
      season: 'summer',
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
    });
  });

  it('migriert einen bestehenden Plan aus PLANNER_STORAGE_KEY beim ersten Laden', async () => {
    const manifestStorage = createMemoryStorage();
    const snapshotStore = createMemorySnapshotStore();
    const persisted = {
      state: {
        viewMode: 'electric',
        season: 'winter',
        nodes: [batteryNode('bat-1', 280)],
        edges: [],
        waterNodes: [],
        waterEdges: [],
      },
      version: 1,
    };
    manifestStorage.setItem(PLANNER_STORAGE_KEY, JSON.stringify(persisted));

    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
    await useProjectLibraryStore.getState().initialize();

    const state = useProjectLibraryStore.getState();
    expect(state.initialized).toBe(true);
    expect(state.storageMode).toBe('indexeddb');
    expect(state.projects).toHaveLength(1);
    expect(state.projects[0]?.nodeCount).toBe(1);
    expect(usePlannerStore.getState().nodes.map((n) => n.id)).toEqual(['bat-1']);
    expect(usePlannerStore.getState().season).toBe('winter');
    expect(snapshotStore.records.get(state.activeProjectId!)?.nodes[0]?.id).toBe('bat-1');
  });

  it('migriert einen Alt-Plan aus LEGACY_PLANNER_STORAGE_KEY beim ersten Laden', async () => {
    const manifestStorage = createMemoryStorage();
    const snapshotStore = createMemorySnapshotStore();
    const legacy = {
      state: {
        viewMode: 'water',
        season: 'summer',
        nodes: [],
        edges: [],
        waterNodes: [waterTankNode('tank-legacy')],
        waterEdges: [],
      },
      version: 1,
    };
    manifestStorage.setItem(LEGACY_PLANNER_STORAGE_KEY, JSON.stringify(legacy));

    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
    await useProjectLibraryStore.getState().initialize();

    const state = useProjectLibraryStore.getState();
    expect(state.projects).toHaveLength(1);
    expect(state.projects[0]?.nodeCount).toBe(1);
    expect(usePlannerStore.getState().viewMode).toBe('water');
    expect(usePlannerStore.getState().waterNodes.map((n) => n.id)).toEqual(['tank-legacy']);
    // Übernahme hat auch PLANNER_STORAGE_KEY befüllt.
    expect(manifestStorage.getItem(PLANNER_STORAGE_KEY)).not.toBeNull();
  });

  it('wechselt zwischen zwei Projekten und stellt nodes, edges, waterNodes, waterEdges, viewMode und season exakt wieder her', async () => {
    const manifestStorage = createMemoryStorage();
    const snapshotStore = createMemorySnapshotStore();
    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
    await useProjectLibraryStore.getState().initialize();

    const firstId = useProjectLibraryStore.getState().activeProjectId!;
    useProjectLibraryStore.getState().renameProject(firstId, '12V Ausbau');

    // Projekt 1 befüllen (Elektrik + Wasser, Winter)
    usePlannerStore.setState({
      viewMode: 'electric',
      season: 'winter',
      nodes: [batteryNode('b1', 200), consumerNode('c1', 50)],
      edges: [{ id: 'e1', source: 'b1', target: 'c1', data: { crossSection: 6 } } as Edge<CableEdgeData>],
      waterNodes: [waterTankNode('t1'), waterPumpNode('p1')],
      waterEdges: [{ id: 'we1', source: 't1', target: 'p1', data: {} } as PlannerWaterEdge],
    });

    // Projekt 2 anlegen (flusht Projekt 1 automatisch vor dem Wechsel!)
    const second = await useProjectLibraryStore.getState().createProject('24V Ausbau');
    expect(second).not.toBeNull();
    expect(usePlannerStore.getState().nodes).toEqual([]);

    // Projekt 2 anders befüllen (Wasser-Ansicht, Sommer)
    usePlannerStore.setState({
      viewMode: 'water',
      season: 'summer',
      nodes: [batteryNode('b2', 400)],
      edges: [],
      waterNodes: [waterTankNode('t2')],
      waterEdges: [],
    });

    // Zurück zu Projekt 1 wechseln
    const switchedToFirst = await useProjectLibraryStore.getState().switchProject(firstId);
    expect(switchedToFirst).toBe(true);
    const s1 = usePlannerStore.getState();
    expect(s1.viewMode).toBe('electric');
    expect(s1.season).toBe('winter');
    expect(s1.nodes.map((n) => n.id)).toEqual(['b1', 'c1']);
    expect(s1.edges.map((e) => e.id)).toEqual(['e1']);
    expect(s1.waterNodes.map((n) => n.id)).toEqual(['t1', 'p1']);
    expect(s1.waterEdges.map((e) => e.id)).toEqual(['we1']);

    // Und wieder zurück zu Projekt 2
    const switchedToSecond = await useProjectLibraryStore.getState().switchProject(second!.id);
    expect(switchedToSecond).toBe(true);
    const s2 = usePlannerStore.getState();
    expect(s2.viewMode).toBe('water');
    expect(s2.season).toBe('summer');
    expect(s2.nodes.map((n) => n.id)).toEqual(['b2']);
    expect(s2.edges).toEqual([]);
    expect(s2.waterNodes.map((n) => n.id)).toEqual(['t2']);
    expect(s2.waterEdges).toEqual([]);
  });

  it('unterstützt Anlegen, Duplizieren, Umbenennen, Wechseln und Löschen von mindestens 12 Projekten mit leichtgewichtigem localStorage-Manifest', async () => {
    const manifestStorage = createMemoryStorage();
    const snapshotStore = createMemorySnapshotStore();
    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
    await useProjectLibraryStore.getState().initialize();

    const createdIds: string[] = [useProjectLibraryStore.getState().activeProjectId!];
    for (let i = 1; i <= 11; i += 1) {
      const entry = await useProjectLibraryStore.getState().createProject(`Plan ${i}`);
      expect(entry).not.toBeNull();
      createdIds.push(entry!.id);
      usePlannerStore.setState({
        nodes: [batteryNode(`bat-${i}`, 100 + i * 10), consumerNode(`cons-${i}`, 40)],
        edges: [
          { id: `edge-${i}`, source: `bat-${i}`, target: `cons-${i}`, data: {} } as Edge<CableEdgeData>,
        ],
      });
    }

    // Duplizieren eines Projekts
    const copy = await useProjectLibraryStore.getState().duplicateProject(createdIds[2]!, '24V Kopie');
    expect(copy).not.toBeNull();
    expect(copy?.title).toBe('24V Kopie');
    expect(useProjectLibraryStore.getState().projects.length).toBe(13);

    // Umbenennen
    expect(useProjectLibraryStore.getState().renameProject(copy!.id, '24V Final')).toBe(true);
    expect(useProjectLibraryStore.getState().projects.find((p) => p.id === copy!.id)?.title).toBe(
      '24V Final'
    );

    // Manifest in localStorage enthält KEINE Knoten-/Kanten-Payloads, sondern nur leichtgewichtige Metadaten
    const rawManifest = manifestStorage.getItem(PROJECT_LIBRARY_MANIFEST_KEY);
    expect(rawManifest).not.toBeNull();
    expect(rawManifest!.length).toBeLessThan(4096);
    expect(rawManifest).not.toContain('position');
    const parsedManifest = readProjectLibraryManifest(manifestStorage);
    expect(parsedManifest?.projects).toHaveLength(13);

    // Löschen eines inaktiven Projekts
    expect(await useProjectLibraryStore.getState().deleteProject(createdIds[1]!)).toBe(true);
    expect(useProjectLibraryStore.getState().projects.length).toBe(12);
    expect(snapshotStore.records.has(createdIds[1]!)).toBe(false);
  });

  it('entfernt Messfelder (measured, width, height) und ungültige Schema-Werte beim Speichern', async () => {
    const manifestStorage = createMemoryStorage();
    const snapshotStore = createMemorySnapshotStore();
    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
    await useProjectLibraryStore.getState().initialize();

    const activeId = useProjectLibraryStore.getState().activeProjectId!;
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-dirty',
          type: 'battery',
          position: { x: 10, y: 20 },
          measured: { width: 220, height: 110 },
          width: 220,
          height: 110,
          data: { label: 'Batterie', capacity: 'kaputt' as unknown as number },
        } as PlannerFlowNode,
      ],
      edges: [],
    });

    await useProjectLibraryStore.getState().flushActiveProject();
    const stored = snapshotStore.records.get(activeId);
    expect(stored?.nodes).toHaveLength(1);
    const savedNode = stored!.nodes[0] as Record<string, unknown>;
    expect('measured' in savedNode).toBe(false);
    expect('width' in savedNode).toBe(false);
    expect('height' in savedNode).toBe(false);
    expect((savedNode.data as Record<string, unknown>).capacity).toBeUndefined();
  });

  it('hinterlässt beim Löschen des letzten Projekts ein sauberes leeres Projekt als aktiv', async () => {
    const manifestStorage = createMemoryStorage();
    const snapshotStore = createMemorySnapshotStore();
    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
    await useProjectLibraryStore.getState().initialize();

    const onlyId = useProjectLibraryStore.getState().activeProjectId!;
    usePlannerStore.setState({ nodes: [batteryNode('b-only')] });

    const deleted = await useProjectLibraryStore.getState().deleteProject(onlyId);
    expect(deleted).toBe(true);

    const state = useProjectLibraryStore.getState();
    expect(state.projects).toHaveLength(1);
    expect(state.activeProjectId).not.toBe(onlyId);
    expect(state.activeProjectId).toBe(state.projects[0]?.id);
    expect(usePlannerStore.getState().nodes).toEqual([]);
    expect(usePlannerStore.getState().edges).toEqual([]);
  });

  it('wechselt bei nicht verfügbarem IndexedDB sauber in den Fallback-Modus mit deutschem Hinweis', async () => {
    const manifestStorage = createMemoryStorage();
    const unavailableStore = createMemorySnapshotStore({ available: false });
    configureProjectLibraryForTests({ snapshotStore: unavailableStore, manifestStorage });

    await useProjectLibraryStore.getState().initialize();

    const state = useProjectLibraryStore.getState();
    expect(state.initialized).toBe(true);
    expect(state.storageMode).toBe('fallback');
    expect(state.fallbackNotice).toBe(INDEXEDDB_FALLBACK_NOTICE);
    expect(await useProjectLibraryStore.getState().createProject('Test')).toBeNull();
  });

  it('wechselt bei blockiertem IndexedDB-Open sauber in den Fallback-Modus ohne Absturz', async () => {
    const manifestStorage = createMemoryStorage();
    const blockedStore = createMemorySnapshotStore({ failOnOpen: true });
    configureProjectLibraryForTests({ snapshotStore: blockedStore, manifestStorage });

    await useProjectLibraryStore.getState().initialize();

    const state = useProjectLibraryStore.getState();
    expect(state.initialized).toBe(true);
    expect(state.storageMode).toBe('fallback');
    expect(state.fallbackNotice).toContain('Einzelplan-Modus');
  });

  it('importProjectAsNew legt ein neues Projekt an, ohne das bisherige Projekt zu überschreiben', async () => {
    const manifestStorage = createMemoryStorage();
    const snapshotStore = createMemorySnapshotStore();
    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
    await useProjectLibraryStore.getState().initialize();

    const originalId = useProjectLibraryStore.getState().activeProjectId!;
    usePlannerStore.setState({ nodes: [batteryNode('orig-bat', 150)] });

    const imported = await useProjectLibraryStore.getState().importProjectAsNew(
      {
        viewMode: 'electric',
        season: 'winter',
        nodes: [batteryNode('forum-bat', 300)],
        edges: [],
        waterNodes: [],
        waterEdges: [],
      },
      'Forum-Plan'
    );

    expect(imported).not.toBeNull();
    expect(imported?.title).toBe('Forum-Plan');
    expect(useProjectLibraryStore.getState().projects).toHaveLength(2);
    expect(usePlannerStore.getState().nodes.map((n) => n.id)).toEqual(['forum-bat']);

    // Ursprüngliches Projekt bleibt vollständig erhalten
    expect(await useProjectLibraryStore.getState().switchProject(originalId)).toBe(true);
    expect(usePlannerStore.getState().nodes.map((n) => n.id)).toEqual(['orig-bat']);
  });

  it('blockiert openModal und createProject im schreibgeschützten Teilen-Modus ohne Storage oder readOnlyShare zu verändern', async () => {
    const manifestStorage = createMemoryStorage();
    const snapshotStore = createMemorySnapshotStore();
    configureProjectLibraryForTests({ snapshotStore, manifestStorage });

    usePlannerStore.setState({
      nodes: [batteryNode('own-bat', 100)],
      edges: [],
      waterNodes: [],
      waterEdges: [],
    });
    usePlannerStore.getState().enterReadOnlyShare({
      viewMode: 'electric',
      season: 'summer',
      nodes: [batteryNode('shared-bat', 200)],
      edges: [],
      waterNodes: [],
      waterEdges: [],
    });

    await useProjectLibraryStore.getState().initialize();
    expect(useProjectLibraryStore.getState().initialized).toBe(false);

    useProjectLibraryStore.getState().openModal();
    expect(useProjectLibraryStore.getState().modalOpen).toBe(false);

    const created = await useProjectLibraryStore.getState().createProject('Sollte nicht entstehen');
    expect(created).toBeNull();
    expect(useProjectLibraryStore.getState().projects).toHaveLength(0);
    expect(useProjectLibraryStore.getState().activeProjectId).toBeNull();
    expect(manifestStorage.getItem(PROJECT_LIBRARY_MANIFEST_KEY)).toBeNull();
    expect(usePlannerStore.getState().readOnlyShare).toBe(true);
    expect(usePlannerStore.getState().nodes.map((n) => n.id)).toEqual(['shared-bat']);

    usePlannerStore.getState().exitReadOnlyShare();
  });

  it('wechselt bei Laufzeit-Fehler in snapshotStore.put während flushActiveProject sauber in den Fallback-Modus', async () => {
    const manifestStorage = createMemoryStorage();
    const snapshotStore = createMemorySnapshotStore();
    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
    await useProjectLibraryStore.getState().initialize();

    usePlannerStore.setState({ nodes: [batteryNode('b-runtime-fail')] });
    snapshotStore.failOnPut = true;

    const flushed = await useProjectLibraryStore.getState().flushActiveProject();
    expect(flushed).toBe(false);

    const state = useProjectLibraryStore.getState();
    expect(state.storageMode).toBe('fallback');
    expect(state.fallbackNotice).toBe(INDEXEDDB_FALLBACK_NOTICE);
    expect(state.busy).toBe(false);
  });

  it('wechselt bei Laufzeit-Fehler in snapshotStore.put während createProject in den Fallback-Modus und setzt busy zurück', async () => {
    const manifestStorage = createMemoryStorage();
    const snapshotStore = createMemorySnapshotStore();
    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
    await useProjectLibraryStore.getState().initialize();

    // Aufruf 1 war initialize(), Aufruf 2 ist flushActiveProject(), Aufruf 3 ist das neue Projekt in commitNewActiveProject().
    snapshotStore.failPutOnCall = 3;

    const created = await useProjectLibraryStore.getState().createProject('Schlägt fehl');
    expect(created).toBeNull();

    const state = useProjectLibraryStore.getState();
    expect(state.storageMode).toBe('fallback');
    expect(state.fallbackNotice).toBe(INDEXEDDB_FALLBACK_NOTICE);
    expect(state.busy).toBe(false);
    expect(state.projects).toHaveLength(1);
  });

  it('behandelt fehlende Snapshots (snapshotStore.get === null) ohne Wechsel in den Fallback-Modus', async () => {
    const manifestStorage = createMemoryStorage();
    const snapshotStore = createMemorySnapshotStore();
    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
    await useProjectLibraryStore.getState().initialize();

    const firstId = useProjectLibraryStore.getState().activeProjectId!;
    const second = await useProjectLibraryStore.getState().createProject('Zweites Projekt');
    expect(second).not.toBeNull();

    // Snapshot des inaktiven Projekts entfernen (gibt null zurück, wirft aber keinen Fehler).
    snapshotStore.records.delete(firstId);

    const switched = await useProjectLibraryStore.getState().switchProject(firstId);
    expect(switched).toBe(false);
    expect(useProjectLibraryStore.getState().storageMode).toBe('indexeddb');
    expect(useProjectLibraryStore.getState().fallbackNotice).toBeNull();
    expect(useProjectLibraryStore.getState().busy).toBe(false);
    expect(useProjectLibraryStore.getState().activeProjectId).toBe(second!.id);

    const duplicated = await useProjectLibraryStore.getState().duplicateProject(firstId, 'Kopie');
    expect(duplicated).toBeNull();
    expect(useProjectLibraryStore.getState().storageMode).toBe('indexeddb');
    expect(useProjectLibraryStore.getState().fallbackNotice).toBeNull();
    expect(useProjectLibraryStore.getState().busy).toBe(false);
  });

  it('sichert bei initialize() einen fehlenden aktiven Snapshot nach, ohne in den Fallback-Modus zu wechseln', async () => {
    const manifestStorage = createMemoryStorage();
    const snapshotStore = createMemorySnapshotStore();
    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
    await useProjectLibraryStore.getState().initialize();

    const activeId = useProjectLibraryStore.getState().activeProjectId!;
    snapshotStore.records.delete(activeId);

    usePlannerStore.setState({ nodes: [batteryNode('b-resync', 180)] });
    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
    await useProjectLibraryStore.getState().initialize();

    const state = useProjectLibraryStore.getState();
    expect(state.initialized).toBe(true);
    expect(state.storageMode).toBe('indexeddb');
    expect(state.fallbackNotice).toBeNull();
    expect(state.busy).toBe(false);
    expect(state.projects[0]?.nodeCount).toBe(1);
    expect(snapshotStore.records.get(activeId)?.nodes.map((n) => n.id)).toEqual(['b-resync']);
  });

  it('setzt busy bei snapshotStore.get- und snapshotStore.delete-Fehlern zuverlässig auf false zurück', async () => {
    const manifestStorage = createMemoryStorage();
    const snapshotStore = createMemorySnapshotStore();
    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
    await useProjectLibraryStore.getState().initialize();

    const firstId = useProjectLibraryStore.getState().activeProjectId!;
    const second = await useProjectLibraryStore.getState().createProject('Projekt 2');
    expect(second).not.toBeNull();

    // Fehler bei switchProject (snapshotStore.get lehnt ab)
    snapshotStore.failOnGet = true;
    const switched = await useProjectLibraryStore.getState().switchProject(firstId);
    expect(switched).toBe(false);
    expect(useProjectLibraryStore.getState().storageMode).toBe('fallback');
    expect(useProjectLibraryStore.getState().busy).toBe(false);

    // Frischer Store für deleteProject-Fehler (snapshotStore.delete lehnt ab)
    const manifestStorage2 = createMemoryStorage();
    const snapshotStore2 = createMemorySnapshotStore();
    configureProjectLibraryForTests({ snapshotStore: snapshotStore2, manifestStorage: manifestStorage2 });
    await useProjectLibraryStore.getState().initialize();

    const activeId = useProjectLibraryStore.getState().activeProjectId!;
    snapshotStore2.failOnDelete = true;
    const deleted = await useProjectLibraryStore.getState().deleteProject(activeId);
    expect(deleted).toBe(false);
    expect(useProjectLibraryStore.getState().storageMode).toBe('fallback');
    expect(useProjectLibraryStore.getState().busy).toBe(false);
  });

  it('löscht eine aktive waterWarning beim Projektwechsel auch dann, wenn das Zielprojekt im Wassermodus öffnet', async () => {
    const manifestStorage = createMemoryStorage();
    const snapshotStore = createMemorySnapshotStore();
    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
    await useProjectLibraryStore.getState().initialize();

    const firstId = useProjectLibraryStore.getState().activeProjectId!;
    usePlannerStore.setState({ viewMode: 'water' });
    const second = await useProjectLibraryStore.getState().createProject('Wasser-Projekt');
    expect(second).not.toBeNull();

    // Zielprojekt im Wassermodus speichern, dann aktiven Plan mit laufender Warnung versehen
    usePlannerStore.setState({ viewMode: 'water' });
    usePlannerStore.getState().setWaterWarning('Alte Wasser-Warnung', 5000);
    expect(usePlannerStore.getState().waterWarning).toBe('Alte Wasser-Warnung');

    const switched = await useProjectLibraryStore.getState().switchProject(firstId);
    expect(switched).toBe(true);
    expect(usePlannerStore.getState().waterWarning).toBeNull();
  });
});
