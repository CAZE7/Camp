import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { PLANNER_SHORTCUTS, usePlannerActions, type PlannerMenuGroup } from './usePlannerActions';
import { PLANNER_DISABLED_COPY } from '../../../store/plannerCapabilities';
import { CLOSE_CANVAS_SEARCH_EVENT, OPEN_CANVAS_SEARCH_EVENT } from '../utils/canvasSearch';
import { usePlannerStore } from '../../../store/usePlannerStore';
import {
  configureProjectLibraryForTests,
  useProjectLibraryStore,
} from '../../../store/useProjectLibraryStore';
import {
  sanitizePlannerProjectContent,
  serializePlannerProject,
  type PlannerProjectContent,
} from '../../../store/projectFile';
import type { ProjectSnapshotStore } from '../../../store/projectLibraryDb';
import { CUSTOM_PRESETS_STORAGE_KEY, type MinimalStorage } from '../../../lib/storageKeys';
import { sanitizeCustomPresetList, type CustomHardwarePreset } from '../../../lib/domain/customPresets';
import {
  addCustomPresetToLibrary,
  resetCustomPresetsCacheForTests,
  useCustomPresets,
} from '../../sidebar/useCustomPresets';
import {
  clearCableRoutes,
  publishCableRouteFinalValidation,
  publishCableRouteGeneration,
} from '../../edges/utils/cableRouteStore';
import { validateFinalRouting } from '../../../lib/routing/finalValidation';

const requestConfirm = vi.fn((_message: string): Promise<boolean> => Promise.resolve(false));
const requestProjectImportChoice = vi.fn((): Promise<'new' | 'replace' | 'cancel'> => Promise.resolve('new'));
const pickTextFile = vi.fn((): Promise<{ name: string; text: string } | null> => Promise.resolve(null));
const exportPlanImageMock = vi.fn(
  (_format?: 'png' | 'svg' | 'pinterest'): Promise<{ type: 'success' | 'error' | 'info'; message: string }> =>
    Promise.resolve({ type: 'success', message: 'ok' })
);

vi.mock('../utils/exportPlanImage', () => ({
  exportPlanImage: (format?: 'png' | 'svg' | 'pinterest') => exportPlanImageMock(format),
}));

vi.mock('../../ui/ConfirmDialog', () => ({
  requestConfirm: (message: string) => requestConfirm(message),
}));

vi.mock('../../ui/projectImportEvents', () => ({
  requestProjectImportChoice: () => requestProjectImportChoice(),
}));

vi.mock('../utils/fileIO', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/fileIO')>();
  return {
    ...actual,
    pickTextFile: () => pickTextFile(),
  };
});

describe('usePlannerActions — Automatisch verbinden (B-11)', () => {
  beforeEach(() => {
    usePlannerStore.getState().clearPlan();
    usePlannerStore.setState({ viewMode: 'electric' });
  });

  it('runs the electric auto-wire only in the electric view', () => {
    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    usePlannerStore.setState({ viewMode: 'water' });
    act(() => result.current.runAutoWire());

    expect(onFeedback).toHaveBeenCalledTimes(1);
    const feedback = onFeedback.mock.calls[0]?.[0] as { type: string; message: string } | null | undefined;
    expect(feedback?.type).toBe('info');
    expect(feedback?.message).toContain('Wasserplan');
    // Im Wasser-Tab darf kein elektrischer Vorschlag entstehen (weder Vorschau noch Lauf).
    expect(usePlannerStore.getState().autoWirePreview).toBeFalsy();
  });

  it('H5: sharePlan öffnet den Teilen-Dialog, ohne #plan= in die eigene Adresszeile zu schreiben', async () => {
    const onFeedback = vi.fn();
    const onShowShare = vi.fn();
    window.addEventListener('show-share-modal', onShowShare);
    window.history.replaceState(null, '', '/planer/');
    usePlannerStore.getState().applyTemplate('kastenwagen');

    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    await act(async () => {
      await result.current.sharePlan();
    });

    window.removeEventListener('show-share-modal', onShowShare);
    expect(onShowShare).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toBe('');
  });
});

/**
 * Regressionstest Audit 2026-11-02: „Vorlage laden" war die einzige Stelle,
 * die noch das native `window.confirm()` benutzte. Auf dem Handy ist das ein
 * Systemfenster ohne das Design der Anwendung, außerhalb der Fokusfalle und
 * ohne die Rückfrage-Texte, die jede andere Überschreibung hier zeigt.
 */
describe('usePlannerActions — Vorlage laden ohne nativen Dialog', () => {
  beforeEach(() => {
    usePlannerStore.getState().clearPlan();
    usePlannerStore.setState({ viewMode: 'electric' });
    vi.clearAllMocks();
    requestConfirm.mockResolvedValue(false);
  });

  /**
   * Ein vorgeladenes Starter-Setup zählt nicht als eigener Plan — erst eine
   * eigene Änderung löst die Rückfrage aus.
   */
  const ownPlan = () => {
    usePlannerStore.getState().applyTemplate('kastenwagen');
    usePlannerStore.setState((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === 'battery-1' ? { ...node, data: { ...node.data, capacity: 300 } } : node
      ),
    }));
  };

  it('fragt in der App nach, bevor ein eigener Plan ersetzt wird', async () => {
    ownPlan();
    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    const nativeConfirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    act(() => {
      result.current.loadTemplate('autark');
    });

    await waitFor(() => expect(requestConfirm).toHaveBeenCalledTimes(1));
    expect(nativeConfirm).not.toHaveBeenCalled();
    nativeConfirm.mockRestore();
  });

  it('lässt den Plan unverändert, wenn die Rückfrage verneint wird', async () => {
    ownPlan();
    const before = usePlannerStore.getState().nodes.length;
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: () => {} })
    );

    act(() => {
      result.current.loadTemplate('autark');
    });

    await waitFor(() => expect(requestConfirm).toHaveBeenCalledTimes(1));
    expect(usePlannerStore.getState().nodes.length).toBe(before);
  });

  it('wendet die Vorlage an, wenn die Rückfrage bestätigt wird', async () => {
    ownPlan();
    requestConfirm.mockResolvedValueOnce(true);
    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    act(() => {
      result.current.loadTemplate('autark');
    });

    await waitFor(() =>
      expect(onFeedback).toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }))
    );
  });

  it('verweigert Vorlage laden im Wasserplan und verändert den versteckten Elektrikplan nicht', async () => {
    ownPlan();
    const beforeNodes = usePlannerStore.getState().nodes;
    const beforeEdges = usePlannerStore.getState().edges;
    usePlannerStore.setState({ viewMode: 'water' });

    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    act(() => {
      result.current.loadTemplate('autark');
    });

    await waitFor(() => expect(onFeedback).toHaveBeenCalledTimes(1));
    const feedback = onFeedback.mock.calls[0]?.[0] as { type: string; message: string } | null | undefined;
    expect(feedback?.type).toBe('info');
    expect(feedback?.message).toContain('Elektrikplan');
    expect(requestConfirm).not.toHaveBeenCalled();
    expect(usePlannerStore.getState().nodes).toBe(beforeNodes);
    expect(usePlannerStore.getState().edges).toBe(beforeEdges);
    expect(usePlannerStore.getState().viewMode).toBe('water');
  });

  it('blendet elektrische Menü- und Überlaufgruppen im Wasserplan aus und sperrt Kabelwege optimieren', () => {
    usePlannerStore.setState({ viewMode: 'water' });
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: () => {} })
    );

    const groupLabels = (groups: PlannerMenuGroup[]) => groups.map((g) => g.label).filter(Boolean);
    expect(groupLabels(result.current.menus.ansicht)).not.toContain('Bauteilkarten');
    expect(groupLabels(result.current.menus.werkzeuge)).not.toContain('Struktur');
    expect(groupLabels(result.current.menus.planung)).not.toContain('Vorlage laden');
    expect(groupLabels(result.current.menus.planung)).not.toContain('Jahreszeit');
    expect(groupLabels(result.current.overflow)).not.toContain('Jahreszeit');

    const overflowLabels = result.current.overflow.flatMap((g) => g.items.map((i) => i.label));
    expect(overflowLabels).not.toContain('Messwerte ausblenden');
    expect(overflowLabels).not.toContain('Messwerte einblenden');

    const optimizeItem = result.current.menus.werkzeuge
      .flatMap((g) => g.items)
      .find((item) => item.testId === 'action-optimize-routing');
    expect(optimizeItem?.disabled).toBe(true);
    expect(result.current.optimizeRoutingDisabled).toBe(true);
    usePlannerStore.setState({ viewMode: 'electric' });
  });
});

describe('usePlannerActions — Projekt öffnen (.json) mit Projektbibliothek', () => {
  function setupLibrary() {
    const manifestMap = new Map<string, string>();
    const manifestStorage: MinimalStorage = {
      getItem: (k) => manifestMap.get(k) ?? null,
      setItem: (k, v) => {
        manifestMap.set(k, v);
      },
      removeItem: (k) => {
        manifestMap.delete(k);
      },
    };
    const records = new Map<string, PlannerProjectContent>();
    const snapshotStore: ProjectSnapshotStore = {
      isAvailable: () => true,
      openCheck: () => Promise.resolve(),
      get: (id) => {
        const found = records.get(id);
        return Promise.resolve(found ? sanitizePlannerProjectContent(found) : null);
      },
      put: (id, content) => {
        records.set(id, sanitizePlannerProjectContent(content));
        return Promise.resolve();
      },
      delete: (id) => {
        records.delete(id);
        return Promise.resolve();
      },
    };
    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    usePlannerStore.getState().clearPlan();
    setupLibrary();
    await useProjectLibraryStore.getState().initialize();
  });

  const sampleJson = () =>
    serializePlannerProject({
      viewMode: 'electric',
      season: 'winter',
      nodes: [
        {
          id: 'imported-bat',
          type: 'battery',
          position: { x: 80, y: 80 },
          data: { label: 'Forum-Batterie', capacity: 300, voltage: 24 },
        },
      ],
      edges: [],
      waterNodes: [],
      waterEdges: [],
    });

  it('speichert einen .json-Import als neues Bibliotheksprojekt ohne den bisherigen Plan zu überschreiben', async () => {
    const firstId = useProjectLibraryStore.getState().activeProjectId!;
    usePlannerStore.getState().applyTemplate('kastenwagen');
    const originalCount = usePlannerStore.getState().nodes.length;

    pickTextFile.mockResolvedValueOnce({ name: 'forum-24v.json', text: sampleJson() });
    requestProjectImportChoice.mockResolvedValueOnce('new');

    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    await act(async () => {
      await result.current.openProject();
    });

    expect(useProjectLibraryStore.getState().projects).toHaveLength(2);
    expect(usePlannerStore.getState().nodes.map((n) => n.id)).toEqual(['imported-bat']);
    expect(onFeedback).toHaveBeenCalledTimes(1);
    const feedback = onFeedback.mock.calls[0]?.[0] as { type: string; message: string } | undefined;
    expect(feedback?.type).toBe('success');
    expect(feedback?.message).toContain('als neues Projekt importiert');

    // Ursprünglicher Plan ist unverändert in der Bibliothek erhalten
    expect(await useProjectLibraryStore.getState().switchProject(firstId)).toBe(true);
    expect(usePlannerStore.getState().nodes).toHaveLength(originalCount);
  });

  it('ersetzt den aktuellen Plan, wenn der Nutzer im Importdialog „replace“ wählt', async () => {
    usePlannerStore.getState().applyTemplate('kastenwagen');
    pickTextFile.mockResolvedValueOnce({ name: 'ersatz.json', text: sampleJson() });
    requestProjectImportChoice.mockResolvedValueOnce('replace');

    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    await act(async () => {
      await result.current.openProject();
    });

    expect(useProjectLibraryStore.getState().projects).toHaveLength(1);
    expect(usePlannerStore.getState().nodes.map((n) => n.id)).toEqual(['imported-bat']);
  });

  it('öffnet eine .json-Datei direkt ohne Auswahldialog, wenn der aktuelle Plan leer ist', async () => {
    expect(usePlannerStore.getState().nodes).toHaveLength(0);
    pickTextFile.mockResolvedValueOnce({ name: 'plan.json', text: sampleJson() });

    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    await act(async () => {
      await result.current.openProject();
    });

    expect(requestProjectImportChoice).not.toHaveBeenCalled();
    expect(useProjectLibraryStore.getState().projects).toHaveLength(1);
    expect(usePlannerStore.getState().nodes.map((n) => n.id)).toEqual(['imported-bat']);
    expect(onFeedback).toHaveBeenCalledTimes(1);
    const feedback = onFeedback.mock.calls[0]?.[0] as { type: string; message: string } | undefined;
    expect(feedback?.type).toBe('success');
    expect(feedback?.message).toContain('Projekt „plan.json“ geöffnet');
  });
});

