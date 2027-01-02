import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Edge } from '@xyflow/react';
import { CanvasSearchBar } from './CanvasSearchBar';
import { PhoneCanvasTools } from './PhoneCanvasTools';
import { CLOSE_CANVAS_SEARCH_EVENT, OPEN_CANVAS_SEARCH_EVENT } from '../utils/canvasSearch';
import { PHONE_LANDSCAPE_QUERY } from './breakpoints';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { PLANNER_DISABLED_COPY } from '../../../store/plannerCapabilities';
import type { PlannerFlowNode } from '../../../store/slices/types';
import type { Domain } from '../utils/domainFilter';

const sampleNode = (id: string): PlannerFlowNode => ({
  id,
  type: 'battery',
  position: { x: 0, y: 0 },
  data: { label: `Batterie ${id}`, capacity: 100 },
});

const sampleEdge = (id: string): Edge => ({
  id,
  source: 'n1',
  target: 'n2',
});

function renderPhoneCanvasTools() {
  return render(
    <PhoneCanvasTools
      zoomPercent={100}
      onFitView={vi.fn()}
      onOpenDetail={vi.fn()}
      activeDomains={new Set<Domain>(['DC_12V'])}
      onToggleDomain={vi.fn()}
    />
  );
}

function mockLandscapeMediaQuery(matches: boolean) {
  const original = window.matchMedia.bind(window);
  const spy = vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => {
    if (query === PHONE_LANDSCAPE_QUERY) {
      return {
        matches,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      } as unknown as MediaQueryList;
    }
    return original(query);
  });
  return spy;
}

describe('PhoneCanvasTools — WCAG 2.5.3 Label in Name', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      selectedNodes: [],
      selectedEdges: [],
      plannerMode: 'planung',
      viewMode: 'electric',
      planView: 'detail',
      focusMode: false,
    });
  });

  it('enthält den sichtbaren Text „Details“ im aria-label ohne Auswahl', () => {
    renderPhoneCanvasTools();

    const detailButton = screen.getByTestId('phone-open-detail');
    const visibleText = detailButton.textContent?.trim() ?? '';
    const ariaLabel = detailButton.getAttribute('aria-label') ?? '';

    expect(visibleText).toBe('Details');
    expect(ariaLabel).toBe('Details: Eigenschaften der Auswahl öffnen');
    expect(ariaLabel).toContain(visibleText);
  });

  it('enthält den sichtbaren Text „Details (N)“ im aria-label mit Auswahl', () => {
    usePlannerStore.setState({
      selectedNodes: [sampleNode('n1'), sampleNode('n2')],
      selectedEdges: [sampleEdge('e1')],
    });

    renderPhoneCanvasTools();

    const detailButton = screen.getByTestId('phone-open-detail');
    const visibleText = detailButton.textContent?.trim() ?? '';
    const ariaLabel = detailButton.getAttribute('aria-label') ?? '';

    expect(visibleText).toBe('Details (3)');
    expect(ariaLabel).toBe('Details (3): Eigenschaften der Auswahl öffnen');
    expect(ariaLabel).toContain(visibleText);
  });

  it('hält bei allen beschrifteten Knöpfen mit aria-label den sichtbaren Text im Namen (zugeklappt und aufgeklappt)', () => {
    usePlannerStore.setState({
      selectedNodes: [sampleNode('n1')],
      selectedEdges: [],
    });

    renderPhoneCanvasTools();

    const checkButtons = () => {
      const toolbar = screen.getByTestId('phone-canvas-toolbar');
      const buttons = Array.from(toolbar.querySelectorAll('button'));

      for (const button of buttons) {
        const ariaLabel = button.getAttribute('aria-label');
        if (!ariaLabel) continue;

        const spans = Array.from(button.querySelectorAll('span'))
          .map((span) => span.textContent?.trim() ?? '')
          .filter((text) => text.length > 0);

        if (spans.length > 0) {
          for (const spanText of spans) {
            expect(ariaLabel).toContain(spanText);
          }
          continue;
        }

        const directText = button.textContent?.trim() ?? '';
        // Symbol-only buttons (− / +) are non-text symbols, not text labels under SC 2.5.3.
        if (directText.length > 0 && /[A-Za-zÄÖÜäöüß]/.test(directText)) {
          expect(ariaLabel).toContain(directText);
        }
      }
    };

    checkButtons();
    fireEvent.click(screen.getByTestId('phone-controls-toggle'));
    expect(screen.getByTestId('phone-controls-sheet')).toBeInTheDocument();
    checkButtons();
  });
});

