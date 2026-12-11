import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PLANNER_STORAGE_KEY } from '../../../lib/storageKeys';
import { TEMPLATE_KASTENWAGEN, TEMPLATE_MINIMALIST } from '../templates';
import { encodeSharePlan } from '../../../store/sharePlan';
import { buildCleanEntryUrl, usePlannerEntryPlan } from './usePlannerEntryPlan';

const applyTemplate = vi.fn();
const importProject = vi.fn(() => true);
const setHasOnboarded = vi.fn();
const requestConfirm = vi.fn((_message: string): Promise<boolean> => Promise.resolve(false));

vi.mock('../../ui/ConfirmDialog', () => ({
  requestConfirm: (message: string) => requestConfirm(message),
}));

const plannerState = {
  nodes: [] as unknown[],
  edges: [] as unknown[],
  waterNodes: [] as unknown[],
  waterEdges: [] as unknown[],
  viewMode: 'electric',
  season: 'summer',
  applyTemplate,
  importProject,
};

vi.mock('../../../store/usePlannerStore', () => ({
  usePlannerStore: { getState: () => plannerState },
}));

vi.mock('../../../lib/store', () => ({
  useAppStore: (selector: (state: { setHasOnboarded: typeof setHasOnboarded }) => unknown) =>
    selector({ setHasOnboarded }),
}));

const entrySeen: string[] = [];

function Probe() {
  const { notice, entryPending } = usePlannerEntryPlan();
  // Jeder Renderwert wird festgehalten: `render` flusht Effekte, der erste
  // Render liegt aber VOR der Entscheidung — nur so ist prüfbar, dass der
  // Einstieg überhaupt einmal offen war.
  entrySeen.push(entryPending ? 'true' : 'false');
  return (
    <>
      {notice ? <p>{notice.message}</p> : null}
      <span data-testid="entry-pending">{entryPending ? 'true' : 'false'}</span>
    </>
  );
}

