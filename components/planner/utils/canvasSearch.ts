import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import type { PlannerFlowNode, PlannerWaterEdge } from '../../../store/slices/types';
import { isPresentationOnlyNode } from '../../edges/utils/routableNodes';
import { labelOfType } from '../../registry';

/** Window CustomEvent name used to open or re-focus the canvas search bar. */
export const OPEN_CANVAS_SEARCH_EVENT = 'planner-open-canvas-search';

export interface CanvasSearchMatch {
  id: string;
  elementType: 'node' | 'edge';
  designator?: string;
  title: string;
  subtitle: string;
  typeLabel: string;
}

export interface CanvasSearchSource {
  viewMode: 'electric' | 'water';
  nodes: readonly PlannerFlowNode[];
  edges: readonly Edge<CableEdgeData>[];
  waterNodes: readonly PlannerFlowNode[];
  waterEdges: readonly PlannerWaterEdge[];
}

const DOMAIN_LABELS: Record<NonNullable<CableEdgeData['edgeDomain']>, string> = {
  DC_12V: '12V DC',
  AC_230V: '230V AC',
  Solar: 'Solar',
};

const PIPE_TYPE_LABELS: Record<'fresh' | 'hot' | 'gray', string> = {
  fresh: 'Frischwasser',
  hot: 'Warmwasser',
  gray: 'Grauwasser',
};

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function formatNumberDe(value: number): string {
  return Number.isInteger(value) ? String(value) : String(value).replace('.', ',');
}

function nodeDisplayLabel(node: PlannerFlowNode): string {
  const data = node.data as Record<string, unknown> | undefined;
  const label = readString(data?.label);
  if (label) return label;
  const typeLabel = labelOfType(node.type, '');
  if (typeLabel) return typeLabel;
  return node.type ?? node.id;
}

function buildNodeSubtitle(node: PlannerFlowNode, typeLabel: string): string {
  const data = node.data as Record<string, unknown> | undefined;
  const parts: string[] = [];
  if (typeLabel) parts.push(typeLabel);

  const watts = readNumber(data?.watts);
  const capacity = readNumber(data?.capacity);
  const continuousPower = readNumber(data?.continuousPower);
  const maxChargeCurrent = readNumber(data?.maxChargeCurrent);

  if (maxChargeCurrent !== undefined && maxChargeCurrent > 0) {
    parts.push(`${formatNumberDe(maxChargeCurrent)} A`);
  } else if (capacity !== undefined && capacity > 0) {
    parts.push(`${formatNumberDe(capacity)} Ah`);
  } else if (continuousPower !== undefined && continuousPower > 0) {
    parts.push(`${formatNumberDe(continuousPower)} W`);
  } else if (watts !== undefined && watts > 0) {
    parts.push(`${formatNumberDe(watts)} W`);
  } else {
    const manufacturer = readString(data?.manufacturer);
    const model = readString(data?.model);
    const hw = [manufacturer, model].filter(Boolean).join(' ');
    if (hw) parts.push(hw);
  }

  return parts.join(' · ');
}

function buildElectricEdgeSubtitle(data: CableEdgeData | undefined): string {
  const parts: string[] = ['Kabel'];
  const crossSection = readNumber(data?.crossSection);
  if (crossSection !== undefined && crossSection > 0) {
    parts.push(`${formatNumberDe(crossSection)} mm²`);
  }
  const fuseSize = readNumber(data?.fuseSize);
  const fuseType = readString(data?.fuseType);
  if (fuseSize !== undefined && fuseSize > 0) {
    parts.push(fuseType ? `${formatNumberDe(fuseSize)} A ${fuseType}` : `${formatNumberDe(fuseSize)} A`);
  } else if (fuseType) {
    parts.push(fuseType);
  }
  if (data?.edgeDomain && DOMAIN_LABELS[data.edgeDomain]) {
    parts.push(DOMAIN_LABELS[data.edgeDomain]);
  }
  return parts.join(' · ');
}

function buildWaterEdgeSubtitle(edge: PlannerWaterEdge): string {
  const parts: string[] = ['Wasserleitung'];
  const pipeType = edge.data?.pipeType;
  if (pipeType && PIPE_TYPE_LABELS[pipeType]) {
    parts.push(PIPE_TYPE_LABELS[pipeType]);
  }
  const length = readNumber(edge.data?.length);
  if (length !== undefined && length > 0) {
    parts.push(`${formatNumberDe(length)} m`);
  }
  return parts.join(' · ');
}

/**
 * Counts all searchable (non-presentation) elements in the active view mode.
 */
export function countSearchableElements(source: CanvasSearchSource): number {
  const activeNodes = source.viewMode === 'water' ? source.waterNodes : source.nodes;
  const activeEdges = source.viewMode === 'water' ? source.waterEdges : source.edges;
  let count = activeEdges.length;
  for (const node of activeNodes) {
    if (!isPresentationOnlyNode(node)) count += 1;
  }
  return count;
}

/**
 * Searches placed components (nodes) and cables/pipes (edges) in the active plan.
 * Matching is case-insensitive and deterministic (exact/prefix designator and title
 * matches rank ahead of general substring matches, with nodes before edges).
 */
