import type { Edge, Node } from '@xyflow/react';

import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import { getCableCurrents } from '../../../lib/electricalGraph/currentFlow';
import { solarArrayTopologyOf, type SolarArrayTopology } from '../../../lib/solar';
import { getSystemVoltage } from '../../../lib/vde-standards';
import type { PathResult } from '../../edges/utils/pathfinding';
import { evaluateCableEdge, type EdgeDropPassContext } from '../../edges/utils/voltageDrop';

/**
 * Leitungs-Semantik der Zeichenfläche (analog zu `bauteilAria.ts`).
 *
 * React Flow legt bei `edgesFocusable` einen Fokus-Wrapper `<g class="react-flow__edge">`
 * um jede Kante (`node_modules/@xyflow/react/dist/esm/index.js`):
 *
 * ```
 * role: edge.ariaRole ?? (isFocusable ? 'group' : 'img'),
 * "aria-roledescription": "edge",
 * "aria-label": edge.ariaLabel === null ? undefined : edge.ariaLabel || `Edge from ${edge.source} to ${edge.target}`,
 * "aria-describedby": isFocusable ? `${ARIA_EDGE_DESC_KEY}-${rfId}` : undefined,
 * ...edge.domAttributes,
 * ```
 *
 * Weil `...edge.domAttributes` zuletzt gespreizt wird, überschreibt
 * `domAttributes['aria-roledescription'] = 'Leitung'` den hart codierten
 * englischen Bibliothekswert `"edge"`, und `edge.ariaLabel` ersetzt das
 * englische Standard-Label mit internen IDs. Die inneren Trefferpfade in
 * `CableEdge` und `WaterPipeEdge` tragen damit keinen eigenen Tab-Stopp mehr.
 */

/** Lokalisiert für `aria-roledescription`; ersetzt den Bibliothekswert „edge“. */
export const LEITUNG_ROLLENBESCHREIBUNG = 'Leitung';

export type RouteStatusFlags = Pick<PathResult, 'fallbackHitsObstacles' | 'tightMarginUsed'>;

export type LeitungAriaContext = {
  nodes?: readonly Node[];
  nodeById?: ReadonlyMap<string, Node>;
  edges?: readonly Edge[];
  route?: Pick<PathResult, 'length' | 'fallbackHitsObstacles' | 'tightMarginUsed'>;
  viewMode?: 'electric' | 'water';
  passContext?: EdgeDropPassContext;
};

export type ApplyLeitungAriaOptions = {
  nodes?: readonly Node[];
  edges?: readonly Edge[];
  routes?: ReadonlyMap<string, Pick<PathResult, 'length' | 'fallbackHitsObstacles' | 'tightMarginUsed'>>;
  viewMode?: 'electric' | 'water';
};

/**
 * Einheitliche deutsche Beschreibung von Routing-Hinweisen — geteilt zwischen
 * dem Wrapper-`aria-label` (`leitungAria.ts`) und dem `<title>`-Tooltip in
 * `CableEdge.tsx`, damit beide Formulierungen nie auseinanderlaufen.
 */
export function routeStatusDetailsFor(route?: RouteStatusFlags): string[] {
  const details: string[] = [];
  if (route?.fallbackHitsObstacles) {
    details.push(
      'Abstandshinweis: Leitung liegt zu nah an einem Bauteil (Bauteile mit mehr Abstand platzieren)'
    );
  }
  if (route?.tightMarginUsed) {
    details.push('Engstelle: reduzierte Bauteil-Reserve; verbindlicher Mindestabstand wird separat geprüft');
  }
  return details;
}

function findNode(id: string, context?: LeitungAriaContext): Node | undefined {
  if (context?.nodeById) return context.nodeById.get(id);
  return context?.nodes?.find((node) => node.id === id);
}

function resolveWaterPipeKind(
  data: Record<string, unknown>,
  sourceNode: Node | undefined
): 'fresh' | 'hot' | 'gray' {
  if (data.pipeType === 'gray') return 'gray';
  if (data.pipeType === 'hot') return 'hot';
  if (data.pipeType === 'fresh') return 'fresh';
  if (sourceNode?.type === 'sink' || sourceNode?.type === 'shower' || sourceNode?.type === 'grayWaterTank') {
    return 'gray';
  }
  if (sourceNode?.type === 'boiler' || sourceNode?.type === 'mixingValve') {
    return 'hot';
  }
  return 'fresh';
}

function waterPipeName(edge: Edge, context?: LeitungAriaContext): string {
  const data = (edge.data ?? {}) as Record<string, unknown>;
  const sourceNode = findNode(edge.source, context);
  const kind = resolveWaterPipeKind(data, sourceNode);
  const baseName =
    kind === 'gray' ? 'Abwasser-Rohr' : kind === 'hot' ? 'Warmwasser-Rohr' : 'Frischwasser-Rohr';
  const diameter =
    typeof data.innerDiameterMm === 'number' &&
    Number.isFinite(data.innerDiameterMm) &&
    data.innerDiameterMm > 0
      ? `${data.innerDiameterMm} mm`
      : null;
  const length =
    typeof data.length === 'number' && Number.isFinite(data.length) && data.length > 0
      ? `${data.length.toFixed(1).replace('.', ',')} Meter`
      : null;
  const parts = [baseName, diameter, length].filter(Boolean);
  const label = parts.join(', ');
  return edge.selected ? `${label} — ausgewählt` : label;
}

