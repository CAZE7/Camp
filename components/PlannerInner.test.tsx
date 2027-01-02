import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import PlannerInner from './PlannerInner';
import {
  flushPlannerStorage,
  getSaveFailure,
  plannerDebouncedStorage,
  resetSaveFailure,
} from '../store/storage';
import { useProjectLibraryStore } from '../store/useProjectLibraryStore';
import { OPEN_CANVAS_SEARCH_EVENT } from './planner/utils/canvasSearch';
import { saveFailureNotice } from './planner/utils/saveFailureText';

vi.mock('next/dynamic', async () => {
  const { OnboardingWizard } = await import('./planner/OnboardingWizard');
  const { KabelplanDrawer } = await import('./planner/ui/KabelplanDrawer');
  const { ProjectLibraryModal } = await import('./planner/ui/ProjectLibraryModal');
  const { SharePlanModal } = await import('./planner/ui/SharePlanModal');
  const { ShortcutOverlay } = await import('./planner/ui/ShortcutOverlay');
  const { ProjectImportDialogHost } = await import('./ui/ProjectImportDialog');
  return {
    default: (loader: () => Promise<unknown>) => {
      const src = loader.toString();
      if (src.includes('OnboardingWizard')) return OnboardingWizard;
      if (src.includes('KabelplanDrawer')) return KabelplanDrawer;
      if (src.includes('ProjectLibraryModal')) return ProjectLibraryModal;
      if (src.includes('SharePlanModal')) return SharePlanModal;
      if (src.includes('ShortcutOverlay')) return ShortcutOverlay;
      if (src.includes('ProjectImportDialog')) return ProjectImportDialogHost;
      return () => null;
    },
  };
});

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/elektrik-planung',
}));

vi.mock('./planner/PlannerSidebar', () => ({
  PlannerSidebar: () => (
    <div data-testid="planner-sidebar">
      PlannerSidebar
      <input id="component-search" data-testid="sidebar-search" type="search" />
    </div>
  ),
}));
vi.mock('./planner/PlannerInspector', () => ({
  PlannerInspector: () => <div data-testid="planner-inspector">PlannerInspector</div>,
}));
vi.mock('./planner/PlannerDashboard', () => ({
  PlannerDashboard: () => <div data-testid="planner-dashboard">PlannerDashboard</div>,
}));
vi.mock('./planner/FlowCanvas', async () => {
  const { CanvasSearchBar } = await import('./planner/ui/CanvasSearchBar');
  return {
    FlowCanvas: () => (
      <div data-testid="flow-canvas">
        FlowCanvas
        <CanvasSearchBar variant="slot" />
      </div>
    ),
  };
});
vi.mock('./planner/ExpertPanel', () => ({
  ExpertPanel: ({
    open,
    onOpenChange,
    phoneSheet,
  }: {
    open?: boolean;
    onOpenChange?: (next: boolean) => void;
    phoneSheet?: boolean;
  }) => (
    <div
      data-testid="expert-panel"
      data-open={open ? 'true' : 'false'}
      data-phone-sheet={phoneSheet ? 'true' : 'false'}
    >
      <button type="button" data-testid="mock-open-expert" onClick={() => onOpenChange?.(true)}>
        ExpertPanel
      </button>
    </div>
  ),
}));
const onboardingMock = vi.hoisted(() => ({
  hasOnboarded: true,
  calculatedSolarWatts: 0,
  sizingHandoff: {} as Record<string, unknown>,
  pendingHandoffArrival: false,
  clearSizingHandoff: vi.fn(),
  consumeSizingHandoffArrival: vi.fn(),
}));
vi.mock('./planner/OnboardingWizard', () => ({
  OnboardingWizard: ({
    onComplete,
  }: {
    onComplete?: (outcome: 'custom' | 'template' | 'dismiss' | 'empty') => void;
  }) => (
    <div data-testid="onboarding">
      <button type="button" onClick={() => onComplete?.('custom')}>
        onboarding-complete-custom
      </button>
      <button type="button" onClick={() => onComplete?.('dismiss')}>
        onboarding-complete-dismiss
      </button>
    </div>
  ),
}));

/**
 * Handy-Hülle: Die Hülle selbst hat ihre eigene Suite
 * (`PlannerPhoneShell.test.tsx`) — hier zählt nur, WANN sie erscheint und was
 * sie vom Arbeitsbereich fernhält. Kopf, Ansicht, Meldungsplatz und Fuß werden
 * deshalb durch Kennungen ersetzt.
 */
vi.mock('./planner/ui/PlannerPhoneShell', () => ({
  PHONE_CHROME_QUERY: '(max-width: 767px), (max-height: 500px)',
  PHONE_SHELL_ATTRIBUTE: 'data-phone-shell',
  PlannerPhoneHeader: ({ projectName }: { projectName: string }) => (
    <div data-testid="planner-phone-header">{projectName}</div>
  ),
  // Der Schaltplan ist die Fläche selbst — die echte Ebene rendert dafür
  // Der Schaltplan ist die Fläche selbst — die echte Ebene rendert dafür
  // keine Ansicht. Der Stub hält denselben Vertrag.
  // Die echte Ebene rendert NUR die Ansicht — den Meldungsplatz nicht mehr
  // (er liegt einmal in der Hülle). Der Stub hält denselben Vertrag.
  PlannerPhoneLayer: ({
    view,
    onOpenCatalog,
    onOpenDetail,
  }: {
    view: string;
    onOpenCatalog?: () => void;
    onOpenDetail?: () => void;
  }) => (
    <div data-testid="planner-phone-view" data-phone-view={view}>
      <button type="button" data-testid="mock-phone-open-catalog" onClick={() => onOpenCatalog?.()}>
        Katalog öffnen
      </button>
      <button type="button" data-testid="phone-part-bat-1" onClick={() => onOpenDetail?.()}>
        Batterie
      </button>
      <button type="button" data-testid="mock-phone-open-detail" onClick={() => onOpenDetail?.()}>
        Eigenschaften öffnen
      </button>
    </div>
  ),
  PlannerPhoneMessageBar: ({ entryMessage }: { entryMessage: unknown }) => (
    <div data-testid="planner-phone-message" data-entry={entryMessage ? 'yes' : 'no'} />
  ),
  PlannerPhoneNav: ({
    activeView,
    onSelectView,
    pendingHandoffCount = 0,
  }: {
    activeView: string;
    onSelectView: (v: string) => void;
    pendingHandoffCount?: number;
  }) => (
    <nav
      data-testid="planner-phone-nav"
      aria-label="Planerbereiche"
      data-active={activeView}
      data-handoff-count={String(pendingHandoffCount)}
    >
      {['bauteile', 'schaltplan', 'pruefung', 'mehr'].map((view) => (
        <button key={view} type="button" onClick={() => onSelectView(view)}>
          {view}
        </button>
      ))}
    </nav>
  ),
}));
vi.mock('./planner/ui/PhoneCanvasTools', () => ({
  PhoneCanvasTools: () => <div data-testid="phone-canvas-tools" />,
}));

/**
 * Geräteklasse steuern: `viewportMock.phone` schaltet die MediaQueryList-Antwort.
 * Standard ist „Desktop“ — die Layout-Suiten prüfen die drei Spalten.
 */
const viewportMock = vi.hoisted(() => ({ phone: false, tablet: false }));

// Einstiegsmeldung: Der echte Hook würde den Beispielplan laden. Für die
// Layout-Suite genügt ein steuerbarer Zustand — der Dismiss-Aufruf ist der
// Regressionstest für „Meldung bleibt nach dem Leeren stehen“.
const entryPlanMock = vi.hoisted(() => ({
  notice: null as null | { type: string; message: string },
  dismissNotice: vi.fn(),
  entryPending: false,
  sharedPlanActive: false,
}));
vi.mock('./planner/hooks/usePlannerEntryPlan', () => ({
  usePlannerEntryPlan: () => ({
    notice: entryPlanMock.notice,
    dismissNotice: entryPlanMock.dismissNotice,
    entryPending: entryPlanMock.entryPending,
    sharedPlanActive: entryPlanMock.sharedPlanActive,
  }),
}));

// --- Stores -------------------------------------------------------------
const setInspectorOpen = vi.fn();
const setSidebarOpen = vi.fn();
const setSelectedNodes = vi.fn();
const setSelectedEdges = vi.fn();
const clearSelection = vi.fn();
const setKabelplanOpen = vi.fn();
const setFocusMode = vi.fn();
const plannerState: Record<string, unknown> = {
  viewMode: 'electric',
  setViewMode: vi.fn(),
  planView: 'detail',
  lastCanvasView: 'detail',
  setPlanView: vi.fn(),
  isInspectorOpen: true,
  setInspectorOpen,
  isSidebarOpen: false,
  setSidebarOpen,
  isKabelplanOpen: false,
  setKabelplanOpen,
  focusMode: false,
  setFocusMode,
  selectedNodes: [],
  selectedEdges: [],
  firstTappedHandle: null,
  setFirstTappedHandle: vi.fn(),
  // Die Statuszeile liest Umfang und Prüfstand direkt aus dem Store.
  nodes: [],
  edges: [],
  waterNodes: [],
  waterEdges: [],
  plannerErrors: [],
  setSelectedNodes,
  setSelectedEdges,
  clearSelection,
  undo: vi.fn(),
  redo: vi.fn(),
  canUndo: false,
  canRedo: false,
  deleteSelected: vi.fn(),
  clipboardNodes: [],
  clipboardDomain: null,
  duplicateSelected: vi.fn(),
  copySelected: vi.fn(),
  pasteClipboard: vi.fn(),
  // Meldungsplatz (Spezifikation §16.1): Der Einstiegstext schreibt in den
  // einen Meldungszustand des Stores, nicht mehr in ein absolutes Overlay.
  setPlannerMessage: vi.fn(),
  plannerMessage: null,
  // Befund-Synchronisation (Badge am Fuß, Warnzentrale, Prüfbericht): Die
  // Shell schreibt die Live-Warnungen in den Store. Ohne die Aktion würde
  // jeder Renderschritt mit „setPlannerErrors is not a function“ brechen.
  setPlannerErrors: vi.fn(),
  autoWireReport: null,
  // Struktur-Pipeline (siehe `planSettled` in PlannerInner): Vorlage lädt und
  // verbindet, danach ordnet „Automatisch verbinden“ per ELK.
  templateStructurePending: false,
  isLayoutPending: false,
};

vi.mock('./planner/hooks/useLiveValidation', () => ({
  useLiveValidation: () => [],
  useVerificationReport: () => null,
}));

vi.mock('../store/usePlannerStore', () => ({
  usePlannerStore: Object.assign(
    vi.fn((selector: (state: typeof plannerState) => unknown) => selector(plannerState)),
    { getState: () => plannerState }
  ),
}));

vi.mock('../lib/store', () => ({
  useAppStore: Object.assign(
    vi.fn(
      (
        selector: (state: {
          hasOnboarded: boolean;
          calculatedSolarWatts: number;
          sizingHandoff: Record<string, unknown>;
          pendingHandoffArrival: boolean;
          clearSizingHandoff: () => void;
          consumeSizingHandoffArrival: () => void;
        }) => unknown
      ) =>
        selector({
          hasOnboarded: onboardingMock.hasOnboarded,
          calculatedSolarWatts: onboardingMock.calculatedSolarWatts,
          sizingHandoff: onboardingMock.sizingHandoff,
          pendingHandoffArrival: onboardingMock.pendingHandoffArrival,
          clearSizingHandoff: onboardingMock.clearSizingHandoff,
          consumeSizingHandoffArrival: onboardingMock.consumeSizingHandoffArrival,
        })
    ),
    {
      getState: () => ({
        hasOnboarded: onboardingMock.hasOnboarded,
        calculatedSolarWatts: onboardingMock.calculatedSolarWatts,
        sizingHandoff: onboardingMock.sizingHandoff,
        pendingHandoffArrival: onboardingMock.pendingHandoffArrival,
        clearSizingHandoff: onboardingMock.clearSizingHandoff,
        consumeSizingHandoffArrival: onboardingMock.consumeSizingHandoffArrival,
      }),
    }
  ),
}));

const shell = () => document.querySelector('.planner-shell') as HTMLElement;
const column = (testId: string) => screen.getByTestId(testId).parentElement as HTMLElement;

