import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildElkGraph, parseElkResult, elkGraphIsCloneable, type ElkGraph, type ElkPlan } from './graph';
import {
  createElkSession,
  layoutWithElk,
  setElkInstanceForTest,
  setElkWorkerFactoryForTest,
  ElkTimeoutError,
  type ElkWorkerLike,
} from './runner';
import {
  attachElkWorker,
  getWorkerElk,
  handleElkWorkerRequest,
  type ElkWorkerReply,
  type ElkWorkerRequest,
  type ElkWorkerScope,
} from './elk.worker';
import { generateElkInteractiveOptions, generateElkLayoutOptions } from '../tokens';
import { isOrthogonalPath } from '../geometry';

/**
 * WP-4 (#393): Tests des ELK-Adapters.
 * - Graph-Aufbau: Optionen NUR aus dem Token-Generator, FIXED_ORDER-Ports,
 *   Labels, Worker-Klonbarkeit (P-6).
 * - Ergebnis-Parsing: relative → absolute Koordinaten.
 * - Runner: Timeout → Fallback-Fehler; Session: letzte Anfrage gewinnt.
 * - Echtes elkjs-Layout: orthogonale Routen, deterministisch (ADR 0010),
 *   Zyklen (Camper-Ladekreis) crashen nicht.
 */

const simplePlan: ElkPlan = {
  nodes: [
    { id: 'a', x: 0, y: 0, width: 192, height: 120 },
    { id: 'b', x: 400, y: 0, width: 192, height: 120 },
  ],
  edges: [{ id: 'e1', source: 'a', target: 'b' }],
};

describe('buildElkGraph', () => {
  it('Optionen kommen 1:1 aus dem Token-Generator (kein Hardcode)', () => {
    expect(buildElkGraph(simplePlan).layoutOptions).toEqual(generateElkLayoutOptions());
    expect(buildElkGraph({ ...simplePlan, interactive: true }).layoutOptions).toEqual(
      generateElkInteractiveOptions()
    );
  });

  it('Ports werden mit FIXED_ORDER, Seite und Index übertragen', () => {
    const graph = buildElkGraph({
      ...simplePlan,
      nodes: [
        {
          id: 'a',
          x: 0,
          y: 0,
          width: 192,
          height: 120,
          ports: [
            { id: 'a.plus', side: 'EAST', index: 0 },
            { id: 'a.minus', side: 'EAST', index: 1 },
          ],
        },
        simplePlan.nodes[1]!,
      ],
      edges: [{ id: 'e1', source: 'a', sourcePort: 'a.plus', target: 'b' }],
    });
    const a = graph.children[0]!;
    expect(a.layoutOptions?.['elk.portConstraints']).toBe('FIXED_ORDER');
    expect(a.ports?.map((p) => p.layoutOptions['elk.port.index'])).toEqual(['0', '1']);
    expect(graph.edges[0]!.sources).toEqual(['a.plus']);
  });

  it('Labels reservieren Platz (zentriert bevorzugt)', () => {
    const graph = buildElkGraph({
      ...simplePlan,
      edges: [{ id: 'e1', source: 'a', target: 'b', label: '2,5 mm²' }],
    });
    expect(graph.edges[0]!.labels).toEqual([{ text: '2,5 mm²', width: 88, height: 20 }]);
  });

  it('Worker-Vertrag (P-6): Graph ist strukturiert klonbar', () => {
    expect(elkGraphIsCloneable(buildElkGraph(simplePlan))).toBe(true);
  });
});

describe('parseElkResult', () => {
  const laidOut: ElkGraph = {
    id: 'root',
    layoutOptions: {},
    children: [{ id: 'a', x: 12, y: 12, width: 192, height: 120 }],
    edges: [
      {
        id: 'e1',
        sources: ['a'],
        targets: ['b'],
        sections: [
          {
            startPoint: { x: 204, y: 72 },
            bendPoints: [
              { x: 250, y: 72 },
              { x: 250, y: 130 },
            ],
            endPoint: { x: 300, y: 130 },
          },
        ],
        junctionPoints: [{ x: 250, y: 72 }],
      },
    ],
  };

  it('rechnet Child-Positionen und Sections in absolute Koordinaten um', () => {
    const shifted = parseElkResult(laidOut, { x: 100, y: 50 });
    expect(shifted.nodes.get('a')).toEqual({ x: 112, y: 62 });
    expect(shifted.routes.get('e1')![0]).toEqual({ x: 304, y: 122 });
    expect(shifted.junctions.get('e1')![0]).toEqual({ x: 350, y: 122 });
  });

  it('verkettet Sections ohne doppelte Stoßpunkte', () => {
    const twoSections: ElkGraph = {
      ...laidOut,
      edges: [
        {
          id: 'e1',
          sources: ['a'],
          targets: ['b'],
          sections: [
            { startPoint: { x: 0, y: 0 }, endPoint: { x: 50, y: 0 } },
            { startPoint: { x: 50, y: 0 }, endPoint: { x: 50, y: 80 } },
          ],
        },
      ],
    };
    expect(parseElkResult(twoSections).routes.get('e1')).toEqual([
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 80 },
    ]);
  });
});