function cableName(edge: Edge, context?: LeitungAriaContext): string {
  const data = (edge.data ?? {}) as Partial<CableEdgeData>;
  const sourceNode = findNode(edge.source, context);
  const targetNode = findNode(edge.target, context);
  const passContext = context?.passContext;
  const currentExplanation = passContext?.cableCurrents?.byEdgeId.get(edge.id);
  const operatingCurrent = passContext?.cableCurrents
    ? (currentExplanation?.operatingCurrent ?? 0)
    : undefined;

  const evaluation = evaluateCableEdge({
    edge: edge as Edge<CableEdgeData>,
    sourceNode,
    targetNode,
    nodes: context?.nodes,
    edges: context?.edges,
    routeLengthPx: context?.route?.length,
    operatingCurrent,
    currentExplanation,
    dcSystemVoltage: passContext?.dcSystemVoltage,
    solarTopology: passContext?.solarTopology,
    getSolarTopology: passContext?.getSolarTopology,
    fallbackLengthMeters: 1,
  });

  const { edgeDomain, length, lengthIsEstimated, crossSection } = evaluation;

  const domainLabel =
    edgeDomain === 'AC_230V'
      ? '230 Volt Wechselstromleitung'
      : edgeDomain === 'Solar'
        ? 'Solarleitung'
        : 'Gleichstromleitung';

  const lengthIsAssumption = data.lengthIsAssumption === true;

  const lengthNote = lengthIsAssumption
    ? ' (Planungsannahme aus der Vorlage)'
    : lengthIsEstimated
      ? ' (geschätzt aus Verlegeweg)'
      : '';
  const routeStatusDetails = routeStatusDetailsFor(context?.route);
  const routeStatusSuffix = routeStatusDetails.length > 0 ? `, ${routeStatusDetails.join('; ')}` : '';

  const baseLabel = `${domainLabel}, ${String(crossSection).replace('.', ',')} Quadratmillimeter, ${length
    .toFixed(1)
    .replace('.', ',')} Meter${lengthNote}${routeStatusSuffix}`;

  return edge.selected ? `${baseLabel} — ausgewählt` : baseLabel;
}

/**
 * Deutscher Accessible Name einer Leitung (Elektrik-Kabel oder Wasserrohr)
 * inklusive Fachwerte, Routing-Hinweisen und Auswahlzustand.
 */
export function leitungName(edge: Edge, context?: LeitungAriaContext): string {
  if (edge.type === 'waterPipe' || context?.viewMode === 'water') {
    return waterPipeName(edge, context);
  }
  return cableName(edge, context);
}

/**
 * Setzt deutschen Accessible Name und deutsche Rollenbeschreibung am
 * Kantenobjekt für React Flows äußeren `<g>`-Wrapper.
 *
 * Identitätsvertrag wie bei `withBauteilAria`: unveränderte Kanten werden als
 * **dasselbe Objekt** zurückgegeben, damit React Flow unnötige Updates meidet.
 */
export function withLeitungAria<T extends Edge>(edge: T, context?: LeitungAriaContext): T {
  const name = leitungName(edge, context);
  const beschriftet = edge.ariaLabel === name;
  const rollenklar = edge.domAttributes?.['aria-roledescription'] === LEITUNG_ROLLENBESCHREIBUNG;
  if (beschriftet && rollenklar) return edge;

  return {
    ...edge,
    ariaLabel: name,
    domAttributes: {
      ...edge.domAttributes,
      'aria-roledescription': LEITUNG_ROLLENBESCHREIBUNG,
    },
  };
}

/**
 * Beschriftet alle Kanten eines Durchlaufs mit deutschen Accessible Names und
 * teilt dabei genau eine `nodeById`-Map sowie im Elektrik-Modus genau einen
 * `EdgeDropPassContext` (`getCableCurrents`, `getSystemVoltage`, lazy
 * `solarArrayTopologyOf`) über alle Kanten.
 */
export function applyLeitungAria<T extends Edge>(edges: T[], options?: ApplyLeitungAriaOptions): T[] {
  if (edges.length === 0) return edges;

  const viewMode = options?.viewMode;
  const modelNodes = options?.nodes;
  const modelEdges = options?.edges ?? edges;
  const nodeById = modelNodes ? new Map(modelNodes.map((node) => [node.id, node])) : undefined;

  let passContext: EdgeDropPassContext | undefined;
  const hasElectricEdge = viewMode !== 'water' && edges.some((edge) => edge.type !== 'waterPipe');
  if (hasElectricEdge) {
    const dcSystemVoltage = getSystemVoltage((modelNodes ?? []) as Node[]);
    const cableCurrents =
      modelNodes && modelEdges
        ? getCableCurrents(modelNodes as Node[], modelEdges as Edge<CableEdgeData>[])
        : undefined;
    let cachedSolarTopology: SolarArrayTopology | undefined;
    passContext = {
      cableCurrents,
      dcSystemVoltage,
      getSolarTopology:
        modelNodes && modelEdges
          ? () => {
              if (cachedSolarTopology === undefined) {
                cachedSolarTopology = solarArrayTopologyOf(modelNodes as Node[], modelEdges as Edge[]);
              }
              return cachedSolarTopology;
            }
          : undefined,
    };
  }

  return edges.map((edge) =>
    withLeitungAria(edge, {
      nodes: modelNodes,
      nodeById,
      edges: modelEdges,
      route: options?.routes?.get(edge.id),
      viewMode,
      passContext,
    })
  );
}
