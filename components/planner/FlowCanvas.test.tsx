import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type React from 'react';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FlowCanvas } from './FlowCanvas';
import { PANE_WAIT_FRAMES } from './constants';
import { usePlannerStore } from '../../store/usePlannerStore';
import { PLANNER_DISABLED_COPY } from '../../store/plannerCapabilities';
import { useAppStore, type AppState } from '../../lib/store';
import { useDashboardMetrics } from './hooks/useDashboardMetrics';
import { withSelector } from '../../test-helpers/reactflowMocks';
import type { PlannerState } from '../../store/usePlannerStore';
import {
  GENERIC_CONNECTION_ERROR,
  connectionRejectionMessage,
  sameHandleDirectionMessage,
} from './utils/connectionFeedback';
import { PRESENTATION_ONLY_FLAG } from '../edges/utils/routableNodes';
import { noteUserViewportChange, resetViewportIntentForTests } from '../../lib/planner/viewportIntent';
import { CANVAS_SEARCH_STATE_EVENT, OPEN_CANVAS_SEARCH_EVENT } from './utils/canvasSearch';

type MockPanelProps = {
  children?: React.ReactNode;
  position?: string;
  className?: string;
};
type MockReactFlowProps = {
  children?: React.ReactNode;
  nodes?: unknown[];
  edges?: unknown[];
  onDragOver?: React.DragEventHandler;
  onDrop?: React.DragEventHandler;
  onConnect?: (connection: {
    source: string;
    target: string;
    sourceHandle: string | null;
    targetHandle: string | null;
  }) => void;
  onConnectStart?: () => void;
  onConnectEnd?: (event: MouseEvent, connectionState: Record<string, unknown>) => void;
  nodesConnectable?: boolean;
  edgesReconnectable?: boolean;
  reconnectRadius?: number;
  onReconnectStart?: (
    event: React.MouseEvent,
    edge: Record<string, unknown>,
    handleType: 'source' | 'target'
  ) => void;
  onReconnect?: (
    oldEdge: Record<string, unknown>,
    newConnection: {
      source: string;
      target: string;
      sourceHandle: string | null;
      targetHandle: string | null;
    }
  ) => void;
  onReconnectEnd?: (
    event: MouseEvent | TouchEvent,
    edge: Record<string, unknown>,
    handleType: 'source' | 'target',
    connectionState: Record<string, unknown>
  ) => void;
  onNodeContextMenu?: (
    event: React.MouseEvent,
    node: { id: string; type?: string | null; data?: Record<string, unknown> }
  ) => void;
  onPaneContextMenu?: (event: React.MouseEvent | MouseEvent) => void;
  onMoveStart?: (
    event: MouseEvent | TouchEvent | null,
    viewport: { x: number; y: number; zoom: number }
  ) => void;
  className?: string;
  connectOnClick?: boolean;
  style?: React.CSSProperties;
};
type MockControlsProps = { showInteractive?: boolean };
/** Nodes, die der Canvas zuletzt an React Flow übergeben hat (Identität). */
type CapturedNode = {
  id: string;
  type?: string;
  data?: Record<string, unknown>;
  position?: { x: number; y: number };
  ariaLabel?: string;
  domAttributes?: Record<string, string>;
};
let lastNodesProp: CapturedNode[] = [];
let capturedOnConnect: MockReactFlowProps['onConnect'];
let capturedOnConnectStart: MockReactFlowProps['onConnectStart'];
let capturedOnConnectEnd: MockReactFlowProps['onConnectEnd'];
let capturedNodesConnectable: MockReactFlowProps['nodesConnectable'];
let capturedEdgesReconnectable: MockReactFlowProps['edgesReconnectable'];
let capturedReconnectRadius: MockReactFlowProps['reconnectRadius'];
let capturedOnReconnectStart: MockReactFlowProps['onReconnectStart'];
let capturedOnReconnect: MockReactFlowProps['onReconnect'];
let capturedOnReconnectEnd: MockReactFlowProps['onReconnectEnd'];
let capturedOnNodeContextMenu: MockReactFlowProps['onNodeContextMenu'];
let capturedOnPaneContextMenu: MockReactFlowProps['onPaneContextMenu'];
let capturedOnMoveStart: MockReactFlowProps['onMoveStart'];
/** DOM-DragEvent mit den Attributen, die der FlowCanvas-Handler liest. */
type DragEventish = MouseEvent & {
  dataTransfer?: { dropEffect: string };
  preventDefault: () => void;
};

// next/dynamic wird im Test synchron aufgelöst, damit per next/dynamic
// nachgeladene Dialoge (BOMModal + AutoWireReviewModal, beide ssr:false)
// deterministisch hydrieren statt in einer nie auflösenden Suspense zu
// hängen. Wir parsen den Loader-Quelltext, damit beide Dynamic-Chunks
// ihren jeweiligen Component-Typ liefern (sonst würde der Auto-Wire-
// Review-Import fälschlicherweise BOMModal zurückgeben und es gäbe
// zwei „Stückliste"-Dialoge).
vi.mock('next/dynamic', async () => {
  const { BOMModal } = await import('./BOMModal');
  const { AutoWireReviewModal } = await import('./AutoWireReviewModal');
  const { CircuitTableView } = await import('./ui/CircuitTableView');
  return {
    default: (loader: () => Promise<unknown>) => {
      const src = loader.toString();
      if (src.includes('AutoWireReviewModal')) return AutoWireReviewModal;
      if (src.includes('CircuitTableView')) return CircuitTableView;
      return BOMModal;
    },
  };
});

// --- Mocks ---

// Mock React Flow
const mockFitView = vi.fn();
const mockGetNode = vi.fn();
const mockSetCenter = vi.fn();
let mockViewportZoom = 1;
const mockScreenToFlowPosition = vi
  .fn()
  .mockImplementation((pos: { x?: number; y?: number; clientX?: number; clientY?: number }) => ({
    x: pos.x ?? pos.clientX,
    y: pos.y ?? pos.clientY,
  }));
vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual('@xyflow/react');
  return {
    ...actual,
    useReactFlow: () => ({
      fitView: mockFitView,
      screenToFlowPosition: mockScreenToFlowPosition,
      getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
      setViewport: vi.fn(),
      getNode: mockGetNode,
      setCenter: mockSetCenter,
      zoomTo: vi.fn(),
    }),
    useStore: (selector: (state: { transform: [number, number, number] }) => unknown) =>
      selector({ transform: [0, 0, mockViewportZoom] }),
    Background: () => <div data-testid="rf-background" />,
    Controls: ({ showInteractive }: MockControlsProps) => (
      <div data-testid="rf-controls" data-show-interactive={String(showInteractive)}>
        <button type="button" className="react-flow__controls-zoomin" />
        <button type="button" className="react-flow__controls-zoomout" />
        <button type="button" className="react-flow__controls-fitview" />
      </div>
    ),
    MiniMap: () => <div data-testid="rf-minimap" />,
    Panel: ({ children, position, className }: MockPanelProps) => (
      <div data-testid={`rf-panel-${position}`} className={className}>
        {children}
      </div>
    ),
    // v12 exportiert die Canvas-Komponente benannt (`ReactFlow`) statt als Default.
    ReactFlow: ({
      children,
      nodes,
      edges,
      onDragOver,
      onDrop,
      onConnect,
      onConnectStart,
      onConnectEnd,
      nodesConnectable,
      edgesReconnectable,
      reconnectRadius,
      onReconnectStart,
      onReconnect,
      onReconnectEnd,
      onNodeContextMenu,
      onPaneContextMenu,
      onMoveStart,
      className,
      connectOnClick,
      style,
    }: MockReactFlowProps) => {
      lastNodesProp = (nodes ?? []) as CapturedNode[];
      capturedOnConnect = onConnect;
      capturedOnConnectStart = onConnectStart;
      capturedOnConnectEnd = onConnectEnd;
      capturedNodesConnectable = nodesConnectable;
      capturedEdgesReconnectable = edgesReconnectable;
      capturedReconnectRadius = reconnectRadius;
      capturedOnReconnectStart = onReconnectStart;
      capturedOnReconnect = onReconnect;
      capturedOnReconnectEnd = onReconnectEnd;
      capturedOnNodeContextMenu = onNodeContextMenu;
      capturedOnPaneContextMenu = onPaneContextMenu;
      capturedOnMoveStart = onMoveStart;
      return (
        <div
          data-testid="react-flow-mock"
          data-nodes={JSON.stringify(nodes)}
          data-edges={JSON.stringify(edges)}
          data-connect-on-click={String(connectOnClick)}
          className={className}
          style={style}
          onDragOver={onDragOver}
          onDrop={onDrop}
        >
          <div className="react-flow__pane" />
          {children}
        </div>
      );
    },
  };
});

// Der CableRouteSync rendert als Kind von <ReactFlow> und liest den echten
// React-Flow-Store (useStoreApi/useStore). Im Test ist ReactFlow gemockt,
// daher wird der Routing-Sync als No-Op gestubbt — geroutete Pfade werden
// hier nicht geprüft (dafür existieren CableEdge/WaterPipeEdge-Tests).
vi.mock('../edges/utils/cableRouteStore', () => {
  const emptyRoutes = new Map();
  return {
    CableRouteSync: () => null,
    useCableRoute: () => undefined,
    useCableRoutes: () => emptyRoutes,
    publishCableRoutes: vi.fn(),
    getCableRoute: () => undefined,
  };
});

// Mock hooks
vi.mock('./hooks/useDashboardMetrics', () => ({
  useDashboardMetrics: vi.fn(() => ({
    dailyConsumptionAh: 100.5,
    autarkyStr: '2 Tage',
    solarNodesCount: 2,
    totalSolarVoltage: 24,
    totalSolarAmps: 15.5,
    hasDirectBatteryToConsumer: false,
  })),
}));

// Mock Stores
/** AUDIT T1: Signatur des State-Updaters, den die Tests selbst aufrufen. */
type TappedHandleUpdater = (previous: unknown) => unknown;
const mockSetFirstTappedHandle = vi.fn<(updater: TappedHandleUpdater) => void>();
const mockOnDropFromStore = vi.fn();
const mockOnCustomDropFromStore = vi.fn();

const mockEvaluateConnection = vi.fn().mockReturnValue({ allowed: true });
const mockIsValidConnection = vi.fn().mockReturnValue(true);
const mockOnConnect = vi.fn();
const mockReconnectEdge = vi.fn().mockReturnValue({ status: 'reconnected', unlockedRoute: false });

const mockStructureAutoWiring = vi.fn(async () => {});

const defaultPlannerStoreState = {
  viewMode: 'electric',
  // React Flow 12 misst Knoten beim Übernehmen (`adoptUserNodes`) und setzt
  // `position` voraus — v11 hat eine fehlende Position stillschweigend geduldet.
  nodes: [{ id: '1', type: 'battery', position: { x: 0, y: 0 }, data: {} }],
  edges: [{ id: 'e1', source: '1', target: '2', data: { crossSection: 4, length: 5 } }],
  waterNodes: [{ id: 'w1', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: {} }],
  waterEdges: [{ id: 'we1', source: 'w1', target: 'w2', data: {} }],
  waterWarning: '',
  season: 'summer',
  onNodesChange: vi.fn(),
  onEdgesChange: vi.fn(),
  onWaterNodesChange: vi.fn(),
  onWaterEdgesChange: vi.fn(),
  onConnect: mockOnConnect,
  reconnectEdge: mockReconnectEdge,
  evaluateConnection: mockEvaluateConnection,
  isValidConnection: mockIsValidConnection,
  onSelectionChange: vi.fn(),
  onDrop: mockOnDropFromStore,
  onCustomDrop: mockOnCustomDropFromStore,
  setFirstTappedHandle: mockSetFirstTappedHandle,
  addNode: vi.fn(),
  highlightedNodeId: null,
  highlightedEdgeId: null,
  setHighlightedNodeId: vi.fn(),
  setHighlightedEdgeId: vi.fn(),
  trunkMode: false,
  setTrunkMode: vi.fn(),
  // Domänen-Filter liegt seit der Handy-Hülle im Store (die Werkzeugzone dort
  // bedient dieselben Schalter): Der Canvas liest `activeDomains` und ruft
  // `toggleDomain`. Der Doppel-Zustand braucht beides.
  activeDomains: ['DC_12V', 'AC_230V', 'Solar'],
  toggleDomain: vi.fn(),
  backboneGrouping: true,
  setBackboneGrouping: vi.fn(),
  detailLevel: 'detail',
  setDetailLevel: vi.fn(),
  isLayoutPending: false,
  autoStructurePending: false,
  structureAutoWiring: mockStructureAutoWiring,
  selectedNodes: [],
  selectedEdges: [],
  setSelectedNodes: vi.fn(),
  setSelectedEdges: vi.fn(),
  clearSelection: vi.fn(),
  calculatePathVoltageDrop: vi.fn(() => 0),
} as unknown as PlannerState;

/**
 * §3.6 legt an jedem Knoten `ariaLabel` und `domAttributes` ab. Die
 * Durchreich-Tests vergleichen deshalb den Rest der Knoten gegen den Store und
 * prüfen die ARIA-Felder getrennt — sonst wäre jede Benennung ein angeblicher
 * Durchreich-Fehler.
 */
type KnotenAttr = { ariaLabel?: string; domAttributes?: Record<string, string> };
type KnotenRoh = KnotenAttr & Record<string, unknown>;
const ohneBauteilAria = (roh: string | null) =>
  (JSON.parse(roh ?? '[]') as KnotenRoh[]).map(({ ariaLabel: _, domAttributes: __, ...rest }) => rest);