describe('PhoneCanvasTools — Kompakte Primärzeile & Klappblatt', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      selectedNodes: [],
      selectedEdges: [],
      plannerMode: 'planung',
      viewMode: 'electric',
      planView: 'detail',
      focusMode: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('zeigt im Hochformat zugeklappt nur Primäraktionen und die Ansichtspille und klappt das Blatt per Klick auf und zu', () => {
    renderPhoneCanvasTools();

    expect(screen.getByTestId('mobile-undo')).toBeInTheDocument();
    expect(screen.getByTestId('mobile-redo')).toBeInTheDocument();
    expect(screen.getByTestId('mobile-overview')).toBeInTheDocument();
    expect(screen.getByTestId('phone-open-detail')).toBeInTheDocument();

    const toggle = screen.getByTestId('phone-controls-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('Plan · Detail');
    expect(screen.queryByTestId('phone-controls-sheet')).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('phone-controls-sheet')).toBeInTheDocument();
    expect(screen.getByTestId('phone-viewmode-electric')).toBeInTheDocument();
    expect(screen.getByTestId('phone-viewmode-water')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Arbeitsmodus' })).toBeInTheDocument();
    expect(screen.getByTestId('plan-view-switch')).toBeInTheDocument();
    expect(screen.getByTestId('phone-zoom-out')).toBeInTheDocument();
    expect(screen.getByTestId('phone-zoom')).toBeInTheDocument();
    expect(screen.getByTestId('phone-zoom-in')).toBeInTheDocument();
    expect(screen.getByTestId('phone-focus-toggle')).toBeInTheDocument();
    expect(screen.getByTestId('planner-mode-caption')).toBeInTheDocument();
    expect(screen.getByTestId('phone-display-options')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('planner-mode-physisch'));
    fireEvent.click(screen.getByTestId('plan-view-single-line'));
    expect(toggle).toHaveTextContent('Lage · 1-Linie');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('phone-controls-sheet')).not.toBeInTheDocument();
  });

  it('schließt das Klappblatt beim Tippen außerhalb der Werkzeugzone', () => {
    render(
      <div>
        <PhoneCanvasTools
          zoomPercent={100}
          onFitView={vi.fn()}
          onOpenDetail={vi.fn()}
          activeDomains={new Set<Domain>(['DC_12V'])}
          onToggleDomain={vi.fn()}
        />
        <button type="button" data-testid="outside-target">
          Außen
        </button>
      </div>
    );

    const toggle = screen.getByTestId('phone-controls-toggle');
    fireEvent.click(toggle);
    expect(screen.getByTestId('phone-controls-sheet')).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByTestId('outside-target'));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('phone-controls-sheet')).not.toBeInTheDocument();
  });

  it('zeigt im flachen Querformat Modus- und Planansichtsumschalter sowie den Darstellungs-Auslöser direkt in der Primärzeile', () => {
    const spy = mockLandscapeMediaQuery(true);
    const { unmount } = renderPhoneCanvasTools();
    try {
      expect(screen.getByTestId('mobile-undo')).toBeInTheDocument();
      expect(screen.getByTestId('mobile-redo')).toBeInTheDocument();
      expect(screen.getByTestId('mobile-overview')).toBeInTheDocument();
      expect(screen.getByTestId('phone-open-detail')).toBeInTheDocument();
      expect(screen.getByTestId('planner-mode-pruefung')).toBeInTheDocument();
      expect(screen.getByTestId('plan-view-detail')).toBeInTheDocument();
      expect(screen.getByTestId('plan-view-single-line')).toBeInTheDocument();
      expect(screen.getByTestId('plan-view-circuits')).toBeInTheDocument();
      expect(screen.queryByTestId('phone-controls-toggle')).not.toBeInTheDocument();

      const displayToggle = screen.getByTestId('phone-display-toggle');
      expect(displayToggle).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByTestId('phone-display-options')).not.toBeInTheDocument();

      fireEvent.click(displayToggle);
      expect(displayToggle).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByTestId('phone-controls-sheet')).toBeInTheDocument();
      expect(screen.getByTestId('phone-display-options')).toBeInTheDocument();
      expect(screen.getByTestId('phone-zoom-in')).toBeInTheDocument();
      expect(screen.getByTestId('phone-focus-toggle')).toBeInTheDocument();
    } finally {
      unmount();
      spy.mockRestore();
    }
  });

  it('stellt beim Schließen per Escape den Fokus auf phone-controls-toggle (Hochformat) bzw. phone-display-toggle (Querformat) wieder her und zieht ihn bei Außenklick nicht zurück', () => {
    const { unmount } = render(
      <div>
        <PhoneCanvasTools
          zoomPercent={100}
          onFitView={vi.fn()}
          onOpenDetail={vi.fn()}
          activeDomains={new Set<Domain>(['DC_12V'])}
          onToggleDomain={vi.fn()}
        />
        <button type="button" data-testid="outside-focus-target">
          Außen
        </button>
      </div>
    );

    const portraitToggle = screen.getByTestId('phone-controls-toggle');
    fireEvent.click(portraitToggle);
    const zoomIn = screen.getByTestId('phone-zoom-in');
    zoomIn.focus();
    expect(document.activeElement).toBe(zoomIn);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('phone-controls-sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(portraitToggle);

    // Außenklick per Pointer schließt das Blatt, ohne den Fokus vom Ziel wegzuziehen.
    fireEvent.click(portraitToggle);
    const outsideTarget = screen.getByTestId('outside-focus-target');
    outsideTarget.focus();
    fireEvent.pointerDown(outsideTarget);
    expect(screen.queryByTestId('phone-controls-sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(outsideTarget);
    unmount();

    const spy = mockLandscapeMediaQuery(true);
    try {
      renderPhoneCanvasTools();
      const landscapeToggle = screen.getByTestId('phone-display-toggle');
      fireEvent.click(landscapeToggle);
      const landscapeZoomIn = screen.getByTestId('phone-zoom-in');
      landscapeZoomIn.focus();
      expect(document.activeElement).toBe(landscapeZoomIn);

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByTestId('phone-controls-sheet')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(landscapeToggle);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('PhoneCanvasTools — Stromkreise-Ansicht', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      selectedNodes: [],
      selectedEdges: [],
      plannerMode: 'planung',
      viewMode: 'electric',
      planView: 'detail',
      focusMode: false,
    });
  });

  it('blendet Canvas-Steuerelemente in der Stromkreise-Ansicht aus und behält relevante Bedienelemente', () => {
    usePlannerStore.setState({ viewMode: 'electric', planView: 'circuits' });
    renderPhoneCanvasTools();

    expect(screen.getByTestId('mobile-undo')).toBeInTheDocument();
    expect(screen.getByTestId('mobile-redo')).toBeInTheDocument();
    expect(screen.getByTestId('phone-open-detail')).toBeInTheDocument();
    const toggle = screen.getByTestId('phone-controls-toggle');
    expect(toggle).toHaveTextContent('Kreise');

    fireEvent.click(toggle);
    expect(screen.getByTestId('phone-search')).toBeInTheDocument();
    expect(screen.getByTestId('phone-viewmode-electric')).toBeInTheDocument();
    expect(screen.getByTestId('phone-viewmode-water')).toBeInTheDocument();
    expect(screen.getByTestId('plan-view-switch')).toBeInTheDocument();

    expect(screen.queryByTestId('phone-zoom-out')).not.toBeInTheDocument();
    expect(screen.queryByTestId('phone-zoom')).not.toBeInTheDocument();
    expect(screen.queryByTestId('phone-zoom-in')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mobile-overview')).not.toBeInTheDocument();
    expect(screen.queryByTestId('phone-display-toggle')).not.toBeInTheDocument();
    expect(screen.queryByTestId('phone-display-options')).not.toBeInTheDocument();
    expect(screen.queryByTestId('phone-focus-toggle')).not.toBeInTheDocument();
    expect(screen.queryByTestId('planner-mode-caption')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Arbeitsmodus' })).not.toBeInTheDocument();
  });

  it('zeigt alle Canvas-Steuerelemente in Detailplan und Einlinien, blendet elektrische Darstellungsoptionen aber im Wasserplan aus', () => {
    for (const state of [
      { viewMode: 'electric' as const, planView: 'detail' as const },
      { viewMode: 'electric' as const, planView: 'single-line' as const },
    ]) {
      usePlannerStore.setState(state);
      const { unmount } = renderPhoneCanvasTools();

      expect(screen.getByTestId('mobile-overview')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('phone-controls-toggle'));
      expect(screen.getByTestId('phone-zoom-out')).toBeInTheDocument();
      expect(screen.getByTestId('phone-zoom')).toBeInTheDocument();
      expect(screen.getByTestId('phone-zoom-in')).toBeInTheDocument();
      expect(screen.getByTestId('phone-display-options')).toBeInTheDocument();
      expect(screen.getByTestId('planner-mode-caption')).toBeInTheDocument();
      expect(screen.getByRole('group', { name: 'Arbeitsmodus' })).toBeInTheDocument();
      unmount();
    }

    usePlannerStore.setState({ viewMode: 'electric', planView: 'detail' });
    const { rerender } = renderPhoneCanvasTools();
    fireEvent.click(screen.getByTestId('phone-controls-toggle'));
    expect(screen.getByTestId('phone-display-options')).toBeInTheDocument();

    act(() => {
      usePlannerStore.setState({ viewMode: 'water', planView: 'circuits' });
    });
    rerender(
      <PhoneCanvasTools
        zoomPercent={100}
        onFitView={vi.fn()}
        onOpenDetail={vi.fn()}
        activeDomains={new Set<Domain>(['DC_12V'])}
        onToggleDomain={vi.fn()}
      />
    );

    expect(screen.getByTestId('phone-controls-toggle')).toHaveTextContent('Wasser');
    expect(screen.getByTestId('phone-zoom-out')).toBeInTheDocument();
    expect(screen.getByTestId('phone-zoom')).toBeInTheDocument();
    expect(screen.getByTestId('phone-zoom-in')).toBeInTheDocument();
    expect(screen.getByTestId('mobile-overview')).toBeInTheDocument();
    expect(screen.queryByTestId('phone-display-toggle')).not.toBeInTheDocument();
    expect(screen.queryByTestId('phone-display-options')).not.toBeInTheDocument();
    expect(screen.queryByTestId('planner-mode-caption')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Arbeitsmodus' })).not.toBeInTheDocument();

    act(() => {
      usePlannerStore.setState({ viewMode: 'electric', planView: 'detail' });
    });
    rerender(
      <PhoneCanvasTools
        zoomPercent={100}
        onFitView={vi.fn()}
        onOpenDetail={vi.fn()}
        activeDomains={new Set<Domain>(['DC_12V'])}
        onToggleDomain={vi.fn()}
      />
    );
    expect(screen.getByTestId('phone-display-options')).toBeInTheDocument();
    expect(screen.getByTestId('planner-mode-caption')).toBeInTheDocument();
  });

  it('setzt explizite Overflow-Attribute und blendet Scroll-Hinweis ein, wenn die Leiste waagerecht überläuft', () => {
    renderPhoneCanvasTools();
    const toolbar = screen.getByTestId('phone-canvas-toolbar');
    expect(toolbar).toHaveAttribute('data-overflow-left', 'false');
    expect(toolbar).toHaveAttribute('data-overflow-right', 'false');
    expect(screen.queryByTestId('phone-toolbar-scroll-right')).not.toBeInTheDocument();

    Object.defineProperty(toolbar, 'clientWidth', { value: 400, configurable: true });
    Object.defineProperty(toolbar, 'scrollWidth', { value: 900, configurable: true });
    Object.defineProperty(toolbar, 'scrollLeft', { value: 0, writable: true, configurable: true });

    fireEvent(window, new Event('resize'));
    expect(toolbar).toHaveAttribute('data-overflow-right', 'true');
    expect(screen.getByTestId('phone-toolbar-scroll-right')).toBeInTheDocument();
  });

  it('deaktiviert Rückgängig und Wiederholen im schreibgeschützten Modus trotz Historie', () => {
    usePlannerStore.setState({
      readOnlyShare: true,
      canUndo: true,
      canRedo: true,
    });
    renderPhoneCanvasTools();

    expect(screen.getByTestId('mobile-undo')).toBeDisabled();
    expect(screen.getByTestId('mobile-redo')).toBeDisabled();

    usePlannerStore.setState({ readOnlyShare: false, canUndo: false, canRedo: false });
  });

  it('bietet einen 44×44-px-Suchknopf im Klappblatt (Hochformat) und in der Primärzeile (Querformat) und löst OPEN_CANVAS_SEARCH_EVENT aus', () => {
    const searchSpy = vi.fn();
    window.addEventListener(OPEN_CANVAS_SEARCH_EVENT, searchSpy);
    try {
      const { unmount } = renderPhoneCanvasTools();
      fireEvent.click(screen.getByTestId('phone-controls-toggle'));
      const searchButton = screen.getByTestId('phone-search');
      expect(searchButton).toHaveAttribute('aria-label', 'Im Plan suchen');
      expect(searchButton.className).toContain('min-h-11');
      expect(searchButton.className).toContain('min-w-11');

      fireEvent.click(searchButton);
      expect(searchSpy).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('phone-controls-sheet')).not.toBeInTheDocument();
      unmount();

      const spy = mockLandscapeMediaQuery(true);
      try {
        renderPhoneCanvasTools();
        const landscapeSearch = screen.getByTestId('phone-search');
        fireEvent.click(landscapeSearch);
        expect(searchSpy).toHaveBeenCalledTimes(2);
      } finally {
        spy.mockRestore();
      }
    } finally {
      window.removeEventListener(OPEN_CANVAS_SEARCH_EVENT, searchSpy);
    }
  });

  it('schaltet die Suche über phone-search zwischen OPEN_CANVAS_SEARCH_EVENT und CLOSE_CANVAS_SEARCH_EVENT um und schließt das Blatt', () => {
    const openSpy = vi.fn();
    const closeSpy = vi.fn();
    window.addEventListener(OPEN_CANVAS_SEARCH_EVENT, openSpy);
    window.addEventListener(CLOSE_CANVAS_SEARCH_EVENT, closeSpy);
    try {
      // Querformat: phone-search liegt dauerhaft in der Primärzeile und schaltet CanvasSearchBar auf und zu.
      const spy = mockLandscapeMediaQuery(true);
      try {
        const { unmount } = render(
          <div>
            <PhoneCanvasTools
              zoomPercent={100}
              onFitView={vi.fn()}
              onOpenDetail={vi.fn()}
              activeDomains={new Set<Domain>(['DC_12V'])}
              onToggleDomain={vi.fn()}
            />
            <CanvasSearchBar variant="slot" />
          </div>
        );

        const searchButton = screen.getByTestId('phone-search');
        expect(searchButton).toHaveAttribute('aria-pressed', 'false');
        expect(searchButton.className).not.toContain('cad-btn--active');

        fireEvent.click(searchButton);
        expect(openSpy).toHaveBeenCalledTimes(1);
        expect(closeSpy).toHaveBeenCalledTimes(0);
        expect(screen.getByTestId('canvas-search-bar')).toBeInTheDocument();
        expect(searchButton).toHaveAttribute('aria-pressed', 'true');
        expect(searchButton.className).toContain('cad-btn--active');

        fireEvent.click(searchButton);
        expect(openSpy).toHaveBeenCalledTimes(1);
        expect(closeSpy).toHaveBeenCalledTimes(1);
        expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
        expect(searchButton).toHaveAttribute('aria-pressed', 'false');
        expect(searchButton.className).not.toContain('cad-btn--active');
        unmount();
      } finally {
        spy.mockRestore();
      }

      // Hochformat: bei bereits geöffneter Suche sendet phone-search CLOSE_CANVAS_SEARCH_EVENT und schließt das Blatt.
      usePlannerStore.setState({ isCanvasSearchOpen: true });
      const { unmount: unmountPortrait } = renderPhoneCanvasTools();
      fireEvent.click(screen.getByTestId('phone-controls-toggle'));
      const portraitSearch = screen.getByTestId('phone-search');
      expect(portraitSearch).toHaveAttribute('aria-pressed', 'true');
      expect(portraitSearch.className).toContain('cad-btn--active');

      // `toggleSheet` sendet bereits 1× CLOSE_CANVAS_SEARCH_EVENT; danach erneut Zustand offen simulieren.
      closeSpy.mockClear();
      usePlannerStore.setState({ isCanvasSearchOpen: true });
      fireEvent.click(portraitSearch);
      expect(closeSpy).toHaveBeenCalledTimes(1);
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('phone-controls-sheet')).not.toBeInTheDocument();
      unmountPortrait();
    } finally {
      usePlannerStore.setState({ isCanvasSearchOpen: false });
      window.removeEventListener(OPEN_CANVAS_SEARCH_EVENT, openSpy);
      window.removeEventListener(CLOSE_CANVAS_SEARCH_EVENT, closeSpy);
    }
  });

  it('sperrt Hauptstromkreis in der Einlinien-Ansicht und nennt Detailplan in der Moduszeile', () => {
    usePlannerStore.setState({
      viewMode: 'electric',
      planView: 'single-line',
      readOnlyShare: false,
      backboneGrouping: true,
    });
    renderPhoneCanvasTools();

    expect(screen.getByTestId('mobile-overview')).not.toBeDisabled();
    fireEvent.click(screen.getByTestId('phone-controls-toggle'));

    expect(screen.getByTestId('planner-mode-caption')).toHaveTextContent('Detailplan');
    expect(screen.getByTestId('phone-zoom-in')).not.toBeDisabled();
    expect(screen.getByTestId('phone-zoom-out')).not.toBeDisabled();
    expect(screen.getByTestId('plan-view-switch')).toBeInTheDocument();

    const displayOptions = screen.getByTestId('phone-display-options');
    const backboneBtn = screen.getByRole('button', { name: /Hauptstromkreis/ });
    expect(backboneBtn).toBeDisabled();
    expect(backboneBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.detailPlanOnlyReason);
    expect(backboneBtn).toHaveAttribute(
      'aria-label',
      `Hauptstromkreis — ${PLANNER_DISABLED_COPY.detailPlanOnlyReason}`
    );
    expect(displayOptions).toHaveTextContent(PLANNER_DISABLED_COPY.detailPlanOnlyReason);

    fireEvent.click(backboneBtn);
    expect(usePlannerStore.getState().backboneGrouping).toBe(true);
    expect(screen.getByRole('button', { name: '12V' })).not.toBeDisabled();
  });

  it('zeigt im schreibgeschützten Teilen-Modus den Schreibschutz-Hinweis statt des Detailplan-Hinweises für Hauptstromkreis', () => {
    for (const planView of ['detail', 'single-line'] as const) {
      usePlannerStore.setState({
        viewMode: 'electric',
        planView,
        readOnlyShare: true,
        backboneGrouping: true,
      });
      const { unmount } = renderPhoneCanvasTools();

      fireEvent.click(screen.getByTestId('phone-controls-toggle'));

      const backboneBtn = screen.getByRole('button', { name: /Hauptstromkreis/ });
      expect(backboneBtn).toBeDisabled();
      expect(backboneBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.readOnlyReason);
      expect(backboneBtn).toHaveAttribute(
        'aria-label',
        `Hauptstromkreis — ${PLANNER_DISABLED_COPY.readOnlyReason}`
      );
      expect(screen.getByTestId('backbone-grouping-disabled-note')).toHaveTextContent(
        PLANNER_DISABLED_COPY.readOnlyReason
      );
      expect(screen.getByTestId('backbone-grouping-disabled-note')).not.toHaveTextContent(
        PLANNER_DISABLED_COPY.detailPlanOnlyReason
      );

      fireEvent.click(backboneBtn);
      expect(usePlannerStore.getState().backboneGrouping).toBe(true);
      unmount();
    }

    usePlannerStore.setState({ readOnlyShare: false, planView: 'detail' });
  });
});

describe('PhoneCanvasTools — gegenseitiger Ausschluss mit Canvas-Suche & Escape-Priorität', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      selectedNodes: [],
      selectedEdges: [],
      plannerMode: 'planung',
      viewMode: 'electric',
      planView: 'detail',
      focusMode: false,
      isCanvasSearchOpen: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sendet CLOSE_CANVAS_SEARCH_EVENT beim Öffnen über phone-controls-toggle (Hochformat) und phone-display-toggle (Querformat), nicht aber beim Schließen', () => {
    const closeSpy = vi.fn();
    window.addEventListener(CLOSE_CANVAS_SEARCH_EVENT, closeSpy);
    try {
      const { unmount } = render(
        <div>
          <PhoneCanvasTools
            zoomPercent={100}
            onFitView={vi.fn()}
            onOpenDetail={vi.fn()}
            activeDomains={new Set<Domain>(['DC_12V'])}
            onToggleDomain={vi.fn()}
          />
          <CanvasSearchBar variant="slot" />
        </div>
      );

      act(() => {
        window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
      });
      expect(screen.getByTestId('canvas-search-bar')).toBeInTheDocument();

      const portraitToggle = screen.getByTestId('phone-controls-toggle');
      fireEvent.click(portraitToggle);
      expect(closeSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('phone-controls-sheet')).toBeInTheDocument();
      expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();

      // Schließen des Blatts löst keinen weiteren CLOSE_CANVAS_SEARCH_EVENT aus.
      fireEvent.click(portraitToggle);
      expect(closeSpy).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('phone-controls-sheet')).not.toBeInTheDocument();
      unmount();

      const spy = mockLandscapeMediaQuery(true);
      try {
        render(
          <div>
            <PhoneCanvasTools
              zoomPercent={100}
              onFitView={vi.fn()}
              onOpenDetail={vi.fn()}
              activeDomains={new Set<Domain>(['DC_12V'])}
              onToggleDomain={vi.fn()}
            />
            <CanvasSearchBar variant="slot" />
          </div>
        );

        act(() => {
          window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
        });
        expect(screen.getByTestId('canvas-search-bar')).toBeInTheDocument();

        const landscapeToggle = screen.getByTestId('phone-display-toggle');
        fireEvent.click(landscapeToggle);
        expect(closeSpy).toHaveBeenCalledTimes(2);
        expect(screen.getByTestId('phone-controls-sheet')).toBeInTheDocument();
        expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();

        fireEvent.click(landscapeToggle);
        expect(closeSpy).toHaveBeenCalledTimes(2);
        expect(screen.queryByTestId('phone-controls-sheet')).not.toBeInTheDocument();
      } finally {
        spy.mockRestore();
      }
    } finally {
      window.removeEventListener(CLOSE_CANVAS_SEARCH_EVENT, closeSpy);
    }
  });

  it('schließt das geöffnete Klappblatt bei externem OPEN_CANVAS_SEARCH_EVENT und fokussiert das Suchfeld', async () => {
    const { unmount } = render(
      <div>
        <PhoneCanvasTools
          zoomPercent={100}
          onFitView={vi.fn()}
          onOpenDetail={vi.fn()}
          activeDomains={new Set<Domain>(['DC_12V'])}
          onToggleDomain={vi.fn()}
        />
        <CanvasSearchBar variant="slot" />
      </div>
    );

    fireEvent.click(screen.getByTestId('phone-controls-toggle'));
    expect(screen.getByTestId('phone-controls-sheet')).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });
    expect(screen.queryByTestId('phone-controls-sheet')).not.toBeInTheDocument();
    const searchInput = await screen.findByTestId('canvas-search-input');
    await waitFor(() => {
      expect(searchInput).toHaveFocus();
    });
    unmount();

    const spy = mockLandscapeMediaQuery(true);
    try {
      render(
        <div>
          <PhoneCanvasTools
            zoomPercent={100}
            onFitView={vi.fn()}
            onOpenDetail={vi.fn()}
            activeDomains={new Set<Domain>(['DC_12V'])}
            onToggleDomain={vi.fn()}
          />
          <CanvasSearchBar variant="slot" />
        </div>
      );

      fireEvent.click(screen.getByTestId('phone-display-toggle'));
      expect(screen.getByTestId('phone-controls-sheet')).toBeInTheDocument();

      act(() => {
        window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
      });
      expect(screen.queryByTestId('phone-controls-sheet')).not.toBeInTheDocument();
      const landscapeInput = await screen.findByTestId('canvas-search-input');
      await waitFor(() => {
        expect(landscapeInput).toHaveFocus();
      });
    } finally {
      spy.mockRestore();
    }
  });

  it('fängt Escape im Capture-Phase-Listener ab, verhindert Weiterleitung und lässt Modaldialogen Vorrang', () => {
    const bubbleListener = vi.fn();
    document.body.addEventListener('keydown', bubbleListener);
    try {
      renderPhoneCanvasTools();
      fireEvent.click(screen.getByTestId('phone-controls-toggle'));
      expect(screen.getByTestId('phone-controls-sheet')).toBeInTheDocument();

      // Bei offenem Modaldialog bleibt das Blatt unberührt und Escape unverändert.
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      document.body.appendChild(dialog);
      try {
        const modalEsc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        document.body.dispatchEvent(modalEsc);
        expect(modalEsc.defaultPrevented).toBe(false);
        expect(screen.getByTestId('phone-controls-sheet')).toBeInTheDocument();
      } finally {
        dialog.remove();
      }

      bubbleListener.mockClear();
      const escEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      act(() => {
        document.body.dispatchEvent(escEvent);
      });
      expect(escEvent.defaultPrevented).toBe(true);
      expect(bubbleListener).not.toHaveBeenCalled();
      expect(screen.queryByTestId('phone-controls-sheet')).not.toBeInTheDocument();
    } finally {
      document.body.removeEventListener('keydown', bubbleListener);
    }
  });
});

