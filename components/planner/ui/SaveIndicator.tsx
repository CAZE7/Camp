'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Circle, Lock } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { useSaveFailure } from '../hooks/useSaveFailure';
import { saveFailureNotice } from '../utils/saveFailureText';

/**
 * Speicherzustand des Plans (`check` = alles liegt lokal im Browser).
 *
 * Bewusst Text statt Farb-Badge: „Gespeichert" bzw. „Ungespeichert" ist eine
 * Aussage, kein Alarm. Der Zeitpunkt steht im Tooltip und in der Ansage
 * (`aria-label`), damit Screenreader nicht bei jeder Änderung einen neuen Wert
 * vorlesen — die Live-Region meldet nur den Zustandswechsel.
 *
 * Bei aktivem Speicherfehler (`useSaveFailure()`) zeigt der Indikator ein
 * rotes Warnsymbol mit „Speicherfehler“ und dem Fehlertext im Tooltip/`aria-label`
 * und schaltet nicht nach 450 ms auf „Gespeichert“ zurück.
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

function SaveIndicatorView({ revision, readOnly = false }: { revision: unknown[]; readOnly?: boolean }) {
  const saveFailure = useSaveFailure();
  const hasSaveFailure = saveFailure !== null;
  const [saved, setSaved] = useState(!hasSaveFailure);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [prevRevision, setPrevRevision] = useState<unknown[]>(revision);
  const [prevHasSaveFailure, setPrevHasSaveFailure] = useState(hasSaveFailure);
  const [, forceMinuteUpdate] = useState(0);

  const revisionChanged =
    revision.length !== prevRevision.length ||
    revision.some((item, index) => !Object.is(item, prevRevision[index]));
  const failureChanged = prevHasSaveFailure !== hasSaveFailure;

  if (!readOnly && (revisionChanged || failureChanged)) {
    if (revisionChanged) setPrevRevision(revision);
    if (failureChanged) setPrevHasSaveFailure(hasSaveFailure);
    if (hasSaveFailure || revisionChanged) {
      setSaved(false);
    } else if (prevHasSaveFailure) {
      setSaved(true);
      setSavedAt(null);
    }
  }

  useEffect(() => {
    if (readOnly || hasSaveFailure) return;
    if (!saved) {
      const timer = window.setTimeout(() => {
        setSaved(true);
        setSavedAt(new Date());
      }, 450);
      return () => window.clearTimeout(timer);
    }
    if (savedAt === null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR-safe client timestamp on mount and storage recovery
      setSavedAt(new Date());
    }
  }, [readOnly, hasSaveFailure, saved, savedAt, prevRevision]);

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

  const detail = saveFailure
    ? saveFailureNotice(saveFailure)
    : saved
      ? `Zuletzt gespeichert: ${relativeSaveTime(savedAt)}`
      : 'Ungespeicherte Änderungen';

  return (
    <span
      data-testid="save-indicator"
      role="status"
      aria-live="polite"
      aria-label={detail}
      title={detail}
      className={
        saveFailure ? 'cad-statusbar__cell text-destructive' : 'cad-statusbar__cell text-muted-foreground'
      }
    >
      {saveFailure ? (
        <AlertTriangle className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
      ) : saved ? (
        <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
      ) : (
        <Circle className="h-2.5 w-2.5 fill-current text-warning" aria-hidden="true" />
      )}
      <span className="cad-tb-explain">
        {saveFailure ? 'Speicherfehler' : saved ? 'Gespeichert' : 'Ungespeichert'}
      </span>
    </span>
  );
}

function ConnectedSaveIndicator({ readOnly }: { readOnly: boolean }) {
  const saveRevision = usePlannerStore((state) => state.saveRevision);
  const fallbackRevision = usePlannerStore(
    useShallow((state) =>
      typeof state.saveRevision === 'number'
        ? null
        : [state.nodes, state.edges, state.waterNodes, state.waterEdges]
    )
  );
  const revision = useMemo(() => fallbackRevision ?? [saveRevision], [fallbackRevision, saveRevision]);
  return <SaveIndicatorView revision={revision} readOnly={readOnly} />;
}

export function SaveIndicator({ revision, readOnly = false }: { revision?: unknown[]; readOnly?: boolean }) {
  if (revision !== undefined) {
    return <SaveIndicatorView revision={revision} readOnly={readOnly} />;
  }
  return <ConnectedSaveIndicator readOnly={readOnly} />;
}
