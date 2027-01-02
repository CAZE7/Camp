'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { selectPlannerCapabilities } from '@/store/plannerCapabilities';
import {
  readPlannerRecoverySnapshots,
  removePlannerRecoverySnapshot,
  type BackupReason,
  type PlannerRecoveryEntry,
} from '@/store/storage';
import {
  restorePlannerRecoverySnapshot,
  usePlannerStore,
  type RestoreOutcome,
} from '@/store/usePlannerStore';
import { useSaveFailure } from '../hooks/useSaveFailure';
import { useDismissFocusHandoff } from './useDismissFocusHandoff';

/**
 * Wiederherstellung gesicherter Planstände dieser Sitzung.
 *
 * Gesicherte Stände entstehen, wenn ein Speichervorgang fehlschlägt oder ein fremder Plan den
 * eigenen ersetzen würde. Ohne diese Oberfläche wären sie nur im Session-Speicher. Die Liste
 * erscheint ausschließlich, wenn es Stände gibt; im normalen Betrieb ist sie nicht sichtbar.
 *
 * Jede Aktion ist ausdrücklich: Herunterladen ändert nichts. Übernehmen sichert zuerst den
 * aktuellen Stand. Entfernen braucht eine zweite Bestätigung und betrifft nur diesen Eintrag.
 */

const REASON_TEXT: Record<BackupReason, string> = {
  'read-failed': 'nach Lesefehler',
  'write-failed': 'nach Schreibfehler',
  conflict: 'fremder Stand im Speicher',
};

const OUTCOME_TEXT: Record<RestoreOutcome, string> = {
  restored: 'Stand übernommen. Dein vorheriger Stand ist gesichert.',
  invalid: 'Dieser gesicherte Stand ist unlesbar und wurde nicht übernommen. Er bleibt erhalten.',
  'not-secured':
    'Dein aktueller Stand konnte nicht gesichert werden. Es wurde nichts geändert. Diesen Tab offen lassen.',
  'read-only':
    'In der schreibgeschützten Ansicht können gesicherte Stände nicht übernommen oder entfernt werden.',
};

function downloadEntry(entry: PlannerRecoveryEntry, index: number): void {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(new Blob([entry.value], { type: 'application/json' }));
  const anchor = document.createElement('a');
  const iso = new Date(entry.at).toISOString().slice(0, 19).replace(/[:T]/g, '-');
  anchor.href = url;
  anchor.download = `camp-plan-sicherung-${iso}-${index + 1}.json`;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export interface RecoverySnapshotsPanelProps {
  /** Optionales bevorzugtes Fokusziel beim Schließen oder Entfernen des letzten Eintrags. */
  resolveReturnFocus?: () => HTMLElement | null;
}

export function RecoverySnapshotsPanel({ resolveReturnFocus }: RecoverySnapshotsPanelProps = {}) {
  // Abonnieren: Jede Speicherstörung und jeder Wechsel des Zustands zeichnet die Liste neu.
  useSaveFailure();
  const capabilities = usePlannerStore(selectPlannerCapabilities);
  const [message, setMessage] = useState<string | null>(null);
  // Bestätigung je Eintrag: Zwei Stände können im selben Millisekundenstempel entstehen.
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [dismissedSignature, setDismissedSignature] = useState<string | null>(null);

  const entries = capabilities.canMutatePlan ? readPlannerRecoverySnapshots() : [];
  const snapshotSignature = entries.map((entry) => `${entry.at}:${entry.key}:${entry.reason}`).join('|');
  const visible =
    capabilities.canMutatePlan && entries.length > 0 && dismissedSignature !== snapshotSignature;
  const { containerRef, markDismissPending, wrapDismissAction } = useDismissFocusHandoff<HTMLElement>({
    visible,
    resolveReturnFocus,
  });

  if (!visible) return null;

  const restore = (entry: PlannerRecoveryEntry) => {
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canMutatePlan) {
      setConfirmId(null);
      setMessage(OUTCOME_TEXT['read-only']);
      return;
    }
    const outcome = restorePlannerRecoverySnapshot(entry);
    setConfirmId(null);
    setMessage(OUTCOME_TEXT[outcome]);
  };

  const remove = (entry: PlannerRecoveryEntry, id: string) => {
    if (!selectPlannerCapabilities(usePlannerStore.getState()).canMutatePlan) {
      setConfirmId(null);
      setMessage(OUTCOME_TEXT['read-only']);
      return;
    }
    if (confirmId !== id) {
      setConfirmId(id);
      setMessage('Zum Entfernen erneut auf „Endgültig entfernen“ tippen.');
      return;
    }
    if (entries.length <= 1) {
      markDismissPending();
    }
    const removed = removePlannerRecoverySnapshot(entry);
    setConfirmId(null);
    setMessage(removed ? 'Gesicherter Stand entfernt.' : 'Der Stand konnte nicht entfernt werden.');
  };

  const handleClose = wrapDismissAction(() => setDismissedSignature(snapshotSignature));

  return (
    <section
      ref={containerRef}
      aria-labelledby="recovery-snapshots-title"
      data-testid="recovery-snapshots"
      className="absolute right-4 bottom-4 left-4 z-overlay rounded border border-rule-strong bg-surface-panel p-3 text-sm text-ink shadow-[var(--cad-shadow-overlay)] md:bottom-28 md:left-auto md:w-auto md:max-w-xl"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="recovery-snapshots-title" className="text-sm font-semibold">
          Gesicherte Stände dieser Sitzung
        </h2>
        <button
          type="button"
          aria-label="Gesicherte Stände schließen"
          onClick={handleClose}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded border border-transparent text-ink hover:border-control-border"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <ul className="mt-2 flex max-h-[40dvh] flex-col gap-2 overflow-y-auto">
        {entries.map((entry, index) => {
          const label = `${new Date(entry.at).toLocaleTimeString('de-DE')} · ${REASON_TEXT[entry.reason]}`;
          const id = `${index}:${entry.at}:${entry.key}`;
          return (
            <li key={id} className="flex flex-wrap items-center gap-2">
              <span className="mr-auto">{label}</span>
              <button
                type="button"
                className="cad-btn cad-btn--line min-h-11 px-3"
                onClick={() => downloadEntry(entry, index)}
              >
                Herunterladen
              </button>
              <button
                type="button"
                className="cad-btn cad-btn--line min-h-11 px-3"
                onClick={() => restore(entry)}
              >
                Übernehmen
              </button>
              <button
                type="button"
                className="cad-btn cad-btn--line min-h-11 px-3"
                onClick={() => remove(entry, id)}
              >
                {confirmId === id ? 'Endgültig entfernen' : 'Entfernen'}
              </button>
            </li>
          );
        })}
      </ul>
      {message && (
        <p role="status" className="mt-2 text-xs">
          {message}
        </p>
      )}
    </section>
  );
}
