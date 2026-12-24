import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReadOnlyShareBanner } from './ReadOnlyShareBanner';
import { usePlannerStore } from '../../../store/usePlannerStore';
import {
  configureProjectLibraryForTests,
  useProjectLibraryStore,
} from '../../../store/useProjectLibraryStore';
import { PLANNER_STORAGE_KEY } from '../../../lib/storageKeys';
import type { PlannerProjectContent } from '../../../store/projectFile';
import type { ProjectSnapshotStore } from '../../../store/projectLibraryDb';

const OWN_NODES = [
  { id: 'own-bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Mein Plan' } },
];

const SHARED_PLAN: PlannerProjectContent = {
  viewMode: 'electric',
  season: 'winter',
  nodes: [{ id: 'shared-bat', type: 'battery', position: { x: 100, y: 0 }, data: { label: 'Forum-Plan' } }],
  edges: [],
  waterNodes: [],
  waterEdges: [],
};

function createMemorySnapshotStore(): ProjectSnapshotStore {
  const map = new Map<string, PlannerProjectContent>();
  return {
    isAvailable: () => true,
    openCheck: () => Promise.resolve(),
    get: (id) => Promise.resolve(map.get(id) ?? null),
    put: (id, content) => {
      map.set(id, content);
      return Promise.resolve();
    },
    delete: (id) => {
      map.delete(id);
      return Promise.resolve();
    },
  };
}

describe('ReadOnlyShareBanner', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, '', '/planer/#plan=z.test&view=ro');
    usePlannerStore.setState({
      readOnlyShare: false,
      readOnlySharePlan: null,
      readOnlyShareBackup: null,
      viewMode: 'electric',
      season: 'summer',
      nodes: OWN_NODES,
      edges: [],
      waterNodes: [],
      waterEdges: [],
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
    });
  });

  it('bleibt verborgen außerhalb des schreibgeschützten Modus und stellt bei „Zurück zu meinem Plan“ den lokalen Plan unverändert wieder her', () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const { rerender } = render(<ReadOnlyShareBanner />);
    expect(screen.queryByTestId('readonly-share-banner')).toBeNull();

    setItemSpy.mockClear();
    act(() => {
      usePlannerStore.getState().enterReadOnlyShare(SHARED_PLAN);
    });
    rerender(<ReadOnlyShareBanner />);

    expect(screen.getByTestId('readonly-share-banner')).toHaveTextContent(
      'Schreibgeschützte Ansicht — Dein eigener Plan bleibt unverändert.'
    );
    expect(usePlannerStore.getState().nodes[0]?.id).toBe('shared-bat');
    // Kein Schreibvorgang auf PLANNER_STORAGE_KEY im schreibgeschützten Modus
    expect(setItemSpy.mock.calls.filter(([key]) => key === PLANNER_STORAGE_KEY)).toHaveLength(0);

    // Mutationen werden im Store blockiert
    act(() => {
      usePlannerStore.getState().updateNodeData('shared-bat', { label: 'Geändert' });
    });
    expect(usePlannerStore.getState().nodes[0]?.data.label).toBe('Forum-Plan');

    fireEvent.click(screen.getByTestId('readonly-back-to-own'));

    expect(usePlannerStore.getState().readOnlyShare).toBe(false);
    expect(usePlannerStore.getState().nodes[0]?.id).toBe('own-bat');
    expect(window.location.hash).toBe('');
    setItemSpy.mockRestore();
  });

  it('„Als Kopie bearbeiten“ legt den geteilten Plan im IndexedDB-Modus als neues Projekt an, ohne das eigene Projekt zu überschreiben', async () => {
    const snapshotStore = createMemorySnapshotStore();
    configureProjectLibraryForTests({ snapshotStore, manifestStorage: window.localStorage });
    await useProjectLibraryStore.getState().initialize();
    const ownProjectId = useProjectLibraryStore.getState().activeProjectId!;

    act(() => {
      usePlannerStore.getState().enterReadOnlyShare(SHARED_PLAN);
    });

    render(<ReadOnlyShareBanner />);
    fireEvent.click(screen.getByTestId('readonly-edit-as-copy'));

    await waitFor(() => expect(usePlannerStore.getState().readOnlyShare).toBe(false));
    const lib = useProjectLibraryStore.getState();
    expect(lib.projects).toHaveLength(2);
    expect(lib.activeProjectId).not.toBe(ownProjectId);
    expect(usePlannerStore.getState().nodes[0]?.id).toBe('shared-bat');
    expect(window.location.hash).toBe('');

    // Eigenes Projekt in IndexedDB bleibt unversehrt
    const savedOwn = await snapshotStore.get(ownProjectId);
    expect(savedOwn?.nodes[0]?.id).toBe('own-bat');
  });

  it('„Als Kopie bearbeiten“ erstellt im Fallback-Modus eine rückgängig machbare bearbeitbare Kopie', async () => {
    configureProjectLibraryForTests({
      snapshotStore: {
        isAvailable: () => false,
        openCheck: () => Promise.resolve(),
        get: () => Promise.resolve(null),
        put: () => Promise.resolve(),
        delete: () => Promise.resolve(),
      },
      manifestStorage: window.localStorage,
    });
    await useProjectLibraryStore.getState().initialize();
    expect(useProjectLibraryStore.getState().storageMode).toBe('fallback');

    act(() => {
      usePlannerStore.getState().enterReadOnlyShare(SHARED_PLAN);
    });

    render(<ReadOnlyShareBanner />);
    fireEvent.click(screen.getByTestId('readonly-edit-as-copy'));

    await waitFor(() => expect(usePlannerStore.getState().readOnlyShare).toBe(false));
    expect(usePlannerStore.getState().nodes[0]?.id).toBe('shared-bat');
    expect(usePlannerStore.getState().canUndo).toBe(true);

    // Undo bringt den eigenen Plan zurück
    act(() => {
      usePlannerStore.getState().undo();
    });
    expect(usePlannerStore.getState().nodes[0]?.id).toBe('own-bat');
  });
});
