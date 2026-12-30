import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ExpertPanel } from './ExpertPanel';
import { usePlannerStore } from '../../store/usePlannerStore';
import { withSelector } from '../../test-helpers/reactflowMocks';

const defaultPlannerStoreState = {
  selectedNodes: [],
  nodes: [],
  edges: [],
};

vi.mock('next/dynamic', async () => {
  const { ExpertPanelDrawer } = await import('./ExpertPanelDrawer');
  return {
    default: () => ExpertPanelDrawer,
  };
});

vi.mock('../../store/usePlannerStore', () => ({
  usePlannerStore: vi.fn(),
}));

describe('ExpertPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders closed state by default with FAB button', () => {
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector(defaultPlannerStoreState) as typeof usePlannerStore
    );
    render(<ExpertPanel />);

    // The panel should be closed initially and show the FAB
    const toggleBtn = screen.getByRole('button', { name: /^hilfe & fachwissen.*öffnen$/i });
    expect(toggleBtn).toBeInTheDocument();
  });

  it('opens panel and displays default tip when no node is selected', () => {
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector(defaultPlannerStoreState) as typeof usePlannerStore
    );
    render(<ExpertPanel />);

    const toggleBtn = screen.getByRole('button', { name: /^hilfe & fachwissen.*öffnen$/i });
    fireEvent.click(toggleBtn);

    // Panel should now be open, showing default tip
    expect(screen.getByText('Fachwissen')).toBeInTheDocument();
    expect(screen.getByText("So funktioniert's")).toBeInTheDocument();

    fireEvent.click(screen.getByText('Was der Planer NICHT leistet (Modellgrenzen)'));
    const panelText = screen.getByTestId('expert-panel-open').textContent ?? '';
    expect(panelText).toContain('Dimensionierungs-Hilfsmittel');
    expect(panelText).not.toContain('DOM-001');
    expect(panelText).not.toContain('DOM-002');
  });

  it('lässt sich über die mobile Menüaktion öffnen, wenn das FAB ausgeblendet ist', () => {
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector(defaultPlannerStoreState) as typeof usePlannerStore
    );
    render(<ExpertPanel />);

    fireEvent(window, new Event('planner-open-expert-panel'));

    expect(screen.getByTestId('expert-panel-open')).toBeInTheDocument();
    expect(screen.getByText("So funktioniert's")).toBeInTheDocument();
  });

  it('öffnet das Panel nach Automatisch verbinden NICHT mehr von selbst (AC-O3)', () => {
    const mutableState = {
      selectedNodes: [],
      nodes: [] as Array<{ id: string; type: string; data: Record<string, unknown> }>,
      edges: [] as Array<{ id: string; source: string; target: string; data: Record<string, unknown> }>,
    };
    vi.mocked(usePlannerStore).mockImplementation(withSelector(mutableState) as typeof usePlannerStore);
    Object.assign(usePlannerStore, { getState: () => mutableState });
    render(<ExpertPanel />);

    // Vorher schob sich das Fachwissen-Blatt über die rechte Planhälfte,
    // sobald Auto-Wire fertig war (Ist-Befund 2026-11-10). Der Nutzer soll
    // das Ergebnis sehen, nicht ein zweites Panel darüber.
    fireEvent(window, new CustomEvent('planner-auto-wired', { detail: { edgeCount: 3 } }));

    expect(screen.queryByTestId('expert-panel-open')).not.toBeInTheDocument();
    expect(screen.queryByText('Automatische Verbindung abgeschlossen')).not.toBeInTheDocument();
    // Der Schalter bleibt der einzige Weg hinein.
    expect(screen.getByRole('button', { name: /^hilfe & fachwissen.*öffnen$/i })).toBeInTheDocument();
  });

  it('hält die Auto-Wire-Zusammenfassung an den Plan gebunden, auf dem sie entstand', () => {
    const mutableState = {
      selectedNodes: [] as Array<{ id: string; type: string; data: Record<string, unknown> }>,
      nodes: [] as Array<{
        id: string;
        type: string;
        position: { x: number; y: number };
        data: Record<string, unknown>;
      }>,
      edges: [] as Array<{ id: string; source: string; target: string; data: Record<string, unknown> }>,
    };
    vi.mocked(usePlannerStore).mockImplementation(withSelector(mutableState) as typeof usePlannerStore);
    Object.assign(usePlannerStore, { getState: () => mutableState });
    const { rerender } = render(<ExpertPanel />);

    // Seit AC-O3 öffnet sich das Panel nicht mehr von selbst; die
    // Zusammenfassung entsteht trotzdem und erscheint, wenn der Nutzer das
    // Fachwissen ausdrücklich öffnet.
    fireEvent(window, new CustomEvent('planner-auto-wired', { detail: { edgeCount: 3 } }));
    fireEvent(window, new Event('planner-open-expert-panel'));
    expect(screen.getByText('Automatische Verbindung abgeschlossen')).toBeInTheDocument();

    // Undo restores the graph topology; the still-open help panel must not
    // claim that the discarded proposal is the current plan.
    mutableState.edges = [{ id: 'e1', source: 'battery', target: 'consumer', data: {} }];
    rerender(<ExpertPanel />);
    expect(screen.queryByText('Automatische Verbindung abgeschlossen')).not.toBeInTheDocument();
  });

  it('shows specific knowledge when a node is selected', () => {
    const selectedState = {
      selectedNodes: [{ id: '1', type: 'battery', data: {} }],
      nodes: [],
      edges: [],
    };
    vi.mocked(usePlannerStore).mockImplementation(withSelector(selectedState) as typeof usePlannerStore);

    render(<ExpertPanel />);

    // Open the panel
    const toggleBtn = screen.getByRole('button', { name: /^hilfe & fachwissen.*öffnen$/i });
    fireEvent.click(toggleBtn);

    // Should show battery knowledge
    expect(screen.getByText('Batterie — Fachwissen')).toBeInTheDocument();
    expect(screen.getByText('LiFePO4 vs. AGM')).toBeInTheDocument();
  });

  it('calculates live recommendations for inverter', () => {
    const selectedState = {
      selectedNodes: [{ id: '1', type: 'inverter', data: { watts: 1000 } }],
      nodes: [],
      edges: [{ id: 'e1', source: '1', target: '2', data: { length: 2 } }],
    };
    vi.mocked(usePlannerStore).mockImplementation(withSelector(selectedState) as typeof usePlannerStore);

    render(<ExpertPanel />);

    // Open the panel
    const toggleBtn = screen.getByRole('button', { name: /^hilfe & fachwissen.*öffnen$/i });
    fireEvent.click(toggleBtn);

    expect(screen.getByText(/Aktuelle Empfehlung/)).toBeInTheDocument();
    expect(screen.getByText('Kabelquerschnitt')).toBeInTheDocument();
    expect(screen.getByText('Sicherung')).toBeInTheDocument();
    // I = 1000 / 12.0 / 0.85 = 98.04 A — ELE-005: Entladeschlussspannung
    // (12,8 V nominal × 0,9375) statt Nennspannung.
    expect(screen.getByText(/98,0 A/)).toBeInTheDocument();
  });

  it('calculates live recommendations for solar', () => {
    const selectedState = {
      selectedNodes: [{ id: '1', type: 'solar', data: { watts: 200 } }],
      nodes: [],
      edges: [{ id: 'e1', source: '1', target: '2', data: { length: 5 } }],
    };
    vi.mocked(usePlannerStore).mockImplementation(withSelector(selectedState) as typeof usePlannerStore);

    render(<ExpertPanel />);

    const toggleBtn = screen.getByRole('button', { name: /^hilfe & fachwissen.*öffnen$/i });
    fireEvent.click(toggleBtn);

    // I = 200 / 18 = 11.11A
    expect(screen.getByText(/11,1 A/)).toBeInTheDocument();
  });

  it('uses configured inverter efficiency (92%) for live cable current recommendation', () => {
    const selectedState = {
      selectedNodes: [{ id: '1', type: 'inverter', data: { continuousPower: 1000, efficiency: 92 } }],
      nodes: [{ id: 'b1', type: 'battery', data: { nominalVoltage: 12.8, chemistry: 'LiFePO4' } }],
      edges: [{ id: 'e1', source: 'b1', target: '1', data: { length: 2 } }],
    };
    vi.mocked(usePlannerStore).mockImplementation(withSelector(selectedState) as typeof usePlannerStore);

    render(<ExpertPanel />);

    const toggleBtn = screen.getByRole('button', { name: /^hilfe & fachwissen.*öffnen$/i });
    fireEvent.click(toggleBtn);

    // I = 1000 / (12.8 * 0.9375 * 0.92) = 90.58 A → 90,6 A
    expect(screen.getByText(/90,6 A/)).toBeInTheDocument();
  });

  it('toggles tip sections', () => {
    const selectedState = {
      selectedNodes: [{ id: '1', type: 'battery', data: {} }],
      nodes: [],
      edges: [],
    };
    vi.mocked(usePlannerStore).mockImplementation(withSelector(selectedState) as typeof usePlannerStore);

    render(<ExpertPanel />);

    const toggleBtn = screen.getByRole('button', { name: /^hilfe & fachwissen.*öffnen$/i });
    fireEvent.click(toggleBtn);

    // The first tip should be expanded by default (index 0)
    // We should see its body text
    expect(
      screen.getByText(
        'LiFePO4-Akkus dürfen zu ca. 90 % entladen werden (DoD), AGM nur ~50 %. Eine 100-Ah-LiFePO4 ersetzt damit rund 180 Ah AGM (Werte wie im Planer).'
      )
    ).toBeInTheDocument();

    // Click the second tip
    const secondTipHeading = screen.getByText('Kabelquerschnitt zur Batterie');
    fireEvent.click(secondTipHeading);

    // Should now see the second tip body
    expect(
      screen.getByText(/Die Zuleitung zur Batterie muss den maximalen Entladestrom tragen/)
    ).toBeInTheDocument();
  });

  it('M8-2: Schließen-Button ist tokenfarben, Header ist sticky', () => {
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector(defaultPlannerStoreState) as typeof usePlannerStore
    );
    render(<ExpertPanel />);
    fireEvent.click(screen.getByRole('button', { name: /^hilfe & fachwissen.*öffnen$/i }));

    const close = screen.getByTestId('expert-panel-close');
    expect(close).toBeVisible();
    expect(close).toHaveAttribute('aria-label', 'Panel schließen');
    expect(close.className).toContain('text-bone');
    expect(close.className).not.toContain('text-paper/70');
    expect(close.className).toMatch(/h-11/);
    expect(close.className).toMatch(/w-11/);

    const header = close.parentElement;
    expect(header?.className).toContain('sticky');
    expect(header?.className).toContain('bg-ink');
    expect(header?.className).toContain('text-bone');

    const panel = screen.getByTestId('expert-panel');
    expect(panel).toHaveAttribute('data-open', 'true');
    expect(panel.className).toContain('bottom-28');
    // md:bottom-20 hält das offene Panel über der Statuszeile (54 px +
    // Rand) — bottom-16 ließ es sie um 5 px schneiden (E2E `expert-panel`).
    expect(panel.className).toContain('md:bottom-20');
    expect(panel.className).not.toContain('top-16');
  });

  it('M8-2: Layout-Klassen räumen MiniMap/Statuszeile auf 375/768/1440', () => {
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector(defaultPlannerStoreState) as typeof usePlannerStore
    );
    const { rerender } = render(<ExpertPanel />);
    const closed = screen.getByTestId('expert-panel');
    expect(closed.className).toContain('right-4');
    expect(closed.className).toContain('bottom-20');
    expect(closed.className).toContain('md:bottom-16');

    fireEvent.click(screen.getByRole('button', { name: /^hilfe & fachwissen.*öffnen$/i }));
    rerender(<ExpertPanel />);
    expect(screen.getByTestId('expert-panel-open')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('expert-panel-close'));
    expect(screen.queryByTestId('expert-panel-open')).not.toBeInTheDocument();
  });

  it('exposes modal dialog semantics, traps Tab focus, and restores focus to the FAB on Escape', async () => {
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector(defaultPlannerStoreState) as typeof usePlannerStore
    );
    render(<ExpertPanel />);

    const fab = screen.getByRole('button', { name: /^hilfe & fachwissen.*öffnen$/i });
    expect(fab).toHaveAttribute('aria-haspopup', 'dialog');
    expect(fab).toHaveAttribute('aria-expanded', 'false');
    const controlsId = fab.getAttribute('aria-controls');
    expect(controlsId).toBeTruthy();

    fab.focus();
    fireEvent.click(fab);

    const dialog = screen.getByRole('dialog', { name: 'Fachwissen' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('id', controlsId);

    await waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true);
    });

    dialog.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(dialog);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Fachwissen' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^hilfe & fachwissen.*öffnen$/i })).toHaveFocus();
  });

  it('zeigt im Wasserplan Wasser-Hinweise ohne Auto-Wire-Banner, 12-V-Empfehlungskarte oder 230-V-Warnung', () => {
    const waterState = {
      viewMode: 'water' as const,
      selectedNodes: [{ id: 'pump-1', type: 'pump', data: { watts: 60 } }],
      nodes: [],
      edges: [{ id: 'e1', source: 'pump-1', target: '2', data: { length: 2 } }],
    };
    vi.mocked(usePlannerStore).mockImplementation(withSelector(waterState) as typeof usePlannerStore);
    Object.assign(usePlannerStore, { getState: () => waterState });

    render(<ExpertPanel />);
    fireEvent(window, new CustomEvent('planner-auto-wired', { detail: { edgeCount: 4 } }));
    fireEvent(window, new Event('planner-open-expert-panel'));

    expect(screen.getByTestId('expert-panel-open')).toBeInTheDocument();
    expect(screen.getByText('Wassersystem — Hilfe')).toBeInTheDocument();
    expect(screen.getByTestId('expert-water-no-check')).toHaveTextContent('Live-Plausibilitätsprüfung aktiv');
    expect(screen.getByTestId('expert-water-no-check')).toHaveTextContent('Trinkwasserhygiene');
    expect(screen.getByTestId('expert-water-no-check')).not.toHaveTextContent(
      'Der Wasserplan wird nicht fachlich geprüft'
    );
    expect(screen.queryByTestId('autowire-summary-banner')).not.toBeInTheDocument();
    expect(screen.queryByText(/Aktuelle Empfehlung/)).not.toBeInTheDocument();
    expect(screen.queryByText(/230-V-Anlagen/)).not.toBeInTheDocument();
  });

  it('rendert im phoneSheet-Modus als nicht-modales role="region"-Blatt ohne Backdrop und stellt Fokus bei Escape/Schließen wieder her', async () => {
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector(defaultPlannerStoreState) as typeof usePlannerStore
    );

    const { useState } = await import('react');
    function PhoneHarness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <nav data-testid="planner-bottom-nav">
            <button type="button" data-testid="nav-tab-bauteile" onClick={() => setOpen(false)}>
              Bauteile
            </button>
          </nav>
          {!open && (
            <button
              type="button"
              data-testid="action-help"
              onClick={() => window.dispatchEvent(new CustomEvent('planner-open-expert-panel'))}
            >
              Hilfe &amp; Fachwissen
            </button>
          )}
          <ExpertPanel open={open} onOpenChange={setOpen} phoneSheet />
        </div>
      );
    }

    render(<PhoneHarness />);

    const helpTrigger = screen.getByTestId('action-help');
    helpTrigger.focus();
    fireEvent.click(helpTrigger);

    const sheet = screen.getByTestId('expert-panel-open');
    expect(sheet).toHaveAttribute('role', 'region');
    expect(sheet).toHaveAttribute('aria-label', 'Fachwissen');
    expect(sheet).not.toHaveAttribute('aria-modal');
    expect(document.querySelector('.planner-sheet-backdrop')).toBeNull();
    expect(screen.getByTestId('planner-bottom-nav')).not.toHaveAttribute('inert');
    expect(sheet).toHaveFocus();

    // Escape closes in capture phase before document bubble listeners and restores focus to action-help.
    const bubbleEscapeSpy = vi.fn();
    const onBubbleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') bubbleEscapeSpy(event.defaultPrevented);
    };
    document.addEventListener('keydown', onBubbleKeyDown);
    try {
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      document.body.appendChild(modal);
      try {
        fireEvent.keyDown(modal, { key: 'Escape' });
        expect(screen.getByTestId('expert-panel-open')).toBeInTheDocument();
        expect(bubbleEscapeSpy).toHaveBeenCalledTimes(1);
        expect(bubbleEscapeSpy).toHaveBeenCalledWith(false);
      } finally {
        modal.remove();
      }

      bubbleEscapeSpy.mockClear();
      fireEvent.keyDown(sheet, { key: 'Escape' });
      expect(screen.queryByTestId('expert-panel-open')).not.toBeInTheDocument();
      expect(screen.getByTestId('action-help')).toHaveFocus();
      expect(bubbleEscapeSpy).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', onBubbleKeyDown);
    }

    // Close button also restores focus to action-help.
    fireEvent.click(screen.getByTestId('action-help'));
    expect(screen.getByTestId('expert-panel-open')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('expert-panel-close'));
    expect(screen.queryByTestId('expert-panel-open')).not.toBeInTheDocument();
    expect(screen.getByTestId('action-help')).toHaveFocus();

    // External close (e.g., bottom nav tab tap) closes without stealing focus to action-help.
    fireEvent.click(screen.getByTestId('action-help'));
    const bauteileTab = screen.getByTestId('nav-tab-bauteile');
    bauteileTab.focus();
    fireEvent.click(bauteileTab);
    expect(screen.queryByTestId('expert-panel-open')).not.toBeInTheDocument();
    expect(bauteileTab).toHaveFocus();
  });
});
