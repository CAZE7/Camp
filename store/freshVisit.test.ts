import { afterEach, describe, expect, it, vi } from 'vitest';

import { LEGACY_PLANNER_STORAGE_KEY, PLANNER_STORAGE_KEY } from '../lib/storageKeys';
import { forgetAuxiliaryBrowserStorage, plannerStorageState } from './freshVisit';

/**
 * Review-Fund2: Ein Lesefehler des Planer-Speichers darf NICHT wie
 * „Speicher leer" behandelt werden — nur ein nachweisbarer Leerstand
 * darf die Hilfsspeicher der Origin (IndexedDB, Cache, Service Worker)
 * löschen.
 */
describe('plannerStorageState', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("liefert 'present', wenn der Planer-Schlüssel existiert", () => {
    window.localStorage.setItem(PLANNER_STORAGE_KEY, '{"state":{}}');
    expect(plannerStorageState()).toBe('present');
  });

  it("liefert 'present' auch nur über den Legacy-Schlüssel", () => {
    window.localStorage.setItem(LEGACY_PLANNER_STORAGE_KEY, '{}');
    expect(plannerStorageState()).toBe('present');
  });

  it("liefert 'empty', wenn beide Schlüssel nachweisbar fehlen", () => {
    expect(plannerStorageState()).toBe('empty');
  });

  it("liefert 'error' bei einem Lesefehler statt 'empty' (Review-Fund2)", () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    expect(plannerStorageState()).toBe('error');
  });
});

describe('forgetAuxiliaryBrowserStorage (nur bei bestätigtem Aufruf)', () => {
  type AuxFakes = {
    cachesKeys: ReturnType<typeof vi.fn>;
    cachesDelete: ReturnType<typeof vi.fn>;
    databases: ReturnType<typeof vi.fn>;
    deleteDatabase: ReturnType<typeof vi.fn>;
    getRegistrations: ReturnType<typeof vi.fn>;
  };

  function installAuxFakes(): AuxFakes {
    const cachesKeys = vi.fn().mockResolvedValue(['plans-cache']);
    const cachesDelete = vi.fn().mockResolvedValue(true);
    const databases = vi.fn().mockResolvedValue([{ name: 'plans-db' }, { name: '' }]);
    const deleteDatabase = vi.fn().mockImplementation(() => {
      const request: {
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
        onblocked: (() => void) | null;
      } = { onsuccess: null, onerror: null, onblocked: null };
      // Die Handler werden erst nach der Rückgabe gesetzt (so liest es
      // freshVisit.ts) — der Abschuss kommt deshalb als Microtask.
      queueMicrotask(() => request.onsuccess?.());
      return request;
    });
    const unregister = vi.fn().mockResolvedValue(true);
    const getRegistrations = vi.fn().mockResolvedValue([{ unregister }]);

    Object.defineProperty(window, 'caches', {
      value: { keys: cachesKeys, delete: cachesDelete },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(window, 'indexedDB', {
      value: { databases, deleteDatabase },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { getRegistrations },
      configurable: true,
      writable: true,
    });

    return { cachesKeys, cachesDelete, databases, deleteDatabase, getRegistrations };
  }

  function removeAuxFakes(): void {
    Reflect.deleteProperty(window, 'caches');
    Reflect.deleteProperty(window, 'indexedDB');
    Reflect.deleteProperty(navigator, 'serviceWorker');
  }

  afterEach(() => {
    removeAuxFakes();
    vi.restoreAllMocks();
  });

  it('löscht Caches, IndexedDB und Service Worker — der Leerstand ist bestätigt', async () => {
    const fakes = installAuxFakes();

    await forgetAuxiliaryBrowserStorage();

    expect(fakes.cachesKeys).toHaveBeenCalledTimes(1);
    expect(fakes.cachesDelete).toHaveBeenCalledWith('plans-cache');
    // Nur Datenbanken mit Namen werden gelöscht (Guard in freshVisit.ts).
    expect(fakes.deleteDatabase).toHaveBeenCalledTimes(1);
    expect(fakes.deleteDatabase).toHaveBeenCalledWith('plans-db');
    expect(fakes.getRegistrations).toHaveBeenCalledTimes(1);
  });

  it('schlägt ohne Hilfsspeicher nicht fehl (Legacy-Browser ohne Cache/IDB/SW)', async () => {
    await expect(forgetAuxiliaryBrowserStorage()).resolves.toBeUndefined();
  });
});
