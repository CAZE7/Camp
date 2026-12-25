/**
 * AP-2: Scheitert das initiale Rehydrieren, wird kontrolliert genau einmal neu geladen —
 * ohne parallele Rehydrationen und ohne dass ein leerer Startzustand den Plan überschreibt.
 * Die Lese-Zugriffe laufen über den echten Store und Adapter (kein Sleep).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PLANNER_STORAGE_KEY } from '../lib/storageKeys';
import { PLANNER_STORAGE_VERSION } from './slices/persistence';

const KEY = PLANNER_STORAGE_KEY;
const stored = JSON.stringify({
  state: {
    viewMode: 'electric',
    nodes: [{ id: 'gespeichert', type: 'battery', position: { x: 0, y: 0 }, data: {} }],
    edges: [],
    waterNodes: [],
    waterEdges: [],
  },
  version: PLANNER_STORAGE_VERSION,
});

// Original sichern, bevor der Spy installiert wird. Der Aufruf erfolgt später mit `call(target)`.
// eslint-disable-next-line @typescript-eslint/unbound-method
const originalGet = Storage.prototype.getItem;
let readFailures = 0;
let readCalls = 0;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  window.localStorage.clear();
  window.sessionStorage.clear();
  readFailures = 0;
  readCalls = 0;
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key: string) {
    if (this === window.localStorage && key === KEY) {
      readCalls += 1;
      if (readFailures > 0) {
        readFailures -= 1;
        throw new Error('Lesen blockiert');
      }
    }
    return originalGet.call(this, key);
  });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function loadModules() {
  const storageModule = await import('./storage');
  const storeModule = await import('./usePlannerStore');
  return { storage: storageModule, store: storeModule.usePlannerStore };
}

describe('AP-2 initiale Rehydration', () => {
  it('scheitert das Lesen, bleibt der Store leer, überschreibt den Plan nicht und lädt nach Erholung genau einmal neu', async () => {
    window.localStorage.setItem(KEY, stored);
    readFailures = 1;
    const { storage, store } = await loadModules();

    // Der Fehler ist sichtbar, der Plan im Speicher unangetastet.
    expect(store.persist.hasHydrated()).toBe(false);
    expect(storage.getSaveFailure()).toMatchObject({ kind: 'read', retrying: true });
    expect(window.localStorage.getItem(KEY)).toBe(stored);

    // Kontrollierter Wiederholungsversuch (1 s): genau ein Lesen des Adapters + ein Rehydrieren.
    const before = readCalls;
    vi.advanceTimersByTime(1_000);
    expect(readCalls - before).toBe(2);
    expect(store.persist.hasHydrated()).toBe(true);
    expect(store.getState().nodes.map((node) => node.id)).toEqual(['gespeichert']);
    expect(storage.listSaveFailures()).toEqual([]);
    expect(window.localStorage.getItem(KEY)).toBe(stored);
  });

  it('ein Nutzerstand vor dem erfolgreichen Lesen überschreibt den Plan nicht und wird gesichert', async () => {
    window.localStorage.setItem(KEY, stored);
    readFailures = 1;
    const { storage, store } = await loadModules();

    // Der Nutzer fügt vor dem erfolgreichen Lesen einen Knoten hinzu (echte Planarbeit).
    store.setState({
      nodes: [{ id: 'nutzer', type: 'battery', position: { x: 10, y: 10 }, data: {} }],
    });
    vi.advanceTimersByTime(1_000);

    // Gespeicherter Plan gewinnt; der eigene Stand ist nachweislich gesichert.
    expect(store.getState().nodes.map((node) => node.id)).toEqual(['gespeichert']);
    expect(window.localStorage.getItem(KEY)).toBe(stored);
    const recovered = storage.readPlannerRecoverySnapshots();
    expect(recovered.map((entry) => entry.value).join('|')).toContain('"id":"nutzer"');
    expect(storage.getSaveFailure()).toMatchObject({ kind: 'conflict', recoverable: true });
  });
  it('ein leerer Startzustand vor dem erfolgreichen Lesen überschreibt den gespeicherten Plan nie', async () => {
    window.localStorage.setItem(KEY, stored);
    readFailures = 1;
    const { storage, store } = await loadModules();

    // Nur eine Ansichtsänderung auf dem leeren Startzustand — keine Planarbeit.
    store.setState({ viewMode: 'water' });
    vi.advanceTimersByTime(1_000);

    expect(window.localStorage.getItem(KEY)).toBe(stored);
    expect(store.getState().nodes.map((node) => node.id)).toEqual(['gespeichert']);
    expect(storage.readPlannerRecoverySnapshots()).toEqual([]);
    expect(storage.listSaveFailures()).toEqual([]);
  });
  it('ein manuelles Rehydrieren nach Lesefehler sichert den Nutzerstand, bevor der Plan geladen wird', async () => {
    window.localStorage.setItem(KEY, stored);
    readFailures = 1;
    const { storage, store } = await loadModules();

    store.setState({
      nodes: [{ id: 'nutzer', type: 'battery', position: { x: 10, y: 10 }, data: {} }],
    });
    // Ein Rehydrieren (z. B. durch einen anderen Aufrufer) gelingt, bevor der Adapter-Retry lief.
    void store.persist.rehydrate();

    expect(store.getState().nodes.map((node) => node.id)).toEqual(['gespeichert']);
    expect(window.localStorage.getItem(KEY)).toBe(stored);
    expect(
      storage
        .readPlannerRecoverySnapshots()
        .map((entry) => entry.value)
        .join('|')
    ).toContain('"id":"nutzer"');
  });
});
