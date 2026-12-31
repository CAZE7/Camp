import { beforeEach, describe, expect, it } from 'vitest';
import type { Node } from '@xyflow/react';
import { usePlannerStore } from '../usePlannerStore';
import { migratePlannerPersisted } from './persistence';

/**
 * Statische Regression (2026-09-26, „object recreation“ / „onNodesChange“):
 * `applyNodeChanges`/`applyEdgeChanges` können ein neues Array zurückgeben,
 * auch wenn keine Änderung ein Element getroffen hat. Falls React Flow etwa
 * eine `dimensions`-Änderung für einen nur präsentationsseitigen Knoten meldet,
 * könnte der Planner-Store so eine folgenlose Referenzänderung übernehmen.
 * Das würde Store-Konsumenten und identitätsgebundene Caches unnötig
 * beschäftigen. Der Test sichert ab, dass dieser No-op keinen Store-Schreib-
 * vorgang auslöst; er ist kein Browser-Beleg für die gemeldete Oszillation.
 */

const nodeA: Node = { id: 'a', type: 'battery', position: { x: 0, y: 0 }, data: {} };
const nodeB: Node = { id: 'b', type: 'consumer', position: { x: 400, y: 0 }, data: {} };

const seed = () => {
  usePlannerStore.setState({
    nodes: [nodeA, nodeB],
    edges: [{ id: 'e1', source: 'a', target: 'b', data: {} }],
    waterNodes: [{ id: 'w1', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: {} }],
    waterEdges: [{ id: 'we1', source: 'w1', target: 'w1', data: {} }],
    historyPast: [],
    historyFuture: [],
    canUndo: false,
    canRedo: false,
    // Auswahl gehört zum Startzustand: sonst schleppt ein Test die Marke des
    // vorherigen mit (deleteSelected würde dann wirklich löschen).
    selectedNodes: [],
    selectedEdges: [],
  });
};

const graph = () => {
  const state = usePlannerStore.getState();
  return {
    nodes: state.nodes,
    edges: state.edges,
    waterNodes: state.waterNodes,
    waterEdges: state.waterEdges,
    historyLength: state.historyPast.length,
  };
};

describe('Change-Handler ohne Treffer erzeugen keinen neuen Zustand', () => {
  beforeEach(seed);

  it('dimensions für eine unbekannte ID (Darstellungs-Rahmen) lässt alles unverändert', () => {
    const before = graph();
    const idsBefore = {
      nodes: before.nodes,
      edges: before.edges,
      waterNodes: before.waterNodes,
      waterEdges: before.waterEdges,
    };

    // Genau die Meldung, die React Flow für den Rahmen des Hauptstromkreises
    // absetzt: der Knoten existiert nur im Rendering, nicht im Store.
    usePlannerStore.getState().onNodesChange([
      {
        type: 'dimensions',
        id: '__planner-backbone-group',
        dimensions: { width: 844, height: 392 },
        setAttributes: true,
      },
    ]);

    const after = graph();
    expect(after.nodes).toBe(idsBefore.nodes);
    expect(after.edges).toBe(idsBefore.edges);
    expect(after.historyLength).toBe(before.historyLength);
  });

  it('select für eine unbekannte ID lässt alles unverändert', () => {
    const before = graph();
    usePlannerStore.getState().onNodesChange([{ type: 'select', id: 'ghost', selected: true }]);
    usePlannerStore.getState().onEdgesChange([{ type: 'select', id: 'ghost-edge', selected: true }]);
    usePlannerStore.getState().onWaterNodesChange([{ type: 'select', id: 'ghost', selected: true }]);
    usePlannerStore.getState().onWaterEdgesChange([{ type: 'select', id: 'ghost', selected: true }]);

    const after = graph();
    expect(after.nodes).toBe(before.nodes);
    expect(after.edges).toBe(before.edges);
    expect(after.waterNodes).toBe(before.waterNodes);
    expect(after.waterEdges).toBe(before.waterEdges);
  });

  it('Kontrollprobe: eine echte Messung schreibt weiterhin `measured` und `width/height`', () => {
    const beforeNodes = usePlannerStore.getState().nodes;

    usePlannerStore
      .getState()
      .onNodesChange([
        { type: 'dimensions', id: 'a', dimensions: { width: 240, height: 150 }, setAttributes: true },
      ]);

    const state = usePlannerStore.getState();
    expect(state.nodes).not.toBe(beforeNodes);
    expect(state.nodes[0]).toMatchObject({
      id: 'a',
      measured: { width: 240, height: 150 },
      width: 240,
      height: 150,
    });
    // Nicht betroffene Knoten bleiben identisch (React Flow braucht das).
    expect(state.nodes[1]).toBe(nodeB);
  });

  it('Kontrollprobe: Auswahl eines bekannten Knotens schreibt weiterhin', () => {
    usePlannerStore.getState().onNodesChange([{ type: 'select', id: 'a', selected: true }]);

    const state = usePlannerStore.getState();
    expect(state.nodes[0]?.selected).toBe(true);
    expect(state.nodes[1]).toBe(nodeB);
  });

  it('Kontrollprobe: `remove` einer unbekannten ID darf nicht als No-op gelten (Kanten-Aufräumen)', () => {
    // Ein verwaister Bezug ist der einzige Fall, in dem ein `remove` ohne
    // Store-Knoten überhaupt wirken kann.
    usePlannerStore.setState({
      nodes: [nodeA],
      edges: [
        { id: 'e1', source: 'a', target: 'b', data: {} },
        { id: 'e2', source: 'b', target: 'ghost', data: {} },
      ],
    });

    usePlannerStore.getState().onNodesChange([{ type: 'remove', id: 'ghost' }]);

    const state = usePlannerStore.getState();
    expect(state.nodes).toHaveLength(1);
    // Der Handler läuft wie zuvor durch den Struktur-Pfad.
    expect(state.historyPast.length).toBeGreaterThan(0);
  });

  it('Kontrollprobe: Position eines bekannten Knotens während des Ziehens schreibt weiterhin', () => {
    usePlannerStore
      .getState()
      .onNodesChange([{ type: 'position', id: 'a', position: { x: 40, y: 60 }, dragging: true }]);

    const state = usePlannerStore.getState();
    expect(state.nodes[0]?.position).toEqual({ x: 40, y: 60 });
    // Während des Ziehens entsteht KEIN Undo-Schritt (bestehendes Verhalten).
    expect(state.historyPast).toHaveLength(0);
  });
});

