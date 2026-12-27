'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Link2 } from 'lucide-react';

import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * components/rechner/SizingHandoffFooter.tsx — einheitliche Übergabe-Fußzeile
 * im Ergebnisbereich aller Einzelrechner.
 *
 * Speichert das geprüfte Rechenergebnis über `onTransfer` im gemeinsamen
 * `useAppStore().sizingHandoff` und navigiert per Next.js `<Link>` direkt in
 * den Schaltplan (`/planer/`) — optional zusätzlich in den Dach-Planer
 * (`/tools/dach/`) sowie mit direkter Link-Kopierfunktion für die fünf
 * elektrischen Rechner.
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
  /** Serialisierte Query-Parameter (`?…`) zum Kopieren eines Direktlinks. */
  shareQuery?: string;
}

export function SizingHandoffFooter({
  onTransfer,
  summary,
  primaryLabel = 'In den Schaltplan übernehmen',
  secondaryAction,
  shareQuery,
}: SizingHandoffFooterProps) {
  const [copied, setCopied] = useState(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const handleCopyLink = () => {
    if (typeof window === 'undefined') return;
    const normalizedQuery =
      shareQuery === undefined
        ? window.location.search
        : shareQuery.startsWith('?') || shareQuery === ''
          ? shareQuery
          : `?${shareQuery}`;
    const url = `${window.location.origin}${window.location.pathname}${normalizedQuery}`;

    const markCopied = () => {
      setCopied(true);
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
      }
      resetTimerRef.current = setTimeout(() => {
        setCopied(false);
        resetTimerRef.current = null;
      }, 2000);
    };

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url).then(markCopied, () => {
        // Clipboard-Zugriff kann in restriktiven Browser-Kontexten verweigert werden.
      });
    }
  };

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
        {shareQuery !== undefined && (
          <button
            type="button"
            onClick={handleCopyLink}
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'min-h-11 gap-1.5')}
          >
            {copied ? (
              <Check className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Link2 className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{copied ? 'Link kopiert' : 'Link kopieren'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
