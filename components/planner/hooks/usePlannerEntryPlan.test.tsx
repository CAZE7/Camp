import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  LEGACY_PLANNER_STORAGE_KEY,
  PLANNER_STORAGE_KEY,
  PROJECT_LIBRARY_MANIFEST_KEY,
} from '../../../lib/storageKeys';
import { writeSavedVehicleTemplateId } from '../../../lib/onboardingPlan';
import { performAutoWiring } from '../../../lib/autoWire';
import { getNodeLayoutSize } from '../utils/layout';
import { applyAdvancedLayout } from '../../../lib/planner/routingV2Adapter';
import { stampStarterAutoLayoutAnchor, TEMPLATE_KASTENWAGEN, TEMPLATE_MINIMALIST } from '../templates';
import { encodeSharePlan } from '../../../store/sharePlan';
import { buildCleanEntryUrl, usePlannerEntryPlan } from './usePlannerEntryPlan';

const { primeStarterPlanFingerprintSpy, requestAutoFitSpy } = vi.hoisted(() => ({
  primeStarterPlanFingerprintSpy: vi.fn<() => Promise<void>>(),
  requestAutoFitSpy: vi.fn(),
}));

vi.mock('../../../lib/planner/viewportIntent', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/planner/viewportIntent')>();
  return {
    ...actual,
    requestAutoFit: (...args: Parameters<typeof actual.requestAutoFit>) => {
      requestAutoFitSpy(...args);
      actual.requestAutoFit(...args);
    },
  };
});

vi.mock('../templates', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../templates')>();
  primeStarterPlanFingerprintSpy.mockImplementation(() => actual.primeStarterPlanFingerprint());
  return {
    ...actual,
    primeStarterPlanFingerprint: () => primeStarterPlanFingerprintSpy(),
  };
});

const applyTemplate = vi.fn(() => true);
const importProject = vi.fn(() => true);
const enterReadOnlyShare = vi.fn();
const setHasOnboarded = vi.fn();
const requestConfirm = vi.fn((_message: string): Promise<boolean> => Promise.resolve(false));

vi.mock('../../ui/ConfirmDialog', () => ({
  requestConfirm: (message: string) => requestConfirm(message),
}));

/**
 * Steuerbares Tor für `decodeSharePlan()`.
 *
 * Seit der Starter-Fingerprint nicht mehr beim Einstieg gebaut wird, ist das
 * Dekodieren des Teilen-Links die Wartestelle vor der Entscheidung. Ein Test
 * hält es über `decodeGate.hold()` an und erzwingt damit den abgebrochenen
 * beziehungsweise verzögerten Lauf (Strict-Mode-Replay, Unmount mitten im
 * `await`). Dekodiert wird danach echt.
 */
const decodeGate = vi.hoisted(() => {
  let open: Promise<void> = Promise.resolve();
  let release: () => void = () => undefined;
  return {
    hold() {
      open = new Promise<void>((resolve) => {
        release = resolve;
      });
    },
    release() {
      release();
      open = Promise.resolve();
    },
    wait: () => open,
  };
});

vi.mock('../../../store/sharePlan', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../store/sharePlan')>();
  return {
    ...actual,
    decodeSharePlan: async (hash: string) => {
      await decodeGate.wait();
      return actual.decodeSharePlan(hash);
    },
  };
});

const plannerState = {
  nodes: [] as unknown[],
  edges: [] as unknown[],
  waterNodes: [] as unknown[],
  waterEdges: [] as unknown[],
  viewMode: 'electric',
  season: 'summer',
  readOnlyShare: false,
  applyTemplate,
  importProject,
  enterReadOnlyShare,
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
      {notice ? (
        <p data-testid="entry-notice" data-notice-type={notice.type}>
          {notice.message}
        </p>
      ) : null}
      <span data-testid="entry-pending">{entryPending ? 'true' : 'false'}</span>
    </>
  );
}

