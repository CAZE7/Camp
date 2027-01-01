import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { createUiSlice } from './slices/uiSlice';
import { createGraphSlice } from './slices/graphSlice';
import {
  migratePlannerPersisted,
  normalizeLegacyChargerEdges,
  persistOptions,
  PLANNER_STORAGE_VERSION,
  stripNodeMeasurement,
} from './slices/persistence';
import type { PlannerState } from './slices/types';
import type { PersistStorage, StorageValue } from 'zustand/middleware';
import {
  plannerDebouncedStorage,
  retainExternalValue,
  scheduleDeferredWrite,
  subscribePlannerStorageReadRecovered,
  writePlannerRecovery,
} from './storage';
import { sameValue } from './persistedSnapshot';
import { removePlannerRecoverySnapshot, type PlannerRecoveryEntry } from './storage';
import { selectPlannerCapabilities } from './plannerCapabilities';
import { isReadOnlyPersistenceSuppressed } from './readOnlyPersistenceGuard';
import { LEGACY_PLANNER_STORAGE_KEY, PLANNER_STORAGE_KEY, withLegacyTakeover } from '../lib/storageKeys';

/**
 * Planner-Store — Komposition aus Zustand-Slices (M6-5).
 *
 * Die öffentliche Schnittstelle (usePlannerStore, getDerivedSystemState,
 * plannerGraphSignature) ist unverändert; die Implementierung liegt in:
 *
 *   store/slices/types.ts        PlannerState + GraphSnapshot + Slice-Typ
 *   store/slices/uiSlice.ts      Ansicht, Panels, Saison, Selektions-Flags
 *   store/slices/graphSlice.ts   Graph, Auto-Wire, Layout, History
 *   store/slices/graphInternals.ts  Caches/Helper des Graph-Slices
 *   store/slices/persistence.ts  localStorage-Vertrag (Version/Migration)
 *
 * Persist wird bewusst hier (und nicht pro Slice) angewendet: Der gespeicherte
 * Stand ist EIN Dokument ('elektroplaner-planner-v1') mit gemeinsamen Versionsschritt.
 * Zwei persistierte Slices würden zwei Versionspläne bedeuten, die bei
 * Migrationen gegen einander laufen können.
 */
/**
 * Felder des Plans. Eine Änderung hier ist eine Planänderung: Der gelesene Stand wird gesichert,
 * der Nutzerstand bleibt. Ausschließlich persistierte Felder; Auswahl, Overlay und Meldungen sind
 * nicht gespeichert und zählen nie.
 */
export const PLAN_FIELDS = [
  'nodes',
  'edges',
  'waterNodes',
  'waterEdges',
  'season',
  'energyBalanceRegionId',
  'energyBalanceMonth',
  'vehicleTemplateId',
] as const;
/**
 * Persistierte Darstellungsfelder. Eine Änderung hier löst KEINE Sicherung aus. Der gespeicherte
 * Wert gilt, außer der Nutzer hat genau dieses Feld während der Recovery geändert.
 */
export const PREFERENCE_FIELDS = [
  'viewMode',
  'isSidebarOpen',
  'isInspectorOpen',
  'backboneGrouping',
  'guidedMode',
  'detailLevel',
] as const;

/** Ein Rehydrier-Versuch nach Lesefehler. `rawRead` ist der gelesene Rohstring des Plans. */
type RecoveryAttempt = { startedFrom: PlannerState; rawRead: string | null | undefined };
let recoveryAttempt: RecoveryAttempt | null = null;

/**
 * Persistierte Sicht eines Zustands: exakt das, was `partialize` schreibt. Gemessene DOM-Größen
 * (`stripNodeMeasurement`) und nicht persistierte Felder fallen hier heraus. Der Recovery-Vergleich
 * darf nur diese Sicht vergleichen, sonst gälte eine reine Messung als Planänderung.
 */
