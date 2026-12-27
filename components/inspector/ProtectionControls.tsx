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
