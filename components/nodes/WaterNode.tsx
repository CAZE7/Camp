'use client';
import React from 'react';
import { Handle, Position } from '@xyflow/react';
import { type PlannerNodeProps, type WaterNodeData } from './types';

function formatWaterNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace('.', ',');
}

function waterSpecSubtitle(type: string | undefined, data: WaterNodeData): string | null {
  if (type === 'freshWaterTank' || type === 'grayWaterTank') {
    return typeof data.capacityLiters === 'number' && data.capacityLiters > 0
      ? `${formatWaterNumber(data.capacityLiters)} L`
      : null;
  }
  if (type === 'pump') {
    const parts: string[] = [];
    if (typeof data.flowRateLpm === 'number' && data.flowRateLpm > 0) {
      parts.push(`${formatWaterNumber(data.flowRateLpm)} L/min`);
    }
    if (typeof data.cutoffPressureBar === 'number' && data.cutoffPressureBar > 0) {
      parts.push(`${formatWaterNumber(data.cutoffPressureBar)} bar`);
    }
    if (parts.length === 0 && typeof data.watts === 'number' && data.watts > 0) {
      parts.push(`${formatWaterNumber(data.watts)} W`);
    }
    return parts.length > 0 ? parts.join(' · ') : null;
  }
  if (type === 'boiler') {
    const parts: string[] = [];
    if (typeof data.boilerVolumeLiters === 'number' && data.boilerVolumeLiters > 0) {
      parts.push(`${formatWaterNumber(data.boilerVolumeLiters)} L`);
    }
    if (typeof data.maxPressureBar === 'number' && data.maxPressureBar > 0) {
      parts.push(`max ${formatWaterNumber(data.maxPressureBar)} bar`);
    }
    return parts.length > 0 ? parts.join(' · ') : null;
  }
  if (type === 'frostDrain') {
    return data.frostDrainProtected === false ? 'Inaktiv' : 'Frostschutz aktiv';
  }
  return null;
}

const WaterNode = function ({ data, isConnectable, selected, type }: PlannerNodeProps<WaterNodeData>) {
  // D-1: Tints aus Signaltokens (siehe .tint-* in globals.css) statt
  // Tailwind-Palettenfarben — dadurch stimmen hell und dunkel automatisch.
  let bgColor = 'bg-warn-info-bg';
  let borderColor = 'border-[color:var(--pipe-fresh)]';

  if (type === 'grayWaterTank') {
    bgColor = 'tint-gray-water';
    borderColor = 'border-[color:var(--pipe-gray)]';
  } else if (type === 'freshWaterTank') {
    bgColor = 'tint-fresh';
    borderColor = 'border-[color:var(--pipe-fresh)]';
  } else if (type === 'pump') {
    bgColor = 'tint-pump';
    borderColor = 'border-[color:var(--pipe-fresh)]';
  } else if (type === 'accumulator') {
    bgColor = 'tint-acc';
    borderColor = 'border-[color:var(--wire-ac)]';
  } else if (type === 'preFilter' || type === 'drinkingFilter') {
    bgColor = 'tint-filter';
    borderColor = 'border-[color:var(--ok)]';
  } else if (type === 'boiler' || type === 'mixingValve') {
    bgColor = 'bg-warn-info-bg';
    borderColor = 'border-[color:var(--de-pipe-hot)]';
  } else if (type === 'frostDrain') {
    bgColor = 'tint-fresh';
    borderColor = 'border-[color:var(--ok)]';
  }

  const subtitle = waterSpecSubtitle(type, data);

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-48 p-3 ${bgColor} ${borderColor} ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <div
        className={`${subtitle ? 'mb-0.5' : 'mb-2'} text-center text-sm font-bold`}
        title={data.label || 'Wasser-Komponente'}
      >
        {data.label || 'Wasser-Komponente'}
      </div>
      {subtitle && (
        <div className="mb-1 text-center font-mono text-xs text-muted-foreground tabular-nums">
          {subtitle}
        </div>
      )}

      {/* Target handle (Input) */}
      <Handle
        type="target"
        position={Position.Left}
        id="in"
        isConnectable={isConnectable}
        style={{
          background: 'transparent',
          border: 'none',
          width: '24px',
          height: '24px',
          zIndex: 10,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          top: '50%',
        }}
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

      {/* Source handle (Output) */}
      <Handle
        type="source"
        position={Position.Right}
        id="out"
        isConnectable={isConnectable}
        style={{
          background: 'transparent',
          border: 'none',
          width: '24px',
          height: '24px',
          zIndex: 10,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          top: '50%',
        }}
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
    </div>
  );
};
export default React.memo(WaterNode);
