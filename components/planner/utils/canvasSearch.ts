import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import { isBusbarFused } from '../../../lib/domain/connectionPolicy';
import { readFusedBusbarSlots } from '../../../lib/domain/fusedBusbar';
import { formatWireId } from '../../../lib/domain/terminals';
import { FUSE_TYPE_LABELS, isFuseType } from '../../../lib/shortCircuit';
import type { PlanView, PlannerFlowNode, PlannerWaterEdge } from '../../../store/slices/types';
import type { SingleLineProjection } from './singleLineProjection';
import { isPresentationOnlyNode } from '../../edges/utils/routableNodes';
import { designatorMapFor, resolvedDesignator } from '../../nodes/designatorModel';
import { labelOfType } from '../../registry';

/** Window CustomEvent name used to open or re-focus the canvas search bar. */
export const OPEN_CANVAS_SEARCH_EVENT = 'planner-open-canvas-search';
/** Window CustomEvent name used to close the canvas search bar (e.g. from global Escape). */
export const CLOSE_CANVAS_SEARCH_EVENT = 'planner-close-canvas-search';
/** Window CustomEvent name dispatched when the canvas search bar opens or closes. */
export const CANVAS_SEARCH_STATE_EVENT = 'planner-canvas-search-state';

export interface CanvasSearchMatch {
  id: string;
  elementType: 'node' | 'edge';
  designator?: string;
  title: string;
  subtitle: string;
  typeLabel: string;
  /** Kurzer deutscher Ansichtshinweis im Einlinienplan (z. B. „Detailplan“ oder „Gebündelt“). */
  viewHint?: string;
}

export interface CanvasSearchSource {
  viewMode: 'electric' | 'water';
  planView?: PlanView;
  singleLineProjection?: SingleLineProjection | null;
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

  const amps = readNumber(data?.amps);
  const rating = readNumber(data?.rating);
  const transferSwitchAmps = readNumber(data?.transferSwitchAmps);
  const chargerAmps = readNumber(data?.chargerAmps);
  const watts = readNumber(data?.watts);
  const capacity = readNumber(data?.capacity);
  const continuousPower = readNumber(data?.continuousPower);

  const primaryAmps =
    (amps !== undefined && amps > 0 ? amps : undefined) ??
    (rating !== undefined && rating > 0 ? rating : undefined) ??
    (transferSwitchAmps !== undefined && transferSwitchAmps > 0 ? transferSwitchAmps : undefined) ??
    (chargerAmps !== undefined && chargerAmps > 0 ? chargerAmps : undefined);