describe('layoutWithElk (echtes elkjs)', () => {
  it('liefert orthogonale Routen für den einfachen Plan', async () => {
    const result = await layoutWithElk(simplePlan);
    expect(result.nodes.size).toBe(2);
    const route = result.routes.get('e1')!;
    expect(route.length).toBeGreaterThanOrEqual(2);
    expect(isOrthogonalPath(route)).toBe(true);
  });

  it('ist deterministisch: gleicher Input ⇒ identischer Output (ADR 0010)', async () => {
    const a = await layoutWithElk(simplePlan);
    const b = await layoutWithElk(simplePlan);
    expect(JSON.stringify([...a.routes])).toBe(JSON.stringify([...b.routes]));
    expect(JSON.stringify([...a.nodes])).toBe(JSON.stringify([...b.nodes]));
  });

  it('verkraftet Zyklen (Camper-Ladekreis Solar → MPPT → Batterie → Inverter → Solar)', async () => {
    const cyclic: ElkPlan = {
      nodes: ['solar', 'mppt', 'battery', 'inverter'].map((id, i) => ({
        id,
        x: i * 250,
        y: 0,
        width: 192,
        height: 120,
      })),
      edges: [
        { id: 'e1', source: 'solar', target: 'mppt' },
        { id: 'e2', source: 'mppt', target: 'battery' },
        { id: 'e3', source: 'battery', target: 'inverter' },
        { id: 'e4', source: 'inverter', target: 'solar' }, // Zyklus
      ],
    };
    const result = await layoutWithElk(cyclic);
    expect(result.routes.size).toBe(4);
    for (const route of result.routes.values()) expect(isOrthogonalPath(route)).toBe(true);
  });

  it('Timeout: lehnt mit ElkTimeoutError ab (Fallback-Signal)', async () => {
    setElkInstanceForTest({ layout: () => new Promise(() => {}) }); // hängt für immer
    try {
      await expect(layoutWithElk(simplePlan, { timeoutMs: 30 })).rejects.toThrow(ElkTimeoutError);
    } finally {
      setElkInstanceForTest(null);
    }
  });
});

describe('createElkSession (P-6: letzte Anfrage gewinnt)', () => {
  it('veraltete Antworten kommen als stale zurück, die letzte gewinnt', async () => {
    // Erste Anfrage antwortet LANGSAM, zweite schnell — die erste muss
    // als stale markiert werden, obwohl sie technisch erfolgreich ist.
    let call = 0;
    setElkInstanceForTest({
      layout: (graph) => {
        call++;
        const delay = call === 1 ? 80 : 5;
        return new Promise((resolvePromise) => setTimeout(() => resolvePromise(graph), delay));
      },
    });
    try {
      const session = createElkSession();
      const first = session.request(simplePlan);
      const second = session.request(simplePlan);
      const [r1, r2] = await Promise.all([first, second]);
      expect(r1.stale).toBe(true);
      expect(r1.result).toBeNull();
      expect(r2.stale).toBe(false);
      expect(r2.result).not.toBeNull();
      expect(session.currentSeq()).toBe(2);
    } finally {
      setElkInstanceForTest(null);
    }
  });

  it('Fehler veralteter Anfragen werden verschluckt (stale), frische Fehler nicht', async () => {
    let call = 0;
    setElkInstanceForTest({
      layout: () => {
        call++;
        if (call === 1) {
          return new Promise((_, reject) => setTimeout(() => reject(new Error('boom')), 50));
        }
        return new Promise((resolvePromise) =>
          setTimeout(() => resolvePromise({ id: 'root', layoutOptions: {}, children: [], edges: [] }), 5)
        );
      },
    });
    try {
      const session = createElkSession();
      const first = session.request(simplePlan);
      const second = session.request(simplePlan);
      const [r1, r2] = await Promise.all([first, second]);
      expect(r1.stale).toBe(true); // Fehler der veralteten Anfrage ist irrelevant
      expect(r2.stale).toBe(false);
    } finally {
      setElkInstanceForTest(null);
    }
  });
});

