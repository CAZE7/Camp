/**
 * Single-Flight und Schutz vor verspäteten Rehydrationen (Storage-Recovery).
 *
 * Die Rehydration läuft hier ÜBER EIN ECHTES ASYNCHRONES Promise: Ein Gate-Speicher hält jedes
 * Lesen an, bis der Test es freigibt. Dadurch sind Zwischenzustände (laufende Recovery,
 * Nutzeränderungen während der Recovery) beobachtbar — ohne Sleep.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createJSONStorage } from 'zustand/middleware';
import type { StateStorage } from 'zustand/middleware';
import { PLANNER_STORAGE_KEY } from '../lib/storageKeys';
import type { PlannerState } from './slices/types';

/** Gesicherte Planstände dieses Schlüssels aus dem Session-Speicher (Rohzugriff, ohne Adapter). */
const recoveryEntries = (): Array<{ key: string; value: string }> => {
  const raw = window.sessionStorage.getItem('elektroplaner-planner-recovery-v1');
  if (raw === null) return [];
  return (JSON.parse(raw) as Array<{ key: string; value: string }>).filter((entry) => entry.key === KEY);
};

const KEY = PLANNER_STORAGE_KEY;

function planJson(nodeId: string): string {
  return JSON.stringify({
    state: {
      viewMode: 'electric',
      nodes: [{ id: nodeId, type: 'battery', position: { x: 0, y: 0 }, data: {} }],
      edges: [],
      waterNodes: [],
      waterEdges: [],
    },
    version: 1,
  });
}

type Pending = { resolve: (value: string | null) => void; reject: (error: Error) => void };

/** Gate-Speicher: Lesevorgänge bleiben offen, bis der Test sie freigibt. */
function createGate() {
  const open: Pending[] = [];
  let reads = 0;
  const storage: StateStorage = {
    getItem: (name) =>
      new Promise<string | null>((resolve, reject) => {
        reads += 1;
        open.push({ resolve, reject });
        void name;
      }),
    setItem: () => undefined,
    removeItem: () => undefined,
  };
  return {
    storage,
    get reads() {
      return reads;
    },
    get open() {
      return open.length;
    },
    /** Gibt den ältesten offenen Lesevorgang mit dem AKTUELLEN localStorage-Wert frei. */
    release() {
      const next = open.shift();
      if (!next) throw new Error('kein offener Lesevorgang');
      next.resolve(window.localStorage.getItem(KEY));
    },
    fail() {
      const next = open.shift();
      if (!next) throw new Error('kein offener Lesevorgang');
      next.reject(new Error('Lesen blockiert (asynchron)'));
    },
  };
}

/** Lässt ausstehende Promise-Reaktionen (Microtasks) ablaufen. Kein Timer. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

let readFailures = 0;
// Original sichern, bevor der Spy installiert wird.
// eslint-disable-next-line @typescript-eslint/unbound-method
const originalGet = Storage.prototype.getItem;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  window.localStorage.clear();
  window.sessionStorage.clear();
  readFailures = 0;
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key: string) {
    if (this === window.localStorage && key === KEY && readFailures > 0) {
      readFailures -= 1;
      throw new Error('Lesen blockiert');
    }
    return originalGet.call(this, key);
  });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/**
 * Lädt Store und Adapter. Das initiale Lesen schlägt einmal fehl (Recovery steht an).
 * Danach hängt der Gate-Speicher an den Store; nur die Rehydration nutzt ihn.
 */
async function setup(initialPlan: string) {
  window.localStorage.setItem(KEY, initialPlan);
  readFailures = 1;
  const { usePlannerStore, recoverPlannerFromStorage } = await import('./usePlannerStore');
  const gate = createGate();
  usePlannerStore.persist.setOptions({ storage: createJSONStorage(() => gate.storage) });
  return { store: usePlannerStore, recover: recoverPlannerFromStorage, gate };
}

const nodeIds = (store: { getState: () => { nodes: Array<{ id: string }> } }) =>
  store.getState().nodes.map((node) => node.id);

