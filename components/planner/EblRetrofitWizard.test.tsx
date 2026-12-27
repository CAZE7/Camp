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
    expect(state.templateStructurePending).toBe(true);
  });

  it('zeigt in Schritt 3 keine internen Regel-Codes und passt den Haupt-Button bei blockierender Warnung an', () => {
    render(<EblRetrofitWizard open onClose={vi.fn()} initialStep={3} />);

    // Standard: sicherer Zustand -> geprüfter Schaltplan
    const generateBtn = screen.getByTestId('ebl-wizard-generate');
    expect(generateBtn).toHaveTextContent('Geprüften Schaltplan erzeugen');

    // Schritt-3-Optionen und Checkliste enthalten weder TOPO-007 noch TOPO-008
    expect(screen.getByTestId('ebl-trennrelais-active')).not.toHaveTextContent('TOPO-007');
    expect(screen.getByTestId('ebl-trennrelais-active')).toHaveTextContent(
      'Aktiv belassen (Testmodus: Rückspeisung)'
    );

    // Aktives Trennrelais wählen -> blockierende Warnung -> Warn-CTA
    fireEvent.click(screen.getByTestId('ebl-trennrelais-active'));
    expect(screen.getByTestId('ebl-checklist-trennrelais')).toHaveAttribute('data-status', 'error');
    expect(screen.getByTestId('ebl-checklist-trennrelais')).not.toHaveTextContent('TOPO-007');
    expect(generateBtn).toHaveTextContent('Entwurf mit Warnung erzeugen');

    // Internen Shunt wählen -> kein TOPO-008 in Checkliste
    fireEvent.click(screen.getByTestId('ebl-shunt-internal'));
    expect(screen.getByTestId('ebl-checklist-shunt')).not.toHaveTextContent('TOPO-008');

    // Wieder deaktivieren -> Standard-CTA
    fireEvent.click(screen.getByTestId('ebl-trennrelais-disabled'));
    expect(generateBtn).toHaveTextContent('Geprüften Schaltplan erzeugen');
  });

  it('bietet einen kompakten mobilen Schrittkopf und eine einklappbare Vorschau- & Prüf-Leiste', () => {
    render(<EblRetrofitWizard open onClose={vi.fn()} initialStep={3} />);

    expect(screen.getByTestId('ebl-mobile-step-label')).toHaveTextContent(
      'Schritt 3 von 4 · Trennrelais & Shunt'
    );

    // Schrittwechsel über mobilen Schrittindikator
    fireEvent.click(screen.getByTestId('ebl-mobile-step-btn-2'));
    expect(screen.getByTestId('ebl-mobile-step-label')).toHaveTextContent(
      'Schritt 2 von 4 · LiFePO4 & Booster'
    );

    // Einklappbare mobile Vorschau- & Prüf-Statusleiste
    const toggle = screen.getByTestId('ebl-mobile-preview-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('Vorschau & Prüfung · 3/3 OK');
    expect(screen.queryByTestId('ebl-mobile-live-preview')).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('ebl-mobile-live-preview')).toBeInTheDocument();
  });

  it('setzt planView von circuits auf detail zurück, setzt viewMode auf electric und feuert planner-template-loaded', async () => {
    usePlannerStore.setState({
      viewMode: 'electric',
      planView: 'circuits',
    });

    const onTemplateLoaded = vi.fn();
    window.addEventListener('planner-template-loaded', onTemplateLoaded);
    const onClose = vi.fn();

    try {
      render(<EblRetrofitWizard open onClose={onClose} initialStep={4} />);
      fireEvent.click(screen.getByTestId('ebl-wizard-generate'));

      await waitFor(() => {
        expect(onClose).toHaveBeenCalledTimes(1);
      });
    } finally {
      window.removeEventListener('planner-template-loaded', onTemplateLoaded);
    }

    const state = usePlannerStore.getState();
    expect(state.viewMode).toBe('electric');
    expect(state.planView).toBe('detail');
    expect(onTemplateLoaded).toHaveBeenCalledTimes(1);
  });

  it('erhält waterNodes und waterEdges, wenn applyCustomPlan von water auf electric umschaltet', () => {
    const waterNodes = [
      { id: 'wt-1', type: 'waterTank', position: { x: 0, y: 0 }, data: { label: 'Frischwasser' } },
    ];
    const waterEdges = [{ id: 'we-1', source: 'wt-1', target: 'wt-1' }];
    usePlannerStore.setState({
      viewMode: 'water',
      planView: 'circuits',
      waterNodes,
      waterEdges,
    });

    const applied = usePlannerStore
      .getState()
      .applyCustomPlan(
        [{ id: 'bat-1', type: 'battery', position: { x: 100, y: 100 }, data: { label: 'Batterie' } }],
        { edges: [] }
      );

    expect(applied).toBe(true);
    const state = usePlannerStore.getState();
    expect(state.viewMode).toBe('electric');
    expect(state.planView).toBe('detail');
    expect(state.waterNodes).toEqual(waterNodes);
    expect(state.waterEdges).toEqual(waterEdges);
  });

  it('erhält planView single-line beim Erzeugen eines EBL-Plans aus der Einlinien-Ansicht', async () => {
    usePlannerStore.setState({ viewMode: 'electric', planView: 'single-line' });
    const onClose = vi.fn();
    render(<EblRetrofitWizard open onClose={onClose} initialStep={4} />);
    fireEvent.click(screen.getByTestId('ebl-wizard-generate'));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    const state = usePlannerStore.getState();
    expect(state.viewMode).toBe('electric');
    expect(state.planView).toBe('single-line');
  });
});
