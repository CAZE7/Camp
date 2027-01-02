import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EblRetrofitWizard } from './EblRetrofitWizard';
import { usePlannerStore } from '../../store/usePlannerStore';
import { ConfirmDialogHost } from '../ui/ConfirmDialog';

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

  it('nutzt Roving-tabIndex und Pfeil-/Home-/End-Tasten in allen 7 EBL-Radiogroups', () => {
    render(<EblRetrofitWizard open onClose={vi.fn()} />);

    const assertSingleTabStop = (group: HTMLElement) => {
      const radios = Array.from(group.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
      expect(radios.length).toBeGreaterThanOrEqual(2);
      expect(radios.filter((r) => r.getAttribute('tabindex') === '0')).toHaveLength(1);
      expect(radios.filter((r) => r.getAttribute('tabindex') === '-1')).toHaveLength(radios.length - 1);
      return radios;
    };

    // Schritt 1: EBL-Modell
    const modelGroup = screen.getByRole('radiogroup', { name: 'EBL-Modell' });
    const modelRadios = assertSingleTabStop(modelGroup);
    modelRadios[0]!.focus();
    fireEvent.keyDown(modelRadios[0]!, { key: 'ArrowRight' });
    expect(modelRadios[1]).toHaveFocus();
    expect(modelRadios[1]).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(modelRadios[1]!, { key: 'End' });
    expect(modelRadios[modelRadios.length - 1]).toHaveFocus();
    expect(modelRadios[modelRadios.length - 1]).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(modelRadios[modelRadios.length - 1]!, { key: 'Home' });
    expect(modelRadios[0]).toHaveFocus();
    expect(modelRadios[0]).toHaveAttribute('aria-checked', 'true');

    // Schritt 2: Kapazität & Ladebooster
    fireEvent.click(screen.getByTestId('ebl-wizard-next'));
    const capRadios = assertSingleTabStop(screen.getByRole('radiogroup', { name: 'LiFePO4 Kapazität' }));
    const activeCap = capRadios.find((r) => r.getAttribute('aria-checked') === 'true')!;
    activeCap.focus();
    fireEvent.keyDown(activeCap, { key: 'ArrowRight' });
    expect(screen.getByTestId('ebl-capacity-280')).toHaveFocus();
    expect(screen.getByTestId('ebl-capacity-280')).toHaveAttribute('aria-checked', 'true');

    const boosterRadios = assertSingleTabStop(screen.getByRole('radiogroup', { name: 'Ladebooster' }));
    const activeBooster = boosterRadios.find((r) => r.getAttribute('aria-checked') === 'true')!;
    activeBooster.focus();
    fireEvent.keyDown(activeBooster, { key: 'ArrowDown' });
    expect(screen.getByTestId('ebl-booster-50')).toHaveFocus();
    expect(screen.getByTestId('ebl-booster-50')).toHaveAttribute('aria-checked', 'true');

    // Schritt 3: Trennrelais & Shunt
    fireEvent.click(screen.getByTestId('ebl-wizard-next'));
    assertSingleTabStop(screen.getByRole('radiogroup', { name: 'Trennrelais-Modus' }));
    assertSingleTabStop(screen.getByRole('radiogroup', { name: 'Shunt-Führung' }));

    // Schritt 4: Solar & Wechselrichter
    fireEvent.click(screen.getByTestId('ebl-wizard-next'));
    const solarRadios = assertSingleTabStop(screen.getByRole('radiogroup', { name: 'Solarleistung' }));
    const activeSolar = solarRadios.find((r) => r.getAttribute('aria-checked') === 'true')!;
    activeSolar.focus();
    fireEvent.keyDown(activeSolar, { key: 'ArrowLeft' });
    expect(screen.getByTestId('ebl-solar-0')).toHaveFocus();
    expect(screen.getByTestId('ebl-solar-0')).toHaveAttribute('aria-checked', 'true');

    const invRadios = assertSingleTabStop(screen.getByRole('radiogroup', { name: 'Wechselrichter' }));
    invRadios[0]!.focus();
    fireEvent.keyDown(invRadios[0]!, { key: 'ArrowUp' });
    expect(invRadios[invRadios.length - 1]).toHaveFocus();
    expect(invRadios[invRadios.length - 1]).toHaveAttribute('aria-checked', 'true');
  });

  it('kündigt blockierende Trennrelais-Warnungen per role="alert" und Shunt-Änderungen per role="status" ohne Fokusverlust an', () => {
    render(<EblRetrofitWizard open onClose={vi.fn()} initialStep={3} />);

    const alertRegion = screen.getByTestId('ebl-blocking-alert');
    const statusRegion = screen.getByTestId('ebl-checklist-status');
    expect(alertRegion).toHaveAttribute('role', 'alert');
    expect(alertRegion).toHaveAttribute('aria-live', 'assertive');
    expect(alertRegion).toHaveTextContent('');
    expect(statusRegion).toHaveAttribute('role', 'status');
    expect(statusRegion).toHaveAttribute('aria-live', 'polite');
    expect(statusRegion).toHaveTextContent('');

    // Trennrelais per Tastatur auf aktiv stellen -> assertive Live-Warnung, Fokus bleibt auf Radio
    const disabledRadio = screen.getByTestId('ebl-trennrelais-disabled');
    const activeRadio = screen.getByTestId('ebl-trennrelais-active');
    disabledRadio.focus();
    fireEvent.keyDown(disabledRadio, { key: 'End' });
    expect(activeRadio).toHaveFocus();
    expect(activeRadio).toHaveAttribute('aria-checked', 'true');
    expect(alertRegion).toHaveTextContent(/Trennrelais-Schleife/i);

    // Zurück auf deaktiviert -> alert geleert, polite status aktualisiert, Fokus bleibt auf Radio
    fireEvent.keyDown(activeRadio, { key: 'Home' });
    expect(disabledRadio).toHaveFocus();
    expect(alertRegion).toHaveTextContent('');
    expect(statusRegion).toHaveTextContent(/Trennrelais deaktiviert/i);

    // Nicht-blockierende Änderung (Shunt intern) -> polite status aktualisiert, Fokus bleibt auf Radio
    const externalShunt = screen.getByTestId('ebl-shunt-external');
    const internalShunt = screen.getByTestId('ebl-shunt-internal');
    externalShunt.focus();
    fireEvent.keyDown(externalShunt, { key: 'ArrowRight' });
    expect(internalShunt).toHaveFocus();
    expect(internalShunt).toHaveAttribute('aria-checked', 'true');
    expect(statusRegion).toHaveTextContent(/Interner EBL-Shunt/i);
  });

  it('rendert Schritt-2-Sublabels für Kapazität und Ladebooster ohne opacity-80 für vollen Token-Kontrast', () => {
    render(<EblRetrofitWizard open onClose={vi.fn()} initialStep={2} />);

    const dialog = screen.getByRole('dialog');
    const capacityOptions = Array.from(
      dialog.querySelectorAll<HTMLElement>('[data-testid^="ebl-capacity-"]')
    );
    const boosterOptions = Array.from(dialog.querySelectorAll<HTMLElement>('[data-testid^="ebl-booster-"]'));

    expect(capacityOptions.length).toBeGreaterThan(0);
    expect(boosterOptions.length).toBeGreaterThan(0);

    for (const option of [...capacityOptions, ...boosterOptions]) {
      const spans = Array.from(option.querySelectorAll('span'));
      expect(spans).toHaveLength(2);
      const sublabel = spans[1]!;
      expect(sublabel).toHaveClass('text-xs');
      expect(sublabel).not.toHaveClass('opacity-80');
    }
  });

  it('zeigt bei fixierten Leitungen eine sichtbare Inline-Fehlermeldung im geöffneten EBL-Assistenten und leert sie bei Schritt- oder Optionswechsel', async () => {
    usePlannerStore.setState({
      nodes: [
        { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
        { id: 'c1', type: 'consumer', position: { x: 200, y: 0 }, data: { label: 'Licht', watts: 20 } },
      ] as never,
      edges: [
        {
          id: 'e-locked',
          source: 'b1',
          target: 'c1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { intent: 'locked', length: 1, crossSection: 2.5 },
        },
      ] as never,
    });

    const onClose = vi.fn();
    render(
      <>
        <EblRetrofitWizard open onClose={onClose} initialStep={4} />
        <ConfirmDialogHost />
      </>
    );

    const errorBanner = screen.getByTestId('ebl-action-error');
    expect(errorBanner).toHaveAttribute('role', 'alert');
    expect(errorBanner).toHaveAttribute('aria-live', 'assertive');
    expect(errorBanner).toHaveAttribute('data-empty', 'true');

    fireEvent.click(screen.getByTestId('ebl-wizard-generate'));
    fireEvent.click(await screen.findByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      expect(errorBanner).toHaveAttribute('data-empty', 'false');
    });
    expect(errorBanner).toHaveTextContent(/Der EBL-Plan wurde nicht erzeugt.*fest verdrahtete Leitungen/);
    expect(onClose).not.toHaveBeenCalled();

    // Optionswechsel in Schritt 4 leert den Fehler
    fireEvent.click(screen.getByTestId('ebl-solar-300'));
    expect(errorBanner).toHaveAttribute('data-empty', 'true');

    // Erneut auslösen, dann Schrittwechsel leert den Fehler
    fireEvent.click(screen.getByTestId('ebl-wizard-generate'));
    fireEvent.click(await screen.findByRole('button', { name: 'Fortfahren' }));
    await waitFor(() => {
      expect(errorBanner).toHaveAttribute('data-empty', 'false');
    });
    fireEvent.click(screen.getByTestId('ebl-wizard-back'));
    expect(errorBanner).toHaveAttribute('data-empty', 'true');
  });

  it('übergibt den Tastaturfokus beim Schließen der Inline-Fehlermeldung an die Schritt-Überschrift im Dialog', async () => {
    usePlannerStore.setState({
      nodes: [
        { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
        { id: 'c1', type: 'consumer', position: { x: 200, y: 0 }, data: { label: 'Licht', watts: 20 } },
      ] as never,
      edges: [
        {
          id: 'e-locked',
          source: 'b1',
          target: 'c1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { intent: 'locked', length: 1, crossSection: 2.5 },
        },
      ] as never,
    });

    render(
      <>
        <EblRetrofitWizard open onClose={vi.fn()} initialStep={4} />
        <ConfirmDialogHost />
      </>
    );

    const errorBanner = screen.getByTestId('ebl-action-error');
    fireEvent.click(screen.getByTestId('ebl-wizard-generate'));
    fireEvent.click(await screen.findByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      expect(errorBanner).toHaveAttribute('data-empty', 'false');
    });

    const dismissButton = screen.getByRole('button', { name: 'Fehlermeldung schließen' });
    dismissButton.focus();
    expect(document.activeElement).toBe(dismissButton);

    fireEvent.click(dismissButton);

    expect(errorBanner).toHaveAttribute('data-empty', 'true');
    const dialog = screen.getByRole('dialog', { name: 'EBL-Umrüstung planen' });
    expect(document.activeElement).not.toBe(document.body);
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.tagName).toBe('H2');
  });

  it('rendert die Live-Topologie-Vorschau einrahmig, mit viewBox <= 304 px und >= 12 px SVG-Labels', () => {
    render(<EblRetrofitWizard open onClose={vi.fn()} initialStep={4} />);

    // Mobile-Vorschau ebenfalls öffnen, um beide Instanzen zu prüfen
    fireEvent.click(screen.getByTestId('ebl-mobile-preview-toggle'));

    for (const testId of ['ebl-live-preview', 'ebl-mobile-live-preview']) {
      const container = screen.getByTestId(testId);
      expect(container).toHaveClass('border', 'border-border');
      expect(container).not.toHaveClass('p-3');

      const header = container.firstElementChild;
      const footer = container.lastElementChild;
      expect(header).toHaveClass('border-b', 'border-border');
      expect(footer).toHaveClass('border-t', 'border-border');

      const svg = container.querySelector('svg[role="img"]');
      expect(svg).not.toBeNull();
      expect(svg).not.toHaveClass('border');
      expect(svg).toHaveAttribute('aria-label', expect.stringContaining('EBL 99'));

      const viewBox = svg?.getAttribute('viewBox')?.split(/\s+/).map(Number) ?? [];
      expect(viewBox).toHaveLength(4);
      const vbWidth = viewBox[2] ?? Number.POSITIVE_INFINITY;
      expect(vbWidth).toBeLessThanOrEqual(304);

      const textNodes = Array.from(svg?.querySelectorAll('text') ?? []);
      expect(textNodes.length).toBeGreaterThanOrEqual(10);
      for (const textNode of textNodes) {
        const cls = textNode.getAttribute('class') ?? '';
        expect(cls).toMatch(/\btext-xs\b/);
        expect(cls).not.toMatch(/\btext-\[(?:[0-9]|1[01])(?:\.\d+)?px\]/);
      }
    }
  });

  it('blendet optionale Reihen dynamisch ein/aus und zeigt alle sicherheitsrelevanten Vorschau-Labels', () => {
    render(<EblRetrofitWizard open onClose={vi.fn()} initialStep={1} />);

    const getPreviewSvg = () => {
      const preview = screen.getByTestId('ebl-live-preview');
      const svg = preview.querySelector('svg[role="img"]');
      expect(svg).not.toBeNull();
      return { preview, svg: svg! };
    };
    const getViewBoxHeight = () => {
      const parts = getPreviewSvg().svg.getAttribute('viewBox')?.split(/\s+/).map(Number) ?? [];
      return parts[3] ?? 0;
    };

    // Langer Modellname (CBE DS300) + Standardzustand (Solar an, Landstrom an, kein WR)
    fireEvent.click(screen.getByTestId('ebl-model-cbe-ds300'));
    const baseHeight = getViewBoxHeight();
    expect(getPreviewSvg().preview).toHaveTextContent('CBE DS300');
    expect(getPreviewSvg().preview).toHaveTextContent('30mA FI/LS');
    expect(getPreviewSvg().preview).toHaveTextContent('500 A zentral');
    expect(getPreviewSvg().preview).toHaveTextContent('TR inaktiv');

    // Schritt 2: 280 Ah + ohne Booster
    fireEvent.click(screen.getByTestId('ebl-wizard-next'));
    fireEvent.click(screen.getByTestId('ebl-capacity-280'));
    fireEvent.click(screen.getByTestId('ebl-booster-0'));
    expect(getPreviewSvg().preview).toHaveTextContent('280 Ah · BMS');
    expect(getPreviewSvg().preview).not.toHaveTextContent('DC-DC');

    // Booster wieder aktivieren für Trennrelais-Schleife
    fireEvent.click(screen.getByTestId('ebl-booster-50'));
    expect(getPreviewSvg().preview).toHaveTextContent('50 A DC-DC');

    // Schritt 3: Aktive Trennrelais-Schleife + interner EBL-Shunt
    fireEvent.click(screen.getByTestId('ebl-wizard-next'));
    fireEvent.click(screen.getByTestId('ebl-trennrelais-active'));
    fireEvent.click(screen.getByTestId('ebl-shunt-internal'));
    expect(getPreviewSvg().preview).toHaveTextContent('TR-Schleife!');
    expect(getPreviewSvg().preview).toHaveTextContent('EBL-Shunt');
    expect(getPreviewSvg().preview).toHaveTextContent('intern (Achtung)');

    // Schritt 4: Solar aus -> Höhe schrumpft
    fireEvent.click(screen.getByTestId('ebl-wizard-next'));
    fireEvent.click(screen.getByTestId('ebl-solar-0'));
    const withoutSolarHeight = getViewBoxHeight();
    expect(withoutSolarHeight).toBeLessThan(baseHeight);
    expect(getPreviewSvg().preview).not.toHaveTextContent('Solarregler');

    // Wechselrichter mit NVS ein -> Höhe wächst
    fireEvent.click(screen.getByTestId('ebl-inverter-1200'));
    const withInverterHeight = getViewBoxHeight();
    expect(withInverterHeight).toBeGreaterThan(withoutSolarHeight);
    expect(getPreviewSvg().preview).toHaveTextContent('NVS → 230V');
    expect(getPreviewSvg().preview).toHaveTextContent('Steckdosenkreis');

    // NVS deaktivieren (Landstrom bleibt aktiv) -> 230V Insel statt NVS
    fireEvent.click(screen.getByTestId('ebl-nvs-toggle'));
    expect(getPreviewSvg().preview).toHaveTextContent('30mA FI/LS');
    expect(getPreviewSvg().preview).toHaveTextContent('230V Insel');
    expect(getPreviewSvg().preview).toHaveTextContent('Steckdosenkreis');

    // Landstrom aus -> 230V CEE klappt ein, Wechselrichter bleibt 230V Insel
    fireEvent.click(screen.getByTestId('ebl-shore-toggle'));
    const withoutShoreHeight = getViewBoxHeight();
    expect(withoutShoreHeight).toBeLessThan(withInverterHeight);
    expect(getPreviewSvg().preview).not.toHaveTextContent('30mA FI/LS');
    expect(getPreviewSvg().preview).toHaveTextContent('230V Insel');
    expect(getPreviewSvg().preview).toHaveTextContent('Steckdosenkreis');
  });
});