describe('usePlannerActions — Projekt öffnen mit Custom-Presets (Commit & Store-Sync)', () => {
  function setupLibrary(options?: { indexedDbAvailable?: boolean }) {
    const indexedDbAvailable = options?.indexedDbAvailable ?? true;
    const manifestMap = new Map<string, string>();
    const manifestStorage: MinimalStorage = {
      getItem: (k) => manifestMap.get(k) ?? null,
      setItem: (k, v) => {
        manifestMap.set(k, v);
      },
      removeItem: (k) => {
        manifestMap.delete(k);
      },
    };
    const records = new Map<string, PlannerProjectContent>();
    const snapshotStore: ProjectSnapshotStore = {
      isAvailable: () => indexedDbAvailable,
      openCheck: () =>
        indexedDbAvailable ? Promise.resolve() : Promise.reject(new Error('IndexedDB unavailable')),
      get: (id) => {
        const found = records.get(id);
        return Promise.resolve(found ? sanitizePlannerProjectContent(found) : null);
      },
      put: (id, content) => {
        records.set(id, sanitizePlannerProjectContent(content));
        return Promise.resolve();
      },
      delete: (id) => {
        records.delete(id);
        return Promise.resolve();
      },
    };
    configureProjectLibraryForTests({ snapshotStore, manifestStorage });
  }

  function makeCustomPreset(id: string, label: string, model = 'LF280K'): CustomHardwarePreset {
    const { presets } = sanitizeCustomPresetList([
      {
        id,
        type: 'battery',
        label,
        manufacturer: 'EVE',
        model,
        data: { capacity: 280, nominalVoltage: 12.8 },
      },
    ]);
    const preset = presets[0];
    if (!preset) {
      throw new Error('Test custom preset fixture failed validation');
    }
    return preset;
  }

  function projectJsonWithCustomPresets(customPresets: CustomHardwarePreset[]): string {
    return serializePlannerProject({
      viewMode: 'electric',
      season: 'winter',
      nodes: [
        {
          id: 'imported-bat',
          type: 'battery',
          position: { x: 80, y: 80 },
          data: {
            label: 'Forum-Batterie',
            capacity: 280,
            voltage: 12,
            presetId: customPresets[0]?.id,
          },
        },
      ],
      edges: [],
      waterNodes: [],
      waterEdges: [],
      customPresets,
    });
  }

  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
    resetCustomPresetsCacheForTests();
    usePlannerStore.getState().exitReadOnlyShare();
    usePlannerStore.getState().clearPlan();
    setupLibrary({ indexedDbAvailable: true });
    await useProjectLibraryStore.getState().initialize();
  });

  it('aktualisiert aktive useCustomPresets-Subscriber nach bestätigtem Import als neues Projekt', async () => {
    usePlannerStore.getState().applyTemplate('kastenwagen');
    const importedPreset = makeCustomPreset('shared-bat-new', 'Geteilte 280Ah Batterie');
    pickTextFile.mockResolvedValueOnce({
      name: 'shared-new.json',
      text: projectJsonWithCustomPresets([importedPreset]),
    });
    requestProjectImportChoice.mockResolvedValueOnce('new');

    const { result: presetsHook } = renderHook(() => useCustomPresets());
    expect(presetsHook.current.presets).toEqual([]);

    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    await act(async () => {
      await result.current.openProject();
    });

    expect(presetsHook.current.presets.map((p) => p.id)).toEqual(['shared-bat-new']);
    expect(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY)).toContain('shared-bat-new');
  });

  it('aktualisiert aktive Subscriber bei „replace“ und behält lokale Presets mit gleicher ID unverändert', async () => {
    usePlannerStore.getState().applyTemplate('kastenwagen');
    const localPreset = addCustomPresetToLibrary({
      type: 'battery',
      label: 'Meine bearbeitete Batterie',
      manufacturer: 'Eigenbau',
      model: 'Local-Edit',
      data: { capacity: 310, nominalVoltage: 12.8 },
    });
    const conflictingPreset = makeCustomPreset(localPreset.id, 'Fremde Batterie', 'Remote-Overwrite');
    const newPreset = makeCustomPreset('shared-bat-replace', 'Neue Replace-Batterie');

    pickTextFile.mockResolvedValueOnce({
      name: 'shared-replace.json',
      text: projectJsonWithCustomPresets([conflictingPreset, newPreset]),
    });
    requestProjectImportChoice.mockResolvedValueOnce('replace');

    const { result: presetsHook } = renderHook(() => useCustomPresets());
    expect(presetsHook.current.presets).toHaveLength(1);

    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    await act(async () => {
      await result.current.openProject();
    });

    expect(presetsHook.current.presets).toHaveLength(2);
    expect(presetsHook.current.presets.find((p) => p.id === localPreset.id)?.label).toBe(
      'Meine bearbeitete Batterie'
    );
    expect(presetsHook.current.presets.find((p) => p.id === localPreset.id)?.model).toBe('Local-Edit');
    expect(presetsHook.current.presets.find((p) => p.id === 'shared-bat-replace')?.label).toBe(
      'Neue Replace-Batterie'
    );
  });

  it('schreibt nichts in CUSTOM_PRESETS_STORAGE_KEY, wenn der Importdialog abgebrochen wird', async () => {
    usePlannerStore.getState().applyTemplate('kastenwagen');
    const importedPreset = makeCustomPreset('cancelled-preset', 'Abgebrochenes Modell');
    pickTextFile.mockResolvedValueOnce({
      name: 'cancelled.json',
      text: projectJsonWithCustomPresets([importedPreset]),
    });
    requestProjectImportChoice.mockResolvedValueOnce('cancel');

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const { result: presetsHook } = renderHook(() => useCustomPresets());
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: () => {} })
    );

    await act(async () => {
      await result.current.openProject();
    });

    const presetWrites = setItemSpy.mock.calls.filter(([key]) => key === CUSTOM_PRESETS_STORAGE_KEY);
    expect(presetWrites).toHaveLength(0);
    expect(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY)).toBeNull();
    expect(presetsHook.current.presets).toEqual([]);
  });

  it('schreibt nichts in CUSTOM_PRESETS_STORAGE_KEY, wenn requestConfirm abgelehnt wird', async () => {
    setupLibrary({ indexedDbAvailable: false });
    await useProjectLibraryStore.getState().initialize();
    usePlannerStore.getState().applyTemplate('kastenwagen');

    const importedPreset = makeCustomPreset('declined-confirm-preset', 'Abgelehntes Modell');
    pickTextFile.mockResolvedValueOnce({
      name: 'declined.json',
      text: projectJsonWithCustomPresets([importedPreset]),
    });
    requestConfirm.mockResolvedValueOnce(false);

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: () => {} })
    );

    await act(async () => {
      await result.current.openProject();
    });

    const presetWrites = setItemSpy.mock.calls.filter(([key]) => key === CUSTOM_PRESETS_STORAGE_KEY);
    expect(presetWrites).toHaveLength(0);
    expect(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY)).toBeNull();
  });

  it('schreibt nichts in CUSTOM_PRESETS_STORAGE_KEY, wenn importProjectAsNew fehlschlägt', async () => {
    usePlannerStore.getState().applyTemplate('kastenwagen');
    const importedPreset = makeCustomPreset('failed-library-preset', 'Fehlgeschlagenes Modell');
    pickTextFile.mockResolvedValueOnce({
      name: 'failed-lib.json',
      text: projectJsonWithCustomPresets([importedPreset]),
    });
    requestProjectImportChoice.mockResolvedValueOnce('new');
    vi.spyOn(useProjectLibraryStore.getState(), 'importProjectAsNew').mockResolvedValueOnce(null);

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    await act(async () => {
      await result.current.openProject();
    });

    const presetWrites = setItemSpy.mock.calls.filter(([key]) => key === CUSTOM_PRESETS_STORAGE_KEY);
    expect(presetWrites).toHaveLength(0);
    expect(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY)).toBeNull();
    expect(onFeedback).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }));
  });

  it('schreibt nichts in CUSTOM_PRESETS_STORAGE_KEY, wenn canMutatePlan vor dem Commit entfällt', async () => {
    usePlannerStore.getState().applyTemplate('kastenwagen');
    const importedPreset = makeCustomPreset('readonly-race-preset', 'ReadOnly-Race-Modell');
    pickTextFile.mockResolvedValueOnce({
      name: 'readonly-race.json',
      text: projectJsonWithCustomPresets([importedPreset]),
    });
    requestProjectImportChoice.mockImplementationOnce(() => {
      usePlannerStore.getState().enterReadOnlyShare({
        viewMode: 'electric',
        season: 'summer',
        nodes: [],
        edges: [],
        waterNodes: [],
        waterEdges: [],
      });
      return Promise.resolve('replace');
    });

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: () => {} })
    );

    await act(async () => {
      await result.current.openProject();
    });

    const presetWrites = setItemSpy.mock.calls.filter(([key]) => key === CUSTOM_PRESETS_STORAGE_KEY);
    expect(presetWrites).toHaveLength(0);
    expect(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY)).toBeNull();
    act(() => {
      usePlannerStore.getState().exitReadOnlyShare();
    });
  });

  it('schreibt nichts in CUSTOM_PRESETS_STORAGE_KEY, wenn importProject false zurückgibt', async () => {
    usePlannerStore.getState().applyTemplate('kastenwagen');
    const importedPreset = makeCustomPreset('rejected-import-preset', 'Abgelehnter Plan');
    pickTextFile.mockResolvedValueOnce({
      name: 'rejected-import.json',
      text: projectJsonWithCustomPresets([importedPreset]),
    });
    requestProjectImportChoice.mockResolvedValueOnce('replace');
    vi.spyOn(usePlannerStore.getState(), 'importProject').mockReturnValueOnce(false);

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    await act(async () => {
      await result.current.openProject();
    });

    const presetWrites = setItemSpy.mock.calls.filter(([key]) => key === CUSTOM_PRESETS_STORAGE_KEY);
    expect(presetWrites).toHaveLength(0);
    expect(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY)).toBeNull();
    expect(onFeedback).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }));
  });
});

describe('usePlannerActions — Klartext für Layout-Hinweise und Fehlermeldungen', () => {
  beforeEach(() => {
    usePlannerStore.getState().clearPlan();
    vi.clearAllMocks();
  });

  it('nennt weder ELK noch Dagre-Fallback im Menü oder bei Layout-Fehlern', async () => {
    const onFeedback = vi.fn();
    const failingLayout = vi.spyOn(usePlannerStore.getState(), 'onLayoutV2').mockResolvedValue({
      applied: false,
      reason: 'error',
    });

    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    const menuGroups = Object.values(result.current.menus) as PlannerMenuGroup[][];
    const allMenuHints = menuGroups
      .flat()
      .flatMap((group) => group.items)
      .map((item) => item.hint ?? '')
      .join(' ');
    expect(allMenuHints).not.toContain('ELK');
    expect(allMenuHints).not.toContain('Dagre-Fallback');

    await act(async () => {
      await result.current.runLayoutV2();
    });

    expect(onFeedback).toHaveBeenCalledTimes(1);
    const feedback = onFeedback.mock.calls[0]?.[0] as { type: string; message: string } | null | undefined;
    expect(feedback?.type).toBe('error');
    expect(feedback?.message).not.toMatch(/ELK|Dagre-Fallback/);
    failingLayout.mockRestore();
  });
});

