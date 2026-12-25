'use client';
import React from 'react';
import { Position } from '@xyflow/react';
import { type AcBatteryChargerNodeData, type PlannerNodeProps } from './types';
import { ChargerNodeShell } from './ChargerNodeShell';
import { ElectricTerminal } from './ElectricTerminal';

const AcBatteryChargerNode = function ({
  id,
  data,
  isConnectable,
  selected,
}: PlannerNodeProps<AcBatteryChargerNodeData>) {
  return (
    <ChargerNodeShell
      id={id}
      data={data}
      selected={selected}
      symbolKind="acBatteryCharger"
      defaultLabel="230-V-Ladegerät"
    >
      <ElectricTerminal
        nodeType="acBatteryCharger"
        type="target"
        position={Position.Left}
        id="ac_in"
        top="50%"
        title="230 V AC Eingang"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="acBatteryCharger"
        type="source"
        position={Position.Right}
        id="plus"
        top="30%"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="acBatteryCharger"
        type="source"
        position={Position.Right}
        id="minus"
        top="70%"
        isConnectable={isConnectable}
      />
    </ChargerNodeShell>
  );
};

export default React.memo(AcBatteryChargerNode);
