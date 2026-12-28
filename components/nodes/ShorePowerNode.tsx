'use client';
import React, { useContext } from 'react';
import { Position } from '@xyflow/react';
import { type ShorePowerNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { formatNumberDe } from './formatNumber';
import { ElectricTerminal } from './ElectricTerminal';

const ShorePowerNode = function ({
  id,
  data,
  isConnectable,
  selected,
}: PlannerNodeProps<ShorePowerNodeData>) {
  const { editingField, tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);
  const hasRcd = data.hasRcd === true;
  const rcdStatus = hasRcd ? 'ok' : 'missing';
  const rcdLabel = hasRcd
    ? data.rcdType
      ? `RCD (30mA): Typ ${data.rcdType}`
      : 'RCD (30mA): Ja'
    : 'RCD (30mA): Nein';
  const rating =
    typeof data.rating === 'number' && Number.isFinite(data.rating) && data.rating > 0 ? data.rating : null;

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-48 p-3 ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="shore" dinCode={resolvedDesignator(designators, id, data)} />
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
          onDoubleClick={() => handleDoubleClick('label', data.label || 'Landstromanschluss')}
          title={data.label || 'Landstromanschluss'}
        >
          {data.label || 'Landstromanschluss'}
        </div>
      )}
      <div className="measure flex flex-col gap-1 text-xs text-muted-foreground">
        <div>230V Eingang</div>
        {rating !== null && <div>Absicherung: {formatNumberDe(rating)} A</div>}
        {data.systemForm && <div>Netzform: {data.systemForm}</div>}
        <div
          data-testid="shore-rcd-badge"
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
      <ElectricTerminal
        nodeType="shorePower"
        type="source"
        position={Position.Right}
        id="plus"
        top="50%"
        isConnectable={isConnectable}
      />
    </div>
  );
};
export default React.memo(ShorePowerNode);