describe('PlannerInner — responsives Layout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    plannerState.isInspectorOpen = true;
    plannerState.selectedNodes = [];
    plannerState.selectedEdges = [];
    plannerState.nodes = [];
    plannerState.waterNodes = [];
    plannerState.readOnlyShare = false;
    plannerState.viewMode = 'electric';
    plannerState.planView = 'detail';
    plannerState.lastCanvasView = 'detail';
    plannerState.isKabelplanOpen = false;
    plannerState.focusMode = false;
    plannerState.canUndo = false;
    plannerState.canRedo = false;
    entryPlanMock.notice = null;
    entryPlanMock.dismissNotice.mockClear();
    entryPlanMock.entryPending = false;
    plannerState.templateStructurePending = false;
    plannerState.isLayoutPending = false;
    viewportMock.phone = false;
    viewportMock.tablet = false;
    onboardingMock.hasOnboarded = true;
    // Die Shell fragt `matchMedia(PHONE_CHROME_QUERY)` und `(max-width: 1279px)`;
    // der globale Stub in `vitest.setup.ts` antwortet immer `false`. Hier werden
    // beide Abfragen steuerbar, alle anderen bleiben beim Stub.
    window.matchMedia = ((query: string) => ({
      matches:
        (viewportMock.phone && query.includes('max-width: 767px')) ||
        ((viewportMock.phone || viewportMock.tablet) && query.includes('max-width: 1279px')),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  });

  /**
   * `data-plan-settled` — der Anker für Bilder und langsame Verbindungen.
   *
   * Die Hülle ist lange vor ihrem Inhalt fertig: Einstieg (Vorlage/Beispiel),
   * automatisches Verbinden und ELK laufen asynchron nach der Montage. Am
   * 2026-12-11 gemessen: Hülle nach ~200 ms, Vorlage nach ~900 ms, Struktur
   * nach ~2,2 s. Ein Pixel-Test, der auf die Hülle wartet, friert deshalb einen
   * halb aufgebauten Plan ein — das war die Ursache der roten Pixel-Baselines
   * in CI #700 (Erwartung 13 Bauteile · 13 Leitungen bei 78 %, Bild 14 · 22
   * bei 47 %).
   *
   * Der Vertrag: Das Attribut steht IMMER an der Hülle, und es sagt `true`
   * erst, wenn alle drei Stufen durch sind. Es steuert nichts — es macht nur
   * abfragbar, was der Nutzer ohnehin sieht.
   */
  it('meldet den aufgebauten Plan — wahr erst, wenn Einstieg und Struktur durch sind', () => {
    const { rerender } = render(<PlannerInner />);
    expect(shell()).toHaveAttribute('data-plan-settled', 'true');

    // Der Einstieg hält den Anker zurück, solange er noch entscheidet.
    entryPlanMock.entryPending = true;
    rerender(<PlannerInner />);
    expect(shell()).toHaveAttribute('data-plan-settled', 'false');

    entryPlanMock.entryPending = false;
    rerender(<PlannerInner />);
    expect(shell()).toHaveAttribute('data-plan-settled', 'true');
  });

  it('der Anker bleibt gesetzt, solange die Vorlage lädt oder das Layout läuft', () => {
    // Beide Stufen stehen im Store und werden über Selektoren gelesen —
    // deshalb wird hier der Store-Zustand gesteuert, nicht ein Prop.
    plannerState.templateStructurePending = true;
    plannerState.isLayoutPending = false;
    const erste = render(<PlannerInner />);
    expect(shell()).toHaveAttribute('data-plan-settled', 'false');
    erste.unmount();

    plannerState.templateStructurePending = false;
    plannerState.isLayoutPending = true;
    const zweite = render(<PlannerInner />);
    expect(shell()).toHaveAttribute('data-plan-settled', 'false');
    zweite.unmount();

    plannerState.isLayoutPending = false;
    const dritte = render(<PlannerInner />);
    expect(shell()).toHaveAttribute('data-plan-settled', 'true');
    dritte.unmount();
  });

  it('A1 (375 px): zeigt die Handy-Hülle statt der Chrome-Leiste', () => {
    viewportMock.phone = true;
    render(<PlannerInner />);

    expect(screen.getByTestId('planner-phone-header')).toHaveTextContent('Elektrikplan');
    expect(screen.getByTestId('planner-phone-nav')).toHaveAttribute('aria-label', 'Planerbereiche');
    expect(screen.getByTestId('planner-phone-view')).toHaveAttribute('data-phone-view', 'bauteile');
    expect(screen.getByTestId('planner-phone-message')).toHaveAttribute('data-entry', 'no');
    // Die Chrome-Leiste ist auf dem Handy nicht montiert — kein zweiter Weg
    // zu denselben Aktionen (AC-K1).
    expect(screen.queryByTestId('planner-dashboard')).not.toBeInTheDocument();
  });

  it('A1: die Fußleiste wechselt zwischen den vier Ansichten', () => {
    viewportMock.phone = true;
    render(<PlannerInner />);

    fireEvent.click(screen.getByRole('button', { name: 'pruefung' }));
    expect(screen.getByTestId('planner-phone-view')).toHaveAttribute('data-phone-view', 'pruefung');
    expect(screen.getByTestId('planner-phone-nav')).toHaveAttribute('data-active', 'pruefung');

    // Werkzeugzone nur auf dem Schaltplan (Spec §6.2).
    expect(screen.queryByTestId('phone-canvas-tools')).not.toBeInTheDocument();
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'schaltplan' }));
    });
    expect(screen.getByTestId('phone-canvas-tools')).toBeInTheDocument();
    // Der Schaltplan ist die Fläche selbst — keine Ebene darüber, aber der
    // Meldungsplatz bleibt im Fluss (Spec §5.3).
    expect(screen.queryByTestId('planner-phone-view')).not.toBeInTheDocument();
    expect(screen.getByTestId('planner-phone-message')).toBeInTheDocument();
    // Die Zeichenfläche bleibt in jeder Ansicht montiert (Spec §5).
    expect(screen.getByTestId('flow-canvas')).toBeInTheDocument();
  });

  /**
   * Regressionen aus dem ersten echten Browser-Lauf (2026-11-10). Jeder Test
   * hält einen Fehler fest, der auf dem Handy wirklich auftrat — nicht eine
   * Annahme über das Markup.
   */
  it('Handy: Kopf und Fuß bleiben bedienbar — die Ansicht liegt NUR über der Fläche', () => {
    viewportMock.phone = true;
    render(<PlannerInner />);

    const surface = screen.getByTestId('planner-canvas-surface');
    // Der Stub der Ebene trägt `planner-phone-view` (die echte trägt beides).
    const layer = screen.getByTestId('planner-phone-view');
    // Die Ebene ist Geschwister der Fläche, nicht der Shell: Läge sie in der
    // Shell mit `absolute inset-0`, fängt sie die Klicks auf die Fußleiste ab
    // (gemessen 390×844: `elementFromPoint` im Tab traf die Ebene).
    expect(surface.contains(layer)).toBe(false);
    expect(screen.getByTestId('planner-phone-header').contains(layer)).toBe(false);
    expect(screen.getByTestId('planner-phone-nav').contains(layer)).toBe(false);
    // Die Fläche ist unter der Ansicht gesperrt — und nur sie.
    expect(surface).toHaveAttribute('inert');
    expect(screen.getByTestId('planner-phone-header').closest('[inert]')).toBeNull();
    expect(screen.getByTestId('planner-phone-nav').closest('[inert]')).toBeNull();
  });

  it('Handy: auf dem Schaltplan ist die Fläche nicht gesperrt', () => {
    viewportMock.phone = true;
    render(<PlannerInner />);

    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'schaltplan' }));
    });
    expect(screen.getByTestId('planner-canvas-surface')).not.toHaveAttribute('inert');
  });

  it('Handy: die Aktionsmeldung landet im Meldungsplatz (Kanal lebt in der Shell)', () => {
    viewportMock.phone = true;
    render(<PlannerInner />);

    act(() => {
      window.dispatchEvent(
        new CustomEvent('planner-action-feedback', {
          detail: { type: 'info', message: 'Kabelführung verbessert.' },
        })
      );
    });

    // Vorher lauschte nur `PlannerDashboard` auf das Ereignis — und das ist auf
    // dem Handy nicht montiert. Die Meldung kam nie an. Nachweis über den
    // Store: Der Kanal hat geschrieben (die Anzeige selbst ist der echte
    // Meldungsplatz, im E2E geprüft).
    expect(plannerState.setPlannerMessage).toHaveBeenCalledWith({
      type: 'info',
      message: 'Kabelführung verbessert.',
    });
  });

  it('Desktop: derselbe Kanal funktioniert unverändert', async () => {
    render(<PlannerInner />);
    (plannerState.setPlannerMessage as ReturnType<typeof vi.fn>).mockClear();

    act(() => {
      window.dispatchEvent(new CustomEvent('planner-save', { detail: {} }));
    });
    await waitFor(() => {
      expect(plannerState.setPlannerMessage).toHaveBeenCalledWith({
        type: 'success',
        message: 'Plan gespeichert (lokal in diesem Browser).',
      });
    });
  });

  it('A2/Desktop: Chrome-Leiste statt Handy-Hülle', () => {
    render(<PlannerInner />);
    expect(screen.getByTestId('planner-dashboard')).toBeInTheDocument();
    expect(screen.queryByTestId('planner-phone-header')).not.toBeInTheDocument();
    expect(screen.queryByTestId('planner-phone-nav')).not.toBeInTheDocument();
  });

  it('A2 (768 px): Sidebar + Canvas nebeneinander, Inspector als Overlay', () => {
    render(<PlannerInner />);

    // Die Shell ist eine Spalte (Menüleiste, Werkzeugleiste, Arbeitsbereich,
    // Statuszeile) — die Zeilenrichtung trägt der Arbeitsbereich ab md.
    expect(shell().className).toContain('flex-col');
    expect(shell().className).toContain('h-dvh');
    expect(shell().className).toContain('overflow-hidden');
    const workspace = screen.getByTestId('planner-workspace');
    expect(workspace.className).toContain('md:flex-row');
    expect(workspace.className).toContain('min-h-0');
    expect(workspace.className).not.toContain('md:flex-rowdark');

    // Sidebar und Canvas sind ab md beide sichtbar. Die Zeichenfläche ist
    // seit M12 zusätzlich auf jeder Breite montiert (auf dem Handy liegt das
    // Blatt darüber) — deshalb prüft sie auf `flex` statt auf `md:flex`.
    expect(column('planner-sidebar').className).toContain('md:flex');
    expect(screen.getByTestId('planner-canvas-column').className).toContain('flex');

    // Inspector liegt zwischen 768 und 1279 px als Overlay im relativen
    // Arbeitsbereich (unterhalb aller Kopf-Banner) …
    const aside = screen.getByRole('complementary', { name: 'Eigenschaften' });
    expect(aside).toHaveAttribute('id', 'inspector-panel');
    expect(aside.className).not.toContain('md:fixed');
    expect(aside.className).toContain('md:absolute');
    expect(aside.className).toContain('md:inset-y-0');
    expect(aside.className).toContain('md:right-0');
    expect(aside.className).toContain('md:w-80'); // 320 px Slide-over
    // … und dockt erst ab 1280 px als echte Spalte an.
    expect(aside.className).toContain('xl:static');

    // Backdrop nur im Overlay-Bereich, nie auf dem Desktop — und für
    // Screenreader unsichtbar, damit es kein zweites „Schließen“ gibt.
    const backdrop = screen.getByTestId('inspector-backdrop');
    expect(backdrop).toHaveClass('md:block', 'xl:hidden');
    expect(backdrop).toHaveAttribute('aria-hidden', 'true');
  });

  it('A3 (1440 px): drei Spalten mit festen Breiten und Canvas-Mindestbreite', () => {
    render(<PlannerInner />);
    const aside = screen.getByRole('complementary', { name: 'Eigenschaften' });
    const canvasColumn = screen.getByTestId('planner-canvas-column');

    // Inspector: 288 px ab 1280 px, 320 px ab 1536 px.
    expect(aside.className).toContain('xl:w-[288px]');
    expect(aside.className).toContain('2xl:w-[320px]');

    // Canvas: flex-1 mit 600 px Mindestbreite, kein w-auto.
    expect(canvasColumn.className).toContain('flex-1');
    expect(canvasColumn.className).toContain('xl:min-w-[600px]');
    expect(canvasColumn.className).not.toContain('w-auto');
    expect(column('planner-sidebar').className).not.toContain('w-auto');
  });

  it('hides a collapsed docked inspector from desktop focus and accessibility navigation', () => {
    plannerState.isInspectorOpen = false;
    render(<PlannerInner />);

    expect(screen.getByTestId('inspector-panel')).toHaveClass('xl:invisible');
  });

  it('öffnet den Inspector bei jeder Auswahl und schließt ihn ohne Auswahl', () => {
    const { rerender } = render(<PlannerInner />);
    // Leere Auswahl beim Mount: das Overlay (Tablet/Handy) darf nicht ohne
    // Anlass mit Backdrop über dem Canvas stehen.
    expect(setInspectorOpen).toHaveBeenLastCalledWith(false);

    plannerState.selectedNodes = [{ id: 'battery-1' }];
    rerender(<PlannerInner />);
    expect(setInspectorOpen).toHaveBeenLastCalledWith(true);

    // Auswahl gegen ein anderes Element getauscht (1→1): der Inspector
    // folgt — früher blieb er bei manuellem Schließen „stecken".
    plannerState.selectedNodes = [{ id: 'inverter-1' }];
    rerender(<PlannerInner />);
    expect(setInspectorOpen).toHaveBeenLastCalledWith(true);

    // Auswahl aufheben: Overlay wieder zu — sonst blockiert es auf kleinen
    // Geräten dauerhaft den Toolbar-Zugriff (E2E-Persistenz-Flow).
    setInspectorOpen.mockClear();
    plannerState.selectedNodes = [];
    rerender(<PlannerInner />);
    expect(setInspectorOpen).toHaveBeenLastCalledWith(false);
  });

  it('schließt das Overlay per Backdrop und per Escape (inkl. Auswahl aufheben)', () => {
    render(<PlannerInner />);

    fireEvent.click(screen.getByTestId('inspector-backdrop'));
    expect(setInspectorOpen).toHaveBeenCalledWith(false);

    setInspectorOpen.mockClear();
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(setInspectorOpen).toHaveBeenCalledWith(false);
    // Escape hebt die Auswahl zentral auf (inkl. React-Flow-Flags) und schließt den Inspector.
    expect(clearSelection).toHaveBeenCalledTimes(1);
  });

  it('blendet den Inspector aus, wenn er geschlossen ist — ohne Overflow zu erzeugen', () => {
    plannerState.isInspectorOpen = false;
    render(<PlannerInner />);
    const aside = screen.getByRole('complementary', { name: 'Eigenschaften' });

    // display:none statt „aus dem Viewport geschoben“: ein per translate
    // verschobenes fixed-Element würde am Tablet horizontales Scrollen erzeugen.
    expect(aside.className).toContain('md:hidden');
    expect(aside.className).toContain('xl:w-0');
  });

  it('entfernt die Einstiegsmeldung, sobald der Plan leer ist — lässt sie bei Inhalt stehen', () => {
    entryPlanMock.notice = { type: 'example', message: 'Beispielplan geladen.' };
    const { rerender } = render(<PlannerInner />);
    expect(entryPlanMock.dismissNotice).toHaveBeenCalledTimes(1);

    // Mit einem Bauteil beschreibt die Meldung weiterhin die Fläche.
    entryPlanMock.dismissNotice.mockClear();
    plannerState.nodes = [{ id: 'battery-1' }];
    rerender(<PlannerInner />);
    expect(entryPlanMock.dismissNotice).not.toHaveBeenCalled();

    // Und der Text steht im Meldungsplatz — nicht mehr als absolute Karte
    // über der Zeichenfläche (Ist-Befund 2026-11-10: Streifen über den Karten).
    const setMessage = plannerState.setPlannerMessage as unknown as ReturnType<typeof vi.fn>;
    expect(setMessage).toHaveBeenCalledWith(expect.objectContaining({ message: 'Beispielplan geladen.' }));
    expect(document.querySelector('.planner-entry-notice')).toBeNull();
  });

  it('fängt Strg+S ab und meldet stattdessen den Autosave-Status', () => {
    render(<PlannerInner />);
    const listener = vi.fn();
    window.addEventListener('planner-save', listener);

    const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true, bubbles: true });
    act(() => {
      document.dispatchEvent(event);
    });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    window.removeEventListener('planner-save', listener);
  });

  /**
   * UX-Reset 2026-09: Die Schrittleiste sagt nicht nur „Bauteil fehlt", sie
   * bringt den Nutzer dorthin — auf dem Handy in den Katalog-Tab, ab 768 px
   * in die eingeklappte Spalte, jeweils mit Fokus auf der Bauteilsuche.
   */
  it('öffnet auf planner-open-catalog den Bauteilkatalog und fokussiert die Suche', async () => {
    const search = document.createElement('input');
    search.id = 'component-search';
    document.body.appendChild(search);
    const focusSpy = vi.spyOn(search, 'focus');

    render(<PlannerInner />);

    act(() => {
      window.dispatchEvent(new CustomEvent('planner-open-catalog'));
    });

    expect(setSidebarOpen).toHaveBeenCalledWith(true);
    expect(screen.getByTestId('planner-sidebar')).toBeVisible();
    // Der Fokus liegt im nächsten Frame (der Tab-Bereich wird erst jetzt sichtbar).
    await waitFor(() => expect(focusSpy).toHaveBeenCalledTimes(1));

    focusSpy.mockRestore();
    search.remove();
  });

  it.each(['single-line', 'circuits'] as const)(
    'ignoriert openPhoneCatalog und planner-open-catalog in %s ohne leeres Sidebar-Blatt oder inertes Canvas',
    (nonDetailView) => {
      viewportMock.phone = true;
      plannerState.viewMode = 'electric';
      plannerState.planView = nonDetailView;

      render(<PlannerInner />);

      // In der Bauteile-Ansicht darf openPhoneCatalog kein leeres Sidebar-Blatt öffnen.
      fireEvent.click(screen.getByTestId('mock-phone-open-catalog'));
      expect(setSidebarOpen).not.toHaveBeenCalled();
      expect(shell()).toHaveAttribute('data-active-tab', 'canvas');
      expect(shell()).toHaveAttribute('data-panel-open', 'false');
      expect(screen.getByTestId('planner-sidebar-slot')).toHaveClass('hidden');
      expect(screen.getByTestId('planner-phone-view')).toBeInTheDocument();

      // In der Schaltplan-Ansicht darf planner-open-catalog die Zeichenfläche nicht inert setzen.
      fireEvent.click(screen.getByRole('button', { name: 'schaltplan' }));
      expect(screen.getByTestId('planner-canvas-surface')).not.toHaveAttribute('inert');

      act(() => {
        window.dispatchEvent(new CustomEvent('planner-open-catalog'));
      });

      expect(setSidebarOpen).not.toHaveBeenCalled();
      expect(shell()).toHaveAttribute('data-active-tab', 'canvas');
      expect(shell()).toHaveAttribute('data-panel-open', 'false');
      expect(screen.getByTestId('planner-sidebar-slot')).toHaveClass('hidden');
      expect(screen.getByTestId('planner-canvas-surface')).not.toHaveAttribute('inert');
    }
  );

  it.each(['single-line', 'circuits'] as const)(
    'schließt ein offenes Handy-Katalogblatt beim Wechsel von detail nach %s sofort',
    (nonDetailView) => {
      viewportMock.phone = true;
      plannerState.viewMode = 'electric';
      plannerState.planView = 'detail';

      const { rerender } = render(<PlannerInner />);

      fireEvent.click(screen.getByTestId('mock-phone-open-catalog'));
      expect(setSidebarOpen).toHaveBeenCalledWith(true);
      expect(shell()).toHaveAttribute('data-active-tab', 'sidebar');
      expect(shell()).toHaveAttribute('data-panel-open', 'true');
      expect(screen.queryByTestId('planner-phone-view')).not.toBeInTheDocument();

      // Ansicht verliert Paletten-Fähigkeit -> Blatt schließt sofort und Ansicht kehrt zurück.
      plannerState.planView = nonDetailView;
      rerender(<PlannerInner />);

      expect(shell()).toHaveAttribute('data-active-tab', 'canvas');
      expect(shell()).toHaveAttribute('data-panel-open', 'false');
      expect(screen.getByTestId('planner-sidebar-slot')).toHaveClass('hidden');
      expect(screen.getByTestId('planner-phone-view')).toBeInTheDocument();

      // Rückkehr in den Detailplan öffnet das zuvor geschlossene Blatt nicht wieder.
      plannerState.planView = 'detail';
      rerender(<PlannerInner />);

      expect(shell()).toHaveAttribute('data-active-tab', 'canvas');
      expect(shell()).toHaveAttribute('data-panel-open', 'false');
      expect(screen.getByTestId('planner-phone-view')).toBeInTheDocument();
    }
  );
});