describe('Recovery-Single-Flight (asynchrone Rehydration)', () => {
  it('zwei Benachrichtigungen während einer laufenden Rehydration lösen genau einen Nachlauf aus', async () => {
    const { store, recover, gate } = await setup(planJson('gespeichert'));
    // Lesefehler beim Start: die Recovery-Benachrichtigung kommt vom Adapter (kein Gate beteiligt).
    expect(nodeIds(store)).toEqual([]);

    const first = recover();
    expect(gate.reads).toBe(1);
    const second = recover();
    const third = recover();
    // Während der laufenden Rehydration startet kein paralleler Lesevorgang.
    expect(gate.reads).toBe(1);
    expect(gate.open).toBe(1);

    gate.release();
    await settle();
    // Genau ein Nachlauf für die beiden zusätzlichen Benachrichtigungen. Der Versuch endet
    // erst nach diesem Nachlauf, daher wird er erst danach abgewartet.
    expect(gate.reads).toBe(2);
    gate.release();
    await Promise.all([first, second, third]);
    await settle();
    expect(gate.reads).toBe(2);
    expect(gate.open).toBe(0);
    expect(nodeIds(store)).toEqual(['gespeichert']);
  });

  it('eine weitere Benachrichtigung nach abgeschlossener Rehydration löst eine neue aus', async () => {
    const { store, recover, gate } = await setup(planJson('erster'));
    const first = recover();
    gate.release();
    await first;
    await settle();
    expect(nodeIds(store)).toEqual(['erster']);

    window.localStorage.setItem(KEY, planJson('zweiter'));
    const second = recover();
    expect(gate.reads).toBe(2);
    gate.release();
    await second;
    await settle();
    expect(nodeIds(store)).toEqual(['zweiter']);
  });

  it('nach fehlgeschlagener Rehydration setzt der Guard zurück und die nächste Benachrichtigung lädt erneut', async () => {
    const { store, recover, gate } = await setup(planJson('gespeichert'));
    const failed = recover();
    gate.fail();
    await failed;
    await settle();
    // Der Fehlversuch hat nichts angewendet und den Guard nicht blockiert.
    expect(nodeIds(store)).toEqual([]);

    const retry = recover();
    expect(gate.reads).toBe(2);
    gate.release();
    await retry;
    await settle();
    expect(nodeIds(store)).toEqual(['gespeichert']);
  });

  it('mehrere schnell aufeinanderfolgende Recoveries ergeben höchstens einen Nachlauf und den neuesten Stand', async () => {
    const { store, recover, gate } = await setup(planJson('alt'));
    const runs = [recover(), recover(), recover(), recover(), recover()];
    window.localStorage.setItem(KEY, planJson('neu'));
    expect(gate.reads).toBe(1);
    gate.release();
    await settle();
    expect(gate.reads).toBe(2);
    gate.release();
    await Promise.all(runs);
    await settle();
    expect(gate.reads).toBe(2);
    expect(nodeIds(store)).toEqual(['neu']);
  });

  it('Benutzeränderungen während einer laufenden Recovery werden nicht überschrieben; der gelesene Plan wird gesichert', async () => {
    const { store, recover, gate } = await setup(planJson('gespeichert'));
    const run = recover();

    // Der Nutzer arbeitet, während die Rehydration noch aussteht.
    store.setState({
      nodes: [{ id: 'nutzer', type: 'battery', position: { x: 5, y: 5 }, data: {} }],
    });

    gate.release();
    await run;
    await settle();

    // Die Nutzeränderung bleibt erhalten.
    expect(nodeIds(store)).toEqual(['nutzer']);
    // Der gelesene Plan ist als Wiederherstellung gesichert (kein stiller Verlust).
    const { readPlannerRecoverySnapshots } = await import('./storage');
    const saved = readPlannerRecoverySnapshots().filter((entry) => entry.key === KEY);
    expect(saved.some((entry) => entry.value.includes('"gespeichert"'))).toBe(true);
  });

  it('ohne Nutzeränderung wird der gespeicherte Plan wie bisher angewendet', async () => {
    const { store, recover, gate } = await setup(planJson('gespeichert'));
    const run = recover();
    gate.release();
    await run;
    await settle();
    expect(nodeIds(store)).toEqual(['gespeichert']);
  });
});

