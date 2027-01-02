import { describe, expect, it } from 'vitest';
import { isChunkLoadError } from './chunkLoadError';

describe('isChunkLoadError', () => {
  it('erkennt Webpack-ChunkLoadError über den Fehlernamen', () => {
    const error = new Error('Unexpected module failure');
    error.name = 'ChunkLoadError';
    expect(isChunkLoadError(error)).toBe(true);
  });

  it('erkennt Webpack-CSS-Chunk-Fehler über den Fehlercode', () => {
    expect(isChunkLoadError({ code: 'CSS_CHUNK_LOAD_FAILED', message: 'CSS failed' })).toBe(true);
  });

  it.each([
    'Loading chunk 412 failed. (error: https://12v-planer.de/_next/static/chunks/412.js)',
    'Loading CSS chunk 88 failed. (https://12v-planer.de/_next/static/css/88.css)',
    'ChunkLoadError: Loading chunk app-planer failed.',
    'Loading chunk 19 failed. (timeout: https://12v-planer.de/_next/static/chunks/19.js)',
    'Request for chunk 99 timed out after 120000ms',
    'Failed to fetch dynamically imported module: https://12v-planer.de/_next/static/chunks/calc.js',
    'Importing a module script failed.',
    'error loading dynamically imported module: https://12v-planer.de/_next/static/chunks/calc.js',
    'Unable to preload CSS for /assets/style.css',
  ])('erkennt typische Chunk- und Dynamic-Import-Meldungen: %s', (message) => {
    expect(isChunkLoadError(new TypeError(message))).toBe(true);
    expect(isChunkLoadError(message)).toBe(true);
  });

  it('erkennt verschachtelte Chunk-Fehler in error.cause und schützt vor Zyklen', () => {
    const rootCause = new Error('Loading chunk 7 failed.');
    const wrapped = new Error('Lazy import failed', { cause: rootCause });
    expect(isChunkLoadError(wrapped)).toBe(true);

    const cyclic: { message: string; cause?: unknown } = { message: 'Ordinary error' };
    cyclic.cause = cyclic;
    expect(isChunkLoadError(cyclic)).toBe(false);

    // Überschreitet MAX_CAUSE_DEPTH ohne Endlosschleife
    let deep: unknown = new Error('Loading chunk 999 failed.');
    for (let i = 0; i < 6; i += 1) {
      deep = new Error(`Layer ${i}`, { cause: deep });
    }
    expect(isChunkLoadError(deep)).toBe(false);
  });

  it('lehnt normale Laufzeitfehler und Nicht-Fehler-Werte ab', () => {
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError(new TypeError('Failed to fetch'))).toBe(false);
    expect(isChunkLoadError(new RangeError('Invalid array length'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
    expect(isChunkLoadError(42)).toBe(false);
    expect(isChunkLoadError(true)).toBe(false);
    expect(isChunkLoadError({})).toBe(false);
    expect(isChunkLoadError('Unerwarteter Berechnungsfehler')).toBe(false);
  });
});
