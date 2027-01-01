import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { PLANNER_STORAGE_KEY } from '@/lib/storageKeys';
import type { PlannerProjectContent } from '@/store/projectFile';
import { setReadOnlyPersistenceSuppressed } from '@/store/readOnlyPersistenceGuard';
import {
  PLANNER_RECOVERY_LIMIT,
  readPlannerRecoverySnapshots,
  resetSaveFailure,
  resetStorageAdaptersForTests,
  writePlannerRecovery,
} from '@/store/storage';
import { restorePlannerRecoverySnapshot, usePlannerStore } from '@/store/usePlannerStore';
import { RecoverySnapshotsPanel } from './RecoverySnapshotsPanel';

const KEY = PLANNER_STORAGE_KEY;
const SHARED_PLAN: PlannerProjectContent = {
  viewMode: 'electric',
  season: 'winter',
  nodes: [
    { id: 'shared-bat', type: 'battery', position: { x: 100, y: 0 }, data: { label: 'Geteilter Plan' } },
  ],
  edges: [],
  waterNodes: [],
  waterEdges: [],
};
const plan = (id: string) =>
  JSON.stringify({
    state: {
      nodes: [{ id, type: 'battery', position: { x: 0, y: 0 }, data: {} }],
      edges: [],
      waterNodes: [],
      waterEdges: [],
    },
    version: 1,
  });

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetSaveFailure();
  resetStorageAdaptersForTests();
  setReadOnlyPersistenceSuppressed(false);
  usePlannerStore.setState({
    readOnlyShare: false,
    readOnlySharePlan: null,
    readOnlyShareBackup: null,
    nodes: [],
    edges: [],
    waterNodes: [],
    waterEdges: [],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('RecoverySnapshotsPanel', () => {
  it('ist ohne gesicherte Stände unsichtbar (normaler Betrieb bleibt unverändert)', () => {
    render(<RecoverySnapshotsPanel />);
    expect(screen.queryByTestId('recovery-snapshots')).toBeNull();
  });

  it('zeigt jeden gesicherten Stand mit Grund und Zeit', () => {
    writePlannerRecovery(KEY, plan('a'), 'write-failed');
    writePlannerRecovery(KEY, plan('b'), 'conflict');
    render(<RecoverySnapshotsPanel />);

    expect(screen.getByTestId('recovery-snapshots')).toBeInTheDocument();
    expect(screen.getByText(/nach Schreibfehler/)).toBeInTheDocument();
    expect(screen.getByText(/fremder Stand im Speicher/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Übernehmen' })).toHaveLength(2);
  });

  it('Herunterladen ändert weder den Plan noch die Liste', () => {
    writePlannerRecovery(KEY, plan('a'), 'conflict');
    const createObjectURL = vi.fn(() => 'blob:test');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    render(<RecoverySnapshotsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Herunterladen' }));

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(readPlannerRecoverySnapshots()).toHaveLength(1);
    expect(usePlannerStore.getState().nodes).toEqual([]);
    vi.unstubAllGlobals();
  });

  it('Übernehmen übernimmt den gesicherten Plan, sichert den aktuellen Stand und entfernt genau diesen Eintrag', () => {
    usePlannerStore.setState({ nodes: [{ id: 'aktuell' } as never], edges: [] });
    writePlannerRecovery(KEY, plan('gesichert'), 'conflict');
    render(<RecoverySnapshotsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));

    expect(usePlannerStore.getState().nodes.map((node) => node.id)).toEqual(['gesichert']);
    expect(screen.getByRole('status')).toHaveTextContent('Stand übernommen');
    // Der vorherige Stand ist gesichert, und die Liste ist leer: nur der übernommene Eintrag ging.
    const remaining = readPlannerRecoverySnapshots();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.value).toContain('"aktuell"');
    expect(screen.getAllByRole('button', { name: 'Übernehmen' })).toHaveLength(1);
  });

  it('Übernehmen ohne Sicherung des aktuellen Stands ändert nichts', () => {
    usePlannerStore.setState({ nodes: [{ id: 'aktuell' } as never], edges: [] });
    writePlannerRecovery(KEY, plan('gesichert'), 'conflict');
    // Die Sicherung des aktuellen Stands darf nicht gelingen: Obergrenze erreichen.
    for (let i = 1; i < PLANNER_RECOVERY_LIMIT; i += 1) {
      writePlannerRecovery(KEY, plan(`fuell-${i}`), 'conflict');
    }
    render(<RecoverySnapshotsPanel />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Übernehmen' })[0]!);

    expect(usePlannerStore.getState().nodes.map((node) => node.id)).toEqual(['aktuell']);
    expect(screen.getByRole('status')).toHaveTextContent('nichts geändert');
    expect(readPlannerRecoverySnapshots()).toHaveLength(PLANNER_RECOVERY_LIMIT);
  });

  it('ein unlesbarer gesicherter Stand wird nicht übernommen und bleibt erhalten', () => {
    usePlannerStore.setState({ nodes: [{ id: 'aktuell' } as never], edges: [] });
    writePlannerRecovery(KEY, '{kaputt', 'conflict');
    render(<RecoverySnapshotsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));

    expect(usePlannerStore.getState().nodes.map((node) => node.id)).toEqual(['aktuell']);
    expect(screen.getByRole('status')).toHaveTextContent('unlesbar');
    expect(readPlannerRecoverySnapshots()).toHaveLength(1);
  });

  it('Entfernen braucht eine zweite Bestätigung und betrifft nur diesen Eintrag', () => {
    writePlannerRecovery(KEY, plan('a'), 'conflict');
    writePlannerRecovery(KEY, plan('b'), 'conflict');
    render(<RecoverySnapshotsPanel />);

    const [first] = screen.getAllByRole('button', { name: 'Entfernen' });
    fireEvent.click(first!);
    expect(readPlannerRecoverySnapshots()).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Endgültig entfernen' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Endgültig entfernen' }));
    const remaining = readPlannerRecoverySnapshots();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.value).toContain('"b"');
  });

  it('verschwindet, sobald der letzte gesicherte Stand weg ist', () => {
    writePlannerRecovery(KEY, plan('a'), 'conflict');
    render(<RecoverySnapshotsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Entfernen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Endgültig entfernen' }));

    act(() => undefined);
    expect(screen.queryByTestId('recovery-snapshots')).toBeNull();
  });

  it('lässt sich über einen 44x44-Schließen-Knopf ausblenden und erscheint bei einer neuen Sicherung automatisch wieder', () => {
    writePlannerRecovery(KEY, plan('a'), 'conflict');
    const { rerender } = render(<RecoverySnapshotsPanel />);

    const panel = screen.getByTestId('recovery-snapshots');
    expect(panel.className).toContain('right-4');
    expect(panel.className).not.toContain('left-1/2');
    const list = panel.querySelector('ul');
    expect(list?.className).toContain('max-h-[40dvh]');
    expect(list?.className).toContain('overflow-y-auto');

    const closeBtn = screen.getByRole('button', { name: 'Gesicherte Stände schließen' });
    expect(closeBtn.className).toContain('h-11');
    expect(closeBtn.className).toContain('w-11');

    fireEvent.click(closeBtn);
    expect(screen.queryByTestId('recovery-snapshots')).toBeNull();

    // Neue Sicherung trifft später ein → Panel erscheint automatisch wieder.
    act(() => {
      writePlannerRecovery(KEY, plan('b'), 'write-failed');
    });
    rerender(<RecoverySnapshotsPanel />);
    expect(screen.getByTestId('recovery-snapshots')).toBeInTheDocument();
    expect(screen.getByText(/nach Schreibfehler/)).toBeInTheDocument();
  });

  it('blendet gesicherte Stände im schreibgeschützten Teilen-Modus aus und zeigt sie nach dem Verlassen unverändert wieder an', () => {
    usePlannerStore.setState({
      nodes: [{ id: 'own-bat', type: 'battery', position: { x: 0, y: 0 }, data: {} }],
      edges: [],
    });
    writePlannerRecovery(KEY, plan('gesichert'), 'conflict');

    render(<RecoverySnapshotsPanel />);
    expect(screen.getByTestId('recovery-snapshots')).toBeInTheDocument();

    act(() => {
      usePlannerStore.getState().enterReadOnlyShare(SHARED_PLAN);
    });
    expect(screen.queryByTestId('recovery-snapshots')).toBeNull();
    expect(readPlannerRecoverySnapshots()).toHaveLength(1);

    act(() => {
      usePlannerStore.getState().exitReadOnlyShare();
    });
    expect(screen.getByTestId('recovery-snapshots')).toBeInTheDocument();
    expect(screen.getByText(/fremder Stand im Speicher/)).toBeInTheDocument();
    expect(usePlannerStore.getState().nodes.map((node) => node.id)).toEqual(['own-bat']);
    expect(readPlannerRecoverySnapshots()).toHaveLength(1);
    expect(readPlannerRecoverySnapshots()[0]!.value).toContain('"gesichert"');
  });

  it('blockiert restorePlannerRecoverySnapshot im schreibgeschützten Teilen-Modus ohne Seiteneffekte', () => {
    usePlannerStore.setState({
      nodes: [{ id: 'own-bat', type: 'battery', position: { x: 0, y: 0 }, data: {} }],
      edges: [],
    });
    writePlannerRecovery(KEY, plan('gesichert'), 'conflict');
    const [entry] = readPlannerRecoverySnapshots();
    expect(entry).toBeDefined();

    usePlannerStore.getState().enterReadOnlyShare(SHARED_PLAN);
    const beforeSnapshots = readPlannerRecoverySnapshots();
    const beforeNodes = usePlannerStore.getState().nodes.map((node) => node.id);

    const outcome = restorePlannerRecoverySnapshot(entry!);

    expect(outcome).toBe('read-only');
    expect(usePlannerStore.getState().readOnlyShare).toBe(true);
    expect(usePlannerStore.getState().nodes.map((node) => node.id)).toEqual(beforeNodes);
    expect(readPlannerRecoverySnapshots()).toEqual(beforeSnapshots);
  });

  it('übergibt den Tastaturfokus beim Schließen an resolveReturnFocus statt document.body', () => {
    writePlannerRecovery(KEY, plan('a'), 'conflict');
    render(
      <main id="main" tabIndex={-1}>
        <button type="button" data-testid="recovery-return-target">
          Planfläche
        </button>
        <RecoverySnapshotsPanel
          resolveReturnFocus={() =>
            document.querySelector<HTMLElement>('[data-testid="recovery-return-target"]')
          }
        />
      </main>
    );

    const closeBtn = screen.getByRole('button', { name: 'Gesicherte Stände schließen' });
    closeBtn.focus();
    expect(document.activeElement).toBe(closeBtn);

    fireEvent.click(closeBtn);

    expect(screen.queryByTestId('recovery-snapshots')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('recovery-return-target'));
  });

  it('übergibt den Tastaturfokus beim Entfernen des letzten gesicherten Stands an main#main statt document.body', () => {
    writePlannerRecovery(KEY, plan('a'), 'conflict');
    render(
      <main id="main" tabIndex={-1}>
        <RecoverySnapshotsPanel />
      </main>
    );

    const removeBtn = screen.getByRole('button', { name: 'Entfernen' });
    removeBtn.focus();
    fireEvent.click(removeBtn);

    const confirmBtn = screen.getByRole('button', { name: 'Endgültig entfernen' });
    confirmBtn.focus();
    expect(document.activeElement).toBe(confirmBtn);

    fireEvent.click(confirmBtn);

    expect(screen.queryByTestId('recovery-snapshots')).toBeNull();
    expect(document.activeElement).toBe(document.querySelector('main#main'));
  });

  it('stiehlt keinen Fokus, wenn das Panel bei Fokus außerhalb geschlossen wird', () => {
    writePlannerRecovery(KEY, plan('a'), 'conflict');
    render(
      <main id="main" tabIndex={-1}>
        <button type="button" data-testid="outside-btn">
          Außen
        </button>
        <RecoverySnapshotsPanel />
      </main>
    );

    const outsideBtn = screen.getByTestId('outside-btn');
    outsideBtn.focus();
    expect(document.activeElement).toBe(outsideBtn);

    fireEvent.click(screen.getByRole('button', { name: 'Gesicherte Stände schließen' }));

    expect(screen.queryByTestId('recovery-snapshots')).toBeNull();
    expect(document.activeElement).toBe(outsideBtn);
  });
});
