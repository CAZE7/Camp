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
});
