'use client';
import React from 'react';
import { Position } from '@xyflow/react';
import { type DcdcChargerNodeData, type PlannerNodeProps } from './types';
import { ChargerNodeShell } from './ChargerNodeShell';
import { ElectricTerminal } from './ElectricTerminal';

const DcdcChargerNode = function ({
  id,
  data,
  isConnectable,
  selected,
}: PlannerNodeProps<DcdcChargerNodeData>) {
  return (
    <ChargerNodeShell
      id={id}
      data={data}
      selected={selected}
      symbolKind="dcdcCharger"
      defaultLabel="Ladebooster (DC-DC)"
    >
      <ElectricTerminal
        nodeType="dcdcCharger"
        type="source"
        position={Position.Right}
        id="plus"
        top="30%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="dcdcCharger"
        type="source"
        position={Position.Right}
        id="minus"
        top="70%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="dcdcCharger"
        type="target"
        position={Position.Left}
        id="plus"
        top="30%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="dcdcCharger"
        type="target"
        position={Position.Left}
        id="minus"
        top="70%"
        isConnectable={isConnectable}
      />
    </ChargerNodeShell>
  );
};

export default React.memo(DcdcChargerNode);