/**
 * Review-Fund2: Die Wache beim Mount löscht IndexedDB, Caches und Service
 * Worker der Origin nur bei **nachweisbar leerem** Speicher. Scheitert das
 * Lesen (blockiert/gesperrt), ist der Inhalt unbekannt — dann wird nichts
 * gelöscht und nichts zurückgesetzt.
 */
describe('PlannerInner — Speicherwache und Hilfsspeicher (Review-Fund2)', () => {
  type AuxFakes = {
    cachesKeys: ReturnType<typeof vi.fn>;
    databases: ReturnType<typeof vi.fn>;
    getRegistrations: ReturnType<typeof vi.fn>;
  };

  const installAuxFakes = (): AuxFakes => {
    const cachesKeys = vi.fn().mockResolvedValue(['plans-cache']);
    const cachesDelete = vi.fn().mockResolvedValue(true);
    const databases = vi.fn().mockResolvedValue([{ name: 'plans-db' }]);
    const deleteDatabase = vi.fn().mockImplementation(() => {
      const request: {
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
        onblocked: (() => void) | null;
      } = { onsuccess: null, onerror: null, onblocked: null };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    });
    const getRegistrations = vi.fn().mockResolvedValue([]);

    Object.defineProperty(window, 'caches', {
      value: { keys: cachesKeys, delete: cachesDelete },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(window, 'indexedDB', {
      value: { databases, deleteDatabase },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { getRegistrations },
      configurable: true,
      writable: true,
    });
    return { cachesKeys, databases, getRegistrations };
  };

  const removeAuxFakes = (): void => {
    Reflect.deleteProperty(window, 'caches');
    Reflect.deleteProperty(window, 'indexedDB');
    Reflect.deleteProperty(navigator, 'serviceWorker');
  };

  afterEach(() => {
    vi.restoreAllMocks();
    removeAuxFakes();
  });

  it('löst das Aufräumen NICHT aus, wenn das Lesen des Speichers fehlschlägt', async () => {
    const fakes = installAuxFakes();
    // Lesefehler statt Leerstand: der Inhalt ist unbekannt.
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });

    render(<PlannerInner />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(fakes.cachesKeys).not.toHaveBeenCalled();
    expect(fakes.databases).not.toHaveBeenCalled();
    expect(fakes.getRegistrations).not.toHaveBeenCalled();
  });

  it('löst das Aufräumen bei nachweisbar leerem Speicher weiterhin aus', async () => {
    const fakes = installAuxFakes();
    // Deterministischer Leerstand — unabhängig von Schreibresten anderer Tests.
    vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(null);

    render(<PlannerInner />);

    await waitFor(() => expect(fakes.cachesKeys).toHaveBeenCalled());
    expect(fakes.databases).toHaveBeenCalled();
    expect(fakes.getRegistrations).toHaveBeenCalled();
  });
});

describe('PlannerInner — Handy-Ansicht nach Onboarding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    viewportMock.phone = true;
    onboardingMock.hasOnboarded = false;
    window.matchMedia = ((query: string) => ({
      matches: viewportMock.phone && query.includes('max-width: 767px'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  });

  afterEach(() => {
    onboardingMock.hasOnboarded = true;
  });

  it('wechselt auf dem Handy nach Erstellen eines Schaltplans direkt auf den Schaltplan', () => {
    render(<PlannerInner />);
    expect(screen.getByTestId('planner-phone-view')).toHaveAttribute('data-phone-view', 'bauteile');

    fireEvent.click(screen.getByRole('button', { name: 'onboarding-complete-custom' }));
    expect(screen.getByTestId('planner-phone-nav')).toHaveAttribute('data-active', 'schaltplan');
    expect(screen.queryByTestId('planner-phone-view')).not.toBeInTheDocument();
    expect(screen.getByTestId('phone-canvas-tools')).toBeInTheDocument();
  });

  it('belässt die Handy-Startansicht auf Bauteile, wenn das Onboarding nur geschlossen wird', () => {
    render(<PlannerInner />);
    expect(screen.getByTestId('planner-phone-view')).toHaveAttribute('data-phone-view', 'bauteile');

    fireEvent.click(screen.getByRole('button', { name: 'onboarding-complete-dismiss' }));
    expect(screen.getByTestId('planner-phone-nav')).toHaveAttribute('data-active', 'bauteile');
    expect(screen.getByTestId('planner-phone-view')).toHaveAttribute('data-phone-view', 'bauteile');
  });
});

describe('PlannerInner — Duplizieren und Kopieren/Einfügen per Tastatur', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    viewportMock.phone = false;
    onboardingMock.hasOnboarded = true;
    plannerState.selectedNodes = [];
    plannerState.clipboardNodes = [];
    plannerState.clipboardDomain = null;
  });

  it('ruft duplicateSelected, copySelected und pasteClipboard bei Ctrl/Cmd+D/C/V auf und blockiert Browser-Bookmarking bei Ctrl+D', () => {
    render(<PlannerInner />);

    const dupEvent = new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, cancelable: true });
    document.dispatchEvent(dupEvent);
    expect(dupEvent.defaultPrevented).toBe(true);
    expect(plannerState.duplicateSelected).toHaveBeenCalledTimes(1);

    const copyEvent = new KeyboardEvent('keydown', { key: 'c', metaKey: true, cancelable: true });
    document.dispatchEvent(copyEvent);
    expect(copyEvent.defaultPrevented).toBe(true);
    expect(plannerState.copySelected).toHaveBeenCalledTimes(1);

    const pasteEvent = new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, cancelable: true });
    document.dispatchEvent(pasteEvent);
    expect(pasteEvent.defaultPrevented).toBe(true);
    expect(plannerState.pasteClipboard).toHaveBeenCalledTimes(1);
  });

  it('ignoriert Delete, Backspace und Ctrl+D/C/V in Stromkreise- und Einlinien-Ansicht, lässt aber Undo/Redo/Save aktiv', () => {
    const previousPlanView = plannerState.planView;
    const previousViewMode = plannerState.viewMode;
    const onSaveEvent = vi.fn();
    window.addEventListener('planner-save', onSaveEvent);

    try {
      render(<PlannerInner />);
      plannerState.viewMode = 'electric';
      plannerState.selectedNodes = [{ id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: {} }];

      for (const planView of ['circuits', 'single-line'] as const) {
        vi.clearAllMocks();
        plannerState.planView = planView;

        const delEvent = new KeyboardEvent('keydown', { key: 'Delete', cancelable: true });
        document.dispatchEvent(delEvent);
        expect(delEvent.defaultPrevented).toBe(false);

        const bsEvent = new KeyboardEvent('keydown', { key: 'Backspace', cancelable: true });
        document.dispatchEvent(bsEvent);
        expect(bsEvent.defaultPrevented).toBe(false);

        const dupEvent = new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, cancelable: true });
        document.dispatchEvent(dupEvent);
        expect(dupEvent.defaultPrevented).toBe(false);

        const copyEvent = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, cancelable: true });
        document.dispatchEvent(copyEvent);
        expect(copyEvent.defaultPrevented).toBe(false);

        const pasteEvent = new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, cancelable: true });
        document.dispatchEvent(pasteEvent);
        expect(pasteEvent.defaultPrevented).toBe(false);

        expect(plannerState.deleteSelected).not.toHaveBeenCalled();
        expect(plannerState.duplicateSelected).not.toHaveBeenCalled();
        expect(plannerState.copySelected).not.toHaveBeenCalled();
        expect(plannerState.pasteClipboard).not.toHaveBeenCalled();

        // Workspace-level undo/redo/save remain active.
        const undoEvent = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true });
        document.dispatchEvent(undoEvent);
        expect(undoEvent.defaultPrevented).toBe(true);
        expect(plannerState.undo).toHaveBeenCalledTimes(1);

        const saveEvent = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true });
        document.dispatchEvent(saveEvent);
        expect(saveEvent.defaultPrevented).toBe(true);
        expect(onSaveEvent).toHaveBeenCalledTimes(1);
      }
    } finally {
      window.removeEventListener('planner-save', onSaveEvent);
      plannerState.planView = previousPlanView;
      plannerState.viewMode = previousViewMode;
    }
  });

  it('ignoriert Ctrl+D/C/V in Eingabefeldern und bei offenem Dialog', () => {
    render(
      <div>
        <PlannerInner />
        <input data-testid="shortcut-input" />
      </div>
    );

    const input = screen.getByTestId('shortcut-input');
    fireEvent.keyDown(input, { key: 'd', ctrlKey: true });
    fireEvent.keyDown(input, { key: 'c', ctrlKey: true });
    fireEvent.keyDown(input, { key: 'v', ctrlKey: true });
    expect(plannerState.duplicateSelected).not.toHaveBeenCalled();
    expect(plannerState.copySelected).not.toHaveBeenCalled();
    expect(plannerState.pasteClipboard).not.toHaveBeenCalled();

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);
    try {
      fireEvent.keyDown(document, { key: 'd', ctrlKey: true });
      fireEvent.keyDown(document, { key: 'c', ctrlKey: true });
      fireEvent.keyDown(document, { key: 'v', ctrlKey: true });
      expect(plannerState.duplicateSelected).not.toHaveBeenCalled();
      expect(plannerState.copySelected).not.toHaveBeenCalled();
      expect(plannerState.pasteClipboard).not.toHaveBeenCalled();
    } finally {
      dialog.remove();
    }
  });

  it('ignoriert Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y und Ctrl+S bei offenem Dialog oder gedrückter Alt-Taste', () => {
    const onSaveEvent = vi.fn();
    window.addEventListener('planner-save', onSaveEvent);

    try {
      render(<PlannerInner />);

      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      const dialogButton = document.createElement('button');
      dialogButton.type = 'button';
      dialogButton.textContent = 'Schließen';
      dialog.appendChild(dialogButton);
      document.body.appendChild(dialog);
      try {
        dialogButton.focus();

        const blockedDialogEvents = [
          new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true, bubbles: true }),
          new KeyboardEvent('keydown', {
            key: 'z',
            ctrlKey: true,
            shiftKey: true,
            cancelable: true,
            bubbles: true,
          }),
          new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, cancelable: true, bubbles: true }),
          new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true, bubbles: true }),
        ];
        for (const event of blockedDialogEvents) {
          dialogButton.dispatchEvent(event);
          expect(event.defaultPrevented).toBe(false);
        }

        expect(plannerState.undo).not.toHaveBeenCalled();
        expect(plannerState.redo).not.toHaveBeenCalled();
        expect(onSaveEvent).not.toHaveBeenCalled();
      } finally {
        dialog.remove();
      }

      // AltGr / Ctrl+Alt darf weder Undo/Redo noch Speichern auslösen.
      const blockedAltEvents = [
        new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, altKey: true, cancelable: true }),
        new KeyboardEvent('keydown', {
          key: 'z',
          ctrlKey: true,
          shiftKey: true,
          altKey: true,
          cancelable: true,
        }),
        new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, altKey: true, cancelable: true }),
        new KeyboardEvent('keydown', { key: 's', ctrlKey: true, altKey: true, cancelable: true }),
      ];
      for (const event of blockedAltEvents) {
        document.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
      }

      expect(plannerState.undo).not.toHaveBeenCalled();
      expect(plannerState.redo).not.toHaveBeenCalled();
      expect(onSaveEvent).not.toHaveBeenCalled();

      // Ohne offenen Dialog und ohne Alt funktionieren alle vier Kürzel weiter normal.
      const undoEvent = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true });
      document.dispatchEvent(undoEvent);
      expect(undoEvent.defaultPrevented).toBe(true);
      expect(plannerState.undo).toHaveBeenCalledTimes(1);

      const redoShiftEvent = new KeyboardEvent('keydown', {
        key: 'z',
        ctrlKey: true,
        shiftKey: true,
        cancelable: true,
      });
      document.dispatchEvent(redoShiftEvent);
      expect(redoShiftEvent.defaultPrevented).toBe(true);
      expect(plannerState.redo).toHaveBeenCalledTimes(1);

      const redoYEvent = new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, cancelable: true });
      document.dispatchEvent(redoYEvent);
      expect(redoYEvent.defaultPrevented).toBe(true);
      expect(plannerState.redo).toHaveBeenCalledTimes(2);

      const saveEvent = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true });
      document.dispatchEvent(saveEvent);
      expect(saveEvent.defaultPrevented).toBe(true);
      expect(onSaveEvent).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('planner-save', onSaveEvent);
    }
  });

  it('überspringt Ctrl+C, wenn Text im Dokument markiert ist', () => {
    render(<PlannerInner />);
    const selectionSpy = vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => 'markierter Text',
    } as Selection);

    try {
      const copyEvent = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, cancelable: true });
      document.dispatchEvent(copyEvent);
      expect(copyEvent.defaultPrevented).toBe(false);
      expect(plannerState.copySelected).not.toHaveBeenCalled();
    } finally {
      selectionSpy.mockRestore();
    }
  });

  it('öffnet die Canvas-Suche per Ctrl+F, ignoriert sie bei offenem Dialog und schließt per Escape ohne Auswahlverlust', async () => {
    const previousSetFocusMode = plannerState.setFocusMode;
    const setFocusMode = vi.fn();
    plannerState.focusMode = true;
    plannerState.setFocusMode = setFocusMode;
    setSelectedNodes.mockClear();
    setSelectedEdges.mockClear();
    clearSelection.mockClear();

    try {
      render(<PlannerInner />);
      expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();

      // Bei offenem Dialog bleibt Ctrl+F unberührt (native Dialogsuche).
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      document.body.appendChild(dialog);
      try {
        const blockedFind = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true });
        document.dispatchEvent(blockedFind);
        expect(blockedFind.defaultPrevented).toBe(false);
        expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
      } finally {
        dialog.remove();
      }

      // Ohne Dialog öffnet Ctrl+F die schwebende Canvas-Suche.
      const openFind = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true });
      act(() => {
        document.dispatchEvent(openFind);
      });
      expect(openFind.defaultPrevented).toBe(true);
      const searchInput = await screen.findByTestId('canvas-search-input');

      // Escape in der Suchleiste schließt nur die Suche, ohne Fokusmodus oder Auswahl anzufassen.
      fireEvent.keyDown(searchInput, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
      });
      expect(setFocusMode).not.toHaveBeenCalled();
      expect(clearSelection).not.toHaveBeenCalled();
      expect(setSelectedNodes).not.toHaveBeenCalled();
      expect(setSelectedEdges).not.toHaveBeenCalled();

      // Erneut öffnen, Fokus auf die Zeichenfläche legen und global Escape drücken:
      // schließt zuerst die Suchleiste, bevor Fokusmodus oder Auswahl betroffen sind.
      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true }));
      });
      const reopenedInput = await screen.findByTestId('canvas-search-input');
      (reopenedInput as HTMLInputElement).blur();
      expect(reopenedInput).not.toHaveFocus();

      // Bei offenem Dialog hat der Dialog weiterhin Vorrang vor dem Schließen der Suche.
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      document.body.appendChild(modal);
      try {
        act(() => {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
        });
        expect(screen.getByTestId('canvas-search-bar')).toBeInTheDocument();
      } finally {
        modal.remove();
      }

      const globalEscape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      act(() => {
        document.dispatchEvent(globalEscape);
      });
      expect(globalEscape.defaultPrevented).toBe(true);
      await waitFor(() => {
        expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
      });
      expect(setFocusMode).not.toHaveBeenCalled();
      expect(clearSelection).not.toHaveBeenCalled();
      expect(setSelectedNodes).not.toHaveBeenCalled();
      expect(setSelectedEdges).not.toHaveBeenCalled();
    } finally {
      plannerState.focusMode = false;
      plannerState.setFocusMode = previousSetFocusMode;
    }
  });

  it('ignoriert Delete und Backspace, wenn ein Dialog ([role="dialog"]) offen ist', () => {
    plannerState.selectedNodes = [{ id: 'bat-1' }];
    render(<PlannerInner />);

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);
    try {
      const delEvent = new KeyboardEvent('keydown', { key: 'Delete', cancelable: true });
      document.dispatchEvent(delEvent);
      expect(delEvent.defaultPrevented).toBe(false);

      const bsEvent = new KeyboardEvent('keydown', { key: 'Backspace', cancelable: true });
      document.dispatchEvent(bsEvent);
      expect(bsEvent.defaultPrevented).toBe(false);

      expect(screen.queryByRole('dialog', { name: /löschen/i })).not.toBeInTheDocument();
      expect(plannerState.deleteSelected).not.toHaveBeenCalled();
    } finally {
      dialog.remove();
      plannerState.selectedNodes = [];
    }
  });

  it('unterdrückt Ctrl+S und planner-save im schreibgeschützten Modus ohne Speicher-Toast', () => {
    plannerState.readOnlyShare = true;
    try {
      render(<PlannerInner />);
      (plannerState.setPlannerMessage as ReturnType<typeof vi.fn>).mockClear();

      const saveEvent = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true });
      document.dispatchEvent(saveEvent);
      expect(saveEvent.defaultPrevented).toBe(true);

      window.dispatchEvent(new CustomEvent('planner-save'));
      expect(plannerState.setPlannerMessage).not.toHaveBeenCalled();
    } finally {
      plannerState.readOnlyShare = false;
    }
  });

  it('wartet bei Ctrl+S auf flushActiveProject und meldet einen aktiven Speicherfehler als error', async () => {
    let resolveFlush!: (value: boolean) => void;
    const flushPromise = new Promise<boolean>((resolve) => {
      resolveFlush = resolve;
    });
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    const flushSpy = vi
      .spyOn(useProjectLibraryStore.getState(), 'flushActiveProject')
      .mockImplementation(() => {
        plannerDebouncedStorage.setItem('elektroplaner-planner-v1', '{}');
        flushPlannerStorage();
        return flushPromise;
      });

    try {
      render(<PlannerInner />);
      (plannerState.setPlannerMessage as ReturnType<typeof vi.fn>).mockClear();

      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true }));
      });

      expect(flushSpy).toHaveBeenCalledTimes(1);
      // Solange flushActiveProject noch läuft, darf keine Meldung erscheinen.
      expect(plannerState.setPlannerMessage).not.toHaveBeenCalled();

      const activeFailure = getSaveFailure();
      expect(activeFailure).not.toBeNull();

      await act(async () => {
        resolveFlush(false);
        await flushPromise;
      });

      expect(plannerState.setPlannerMessage).toHaveBeenCalledWith({
        type: 'error',
        message: saveFailureNotice(activeFailure!),
      });
    } finally {
      flushSpy.mockRestore();
      setItemSpy.mockRestore();
      resetSaveFailure();
    }
  });

  it('meldet bei planner-save nach erfolgreichem flushActiveProject ohne Speicherfehler den lokalen Erfolg', async () => {
    resetSaveFailure();
    const flushSpy = vi
      .spyOn(useProjectLibraryStore.getState(), 'flushActiveProject')
      .mockResolvedValue(true);

    try {
      render(<PlannerInner />);
      (plannerState.setPlannerMessage as ReturnType<typeof vi.fn>).mockClear();

      act(() => {
        window.dispatchEvent(new CustomEvent('planner-save'));
      });

      await waitFor(() => {
        expect(plannerState.setPlannerMessage).toHaveBeenCalledWith({
          type: 'success',
          message: 'Plan gespeichert (lokal in diesem Browser).',
        });
      });
      expect(flushSpy).toHaveBeenCalledTimes(1);
    } finally {
      flushSpy.mockRestore();
      resetSaveFailure();
    }
  });

  it('schließt das mobile Fachwissen-Blatt bei jedem Fußtab in einem Tippen und hält die Fläche inert', () => {
    viewportMock.phone = true;
    try {
      render(<PlannerInner />);

      const expertPanel = screen.getByTestId('expert-panel');
      expect(expertPanel).toHaveAttribute('data-phone-sheet', 'true');
      expect(expertPanel).toHaveAttribute('data-open', 'false');

      // Auf Schaltplan öffnen: Fläche muss inert/aria-hidden sein und Werkzeuge weichen.
      fireEvent.click(screen.getByRole('button', { name: 'schaltplan' }));
      expect(screen.getByTestId('planner-canvas-surface')).not.toHaveAttribute('inert');
      fireEvent.click(screen.getByTestId('mock-open-expert'));
      expect(expertPanel).toHaveAttribute('data-open', 'true');
      expect(screen.getByTestId('planner-canvas-surface')).toHaveAttribute('inert');
      expect(screen.getByTestId('planner-canvas-surface')).toHaveAttribute('aria-hidden', 'true');
      expect(screen.queryByTestId('phone-canvas-tools')).not.toBeInTheDocument();

      // Ein Tippen auf einen Fußtab schließt das Fachwissen-Blatt und wechselt direkt die Ansicht.
      fireEvent.click(screen.getByRole('button', { name: 'pruefung' }));
      expect(expertPanel).toHaveAttribute('data-open', 'false');
      expect(screen.getByTestId('planner-phone-nav')).toHaveAttribute('data-active', 'pruefung');
      expect(screen.getByTestId('planner-phone-view')).toHaveAttribute('data-phone-view', 'pruefung');
    } finally {
      viewportMock.phone = false;
    }
  });

  it('blendet den Kabelplan-Drawer im Fokusmodus und in der Stromkreis-Ansicht aus und stellt ihn danach wieder her', () => {
    plannerState.isKabelplanOpen = true;
    const { rerender } = render(<PlannerInner />);
    expect(screen.getByTestId('kabelplan-drawer')).toBeInTheDocument();

    plannerState.focusMode = true;
    rerender(<PlannerInner />);
    expect(screen.queryByTestId('kabelplan-drawer')).not.toBeInTheDocument();

    plannerState.focusMode = false;
    rerender(<PlannerInner />);
    expect(screen.getByTestId('kabelplan-drawer')).toBeInTheDocument();

    plannerState.planView = 'circuits';
    rerender(<PlannerInner />);
    expect(screen.queryByTestId('kabelplan-drawer')).not.toBeInTheDocument();

    plannerState.planView = 'detail';
    rerender(<PlannerInner />);
    expect(screen.getByTestId('kabelplan-drawer')).toBeInTheDocument();
  });

  it('schließt mit Escape zuerst den offenen Kabelplan-Drawer vor dem Aufheben der Auswahl', () => {
    plannerState.isKabelplanOpen = true;
    plannerState.selectedNodes = [{ id: 'bat-1' }];
    render(<PlannerInner />);

    const escEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.dispatchEvent(escEvent);

    expect(setKabelplanOpen).toHaveBeenCalledWith(false);
    expect(clearSelection).not.toHaveBeenCalled();
    expect(setSelectedNodes).not.toHaveBeenCalled();
    expect(setSelectedEdges).not.toHaveBeenCalled();
  });

  it('stellt beim Schließen des Kabelplan-Drawers per Escape den Fokus auf action-kabelplan wieder her, wenn der Fokus im Drawer lag', () => {
    plannerState.isKabelplanOpen = true;
    const { rerender } = render(
      <div>
        <button type="button" data-testid="action-kabelplan">
          Kabelplan
        </button>
        <PlannerInner />
      </div>
    );

    const closeButton = screen.getByTestId('kabelplan-close');
    closeButton.focus();
    expect(closeButton).toHaveFocus();

    const escEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.dispatchEvent(escEvent);

    expect(setKabelplanOpen).toHaveBeenCalledWith(false);
    expect(screen.getByTestId('action-kabelplan')).toHaveFocus();

    // Umgekehrt: Wechselt die Ansicht nach circuits, während der Fokus außerhalb des Drawers liegt,
    // darf der Fokus nicht gestohlen werden.
    const externalButton = document.createElement('button');
    externalButton.textContent = 'Stromkreise';
    document.body.appendChild(externalButton);
    try {
      externalButton.focus();
      expect(externalButton).toHaveFocus();
      plannerState.planView = 'circuits';
      rerender(
        <div>
          <button type="button" data-testid="action-kabelplan">
            Kabelplan
          </button>
          <PlannerInner />
        </div>
      );
      expect(screen.queryByTestId('kabelplan-drawer')).not.toBeInTheDocument();
      expect(externalButton).toHaveFocus();
    } finally {
      externalButton.remove();
      plannerState.planView = 'detail';
      plannerState.isKabelplanOpen = false;
    }
  });

  it('ignoriert bereits per defaultPrevented behandeltes Escape (z. B. Inline-Picker), ohne Auswahl oder Inspector zu schließen', () => {
    plannerState.selectedNodes = [{ id: 'bat-1' }];
    plannerState.selectedEdges = [{ id: 'e-1' }];
    plannerState.isInspectorOpen = true;
    render(<PlannerInner />);
    setSelectedNodes.mockClear();
    setSelectedEdges.mockClear();
    clearSelection.mockClear();
    setInspectorOpen.mockClear();

    const escEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    escEvent.preventDefault();
    document.dispatchEvent(escEvent);

    expect(clearSelection).not.toHaveBeenCalled();
    expect(setSelectedNodes).not.toHaveBeenCalled();
    expect(setSelectedEdges).not.toHaveBeenCalled();
    expect(setInspectorOpen).not.toHaveBeenCalled();
  });

  it('bricht mit Escape zuerst eine aktive Anschluss-Auswahl ab, meldet dies höflich und lässt Fokus sowie Auswahl unberührt', () => {
    const setFirstTappedHandleMock = vi.fn(
      (next: { nodeId: string; handleId: string; handleType: 'source' | 'target' } | null) => {
        plannerState.firstTappedHandle = next;
      }
    );
    const setPlannerMessageMock = vi.fn();
    const prevSetFirstTapped = plannerState.setFirstTappedHandle;
    const prevSetMessage = plannerState.setPlannerMessage;
    plannerState.firstTappedHandle = { nodeId: 'bat-1', handleId: 'plus', handleType: 'source' };
    plannerState.setFirstTappedHandle = setFirstTappedHandleMock;
    plannerState.setPlannerMessage = setPlannerMessageMock;
    plannerState.selectedNodes = [{ id: 'bat-1' }];
    plannerState.isInspectorOpen = true;

    const handleEl = document.createElement('div');
    handleEl.tabIndex = 0;
    document.body.appendChild(handleEl);

    try {
      render(<PlannerInner />);
      handleEl.focus();
      clearSelection.mockClear();
      setInspectorOpen.mockClear();
      setPlannerMessageMock.mockClear();

      // Erstes Escape: bricht nur die laufende Verbindung ab und behält Fokus auf dem Anschluss.
      const firstEsc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      document.dispatchEvent(firstEsc);

      expect(firstEsc.defaultPrevented).toBe(true);
      expect(setFirstTappedHandleMock).toHaveBeenCalledWith(null);
      expect(setPlannerMessageMock).toHaveBeenCalledWith({
        type: 'info',
        message: 'Verbindung abgebrochen.',
      });
      expect(clearSelection).not.toHaveBeenCalled();
      expect(setInspectorOpen).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(handleEl);

      // Zweites Escape: hebt die Canvas-Auswahl auf und kündigt keinen Verbindungsabbruch erneut an.
      setPlannerMessageMock.mockClear();
      const secondEsc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      document.dispatchEvent(secondEsc);

      expect(clearSelection).toHaveBeenCalledTimes(1);
      expect(setInspectorOpen).toHaveBeenCalledWith(false);
      expect(setPlannerMessageMock).not.toHaveBeenCalled();
    } finally {
      handleEl.remove();
      plannerState.firstTappedHandle = null;
      plannerState.setFirstTappedHandle = prevSetFirstTapped;
      plannerState.setPlannerMessage = prevSetMessage;
      plannerState.selectedNodes = [];
    }
  });

  it('verlässt den Fokusmodus mit Escape sauber ohne sichtbaren Kabelplan-Drawer', () => {
    plannerState.focusMode = true;
    plannerState.isKabelplanOpen = true;
    try {
      render(<PlannerInner />);
      expect(screen.queryByTestId('kabelplan-drawer')).not.toBeInTheDocument();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

      expect(setFocusMode).toHaveBeenCalledWith(false);
      expect(setKabelplanOpen).not.toHaveBeenCalled();
    } finally {
      plannerState.focusMode = false;
      plannerState.isKabelplanOpen = false;
    }
  });

  it('verlässt den Fokusmodus mit Escape direkt, wenn der Kabelplan in Wasser- oder Stromkreis-Ansicht nicht anwendbar ist', () => {
    try {
      render(<PlannerInner />);

      for (const override of [
        { viewMode: 'water', planView: 'detail' },
        { viewMode: 'electric', planView: 'circuits' },
      ] as const) {
        setFocusMode.mockClear();
        setKabelplanOpen.mockClear();
        plannerState.focusMode = true;
        plannerState.isKabelplanOpen = true;
        plannerState.viewMode = override.viewMode;
        plannerState.planView = override.planView;

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

        expect(setFocusMode).toHaveBeenCalledWith(false);
        expect(setKabelplanOpen).not.toHaveBeenCalled();
      }
    } finally {
      plannerState.focusMode = false;
      plannerState.isKabelplanOpen = false;
      plannerState.viewMode = 'electric';
      plannerState.planView = 'detail';
    }
  });

  it('verankert den Fokusmodus-Ausstieg im Arbeitsbereich (planner-workspace)', () => {
    plannerState.focusMode = true;
    try {
      render(<PlannerInner />);
      const workspace = screen.getByTestId('planner-workspace');
      const exitButton = screen.getByTestId('focus-mode-exit');
      expect(workspace).toContainElement(exitButton);

      fireEvent.click(exitButton);
      expect(setFocusMode).toHaveBeenCalledWith(false);
    } finally {
      plannerState.focusMode = false;
    }
  });

  it('rendert den Kabelplan auf dem Handy als Vollflächen-Blatt und hält die Zeichenfläche inert', () => {
    viewportMock.phone = true;
    plannerState.isKabelplanOpen = true;
    try {
      render(<PlannerInner />);
      const drawer = screen.getByTestId('kabelplan-drawer');
      expect(drawer).toHaveAttribute('data-phone-sheet', 'true');
      expect(screen.getByTestId('planner-canvas-surface')).toHaveAttribute('inert');
      expect(screen.queryByTestId('planner-phone-view')).not.toBeInTheDocument();

      // Ein Tippen auf einen Fußtab schließt auch das mobile Kabelplan-Blatt.
      fireEvent.click(screen.getByRole('button', { name: 'bauteile' }));
      expect(setKabelplanOpen).toHaveBeenCalledWith(false);
    } finally {
      viewportMock.phone = false;
      plannerState.isKabelplanOpen = false;
    }
  });

  it('ignoriert Escape, wenn event.defaultPrevented bereits durch eine höhere Ebene gesetzt wurde', async () => {
    const previousSetFocusMode = plannerState.setFocusMode;
    const localSetFocusMode = vi.fn();
    plannerState.focusMode = true;
    plannerState.setFocusMode = localSetFocusMode;
    plannerState.selectedNodes = [{ id: 'bat-1' }];
    setSelectedNodes.mockClear();
    setSelectedEdges.mockClear();
    clearSelection.mockClear();
    setInspectorOpen.mockClear();

    const captureOverlayHandler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
      }
    };

    try {
      render(<PlannerInner />);
      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true }));
      });
      const searchInput = await screen.findByTestId('canvas-search-input');
      (searchInput as HTMLInputElement).blur();
      setInspectorOpen.mockClear();

      document.addEventListener('keydown', captureOverlayHandler, true);
      try {
        const escEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
        act(() => {
          document.dispatchEvent(escEvent);
        });
        expect(escEvent.defaultPrevented).toBe(true);
      } finally {
        document.removeEventListener('keydown', captureOverlayHandler, true);
      }

      // Weder CanvasSearchBar noch Fokusmodus oder Auswahl dürfen auf denselben Tastendruck reagieren.
      expect(screen.getByTestId('canvas-search-bar')).toBeInTheDocument();
      expect(localSetFocusMode).not.toHaveBeenCalled();
      expect(clearSelection).not.toHaveBeenCalled();
      expect(setSelectedNodes).not.toHaveBeenCalled();
      expect(setSelectedEdges).not.toHaveBeenCalled();
      expect(setInspectorOpen).not.toHaveBeenCalled();
    } finally {
      plannerState.focusMode = false;
      plannerState.setFocusMode = previousSetFocusMode;
      plannerState.selectedNodes = [];
    }
  });

  it('stoppt nachgelagerte Document-Escape-Listener per stopImmediatePropagation beim Schließen der Canvas-Suche', async () => {
    const previousSetFocusMode = plannerState.setFocusMode;
    const localSetFocusMode = vi.fn();
    plannerState.focusMode = true;
    plannerState.setFocusMode = localSetFocusMode;
    plannerState.selectedNodes = [{ id: 'bat-1' }];
    setSelectedNodes.mockClear();
    setSelectedEdges.mockClear();
    clearSelection.mockClear();

    const trailingDocListener = vi.fn();

    try {
      render(<PlannerInner />);
      document.addEventListener('keydown', trailingDocListener);

      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true }));
      });
      const searchInput = await screen.findByTestId('canvas-search-input');
      (searchInput as HTMLInputElement).blur();
      expect(searchInput).not.toHaveFocus();
      trailingDocListener.mockClear();

      const escEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      act(() => {
        document.dispatchEvent(escEvent);
      });

      expect(escEvent.defaultPrevented).toBe(true);
      expect(trailingDocListener).not.toHaveBeenCalled();
      await waitFor(() => {
        expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
      });
      expect(localSetFocusMode).not.toHaveBeenCalled();
      expect(clearSelection).not.toHaveBeenCalled();
      expect(setSelectedNodes).not.toHaveBeenCalled();
      expect(setSelectedEdges).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', trailingDocListener);
      plannerState.focusMode = false;
      plannerState.setFocusMode = previousSetFocusMode;
      plannerState.selectedNodes = [];
    }
  });
});

