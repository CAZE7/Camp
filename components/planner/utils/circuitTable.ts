import type { Edge, Node } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import {
  createShoreOnlyAcContext,
  isShoreOnlyConsumer230v,
  resolveConsumer230vEfficiency,
  type ShoreOnlyAcContext,
} from '../../../lib/domain/converterEfficiency';
import { resolveFusedBusbarPlusSlotForEdge } from '../../../lib/domain/fusedBusbar';
import { getCableCurrents } from '../../../lib/electricalGraph/currentFlow';
import { getEdgeDomain } from '../../../lib/electrical';
import { isHeaterConsumer } from '../../../lib/energyBalance';
import { getSystemVoltage } from '../../../lib/vde-standards';
import type { PlannerError } from '../../../lib/planner/plannerError';
import { nodeLabelOf } from '../../../lib/safeText';
import { compareIds } from '../../../lib/sortOrder';
import { designatorMapFor, resolvedDesignator } from '../../nodes/designators';
import { traceCircuit } from './circuitTrace';
import { normalizeDisplayVoltage } from './systemVoltageLabel';

export type CircuitValidationStatus = 'ok' | 'warning' | 'error';

export interface CircuitTableRow {
  id: string;
  consumerNodeId: string;
  consumerLabel: string;
  designator: string;
  domain: 'DC_12V' | 'AC_230V' | 'Solar';
  fuseSizeA: number | null;
  fuseType: string | null;
  fuseLabel: string;
  fuseNodeId: string | null;
  primaryEdgeId: string | null;
  circuitNodeIds: readonly string[];
  circuitEdgeIds: readonly string[];
  crossSectionMm2: number | null;
  lengthM: number | null;
  conductorCount: number;
  currentA: number | null;
  watts: number;
  hoursPerDay: number;
  dailyAh: number;
  status: CircuitValidationStatus;
  statusMessage: string;
}

export interface CircuitTableTotals {
  circuitCount: number;
  totalLengthM: number;
  totalDailyAh: number;
  totalWatts: number;
  errorCount: number;
  warningCount: number;
  okCount: number;
}

export interface CircuitTableData {
  rows: readonly CircuitTableRow[];
  totals: CircuitTableTotals;
  systemVoltageV: number;
}

const FUSE_TYPE_LABELS: Record<string, string> = {
  ato: 'ATO',
  mini: 'Mini',
  midi: 'MIDI',
  mega: 'MEGA',
  anl: 'ANL',
  mrbf: 'MRBF',
  classT: 'Class T',
  'ul248-classT': 'Class T',
  mcb: 'LS',
  rcbo: 'FI/LS',
};

function formatFuseLabel(fuseSizeA: number | null, fuseType: string | null, acKind?: string | null): string {
  if (fuseSizeA === null || !(fuseSizeA > 0)) return '—';
  const typeKey = acKind ?? fuseType;
  const suffix = typeKey ? (FUSE_TYPE_LABELS[typeKey] ?? typeKey.toUpperCase()) : '';
  return suffix ? `${fuseSizeA} A ${suffix}` : `${fuseSizeA} A`;
}

interface ResolvedCircuitProtection {
  nodeId: string;
  rating: number | null;
  fuseType: string | null;
}

/**
 * Wählt im getracten Stromkreis die Sicherungsquelle (Sicherungsknoten oder
 * abgesicherter `fusedBusbar`-Slot) mit dem kürzesten Graph-Hop-Abstand zum
 * Verbraucher (BFS, deterministischer Tie-Breaker über ID).
 */
