import { describe, it, expect } from 'vitest';
import {
  getLayoutedElements,
  getNodeLayoutRank,
  getNodeLayoutSize,
  DEFAULT_NODE_WIDTH,
  DEFAULT_NODE_HEIGHT,
  LAYOUT_NODESEP,
  LAYOUT_RANKSEP,
  LAYOUT_MARGIN,
  NODE_SIZE_BY_TYPE,
} from './layout';
import { listSelectableSpecs } from '../../registry';
import { type Node, type Edge } from '@xyflow/react';

const node = (id: string, type: string, data: Record<string, unknown> = {}): Node => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data,
});

describe('three-column cleanup layout', () => {
  it('classifies components into 5 E-CAD industry pipeline ranks', () => {
    for (const type of ['solar', 'shorePower']) expect(getNodeLayoutRank(node(type, type))).toBe(0);
    for (const type of ['mpptController', 'dcdcCharger']) expect(getNodeLayoutRank(node(type, type))).toBe(1);
    for (const type of ['battery', 'shunt', 'busbar', 'fuse'])
      expect(getNodeLayoutRank(node(type, type))).toBe(2);
    for (const type of ['inverter']) expect(getNodeLayoutRank(node(type, type))).toBe(3);
    for (const type of ['consumer', 'consumer230v']) expect(getNodeLayoutRank(node(type, type))).toBe(4);
  });

  it('prefers measured dimensions and otherwise uses type/default fallbacks', () => {
    expect(getNodeLayoutSize({ ...node('g', 'ground'), width: 300, height: 40 })).toEqual({
      width: 300,
      height: 40,
    });
    expect(getNodeLayoutSize(node('g', 'ground'))).toEqual({ width: 192, height: 134 });
    expect(getNodeLayoutSize(node('c', 'conduit'))).toEqual({ width: 256, height: 247 });
    expect(getNodeLayoutSize(node('fb', 'fusedBusbar'))).toEqual({ width: 288, height: 460 });
    expect(getNodeLayoutSize(node('b', 'battery'))).toEqual({ width: 192, height: 146 });
    // Ein Typ ohne Registry-Eintrag (z. B. Dach-Element) bleibt beim Pauschalwert.
    expect(getNodeLayoutSize(node('r', 'roofSolar'))).toEqual({
      width: DEFAULT_NODE_WIDTH,
      height: DEFAULT_NODE_HEIGHT,
    });
  });

  /**
   * Die Tabellenwerte sind Messungen an den gerenderten Karten, keine Typo-
   * Vorgabe. Fehlt ein Typ, fällt seine Karte still auf 120 px zurück — genau
   * der Überlappungsfehler, der am 02.11.2026 live auffiel. Guard ist die
   * Sidebar, nicht die Registry: Alttypen wie `charger` werden nur in alten
   * Plänen gerendert, nie neu eingefügt und bleiben beim Pauschalwert.
   */
  it('deckt jedes einfügbare Bauteil mit einer gemessenen Karte ab', () => {
    const insertable = [...listSelectableSpecs('electric'), ...listSelectableSpecs('water')].map(
      (spec) => spec.id
    );
    const missing = insertable.filter((type) => !NODE_SIZE_BY_TYPE[type]);
    expect(missing).toEqual([]);
  });

  it('handles an empty graph and preserves edge identities', () => {
    expect(getLayoutedElements([], [])).toEqual({ nodes: [], edges: [] });
    const nodes = [node('battery', 'battery'), node('load', 'consumer')];
    const edges: Edge[] = [{ id: 'edge', source: 'battery', target: 'load' }];
    expect(getLayoutedElements(nodes, edges).edges).toBe(edges);
  });

  it('places source, distribution and load left-to-right with 180 px clear gaps', () => {
    const input = [node('solar', 'solar'), node('fuse', 'fuse'), node('load', 'consumer')];
    const { nodes } = getLayoutedElements(input, []);
    const solar = nodes.find((item) => item.id === 'solar')!;
    const fuse = nodes.find((item) => item.id === 'fuse')!;
    const load = nodes.find((item) => item.id === 'load')!;
    expect(solar.position.x).toBe(LAYOUT_MARGIN);
    expect(fuse.position.x - (solar.position.x + DEFAULT_NODE_WIDTH)).toBe(LAYOUT_RANKSEP);
    expect(load.position.x - (fuse.position.x + DEFAULT_NODE_WIDTH)).toBe(LAYOUT_RANKSEP);
  });

  it('sorts vertically by type hierarchy and leaves 120 px between cards', () => {
    const input = [node('fuse', 'fuse'), node('busbar', 'busbar'), node('shunt', 'shunt')];
    const { nodes } = getLayoutedElements(input, []);
    const ordered = [...nodes].sort((a, b) => a.position.y - b.position.y);
    expect(ordered.map((item) => item.id)).toEqual(['shunt', 'busbar', 'fuse']);
    for (let index = 1; index < ordered.length; index += 1) {
      const previous = ordered[index - 1]!;
      const current = ordered[index]!;
      expect(current.position.y - (previous.position.y + getNodeLayoutSize(previous).height)).toBe(
        LAYOUT_NODESEP
      );
    }
  });

  it('does not overlap differently sized nodes in any column', () => {
    const input = [
      { ...node('solar', 'solar'), width: 320, height: 160 },
      { ...node('battery', 'battery'), width: 180, height: 100 },
      { ...node('conduit', 'conduit'), width: 400, height: 200 },
      { ...node('load', 'consumer'), width: 280, height: 180 },
    ];
    const { nodes } = getLayoutedElements(input, []);
    for (let a = 0; a < nodes.length; a += 1) {
      for (let b = a + 1; b < nodes.length; b += 1) {
        const one = nodes[a]!;
        const two = nodes[b]!;
        const s1 = getNodeLayoutSize(one);
        const s2 = getNodeLayoutSize(two);
        const overlap =
          one.position.x < two.position.x + s2.width &&
          one.position.x + s1.width > two.position.x &&
          one.position.y < two.position.y + s2.height &&
          one.position.y + s1.height > two.position.y;
        expect(overlap).toBe(false);
      }
    }
  });

  /**
   * Finding 2026-09-27: „Aufräumen" sortierte allein nach Bauteiltyp. Ein
   * Verbraucher, der am Sicherungskasten hing, wurde trotzdem weit weg von
   * ihm gestapelt — die Kabellänge verdoppelte sich, gemeldet wurde trotzdem
   * „aufgeräumt". Der Test pinnt, dass die Kanten mitgelesen werden: Dasselbe
   * Netz aus demselben Plan ist mit Kanten kürzer als ohne.
   */
  describe('kantenbewusstes Aufräumen (Finding 2026-09-27)', () => {
    const cableProxy = (result: { nodes: Node[] }, edges: Edge[]): number => {
      const centre = new Map(
        result.nodes.map((item) => {
          const size = getNodeLayoutSize(item);
          return [item.id, { x: item.position.x + size.width / 2, y: item.position.y + size.height / 2 }];
        })
      );
      return edges.reduce((sum, edge) => {
        const from = centre.get(edge.source);
        const to = centre.get(edge.target);
        if (!from || !to) return sum;
        return sum + Math.abs(from.x - to.x) + Math.abs(from.y - to.y);
      }, 0);
    };

    // Batterie und Busbar stehen untereinander; `zzz` hängt an der oberen
    // Zuleitung (Wechselrichter), `aaa` an der unteren (Busbar). Die blinde
    // Typ-Sortierung stapelt `aaa` zuerst — genau verkehrt herum.
    const plan = (): Node[] => [
      node('battery', 'battery', { label: 'Batterie' }),
      node('busbar', 'busbar', { label: 'Busbar' }),
      node('inv', 'inverter', { label: 'Wechselrichter' }),
      node('aaa', 'consumer', { label: 'aaa' }),
      node('zzz', 'consumer', { label: 'zzz' }),
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'battery', target: 'busbar' },
      { id: 'e2', source: 'battery', target: 'inv' },
      { id: 'e3', source: 'inv', target: 'zzz' },
      { id: 'e4', source: 'busbar', target: 'aaa' },
    ];

    it('verkürzt die Kabellänge gegenüber der kantenblinden Stapelung', () => {
      const aware = getLayoutedElements(plan(), edges);
      const blind = getLayoutedElements(plan(), []);
      expect(cableProxy(aware, edges)).toBeLessThan(cableProxy(blind, edges));
    });

    it('erzeugt mit Kanten keine Überlappungen', () => {
      const { nodes } = getLayoutedElements(plan(), edges);
      for (let a = 0; a < nodes.length; a += 1) {
        for (let b = a + 1; b < nodes.length; b += 1) {
          const one = nodes[a]!;
          const two = nodes[b]!;
          const s1 = getNodeLayoutSize(one);
          const s2 = getNodeLayoutSize(two);
          const overlap =
            one.position.x < two.position.x + s2.width &&
            one.position.x + s1.width > two.position.x &&
            one.position.y < two.position.y + s2.height &&
            one.position.y + s1.height > two.position.y;
          expect(overlap, `${one.id} überlappt ${two.id}`).toBe(false);
        }
      }
    });

    it('bleibt deterministisch und lässt Karten im Raster (48 px Rand, 120 px Abstand)', () => {
      const first = getLayoutedElements(plan(), edges);
      const second = getLayoutedElements(plan(), edges);
      expect(first.nodes.map((item) => item.position)).toEqual(second.nodes.map((item) => item.position));
      for (const item of first.nodes) {
        expect(item.position.x).toBeGreaterThanOrEqual(LAYOUT_MARGIN);
        expect(item.position.y).toBeGreaterThanOrEqual(LAYOUT_MARGIN);
      }
    });
  });

  it('uses the same three-column model for water', () => {
    const { nodes } = getLayoutedElements(
      [node('tank', 'freshWaterTank'), node('pump', 'pump'), node('sink', 'sink')],
      []
    );
    expect(nodes.find((item) => item.id === 'tank')!.position.x).toBeLessThan(
      nodes.find((item) => item.id === 'pump')!.position.x
    );
    expect(nodes.find((item) => item.id === 'pump')!.position.x).toBeLessThan(
      nodes.find((item) => item.id === 'sink')!.position.x
    );
  });
});
