'use client';

import type React from 'react';
import { cn } from '@/lib/utils';
import { ValidatingInput } from '../ui/ValidatingInput';

export interface InspectorFieldProps {
  id: string;
  label: React.ReactNode;
  help?: React.ReactNode;
  wrapperClassName?: string;
  children: React.ReactNode;
}

/**
 * Standard-Feldcontainer im Inspector: Label (`insp-field__label`) mit
 * eindeutiger `htmlFor`/`id`-Kopplung, Steuerelement und optionaler
 * Erläuterung (`insp-field__help`).
 */
export function InspectorField({ id, label, help, wrapperClassName, children }: InspectorFieldProps) {
  return (
    <div className={cn('flex flex-col', wrapperClassName)}>
      <label className="insp-field__label" htmlFor={id}>
        {label}
      </label>
      {children}
      {help && <p className="insp-field__help">{help}</p>}
    </div>
  );
}

export interface InspectorNumberFieldProps extends Omit<
  React.ComponentProps<typeof ValidatingInput>,
  'id' | 'className'
> {
  id: string;
  label: React.ReactNode;
  help?: React.ReactNode;
  /** Zusätzliche Ausgaben oder Warnkarten direkt unterhalb des Eingabefelds. */
  footer?: React.ReactNode;
  wrapperClassName?: string;
  inputClassName?: string;
}

/**
 * Numerisches Inspector-Feld auf Basis von `ValidatingInput` (`min-h-11` kommt
 * dort zentral) im einheitlichen `InspectorField`-Rahmen.
 */
export function InspectorNumberField({
  id,
  label,
  help,
  footer,
  wrapperClassName,
  inputClassName,
  ...inputProps
}: InspectorNumberFieldProps) {
  return (
    <InspectorField id={id} label={label} help={help} wrapperClassName={wrapperClassName}>
      <ValidatingInput id={id} {...inputProps} className={cn('insp-field__input', inputClassName)} />
      {footer}
    </InspectorField>
  );
}