function findClosestCircuitProtection(
  startNodeId: string,
  circuitNodeIds: readonly string[],
  circuitEdgeIds: readonly string[],
  edges: readonly Edge<CableEdgeData>[],
  nodeById: ReadonlyMap<string, Node>
): ResolvedCircuitProtection | undefined {
  const circuitEdgeSet = new Set(circuitEdgeIds);
  const adjacency = new Map<string, Array<{ neighborId: string; edge: Edge<CableEdgeData> }>>();
  for (const edge of edges) {
    if (!circuitEdgeSet.has(edge.id)) continue;
    const fromTarget = adjacency.get(edge.target) ?? [];
    fromTarget.push({ neighborId: edge.source, edge });
    adjacency.set(edge.target, fromTarget);
    const fromSource = adjacency.get(edge.source) ?? [];
    fromSource.push({ neighborId: edge.target, edge });
    adjacency.set(edge.source, fromSource);
  }
  for (const links of adjacency.values()) {
    links.sort((a, b) => compareIds(a.neighborId, b.neighborId) || compareIds(a.edge.id, b.edge.id));
  }

  const visited = new Set<string>([startNodeId]);
  let frontier: string[] = [startNodeId];
  while (frontier.length > 0) {
    const nextFrontier: string[] = [];
    const foundProtections: ResolvedCircuitProtection[] = [];
    for (const current of frontier) {
      for (const { neighborId, edge } of adjacency.get(current) ?? []) {
        const node = nodeById.get(neighborId);
        const resolvedSlot = resolveFusedBusbarPlusSlotForEdge(
          edge,
          nodeById.get(edge.source),
          nodeById.get(edge.target)
        );
        if (resolvedSlot && resolvedSlot.node.id === neighborId) {
          foundProtections.push({
            nodeId: resolvedSlot.node.id,
            rating: resolvedSlot.slot.rating,
            fuseType: resolvedSlot.slot.fuseType,
          });
        }
        if (visited.has(neighborId)) continue;
        visited.add(neighborId);
        if (node?.type === 'fuse') {
          const rawRating = (node.data as { rating?: unknown } | undefined)?.rating;
          const rating = typeof rawRating === 'number' && Number.isFinite(rawRating) ? rawRating : null;
          const rawFuseType = (node.data as { fuseType?: unknown } | undefined)?.fuseType;
          const fuseType = typeof rawFuseType === 'string' ? rawFuseType : null;
          foundProtections.push({ nodeId: node.id, rating, fuseType });
        }
        nextFrontier.push(neighborId);
      }
    }
    if (foundProtections.length > 0) {
      foundProtections.sort((a, b) => compareIds(a.nodeId, b.nodeId));
      return foundProtections[0];
    }
    frontier = nextFrontier;
  }

  const fallbackFuse = circuitNodeIds.map((id) => nodeById.get(id)).find((node) => node?.type === 'fuse');
  if (!fallbackFuse) return undefined;
  const rawRating = (fallbackFuse.data as { rating?: unknown } | undefined)?.rating;
  const rawFuseType = (fallbackFuse.data as { fuseType?: unknown } | undefined)?.fuseType;
  return {
    nodeId: fallbackFuse.id,
    rating: typeof rawRating === 'number' && Number.isFinite(rawRating) ? rawRating : null,
    fuseType: typeof rawFuseType === 'string' ? rawFuseType : null,
  };
}

function computeDailyAh(
  node: Node,
  nodes: readonly Node[],
  edges: readonly Edge[],
  sysVoltage: number,
  season: 'summer' | 'winter',
  shoreAcContext: ShoreOnlyAcContext
): { watts: number; hoursPerDay: number; dailyAh: number } {
  const data = node.data as { watts?: unknown; hours?: unknown } | undefined;
  const watts = Math.max(0, Number(data?.watts) || 0);
  const hoursPerDay = Math.max(0, Number(data?.hours) || 0);
  if (watts <= 0 || hoursPerDay <= 0 || sysVoltage <= 0) {
    return { watts, hoursPerDay, dailyAh: 0 };
  }
  if (node.type === 'consumer230v') {
    if (isShoreOnlyConsumer230v(node.id, nodes, edges, shoreAcContext)) {
      return { watts, hoursPerDay, dailyAh: 0 };
    }
    const inverterEff = resolveConsumer230vEfficiency(node, nodes, edges).fraction;
    const ah = ((watts / sysVoltage) * hoursPerDay) / inverterEff;
    return { watts, hoursPerDay, dailyAh: Math.round(ah * 100) / 100 };
  }
  let ah = (watts / sysVoltage) * hoursPerDay;
  if (isHeaterConsumer(node) && season === 'winter') {
    ah *= 2;
  }
  return { watts, hoursPerDay, dailyAh: Math.round(ah * 100) / 100 };
}