function persistedView(state: PlannerState): Partial<PlannerState> {
  const partialize = persistOptions.partialize;
  if (!partialize) throw new Error('persistOptions.partialize fehlt: Recovery-Vergleich nicht möglich');
  return partialize(state);
}

function pick<K extends keyof PlannerState>(state: Partial<PlannerState>, keys: readonly K[]) {
  return Object.fromEntries(keys.map((key) => [key, state[key]]));
}

const PERSISTED_FIELDS = [...PLAN_FIELDS, ...PREFERENCE_FIELDS] as const;

function pickPersistedReferences(state: PlannerState): Partial<PlannerState> {
  return {
    viewMode: state.viewMode,
    season: state.season,
    energyBalanceRegionId: state.energyBalanceRegionId,
    energyBalanceMonth: state.energyBalanceMonth,
    vehicleTemplateId: state.vehicleTemplateId,
    nodes: state.nodes,
    edges: state.edges,
    waterNodes: state.waterNodes,
    waterEdges: state.waterEdges,
    isSidebarOpen: state.isSidebarOpen,
    isInspectorOpen: state.isInspectorOpen,
    backboneGrouping: state.backboneGrouping,
    guidedMode: state.guidedMode,
    detailLevel: state.detailLevel,
  };
}

const GRAPH_ARRAY_FIELDS = new Set<keyof PlannerState>(['nodes', 'edges', 'waterNodes', 'waterEdges']);

function sameElementsIgnoringSelection(
  prev: readonly Record<string, unknown>[],
  next: readonly Record<string, unknown>[]
): boolean {
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i++) {
    const a = prev[i];
    const b = next[i];
    if (Object.is(a, b)) continue;
    if (!a || !b) return false;
    for (const key of Object.keys(a)) {
      if (key === 'selected') continue;
      if (!Object.is(a[key], b[key])) return false;
    }
    for (const key of Object.keys(b)) {
      if (key === 'selected') continue;
      if (!(key in a) && b[key] !== undefined) return false;
    }
  }
  return true;
}

function samePersistedReferences(prev: Partial<PlannerState>, next: Partial<PlannerState>): boolean {
  for (const field of PERSISTED_FIELDS) {
    const prevValue = prev[field];
    const nextValue = next[field];
    if (Object.is(prevValue, nextValue)) continue;
    if (
      GRAPH_ARRAY_FIELDS.has(field) &&
      Array.isArray(prevValue) &&
      Array.isArray(nextValue) &&
      sameElementsIgnoringSelection(
        prevValue as readonly Record<string, unknown>[],
        nextValue as readonly Record<string, unknown>[]
      )
    ) {
      continue;
    }
    return false;
  }
  return true;
}

function serializePersistedValue(value: StorageValue<Partial<PlannerState>>): string {
  const { state, version } = value;
  const strippedState: Partial<PlannerState> = {
    ...state,
    ...(state.nodes ? { nodes: state.nodes.map(stripNodeMeasurement) } : {}),
    ...(state.waterNodes ? { waterNodes: state.waterNodes.map(stripNodeMeasurement) } : {}),
  };
  return JSON.stringify({ state: strippedState, version });
}

const legacyStorage = withLegacyTakeover(
  plannerDebouncedStorage,
  PLANNER_STORAGE_KEY,
  LEGACY_PLANNER_STORAGE_KEY
);

/**
 * Eigener `PersistStorage`-Adapter für den Planer:
 * - Rohwert-Erfassung beim Lesen (`recoveryAttempt.rawRead`) bleibt byte-genau erhalten.
 * - Ephemere UI-Updates (alle 11 persistierten Feldreferenzen unverändert) werden in O(1)
 *   übersprungen, ohne Klonen, `JSON.stringify` oder Timer.
 * - `stripNodeMeasurement` und `JSON.stringify` laufen erst beim Debounce- oder Lifecycle-Flush.
 */