/**
 * Regel Q gilt auch für die Aktions-Pfade: `focusElement` (Knopf „Beheben“ in
 * der Warn-Zentrale) soll nur Elemente kopieren, deren Auswahl sich wirklich
 * ändert. Eine flächige Objektkopie kann React Flow zu Neuübernahmen und
 * Messungen veranlassen; ob sich dadurch geroutete Maße ändern, ist eine
 * Laufzeitfrage. Dieser Store-Test belegt den No-op-/Identitätsvertrag, nicht
 * die Ursache der gemeldeten Browser-Oszillation.
 */
describe('focusElement — nur die geänderte Auswahl erzeugt neue Objekte', () => {
  beforeEach(seed);

  it('wiederholtes Fokussieren desselben Knotens ist ein No-op', () => {
    usePlannerStore.getState().focusElement('a', 'node');
    const afterFirst = usePlannerStore.getState();
    expect(afterFirst.selectedNodes.map((node) => node.id)).toEqual(['a']);

    usePlannerStore.getState().focusElement('a', 'node');

    // Zustandsobjekt, Arrays und Elemente bleiben identisch.
    expect(usePlannerStore.getState()).toBe(afterFirst);
    expect(usePlannerStore.getState().nodes).toBe(afterFirst.nodes);
    expect(usePlannerStore.getState().edges).toBe(afterFirst.edges);
  });

  it('markiert nur den Ziel-Knoten, alles andere bleibt identisch', () => {
    const before = usePlannerStore.getState();

    usePlannerStore.getState().focusElement('a', 'node');

    const after = usePlannerStore.getState();
    expect(after.nodes).not.toBe(before.nodes);
    expect(after.nodes[0]?.selected).toBe(true);
    // Unbeteiligte Knoten (ohne `selected`-Feld) behalten ihre Identität …
    expect(after.nodes[1]).toBe(nodeB);
    // … ebenso Wasser-Graph und Kanten: keine Marke hat sich geändert.
    expect(after.waterNodes).toBe(before.waterNodes);
    expect(after.waterEdges).toBe(before.waterEdges);
    expect(after.edges).toBe(before.edges);
  });

  it('entfernt eine fremde Marke, ohne die übrigen Elemente zu ersetzen', () => {
    usePlannerStore.getState().onNodesChange([{ type: 'select', id: 'b', selected: true }]);
    const before = usePlannerStore.getState();
    const markedB = before.nodes[1]!;

    usePlannerStore.getState().focusElement('a', 'node');

    const after = usePlannerStore.getState();
    expect(after.nodes[1]).not.toBe(markedB);
    expect(after.nodes[1]?.selected).toBe(false);
    expect(after.nodes[0]?.selected).toBe(true);
    expect(after.edges).toBe(before.edges);
  });

  it('Kontrollprobe: eine markierte Leitung wird weiterhin fokussiert', () => {
    usePlannerStore.getState().focusElement('e1', 'edge');

    const state = usePlannerStore.getState();
    expect(state.selectedEdges.map((edge) => edge.id)).toEqual(['e1']);
    expect(state.edges[0]?.selected).toBe(true);
    expect(state.selectedNodes).toHaveLength(0);
    // Zweiter Aufruf: keine Änderung mehr.
    const second = usePlannerStore.getState();
    usePlannerStore.getState().focusElement('e1', 'edge');
    expect(usePlannerStore.getState()).toBe(second);
  });

  it('wechselt aus der Stromkreise-Ansicht zurück in den Detailplan, bevor planner-focus-element gesendet wird', () => {
    usePlannerStore.setState({ viewMode: 'electric', planView: 'circuits' });
    let planViewAtEvent: string | undefined;
    const onFocus = () => {
      planViewAtEvent = usePlannerStore.getState().planView;
    };
    window.addEventListener('planner-focus-element', onFocus);
    try {
      usePlannerStore.getState().focusElement('a', 'node');
      expect(usePlannerStore.getState().planView).toBe('detail');
      expect(planViewAtEvent).toBe('detail');
      expect(usePlannerStore.getState().selectedNodes.map((node) => node.id)).toEqual(['a']);

      // Auch für Leitungen aus der Stromkreise-Ansicht
      usePlannerStore.setState({ planView: 'circuits' });
      planViewAtEvent = undefined;
      usePlannerStore.getState().focusElement('e1', 'edge');
      expect(usePlannerStore.getState().planView).toBe('detail');
      expect(planViewAtEvent).toBe('detail');
      expect(usePlannerStore.getState().selectedEdges.map((edge) => edge.id)).toEqual(['e1']);
    } finally {
      window.removeEventListener('planner-focus-element', onFocus);
    }
  });

  it('Wasser-Modus: Fokussieren einer Wasserleitung hebt die Auswahl am Wasserknoten auf und bleibt beim Wiederholen No-op', () => {
    usePlannerStore.setState({ viewMode: 'water' });
    usePlannerStore.getState().focusElement('w1', 'node');
    const afterNode = usePlannerStore.getState();
    expect(afterNode.waterNodes[0]?.selected).toBe(true);
    expect(afterNode.selectedNodes.map((node) => node.id)).toEqual(['w1']);

    usePlannerStore.getState().focusElement('we1', 'edge');
    const afterPipe = usePlannerStore.getState();
    expect(afterPipe.waterEdges[0]?.selected).toBe(true);
    expect(afterPipe.waterNodes[0]?.selected).toBe(false);
    expect(afterPipe.selectedEdges.map((edge) => edge.id)).toEqual(['we1']);
    expect(afterPipe.selectedNodes).toHaveLength(0);
    // Unbeteiligte Elektro-Listen behalten ihre Identität (Rule Q).
    expect(afterPipe.nodes).toBe(afterNode.nodes);
    expect(afterPipe.edges).toBe(afterNode.edges);

    // Wiederholter Fokus derselben Wasserleitung ist ein No-op.
    usePlannerStore.getState().focusElement('we1', 'edge');
    expect(usePlannerStore.getState()).toBe(afterPipe);
  });

  it('Wasser-Modus: Fokussieren eines Wasserknotens hebt die Auswahl an der Wasserleitung auf und bleibt beim Wiederholen No-op', () => {
    usePlannerStore.setState({ viewMode: 'water' });
    usePlannerStore.getState().focusElement('we1', 'edge');
    const afterPipe = usePlannerStore.getState();
    expect(afterPipe.waterEdges[0]?.selected).toBe(true);
    expect(afterPipe.selectedEdges.map((edge) => edge.id)).toEqual(['we1']);

    usePlannerStore.getState().focusElement('w1', 'node');
    const afterNode = usePlannerStore.getState();
    expect(afterNode.waterNodes[0]?.selected).toBe(true);
    expect(afterNode.waterEdges[0]?.selected).toBe(false);
    expect(afterNode.selectedNodes.map((node) => node.id)).toEqual(['w1']);
    expect(afterNode.selectedEdges).toHaveLength(0);
    // Unbeteiligte Elektro-Listen behalten ihre Identität (Rule Q).
    expect(afterNode.nodes).toBe(afterPipe.nodes);
    expect(afterNode.edges).toBe(afterPipe.edges);

    // Wiederholter Fokus desselben Wasserknotens ist ein No-op.
    usePlannerStore.getState().focusElement('w1', 'node');
    expect(usePlannerStore.getState()).toBe(afterNode);
  });

  it('Wasser-Modus: bereinigt veraltete Gegen-Auswahl auch dann, wenn das Ziel schon in selectedEdges/selectedNodes liegt', () => {
    const selectedWaterNode = { ...usePlannerStore.getState().waterNodes[0]!, selected: true };
    const selectedWaterEdge = { ...usePlannerStore.getState().waterEdges[0]!, selected: true };

    // Ziel-Leitung bereits fokussiert, aber Wasserknoten trägt noch `selected: true`.
    usePlannerStore.setState({
      viewMode: 'water',
      waterNodes: [selectedWaterNode],
      waterEdges: [selectedWaterEdge],
      selectedNodes: [],
      selectedEdges: [selectedWaterEdge],
    });
    const beforeEdgeFocus = usePlannerStore.getState();
    usePlannerStore.getState().focusElement('we1', 'edge');
    const afterEdgeFocus = usePlannerStore.getState();
    expect(afterEdgeFocus).not.toBe(beforeEdgeFocus);
    expect(afterEdgeFocus.waterNodes[0]?.selected).toBe(false);
    expect(afterEdgeFocus.waterEdges).toBe(beforeEdgeFocus.waterEdges);
    expect(afterEdgeFocus.selectedEdges).toBe(beforeEdgeFocus.selectedEdges);
    expect(afterEdgeFocus.nodes).toBe(beforeEdgeFocus.nodes);
    expect(afterEdgeFocus.edges).toBe(beforeEdgeFocus.edges);

    // Ziel-Knoten bereits fokussiert, aber Wasserleitung trägt noch `selected: true`.
    usePlannerStore.setState({
      viewMode: 'water',
      waterNodes: [selectedWaterNode],
      waterEdges: [selectedWaterEdge],
      selectedNodes: [selectedWaterNode],
      selectedEdges: [],
    });
    const beforeNodeFocus = usePlannerStore.getState();
    usePlannerStore.getState().focusElement('w1', 'node');
    const afterNodeFocus = usePlannerStore.getState();
    expect(afterNodeFocus).not.toBe(beforeNodeFocus);
    expect(afterNodeFocus.waterEdges[0]?.selected).toBe(false);
    expect(afterNodeFocus.waterNodes).toBe(beforeNodeFocus.waterNodes);
    expect(afterNodeFocus.selectedNodes).toBe(beforeNodeFocus.selectedNodes);
    expect(afterNodeFocus.nodes).toBe(beforeNodeFocus.nodes);
    expect(afterNodeFocus.edges).toBe(beforeNodeFocus.edges);
  });
});