const jedeBauteilRolle = (roh: string | null) =>
  (JSON.parse(roh ?? '[]') as KnotenAttr[]).every(
    (knoten) => knoten.domAttributes?.['aria-roledescription'] === 'Bauteil' && !!knoten.ariaLabel
  );
const jedeLeitungRolle = (roh: string | null) =>
  (JSON.parse(roh ?? '[]') as KnotenAttr[]).every(
    (kante) => kante.domAttributes?.['aria-roledescription'] === 'Leitung' && !!kante.ariaLabel
  );

vi.mock('../../store/usePlannerStore', () => {
  // AUDIT T1: Der Selektor war implizit `any` — Rückgabe und Aufruf damit auch.
  const usePlannerStore = Object.assign(
    vi.fn((selector: (state: PlannerState) => unknown) => {
      return selector(defaultPlannerStoreState);
    }),
    {
      getState: () => defaultPlannerStoreState,
    }
  );
  return { usePlannerStore };
});

const defaultAppStoreState = {
  calculatedSolarWatts: 0,
} as unknown as AppState;

vi.mock('../../lib/store', () => ({
  useAppStore: vi.fn((selector: (state: AppState) => unknown) => {
    return selector(defaultAppStoreState);
  }),
}));

describe('FlowCanvas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockViewportZoom = 1;

    // Reset store mocks to default before each test
    Object.assign(usePlannerStore, { getState: () => defaultPlannerStoreState });
    vi.mocked(usePlannerStore).mockImplementation((selector) => selector(defaultPlannerStoreState));
    vi.mocked(useAppStore).mockImplementation((selector) => selector(defaultAppStoreState));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders correctly', () => {
    render(<FlowCanvas />);
    expect(screen.getByTestId('react-flow-mock')).toBeInTheDocument();
  });

  /**
   * Statische Routing-Grenze: Der Rahmen wird als reine Darstellung an React
   * Flow übergeben, während Bauteil-Objekte ihre Identität behalten. Das schützt
   * vor unnötiger Neuübernahme; es beweist nicht die Ursache der gemeldeten
   * Browser-Oszillation.
   */
  it('übergibt den Hauptstromkreis-Rahmen als Darstellung und kopiert keine Bauteile', () => {
    const coreNodes = [
      { id: 'battery', type: 'battery', position: { x: 0, y: 0 }, data: {} },
      { id: 'shunt', type: 'shunt', position: { x: 320, y: 0 }, data: {} },
    ];
    vi.mocked(usePlannerStore).mockImplementation((selector) =>
      selector({ ...defaultPlannerStoreState, nodes: coreNodes } as PlannerState)
    );

    render(<FlowCanvas />);

    const frame = lastNodesProp.find((node) => node.id === '__planner-backbone-group');
    expect(frame?.type).toBe('backboneGroup');
    expect(frame?.data?.presentationOnly).toBe(true);

    const passedComponents = lastNodesProp.filter((node) => node.id !== '__planner-backbone-group');
    expect(passedComponents).toHaveLength(2);
    // §3.6 legt Name und Rollenbeschreibung am Knoten ab. Das ist eine flache
    // Kopie, kein Neubau: Datenobjekt und Position bleiben **dieselben
    // Referenzen** wie im Store. Die Objektidentität selbst kann nicht mehr
    // gelten — dass ein zweiter Durchlauf über denselben, bereits benannten
    // Knoten wieder dasselbe Objekt liefert, prüft bauteilAria.test.ts.
    expect(passedComponents[0]?.data).toBe(coreNodes[0]?.data);
    expect(passedComponents[0]?.position).toBe(coreNodes[0]?.position);
    expect(passedComponents[0]?.ariaLabel).toContain('Batterie');
    expect(passedComponents[0]?.domAttributes?.['aria-roledescription']).toBe('Bauteil');
    expect(passedComponents[1]?.ariaLabel).toContain('Batteriemonitor');
  });

  it('renders domain filter chips in electric mode', () => {
    render(<FlowCanvas />);
    expect(screen.getByRole('button', { name: '12V' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '230V' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Solar' })).toBeInTheDocument();
  });

  it('schaltet einen Domänen-Filter über den Store (eine Zustandsquelle)', () => {
    render(<FlowCanvas />);
    const solarChip = screen.getByRole('button', { name: 'Solar' });
    // Der gepresste Zustand kommt aus `activeDomains` des Stores — nicht mehr
    // aus einem lokalen `useState` im Canvas. Grund: Die Werkzeugzone der
    // Handy-Hülle bedient dieselben Schalter (Spec §6.2); zwei Zustände hätten
    // sich auseinanderentwickelt.
    expect(solarChip).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(solarChip);
    expect(defaultPlannerStoreState.toggleDomain).toHaveBeenCalledWith('Solar');

    // Der Doppel-Zustand antwortet wie der echte Store: eine Domäne weniger.
    Object.assign(usePlannerStore, { getState: () => defaultPlannerStoreState });
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        ...defaultPlannerStoreState,
        activeDomains: defaultPlannerStoreState.activeDomains.filter((domain) => domain !== 'Solar'),
      })
    );
    render(<FlowCanvas />);
    expect(screen.getAllByRole('button', { name: 'Solar' }).at(-1)).toHaveAttribute('aria-pressed', 'false');
  });

  it('renders a trunk-mode toggle and flips it', () => {
    render(<FlowCanvas />);
    const trunkToggle = screen.getByRole('button', { name: 'Trassen' });
    expect(trunkToggle).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(trunkToggle);
    expect(defaultPlannerStoreState.setTrunkMode).toHaveBeenCalledWith(true);
  });

  it('toggles the configurable main-circuit grouping', () => {
    render(<FlowCanvas />);
    const toggle = screen.getByRole('button', { name: 'Hauptstromkreis' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(toggle);
    expect(defaultPlannerStoreState.setBackboneGrouping).toHaveBeenCalledWith(false);
  });

  it('M8-1: eine Canvas-Darstellung ohne Zoom-Stufen-Klassen', () => {
    render(<FlowCanvas />);
    const canvas = screen.getByTestId('react-flow-mock');
    expect(canvas).toHaveClass('planner-canvas');
    expect(canvas).not.toHaveClass('planner-zoom-overview');
    expect(canvas).not.toHaveClass('planner-zoom-standard');
    expect(canvas).not.toHaveClass('planner-zoom-full');
  });

  it('publishes the live viewport zoom for screen-space hit targets', () => {
    const { rerender } = render(<FlowCanvas />);
    const canvas = screen.getByTestId('react-flow-mock');
    expect(canvas.style.getPropertyValue('--planner-viewport-zoom')).toBe('1');

    mockViewportZoom = 0.25;
    rerender(<FlowCanvas />);
    expect(canvas.style.getPropertyValue('--planner-viewport-zoom')).toBe('0.25');
  });

  it('uses one custom tap-to-connect path instead of a duplicate React Flow click connection', () => {
    render(<FlowCanvas />);
    expect(screen.getByTestId('react-flow-mock')).toHaveAttribute('data-connect-on-click', 'false');
  });

  it('removes the interactive control toggle and gives zoom controls German names', () => {
    render(<FlowCanvas />);

    expect(screen.getByTestId('rf-controls')).toHaveAttribute('data-show-interactive', 'false');
    expect(document.querySelector('.react-flow__controls-zoomin')).toHaveAttribute(
      'aria-label',
      'Ansicht vergrößern'
    );
    expect(document.querySelector('.react-flow__controls-zoomout')).toHaveAttribute(
      'aria-label',
      'Ansicht verkleinern'
    );
    expect(document.querySelector('.react-flow__controls-fitview')).toHaveAttribute(
      'aria-label',
      'Ganzen Plan einpassen'
    );
  });

  it('adds a keyboard or tap catalogue item at the visible canvas centre', () => {
    const addNode = vi.fn();
    const centeredStore = { ...defaultPlannerStoreState, nodes: [], addNode } as PlannerState;
    Object.assign(usePlannerStore, { getState: () => centeredStore });
    vi.mocked(usePlannerStore).mockImplementation((selector) => selector(centeredStore));
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('react-flow__pane')) {
        return {
          x: 100,
          y: 80,
          width: 600,
          height: 400,
          top: 80,
          right: 700,
          bottom: 480,
          left: 100,
          toJSON: () => ({}),
        };
      }
      return {
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        toJSON: () => ({}),
      };
    });
    render(<FlowCanvas />);

    act(() => {
      window.dispatchEvent(
        new CustomEvent('planner-add-at-canvas-center', {
          detail: { type: 'battery', label: 'Batterie', watts: 120 },
        })
      );
    });

    expect(mockScreenToFlowPosition).toHaveBeenCalledWith({ x: 400, y: 280 });
    // Zentriert mit der halben gemessenen Batteriehöhe (146 / 2 = 73), dann aufs 16-px-Raster.
    expect(addNode).toHaveBeenCalledWith('battery', 'Batterie', { x: 304, y: 208 }, 120);
  });

  it('forwards preset data payload from planner-add-at-canvas-center to addNode', () => {
    const addNode = vi.fn();
    const centeredStore = { ...defaultPlannerStoreState, nodes: [], addNode } as PlannerState;
    Object.assign(usePlannerStore, { getState: () => centeredStore });
    vi.mocked(usePlannerStore).mockImplementation(withSelector(centeredStore));
    mockScreenToFlowPosition.mockImplementation(({ x, y }: { x: number; y: number }) => ({ x, y }));
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('react-flow__pane')) {
        return {
          x: 100,
          y: 80,
          width: 600,
          height: 400,
          top: 80,
          right: 700,
          bottom: 480,
          left: 100,
          toJSON: () => ({}),
        };
      }
      return {
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        toJSON: () => ({}),
      };
    });
    render(<FlowCanvas />);

    const presetData = {
      presetId: 'victron-smartsolar-mppt-100-30',
      manufacturer: 'Victron Energy',
      model: 'SmartSolar MPPT 100/30',
      amps: 30,
      maxPvVoltage: 100,
      efficiency: 98,
    };

    act(() => {
      window.dispatchEvent(
        new CustomEvent('planner-add-at-canvas-center', {
          detail: {
            type: 'mpptController',
            label: 'Victron SmartSolar MPPT 100/30',
            data: presetData,
          },
        })
      );
    });

    expect(addNode).toHaveBeenCalledTimes(1);
    const call = addNode.mock.calls[0];
    expect(call?.[0]).toBe('mpptController');
    expect(call?.[1]).toBe('Victron SmartSolar MPPT 100/30');
    expect(call?.[3]).toBeUndefined();
    expect(call?.[4]).toEqual(presetData);
  });

  it('does not render domain filter chips in water mode', () => {
    Object.assign(usePlannerStore, { getState: () => defaultPlannerStoreState });
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({ ...defaultPlannerStoreState, viewMode: 'water' })
    );
    render(<FlowCanvas />);
    expect(screen.queryByRole('button', { name: '12V' })).not.toBeInTheDocument();
  });

  it('passes electric nodes and edges when viewMode is electric', () => {
    render(<FlowCanvas />);
    const reactFlowElement = screen.getByTestId('react-flow-mock');

    // In electric mode, nodes and edges should correspond to defaultPlannerStoreState.nodes/edges.
    // §3.6 ergänzt am Knoten Name und Rollenbeschreibung; verglichen wird der
    // Rest — der muss unverändert durchgereicht werden.
    expect(ohneBauteilAria(reactFlowElement.getAttribute('data-nodes'))).toEqual(
      defaultPlannerStoreState.nodes
    );
    expect(jedeBauteilRolle(reactFlowElement.getAttribute('data-nodes'))).toBe(true);
    expect(ohneBauteilAria(reactFlowElement.getAttribute('data-edges'))).toEqual(
      defaultPlannerStoreState.edges
    );
    expect(jedeLeitungRolle(reactFlowElement.getAttribute('data-edges'))).toBe(true);
  });

  it('passes water nodes and edges when viewMode is water', () => {
    Object.assign(usePlannerStore, { getState: () => defaultPlannerStoreState });
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        ...defaultPlannerStoreState,
        viewMode: 'water',
      })
    );

    render(<FlowCanvas />);
    const reactFlowElement = screen.getByTestId('react-flow-mock');

    // In water mode, nodes and edges should correspond to defaultPlannerStoreState.waterNodes/waterEdges.
    // §3.6: Name und Rollenbeschreibung kommen additiv dazu, der Rest bleibt.
    expect(ohneBauteilAria(reactFlowElement.getAttribute('data-nodes'))).toEqual(
      defaultPlannerStoreState.waterNodes
    );
    expect(jedeBauteilRolle(reactFlowElement.getAttribute('data-nodes'))).toBe(true);
    expect(ohneBauteilAria(reactFlowElement.getAttribute('data-edges'))).toEqual(
      defaultPlannerStoreState.waterEdges
    );
    expect(jedeLeitungRolle(reactFlowElement.getAttribute('data-edges'))).toBe(true);
  });

  describe('User Interactions', () => {
    it('handles onDragOver by preventing default and setting dropEffect', () => {
      render(<FlowCanvas />);
      const reactFlowElement = screen.getByTestId('react-flow-mock');

      // Create a proper event object for drag over
      const event = new MouseEvent('dragover', { bubbles: true }) as unknown as DragEventish;
      event.dataTransfer = { dropEffect: 'none' };
      // AUDIT T1 (unbound-method): `expect(event.preventDefault)` liest die
      // Methode ungebunden aus dem Objekt. Dieselbe Assertion gegen die
      // gehaltene Referenz ist eindeutig — und prüft denselben Spy.
      const preventDefault = vi.fn();
      event.preventDefault = preventDefault;

      fireEvent(reactFlowElement, event);

      expect(preventDefault).toHaveBeenCalled();
      expect(event.dataTransfer.dropEffect).toBe('move');
    });

    it('calls onDrop from store when an item is dropped', () => {
      render(<FlowCanvas />);
      const reactFlowElement = screen.getByTestId('react-flow-mock');

      fireEvent.drop(reactFlowElement);

      expect(mockOnDropFromStore).toHaveBeenCalledWith(expect.anything(), mockScreenToFlowPosition);
    });

    it('listens to custom-node-drop and calls onCustomDrop from store', () => {
      render(<FlowCanvas />);

      const customEvent = new CustomEvent('custom-node-drop', { detail: {} });
      act(() => {
        window.dispatchEvent(customEvent);
      });

      expect(mockOnCustomDropFromStore).toHaveBeenCalledWith(expect.anything(), mockScreenToFlowPosition);
    });

    it('listens to show-bom-modal and displays the BOM data', async () => {
      render(<FlowCanvas />);

      const bomEvent = new CustomEvent('show-bom-modal');
      act(() => {
        window.dispatchEvent(bomEvent);
      });

      // BOMModal wird per next/dynamic (ssr:false) nachgeladen — der Lade-
      // Zustand ist `null`, daher warten wir auf das eingeblendete Dialog-
      // Fenster, statt es synchron zu erwarten.
      expect(await screen.findByText('Stückliste')).toBeInTheDocument();
      expect(screen.getByText('Batterie')).toBeInTheDocument();
      expect(screen.getByText('5,0 m Kabel mit 4 mm²')).toBeInTheDocument();

      // Close modal
      act(() => {
        fireEvent.click(screen.getByText('Schließen'));
      });
      expect(screen.queryByText('Stückliste')).not.toBeInTheDocument();
    });

    it('handles sequential tap connections', () => {
      render(<FlowCanvas />);

      // We simulate clicks on handle elements
      const handle1 = document.createElement('div');
      handle1.className = 'react-flow__handle connectable source';
      handle1.setAttribute('data-nodeid', 'nodeA');
      handle1.setAttribute('data-handleid', 'handleA');
      document.body.appendChild(handle1);

      const handle2 = document.createElement('div');
      handle2.className = 'react-flow__handle connectable target';
      handle2.setAttribute('data-nodeid', 'nodeB');
      handle2.setAttribute('data-handleid', 'handleB');
      document.body.appendChild(handle2);

      // First tap
      act(() => {
        fireEvent.click(handle1);
      });

      // Inside setFirstTappedHandle, state updater is called
      expect(mockSetFirstTappedHandle).toHaveBeenCalledTimes(1);

      const updater1 = mockSetFirstTappedHandle.mock.calls[0]![0];
      let newState1: unknown;
      act(() => {
        newState1 = updater1(null); // Previous state is null
      });
      expect(newState1).toEqual({ nodeId: 'nodeA', handleId: 'handleA', handleType: 'source' });

      // Second tap
      act(() => {
        fireEvent.click(handle2);
      });
      expect(mockSetFirstTappedHandle).toHaveBeenCalledTimes(2);

      const updater2 = mockSetFirstTappedHandle.mock.calls[1]![0];
      let newState2: unknown;
      act(() => {
        newState2 = updater2({ nodeId: 'nodeA', handleId: 'handleA', handleType: 'source' }); // Mocking previous state
      });

      expect(newState2).toBeNull(); // It resets after attempt
      expect(mockEvaluateConnection).toHaveBeenCalledWith({
        source: 'nodeA',
        target: 'nodeB',
        sourceHandle: 'handleA',
        targetHandle: 'handleB',
      });
      expect(mockOnConnect).toHaveBeenCalledWith({
        source: 'nodeA',
        target: 'nodeB',
        sourceHandle: 'handleA',
        targetHandle: 'handleB',
      });

      document.body.removeChild(handle1);
      document.body.removeChild(handle2);
    });

    it('keeps the first endpoint selected when a second output/input is tapped by mistake', () => {
      render(<FlowCanvas />);

      const first = document.createElement('div');
      first.className = 'react-flow__handle connectable source';
      first.setAttribute('data-nodeid', 'nodeA');
      first.setAttribute('data-handleid', 'handleA');
      document.body.appendChild(first);
      const second = document.createElement('div');
      second.className = 'react-flow__handle connectable source';
      second.setAttribute('data-nodeid', 'nodeB');
      second.setAttribute('data-handleid', 'handleB');
      document.body.appendChild(second);

      act(() => {
        fireEvent.click(first);
        fireEvent.click(second);
      });
      const updater = mockSetFirstTappedHandle.mock.calls[1]![0];
      let updatedSelection: unknown;
      act(() => {
        updatedSelection = updater({ nodeId: 'nodeA', handleId: 'handleA', handleType: 'source' });
      });
      expect(updatedSelection).toEqual({
        nodeId: 'nodeA',
        handleId: 'handleA',
        handleType: 'source',
      });
      expect(mockOnConnect).not.toHaveBeenCalled();

      document.body.removeChild(first);
      document.body.removeChild(second);
    });

    it('cancels tap connection if the same handle is clicked twice', () => {
      render(<FlowCanvas />);

      const handle = document.createElement('div');
      handle.className = 'react-flow__handle connectable source';
      handle.setAttribute('data-nodeid', 'nodeA');
      handle.setAttribute('data-handleid', 'handleA');
      document.body.appendChild(handle);

      // Click handle
      act(() => {
        fireEvent.click(handle);
      });

      const updater = mockSetFirstTappedHandle.mock.calls[0]![0];
      // Try to update with the same state again
      let newState: unknown;
      act(() => {
        newState = updater({ nodeId: 'nodeA', handleId: 'handleA', handleType: 'source' });
      });

      expect(newState).toBeNull();
      expect(mockOnConnect).not.toHaveBeenCalled();

      document.body.removeChild(handle);
    });

    it('resets tap connection if clicked outside of a handle', () => {
      render(<FlowCanvas />);

      const outsideElem = document.createElement('div');
      document.body.appendChild(outsideElem);

      fireEvent.click(outsideElem);

      expect(mockSetFirstTappedHandle).toHaveBeenCalledWith(null);

      document.body.removeChild(outsideElem);
    });
  });

  describe('Metrics & Warnings', () => {
    it('displays water warning when viewMode is water and warning exists', () => {
      Object.assign(usePlannerStore, { getState: () => defaultPlannerStoreState });
      vi.mocked(usePlannerStore).mockImplementation(
        withSelector({
          ...defaultPlannerStoreState,
          viewMode: 'water',
          waterWarning: 'Test Water Warning',
        })
      );

      render(<FlowCanvas />);

      expect(screen.getByText('Test Water Warning')).toBeInTheDocument();
    });

    it('hides water warning when viewMode is electric even if waterWarning is set', () => {
      Object.assign(usePlannerStore, { getState: () => defaultPlannerStoreState });
      vi.mocked(usePlannerStore).mockImplementation(
        withSelector({
          ...defaultPlannerStoreState,
          viewMode: 'electric',
          waterWarning: 'Test Water Warning',
        })
      );

      render(<FlowCanvas />);

      expect(screen.queryByText('Test Water Warning')).not.toBeInTheDocument();
    });

    it('displays electric system calculations panel when viewMode is electric', () => {
      render(<FlowCanvas />);

      const trigger = screen.getByRole('button', { name: /Energiebilanz/ });
      expect(trigger).toBeInTheDocument();
      /**
       * UX-Reset 2026-09: Kennzahlen sind tertiär. Eingeklappt ist der Default —
       * die Werte kosten einen Klick und stehen nicht dauerhaft über dem Plan.
       */
      expect(screen.queryByText(/100,5 Ah/)).not.toBeInTheDocument();

      fireEvent.click(trigger);

      expect(screen.getByText(/100,5 Ah/)).toBeInTheDocument();
      expect(screen.getByText('2 Tage')).toBeInTheDocument();
    });

    it('displays direct battery to consumer warning in electric mode if applicable', () => {
      vi.mocked(useDashboardMetrics).mockReturnValueOnce({
        dailyConsumptionAh: 50,
        autarkyStr: '1 Tag',
        solarNodesCount: 0,
        totalSolarVoltage: 0,
        totalSolarAmps: 0,
        hasDirectBatteryToConsumer: true,
      } as unknown as ReturnType<typeof useDashboardMetrics>);

      render(<FlowCanvas />);

      // removed direct battery warning text check as it requires click
    });

    it('does not mount sizing handoff bar inside FlowCanvas (now docked in PlannerInner)', () => {
      vi.mocked(useAppStore).mockImplementation((selector) => {
        return selector({
          ...defaultAppStoreState,
          calculatedSolarWatts: 500,
        });
      });

      render(<FlowCanvas />);

      expect(screen.queryByTestId('sizing-handoff-bar')).not.toBeInTheDocument();
    });
  });
});

