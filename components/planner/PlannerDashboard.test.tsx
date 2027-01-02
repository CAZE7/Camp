import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PlannerDashboard, warningDedupeKey } from './PlannerDashboard';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { toPng } from 'html-to-image';
import { track } from '@/components/analytics/Analytics';
import { TEMPLATE_KASTENWAGEN } from './templates';

// --- Mocks ---

vi.mock('@/components/analytics/Analytics', () => ({ track: vi.fn() }));

// Mock html-to-image (lazy-imported by the dashboard)
vi.mock('html-to-image', () => ({
  toPng: vi.fn().mockResolvedValue('data:image/png;base64,mocked'),
}));

// Nachtest N2: Die Schrittleiste ist ausgeblendet, solange die Einführung
// offen ist. Diese Suite testet den Zustand NACH der Einführung.
const mockHasOnboarded = true;
vi.mock('../../lib/store', () => ({
  useAppStore: vi.fn((selector: (state: { hasOnboarded: boolean }) => unknown) =>
    selector({ hasOnboarded: mockHasOnboarded })
  ),
}));

// Mock Planner Store
const mockSetViewMode = vi.fn();
const mockSetSeason = vi.fn();
const mockAutoWireSystem = vi.fn();
const mockOnLayout = vi.fn();
const mockOnLayoutV2 = vi.fn().mockResolvedValue({ applied: true, engine: 'elk' });
const mockUndo = vi.fn();
const mockRedo = vi.fn();
const mockClearPlan = vi.fn();
const mockFocusElement = vi.fn();
const mockSetPlanView = vi.fn();
const mockSetKabelplanOpen = vi.fn();
const mockToggleKabelplan = vi.fn();
const mockEdges: Array<{ id: string; source: string; target: string; data: Record<string, unknown> }> = [];
let mockWaterWarning: string | null = null;
const mockLockedMutationErrors: Array<{
  code: 'ROUTING_LOCKED_MUTATION';
  severity: 'warning';
  category: 'routing';
  nodeIds: readonly string[];
  edgeIds: readonly string[];
  message: string;
  suggestedFix: string;
}> = [];

const planState = () => ({
  viewMode: 'electric',
  planView: 'detail' as 'detail' | 'single-line' | 'circuits',
  lastCanvasView: 'detail' as 'detail' | 'single-line',
  isKabelplanOpen: false,
  focusMode: false,
  nodes: [] as Array<{ id: string; type?: string; data: Record<string, unknown> }>,
  waterNodes: [] as Array<{ id: string; type?: string; data: Record<string, unknown> }>,
  edges: [] as Array<{ id: string; selected?: boolean }>,
  focusElement: mockFocusElement,
  setPlanView: mockSetPlanView,
  setKabelplanOpen: mockSetKabelplanOpen,
  toggleKabelplan: mockToggleKabelplan,
  deleteSelected: vi.fn(),
});
const mockState = planState();

type GraphSnapshot = {
  nodes: Array<{
    id: string;
    type?: string;
    position?: { x: number; y: number };
    data?: unknown;
  }>;
  edges: Array<{
    id: string;
    source?: string;
    target?: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
    data?: unknown;
  }>;
};
type GraphListener = (state: GraphSnapshot, previousState: GraphSnapshot) => void;
let mockGraphListener: GraphListener | null = null;

vi.mock('../../store/usePlannerStore', () => ({
  // AUDIT T1: Der Mock-Zustand ist ein Test-Double eigener Form — der
  // Selektor bekommt `unknown`, damit Aufruf und Rückgabe nicht `any` sind.
  usePlannerStore: Object.assign(
    vi.fn((selector: (state: unknown) => unknown) => {
      const state = {
        viewMode: mockState.viewMode,
        setViewMode: mockSetViewMode,
        planView: mockState.planView,
        lastCanvasView: mockState.lastCanvasView,
        setPlanView: mockSetPlanView,
        season: 'summer',
        setSeason: mockSetSeason,
        autoWireSystem: mockAutoWireSystem,
        onLayout: mockOnLayout,
        onLayoutV2: mockOnLayoutV2,
        systemMessage: null,
        setSystemMessage: vi.fn(),
        focusElement: mockFocusElement,
        nodes: mockState.nodes,
        edges: mockEdges,
        waterNodes: mockState.waterNodes,
        waterEdges: [],
        waterWarning: mockWaterWarning,
        undo: mockUndo,
        redo: mockRedo,
        canUndo: true,
        canRedo: true,
        clearPlan: mockClearPlan,
        // Auto-Wire-Report + PlannerError-Mapper (Sync aus useLiveValidation → Store)
        autoWireReport: null,
        plannerErrors: [],
        lockedMutationErrors: mockLockedMutationErrors,
        setPlannerErrors: vi.fn(),
        addPlannerError: vi.fn(),
        clearPlannerErrors: vi.fn(),
        //chrome-leiste: Werkzeug-/Ansichtszustände
        focusMode: mockState.focusMode,
        setFocusMode: vi.fn(),
        isKabelplanOpen: mockState.isKabelplanOpen,
        setKabelplanOpen: mockSetKabelplanOpen,
        toggleKabelplan: mockToggleKabelplan,
        detailLevel: 'detail',
        setDetailLevel: vi.fn(),
        trunkMode: false,
        setTrunkMode: vi.fn(),
        backboneGrouping: true,
        setBackboneGrouping: vi.fn(),
        isSidebarOpen: true,
        setSidebarOpen: vi.fn(),
        toggleSidebar: vi.fn(),
        isInspectorOpen: true,
        setInspectorOpen: vi.fn(),
        toggleInspector: vi.fn(),
        deleteSelected: vi.fn(),
        // Overlay-Manager + Meldungsplatz (Spezifikation §16.1): Der Doppel-
        // Staat braucht die echten Setter, weil Menü und `⋯` jetzt über eine
        // gemeinsame Route laufen und Meldungen im Platz liegen.
        overlay: mockOverlay,
        openOverlay: (overlay: { id: string; key?: string }) => {
          mockOverlay = overlay as typeof mockOverlay;
          rerenderDashboard();
        },
        closeOverlay: () => {
          mockOverlay = null;
          rerenderDashboard();
        },
        plannerMessage: mockPlannerMessage,
        setPlannerMessage: (message: typeof mockPlannerMessage) => {
          mockPlannerMessage = message;
          rerenderDashboard();
        },
      };
      return selector(state);
    }),
    // Der Export-Pfad liest den Store direkt (`getState`); der Dashboard-Test
    // nutzt zusätzlich die Zustand-Subscription für Planner-Events.
    {
      getState: () => mockState,
      subscribe: (listener: GraphListener) => {
        mockGraphListener = listener;
        return () => {
          if (mockGraphListener === listener) mockGraphListener = null;
        };
      },
    }
  ),
}));

