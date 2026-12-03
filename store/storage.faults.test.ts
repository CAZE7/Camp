/**
 * AP-3 Fehler-Injektion: Recovery-Ausfall darf nie still Daten verlieren.
 *
 * Alle Fehler werden deterministisch über `Storage.prototype` injiziert (kein Sleep, kein
 * Retry-Zählen im Test). Zeit läuft nur über Fake-Timer; Backoff: 1 s, 2 s, 4 s …
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PLANNER_STORAGE_KEY } from '../lib/storageKeys';
import { retainExternalValue } from './storage';
import {
  clearPlannerRecoverySnapshots,
  createDebouncedStorage,
  createPlannerStorage,
  getSaveFailure,
  listSaveFailures,
  readPlannerRecoverySnapshots,
  resetSaveFailure,
  resetStorageAdaptersForTests,
  subscribePlannerStorageCleared,
  PLANNER_RECOVERY_LIMIT,
  writePlannerRecovery,
} from './storage';

const KEY = PLANNER_STORAGE_KEY;
const plan = (id: string) =>
  JSON.stringify({ state: { nodes: [{ id }], edges: [], waterNodes: [], waterEdges: [] }, version: 1 });

type Fault = { remaining: number; key?: string; error: Error };
const faults = {
  localGet: [] as Fault[],
  localSet: [] as Fault[],
  sessionGet: [] as Fault[],
  sessionSet: [] as Fault[],
};

/** Liefert den Fehler, falls ein Fault für diesen Zugriff noch aktiv ist (verbraucht ihn). */
function take(list: Fault[], key: string): Error | undefined {
  const fault = list.find((entry) => entry.remaining > 0 && (!entry.key || entry.key === key));
  if (!fault) return undefined;
  fault.remaining -= 1;
  return fault.error;
}

/** Wirft `times` Mal (Standard: immer) bei diesem Zugriff. */
const failing = (message: string, times = Infinity, key?: string): Fault => ({
  remaining: times,
  key,
  error: new Error(message),
});
const quota = (times = Infinity, key?: string): Fault => {
  const error = new Error('Speicher voll');
  error.name = 'QuotaExceededError';
  return { remaining: times, key, error };
};

// Original sichern, bevor der Spy installiert wird. Der Aufruf erfolgt später mit `call(target)`.
// eslint-disable-next-line @typescript-eslint/unbound-method
const originalGet = Storage.prototype.getItem;
// eslint-disable-next-line @typescript-eslint/unbound-method
const originalSet = Storage.prototype.setItem;

beforeEach(() => {
  vi.useFakeTimers();
  resetSaveFailure();
  resetStorageAdaptersForTests();
  window.localStorage.clear();
  window.sessionStorage.clear();
  faults.localGet = [];
  faults.localSet = [];
  faults.sessionGet = [];
  faults.sessionSet = [];
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key: string) {
    const fault =
      this === window.localStorage
        ? take(faults.localGet, key)
        : this === window.sessionStorage
          ? take(faults.sessionGet, key)
          : undefined;
    if (fault) throw fault;
    return originalGet.call(this, key);
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
    this: Storage,
    key: string,
    value: string
  ) {
    const fault =
      this === window.localStorage
        ? take(faults.localSet, key)
        : this === window.sessionStorage
          ? take(faults.sessionSet, key)
          : undefined;
    if (fault) throw fault;
    return originalSet.call(this, key, value);
  });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetSaveFailure();
  resetStorageAdaptersForTests();
});

/** Adapter mit echter Session-Sicherung (wie in Produktion), Speicher = localStorage. */
const planStorage = (onClear?: (key: string) => void) => {
  if (onClear) subscribePlannerStorageCleared(onClear);
  return createPlannerStorage(() => window.localStorage);
};

/** Rohwert ohne Fault-Injektion — für Assertions, die den Speicher selbst prüfen. */
const rawLocal = (key: string) => originalGet.call(window.localStorage, key);

/** Ein anderer Tab schreibt den Plan. */
const externalWrite = (value: string) => window.localStorage.setItem(KEY, value);

