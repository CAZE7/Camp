/**
 * AP-1 (PR #619): Veraltete asynchrone Layout-Ergebnisse dürfen keinen
 * Nutzerzustand überschreiben.
 *
 * Alle Läufe werden über kontrollierte Deferred-Promises gesteuert — kein
 * `sleep()`, keine Zeitabhängigkeit. Ein Lauf endet genau dann, wenn der Test
 * ihn auflöst.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import { usePlannerStore } from '../usePlannerStore';
import { applyAdvancedLayout } from '../../lib/planner/routingV2Adapter';
import { STARTER_TEMPLATE_ID, TEMPLATES_DICT, isStarterPlan } from '../../components/planner/templates';
import { migratePlannerPersisted, persistOptions } from './persistence';
import type { CableEdgeData } from '../../components/edges/CableEdge';
import type { LayoutV2Outcome } from './types';

vi.mock('../../lib/planner/routingV2Adapter', () => ({
  applyAdvancedLayout: vi.fn(),
}));

type LayoutResult = Awaited<ReturnType<typeof applyAdvancedLayout>>;

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Eindeutiges Layout-Ergebnis: jede Position um +1000 verschoben. */
function shiftedLayout(nodes: readonly Node[], edges: readonly Edge[]): LayoutResult {
  return {
    nodes: nodes.map((n) => ({ ...n, position: { x: n.position.x + 1000, y: n.position.y + 1000 } })),
    edges: [...edges],
    engine: 'elk',
  } as LayoutResult;
}

/** Nächstes Adapter-Ergebnis steuern: Der Test löst den Lauf selbst auf. */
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
const cable = (): Edge<CableEdgeData> =>
  ({
    id: 'e1',
    source: 'b1',
    target: 'c1',
    sourceHandle: null,
    targetHandle: null,
    data: {},
  }) as unknown as Edge<CableEdgeData>;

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
  });
}

const nodeOf = (id: string) => usePlannerStore.getState().nodes.find((n) => n.id === id);

