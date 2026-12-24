import React, { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const counters = vi.hoisted(() => ({
  verificationRuns: 0,
  liveValidationRuns: 0,
  domainWarningRuns: 0,
}));

const storeState = vi.hoisted(() => ({
  nodes: [
    { id: 'battery-1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Aufbau', capacity: 100 } },
  ] as Array<{
    id: string;
    type?: string;
    position: { x: number; y: number };
    data?: Record<string, unknown>;
  }>,
  edges: [] as Array<{ id: string; source: string; target: string; data?: Record<string, unknown> }>,
  waterNodes: [] as Array<{
    id: string;
    type?: string;
    position: { x: number; y: number };
    data?: Record<string, unknown>;
  }>,
  waterEdges: [] as Array<{ id: string; source: string; target: string; data?: Record<string, unknown> }>,
  viewMode: 'electric' as 'electric' | 'water',
  waterWarning: null as string | null,
  lockedMutationErrors: [] as Array<{
    code: string;
    nodeIds: readonly string[];
    edgeIds: readonly string[];
    message: string;
    suggestedFix?: string;
  }>,
  autoWireReport: null,
  selectedNodes: [] as Array<{ id: string }>,
  selectedEdges: [] as Array<{ id: string }>,
  plannerErrors: [] as Array<{ severity: string; message: string }>,
  plannerMessage: null as null | { type: 'success' | 'error' | 'info'; message: string },
  overlay: null as null | { id: string; key?: string },
  focusMode: false,
  detailLevel: 'detail' as 'detail' | 'overview',
  season: 'summer' as 'summer' | 'winter',
  canUndo: false,
  canRedo: false,
}));

vi.mock('../../../store/usePlannerStore', () => {
  const getSnapshot = () => ({
    ...storeState,
    setViewMode: vi.fn(),
    setSeason: vi.fn(),
    setDetailLevel: vi.fn(),
    setFocusMode: vi.fn(),
    setSelectedNodes: vi.fn(),
    setSelectedEdges: vi.fn(),
    focusElement: vi.fn(),
    setPlannerMessage: vi.fn(),
    setPlannerErrors: (errors: Array<{ severity: string; message: string }>) => {
      storeState.plannerErrors = errors;
    },
    openOverlay: vi.fn(),
    closeOverlay: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    clearPlan: vi.fn(),
  });
  return {
    usePlannerStore: Object.assign(
      vi.fn((selector: (state: ReturnType<typeof getSnapshot>) => unknown) => selector(getSnapshot())),
      {
        getState: getSnapshot,
        subscribe: () => () => undefined,
      }
    ),
  };
});

vi.mock('../../../lib/store', () => ({
  useAppStore: Object.assign(
    vi.fn((selector: (state: { hasOnboarded: boolean; setHasOnboarded: () => void }) => unknown) =>
      selector({ hasOnboarded: true, setHasOnboarded: vi.fn() })
    ),
    { getState: () => ({ setHasOnboarded: vi.fn() }) }
  ),
}));

vi.mock('./useLiveValidation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./useLiveValidation')>();
  return {
    ...actual,
    useVerificationReport: (nodes: unknown[], edges: unknown[]) =>
      React.useMemo(() => {
        counters.verificationRuns += 1;
        return {
          verdict: 'NON_COMPLIANT' as const,
          coverage: {
            rulesApplied: 10,
            rulesSkipped: 0,
            checks: 10,
            exercised: 5,
            notApplicable: 5,
            passed: 4,
            failed: 1,
            unprovable: 0,
            decisionRatio: 1,
          },
          passes: [],
          events: [],
          skippedRules: [],
          limitations: [],
          assumptions: [],
          certificate: {
            engineVersion: 'test',
            certificateHash: `cert-${nodes.length}-${edges.length}`,
            planFingerprintHash: `plan-${nodes.length}-${edges.length}`,
            verdict: 'NON_COMPLIANT' as const,
            statusMatrix: {},
          },
        };
      }, [nodes, edges]),
    useLiveValidation: (nodes: unknown[], edges: unknown[], report: unknown, autoWire: unknown) =>
      React.useMemo(() => {
        counters.liveValidationRuns += 1;
        void edges;
        void report;
        void autoWire;
        return nodes.length > 0
          ? [
              {
                id: 'crit-1',
                category: 'safety' as const,
                type: 'critical' as const,
                ruleId: 'AMP-001',
                title: 'Sicherung fehlt',
                message: 'Batterieplus ist ungesichert.',
                focusId: 'battery-1',
                focusType: 'node' as const,
              },
            ]
          : [];
      }, [nodes, edges, report, autoWire]),
  };
});

