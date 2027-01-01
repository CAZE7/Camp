import { useRef, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AccessibleDialog } from './AccessibleDialog';
import { useUnmountFocusHandoff } from './useUnmountFocusHandoff';

interface HarnessProps {
  initialVisible?: boolean;
  disableTarget?: boolean;
  hideTarget?: boolean;
  detachTarget?: boolean;
  preventScroll?: boolean;
  focusOtherOnAction?: boolean;
  withDialog?: boolean;
  useMarkDirectly?: boolean;
}

function UnmountFocusHarness({
  initialVisible = true,
  disableTarget = false,
  hideTarget = false,
  detachTarget = false,
  preventScroll,
  focusOtherOnAction = false,
  withDialog = false,
  useMarkDirectly = false,
}: HarnessProps) {
  const [visible, setVisible] = useState(initialVisible);
  const targetRef = useRef<HTMLInputElement>(null);
  const otherRef = useRef<HTMLButtonElement>(null);

  const { triggerRef, markUnmountPending, wrapAction } = useUnmountFocusHandoff<HTMLButtonElement>({
    visible,
    preventScroll,
    resolveReturnFocus: () => {
      if (detachTarget) {
        return document.createElement('button');
      }
      return targetRef.current;
    },
  });

  const performHide = () => {
    setVisible(false);
    if (focusOtherOnAction) {
      document.getElementById('other-control')?.focus();
    }
  };

  const handleAction = useMarkDirectly
    ? () => {
        markUnmountPending();
        performHide();
      }
    : wrapAction(performHide);

  const content = (
    <div>
      <input
        ref={targetRef}
        id="return-target"
        aria-label="Ziel-Eingabe"
        disabled={disableTarget}
        hidden={hideTarget}
      />
      {visible && (
        <button ref={triggerRef} type="button" onClick={handleAction}>
          Bedingte Aktion
        </button>
      )}
      <button id="other-control" ref={otherRef} type="button" onClick={() => setVisible(false)}>
        Extern ausblenden
      </button>
    </div>
  );

  if (withDialog) {
    return (
      <AccessibleDialog open onClose={() => {}} title="Fokus-Testdialog" showClose>
        {content}
      </AccessibleDialog>
    );
  }

  return (
    <main id="main" tabIndex={-1}>
      {content}
    </main>
  );
}

function UnmountingChildHarness({ onDone }: { onDone: () => void }) {
  const targetRef = useRef<HTMLButtonElement>(null);
  const [mounted, setMounted] = useState(true);

  return (
    <main id="main" tabIndex={-1}>
      <button ref={targetRef} type="button">
        Bleibendes Ziel
      </button>
      {mounted && (
        <SelfUnmountingButton
          resolveReturnFocus={() => targetRef.current}
          onUnmount={() => {
            onDone();
            setMounted(false);
          }}
        />
      )}
    </main>
  );
}

function SelfUnmountingButton({
  resolveReturnFocus,
  onUnmount,
}: {
  resolveReturnFocus: () => HTMLElement | null;
  onUnmount: () => void;
}) {
  const { triggerRef, wrapAction } = useUnmountFocusHandoff<HTMLButtonElement>({
    visible: true,
    resolveReturnFocus,
  });

  return (
    <button ref={triggerRef} type="button" onClick={wrapAction(onUnmount)}>
      Sofort entfernen
    </button>
  );
}

describe('useUnmountFocusHandoff', () => {
  it('stellt den Fokus nach fokussierter Aktivierung mit preventScroll: true auf resolveReturnFocus wieder her', () => {
    render(<UnmountFocusHarness />);

    const target = screen.getByLabelText('Ziel-Eingabe');
    const focusSpy = vi.spyOn(target, 'focus');
    const actionButton = screen.getByRole('button', { name: 'Bedingte Aktion' });

    actionButton.focus();
    expect(document.activeElement).toBe(actionButton);

    fireEvent.click(actionButton);

    expect(screen.queryByRole('button', { name: 'Bedingte Aktion' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(target);
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('respektiert explizites preventScroll: false und direkte markUnmountPending-Nutzung', () => {
    render(<UnmountFocusHarness preventScroll={false} useMarkDirectly />);

    const target = screen.getByLabelText('Ziel-Eingabe');
    const focusSpy = vi.spyOn(target, 'focus');
    const actionButton = screen.getByRole('button', { name: 'Bedingte Aktion' });

    actionButton.focus();
    fireEvent.click(actionButton);

    expect(document.activeElement).toBe(target);
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: false });
  });

  it('fällt auf <main id="main"> zurück, wenn das bevorzugte Fokusziel deaktiviert, versteckt oder getrennt ist', () => {
    for (const props of [{ disableTarget: true }, { hideTarget: true }, { detachTarget: true }]) {
      const { unmount } = render(<UnmountFocusHarness {...props} />);
      const actionButton = screen.getByRole('button', { name: 'Bedingte Aktion' });

      actionButton.focus();
      fireEvent.click(actionButton);

      expect(document.activeElement).toBe(document.getElementById('main'));
      expect(document.activeElement).not.toBe(document.body);
      unmount();
    }
  });

  it('fällt innerhalb eines offenen Dialogs auf den Dialog zurück, wenn das Ziel deaktiviert ist', () => {
    render(<UnmountFocusHarness disableTarget withDialog />);

    const actionButton = screen.getByRole('button', { name: 'Bedingte Aktion' });
    actionButton.focus();
    fireEvent.click(actionButton);

    const dialog = screen.getByRole('dialog', { name: 'Fokus-Testdialog' });
    expect(document.activeElement).not.toBe(document.body);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('überspringt die Fokus-Wiederherstellung, wenn der Button beim Klick keinen Fokus besaß', () => {
    render(<UnmountFocusHarness />);

    const otherButton = screen.getByRole('button', { name: 'Extern ausblenden' });
    const actionButton = screen.getByRole('button', { name: 'Bedingte Aktion' });

    otherButton.focus();
    expect(document.activeElement).toBe(otherButton);

    fireEvent.click(actionButton);

    expect(screen.queryByRole('button', { name: 'Bedingte Aktion' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(otherButton);
  });

  it('stiehlt keinen Fokus bei externer Zustandsänderung, die das Steuerelement ausblendet', () => {
    render(<UnmountFocusHarness />);

    const otherButton = screen.getByRole('button', { name: 'Extern ausblenden' });
    otherButton.focus();
    fireEvent.click(otherButton);

    expect(screen.queryByRole('button', { name: 'Bedingte Aktion' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(otherButton);
  });

  it('überschreibt keinen bereits gültigen Fokus, den die Aktion selbst gesetzt hat', () => {
    render(<UnmountFocusHarness focusOtherOnAction />);

    const actionButton = screen.getByRole('button', { name: 'Bedingte Aktion' });
    const otherButton = screen.getByRole('button', { name: 'Extern ausblenden' });

    actionButton.focus();
    fireEvent.click(actionButton);

    expect(document.activeElement).toBe(otherButton);
  });

  it('stellt den Fokus auch bei vollständigem React-Unmount der Kind-Komponente wieder her', () => {
    const onDone = vi.fn();
    render(<UnmountingChildHarness onDone={onDone} />);

    const trigger = screen.getByRole('button', { name: 'Sofort entfernen' });
    trigger.focus();
    fireEvent.click(trigger);

    expect(onDone).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Sofort entfernen' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Bleibendes Ziel' }));
  });
});
