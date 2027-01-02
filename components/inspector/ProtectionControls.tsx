'use client';

import type React from 'react';
import { InspectorField, type InspectorFieldHelp } from './InspectorField';
import {
  FUSE_BREAKING_CAPACITY_A,
  FUSE_TYPE_LABELS,
  isFuseTypeRatedForVoltage,
  maxVoltageVOfFuseType,
  type FuseType,
} from '../../lib/shortCircuit';

export type RcdResidualType = 'AC' | 'A' | 'F' | 'B';

export function formatFuseTypeOption(ft: FuseType, systemVoltage?: number): string {
  const maxV = maxVoltageVOfFuseType(ft);
  const rating =
    ft === 'mrbf'
      ? `bis ${maxV} V DC · ≈ 10 kA @ 12 V / 5 kA @ 24 V / 2 kA @ 48 V`
      : `bis ${maxV} V DC · ≈ ${(FUSE_BREAKING_CAPACITY_A[ft] / 1000).toLocaleString('de-DE')} kA`;
  const incompatible =
    typeof systemVoltage === 'number' &&
    Number.isFinite(systemVoltage) &&
    systemVoltage > 0 &&
    !isFuseTypeRatedForVoltage(ft, systemVoltage);
  const suffix = incompatible
    ? ` — nicht für ${systemVoltage.toLocaleString('de-DE', { maximumFractionDigits: 1 })} V geeignet`
    : '';
  return `${FUSE_TYPE_LABELS[ft]} (${rating})${suffix}`;
}

export interface RcdTypeSelectFieldProps {
  controlId: string;
  label: React.ReactNode;
  help?: InspectorFieldHelp;
  value?: RcdResidualType | '';
  onChange: (value: RcdResidualType | undefined) => void;
}

export function RcdTypeSelectField({ controlId, label, help, value, onChange }: RcdTypeSelectFieldProps) {
  return (
    <InspectorField controlId={controlId} label={label} help={help}>
      {(fieldProps) => (
        <select
          {...fieldProps}
          value={value ?? ''}
          onChange={(event) => {
            const nextValue = event.target.value;
            onChange(nextValue === '' ? undefined : (nextValue as RcdResidualType));
          }}
          className="insp-field__input"
        >
          <option value="">— nicht angegeben —</option>
          <option value="A">A (Standard)</option>
          <option value="AC">AC</option>
          <option value="F">F</option>
          <option value="B">B (glatte Gleichfehlerströme)</option>
        </select>
      )}
    </InspectorField>
  );
}

export type InspectorRcdSourceType = 'inverter' | 'powerstation' | 'shorePower';

export type InspectorRcdPatch =
  | { hasRcd: true }
  | { hasRcd: false; rcdType: undefined; rcdProofNoSmoothDc?: undefined }
  | { rcdType: RcdResidualType | undefined }
  | { rcdProofNoSmoothDc: boolean };

export interface InspectorRcdSectionProps {
  nodeId: string;
  sourceType: InspectorRcdSourceType;
  hasRcd: boolean;
  rcdType?: RcdResidualType | '';
  rcdProofNoSmoothDc?: boolean;
  onUpdate?: (patch: InspectorRcdPatch) => void;
}

const INSPECTOR_RCD_CONFIG: Record<
  InspectorRcdSourceType,
  {
    checkboxLabel: string;
    checkboxClassName: string;
    selectLabel: string;
    selectHelp: string;
    missingWarning?: string;
    detailsWrapperClassName?: string;
    includeSmoothDcProof: boolean;
  }
