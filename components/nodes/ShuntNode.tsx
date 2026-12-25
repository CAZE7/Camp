'use client';
import React, { useContext } from 'react';
import { Position } from '@xyflow/react';
import { type ShuntNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { ElectricTerminal } from './ElectricTerminal';

const ShuntNode = function ({ id, data, isConnectable, selected }: PlannerNodeProps<ShuntNodeData>) {
  const { editingField, tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-48 p-3 ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="shunt" dinCode={resolvedDesignator(designators, id, data)} />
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
          onDoubleClick={() => handleDoubleClick('label', data.label || 'Batteriemonitor (Shunt)')}
          title={data.label || 'Batteriemonitor (Shunt)'}
        >
          {data.label || 'Batteriemonitor (Shunt)'}
        </div>
      )}
      <div className="measure flex flex-col gap-1 text-xs text-muted-foreground">
        <div>Batteriemonitor</div>
        {editingField === 'rating' ? (
          <div className="flex items-center gap-1">
            <span>Nennstrom:</span>
            <input
              autoFocus
              type="text"
              className="min-h-11 w-16 rounded border border-border px-1 text-xs"
              value={tempValue}
              onChange={(e) => setTempValue(e.target.value)}
              onBlur={handleBlur}
              onKeyDown={handleKeyDown}
            />
            <span>A</span>
          </div>
        ) : (
          <div
            data-testid="shunt-rating"
            className="cursor-text font-mono text-[11px] tabular-nums"
            onDoubleClick={() => handleDoubleClick('rating', data.rating ?? 500)}
          >
            {typeof data.rating === 'number' && data.rating > 0
              ? `Nennstrom: ${data.rating} A`
              : 'Nennstrom: offen'}
          </div>
        )}
      </div>
      <ElectricTerminal
        nodeType="shunt"
        type="target"
        position={Position.Left}
        id="minus"
        top="50%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="shunt"
        type="source"
        position={Position.Right}
        id="minus"
        top="50%"
        isConnectable={isConnectable}
      />
    </div>
  );
};
export default React.memo(ShuntNode);
