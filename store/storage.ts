import type { StateStorage } from 'zustand/middleware';

import { PLANNER_RECOVERY_STORAGE_KEY, PLANNER_STORAGE_KEY } from '../lib/storageKeys';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Art eines Fehlers (je Schlüssel und Art höchstens ein aktiver Eintrag):
 * - `access`   Storage nicht erreichbar
 * - `read`     Lesen fehlgeschlagen; Stand bleibt ausstehend und wird erneut gelesen
 * - `write`    Schreiben fehlgeschlagen; Stand bleibt ausstehend und wird erneut geschrieben
 * - `conflict` der Speicher hat sich extern geändert; der externe Stand bleibt unangetastet
 * - `recovery` ein Stand existiert nur im Speicher dieses Tabs, die Sicherung ist gescheitert
 */
export type SaveFailureKind = 'access' | 'read' | 'write' | 'conflict' | 'recovery';

/**
 * Was beim Speichern schiefging — die Grundlage des Hinweises in der UI.
 */
export type SaveFailure = {
  /** Betroffener Storage-Key (z. B. `elektroplaner-planner-v1`). */
  key: string;
  /** Meldung des Storage-Zugriffs, z. B. QuotaExceededError. */
  message: string;
  /** Zeitpunkt in ms seit Epoch. */
  at: number;
  kind?: SaveFailureKind;
  /**
   * Der betroffene Stand ist NACHWEISLICH in der Wiederherstellung (Sitzung) gesichert.
   * Nur dann `true`; ein fehlgeschlagener oder unbestätigter Sicherungsversuch ist `false`.
   */
  recoverable?: boolean;
  /** Ein Wiederholungsversuch ist tatsächlich eingeplant (nie nur behauptet). */
  retrying?: boolean;
};

/** Grund, warum ein Stand gesichert wird. */
export type BackupReason = 'read-failed' | 'write-failed' | 'conflict';

/**
 * Sichert einen Stand. Gibt `true` NUR zurück, wenn die Sicherung nachweislich
 * gelungen ist (wieder lesbar). Alles andere — `false` oder ein Wurf — ist „nicht gesichert“.
 */
export type BackupWriter = (key: string, value: string, reason: BackupReason) => boolean;

type SaveFailureListener = (failure: SaveFailure | null) => void;

/**
 * Beobachtbares Signal für Speicherprobleme. Bewusst KEIN Feld im persistierten
 * Store (ein Fehlerzustand, der selbst persistiert würde, veraltete nach dem
 * nächsten Laden). Komponenten lesen ihn über `useSyncExternalStore`.
 *
 * Mehrere Fehler können gleichzeitig bestehen (je Key und Art). `getSaveFailure()`
 * liefert den schwerwiegendsten: `access` > `recovery` > `conflict` > `read` > `write`.
 */
const SEVERITY: Record<SaveFailureKind, number> = {
  access: 5,
  recovery: 4,
  conflict: 3,
  read: 2,
  write: 1,
};

const listeners = new Set<SaveFailureListener>();
const failures = new Map<string, SaveFailure>();
let lastNotified: SaveFailure | null = null;

const failureId = (key: string, kind: SaveFailureKind) => `${kind}\u0000${key}`;

function currentFailure(): SaveFailure | null {
  let best: SaveFailure | null = null;
  for (const failure of failures.values()) {
    if (!best || SEVERITY[failure.kind ?? 'access'] > SEVERITY[best.kind ?? 'access']) best = failure;
  }
  return best;
}

/** Während eines Flush werden Änderungen gesammelt und am Ende EINMAL gemeldet (kein Zwischenzustand). */
let batchDepth = 0;

function notifyIfChanged(): void {
  if (batchDepth > 0) return;
  const current = currentFailure();
  if (current === lastNotified) return;
  lastNotified = current;
  listeners.forEach((listener) => listener(current));
}

function sameFailure(a: SaveFailure, b: SaveFailure): boolean {
  return (
    a.key === b.key &&
    a.kind === b.kind &&
    a.message === b.message &&
    a.recoverable === b.recoverable &&
    a.retrying === b.retrying
  );
}

/** Setzt einen Fehler. Nur bei inhaltlicher Änderung benachrichtigen (kein Flackern pro Flush). */
function setFailure(failure: SaveFailure): void {
  const id = failureId(failure.key, failure.kind ?? 'access');
  const previous = failures.get(id);
  if (previous && sameFailure(previous, failure)) return;
  failures.set(id, failure);
  notifyIfChanged();
}