function createPlannerPersistStorage() {
  let lastPersisted: { state: Partial<PlannerState>; version: number | undefined } | null = null;

  const parseRaw = (raw: string | null | undefined): StorageValue<Partial<PlannerState>> | null => {
    if (raw === null || raw === undefined) return null;
    const parsed = JSON.parse(raw) as StorageValue<Partial<PlannerState>>;
    if (parsed && parsed.version !== PLANNER_STORAGE_VERSION) {
      // Version unterscheidet sich: Migration muss anschließend schreiben dürfen.
      lastPersisted = null;
    }
    return parsed;
  };

  const storage: PersistStorage<Partial<PlannerState>> = {
    getItem: (name) => {
      const read = legacyStorage.getItem(name);
      // zustand ≥ 5.1 erlaubt jedes Thenable (`PromiseLike`), nicht nur `Promise`:
      // `instanceof Promise` ließe es als vermeintlichen Rohstring durchfallen.
      if (typeof read === 'object' && read !== null) {
        return read.then((value) => {
          if (name === PLANNER_STORAGE_KEY && recoveryAttempt) {
            recoveryAttempt.rawRead = value;
          }
          return parseRaw(value);
        });
      }
      if (name === PLANNER_STORAGE_KEY && recoveryAttempt) {
        recoveryAttempt.rawRead = read;
      }
      return parseRaw(read);
    },
    setItem: (name, value) => {
      if (name === PLANNER_STORAGE_KEY && isReadOnlyPersistenceSuppressed()) {
        return;
      }
      if (
        name === PLANNER_STORAGE_KEY &&
        lastPersisted !== null &&
        lastPersisted.version === value.version &&
        samePersistedReferences(lastPersisted.state, value.state)
      ) {
        return;
      }
      if (name === PLANNER_STORAGE_KEY) {
        lastPersisted = { state: value.state, version: value.version };
      }
      scheduleDeferredWrite(plannerDebouncedStorage, name, () => serializePersistedValue(value));
    },
    removeItem: (name) => {
      if (name === PLANNER_STORAGE_KEY) {
        lastPersisted = null;
      }
      return legacyStorage.removeItem(name);
    },
  };

  return {
    storage,
    seedBaselineIfUnset: (state: PlannerState, version: number | undefined) => {
      if (lastPersisted === null) {
        lastPersisted = { state: pickPersistedReferences(state), version };
      }
    },
    syncBaseline: (state: PlannerState, version: number | undefined) => {
      lastPersisted = { state: pickPersistedReferences(state), version };
    },
  };
}

const plannerPersistStorage = createPlannerPersistStorage();

/**
 * Merge des gespeicherten Plans. Außerhalb einer Recovery entspricht es dem Standard von zustand
 * (`{ ...current, ...persisted }`).
 *
 * Während einer Recovery:
 * - Hat der Nutzer einen PLAN-Wert geändert, gewinnt der Nutzerstand. Der gelesene Plan wird als
 *   Originalstring gesichert. Gelingt das nicht, hält der Adapter den Plan zurück (kein Überschreiben).
 * - Darstellungswerte, die der Nutzer geändert hat, bleiben. Alle anderen Werte kommen aus dem
 *   gespeicherten Plan. Eine reine Darstellungsänderung löst keine Sicherung aus.
 */