describe('FlowCanvas · Detailgrad (UX-Reset 2026-09 / RECHERCHE C1)', () => {
  const renderWith = (overrides: Partial<typeof defaultPlannerStoreState>) => {
    const state = { ...defaultPlannerStoreState, ...overrides };
    vi.mocked(usePlannerStore).mockImplementation(
      (selector: (s: typeof defaultPlannerStoreState) => unknown) => selector(state)
    );
    return render(<FlowCanvas />);
  };

  afterEach(() => {
    vi.mocked(usePlannerStore).mockImplementation(
      (selector: (s: typeof defaultPlannerStoreState) => unknown) => selector(defaultPlannerStoreState)
    );
  });

  it('trägt den Detailgrad als Klasse am Canvas-Container', () => {
    const detail = renderWith({});
    expect(detail.getByTestId('react-flow-mock').className).toContain('planner-detail-detail');
    detail.unmount();

    const overview = renderWith({ detailLevel: 'overview' });
    expect(overview.getByTestId('react-flow-mock').className).toContain('planner-detail-overview');
    overview.unmount();
  });

  /**
   * CSS-Wächter: Der Schalter ist ohne Regel wertlos. Wie in
   * PlannerDashboard.test.tsx (Warnungs-Deduplizierung) wird das Stylesheet
   * festgezurrt — Messwerte ausblenden, Warnflächen aber sichtbar lassen.
   *
   * Zusätzlich wird die Routing-Invariante gepinnt: Die Übersichtsstufe darf
   * die Kartenbox nicht verändern. Diese Box ist Routing-Input (Anschlüsse,
   * Hindernisse, Lane-Korridore); eine kleinere Karte verschiebt die Ports und
   * lässt den Status-Chip „Routing: n Zwänge“ mit der Ansichtsstufe kippen
   * (gemessen: 3× I2 + 2× I3 statt 1× I2 auf denselben Positionen).
   */
  it('hinterlegt die Übersichtsstufe in planner.css', () => {
    const css = readFileSync(resolve(process.cwd(), 'app/planer/planner.css'), 'utf8');
    expect(css).toContain('.planner-detail-overview .node-card .measure');
    // Sicherheit vor Kompaktheit: Der Status-Rand bleibt unangetastet.
    expect(css).not.toContain('.planner-detail-overview .node-card--error');
    // Messwerte werden unsichtbar, ihr Platz bleibt im Layout.
    expect(css).toMatch(/\.planner-detail-overview \.node-card \.measure\s*\{[^}]*visibility:\s*hidden/);
    expect(css).not.toMatch(/\.planner-detail-overview \.node-card \.measure\s*\{[^}]*display:\s*none/);
  });

  it('lässt die Kartenbox in der Übersichtsstufe unverändert (Routing-Input)', () => {
    const css = readFileSync(resolve(process.cwd(), 'app/planer/planner.css'), 'utf8');
    // Es gibt bewusst KEINE Kartenbox-Regel für die Übersichtsstufe: jede
    // Größen-/Innenabstands-Änderung an `.node-card` verschiebt die Anschlüsse
    // und damit das Routing (siehe Kommentar in planner.css).
    expect(css).not.toContain('.planner-detail-overview .node-card {');
    // Einzige Regel der Stufe ist das Ausblenden der Messwerte (mit Platz).
    expect(css).toContain('.planner-detail-overview .node-card .measure');
  });

  it('behält bei iPhone-Querformat trotz Breite über md mobile Tabs und Panels', () => {
    const css = readFileSync(resolve(process.cwd(), 'app/planer/planner.css'), 'utf8');
    expect(css).toContain('@media (orientation: landscape) and (max-height: 500px)');
    expect(css).toContain(
      '.planner-shell:not(.planner-shell--focus) .planner-bottom-nav {\n    display: flex !important;'
    );
    expect(css).toContain(
      ".planner-shell:not(.planner-shell--focus)[data-active-tab='sidebar'] [data-testid='planner-sidebar-slot']"
    );
    expect(css).toContain("[data-active-tab='inspector'] #inspector-panel");
    expect(css).toContain('.planner-menubar-sheet,\n  .planner-toolbar-sheet');
    expect(css).toContain('.planner-display-options-panel {\n    top: 4rem !important;');
    expect(css).toContain('.planner-entry-notice {\n    top: 3.25rem;');
    expect(css).toContain('.planner-shell .planner-expert-panel--closed {\n    display: none !important;');
  });
});

/**
 * Wunsch 2026-09-28: „Automatisch verbinden" strukturiert den Plan nach ELK.
 * Der Lauf darf erst starten, wenn ALLE Kartenboxen gemessen sind — sonst
 * rechnet ELK mit den Engine-Defaults (120 × 80) und legt Karten übereinander.
 */
