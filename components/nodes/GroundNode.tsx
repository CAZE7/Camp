'use client';
import React, { useContext } from 'react';
import { Position } from '@xyflow/react';
import { type GroundNodeData, type PlannerNodeProps } from './types';
import { NodeSymbol } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { ElectricTerminal } from './ElectricTerminal';

const GroundNode = function ({ id, data, isConnectable, selected }: PlannerNodeProps<GroundNodeData>) {
  const designators = useContext(DesignatorContext);
  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle flex w-32 flex-col items-center p-3 ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind="ground" dinCode={resolvedDesignator(designators, id, data)} />
      <div className="mb-1 text-center text-sm font-bold" title={data.label || 'Massepunkt'}>
        {data.label || 'Massepunkt'}
      </div>
      <div className="measure mb-2 text-xs text-muted-foreground">(Karosserie)</div>

      {/* Target handle for connecting to consumers or battery */}
      <ElectricTerminal
        nodeType="ground"
        type="target"
        position={Position.Left}
        id="minus"
        top="50%"
        isConnectable={isConnectable}
      />
      {/* Source handle for continuing ground connection */}
      <ElectricTerminal
        nodeType="ground"
        type="source"
        position={Position.Right}
        id="minus"
        top="50%"
        isConnectable={isConnectable}
      />
    </div>
  );
};
export default React.memo(GroundNode);
