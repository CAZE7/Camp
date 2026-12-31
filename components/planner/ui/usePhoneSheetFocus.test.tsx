import { useCallback, useRef, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { usePhoneSheetFocus } from './usePhoneSheetFocus';

function TestPhoneSheetHost({
  initialOpen = false,
  showTrigger = true,
}: {
  initialOpen?: boolean;
  showTrigger?: boolean;
}) {
  const [open, setOpen] = useState(initialOpen);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);

  usePhoneSheetFocus({
    open,
    sheetRef,
    onClose: close,
    returnFocusTo: triggerRef,
  });

  if (open) {
    return (
      <div ref={sheetRef} tabIndex={-1} role="region" aria-label="Testblatt" data-testid="sheet">
        <button type="button" data-testid="sheet-close" onClick={close}>
          Schließen
        </button>
      </div>
    );
  }

  return (
    <div>
      {showTrigger && (
        <button ref={triggerRef} type="button" data-testid="trigger" onClick={() => setOpen(true)}>
          Öffnen
        </button>
      )}
    </div>
  );
}

describe('usePhoneSheetFocus', () => {
  it('moves focus into the sheet container on open and restores focus to trigger on close button or Escape', () => {
    render(<TestPhoneSheetHost />);

    const trigger = screen.getByTestId('trigger');
    trigger.focus();
    fireEvent.click(trigger);

    const sheet = screen.getByTestId('sheet');
    expect(document.activeElement).toBe(sheet);

    fireEvent.keyDown(document.activeElement ?? document, { key: 'Escape' });
    expect(screen.queryByTestId('sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('trigger'));

    fireEvent.click(screen.getByTestId('trigger'));
    expect(document.activeElement).toBe(screen.getByTestId('sheet'));

    fireEvent.click(screen.getByTestId('sheet-close'));
    expect(screen.queryByTestId('sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('trigger'));
  });

  it('ignores Escape while a modal dialog is open above the sheet', () => {
    render(<TestPhoneSheetHost initialOpen />);
    expect(screen.getByTestId('sheet')).toBeInTheDocument();

    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);

    try {
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.getByTestId('sheet')).toBeInTheDocument();
    } finally {
      modal.remove();
    }

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('trigger'));
  });

  it('safely skips focus restoration if the trigger is not mounted on close', () => {
    const focusSpy = vi.fn();
    const detached = document.createElement('button');
    detached.focus = focusSpy;

    function DetachedHost() {
      const [open, setOpen] = useState(true);
      const sheetRef = useRef<HTMLDivElement>(null);
      usePhoneSheetFocus({
        open,
        sheetRef,
        onClose: () => setOpen(false),
        returnFocusTo: () => detached,
      });
      return open ? (
        <div ref={sheetRef} tabIndex={-1} data-testid="sheet">
          Sheet
        </div>
      ) : (
        <div data-testid="closed" />
      );
    }

    render(<DetachedHost />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByTestId('closed')).toBeInTheDocument();
    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('re-focuses the sheet when focusKey changes while open and restores focus to the last active tab trigger', () => {
    function MultiTabSheetHost() {
      const [activeTab, setActiveTab] = useState<'a' | 'b' | null>(null);
      const sheetRef = useRef<HTMLDivElement>(null);
      const triggerRefs = useRef<Record<'a' | 'b', HTMLButtonElement | null>>({ a: null, b: null });
      const lastTabRef = useRef<'a' | 'b' | null>(null);

      const toggle = (tab: 'a' | 'b') => {
        lastTabRef.current = tab;
        setActiveTab((current) => (current === tab ? null : tab));
      };

      usePhoneSheetFocus({
        open: activeTab !== null,
        focusKey: activeTab,
        sheetRef,
        onClose: () => setActiveTab(null),
        returnFocusTo: () => (lastTabRef.current ? triggerRefs.current[lastTabRef.current] : null),
      });

      return (
        <div>
          <button
            ref={(el) => {
              triggerRefs.current.a = el;
            }}
            type="button"
            data-testid="tab-a"
            onClick={() => toggle('a')}
          >
            Tab A
          </button>
          <button
            ref={(el) => {
              triggerRefs.current.b = el;
            }}
            type="button"
            data-testid="tab-b"
            onClick={() => toggle('b')}
          >
            Tab B
          </button>
          {activeTab !== null && (
            <div
              ref={sheetRef}
              tabIndex={0}
              role="region"
              aria-label={`Blatt ${activeTab}`}
              data-testid="sheet"
            >
              <button type="button" data-testid="sheet-inner">
                Aktion {activeTab}
              </button>
            </div>
          )}
        </div>
      );
    }

    render(<MultiTabSheetHost />);

    const tabA = screen.getByTestId('tab-a');
    const tabB = screen.getByTestId('tab-b');

    fireEvent.click(tabA);
    const sheet = screen.getByTestId('sheet');
    expect(document.activeElement).toBe(sheet);

    // Move focus inside the sheet, then switch tabs while keeping the sheet open
    const innerButton = screen.getByTestId('sheet-inner');
    innerButton.focus();
    expect(document.activeElement).toBe(innerButton);

    fireEvent.click(tabB);
    expect(document.activeElement).toBe(sheet);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(tabB);
  });

  it('preempts a mount-time document bubble Escape listener and yields to an open modal dialog', () => {
    const bubbleEscapeSpy = vi.fn();
    const onBubbleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        bubbleEscapeSpy(event.defaultPrevented);
      }
    };
    document.addEventListener('keydown', onBubbleKeyDown);

    try {
      render(<TestPhoneSheetHost />);

      const trigger = screen.getByTestId('trigger');
      trigger.focus();
      fireEvent.click(trigger);
      const sheet = screen.getByTestId('sheet');
      expect(document.activeElement).toBe(sheet);

      // Outside pointer down must never close an in-flow phone sheet.
      fireEvent.pointerDown(document.body);
      expect(screen.getByTestId('sheet')).toBeInTheDocument();

      // When a modal dialog sits above the sheet, Escape passes untouched to bubble listeners.
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      document.body.appendChild(modal);
      try {
        const modalEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        fireEvent(modal, modalEscape);
        expect(screen.getByTestId('sheet')).toBeInTheDocument();
        expect(modalEscape.defaultPrevented).toBe(false);
        expect(bubbleEscapeSpy).toHaveBeenCalledTimes(1);
        expect(bubbleEscapeSpy).toHaveBeenCalledWith(false);
      } finally {
        modal.remove();
      }

      bubbleEscapeSpy.mockClear();

      // Without a modal, capture-phase Escape closes the sheet, restores focus, and blocks bubble listeners.
      const sheetEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      fireEvent(sheet, sheetEscape);
      expect(screen.queryByTestId('sheet')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByTestId('trigger'));
      expect(sheetEscape.defaultPrevented).toBe(true);
      expect(bubbleEscapeSpy).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', onBubbleKeyDown);
    }
  });
});
