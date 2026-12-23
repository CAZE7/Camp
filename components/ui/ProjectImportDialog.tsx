'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AccessibleDialog } from './AccessibleDialog';
import { Button } from './button';

/**
 * In-App-Auswahldialog beim Öffnen einer `.json`-Projektdatei, wenn die
 * Multi-Projekt-Bibliothek (IndexedDB) aktiv ist:
 *  - `'new'`     → als neues Projekt in der Bibliothek speichern (Standard)
 *  - `'replace'` → den aktuellen Plan ersetzen (wie bisher, mit Rückgängig)
 *  - `'cancel'`  → abbrechen, aktiver Plan bleibt unverändert
 */

export type ProjectImportChoice = 'new' | 'replace' | 'cancel';

export interface ProjectImportRequest {
  fileName: string;
  suggestedTitle: string;
  hasContent: boolean;
}

type PendingImport = {
  request: ProjectImportRequest;
  resolve: (choice: ProjectImportChoice) => void;
};

let current: PendingImport | null = null;
const listeners = new Set<(next: PendingImport | null) => void>();

function emit(next: PendingImport | null) {
  current = next;
  listeners.forEach((listener) => listener(next));
}

export function requestProjectImportChoice(request: ProjectImportRequest): Promise<ProjectImportChoice> {
  return new Promise<ProjectImportChoice>((resolve) => {
    current?.resolve('cancel');
    emit({ request, resolve });
  });
}

export function ProjectImportDialogHost() {
  const [pending, setPending] = useState<PendingImport | null>(null);

  useEffect(() => {
    const listener = (next: PendingImport | null) => setPending(next);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const answer = useCallback((choice: ProjectImportChoice) => {
    const active = current;
    emit(null);
    active?.resolve(choice);
  }, []);

  if (!pending) return null;

  const { fileName, suggestedTitle, hasContent } = pending.request;

  return (
    <AccessibleDialog
      open
      onClose={() => answer('cancel')}
      title="Projektdatei importieren"
      description={`Wie soll „${fileName}“ geöffnet werden?`}
      showClose={false}
      closeOnBackdrop={false}
    >
      <div className="space-y-2 px-5 py-4 text-sm text-foreground">
        <p>
          Du kannst die Datei als neues Projekt <strong>„{suggestedTitle}“</strong> in deiner Bibliothek
          speichern, ohne deinen aktuellen Plan zu überschreiben.
        </p>
        {hasContent && (
          <p className="text-xs text-muted-foreground">
            Wenn du stattdessen den aktuellen Plan ersetzt, lässt sich der Wechsel mit Rückgängig (Strg+Z)
            zurücknehmen.
          </p>
        )}
      </div>
      <div className="flex flex-col-reverse gap-2 border-t border-border px-5 py-4 sm:flex-row sm:flex-wrap sm:justify-end">
        <Button
          variant="outline"
          onClick={() => answer('cancel')}
          data-testid="project-import-cancel"
          className="min-h-11 px-4"
        >
          Abbrechen
        </Button>
        <Button
          variant="outline"
          onClick={() => answer('replace')}
          data-testid="project-import-replace"
          className="min-h-11 px-4"
        >
          Aktuellen Plan ersetzen
        </Button>
        <Button onClick={() => answer('new')} data-testid="project-import-as-new" className="min-h-11 px-4">
          Als neues Projekt speichern
        </Button>
      </div>
    </AccessibleDialog>
  );
}
