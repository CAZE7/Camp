import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { createUiSlice } from './slices/uiSlice';
import { createGraphSlice } from './slices/graphSlice';
import { persistOptions, PLANNER_STORAGE_VERSION } from './slices/persistence';
import type { PlannerState } from './slices/types';
import { subscribePlannerStorageReadRecovered, writePlannerRecovery } from './storage';
import { PLANNER_STORAGE_KEY } from '../lib/storageKeys';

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
/** Ein Rehydrier-Versuch nach Lesefehler: Stand beim Start (zum Erkennen von Nutzeränderungen). */
type RecoveryAttempt = { startedFrom: PlannerState };
let recoveryAttempt: RecoveryAttempt | null = null;

/**
 * Merge des gespeicherten Plans. Außerhalb einer Recovery entspricht es dem Standard von zustand
 * (`{ ...current, ...persisted }`). Während einer Recovery gilt: Hat der Nutzer seit dem Start
 * etwas geändert, gewinnt diese Änderung. Der gelesene Plan wird dann NICHT angewendet, sondern
 * als Wiederherstellung gesichert — so geht er weder verloren noch überschreibt er die Änderung.
 */
function mergeWithRecovery(persisted: unknown, current: PlannerState): PlannerState {
  const attempt = recoveryAttempt;
  if (!attempt || current === attempt.startedFrom || persisted === undefined || persisted === null) {
    return { ...current, ...(persisted as Partial<PlannerState> | undefined) };
  }
  // Die Sicherung ist Voraussetzung: Schlägt sie fehl, bleibt der Nutzerstand trotzdem im Speicher.
  // Der gespeicherte Plan wird in diesem Fall nicht angewendet (keine Verwerfung in den Speicher).
  writePlannerRecovery(
    PLANNER_STORAGE_KEY,
    JSON.stringify({ state: persisted, version: PLANNER_STORAGE_VERSION }),
    'conflict'
  );
  return current;
}

export const usePlannerStore = create<PlannerState>()(
  persist<PlannerState, [], [], Partial<PlannerState>>(
    (...args) => ({ ...createUiSlice(...args), ...createGraphSlice(...args) }),
    { ...persistOptions, merge: mergeWithRecovery }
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
  do {
    recoveryAgain = false;
    recoveryAttempt = { startedFrom: usePlannerStore.getState() };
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

export type { PlannerState, GraphSnapshot } from './slices/types';
export { getDerivedSystemState, plannerGraphSignature } from './slices/graphInternals';
export { PLANNER_STORAGE_VERSION, migratePlannerPersisted } from './slices/persistence';
