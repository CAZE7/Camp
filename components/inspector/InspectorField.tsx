'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import { ValidatingInput } from '../ui/ValidatingInput';

export interface InspectorFieldControlProps {
  id: string;
  'aria-describedby'?: string;
}

export interface InspectorFieldHelpItem {
  content: React.ReactNode;
  testId?: string;
}

export type InspectorFieldHelp =
  | React.ReactNode
  | InspectorFieldHelpItem
  | ReadonlyArray<React.ReactNode | InspectorFieldHelpItem | false | null | undefined>;

export interface InspectorFieldProps {
  /** Deterministische ID des Formular-Steuerelements (erhält bestehende Selektoren). */
  controlId: string;
  /** Sichtbare Feld-Beschriftung. */
  label: React.ReactNode;
  /** Optionaler Hilfetext oder gestapelte/bedingte Hilfetexte unter dem Feld. */
  help?: InspectorFieldHelp;
  /** Standard: Label über dem Feld; `checkbox`: Inline-Checkbox im Label. */
  layout?: 'default' | 'checkbox';
  /** Zusätzliche Klassen für den Feld-Container. */
  className?: string;
  /** Optionale Label-Klassen (vor allem für Checkbox-Varianten). */
  labelClassName?: string;
  /** Zusätzliche Inhalte direkt nach dem Hilfetext (z. B. Listen oder Statusmeldungen). */
  afterHelp?: React.ReactNode;
  /** Render-Prop für das Steuerelement (erhält `id` und `aria-describedby`). */
  children: (controlProps: InspectorFieldControlProps) => React.ReactNode;
}

function isHelpItem(value: unknown): value is InspectorFieldHelpItem {
  return typeof value === 'object' && value !== null && !React.isValidElement(value) && 'content' in value;
}

function hasRenderableContent(content: React.ReactNode): boolean {
  return content !== null && content !== undefined && content !== false && content !== true && content !== '';
}

type InspectorFieldHelpEntry = React.ReactNode | InspectorFieldHelpItem;

function normalizeHelpItems(help: InspectorFieldHelp | undefined): InspectorFieldHelpItem[] {
  if (help === null || help === undefined || help === false || help === true || help === '') {
    return [];
  }

  const rawList: ReadonlyArray<InspectorFieldHelpEntry> = Array.isArray(help)
    ? (help as ReadonlyArray<InspectorFieldHelpEntry>)
    : [help as InspectorFieldHelpEntry];
  const normalized: InspectorFieldHelpItem[] = [];

  for (const entry of rawList) {
    if (isHelpItem(entry)) {
      if (hasRenderableContent(entry.content)) {
        normalized.push(entry);
      }
    } else if (hasRenderableContent(entry)) {
      normalized.push({ content: entry });
    }
  }

  return normalized;
}

/**
 * Gemeinsamer Wrapper für Inspector-Formularfelder: verbindet Label,
 * Steuerelement und optionale (auch bedingte oder gestapelte) Hilfetexte
 * deterministisch über `id` und `aria-describedby` (WCAG 1.3.1 / 3.3.2).
 */
export function InspectorField({
  controlId,
  label,
  help,
  layout = 'default',
  className,
  labelClassName,
  afterHelp,
  children,
}: InspectorFieldProps) {
  const helpItems = normalizeHelpItems(help);
  const resolvedHelps = helpItems.map((item, index) => ({
    ...item,
    id: helpItems.length === 1 ? `${controlId}-help` : `${controlId}-help-${index + 1}`,
  }));

  const describedBy = resolvedHelps.length > 0 ? resolvedHelps.map((item) => item.id).join(' ') : undefined;

  const controlProps: InspectorFieldControlProps = {
    id: controlId,
    ...(describedBy ? { 'aria-describedby': describedBy } : {}),
  };

  const renderedHelps = resolvedHelps.map((item) => (
    <p key={item.id} id={item.id} className="insp-field__help" data-testid={item.testId}>
      {item.content}
    </p>
  ));

  if (layout === 'checkbox') {
    return (
      <div className={cn('flex flex-col gap-1', className)}>
        <label
          className={labelClassName ?? 'flex items-center gap-2 text-sm text-foreground'}
          htmlFor={controlId}
        >
          {children(controlProps)}
          {label}
        </label>
        {renderedHelps}
        {afterHelp}
      </div>
    );
  }

  return (
    <div className={cn('flex flex-col', className)}>
      <label className={labelClassName ?? 'insp-field__label'} htmlFor={controlId}>
        {label}
      </label>
      {children(controlProps)}
      {renderedHelps}
      {afterHelp}
    </div>
  );
}

export interface InspectorNumberFieldProps extends Omit<
  React.ComponentProps<typeof ValidatingInput>,
  'id' | 'className'
> {
  id: string;
  label: React.ReactNode;
  help?: InspectorFieldHelp;
  /** Zusätzliche Ausgaben oder Warnkarten direkt unterhalb des Eingabefelds. */
  footer?: React.ReactNode;
  wrapperClassName?: string;
  inputClassName?: string;
}

/**
 * Numerisches Inspector-Feld auf Basis von `ValidatingInput` (`min-h-11` kommt
 * dort zentral) im einheitlichen `InspectorField`-Rahmen inkl. `aria-describedby`.
 */
export function InspectorNumberField({
  id,
  label,
  help,
  footer,
  wrapperClassName,
  inputClassName,
  'aria-describedby': ariaDescribedBy,
  ...inputProps
}: InspectorNumberFieldProps) {
  return (
    <InspectorField controlId={id} label={label} help={help} className={wrapperClassName} afterHelp={footer}>
      {(controlProps) => {
        const mergedDescribedBy =
          [ariaDescribedBy, controlProps['aria-describedby']].filter(Boolean).join(' ') || undefined;
        return (
          <ValidatingInput
            {...inputProps}
            id={controlProps.id}
            aria-describedby={mergedDescribedBy}
            className={cn('insp-field__input', inputClassName)}
          />
        );
      }}
    </InspectorField>
  );
}