describe('AP-3 Fehler-Injektion — Recovery darf nie still Daten verlieren', () => {
  it('1. sessionStorage.getItem wirft: eigener Stand bleibt im Speicher, externer Plan unangetastet, Ausfall sichtbar', () => {
    externalWrite(plan('extern'));
    const storage = planStorage();
    expect(storage.getItem(KEY)).toBe(plan('extern'));
    externalWrite(plan('extern2'));
    faults.sessionGet = [failing('Session blockiert')];

    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);

    expect(rawLocal(KEY)).toBe(plan('extern2'));
    expect(getSaveFailure()).toMatchObject({ key: KEY, kind: 'recovery', recoverable: false });
    expect(getSaveFailure()!.message).toContain('nur im Speicher dieses Tabs');

    // Sobald der Session-Speicher wieder lesbar ist, wird der eigene Stand gesichert.
    faults.sessionGet = [];
    vi.advanceTimersByTime(1_000);
    const entries = readPlannerRecoverySnapshots();
    expect(entries.map((entry) => entry.value)).toContain(plan('eigen'));
    expect(listSaveFailures().map((f) => f.kind)).toEqual(['conflict']);
    expect(getSaveFailure()).toMatchObject({ kind: 'conflict', recoverable: true });
    expect(rawLocal(KEY)).toBe(plan('extern2'));
  });

  it('2. sessionStorage.setItem wirft: Sicherung scheitert sichtbar, wird erneut versucht (1 s) und danach gesichert', () => {
    externalWrite(plan('extern'));
    const storage = planStorage();
    void storage.getItem(KEY);
    externalWrite(plan('extern2'));
    faults.sessionSet = [failing('Session voll')];

    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);
    expect(getSaveFailure()).toMatchObject({ kind: 'recovery', recoverable: false, retrying: true });
    expect(readPlannerRecoverySnapshots()).toEqual([]);

    faults.sessionSet = [];
    vi.advanceTimersByTime(999);
    expect(readPlannerRecoverySnapshots()).toEqual([]); // Backoff: erst nach 1 s
    vi.advanceTimersByTime(1);
    // Reihenfolge der Ereignisse: der eigene Stand zuerst, dann der externe.
    expect(readPlannerRecoverySnapshots().map((entry) => entry.value)).toEqual([
      plan('eigen'),
      plan('extern2'),
    ]);
    expect(getSaveFailure()).toMatchObject({ kind: 'conflict', recoverable: true });
  });

  it('3. localStorage-Lesefehler plus Recovery-Fehler: kein onExternalClear, Stand bleibt, wird nach Erholung geschrieben', () => {
    const onClear = vi.fn();
    const storage = planStorage(onClear);
    expect(storage.getItem(KEY)).toBeNull();
    faults.localGet = [failing('Lesen blockiert')];
    faults.sessionSet = [failing('Session blockiert')];

    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);

    expect(onClear).not.toHaveBeenCalled();
    expect(rawLocal(KEY)).toBeNull();
    expect(
      listSaveFailures()
        .map((f) => f.kind)
        .sort()
    ).toEqual(['read', 'recovery']);
    expect(getSaveFailure()).toMatchObject({ kind: 'recovery', recoverable: false });

    faults.localGet = [];
    faults.sessionSet = [];
    vi.advanceTimersByTime(1_000);

    expect(rawLocal(KEY)).toBe(plan('eigen'));
    expect(onClear).not.toHaveBeenCalled();
    expect(listSaveFailures()).toEqual([]);
  });

  it('4. Konflikt plus Recovery-Fehler: wird nicht als erfolgreicher Save gemeldet', () => {
    externalWrite(plan('extern'));
    const storage = planStorage();
    void storage.getItem(KEY);
    externalWrite(plan('extern2'));
    faults.sessionSet = [failing('Session blockiert')];

    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);

    const kinds = listSaveFailures().map((f) => f.kind);
    expect(kinds).toContain('conflict');
    expect(kinds).toContain('recovery');
    expect(getSaveFailure()).not.toBeNull();
    expect(getSaveFailure()!.recoverable).toBe(false);
  });

  it('5. Recovery gelingt erst beim zweiten Versuch: Konflikt bleibt, eigener Stand wird nachgesichert', () => {
    externalWrite(plan('extern'));
    const storage = planStorage();
    void storage.getItem(KEY);
    externalWrite(plan('extern2'));
    // Der Session-Speicher bleibt beim ersten Lauf (inkl. Sofort-Wiederholung) blockiert.
    faults.sessionSet = [failing('Session kurz blockiert')];

    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);
    expect(getSaveFailure()).toMatchObject({ kind: 'recovery', recoverable: false, retrying: true });

    // Erst jetzt ist der Speicher wieder frei: der zweite Versuch (Backoff 1 s) sichert nach.
    faults.sessionSet = [];
    vi.advanceTimersByTime(1_000);
    expect(readPlannerRecoverySnapshots().map((entry) => entry.value)).toEqual([
      plan('eigen'),
      plan('extern2'),
    ]);
    expect(getSaveFailure()).toMatchObject({ kind: 'conflict', recoverable: true });
  });

  it('6a. Reload nach fehlgeschlagener Recovery: Browser warnt vor dem Verlassen, externer Plan bleibt erhalten', () => {
    externalWrite(plan('extern'));
    const storage = planStorage();
    void storage.getItem(KEY);
    externalWrite(plan('extern2'));
    faults.sessionSet = [failing('Session blockiert')];
    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);

    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true); // Nutzer wird gefragt, statt still zu verlieren

    // „Reload“: alter Adapter ist weg, neuer liest den externen Plan.
    vi.clearAllTimers();
    resetStorageAdaptersForTests();
    const afterReload = planStorage();
    expect(afterReload.getItem(KEY)).toBe(plan('extern2'));
    expect(rawLocal(KEY)).toBe(plan('extern2'));
    // Ohne Sicherung ist der eigene Stand nach dem Verlassen nicht mehr da — das ist der
    // Grund der Warnung oben, nicht ein stiller Verlust.
    expect(readPlannerRecoverySnapshots()).toEqual([]);
  });

  it('6b. Reload bei funktionierender Recovery: keine Warnung, der Stand ist gesichert', () => {
    externalWrite(plan('extern'));
    const storage = planStorage();
    void storage.getItem(KEY);
    externalWrite(plan('extern2'));
    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);

    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
    expect(readPlannerRecoverySnapshots().map((entry) => entry.value)).toContain(plan('eigen'));
  });

  it('7. Recovery enthält mehrere Planstände in der Reihenfolge der Ereignisse', () => {
    externalWrite(plan('x0'));
    const storage = planStorage();
    void storage.getItem(KEY);

    externalWrite(plan('x1'));
    void storage.setItem(KEY, plan('y1'));
    vi.advanceTimersByTime(200);

    externalWrite(plan('x2'));
    void storage.setItem(KEY, plan('y2'));
    vi.advanceTimersByTime(200);

    expect(readPlannerRecoverySnapshots().map((entry) => entry.value)).toEqual([
      plan('y1'),
      plan('x1'),
      plan('y2'),
      plan('x2'),
    ]);
  });

  it('8. Ein neuer externer Plan bleibt unangetastet, auch über wiederholte Versuche und neue eigene Änderungen', () => {
    externalWrite(plan('extern'));
    const storage = planStorage();
    void storage.getItem(KEY);
    externalWrite(plan('extern2'));
    faults.sessionSet = [failing('Session blockiert')];

    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);
    void storage.setItem(KEY, plan('eigen-2'));
    vi.advanceTimersByTime(60_000); // viele Wiederholungen

    expect(rawLocal(KEY)).toBe(plan('extern2'));
    expect(getSaveFailure()).not.toBeNull();
    expect(getSaveFailure()!.recoverable).toBe(false);
  });

  it('9. Ein eigener Planstand bleibt wiederherstellbar — auch nach einem Reload', () => {
    externalWrite(plan('extern'));
    const storage = planStorage();
    void storage.getItem(KEY);
    externalWrite(plan('extern2'));
    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);

    resetStorageAdaptersForTests();
    const entries = readPlannerRecoverySnapshots();
    expect(entries).toContainEqual(
      expect.objectContaining({ key: KEY, value: plan('eigen'), reason: 'conflict' })
    );
    clearPlannerRecoverySnapshots();
    expect(readPlannerRecoverySnapshots()).toEqual([]);
  });

  it('10. Ein erfolgreicher Save entfernt nur die tatsächlich erledigten Fehlerzustände', () => {
    // Der Plan-Schlüssel bleibt unsicher (Sicherung scheitert dauerhaft); der Preferences-Schlüssel
    // schlägt einmal beim Schreiben fehl und wird danach erfolgreich geschrieben.
    const storage = createDebouncedStorage(
      () => window.localStorage,
      200,
      undefined,
      undefined,
      (key) => key !== KEY
    );
    window.localStorage.setItem(KEY, plan('extern'));
    void storage.getItem(KEY);
    externalWrite(plan('extern2'));
    void storage.setItem(KEY, plan('eigen'));
    void storage.getItem('prefs');
    void storage.setItem('prefs', '{"p":1}');
    faults.localSet = [failing('Prefs blockiert', 1, 'prefs')];

    vi.advanceTimersByTime(200);
    const before = listSaveFailures()
      .map((f) => `${f.kind}:${f.key}`)
      .sort();
    expect(before).toEqual(['conflict:' + KEY, 'recovery:' + KEY, 'write:prefs'].sort());

    vi.advanceTimersByTime(1_000);
    expect(window.localStorage.getItem('prefs')).toBe('{"p":1}');
    const after = listSaveFailures()
      .map((f) => `${f.kind}:${f.key}`)
      .sort();
    expect(after).toEqual(['conflict:' + KEY, 'recovery:' + KEY].sort());
  });

  it('11. Schreibfehler (QuotaExceededError): Stand ist gesichert, Fehler sichtbar, Wiederholung schreibt ihn', () => {
    const storage = planStorage();
    void storage.getItem(KEY);
    faults.localSet = [quota()];

    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);

    expect(getSaveFailure()).toMatchObject({ kind: 'write', recoverable: true, retrying: true });
    expect(getSaveFailure()!.message).toContain('QuotaExceededError');
    expect(readPlannerRecoverySnapshots()).toEqual([
      expect.objectContaining({ key: KEY, value: plan('eigen'), reason: 'write-failed' }),
    ]);

    faults.localSet = [];
    vi.advanceTimersByTime(1_000);
    expect(rawLocal(KEY)).toBe(plan('eigen'));
    expect(getSaveFailure()).toBeNull();
  });

  it('12. Ohne Sicherungsweg bleibt der Stand im Speicher und der Ausfall ist sichtbar (kein stiller Verlust)', () => {
    externalWrite(plan('extern'));
    const storage = createDebouncedStorage(() => window.localStorage);
    void storage.getItem(KEY);
    externalWrite(plan('extern2'));
    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);

    expect(rawLocal(KEY)).toBe(plan('extern2'));
    expect(getSaveFailure()).toMatchObject({ kind: 'recovery', recoverable: false });
  });

  it('wiederholte Fehlversuche erzeugen keine doppelten Sicherungen desselben Standes', () => {
    const storage = planStorage();
    void storage.getItem(KEY);
    // Lesen bleibt blockiert, die Sicherung funktioniert: jede Wiederholung sichert denselben Stand.
    faults.localGet = [failing('Lesen blockiert')];

    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(60_000); // viele Wiederholungen mit Backoff
    expect(readPlannerRecoverySnapshots().filter((entry) => entry.value === plan('eigen'))).toHaveLength(1);

    // Der Backoff ist inzwischen am Maximum (30 s): der nächste Versuch kommt spätestens dann.
    faults.localGet = [];
    vi.advanceTimersByTime(30_000);
    expect(readPlannerRecoverySnapshots().filter((entry) => entry.value === plan('eigen'))).toHaveLength(1);
    expect(rawLocal(KEY)).toBe(plan('eigen'));
    expect(listSaveFailures()).toEqual([]);
  });

  it('writePlannerRecovery beschädigt keinen vorhandenen Inhalt, sondern sichert ihn separat', () => {
    window.sessionStorage.setItem('elektroplaner-planner-recovery-v1', '{kaputt');
    expect(writePlannerRecovery(KEY, plan('eigen'), 'conflict')).toBe(true);
    const keys = Object.keys(window.sessionStorage);
    expect(keys.some((k) => k.startsWith('elektroplaner-planner-recovery-v1-unlesbar-'))).toBe(true);
    expect(readPlannerRecoverySnapshots().map((entry) => entry.value)).toEqual([plan('eigen')]);
  });
  it('zwei beschädigte Wiederherstellungen im selben Zeitstempel gehen nicht verloren', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    window.sessionStorage.setItem('elektroplaner-planner-recovery-v1', '{kaputt-eins');
    expect(writePlannerRecovery(KEY, plan('eins'), 'conflict')).toBe(true);
    // Zweite Beschädigung, derselbe Zeitstempel (fake Timer friert Date.now ein).
    window.sessionStorage.setItem('elektroplaner-planner-recovery-v1', '{kaputt-zwei');
    expect(writePlannerRecovery(KEY, plan('zwei'), 'conflict')).toBe(true);
    const archived = Object.keys(window.sessionStorage)
      .filter((k) => k.startsWith('elektroplaner-planner-recovery-v1-unlesbar-'))
      .map((k) => window.sessionStorage.getItem(k));
    expect(archived.sort()).toEqual(['{kaputt-eins', '{kaputt-zwei']);
  });
  it('mehrere aufeinanderfolgende QuotaExceededErrors: jeder ungespeicherte Stand bleibt wiederherstellbar und wird danach geschrieben', () => {
    const storage = planStorage();
    void storage.getItem(KEY);
    faults.localSet = [quota(3)];

    // Jeder Schreibversuch scheitert genau einmal (Debounce 200 ms, Wiederholung frühestens nach 1 s).
    void storage.setItem(KEY, plan('a'));
    vi.advanceTimersByTime(200);
    void storage.setItem(KEY, plan('b'));
    vi.advanceTimersByTime(200);
    void storage.setItem(KEY, plan('c'));
    vi.advanceTimersByTime(200);

    // Drei Fehlschläge: alle drei Stände sind gesichert, nichts wurde still verworfen.
    expect(readPlannerRecoverySnapshots().map((entry) => entry.value)).toEqual([
      plan('a'),
      plan('b'),
      plan('c'),
    ]);
    expect(getSaveFailure()).toMatchObject({ kind: 'write', recoverable: true, retrying: true });

    // Die Fehler sind erschöpft: der Wiederholungsversuch schreibt den neuesten Stand.
    vi.advanceTimersByTime(1_000);
    expect(rawLocal(KEY)).toBe(plan('c'));
    expect(getSaveFailure()).toBeNull();
  });

  it('wiederholte Lifecycle-Events (pagehide, beforeunload, visibilitychange) sichern einen Stand nur einmal', () => {
    const storage = planStorage();
    void storage.getItem(KEY);
    faults.localSet = [quota()];
    void storage.setItem(KEY, plan('eigen'));

    for (let i = 0; i < 3; i += 1) {
      window.dispatchEvent(new Event('pagehide'));
      window.dispatchEvent(new Event('beforeunload'));
      document.dispatchEvent(new Event('visibilitychange'));
    }

    expect(readPlannerRecoverySnapshots().filter((entry) => entry.value === plan('eigen'))).toHaveLength(1);
    expect(readPlannerRecoverySnapshots()).toHaveLength(1);
  });
  it('retainExternalValue: fremder Plan wird nicht überschrieben, solange er ungesichert ist; die Meldung folgt dem Zustand', () => {
    externalWrite(plan('extern'));
    const storage = planStorage();
    void storage.getItem(KEY);
    faults.sessionSet = [failing('Speicher voll', Infinity)];

    const conflictFailure = () => listSaveFailures().find((f) => f.kind === 'conflict') ?? null;
    retainExternalValue(storage, KEY, plan('extern'));
    expect(conflictFailure()).toMatchObject({ recoverable: false, retrying: true });

    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);
    expect(rawLocal(KEY)).toBe(plan('extern'));
    expect(conflictFailure()).toMatchObject({ recoverable: false });

    // Sicherung wieder möglich: gesichert, Schreibvorgang steht noch aus → ehrlich „gesichert“.
    faults.sessionSet = [];
    vi.advanceTimersByTime(1_000);
    expect(readPlannerRecoverySnapshots().map((entry) => entry.value)).toEqual([plan('extern')]);
    expect(conflictFailure()).toMatchObject({ recoverable: true });
    expect(conflictFailure()!.message).toContain('wurde gesichert');

    // Nach dem erfolgreichen Schreiben ist die Warnung erledigt.
    vi.advanceTimersByTime(60_000);
    expect(rawLocal(KEY)).toBe(plan('eigen'));
    expect(listSaveFailures().filter((f) => f.kind === 'conflict')).toEqual([]);
    expect(getSaveFailure()).toBeNull();
  });
});

