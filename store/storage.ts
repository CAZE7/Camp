import type { StateStorage } from 'zustand/middleware';

import { PLANNER_STORAGE_KEY } from '../lib/storageKeys';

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
};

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
  skipEmptyWithoutBaseline?: (key: string, value: string) => boolean
): StateStorage {
  const pending = new Map<string, string>();
  /** Schlüssel, die in dieser Sitzung gelesen oder geschrieben wurden. */
  const acknowledged = new Set<string>();
  /**
   * Basis je Schlüssel: der Wert, den diese Seite zuletzt gelesen oder selbst
   * geschrieben hat (`null` = nichts vorhanden). Ein Flush darf nur schreiben,
   * solange der Speicher noch genau dieser Basis entspricht.
   */
  const baseline = new Map<string, string | null>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (pending.size === 0) return;
    // Kein `window` mehr = kein Storage mehr: Der Flush kann feuern, nachdem die
    // Seite (oder die jsdom-Umgebung eines Tests) bereits abgeräumt wurde — ein
    // ausstehender Schreibvorgang ist dann hinfällig, werfen darf er nicht
    // (CI: `ReferenceError: window is not defined` aus einem hängenden Timer).
    if (typeof window === 'undefined') {
      pending.clear();
      return;
    }

    let storage: StorageLike;
    try {
      storage = getStorage();
    } catch (error) {
      // Der Storage selbst ist nicht erreichbar (z. B. blockiert). Werte
      // behalten und melden — Wegwerfen wäre der stille Datenverlust.
      reportSaveFailure({ key: '(storage)', message: describeError(error), at: Date.now() });
      return;
    }

    let failed = 0;
    pending.forEach((value, key) => {
      // Compare-and-set gegen die Basis (AP-3): Ein ausstehender Stand stammt
      // von der Basis dieser Seite. Hat sich der Speicher inzwischen von außen
      // geändert (anderer Tab, „Clear site data“, Test-/Import-Injektion), ist
      // der Stand veraltet und darf den neueren nicht überschreiben — sonst
      // kippt der beim Verlassen der Seite gespülte Leerstand den frischen Plan.
      let current: string | null;
      try {
        current = storage.getItem(key);
      } catch {
        current = null;
      }
      const known = baseline.get(key);
      if (known === null && skipEmptyWithoutBaseline?.(key, value)) {
        pending.delete(key);
        return;
      }
      if (known !== undefined && current !== known) {
        pending.delete(key);
        baseline.set(key, current);
        if (current === null && acknowledged.has(key)) {
          acknowledged.delete(key);
          onExternalClear?.(key);
        }
        return;
      }
      try {
        storage.setItem(key, value);
        baseline.set(key, value);
        pending.delete(key);
      } catch (error) {
        failed += 1;
        reportSaveFailure({ key, message: describeError(error), at: Date.now() });
      }
    });
    if (failed === 0) {
      reportSaveFailure(null); // alles geschrieben — Meldung zurücknehmen
    }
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
      const value = getStorage().getItem(name);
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

/** Debounced Storage-Adapter des Planer-Stores. */
export const plannerDebouncedStorage = createDebouncedStorage(
  () => window.localStorage,
  200,
  (key) => plannerClearListeners.forEach((listener) => listener(key)),
  (key, value) => key === PLANNER_STORAGE_KEY && isEmptyPlannerSnapshot(value)
);