> = {
  inverter: {
    checkboxLabel: 'FI/LS (RCBO) im AC-Ausgang installiert',
    checkboxClassName: 'flex items-center gap-2 text-sm text-foreground',
    selectLabel: 'FI-Typ des integrierten FI/LS',
    selectHelp:
      'Typ B ist für Halbleiterquellen belegt. Typ A/F gilt nur mit Herstellernachweis; Typ AC ist unzureichend.',
    missingWarning:
      'Speist der Wechselrichter 230-V-Geräte, muss der Ausgangskreis einen FI-Schutzschalter (max. 30 mA, Typ B — oder Typ A/F nur mit Herstellernachweis, dass keine glatten Gleichfehlerströme auftreten) haben — sonst droht Stromschlaggefahr auch ohne Landstrom.',
    detailsWrapperClassName: 'mt-2 flex flex-col gap-2 rounded border border-border p-3',
    includeSmoothDcProof: true,
  },
  powerstation: {
    checkboxLabel: 'Integrierter FI-Schutzschalter (RCD)',
    checkboxClassName: 'flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-foreground',
    selectLabel: 'FI-Typ des integrierten FI/LS',
    selectHelp:
      'Typ B ist für Halbleiterquellen belegt. Typ A/F gilt nur mit Herstellernachweis; Typ AC ist unzureichend.',
    detailsWrapperClassName: 'mt-1 flex flex-col gap-2 rounded border border-border p-3',
    includeSmoothDcProof: true,
  },
  shorePower: {
    checkboxLabel: 'RCD (FI-Schalter) 30mA installiert',
    checkboxClassName: 'flex items-center gap-2 text-sm text-foreground',
    selectLabel: 'FI-Typ (RCD)',
    selectHelp:
      'Fehlerstromtyp des 30-mA-RCD am Landstromanschluss (z. B. Typ A als Standard oder Typ B bei möglichen glatten Gleichfehlerströmen).',
    missingWarning:
      'Ein FI-Schutzschalter (max. 30mA) ist bei Landstromanschlüssen vorgeschrieben (DIN VDE 0100-721).',
    includeSmoothDcProof: false,
  },
};

export function InspectorRcdSection({
  nodeId,
  sourceType,
  hasRcd,
  rcdType,
  rcdProofNoSmoothDc = false,
  onUpdate,
}: InspectorRcdSectionProps) {
  const config = INSPECTOR_RCD_CONFIG[sourceType];

  const handleToggleRcd = (event: React.ChangeEvent<HTMLInputElement>) => {
    const checked = event.target.checked;
    if (checked) {
      onUpdate?.({ hasRcd: true });
      return;
    }
    onUpdate?.(
      config.includeSmoothDcProof
        ? { hasRcd: false, rcdType: undefined, rcdProofNoSmoothDc: undefined }
        : { hasRcd: false, rcdType: undefined }
    );
  };

  const rcdDetails = (
    <>
      <RcdTypeSelectField
        controlId={`${nodeId}-rcdType`}
        label={config.selectLabel}
        help={config.selectHelp}
        value={rcdType}
        onChange={(nextRcdType) => onUpdate?.({ rcdType: nextRcdType })}
      />
      {config.includeSmoothDcProof && (
        <label className={config.checkboxClassName}>
          <input
            type="checkbox"
            checked={rcdProofNoSmoothDc === true}
            onChange={(event) => onUpdate?.({ rcdProofNoSmoothDc: event.target.checked })}
            className="rounded border-control-border text-primary focus:ring-ring"
          />
          <span>Herstellernachweis: keine glatten Gleichfehlerströme</span>
        </label>
      )}
    </>
  );

  const content = (
    <>
      <label className={config.checkboxClassName}>
        <input
          type="checkbox"
          checked={hasRcd}
          onChange={handleToggleRcd}
          className="rounded border-control-border text-primary focus:ring-ring"
        />
        <span>{config.checkboxLabel}</span>
      </label>
      {!hasRcd && config.missingWarning && (
        <div className="warn-card warn-card-critical p-2 text-xs">{config.missingWarning}</div>
      )}
      {hasRcd &&
        (config.detailsWrapperClassName ? (
          <div className={config.detailsWrapperClassName}>{rcdDetails}</div>
        ) : (
          rcdDetails
        ))}
    </>
  );

  if (sourceType === 'inverter') {
    return <div className="mt-4 flex flex-col gap-2">{content}</div>;
  }

  return content;
}