describe('usePlannerActions — Bearbeiten-Menü und Tastaturkürzel für Duplizieren/Kopieren/Einfügen', () => {
  beforeEach(() => {
    usePlannerStore.getState().clearPlan();
    usePlannerStore.setState({ clipboardNodes: [], clipboardDomain: null });
  });

  it('listet Strg + D, Strg + C, Strg + V und Strg + / in PLANNER_SHORTCUTS', () => {
    const keys = PLANNER_SHORTCUTS.map((entry) => entry.keys);
    expect(keys).toContain('Strg + D');
    expect(keys).toContain('Strg + C');
    expect(keys).toContain('Strg + V');
    expect(keys).toContain('Strg + /');
    expect(keys).not.toContain('?');
  });

  it('zeigt im Hilfe-Menü Strg + / als Tastaturkürzel-Hinweis', () => {
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: () => {} })
    );
    const shortcutsItem = result.current.menus.hilfe
      .flatMap((g) => g.items)
      .find((item) => item.testId === 'action-shortcuts');
    expect(shortcutsItem?.hint).toBe('Strg + /');
  });

  it('steuert Aktivierung und Ausführung von Duplizieren, Kopieren und Einfügen im Bearbeiten-Menü', () => {
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: () => {} })
    );

    const findItem = (label: string) =>
      result.current.menus.bearbeiten.flatMap((g) => g.items).find((item) => item.label === label);

    expect(findItem('Duplizieren')?.hint).toBe('Strg + D');
    expect(findItem('Kopieren')?.hint).toBe('Strg + C');
    expect(findItem('Einfügen')?.hint).toBe('Strg + V');
    expect(findItem('Duplizieren')?.disabled).toBe(true);
    expect(findItem('Kopieren')?.disabled).toBe(true);
    expect(findItem('Einfügen')?.disabled).toBe(true);

    act(() => {
      usePlannerStore.getState().addNode('battery', 'Batterie', { x: 64, y: 64 });
      const created = usePlannerStore.getState().nodes[0]!;
      usePlannerStore.setState({ selectedNodes: [created] });
    });

    expect(findItem('Duplizieren')?.disabled).toBe(false);
    expect(findItem('Kopieren')?.disabled).toBe(false);
    expect(findItem('Einfügen')?.disabled).toBe(true);

    act(() => {
      findItem('Kopieren')?.run();
    });
    expect(findItem('Einfügen')?.disabled).toBe(false);

    act(() => {
      findItem('Einfügen')?.run();
    });
    expect(usePlannerStore.getState().nodes).toHaveLength(2);

    act(() => {
      findItem('Duplizieren')?.run();
    });
    expect(usePlannerStore.getState().nodes).toHaveLength(3);
  });

  it('sendet bei Bearbeiten-Befehlen dieselben höflichen Statusmeldungen wie Tastaturkürzel und schweigt bei No-Ops', () => {
    const onFeedback = vi.fn();
    usePlannerStore.setState({
      readOnlyShare: false,
      viewMode: 'electric',
      nodes: [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Batterie' },
        },
      ],
      selectedNodes: [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Batterie' },
        },
      ],
      clipboardNodes: [],
      clipboardDomain: null,
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      plannerMessage: null,
    });

    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    const findItem = (label: string) =>
      result.current.menus.bearbeiten.flatMap((group) => group.items).find((item) => item.label === label);

    // No-op: leere Historie erzeugt keine Falschmeldung
    act(() => {
      findItem('Rückgängig')?.run();
      findItem('Wiederholen')?.run();
    });
    expect(onFeedback).not.toHaveBeenCalled();

    act(() => {
      findItem('Kopieren')?.run();
    });
    expect(onFeedback).toHaveBeenLastCalledWith({ type: 'info', message: '1 Bauteil kopiert.' });

    act(() => {
      findItem('Einfügen')?.run();
    });
    expect(onFeedback).toHaveBeenLastCalledWith({ type: 'info', message: '1 Bauteil eingefügt.' });

    act(() => {
      findItem('Duplizieren')?.run();
    });
    expect(onFeedback).toHaveBeenLastCalledWith({ type: 'info', message: '1 Bauteil dupliziert.' });

    act(() => {
      findItem('Rückgängig')?.run();
    });
    expect(onFeedback).toHaveBeenLastCalledWith({
      type: 'info',
      message: 'Letzte Änderung rückgängig gemacht.',
    });

    act(() => {
      findItem('Wiederholen')?.run();
    });
    expect(onFeedback).toHaveBeenLastCalledWith({ type: 'info', message: 'Änderung wiederholt.' });
  });

  it('deaktiviert Auswahl löschen ohne Auswahl und nutzt dieselbe Rückfrage wie Entf', async () => {
    vi.clearAllMocks();
    requestConfirm.mockResolvedValue(false);

    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: () => {} })
    );

    const findDeleteItem = () =>
      result.current.menus.bearbeiten
        .flatMap((group) => group.items)
        .find((item) => item.label === 'Auswahl löschen');

    // Ohne Auswahl deaktiviert
    expect(findDeleteItem()?.disabled).toBe(true);

    // Mit ausgewählter Leitung aktiviert
    const edge = {
      id: 'edge-1',
      source: 'bat-1',
      target: 'load-1',
      data: { length: 2 },
    };
    act(() => {
      usePlannerStore.setState({
        nodes: [
          { id: 'bat-1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
          { id: 'load-1', type: 'consumer', position: { x: 200, y: 0 }, data: { label: 'Lampe' } },
        ],
        edges: [edge],
        selectedNodes: [],
        selectedEdges: [edge],
      });
    });

    expect(findDeleteItem()?.disabled).toBe(false);

    // Abgebrochene Rückfrage lässt die Auswahl unverändert
    act(() => {
      findDeleteItem()?.run();
    });
    await waitFor(() => expect(requestConfirm).toHaveBeenCalledTimes(1));
    expect(requestConfirm).toHaveBeenLastCalledWith(
      '1 ausgewähltes Element wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.'
    );
    expect(usePlannerStore.getState().edges).toHaveLength(1);

    // Mehrfachauswahl nennt die Gesamtanzahl und löscht erst nach Bestätigung
    act(() => {
      const state = usePlannerStore.getState();
      usePlannerStore.setState({
        selectedNodes: [state.nodes[0]!],
        selectedEdges: [edge],
      });
    });

    requestConfirm.mockResolvedValueOnce(true);
    act(() => {
      findDeleteItem()?.run();
    });
    await waitFor(() => expect(requestConfirm).toHaveBeenCalledTimes(2));
    expect(requestConfirm).toHaveBeenLastCalledWith(
      '2 ausgewählte Elemente wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.'
    );
    await waitFor(() => expect(usePlannerStore.getState().nodes).toHaveLength(1));
    expect(usePlannerStore.getState().edges).toHaveLength(0);
    expect(findDeleteItem()?.disabled).toBe(true);
  });
});

describe('usePlannerActions — Datei-Menü SVG-Export', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePlannerStore.getState().clearPlan();
  });

  it('enthält action-export-svg direkt nach action-export-image und ruft exportPlanImage("svg") auf', async () => {
    const onFeedback = vi.fn();
    exportPlanImageMock.mockResolvedValueOnce({
      type: 'success',
      message: 'Vektorgrafik (SVG) exportiert.',
    });

    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    const dateiItems = result.current.menus.datei[0]?.items ?? [];
    expect(dateiItems[1]?.testId).toBe('action-export-image');
    const svgItem = dateiItems[2];
    expect(svgItem?.testId).toBe('action-export-svg');
    expect(svgItem?.label).toBe('Plan als Vektorgrafik exportieren (SVG)');

    act(() => {
      svgItem?.run();
    });

    await waitFor(() => expect(exportPlanImageMock).toHaveBeenCalledWith('svg'));
    await waitFor(() =>
      expect(onFeedback).toHaveBeenCalledWith({
        type: 'success',
        message: 'Vektorgrafik (SVG) exportiert.',
      })
    );
  });

  it('enthält action-export-pinterest nach action-export-svg, ruft exportPlanImage("pinterest") auf und sperrt bei leerem Plan / Stromkreise-Ansicht', async () => {
    const onFeedback = vi.fn();
    exportPlanImageMock.mockResolvedValueOnce({
      type: 'success',
      message: 'Pinterest-Pin exportiert.',
    });

    const { result, rerender } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    const dateiItems = result.current.menus.datei[0]?.items ?? [];
    const pinItem = dateiItems[3];
    expect(pinItem?.testId).toBe('action-export-pinterest');
    expect(pinItem?.label).toBe('Pinterest-Pin exportieren (2:3, 1000 × 1500)');
    expect(pinItem?.disabled).toBe(true);

    act(() => {
      usePlannerStore.getState().applyTemplate('kastenwagen');
    });
    rerender();

    const enabledPinItem = result.current.menus.datei[0]?.items[3];
    expect(enabledPinItem?.disabled).toBe(false);

    act(() => {
      enabledPinItem?.run();
    });

    await waitFor(() => expect(exportPlanImageMock).toHaveBeenCalledWith('pinterest'));
    await waitFor(() =>
      expect(onFeedback).toHaveBeenCalledWith({
        type: 'success',
        message: 'Pinterest-Pin exportiert.',
      })
    );

    act(() => {
      usePlannerStore.setState({ viewMode: 'electric', planView: 'circuits' });
    });
    rerender();

    const circuitsPinItem = result.current.menus.datei[0]?.items[3];
    expect(circuitsPinItem?.disabled).toBe(true);
    expect(circuitsPinItem?.hint).toBe('Nur im Schaltplan');

    exportPlanImageMock.mockClear();
    onFeedback.mockClear();
    await act(async () => {
      await result.current.exportPinterest();
    });
    expect(exportPlanImageMock).not.toHaveBeenCalled();
    expect(onFeedback).toHaveBeenCalledWith(expect.objectContaining({ type: 'info' }));

    act(() => {
      usePlannerStore.setState({ planView: 'detail' });
    });
  });
});

