import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sanitizeCustomPresetList, type CustomHardwarePreset } from '../../lib/domain/customPresets';
import { CUSTOM_PRESETS_STORAGE_KEY } from '../../lib/storageKeys';
import {
  addCustomPresetToLibrary,
  mergeCustomPresetsIntoLibrary,
  resetCustomPresetsCacheForTests,
  useCustomPresets,
} from './useCustomPresets';

function makePreset(overrides: {
  id: string;
  label: string;
  manufacturer?: string;
  model?: string;
}): CustomHardwarePreset {
  const { presets } = sanitizeCustomPresetList([
    {
      id: overrides.id,
      type: 'battery',
      label: overrides.label,
      manufacturer: overrides.manufacturer ?? 'EVE',
      model: overrides.model ?? 'LF280K',
      data: { capacity: 280, nominalVoltage: 12.8 },
    },
  ]);
  const created = presets[0];
  if (!created) {
    throw new Error('Test preset fixture failed validation');
  }
  return created;
}

describe('useCustomPresets — mergeCustomPresetsIntoLibrary & Store-Sync', () => {
  beforeEach(() => {
    window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
    resetCustomPresetsCacheForTests();
    vi.restoreAllMocks();
  });

  it('updates active same-tab useCustomPresets subscribers immediately when merging new presets', () => {
    const { result } = renderHook(() => useCustomPresets());
    expect(result.current.presets).toEqual([]);

    const imported = makePreset({ id: 'imported-bat-1', label: 'Importierte 280Ah' });

    act(() => {
      mergeCustomPresetsIntoLibrary([imported]);
    });

    expect(result.current.presets).toHaveLength(1);
    expect(result.current.presets[0]?.id).toBe('imported-bat-1');
    expect(result.current.presets[0]?.label).toBe('Importierte 280Ah');
    expect(window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY)).toContain('imported-bat-1');
  });

  it('preserves existing local presets with matching IDs while appending non-duplicates', () => {
    const localPreset = addCustomPresetToLibrary({
      type: 'battery',
      label: 'Meine lokale Batterie',
      manufacturer: 'Eigenbau',
      model: 'Local-280',
      data: { capacity: 280, nominalVoltage: 12.8 },
    });

    const { result } = renderHook(() => useCustomPresets());
    expect(result.current.presets).toHaveLength(1);

    const conflicting = makePreset({
      id: localPreset.id,
      label: 'Überschreibversuch aus Import',
      model: 'Remote-100',
    });
    const brandNew = makePreset({
      id: 'imported-bat-2',
      label: 'Neue Import-Batterie',
      model: 'Remote-300',
    });

    act(() => {
      mergeCustomPresetsIntoLibrary([conflicting, brandNew]);
    });

    expect(result.current.presets).toHaveLength(2);
    expect(result.current.presets.find((p) => p.id === localPreset.id)?.label).toBe('Meine lokale Batterie');
    expect(result.current.presets.find((p) => p.id === localPreset.id)?.model).toBe('Local-280');
    expect(result.current.presets.find((p) => p.id === 'imported-bat-2')?.label).toBe('Neue Import-Batterie');
  });

  it('skips storage writes and extra re-renders for empty or duplicate-only merges', () => {
    const existing = makePreset({ id: 'existing-bat-1', label: 'Bestehende Batterie' });
    mergeCustomPresetsIntoLibrary([existing]);

    let renderCount = 0;
    const { result } = renderHook(() => {
      renderCount += 1;
      return useCustomPresets();
    });
    expect(renderCount).toBe(1);
    expect(result.current.presets).toHaveLength(1);

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    act(() => {
      mergeCustomPresetsIntoLibrary([]);
      mergeCustomPresetsIntoLibrary([
        makePreset({ id: 'existing-bat-1', label: 'Duplikat mit anderem Namen' }),
      ]);
    });

    expect(setItemSpy).not.toHaveBeenCalled();
    expect(renderCount).toBe(1);
    expect(result.current.presets[0]?.label).toBe('Bestehende Batterie');
  });

  it('continues to sync active subscribers on cross-tab window storage events', () => {
    const { result } = renderHook(() => useCustomPresets());
    expect(result.current.presets).toEqual([]);

    const remotePreset = makePreset({ id: 'cross-tab-bat-1', label: 'Anderer Tab Batterie' });
    const serialized = JSON.stringify([remotePreset]);
    window.localStorage.setItem(CUSTOM_PRESETS_STORAGE_KEY, serialized);

    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: CUSTOM_PRESETS_STORAGE_KEY,
          newValue: serialized,
        })
      );
    });

    expect(result.current.presets).toHaveLength(1);
    expect(result.current.presets[0]?.id).toBe('cross-tab-bat-1');
  });
});
