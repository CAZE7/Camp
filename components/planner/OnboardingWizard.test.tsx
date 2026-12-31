import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { OnboardingWizard, recommendedTemplateId } from './OnboardingWizard';
import { PLANNER_TEMPLATES } from './templates';
import { vehicleTemplates } from '../../lib/vehicleTemplates';
import { useAppStore } from '../../lib/store';
import { usePlannerStore } from '../../store/usePlannerStore';
import { AC_230V_PRODUCT_SCOPE_NOTE } from '../../lib/verify/acScope';
import { ConfirmDialogHost } from '../ui/ConfirmDialog';
import { hasPendingAutoFit, resetViewportIntentForTests } from '../../lib/planner/viewportIntent';
import * as verificationWarnings from './utils/verificationWarnings';

describe('OnboardingWizard — 3-Schritt Fahrzeug- & Mehrspannungs-Assistent', () => {
  beforeEach(() => {
    useAppStore.setState({ hasOnboarded: false });
    usePlannerStore.setState({
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
      vehicleTemplateId: null,
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      templateStructurePending: false,
      autoStructurePending: false,
    });
  });

  it('schließt per Esc und per ✕, ohne einen bestehenden Plan anzufassen', () => {
    usePlannerStore.setState({
      nodes: [{ id: 'keep', type: 'battery', position: { x: 0, y: 0 }, data: {} }] as never,
      edges: [{ id: 'keep-edge', source: 'keep', target: 'missing' }] as never,
    });

    const onComplete = vi.fn();
    const { unmount } = render(<OnboardingWizard onComplete={onComplete} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(useAppStore.getState().hasOnboarded).toBe(true);
    expect(usePlannerStore.getState().nodes).toHaveLength(1);
    expect(onComplete).toHaveBeenCalledWith('dismiss');
    unmount();

    onComplete.mockClear();
    useAppStore.setState({ hasOnboarded: false });
    render(<OnboardingWizard onComplete={onComplete} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dialog schließen' }));
    expect(useAppStore.getState().hasOnboarded).toBe(true);
    expect(usePlannerStore.getState().nodes).toHaveLength(1);
    expect(onComplete).toHaveBeenCalledWith('dismiss');
  });

  it('zeigt in Schritt 1 zuerst den 12/24/48-V-Wähler und darunter markengruppierte Fahrzeugkarten samt Skip-Option', () => {
    render(<OnboardingWizard />);
    expect(screen.queryByText(/Esc-Taste/)).not.toBeInTheDocument();

    const voltageGrid = screen.getByTestId('onboarding-voltage-grid');
    const vehicleGrid = screen.getByTestId('onboarding-vehicle-grid');
    expect(voltageGrid.compareDocumentPosition(vehicleGrid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const brandTabs = screen.getByTestId('onboarding-vehicle-brand-tabs');
    expect(within(brandTabs).getAllByRole('tab')).toHaveLength(4);
    expect(screen.getByTestId('vehicle-brand-tab-fiat-psa')).toHaveAttribute('aria-selected', 'true');
    expect(within(vehicleGrid).getAllByRole('button')).toHaveLength(4);

    // Alle 12 Fahrzeugvorlagen sind über die vier Marken-Tabs erreichbar.
    let seenVehicles = within(vehicleGrid).getAllByRole('button').length;
    for (const slug of ['mercedes-benz', 'ford', 'vw']) {
      fireEvent.click(screen.getByTestId(`vehicle-brand-tab-${slug}`));
      const cards = within(screen.getByTestId('onboarding-vehicle-grid')).getAllByRole('button');
      expect(cards.length).toBeGreaterThanOrEqual(2);
      expect(cards.length).toBeLessThanOrEqual(4);
      seenVehicles += cards.length;
    }
    expect(seenVehicles).toBe(vehicleTemplates.length);

    expect(screen.getByRole('button', { name: 'Ohne Fahrzeug fortfahren' })).toBeInTheDocument();
    expect(screen.getByTestId('voltage-card-12v')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('voltage-card-24v')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('voltage-card-48v')).toHaveAttribute('aria-checked', 'false');

    expect(screen.getByRole('button', { name: 'Weiter zu Quellen & Geräten' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mit leerem Plan beginnen' })).toBeInTheDocument();
  });

  it('übernimmt beim erneuten Öffnen das gespeicherte Fahrzeugprofil samt passendem Marken-Tab', () => {
    usePlannerStore.setState({ vehicleTemplateId: 'sprinter-l3' });
    render(<OnboardingWizard />);

    expect(screen.getByTestId('vehicle-brand-tab-mercedes-benz')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('vehicle-card-sprinter-l3')).toHaveAttribute('aria-pressed', 'true');
  });

  it('übergibt vehicleTemplateId beim Laden einer festen Vorlage an applyTemplate und Auto-Wire', async () => {
    const onComplete = vi.fn();
    const { unmount } = render(<OnboardingWizard onComplete={onComplete} />);

    fireEvent.click(screen.getByTestId('vehicle-brand-tab-mercedes-benz'));
    fireEvent.click(screen.getByTestId('vehicle-card-sprinter-l3'));
    fireEvent.click(screen.getByRole('button', { name: 'Feste Vorlagen ansehen' }));

    const templatesRegion = screen.getByRole('region', { name: 'Feste Vorlagen' });
    fireEvent.click(within(templatesRegion).getByRole('button', { name: /Kastenwagen/ }));

    await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));
    expect(onComplete).toHaveBeenCalledWith('template');
    expect(usePlannerStore.getState().vehicleTemplateId).toBe('sprinter-l3');

    const sprinterLengths = usePlannerStore
      .getState()
      .edges.map((edge) => ({ id: edge.id, length: edge.data?.length }));
    expect(sprinterLengths.length).toBeGreaterThan(0);

    unmount();

    // Vergleich ohne Fahrzeugprofil: Kabellängen unterscheiden sich spürbar
    usePlannerStore.getState().applyTemplate('kastenwagen', { vehicleTemplateId: null });
    expect(usePlannerStore.getState().vehicleTemplateId).toBeNull();
    const defaultLengths = usePlannerStore
      .getState()
      .edges.map((edge) => ({ id: edge.id, length: edge.data?.length }));
    expect(sprinterLengths).not.toEqual(defaultLengths);
  });

  it('lädt bei gewähltem Fahrzeug und übersprungenem Schritt 2 die Starter-Vorlage statt des 5-Knoten-Skeletts', async () => {
    const onComplete = vi.fn();
    render(<OnboardingWizard onComplete={onComplete} />);

    fireEvent.click(screen.getByTestId('vehicle-card-ducato-l2h2'));
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }));
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Schaltplan erstellen' }));

    await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));
    expect(onComplete).toHaveBeenCalledWith('template');

    const state = usePlannerStore.getState();
    expect(state.vehicleTemplateId).toBe('ducato-l2h2');
    // Starter-Vorlage (Kastenwagen) hat Solar/Verbraucher und mehr als das 5-Knoten-Skelett
    expect(state.nodes.length).toBeGreaterThan(6);
    expect(state.nodes.some((node) => node.type === 'consumer')).toBe(true);
  });

  it('führt durch alle drei Schritte, zeigt Kennzahlen & Leitungslängen und speichert vehicleTemplateId', async () => {
    const onComplete = vi.fn();
    render(<OnboardingWizard onComplete={onComplete} />);

    // Schritt 1: Fahrzeug & Spannung wählen
    fireEvent.click(screen.getByTestId('vehicle-brand-tab-mercedes-benz'));
    fireEvent.click(screen.getByTestId('vehicle-card-sprinter-l3'));
    fireEvent.click(screen.getByTestId('voltage-card-24v'));
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }));

    // Schritt 2: Quellen, Wechselrichter & Geräte
    fireEvent.click(screen.getByLabelText('Solar'));
    fireEvent.click(screen.getByLabelText('Lichtmaschine mit Ladebooster'));
    fireEvent.click(screen.getByLabelText(/230-V-Wechselrichter \(1200 W\)/));
    fireEvent.click(screen.getByLabelText('Kompressorkühlschrank'));
    fireEvent.click(screen.getByLabelText('LED-Beleuchtung'));
    fireEvent.click(screen.getByLabelText('Standheizung'));
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }));

    // Schritt 3: Vorschau & Leitungslängen
    expect(screen.getByTestId('preview-voltage')).toHaveTextContent('24 V');
    expect(screen.getByTestId('preview-battery')).toHaveTextContent('100 Ah');
    expect(screen.getByTestId('preview-inverter')).toHaveTextContent('1200 W');
    expect(screen.getByTestId('preview-vehicle')).toHaveTextContent('Mercedes-Benz L3 (Long)');

    const cableRuns = screen.getByTestId('onboarding-cable-runs');
    expect(within(cableRuns).getAllByText('5,5 m').length).toBeGreaterThanOrEqual(1);
    expect(within(cableRuns).getByText('3,7 m')).toBeInTheDocument();

    const summary = screen.getByTestId('onboarding-summary');
    expect(within(summary).getByText('100Ah 24V LiFePO4 Aufbaubatterie')).toBeInTheDocument();
    expect(within(summary).getByText('MPPT Solarregler + 400W Solar')).toBeInTheDocument();
    expect(within(summary).getByText('DC-DC Ladebooster 15A')).toBeInTheDocument();
    expect(within(summary).getByText('1200W 230V-Wechselrichter')).toBeInTheDocument();
    expect(within(summary).getByText('Kompressorkühlschrank')).toBeInTheDocument();
    expect(within(summary).getByText('LED-Beleuchtung')).toBeInTheDocument();
    expect(within(summary).getByText('Standheizung')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Schaltplan erstellen' }));

    await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));
    expect(onComplete).toHaveBeenCalledWith('custom');

    const state = usePlannerStore.getState();
    expect(state.vehicleTemplateId).toBe('sprinter-l3');
    expect(state.templateStructurePending).toBe(true);
    expect(state.canUndo).toBe(true);
    expect(state.edges.length).toBeGreaterThan(0);

    const battery = state.nodes.find((node) => node.id === 'battery-1');
    expect(battery?.data?.nominalVoltage).toBe(25.6);

    const nodeIds = state.nodes.map((node) => node.id);
    expect(nodeIds).toContain('solar-1');
    expect(nodeIds).toContain('mppt-1');
    expect(nodeIds).toContain('starter-1');
    expect(nodeIds).toContain('dcdc-1');
    expect(nodeIds).toContain('inverter-1');
    expect(nodeIds).toContain('cons-kuehlschrank');

    // Jede ausgewählte Komponente ist angeschlossen.
    const connectedIds = new Set(state.edges.flatMap((edge) => [edge.source, edge.target]));
    for (const node of state.nodes) {
      expect(connectedIds.has(node.id)).toBe(true);
    }

    // Ein-Klick-Undo stellt den vorherigen Zustand wieder her.
    usePlannerStore.getState().undo();
    expect(usePlannerStore.getState().nodes).toHaveLength(0);
  });

  it('ermöglicht Ein-Klick-Überspringen des Fahrzeugprofils und Zurück-Navigation', () => {
    render(<OnboardingWizard />);

    fireEvent.click(screen.getByTestId('vehicle-card-ducato-l2h2'));
    fireEvent.click(screen.getByRole('button', { name: 'Ohne Fahrzeug fortfahren' }));

    expect(screen.getByTestId('onboarding-step-2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }));
    expect(screen.getByTestId('preview-vehicle')).toHaveTextContent('Ohne Fahrzeug');

    // Zurück zu Schritt 2 und Schritt 1
    fireEvent.click(screen.getByRole('button', { name: 'Zurück' }));
    expect(screen.getByTestId('onboarding-step-2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Zurück' }));
    expect(screen.getByTestId('onboarding-step-1')).toBeInTheDocument();
    expect(screen.getByTestId('vehicle-card-ducato-l2h2')).toHaveAttribute('aria-pressed', 'false');
  });

  it('erzeugt bei Landstrom eine 230V-Ladequelle ohne ungeprüfte Autark-Geräte', async () => {
    render(<OnboardingWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Ohne Fahrzeug fortfahren' }));
    fireEvent.click(screen.getByLabelText('Landstrom vom Campingplatz'));
    fireEvent.click(screen.getByLabelText('Kompressorkühlschrank'));
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Schaltplan erstellen' }));

    await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));
    const state = usePlannerStore.getState();
    expect(state.vehicleTemplateId).toBeNull();
    expect(state.nodes.some((node) => node.type === 'shorePower')).toBe(true);
    expect(state.nodes.some((node) => node.type === 'acBatteryCharger')).toBe(true);
    expect(state.nodes.some((node) => node.type === 'inverter')).toBe(false);
    expect(state.nodes.some((node) => node.type === 'consumer230v')).toBe(false);
  });

  it('bietet über „Feste Vorlagen ansehen“ barrierefreie Vorlagen-Knöpfe inkl. 24 V und 48 V', () => {
    render(<OnboardingWizard />);
    fireEvent.click(screen.getByTestId('voltage-card-48v'));
    fireEvent.click(screen.getByRole('button', { name: 'Feste Vorlagen ansehen' }));

    const step = screen.getByRole('region', { name: 'Feste Vorlagen' });
    const buttons = within(step).getAllByRole('button');
    expect(buttons).toHaveLength(PLANNER_TEMPLATES.length);

    for (const button of buttons) {
      expect(button).not.toHaveAttribute('aria-label');
      expect(button).not.toHaveAttribute('aria-describedby');
    }

    for (const template of PLANNER_TEMPLATES) {
      const expectedName =
        template.id === 'autark-48v'
          ? `${template.label} Empfohlen ${template.description}`
          : `${template.label} ${template.description}`;
      const button = within(step).getByRole('button', { name: expectedName });
      expect(button).toBeInTheDocument();
    }
  });

  it('unterstützt Roving-tabIndex und Pfeil-/Home-/End-Tasten in der Systemspannungs-Radiogroup', () => {
    render(<OnboardingWizard />);

    const card12v = screen.getByTestId('voltage-card-12v');
    const card24v = screen.getByTestId('voltage-card-24v');
    const card48v = screen.getByTestId('voltage-card-48v');

    expect(card12v).toHaveAttribute('tabindex', '0');
    expect(card24v).toHaveAttribute('tabindex', '-1');
    expect(card48v).toHaveAttribute('tabindex', '-1');

    card12v.focus();
    fireEvent.keyDown(card12v, { key: 'ArrowRight' });
    expect(card24v).toHaveAttribute('aria-checked', 'true');
    expect(card24v).toHaveAttribute('tabindex', '0');
    expect(card12v).toHaveAttribute('tabindex', '-1');
    expect(card24v).toHaveFocus();

    fireEvent.keyDown(card24v, { key: 'ArrowDown' });
    expect(card48v).toHaveAttribute('aria-checked', 'true');
    expect(card48v).toHaveAttribute('tabindex', '0');
    expect(card48v).toHaveFocus();

    // Wraparound am Ende -> 12 V
    fireEvent.keyDown(card48v, { key: 'ArrowRight' });
    expect(card12v).toHaveAttribute('aria-checked', 'true');
    expect(card12v).toHaveFocus();

    // Wraparound am Anfang -> 48 V
    fireEvent.keyDown(card12v, { key: 'ArrowLeft' });
    expect(card48v).toHaveAttribute('aria-checked', 'true');
    expect(card48v).toHaveFocus();

    fireEvent.keyDown(card48v, { key: 'ArrowUp' });
    expect(card24v).toHaveAttribute('aria-checked', 'true');
    expect(card24v).toHaveFocus();

    fireEvent.keyDown(card24v, { key: 'Home' });
    expect(card12v).toHaveAttribute('aria-checked', 'true');
    expect(card12v).toHaveFocus();

    fireEvent.keyDown(card12v, { key: 'End' });
    expect(card48v).toHaveAttribute('aria-checked', 'true');
    expect(card48v).toHaveFocus();
  });

  it('macht den scrollbaren Dialogkörper tastaturfokussierbar und benennt ihn als Region', () => {
    render(<OnboardingWizard />);

    const bodyRegion = screen.getByRole('region', { name: 'Inhalt des Einrichtungsassistenten' });
    expect(bodyRegion).toHaveAttribute('tabindex', '0');
    expect(bodyRegion.className).toContain('overflow-y-auto');
  });

  it('vermeidet doppelte Schrittnummern im Stepper und ergänzt abgeschlossene Schritte für Screenreader', () => {
    render(<OnboardingWizard />);

    const stepper = screen.getByTestId('onboarding-stepper');
    const stepButtons = within(stepper).getAllByRole('button');
    expect(stepButtons).toHaveLength(3);

    for (const button of stepButtons) {
      const badge = button.firstElementChild;
      expect(badge).toHaveAttribute('aria-hidden', 'true');
      const mobileLabel = button.querySelector('.sm\\:hidden');
      expect(mobileLabel?.querySelector('.sr-only')?.textContent).toMatch(/^[1-3]\. $/);
      expect(button.textContent).not.toContain('(abgeschlossen)');
    }

    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }));
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }));

    const updatedButtons = within(stepper).getAllByRole('button');
    expect(updatedButtons[0]?.textContent).toContain('(abgeschlossen)');
    expect(updatedButtons[1]?.textContent).toContain('(abgeschlossen)');
    expect(updatedButtons[2]?.textContent).not.toContain('(abgeschlossen)');
    expect(updatedButtons[2]).toHaveAttribute('aria-current', 'step');
  });

  it('bewegt den Fokus beim Ansichts- und Schrittwechsel auf die neue Überschrift statt auf BODY', () => {
    render(<OnboardingWizard />);

    const toTemplates = screen.getByRole('button', { name: 'Feste Vorlagen ansehen' });
    toTemplates.focus();
    fireEvent.click(toTemplates);

    const templatesHeading = screen.getByRole('heading', { level: 3, name: 'Feste Vorlagen' });
    expect(templatesHeading).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);

    const backToConfig = screen.getByRole('button', { name: 'Zurück zur Konfiguration' });
    backToConfig.focus();
    fireEvent.click(backToConfig);

    const step1Heading = screen.getByRole('heading', { level: 3, name: '1. Fahrzeug & Spannung' });
    expect(step1Heading).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);

    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }));
    const step2Heading = screen.getByRole('heading', { level: 3, name: '2. Quellen & Geräte' });
    expect(step2Heading).toHaveFocus();
  });

  it('respektiert fixierte Leitungen beim Erstellen eines individuellen Plans', () => {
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

    const applied = usePlannerStore
      .getState()
      .applyCustomPlan([
        { id: 'battery-1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Neu' } } as never,
      ]);
    expect(applied).toBe(false);
    expect(usePlannerStore.getState().nodes.map((n) => n.id)).toEqual(['b1', 'c1']);
  });

  it('filtert Leitungen bei Null-Auswahl auf den Hauptstrang und erstellt einen individuellen Kernplan ohne Beispiel-Fallback', async () => {
    const onComplete = vi.fn();
    render(<OnboardingWizard onComplete={onComplete} />);

    // Sekundäraktionen liegen im Scroll-Bereich, nicht in der klebrigen Fußleiste
    const scrollBody = screen.getByTestId('onboarding-scroll-body');
    const secondaryActions = screen.getByTestId('onboarding-secondary-actions');
    const footerActions = screen.getByTestId('onboarding-actions');
    expect(scrollBody).toContainElement(secondaryActions);
    expect(
      within(secondaryActions).getByRole('button', { name: 'Mit leerem Plan beginnen' })
    ).toBeInTheDocument();
    expect(
      within(secondaryActions).getByRole('button', { name: 'Feste Vorlagen ansehen' })
    ).toBeInTheDocument();
    expect(
      within(footerActions).queryByRole('button', { name: 'Mit leerem Plan beginnen' })
    ).not.toBeInTheDocument();
    expect(
      within(footerActions).queryByRole('button', { name: 'Feste Vorlagen ansehen' })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }));
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }));

    const cableRuns = screen.getByTestId('onboarding-cable-runs');
    expect(within(cableRuns).getByText('Batterie → Sammelschiene (Hauptstrang)')).toBeInTheDocument();
    expect(within(cableRuns).getByText('0,5 m')).toBeInTheDocument();
    expect(
      within(cableRuns).getByText('Weitere Leitungen erscheinen, sobald Quellen oder Geräte gewählt sind.')
    ).toBeInTheDocument();
    expect(within(cableRuns).queryByText('Starter → Aufbau (Ladebooster)')).not.toBeInTheDocument();
    expect(within(cableRuns).queryByText('Dach → MPPT-Regler (Solar)')).not.toBeInTheDocument();
    expect(within(cableRuns).queryByText('Verbraucher-Abzweige')).not.toBeInTheDocument();
    expect(within(cableRuns).queryByText('Wechselrichter → Sammelschiene')).not.toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'Mit Beispielplan starten' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Schaltplan erstellen' }));

    await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));
    expect(onComplete).toHaveBeenCalledWith('custom');

    const nodeIds = usePlannerStore
      .getState()
      .nodes.map((node) => node.id)
      .sort();
    expect(nodeIds).toEqual([
      'auto-node:mainSwitch:Batterie-Hauptschalter',
      'battery-1',
      'busbar-minus',
      'busbar-plus',
      'fusebox-1',
      'shunt-1',
    ]);
  });

  it('blendet Leitungslängen in Schritt 3 selektiv passend zu gewählten Quellen, Geräten und Wechselrichter ein', () => {
    render(<OnboardingWizard />);

    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }));
    fireEvent.click(screen.getByLabelText('Solar'));
    fireEvent.click(screen.getByLabelText('Kompressorkühlschrank'));
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }));

    let cableRuns = screen.getByTestId('onboarding-cable-runs');
    expect(within(cableRuns).getByText('Batterie → Sammelschiene (Hauptstrang)')).toBeInTheDocument();
    expect(within(cableRuns).getByText('Dach → MPPT-Regler (Solar)')).toBeInTheDocument();
    expect(within(cableRuns).getByText('Verbraucher-Abzweige')).toBeInTheDocument();
    expect(within(cableRuns).queryByText('Starter → Aufbau (Ladebooster)')).not.toBeInTheDocument();
    expect(within(cableRuns).queryByText('Wechselrichter → Sammelschiene')).not.toBeInTheDocument();
    expect(
      within(cableRuns).queryByText('Weitere Leitungen erscheinen, sobald Quellen oder Geräte gewählt sind.')
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Zurück' }));
    fireEvent.click(screen.getByLabelText('Solar'));
    fireEvent.click(screen.getByLabelText('Kompressorkühlschrank'));
    fireEvent.click(screen.getByLabelText('Lichtmaschine mit Ladebooster'));
    fireEvent.click(screen.getByLabelText(/230-V-Wechselrichter \(600 W\)/));
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }));

    cableRuns = screen.getByTestId('onboarding-cable-runs');
    expect(within(cableRuns).getByText('Batterie → Sammelschiene (Hauptstrang)')).toBeInTheDocument();
    expect(within(cableRuns).getByText('Starter → Aufbau (Ladebooster)')).toBeInTheDocument();
    expect(within(cableRuns).getByText('Wechselrichter → Sammelschiene')).toBeInTheDocument();
    expect(within(cableRuns).queryByText('Dach → MPPT-Regler (Solar)')).not.toBeInTheDocument();
    expect(within(cableRuns).queryByText('Verbraucher-Abzweige')).not.toBeInTheDocument();
  });
});