// Overlay-Route und Meldung sind echte Zustände: Menü und `⋯` teilen sich
// seit Spezifikation §16.1 eine Ebene, und Meldungen liegen im Meldungsplatz.
let mockOverlay: { id: string; key?: string } | null = null;
let mockPlannerMessage: { type: 'success' | 'error' | 'info'; message: string } | null = null;
let rerenderDashboard: () => void = () => {};

/**
 * Mountet das Dashboard und hält `rerenderDashboard` aktuell: Die Meldungs- und
 * Overlay-Zustände liegen (wie in der App) im Store-Double, nicht in der
 * Komponente — ein Klick muss deshalb neu rendern.
 */
const renderDashboard = () => {
  const view = render(<PlannerDashboard />);
  rerenderDashboard = () => view.rerender(<PlannerDashboard />);
  return view;
};

// Helper to open the overflow ("Mehr") menu where secondary actions live
const openMoreMenu = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Weitere Aktionen' }));
};

// Helper to open one of the menubar menus (Datei … Hilfe)
const openMenu = (id: 'datei' | 'bearbeiten' | 'ansicht' | 'werkzeuge' | 'planung' | 'hilfe') => {
  fireEvent.click(screen.getByTestId(`menubar-${id}`));
};

describe('PlannerDashboard - Core Interactions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGraphListener = null;
    mockState.nodes = [];
    mockState.waterNodes = [];
    mockState.viewMode = 'electric';
    mockWaterWarning = null;
    mockOverlay = null;
    mockPlannerMessage = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('tracks the first real graph edit, but not an empty or starter plan', async () => {
    render(<PlannerDashboard />);
    const listener = mockGraphListener;
    expect(listener).not.toBeNull();
    if (!listener) throw new Error('Planner store subscription was not registered.');

    const empty: GraphSnapshot = { nodes: [], edges: [] };
    act(() => listener(empty, empty));
    act(() => listener({ nodes: TEMPLATE_KASTENWAGEN.nodes, edges: TEMPLATE_KASTENWAGEN.edges }, empty));
    await Promise.resolve();
    expect(track).not.toHaveBeenCalled();

    const customPlan: GraphSnapshot = {
      nodes: [{ id: 'custom-battery', type: 'battery', position: { x: 0, y: 0 }, data: {} }],
      edges: [],
    };
    act(() => listener(customPlan, { nodes: TEMPLATE_KASTENWAGEN.nodes, edges: TEMPLATE_KASTENWAGEN.edges }));
    await waitFor(() => expect(track).toHaveBeenCalledWith('planner_start', { start_type: 'eigener_plan' }));
  });

  it('renders default UI elements correctly', () => {
    renderDashboard();

    // View toggles
    expect(screen.getByText('Elektrik')).toBeInTheDocument();
    expect(screen.getByText('Wasser')).toBeInTheDocument();
    // Nutzer-Entscheidung 2026-11-06: Die Schrittleiste ist entfallen. Der
    // Automatik-Knopf steht jetzt direkt in der Leiste — vorher war er per
    // `.cad-autowire-phone` auf Desktop unsichtbar und nur über die Leiste
    // erreichbar. Genau das ist der behobene Befund.
    expect(screen.queryByTestId('guided-rail')).not.toBeInTheDocument();
    expect(screen.getByTestId('action-autowire')).not.toHaveClass('cad-autowire-phone');
    expect(screen.getByTestId('action-autowire')).toHaveTextContent('Automatisch verbinden');

    // Expert actions remain reachable in the overflow menu.
    openMoreMenu();
    expect(screen.getByRole('menuitem', { name: /Automatisch verbinden/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^Stückliste/ })).toBeInTheDocument();
    expect(screen.getAllByText(/Prüfung/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Am Raster ausrichten/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Bild exportieren/)).toBeInTheDocument();
    openMenu('planung');
    expect(screen.getByRole('menuitemcheckbox', { name: 'Sommer' })).toBeInTheDocument();
    expect(screen.getByRole('menuitemcheckbox', { name: 'Winter' })).toBeInTheDocument();

    // Der Pro-Modus-Schalter wurde entfernt; Fachdetails sind immer sichtbar.
  });

  it('bietet Vorlage laden und Teilen schon im geführten Modus an', () => {
    renderDashboard();

    // Einstieg und Ausgang des Planers sind keine Experten-Aktionen: Sie
    // bleiben sichtbar, während die Schrittleiste den Rest führt.
    expect(screen.getByTestId('action-templates')).toBeInTheDocument();
    expect(screen.getByTestId('action-share')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('action-templates'));
    expect(screen.getByTestId('toolbar-template-minimalist')).toBeInTheDocument();
    expect(screen.getByTestId('toolbar-template-kastenwagen')).toBeInTheDocument();
    expect(screen.getByTestId('toolbar-template-autark')).toBeInTheDocument();
  });

  it('supports keyboard navigation and focus restoration in the overflow menu', () => {
    renderDashboard();
    const trigger = screen.getByRole('button', { name: 'Weitere Aktionen' });
    fireEvent.click(trigger);

    const menu = screen.getByRole('menu', { name: 'Weitere Aktionen' });
    const items = within(menu)
      .getAllByRole('menuitem')
      .filter((item) => !(item as HTMLButtonElement).disabled);
    const firstItem = items[0];
    const secondItem = items[1];
    const lastItem = items[items.length - 1];
    if (!firstItem || !secondItem || !lastItem)
      throw new Error('Overflow menu must have at least two actions.');
    expect(firstItem).toHaveFocus();

    fireEvent.keyDown(firstItem, { key: 'ArrowDown' });
    expect(secondItem).toHaveFocus();
    fireEvent.keyDown(secondItem, { key: 'End' });
    expect(lastItem).toHaveFocus();

    fireEvent.keyDown(lastItem, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Weitere Aktionen' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes the overflow menu when its trigger is clicked again', () => {
    renderDashboard();
    const trigger = screen.getByRole('button', { name: 'Weitere Aktionen' });
    fireEvent.click(trigger);
    expect(screen.getByRole('menu', { name: 'Weitere Aktionen' })).toBeInTheDocument();

    // Model the browser moving focus from a menu item to its trigger on pointer activation.
    fireEvent.mouseDown(trigger);
    trigger.focus();
    fireEvent.click(trigger);

    expect(screen.queryByRole('menu', { name: 'Weitere Aktionen' })).not.toBeInTheDocument();
  });

  it('supports keyboard navigation and focus restoration in menubar menus', () => {
    renderDashboard();
    const trigger = screen.getByTestId('menubar-planung');
    fireEvent.click(trigger);

    const menu = screen.getByRole('menu', { name: 'Menü' });
    const items = Array.from(
      menu.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled), [role="menuitemradio"]:not(:disabled)'
      )
    );
    const firstItem = items[0];
    const lastItem = items[items.length - 1];
    if (!firstItem || !lastItem) throw new Error('Menubar menu must have at least one action.');
    expect(firstItem).toHaveFocus();

    fireEvent.keyDown(firstItem, { key: 'ArrowUp' });
    expect(lastItem).toHaveFocus();
    fireEvent.keyDown(lastItem, { key: 'Escape' });

    expect(screen.queryByRole('menu', { name: 'Menü' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes a menubar dropdown when its trigger is clicked again', () => {
    renderDashboard();
    const trigger = screen.getByTestId('menubar-planung');
    fireEvent.click(trigger);
    expect(screen.getByRole('menu', { name: 'Menü' })).toBeInTheDocument();

    fireEvent.mouseDown(trigger);
    trigger.focus();
    fireEvent.click(trigger);

    expect(screen.queryByRole('menu', { name: 'Menü' })).not.toBeInTheDocument();
  });

  it('calls setViewMode when changing view mode', () => {
    renderDashboard();

    fireEvent.click(screen.getByText('Wasser'));
    expect(mockSetViewMode).toHaveBeenCalledWith('water');

    fireEvent.click(screen.getByText('Elektrik'));
    expect(mockSetViewMode).toHaveBeenCalledWith('electric');
  });

  it('hält den Planbereichswechsel im festen Statusbereich statt im scrollenden Aktionsbereich', () => {
    // UI-Audit 2026-10-24: Am Ende der scrollenden Aktionsgruppe verschwand
    // „Wasser“ bei 768 px hinter dem Speicherzustand.
    renderDashboard();

    const status = screen.getByTestId('planner-toolbar-status');
    const actions = screen.getByTestId('planner-toolbar').querySelector('.cad-toolbar__actions');
    expect(actions).not.toBeNull();
    expect(within(status).getByTestId('viewmode-water')).toBeInTheDocument();
    expect(actions!.contains(screen.getByTestId('viewmode-water'))).toBe(false);
  });

  it('schreibt in der Kopfzeile den Singular bei genau einem Bauteil und einer Leitung', () => {
    mockState.nodes = [{ id: 'battery-1', type: 'battery', data: {} }];
    mockEdges.push({ id: 'edge-1', source: 'battery-1', target: 'battery-1', data: {} });
    try {
      renderDashboard();
      expect(screen.getByText('1 Bauteil · 1 Leitung')).toBeInTheDocument();
    } finally {
      mockEdges.splice(0);
    }
  });

  it('calls setSeason when changing season', () => {
    renderDashboard();

    // Die Jahreszeit ist eine Planungsannahme und liegt im Menü „Planung“;
    // ein Menüpunkt schließt das Menü, deshalb wird es erneut geöffnet.
    openMenu('planung');
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Winter' }));
    expect(mockSetSeason).toHaveBeenCalledWith('winter');

    openMenu('planung');
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Sommer' }));
    expect(mockSetSeason).toHaveBeenCalledWith('summer');
  });
});

describe('PlannerDashboard - Action Buttons', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGraphListener = null;
    mockState.nodes = [];
    mockState.waterNodes = [];
    mockState.viewMode = 'electric';
    mockWaterWarning = null;
    mockOverlay = null;
    mockPlannerMessage = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('dispatches show-bom-modal when clicking Stückliste (BOM liest den Store selbst)', () => {
    renderDashboard();
    const dispatchEventSpy = vi.spyOn(window, 'dispatchEvent');

    openMoreMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /^Stückliste/ }));

    expect(dispatchEventSpy).toHaveBeenCalledTimes(1);
    const event = dispatchEventSpy.mock.calls[0]![0] as CustomEvent;
    expect(event.type).toBe('show-bom-modal');
  });

  it('hält den Prüfbericht im mobilen Werkzeugleisten-Statusbereich erreichbar', () => {
    mockState.nodes = [{ id: 'battery-1', type: 'battery', data: {} }];
    renderDashboard();

    const mobileAccess = screen.getByTestId('verification-seal-mobile-access');
    expect(mobileAccess.className).toContain('inline-flex');
    expect(mobileAccess.className).not.toContain('hidden');
    expect(within(mobileAccess).getByTestId('verification-seal-toggle')).toBeInTheDocument();
  });

  it('zählt elektrische Befunde nicht in der Wasseransicht', () => {
    mockState.viewMode = 'water';
    mockLockedMutationErrors.push({
      code: 'ROUTING_LOCKED_MUTATION',
      severity: 'warning',
      category: 'routing',
      nodeIds: [],
      edgeIds: ['electric-edge'],
      message: 'Elektrischer Befund gehört nicht in den Wasserbericht.',
      suggestedFix: 'Wechsle zur Elektrikansicht.',
    });

    renderDashboard();
    expect(screen.getByText('Keine Hinweise')).toBeInTheDocument();
    expect(screen.queryByText(/Elektrischer Befund/)).not.toBeInTheDocument();
    mockLockedMutationErrors.splice(0);
  });

  it('öffnet Fachwissen sowohl über das Hilfemenü als auch über die Werkzeugleiste', () => {
    const helpMenuRender = renderDashboard();
    const dispatchEventSpy = vi.spyOn(window, 'dispatchEvent');

    openMenu('hilfe');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hilfe & Fachwissen' }));
    expect(dispatchEventSpy.mock.calls.map(([event]) => (event as Event).type)).toContain(
      'planner-open-expert-panel'
    );

    helpMenuRender.unmount();
    renderDashboard();
    openMoreMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hilfe & Fachwissen' }));
    expect(dispatchEventSpy.mock.calls.map(([event]) => (event as Event).type)).toEqual([
      'planner-open-expert-panel',
      'planner-open-expert-panel',
    ]);
  });

  it('löst Auto-Wire über den Knopf in der Werkzeugleiste aus', () => {
    mockState.nodes = [{ id: 'battery-1', type: 'battery', data: {} }];
    renderDashboard();

    fireEvent.click(screen.getByTestId('action-autowire'));

    expect(mockAutoWireSystem).toHaveBeenCalledTimes(1);
    expect(mockAutoWireSystem).toHaveBeenCalledWith();
  });

  it('öffnet die Warn-Zentrale bei vorhandenen Hinweisen statt eines toten Events', () => {
    renderDashboard();
    const dispatchEventSpy = vi.spyOn(window, 'dispatchEvent');

    openMoreMenu();
    // Der Überlauf rendert denselben Datensatz wie das Werkzeuge-Menü; sichtbar
    // ist immer nur ein Menü. „Prüfung“ ist der kanonische Name (§16.2).
    fireEvent.click(
      within(screen.getByRole('menu', { name: 'Weitere Aktionen' })).getByTestId('action-check')
    );

    // Kein 'check-schematic'-Dispatch mehr (hatte nie einen Listener).
    const types = dispatchEventSpy.mock.calls.map((call) => (call[0] as CustomEvent).type);
    expect(types).not.toContain('check-schematic');
  });

  it('calls onLayout with no args when clicking Aufräumen', () => {
    mockState.nodes = [{ id: 'battery-1', type: 'battery', data: {} }];
    renderDashboard();

    // UX-Reset: „Aufräumen" ist keine Toolbar-Aktion mehr (drei Layout-Begriffe
    // nebeneinander) — erreichbar bleibt sie im ⋯-Menü.
    openMoreMenu();
    fireEvent.click(screen.getByText(/Am Raster ausrichten/));

    expect(mockOnLayout).toHaveBeenCalledTimes(1);
    expect(mockOnLayout).toHaveBeenCalledWith();
  });

  /**
   * AUDIT ROUTE-003 / ADR 0018: Der ELK-Pass muss ein erreichbarer
   * Produktivpfad sein — der Befund war „Modul fertig, UI tot". Dieser
   * Test verankert die Verdrahtung, damit er es bleibt.
   */
  it('calls onLayoutV2 when clicking Strukturieren (ELK) and reports the engine', async () => {
    mockState.nodes = [{ id: 'battery-1', type: 'battery', data: {} }];
    renderDashboard();

    openMoreMenu();
    fireEvent.click(screen.getByTestId('action-layout-v2-menu'));

    expect(mockOnLayoutV2).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByText(/Anordnung angepasst/)).toBeInTheDocument());
  });

  it('reports the Dagre fallback honestly instead of claiming ELK', async () => {
    mockState.nodes = [{ id: 'battery-1', type: 'battery', data: {} }];
    mockOnLayoutV2.mockResolvedValueOnce({ applied: true, engine: 'dagre' });
    renderDashboard();

    openMoreMenu();
    fireEvent.click(screen.getByTestId('action-layout-v2-menu'));

    await waitFor(() => expect(screen.getByText(/am Raster ausgerichtet/)).toBeInTheDocument());
  });

  it('dispatches planner-fit-view when clicking the Übersicht (fit view) action', () => {
    renderDashboard();
    const dispatchEventSpy = vi.spyOn(window, 'dispatchEvent');

    // Die Übersicht wanderte aus der Toolbar ins ⋯-Menü: Der Canvas trägt
    // dieselbe Aktion bereits als Zoom-Steuerung („Ganzen Plan einpassen").
    openMoreMenu();
    fireEvent.click(screen.getByText(/^Gesamtübersicht$/));

    const dispatched = dispatchEventSpy.mock.calls.map((c) => (c[0] as CustomEvent).type);
    expect(dispatched).toContain('planner-fit-view');
  });

  /**
   * UX-Reset 2026-09: Die Toolbar darf nicht drei Layout-Begriffe
   * gleichzeitig anbieten („Übersicht / Aufräumen / Strukturieren (ELK)“).
   * Sichtbar bleibt EIN „Plan ordnen“; die Einzelaktionen leben im ⋯-Menü.
   *
   * Nutzer-Rückmeldung 2026-10-26: Trotzdem standen drei Aktionen in der
   * Leiste, die den Plan von selbst verändern — „Vorschlag prüfen“, „Plan
   * automatisch ordnen“ und „Kabel optimieren“. Für den Nutzer waren das zwei
   * widersprüchliche Automatikknöpfe. Sichtbar ist jetzt genau eine
   * Automatikaktion; Ordnen und Kabel-Optimieren liegen in der Menügruppe
   * „Automatik“ (Menüleiste → Werkzeuge und ⋯).
   */
  it('bietet in der Leiste genau eine Automatikaktion an und ordnet den Plan über das Menü', async () => {
    mockState.nodes = [{ id: 'battery-1', type: 'battery', data: {} }];
    renderDashboard();

    // Nutzer-Rückmeldung 2026-10-26: „Vorschlag prüfen“, „Plan automatisch
    // ordnen“ und „Kabel optimieren“ standen gleichzeitig in der Leiste — für
    // den Nutzer zwei bis drei gleichrangige Automatiken. Sichtbar ist genau
    // eine; die nachgelagerten Schritte stehen in der Menügruppe „Automatik“.
    const toolbar = screen.getByTestId('planner-toolbar');
    expect(within(toolbar).getByTestId('action-autowire')).toBeInTheDocument();
    expect(
      within(toolbar).queryByRole('button', { name: /Plan automatisch ordnen/ })
    ).not.toBeInTheDocument();
    expect(within(toolbar).queryByRole('button', { name: 'Kabel optimieren' })).not.toBeInTheDocument();
    expect(screen.queryByText('Strukturieren (ELK)')).not.toBeInTheDocument();

    openMoreMenu();
    expect(screen.getByTestId('action-layout-v2-menu')).toHaveTextContent('Anordnung anpassen');
    expect(screen.getByTestId('action-optimize-routing')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('action-layout-v2-menu'));

    expect(mockOnLayoutV2).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByText(/Anordnung angepasst/)).toBeInTheDocument());
  });

  /**
   * Nutzer-Entscheidung 2026-11-06: „Der Automatisch-verbinden-Button ist weg
   * und ich brauche dieses Planen/Prüfen-Ding nicht."
   *
   * Ursache war `.cad-autowire-phone { display:none }`: Im geführten Modus war
   * der Knopf auf Desktop unsichtbar und die Schrittleiste der einzige Zugang.
   * Die Leiste ist entfallen — dieser Test hält den Ersatz fest, damit der
   * Befund nicht zurückkehrt: keine Leiste, dafür ein direkter Knopf.
   */
  it('zeigt keine Schrittleiste, sondern Auto-Verbinden direkt in der Leiste', () => {
    renderDashboard();

    expect(screen.queryByTestId('guided-rail')).not.toBeInTheDocument();
    expect(screen.queryByTestId('guided-primary-action')).not.toBeInTheDocument();
    expect(screen.queryByTestId('guided-expert-toggle')).not.toBeInTheDocument();

    const button = screen.getByTestId('action-autowire');
    expect(button).toBeInTheDocument();
    expect(button).not.toHaveClass('cad-autowire-phone');
    expect(button).toHaveTextContent('Automatisch verbinden');
  });

  it('sperrt Export, Auto-Wire, Layout und Kabeloptimierung auf leerem Plan konsistent in Toolbar, Menüleiste und Überlauf', () => {
    mockState.nodes = [];
    renderDashboard();

    expect(screen.getByTestId('action-export')).toBeDisabled();
    expect(screen.getByTestId('action-autowire')).toBeDisabled();

    openMenu('datei');
    expect(screen.getByTestId('action-export-image')).toBeDisabled();
    expect(screen.getByTestId('action-export-svg')).toBeDisabled();

    openMenu('werkzeuge');
    expect(screen.getByTestId('action-autowire-menu')).toBeDisabled();
    expect(screen.getByTestId('action-layout-v2-menu')).toBeDisabled();
    expect(screen.getByTestId('action-layout')).toBeDisabled();
    expect(screen.getByTestId('action-optimize-routing')).toBeDisabled();

    openMoreMenu();
    expect(screen.getByTestId('action-export-image')).toBeDisabled();
    expect(screen.getByTestId('action-autowire-menu')).toBeDisabled();
    expect(screen.getByTestId('action-layout-v2-menu')).toBeDisabled();
    expect(screen.getByTestId('action-layout')).toBeDisabled();
    expect(screen.getByTestId('action-optimize-routing')).toBeDisabled();
    openMoreMenu();
  });
});