describe('PlannerInner — Onboarding-Bypass & angedockte Schaltplan-Übergabe', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    plannerState.isInspectorOpen = false;
    plannerState.selectedNodes = [];
    plannerState.selectedEdges = [];
    plannerState.nodes = [];
    plannerState.edges = [];
    plannerState.waterNodes = [];
    plannerState.viewMode = 'electric';
    plannerState.planView = 'detail';
    plannerState.readOnlyShare = false;
    viewportMock.phone = false;
    onboardingMock.hasOnboarded = false;
    onboardingMock.calculatedSolarWatts = 0;
    onboardingMock.sizingHandoff = {};
    onboardingMock.pendingHandoffArrival = false;
    onboardingMock.clearSizingHandoff.mockClear();
    onboardingMock.consumeSizingHandoffArrival.mockClear();
    entryPlanMock.entryPending = false;
    entryPlanMock.sharedPlanActive = false;
    plannerState.setViewMode = vi.fn();
  });

  it('unterdrückt automatisches Onboarding bei vorgemerkter Rechner-Übergabe und dockt SizingHandoffBar am Desktop vor der Statuszeile an', () => {
    onboardingMock.hasOnboarded = false;
    onboardingMock.sizingHandoff = {
      battery: {
        recommendedNominalAh: 125,
        chemistry: 'LiFePO4',
        systemVoltageV: 24,
        chargeCurrentA: 40,
        dailyEnergyWh: 2400,
        autonomyDays: 2,
        updatedAt: 1000,
      },
    };

    render(<PlannerInner />);

    // Kein blockierendes Onboarding-Modal bei pending handoff, hasOnboarded bleibt unverändert false.
    expect(screen.queryByTestId('onboarding')).not.toBeInTheDocument();
    expect(onboardingMock.hasOnboarded).toBe(false);

    // Angedockte Leiste im Dokumentfluss innerhalb der Canvas-Spalte.
    const handoffBar = screen.getByTestId('sizing-handoff-bar');
    expect(handoffBar).toHaveAttribute('data-variant', 'docked-desktop');
    const canvasColumn = screen.getByTestId('planner-canvas-column');
    expect(canvasColumn).toContainElement(handoffBar);
    expect(screen.getByTestId('planner-canvas-surface')).not.toContainElement(handoffBar);

    // Manuelles Öffnen über Event funktioniert trotz vorgemerkter Übergabe.
    act(() => {
      window.dispatchEvent(new CustomEvent('planner-open-onboarding'));
    });
    expect(screen.getByTestId('onboarding')).toBeInTheDocument();
  });

  it('unterdrückt automatisches Onboarding bei calculatedSolarWatts > 0 und öffnet nach Verwerfen nicht plötzlich Onboarding', () => {
    onboardingMock.hasOnboarded = false;
    onboardingMock.calculatedSolarWatts = 500;

    render(<PlannerInner />);

    expect(screen.queryByTestId('onboarding')).not.toBeInTheDocument();
    expect(screen.getByTestId('sizing-handoff-bar')).toBeInTheDocument();
    expect(screen.getByText(/500 W/)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('sizing-handoff-dismiss'));
    expect(onboardingMock.clearSizingHandoff).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('sizing-handoff-bar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('onboarding')).not.toBeInTheDocument();
  });

  it('dockt SizingHandoffBar auf dem Handy außerhalb der inerten Fläche an, minimiert auf Schaltplan-Badge und öffnet bei Tippen wieder', () => {
    viewportMock.phone = true;
    onboardingMock.hasOnboarded = false;
    onboardingMock.sizingHandoff = {
      heater: {
        heaterId: 'planar-2d',
        heaterName: 'Autoterm Air 2D',
        heaterClassKw: 2,
        fuelType: 'Diesel',
        heatLoadW: 1600,
        electricWatts: 29,
        supportedVoltages: [12, 24],
        updatedAt: 1000,
      },
    };

    render(<PlannerInner />);

    expect(screen.queryByTestId('onboarding')).not.toBeInTheDocument();
    const surface = screen.getByTestId('planner-canvas-surface');
    expect(surface).toHaveAttribute('inert');

    const handoffBar = screen.getByTestId('sizing-handoff-bar');
    expect(handoffBar).toHaveAttribute('data-variant', 'docked-mobile');
    expect(surface).not.toContainElement(handoffBar);
    expect(screen.getByTestId('planner-phone-nav')).toHaveAttribute('data-handoff-count', '0');

    // Minimieren blendet Leiste aus und zeigt Badge am Schaltplan-Tab.
    fireEvent.click(screen.getByTestId('sizing-handoff-minimize'));
    expect(screen.queryByTestId('sizing-handoff-bar')).not.toBeInTheDocument();
    expect(screen.getByTestId('planner-phone-nav')).toHaveAttribute('data-handoff-count', '1');

    // Tippen auf Schaltplan öffnet die Leiste wieder und entfernt das Badge.
    fireEvent.click(screen.getByRole('button', { name: 'schaltplan' }));
    expect(screen.getByTestId('sizing-handoff-bar')).toBeInTheDocument();
    expect(screen.getByTestId('planner-phone-nav')).toHaveAttribute('data-handoff-count', '0');
  });

  it('stellt auf dem Handy beim Minimieren der SizingHandoffBar den Fokus außerhalb von document.body wieder her', () => {
    viewportMock.phone = true;
    onboardingMock.hasOnboarded = true;
    onboardingMock.calculatedSolarWatts = 400;

    const mainEl = document.createElement('main');
    mainEl.id = 'main';
    mainEl.setAttribute('tabindex', '-1');
    document.body.appendChild(mainEl);

    try {
      render(<PlannerInner />);
      const minimizeBtn = screen.getByTestId('sizing-handoff-minimize');
      minimizeBtn.focus();
      expect(document.activeElement).toBe(minimizeBtn);

      fireEvent.click(minimizeBtn);

      expect(screen.queryByTestId('sizing-handoff-bar')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(mainEl);
    } finally {
      mainEl.remove();
    }
  });

  it('blendet SizingHandoffBar im Schreibschutz (readOnlyShare) aus ohne sizingHandoff zu löschen', () => {
    plannerState.readOnlyShare = true;
    onboardingMock.hasOnboarded = true;
    onboardingMock.calculatedSolarWatts = 400;

    render(<PlannerInner />);

    expect(screen.queryByTestId('sizing-handoff-bar')).not.toBeInTheDocument();
    expect(onboardingMock.clearSizingHandoff).not.toHaveBeenCalled();
  });

  it('meldet Verwerfen der Rechner-Übergabe über setPlannerMessage und stellt Fokus auf den Canvas wieder her', async () => {
    onboardingMock.hasOnboarded = true;
    onboardingMock.calculatedSolarWatts = 400;
    const setPlannerMessageMock = vi.fn();
    plannerState.setPlannerMessage = setPlannerMessageMock;

    const canvasTarget = document.createElement('div');
    canvasTarget.className = 'de-canvas';
    canvasTarget.setAttribute('tabindex', '-1');
    document.body.appendChild(canvasTarget);

    try {
      render(<PlannerInner />);
      const dismissBtn = screen.getByTestId('sizing-handoff-dismiss');
      dismissBtn.focus();
      expect(document.activeElement).toBe(dismissBtn);

      fireEvent.click(dismissBtn);

      expect(setPlannerMessageMock).toHaveBeenCalledWith({
        type: 'info',
        message: 'Rechner-Übergabe verworfen.',
      });

      await waitFor(() => {
        expect(document.activeElement).toBe(canvasTarget);
      });
    } finally {
      canvasTarget.remove();
    }
  });

  it('stellt Fokus beim Übernehmen auf den ersten aktualisierten Knoten wieder her und fällt auf main#main zurück', async () => {
    onboardingMock.hasOnboarded = true;
    onboardingMock.sizingHandoff = {
      battery: {
        recommendedNominalAh: 200,
        chemistry: 'LiFePO4',
        systemVoltageV: 12,
        chargeCurrentA: 40,
        dailyEnergyWh: 1200,
        autonomyDays: 2,
        updatedAt: 1000,
      },
    };
    onboardingMock.clearSizingHandoff.mockImplementationOnce(() => {
      onboardingMock.sizingHandoff = {};
    });
    plannerState.applySizingHandoff = vi.fn(() => ({
      appliedCount: 1,
      updatedNodeIds: ['bat-1'],
      createdNodeIds: [],
      updatedEdgeIds: [],
      undersizedMppt: [],
      adjustedFuseEdges: [],
      cableSkippedExceedsStandardRange: false,
    }));

    const nodeEl = document.createElement('div');
    nodeEl.className = 'react-flow__node';
    nodeEl.setAttribute('data-id', 'bat-1');
    nodeEl.setAttribute('tabindex', '0');
    document.body.appendChild(nodeEl);

    try {
      const { unmount } = render(<PlannerInner />);
      const applyBtn = screen.getByTestId('sizing-handoff-apply');
      applyBtn.focus();
      fireEvent.click(applyBtn);

      await waitFor(() => {
        expect(document.activeElement).toBe(nodeEl);
      });
      unmount();
    } finally {
      nodeEl.remove();
      delete plannerState.applySizingHandoff;
    }

    // Fallback auf main#main, wenn weder Zielknoten noch Canvas vorhanden sind.
    onboardingMock.calculatedSolarWatts = 300;
    const mainEl = document.createElement('main');
    mainEl.id = 'main';
    mainEl.setAttribute('tabindex', '-1');
    document.body.appendChild(mainEl);

    try {
      render(<PlannerInner />);
      const dismissBtn = screen.getByTestId('sizing-handoff-dismiss');
      dismissBtn.focus();
      fireEvent.click(dismissBtn);

      await waitFor(() => {
        expect(document.activeElement).toBe(mainEl);
      });
    } finally {
      mainEl.remove();
    }
  });

  it('überspringt Fokus-Wiederherstellung, wenn ein Dialog offen ist', async () => {
    onboardingMock.hasOnboarded = true;
    onboardingMock.calculatedSolarWatts = 300;

    const canvasTarget = document.createElement('div');
    canvasTarget.className = 'de-canvas';
    canvasTarget.setAttribute('tabindex', '-1');
    document.body.appendChild(canvasTarget);

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);

    try {
      render(<PlannerInner />);
      const dismissBtn = screen.getByTestId('sizing-handoff-dismiss');
      dismissBtn.focus();
      fireEvent.click(dismissBtn);

      await act(async () => {
        await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));
      });
      expect(document.activeElement).not.toBe(canvasTarget);
    } finally {
      canvasTarget.remove();
      dialog.remove();
    }
  });

  it('fokussiert auf dem Handy Katalog (#component-search) und Detail (#inspector-panel), schließt beide per Escape auch aus Eingabefeldern und gibt den Fokus an den Auslöser zurück', () => {
    viewportMock.phone = true;
    try {
      render(<PlannerInner />);

      // 1. Katalog öffnen -> Fokus landet in #component-search
      const catalogTrigger = screen.getByTestId('mock-phone-open-catalog');
      catalogTrigger.focus();
      fireEvent.click(catalogTrigger);

      const searchInput = document.getElementById('component-search');
      expect(searchInput).not.toBeNull();
      expect(document.activeElement).toBe(searchInput);

      // Escape aus #component-search schließt den Katalog und gibt den Fokus an den Auslöser zurück
      fireEvent.keyDown(searchInput!, { key: 'Escape', bubbles: true });
      expect(screen.getByTestId('planner-shell')).toHaveAttribute('data-active-tab', 'canvas');
      expect(document.activeElement).toBe(screen.getByTestId('mock-phone-open-catalog'));

      // 2. Detail-Inspector öffnen -> Fokus landet sofort auf #inspector-panel
      const partTrigger = screen.getByTestId('phone-part-bat-1');
      partTrigger.focus();
      fireEvent.click(partTrigger);

      const inspectorPanel = screen.getByTestId('inspector-panel');
      expect(inspectorPanel).toHaveAttribute('tabindex', '-1');
      expect(document.activeElement).toBe(inspectorPanel);

      // Offener modaler Dialog blockiert das Schließen des darunterliegenden Handy-Blatts per Escape
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      document.body.appendChild(modal);
      try {
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.getByTestId('planner-shell')).toHaveAttribute('data-active-tab', 'inspector');
      } finally {
        modal.remove();
      }

      // Escape schließt Detail und gibt den Fokus an phone-part-bat-1 zurück
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.getByTestId('planner-shell')).toHaveAttribute('data-active-tab', 'canvas');
      expect(document.activeElement).toBe(screen.getByTestId('phone-part-bat-1'));

      // Schließen-Button im Detail-Inspector gibt den Fokus ebenfalls an phone-part-bat-1 zurück
      const refreshedPartTrigger = screen.getByTestId('phone-part-bat-1');
      refreshedPartTrigger.focus();
      fireEvent.click(refreshedPartTrigger);
      expect(document.activeElement).toBe(screen.getByTestId('inspector-panel'));

      const closeInspectorBtn = screen.getByRole('button', { name: 'Eigenschaften schließen' });
      closeInspectorBtn.focus();
      fireEvent.click(closeInspectorBtn);
      expect(screen.getByTestId('planner-shell')).toHaveAttribute('data-active-tab', 'canvas');
      expect(document.activeElement).toBe(screen.getByTestId('phone-part-bat-1'));
    } finally {
      viewportMock.phone = false;
    }
  });

  it('lässt auf dem Handy verschachtelte Bubble-Phase-Escape-Handler in Katalog und Detail zuerst laufen und schließt erst beim zweiten Escape', () => {
    viewportMock.phone = true;
    try {
      render(<PlannerInner />);

      // 1. Mobiler Katalog: erster Escape wird vom inneren Bubble-Handler abgefangen, zweiter schließt
      const catalogTrigger = screen.getByTestId('mock-phone-open-catalog');
      catalogTrigger.focus();
      fireEvent.click(catalogTrigger);

      const searchInput = document.getElementById('component-search');
      expect(searchInput).not.toBeNull();
      const handleFirstCatalogEscape = vi.fn((event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
        }
      });
      searchInput!.addEventListener('keydown', handleFirstCatalogEscape, { once: true });

      fireEvent.keyDown(searchInput!, { key: 'Escape', bubbles: true });
      expect(handleFirstCatalogEscape).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('planner-shell')).toHaveAttribute('data-active-tab', 'sidebar');

      fireEvent.keyDown(searchInput!, { key: 'Escape', bubbles: true });
      expect(screen.getByTestId('planner-shell')).toHaveAttribute('data-active-tab', 'canvas');
      expect(document.activeElement).toBe(screen.getByTestId('mock-phone-open-catalog'));

      // 2. Mobiles Detail-Blatt: erster Escape wird vom inneren Bubble-Handler abgefangen, zweiter schließt
      const partTrigger = screen.getByTestId('phone-part-bat-1');
      partTrigger.focus();
      fireEvent.click(partTrigger);

      const inspectorInner = screen.getByTestId('planner-inspector');
      const handleFirstDetailEscape = vi.fn((event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
        }
      });
      inspectorInner.addEventListener('keydown', handleFirstDetailEscape, { once: true });

      fireEvent.keyDown(inspectorInner, { key: 'Escape', bubbles: true });
      expect(handleFirstDetailEscape).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('planner-shell')).toHaveAttribute('data-active-tab', 'inspector');

      fireEvent.keyDown(inspectorInner, { key: 'Escape', bubbles: true });
      expect(screen.getByTestId('planner-shell')).toHaveAttribute('data-active-tab', 'canvas');
      expect(document.activeElement).toBe(screen.getByTestId('phone-part-bat-1'));
    } finally {
      viewportMock.phone = false;
    }
  });

  it('wechselt bei frischer Rechner-Übergabe aus persistiertem Wassermodus automatisch auf Elektrik und konsumiert das Ankunfts-Flag', () => {
    plannerState.viewMode = 'water';
    const setViewModeMock = vi.fn((mode: string) => {
      plannerState.viewMode = mode;
    });
    plannerState.setViewMode = setViewModeMock;
    onboardingMock.hasOnboarded = true;
    onboardingMock.pendingHandoffArrival = true;
    onboardingMock.consumeSizingHandoffArrival.mockImplementationOnce(() => {
      onboardingMock.pendingHandoffArrival = false;
    });
    onboardingMock.sizingHandoff = {
      battery: {
        recommendedNominalAh: 200,
        chemistry: 'LiFePO4',
        systemVoltageV: 12,
        chargeCurrentA: 40,
        dailyEnergyWh: 1200,
        autonomyDays: 2,
        updatedAt: 1000,
      },
    };

    const { rerender } = render(<PlannerInner />);

    expect(setViewModeMock).toHaveBeenCalledWith('electric');
    expect(onboardingMock.consumeSizingHandoffArrival).toHaveBeenCalledTimes(1);

    rerender(<PlannerInner />);
    expect(screen.getByTestId('sizing-handoff-bar')).toBeInTheDocument();
    expect(screen.queryByTestId('water-handoff-notice-bar')).not.toBeInTheDocument();
  });

  it('bleibt im Wassermodus ohne frisches Ankunfts-Flag, zeigt den kompakten Wasser-Hinweis und wechselt per Button zurück zur Elektrik', async () => {
    plannerState.viewMode = 'water';
    const setViewModeMock = vi.fn((mode: string) => {
      plannerState.viewMode = mode;
    });
    plannerState.setViewMode = setViewModeMock;
    onboardingMock.hasOnboarded = true;
    onboardingMock.pendingHandoffArrival = false;
    onboardingMock.sizingHandoff = {
      battery: {
        recommendedNominalAh: 200,
        chemistry: 'LiFePO4',
        systemVoltageV: 12,
        chargeCurrentA: 40,
        dailyEnergyWh: 1200,
        autonomyDays: 2,
        updatedAt: 1000,
      },
      roofSolar: {
        totalWatts: 400,
        panelCount: 2,
        updatedAt: 1100,
      },
    };

    const { rerender } = render(<PlannerInner />);

    expect(setViewModeMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId('sizing-handoff-bar')).not.toBeInTheDocument();
    const noticeBar = screen.getByTestId('water-handoff-notice-bar');
    expect(noticeBar).toHaveAttribute('data-variant', 'docked-desktop');
    expect(noticeBar).toHaveTextContent('2 vorgemerkte Werte warten in der Elektrik');
    expect(noticeBar).toHaveTextContent('Batterie · Solar');
    expect(screen.getByTestId('planner-canvas-column')).toContainElement(noticeBar);

    // Klick auf „Zur Elektrik wechseln“ schaltet auf Elektrik und öffnet die volle SizingHandoffBar.
    const switchBtn = screen.getByTestId('water-handoff-switch-electric');
    switchBtn.focus();
    fireEvent.click(switchBtn);
    expect(setViewModeMock).toHaveBeenCalledWith('electric');

    rerender(<PlannerInner />);
    expect(screen.queryByTestId('water-handoff-notice-bar')).not.toBeInTheDocument();
    expect(screen.getByTestId('sizing-handoff-bar')).toBeInTheDocument();
    expect(onboardingMock.clearSizingHandoff).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByTestId('sizing-handoff-apply'));
    });
  });

  it('verwirft die Übergabe im Wasser-Hinweis sauber mit Meldung und Fokus-Wiederherstellung', async () => {
    plannerState.viewMode = 'water';
    const setPlannerMessageMock = vi.fn();
    plannerState.setPlannerMessage = setPlannerMessageMock;
    onboardingMock.hasOnboarded = true;
    onboardingMock.pendingHandoffArrival = false;
    onboardingMock.sizingHandoff = {
      roofSolar: {
        totalWatts: 360,
        panelCount: 2,
        updatedAt: 1100,
      },
    };
    onboardingMock.clearSizingHandoff.mockImplementationOnce(() => {
      onboardingMock.sizingHandoff = {};
    });

    const canvasTarget = document.createElement('div');
    canvasTarget.className = 'de-canvas';
    canvasTarget.setAttribute('tabindex', '-1');
    document.body.appendChild(canvasTarget);

    try {
      const { rerender } = render(<PlannerInner />);
      const dismissBtn = screen.getByTestId('water-handoff-dismiss');
      dismissBtn.focus();
      fireEvent.click(dismissBtn);

      expect(onboardingMock.clearSizingHandoff).toHaveBeenCalledTimes(1);
      expect(setPlannerMessageMock).toHaveBeenCalledWith({
        type: 'info',
        message: 'Rechner-Übergabe verworfen.',
      });

      rerender(<PlannerInner />);
      expect(screen.queryByTestId('water-handoff-notice-bar')).not.toBeInTheDocument();

      await waitFor(() => {
        expect(document.activeElement).toBe(canvasTarget);
      });
    } finally {
      canvasTarget.remove();
    }
  });

  it('unterstützt Minimieren des mobilen Wasser-Hinweises mit Badge-Parität in PlannerPhoneNav', () => {
    viewportMock.phone = true;
    plannerState.viewMode = 'water';
    onboardingMock.hasOnboarded = true;
    onboardingMock.pendingHandoffArrival = false;
    onboardingMock.sizingHandoff = {
      battery: {
        recommendedNominalAh: 200,
        chemistry: 'LiFePO4',
        systemVoltageV: 12,
        chargeCurrentA: 40,
        dailyEnergyWh: 1200,
        autonomyDays: 2,
        updatedAt: 1000,
      },
      roofSolar: {
        totalWatts: 400,
        panelCount: 2,
        updatedAt: 1100,
      },
    };

    render(<PlannerInner />);

    const noticeBar = screen.getByTestId('water-handoff-notice-bar');
    expect(noticeBar).toHaveAttribute('data-variant', 'docked-mobile');
    expect(screen.getByTestId('planner-canvas-surface')).not.toContainElement(noticeBar);
    expect(screen.getByTestId('planner-phone-nav')).toHaveAttribute('data-handoff-count', '0');

    // Minimieren blendet den Wasser-Hinweis aus und zeigt den Zähler-Badge in PlannerPhoneNav.
    fireEvent.click(screen.getByTestId('water-handoff-minimize'));
    expect(screen.queryByTestId('water-handoff-notice-bar')).not.toBeInTheDocument();
    expect(screen.getByTestId('planner-phone-nav')).toHaveAttribute('data-handoff-count', '2');

    // Tippen auf Schaltplan stellt den mobilen Wasser-Hinweis wieder her.
    fireEvent.click(screen.getByRole('button', { name: 'schaltplan' }));
    expect(screen.getByTestId('water-handoff-notice-bar')).toBeInTheDocument();
    expect(screen.getByTestId('planner-phone-nav')).toHaveAttribute('data-handoff-count', '0');
  });

  it('wechselt im Schreibschutz (readOnlyShare) und bei geteiltem Wasserplan nicht auf Elektrik und löscht sizingHandoff nicht', () => {
    const setViewModeMock = vi.fn();
    plannerState.setViewMode = setViewModeMock;
    plannerState.viewMode = 'water';
    plannerState.readOnlyShare = true;
    onboardingMock.hasOnboarded = true;
    onboardingMock.pendingHandoffArrival = true;
    onboardingMock.sizingHandoff = {
      roofSolar: { totalWatts: 400, panelCount: 2, updatedAt: 1200 },
    };

    const { unmount } = render(<PlannerInner />);
    expect(setViewModeMock).not.toHaveBeenCalled();
    expect(onboardingMock.clearSizingHandoff).not.toHaveBeenCalled();
    expect(onboardingMock.consumeSizingHandoffArrival).not.toHaveBeenCalled();
    expect(screen.queryByTestId('water-handoff-notice-bar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sizing-handoff-bar')).not.toBeInTheDocument();
    unmount();

    // Geteilter bearbeitbarer Wasserplan: bleibt im Wassermodus, zeigt den Hinweis und löscht sizingHandoff nicht.
    plannerState.readOnlyShare = false;
    entryPlanMock.sharedPlanActive = true;
    onboardingMock.pendingHandoffArrival = true;
    render(<PlannerInner />);

    expect(setViewModeMock).not.toHaveBeenCalled();
    expect(onboardingMock.clearSizingHandoff).not.toHaveBeenCalled();
    expect(onboardingMock.consumeSizingHandoffArrival).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('water-handoff-notice-bar')).toBeInTheDocument();
  });
});

