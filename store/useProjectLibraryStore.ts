import type { Edge } from '@xyflow/react';
import { create } from 'zustand';
import { nodesWithUniqueDesignators } from '../components/nodes/designatorModel';
import type { CableEdgeData } from '../lib/domain/cableEdgeData';
import type { MinimalStorage } from '../lib/storageKeys';
import {
  createEmptyProjectContent,
  sanitizePlannerProjectContent,
  type PlannerProjectContent,
} from './projectFile';
import { DEFAULT_SOLAR_REGION_ID } from '../lib/solarIrradiance';
import {
  clearProjectLibraryManifest,
  computeProjectCounts,
  createIndexedDbSnapshotStore,
  createProjectId,
  DEFAULT_INITIAL_PROJECT_TITLE,
  DEFAULT_NEW_PROJECT_TITLE,
  normalizeProjectTitle,
  PROJECT_LIBRARY_MANIFEST_VERSION,
  readLegacyOrActivePlanSnapshot,
  readProjectLibraryManifest,
  writeProjectLibraryManifest,
  type ProjectLibraryEntry,
  type ProjectSnapshotStore,
} from './projectLibraryDb';
import type { PlannerFlowNode, PlannerWaterEdge } from './slices/types';
import { clearWaterWarningTimer } from './slices/uiSlice';
import { flushPlannerStorage } from './storage';
import { setReadOnlyPersistenceSuppressed } from './readOnlyPersistenceGuard';
import { usePlannerStore } from './usePlannerStore';

/**
 * Zustand-Store für die lokale Multi-Projekt-Bibliothek.
 *
 * Trennung der Zuständigkeiten:
 *  - `usePlannerStore` bleibt die einzige Wahrheit für den AKTIVEN Plan und
 *    spiegelt ihn weiterhin über `plannerDebouncedStorage` in `PLANNER_STORAGE_KEY`
 *    (Recovery-, Debounce- und Konfliktschutz bleiben voll aktiv).
 *  - `useProjectLibraryStore` verwaltet den Projektindex (`localStorage`-Manifest)
 *    und die vollständigen Projekt-Snapshots in IndexedDB.
 *  - Vor jedem Projektwechsel, Neuanlegen, Duplizieren oder Neu-Import werden
 *    ausstehende Änderungen des aktiven Projekts geflusht (`flushActiveProject`).
 *  - Ist IndexedDB blockiert oder nicht verfügbar (Privatmodus, WebView), schaltet
 *    der Store sauber in den Modus `'fallback'` mit klarem deutschem Hinweis um;
 *    der Einzelplan-Betrieb über `PLANNER_STORAGE_KEY` bleibt voll nutzbar.
 */

export type ProjectLibraryStorageMode = 'indexeddb' | 'fallback';

export const INDEXEDDB_FALLBACK_NOTICE =
  'Projektbibliothek nicht verfügbar (IndexedDB ist blockiert oder wird von diesem Browser nicht unterstützt). Der Planer läuft im Einzelplan-Modus — dein aktueller Plan wird weiterhin lokal gespeichert.';

export interface ProjectLibraryState {
  initialized: boolean;
  storageMode: ProjectLibraryStorageMode;
  fallbackNotice: string | null;
  projects: ProjectLibraryEntry[];
  activeProjectId: string | null;
  busy: boolean;
  modalOpen: boolean;

  openModal: () => void;
  closeModal: () => void;
  initialize: () => Promise<void>;
  flushActiveProject: () => Promise<boolean>;
  createProject: (title?: string) => Promise<ProjectLibraryEntry | null>;
  duplicateProject: (sourceId: string, title?: string) => Promise<ProjectLibraryEntry | null>;
  renameProject: (id: string, title: string) => boolean;
  switchProject: (targetId: string) => Promise<boolean>;
  deleteProject: (targetId: string) => Promise<boolean>;
  importProjectAsNew: (content: PlannerProjectContent, title: string) => Promise<ProjectLibraryEntry | null>;
  resetOnSiteDataCleared: () => void;
}

const LIBRARY_SYNC_DEBOUNCE_MS = 350;

