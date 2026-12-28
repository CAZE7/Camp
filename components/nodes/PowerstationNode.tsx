'use client';
import React, { useContext } from 'react';
import { Position } from '@xyflow/react';
import { type PowerstationNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { formatNumberDe } from './formatNumber';
import { ElectricTerminal } from './ElectricTerminal';
import { DEFAULT_SYSTEM_VOLTAGE } from '../../lib/vde-standards';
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

const PowerstationNode = function ({
  id,
  data,
  isConnectable,
  selected,
}: PlannerNodeProps<PowerstationNodeData>) {
  const { editingField, tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);

  const capacityWh = positiveNumber(data.capacityWh);
  const continuousPower = positiveNumber(data.continuousPower ?? data.watts);
  const maxPvVoltage = positiveNumber(data.maxPvVoltage);
  const maxDcOutAmps = positiveNumber(data.maxDcOutAmps);
  const nominalVoltage = positiveNumber(data.nominalVoltage) ?? Number(DEFAULT_SYSTEM_VOLTAGE);
  const dcOutVoltageClass = normalizeDisplayVoltage(nominalVoltage);
  const chemistry =
    typeof data.chemistry === 'string' && data.chemistry.trim() !== '' ? data.chemistry : 'LiFePO4';
  const defaultTitle = data.model || 'Powerstation';

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-64 p-3 ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="powerstation" dinCode={resolvedDesignator(designators, id, data)} />

      {editingField === 'label' ? (
        <input
          autoFocus
          className="mb-2 min-h-11 w-full rounded border border-border px-1 text-center text-sm font-bold"
          value={tempValue}
          onChange={(e) => setTempValue(e.target.value)}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
      ) : (
        <div
          className="mb-2 cursor-text text-center text-sm font-bold"
          onDoubleClick={() => handleDoubleClick('label', data.label || defaultTitle)}
          title={data.label || defaultTitle}
        >
          {data.label || defaultTitle}
        </div>
      )}

      <div className="my-2 grid grid-cols-2 gap-x-2 gap-y-1.5 border-y border-border py-2 text-[11px] text-muted-foreground">
        <div className="flex flex-col gap-1.5 text-left">
          <span className="truncate">
            PV + / −{maxPvVoltage !== null ? ` (≤${formatNumberDe(maxPvVoltage)} V)` : ''}
          </span>
          <span className="truncate">DC-In + / −</span>
          <span className="truncate">AC-In 230 V</span>
        </div>
        <div className="flex flex-col justify-between gap-1.5 text-right">
          <span className="truncate">
            {formatNumberDe(nominalVoltage)} V Out
            {maxDcOutAmps !== null ? ` (≤${formatNumberDe(maxDcOutAmps)} A)` : ''}
          </span>
          <span className="truncate">230 V Out ({netFormLabel(data.neutralEarthBond)})</span>
        </div>
      </div>

      <div className="measure flex flex-wrap items-center justify-center gap-x-1.5 text-xs text-muted-foreground">
        <span>{capacityWh !== null ? `${formatNumberDe(capacityWh)} Wh` : '? Wh'}</span>
        <span>{chemistry}</span>
        {continuousPower !== null && <span>· {formatNumberDe(continuousPower)} W AC</span>}
      </div>

      {/* Linke Eingänge: Solar PV, DC-Ladeeingang, 230 V Landstrom */}
      <ElectricTerminal
        nodeType="powerstation"
        type="target"
        position={Position.Left}
        id="pv_plus"
        top="18%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="powerstation"
        type="target"
        position={Position.Left}
        id="pv_minus"
        top="32%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="powerstation"
        type="target"
        position={Position.Left}
        id="dc_in_plus"
        top="50%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="powerstation"
        type="target"
        position={Position.Left}
        id="dc_in_minus"
        top="64%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="powerstation"
        type="target"
        position={Position.Left}
        id="ac_in"
        top="84%"
        isConnectable={isConnectable}
      />

      {/* Rechte Ausgänge: Geregelter DC-Ausgang und 230-V-AC-Ausgang */}
      <ElectricTerminal
        nodeType="powerstation"
        type="source"
        position={Position.Right}
        id="dc_out_plus"
        top="28%"
        pinLabel={`${dcOutVoltageClass}V+`}
        accessibleLabel={`${dcOutVoltageClass}V Out Plus – DC-Ausgang`}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="powerstation"
        type="source"
        position={Position.Right}
        id="dc_out_minus"
        top="46%"
        pinLabel={`${dcOutVoltageClass}V−`}
        accessibleLabel={`${dcOutVoltageClass}V Out Minus – DC-Ausgang`}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="powerstation"
        type="source"
        position={Position.Right}
        id="ac_out"
        top="76%"
        isConnectable={isConnectable}
      />
    </div>
  );
};

export default React.memo(PowerstationNode);
