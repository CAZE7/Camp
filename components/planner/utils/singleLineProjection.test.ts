import { describe, it, expect, beforeEach } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import { performAutoWiring } from '../../../lib/autoWire';
import { TEMPLATE_ALLROUNDER, TEMPLATE_AUTARK, TEMPLATE_KASTENWAGEN } from '../templates';
import {
  getMemoizedSingleLineProjection,
  getSingleLineProjectionComputeCount,
  projectSingleLineGraph,
  resetSingleLineProjectionCache,
} from './singleLineProjection';
import { withFunctionalZoneBands, resetZoneBandsCache } from './zoneBands';
import { isPresentationOnlyNode, routableNodes } from '../../edges/utils/routableNodes';

describe('singleLineProjection', () => {
  beforeEach(() => {
    resetSingleLineProjectionCache();
    resetZoneBandsCache();
  });

  it('reduces drawn electrical edges by at least 40% on the reference mid-size camper template (Kastenwagen)', () => {
    const wired = performAutoWiring(TEMPLATE_KASTENWAGEN.nodes, TEMPLATE_KASTENWAGEN.edges);
    expect(wired).not.toBeNull();
    const nodes = wired!.nodes;
    const edges = wired!.edges;
    const edgeSnapshot = JSON.stringify(edges);

    const projection = projectSingleLineGraph(nodes, edges);
    const reduction = (edges.length - projection.edges.length) / edges.length;

    expect(reduction).toBeGreaterThanOrEqual(0.4);
    expect(JSON.stringify(edges)).toBe(edgeSnapshot);
  });

  it('reduces drawn electrical edges by at least 39% on the large autark template', () => {
    const wired = performAutoWiring(TEMPLATE_AUTARK.nodes, TEMPLATE_AUTARK.edges);
    expect(wired).not.toBeNull();
    const projection = projectSingleLineGraph(wired!.nodes, wired!.edges);
    // Single-pole auto-wiring omits the dead minus->fusebox edge (23 raw edges
    // instead of 24), and all 9 remaining minus return edges still bundle to 14
    // drawn edges (9/23 = 39.13%).
    const reduction = (wired!.edges.length - projection.edges.length) / wired!.edges.length;
    expect(reduction).toBeGreaterThanOrEqual(0.39);
  });

  it('bundles paired DC plus/minus edges (e-batt-plus/e-batt-minus, e-busbar-inv-plus/minus) and AC edges with conductor notches', () => {
    const projection = projectSingleLineGraph(TEMPLATE_ALLROUNDER.nodes, TEMPLATE_ALLROUNDER.edges);

    const battPlus = projection.edges.find((edge) => edge.id === 'e-batt-plus');
    expect(battPlus?.data?.singleLineConductorCount).toBe(2);
    expect(battPlus?.data?.singleLineBundledEdgeIds).toEqual(['e-batt-plus', 'e-batt-minus']);
    expect(projection.edgeIdToPrimaryId.get('e-batt-minus')).toBe('e-batt-plus');

    const invPlus = projection.edges.find((edge) => edge.id === 'e-busbar-inv-plus');
    expect(invPlus?.data?.singleLineConductorCount).toBe(2);
    expect(invPlus?.data?.singleLineBundledEdgeIds).toEqual(['e-busbar-inv-plus', 'e-busbar-inv-minus']);

    const acEdge = projection.edges.find((edge) => edge.id === 'e-inv-230');
    expect(acEdge?.data?.singleLineConductorCount).toBe(3);
  });

  it('memoizes on electricalRevision so dragging nodes does not recompute projection', () => {
    const nodes: Node[] = TEMPLATE_ALLROUNDER.nodes.map((n) => ({ ...n }));
    const edges: Edge<CableEdgeData>[] = TEMPLATE_ALLROUNDER.edges;

    const first = getMemoizedSingleLineProjection(nodes, edges, 5);
    expect(getSingleLineProjectionComputeCount()).toBe(1);

    // Dragging a node changes positions but keeps electricalRevision identical.
    const movedNodes = nodes.map((n, idx) =>
      idx === 0 ? { ...n, position: { x: n.position.x + 120, y: n.position.y + 40 } } : n
    );
    const second = getMemoizedSingleLineProjection(movedNodes, edges, 5);
    expect(second).toBe(first);
    expect(getSingleLineProjectionComputeCount()).toBe(1);

    // Electrical mutation increments electricalRevision and triggers recomputation.
    const third = getMemoizedSingleLineProjection(movedNodes, edges, 6);
    expect(third).not.toBe(first);
    expect(getSingleLineProjectionComputeCount()).toBe(2);
  });

  it('generates 5 presentation-only functional zone bands excluded from routing', () => {
    const withBands = withFunctionalZoneBands(TEMPLATE_ALLROUNDER.nodes, true);
    const bandNodes = withBands.filter((node) => node.type === 'zoneBand');
    expect(bandNodes).toHaveLength(5);
    expect(bandNodes.map((n) => n.data?.label)).toEqual([
      'Quellen',
      'Laden',
      'Speichern',
      'Verteilen',
      'Verbrauchen',
    ]);
    for (const band of bandNodes) {
      expect(isPresentationOnlyNode(band)).toBe(true);
    }
    expect(routableNodes(withBands)).toHaveLength(TEMPLATE_ALLROUNDER.nodes.length);
  });
});
