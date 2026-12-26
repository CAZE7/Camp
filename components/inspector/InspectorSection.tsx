'use client';

import type React from 'react';
import { createContext, useContext, useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export const InspectorReadOnlyContext = createContext(false);

export function useInspectorReadOnly(): boolean {
  return useContext(InspectorReadOnlyContext);
}

export interface InspectorSectionProps {
  /** Technische Gruppenüberschrift (Basisdaten, Elektrisch, Anschluss, Berechnung). */
  title: string;
  /**
   * Schlüssel-Eigenschaften stehen offen, erweiterte Werte eingeklappt
   * (schrittweise Offenlegung statt Wertewand).
   */
  defaultOpen?: boolean;
  /** Kurzer Hinweistext rechts neben dem Titel, wenn die Sektion eingeklappt ist. */
  summary?: string;
  /** Sperrt alle Steuerelemente im Sektionsrumpf, lässt den Klapp-Schalter aber bedienbar. */
  readOnly?: boolean;
  children: React.ReactNode;
}

/**
 * Eigenschafts-Sektion des Inspectors: Titelzeile in Kapitälchen-Mono, darunter
 * die Felder. Klappbar, damit die alltäglichen Werte oben stehen und
 * Spezialwerte erst auf Klick erscheinen. Reine Ordnung — keine Karten, keine
 * Farbflächen.
 */
export function InspectorSection({
  title,
  defaultOpen = false,
  summary,
  readOnly,
  children,
}: InspectorSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  const contextReadOnly = useInspectorReadOnly();
  const isReadOnly = readOnly ?? contextReadOnly;

  return (
    <section
      className="de-inspector__group"
      data-testid={`inspector-section-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`}
      data-open={open ? 'true' : 'false'}
    >
      <h3 className="de-inspector__group-title">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={bodyId}
          className="de-inspector__group-toggle"
        >
          <ChevronDown
            className={cn('h-3.5 w-3.5 shrink-0 transition-transform', open ? '' : '-rotate-90')}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1 truncate text-left">{title}</span>
          {!open && summary && (
            <span className="max-w-[45%] shrink-0 truncate text-right text-xs font-normal tracking-normal text-muted-foreground normal-case">
              {summary}
            </span>
          )}
        </button>
      </h3>
      <div id={bodyId} hidden={!open} className="de-inspector__group-body flex flex-col gap-3">
        <fieldset disabled={isReadOnly} className="contents">
          {children}
        </fieldset>
      </div>
    </section>
  );
}