describe('usePlannerActions — Schreibgeschützte Ansicht (readOnlyShare)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePlannerStore.getState().exitReadOnlyShare();
    usePlannerStore.getState().clearPlan();
  });

  it('unterdrückt irreführende Leerplan-, Sperr- oder Reset-Meldungen bei programmatischen Aufrufen in readOnlyShare', async () => {
    const onFeedback = vi.fn();
    usePlannerStore.getState().enterReadOnlyShare({
      viewMode: 'electric',
      season: 'summer',
      nodes: [
        {
          id: 'shared-bat',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Geteilte Batterie' },
        },
      ],
      edges: [],
      waterNodes: [],
      waterEdges: [],
    });

    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    const layoutOutcome = await usePlannerStore.getState().onLayoutV2();
    expect(layoutOutcome).toEqual({ applied: false, reason: 'read-only' });
    usePlannerStore.getState().clearPlan();
    expect(usePlannerStore.getState().nodes.map((n) => n.id)).toEqual(['shared-bat']);

    await act(async () => {
      await result.current.runLayoutV2();
      result.current.runAutoWire();
      result.current.loadTemplate('kastenwagen');
      await result.current.openProject();
    });

    expect(onFeedback).not.toHaveBeenCalled();
    expect(requestConfirm).not.toHaveBeenCalled();
    expect(pickTextFile).not.toHaveBeenCalled();
    expect(usePlannerStore.getState().nodes.map((n) => n.id)).toEqual(['shared-bat']);

    const paletteItem = result.current.menus.ansicht
      .flatMap((group) => group.items)
      .find((item) => item.label === 'Komponentenpalette');
    expect(paletteItem?.disabled).toBe(true);

    expect(result.current.capabilities).toEqual({
      isReadOnly: true,
      canMutatePlan: false,
      canSwitchProject: false,
      canSaveLocally: false,
      canApplySizingHandoff: false,
      canOpenOnboarding: false,
      canResetPlan: false,
      canEditGraphElements: false,
      canEditDetailTopology: false,
      canRunAutoFix: false,
      canRunAutoLayout: false,
      canUseComponentPalette: false,
      canToggleBackboneGrouping: false,
    });

    const saveConfirmItem = result.current.menus.bearbeiten
      .flatMap((group) => group.items)
      .find((item) => item.label === 'Speichern bestätigen');
    expect(saveConfirmItem?.disabled).toBe(true);

    const helpOnboardingItem = result.current.menus.hilfe
      .flatMap((group) => group.items)
      .find((item) => item.label === 'Einführung erneut öffnen');
    expect(helpOnboardingItem?.disabled).toBe(true);

    const overflowItems = result.current.overflow.flatMap((group) => group.items);
    const overflowOnboardingItem = overflowItems.find((item) => item.label === 'Einführung erneut öffnen');
    const overflowResetItem = overflowItems.find((item) => item.testId === 'action-reset');
    expect(overflowOnboardingItem?.disabled).toBe(true);
    expect(overflowResetItem?.disabled).toBe(true);

    const onSaveEvent = vi.fn();
    window.addEventListener('planner-save', onSaveEvent);
    try {
      act(() => {
        saveConfirmItem?.run();
      });
      expect(onSaveEvent).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('planner-save', onSaveEvent);
    }

    usePlannerStore.getState().exitReadOnlyShare();
  });
});

describe('usePlannerActions — Routing-Befunde, Export-Sperre und Tastaturkürzel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearCableRoutes();
    usePlannerStore.getState().clearPlan();
    usePlannerStore.setState({ viewMode: 'electric' });
  });

  it('listet Strg + Shift + Z und Backspace in PLANNER_SHORTCUTS', () => {
    const keys = PLANNER_SHORTCUTS.map((entry) => entry.keys);
    expect(keys.some((k) => k.includes('Strg + Shift + Z'))).toBe(true);
    expect(keys.some((k) => k.includes('Backspace'))).toBe(true);
  });

  it('runCheck öffnet WarningCenter bei aktiven Routing-Befunden im Elektrikplan, ignoriert sie aber im Wasserplan', () => {
    const report = validateFinalRouting(
      [
        {
          id: 'e1',
          source: 'a',
          target: 'b',
          waypoints: [
            { x: 0, y: 70 },
            { x: 300, y: 70 },
          ],
        },
      ],
      [
        { id: 'a', x: 0, y: 0, width: 100, height: 100 },
        { id: 'b', x: 200, y: 0, width: 100, height: 100 },
        { id: 'obstacle', x: 140, y: 0, width: 100, height: 100 },
      ]
    );
    publishCableRouteFinalValidation(report);

    const openSpy = vi.fn();
    const onFeedback = vi.fn();
    window.addEventListener('open-warning-center', openSpy);
    try {
      const { result, rerender } = renderHook(() =>
        usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
      );

      act(() => result.current.runCheck());
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(onFeedback).not.toHaveBeenCalled();

      act(() => {
        usePlannerStore.setState({ viewMode: 'water' });
      });
      rerender();

      act(() => result.current.runCheck());
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(onFeedback).toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
    } finally {
      window.removeEventListener('open-warning-center', openSpy);
      clearCableRoutes();
    }
  });

  it('verhindert parallele Exporte und setzt busy auch bei Fehlern im finally zurück', async () => {
    let resolveFirst!: (val: { type: 'success' | 'error' | 'info'; message: string }) => void;
    exportPlanImageMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        })
    );

    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    let firstPromise!: Promise<void>;
    act(() => {
      firstPromise = result.current.exportImage();
    });
    expect(result.current.busy).toBe('export');

    // Zweiter Aufruf während der erste läuft wird blockiert.
    await act(async () => {
      await result.current.exportSvg();
      await result.current.exportPinterest();
    });
    expect(exportPlanImageMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFirst({ type: 'success', message: 'fertig' });
      await firstPromise;
    });
    expect(result.current.busy).toBeNull();
    expect(onFeedback).toHaveBeenCalledWith({ type: 'success', message: 'fertig' });

    // Bei Exception setzt finally busy und den In-Flight-Guard zurück.
    exportPlanImageMock.mockRejectedValueOnce(new Error('boom'));
    await expect(
      act(async () => {
        await result.current.exportImage();
      })
    ).rejects.toThrow('boom');
    expect(result.current.busy).toBeNull();

    // Nach dem Fehler ist der nächste Export wieder möglich.
    exportPlanImageMock.mockResolvedValueOnce({ type: 'success', message: 'ok2' });
    await act(async () => {
      await result.current.exportSvg();
    });
    expect(exportPlanImageMock).toHaveBeenCalledTimes(3);
    expect(result.current.busy).toBeNull();
  });

  it('enthält Teilen & Forum-Export (action-share-plan) und Pinterest-Pin (action-export-pinterest) in der Ausgabe-Gruppe des Überlaufmenüs', () => {
    const onFeedback = vi.fn();
    const { result, rerender } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    const ausgabeGroup = result.current.overflow.find((group) => group.label === 'Ausgabe');
    expect(ausgabeGroup).toBeDefined();
    const itemTestIds = ausgabeGroup?.items.map((item) => item.testId) ?? [];
    const pngIndex = itemTestIds.indexOf('action-export-image');
    const pinIndex = itemTestIds.indexOf('action-export-pinterest');
    const shareIndex = itemTestIds.indexOf('action-share-plan');
    expect(pngIndex).toBeGreaterThanOrEqual(0);
    expect(pinIndex).toBe(pngIndex + 1);
    expect(shareIndex).toBe(pinIndex + 1);

    const desktopPin = result.current.menus.datei[0]?.items[3];
    const overflowPin = ausgabeGroup?.items[pinIndex];
    expect(overflowPin?.label).toBe('Pinterest-Pin exportieren (2:3, 1000 × 1500)');
    expect(overflowPin?.disabled).toBe(desktopPin?.disabled);
    expect(overflowPin?.title).toBe(desktopPin?.title);

    const shareItem = ausgabeGroup?.items[shareIndex];
    expect(shareItem?.label).toBe('Teilen & Forum-Export…');

    act(() => {
      usePlannerStore.getState().applyTemplate('kastenwagen');
      usePlannerStore.setState({ viewMode: 'electric', planView: 'circuits' });
    });
    rerender();

    const circuitsDesktopPin = result.current.menus.datei[0]?.items[3];
    const circuitsOverflowPin = result.current.overflow
      .find((group) => group.label === 'Ausgabe')
      ?.items.find((item) => item.testId === 'action-export-pinterest');
    expect(circuitsOverflowPin?.disabled).toBe(true);
    expect(circuitsOverflowPin?.hint).toBe(circuitsDesktopPin?.hint);
    expect(circuitsOverflowPin?.title).toBe(circuitsDesktopPin?.title);

    act(() => {
      usePlannerStore.setState({ planView: 'detail' });
    });
  });
});

