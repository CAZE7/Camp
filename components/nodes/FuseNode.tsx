'use client';
import React, { useContext } from 'react';
import { Position } from '@xyflow/react';
import { type FuseNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { formatNumberDe } from './formatNumber';
import { ElectricTerminal } from './ElectricTerminal';
import { FUSE_TYPE_LABELS, isFuseType } from '../../lib/shortCircuit';

/** 0 und negative Angaben sind fehlende Nennströme, keine Sicherung „0 A“. */
function shownFuseRating(rating: unknown): number | null {
  const numeric =
    typeof rating === 'number' ? rating : typeof rating === 'string' ? Number(rating) : Number.NaN;
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

const FuseNode = function ({ id, data, isConnectable, selected }: PlannerNodeProps<FuseNodeData>) {
  const { editingField, tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);
  const fuseTypeLabel = isFuseType(data.fuseType) ? FUSE_TYPE_LABELS[data.fuseType] : null;
  const breakingCapacity =
    typeof data.fuseBreakingCapacity === 'number' &&
    Number.isFinite(data.fuseBreakingCapacity) &&
    data.fuseBreakingCapacity > 0
      ? data.fuseBreakingCapacity
      : null;

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-48 p-3 ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="fuse" dinCode={resolvedDesignator(designators, id, data)} />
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
          onDoubleClick={() => handleDoubleClick('label', data.label || 'Sicherungskasten')}
          title={data.label || 'Sicherungskasten'}
        >
          {data.label || 'Sicherungskasten'}
        </div>
      )}
      <div className="measure flex flex-col gap-1 text-xs text-muted-foreground">
        {editingField === 'rating' ? (
          <div className="flex items-center gap-1">
            <span>Sicherung:</span>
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
            {/* Kein Nennstrom eingetragen = fehlende Angabe, KEIN Wert „0 A“ (kein stiller Fallback). */}
            {shownFuseRating(data.rating) !== null
              ? `Sicherung: ${shownFuseRating(data.rating)} A`
              : 'Sicherung: nicht angegeben'}
          </div>
        )}
        {fuseTypeLabel !== null && <div data-testid="fuse-type">Bauform: {fuseTypeLabel}</div>}
        {breakingCapacity !== null && (
          <div data-testid="fuse-breaking-capacity">
            Abschaltvermögen: {formatNumberDe(breakingCapacity)} A
          </div>
        )}
      </div>
      <ElectricTerminal
        nodeType="fuse"
        type="target"
        position={Position.Left}
        id="plus"
        top="50%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="fuse"
        type="source"
        position={Position.Right}
        id="plus"
        top="50%"
        isConnectable={isConnectable}
      />
    </div>
  );
};
export default React.memo(FuseNode);
