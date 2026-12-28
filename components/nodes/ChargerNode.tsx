'use client';
import React from 'react';
import { Position } from '@xyflow/react';
import { type ChargerNodeData, type PlannerNodeProps } from './types';
import { ChargerNodeShell } from './ChargerNodeShell';
import { ElectricTerminal } from './ElectricTerminal';

const ChargerNode = function ({ id, data, isConnectable, selected }: PlannerNodeProps<ChargerNodeData>) {
  return (
    <ChargerNodeShell id={id} data={data} selected={selected} symbolKind="charger" defaultLabel="Ladequelle">
      <ElectricTerminal
        nodeType="charger"
        type="source"
        position={Position.Right}
        id="plus"
        top="30%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="charger"
        type="source"
        position={Position.Right}
        id="minus"
        top="70%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="charger"
        type="target"
        position={Position.Left}
        id="plus"
        top="30%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="charger"
        type="target"
        position={Position.Left}
        id="minus"
        top="70%"
        isConnectable={isConnectable}
      />
    </ChargerNodeShell>
  );
};
export default React.memo(ChargerNode);
