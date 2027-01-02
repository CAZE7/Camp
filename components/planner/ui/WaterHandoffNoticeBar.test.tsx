import { useRef, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WaterHandoffNoticeBar, type WaterHandoffNoticeVariant } from './WaterHandoffNoticeBar';

const SAMPLE_HANDOFF = {
  battery: {
    recommendedNominalAh: 200,
    chemistry: 'LiFePO4' as const,
    systemVoltageV: 12,
    chargeCurrentA: 40,
    dailyEnergyWh: 1200,
    autonomyDays: 2,
    updatedAt: 1000,
  },
};

function WaterHandoffHarness({
  variant,
  unmountOnAction = true,
  withCustomTarget = true,
  onSwitchToElectricSpy,
  onDismissSpy,
  onMinimizeSpy,
}: {
  variant: WaterHandoffNoticeVariant;
  unmountOnAction?: boolean;
  withCustomTarget?: boolean;
  onSwitchToElectricSpy?: () => void;
  onDismissSpy?: () => void;
  onMinimizeSpy?: () => void;
}) {
  const [mounted, setMounted] = useState(true);
  const [pendingCount, setPendingCount] = useState(1);
  const targetRef = useRef<HTMLButtonElement>(null);

  const hide = () => {
    if (unmountOnAction) {
      setMounted(false);
    } else {
      setPendingCount(0);
    }
  };

  return (
    <main id="main" tabIndex={-1}>
      {withCustomTarget && (
        <button ref={targetRef} type="button" data-testid="handoff-return-target">
          Rückkehrziel
        </button>
      )}
      <button type="button" data-testid="external-control">
        Externe Kontrolle
      </button>
      {mounted && (
        <WaterHandoffNoticeBar
          variant={variant}
          handoff={SAMPLE_HANDOFF}
          calculatedSolarWatts={0}
          pendingCount={pendingCount}
          onSwitchToElectric={() => {
            onSwitchToElectricSpy?.();
            hide();
          }}
          onDismiss={() => {
            onDismissSpy?.();
            hide();
          }}
          onMinimize={
            variant === 'docked-mobile'
              ? () => {
                  onMinimizeSpy?.();
                  hide();
                }
              : undefined
          }
          resolveReturnFocus={withCustomTarget ? () => targetRef.current : undefined}
        />
      )}
    </main>
  );
}

describe('WaterHandoffNoticeBar', () => {
  it.each([
    ['docked-desktop', 'water-handoff-dismiss'],
    ['docked-desktop', 'water-handoff-close'],
    ['docked-desktop', 'water-handoff-switch-electric'],
    ['docked-mobile', 'water-handoff-dismiss'],
    ['docked-mobile', 'water-handoff-close'],
    ['docked-mobile', 'water-handoff-minimize'],
    ['docked-mobile', 'water-handoff-switch-electric'],
  ] as const)(
    'stellt Fokus nach Unmount über %s (%s) sauber wieder her statt auf document.body',
    (variant, buttonTestId) => {
      const onSwitch = vi.fn();
      const onDismiss = vi.fn();
      const onMinimize = vi.fn();

      render(
        <WaterHandoffHarness
          variant={variant}
          onSwitchToElectricSpy={onSwitch}
          onDismissSpy={onDismiss}
          onMinimizeSpy={onMinimize}
        />
      );

      const button = screen.getByTestId(buttonTestId);
      button.focus();
      expect(document.activeElement).toBe(button);

      fireEvent.click(button);

      expect(screen.queryByTestId('water-handoff-notice-bar')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByTestId('handoff-return-target'));
    }
  );

  it('stellt Fokus auch bei Sichtbarkeitswechsel (pendingCount -> 0 ohne Unmount) auf main#main wieder her', () => {
    render(<WaterHandoffHarness variant="docked-desktop" unmountOnAction={false} withCustomTarget={false} />);

    const dismissButton = screen.getByTestId('water-handoff-dismiss');
    dismissButton.focus();
    fireEvent.click(dismissButton);

    expect(screen.queryByTestId('water-handoff-notice-bar')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(document.querySelector('main#main'));
  });

  it('stiehlt keinen Fokus, wenn Fokus beim Verwerfen außerhalb der Leiste liegt', () => {
    render(<WaterHandoffHarness variant="docked-desktop" />);

    const externalControl = screen.getByTestId('external-control');
    externalControl.focus();
    expect(document.activeElement).toBe(externalControl);

    fireEvent.click(screen.getByTestId('water-handoff-dismiss'));

    expect(screen.queryByTestId('water-handoff-notice-bar')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(externalControl);
  });
});
