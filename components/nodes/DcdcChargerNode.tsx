'use client';
import React from 'react';
import { Handle, Position } from '@xyflow/react';
import { type DcdcChargerNodeData, type PlannerNodeProps } from './types';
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
      <Handle
        type="target"
        position={Position.Left}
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
        type="target"
        position={Position.Left}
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

export default React.memo(DcdcChargerNode);
