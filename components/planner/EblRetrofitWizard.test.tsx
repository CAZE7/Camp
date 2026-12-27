import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EblRetrofitWizard } from './EblRetrofitWizard';
import { usePlannerStore } from '../../store/usePlannerStore';

describe('EblRetrofitWizard', () => {
  beforeEach(() => {
    usePlannerStore.getState().clearPlan();
  });

  it('durchläuft alle 4 Schritte, aktualisiert die Live-Checkliste und erzeugt einen EBL-Schaltplan', async () => {
    const onClose = vi.fn();
    render(<EblRetrofitWizard open onClose={onClose} />);

    // Schritt 1: EBL-Modell wählen
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('EBL-Umrüstung planen')).toBeInTheDocument();
    expect(screen.getByTestId('ebl-live-preview')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('ebl-model-schaudt-ebl-119'));
    expect(screen.getByTestId('ebl-summary-pill')).toHaveTextContent('EBL 119');

    // Schritt 2: LiFePO4 & Booster
    fireEvent.click(screen.getByTestId('ebl-wizard-next'));
    fireEvent.click(screen.getByTestId('ebl-capacity-280'));
    fireEvent.click(screen.getByTestId('ebl-booster-50'));
    expect(screen.getByTestId('ebl-summary-pill')).toHaveTextContent('280 Ah');
    expect(screen.getByTestId('ebl-summary-pill')).toHaveTextContent('50 A Booster');

    // Schritt 3: Trennrelais & Shunt — Live-Warnung bei aktivem Trennrelais prüfen
    fireEvent.click(screen.getByTestId('ebl-wizard-next'));
    fireEvent.click(screen.getByTestId('ebl-trennrelais-active'));
    expect(screen.getByTestId('ebl-checklist-trennrelais')).toHaveAttribute('data-status', 'error');

    // Zurück auf deaktiviert (sicher)
    fireEvent.click(screen.getByTestId('ebl-trennrelais-disabled'));
    expect(screen.getByTestId('ebl-checklist-trennrelais')).toHaveAttribute('data-status', 'ok');

    // Schritt 4: Solar & 230 V
    fireEvent.click(screen.getByTestId('ebl-wizard-next'));
    fireEvent.click(screen.getByTestId('ebl-solar-300'));
    fireEvent.click(screen.getByTestId('ebl-inverter-1200'));

    // Schaltplan erzeugen
    fireEvent.click(screen.getByTestId('ebl-wizard-generate'));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    const state = usePlannerStore.getState();
    const eblNode = state.nodes.find((n) => n.type === 'electroblock');
    expect(eblNode).toBeDefined();
    expect(eblNode?.data?.eblModel).toBe('schaudt-ebl-119');
    expect(state.nodes.some((n) => n.type === 'dcdcCharger')).toBe(true);
    expect(state.nodes.some((n) => n.type === 'inverter')).toBe(true);
    expect(state.nodes.some((n) => n.type === 'transferSwitch')).toBe(true);
    expect(state.edges.length).toBeGreaterThanOrEqual(14);
  });

  it('schließt den Dialog bei Escape-Taste', () => {
    const onClose = vi.fn();
    render(<EblRetrofitWizard open onClose={onClose} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('erzeugt kanonische Werte booster-loop und internal bei Auswahl von Bypass und internem EBL-Shunt', async () => {
    const onClose = vi.fn();
    render(<EblRetrofitWizard open onClose={onClose} />);

    // Schritt 1 -> 2 -> 3
    fireEvent.click(screen.getByTestId('ebl-wizard-next'));
    fireEvent.click(screen.getByTestId('ebl-wizard-next'));

    // Bypass-Modus (booster-loop) und interner Shunt (internal) wählen
    fireEvent.click(screen.getByTestId('ebl-trennrelais-booster-loop'));
    expect(screen.getByTestId('ebl-checklist-trennrelais')).toHaveAttribute('data-status', 'ok');
    expect(screen.getByTestId('ebl-live-preview')).toHaveTextContent('TR Bypass');

    fireEvent.click(screen.getByTestId('ebl-shunt-internal'));
    expect(screen.getByTestId('ebl-checklist-shunt')).toHaveAttribute('data-status', 'warning');

    // Schritt 4 -> Schaltplan erzeugen
    fireEvent.click(screen.getByTestId('ebl-wizard-next'));
    fireEvent.click(screen.getByTestId('ebl-wizard-generate'));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    const state = usePlannerStore.getState();
    const eblNode = state.nodes.find((n) => n.type === 'electroblock');
    expect(eblNode).toBeDefined();
    expect(eblNode?.data?.trennrelaisMode).toBe('booster-loop');
    expect(eblNode?.data?.trennrelaisDisabled).toBe(true);
    expect(eblNode?.data?.shuntRouting).toBe('internal');
  });
});
