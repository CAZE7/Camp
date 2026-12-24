import type { Node } from '@xyflow/react';
import { getNodeLayoutSize } from './layout';
import { PRESENTATION_ONLY_FLAG, isPresentationOnlyNode } from '../../edges/utils/routableNodes';

export const ZONE_BAND_NODE_TYPE = 'zoneBand';

export type FunctionalZoneId = 'quellen' | 'laden' | 'speichern' | 'verteilen' | 'verbrauchen';

export const FUNCTIONAL_ZONES: readonly {
  id: FunctionalZoneId;
  label: string;
}[] = [
  { id: 'quellen', label: 'Quellen' },
  { id: 'laden', label: 'Laden' },
  { id: 'speichern', label: 'Speichern' },
  { id: 'verteilen', label: 'Verteilen' },
  { id: 'verbrauchen', label: 'Verbrauchen' },
];

const SOURCE_TYPES = new Set(['solar', 'roofSolar', 'shorePower']);
const CHARGER_TYPES = new Set(['mpptController', 'dcdcCharger', 'acBatteryCharger', 'charger']);
const STORAGE_TYPES = new Set(['battery', 'shunt', 'mainSwitch']);
const DISTRIBUTION_TYPES = new Set(['busbar', 'fuse', 'conduit', 'ground']);
const CONSUMER_TYPES = new Set(['consumer', 'consumer230v', 'inverter']);

/** Ordnet einen Bauteilknoten einem der fünf Funktionsbänder zu. */
export function functionalZoneForNode(node: Node): FunctionalZoneId {
  const type = node.type ?? '';
  if (type === 'battery' && (node.data as { role?: unknown } | undefined)?.role === 'starter') {
    return 'quellen';
  }
  if (SOURCE_TYPES.has(type)) return 'quellen';
  if (CHARGER_TYPES.has(type)) return 'laden';
  if (STORAGE_TYPES.has(type)) return 'speichern';
  if (DISTRIBUTION_TYPES.has(type)) return 'verteilen';
  if (CONSUMER_TYPES.has(type)) return 'verbrauchen';
  return 'verteilen';
}

const BAND_PADDING_X = 36;
const BAND_PADDING_TOP = 56;
const BAND_PADDING_BOTTOM = 40;
const MIN_BAND_WIDTH = 220;

type CachedBands = { key: string; nodes: Node[] };
let cachedBands: CachedBands | null = null;

export function resetZoneBandsCache(): void {
  cachedBands = null;
}

/**
 * Erzeugt identitätsstabile, reine Darstellungs-Knoten (`presentationOnly: true`)
 * für die fünf Funktionszonen-Bänder in der Einlinien-Ansicht.
 *
 * Regel P (`routableNodes.ts`) schließt diese Knoten automatisch vom Routing
 * und der Kollisionsprüfung aus.
 */
export function withFunctionalZoneBands(nodes: Node[], enabled: boolean): Node[] {
  if (!enabled) {
    resetZoneBandsCache();
    return nodes;
  }

  const realNodes = nodes.filter((node) => !isPresentationOnlyNode(node));
  if (realNodes.length === 0) {
    resetZoneBandsCache();
    return nodes;
  }

  let globalMinX = Infinity;
  let globalMaxX = -Infinity;
  let globalMinY = Infinity;
  let globalMaxY = -Infinity;

  for (const node of realNodes) {
    const size = getNodeLayoutSize(node);
    globalMinX = Math.min(globalMinX, node.position.x);
    globalMaxX = Math.max(globalMaxX, node.position.x + size.width);
    globalMinY = Math.min(globalMinY, node.position.y);
    globalMaxY = Math.max(globalMaxY, node.position.y + size.height);
  }

  if (!Number.isFinite(globalMinX)) return nodes;

  const totalLeft = globalMinX - BAND_PADDING_X;
  const totalWidth = Math.max(
    globalMaxX - globalMinX + BAND_PADDING_X * 2,
    FUNCTIONAL_ZONES.length * MIN_BAND_WIDTH
  );
  const bandWidth = Math.round(totalWidth / FUNCTIONAL_ZONES.length);
  const top = Math.round(globalMinY - BAND_PADDING_TOP);
  const height = Math.round(globalMaxY - globalMinY + BAND_PADDING_TOP + BAND_PADDING_BOTTOM);

  const key = `${Math.round(totalLeft)}:${top}:${bandWidth}:${height}`;
  if (cachedBands && cachedBands.key === key) {
    return [...cachedBands.nodes, ...nodes];
  }

  const bandNodes: Node[] = FUNCTIONAL_ZONES.map((zone, index) => ({
    id: `__planner-zone-band-${zone.id}`,
    type: ZONE_BAND_NODE_TYPE,
    position: { x: Math.round(totalLeft) + index * bandWidth, y: top },
    data: {
      label: zone.label,
      zoneId: zone.id,
      zoneIndex: index,
      isLast: index === FUNCTIONAL_ZONES.length - 1,
      [PRESENTATION_ONLY_FLAG]: true,
    },
    width: bandWidth,
    height,
    style: { width: bandWidth, height },
    selectable: false,
    draggable: false,
    connectable: false,
    focusable: false,
    deletable: false,
    zIndex: -20,
    className: 'planner-zone-band-node',
  }));

  cachedBands = { key, nodes: bandNodes };
  return [...bandNodes, ...nodes];
}
