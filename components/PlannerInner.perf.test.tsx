import { act, fireEvent, render, screen } from '@testing-library/react';
import { useStoreApi } from '@xyflow/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import type { CableEdgeData } from '../lib/domain/cableEdgeData';
import * as verifyPipeline from '../lib/verify/pipeline';
import { usePlannerStore } from '../store/usePlannerStore';
import { useAppStore } from '../lib/store';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/elektrik-planung',
}));

vi.mock('./planner/PlannerSidebar', () => ({
  PlannerSidebar: () => <div data-testid="planner-sidebar" />,
}));
vi.mock('./planner/PlannerInspector', () => ({
  PlannerInspector: () => <div data-testid="planner-inspector" />,
}));
vi.mock('./planner/PlannerDashboard', () => ({
  PlannerDashboard: () => <div data-testid="planner-dashboard" />,
}));
vi.mock('./planner/ExpertPanel', () => ({
  ExpertPanel: () => <div data-testid="expert-panel" />,
}));
vi.mock('./planner/OnboardingWizard', () => ({
  OnboardingWizard: () => null,
}));
vi.mock('./planner/hooks/usePlannerEntryPlan', () => ({
  usePlannerEntryPlan: () => ({ notice: null, dismissNotice: vi.fn() }),
}));

const probe = vi.hoisted(() => ({
  shellRenderCount: 0,
  flowStoreApi: null as null | { setState: (partial: Record<string, unknown>) => void },
}));

// FlowCanvas is rendered directly by PlannerShell without React.memo, so every
// render of PlannerShell invokes this stub exactly once.
vi.mock('./planner/FlowCanvas', () => ({
  FlowCanvas: function FlowCanvasProbe() {
    probe.shellRenderCount += 1;
    const storeApi = useStoreApi();
    probe.flowStoreApi = storeApi as unknown as { setState: (partial: Record<string, unknown>) => void };
    return <div data-testid="flow-canvas" />;
  },
}));

import PlannerInner from './PlannerInner';

const seedSchematic = () => {
  const nodes: Node[] = [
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
  const edges: Edge<CableEdgeData>[] = [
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
  useAppStore.setState({ hasOnboarded: true });
  usePlannerStore.setState({
    viewMode: 'electric',
    nodes,
    edges,
    electricalRevision: 1,
    waterNodes: [],
    waterEdges: [],
    selectedNodes: [],
    selectedEdges: [],
    historyPast: [],
    historyFuture: [],
    canUndo: false,
    canRedo: false,
    plannerErrors: [],
    lockedMutationErrors: [],
    autoWireReport: null,
    autoWirePreview: null,
    waterWarning: null,
    focusMode: false,
  });
};

const setPhoneViewport = (phone: boolean) => {
  window.matchMedia = ((query: string) => ({
    matches: phone && query.includes('max-width: 767px'),
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
};

describe('PlannerShell render isolation during drags and zoom updates', () => {
  beforeEach(() => {
    probe.shellRenderCount = 0;
    probe.flowStoreApi = null;
    setPhoneViewport(false);
    seedSchematic();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders PlannerShell 0 times and runs verifyPlan 0 times across 20 position drag frames', () => {
    const verifySpy = vi.spyOn(verifyPipeline, 'verifyPlan');
    const { unmount } = render(<PlannerInner />);

    const rendersAfterMount = probe.shellRenderCount;
    const verifyCallsAfterMount = verifySpy.mock.calls.length;
    expect(verifyCallsAfterMount).toBeGreaterThanOrEqual(1);

    for (let frame = 1; frame <= 20; frame++) {
      act(() => {
        usePlannerStore.getState().onNodesChange([
          {
            type: 'position',
            id: 'load-1',
            dragging: frame < 20,
            position: { x: 320 + frame * 10, y: frame * 4 },
          },
        ]);
      });
    }

    expect(probe.shellRenderCount).toBe(rendersAfterMount);
    expect(verifySpy.mock.calls.length).toBe(verifyCallsAfterMount);

    // An electrical mutation immediately runs verifyPlan without re-rendering PlannerShell
    act(() => {
      usePlannerStore.getState().updateNodeData('load-1', { watts: 480 });
    });
    expect(verifySpy.mock.calls.length).toBe(verifyCallsAfterMount + 1);
    expect(probe.shellRenderCount).toBe(rendersAfterMount);

    unmount();
  });

  it('renders PlannerShell 0 times across 10 React Flow zoom updates while PlannerStatusBar updates live', () => {
    const { unmount } = render(<PlannerInner />);

    expect(probe.flowStoreApi).not.toBeNull();
    expect(screen.getByTestId('planner-statusbar')).toHaveTextContent('Zoom 100 %');

    const rendersAfterMount = probe.shellRenderCount;

    for (let step = 1; step <= 10; step++) {
      const zoom = 0.5 + step * 0.15;
      act(() => {
        probe.flowStoreApi!.setState({ transform: [0, 0, zoom] });
      });
      expect(screen.getByTestId('planner-statusbar')).toHaveTextContent(`Zoom ${Math.round(zoom * 100)} %`);
    }

    expect(probe.shellRenderCount).toBe(rendersAfterMount);
    unmount();
  });

  it('renders PlannerShell 0 times across 10 React Flow zoom updates while PhoneCanvasTools updates live', () => {
    setPhoneViewport(true);
    const { unmount } = render(<PlannerInner />);

    act(() => {
      fireEvent.click(screen.getByTestId('nav-tab-schaltplan'));
    });

    act(() => {
      fireEvent.click(screen.getByTestId('phone-controls-toggle'));
    });

    expect(probe.flowStoreApi).not.toBeNull();
    expect(screen.getByTestId('phone-zoom')).toHaveTextContent('100 %');

    const rendersAfterMount = probe.shellRenderCount;

    for (let step = 1; step <= 10; step++) {
      const zoom = 0.6 + step * 0.1;
      act(() => {
        probe.flowStoreApi!.setState({ transform: [0, 0, zoom] });
      });
      expect(screen.getByTestId('phone-zoom')).toHaveTextContent(`${Math.round(zoom * 100)} %`);
    }

    expect(probe.shellRenderCount).toBe(rendersAfterMount);
    unmount();
  });
});
