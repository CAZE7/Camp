'use client';
import React, { useContext } from 'react';
import { Position } from '@xyflow/react';
import { type FusedBusbarNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { InlineNodeInput } from './InlineNodeInput';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { ElectricTerminal } from './ElectricTerminal';
import {
  fusedBusbarSlotHandleId,
  readFusedBusbarSlots,
  type FusedBusbarSlotNumber,
} from '../../lib/domain/fusedBusbar';
import { FUSE_TYPE_LABELS } from '../../lib/shortCircuit';

const BUS_HANDLE_TOPS = {
  plus: '8%',
  minus: '17%',
} as const;

const SLOT_HANDLE_TOPS: Record<FusedBusbarSlotNumber, { plus: string; minus: string }> = {
  1: { plus: '27%', minus: '36%' },
  2: { plus: '46%', minus: '55%' },
  3: { plus: '65%', minus: '74%' },
  4: { plus: '84%', minus: '93%' },
};

function handleTopStyle(top: string): React.CSSProperties {
  return { '--multiport-handle-top': top } as React.CSSProperties;
}

/** 0 und negative Angaben sind fehlende Dauerströme, keine Schiene „0 A“ oder stiller 1000-A-Fallback. */
function shownFusedBusbarRating(rating: unknown): number | null {
  const numeric =
    typeof rating === 'number' ? rating : typeof rating === 'string' ? Number(rating) : Number.NaN;
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

const FusedBusbarNode = function ({
  id,
  data,
  isConnectable,
  selected,
}: PlannerNodeProps<FusedBusbarNodeData>) {
  const { canEdit, editingField, tempValue, setTempValue, handleBlur, handleKeyDown, getEditableFieldProps } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);
  const slots = readFusedBusbarSlots(data);
  const railRating = shownFusedBusbarRating(data.rating);

  return (
    <div
      data-selected={selected || undefined}
      data-testid="fused-busbar-node"
      data-multiport-handles="true"
      className={`node-card de-node-card custom-drag-handle min-h-[460px] w-72 p-3 ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="fusedBusbar" dinCode={resolvedDesignator(designators, id, data)} />
      {editingField === 'label' ? (
        <InlineNodeInput
          variant="title"
          label="Sicherungsverteiler Bezeichnung"
          className="mb-1.5 min-h-11 w-full rounded border border-border px-1 text-center text-sm font-bold"
          value={tempValue}
          onChange={setTempValue}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
      ) : (
        <div
          {...getEditableFieldProps(
            'label',
            data.label || 'Sicherungsverteiler',
            'mb-1 text-center text-sm font-bold'
          )}
          title={data.label || 'Sicherungsverteiler'}
        >
          {data.label || 'Sicherungsverteiler'}
        </div>
      )}

      <div className="mb-2 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
        <span className="rounded-[2px] border border-border px-2 py-0.5 font-semibold">
          Plus (+) &amp; Minus (−)
        </span>
        {editingField === 'rating' ? (
          <InlineNodeInput
            variant="metric"
            label="Sammelschienen-Belastbarkeit"
            unit="A"
            hideLabel
            className="min-h-8 w-16 rounded border border-border px-1 text-xs"
            value={tempValue}
            onChange={setTempValue}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
          />
        ) : (
          <span
            {...getEditableFieldProps(
              'rating',
              railRating ?? '',
              'measure rounded-[2px] border border-border px-2 py-0.5 font-semibold text-foreground'
            )}
            title={canEdit ? 'Doppelklick zum Bearbeiten der Sammelschienen-Belastbarkeit' : undefined}
          >
            {railRating !== null ? `${railRating} A Bus` : 'Bus: nicht angegeben'}
          </span>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-3 px-4">
        {slots.map((slot) => (
          <div
            key={slot.slot}
            data-testid={`fused-busbar-slot-${slot.slot}`}
            className="flex min-h-[68px] flex-col justify-center rounded border border-border bg-muted/40 px-2.5 py-2 text-left"
          >
            <div className="flex items-center justify-between gap-1.5 text-xs leading-tight font-semibold text-foreground">
              <span className="shrink-0 font-mono">
                {slot.rating !== null ? `F${slot.slot} · ${slot.rating} A` : `F${slot.slot} · offen`}
              </span>
              {slot.fuseType !== null && (
                <span className="truncate rounded-[2px] bg-card px-1.5 py-0.5 font-mono text-xs font-medium text-muted-foreground">
                  {FUSE_TYPE_LABELS[slot.fuseType]}
                </span>
              )}
            </div>
            <div
              className="mt-0.5 truncate text-xs text-muted-foreground"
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
        top={BUS_HANDLE_TOPS.plus}
        style={handleTopStyle(BUS_HANDLE_TOPS.plus)}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="fusedBusbar"
        type="target"
        position={Position.Left}
        id="minus"
        top={BUS_HANDLE_TOPS.minus}
        style={handleTopStyle(BUS_HANDLE_TOPS.minus)}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="fusedBusbar"
        type="source"
        position={Position.Right}
        id="plus"
        top={BUS_HANDLE_TOPS.plus}
        style={handleTopStyle(BUS_HANDLE_TOPS.plus)}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="fusedBusbar"
        type="source"
        position={Position.Right}
        id="minus"
        top={BUS_HANDLE_TOPS.minus}
        style={handleTopStyle(BUS_HANDLE_TOPS.minus)}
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
            style={handleTopStyle(SLOT_HANDLE_TOPS[slot.slot].plus)}
            isConnectable={isConnectable}
          />
          <ElectricTerminal
            nodeType="fusedBusbar"
            type="target"
            position={Position.Left}
            id={fusedBusbarSlotHandleId(slot.slot, 'minus')}
            top={SLOT_HANDLE_TOPS[slot.slot].minus}
            style={handleTopStyle(SLOT_HANDLE_TOPS[slot.slot].minus)}
            isConnectable={isConnectable}
          />
          <ElectricTerminal
            nodeType="fusedBusbar"
            type="source"
            position={Position.Right}
            id={fusedBusbarSlotHandleId(slot.slot, 'plus')}
            top={SLOT_HANDLE_TOPS[slot.slot].plus}
            style={handleTopStyle(SLOT_HANDLE_TOPS[slot.slot].plus)}
            isConnectable={isConnectable}
          />
          <ElectricTerminal
            nodeType="fusedBusbar"
            type="source"
            position={Position.Right}
            id={fusedBusbarSlotHandleId(slot.slot, 'minus')}
            top={SLOT_HANDLE_TOPS[slot.slot].minus}
            style={handleTopStyle(SLOT_HANDLE_TOPS[slot.slot].minus)}
            isConnectable={isConnectable}
          />
        </React.Fragment>
      ))}
    </div>
  );
};

export default React.memo(FusedBusbarNode);