vi.mock('../utils/domainWarnings', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/domainWarnings')>();
  return {
    ...actual,
    buildDomainWarnings: (args: Parameters<typeof actual.buildDomainWarnings>[0]) => {
      counters.domainWarningRuns += 1;
      return actual.buildDomainWarnings(args);
    },
  };
});

vi.mock('../ui/SaveIndicator', () => ({ SaveIndicator: () => <span data-testid="save-indicator" /> }));

import {
  aggregateFindings,
  PlannerValidationProvider,
  useComputePlannerValidation,
} from './usePlannerValidation';
import { PlannerDashboard } from '../PlannerDashboard';
import { PlannerPhoneLayer, PlannerPhoneNav, type PhoneView } from '../ui/PlannerPhoneShell';
import { warningToPlannerError } from '../utils/domainWarnings';

function PhoneShellHarness() {
  const [view, setView] = useState<PhoneView>('bauteile');
  const validation = useComputePlannerValidation();
  React.useEffect(() => {
    storeState.plannerErrors = validation.domainWarnings.map((w) => warningToPlannerError(w));
  }, [validation.domainWarnings]);

  return (
    <PlannerValidationProvider value={validation}>
      {view !== 'schaltplan' && (
        <PlannerPhoneLayer
          view={view}
          onSelectView={setView}
          onOpenCatalog={vi.fn()}
          onOpenDetail={vi.fn()}
        />
      )}
      <PlannerPhoneNav activeView={view} onSelectView={setView} />
    </PlannerValidationProvider>
  );
}

function DesktopShellHarness() {
  const validation = useComputePlannerValidation();
  return (
    <PlannerValidationProvider value={validation}>
      <PlannerDashboard />
    </PlannerValidationProvider>
  );
}

