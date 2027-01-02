'use client';

import type React from 'react';
import { cn } from '@/lib/utils';
import { evaluateNodeRcdBadgeStatus } from '../../lib/acProtection';
import { rcdBadgeToneClass } from '../nodes/rcdBadgeStyle';

export type AcProtectionSourceType = 'shorePower' | 'inverter' | 'powerstation';

export interface AcProtectionFieldsetProps {
  sourceType: AcProtectionSourceType;
  idPrefix: string;
  data: Record<string, unknown>;
  onUpdateFields: (patch: Record<string, unknown>) => void;
}

function strValue(data: Record<string, unknown>, key: string): string {
  const val = data[key];
  return typeof val === 'string' ? val : '';
}

export function AcProtectionFieldset({
  sourceType,
  idPrefix,
  data,
  onUpdateFields,
}: AcProtectionFieldsetProps) {
  const isShorePower = sourceType === 'shorePower';
  const hasRcd = data.hasRcd === true;
  const rcdTypeValue = strValue(data, 'rcdType') || 'A';
  const rcdBadge = evaluateNodeRcdBadgeStatus({
    hasRcd: data.hasRcd,
    rcdType: data.rcdType,
    rcdProofNoSmoothDc: data.rcdProofNoSmoothDc,
    sourceKind: isShorePower ? 'shore' : 'inverter',
  });

  const handleRcdToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    const checked = event.target.checked;
    onUpdateFields(
      checked
        ? {
            hasRcd: true,
            rcdType: strValue(data, 'rcdType') || 'A',
          }
        : {
            hasRcd: false,
            rcdType: undefined,
            rcdProofNoSmoothDc: undefined,
          }
    );
  };

  return (
    <fieldset className="space-y-3 rounded border border-border bg-card p-3">
      <legend className="px-1 text-xs font-semibold text-foreground">AC-Schutz &amp; FI (RCD)</legend>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={hasRcd}
            onChange={handleRcdToggle}
            className="h-4 w-4 rounded border-control-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          />
          <span>{isShorePower ? 'Mit FI/LS (RCD)' : 'Integrierter FI-Schutzschalter (RCD)'}</span>
        </label>
        <div
          data-testid="custom-preset-rcd-preview"
          data-rcd-status={rcdBadge.status}
          className={cn(
            'inline-flex w-fit items-center rounded border px-2 py-0.5 text-xs font-semibold',
            rcdBadgeToneClass(rcdBadge.status)
          )}
        >
          {rcdBadge.label}
        </div>
      </div>

      {!isShorePower && (
        <div className="flex flex-col">
          <label
            htmlFor={`${idPrefix}-neutralEarthBond`}
            className="mb-1 text-xs font-medium text-foreground"
          >
            Netzform / N-PE
          </label>
          <select
            id={`${idPrefix}-neutralEarthBond`}
            value={strValue(data, 'neutralEarthBond')}
            onChange={(e) =>
              onUpdateFields({
                neutralEarthBond: e.target.value === '' ? undefined : e.target.value,
              })
            }
            className="h-9 rounded border border-control-border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <option value="">Unbekannt / nicht angegeben</option>
            <option value="never">IT-Netz (isoliert)</option>
            <option value="dynamic">Umschaltrelais (TN-Insel)</option>
            <option value="always">Feste N-PE-Brücke (TN)</option>
          </select>
        </div>
      )}

      {hasRcd && (
        <div className={cn('grid grid-cols-1 gap-3', !isShorePower && 'sm:grid-cols-2')}>
          <div className="flex flex-col">
            <label htmlFor={`${idPrefix}-rcdType`} className="mb-1 text-xs font-medium text-foreground">
              FI-Typ
            </label>
            <select
              id={`${idPrefix}-rcdType`}
              value={rcdTypeValue}
              onChange={(e) => onUpdateFields({ rcdType: e.target.value })}
              className="h-9 rounded border border-control-border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <option value="A">Typ A</option>
              <option value="F">Typ F</option>
              <option value="B">Typ B</option>
              <option value="AC">Typ AC</option>
            </select>
          </div>
          {!isShorePower && (
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground sm:mt-5">
              <input
                type="checkbox"
                checked={Boolean(data.rcdProofNoSmoothDc)}
                onChange={(e) => onUpdateFields({ rcdProofNoSmoothDc: e.target.checked })}
                className="h-4 w-4 rounded border-control-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              />
              <span>Herstellernachweis: keine glatten Gleichfehlerströme</span>
            </label>
          )}
        </div>
      )}
    </fieldset>
  );
}