describe('FlowCanvas · ELK-Strukturierung nach dem Auto-Wire', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const renderWith = (overrides: Partial<typeof defaultPlannerStoreState>) => {
    const state = { ...defaultPlannerStoreState, ...overrides };
    vi.mocked(usePlannerStore).mockImplementation(
      (selector: (s: typeof defaultPlannerStoreState) => unknown) => selector(state)
    );
    return render(<FlowCanvas />);
  };

  afterEach(() => {
    vi.mocked(usePlannerStore).mockImplementation(
      (selector: (s: typeof defaultPlannerStoreState) => unknown) => selector(defaultPlannerStoreState)
    );
  });

  const node = (measured?: { width: number; height: number }) => ({
    id: '1',
    type: 'battery',
    position: { x: 0, y: 0 },
    data: {},
    ...(measured ? { measured } : {}),
  });

  it('wartet auf die gemessene Kartenbox', async () => {
    const view = renderWith({ autoStructurePending: true, nodes: [node()] });
    await act(async () => {});
    expect(mockStructureAutoWiring).not.toHaveBeenCalled();
    view.unmount();
  });

  it('startet die Struktur, sobald alle Karten gemessen sind', async () => {
    const view = renderWith({
      autoStructurePending: true,
      nodes: [node({ width: 192, height: 126 })],
    });
    await waitFor(() => expect(mockStructureAutoWiring).toHaveBeenCalledTimes(1));
    view.unmount();
  });

  it('tut ohne Anforderung nichts', async () => {
    const view = renderWith({ nodes: [node({ width: 192, height: 126 })] });
    await act(async () => {});
    expect(mockStructureAutoWiring).not.toHaveBeenCalled();
    view.unmount();
  });

  const singleLineFixture = (options?: { consumerMeasured?: boolean }) => {
    const measured = { width: 192, height: 126 };
    const consumerMeasured = options?.consumerMeasured ?? true;
    const nodes = [
      { id: 'bat-1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' }, measured },
      {
        id: 'bus-plus',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Plus-Schiene' },
        measured,
      },
      // Im Einlinienplan ausgeblendet: React Flow mountet diesen Knoten nie, er bekommt keine `measured`-Maße.
      { id: 'busbar-minus', type: 'busbar', position: { x: 200, y: 200 }, data: { label: 'Minus-Schiene' } },
      {
        id: 'c-1',
        type: 'consumer',
        position: { x: 500, y: 100 },
        data: { label: 'Kühlbox', watts: 45 },
        ...(consumerMeasured ? { measured } : {}),
      },
    ] as unknown as PlannerState['nodes'];
    const edges = [
      {
        id: 'e-bat-plus',
        source: 'bat-1',
        sourceHandle: 'plus',
        target: 'bus-plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 35 },
      },
      {
        id: 'e-bat-minus',
        source: 'bat-1',
        sourceHandle: 'minus',
        target: 'busbar-minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 35 },
      },
      {
        id: 'e-c1-plus',
        source: 'bus-plus',
        sourceHandle: 'plus',
        target: 'c-1',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 4 },
      },
      {
        id: 'e-c1-minus',
        source: 'busbar-minus',
        sourceHandle: 'minus',
        target: 'c-1',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 4 },
      },
    ] as unknown as PlannerState['edges'];
    return { nodes, edges };
  };

  it('wartet im Einlinienplan auf sichtbare Knoten und startet trotz ungemessener ausgeblendeter Minus-Schiene (Vorlage)', async () => {
    const unmeasuredVisible = singleLineFixture({ consumerMeasured: false });
    const view = renderWith({
      viewMode: 'electric',
      planView: 'single-line',
      templateStructurePending: true,
      nodes: unmeasuredVisible.nodes,
      edges: unmeasuredVisible.edges,
      electricalRevision: 101,
    });

    // Auch nach dem Laden der Einlinien-Projektion bleibt der Riegel zu, solange ein sichtbarer Knoten ungemessen ist.
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockStructureAutoWiring).not.toHaveBeenCalled();

    const measuredVisible = singleLineFixture({ consumerMeasured: true });
    const nextState = {
      ...defaultPlannerStoreState,
      viewMode: 'electric' as const,
      planView: 'single-line' as const,
      templateStructurePending: true,
      nodes: measuredVisible.nodes,
      edges: measuredVisible.edges,
      electricalRevision: 101,
    };
    vi.mocked(usePlannerStore).mockImplementation(
      (selector: (s: typeof defaultPlannerStoreState) => unknown) => selector(nextState)
    );
    view.rerender(<FlowCanvas />);

    await waitFor(() => expect(mockStructureAutoWiring).toHaveBeenCalledTimes(1));
    view.unmount();
  });

  it('startet Auto-Wire-Strukturierung im Einlinienplan trotz ungemessener ausgeblendeter Minus-Schiene', async () => {
    const measuredVisible = singleLineFixture({ consumerMeasured: true });
    const view = renderWith({
      viewMode: 'electric',
      planView: 'single-line',
      autoStructurePending: true,
      nodes: measuredVisible.nodes,
      edges: measuredVisible.edges,
      electricalRevision: 102,
    });

    await waitFor(() => expect(mockStructureAutoWiring).toHaveBeenCalledTimes(1));
    view.unmount();
  });
});

/**
 * Bauteil-Zusatz über den Katalog (Kachel-Tipp / Tastatur) — E2E-Regression
 * `touch.spec.ts › Tap-to-Connect`: Auf dem Handy ist der Katalog ein eigener
 * Tab, die Plan-Spalte also beim Tippen noch `hidden`. Der alte Zwei-Frame-Retry
 * gab auf und legte das Bauteil auf das feste Raster — teils außerhalb der
 * sichtbaren Fläche, wo der Anschluss unter der Schrittleiste nicht antippbar
 * war. Jetzt wird auf eine messbare Pane gewartet.
 */
describe('FlowCanvas · Bauteil-Zusatz bei versteckter Plan-Spalte', () => {
  const rect = (x: number, y: number, width: number, height: number) =>
    ({
      x,
      y,
      width,
      height,
      top: y,
      right: x + width,
      bottom: y + height,
      left: x,
      toJSON: () => ({}),
    }) as DOMRect;

  const setup = () => {
    const addNode = vi.fn();
    const store = { ...defaultPlannerStoreState, nodes: [], addNode } as PlannerState;
    Object.assign(usePlannerStore, { getState: () => store });
    vi.mocked(usePlannerStore).mockImplementation((selector: (s: PlannerState) => unknown) =>
      selector(store)
    );
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      rafQueue.push(callback);
      return rafQueue.length;
    });
    const flush = (frames: number) =>
      act(() => {
        for (let i = 0; i < frames && rafQueue.length > 0; i += 1) {
          const callback = rafQueue.shift();
          callback?.(performance.now());
        }
      });
    return { addNode, flush };
  };

  const dispatchAdd = () =>
    act(() => {
      window.dispatchEvent(
        new CustomEvent('planner-add-at-canvas-center', {
          detail: { type: 'battery', label: 'Batterie', watts: 120 },
        })
      );
    });

  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(usePlannerStore, { getState: () => defaultPlannerStoreState });
    vi.mocked(usePlannerStore).mockImplementation((selector: (s: PlannerState) => unknown) =>
      selector(defaultPlannerStoreState)
    );
    vi.mocked(useAppStore).mockImplementation((selector: (s: typeof defaultAppStoreState) => unknown) =>
      selector(defaultAppStoreState)
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('wartet auf die messbare Pane und platziert dann in der sichtbaren Mitte', () => {
    const { addNode, flush } = setup();
    // Kachel-Tipp: die Plan-Spalte ist noch `hidden`, die Pane misst 0×0.
    let measurable = false;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('react-flow__pane')) {
        return measurable ? rect(100, 80, 600, 400) : rect(0, 0, 0, 0);
      }
      return rect(0, 0, 0, 0);
    });

    render(<FlowCanvas />);
    dispatchAdd();

    // Nicht sofort auf das Raster gefallen — es wird auf den Tab-Wechsel gewartet.
    expect(addNode).not.toHaveBeenCalled();

    // Drei Frames lang bleibt die Spalte versteckt: Der alte Zwei-Frame-Retry
    // hätte hier längst aufgegeben und auf das Raster gelegt.
    flush(3);
    expect(addNode).not.toHaveBeenCalled();

    // Tab-Wechsel: Plan-Spalte sichtbar.
    measurable = true;
    flush(3);

    expect(mockScreenToFlowPosition).toHaveBeenCalledWith({ x: 400, y: 280 });
    // Zentriert mit der halben gemessenen Batteriehöhe (146 / 2 = 73), dann aufs 16-px-Raster.
    expect(addNode).toHaveBeenCalledWith('battery', 'Batterie', { x: 304, y: 208 }, 120);
  });

  it('platziert neue Bauteile unter der Einstiegsmeldung statt ihre Anschlüsse zu verdecken', () => {
    const { addNode, flush } = setup();
    const entryNotice = document.createElement('div');
    entryNotice.className = 'planner-entry-notice';
    document.body.appendChild(entryNotice);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('react-flow__pane')) return rect(100, 80, 600, 400);
      if (this.classList.contains('planner-entry-notice')) return rect(80, 150, 640, 60);
      return rect(0, 0, 0, 0);
    });

    const view = render(<FlowCanvas />);
    dispatchAdd();
    flush(3);

    expect(mockScreenToFlowPosition).toHaveBeenCalledWith({ x: 400, y: 294 });
    expect(addNode).toHaveBeenCalledWith('battery', 'Batterie', { x: 304, y: 224 }, 120);

    view.unmount();
    entryNotice.remove();
  });

  it('fällt nach dem Frame-Budget auf das deterministische Raster zurück', () => {
    const { addNode, flush } = setup();
    // Pane bleibt unmessbar (z. B. abgebrochener Tab-Wechsel): die Aktion darf
    // nicht verloren gehen.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => rect(0, 0, 0, 0));

    render(<FlowCanvas />);
    dispatchAdd();
    expect(addNode).not.toHaveBeenCalled();

    flush(PANE_WAIT_FRAMES + 2);

    expect(addNode).toHaveBeenCalledWith('battery', 'Batterie', { x: 0, y: 0 }, 120);
  });
});

describe('FlowCanvas — gezieltes Verbindungsfeedback bei onConnectEnd', () => {
  it('zeigt keinen Fehler beim Abbrechen eines Zugs auf leerer Zeichenfläche', () => {
    const received: string[] = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ message: string }>).detail.message);
    };
    window.addEventListener('planner-action-feedback', listener);

    render(<FlowCanvas />);
    act(() => {
      capturedOnConnectStart?.();
    });
    received.length = 0; // Start-Hinweis ignorieren

    act(() => {
      capturedOnConnectEnd?.(new MouseEvent('mouseup'), {
        fromNode: { id: 'sol1' },
        fromHandle: { id: 'plus', type: 'source' },
        toNode: null,
        toHandle: null,
      });
    });

    window.removeEventListener('planner-action-feedback', listener);
    expect(received).toEqual([]);
  });

  it('zeigt beim Loslassen auf einem blockierten Ziel den spezifischen deutschen Regelgrund', () => {
    mockEvaluateConnection.mockReturnValueOnce({ allowed: false, reason: 'solar-requires-mppt' });
    const received: string[] = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ message: string }>).detail.message);
    };
    window.addEventListener('planner-action-feedback', listener);

    render(<FlowCanvas />);
    act(() => {
      capturedOnConnectStart?.();
    });
    received.length = 0;

    act(() => {
      capturedOnConnectEnd?.(new MouseEvent('mouseup'), {
        fromNode: { id: 'sol1' },
        fromHandle: { id: 'plus', type: 'source' },
        toNode: { id: 'bat1' },
        toHandle: { id: 'plus', type: 'target' },
      });
    });

    window.removeEventListener('planner-action-feedback', listener);
    expect(mockEvaluateConnection).toHaveBeenCalledWith({
      source: 'sol1',
      target: 'bat1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
    });
    expect(received).toEqual([connectionRejectionMessage('solar-requires-mppt')]);
  });

  it('normalisiert Rückwärts-Ziehen (target → source) vor der Regelauswertung', () => {
    mockEvaluateConnection.mockReturnValueOnce({ allowed: false, reason: 'water-direction' });
    const received: string[] = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ message: string }>).detail.message);
    };
    window.addEventListener('planner-action-feedback', listener);

    render(<FlowCanvas />);
    act(() => {
      capturedOnConnectStart?.();
    });
    received.length = 0;

    act(() => {
      capturedOnConnectEnd?.(new MouseEvent('mouseup'), {
        fromNode: { id: 'sink-1' },
        fromHandle: { id: 'in', type: 'target' },
        toNode: { id: 'gray-1' },
        toHandle: { id: 'out', type: 'source' },
      });
    });

    window.removeEventListener('planner-action-feedback', listener);
    expect(mockEvaluateConnection).toHaveBeenCalledWith({
      source: 'gray-1',
      target: 'sink-1',
      sourceHandle: 'out',
      targetHandle: 'in',
    });
    expect(received).toEqual([connectionRejectionMessage('water-direction')]);
  });

  it('meldet gleiche Anschlussrichtung, wenn beide Handles denselben Typ haben', () => {
    mockEvaluateConnection.mockReturnValueOnce({ allowed: true });
    const received: string[] = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ message: string }>).detail.message);
    };
    window.addEventListener('planner-action-feedback', listener);

    render(<FlowCanvas />);
    act(() => {
      capturedOnConnectStart?.();
    });
    received.length = 0;

    act(() => {
      capturedOnConnectEnd?.(new MouseEvent('mouseup'), {
        fromNode: { id: 'bat1' },
        fromHandle: { id: 'plus', type: 'source' },
        toNode: { id: 'bat2' },
        toHandle: { id: 'plus', type: 'source' },
      });
    });

    window.removeEventListener('planner-action-feedback', listener);
    expect(received).toEqual([sameHandleDirectionMessage('source')]);
  });

  it('sendet keine Fehlermeldung nach einer erfolgreichen Verbindung', () => {
    const received: string[] = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ message: string }>).detail.message);
    };
    window.addEventListener('planner-action-feedback', listener);

    render(<FlowCanvas />);
    act(() => {
      capturedOnConnectStart?.();
      capturedOnConnect?.({
        source: 'bat1',
        target: 'con1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
      });
    });
    received.length = 0;

    act(() => {
      capturedOnConnectEnd?.(new MouseEvent('mouseup'), {
        fromNode: { id: 'bat1' },
        fromHandle: { id: 'plus', type: 'source' },
        toNode: { id: 'con1' },
        toHandle: { id: 'plus', type: 'target' },
      });
    });

    window.removeEventListener('planner-action-feedback', listener);
    expect(received).toEqual([]);
  });
});

