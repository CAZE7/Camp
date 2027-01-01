'use client';

import type React from 'react';
import { BadgeCheck, ShieldAlert, ShieldQuestion } from 'lucide-react';
import { cn } from '@/lib/utils';

export type CadStatusTone = 'ok' | 'warn' | 'bad';

/**
 * Gemeinsame Status-Tönungen für CAD-Dialoge und Prüfsiegel.
 * Regel (vgl. VerificationSeal.tsx): Status wird als dezente Rahmen-/Flächentönung
 * mit Symbol dargestellt — niemals als vollflächig gefüllte Pille (`bg-moss rounded-full`).
 */
export const CAD_STATUS_TONE_CLASSES: Record<CadStatusTone, { badge: string; defaultIcon: React.ReactNode }> =
  {
    ok: {
      badge: 'border border-moss/40 bg-moss/10 text-ink',
      defaultIcon: <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-moss" aria-hidden="true" />,
    },
    warn: {
      badge: 'border border-warn-warning-border bg-warn-warning-bg text-ink',
      defaultIcon: <ShieldQuestion className="h-3.5 w-3.5 shrink-0 text-warn-warning" aria-hidden="true" />,
    },
    bad: {
      badge: 'border border-warn-critical-border bg-warn-critical-bg text-ink',
      defaultIcon: <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-warn-critical" aria-hidden="true" />,
    },
  };

export interface CadStatusBadgeProps {
  tone?: CadStatusTone;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  'data-testid'?: string;
}

export function CadStatusBadge({
  tone = 'ok',
  icon,
  children,
  className,
  'data-testid': testId,
}: CadStatusBadgeProps) {
  const palette = CAD_STATUS_TONE_CLASSES[tone];
  return (
    <span
      data-testid={testId}
      className={cn(
        'inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold',
        palette.badge,
        className
      )}
    >
      {icon ?? palette.defaultIcon}
      <span>{children}</span>
    </span>
  );
}
