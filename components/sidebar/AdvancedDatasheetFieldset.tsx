'use client';

import { getNumericFieldBounds, type NumericFieldBounds } from '../../lib/nodeSchema';
import { SOLAR_TEMP_COEFF_PERCENT_THRESHOLD } from '../../lib/solar';
import { NumberField, numValue } from './CustomPresetFormFields';

export type DatasheetSourceType = 'battery' | 'solar' | 'inverter' | 'shorePower';

export interface AdvancedDatasheetFieldsetProps {
  sourceType: DatasheetSourceType;
  idPrefix: string;
  data: Record<string, unknown>;
  fieldErrors: Record<string, string>;
  onUpdateField: (key: string, value: unknown) => void;
}

const SOLAR_TEMP_COEFF_PERCENT_BOUNDS: NumericFieldBounds = {
  min: -2,
  max: 0,
  allowZero: true,
};

function formatSolarTempCoeffPercent(raw: unknown): string {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return '';
  const percent = raw <= -SOLAR_TEMP_COEFF_PERCENT_THRESHOLD && raw >= -2 ? raw : raw * 100;
  return String(Number(percent.toPrecision(12)));
}

export function AdvancedDatasheetFieldset({
  sourceType,
  idPrefix,
  data,
  fieldErrors,
  onUpdateField,
}: AdvancedDatasheetFieldsetProps) {
  if (sourceType === 'battery') {
    const hasDetails =
      data.internalResistance !== undefined ||
      data.peukertExponent !== undefined ||
      data.hasInternalBms === true ||
      data.hasExternalBms === true ||
      Boolean(fieldErrors.internalResistance || fieldErrors.peukertExponent);

    return (
      <fieldset className="space-y-2 rounded border border-border bg-card p-3">
        <legend className="px-1 text-xs font-semibold text-foreground">
          Erweiterte Datenblattwerte (optional)
        </legend>
        <details open={hasDetails}>
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
            Innenwiderstand, Peukert-Exponent &amp; BMS-Ausstattung
          </summary>
          <div className="space-y-3 pt-2.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <NumberField
                id={`${idPrefix}-internalResistance`}
                label="Innenwiderstand (mΩ)"
                placeholder="z. B. 3"
                value={numValue(data, 'internalResistance')}
                bounds={getNumericFieldBounds('battery', 'internalResistance')}
                error={fieldErrors.internalResistance}
                onChange={(v) => onUpdateField('internalResistance', v)}
              />
              <NumberField
                id={`${idPrefix}-peukertExponent`}
                label="Peukert-Exponent (k)"
                placeholder="z. B. 1,05"
                value={numValue(data, 'peukertExponent')}
                bounds={getNumericFieldBounds('battery', 'peukertExponent')}
                error={fieldErrors.peukertExponent}
                onChange={(v) => onUpdateField('peukertExponent', v)}
              />
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <input
                  id={`${idPrefix}-hasInternalBms`}
                  type="checkbox"
                  checked={data.hasInternalBms === true}
                  onChange={(e) => onUpdateField('hasInternalBms', e.target.checked)}
                  className="h-4 w-4 rounded border-control-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                />
                <span>Internes BMS vorhanden</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <input
                  id={`${idPrefix}-hasExternalBms`}
                  type="checkbox"
                  checked={data.hasExternalBms === true}
                  onChange={(e) => onUpdateField('hasExternalBms', e.target.checked)}
                  className="h-4 w-4 rounded border-control-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                />
                <span>Externes BMS vorhanden</span>
              </label>
            </div>
          </div>
        </details>
      </fieldset>
    );
  }

  if (sourceType === 'solar') {
    const hasDetails = data.tempCoefficient !== undefined || Boolean(fieldErrors.tempCoefficient);

    return (
      <fieldset className="space-y-2 rounded border border-border bg-card p-3">
        <legend className="px-1 text-xs font-semibold text-foreground">
          Erweiterte Datenblattwerte (optional)
        </legend>
        <details open={hasDetails}>
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
            Temperaturkoeffizient Voc
          </summary>
          <div className="grid grid-cols-1 gap-3 pt-2.5 sm:grid-cols-2">
            <NumberField
              id={`${idPrefix}-tempCoefficient`}
              label="Temp.-Koeffizient Voc (%/K)"
              placeholder="z. B. -0,35"
              value={formatSolarTempCoeffPercent(data.tempCoefficient)}
              bounds={SOLAR_TEMP_COEFF_PERCENT_BOUNDS}
              error={fieldErrors.tempCoefficient}
              onChange={(v) =>
                onUpdateField(
                  'tempCoefficient',
                  v === undefined ? undefined : Number((v / 100).toPrecision(12))
                )
              }
            />
          </div>
        </details>
      </fieldset>
    );
  }

  if (sourceType === 'inverter') {
    const hasDetails =
      data.chargerEfficiency !== undefined ||
      data.acInputLimitAmps !== undefined ||
      Boolean(fieldErrors.chargerEfficiency || fieldErrors.acInputLimitAmps);

    return (
      <fieldset className="space-y-2 rounded border border-border bg-card p-3">
        <legend className="px-1 text-xs font-semibold text-foreground">
          Erweiterte Datenblattwerte (optional)
        </legend>
        <details open={hasDetails}>
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
            Lade-Wirkungsgrad &amp; AC-Eingangslimit
          </summary>
          <div className="grid grid-cols-1 gap-3 pt-2.5 sm:grid-cols-2">
            <NumberField
              id={`${idPrefix}-chargerEfficiency`}
              label="Lade-Wirkungsgrad (%)"
              placeholder="z. B. 88"
              value={numValue(data, 'chargerEfficiency')}
              bounds={getNumericFieldBounds('inverter', 'chargerEfficiency')}
              error={fieldErrors.chargerEfficiency}
              onChange={(v) => onUpdateField('chargerEfficiency', v)}
            />
            <NumberField
              id={`${idPrefix}-acInputLimitAmps`}
              label="AC-Eingangslimit (A)"
              placeholder="z. B. 16"
              value={numValue(data, 'acInputLimitAmps')}
              bounds={getNumericFieldBounds('inverter', 'acInputLimitAmps')}
              error={fieldErrors.acInputLimitAmps}
              onChange={(v) => onUpdateField('acInputLimitAmps', v)}
            />
          </div>
        </details>
      </fieldset>
    );
  }

  const hasDetails = data.prospectiveIkA !== undefined || Boolean(fieldErrors.prospectiveIkA);

  return (
    <fieldset className="space-y-2 rounded border border-border bg-card p-3">
      <legend className="px-1 text-xs font-semibold text-foreground">
        Erweiterte Datenblattwerte (optional)
      </legend>
      <details open={hasDetails}>
        <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
          Prospektiver Kurzschlussstrom Ik
        </summary>
        <div className="grid grid-cols-1 gap-3 pt-2.5 sm:grid-cols-2">
          <NumberField
            id={`${idPrefix}-prospectiveIkA`}
            label="Prospektiver Kurzschlussstrom Ik (A)"
            placeholder="z. B. 6000"
            value={numValue(data, 'prospectiveIkA')}
            bounds={getNumericFieldBounds('shorePower', 'prospectiveIkA')}
            error={fieldErrors.prospectiveIkA}
            onChange={(v) => onUpdateField('prospectiveIkA', v)}
          />
        </div>
      </details>
    </fieldset>
  );
}