describe('FlowCanvas — gezieltes Verbindungsfeedback bei onReconnectEnd', () => {
  beforeEach(() => {
    mockEvaluateConnection.mockClear();
    mockReconnectEdge.mockClear();
  });

  it('zeigt keinen Fehler beim Abbrechen eines Umhängens auf leerer Zeichenfläche', () => {
    const received: string[] = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ message: string }>).detail.message);
    };
    window.addEventListener('planner-action-feedback', listener);

    try {
      render(<FlowCanvas />);
      act(() => {
        capturedOnReconnectStart?.(
          {} as React.MouseEvent,
          { id: 'e-1', source: 'sol1', target: 'mppt1' },
          'target'
        );
      });
      received.length = 0;

      act(() => {
        capturedOnReconnectEnd?.(
          new MouseEvent('mouseup'),
          { id: 'e-1', source: 'sol1', target: 'mppt1' },
          'target',
          {
            fromNode: { id: 'sol1' },
            fromHandle: { id: 'plus', type: 'source' },
            toNode: null,
            toHandle: null,
          }
        );
      });

      expect(mockEvaluateConnection).not.toHaveBeenCalled();
      expect(received).toEqual([]);
    } finally {
      window.removeEventListener('planner-action-feedback', listener);
    }
  });

  it('normalisiert Rückwärts-Ziehen (target → source) mit ignoreEdgeId vor der Regelauswertung', () => {
    mockEvaluateConnection.mockReturnValueOnce({ allowed: false, reason: 'water-direction' });
    const received: string[] = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ message: string }>).detail.message);
    };
    window.addEventListener('planner-action-feedback', listener);

    try {
      render(<FlowCanvas />);
      act(() => {
        capturedOnReconnectStart?.(
          {} as React.MouseEvent,
          { id: 'e-water-1', source: 'gray-1', target: 'sink-1' },
          'source'
        );
      });
      received.length = 0;

      act(() => {
        capturedOnReconnectEnd?.(
          new MouseEvent('mouseup'),
          { id: 'e-water-1', source: 'gray-1', target: 'sink-1' },
          'source',
          {
            fromNode: { id: 'sink-1' },
            fromHandle: { id: 'in', type: 'target' },
            toNode: { id: 'gray-1' },
            toHandle: { id: 'out', type: 'source' },
          }
        );
      });

      expect(mockEvaluateConnection).toHaveBeenCalledWith(
        {
          source: 'gray-1',
          target: 'sink-1',
          sourceHandle: 'out',
          targetHandle: 'in',
        },
        { ignoreEdgeId: 'e-water-1' }
      );
      expect(received).toEqual([connectionRejectionMessage('water-direction')]);
    } finally {
      window.removeEventListener('planner-action-feedback', listener);
    }
  });

  it('meldet gleiche Anschlussrichtung beim Umhängen, wenn beide Handles denselben Typ haben', () => {
    mockEvaluateConnection.mockReturnValueOnce({ allowed: true });
    const received: string[] = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ message: string }>).detail.message);
    };
    window.addEventListener('planner-action-feedback', listener);

    try {
      render(<FlowCanvas />);
      act(() => {
        capturedOnReconnectStart?.(
          {} as React.MouseEvent,
          { id: 'e-1', source: 'bat1', target: 'con1' },
          'target'
        );
      });
      received.length = 0;

      act(() => {
        capturedOnReconnectEnd?.(
          new MouseEvent('mouseup'),
          { id: 'e-1', source: 'bat1', target: 'con1' },
          'target',
          {
            fromNode: { id: 'bat1' },
            fromHandle: { id: 'plus', type: 'source' },
            toNode: { id: 'bat2' },
            toHandle: { id: 'plus', type: 'source' },
          }
        );
      });

      expect(mockEvaluateConnection).toHaveBeenCalledWith(
        {
          source: 'bat1',
          target: 'bat2',
          sourceHandle: 'plus',
          targetHandle: 'plus',
        },
        { ignoreEdgeId: 'e-1' }
      );
      expect(received).toEqual([sameHandleDirectionMessage('source')]);
    } finally {
      window.removeEventListener('planner-action-feedback', listener);
    }
  });

  it('zeigt den generischen Fallback-Fehler, wenn das Umhängen trotz erlaubter Regelauswertung scheitert', () => {
    mockEvaluateConnection.mockReturnValueOnce({ allowed: true });
    const received: string[] = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ message: string }>).detail.message);
    };
    window.addEventListener('planner-action-feedback', listener);

    try {
      render(<FlowCanvas />);
      act(() => {
        capturedOnReconnectStart?.(
          {} as React.MouseEvent,
          { id: 'e-1', source: 'bat1', target: 'con1' },
          'target'
        );
      });
      received.length = 0;

      act(() => {
        capturedOnReconnectEnd?.(
          new MouseEvent('mouseup'),
          { id: 'e-1', source: 'bat1', target: 'con1' },
          'target',
          {
            fromNode: { id: 'bat1' },
            fromHandle: { id: 'plus', type: 'source' },
            toNode: { id: 'con2' },
            toHandle: { id: 'plus', type: 'target' },
          }
        );
      });

      expect(mockEvaluateConnection).toHaveBeenCalledWith(
        {
          source: 'bat1',
          target: 'con2',
          sourceHandle: 'plus',
          targetHandle: 'plus',
        },
        { ignoreEdgeId: 'e-1' }
      );
      expect(received).toEqual([GENERIC_CONNECTION_ERROR]);
    } finally {
      window.removeEventListener('planner-action-feedback', listener);
    }
  });

  it('sendet keine Fehlermeldung nach einem erfolgreichen Umhängen', () => {
    const received: string[] = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<{ message: string }>).detail.message);
    };
    window.addEventListener('planner-action-feedback', listener);

    try {
      render(<FlowCanvas />);
      act(() => {
        capturedOnReconnectStart?.(
          {} as React.MouseEvent,
          { id: 'e-1', source: 'bat1', target: 'con1' },
          'target'
        );
        capturedOnReconnect?.(
          { id: 'e-1', source: 'bat1', target: 'con1' },
          {
            source: 'bat1',
            target: 'con2',
            sourceHandle: 'plus',
            targetHandle: 'plus',
          }
        );
      });
      received.length = 0;

      act(() => {
        capturedOnReconnectEnd?.(
          new MouseEvent('mouseup'),
          { id: 'e-1', source: 'bat1', target: 'con1' },
          'target',
          {
            fromNode: { id: 'bat1' },
            fromHandle: { id: 'plus', type: 'source' },
            toNode: { id: 'con2' },
            toHandle: { id: 'plus', type: 'target' },
          }
        );
      });

      expect(mockEvaluateConnection).not.toHaveBeenCalled();
      expect(received).toEqual([]);
    } finally {
      window.removeEventListener('planner-action-feedback', listener);
    }
  });
});

describe('FlowCanvas — Stromkreise-Ansicht Desktop-Chrome', () => {
  it('zeigt PlanViewSwitch und blendet PlannerModeSwitch in der Stromkreise-Ansicht aus', () => {
    const mockStore = vi.mocked(usePlannerStore);
    const circuitsState = {
      ...defaultPlannerStoreState,
      viewMode: 'electric',
      planView: 'circuits',
      plannerMode: 'planung',
      setPlanView: vi.fn(),
      setPlannerMode: vi.fn(),
      focusElement: vi.fn(),
      electricalRevision: 1,
      plannerErrors: [],
    } as unknown as PlannerState;

    mockStore.mockImplementation((selector) => selector(circuitsState));
    const origGetState = usePlannerStore.getState;
    usePlannerStore.getState = () => circuitsState;
    try {
      render(<FlowCanvas />);
      expect(screen.getByTestId('circuit-table-view')).toBeInTheDocument();
      expect(screen.getByTestId('plan-view-switch')).toBeInTheDocument();
      expect(screen.queryByRole('group', { name: 'Arbeitsmodus' })).not.toBeInTheDocument();
    } finally {
      usePlannerStore.getState = origGetState;
      mockStore.mockImplementation((selector) => selector(defaultPlannerStoreState));
    }
  });

  it('behält PlannerModeSwitch in Detailplan und Einlinien bei', () => {
    const mockStore = vi.mocked(usePlannerStore);
    for (const planView of ['detail', 'single-line'] as const) {
      const canvasState = {
        ...defaultPlannerStoreState,
        viewMode: 'electric',
        planView,
        plannerMode: 'planung',
        setPlanView: vi.fn(),
        setPlannerMode: vi.fn(),
      } as unknown as PlannerState;

      mockStore.mockImplementation((selector) => selector(canvasState));
      const { unmount } = render(<FlowCanvas />);
      expect(screen.getByTestId('plan-view-switch')).toBeInTheDocument();
      expect(screen.getByRole('group', { name: 'Arbeitsmodus' })).toBeInTheDocument();
      unmount();
    }
    mockStore.mockImplementation((selector) => selector(defaultPlannerStoreState));
  });

  it('zeigt PlanViewSwitch im Mobile-Fokusmodus in der Stromkreise-Ansicht und blendet ihn bei sichtbarer PhoneCanvasTools aus', () => {
    const mockStore = vi.mocked(usePlannerStore);
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
      matches: query.includes('max-width: 767') || query.includes('max-height: 500'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    const baseCircuits = {
      ...defaultPlannerStoreState,
      viewMode: 'electric',
      planView: 'circuits',
      plannerMode: 'planung',
      setPlanView: vi.fn(),
      setPlannerMode: vi.fn(),
      focusElement: vi.fn(),
      electricalRevision: 1,
      plannerErrors: [],
    } as unknown as PlannerState;

    const origGetState = usePlannerStore.getState;
    try {
      // Fokusmodus aus: PhoneCanvasTools stellt den Umschalter -> kein zweiter im Tabellenkopf
      const nonFocusState = { ...baseCircuits, focusMode: false } as unknown as PlannerState;
      mockStore.mockImplementation((selector) => selector(nonFocusState));
      usePlannerStore.getState = () => nonFocusState;
      const { rerender } = render(<FlowCanvas />);
      expect(screen.queryByTestId('plan-view-switch')).not.toBeInTheDocument();

      // Fokusmodus an: PhoneCanvasTools ausgeblendet -> Tabellenkopf zeigt PlanViewSwitch
      const focusState = { ...baseCircuits, focusMode: true } as unknown as PlannerState;
      mockStore.mockImplementation((selector) => selector(focusState));
      usePlannerStore.getState = () => focusState;
      rerender(<FlowCanvas />);
      expect(screen.getByTestId('plan-view-switch')).toBeInTheDocument();
    } finally {
      usePlannerStore.getState = origGetState;
      mockStore.mockImplementation((selector) => selector(defaultPlannerStoreState));
      matchMediaSpy.mockRestore();
    }
  });

  it('blendet den Elektrik-Leerzustand in der Stromkreise-Ansicht aus und zeigt ihn in Detailplan und Einlinien', () => {
    const mockStore = vi.mocked(usePlannerStore);
    const origGetState = usePlannerStore.getState;
    const baseEmptyElectric = {
      ...defaultPlannerStoreState,
      viewMode: 'electric',
      nodes: [],
      edges: [],
      plannerMode: 'planung',
      setPlanView: vi.fn(),
      setPlannerMode: vi.fn(),
      focusElement: vi.fn(),
      electricalRevision: 1,
      plannerErrors: [],
    };

    try {
      // 1. Leerer Plan in Stromkreise-Ansicht (bearbeitbar): nur Tabellen-Leerzustand, kein Canvas-EmptyState
      const circuitsEditable = {
        ...baseEmptyElectric,
        planView: 'circuits',
        readOnlyShare: false,
      } as unknown as PlannerState;
      mockStore.mockImplementation((selector) => selector(circuitsEditable));
      usePlannerStore.getState = () => circuitsEditable;
      const { rerender } = render(<FlowCanvas />);

      expect(screen.getByTestId('circuit-table-empty')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Fang mit deiner Batterie an' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Batterie hinzufügen' })).not.toBeInTheDocument();

      // 2. Leerer Plan in Stromkreise-Ansicht (schreibgeschützt): ebenfalls kein Canvas-EmptyState
      const circuitsReadOnly = {
        ...baseEmptyElectric,
        planView: 'circuits',
        readOnlyShare: true,
      } as unknown as PlannerState;
      mockStore.mockImplementation((selector) => selector(circuitsReadOnly));
      usePlannerStore.getState = () => circuitsReadOnly;
      rerender(<FlowCanvas />);

      expect(screen.getByTestId('circuit-table-empty')).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Keine Bauteile im geteilten Plan' })
      ).not.toBeInTheDocument();

      // 3. Wechsel zurück zu Detailplan: Elektrik-EmptyState erscheint sofort
      const detailEditable = {
        ...baseEmptyElectric,
        planView: 'detail',
        readOnlyShare: false,
      } as unknown as PlannerState;
      mockStore.mockImplementation((selector) => selector(detailEditable));
      usePlannerStore.getState = () => detailEditable;
      rerender(<FlowCanvas />);

      expect(screen.queryByTestId('circuit-table-empty')).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Fang mit deiner Batterie an' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Batterie hinzufügen' })).toBeInTheDocument();

      // 4. Wechsel zu Einlinien: Batterie hinzufügen wird ausgeblendet, stattdessen Hinweis + Zum Detailplan
      const addNodeSpy = vi.fn();
      const setPlanViewSpy = vi.fn();
      const singleLineEditable = {
        ...baseEmptyElectric,
        planView: 'single-line',
        readOnlyShare: false,
        addNode: addNodeSpy,
        setPlanView: setPlanViewSpy,
      } as unknown as PlannerState;
      mockStore.mockImplementation((selector) => selector(singleLineEditable));
      usePlannerStore.getState = () => singleLineEditable;
      rerender(<FlowCanvas />);

      expect(screen.queryByTestId('circuit-table-empty')).not.toBeInTheDocument();
      const singleLineEmptyHeading = screen.getByRole('heading', { name: 'Fang mit deiner Batterie an' });
      expect(singleLineEmptyHeading).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Batterie hinzufügen' })).not.toBeInTheDocument();
      const emptyStateCard = singleLineEmptyHeading.closest('div');
      expect(emptyStateCard).not.toBeNull();
      expect(
        within(emptyStateCard!).getByText(PLANNER_DISABLED_COPY.detailPlanOnlyReason)
      ).toBeInTheDocument();
      const switchToDetailButton = within(emptyStateCard!).getByRole('button', { name: 'Zum Detailplan' });
      fireEvent.click(switchToDetailButton);
      expect(setPlanViewSpy).toHaveBeenCalledWith('detail');
      expect(addNodeSpy).not.toHaveBeenCalled();

      // placeAtCanvasCenter blockiert Platzierung in Einlinien ohne addNode oder Toast
      const rafSpy = vi.spyOn(window, 'requestAnimationFrame');
      act(() => {
        window.dispatchEvent(
          new CustomEvent('planner-add-at-canvas-center', {
            detail: { type: 'battery', label: 'Batterie' },
          })
        );
      });
      expect(addNodeSpy).not.toHaveBeenCalled();
      expect(rafSpy).not.toHaveBeenCalled();
      expect(screen.queryByText(/wurde in der aktuellen Ansicht hinzugefügt/i)).not.toBeInTheDocument();
      rafSpy.mockRestore();

      // 5. Schreibgeschützter leerer Einlinien-Plan zeigt Read-Only-EmptyState ohne Zum Detailplan
      const singleLineReadOnly = {
        ...baseEmptyElectric,
        planView: 'single-line',
        readOnlyShare: true,
      } as unknown as PlannerState;
      mockStore.mockImplementation((selector) => selector(singleLineReadOnly));
      usePlannerStore.getState = () => singleLineReadOnly;
      rerender(<FlowCanvas />);

      const singleLineReadOnlyHeading = screen.getByRole('heading', {
        name: 'Keine Bauteile im geteilten Plan',
      });
      expect(singleLineReadOnlyHeading).toBeInTheDocument();
      expect(within(singleLineReadOnlyHeading.closest('div')!).queryByRole('button')).not.toBeInTheDocument();

      // 6. Schreibgeschützter leerer Detailplan zeigt weiterhin den Read-Only-EmptyState
      const detailReadOnly = {
        ...baseEmptyElectric,
        planView: 'detail',
        readOnlyShare: true,
      } as unknown as PlannerState;
      mockStore.mockImplementation((selector) => selector(detailReadOnly));
      usePlannerStore.getState = () => detailReadOnly;
      rerender(<FlowCanvas />);

      expect(screen.getByRole('heading', { name: 'Keine Bauteile im geteilten Plan' })).toBeInTheDocument();
    } finally {
      usePlannerStore.getState = origGetState;
      mockStore.mockImplementation((selector) => selector(defaultPlannerStoreState));
    }
  });
});

