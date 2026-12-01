import type { StateStorage } from 'zustand/middleware';

import { PLANNER_RECOVERY_STORAGE_KEY, PLANNER_STORAGE_KEY } from '../lib/storageKeys';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Was beim Speichern schiefging — die Grundlage des `saveFailed`-Flags
 * (AUDIT D3).
 */
export type SaveFailure = {
  /** Betroffener Storage-Key (z. B. `elektroplaner-planner-v1`). */
  key: string;
  /** Meldung des Storage-Zugriffs, z. B. QuotaExceededError. */
  message: string;
  /** Zeitpunkt in ms seit Epoch. */
  at: number;
  /**
   * Art des Fehlers (AP-3): `read` = Speicher nicht lesbar, `write` = Schreiben
   * fehlgeschlagen, `conflict` = extern geänderter Speicher, der Stand wurde NICHT übernommen.
   */
  kind?: 'access' | 'read' | 'write' | 'conflict';
  /** Der verworfene oder ungeschriebene Stand liegt in der Wiederherstellung (Sitzung). */
  recoverable?: boolean;
};

/** Grund, warum ein ausstehender Stand gesichert wurde. */
export type BackupReason = 'read-failed' | 'write-failed' | 'conflict';
export type BackupWriter = (key: string, value: string, reason: BackupReason) => void;

type SaveFailureListener = (failure: SaveFailure | null) => void;

/**
 * Beobachtbares Signal für fehlgeschlagene Plan-Speicherungen.
 *
 * Bewusst KEIN Feld im persistierten Store: Ein Fehlerzustand, der selbst
 * persistiert würde, wäre nach dem nächsten Laden ein alter Eintrag — und er
 * müsste in den Persistenzvertrag (partialize/Migration) aufgenommen werden.
 * Komponenten lesen ihn über `useSyncExternalStore` (FlowCanvas zeigt die
 * Meldung), `getSaveFailure()` liefert den letzten Stand für Tests.
 */
const listeners = new Set<SaveFailureListener>();
let lastFailure: SaveFailure | null = null;

function reportSaveFailure(failure: SaveFailure | null): void {
  // Nur bei Zustandswechsel melden — ein voller Speicher schlägt bei jedem
  // Flush erneut fehl, die UI soll nicht pro Tastendruck neu flackern.
  const unchanged =
    (failure === null && lastFailure === null) ||
    (failure !== null &&
      lastFailure !== null &&
      failure.key === lastFailure.key &&
      failure.message === lastFailure.message);
  if (unchanged) return;
  lastFailure = failure;
  listeners.forEach((listener) => listener(failure));
}

/** Letzter fehlgeschlagener Schreibvorgang (`null` = alles gespeichert). */
export function getSaveFailure(): SaveFailure | null {
  return lastFailure;
}

/**
 * Setzt das Signal zurück — `@internal` für Unit-Tests: Der Zustand lebt
 * modulweit, Tests dürfen nicht voneinander erben, ob ein Schreibvorgang
 * fehlgeschlagen ist.
 */
export function resetSaveFailure(): void {
  lastFailure = null;
  listeners.clear();
}

