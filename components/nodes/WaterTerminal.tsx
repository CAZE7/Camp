'use client';
import type React from 'react';
import { type Position } from '@xyflow/react';
import type { HandleType } from '../../lib/domain/handleDomains';
import { WATER_GRAY_SOURCE_TYPES, WATER_GRAY_TARGET_TYPES } from '../../lib/domain/connectionPolicy';
import { SchematicTerminal } from './SchematicTerminal';

/**
 * Leitet die CSS-Signalfarbe eines Wasser-Anschlusspunkts aus Knotentyp und
 * Richtung ab — analog zu `WaterPipeEdge.tsx` (`--pipe-fresh`, `--pipe-gray`,
 * `--de-pipe-hot`).
 */
export function getWaterTerminalDotColor(nodeType: string | undefined, handleType: HandleType): string {
  if (nodeType === 'grayWaterTank') return 'var(--pipe-gray)';
  if (handleType === 'source') {
    if (nodeType === 'sink' || nodeType === 'shower') return 'var(--pipe-gray)';
    if (nodeType === 'boiler' || nodeType === 'mixingValve') return 'var(--de-pipe-hot)';
    return 'var(--pipe-fresh)';
  }
  if (nodeType === 'mixingValve') return 'var(--de-pipe-hot)';
  return 'var(--pipe-fresh)';
}

/**
 * Kompakte, farbunabhängige Pin-Markierung neben dem Wasser-Anschlusspunkt
 * (WCAG 1.4.1 — Use of Color).
 */
export function getWaterTerminalPinLabel(handleType: HandleType): string {
  return handleType === 'source' ? 'OUT' : 'IN';
}

/**
 * Semantisches deutsches Label für Screenreader (`data-handle-label`), das
 * `useAccessibleHandles` in `FlowCanvas.tsx` direkt liest und das die sichtbare
 * Pin-Markierung für WCAG 2.5.3 einschließt.
 */
export function getWaterTerminalAccessibleLabel(handleType: HandleType, nodeType?: string): string {
  if (handleType === 'source') {
    if (typeof nodeType === 'string' && WATER_GRAY_SOURCE_TYPES.includes(nodeType)) {
      return 'OUT – Abwasserausgang';
    }
    return 'OUT – Wasserausgang';
  }
  if (typeof nodeType === 'string' && WATER_GRAY_TARGET_TYPES.includes(nodeType)) {
    return 'IN – Abwassereingang';
  }
  return 'IN – Wassereingang';
}

export interface WaterTerminalProps {
  nodeType?: string;
  id: string;
  type: HandleType;
  position: Position;
  isConnectable?: boolean;
  top?: string;
  pinLabel?: string;
  accessibleLabel?: string;
  title?: string;
  style?: React.CSSProperties;
}

export function WaterTerminal({
  nodeType,
  id,
  type,
  position,
  isConnectable,
  top,
  pinLabel,
  accessibleLabel,
  title,
  style,
}: WaterTerminalProps) {
  const dotColor = getWaterTerminalDotColor(nodeType, type);
  const resolvedPinLabel = pinLabel ?? getWaterTerminalPinLabel(type);
  const resolvedAccessibleLabel = accessibleLabel ?? getWaterTerminalAccessibleLabel(type, nodeType);

  return (
    <SchematicTerminal
      id={id}
      type={type}
      position={position}
      domain="WATER"
      dotColor={dotColor}
      pinLabel={resolvedPinLabel}
      accessibleLabel={resolvedAccessibleLabel}
      title={title}
      isConnectable={isConnectable}
      top={top}
      style={style}
    />
  );
}
