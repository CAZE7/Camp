'use client';
import React from 'react';
import { Position } from '@xyflow/react';
import { type DcdcChargerNodeData, type PlannerNodeProps } from './types';
import { ChargerNodeShell } from './ChargerNodeShell';
import { ElectricTerminal } from './ElectricTerminal';
import { isDcdcControlSignal, type DcdcControlSignal } from '../../lib/alternator';

const DCDC_CONTROL_SIGNAL_LABELS: Record<DcdcControlSignal, string> = {
  dplus: 'D+ (Lichtmaschine)',
  ign: 'Zündplus (IGN)',
  voltage: 'Spannungserkennung',
  none: 'Kein Steuersignal',
};

const DcdcChargerNode = function ({
  id,
  data,
  isConnectable,
  selected,
}: PlannerNodeProps<DcdcChargerNodeData>) {
  const extraMetrics = isDcdcControlSignal(data.controlSignal) ? (
    <div data-testid="dcdc-control-signal">
      Steuersignal: {DCDC_CONTROL_SIGNAL_LABELS[data.controlSignal]}
    </div>
  ) : null;

  return (
    <ChargerNodeShell
      id={id}
      data={data}
      selected={selected}
      symbolKind="dcdcCharger"
      defaultLabel="Ladebooster (DC-DC)"
      extraMetrics={extraMetrics}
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
