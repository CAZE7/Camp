/**
 * AP-2 (PR #619): Automatische Einpass-Aufträge nach Layout, Auto-Wire und
 * Vorlagenladung. Nutzer-Zoom zwischen Abschluss und Animation Frame darf nie
 * überschrieben werden; ein Layout löst genau einen Einpass aus.
 *
 * Deferred-Promises und ein manuell geleerter Frame-Puffer — kein sleep().
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import { usePlannerStore } from '../usePlannerStore';
import { applyAdvancedLayout } from '../../lib/planner/routingV2Adapter';
import { STARTER_TEMPLATE_ID } from '../../components/planner/templates';
import {
  noteUserViewportChange,
  requestFullFit,
  resetViewportIntentForTests,
} from '../../lib/planner/viewportIntent';

vi.mock('../../lib/planner/routingV2Adapter', () => ({
  applyAdvancedLayout: vi.fn(),
}));

type LayoutResult = Awaited<ReturnType<typeof applyAdvancedLayout>>;

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function shiftedLayout(nodes: readonly Node[], edges: readonly Edge[]): LayoutResult {
  return {
    nodes: nodes.map((n) => ({ ...n, position: { x: n.position.x + 1000, y: n.position.y + 1000 } })),
    edges: [...edges],
    engine: 'elk',
  } as LayoutResult;
}

function holdNextLayout(): Deferred<LayoutResult> {
  const d = deferred<LayoutResult>();
  vi.mocked(applyAdvancedLayout).mockImplementationOnce(() => d.promise);
  return d;
}

const battery = (): Node => ({
  id: 'b1',
  type: 'battery',
  position: { x: 0, y: 0 },
  data: { capacity: 100, chemistry: 'LiFePO4' },
});
const consumer = (): Node => ({
  id: 'c1',
  type: 'consumer',
  position: { x: 300, y: 0 },
  data: { watts: 50, hours: 2 },
});

function resetStore(overrides: Partial<ReturnType<typeof usePlannerStore.getState>> = {}): void {
  usePlannerStore.setState({
    viewMode: 'electric',
    nodes: [battery(), consumer()],
    edges: [],
    waterNodes: [],
    waterEdges: [],
    selectedNodes: [],
    selectedEdges: [],
    firstTappedHandle: null,
    historyPast: [],
    historyFuture: [],
    canUndo: false,
    canRedo: false,
    autoStructurePending: false,
    templateStructurePending: false,
    isLayoutPending: false,
    ...overrides,
  } as Partial<ReturnType<typeof usePlannerStore.getState>>);
}

/** Frame-Puffer: Frames laufen nur, wenn der Test sie leert. */
let frames: Array<() => void> = [];
let fits: Array<unknown> = [];
const onFit = (event: Event) => fits.push((event as CustomEvent).detail ?? null);

function flushFrames(): void {
  const queued = frames;
  frames = [];
  queued.forEach((run) => run());
}

const nodeOf = (id: string) => usePlannerStore.getState().nodes.find((n) => n.id === id);

beforeEach(() => {
  frames = [];
  fits = [];
  resetViewportIntentForTests();
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
    frames.push(() => cb(0));
    return frames.length;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
  window.addEventListener('planner-fit-view', onFit);
  vi.mocked(applyAdvancedLayout).mockReset();
  vi.mocked(applyAdvancedLayout).mockImplementation((nodes, edges) =>
    Promise.resolve(shiftedLayout(nodes as Node[], edges as Edge[]))
  );
  resetStore();
});

afterEach(() => {
  window.removeEventListener('planner-fit-view', onFit);
  vi.restoreAllMocks();
  resetViewportIntentForTests();
});

describe('onLayoutV2 — ein Einpass, Nutzerzoom gewinnt (AP-2)', () => {
  it('Layout wird gestartet, Nutzer zoomt nach Abschluss vor dem Frame → kein automatischer Einpass', async () => {
    const hold = holdNextLayout();
    const run = usePlannerStore.getState().onLayoutV2();
    hold.resolve(shiftedLayout([battery(), consumer()], []));
    await run;
    expect(nodeOf('b1')?.position.x).toBe(1000); // Layout übernommen

    noteUserViewportChange(); // Zoom unmittelbar nach Abschluss, vor dem Frame
    flushFrames();
    expect(fits).toEqual([]);
  });

  it('ohne Nutzerzoom löst ein Layout genau einen automatischen Einpass aus', async () => {
    await usePlannerStore.getState().onLayoutV2();
    flushFrames();
    expect(fits).toEqual([null]);
  });

  it('ein Zoom während des laufenden Layouts verwirft dessen Einpass', async () => {
    const hold = holdNextLayout();
    const run = usePlannerStore.getState().onLayoutV2();
    noteUserViewportChange(); // Nutzer zoomt, während ELK rechnet
    hold.resolve(shiftedLayout([battery(), consumer()], []));
    await run;
    flushFrames();
    expect(fits).toEqual([]);
  });

  it('die bewusste Gesamtübersicht nach einem Layout bleibt unmittelbar wirksam', async () => {
    await usePlannerStore.getState().onLayoutV2();
    noteUserViewportChange();
    requestFullFit();
    expect(fits).toEqual([{ full: true }]);
    flushFrames();
    expect(fits).toEqual([{ full: true }]);
  });
});

describe('Auto-Wire-Strukturierung — Nutzerzoom gewinnt (AP-2)', () => {
  it('Nutzer zoomt nach Abschluss vor dem Frame → kein Einpass', async () => {
    resetStore({ autoStructurePending: true });
    const hold = holdNextLayout();
    const run = usePlannerStore.getState().structureAutoWiring();
    hold.resolve(shiftedLayout([battery(), consumer()], []));
    await run;
    noteUserViewportChange();
    flushFrames();
    expect(fits).toEqual([]);
  });

  it('ohne Nutzerzoom genau ein Einpass', async () => {
    resetStore({ autoStructurePending: true });
    await usePlannerStore.getState().structureAutoWiring();
    flushFrames();
    expect(fits).toEqual([null]);
  });
});

describe('Vorlagenladung — Nutzerzoom gewinnt (AP-2)', () => {
  it('Vorlage geladen, Nutzer zoomt nach dem Strukturieren vor dem Frame → kein Einpass', async () => {
    resetStore();
    expect(usePlannerStore.getState().applyTemplate(STARTER_TEMPLATE_ID)).toBe(true);
    const hold = holdNextLayout();
    const run = usePlannerStore.getState().structureAutoWiring();
    hold.resolve(shiftedLayout(usePlannerStore.getState().nodes, usePlannerStore.getState().edges as Edge[]));
    await run;
    noteUserViewportChange();
    flushFrames();
    expect(fits).toEqual([]);
  });

  it('Vorlage ohne Nutzerzoom: genau ein Einpass nach der Strukturierung', async () => {
    resetStore();
    usePlannerStore.getState().applyTemplate(STARTER_TEMPLATE_ID);
    await usePlannerStore.getState().structureAutoWiring();
    flushFrames();
    expect(fits).toEqual([null]);
  });
});
