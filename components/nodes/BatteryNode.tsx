'use client';
import React, { useContext } from 'react';
import { Handle, Position } from '@xyflow/react';
import { type BatteryNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { formatNumberDe } from './formatNumber';
import { BATTERY_CHEMISTRIES } from '../../lib/nodeSchema';
import { normalizeBatteryChemistry } from '../../lib/peukert';

const BATTERY_INLINE_OPTIONS = {
  enumFields: { chemistry: BATTERY_CHEMISTRIES },
} as const;

const BatteryNode = function ({ id, data, isConnectable, selected }: PlannerNodeProps<BatteryNodeData>) {
  const { editingField, tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown } =
    useInlineNodeEditing(id, BATTERY_INLINE_OPTIONS);
  const designators = useContext(DesignatorContext);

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
      </div>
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
          top: '30%',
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
          top: '70%',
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
          top: '30%',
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
          top: '70%',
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
    </div>
  );
};
export default React.memo(BatteryNode);
