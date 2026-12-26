/**
 * M7-3: Statuszeile — Zoom/umfang aus Store, Koordinaten direkt im DOM
 * (kein Re-render pro Maus-Bewegung).
 */
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

const screenToFlowPosition = vi.fn((p: { x: number; y: number }) => ({ x: p.x * 2, y: p.y * 2 }));
vi.mock('@xyflow/react', () => ({
  useReactFlow: () => ({ screenToFlowPosition }),
}));

import { usePlannerStore } from '../../../store/usePlannerStore';
import { PlannerValidationProvider, aggregateFindings } from '../hooks/usePlannerValidation';
import { PlannerStatusBar } from './PlannerStatusBar';

describe('PlannerStatusBar', () => {
  it('zeigt Zoom in Prozent und den Planumfang', () => {
    render(<PlannerStatusBar zoom={1.25} />);
    expect(screen.getByText('Zoom 125 %')).toBeInTheDocument();
    expect(
      screen.getByText(
        `${usePlannerStore.getState().nodes.length} Bauteile · ${usePlannerStore.getState().edges.length} Leitungen`
      )
    ).toBeInTheDocument();
  });

  it('schreibt Cursor-Koordinaten ohne Re-render in den DOM', () => {
    const { container } = render(<PlannerStatusBar zoom={1} />);
    const coords = container.querySelector('.planner-statusbar span');
    expect(coords?.textContent).toBe('x — · y —');
    // Handler liest clientX/clientY des Pointermove — ein MouseEvent mit
    // koordinierter Type-Konstruktion ist in jsdom der zuverlässige Weg.
    fireEvent(window, new MouseEvent('pointermove', { clientX: 21, clientY: -4 }));
    expect(coords?.textContent).toBe('x 42 · y -8');
    expect(screenToFlowPosition).toHaveBeenCalled();
  });

  it('ist für Screen-Reader stumm (aria-hidden)', () => {
    const { container } = render(<PlannerStatusBar zoom={1} />);
    expect(container.querySelector('.planner-statusbar')).toHaveAttribute('aria-hidden', 'true');
  });

  it('schreibt Singular bei genau einem Bauteil, einer Leitung und einer Warnung', () => {
    // UI-Audit 2026-10-24: „1 Bauteile · 1 Leitungen“ und „1 Warnungen“.
    const prev = usePlannerStore.getState();
    try {
      act(() => {
        usePlannerStore.setState({
          viewMode: 'electric',
          nodes: [
            {
              id: 'battery-1',
              type: 'battery',
              position: { x: 0, y: 0 },
              data: { label: 'Batterie', role: 'house', nominalVoltage: 12 },
            },
          ] as never,
          edges: [{ id: 'edge-1', source: 'battery-1', target: 'battery-1', data: {} }] as never,
          plannerErrors: [{ severity: 'warning', message: 'Testbefund' }] as never,
        });
      });
      const { unmount } = render(<PlannerStatusBar zoom={1} />);
      expect(screen.getByText('1 Bauteil · 1 Leitung')).toBeInTheDocument();
      expect(screen.getByText(/^1 Warnung/)).toBeInTheDocument();
      unmount();
    } finally {
      act(() => {
        usePlannerStore.setState({
          nodes: prev.nodes,
          edges: prev.edges,
          plannerErrors: prev.plannerErrors,
          viewMode: prev.viewMode,
        });
      });
    }
  });

  it('nennt reine Datenlücken nicht „Warnungen“, sondern „Keine Fehler · Hinweis“', () => {
    const prev = usePlannerStore.getState();
    try {
      act(() => {
        usePlannerStore.setState({
          viewMode: 'electric',
          plannerErrors: [{ severity: 'info', message: 'Datenlücke' }] as never,
        });
      });
      const { container, unmount } = render(<PlannerStatusBar zoom={1} />);
      const statusbar = container.querySelector('.planner-statusbar');
      expect(statusbar?.textContent).toContain('Keine Fehler');
      expect(statusbar?.textContent).toContain('1 Hinweis');
      expect(statusbar?.textContent).not.toContain('Warnung');
      unmount();
    } finally {
      act(() => {
        usePlannerStore.setState({
          plannerErrors: prev.plannerErrors,
          viewMode: prev.viewMode,
        });
      });
    }
  });

  it('M9: zeigt in einem 24-V-Aufbau „24 V / 230 V“ statt fest „12 V / 230 V“', () => {
    const prevNodes = usePlannerStore.getState().nodes;
    try {
      act(() => {
        usePlannerStore.setState({
          viewMode: 'electric',
          nodes: [
            {
              id: 'starter',
              type: 'battery',
              position: { x: 0, y: 0 },
              data: { label: 'Starterbatterie', role: 'starter', nominalVoltage: 12 },
            },
            {
              id: 'house',
              type: 'battery',
              position: { x: 200, y: 0 },
              data: { label: 'Aufbaubatterie', role: 'house', nominalVoltage: 24 },
            },
          ] as never,
        });
      });
      const { unmount } = render(<PlannerStatusBar zoom={1} />);
      expect(screen.getByText('24 V / 230 V')).toBeInTheDocument();
      unmount();
    } finally {
      act(() => {
        usePlannerStore.setState({ nodes: prevNodes });
      });
    }
  });
});