function mergeWithRecovery(persisted: unknown, current: PlannerState): PlannerState {
  const attempt = recoveryAttempt;
  if (!attempt || persisted === undefined || persisted === null) {
    const stored = persisted as Partial<PlannerState> | undefined;
    const electricalHydrated = stored !== undefined && ('nodes' in stored || 'edges' in stored);
    const contentHydrated =
      stored !== undefined &&
      ('nodes' in stored || 'edges' in stored || 'waterNodes' in stored || 'waterEdges' in stored);
    const planHydrated = stored !== undefined && PLAN_FIELDS.some((field) => field in stored);
    const merged: PlannerState = {
      ...current,
      ...stored,
      ...(electricalHydrated ? { electricalRevision: current.electricalRevision + 1 } : {}),
      ...(contentHydrated ? { contentRevision: (current.contentRevision ?? 0) + 1 } : {}),
      ...(planHydrated ? { saveRevision: (current.saveRevision ?? 0) + 1 } : {}),
    };
    if (electricalHydrated) {
      merged.edges = normalizeLegacyChargerEdges(merged.nodes, merged.edges);
    }
    return merged;
  }
  const stored = persisted as Partial<PlannerState>;
  const planChanged = !sameValue(
    pick(persistedView(attempt.startedFrom), PLAN_FIELDS),
    pick(persistedView(current), PLAN_FIELDS)
  );

  if (planChanged) {
    // Originalstring, falls der Lesevorgang ihn geliefert hat. Ohne Rohwert wird der geparste Plan
    // in der Version des Formats neu serialisiert; das ist nur der Ausnahmefall.
    const raw = attempt.rawRead ?? JSON.stringify({ state: stored, version: PLANNER_STORAGE_VERSION });
    const secured = writePlannerRecovery(PLANNER_STORAGE_KEY, raw, 'conflict');
    if (!secured) {
      // Die Sicherung ist nicht nachgewiesen: den Adapter anweisen, den Plan nicht zu überschreiben.
      retainExternalValue(plannerDebouncedStorage, PLANNER_STORAGE_KEY, raw);
    }
    return current;
  }

  const merged: PlannerState = { ...current };
  const target = merged as unknown as Record<string, unknown>;
  for (const field of [...PLAN_FIELDS, ...PREFERENCE_FIELDS]) {
    if (!(field in stored)) continue;
    const userChanged =
      (PREFERENCE_FIELDS as readonly string[]).includes(field) &&
      !sameValue(
        persistedView(attempt.startedFrom)[field as keyof PlannerState],
        persistedView(current)[field as keyof PlannerState]
      );
    if (userChanged) continue;
    target[field] = (stored as Record<string, unknown>)[field];
  }
  if ('nodes' in stored || 'edges' in stored) {
    merged.edges = normalizeLegacyChargerEdges(merged.nodes, merged.edges);
    merged.electricalRevision = current.electricalRevision + 1;
  }
  if ('nodes' in stored || 'edges' in stored || 'waterNodes' in stored || 'waterEdges' in stored) {
    merged.contentRevision = (current.contentRevision ?? 0) + 1;
  }
  if (PLAN_FIELDS.some((field) => field in stored)) {
    merged.saveRevision = (current.saveRevision ?? 0) + 1;
  }
  return merged;
}

export const usePlannerStore = create<PlannerState>()(
  persist<PlannerState, [], [], Partial<PlannerState>>(
    (...args) => ({ ...createUiSlice(...args), ...createGraphSlice(...args) }),
    {
      ...persistOptions,
      partialize: pickPersistedReferences,
      storage: plannerPersistStorage.storage,
      merge: mergeWithRecovery,
      onRehydrateStorage: (state) => {
        plannerPersistStorage.seedBaselineIfUnset(state, PLANNER_STORAGE_VERSION);
        return (hydratedState, error) => {
          if (!error && hydratedState) {
            plannerPersistStorage.syncBaseline(hydratedState, PLANNER_STORAGE_VERSION);
          }
        };
      },
    }
  )
);

/**
 * Single-Flight für die Recovery nach einem Lesefehler.
 *
 * `persist.rehydrate()` ist asynchron (Thenable). Der Guard bleibt deshalb bis zum ABSCHLUSS
 * des Versuchs gesetzt, nicht nur bis zur Rückkehr des Aufrufs. Benachrichtigungen während
 * eines laufenden Versuchs werden zu genau einem Nachlauf zusammengefasst. Nach Abschluss
 * (auch nach einem Fehlversuch) kann eine neue Benachrichtigung einen weiteren Versuch auslösen.
 */
