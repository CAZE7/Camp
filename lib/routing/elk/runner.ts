import { buildElkGraph, parseElkResult, type ElkGraph, type ElkLayoutResult, type ElkPlan } from './graph';
import type { ElkWorkerReply, ElkWorkerRequest } from './elk.worker';

/**
 * WP-4 (#393): ELK-Runner — asynchrone Ausführung im gebündelten Modul-Web-Worker
 * mit echtem Timeout-Abbruch und Letzte-Anfrage-gewinnt (Worker-Vertrag P-6, Spec §6.3).
 *
 * Transportstrategie:
 * - Browser (`typeof Worker !== 'undefined'`): eigener Modul-Web-Worker
 *   (`./elk.worker.ts`), der `elkjs/lib/elk.bundled.js` erst im Worker-Thread
 *   lazy lädt. So bleiben Initial-Bundle (~1,45 MiB) und Layout-Rechenzeit vom
 *   Main-Thread fern und `timeoutMs` kann echte hängende Layouts per
 *   `worker.terminate()` sofort abbrechen.
 * - Tests/Node (`typeof Worker === 'undefined'`): Lazy-In-Process-Fallback auf
 *   `elkjs/lib/elk.bundled.js` mit identischem, deterministischem Ergebnis.
 *
 * Verträge:
 * - TIMEOUT: `layoutWithElk` terminiert den aktiven Worker nach `timeoutMs`
 *   sofort, verwirft die Referenz und lehnt mit `ElkTimeoutError` ab — der
 *   Aufrufer fällt auf Dagre zurück.
 * - WORKER-FEHLER: `onerror`/`onmessageerror` terminieren den defekten Worker,
 *   leeren die Referenz und lehnen ab (Fallback auf Dagre; Folgeaufruf startet
 *   einen frischen Worker).
 * - LETZTE ANFRAGE GEWINNT: `createElkSession` terminiert überholte laufende
 *   Worker-Berechnungen sofort und löst veraltete Aufrufe mit
 *   `{ stale: true, result: null }` auf.
 */

export class ElkTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`ELK-Layout nach ${timeoutMs} ms abgebrochen — Fallback auf bestehenden Router`);
    this.name = 'ElkTimeoutError';
  }
}

/** Default-Timeout: großzügig über dem 100+-Kanten-Referenzplan (<1 s). */
export const ELK_TIMEOUT_MS = 3000;

type ElkInstance = { layout: (graph: ElkGraph) => Promise<ElkGraph> };
type ElkConstructor = new () => ElkInstance;

