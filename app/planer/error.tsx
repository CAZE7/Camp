'use client';

import React, { useState } from 'react';
import { LEGACY_PLANNER_STORAGE_KEY, PLANNER_STORAGE_KEY } from '@/lib/storageKeys';
import { plannerDebouncedStorage } from '@/store/storage';

function readStoredPlan(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return (
      window.localStorage.getItem(PLANNER_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_PLANNER_STORAGE_KEY)
    );
  } catch {
    return null;
  }
}

export default function PlanerError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [backupMessage, setBackupMessage] = useState<string | null>(null);

  const handleBackup = () => {
    const raw = readStoredPlan();
    if (!raw || typeof document === 'undefined') {
      setBackupMessage('Kein lokal gespeicherter Plan zum Sichern gefunden.');
      return;
    }
    const blob = new Blob([raw], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `camp-plan-notfall-backup-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    setBackupMessage('Backup-Datei heruntergeladen. Du kannst den Plan jetzt gefahrlos zurücksetzen.');
  };

  const handleReset = () => {
    if (typeof window !== 'undefined') {
      try {
        // Über den Speicher-Adapter: Er verwirft ausstehende Schreibvorgänge. Ohne das schriebe der
        // Abschluss-Flush beim Verlassen der Seite den gelöschten Plan wieder zurück. Der Adapter
        // ist bewusst der einzige Schreibweg; diese Seite bleibt klein (kein Planer-Bundle).
        plannerDebouncedStorage.removeItem(PLANNER_STORAGE_KEY);
        plannerDebouncedStorage.removeItem(LEGACY_PLANNER_STORAGE_KEY);
        window.localStorage.removeItem(PLANNER_STORAGE_KEY);
        window.localStorage.removeItem(LEGACY_PLANNER_STORAGE_KEY);
      } catch {
        // Speicher im Privatmodus ggf. blockiert.
      }
      const cleanParams = new URLSearchParams(window.location.search);
      cleanParams.delete('template');
      const query = cleanParams.toString();
      window.location.replace(`${window.location.pathname}${query ? `?${query}` : ''}`);
      return;
    }
    reset();
  };

  return (
    <main className="flex min-h-dvh w-full flex-col bg-background">
      <div
        role="alert"
        data-testid="planner-crash-fallback"
        className="flex min-h-[320px] w-full flex-1 flex-col items-center justify-center gap-4 bg-background p-6 text-center"
      >
        <p className="panel-title">Fehlerschutz</p>
        <p className="text-base font-semibold text-foreground">Der 12V-Planer konnte nicht geladen werden.</p>
        <p className="max-w-lg text-xs leading-relaxed text-muted-foreground">
          Ein ungültiger Planwert (z. B. aus einem defekten Teilen-Link oder alten Browserdaten) hat die
          Berechnung unterbrochen.
        </p>
        {backupMessage && <p className="text-xs text-foreground">{backupMessage}</p>}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            data-testid="planner-crash-backup"
            onClick={handleBackup}
            className="cad-btn cad-btn--line min-h-11 px-3"
          >
            Rohdaten als Backup sichern
          </button>
          <button
            type="button"
            data-testid="planner-crash-reset"
            onClick={handleReset}
            className="cad-btn cad-btn--primary min-h-11 px-3"
          >
            Gespeicherten Plan zurücksetzen
          </button>
          <button
            type="button"
            data-testid="planner-crash-reload"
            onClick={reset}
            className="cad-btn cad-btn--line min-h-11 px-3"
          >
            Erneut versuchen
          </button>
        </div>
      </div>
    </main>
  );
}
