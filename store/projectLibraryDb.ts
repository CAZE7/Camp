import {
  LEGACY_PLANNER_STORAGE_KEY,
  PLANNER_STORAGE_KEY,
  PROJECT_LIBRARY_DB_NAME,
  PROJECT_LIBRARY_DB_VERSION,
  PROJECT_LIBRARY_MANIFEST_KEY,
  PROJECT_LIBRARY_STORE_NAME,
  type MinimalStorage,
} from '../lib/storageKeys';
import { type PlannerProjectContent, sanitizePlannerProjectContent } from './projectFile';
import { migratePlannerPersisted } from './slices/persistence';

/**
 * IndexedDB-Snapshot-Speicher und leichtgewichtiges Manifest für die lokale
 * Projektbibliothek.
 *
 * Architektur:
 *  - Das Manifest (`PROJECT_LIBRARY_MANIFEST_KEY` in `localStorage`) hält nur
 *    Metadaten (ID, Titel, Zeitstempel, Bauteil-/Leitungszahlen, aktives Projekt).
 *    So bleibt `localStorage` winzig, selbst bei vielen gespeicherten Projekten.
 *  - Die vollständigen Plan-Snapshots (`PlannerProjectContent`) liegen in
 *    IndexedDB (`PROJECT_LIBRARY_DB_NAME` / `projects`).
 *  - Jeder Snapshot durchläuft beim Schreiben UND beim Lesen
 *    `sanitizePlannerProjectContent` (`stripNodeMeasurement` + Schema-Prüfung).
 */

export const PROJECT_LIBRARY_MANIFEST_VERSION = 1;
export const DEFAULT_INITIAL_PROJECT_TITLE = 'Mein Plan';
export const DEFAULT_NEW_PROJECT_TITLE = 'Neues Projekt';
export const MAX_PROJECT_TITLE_LENGTH = 80;

export interface ProjectLibraryEntry {
  readonly id: string;
  title: string;
  readonly createdAt: string;
  updatedAt: string;
  nodeCount: number;
  edgeCount: number;
}

export interface ProjectLibraryManifest {
  version: typeof PROJECT_LIBRARY_MANIFEST_VERSION;
  activeProjectId: string;
  projects: ProjectLibraryEntry[];
}

export interface ProjectSnapshotRecord {
  id: string;
  content: PlannerProjectContent;
  updatedAt: string;
}

export interface ProjectSnapshotStore {
  isAvailable(): boolean;
  openCheck(): Promise<void>;
  get(id: string): Promise<PlannerProjectContent | null>;
  put(id: string, content: PlannerProjectContent, updatedAt: string): Promise<void>;
  delete(id: string): Promise<void>;
}

/** Erzeugt eine unveränderliche Projekt-ID. */
export function createProjectId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const suffix = Math.random().toString(36).slice(2, 10);
  return `proj-${Date.now()}-${suffix}`;
}

/** Bereinigt einen Nutzertitel (Trim + Längenbegrenzung). */
export function normalizeProjectTitle(raw: string, fallback: string = DEFAULT_NEW_PROJECT_TITLE): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return fallback;
  return trimmed.slice(0, MAX_PROJECT_TITLE_LENGTH);
}

/** Leitet aus einem Dateinamen (z. B. `mein-24v-van.json`) einen Projekttitel ab. */
export function deriveImportProjectTitle(fileName: string): string {
  const base = fileName.replace(/\.json$/i, '').trim();
  return normalizeProjectTitle(base, 'Importiertes Projekt');
}

/** Zählt alle Bauteile und Leitungen (Elektrik + Wasser) für die Bibliotheks-Übersicht. */
export function computeProjectCounts(content: PlannerProjectContent): {
  nodeCount: number;
  edgeCount: number;
} {
  return {
    nodeCount: content.nodes.length + content.waterNodes.length,
    edgeCount: content.edges.length + content.waterEdges.length,
  };
}

function getDefaultLocalStorage(): MinimalStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isEntryShape(value: unknown): value is ProjectLibraryEntry {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    v.id.length > 0 &&
    typeof v.title === 'string' &&
    typeof v.createdAt === 'string' &&
    typeof v.updatedAt === 'string' &&
    typeof v.nodeCount === 'number' &&
    Number.isFinite(v.nodeCount) &&
    v.nodeCount >= 0 &&
    typeof v.edgeCount === 'number' &&
    Number.isFinite(v.edgeCount) &&
    v.edgeCount >= 0
  );
}

/** Liest und validiert das Projekt-Manifest aus `localStorage`. */
export function readProjectLibraryManifest(
  storage: MinimalStorage | null = getDefaultLocalStorage()
): ProjectLibraryManifest | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(PROJECT_LIBRARY_MANIFEST_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

  const record = parsed as Record<string, unknown>;
  if (!Array.isArray(record.projects)) return null;

  const seen = new Set<string>();
  const projects: ProjectLibraryEntry[] = [];
  for (const item of record.projects) {
    if (!isEntryShape(item) || seen.has(item.id)) continue;
    seen.add(item.id);
    projects.push({
      id: item.id,
      title: normalizeProjectTitle(item.title, DEFAULT_INITIAL_PROJECT_TITLE),
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      nodeCount: Math.trunc(item.nodeCount),
      edgeCount: Math.trunc(item.edgeCount),
    });
  }

  if (projects.length === 0) return null;

  const activeId =
    typeof record.activeProjectId === 'string' && seen.has(record.activeProjectId)
      ? record.activeProjectId
      : projects[0]!.id;

  return {
    version: PROJECT_LIBRARY_MANIFEST_VERSION,
    activeProjectId: activeId,
    projects,
  };
}

