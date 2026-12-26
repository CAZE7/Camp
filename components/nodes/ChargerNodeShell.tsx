'use client';
import { useContext, type ReactNode } from 'react';
import { type ChargerNodeData } from './types';
import { useInlineNodeEditing } from './hooks/useInlineNodeEditing';
import { NodeSymbol, type NodeSymbolKind } from './NodeSymbol';
import { DesignatorContext, resolvedDesignator } from './designators';
import { formatNumberDe } from './formatNumber';
import {
  resolveConverterEfficiency,
  type ConverterEfficiencyKind,
} from '../../lib/domain/converterEfficiency';

export interface ChargerNodeShellProps<TData extends ChargerNodeData = ChargerNodeData> {
  id: string;
  data: TData;
  selected?: boolean;
  symbolKind: NodeSymbolKind;
  defaultLabel: string;
  extraMetrics?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

export function ChargerNodeShell<TData extends ChargerNodeData = ChargerNodeData>({
  id,
  data,
  selected,
  symbolKind,
  defaultLabel,
  extraMetrics,
  footer,
  children,
}: ChargerNodeShellProps<TData>) {
  const { editingField, tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown } =
    useInlineNodeEditing(id);
  const designators = useContext(DesignatorContext);
  const displayLabel = data.label || defaultLabel;
  const efficiencyKind: ConverterEfficiencyKind =
    symbolKind === 'mpptController' || symbolKind === 'dcdcCharger' || symbolKind === 'acBatteryCharger'
      ? symbolKind
      : 'charger';
  const resolvedEfficiency = resolveConverterEfficiency(efficiencyKind, data.efficiency);

  return (
    <div
      data-selected={selected || undefined}
      className={`node-card de-node-card custom-drag-handle w-48 p-3 ${selected ? 'node-card--selected' : ''} ${selected ? 'de-node-card--selected' : ''}`}
    >
      <NodeSymbol kind={symbolKind} dinCode={resolvedDesignator(designators, id, data)} />
      {editingField === 'label' ? (
        <input
          autoFocus
          className="mb-2 min-h-11 w-full rounded border border-border px-1 text-center text-sm font-bold"
          value={tempValue}
          onChange={(e) => setTempValue(e.target.value)}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
      ) : (
        <div
          className="mb-2 cursor-text text-center text-sm font-bold"
          onDoubleClick={() => handleDoubleClick('label', displayLabel)}
          title={displayLabel}
        >
          {displayLabel}
        </div>
      )}
      <div className="measure flex flex-col gap-1 text-xs text-muted-foreground">
        {editingField === 'amps' ? (
          <div className="flex items-center gap-1">
            <span>Ladeleistung:</span>
            <input
              autoFocus
              type="text"
              className="min-h-11 w-16 rounded border border-border px-1 text-xs"
              value={tempValue}
              onChange={(e) => setTempValue(e.target.value)}
              onBlur={handleBlur}
              onKeyDown={handleKeyDown}
            />
            <span>A</span>
          </div>
        ) : (
          <div className="cursor-text" onDoubleClick={() => handleDoubleClick('amps', data.amps || 0)}>
            Ladeleistung: {formatNumberDe(data.amps ?? 0)} A
          </div>
        )}
        <div>Effizienz: {formatNumberDe(resolvedEfficiency.percent)}%</div>
        {extraMetrics}
      </div>
      {footer}
      {children}
    </div>
  );
}
