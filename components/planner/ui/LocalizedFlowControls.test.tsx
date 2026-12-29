import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type React from 'react';
import { LocalizedFlowControls } from './LocalizedFlowControls';

const { zoomInMock, zoomOutMock, fitViewMock, setStateMock, storeState } = vi.hoisted(() => ({
  zoomInMock: vi.fn(),
  zoomOutMock: vi.fn(),
  fitViewMock: vi.fn(),
  setStateMock: vi.fn(),
  storeState: {
    nodesDraggable: true,
    nodesConnectable: true,
    elementsSelectable: true,
    transform: [0, 0, 1] as [number, number, number],
    minZoom: 0.2,
    maxZoom: 2,
  },
}));

vi.mock('@xyflow/react', () => ({
  useReactFlow: () => ({
    zoomIn: zoomInMock,
    zoomOut: zoomOutMock,
    fitView: fitViewMock,
  }),
  useStore: <T,>(selector: (state: typeof storeState) => T) => selector(storeState),
  useStoreApi: () => ({
    setState: setStateMock,
  }),
  Controls: ({
    children,
    'aria-label': ariaLabel,
    showZoom,
    showFitView,
    showInteractive,
    className,
  }: {
    children?: React.ReactNode;
    'aria-label'?: string;
    showZoom?: boolean;
    showFitView?: boolean;
    showInteractive?: boolean;
    className?: string;
  }) => (
    <div
      data-testid="rf-controls-wrapper"
      aria-label={ariaLabel}
      data-show-zoom={String(showZoom)}
      data-show-fit-view={String(showFitView)}
      data-show-interactive={String(showInteractive)}
      className={className}
    >
      {children}
    </div>
  ),
  ControlButton: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
}));

describe('LocalizedFlowControls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storeState.nodesDraggable = true;
    storeState.nodesConnectable = true;
    storeState.elementsSelectable = true;
    storeState.transform = [0, 0, 1];
    storeState.minZoom = 0.2;
    storeState.maxZoom = 2;
  });

  it('renders German aria-labels and titles and disables built-in English React Flow buttons', () => {
    render(<LocalizedFlowControls />);

    const wrapper = screen.getByTestId('rf-controls-wrapper');
    expect(wrapper).toHaveAttribute('aria-label', 'Kartensteuerung');
    expect(wrapper).toHaveAttribute('data-show-zoom', 'false');
    expect(wrapper).toHaveAttribute('data-show-fit-view', 'false');
    expect(wrapper).toHaveAttribute('data-show-interactive', 'false');

    const expectedLabels = ['Vergrößern', 'Verkleinern', 'Ansicht einpassen', 'Interaktivität umschalten'];
    for (const label of expectedLabels) {
      const btn = screen.getByRole('button', { name: label });
      expect(btn).toHaveAttribute('title', label);
      expect(btn.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    }

    for (const englishLabel of ['Zoom In', 'Zoom Out', 'Fit View', 'Toggle Interactivity']) {
      expect(screen.queryByRole('button', { name: englishLabel })).not.toBeInTheDocument();
    }
  });

  it('wires zoom, fitView, and interactivity actions and forwards optional callbacks', () => {
    const onZoomIn = vi.fn();
    const onZoomOut = vi.fn();
    const onFitView = vi.fn();
    const onInteractiveChange = vi.fn();
    const fitViewOptions = { padding: 0.2 };

    render(
      <LocalizedFlowControls
        fitViewOptions={fitViewOptions}
        onZoomIn={onZoomIn}
        onZoomOut={onZoomOut}
        onFitView={onFitView}
        onInteractiveChange={onInteractiveChange}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Vergrößern' }));
    expect(zoomInMock).toHaveBeenCalledTimes(1);
    expect(onZoomIn).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Verkleinern' }));
    expect(zoomOutMock).toHaveBeenCalledTimes(1);
    expect(onZoomOut).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Ansicht einpassen' }));
    expect(fitViewMock).toHaveBeenCalledWith(fitViewOptions);
    expect(onFitView).toHaveBeenCalledTimes(1);

    const interactiveBtn = screen.getByRole('button', { name: 'Interaktivität umschalten' });
    expect(interactiveBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(interactiveBtn);
    expect(setStateMock).toHaveBeenCalledWith({
      nodesDraggable: false,
      nodesConnectable: false,
      elementsSelectable: false,
    });
    expect(onInteractiveChange).toHaveBeenCalledWith(false);
  });

  it('disables zoom buttons at min/max zoom and respects visibility props', () => {
    storeState.transform = [0, 0, 2];
    const { rerender } = render(<LocalizedFlowControls showInteractive={false} />);

    expect(screen.getByRole('button', { name: 'Vergrößern' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Verkleinern' })).not.toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Interaktivität umschalten' })).not.toBeInTheDocument();

    storeState.transform = [0, 0, 0.2];
    rerender(<LocalizedFlowControls showFitView={false} />);
    expect(screen.getByRole('button', { name: 'Verkleinern' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Ansicht einpassen' })).not.toBeInTheDocument();
  });
});
