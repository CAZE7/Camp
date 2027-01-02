'use client';
import React from 'react';
import { Position } from '@xyflow/react';
import { type DcdcChargerNodeData, type PlannerNodeProps } from './types';
import { ChargerNodeShell } from './ChargerNodeShell';
import { ElectricTerminal, TERMINAL_TOP_DUAL_MINUS, TERMINAL_TOP_DUAL_PLUS } from './ElectricTerminal';
import { formatNumberDe } from './formatNumber';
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
  const outputVoltageV =
    typeof data.outputVoltageV === 'number' && Number.isFinite(data.outputVoltageV) && data.outputVoltageV > 0
      ? data.outputVoltageV
      : null;
  const controlSignal = isDcdcControlSignal(data.controlSignal) ? data.controlSignal : null;

  const extraMetrics =
    outputVoltageV !== null || controlSignal !== null ? (
      <>
        {outputVoltageV !== null && (
          <div data-testid="dcdc-output-voltage">Ausgang: {formatNumberDe(outputVoltageV)} V</div>
        )}
        {controlSignal !== null && (
          <div data-testid="dcdc-control-signal">
            Steuersignal: {DCDC_CONTROL_SIGNAL_LABELS[controlSignal]}
          </div>
        )}
      </>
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
        top={TERMINAL_TOP_DUAL_PLUS}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="dcdcCharger"
        type="source"
        position={Position.Right}
        id="minus"
        top={TERMINAL_TOP_DUAL_MINUS}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="dcdcCharger"
        type="target"
        position={Position.Left}
        id="plus"
        top={TERMINAL_TOP_DUAL_PLUS}
        isConnectable={isConnectable}
      />
      <ElectricTerminal
        nodeType="dcdcCharger"
        type="target"
        position={Position.Left}
        id="minus"
        top={TERMINAL_TOP_DUAL_MINUS}
        isConnectable={isConnectable}
      />
    </ChargerNodeShell>
  );
};

export default React.memo(DcdcChargerNode);
