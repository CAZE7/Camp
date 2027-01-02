import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAppStore } from '@/lib/store';
import { SizingHandoffFooter } from './SizingHandoffFooter';

describe('SizingHandoffFooter', () => {
  const originalClipboard = navigator.clipboard;

  beforeEach(() => {
    window.history.replaceState(null, '', '/rechner/ladebooster/');
    useAppStore.setState({ pendingHandoffArrival: false });
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: originalClipboard,
    });
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

  it('kopiert den Direktlink, schaltet die Beschriftung auf „Link kopiert“ um und meldet per Live-Region', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(
      <SizingHandoffFooter
        summary="Übergibt 90-A-Klasse an den Schaltplan."
        shareQuery="?batteryAh=330&chemistry=lifepo4&driveHours=5&alternatorA=180"
        onTransfer={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Link kopieren' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Link kopiert' })).toBeInTheDocument();
    });
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/rechner/ladebooster/?batteryAh=330&chemistry=lifepo4&driveHours=5&alternatorA=180`
    );
    const liveMessage = screen.getByText('Link in die Zwischenablage kopiert.');
    expect(liveMessage).toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('zeigt bei abgelehntem Clipboard-Zugriff eine deutsche Fehlermeldung und ein markierbares URL-Fallback-Feld', async () => {
    const writeText = vi
      .fn<(text: string) => Promise<void>>()
      .mockRejectedValue(new Error('Permission denied'));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(
      <SizingHandoffFooter
        summary="Übergibt 90-A-Klasse an den Schaltplan."
        shareQuery="?batteryAh=330&driveHours=5&alternatorA=180"
        onTransfer={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Link kopieren' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Zwischenablage nicht verfügbar — Link manuell kopieren:');

    const fallbackInput = screen.getByRole('textbox', { name: 'Konfigurations-Link' });
    expect(fallbackInput).toHaveAttribute('readonly');
    expect(fallbackInput).toHaveValue(
      `${window.location.origin}/rechner/ladebooster/?batteryAh=330&driveHours=5&alternatorA=180`
    );
    expect(screen.getByRole('button', { name: 'Link kopieren' })).toBeInTheDocument();
  });

  it('zeigt das URL-Fallback auch ohne Clipboard-API', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });

    render(
      <SizingHandoffFooter
        summary="Übergibt 90-A-Klasse an den Schaltplan."
        shareQuery="?batteryAh=100"
        onTransfer={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Link kopieren' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Zwischenablage nicht verfügbar — Link manuell kopieren:'
    );
    expect(screen.getByRole('textbox', { name: 'Konfigurations-Link' })).toHaveValue(
      `${window.location.origin}/rechner/ladebooster/?batteryAh=100`
    );
  });

  it('sperrt die Übergabe in den Schaltplan wenn transferDisabled gesetzt ist', () => {
    const onTransfer = vi.fn();
    render(
      <SizingHandoffFooter
        summary="Übergibt 90-A-Klasse an den Schaltplan."
        shareQuery="?batteryAh=330"
        transferDisabled
        onTransfer={onTransfer}
      />
    );

    const button = screen.getByRole('button', { name: 'In den Schaltplan übernehmen' });
    expect(button).toBeDisabled();
    expect(screen.queryByRole('link', { name: 'In den Schaltplan übernehmen' })).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(onTransfer).not.toHaveBeenCalled();
  });

  it('sperrt secondaryAction standardmäßig ebenfalls wenn transferDisabled gesetzt ist und ruft onTransfer nicht auf', () => {
    const onTransfer = vi.fn();
    const secondaryOnTransfer = vi.fn();
    render(
      <SizingHandoffFooter
        summary="Übergibt 400 Wp an den Schaltplan oder Dach-Planer."
        shareQuery="?energyWh=1000"
        transferDisabled
        onTransfer={onTransfer}
        secondaryAction={{
          label: 'Auf dem Dach planen',
          href: '/tools/dach/',
          onTransfer: secondaryOnTransfer,
        }}
      />
    );

    const secondaryButton = screen.getByRole('button', { name: 'Auf dem Dach planen' });
    expect(secondaryButton).toBeDisabled();
    expect(screen.queryByRole('link', { name: 'Auf dem Dach planen' })).not.toBeInTheDocument();
    expect(secondaryButton).toHaveClass(
      'whitespace-normal',
      'h-auto',
      'min-h-11',
      'max-w-full',
      'py-2',
      'text-left'
    );
    const icon = secondaryButton.querySelector('svg');
    expect(icon).not.toBeNull();
    expect(icon).toHaveClass('shrink-0');

    fireEvent.click(secondaryButton);
    expect(onTransfer).not.toHaveBeenCalled();
    expect(secondaryOnTransfer).not.toHaveBeenCalled();
  });

  it('lässt secondaryAction bei transferDisabled aktiv wenn disableWhenTransferDisabled auf false steht', () => {
    const onTransfer = vi.fn();
    const secondaryOnTransfer = vi.fn();
    render(
      <SizingHandoffFooter
        summary="Übergibt 90-A-Klasse an den Schaltplan."
        shareQuery="?batteryAh=330"
        transferDisabled
        onTransfer={onTransfer}
        secondaryAction={{
          label: 'Zum Ladebooster-Vergleich',
          href: '/camper-elektrik/ladebooster/#vergleich',
          onTransfer: secondaryOnTransfer,
          disableWhenTransferDisabled: false,
        }}
      />
    );

    expect(screen.getByRole('button', { name: 'In den Schaltplan übernehmen' })).toBeDisabled();
    const secondaryLink = screen.getByRole('link', { name: 'Zum Ladebooster-Vergleich' });
    expect(secondaryLink).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/camper-elektrik\/ladebooster\/?#vergleich$/)
    );
    fireEvent.click(secondaryLink);
    expect(secondaryOnTransfer).toHaveBeenCalledTimes(1);
    expect(onTransfer).not.toHaveBeenCalled();
  });

  it('erlaubt Zeilenumbruch bei 320 px ohne feste h-11-Höhe und schützt Icons mit shrink-0', () => {
    render(
      <SizingHandoffFooter
        primaryLabel="Für Schaltplan-Kabel vormerken"
        summary="Übergibt 6,0 mm² auf ein wählbares DC-Kabel im Schaltplan."
        shareQuery="?currentA=10&lengthM=5"
        secondaryAction={{ label: 'Auf dem Dach planen', href: '/tools/dach/' }}
        onTransfer={vi.fn()}
      />
    );

    const primaryLink = screen.getByRole('link', { name: 'Für Schaltplan-Kabel vormerken' });
    const secondaryLink = screen.getByRole('link', { name: 'Auf dem Dach planen' });
    const copyButton = screen.getByRole('button', { name: 'Link kopieren' });

    for (const control of [primaryLink, secondaryLink, copyButton]) {
      expect(control).toHaveClass(
        'whitespace-normal',
        'h-auto',
        'min-h-11',
        'max-w-full',
        'py-2',
        'text-left'
      );
      expect(control).not.toHaveClass('whitespace-nowrap');
      expect(control).not.toHaveClass('h-11');
      const icon = control.querySelector('svg');
      expect(icon).not.toBeNull();
      expect(icon).toHaveClass('shrink-0');
    }
  });

  it('markiert beim Klick auf den primären Schaltplan-Link eine frische Übergabe-Ankunft', () => {
    const onTransfer = vi.fn();
    render(
      <SizingHandoffFooter summary="Übergibt 200 Ah LiFePO4 an den Schaltplan." onTransfer={onTransfer} />
    );

    expect(useAppStore.getState().pendingHandoffArrival).toBe(false);
    fireEvent.click(screen.getByRole('link', { name: 'In den Schaltplan übernehmen' }));
    expect(onTransfer).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().pendingHandoffArrival).toBe(true);
  });
});