/** Schreibt das leichtgewichtige Projekt-Manifest in `localStorage`. */
export function writeProjectLibraryManifest(
  manifest: ProjectLibraryManifest,
  storage: MinimalStorage | null = getDefaultLocalStorage()
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(PROJECT_LIBRARY_MANIFEST_KEY, JSON.stringify(manifest));
    return true;
  } catch {
    return false;
  }
}

/** Entfernt das Projekt-Manifest aus `localStorage`. */
export function clearProjectLibraryManifest(storage: MinimalStorage | null = getDefaultLocalStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(PROJECT_LIBRARY_MANIFEST_KEY);
  } catch {
    // Blockierter Speicher — nichts zu entfernen.
  }
}

/**
 * Liest einen bestehenden Einzelplan aus `PLANNER_STORAGE_KEY` oder (falls dort
 * noch nichts liegt) aus `LEGACY_PLANNER_STORAGE_KEY` (mit einmaliger Übernahme
 * auf den neuen Schlüssel) und sanitisiert ihn als `PlannerProjectContent`.
 */
export function readLegacyOrActivePlanSnapshot(
  storage: MinimalStorage | null = getDefaultLocalStorage()
): PlannerProjectContent | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(PLANNER_STORAGE_KEY);
    if (raw === null) {
      const legacy = storage.getItem(LEGACY_PLANNER_STORAGE_KEY);
      if (legacy !== null) {
        raw = legacy;
        try {
          storage.setItem(PLANNER_STORAGE_KEY, legacy);
        } catch {
          // Übernahme darf nicht am Kontingent scheitern.
        }
      }
    }
  } catch {
    return null;
  }
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as { state?: unknown; version?: unknown };
    if (!parsed || typeof parsed !== 'object') return null;
    const stateCandidate = parsed.state ?? parsed;
    const version = typeof parsed.version === 'number' ? parsed.version : 0;
    const migrated = migratePlannerPersisted(stateCandidate, version);
    return sanitizePlannerProjectContent(migrated);
  } catch {
    return null;
  }
}

/**
 * Produktive IndexedDB-Implementierung von `ProjectSnapshotStore`.
 * Jeder Fehler (Privatmodus, blockierter Speicher, QuotaExceededError) wird
 * sauber propagiert, damit der Store in den Einzelplan-Fallback schalten kann.
 */
export function createIndexedDbSnapshotStore(dbName: string = PROJECT_LIBRARY_DB_NAME): ProjectSnapshotStore {
  let dbPromise: Promise<IDBDatabase> | null = null;

  const openDb = (): Promise<IDBDatabase> => {
    if (typeof indexedDB === 'undefined' || indexedDB === null) {
      return Promise.reject(new Error('IndexedDB ist in diesem Browser nicht verfügbar.'));
    }
    if (dbPromise) return dbPromise;

    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        request = indexedDB.open(dbName, PROJECT_LIBRARY_DB_VERSION);
      } catch (error) {
        dbPromise = null;
        reject(error instanceof Error ? error : new Error(String(error)));
        return;
      }

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(PROJECT_LIBRARY_STORE_NAME)) {
          db.createObjectStore(PROJECT_LIBRARY_STORE_NAME, { keyPath: 'id' });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        dbPromise = null;
        reject(request.error ?? new Error('IndexedDB konnte nicht geöffnet werden.'));
      };

      request.onblocked = () => {
        dbPromise = null;
        reject(new Error('IndexedDB ist durch einen anderen Tab blockiert.'));
      };
    });

    return dbPromise;
  };

  return {
    isAvailable: () => typeof indexedDB !== 'undefined' && indexedDB !== null,
    openCheck: async () => {
      await openDb();
    },
    get: async (id) => {
      const db = await openDb();
      return new Promise<PlannerProjectContent | null>((resolve, reject) => {
        let tx: IDBTransaction;
        try {
          tx = db.transaction(PROJECT_LIBRARY_STORE_NAME, 'readonly');
        } catch (error) {
          dbPromise = null;
          reject(error instanceof Error ? error : new Error(String(error)));
          return;
        }
        const req = tx.objectStore(PROJECT_LIBRARY_STORE_NAME).get(id);
        req.onsuccess = () => {
          const record = req.result as ProjectSnapshotRecord | undefined;
          if (!record || !record.content) {
            resolve(null);
            return;
          }
          resolve(sanitizePlannerProjectContent(record.content));
        };
        req.onerror = () => reject(req.error ?? new Error('Projekt konnte nicht geladen werden.'));
      });
    },
    put: async (id, content, updatedAt) => {
      const sanitized = sanitizePlannerProjectContent(content);
      const db = await openDb();
      return new Promise<void>((resolve, reject) => {
        let tx: IDBTransaction;
        try {
          tx = db.transaction(PROJECT_LIBRARY_STORE_NAME, 'readwrite');
        } catch (error) {
          dbPromise = null;
          reject(error instanceof Error ? error : new Error(String(error)));
          return;
        }
        const record: ProjectSnapshotRecord = { id, content: sanitized, updatedAt };
        tx.objectStore(PROJECT_LIBRARY_STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Projekt konnte nicht gespeichert werden.'));
        tx.onabort = () => reject(tx.error ?? new Error('Speichervorgang abgebrochen.'));
      });
    },
    delete: async (id) => {
      const db = await openDb();
      return new Promise<void>((resolve, reject) => {
        let tx: IDBTransaction;
        try {
          tx = db.transaction(PROJECT_LIBRARY_STORE_NAME, 'readwrite');
        } catch (error) {
          dbPromise = null;
          reject(error instanceof Error ? error : new Error(String(error)));
          return;
        }
        tx.objectStore(PROJECT_LIBRARY_STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Projekt konnte nicht gelöscht werden.'));
        tx.onabort = () => reject(tx.error ?? new Error('Löschvorgang abgebrochen.'));
      });
    },
  };
}
