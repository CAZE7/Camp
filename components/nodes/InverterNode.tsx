'use client';
import React, { useContext, useEffect, useMemo, useRef } from 'react';
import { Position, useUpdateNodeInternals } from '@xyflow/react';
import { useShallow } from 'zustand/react/shallow';
import { type InverterNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { InlineNodeInput } from './InlineNodeInput';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { formatNumberDe } from './formatNumber';
import { resolveConverterEfficiency } from '../../lib/domain/converterEfficiency';
import { evaluateNodeRcdBadgeStatus } from '../../lib/acProtection';
import { evaluateAcConverterOverload, type AcConsumerNodeInput } from '../../lib/inverterSizing';
import { normalizeDisplayVoltage } from '../planner/utils/systemVoltageLabel';
import {
  ElectricTerminal,
  TERMINAL_TOP_CENTER,
  TERMINAL_TOP_DUAL_MINUS,
  TERMINAL_TOP_DUAL_PLUS,
} from './ElectricTerminal';
import { rcdBadgeToneClass } from './rcdBadgeStyle';
import {
  getElectricalSnapshot,
  resolveDcVoltageForElement,
  usePlannerStore,
} from '../../store/usePlannerStore';

const EMPTY_CONSUMERS: readonly AcConsumerNodeInput[] = [];

function positiveFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

const InverterNode = function ({ id, data, isConnectable, selected }: PlannerNodeProps<InverterNodeData>) {
  const { editingField, tempValue, setTempValue, handleBlur, handleKeyDown, getEditableFieldProps } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);
  const updateNodeInternals = useUpdateNodeInternals();

  const configuredDcVoltage =
    positiveFiniteNumber(data.nominalVoltage) ?? positiveFiniteNumber(data.systemVoltageV);

  const uniqueConcurrentDeviceIds = useMemo(() => {
    const raw = data.concurrentDevices;
    if (!Array.isArray(raw) || raw.length === 0) return [] as readonly string[];
    const seen = new Set<string>();
    const ids: string[] = [];
    for (let i = 0; i < raw.length; i++) {
      const deviceId = raw[i];
      if (typeof deviceId === 'string' && !seen.has(deviceId)) {
        seen.add(deviceId);
        ids.push(deviceId);
      }
    }
    return ids;
  }, [data.concurrentDevices]);

  const {
    dcInputVoltage,
    hasConnectedAcInEdge,
    isOverloaded,
    selectedWatts,
    continuousPower,
    isSurgeOverloaded,
    peakSurgeWatts,
    surgePower,
  } = usePlannerStore(
    useShallow((state) => {
      const snapshot = getElectricalSnapshot(state);

      let resolvedDcInputVoltage: number | undefined;
      if (configuredDcVoltage !== null) {
        resolvedDcInputVoltage = configuredDcVoltage;
      } else {
        const islandVoltage = resolveDcVoltageForElement(snapshot, { nodeId: id });
        if (islandVoltage !== undefined) {
          resolvedDcInputVoltage = normalizeDisplayVoltage(Number(islandVoltage));
        } else {
          const hasAssignedIsland =
            snapshot.dcVoltageIslands.islandIdByNodeId.has(id) ||
            snapshot.dcVoltageIslands.converterOutputIslandId.has(id);
          resolvedDcInputVoltage = hasAssignedIsland
            ? undefined
            : normalizeDisplayVoltage(Number(snapshot.dcSystemVoltage));
        }
      }

      let selectedConsumers: readonly AcConsumerNodeInput[] = EMPTY_CONSUMERS;
      if (uniqueConcurrentDeviceIds.length > 0) {
        const matched: AcConsumerNodeInput[] = [];
        for (let i = 0; i < uniqueConcurrentDeviceIds.length; i++) {
          const node = snapshot.nodesMap.get(uniqueConcurrentDeviceIds[i]!);
          if (node && node.type === 'consumer230v') {
            matched.push(node as AcConsumerNodeInput);
          }
        }
        selectedConsumers = matched;
      }

      const overload = evaluateAcConverterOverload({ data }, selectedConsumers);

      return {
        dcInputVoltage: resolvedDcInputVoltage,
        hasConnectedAcInEdge: snapshot.acInConnectedTargetIds.has(id),
        isOverloaded: overload.isOverloaded,
        selectedWatts: overload.selectedWatts,
        continuousPower: overload.continuousPower,
        isSurgeOverloaded: overload.isSurgeOverloaded,
        peakSurgeWatts: overload.peakSurgeWatts,
        surgePower: overload.surgePower,
      };
    })
  );

  const isSurgeOnlyWarning = !isOverloaded && isSurgeOverloaded;
  const overloadCardClass = isOverloaded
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
        {continuousPower !== null && <div>Leistung: {formatNumberDe(continuousPower)} W</div>}
        <div
          data-testid="inverter-rcd-badge"
          data-rcd-status={rcdBadge.status}
          className={`mt-0.5 inline-flex w-fit items-center rounded border px-1.5 py-0.5 text-xs font-semibold ${rcdBadgeToneClass(rcdBadge.status)}`}
        >
          {rcdBadge.label}
        </div>
      </div>

      {isOverloaded && continuousPower !== null ? (
        // AUD-005: Der Badge rechnete mit der AUSWAHL „gleichzeitige Nutzung",
        // sprach aber von „angeschlossenen" Geräten. Kabel und Schutz werden
        // für die volle Insel ausgelegt — der Text trennt das jetzt sauber.
        <div
          className="mt-2 rounded bg-destructive p-1 text-center text-xs leading-tight font-bold text-on-signal"
          title={`Gleichzeitig ausgewählt: ${selectedWatts} W · Dauerleistung: ${continuousPower} W`}
        >
          Überlastung! Zu schwach für die gleichzeitig ausgewählten Geräte.
        </div>
      ) : isSurgeOnlyWarning && surgePower !== null ? (
        <div
          className="mt-2 rounded bg-warn p-1 text-center text-xs leading-tight font-bold text-on-signal"
          title={`Anlaufspitze: ${Math.round(peakSurgeWatts)} W · Spitzenleistung: ${Math.round(surgePower)} W`}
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