class FakeElkWorker implements ElkWorkerLike {
  onmessage: ((event: MessageEvent<ElkWorkerReply>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  readonly sent: ElkWorkerRequest[] = [];
  terminated = false;
  terminateCount = 0;

  constructor(private readonly onPost?: (message: ElkWorkerRequest, worker: FakeElkWorker) => void) {}

  postMessage(message: ElkWorkerRequest): void {
    this.sent.push(message);
    this.onPost?.(message, this);
  }

  terminate(): void {
    this.terminated = true;
    this.terminateCount += 1;
  }

  emitReply(reply: ElkWorkerReply): void {
    this.onmessage?.({ data: reply } as MessageEvent<ElkWorkerReply>);
  }

  emitError(message = ''): void {
    this.onerror?.({ message } as ErrorEvent);
  }

  emitMessageError(): void {
    this.onmessageerror?.({} as MessageEvent);
  }
}

describe('elk.worker (Modul-Worker-Einstiegspunkt)', () => {
  it('lädt elkjs/lib/elk.bundled.js lazy als Singleton und layoutet Graphen', async () => {
    const first = await getWorkerElk();
    const second = await getWorkerElk();
    expect(second).toBe(first);

    const graph = buildElkGraph(simplePlan);
    const reply = await handleElkWorkerRequest({ id: 1, graph });
    expect('result' in reply).toBe(true);
    if ('result' in reply) {
      expect(reply.id).toBe(1);
      expect(reply.result.children).toHaveLength(2);
    }
  });

  it('fängt Error- und Nicht-Error-Exceptions strukturiert als error-Antwort ab', async () => {
    const graph = buildElkGraph(simplePlan);
    const errReply = await handleElkWorkerRequest({ id: 2, graph }, () =>
      Promise.resolve({ layout: () => Promise.reject(new Error('elk boom')) })
    );
    expect(errReply).toEqual({ id: 2, error: 'elk boom' });

    const strReply = await handleElkWorkerRequest({ id: 3, graph }, () =>
      Promise.reject(new Error('load failed'))
    );
    expect(strReply).toEqual({ id: 3, error: 'load failed' });

    const nonErrorReply = await handleElkWorkerRequest({ id: 4, graph }, () =>
      Promise.resolve({
        layout: () => Promise.reject('plain-failure' as unknown as Error),
      })
    );
    expect(nonErrorReply).toEqual({ id: 4, error: 'plain-failure' });
  });

  it('attachElkWorker verdrahtet onmessage → postMessage', async () => {
    const posted: ElkWorkerReply[] = [];
    const scope: ElkWorkerScope = {
      onmessage: null,
      postMessage: (reply) => {
        posted.push(reply);
      },
    };
    attachElkWorker(scope, () =>
      Promise.resolve({
        layout: (graph) => Promise.resolve(graph),
      })
    );

    const graph = buildElkGraph(simplePlan);
    scope.onmessage?.({ data: { id: 7, graph } } as MessageEvent<ElkWorkerRequest>);
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({ id: 7, result: graph });
  });
});

describe('ELK Web-Worker-Runner (Lifecycle, Timeout, Fehler, Abbruch)', () => {
  afterEach(() => {
    setElkWorkerFactoryForTest(null);
    setElkInstanceForTest(null);
  });

  it('hält einen warmen Worker über sequenzielle layoutWithElk-Aufrufe wiederverwendbar', async () => {
    const created: FakeElkWorker[] = [];
    setElkWorkerFactoryForTest(() => {
      const worker = new FakeElkWorker((msg, selfWorker) => {
        queueMicrotask(() => selfWorker.emitReply({ id: msg.id, result: msg.graph }));
      });
      created.push(worker);
      return worker;
    });

    const r1 = await layoutWithElk(simplePlan);
    const r2 = await layoutWithElk(simplePlan);
    expect(r1.nodes.size).toBe(2);
    expect(r2.nodes.size).toBe(2);
    expect(created).toHaveLength(1);
    expect(created[0]!.terminated).toBe(false);
    expect(created[0]!.sent).toHaveLength(2);
  });

  it('Timeout terminiert den hängenden Worker sofort und Folgeaufruf startet einen frischen Worker', async () => {
    const created: FakeElkWorker[] = [];
    setElkWorkerFactoryForTest(() => {
      const idx = created.length;
      const worker = new FakeElkWorker((msg, selfWorker) => {
        if (idx === 0) {
          // Erster Worker hängt — kein emitReply.
          return;
        }
        queueMicrotask(() => selfWorker.emitReply({ id: msg.id, result: msg.graph }));
      });
      created.push(worker);
      return worker;
    });

    const start = performance.now();
    await expect(layoutWithElk(simplePlan, { timeoutMs: 30 })).rejects.toThrow(ElkTimeoutError);
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(250);
    expect(created).toHaveLength(1);
    expect(created[0]!.terminated).toBe(true);
    expect(created[0]!.terminateCount).toBe(1);

    // Folgeaufruf erstellt einen neuen Worker und gelingt sauber.
    const recovered = await layoutWithElk(simplePlan);
    expect(recovered.nodes.size).toBe(2);
    expect(created).toHaveLength(2);
    expect(created[1]!.terminated).toBe(false);
  });

  it('onerror und onmessageerror terminieren den Worker und erholen sich beim nächsten Aufruf', async () => {
    const created: FakeElkWorker[] = [];
    setElkWorkerFactoryForTest(() => {
      const idx = created.length;
      const worker = new FakeElkWorker((msg, selfWorker) => {
        queueMicrotask(() => {
          if (idx === 0) selfWorker.emitError('worker crashed');
          else if (idx === 1) selfWorker.emitError('');
          else if (idx === 2) selfWorker.emitMessageError();
          else selfWorker.emitReply({ id: msg.id, result: msg.graph });
        });
      });
      created.push(worker);
      return worker;
    });

    await expect(layoutWithElk(simplePlan)).rejects.toThrow('worker crashed');
    expect(created[0]!.terminated).toBe(true);

    await expect(layoutWithElk(simplePlan)).rejects.toThrow('ELK-Worker fehlgeschlagen.');
    expect(created[1]!.terminated).toBe(true);

    await expect(layoutWithElk(simplePlan)).rejects.toThrow(
      'ELK-Worker-Antwort konnte nicht gelesen werden.'
    );
    expect(created[2]!.terminated).toBe(true);

    const recovered = await layoutWithElk(simplePlan);
    expect(recovered.nodes.size).toBe(2);
    expect(created).toHaveLength(4);
    expect(created[3]!.terminated).toBe(false);
  });

  it('strukturierte Worker-Fehler lehnen ab; postMessage-/Factory-Fehler terminieren sauber', async () => {
    const created: FakeElkWorker[] = [];
    setElkWorkerFactoryForTest(() => {
      const worker = new FakeElkWorker((msg, selfWorker) => {
        if (selfWorker.sent.length === 1) {
          queueMicrotask(() => {
            // Antwort mit falscher ID wird ignoriert
            selfWorker.emitReply({ id: msg.id + 999, result: msg.graph });
            selfWorker.emitReply({ id: msg.id, error: 'JsonImportException' });
          });
        } else {
          throw new Error('DataCloneError');
        }
      });
      created.push(worker);
      return worker;
    });

    await expect(layoutWithElk(simplePlan)).rejects.toThrow('JsonImportException');
    expect(created[0]!.terminated).toBe(false);

    await expect(layoutWithElk(simplePlan)).rejects.toThrow('DataCloneError');
    expect(created[0]!.terminated).toBe(true);

    setElkWorkerFactoryForTest(() => {
      throw new Error('Worker-Start blockiert');
    });
    await expect(layoutWithElk(simplePlan)).rejects.toThrow('Worker-Start blockiert');
  });

  it('parallele layoutWithElk-Aufrufe brechen sich nicht gegenseitig ab und räumen Zusatz-Worker auf', async () => {
    const created: FakeElkWorker[] = [];
    setElkWorkerFactoryForTest(() => {
      const worker = new FakeElkWorker((msg, selfWorker) => {
        setTimeout(() => selfWorker.emitReply({ id: msg.id, result: msg.graph }), 20);
      });
      created.push(worker);
      return worker;
    });

    const [a, b] = await Promise.all([layoutWithElk(simplePlan), layoutWithElk(simplePlan)]);
    expect(a.nodes.size).toBe(2);
    expect(b.nodes.size).toBe(2);
    expect(created).toHaveLength(2);
    // Genau ein Worker bleibt als warmer Idle-Worker, der zweite wird terminiert.
    const terminatedCount = created.filter((w) => w.terminated).length;
    expect(terminatedCount).toBe(1);
  });

  it('createElkSession terminiert überholte Worker-Berechnungen sofort und liefert stale: true', async () => {
    const created: FakeElkWorker[] = [];
    setElkWorkerFactoryForTest(() => {
      const idx = created.length;
      const worker = new FakeElkWorker((msg, selfWorker) => {
        if (idx === 0) {
          // Erste Anfrage hängt — wird von der zweiten per terminate() abgebrochen.
          return;
        }
        queueMicrotask(() => selfWorker.emitReply({ id: msg.id, result: msg.graph }));
      });
      created.push(worker);
      return worker;
    });

    const session = createElkSession();
    const first = session.request(simplePlan, { timeoutMs: 5000 });
    const second = session.request(simplePlan, { timeoutMs: 5000 });

    const [r1, r2] = await Promise.all([first, second]);
    expect(r1).toEqual({ stale: true, result: null });
    expect(r2.stale).toBe(false);
    expect(r2.result?.nodes.size).toBe(2);
    expect(created).toHaveLength(2);
    expect(created[0]!.terminated).toBe(true);
    expect(created[1]!.terminated).toBe(false);

    // Dritter (sequenzieller) Aufruf nutzt den warmen zweiten Worker wieder.
    const r3 = await session.request(simplePlan);
    expect(r3.stale).toBe(false);
    expect(created).toHaveLength(2);
  });

  it('createElkSession behandelt Timeout, onerror, onmessageerror, structured error und Factory-Wechsel', async () => {
    const created: FakeElkWorker[] = [];
    setElkWorkerFactoryForTest(() => {
      const idx = created.length;
      const worker = new FakeElkWorker((msg, selfWorker) => {
        if (idx === 0) return; // Timeout
        queueMicrotask(() => {
          if (idx === 1) selfWorker.emitError('session crash');
          else if (idx === 2) selfWorker.emitMessageError();
          else if (idx === 3) selfWorker.emitReply({ id: msg.id, error: 'bad graph' });
          else selfWorker.emitReply({ id: msg.id, result: msg.graph });
        });
      });
      created.push(worker);
      return worker;
    });

    const session = createElkSession();
    await expect(session.request(simplePlan, { timeoutMs: 20 })).rejects.toThrow(ElkTimeoutError);
    expect(created[0]!.terminated).toBe(true);

    await expect(session.request(simplePlan)).rejects.toThrow('session crash');
    expect(created[1]!.terminated).toBe(true);

    await expect(session.request(simplePlan)).rejects.toThrow(
      'ELK-Worker-Antwort konnte nicht gelesen werden.'
    );
    expect(created[2]!.terminated).toBe(true);

    await expect(session.request(simplePlan)).rejects.toThrow('bad graph');
    expect(created[3]!.terminated).toBe(false);

    // Wechsel auf In-Process-Mock (z. B. im Test) bricht aktiven Worker sauber ab.
    setElkInstanceForTest({ layout: (graph) => Promise.resolve(graph) });
    const inProc = await session.request(simplePlan);
    expect(inProc.stale).toBe(false);

    // Factory-Fehler in der Session wird sauber als Error weitergereicht.
    setElkInstanceForTest(null);
    setElkWorkerFactoryForTest(() => {
      throw new Error('session factory failed');
    });
    await expect(session.request(simplePlan)).rejects.toThrow('session factory failed');
  });

  it('nutzt im Browser automatisch die Standard-Worker-Factory (globalThis.Worker)', async () => {
    const fake = new FakeElkWorker((msg, selfWorker) => {
      queueMicrotask(() => selfWorker.emitReply({ id: msg.id, result: msg.graph }));
    });
    const ctorArgs: unknown[][] = [];
    class StubWorker {
      constructor(...args: unknown[]) {
        ctorArgs.push(args);
        return fake as unknown as StubWorker;
      }
    }
    vi.stubGlobal('Worker', StubWorker);
    try {
      const result = await layoutWithElk(simplePlan);
      expect(result.nodes.size).toBe(2);
      expect(ctorArgs).toHaveLength(1);
      expect(ctorArgs[0]![1]).toEqual({ type: 'module' });
    } finally {
      setElkWorkerFactoryForTest(null);
      vi.unstubAllGlobals();
    }
  });
});