describe('recommendedTemplateId', () => {
  it('empfiehlt eine Vorlage passend zu Systemspannung und Auswahl', () => {
    expect(recommendedTemplateId({ solar: true }, {})).toBe('kastenwagen');
    expect(recommendedTemplateId({ booster: true }, {})).toBe('kastenwagen');
    expect(recommendedTemplateId({ landstrom: true }, {})).toBe('autark');
    expect(recommendedTemplateId({}, {})).toBe('minimalist');
    expect(recommendedTemplateId({}, { a: true, b: true, c: true })).toBe('kastenwagen');
    expect(recommendedTemplateId({ solar: true }, { a: true, b: true, c: true, d: true })).toBe('autark');
    expect(recommendedTemplateId({}, {}, 24)).toBe('autark-24v');
    expect(recommendedTemplateId({}, {}, 48)).toBe('autark-48v');
  });

  it('empfiehlt bei 24 V und 48 V die jeweilige Hochvolt-Vorlage', () => {
    expect(recommendedTemplateId({}, {}, 24)).toBe('autark-24v');
    expect(recommendedTemplateId({ solar: true }, {}, 24)).toBe('autark-24v');
    expect(recommendedTemplateId({}, {}, 48)).toBe('autark-48v');
    expect(recommendedTemplateId({ landstrom: true }, { kuehlschrank: true }, 48)).toBe('autark-48v');
  });
});

