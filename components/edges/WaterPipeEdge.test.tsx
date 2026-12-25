import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Position } from '@xyflow/react';
import WaterPipeEdge from './WaterPipeEdge';
import { useReactFlow } from '@xyflow/react';
import { type MockBaseEdgeProps } from '../../test-helpers/reactflowMocks'; // AUDIT T1

// Mock reactflow
vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual('@xyflow/react');
  return {
    ...actual,
    BaseEdge: vi.fn(
      // AUDIT T1: ohne Typ waren alle vier Props `any` und landeten untypt
      // im gemockten <path>.
      ({ id, path, style, markerEnd }: MockBaseEdgeProps) => (
        <path data-testid="base-edge" id={id} d={path} style={style} markerEnd={markerEnd} />
      )
    ),
    EdgeLabelRenderer: vi.fn(({ children }) => <div data-testid="edge-label-renderer">{children}</div>),
    getBezierPath: vi.fn(() => ['bezier-path', 0, 0]),
    getSmoothStepPath: vi.fn(() => ['smooth-step-path', 0, 0, 0, 0]),
    useReactFlow: vi.fn(),
  };
});

/**
 * Typisierter Mock-Factory: liefert stets einen vollständigen
 * `useReactFlow`-Rückgabe-Wert (getNode/getNodes), damit neue React-Flow-APIs,
 * die die Edge-Komponente nutzt, nicht zu `TypeError`s in Tests führen.
 */
type ReactFlowMock = {
  getNode: (id: string) => { id: string; type?: string } | null;
  getNodes: () => Array<{
    id: string;
    type?: string;
    position: { x: number; y: number };
    width?: number;
    height?: number;
    measured?: { width?: number; height?: number };
  }>;
};

const mockReactFlow = (overrides: Partial<ReactFlowMock> = {}): void => {
  vi.mocked(useReactFlow).mockReturnValue({
    getNode: (id: string) => {
      void id;
      return null;
    },
    getNodes: () => [],
    ...overrides,
  } as unknown as ReturnType<typeof useReactFlow>);
};

const nodeById =
  (id: string, type: string) =>
  (lookup: string): { id: string; type: string } | null =>
    lookup === id ? { id, type } : null;

/**
 * Rohre werden in React Flow innerhalb von `<svg class="react-flow__edges">`
 * gerendert. Ohne diesen Namensraum legt React `<path>`/`<animateMotion>` als
 * unbekannte HTML-Tags an und meldet das als Fehler — die Tests rendern deshalb
 * im selben Namensraum wie die Produktion.
 */
const renderEdge = (edge: ReactElement) => render(<svg>{edge}</svg>);

describe('WaterPipeEdge', () => {
  const defaultProps = {
    id: 'e1-2',
    source: '1',
    target: '2',
    sourceX: 0,
    sourceY: 0,
    targetX: 100,
    targetY: 100,
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
    data: {},
    selected: false,
    sourceHandle: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockReactFlow();
  });

  it('renders correctly with default props (fresh water)', () => {
    const { getByTestId } = renderEdge(<WaterPipeEdge {...defaultProps} />);

    const baseEdge = getByTestId('base-edge');
    expect(baseEdge).toBeInTheDocument();
    expect(baseEdge).toHaveAttribute('d', 'smooth-step-path');
    expect(baseEdge).toHaveStyle({ stroke: 'var(--de-pipe-fresh)' });
  });

  it('renders as gray water when source node is sink', () => {
    mockReactFlow({ getNode: nodeById('1', 'sink') });

    const { getByTestId } = renderEdge(<WaterPipeEdge {...defaultProps} />);

    const baseEdge = getByTestId('base-edge');
    expect(baseEdge).toHaveStyle({ stroke: 'var(--de-pipe-gray)' });
  });

  it('renders as gray water when source node is shower', () => {
    mockReactFlow({ getNode: nodeById('1', 'shower') });

    const { getByTestId } = renderEdge(<WaterPipeEdge {...defaultProps} />);

    const baseEdge = getByTestId('base-edge');
    expect(baseEdge).toHaveStyle({ stroke: 'var(--de-pipe-gray)' });
  });

  it('renders as gray water when source node is grayWaterTank', () => {
    mockReactFlow({ getNode: nodeById('1', 'grayWaterTank') });

    const { getByTestId } = renderEdge(<WaterPipeEdge {...defaultProps} />);

    const baseEdge = getByTestId('base-edge');
    expect(baseEdge).toHaveStyle({ stroke: 'var(--de-pipe-gray)' });
  });

  it('renders as gray water when data.pipeType is gray, overriding source node type', () => {
    // Not gray water by default — pipeType override wins.
    mockReactFlow({ getNode: nodeById('1', 'freshWaterTank') });

    const { getByTestId } = renderEdge(<WaterPipeEdge {...defaultProps} data={{ pipeType: 'gray' }} />);

    const baseEdge = getByTestId('base-edge');
    expect(baseEdge).toHaveStyle({ stroke: 'var(--de-pipe-gray)' });
  });

  it('renders as fresh water when data.pipeType is fresh, overriding source node type', () => {
    // Gray water by default — pipeType override wins.
    mockReactFlow({ getNode: nodeById('1', 'sink') });

    const { getByTestId } = renderEdge(<WaterPipeEdge {...defaultProps} data={{ pipeType: 'fresh' }} />);

    const baseEdge = getByTestId('base-edge');
    expect(baseEdge).toHaveStyle({ stroke: 'var(--de-pipe-fresh)' });
  });

  it('renders selected state with var(--pipe-selected) stroke', () => {
    const { getByTestId } = renderEdge(<WaterPipeEdge {...defaultProps} selected={true} />);

    const baseEdge = getByTestId('base-edge');
    expect(baseEdge).toHaveStyle({ stroke: 'var(--pipe-selected)' }); // --pipe-selected = #c2410c
  });

  it('renders a 44-px screen-space interaction path without duplicate inner tab stop', () => {
    const { container } = renderEdge(<WaterPipeEdge {...defaultProps} />);

    const interactionPath = container.querySelector('#e1-2_interaction');
    expect(interactionPath).toBeInTheDocument();
    expect(interactionPath).toHaveClass('planner-edge-hit-target');
    expect(interactionPath).toHaveAttribute('stroke', 'transparent');
    expect(interactionPath).toHaveAttribute('d', 'smooth-step-path');
    expect(interactionPath).toHaveAttribute('stroke-width', '44');
    expect(interactionPath).toHaveStyle({ cursor: 'pointer', pointerEvents: 'stroke' });
    expect(interactionPath).not.toHaveAttribute('tabindex');
    expect(interactionPath).not.toHaveAttribute('role');
    expect(interactionPath).not.toHaveAttribute('aria-label');
  });
});