function resolveCircuitStatus(
  nodeIds: readonly string[],
  edgeIds: readonly string[],
  plannerErrors: readonly PlannerError[],
  hasFeedEdge: boolean,
  fuseSizeA: number | null,
  domain: 'DC_12V' | 'AC_230V' | 'Solar'
): { status: CircuitValidationStatus; statusMessage: string } {
  const nodeSet = new Set(nodeIds);
  const edgeSet = new Set(edgeIds);
  const matching = plannerErrors.filter(
    (err) =>
      err.severity !== 'info' &&
      (err.nodeIds.some((id) => nodeSet.has(id)) || err.edgeIds.some((id) => edgeSet.has(id)))
  );

  const critical = matching.find((err) => err.severity === 'critical');
  if (critical) {
    return { status: 'error', statusMessage: critical.message };
  }
  const warning = matching.find((err) => err.severity === 'warning');
  if (warning) {
    return { status: 'warning', statusMessage: warning.message };
  }
  if (!hasFeedEdge) {
    return { status: 'warning', statusMessage: 'Nicht angeschlossen' };
  }
  if ((domain === 'DC_12V' || domain === 'AC_230V') && (fuseSizeA === null || fuseSizeA <= 0)) {
    return { status: 'warning', statusMessage: 'Keine Sicherung eingetragen' };
  }
  return { status: 'ok', statusMessage: 'OK' };
}

/**
 * Leitet die synchronisierte Stromkreistabelle als reine Lese-Projektion aus
 * den kanonischen `nodes` und `edges` mittels `traceCircuit` und
 * `getCableCurrents` ab.
 */
