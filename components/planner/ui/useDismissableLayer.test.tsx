import { useRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  useDismissableLayer,
  type DismissReason,
  type UseDismissableLayerOptions,
} from './useDismissableLayer';

function TestLayer({
  open = true,
  onDismiss,
  useGetterRef = false,
  options,
}: {
  open?: boolean;
  onDismiss: (reason: DismissReason) => void;
  useGetterRef?: boolean;
  options?: Omit<UseDismissableLayerOptions, 'open' | 'refs' | 'onDismiss'>;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useDismissableLayer({
    open,
    refs: useGetterRef ? [() => panelRef.current?.parentElement ?? null] : [panelRef, triggerRef],
    onDismiss,
    ...options,
  });

  return (
    <div>
      <button ref={triggerRef} type="button">
        Trigger
      </button>
      <div ref={panelRef} data-testid="layer-panel">
        Panel
      </div>
    </div>
  );
}

describe('useDismissableLayer', () => {
  it('dismisses on outside pointerdown and ignores pointerdown inside any provided ref', () => {
    const onDismiss = vi.fn();
    render(<TestLayer onDismiss={onDismiss} />);

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Trigger' }));
    fireEvent.pointerDown(screen.getByTestId('layer-panel'));
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.pointerDown(document.body);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith('outside-pointer');
  });

  it('supports element-getter targets for parent region containment', () => {
    const onDismiss = vi.fn();
    render(<TestLayer onDismiss={onDismiss} useGetterRef />);

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Trigger' }));
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.pointerDown(document.body);
    expect(onDismiss).toHaveBeenCalledWith('outside-pointer');
  });

  it('respects enableOutsidePointer: false and enableEscape: false', () => {
    const onDismiss = vi.fn();
    const { rerender } = render(
      <TestLayer onDismiss={onDismiss} options={{ enableOutsidePointer: false, enableEscape: true }} />
    );

    fireEvent.pointerDown(document.body);
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledWith('escape');

    onDismiss.mockClear();
    rerender(
      <TestLayer onDismiss={onDismiss} options={{ enableOutsidePointer: true, enableEscape: false }} />
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.pointerDown(document.body);
    expect(onDismiss).toHaveBeenCalledWith('outside-pointer');
  });

  it('supports capture-phase Escape with preventDefault and stopPropagation', () => {
    const onDismiss = vi.fn();
    const bubbleSpy = vi.fn();
    document.addEventListener('keydown', bubbleSpy);

    try {
      render(
        <TestLayer
          onDismiss={onDismiss}
          options={{ escapeCapture: true, preventEscapeDefault: true, stopEscapePropagation: true }}
        />
      );

      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      screen.getByTestId('layer-panel').dispatchEvent(event);

      expect(onDismiss).toHaveBeenCalledWith('escape');
      expect(event.defaultPrevented).toBe(true);
      expect(bubbleSpy).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', bubbleSpy);
    }
  });

  it('ignores already defaultPrevented Escape when respectDefaultPrevented is true', () => {
    const onDismiss = vi.fn();
    const preventCapture = (event: KeyboardEvent) => {
      if (event.key === 'Escape') event.preventDefault();
    };
    document.addEventListener('keydown', preventCapture, true);

    try {
      render(<TestLayer onDismiss={onDismiss} options={{ respectDefaultPrevented: true }} />);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onDismiss).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', preventCapture, true);
    }
  });

  it('does not listen while closed and cleans up listeners on close', () => {
    const onDismiss = vi.fn();
    const { rerender } = render(<TestLayer open={false} onDismiss={onDismiss} />);

    fireEvent.pointerDown(document.body);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDismiss).not.toHaveBeenCalled();

    rerender(<TestLayer open onDismiss={onDismiss} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledTimes(1);

    onDismiss.mockClear();
    rerender(<TestLayer open={false} onDismiss={onDismiss} />);
    fireEvent.pointerDown(document.body);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('restores focus to returnFocusTo on Escape when focus is inside the layer (default policy)', () => {
    const onDismiss = vi.fn();
    function FocusableLayer() {
      const triggerRef = useRef<HTMLButtonElement>(null);
      const panelRef = useRef<HTMLDivElement>(null);
      useDismissableLayer({
        open: true,
        refs: [panelRef, triggerRef],
        returnFocusTo: triggerRef,
        onDismiss,
      });
      return (
        <div>
          <button ref={triggerRef} type="button" data-testid="trigger">
            Trigger
          </button>
          <div ref={panelRef}>
            <button type="button" data-testid="inside-action">
              Inside
            </button>
          </div>
          <button type="button" data-testid="outside-action">
            Outside
          </button>
        </div>
      );
    }

    render(<FocusableLayer />);
    const trigger = screen.getByTestId('trigger');
    const inside = screen.getByTestId('inside-action');
    const focusSpy = vi.spyOn(trigger, 'focus');

    inside.focus();
    expect(document.activeElement).toBe(inside);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledWith('escape');
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(trigger);
  });

  it('respects restoreFocusPolicy when focus is outside the layer and never restores on outside-pointer', () => {
    const onDismiss = vi.fn();
    function PolicyLayer({ policy }: { policy?: UseDismissableLayerOptions['restoreFocusPolicy'] }) {
      const triggerRef = useRef<HTMLButtonElement>(null);
      const panelRef = useRef<HTMLDivElement>(null);
      useDismissableLayer({
        open: true,
        refs: [panelRef, triggerRef],
        returnFocusTo: triggerRef,
        restoreFocusPolicy: policy,
        onDismiss,
      });
      return (
        <div>
          <button ref={triggerRef} type="button" data-testid="trigger">
            Trigger
          </button>
          <div ref={panelRef}>
            <button type="button" data-testid="inside-action">
              Inside
            </button>
          </div>
          <button type="button" data-testid="outside-action">
            Outside
          </button>
        </div>
      );
    }

    const { rerender } = render(<PolicyLayer />);
    const trigger = screen.getByTestId('trigger');
    const inside = screen.getByTestId('inside-action');
    const outside = screen.getByTestId('outside-action');

    // Default 'escape-if-inside': does not steal focus when activeElement is outside the layer.
    outside.focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledWith('escape');
    expect(document.activeElement).toBe(outside);

    // Outside-pointer dismissal never pulls focus back to trigger.
    onDismiss.mockClear();
    outside.focus();
    fireEvent.pointerDown(outside);
    expect(onDismiss).toHaveBeenCalledWith('outside-pointer');
    expect(document.activeElement).toBe(outside);

    // 'escape-always': restores focus even when activeElement was outside.
    onDismiss.mockClear();
    rerender(<PolicyLayer policy="escape-always" />);
    outside.focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledWith('escape');
    expect(document.activeElement).toBe(trigger);

    // 'never': does not restore focus even when activeElement was inside.
    onDismiss.mockClear();
    rerender(<PolicyLayer policy="never" />);
    inside.focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledWith('escape');
    expect(document.activeElement).toBe(inside);
  });

  it('safely skips focus restoration when returnFocusTo target is disconnected', () => {
    const onDismiss = vi.fn();
    const detachedButton = document.createElement('button');
    const focusSpy = vi.spyOn(detachedButton, 'focus');

    render(
      <TestLayer
        onDismiss={onDismiss}
        options={{ returnFocusTo: () => detachedButton, restoreFocusPolicy: 'escape-always' }}
      />
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledWith('escape');
    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('ignores Escape when ignoreWhenModalOpen is true and a modal dialog is mounted', () => {
    const onDismiss = vi.fn();
    render(<TestLayer onDismiss={onDismiss} options={{ ignoreWhenModalOpen: true }} />);

    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);

    try {
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onDismiss).not.toHaveBeenCalled();
    } finally {
      modal.remove();
    }

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith('escape');
  });
});
