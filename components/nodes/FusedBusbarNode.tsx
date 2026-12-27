'use client';
import React, { useContext } from 'react';
import { Position } from '@xyflow/react';
import { type FusedBusbarNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { ElectricTerminal } from './ElectricTerminal';
import {
  fusedBusbarSlotHandleId,
  readFusedBusbarSlots,
  type FusedBusbarSlotNumber,
} from '../../lib/domain/fusedBusbar';

const SLOT_HANDLE_TOPS: Record<FusedBusbarSlotNumber, { plus: string; minus: string }> = {
  1: { plus: '36%', minus: '43%' },
  2: { plus: '52%', minus: '59%' },
  3: { plus: '68%', minus: '75%' },
  4: { plus: '84%', minus: '91%' },
};

const FusedBusbarNode = function ({
  id,
  data,
  isConnectable,
  selected,
}: PlannerNodeProps<FusedBusbarNodeData>) {
  const { editingField, tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);
  const slots = readFusedBusbarSlots(data);
  const railRating = typeof data.rating === 'number' && data.rating > 0 ? data.rating : 1000;

  return (
    <div
      data-selected={selected || undefined}
      data-testid="fused-busbar-node"
      className={`node-card de-node-card custom-drag-handle min-h-[340px] w-72 p-3 ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="fusedBusbar" dinCode={resolvedDesignator(designators, id, data)} />
      {editingField === 'label' ? (
        <input
          autoFocus
          className="mb-1.5 min-h-11 w-full rounded border border-border px-1 text-center text-sm font-bold"
          value={tempValue}
          onChange={(e) => setTempValue(e.target.value)}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
      ) : (
        <div
          className="mb-1 cursor-text text-center text-sm font-bold"
          onDoubleClick={() => handleDoubleClick('label', data.label || 'Sicherungsverteiler')}
          title={data.label || 'Sicherungsverteiler'}
        >
          {data.label || 'Sicherungsverteiler'}
        </div>
      )}

      <div className="mb-2 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
        <span className="rounded-full border border-border px-2 py-0.5 font-semibold">
          Plus (+) &amp; Minus (−)
        </span>
        {editingField === 'rating' ? (
          <span className="inline-flex items-center gap-1">
            <input
              autoFocus
              type="text"
              className="min-h-8 w-16 rounded border border-border px-1 text-xs"
              value={tempValue}
              onChange={(e) => setTempValue(e.target.value)}
              onBlur={handleBlur}
              onKeyDown={handleKeyDown}
            />
            <span>A</span>
          </span>
        ) : (
          <span
            className="measure cursor-text rounded-full border border-border px-2 py-0.5 font-semibold text-foreground"
            onDoubleClick={() => handleDoubleClick('rating', railRating)}
            title="Doppelklick zum Bearbeiten der Sammelschienen-Belastbarkeit"
          >
            {railRating} A Bus
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-col gap-1.5 px-4">
        {slots.map((slot) => (
          <div
            key={slot.slot}
            data-testid={`fused-busbar-slot-${slot.slot}`}
            className="flex min-h-[44px] flex-col justify-center rounded border border-border bg-muted/40 px-2 py-1 text-left"
          >
            <div className="flex items-center justify-between gap-1 text-[11px] leading-tight font-semibold text-foreground">
              <span className="font-mono">
                F{slot.slot} · {slot.rating} A
              </span>
              <span className="rounded bg-card px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                {slot.fuseType}
              </span>
            </div>
            <div
              className="truncate text-[11px] text-muted-foreground"
              title={slot.label || `Abgang ${slot.slot}`}
            >
              {slot.label || `Abgang ${slot.slot}`}
            </div>
          </div>
        ))}
      </div>

      <ElectricTerminal
        nodeType="fusedBusbar"
        type="target"
        position={Position.Left}
        id="plus"
        top="12%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="fusedBusbar"
        type="target"
        position={Position.Left}
        id="minus"
        top="20%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="fusedBusbar"
        type="source"
        position={Position.Right}
        id="plus"
        top="12%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="fusedBusbar"
        type="source"
        position={Position.Right}
        id="minus"
        top="20%"
        isConnectable={isConnectable}
      />
      {slots.map((slot) => (
        <React.Fragment key={`handles-${slot.slot}`}>
          <ElectricTerminal
            nodeType="fusedBusbar"
            type="target"
            position={Position.Left}
            id={fusedBusbarSlotHandleId(slot.slot, 'plus')}
            top={SLOT_HANDLE_TOPS[slot.slot].plus}
            isConnectable={isConnectable}
          />
          <ElectricTerminal
            nodeType="fusedBusbar"
            type="target"
            position={Position.Left}
            id={fusedBusbarSlotHandleId(slot.slot, 'minus')}
            top={SLOT_HANDLE_TOPS[slot.slot].minus}
            isConnectable={isConnectable}
          />
          <ElectricTerminal
            nodeType="fusedBusbar"
            type="source"
            position={Position.Right}
            id={fusedBusbarSlotHandleId(slot.slot, 'plus')}
            top={SLOT_HANDLE_TOPS[slot.slot].plus}
            isConnectable={isConnectable}
          />
          <ElectricTerminal
            nodeType="fusedBusbar"
            type="source"
            position={Position.Right}
            id={fusedBusbarSlotHandleId(slot.slot, 'minus')}
            top={SLOT_HANDLE_TOPS[slot.slot].minus}
            isConnectable={isConnectable}
          />
        </React.Fragment>
      ))}
    </div>
  );
};

export default React.memo(FusedBusbarNode);
