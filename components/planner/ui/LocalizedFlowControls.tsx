'use client';

import {
  Controls,
  ControlButton,
  useReactFlow,
  useStore,
  useStoreApi,
  type ControlProps,
} from '@xyflow/react';
import { Lock, Maximize2, Minus, Plus, Unlock } from 'lucide-react';

export type LocalizedFlowControlsProps = ControlProps;

const ICON_STYLE = { fill: 'none' } as const;

export function LocalizedFlowControls({
  showZoom = true,
  showFitView = true,
  showInteractive = true,
  fitViewOptions,
  onZoomIn,
  onZoomOut,
  onFitView,
  onInteractiveChange,
  'aria-label': ariaLabel = 'Kartensteuerung',
  children,
  ...rest
}: LocalizedFlowControlsProps) {
  const store = useStoreApi();
  const isInteractive = useStore(
    (state) => state.nodesDraggable || state.nodesConnectable || state.elementsSelectable
  );
  const minZoomReached = useStore((state) => state.transform[2] <= state.minZoom);
  const maxZoomReached = useStore((state) => state.transform[2] >= state.maxZoom);
  const { zoomIn, zoomOut, fitView } = useReactFlow();

  const handleZoomIn = () => {
    void zoomIn();
    onZoomIn?.();
  };

  const handleZoomOut = () => {
    void zoomOut();
    onZoomOut?.();
  };

  const handleFitView = () => {
    void fitView(fitViewOptions);
    onFitView?.();
  };

  const handleToggleInteractivity = () => {
    const nextInteractive = !isInteractive;
    store.setState({
      nodesDraggable: nextInteractive,
      nodesConnectable: nextInteractive,
      elementsSelectable: nextInteractive,
    });
    onInteractiveChange?.(nextInteractive);
  };

  return (
    <Controls {...rest} showZoom={false} showFitView={false} showInteractive={false} aria-label={ariaLabel}>
      {showZoom && (
        <>
          <ControlButton
            type="button"
            className="react-flow__controls-zoomin"
            onClick={handleZoomIn}
            title="Vergrößern"
            aria-label="Vergrößern"
            disabled={maxZoomReached}
          >
            <Plus className="h-3.5 w-3.5" style={ICON_STYLE} aria-hidden="true" />
          </ControlButton>
          <ControlButton
            type="button"
            className="react-flow__controls-zoomout"
            onClick={handleZoomOut}
            title="Verkleinern"
            aria-label="Verkleinern"
            disabled={minZoomReached}
          >
            <Minus className="h-3.5 w-3.5" style={ICON_STYLE} aria-hidden="true" />
          </ControlButton>
        </>
      )}
      {showFitView && (
        <ControlButton
          type="button"
          className="react-flow__controls-fitview"
          onClick={handleFitView}
          title="Ansicht einpassen"
          aria-label="Ansicht einpassen"
        >
          <Maximize2 className="h-3.5 w-3.5" style={ICON_STYLE} aria-hidden="true" />
        </ControlButton>
      )}
      {showInteractive && (
        <ControlButton
          type="button"
          className="react-flow__controls-interactive"
          onClick={handleToggleInteractivity}
          title="Interaktivität umschalten"
          aria-label="Interaktivität umschalten"
          aria-pressed={isInteractive}
        >
          {isInteractive ? (
            <Unlock className="h-3.5 w-3.5" style={ICON_STYLE} aria-hidden="true" />
          ) : (
            <Lock className="h-3.5 w-3.5" style={ICON_STYLE} aria-hidden="true" />
          )}
        </ControlButton>
      )}
      {children}
    </Controls>
  );
}