describe('usePlannerActions — Stromkreise-Ansicht (Canvas-Aktionen & Bildexport gesperrt)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePlannerStore.getState().clearPlan();
    usePlannerStore.getState().applyTemplate('kastenwagen');
    usePlannerStore.setState({ viewMode: 'electric', planView: 'circuits', readOnlyShare: false });
  });

  const findItem = (
    groups: PlannerMenuGroup[],
    predicate: (item: PlannerMenuGroup['items'][number]) => boolean
  ) => {
    for (const group of groups) {
      const found = group.items.find(predicate);
      if (found) return found;
    }
    return undefined;
  };

  const DETAIL_ONLY_TOOLTIP = 'Nur im Detailplan verfügbar';
  const SCHEMATIC_ONLY_TOOLTIP = 'Nur im Schaltplan (Detailplan oder Einlinien) verfügbar';

  it('sperrt PNG/SVG-Export mit Hinweis und alle reinen Canvas-Befehle in der Stromkreise-Ansicht', () => {
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: () => {} })
    );

    const pngItem = findItem(result.current.menus.datei, (item) => item.testId === 'action-export-image');
    const svgItem = findItem(result.current.menus.datei, (item) => item.testId === 'action-export-svg');
    expect(pngItem?.disabled).toBe(true);
    expect(pngItem?.hint).toBeTruthy();
    expect(pngItem?.title).toContain('Schaltplan-Ansicht');
    expect(svgItem?.disabled).toBe(true);
    expect(svgItem?.hint).toBeTruthy();
    expect(svgItem?.title).toContain('Schaltplan-Ansicht');

    // Ansicht-Menü: Fit, Bauteilkarten-Detailgrad und Palette gesperrt mit Tooltip, Fokusmodus bleibt aktiv
    const ansichtFit = findItem(result.current.menus.ansicht, (i) => i.label === 'Gesamtübersicht');
    const ansichtWithValues = findItem(result.current.menus.ansicht, (i) => i.label === 'Mit Messwerten');
    const ansichtOverview = findItem(
      result.current.menus.ansicht,
      (i) => i.label === 'Übersichtlich (ohne Werte)'
    );
    const ansichtPalette = findItem(result.current.menus.ansicht, (i) => i.label === 'Komponentenpalette');
    expect(ansichtFit?.disabled).toBe(true);
    expect(ansichtFit?.title).toBe(SCHEMATIC_ONLY_TOOLTIP);
    expect(ansichtWithValues?.disabled).toBe(true);
    expect(ansichtWithValues?.title).toBe(SCHEMATIC_ONLY_TOOLTIP);
    expect(ansichtOverview?.disabled).toBe(true);
    expect(ansichtOverview?.title).toBe(SCHEMATIC_ONLY_TOOLTIP);
    expect(ansichtPalette?.disabled).toBe(true);
    expect(ansichtPalette?.title).toBe(DETAIL_ONLY_TOOLTIP);
    expect(
      findItem(result.current.menus.ansicht, (i) => i.label === 'Vollbild (Fokusmodus)')?.disabled
    ).toBeFalsy();

    // Werkzeuge-Menü & Überlauf: Automatik-, Layout-, Routing- und Struktur-Schalter gesperrt mit Tooltip & Hint
    for (const menuGroups of [result.current.menus.werkzeuge, result.current.overflow]) {
      const autoWire = findItem(menuGroups, (i) => i.testId === 'action-autowire-menu');
      const layoutV2 = findItem(menuGroups, (i) => i.testId === 'action-layout-v2-menu');
      const optimizeRouting = findItem(menuGroups, (i) => i.testId === 'action-optimize-routing');
      const gridLayout = findItem(menuGroups, (i) => i.testId === 'action-layout');

      expect(autoWire?.disabled).toBe(true);
      expect(autoWire?.title).toBe(DETAIL_ONLY_TOOLTIP);
      expect(autoWire?.hint).toBe('Nur im Detailplan');
      expect(layoutV2?.disabled).toBe(true);
      expect(layoutV2?.title).toBe(DETAIL_ONLY_TOOLTIP);
      expect(layoutV2?.hint).toBe('Nur im Detailplan');
      expect(optimizeRouting?.disabled).toBe(true);
      expect(optimizeRouting?.title).toBe(DETAIL_ONLY_TOOLTIP);
      expect(optimizeRouting?.hint).toBe('Nur im Detailplan');
      expect(gridLayout?.disabled).toBe(true);
      expect(gridLayout?.title).toBe(DETAIL_ONLY_TOOLTIP);
      expect(gridLayout?.hint).toBe('Nur im Detailplan');
    }

    const trunkHighlight = findItem(
      result.current.menus.werkzeuge,
      (i) => i.label === 'Hauptstromkreis hervorheben'
    );
    const trunkGroup = findItem(
      result.current.menus.werkzeuge,
      (i) => i.label === 'Hauptstromkreis gruppieren'
    );
    expect(trunkHighlight?.disabled).toBe(true);
    expect(trunkHighlight?.title).toBe(SCHEMATIC_ONLY_TOOLTIP);
    expect(trunkGroup?.disabled).toBe(true);
    expect(trunkGroup?.title).toBe(DETAIL_ONLY_TOOLTIP);
    expect(
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-check')?.disabled
    ).toBeFalsy();

    // Planung-Menü: Bauteil hinzufügen gesperrt mit Detailplan-Tooltip
    const addComponent = findItem(result.current.menus.planung, (i) => i.label === 'Bauteil hinzufügen …');
    expect(addComponent?.disabled).toBe(true);
    expect(addComponent?.title).toBe(DETAIL_ONLY_TOOLTIP);

    // Überlaufmenü: PNG-Export, Fit und Messwerte-Umschalter gesperrt mit Tooltip
    expect(findItem(result.current.overflow, (i) => i.testId === 'action-export-image')?.disabled).toBe(true);
    const overflowFit = findItem(result.current.overflow, (i) => i.testId === 'action-fit-view');
    const overflowValues = findItem(result.current.overflow, (i) => i.label.startsWith('Messwerte '));
    expect(overflowFit?.disabled).toBe(true);
    expect(overflowFit?.title).toBe(SCHEMATIC_ONLY_TOOLTIP);
    expect(overflowValues?.disabled).toBe(true);
    expect(overflowValues?.title).toBe(SCHEMATIC_ONLY_TOOLTIP);
  });

  it('löst bei direktem Aufruf von exportImage/exportSvg in der Stromkreise-Ansicht keinen Planfläche-Fehler aus', async () => {
    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    await act(async () => {
      await result.current.exportImage();
      await result.current.exportSvg();
    });

    expect(exportPlanImageMock).not.toHaveBeenCalled();
    expect(onFeedback).toHaveBeenCalledTimes(2);
    const firstFeedback = onFeedback.mock.calls[0]?.[0] as { type: string; message: string } | undefined;
    const secondFeedback = onFeedback.mock.calls[1]?.[0] as { type: string; message: string } | undefined;
    expect(firstFeedback?.type).toBe('info');
    expect(firstFeedback?.message).toContain('Schaltplan-Ansicht');
    expect(secondFeedback?.type).toBe('info');
    expect(secondFeedback?.message).toContain('Schaltplan-Ansicht');
  });

  it('gibt Bildexport und Canvas-Befehle in Detailplan und Einlinien wieder frei und räumt Tooltips/Hinweise auf', () => {
    act(() => {
      usePlannerStore.setState({ viewMode: 'electric', planView: 'detail', readOnlyShare: false });
    });
    const { result, rerender } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: () => {} })
    );

    expect(findItem(result.current.menus.datei, (i) => i.testId === 'action-export-image')?.disabled).toBe(
      false
    );
    expect(findItem(result.current.menus.datei, (i) => i.testId === 'action-export-svg')?.disabled).toBe(
      false
    );

    // Detailplan: alle 13 gesperrten Tooltips sind entfernt und Aktiv-Hinweise wiederhergestellt
    const detailAlwaysEnabledItems = [
      findItem(result.current.menus.ansicht, (i) => i.label === 'Gesamtübersicht'),
      findItem(result.current.menus.ansicht, (i) => i.label === 'Mit Messwerten'),
      findItem(result.current.menus.ansicht, (i) => i.label === 'Übersichtlich (ohne Werte)'),
      findItem(result.current.menus.ansicht, (i) => i.label === 'Komponentenpalette'),
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-autowire-menu'),
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-layout-v2-menu'),
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-layout'),
      findItem(result.current.menus.werkzeuge, (i) => i.label === 'Hauptstromkreis hervorheben'),
      findItem(result.current.menus.werkzeuge, (i) => i.label === 'Hauptstromkreis gruppieren'),
      findItem(result.current.menus.planung, (i) => i.label === 'Bauteil hinzufügen …'),
      findItem(result.current.overflow, (i) => i.testId === 'action-fit-view'),
      findItem(result.current.overflow, (i) => i.label.startsWith('Messwerte ')),
    ];
    for (const item of detailAlwaysEnabledItems) {
      expect(item?.disabled).toBe(false);
      expect(item?.title).toBeUndefined();
    }
    const detailOptimizeRouting = findItem(
      result.current.menus.werkzeuge,
      (i) => i.testId === 'action-optimize-routing'
    );
    expect(detailOptimizeRouting?.title).toBeUndefined();
    expect(findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-autowire-menu')?.hint).toBe(
      'Übernahme erst nach Bestätigung'
    );
    expect(findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-layout-v2-menu')?.hint).toBe(
      'Leitungen bleiben, wie sie sind'
    );
    expect(detailOptimizeRouting?.hint).toBe('Geräte bleiben stehen');
    expect(findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-layout')?.hint).toBe(
      'einfache Raster-Ordnung'
    );

    // Detailplan im Read-Only-Share-Modus: Schreibschutz-Begründung statt irreführender Ansichts-Tooltips
    act(() => {
      usePlannerStore.setState({ readOnlyShare: true });
    });
    rerender();
    expect(findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-autowire-menu')?.title).toBe(
      PLANNER_DISABLED_COPY.readOnlyReason
    );
    expect(findItem(result.current.menus.ansicht, (i) => i.label === 'Komponentenpalette')?.title).toBe(
      PLANNER_DISABLED_COPY.readOnlyReason
    );

    // Einlinien-Ansicht: Detail-Tooltips bleiben aktiv, Schaltplan-Befehle bleiben ohne Tooltip aktiv
    act(() => {
      usePlannerStore.setState({ planView: 'single-line', readOnlyShare: false });
    });
    rerender();
    const singleLineDetailOnly = [
      findItem(result.current.menus.ansicht, (i) => i.label === 'Komponentenpalette'),
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-autowire-menu'),
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-layout-v2-menu'),
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-optimize-routing'),
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-layout'),
      findItem(result.current.menus.werkzeuge, (i) => i.label === 'Hauptstromkreis gruppieren'),
      findItem(result.current.menus.planung, (i) => i.label === 'Bauteil hinzufügen …'),
    ];
    for (const item of singleLineDetailOnly) {
      expect(item?.disabled).toBe(true);
      expect(item?.title).toBe(DETAIL_ONLY_TOOLTIP);
    }
    const singleLineSchematicEnabled = [
      findItem(result.current.menus.ansicht, (i) => i.label === 'Gesamtübersicht'),
      findItem(result.current.menus.ansicht, (i) => i.label === 'Mit Messwerten'),
      findItem(result.current.menus.ansicht, (i) => i.label === 'Übersichtlich (ohne Werte)'),
      findItem(result.current.menus.werkzeuge, (i) => i.label === 'Hauptstromkreis hervorheben'),
      findItem(result.current.overflow, (i) => i.testId === 'action-fit-view'),
      findItem(result.current.overflow, (i) => i.label.startsWith('Messwerte ')),
    ];
    for (const item of singleLineSchematicEnabled) {
      expect(item?.disabled).toBe(false);
      expect(item?.title).toBeUndefined();
    }
  });

  it('stellt „Im Plan suchen“ im Überlaufmenü bereit und sendet OPEN_CANVAS_SEARCH_EVENT', () => {
    const searchSpy = vi.fn();
    window.addEventListener(OPEN_CANVAS_SEARCH_EVENT, searchSpy);
    try {
      const { result } = renderHook(() =>
        usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: () => {} })
      );

      const overflowSearch = findItem(result.current.overflow, (i) => i.testId === 'action-search-menu');
      expect(overflowSearch).toBeDefined();
      expect(overflowSearch?.label).toBe('Im Plan suchen');
      expect(overflowSearch?.hint).toBe('Strg + F');

      act(() => {
        overflowSearch?.run();
      });
      expect(searchSpy).toHaveBeenCalledTimes(1);

      act(() => {
        result.current.openSearch();
      });
      expect(searchSpy).toHaveBeenCalledTimes(2);
    } finally {
      window.removeEventListener(OPEN_CANVAS_SEARCH_EVENT, searchSpy);
    }
  });

  it('schaltet toggleSearch je nach isCanvasSearchOpen um, während openSearch und action-search-menu immer öffnen', () => {
    const openSpy = vi.fn();
    const closeSpy = vi.fn();
    window.addEventListener(OPEN_CANVAS_SEARCH_EVENT, openSpy);
    window.addEventListener(CLOSE_CANVAS_SEARCH_EVENT, closeSpy);
    try {
      usePlannerStore.setState({ isCanvasSearchOpen: false });
      const { result } = renderHook(() =>
        usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: () => {} })
      );

      act(() => {
        result.current.toggleSearch();
      });
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(closeSpy).toHaveBeenCalledTimes(0);

      usePlannerStore.setState({ isCanvasSearchOpen: true });
      act(() => {
        result.current.toggleSearch();
      });
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(closeSpy).toHaveBeenCalledTimes(1);

      const overflowSearch = findItem(result.current.overflow, (i) => i.testId === 'action-search-menu');
      act(() => {
        result.current.openSearch();
        overflowSearch?.run();
      });
      expect(openSpy).toHaveBeenCalledTimes(3);
      expect(closeSpy).toHaveBeenCalledTimes(1);
    } finally {
      usePlannerStore.setState({ isCanvasSearchOpen: false });
      window.removeEventListener(OPEN_CANVAS_SEARCH_EVENT, openSpy);
      window.removeEventListener(CLOSE_CANVAS_SEARCH_EVENT, closeSpy);
    }
  });
});

describe('usePlannerActions — Leerplan-Gating & Auto-Wire-Rückmeldung', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearCableRoutes();
    usePlannerStore.getState().clearPlan();
    usePlannerStore.setState({ viewMode: 'electric', planView: 'detail', readOnlyShare: false });
  });

  const findItem = (
    groups: PlannerMenuGroup[],
    predicate: (item: PlannerMenuGroup['items'][number]) => boolean
  ) => {
    for (const group of groups) {
      const found = group.items.find(predicate);
      if (found) return found;
    }
    return undefined;
  };

  it('sperrt Export, Auto-Wire, Layout und Kabeloptimierung einheitlich auf leerem Elektrik- und Wasserplan', () => {
    const { result, rerender } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: () => {} })
    );

    expect(result.current.exportDisabled).toBe(true);
    expect(result.current.autoWireDisabled).toBe(true);
    expect(result.current.layoutDisabled).toBe(true);
    expect(result.current.optimizeRoutingDisabled).toBe(true);

    expect(findItem(result.current.menus.datei, (i) => i.testId === 'action-export-image')?.disabled).toBe(
      true
    );
    expect(findItem(result.current.menus.datei, (i) => i.testId === 'action-export-svg')?.disabled).toBe(
      true
    );
    expect(findItem(result.current.overflow, (i) => i.testId === 'action-export-image')?.disabled).toBe(true);
    expect(
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-autowire-menu')?.disabled
    ).toBe(true);
    expect(
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-layout-v2-menu')?.disabled
    ).toBe(true);
    expect(findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-layout')?.disabled).toBe(
      true
    );
    expect(
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-optimize-routing')?.disabled
    ).toBe(true);

    // Auch im leeren Wasserplan gesperrt, selbst wenn im Elektrikplan Bauteile liegen.
    act(() => {
      usePlannerStore.setState({
        viewMode: 'water',
        nodes: [{ id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: {} } as never],
        edges: [{ id: 'e1', source: 'b1', target: 'c1', data: {} } as never],
        waterNodes: [],
      });
    });
    rerender();

    expect(result.current.exportDisabled).toBe(true);
    expect(result.current.autoWireDisabled).toBe(true);
    expect(result.current.layoutDisabled).toBe(true);
    expect(result.current.optimizeRoutingDisabled).toBe(true);
  });

  it('gibt Export, Auto-Wire und Layout bei platzierten Bauteilen frei, hält Kabeloptimierung bei 0 Leitungen gesperrt', () => {
    act(() => {
      usePlannerStore.setState({
        nodes: [{ id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: {} } as never],
        edges: [],
      });
    });

    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: () => {} })
    );

    expect(result.current.exportDisabled).toBe(false);
    expect(result.current.autoWireDisabled).toBe(false);
    expect(result.current.layoutDisabled).toBe(false);
    expect(result.current.optimizeRoutingDisabled).toBe(true);
  });

  it('meldet sichtbares Feedback, wenn runAutoWire auf einem nicht-leeren Plan ohne Batterie kein Preview erzeugt', () => {
    act(() => {
      usePlannerStore.setState({
        nodes: [
          {
            id: 'consumer-1',
            type: 'consumer',
            position: { x: 100, y: 100 },
            data: { label: 'Kühlbox', watts: 45 },
          } as never,
        ],
        edges: [],
      });
    });

    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    act(() => {
      result.current.runAutoWire();
    });

    expect(usePlannerStore.getState().autoWirePreview).toBeNull();
    expect(onFeedback).toHaveBeenCalledTimes(1);
    const feedback = onFeedback.mock.calls[0]?.[0] as { type: string; message: string } | undefined;
    expect(feedback?.type).toBe('info');
    expect(feedback?.message).toContain('Batterie');
  });
});

