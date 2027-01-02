import { useRef, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { InlineFeedbackBanner, type InlineFeedbackTone } from './InlineFeedbackBanner';

function BannerHarness({
  initialMessage = 'Gespeichert.',
  initialTone = 'success',
  variant = 'dialog',
  disableTarget = false,
  withDialog = false,
}: {
  initialMessage?: string | null;
  initialTone?: InlineFeedbackTone;
  variant?: 'dialog' | 'compact';
  disableTarget?: boolean;
  withDialog?: boolean;
}) {
  const [message, setMessage] = useState<string | null>(initialMessage);
  const [tone, setTone] = useState<InlineFeedbackTone>(initialTone);
  const targetRef = useRef<HTMLButtonElement>(null);

  const content = (
    <div>
      <button ref={targetRef} type="button" data-testid="focus-target" disabled={disableTarget}>
        Primäraktion
      </button>
      <button
        type="button"
        data-testid="other-control"
        onClick={() => {
          setTone('error');
          setMessage('Fehler aufgetreten.');
        }}
      >
        Fehler auslösen
      </button>
      <InlineFeedbackBanner
        variant={variant}
        tone={tone}
        message={message}
        testId="live-region"
        bannerTestId="visible-banner"
        dismissTestId="dismiss-btn"
        dismissLabel={tone === 'error' ? 'Fehlermeldung schließen' : 'Meldung schließen'}
        onDismiss={() => setMessage(null)}
        resolveDismissFocus={() => targetRef.current}
        className="px-4 py-2"
      />
    </div>
  );

  if (withDialog) {
    return (
      <AccessibleDialog open onClose={() => {}} title="Testdialog" showClose>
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

describe('InlineFeedbackBanner', () => {
  it('hält die Live-Region dauerhaft im DOM und wechselt zwischen polite (status) und assertive (alert)', () => {
    render(<BannerHarness initialMessage={null} initialTone="info" />);

    const region = screen.getByTestId('live-region');
    expect(region).toBeInTheDocument();
    expect(region).toHaveAttribute('data-empty', 'true');
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveAttribute('aria-atomic', 'true');
    expect(screen.queryByTestId('visible-banner')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('other-control'));

    expect(region).toHaveAttribute('data-empty', 'false');
    expect(region).toHaveAttribute('role', 'alert');
    expect(region).toHaveAttribute('aria-live', 'assertive');
    expect(screen.getByTestId('visible-banner')).toHaveTextContent('Fehler aufgetreten.');
  });

  it('übergibt den Tastaturfokus beim Schließen an resolveDismissFocus statt auf document.body', () => {
    render(<BannerHarness initialMessage="Erfolgreich gespeichert." initialTone="success" />);

    const dismissButton = screen.getByTestId('dismiss-btn');
    dismissButton.focus();
    expect(document.activeElement).toBe(dismissButton);

    fireEvent.click(dismissButton);

    expect(screen.queryByTestId('visible-banner')).not.toBeInTheDocument();
    expect(screen.getByTestId('live-region')).toHaveAttribute('data-empty', 'true');
    expect(document.activeElement).toBe(screen.getByTestId('focus-target'));
  });

  it('fällt auf den offenen Dialog zurück, wenn das bevorzugte Fokusziel deaktiviert ist', () => {
    render(<BannerHarness initialMessage="Hinweis" initialTone="info" disableTarget withDialog />);

    const dismissButton = screen.getByTestId('dismiss-btn');
    dismissButton.focus();
    fireEvent.click(dismissButton);

    const dialog = screen.getByRole('dialog', { name: 'Testdialog' });
    expect(document.activeElement).not.toBe(document.body);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('stiehlt keinen Fokus, wenn der Schließen-Button beim Klick nicht fokussiert war', () => {
    render(<BannerHarness initialMessage="Hinweis" initialTone="info" />);

    const otherControl = screen.getByTestId('other-control');
    otherControl.focus();
    expect(document.activeElement).toBe(otherControl);

    fireEvent.click(screen.getByTestId('dismiss-btn'));

    expect(screen.queryByTestId('visible-banner')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(otherControl);
  });

  it('unterstützt die compact-Variante mit sr-only-Leerzustand und Fokus-Übergabe', () => {
    const onDismiss = vi.fn();
    const { rerender } = render(
      <main id="main" tabIndex={-1}>
        <InlineFeedbackBanner
          variant="compact"
          tone="success"
          message={null}
          testId="compact-live"
          bannerTestId="compact-banner"
          dismissTestId="compact-dismiss"
          dismissLabel="Hinweis schließen"
          onDismiss={onDismiss}
        />
      </main>
    );

    const live = screen.getByTestId('compact-live');
    expect(live).toHaveAttribute('role', 'status');
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).toHaveAttribute('data-empty', 'true');
    expect(live).toHaveClass('sr-only');
    expect(screen.queryByTestId('compact-banner')).not.toBeInTheDocument();

    rerender(
      <main id="main" tabIndex={-1}>
        <InlineFeedbackBanner
          variant="compact"
          tone="success"
          message="Modell gespeichert."
          testId="compact-live"
          bannerTestId="compact-banner"
          dismissTestId="compact-dismiss"
          dismissLabel="Hinweis schließen"
          onDismiss={onDismiss}
        />
      </main>
    );

    expect(live).toHaveAttribute('data-empty', 'false');
    expect(live).not.toHaveClass('sr-only');
    expect(screen.getByTestId('compact-banner')).toHaveTextContent('Modell gespeichert.');
    expect(screen.getByRole('button', { name: 'Hinweis schließen' })).toBeInTheDocument();
  });
});