/**
 * AUD-019 — der Wasserplan darf keine Prüfaussage bekommen.
 *
 * Die Statusleiste zeigte im Wassermodus „Keine Fehler" — berechnet aus den
 * ELEKTRIK-Warnungen. Das ist eine positive Sicherheitsaussage über einen
 * Bereich, den die Engine nicht prüft (nur TOPO-005, die Brücke zwischen
 * Elektrik und Fluidik). Jetzt steht dort ausdrücklich „keine Prüfung".
 */
describe('PlannerStatusBar — Wassermodus Hydraulik-Statuszeile', () => {
  it('zeigt im Wassermodus Hydraulik-Zusammenfassung statt Elektrik-Status', () => {
    const prev = usePlannerStore.getState();
    act(() => {
      usePlannerStore.setState({
        viewMode: 'water',
        waterNodes: [
          {
            id: 'fw',
            type: 'freshWaterTank',
            position: { x: 0, y: 0 },
            data: { label: 'Frischwasser', capacityLiters: 100 },
          },
          {
            id: 'gw',
            type: 'grayWaterTank',
            position: { x: 200, y: 0 },
            data: { label: 'Grauwasser', capacityLiters: 80 },
          },
          {
            id: 'b1',
            type: 'boiler',
            position: { x: 300, y: 0 },
            data: { label: 'Boiler', boilerVolumeLiters: 10, maxPressureBar: 2.8 },
          },
          {
            id: 'fd',
            type: 'frostDrain',
            position: { x: 400, y: 0 },
            data: { label: 'FrostControl', frostDrainProtected: true },
          },
        ] as never,
        waterEdges: [],
      });
    });
    try {
      render(<PlannerStatusBar zoom={1} />);
      const summary = screen.getByTestId('statusbar-water-summary');
      expect(summary).toHaveTextContent('Tankverhältnis 80 % (OK)');
      expect(summary).toHaveTextContent('Frostschutzventil OK');
      expect(screen.queryByText('Keine Fehler')).not.toBeInTheDocument();
    } finally {
      act(() => {
        usePlannerStore.setState({
          viewMode: prev.viewMode,
          waterNodes: prev.waterNodes,
          waterEdges: prev.waterEdges,
        });
      });
    }
  });

  it('behält die echte Prüfaussage im Elektrikmodus', () => {
    const previous = usePlannerStore.getState().viewMode;
    act(() => {
      usePlannerStore.setState({ viewMode: 'electric' });
    });
    try {
      render(<PlannerStatusBar zoom={1} />);
      expect(screen.queryByTestId('statusbar-water-summary')).not.toBeInTheDocument();
    } finally {
      act(() => {
        usePlannerStore.setState({ viewMode: previous });
      });
    }
  });

  it('liest Befundzahlen im Elektrikmodus direkt aus dem zentralen PlannerValidationProvider', () => {
    const previous = usePlannerStore.getState().viewMode;
    act(() => {
      usePlannerStore.setState({ viewMode: 'electric', plannerErrors: [] });
    });
    const domainWarnings = [
      { id: 'c1', category: 'safety' as const, type: 'critical' as const, message: 'Kritisch' },
      { id: 'w1', category: 'safety' as const, type: 'warning' as const, message: 'Warnung' },
      { id: 'i1', category: 'estimation' as const, type: 'info' as const, message: 'Hinweis 1' },
      { id: 'i2', category: 'estimation' as const, type: 'info' as const, message: 'Hinweis 2' },
    ];
    try {
      const { container } = render(
        <PlannerValidationProvider
          value={{
            verificationReport: null,
            verificationSummary: {
              verdict: 'INCOMPLETE',
              label: 'Ungeprüft',
              tone: 'warn',
              headline: '',
              exercised: 0,
              notApplicable: 0,
              passed: 0,
              failed: 0,
              unprovable: 0,
              decisionRatio: 0,
              certificateHash: '',
              planFingerprintHash: '',
              engineVersion: '',
              profile: 'PRACTICE',
              context: 'VEHICLE',
              passes: [],
              notAppliedRules: [],
              limitations: [],
              findings: [],
            },
            nextStep: '',
            liveWarnings: domainWarnings,
            domainWarnings,
            findingCounts: aggregateFindings(domainWarnings),
          }}
        >
          <PlannerStatusBar zoom={1} />
        </PlannerValidationProvider>
      );
      const statusbar = container.querySelector('.planner-statusbar');
      expect(statusbar?.textContent).toContain('1 kritisch');
      expect(statusbar?.textContent).toContain('1 Warnung');
      expect(statusbar?.textContent).toContain('2 Hinweise');
    } finally {
      act(() => {
        usePlannerStore.setState({ viewMode: previous });
      });
    }
  });
});

