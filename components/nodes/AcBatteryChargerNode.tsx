'use client';
import React from 'react';
import { Handle, Position } from '@xyflow/react';
import { type AcBatteryChargerNodeData, type PlannerNodeProps } from './types';
import { ChargerNodeShell } from './ChargerNodeShell';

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
      <Handle
        type="target"
        position={Position.Left}
        id="ac_in"
        title="230 V AC Eingang"
        isConnectable={isConnectable}
        style={{ ...HANDLE_BASE_STYLE, top: '50%' }}
      >
        <div
          style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: 'var(--wire-ac)',
            pointerEvents: 'none',
          }}
        />
      </Handle>
      <Handle
        type="source"
        position={Position.Right}
        id="plus"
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

export default React.memo(AcBatteryChargerNode);
