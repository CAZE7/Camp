'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, FolderPlus, Info, Pencil, Trash2, X } from 'lucide-react';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { requestConfirm } from '@/components/ui/ConfirmDialog';
import { requestAutoFit } from '@/lib/planner/viewportIntent';
import { usePlannerStore } from '@/store/usePlannerStore';
import { useProjectLibraryStore } from '@/store/useProjectLibraryStore';
import { MAX_PROJECT_TITLE_LENGTH, type ProjectLibraryEntry } from '@/store/projectLibraryDb';

/**
 * „Projekte“-Modal (Projektbibliothek und Wechsler).
 *
 * Ermöglicht:
 *  - Neues leeres Projekt anlegen
 *  - Bestehendes Projekt duplizieren (z. B. 12V → 24V Variante)
 *  - Projekt inline umbenennen
 *  - Zwischen gespeicherten Projekten wechseln (mit automatischem Flush)
 *  - Projekt nach Bestätigung löschen (beim letzten Projekt entsteht ein sauberes leeres Projekt)
 *
 * Im Fallback-Modus (IndexedDB nicht verfügbar) zeigt das Modal einen klaren
 * deutschen Hinweis und hält die bestehende Einzelplan-Nutzung stabil.
 */

function formatUpdatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

type DialogFeedback = {
  type: 'success' | 'error' | 'info';
  message: string;
};

