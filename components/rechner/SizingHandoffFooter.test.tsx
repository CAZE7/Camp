import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SizingHandoffFooter } from './SizingHandoffFooter';

describe('SizingHandoffFooter', () => {
  const originalClipboard = navigator.clipboard;

  beforeEach(() => {
    window.history.replaceState(null, '', '/rechner/ladebooster/');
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
});