/** Entfernt NUR die genannten Fehlerarten dieses Keys — andere Keys und Arten bleiben. */
function clearFailure(key: string, kinds: SaveFailureKind[]): void {
  let changed = false;
  for (const kind of kinds) {
    if (failures.delete(failureId(key, kind))) changed = true;
  }
  if (changed) notifyIfChanged();
}

/** Setzt `retrying` aller Fehler, die einen Wiederholungsversuch haben (oder nicht mehr). */
function setRetrying(retrying: boolean): void {
  let changed = false;
  failures.forEach((failure, id) => {
    if (failure.kind === 'conflict') return;
    if (Boolean(failure.retrying) === retrying) return;
    failures.set(id, { ...failure, retrying });
    changed = true;
  });
  if (changed) notifyIfChanged();
}

function reportAccessOk(): void {
  clearFailure('(storage)', ['access']);
}

/**
 * Alle aktiven Fehler (je Key und Art). `@internal` für Tests und Diagnose.
 * Die Oberfläche nutzt {@link getSaveFailure}.
 */
export function listSaveFailures(): SaveFailure[] {
  return [...failures.values()];
}

/** Letzter/schwerwiegendster Speicherfehler (`null` = alles gespeichert). */
export function getSaveFailure(): SaveFailure | null {
  return currentFailure();
}

/**
 * Setzt alle Signale zurück — `@internal` für Unit-Tests: Der Zustand lebt
 * modulweit, Tests dürfen nicht voneinander erben.
 */
export function resetSaveFailure(): void {
  failures.clear();
  lastNotified = null;
  listeners.clear();
}

/** Abonnement für React (`useSyncExternalStore`). Gibt die Kündigung zurück. */
export function subscribeSaveFailure(listener: SaveFailureListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const plannerClearListeners = new Set<(key: string) => void>();
const plannerReadRecoveredListeners = new Set<(key: string) => void>();

/** Meldet, wenn ein bereits gelesener Plan-Schlüssel von außen geleert wurde. */
export function subscribePlannerStorageCleared(listener: (key: string) => void): () => void {
  plannerClearListeners.add(listener);
  return () => {
    plannerClearListeners.delete(listener);
  };
}

/**
 * Meldet, wenn das Rehydrieren des Planers nach einem Lesefehler wieder gelingt.
 * Der Store lädt dann einmal neu (die Aufrufer sorgen für Einmaligkeit).
 */
export function subscribePlannerStorageReadRecovered(listener: (key: string) => void): () => void {
  plannerReadRecoveredListeners.add(listener);
  return () => {
    plannerReadRecoveredListeners.delete(listener);
  };
}

/** Lebenszyklus-Hooks je Adapter; die Browser-Listener werden EINMAL registriert. */
type AdapterHooks = { flush: () => void; hasUnsecured: () => boolean };
const adapterHooks = new Set<AdapterHooks>();

if (typeof window !== 'undefined') {
  // Mobil wird `beforeunload`/`pagehide` nicht zuverlässig geliefert: Ein Tab-Wechsel
  // oder das Sperren des Bildschirms ist der letzte sichere Zeitpunkt (AUDIT D3).
  window.addEventListener('pagehide', () => adapterHooks.forEach((hooks) => hooks.flush()));
  window.addEventListener('beforeunload', (event) => {
    adapterHooks.forEach((hooks) => hooks.flush());
    // Ungesicherte Stände werden angekündigt, statt still verloren zu gehen. Der Browser
    // fragt nach — das Verlassen ist eine bewusste Entscheidung des Nutzers.
    if ([...adapterHooks].some((hooks) => hooks.hasUnsecured())) {
      event.preventDefault();
      (event as BeforeUnloadEvent).returnValue = '';
    }
  });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') adapterHooks.forEach((hooks) => hooks.flush());
    });
  }
}

/** @internal Nur für Tests: entfernt alle registrierten Adapter. */
export function resetStorageAdaptersForTests(): void {
  adapterHooks.clear();
}