describe('usePlannerActions — Einlinien-Ansicht (single-line Capability-Vertrag)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePlannerStore.getState().clearPlan();
    usePlannerStore.getState().applyTemplate('kastenwagen');
    usePlannerStore.setState({
      viewMode: 'electric',
      planView: 'single-line',
      readOnlyShare: false,
      backboneGrouping: true,
    });
  });

  const findItem = (
    groups: PlannerMenuGroup[],
    predicate: (item: PlannerMenuGroup['items'][number]) => boolean
  ) => {
    for (const group of groups) {
      const found = group.items.find(predicate);
      if (found) return found;
    }
    return undefined;
  };

  it('sperrt Detail-Automatik, Layout, Routing, Palette und Hauptstromkreis-Gruppierung mit Tooltip, behält aber Lese-/Ausgabe- und Projektaktionen aktiv', async () => {
    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback, onRequestReset: () => {} })
    );

    // Werkzeuge & Überlauf: Detail-only Aktionen gesperrt mit deutschem Tooltip
    for (const menuGroups of [result.current.menus.werkzeuge, result.current.overflow]) {
      const autoWire = findItem(menuGroups, (i) => i.testId === 'action-autowire-menu');
      const layoutV2 = findItem(menuGroups, (i) => i.testId === 'action-layout-v2-menu');
      const optimizeRouting = findItem(menuGroups, (i) => i.testId === 'action-optimize-routing');
      const gridLayout = findItem(menuGroups, (i) => i.testId === 'action-layout');

      expect(autoWire?.disabled).toBe(true);
      expect(autoWire?.title).toBe('Nur im Detailplan verfügbar');
      expect(layoutV2?.disabled).toBe(true);
      expect(layoutV2?.title).toBe('Nur im Detailplan verfügbar');
      expect(optimizeRouting?.disabled).toBe(true);
      expect(optimizeRouting?.title).toBe('Nur im Detailplan verfügbar');
      expect(gridLayout?.disabled).toBe(true);
      expect(gridLayout?.title).toBe('Nur im Detailplan verfügbar');
    }

    const backboneItem = findItem(
      result.current.menus.werkzeuge,
      (i) => i.label === 'Hauptstromkreis gruppieren'
    );
    expect(backboneItem?.disabled).toBe(true);
    expect(backboneItem?.title).toBe('Nur im Detailplan verfügbar');

    const paletteItem = findItem(result.current.menus.ansicht, (i) => i.label === 'Komponentenpalette');
    expect(paletteItem?.disabled).toBe(true);
    expect(paletteItem?.title).toBe('Nur im Detailplan verfügbar');

    const addComponentItem = findItem(
      result.current.menus.planung,
      (i) => i.label === 'Bauteil hinzufügen …'
    );
    expect(addComponentItem?.disabled).toBe(true);
    expect(addComponentItem?.title).toBe('Nur im Detailplan verfügbar');

    // Lese-, Ausgabe- und Projektaktionen bleiben aktiv
    expect(findItem(result.current.menus.datei, (i) => i.testId === 'action-bom')?.disabled).toBeFalsy();
    expect(findItem(result.current.menus.datei, (i) => i.testId === 'action-export-image')?.disabled).toBe(
      false
    );
    expect(findItem(result.current.menus.datei, (i) => i.testId === 'action-export-svg')?.disabled).toBe(
      false
    );
    expect(
      findItem(result.current.menus.datei, (i) => i.testId === 'action-share-plan')?.disabled
    ).toBeFalsy();
    expect(
      findItem(result.current.menus.datei, (i) => i.testId === 'action-project-save')?.disabled
    ).toBeFalsy();
    expect(findItem(result.current.menus.datei, (i) => i.testId === 'action-project-library')?.disabled).toBe(
      false
    );
    expect(
      findItem(result.current.menus.bearbeiten, (i) => i.label === 'Speichern bestätigen')?.disabled
    ).toBe(false);
    expect(
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-check')?.disabled
    ).toBeFalsy();
    expect(
      findItem(result.current.menus.hilfe, (i) => i.label === 'Einführung erneut öffnen')?.disabled
    ).toBe(false);

    // Programmatische Aufrufe führen in Einlinien keine Detail-Mutationen aus
    const onLayoutSpy = vi.spyOn(usePlannerStore.getState(), 'onLayout');
    const onLayoutV2Spy = vi.spyOn(usePlannerStore.getState(), 'onLayoutV2');
    const autoWireSpy = vi.spyOn(usePlannerStore.getState(), 'autoWireSystem');

    await act(async () => {
      result.current.runAutoWire();
      await result.current.runLayoutV2();
      result.current.runGridLayout();
      result.current.runOptimizeRouting();
      backboneItem?.run();
    });

    expect(autoWireSpy).not.toHaveBeenCalled();
    expect(onLayoutV2Spy).not.toHaveBeenCalled();
    expect(onLayoutSpy).not.toHaveBeenCalled();
    expect(usePlannerStore.getState().backboneGrouping).toBe(true);
    expect(onFeedback).not.toHaveBeenCalled();

    onLayoutSpy.mockRestore();
    onLayoutV2Spy.mockRestore();
    autoWireSpy.mockRestore();
  });
});

describe('usePlannerActions — Ausrichten und Verteilen im Bearbeiten-Menü', () => {
  beforeEach(() => {
    usePlannerStore.getState().clearPlan();
    usePlannerStore.setState({
      viewMode: 'electric',
      planView: 'detail',
      readOnlyShare: false,
      nodes: [
        { id: 'n1', type: 'consumer', position: { x: 16, y: 48 }, data: { label: 'A', watts: 10 } },
        { id: 'n2', type: 'consumer', position: { x: 240, y: 112 }, data: { label: 'B', watts: 10 } },
        { id: 'n3', type: 'consumer', position: { x: 640, y: 16 }, data: { label: 'C', watts: 10 } },
      ],
      selectedNodes: [],
      selectedEdges: [],
    });
  });

  const findEditItem = (groups: PlannerMenuGroup[], testId: string) =>
    groups.flatMap((g) => g.items).find((item) => item.testId === testId);

  it('disables align for <2 nodes, enables align & disables distribute for 2 nodes, enables both for >=3 nodes', () => {
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: vi.fn() })
    );

    const nodes = usePlannerStore.getState().nodes;

    // 1 node selected
    act(() => {
      usePlannerStore.setState({ selectedNodes: nodes.slice(0, 1) });
    });
    expect(findEditItem(result.current.menus.bearbeiten, 'action-align-left')?.disabled).toBe(true);
    expect(findEditItem(result.current.menus.bearbeiten, 'action-distribute-horizontal')?.disabled).toBe(
      true
    );

    // 2 nodes selected
    act(() => {
      usePlannerStore.setState({ selectedNodes: nodes.slice(0, 2) });
    });
    expect(findEditItem(result.current.menus.bearbeiten, 'action-align-left')?.disabled).toBe(false);
    expect(findEditItem(result.current.menus.bearbeiten, 'action-distribute-horizontal')?.disabled).toBe(
      true
    );

    // 3 nodes selected
    act(() => {
      usePlannerStore.setState({ selectedNodes: nodes });
    });
    expect(findEditItem(result.current.menus.bearbeiten, 'action-align-top')?.disabled).toBe(false);
    expect(findEditItem(result.current.menus.bearbeiten, 'action-distribute-horizontal')?.disabled).toBe(
      false
    );

    act(() => {
      findEditItem(result.current.menus.bearbeiten, 'action-align-top')?.run();
    });
    expect(usePlannerStore.getState().nodes.map((n) => n.position.y)).toEqual([16, 16, 16]);
  });
});

describe('usePlannerActions — Gemeinsames Domänen-, Ansichts- und Automatik-Hinweismodell', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePlannerStore.getState().clearPlan();
    usePlannerStore.getState().applyTemplate('kastenwagen');
    usePlannerStore.setState({
      viewMode: 'electric',
      planView: 'detail',
      readOnlyShare: false,
      waterNodes: [{ id: 'tank-1', type: 'waterTank', position: { x: 0, y: 0 }, data: {} } as never],
    });
  });

  const findWerkzeug = (groups: PlannerMenuGroup[], testId: string) =>
    groups.flatMap((g) => g.items).find((item) => item.testId === testId);

  it.each([
    {
      name: 'Elektrik Detailplan',
      viewMode: 'electric' as const,
      planView: 'detail' as const,
      expectedSingleLine: false,
      expectedCircuits: false,
      expectedCanLoadTemplates: true,
      expectedHasCardDetailLevel: true,
      expectedHasSeasonSelection: true,
      expectedHints: {
        autoWire: 'Übernahme erst nach Bestätigung',
        layoutV2: 'Leitungen bleiben, wie sie sind',
        optimizeRouting: 'Geräte bleiben stehen',
        gridLayout: 'einfache Raster-Ordnung',
      },
    },
    {
      name: 'Elektrik Einlinien-Ansicht',
      viewMode: 'electric' as const,
      planView: 'single-line' as const,
      expectedSingleLine: true,
      expectedCircuits: false,
      expectedCanLoadTemplates: true,
      expectedHasCardDetailLevel: true,
      expectedHasSeasonSelection: true,
      expectedHints: {
        autoWire: 'Nur im Detailplan',
        layoutV2: 'Nur im Detailplan',
        optimizeRouting: 'Nur im Detailplan',
        gridLayout: 'Nur im Detailplan',
      },
    },
    {
      name: 'Elektrik Stromkreise-Ansicht',
      viewMode: 'electric' as const,
      planView: 'circuits' as const,
      expectedSingleLine: false,
      expectedCircuits: true,
      expectedCanLoadTemplates: true,
      expectedHasCardDetailLevel: true,
      expectedHasSeasonSelection: true,
      expectedHints: {
        autoWire: 'Nur im Detailplan',
        layoutV2: 'Nur im Detailplan',
        optimizeRouting: 'Nur im Detailplan',
        gridLayout: 'Nur im Detailplan',
      },
    },
    {
      name: 'Wasserplan',
      viewMode: 'water' as const,
      planView: 'detail' as const,
      expectedSingleLine: false,
      expectedCircuits: false,
      expectedCanLoadTemplates: false,
      expectedHasCardDetailLevel: false,
      expectedHasSeasonSelection: false,
      expectedHints: {
        autoWire: 'nur im Elektrikplan',
        layoutV2: 'Leitungen bleiben, wie sie sind',
        optimizeRouting: 'nur im Elektrikplan',
        gridLayout: 'einfache Raster-Ordnung',
      },
    },
  ])(
    'liefert identische Fähigkeitsflags und Automatik-Hinweise in $name',
    ({
      viewMode,
      planView,
      expectedSingleLine,
      expectedCircuits,
      expectedCanLoadTemplates,
      expectedHasCardDetailLevel,
      expectedHasSeasonSelection,
      expectedHints,
    }) => {
      usePlannerStore.setState({ viewMode, planView });
      const { result } = renderHook(() =>
        usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: vi.fn() })
      );

      expect(result.current.domainCapabilities.viewMode).toBe(viewMode);
      expect(result.current.domainCapabilities.canLoadTemplates).toBe(expectedCanLoadTemplates);
      expect(result.current.domainCapabilities.hasCardDetailLevel).toBe(expectedHasCardDetailLevel);
      expect(result.current.domainCapabilities.hasSeasonSelection).toBe(expectedHasSeasonSelection);
      expect(result.current.isSingleLineView).toBe(expectedSingleLine);
      expect(result.current.isCircuitsView).toBe(expectedCircuits);
      expect(result.current.automationHints).toEqual(expectedHints);

      // Parität zwischen automationHints und Desktop-Menü `menus.werkzeuge`
      expect(findWerkzeug(result.current.menus.werkzeuge, 'action-autowire-menu')?.hint).toBe(
        expectedHints.autoWire
      );
      expect(findWerkzeug(result.current.menus.werkzeuge, 'action-layout-v2-menu')?.hint).toBe(
        expectedHints.layoutV2
      );
      expect(findWerkzeug(result.current.menus.werkzeuge, 'action-optimize-routing')?.hint).toBe(
        expectedHints.optimizeRouting
      );
      expect(findWerkzeug(result.current.menus.werkzeuge, 'action-layout')?.hint).toBe(
        expectedHints.gridLayout
      );
    }
  );
});