/** Abonnement für React (`useSyncExternalStore`). Gibt die Kündigung zurück. */
export function subscribeSaveFailure(listener: SaveFailureListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Debounced `StateStorage`-Adapter für Zustand-`persist` (Mission 5, Persistenz).
 *
 * Zustand ruft `storage.setItem` nach **jedem** `set` auf. Beim Ziehen eines
 * Knotens feuert React Flow mehrere `set` pro Sekunde, und die komplette
 * partialisierte Plan-Struktur (Nodes, Edges, …) wird jedes Mal serialisiert
 * und nach `localStorage` geschrieben — messbar teuer bei großen Plänen.
 *
 * Dieser Adapter fasst schnelle Schreibfolgen zu einem einzigen Schreibvorgang
 * zusammen (Trailing-Debounce) und flusht den letzten Stand bei `pagehide`,
 * `beforeunload` und `visibilitychange`, damit kein laufender Drag-Stand
 * verloren geht.
 *
 * Fehlerbehandlung (AUDIT D3)
 * ===========================
 * Vorher lief `pending.forEach((value, key) => storage.setItem(key, value))`
 * ungeschützt und danach `pending.clear()`. Ein `QuotaExceededError` (voller
 * localStorage, Safari Private Mode, Kontingent im Embed) brach den Flush ab —
 * UND warf den ausstehenden Wert weg, weil das `clear()` im normalen Ablauf
 * folgte bzw. der Timer nie wieder neu ansetzte. Ergebnis: Der Planer zeigte
 * einen gespeicherten Plan, der nie gespeichert wurde. Beim nächsten Laden war
 * der Stand weg, ohne dass irgendwo eine Meldung stand.
 *
 * Jetzt gilt pro Key:
 *  - `setItem` läuft in try/catch — ein voller Speicher wirft nicht mehr in
 *    den Debounce-Timer hinein (ein Wurf dort wäre unbeobachtet),
 *  - ein fehlgeschlagener Wert BLEIBT in `pending` und wird beim nächsten
 *    Flush erneut versucht (Speicher kann wieder frei werden),
 *  - jeder Fehlschlag wird über `reportSaveFailure` sichtbar, jeder
 *    erfolgreiche Flush nimmt die Meldung zurück.
 *
 * `getItem`/`removeItem` bleiben unverzögert: Rehydration und Löschen warten
 * nie. Es wird pro Storage-Key nur der jeweils letzte ausstehende Wert
 * gehalten, sodass kein Zwischenzustand durchsickert.
 */
export function createDebouncedStorage(
  getStorage: () => StorageLike,
  delayMs = 200,
  onExternalClear?: (key: string) => void,
  /**
   * Schreibt nicht, wenn der Stand als „nichts zu sichern“ gilt UND es für den
   * Schlüssel noch keinen gespeicherten Eintrag gibt (Basis `null`). Gedacht
   * für den leeren Anfangsstand: Er ist keine Nutzerarbeit und darf keinen
   * Eintrag anlegen, der den Erstbesuch später verhindert (AP-3).
   */
  skipEmptyWithoutBaseline?: (key: string, value: string) => boolean,
  /**
   * Sichert einen ausstehenden Stand, der NICHT geschrieben werden konnte
   * (Lesefehler, Schreibfehler, Konflikt). Ohne Sicherung bleibt der Stand nur
   * im Speicher dieser Seite.
   */
  backup?: BackupWriter
): StateStorage {
  const pending = new Map<string, string>();
  /** Schlüssel, die in dieser Sitzung gelesen oder geschrieben wurden. */
  const acknowledged = new Set<string>();
  /**
   * Basis je Schlüssel: der Wert, den diese Seite zuletzt erfolgreich gelesen oder
   * selbst geschrieben hat (`null` = nichts vorhanden). `undefined` = nie
   * erfolgreich gelesen — dann ist der Speicher für diesen Schlüssel UNBEKANNT.
   */
  const baseline = new Map<string, string | null>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryDelay = 0;

  const scheduleRetry = () => {
    if (retryTimer) return;
    retryDelay = retryDelay ? Math.min(retryDelay * 2, 30_000) : 1_000;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      flush();
    }, retryDelay);
  };
  const clearRetry = () => {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    retryDelay = 0;
  };

  const backupSafely = (key: string, value: string, reason: BackupReason) => {
    try {
      backup?.(key, value, reason);
    } catch {
      // Auch die Sicherung kann scheitern (blockierter Session-Speicher). Der Stand
      // bleibt dann im Speicher dieser Seite und wird weiter versucht.
    }
  };

  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (pending.size === 0) return;
    // Kein `window` mehr = kein Storage mehr: Der Flush kann feuern, nachdem die
    // Seite (oder die jsdom-Umgebung eines Tests) bereits abgeräumt wurde.
    if (typeof window === 'undefined') {
      pending.clear();
      return;
    }

    let storage: StorageLike;
    try {
      storage = getStorage();
    } catch (error) {
      // Der Storage selbst ist nicht erreichbar. Werte behalten, sichern, erneut versuchen.
      pending.forEach((value, key) => backupSafely(key, value, 'read-failed'));
      reportSaveFailure({
        key: '(storage)',
        message: describeError(error),
        at: Date.now(),
        kind: 'access',
        recoverable: pending.size > 0,
      });
      scheduleRetry();
      return;
    }

    let problems = 0;
    let writes = 0;
    pending.forEach((value, key) => {
      // 1) Lesen. Ein Lesefehler ist KEIN leerer Schlüssel: Nichts schreiben,
      //    nichts verwerfen, sichern und erneut versuchen.
      let current: string | null;
      try {
        current = storage.getItem(key);
      } catch (error) {
        problems += 1;
        // Ein leerer Anfangsstand ist kein Nutzerdatum und wird nicht gesichert.
        if (!skipEmptyWithoutBaseline?.(key, value)) backupSafely(key, value, 'read-failed');
        reportSaveFailure({
          key,
          message: `Lesen fehlgeschlagen (${describeError(error)})`,
          at: Date.now(),
          kind: 'read',
          recoverable: true,
        });
        return;
      }

      const known = baseline.get(key);

      // 2) Leerer Anfangsstand ohne gespeicherte Basis: kein Eintrag anlegen.
      if (known === null && skipEmptyWithoutBaseline?.(key, value)) {
        pending.delete(key);
        return;
      }

      if (known !== undefined && current === known) {
        // 3a) Speicher entspricht der Basis — sicher zu schreiben.
      } else if (known === undefined && current === null) {
        // 3b) Basis unbekannt, Speicher leer: nichts zu überschreiben.
        if (skipEmptyWithoutBaseline?.(key, value)) {
          pending.delete(key);
          return;
        }
      } else if (known !== undefined && known !== null && current === null) {
        // 3c) Bewusst geleert (z. B. „Clear site data“, anderer Tab): nicht zurückschreiben.
        pending.delete(key);
        baseline.set(key, null);
        acknowledged.delete(key);
        onExternalClear?.(key);
        return;
      } else {
        // 3d) Konflikt: Der Speicher enthält einen anderen Stand, als diese Seite kennt.
        //     Regel: Der extern gespeicherte Stand gewinnt (er ist der neuere), der eigene
        //     ausstehende Stand wird NICHT still verworfen, sondern gesichert und als
        //     Konflikt gemeldet. Kein Erfolg wird gemeldet.
        problems += 1;
        pending.delete(key);
        backupSafely(key, value, 'conflict');
        baseline.set(key, current);
        reportSaveFailure({
          key,
          message:
            'Der Speicher wurde in einem anderen Tab oder extern geändert. Dein letzter Stand wurde nicht übernommen und ist in dieser Sitzung gesichert.',
          at: Date.now(),
          kind: 'conflict',
          recoverable: true,
        });
        return;
      }

      // 4) Schreiben.
      try {
        storage.setItem(key, value);
        baseline.set(key, value);
        pending.delete(key);
        writes += 1;
      } catch (error) {
        problems += 1;
        backupSafely(key, value, 'write-failed');
        reportSaveFailure({
          key,
          message: describeError(error),
          at: Date.now(),
          kind: 'write',
          recoverable: true,
        });
      }
    });

    if (problems > 0) {
      scheduleRetry();
      return;
    }
    clearRetry();
    // Nur melden, wenn wirklich etwas geschrieben wurde und nichts verworfen blieb.
    if (writes > 0) reportSaveFailure(null);
  };

  const onVisibilityChange = () => {
    // Mobil wird `beforeunload`/`pagehide` nicht zuverlässig geliefert: Ein
    // Tab-Wechsel oder das Sperren des Bildschirms ist der letzte Zeitpunkt,
    // an dem der Stand gesichert werden kann (AUDIT D3).
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      flush();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
  }

  return {
    getItem: (name) => {
      let value: string | null;
      try {
        value = getStorage().getItem(name);
      } catch (error) {
        // Lesefehler beim Rehydrieren: nach außen melden, NICHT als leerer Speicher behandeln.
        reportSaveFailure({
          key: name,
          message: `Lesen fehlgeschlagen (${describeError(error)})`,
          at: Date.now(),
          kind: 'read',
          recoverable: pending.has(name),
        });
        throw error;
      }
      baseline.set(name, value);
      if (typeof value === 'string') acknowledged.add(name);
      return value;
    },
    setItem: (name, value) => {
      pending.set(name, value);
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
    },
    removeItem: (name) => {
      pending.delete(name);
      acknowledged.delete(name);
      baseline.set(name, null);
      getStorage().removeItem(name);
    },
  };
}