describe('usePlannerEntryPlan — Einstieg in den Planer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    importProject.mockReturnValue(true);
    plannerState.nodes = [];
    plannerState.edges = [];
    plannerState.waterNodes = [];
    plannerState.waterEdges = [];
    window.localStorage.clear();
    window.history.pushState({}, '', '/planer/');
  });

  it('lädt beim ersten Besuch das Beispiel-Setup statt einer leeren Fläche', async () => {
    render(<Probe />);

    await waitFor(() => expect(applyTemplate).toHaveBeenCalledWith('kastenwagen'));
    expect(await screen.findByText(/Beispiel geladen/)).toBeInTheDocument();
    expect(setHasOnboarded).not.toHaveBeenCalled();
  });

  /**
   * `entryPending` ist der Einstiegs-Anteil von `data-plan-settled` an der
   * Planer-Hülle. Es muss den Einstieg VOR der Entscheidung als offen melden
   * und ihn danach schließen — sonst wartet ein Screenshot-Werkzeug entweder
   * ewig oder es fotografiert zu früh.
   */
  it('meldet den Einstieg als offen, bis die Rangfolge entschieden ist', async () => {
    entrySeen.length = 0;
    render(<Probe />);

    // Der erste Renderwert ist VOR der Entscheidung entstanden.
    expect(entrySeen[0]).toBe('true');
    await waitFor(() => expect(applyTemplate).toHaveBeenCalledWith('kastenwagen'));
    expect(screen.getByTestId('entry-pending')).toHaveTextContent('false');
  });

  it('schließt den Einstieg auch, wenn ein eigener Plan im Speicher liegt', async () => {
    window.localStorage.setItem(PLANNER_STORAGE_KEY, '{"state":{"nodes":[]},"version":1}');
    entrySeen.length = 0;
    render(<Probe />);

    // Nichts wird geladen — aber der Einstieg ist trotzdem „durch“, sonst
    // bliebe der Anker für immer falsch.
    expect(entrySeen[0]).toBe('true');
    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    expect(applyTemplate).not.toHaveBeenCalled();
  });

  it('lässt einen gespeicherten Plan unangetastet (kein Beispiel darüber)', async () => {
    window.localStorage.setItem(PLANNER_STORAGE_KEY, '{"state":{"nodes":[]},"version":1}');
    render(<Probe />);

    // Dem Effekt einen Durchlauf geben — danach darf nichts geladen sein.
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(applyTemplate).not.toHaveBeenCalled();
    expect(importProject).not.toHaveBeenCalled();
  });

  it('löst ?template=ladebooster-solar auf das Kastenwagen-Setup auf und räumt die Adresse auf', async () => {
    window.history.pushState({}, '', '/planer/?template=ladebooster-solar');
    render(<Probe />);

    await waitFor(() => expect(applyTemplate).toHaveBeenCalledWith('kastenwagen'));
    expect(setHasOnboarded).toHaveBeenCalledWith(true);
    expect(window.location.search).toBe('');
  });

  it('öffnet einen geteilten Plan aus dem Hash direkt auf der Fläche', async () => {
    const hash = await encodeSharePlan({
      viewMode: 'electric',
      season: 'summer',
      nodes: TEMPLATE_MINIMALIST.nodes as never,
      edges: TEMPLATE_MINIMALIST.edges as never,
      waterNodes: [],
      waterEdges: [],
    });
    window.history.pushState({}, '', `/planer/#${hash}`);
    render(<Probe />);

    await waitFor(() => expect(importProject).toHaveBeenCalledTimes(1));
    expect(applyTemplate).not.toHaveBeenCalled();
    expect(await screen.findByText(/Geteilter Plan geladen/)).toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });

  it('meldet einen beschädigten Teilen-Link sichtbar und lässt den Plan unverändert', async () => {
    window.history.pushState({}, '', '/planer/#plan=z.kaputt');
    render(<Probe />);

    expect(await screen.findByText(/konnte nicht geladen werden/)).toBeInTheDocument();
    expect(importProject).not.toHaveBeenCalled();
    expect(applyTemplate).not.toHaveBeenCalled();
  });

  it('H5: fragt um Bestätigung, bevor ein #plan=-Link ein bearbeitetes Starter-Setup (300 Ah) überschreibt', async () => {
    plannerState.nodes = TEMPLATE_KASTENWAGEN.nodes.map((node) =>
      node.id === 'battery-1' ? { ...node, data: { ...node.data, capacity: 300 } } : node
    );
    plannerState.edges = [...TEMPLATE_KASTENWAGEN.edges];

    const hash = await encodeSharePlan({
      viewMode: 'electric',
      season: 'summer',
      nodes: TEMPLATE_KASTENWAGEN.nodes as never,
      edges: TEMPLATE_KASTENWAGEN.edges as never,
      waterNodes: [],
      waterEdges: [],
    });
    requestConfirm.mockResolvedValueOnce(false);
    try {
      window.history.pushState({}, '', `/planer/#${hash}`);
      render(<Probe />);

      await waitFor(() => expect(requestConfirm).toHaveBeenCalledTimes(1));
      expect(importProject).not.toHaveBeenCalled();
      expect(window.location.hash).toBe('');
    } finally {
      requestConfirm.mockResolvedValue(false);
    }
  });

  it('öffnet keinen nativen Browser-Dialog mehr, bevor ein Plan ersetzt wird', async () => {
    const nativeConfirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    requestConfirm.mockResolvedValueOnce(false);
    // ein bearbeitetes Starter-Setup zählt als eigener Plan — nur dann fragt der Einstieg
    plannerState.nodes = TEMPLATE_KASTENWAGEN.nodes.map((node) =>
      node.id === 'battery-1' ? { ...node, data: { ...node.data, capacity: 300 } } : node
    );
    plannerState.edges = [...TEMPLATE_KASTENWAGEN.edges];

    window.history.pushState({}, '', '/planer/?template=autark');
    render(<Probe />);

    await waitFor(() => expect(requestConfirm).toHaveBeenCalledTimes(1));
    expect(nativeConfirm).not.toHaveBeenCalled();
    expect(applyTemplate).not.toHaveBeenCalled();
    nativeConfirm.mockRestore();
  });

  it('wendet die Vorlage an, wenn die In-App-Rückfrage bestätigt wird', async () => {
    requestConfirm.mockResolvedValueOnce(true);
    plannerState.nodes = TEMPLATE_KASTENWAGEN.nodes.map((node) =>
      node.id === 'battery-1' ? { ...node, data: { ...node.data, capacity: 300 } } : node
    );
    plannerState.edges = [...TEMPLATE_KASTENWAGEN.edges];

    window.history.pushState({}, '', '/planer/?template=autark');
    render(<Probe />);

    await waitFor(() => expect(applyTemplate).toHaveBeenCalled());
  });

  it('fragt auch dann um Bestätigung, wenn beim Starter-Plan mindestens die Hälfte der Bauteile manuell verschoben wurde (kein stilles Überschreiben)', async () => {
    const half = Math.ceil(TEMPLATE_KASTENWAGEN.nodes.length / 2);
    plannerState.nodes = TEMPLATE_KASTENWAGEN.nodes.map((node, index) =>
      index < half ? { ...node, position: { x: node.position.x + 140, y: node.position.y + 60 } } : node
    );
    plannerState.edges = [...TEMPLATE_KASTENWAGEN.edges];

    requestConfirm.mockResolvedValueOnce(false);
    window.history.pushState({}, '', '/planer/?template=autark');
    render(<Probe />);

    await waitFor(() => expect(requestConfirm).toHaveBeenCalledTimes(1));
    expect(applyTemplate).not.toHaveBeenCalled();
  });

  it('N7: erhält utm_*-Parameter beim Bereinigen von ?template= und #plan=', () => {
    expect(
      buildCleanEntryUrl({
        pathname: '/planer/',
        search: '?utm_source=forum&template=autark&utm_medium=social',
        hash: '#plan=z.abc',
      })
    ).toBe('/planer/?utm_source=forum&utm_medium=social');
  });

  it('N7: bereinigt eine unbekannte ?template=-ID sichtbar statt sie still in der URL zu lassen', async () => {
    window.history.pushState({}, '', '/planer/?template=gibtsnicht&utm_source=newsletter');
    render(<Probe />);

    expect(await screen.findByText(/Unbekannte Vorlage „gibtsnicht“/)).toBeInTheDocument();
    expect(applyTemplate).toHaveBeenCalledWith('kastenwagen');
    expect(window.location.search).toBe('?utm_source=newsletter');
  });
});
