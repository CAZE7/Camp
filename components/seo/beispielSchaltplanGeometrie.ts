import type { Edge, Node } from '@xyflow/react';

import type { CableEdgeData } from '@/lib/domain/cableEdgeData';
import { isBusbarFused } from '@/lib/domain/connectionPolicy';
import { ROUTING_TOKENS } from '@/lib/routing/tokens';
import { isFuseType, type FuseType } from '@/lib/shortCircuit';

import { TEMPLATES_DICT } from '../planner/templates';
import type { BeispielVorlageId } from './beispielAusVorlage';

/**
 * Reine, deterministische SVG-Geometrie für die Schaltplan-Vorschau auf den
 * acht Beispielseiten (`/beispiele/[slug]/`).
 *
 * Bewusst ohne Runtime-Import von React Flow, dagre oder elkjs: Alle
 * Koordinaten stammen direkt aus `TEMPLATES_DICT` und werden serverseitig in
 * ein normiertes, kollisionsfreies Koordinatensystem mit orthogonalen
 * (Manhattan-)Leitungen überführt.
 */

export type SchaltplanDomaine = 'dc-plus' | 'dc-minus' | 'solar' | 'ac';

export interface SchaltplanDomaineStil {
  readonly id: SchaltplanDomaine;
  readonly label: string;
  readonly strokeToken: string;
  readonly dashArray?: string;
}

export const SCHALTPLAN_DOMAENEN: Readonly<Record<SchaltplanDomaine, SchaltplanDomaineStil>> = {
  'dc-plus': {
    id: 'dc-plus',
    label: 'DC Plus (+)',
    strokeToken: 'var(--wire-dc)',
  },
  'dc-minus': {
    id: 'dc-minus',
    label: 'DC Minus (−)',
    strokeToken: 'var(--wire-dc-minus)',
    dashArray: '6 4',
  },
  solar: {
    id: 'solar',
    label: 'Solar PV',
    strokeToken: 'var(--wire-solar)',
    dashArray: '8 3 2 3',
  },
  ac: {
    id: 'ac',
    label: 'AC 230 V',
    strokeToken: 'var(--wire-ac)',
    dashArray: '3 3',
  },
};

export const SCHALTPLAN_DOMAENEN_REIHENFOLGE: readonly SchaltplanDomaine[] = [
  'dc-plus',
  'dc-minus',
  'solar',
  'ac',
];

export interface SchaltplanKnoten {
  readonly id: string;
  readonly type: string;
  readonly label: string;
  readonly rating: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface SchaltplanPunkt {
  readonly x: number;
  readonly y: number;
}

export interface SchaltplanKante {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly domain: SchaltplanDomaine;
  readonly path: string;
  readonly points: readonly SchaltplanPunkt[];
  readonly crossSectionLabel: string | null;
}

export interface SchaltplanGeometrie {
  readonly templateId: BeispielVorlageId;
  readonly viewBox: string;
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly SchaltplanKnoten[];
  readonly edges: readonly SchaltplanKante[];
  readonly activeDomains: readonly SchaltplanDomaine[];
}

const NODE_WIDTH = 180;
const NODE_HEIGHT = 54;
const SCALE_X = 1.36;
const SCALE_Y = 1.0;
const MIN_GAP_X = ROUTING_TOKENS.laneGrid + ROUTING_TOKENS.labelClearance;
const MIN_GAP_Y = ROUTING_TOKENS.labelBoxHeight;
const CANVAS_PADDING = 28;
const PARALLEL_PORT_STEP = 10;

const SCHEMATIC_NODE_LABEL: Record<string, string> = {
  'battery-1': 'Bordbatterie',
  'ps-1': 'Powerstation',
  'ground-1': 'Massepunkt',
  'starter-1': 'Starterbatterie',
  'shore-1': 'Landstrom',
  'solar-1': 'Solarmodul',
  'charger-1': 'MPPT-Solarregler',
  'charger-2': 'DC-DC-Ladebooster',
  'dcdc-1': 'Alternator Charger',
  'ac-charger-1': '230-V-Ladegerät',
  'charger-ac-1': '230-V-Ladegerät',
  'busbar-plus': 'Plus-Sammelschiene',
  'busbar-minus': 'Minus-Sammelschiene',
  'shunt-1': 'Batteriecomputer',
  'fusebox-1': 'Sicherungskasten',
  'ebl-block': 'Elektroblock (EBL)',
  'inverter-1': 'Wechselrichter',
  'ats-1': 'Netzvorrang (NVS)',
  'cons-light': 'LED-Beleuchtung',
  'cons-usb': 'USB-Steckdosen',
  'cons-cool': 'Kühlbox',
  'cons-fridge': 'Kühlschrank',
  'cons-pump': 'Wasserpumpe',
  'cons-heat': 'Standheizung',
  'cons-fan': 'Dachlüfter',
  'cons-230v': '230-V-Steckdose',
  'cons-induct': '230-V-Verbraucher',
  'cons-coffee': 'Kaffeemaschine',
};

const FUSE_TYPE_SHORT: Record<FuseType, string> = {
  classT: 'Class T',
  ato: 'ATO',
  midi: 'MIDI',
  mega: 'MEGA',
  anl: 'ANL',
  mrbf: 'MRBF',
  gpv: 'gPV',
};

function formatDe(value: number, maxFractionDigits = 1): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: maxFractionDigits });
}