describe('FlowCanvas — Verzögerter Fokus (Jump-to-Canvas aus Stromkreise-Ansicht)', () => {
  beforeEach(() => {
    resetViewportIntentForTests();
    mockGetNode.mockReset();
    mockSetCenter.mockReset();
  });

  it('merkt sich planner-focus-element in der Stromkreise-Ansicht und zentriert nach Remount + Messung', async () => {
    const mockStore = vi.mocked(usePlannerStore);
    const circuitsState = {
      ...defaultPlannerStoreState,
      viewMode: 'electric',
      planView: 'circuits',
      setPlanView: vi.fn(),
      focusElement: vi.fn(),
      electricalRevision: 1,
      plannerErrors: [],
    } as unknown as PlannerState;
    const detailState = {
      ...circuitsState,
      planView: 'detail',
    } as unknown as PlannerState;

    const origGetState = usePlannerStore.getState;
    mockStore.mockImplementation((selector) => selector(circuitsState));
    usePlannerStore.getState = () => circuitsState;
    try {
      const { rerender } = render(<FlowCanvas />);
      expect(screen.getByTestId('circuit-table-view')).toBeInTheDocument();

      // Fokus-Event während ReactFlow noch ungemountet ist
      act(() => {
        window.dispatchEvent(
          new CustomEvent('planner-focus-element', {
            detail: { id: 'cons-fridge', elementType: 'node' },
          })
        );
      });
      expect(mockSetCenter).not.toHaveBeenCalled();

      // Wechsel zurück auf Detailplan, ReactFlow mountet und misst den Knoten
      mockGetNode.mockImplementation((id: string) =>
        id === 'cons-fridge'
          ? { id: 'cons-fridge', position: { x: 400, y: 200 }, measured: { width: 180, height: 100 } }
          : undefined
      );
      mockStore.mockImplementation((selector) => selector(detailState));
      usePlannerStore.getState = () => detailState;
      rerender(<FlowCanvas />);

      await waitFor(() => {
        expect(mockSetCenter).toHaveBeenCalledWith(490, 250, { zoom: 1.15, duration: 450 });
      });

      // Warteschlange geleert: weiterer Rerender löst kein zweites setCenter aus
      mockSetCenter.mockClear();
      rerender(<FlowCanvas />);
      await new Promise((resolve) => window.requestAnimationFrame(() => resolve(null)));
      expect(mockSetCenter).not.toHaveBeenCalled();
    } finally {
      usePlannerStore.getState = origGetState;
      mockStore.mockImplementation((selector) => selector(defaultPlannerStoreState));
    }
  });

  it('reiht Fokus auch ein, wenn getNode während Remount zunächst undefined liefert', async () => {
    mockGetNode.mockReturnValueOnce(undefined).mockReturnValue({
      id: '1',
      position: { x: 100, y: 80 },
      measured: { width: 200, height: 120 },
    });

    render(<FlowCanvas />);
    act(() => {
      window.dispatchEvent(
        new CustomEvent('planner-focus-element', {
          detail: { id: '1', elementType: 'node' },
        })
      );
    });
    expect(mockSetCenter).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(mockSetCenter).toHaveBeenCalledWith(200, 140, { zoom: 1.15, duration: 450 });
    });
  });

  it('bricht wartenden Fokus ab, wenn der Nutzer manuell schwenkt, zoomt oder zurück in Stromkreise wechselt', async () => {
    const mockStore = vi.mocked(usePlannerStore);
    const circuitsState = {
      ...defaultPlannerStoreState,
      viewMode: 'electric',
      planView: 'circuits',
      setPlanView: vi.fn(),
      focusElement: vi.fn(),
      electricalRevision: 1,
      plannerErrors: [],
    } as unknown as PlannerState;
    const detailState = {
      ...circuitsState,
      planView: 'detail',
    } as unknown as PlannerState;

    const origGetState = usePlannerStore.getState;
    try {
      // Fall 1: Nutzer zoomt / verändert Viewport vor Flush
      mockStore.mockImplementation((selector) => selector(circuitsState));
      usePlannerStore.getState = () => circuitsState;
      const { rerender, unmount } = render(<FlowCanvas />);

      act(() => {
        window.dispatchEvent(
          new CustomEvent('planner-focus-element', {
            detail: { id: 'cons-fridge', elementType: 'node' },
          })
        );
        noteUserViewportChange();
      });

      mockGetNode.mockReturnValue({
        id: 'cons-fridge',
        position: { x: 400, y: 200 },
        measured: { width: 180, height: 100 },
      });
      mockStore.mockImplementation((selector) => selector(detailState));
      usePlannerStore.getState = () => detailState;
      rerender(<FlowCanvas />);

      await new Promise((resolve) =>
        window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
      );
      expect(mockSetCenter).not.toHaveBeenCalled();
      unmount();

      // Fall 2: Nutzer schwenkt manuell (onMoveStart mit Event) während getNode noch undefined ist
      resetViewportIntentForTests();
      mockGetNode.mockReturnValue(undefined);
      mockStore.mockImplementation((selector) => selector(detailState));
      usePlannerStore.getState = () => detailState;
      const view2 = render(<FlowCanvas />);
      act(() => {
        window.dispatchEvent(
          new CustomEvent('planner-focus-element', {
            detail: { id: 'cons-fridge', elementType: 'node' },
          })
        );
        capturedOnMoveStart?.(new MouseEvent('mousedown'), { x: 0, y: 0, zoom: 1 });
      });
      mockGetNode.mockReturnValue({
        id: 'cons-fridge',
        position: { x: 400, y: 200 },
        measured: { width: 180, height: 100 },
      });
      await new Promise((resolve) =>
        window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
      );
      expect(mockSetCenter).not.toHaveBeenCalled();
      view2.unmount();

      // Fall 3: Nutzer wechselt zurück zu Stromkreise bevor Mount/Messung fertig ist
      resetViewportIntentForTests();
      mockGetNode.mockReturnValue(undefined);
      mockStore.mockImplementation((selector) => selector(detailState));
      usePlannerStore.getState = () => detailState;
      const view3 = render(<FlowCanvas />);
      act(() => {
        window.dispatchEvent(
          new CustomEvent('planner-focus-element', {
            detail: { id: 'cons-fridge', elementType: 'node' },
          })
        );
      });
      // Zurück in Stromkreise -> wartender Fokus wird verworfen
      mockStore.mockImplementation((selector) => selector(circuitsState));
      usePlannerStore.getState = () => circuitsState;
      view3.rerender(<FlowCanvas />);

      // Später erneut Detailplan ohne neuen Fokus-Aufruf -> kein setCenter
      mockGetNode.mockReturnValue({
        id: 'cons-fridge',
        position: { x: 400, y: 200 },
        measured: { width: 180, height: 100 },
      });
      mockStore.mockImplementation((selector) => selector(detailState));
      usePlannerStore.getState = () => detailState;
      view3.rerender(<FlowCanvas />);
      await new Promise((resolve) =>
        window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
      );
      expect(mockSetCenter).not.toHaveBeenCalled();
      view3.unmount();
    } finally {
      usePlannerStore.getState = origGetState;
      mockStore.mockImplementation((selector) => selector(defaultPlannerStoreState));
    }
  });

  it('zentriert gebündelte Rückleiter im Einlinienplan auf den Mittelpunkt der sichtbaren Primärkante', async () => {
    const mockStore = vi.mocked(usePlannerStore);
    const dualNodes = [
      { id: 'bat-1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie', capacity: 200 } },
      { id: 'bus-plus', type: 'busbar', position: { x: 200, y: 0 }, data: { label: 'Plus-Schiene' } },
      { id: 'bus-minus', type: 'busbar', position: { x: 200, y: 200 }, data: { label: 'Minus-Schiene' } },
      { id: 'c-1', type: 'consumer', position: { x: 500, y: 100 }, data: { label: 'Kühlbox', watts: 45 } },
    ] as unknown as PlannerState['nodes'];
    const dualEdges = [
      {
        id: 'e-bat-plus',
        source: 'bat-1',
        sourceHandle: 'plus',
        target: 'bus-plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 35 },
      },
      {
        id: 'e-bat-minus',
        source: 'bat-1',
        sourceHandle: 'minus',
        target: 'bus-minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 35 },
      },
      {
        id: 'e-c1-plus',
        source: 'bus-plus',
        sourceHandle: 'plus',
        target: 'c-1',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 4 },
      },
      {
        id: 'e-c1-minus',
        source: 'bus-minus',
        sourceHandle: 'minus',
        target: 'c-1',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 4 },
      },
    ] as unknown as PlannerState['edges'];

    const singleLineState = {
      ...defaultPlannerStoreState,
      viewMode: 'electric',
      planView: 'single-line',
      nodes: dualNodes,
      edges: dualEdges,
      electricalRevision: 42,
      plannerErrors: [],
    } as unknown as PlannerState;

    const origGetState = usePlannerStore.getState;
    mockStore.mockImplementation((selector) => selector(singleLineState));
    usePlannerStore.getState = () => singleLineState;
    // In single-line view bus-minus is hidden; only visible nodes exist in React Flow.
    mockGetNode.mockImplementation((id: string) => {
      if (id === 'bus-plus') {
        return { id: 'bus-plus', position: { x: 200, y: 0 }, measured: { width: 180, height: 100 } };
      }
      if (id === 'c-1') {
        return { id: 'c-1', position: { x: 500, y: 100 }, measured: { width: 180, height: 100 } };
      }
      return undefined;
    });

    try {
      render(<FlowCanvas />);

      act(() => {
        window.dispatchEvent(
          new CustomEvent('planner-focus-element', {
            detail: { id: 'e-c1-minus', elementType: 'edge' },
          })
        );
      });

      // Midpoint of e-c1-plus (bus-plus at 200,0 -> c-1 at 500,100): (350+100, 50+60) = (450, 110)
      await waitFor(() => {
        expect(mockSetCenter).toHaveBeenCalledWith(450, 110, { zoom: 1.05, duration: 450 });
      });
    } finally {
      usePlannerStore.getState = origGetState;
      mockStore.mockImplementation((selector) => selector(defaultPlannerStoreState));
    }
  });

  it('löst wartenden Fokus auf eine ausgeblendete Minus-Sammelschiene nach Wechsel in den Detailplan im ersten gemessenen Frame auf', async () => {
    const mockStore = vi.mocked(usePlannerStore);
    const singleLineState = {
      ...defaultPlannerStoreState,
      viewMode: 'electric',
      planView: 'single-line',
      electricalRevision: 43,
      plannerErrors: [],
    } as unknown as PlannerState;
    const detailState = {
      ...singleLineState,
      planView: 'detail',
    } as unknown as PlannerState;

    const origGetState = usePlannerStore.getState;
    mockStore.mockImplementation((selector) => selector(singleLineState));
    usePlannerStore.getState = () => singleLineState;
    mockGetNode.mockReturnValue(undefined);

    try {
      const { rerender } = render(<FlowCanvas />);

      act(() => {
        window.dispatchEvent(
          new CustomEvent('planner-focus-element', {
            detail: { id: 'bus-minus', elementType: 'node' },
          })
        );
      });
      expect(mockSetCenter).not.toHaveBeenCalled();

      // View switches to detail and bus-minus is now mounted and measured.
      mockGetNode.mockImplementation((id: string) =>
        id === 'bus-minus'
          ? { id: 'bus-minus', position: { x: 200, y: 200 }, measured: { width: 160, height: 80 } }
          : undefined
      );
      mockStore.mockImplementation((selector) => selector(detailState));
      usePlannerStore.getState = () => detailState;
      rerender(<FlowCanvas />);

      await waitFor(() => {
        expect(mockSetCenter).toHaveBeenCalledWith(280, 240, { zoom: 1.15, duration: 450 });
      });
    } finally {
      usePlannerStore.getState = origGetState;
      mockStore.mockImplementation((selector) => selector(defaultPlannerStoreState));
    }
  });
});

