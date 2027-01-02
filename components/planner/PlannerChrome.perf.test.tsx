import { Profiler } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../lib/domain/cableEdgeData';
import type { PlannerFlowNode, PlannerWaterEdge } from '../../store/slices/types';
import { usePlannerStore } from '../../store/usePlannerStore';
import { useAppStore } from '../../lib/store';
import { PlannerValidationProvider } from './hooks/usePlannerValidation';
import { PlannerDashboard } from './PlannerDashboard';
import { PlannerSidebar } from './PlannerSidebar';
import { PlannerStatusBar } from './ui/PlannerStatusBar';
import { CanvasSearchBar } from './ui/CanvasSearchBar';
import { PlannerInspector } from './PlannerInspector';
import { ExpertPanelDrawer } from './ExpertPanelDrawer';
import { AutoWireReviewModal } from './AutoWireReviewModal';
import { CLOSE_CANVAS_SEARCH_EVENT, OPEN_CANVAS_SEARCH_EVENT } from './utils/canvasSearch';
import * as templates from './templates';
import * as verificationWarnings from './utils/verificationWarnings';
import * as verifyModule from '../../lib/verify';

vi.mock('next/dynamic', async () => {
  const { default: Inspector } = await import('../Inspector');
  return {
    default: (loader: () => Promise<unknown>) => {
      const src = loader.toString();
      if (src.includes('Inspector')) return Inspector;
      return () => null;
    },
  };
});

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/elektrik-planung',
}));

vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@xyflow/react')>();
  return {
    ...actual,
    useReactFlow: () => ({
      screenToFlowPosition: ({ x, y }: { x: number; y: number }) => ({ x, y }),
    }),
  };
});

function createElectricNodes(): PlannerFlowNode[] {
  return [
    {
      id: 'bat-1',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: {
        label: 'Aufbaubatterie',
        capacity: 200,
        nominalVoltage: 12,
        chemistry: 'LiFePO4',
        role: 'house',
      },
    },
    {
      id: 'load-1',
      type: 'consumer',
      position: { x: 320, y: 0 },
      data: { label: 'Kühlbox', watts: 60, hours: 4 },
    },
  ];
}

function createElectricEdges(): Edge<CableEdgeData>[] {
  return [
    {
      id: 'e-1',
      source: 'bat-1',
      target: 'load-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { crossSection: 2.5, length: 2, fuseSize: 15, fuseOffset: 0.15, edgeDomain: 'DC_12V' },
    },
  ];
}

function createWaterNodes(): PlannerFlowNode[] {
  return [
    {
      id: 'w-tank-1',
      type: 'freshWaterTank',
      position: { x: 0, y: 0 },
      data: { label: 'Frischwassertank', capacityLiters: 100 },
    },
    {
      id: 'w-pump-1',
      type: 'pump',
      position: { x: 240, y: 0 },
      data: { label: 'Druckwasserpumpe' },
    },
  ];
}

function createWaterEdges(): PlannerWaterEdge[] {
  return [
    {
      id: 'we-1',
      source: 'w-tank-1',
      target: 'w-pump-1',
      type: 'waterPipe',
      data: { pipeType: 'fresh', length: 2 },
    },
  ];
}

function seedStore(viewMode: 'electric' | 'water' = 'electric') {
  useAppStore.setState({ hasOnboarded: true });
  usePlannerStore.setState({
    viewMode,
    planView: 'detail',
    nodes: createElectricNodes(),
    edges: createElectricEdges(),
    waterNodes: createWaterNodes(),
    waterEdges: createWaterEdges(),
    electricalRevision: 1,
    contentRevision: 1,
    saveRevision: 1,
    selectedNodes: [],
    selectedEdges: [],
    historyPast: [],
    historyFuture: [],
    canUndo: false,
    canRedo: false,
    isSidebarOpen: true,
    isInspectorOpen: true,
    isKabelplanOpen: false,
    isCanvasSearchOpen: false,
    plannerErrors: [],
    lockedMutationErrors: [],
    autoWireReport: null,
    autoWirePreview: null,
    waterWarning: null,
    focusMode: false,
    readOnlyShare: false,
    overlay: null,
    plannerMessage: null,
  });
}