/** Minimale strukturelle Worker-Schnittstelle für Browser-Worker und deterministische Unit-Tests. */
export type ElkWorkerLike = {
  onmessage: ((event: MessageEvent<ElkWorkerReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
  postMessage: (message: ElkWorkerRequest) => void;
  terminate: () => void;
};

export type ElkWorkerFactory = () => ElkWorkerLike;

let elkInstanceOverride: ElkInstance | null = null;
let inProcessElkInstance: ElkInstance | null = null;
let workerFactoryOverride: ElkWorkerFactory | null = null;
let nextRequestId = 0;

/** Einzelner warmer Idle-Worker für sequenzielle `layoutWithElk`-Aufrufe. */
let idleSharedWorker: ElkWorkerLike | undefined;

function defaultBrowserWorkerFactory(): ElkWorkerLike {
  return new Worker(new URL('./elk.worker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as ElkWorkerLike;
}

function resolveWorkerFactory(): ElkWorkerFactory | null {
  if (elkInstanceOverride !== null) return null;
  if (workerFactoryOverride !== null) return workerFactoryOverride;
  if (typeof Worker !== 'undefined') return defaultBrowserWorkerFactory;
  return null;
}

/** Lazy-Singleton für Nicht-Browser-Umgebungen (Vitest jsdom, Node-Skripte). */
async function getInProcessElk(): Promise<ElkInstance> {
  if (elkInstanceOverride) return elkInstanceOverride;
  if (inProcessElkInstance) return inProcessElkInstance;
  const mod = (await import('elkjs/lib/elk.bundled.js')) as unknown as {
    default: ElkConstructor;
  };
  const Elk = mod.default;
  inProcessElkInstance = new Elk();
  return inProcessElkInstance;
}

function disposeIdleSharedWorker(): void {
  if (idleSharedWorker) {
    idleSharedWorker.terminate();
    idleSharedWorker = undefined;
  }
}

/** @internal Nur für Tests: In-Process-Instanz austauschen/zurücksetzen. */
export function setElkInstanceForTest(instance: ElkInstance | null): void {
  elkInstanceOverride = instance;
}

/** @internal Nur für Tests: Worker-Factory injizieren/zurücksetzen (terminiert warmen Worker). */
export function setElkWorkerFactoryForTest(factory: ElkWorkerFactory | null): void {
  disposeIdleSharedWorker();
  workerFactoryOverride = factory;
}

type WorkerRunOutcome = { stale: true } | { stale: false; result: ElkGraph };

type ElkWorkerClient = {
  request: (graph: ElkGraph, timeoutMs: number) => Promise<WorkerRunOutcome>;
  cancel: () => void;
  dispose: () => void;
};

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

type WorkerExecutionHandle = {
  promise: Promise<WorkerRunOutcome>;
  cancel: () => void;
};

/**
 * Sendet einen Graphen an einen aktiven Worker, überwacht `timeoutMs` und
 * `onerror`/`onmessageerror`, und räumt Handler + Timer beim ersten Abschluss
 * (Antwort, Fehler, Timeout oder expliziter Abbruch) garantiert auf.
 */
function executeOnWorker(
  active: ElkWorkerLike,
  graph: ElkGraph,
  timeoutMs: number,
  hooks: {
    onHealthyFinish: () => void;
    onTerminate: () => void;
  }
): WorkerExecutionHandle {
  const requestId = ++nextRequestId;
  let cancelImpl: () => void = () => {};

  const promise = new Promise<WorkerRunOutcome>((resolve, reject) => {
    let done = false;
    const detach = (): boolean => {
      if (done) return false;
      done = true;
      clearTimeout(timer);
      active.onmessage = null;
      active.onerror = null;
      active.onmessageerror = null;
      return true;
    };

    const failAndTerminate = (error: Error) => {
      if (detach()) {
        hooks.onTerminate();
        reject(error);
      }
    };

    const timer = setTimeout(() => {
      failAndTerminate(new ElkTimeoutError(timeoutMs));
    }, timeoutMs);

    cancelImpl = () => {
      if (detach()) {
        hooks.onTerminate();
        resolve({ stale: true });
      }
    };

    active.onmessage = (event: MessageEvent<ElkWorkerReply>) => {
      const reply = event.data;
      if (!reply || reply.id !== requestId) return;
      if (!detach()) return;
      hooks.onHealthyFinish();
      if ('error' in reply) {
        reject(new Error(reply.error));
      } else {
        resolve({ stale: false, result: reply.result });
      }
    };

    active.onerror = (event: ErrorEvent) => {
      failAndTerminate(new Error(event.message || 'ELK-Worker fehlgeschlagen.'));
    };

    active.onmessageerror = () => {
      failAndTerminate(new Error('ELK-Worker-Antwort konnte nicht gelesen werden.'));
    };

    try {
      active.postMessage({ id: requestId, graph });
    } catch (error) {
      failAndTerminate(toError(error));
    }
  });

  return { promise, cancel: () => cancelImpl() };
}

/**
 * Ein Worker, eine aktive Anfrage — Lebenszyklus-Muster mit echtem
 * `terminate()` bei Timeout, Fehler oder Abbruch durch eine neuere Anfrage.
 */
function createElkWorkerClient(getFactory: () => ElkWorkerFactory): ElkWorkerClient {
  let worker: ElkWorkerLike | undefined;
  let cancelPending: (() => void) | undefined;

  const terminate = () => {
    if (worker) {
      worker.terminate();
      worker = undefined;
    }
  };

  const cancel = () => {
    cancelPending?.();
    cancelPending = undefined;
  };

  return {
    cancel,
    dispose() {
      cancel();
      terminate();
    },
    request(graph: ElkGraph, timeoutMs: number): Promise<WorkerRunOutcome> {
      cancel();
      let active: ElkWorkerLike;
      try {
        active = worker ?? (worker = getFactory()());
      } catch (error) {
        return Promise.reject(toError(error));
      }

      const handle = executeOnWorker(active, graph, timeoutMs, {
        onHealthyFinish: () => {
          cancelPending = undefined;
        },
        onTerminate: () => {
          cancelPending = undefined;
          terminate();
        },
      });
      cancelPending = handle.cancel;
      return handle.promise;
    },
  };
}

/**
 * Führt genau einen Graph-Lauf im Worker aus. Nutzt den warmen Idle-Worker,
 * sofern frei; parallele Aufrufe erhalten einen eigenen Einmal-Worker, damit
 * sie sich nicht gegenseitig abbrechen.
 */
async function runGraphInWorker(
  graph: ElkGraph,
  timeoutMs: number,
  createWorker: ElkWorkerFactory
): Promise<ElkGraph> {
  const leasedFromIdle = idleSharedWorker;
  idleSharedWorker = undefined;

  let active: ElkWorkerLike;
  try {
    active = leasedFromIdle ?? createWorker();
  } catch (error) {
    throw toError(error);
  }

  const handle = executeOnWorker(active, graph, timeoutMs, {
    onHealthyFinish: () => {
      if (idleSharedWorker === undefined && resolveWorkerFactory() === createWorker) {
        idleSharedWorker = active;
      } else {
        active.terminate();
      }
    },
    onTerminate: () => {
      active.terminate();
    },
  });

  const outcome = await handle.promise;
  // `runGraphInWorker` ruft `handle.cancel()` nie auf — outcome ist immer frisch.
  return (outcome as { stale: false; result: ElkGraph }).result;
}

async function runGraphInProcess(graph: ElkGraph, timeoutMs: number): Promise<ElkGraph> {
  const elk = await getInProcessElk();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      elk.layout(graph),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ElkTimeoutError(timeoutMs)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Einmaliges Layout mit Timeout (im Browser per Modul-Web-Worker, sonst In-Process). */
export async function layoutWithElk(
  plan: ElkPlan,
  options?: { timeoutMs?: number }
): Promise<ElkLayoutResult> {
  const timeoutMs = options?.timeoutMs ?? ELK_TIMEOUT_MS;
  const graph = buildElkGraph(plan);
  const workerFactory = resolveWorkerFactory();
  const result = workerFactory
    ? await runGraphInWorker(graph, timeoutMs, workerFactory)
    : await runGraphInProcess(graph, timeoutMs);
  return parseElkResult(result);
}

export type ElkSessionResult = { stale: false; result: ElkLayoutResult } | { stale: true; result: null };

export type ElkSession = {
  /**
   * Neue Layout-Anfrage; terminiert laufende Worker-Berechnungen und
   * invalidiert alle früheren Anfragen. Veraltete Antworten lösen mit
   * `stale: true` auf (statt zu rejecten) — der Aufrufer prüft das Flag und
   * schreibt nur frische Ergebnisse.
   */
  request: (plan: ElkPlan, options?: { timeoutMs?: number }) => Promise<ElkSessionResult>;
  /** Sequenznummer der letzten Anfrage (Diagnose/Tests). */
  currentSeq: () => number;
};

/** Serialisierung für Drag-Szenarien: die letzte Anfrage gewinnt (P-6). */
export function createElkSession(): ElkSession {
  let seq = 0;
  let boundFactory: ElkWorkerFactory | null = null;
  let workerClient: ElkWorkerClient | null = null;

  const ensureClient = (factory: ElkWorkerFactory): ElkWorkerClient => {
    if (workerClient && boundFactory === factory) return workerClient;
    workerClient?.dispose();
    boundFactory = factory;
    workerClient = createElkWorkerClient(() => factory);
    return workerClient;
  };

  return {
    async request(plan, options) {
      const mySeq = ++seq;
      const timeoutMs = options?.timeoutMs ?? ELK_TIMEOUT_MS;
      const graph = buildElkGraph(plan);
      const workerFactory = resolveWorkerFactory();

      if (workerFactory) {
        const client = ensureClient(workerFactory);
        try {
          const outcome = await client.request(graph, timeoutMs);
          if (outcome.stale || mySeq !== seq) return { stale: true, result: null };
          return { stale: false, result: parseElkResult(outcome.result) };
        } catch (error) {
          if (mySeq !== seq) return { stale: true, result: null };
          throw error;
        }
      }

      // Falls zuvor ein Worker lief, jetzt sauber beenden.
      workerClient?.cancel();

      try {
        const result = await runGraphInProcess(graph, timeoutMs);
        if (mySeq !== seq) return { stale: true, result: null };
        return { stale: false, result: parseElkResult(result) };
      } catch (error) {
        // Auch Fehler veralteter Anfragen sind bedeutungslos.
        if (mySeq !== seq) return { stale: true, result: null };
        throw error;
      }
    },
    currentSeq: () => seq,
  };
}