/** Zurücksetzen zwischen ALLEN Tests beider Suiten — sie teilen sich Mocks. */
beforeEach(() => {
  vi.clearAllMocks();
  applyTemplate.mockReturnValue(true);
  importProject.mockReturnValue(true);
  plannerState.nodes = [];
  plannerState.edges = [];
  plannerState.waterNodes = [];
  plannerState.waterEdges = [];
  plannerState.readOnlyShare = false;
  window.localStorage.clear();
  window.history.pushState({}, '', '/planer/');
  decodeGate.release();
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

  it('lädt das Beispiel-Setup auch dann, wenn im Speicher nur ein Fahrzeug-Stub aus den Rechnern liegt', async () => {
    writeSavedVehicleTemplateId('ducato-l2h2');
    render(<Probe />);

    await waitFor(() => expect(applyTemplate).toHaveBeenCalledWith('kastenwagen'));
    expect(requestAutoFitSpy).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Beispiel geladen/)).toBeInTheDocument();
  });

  it('lässt einen bewusst geleerten Plan (nodes/waterNodes-Arrays) unangetastet', async () => {
    window.localStorage.setItem(
      PLANNER_STORAGE_KEY,
      JSON.stringify({ state: { nodes: [], waterNodes: [] }, version: 2 })
    );
    render(<Probe />);

    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    expect(applyTemplate).not.toHaveBeenCalled();
    expect(importProject).not.toHaveBeenCalled();
  });

  it('wertet einen gespeicherten Wasser-Plan (waterNodes-Array), unlesbares JSON oder eine Projektbibliothek als bestehenden Plan', async () => {
    for (const seed of [
      () =>
        window.localStorage.setItem(
          PLANNER_STORAGE_KEY,
          JSON.stringify({ state: { waterNodes: [] }, version: 2 })
        ),
      () => window.localStorage.setItem(PLANNER_STORAGE_KEY, '{kaputtes-json'),
      () =>
        window.localStorage.setItem(
          LEGACY_PLANNER_STORAGE_KEY,
          JSON.stringify({ state: { nodes: [] }, version: 1 })
        ),
      () => window.localStorage.setItem(PROJECT_LIBRARY_MANIFEST_KEY, '{"entries":[]}'),
    ]) {
      vi.clearAllMocks();
      window.localStorage.clear();
      seed();
      const { unmount } = render(<Probe />);
      await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
      expect(applyTemplate).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('lädt beim Erstbesuch das Beispiel-Setup als Fallback, wenn ein Teilen-Link beschädigt ist', async () => {
    window.history.pushState({}, '', '/planer/#plan=z.kaputt');
    render(<Probe />);

    await waitFor(() => expect(applyTemplate).toHaveBeenCalledWith('kastenwagen'));
    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    const notice = screen.getByTestId('entry-notice');
    expect(notice).toHaveAttribute('data-notice-type', 'error');
    expect(notice).toHaveTextContent(/konnte nicht geladen werden/);
    expect(notice).toHaveTextContent(/Stattdessen wurde das Standard-Beispiel geladen/);
    expect(importProject).not.toHaveBeenCalled();
    expect(requestAutoFitSpy).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toBe('');
  });

  it('lädt bei beschädigtem Teilen-Link und Fahrzeug-Stub ebenfalls das Beispiel-Setup', async () => {
    writeSavedVehicleTemplateId('ducato-l2h2');
    window.history.pushState({}, '', '/planer/#plan=z.kaputt');
    render(<Probe />);

    await waitFor(() => expect(applyTemplate).toHaveBeenCalledWith('kastenwagen'));
    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    const notice = screen.getByTestId('entry-notice');
    expect(notice).toHaveAttribute('data-notice-type', 'error');
    expect(notice).toHaveTextContent(/Stattdessen wurde das Standard-Beispiel geladen/);
    expect(requestAutoFitSpy).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toBe('');
  });

  it('meldet einen beschädigten Teilen-Link bei bestehendem Plan sichtbar und lässt den Plan unverändert', async () => {
    window.localStorage.setItem(
      PLANNER_STORAGE_KEY,
      JSON.stringify({ state: { nodes: [], waterNodes: [] }, version: 2 })
    );
    window.history.pushState({}, '', '/planer/#plan=z.kaputt');
    render(<Probe />);

    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    const notice = screen.getByTestId('entry-notice');
    expect(notice).toHaveAttribute('data-notice-type', 'error');
    expect(notice).toHaveTextContent(/konnte nicht geladen werden/);
    expect(notice).toHaveTextContent(/Dein aktueller Plan bleibt unverändert/);
    expect(importProject).not.toHaveBeenCalled();
    expect(applyTemplate).not.toHaveBeenCalled();
    expect(requestAutoFitSpy).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('');
  });

  it('überschreibt die Fehlermeldung nicht, wenn der Starter-Fallback bei beschädigtem Teilen-Link blockiert ist', async () => {
    applyTemplate.mockReturnValue(false);
    window.history.pushState({}, '', '/planer/#plan=z.kaputt');
    render(<Probe />);

    await waitFor(() => expect(applyTemplate).toHaveBeenCalledWith('kastenwagen'));
    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    const notice = screen.getByTestId('entry-notice');
    expect(notice).toHaveAttribute('data-notice-type', 'error');
    expect(notice).toHaveTextContent(/Die Vorlage wurde nicht geladen/);
    expect(requestAutoFitSpy).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('');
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

  it('behält die Fehlermeldung bei, wenn ?template=<id> durch fixierte Leitungen blockiert wird', async () => {
    applyTemplate.mockReturnValue(false);
    requestConfirm.mockResolvedValueOnce(true);
    plannerState.nodes = TEMPLATE_KASTENWAGEN.nodes.map((node) =>
      node.id === 'battery-1' ? { ...node, data: { ...node.data, capacity: 300 } } : node
    );
    plannerState.edges = [...TEMPLATE_KASTENWAGEN.edges];

    window.history.pushState({}, '', '/planer/?template=autark');
    render(<Probe />);

    await waitFor(() => expect(applyTemplate).toHaveBeenCalledWith('autark'));
    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    const notice = screen.getByTestId('entry-notice');
    expect(notice).toHaveAttribute('data-notice-type', 'error');
    expect(notice).toHaveTextContent(/Die Vorlage wurde nicht geladen/);
    expect(notice).not.toHaveTextContent(/geladen und automatisch verbunden/);
    expect(setHasOnboarded).not.toHaveBeenCalled();
    expect(requestAutoFitSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe('');
  });

  it('überschreibt die Fehlermeldung nicht mit einem Info-Banner, wenn der Fallback bei unbekannter Vorlage fehlschlägt', async () => {
    applyTemplate.mockReturnValue(false);
    window.history.pushState({}, '', '/planer/?template=gibtsnicht&utm_source=newsletter');
    render(<Probe />);

    await waitFor(() => expect(applyTemplate).toHaveBeenCalledWith('kastenwagen'));
    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    const notice = screen.getByTestId('entry-notice');
    expect(notice).toHaveAttribute('data-notice-type', 'error');
    expect(notice).toHaveTextContent(/Die Vorlage wurde nicht geladen/);
    expect(notice).not.toHaveTextContent(/Unbekannte Vorlage/);
    expect(requestAutoFitSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe('?utm_source=newsletter');
  });

  it('überschreibt die Fehlermeldung nicht mit dem Starter-Info-Banner, wenn das Beispiel beim Erstbesuch fehlschlägt', async () => {
    applyTemplate.mockReturnValue(false);
    render(<Probe />);

    await waitFor(() => expect(applyTemplate).toHaveBeenCalledWith('kastenwagen'));
    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    const notice = screen.getByTestId('entry-notice');
    expect(notice).toHaveAttribute('data-notice-type', 'error');
    expect(notice).toHaveTextContent(/Die Vorlage wurde nicht geladen/);
    expect(notice).not.toHaveTextContent(/Beispiel geladen/);
    expect(requestAutoFitSpy).not.toHaveBeenCalled();
  });

  it.each([
    { label: '?template=<id>', url: '/planer/?template=autark', expectedSearch: '' },
    { label: 'unbekannte Vorlage', url: '/planer/?template=gibtsnicht', expectedSearch: '' },
    { label: 'Erstbesuch-Starter', url: '/planer/', expectedSearch: '' },
  ])(
    'gibt im readOnlyShare-Modus kein Erfolgs- oder Info-Banner aus ($label)',
    async ({ url, expectedSearch }) => {
      plannerState.readOnlyShare = true;
      window.history.pushState({}, '', url);
      render(<Probe />);

      await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
      expect(applyTemplate).not.toHaveBeenCalled();
      expect(screen.queryByTestId('entry-notice')).not.toBeInTheDocument();
      expect(setHasOnboarded).not.toHaveBeenCalled();
      expect(requestAutoFitSpy).not.toHaveBeenCalled();
      expect(window.location.search).toBe(expectedSearch);
    }
  );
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

  /** Teilen-Link in der Adresse, dessen Dekodierung am Tor hängen bleibt. */
  async function openHeldShareLink() {
    const hash = await encodeSharePlan({
      viewMode: 'electric',
      season: 'summer',
      nodes: TEMPLATE_MINIMALIST.nodes as never,
      edges: TEMPLATE_MINIMALIST.edges as never,
      waterNodes: [],
      waterEdges: [],
    });
    window.history.pushState({}, '', `/planer/#${hash}`);
    decodeGate.hold();
  }

  it('abgebrochener Lauf: der nächste gültige Effect entscheidet den Einstieg', async () => {
    // Der erste Lauf bleibt im `await` hängen; erst nach dem Cleanup darf er
    // zurückkehren. Genau dieser Ablauf ließ den Anker vorher für immer offen.
    await openHeldShareLink();
    const { unmount } = render(<Probe />);

    // Solange der Lauf hängt, ist der Einstieg offen und nichts geladen.
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.getByTestId('entry-pending')).toHaveTextContent('true');
    expect(importProject).not.toHaveBeenCalled();

    // Cleanup mitten im `await`, dann ein frischer Lauf wie bei Strict Mode.
    unmount();
    decodeGate.release();
    render(<Probe />);

    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    expect(importProject).toHaveBeenCalledTimes(1);
    expect(applyTemplate).not.toHaveBeenCalled();
  });

  it('verzögerter Lauf: kein dauerhaftes Pending, am Ende genau ein Laden', async () => {
    await openHeldShareLink();
    renderStrict();

    // Erst wenn der Einstieg wirklich warten muss, ist er offen …
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.getByTestId('entry-pending')).toHaveTextContent('true');

    decodeGate.release();
    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));
    expect(importProject).toHaveBeenCalledTimes(1);
    expect(applyTemplate).not.toHaveBeenCalled();
  });

  it('abgebrochener Lauf mit kaputtem Link meldet nichts und lässt die Adresse stehen', async () => {
    window.history.pushState({}, '', '/planer/#plan=kaputt');
    decodeGate.hold();
    const { unmount } = render(<Probe />);
    await new Promise((resolve) => setTimeout(resolve, 10));
    unmount();
    decodeGate.release();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(window.location.hash).toBe('#plan=kaputt');
  });

  it('view=ro öffnet geteilten Plan direkt schreibgeschützt ohne Rückfrage und ohne importProject', async () => {
    enterReadOnlyShare.mockClear();
    importProject.mockClear();
    requestConfirm.mockClear();
    plannerState.nodes = [
      { id: 'own-bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Eigene' } },
    ];
    plannerState.edges = [
      { id: 'own-locked', source: 'own-bat', target: 'own-bat', data: { intent: 'locked' } },
    ];

    const hash = await encodeSharePlan(
      {
        viewMode: 'electric',
        season: 'summer',
        nodes: TEMPLATE_MINIMALIST.nodes as never,
        edges: TEMPLATE_MINIMALIST.edges as never,
        waterNodes: [],
        waterEdges: [],
      },
      { readOnly: true }
    );
    window.history.pushState({}, '', `/planer/#${hash}`);

    render(<Probe />);
    await waitFor(() => expect(screen.getByTestId('entry-pending')).toHaveTextContent('false'));

    expect(requestConfirm).not.toHaveBeenCalled();
    expect(importProject).not.toHaveBeenCalled();
    expect(enterReadOnlyShare).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toContain('view=ro');
  });

  it('buildCleanEntryUrl entfernt plan= und view=ro, behält fremde Parameter', () => {
    expect(
      buildCleanEntryUrl({
        pathname: '/planer/',
        search: '?utm_source=forum&template=kastenwagen',
        hash: '#plan=z.abc&view=ro&section=top',
      })
    ).toBe('/planer/?utm_source=forum#section=top');
  });
});
