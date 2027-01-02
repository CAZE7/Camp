import { useRef, useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  hasOpenModalDialog,
  hasVisibleTooltip,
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

  it('preempts a mount-time document bubble listener when capture-phase Escape guards are enabled', () => {
    const onDismiss = vi.fn();
    const callOrder: string[] = [];
    const mountBubbleListener = vi.fn((event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        callOrder.push('bubble');
        event.preventDefault();
      }
    });
    document.addEventListener('keydown', mountBubbleListener);

    try {
      const { rerender } = render(
        <TestLayer
          open={false}
          onDismiss={(reason) => {
            callOrder.push('layer');
            onDismiss(reason);
          }}
          options={{
            escapeCapture: true,
            preventEscapeDefault: true,
            stopEscapePropagation: true,
            respectDefaultPrevented: true,
          }}
        />
      );

      // Opening after the bubble listener was mounted still preempts it via capture phase.
      rerender(
        <TestLayer
          open
          onDismiss={(reason) => {
            callOrder.push('layer');
            onDismiss(reason);
          }}
          options={{
            escapeCapture: true,
            preventEscapeDefault: true,
            stopEscapePropagation: true,
            respectDefaultPrevented: true,
          }}
        />
      );

      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);

      expect(onDismiss).toHaveBeenCalledTimes(1);
      expect(onDismiss).toHaveBeenCalledWith('escape');
      expect(callOrder).toEqual(['layer']);
      expect(event.defaultPrevented).toBe(true);
      expect(mountBubbleListener).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', mountBubbleListener);
    }
  });

  it('yields completely to an open modal dialog even when capture-phase Escape guards are enabled', () => {
    const onDismiss = vi.fn();
    const modalBubbleListener = vi.fn((event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
      }
    });
    document.addEventListener('keydown', modalBubbleListener);

    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);

    try {
      render(
        <TestLayer
          onDismiss={onDismiss}
          options={{
            escapeCapture: true,
            preventEscapeDefault: true,
            stopEscapePropagation: true,
            ignoreWhenModalOpen: true,
          }}
        />
      );

      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      modal.dispatchEvent(event);

      expect(onDismiss).not.toHaveBeenCalled();
      expect(modalBubbleListener).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(true);
    } finally {
      modal.remove();
      document.removeEventListener('keydown', modalBubbleListener);
    }
  });

  it('dismisses stacked layers in strict LIFO order even when the older layer uses capture-phase Escape', () => {
    const events: string[] = [];

    function StackedLayers() {
      const [cardOpen, setCardOpen] = useState(true);
      const [menuOpen, setMenuOpen] = useState(false);
      const cardRef = useRef<HTMLDivElement>(null);
      const cardTriggerRef = useRef<HTMLButtonElement>(null);
      const menuRef = useRef<HTMLDivElement>(null);
      const menuTriggerRef = useRef<HTMLButtonElement>(null);

      // Older background layer (FloatingMetricsCard-style capture guards)
      useDismissableLayer({
        open: cardOpen,
        refs: [cardRef],
        escapeCapture: true,
        preventEscapeDefault: true,
        stopEscapePropagation: true,
        ignoreWhenModalOpen: true,
        returnFocusTo: cardTriggerRef,
        onDismiss: (reason) => {
          events.push(`card:${reason}`);
          setCardOpen(false);
        },
      });

      // Newer foreground layer (PlannerMenubar-style with respectDefaultPrevented)
      useDismissableLayer({
        open: menuOpen,
        refs: [menuRef, menuTriggerRef],
        escapeCapture: true,
        preventEscapeDefault: true,
        stopEscapePropagation: true,
        respectDefaultPrevented: true,
        ignoreWhenModalOpen: true,
        returnFocusTo: menuTriggerRef,
        onDismiss: (reason) => {
          events.push(`menu:${reason}`);
          setMenuOpen(false);
        },
      });

      return (
        <div>
          <button ref={cardTriggerRef} type="button" data-testid="card-trigger">
            Kennzahlen
          </button>
          {cardOpen && (
            <div ref={cardRef} data-testid="card-panel">
              <button type="button" data-testid="card-inside">
                Card Action
              </button>
            </div>
          )}
          <button
            ref={menuTriggerRef}
            type="button"
            data-testid="menu-trigger"
            onClick={() => setMenuOpen(true)}
          >
            Bearbeiten
          </button>
          {menuOpen && (
            <div ref={menuRef} role="menu" data-testid="menu-panel">
              <button type="button" role="menuitem" data-testid="menu-item">
                Rückgängig
              </button>
            </div>
          )}
        </div>
      );
    }

    render(<StackedLayers />);
    expect(screen.getByTestId('card-panel')).toBeInTheDocument();

    // Open menu after card is already expanded
    fireEvent.click(screen.getByTestId('menu-trigger'));
    const menuItem = screen.getByTestId('menu-item');
    menuItem.focus();
    expect(document.activeElement).toBe(menuItem);

    // First Escape closes only the newer menu and restores focus to its trigger
    const firstEsc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      menuItem.dispatchEvent(firstEsc);
    });
    expect(firstEsc.defaultPrevented).toBe(true);
    expect(events).toEqual(['menu:escape']);
    expect(screen.queryByTestId('menu-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('card-panel')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('menu-trigger'));

    // Second Escape closes the older card
    const cardInside = screen.getByTestId('card-inside');
    cardInside.focus();
    fireEvent.keyDown(cardInside, { key: 'Escape' });
    expect(events).toEqual(['menu:escape', 'card:escape']);
    expect(screen.queryByTestId('card-panel')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('card-trigger'));
  });

  it('yields Escape to a visible tooltip without preventing default and resumes once hidden or ending', () => {
    const onDismiss = vi.fn();
    const tooltipEscapeSpy = vi.fn();
    document.addEventListener('keydown', tooltipEscapeSpy);

    const tooltip = document.createElement('div');
    tooltip.setAttribute('role', 'tooltip');
    tooltip.setAttribute('data-slot', 'tooltip-popup');
    tooltip.textContent = 'Rückgängig (Strg+Z)';
    document.body.appendChild(tooltip);

    try {
      render(
        <TestLayer
          onDismiss={onDismiss}
          options={{
            escapeCapture: true,
            preventEscapeDefault: true,
            stopEscapePropagation: true,
          }}
        />
      );

      expect(hasVisibleTooltip()).toBe(true);

      // Active visible tooltip -> layer yields completely so tooltip can dismiss itself
      const blockedEsc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      document.body.dispatchEvent(blockedEsc);
      expect(onDismiss).not.toHaveBeenCalled();
      expect(blockedEsc.defaultPrevented).toBe(false);
      expect(tooltipEscapeSpy).toHaveBeenCalledTimes(1);

      // Base UI fade-out (`data-ending-style`) -> tooltip is already closing, do not drop Escape
      tooltip.setAttribute('data-ending-style', '');
      expect(hasVisibleTooltip()).toBe(false);
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(onDismiss).toHaveBeenCalledTimes(1);
      expect(onDismiss).toHaveBeenCalledWith('escape');

      // Hidden plain `[role="tooltip"]` (`hidden` / `display: none`) is also ignored
      onDismiss.mockClear();
      tooltip.removeAttribute('data-ending-style');
      tooltip.setAttribute('hidden', '');
      expect(hasVisibleTooltip()).toBe(false);
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(onDismiss).toHaveBeenCalledTimes(1);

      onDismiss.mockClear();
      tooltip.removeAttribute('hidden');
      tooltip.style.display = 'none';
      expect(hasVisibleTooltip()).toBe(false);
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(onDismiss).toHaveBeenCalledTimes(1);
    } finally {
      tooltip.remove();
      document.removeEventListener('keydown', tooltipEscapeSpy);
    }
  });

  it('yields Escape when focus is inside an external [role="menu"] outside the topmost layer refs', () => {
    const onDismiss = vi.fn();
    const externalMenuEscape = vi.fn();

    render(
      <div>
        <TestLayer
          onDismiss={onDismiss}
          options={{
            escapeCapture: true,
            preventEscapeDefault: true,
            stopEscapePropagation: true,
          }}
        />
        <div
          role="menu"
          aria-label="Externes Menü"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              externalMenuEscape();
            }
          }}
        >
          <button type="button" role="menuitem" data-testid="external-menuitem">
            Eintrag
          </button>
        </div>
      </div>
    );

    const externalItem = screen.getByTestId('external-menuitem');
    externalItem.focus();

    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    externalItem.dispatchEvent(esc);

    expect(onDismiss).not.toHaveBeenCalled();
    expect(externalMenuEscape).toHaveBeenCalledTimes(1);
    expect(esc.defaultPrevented).toBe(true);
  });

  it('cleans up stack entries on unmount so underlying layers handle subsequent Escape presses', () => {
    const bottomDismiss = vi.fn();
    const topDismiss = vi.fn();

    function UnmountHarness({ showTop }: { showTop: boolean }) {
      return (
        <div>
          <TestLayer
            onDismiss={bottomDismiss}
            options={{ escapeCapture: true, preventEscapeDefault: true, stopEscapePropagation: true }}
          />
          {showTop && (
            <TestLayer
              onDismiss={topDismiss}
              options={{ escapeCapture: true, preventEscapeDefault: true, stopEscapePropagation: true }}
            />
          )}
        </div>
      );
    }

    const { rerender } = render(<UnmountHarness showTop />);
    rerender(<UnmountHarness showTop={false} />);

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(topDismiss).not.toHaveBeenCalled();
    expect(bottomDismiss).toHaveBeenCalledTimes(1);
    expect(bottomDismiss).toHaveBeenCalledWith('escape');
  });

  it('excludes the layer element itself from hasOpenModalDialog while still yielding to another modal dialog', () => {
    const onDismiss = vi.fn();

    function DialogLayer() {
      const dialogRef = useRef<HTMLDivElement>(null);
      useDismissableLayer({
        open: true,
        refs: [dialogRef],
        onDismiss,
        enableOutsidePointer: false,
        escapeCapture: true,
        preventEscapeDefault: true,
        stopEscapePropagation: true,
        ignoreWhenModalOpen: true,
      });

      return (
        <div ref={dialogRef} role="dialog" aria-modal="true" data-testid="self-modal">
          Eigenschaften
        </div>
      );
    }

    render(<DialogLayer />);
    const selfModal = screen.getByTestId('self-modal');

    expect(hasOpenModalDialog()).toBe(true);
    expect(hasOpenModalDialog(selfModal)).toBe(false);
    expect(hasOpenModalDialog([selfModal])).toBe(false);

    // Higher modal dialog above the layer must still block Escape.
    const topModal = document.createElement('div');
    topModal.setAttribute('role', 'dialog');
    topModal.setAttribute('aria-modal', 'true');
    document.body.appendChild(topModal);
    try {
      expect(hasOpenModalDialog(selfModal)).toBe(true);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onDismiss).not.toHaveBeenCalled();
    } finally {
      topModal.remove();
    }

    // Without a higher modal, the dialog-role layer handles Escape normally.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith('escape');
  });
});
