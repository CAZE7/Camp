import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { OnboardingWizard, recommendedTemplateId } from './OnboardingWizard';
import { PLANNER_TEMPLATES } from './templates';
import { useAppStore } from '../../lib/store';
import { usePlannerStore } from '../../store/usePlannerStore';
import { AC_230V_PRODUCT_SCOPE_NOTE } from '../../lib/verify/acScope';

describe('OnboardingWizard — Konfigurator & Schaltplan-Synthese', () => {
  beforeEach(() => {
    useAppStore.setState({ hasOnboarded: false });
    usePlannerStore.setState({
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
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

  it('zeigt keinen desktop-exklusiven Esc-Taste-Hinweis und nichts ist vorausgewählt', () => {
    render(<OnboardingWizard />);
    expect(screen.queryByText(/Esc-Taste/)).not.toBeInTheDocument();

    for (const box of screen.getAllByRole('checkbox')) {
      expect(box).not.toBeChecked();
    }
    expect(screen.getByRole('button', { name: 'Mit Beispielplan starten' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mit leerem Plan beginnen' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Leeren Plan starten' })).not.toBeInTheDocument();
  });

  it('aktualisiert die Live-Vorschau und erstellt einen maßgeschneiderten, rückgängig machbaren Schaltplan', async () => {
    const onComplete = vi.fn();
    render(<OnboardingWizard onComplete={onComplete} />);

    fireEvent.click(screen.getByLabelText('Solar'));
    fireEvent.click(screen.getByLabelText('Lichtmaschine mit Ladebooster'));
    fireEvent.click(screen.getByLabelText('Kompressorkühlschrank'));
    fireEvent.click(screen.getByLabelText('LED-Beleuchtung'));
    fireEvent.click(screen.getByLabelText('Standheizung'));

    const summary = screen.getByTestId('onboarding-summary');
    expect(within(summary).getByText('100Ah LiFePO4 Aufbaubatterie')).toBeInTheDocument();
    expect(within(summary).getByText('MPPT Solarregler + 200W Solar')).toBeInTheDocument();
    expect(within(summary).getByText('DC-DC Ladebooster 30A')).toBeInTheDocument();
    expect(within(summary).getByText('Plus/Minus Busbar & Smart Shunt')).toBeInTheDocument();
    expect(within(summary).getByText('Sicherungskasten')).toBeInTheDocument();
    expect(within(summary).getByText('Kompressorkühlschrank')).toBeInTheDocument();
    expect(within(summary).getByText('LED-Beleuchtung')).toBeInTheDocument();
    expect(within(summary).getByText('Standheizung')).toBeInTheDocument();
    expect(within(summary).queryByText('Wasserpumpe')).not.toBeInTheDocument();
    expect(within(summary).queryByText('Laptop-Ladegerät')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Schaltplan erstellen' }));

    await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));
    expect(onComplete).toHaveBeenCalledWith('custom');

    const state = usePlannerStore.getState();
    expect(state.templateStructurePending).toBe(true);
    expect(state.canUndo).toBe(true);
    expect(state.edges.length).toBeGreaterThan(0);

    const nodeIds = state.nodes.map((node) => node.id);
    expect(nodeIds).toContain('solar-1');
    expect(nodeIds).toContain('mppt-1');
    expect(nodeIds).toContain('starter-1');
    expect(nodeIds).toContain('dcdc-1');
    expect(nodeIds).toContain('cons-kuehlschrank');
    expect(nodeIds).toContain('cons-licht');
    expect(nodeIds).toContain('cons-heizung');
    expect(nodeIds).not.toContain('cons-wasser');
    expect(nodeIds).not.toContain('cons-laptop');
    expect(nodeIds).not.toContain('shore-1');

    // Jede ausgewählte Komponente ist angeschlossen.
    const connectedIds = new Set(state.edges.flatMap((edge) => [edge.source, edge.target]));
    for (const node of state.nodes) {
      expect(connectedIds.has(node.id)).toBe(true);
    }

    // Ein-Klick-Undo stellt den vorherigen Zustand wieder her.
    usePlannerStore.getState().undo();
    expect(usePlannerStore.getState().nodes).toHaveLength(0);
  });

  it('erzeugt bei Landstrom eine 230V-Ladequelle ohne ungeprüfte Autark-Geräte', async () => {
    render(<OnboardingWizard />);
    fireEvent.click(screen.getByLabelText('Landstrom vom Campingplatz'));
    fireEvent.click(screen.getByLabelText('Kompressorkühlschrank'));
    fireEvent.click(screen.getByRole('button', { name: 'Schaltplan erstellen' }));

    await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));
    const state = usePlannerStore.getState();
    expect(state.nodes.some((node) => node.type === 'shorePower')).toBe(true);
    expect(state.nodes.some((node) => node.type === 'acBatteryCharger')).toBe(true);
    expect(state.nodes.some((node) => node.type === 'inverter')).toBe(false);
    expect(state.nodes.some((node) => node.type === 'consumer230v')).toBe(false);
  });

  /**
   * UX-Audit 02.11.2026: Ohne `aria-label` hieß der Knopf „Autarker Kastenwagen
   * Empfohlen Verkabelter Kastenwagen mit …“ — Label, Abzeichen und Ganztext
   * verschmolzen zu einem Ansage-Satz. Der Name bleibt die Vorlage, der Text
   * kommt separat über `aria-describedby`.
   */
  it('bietet über „Feste Vorlagen ansehen“ weiterhin barrierefreie Vorlagen-Knöpfe', () => {
    render(<OnboardingWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Feste Vorlagen ansehen' }));

    const step = screen.getByRole('region', { name: 'Feste Vorlagen' });
    const buttons = within(step).getAllByRole('button');
    expect(buttons).toHaveLength(PLANNER_TEMPLATES.length);

    for (const button of buttons) {
      const name = button.getAttribute('aria-label') ?? '';
      const [label, suffix] = name.split(', ');
      expect(PLANNER_TEMPLATES.map((template) => template.label)).toContain(label);
      expect(suffix === undefined || suffix === 'empfohlen').toBe(true);

      const describedBy = button.getAttribute('aria-describedby');
      expect(describedBy).toBeTruthy();
      const description = document.getElementById(describedBy!);
      expect(description?.textContent).toBe(
        PLANNER_TEMPLATES.find((template) => template.label === label)?.description
      );
      expect(name).not.toContain(description?.textContent ?? '@unmoeglich@');
    }

    expect(
      buttons.filter((button) => button.getAttribute('aria-label')?.endsWith(', empfohlen'))
    ).toHaveLength(1);
  });

  it('bewegt den Fokus beim Ansichts-Wechsel auf die neue Überschrift statt auf BODY', () => {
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

    const configHeading = screen.getByRole('heading', { level: 3, name: '1. Stromquellen & Geräte' });
    expect(configHeading).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);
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
});

describe('recommendedTemplateId', () => {
  it('empfiehlt eine Vorlage, die die angekreuzten Stromquellen enthält', () => {
    // main kennt „kastenwagen“ (Alias allrounder), nicht eine eigene allrounder-Id.
    expect(recommendedTemplateId({ solar: true }, {})).toBe('kastenwagen');
    expect(recommendedTemplateId({ booster: true }, {})).toBe('kastenwagen');
    expect(recommendedTemplateId({ landstrom: true }, {})).toBe('autark');
    expect(recommendedTemplateId({}, {})).toBe('minimalist');
    expect(recommendedTemplateId({}, { a: true, b: true, c: true })).toBe('kastenwagen');
    expect(recommendedTemplateId({ solar: true }, { a: true, b: true, c: true, d: true })).toBe('autark');
  });

  it('empfiehlt bei 24 V und 48 V die jeweilige Hochvolt-Vorlage', () => {
    expect(recommendedTemplateId({}, {}, 24)).toBe('autark-24v');
    expect(recommendedTemplateId({ solar: true }, {}, 24)).toBe('autark-24v');
    expect(recommendedTemplateId({}, {}, 48)).toBe('autark-48v');
    expect(recommendedTemplateId({ landstrom: true }, { kuehlschrank: true }, 48)).toBe('autark-48v');
  });
});

describe('OnboardingWizard — Systemspannung, Wechselrichter & Fahrzeug', () => {
  beforeEach(() => {
    useAppStore.setState({ hasOnboarded: false });
    usePlannerStore.setState({
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      templateStructurePending: false,
      autoStructurePending: false,
    });
  });

  it('wechselt zwischen 12 V, 24 V und 48 V in der Live-Vorschau und erzeugt passende Batteriespannungen', async () => {
    render(<OnboardingWizard />);
    expect(screen.getByTestId('onboarding-voltage-badge')).toHaveTextContent('12 V System');

    fireEvent.click(screen.getByRole('button', { name: '24 V' }));
    expect(screen.getByTestId('onboarding-voltage-badge')).toHaveTextContent('24 V System');
    expect(screen.getByTestId('onboarding-summary')).toHaveTextContent('25,6 V');
    expect(screen.getByLabelText('230 V Wechselrichter (1200 W)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '48 V' }));
    expect(screen.getByTestId('onboarding-voltage-badge')).toHaveTextContent('48 V System');
    expect(screen.getByTestId('onboarding-summary')).toHaveTextContent('51,2 V');
    expect(screen.getByLabelText('230 V Wechselrichter (2000 W)')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Solar'));
    fireEvent.click(screen.getByRole('button', { name: 'Schaltplan erstellen' }));

    await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));
    const battery = usePlannerStore.getState().nodes.find((node) => node.id === 'battery-1');
    expect(battery?.data).toMatchObject({ nominalVoltage: 51.2, chemistry: 'LiFePO4' });
  });

  it('fügt bei aktiviertem 230-V-Wechselrichter den Inverter-Knoten hinzu und zeigt den 230-V-Hinweis', async () => {
    render(<OnboardingWizard />);
    expect(screen.queryByTestId('onboarding-inverter-ac-scope-note')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '24 V' }));
    fireEvent.click(screen.getByLabelText('230 V Wechselrichter (1200 W)'));

    const note = screen.getByTestId('onboarding-inverter-ac-scope-note');
    expect(note).toBeInTheDocument();
    expect(note.textContent).toContain(AC_230V_PRODUCT_SCOPE_NOTE);
    expect(screen.getByTestId('onboarding-summary')).toHaveTextContent('230 V Wechselrichter (1200 W)');

    fireEvent.click(screen.getByRole('button', { name: 'Schaltplan erstellen' }));
    await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));

    const inverter = usePlannerStore.getState().nodes.find((node) => node.type === 'inverter');
    expect(inverter?.data).toMatchObject({ watts: 1200, continuousPower: 1200 });
  });

  it('übernimmt Fahrzeug-Innenmaße als Leitungslängen in die automatische Verdrahtung', async () => {
    render(<OnboardingWizard />);

    fireEvent.click(screen.getByRole('button', { name: '24 V' }));
    fireEvent.change(screen.getByLabelText('Fahrzeug (optional)'), {
      target: { value: 'sprinter-l3' },
    });
    fireEvent.click(screen.getByLabelText('Solar'));
    fireEvent.click(screen.getByLabelText('Lichtmaschine mit Ladebooster'));
    fireEvent.click(screen.getByLabelText('Kompressorkühlschrank'));

    expect(screen.getByTestId('onboarding-vehicle-badge')).toHaveTextContent('Sprinter L3 (4,41 m)');
    expect(screen.getByTestId('onboarding-summary')).toHaveTextContent('4,2 m');

    fireEvent.click(screen.getByRole('button', { name: 'Schaltplan erstellen' }));
    await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));

    const boosterEdge = usePlannerStore
      .getState()
      .edges.find((edge) => edge.source === 'starter-1' && edge.target === 'dcdc-1');
    expect(boosterEdge?.data?.length).toBe(4.2);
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
    usePlannerStore.setState({ nodes: [], edges: [], waterNodes: [] });
  });

  it('nennt die Modellgrenze, sobald Landstrom gewählt wird', () => {
    render(<OnboardingWizard />);
    expect(screen.queryByTestId('onboarding-ac-scope-note')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Landstrom vom Campingplatz'));

    const note = screen.getByTestId('onboarding-ac-scope-note');
    expect(note).toBeInTheDocument();
    expect(note.textContent).toContain(AC_230V_PRODUCT_SCOPE_NOTE);
    // Kern der Grenze: Umschaltung und Rückspeisung sind nicht modelliert.
    expect(note.textContent).toContain('Umschaltung');
    expect(note.textContent).toContain('Rückspeisung');
    expect(note.textContent).toContain('Elektrofachkraft');
  });

  it('belästigt reine 12-V-Planung nicht mit der 230-V-Grenze', () => {
    render(<OnboardingWizard />);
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
      fireEvent.click(screen.getByRole('button', { name: '24 V' }));
      fireEvent.click(screen.getByLabelText('Solar'));
      fireEvent.click(screen.getByLabelText('230 V Wechselrichter (1200 W)'));
      fireEvent.click(screen.getByRole('button', { name: 'Schaltplan erstellen' }));

      await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));
      const successEvent = events[events.length - 1];
      expect(successEvent?.type).toBe('success');
      expect(successEvent?.message).toContain('DIN VDE 0100-721');
      unmount();

      // 12V plan with solar + booster + 3 consumers without vehicle template triggers VDR-002 -> warning toast
      useAppStore.setState({ hasOnboarded: false });
      usePlannerStore.setState({ nodes: [], edges: [], waterNodes: [], waterEdges: [] });
      render(<OnboardingWizard />);
      fireEvent.click(screen.getByLabelText('Solar'));
      fireEvent.click(screen.getByLabelText('Lichtmaschine mit Ladebooster'));
      fireEvent.click(screen.getByLabelText('Kompressorkühlschrank'));
      fireEvent.click(screen.getByLabelText('LED-Beleuchtung'));
      fireEvent.click(screen.getByLabelText('Standheizung'));
      fireEvent.click(screen.getByRole('button', { name: 'Schaltplan erstellen' }));

      await waitFor(() => expect(useAppStore.getState().hasOnboarded).toBe(true));
      const warningEvent = events[events.length - 1];
      expect(warningEvent?.type).toBe('warning');
      expect(warningEvent?.message).toContain('Warnzentrum');
    } finally {
      window.removeEventListener('planner-action-feedback', listener);
    }
  });
});
