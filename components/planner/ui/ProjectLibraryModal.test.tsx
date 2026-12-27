import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const requestConfirm = vi.fn((_message: string): Promise<boolean> => Promise.resolve(true));

vi.mock('../../ui/ConfirmDialog', () => ({
  requestConfirm: (message: string) => requestConfirm(message),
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

    // Leerer Titel zeigt Validierungsfehler und hält Fokus im Formular
    fireEvent.click(screen.getByTestId(`project-rename-${firstId}`));
    const emptyInput = screen.getByTestId(`project-rename-input-${firstId}`);
    emptyInput.focus();
    fireEvent.change(emptyInput, { target: { value: '   ' } });
    fireEvent.submit(emptyInput.closest('form')!);
    expect(screen.getByRole('alert')).toHaveTextContent('Bitte gib einen Projektnamen ein.');
    expect(emptyInput.closest('form')?.contains(document.activeElement)).toBe(true);
    expect(screen.queryByTestId(`project-rename-${firstId}`)).not.toBeInTheDocument();

    // Speichern per Enter-Submit stellt Fokus auf den Umbenennen-Button mit aktualisiertem Label wieder her
    fireEvent.change(emptyInput, { target: { value: '24V Ausbau' } });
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
});