describe('PlannerInner — Handy-Blätter Escape-Priorität (useDismissableLayer)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    viewportMock.phone = true;
    onboardingMock.hasOnboarded = true;
    onboardingMock.calculatedSolarWatts = 0;
    onboardingMock.sizingHandoff = {};
    plannerState.viewMode = 'electric';
    plannerState.planView = 'detail';
    plannerState.readOnlyShare = false;
    plannerState.isInspectorOpen = false;
    plannerState.isSidebarOpen = false;
    plannerState.selectedNodes = [{ id: 'bat-1' }];
    plannerState.selectedEdges = [];
    plannerState.nodes = [{ id: 'bat-1' }];
    plannerState.edges = [];
  });

  afterEach(() => {
    viewportMock.phone = false;
  });

  it('schließt das Handy-Eigenschaften-Blatt per Escape ohne Auswahlverlust und weicht offenen Modalen aus', () => {
    render(<PlannerInner />);

    fireEvent.click(screen.getByTestId('mock-phone-open-detail'));
    const inspector = screen.getByTestId('inspector-panel');
    expect(inspector.className).toContain('max-md:flex');

    setInspectorOpen.mockClear();
    setSelectedNodes.mockClear();
    setSelectedEdges.mockClear();
    clearSelection.mockClear();

    // Ein offener Modaldialog über dem Blatt hat Vorrang.
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    try {
      const modalEsc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      act(() => {
        modal.dispatchEvent(modalEsc);
      });
      expect(inspector.className).toContain('max-md:flex');
      expect(modalEsc.defaultPrevented).toBe(false);
      expect(clearSelection).not.toHaveBeenCalled();
      expect(setSelectedNodes).not.toHaveBeenCalled();
    } finally {
      modal.remove();
    }

    // Erstes Escape schließt nur das Eigenschaften-Blatt und behält die Auswahl.
    const sheetEsc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      inspector.dispatchEvent(sheetEsc);
    });
    expect(sheetEsc.defaultPrevented).toBe(true);
    expect(inspector.className).toContain('max-md:hidden');
    expect(setInspectorOpen).toHaveBeenCalledWith(false);
    expect(clearSelection).not.toHaveBeenCalled();
    expect(setSelectedNodes).not.toHaveBeenCalled();
    expect(setSelectedEdges).not.toHaveBeenCalled();

    // Auf der weiterhin aktiven Bauteile-Ansicht bleibt die Zeichenfläche inert —
    // Escape darf dort keine verdeckte Canvas-Auswahl aufheben.
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      );
    });
    expect(screen.getByTestId('planner-canvas-surface')).toHaveAttribute('inert');
    expect(clearSelection).not.toHaveBeenCalled();
    expect(setSelectedNodes).not.toHaveBeenCalled();
    expect(setSelectedEdges).not.toHaveBeenCalled();

    // Erst nach Wechsel auf den Schaltplan (aktive Zeichenfläche) hebt Escape die Auswahl auf.
    fireEvent.click(screen.getByRole('button', { name: 'schaltplan' }));
    expect(screen.getByTestId('planner-canvas-surface')).not.toHaveAttribute('inert');
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      );
    });
    expect(clearSelection).toHaveBeenCalledTimes(1);
  });

  it('schließt das Handy-Bauteile-Blatt per Escape ohne Auswahlverlust und ignoriert Außenklicks', () => {
    render(<PlannerInner />);

    fireEvent.click(screen.getByTestId('mock-phone-open-catalog'));
    const sidebarSlot = screen.getByTestId('planner-sidebar-slot');
    expect(sidebarSlot.className).toContain('max-md:flex');

    setInspectorOpen.mockClear();
    setSelectedNodes.mockClear();
    setSelectedEdges.mockClear();
    clearSelection.mockClear();

    // Außenklicks dürfen in-flow Handy-Blätter nicht schließen.
    fireEvent.pointerDown(document.body);
    expect(sidebarSlot.className).toContain('max-md:flex');

    // Escape schließt nur das Katalog-Blatt und lässt die Auswahl unverändert.
    const sheetEsc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      sidebarSlot.dispatchEvent(sheetEsc);
    });
    expect(sheetEsc.defaultPrevented).toBe(true);
    expect(sidebarSlot.className).toContain('hidden md:flex');
    expect(setInspectorOpen).not.toHaveBeenCalled();
    expect(clearSelection).not.toHaveBeenCalled();
    expect(setSelectedNodes).not.toHaveBeenCalled();
    expect(setSelectedEdges).not.toHaveBeenCalled();
  });

  it('blockiert globale Canvas-Tastenkürzel und Escape-Auswahlaufhebung solange die Handy-Zeichenfläche inert ist', () => {
    const onOpenSearch = vi.fn();
    const onSaveEvent = vi.fn();
    window.addEventListener(OPEN_CANVAS_SEARCH_EVENT, onOpenSearch);
    window.addEventListener('planner-save', onSaveEvent);

    const assertShortcutsBlocked = () => {
      vi.clearAllMocks();
      onOpenSearch.mockClear();
      onSaveEvent.mockClear();

      const shortcuts: KeyboardEventInit[] = [
        { key: 'f', ctrlKey: true, cancelable: true },
        { key: 'z', ctrlKey: true, cancelable: true },
        { key: 'y', ctrlKey: true, cancelable: true },
        { key: 's', ctrlKey: true, cancelable: true },
        { key: 'd', ctrlKey: true, cancelable: true },
        { key: 'c', ctrlKey: true, cancelable: true },
        { key: 'v', ctrlKey: true, cancelable: true },
        { key: 'Delete', cancelable: true },
        { key: 'Backspace', cancelable: true },
      ];

      for (const init of shortcuts) {
        const event = new KeyboardEvent('keydown', init);
        document.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
      }

      expect(onOpenSearch).not.toHaveBeenCalled();
      expect(onSaveEvent).not.toHaveBeenCalled();
      expect(plannerState.undo).not.toHaveBeenCalled();
      expect(plannerState.redo).not.toHaveBeenCalled();
      expect(plannerState.duplicateSelected).not.toHaveBeenCalled();
      expect(plannerState.copySelected).not.toHaveBeenCalled();
      expect(plannerState.pasteClipboard).not.toHaveBeenCalled();
      expect(plannerState.deleteSelected).not.toHaveBeenCalled();
    };

    try {
      const { rerender } = render(<PlannerInner />);

      // 1. Nicht-Canvas-Handy-Ansichten (bauteile / pruefung / mehr)
      for (const tabName of ['bauteile', 'pruefung', 'mehr'] as const) {
        fireEvent.click(screen.getByRole('button', { name: tabName }));
        expect(screen.getByTestId('planner-canvas-surface')).toHaveAttribute('inert');
        assertShortcutsBlocked();

        const escEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
        document.dispatchEvent(escEvent);
        expect(clearSelection).not.toHaveBeenCalled();
        expect(setSelectedNodes).not.toHaveBeenCalled();
        expect(setSelectedEdges).not.toHaveBeenCalled();
        expect(setInspectorOpen).not.toHaveBeenCalled();
      }

      // 2. Katalog-Blatt auf dem Handy
      fireEvent.click(screen.getByRole('button', { name: 'bauteile' }));
      fireEvent.click(screen.getByTestId('mock-phone-open-catalog'));
      expect(screen.getByTestId('planner-canvas-surface')).toHaveAttribute('inert');
      assertShortcutsBlocked();

      // 3. Eigenschaften-Blatt auf dem Handy
      fireEvent.click(screen.getByRole('button', { name: 'bauteile' }));
      fireEvent.click(screen.getByTestId('mock-phone-open-detail'));
      expect(screen.getByTestId('planner-canvas-surface')).toHaveAttribute('inert');
      assertShortcutsBlocked();

      // 4. Fachwissen-Blatt auf dem Handy
      fireEvent.click(screen.getByRole('button', { name: 'schaltplan' }));
      fireEvent.click(screen.getByTestId('mock-open-expert'));
      expect(screen.getByTestId('planner-canvas-surface')).toHaveAttribute('inert');
      assertShortcutsBlocked();

      // 5. Mobiles Kabelplan-Blatt: Canvas-Kürzel bleiben blockiert, Escape schließt aber den Kabelplan.
      fireEvent.click(screen.getByRole('button', { name: 'schaltplan' }));
      plannerState.isKabelplanOpen = true;
      rerender(<PlannerInner />);
      expect(screen.getByTestId('planner-canvas-surface')).toHaveAttribute('inert');
      assertShortcutsBlocked();

      const kabelplanEsc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      document.dispatchEvent(kabelplanEsc);
      expect(kabelplanEsc.defaultPrevented).toBe(true);
      expect(setKabelplanOpen).toHaveBeenCalledWith(false);
      expect(clearSelection).not.toHaveBeenCalled();
      expect(setSelectedNodes).not.toHaveBeenCalled();
      plannerState.isKabelplanOpen = false;
      rerender(<PlannerInner />);

      // 6. Aktiver Schaltplan ohne Blatt: alle globalen Canvas-Kürzel funktionieren wieder normal.
      expect(screen.getByTestId('planner-canvas-surface')).not.toHaveAttribute('inert');
      vi.clearAllMocks();
      onOpenSearch.mockClear();
      onSaveEvent.mockClear();

      const findEvent = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true });
      act(() => {
        document.dispatchEvent(findEvent);
      });
      expect(findEvent.defaultPrevented).toBe(true);
      expect(onOpenSearch).toHaveBeenCalledTimes(1);

      const undoEvent = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true });
      document.dispatchEvent(undoEvent);
      expect(undoEvent.defaultPrevented).toBe(true);
      expect(plannerState.undo).toHaveBeenCalledTimes(1);

      const redoEvent = new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, cancelable: true });
      document.dispatchEvent(redoEvent);
      expect(redoEvent.defaultPrevented).toBe(true);
      expect(plannerState.redo).toHaveBeenCalledTimes(1);

      const saveEvent = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true });
      document.dispatchEvent(saveEvent);
      expect(saveEvent.defaultPrevented).toBe(true);
      expect(onSaveEvent).toHaveBeenCalledTimes(1);

      const dupEvent = new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, cancelable: true });
      document.dispatchEvent(dupEvent);
      expect(dupEvent.defaultPrevented).toBe(true);
      expect(plannerState.duplicateSelected).toHaveBeenCalledTimes(1);

      const copyEvent = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, cancelable: true });
      document.dispatchEvent(copyEvent);
      expect(copyEvent.defaultPrevented).toBe(true);
      expect(plannerState.copySelected).toHaveBeenCalledTimes(1);

      const pasteEvent = new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, cancelable: true });
      document.dispatchEvent(pasteEvent);
      expect(pasteEvent.defaultPrevented).toBe(true);
      expect(plannerState.pasteClipboard).toHaveBeenCalledTimes(1);

      const delEvent = new KeyboardEvent('keydown', { key: 'Delete', cancelable: true });
      act(() => {
        document.dispatchEvent(delEvent);
      });
      expect(delEvent.defaultPrevented).toBe(true);
    } finally {
      plannerState.isKabelplanOpen = false;
      window.removeEventListener(OPEN_CANVAS_SEARCH_EVENT, onOpenSearch);
      window.removeEventListener('planner-save', onSaveEvent);
    }
  });
});