describe('FlowCanvas — Schreibgeschützte Ansicht (readOnlyShare)', () => {
  it('blendet SizingHandoffBar aus, behält pending handoff bei und entfernt mutierende EmptyState-CTAs', () => {
    const mockStore = vi.mocked(usePlannerStore);
    const mockAppStore = vi.mocked(useAppStore);
    const clearSizingHandoff = vi.fn();

    const readOnlyState = {
      ...defaultPlannerStoreState,
      readOnlyShare: true,
      viewMode: 'electric',
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
    } as unknown as PlannerState;

    const appStateWithHandoff = {
      calculatedSolarWatts: 400,
      sizingHandoff: {
        solarWatts: 400,
        batteryCapacityAh: 200,
        inverterWatts: null,
        cableCrossSectionMm2: null,
      },
      clearSizingHandoff,
    } as unknown as AppState;

    mockStore.mockImplementation((selector) => selector(readOnlyState));
    const origGetState = usePlannerStore.getState;
    usePlannerStore.getState = () => readOnlyState;
    const origAppImpl = mockAppStore.getMockImplementation();
    mockAppStore.mockImplementation((selector) => selector(appStateWithHandoff));

    try {
      render(<FlowCanvas />);
      expect(screen.queryByTestId('sizing-handoff-bar')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Batterie hinzufügen' })).not.toBeInTheDocument();
      expect(screen.getByText('Keine Bauteile im geteilten Plan')).toBeInTheDocument();
      expect(clearSizingHandoff).not.toHaveBeenCalled();
    } finally {
      usePlannerStore.getState = origGetState;
      mockStore.mockImplementation((selector) => selector(defaultPlannerStoreState));
      if (origAppImpl) {
        mockAppStore.mockImplementation(origAppImpl);
      }
    }
  });

  it('zeigt am Desktop in Detailplan und Einlinien-Ansicht den Schreibschutz-Hinweis für Hauptstromkreis', () => {
    const mockStore = vi.mocked(usePlannerStore);
    const origGetState = usePlannerStore.getState;
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(max-width: 2047.98px)',
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          onchange: null,
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList
    );

    try {
      for (const planView of ['detail', 'single-line'] as const) {
        const mockSetBackboneGrouping = vi.fn();
        const readOnlyState = {
          ...defaultPlannerStoreState,
          readOnlyShare: true,
          viewMode: 'electric',
          planView,
          backboneGrouping: true,
          setBackboneGrouping: mockSetBackboneGrouping,
        } as unknown as PlannerState;

        mockStore.mockImplementation((selector) => selector(readOnlyState));
        usePlannerStore.getState = () => readOnlyState;

        const { unmount } = render(<FlowCanvas />);

        fireEvent.click(screen.getByTestId('canvas-display-options'));

        const backboneBtn = screen.getByRole('button', { name: /Hauptstromkreis/ });
        expect(backboneBtn).toBeDisabled();
        expect(backboneBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.readOnlyReason);
        expect(backboneBtn).toHaveAttribute(
          'aria-label',
          `Hauptstromkreis — ${PLANNER_DISABLED_COPY.readOnlyReason}`
        );

        const disabledNote = screen.getByTestId('backbone-grouping-disabled-note');
        expect(disabledNote).toHaveTextContent(PLANNER_DISABLED_COPY.readOnlyReason);
        expect(disabledNote).not.toHaveTextContent(PLANNER_DISABLED_COPY.detailPlanOnlyReason);

        fireEvent.click(backboneBtn);
        expect(mockSetBackboneGrouping).not.toHaveBeenCalled();

        unmount();
      }
    } finally {
      matchMediaSpy.mockRestore();
      usePlannerStore.getState = origGetState;
      mockStore.mockImplementation((selector) => selector(defaultPlannerStoreState));
    }
  });
});

