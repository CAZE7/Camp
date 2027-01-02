'use client';
import React, { useContext } from 'react';
import { Position } from '@xyflow/react';
import { type SolarNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { InlineNodeInput } from './InlineNodeInput';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { formatNumberDe } from './formatNumber';
import { ElectricTerminal, TERMINAL_TOP_DUAL_MINUS, TERMINAL_TOP_DUAL_PLUS } from './ElectricTerminal';

const SOLAR_INLINE_OPTIONS = {
  buildPatch: (field: string, value: string | number) =>
    field === 'vmp' ? { vmp: value, voltage: undefined } : { [field]: value },
} as const;

const SolarNode = function ({ id, data, isConnectable, selected }: PlannerNodeProps<SolarNodeData>) {
  const { editingField, tempValue, setTempValue, handleBlur, handleKeyDown, getEditableFieldProps } =
    useInlineNodeEditing(id, SOLAR_INLINE_OPTIONS);
  const designators = useContext(DesignatorContext);
  const resolvedVoltage = data.vmp ?? data.voltage ?? 0;

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-48 p-3 ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="solar" dinCode={resolvedDesignator(designators, id, data)} />
      {editingField === 'label' ? (
        <InlineNodeInput
          variant="title"
          label="Solarmodul Bezeichnung"
          value={tempValue}
          onChange={setTempValue}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
      ) : (
        <div
          {...getEditableFieldProps(
            'label',
            data.label || 'Solarmodul',
            'mb-2 text-center text-sm font-bold'
          )}
          title={data.label || 'Solarmodul'}
        >
          {data.label || 'Solarmodul'}
        </div>
      )}
      <div className="measure flex flex-col gap-1 text-xs text-muted-foreground">
        {data.watts !== undefined && (
          <div className="font-semibold text-copper">Leistung: {formatNumberDe(data.watts)} W</div>
        )}
        {editingField === 'vmp' ? (
          <InlineNodeInput
            variant="metric"
            label="Spannung:"
            unit="V"
            value={tempValue}
            onChange={setTempValue}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
          />
        ) : (
          <div {...getEditableFieldProps('vmp', resolvedVoltage)}>
            Spannung: {formatNumberDe(resolvedVoltage)} V
          </div>
        )}
        {editingField === 'amps' ? (
          <InlineNodeInput
            variant="metric"
            label="Strom:"
            unit="A"
            value={tempValue}
            onChange={setTempValue}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
          />
        ) : (
          <div {...getEditableFieldProps('amps', data.amps || 0)}>
            Strom: {formatNumberDe(data.amps ?? 0)} A
          </div>
        )}
      </div>
      <ElectricTerminal
        nodeType="solar"
        type="target"
        position={Position.Left}
        id="plus"
        top={TERMINAL_TOP_DUAL_PLUS}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="solar"
        type="target"
        position={Position.Left}
        id="minus"
        top={TERMINAL_TOP_DUAL_MINUS}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="solar"
        type="source"
        position={Position.Right}
        id="plus"
        top={TERMINAL_TOP_DUAL_PLUS}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="solar"
        type="source"
        position={Position.Right}
        id="minus"
        top={TERMINAL_TOP_DUAL_MINUS}
        isConnectable={isConnectable}
      />
    </div>
  );
};
export default React.memo(SolarNode);
