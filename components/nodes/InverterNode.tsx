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
import { evaluateNodeRcdBadgeStatus } from '../../lib/acProtection';
import { evaluateAcConverterOverload } from '../../lib/inverterSizing';
import { resolveInspectorNodeDcDisplayVoltage, useDcIslandVoltage } from '../inspector/useDcIslandVoltage';
import { getDisplaySystemVoltage } from '../planner/utils/systemVoltageLabel';
import {
  ElectricTerminal,
  TERMINAL_TOP_CENTER,
  TERMINAL_TOP_DUAL_MINUS,
  TERMINAL_TOP_DUAL_PLUS,
} from './ElectricTerminal';
import { rcdBadgeToneClass } from './rcdBadgeStyle';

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

  const overloadStats = useMemo(() => evaluateAcConverterOverload({ data }, nodes), [data, nodes]);
  const isSurgeOnlyWarning = !overloadStats.isOverloaded && overloadStats.isSurgeOverloaded;
  const overloadCardClass = overloadStats.isOverloaded
    ? 'node-card--error de-node-card--error bg-warn-critical-bg'
    : isSurgeOnlyWarning
      ? 'node-card--warning de-node-card--warning bg-warn-warning-bg'
      : '';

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
  const rcdBadge = evaluateNodeRcdBadgeStatus({
    hasRcd: data.hasRcd,
    rcdType: data.rcdType,
    rcdProofNoSmoothDc: data.rcdProofNoSmoothDc,
    sourceKind: 'inverter',
  });

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-48 p-3 ${overloadCardClass} ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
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
          className="mb-2 rounded border border-border bg-secondary px-1.5 py-0.5 text-center text-xs font-semibold text-foreground"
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
        {overloadStats.continuousPower !== null && (
          <div>Leistung: {formatNumberDe(overloadStats.continuousPower)} W</div>
        )}
        <div
          data-testid="inverter-rcd-badge"
          data-rcd-status={rcdBadge.status}
          className={`mt-0.5 inline-flex w-fit items-center rounded border px-1.5 py-0.5 text-xs font-semibold ${rcdBadgeToneClass(rcdBadge.status)}`}
        >
          {rcdBadge.label}
        </div>
      </div>

      {overloadStats.isOverloaded && overloadStats.continuousPower !== null ? (
        // AUD-005: Der Badge rechnete mit der AUSWAHL „gleichzeitige Nutzung",
        // sprach aber von „angeschlossenen" Geräten. Kabel und Schutz werden
        // für die volle Insel ausgelegt — der Text trennt das jetzt sauber.
        <div
          className="mt-2 rounded bg-destructive p-1 text-center text-xs leading-tight font-bold text-on-signal"
          title={`Gleichzeitig ausgewählt: ${overloadStats.selectedWatts} W · Dauerleistung: ${overloadStats.continuousPower} W`}
        >
          Überlastung! Zu schwach für die gleichzeitig ausgewählten Geräte.
        </div>
      ) : isSurgeOnlyWarning && overloadStats.surgePower !== null ? (
        <div
          className="mt-2 rounded bg-warn p-1 text-center text-xs leading-tight font-bold text-on-signal"
          title={`Anlaufspitze: ${Math.round(overloadStats.peakSurgeWatts)} W · Spitzenleistung: ${Math.round(overloadStats.surgePower)} W`}
        >
          Anlaufspitze zu hoch! Spitzenleistung überschritten.
        </div>
      ) : null}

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
        top={TERMINAL_TOP_DUAL_PLUS}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="inverter"
        type="target"
        position={Position.Left}
        id="minus"
        top={TERMINAL_TOP_DUAL_MINUS}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="inverter"
        type="source"
        position={Position.Right}
        id="plus"
        top={TERMINAL_TOP_CENTER}
        isConnectable={isConnectable}
      />
    </div>
  );
};
export default React.memo(InverterNode);
