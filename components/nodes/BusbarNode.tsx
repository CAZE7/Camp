'use client';
import React, { useContext, useEffect, useRef } from 'react';
import { Position, useUpdateNodeInternals } from '@xyflow/react';
import { type BusbarNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { busbarRoleOf } from '../../lib/domain/connectionPolicy';
import { ElectricTerminal } from './ElectricTerminal';

/** 0 und negative Angaben sind fehlende Dauerströme, keine Schiene „0 A“. */
function shownBusbarRating(rating: unknown): number | null {
  const numeric =
    typeof rating === 'number' ? rating : typeof rating === 'string' ? Number(rating) : Number.NaN;
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

const BusbarNode = function ({ id, data, isConnectable, selected }: PlannerNodeProps<BusbarNodeData>) {
  const { editingField, tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);
  const updateNodeInternals = useUpdateNodeInternals();
  const role = busbarRoleOf(data as Record<string, unknown>);
  const showPlus = role !== 'negative';
  const showMinus = role !== 'positive';
  const plusTop = role === 'dual' || role === 'unknown' ? '30%' : '50%';
  const minusTop = role === 'dual' || role === 'unknown' ? '70%' : '50%';
  const isFused = data.fused === true;
  const fuseSummary = isFused
    ? [
        typeof data.fuseSlots === 'number' && data.fuseSlots > 0 ? `${data.fuseSlots}×` : '',
        typeof data.branchFuseRating === 'number' && data.branchFuseRating > 0
          ? `${data.branchFuseRating} A`
          : '',
        typeof data.fuseType === 'string' && data.fuseType ? data.fuseType.toUpperCase() : '',
      ]
        .filter(Boolean)
        .join(' ') || 'Abgesichert'
    : null;
  const roleLabel =
    role === 'positive'
      ? 'Plus (+)'
      : role === 'negative'
        ? 'Minus (−)'
        : role === 'dual'
          ? 'Zweipolig (+/-)'
          : 'Polung offen';

  // Only refresh handle geometry when the busbar's polarity role actually
  // changes after mount; calling updateNodeInternals on initial mount measures
  // the busbar before sibling nodes and causes React Flow's initial fitView to
  // zoom onto this single node instead of the whole plan.
  const prevRoleRef = useRef(role);
  useEffect(() => {
    if (prevRoleRef.current === role) return;
    prevRoleRef.current = role;
    updateNodeInternals(id);
  }, [id, role, updateNodeInternals]);

  return (
    <div
      data-selected={selected || undefined}
      data-busbar-role={role}
      data-busbar-fused={isFused || undefined}
      className={`node-card de-node-card custom-drag-handle w-48 p-3 ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="busbar" dinCode={resolvedDesignator(designators, id, data)} />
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
          className="mb-1.5 cursor-text text-center text-sm font-bold"
          onDoubleClick={() => handleDoubleClick('label', data.label || 'Sammelschiene')}
          title={data.label || 'Sammelschiene'}
        >
          {data.label || 'Sammelschiene'}
        </div>
      )}
      <div className="mb-1.5 flex justify-center">
        <span
          data-testid="busbar-role-badge"
          data-role={role}
          className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] font-semibold tracking-tight text-muted-foreground"
          style={
            role === 'positive'
              ? { borderColor: 'var(--wire-dc)', color: 'var(--wire-dc)' }
              : role === 'negative'
                ? { borderColor: 'var(--wire-dc-minus)', color: 'var(--wire-dc-minus)' }
                : undefined
          }
        >
          {role === 'dual' ? (
            <span aria-hidden="true" className="inline-flex items-center gap-0.5">
              <span
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  background: 'var(--wire-dc)',
                }}
              />
              <span
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  background: 'var(--wire-dc-minus)',
                }}
              />
            </span>
          ) : (
            <span
              aria-hidden="true"
              style={{
                width: '6px',
                height: '6px',
                borderRadius: '50%',
                background:
                  role === 'positive'
                    ? 'var(--wire-dc)'
                    : role === 'negative'
                      ? 'var(--wire-dc-minus)'
                      : 'currentColor',
              }}
            />
          )}
          {isFused ? `${roleLabel} · Abgesichert` : roleLabel}
        </span>
      </div>
      <div className="measure flex flex-col gap-1 text-xs text-muted-foreground">
        {editingField === 'rating' ? (
          <div className="flex items-center gap-1">
            <span>Max Strom:</span>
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
            {shownBusbarRating(data.rating) !== null
              ? `Max Strom: ${shownBusbarRating(data.rating)} A`
              : 'Max Strom: nicht angegeben'}
          </div>
        )}
        {fuseSummary && (
          <div data-testid="busbar-fuse-summary" className="font-mono text-[11px] text-foreground/80">
            Sicherungen: {fuseSummary}
          </div>
        )}
        {role === 'dual' && (
          <div
            data-testid="busbar-dual-rails"
            className="mt-1 flex items-center justify-between border-t border-border/60 pt-1 font-mono text-[10px] font-semibold"
          >
            <span style={{ color: 'var(--wire-dc)' }}>+ DC</span>
            <span style={{ color: 'var(--wire-dc-minus)' }}>− DC</span>
          </div>
        )}
      </div>
      {showPlus && (
        <ElectricTerminal
          nodeType="busbar"
          type="target"
          position={Position.Left}
          id="plus"
          top={plusTop}
          isConnectable={isConnectable}
        />
      )}
      {showMinus && (
        <ElectricTerminal
          nodeType="busbar"
          type="target"
          position={Position.Left}
          id="minus"
          top={minusTop}
          isConnectable={isConnectable}
        />
      )}
      {showPlus && (
        <ElectricTerminal
          nodeType="busbar"
          type="source"
          position={Position.Right}
          id="plus"
          top={plusTop}
          isConnectable={isConnectable}
        />
      )}
      {showMinus && (
        <ElectricTerminal
          nodeType="busbar"
          type="source"
          position={Position.Right}
          id="minus"
          top={minusTop}
          isConnectable={isConnectable}
        />
      )}
    </div>
  );
};
export default React.memo(BusbarNode);
