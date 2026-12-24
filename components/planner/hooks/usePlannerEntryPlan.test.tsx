import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PLANNER_STORAGE_KEY } from '../../../lib/storageKeys';
import { performAutoWiring } from '../../../lib/autoWire';
import { getNodeLayoutSize } from '../utils/layout';
import { applyAdvancedLayout } from '../../../lib/planner/routingV2Adapter';
import { stampStarterAutoLayoutAnchor, TEMPLATE_KASTENWAGEN, TEMPLATE_MINIMALIST } from '../templates';
import { encodeSharePlan } from '../../../store/sharePlan';
import { buildCleanEntryUrl, usePlannerEntryPlan } from './usePlannerEntryPlan';

const { primeStarterPlanFingerprintSpy } = vi.hoisted(() => ({
  primeStarterPlanFingerprintSpy: vi.fn<() => Promise<void>>(),
}));

const applyTemplate = vi.fn();
const importProject = vi.fn(() => true);
const setHasOnboarded = vi.fn();
const requestConfirm = vi.fn((_message: string): Promise<boolean> => Promise.resolve(false));

vi.mock('../../ui/ConfirmDialog', () => ({
  requestConfirm: (message: string) => requestConfirm(message),
}));

/**
 * Steuerbares Tor für `primeStarterPlanFingerprint()`.
 *
 * Der Hook ruft `primeStarterPlanFingerprint()` nur noch verzögert auf, wenn
 * ein älterer, unverankerter Starter-Plan ersetzt werden soll. Ein Test kann
 * den Aufruf über `primeGate.hold()` anhalten und damit den abgebrochenen
 * beziehungsweise verzögerten Lauf erzwingen (Strict-Mode-Replay, Unmount
 * mitten im `await`). Die übrigen Exporte von `../templates` bleiben echt.
 */
const primeGate = vi.hoisted(() => {
  let release: (() => void) | null = null;
  let held = false;
  return {
    hold() {
      held = true;
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    },
    release() {
      held = false;
      release?.();
      release = null;
    },
    get isHeld() {
      return held;
    },
    reset() {
      held = false;
      release?.();
      release = null;
    },
  };
});

vi.mock('../templates', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../templates')>();
  primeStarterPlanFingerprintSpy.mockImplementation(async () => {
    if (primeGate.isHeld) {
      await primeGate.hold();
    }
    return actual.primeStarterPlanFingerprint();
  });
  return {
    ...actual,
    primeStarterPlanFingerprint: () => primeStarterPlanFingerprintSpy(),
  };
});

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

/** Führt den Hook unter Reacts Strict Mode aus (Replay von Effekt + Cleanup). */
function renderStrict() {
  return render(
    <React.StrictMode>
      <Probe />
    </React.StrictMode>
  );
}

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

/** Zurücksetzen zwischen ALLEN Tests beider Suiten — sie teilen sich Mocks. */
beforeEach(() => {
  vi.clearAllMocks();
  importProject.mockReturnValue(true);
  plannerState.nodes = [];
  plannerState.edges = [];
  plannerState.waterNodes = [];
  plannerState.waterEdges = [];
  window.localStorage.clear();
  window.history.pushState({}, '', '/planer/');
  primeGate.reset();
  requestConfirm.mockResolvedValue(false);
});

