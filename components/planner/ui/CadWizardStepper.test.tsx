import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CadWizardStepper } from './CadWizardStepper';

const STEPS = [
  { step: 1 as const, title: '1. Fahrzeug & Spannung', shortTitle: 'Fahrzeug', mobileLabel: 'Fahrzeug' },
  { step: 2 as const, title: '2. Quellen & Geräte', shortTitle: 'Geräte', mobileLabel: 'Geräte' },
  { step: 3 as const, title: '3. Vorschau & Leitungen', shortTitle: 'Vorschau', mobileLabel: 'Vorschau' },
];

describe('CadWizardStepper', () => {
  it('rendert quadratische 4-px-Indizes ohne rounded-full in der Inline-Variante', () => {
    const onSelectStep = vi.fn();
    render(
      <CadWizardStepper
        steps={STEPS}
        activeStep={2}
        onSelectStep={onSelectStep}
        ariaLabel="Fortschritt"
        testId="inline-stepper"
        stepButtonTestIdPrefix="inline-step"
      />
    );

    const nav = screen.getByTestId('inline-stepper');
    expect(nav.innerHTML).not.toContain('rounded-full');
    expect(screen.getByTestId('inline-step-2')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByTestId('inline-step-1')).toHaveTextContent('(abgeschlossen)');

    fireEvent.click(screen.getByTestId('inline-step-3'));
    expect(onSelectStep).toHaveBeenCalledWith(3);
  });

  it('rendert den mobilen Kopf samt flachem Fortschrittsbalken in der stacked-mobile-Variante', () => {
    const onSelectStep = vi.fn();
    render(
      <CadWizardStepper
        steps={STEPS}
        activeStep={2}
        onSelectStep={onSelectStep}
        ariaLabel="Schritte"
        variant="stacked-mobile"
        testId="stacked-stepper"
        mobileTestId="stacked-mobile"
        mobileLabelTestId="stacked-mobile-label"
        stepButtonTestIdPrefix="stacked-step"
        mobileStepButtonTestIdPrefix="stacked-mobile-step"
      />
    );

    const nav = screen.getByTestId('stacked-stepper');
    expect(nav.innerHTML).not.toContain('rounded-full');
    expect(screen.getByTestId('stacked-mobile-label')).toHaveTextContent('Schritt 2 von 3 · Geräte');
    expect(screen.getByTestId('stacked-mobile-step-2')).toHaveAttribute('aria-current', 'step');

    const desktopStep1 = screen.getByTestId('stacked-step-1');
    const desktopStep2 = screen.getByTestId('stacked-step-2');
    const desktopStep3 = screen.getByTestId('stacked-step-3');
    expect(desktopStep1).toHaveTextContent('(abgeschlossen)');
    expect(desktopStep2).not.toHaveTextContent('(abgeschlossen)');
    expect(desktopStep3).not.toHaveTextContent('(abgeschlossen)');
    expect(desktopStep2).toHaveAttribute('aria-current', 'step');
    expect(desktopStep1.querySelector('span')).toHaveAttribute('aria-hidden', 'true');
    expect(desktopStep2.querySelector('span')).toHaveAttribute('aria-hidden', 'true');
    expect(desktopStep3.querySelector('span')).toHaveAttribute('aria-hidden', 'true');

    expect(screen.getByTestId('stacked-mobile-step-1')).toHaveAttribute(
      'aria-label',
      'Schritt 1: Fahrzeug (abgeschlossen)'
    );
    expect(screen.getByTestId('stacked-mobile-step-2')).toHaveAttribute('aria-label', 'Schritt 2: Geräte');
    expect(screen.getByTestId('stacked-mobile-step-3')).toHaveAttribute('aria-label', 'Schritt 3: Vorschau');

    fireEvent.click(screen.getByTestId('stacked-mobile-step-1'));
    expect(onSelectStep).toHaveBeenCalledWith(1);
  });

  it('kennzeichnet beim Start auf Schritt 1 in der stacked-mobile-Variante keinen Schritt als abgeschlossen', () => {
    render(
      <CadWizardStepper
        steps={STEPS}
        activeStep={1}
        onSelectStep={vi.fn()}
        ariaLabel="Schritte"
        variant="stacked-mobile"
        stepButtonTestIdPrefix="stacked-initial-step"
        mobileStepButtonTestIdPrefix="stacked-initial-mobile-step"
      />
    );

    for (const step of [1, 2, 3] as const) {
      const desktopBtn = screen.getByTestId(`stacked-initial-step-${step}`);
      expect(desktopBtn).not.toHaveTextContent('(abgeschlossen)');
      expect(desktopBtn.querySelector('span')).toHaveAttribute('aria-hidden', 'true');

      const mobileBtn = screen.getByTestId(`stacked-initial-mobile-step-${step}`);
      expect(mobileBtn.getAttribute('aria-label')).not.toContain('(abgeschlossen)');
    }
  });
});
