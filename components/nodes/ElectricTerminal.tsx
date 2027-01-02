'use client';
import type React from 'react';
import { type Position } from '@xyflow/react';
import { handleDomain, type HandleDomainValue, type HandleType } from '../../lib/domain/handleDomains';
import { parseFusedBusbarSlotHandle } from '../../lib/domain/fusedBusbar';
import { SchematicTerminal } from './SchematicTerminal';

/** Standard-Vertikalpositionen für elektrische Klemmen (Single Source of Truth im JSX). */
export const TERMINAL_TOP_DUAL_PLUS = '20%';
export const TERMINAL_TOP_DUAL_MINUS = '80%';
export const TERMINAL_TOP_CENTER = '50%';

/**
 * Leitet die CSS-Signalfarbe des Anschlusspunkts aus der zentralen
 * Domänen-Autorität (`handleDomain`) und der Polung ab.
 */
export function getTerminalDotColor(nodeType: string, handleId: string, handleType: HandleType): string {
  const domain = handleDomain(nodeType, handleId, handleType);
  if (domain === 'AC_230V') return 'var(--wire-ac)';
  if (handleId === 'minus' || handleId.endsWith('-minus') || handleId.endsWith('_minus'))
    return 'var(--wire-dc-minus)';
  if (domain === 'Solar') return 'var(--wire-solar)';
  return 'var(--wire-dc)';
}

/**
 * Kompakte, farbunabhängige Pin-Markierung neben dem Anschlusspunkt
 * (WCAG 1.4.1 — Use of Color).
 */
export function getTerminalPinLabel(nodeType: string, handleId: string, handleType: HandleType): string {
  if (nodeType === 'transferSwitch') {
    if (handleId === 'ac_shore_in') return 'Land';
    if (handleId === 'ac_inv_in') return 'WR';
    if (handleId === 'ac_out') return '230V';
  }
  if (nodeType === 'powerstation') {
    if (handleId === 'pv_plus') return 'PV+';
    if (handleId === 'pv_minus') return 'PV−';
    if (handleId === 'dc_in_plus') return 'DC+';
    if (handleId === 'dc_in_minus') return 'DC−';
    if (handleId === 'ac_in') return 'AC-In';
    if (handleId === 'dc_out_plus') return 'DC-Out+';
    if (handleId === 'dc_out_minus') return 'DC-Out−';
    if (handleId === 'ac_out') return '230V';
  }
  if (nodeType === 'fusedBusbar') {
    const slot = parseFusedBusbarSlotHandle(handleId);
    if (slot) return `F${slot.slot}${slot.polarity === 'minus' ? '−' : '+'}`;
    if (handleType === 'source') return handleId === 'minus' ? 'BUS−' : 'BUS+';
    return handleId === 'minus' ? 'IN−' : 'IN+';
  }
  const domain = handleDomain(nodeType, handleId, handleType);
  if (domain === 'AC_230V') return '230V';
  if (domain === 'Solar') {
    return handleId === 'minus' ? 'PV−' : 'PV+';
  }
  if (nodeType === 'ground') return 'GND';
  return handleId === 'minus' ? '−' : '+';
}

/**
 * Semantisches deutsches Label für Screenreader (`data-handle-label`), das
 * `useAccessibleHandles` in `FlowCanvas.tsx` vor dem Legacy-Fallback liest.
 */
export function getTerminalAccessibleLabel(
  nodeType: string,
  handleId: string,
  handleType: HandleType
): string {
  if (nodeType === 'transferSwitch') {
    if (handleId === 'ac_shore_in') return 'Land – Landstrom 230V';
    if (handleId === 'ac_inv_in') return 'WR – Wechselrichter 230V';
    if (handleId === 'ac_out') return '230V';
  }
  if (nodeType === 'powerstation') {
    if (handleId === 'pv_plus') return 'PV+ Solar Plus';
    if (handleId === 'pv_minus') return 'PV− Solar Minus';
    if (handleId === 'dc_in_plus') return 'DC-In Plus – Ladeeingang';
    if (handleId === 'dc_in_minus') return 'DC-In Minus – Ladeeingang';
    if (handleId === 'ac_in') return 'AC-In – 230V Landstrom';
    if (handleId === 'dc_out_plus') return 'DC-Out Plus – DC-Ausgang';
    if (handleId === 'dc_out_minus') return 'DC-Out Minus – DC-Ausgang';
    if (handleId === 'ac_out') return '230V Out – AC-Ausgang';
  }
  if (nodeType === 'fusedBusbar') {
    const slot = parseFusedBusbarSlotHandle(handleId);
    if (slot) {
      const pole = slot.polarity === 'minus' ? 'Minus' : 'Plus';
      return handleType === 'target' ? `F${slot.slot} ${pole} – Eingang` : `F${slot.slot} ${pole} – Abgang`;
    }
    if (handleType === 'source') {
      return handleId === 'minus' ? 'BUS Minus – Sammelschiene Ausgang' : 'BUS Plus – Sammelschiene Ausgang';
    }
    return handleId === 'minus' ? 'IN Minus – Sammelschiene Eingang' : 'IN Plus – Sammelschiene Eingang';
  }
  const domain = handleDomain(nodeType, handleId, handleType);
  if (domain === 'AC_230V') {
    if (
      (nodeType === 'inverter' || nodeType === 'electroblock') &&
      handleId === 'ac_in' &&
      handleType === 'target'
    ) {
      return '230V Landstrom';
    }
    return '230V';
  }
  if (domain === 'Solar') {
    return handleId === 'minus' ? 'PV− Solar Minus' : 'PV+ Solar Plus';
  }
  if (nodeType === 'ground') return 'GND Masse';
  return handleId === 'minus' ? 'Minus' : 'Plus';
}

export interface ElectricTerminalProps {
  nodeType: string;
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

export function ElectricTerminal({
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
}: ElectricTerminalProps) {
  const domain: HandleDomainValue = handleDomain(nodeType, id, type);
  const dotColor = getTerminalDotColor(nodeType, id, type);
  const resolvedPinLabel = pinLabel ?? getTerminalPinLabel(nodeType, id, type);
  const resolvedAccessibleLabel = accessibleLabel ?? getTerminalAccessibleLabel(nodeType, id, type);

  return (
    <SchematicTerminal
      id={id}
      type={type}
      position={position}
      domain={domain}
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