/**
 * Debounced `StateStorage`-Adapter für Zustand-`persist`.
 *
 * Zustand ruft `setItem` nach jedem `set` auf; der Adapter fasst Schreibfolgen
 * zusammen (Trailing-Debounce) und flusht bei `pagehide`, `beforeunload` und
 * `visibilitychange`.
 *
 * Garantien (AP-1 / AP-2 / AP-3):
 *  - Ein eigener Stand wird nur aus `pending` entfernt, wenn er geschrieben oder
 *    nachweislich gesichert wurde. Ein fehlgeschlagener Sicherungsversuch lässt ihn
 *    in der Warteschlange `unsaved` im Speicher des Tabs (erneut versucht).
 *  - Ein Lesefehler ist kein leerer Speicher: Nichts wird verworfen, nichts als
 *    „extern geleert“ gewertet.
 *  - Ein externer Stand wird vor dem Überschreiben gesichert. Solange für einen
 *    Schlüssel ungesicherte Stände existieren, wird er nicht überschrieben.
 *  - Scheitert das initiale Rehydrieren, plant der Adapter ein kontrolliertes
 *    Wiederlesen (eine Wiederholung, Backoff) und meldet den Erfolg über
 *    `onReadRecovered`; der Store lädt dann einmal neu.
 *  - Fehler sind je Key und Art getrennt; ein erfolgreicher Save entfernt nur
 *    die tatsächlich erledigten.
 */
/** Je Adapter die Funktion, mit der fremde Stände zurückgehalten werden (siehe `retainExternalValue`). */
const retainers = new WeakMap<object, (key: string, value: string) => void>();
/** Je Adapter die Flush-Funktion, um ausstehende Schreibvorgänge sofort auszuführen. */
const flushers = new WeakMap<object, () => void>();
/** Je Adapter die Funktion, mit der verzögerte Serialisierer eingereiht werden (siehe `scheduleDeferredWrite`). */
const deferredWriters = new WeakMap<object, (key: string, serialize: () => string) => void>();

type PendingEntry = string | (() => string);