describe('PlannerDashboard - Mission 3 feedback', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows tablet undo/redo controls with explicit disabled-capable targets', () => {
    renderDashboard();
    expect(screen.getByTestId('toolbar-undo')).toHaveClass('md:inline-flex');
    expect(screen.getByTestId('toolbar-redo')).toHaveClass('md:inline-flex');
  });

  it('shows a saved indicator on every viewport', () => {
    renderDashboard();
    const indicator = screen.getByTestId('save-indicator');
    expect(indicator).toHaveAttribute('role', 'status');
    expect(indicator.getAttribute('aria-label')).toMatch(/Zuletzt gespeichert/);
    expect(indicator.className).not.toContain('hidden');
  });

  it('offers a five-second undo action after clearing the plan', () => {
    renderDashboard();
    openMoreMenu();
    fireEvent.click(screen.getByText('Neuen leeren Plan starten'));
    fireEvent.click(screen.getByRole('button', { name: 'Plan leeren' }));
    expect(mockClearPlan).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('feedback-action'));
    expect(mockUndo).toHaveBeenCalledTimes(1);
  });

  it('zeigt die Aktionsmeldung im reservierten Meldungsplatz statt schwebend über dem Plan', () => {
    // UI-Audit 2026-10-24 fand die Meldung als `fixed top-20` mitten im Bild;
    // danach lag sie als `.planner-action-feedback` fest über Zoom, Rückgängig
    // und Statuszeile (2026-11-10 gemessen: 1826 px² auf den Zoom-Knöpfen).
    // Seit Spezifikation §16.1 ist der Meldungsplatz Teil des Flusses: eine
    // Meldung, keine `fixed`-Lage, Höhe 0 wenn leer.
    const view = renderDashboard();
    openMoreMenu();
    fireEvent.click(screen.getByText('Neuen leeren Plan starten'));
    fireEvent.click(screen.getByRole('button', { name: 'Plan leeren' }));

    const slot = screen.getByTestId('planner-message-slot');
    expect(slot.getAttribute('data-empty')).toBe('false');
    const feedback = screen.getByTestId('action-feedback');
    expect(slot.contains(feedback)).toBe(true);
    expect(feedback.className).not.toMatch(/\b(absolute|fixed|top-20)\b/);
    // Leerer Platz: Höhe 0, kein `action-feedback` mehr im DOM.
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Meldung schließen' }));
    });
    expect(screen.getByTestId('planner-message-slot').getAttribute('data-empty')).toBe('true');
    expect(screen.queryByTestId('action-feedback')).not.toBeInTheDocument();
    view.unmount();
  });

  it('blendet den Meldungsplatz bei offenem AccessibleDialog ohne document.body-MutationObserver aus und stellt ihn beim Schließen wieder her', () => {
    mockPlannerMessage = { type: 'info', message: 'Aktion wartet hinter Dialog.' };
    const observeSpy = vi.spyOn(MutationObserver.prototype, 'observe');

    try {
      const { rerender, unmount } = render(
        <>
          <PlannerDashboard />
          <AccessibleDialog open={false} onClose={vi.fn()} title="Inline-Dialog" portalContainer={null}>
            <p>Inhalt</p>
          </AccessibleDialog>
        </>
      );
      expect(observeSpy).not.toHaveBeenCalledWith(document.body, expect.anything());
      expect(screen.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'false');
      expect(screen.getByTestId('planner-message-slot')).toHaveTextContent('Aktion wartet hinter Dialog.');

      rerender(
        <>
          <PlannerDashboard />
          <AccessibleDialog open onClose={vi.fn()} title="Inline-Dialog" portalContainer={null}>
            <p>Inhalt</p>
          </AccessibleDialog>
        </>
      );
      expect(screen.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'true');

      rerender(
        <>
          <PlannerDashboard />
          <AccessibleDialog open={false} onClose={vi.fn()} title="Inline-Dialog" portalContainer={null}>
            <p>Inhalt</p>
          </AccessibleDialog>
        </>
      );
      expect(screen.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'false');
      expect(screen.getByTestId('planner-message-slot')).toHaveTextContent('Aktion wartet hinter Dialog.');

      unmount();
    } finally {
      observeSpy.mockRestore();
    }
  });

  it('pausiert den 5-Sekunden-Timer während ein AccessibleDialog offen ist und startet ihn erst nach dem Schließen', () => {
    vi.useFakeTimers();
    mockPlannerMessage = { type: 'info', message: 'Wartende Meldung überlebt Dialog.' };

    try {
      let dialogIsOpen = true;
      const renderTree = () => (
        <>
          <PlannerDashboard />
          <AccessibleDialog
            open={dialogIsOpen}
            onClose={vi.fn()}
            title="Offener Dialog"
            portalContainer={null}
          >
            <p>Inhalt</p>
          </AccessibleDialog>
        </>
      );

      const view = render(renderTree());
      rerenderDashboard = () => view.rerender(renderTree());

      expect(screen.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'true');

      // Über 5 Sekunden vergehen bei offenem Dialog -> Meldung bleibt im Store erhalten.
      act(() => {
        vi.advanceTimersByTime(10000);
      });
      expect(mockPlannerMessage).toEqual({
        type: 'info',
        message: 'Wartende Meldung überlebt Dialog.',
      });
      expect(screen.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'true');

      // Dialog schließen -> Meldung wird im globalen Platz sichtbar.
      dialogIsOpen = false;
      view.rerender(renderTree());
      expect(screen.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'false');
      expect(screen.getByTestId('planner-message-slot')).toHaveTextContent(
        'Wartende Meldung überlebt Dialog.'
      );

      // Kurz vor Ablauf der 5 Sekunden noch sichtbar.
      act(() => {
        vi.advanceTimersByTime(4999);
      });
      expect(mockPlannerMessage).not.toBeNull();
      expect(screen.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'false');

      // Nach vollen 5 Sekunden automatisch geleert.
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(mockPlannerMessage).toBeNull();
      expect(screen.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'true');

      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('PlannerDashboard - Image Export', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.nodes = [];
    mockState.waterNodes = [];
    mockState.viewMode = 'electric';
    mockWaterWarning = null;
    mockOverlay = null;
    mockPlannerMessage = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls toPng and downloads image when clicking Bild Export', async () => {
    mockState.nodes = [
      { id: 'battery-1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } } as never,
    ];
    const mockReactFlowElem = document.createElement('div');
    mockReactFlowElem.className = 'react-flow';
    document.body.appendChild(mockReactFlowElem);

    const mockLink = {
      download: '',
      href: '',
      click: vi.fn(),
    };

    const originalCreateElement = document.createElement.bind(document);
    const createElementSpy = vi
      .spyOn(document, 'createElement')
      .mockImplementation((tagName: string, options?: ElementCreationOptions) => {
        const el = originalCreateElement(tagName, options);
        if (tagName === 'a') {
          Object.defineProperty(el, 'download', {
            get: () => mockLink.download,
            set: (val: string) => (mockLink.download = val),
          });
          Object.defineProperty(el, 'href', {
            get: () => mockLink.href,
            set: (val: string) => (mockLink.href = val),
          });
          el.click = mockLink.click;
        }
        return el;
      });

    renderDashboard();

    openMoreMenu();
    fireEvent.click(screen.getByText(/Bild exportieren/));

    await waitFor(() => {
      expect(toPng).toHaveBeenCalledWith(mockReactFlowElem, expect.any(Object));
      expect(createElementSpy).toHaveBeenCalledWith('a');
      expect(mockLink.download).toBe('12v-planer-schaltplan.png');
      expect(mockLink.href).toBe('data:image/png;base64,mocked');
      expect(mockLink.click).toHaveBeenCalledTimes(1);
    });

    document.body.removeChild(mockReactFlowElem);
    createElementSpy.mockRestore();
  });

  it('does not export image if react flow wrapper is not found', async () => {
    const existingElements = document.querySelectorAll('.react-flow');
    existingElements.forEach((el) => document.body.removeChild(el));

    vi.mocked(toPng).mockClear();

    renderDashboard();

    openMoreMenu();
    fireEvent.click(screen.getByText(/Bild exportieren/));

    // Dem dynamischen Import einen Tick Zeit geben — in act(), weil der
    // Export-Handler asynchron Zustand setzt (sonst Update außerhalb des
    // Test-Rahmens).
    await act(async () => {
      await Promise.resolve();
    });
    expect(toPng).not.toHaveBeenCalled();
  });

  it('filters out specific elements during image export', async () => {
    mockState.nodes = [
      { id: 'battery-1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } } as never,
    ];
    const mockReactFlowElem = document.createElement('div');
    mockReactFlowElem.className = 'react-flow';
    document.body.appendChild(mockReactFlowElem);

    renderDashboard();

    openMoreMenu();
    fireEvent.click(screen.getByText(/Bild exportieren/));

    await waitFor(() => {
      expect(toPng).toHaveBeenCalled();
    });

    const [, pngOptions] = vi.mocked(toPng).mock.calls[0]!;
    const filterFunc = (pngOptions as { filter?: (el: HTMLElement) => boolean }).filter!;

    const validNode = document.createElement('div');
    expect(filterFunc(validNode)).toBe(true);

    const panelNode = document.createElement('div');
    panelNode.classList.add('react-flow__panel');
    expect(filterFunc(panelNode)).toBe(false);

    const controlsNode = document.createElement('div');
    controlsNode.classList.add('react-flow__controls');
    expect(filterFunc(controlsNode)).toBe(false);

    const minimapNode = document.createElement('div');
    minimapNode.classList.add('react-flow__minimap');
    expect(filterFunc(minimapNode)).toBe(false);

    document.body.removeChild(mockReactFlowElem);
  });

  it('zeigt einen sichtbaren Fehler, wenn der Bild-Export scheitert (M6-4)', async () => {
    // Regressionstest: der Export-Fehler war vorher NUR ein console.error —
    // für Nutzer unsichtbar. Jetzt erscheint eine role=alert-Meldung, und
    // console.error wird bewusst nicht mehr verwendet.
    mockState.nodes = [
      { id: 'battery-1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } } as never,
    ];
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mockReactFlowElem = document.createElement('div');
    mockReactFlowElem.className = 'react-flow';
    document.body.appendChild(mockReactFlowElem);

    const error = new Error('Export failed');
    error.name = 'SecurityError';
    vi.mocked(toPng).mockRejectedValueOnce(error);

    renderDashboard();

    openMoreMenu();
    fireEvent.click(screen.getByText(/Bild exportieren/));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
    // leerer Plan (Mock-State): die kontextbezogene Erste-Meldung greift vor
    // der SecurityError-Klasse — beides sind Nutzer-sichtbare Pfade.
    expect(screen.getByRole('alert').textContent).toMatch(/Nichts zu exportieren|Export blockiert/);
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    consoleErrorSpy.mockRestore();
    document.body.removeChild(mockReactFlowElem);
  });
});

describe('Warnungs-Deduplizierung (M11-1)', () => {
  it('dupliziert die RCD-Regel nicht — kanonisch ist nur missing-rcd-* aus useLiveValidation', () => {
    // Früher meldete der Dashboard-Memo dieselbe Landstrom-Warnung ein zweites
    // Mal (id `rcd-${node.id}`) — doppelte Karten im Zentrum, driftende
    // Warnhinweise (WarningCenter spezialbehandelte nur die Duplikat-ID).
    const src = readFileSync(resolve(process.cwd(), 'components/planner/PlannerDashboard.tsx'), 'utf8');
    expect(src).not.toMatch(/id: `rcd-\$\{/);
    expect(src).not.toContain("type === 'shorePower'");
  });
});

describe('blockierte Änderungen an fixierten Leitungen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEdges.splice(0);
    mockLockedMutationErrors.splice(0);
  });

  it('zeigt den strukturierten Store-Befund anklickbar im WarningCenter', () => {
    mockEdges.push({
      id: 'edge-locked',
      source: 'battery',
      target: 'fuse',
      data: {
        locked: true,
        intent: 'locked',
        lockedWaypoints: [
          { x: 10, y: 20 },
          { x: 80, y: 20 },
        ],
      },
    });
    mockLockedMutationErrors.push({
      code: 'ROUTING_LOCKED_MUTATION',
      severity: 'warning',
      category: 'routing',
      nodeIds: ['battery'],
      edgeIds: ['edge-locked'],
      message: 'Änderung an fixierter Leitung wurde blockiert.',
      suggestedFix: 'Leitung entsperren, bevor sie geändert wird.',
    });

    renderDashboard();
    fireEvent.click(screen.getByRole('button', { name: /Planungsprüfung öffnen/ }));

    const finding = screen.getByText('Änderung an fixierter Leitung blockiert').closest('li');
    expect(finding).not.toBeNull();
    fireEvent.click(within(finding as HTMLElement).getByRole('button', { name: 'Im Plan zeigen' }));
    expect(mockFocusElement).toHaveBeenCalledWith('edge-locked', 'edge');
  });
});

/**
 * QA B-04: Kopfzeile (27) und Fußzeile (20) zählten dieselben Befunde
 * unterschiedlich. Gleiche Meldung (Regel, Stufe, Fokus) zählt jetzt genau einmal.
 */
describe('PlannerDashboard · Befund-Dedupe (B-04)', () => {
  it('zählt eine doppelt gemeldete Warnung einmal', () => {
    const warning = {
      id: 'a',
      category: 'safety',
      type: 'warning',
      title: 'Kabel knapp',
      focusId: 'n1',
      focusType: 'node',
      ruleId: 'cable-x',
      message: 'm',
    } as const;
    const key = warningDedupeKey(warning as never);
    expect(key).toBe(warningDedupeKey({ ...warning, id: 'b' } as never));
    expect(key).not.toBe(warningDedupeKey({ ...warning, focusId: 'n2' } as never));
  });
});

/**
 * Nutzer-Rückmeldung 2026-10-26 (zweiter Teil): Rechts in der Leiste standen
 * zwei Zahl-Plaketten mit Warndreieck — „2 Regelverl.“ (Kabeltrassen) und „20“
 * (Planungsprüfung). Jetzt gibt es EINEN Prüf-Einstieg; die Trassen-Befunde
 * zählen in dieselbe Zahl und stehen als Abschnitt im Bericht.
 */
describe('PlannerDashboard — ein Prüf-Einstieg in der Leiste', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('zeigt genau eine Prüf-Plakette statt zweier Zahlen', () => {
    renderDashboard();
    const status = screen.getByTestId('planner-toolbar-status');

    expect(within(status).getAllByRole('button', { name: /Planungsprüfung öffnen/ })).toHaveLength(1);
    // Keine eigene Routing-Plakette mehr in der Leiste: Die Kennungen leben im
    // Bericht (Prüf-Einstieg), nicht in der Werkzeugleiste.
    expect(status.querySelector('[data-testid^="routing-status"]')).toBeNull();
  });

  it('lässt die Trassenprüfung im Wasserplan außen vor', () => {
    mockState.viewMode = 'water';
    mockWaterWarning = null;
    renderDashboard();
    const status = screen.getByTestId('planner-toolbar-status');

    expect(within(status).queryByRole('button', { name: /Planungsprüfung öffnen/ })).toBeNull();
  });
});

describe('PlannerDashboard — Kabelplan-Menüregistrierung', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.viewMode = 'electric';
    mockState.planView = 'detail';
    mockState.lastCanvasView = 'detail';
    mockState.isKabelplanOpen = false;
    mockOverlay = null;
    mockPlannerMessage = null;
  });

  it('registriert Kabelplan in Ansicht → Panels und im ⋯-Überlauf unter Ausgabe mit synchronem Häkchen', () => {
    mockState.isKabelplanOpen = true;
    renderDashboard();

    openMenu('ansicht');
    const ansichtItem = screen.getByRole('menuitemcheckbox', { name: 'Kabelplan' });
    expect(ansichtItem).toHaveAttribute('aria-checked', 'true');
    expect(ansichtItem).not.toBeDisabled();

    openMoreMenu();
    const overflowItem = screen.getByRole('menuitemcheckbox', { name: 'Kabelplan' });
    expect(overflowItem).toHaveAttribute('aria-checked', 'true');
    expect(overflowItem).not.toBeDisabled();
    fireEvent.click(overflowItem);
    expect(mockToggleKabelplan).toHaveBeenCalledTimes(1);
  });

  it('deaktiviert Kabelplan in beiden Menüs im Wasserplan', () => {
    mockState.viewMode = 'water';
    mockState.isKabelplanOpen = true;
    renderDashboard();

    openMenu('ansicht');
    const ansichtItem = screen.getByRole('menuitemcheckbox', { name: 'Kabelplan' });
    expect(ansichtItem).toBeDisabled();
    expect(ansichtItem).toHaveAttribute('aria-checked', 'false');

    openMoreMenu();
    const overflowItem = screen.getByRole('menuitemcheckbox', { name: 'Kabelplan' });
    expect(overflowItem).toBeDisabled();
  });

  it('wechselt beim Aktivieren aus der Stromkreis-Ansicht zurück zur letzten Schaltplan-Ansicht', () => {
    mockState.planView = 'circuits';
    mockState.lastCanvasView = 'single-line';
    renderDashboard();

    openMenu('ansicht');
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Kabelplan' }));

    expect(mockSetPlanView).toHaveBeenCalledWith('single-line');
    expect(mockSetKabelplanOpen).toHaveBeenCalledWith(true);
  });

  it('meldet Kabelplan in Werkzeugleiste, Ansicht- und Überlaufmenü in der Stromkreise-Ansicht trotz isKabelplanOpen als inaktiv und ungeprüft', () => {
    mockState.planView = 'circuits';
    mockState.lastCanvasView = 'single-line';
    mockState.isKabelplanOpen = true;
    renderDashboard();

    const toolbarBtn = screen.getByTestId('action-kabelplan');
    expect(toolbarBtn).not.toBeDisabled();
    expect(toolbarBtn).toHaveAttribute('aria-pressed', 'false');
    expect(toolbarBtn).not.toHaveClass('cad-btn--active');

    openMenu('ansicht');
    const ansichtItem = screen.getByRole('menuitemcheckbox', { name: 'Kabelplan' });
    expect(ansichtItem).not.toBeDisabled();
    expect(ansichtItem).toHaveAttribute('aria-checked', 'false');

    openMoreMenu();
    const overflowItem = screen.getByRole('menuitemcheckbox', { name: 'Kabelplan' });
    expect(overflowItem).not.toBeDisabled();
    expect(overflowItem).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(overflowItem);
    expect(mockSetPlanView).toHaveBeenCalledWith('single-line');
    expect(mockSetKabelplanOpen).toHaveBeenCalledWith(true);

    mockSetPlanView.mockClear();
    mockSetKabelplanOpen.mockClear();

    fireEvent.click(toolbarBtn);
    expect(mockSetPlanView).toHaveBeenCalledWith('single-line');
    expect(mockSetKabelplanOpen).toHaveBeenCalledWith(true);
  });

  it('stellt aktive und geprüfte Kabelplan-Indikatoren bei Rückkehr aus der Stromkreise-Ansicht wieder her', () => {
    mockState.planView = 'circuits';
    mockState.isKabelplanOpen = true;
    const { rerender } = renderDashboard();

    expect(screen.getByTestId('action-kabelplan')).toHaveAttribute('aria-pressed', 'false');

    mockState.planView = 'detail';
    rerender(<PlannerDashboard />);

    const toolbarBtn = screen.getByTestId('action-kabelplan');
    expect(toolbarBtn).toHaveAttribute('aria-pressed', 'true');
    expect(toolbarBtn).toHaveClass('cad-btn--active');

    openMenu('ansicht');
    expect(screen.getByRole('menuitemcheckbox', { name: 'Kabelplan' })).toHaveAttribute(
      'aria-checked',
      'true'
    );

    openMoreMenu();
    expect(screen.getByRole('menuitemcheckbox', { name: 'Kabelplan' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
  });
});