const DIALOG_FEEDBACK_TONE = {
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

export function ProjectLibraryModal() {
  const open = useProjectLibraryStore((state) => state.modalOpen);
  const closeModal = useProjectLibraryStore((state) => state.closeModal);
  const storageMode = useProjectLibraryStore((state) => state.storageMode);
  const fallbackNotice = useProjectLibraryStore((state) => state.fallbackNotice);
  const projects = useProjectLibraryStore((state) => state.projects);
  const activeProjectId = useProjectLibraryStore((state) => state.activeProjectId);
  const busy = useProjectLibraryStore((state) => state.busy);
  const createProject = useProjectLibraryStore((state) => state.createProject);
  const duplicateProject = useProjectLibraryStore((state) => state.duplicateProject);
  const renameProject = useProjectLibraryStore((state) => state.renameProject);
  const switchProject = useProjectLibraryStore((state) => state.switchProject);
  const deleteProject = useProjectLibraryStore((state) => state.deleteProject);

  const setPlannerMessage = usePlannerStore((state) => state.setPlannerMessage);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [dialogFeedback, setDialogFeedback] = useState<DialogFeedback | null>(null);
  const [deleteFocusNonce, setDeleteFocusNonce] = useState(0);
  const createButtonRef = useRef<HTMLButtonElement>(null);
  const renameButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const pendingFocusProjectIdRef = useRef<string | null>(null);
  const pendingDeleteFocusIdsRef = useRef<string[] | null>(null);

  const resolveDeleteFocusTarget = useCallback((preferredIds: readonly string[]): HTMLElement | null => {
    for (const id of preferredIds) {
      const button = renameButtonRefs.current[id];
      if (button && button.isConnected && !button.disabled) {
        return button;
      }
    }
    const createButton = createButtonRef.current;
    if (createButton && createButton.isConnected && !createButton.disabled) {
      return createButton;
    }
    return null;
  }, []);

  useEffect(() => {
    if (!open || editingId !== null) return;
    const targetId = pendingFocusProjectIdRef.current;
    if (!targetId) return;
    pendingFocusProjectIdRef.current = null;

    const button = renameButtonRefs.current[targetId];
    if (button && button.isConnected && !button.disabled) {
      button.focus();
    }
  }, [editingId, open]);

  useEffect(() => {
    if (!open || busy || editingId !== null) return;
    const preferredIds = pendingDeleteFocusIdsRef.current;
    if (!preferredIds) return;
    pendingDeleteFocusIdsRef.current = null;

    const target = resolveDeleteFocusTarget(preferredIds);
    target?.focus();
  }, [busy, deleteFocusNonce, editingId, open, projects, resolveDeleteFocusTarget]);

  const sortedProjects = useMemo(() => {
    return [...projects].sort((a, b) => {
      if (a.id === activeProjectId) return -1;
      if (b.id === activeProjectId) return 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [projects, activeProjectId]);

  const handleClose = () => {
    pendingFocusProjectIdRef.current = null;
    pendingDeleteFocusIdsRef.current = null;
    setEditingId(null);
    setEditingTitle('');
    setRenameError(null);
    setDialogFeedback(null);
    closeModal();
  };

  const handleCreate = async () => {
    setDialogFeedback(null);
    const created = await createProject();
    if (!created) {
      setDialogFeedback({
        type: 'error',
        message: 'Neues Projekt konnte nicht angelegt werden.',
      });
      return;
    }
    handleClose();
    setPlannerMessage({
      type: 'success',
      message: `Neues Projekt „${created.title}“ angelegt.`,
    });
  };

  const handleSwitch = async (entry: ProjectLibraryEntry) => {
    setDialogFeedback(null);
    if (entry.id === activeProjectId) {
      handleClose();
      return;
    }
    const ok = await switchProject(entry.id);
    if (!ok) {
      setDialogFeedback({
        type: 'error',
        message: `Projekt „${entry.title}“ konnte nicht geladen werden.`,
      });
      return;
    }
    handleClose();
    requestAutoFit({ delayMs: 50 });
    setPlannerMessage({
      type: 'success',
      message: `Projekt „${entry.title}“ geladen.`,
    });
  };

  const handleDuplicate = async (entry: ProjectLibraryEntry) => {
    setDialogFeedback(null);
    const copy = await duplicateProject(entry.id);
    if (!copy) {
      setDialogFeedback({
        type: 'error',
        message: `Projekt „${entry.title}“ konnte nicht dupliziert werden.`,
      });
      return;
    }
    pendingFocusProjectIdRef.current = null;
    setEditingId(null);
    setRenameError(null);
    setDialogFeedback({
      type: 'success',
      message: `Projekt „${copy.title}“ als Kopie angelegt und geöffnet.`,
    });
  };

  const startRename = (entry: ProjectLibraryEntry) => {
    setDialogFeedback(null);
    pendingFocusProjectIdRef.current = null;
    setEditingId(entry.id);
    setEditingTitle(entry.title);
    setRenameError(null);
  };

  const cancelRename = (targetProjectId: string | null = editingId) => {
    pendingFocusProjectIdRef.current = targetProjectId;
    setEditingId(null);
    setEditingTitle('');
    setRenameError(null);
  };

  const commitRename = (entry: ProjectLibraryEntry) => {
    setDialogFeedback(null);
    const trimmed = editingTitle.trim();
    if (!trimmed) {
      setRenameError('Bitte gib einen Projektnamen ein.');
      return;
    }
    const ok = renameProject(entry.id, trimmed);
    if (ok) {
      pendingFocusProjectIdRef.current = entry.id;
      setEditingId(null);
      setEditingTitle('');
      setRenameError(null);
      setDialogFeedback({
        type: 'success',
        message: `Projekt umbenannt in „${trimmed}“.`,
      });
    } else {
      setRenameError(`Projekt „${entry.title}“ konnte nicht umbenannt werden.`);
    }
  };

  const handleDelete = async (entry: ProjectLibraryEntry) => {
    setDialogFeedback(null);
    const isLast = projects.length <= 1;
    const deletedIndex = sortedProjects.findIndex((item) => item.id === entry.id);
    const preferredFocusIds = [
      deletedIndex >= 0 ? sortedProjects[deletedIndex + 1]?.id : undefined,
      deletedIndex > 0 ? sortedProjects[deletedIndex - 1]?.id : undefined,
    ].filter((id): id is string => Boolean(id));
    const message = isLast
      ? `Projekt „${entry.title}“ wirklich löschen? Da es dein letztes Projekt ist, wird anschließend ein neuer leerer Plan angelegt.`
      : `Projekt „${entry.title}“ wirklich endgültig aus diesem Browser löschen?`;
    const confirmed = await requestConfirm(message, {
      returnFocusOnConfirm: () => resolveDeleteFocusTarget(preferredFocusIds),
    });
    if (!confirmed) return;

    pendingDeleteFocusIdsRef.current = preferredFocusIds;
    const ok = await deleteProject(entry.id);
    if (!ok) {
      pendingDeleteFocusIdsRef.current = null;
      setDialogFeedback({
        type: 'error',
        message: `Projekt „${entry.title}“ konnte nicht gelöscht werden.`,
      });
      return;
    }
    if (editingId === entry.id) {
      cancelRename(null);
    } else if (pendingFocusProjectIdRef.current === entry.id) {
      pendingFocusProjectIdRef.current = null;
    }
    setDeleteFocusNonce((count) => count + 1);
    setDialogFeedback({
      type: 'info',
      message: isLast
        ? `Projekt „${entry.title}“ gelöscht und leeres Projekt angelegt.`
        : `Projekt „${entry.title}“ gelöscht.`,
    });
  };

  const isFallback = storageMode === 'fallback';

  return (
    <AccessibleDialog
      open={open}
      onClose={handleClose}
      title="Projekte"
      description="Gespeicherte Pläne lokal im Browser verwalten, duplizieren und wechseln."
      className="max-w-xl"
    >
      <div className="flex min-h-0 flex-1 flex-col">
        {isFallback && (
          <div
            role="status"
            data-testid="project-library-fallback-notice"
            className="mx-5 mt-4 rounded border border-border bg-surface-raised px-4 py-3 text-sm text-foreground"
          >
            {fallbackNotice ??
              'Projektbibliothek nicht verfügbar (IndexedDB blockiert). Der Planer läuft im Einzelplan-Modus.'}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
          <span className="text-xs text-muted-foreground">
            {isFallback
              ? 'Einzelplan-Modus aktiv'
              : `${projects.length} ${projects.length === 1 ? 'Projekt' : 'Projekte'} lokal gespeichert`}
          </span>
          <button
            ref={createButtonRef}
            type="button"
            data-testid="project-create-btn"
            disabled={isFallback || busy}
            onClick={() => void handleCreate()}
            className="cad-btn cad-btn--active min-h-11 gap-2 px-3 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FolderPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Neues Projekt</span>
          </button>
        </div>

        <div
          data-testid="project-library-feedback"
          data-empty={dialogFeedback ? 'false' : 'true'}
          role={dialogFeedback?.type === 'error' ? 'alert' : 'status'}
          aria-live={dialogFeedback?.type === 'error' ? 'assertive' : 'polite'}
          aria-atomic="true"
          className={dialogFeedback ? 'shrink-0 px-5 pt-3' : ''}
        >
          {dialogFeedback && (
            <div
              className={`flex items-start gap-2 border border-l-4 border-border bg-surface-panel px-3 py-2 text-sm text-foreground ${DIALOG_FEEDBACK_TONE[dialogFeedback.type].border}`}
            >
              {DIALOG_FEEDBACK_TONE[dialogFeedback.type].icon}
              <span className="min-w-0 flex-1 break-words">{dialogFeedback.message}</span>
              <button
                type="button"
                aria-label="Meldung schließen"
                onClick={() => setDialogFeedback(null)}
                className="cad-btn min-h-11 min-w-11 shrink-0 justify-center px-1"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        <div
          data-testid="project-library-list"
          className="min-h-0 flex-1 divide-y divide-border overflow-y-auto px-5 py-2"
        >
          {isFallback ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Im Einzelplan-Modus kannst du deinen Plan weiterhin wie gewohnt bearbeiten und als .json-Datei
              sichern.
            </p>
          ) : sortedProjects.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Noch keine gespeicherten Projekte vorhanden.
            </p>
          ) : (
            sortedProjects.map((entry) => {
              const isActive = entry.id === activeProjectId;
              const isEditing = editingId === entry.id;
              const formattedDate = formatUpdatedAt(entry.updatedAt);

              return (
                <div
                  key={entry.id}
                  data-testid={`project-item-${entry.id}`}
                  data-active={isActive ? 'true' : 'false'}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          commitRename(entry);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') {
                            event.preventDefault();
                            cancelRename(entry.id);
                          }
                        }}
                        className="flex flex-col gap-1.5"
                      >
                        <div className="flex items-center gap-1.5">
                          <label htmlFor={`rename-input-${entry.id}`} className="sr-only">
                            Projektname
                          </label>
                          <input
                            id={`rename-input-${entry.id}`}
                            data-testid={`project-rename-input-${entry.id}`}
                            type="text"
                            value={editingTitle}
                            maxLength={MAX_PROJECT_TITLE_LENGTH}
                            autoFocus
                            onChange={(event) => {
                              setEditingTitle(event.target.value);
                              if (renameError) setRenameError(null);
                            }}
                            className="min-h-11 min-w-0 flex-1 rounded border border-control-border bg-background px-3 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                          />
                          <button
                            type="submit"
                            data-testid={`project-rename-save-${entry.id}`}
                            aria-label="Namen speichern"
                            className="cad-btn cad-btn--active min-h-11 min-w-11 justify-center"
                          >
                            <Check className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            data-testid={`project-rename-cancel-${entry.id}`}
                            aria-label="Umbenennen abbrechen"
                            onClick={() => cancelRename(entry.id)}
                            className="cad-btn cad-btn--line min-h-11 min-w-11 justify-center"
                          >
                            <X className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                        {renameError && (
                          <p role="alert" className="text-xs text-destructive">
                            {renameError}
                          </p>
                        )}
                      </form>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-foreground">
                            {entry.title}
                          </span>
                          {isActive && (
                            <span className="rounded border border-border bg-surface-raised px-1.5 py-0.5 text-[11px] font-medium text-foreground">
                              Aktiv
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {entry.nodeCount} {entry.nodeCount === 1 ? 'Bauteil' : 'Bauteile'} ·{' '}
                          {entry.edgeCount} {entry.edgeCount === 1 ? 'Leitung' : 'Leitungen'}
                          {formattedDate ? ` · Aktualisiert: ${formattedDate}` : ''}
                        </p>
                      </>
                    )}
                  </div>

                  {!isEditing && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!isActive && (
                        <button
                          type="button"
                          data-testid={`project-switch-${entry.id}`}
                          disabled={busy}
                          onClick={() => void handleSwitch(entry)}
                          className="cad-btn cad-btn--line min-h-11 px-3 text-xs font-medium"
                        >
                          Öffnen
                        </button>
                      )}
                      <button
                        ref={(node) => {
                          if (node) {
                            renameButtonRefs.current[entry.id] = node;
                          } else {
                            delete renameButtonRefs.current[entry.id];
                          }
                        }}
                        type="button"
                        data-testid={`project-rename-${entry.id}`}
                        disabled={busy}
                        onClick={() => startRename(entry)}
                        aria-label={`Projekt „${entry.title}“ umbenennen`}
                        title="Umbenennen"
                        className="cad-btn cad-btn--line min-h-11 min-w-11 justify-center"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        data-testid={`project-duplicate-${entry.id}`}
                        disabled={busy}
                        onClick={() => void handleDuplicate(entry)}
                        aria-label={`Projekt „${entry.title}“ duplizieren`}
                        title="Duplizieren"
                        className="cad-btn cad-btn--line min-h-11 min-w-11 justify-center"
                      >
                        <Copy className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        data-testid={`project-delete-${entry.id}`}
                        disabled={busy}
                        onClick={() => void handleDelete(entry)}
                        aria-label={`Projekt „${entry.title}“ löschen`}
                        title="Löschen"
                        className="cad-btn cad-btn--line min-h-11 min-w-11 justify-center text-destructive"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </AccessibleDialog>
  );
}
