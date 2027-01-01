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

  it('focuses initialFocusTarget selector on open, dismisses on Escape from an input, and restores focus to trigger', () => {
    function SearchSheetHost() {
      const [open, setOpen] = useState(false);
      const sheetRef = useRef<HTMLDivElement>(null);
      const triggerRef = useRef<HTMLButtonElement>(null);

      usePhoneSheetFocus({
        open,
        sheetRef,
        initialFocusTarget: '#sheet-search',
        onClose: () => setOpen(false),
        returnFocusTo: triggerRef,
      });

      return (
        <div>
          {!open && (
            <button ref={triggerRef} type="button" data-testid="open-search" onClick={() => setOpen(true)}>
              Katalog öffnen
            </button>
          )}
          {open && (
            <div ref={sheetRef} tabIndex={-1} data-testid="search-sheet">
              <input id="sheet-search" data-testid="sheet-search" type="search" />
            </div>
          )}
        </div>
      );
    }

    render(<SearchSheetHost />);
    const trigger = screen.getByTestId('open-search');
    trigger.focus();
    fireEvent.click(trigger);

    const searchInput = screen.getByTestId('sheet-search');
    expect(document.activeElement).toBe(searchInput);

    fireEvent.keyDown(searchInput, { key: 'Escape', bubbles: true });
    expect(screen.queryByTestId('search-sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('open-search'));
  });

  it('respects event.defaultPrevented and stopPropagation from nested inputs on Escape when escapeCapture is false', () => {
    const onClose = vi.fn();

    function NestedInputSheet() {
      const sheetRef = useRef<HTMLDivElement>(null);
      const [draft, setDraft] = useState('3,5');

      usePhoneSheetFocus({
        open: true,
        sheetRef,
        escapeCapture: false,
        onClose,
      });

      return (
        <div ref={sheetRef} tabIndex={-1} data-testid="sheet">
          <input
            data-testid="nested-length"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Escape') {
                setDraft('2,0');
                event.currentTarget.blur();
              }
            }}
          />
        </div>
      );
    }

    render(<NestedInputSheet />);
    const input = screen.getByTestId('nested-length');
    input.focus();

    // First Escape is stopped by the nested input to cancel the draft edit
    fireEvent.keyDown(input, { key: 'Escape', bubbles: true });
    expect(onClose).not.toHaveBeenCalled();
    expect(input).toHaveValue('2,0');

    // Already defaultPrevented Escape must also be ignored
    const prevented = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
    prevented.preventDefault();
    document.dispatchEvent(prevented);
    expect(onClose).not.toHaveBeenCalled();

    // Subsequent Escape closes the sheet
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('retries trigger restoration on requestAnimationFrame and falls back to main#main when trigger is absent', async () => {
    const mainEl = document.createElement('main');
    mainEl.id = 'main';
    mainEl.setAttribute('tabindex', '-1');
    document.body.appendChild(mainEl);

    function DelayedTriggerHost({ remountTrigger }: { remountTrigger: boolean }) {
      const [open, setOpen] = useState(true);
      const [showTrigger, setShowTrigger] = useState(false);
      const sheetRef = useRef<HTMLDivElement>(null);

      usePhoneSheetFocus({
        open,
        sheetRef,
        onClose: () => {
          setOpen(false);
          if (remountTrigger) {
            setShowTrigger(true);
          }
        },
        returnFocusTo: () => document.querySelector<HTMLElement>('[data-testid="remounted-trigger"]'),
      });

      return (
        <div>
          {open && (
            <div ref={sheetRef} tabIndex={-1} data-testid="sheet">
              Blatt
            </div>
          )}
          {showTrigger && (
            <button type="button" data-testid="remounted-trigger">
              Auslöser
            </button>
          )}
        </div>
      );
    }

    try {
      // Case 1: trigger is absent on close -> falls back to main#main after rAF
      const first = render(<DelayedTriggerHost remountTrigger={false} />);
      fireEvent.keyDown(document, { key: 'Escape' });
      await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));
      expect(document.activeElement).toBe(mainEl);
      first.unmount();

      // Case 2: trigger remounts on close -> restored synchronously
      render(<DelayedTriggerHost remountTrigger />);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(document.activeElement).toBe(screen.getByTestId('remounted-trigger'));
    } finally {
      mainEl.remove();
    }
  });

  it('restores focus when a conditionally mounted phone sheet unmounts while open', () => {
    function ConditionalSheet({ onClose }: { onClose: () => void }) {
      const sheetRef = useRef<HTMLDivElement>(null);
      usePhoneSheetFocus({
        open: true,
        sheetRef,
        onClose,
        returnFocusTo: () => document.querySelector<HTMLElement>('[data-testid="conditional-trigger"]'),
      });
      return (
        <div ref={sheetRef} tabIndex={-1} data-testid="conditional-sheet">
          <button type="button" data-testid="conditional-close" onClick={onClose}>
            Schließen
          </button>
        </div>
      );
    }

    function Host() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          {!open && (
            <button type="button" data-testid="conditional-trigger" onClick={() => setOpen(true)}>
              Kabelplan
            </button>
          )}
          {open && <ConditionalSheet onClose={() => setOpen(false)} />}
        </div>
      );
    }

    render(<Host />);
    const trigger = screen.getByTestId('conditional-trigger');
    trigger.focus();
    fireEvent.click(trigger);
    expect(document.activeElement).toBe(screen.getByTestId('conditional-sheet'));

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('conditional-sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('conditional-trigger'));
  });

  it('does not steal focus when closed by activating an external navigation button', () => {
    function NavHost() {
      const [open, setOpen] = useState(true);
      const sheetRef = useRef<HTMLDivElement>(null);
      const triggerRef = useRef<HTMLButtonElement>(null);

      usePhoneSheetFocus({
        open,
        sheetRef,
        onClose: () => setOpen(false),
        returnFocusTo: triggerRef,
      });

      return (
        <div>
          {!open && (
            <button ref={triggerRef} type="button" data-testid="trigger">
              Auslöser
            </button>
          )}
          {open && (
            <div ref={sheetRef} tabIndex={-1} data-testid="sheet">
              Blatt
            </div>
          )}
          <button
            type="button"
            data-testid="nav-tab"
            onClick={() => {
              setOpen(false);
            }}
          >
            Schaltplan
          </button>
        </div>
      );
    }

    render(<NavHost />);
    const navTab = screen.getByTestId('nav-tab');
    navTab.focus();
    fireEvent.click(navTab);

    expect(screen.queryByTestId('sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(navTab);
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

  it('handles Escape and restores focus when the sheet itself is role="dialog" aria-modal="true", while yielding to a higher modal', () => {
    function DialogSheetHost() {
      const [open, setOpen] = useState(false);
      const triggerRef = useRef<HTMLButtonElement>(null);
      const sheetRef = useRef<HTMLDivElement>(null);

      usePhoneSheetFocus({
        open,
        sheetRef,
        onClose: () => setOpen(false),
        returnFocusTo: triggerRef,
      });

      return (
        <div>
          <button ref={triggerRef} type="button" data-testid="dialog-trigger" onClick={() => setOpen(true)}>
            Öffnen
          </button>
          {open && (
            <div
              ref={sheetRef}
              role="dialog"
              aria-modal="true"
              aria-label="Eigenschaften"
              tabIndex={-1}
              data-testid="dialog-sheet"
            >
              <button type="button" data-testid="dialog-sheet-close" onClick={() => setOpen(false)}>
                Schließen
              </button>
            </div>
          )}
        </div>
      );
    }

    render(<DialogSheetHost />);
    const trigger = screen.getByTestId('dialog-trigger');
    trigger.focus();
    fireEvent.click(trigger);

    const dialogSheet = screen.getByTestId('dialog-sheet');
    expect(document.activeElement).toBe(dialogSheet);

    // Higher modal dialog above the dialog-role sheet must intercept Escape first.
    const topModal = document.createElement('div');
    topModal.setAttribute('role', 'dialog');
    topModal.setAttribute('aria-modal', 'true');
    document.body.appendChild(topModal);
    try {
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.getByTestId('dialog-sheet')).toBeInTheDocument();
    } finally {
      topModal.remove();
    }

    // Once the higher modal closes, Escape dismisses the dialog-role sheet and restores trigger focus.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('dialog-sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });
});