beforeEach(() => {
  vi.mocked(applyAdvancedLayout).mockReset();
  vi.mocked(applyAdvancedLayout).mockImplementation((nodes, edges) =>
    Promise.resolve(shiftedLayout(nodes as Node[], edges as Edge[]))
  );
  resetStore();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('structureAutoWiring — Stale-Result-Erkennung (AP-1)', () => {
  // Pflichtfall 1
  it('1. Graph bleibt unverändert → Layout wird übernommen', async () => {
    resetStore({ autoStructurePending: true });
    const hold = holdNextLayout();

    const run = usePlannerStore.getState().structureAutoWiring();
    expect(usePlannerStore.getState().isLayoutPending).toBe(true);
    hold.resolve(shiftedLayout([battery(), consumer()], []));
    await run;

    const state = usePlannerStore.getState();
    expect(nodeOf('b1')?.position).toEqual({ x: 1000, y: 1000 });
    expect(state.autoStructurePending).toBe(false);
    expect(state.isLayoutPending).toBe(false);
    expect(state.historyPast.length).toBe(0);
  });

  // Pflichtfall 2
  it('2. Node wird während des Layouts verschoben → Ergebnis wird verworfen', async () => {
    resetStore({ autoStructurePending: true });
    const hold = holdNextLayout();

    const run = usePlannerStore.getState().structureAutoWiring();
    usePlannerStore
      .getState()
      .onNodesChange([{ type: 'position', id: 'c1', position: { x: 555, y: 66 }, dragging: false }]);
    hold.resolve(shiftedLayout([battery(), consumer()], []));
    await run;

    const state = usePlannerStore.getState();
    expect(nodeOf('c1')?.position).toEqual({ x: 555, y: 66 });
    expect(nodeOf('b1')?.position).toEqual({ x: 0, y: 0 });
    expect(state.isLayoutPending).toBe(false);
    expect(state.autoStructurePending).toBe(false);
  });

  // Pflichtfall 3
  it('3. Node-Daten werden während des Layouts geändert → Ergebnis wird verworfen', async () => {
    resetStore({ autoStructurePending: true });
    const hold = holdNextLayout();

    const run = usePlannerStore.getState().structureAutoWiring();
    usePlannerStore.getState().updateNodeData('c1', { watts: 999 });
    hold.resolve(shiftedLayout([battery(), consumer()], []));
    await run;

    expect(nodeOf('c1')?.data).toMatchObject({ watts: 999 });
    expect(nodeOf('c1')?.position).toEqual({ x: 300, y: 0 });
    expect(usePlannerStore.getState().isLayoutPending).toBe(false);
  });

  // Pflichtfall 4
  it('4. Node wird hinzugefügt → Ergebnis wird verworfen', async () => {
    resetStore({ autoStructurePending: true });
    const hold = holdNextLayout();

    const run = usePlannerStore.getState().structureAutoWiring();
    usePlannerStore.getState().addNode('consumer', 'Neu', { x: 900, y: 900 });
    const addedId = usePlannerStore.getState().nodes.at(-1)?.id;
    hold.resolve(shiftedLayout([battery(), consumer()], []));
    await run;

    const state = usePlannerStore.getState();
    expect(state.nodes.length).toBe(3);
    expect(state.nodes.some((n) => n.id === addedId)).toBe(true);
    expect(nodeOf('b1')?.position).toEqual({ x: 0, y: 0 });
    expect(state.isLayoutPending).toBe(false);
  });

  // Pflichtfall 5a
  it('5a. Edge wird während des Layouts hinzugefügt → Ergebnis wird verworfen', async () => {
    resetStore({ autoStructurePending: true });
    const hold = holdNextLayout();

    const run = usePlannerStore.getState().structureAutoWiring();
    usePlannerStore.getState().setEdges([cable()]);
    hold.resolve(shiftedLayout([battery(), consumer()], []));
    await run;

    expect(usePlannerStore.getState().edges.map((e) => e.id)).toEqual(['e1']);
    expect(nodeOf('b1')?.position).toEqual({ x: 0, y: 0 });
    expect(usePlannerStore.getState().autoStructurePending).toBe(false);
  });

  // Pflichtfall 5b
  it('5b. Edge wird während des Layouts entfernt → Ergebnis wird verworfen', async () => {
    resetStore({ autoStructurePending: true, edges: [cable()] });
    const hold = holdNextLayout();

    const run = usePlannerStore.getState().structureAutoWiring();
    usePlannerStore.getState().setEdges([]);
    hold.resolve(shiftedLayout([battery(), consumer()], [cable()]));
    await run;

    expect(usePlannerStore.getState().edges).toEqual([]);
    expect(nodeOf('b1')?.position).toEqual({ x: 0, y: 0 });
  });

  // Pflichtfall 6
  it('6. Neue Vorlage wird während des Laufs geladen → altes Ergebnis wird verworfen', async () => {
    resetStore({ autoStructurePending: true });
    const hold = holdNextLayout();

    const oldRun = usePlannerStore.getState().structureAutoWiring();
    const applied = usePlannerStore.getState().applyTemplate('allrounder');
    expect(applied).toBe(true);
    const templateNodeIds = TEMPLATES_DICT.allrounder!.nodes.map((n) => n.id);
    const beforeOld = usePlannerStore.getState();
    expect(beforeOld.templateStructurePending).toBe(true);
    expect(beforeOld.isLayoutPending).toBe(false);

    hold.resolve(shiftedLayout([battery(), consumer()], []));
    await oldRun;

    const state = usePlannerStore.getState();
    // Altes Ergebnis (+1000) darf nicht erscheinen.
    expect(state.nodes.every((n) => n.position.x < 1000)).toBe(true);
    // Der Plan ist die neue Vorlage, nicht der alte Lauf auf der alten Vorlage.
    expect(state.nodes.map((n) => n.id)).toEqual(expect.arrayContaining(templateNodeIds));
    // Die Anforderung der neuen Vorlage bleibt bestehen — der ältere Lauf löscht sie nicht.
    expect(state.templateStructurePending).toBe(true);
    expect(state.isLayoutPending).toBe(false);
  });

  it('nach Vorlagenwechsel startet der neue Lauf und übernimmt seinen eigenen Stand', async () => {
    resetStore({ autoStructurePending: true });
    const hold = holdNextLayout();
    const oldRun = usePlannerStore.getState().structureAutoWiring();
    usePlannerStore.getState().applyTemplate('allrounder');
    hold.resolve(shiftedLayout([battery(), consumer()], []));
    await oldRun;

    // Zweiter Auftrag (Canvas startet ihn nach dem Messen): gilt für die neue Vorlage.
    const newRun = usePlannerStore.getState().structureAutoWiring();
    await newRun;

    const state = usePlannerStore.getState();
    expect(state.templateStructurePending).toBe(false);
    expect(state.isLayoutPending).toBe(false);
    expect(state.nodes.some((n) => n.position.x >= 1000)).toBe(true);
  });
});

describe('onLayoutV2 — Stale-Result-Erkennung (AP-1)', () => {
  // Pflichtfall 7
  it('7. Graphänderung während des asynchronen Laufs → Ergebnis wird verworfen', async () => {
    const hold = holdNextLayout();
    const run = usePlannerStore.getState().onLayoutV2();
    usePlannerStore
      .getState()
      .onNodesChange([{ type: 'position', id: 'b1', position: { x: -40, y: -40 }, dragging: false }]);
    hold.resolve(shiftedLayout([battery(), consumer()], []));
    const outcome: LayoutV2Outcome = await run;

    // Kein Erfolg wird gemeldet, Nutzerposition bleibt.
    expect(outcome).toEqual({ applied: false, reason: 'stale' });
    expect(nodeOf('b1')?.position).toEqual({ x: -40, y: -40 });
    expect(nodeOf('c1')?.position).toEqual({ x: 300, y: 0 });
    expect(usePlannerStore.getState().isLayoutPending).toBe(false);
  });

  it('Erfolg mit unverändertem Graphen bleibt erhalten (Gegenprobe)', async () => {
    const hold = holdNextLayout();
    const run = usePlannerStore.getState().onLayoutV2();
    hold.resolve(shiftedLayout([battery(), consumer()], []));
    const outcome = await run;

    expect(outcome).toEqual({ applied: true, engine: 'elk' });
    expect(nodeOf('b1')?.position).toEqual({ x: 1000, y: 1000 });
    expect(usePlannerStore.getState().historyPast.length).toBe(1);
  });

  // Pflichtfall 8
  it('8. zwei konkurrierende Aufträge: nur der neueste gültige Auftrag schreibt (älterer zuletzt)', async () => {
    const first = holdNextLayout();
    const second = holdNextLayout();

    const runA = usePlannerStore.getState().onLayoutV2();
    const runB = usePlannerStore.getState().onLayoutV2();

    // Der ältere Lauf kehrt zuerst zurück — er darf nichts schreiben und
    // darf das Pending-Flag des noch laufenden jüngeren Auftrags nicht löschen.
    first.resolve({
      nodes: [{ ...battery(), position: { x: 7, y: 7 } }],
      edges: [],
      engine: 'elk',
    } as LayoutResult);
    expect(await runA).toEqual({ applied: false, reason: 'stale' });
    expect(usePlannerStore.getState().isLayoutPending).toBe(true);
    expect(nodeOf('b1')?.position).toEqual({ x: 0, y: 0 });

    second.resolve(shiftedLayout([battery(), consumer()], []));
    expect(await runB).toEqual({ applied: true, engine: 'elk' });
    expect(nodeOf('b1')?.position).toEqual({ x: 1000, y: 1000 });
    expect(usePlannerStore.getState().isLayoutPending).toBe(false);
  });

  it('8b. konkurrierend, jüngerer Lauf fertig zuerst → älterer schreibt nie', async () => {
    const first = holdNextLayout();
    const second = holdNextLayout();

    const runA = usePlannerStore.getState().onLayoutV2();
    const runB = usePlannerStore.getState().onLayoutV2();
    second.resolve(shiftedLayout([battery(), consumer()], []));
    expect(await runB).toEqual({ applied: true, engine: 'elk' });

    first.resolve({
      nodes: [{ ...battery(), position: { x: 9999, y: 9999 } }],
      edges: [],
      engine: 'elk',
    } as LayoutResult);
    expect(await runA).toEqual({ applied: false, reason: 'stale' });
    expect(nodeOf('b1')?.position).toEqual({ x: 1000, y: 1000 });
    expect(usePlannerStore.getState().isLayoutPending).toBe(false);
    expect(usePlannerStore.getState().historyPast.length).toBe(1);
  });

  // Pflichtfall 9
  it('9. ein verworfener Lauf verändert keine History (kein Schritt, kein Überschreiben, keine Entfernung)', async () => {
    // S0 → S1 (Nutzeraktion mit eigenem Undo-Schritt) → Lauf startet auf S1 →
    // S2 (weitere Nutzeraktion) → Lauf verworfen.
    usePlannerStore.getState().addNode('consumer', 'A', { x: 600, y: 600 });
    const s1Nodes = usePlannerStore.getState().nodes;
    const hold = holdNextLayout();
    const run = usePlannerStore.getState().onLayoutV2();
    usePlannerStore.getState().addNode('consumer', 'B', { x: 800, y: 800 });
    const pastBefore = usePlannerStore.getState().historyPast;
    const futureBefore = usePlannerStore.getState().historyFuture;

    hold.resolve(shiftedLayout(s1Nodes, []));
    expect(await run).toEqual({ applied: false, reason: 'stale' });

    const state = usePlannerStore.getState();
    expect(state.historyPast).toEqual(pastBefore);
    expect(state.historyFuture).toEqual(futureBefore);
    expect(state.historyPast.length).toBe(2);
    expect(state.nodes.length).toBe(4);

    // Undo führt auf den Zustand vor der letzten Nutzeraktion (S1), nicht auf das Layout.
    usePlannerStore.getState().undo();
    const afterUndo = usePlannerStore.getState();
    expect(afterUndo.nodes.length).toBe(3);
    expect(afterUndo.nodes.every((n) => n.position.x < 1000)).toBe(true);
  });

  // Pflichtfall 10
  it('10. Pending-Flags eines neueren Laufs werden durch einen älteren Lauf nicht zurückgesetzt', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 0;
    });

    // Älterer synchroner Lauf: setzt Pending und plant den Reset in 300 ms ein.
    usePlannerStore.getState().onLayout();
    // Neuerer asynchroner Lauf übernimmt danach.
    const hold = holdNextLayout();
    const newer = usePlannerStore.getState().onLayoutV2();
    expect(usePlannerStore.getState().isLayoutPending).toBe(true);

    // Der ältere Timer feuert: darf den Lauf des neueren Auftrags NICHT beenden.
    vi.advanceTimersByTime(300);
    expect(usePlannerStore.getState().isLayoutPending).toBe(true);

    hold.resolve(shiftedLayout(usePlannerStore.getState().nodes, []));
    expect(await newer).toEqual({ applied: true, engine: 'elk' });
    expect(usePlannerStore.getState().isLayoutPending).toBe(false);
  });

  it('10b. ein älterer Fehlerpfad löscht das Pending-Flag des neueren Laufs nicht', async () => {
    // Reihenfolge = Aufrufreihenfolge: erst der ältere, dann der jüngere Lauf.
    const failing = deferred<LayoutResult>();
    vi.mocked(applyAdvancedLayout).mockImplementationOnce(() => failing.promise);
    const succeeding = holdNextLayout();

    const older = usePlannerStore.getState().onLayoutV2();
    const newer = usePlannerStore.getState().onLayoutV2();
    failing.reject(new Error('Timeout beider Engines'));

    expect(await older).toEqual({ applied: false, reason: 'stale' });
    expect(usePlannerStore.getState().isLayoutPending).toBe(true);

    succeeding.resolve(shiftedLayout([battery(), consumer()], []));
    expect(await newer).toEqual({ applied: true, engine: 'elk' });
    expect(usePlannerStore.getState().isLayoutPending).toBe(false);
  });

  // Pflichtfall 11
  it('11. reine Selektion während des Layouts bricht den Lauf nicht ab', async () => {
    const hold = holdNextLayout();
    const run = usePlannerStore.getState().onLayoutV2();
    usePlannerStore.getState().onNodesChange([{ type: 'select', id: 'c1', selected: true }]);
    usePlannerStore.getState().setSelectedNodes([nodeOf('c1')!]);
    hold.resolve(shiftedLayout([battery(), consumer()], []));

    expect(await run).toEqual({ applied: true, engine: 'elk' });
    expect(nodeOf('b1')?.position).toEqual({ x: 1000, y: 1000 });
    expect(nodeOf('c1')?.selected).toBe(true);
  });

  it('Undo während des Layouts wird vom Ergebnis nicht überschrieben', async () => {
    usePlannerStore.getState().addNode('consumer', 'A', { x: 600, y: 600 });
    const hold = holdNextLayout();
    const run = usePlannerStore.getState().onLayoutV2();
    usePlannerStore.getState().undo();
    const undone = usePlannerStore.getState().nodes;

    hold.resolve(shiftedLayout(undone, []));
    expect(await run).toEqual({ applied: false, reason: 'stale' });
    expect(usePlannerStore.getState().nodes).toBe(undone);
  });

  it('Wasserplan: Änderung im Wasserplan verwirft das Wasser-Ergebnis', async () => {
    const waterTank = { id: 'w1', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: {} } as Node;
    usePlannerStore.setState({ viewMode: 'water', waterNodes: [waterTank], waterEdges: [] });
    const hold = holdNextLayout();
    const run = usePlannerStore.getState().onLayoutV2();
    usePlannerStore
      .getState()
      .onWaterNodesChange([{ type: 'position', id: 'w1', position: { x: 42, y: 42 }, dragging: false }]);
    hold.resolve(shiftedLayout([waterTank], []));

    expect(await run).toEqual({ applied: false, reason: 'stale' });
    expect(usePlannerStore.getState().waterNodes[0]!.position).toEqual({ x: 42, y: 42 });
  });
});