export function searchCanvasElements(query: string, source: CanvasSearchSource): CanvasSearchMatch[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const isWater = source.viewMode === 'water';
  const activeNodes = (isWater ? source.waterNodes : source.nodes).filter(
    (node) => !isPresentationOnlyNode(node)
  );
  const nodeById = new Map<string, PlannerFlowNode>();
  for (const node of activeNodes) {
    nodeById.set(node.id, node);
  }

  const ranked: Array<{ rank: number; order: number; match: CanvasSearchMatch }> = [];
  let order = 0;

  for (const node of activeNodes) {
    const data = node.data as Record<string, unknown> | undefined;
    const label = readString(data?.label);
    const designator = readString(data?.designator);
    const manufacturer = readString(data?.manufacturer);
    const model = readString(data?.model);
    const nodeType = readString(node.type);
    const typeLabel = labelOfType(node.type, nodeType || 'Bauteil');

    const haystack = [label, designator, manufacturer, model, nodeType, typeLabel]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    if (!haystack.includes(needle)) continue;

    const lowerDesignator = designator.toLowerCase();
    const lowerLabel = (label || typeLabel).toLowerCase();
    let rank = 3;
    if (lowerDesignator === needle) rank = 0;
    else if (lowerDesignator && lowerDesignator.startsWith(needle)) rank = 1;
    else if (lowerLabel.startsWith(needle)) rank = 2;

    const title = label || typeLabel;
    ranked.push({
      rank,
      order: order++,
      match: {
        id: node.id,
        elementType: 'node',
        ...(designator ? { designator } : {}),
        title,
        subtitle: buildNodeSubtitle(node, typeLabel),
        typeLabel,
      },
    });
  }

  if (isWater) {
    for (const edge of source.waterEdges) {
      const sourceNode = nodeById.get(edge.source);
      const targetNode = nodeById.get(edge.target);
      const sourceLabel = sourceNode ? nodeDisplayLabel(sourceNode) : edge.source;
      const targetLabel = targetNode ? nodeDisplayLabel(targetNode) : edge.target;
      const sourceDesignator = readString(
        (sourceNode?.data as Record<string, unknown> | undefined)?.designator
      );
      const targetDesignator = readString(
        (targetNode?.data as Record<string, unknown> | undefined)?.designator
      );
      const pipeType = edge.data?.pipeType;
      const pipeTypeLabel = pipeType ? PIPE_TYPE_LABELS[pipeType] : '';
      const length = readNumber(edge.data?.length);

      const haystack = [
        sourceLabel,
        targetLabel,
        sourceDesignator,
        targetDesignator,
        pipeType ?? '',
        pipeTypeLabel,
        length !== undefined ? `${length} ${length}m ${length} m` : '',
        'wasserleitung',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      if (!haystack.includes(needle)) continue;

      ranked.push({
        rank: 4,
        order: order++,
        match: {
          id: edge.id,
          elementType: 'edge',
          title: `${sourceLabel} → ${targetLabel}`,
          subtitle: buildWaterEdgeSubtitle(edge),
          typeLabel: 'Wasserleitung',
        },
      });
    }
  } else {
    for (const edge of source.edges) {
      const sourceNode = nodeById.get(edge.source);
      const targetNode = nodeById.get(edge.target);
      const sourceData = sourceNode?.data as Record<string, unknown> | undefined;
      const targetData = targetNode?.data as Record<string, unknown> | undefined;
      const sourceLabel = sourceNode ? nodeDisplayLabel(sourceNode) : edge.source;
      const targetLabel = targetNode ? nodeDisplayLabel(targetNode) : edge.target;

      const data = edge.data;
      const fuseSize = readNumber(data?.fuseSize);
      const fuseType = readString(data?.fuseType);
      const crossSection = readNumber(data?.crossSection);
      const edgeDomain = readString(data?.edgeDomain);
      const domainLabel = data?.edgeDomain ? DOMAIN_LABELS[data.edgeDomain] : '';

      const haystack = [
        fuseSize !== undefined ? `${fuseSize} ${fuseSize}a ${fuseSize} a` : '',
        fuseType,
        crossSection !== undefined
          ? `${crossSection} ${formatNumberDe(crossSection)} ${crossSection}mm² ${crossSection} mm² ${crossSection}mm2 ${crossSection} mm2`
          : '',
        edgeDomain,
        domainLabel,
        sourceLabel,
        targetLabel,
        readString(sourceData?.designator),
        readString(targetData?.designator),
        readString(sourceData?.manufacturer),
        readString(sourceData?.model),
        readString(targetData?.manufacturer),
        readString(targetData?.model),
        'kabel',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      if (!haystack.includes(needle)) continue;

      ranked.push({
        rank: 4,
        order: order++,
        match: {
          id: edge.id,
          elementType: 'edge',
          title: `${sourceLabel} → ${targetLabel}`,
          subtitle: buildElectricEdgeSubtitle(data),
          typeLabel: 'Kabel',
        },
      });
    }
  }

  ranked.sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.order - b.order));
  return ranked.map((entry) => entry.match);
}