describe('PlannerInner — Canvas-Shortcuts bei inerter Zeichenfläche und Escape-Reihenfolge', () => {
  const dispatchAllCanvasShortcuts = () => {
    const saveListener = vi.fn();
    window.addEventListener('planner-save', saveListener);
    try {
      const ctrlF = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true });
      const ctrlZ = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true });
      const ctrlShiftZ = new KeyboardEvent('keydown', {
        key: 'z',
        ctrlKey: true,
        shiftKey: true,
        cancelable: true,
      });
      const ctrlY = new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, cancelable: true });
      const ctrlS = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true });
      const ctrlD = new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, cancelable: true });
      const ctrlC = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, cancelable: true });
      const ctrlV = new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, cancelable: true });
      const del = new KeyboardEvent('keydown', { key: 'Delete', cancelable: true });
      const backspace = new KeyboardEvent('keydown', { key: 'Backspace', cancelable: true });

      act(() => {
        for (const ev of [ctrlF, ctrlZ, ctrlShiftZ, ctrlY, ctrlS, ctrlD, ctrlC, ctrlV, del, backspace]) {
          document.dispatchEvent(ev);
        }
      });

      return { ctrlF, saveListener };
    } finally {
      window.removeEventListener('planner-save', saveListener);
    }
  };

  beforeEach(() => {
    vi.clearAllMocks();
    viewportMock.phone = false;
    onboardingMock.hasOnboarded = true;
    onboardingMock.calculatedSolarWatts = 0;
    onboardingMock.sizingHandoff = {};
    plannerState.viewMode = 'electric';
    plannerState.planView = 'detail';
    plannerState.lastCanvasView = 'detail';
    plannerState.readOnlyShare = false;
    plannerState.isInspectorOpen = false;
    plannerState.isSidebarOpen = false;
    plannerState.isKabelplanOpen = false;
    plannerState.focusMode = false;
    plannerState.canUndo = true;
    plannerState.canRedo = true;
    plannerState.selectedNodes = [{ id: 'bat-1' }];
    plannerState.selectedEdges = [{ id: 'e-1' }];
    plannerState.nodes = [{ id: 'bat-1' }];
    plannerState.edges = [{ id: 'e-1' }];
    plannerState.clipboardNodes = [{ id: 'bat-1' }];
    plannerState.clipboardDomain = 'electric';
  });

  afterEach(() => {
    viewportMock.phone = false;
    plannerState.isKabelplanOpen = false;
    plannerState.focusMode = false;
  });

  it.each(['bauteile', 'pruefung', 'mehr'] as const)(
    'blockiert alle Canvas-Shortcuts und Escape-Auswahlaufhebung auf der Handy-Ansicht „%s“',
    (view) => {
      viewportMock.phone = true;
      render(<PlannerInner />);

      if (view !== 'bauteile') {
        fireEvent.click(screen.getByRole('button', { name: view }));
      }

      const canvasSurface = screen.getByTestId('planner-canvas-surface');
      expect(canvasSurface).toHaveAttribute('inert');
      expect(canvasSurface).toHaveAttribute('aria-hidden', 'true');
      expect(screen.getByTestId('planner-phone-header')).not.toHaveAttribute('inert');
      expect(screen.getByTestId('planner-phone-nav')).not.toHaveAttribute('inert');

      setSelectedNodes.mockClear();
      setSelectedEdges.mockClear();
      clearSelection.mockClear();
      setInspectorOpen.mockClear();

      const { ctrlF, saveListener } = dispatchAllCanvasShortcuts();

      expect(ctrlF.defaultPrevented).toBe(false);
      expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
      expect(plannerState.undo).not.toHaveBeenCalled();
      expect(plannerState.redo).not.toHaveBeenCalled();
      expect(saveListener).not.toHaveBeenCalled();
      expect(plannerState.duplicateSelected).not.toHaveBeenCalled();
      expect(plannerState.copySelected).not.toHaveBeenCalled();
      expect(plannerState.pasteClipboard).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      });
      expect(clearSelection).not.toHaveBeenCalled();
      expect(setSelectedNodes).not.toHaveBeenCalled();
      expect(setSelectedEdges).not.toHaveBeenCalled();
    }
  );

  it('blockiert Canvas-Shortcuts über offenen Handy-Blättern (Katalog, Detail, Fachwissen, Kabelplan)', () => {
    viewportMock.phone = true;
    const { rerender } = render(<PlannerInner />);

    // 1. Katalog-Blatt
    fireEvent.click(screen.getByTestId('mock-phone-open-catalog'));
    expect(screen.getByTestId('planner-canvas-surface')).toHaveAttribute('inert');
    let result = dispatchAllCanvasShortcuts();
    expect(result.ctrlF.defaultPrevented).toBe(false);
    expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
    expect(plannerState.undo).not.toHaveBeenCalled();
    expect(plannerState.duplicateSelected).not.toHaveBeenCalled();
    expect(result.saveListener).not.toHaveBeenCalled();

    // 2. Detail-Blatt (Inspector)
    fireEvent.click(screen.getByRole('button', { name: 'bauteile' }));
    fireEvent.click(screen.getByTestId('mock-phone-open-detail'));
    expect(screen.getByTestId('planner-canvas-surface')).toHaveAttribute('inert');
    result = dispatchAllCanvasShortcuts();
    expect(result.ctrlF.defaultPrevented).toBe(false);
    expect(plannerState.undo).not.toHaveBeenCalled();
    expect(plannerState.copySelected).not.toHaveBeenCalled();
    expect(plannerState.pasteClipboard).not.toHaveBeenCalled();

    // 3. Fachwissen-Blatt (ExpertPanel) auf Schaltplan-Ansicht
    fireEvent.click(screen.getByRole('button', { name: 'schaltplan' }));
    fireEvent.click(screen.getByTestId('mock-open-expert'));
    expect(screen.getByTestId('planner-canvas-surface')).toHaveAttribute('inert');
    result = dispatchAllCanvasShortcuts();
    expect(result.ctrlF.defaultPrevented).toBe(false);
    expect(plannerState.redo).not.toHaveBeenCalled();
    expect(result.saveListener).not.toHaveBeenCalled();

    // 4. Kabelplan-Blatt auf Schaltplan-Ansicht
    fireEvent.click(screen.getByRole('button', { name: 'schaltplan' }));
    plannerState.isKabelplanOpen = true;
    rerender(<PlannerInner />);
    expect(screen.getByTestId('kabelplan-drawer')).toBeInTheDocument();
    expect(screen.getByTestId('planner-canvas-surface')).toHaveAttribute('inert');
    result = dispatchAllCanvasShortcuts();
    expect(result.ctrlF.defaultPrevented).toBe(false);
    expect(plannerState.undo).not.toHaveBeenCalled();
    expect(plannerState.duplicateSelected).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('erlaubt alle Canvas-Shortcuts auf der aktiven Handy-Schaltplan-Ansicht ohne offenes Blatt', () => {
    viewportMock.phone = true;
    render(<PlannerInner />);

    fireEvent.click(screen.getByRole('button', { name: 'schaltplan' }));
    expect(screen.getByTestId('planner-canvas-surface')).not.toHaveAttribute('inert');

    const saveListener = vi.fn();
    window.addEventListener('planner-save', saveListener);
    try {
      const ctrlF = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, cancelable: true });
      act(() => {
        document.dispatchEvent(ctrlF);
      });
      expect(ctrlF.defaultPrevented).toBe(true);
      expect(screen.getByTestId('canvas-search-bar')).toBeInTheDocument();

      // Suche per Escape schließen, bevor die übrigen Shortcuts getestet werden.
      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      });
      expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();

      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, cancelable: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, cancelable: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, cancelable: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, cancelable: true }));
      });

      expect(plannerState.undo).toHaveBeenCalledTimes(1);
      expect(plannerState.redo).toHaveBeenCalledTimes(1);
      expect(saveListener).toHaveBeenCalledTimes(1);
      expect(plannerState.duplicateSelected).toHaveBeenCalledTimes(1);
      expect(plannerState.copySelected).toHaveBeenCalledTimes(1);
      expect(plannerState.pasteClipboard).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('planner-save', saveListener);
    }
  });

  it('schließt auf dem Desktop einen montierten Kabelplan-Drawer per Escape vor dem Fokusmodus und stellt Trigger-Fokus wieder her', () => {
    plannerState.isKabelplanOpen = true;
    plannerState.focusMode = true;

    const { rerender } = render(
      <div>
        <button type="button" data-testid="action-kabelplan">
          Kabelplan
        </button>
        <div data-testid="kabelplan-drawer">
          <button type="button" data-testid="mock-mounted-drawer-close">
            Schließen
          </button>
        </div>
        <PlannerInner />
      </div>
    );

    const drawerBtn = screen.getByTestId('mock-mounted-drawer-close');
    drawerBtn.focus();
    expect(drawerBtn).toHaveFocus();

    // Erstes Escape: montierter Kabelplan-Drawer schließt vor Fokusmodus und gibt Fokus an action-kabelplan zurück.
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    });
    expect(setKabelplanOpen).toHaveBeenCalledWith(false);
    expect(setFocusMode).not.toHaveBeenCalled();
    expect(screen.getByTestId('action-kabelplan')).toHaveFocus();

    // Nach dem Schließen des Drawers verlässt das nächste Escape den Fokusmodus.
    plannerState.isKabelplanOpen = false;
    rerender(
      <div>
        <button type="button" data-testid="action-kabelplan">
          Kabelplan
        </button>
        <PlannerInner />
      </div>
    );
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    });
    expect(setFocusMode).toHaveBeenCalledWith(false);
  });
});