export function deriveCircuitTable(
  nodes: readonly Node[],
  edges: readonly Edge<CableEdgeData>[],
  options?: {
    season?: 'summer' | 'winter';
    plannerErrors?: readonly PlannerError[];
  }
): CircuitTableData {
  const season = options?.season ?? 'summer';
  const plannerErrors = options?.plannerErrors ?? [];
  const sysVoltage = getSystemVoltage(nodes as Node[]);
  const currentModel = getCableCurrents(nodes, edges);
  const shoreAcContext = createShoreOnlyAcContext(nodes, edges);
  const nodeById = new Map<string, Node>(nodes.map((node) => [node.id, node]));
  const designators = designatorMapFor(nodes.map((node) => ({ id: node.id, type: node.type ?? null })));

  const consumerNodes = nodes
    .filter((node) => node.type === 'consumer' || node.type === 'consumer230v')
    .sort((a, b) => compareIds(a.id, b.id));

  const rows: CircuitTableRow[] = [];

  for (const consumer of consumerNodes) {
    const trace = traceCircuit(nodes as Node[], edges as Edge[], { nodeId: consumer.id });
    const refEdge = trace?.referenceEdge as Edge<CableEdgeData> | undefined;
    const circuitNodeIds = trace ? Array.from(trace.nodeIds).sort(compareIds) : [consumer.id];
    const circuitEdgeIds = trace ? Array.from(trace.edgeIds).sort(compareIds) : [];

    const sourceType = refEdge ? nodeById.get(refEdge.source)?.type : undefined;
    const targetType = refEdge ? nodeById.get(refEdge.target)?.type : consumer.type;
    const domain: 'DC_12V' | 'AC_230V' | 'Solar' =
      consumer.type === 'consumer230v'
        ? 'AC_230V'
        : (refEdge?.data?.edgeDomain ??
          getEdgeDomain(sourceType, targetType, refEdge?.sourceHandle, refEdge?.targetHandle));

    // Sicherungsdaten aus fusedBusbar-Slot (Single Source of Truth), primärer Zuleitung oder vorgelagertem Sicherungskasten.
    const refSlot = refEdge
      ? resolveFusedBusbarPlusSlotForEdge(refEdge, nodeById.get(refEdge.source), nodeById.get(refEdge.target))
      : null;
    const refFuse =
      refSlot?.slot.rating ??
      (typeof refEdge?.data?.fuseSize === 'number' &&
      Number.isFinite(refEdge.data.fuseSize) &&
      refEdge.data.fuseSize > 0
        ? refEdge.data.fuseSize
        : null);
    const protection = findClosestCircuitProtection(
      consumer.id,
      circuitNodeIds,
      circuitEdgeIds,
      edges,
      nodeById
    );
    const fuseSizeA = refFuse ?? protection?.rating ?? null;
    const fuseType =
      (refSlot
        ? refSlot.slot.fuseType
        : typeof refEdge?.data?.fuseType === 'string'
          ? refEdge.data.fuseType
          : null) ??
      protection?.fuseType ??
      null;
    const acKind = refEdge?.data?.acProtection?.kind ?? null;

    // Adernzahl: AC = 3 (L/N/PE), DC = 2 (+/−) sobald Hin- und Rückleiter oder DC-Kreis.
    const incidentConsumerEdges = edges.filter(
      (edge) => edge.target === consumer.id || edge.source === consumer.id
    );
    const conductorCount = domain === 'AC_230V' ? 3 : Math.max(2, incidentConsumerEdges.length);

    const crossSectionMm2 =
      typeof refEdge?.data?.crossSection === 'number' && Number.isFinite(refEdge.data.crossSection)
        ? refEdge.data.crossSection
        : null;
    const lengthM =
      typeof refEdge?.data?.length === 'number' && Number.isFinite(refEdge.data.length)
        ? refEdge.data.length
        : null;

    const currentA = refEdge ? (currentModel.byEdgeId.get(refEdge.id)?.operatingCurrent ?? null) : null;

    const { watts, hoursPerDay, dailyAh } = computeDailyAh(
      consumer,
      nodes as Node[],
      edges as Edge[],
      sysVoltage,
      season,
      shoreAcContext
    );

    // Status anhand der direkten Kanten + Verbraucher-Knoten (nicht des gesamten
    // Upstream-Hauptstrangs, damit ein Batterie-Hinweis nicht alle Kreise rot färbt).
    const directEdgeIds = incidentConsumerEdges.map((edge) => edge.id);
    const { status, statusMessage } = resolveCircuitStatus(
      [consumer.id],
      directEdgeIds.length > 0 ? directEdgeIds : refEdge ? [refEdge.id] : [],
      plannerErrors,
      Boolean(refEdge),
      fuseSizeA,
      domain
    );

    rows.push({
      id: consumer.id,
      consumerNodeId: consumer.id,
      consumerLabel: nodeLabelOf(consumer, 'Verbraucher'),
      designator:
        resolvedDesignator(designators, consumer.id, consumer.data as { designator?: unknown } | undefined) ??
        '',
      domain,
      fuseSizeA,
      fuseType,
      fuseLabel: formatFuseLabel(fuseSizeA, fuseType, acKind),
      fuseNodeId: protection?.nodeId ?? null,
      primaryEdgeId: refEdge?.id ?? null,
      circuitNodeIds,
      circuitEdgeIds,
      crossSectionMm2,
      lengthM,
      conductorCount,
      currentA,
      watts,
      hoursPerDay,
      dailyAh,
      status,
      statusMessage,
    });
  }

  let totalLengthM = 0;
  let totalDailyAh = 0;
  let totalWatts = 0;
  let errorCount = 0;
  let warningCount = 0;
  let okCount = 0;

  for (const row of rows) {
    if (row.lengthM !== null) totalLengthM += row.lengthM;
    totalDailyAh += row.dailyAh;
    totalWatts += row.watts;
    if (row.status === 'error') errorCount += 1;
    else if (row.status === 'warning') warningCount += 1;
    else okCount += 1;
  }

  return {
    rows,
    totals: {
      circuitCount: rows.length,
      totalLengthM: Math.round(totalLengthM * 100) / 100,
      totalDailyAh: Math.round(totalDailyAh * 100) / 100,
      totalWatts: Math.round(totalWatts * 100) / 100,
      errorCount,
      warningCount,
      okCount,
    },
    systemVoltageV: sysVoltage,
  };
}