export function createDebouncedStorage(
  getStorage: () => StorageLike,
  delayMs = 200,
  onExternalClear?: (key: string) => void,
  /**
   * Schreibt nicht, wenn der Stand als „nichts zu sichern“ gilt UND es für den
   * Schlüssel noch keinen gespeicherten Eintrag gibt (Basis `null`). Gedacht für
   * den leeren Anfangsstand (Erstbesuch).
   */
  skipEmptyWithoutBaseline?: (key: string, value: string) => boolean,
  /** Sichert einen Stand in der Wiederherstellung. `true` = nachweislich gesichert. */
  backup?: BackupWriter,
  /** Wird nach einem gelungenen Wiederlesen nach Lesefehler aufgerufen (einmal je Erfolg). */
  onReadRecovered?: (key: string) => void
): StateStorage {
  /** Ausstehende Werte (oder verzögerte Serialisierer), die in den Speicher geschrieben werden sollen. */
  const pending = new Map<string, PendingEntry>();
  /**
   * Stände, die NICHT geschrieben werden, aber noch nicht nachweislich gesichert sind.
   * Eine Liste (nicht je Key), damit mehrere Planstände nicht gegenseitig überschrieben werden.
   */
  const unsaved: Array<{ key: string; value: string; reason: BackupReason }> = [];
  /**
   * Basis je Schlüssel: der Wert, den diese Seite zuletzt erfolgreich gelesen oder
   * geschrieben hat (`null` = nichts vorhanden). `undefined` = unbekannt.
   */
  const baseline = new Map<string, string | null>();
  /** Schlüssel, deren Hydration (zustand `getItem`) fehlgeschlagen ist. */
  const readFailed = new Set<string>();
  /** Schlüssel, deren fremder Plan zurückgehalten wurde (Meldung folgt dem Sicherungszustand). */
  const retainedKeys = new Set<string>();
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

  const secure = (key: string, value: string, reason: BackupReason): boolean => {
    if (!backup) return false;
    try {
      return backup(key, value, reason) === true;
    } catch {
      return false;
    }
  };

  /** Sichert; gelingt es nicht, bleibt der Stand im Speicher (`unsaved`). */
  const quarantine = (key: string, value: string, reason: BackupReason): boolean => {
    if (secure(key, value, reason)) return true;
    enqueueUnsaved(key, value, reason);
    return false;
  };

  /** Reiht einen ungesicherten Stand ein — ein identischer Stand steht nur einmal in der Warteschlange. */
  const enqueueUnsaved = (key: string, value: string, reason: BackupReason) => {
    if (unsaved.some((entry) => entry.key === key && entry.value === value && entry.reason === reason))
      return;
    unsaved.push({ key, value, reason });
  };

  const hasUnsaved = (key: string) => unsaved.some((entry) => entry.key === key);
  /** Fremde Daten (Konfliktsicherung) noch ungesichert: dann darf der Schlüssel nicht überschrieben werden. */
  const hasUnsavedExternal = (key: string) =>
    unsaved.some((entry) => entry.key === key && entry.reason === 'conflict');
  /** Letzte Ursache je Key — wird in der Wiederherstellungsmeldung genannt. */
  const lastCause = new Map<string, string>();
  /** Ein Leerstand des Erstbesuchs ist keine Nutzerarbeit: nichts zu sichern, nichts zu melden. */
  const nothingToSave = (key: string, value: string) => skipEmptyWithoutBaseline?.(key, value) === true;

  /**
   * Löst einen ausstehenden Eintrag auf. Ein verzögerter Serialisierer wird genau einmal
   * ausgeführt und als String gecacht, damit Wiederholungen nicht erneut serialisieren.
   */
  const resolvePending = (key: string): string | undefined => {
    const entry = pending.get(key);
    if (entry === undefined) return undefined;
    if (typeof entry === 'string') return entry;
    const serialized = entry();
    pending.set(key, serialized);
    return serialized;
  };

  /**
   * Nach einem gelungenen Lesen eines zuvor fehlgeschlagenen Keys. Ein Nutzerstand, der vor dem
   * Lesen entstanden ist, wird gesichert und NICHT geschrieben; der gespeicherte Plan gewinnt.
   * Ein leerer Startzustand ist keine Nutzerarbeit und wird verworfen.
   */
  const absorbRecoveredRead = (key: string, current: string | null) => {
    readFailed.delete(key);
    baseline.set(key, current);
    clearFailure(key, ['read']);
    const value = resolvePending(key);
    if (value === undefined || current === null) return;
    pending.delete(key);
    if (nothingToSave(key, value)) return;
    const secured = quarantine(key, value, 'conflict');
    setFailure({
      key,
      message:
        'Der gespeicherte Plan wurde nach einem Lesefehler übernommen. Dein Stand vor der Wiederherstellung ist gesichert.',
      at: Date.now(),
      kind: 'conflict',
      recoverable: secured,
    });
  };

  const flush = () => batched(flushNow);

  const flushNow = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    // Kein `window` = kein Storage in dieser Umgebung. Stände bleiben erhalten.
    if (typeof window === 'undefined') return;
    if (pending.size === 0 && unsaved.length === 0 && readFailed.size === 0) {
      clearRetry();
      return;
    }

    // Keys, deren Speicherstatus in diesem Lauf betroffen ist (für die Fehlermeldungen).
    const touchedKeys = new Set<string>([...pending.keys(), ...readFailed, ...unsaved.map((e) => e.key)]);
    let retryWanted = false;
    const recovered: string[] = [];

    let storage: StorageLike;
    try {
      storage = getStorage();
    } catch (error) {
      lastCause.set('(storage)', describeError(error));
      for (const key of [...pending.keys()]) {
        const value = resolvePending(key);
        if (value !== undefined && !nothingToSave(key, value) && !secure(key, value, 'read-failed')) {
          enqueueUnsaved(key, value, 'read-failed');
        }
      }
      setFailure({
        key: '(storage)',
        message: describeError(error),
        at: Date.now(),
        kind: 'access',
        recoverable: false,
      });
      secureUnsaved();
      finish(true, touchedKeys);
      return;
    }
    reportAccessOk();

    // 1) Hydration nachlesen: nur für Keys, deren initiales Lesen fehlschlug.
    for (const key of [...readFailed]) {
      let current: string | null;
      try {
        current = storage.getItem(key);
      } catch (error) {
        retryWanted = true;
        lastCause.set(key, describeError(error));
        setFailure({
          key,
          message: `Lesen fehlgeschlagen (${describeError(error)})`,
          at: Date.now(),
          kind: 'read',
          recoverable: false,
        });
        continue;
      }
      absorbRecoveredRead(key, current);
      recovered.push(key);
    }

    // 2) Ausstehende Stände schreiben.
    for (const key of [...pending.keys()]) {
      const value = resolvePending(key);
      if (value === undefined) continue;
      let current: string | null;
      try {
        current = storage.getItem(key);
      } catch (error) {
        // Lesefehler ist KEIN leerer Schlüssel: nichts schreiben, nichts verwerfen.
        retryWanted = true;
        lastCause.set(key, describeError(error));
        const secured = nothingToSave(key, value) || secure(key, value, 'read-failed');
        if (!secured) enqueueUnsaved(key, value, 'read-failed');
        setFailure({
          key,
          message: `Lesen fehlgeschlagen (${describeError(error)})`,
          at: Date.now(),
          kind: 'read',
          recoverable: secured,
        });
        continue;
      }
      clearFailure(key, ['read']);

      const known = baseline.get(key);

      // Leerer Anfangsstand ohne gespeicherte Basis: kein Eintrag anlegen.
      if (known === null && nothingToSave(key, value)) {
        pending.delete(key);
        continue;
      }

      if (known !== undefined && current === known) {
        // Speicher entspricht der Basis — sicher zu schreiben.
        // Identischer Inhalt: kein redundantes `localStorage.setItem`, aber Konfliktprüfung lief bereits.
        if (value === known) {
          pending.delete(key);
          clearFailure(key, ['read', 'write']);
          for (let i = unsaved.length - 1; i >= 0; i -= 1) {
            const entry = unsaved[i]!;
            if (entry.key === key && entry.reason !== 'conflict') unsaved.splice(i, 1);
          }
          continue;
        }
      } else if (known === undefined && current === null) {
        // Basis unbekannt, Speicher leer: nichts zu überschreiben.
        if (nothingToSave(key, value)) {
          pending.delete(key);
          continue;
        }
      } else if (known !== undefined && known !== null && current === null) {
        // Bewusst geleert (z. B. „Clear site data“, anderer Tab): nicht zurückschreiben.
        pending.delete(key);
        baseline.set(key, null);
        const secured = quarantine(key, value, 'conflict');
        setFailure({
          key,
          message:
            'Der gespeicherte Plan wurde extern gelöscht. Dein letzter Stand ist in dieser Sitzung gesichert.',
          at: Date.now(),
          kind: 'conflict',
          recoverable: secured,
        });
        onExternalClear?.(key);
        continue;
      } else {
        // Konflikt: Der Speicher enthält einen anderen Stand als diese Seite kennt.
        // Der eigene Stand wird gesichert, NICHT geschrieben. Der externe Stand bleibt
        // unangetastet, wird aber VOR dem nächsten Überschreiben gesichert.
        pending.delete(key);
        const external = current as string; // In diesem Zweig ist der Speicher nicht leer.
        const ownSecured = quarantine(key, value, 'conflict');
        const externalSecured = quarantine(key, external, 'conflict');
        baseline.set(key, external);
        setFailure({
          key,
          message:
            'Der Speicher wurde in einem anderen Tab oder extern geändert. Dein letzter Stand wurde nicht übernommen und ist in dieser Sitzung gesichert.',
          at: Date.now(),
          kind: 'conflict',
          recoverable: ownSecured && externalSecured,
        });
        continue;
      }

      // Nie über fremde Daten schreiben, solange deren Sicherung nicht gelungen ist.
      if (hasUnsavedExternal(key)) {
        retryWanted = true;
        continue;
      }

      try {
        storage.setItem(key, value);
        baseline.set(key, value);
        pending.delete(key);
        clearFailure(key, ['read', 'write']);
        // Ältere, nur vorübergehend gesicherte Stände dieses Keys sind durch den geschriebenen
        // Stand ersetzt. Konfliktsicherungen bleiben — sie sind fremde Daten.
        for (let i = unsaved.length - 1; i >= 0; i -= 1) {
          const entry = unsaved[i]!;
          if (entry.key === key && entry.reason !== 'conflict') unsaved.splice(i, 1);
        }
      } catch (error) {
        retryWanted = true;
        lastCause.set(key, describeError(error));
        const secured = nothingToSave(key, value) || secure(key, value, 'write-failed');
        if (!secured) enqueueUnsaved(key, value, 'write-failed');
        setFailure({
          key,
          message: describeError(error),
          at: Date.now(),
          kind: 'write',
          recoverable: secured,
        });
      }
    }

    secureUnsaved();
    if (readFailed.size > 0 || unsaved.length > 0 || pending.size > 0) retryWanted = true;
    finish(retryWanted, touchedKeys);

    // Erst nach Abschluss des Laufs: das Rehydrieren darf den Adapter nicht mitten im Lauf verändern.
    recovered.forEach((key) => onReadRecovered?.(key));
  };

  /** Versucht alle ungesicherten Stände erneut zu sichern; gesicherte werden entfernt. */
  const secureUnsaved = () => {
    for (const entry of [...unsaved]) {
      if (secure(entry.key, entry.value, entry.reason)) {
        unsaved.splice(unsaved.indexOf(entry), 1);
      }
    }
  };

  /**
   * Meldung zu einem zurückgehaltenen fremden Plan. Der Text folgt dem Zustand: solange nicht
   * gesichert, „nicht gesichert“ mit `recoverable: false`; danach „gesichert“.
   */
  const retainedFailure = (key: string, secured: boolean): SaveFailure =>
    secured
      ? {
          key,
          message:
            'Der gespeicherte Plan wurde gesichert, bevor er ersetzt wird. Dein aktueller Stand ist im Arbeitsspeicher.',
          at: Date.now(),
          kind: 'conflict',
          recoverable: true,
        }
      : {
          key,
          message:
            'Der gespeicherte Plan konnte nicht gesichert werden. Er wird nicht überschrieben, solange die Sicherung fehlschlägt. Dein aktueller Stand bleibt in diesem Tab erhalten. Diesen Tab offen lassen.',
          at: Date.now(),
          kind: 'conflict',
          recoverable: false,
          retrying: retryTimer !== null,
        };

  /** Fehlerzustände nach einem Lauf festlegen und den Wiederholungsversuch einplanen. */
  const finish = (retryWanted: boolean, touchedKeys: Set<string>) => {
    if (retryWanted || unsaved.length > 0 || readFailed.size > 0) scheduleRetry();
    else clearRetry();
    const retrying = retryTimer !== null;

    for (const key of touchedKeys) {
      // `unsaved` ist die einzige Wahrheit: Wer dort noch steht, ist nicht gesichert.
      const unsecured = hasUnsaved(key);

      // Konfliktmeldungen nachziehen, damit `recoverable` nicht veraltet.
      const conflict = failures.get(failureId(key, 'conflict'));
      if (conflict && conflict.recoverable !== !unsecured) {
        failures.set(failureId(key, 'conflict'), { ...conflict, recoverable: !unsecured });
        notifyIfChanged();
      }

      if (retainedKeys.has(key)) {
        if (unsecured) {
          // Noch nicht gesichert: die Meldung bleibt ehrlich „nicht gesichert“.
          setFailure(retainedFailure(key, false));
        } else if (pending.has(key)) {
          // Gesichert, der Schreibvorgang des Nutzerstandes steht aber noch aus.
          setFailure(retainedFailure(key, true));
        } else {
          // Gesichert und geschrieben: die Warnung ist erledigt.
          retainedKeys.delete(key);
          clearFailure(key, ['conflict']);
        }
      }

      if (unsecured) {
        setFailure({
          key,
          message: `Dieser Stand liegt nur im Speicher dieses Tabs, weil die Sicherung in der Sitzung fehlgeschlagen ist. Diesen Tab offen lassen.${
            lastCause.has(key) ? ` Ursache: ${lastCause.get(key)}.` : ''
          }`,
          at: Date.now(),
          kind: 'recovery',
          recoverable: false,
          retrying,
        });
      } else {
        clearFailure(key, ['recovery']);
      }
    }
    setRetrying(retrying);
  };

  adapterHooks.add({ flush, hasUnsecured: () => unsaved.length > 0 || pending.size > 0 });

  const retainExternal = (key: string, value: string) => {
    retainedKeys.add(key);
    const secured = quarantine(key, value, 'conflict');
    if (!secured) scheduleRetry();
    setFailure(retainedFailure(key, secured));
  };

  const adapter: StateStorage = {
    getItem: (name) => {
      let value: string | null;
      try {
        value = getStorage().getItem(name);
      } catch (error) {
        // Fehler beim Rehydrieren: nach außen melden, NICHT als leerer Speicher behandeln.
        // Ein kontrollierter Wiederholungsversuch liest erneut und löst dann genau ein
        // Nachladen aus. Bis dahin bleibt der Plan im Speicher unangetastet.
        readFailed.add(name);
        lastCause.set(name, describeError(error));
        setFailure({
          key: name,
          message: `Lesen fehlgeschlagen (${describeError(error)})`,
          at: Date.now(),
          kind: 'read',
          recoverable: false,
          retrying: true,
        });
        scheduleRetry();
        throw error;
      }
      if (readFailed.has(name)) {
        // Erfolgreiches Wiederlesen: ein Nutzerstand von vor dem Lesen wird gesichert, bevor
        // zustand den gespeicherten Plan übernimmt.
        absorbRecoveredRead(name, value);
      } else {
        baseline.set(name, value);
        clearFailure(name, ['read']);
      }
      return value;
    },
    setItem: (name, value) => {
      pending.set(name, value);
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
    },
    removeItem: (name) => {
      // Explizites Entfernen (z. B. „Plan zurücksetzen“): erst der Speicher. Gelingt das nicht,
      // bleibt alles unverändert. Danach verwerfen wir, was den Schlüssel sonst zurückschriebe:
      // ausstehende Schreibvorgänge und ungesicherte Stände dieses Schlüssels. Fremde
      // Konfliktsicherungen bleiben erhalten, weil es fremde Nutzerdaten sind.
      getStorage().removeItem(name);
      batched(() => {
        pending.delete(name);
        readFailed.delete(name);
        baseline.set(name, null);
        for (let i = unsaved.length - 1; i >= 0; i -= 1) {
          const entry = unsaved[i]!;
          if (entry.key === name && entry.reason !== 'conflict') unsaved.splice(i, 1);
        }
        if (!hasUnsavedExternal(name)) {
          retainedKeys.delete(name);
          clearFailure(name, ['conflict']);
        }
        clearFailure(name, ['read', 'write']);
        finish(false, new Set([name]));
      });
    },
  };
  const setDeferredItem = (name: string, serialize: () => string) => {
    pending.set(name, serialize);
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, delayMs);
  };

  retainers.set(adapter, retainExternal);
  flushers.set(adapter, flush);
  deferredWriters.set(adapter, setDeferredItem);
  return adapter;
}

