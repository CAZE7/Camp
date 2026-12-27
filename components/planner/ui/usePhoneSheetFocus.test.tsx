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

    fireEvent.keyDown(window, { key: 'Escape' });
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
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.getByTestId('sheet')).toBeInTheDocument();
    } finally {
      modal.remove();
    }

    fireEvent.keyDown(window, { key: 'Escape' });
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
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('closed')).toBeInTheDocument();
    expect(focusSpy).not.toHaveBeenCalled();
  });
});