let recoveryInFlight: Promise<void> | null = null;
let recoveryAgain = false;

async function runRecovery(): Promise<void> {
  // Basis für Nutzeränderungen: der Stand, als die Recovery begann, NICHT der Stand jedes
  // Nachlaufs. Sonst gälte eine Änderung, die während des ersten Versuchs passierte, beim
  // Nachlauf als „nichts geändert“, und der gespeicherte Plan überschriebe sie doch.
  const base = usePlannerStore.getState();
  do {
    recoveryAgain = false;
    recoveryAttempt = { startedFrom: base, rawRead: undefined };
    try {
      // zustand fängt Lesefehler selbst ab (Promise wird nicht abgelehnt). Ein erneut
      // fehlgeschlagenes Lesen meldet der Adapter; ein späterer Erfolg löst eine neue Recovery aus.
      await usePlannerStore.persist.rehydrate();
    } catch {
      // Nicht erreichbar mit zustand 5, aber der Guard darf in jedem Fall nicht hängen bleiben.
    } finally {
      recoveryAttempt = null;
    }
  } while (recoveryAgain);
}

export function recoverPlannerFromStorage(): Promise<void> {
  if (recoveryInFlight) {
    recoveryAgain = true;
    return recoveryInFlight;
  }
  recoveryInFlight = runRecovery().finally(() => {
    recoveryInFlight = null;
  });
  return recoveryInFlight;
}

subscribePlannerStorageReadRecovered(() => {
  void recoverPlannerFromStorage();
});

export type RestoreOutcome = 'restored' | 'invalid' | 'not-secured' | 'read-only';

/**
 * Übernimmt einen gesicherten Stand aus der Wiederherstellung.
 *
 * Reihenfolge ist entscheidend: Zuerst wird der AKTUELLE Nutzerstand gesichert. Gelingt das nicht,
 * bleibt alles unverändert (`not-secured`). Erst dann wird der gesicherte Plan übernommen und genau
 * dieser Eintrag aus der Wiederherstellung entfernt. Der Schreibvorgang läuft danach über den
 * üblichen Adapter, also mit Konfliktschutz.
 */
export function restorePlannerRecoverySnapshot(entry: PlannerRecoveryEntry): RestoreOutcome {
  if (!selectPlannerCapabilities(usePlannerStore.getState()).canMutatePlan) {
    return 'read-only';
  }
  let parsed: { state?: unknown; version?: unknown };
  try {
    parsed = JSON.parse(entry.value) as { state?: unknown; version?: unknown };
  } catch {
    return 'invalid';
  }
  if (!parsed || typeof parsed !== 'object' || !parsed.state || typeof parsed.state !== 'object') {
    return 'invalid';
  }
  const current = usePlannerStore.getState();
  const currentRaw = JSON.stringify({
    state: persistedView(current),
    version: PLANNER_STORAGE_VERSION,
  });
  if (!writePlannerRecovery(PLANNER_STORAGE_KEY, currentRaw, 'conflict')) return 'not-secured';

  const migrated = migratePlannerPersisted(parsed.state, Number(parsed.version ?? 0));
  usePlannerStore.setState((state) => ({
    ...migrated,
    electricalRevision: state.electricalRevision + 1,
    contentRevision: (state.contentRevision ?? 0) + 1,
    saveRevision: (state.saveRevision ?? 0) + 1,
  }));
  removePlannerRecoverySnapshot(entry);
  return 'restored';
}

export type { PlannerState } from './slices/types';
export type { DcVoltageElementTarget, ElectricalSnapshot } from './slices/graphInternals';
export {
  getDerivedSystemState,
  getElectricalSnapshot,
  getSnapshotCumulativeDrop,
  plannerGraphSignature,
  resolveDcVoltageForElement,
} from './slices/graphInternals';