describe('PlannerInner — Tablet-Inspector-Overlay (768–1279 px)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    viewportMock.phone = false;
    viewportMock.tablet = true;
    onboardingMock.hasOnboarded = true;
    onboardingMock.calculatedSolarWatts = 0;
    onboardingMock.sizingHandoff = {};
    plannerState.viewMode = 'electric';
    plannerState.planView = 'detail';
    plannerState.readOnlyShare = false;
    plannerState.isInspectorOpen = false;
    plannerState.isSidebarOpen = false;
    plannerState.selectedNodes = [];
    plannerState.selectedEdges = [];
    plannerState.nodes = [{ id: 'bat-1' }];
    plannerState.edges = [];
    window.matchMedia = ((query: string) => ({
      matches:
        (viewportMock.phone && query.includes('max-width: 767px')) ||
        ((viewportMock.phone || viewportMock.tablet) && query.includes('max-width: 1279px')),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  });

  afterEach(() => {
    viewportMock.phone = false;
    viewportMock.tablet = false;
  });

  it('setzt Dialog-Semantik, h2-Überschrift, inert-Isolation, Fokus-Übergabe, Escape-Schließen und Modal-Stapelung auf dem Tablet', () => {
    const { rerender } = render(
      <main id="main" tabIndex={-1}>
        <button type="button" data-testid="tablet-node-trigger">
          Batterie auswählen
        </button>
        <PlannerInner />
      </main>
    );

    const trigger = screen.getByTestId('tablet-node-trigger');
    const sidebarSlot = screen.getByTestId('planner-sidebar-slot');
    const canvasColumn = screen.getByTestId('planner-canvas-column');
    const canvasSurface = screen.getByTestId('planner-canvas-surface');
    const inspector = screen.getByTestId('inspector-panel');

    // Geschlossen: Hintergrund nicht inert, Inspector kein modaler Dialog.
    expect(sidebarSlot).not.toHaveAttribute('inert');
    expect(sidebarSlot).not.toHaveAttribute('aria-hidden');
    expect(canvasColumn).not.toHaveAttribute('inert');
    expect(canvasColumn).not.toHaveAttribute('aria-hidden');
    expect(canvasSurface).not.toHaveAttribute('inert');
    expect(inspector).not.toHaveAttribute('role', 'dialog');
    expect(inspector).not.toHaveAttribute('aria-modal');

    // Fokus auf Auslöser, dann Tablet-Inspector öffnen.
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    plannerState.selectedNodes = [{ id: 'bat-1' }];
    plannerState.isInspectorOpen = true;
    rerender(
      <main id="main" tabIndex={-1}>
        <button type="button" data-testid="tablet-node-trigger">
          Batterie auswählen
        </button>
        <PlannerInner />
      </main>
    );

    // Dialog-Semantik + sichtbare h2-Überschrift via aria-labelledby.
    const heading = screen.getByRole('heading', { level: 2, name: 'Eigenschaften' });
    expect(heading.id).toBeTruthy();
    expect(inspector).toHaveAttribute('role', 'dialog');
    expect(inspector).toHaveAttribute('aria-modal', 'true');
    expect(inspector).toHaveAttribute('tabindex', '-1');
    expect(inspector).toHaveAttribute('aria-labelledby', heading.id);
    expect(inspector).not.toHaveAttribute('aria-label');

    // Fokus landet im Inspector-Dialog, verdeckte Arbeitsbereiche sind inert + aria-hidden.
    expect(document.activeElement).toBe(inspector);
    expect(sidebarSlot).toHaveAttribute('inert');
    expect(sidebarSlot).toHaveAttribute('aria-hidden', 'true');
    expect(canvasColumn).toHaveAttribute('inert');
    expect(canvasColumn).toHaveAttribute('aria-hidden', 'true');
    expect(canvasSurface).toHaveAttribute('inert');
    expect(canvasSurface).toHaveAttribute('aria-hidden', 'true');

    // Höherer Modaldialog (z. B. ConfirmDialogHost) über dem Tablet-Inspector hat Vorrang bei Escape.
    clearSelection.mockClear();
    setInspectorOpen.mockClear();
    const topModal = document.createElement('div');
    topModal.setAttribute('role', 'dialog');
    topModal.setAttribute('aria-modal', 'true');
    document.body.appendChild(topModal);
    try {
      const modalEsc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      act(() => {
        topModal.dispatchEvent(modalEsc);
      });
      expect(modalEsc.defaultPrevented).toBe(false);
      expect(clearSelection).not.toHaveBeenCalled();
      expect(setInspectorOpen).not.toHaveBeenCalled();
    } finally {
      topModal.remove();
    }

    // Ohne höheres Modal hebt Escape die Auswahl auf und schließt den Tablet-Inspector.
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      inspector.dispatchEvent(esc);
    });
    expect(esc.defaultPrevented).toBe(true);
    expect(clearSelection).toHaveBeenCalledTimes(1);
    expect(setInspectorOpen).toHaveBeenCalledWith(false);

    // Nach dem Schließen: inert entfernt, Fokus kehrt zum Auslöser zurück.
    plannerState.selectedNodes = [];
    plannerState.isInspectorOpen = false;
    rerender(
      <main id="main" tabIndex={-1}>
        <button type="button" data-testid="tablet-node-trigger">
          Batterie auswählen
        </button>
        <PlannerInner />
      </main>
    );

    expect(sidebarSlot).not.toHaveAttribute('inert');
    expect(canvasColumn).not.toHaveAttribute('inert');
    expect(canvasSurface).not.toHaveAttribute('inert');
    expect(document.activeElement).toBe(trigger);
  });

  it('fällt beim Schließen über Backdrop oder gelöschtem Auslöser sauber auf main#main zurück', async () => {
    const { rerender } = render(
      <main id="main" tabIndex={-1}>
        <button type="button" data-testid="ephemeral-node-trigger">
          Bauteil
        </button>
        <PlannerInner />
      </main>
    );

    const ephemeralTrigger = screen.getByTestId('ephemeral-node-trigger');
    ephemeralTrigger.focus();

    plannerState.selectedNodes = [{ id: 'bat-1' }];
    plannerState.isInspectorOpen = true;
    rerender(
      <main id="main" tabIndex={-1}>
        <button type="button" data-testid="ephemeral-node-trigger">
          Bauteil
        </button>
        <PlannerInner />
      </main>
    );
    expect(document.activeElement).toBe(screen.getByTestId('inspector-panel'));

    // Auslöser wird entfernt (z. B. Bauteil gelöscht) und Inspector schließt über Backdrop.
    fireEvent.click(screen.getByTestId('inspector-backdrop'));
    expect(setInspectorOpen).toHaveBeenCalledWith(false);

    plannerState.selectedNodes = [];
    plannerState.isInspectorOpen = false;
    rerender(
      <main id="main" tabIndex={-1}>
        <PlannerInner />
      </main>
    );

    await act(async () => {
      await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));
    });
    expect(document.activeElement).toBe(document.getElementById('main'));
  });
});
