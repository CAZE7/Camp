'use client';
import React from 'react';
import { Position } from '@xyflow/react';
import { type MpptControllerNodeData, type PlannerNodeProps } from './types';
import { ChargerNodeShell } from './ChargerNodeShell';
import { formatNumberDe } from './formatNumber';
import { ElectricTerminal } from './ElectricTerminal';

const MpptControllerNode = function ({
  id,
  data,
  isConnectable,
  selected,
}: PlannerNodeProps<MpptControllerNodeData>) {
  const extraMetrics =
    typeof data.maxPvVoltage === 'number' && Number.isFinite(data.maxPvVoltage) ? (
      <div>Max. PV-Spannung: {formatNumberDe(data.maxPvVoltage)} V</div>
    ) : null;

  const footer = (
    <div className="mt-2 flex items-center justify-between text-xs font-semibold text-muted-foreground">
      <span>PV+ / PV−</span>
      <span>BAT+ / BAT−</span>
    </div>
  );

  return (
    <ChargerNodeShell
      id={id}
      data={data}
      selected={selected}
      symbolKind="mpptController"
      defaultLabel="Solar-Laderegler (MPPT)"
      extraMetrics={extraMetrics}
      footer={footer}
    >
      <ElectricTerminal
        nodeType="mpptController"
        type="target"
        position={Position.Left}
        id="plus"
        top="30%"
        title="PV+"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="mpptController"
        type="target"
        position={Position.Left}
        id="minus"
        top="70%"
        title="PV-"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="mpptController"
        type="source"
        position={Position.Right}
        id="plus"
        top="30%"
        title="BAT+"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="mpptController"
        type="source"
        position={Position.Right}
        id="minus"
        top="70%"
        title="BAT-"
        isConnectable={isConnectable}
      />
    </ChargerNodeShell>
  );
};

export default React.memo(MpptControllerNode);