/**
 * Führt ausstehende, entprellte Schreibvorgänge eines Planer-Storage-Adapters sofort aus.
 * Wird vor Projektwechseln, Neuanlagen oder Duplikaten genutzt, damit keine frischen
 * Änderungen im 200-ms-Debounce-Fenster verloren gehen.
 */
export function flushPlannerStorage(adapter: StateStorage = plannerDebouncedStorage): void {
  const flush = flushers.get(adapter);
  if (flush) flush();
}

/**
 * Plant einen Schreibvorgang ein, dessen Serialisierung erst beim Flush (Debounce-Timer,
 * Seiten-Lifecycle oder Recovery-Lesen) ausgeführt wird.
 */
export function scheduleDeferredWrite(adapter: StateStorage, key: string, serialize: () => string): void {
  const schedule = deferredWriters.get(adapter);
  if (!schedule) throw new Error('scheduleDeferredWrite: unbekannter Speicher-Adapter');
  schedule(key, serialize);
}

/**
 * Hält einen fremden Planstand zurück, der NICHT gesichert werden konnte, bevor er ersetzt würde.
 * Der Adapter blockiert Schreibvorgänge auf den Schlüssel, bis die Sicherung gelingt; die UI
 * meldet `recoverable: false`, solange das so ist.
 */