describe('Fehler- und Abbruchpfade (AP-1)', () => {
  it('applyAdvancedLayout wirft beim jüngsten Auftrag: Pending wird gelöst, Plan unverändert', async () => {
    vi.mocked(applyAdvancedLayout).mockRejectedValueOnce(new Error('beide Engines unten'));
    const before = usePlannerStore.getState().nodes;

    const outcome = await usePlannerStore.getState().onLayoutV2();

    expect(outcome).toEqual({ applied: false, reason: 'error' });
    expect(usePlannerStore.getState().isLayoutPending).toBe(false);
    expect(usePlannerStore.getState().nodes).toBe(before);
    expect(usePlannerStore.getState().historyPast.length).toBe(0);
  });

  it('structureAutoWiring wirft: Auftrag wird abgeschlossen, Plan unverändert', async () => {
    resetStore({ autoStructurePending: true });
    const failing = deferred<LayoutResult>();
    vi.mocked(applyAdvancedLayout).mockImplementationOnce(() => failing.promise);

    const run = usePlannerStore.getState().structureAutoWiring();
    failing.reject(new Error('ELK-Fehler'));
    await run;

    const state = usePlannerStore.getState();
    expect(state.isLayoutPending).toBe(false);
    expect(state.autoStructurePending).toBe(false);
    expect(nodeOf('b1')?.position).toEqual({ x: 0, y: 0 });
  });

  it('überholter Lauf wirft: meldet keinen Fehler für den neueren Auftrag und löscht nichts', async () => {
    // Reihenfolge = Aufrufreihenfolge: erst der ältere, dann der jüngere Lauf.
    const failing = deferred<LayoutResult>();
    vi.mocked(applyAdvancedLayout).mockImplementationOnce(() => failing.promise);
    const succeeding = holdNextLayout();

    const older = usePlannerStore.getState().onLayoutV2();
    const newer = usePlannerStore.getState().onLayoutV2();
    failing.reject(new Error('spät'));
    expect(await older).toEqual({ applied: false, reason: 'stale' });

    succeeding.resolve(shiftedLayout([battery(), consumer()], []));
    expect(await newer).toEqual({ applied: true, engine: 'elk' });
  });

  it('leerer Plan überholt einen laufenden Auftrag und löst dessen Pending', async () => {
    const hold = holdNextLayout();
    const older = usePlannerStore.getState().onLayoutV2();
    usePlannerStore.setState({ nodes: [], edges: [] });
    const outcome = await usePlannerStore.getState().onLayoutV2();
    expect(outcome).toEqual({ applied: false, reason: 'empty' });
    expect(usePlannerStore.getState().isLayoutPending).toBe(false);

    hold.resolve(shiftedLayout([battery(), consumer()], []));
    expect(await older).toEqual({ applied: false, reason: 'stale' });
    expect(usePlannerStore.getState().nodes).toEqual([]);
  });
});

