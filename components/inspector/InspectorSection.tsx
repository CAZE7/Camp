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
  /** Optional gesteuerter Klappzustand (überschreibt den internen Zustand). */
  open?: boolean;
  /** Rückruf beim Umschalten des Klappzustands. */
  onOpenChange?: (open: boolean) => void;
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
  open,
  onOpenChange,
  summary,
  readOnly,
  children,
}: InspectorSectionProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isControlled = open !== undefined;
  const isOpen = isControlled ? open : uncontrolledOpen;
  const bodyId = useId();
  const contextReadOnly = useInspectorReadOnly();
  const isReadOnly = readOnly ?? contextReadOnly;

  const handleToggle = () => {
    const nextOpen = !isOpen;
    if (!isControlled) {
      setUncontrolledOpen(nextOpen);
    }
    onOpenChange?.(nextOpen);
  };

  return (
    <section
      className="de-inspector__group"
      data-testid={`inspector-section-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`}
      data-open={isOpen ? 'true' : 'false'}
    >
      <h3 className="de-inspector__group-title">
        <button
          type="button"
          onClick={handleToggle}
          aria-expanded={isOpen}
          aria-controls={bodyId}
          className="de-inspector__group-toggle"
        >
          <ChevronDown
            className={cn('h-3.5 w-3.5 shrink-0 transition-transform', isOpen ? '' : '-rotate-90')}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1 truncate text-left">{title}</span>
          {!isOpen && summary && (
            <span className="max-w-[45%] shrink-0 truncate text-right text-xs font-normal tracking-normal text-muted-foreground normal-case">
              {summary}
            </span>
          )}
        </button>
      </h3>
      <div id={bodyId} hidden={!isOpen} className="de-inspector__group-body flex flex-col gap-3">
        <fieldset disabled={isReadOnly} className="contents">
          {children}
        </fieldset>
      </div>
    </section>
  );
}