/**
 * Rule Q für die Aktions-Pfade: Ein Aufruf **ohne Wirkung** darf weder einen
 * Undo-Schritt noch einen neuen Zustand erzeugen. Vorher entstand z. B. beim
 * Löschen ohne Auswahl ein Undo-Schritt, der nichts zurücknimmt, und eine
 * Daten-Aktion mit unbekannter ID schrieb einen Snapshot für eine Änderung,
 * die nie stattgefunden hat.
 */
describe('Aktionen ohne Wirkung erzeugen keinen Zustand', () => {
  beforeEach(seed);

  it('deleteSelected ohne Auswahl ist ein No-op (kein Undo-Schritt)', () => {
    usePlannerStore.setState({ selectedNodes: [], selectedEdges: [] });
    const before = usePlannerStore.getState();
    usePlannerStore.getState().deleteSelected();

    const after = usePlannerStore.getState();
    expect(after).toBe(before);
    expect(after.historyPast).toHaveLength(0);
    expect(after.canUndo).toBe(false);
  });

  it('updateNodeData mit unbekannter ID ist ein No-op', () => {
    const before = usePlannerStore.getState();
    usePlannerStore.getState().updateNodeData('ghost', { label: 'x' });

    expect(usePlannerStore.getState()).toBe(before);
    expect(usePlannerStore.getState().historyPast).toHaveLength(0);
  });

  it('handleChangeLength mit unbekannter Kanten-ID ist ein No-op', () => {
    const before = usePlannerStore.getState();
    usePlannerStore.getState().handleChangeLength('ghost-edge', 7);

    expect(usePlannerStore.getState()).toBe(before);
    expect(usePlannerStore.getState().historyPast).toHaveLength(0);
  });

  it('Kontrollprobe: eine bekannte ID schreibt weiterhin — mit Undo-Schritt', () => {
    usePlannerStore.getState().updateNodeData('a', { label: 'Batterie' });

    const state = usePlannerStore.getState();
    expect(state.nodes[0]?.data?.label).toBe('Batterie');
    expect(state.historyPast).toHaveLength(1);
    expect(state.canUndo).toBe(true);
    // Nicht betroffene Knoten bleiben identisch.
    expect(state.nodes[1]).toBe(nodeB);
  });

  it('Kontrollprobe: Löschen mit Auswahl bleibt strukturell (mit Undo-Schritt)', () => {
    usePlannerStore.setState({ selectedNodes: [nodeB], selectedEdges: [] });
    usePlannerStore.getState().deleteSelected();

    const state = usePlannerStore.getState();
    expect(state.nodes.map((node) => node.id)).toEqual(['a']);
    expect(state.historyPast.length).toBeGreaterThan(0);
  });

  it('updateNodeData lehnt bekannte Felder außerhalb NODE_DATA_SCHEMA ab — Zustand und Verlauf bleiben identisch (Rule Q)', () => {
    const before = usePlannerStore.getState();
    usePlannerStore.getState().updateNodeData('a', { capacity: 100_001 });
    expect(usePlannerStore.getState()).toBe(before);
    expect(usePlannerStore.getState().historyPast).toHaveLength(0);

    // Auch bei Wasser-Knoten
    usePlannerStore.getState().updateNodeData('w1', { kind: 'salt' as never });
    expect(usePlannerStore.getState()).toBe(before);
    expect(usePlannerStore.getState().historyPast).toHaveLength(0);
  });

  it('updateNodeData filtert gemischte Patches: gültige Felder werden übernommen, ungültige bleiben unverändert (Rule M)', () => {
    usePlannerStore.getState().updateNodeData('a', { capacity: 200 });
    const afterValid = usePlannerStore.getState();
    expect(afterValid.nodes[0]?.data?.capacity).toBe(200);

    usePlannerStore.getState().updateNodeData('a', { label: 'Aufbau', capacity: 999_999 });
    const afterMixed = usePlannerStore.getState();
    expect(afterMixed.nodes[0]?.data?.label).toBe('Aufbau');
    expect(afterMixed.nodes[0]?.data?.capacity).toBe(200);
  });

  it('updateNodeData lässt unbekannte Felder und unbekannte Bauteiltypen passieren (Rule N)', () => {
    usePlannerStore.setState({
      nodes: [nodeA, { id: 'future-1', type: 'warpDrive', position: { x: 200, y: 0 }, data: {} }],
    });

    usePlannerStore.getState().updateNodeData('a', { futureMetric: 42 });
    expect((usePlannerStore.getState().nodes[0]?.data as Record<string, unknown>)?.futureMetric).toBe(42);

    usePlannerStore.getState().updateNodeData('future-1', { watts: 'unlimited' });
    expect((usePlannerStore.getState().nodes[1]?.data as Record<string, unknown>)?.watts).toBe('unlimited');
  });

  it('updateNodeData am exakten Schema-Maximum überlebt Persistenz-Reload (migratePlannerPersisted)', () => {
    usePlannerStore.getState().updateNodeData('a', { capacity: 100_000 });
    const persisted = migratePlannerPersisted({ nodes: usePlannerStore.getState().nodes }, 2);
    expect(persisted.nodes?.[0]?.data?.capacity).toBe(100_000);
  });
});
