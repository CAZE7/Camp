'use client';
import React, { useContext } from 'react';
import { Position } from '@xyflow/react';
import { type ElectroblockNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { InlineNodeInput } from './InlineNodeInput';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { formatNumberDe } from './formatNumber';
import { ElectricTerminal, TERMINAL_TOP_DUAL_MINUS, TERMINAL_TOP_DUAL_PLUS } from './ElectricTerminal';

function shownAmps(value: unknown): number | null {
  const numeric = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

function trennrelaisBadgeText(data: ElectroblockNodeData): string {
  if (data.hasInternalTrennrelais === false) return 'Kein Trennrelais';
  if (data.trennrelaisMode === 'booster-loop') return 'Booster eingeschleift';
  if (data.trennrelaisDisabled === true || data.trennrelaisMode === 'disabled') {
    return 'Trennrelais stillgelegt';
  }
  return 'Trennrelais aktiv';
}

const ElectroblockNode = function ({
  id,
  data,
  isConnectable,
  selected,
}: PlannerNodeProps<ElectroblockNodeData>) {
  const { editingField, tempValue, setTempValue, handleBlur, handleKeyDown, getEditableFieldProps } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);
  const amps = shownAmps(data.amps);
  const defaultTitle = data.eblModel || 'Elektroblock (EBL)';

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-52 p-3 ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="electroblock" dinCode={resolvedDesignator(designators, id, data)} />
      {editingField === 'label' ? (
        <InlineNodeInput
          variant="title"
          label="Elektroblock (EBL) Bezeichnung"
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
      <div className="measure flex flex-col gap-1 text-xs text-muted-foreground">
        <div>{amps !== null ? `Lader: ${formatNumberDe(amps)} A · 230 V` : 'Werks-Verteilung 12 V'}</div>
        <div>{trennrelaisBadgeText(data)}</div>
        <div>
          {data.hasInternalShunt === false
            ? 'Ohne internen Shunt'
            : data.shuntRouting === 'internal'
              ? 'Interner Shunt aktiv'
              : 'EBL-Shunt umgangen'}
        </div>
      </div>

      {/* 230 V AC Landstrom-Eingang oben (wie Wechselrichter) */}
      <ElectricTerminal
        nodeType="electroblock"
        type="target"
        position={Position.Top}
        id="ac_in"
        isConnectable={isConnectable}
      />

      {/* 12 V DC Eingang (Batterie / Busbar) links */}
      <ElectricTerminal
        nodeType="electroblock"
        type="target"
        position={Position.Left}
        id="plus"
        top={TERMINAL_TOP_DUAL_PLUS}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="electroblock"
        type="target"
        position={Position.Left}
        id="minus"
        top={TERMINAL_TOP_DUAL_MINUS}
        isConnectable={isConnectable}
      />

      {/* 12 V DC Aufbau-Verteilung rechts */}
      <ElectricTerminal
        nodeType="electroblock"
        type="source"
        position={Position.Right}
        id="plus"
        top={TERMINAL_TOP_DUAL_PLUS}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="electroblock"
        type="source"
        position={Position.Right}
        id="minus"
        top={TERMINAL_TOP_DUAL_MINUS}
        isConnectable={isConnectable}
      />
    </div>
  );
};

export default React.memo(ElectroblockNode);