const plannerClearListeners = new Set<(key: string) => void>();

/** Meldet, wenn ein bereits gelesener Plan-Schlüssel von außen geleert wurde. */
export function subscribePlannerStorageCleared(listener: (key: string) => void): () => void {
  plannerClearListeners.add(listener);
  return () => {
    plannerClearListeners.delete(listener);
  };
}

function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

/**
 * Ein gespeicherter Planstand ohne jeden Knoten und jede Kante. Solche Stände
 * entstehen nur aus dem Anfangszustand des Stores, bevor der Einstieg (Starter,
 * Vorlage, geteilter Plan) entschieden hat — nie aus Nutzerarbeit, denn die
 * würde Knoten oder Kanten enthalten.
 */
export function isEmptyPlannerSnapshot(value: string): boolean {
  try {
    const parsed = JSON.parse(value) as { state?: Record<string, unknown> };
    const state = parsed.state;
    if (!state || typeof state !== 'object') return false;
    return ['nodes', 'edges', 'waterNodes', 'waterEdges'].every(
      (field) => Array.isArray(state[field]) && (state[field] as unknown[]).length === 0
    );
  } catch {
    return false;
  }
}

/** Ein gesicherter, nicht übernommener Planstand (Wiederherstellung). */
export type PlannerRecoveryEntry = {
  key: string;
  value: string;
  reason: BackupReason;
  at: number;
};

