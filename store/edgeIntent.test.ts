import { describe, it, expect, beforeEach } from 'vitest';
import { usePlannerStore } from './usePlannerStore';
import { edgeIntentOf, isIntentPinned, isRouteLocked } from '../lib/electricalGraph/intent';
import { performAutoWiring } from '../lib/autoWire';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../components/edges/CableEdge';

/**
 * V2-INTENT-002: Der Nutzer braucht einen WEG, eine bewusste Entscheidung zu
 * erklären. Das Modell (`lib/electricalGraph/intent.ts`) konnte das von
 * Anfang an — es gab nur keine Aktion, die es schreibt. Damit war jede
 * gezogene Leitung beim nächsten Auto-Wire-Lauf Freiwild.
 */
describe('V2-INTENT-002: setEdgeIntent', () => {
  const edge = (patch: Partial<Edge<CableEdgeData>> = {}): Edge<CableEdgeData> => ({
    id: 'e1',
    source: 'b1',
    target: 'c1',
    sourceHandle: 'plus',
    targetHandle: 'plus',
    data: { length: 2 },
    ...patch,
  });

  const routeSnapshot = [
    { x: 96, y: 60 },
    { x: 396, y: 60 },
  ];

  beforeEach(() => {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'b1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Batterie', capacity: 100, nominalVoltage: 12.8 },
        },
        { id: 'c1', type: 'consumer', position: { x: 300, y: 0 }, data: { label: 'Licht', watts: 60 } },
      ],
      edges: [edge()],
    });
  });

  const currentEdge = () => usePlannerStore.getState().edges[0]!;

  it('„Meine Entscheidung“ pinnt die Kante gegen Auto-Wire', () => {
    usePlannerStore.getState().setEdgeIntent('e1', 'user');
    const result = currentEdge();
    expect(edgeIntentOf(result)).toBe('user');
    expect(isIntentPinned(result)).toBe(true);
    // Topologie gepinnt, Route aber frei: Der Router darf weiter optimieren.
    expect(isRouteLocked(result)).toBe(false);
  });

  it('„Fixiert“ sperrt zusätzlich die Route', () => {
    usePlannerStore.getState().setEdgeIntent('e1', 'locked', routeSnapshot);
    const result = currentEdge();
    expect(edgeIntentOf(result)).toBe('locked');
    expect(isRouteLocked(result)).toBe(true);
    expect(result.data?.lockedWaypoints).toEqual(routeSnapshot);
  });

  it('verweigert die Sperre ohne konkrete, endliche Wegpunkte', () => {
    usePlannerStore.getState().setEdgeIntent('e1', 'locked');
    expect(isRouteLocked(currentEdge())).toBe(false);
    expect(
      usePlannerStore.getState().plannerErrors.some((error) => error.code === 'ROUTING_LOCKED_MISSING_PATH')
    ).toBe(true);
  });

  it('„Automatik“ gibt die Kante wieder frei', () => {
    usePlannerStore.getState().setEdgeIntent('e1', 'locked', routeSnapshot);
    usePlannerStore.getState().setEdgeIntent('e1', 'auto');
    const result = currentEdge();
    expect(result.data?.locked).toBe(false);
    expect(result.data?.intent).toBeUndefined();
    expect(isIntentPinned(result)).toBe(false);
  });

  it('eine erklärte Absicht ist keine Auto-Kante mehr', () => {
    usePlannerStore.setState({ edges: [edge({ data: { length: 2, autoWired: true } })] });
    usePlannerStore.getState().setEdgeIntent('e1', 'user');
    expect(currentEdge().data?.autoWired).toBe(false);
  });

  it('lässt andere Kanten und die übrigen Kantendaten unberührt', () => {
    usePlannerStore.setState({
      edges: [edge({ data: { length: 2, crossSection: 6, fuseSize: 30 } }), edge({ id: 'e2' })],
    });
    usePlannerStore.getState().setEdgeIntent('e1', 'user');
    const [first, second] = usePlannerStore.getState().edges;
    expect(first?.data).toMatchObject({ length: 2, crossSection: 6, fuseSize: 30, intent: 'user' });
    expect(second?.data?.intent).toBeUndefined();
  });

  it('ist rückgängig machbar (ein History-Schritt)', () => {
    usePlannerStore.getState().setEdgeIntent('e1', 'locked', routeSnapshot);
    expect(usePlannerStore.getState().canUndo).toBe(true);
    usePlannerStore.getState().undo();
    expect(currentEdge().data?.locked).toBeUndefined();
  });

  it('zweimal derselbe Wert erzeugt keinen zweiten History-Schritt', () => {
    usePlannerStore.getState().setEdgeIntent('e1', 'user');
    const depth = usePlannerStore.getState().historyPast.length;
    usePlannerStore.getState().setEdgeIntent('e1', 'user');
    expect(usePlannerStore.getState().historyPast.length).toBe(depth);
  });

  /**
   * Der eigentliche Zweck: Die Erklärung muss bei Auto-Wire ankommen.
   * Geprüft wird die Wirkung, nicht die Schreibweise — eine gepinnte Kante
   * überlebt den Lauf mit IHRER Topologie.
   */
  it('eine gepinnte Kante überlebt einen Auto-Wire-Lauf', () => {
    usePlannerStore.getState().setEdgeIntent('e1', 'locked', routeSnapshot);
    const { nodes, edges } = usePlannerStore.getState();
    const result = performAutoWiring(nodes, edges);
    expect(result).not.toBeNull();
    const survivor = result!.edges.find((candidate) => candidate.id === 'e1');
    expect(survivor).toBeDefined();
    expect(survivor?.source).toBe('b1');
    expect(survivor?.target).toBe('c1');
  });

  it('setEdgeLockedWaypoints normalisiert kollineare Punkte, fixiert die Leitung und erlaubt Undo in einem Schritt', () => {
    usePlannerStore.setState({
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      readOnlyShare: false,
    });

    usePlannerStore.getState().setEdgeLockedWaypoints('e1', [
      { x: 96, y: 60 },
      { x: 160, y: 60 },
      { x: 240, y: 60 },
      { x: 240, y: 128 },
      { x: 396, y: 128 },
    ]);

    const lockedEdge = currentEdge();
    expect(lockedEdge.data?.intent).toBe('locked');
    expect(lockedEdge.data?.locked).toBe(true);
    expect(lockedEdge.data?.autoWired).toBe(false);
    expect(lockedEdge.data?.lockedWaypoints).toEqual([
      { x: 96, y: 60 },
      { x: 240, y: 60 },
      { x: 240, y: 128 },
      { x: 396, y: 128 },
    ]);
    expect(usePlannerStore.getState().historyPast).toHaveLength(1);

    // Idempotente Wiederholung erzeugt keinen zweiten History-Eintrag
    usePlannerStore.getState().setEdgeLockedWaypoints('e1', [
      { x: 96, y: 60 },
      { x: 240, y: 60 },
      { x: 240, y: 128 },
      { x: 396, y: 128 },
    ]);
    expect(usePlannerStore.getState().historyPast).toHaveLength(1);

    // Ein Undo stellt sowohl Wegpunkte als auch Sperrstatus wieder her
    usePlannerStore.getState().undo();
    const restored = currentEdge();
    expect(restored.data?.locked).toBeUndefined();
    expect(restored.data?.intent).toBeUndefined();
    expect(restored.data?.lockedWaypoints).toBeUndefined();
  });

  it('setEdgeLockedWaypoints ignoriert Schreibzugriffe im readOnlyShare-Modus', () => {
    usePlannerStore.setState({ readOnlyShare: true });
    usePlannerStore.getState().setEdgeLockedWaypoints('e1', [
      { x: 96, y: 60 },
      { x: 240, y: 60 },
      { x: 240, y: 128 },
    ]);
    expect(currentEdge().data?.lockedWaypoints).toBeUndefined();
    expect(currentEdge().data?.locked).toBeUndefined();
    usePlannerStore.setState({ readOnlyShare: false });
  });
});
