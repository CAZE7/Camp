'use client';
import React, { useContext } from 'react';
import { Position } from '@xyflow/react';
import { type MainSwitchNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { ElectricTerminal } from './ElectricTerminal';

/** 0 und negative Angaben sind fehlende Dauerströme, kein Schalter „0 A“. */
function shownSwitchRating(rating: unknown): number | null {
  const numeric =
    typeof rating === 'number' ? rating : typeof rating === 'string' ? Number(rating) : Number.NaN;
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

const MainSwitchNode = function ({
  id,
  data,
  isConnectable,
  selected,
}: PlannerNodeProps<MainSwitchNodeData>) {
  const { editingField, tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-48 p-3 ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="mainSwitch" dinCode={resolvedDesignator(designators, id, data)} />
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
          onDoubleClick={() => handleDoubleClick('label', data.label || 'Batterie-Hauptschalter')}
          title={data.label || 'Batterie-Hauptschalter'}
        >
          {data.label || 'Batterie-Hauptschalter'}
        </div>
      )}
      <div className="measure flex flex-col gap-1 text-xs text-muted-foreground">
        {editingField === 'rating' ? (
          <div className="flex items-center gap-1">
            <span>Dauerstrom:</span>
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
          <div className="cursor-text" onDoubleClick={() => handleDoubleClick('rating', data.rating ?? '')}>
            {shownSwitchRating(data.rating) !== null
              ? `Dauerstrom: ${shownSwitchRating(data.rating)} A`
              : 'Dauerstrom: nicht angegeben'}
          </div>
        )}
      </div>
      <ElectricTerminal
        nodeType="mainSwitch"
        type="target"
        position={Position.Left}
        id="plus"
        top="50%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="mainSwitch"
        type="source"
        position={Position.Right}
        id="plus"
        top="50%"
        isConnectable={isConnectable}
      />
    </div>
  );
};
export default React.memo(MainSwitchNode);