describe('Zentrale Validierungs- und Verifikationsberechnung (usePlannerValidation)', () => {
  beforeEach(() => {
    counters.verificationRuns = 0;
    counters.liveValidationRuns = 0;
    counters.domainWarningRuns = 0;
    storeState.nodes = [
      {
        id: 'battery-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbau', capacity: 100 },
      },
    ];
    storeState.edges = [];
    storeState.viewMode = 'electric';
    storeState.plannerErrors = [];
  });

  it('rechnet auf Desktop genau EINMAL pro Graph-Stand für Dashboard, Prüfsiegel und WarningCenter', () => {
    const { rerender } = render(<DesktopShellHarness />);

    expect(counters.verificationRuns).toBe(1);
    expect(counters.liveValidationRuns).toBe(1);
    expect(counters.domainWarningRuns).toBe(1);

    // Re-Render ohne Graph-Änderung löst keine Neuberechnung aus:
    rerender(<DesktopShellHarness />);
    expect(counters.verificationRuns).toBe(1);
    expect(counters.liveValidationRuns).toBe(1);
    expect(counters.domainWarningRuns).toBe(1);
  });

  it('rechnet auf Mobile genau EINMAL pro Graph-Stand und bleibt über reine Ansichtswechsel ohne Neuberechnung konsistent', () => {
    const { rerender } = render(<PhoneShellHarness />);

    // Initial in „Bauteile“: genau ein Lauf, Badge am Fuß zeigt sofort „1 kritisch“
    expect(counters.verificationRuns).toBe(1);
    expect(counters.liveValidationRuns).toBe(1);
    expect(counters.domainWarningRuns).toBe(1);
    expect(screen.getByTestId('nav-tab-pruefung')).toHaveAccessibleName('Prüfung, 1 kritisch');

    // Wechsel Bauteile -> Prüfung -> Mehr -> Schaltplan -> Prüfung: KEINE Neuberechnung!
    fireEvent.click(screen.getByTestId('nav-tab-pruefung'));
    expect(screen.getByTestId('phone-check-list')).toHaveTextContent('Sicherung fehlt');
    expect(counters.verificationRuns).toBe(1);
    expect(counters.liveValidationRuns).toBe(1);
    expect(counters.domainWarningRuns).toBe(1);

    fireEvent.click(screen.getByTestId('nav-tab-mehr'));
    expect(counters.verificationRuns).toBe(1);
    expect(counters.liveValidationRuns).toBe(1);
    expect(counters.domainWarningRuns).toBe(1);

    fireEvent.click(screen.getByTestId('nav-tab-schaltplan'));
    expect(counters.verificationRuns).toBe(1);
    expect(counters.liveValidationRuns).toBe(1);
    expect(counters.domainWarningRuns).toBe(1);

    fireEvent.click(screen.getByTestId('nav-tab-pruefung'));
    expect(counters.verificationRuns).toBe(1);
    expect(counters.liveValidationRuns).toBe(1);
    expect(counters.domainWarningRuns).toBe(1);

    // Erst eine echte Graph-Änderung berechnet exakt einmal neu und hält Badge + Liste synchron:
    act(() => {
      storeState.nodes = [];
    });
    rerender(<PhoneShellHarness />);
    expect(counters.verificationRuns).toBe(2);
    expect(counters.liveValidationRuns).toBe(2);
    expect(counters.domainWarningRuns).toBe(2);
    expect(screen.getByTestId('nav-tab-pruefung')).toHaveAccessibleName('Prüfung');
    expect(screen.getByText('Keine offenen Befunde.')).toBeInTheDocument();
  });

  it('hält auf Desktop die exakt identische Befundliste und Zertifikats-Signatur zwischen Dashboard, Prüfsiegel und WarningCenter', () => {
    render(<DesktopShellHarness />);

    // Sowohl die Menüleiste als auch der WarningCenter-Chip zeigen exakt „1 kritisch“
    // aus derselben Berechnung (ohne Abweichung):
    expect(screen.getAllByText('1 kritisch')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: /Planungsprüfung öffnen/ }));
    expect(screen.getByText('Sicherung fehlt')).toBeInTheDocument();

    expect(counters.verificationRuns).toBe(1);
    expect(counters.liveValidationRuns).toBe(1);
    expect(counters.domainWarningRuns).toBe(1);
  });

  it('aggregiert Planbefunde und Routing-Hinweise kanonisch über aggregateFindings', () => {
    const counts = aggregateFindings(
      [
        { id: 'c1', category: 'safety', type: 'critical', message: 'Kritisch' },
        { id: 'w1', category: 'safety', type: 'warning', message: 'Warnung' },
        { id: 'i1', category: 'estimation', type: 'info', message: 'Hinweis 1' },
        { id: 'i2', category: 'estimation', type: 'info', message: 'Hinweis 2' },
      ],
      {
        testId: 'routing-status-invalid',
        tone: 'warn',
        label: 'Routing nicht verifiziert: 2 Regelverletzungen',
        details: [],
        findingCount: 2,
      }
    );

    expect(counts).toEqual({
      critical: 1,
      warning: 1,
      info: 2,
      total: 4,
      routingFindings: 2,
      routingTone: 'warn',
      criticalTotal: 1,
      warningishTotal: 2,
      combinedTotal: 6,
      hasRoutingFinding: true,
    });
  });
});