function numField(data: Record<string, unknown>, key: string): number | null {
  const value = data[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function strField(data: Record<string, unknown>, key: string): string | null {
  const value = data[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

export function compactNodeRating(node: Node): string {
  const data = (node.data ?? {}) as Record<string, unknown>;
  switch (node.type) {
    case 'battery': {
      const cap = numField(data, 'capacity');
      const volt = numField(data, 'nominalVoltage');
      const chem = strField(data, 'chemistry');
      if (cap !== null && volt !== null && chem) {
        return `${formatDe(cap, 0)} Ah ${chem} · ${formatDe(volt, 1)} V`;
      }
      return 'Batterie';
    }
    case 'ground':
      return 'Karosserie / Masse';
    case 'solar': {
      const watts = numField(data, 'watts');
      const voltage = numField(data, 'voltage');
      if (watts !== null && voltage !== null) {
        return `${formatDe(watts, 0)} Wp · ${formatDe(voltage, 0)} V`;
      }
      return watts !== null ? `${formatDe(watts, 0)} Wp` : 'Solarmodul';
    }
    case 'mpptController': {
      const amps = numField(data, 'amps');
      const maxPv = numField(data, 'maxPvVoltage');
      if (amps !== null && maxPv !== null) {
        return `${formatDe(amps, 0)} A · max. ${formatDe(maxPv, 0)} V`;
      }
      return amps !== null ? `${formatDe(amps, 0)} A MPPT` : 'MPPT';
    }
    case 'dcdcCharger': {
      const amps = numField(data, 'amps');
      return amps !== null ? `${formatDe(amps, 0)} A Ladestrom` : 'DC-DC';
    }
    case 'fuse': {
      const rating = numField(data, 'rating');
      const fuseType = strField(data, 'fuseType');
      const shortType = fuseType ? (isFuseType(fuseType) ? FUSE_TYPE_SHORT[fuseType] : fuseType) : null;
      if (rating !== null && shortType) return `${formatDe(rating, 0)} A ${shortType}`;
      if (rating !== null) return `${formatDe(rating, 0)} A Verteiler`;
      return 'Verteiler';
    }
    case 'inverter': {
      const power = numField(data, 'continuousPower');
      const rcd = data.hasRcd === true ? ' · FI' : '';
      return power !== null ? `${formatDe(power, 0)} W AC${rcd}` : '230 V AC';
    }
    case 'consumer':
    case 'consumer230v': {
      const watts = numField(data, 'watts');
      const hours = numField(data, 'hours');
      if (watts !== null && hours !== null) {
        return `${formatDe(watts, 0)} W · ${formatDe(hours, 1)} h/Tag`;
      }
      return watts !== null ? `${formatDe(watts, 0)} W` : 'Verbraucher';
    }
    case 'shorePower': {
      const rating = numField(data, 'rating');
      const rcd = data.hasRcd === true ? ' · FI/RCD' : '';
      return rating !== null ? `230 V · ${formatDe(rating, 0)} A${rcd}` : '230 V Landstrom';
    }
    case 'busbar': {
      const rating = numField(data, 'rating');
      const fuseType = strField(data, 'fuseType');
      if (isBusbarFused(data) && rating !== null && fuseType) {
        const shortType = isFuseType(fuseType) ? FUSE_TYPE_SHORT[fuseType] : fuseType;
        return `${formatDe(rating, 0)} A ${shortType}`;
      }
      return node.id.includes('minus') ? 'Verteiler Minus' : 'Verteiler Plus';
    }
    case 'powerstation': {
      const wh = numField(data, 'capacityWh');
      const power = numField(data, 'continuousPower');
      if (wh !== null && power !== null) {
        return `${formatDe(wh, 0)} Wh · ${formatDe(power, 0)} W`;
      }
      return wh !== null ? `${formatDe(wh, 0)} Wh` : 'Powerstation';
    }
    case 'shunt':
      return 'Messshunt (Minus)';
    case 'acBatteryCharger': {
      const amps = numField(data, 'amps');
      return amps !== null ? `${formatDe(amps, 0)} A (230 V → DC)` : '230 V → DC';
    }
    case 'transferSwitch': {
      const amps = numField(data, 'transferSwitchAmps');
      return amps !== null ? `${formatDe(amps, 0)} A · verriegelt` : 'Umschaltung 230 V';
    }
    case 'electroblock': {
      const amps = numField(data, 'amps');
      return amps !== null ? `${formatDe(amps, 0)} A interner Lader` : 'Wohnmobil-Verteiler';
    }
    default:
      throw new Error(`Schaltplan-Vorschau: Bauteiltyp ${String(node.type)} hat keinen Kurztext`);
  }
}

function classifyEdgeDomain(edge: Edge<CableEdgeData>): SchaltplanDomaine {
  const domain = edge.data?.edgeDomain;
  if (domain === 'AC_230V') return 'ac';
  if (domain === 'Solar') return 'solar';

  const sourceHandle = (edge.sourceHandle ?? '').toLowerCase();
  const targetHandle = (edge.targetHandle ?? '').toLowerCase();
  if (sourceHandle.includes('minus') || targetHandle.includes('minus')) {
    return 'dc-minus';
  }
  return 'dc-plus';
}

function roundCoord(value: number): number {
  return Math.round(value * 10) / 10;
}

function pointsToSvgPath(points: readonly SchaltplanPunkt[]): string {
  if (points.length === 0) return '';
  const commands: string[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const pt = points[i]!;
    commands.push(`${i === 0 ? 'M' : 'L'} ${roundCoord(pt.x)} ${roundCoord(pt.y)}`);
  }
  return commands.join(' ');
}

function boxesOverlapWithGap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  gapX: number,
  gapY: number
): boolean {
  return (
    a.x < b.x + b.width + gapX &&
    a.x + a.width + gapX > b.x &&
    a.y < b.y + b.height + gapY &&
    a.y + a.height + gapY > b.y
  );
}

/**
 * Löst eventuelle Überlappungen zwischen dicht gestapelten Vorlagen-Knoten
 * deterministisch entlang der Y-Achse (z. B. `busbar-minus` und `ground-1`).
 */
function resolveNodeOverlaps(
  nodes: Array<{
    id: string;
    type: string;
    label: string;
    rating: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }>
): void {
  const ordered = [...nodes].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
  for (let pass = 0; pass < 8; pass += 1) {
    let moved = false;
    for (let i = 0; i < ordered.length; i += 1) {
      const current = ordered[i]!;
      for (let j = 0; j < i; j += 1) {
        const prev = ordered[j]!;
        if (boxesOverlapWithGap(prev, current, MIN_GAP_X, MIN_GAP_Y)) {
          current.y = prev.y + prev.height + MIN_GAP_Y;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
}

function routeOrthogonalEdge(
  source: SchaltplanKnoten,
  target: SchaltplanKnoten,
  pairIndex: number,
  pairTotal: number,
  fanOutIndex: number,
  fanOutTotal: number
): SchaltplanPunkt[] {
  const pairOffset = (pairIndex - (pairTotal - 1) / 2) * PARALLEL_PORT_STEP;
  const sourceCenterX = source.x + source.width / 2;
  const sourceCenterY = source.y + source.height / 2;
  const targetCenterX = target.x + target.width / 2;
  const targetCenterY = target.y + target.height / 2;

  const horizontalGap = target.x - (source.x + source.width);
  const reverseGap = source.x - (target.x + target.width);

  // Gleiche Spalte (vertikale Verbindung, z. B. Sammelschiene → Massepunkt oder Wechselrichter → NVS)
  if (Math.abs(sourceCenterX - targetCenterX) < source.width * 0.65) {
    const startX = sourceCenterX + pairOffset;
    const endX = targetCenterX + pairOffset;
    if (targetCenterY >= sourceCenterY) {
      const startY = source.y + source.height;
      const endY = target.y;
      if (Math.abs(startX - endX) < 0.5) {
        return [
          { x: startX, y: startY },
          { x: endX, y: endY },
        ];
      }
      const midY = startY + (endY - startY) / 2;
      return [
        { x: startX, y: startY },
        { x: startX, y: midY },
        { x: endX, y: midY },
        { x: endX, y: endY },
      ];
    }
    const startY = source.y;
    const endY = target.y + target.height;
    if (Math.abs(startX - endX) < 0.5) {
      return [
        { x: startX, y: startY },
        { x: endX, y: endY },
      ];
    }
    const midY = startY + (endY - startY) / 2;
    return [
      { x: startX, y: startY },
      { x: startX, y: midY },
      { x: endX, y: midY },
      { x: endX, y: endY },
    ];
  }

  // Standard: Quelle links → Ziel rechts
  if (horizontalGap >= 8) {
    const startX = source.x + source.width;
    const startY = sourceCenterY + pairOffset;
    const endX = target.x;
    const endY = targetCenterY + pairOffset;

    if (Math.abs(startY - endY) < 0.5) {
      return [
        { x: startX, y: startY },
        { x: endX, y: endY },
      ];
    }

    const fanFraction = fanOutTotal > 1 ? 0.36 + (fanOutIndex / Math.max(1, fanOutTotal - 1)) * 0.28 : 0.5;
    const midX = startX + horizontalGap * fanFraction + pairOffset * 0.6;
    return [
      { x: startX, y: startY },
      { x: midX, y: startY },
      { x: midX, y: endY },
      { x: endX, y: endY },
    ];
  }

  // Rückführung: Quelle rechts → Ziel links
  if (reverseGap >= 8) {
    const startX = source.x;
    const startY = sourceCenterY + pairOffset;
    const endX = target.x + target.width;
    const endY = targetCenterY + pairOffset;
    const midX = endX + reverseGap * 0.5;
    return [
      { x: startX, y: startY },
      { x: midX, y: startY },
      { x: midX, y: endY },
      { x: endX, y: endY },
    ];
  }

  // Fallback bei leicht versetzter Spalte: vertikal aus dem Rand heraus und orthogonal ins Ziel
  const startX = sourceCenterX + pairOffset;
  const startY = targetCenterY >= sourceCenterY ? source.y + source.height : source.y;
  const endX = targetCenterX >= sourceCenterX ? target.x : target.x + target.width;
  const endY = targetCenterY + pairOffset;
  return [
    { x: startX, y: startY },
    { x: startX, y: endY },
    { x: endX, y: endY },
  ];
}

export function buildBeispielSchaltplan(templateId: BeispielVorlageId): SchaltplanGeometrie {
  const template = TEMPLATES_DICT[templateId];
  if (!template) {
    throw new Error(`Schaltplan-Vorschau: Vorlage ${templateId} fehlt in TEMPLATES_DICT`);
  }

  const rawNodes = template.nodes.map((node) => {
    const posX = node.position?.x;
    const posY = node.position?.y;
    if (
      typeof posX !== 'number' ||
      !Number.isFinite(posX) ||
      typeof posY !== 'number' ||
      !Number.isFinite(posY)
    ) {
      throw new Error(`Schaltplan-Vorschau: Knoten ${node.id} in ${templateId} hat ungültige Koordinaten`);
    }
    const label = SCHEMATIC_NODE_LABEL[node.id];
    if (!label) {
      throw new Error(`Schaltplan-Vorschau: Bauteil ${node.id} in ${templateId} hat keine Beschriftung`);
    }
    return {
      id: node.id,
      type: String(node.type ?? 'unknown'),
      label,
      rating: compactNodeRating(node),
      x: roundCoord(posX * SCALE_X),
      y: roundCoord(posY * SCALE_Y),
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    };
  });

  resolveNodeOverlaps(rawNodes);

  const nodeById = new Map<string, SchaltplanKnoten>(rawNodes.map((n) => [n.id, n]));

  // Gruppiere parallele Kanten zwischen demselben Knotenpaar sowie Mehrfach-Ausgänge je Quelle
  const pairGroups = new Map<string, Edge<CableEdgeData>[]>();
  const sourceGroups = new Map<string, Edge<CableEdgeData>[]>();
  for (const edge of template.edges) {
    const pairKey = `${edge.source}::${edge.target}`;
    const pairList = pairGroups.get(pairKey) ?? [];
    pairList.push(edge);
    pairGroups.set(pairKey, pairList);

    const srcList = sourceGroups.get(edge.source) ?? [];
    srcList.push(edge);
    sourceGroups.set(edge.source, srcList);
  }

  const rawEdges = template.edges.map((edge) => {
    const source = nodeById.get(edge.source);
    const target = nodeById.get(edge.target);
    if (!source || !target) {
      throw new Error(`Schaltplan-Vorschau: Kante ${edge.id} in ${templateId} verweist auf fehlenden Knoten`);
    }
    const pairKey = `${edge.source}::${edge.target}`;
    const pairList = pairGroups.get(pairKey) ?? [edge];
    const pairIndex = pairList.indexOf(edge);

    const srcList = sourceGroups.get(edge.source) ?? [edge];
    const fanOutIndex = srcList.indexOf(edge);

    const points = routeOrthogonalEdge(
      source,
      target,
      pairIndex,
      pairList.length,
      fanOutIndex,
      srcList.length
    );
    const domain = classifyEdgeDomain(edge);
    const cs = edge.data?.crossSection;
    const crossSectionLabel = typeof cs === 'number' && Number.isFinite(cs) ? `${formatDe(cs, 1)} mm²` : null;

    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      domain,
      points,
      crossSectionLabel,
    };
  });

  // Normierte Bounding Box über alle Knoten und Leitungs-Stützpunkte
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const block of rawNodes) {
    minX = Math.min(minX, block.x);
    minY = Math.min(minY, block.y);
    maxX = Math.max(maxX, block.x + block.width);
    maxY = Math.max(maxY, block.y + block.height);
  }
  for (const edge of rawEdges) {
    for (const pt of edge.points) {
      minX = Math.min(minX, pt.x);
      minY = Math.min(minY, pt.y);
      maxX = Math.max(maxX, pt.x);
      maxY = Math.max(maxY, pt.y);
    }
  }

  const offsetX = CANVAS_PADDING - minX;
  const offsetY = CANVAS_PADDING - minY;
  const width = Math.ceil(maxX - minX + CANVAS_PADDING * 2);
  const height = Math.ceil(maxY - minY + CANVAS_PADDING * 2);

  const normalizedNodes: SchaltplanKnoten[] = rawNodes.map((node) => ({
    ...node,
    x: roundCoord(node.x + offsetX),
    y: roundCoord(node.y + offsetY),
  }));

  const normalizedEdges: SchaltplanKante[] = rawEdges.map((edge) => {
    const shiftedPoints = edge.points.map((pt) => ({
      x: roundCoord(pt.x + offsetX),
      y: roundCoord(pt.y + offsetY),
    }));
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      domain: edge.domain,
      points: shiftedPoints,
      path: pointsToSvgPath(shiftedPoints),
      crossSectionLabel: edge.crossSectionLabel,
    };
  });

  const activeSet = new Set<SchaltplanDomaine>(normalizedEdges.map((edge) => edge.domain));
  const activeDomains = SCHALTPLAN_DOMAENEN_REIHENFOLGE.filter((domain) => activeSet.has(domain));

  return {
    templateId,
    viewBox: `0 0 ${width} ${height}`,
    width,
    height,
    nodes: normalizedNodes,
    edges: normalizedEdges,
    activeDomains,
  };
}
