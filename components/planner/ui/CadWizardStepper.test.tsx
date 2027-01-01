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
        navTestId="inline-stepper"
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
        navTestId="stacked-stepper"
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

    fireEvent.click(screen.getByTestId('stacked-mobile-step-1'));
    expect(onSelectStep).toHaveBeenCalledWith(1);
  });
});
