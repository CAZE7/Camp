'use client';
import type React from 'react';
import { Handle, type Position } from '@xyflow/react';
import type { HandleDomainValue, HandleType } from '../../lib/domain/handleDomains';

export type SchematicHandleDomain = HandleDomainValue | 'WATER';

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

export interface SchematicTerminalProps {
  id: string;
  type: HandleType;
  position: Position;
  domain: SchematicHandleDomain;
  dotColor: string;
  pinLabel: string;
  accessibleLabel: string;
  title?: string;
  isConnectable?: boolean;
  top?: string;
  style?: React.CSSProperties;
}

/**
 * Gemeinsames Anschlusspunkt-Grundelement für Elektro- und Wasser-Bauteile.
 *
 * Hält die React-Flow-`<Handle>`-Hülle, den 8-px-Polpunkt (`<div>`) und die
 * nicht-interaktive Pin-Markierung (`<span className="electric-terminal__pin">`)
 * zentral zusammen. Barrierefreie Rollen und Namen werden zentral durch
 * `useAccessibleHandles` in `FlowCanvas.tsx` aus `data-handle-label` gesetzt.
 */
export function SchematicTerminal({
  id,
  type,
  position,
  domain,
  dotColor,
  pinLabel,
  accessibleLabel,
  title,
  isConnectable,
  top,
  style,
}: SchematicTerminalProps) {
  return (
    <Handle
      type={type}
      position={position}
      id={id}
      title={title ?? accessibleLabel}
      isConnectable={isConnectable}
      data-handle-domain={domain}
      data-handle-label={accessibleLabel}
      style={{
        ...HANDLE_BASE_STYLE,
        ...(top !== undefined ? { top } : {}),
        ...style,
      }}
    >
      <div
        style={{
          width: '8px',
          height: '8px',
          borderRadius: '50%',
          background: dotColor,
          pointerEvents: 'none',
        }}
      />
      <span className="electric-terminal__pin" aria-hidden="true" data-pin-label={pinLabel}>
        {pinLabel}
      </span>
    </Handle>
  );
}
