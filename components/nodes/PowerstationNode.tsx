'use client';
import React, { useContext, useMemo } from 'react';
import { Position, useNodes, type Node } from '@xyflow/react';
import { type CommonNodeData, type PowerstationNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { InlineNodeInput } from './InlineNodeInput';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { formatNumberDe } from './formatNumber';
import { ElectricTerminal } from './ElectricTerminal';
import { rcdBadgeToneClass } from './rcdBadgeStyle';
import { evaluateNodeRcdBadgeStatus } from '../../lib/acProtection';
import { DEFAULT_SYSTEM_VOLTAGE } from '../../lib/vde-standards';
import { evaluateAcConverterOverload } from '../../lib/inverterSizing';
import { normalizeDisplayVoltage } from '../planner/utils/systemVoltageLabel';

function positiveNumber(value: unknown): number | null {
  const numeric = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

function netFormLabel(bond: unknown): string {
  if (bond === 'never') return 'IT-Netz';
  if (bond === 'always' || bond === 'dynamic') return 'TN-Insel';
  return 'Netzform?';
}

function handleTopStyle(top: string): React.CSSProperties {
  return { '--multiport-handle-top': top } as React.CSSProperties;
}

const PowerstationNode = function ({
  id,
  data,
  isConnectable,
  selected,
}: PlannerNodeProps<PowerstationNodeData>) {
  const { editingField, tempValue, setTempValue, handleBlur, handleKeyDown, getEditableFieldProps } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);
  const nodes = useNodes<Node<CommonNodeData>>();

  const overloadStats = useMemo(() => evaluateAcConverterOverload({ data }, nodes), [data, nodes]);
  const isSurgeOnlyWarning = !overloadStats.isOverloaded && overloadStats.isSurgeOverloaded;
  const overloadCardClass = overloadStats.isOverloaded
    ? 'node-card--error de-node-card--error bg-warn-critical-bg'
    : isSurgeOnlyWarning
      ? 'node-card--warning de-node-card--warning bg-warn-warning-bg'
      : '';

  const capacityWh = positiveNumber(data.capacityWh);
  const continuousPower = overloadStats.continuousPower;
  const maxPvVoltage = positiveNumber(data.maxPvVoltage);
  const maxDcOutAmps = positiveNumber(data.maxDcOutAmps);
  const nominalVoltage = positiveNumber(data.nominalVoltage) ?? Number(DEFAULT_SYSTEM_VOLTAGE);
  const dcOutVoltageClass = normalizeDisplayVoltage(nominalVoltage);
  const chemistry =
    typeof data.chemistry === 'string' && data.chemistry.trim() !== '' ? data.chemistry : 'LiFePO4';
  const defaultTitle = data.model || 'Powerstation';
  const rcdBadge = evaluateNodeRcdBadgeStatus({
    hasRcd: data.hasRcd,
    rcdType: data.rcdType,
    rcdProofNoSmoothDc: data.rcdProofNoSmoothDc,
    sourceKind: 'inverter',
  });

  return (
    <div
      data-selected={selected || undefined}
      data-multiport-handles="true"
      className={`node-card de-node-card custom-drag-handle w-64 p-3 ${overloadCardClass} ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="powerstation" dinCode={resolvedDesignator(designators, id, data)} />

      {editingField === 'label' ? (
        <InlineNodeInput
          variant="title"
          label="Powerstation Bezeichnung"
          value={tempValue}
          onChange={setTempValue}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
      ) : (
        <div
          {...getEditableFieldProps(
            'label',
            data.label || defaultTitle,
            'mb-2 text-center text-sm font-bold'
          )}
          title={data.label || defaultTitle}
        >
          {data.label || defaultTitle}
        </div>
      )}

      {/* Mittleres Port-Band: jede Anschlusszeile trägt ihre eigenen linken/rechten Klemmen auf 50 % Zeilenhöhe */}
      <div
        data-port-band="true"
        className="my-2 flex flex-col gap-1 border-y border-border py-2 text-xs text-muted-foreground"
      >
        <div
          data-port-row="pv_plus"
          className="relative -mx-3 grid min-h-11 grid-cols-2 items-center gap-x-2 px-3"
        >
          <span className="truncate text-left" data-port-label="pv_plus">
            PV +{maxPvVoltage !== null ? ` (≤${formatNumberDe(maxPvVoltage)} V)` : ''}
          </span>
          <span className="truncate text-right" data-port-label="dc_out_plus">
            {formatNumberDe(nominalVoltage)} V Out
            {maxDcOutAmps !== null ? ` (≤${formatNumberDe(maxDcOutAmps)} A)` : ''}
          </span>
          <ElectricTerminal
            nodeType="powerstation"
            type="target"
            position={Position.Left}
            id="pv_plus"
            top="50%"
            style={handleTopStyle('50%')}
            isConnectable={isConnectable}
          />
          <ElectricTerminal
            nodeType="powerstation"
            type="source"
            position={Position.Right}
            id="dc_out_plus"
            top="50%"
            style={handleTopStyle('50%')}
            pinLabel={`${dcOutVoltageClass}V+`}
            accessibleLabel={`${dcOutVoltageClass}V Out Plus – DC-Ausgang`}
            isConnectable={isConnectable}
          />
        </div>

        <div
          data-port-row="pv_minus"
          className="relative -mx-3 grid min-h-11 grid-cols-2 items-center gap-x-2 px-3"
        >
          <span className="truncate text-left" data-port-label="pv_minus">
            PV −
          </span>
          <span className="truncate text-right" data-port-label="dc_out_minus">
            {formatNumberDe(nominalVoltage)} V Out −
          </span>
          <ElectricTerminal
            nodeType="powerstation"
            type="target"
            position={Position.Left}
            id="pv_minus"
            top="50%"
            style={handleTopStyle('50%')}
            isConnectable={isConnectable}
          />
          <ElectricTerminal
            nodeType="powerstation"
            type="source"
            position={Position.Right}
            id="dc_out_minus"
            top="50%"
            style={handleTopStyle('50%')}
            pinLabel={`${dcOutVoltageClass}V−`}
            accessibleLabel={`${dcOutVoltageClass}V Out Minus – DC-Ausgang`}
            isConnectable={isConnectable}
          />
        </div>

        <div
          data-port-row="dc_in_plus"
          className="relative -mx-3 grid min-h-11 grid-cols-2 items-center gap-x-2 px-3"
        >
          <span className="truncate text-left" data-port-label="dc_in_plus">
            DC-In +
          </span>
          <span />
          <ElectricTerminal
            nodeType="powerstation"
            type="target"
            position={Position.Left}
            id="dc_in_plus"
            top="50%"
            style={handleTopStyle('50%')}
            isConnectable={isConnectable}
          />
        </div>

        <div
          data-port-row="dc_in_minus"
          className="relative -mx-3 grid min-h-11 grid-cols-2 items-center gap-x-2 px-3"
        >
          <span className="truncate text-left" data-port-label="dc_in_minus">
            DC-In −
          </span>
          <span />
          <ElectricTerminal
            nodeType="powerstation"
            type="target"
            position={Position.Left}
            id="dc_in_minus"
            top="50%"
            style={handleTopStyle('50%')}
            isConnectable={isConnectable}
          />
        </div>

        <div
          data-port-row="ac_in"
          className="relative -mx-3 grid min-h-11 grid-cols-2 items-center gap-x-2 px-3"
        >
          <span className="truncate text-left" data-port-label="ac_in">
            AC-In 230 V
          </span>
          <span className="truncate text-right" data-port-label="ac_out">
            230 V Out ({netFormLabel(data.neutralEarthBond)})
          </span>
          <ElectricTerminal
            nodeType="powerstation"
            type="target"
            position={Position.Left}
            id="ac_in"
            top="50%"
            style={handleTopStyle('50%')}
            isConnectable={isConnectable}
          />
          <ElectricTerminal
            nodeType="powerstation"
            type="source"
            position={Position.Right}
            id="ac_out"
            top="50%"
            style={handleTopStyle('50%')}
            isConnectable={isConnectable}
          />
        </div>
      </div>

      <div className="measure flex flex-wrap items-center justify-center gap-x-1.5 text-xs text-muted-foreground">
        <span>{capacityWh !== null ? `${formatNumberDe(capacityWh)} Wh` : '? Wh'}</span>
        <span>{chemistry}</span>
        {continuousPower !== null && <span>· {formatNumberDe(continuousPower)} W AC</span>}
      </div>

      <div className="mt-1.5 flex justify-center">
        <div
          data-testid="powerstation-rcd-badge"
          data-rcd-status={rcdBadge.status}
          className={`inline-flex w-fit items-center rounded border px-1.5 py-0.5 text-xs font-semibold ${rcdBadgeToneClass(rcdBadge.status)}`}
        >
          {rcdBadge.label}
        </div>
      </div>

      {overloadStats.isOverloaded && overloadStats.continuousPower !== null ? (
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
    </div>
  );
};

export default React.memo(PowerstationNode);