describe('usePlannerActions — EBL-Umrüstung planen (Menüleiste & gemeinsame Aktion)', () => {
  beforeEach(() => {
    usePlannerStore.getState().clearPlan();
    usePlannerStore.setState({ viewMode: 'electric', planView: 'detail', readOnlyShare: false });
  });

  const findPlanungItem = (groups: PlannerMenuGroup[], testId: string) =>
    groups.flatMap((g) => g.items).find((item) => item.testId === testId);

  it('bietet EBL-Umrüstung planen im Planung-Menü an und feuert open-ebl-wizard im bearbeitbaren Elektrikplan', () => {
    const onOpenWizard = vi.fn();
    window.addEventListener('open-ebl-wizard', onOpenWizard);

    try {
      const { result } = renderHook(() =>
        usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: vi.fn() })
      );

      const item = findPlanungItem(result.current.menus.planung, 'action-template-ebl-wizard');
      expect(item).toBeDefined();
      expect(item?.label).toBe('EBL-Umrüstung planen');
      expect(item?.disabled).toBe(false);

      act(() => {
        item?.run();
      });
      expect(onOpenWizard).toHaveBeenCalledTimes(1);

      act(() => {
        result.current.openEblWizard();
      });
      expect(onOpenWizard).toHaveBeenCalledTimes(2);
    } finally {
      window.removeEventListener('open-ebl-wizard', onOpenWizard);
    }
  });

  it('deaktiviert EBL-Umrüstung planen in readOnlyShare und blockiert programmatische Aufrufe', () => {
    usePlannerStore.setState({ readOnlyShare: true });
    const onOpenWizard = vi.fn();
    window.addEventListener('open-ebl-wizard', onOpenWizard);

    try {
      const { result } = renderHook(() =>
        usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: vi.fn() })
      );

      const item = findPlanungItem(result.current.menus.planung, 'action-template-ebl-wizard');
      expect(item?.disabled).toBe(true);

      act(() => {
        result.current.openEblWizard();
      });
      expect(onOpenWizard).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('open-ebl-wizard', onOpenWizard);
    }
  });

  it('blendet EBL-Umrüstung planen im Wasserplan aus und blockiert programmatische Aufrufe', () => {
    usePlannerStore.setState({ viewMode: 'water' });
    const onOpenWizard = vi.fn();
    window.addEventListener('open-ebl-wizard', onOpenWizard);

    try {
      const { result } = renderHook(() =>
        usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: vi.fn() })
      );

      expect(findPlanungItem(result.current.menus.planung, 'action-template-ebl-wizard')).toBeUndefined();

      act(() => {
        result.current.openEblWizard();
      });
      expect(onOpenWizard).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('open-ebl-wizard', onOpenWizard);
    }
  });

  it('deaktiviert Duplizieren, Kopieren, Einfügen und Auswahl löschen in Stromkreise- und Einlinien-Ansicht mit deutschem Detailplan-Hinweis', () => {
    const bat = {
      id: 'b1',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { label: 'Batterie' },
    };

    for (const planView of ['circuits', 'single-line'] as const) {
      usePlannerStore.setState({
        readOnlyShare: false,
        viewMode: 'electric',
        planView,
        nodes: [bat],
        selectedNodes: [bat],
        selectedEdges: [],
        clipboardNodes: [bat],
        clipboardDomain: 'electric',
        canUndo: true,
        canRedo: true,
      });

      const { result } = renderHook(() =>
        usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: vi.fn() })
      );

      expect(result.current.capabilities.canMutatePlan).toBe(true);
      expect(result.current.capabilities.canEditGraphElements).toBe(false);
      expect(result.current.copyDisabled).toBe(true);
      expect(result.current.pasteDisabled).toBe(true);
      expect(result.current.duplicateDisabled).toBe(true);

      const editItems = result.current.menus.bearbeiten.flatMap((group) => group.items);
      for (const label of ['Duplizieren', 'Kopieren', 'Einfügen', 'Auswahl löschen']) {
        const item = editItems.find((entry) => entry.label === label);
        expect(item?.disabled).toBe(true);
        expect(item?.hint).toBe('Nur im Detailplan');
        expect(item?.title).toBe('Nur im Detailplan verfügbar');
      }

      // Workspace-level history & save remain enabled in non-detail views.
      expect(editItems.find((entry) => entry.label === 'Rückgängig')?.disabled).toBe(false);
      expect(editItems.find((entry) => entry.label === 'Wiederholen')?.disabled).toBe(false);
      expect(editItems.find((entry) => entry.label === 'Speichern bestätigen')?.disabled).toBe(false);
    }

    // Switching back to detail restores all element edit actions and shortcut hints.
    usePlannerStore.setState({ planView: 'detail' });
    const { result: detailResult } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: vi.fn() })
    );
    expect(detailResult.current.capabilities.canEditGraphElements).toBe(true);
    expect(detailResult.current.copyDisabled).toBe(false);
    expect(detailResult.current.pasteDisabled).toBe(false);
    expect(detailResult.current.duplicateDisabled).toBe(false);
    const detailItems = detailResult.current.menus.bearbeiten.flatMap((group) => group.items);
    expect(detailItems.find((entry) => entry.label === 'Duplizieren')?.disabled).toBe(false);
    expect(detailItems.find((entry) => entry.label === 'Duplizieren')?.hint).toBe('Strg + D');
    expect(detailItems.find((entry) => entry.label === 'Auswahl löschen')?.disabled).toBe(false);
    expect(detailItems.find((entry) => entry.label === 'Auswahl löschen')?.hint).toBe('Entf');
  });
});