let snapshotStore: ProjectSnapshotStore = createIndexedDbSnapshotStore();
let manifestStorageOverride: MinimalStorage | null | undefined = undefined;
let plannerUnsubscribe: (() => void) | null = null;
let lifecycleCleanup: (() => void) | null = null;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let isApplyingProject = false;
let initPromise: Promise<void> | null = null;

function getManifestStorage(): MinimalStorage | null {
  if (manifestStorageOverride !== undefined) return manifestStorageOverride;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function captureCurrentPlannerContent(): PlannerProjectContent {
  const s = usePlannerStore.getState();
  return sanitizePlannerProjectContent({
    viewMode: s.viewMode,
    season: s.season,
    energyBalanceRegionId: s.energyBalanceRegionId,
    energyBalanceMonth: s.energyBalanceMonth,
    nodes: s.nodes,
    edges: s.edges,
    waterNodes: s.waterNodes,
    waterEdges: s.waterEdges,
  });
}

function applyContentToPlannerStore(content: PlannerProjectContent): void {
  const sanitized = sanitizePlannerProjectContent(content);
  clearWaterWarningTimer();
  isApplyingProject = true;
  setReadOnlyPersistenceSuppressed(false);
  try {
    usePlannerStore.setState((state) => ({
      readOnlyShare: false,
      readOnlySharePlan: null,
      readOnlyShareBackup: null,
      viewMode: sanitized.viewMode,
      waterWarning: null,
      season: sanitized.season,
      energyBalanceRegionId: sanitized.energyBalanceRegionId ?? DEFAULT_SOLAR_REGION_ID,
      energyBalanceMonth: sanitized.energyBalanceMonth ?? null,
      nodes: nodesWithUniqueDesignators(sanitized.nodes as PlannerFlowNode[]),
      edges: sanitized.edges as Edge<CableEdgeData>[],
      electricalRevision: state.electricalRevision + 1,
      waterNodes: nodesWithUniqueDesignators(sanitized.waterNodes as PlannerFlowNode[]),
      waterEdges: sanitized.waterEdges as PlannerWaterEdge[],
      selectedNodes: [],
      selectedEdges: [],
      firstTappedHandle: null,
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      autoStructurePending: false,
      templateStructurePending: false,
      autoWirePreview: null,
    }));
    // Spiegelt den neuen aktiven Plan sofort in `PLANNER_STORAGE_KEY`.
    flushPlannerStorage();
  } finally {
    isApplyingProject = false;
  }
}

function persistManifest(projects: ProjectLibraryEntry[], activeProjectId: string): void {
  writeProjectLibraryManifest(
    {
      version: PROJECT_LIBRARY_MANIFEST_VERSION,
      activeProjectId,
      projects,
    },
    getManifestStorage()
  );
}

function clearPendingSyncTimer(): void {
  if (syncTimer !== null) {
    clearTimeout(syncTimer);
    syncTimer = null;
  }
}

function makeUniqueTitle(base: string, existing: readonly ProjectLibraryEntry[]): string {
  const normalized = normalizeProjectTitle(base, DEFAULT_NEW_PROJECT_TITLE);
  const existingTitles = new Set(existing.map((entry) => entry.title.toLowerCase()));
  if (!existingTitles.has(normalized.toLowerCase())) return normalized;
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${normalized} ${i}`;
    if (!existingTitles.has(candidate.toLowerCase())) return candidate;
  }
  return `${normalized} (${Date.now()})`;
}

function detachSubscriptions(): void {
  clearPendingSyncTimer();
  if (plannerUnsubscribe) {
    plannerUnsubscribe();
    plannerUnsubscribe = null;
  }
  if (lifecycleCleanup) {
    lifecycleCleanup();
    lifecycleCleanup = null;
  }
}

function attachSubscriptions(): void {
  if (plannerUnsubscribe) return;
  if (typeof usePlannerStore.subscribe === 'function') {
    plannerUnsubscribe = usePlannerStore.subscribe((state, previousState) => {
      if (isApplyingProject || state.readOnlyShare || previousState.readOnlyShare) return;
      const lib = useProjectLibraryStore.getState();
      if (!lib.initialized || lib.storageMode !== 'indexeddb' || !lib.activeProjectId) return;

      const changed =
        state.nodes !== previousState.nodes ||
        state.edges !== previousState.edges ||
        state.waterNodes !== previousState.waterNodes ||
        state.waterEdges !== previousState.waterEdges ||
        state.viewMode !== previousState.viewMode ||
        state.season !== previousState.season;

      if (!changed) return;

      clearPendingSyncTimer();
      syncTimer = setTimeout(() => {
        syncTimer = null;
        void useProjectLibraryStore.getState().flushActiveProject();
      }, LIBRARY_SYNC_DEBOUNCE_MS);
    });
  }

  if (typeof window !== 'undefined' && !lifecycleCleanup) {
    const flushNow = () => {
      void useProjectLibraryStore.getState().flushActiveProject();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibility);
    lifecycleCleanup = () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }
}

export const useProjectLibraryStore = create<ProjectLibraryState>((set, get) => {
  const enterFallbackMode = () => {
    clearPendingSyncTimer();
    set({
      initialized: true,
      storageMode: 'fallback',
      fallbackNotice: INDEXEDDB_FALLBACK_NOTICE,
      busy: false,
    });
  };

  type SnapshotOpResult<T> = { ok: true; value: T } | { ok: false };

  const runSnapshotOp = async <T>(op: () => Promise<T>): Promise<SnapshotOpResult<T>> => {
    try {
      return { ok: true, value: await op() };
    } catch {
      enterFallbackMode();
      return { ok: false };
    }
  };

  const syncActiveProjectSnapshot = async (
    projectId: string,
    content: PlannerProjectContent,
    projects: ProjectLibraryEntry[]
  ): Promise<ProjectLibraryEntry[] | null> => {
    const now = new Date().toISOString();
    const counts = computeProjectCounts(content);
    const saved = await runSnapshotOp(() => snapshotStore.put(projectId, content, now));
    if (!saved.ok) return null;

    const nextProjects = projects.map((entry) =>
      entry.id === projectId
        ? {
            ...entry,
            updatedAt: now,
            nodeCount: counts.nodeCount,
            edgeCount: counts.edgeCount,
          }
        : entry
    );
    persistManifest(nextProjects, projectId);
    return nextProjects;
  };

  const commitNewActiveProject = async (
    title: string,
    content: PlannerProjectContent,
    existingProjects: ProjectLibraryEntry[]
  ): Promise<ProjectLibraryEntry | null> => {
    const now = new Date().toISOString();
    const counts = computeProjectCounts(content);
    const entry: ProjectLibraryEntry = {
      id: createProjectId(),
      title,
      createdAt: now,
      updatedAt: now,
      nodeCount: counts.nodeCount,
      edgeCount: counts.edgeCount,
    };

    const saved = await runSnapshotOp(() => snapshotStore.put(entry.id, content, now));
    if (!saved.ok) return null;

    const nextProjects = [entry, ...existingProjects];
    persistManifest(nextProjects, entry.id);
    set({ projects: nextProjects, activeProjectId: entry.id });
    applyContentToPlannerStore(content);
    return entry;
  };

  return {
    initialized: false,
    storageMode: 'indexeddb',
    fallbackNotice: null,
    projects: [],
    activeProjectId: null,
    busy: false,
    modalOpen: false,

    openModal: () => {
      if (usePlannerStore.getState().readOnlyShare) return;
      set({ modalOpen: true });
    },
    closeModal: () => set({ modalOpen: false }),

    initialize: async () => {
      if (get().initialized) return;
      // Im schreibgeschützten Teilen-Modus niemals IndexedDB-Migration oder
      // Bestandsplan-Überschreibung auslösen.
      if (usePlannerStore.getState().readOnlyShare) return;
      if (initPromise) return initPromise;

      initPromise = (async () => {
        if (!snapshotStore.isAvailable()) {
          enterFallbackMode();
          return;
        }
        const opened = await runSnapshotOp(() => snapshotStore.openCheck());
        if (!opened.ok) return;

        const storage = getManifestStorage();
        const existingManifest = readProjectLibraryManifest(storage);

        if (!existingManifest) {
          // Erststart / Upgrade aus bestehendem Einzelplan (`PLANNER_STORAGE_KEY` oder `LEGACY_PLANNER_STORAGE_KEY`).
          const currentStoreContent = captureCurrentPlannerContent();
          const currentHasElements =
            currentStoreContent.nodes.length + currentStoreContent.waterNodes.length > 0;
          const legacyOrPersisted = readLegacyOrActivePlanSnapshot(storage);
          const initialContent = currentHasElements
            ? currentStoreContent
            : (legacyOrPersisted ?? currentStoreContent);

          // Falls `usePlannerStore` noch leer war, aber ein Legacy-/Bestandsplan im Speicher lag, übernehmen.
          if (!currentHasElements && legacyOrPersisted) {
            const legacyHasElements =
              legacyOrPersisted.nodes.length + legacyOrPersisted.waterNodes.length > 0;
            if (legacyHasElements) {
              applyContentToPlannerStore(legacyOrPersisted);
            }
          }

          const now = new Date().toISOString();
          const counts = computeProjectCounts(initialContent);
          const entry: ProjectLibraryEntry = {
            id: createProjectId(),
            title: DEFAULT_INITIAL_PROJECT_TITLE,
            createdAt: now,
            updatedAt: now,
            nodeCount: counts.nodeCount,
            edgeCount: counts.edgeCount,
          };

          const saved = await runSnapshotOp(() => snapshotStore.put(entry.id, initialContent, now));
          if (!saved.ok) return;

          persistManifest([entry], entry.id);
          set({
            initialized: true,
            storageMode: 'indexeddb',
            fallbackNotice: null,
            projects: [entry],
            activeProjectId: entry.id,
            busy: false,
          });
          attachSubscriptions();
          return;
        }

        // Manifest existiert: aktiven Stand mit IndexedDB und `usePlannerStore` abgleichen.
        const activeId = existingManifest.activeProjectId;
        const currentStoreContent = captureCurrentPlannerContent();
        const currentHasElements =
          currentStoreContent.nodes.length + currentStoreContent.waterNodes.length > 0;

        const storedActiveResult = await runSnapshotOp(() => snapshotStore.get(activeId));
        if (!storedActiveResult.ok) return;
        const storedActive = storedActiveResult.value;

        let updatedProjects = existingManifest.projects;
        if (!storedActive) {
          // Aktiver Snapshot fehlt in IndexedDB → aktuellen Store-Stand sichern.
          const synced = await syncActiveProjectSnapshot(activeId, currentStoreContent, updatedProjects);
          if (!synced) return;
          updatedProjects = synced;
        } else if (!currentHasElements) {
          const storedHasElements = storedActive.nodes.length + storedActive.waterNodes.length > 0;
          if (storedHasElements) {
            applyContentToPlannerStore(storedActive);
          }
        } else {
          // `PLANNER_STORAGE_KEY` hatte ggf. jüngere Änderungen (z. B. nach Crash/Recovery) → synchronisieren.
          const counts = computeProjectCounts(currentStoreContent);
          const activeEntry = updatedProjects.find((e) => e.id === activeId);
          if (
            activeEntry &&
            (activeEntry.nodeCount !== counts.nodeCount || activeEntry.edgeCount !== counts.edgeCount)
          ) {
            const synced = await syncActiveProjectSnapshot(activeId, currentStoreContent, updatedProjects);
            if (!synced) return;
            updatedProjects = synced;
          }
        }

        set({
          initialized: true,
          storageMode: 'indexeddb',
          fallbackNotice: null,
          projects: updatedProjects,
          activeProjectId: activeId,
          busy: false,
        });
        attachSubscriptions();
      })().finally(() => {
        initPromise = null;
      });

      return initPromise;
    },

    flushActiveProject: async () => {
      clearPendingSyncTimer();
      // Im schreibgeschützten Teilen-Modus niemals den geteilten Plan in
      // `PLANNER_STORAGE_KEY` oder in den IndexedDB-Snapshot des Nutzers schreiben.
      if (usePlannerStore.getState().readOnlyShare) return false;
      // Immer zuerst den entprellten `PLANNER_STORAGE_KEY`-Adapter flushen.
      flushPlannerStorage();

      const { storageMode, activeProjectId, projects } = get();
      if (storageMode !== 'indexeddb' || !activeProjectId) return false;

      const content = captureCurrentPlannerContent();
      const nextProjects = await syncActiveProjectSnapshot(activeProjectId, content, projects);
      if (!nextProjects) return false;
      set({ projects: nextProjects });
      return true;
    },

    createProject: async (title) => {
      if (usePlannerStore.getState().readOnlyShare) return null;
      const state = get();
      if (state.storageMode !== 'indexeddb' || state.busy) return null;
      set({ busy: true });
      try {
        if (state.activeProjectId) {
          const flushed = await get().flushActiveProject();
          if (!flushed) return null;
        }
        const emptyContent = createEmptyProjectContent();
        const currentProjects = get().projects;
        const nextTitle = title
          ? normalizeProjectTitle(title, DEFAULT_NEW_PROJECT_TITLE)
          : makeUniqueTitle(DEFAULT_NEW_PROJECT_TITLE, currentProjects);
        const entry = await commitNewActiveProject(nextTitle, emptyContent, currentProjects);
        return entry;
      } finally {
        set({ busy: false });
      }
    },

    duplicateProject: async (sourceId, title) => {
      if (usePlannerStore.getState().readOnlyShare) return null;
      const state = get();
      if (state.storageMode !== 'indexeddb' || state.busy) return null;
      const sourceEntry = state.projects.find((entry) => entry.id === sourceId);
      if (!sourceEntry) return null;

      set({ busy: true });
      try {
        if (state.activeProjectId) {
          const flushed = await get().flushActiveProject();
          if (!flushed) return null;
        }

        let sourceContent: PlannerProjectContent | null;
        if (sourceId === get().activeProjectId) {
          sourceContent = captureCurrentPlannerContent();
        } else {
          const fetched = await runSnapshotOp(() => snapshotStore.get(sourceId));
          if (!fetched.ok) return null;
          sourceContent = fetched.value;
        }
        if (!sourceContent) return null;

        const sanitized = sanitizePlannerProjectContent(sourceContent);
        const currentProjects = get().projects;
        const copyTitle = title
          ? normalizeProjectTitle(title, `${sourceEntry.title} (Kopie)`)
          : makeUniqueTitle(`${sourceEntry.title} (Kopie)`, currentProjects);

        const entry = await commitNewActiveProject(copyTitle, sanitized, currentProjects);
        return entry;
      } finally {
        set({ busy: false });
      }
    },

    renameProject: (id, title) => {
      if (usePlannerStore.getState().readOnlyShare) return false;
      const trimmed = title.trim();
      if (!trimmed) return false;
      const normalized = normalizeProjectTitle(trimmed);
      const { projects, activeProjectId } = get();
      const target = projects.find((entry) => entry.id === id);
      if (!target) return false;
      if (target.title === normalized) return true;

      const now = new Date().toISOString();
      const nextProjects = projects.map((entry) =>
        entry.id === id ? { ...entry, title: normalized, updatedAt: now } : entry
      );
      if (activeProjectId) {
        persistManifest(nextProjects, activeProjectId);
      }
      set({ projects: nextProjects });
      return true;
    },

    switchProject: async (targetId) => {
      if (usePlannerStore.getState().readOnlyShare) return false;
      const state = get();
      if (state.storageMode !== 'indexeddb' || state.busy) return false;
      if (targetId === state.activeProjectId) return true;
      if (!state.projects.some((entry) => entry.id === targetId)) return false;

      set({ busy: true });
      try {
        if (state.activeProjectId) {
          const flushed = await get().flushActiveProject();
          if (!flushed) return false;
        }

        const fetched = await runSnapshotOp(() => snapshotStore.get(targetId));
        if (!fetched.ok) return false;
        const targetContent = fetched.value;
        if (!targetContent) return false;

        const currentProjects = get().projects;
        persistManifest(currentProjects, targetId);
        set({ activeProjectId: targetId });
        applyContentToPlannerStore(targetContent);
        return true;
      } finally {
        set({ busy: false });
      }
    },

    deleteProject: async (targetId) => {
      if (usePlannerStore.getState().readOnlyShare) return false;
      const state = get();
      if (state.storageMode !== 'indexeddb' || state.busy) return false;
      if (!state.projects.some((entry) => entry.id === targetId)) return false;

      set({ busy: true });
      try {
        const deletingActive = targetId === state.activeProjectId;
        if (deletingActive) {
          clearPendingSyncTimer();
        } else if (state.activeProjectId) {
          const flushed = await get().flushActiveProject();
          if (!flushed) return false;
        }

        const deleted = await runSnapshotOp(() => snapshotStore.delete(targetId));
        if (!deleted.ok) return false;

        const remaining = get().projects.filter((entry) => entry.id !== targetId);

        if (remaining.length === 0) {
          // Letztes Projekt gelöscht → sauberes, leeres Projekt aktivieren statt kaputtem Store.
          const fallbackEntry = await commitNewActiveProject(
            DEFAULT_NEW_PROJECT_TITLE,
            createEmptyProjectContent(),
            remaining
          );
          return fallbackEntry !== null;
        }

        if (deletingActive) {
          const nextActive = remaining[0]!;
          const fetched = await runSnapshotOp(() => snapshotStore.get(nextActive.id));
          if (!fetched.ok) return false;
          const resolvedContent = fetched.value ?? createEmptyProjectContent();
          persistManifest(remaining, nextActive.id);
          set({ projects: remaining, activeProjectId: nextActive.id });
          applyContentToPlannerStore(resolvedContent);
          return true;
        }

        const activeId = get().activeProjectId ?? remaining[0]!.id;
        persistManifest(remaining, activeId);
        set({ projects: remaining, activeProjectId: activeId });
        return true;
      } finally {
        set({ busy: false });
      }
    },

    importProjectAsNew: async (content, title) => {
      const state = get();
      if (state.storageMode !== 'indexeddb' || state.busy) return null;

      set({ busy: true });
      try {
        if (state.activeProjectId && !usePlannerStore.getState().readOnlyShare) {
          const flushed = await get().flushActiveProject();
          if (!flushed) return null;
        }

        const sanitized = sanitizePlannerProjectContent(content);
        const currentProjects = get().projects;
        const entry = await commitNewActiveProject(
          makeUniqueTitle(title, currentProjects),
          sanitized,
          currentProjects
        );
        return entry;
      } finally {
        set({ busy: false });
      }
    },

    resetOnSiteDataCleared: () => {
      detachSubscriptions();
      clearProjectLibraryManifest(getManifestStorage());
      initPromise = null;
      set({
        initialized: false,
        storageMode: 'indexeddb',
        fallbackNotice: null,
        projects: [],
        activeProjectId: null,
        busy: false,
        modalOpen: false,
      });
    },
  };
});

/** Aktiven Projekttitel aus dem Store lesen (oder `null`, falls noch nicht initialisiert/Fallback). */
export function selectActiveProjectTitle(state: ProjectLibraryState): string | null {
  if (!state.activeProjectId) return null;
  return state.projects.find((entry) => entry.id === state.activeProjectId)?.title ?? null;
}

/**
 * @internal Nur für Tests: tauscht den Snapshot-Speicher (z. B. In-Memory-Mock oder
 * Fehler-Stub für Privatmodus) und setzt den Store-Zustand zurück.
 */
export function configureProjectLibraryForTests(options: {
  snapshotStore?: ProjectSnapshotStore;
  manifestStorage?: MinimalStorage | null;
}): void {
  detachSubscriptions();
  initPromise = null;
  snapshotStore = options.snapshotStore ?? createIndexedDbSnapshotStore();
  manifestStorageOverride = options.manifestStorage;
  useProjectLibraryStore.setState({
    initialized: false,
    storageMode: 'indexeddb',
    fallbackNotice: null,
    projects: [],
    activeProjectId: null,
    busy: false,
    modalOpen: false,
  });
}
