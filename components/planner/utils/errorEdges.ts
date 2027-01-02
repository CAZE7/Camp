import type { Node, Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../edges/CableEdge';
import { edgeDropInputs, hasVoltageDropError, type EdgeDropPassContext } from '../../edges/utils/voltageDrop';
import { getCableCurrents } from '../../../lib/electricalGraph/currentFlow';
import type { VoltageDropDomain } from '../../../lib/autoWire/sizing';
import { solarArrayTopologyOf, type SolarArrayTopology } from '../../../lib/solar';
import { getSystemVoltage } from '../../../lib/vde-standards';

/**
 * Fehler-Kanten (Spannungsfall über Planungslimit: 3 % DC / 2 % AC) erhalten
 * einen hohen zIndex, damit sie über den Nodes gerendert werden und sofort
 * auffallen. React Flow gruppiert Kanten nach zIndex in eigenen Layern. Ohne
 * gespeicherte Kabellänge bekommt dieselbe geroutete Weglänge Vorrang wie in
 * `CableEdge`; nur bis zur ersten verfügbaren Route bleibt die
 * Endpunktdistanz der Fallback.
 */
export const ERROR_EDGE_Z_INDEX = 1000;

/**
 * Prüft, ob eine elektrische Kante weder eine explizite Kabellänge noch eine
 * geroutete Weglänge besitzt und deshalb auf die Live-Endpunktdistanz der
 * Knoten zurückfällt (identisch zu `resolveCableLength`).
 */
export function edgeUsesEndpointDistanceFallback(
  edge: Pick<Edge<CableEdgeData>, 'id' | 'type' | 'data'>,
  cableRoutes: ReadonlyMap<string, { length?: number }>
): boolean {
  if (edge.type === 'waterPipe') return false;
  const rawLength = edge.data?.length;
  if (typeof rawLength === 'number' && Number.isFinite(rawLength) && rawLength >= 0) {
    return false;
  }
  const routeLengthPx = cableRoutes.get(edge.id)?.length;
  if (typeof routeLengthPx === 'number' && Number.isFinite(routeLengthPx) && routeLengthPx >= 0) {
    return false;
  }
  return true;
}

export function markErrorEdgesZIndex(
  edges: Edge<CableEdgeData>[],
  nodes: Node[],
  cumulativeDropVolts: (sourceId: string, domain?: VoltageDropDomain) => number,
  routeLengthPx: (edgeId: string) => number | undefined = () => undefined,
  modelEdges: Edge<CableEdgeData>[] = edges,
  modelNodes: Node[] = nodes
): Edge<CableEdgeData>[] {
  const hasElectricEdge = edges.some((edge) => edge.type !== 'waterPipe');
  if (!hasElectricEdge) return edges;

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const modelNodeMap = modelNodes === nodes ? nodeMap : new Map(modelNodes.map((n) => [n.id, n]));
  const dcSystemVoltage = getSystemVoltage(modelNodes);
  const cableCurrents = getCableCurrents(modelNodes, modelEdges);
  let cachedSolarTopology: SolarArrayTopology | undefined;
  const passContext: EdgeDropPassContext = {
    cableCurrents,
    dcSystemVoltage,
    getSolarTopology: () => {
      if (cachedSolarTopology === undefined) {
        cachedSolarTopology = solarArrayTopologyOf(modelNodes, modelEdges);
      }
      return cachedSolarTopology;
    },
  };

  return edges.map((edge) => {
    if (edge.type === 'waterPipe') return edge;
    const edgeVoltage = cableCurrents.byEdgeId.get(edge.id)?.voltage;
    const edgeContext =
      typeof edgeVoltage === 'number' &&
      Number.isFinite(edgeVoltage) &&
      edgeVoltage > 0 &&
      edgeVoltage !== dcSystemVoltage
        ? { ...passContext, dcSystemVoltage: edgeVoltage }
        : passContext;
    const inputs = edgeDropInputs(
      edge,
      nodeMap.get(edge.source) ?? modelNodeMap.get(edge.source),
      nodeMap.get(edge.target) ?? modelNodeMap.get(edge.target),
      modelNodes,
      modelEdges,
      routeLengthPx(edge.id),
      edgeContext
    );
    const dropDomain: VoltageDropDomain = inputs.isAC ? 'AC_230V' : 'DC_12V';
    const { hasDropError } = hasVoltageDropError({
      ...inputs,
      cumulativeDropVolts: cumulativeDropVolts(edge.source, dropDomain),
    });
    return hasDropError ? { ...edge, zIndex: ERROR_EDGE_Z_INDEX } : edge;
  });
}
