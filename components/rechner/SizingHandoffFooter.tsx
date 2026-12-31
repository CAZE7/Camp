'use client';

import Link from 'next/link';
import { ArrowRight, Check, Link2 } from 'lucide-react';

import { useClipboardCopy } from '@/components/planner/hooks/useClipboardCopy';
import { buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

/**
 * components/rechner/SizingHandoffFooter.tsx — einheitliche Übergabe-Fußzeile
 * im Ergebnisbereich aller Einzelrechner.
 *
 * Speichert das geprüfte Rechenergebnis über `onTransfer` im gemeinsamen
 * `useAppStore().sizingHandoff` und navigiert per Next.js `<Link>` direkt in
 * den Schaltplan (`/planer/`) — optional zusätzlich in den Dach-Planer
 * (`/tools/dach/`) sowie mit direkter Link-Kopierfunktion für die sechs
 * elektrischen Rechner.
 */

export interface SizingHandoffFooterProps {
  /** Schreibt das geprüfte Ergebnis in `useAppStore().sizingHandoff`. */
  onTransfer: () => void;
  /** Kurzer Hinweis, was im Schaltplan übernommen wird. */
  summary: string;
  /** Primärer Link-Text (Standard: „In den Schaltplan übernehmen“). */
  primaryLabel?: string;
  /** Deaktiviert die Übergabe in den Schaltplan (z. B. bei unvollständigen Eingaben). */
  transferDisabled?: boolean;
  /** Optionale Sekundäraktion (z. B. vom Solarrechner in den Dach-Planer). */
  secondaryAction?: {
    label: string;
    href: string;
    onTransfer?: () => void;
    /** Sperrt die Sekundäraktion ebenfalls bei `transferDisabled` (Standard: `true`). */
    disableWhenTransferDisabled?: boolean;
  };
  /** Serialisierte Query-Parameter (`?…`) zum Kopieren eines Direktlinks. */
  shareQuery?: string;
}

const HANDOFF_WRAP = 'h-auto min-h-11 max-w-full gap-1.5 py-2 text-left whitespace-normal';
const PRIMARY_CLASS = cn(buttonVariants({ size: 'sm' }), HANDOFF_WRAP);
const OUTLINE_CLASS = cn(buttonVariants({ variant: 'outline', size: 'sm' }), HANDOFF_WRAP);
const ICON_CLASS = 'size-4 shrink-0';
const ARROW_ICON = <ArrowRight className={ICON_CLASS} aria-hidden="true" />;

export function SizingHandoffFooter({
  onTransfer,
  summary,
  primaryLabel = 'In den Schaltplan übernehmen',
  transferDisabled = false,
  secondaryAction,
  shareQuery,
}: SizingHandoffFooterProps) {
  const {
    copiedTarget,
    statusMessage: copyStatusMessage,
    error: copyError,
    fallbackText,
    copy: copyToClipboard,
  } = useClipboardCopy<'link'>(2000);
  const copied = copiedTarget === 'link';

  const handleCopyLink = () => {
    const query = shareQuery && shareQuery[0] !== '?' ? `?${shareQuery}` : (shareQuery ?? '');
    void copyToClipboard({
      target: 'link',
      text: `${location.origin}${location.pathname}${query}`,
      statusMessage: 'Link in die Zwischenablage kopiert.',
      errorMessage: 'Zwischenablage nicht verfügbar — Link manuell kopieren:',
    });
  };

  const CopyIcon = copied ? Check : Link2;
  const primaryContent = (
    <>
      {primaryLabel}
      {ARROW_ICON}
    </>
  );
  const secondaryDisabled = transferDisabled && secondaryAction?.disableWhenTransferDisabled !== false;
  const secondaryContent = secondaryAction && (
    <>
      {secondaryAction.label}
      {ARROW_ICON}
    </>
  );

  const handlePrimaryTransfer = () => {
    onTransfer();
    useAppStore.getState().markSizingHandoffArrival();
  };

  return (
    <div className="border-t border-rule pt-3">
      <span aria-live="polite" aria-atomic="true" className="sr-only">
        {copyStatusMessage}
      </span>
      <p className="caption-xs text-ink-soft">{summary}</p>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {transferDisabled ? (
          <button type="button" disabled className={PRIMARY_CLASS}>
            {primaryContent}
          </button>
        ) : (
          <Link href="/planer/" onClick={handlePrimaryTransfer} className={PRIMARY_CLASS}>
            {primaryContent}
          </Link>
        )}
        {secondaryAction &&
          (secondaryDisabled ? (
            <button type="button" disabled className={OUTLINE_CLASS}>
              {secondaryContent}
            </button>
          ) : (
            <Link
              href={secondaryAction.href}
              onClick={secondaryAction.onTransfer ?? onTransfer}
              className={OUTLINE_CLASS}
            >
              {secondaryContent}
            </Link>
          ))}
        {shareQuery !== undefined && (
          <button type="button" onClick={handleCopyLink} className={OUTLINE_CLASS}>
            <CopyIcon className={ICON_CLASS} aria-hidden="true" />
            {`Link kopier${copied ? 't' : 'en'}`}
          </button>
        )}
      </div>
      {copyError && (
        <div role="alert" className="mt-3 space-y-1.5">
          <p className="caption-xs font-medium text-signal">{copyError}</p>
          {fallbackText && (
            <Input
              type="text"
              readOnly
              aria-label="Konfigurations-Link"
              value={fallbackText}
              onFocus={(e) => e.target.select()}
              className="bg-bone font-mono text-xs!"
            />
          )}
        </div>
      )}
    </div>
  );
}
