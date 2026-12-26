'use client';
import React, { useContext } from 'react';
import { Position } from '@xyflow/react';
import { type Consumer230VNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { InlineNodeInput } from './InlineNodeInput';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { formatNumberDe } from './formatNumber';
import { ElectricTerminal } from './ElectricTerminal';

const Consumer230VNode = function ({
  id,
  data,
  isConnectable,
  selected,
}: PlannerNodeProps<Consumer230VNodeData>) {
  const { editingField, tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-48 p-3 ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="consumer-ac" dinCode={resolvedDesignator(designators, id, data)} />
      {editingField === 'label' ? (
        <InlineNodeInput
          variant="title"
          label="230V Verbraucher Bezeichnung"
          value={tempValue}
          onChange={setTempValue}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
      ) : (
        <div
          className="mb-2 cursor-text text-center text-sm font-bold"
          onDoubleClick={() => handleDoubleClick('label', data.label || '230V Verbraucher')}
          title={data.label || '230V Verbraucher'}
        >
          {data.label || '230V Verbraucher'}
        </div>
      )}
      <div className="measure flex flex-col gap-1 text-xs text-muted-foreground">
        {editingField === 'watts' ? (
          <InlineNodeInput
            variant="metric"
            label="Leistung:"
            unit="W"
            value={tempValue}
            onChange={setTempValue}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
          />
        ) : (
          <div className="cursor-text" onDoubleClick={() => handleDoubleClick('watts', data.watts || 0)}>
            Leistung: {formatNumberDe(data.watts ?? 0)} W
          </div>
        )}
        {editingField === 'hours' ? (
          <InlineNodeInput
            variant="metric"
            label="Nutzung:"
            unit="h/Tag"
            value={tempValue}
            onChange={setTempValue}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
          />
        ) : (
          <div className="cursor-text" onDoubleClick={() => handleDoubleClick('hours', data.hours || 0)}>
            Nutzung: {formatNumberDe(data.hours ?? 0)} h/Tag
          </div>
        )}
      </div>
      <ElectricTerminal
        nodeType="consumer230v"
        type="target"
        position={Position.Left}
        id="plus"
        top="50%"
        isConnectable={isConnectable}
      />
    </div>
  );
};
export default React.memo(Consumer230VNode);
