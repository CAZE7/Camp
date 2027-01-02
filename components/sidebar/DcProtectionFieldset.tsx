'use client';

import type React from 'react';
import { getNumericFieldBounds } from '../../lib/nodeSchema';
import { FUSE_TYPE_LABELS, FUSE_TYPES, isFuseType } from '../../lib/shortCircuit';
import { NumberField, numValue, strValue } from './CustomPresetFormFields';

export type DcProtectionSourceType = 'fuse' | 'busbar';

export interface DcProtectionFieldsetProps {
  sourceType: DcProtectionSourceType;
  idPrefix: string;
  data: Record<string, unknown>;
  fieldErrors: Record<string, string>;
  onUpdateField: (key: string, value: unknown) => void;
  onUpdateFields: (patch: Record<string, unknown>) => void;
}

export function DcProtectionFieldset({
  sourceType,
  idPrefix,
  data,
  fieldErrors,
  onUpdateField,
  onUpdateFields,
}: DcProtectionFieldsetProps) {
  if (sourceType === 'fuse') {
    const hasDetails =
      data.fuseMaxVoltageV !== undefined ||
      data.fuseBreakingCapacity !== undefined ||
      data.i2A !== undefined ||
      Boolean(fieldErrors.fuseMaxVoltageV || fieldErrors.fuseBreakingCapacity || fieldErrors.i2A);

    return (
      <fieldset className="space-y-2 rounded border border-border bg-card p-3">
        <legend className="px-1 text-xs font-semibold text-foreground">
          DC-Schutz &amp; Datenblatt (optional)
        </legend>
        <details open={hasDetails}>
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
            Spannungsfestigkeit, Abschaltvermögen &amp; Prüfstrom I₂
          </summary>
          <div className="grid grid-cols-1 gap-3 pt-2.5 sm:grid-cols-3">
            <NumberField
              id={`${idPrefix}-fuseMaxVoltageV`}
              label="Max. DC-Spannung (V)"
              placeholder="z. B. 58 oder 70"
              value={numValue(data, 'fuseMaxVoltageV')}
              bounds={getNumericFieldBounds('fuse', 'fuseMaxVoltageV')}
              error={fieldErrors.fuseMaxVoltageV}
              onChange={(v) => onUpdateField('fuseMaxVoltageV', v)}
            />
            <NumberField
              id={`${idPrefix}-fuseBreakingCapacity`}
              label="Abschaltvermögen (A)"
              placeholder="z. B. 2000"
              value={numValue(data, 'fuseBreakingCapacity')}
              bounds={getNumericFieldBounds('fuse', 'fuseBreakingCapacity')}
              error={fieldErrors.fuseBreakingCapacity}
              onChange={(v) => onUpdateField('fuseBreakingCapacity', v)}
            />
            <NumberField
              id={`${idPrefix}-i2A`}
              label="Prüfstrom I₂ (A)"
              placeholder="z. B. 160"
              value={numValue(data, 'i2A')}
              bounds={getNumericFieldBounds('fuse', 'i2A')}
              error={fieldErrors.i2A}
              onChange={(v) => onUpdateField('i2A', v)}
            />
          </div>
        </details>
      </fieldset>
    );
  }

  const isFused = data.fused === true;
  const selectedFuseType = strValue(data, 'fuseType');

  const handleFusedToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    const checked = event.target.checked;
    onUpdateFields(
      checked
        ? { fused: true }
        : {
            fused: false,
            fuseSlots: undefined,
            branchFuseRating: undefined,
            fuseType: undefined,
            fuseMaxVoltageV: undefined,
            fuseBreakingCapacity: undefined,
          }
    );
  };

  return (
    <fieldset className="space-y-3 rounded border border-border bg-card p-3">
      <legend className="px-1 text-xs font-semibold text-foreground">
        DC-Schutz &amp; integrierte Sicherungen
      </legend>

      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
        <input
          id={`${idPrefix}-fused`}
          type="checkbox"
          checked={isFused}
          onChange={handleFusedToggle}
          className="h-4 w-4 rounded border-control-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        />
        <span>Integrierte Sicherungen</span>
      </label>

      {isFused && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <NumberField
            id={`${idPrefix}-fuseSlots`}
            label="Sicherungsplätze"
            placeholder="z. B. 6"
            value={numValue(data, 'fuseSlots')}
            bounds={getNumericFieldBounds('busbar', 'fuseSlots')}
            error={fieldErrors.fuseSlots}
            onChange={(v) => onUpdateField('fuseSlots', v)}
          />
          <NumberField
            id={`${idPrefix}-branchFuseRating`}
            label="Abgangssicherung (A)"
            placeholder="z. B. 15"
            value={numValue(data, 'branchFuseRating')}
            bounds={getNumericFieldBounds('busbar', 'branchFuseRating')}
            error={fieldErrors.branchFuseRating}
            onChange={(v) => onUpdateField('branchFuseRating', v)}
          />
          <div className="flex flex-col">
            <label htmlFor={`${idPrefix}-fuseType`} className="mb-1 text-xs font-medium text-foreground">
              Sicherungs-Bauform
            </label>
            <select
              id={`${idPrefix}-fuseType`}
              value={selectedFuseType}
              onChange={(event) => {
                const next = event.target.value;
                if (next === '') {
                  onUpdateField('fuseType', undefined);
                } else if (isFuseType(next)) {
                  onUpdateField('fuseType', next);
                }
              }}
              className="h-9 rounded border border-control-border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <option value="">— nicht angegeben —</option>
              {FUSE_TYPES.map((ft) => (
                <option key={ft} value={ft}>
                  {FUSE_TYPE_LABELS[ft]}
                </option>
              ))}
            </select>
          </div>
          <NumberField
            id={`${idPrefix}-fuseMaxVoltageV`}
            label="Max. DC-Spannung (V)"
            placeholder="z. B. 32 oder 58"
            value={numValue(data, 'fuseMaxVoltageV')}
            bounds={getNumericFieldBounds('busbar', 'fuseMaxVoltageV')}
            error={fieldErrors.fuseMaxVoltageV}
            onChange={(v) => onUpdateField('fuseMaxVoltageV', v)}
          />
          <NumberField
            id={`${idPrefix}-fuseBreakingCapacity`}
            label="Abschaltvermögen (A)"
            placeholder="z. B. 2000"
            value={numValue(data, 'fuseBreakingCapacity')}
            bounds={getNumericFieldBounds('busbar', 'fuseBreakingCapacity')}
            error={fieldErrors.fuseBreakingCapacity}
            onChange={(v) => onUpdateField('fuseBreakingCapacity', v)}
          />
        </div>
      )}
    </fieldset>
  );
}