type CircuitTableCacheEntry = {
  electricalRevision: number;
  season: 'summer' | 'winter';
  plannerErrors: readonly PlannerError[];
  result: CircuitTableData;
};

let circuitTableCache: CircuitTableCacheEntry | null = null;
let circuitTableComputeCount = 0;

/**
 * Memoisierte Stromkreistabelle, gekeyt auf `electricalRevision`, `season` und
 * `plannerErrors`. Reine Positions-Drags ändern `electricalRevision` nicht und
 * lösen daher keine Neuberechnung aus.
 */
export function getMemoizedCircuitTable(
  nodes: readonly Node[],
  edges: readonly Edge<CableEdgeData>[],
  electricalRevision: number,
  season: 'summer' | 'winter',
  plannerErrors: readonly PlannerError[]
): CircuitTableData {
  if (
    circuitTableCache &&
    circuitTableCache.electricalRevision === electricalRevision &&
    circuitTableCache.season === season &&
    circuitTableCache.plannerErrors === plannerErrors
  ) {
    return circuitTableCache.result;
  }
  circuitTableComputeCount += 1;
  const result = deriveCircuitTable(nodes, edges, { season, plannerErrors });
  circuitTableCache = { electricalRevision, season, plannerErrors, result };
  return result;
}

export function resetCircuitTableCache(): void {
  circuitTableCache = null;
  circuitTableComputeCount = 0;
}

export function getCircuitTableComputeCount(): number {
  return circuitTableComputeCount;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, \t, \r at start).
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n;]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function formatDeNumber(value: number | null, decimals = 1): string {
  if (value === null || !Number.isFinite(value)) return '';
  return Number.isInteger(value) ? String(value) : value.toFixed(decimals).replace('.', ',');
}

/**
 * Erzeugt eine gültige UTF-8-CSV-Datei (mit BOM für Excel-Kompatibilität)
 * inklusive aller sichtbaren Stromkreiszeilen und Summenfuß.
 */
export function buildCircuitTableCsv(
  rows: readonly CircuitTableRow[],
  totals: CircuitTableTotals,
  systemVoltageV = 12
): string {
  const dcDomainLabel = `${normalizeDisplayVoltage(systemVoltageV)} V DC`;
  const header = [
    'Kennung',
    'Verbraucher',
    'Domäne',
    'Sicherung',
    'Querschnitt (mm²)',
    'Länge (m)',
    'Adern',
    'Strom (A)',
    'Tagesbedarf (Ah/Tag)',
    'Status',
  ];

  const lines: string[] = [header.map(escapeCsvCell).join(';')];

  for (const row of rows) {
    lines.push(
      [
        row.designator,
        row.consumerLabel,
        row.domain === 'AC_230V' ? '230 V AC' : row.domain === 'Solar' ? 'Solar' : dcDomainLabel,
        row.fuseLabel,
        formatDeNumber(row.crossSectionMm2, 1),
        formatDeNumber(row.lengthM, 1),
        row.conductorCount,
        formatDeNumber(row.currentA, 1),
        formatDeNumber(row.dailyAh, 1),
        row.status === 'ok' ? 'OK' : row.statusMessage,
      ]
        .map(escapeCsvCell)
        .join(';')
    );
  }

  lines.push(
    [
      'Summe',
      `${totals.circuitCount} Stromkreise`,
      '',
      '',
      '',
      formatDeNumber(totals.totalLengthM, 1),
      '',
      '',
      formatDeNumber(totals.totalDailyAh, 1),
      `${totals.okCount} OK / ${totals.warningCount} Warnungen / ${totals.errorCount} Fehler`,
    ]
      .map(escapeCsvCell)
      .join(';')
  );

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
