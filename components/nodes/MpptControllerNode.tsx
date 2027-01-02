'use client';
import React from 'react';
import { Position } from '@xyflow/react';
import { type MpptControllerNodeData, type PlannerNodeProps } from './types';
import { ChargerNodeShell } from './ChargerNodeShell';
import { formatNumberDe } from './formatNumber';
import { ElectricTerminal, TERMINAL_TOP_DUAL_MINUS, TERMINAL_TOP_DUAL_PLUS } from './ElectricTerminal';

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
        top={TERMINAL_TOP_DUAL_PLUS}
        title="PV+"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="mpptController"
        type="target"
        position={Position.Left}
        id="minus"
        top={TERMINAL_TOP_DUAL_MINUS}
        title="PV-"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="mpptController"
        type="source"
        position={Position.Right}
        id="plus"
        top={TERMINAL_TOP_DUAL_PLUS}
        title="BAT+"
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="mpptController"
        type="source"
        position={Position.Right}
        id="minus"
        top={TERMINAL_TOP_DUAL_MINUS}
        title="BAT-"
        isConnectable={isConnectable}
      />
    </ChargerNodeShell>
  );
};

export default React.memo(MpptControllerNode);