describe('usePlannerEntryPlan — Einstieg in den Planer', () => {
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

  it('ruft primeStarterPlanFingerprint beim Laden eines gespeicherten oder geteilten Plans nicht auf', async () => {
    // 1) Gespeicherter Plan in localStorage
    window.localStorage.setItem(PLANNER_STORAGE_KEY, '{"state":{"nodes":[]},"version":1}');
    const { unmount } = render(<Probe />);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(primeStarterPlanFingerprintSpy).not.toHaveBeenCalled();
    unmount();

    // 2) Geteilter Plan auf leerer Fläche
    window.localStorage.clear();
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
    expect(primeStarterPlanFingerprintSpy).not.toHaveBeenCalled();
  });

  it('erkennt einen verankerten unveränderten Starter synchron ohne primeStarterPlanFingerprint', async () => {
    const wired = performAutoWiring(TEMPLATE_KASTENWAGEN.nodes, TEMPLATE_KASTENWAGEN.edges)!;
    const anchoredNodes = stampStarterAutoLayoutAnchor(
      wired.nodes.map((node, index) => ({
        ...node,
        position: { x: 100 + index * 40, y: 120 + (index % 3) * 80 },
      }))
    );
    plannerState.nodes = anchoredNodes;
    plannerState.edges = wired.edges;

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
    expect(requestConfirm).not.toHaveBeenCalled();
    expect(primeStarterPlanFingerprintSpy).not.toHaveBeenCalled();
  });

  it('lädt primeStarterPlanFingerprint nur verzögert für einen älteren, unverankerten Starter-Plan', async () => {
    const wired = performAutoWiring(TEMPLATE_KASTENWAGEN.nodes, TEMPLATE_KASTENWAGEN.edges)!;
    const sized = wired.nodes.map((node) => {
      const size = getNodeLayoutSize(node);
      return { ...node, measured: { width: size.width, height: size.height } };
    });
    const layout = await applyAdvancedLayout(sized, wired.edges, 'LR');
    // Unverankerter Legacy-Starter: ELK-Positionen ohne starterAutoLayoutX/Y-Anker
    plannerState.nodes = layout.nodes;
    plannerState.edges = layout.edges;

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
    expect(primeStarterPlanFingerprintSpy).toHaveBeenCalledTimes(1);
    expect(requestConfirm).not.toHaveBeenCalled();
  }, 20_000);
});

/**
 * React Strict Mode — der Fall, der den Anker dauerhaft auf `false` hätte
 * stehen lassen.
 *
 * Next.js schaltet Strict Mode im App Router standardmäßig ein
 * (`next.config.mjs` setzt `reactStrictMode` nicht; `define-env.js` macht
 * daraus `__NEXT_STRICT_MODE_APP = true`). Strict Mode montiert jede
 * Komponente zweimal: Effekt → Cleanup → Effekt. Die alte Sperre setzte
 * `handled.current = true` beim Betreten des ersten Effekts; der Replay stieg
 * deshalb sofort aus, und der erste Lauf verwarf sein Ergebnis wegen
 * `alive === false`. Niemand rief `concludeEntry()` — `entryPending` blieb für
 * immer `true`. Vor der Korrektur schlugen die ersten beiden Tests hier fehl
 * (gemessen: `data-plan-settled` blieb `false`).
 *
 * Geprüft wird ausschließlich beobachtbares Verhalten: was am Ende auf der
 * Fläche liegt (Store-Aufrufe) und was der Hook meldet (`entryPending`).
 */
