'use client';
import React from 'react';
import { Handle, Position } from '@xyflow/react';
import { type MpptControllerNodeData, type PlannerNodeProps } from './types';
import { ChargerNodeShell } from './ChargerNodeShell';
import { formatNumberDe } from './formatNumber';

const HANDLE_BASE_STYLE: React.CSSProperties = {
  background: 'transparent',
  border: 'none',
  width: '24px',
  height: '24px',
  zIndex: 10,
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
};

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
      <Handle
        type="target"
        position={Position.Left}
        id="plus"
        title="PV+"
        isConnectable={isConnectable}
        style={{ ...HANDLE_BASE_STYLE, top: '30%' }}
      >
        <div
          style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: 'var(--wire-solar)',
            pointerEvents: 'none',
          }}
        />
      </Handle>
      <Handle
        type="target"
        position={Position.Left}
        id="minus"
        title="PV-"
        isConnectable={isConnectable}
        style={{ ...HANDLE_BASE_STYLE, top: '70%' }}
      >
        <div
          style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: 'var(--wire-dc-minus)',
            pointerEvents: 'none',
          }}
        />
      </Handle>
      <Handle
        type="source"
        position={Position.Right}
        id="plus"
        title="BAT+"
        isConnectable={isConnectable}
        style={{ ...HANDLE_BASE_STYLE, top: '30%' }}
      >
        <div
          style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: 'var(--wire-dc)',
            pointerEvents: 'none',
          }}
        />
      </Handle>
      <Handle
        type="source"
        position={Position.Right}
        id="minus"
        title="BAT-"
        isConnectable={isConnectable}
        style={{ ...HANDLE_BASE_STYLE, top: '70%' }}
      >
        <div
          style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: 'var(--wire-dc-minus)',
            pointerEvents: 'none',
          }}
        />
      </Handle>
    </ChargerNodeShell>
  );
};

export default React.memo(MpptControllerNode);
