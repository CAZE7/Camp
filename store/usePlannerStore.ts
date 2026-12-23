import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { createUiSlice } from './slices/uiSlice';
import { createGraphSlice } from './slices/graphSlice';
import { migratePlannerPersisted, persistOptions, PLANNER_STORAGE_VERSION } from './slices/persistence';
import type { PlannerState } from './slices/types';
import type { StateStorage } from 'zustand/middleware';
import {
  plannerDebouncedStorage,
  retainExternalValue,
  subscribePlannerStorageReadRecovered,
  writePlannerRecovery,
} from './storage';
import { sameValue } from './persistedSnapshot';
import { removePlannerRecoverySnapshot, type PlannerRecoveryEntry } from './storage';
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
export const PLAN_FIELDS = ['nodes', 'edges', 'waterNodes', 'waterEdges', 'season'] as const;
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

/**
 * Rohwert-Erfassung: Der gelesene Plan wird als Originalstring gesichert, nicht neu serialisiert.
 * So bleibt die Sicherung byte-genau erhalten (Version und Format wie gespeichert).
 */
const capturingStorage: StateStorage = {
  getItem: (name) => {
    const read = withLegacyTakeover(
      plannerDebouncedStorage,
      PLANNER_STORAGE_KEY,
      LEGACY_PLANNER_STORAGE_KEY
    ).getItem(name);
    if (name === PLANNER_STORAGE_KEY && recoveryAttempt) {
      if (read instanceof Promise) {
        return read.then((value) => {
          if (recoveryAttempt) recoveryAttempt.rawRead = value;
          return value;
        });
      }
      recoveryAttempt.rawRead = read;
    }
    return read;
  },
  setItem: (name, value) =>
    withLegacyTakeover(plannerDebouncedStorage, PLANNER_STORAGE_KEY, LEGACY_PLANNER_STORAGE_KEY).setItem(
      name,
      value
    ),
  removeItem: (name) =>
    withLegacyTakeover(plannerDebouncedStorage, PLANNER_STORAGE_KEY, LEGACY_PLANNER_STORAGE_KEY).removeItem(
      name
    ),
};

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
    return {
      ...current,
      ...stored,
      ...(electricalHydrated ? { electricalRevision: current.electricalRevision + 1 } : {}),
    };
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
    merged.electricalRevision = current.electricalRevision + 1;
  }
  return merged;
}

export const usePlannerStore = create<PlannerState>()(
  persist<PlannerState, [], [], Partial<PlannerState>>(
    (...args) => ({ ...createUiSlice(...args), ...createGraphSlice(...args) }),
    {
      ...persistOptions,
      storage: createJSONStorage(() => capturingStorage),
      merge: mergeWithRecovery,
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

export type RestoreOutcome = 'restored' | 'invalid' | 'not-secured';

/**
 * Übernimmt einen gesicherten Stand aus der Wiederherstellung.
 *
 * Reihenfolge ist entscheidend: Zuerst wird der AKTUELLE Nutzerstand gesichert. Gelingt das nicht,
 * bleibt alles unverändert (`not-secured`). Erst dann wird der gesicherte Plan übernommen und genau
 * dieser Eintrag aus der Wiederherstellung entfernt. Der Schreibvorgang läuft danach über den
 * üblichen Adapter, also mit Konfliktschutz.
 */
export function restorePlannerRecoverySnapshot(entry: PlannerRecoveryEntry): RestoreOutcome {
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
  }));
  removePlannerRecoverySnapshot(entry);
  return 'restored';
}

export type { PlannerState, GraphSnapshot } from './slices/types';
export { getDerivedSystemState, plannerGraphSignature } from './slices/graphInternals';
export { PLANNER_STORAGE_VERSION, migratePlannerPersisted } from './slices/persistence';