export function retainExternalValue(adapter: StateStorage, key: string, value: string): void {
  const retain = retainers.get(adapter);
  if (!retain) throw new Error('retainExternalValue: unbekannter Speicher-Adapter');
  retain(key, value);
}

function batched(work: () => void): void {
  batchDepth += 1;
  try {
    work();
  } finally {
    batchDepth -= 1;
    notifyIfChanged();
  }
}

function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

/**
 * Ein gespeicherter Planstand ohne jeden Knoten und jede Kante. Solche Stände
 * entstehen nur aus dem Anfangszustand des Stores, bevor der Einstieg (Starter,
 * Vorlage, geteilter Plan) entschieden hat — nie aus Nutzerarbeit.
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

/**
 * Liest die Wiederherstellung. Wirft bei nicht lesbarem Speicher oder beschädigtem Inhalt.
 * Ein beschädigter Inhalt wird vor einer Neuanlage NICHT überschrieben (siehe
 * {@link writePlannerRecovery}).
 */
function readRecoveryStrict(): PlannerRecoveryEntry[] {
  const raw = window.sessionStorage.getItem(PLANNER_RECOVERY_STORAGE_KEY);
  if (raw === null) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('Wiederherstellung hat ein unerwartetes Format');
  return parsed as PlannerRecoveryEntry[];
}

