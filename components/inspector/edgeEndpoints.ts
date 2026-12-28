import type { Edge } from '@xyflow/react';
import { evaluateConnection } from '../../lib/connectionRules';
import { handleDomain, type HandleType } from '../../lib/domain/handleDomains';
import { isPresentationOnlyNode } from '../edges/utils/routableNodes';
import type { PlannerFlowNode } from '../nodes/types';
import { getComponentSpec } from '../registry';

export interface EndpointOption {
  /** Eindeutiger Select-Wert (`nodeId + SEPARATOR + handleId`). */
  value: string;
  nodeId: string;
  handleId: string | null;
  label: string;
}

const ENDPOINT_VALUE_SEPARATOR = '\u001f';

export function encodeEndpointValue(nodeId: string, handleId: string | null | undefined): string {
  return `${nodeId}${ENDPOINT_VALUE_SEPARATOR}${handleId ?? ''}`;
}

export function decodeEndpointValue(value: string): { nodeId: string; handleId: string | null } | null {
  const separatorIndex = value.indexOf(ENDPOINT_VALUE_SEPARATOR);
  if (separatorIndex <= 0) return null;
  const nodeId = value.slice(0, separatorIndex);
  const rawHandle = value.slice(separatorIndex + 1);
  return { nodeId, handleId: rawHandle === '' ? null : rawHandle };
}

function formatHandleLabel(
  nodeType: string | undefined,
  handleId: string | null | undefined,
  handleType: HandleType
): string {
  const id = handleId ?? '';
  if (nodeType === 'transferSwitch') {
    if (id === 'ac_shore_in') return 'Landstrom 230 V';
    if (id === 'ac_inv_in') return 'Wechselrichter 230 V';
    if (id === 'ac_out') return '230 V Ausgang';
  }
  const domain = handleDomain(nodeType, id, handleType);
  if (domain === 'AC_230V') {
    if (nodeType === 'inverter' && id === 'ac_in' && handleType === 'target') return '230 V Landstrom';
    return '230 V';
  }
  if (domain === 'Solar') {
    return id.includes('minus') ? 'PV− (Solar)' : 'PV+ (Solar)';
  }
  if (nodeType === 'ground') return 'GND Masse';
  if (id === 'plus') return 'Plus (+)';
  if (id === 'minus') return 'Minus (−)';
  if (id === 'in') return 'Eingang';
  if (id === 'out') return 'Ausgang';
  return id || (handleType === 'source' ? 'Ausgang' : 'Eingang');
}

function formatNodeLabel(node: PlannerFlowNode): string {
  const rawLabel = typeof node.data?.label === 'string' ? node.data.label.trim() : '';
  if (rawLabel) return rawLabel;
  const spec = node.type ? getComponentSpec(node.type) : undefined;
  return spec?.label ?? node.id;
}

/**
 * Listet alle gültigen, mit dem jeweils anderen Kantenende kompatiblen
 * Anschlüsse für eine elektrische Leitung (inkl. des aktuellen Anschlusses).
 */
export function listCompatibleEndpoints(
  edge: Pick<Edge, 'id' | 'source' | 'target' | 'sourceHandle' | 'targetHandle'>,
  end: HandleType,
  nodes: readonly PlannerFlowNode[],
  edges: readonly Edge[]
): EndpointOption[] {
  const nodesMap = new Map<string, PlannerFlowNode>();
  for (const node of nodes) {
    if (!isPresentationOnlyNode(node)) {
      nodesMap.set(node.id, node);
    }
  }

  const currentNodeId = end === 'source' ? edge.source : edge.target;
  const currentHandleId = (end === 'source' ? edge.sourceHandle : edge.targetHandle) ?? null;
  const currentValue = encodeEndpointValue(currentNodeId, currentHandleId);

  const options: EndpointOption[] = [];
  let hasCurrent = false;

  for (const node of nodes) {
    if (isPresentationOnlyNode(node) || !node.type) continue;
    const spec = getComponentSpec(node.type);
    if (!spec || spec.mode !== 'electric') continue;

    for (const handle of spec.handles) {
      if (handle.type !== end) continue;
      const candidateValue = encodeEndpointValue(node.id, handle.id);
      const isCurrent = candidateValue === currentValue;
      const candidateConnection =
        end === 'source'
          ? {
              source: node.id,
              sourceHandle: handle.id,
              target: edge.target,
              targetHandle: edge.targetHandle ?? null,
            }
          : {
              source: edge.source,
              sourceHandle: edge.sourceHandle ?? null,
              target: node.id,
              targetHandle: handle.id,
            };

      if (!isCurrent) {
        const evaluation = evaluateConnection({
          connection: candidateConnection,
          getNode: (id) => nodesMap.get(id),
          viewMode: 'electric',
          activeEdges: edges as (Pick<Edge, 'source' | 'target' | 'sourceHandle' | 'targetHandle'> & {
            id?: string;
          })[],
          ignoreEdgeId: edge.id,
        });
        if (!evaluation.allowed) continue;
      } else {
        hasCurrent = true;
      }

      options.push({
        value: candidateValue,
        nodeId: node.id,
        handleId: handle.id,
        label: `${formatNodeLabel(node)} — ${formatHandleLabel(node.type, handle.id, end)}`,
      });
    }
  }

  if (!hasCurrent && currentNodeId) {
    const currentNode = nodesMap.get(currentNodeId);
    const nodeLabel = currentNode ? formatNodeLabel(currentNode) : currentNodeId;
    options.unshift({
      value: currentValue,
      nodeId: currentNodeId,
      handleId: currentHandleId,
      label: `${nodeLabel} — ${formatHandleLabel(currentNode?.type, currentHandleId, end)}`,
    });
  }

  return options;
}
