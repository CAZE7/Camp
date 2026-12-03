/**
 * Integrationstest des Recovery-Vertrags mit ECHTER Adapter-Logik.
 *
 * Ablauf: initialer Lesefehler → erfolgreicher späterer Leseversuch → asynchron verzögerte
 * Rehydration → Nutzeränderung während dieses Vorgangs → `sessionStorage` schlägt fehl →
 * Debounce-Flush. Nur das Warten auf die Rehydration ist ein Gate (kein Mock-Speicher, dessen
 * `setItem` nichts tut): Das Gate leitet jeden Zugriff an den echten Planer-Adapter weiter.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createJSONStorage } from 'zustand/middleware';
import type { StateStorage } from 'zustand/middleware';
import { PLANNER_STORAGE_KEY } from '../lib/storageKeys';

const KEY = PLANNER_STORAGE_KEY;

const planJson = (nodeId: string) =>
  JSON.stringify({
    state: {
      viewMode: 'electric',
      nodes: [{ id: nodeId, type: 'battery', position: { x: 0, y: 0 }, data: {} }],
      edges: [],
      waterNodes: [],
      waterEdges: [],
    },
    version: 1,
  });

let localReadFailures = 0;
let sessionWriteFails = false;
// eslint-disable-next-line @typescript-eslint/unbound-method
const originalGet = Storage.prototype.getItem;
// eslint-disable-next-line @typescript-eslint/unbound-method
const originalSet = Storage.prototype.setItem;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  window.localStorage.clear();
  window.sessionStorage.clear();
  localReadFailures = 0;
  sessionWriteFails = false;
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key: string) {
    if (this === window.localStorage && key === KEY && localReadFailures > 0) {
      localReadFailures -= 1;
      throw new Error('Lesen blockiert');
    }
    return originalGet.call(this, key);
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
    this: Storage,
    key: string,
    value: string
  ) {
    if (this === window.sessionStorage && sessionWriteFails) {
      const error = new Error('Speicher voll');
      error.name = 'QuotaExceededError';
      throw error;
    }
    return originalSet.call(this, key, value);
  });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Ein Gate über dem ECHTEN Adapter: Lesevorgänge der Rehydration warten auf `release()`. */
async function createGatedAdapterStorage() {
  const adapter = (await import('./storage')).plannerDebouncedStorage;
  const open: Array<() => void> = [];
  const gated: StateStorage = {
    getItem: (name) =>
      new Promise<string | null>((resolve, reject) => {
        open.push(() => {
          try {
            resolve(adapter.getItem(name));
          } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)));
          }
        });
      }),
    setItem: (name, value) => adapter.setItem(name, value),
    removeItem: (name) => adapter.removeItem(name),
  };
  return {
    gated,
    get pending() {
      return open.length;
    },
    release() {
      const next = open.shift();
      if (!next) throw new Error('kein wartender Lesevorgang');
      next();
    },
  };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

describe('Recovery-Vertrag mit echtem Adapter', () => {
  it('Nutzerstand bleibt, der gespeicherte Plan wird nicht ungesichert überschrieben, Recovery schließt nach Wiederherstellung ab', async () => {
    const stored = planJson('gespeichert');
    window.localStorage.setItem(KEY, stored);

    // 1. Initialer Lesefehler: der Store startet leer, der Adapter plant ein Wiederlesen.
    localReadFailures = 1;
    const storeModule = await import('./usePlannerStore');
    const storage = await import('./storage');
    const store = storeModule.usePlannerStore;
    expect(store.getState().nodes).toEqual([]);

    // Die Rehydration läuft ab jetzt asynchron über das Gate (echter Adapter dahinter).
    const gate = await createGatedAdapterStorage();
    store.persist.setOptions({ storage: createJSONStorage(() => gate.gated) });

    // 2. Späterer erfolgreicher Leseversuch des Adapters → Recovery → asynchrone Rehydration.
    vi.advanceTimersByTime(1_000);
    expect(gate.pending).toBe(1);

    // 4. Nutzeränderung während dieses Vorgangs (landet über das Gate im echten Adapter).
    store.setState({
      nodes: [{ id: 'nutzer', type: 'battery', position: { x: 5, y: 5 }, data: {} }],
    });

    // 5. Die Sicherung im Session-Speicher schlägt fehl.
    sessionWriteFails = true;

    // 3. Die verzögerte Rehydration kommt an: der gespeicherte Plan wird nicht übernommen.
    gate.release();
    await settle();
    expect(store.getState().nodes.map((node) => node.id)).toEqual(['nutzer']);

    // 6. Debounce-Flush läuft: der einzige gespeicherte Stand darf NICHT überschrieben werden.
    vi.advanceTimersByTime(200);
    expect(window.localStorage.getItem(KEY)).toBe(stored);

    // Ehrlich: keine erfolgreiche Recovery, und nichts ist als gesichert gemeldet.
    const failures = storage.listSaveFailures();
    expect(failures.length).toBeGreaterThan(0);
    expect(failures.every((failure) => failure.recoverable === false)).toBe(true);
    expect(failures.some((failure) => failure.kind === 'conflict')).toBe(true);
    expect(storage.readPlannerRecoverySnapshots().some((entry) => entry.key === KEY)).toBe(false);

    // Nutzerstand bleibt im Arbeitsspeicher erhalten, während weiterhin nichts überschrieben wird.
    vi.advanceTimersByTime(5_000);
    expect(window.localStorage.getItem(KEY)).toBe(stored);
    expect(store.getState().nodes.map((node) => node.id)).toEqual(['nutzer']);

    // Die Sicherung funktioniert wieder: der Vorgang schließt kontrolliert ab.
    sessionWriteFails = false;
    vi.advanceTimersByTime(60_000);

    const secured = storage.readPlannerRecoverySnapshots().filter((entry) => entry.key === KEY);
    expect(secured.some((entry) => entry.value.includes('"gespeichert"'))).toBe(true);
    expect(window.localStorage.getItem(KEY)).toContain('"nutzer"');
    expect(storage.listSaveFailures()).toEqual([]);
  });
});