/** Alle gesicherten Planstände dieser Sitzung (älteste zuerst). Fehler ergeben `[]`. */
export function readPlannerRecoverySnapshots(): PlannerRecoveryEntry[] {
  try {
    return readRecoveryStrict();
  } catch {
    return [];
  }
}

/**
 * Sichert einen Planstand im Session-Speicher. Gibt `true` nur zurück, wenn der
 * Eintrag nach dem Schreiben nachweislich wieder lesbar ist.
 *
 * Nichts wird abgeschnitten: Ältere Sicherungen werden nie still entfernt. Ist die
 * Obergrenze {@link PLANNER_RECOVERY_LIMIT} erreicht, meldet die Funktion `false` (nicht
 * gesichert). Ein Speicher, der voll oder beschädigt ist, ebenso.
 */
/** Höchstzahl gesicherter Stände je Sitzung. Jeder Stand ist ein ganzer Plan; ohne Grenze füllt sich der Session-Speicher. */
export const PLANNER_RECOVERY_LIMIT = 20;

export function writePlannerRecovery(key: string, value: string, reason: BackupReason): boolean {
  try {
    let entries: PlannerRecoveryEntry[];
    try {
      entries = readRecoveryStrict();
    } catch (error) {
      // Beschädigter Inhalt: unangetastet als eigener Schlüssel erhalten, dann neu anfangen.
      const raw = window.sessionStorage.getItem(PLANNER_RECOVERY_STORAGE_KEY);
      if (raw === null) throw error;
      // Eindeutiger Schlüssel: Zwei Beschädigungen im selben Zeitstempel dürfen sich nicht überschreiben.
      let archiveKey = `${PLANNER_RECOVERY_STORAGE_KEY}-unlesbar-${Date.now()}`;
      for (let n = 1; window.sessionStorage.getItem(archiveKey) !== null; n += 1) {
        archiveKey = `${PLANNER_RECOVERY_STORAGE_KEY}-unlesbar-${Date.now()}-${n}`;
      }
      window.sessionStorage.setItem(archiveKey, raw);
      window.sessionStorage.removeItem(PLANNER_RECOVERY_STORAGE_KEY);
      entries = [];
    }
    // Bereits gesichert (z. B. Wiederholung desselben Standes): nichts doppelt anlegen.
    if (entries.some((entry) => entry.key === key && entry.value === value)) return true;
    // Obergrenze je Sitzung: Ist sie erreicht, wird NICHTS still entfernt. Die Sicherung gilt
    // als nicht bestätigt; der Stand bleibt im Speicher des Tabs (siehe `unsaved`).
    if (entries.length >= PLANNER_RECOVERY_LIMIT) return false;
    entries.push({ key, value, reason, at: Date.now() });
    const serialized = JSON.stringify(entries);
    window.sessionStorage.setItem(PLANNER_RECOVERY_STORAGE_KEY, serialized);
    // Nachweis: nur ein wieder lesbarer Eintrag gilt als gesichert.
    return window.sessionStorage.getItem(PLANNER_RECOVERY_STORAGE_KEY) === serialized;
  } catch {
    return false;
  }
}