describe('usePlannerEntryPlan — React Strict Mode', () => {
  it('Erstbesuch: Beispiel wird geladen und der Einstieg schließt ab', async () => {
    renderStrict();

    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    expect(applyTemplate).toHaveBeenCalledWith('kastenwagen');
    expect(await screen.findByText(/Beispiel geladen/)).toBeInTheDocument();
  });

  it('Erstbesuch: der Strict-Mode-Replay lädt das Beispiel nur EINMAL', async () => {
    renderStrict();

    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    expect(applyTemplate).toHaveBeenCalledTimes(1);
  });

  it('gespeicherter eigener Plan: kein Starter darüber, Einstieg schließt ab', async () => {
    window.localStorage.setItem(PLANNER_STORAGE_KEY, '{"state":{"nodes":[]},"version":1}');
    renderStrict();

    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    expect(applyTemplate).not.toHaveBeenCalled();
    expect(importProject).not.toHaveBeenCalled();
  });

  it('angeforderte Vorlage: wird geladen, Einstieg schließt ab', async () => {
    window.history.pushState({}, '', '/planer/?template=autark');
    renderStrict();

    await waitFor(() => expect(applyTemplate).toHaveBeenCalledWith('autark'));
    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    expect(applyTemplate).toHaveBeenCalledTimes(1);
  });

  it('geteilter Plan: wird EINMAL importiert, Einstieg schließt ab', async () => {
    const hash = await encodeSharePlan({
      viewMode: 'electric',
      season: 'summer',
      nodes: TEMPLATE_MINIMALIST.nodes as never,
      edges: TEMPLATE_MINIMALIST.edges as never,
      waterNodes: [],
      waterEdges: [],
    });
    window.history.pushState({}, '', `/planer/#${hash}`);
    renderStrict();

    await waitFor(() => expect(importProject).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    expect(applyTemplate).not.toHaveBeenCalled();
    expect(await screen.findByText(/Geteilter Plan geladen/)).toBeInTheDocument();
  });

  it('abgelehnte Überschreibung: Plan bleibt, Einstieg schließt trotzdem ab', async () => {
    plannerState.nodes = TEMPLATE_KASTENWAGEN.nodes.map((node) =>
      node.id === 'battery-1' ? { ...node, data: { ...node.data, capacity: 300 } } : node
    );
    plannerState.edges = [...TEMPLATE_KASTENWAGEN.edges];
    requestConfirm.mockResolvedValue(false);
    window.history.pushState({}, '', '/planer/?template=autark');
    renderStrict();

    await waitFor(() => expect(requestConfirm).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    // Der eigene Plan bleibt unangetastet — keine stille Überschreibung.
    expect(applyTemplate).not.toHaveBeenCalled();
    // Und die Rückfrage wird durch den Replay nicht doppelt gestellt.
    expect(requestConfirm).toHaveBeenCalledTimes(1);
  });

  it('abgebrochener Lauf: der nächste gültige Effect entscheidet den Einstieg', async () => {
    // Unverankerter Legacy-Starter + ?template=: der Einstieg wartet auf
    // `primeStarterPlanFingerprint()` und bleibt im `await` hängen. Erst nach
    // dem Cleanup darf er zurückkehren.
    const wired = performAutoWiring(TEMPLATE_KASTENWAGEN.nodes, TEMPLATE_KASTENWAGEN.edges)!;
    plannerState.nodes = wired.nodes.map((node, index) =>
      index === 0 ? { ...node, position: { x: node.position.x + 100, y: node.position.y } } : node
    );
    plannerState.edges = wired.edges;
    requestConfirm.mockResolvedValue(true);
    window.history.pushState({}, '', '/planer/?template=autark');
    void primeGate.hold();
    const { unmount } = render(<Probe />);

    // Solange der Lauf hängt, ist der Einstieg offen und nichts geladen.
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.getByTestId('entry-pending')).toHaveTextContent('true');
    expect(applyTemplate).not.toHaveBeenCalled();

    // Cleanup mitten im `await`, dann ein frischer Lauf wie bei Strict Mode.
    unmount();
    primeGate.release();
    render(<Probe />);

    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    expect(applyTemplate).toHaveBeenCalledWith('autark');
    expect(applyTemplate).toHaveBeenCalledTimes(1);
  }, 20_000);

  it('verzögerter Lauf: kein dauerhaftes Pending, am Ende genau ein Laden', async () => {
    const wired = performAutoWiring(TEMPLATE_KASTENWAGEN.nodes, TEMPLATE_KASTENWAGEN.edges)!;
    plannerState.nodes = wired.nodes.map((node, index) =>
      index === 0 ? { ...node, position: { x: node.position.x + 100, y: node.position.y } } : node
    );
    plannerState.edges = wired.edges;
    requestConfirm.mockResolvedValue(true);
    window.history.pushState({}, '', '/planer/?template=autark');
    void primeGate.hold();
    renderStrict();

    // Erst wenn der Einstieg wirklich warten muss, ist er offen …
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.getByTestId('entry-pending')).toHaveTextContent('true');

    primeGate.release();
    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    expect(applyTemplate).toHaveBeenCalledTimes(1);
    expect(applyTemplate).toHaveBeenCalledWith('autark');
  }, 20_000);
});