describe('Recovery: nur tatsächliche Planänderungen zählen', () => {
  const edgeFixture = [{ id: 'kante-nutzer', source: 'a', target: 'b' }];
  const selectionFixture = [{ id: 'auswahl' }];

  it('1. der gespeicherte Plan wird geladen, obwohl sich während der Recovery nur selectedNodes ändern', async () => {
    const { store, recover, gate } = await setup(planJson('gespeichert'));
    const run = recover();
    store.setState({
      selectedNodes: selectionFixture as unknown as PlannerState['selectedNodes'],
    });
    gate.release();
    await run;
    await settle();
    expect(nodeIds(store)).toEqual(['gespeichert']);
    expect(recoveryEntries()).toHaveLength(0);
  });

  it('2. der gespeicherte Plan wird geladen, obwohl sich ein nicht persistierter Overlay-Zustand ändert', async () => {
    const { store, recover, gate } = await setup(planJson('gespeichert'));
    const run = recover();
    store.setState({ overlay: { id: 'help' }, focusMode: true, plannerErrors: [] });
    gate.release();
    await run;
    await settle();
    expect(nodeIds(store)).toEqual(['gespeichert']);
    expect(store.getState().overlay).toEqual({ id: 'help' });
    expect(recoveryEntries()).toHaveLength(0);
  });

  it('3. eine tatsächliche Änderung von nodes während der Recovery bleibt erhalten', async () => {
    const { store, recover, gate } = await setup(planJson('gespeichert'));
    const run = recover();
    store.setState({
      nodes: [{ id: 'nutzer-knoten', type: 'battery', position: { x: 1, y: 1 }, data: {} }],
    });
    gate.release();
    await run;
    await settle();
    expect(nodeIds(store)).toEqual(['nutzer-knoten']);
    expect(recoveryEntries().some((entry) => entry.value.includes('"gespeichert"'))).toBe(true);
  });

  it('4. eine tatsächliche Änderung von edges während der Recovery bleibt erhalten', async () => {
    const { store, recover, gate } = await setup(planJson('gespeichert'));
    const run = recover();
    store.setState({ edges: edgeFixture as unknown as PlannerState['edges'] });
    gate.release();
    await run;
    await settle();
    expect(store.getState().edges.map((edge) => edge.id)).toEqual(['kante-nutzer']);
    expect(recoveryEntries().some((entry) => entry.value.includes('"gespeichert"'))).toBe(true);
  });

  it('5. Nutzeränderung und mehrere Recovery-Benachrichtigungen gleichzeitig: Änderung bleibt, ein Nachlauf', async () => {
    const { store, recover, gate } = await setup(planJson('gespeichert'));
    const runs = [recover(), recover()];
    store.setState({
      nodes: [{ id: 'nutzer-knoten', type: 'battery', position: { x: 1, y: 1 }, data: {} }],
    });
    runs.push(recover());
    gate.release();
    await settle();
    expect(gate.reads).toBe(2);
    gate.release();
    await Promise.all(runs);
    await settle();
    expect(gate.reads).toBe(2);
    expect(nodeIds(store)).toEqual(['nutzer-knoten']);
  });

  it('7. eine reine DOM-Messung (width/height) an einem Knoten ist keine Planänderung', async () => {
    const { store, recover, gate } = await setup(planJson('gespeichert'));
    // Der Knoten existiert schon bei Beginn der Recovery; nur seine Messwerte ändern sich danach.
    store.setState({
      nodes: [
        { id: 'gespeichert', type: 'battery', position: { x: 0, y: 0 }, data: {} },
      ] as unknown as PlannerState['nodes'],
    });
    const run = recover();
    store.setState({
      nodes: [
        {
          id: 'gespeichert',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {},
          width: 240,
          height: 96,
          measured: { width: 240, height: 96 },
        },
      ] as unknown as PlannerState['nodes'],
    });
    gate.release();
    await run;
    await settle();
    expect(nodeIds(store)).toEqual(['gespeichert']);
    expect(recoveryEntries()).toHaveLength(0);
  });

  it('8. eine Darstellungsänderung des Nutzers (viewMode) während der Recovery bleibt, ohne Sicherung', async () => {
    const { store, recover, gate } = await setup(planJson('gespeichert'));
    const run = recover();
    store.setState({ viewMode: 'water' } as Partial<PlannerState>);
    gate.release();
    await run;
    await settle();
    expect(store.getState().viewMode).toBe('water');
    expect(nodeIds(store)).toEqual(['gespeichert']);
    expect(recoveryEntries()).toHaveLength(0);
  });

  it('6. reine UI-Änderungen erzeugen keine unnötige Recovery-Sicherung', async () => {
    const { store, recover, gate } = await setup(planJson('gespeichert'));
    const run = recover();
    store.setState({
      selectedNodes: selectionFixture as unknown as PlannerState['selectedNodes'],
      overlay: { id: 'menu', key: 'datei' },
      focusMode: true,
      plannerErrors: [],
    });
    gate.release();
    await run;
    await settle();
    expect(recoveryEntries()).toHaveLength(0);
    expect(nodeIds(store)).toEqual(['gespeichert']);
  });
});
