import type { ElkGraph } from './graph';

/**
 * Bundler-gestützter Modul-Web-Worker für elkjs (P-6).
 *
 * Lädt `elkjs/lib/elk.bundled.js` erst bei der ersten Layout-Anfrage innerhalb
 * des Worker-Threads, hält den ~1,45 MiB-Engine-Parse vom Main-Thread fern und
 * liefert entweder den gelayouteten Graphen oder eine strukturierte Fehlermeldung
 * zurück. Bei Timeout oder überholter Anfrage kann der Aufrufer diesen Worker
 * per `terminate()` sofort abbrechen.
 */

export type ElkWorkerRequest = {
  id: number;
  graph: ElkGraph;
};

export type ElkWorkerReply = { id: number; result: ElkGraph } | { id: number; error: string };

export type ElkWorkerInstance = {
  layout: (graph: ElkGraph) => Promise<ElkGraph>;
};

type ElkWorkerConstructor = new () => ElkWorkerInstance;

export type ElkWorkerScope = {
  onmessage: ((event: MessageEvent<ElkWorkerRequest>) => void) | null;
  postMessage: (message: ElkWorkerReply) => void;
};

let workerElkInstance: ElkWorkerInstance | null = null;

/** Lazy-Singleton im Worker-Thread: elk.bundled.js wird genau einmal geladen. */
export async function getWorkerElk(): Promise<ElkWorkerInstance> {
  if (workerElkInstance) return workerElkInstance;
  // elkjs/lib/elk.bundled.js überschreibt beim Laden im Web-Worker-Kontext
  // (`typeof document === 'undefined' && typeof self !== 'undefined'`)
  // `self.onmessage` mit seinem internen Dispatcher. Wir sichern und stellen
  // den eigenen Handler wieder her, damit Folgeaufrufe auf demselben warmen
  // Worker zuverlässig ankommen.
  const scope = typeof self !== 'undefined' ? (self as unknown as Partial<ElkWorkerScope>) : undefined;
  const previousOnMessage = scope?.onmessage;
  try {
    const mod = (await import('elkjs/lib/elk.bundled.js')) as unknown as {
      default: ElkWorkerConstructor;
    };
    const Elk = mod.default;
    workerElkInstance = new Elk();
    return workerElkInstance;
  } finally {
    if (scope && previousOnMessage !== undefined && scope.onmessage !== previousOnMessage) {
      scope.onmessage = previousOnMessage;
    }
  }
}

/** Führt eine einzelne Worker-Anfrage aus und fängt alle Fehler strukturiert ab. */
export async function handleElkWorkerRequest(
  request: ElkWorkerRequest,
  loadElk: () => Promise<ElkWorkerInstance> = getWorkerElk
): Promise<ElkWorkerReply> {
  try {
    const elk = await loadElk();
    const result = await elk.layout(request.graph);
    return { id: request.id, result };
  } catch (error) {
    return {
      id: request.id,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Bindet den Nachrichten-Handler an den gegebenen Worker-Scope. */
export function attachElkWorker(
  scope: ElkWorkerScope,
  loadElk: () => Promise<ElkWorkerInstance> = getWorkerElk
): void {
  scope.onmessage = (event: MessageEvent<ElkWorkerRequest>) => {
    void handleElkWorkerRequest(event.data, loadElk).then((reply) => {
      scope.postMessage(reply);
    });
  };
}

// Im echten Dedicated Web Worker existiert `self.WorkerGlobalScope` (in jsdom/Window nicht).
// Bewusst KEIN `typeof window === 'undefined'`: Next.js/SWC faltet `typeof window`
// im Client-Build zu `"object"` und würde die Registrierung per Dead-Code-Elimination entfernen.
if (
  typeof self !== 'undefined' &&
  typeof (self as unknown as { WorkerGlobalScope?: unknown }).WorkerGlobalScope === 'function'
) {
  attachElkWorker(self as unknown as ElkWorkerScope);
}
