'use client';

import { useCallback, useSyncExternalStore } from 'react';
import {
  createCustomPreset,
  deleteCustomPreset,
  duplicateCustomPreset,
  exportCustomPresetsJson,
  importCustomPresetsJson,
  loadCustomPresets,
  mergeCustomPresetLists,
  renameCustomPreset,
  saveCustomPresets,
  updateCustomPreset,
  type CustomHardwarePreset,
  type CustomPresetDraft,
  type CustomPresetImportResult,
} from '../../lib/domain/customPresets';
import { CUSTOM_PRESETS_STORAGE_KEY } from '../../lib/storageKeys';

const EMPTY_PRESETS: readonly CustomHardwarePreset[] = Object.freeze([]);

let cachedRaw: string | null | undefined;
let cachedSnapshot: readonly CustomHardwarePreset[] = EMPTY_PRESETS;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  cachedRaw = undefined;
  for (const listener of listeners) {
    listener();
  }
}

function getStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function getSnapshot(): readonly CustomHardwarePreset[] {
  const storage = getStorage();
  if (!storage) return EMPTY_PRESETS;
  let raw: string | null;
  try {
    raw = storage.getItem(CUSTOM_PRESETS_STORAGE_KEY);
  } catch {
    return EMPTY_PRESETS;
  }
  if (raw === cachedRaw) return cachedSnapshot;
  cachedRaw = raw;
  cachedSnapshot = loadCustomPresets(storage);
  return cachedSnapshot;
}

function getServerSnapshot(): readonly CustomHardwarePreset[] {
  return EMPTY_PRESETS;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window === 'undefined') {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CUSTOM_PRESETS_STORAGE_KEY) {
      cachedRaw = undefined;
      listener();
    }
  };
  window.addEventListener('storage', handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', handleStorage);
  };
}

function commitPresets(next: readonly CustomHardwarePreset[]): void {
  const storage = getStorage();
  if (!storage) return;
  saveCustomPresets(next, storage);
  notifyListeners();
}

export function resetCustomPresetsCacheForTests(): void {
  cachedRaw = undefined;
  cachedSnapshot = EMPTY_PRESETS;
}

export function addCustomPresetToLibrary(draft: CustomPresetDraft): CustomHardwarePreset {
  const current = getSnapshot();
  const { list, created } = createCustomPreset(current, draft);
  commitPresets(list);
  return created;
}

export function mergeCustomPresetsIntoLibrary(
  incoming: readonly CustomHardwarePreset[]
): readonly CustomHardwarePreset[] {
  const current = getSnapshot();
  if (incoming.length === 0) return current;
  const { presets, addedCount } = mergeCustomPresetLists(current, incoming);
  if (addedCount > 0) {
    commitPresets(presets);
    return presets;
  }
  return current;
}

export function useCustomPresets() {
  const presets = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const createPreset = useCallback((draft: CustomPresetDraft): CustomHardwarePreset => {
    const current = getSnapshot();
    const { list, created } = createCustomPreset(current, draft);
    commitPresets(list);
    return created;
  }, []);

  const updatePreset = useCallback((id: string, draft: CustomPresetDraft): CustomHardwarePreset | null => {
    const current = getSnapshot();
    const { list, updated } = updateCustomPreset(current, id, draft);
    if (!updated) return null;
    commitPresets(list);
    return updated;
  }, []);

  const duplicatePreset = useCallback((id: string): CustomHardwarePreset | null => {
    const current = getSnapshot();
    const { list, duplicated } = duplicateCustomPreset(current, id);
    if (!duplicated) return null;
    commitPresets(list);
    return duplicated;
  }, []);

  const removePreset = useCallback((id: string): void => {
    const current = getSnapshot();
    const next = deleteCustomPreset(current, id);
    if (next.length !== current.length) {
      commitPresets(next);
    }
  }, []);

  const renamePreset = useCallback((id: string, nextLabel: string): void => {
    const current = getSnapshot();
    const next = renameCustomPreset(current, id, nextLabel);
    commitPresets(next);
  }, []);

  const exportJson = useCallback((): string => {
    return exportCustomPresetsJson(getSnapshot());
  }, []);

  const importJson = useCallback((rawJson: string): CustomPresetImportResult => {
    const result = importCustomPresetsJson(rawJson, getSnapshot());
    if (result.ok) {
      commitPresets(result.presets);
    }
    return result;
  }, []);

  return {
    presets,
    createPreset,
    updatePreset,
    duplicatePreset,
    removePreset,
    renamePreset,
    exportJson,
    importJson,
  };
}
