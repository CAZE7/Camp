'use client';
import React, { useContext, useEffect, useRef } from 'react';
import { Handle, Position, useUpdateNodeInternals } from '@xyflow/react';
import { type BusbarNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { busbarRoleOf } from '../../lib/domain/connectionPolicy';

const BusbarNode = function ({ id, data, isConnectable, selected }: PlannerNodeProps<BusbarNodeData>) {
  const { editingField, tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);
  const updateNodeInternals = useUpdateNodeInternals();
  const role = busbarRoleOf(data as Record<string, unknown>);
  const showPlus = role !== 'negative';
  const showMinus = role !== 'positive';
  const plusTop = role === 'unknown' ? '30%' : '50%';
  const minusTop = role === 'unknown' ? '70%' : '50%';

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
          {role === 'positive' ? 'Plus (+)' : role === 'negative' ? 'Minus (−)' : 'Polung offen'}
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
          <div className="cursor-text" onDoubleClick={() => handleDoubleClick('rating', data.rating || 250)}>
            Max Strom: {data.rating || 250} A
          </div>
        )}
      </div>
      {showPlus && (
        <Handle
          type="target"
          position={Position.Left}
          id="plus"
          isConnectable={isConnectable}
          style={{
            background: 'transparent',
            border: 'none',
            width: '24px',
            height: '24px',
            zIndex: 10,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            top: plusTop,
          }}
        >
          <div
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: 'var(--wire-dc)',
              pointerEvents: 'none',
            }}
          />
        </Handle>
      )}
      {showMinus && (
        <Handle
          type="target"
          position={Position.Left}
          id="minus"
          isConnectable={isConnectable}
          style={{
            background: 'transparent',
            border: 'none',
            width: '24px',
            height: '24px',
            zIndex: 10,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            top: minusTop,
          }}
        >
          <div
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: 'var(--wire-dc-minus)',
              pointerEvents: 'none',
            }}
          />
        </Handle>
      )}
      {showPlus && (
        <Handle
          type="source"
          position={Position.Right}
          id="plus"
          isConnectable={isConnectable}
          style={{
            background: 'transparent',
            border: 'none',
            width: '24px',
            height: '24px',
            zIndex: 10,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            top: plusTop,
          }}
        >
          <div
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: 'var(--wire-dc)',
              pointerEvents: 'none',
            }}
          />
        </Handle>
      )}
      {showMinus && (
        <Handle
          type="source"
          position={Position.Right}
          id="minus"
          isConnectable={isConnectable}
          style={{
            background: 'transparent',
            border: 'none',
            width: '24px',
            height: '24px',
            zIndex: 10,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            top: minusTop,
          }}
        >
          <div
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: 'var(--wire-dc-minus)',
              pointerEvents: 'none',
            }}
          />
        </Handle>
      )}
    </div>
  );
};
export default React.memo(BusbarNode);