describe('Zurücksetzen und Obergrenze der Wiederherstellung', () => {
  it('R1. Zurücksetzen verwirft den ausstehenden Schreibvorgang: der Abschluss-Flush schreibt den Plan nicht zurück', () => {
    const storage = planStorage();
    void storage.getItem(KEY);
    void storage.setItem(KEY, plan('eigen'));
    storage.removeItem(KEY);

    window.dispatchEvent(new Event('pagehide'));
    vi.advanceTimersByTime(5_000);

    expect(rawLocal(KEY)).toBeNull();
    expect(getSaveFailure()).toBeNull();
  });

  it('R2. Zurücksetzen verwirft ungesicherte Stände des Schlüssels: keine Meldung bleibt stehen, nichts wird zurückgeschrieben', () => {
    const storage = planStorage();
    void storage.getItem(KEY);
    faults.localSet = [quota()];
    faults.sessionSet = [failing('Sitzung blockiert')];
    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);
    expect(listSaveFailures().some((f) => f.key === KEY && f.recoverable === false)).toBe(true);

    faults.localSet = [];
    storage.removeItem(KEY);
    vi.advanceTimersByTime(60_000);

    expect(rawLocal(KEY)).toBeNull();
    expect(listSaveFailures()).toEqual([]);
  });

  it('R3. Zurücksetzen verliert keine fremde Konfliktsicherung: der externe Plan bleibt wiederherstellbar', () => {
    externalWrite(plan('extern-alt'));
    const storage = planStorage();
    void storage.getItem(KEY);
    faults.sessionSet = [failing('Sitzung blockiert')];
    externalWrite(plan('extern-neu'));
    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);
    expect(listSaveFailures().some((f) => f.kind === 'conflict' && f.recoverable === false)).toBe(true);

    storage.removeItem(KEY);
    expect(listSaveFailures().some((f) => f.kind === 'conflict' && f.recoverable === false)).toBe(true);

    faults.sessionSet = [];
    vi.advanceTimersByTime(60_000);

    expect(rawLocal(KEY)).toBeNull();
    expect(readPlannerRecoverySnapshots().map((entry) => entry.value)).toContain(plan('extern-neu'));
  });

  it('R4. Schlägt das Entfernen selbst fehl, bleibt der Stand unverändert und wird weiter geschrieben', () => {
    const storage = planStorage();
    void storage.getItem(KEY);
    void storage.setItem(KEY, plan('eigen'));
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => {
      throw new Error('Entfernen blockiert');
    });

    expect(() => storage.removeItem(KEY)).toThrow('Entfernen blockiert');
    vi.advanceTimersByTime(200);

    expect(rawLocal(KEY)).toBe(plan('eigen'));
  });

  it('R5. Die Obergrenze je Sitzung verwirft nichts still: der 21. Stand wird nicht gesichert, die ersten bleiben', () => {
    for (let i = 0; i < PLANNER_RECOVERY_LIMIT; i += 1) {
      expect(writePlannerRecovery(KEY, plan(`stand-${i}`), 'conflict')).toBe(true);
    }
    expect(writePlannerRecovery(KEY, plan('zu-viel'), 'conflict')).toBe(false);

    const entries = readPlannerRecoverySnapshots();
    expect(entries).toHaveLength(PLANNER_RECOVERY_LIMIT);
    expect(entries[0]!.value).toBe(plan('stand-0'));
    expect(entries.some((entry) => entry.value === plan('zu-viel'))).toBe(false);
  });

  it('R6. Bei erreichter Obergrenze wird ein fremder Plan NICHT überschrieben und die Meldung ist ehrlich', () => {
    for (let i = 0; i < PLANNER_RECOVERY_LIMIT; i += 1) {
      writePlannerRecovery(KEY, plan(`voll-${i}`), 'conflict');
    }
    const storage = planStorage();
    void storage.getItem(KEY);
    // Der fremde Stand entsteht NACH der Basis: erst dann ist es ein Konflikt.
    externalWrite(plan('extern'));
    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);

    expect(rawLocal(KEY)).toBe(plan('extern'));
    expect(listSaveFailures().some((f) => f.kind === 'conflict' && f.recoverable === false)).toBe(true);
    expect(getSaveFailure()?.recoverable).toBe(false);
    expect(readPlannerRecoverySnapshots()).toHaveLength(PLANNER_RECOVERY_LIMIT);
  });

  it('R7. Obergrenze bei eigener Schreibstörung: nichts geht verloren, nach Erholung wird der Stand geschrieben', () => {
    for (let i = 0; i < PLANNER_RECOVERY_LIMIT; i += 1) {
      writePlannerRecovery(KEY, plan(`voll-${i}`), 'conflict');
    }
    const storage = planStorage();
    void storage.getItem(KEY);
    faults.localSet = [quota()];
    void storage.setItem(KEY, plan('eigen'));
    vi.advanceTimersByTime(200);
    expect(getSaveFailure()).toMatchObject({ recoverable: false });

    faults.localSet = [];
    vi.advanceTimersByTime(60_000);

    expect(rawLocal(KEY)).toBe(plan('eigen'));
    expect(getSaveFailure()).toBeNull();
    expect(readPlannerRecoverySnapshots()).toHaveLength(PLANNER_RECOVERY_LIMIT);
  });
});