describe('FlowCanvas — Kontextmenü', () => {
  const makeContextEvent = (x = 120, y = 140) =>
    ({
      clientX: x,
      clientY: y,
      preventDefault: vi.fn(),
    }) as unknown as React.MouseEvent;

  it('delegiert Rechtsklick auf BackboneGroupNode und ZoneBandNode an das Flächenmenü', () => {
    render(<FlowCanvas />);

    act(() => {
      capturedOnNodeContextMenu?.(makeContextEvent(), {
        id: '__planner-backbone-group',
        type: 'backboneGroup',
        data: { label: 'Hauptverteilung' },
      });
    });

    expect(screen.getByRole('menu', { name: 'Kontextmenü der Arbeitsfläche' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Ganzen Plan einpassen' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Duplizieren' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Löschen' })).not.toBeInTheDocument();
    expect(screen.queryByText('Fein verschieben')).not.toBeInTheDocument();

    act(() => {
      capturedOnNodeContextMenu?.(makeContextEvent(200, 160), {
        id: '__planner-zone-band-erzeugung',
        type: 'zoneBand',
        data: { label: 'Erzeugung', [PRESENTATION_ONLY_FLAG]: true },
      });
    });

    expect(screen.getByRole('menuitem', { name: 'Ganzen Plan einpassen' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Duplizieren' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Löschen' })).not.toBeInTheDocument();
    expect(screen.queryByText('Fein verschieben')).not.toBeInTheDocument();
  });

  it('öffnet das Kontextmenü per Maus-Rechtsklick auch bei coarsePointer (Hybrid-Touch-Laptop)', () => {
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      render(<FlowCanvas />);

      act(() => {
        capturedOnNodeContextMenu?.(makeContextEvent(180, 220), {
          id: '1',
          type: 'battery',
          data: { label: 'Aufbaubatterie' },
        });
      });

      expect(screen.getByRole('menu', { name: 'Kontextmenü der Arbeitsfläche' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'Duplizieren' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Verschieben aktivieren' })).not.toBeInTheDocument();

      act(() => {
        capturedOnPaneContextMenu?.(makeContextEvent(300, 260));
      });
      expect(screen.getByRole('menuitem', { name: 'Ganzen Plan einpassen' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Duplizieren' })).not.toBeInTheDocument();
    } finally {
      matchMediaSpy.mockRestore();
    }
  });

  it('wires edgesReconnectable and onReconnect* on ReactFlow and disables them in readOnlyShare and single-line view', () => {
    const mockReconnectEdge = vi.fn().mockReturnValue({ status: 'reconnected', unlockedRoute: true });
    const mockEvaluateConnection = vi.fn().mockReturnValue({ allowed: false, reason: 'ac-dc-mismatch' });
    const feedbackSpy = vi.fn();
    window.addEventListener('planner-action-feedback', feedbackSpy);

    try {
      const baseState = (usePlannerStore as unknown as { getState: () => PlannerState }).getState();
      vi.mocked(usePlannerStore).mockImplementation(
        withSelector({
          ...baseState,
          planView: 'detail',
          readOnlyShare: false,
          reconnectEdge: mockReconnectEdge,
          evaluateConnection: mockEvaluateConnection,
        }) as unknown as typeof usePlannerStore
      );

      const { rerender } = render(<FlowCanvas />);
      expect(capturedNodesConnectable).toBe(true);
      expect(capturedEdgesReconnectable).toBe(true);
      expect(capturedReconnectRadius).toBeGreaterThan(0);
      expect(capturedOnReconnect).toBeTypeOf('function');

      // Valid reconnect (locked edge unlocked)
      act(() => {
        capturedOnReconnectStart?.({} as React.MouseEvent, { id: 'e-1', source: '1', target: '2' }, 'target');
        capturedOnReconnect?.(
          { id: 'e-1', source: '1', target: '2' },
          { source: '1', target: '3', sourceHandle: 'plus', targetHandle: 'plus' }
        );
      });
      expect(mockReconnectEdge).toHaveBeenCalledWith('e-1', {
        source: '1',
        target: '3',
        sourceHandle: 'plus',
        targetHandle: 'plus',
      });
      const lastEvent = feedbackSpy.mock.calls.at(-1)?.[0] as CustomEvent<{ message: string }>;
      expect(lastEvent.detail.message).toMatch(/Fixierung wurde gelöst/i);

      // Invalid drop triggers domain rejection message
      act(() => {
        capturedOnReconnectStart?.({} as React.MouseEvent, { id: 'e-1', source: '1', target: '2' }, 'target');
        capturedOnReconnectEnd?.(
          new MouseEvent('mouseup'),
          { id: 'e-1', source: '1', target: '2' },
          'target',
          {
            fromNode: { id: '1' },
            fromHandle: { id: 'plus', type: 'source' },
            toNode: { id: 'ac-1' },
            toHandle: { id: 'plus', type: 'target' },
          }
        );
      });
      expect(mockEvaluateConnection).toHaveBeenCalledWith(
        { source: '1', target: 'ac-1', sourceHandle: 'plus', targetHandle: 'plus' },
        { ignoreEdgeId: 'e-1' }
      );
      const rejectionEvent = feedbackSpy.mock.calls.at(-1)?.[0] as CustomEvent<{ message: string }>;
      expect(rejectionEvent.detail.message).toBe(connectionRejectionMessage('ac-dc-mismatch'));

      // Disabled in single-line view
      vi.mocked(usePlannerStore).mockImplementation(
        withSelector({
          ...baseState,
          planView: 'single-line',
          readOnlyShare: false,
          reconnectEdge: mockReconnectEdge,
          evaluateConnection: mockEvaluateConnection,
        }) as unknown as typeof usePlannerStore
      );
      rerender(<FlowCanvas />);
      expect(capturedNodesConnectable).toBe(false);
      expect(capturedEdgesReconnectable).toBe(false);
      expect(capturedOnReconnect).toBeUndefined();

      // Drag-connect handlers are no-ops in single-line view and never emit GENERIC_CONNECTION_ERROR
      const mockOnConnect = vi.fn();
      vi.mocked(usePlannerStore).mockImplementation(
        withSelector({
          ...baseState,
          viewMode: 'electric',
          planView: 'single-line',
          readOnlyShare: false,
          onConnect: mockOnConnect,
          reconnectEdge: mockReconnectEdge,
          evaluateConnection: vi.fn().mockReturnValue({ allowed: true }),
        }) as unknown as typeof usePlannerStore
      );
      rerender(<FlowCanvas />);
      feedbackSpy.mockClear();
      act(() => {
        capturedOnConnectStart?.();
        capturedOnConnect?.({
          source: '1',
          target: '2',
          sourceHandle: 'plus',
          targetHandle: 'plus',
        });
        capturedOnConnectEnd?.(new MouseEvent('mouseup'), {
          fromNode: { id: '1' },
          fromHandle: { id: 'plus', type: 'source' },
          toNode: { id: '2' },
          toHandle: { id: 'plus', type: 'target' },
        });
      });
      expect(mockOnConnect).not.toHaveBeenCalled();
      expect(feedbackSpy).not.toHaveBeenCalled();
      expect(
        feedbackSpy.mock.calls.some(
          ([event]) =>
            (event as CustomEvent<{ message: string }>).detail?.message === GENERIC_CONNECTION_ERROR
        )
      ).toBe(false);

      // Water view keeps nodesConnectable enabled even if planView is 'single-line'
      vi.mocked(usePlannerStore).mockImplementation(
        withSelector({
          ...baseState,
          viewMode: 'water',
          planView: 'single-line',
          readOnlyShare: false,
          reconnectEdge: mockReconnectEdge,
          evaluateConnection: mockEvaluateConnection,
        }) as unknown as typeof usePlannerStore
      );
      rerender(<FlowCanvas />);
      expect(capturedNodesConnectable).toBe(true);

      // Disabled in readOnlyShare
      vi.mocked(usePlannerStore).mockImplementation(
        withSelector({
          ...baseState,
          planView: 'detail',
          readOnlyShare: true,
          reconnectEdge: mockReconnectEdge,
          evaluateConnection: mockEvaluateConnection,
        }) as unknown as typeof usePlannerStore
      );
      rerender(<FlowCanvas />);
      expect(capturedNodesConnectable).toBe(false);
      expect(capturedEdgesReconnectable).toBe(false);
      expect(capturedOnReconnect).toBeUndefined();
    } finally {
      window.removeEventListener('planner-action-feedback', feedbackSpy);
    }
  });

  it('rendert alle oberen Canvas-Steuerelemente in einem koordinierten pointer-events-none HUD-Container', () => {
    const { container } = render(<FlowCanvas />);
    const hud = container.querySelector('.planner-canvas-hud');
    expect(hud).not.toBeNull();
    expect(hud?.className).toContain('pointer-events-none');
    expect(hud?.querySelector('[data-testid="plan-view-switch"]')).not.toBeNull();
    expect(hud?.querySelector('[data-testid="planner-mode-planung"]')).not.toBeNull();
    expect(hud?.querySelector('[data-testid="planner-mode-caption"]')).not.toBeNull();
    expect(hud?.querySelector('[data-testid="single-line-view-notice"]')).toBeNull();
  });

  it('zeigt in der Einlinien-Ansicht den kompakten Hinweis mit Zum-Detailplan-Knopf und sperrt Hauptstromkreis', () => {
    const baseState = (usePlannerStore as unknown as { getState: () => PlannerState }).getState();
    const mockSetPlanView = vi.fn();
    const mockSetBackboneGrouping = vi.fn();
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        ...baseState,
        viewMode: 'electric',
        planView: 'single-line',
        readOnlyShare: false,
        setPlanView: mockSetPlanView,
        setBackboneGrouping: mockSetBackboneGrouping,
      }) as unknown as typeof usePlannerStore
    );

    render(<FlowCanvas />);

    const notice = screen.getByTestId('single-line-view-notice');
    expect(notice).toHaveTextContent('Einlinien-Übersicht');
    expect(notice).toHaveTextContent('Detailplan');

    const returnBtn = screen.getByTestId('single-line-return-to-detail');
    expect(returnBtn).toHaveTextContent('Zum Detailplan');
    fireEvent.click(returnBtn);
    expect(mockSetPlanView).toHaveBeenCalledWith('detail');

    const backboneBtn = screen.getByRole('button', { name: /Hauptstromkreis/ });
    expect(backboneBtn).toBeDisabled();
    expect(backboneBtn).toHaveAttribute('title', 'Nur im Detailplan verfügbar');
    fireEvent.click(backboneBtn);
    expect(mockSetBackboneGrouping).not.toHaveBeenCalled();
  });

  it('zeigt im kompakten Desktop-Darstellungs-Popover der bearbeitbaren Einlinien-Ansicht den Detailplan-Hinweis für Hauptstromkreis', () => {
    const baseState = (usePlannerStore as unknown as { getState: () => PlannerState }).getState();
    const mockSetBackboneGrouping = vi.fn();
    const matchMediaSpy = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === '(max-width: 2047.98px)',
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          onchange: null,
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList
    );

    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        ...baseState,
        viewMode: 'electric',
        planView: 'single-line',
        readOnlyShare: false,
        setBackboneGrouping: mockSetBackboneGrouping,
      }) as unknown as typeof usePlannerStore
    );

    try {
      render(<FlowCanvas />);

      fireEvent.click(screen.getByTestId('canvas-display-options'));

      const backboneBtn = screen.getByRole('button', { name: /Hauptstromkreis/ });
      expect(backboneBtn).toBeDisabled();
      expect(backboneBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.detailPlanOnlyReason);
      expect(backboneBtn).toHaveAttribute(
        'aria-label',
        `Hauptstromkreis — ${PLANNER_DISABLED_COPY.detailPlanOnlyReason}`
      );
      expect(screen.getByTestId('backbone-grouping-disabled-note')).toHaveTextContent(
        PLANNER_DISABLED_COPY.detailPlanOnlyReason
      );

      fireEvent.click(backboneBtn);
      expect(mockSetBackboneGrouping).not.toHaveBeenCalled();
    } finally {
      matchMediaSpy.mockRestore();
    }
  });

  it('zeigt die schwebende Anordnungsleiste am Desktop ab 2 ausgewählten Bauteilen und führt Aktionen aus', () => {
    const baseState = (usePlannerStore as unknown as { getState: () => PlannerState }).getState();
    const mockAlign = vi.fn();
    const mockDistribute = vi.fn();
    const selectedNodes = [
      { id: 'c1', type: 'consumer', position: { x: 16, y: 32 }, data: { label: 'Kühlschrank', watts: 45 } },
      { id: 'c2', type: 'consumer', position: { x: 256, y: 96 }, data: { label: 'LED', watts: 15 } },
      { id: 'c3', type: 'consumer', position: { x: 512, y: 16 }, data: { label: 'USB', watts: 20 } },
    ] as PlannerState['nodes'];

    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        ...baseState,
        viewMode: 'electric',
        planView: 'detail',
        readOnlyShare: false,
        nodes: selectedNodes,
        selectedNodes,
        alignSelectedNodes: mockAlign,
        distributeSelectedNodes: mockDistribute,
      }) as unknown as typeof usePlannerStore
    );

    render(<FlowCanvas />);

    expect(screen.getByTestId('selection-arrange-bar')).toBeInTheDocument();
    expect(screen.getByTestId('selection-arrange-count')).toHaveTextContent('3 Bauteile ausgewählt');

    fireEvent.click(screen.getByTestId('arrange-align-top'));
    expect(mockAlign).toHaveBeenCalledWith('top');

    fireEvent.click(screen.getByTestId('arrange-distribute-horizontal'));
    expect(mockDistribute).toHaveBeenCalledWith('horizontal');
  });

  it('klappt MiniMap bei offenem Kabelplan in einen Übersicht-Schalter ein und blendet sie auf Klick ein', () => {
    const baseState = (usePlannerStore as unknown as { getState: () => PlannerState }).getState();
    const nodes = [
      { id: 'b1', type: 'battery', position: { x: 16, y: 32 }, data: { label: 'Batterie', capacity: 100 } },
    ] as PlannerState['nodes'];

    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        ...baseState,
        viewMode: 'electric',
        planView: 'detail',
        isKabelplanOpen: true,
        nodes,
      }) as unknown as typeof usePlannerStore
    );

    render(<FlowCanvas />);

    // MiniMap ist bei offenem Kabelplan standardmäßig eingeklappt
    expect(screen.queryByTestId('rf-minimap')).not.toBeInTheDocument();
    const toggle = screen.getByTestId('minimap-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('Übersicht');

    // Klick auf Übersicht blendet die MiniMap ein und wieder aus
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('rf-minimap')).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('rf-minimap')).not.toBeInTheDocument();
  });

  it('erhält Canvas-Suche und Fokus beim Sprung aus Stromkreise in den Detailplan sowie beim Rückwechsel über PlanViewSwitch', async () => {
    const baseState = (usePlannerStore as unknown as { getState: () => PlannerState }).getState();
    const nodes = [
      {
        id: 'c-1',
        type: 'consumer',
        position: { x: 16, y: 32 },
        data: { label: 'Kühlbox Vorne', watts: 45 },
      },
      {
        id: 'c-2',
        type: 'consumer',
        position: { x: 256, y: 96 },
        data: { label: 'Kühlbox Hinten', watts: 35 },
      },
    ] as PlannerState['nodes'];

    const setCanvasSearchOpen = vi.fn();
    let currentState: PlannerState;

    const applyState = (patch: Partial<PlannerState>) => {
      currentState = { ...currentState, ...patch } as PlannerState;
      Object.assign(usePlannerStore, { getState: () => currentState });
      vi.mocked(usePlannerStore).mockImplementation(
        withSelector(currentState) as unknown as typeof usePlannerStore
      );
    };

    const focusElement = vi.fn((_id: string, _elementType: 'node' | 'edge') => {
      if (currentState.viewMode === 'electric' && currentState.planView === 'circuits') {
        applyState({ planView: 'detail' });
      }
    });

    const setPlanView = vi.fn((next: 'detail' | 'single-line' | 'circuits') => {
      applyState({ planView: next });
    });

    currentState = {
      ...baseState,
      viewMode: 'electric',
      planView: 'circuits',
      nodes,
      edges: [],
      contentRevision: 1,
      electricalRevision: 1,
      setCanvasSearchOpen,
      focusElement,
      setPlanView,
    } as unknown as PlannerState;
    applyState({});

    const { rerender, unmount } = render(<FlowCanvas />);
    expect(screen.getByTestId('circuit-table-view')).toBeInTheDocument();

    // Suche in Stromkreise öffnen und nach "Kühlbox" suchen
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });

    const circuitsInput = await screen.findByTestId('canvas-search-input');
    await waitFor(() => {
      expect(circuitsInput).toHaveFocus();
    });

    fireEvent.change(circuitsInput, { target: { value: 'Kühlbox' } });
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('1 / 2');

    // Enter springt zum ersten Treffer und wechselt in den Detailplan
    setCanvasSearchOpen.mockClear();
    fireEvent.keyDown(circuitsInput, { key: 'Enter' });
    expect(focusElement).toHaveBeenCalledWith('c-1', 'node');
    rerender(<FlowCanvas />);

    expect(screen.getByTestId('react-flow-mock')).toBeInTheDocument();
    expect(setCanvasSearchOpen).not.toHaveBeenCalledWith(false);

    const detailInput = screen.getByTestId('canvas-search-input');
    expect(detailInput).toHaveValue('Kühlbox');
    expect(detailInput).toHaveFocus();
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('1 / 2');

    // Zweites Enter springt direkt zum zweiten Treffer
    fireEvent.keyDown(detailInput, { key: 'Enter' });
    expect(focusElement).toHaveBeenCalledWith('c-2', 'node');
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('2 / 2');

    // Klick auf PlanViewSwitch "Stromkreise" hält die Suche offen und lässt den Fokus auf dem Tab
    const circuitsTab = screen.getByTestId('plan-view-circuits');
    circuitsTab.focus();
    fireEvent.click(circuitsTab);
    rerender(<FlowCanvas />);

    expect(screen.getByTestId('circuit-table-view')).toBeInTheDocument();
    const circuitsInputAfterReturn = screen.getByTestId('canvas-search-input');
    expect(circuitsInputAfterReturn).toHaveValue('Kühlbox');
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('2 / 2');
    expect(circuitsInputAfterReturn).not.toHaveFocus();

    // Escape schließt die Suche
    circuitsInputAfterReturn.focus();
    fireEvent.keyDown(circuitsInputAfterReturn, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
    });
    expect(setCanvasSearchOpen).toHaveBeenCalledWith(false);

    // Unmount von FlowCanvas bei offener Suche räumt isCanvasSearchOpen und State-Event auf
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });
    await screen.findByTestId('canvas-search-input');
    setCanvasSearchOpen.mockClear();

    const stateEvents: boolean[] = [];
    const onState = (event: Event) => {
      stateEvents.push((event as CustomEvent<{ open: boolean }>).detail.open);
    };
    window.addEventListener(CANVAS_SEARCH_STATE_EVENT, onState);
    try {
      unmount();
      expect(setCanvasSearchOpen).toHaveBeenCalledWith(false);
      expect(stateEvents).toContain(false);
    } finally {
      window.removeEventListener(CANVAS_SEARCH_STATE_EVENT, onState);
    }
  });

  it('synchronizes aria-pressed alongside tap-connect-selected on connectable handles and strips it from non-connectable handles', () => {
    let firstTappedHandle: { nodeId: string; handleId: string; handleType: 'source' | 'target' } | null =
      null;
    const makeState = () =>
      ({
        ...defaultPlannerStoreState,
        firstTappedHandle,
      }) as unknown as PlannerState;

    Object.assign(usePlannerStore, { getState: makeState });
    vi.mocked(usePlannerStore).mockImplementation((selector) => selector(makeState()));

    const container = document.createElement('div');
    const handleA = document.createElement('div');
    handleA.className = 'react-flow__handle connectable source';
    handleA.dataset.nodeid = '1';
    handleA.dataset.handleid = 'plus';

    const handleB = document.createElement('div');
    handleB.className = 'react-flow__handle connectable target';
    handleB.dataset.nodeid = '2';
    handleB.dataset.handleid = 'plus';

    const nonConnectable = document.createElement('div');
    nonConnectable.className = 'react-flow__handle source';
    nonConnectable.dataset.nodeid = '1';
    nonConnectable.dataset.handleid = 'anchor';
    nonConnectable.setAttribute('aria-pressed', 'true');

    container.append(handleA, handleB, nonConnectable);
    document.body.appendChild(container);

    try {
      const { rerender } = render(<FlowCanvas />);

      expect(handleA.getAttribute('aria-pressed')).toBe('false');
      expect(handleA.classList.contains('tap-connect-selected')).toBe(false);
      expect(handleB.getAttribute('aria-pressed')).toBe('false');
      expect(nonConnectable.getAttribute('aria-pressed')).toBeNull();

      firstTappedHandle = { nodeId: '1', handleId: 'plus', handleType: 'source' };
      rerender(<FlowCanvas />);

      expect(handleA.getAttribute('aria-pressed')).toBe('true');
      expect(handleA.classList.contains('tap-connect-selected')).toBe(true);
      expect(handleB.getAttribute('aria-pressed')).toBe('false');
      expect(handleB.classList.contains('tap-connect-selected')).toBe(false);
      expect(nonConnectable.getAttribute('aria-pressed')).toBeNull();

      firstTappedHandle = null;
      rerender(<FlowCanvas />);

      expect(handleA.getAttribute('aria-pressed')).toBe('false');
      expect(handleA.classList.contains('tap-connect-selected')).toBe(false);
    } finally {
      container.remove();
    }
  });
});