describe('PlannerStatusBar — Stromkreise-Ansicht', () => {
  it('blendet Koordinaten, Raster, Zoom und Snap aus, pausiert pointermove und behält Umfang, Spannung und Prüfstatus', () => {
    const prev = usePlannerStore.getState();
    screenToFlowPosition.mockClear();
    act(() => {
      usePlannerStore.setState({
        viewMode: 'electric',
        planView: 'circuits',
        nodes: [
          {
            id: 'battery-1',
            type: 'battery',
            position: { x: 0, y: 0 },
            data: { label: 'Aufbaubatterie', role: 'house', nominalVoltage: 24 },
          },
        ] as never,
        edges: [{ id: 'edge-1', source: 'battery-1', target: 'battery-1', data: {} }] as never,
        plannerErrors: [{ severity: 'warning', message: 'Testbefund' }] as never,
      });
    });

    try {
      const { container } = render(<PlannerStatusBar zoom={1.5} />);
      expect(screen.queryByTestId('statusbar-coords')).not.toBeInTheDocument();
      expect(screen.queryByText(/Raster/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Zoom/)).not.toBeInTheDocument();
      expect(screen.queryByText('Snap aktiv')).not.toBeInTheDocument();

      // Umfang, Spannungsdomäne und Prüfstatus bleiben sichtbar
      expect(screen.getByText('1 Bauteil · 1 Leitung')).toBeInTheDocument();
      expect(screen.getByText('24 V / 230 V')).toBeInTheDocument();
      expect(container.querySelector('.planner-statusbar')?.textContent).toContain('1 Warnung');

      // pointermove darf screenToFlowPosition nicht auslösen
      fireEvent(window, new MouseEvent('pointermove', { clientX: 50, clientY: 60 }));
      expect(screenToFlowPosition).not.toHaveBeenCalled();
    } finally {
      act(() => {
        usePlannerStore.setState({
          viewMode: prev.viewMode,
          planView: prev.planView,
          nodes: prev.nodes,
          edges: prev.edges,
          plannerErrors: prev.plannerErrors,
        });
      });
    }
  });

  it('zeigt Koordinaten, Raster, Zoom und Snap im Detailplan und Wasserplan weiterhin an', () => {
    const prev = usePlannerStore.getState();
    try {
      for (const state of [
        { viewMode: 'electric' as const, planView: 'detail' as const },
        { viewMode: 'electric' as const, planView: 'single-line' as const },
        { viewMode: 'water' as const, planView: 'circuits' as const },
      ]) {
        act(() => {
          usePlannerStore.setState(state);
        });
        const { unmount } = render(<PlannerStatusBar zoom={1} />);
        expect(screen.getByTestId('statusbar-coords')).toBeInTheDocument();
        expect(screen.getByText(/Raster/)).toBeInTheDocument();
        expect(screen.getByText('Zoom 100 %')).toBeInTheDocument();
        expect(screen.getByText('Snap aktiv')).toBeInTheDocument();
        unmount();
      }
    } finally {
      act(() => {
        usePlannerStore.setState({ viewMode: prev.viewMode, planView: prev.planView });
      });
    }
  });
});