describe('Starter-Layout mit Nutzereingriff (AP-1 Sonderfall)', () => {
  const starterNodeOfType = (type: string) => usePlannerStore.getState().nodes.find((n) => n.type === type)!;

  function loadStarterWithoutLayout(): void {
    usePlannerStore.setState({ nodes: [], edges: [], historyPast: [], historyFuture: [] });
    const applied = usePlannerStore.getState().applyTemplate(STARTER_TEMPLATE_ID);
    expect(applied).toBe(true);
    expect(usePlannerStore.getState().templateStructurePending).toBe(true);
  }

  // Pflichtfall 12 (Teil 1: Ablauf)
  it('Starter laden → ELK läuft → Batterie wird verschoben → altes Ergebnis überschreibt nichts', async () => {
    loadStarterWithoutLayout();
    const battery = starterNodeOfType('battery');
    const hold = holdNextLayout();

    const run = usePlannerStore.getState().structureAutoWiring();
    usePlannerStore
      .getState()
      .onNodesChange([{ type: 'position', id: battery.id, position: { x: 1234, y: 567 }, dragging: false }]);
    hold.resolve(shiftedLayout(usePlannerStore.getState().nodes, usePlannerStore.getState().edges));
    await run;

    const state = usePlannerStore.getState();
    expect(state.nodes.find((n) => n.id === battery.id)?.position).toEqual({ x: 1234, y: 567 });
    expect(state.templateStructurePending).toBe(false);
    expect(state.isLayoutPending).toBe(false);
    // Der Plan gilt NICHT mehr als unveränderter Starter (Vorlagenwechsel braucht Rückfrage).
    expect(isStarterPlan(state.nodes, state.edges, { layoutPending: state.templateStructurePending })).toBe(
      false
    );
  });

  // Pflichtfall 12 (Teil 2: Reload)
  it('Manueller Eingriff bleibt nach Abschluss und Reload ein eigener Plan', async () => {
    loadStarterWithoutLayout();
    const battery = starterNodeOfType('battery');
    const hold = holdNextLayout();
    const run = usePlannerStore.getState().structureAutoWiring();
    usePlannerStore
      .getState()
      .onNodesChange([{ type: 'position', id: battery.id, position: { x: 1234, y: 567 }, dragging: false }]);
    hold.resolve(shiftedLayout(usePlannerStore.getState().nodes, usePlannerStore.getState().edges));
    await run;

    // Reload: exakt der Persistenzpfad (partialize → JSON → migrate).
    const persisted = JSON.parse(
      JSON.stringify(persistOptions.partialize!(usePlannerStore.getState()))
    ) as Record<string, unknown>;
    const restored = migratePlannerPersisted(persisted, 1);
    expect(restored.nodes?.find((n) => n.id === battery.id)?.position).toEqual({ x: 1234, y: 567 });
    expect(isStarterPlan(restored.nodes ?? [], restored.edges ?? [], { layoutPending: false })).toBe(false);
  });

  it('Gegenprobe: unveränderter Starter bleibt nach Layout und Reload Starter', async () => {
    loadStarterWithoutLayout();
    const hold = holdNextLayout();
    const run = usePlannerStore.getState().structureAutoWiring();
    hold.resolve(shiftedLayout(usePlannerStore.getState().nodes, usePlannerStore.getState().edges));
    await run;

    const state = usePlannerStore.getState();
    expect(state.templateStructurePending).toBe(false);
    expect(isStarterPlan(state.nodes, state.edges, { layoutPending: false })).toBe(true);
  });
});
