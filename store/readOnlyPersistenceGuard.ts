/**
 * Synchroner Wächter für den schreibgeschützten Share-Modus (`#plan=…&view=ro`).
 *
 * Zustand-`persist` ruft `storage.setItem` synchron innerhalb von `set()` auf.
 * Solange dieser Wächter aktiv ist, verwirft der Planer-Storage-Adapter alle
 * Schreibvorgänge auf `PLANNER_STORAGE_KEY`, damit ein geöffneter Nur-Lese-Link
 * den lokalen Plan des Nutzers niemals überschreibt.
 */
let readOnlyPersistenceSuppressed = false;

export function isReadOnlyPersistenceSuppressed(): boolean {
  return readOnlyPersistenceSuppressed;
}

export function setReadOnlyPersistenceSuppressed(suppressed: boolean): void {
  readOnlyPersistenceSuppressed = suppressed;
}
