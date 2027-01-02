'use client';

import { cn } from '@/lib/utils';
import { formatNumericBoundsError, isNumericValueWithinBounds } from '../../lib/domain/customPresets';
import {
  FUSED_BUSBAR_SLOTS,
  readFusedBusbarSlot,
  type FusedBusbarSlotNumber,
} from '../../lib/domain/fusedBusbar';
import { getNumericFieldBounds } from '../../lib/nodeSchema';
import { FUSE_TYPE_LABELS, FUSE_TYPES, isFuseType } from '../../lib/shortCircuit';
import { DraftDecimalInput, NumberField, numValue } from './CustomPresetFormFields';

export interface FusedBusbarSlotsFieldsetProps {
  idPrefix: string;
  data: Record<string, unknown>;
  fieldErrors: Record<string, string>;
  onUpdateField: (key: string, value: unknown) => void;
}

export function FusedBusbarSlotsFieldset({
  idPrefix,
  data,
  fieldErrors,
  onUpdateField,
}: FusedBusbarSlotsFieldsetProps) {
  return (
    <fieldset className="space-y-3 rounded border border-border bg-card p-3">
      <legend className="px-1 text-xs font-semibold text-foreground">Abgänge F1–F4 &amp; DC-Schutz</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {FUSED_BUSBAR_SLOTS.map((slotNum: FusedBusbarSlotNumber) => {
          const slot = readFusedBusbarSlot(data, slotNum);
          const slotField = `slot${slotNum}Rating`;
          const maxVoltageField = `slot${slotNum}MaxVoltageV`;
          const breakingCapacityField = `slot${slotNum}BreakingCapacityA`;
          const slotBounds = getNumericFieldBounds('fusedBusbar', slotField);
          const rawSlotRating = data[slotField];
          const slotInlineError =
            slotBounds &&
            typeof rawSlotRating === 'number' &&
            !isNumericValueWithinBounds(rawSlotRating, slotBounds)
              ? formatNumericBoundsError(slotBounds)
              : undefined;
          const slotError = fieldErrors[slotField] ?? slotInlineError;
          const slotErrorId = `${idPrefix}-slot-${slotNum}-error`;
          const hasSlotProtection =
            data[maxVoltageField] !== undefined ||
            data[breakingCapacityField] !== undefined ||
            Boolean(fieldErrors[maxVoltageField] || fieldErrors[breakingCapacityField]);

          return (
            <div key={slotNum} className="space-y-2 rounded border border-border bg-card p-2.5">
              <div className="font-mono text-xs font-semibold text-foreground">Abgang F{slotNum}</div>
              <input
                type="text"
                aria-label={`Abgang F${slotNum} Bezeichnung`}
                value={slot.label}
                onChange={(e) => onUpdateField(`slot${slotNum}Label`, e.target.value)}
                placeholder={`Abgang ${slotNum}`}
                className="h-8 w-full rounded border border-control-border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <DraftDecimalInput
                  min="1"
                  max={slotBounds?.max}
                  aria-label={`Abgang F${slotNum} Strom in A`}
                  aria-invalid={slotError ? 'true' : undefined}
                  aria-describedby={slotError ? slotErrorId : undefined}
                  value={
                    typeof rawSlotRating === 'number'
                      ? String(rawSlotRating)
                      : slot.rating !== null
                        ? String(slot.rating)
                        : ''
                  }
                  placeholder="offen"
                  onValueChange={(v) => onUpdateField(slotField, v)}
                  className={cn(
                    'h-8 w-full rounded border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:outline-none md:text-xs',
                    slotError
                      ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive'
                      : 'border-control-border focus-visible:border-ring focus-visible:ring-ring'
                  )}
                />
                <select
                  aria-label={`Abgang F${slotNum} Sicherungsbauform`}
                  value={slot.fuseType ?? ''}
                  onChange={(e) => {
                    const next = e.target.value;
                    if (next === '') {
                      onUpdateField(`slot${slotNum}FuseType`, undefined);
                    } else if (isFuseType(next)) {
                      onUpdateField(`slot${slotNum}FuseType`, next);
                    }
                  }}
                  className="h-8 w-full rounded border border-control-border bg-card px-1.5 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <option value="">— nicht angegeben —</option>
                  {FUSE_TYPES.map((ft) => (
                    <option key={ft} value={ft}>
                      {FUSE_TYPE_LABELS[ft]}
                    </option>
                  ))}
                </select>
              </div>
              {slotError && (
                <p id={slotErrorId} className="text-xs font-medium text-destructive">
                  {slotError}
                </p>
              )}
              <details open={hasSlotProtection} className="pt-1">
                <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                  DC-Schutz F{slotNum} (Max. V / Abschaltvermögen)
                </summary>
                <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2">
                  <NumberField
                    id={`${idPrefix}-slot${slotNum}-maxVoltageV`}
                    label={`Abgang F${slotNum} Max. DC-Spannung (V)`}
                    placeholder="z. B. 58"
                    inputClassName="h-8"
                    value={numValue(data, maxVoltageField)}
                    bounds={getNumericFieldBounds('fusedBusbar', maxVoltageField)}
                    error={fieldErrors[maxVoltageField]}
                    onChange={(v) => onUpdateField(maxVoltageField, v)}
                  />
                  <NumberField
                    id={`${idPrefix}-slot${slotNum}-breakingCapacityA`}
                    label={`Abgang F${slotNum} Abschaltvermögen (A)`}
                    placeholder="z. B. 2000"
                    inputClassName="h-8"
                    value={numValue(data, breakingCapacityField)}
                    bounds={getNumericFieldBounds('fusedBusbar', breakingCapacityField)}
                    error={fieldErrors[breakingCapacityField]}
                    onChange={(v) => onUpdateField(breakingCapacityField, v)}
                  />
                </div>
              </details>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
