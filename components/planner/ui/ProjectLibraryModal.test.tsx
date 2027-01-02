import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { MinimalStorage } from '../../../lib/storageKeys';
import { sanitizePlannerProjectContent, type PlannerProjectContent } from '../../../store/projectFile';
import type { ProjectSnapshotStore } from '../../../store/projectLibraryDb';
import {
  configureProjectLibraryForTests,
  INDEXEDDB_FALLBACK_NOTICE,
  useProjectLibraryStore,
} from '../../../store/useProjectLibraryStore';
import { usePlannerStore } from '../../../store/usePlannerStore';
import type { PlannerMenus } from '../hooks/usePlannerActions';
import { PlannerMenubar, PlannerPhoneMenu } from './PlannerMenubar';
import { ProjectLibraryModal } from './ProjectLibraryModal';
import { ConfirmDialogHost, type ConfirmDialogOptions } from '../../ui/ConfirmDialog';

const requestConfirm = vi.fn((_message: string, _options?: ConfirmDialogOptions): Promise<boolean> =>
  Promise.resolve(true)
);

vi.mock('../../ui/ConfirmDialog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../ui/ConfirmDialog')>()),
  requestConfirm: (message: string, options?: ConfirmDialogOptions) => requestConfirm(message, options),
}));

function createMemoryStorage(): MinimalStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function createMemorySnapshotStore(available = true): ProjectSnapshotStore {
  const records = new Map<string, PlannerProjectContent>();
  return {
    isAvailable: () => available,
    openCheck: () => {
      if (!available) return Promise.reject(new Error('IndexedDB unavailable'));
      return Promise.resolve();
    },
    get: (id) => {
      const found = records.get(id);
      return Promise.resolve(found ? sanitizePlannerProjectContent(found) : null);
    },
    put: (id, content) => {
      records.set(id, sanitizePlannerProjectContent(content));
      return Promise.resolve();
    },
    delete: (id) => {
      records.delete(id);
      return Promise.resolve();
    },
  };
}

const EMPTY_MENUS: PlannerMenus = {
  datei: [{ items: [] }],
  bearbeiten: [{ items: [] }],
  ansicht: [{ items: [] }],
  werkzeuge: [{ items: [] }],
  planung: [{ items: [] }],
  hilfe: [{ items: [] }],
};

