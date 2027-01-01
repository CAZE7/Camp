import type { Edge, Node } from '@xyflow/react';

import type { CableEdgeData } from '@/lib/domain/cableEdgeData';

import { TEMPLATES_DICT } from '../planner/templates';
import type { BeispielVorlageId } from './beispielAusVorlage';

/**
 * Pure server-side projection of a planner template graph (`TEMPLATES_DICT`)
 * into a lightweight, deterministic SVG thumbnail model.
 *
 * Only plain serializable primitives are returned so `BeispieleGalleryClient`
 * can render inline SVGs without bundling `TEMPLATES_DICT` or React Flow.
 */

export type ThumbnailNodeGroup = 'source' | 'storage' | 'distribution' | 'load';

export type ThumbnailEdgeDomain = 'dc' | 'dc-minus' | 'ac' | 'solar';

export type ThumbnailNode = {
  id: string;
  group: ThumbnailNodeGroup;
  tag: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type ThumbnailEdge = {
  id: string;
  domain: ThumbnailEdgeDomain;
  d: string;
};

export type VorlagenThumbnail = {
  width: number;
  height: number;
  nodes: readonly ThumbnailNode[];
  edges: readonly ThumbnailEdge[];
};

const VIEWBOX_WIDTH = 280;
const VIEWBOX_HEIGHT = 128;
const PAD_X = 10;
const PAD_Y = 9;
const NODE_W = 30;
const NODE_H = 13;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function classifyNodeGroup(node: Node): ThumbnailNodeGroup {
  const data = (node.data ?? {}) as Record<string, unknown>;
  switch (node.type) {
    case 'solar':
    case 'shorePower':
      return 'source';
    case 'battery':
      return data.role === 'starter' || node.id === 'starter-1' ? 'source' : 'storage';
    case 'powerstation':
      return 'storage';
    case 'consumer':
    case 'consumer230v':
      return 'load';
    default:
      return 'distribution';
  }
}

function nodeShortTag(node: Node): string {
  const data = (node.data ?? {}) as Record<string, unknown>;
  switch (node.type) {
    case 'solar':
      return 'PV';
    case 'shorePower':
      return 'CEE';
    case 'battery':
      return data.role === 'starter' || node.id === 'starter-1' ? 'STR' : 'BAT';
    case 'powerstation':
      return 'PS';
    case 'mpptController':
      return 'MPPT';
    case 'dcdcCharger':
      return 'DC';
    case 'acBatteryCharger':
      return 'AC';
    case 'busbar':
      return 'BUS';
    case 'fuse':
      return 'FUSE';
    case 'shunt':
      return 'SH';
    case 'inverter':
      return 'WR';
    case 'transferSwitch':
      return 'NVS';
    case 'electroblock':
      return 'EBL';
    case 'ground':
      return 'GND';
    case 'consumer230v':
      return '230V';
    case 'consumer':
      return 'DC';
    default:
      return 'EL';
  }
}

function classifyEdgeDomain(edge: Edge<CableEdgeData>): ThumbnailEdgeDomain {
  const domain = edge.data?.edgeDomain;
  if (domain === 'AC_230V') return 'ac';
  if (domain === 'Solar') return 'solar';
  if (edge.sourceHandle === 'minus' || edge.targetHandle === 'minus') return 'dc-minus';
  return 'dc';
}

function buildOrthogonalPath(source: ThumbnailNode, target: ThumbnailNode, parallelOffset: number): string {
  const srcCx = source.x + source.w / 2;
  const srcCy = source.y + source.h / 2 + parallelOffset;
  const tgtCx = target.x + target.w / 2;
  const tgtCy = target.y + target.h / 2 + parallelOffset;

  // Target is to the right of source (standard left-to-right schematic flow)
  if (target.x >= source.x + source.w - 2) {
    const x1 = round1(source.x + source.w);
    const y1 = round1(srcCy);
    const x2 = round1(target.x);
    const y2 = round1(tgtCy);
    const midX = round1((x1 + x2) / 2);
    if (Math.abs(y1 - y2) < 0.5) {
      return `M ${x1} ${y1} H ${x2}`;
    }
    return `M ${x1} ${y1} H ${midX} V ${y2} H ${x2}`;
  }

  // Target is to the left of source
  if (source.x >= target.x + target.w - 2) {
    const x1 = round1(source.x);
    const y1 = round1(srcCy);
    const x2 = round1(target.x + target.w);
    const y2 = round1(tgtCy);
    const midX = round1((x1 + x2) / 2);
    if (Math.abs(y1 - y2) < 0.5) {
      return `M ${x1} ${y1} H ${x2}`;
    }
    return `M ${x1} ${y1} H ${midX} V ${y2} H ${x2}`;
  }

  // Same column: connect vertically
  const goingDown = target.y >= source.y;
  const x1 = round1(srcCx + parallelOffset);
  const y1 = round1(goingDown ? source.y + source.h : source.y);
  const x2 = round1(tgtCx + parallelOffset);
  const y2 = round1(goingDown ? target.y : target.y + target.h);
  if (Math.abs(x1 - x2) < 0.5) {
    return `M ${x1} ${y1} V ${y2}`;
  }
  const midY = round1((y1 + y2) / 2);
  return `M ${x1} ${y1} V ${midY} H ${x2} V ${y2}`;
}

export function vorlagenThumbnail(templateId: BeispielVorlageId): VorlagenThumbnail {
  const template = TEMPLATES_DICT[templateId];
  if (!template) {
    throw new Error(`Vorlagen-Vorschau: Vorlage ${templateId} fehlt`);
  }

  const rawNodes = template.nodes;
  if (rawNodes.length === 0) {
    return { width: VIEWBOX_WIDTH, height: VIEWBOX_HEIGHT, nodes: [], edges: [] };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const node of rawNodes) {
    if (node.position.x < minX) minX = node.position.x;
    if (node.position.x > maxX) maxX = node.position.x;
    if (node.position.y < minY) minY = node.position.y;
    if (node.position.y > maxY) maxY = node.position.y;
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const usableW = VIEWBOX_WIDTH - PAD_X * 2 - NODE_W;
  const usableH = VIEWBOX_HEIGHT - PAD_Y * 2 - NODE_H;

  const nodes: ThumbnailNode[] = rawNodes.map((node) => {
    const normX = spanX > 0 ? (node.position.x - minX) / spanX : 0.5;
    const normY = spanY > 0 ? (node.position.y - minY) / spanY : 0.5;
    return {
      id: node.id,
      group: classifyNodeGroup(node),
      tag: nodeShortTag(node),
      x: round1(PAD_X + normX * usableW),
      y: round1(PAD_Y + normY * usableH),
      w: NODE_W,
      h: NODE_H,
    };
  });

  const byId = new Map<string, ThumbnailNode>(nodes.map((node) => [node.id, node]));

  // Track parallel connections between the same node pair so plus/minus lines stay separate
  const pairTotals = new Map<string, number>();
  for (const edge of template.edges) {
    const key = `${edge.source}::${edge.target}`;
    pairTotals.set(key, (pairTotals.get(key) ?? 0) + 1);
  }
  const pairSeen = new Map<string, number>();

  const edges: ThumbnailEdge[] = [];
  for (const edge of template.edges) {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target) continue;

    const key = `${edge.source}::${edge.target}`;
    const total = pairTotals.get(key) ?? 1;
    const index = pairSeen.get(key) ?? 0;
    pairSeen.set(key, index + 1);

    const parallelOffset = total > 1 ? (index - (total - 1) / 2) * 3.5 : 0;

    edges.push({
      id: edge.id,
      domain: classifyEdgeDomain(edge),
      d: buildOrthogonalPath(source, target, parallelOffset),
    });
  }

  return {
    width: VIEWBOX_WIDTH,
    height: VIEWBOX_HEIGHT,
    nodes,
    edges,
  };
}