/**
 * AUD-002 — die 230-V-Modellgrenze muss vor der Planung sichtbar sein.
 *
 * Die Engine weist NET-003 seit 2026-11-04 prüfbar aus. Das Onboarding sprach
 * aber nicht darüber: Wer „Landstrom" ankreuzt, plant 230 V und erfuhr die
 * Grenze erst im Warnzentrum. Der Wortlaut kommt aus lib/verify/acScope.ts,
 * damit Produkt und Engine nicht auseinanderlaufen.
 */
describe('OnboardingWizard — AUD-002 230-V-Grenze', () => {
  beforeEach(() => {
    useAppStore.setState({ hasOnboarded: false });
    usePlannerStore.setState({ nodes: [], edges: [], waterNodes: [], vehicleTemplateId: null });
  });

  it('nennt die Modellgrenze in einer persistenten Live-Region, sobald Landstrom oder Wechselrichter gewählt wird', () => {
    render(<OnboardingWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Ohne Fahrzeug fortfahren' }));

    const liveRegion = screen.getByRole('status');
    expect(liveRegion).toHaveAttribute('aria-live', 'polite');
    expect(liveRegion).toHaveAttribute('aria-atomic', 'true');
    expect(screen.queryByTestId('onboarding-ac-scope-note')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Landstrom vom Campingplatz'));

    const note = within(liveRegion).getByTestId('onboarding-ac-scope-note');
    expect(note).toBeInTheDocument();
    expect(note.textContent).toContain(AC_230V_PRODUCT_SCOPE_NOTE);
    expect(note.textContent).toContain('Umschaltung');
    expect(note.textContent).toContain('Rückspeisung');
    expect(note.textContent).toContain('Elektrofachkraft');
  });

  it('belästigt reine DC-Planung nicht mit der 230-V-Grenze', () => {
    render(<OnboardingWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Ohne Fahrzeug fortfahren' }));
    fireEvent.click(screen.getByLabelText('Solar'));
    expect(screen.queryByTestId('onboarding-ac-scope-note')).not.toBeInTheDocument();
  });

  it('zeigt den grünen DIN-VDE-Toast nur ohne blockierende Prüfbefunde und warnt bei NON_COMPLIANT', async () => {
    const events: Array<{ type: string; message: string }> = [];
    const listener = (event: Event) => {
      events.push((event as CustomEvent<{ type: string; message: string }>).detail);
    };
    window.addEventListener('planner-action-feedback', listener);

    try {
      // 24V plan with solar + inverter has zero VIOLATION findings -> green success toast
      const { unmount } = render(<OnboardingWizard />);
      fireEvent.click(screen.getByTestId('voltage-card-24v'));
      fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }));
      fireEvent.click(screen.getByLabelText('Solar'));
      fireEvent.click(screen.getByLabelText(/230-V-Wechselrichter \(1200 W\)/));
      fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }));
      fireEvent.click(screen.getByRole('button', { name: 'Schaltplan erstellen' }));

      await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));
      const successEvent = events[events.length - 1];
      expect(successEvent?.type).toBe('success');
      expect(successEvent?.message).toContain('DIN VDE 0100-721');
      unmount();

      // NON_COMPLIANT report triggers warning toast pointing to Warnzentrum
      // (after fixing 70 °C voltage-drop sizing in AutoWire, the default 12V wizard plan is compliant,
      // so we verify the NON_COMPLIANT toast branch with a real NON_COMPLIANT verification report).
      const realVerificationReportFor = verificationWarnings.verificationReportFor;
      const reportSpy = vi.spyOn(verificationWarnings, 'verificationReportFor').mockImplementationOnce(() =>
        realVerificationReportFor(
          [
            {
              id: 'nc-bat',
              type: 'battery',
              position: { x: 0, y: 0 },
              data: { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
            },
            {
              id: 'nc-load',
              type: 'consumer',
              position: { x: 200, y: 0 },
              data: { label: 'Heizung', watts: 360, hours: 2 },
            },
          ],
          [
            {
              id: 'nc-e-plus',
              source: 'nc-bat',
              target: 'nc-load',
              sourceHandle: 'plus',
              targetHandle: 'plus',
              data: { edgeDomain: 'DC_12V', crossSection: 1.5, length: 2, fuseSize: 30, fuseType: 'ato' },
            },
          ]
        )
      );
      try {
        useAppStore.setState({ hasOnboarded: false });
        usePlannerStore.setState({
          nodes: [],
          edges: [],
          waterNodes: [],
          waterEdges: [],
          vehicleTemplateId: null,
        });
        render(<OnboardingWizard />);
        fireEvent.click(screen.getByRole('button', { name: 'Ohne Fahrzeug fortfahren' }));
        fireEvent.click(screen.getByLabelText('Solar'));
        fireEvent.click(screen.getByLabelText('Lichtmaschine mit Ladebooster'));
        fireEvent.click(screen.getByLabelText('Kompressorkühlschrank'));
        fireEvent.click(screen.getByLabelText('LED-Beleuchtung'));
        fireEvent.click(screen.getByLabelText('Standheizung'));
        fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }));
        fireEvent.click(screen.getByRole('button', { name: 'Schaltplan erstellen' }));

        await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));
        const warningEvent = events[events.length - 1];
        expect(warningEvent?.type).toBe('warning');
        expect(warningEvent?.message).toContain('Warnzentrum');
      } finally {
        reportSpy.mockRestore();
      }
    } finally {
      window.removeEventListener('planner-action-feedback', listener);
    }
  });

  it('deaktiviert planverändernde Aktionen im schreibgeschützten Teilen-Modus', () => {
    usePlannerStore.setState({
      readOnlyShare: true,
      nodes: [
        {
          id: 'shared-bat',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Geteilte Batterie' },
        },
      ],
      edges: [],
    });

    try {
      render(<OnboardingWizard />);
      expect(screen.getByRole('button', { name: 'Mit leerem Plan beginnen' })).toBeDisabled();

      fireEvent.click(screen.getByRole('button', { name: 'Feste Vorlagen ansehen' }));
      for (const btn of screen.getAllByRole('button', { name: /Minimalist|Kastenwagen|Autark/i })) {
        expect(btn).toBeDisabled();
      }

      fireEvent.click(screen.getByRole('button', { name: 'Zurück zur Konfiguration' }));
      fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }));
      fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }));
      expect(
        screen.getByRole('button', { name: /Mit Beispielplan starten|Schaltplan erstellen/ })
      ).toBeDisabled();
      expect(usePlannerStore.getState().nodes.map((n) => n.id)).toEqual(['shared-bat']);
    } finally {
      usePlannerStore.setState({ readOnlyShare: false });
    }
  });

  it('stapelt die Schritt-Kopfzeile unter sm über dem EBL-Knopf und verteilt alle drei Schritte gleichmäßig', () => {
    render(<OnboardingWizard />);

    const stepper = screen.getByTestId('onboarding-stepper');
    const stickyHeader = stepper.parentElement;
    expect(stickyHeader).toHaveClass('flex-col', 'sm:flex-row');
    expect(stepper).toHaveClass('w-full', 'sm:w-auto', 'sm:flex-1');

    const stepWrappers = Array.from(stepper.children);
    expect(stepWrappers).toHaveLength(3);
    for (const wrapper of stepWrappers) {
      expect(wrapper).toHaveClass('flex-1', 'sm:last:flex-none');
      expect(wrapper.className).not.toMatch(/(?:^|\s)last:flex-none(?:\s|$)/);
    }

    for (const btn of within(stepper).getAllByRole('button')) {
      expect(btn).toHaveClass('min-h-11');
    }

    const eblBtn = screen.getByTestId('onboarding-open-ebl-wizard');
    expect(eblBtn).toHaveClass('min-h-11', 'w-full', 'sm:w-auto');
  });

  it('initialisiert Systemspannung (24 V) und Geräte-Flags aus einer vorgemerkten Rechner-Übergabe', () => {
    useAppStore.setState({
      hasOnboarded: false,
      calculatedSolarWatts: 0,
      sizingHandoff: {
        battery: {
          recommendedNominalAh: 125,
          chemistry: 'LiFePO4',
          systemVoltageV: 24,
          chargeCurrentA: 40,
          dailyEnergyWh: 2400,
          autonomyDays: 2,
          updatedAt: 1000,
        },
        heater: {
          heaterName: 'Diesel-Standheizung 2 kW',
          heaterClassKw: 2,
          fuelType: 'Diesel',
          heatLoadW: 1600,
          electricWatts: 29,
          supportedVoltages: [12, 24],
          updatedAt: 1000,
        },
        inverter: {
          continuousWatts: 1200,
          peakSurgeWatts: 2400,
          dcInputAmps: 56,
          systemVoltageV: 24,
          updatedAt: 1000,
        },
        solar: {
          recommendedPeakWatts: 400,
          panelWatts: 200,
          panelCount: 2,
          expectedChargeCurrentA: 15,
          winterDesign: false,
          updatedAt: 1000,
        },
        ladebooster: {
          sizedCurrentA: 30,
          targetCurrentA: 30,
          deviceClass: '30 A',
          totalAlternatorLoadA: 60,
          alternatorUtilizationPercent: 40,
          alternatorA: 150,
          batteryAh: 125,
          chemistry: 'lifepo4',
          driveHours: 2,
          updatedAt: 1000,
        },
      },
    });

    try {
      render(<OnboardingWizard />);

      // Schritt 1: 24 V ist vorgewählt statt 12 V.
      expect(screen.getByTestId('voltage-card-24v')).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByTestId('voltage-card-12v')).toHaveAttribute('aria-checked', 'false');

      // Schritt 2: Solar, Ladebooster, Standheizung und Wechselrichter sind vorgewählt.
      fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }));
      expect(screen.getByRole('checkbox', { name: 'Solar' })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'Lichtmaschine mit Ladebooster' })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'Standheizung' })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: /230-V-Wechselrichter/ })).toBeChecked();
    } finally {
      useAppStore.setState({ calculatedSolarWatts: 0, sizingHandoff: {} });
    }
  });

  it('initialisiert Systemspannung auf 48 V bei 48-V-Übergabe', () => {
    useAppStore.setState({
      hasOnboarded: false,
      sizingHandoff: {
        inverter: {
          continuousWatts: 3000,
          peakSurgeWatts: 6000,
          dcInputAmps: 68,
          systemVoltageV: 48,
          updatedAt: 1000,
        },
      },
    });

    try {
      render(<OnboardingWizard />);
      expect(screen.getByTestId('voltage-card-48v')).toHaveAttribute('aria-checked', 'true');
    } finally {
      useAppStore.setState({ sizingHandoff: {} });
    }
  });

  it('wechselt beim Laden einer festen Vorlage aus Wasser-/Stromkreis-Ansicht auf electric/detail und erhält den Wasserplan', async () => {
    resetViewportIntentForTests();
    const waterNodes = [
      {
        id: 'w-tank',
        type: 'freshWaterTank',
        position: { x: 10, y: 10 },
        data: { label: 'Frischwassertank', capacity: 100 },
      },
    ];
    const waterEdges = [{ id: 'w-pipe', source: 'w-tank', target: 'w-pump', data: { pipeType: 'fresh' } }];
    usePlannerStore.setState({
      viewMode: 'water',
      planView: 'circuits',
      nodes: [],
      edges: [],
      waterNodes: waterNodes as never,
      waterEdges: waterEdges as never,
    });

    const onComplete = vi.fn();
    try {
      render(
        <>
          <OnboardingWizard onComplete={onComplete} />
          <ConfirmDialogHost />
        </>
      );

      fireEvent.click(screen.getByRole('button', { name: 'Feste Vorlagen ansehen' }));
      const templatesRegion = screen.getByRole('region', { name: 'Feste Vorlagen' });
      fireEvent.click(within(templatesRegion).getByRole('button', { name: /Kastenwagen/ }));

      fireEvent.click(await screen.findByRole('button', { name: 'Fortfahren' }));

      await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));
      expect(onComplete).toHaveBeenCalledWith('template');
      expect(hasPendingAutoFit()).toBe(true);

      const state = usePlannerStore.getState();
      expect(state.viewMode).toBe('electric');
      expect(state.planView).toBe('detail');
      expect(state.nodes.length).toBeGreaterThan(0);
      expect(state.waterNodes).toEqual(waterNodes);
      expect(state.waterEdges).toEqual(waterEdges);
    } finally {
      resetViewportIntentForTests();
      usePlannerStore.setState({ viewMode: 'electric', planView: 'detail', waterNodes: [], waterEdges: [] });
    }
  });

  it('wechselt beim Starter-Fallback aus der Wasser-Ansicht auf electric/detail und fordert Auto-Fit an', async () => {
    resetViewportIntentForTests();
    usePlannerStore.setState({
      viewMode: 'water',
      planView: 'circuits',
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
    });

    const onComplete = vi.fn();
    try {
      render(<OnboardingWizard onComplete={onComplete} />);

      fireEvent.click(screen.getByTestId('vehicle-card-ducato-l2h2'));
      fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }));
      fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }));
      fireEvent.click(screen.getByRole('button', { name: 'Schaltplan erstellen' }));

      await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));
      expect(onComplete).toHaveBeenCalledWith('template');
      expect(hasPendingAutoFit()).toBe(true);

      const state = usePlannerStore.getState();
      expect(state.viewMode).toBe('electric');
      expect(state.planView).toBe('detail');
      expect(state.vehicleTemplateId).toBe('ducato-l2h2');
      expect(state.nodes.length).toBeGreaterThan(6);
    } finally {
      resetViewportIntentForTests();
      usePlannerStore.setState({ viewMode: 'electric', planView: 'detail' });
    }
  });

  it('zeigt bei fixierten Leitungen eine sichtbare Inline-Fehlermeldung im geöffneten Assistenten und leert sie bei Schritt- oder Optionswechsel', async () => {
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

    const onComplete = vi.fn();
    render(
      <>
        <OnboardingWizard onComplete={onComplete} />
        <ConfirmDialogHost />
      </>
    );

    const errorBanner = screen.getByTestId('onboarding-action-error');
    expect(errorBanner).toHaveAttribute('role', 'alert');
    expect(errorBanner).toHaveAttribute('aria-live', 'assertive');
    expect(errorBanner).toHaveAttribute('data-empty', 'true');

    // 1) Feste Vorlage anwenden -> blockiert durch fixierte Leitung -> Inline-Fehler, Dialog bleibt offen
    fireEvent.click(screen.getByRole('button', { name: 'Feste Vorlagen ansehen' }));
    const templatesRegion = screen.getByRole('region', { name: 'Feste Vorlagen' });
    fireEvent.click(within(templatesRegion).getByRole('button', { name: /Kastenwagen/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      expect(errorBanner).toHaveAttribute('data-empty', 'false');
    });
    expect(errorBanner).toHaveTextContent(/Die Vorlage wurde nicht geladen.*fest verdrahtete Leitungen/);
    expect(onComplete).not.toHaveBeenCalled();

    // Ansicht zurück wechseln leert den Inline-Fehler
    fireEvent.click(screen.getByRole('button', { name: 'Zurück zur Konfiguration' }));
    expect(errorBanner).toHaveAttribute('data-empty', 'true');

    // 2) Individuellen Schaltplan erstellen -> blockiert -> Inline-Fehler, Dialog bleibt offen
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }));
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Schaltplan erstellen' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      expect(errorBanner).toHaveAttribute('data-empty', 'false');
    });
    expect(errorBanner).toHaveTextContent(/Der Schaltplan wurde nicht erstellt.*fest verdrahtete Leitungen/);
    expect(onComplete).not.toHaveBeenCalled();

    // Schrittwechsel zurück leert den Inline-Fehler
    fireEvent.click(screen.getByRole('button', { name: 'Zurück' }));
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
        <OnboardingWizard onComplete={vi.fn()} />
        <ConfirmDialogHost />
      </>
    );

    const errorBanner = screen.getByTestId('onboarding-action-error');
    fireEvent.click(screen.getByRole('button', { name: 'Feste Vorlagen ansehen' }));
    const templatesRegion = screen.getByRole('region', { name: 'Feste Vorlagen' });
    fireEvent.click(within(templatesRegion).getByRole('button', { name: /Kastenwagen/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Fortfahren' }));

    await waitFor(() => {
      expect(errorBanner).toHaveAttribute('data-empty', 'false');
    });

    const dismissButton = screen.getByRole('button', { name: 'Fehlermeldung schließen' });
    dismissButton.focus();
    expect(document.activeElement).toBe(dismissButton);

    fireEvent.click(dismissButton);

    expect(errorBanner).toHaveAttribute('data-empty', 'true');
    const dialog = screen.getByRole('dialog', { name: 'Dein Camper-Energieplan' });
    expect(document.activeElement).not.toBe(document.body);
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.tagName).toBe('H3');
  });
});
