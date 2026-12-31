'use client';

import { useEffect, useRef } from 'react';
import { AlertTriangle, Check, CheckCircle2, Info, X } from 'lucide-react';
import { hasValidActiveFocus, restoreFallbackFocus } from '@/components/ui/AccessibleDialog';
import { cn } from '@/lib/utils';

export type InlineFeedbackTone = 'success' | 'error' | 'info';
export type InlineFeedbackVariant = 'dialog' | 'compact';

export interface InlineFeedbackBannerProps {
  /** Sichtbare Meldung; bei `null` bleibt die Live-Region leer im DOM montiert. */
  message: string | null;
  /** Semantik der Meldung: `error` nutzt `role="alert"` / `aria-live="assertive"`, sonst `status` / `polite`. */
  tone: InlineFeedbackTone;
  /** Schließt die Meldung (leert den Meldungszustand im Aufrufer). */
  onDismiss: () => void;
  /** Zugängliche Bezeichnung des Schließen-Buttons. */
  dismissLabel?: string;
  /** Layout-Variante: `dialog` für Modale/Assistenten, `compact` für die Inspector-Spalte. */
  variant?: InlineFeedbackVariant;
  /** Optionales bevorzugtes Fokusziel beim Schließen per Tastatur/Fokus auf dem Schließen-Button. */
  resolveDismissFocus?: () => HTMLElement | null;
  /** Zusätzliche Klassen auf dem äußeren Live-Region-Wrapper, wenn eine Meldung sichtbar ist. */
  className?: string;
  /** `data-testid` auf dem stets montierten äußeren Live-Region-Container. */
  testId?: string;
  /** `data-testid` auf dem inneren sichtbaren Banner (nur im DOM, wenn `message` gesetzt ist). */
  bannerTestId?: string;
  /** `data-testid` auf dem Schließen-Button. */
  dismissTestId?: string;
}

const DIALOG_TONE = {
  success: {
    border: 'border-l-success',
    icon: <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />,
  },
  error: {
    border: 'border-l-destructive',
    icon: <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />,
  },
  info: {
    border: 'border-l-oxide',
    icon: <Info className="mt-0.5 h-4 w-4 shrink-0 text-oxide" aria-hidden="true" />,
  },
} as const;

const COMPACT_TONE = {
  success: {
    container: 'border-primary/30 bg-primary/10',
    icon: <CheckCircle2 size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />,
  },
  error: {
    container: 'border-destructive/35 bg-destructive/10',
    icon: <AlertTriangle size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-destructive" />,
  },
  info: {
    container: 'border-border bg-surface-raised',
    icon: <Info size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-oxide" />,
  },
} as const;

/**
 * Gemeinsames Inline-Feedback-Banner mit persistenter Live-Region (WCAG 2.2 SC 4.1.3)
 * und deterministischer Fokus-Übergabe beim Schließen (WCAG 2.2 SC 2.4.3).
 *
 * Hinweis zur Live-Region: Der äußere Container bleibt dauerhaft im DOM montiert,
 * damit Screenreader neue Inhalte zuverlässig ansagen (ARIA22 / ARIA19). Bei
 * dynamischem Wechsel zwischen `status`/`polite` und `alert`/`assertive` auf
 * derselben Region können einzelne NVDA-/JAWS-Versionen unterschiedlich reagieren;
 * eine gemeinsame Region wird hier bewusst beibehalten, um den bestehenden
 * Live-Region-Vertrag von `ProjectLibraryModal` stabil zu halten.
 */
export function InlineFeedbackBanner({
  message,
  tone,
  onDismiss,
  dismissLabel = 'Meldung schließen',
  variant = 'dialog',
  resolveDismissFocus,
  className,
  testId,
  bannerTestId,
  dismissTestId,
}: InlineFeedbackBannerProps) {
  const dismissButtonRef = useRef<HTMLButtonElement>(null);
  const pendingFocusRestoreRef = useRef(false);
  const visible = Boolean(message);
  const isError = tone === 'error';

  const handleDismiss = () => {
    const activeElement = typeof document !== 'undefined' ? document.activeElement : null;
    const dismissOwnsFocus = Boolean(
      dismissButtonRef.current &&
      activeElement &&
      (activeElement === dismissButtonRef.current || dismissButtonRef.current.contains(activeElement))
    );
    pendingFocusRestoreRef.current = dismissOwnsFocus;
    onDismiss();
  };

  useEffect(() => {
    if (!pendingFocusRestoreRef.current) return;
    pendingFocusRestoreRef.current = false;
    if (!visible && !hasValidActiveFocus()) {
      restoreFallbackFocus({
        resolveReturnFocus: resolveDismissFocus,
        preventScroll: true,
      });
    }
  }, [visible, resolveDismissFocus]);

  const outerClassName = visible ? className || undefined : variant === 'compact' ? 'sr-only' : undefined;

  return (
    <div
      data-testid={testId}
      data-empty={visible ? 'false' : 'true'}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      aria-atomic="true"
      className={outerClassName}
    >
      {visible &&
        message &&
        (variant === 'compact' ? (
          <div
            data-testid={bannerTestId}
            className={cn(
              'flex items-start gap-2 rounded-md border px-2.5 py-2 text-xs text-foreground',
              COMPACT_TONE[tone].container
            )}
          >
            {COMPACT_TONE[tone].icon}
            <p className="min-w-0 flex-1 leading-snug font-medium break-words">{message}</p>
            <button
              ref={dismissButtonRef}
              type="button"
              data-testid={dismissTestId}
              aria-label={dismissLabel}
              onClick={handleDismiss}
              className="-mt-0.5 -mr-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-primary/15 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div
            data-testid={bannerTestId}
            className={cn(
              'flex items-start gap-2 border border-l-4 border-border bg-surface-panel px-3 py-2 text-sm text-foreground',
              DIALOG_TONE[tone].border
            )}
          >
            {DIALOG_TONE[tone].icon}
            <span className="min-w-0 flex-1 break-words">{message}</span>
            <button
              ref={dismissButtonRef}
              type="button"
              data-testid={dismissTestId}
              aria-label={dismissLabel}
              onClick={handleDismiss}
              className="cad-btn min-h-11 min-w-11 shrink-0 justify-center px-1"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ))}
    </div>
  );
}
