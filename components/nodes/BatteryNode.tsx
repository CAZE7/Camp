'use client';
import React, { useContext } from 'react';
import { Position } from '@xyflow/react';
import { type BatteryNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { formatNumberDe } from './formatNumber';
import { BATTERY_CHEMISTRIES } from '../../lib/nodeSchema';
import { normalizeBatteryChemistry } from '../../lib/peukert';
import { ElectricTerminal } from './ElectricTerminal';

const BATTERY_INLINE_OPTIONS = {
  enumFields: { chemistry: BATTERY_CHEMISTRIES },
} as const;

function positiveFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function positiveSafeInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function formatBankTopology(data: BatteryNodeData): string | null {
  switch (data.bankTopology) {
    case 'single':
      return 'Einzeln';
    case 'parallel':
      return 'Parallel';
    case 'series':
      return 'Reihe';
    case 'series-parallel': {
      const series = positiveSafeInt(data.bankSeries);
      const parallel = positiveSafeInt(data.bankParallel);
      return series !== null && parallel !== null
        ? `Reihe-Parallel (${series}S${parallel}P)`
        : 'Reihe-Parallel';
    }
    default:
      return null;
  }
}

const BatteryNode = function ({ id, data, isConnectable, selected }: PlannerNodeProps<BatteryNodeData>) {
  const { editingField, tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown } =
    useInlineNodeEditing(id, BATTERY_INLINE_OPTIONS);
  const designators = useContext(DesignatorContext);
  const nominalVoltage = positiveFiniteNumber(data.nominalVoltage);
  const batteryRole = data.role === 'starter' || data.role === 'house' ? data.role : null;
  const bankId = typeof data.bankId === 'string' && data.bankId.trim() !== '' ? data.bankId.trim() : null;
  const bankTopologyLabel = formatBankTopology(data);
  const bmsContinuousDischarge = positiveFiniteNumber(data.bmsContinuousDischarge);
  const bmsContinuousCharge = positiveFiniteNumber(data.bmsContinuousCharge);

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-48 p-3 ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="battery" dinCode={resolvedDesignator(designators, id, data)} />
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
          onDoubleClick={() => handleDoubleClick('label', data.label || 'Batterie')}
          title={data.label || 'Batterie'}
        >
          {data.label || 'Batterie'}
        </div>
      )}
      {(nominalVoltage !== null || batteryRole !== null) && (
        <div className="mb-1.5 flex flex-wrap justify-center gap-1">
          {nominalVoltage !== null && (
            <span
              data-testid="battery-voltage-badge"
              className="inline-flex items-center rounded border border-border bg-secondary px-1.5 py-0.5 text-[11px] font-semibold text-foreground"
            >
              {formatNumberDe(nominalVoltage)} V
            </span>
          )}
          {batteryRole !== null && (
            <span
              data-testid="battery-role-badge"
              data-battery-role={batteryRole}
              className="inline-flex items-center rounded border border-border bg-secondary px-1.5 py-0.5 text-[11px] font-semibold text-foreground"
            >
              {batteryRole === 'starter' ? 'Starterbatterie' : 'Aufbaubatterie'}
            </span>
          )}
        </div>
      )}
      <div className="measure flex flex-col gap-1 text-xs text-muted-foreground">
        {editingField === 'capacity' ? (
          <div className="flex items-center gap-1">
            <span>Kapazität:</span>
            <input
              autoFocus
              type="text"
              className="min-h-11 w-16 rounded border border-border px-1 text-xs"
              value={tempValue}
              onChange={(e) => setTempValue(e.target.value)}
              onBlur={handleBlur}
              onKeyDown={handleKeyDown}
            />
            <span>Ah</span>
          </div>
        ) : (
          <div
            className="cursor-text"
            onDoubleClick={() => handleDoubleClick('capacity', data.capacity || 0)}
          >
            Kapazität: {formatNumberDe(data.capacity ?? 0)} Ah
          </div>
        )}
        {editingField === 'chemistry' ? (
          <label className="flex items-center gap-1">
            <span>Chemie:</span>
            <select
              autoFocus
              className="min-h-11 rounded border border-border bg-background px-1 text-xs"
              value={tempValue}
              onChange={(e) => setTempValue(e.target.value)}
              onBlur={handleBlur}
              onKeyDown={handleKeyDown}
            >
              {BATTERY_CHEMISTRIES.map((chem) => (
                <option key={chem} value={chem}>
                  {chem}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div
            className="cursor-text"
            onDoubleClick={() =>
              handleDoubleClick('chemistry', normalizeBatteryChemistry(data.chemistry) ?? 'LiFePO4')
            }
          >
            Chemie: {data.chemistry || 'LiFePO4'}{' '}
          </div>
        )}
        {bankId !== null && (
          <div data-testid="battery-bank-id" className="truncate" title={bankId}>
            Bank: {bankId}
          </div>
        )}
        {bankTopologyLabel !== null && (
          <div data-testid="battery-bank-topology">Verschaltung: {bankTopologyLabel}</div>
        )}
        {bmsContinuousDischarge !== null && (
          <div data-testid="battery-bms-discharge">
            BMS Entladen: {formatNumberDe(bmsContinuousDischarge)} A
          </div>
        )}
        {bmsContinuousCharge !== null && (
          <div data-testid="battery-bms-charge">BMS Laden: {formatNumberDe(bmsContinuousCharge)} A</div>
        )}
      </div>
      <ElectricTerminal
        nodeType="battery"
        type="source"
        position={Position.Right}
        id="plus"
        top="30%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="battery"
        type="source"
        position={Position.Right}
        id="minus"
        top="70%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="battery"
        type="target"
        position={Position.Left}
        id="plus"
        top="30%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="battery"
        type="target"
        position={Position.Left}
        id="minus"
        top="70%"
        isConnectable={isConnectable}
      />
    </div>
  );
};
export default React.memo(BatteryNode);