describe('PhoneCanvasTools — Bereichs-Tablist (WCAG 4.1.2 / 2.1.1)', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      selectedNodes: [],
      selectedEdges: [],
      plannerMode: 'planung',
      viewMode: 'electric',
      planView: 'detail',
      focusMode: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('verdrahtet aria-controls, roving tabIndex, Tastaturnavigation und onActiveDomainTabIdChange im Klappblatt', () => {
    const onActiveDomainTabIdChange = vi.fn();
    render(
      <PhoneCanvasTools
        zoomPercent={100}
        onFitView={vi.fn()}
        onOpenDetail={vi.fn()}
        activeDomains={new Set<Domain>(['DC_12V'])}
        onToggleDomain={vi.fn()}
        domainPanelId="planner-canvas-panel"
        onActiveDomainTabIdChange={onActiveDomainTabIdChange}
      />
    );

    // Zugeklappt im Hochformat: keine Bereichs-Tablist montiert, kein verwaistes aria-labelledby.
    expect(onActiveDomainTabIdChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('phone-controls-toggle'));
    const electricTab = screen.getByTestId('phone-viewmode-electric');
    const waterTab = screen.getByTestId('phone-viewmode-water');

    expect(electricTab).toHaveAttribute('aria-selected', 'true');
    expect(electricTab).toHaveAttribute('tabindex', '0');
    expect(electricTab).toHaveAttribute('aria-controls', 'planner-canvas-panel');
    expect(waterTab).toHaveAttribute('aria-selected', 'false');
    expect(waterTab).toHaveAttribute('tabindex', '-1');
    expect(waterTab).toHaveAttribute('aria-controls', 'planner-canvas-panel');
    expect(onActiveDomainTabIdChange).toHaveBeenLastCalledWith(electricTab.id);

    electricTab.focus();
    fireEvent.keyDown(electricTab, { key: 'ArrowRight' });
    expect(usePlannerStore.getState().viewMode).toBe('water');
    expect(waterTab).toHaveFocus();
    expect(waterTab).toHaveAttribute('tabindex', '0');
    expect(electricTab).toHaveAttribute('tabindex', '-1');
    expect(onActiveDomainTabIdChange).toHaveBeenLastCalledWith(waterTab.id);

    fireEvent.keyDown(waterTab, { key: 'ArrowLeft' });
    expect(usePlannerStore.getState().viewMode).toBe('electric');
    expect(electricTab).toHaveFocus();

    fireEvent.keyDown(electricTab, { key: 'End' });
    expect(usePlannerStore.getState().viewMode).toBe('water');
    expect(waterTab).toHaveFocus();

    fireEvent.keyDown(waterTab, { key: 'Home' });
    expect(usePlannerStore.getState().viewMode).toBe('electric');
    expect(electricTab).toHaveFocus();

    // Schließen des Klappblatts meldet null zurück.
    fireEvent.click(screen.getByTestId('phone-controls-toggle'));
    expect(onActiveDomainTabIdChange).toHaveBeenLastCalledWith(null);
  });

  it('verdrahtet die Bereichs-Tablist auch in der Querformat-Primärzeile ohne doppelte IDs', () => {
    const spy = mockLandscapeMediaQuery(true);
    const onActiveDomainTabIdChange = vi.fn();
    usePlannerStore.setState({ viewMode: 'water', planView: 'detail' });
    try {
      render(
        <PhoneCanvasTools
          zoomPercent={100}
          onFitView={vi.fn()}
          onOpenDetail={vi.fn()}
          activeDomains={new Set<Domain>(['DC_12V'])}
          onToggleDomain={vi.fn()}
          domainPanelId="planner-canvas-panel"
          onActiveDomainTabIdChange={onActiveDomainTabIdChange}
        />
      );

      const electricTab = screen.getByTestId('phone-viewmode-electric');
      const waterTab = screen.getByTestId('phone-viewmode-water');
      expect(waterTab).toHaveAttribute('tabindex', '0');
      expect(electricTab).toHaveAttribute('tabindex', '-1');
      expect(waterTab).toHaveAttribute('aria-controls', 'planner-canvas-panel');
      expect(onActiveDomainTabIdChange).toHaveBeenLastCalledWith(waterTab.id);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('PhoneCanvasTools — Zentrale Sperrbegründungen (title)', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      selectedNodes: [],
      selectedEdges: [],
      plannerMode: 'planung',
      viewMode: 'electric',
      planView: 'detail',
      focusMode: false,
      readOnlyShare: false,
      canUndo: false,
      canRedo: false,
    });
  });

  it('setzt title auf mobile-undo, mobile-redo und phone-open-detail bei leerer Historie bzw. Auswahl und entfernt ihn im aktiven Zustand', () => {
    const { rerender } = renderPhoneCanvasTools();

    const undoBtn = screen.getByTestId('mobile-undo');
    const redoBtn = screen.getByTestId('mobile-redo');
    const detailBtn = screen.getByTestId('phone-open-detail');

    expect(undoBtn).toBeDisabled();
    expect(undoBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.noUndoReason);
    expect(redoBtn).toBeDisabled();
    expect(redoBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.noRedoReason);
    expect(detailBtn).toBeDisabled();
    expect(detailBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.noSelectionReason);
    expect(detailBtn).toHaveAttribute('aria-label', 'Details: Eigenschaften der Auswahl öffnen');

    act(() => {
      usePlannerStore.setState({
        canUndo: true,
        canRedo: true,
        selectedNodes: [sampleNode('n1')],
      });
    });
    rerender(
      <PhoneCanvasTools
        zoomPercent={100}
        onFitView={vi.fn()}
        onOpenDetail={vi.fn()}
        activeDomains={new Set<Domain>(['DC_12V'])}
        onToggleDomain={vi.fn()}
      />
    );

    expect(undoBtn).not.toBeDisabled();
    expect(undoBtn).not.toHaveAttribute('title');
    expect(redoBtn).not.toBeDisabled();
    expect(redoBtn).not.toHaveAttribute('title');
    expect(detailBtn).not.toBeDisabled();
    expect(detailBtn).not.toHaveAttribute('title');
    expect(detailBtn).toHaveAttribute('aria-label', 'Details (1): Eigenschaften der Auswahl öffnen');
  });

  it('zeigt im schreibgeschützten Modus Schreibschutz-title auf Undo/Redo, behält aber Auswahl-title auf phone-open-detail (auch in Einlinien-Ansicht)', () => {
    for (const planView of ['detail', 'single-line', 'circuits'] as const) {
      usePlannerStore.setState({
        readOnlyShare: true,
        viewMode: 'electric',
        planView,
        canUndo: true,
        canRedo: false,
        selectedNodes: [],
        selectedEdges: [],
      });

      const { unmount } = renderPhoneCanvasTools();

      const undoBtn = screen.getByTestId('mobile-undo');
      const redoBtn = screen.getByTestId('mobile-redo');
      const detailBtn = screen.getByTestId('phone-open-detail');

      expect(undoBtn).toBeDisabled();
      expect(undoBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.readOnlyReason);
      expect(redoBtn).toBeDisabled();
      expect(redoBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.readOnlyReason);
      expect(detailBtn).toBeDisabled();
      expect(detailBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.noSelectionReason);
      expect(detailBtn).toHaveAttribute('aria-label', 'Details: Eigenschaften der Auswahl öffnen');

      unmount();
    }
  });
});
