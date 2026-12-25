'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Circle, Lock } from 'lucide-react';

/**
 * Speicherzustand des Plans (`check` = alles liegt lokal im Browser).
 *
 * Bewusst Text statt Farb-Badge: „Gespeichert" bzw. „Ungespeichert" ist eine
 * Aussage, kein Alarm. Der Zeitpunkt steht im Tooltip und in der Ansage
 * (`aria-label`), damit Screenreader nicht bei jeder Änderung einen neuen Wert
 * vorlesen — die Live-Region meldet nur den Zustandswechsel.
 *
 * Im schreibgeschützten Teilen-Modus (`readOnly`) wird stattdessen ein
 * statischer „Schreibgeschützt“-Status mit Schloss-Symbol gezeigt.
 */

function relativeSaveTime(date: Date | null): string {
  if (!date) return 'noch nicht in dieser Sitzung';
  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) return 'gerade eben';
  return `vor ${minutes} Minute${minutes === 1 ? '' : 'n'}`;
}

export function SaveIndicator({ revision, readOnly = false }: { revision: unknown[]; readOnly?: boolean }) {
  const [saved, setSaved] = useState(true);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const first = useRef(true);
  const [, forceMinuteUpdate] = useState(0);

  useEffect(() => {
    if (readOnly) return;
    if (first.current) {
      first.current = false;
      setSavedAt(new Date());
      return;
    }
    setSaved(false);
    const timer = window.setTimeout(() => {
      setSaved(true);
      setSavedAt(new Date());
    }, 450);
    return () => window.clearTimeout(timer);
    // The four graph references are the persisted planner revision.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...revision, readOnly]);

  useEffect(() => {
    if (readOnly) return;
    const interval = window.setInterval(() => forceMinuteUpdate((value) => value + 1), 60_000);
    return () => window.clearInterval(interval);
  }, [readOnly]);

  if (readOnly) {
    const readOnlyDetail = 'Schreibgeschützte Ansicht — Änderungen werden nicht gespeichert';
    return (
      <span
        data-testid="save-indicator"
        data-readonly="true"
        role="status"
        aria-live="polite"
        aria-label={readOnlyDetail}
        title={readOnlyDetail}
        className="cad-statusbar__cell text-muted-foreground"
      >
        <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
        <span className="cad-tb-explain">Schreibgeschützt</span>
      </span>
    );
  }

  const detail = saved ? `Zuletzt gespeichert: ${relativeSaveTime(savedAt)}` : 'Ungespeicherte Änderungen';

  return (
    <span
      data-testid="save-indicator"
      role="status"
      aria-live="polite"
      aria-label={detail}
      title={detail}
      className="cad-statusbar__cell text-muted-foreground"
    >
      {saved ? (
        <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
      ) : (
        <Circle className="h-2.5 w-2.5 fill-current text-warning" aria-hidden="true" />
      )}
      <span className="cad-tb-explain">{saved ? 'Gespeichert' : 'Ungespeichert'}</span>
    </span>
  );
}