  if (primaryAmps !== undefined) {
    parts.push(`${formatNumberDe(primaryAmps)} A`);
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
  const activeSingleLineProjection =
    !isWater && source.planView === 'single-line' ? (source.singleLineProjection ?? null) : null;
  const activeNodes = (isWater ? source.waterNodes : source.nodes).filter(
    (node) => !isPresentationOnlyNode(node)
  );
  const nodeById = new Map<string, PlannerFlowNode>();
  for (const node of activeNodes) {
    nodeById.set(node.id, node);
  }
  const designators = designatorMapFor(activeNodes);

  const ranked: Array<{ rank: number; order: number; match: CanvasSearchMatch }> = [];
  let order = 0;

  for (const node of activeNodes) {
    const data = node.data as Record<string, unknown> | undefined;
    const label = readString(data?.label);
    const designator = resolvedDesignator(designators, node.id, data) ?? '';
    const manufacturer = readString(data?.manufacturer);
    const model = readString(data?.model);
    const presetId = readString(data?.presetId);
    const bankId = readString(data?.bankId);
    const includeFuseType = node.type !== 'busbar' || isBusbarFused(data);
    const fuseType = includeFuseType ? readString(data?.fuseType) : '';
    const fuseTypeLabel = isFuseType(fuseType) ? FUSE_TYPE_LABELS[fuseType] : '';
    const rcdType = data?.hasRcd === true ? readString(data?.rcdType) : '';
    const controlSignal = readString(data?.controlSignal);
    const eblModel = readString(data?.eblModel);
    const slotSearchTerms =
      node.type === 'fusedBusbar'
        ? readFusedBusbarSlots(data).flatMap((slot) => [
            slot.label,
            slot.fuseType ?? '',
            slot.fuseType ? FUSE_TYPE_LABELS[slot.fuseType] : '',
          ])
        : [];
    const nodeType = readString(node.type);
    const typeLabel = labelOfType(node.type, nodeType || 'Bauteil');

    const haystack = [
      label,
      designator,
      manufacturer,
      model,
      eblModel,
      presetId,
      bankId,
      fuseType,
      fuseTypeLabel,
      ...slotSearchTerms,
      rcdType,
      rcdType ? `typ ${rcdType}` : '',
      controlSignal,
      nodeType,
      typeLabel,
    ]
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
    const viewHint = activeSingleLineProjection?.hiddenNodeIds.has(node.id) ? 'Detailplan' : undefined;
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
        ...(viewHint ? { viewHint } : {}),
      },
    });
  }

  if (isWater) {
    for (const edge of source.waterEdges) {
      const sourceNode = nodeById.get(edge.source);
      const targetNode = nodeById.get(edge.target);
      const sourceLabel = sourceNode ? nodeDisplayLabel(sourceNode) : edge.source;
      const targetLabel = targetNode ? nodeDisplayLabel(targetNode) : edge.target;
      const sourceDesignator = sourceNode
        ? (resolvedDesignator(designators, sourceNode.id, sourceNode.data) ?? '')
        : '';
      const targetDesignator = targetNode
        ? (resolvedDesignator(designators, targetNode.id, targetNode.data) ?? '')
        : '';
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
    for (let index = 0; index < source.edges.length; index++) {
      const edge = source.edges[index];
      if (!edge) continue;
      const wireId = formatWireId(index);
      const sourceNode = nodeById.get(edge.source);
      const targetNode = nodeById.get(edge.target);
      const sourceData = sourceNode?.data as Record<string, unknown> | undefined;
      const targetData = targetNode?.data as Record<string, unknown> | undefined;
      const sourceLabel = sourceNode ? nodeDisplayLabel(sourceNode) : edge.source;
      const targetLabel = targetNode ? nodeDisplayLabel(targetNode) : edge.target;
      const sourceDesignator = sourceNode
        ? (resolvedDesignator(designators, sourceNode.id, sourceData) ?? '')
        : '';
      const targetDesignator = targetNode
        ? (resolvedDesignator(designators, targetNode.id, targetData) ?? '')
        : '';

      const data = edge.data;
      const fuseSize = readNumber(data?.fuseSize);
      const fuseType = readString(data?.fuseType);
      const crossSection = readNumber(data?.crossSection);
      const edgeDomain = readString(data?.edgeDomain);
      const domainLabel = data?.edgeDomain ? DOMAIN_LABELS[data.edgeDomain] : '';

      const haystack = [
        wireId,
        fuseSize !== undefined ? `${fuseSize} ${fuseSize}a ${fuseSize} a` : '',
        fuseType,
        crossSection !== undefined
          ? `${crossSection} ${formatNumberDe(crossSection)} ${crossSection}mm² ${crossSection} mm² ${crossSection}mm2 ${crossSection} mm2`
          : '',
        edgeDomain,
        domainLabel,
        sourceLabel,
        targetLabel,
        sourceDesignator,
        targetDesignator,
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

      const lowerWireId = wireId.toLowerCase();
      const edgeRank = lowerWireId === needle || lowerWireId.startsWith(needle) ? 4 : 5;
      let viewHint: string | undefined;
      if (activeSingleLineProjection) {
        const primaryId = activeSingleLineProjection.edgeIdToPrimaryId.get(edge.id);
        if (primaryId !== undefined && primaryId !== edge.id) {
          viewHint = 'Gebündelt';
        } else if (
          activeSingleLineProjection.hiddenNodeIds.has(edge.source) ||
          activeSingleLineProjection.hiddenNodeIds.has(edge.target)
        ) {
          viewHint = 'Detailplan';
        }
      }

      ranked.push({
        rank: edgeRank,
        order: order++,
        match: {
          id: edge.id,
          elementType: 'edge',
          designator: wireId,
          title: `${sourceLabel} → ${targetLabel}`,
          subtitle: buildElectricEdgeSubtitle(data),
          typeLabel: 'Kabel',
          ...(viewHint ? { viewHint } : {}),
        },
      });
    }
  }

  ranked.sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.order - b.order));
  return ranked.map((entry) => entry.match);
}