/**
 * Entfernt genau EINEN gesicherten Stand (Schlüssel, Wert und Zeitstempel müssen passen).
 * `false`, wenn der Stand nicht (mehr) vorhanden ist oder der Speicher nicht lesbar war.
 */
export function removePlannerRecoverySnapshot(entry: PlannerRecoveryEntry): boolean {
  try {
    const entries = readRecoveryStrict();
    const index = entries.findIndex(
      (candidate) =>
        candidate.key === entry.key && candidate.value === entry.value && candidate.at === entry.at
    );
    if (index < 0) return false;
    entries.splice(index, 1);
    if (entries.length === 0) {
      window.sessionStorage.removeItem(PLANNER_RECOVERY_STORAGE_KEY);
      return true;
    }
    const serialized = JSON.stringify(entries);
    window.sessionStorage.setItem(PLANNER_RECOVERY_STORAGE_KEY, serialized);
    return window.sessionStorage.getItem(PLANNER_RECOVERY_STORAGE_KEY) === serialized;
  } catch {
    return false;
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

/** Debounced Storage-Adapter für einen Planer-Speicher (Produktion: localStorage). */
export function createPlannerStorage(getStorage: () => StorageLike): StateStorage {
  return createDebouncedStorage(
    getStorage,
    200,
    (key) => plannerClearListeners.forEach((listener) => listener(key)),
    (key, value) => key === PLANNER_STORAGE_KEY && isEmptyPlannerSnapshot(value),
    (key, value, reason) => writePlannerRecovery(key, value, reason),
    (key) => plannerReadRecoveredListeners.forEach((listener) => listener(key))
  );
}

/** Debounced Storage-Adapter des Planer-Stores. */
export const plannerDebouncedStorage = createPlannerStorage(() => window.localStorage);