const RECOVERY_LIMIT = 10;

/**
 * Sichert einen Planstand im Session-Speicher. Es bleiben die letzten
 * {@link RECOVERY_LIMIT} Einträge, damit keine ältere Sicherung still
 * herausfällt, bevor sie gelesen wurde.
 */
function writePlannerRecovery(key: string, value: string, reason: BackupReason): void {
  const entries = readPlannerRecoverySnapshots();
  entries.push({ key, value, reason, at: Date.now() });
  window.sessionStorage.setItem(PLANNER_RECOVERY_STORAGE_KEY, JSON.stringify(entries.slice(-RECOVERY_LIMIT)));
}

/** Alle gesicherten Planstände dieser Sitzung (älteste zuerst). */
export function readPlannerRecoverySnapshots(): PlannerRecoveryEntry[] {
  try {
    const raw = window.sessionStorage.getItem(PLANNER_RECOVERY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PlannerRecoveryEntry[]) : [];
  } catch {
    return [];
  }
}

/** Entfernt die Wiederherstellung (nach erfolgreichem Übernehmen oder bewusstem Verwerfen). */
export function clearPlannerRecoverySnapshots(): void {
  try {
    window.sessionStorage.removeItem(PLANNER_RECOVERY_STORAGE_KEY);
  } catch {
    // Session-Speicher nicht erreichbar — nichts zu entfernen.
  }
}

/** Debounced Storage-Adapter des Planer-Stores. */
export const plannerDebouncedStorage = createDebouncedStorage(
  () => window.localStorage,
  200,
  (key) => plannerClearListeners.forEach((listener) => listener(key)),
  (key, value) => key === PLANNER_STORAGE_KEY && isEmptyPlannerSnapshot(value),
  (key, value, reason) => writePlannerRecovery(key, value, reason)
);
