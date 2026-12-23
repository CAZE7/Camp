'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * components/rechner/SizingHandoffFooter.tsx — einheitliche Übergabe-Fußzeile
 * im Ergebnisbereich aller Einzelrechner.
 *
 * Speichert das geprüfte Rechenergebnis über `onTransfer` im gemeinsamen
 * `useAppStore().sizingHandoff` und navigiert per Next.js `<Link>` direkt in
 * den Schaltplan (`/planer/`) — optional zusätzlich in den Dach-Planer
 * (`/tools/dach/`).
 */

export interface SizingHandoffFooterProps {
  /** Schreibt das geprüfte Ergebnis in `useAppStore().sizingHandoff`. */
  onTransfer: () => void;
  /** Kurzer Hinweis, was im Schaltplan übernommen wird. */
  summary: string;
  /** Primärer Link-Text (Standard: „In den Schaltplan übernehmen“). */
  primaryLabel?: string;
  /** Optionale Sekundäraktion (z. B. vom Solarrechner in den Dach-Planer). */
  secondaryAction?: {
    label: string;
    href: string;
    onTransfer?: () => void;
  };
}

export function SizingHandoffFooter({
  onTransfer,
  summary,
  primaryLabel = 'In den Schaltplan übernehmen',
  secondaryAction,
}: SizingHandoffFooterProps) {
  return (
    <div className="border-t border-rule pt-3">
      <p className="caption-xs text-ink-soft">{summary}</p>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <Link
          href="/planer/"
          onClick={onTransfer}
          className={cn(buttonVariants({ variant: 'default', size: 'sm' }), 'min-h-11 gap-1.5')}
        >
          {primaryLabel}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        {secondaryAction && (
          <Link
            href={secondaryAction.href}
            onClick={secondaryAction.onTransfer ?? onTransfer}
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'min-h-11 gap-1.5')}
          >
            {secondaryAction.label}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
      </div>
    </div>
  );
}
