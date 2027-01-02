'use client';
import React, { useContext } from 'react';
import { Position } from '@xyflow/react';
import { type ConsumerNodeData, type PlannerNodeProps } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { InlineNodeInput } from './InlineNodeInput';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { formatNumberDe } from './formatNumber';
import { ElectricTerminal, TERMINAL_TOP_DUAL_MINUS, TERMINAL_TOP_DUAL_PLUS } from './ElectricTerminal';

const ConsumerNode = function ({ id, data, isConnectable, selected }: PlannerNodeProps<ConsumerNodeData>) {
  const { editingField, tempValue, setTempValue, handleBlur, handleKeyDown, getEditableFieldProps } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-48 p-3 ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="consumer" dinCode={resolvedDesignator(designators, id, data)} />
      {editingField === 'label' ? (
        <InlineNodeInput
          variant="title"
          label="Verbraucher Bezeichnung"
          value={tempValue}
          onChange={setTempValue}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
      ) : (
        <div
          {...getEditableFieldProps(
            'label',
            data.label || 'Verbraucher',
            'mb-2 text-center text-sm font-bold'
          )}
          title={data.label || 'Verbraucher'}
        >
          {data.label || 'Verbraucher'}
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
          <div {...getEditableFieldProps('watts', data.watts || 0)}>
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
          <div {...getEditableFieldProps('hours', data.hours || 0)}>
            Nutzung: {formatNumberDe(data.hours ?? 0)} h/Tag
          </div>
        )}
        {data.unswitched && (
          <div
            data-testid="consumer-unswitched-badge"
            className="mt-1 inline-flex w-fit items-center rounded border border-border bg-accent px-1.5 py-0.5 text-xs font-semibold tracking-wide text-foreground"
            title="Dauerplus vor Hauptschalter (mit eigener Leitungssicherung)"
          >
            Dauerplus
          </div>
        )}
      </div>
      <ElectricTerminal
        nodeType="consumer"
        type="target"
        position={Position.Left}
        id="plus"
        top={TERMINAL_TOP_DUAL_PLUS}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="consumer"
        type="target"
        position={Position.Left}
        id="minus"
        top={TERMINAL_TOP_DUAL_MINUS}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="consumer"
        type="source"
        position={Position.Right}
        id="plus"
        top={TERMINAL_TOP_DUAL_PLUS}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="consumer"
        type="source"
        position={Position.Right}
        id="minus"
        top={TERMINAL_TOP_DUAL_MINUS}
        isConnectable={isConnectable}
      />
    </div>
  );
};
export default React.memo(ConsumerNode);
