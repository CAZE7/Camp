import { useRef, useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { PlannerMessageSlot, type PlannerMessage } from './PlannerMessageSlot';

function MessageSlotHarness({
  initialMessage,
  withCustomTarget = true,
  openDialogOnAction = false,
}: {
  initialMessage: PlannerMessage | null;
  withCustomTarget?: boolean;
  openDialogOnAction?: boolean;
}) {
  const [message, setMessage] = useState<PlannerMessage | null>(initialMessage);
  const [dialogOpen, setDialogOpen] = useState(false);
  const targetRef = useRef<HTMLButtonElement>(null);

  const effectiveMessage = message
    ? {
        ...message,
        ...(openDialogOnAction
          ? {
              onAction: () => {
                message.onAction?.();
                setDialogOpen(true);
              },
            }
          : {}),
      }
    : null;

  return (
    <main id="main" tabIndex={-1}>
      {withCustomTarget && (
        <button ref={targetRef} type="button" data-testid="canvas-fallback-target">
          Arbeitsfläche
        </button>
      )}
      <button type="button" data-testid="external-control">
        Andere Aktion
      </button>
      <PlannerMessageSlot
        message={effectiveMessage}
        onDismiss={() => setMessage(null)}
        hidden={dialogOpen}
        resolveReturnFocus={withCustomTarget ? () => targetRef.current : undefined}
      />
      <AccessibleDialog open={dialogOpen} onClose={() => setDialogOpen(false)} title="Folgedialog">
        <button type="button" data-testid="dialog-primary-action">
          Dialog-Aktion
        </button>
      </AccessibleDialog>
    </main>
  );
}

describe('PlannerMessageSlot', () => {
  it('übergibt den Fokus beim Schließen per Schließen-Button an resolveReturnFocus statt document.body', () => {
    render(
      <MessageSlotHarness
        initialMessage={{ type: 'info', message: 'Beispielplan geladen.', persistent: true }}
      />
    );

    const closeButton = screen.getByRole('button', { name: 'Meldung schließen' });
    closeButton.focus();
    expect(document.activeElement).toBe(closeButton);

    fireEvent.click(closeButton);

    expect(screen.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'true');
    expect(screen.queryByTestId('action-feedback')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('canvas-fallback-target'));
  });

  it('fällt ohne resolveReturnFocus beim Schließen auf main#main zurück', () => {
    render(
      <MessageSlotHarness
        initialMessage={{ type: 'success', message: '1 Bauteil kopiert.' }}
        withCustomTarget={false}
      />
    );

    const closeButton = screen.getByRole('button', { name: 'Meldung schließen' });
    closeButton.focus();
    fireEvent.click(closeButton);

    expect(screen.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'true');
    expect(document.activeElement).toBe(document.querySelector('main#main'));
  });

  it('übergibt den Fokus auch beim Auslösen des Aktions-Buttons (action + dismiss)', () => {
    const onAction = vi.fn();
    render(
      <MessageSlotHarness
        initialMessage={{
          type: 'warning',
          message: 'Auto-Verbinden abgeschlossen.',
          actionLabel: 'Rückgängig',
          onAction,
        }}
      />
    );

    const actionButton = screen.getByTestId('feedback-action');
    actionButton.focus();
    expect(document.activeElement).toBe(actionButton);

    fireEvent.click(actionButton);

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'true');
    expect(document.activeElement).toBe(screen.getByTestId('canvas-fallback-target'));
  });

  it('stiehlt keinen Fokus, wenn die Meldung bei Fokus außerhalb des Banners geschlossen wird', () => {
    render(<MessageSlotHarness initialMessage={{ type: 'info', message: 'Hinweis.' }} />);

    const externalControl = screen.getByTestId('external-control');
    externalControl.focus();
    expect(document.activeElement).toBe(externalControl);

    fireEvent.click(screen.getByRole('button', { name: 'Meldung schließen' }));

    expect(screen.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'true');
    expect(document.activeElement).toBe(externalControl);
  });

  it('stiehlt keinen Fokus, wenn der Aktions-Button einen AccessibleDialog öffnet', async () => {
    const onAction = vi.fn();
    render(
      <MessageSlotHarness
        initialMessage={{
          type: 'info',
          message: 'Prüfung verfügbar.',
          actionLabel: 'Dialog öffnen',
          onAction,
        }}
        openDialogOnAction
      />
    );

    const actionButton = screen.getByTestId('feedback-action');
    actionButton.focus();
    fireEvent.click(actionButton);

    expect(onAction).toHaveBeenCalledTimes(1);
    const dialog = screen.getByRole('dialog', { name: 'Folgedialog' });
    await waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true);
    });
    expect(document.activeElement).not.toBe(screen.getByTestId('canvas-fallback-target'));
  });
});