describe('PlannerMenubar & PlannerPhoneMenu — Projekte-Zugang und ARIA', () => {
  it('zeigt den aktiven Projektnamen und einen „Projekte“-Menuitem-Auslöser innerhalb role="menubar"', () => {
    const onOpenProjects = vi.fn();
    render(
      <PlannerMenubar
        menus={EMPTY_MENUS}
        projectName="24V Sprinter"
        openMenu={null}
        onOpenMenu={vi.fn()}
        onOpenProjects={onOpenProjects}
        status={<span>0 Bauteile</span>}
      />
    );

    expect(screen.getByTestId('menubar-project-name')).toHaveTextContent('24V Sprinter');
    const menubar = screen.getByRole('menubar', { name: 'Hauptmenü des Planers' });
    const projekteBtn = within(menubar).getByRole('menuitem', { name: 'Projekte' });
    expect(projekteBtn).toHaveAttribute('data-testid', 'menubar-projekte');
    expect(projekteBtn).toHaveAttribute('aria-haspopup', 'dialog');

    fireEvent.click(projekteBtn);
    expect(onOpenProjects).toHaveBeenCalledTimes(1);
  });

  it('bietet im mobilen Menü (PlannerPhoneMenu) direkten Zugang zum „Projekte“-Modal', () => {
    const onOpenProjects = vi.fn();
    render(<PlannerPhoneMenu menus={EMPTY_MENUS} onOpenProjects={onOpenProjects} />);

    fireEvent.click(screen.getByTestId('phone-menu'));
    const sheet = screen.getByTestId('phone-menu-sheet');
    const projectsTrigger = within(sheet).getByTestId('phone-menu-projects');
    expect(projectsTrigger).toHaveTextContent('Projekte');

    fireEvent.click(projectsTrigger);
    expect(onOpenProjects).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('phone-menu-sheet')).not.toBeInTheDocument();
  });

  it('setzt Fokus in das mobile Menüblatt, fängt Tab ein und gibt Fokus bei Escape zurück', async () => {
    render(<PlannerPhoneMenu menus={EMPTY_MENUS} onOpenProjects={vi.fn()} />);

    const trigger = screen.getByTestId('phone-menu');
    trigger.focus();
    fireEvent.click(trigger);

    const sheet = screen.getByRole('dialog', { name: 'Menü' });
    expect(sheet).toHaveAttribute('aria-modal', 'true');
    expect(sheet).toHaveAttribute('id', trigger.getAttribute('aria-controls'));

    await waitFor(() => {
      expect(sheet.contains(document.activeElement)).toBe(true);
    });

    sheet.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(sheet.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(sheet);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('phone-menu-sheet')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});

describe('ProjectLibraryModal — CRUD, Tastatur und Fallback', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    requestConfirm.mockResolvedValue(true);
    usePlannerStore.getState().clearPlan();
    configureProjectLibraryForTests({
      snapshotStore: createMemorySnapshotStore(true),
      manifestStorage: createMemoryStorage(),
    });
    await useProjectLibraryStore.getState().initialize();
  });

  it('ermöglicht Anlegen, Umbenennen (inkl. Escape-Abbruch), Duplizieren, Wechseln und Löschen mit Bestätigung', async () => {
    useProjectLibraryStore.getState().openModal();
    render(<ProjectLibraryModal />);

    const dialog = screen.getByRole('dialog', { name: 'Projekte' });
    expect(dialog).toBeInTheDocument();

    const firstId = useProjectLibraryStore.getState().activeProjectId!;

    // Inline umbenennen starten und mit Escape abbrechen (Modal bleibt offen!)
    fireEvent.click(screen.getByTestId(`project-rename-${firstId}`));
    const inputCancel = screen.getByTestId(`project-rename-input-${firstId}`);
    fireEvent.change(inputCancel, { target: { value: 'Verworfen' } });
    fireEvent.keyDown(inputCancel, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Projekte' })).toBeInTheDocument();
    expect(useProjectLibraryStore.getState().projects[0]?.title).toBe('Mein Plan');
    expect(screen.getByTestId(`project-rename-${firstId}`)).toHaveFocus();

    // Inline umbenennen und speichern
    fireEvent.click(screen.getByTestId(`project-rename-${firstId}`));
    const inputSave = screen.getByTestId(`project-rename-input-${firstId}`);
    fireEvent.change(inputSave, { target: { value: '12V Basis' } });
    fireEvent.click(screen.getByTestId(`project-rename-save-${firstId}`));
    expect(useProjectLibraryStore.getState().projects[0]?.title).toBe('12V Basis');
    expect(screen.getByTestId(`project-rename-${firstId}`)).toHaveFocus();

    // Duplizieren
    fireEvent.click(screen.getByTestId(`project-duplicate-${firstId}`));
    await waitFor(() => expect(useProjectLibraryStore.getState().projects).toHaveLength(2));

    // Zurück zum ersten Projekt wechseln
    fireEvent.click(screen.getByTestId(`project-switch-${firstId}`));
    await waitFor(() => expect(useProjectLibraryStore.getState().activeProjectId).toBe(firstId));

    // Wieder öffnen und zweites Projekt löschen (mit Bestätigung)
    useProjectLibraryStore.getState().openModal();
    const secondId = useProjectLibraryStore.getState().projects.find((p) => p.id !== firstId)!.id;
    fireEvent.click(await screen.findByTestId(`project-delete-${secondId}`));
    await waitFor(() => expect(requestConfirm).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(useProjectLibraryStore.getState().projects).toHaveLength(1));
  });

  it('stellt den Fokus nach Abbruch, Escape auf Formular-Buttons und Enter-Speichern wieder auf den Umbenennen-Button her', () => {
    useProjectLibraryStore.getState().openModal();
    render(<ProjectLibraryModal />);

    const firstId = useProjectLibraryStore.getState().activeProjectId!;

    // Abbruch per Klick auf den Abbrechen-Button
    fireEvent.click(screen.getByTestId(`project-rename-${firstId}`));
    fireEvent.click(screen.getByTestId(`project-rename-cancel-${firstId}`));
    expect(screen.getByRole('dialog', { name: 'Projekte' })).toBeInTheDocument();
    expect(screen.getByTestId(`project-rename-${firstId}`)).toHaveFocus();

    // Escape auf dem Speichern-Button bricht Umbenennen ab, schließt das Modal nicht und stellt Fokus wieder her
    fireEvent.click(screen.getByTestId(`project-rename-${firstId}`));
    const saveBtnForEsc = screen.getByTestId(`project-rename-save-${firstId}`);
    saveBtnForEsc.focus();
    fireEvent.keyDown(saveBtnForEsc, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Projekte' })).toBeInTheDocument();
    expect(screen.getByTestId(`project-rename-${firstId}`)).toHaveFocus();

    // Escape auf dem Abbrechen-Button bricht Umbenennen ab, schließt das Modal nicht und stellt Fokus wieder her
    fireEvent.click(screen.getByTestId(`project-rename-${firstId}`));
    const cancelBtnForEsc = screen.getByTestId(`project-rename-cancel-${firstId}`);
    cancelBtnForEsc.focus();
    fireEvent.keyDown(cancelBtnForEsc, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Projekte' })).toBeInTheDocument();
    expect(screen.getByTestId(`project-rename-${firstId}`)).toHaveFocus();

    // Leerer Titel zeigt Validierungsfehler, verknüpft Input per ARIA und hält Fokus im Formular
    fireEvent.click(screen.getByTestId(`project-rename-${firstId}`));
    const emptyInput = screen.getByTestId(`project-rename-input-${firstId}`);
    expect(emptyInput).toHaveAttribute('aria-invalid', 'false');
    expect(emptyInput).not.toHaveAttribute('aria-describedby');
    emptyInput.focus();
    fireEvent.change(emptyInput, { target: { value: '   ' } });
    fireEvent.submit(emptyInput.closest('form')!);
    const emptyAlert = screen.getByRole('alert');
    expect(emptyAlert).toHaveTextContent('Bitte gib einen Projektnamen ein.');
    expect(emptyAlert).toHaveAttribute('id', `rename-error-${firstId}`);
    expect(emptyInput).toHaveAttribute('aria-invalid', 'true');
    expect(emptyInput).toHaveAttribute('aria-describedby', `rename-error-${firstId}`);
    expect(emptyInput.closest('form')?.contains(document.activeElement)).toBe(true);
    expect(screen.queryByTestId(`project-rename-${firstId}`)).not.toBeInTheDocument();

    // Speichern per Enter-Submit stellt Fokus auf den Umbenennen-Button mit aktualisiertem Label wieder her
    fireEvent.change(emptyInput, { target: { value: '24V Ausbau' } });
    expect(emptyInput).toHaveAttribute('aria-invalid', 'false');
    expect(emptyInput).not.toHaveAttribute('aria-describedby');
    fireEvent.submit(emptyInput.closest('form')!);
    const restoredButton = screen.getByTestId(`project-rename-${firstId}`);
    expect(restoredButton).toHaveFocus();
    expect(restoredButton).toHaveAttribute('aria-label', 'Projekt „24V Ausbau“ umbenennen');
  });

  it('zeigt im Fallback-Modus einen klaren deutschen Statushinweis und deaktiviert „Neues Projekt“', async () => {
    configureProjectLibraryForTests({
      snapshotStore: createMemorySnapshotStore(false),
      manifestStorage: createMemoryStorage(),
    });
    await useProjectLibraryStore.getState().initialize();
    useProjectLibraryStore.getState().openModal();

    render(<ProjectLibraryModal />);
    expect(screen.getByTestId('project-library-fallback-notice')).toHaveTextContent(
      INDEXEDDB_FALLBACK_NOTICE
    );
    expect(screen.getByTestId('project-create-btn')).toBeDisabled();
  });

  it('hält den Fokus nach bestätigtem Projekt-Löschen innerhalb des Modals (nächste Zeile, vorherige Zeile, Neues-Projekt-Button)', async () => {
    const actualConfirm =
      await vi.importActual<typeof import('../../ui/ConfirmDialog')>('../../ui/ConfirmDialog');
    requestConfirm.mockImplementation((message, options) => actualConfirm.requestConfirm(message, options));

    // Drei Projekte anlegen: p1 (aktiv), p2, p3
    const p1Id = useProjectLibraryStore.getState().activeProjectId!;
    const p2 = await useProjectLibraryStore.getState().duplicateProject(p1Id);
    expect(p2).not.toBeNull();
    const p3 = await useProjectLibraryStore.getState().duplicateProject(p1Id);
    expect(p3).not.toBeNull();

    useProjectLibraryStore.getState().openModal();
    render(
      <main id="main" tabIndex={-1}>
        <ProjectLibraryModal />
        <ConfirmDialogHost />
      </main>
    );

    const dialog = screen.getByRole('dialog', { name: 'Projekte' });
    const getRenderedOrder = () =>
      Array.from(dialog.querySelectorAll<HTMLElement>('[data-testid^="project-item-"]')).map((el) =>
        el.getAttribute('data-testid')!.replace('project-item-', '')
      );

    // 1) Abbrechen gibt Fokus an den ursprünglichen Löschen-Button zurück
    const initialOrder = getRenderedOrder();
    expect(initialOrder).toHaveLength(3);
    const firstRowDelete = screen.getByTestId(`project-delete-${initialOrder[0]!}`);
    firstRowDelete.focus();
    fireEvent.click(firstRowDelete);
    expect(await screen.findByRole('dialog', { name: 'Bitte bestätigen' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Bitte bestätigen' })).not.toBeInTheDocument()
    );
    expect(firstRowDelete).toHaveFocus();

    // 2) Erste Zeile löschen -> Fokus wandert zur nächsten überlebenden Zeile im Modal
    const nextRowId = initialOrder[1]!;
    fireEvent.click(firstRowDelete);
    expect(await screen.findByRole('dialog', { name: 'Bitte bestätigen' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      expect(useProjectLibraryStore.getState().projects).toHaveLength(2);
      expect(screen.getByTestId(`project-rename-${nextRowId}`)).toHaveFocus();
    });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(document.body);

    // 3) Letzte Zeile von zweien löschen -> Fokus wandert zur vorherigen überlebenden Zeile
    const twoRowOrder = getRenderedOrder();
    expect(twoRowOrder).toHaveLength(2);
    const lastRowDelete = screen.getByTestId(`project-delete-${twoRowOrder[1]!}`);
    const prevRowId = twoRowOrder[0]!;
    lastRowDelete.focus();
    fireEvent.click(lastRowDelete);
    expect(await screen.findByRole('dialog', { name: 'Bitte bestätigen' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      expect(useProjectLibraryStore.getState().projects).toHaveLength(1);
      expect(screen.getByTestId(`project-rename-${prevRowId}`)).toHaveFocus();
    });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(document.body);

    // 4) Einziges verbliebenes Projekt löschen -> Fokus wandert zum „Neues Projekt“-Button
    const onlyRowId = getRenderedOrder()[0]!;
    const onlyRowDelete = screen.getByTestId(`project-delete-${onlyRowId}`);
    onlyRowDelete.focus();
    fireEvent.click(onlyRowDelete);
    expect(await screen.findByRole('dialog', { name: 'Bitte bestätigen' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      expect(screen.getByTestId('project-create-btn')).toHaveFocus();
    });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
  });

  it('zeigt Rückmeldungen für im Dialog bleibende Aktionen inline an, leitet Schließen-Erfolge an den globalen Meldungsplatz und leert bei Schließen oder neuer Aktion', async () => {
    usePlannerStore.setState({ plannerMessage: null });
    useProjectLibraryStore.getState().openModal();
    render(<ProjectLibraryModal />);

    const dialog = screen.getByRole('dialog', { name: 'Projekte' });
    const feedbackRegion = within(dialog).getByTestId('project-library-feedback');
    expect(feedbackRegion).toHaveAttribute('data-empty', 'true');

    const firstId = useProjectLibraryStore.getState().activeProjectId!;

    // 1) Umbenennen -> inline status (polite), globaler Platz bleibt leer
    fireEvent.click(screen.getByTestId(`project-rename-${firstId}`));
    fireEvent.change(screen.getByTestId(`project-rename-input-${firstId}`), {
      target: { value: 'Sprinter 12V' },
    });
    fireEvent.click(screen.getByTestId(`project-rename-save-${firstId}`));
    expect(feedbackRegion).toHaveAttribute('data-empty', 'false');
    expect(feedbackRegion).toHaveAttribute('role', 'status');
    expect(feedbackRegion).toHaveAttribute('aria-live', 'polite');
    expect(feedbackRegion).toHaveTextContent('Projekt umbenannt in „Sprinter 12V“.');
    expect(usePlannerStore.getState().plannerMessage).toBeNull();

    // 2) Duplizieren -> inline status (polite)
    fireEvent.click(screen.getByTestId(`project-duplicate-${firstId}`));
    await waitFor(() => {
      expect(feedbackRegion).toHaveTextContent(/als Kopie angelegt und geöffnet/);
    });
    expect(feedbackRegion).toHaveAttribute('role', 'status');
    expect(feedbackRegion).toHaveAttribute('aria-live', 'polite');
    expect(usePlannerStore.getState().plannerMessage).toBeNull();

    // 3) Löschen -> inline info status (polite)
    const secondId = useProjectLibraryStore.getState().projects.find((p) => p.id !== firstId)!.id;
    fireEvent.click(screen.getByTestId(`project-delete-${secondId}`));
    await waitFor(() => {
      expect(feedbackRegion).toHaveTextContent(/gelöscht/);
    });
    expect(feedbackRegion).toHaveAttribute('role', 'status');
    expect(feedbackRegion).toHaveAttribute('aria-live', 'polite');
    expect(usePlannerStore.getState().plannerMessage).toBeNull();

    // 4) Neue Aktion starten (Umbenennen öffnen) leert vorherige Inline-Meldung
    fireEvent.click(screen.getByTestId(`project-rename-${firstId}`));
    expect(feedbackRegion).toHaveAttribute('data-empty', 'true');
    fireEvent.click(screen.getByTestId(`project-rename-cancel-${firstId}`));

    // 5) Fehler beim Anlegen, Wechseln, Duplizieren und Löschen -> inline alert (assertive)
    const {
      createProject: origCreate,
      duplicateProject: origDuplicate,
      deleteProject: origDelete,
      switchProject: origSwitch,
    } = useProjectLibraryStore.getState();

    try {
      act(() => {
        useProjectLibraryStore.setState({ createProject: vi.fn().mockResolvedValueOnce(null) });
      });
      fireEvent.click(screen.getByTestId('project-create-btn'));
      await waitFor(() => {
        expect(feedbackRegion).toHaveTextContent('Neues Projekt konnte nicht angelegt werden.');
      });
      expect(feedbackRegion).toHaveAttribute('role', 'alert');
      expect(feedbackRegion).toHaveAttribute('aria-live', 'assertive');
      act(() => {
        useProjectLibraryStore.setState({ createProject: origCreate });
        useProjectLibraryStore.setState({ duplicateProject: vi.fn().mockResolvedValueOnce(null) });
      });

      fireEvent.click(screen.getByTestId(`project-duplicate-${firstId}`));
      await waitFor(() => {
        expect(feedbackRegion).toHaveTextContent('Projekt „Sprinter 12V“ konnte nicht dupliziert werden.');
      });
      expect(feedbackRegion).toHaveAttribute('role', 'alert');
      expect(feedbackRegion).toHaveAttribute('aria-live', 'assertive');
      act(() => {
        useProjectLibraryStore.setState({ duplicateProject: origDuplicate });
        useProjectLibraryStore.setState({ deleteProject: vi.fn().mockResolvedValueOnce(false) });
      });

      fireEvent.click(screen.getByTestId(`project-delete-${firstId}`));
      await waitFor(() => {
        expect(feedbackRegion).toHaveTextContent('Projekt „Sprinter 12V“ konnte nicht gelöscht werden.');
      });
      expect(feedbackRegion).toHaveAttribute('role', 'alert');
      expect(feedbackRegion).toHaveAttribute('aria-live', 'assertive');
      act(() => {
        useProjectLibraryStore.setState({ deleteProject: origDelete });
      });

      // Schließen leert die Inline-Meldung
      fireEvent.keyDown(document, { key: 'Escape' });
      act(() => {
        useProjectLibraryStore.getState().openModal();
      });
      await waitFor(() => {
        expect(screen.getByTestId('project-library-feedback')).toHaveAttribute('data-empty', 'true');
      });

      // 6) Erfolgreiches Anlegen schließt das Modal und schreibt in den globalen Meldungsplatz
      fireEvent.click(screen.getByTestId('project-create-btn'));
      await waitFor(() => expect(useProjectLibraryStore.getState().modalOpen).toBe(false));
      expect(usePlannerStore.getState().plannerMessage?.type).toBe('success');
      expect(usePlannerStore.getState().plannerMessage?.message).toMatch(/Neues Projekt .* angelegt/);

      // 7) Wechsel-Fehler bleibt inline, Wechsel-Erfolg schließt und nutzt globalen Meldungsplatz
      act(() => {
        usePlannerStore.setState({ plannerMessage: null });
        useProjectLibraryStore.getState().openModal();
      });
      const switchBtn = await screen.findByTestId(`project-switch-${firstId}`);
      act(() => {
        useProjectLibraryStore.setState({ switchProject: vi.fn().mockResolvedValueOnce(false) });
      });
      fireEvent.click(switchBtn);
      await waitFor(() => {
        expect(screen.getByTestId('project-library-feedback')).toHaveTextContent(
          'Projekt „Sprinter 12V“ konnte nicht geladen werden.'
        );
      });
      expect(screen.getByTestId('project-library-feedback')).toHaveAttribute('role', 'alert');
      expect(screen.getByTestId('project-library-feedback')).toHaveAttribute('aria-live', 'assertive');
      act(() => {
        useProjectLibraryStore.setState({ switchProject: origSwitch });
      });

      fireEvent.click(screen.getByTestId(`project-switch-${firstId}`));
      await waitFor(() => expect(useProjectLibraryStore.getState().modalOpen).toBe(false));
      expect(usePlannerStore.getState().plannerMessage).toEqual({
        type: 'success',
        message: 'Projekt „Sprinter 12V“ geladen.',
      });
    } finally {
      act(() => {
        useProjectLibraryStore.setState({
          createProject: origCreate,
          duplicateProject: origDuplicate,
          deleteProject: origDelete,
          switchProject: origSwitch,
        });
      });
    }
  });

  it('zeigt eine verständliche deutsche Fehlermeldung, wenn renameProject false zurückgibt', () => {
    const origRename = useProjectLibraryStore.getState().renameProject;
    useProjectLibraryStore.setState({ renameProject: vi.fn().mockReturnValueOnce(false) });
    useProjectLibraryStore.getState().openModal();

    try {
      render(<ProjectLibraryModal />);
      const firstId = useProjectLibraryStore.getState().activeProjectId!;

      fireEvent.click(screen.getByTestId(`project-rename-${firstId}`));
      const input = screen.getByTestId(`project-rename-input-${firstId}`);
      expect(input).toHaveAttribute('aria-invalid', 'false');
      expect(input).not.toHaveAttribute('aria-describedby');
      fireEvent.change(input, { target: { value: 'Blockierter Name' } });
      fireEvent.submit(input.closest('form')!);

      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('Projekt „Mein Plan“ konnte nicht umbenannt werden.');
      expect(alert).toHaveAttribute('id', `rename-error-${firstId}`);
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(input).toHaveAttribute('aria-describedby', `rename-error-${firstId}`);
      // Eingabefeld bleibt offen, damit der Nutzer abbrechen oder korrigieren kann
      expect(screen.getByTestId(`project-rename-input-${firstId}`)).toBeInTheDocument();

      // Beim Tippen werden Fehlerstatus und aria-describedby zurückgesetzt
      fireEvent.change(input, { target: { value: 'Korrigierter Name' } });
      expect(input).toHaveAttribute('aria-invalid', 'false');
      expect(input).not.toHaveAttribute('aria-describedby');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      useProjectLibraryStore.setState({ renameProject: origRename });
    }
  });

  it('übergibt den Tastaturfokus beim Schließen des Inline-Feedback-Banners an Neues Projekt statt an document.body', async () => {
    useProjectLibraryStore.getState().openModal();
    render(<ProjectLibraryModal />);

    const firstId = useProjectLibraryStore.getState().activeProjectId!;
    fireEvent.click(screen.getByTestId(`project-duplicate-${firstId}`));

    const feedbackRegion = screen.getByTestId('project-library-feedback');
    await waitFor(() => {
      expect(feedbackRegion).toHaveAttribute('data-empty', 'false');
    });

    const dismissButton = screen.getByRole('button', { name: 'Meldung schließen' });
    dismissButton.focus();
    expect(document.activeElement).toBe(dismissButton);

    fireEvent.click(dismissButton);

    expect(feedbackRegion).toHaveAttribute('data-empty', 'true');
    expect(document.activeElement).toBe(screen.getByTestId('project-create-btn'));
    expect(document.activeElement).not.toBe(document.body);
  });
});
