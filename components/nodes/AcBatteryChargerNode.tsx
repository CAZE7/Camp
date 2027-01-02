'use client';
import React from 'react';
import { Position } from '@xyflow/react';
import { type AcBatteryChargerNodeData, type PlannerNodeProps } from './types';
import { ChargerNodeShell } from './ChargerNodeShell';
import {
  ElectricTerminal,
  TERMINAL_TOP_CENTER,
  TERMINAL_TOP_DUAL_MINUS,
  TERMINAL_TOP_DUAL_PLUS,
} from './ElectricTerminal';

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
        top={TERMINAL_TOP_CENTER}
        title="230 V AC Eingang"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="acBatteryCharger"
        type="source"
        position={Position.Right}
        id="plus"
        top={TERMINAL_TOP_DUAL_PLUS}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="acBatteryCharger"
        type="source"
        position={Position.Right}
        id="minus"
        top={TERMINAL_TOP_DUAL_MINUS}
        isConnectable={isConnectable}
      />
    </ChargerNodeShell>
  );
};

export default React.memo(AcBatteryChargerNode);
