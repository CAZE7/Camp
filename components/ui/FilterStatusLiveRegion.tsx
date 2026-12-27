'use client';

import { useState } from 'react';

import { cn } from '@/lib/utils';

const REPEAT_MARKER = '\u00A0';

/**
 * Garantiert bei direkt aufeinanderfolgenden identischen Statusmeldungen eine
 * echte DOM-Textänderung, damit Screenreader (NVDA, VoiceOver, JAWS) auch
 * wiederholte Filteraktionen erneut ansagen.
 */
export function formatPoliteLiveRegionMessage(baseMessage: string, currentMessage?: string | null): string {
  if (baseMessage === '') return '';
  return currentMessage === baseMessage ? `${baseMessage}${REPEAT_MARKER}` : baseMessage;
}

export interface FilterStatusLiveRegionProps {
  /**
   * Aktuelle Statusmeldung für Screenreader (z. B. `Filter 24 V: 1 Vorlage angezeigt.`).
   * Beim initialen Mount wird die Ausgabe unterdrückt, um ungewollte Ansagen beim
   * Laden einer Seite oder Öffnen eines Drawers zu vermeiden.
   */
  message: string;
  /**
   * Optionaler Zähler oder Schlüssel, der eine erneute Ansage auslöst, selbst
   * wenn `message` textuell unverändert bleibt.
   */
  announcementKey?: string | number;
  /** Optionales `data-testid`-Attribut für gezielte Tests. */
  testId?: string;
  /** Optionale zusätzliche CSS-Klassen (Standard bleibt visuell verborgen via `sr-only`). */
  className?: string;
}

/**
 * Wiederverwendbare höfliche Status-Live-Region (WCAG 2.2 SC 4.1.3 / ARIA22).
 *
 * Bleibt ab dem ersten Render dauerhaft im DOM eingehängt, startet still und
 * aktualisiert ihren Text erst nach einer echten Filteränderung.
 */
export function FilterStatusLiveRegion({
  message,
  announcementKey,
  testId,
  className,
}: FilterStatusLiveRegionProps) {
  const [tracked, setTracked] = useState<{
    prevMessage: string;
    prevKey: string | number | undefined;
    liveText: string;
  }>(() => ({
    prevMessage: message,
    prevKey: announcementKey,
    liveText: '',
  }));

  if (tracked.prevMessage !== message || tracked.prevKey !== announcementKey) {
    setTracked({
      prevMessage: message,
      prevKey: announcementKey,
      liveText: formatPoliteLiveRegionMessage(message, tracked.liveText),
    });
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid={testId}
      className={cn('sr-only', className)}
    >
      {tracked.liveText}
    </div>
  );
}