describe('Planner chrome drag isolation (real PlannerDashboard, PlannerSidebar, PlannerStatusBar, CanvasSearchBar)', () => {
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
    seedStore('electric');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('executes 0 re-renders in PlannerDashboard, PlannerSidebar, PlannerStatusBar, and CanvasSearchBar across 20 electric drag frames (closed and open)', async () => {
    const counts = {
      dashboard: 0,
      sidebar: 0,
      statusBar: 0,
      searchBar: 0,
    };

    const isStarterSpy = vi.spyOn(templates, 'isStarterPlan');

    const { unmount } = render(
      <PlannerValidationProvider>
        <Profiler
          id="dashboard"
          onRender={() => {
            counts.dashboard += 1;
          }}
        >
          <PlannerDashboard />
        </Profiler>
        <Profiler
          id="sidebar"
          onRender={() => {
            counts.sidebar += 1;
          }}
        >
          <PlannerSidebar />
        </Profiler>
        <Profiler
          id="statusBar"
          onRender={() => {
            counts.statusBar += 1;
          }}
        >
          <PlannerStatusBar zoom={1} />
        </Profiler>
        <Profiler
          id="searchBar"
          onRender={() => {
            counts.searchBar += 1;
          }}
        >
          <CanvasSearchBar />
        </Profiler>
      </PlannerValidationProvider>
    );

    const beforeClosedDrag = { ...counts };
    const starterCallsBeforeDrag = isStarterSpy.mock.calls.length;
    const revBeforeDrag = {
      electrical: usePlannerStore.getState().electricalRevision,
      content: usePlannerStore.getState().contentRevision,
      save: usePlannerStore.getState().saveRevision,
    };

    // 20 consecutive position drag frames while CanvasSearchBar is closed
    for (let frame = 1; frame <= 20; frame++) {
      act(() => {
        usePlannerStore.getState().onNodesChange([
          {
            type: 'position',
            id: 'load-1',
            dragging: true,
            position: { x: 320 + frame * 10, y: frame * 4 },
          },
        ]);
      });
    }

    expect(counts).toEqual(beforeClosedDrag);
    expect(isStarterSpy.mock.calls.length).toBe(starterCallsBeforeDrag);
    expect(usePlannerStore.getState().electricalRevision).toBe(revBeforeDrag.electrical);
    expect(usePlannerStore.getState().contentRevision).toBe(revBeforeDrag.content);
    expect(usePlannerStore.getState().saveRevision).toBe(revBeforeDrag.save);

    // Open CanvasSearchBar, enter a query, and verify 0 re-renders across 20 drag frames while open
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });
    const input = await screen.findByTestId('canvas-search-input');
    fireEvent.change(input, { target: { value: 'Kühlbox' } });
    // Matches both the 'Kühlbox' node and the cable edge connected to it
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('1 / 2');

    const beforeOpenDrag = { ...counts };
    for (let frame = 21; frame <= 40; frame++) {
      act(() => {
        usePlannerStore.getState().onNodesChange([
          {
            type: 'position',
            id: 'load-1',
            dragging: true,
            position: { x: 320 + frame * 10, y: frame * 4 },
          },
        ]);
      });
    }

    expect(counts).toEqual(beforeOpenDrag);

    // Close CanvasSearchBar (query remains in outer shell) and verify 0 re-renders on subsequent drags
    act(() => {
      window.dispatchEvent(new CustomEvent(CLOSE_CANVAS_SEARCH_EVENT));
    });
    expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();

    const beforeReclosedDrag = { ...counts };
    for (let frame = 41; frame <= 60; frame++) {
      act(() => {
        usePlannerStore.getState().onNodesChange([
          {
            type: 'position',
            id: 'load-1',
            dragging: true,
            position: { x: 320 + frame * 10, y: frame * 4 },
          },
        ]);
      });
    }

    expect(counts).toEqual(beforeReclosedDrag);
    unmount();
  });

  it('executes 0 re-renders across 20 water drag frames', () => {
    seedStore('water');
    const counts = { dashboard: 0, sidebar: 0, statusBar: 0, searchBar: 0 };

    const { unmount } = render(
      <PlannerValidationProvider>
        <Profiler
          id="dashboard"
          onRender={() => {
            counts.dashboard += 1;
          }}
        >
          <PlannerDashboard />
        </Profiler>
        <Profiler
          id="sidebar"
          onRender={() => {
            counts.sidebar += 1;
          }}
        >
          <PlannerSidebar />
        </Profiler>
        <Profiler
          id="statusBar"
          onRender={() => {
            counts.statusBar += 1;
          }}
        >
          <PlannerStatusBar zoom={1} />
        </Profiler>
        <Profiler
          id="searchBar"
          onRender={() => {
            counts.searchBar += 1;
          }}
        >
          <CanvasSearchBar />
        </Profiler>
      </PlannerValidationProvider>
    );

    const beforeDrag = { ...counts };
    for (let frame = 1; frame <= 20; frame++) {
      act(() => {
        usePlannerStore.getState().onWaterNodesChange([
          {
            type: 'position',
            id: 'w-pump-1',
            dragging: true,
            position: { x: 240 + frame * 10, y: frame * 5 },
          },
        ]);
      });
    }

    expect(counts).toEqual(beforeDrag);
    unmount();
  });

  it('increments saveRevision once on drag-end and transitions SaveIndicator from Ungespeichert to Gespeichert after 450 ms', () => {
    vi.useFakeTimers();

    const { unmount } = render(
      <PlannerValidationProvider>
        <PlannerDashboard />
      </PlannerValidationProvider>
    );

    const indicator = screen.getByTestId('save-indicator');
    expect(indicator).toHaveTextContent('Gespeichert');

    const saveRevBefore = usePlannerStore.getState().saveRevision;
    const contentRevBefore = usePlannerStore.getState().contentRevision;

    // Intermediate dragging frames do not trigger Ungespeichert
    act(() => {
      usePlannerStore
        .getState()
        .onNodesChange([{ type: 'position', id: 'load-1', dragging: true, position: { x: 350, y: 20 } }]);
    });
    expect(usePlannerStore.getState().saveRevision).toBe(saveRevBefore);
    expect(indicator).toHaveTextContent('Gespeichert');

    // Drag-end checkpoint increments saveRevision once without changing contentRevision
    act(() => {
      usePlannerStore
        .getState()
        .onNodesChange([{ type: 'position', id: 'load-1', dragging: false, position: { x: 360, y: 20 } }]);
    });
    expect(usePlannerStore.getState().saveRevision).toBe(saveRevBefore + 1);
    expect(usePlannerStore.getState().contentRevision).toBe(contentRevBefore);
    expect(indicator).toHaveTextContent('Ungespeichert');

    act(() => {
      vi.advanceTimersByTime(449);
    });
    expect(indicator).toHaveTextContent('Ungespeichert');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(indicator).toHaveTextContent('Gespeichert');

    unmount();
  });

  it('immediately updates dashboard counts, sidebar voltage filtering, status bar voltage label, and open search matches on structural and data edits', async () => {
    const { unmount } = render(
      <PlannerValidationProvider>
        <PlannerDashboard />
        <PlannerSidebar />
        <PlannerStatusBar zoom={1} />
        <CanvasSearchBar />
      </PlannerValidationProvider>
    );

    expect(screen.getByTestId('planner-dashboard')).toHaveTextContent('2 Bauteile · 1 Leitung');
    expect(screen.getByTestId('planner-statusbar')).toHaveTextContent('12 V / 230 V');
    expect(screen.getByTestId('sidebar-voltage-preset-notice')).toHaveTextContent(
      /für 12-V-Plan ausgeblendet/
    );

    // Open search bar and search for a component we are about to add
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });
    const input = await screen.findByTestId('canvas-search-input');
    fireEvent.change(input, { target: { value: 'Solarmodul Dach' } });
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('0 / 0');

    // Add a solar node -> dashboard count and open search matches update immediately
    act(() => {
      usePlannerStore.getState().addNode('solar', 'Solarmodul Dach', { x: 100, y: 200 }, 200);
    });
    expect(screen.getByTestId('planner-dashboard')).toHaveTextContent('3 Bauteile · 1 Leitung');
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('1 / 1');

    // Edit battery nominalVoltage to 24 V -> Sidebar and PlannerStatusBar update immediately
    act(() => {
      usePlannerStore.getState().updateNodeData('bat-1', { nominalVoltage: 24 });
    });
    expect(screen.getByTestId('planner-statusbar')).toHaveTextContent('24 V / 230 V');
    expect(screen.getByTestId('sidebar-voltage-preset-notice')).toHaveTextContent(
      /für 24-V-Plan ausgeblendet/
    );

    // Switch to water mode, add a water node -> dashboard count and open search update immediately
    act(() => {
      usePlannerStore.getState().setViewMode('water');
    });
    fireEvent.change(input, { target: { value: 'Warmwasserboiler' } });
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('0 / 0');

    act(() => {
      usePlannerStore.getState().addNode('boiler', 'Warmwasserboiler', { x: 400, y: 0 });
    });
    expect(screen.getByTestId('planner-dashboard')).toHaveTextContent('3 Bauteile · 1 Leitung');
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('1 / 1');

    unmount();
  });

  it('executes 0 re-renders in PlannerInspector across 20 electric and 20 water drag frames (closed and open) and updates immediately on edits', () => {
    usePlannerStore.setState({ isInspectorOpen: false });
    let renderCount = 0;

    const { unmount } = render(
      <Profiler
        id="inspector"
        onRender={() => {
          renderCount += 1;
        }}
      >
        <PlannerInspector />
      </Profiler>
    );

    // Closed state: desktop toggle handle remains mounted and visible on xl, body is unmounted
    const closedToggle = screen.getByTitle('Inspector ausklappen');
    expect(closedToggle).toBeInTheDocument();
    expect(closedToggle).toHaveClass('planner-inspector-toggle', 'xl:visible');
    expect(screen.queryByRole('heading', { name: /Eigenschaften|Plan-Übersicht/i })).not.toBeInTheDocument();

    const beforeClosedElectricDrag = renderCount;
    for (let frame = 1; frame <= 20; frame++) {
      act(() => {
        usePlannerStore.getState().onNodesChange([
          {
            type: 'position',
            id: 'load-1',
            dragging: true,
            position: { x: 320 + frame * 10, y: frame * 4 },
          },
        ]);
      });
    }
    expect(renderCount).toBe(beforeClosedElectricDrag);

    // Closed state across 20 water drag frames
    act(() => {
      usePlannerStore.getState().setViewMode('water');
    });
    const beforeClosedWaterDrag = renderCount;
    for (let frame = 1; frame <= 20; frame++) {
      act(() => {
        usePlannerStore.getState().onWaterNodesChange([
          {
            type: 'position',
            id: 'w-pump-1',
            dragging: true,
            position: { x: 240 + frame * 10, y: frame * 5 },
          },
        ]);
      });
    }
    expect(renderCount).toBe(beforeClosedWaterDrag);

    // Open inspector in electric mode with a selected node
    act(() => {
      usePlannerStore.getState().setViewMode('electric');
      usePlannerStore.setState({
        isInspectorOpen: true,
        selectedNodes: [usePlannerStore.getState().nodes[1]!],
        selectedEdges: [],
      });
    });
    expect(screen.getByTitle('Inspector einklappen')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Kühlbox')).toBeInTheDocument();

    const beforeOpenElectricDrag = renderCount;
    for (let frame = 21; frame <= 40; frame++) {
      act(() => {
        usePlannerStore.getState().onNodesChange([
          {
            type: 'position',
            id: 'load-1',
            dragging: true,
            position: { x: 320 + frame * 10, y: frame * 4 },
          },
        ]);
      });
    }
    expect(renderCount).toBe(beforeOpenElectricDrag);

    // Node data edit updates inspector immediately
    act(() => {
      usePlannerStore.getState().updateNodeData('load-1', { label: 'Kompressorkühlbox' });
    });
    expect(screen.getByDisplayValue('Kompressorkühlbox')).toBeInTheDocument();

    // Edge selection and fuse edit updates inspector immediately
    act(() => {
      usePlannerStore.setState({
        selectedNodes: [],
        selectedEdges: [usePlannerStore.getState().edges[0]!],
      });
    });
    expect(screen.getByDisplayValue('15')).toBeInTheDocument();

    act(() => {
      usePlannerStore.getState().handleChangeFuseSize('e-1', 20);
    });
    expect(screen.getByDisplayValue('20')).toBeInTheDocument();

    // Structural edit (addNode) updates inspector immediately
    act(() => {
      usePlannerStore.getState().addNode('solar', 'Solarmodul Dach', { x: 100, y: 200 }, 200);
    });
    expect(screen.getByDisplayValue('Solarmodul Dach')).toBeInTheDocument();

    // Domain switch to water mode: 0 re-renders across 20 water drag frames while open
    act(() => {
      usePlannerStore.getState().setViewMode('water');
      usePlannerStore.setState({
        selectedNodes: [usePlannerStore.getState().waterNodes[1]!],
        selectedEdges: [],
      });
    });
    expect(screen.getByDisplayValue('Druckwasserpumpe')).toBeInTheDocument();

    const beforeOpenWaterDrag = renderCount;
    for (let frame = 21; frame <= 40; frame++) {
      act(() => {
        usePlannerStore.getState().onWaterNodesChange([
          {
            type: 'position',
            id: 'w-pump-1',
            dragging: true,
            position: { x: 240 + frame * 10, y: frame * 5 },
          },
        ]);
      });
    }
    expect(renderCount).toBe(beforeOpenWaterDrag);

    // Water node data edit updates inspector immediately
    act(() => {
      usePlannerStore.getState().updateNodeData('w-pump-1', { label: 'Membranpumpe' });
    });
    expect(screen.getByDisplayValue('Membranpumpe')).toBeInTheDocument();

    unmount();
  });

  it('executes 0 re-renders and 0 verificationReportFor/verifyPlan calls in ExpertPanelDrawer across 20 electric and 20 water drag frames and updates immediately on electrical edits', () => {
    const verificationReportSpy = vi.spyOn(verificationWarnings, 'verificationReportFor');
    const verifyPlanSpy = vi.spyOn(verifyModule, 'verifyPlan');

    const initialState = usePlannerStore.getState();
    const initialTopology = JSON.stringify({
      nodes: initialState.nodes.map((node) => `${node.id}:${node.type ?? ''}`).sort(),
      edges: initialState.edges
        .map(
          (edge) =>
            `${edge.id}:${edge.source}:${edge.sourceHandle ?? ''}>${edge.target}:${edge.targetHandle ?? ''}`
        )
        .sort(),
    });

    let renderCount = 0;
    const fabRef = { current: null };

    const { unmount } = render(
      <Profiler
        id="expertPanelDrawer"
        onRender={() => {
          renderCount += 1;
        }}
      >
        <ExpertPanelDrawer
          dialogId="expert-panel-perf-test"
          fabRef={fabRef}
          onClose={vi.fn()}
          autoWireSummary={{ edgeCount: 1, topology: initialTopology }}
          onDismissAutoWireSummary={vi.fn()}
        />
      </Profiler>
    );

    expect(screen.getByTestId('autowire-summary-banner')).toBeInTheDocument();

    const rendersBeforeDrag = renderCount;
    const reportCallsBeforeDrag = verificationReportSpy.mock.calls.length;
    const verifyCallsBeforeDrag = verifyPlanSpy.mock.calls.length;

    // 20 consecutive electric drag frames
    for (let frame = 1; frame <= 20; frame++) {
      act(() => {
        usePlannerStore.getState().onNodesChange([
          {
            type: 'position',
            id: 'load-1',
            dragging: true,
            position: { x: 320 + frame * 10, y: frame * 4 },
          },
        ]);
      });
    }

    expect(renderCount).toBe(rendersBeforeDrag);
    expect(verificationReportSpy.mock.calls.length).toBe(reportCallsBeforeDrag);
    expect(verifyPlanSpy.mock.calls.length).toBe(verifyCallsBeforeDrag);

    // 20 consecutive water drag frames
    for (let frame = 1; frame <= 20; frame++) {
      act(() => {
        usePlannerStore.getState().onWaterNodesChange([
          {
            type: 'position',
            id: 'w-pump-1',
            dragging: true,
            position: { x: 240 + frame * 10, y: frame * 5 },
          },
        ]);
      });
    }

    expect(renderCount).toBe(rendersBeforeDrag);
    expect(verificationReportSpy.mock.calls.length).toBe(reportCallsBeforeDrag);
    expect(verifyPlanSpy.mock.calls.length).toBe(verifyCallsBeforeDrag);

    // Electrical data edit (oversized fuse on same topology) immediately triggers verification
    act(() => {
      usePlannerStore.getState().handleChangeFuseSize('e-1', 100);
    });
    expect(renderCount).toBeGreaterThan(rendersBeforeDrag);
    expect(verificationReportSpy.mock.calls.length).toBeGreaterThan(reportCallsBeforeDrag);
    expect(verifyPlanSpy.mock.calls.length).toBeGreaterThan(verifyCallsBeforeDrag);
    expect(screen.getByTestId('autowire-summary-banner')).toHaveTextContent(
      'Automatische Verbindung mit Prüfpunkten'
    );

    // Electrical structural edit immediately updates topology fingerprint and hides stale summary banner
    act(() => {
      usePlannerStore.getState().addNode('solar', 'Solarmodul Dach', { x: 100, y: 200 }, 200);
    });
    expect(screen.queryByTestId('autowire-summary-banner')).not.toBeInTheDocument();

    unmount();
  });

  it('executes 0 re-renders in AutoWireReviewModal across 20 electric and 20 water drag frames (closed and open) and renders accurate diff rows', () => {
    let renderCount = 0;

    const { unmount } = render(
      <Profiler
        id="autoWireReviewModal"
        onRender={() => {
          renderCount += 1;
        }}
      >
        <AutoWireReviewModal />
      </Profiler>
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Closed state: 20 electric drag frames -> 0 re-renders
    const rendersBeforeClosedDrag = renderCount;
    for (let frame = 1; frame <= 20; frame++) {
      act(() => {
        usePlannerStore.getState().onNodesChange([
          {
            type: 'position',
            id: 'load-1',
            dragging: true,
            position: { x: 320 + frame * 10, y: frame * 4 },
          },
        ]);
      });
    }
    expect(renderCount).toBe(rendersBeforeClosedDrag);

    // Closed state: 20 water drag frames -> 0 re-renders
    for (let frame = 1; frame <= 20; frame++) {
      act(() => {
        usePlannerStore.getState().onWaterNodesChange([
          {
            type: 'position',
            id: 'w-pump-1',
            dragging: true,
            position: { x: 240 + frame * 10, y: frame * 5 },
          },
        ]);
      });
    }
    expect(renderCount).toBe(rendersBeforeClosedDrag);

    // Open AutoWireReviewModal with a preview modifying e-1 (2.5 mm² / 15 A -> 4 mm² / 25 A)
    act(() => {
      usePlannerStore.setState({
        autoWirePreview: {
          nodes: [],
          edges: [
            {
              id: 'e-1',
              source: 'bat-1',
              target: 'load-1',
              sourceHandle: 'plus',
              targetHandle: 'plus',
              type: 'cableEdge',
              data: { crossSection: 4, length: 2, fuseSize: 25, fuseOffset: 0.15, edgeDomain: 'DC_12V' },
            },
          ],
          report: { conflicts: [], questions: [] },
          previousEdgeCount: 1,
          previousNodeCount: 2,
        },
      });
    });

    const diffTable = screen.getByTestId('autowire-edge-diff');
    expect(diffTable).toHaveTextContent('Aufbaubatterie → Kühlbox');
    expect(diffTable).toHaveTextContent('2,5 mm²');
    expect(diffTable).toHaveTextContent('4 mm²');
    expect(diffTable).toHaveTextContent('15 A');
    expect(diffTable).toHaveTextContent('25 A');

    // Open state: 20 electric drag frames -> 0 re-renders
    const rendersBeforeOpenDrag = renderCount;
    for (let frame = 21; frame <= 40; frame++) {
      act(() => {
        usePlannerStore.getState().onNodesChange([
          {
            type: 'position',
            id: 'load-1',
            dragging: true,
            position: { x: 320 + frame * 10, y: frame * 4 },
          },
        ]);
      });
    }
    expect(renderCount).toBe(rendersBeforeOpenDrag);

    // Open state: 20 water drag frames -> 0 re-renders
    for (let frame = 21; frame <= 40; frame++) {
      act(() => {
        usePlannerStore.getState().onWaterNodesChange([
          {
            type: 'position',
            id: 'w-pump-1',
            dragging: true,
            position: { x: 240 + frame * 10, y: frame * 5 },
          },
        ]);
      });
    }
    expect(renderCount).toBe(rendersBeforeOpenDrag);

    // Structural edge edit while open immediately flags stale preview
    act(() => {
      usePlannerStore.getState().setEdges([]);
    });
    expect(screen.getByTestId('autowire-stale-notice')).toBeInTheDocument();

    unmount();
  });
});
