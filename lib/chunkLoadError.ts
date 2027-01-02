/**
 * Reine Erkennung von Chunk- und Dynamic-Import-Ladefehlern.
 *
 * Wird nach statischen Deployments (veraltete Chunk-Hashes im Browser-Tab) oder
 * bei instabilen Mobilfunkverbindungen ausgelöst. Bewusst ohne React- oder
 * Next.js-Imports (ADR-0008, `scripts/architecture/libBoundary.test.ts`).
 */

const CHUNK_ERROR_RE =
  /\bChunkLoadError\b|Loading (?:CSS )?chunk\b|\bchunk\b.*\btimed?\s*out\b|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;

const MAX_CAUSE_DEPTH = 4;

function inspectChunkError(error: unknown, seen: Set<object>, depth: number): boolean {
  if (depth > MAX_CAUSE_DEPTH || error == null) return false;
  if (typeof error === 'string') return CHUNK_ERROR_RE.test(error);
  if (typeof error !== 'object' || seen.has(error)) return false;
  seen.add(error);

  const record = error as { name?: unknown; code?: unknown; message?: unknown; cause?: unknown };
  if (record.name === 'ChunkLoadError' || record.code === 'CSS_CHUNK_LOAD_FAILED') return true;
  if (typeof record.message === 'string' && CHUNK_ERROR_RE.test(record.message)) return true;
  return record.cause !== undefined && inspectChunkError(record.cause, seen, depth + 1);
}

/**
 * Prüft, ob ein abgefangener Fehler auf einen fehlgeschlagenen JS-/CSS-Chunk
 * oder einen fehlgeschlagenen dynamischen Modul-Import hinweist.
 */
export function isChunkLoadError(error: unknown): boolean {
  return inspectChunkError(error, new Set<object>(), 0);
}