describe('usePlannerActions — Zentrale Sperrbegründungen über alle Zustände', () => {
  const findItem = (
    groups: PlannerMenuGroup[],
    predicate: (item: PlannerMenuGroup['items'][number]) => boolean
  ) => groups.flatMap((group) => group.items).find(predicate);

  beforeEach(() => {
    vi.clearAllMocks();
    usePlannerStore.getState().clearPlan();
    usePlannerStore.getState().applyTemplate('kastenwagen');
    usePlannerStore.setState({
      viewMode: 'electric',
      planView: 'detail',
      readOnlyShare: false,
      selectedNodes: [],
      selectedEdges: [],
    });
  });

  it('liefert im schreibgeschützten Modus eine deutsche Schreibschutz-Begründung für alle gesperrten mutierenden Menüeinträge', () => {
    usePlannerStore.setState({ readOnlyShare: true });
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: vi.fn() })
    );

    const readOnlyItems = [
      findItem(result.current.menus.datei, (i) => i.testId === 'action-project-open'),
      findItem(result.current.menus.datei, (i) => i.testId === 'action-project-library'),
      findItem(result.current.menus.datei, (i) => i.label === 'Neuen leeren Plan starten'),
      findItem(result.current.menus.bearbeiten, (i) => i.label === 'Rückgängig'),
      findItem(result.current.menus.bearbeiten, (i) => i.label === 'Wiederholen'),
      findItem(result.current.menus.bearbeiten, (i) => i.label === 'Duplizieren'),
      findItem(result.current.menus.bearbeiten, (i) => i.label === 'Kopieren'),
      findItem(result.current.menus.bearbeiten, (i) => i.label === 'Einfügen'),
      findItem(result.current.menus.bearbeiten, (i) => i.label === 'Auswahl löschen'),
      findItem(result.current.menus.bearbeiten, (i) => i.label === 'Speichern bestätigen'),
      findItem(result.current.menus.bearbeiten, (i) => i.testId === 'action-align-left'),
      findItem(result.current.menus.bearbeiten, (i) => i.testId === 'action-distribute-horizontal'),
      findItem(result.current.menus.ansicht, (i) => i.label === 'Komponentenpalette'),
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-autowire-menu'),
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-layout-v2-menu'),
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-optimize-routing'),
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-layout'),
      findItem(result.current.menus.werkzeuge, (i) => i.label === 'Hauptstromkreis gruppieren'),
      findItem(result.current.menus.planung, (i) => i.label === 'Bauteil hinzufügen …'),
      findItem(result.current.menus.planung, (i) => i.testId === 'action-template-kastenwagen'),
      findItem(result.current.menus.planung, (i) => i.testId === 'action-template-ebl-wizard'),
      findItem(result.current.menus.hilfe, (i) => i.label === 'Einführung erneut öffnen'),
      findItem(result.current.overflow, (i) => i.testId === 'action-reset'),
    ];

    for (const item of readOnlyItems) {
      expect(item?.disabled).toBe(true);
      expect(item?.title).toBe(PLANNER_DISABLED_COPY.readOnlyReason);
    }
    expect(result.current.automationHints).toEqual({
      autoWire: PLANNER_DISABLED_COPY.readOnlyHint,
      layoutV2: PLANNER_DISABLED_COPY.readOnlyHint,
      optimizeRouting: PLANNER_DISABLED_COPY.readOnlyHint,
      gridLayout: PLANNER_DISABLED_COPY.readOnlyHint,
    });
  });

  it('zeigt in der Stromkreise-Ansicht präzise Ansichts-Tooltips auf Ausrichten und Verteilen', () => {
    usePlannerStore.setState({ viewMode: 'electric', planView: 'circuits', readOnlyShare: false });
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: vi.fn() })
    );

    const align = findItem(result.current.menus.bearbeiten, (i) => i.testId === 'action-align-left');
    const distribute = findItem(
      result.current.menus.bearbeiten,
      (i) => i.testId === 'action-distribute-horizontal'
    );
    expect(align?.disabled).toBe(true);
    expect(align?.title).toBe(PLANNER_DISABLED_COPY.schematicViewOnlyReason);
    expect(distribute?.disabled).toBe(true);
    expect(distribute?.title).toBe(PLANNER_DISABLED_COPY.schematicViewOnlyReason);
  });

  it('zeigt auf leerem Elektrik- und Wasserplan Leerplan-Tooltips und priorisiert Wasser-Domänenhinweise korrekt', () => {
    usePlannerStore.getState().clearPlan();
    usePlannerStore.setState({ viewMode: 'electric', planView: 'detail', readOnlyShare: false });
    const { result, rerender } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: vi.fn() })
    );

    expect(findItem(result.current.menus.datei, (i) => i.testId === 'action-export-image')?.title).toBe(
      PLANNER_DISABLED_COPY.emptyPlanReason
    );
    expect(findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-autowire-menu')?.title).toBe(
      PLANNER_DISABLED_COPY.emptyPlanReason
    );
    expect(findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-layout-v2-menu')?.title).toBe(
      PLANNER_DISABLED_COPY.emptyPlanReason
    );
    expect(
      findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-optimize-routing')?.title
    ).toBe(PLANNER_DISABLED_COPY.noEdgesReason);
    expect(result.current.automationHints).toEqual({
      autoWire: PLANNER_DISABLED_COPY.emptyPlanHint,
      layoutV2: PLANNER_DISABLED_COPY.emptyPlanHint,
      optimizeRouting: PLANNER_DISABLED_COPY.noEdgesHint,
      gridLayout: PLANNER_DISABLED_COPY.emptyPlanHint,
    });

    act(() => {
      usePlannerStore.setState({ viewMode: 'water', waterNodes: [] });
    });
    rerender();

    expect(findItem(result.current.menus.datei, (i) => i.testId === 'action-export-image')?.title).toBe(
      PLANNER_DISABLED_COPY.emptyPlanReason
    );
    expect(findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-autowire-menu')?.title).toBe(
      PLANNER_DISABLED_COPY.waterAutoWireReason
    );
    expect(findItem(result.current.menus.werkzeuge, (i) => i.testId === 'action-layout-v2-menu')?.title).toBe(
      PLANNER_DISABLED_COPY.emptyPlanReason
    );
    expect(result.current.automationHints).toEqual({
      autoWire: PLANNER_DISABLED_COPY.waterElectricOnlyHint,
      layoutV2: PLANNER_DISABLED_COPY.emptyPlanHint,
      optimizeRouting: PLANNER_DISABLED_COPY.waterElectricOnlyHint,
      gridLayout: PLANNER_DISABLED_COPY.emptyPlanHint,
    });
  });

  it('zeigt Auswahl-Vorbedingungen auf deaktivierten Ausrichten- und Verteilen-Einträgen im Detailplan', () => {
    const { result } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: vi.fn() })
    );

    const align = findItem(result.current.menus.bearbeiten, (i) => i.testId === 'action-align-left');
    const distribute = findItem(
      result.current.menus.bearbeiten,
      (i) => i.testId === 'action-distribute-horizontal'
    );
    expect(align?.disabled).toBe(true);
    expect(align?.title).toBe(PLANNER_DISABLED_COPY.alignMinSelectionReason);
    expect(distribute?.disabled).toBe(true);
    expect(distribute?.title).toBe(PLANNER_DISABLED_COPY.distributeMinSelectionReason);
  });

  it('setzt exportMenuDisabled und autoWireMenuDisabled bei laufenden Aktionen, während exportDisabled und autoWireDisabled auf gefülltem Plan false bleiben', async () => {
    let resolveExport!: (val: { type: 'success' | 'error' | 'info'; message: string }) => void;
    exportPlanImageMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveExport = resolve;
        })
    );

    const { result, unmount } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: vi.fn() })
    );

    // Ruhezustand auf gefülltem Elektrikplan: alle vier Flags false.
    expect(result.current.busy).toBeNull();
    expect(result.current.exportDisabled).toBe(false);
    expect(result.current.autoWireDisabled).toBe(false);
    expect(result.current.exportMenuDisabled).toBe(false);
    expect(result.current.autoWireMenuDisabled).toBe(false);

    // Laufender Export (`busy === 'export'`): beide Menü-Flags true, Toolbar-Flags unverändert false.
    let exportPromise!: Promise<void>;
    act(() => {
      exportPromise = result.current.exportImage();
    });
    expect(result.current.busy).toBe('export');
    expect(result.current.exportDisabled).toBe(false);
    expect(result.current.autoWireDisabled).toBe(false);
    expect(result.current.exportMenuDisabled).toBe(true);
    expect(result.current.autoWireMenuDisabled).toBe(true);

    await waitFor(() => expect(exportPlanImageMock).toHaveBeenCalledTimes(1));
    await act(async () => {
      resolveExport({ type: 'success', message: 'fertig' });
      await exportPromise;
    });
    expect(result.current.busy).toBeNull();
    expect(result.current.exportMenuDisabled).toBe(false);
    expect(result.current.autoWireMenuDisabled).toBe(false);

    // Nicht-Export-Aktion (`busy === 'wire'`): nur autoWireMenuDisabled true, Export bleibt frei.
    act(() => {
      result.current.runAutoWire();
    });
    expect(result.current.busy).toBe('wire');
    expect(result.current.exportDisabled).toBe(false);
    expect(result.current.autoWireDisabled).toBe(false);
    expect(result.current.exportMenuDisabled).toBe(false);
    expect(result.current.autoWireMenuDisabled).toBe(true);

    unmount();
  });

  it('sperrt Layout- und Kabeloptimierungs-Einträge in Werkzeuge und Überlauf für alle aktiven busy-Zustände mit busyReason/busyHint', async () => {
    vi.useFakeTimers();
    try {
      publishCableRouteGeneration({
        hash: 'busy-test-hash',
        generation: 1,
        revision: 1,
        allowed: true,
        converged: true,
        state: 'valid',
      });

      let resolveExport!: (val: { type: 'success' | 'error' | 'info'; message: string }) => void;
      exportPlanImageMock.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveExport = resolve;
          })
      );

      let resolveLayoutV2!: (val: { applied: boolean; engine?: 'elk' | 'grid'; reason?: string }) => void;
      const originalOnLayoutV2 = usePlannerStore.getState().onLayoutV2;
      const originalOnLayout = usePlannerStore.getState().onLayout;
      const onLayoutV2Spy = vi.fn(
        () =>
          new Promise<{ applied: boolean; engine?: 'elk' | 'grid'; reason?: string }>((resolve) => {
            resolveLayoutV2 = resolve;
          })
      );
      const onLayoutSpy = vi.fn();
      usePlannerStore.setState({
        onLayoutV2: onLayoutV2Spy as never,
        onLayout: onLayoutSpy as never,
      });

      const { result, unmount } = renderHook(() =>
        usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: vi.fn() })
      );

      const assertLayoutAndRoutingBusy = (expectedBusy: string) => {
        expect(result.current.busy).toBe(expectedBusy);
        expect(result.current.layoutMenuDisabled).toBe(true);
        expect(result.current.optimizeRoutingMenuDisabled).toBe(true);
        for (const menuGroups of [result.current.menus.werkzeuge, result.current.overflow]) {
          const layoutV2 = findItem(menuGroups, (i) => i.testId === 'action-layout-v2-menu');
          const gridLayout = findItem(menuGroups, (i) => i.testId === 'action-layout');
          const optimizeRouting = findItem(menuGroups, (i) => i.testId === 'action-optimize-routing');
          expect(layoutV2?.disabled).toBe(true);
          expect(layoutV2?.title).toBe(PLANNER_DISABLED_COPY.busyReason);
          expect(layoutV2?.hint).toBe(PLANNER_DISABLED_COPY.busyHint);
          expect(gridLayout?.disabled).toBe(true);
          expect(gridLayout?.title).toBe(PLANNER_DISABLED_COPY.busyReason);
          expect(gridLayout?.hint).toBe(PLANNER_DISABLED_COPY.busyHint);
          expect(optimizeRouting?.disabled).toBe(true);
          expect(optimizeRouting?.title).toBe(PLANNER_DISABLED_COPY.busyReason);
          expect(optimizeRouting?.hint).toBe(PLANNER_DISABLED_COPY.busyHint);
        }
      };

      const assertLayoutAndRoutingReady = () => {
        expect(result.current.busy).toBeNull();
        expect(result.current.layoutMenuDisabled).toBe(false);
        expect(result.current.optimizeRoutingMenuDisabled).toBe(false);
      };

      try {
        assertLayoutAndRoutingReady();

        // 1. busy === 'export'
        let exportPromise!: Promise<void>;
        act(() => {
          exportPromise = result.current.exportImage();
        });
        assertLayoutAndRoutingBusy('export');
        await act(async () => {
          await vi.advanceTimersByTimeAsync(0);
          resolveExport({ type: 'success', message: 'fertig' });
          await exportPromise;
        });
        assertLayoutAndRoutingReady();

        // 2. busy === 'wire'
        act(() => {
          result.current.runAutoWire();
        });
        assertLayoutAndRoutingBusy('wire');
        act(() => {
          vi.advanceTimersByTime(400);
        });
        assertLayoutAndRoutingReady();

        // 3. busy === 'layout'
        act(() => {
          result.current.runGridLayout();
        });
        assertLayoutAndRoutingBusy('layout');
        act(() => {
          vi.advanceTimersByTime(400);
        });
        assertLayoutAndRoutingReady();

        // 4. busy === 'layoutV2'
        let layoutV2Promise!: Promise<void>;
        act(() => {
          layoutV2Promise = result.current.runLayoutV2();
        });
        assertLayoutAndRoutingBusy('layoutV2');
        await act(async () => {
          resolveLayoutV2({ applied: true, engine: 'elk' });
          await layoutV2Promise;
        });
        assertLayoutAndRoutingReady();

        // 5. busy === 'check'
        act(() => {
          result.current.runCheck();
        });
        assertLayoutAndRoutingBusy('check');
        act(() => {
          vi.advanceTimersByTime(400);
        });
        assertLayoutAndRoutingReady();
      } finally {
        unmount();
        usePlannerStore.setState({
          onLayoutV2: originalOnLayoutV2,
          onLayout: originalOnLayout,
        });
      }
    } finally {
      clearCableRoutes();
      vi.useRealTimers();
    }
  });

  it('ignoriert parallele runLayoutV2- und runGridLayout-Aufrufe während eines laufenden Layout-Laufs und behält busy bis zum Abschluss', async () => {
    let resolveLayoutV2!: (val: { applied: boolean; engine?: 'elk' | 'grid'; reason?: string }) => void;
    const originalOnLayoutV2 = usePlannerStore.getState().onLayoutV2;
    const originalOnLayout = usePlannerStore.getState().onLayout;
    const onLayoutV2Spy = vi.fn(
      () =>
        new Promise<{ applied: boolean; engine?: 'elk' | 'grid'; reason?: string }>((resolve) => {
          resolveLayoutV2 = resolve;
        })
    );
    const onLayoutSpy = vi.fn();
    usePlannerStore.setState({
      onLayoutV2: onLayoutV2Spy as never,
      onLayout: onLayoutSpy as never,
    });

    const { result, unmount } = renderHook(() =>
      usePlannerActions({ warnings: [], onFeedback: vi.fn(), onRequestReset: vi.fn() })
    );

    try {
      let firstRun!: Promise<void>;
      let secondRun!: Promise<void>;
      act(() => {
        firstRun = result.current.runLayoutV2();
        // Synchroner zweiter Aufruf im selben Tick und Raster-Layout mitten im Lauf
        secondRun = result.current.runLayoutV2();
        result.current.runGridLayout();
      });

      await act(async () => {
        await secondRun;
      });

      expect(onLayoutV2Spy).toHaveBeenCalledTimes(1);
      expect(onLayoutSpy).not.toHaveBeenCalled();
      expect(result.current.busy).toBe('layoutV2');

      // Weiterer Aufruf nach dem Render bleibt ebenfalls blockiert
      act(() => {
        void result.current.runLayoutV2();
        result.current.runGridLayout();
      });
      expect(onLayoutV2Spy).toHaveBeenCalledTimes(1);
      expect(onLayoutSpy).not.toHaveBeenCalled();
      expect(result.current.busy).toBe('layoutV2');

      await act(async () => {
        resolveLayoutV2({ applied: true, engine: 'elk' });
        await firstRun;
      });

      expect(result.current.busy).toBeNull();
      expect(result.current.layoutMenuDisabled).toBe(false);
    } finally {
      unmount();
      usePlannerStore.setState({
        onLayoutV2: originalOnLayoutV2,
        onLayout: originalOnLayout,
      });
    }
  });
});
