'use client';
import React, { useContext, useEffect, useMemo, useRef } from 'react';
import { Position, useEdges, useNodes, useUpdateNodeInternals, type Node } from '@xyflow/react';
import { type InverterNodeData, type PlannerFlowNode, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { InlineNodeInput } from './InlineNodeInput';
import { type CommonNodeData } from './types';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { formatNumberDe } from './formatNumber';
import { resolveConverterEfficiency } from '../../lib/domain/converterEfficiency';
import { resolveInspectorNodeDcDisplayVoltage, useDcIslandVoltage } from '../inspector/useDcIslandVoltage';
import { getDisplaySystemVoltage } from '../planner/utils/systemVoltageLabel';
import { ElectricTerminal } from './ElectricTerminal';

function positiveFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

const InverterNode = function ({ id, data, isConnectable, selected }: PlannerNodeProps<InverterNodeData>) {
  const { editingField, tempValue, setTempValue, handleBlur, handleKeyDown, getEditableFieldProps } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);

  // v12: `useNodes` ist über den NODE-Typ generisch, nicht über die Datenform.
  const nodes = useNodes<Node<CommonNodeData>>();
  const edges = useEdges();
  const updateNodeInternals = useUpdateNodeInternals();
  const dcIslandModel = useDcIslandVoltage(nodes as readonly PlannerFlowNode[], edges);
  const configuredDcVoltage =
    positiveFiniteNumber(data.nominalVoltage) ?? positiveFiniteNumber(data.systemVoltageV);
  const dcInputVoltage = useMemo(() => {
    if (configuredDcVoltage !== null) return configuredDcVoltage;
    const islandDisplayVoltage = resolveInspectorNodeDcDisplayVoltage(
      id,
      dcIslandModel,
      nodes as readonly PlannerFlowNode[]
    );
    if (islandDisplayVoltage !== undefined) return islandDisplayVoltage;
    const hasAssignedIsland =
      dcIslandModel.islandIdByNodeId.has(id) || dcIslandModel.converterOutputIslandId.has(id);
    return hasAssignedIsland ? undefined : getDisplaySystemVoltage(nodes);
  }, [configuredDcVoltage, id, dcIslandModel, nodes]);

  const overloadStats = useMemo(() => {
    const concurrentDevices = data.concurrentDevices || [];
    const continuousPower = data.continuousPower || 0;

    let totalWatts = 0;
    const deviceSet = new Set(concurrentDevices);
    nodes.forEach((n) => {
      if (n.type === 'consumer230v' && deviceSet.has(n.id)) {
        totalWatts += n.data?.watts || 0;
      }
    });

    return {
      isOverloaded: continuousPower > 0 && totalWatts > continuousPower,
      totalWatts,
      continuousPower,
    };
  }, [nodes, data.concurrentDevices, data.continuousPower]);

  const chargerAmps =
    typeof data.chargerAmps === 'number' && Number.isFinite(data.chargerAmps) && data.chargerAmps > 0
      ? data.chargerAmps
      : 0;
  const transferSwitchAmps =
    typeof data.transferSwitchAmps === 'number' &&
    Number.isFinite(data.transferSwitchAmps) &&
    data.transferSwitchAmps > 0
      ? data.transferSwitchAmps
      : 0;
  const isCombi = chargerAmps > 0 || data.hasTransferSwitch === true;
  const resolvedEfficiency = resolveConverterEfficiency('inverter', data.efficiency);
  const hasConnectedAcInEdge = useMemo(
    () => edges.some((edge) => edge.target === id && edge.targetHandle === 'ac_in'),
    [edges, id]
  );
  const showAcIn = isCombi || hasConnectedAcInEdge;

  const prevShowAcInRef = useRef(showAcIn);
  useEffect(() => {
    if (prevShowAcInRef.current === showAcIn) return;
    prevShowAcInRef.current = showAcIn;
    updateNodeInternals(id);
  }, [id, showAcIn, updateNodeInternals]);
  const hasRcd = data.hasRcd === true;
  const rcdStatus = hasRcd ? 'ok' : 'missing';
  const rcdLabel = hasRcd
    ? data.rcdType
      ? `RCD (30mA): Typ ${data.rcdType}`
      : 'RCD (30mA): Ja'
    : 'RCD (30mA): Fehlt';

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-48 p-3 ${overloadStats.isOverloaded ? 'node-card--error' : ''} ${overloadStats.isOverloaded ? 'de-node-card--error bg-warn-critical-bg' : ''} ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="inverter" dinCode={resolvedDesignator(designators, id, data)} />
      {editingField === 'label' ? (
        <InlineNodeInput
          variant="title"
          label="Wechselrichter Bezeichnung"
          value={tempValue}
          onChange={setTempValue}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
      ) : (
        <div
          {...getEditableFieldProps(
            'label',
            data.label || 'Wechselrichter',
            'mb-2 text-center text-sm font-bold'
          )}
          title={data.label || 'Wechselrichter'}
        >
          {data.label || 'Wechselrichter'}
        </div>
      )}
      {isCombi && (
        <div
          data-testid="inverter-combi-badge"
          className="mb-2 rounded border border-border bg-secondary px-1.5 py-0.5 text-center text-[11px] font-semibold text-foreground"
        >
          Kombi
          {chargerAmps > 0 ? ` · ${formatNumberDe(chargerAmps)} A Lader` : ''}
          {data.hasTransferSwitch
            ? transferSwitchAmps > 0
              ? ` · ${formatNumberDe(transferSwitchAmps)} A ATS`
              : ' · ATS'
            : ''}
        </div>
      )}
      <div className="measure flex flex-col gap-1 text-xs text-muted-foreground">
        <div>
          {dcInputVoltage !== undefined
            ? `${formatNumberDe(dcInputVoltage)} V Eingang / 230 V Ausgang`
            : 'DC-Eingang (ungeklärt) / 230 V Ausgang'}
        </div>
        {showAcIn && <div className="measure text-xs text-muted-foreground">230-V-Eingang oben</div>}
        <div>Effizienz: {formatNumberDe(resolvedEfficiency.percent)}%</div>
        {overloadStats.continuousPower > 0 && (
          <div>Leistung: {formatNumberDe(overloadStats.continuousPower)} W</div>
        )}
        <div
          data-testid="inverter-rcd-badge"
          data-rcd-status={rcdStatus}
          className={
            hasRcd
              ? 'mt-0.5 inline-flex w-fit items-center rounded border border-border bg-secondary px-1.5 py-0.5 text-[11px] font-semibold text-success'
              : 'mt-0.5 inline-flex w-fit items-center rounded border border-warn-critical-border bg-warn-critical-bg px-1.5 py-0.5 text-[11px] font-semibold text-warn-critical'
          }
        >
          {rcdLabel}
        </div>
      </div>

      {overloadStats.isOverloaded && (
        // AUD-005: Der Badge rechnete mit der AUSWAHL „gleichzeitige Nutzung",
        // sprach aber von „angeschlossenen" Geräten. Kabel und Schutz werden
        // für die volle Insel ausgelegt — der Text trennt das jetzt sauber.
        <div
          className="mt-2 rounded bg-destructive p-1 text-center text-xs leading-tight font-bold text-on-signal"
          title={`Gleichzeitig ausgewählt: ${overloadStats.totalWatts} W · Dauerleistung: ${overloadStats.continuousPower} W`}
        >
          Überlastung! Zu schwach für die gleichzeitig ausgewählten Geräte.
        </div>
      )}

      {showAcIn && (
        <ElectricTerminal
          nodeType="inverter"
          type="target"
          position={Position.Top}
          id="ac_in"
          isConnectable={isConnectable}
        />
      )}
      <ElectricTerminal
        nodeType="inverter"
        type="target"
        position={Position.Left}
        id="plus"
        top="30%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="inverter"
        type="target"
        position={Position.Left}
        id="minus"
        top="70%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="inverter"
        type="source"
        position={Position.Right}
        id="plus"
        top="50%"
        isConnectable={isConnectable}
      />
    </div>
  );
};
export default React.memo(InverterNode);
