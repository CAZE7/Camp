'use client';
import React, { useContext, useEffect, useRef } from 'react';
import { Position, useUpdateNodeInternals } from '@xyflow/react';
import { type BusbarNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { InlineNodeInput } from './InlineNodeInput';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { busbarRoleOf, isBusbarFused } from '../../lib/domain/connectionPolicy';
import {
  ElectricTerminal,
  TERMINAL_TOP_CENTER,
  TERMINAL_TOP_DUAL_MINUS,
  TERMINAL_TOP_DUAL_PLUS,
} from './ElectricTerminal';

/** 0 und negative Angaben sind fehlende Dauerströme, keine Schiene „0 A“. */
function shownBusbarRating(rating: unknown): number | null {
  const numeric =
    typeof rating === 'number' ? rating : typeof rating === 'string' ? Number(rating) : Number.NaN;
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

const BusbarNode = function ({ id, data, isConnectable, selected }: PlannerNodeProps<BusbarNodeData>) {
  const { editingField, tempValue, setTempValue, handleBlur, handleKeyDown, getEditableFieldProps } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);
  const updateNodeInternals = useUpdateNodeInternals();
  const role = busbarRoleOf(data as Record<string, unknown>);
  const showPlus = role !== 'negative';
  const showMinus = role !== 'positive';
  const plusTop = role === 'dual' || role === 'unknown' ? TERMINAL_TOP_DUAL_PLUS : TERMINAL_TOP_CENTER;
  const minusTop = role === 'dual' || role === 'unknown' ? TERMINAL_TOP_DUAL_MINUS : TERMINAL_TOP_CENTER;
  const isFused = isBusbarFused(data as Record<string, unknown>);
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
        <InlineNodeInput
          variant="title"
          label="Sammelschiene Bezeichnung"
          value={tempValue}
          onChange={setTempValue}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
      ) : (
        <div
          {...getEditableFieldProps(
            'label',
            data.label || 'Sammelschiene',
            'mb-1.5 text-center text-sm font-bold'
          )}
          title={data.label || 'Sammelschiene'}
        >
          {data.label || 'Sammelschiene'}
        </div>
      )}
      <div className="mb-1.5 flex justify-center">
        <span
          data-testid="busbar-role-badge"
          data-role={role}
          className="inline-flex items-center gap-1 rounded-[2px] border border-border px-2 py-0.5 text-xs font-semibold tracking-tight text-muted-foreground"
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
          <InlineNodeInput
            variant="metric"
            label="Max Strom:"
            unit="A"
            value={tempValue}
            onChange={setTempValue}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
          />
        ) : (
          <div {...getEditableFieldProps('rating', data.rating ?? '')}>
            {shownBusbarRating(data.rating) !== null
              ? `Max Strom: ${shownBusbarRating(data.rating)} A`
              : 'Max Strom: nicht angegeben'}
          </div>
        )}
        {fuseSummary && (
          <div data-testid="busbar-fuse-summary" className="font-mono text-xs text-foreground/80">
            Sicherungen: {fuseSummary}
          </div>
        )}
        {role === 'dual' && (
          <div
            data-testid="busbar-dual-rails"
            className="mt-1 flex items-center justify-between border-t border-border/60 pt-1 font-mono text-xs font-semibold"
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
